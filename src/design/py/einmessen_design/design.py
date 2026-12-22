"""The design pipeline (port of rew-api scripts/design_fir.py; method: rew-api design/METHOD.md; contract:
docs/architecture.md §4.2/§4.3).

Per channel   H = Cmin · XO · AP   [· HP · polarity · delay for the sub]
  Cmin : minimum-phase cut-only correction min(0, target − smoothed (weighted) power average)
  XO   : zero-phase L-R crossover (only if a sub is present)
  AP   : all-pass inverse of the minimum phase of the low-end roll-off model (identical in all channels)
  HP   : sub high-pass (zero or minimum phase)

Mic calibration is applied here and only here on the design side (D-016): measurements are always raw.
Pure numpy, no file I/O, no globals: everything comes from `params` (defaults: src/design/presets.json).
"""
import hashlib
import time

import numpy as np

from . import align, correction, crossover, fir, predict, rolloff, spectra, target
from .average import Averager
from .grid import make_grid
from .smoothing import db_pow, smooth, width_oct

DESIGN_VERSION = "0.2.0"
FIR_TRUNC_DB, FIR_TRUNC_DEG = 0.3, 2.0       # design-spec v1.8 F-45 (EA0 on the real data: 0.195 dB)
MAX_FIR_S = 2.0                     # design-spec F-93: total FIR length limit at every sample rate


def _f32(a):
    return np.asarray(a, dtype=np.float32)


def _select(measurements, params):
    ids = params.get("measurementIds") or []
    if ids:
        by_id = {m["id"]: m for m in measurements}
        missing = [i for i in ids if i not in by_id]
        if missing:
            raise ValueError(f"measurementIds not found: {missing}")
        ms = [by_id[i] for i in ids]
    else:
        ms = list(measurements)
    if not ms:
        raise ValueError("no measurements")
    srs = {m["sampleRate"] for m in ms}
    if len(srs) != 1:
        raise ValueError(f"mixed sample rates: {sorted(srs)}")
    pos = [m["positionId"] for m in ms]
    if len(set(pos)) != len(pos):
        raise ValueError("more than one measurement per position (not supported in v1)")
    for m in ms:
        if (m.get("cal") or {}).get("applied"):
            raise ValueError(f"measurement {m['id']}: already calibrated; measurements must be raw (D-016)")
    return ms, srs.pop()


def _channel_specs(params):
    chans = params["channels"]
    mains = [c for c in chans if c["kind"] == "main"]
    subs = [c for c in chans if c["kind"] == "sub"]
    if not mains:
        raise ValueError("need at least one main channel")
    if len(subs) > 1:
        raise ValueError("v1 supports at most one sub")
    return chans, mains, (subs[0] if subs else None)


def _resolve_cal(params, mic_cal):
    """Calibration actually applied: params.micCalId selects it; no id → only with allowUncalibrated (D-016)."""
    cal_id = params.get("micCalId")
    if cal_id is None:
        if not params.get("allowUncalibrated"):
            raise ValueError("no mic calibration (micCalId null): refused unless allowUncalibrated is set")
        return None
    if mic_cal is None:
        raise ValueError(f"micCalId {cal_id!r} set, but no calibration data was loaded")
    if mic_cal.get("id") is not None and mic_cal["id"] != cal_id:
        raise ValueError(f"micCalId {cal_id!r} does not match the loaded calibration {mic_cal['id']!r}")
    return mic_cal


def _check_fixed_options(params):
    cp, pc, al = params["correction"], params["phaseCorrection"], params["alignment"]
    for name, val, ok in (("correction.phase", cp["phase"], "minimum"),
                          ("correction.outsideBand", cp.get("outsideBand", "hold"), "hold"),
                          ("correction.boxcarPad", cp.get("boxcarPad", "edge"), "edge"),
                          ("phaseCorrection.appliesTo", pc.get("appliesTo", "all"), "all"),
                          ("alignment.positionWeights", al.get("positionWeights", "equal"), "equal"),
                          ("crossover.type", params["crossover"]["type"], "lr")):
        if val != ok:
            raise ValueError(f"{name}: {val!r} (only {ok!r} in v1)")
    if params["crossover"].get("phase", "zero") not in ("zero", "minimum"):
        raise ValueError(f"crossover.phase: {params['crossover'].get('phase')!r} ('zero' | 'minimum')")
    if al.get("negativeDelay", "advance-sub") not in ("advance-sub", "delay-mains"):
        raise ValueError(f"alignment.negativeDelay: {al.get('negativeDelay')!r} ('advance-sub' | 'delay-mains')")
    if params["fir"]["preS"] + params["fir"]["postS"] > MAX_FIR_S:   # = engine preview tap limit (design-spec F-93)
        raise ValueError(f"fir.preS + fir.postS = {params['fir']['preS'] + params['fir']['postS']:g} s exceeds "
                         f"{MAX_FIR_S:g} s (design-spec F-93)")
    if not params["fir"]["fadeInS"] <= params["fir"]["preS"]:          # EA0 itself has fadeInS == preS (0.05)
        raise ValueError("fir.fadeInS must be ≤ fir.preS (design-spec F-40)")
    if not params["level"].get("common", True):
        raise ValueError("level.common = false is not supported (one level for all channels, METHOD §5)")


def analyse(measurements, params, mic_cal=None, cache=None):
    """Spectra, spatial average, target, level and cut-only correction (everything before the filter assembly).

    mic_cal: {'f', 'db'[, 'id', 'sha256', 'orientation']} — raw arrays as parsed by engine/cal.js; applied after the IR
    window on the FFT grid (bit-identical to design_fir.fr()). Whether it is used is decided by params.micCalId.
    cache: optional dict kept by the caller for one fixed (measurements, mic_cal) pair; windowed spectra are reused
    across runs whose FFT size, sample rate, IR window and calibration agree."""
    ms, sr = _select(measurements, params)
    chans, mains, sub = _channel_specs(params)
    _check_fixed_options(params)
    cal = _resolve_cal(params, mic_cal)
    grid = make_grid(params, sr)
    cal_inv = None if cal is None else 10 ** (-spectra.cal_db_on(grid.f, cal) / 20)
    positions = [m["positionId"] for m in ms]

    X = {}
    win_key = tuple(sorted(params["irWindow"].items()))
    for m in ms:
        by_role = {c["role"]: c for c in m["channels"]}
        for c in chans:
            if c["role"] not in by_role:
                raise ValueError(f"measurement {m['id']}: channel {c['role']!r} missing")
            ch = by_role[c["role"]]
            t0 = float(ch["t0S"]) - float(m.get("timeRefS") or 0.0)      # float64; t = 0 at the timing reference
            key = (m["id"], c["role"], grid.n, grid.sr, t0, win_key, cal is not None)
            if cache is not None and key in cache:
                X[(m["positionId"], c["role"])] = cache[key]
                continue
            Xc = spectra.spectrum(ch["ir"], t0, grid, params["irWindow"], cal_inv)
            if cache is not None:
                cache[key] = Xc
            X[(m["positionId"], c["role"])] = Xc

    bass = (params.get("weighting") or {}).get("bass") or {}
    if bass.get("enabled"):
        cl = [p for p in positions if float(bass.get("positions", {}).get(p, 0.0)) > 0]
        if len(cl) < 3 or "MLP" not in cl:
            raise ValueError(f"weighting.bass: needs ≥ 3 cluster positions including MLP, got {cl} (design-spec F-11)")
    avg = Averager(positions, params.get("weighting"), grid.f)
    widths = width_oct(grid.fl, params["smoothing"])
    M = {c["role"]: db_pow(smooth(avg.mean([abs(X[(p, c["role"])]) ** 2 for p in positions]), grid.f, grid.fl, widths))
         for c in chans}

    S = target.shape(grid.fl, params["target"])
    lvp = params["level"]
    levels, dips, dip_mask, use_mask = {}, {}, {}, {}
    for c in chans:
        r = c["role"]
        levels[r], dips[r], dip_mask[r], use_mask[r] = target.channel_level(M[r], S, grid.fl, grid.ppo,
                                                                            lvp["bandsHz"][c["kind"]], lvp)
    L0 = min(levels.values())
    T = L0 + S

    cp = params["correction"]
    C = {c["role"]: correction.cut_only(T, M[c["role"]], grid.fl, cp["bandsHz"][c["kind"]], cp["boxcarPoints"])
         for c in chans}
    # roll-off model from the same (blended) M as level and correction (AE ruling)
    R = rolloff.rolloff_model(M[sub["role"]], T, grid, params["phaseCorrection"]) if sub else None
    return dict(grid=grid, measurements=ms, positions=positions, chans=chans, mains=mains, sub=sub, X=X, M=M, S=S,
                T=T, L0=L0, levels=levels, dips=dips, dipMask=dip_mask, levelMask=use_mask, C=C, R_self=R,
                averager=avg, widths=widths, cal=cal)


def rolloff_model(measurements, params, mic_cal=None, shelf_db=5.0, cache=None):
    """The self roll-off model of another measurement series (design_fir --rolloff-from), as {'f': FL, 'db': R}
    (float64). The model is a speaker property (METHOD §8), so it can be reused at another seat via modelOverride.

    shelf_db: the target shelf used to derive the model. design_fir.rolloff_from always uses 5 dB, independent of the
    variant being designed (AE), so it is an explicit argument here and overrides params.target.shelfDb."""
    p = dict(params)
    p["target"] = dict(params["target"], shelfDb=float(shelf_db))
    a = analyse(measurements, p, mic_cal, cache)
    if a["R_self"] is None:
        raise ValueError("roll-off model needs a sub channel")
    return {"f": a["grid"].fl.copy(), "db": a["R_self"]}


def _gain_db(hw, sel):
    i = int(np.argmax(abs(hw[sel])))
    return float(20 * np.log10(abs(hw[sel][i]))), i


def design(measurements, params, mic_cal=None, internal=False, cache=None, diagnostics=False):
    """Run the full design. Returns a DesignResult dict (architecture §4.3).

    internal=True adds ``_internal`` (complex spectra etc., for CPython tests; never marshalled).
    diagnostics=True adds ``diagnostics.tapsFloat64`` (Pyodide parity, D-PAR); the dip/level masks are always there."""
    t_start = time.perf_counter()
    a = analyse(measurements, params, mic_cal, cache)
    grid, chans, mains, sub = a["grid"], a["chans"], a["mains"], a["sub"]
    f, n = grid.f, grid.n
    warnings = []

    for role, c in a["C"].items():
        if np.max(c) > 0:
            warnings.append(f"{role}: correction above 0 dB before windowing ({np.max(c):+.3f} dB)")

    Cmin = {role: correction.minphase(10 ** (grid.to_lin(c) / 20), n) for role, c in a["C"].items()}

    pc = params["phaseCorrection"]
    R = None
    if pc["modelSource"] == "override":
        if not pc.get("modelOverride"):
            raise ValueError("phaseCorrection.modelSource = 'override' but no modelOverride")
        R = rolloff.override_on_fl(pc["modelOverride"], grid)
    elif pc["modelSource"] == "self":
        R = a["R_self"]
        if a["averager"].bass:
            warnings.append("rolloff-self-with-cluster: roll-off model from the bass-weighted average; prefer an override "
                            "or a saved roll-off profile (F-30)")
    else:
        raise ValueError(f"phaseCorrection.modelSource: {pc['modelSource']!r}")
    if pc["enabled"] and R is None:
        raise ValueError("phase correction needs a roll-off model (a sub channel or a modelOverride)")
    AP, Rmin = rolloff.allpass(R, grid) if pc["enabled"] else (None, None)

    H = {}
    if sub is not None:
        xo = params["crossover"]
        HPm, LPs = crossover.lr_zero_phase(f, xo["fcHz"], xo["order"])
        if xo.get("phase", "zero") == "minimum":            # design-spec F-32: each through the same cepstrum as Cmin
            HPm, LPs = correction.minphase(HPm, n), correction.minphase(LPs, n)
    for c in chans:
        h = Cmin[c["role"]]
        if sub is not None:
            h = h * (HPm if c["kind"] == "main" else LPs)
        if pc["enabled"]:
            h = h * AP
        H[c["role"]] = h
    alignment = None
    extra = {c["role"]: 0 for c in chans}                  # alignment delay carried by each filter (samples)
    if sub is not None:
        sr_ = sub["role"]
        H[sr_] = H[sr_] * crossover.sub_highpass(f, params["subHighpass"], n)
        # unweighted over all positions × mains, even with bass weighting (AE, METHOD §7)
        pairs = [(a["X"][(p, m["role"])], a["X"][(p, sr_)]) for p in a["positions"] for m in mains]
        hm = [H[m["role"]] for p in a["positions"] for m in mains]
        al = params["alignment"]
        alignment = align.scan(pairs, hm, H[sr_], grid, al)
        k = alignment["subDelaySamples"]
        if k < 0 and al.get("negativeDelay", "advance-sub") == "delay-mains":
            # F-34: never advance the sub (non-causal); delay all mains by |k| instead (same relative alignment)
            H[sr_] = H[sr_] * alignment["polarity"]
            for m in mains:
                H[m["role"]] = H[m["role"]] * np.exp(-2j * np.pi * f * (-k) / grid.sr)
                extra[m["role"]] = -k
        else:
            # one expression, exactly as design_fir (H·pol·delay): splitting it changes the last bit (A8 bit-exactness)
            H[sr_] = H[sr_] * alignment["polarity"] * np.exp(-2j * np.pi * f * k / grid.sr)
            extra[sr_] = k
        k_lo = int(round(al["delayRangeMs"][0] * 1e-3 * grid.sr))
        k_hi = int(round(al["delayRangeMs"][1] * 1e-3 * grid.sr))
        if k in (k_lo, k_hi):
            warnings.append(f"alignment-at-range-limit: sub delay {k} samples is at the end of {al['delayRangeMs']} ms; "
                            "move the sub or choose another preset (F-34)")

    # windowing
    fp, ck = params["fir"], params["checks"]
    pre, length = fir.fir_lengths(fp, grid.sr)
    taps, Hw, lost = {}, {}, {}
    for c in chans:
        taps[c["role"]], Hw[c["role"]], lost[c["role"]] = fir.to_fir(H[c["role"]], grid, fp)

    # cut-only by construction (design-spec F-41/F-42, D-019): evaluated on the float32-rounded taps, DFT zero-padded to
    # ≥ 8× the length, over the full gain band; one common trim for all channels if any exceeds 0 dB
    # F-91: cut-only over 0…fs/2 at every rate; the preset's 24 kHz upper edge means "full band"
    gb_hi = ck["gainBandHz"][1]
    gb = [ck["gainBandHz"][0], grid.sr / 2 if gb_hi >= 24000 else min(gb_hi, grid.sr / 2)]
    g32 = {r: fir.max_gain_padded(_f32(y), grid.sr, gb) for r, y in taps.items()}
    worst = max(v[0] for v in g32.values())
    trim_db = 0.0
    if worst > 0:
        trim_db = -(worst + 0.01)
        g = 10 ** (trim_db / 20)
        for r in taps:
            taps[r] = taps[r] * g
            Hw[r] = Hw[r] * g
        g32 = {r: fir.max_gain_padded(_f32(y), grid.sr, gb) for r, y in taps.items()}
        warnings.append(f"cut-only-trim: all channels {trim_db:+.3f} dB (max gain was {worst:+.4f} dB)")
        if trim_db < -3.0:
            warnings.append("cut-only-trim-excessive: trim below −3 dB is a design defect; export blocked (F-42)")
        elif trim_db < -0.5:
            warnings.append("cut-only-trim-large: usually fir.preS too short for the phase correction (F-42)")

    chk = {"maxGainDb": {}, "maxGainAtHz": {}, "maxGainDbFloat32": {}, "maxGainDb10to20k": {}, "cutOnlyTrimDb": trim_db,
           "firErrorDb": {}, "firErrorDeg": {}, "truncationDb": {}}
    sel1020 = (f >= 10) & (f <= 20000)
    filters = []
    for c in chans:
        role = c["role"]
        r = fir.checks(H[role], Hw[role], grid, ck["errorBandHz"], gb, ck["errorFloorDb"])
        chk["maxGainDb"][role], chk["maxGainAtHz"][role] = fir.max_gain_padded(taps[role], grid.sr, gb)
        chk["maxGainDbFloat32"][role] = g32[role][0]
        chk["maxGainDb10to20k"][role] = _gain_db(Hw[role], sel1020)[0]
        chk["firErrorDb"][role] = r["firErrorDb"]; chk["firErrorDeg"][role] = r["firErrorDeg"]
        chk["truncationDb"][role] = lost[role]
        filters.append({"out": c["out"], "role": role, "taps": _f32(taps[role]), "sampleRate": grid.sr,
                        "preDelaySamples": pre, "extraDelaySamples": int(extra[role]), "lengthSamples": length})
    if any(chk["firErrorDb"][r] > FIR_TRUNC_DB or chk["firErrorDeg"][r] > FIR_TRUNC_DEG for r in chk["firErrorDb"]):
        warnings.append("fir-truncation-large: FIR vs ideal " + ", ".join(
            f"{r} {chk['firErrorDb'][r]:.2f} dB/{chk['firErrorDeg'][r]:.1f}°" for r in chk["firErrorDb"])
            + f" (> {FIR_TRUNC_DB} dB or > {FIR_TRUNC_DEG}°; fir.preS/postS too short, F-45)")
    chk["cutOnlyPass"] = bool(all(v <= 0.0 for v in chk["maxGainDb"].values())
                              and all(v <= 0.0 for v in chk["maxGainDbFloat32"].values())
                              and trim_db >= -3.0)
    if not chk["cutOnlyPass"]:
        warnings.append("cut-only-violated: export must be blocked (D-002)")

    # D3: pre-ringing, makeup, predictions, filter curves
    pre_r = {r: fir.pre_ringing(taps[r], pre, grid.sr) for r in taps}
    main_roles = [m["role"] for m in mains]
    sub_role = sub["role"] if sub else None
    mk = params["makeup"]
    makeup, makeup_raw = predict.makeup_db(a["X"], Hw, a["positions"], main_roles, grid, a["widths"], mk["bandHz"],
                                           mk["roundDb"])
    pr = predict.predictions(a["X"], Hw, a["positions"], main_roles, sub_role, grid,
                             a["averager"] if a["averager"].bass else None)
    fmag, fph, fgd = predict.filter_curves(Hw, grid)
    per_pos = {c["role"]: {p: _f32(db_pow(smooth(abs(a["X"][(p, c["role"])]) ** 2, f, grid.fl, a["widths"])))
                           for p in a["positions"]} for c in chans}

    cal = a["cal"]
    curves = {
        "measured": {k: _f32(v) for k, v in a["M"].items()},
        "measuredPerPosition": per_pos,
        "target": _f32(a["T"]),
        "correction": {k: _f32(v) for k, v in a["C"].items()},
        "rolloffModel": _f32([]) if R is None else _f32(R),          # empty = no model (no sub, no override)
        "filterMagDb": {k: _f32(v) for k, v in fmag.items()},
        "filterPhaseDeg": {k: _f32(v) for k, v in fph.items()},
        "filterGroupDelayMs": {k: _f32(v) for k, v in fgd.items()},
        "predicted": {p: {k: _f32(v) for k, v in d.items()} for p, d in pr["predicted"].items()},
        "predictedAverage": _f32(pr["predictedAverage"]),
        "predictedMinusTarget": _f32(pr["predictedAverage"] - a["T"]),
        "systemGroupDelayMedianMs": _f32(pr["systemGroupDelayMedianMs"]),
    }
    if "predictedAverageWeighted" in pr:
        curves["predictedAverageWeighted"] = _f32(pr["predictedAverageWeighted"])

    diag = {"tapsFloat64Sha256": {r: hashlib.sha256(np.ascontiguousarray(y, dtype="<f8").tobytes()).hexdigest()
                                  for r, y in taps.items()},
            "dipMask": {k: v.astype(np.uint8) for k, v in a["dipMask"].items()},
            "levelMask": {k: v.astype(np.uint8) for k, v in a["levelMask"].items()},
            "makeupRawDb": makeup_raw}
    if diagnostics:
        diag["tapsFloat64"] = {r: np.asarray(y, dtype=np.float64) for r, y in taps.items()}

    result = {
        "schemaVersion": 1, "designVersion": DESIGN_VERSION, "params": params,
        "createdAt": None, "runtimeMs": None,
        "positions": list(a["positions"]),
        "micCal": None if cal is None else {"id": cal.get("id", params.get("micCalId")), "sha256": cal.get("sha256"),
                                            "orientation": cal.get("orientation")},
        "grid": {"f": _f32(grid.fl)},
        "filters": filters,
        # per filter: pre-delay + the (positive) alignment delay it carries (F-34; dj: sub = pre + k)
        "latencyMs": {r: (pre + max(0, extra[r])) / grid.sr * 1e3 for r in extra},
        "latencyMaxMs": max((pre + max(0, extra[r])) / grid.sr * 1e3 for r in extra),
        "alignment": alignment,
        "level": {"targetLevelDb": float(a["L0"]), "perChannelDb": {k: float(v) for k, v in a["levels"].items()},
                  "dipsHz": {k: [list(d) for d in v] for k, v in a["dips"].items()}},
        "makeupDb": makeup, "splOffsetDb": None,
        "checks": chk,
        "preRinging": pre_r,
        "curves": curves,
        "diagnostics": diag,
        "warnings": warnings,
    }
    if internal:
        result["_internal"] = {"grid": grid, "gainBandHz": gb, "H": H, "Hw": Hw, "X": a["X"], "AP": AP, "Rmin": Rmin, "R": R,
                               "T": a["T"], "M": a["M"], "C": a["C"], "taps": taps}
    result["runtimeMs"] = (time.perf_counter() - t_start) * 1e3
    return result

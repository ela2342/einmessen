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

from . import align, correction, fir, predict, rolloff, spectra, target, topology
from . import bands as band_rules
from . import lowsnr
from .average import Averager
from .grid import make_grid
from .smoothing import db_pow, smooth, width_oct

DESIGN_VERSION = "0.2.0"
FIR_TRUNC_DB, FIR_TRUNC_DEG = 0.3, 2.0       # design-spec v1.8 F-45 (EA0 on the real data: 0.195 dB)
MAX_FIR_S = 2.0                     # design-spec F-93: total FIR length limit at every sample rate


def _f32(a):
    return np.asarray(a, dtype=np.float32)


def is_unverified(m):
    """engine-spec E-26c: analysis.verification == 'unverified' (no field, e.g. REW imports → verified, A8)."""
    return ((m.get("analysis") or {}).get("verification")) == "unverified"


def unverified_takes(ms):
    """F-120 (owner, 2026-12-26: "while a warning is good, it should never stop me from doing the next steps, like
    calculating filters"): unverified takes are design inputs like verified ones. Returns one record per unverified take
    among ms, for result.unverifiedTakes.used and the information note; nothing is ever excluded for it."""
    return [{"measurementId": m["id"], "positionId": m["positionId"],
             "reasons": list((m.get("analysis") or {}).get("verificationReasons") or [])} for m in ms if is_unverified(m)]


def _iso_time(s):
    """An ISO 8601 date-time 'YYYY-MM-DDTHH:MM:SS[.fff][Z|±HH:MM]' (the engine writes toISOString()). Only the
    stdlib `time` module (Pyodide-safe import list, test_design_units.Purity)."""
    if not isinstance(s, str) or len(s) < 19:
        return False
    try:
        time.strptime(s[:19], "%Y-%m-%dT%H:%M:%S")
    except ValueError:
        return False
    rest = s[19:]
    if rest.startswith("."):
        digits = len(rest) - len(rest[1:].lstrip("0123456789")) - 1
        if digits < 1:
            return False
        rest = rest[1 + digits:]
    if rest in ("", "Z"):
        return True
    if len(rest) == 6 and rest[0] in "+-" and rest[3] == ":" and (rest[1:3] + rest[4:]).isdigit():
        return int(rest[1:3]) <= 23 and int(rest[4:]) <= 59
    return False


def _input_overrides(ms):
    """D-064 (architecture §16.3): the operator overrides recorded on the design's INPUT takes (analysis.overrides), one
    entry per take and override. Collected here, where the final input set is known (after the invalid/unverified
    exclusions). Fails closed on a malformed entry (a result must never under-report an override)."""
    out = []
    for m in ms:
        ovs = (m.get("analysis") or {}).get("overrides")
        if ovs is None:
            continue
        if not isinstance(ovs, list):
            raise ValueError(f"measurement {m['id']}: analysis.overrides must be a list (D-064)")
        for i, o in enumerate(ovs):
            if not (isinstance(o, dict) and all(isinstance(o.get(k), str) and o.get(k) for k in ("rule", "kind", "grantedAt"))
                    and _iso_time(o["grantedAt"])):
                raise ValueError(f"measurement {m['id']}: analysis.overrides[{i}] is malformed "
                                 "(needs rule, kind, grantedAt as an ISO time)")
            e = {"measurementId": m["id"], "rule": o["rule"], "kind": o["kind"], "grantedAt": o["grantedAt"]}
            if "value" in o:
                e["value"] = o["value"]
            out.append(e)
    return out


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
    # owner 2026-12-26 (AE audit #28): a take that isn't 'ok' but carries data (channels) is used, with a note, at a
    # position that has no 'ok' take; takes without data (aborted, analysis refused) can't be used and are listed
    ok = [m for m in ms if m.get("status", "ok") == "ok"]
    ok_pos = {m["positionId"] for m in ok}
    with_data = [m for m in ms if m.get("status", "ok") != "ok" and _has_data(m) and m["positionId"] not in ok_pos]
    per_pos = {}
    for m in with_data:
        per_pos.setdefault(m["positionId"], []).append(m)
    used_bad = [v[-1] for v in per_pos.values()]                         # the last one per position (newest)
    used_ids = {m["id"] for m in ok} | {m["id"] for m in used_bad}
    invalid = [m for m in ms if m["id"] not in used_ids]
    ms = [m for m in ms if m["id"] in used_ids]                          # keep the given order (averaging order)
    if not ms:
        raise ValueError(f"no-usable-take: no measurement carries data (every one is "
                         f"{'/'.join(sorted({m.get('status') for m in invalid}))}: "
                         f"{', '.join(m['positionId'] for m in invalid)}); measure these positions again")
    used_unv, excl_unv = unverified_takes(ms), []                        # unverified takes are used (owner, 2026-12-26)
    srs = {m["sampleRate"] for m in ms}
    if len(srs) != 1:
        raise ValueError(f"mixed sample rates: {sorted(srs)}")
    pos = [m["positionId"] for m in ms]
    if len(set(pos)) != len(pos):
        raise ValueError("more than one measurement per position (not supported in v1)")
    for m in ms:
        if m.get("kind", "design") == "verify":
            raise ValueError(f"measurement {m['id']}: kind 'verify' can never be a design input (US-012)")
        if (m.get("cal") or {}).get("applied"):
            raise ValueError(f"measurement {m['id']}: already calibrated; measurements must be raw (D-016)")
    return ms, srs.pop(), used_unv, excl_unv, [{"measurementId": m["id"], "positionId": m["positionId"],
                                                "status": m.get("status")} for m in invalid], [
        {"measurementId": m["id"], "positionId": m["positionId"], "status": m.get("status"),
         "errors": list((m.get("analysis") or {}).get("errors") or [])} for m in used_bad]


def _has_data(m):
    """a take carries data when it has at least one channel with an impulse response (aborted/refused takes have none)."""
    return any(isinstance(ch, dict) and ch.get("ir") is not None for ch in (m.get("channels") or []))


def _peak_time(ch, t0, sr):
    """Arrival of a channel on the design time axis: the engine's tPeakS if present, else the parabolic peak of |ir|."""
    if ch.get("tPeakS") is not None:
        return float(ch["tPeakS"]) - (float(ch["t0S"]) - t0)
    x = np.abs(np.asarray(ch["ir"], dtype=float))
    i = int(np.argmax(x))
    d = 0.0
    if 0 < i < len(x) - 1:
        a, b, c = x[i - 1], x[i], x[i + 1]
        den = a - 2 * b + c
        d = 0.5 * (a - c) / den if den != 0 else 0.0
    return t0 + (i + d) / sr


def _cal_status(params, mic_cal):
    """(calibration applied, reason it isn't). Owner rule (2026-12-26) and design-spec v1.40 §0a: never a refusal. No
    micCalId → uncalibrated; a micCalId whose data isn't loaded, or a loaded calibration with another id, is the same as
    no cal for the design (a wrong mic's curve is never applied). reason: None (calibrated) | 'none' | 'missing' |
    'mismatch'. allowUncalibrated is accepted and ignored."""
    cal_id = params.get("micCalId")
    if cal_id is None:
        return None, "none"
    if mic_cal is None:
        return None, "missing"
    if mic_cal.get("id") is not None and mic_cal["id"] != cal_id:
        return None, "mismatch"
    return mic_cal, None


def _resolve_cal(params, mic_cal):
    """Calibration actually applied (None = uncalibrated, see _cal_status)."""
    return _cal_status(params, mic_cal)[0]


ROLLOFF_FIT_FACTOR, ROLLOFF_TOP_FACTOR, ROLLOFF_MAX_F6_HZ = 0.93, 1.36, 60.0     # design-spec F-30a


def _f6_lo(plan, d, smoothed_power, grid, band_info, valid_from):
    """f6_lo of driver d (F-81/F-81c) on the bias-free 1/3-oct power (F-89b): from the derived bands if computed, else on
    the preliminary edges (open low edge → the F-81c core search)."""
    info = band_info.get(d, {})
    if "f6Hz" in info:
        return info["f6Hz"][0]
    lo, hi = band_rules._prelim(plan.edge(d, "low"), plan.edge(d, "high"))
    return band_rules.f6_points(db_pow(smoothed_power(d, 1 / 3)), grid.fl, lo, hi, valid_from.get(d),
                                open_low=plan.edge(d, "low") is None, open_high=plan.edge(d, "high") is None,
                                M1=db_pow(smoothed_power(d, 1.0)))[1]


def _check_fixed_options(params):
    cp, pc, al = params["correction"], params["phaseCorrection"], params["alignment"]
    for name, val, ok in (("correction.phase", cp["phase"], "minimum"),
                          ("correction.outsideBand", cp.get("outsideBand", "hold"), "hold"),
                          ("correction.boxcarPad", cp.get("boxcarPad", "edge"), "edge"),
                          ("phaseCorrection.appliesTo", pc.get("appliesTo", "all"), "all"),
                          ("alignment.positionWeights", al.get("positionWeights", "equal"), "equal"),
                          ("crossover.type", (params.get("crossover") or {}).get("type", "lr"), "lr")):
        if val != ok:
            raise ValueError(f"{name}: {val!r} (only {ok!r} in v1)")
    if (params.get("crossover") or {}).get("phase", "zero") not in ("zero", "minimum"):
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


MAKEUP_MAX_DB = 12.0                            # design-spec F-87a (v1.37)


def _channels_for(m, plan, drivers):
    """ChannelResult per driver: matched by driverId, else by output (architecture §11.2). The D-065 black box
    synthesises its drivers per output (drv-{out+1}), so there the output is the identity: takes from a session that
    had a speaker setup carry that setup's driverIds, which name nothing in the black box."""
    by_drv = {} if getattr(plan, "blackbox", False) else {c["driverId"]: c for c in m["channels"] if c.get("driverId")}
    by_out = {c["out"]: c for c in m["channels"]}
    out = {}
    for d in drivers:
        o = plan.by_id[d]["out"]
        ch = by_drv.get(d) or (None if by_drv else by_out.get(o))
        if ch is None:
            raise ValueError(f"measurement {m['id']}: no channel for driver {d!r} (output {o})")
        out[d] = ch
    return out


def _driver_spectra(m, plan, drivers, grid, params, cal_inv, calibrated, cache=None):
    """X_d (complex, t = 0 at timeRefS, IR window, cal after the window) and arrival time per driver for one
    measurement. Drivers are matched by ChannelResult.driverId, else by output (architecture §11.2)."""
    X, t_peak = {}, {}
    win_key = tuple(sorted(params["irWindow"].items()))
    chans = _channels_for(m, plan, drivers)
    for d in drivers:
        ch = chans[d]
        t0 = float(ch["t0S"]) - float(m.get("timeRefS") or 0.0)          # float64; t = 0 at the timing reference
        t_peak[d] = _peak_time(ch, t0, grid.sr)
        key = (m["id"], ch["out"], grid.n, grid.sr, t0, win_key, calibrated)
        if cache is not None and key in cache:
            X[d] = cache[key]
            continue
        Xc = spectra.spectrum(ch["ir"], t0, grid, params["irWindow"], cal_inv)
        if cache is not None:
            cache[key] = Xc
        X[d] = Xc
    return X, t_peak


def analyse(measurements, params, mic_cal=None, cache=None):
    """Spectra, spatial average, target, level and cut-only correction (everything before the filter assembly),
    per driver of the routing matrix (D-034; legacy channels are converted into the equivalent topology).

    mic_cal: {'f', 'db'[, 'id', 'sha256', 'orientation']} — raw arrays as parsed by engine/cal.js; applied after the IR
    window on the FFT grid (bit-identical to design_fir.fr()). Whether it is used is decided by params.micCalId.
    cache: optional dict kept by the caller for one fixed (measurements, mic_cal) pair; windowed spectra are reused
    across runs whose FFT size, sample rate, IR window and calibration agree."""
    ms, sr, used_unv, excl_unv, invalid, used_bad = _select(measurements, params)
    plan = topology.resolve(params, ms)
    _check_fixed_options(params)
    cal, cal_why = _cal_status(params, mic_cal)
    pre_warnings = []
    if cal is None:                                                     # AE audit #30, design-spec v1.40 §0a
        # form (worker-ui parses it): "uncalibrated: <text>" for no cal; "uncalibrated: cal-not-loaded: <micCalId>: …"
        # and "uncalibrated: cal-mismatch: <loaded micCal id>: …" for the two inconsistencies (ids = einmessen micCal ids)
        why = {"none": "No mic calibration loaded",
               "missing": f"cal-not-loaded: {params.get('micCalId')}: No mic calibration applied: the calibration file "
                          f"{params.get('micCalId')} isn't loaded",
               "mismatch": f"cal-mismatch: {(mic_cal or {}).get('id')}: No mic calibration applied: the loaded "
                           f"calibration {(mic_cal or {}).get('id')} belongs to another mic (this design asks for "
                           f"{params.get('micCalId')})"}[cal_why]
        pre_warnings.append(f"uncalibrated: {why}: the curves include the mic's own response, so this design also "
                            "corrects the mic's own frequency response, as if it were part of the room. Measurement "
                            "mics are usually close to flat from about 50 Hz to 10 kHz, so the correction may be a few "
                            "dB off outside that range. Load the mic's calibration file and design again for a "
                            "calibrated result.")
    grid = make_grid(params, sr)
    cal_inv = None if cal is None else 10 ** (-spectra.cal_db_on(grid.f, cal) / 20)
    positions = [m["positionId"] for m in ms]
    drivers = [d["id"] for d in plan.drivers if plan.feeds[d["id"]]]          # unrouted drivers get no filter

    # one measurement per driver and position (matched by driverId, else output), used for every input that feeds it
    X, t_peak = {}, {}
    for m in ms:
        Xm, tm = _driver_spectra(m, plan, drivers, grid, params, cal_inv, cal is not None, cache)
        X.update({(m["positionId"], d): v for d, v in Xm.items()})
        t_peak.update({(m["positionId"], d): v for d, v in tm.items()})

    # F-89b (1, v1.35): noise power N̄ per take for engine takes (σ² present); subtracted AFTER smoothing below
    Pw, Nw, chans_of = {}, {}, {d: [] for d in drivers}
    for m in ms:
        chs = _channels_for(m, plan, drivers)
        for d in drivers:
            ch = chs[d]
            chans_of[d].append(ch)
            Pw[(m["positionId"], d)] = abs(X[(m["positionId"], d)]) ** 2
            t0 = float(ch["t0S"]) - float(m.get("timeRefS") or 0.0)
            Nw[(m["positionId"], d)] = lowsnr.noise_power(ch, t0, grid, params["irWindow"], cal_inv)
    snr = {d: lowsnr.driver_snr(chans_of[d], grid.fl, grid.sr) for d in drivers}     # F-89b (2/3), None for REW

    bass = (params.get("weighting") or {}).get("bass") or {}
    if bass.get("enabled"):
        cl = [p for p in positions if float(bass.get("positions", {}).get(p, 0.0)) > 0]
        if len(cl) < 3 or "MLP" not in cl:                              # AE audit #33: fall back, never refuse
            pre_warnings.append(f"bass-weighting-skipped: The bass weighting needs at least 3 positions around the main "
                                f"listening position (MLP) including the MLP itself, but this design has "
                                f"{', '.join(cl) or 'none'}. The bass is averaged over all positions equally instead.")
            params = dict(params, weighting=dict(params.get("weighting") or {}, bass=dict(bass, enabled=False)))
    avg = Averager(positions, params.get("weighting"), grid.f)
    widths = width_oct(grid.fl, params["smoothing"])
    def smoothed_power(d, width):
        """Position-weighted power of driver d smoothed on FL; bias-free (smooth(P) − smooth(N̄), floor 0.1·smooth(P))
        when any take carries σ², else exactly as before (REW imports, A8 bit-exact)."""
        Ps = smooth(avg.mean([Pw[(p, d)] for p in positions]), grid.f, grid.fl, width)
        if all(Nw[(p, d)] is None for p in positions):
            return Ps
        Ns = smooth(avg.mean([Nw[(p, d)] if Nw[(p, d)] is not None else np.zeros_like(Pw[(p, d)])
                              for p in positions]), grid.f, grid.fl, width)
        return lowsnr.subtract_smoothed(Ps, Ns)
    M = {d: db_pow(smoothed_power(d, widths)) for d in drivers}

    S = target.shape(grid.fl, params["target"])
    lvp, cp = params["level"], params["correction"]
    # E-03b / architecture §11.2: a driver's data are valid only from ChannelResult.validFromHz (computed by the engine:
    # stimulusHpHz/1.5, else the plan's valid lower edge); older measurements: plan.validBandHz[0]; REW imports: none.
    valid_from = {d: None for d in drivers}
    for m in ms:
        chans = _channels_for(m, plan, drivers)
        for d in drivers:
            ch = chans[d]
            fv = ch.get("validFromHz")
            if fv is None:
                vb = (m.get("plan") or {}).get("validBandHz")
                fv = vb[0] if vb else None
            if fv is not None:
                valid_from[d] = float(fv) if valid_from[d] is None else max(valid_from[d], float(fv))
    band_warnings = []
    bands, band_info = {}, {}
    for d in drivers:
        lb = topology.driver_band_defaults(plan, d, "level", params)
        cb = topology.driver_band_defaults(plan, d, "correction", params)
        if lb is None or cb is None:                                         # F-81 derived from edges + f6
            der = band_rules.derive(plan.edge(d, "low"), plan.edge(d, "high"),
                                    db_pow(smoothed_power(d, 1 / 3)), grid.fl, valid_from[d],
                                    M1=db_pow(smoothed_power(d, 1.0)))
            lb, cb = lb or der["level"], cb or der["correction"]
            band_info[d] = {"source": "derived", "f6Hz": list(der["f6"]), "inBandDb": der["inBandDb"]}
        else:
            band_info[d] = {"source": "explicit"}
        if valid_from[d] is not None:
            for name in ("correction", "level"):
                b = lb if name == "level" else cb
                if b[0] < valid_from[d]:
                    nb = (valid_from[d], b[1])
                    if nb[0] >= nb[1]:                                   # AE audit #31: skip, never refuse
                        what = ("no room correction for it" if name == "correction" else
                                "its level is not matched to the others (it keeps the level of its group)")
                        band_warnings.append(f"band-empty-stimulus-hp: driver {d} {name} band "
                                             f"{b[0]:.0f}–{b[1]:.0f} Hz lies entirely below what the measurement could "
                                             f"hear (from {valid_from[d]:.0f} Hz, the test signal's protection "
                                             f"high-pass, E-03b), so {what}. Lower the protection high-pass to "
                                             "measure that range.")
                        if name == "level":
                            lb = None
                        else:
                            cb = None
                        continue
                    band_warnings.append(f"band-clipped-stimulus-hp: driver {d} {name} band starts at "
                                         f"{nb[0]:.0f} Hz instead of {b[0]:.0f} Hz (stimulus protection HP, E-03b)")
                    if name == "level":
                        lb = nb
                    else:
                        cb = nb
        bands[d] = {"level": lb, "correction": cb}
        band_info[d].update(correctionHz=None if cb is None else [float(cb[0]), float(cb[1])],
                            levelHz=None if lb is None else [float(lb[0]), float(lb[1])])
    levels, dips, dip_mask, use_mask = {}, {}, {}, {}
    no_level = set()
    for d in drivers:
        if bands[d]["level"] is None:                                      # AE audit #31: set from its group below
            no_level.add(d)
            dips[d], dip_mask[d], use_mask[d] = [], np.zeros(len(grid.fl), bool), np.zeros(len(grid.fl), bool)
            continue
        excl = None if snr[d] is None else snr[d] < lowsnr.HOLD_DB
        levels[d], dips[d], dip_mask[d], use_mask[d] = target.channel_level(M[d], S, grid.fl, grid.ppo,
                                                                            bands[d]["level"], lvp, excl)
    comps = []
    excl_target = set(lvp.get("excludeFromTarget") or [])                    # F-82 exclude option (level-outlier)
    for comp in plan.components:
        counted = [d for d in comp["drivers"] if d not in excl_target and d not in no_level]
        if not counted and any(d not in no_level for d in comp["drivers"]):
            raise ValueError(f"level.excludeFromTarget excludes every driver of component {comp['id']} "
                             f"({', '.join(comp['drivers'])}); at least one must set the target level")
        if counted:
            L0c = min(levels[d] for d in counted)                           # F-82: one target per component
        else:                                                               # no driver has a level band (#31)
            known = [lv for lv in levels.values()]
            L0c = min(known) if known else 0.0
            # "<componentId> (<driver ids>)": the component id is internal; the driver ids are topology ids the UI names
            band_warnings.append(f"level-unmatched: {comp['id']} ({', '.join(comp['drivers'])}): no driver of it has a "
                                 "level band the measurement could "
                                 "hear, so its level is taken from the other outputs (or left as measured).")
        for d in comp["drivers"]:
            if d in no_level:
                levels[d] = L0c
        comps.append({**comp, "L0": L0c, "T": L0c + S})

    comp_of = {d: c for c in comps for d in c["drivers"]}
    C = {d: (np.ones(len(grid.fl)) if bands[d]["correction"] is None else       # #31: no correction band → flat
             correction.cut_only(comp_of[d]["T"], M[d], grid.fl, bands[d]["correction"], cp["boxcarPoints"]))
         for d in drivers}
    # F-89b (2/3): hold the correction flat where the take can't hear (SNR_β < 10 dB), warn where it's < 20 dB
    snr_info = {}
    for d in drivers:
        if snr[d] is None:
            continue
        if bands[d]["correction"] is None:
            continue
        C[d] = C[d] * lowsnr.hold_gain(snr[d], grid.fl)
        lo, hi = bands[d]["correction"]
        inb = (grid.fl >= lo) & (grid.fl <= hi)
        low20, low10 = inb & (snr[d] < lowsnr.WARN_DB), inb & (snr[d] < lowsnr.HOLD_DB)
        frac = float(np.mean(low20[inb])) if np.any(inb) else 0.0
        name = plan.by_id[d].get("name", d)
        snr_info[d] = {"lowSnrFraction": frac, "lowSnrBandsHz": [list(b) for b in lowsnr.bands(low20, grid.fl)],
                       "heldBandsHz": [list(b) for b in lowsnr.bands(low10, grid.fl)]}
        if frac > lowsnr.WARN_FRACTION:
            worst = float(np.min(snr[d][low20]))
            where = ", ".join(f"{a:.0f}–{b:.0f} Hz" for a, b in lowsnr.bands(low20, grid.fl))
            how = (f"signal only {worst:.0f} dB above the room noise there" if worst >= 0 else
                   "the signal doesn't rise above the room noise in parts of it")
            band_warnings.append(f"correction-low-snr: The measurement of {name} is noisy in {where} ({how}), "
                                 "so the correction is held flat where it's "
                                 "below 10 dB and may follow noise between 10 and 20 dB. Measure with more blocks, or "
                                 "louder or in a quieter moment.")
        if np.any(low10):
            where = ", ".join(f"{a:.0f}–{b:.0f} Hz" for a, b in lowsnr.bands(low10, grid.fl))
            band_warnings.append(f"correction-held-low-snr: {name}: no correction in {where} (SNR below 10 dB; "
                                 "not cutting never boosts, F-89b)")
    # roll-off model per component from its lowest driver, on the same (blended) M as level and correction (AE).
    # Anchors (F-30a): explicit in params (a saved profile, the A8 fixture) or derived from that driver's f6_lo:
    # fitLoHz = max(20, 0.93·f6_lo), rolloffTopHz = 1.36·f6_lo; no driver reaching below 60 Hz → no model.
    R_self, low_driver = {}, {}
    pc = params["phaseCorrection"]
    for c in comps:
        # unrestricted f6 (a stimulus HP above the roll-off region is refused later, reason 'stimulus-hp')
        f6 = {d: _f6_lo(plan, d, smoothed_power, grid, {}, {}) for d in c["drivers"]}
        lowest = min(c["drivers"], key=lambda d: f6[d])
        if f6[lowest] >= ROLLOFF_MAX_F6_HZ:
            R_self[c["id"]], low_driver[c["id"]] = None, None
            continue
        low_driver[c["id"]] = {"driver": lowest, "f6LoHz": float(f6[lowest])}
        pcx = dict(pc)
        pcx.setdefault("fitLoHz", max(20.0, ROLLOFF_FIT_FACTOR * f6[lowest]))
        pcx.setdefault("rolloffTopHz", ROLLOFF_TOP_FACTOR * f6[lowest])
        low_driver[c["id"]].update(fitLoHz=float(pcx["fitLoHz"]), rolloffTopHz=float(pcx["rolloffTopHz"]),
                                   anchors="explicit" if "fitLoHz" in pc else "derived")
        R_self[c["id"]] = rolloff.rolloff_model(M[lowest], c["T"], grid, pcx)
    first = comps[0]
    return dict(usedUnverified=used_unv, excludedUnverified=excl_unv, invalidTakes=invalid, usedInvalid=used_bad, grid=grid, measurements=ms, positions=positions, plan=plan, drivers=drivers, X=X, M=M, S=S,
                comps=comps, comp_of=comp_of, lowDriver=low_driver, T=first["T"], L0=first["L0"], levels=levels, dips=dips,
                dipMask=dip_mask, levelMask=use_mask, C=C, R_self=R_self[first["id"]], R_by_comp=R_self,
                snrInfo=snr_info, bands=bands, bandInfo=band_info, validFrom=valid_from, bandWarnings=pre_warnings + band_warnings, tPeak=t_peak, averager=avg, widths=widths, cal=cal)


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


def _alignment_low_snr(a, drivers, band, grid):
    """F-89: percentage of the alignment band where the median-over-positions SNR_β(1/12 oct) of any of the pair's
    drivers is < 20 dB; None if ≤ 25 % or no noise estimate (sigma2Raw) exists."""
    sel = (grid.fl >= band[0]) & (grid.fl <= band[1])
    if not np.any(sel):
        return None
    worst = None
    for d in drivers:
        vals = []
        for m in a["measurements"]:
            ch = _channels_for(m, a["plan"], [d])[d]
            v = spectra.snr_beta_db(ch, grid.fl[sel], grid.sr, 1 / 12)
            if v is not None:
                vals.append(v)
        if vals:
            frac = float(np.mean(np.median(np.array(vals), axis=0) < 20.0)) * 100
            worst = frac if worst is None else max(worst, frac)
    return worst if worst is not None and worst > 25.0 else None


AP_SLOPES = (24, 32, 40, 48, 56, 64, 72)        # design-spec F-86: candidate continuation slopes, dB/oct
AP_MAX_ERR = 0.10                              # design-spec v1.10 F-86a: relative error of the band-mean GD
AP_NEAR_EQUAL = 0.01                           # slopes within 1 percentage point of the best are near-equal


def _validate_self_model(params, a, comp, grid, range_hz=None):
    """F-86/F-86a (METHOD §8): the self roll-off model is only trusted if its minimum-phase group delay matches the
    measured excess GD of the component's lowest driver: relative error of the band-mean GD over f6_lo…1.36·f6_lo
    ≤ 10 %. Measured GD: X alone, bulk arrival removed (tPeak), 1/12-oct complex smoothing (fixed), median over
    positions. Slope: the lowest of the near-equal best slopes (≤ best + 1 pp), minus 8 dB/oct (min 24).
    range_hz overrides the band (tests only). Returns (R or None, info)."""
    ld = a["lowDriver"].get(comp["id"])
    if not ld:
        return None, {"validated": False, "reason": "no-low-driver", "driver": None, "rangeHz": None,
                      "errorPct": None}
    d, f6 = ld["driver"], ld["f6LoHz"]
    rng = tuple(range_hz) if range_hz else (f6, 1.36 * f6)
    vf = a["validFrom"].get(d)
    if vf is not None and vf > rng[0]:
        # the driver's data aren't valid down to the model's support (stimulus protection HP, E-03b); the engine's
        # default 20 Hz lower edge never triggers this
        return None, {"validated": False, "reason": "stimulus-hp", "driver": d, "rangeHz": None, "errorPct": None,
                      "validFromHz": float(vf)}
    sel = (grid.fl >= rng[0]) & (grid.fl <= rng[1])
    gds = []
    for p in a["positions"]:
        Xp = a["X"][(p, d)] * np.exp(2j * np.pi * grid.f * a["tPeak"][(p, d)])
        gds.append(predict.group_delay_ms(smooth(Xp, grid.f, grid.fl, 1 / 12), grid.fl))
    meas = np.median(np.array(gds), axis=0)[sel]
    pc = params["phaseCorrection"]
    errs = {}
    for slope in AP_SLOPES:
        R = rolloff.rolloff_model(a["M"][d], next(c for c in a["comps"] if c["id"] == comp["id"])["T"], grid,
                                  dict(pc, slopeDbPerOct=slope, fitLoHz=ld["fitLoHz"], rolloffTopHz=ld["rolloffTopHz"]))
        _, Rmin = rolloff.allpass(R, grid)
        gd = -np.gradient(np.unwrap(np.angle(Rmin)), 2 * np.pi * grid.f) * 1e3
        model = np.interp(grid.fl[sel], grid.f, gd)
        errs[slope] = float(abs(np.mean(model) - np.mean(meas)) / max(abs(float(np.mean(meas))), 1e-9))
    best = min(errs, key=errs.get)
    near = [k for k in AP_SLOPES if errs[k] <= errs[best] + AP_NEAR_EQUAL]
    used = max(AP_SLOPES[0], min(near) - 8)
    at_limit = best in (AP_SLOPES[0], AP_SLOPES[-1])       # F-86a v1.12: optimum may lie outside the model family
    reason = "slope-at-range-limit" if at_limit else ("error-too-large" if errs[best] > AP_MAX_ERR else None)
    out = {"validated": reason is None, "reason": reason, "driver": d, "rangeHz": [float(rng[0]), float(rng[1])],
           "errorPct": errs[best] * 100, "bestSlopeDbPerOct": best, "nearEqualSlopes": near, "usedSlopeDbPerOct": used,
           "errorPctBySlope": {str(k): v * 100 for k, v in errs.items()}}
    if not out["validated"]:
        return None, out
    T = next(c for c in a["comps"] if c["id"] == comp["id"])["T"]
    return rolloff.rolloff_model(a["M"][d], T, grid, dict(pc, slopeDbPerOct=used, fitLoHz=ld["fitLoHz"],
                                                         rolloffTopHz=ld["rolloffTopHz"])), out


def _ap_failed_text(comp_id, v):
    """User text for ap-validation-failed per reason; only values that exist (never nan/None)."""
    r = v.get("reason")
    rng = v.get("rangeHz")
    over = f" over {rng[0]:.0f}–{rng[1]:.0f} Hz" if rng else ""
    if r == "slope-at-range-limit":
        why = (f"the best-fitting slope ({v['bestSlopeDbPerOct']} dB/oct) is at the edge of the candidates "
               f"({AP_SLOPES[0]}–{AP_SLOPES[-1]} dB/oct){over}")
    elif r == "error-too-large":
        why = f"its group delay misses the measured one by {v['errorPct']:.1f} % (limit {AP_MAX_ERR * 100:.0f} %){over}"
    elif r == "stimulus-hp":
        why = (f"the lowest driver {v['driver']} was measured with a stimulus protection high-pass (data valid only from "
               f"{v['validFromHz']:.0f} Hz), so its roll-off can't be measured")
    elif r == "no-low-driver":
        why = "the component has no low driver to derive a roll-off model from"
    else:
        why = "it could not be confirmed"
    return (f"ap-validation-failed ({r}): component {comp_id}: the self roll-off model isn't used because {why}; "
            "phase correction is off (F-86a). Use a roll-off override or a saved profile.")


def _model_for(params, a, comp, grid, warnings):
    """Roll-off model R for a component: the override (a speaker profile) or the component's self model."""
    pc = params["phaseCorrection"]
    if pc["modelSource"] == "override":
        if not pc.get("modelOverride"):
            raise ValueError("phaseCorrection.modelSource = 'override' but no modelOverride")
        return rolloff.override_on_fl(pc["modelOverride"], grid)
    if pc["modelSource"] == "self":
        if a["averager"].bass:
            warnings.append("rolloff-self-with-cluster: roll-off model from the bass-weighted average; prefer an override "
                            "or a saved roll-off profile (F-30)")
        return a["R_by_comp"][comp["id"]]
    raise ValueError(f"phaseCorrection.modelSource: {pc['modelSource']!r}")


def design(measurements, params, mic_cal=None, internal=False, cache=None, diagnostics=False):
    """Run the full design. Returns a DesignResult dict (architecture §4.3).

    internal=True adds ``_internal`` (complex spectra etc., for CPython tests; never marshalled).
    diagnostics=True adds ``diagnostics.tapsFloat64`` (Pyodide parity, D-PAR); the dip/level masks are always there."""
    t_start = time.perf_counter()
    a = analyse(measurements, params, mic_cal, cache)
    grid, plan, drivers = a["grid"], a["plan"], a["drivers"]
    f, n = grid.f, grid.n
    legacy = plan.legacy
    warnings = list(plan.warnings) + list(a["bandWarnings"])
    if a["usedUnverified"]:                                             # F-121
        u = a["usedUnverified"]
        warnings.append(f"design-uses-unverified-take: This design uses {len(u)} take(s) whose clock-slip check was "
                        f"inconclusive ({', '.join(x['positionId'] for x in u)}). They are used as measured. For your "
                        "information: if a sample slip did happen in one of them, it would mainly blur the separation "
                        "above 1 kHz; measuring these positions again would confirm them.")
    input_ovr = _input_overrides(a["measurements"])
    if input_ovr:                                                       # D-064: the data may be wrong, say so
        takes = list(dict.fromkeys(o["measurementId"] for o in input_ovr))
        pos = list(dict.fromkeys(m["positionId"] for m in a["measurements"] if m["id"] in takes))
        rules = list(dict.fromkeys(o["rule"] for o in input_ovr))
        warnings.append(f"design-input-overridden: {len(takes)} take(s) used by this design were taken or accepted under "
                        f"an operator override ({', '.join(pos)}; {', '.join(rules)}). Their data may be wrong; "
                        "re-measure without the override for a result you can rely on (D-064).")
    if a["usedInvalid"]:                                                # AE audit #28 (owner 2026-12-26)
        u = a["usedInvalid"]
        codes = list(dict.fromkeys(c for x in u for c in (x["errors"] or [x["status"]])))
        warnings.append(f"invalid-take-used: {', '.join(x['positionId'] for x in u)} ({', '.join(codes)}): "
                        f"{len(u)} take(s) marked as not ok are used, because those checks are notes now. Their data "
                        "is used as measured; the result at those positions may be off.")
    if a["invalidTakes"]:
        e = a["invalidTakes"]
        warnings.append(f"invalid-takes-excluded: {len(e)} take(s) with status "
                        f"{'/'.join(sorted({x['status'] for x in e}))} were left out "
                        f"({', '.join(x['positionId'] for x in e)}): they carry no data, or their position has a "
                        "valid take")
    for d in drivers:                                                   # F-81b: test-signal protection ≠ music protection
        php = plan.by_id[d].get("protectionHpHz")
        lo = plan.edge(d, "low")
        if php and (lo is None or lo["fcHz"] < php):
            name = plan.by_id[d].get("name", d)
            warnings.append(f"music-unprotected: {name}: the filter passes frequencies below its protection limit "
                            f"({php:g} Hz). Give it a lower edge (crossover or protective high-pass) at least this high "
                            "in Speakers & routing, or make sure your playback system provides one.")
    n_pos = len(a["positions"])                                         # F-123 (D-048): warning/info only
    if n_pos < 3:
        warnings.append(f"few-positions: {n_pos} position(s). With fewer than 3 positions the correction follows "
                        "position-specific interference (comb filtering, a single room mode) that doesn't hold for the "
                        "listening area.")
    elif n_pos <= 4:
        warnings.append(f"positions-recommended: {n_pos} positions; 5–7 positions recommended.")

    for d, c in a["C"].items():
        if np.max(c) > 0:
            warnings.append(f"{d}: correction above 0 dB before windowing ({np.max(c):+.3f} dB)")

    Cmin = {d: correction.minphase(10 ** (grid.to_lin(c) / 20), n) for d, c in a["C"].items()}

    # roll-off model / all-pass per component (F-86: identical in every driver of the component)
    pc = params["phaseCorrection"]
    R_comp, AP_comp, Rmin_comp = {}, {}, {}
    ap_validation = {}
    for comp in a["comps"]:
        R_comp[comp["id"]] = _model_for(params, a, comp, grid, warnings)
        if pc["enabled"] and topology.no_edges(plan.topology):
            # D-065: without a speaker setup there is no roll-off/crossover to correct the phase of: AP off
            if not any(w.startswith("phase-correction-not-applicable: no speaker setup") for w in warnings):
                warnings.append("phase-correction-not-applicable: no speaker setup (no crossover or protection edges), "
                                "so there is no roll-off to correct; phase correction stays off.")
            R_comp[comp["id"]] = None
            continue
        if pc["enabled"] and pc["modelSource"] == "self":
            R_val, ap_validation[comp["id"]] = _validate_self_model(params, a, comp, grid)
            if R_val is None:
                v = ap_validation[comp["id"]]
                if v.get("reason") == "no-low-driver":
                    warnings.append(f"phase-correction-not-applicable: component {comp['id']} has no driver reaching "
                                    "the low-frequency roll-off (no sub/woofer), so there is nothing to correct; "
                                    "phase correction stays off.")
                else:
                    warnings.append(_ap_failed_text(comp["id"], v))
                continue
            R_comp[comp["id"]] = R_val
        if pc["enabled"]:
            if R_comp[comp["id"]] is None:
                raise ValueError("phase correction needs a roll-off model (a low driver or a modelOverride)")
            AP_comp[comp["id"]], Rmin_comp[comp["id"]] = rolloff.allpass(R_comp[comp["id"]], grid)
    first = a["comps"][0]["id"]
    R, AP, Rmin = R_comp[first], AP_comp.get(first), Rmin_comp.get(first)

    # H_d = Cmin · crossover edges · AP · protective edges (owner: mains Cmin·HP_xo·AP, sub Cmin·LP_xo·AP·HP_22)
    H = {}
    edge_cache = {}

    def factor(e, side):
        key = (e["id"], side)
        if key not in edge_cache:
            edge_cache[key] = topology.edge_factor(f, n, e, side)
        return edge_cache[key]
    for d in drivers:
        h = Cmin[d]
        for side in ("low", "high"):
            e = plan.edge(d, side)
            if e is not None and e["kind"] == "crossover":
                h = h * factor(e, side)
        ap = AP_comp.get(a["comp_of"][d]["id"]) if pc["enabled"] else None
        if ap is not None:
            h = h * ap
        for side in ("low", "high"):
            e = plan.edge(d, side)
            if e is not None and e["kind"] != "crossover":
                h = h * factor(e, side)
        H[d] = h

    # alignment (F-83/F-84): per component, outward from the reference drivers, pair-wise at each shared crossover;
    # unweighted over all positions × the inputs that feed the driver (AE, METHOD §7)
    al = params["alignment"]
    k_lo = int(round(al["delayRangeMs"][0] * 1e-3 * grid.sr))
    k_hi = int(round(al["delayRangeMs"][1] * 1e-3 * grid.sr))
    delay, pol, scanned, pairs_out, legacy_alignment = {d: 0 for d in drivers}, {d: 1 for d in drivers}, set(), [], None
    gain = {(i, d): g for d in drivers for i, g in plan.feeds[d]}

    def gx(p, i, d):
        x = a["X"][(p, d)]
        g = gain[(i, d)]
        return x if g == 1 else x * g

    def delayed(d):
        if d not in scanned and delay[d] == 0:
            return H[d]
        return H[d] * pol[d] * np.exp(-2j * np.pi * f * delay[d] / grid.sr)
    for comp in a["comps"]:
        for d, links in plan.alignment_chain(comp):
            fcs = {e["fcHz"] for _, _, e in links}
            if len(fcs) != 1:
                raise ValueError(f"driver {d!r}: neighbours at different crossovers {sorted(fcs)} (not supported)")
            fc = fcs.pop()
            pairs = [(gx(p, i, nb), gx(p, i, d)) for p in a["positions"] for i, nb, _ in links]
            hn = [delayed(nb) for p in a["positions"] for i, nb, _ in links]
            al_d = dict(al, bandHz=[0.45 * fc, 2 * fc])
            vf = max([v for v in [a["validFrom"].get(d)] + [a["validFrom"].get(nb) for _, nb, _ in links] if v] or [0.0])
            manual = (al.get("manual") or {}).get(d)
            if manual is not None:                                          # F-89: user-set delay/polarity for this pair
                delay[d], pol[d] = int(manual["delaySamples"]), int(manual["polarity"])
                scanned.add(d)
                warnings.append(f"alignment-manual: {d} delay {delay[d]} samples, polarity {pol[d]:+d} set by the user "
                                f"(not scanned)")
                pairs_out.append({"driver": d, "alignedTo": links[0][1], "edge": links[0][2]["id"],
                                  "inputs": list(dict.fromkeys(i for i, _, _ in links)), "delaySamples": delay[d],
                                  "delayMs": delay[d] / grid.sr * 1e3, "polarity": pol[d], "manual": True})
                if plan.kind(d) == "sub" and legacy_alignment is None:
                    legacy_alignment = {"subDelaySamples": delay[d], "subDelayMs": delay[d] / grid.sr * 1e3,
                                        "polarity": pol[d], "lossDb": None, "worstDb": None, "lossNoAlignDb": None,
                                        "scan": None, "manual": True}
                continue
            if vf > al_d["bandHz"][0]:
                width = np.log2(al_d["bandHz"][1] / vf) if vf < al_d["bandHz"][1] else 0.0
                if width < 0.5:                                         # AE audit #32: skip the pair, never refuse
                    # the reason runs up to the first ';' (the UI shows it): no decimal point in it
                    warnings.append(f"alignment-skipped: {d} at {fc} Hz: too little of its alignment band lies above what "
                                    f"the measurement could hear (from {vf:.0f} Hz, the test signal's protection "
                                    f"high-pass); only {width:.2f} oct are usable, so it plays with delay 0 and normal "
                                    f"polarity. Lower the protection high-pass, or set the delay and polarity by hand "
                                    f"(F-89, E-03b).")
                    continue
                if width < 1.0:
                    warnings.append(f"alignment-band-narrow: {d} at {fc} Hz: alignment over {vf:.0f}–"
                                    f"{al_d['bandHz'][1]:.0f} Hz only ({width:.2f} oct; stimulus protection HP)")
                al_d["bandHz"] = [vf, al_d["bandHz"][1]]
            if fc >= 500:
                # F-83a: HF pairs scan ±4/fc around the measured arrival difference (no jump to a remote lobe)
                dt = float(np.median([a["tPeak"][(p, d)] - a["tPeak"][(p, nb)] for p in a["positions"]
                                      for _, nb, _ in links]))
                c0, half = int(round(dt * grid.sr)), int(round(4 / fc * grid.sr))
                lo_k, hi_k = max(k_lo, c0 - half), min(k_hi, c0 + half)
                if lo_k > hi_k:
                    lo_k = hi_k = min(max(c0, k_lo), k_hi)
                al_d["delayRangeMs"] = [lo_k / grid.sr * 1e3, hi_k / grid.sr * 1e3]
            low_snr = _alignment_low_snr(a, [d] + [nb for _, nb, _ in links], al_d["bandHz"], grid)
            if low_snr is not None:
                warnings.append(f"alignment-low-snr: {d} at {fc} Hz: SNR_β(1/12 oct) < 20 dB over {low_snr:.0f} % of "
                                f"the alignment band (F-89)")
            res = align.scan(pairs, hn, H[d], grid, al_d)
            delay[d], pol[d] = res["subDelaySamples"], res["polarity"]
            scanned.add(d)
            per_input = {}
            for i in dict.fromkeys(i for i, _, _ in links):
                sub_pairs = [(gx(p, i, nb), gx(p, i, d)) for p in a["positions"] for ii, nb, _ in links if ii == i]
                sub_h = [delayed(nb) for p in a["positions"] for ii, nb, _ in links if ii == i]
                bl, bh = al_d["bandHz"]
                rot = pol[d] * np.exp(-2j * np.pi * grid.fl[(grid.fl >= bl) & (grid.fl <= bh)] * delay[d] / grid.sr)
                per_input[i] = align.pair_loss_at(sub_pairs, sub_h, H[d], grid, al_d, rot)
            pairs_out.append({"driver": d, "alignedTo": [nb for _, nb, _ in links][0], "edge": links[0][2]["id"],
                              "inputs": list(per_input), "delaySamples": delay[d], "delayMs": delay[d] / grid.sr * 1e3,
                              "polarity": pol[d], "lossDb": res["lossDb"], "worstDb": res["worstDb"],
                              "lossNoAlignDb": res["lossNoAlignDb"], "lossPerInputDb": per_input, "scan": res["scan"]})
            r_lo = int(round(al_d["delayRangeMs"][0] * 1e-3 * grid.sr))
            r_hi = int(round(al_d["delayRangeMs"][1] * 1e-3 * grid.sr))
            if delay[d] in (r_lo, r_hi):
                warnings.append(f"alignment-at-range-limit: {d} delay {delay[d]} samples is at the end of "
                                f"{al['delayRangeMs']} ms; move the driver or choose another preset (F-34)")
            if plan.kind(d) == "sub" and legacy_alignment is None:
                legacy_alignment = res
    # causality (F-85): with 'delay-mains' one offset per component makes every delay ≥ 0 (live); with 'advance-sub'
    # the pre-delay covers negative delays and the method stays as in design_fir (A8)
    offset = {}
    for comp in a["comps"]:
        o = 0
        if al.get("negativeDelay", "advance-sub") == "delay-mains":
            o = max(0, -min(delay[d] for d in comp["drivers"]))
        offset[comp["id"]] = o
    total = {d: delay[d] + offset[a["comp_of"][d]["id"]] for d in drivers}
    for d in drivers:
        if d in scanned:
            # one expression, exactly as design_fir (H·pol·delay): splitting it changes the last bit (A8 bit-exactness)
            H[d] = H[d] * pol[d] * np.exp(-2j * np.pi * f * total[d] / grid.sr) if total[d] != 0 else H[d] * pol[d]
        elif total[d] != 0:
            H[d] = H[d] * np.exp(-2j * np.pi * f * total[d] / grid.sr)
    extra = {d: max(0, int(total[d])) for d in drivers}
    alignment = None
    if pairs_out:
        alignment = dict(legacy_alignment) if legacy_alignment is not None else {
            "subDelaySamples": None, "subDelayMs": None, "polarity": None, "lossDb": None, "worstDb": None,
            "lossNoAlignDb": None, "scan": None}
    if pairs_out and not legacy:
        alignment["drivers"] = {d: {"delaySamples": int(total[d]), "delayMs": total[d] / grid.sr * 1e3,
                                    "polarity": pol[d], "scanned": d in scanned} for d in drivers}
        alignment["pairs"] = pairs_out
        alignment["offsetSamples"] = offset

    # windowing
    fp, ck = params["fir"], params["checks"]
    pre, length = fir.fir_lengths(fp, grid.sr)
    taps, Hw, lost = {}, {}, {}
    for d in drivers:
        taps[d], Hw[d], lost[d] = fir.to_fir(H[d], grid, fp)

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
        # F-42: a trim ≥ −0.5 dB is silent (the value is in checks.cutOnlyTrimDb); only larger trims are reported
        if trim_db < -3.0:                                                  # AE audit #36: a warning, export allowed
            warnings.append(f"cut-only-trim-excessive: {trim_db:+.2f} dB of trim on all channels (the filters "
                            f"would otherwise boost by up to {worst:+.2f} dB somewhere). The filters still only cut and "
                            "can be exported; you lose that much loudness. Usually fir.preS is too short for the phase "
                            "correction (F-42).")
        elif trim_db < -0.5:
            warnings.append(f"cut-only-trim-large: all channels trimmed by {trim_db:+.2f} dB (max gain was "
                            f"{worst:+.2f} dB); usually fir.preS too short for the phase correction (F-42)")

    chk = {"maxGainDb": {}, "maxGainAtHz": {}, "maxGainDbFloat32": {}, "maxGainDb10to20k": {}, "cutOnlyTrimDb": trim_db,
           "firErrorDb": {}, "firErrorDeg": {}, "truncationDb": {}}
    sel1020 = (f >= 10) & (f <= 20000)
    filters = []
    for d in drivers:
        r = fir.checks(H[d], Hw[d], grid, ck["errorBandHz"], gb, ck["errorFloorDb"])
        chk["maxGainDb"][d], chk["maxGainAtHz"][d] = fir.max_gain_padded(taps[d], grid.sr, gb)
        chk["maxGainDbFloat32"][d] = g32[d][0]
        chk["maxGainDb10to20k"][d] = _gain_db(Hw[d], sel1020)[0]
        chk["firErrorDb"][d] = r["firErrorDb"]; chk["firErrorDeg"][d] = r["firErrorDeg"]
        chk["truncationDb"][d] = lost[d]
        flt = {"out": plan.by_id[d]["out"], "role": d, "taps": _f32(taps[d]), "sampleRate": grid.sr,
               "preDelaySamples": pre, "extraDelaySamples": extra[d], "lengthSamples": length}
        if not legacy:
            flt["driver"] = d
        filters.append(flt)
    if any(chk["firErrorDb"][r] > FIR_TRUNC_DB or chk["firErrorDeg"][r] > FIR_TRUNC_DEG for r in chk["firErrorDb"]):
        warnings.append("fir-truncation-large: FIR vs ideal " + ", ".join(
            f"{r} {chk['firErrorDb'][r]:.2f} dB/{chk['firErrorDeg'][r]:.1f}°" for r in chk["firErrorDb"])
            + f" (> {FIR_TRUNC_DB} dB or > {FIR_TRUNC_DEG}°; fir.preS/postS too short, F-45)")
    chk["cutOnlyPass"] = bool(all(v <= 0.0 for v in chk["maxGainDb"].values())
                              and all(v <= 0.0 for v in chk["maxGainDbFloat32"].values()))   # #36: trim no longer counts
    if not chk["cutOnlyPass"]:
        warnings.append("cut-only-violated: export must be blocked (D-002)")

    # D3: pre-ringing, makeup (F-87, over the inputs' reference drivers), predictions, filter curves
    pre_r = {r: fir.pre_ringing(taps[r], pre, grid.sr) for r in taps}
    refs = list(dict.fromkeys(plan.ref_driver(i["id"]) for i in plan.inputs if plan.of_input[i["id"]]))
    mk = params["makeup"]
    makeup, makeup_raw = predict.makeup_db(a["X"], Hw, a["positions"], refs, grid, a["widths"], mk["bandHz"],
                                           mk["roundDb"])
    if makeup > MAKEUP_MAX_DB:                  # F-87a: > +12 dB on cut-only filters is never a real room correction
        warnings.append(f"makeup-implausible: the make-up would be {makeup:+.1f} dB; the levels of the outputs differ too "
                        "much to propose a make-up gain; check the level-outlier warning or the speaker setup (F-87a)")
        makeup = None
    terms = {i["id"]: [(d, g) for d, g in plan.of_input[i["id"]] if d in Hw] for i in plan.inputs}
    keys = {i: ("+".join(d for d, _ in t) if legacy else i) for i, t in terms.items()}
    pr = predict.predictions_routed(a["X"], Hw, a["positions"], terms, keys, grid,
                                    a["averager"] if a["averager"].bass else None)
    fmag, fph, fgd = predict.filter_curves(Hw, grid)
    per_pos = {d: {p: _f32(db_pow(smooth(abs(a["X"][(p, d)]) ** 2, f, grid.fl, a["widths"])))
                   for p in a["positions"]} for d in drivers}

    cal = a["cal"]
    curves = {
        "measured": {k: _f32(v) for k, v in a["M"].items()},
        "measuredPerPosition": per_pos,
        "target": _f32(a["T"]),
        "correction": {k: _f32(v) for k, v in a["C"].items()},
        "rolloffModel": _f32([]) if R is None else _f32(R),          # empty = no model (no low driver, no override)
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

    excl_target = set(params["level"].get("excludeFromTarget") or [])
    level = {"targetLevelDb": float(a["L0"]) if len(a["comps"]) == 1 else None,
             "perChannelDb": {k: float(v) for k, v in a["levels"].items()},
             "dipsHz": {k: [list(d) for d in v] for k, v in a["dips"].items()}}
    if not legacy:
        level["components"] = [{"id": c["id"], "inputs": c["inputs"], "drivers": c["drivers"],
                                "targetLevelDb": float(c["L0"])} for c in a["comps"]]
        for c in a["comps"]:
            med = float(np.median([a["levels"][d] for d in c["drivers"]]))
            for d in c["drivers"]:
                if abs(a["levels"][d] - med) > 6:
                    tail = ("; excluded from the common level (level.excludeFromTarget)" if d in excl_target else
                            "; exclude it from the common level if it plays something unrelated")
                    warnings.append(f"level-outlier: driver {d} level {a['levels'][d]:.1f} dB is > 6 dB from the "
                                    f"component median {med:.1f} dB (F-82){tail}")
    if excl_target & set(drivers):                  # contract: present only as a non-empty list
        level["excludedFromTarget"] = sorted(excl_target & set(drivers))
    if excl_target:
        unknown = sorted(excl_target - set(drivers))
        if unknown:
            warnings.append(f"exclude-unknown-driver: level.excludeFromTarget names {', '.join(unknown)}, "
                            "which is not a driver of this design")
    result = {
        # AE audit #30: an uncalibrated design records that it was made uncalibrated (the contract's micCal null rule)
        "schemaVersion": 1, "designVersion": DESIGN_VERSION,
        "params": params if cal is not None else dict(params, allowUncalibrated=True),
        "createdAt": None, "runtimeMs": None,
        "positions": list(a["positions"]),
        "unverifiedTakes": {"used": a["usedUnverified"], "excluded": a["excludedUnverified"]},   # F-120 (D-047)
        "inputOverrides": input_ovr,                                    # D-064: overrides on the input takes
        "overrides": [],                                                # D-064: filled by the JS client (active at request)
        "micCal": None if cal is None else {"id": cal.get("id", params.get("micCalId")), "sha256": cal.get("sha256"),
                                            "orientation": cal.get("orientation")},
        "grid": {"f": _f32(grid.fl)},
        "filters": filters,
        # per filter: pre-delay + the (positive) alignment delay it carries (F-34/F-85; dj: sub = pre + k)
        "latencyMs": {r: (pre + extra[r]) / grid.sr * 1e3 for r in extra},
        "latencyMaxMs": max((pre + extra[r]) / grid.sr * 1e3 for r in extra),
        "alignment": alignment,
        "level": level,
        "makeupDb": makeup, "splOffsetDb": None,
        "checks": chk,
        "preRinging": pre_r,
        "curves": curves,
        "diagnostics": diag,
        "warnings": warnings,
    }
    if not legacy:
        result["bands"] = a["bandInfo"]
        result["routing"] = {"matrix": plan.topology["routes"], "summing": [
            {"driver": d, "inputs": [i for i, _ in plan.feeds[d]],
             "statement": f"Driver {plan.by_id[d].get('name', d)} must be fed with "
                          + " + ".join(f"{i}·10^({20 * np.log10(g):g}/20)" for i, g in plan.feeds[d])
                          + ", summed before its filter. If your system averages over the inputs instead of summing, "
                            f"add +{20 * np.log10(len(plan.feeds[d])):.2f} dB on that driver. No further delay, polarity "
                            "or EQ on any driver path (delay and polarity are in the taps)."}
            for d in drivers if len(plan.feeds[d]) > 1]}
    if ap_validation:
        result["phaseCorrection"] = ap_validation
    result["validFromHz"] = {d: (None if v is None else float(v)) for d, v in a["validFrom"].items()}   # E-03b
    if internal:
        result["_internal"] = {"grid": grid, "gainBandHz": gb, "H": H, "Hw": Hw, "X": a["X"], "AP": AP, "Rmin": Rmin,
                               "R": R, "T": a["T"], "M": a["M"], "C": a["C"], "taps": taps, "plan": plan}
    result["runtimeMs"] = (time.perf_counter() - t_start) * 1e3
    return result

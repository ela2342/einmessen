"""US-012: predicted response at a measured position for a given design, and the verified-vs-predicted comparison
(architecture §13.5; method: audio-engineer, US-012 answers).

predict_at: the filters are evaluated as exported (exact DFT of the float32 taps, t = 0 at preDelaySamples; polarity and
alignment delay are in the taps). X_d of the design take at that position exactly as in the design (IR window, N, cal
after the window, t0S − timeRefS). Per input Z_i = Σ_d g·X_d·Hw_d. Curves calibrated (A21: never applyCal).

compare_verify (one implementation; the UI only displays): per input, the verify measurement H_i (raw → calibrated here,
same window/N/cal as the design) vs Z_i at 1/3 oct, level-aligned over 500 Hz–2 kHz, inside the union of the feeding
drivers' correction bands ∩ 35 Hz–12.5 kHz, tolerance ±1.5 dB. Excluded (union, reason per band): (a) level.dipsHz of the
feeding drivers, (b) position nulls of Z_i (> 10 dB below its 1-oct running median, ± 1/12 oct), (c) SNR_β(1/3 oct)
< 20 dB of the verify measurement. Timing per shared crossover: both referenced to their own t_peak,
ΔGD_xo = [GD(H) over [0.45, 2]·fc − GD(H) over 1–4 kHz] − [same for Z], 1/12-oct complex smoothing, band means;
tolerance ±0.25 ms (informational if the mic is not at P). Polarity: sign(Re Σ conj(Z)·H) over the xo band.
"""
import numpy as np

from . import spectra, topology
from .design import DESIGN_VERSION, _driver_spectra, _has_data, _peak_time, _resolve_cal, is_unverified
from .grid import make_grid
from .predict import group_delay_ms
from .smoothing import db_pow, smooth

NOTES = {
    "average-no-take": "No design measurement at this position: compared with the predicted average over all positions. "
                       "Deviations below about 300 Hz are expected, because room modes depend on position.",
    "no-snr": "The verify measurement carries no noise estimate (sigma2Raw): no SNR exclusion applied.",
    # 'input-unmatched' is built with the ids at hand (see compare_verify)
    "timing-informational": "The mic is not at the design position: timing is informational only.",
    "take-unverified": "For your information: the design measurement at this position is unverified (its clock-slip "
                       "check was inconclusive). It is used as measured; measuring this position again would confirm it.",
    "take-invalid": "For your information: the measurement marked the design take at this position as not ok. Where "
                    "it carries data it is used as measured (the result there may be off); a take without data is "
                    "replaced by the predicted average. Measure this position again for a result you can rely on.",
    "polarity-inconclusive": "Polarity could not be judged at a crossover (|ρ| < 0.3); see the magnitude check.",
}
DEV_TOL_DB, TIMING_TOL_MS, SNR_MIN_DB, NULL_DB = 1.5, 0.25, 20.0, 10.0
# design-spec v1.14 F-112: timing and polarity are judged in the LOW driver's half of the crossover, where its share
# of the sum dominates (over [0.45, 2]·fc a low-driver error is diluted and the band-mean GD of a sum jumps at nulls).
# High-side reference band: 1–4 kHz for a sub/main crossover, else [1.33, 3.3]·fc (mirrors the low side).
TIMING_BAND_FC, POLARITY_BAND_FC, REF_BAND_FC = (0.3, 0.75), (0.45, 1.0), (1.33, 3.3)
POLARITY_MIN_RHO = 0.3                         # |ρ| below → 'polarity-inconclusive' (F-112b)
GUIDE_HZ, ALIGN_HZ, GD_REF_HZ = (35.0, 12500.0), (500.0, 2000.0), (1000.0, 4000.0)
# engine-spec E-96 (AE): against the predicted AVERAGE (no take at the mic's position) the live status is judged from
# 200 Hz only (the bass varies ≈ ±10 dB between seats; below it is information only)
AVERAGE_STATUS_FROM_HZ = 200.0


def verify_window(params):
    """IR window for a verify measurement: the design window, opened on the left to −max(0.6 s, preS + 0.1 s) so the
    filters' pre-ringing is kept (design-spec F-113; METHOD §11: live checks −0.6 … +0.5 s). The prediction Z keeps the
    design window (its pre-ringing is in Hw); only the verify H needs the longer start."""
    w = dict(params["irWindow"])
    w["startS"] = -max(0.6, params["fir"]["preS"] + 0.1)
    w["fadeInS"] = 0.05
    return w


def _f32(a):
    return None if a is None else np.asarray(a, dtype=np.float32)


def _note(code):
    return {"code": code, "text": NOTES[code]}


def _take_notes(pz):
    """the information note for a used unverified design take (never an exclusion, owner 2026-12-26)."""
    if not isinstance(pz, dict):
        return []
    return ([_note("take-invalid")] if pz["m"].get("status", "ok") != "ok" else []) + \
           ([_note("take-unverified")] if is_unverified(pz["m"]) else [])


def _take(measurements, position_id, measurement_id, params=None):
    if measurement_id is not None:
        ms = [m for m in measurements if m["id"] == measurement_id]
        if not ms:
            raise ValueError(f"predict: measurement {measurement_id!r} not loaded")
    else:
        ms = [m for m in measurements if m["positionId"] == position_id and m.get("kind", "design") != "verify"]
        if len(ms) > 1:
            raise ValueError(f"predict: {len(ms)} design measurements at position {position_id!r}; pass measurementId")
    if not ms:
        return None
    m = ms[0]
    if m.get("kind", "design") == "verify":
        raise ValueError(f"predict: measurement {m['id']} is a verify measurement, not a design input")
    if m.get("status", "ok") != "ok" and not _has_data(m):
        return "invalid"                                                # no data (aborted/refused): the average instead
    return m                                                            # unverified takes are used (owner, 2026-12-26)


def _resmooth_log(db, fl, width_oct):
    """Power box average over ±width/2 octave on a log grid (for curves that exist only on FL)."""
    p = 10 ** (np.asarray(db, dtype=float) / 10)
    lf = np.log2(fl)
    cs = np.concatenate([[0], np.cumsum(p)])
    i0 = np.searchsorted(lf, lf - width_oct / 2)
    i1 = np.maximum(np.searchsorted(lf, lf + width_oct / 2, side="right"), i0 + 1)
    return db_pow((cs[i1] - cs[i0]) / (i1 - i0))


def _band_mean(v, fl, lo, hi):
    sel = (fl >= lo) & (fl <= hi)
    return float(np.mean(v[sel])) if np.any(sel) else float("nan")


def _gd_xo_minus_ref(Z, grid, fc):
    """Predicted: band-mean GD over [0.45, 2]·fc minus band-mean GD over 1–4 kHz (1/12-oct complex smoothing), ms."""
    gd = group_delay_ms(smooth(Z, grid.f, grid.fl, 1 / 12), grid.fl)
    return _band_mean(gd, grid.fl, 0.45 * fc, 2 * fc) - _band_mean(gd, grid.fl, *GD_REF_HZ)


def _phase_slope_ms(H, Z, grid, lo, hi):
    """GD(H) − GD(Z) over [lo, hi] as the weighted least-squares phase slope of the 1/12-oct smoothed cross-spectrum
    H·conj(Z) (weights |H|·|Z|) — robust where the band-mean GD of a sum jumps at nulls."""
    sel = (grid.fl >= lo) & (grid.fl <= hi)
    fl = grid.fl[sel]
    xs = smooth(H * np.conj(Z), grid.f, fl, 1 / 12)
    w = np.sqrt(np.abs(smooth(np.abs(H) * np.abs(Z), grid.f, fl, 1 / 12)))
    ph = np.unwrap(np.angle(xs))
    om = 2 * np.pi * fl
    A = np.vstack([om, np.ones_like(om)]).T * w[:, None]
    return float(-np.linalg.lstsq(A, ph * w, rcond=None)[0][0] * 1e3)


def _ir_peak(Z, n, sr):
    """Arrival of a spectrum's impulse response (parabolic peak of |irfft|; indices past n/2 are negative time)."""
    h = np.abs(np.fft.irfft(Z, n))
    i = int(np.argmax(h))
    a, b, c = h[i - 1], h[i], h[(i + 1) % n]
    den = a - 2 * b + c
    d = 0.5 * (a - c) / den if den != 0 else 0.0
    k = i + d
    return (k - n if k > n / 2 else k) / sr


def _xo_edges(plan, inp):
    """Crossover edges between the drivers of one input (where timing can be checked)."""
    ds = [d for d, _ in plan.of_input[inp]]
    out = {}
    for d in ds:
        for nb, e in plan.neighbours(inp, d):
            out[e["id"]] = e
    return list(out.values())


def _prediction(measurements, params, filters, mic_cal, position_id, measurement_id, cache):
    """Complex Z_i per input at the take (+ context), or None if there is no take."""
    m = _take(measurements, position_id, measurement_id, params)
    if m is None or m == "invalid":
        return m
    plan = topology.resolve(params, measurements)
    cal = _resolve_cal(params, mic_cal)
    grid = make_grid(params, m["sampleRate"])
    cal_inv = None if cal is None else 10 ** (-spectra.cal_db_on(grid.f, cal) / 20)
    by_role = {f.get("driver") or f["role"]: f for f in filters}
    drivers = [d["id"] for d in plan.drivers if d["id"] in by_role and plan.feeds[d["id"]]]
    if not drivers:
        raise ValueError("predict: the filters match no driver of the design's topology")
    X, _ = _driver_spectra(m, plan, drivers, grid, params, cal_inv, cal is not None, cache)
    Hw = {}
    for d in drivers:
        flt = by_role[d]
        if int(flt.get("sampleRate", grid.sr)) != grid.sr:
            raise ValueError(f"predict: filter {d} is at {flt.get('sampleRate')} Hz, the take at {grid.sr} Hz")
        y = np.asarray(flt["taps"], dtype=np.float32).astype(float)
        Hw[d] = np.fft.rfft(y, grid.n) * np.exp(2j * np.pi * grid.f * int(flt["preDelaySamples"]) / grid.sr)
    legacy = plan.legacy
    Z, keys = {}, {}
    for i in plan.inputs:
        terms = [(d, g) for d, g in plan.of_input[i["id"]] if d in Hw]
        if not terms:
            continue
        z = None
        for d, g in terms:
            term = X[d] * Hw[d]
            if g != 1:
                term = term * g
            z = term if z is None else z + term
        Z[i["id"]] = z
        keys[i["id"]] = "+".join(d for d, _ in terms) if legacy else i["id"]
    return {"m": m, "plan": plan, "cal": cal, "cal_inv": cal_inv, "grid": grid, "X": X, "Hw": Hw, "Z": Z,
            "keys": keys, "drivers": drivers}


def _mic(cal, params):
    return None if cal is None else {"id": cal.get("id", params.get("micCalId")), "sha256": cal.get("sha256"),
                                     "orientation": cal.get("orientation")}


def predict_at(measurements, params, filters, mic_cal, position_id, measurement_id=None, cache=None,
               predicted_average=None, grid_f=None, design_mic_cal=None):
    """PredictResult (architecture §13.5). filters: DesignResult.filters (float32 taps, preDelaySamples)."""
    pz = _prediction(measurements, params, filters, mic_cal, position_id, measurement_id, cache)
    extra_notes = []
    if pz == "invalid":
        pz, extra_notes = None, [_note("take-invalid")]
    if pz is None:
        if predicted_average is None or grid_f is None:
            raise ValueError(f"predict: no design measurement at position {position_id!r} and no predictedAverage")
        fl = np.asarray(grid_f, dtype=float)
        pa = np.asarray(predicted_average, dtype=float)
        curve = {"magDb6": _f32(pa), "magDb3": _f32(_resmooth_log(pa, fl, 1 / 3))}
        # the spatial average is one curve (over positions × inputs); listed under every input key like 'position'
        plan = topology.resolve(params, measurements)
        legacy = plan.legacy
        keys = ["+".join(d for d, _ in plan.of_input[i["id"]]) if legacy else i["id"]
                for i in plan.inputs if plan.of_input[i["id"]]]
        return {"schemaVersion": 1, "source": "average", "positionId": position_id, "measurementId": None,
                "designVersion": DESIGN_VERSION, "grid": {"f": _f32(fl)},
                "inputs": {k: dict(curve) for k in keys},
                "drivers": None, "timing": None, "micCal": design_mic_cal,
                "notes": extra_notes + [_note("average-no-take")]}
    grid, plan = pz["grid"], pz["plan"]
    inputs, timing = {}, {}
    for i, z in pz["Z"].items():
        P = abs(z) ** 2
        inputs[pz["keys"][i]] = {"magDb6": _f32(db_pow(smooth(P, grid.f, grid.fl, 1 / 6))),
                                 "magDb3": _f32(db_pow(smooth(P, grid.f, grid.fl, 1 / 3)))}
        tp = _ir_peak(z, grid.n, grid.sr)
        zr = z * np.exp(2j * np.pi * grid.f * tp)
        timing[pz["keys"][i]] = {"tPeakS": tp, "edges": [
            {"edge": e["id"], "fcHz": e["fcHz"], "gdXoMinusRefMs": _gd_xo_minus_ref(zr, grid, e["fcHz"])}
            for e in _xo_edges(plan, i)]}
    drv = {d: {"magDb3": _f32(db_pow(smooth(abs(pz["X"][d] * pz["Hw"][d]) ** 2, grid.f, grid.fl, 1 / 3)))}
           for d in pz["drivers"]}
    return {"schemaVersion": 1, "source": "position", "positionId": pz["m"]["positionId"],
            "measurementId": pz["m"]["id"], "designVersion": DESIGN_VERSION, "grid": {"f": _f32(grid.fl)},
            "inputs": inputs, "drivers": drv, "timing": timing, "micCal": _mic(pz["cal"], params), "notes": _take_notes(pz)}


# ---------------------------------------------------------------------------------------------------- comparison
def _bands_from_mask(mask, fl, reason):
    out, i = [], 0
    while i < len(mask):
        if mask[i]:
            j = i
            while j + 1 < len(mask) and mask[j + 1]:
                j += 1
            out.append({"loHz": float(fl[i]), "hiHz": float(fl[j]), "reason": reason})
            i = j + 1
        else:
            i += 1
    return out


def _match_inputs(vm, plan, input_map):
    """{design input id: verify ChannelResult}. A verify channel's inputId (required, §13.5) names a SESSION input;
    it is mapped through input_map (session inputId → design input id) when given, else must equal a design input id.
    No implicit guessing (architect): pre-topology designs get an explicit input_map from the UI."""
    ids = {i["id"] for i in plan.inputs}
    out, unmatched = {}, []
    for ch in vm["channels"]:
        vid = ch["inputId"]
        target = (input_map or {}).get(vid, vid)
        if target in ids and target not in out:
            out[target] = ch
        else:
            unmatched.append(vid)
    return out, unmatched


def _compare_band(design, plan, feeding):
    """F-111 comparison band: union of the feeding drivers' correction bands ∩ GUIDE_HZ."""
    corr_bands = {d: tuple(v["correctionHz"]) for d, v in (design.get("bands") or {}).items()}
    params = design["params"]
    cb = [corr_bands[d] for d in feeding if d in corr_bands]
    if not cb:
        cb = [tuple(params["correction"]["bandsHz"].get(d) or params["correction"]["bandsHz"][plan.kind(d)])
              for d in feeding]
    return max(GUIDE_HZ[0], min(b[0] for b in cb)), min(GUIDE_HZ[1], max(b[1] for b in cb))


def _static_exclusions(design, feeding, fl, grid, pred6, hw):
    """F-111 exclusions that don't depend on the verify/live measurement: (a) the design's level.dipsHz of the feeding
    drivers, (b) position nulls of the 1/6-oct prediction (> NULL_DB below its 1-oct running median, ± 1/12 oct; only
    with a take, pred6 not None), (d) E-03b: below a driver's validFromHz where its filter still passes (|Hw| > −20 dB;
    only with Hw). One implementation for compare_verify and prediction_mask."""
    level = design.get("level") or {}
    excl = []
    for d in feeding:
        for a, b in (level.get("dipsHz") or {}).get(d, []):
            excl.append({"loHz": float(a), "hiHz": float(b), "reason": f"design-dip:{d}"})
    if pred6 is not None:
        lf = np.log2(fl)
        med = np.array([np.median(pred6[(lf >= x - 0.5) & (lf <= x + 0.5)]) for x in lf])
        null = pred6 < med - NULL_DB
        grow = np.zeros_like(null)
        for k in np.flatnonzero(null):
            grow |= np.abs(lf - lf[k]) <= 1 / 12
        excl += _bands_from_mask(grow, fl, "position-null")
    vfrom = design.get("validFromHz") or {}
    if hw is not None:
        for d in feeding:
            vf = vfrom.get(d)
            if vf and d in hw:
                h = db_pow(smooth(abs(hw[d]) ** 2, grid.f, fl, 1 / 3))
                excl += _bands_from_mask((fl < vf) & (h > -20), fl, f"stimulus-hp:{d}")
    return excl


def prediction_mask(measurements, design, mic_cal, position_id=None, measurement_id=None, cache=None):
    """PredictionMask (US-024 live monitor): the static half of compare_verify, computed once per design × position, so
    live judging and Verify use identical rules (F-111). Per input and for the 'average' (what a mic hears with the
    whole programme playing): the comparison band, the excluded bands with reasons, and the 1/6-oct predicted response
    on FL. With a design take at position_id: that position's prediction (atMeasuredPosition true, position nulls
    excluded); otherwise the design's predicted average (no position nulls, like compare_verify's 'average' source).
    Low SNR is the live side's (per frame)."""
    params, filters = design["params"], design["filters"]
    plan = topology.resolve(params, measurements)
    pz, notes = None, []
    if position_id is not None:
        pz = _prediction(measurements, params, filters, mic_cal, position_id, measurement_id, cache)
        if pz == "invalid":
            notes.append(_note("take-invalid"))
            pz = None
        notes += _take_notes(pz)
        if pz is None:
            notes.append(_note("average-no-take"))
    fl = pz["grid"].fl if pz is not None else np.asarray(design["grid"]["f"], dtype=float)
    grid = pz["grid"] if pz is not None else None
    routed = [i for i in plan.inputs if plan.of_input[i["id"]]]
    inputs, avg_pow, all_feeding, all_excl = {}, [], [], []
    if pz is None:
        pa = np.asarray(design["curves"]["predictedAverage"], dtype=float)
    for i in routed:
        iid = i["id"]
        feeding = [d for d, _ in plan.of_input[iid]]
        all_feeding += [d for d in feeding if d not in all_feeding]
        if pz is not None and iid in pz["Z"]:
            P = abs(pz["Z"][iid]) ** 2
            pred6 = db_pow(smooth(P, grid.f, fl, 1 / 6))
            avg_pow.append(10 ** (pred6 / 10))
            excl = _static_exclusions(design, feeding, fl, grid, pred6, pz["Hw"])
            key = pz["keys"][iid]
        else:
            pred6 = pa
            excl = _static_exclusions(design, feeding, fl, grid, None, None)
            key = "+".join(feeding) if plan.legacy else iid
        lo, hi = _compare_band(design, plan, feeding)
        inputs[key] = {"bandHz": [float(lo), float(hi)], "excluded": excl, "predictedDb": _f32(pred6)}
        all_excl += [e for e in excl if e not in all_excl]
    if pz is not None and avg_pow:
        avg = db_pow(np.mean(avg_pow, axis=0))          # power mean over the inputs at this position (as F-87 averages)
    else:
        avg = pa
    lo, hi = _compare_band(design, plan, all_feeding)
    s_lo = lo if pz is not None else max(lo, AVERAGE_STATUS_FROM_HZ)          # E-96
    return {"schemaVersion": 1, "designVersion": DESIGN_VERSION, "positionId": position_id,
            "measurementId": None if pz is None else pz["m"]["id"], "atMeasuredPosition": pz is not None,
            "grid": {"f": _f32(fl)},
            "average": {"bandHz": [float(lo), float(hi)], "statusBandHz": [float(s_lo), float(hi)], "excluded": all_excl,
                        "predictedDb": _f32(avg)},
            "inputs": inputs, "notes": notes}


def compare_verify(measurements, design, mic_cal, verify_measurement, position_id=None, measurement_id=None,
                   mic_at_position=True, cache=None, input_map=None):
    """VerifyComparison: per input deviation (1/3 oct), exclusions with reasons, pass/fail, timing and polarity."""
    vm = verify_measurement
    if vm.get("kind") != "verify":
        raise ValueError("compareVerify: the measurement to check must have kind 'verify'")
    missing = [i for i, ch in enumerate(vm["channels"]) if not ch.get("inputId")]
    if missing:
        raise ValueError(f"compareVerify: verify measurement {vm.get('id')} channels {missing} carry no inputId "
                         "(required for kind 'verify')")
    params, filters = design["params"], design["filters"]
    pos = position_id or vm["positionId"]
    pz = _prediction(measurements, params, filters, mic_cal, pos, measurement_id, cache)
    notes = []
    if pz == "invalid":
        notes.append(_note("take-invalid"))
        pz = None
    notes += _take_notes(pz)
    plan = topology.resolve(params, measurements)
    cal = _resolve_cal(params, mic_cal)
    grid = pz["grid"] if pz else make_grid(params, vm["sampleRate"])
    if int(vm["sampleRate"]) != grid.sr:
        raise ValueError(f"compareVerify: verify measurement at {vm['sampleRate']} Hz, design take at {grid.sr} Hz")
    cal_inv = None if cal is None else 10 ** (-spectra.cal_db_on(grid.f, cal) / 20)
    fl = grid.fl
    if pz is None:
        notes.append(_note("average-no-take"))
        avg = np.asarray(design["curves"]["predictedAverage"], dtype=float)
        avg_fl = np.asarray(design["grid"]["f"], dtype=float)
        pred3_avg = np.interp(np.log2(fl), np.log2(avg_fl), _resmooth_log(avg, avg_fl, 1 / 3))
    if not mic_at_position:
        notes.append(_note("timing-informational"))
    out, any_snr = {}, False
    matched, unmatched = _match_inputs(vm, plan, input_map)
    if unmatched:
        notes.append({"code": "input-unmatched",
                      "text": f"Verify channel input(s) {', '.join(unmatched)} match no input of this design "
                              f"({', '.join(i['id'] for i in plan.inputs)}); not compared."})
    for i in plan.inputs:
        iid = i["id"]
        feeding = [d for d, _ in plan.of_input[iid]]
        ch = matched.get(iid)
        if ch is None or not feeding:
            continue
        t0 = float(ch["t0S"]) - float(vm.get("timeRefS") or 0.0)
        H = spectra.spectrum(ch["ir"], t0, grid, verify_window(params), cal_inv)
        ver3 = db_pow(smooth(abs(H) ** 2, grid.f, fl, 1 / 3))
        if pz is not None and iid in pz["Z"]:
            Z = pz["Z"][iid]
            pred3 = db_pow(smooth(abs(Z) ** 2, grid.f, fl, 1 / 3))
            pred6 = db_pow(smooth(abs(Z) ** 2, grid.f, fl, 1 / 6))
        else:
            Z, pred3, pred6 = None, pred3_avg, None
        # band of the comparison: union of the feeding drivers' correction bands ∩ 35 Hz–12.5 kHz
        lo, hi = _compare_band(design, plan, feeding)
        inband = (fl >= lo) & (fl <= hi)
        # exclusions (a) design dips, (b) position nulls of the prediction, (d) stimulus HP: the static part, shared
        # with prediction_mask (live judging, US-024); (c) low SNR of the verify measurement below
        excl = _static_exclusions(design, feeding, fl, grid, pred6, pz["Hw"] if pz is not None else None)
        snr = spectra.snr_beta_db(ch, fl, grid.sr)
        if snr is None:
            any_snr = True
        else:
            excl += _bands_from_mask(snr < SNR_MIN_DB, fl, "low-snr")
        xmask = np.zeros(len(fl), dtype=bool)
        for e in excl:
            xmask |= (fl >= e["loHz"]) & (fl <= e["hiHz"])
        use = inband & ~xmask
        al = use & (fl >= ALIGN_HZ[0]) & (fl <= ALIGN_HZ[1])
        offset = float(np.mean(ver3[al] - pred3[al])) if np.any(al) else float(np.mean(ver3[use] - pred3[use]))
        dev = ver3 - pred3 - offset
        maxdev = float(np.max(np.abs(dev[use]))) if np.any(use) else float("nan")
        res = {"bandHz": [float(lo), float(hi)], "levelOffsetDb": offset, "verifiedDb3": _f32(ver3),
               "predictedDb3": _f32(pred3), "deviationDb3": _f32(dev), "used": use.astype(np.float32),   # 0/1, Float32 (persistable)
               "excluded": excl, "maxAbsDeviationDb": maxdev, "pass": bool(np.any(use) and maxdev <= DEV_TOL_DB),
               "toleranceDb": DEV_TOL_DB, "timing": []}
        if Z is not None:
            tz, th = _ir_peak(Z, grid.n, grid.sr), _ir_peak(H, grid.n, grid.sr)
            zr, hr = Z * np.exp(2j * np.pi * grid.f * tz), H * np.exp(2j * np.pi * grid.f * th)
            for e in _xo_edges(plan, iid):
                fc = e["fcHz"]
                low_is_sub = any(plan.kind(d) == "sub" and plan.by_id[d]["band"].get("high") == e["id"]
                                 for d, _ in plan.of_input[iid])
                ref = GD_REF_HZ if low_is_sub else (REF_BAND_FC[0] * fc, REF_BAND_FC[1] * fc)
                # ΔGD = [GD(H) in the timing band − GD(H) in the high-side reference] − [same for Z] (F-112)
                dgd = (_phase_slope_ms(hr, zr, grid, TIMING_BAND_FC[0] * fc, TIMING_BAND_FC[1] * fc)
                       - _phase_slope_ms(hr, zr, grid, *ref))
                band = (grid.f >= POLARITY_BAND_FC[0] * fc) & (grid.f <= POLARITY_BAND_FC[1] * fc)
                rho = float(np.real(np.sum(np.conj(zr[band]) * hr[band])) / np.sum(np.abs(zr[band]) * np.abs(hr[band])))
                pol = None if abs(rho) < POLARITY_MIN_RHO else (1 if rho > 0 else -1)
                if pol is None:
                    notes.append(_note("polarity-inconclusive"))
                res["timing"].append({"edge": e["id"], "fcHz": fc, "referenceHz": [float(ref[0]), float(ref[1])],
                                      "deltaGdMs": dgd, "toleranceMs": TIMING_TOL_MS, "polarityCorrelation": rho,
                                      "withinTolerance": bool(abs(dgd) <= TIMING_TOL_MS), "polarity": pol,
                                      "polarityOk": pol != -1, "informational": not mic_at_position})
        res["pass"] = res["pass"] and all(t["polarityOk"] and (t["withinTolerance"] or t["informational"])
                                          for t in res["timing"])
        key = pz["keys"][iid] if pz is not None and iid in pz["keys"] else iid
        out[key] = res
    if any_snr:
        notes.append(_note("no-snr"))
    return {"schemaVersion": 1, "positionId": pos, "verifyMeasurementId": vm["id"],
            "designMeasurementId": None if pz is None else pz["m"]["id"],
            "source": "position" if pz is not None else "average", "grid": {"f": _f32(fl)}, "inputs": out,
            "micCal": _mic(cal, params), "notes": notes}

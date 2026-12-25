#!/usr/bin/env python3
"""BUG-106 / E-61d: fit REW's effective lower band edge from a rig session (AE item 1; a test tool, not a product feature).

    nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/rew_edge.py tests/live/out/<session>.jsonl

Per 10 s window: the power spectrum of the raw mic audio with the FULL cal correction (reference.py g_db 'iii': no clamp,
held at the file's edges; no high-pass), weighted by a candidate Butterworth high-pass (order 1, 2 or 4, fc 0.5–20 Hz) → the
window's Z Leq + the session's SPL offset; compared with REW's window Leq (its running leq × elapsedTime, mapped onto the
audio clock as analyze.py does). Result: the (order, fc) minimising the median |candidate − REW| over all windows, the
residual's spread, and per-window fc estimates for that order (their median and p10…p90 = the fit's spread).
"""
import json, os, sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import reference as R  # noqa: E402
import analyze as A  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
WINDOW_S = 10.0
FC_GRID = np.round(np.geomspace(0.5, 20, 120), 4)
ORDERS = (1, 2, 4)


def bw_hp_db(f, fc, order):
    with np.errstate(divide="ignore"):
        return -10 * np.log10(1 + (fc / np.maximum(f, 1e-9)) ** (2 * order))


def window_spectra(x, fs, cal, frame0):
    """[(t0, t1)] and the per-window one-sided power spectra (Σ = mean square) × |G_full|²."""
    W = int(WINDOW_S * fs)
    f = np.fft.rfftfreq(W, 1 / fs)
    g2 = np.zeros_like(f)
    g2[1:] = 10 ** (R.g_db(cal, f[1:], "iii") / 10) if cal is not None else 1.0
    spans, P = [], []
    for k in range(0, len(x) - W + 1, W):
        p = np.abs(np.fft.rfft(np.asarray(x[k:k + W], float))) ** 2 / (W * W)
        p[1:-1] *= 2
        P.append(p * g2)
        spans.append(((frame0 + k) / fs, (frame0 + k + W) / fs))
    return f, spans, np.array(P)


def candidate_leq(f, P, off, fc, order):
    w = 10 ** (bw_hp_db(f, fc, order) / 10)
    w[0] = 0
    return 10 * np.log10((P * w).sum(axis=1)) + off


def fit_windows(f, P, off, rew_w):
    """→ the fit dict for window spectra P against REW window Leq rew_w (NaN = no REW data)."""
    ok = np.isfinite(rew_w)
    if not ok.any():
        return {"windows": 0}
    best = None
    for order in ORDERS:
        for fc in FC_GRID:
            d = candidate_leq(f, P, off, fc, order)[ok] - rew_w[ok]
            m = float(np.median(np.abs(d)))
            if best is None or m < best[0]:
                best = (m, float(fc), order, d)
    m, fc, order, d = best
    # per-window fc for the best order: the grid fc whose candidate matches that window's REW Leq best
    per = []
    L = np.array([candidate_leq(f, P, off, c, order) for c in FC_GRID])          # [fc, window]
    for j in np.flatnonzero(ok):
        per.append(float(FC_GRID[int(np.argmin(np.abs(L[:, j] - rew_w[j])))]))
    no_hp = candidate_leq(f, P, off, 1e-6, 1)[ok] - rew_w[ok]
    return {"windows": int(ok.sum()), "order": order, "fcHz": fc, "medianAbsDb": m,
            "residualDb": {"median": float(np.median(d)), "p10": float(np.percentile(d, 10)), "p90": float(np.percentile(d, 90))},
            "perWindowFcHz": {"median": float(np.median(per)), "p10": float(np.percentile(per, 10)), "p90": float(np.percentile(per, 90))},
            "noHighPassMinusRewDb": float(np.median(no_hp))}


def fit(jsonl):
    base, meta, recs, idx, audio = A.load(jsonl)
    fs, off = meta["fs"], meta.get("splOffsetDb") or 0.0
    p = os.path.join(REPO, "tests", "fixtures", "mic", meta.get("calName") or "")
    cal = R.parse_cal(open(p, encoding="latin-1").read()) if meta.get("calName") and os.path.exists(p) else None
    frame0, o0, n = max(A.segments(idx), key=lambda s: s[2])                       # the longest contiguous segment
    f, spans, P = window_spectra(audio[o0:o0 + n], fs, cal, frame0)
    tmap = A.clock_map(recs, fs)
    rew = [r for r in recs if r.get("kind") == "rew" and r.get("ok") and (r.get("body") or {}).get("leq") is not None
           and (r["body"].get("leqWeighting") or r["body"].get("splWeighting")) == "Z"]
    if not rew or tmap is None or not spans:
        return {"windows": 0, "note": "no REW Z Leq or no audio"}
    curve = A.energy_curve(tmap([r["wall"] for r in rew]), [r["body"]["leq"] for r in rew], [r["body"]["elapsedTime"] for r in rew])
    rew_w = A.window_leq(curve, np.array([s[0] for s in spans] + [spans[-1][1]]))
    return {"session": os.path.basename(base), "durationS": float(n / fs), **fit_windows(f, P, off, rew_w)}


if __name__ == "__main__":
    print(json.dumps(fit(sys.argv[1]), indent=1))

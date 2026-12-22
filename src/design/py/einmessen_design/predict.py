"""Predictions and filter curves on the log grid (design_fir main(); METHOD §11).

Per position and main: Z = X_main·Hw_main + X_sub·Hw_sub (complex sum with the windowed filters that actually play).
  predicted        1/6-oct power smoothing of |Z|², dB
  predictedAverage power mean over positions × mains (unweighted, comparable with EA / METHOD §11)
  predictedAverageWeighted  same with the design's weighting blend (only when bass weighting is on)
  systemGroupDelayMedianMs  median over pairs of −dφ/dω after 1/12-oct complex smoothing
"""
import numpy as np

from .smoothing import db_pow, smooth


def group_delay_ms(Z_fl, fl):
    ph = np.unwrap(np.angle(Z_fl))
    return -np.gradient(ph, 2 * np.pi * fl) * 1e3


def predictions(X, Hw, positions, mains, sub_role, grid, averager_weighted=None):
    f, fl = grid.f, grid.fl
    pred, powers, gds, lin_pow = {}, [], [], []
    for p in positions:
        pred[p] = {}
        for m in mains:
            Z = X[(p, m)] * Hw[m]
            key = m
            if sub_role is not None:
                Z = Z + X[(p, sub_role)] * Hw[sub_role]
                key = f"{m}+{sub_role}"
            P = abs(Z) ** 2
            v = db_pow(smooth(P, f, fl, 1 / 6))
            pred[p][key] = v
            powers.append(10 ** (v / 10))
            gds.append(group_delay_ms(smooth(Z, f, fl, 1 / 12), fl))
            if averager_weighted is not None:
                lin_pow.append((p, P))
    avg = db_pow(np.mean(powers, axis=0))
    out = {"predicted": pred, "predictedAverage": avg,
           "systemGroupDelayMedianMs": np.median(np.array(gds), axis=0)}
    if averager_weighted is not None:
        # same blend as the design's M: per position, mean over its mains, then the weighted/blended position average
        per_pos = [np.mean([P for q, P in lin_pow if q == p], axis=0) for p in positions]
        out["predictedAverageWeighted"] = db_pow(smooth(averager_weighted.mean(per_pos), f, fl, 1 / 6))
    return out


def filter_curves(Hw, grid):
    """|Hw| at the nearest rfft bin of each FL point; phase and group delay from 1/12-oct complex smoothing."""
    f, fl = grid.f, grid.fl
    idx = np.clip(np.rint(fl / (grid.sr / grid.n)).astype(int), 0, len(f) - 1)
    mag, ph, gd = {}, {}, {}
    for role, h in Hw.items():
        mag[role] = 20 * np.log10(np.maximum(abs(h[idx]), 1e-15))
        Zs = smooth(h, f, fl, 1 / 12)
        ph[role] = np.degrees(np.angle(Zs))
        gd[role] = group_delay_ms(Zs, fl)
    return mag, ph, gd


def makeup_db(X, Hw, positions, mains, grid, smoothing_widths, band_hz, round_db):
    """−10·log10(Σ_{pos,mains} Σ_{FL∈band} |X·H|² / Σ|X|²), rounded to round_db (AE ruling; metadata only, D-002).
    Literal: per main, X_main·Hw_main (the sub is ≥ 30 dB down at 500 Hz behind the 200 Hz L-R4 and is left out);
    powers smoothed with the design smoothing before sampling on FL. Positions unweighted."""
    f, fl = grid.f, grid.fl
    sel = (fl >= band_hz[0]) & (fl <= band_hz[1])
    num = den = 0.0
    for p in positions:
        for m in mains:
            Z = X[(p, m)] * Hw[m]
            num += float(np.sum(smooth(abs(Z) ** 2, f, fl, smoothing_widths)[sel]))
            den += float(np.sum(smooth(abs(X[(p, m)]) ** 2, f, fl, smoothing_widths)[sel]))
    raw = -10 * np.log10(num / den)
    return float(np.round(raw / round_db) * round_db), float(raw)


def predictions_routed(X, Hw, positions, terms, keys, grid, averager_weighted=None):
    """Routing-matrix version of predictions(): per position and input i, Z = Σ_{d fed by i} g·X_d·Hw_d (F-70/F-88).
    terms: {input: [(driver, linear gain)]}, keys: {input: curve key}. Same arithmetic order as predictions() for the
    owner setup (main term first, then the sub; gains of 1 are not multiplied), so A8 stays bit-exact."""
    f, fl = grid.f, grid.fl
    pred, powers, gds, lin_pow = {}, [], [], []
    for p in positions:
        pred[p] = {}
        for i, t in terms.items():
            if not t:
                continue
            Z = None
            for d, g in t:
                term = X[(p, d)] * Hw[d]
                if g != 1:
                    term = term * g
                Z = term if Z is None else Z + term
            P = abs(Z) ** 2
            v = db_pow(smooth(P, f, fl, 1 / 6))
            pred[p][keys[i]] = v
            powers.append(10 ** (v / 10))
            gds.append(group_delay_ms(smooth(Z, f, fl, 1 / 12), fl))
            if averager_weighted is not None:
                lin_pow.append((p, P))
    avg = db_pow(np.mean(powers, axis=0))
    out = {"predicted": pred, "predictedAverage": avg,
           "systemGroupDelayMedianMs": np.median(np.array(gds), axis=0)}
    if averager_weighted is not None:
        per_pos = [np.mean([P for q, P in lin_pow if q == p], axis=0) for p in positions]
        out["predictedAverageWeighted"] = db_pow(smooth(averager_weighted.mean(per_pos), f, fl, 1 / 6))
    return out

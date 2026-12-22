"""Weighted spatial power average and the head-position (bass cluster) blend (METHOD §4, §12; AE ruling).

M_lin(f) = α(f)·P_cluster(f) + (1 − α(f))·P_broad(f)      (power, on the rfft grid, before smoothing)
P_set    = Σ w_p |X_p|² / Σ w_p                            (weights normalised within each set)
α(f)     = 1 below belowHz·2^(−t/2), 0 above belowHz·2^(+t/2), raised cosine in log2 f in between (t = transitionOct)
A dB blend would be a geometric mean and pull dips in, hence power. Same α for every channel.
"""
import numpy as np


def weights(positions, table, default):
    """Weight vector for `positions` from {positionId: w} (missing → default); ≥ 0, not all 0."""
    w = np.array([float(table.get(p, default)) for p in positions])
    if np.any(w < 0) or not np.isfinite(w).all():
        raise ValueError("position weights must be finite and ≥ 0")
    return w


def power_mean(P, w):
    """Weighted mean of a list of power spectra; plain np.mean for equal weights (bit-identical to design_fir)."""
    if w.sum() <= 0:
        raise ValueError("position weights: all zero")
    if np.all(w == w[0]):
        return np.mean(P, axis=0)
    return np.average(P, axis=0, weights=w)


def bass_alpha(f, bass):
    """Blend factor α on frequencies f (1 = cluster, 0 = broad)."""
    t = float(bass["transitionOct"])
    lo = bass["belowHz"] * 2 ** (-t / 2)
    if t <= 0:
        return (f < bass["belowHz"]).astype(float)
    x = np.clip(np.log2(np.maximum(f, 1e-3) / lo) / t, 0.0, 1.0)
    return 0.5 + 0.5 * np.cos(np.pi * x)


class Averager:
    """Computes the (blended) power average for any per-position power list, with one fixed set of weights."""

    def __init__(self, positions, weighting, f):
        wt = weighting or {}
        self.w_broad = weights(positions, wt.get("positions", {}), 1.0)
        if self.w_broad.sum() <= 0:
            raise ValueError("weighting.positions: all zero")
        bass = wt.get("bass") or {}
        self.bass = bool(bass.get("enabled"))
        if self.bass:
            self.w_cluster = weights(positions, bass.get("positions", {}), 0.0)
            if self.w_cluster.sum() <= 0:
                raise ValueError("weighting.bass.enabled but no cluster position has a weight > 0")
            self.alpha = bass_alpha(f, bass)

    def mean(self, P):
        broad = power_mean(P, self.w_broad)
        if not self.bass:
            return broad
        return self.alpha * power_mean(P, self.w_cluster) + (1 - self.alpha) * broad

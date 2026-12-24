"""Target shape and robust target level (METHOD §5)."""
import numpy as np


def shape(fq, t):
    """Harman-style shape: shelf (constant below shelfFlatBelowHz, linear in log f to 0 dB at shelfZeroAtHz)
    plus tilt (tiltDbPerOct per octave above tiltFromHz)."""
    lo, hi, sh = t["shelfFlatBelowHz"], t["shelfZeroAtHz"], t["shelfDb"]
    s = np.where(fq <= lo, sh, np.where(fq >= hi, 0.0, sh * np.log2(hi / fq) / np.log2(hi / lo)))
    return s + np.where(fq > t["tiltFromHz"], t["tiltDbPerOct"] * np.log2(fq / t["tiltFromHz"]), 0.0)


def channel_level(M, S, fl, ppo, band_hz, lv, exclude=None):
    """Level of one channel: percentile of D = M − S over the band, excluding narrow dips.

    A dip is a point more than dipThresholdDb below the running median of D over ±dipMedianWindowOct/2.
    exclude: optional FL mask of points that must not count (low SNR, F-89b).
    Returns (level_db, dips[(lo_hz, hi_hz)…], dip_mask, use_mask) — the masks (on FL) are the discrete decisions the
    Pyodide parity test compares (AD T-12)."""
    lo, hi = band_hz
    sel = (fl >= lo) & (fl <= hi)
    D = M - S
    half = int(round(lv["dipMedianWindowOct"] / 2 * ppo))
    med = np.array([np.median(D[max(0, i - half): i + half + 1]) for i in range(len(D))])
    dip = D < med - lv["dipThresholdDb"]
    use = sel & ~dip
    if exclude is not None:                      # F-89b: points the take can't hear (SNR_β < 10 dB) don't set the level
        use = use & ~exclude
    if not np.any(use):
        raise ValueError(f"level band {band_hz} Hz: no usable points")
    level = float(np.percentile(D[use], lv["percentile"]))
    edges = np.flatnonzero(np.diff(np.concatenate([[0], (sel & dip).astype(int), [0]])))
    dips = [(float(fl[a]), float(fl[b - 1])) for a, b in zip(edges[::2], edges[1::2])]
    return level, dips, dip, use

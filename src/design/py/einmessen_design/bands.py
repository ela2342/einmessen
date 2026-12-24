"""Per-driver correction/level bands derived from the driver's band edges and its measured −6 dB points
(design-spec F-81; AE rulings on D-034 point 1).

Preliminary edges = the crossover-only rules (no f6), which break the circularity:
  low:  crossover 0.75·fc · protective HP 1.36·fc · open 20 Hz        high: crossover 1.25·fc · open 12 kHz
In-band level = median of the 1/3-oct smoothed spatial average M3 between the preliminary edges. f6_lo = searching
downward from the preliminary lower edge, the first FL point where M3 < level − 6 dB (f6_hi likewise upward).
Final bands:
  | edge                     | correction            | level                 |
  | low  crossover           | max(0.75·fc, f6_lo)    | max(1.25·fc, f6_lo)    |
  | low  protective HP       | max(1.36·fc, 1.0·f6_lo) | max(1.45·fc, 1.08·f6_lo) |   (design-spec v1.11)
  | low  open                | max(20, 1.0·f6_lo)     | 1.08·f6_lo             |
  | high crossover / protect-lp | 1.25·fc             | 0.9·fc                 |
  | high open                | 12 kHz                 | 10 kHz                 |
(protect-lp is not in the F-81 table; it is treated like a crossover high edge.)
"""
import numpy as np


def _prelim(lo, hi):
    a = 20.0 if lo is None else (0.75 if lo["kind"] == "crossover" else 1.36) * lo["fcHz"]
    b = 12000.0 if hi is None else 1.25 * hi["fcHz"]
    return a, b


OPEN_FLOOR_HZ, OPEN_PERSIST_OCT = 20.0, 0.5          # design-spec F-81c


def _open_low_f6(M3, fl, level, a, b, floor_hz):
    """F-81c, open low edge: from the core √(a·b) downward, the first point below level − 6 dB that STAYS below for
    the next ½ octave (skips passband room nulls; an upward search would stop on LF modes below a small speaker's
    range). The crossing is interpolated linearly in log2 f; never crossed → floor_hz (a genuinely full-range driver)."""
    thr = level - 6
    lf = np.log2(fl)
    core = int(np.searchsorted(fl, np.sqrt(a * b)))
    stop = int(np.searchsorted(fl, floor_hz))
    for i in range(min(core, len(fl) - 1), stop - 1, -1):
        if M3[i] >= thr:
            continue
        below = (lf <= lf[i]) & (lf >= max(lf[i] - OPEN_PERSIST_OCT, np.log2(floor_hz)))
        if np.all(M3[below] < thr):
            j = i + 1                                       # the point above is ≥ thr: interpolate the crossing
            if j < len(fl) and M3[j] != M3[i]:
                x = (thr - M3[i]) / (M3[j] - M3[i])
                return float(2 ** (lf[i] + x * (lf[j] - lf[i])))
            return float(fl[i])
    return float(floor_hz)


def f6_points(M3, fl, lo_hz, hi_hz, valid_from_hz=None, open_low=False):
    """(level, f6_lo, f6_hi) of a 1/3-oct smoothed curve M3 on fl; f6 = the band edge of the grid if never crossed.
    valid_from_hz (stimulus protection HP, E-03b): the downward search stops there (below it M3 isn't the driver).
    open_low (F-81c): the driver has no lower edge → search from the band core with ½-oct persistence."""
    sel = (fl >= lo_hz) & (fl <= hi_hz)
    if not np.any(sel):
        raise ValueError(f"band {lo_hz:.1f}–{hi_hz:.1f} Hz has no grid points")
    level = float(np.median(M3[sel]))
    i0, i1 = int(np.flatnonzero(sel)[0]), int(np.flatnonzero(sel)[-1])
    stop = 0 if valid_from_hz is None else int(np.searchsorted(fl, valid_from_hz))
    f6_lo = float(fl[stop]) if stop < len(fl) else float(fl[-1])
    if open_low:
        f6_lo = _open_low_f6(M3, fl, level, lo_hz, hi_hz, max(OPEN_FLOOR_HZ, valid_from_hz or 0.0))
    else:
        for i in range(i0, stop - 1, -1):
            if M3[i] < level - 6:
                f6_lo = float(fl[i]); break
    f6_hi = float(fl[-1])
    for i in range(i1, len(fl)):
        if M3[i] < level - 6:
            f6_hi = float(fl[i]); break
    return level, f6_lo, f6_hi


def derive(lo, hi, M3, fl, valid_from_hz=None):
    """{'correction': (lo, hi), 'level': (lo, hi), 'f6': (lo, hi), 'inBandDb': level} for one driver."""
    a, b = _prelim(lo, hi)
    if valid_from_hz is not None:
        a = max(a, valid_from_hz)
    level, f6_lo, f6_hi = f6_points(M3, fl, a, b, valid_from_hz, open_low=lo is None)
    if lo is None:
        c_lo, l_lo = max(20.0, 1.0 * f6_lo), 1.08 * f6_lo
    elif lo["kind"] == "crossover":
        c_lo, l_lo = max(0.75 * lo["fcHz"], f6_lo), max(1.25 * lo["fcHz"], f6_lo)
    else:
        c_lo, l_lo = max(1.36 * lo["fcHz"], 1.0 * f6_lo), max(1.45 * lo["fcHz"], 1.08 * f6_lo)
    if hi is None:
        c_hi, l_hi = 12000.0, 10000.0
    else:
        c_hi, l_hi = 1.25 * hi["fcHz"], 0.9 * hi["fcHz"]
    if not (c_lo < c_hi and l_lo < l_hi):
        raise ValueError(f"derived bands are empty (correction {c_lo:.0f}–{c_hi:.0f}, level {l_lo:.0f}–{l_hi:.0f} Hz)")
    return {"correction": (c_lo, c_hi), "level": (l_lo, l_hi), "f6": (f6_lo, f6_hi), "inBandDb": level}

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
  | high open                | min(12 kHz, f6_hi)     | min(10 kHz, f6_hi/1.08) |   (design-spec v1.38)
(protect-lp is not in the F-81 table; it is treated like a crossover high edge.)
Open edges (F-81c v1.38): core = the maximum of M smoothed to 1 octave inside the preliminary band; two passes: pass 1
searches from the core with the threshold M1(core) − 6 dB, pass 2 with the median of M3 between pass 1's edges − 6 dB
(that median is the reported in-band level). Search = the first point below threshold that stays below for ½ octave,
interpolated in log2 f; never found → the preliminary edge. Crossover / HP edges search from the preliminary edge.
"""
import numpy as np


def _prelim(lo, hi):
    a = 20.0 if lo is None else (0.75 if lo["kind"] == "crossover" else 1.36) * lo["fcHz"]
    b = 12000.0 if hi is None else 1.25 * hi["fcHz"]
    return a, b


OPEN_FLOOR_HZ, OPEN_PERSIST_OCT = 20.0, 0.5          # design-spec F-81c


def _open_f6(M3, fl, thr, core, direction, floor_hz, ceil_hz):
    """F-81c: from the core, the first point below thr that STAYS below for the next ½ octave in the search direction
    (skips passband room nulls; never starts below a small speaker's range, so LF modes there can't stop it). The
    crossing is interpolated linearly in log2 f; never crossed → floor_hz (downward) / ceil_hz (upward)."""
    lf = np.log2(fl)
    if direction < 0:
        idx = range(min(core, len(fl) - 1), int(np.searchsorted(fl, floor_hz)) - 1, -1)
    else:
        idx = range(max(core, 0), int(np.searchsorted(fl, ceil_hz, side="right")))
    for i in idx:
        if M3[i] >= thr:
            continue
        if direction < 0:
            win = (lf <= lf[i]) & (lf >= max(lf[i] - OPEN_PERSIST_OCT, np.log2(floor_hz)))
        else:
            win = (lf >= lf[i]) & (lf <= lf[i] + OPEN_PERSIST_OCT)
        if np.all(M3[win] < thr):
            j = i - direction                                   # the neighbour toward the core is ≥ thr
            if 0 <= j < len(fl) and M3[j] != M3[i]:
                x = (thr - M3[i]) / (M3[j] - M3[i])
                return float(2 ** (lf[i] + x * (lf[j] - lf[i])))
            return float(fl[i])
    return float(floor_hz if direction < 0 else ceil_hz)


def _m1_on_grid(M3, fl):
    """M smoothed to 1 octave, from M3 on the log grid (power mean over ±½ oct); used when the caller has no M1."""
    P, lf = 10 ** (np.asarray(M3, dtype=float) / 10), np.log2(fl)
    lo = np.searchsorted(lf, lf - 0.5, side="left")
    hi = np.searchsorted(lf, lf + 0.5, side="right")
    # a direct window mean: a running-sum difference cancels to 0 where P is ~170 dB below the curve's peak
    return 10 * np.log10(np.array([P[a:b].mean() for a, b in zip(lo, hi)]))


def f6_points(M3, fl, lo_hz, hi_hz, valid_from_hz=None, open_low=False, open_high=False, M1=None):
    """(level, f6_lo, f6_hi) of a 1/3-oct smoothed curve M3 on fl; f6 = the band edge of the grid if never crossed.
    valid_from_hz (stimulus protection HP, E-03b): the downward search stops there (below it M3 isn't the driver).
    open_low / open_high (F-81c v1.38): that edge has no crossover/HP → the two-pass core search (module docstring);
    M1 = M smoothed to 1 octave on fl (derived from M3 when not given). Without an open edge: exactly as before."""
    sel = (fl >= lo_hz) & (fl <= hi_hz)
    if not np.any(sel):
        raise ValueError(f"band {lo_hz:.1f}–{hi_hz:.1f} Hz has no grid points")
    i0, i1 = int(np.flatnonzero(sel)[0]), int(np.flatnonzero(sel)[-1])
    stop = 0 if valid_from_hz is None else int(np.searchsorted(fl, valid_from_hz))
    floor_hz = max(OPEN_FLOOR_HZ, valid_from_hz or 0.0)

    def closed_lo(level):
        f = float(fl[stop]) if stop < len(fl) else float(fl[-1])
        for i in range(i0, stop - 1, -1):
            if M3[i] < level - 6:
                return float(fl[i])
        return f

    def closed_hi(level):
        for i in range(i1, len(fl)):
            if M3[i] < level - 6:
                return float(fl[i])
        return float(fl[-1])

    if not (open_low or open_high):
        level = float(np.median(M3[sel]))
        return level, closed_lo(level), closed_hi(level)
    M1 = _m1_on_grid(M3, fl) if M1 is None else np.asarray(M1, dtype=float)
    idx = np.flatnonzero(sel)
    core = int(idx[np.argmax(M1[idx])])

    def edges(level):
        lo = _open_f6(M3, fl, level - 6, core, -1, floor_hz, hi_hz) if open_low else closed_lo(level)
        hi = _open_f6(M3, fl, level - 6, core, +1, floor_hz, hi_hz) if open_high else closed_hi(level)
        return lo, hi

    lo1, hi1 = edges(float(M1[core]))                               # pass 1: robust against the stop band
    band = (fl >= lo1) & (fl <= hi1)
    level = float(np.median(M3[band])) if np.any(band) else float(M1[core])
    f6_lo, f6_hi = edges(level)                                     # pass 2: the in-band level
    return level, f6_lo, f6_hi


def derive(lo, hi, M3, fl, valid_from_hz=None, M1=None):
    """{'correction': (lo, hi), 'level': (lo, hi), 'f6': (lo, hi), 'inBandDb': level} for one driver."""
    a, b = _prelim(lo, hi)
    if valid_from_hz is not None:
        a = max(a, valid_from_hz)
    level, f6_lo, f6_hi = f6_points(M3, fl, a, b, valid_from_hz, open_low=lo is None, open_high=hi is None, M1=M1)
    if lo is None:
        c_lo, l_lo = max(20.0, 1.0 * f6_lo), 1.08 * f6_lo
    elif lo["kind"] == "crossover":
        c_lo, l_lo = max(0.75 * lo["fcHz"], f6_lo), max(1.25 * lo["fcHz"], f6_lo)
    else:
        c_lo, l_lo = max(1.36 * lo["fcHz"], 1.0 * f6_lo), max(1.45 * lo["fcHz"], 1.08 * f6_lo)
    if hi is None:
        c_hi, l_hi = min(12000.0, 1.0 * f6_hi), min(10000.0, f6_hi / 1.08)
    else:
        c_hi, l_hi = 1.25 * hi["fcHz"], 0.9 * hi["fcHz"]
    if not (c_lo < c_hi and l_lo < l_hi):
        raise ValueError(f"derived bands are empty (correction {c_lo:.0f}–{c_hi:.0f}, level {l_lo:.0f}–{l_hi:.0f} Hz)")
    return {"correction": (c_lo, c_hi), "level": (l_lo, l_hi), "f6": (f6_lo, f6_hi), "inBandDb": level}

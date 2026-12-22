"""Variable fractional-octave box smoothing (METHOD §4)."""
import numpy as np


def width_oct(fc, smoothing_params):
    """Smoothing width in octaves at fc: linear in log2 f between the breakpoints, held outside."""
    bp = smoothing_params["breakpointsHz"]
    w = smoothing_params["widthsOct"]
    return np.interp(np.log2(fc), np.log2(bp), w)


def smooth(v, f, grid_pts, width):
    """Box average of v (power or complex, on the linear rfft grid f) over [fc·2^(−w/2), fc·2^(w/2)) per grid point.

    `width` is a scalar (octaves) or an array matching grid_pts. Identical to design_fir.smooth.
    """
    w = np.broadcast_to(np.asarray(width, dtype=float), np.shape(grid_pts))
    cs = np.concatenate([[0], np.cumsum(v)])
    i0 = np.searchsorted(f, grid_pts * 2 ** (-w / 2))
    i1 = np.maximum(np.searchsorted(f, grid_pts * 2 ** (w / 2)), i0 + 1)
    return (cs[i1] - cs[i0]) / (i1 - i0)


def db_pow(x):
    return 10 * np.log10(np.maximum(x, 1e-30))

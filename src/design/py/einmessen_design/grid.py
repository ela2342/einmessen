"""Frequency grids: the linear rfft grid of size N and the log grid FL (METHOD §3, §4)."""
import numpy as np


class Grid:
    """rfft grid `f` (N points FFT at `sr`) plus the log display/design grid `fl`."""

    def __init__(self, n, sr, fmin_hz, fmax_hz, ppo):
        self.n = int(n)
        self.sr = int(sr)
        self.ppo = int(ppo)
        self.f = np.fft.rfftfreq(self.n, 1 / self.sr)
        # identical construction to design_fir.FL (end point excluded, like np.arange)
        self.fl = 2 ** np.arange(np.log2(fmin_hz), np.log2(fmax_hz), 1 / self.ppo)

    def to_lin(self, vals_on_fl):
        """Values on FL → rfft grid, linear in log2 f, held at the ends."""
        return np.interp(np.log2(np.maximum(self.f, 1e-3)), np.log2(self.fl), vals_on_fl)

    def at(self, vals_on_fl, fq):
        """Interpolate a curve on FL at one frequency (log2 f)."""
        return float(np.interp(np.log2(fq), np.log2(self.fl), vals_on_fl))


def make_grid(params, sr):
    g = params["grid"]
    return Grid(params["fft"]["n"], sr, g["fminHz"], g["fmaxHz"], g["ppo"])

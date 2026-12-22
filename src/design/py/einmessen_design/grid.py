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


SUPPORTED_RATES = (44100, 48000, 96000)      # D-035


def fft_size(params, sr):
    """design-spec F-90: params.fft.n is N at 44.1/48 kHz; at 96 kHz N doubles (2^18 → 2^19), keeping ≈ 0.18 Hz bins."""
    n = int(params["fft"]["n"])
    return n * 2 if sr > 48000 else n


def make_grid(params, sr):
    """Grid at the design rate: N per fft_size, FL from fminHz up to min(fmaxHz, 0.95·fs/2) (F-90)."""
    if int(sr) not in SUPPORTED_RATES:
        raise ValueError(f"sample rate {sr} not supported (one of {SUPPORTED_RATES}, D-035)")
    g = params["grid"]
    return Grid(fft_size(params, sr), sr, g["fminHz"], grid_fmax(params, sr), g["ppo"])


def grid_fmax(params, sr):
    """FL upper end = min(fmaxHz, 0.96·fs/2) (design-spec v1.7 F-90): 48 kHz → 23 kHz (the A8 grid, unchanged),
    44.1 kHz → 21.168 kHz, 96 kHz → 23 kHz."""
    return min(params["grid"]["fmaxHz"], 0.96 * sr / 2)

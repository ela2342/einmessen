"""Cut-only correction and minimum phase (METHOD §6)."""
import numpy as np


def cut_only(T, M, fl, band_hz, boxcar_points):
    """C = min(0, T − M) on FL, held at the band edges outside `band_hz`, then a boxcar of `boxcar_points`
    (odd) with edge padding. Averaging values ≤ 0 cannot create a boost."""
    c = np.minimum(0.0, T - M)
    lo, hi = band_hz
    c[fl < lo] = c[fl >= lo][0]
    c[fl > hi] = c[fl <= hi][-1]
    if boxcar_points > 1:
        if boxcar_points % 2 != 1:
            raise ValueError("correction.boxcarPoints must be odd")
        k = boxcar_points // 2
        c = np.convolve(np.pad(c, (k, k), mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), mode="valid")
    return c


def minphase(mag, n):
    """Minimum-phase spectrum (rfft grid, FFT size n) for a magnitude, by real-cepstrum folding."""
    logm = np.log(np.maximum(mag, 1e-9))
    c = np.fft.ifft(np.concatenate([logm, logm[-2:0:-1]])).real
    w = np.zeros(n)
    w[0] = 1
    w[1:n // 2] = 2
    w[n // 2] = 1
    return np.exp(np.fft.fft(c * w))[: n // 2 + 1]

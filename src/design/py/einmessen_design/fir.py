"""Windowing into a FIR and the checks on the finished taps (METHOD §9)."""
import numpy as np


def fir_lengths(fp, sr):
    """(pre-delay samples, total length) — same integer conversion as design_fir.to_fir."""
    return int(round(fp["preS"] * sr)), int(round((fp["preS"] + fp["postS"]) * sr))   # F-90: round(t·fs)


def to_fir(H, grid, fp):
    """Windowed FIR (t = 0 at sample pre) from the ideal spectrum H (rfft grid, t = 0 terms).

    Returns (taps float64, Hw = exact spectrum of the taps on grid.f in t = 0 terms, truncation dB = energy
    outside the window re total)."""
    sr, n_fft = grid.sr, grid.n
    pre, n = fir_lengths(fp, sr)
    if n > n_fft:
        raise ValueError(f"FIR length {n} exceeds FFT size {n_fft}")
    h = np.roll(np.fft.irfft(H, n_fft), pre)
    y = h[:n].copy()
    fi, fo = int(round(fp["fadeInS"] * sr)), int(round(fp["fadeOutS"] * sr))
    if fi:
        y[:fi] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(fi) / fi)
    if fo:
        y[n - fo:] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(fo) / fo))[::-1]
    Hw = spectrum_of_taps(y, grid, pre)
    e_all = np.sum(h ** 2)
    lost = 10 * np.log10((e_all - np.sum(h[:n] ** 2)) / e_all + 1e-30)
    return y, Hw, float(lost)


def spectrum_of_taps(y, grid, pre):
    """Exact DFT of taps on grid.f, referred to t = 0 at sample `pre`."""
    return np.fft.rfft(np.asarray(y, dtype=float), grid.n) * np.exp(2j * np.pi * grid.f * pre / grid.sr)


def checks(H, Hw, grid, band=(28.0, 20000.0), gain_band=(10.0, 20000.0), rel_floor_db=-40.0):
    """FIR vs ideal: max |Δ| dB / deg over `band` where |H| > rel_floor_db, and max gain of the windowed FIR
    over `gain_band` (cut-only after windowing, D-002)."""
    f = grid.f
    sel = (f >= band[0]) & (f <= band[1]) & (abs(H) > 10 ** (rel_floor_db / 20))
    if not np.any(sel):                          # filter below the error floor everywhere in the band: nothing to judge
        gsel0 = (f >= gain_band[0]) & (f <= gain_band[1])
        gi0 = int(np.argmax(abs(Hw[gsel0])))
        return {"maxGainDb": float(20 * np.log10(abs(Hw[gsel0][gi0]))), "maxGainAtHz": float(f[gsel0][gi0]),
                "firErrorDb": 0.0, "firErrorDbAtHz": None, "firErrorDeg": 0.0, "firErrorDegAtHz": None}
    dm = 20 * np.log10(abs(Hw[sel]) / abs(H[sel]))
    dp = np.degrees(np.angle(Hw[sel] / H[sel]))
    gsel = (f >= gain_band[0]) & (f <= gain_band[1])
    gi = int(np.argmax(abs(Hw[gsel])))
    fs = f[sel]
    return {
        "maxGainDb": float(20 * np.log10(abs(Hw[gsel][gi]))), "maxGainAtHz": float(f[gsel][gi]),
        "firErrorDb": float(abs(dm).max()), "firErrorDbAtHz": float(fs[np.argmax(abs(dm))]),
        "firErrorDeg": float(abs(dp).max()), "firErrorDegAtHz": float(fs[np.argmax(abs(dp))]),
    }


def envelope(y):
    """Hilbert envelope |analytic signal|, zero-padded to ≥ 2× the length (no wrap at the ends; AE ruling)."""
    n = len(y)
    nfft = 1 << int(np.ceil(np.log2(max(2 * n, 2))))
    Y = np.fft.fft(np.asarray(y, dtype=float), nfft)
    h = np.zeros(nfft)
    h[0] = 1
    h[1:nfft // 2] = 2
    h[nfft // 2] = 1
    return abs(np.fft.ifft(Y * h))[:n]


def pre_ringing(y, pre, sr):
    """PreRinging (architecture §4.3, AE ruling) of the final windowed taps; t = (k − pre)/sr.

    preEnergyXmsDb = 10·log10(Σ_{t<−X ms} y² / Σ y²); prePeakDb = max envelope at t < −5 ms re the envelope maximum;
    onsetMs = earliest t with envelope ≥ −40 dB re its maximum. Values with no samples in range are None."""
    y = np.asarray(y, dtype=float)
    t = (np.arange(len(y)) - pre) / sr
    e = y ** 2
    tot = float(np.sum(e))
    env = envelope(y)
    emax = float(env.max())

    def pe(ms):
        sel = t < -ms * 1e-3
        return float(10 * np.log10(max(np.sum(e[sel]) / tot, 1e-30))) if sel.any() else None

    sel5 = t < -5e-3
    pk = float(20 * np.log10(max(env[sel5].max() / emax, 1e-15))) if sel5.any() else None
    onset = float(t[np.argmax(env >= emax * 10 ** (-40 / 20))] * 1e3)
    return {"preEnergy5msDb": pe(5), "preEnergy30msDb": pe(30), "prePeakDb": pk, "onsetMs": onset}


def max_gain_padded(y, sr, band_hz, factor=8):
    """Max of 20·log10|DFT(y)| over band_hz with the DFT zero-padded to the next power of 2 ≥ factor·len(y)
    (design-spec F-41 = the QE's D-CUT evaluation: no inter-bin peak is missed). Returns (dB, at Hz)."""
    y = np.asarray(y, dtype=float)
    nfft = 1 << int(np.ceil(np.log2(max(factor * len(y), 2))))
    Y = abs(np.fft.rfft(y, nfft))
    fq = np.fft.rfftfreq(nfft, 1 / sr)
    sel = (fq >= band_hz[0]) & (fq <= band_hz[1])
    i = int(np.argmax(Y[sel]))
    return float(20 * np.log10(max(Y[sel][i], 1e-300))), float(fq[sel][i])

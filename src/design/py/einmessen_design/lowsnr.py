"""design-spec F-89b: correction under low SNR (engine takes only; REW imports carry no σ² and are skipped, so A8/F-00
is unaffected).

1. Bias-free power for the spatial average (F-10): Ŝ = max(|X|² − N̄_X, 10^(−6)·|X|²), with N̄_X the noise power of the
   averaged H̄ (E-35: σ²/B) mapped onto the design spectrum X: interpolated from the IR's own bin grid, scaled by the IR
   window's energy share (noise is spread uniformly over the periodic IR; the window keeps Σw²/L of it) and by |cal|².
2. Hold: per driver, SNR_β(1/3 oct) on FL (E-37), median over the used positions; where < 10 dB the cut-only correction
   C → 0 dB, with a raised-cosine transition over 1/3 oct (applied to C before Cmin; not cutting never boosts).
3. Warning 'correction-low-snr' if SNR_β < 20 dB over > 25 % of the correction band (log-f width), bands named; an info
   note for the held ranges.
"""
import numpy as np

from . import spectra

HOLD_DB, WARN_DB, WARN_FRACTION, TRANSITION_OCT, FLOOR = 10.0, 20.0, 0.25, 1 / 3, 1e-6


def has_noise(ch):
    return ch.get("sigma2Raw") is not None and int(ch.get("blocks") or 0) >= 2


def bias_free_power(X, ch, t0, grid, window_params, cal_inv):
    """Ŝ on grid.f for one channel's design spectrum X (complex, as from spectra.spectrum)."""
    P = np.abs(X) ** 2
    if not has_noise(ch):
        return P
    ir = np.asarray(ch["ir"], dtype=float)
    L = len(ir)
    nbar = np.asarray(ch["sigma2Raw"], dtype=float) / float(ch["blocks"])          # N̄ per bin of H̄ (E-35)
    f_raw = np.fft.rfftfreq(L, 1 / grid.sr)
    if len(nbar) != len(f_raw):
        raise ValueError(f"sigma2Raw has {len(nbar)} bins, the IR spectrum {len(f_raw)}")
    t = t0 + np.arange(L) / grid.sr
    share = float(np.sum(spectra.ir_window(t, window_params) ** 2) / L)            # noise energy kept by the window
    n_x = np.interp(grid.f, f_raw, nbar) * share
    if cal_inv is not None:
        n_x = n_x * np.abs(cal_inv) ** 2
    return np.maximum(P - n_x, FLOOR * P)


def driver_snr(channels, fl, sr):
    """Median over positions of SNR_β(1/3 oct) on FL for one driver's channels; None if none carries σ²."""
    vals = [spectra.snr_beta_db(ch, fl, sr, 1 / 3) for ch in channels if has_noise(ch)]
    vals = [v for v in vals if v is not None]
    return None if not vals else np.median(np.array(vals), axis=0)


def hold_gain(snr_db, fl):
    """Raised-cosine weight in [0, 1] on FL: 0 where SNR < HOLD_DB, 1 where it's fine, 1/3-oct transition."""
    ok = (snr_db >= HOLD_DB).astype(float)
    if ok.all():
        return ok
    lf = np.log2(fl)
    step = float(np.median(np.diff(lf)))
    half = max(1, int(round(TRANSITION_OCT / 2 / step)))
    k = np.arange(-half, half + 1)
    w = 0.5 + 0.5 * np.cos(np.pi * k / (half + 1))
    w /= w.sum()
    g = np.convolve(np.pad(ok, (half, half), mode="edge"), w, mode="valid")
    return np.minimum(g, ok)                    # held points exactly 0; the transition lies on the measurable side


def bands(mask, fl):
    out, i = [], 0
    while i < len(mask):
        if mask[i]:
            j = i
            while j + 1 < len(mask) and mask[j + 1]:
                j += 1
            out.append((float(fl[i]), float(fl[j])))
            i = j + 1
        else:
            i += 1
    return out

"""design-spec F-89b: correction under low SNR (engine takes only; REW imports carry no σ² and are skipped, so A8/F-00
is unaffected).

1. Bias-free power for the spatial average (F-10, v1.35): M = smooth(P) − smooth(N̄_P), floored at 0.1·smooth(P),
   with P, N̄_P the position-weighted |X|² and noise powers. N̄ of one take is σ²/B (E-35) mapped onto X (interpolated
   from the IR's own bin grid, × the IR window's noise share Σw²/L, × |cal|²). Subtracting after smoothing avoids
   per-bin floor holes that would pull M down next to held ranges.
2. Hold: per driver, SNR_β(1/3 oct) on FL (E-37), median over the used positions; where < 10 dB the cut-only correction
   C → 0 dB, with a raised-cosine transition over 1/3 oct (applied to C before Cmin; not cutting never boosts).
3. Warning 'correction-low-snr' if SNR_β < 20 dB over > 25 % of the correction band (log-f width), bands named; an info
   note for the held ranges.
"""
import numpy as np

from . import spectra

HOLD_DB, WARN_DB, WARN_FRACTION, TRANSITION_OCT, FLOOR_REL = 10.0, 20.0, 0.25, 1 / 3, 0.1


def has_noise(ch):
    return ch.get("sigma2Raw") is not None and int(ch.get("blocks") or 0) >= 2


def noise_power(ch, t0, grid, window_params, cal_inv):
    """N̄ mapped onto the design spectrum X of one channel (on grid.f): the noise power of the averaged H̄ (E-35: σ²/B),
    interpolated from the IR's own bin grid, × the IR window's noise-energy share Σw²/L (noise is spread uniformly over
    the periodic IR), × |cal|². None if the channel carries no σ² (REW imports)."""
    if not has_noise(ch):
        return None
    ir = np.asarray(ch["ir"], dtype=float)
    L = len(ir)
    nbar = np.asarray(ch["sigma2Raw"], dtype=float) / float(ch["blocks"])
    f_raw = np.fft.rfftfreq(L, 1 / grid.sr)
    if len(nbar) != len(f_raw):
        raise ValueError(f"sigma2Raw has {len(nbar)} bins, the IR spectrum {len(f_raw)}")
    t = t0 + np.arange(L) / grid.sr
    share = float(np.sum(spectra.ir_window(t, window_params) ** 2) / L)
    n_x = np.interp(grid.f, f_raw, nbar) * share
    if cal_inv is not None:
        n_x = n_x * np.abs(cal_inv) ** 2
    return n_x


def subtract_smoothed(P_s, N_s):
    """F-89b v1.35: bias-free smoothed power = smooth(P) − smooth(N̄), floored at 0.1·smooth(P) (−10 dB = the hold)."""
    return np.maximum(P_s - N_s, FLOOR_REL * P_s)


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

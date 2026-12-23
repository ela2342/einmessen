"""IR → complex spectrum with absolute timing and mic calibration (METHOD §3).

Mic calibration convention (REW): measured = true + cal(f) [dB], so X_true = X_meas / 10^(cal/20).
cal(f) is interpolated linearly in log2 f and held constant outside the file's range.
"""
import numpy as np


def parse_cal_text(text):
    """Parse a REW/miniDSP style calibration file (``freq  dB [phase]`` rows; header lines ignored).

    Same rule as design_fir.load_cal: a row counts if it has ≥ 2 fields and the first field starts with a digit
    (so the UMIK-1 ``"Sens Factor =…"`` header is skipped). Commas are treated as separators. Plus engine-spec E-40:
    ≥ 10 data rows, frequencies strictly increasing (else ValueError, codes as in engine/cal.js).
    Returns {'f': ndarray, 'db': ndarray}.
    """
    rows = []
    for line in text.splitlines():
        parts = line.replace(",", " ").split()
        if len(parts) >= 2 and parts[0][0].isdigit():
            rows.append((float(parts[0]), float(parts[1])))
    if len(rows) < MIN_CAL_POINTS:
        raise ValueError(f"cal-too-few-points: {len(rows)} data rows, need ≥ {MIN_CAL_POINTS} (engine-spec E-40)")
    c = np.array(rows)
    check_cal_arrays(c[:, 0], c[:, 1])
    return {"f": c[:, 0], "db": c[:, 1]}


MIN_CAL_POINTS = 10                       # engine-spec E-40 (same rule as engine/cal.js parseMicCal)


def check_cal_arrays(f, db):
    """Frequencies strictly increasing and > 0, values finite (E-40); np.interp silently misbehaves otherwise."""
    f = np.asarray(f, dtype=float); db = np.asarray(db, dtype=float)
    if f.shape != db.shape or f.ndim != 1 or len(f) < 2:
        raise ValueError("calibration: f and db must be 1-D arrays of equal length ≥ 2")
    if not (np.all(np.isfinite(f)) and np.all(np.isfinite(db)) and f[0] > 0 and np.all(np.diff(f) > 0)):
        raise ValueError("cal-not-increasing: frequencies must be > 0 and strictly increasing, values finite (E-40)")


def cal_db_on(f, mic_cal):
    """Calibration in dB on frequencies `f` (0 if mic_cal is None)."""
    if mic_cal is None:
        return np.zeros_like(f, dtype=float)
    cf = np.asarray(mic_cal["f"], dtype=float)
    cdb = np.asarray(mic_cal["db"], dtype=float)
    check_cal_arrays(cf, cdb)
    return np.interp(np.log2(np.maximum(f, 1e-3)), np.log2(cf), cdb)


def ir_window(t, w):
    """Half-cosine IR window on absolute time t (s): 0 before startS, fade in over fadeInS, 1, fade out from
    fadeOutStartS to endS, 0 after (design_fir.fr)."""
    s0, fin, fo0, s1 = w["startS"], w["fadeInS"], w["fadeOutStartS"], w["endS"]
    win = np.ones(len(t))
    win[t < s0] = 0
    m = (t >= s0) & (t < s0 + fin)
    win[m] = 0.5 - 0.5 * np.cos(np.pi * (t[m] - s0) / fin)
    m = (t > fo0) & (t <= s1)
    win[m] = 0.5 + 0.5 * np.cos(np.pi * (t[m] - fo0) / (s1 - fo0))
    win[t > s1] = 0
    return win


def spectrum(ir, t0, grid, window_params, cal_inv=None):
    """Complex response on grid.f with t = 0 at the timing reference; IR windowed per `window_params`."""
    x = np.asarray(ir, dtype=float)
    t = t0 + np.arange(len(x)) / grid.sr
    X = np.fft.rfft(x * ir_window(t, window_params), grid.n) * np.exp(-2j * np.pi * grid.f * t0)
    if cal_inv is not None:
        X = X * cal_inv
    return X


def snr_beta_db(ch, fl, sr, width_oct=1 / 3):
    """E-37 SNR_β = n_β·ΣŜ/ΣN̄ per FL band of width_oct, on the IR's own rfft grid; None without sigma2Raw."""
    s2 = ch.get("sigma2Raw")
    if s2 is None or not ch.get("blocks"):
        return None
    ir = np.asarray(ch["ir"], dtype=float)
    H2 = np.abs(np.fft.rfft(ir)) ** 2
    Nb = np.asarray(s2, dtype=float) / float(ch["blocks"])
    if len(Nb) != len(H2):
        raise ValueError(f"sigma2Raw has {len(Nb)} bins, the IR spectrum {len(H2)}")
    S = np.maximum(H2 - Nb, 0)
    f = np.fft.rfftfreq(len(ir), 1 / sr)
    cS, cN = np.concatenate([[0], np.cumsum(S)]), np.concatenate([[0], np.cumsum(Nb)])
    i0 = np.searchsorted(f, fl * 2 ** (-width_oct / 2))
    i1 = np.maximum(np.searchsorted(f, fl * 2 ** (width_oct / 2)), i0 + 1)
    n = i1 - i0
    return 10 * np.log10(np.maximum(n * (cS[i1] - cS[i0]), 1e-30) / np.maximum(cN[i1] - cN[i0], 1e-30))

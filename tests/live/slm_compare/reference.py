"""Independent IEC 61672 sound level reference for the SLM comparison rig (no einmessen code).

Weightings from the IEC 61672-1 analog prototypes (A: poles 20.6 / 107.7 / 737.9 / 12194 Hz, +2.00 dB; C: 20.6 / 12194 Hz,
+0.06 dB; Z: flat), realised together with the mic cal correction G(f) = −(cal(f) − cal(1 kHz)) (own parser, linear in
dB over log f, held at the file's edges) as ONE zero-phase FIR (frequency sampling of the analog magnitude, L taps,
delay removed): closer to the prototype than a bilinear IIR, and without latency. The realised response is checked
against the prototype at the 1/3-oct centres (class-1 margin, tests). Then on the square, per sample: exponential time
weighting y += α(x² − y), α = 1 − exp(−1/(τ·fs)), S 1 s, F 125 ms, and a short-term mean square per hop (20 ms).

LF variants (AE, 2026-12-25):
  'i'     einmessen's E-61a band: G clamped to ±12 dB, LR4 high-pass 10 Hz, Butterworth-4 low-pass 20 kHz
  'ii'    the full cal (no clamp) + LR4 high-pass 10 Hz
  'iii'   the full cal (no clamp), no high-pass, only a 1st-order DC block at 1 Hz
  'nocal' no cal shape, only the 1 Hz DC block
"""
import numpy as np
from scipy.signal import lfilter

TAU = {"F": 0.125, "S": 1.0}
VARIANTS = ("i", "ii", "iii", "nocal")


def read_text(path, encoding="latin-1"):
    """a file's text, closed at once (cal files are latin-1; the py tier fails on unclosed files)."""
    with open(path, encoding=encoding) as fh:
        return fh.read()


def parse_cal(text):
    """(f, dB) rows of a cal file: every line whose first field is a number; ',', tab or space separated."""
    f, d = [], []
    for line in text.splitlines():
        parts = line.replace(",", " ").split()
        if len(parts) < 2:
            continue
        try:
            a, b = float(parts[0]), float(parts[1])
        except ValueError:
            continue
        f.append(a); d.append(b)
    f, d = np.asarray(f), np.asarray(d)
    o = np.argsort(f)
    return f[o], d[o]


def cal_db(cal, f):
    cf, cd = cal
    return np.interp(np.log10(np.maximum(f, 1e-9)), np.log10(cf), cd)      # held at the edges


def weighting_db(kind, f):
    f = np.asarray(f, dtype=float)
    f2 = f * f
    if kind == "Z":
        return np.zeros_like(f)
    with np.errstate(divide="ignore"):
        if kind == "A":
            r = 12194.0 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194.0 ** 2))
            return 20 * np.log10(r) + 2.00
        if kind == "C":
            r = 12194.0 ** 2 * f2 / ((f2 + 20.6 ** 2) * (f2 + 12194.0 ** 2))
            return 20 * np.log10(r) + 0.06
    raise ValueError(kind)


def _lr4_hp_db(f, fc):
    with np.errstate(divide="ignore"):
        r = (f / fc) ** 4
        return 20 * np.log10(r / (1 + r))


def _dc_block_db(f, fc=1.0):
    with np.errstate(divide="ignore"):
        return 20 * np.log10(f / np.sqrt(f * f + fc * fc))


def g_db(cal, f, variant):
    """The cal correction of a variant (dB, relative to 1 kHz)."""
    if cal is None or variant == "nocal":
        return np.zeros_like(f, dtype=float)
    g = -(cal_db(cal, f) - cal_db(cal, np.array([1000.0]))[0])
    return np.clip(g, -12.0, 12.0) if variant == "i" else g


def response_db(kind, f, cal=None, variant="iii"):
    """Total magnitude in dB: weighting + the variant's cal correction and LF/HF band."""
    f = np.asarray(f, dtype=float)
    w = weighting_db(kind, f) + g_db(cal, f, variant)
    if variant == "i":
        w = w + _lr4_hp_db(f, 10.0) - 10 * np.log10(1 + (f / 20000.0) ** 8)
    elif variant == "ii":
        w = w + _lr4_hp_db(f, 10.0)
    else:
        w = w + _dc_block_db(f)
    return w


def fir(kind, fs, cal=None, variant="iii", L=65536):
    """Zero-phase FIR of the magnitude response (L taps, centred, raised-cosine taper on the outer 5 %)."""
    f = np.fft.rfftfreq(L, 1 / fs)
    mag = np.zeros_like(f)
    mag[1:] = 10 ** (response_db(kind, f[1:], cal, variant) / 20)
    h = np.roll(np.fft.irfft(mag, L), L // 2)
    taper = int(0.05 * L // 2)
    w = np.ones(L)
    ramp = 0.5 * (1 - np.cos(np.pi * np.arange(taper) / taper))
    w[:taper] = ramp; w[-taper:] = ramp[::-1]
    return h * w


def realised_db(h, fs, f):
    """|H(f)| of an FIR in dB at the given frequencies (dense zero-padded DFT, nearest bin)."""
    n = 1 << int(np.ceil(np.log2(len(h) * 4)))
    H = np.abs(np.fft.rfft(h, n))
    k = np.clip(np.rint(np.asarray(f) * n / fs).astype(int), 0, len(H) - 1)
    return 20 * np.log10(np.maximum(H[k], 1e-30))


class Reference:
    """Streaming reference for one (weighting, variant): feed blocks; at every hop boundary → the S and F mean squares and
    the short-term mean square of that hop."""

    def __init__(self, kind, fs, cal=None, variant="iii", L=65536, hop=None):
        self.h = fir(kind, fs, cal, variant, L)
        self.L, self.fs, self.M = L, fs, 4 * L
        self.H = np.fft.rfft(self.h, self.M)
        self.buf = np.zeros(L - 1)
        self.alpha = {t: 1 - np.exp(-1 / (TAU[t] * fs)) for t in TAU}
        self.zi = {t: np.zeros(1) for t in TAU}
        self.delay = L // 2                             # samples to drop at the start (zero-phase alignment)
        self.hop = hop or int(round(fs / 50))
        self.n_out, self.sum, self.cnt = 0, 0.0, 0
        self.short_acc, self.short_n = 0.0, 0

    def _filter(self, x):
        out, data, step, i = [], np.concatenate([self.buf, x]), self.M - (self.L - 1), 0
        while i + self.M <= len(data):
            out.append(np.fft.irfft(np.fft.rfft(data[i:i + self.M]) * self.H, self.M)[self.L - 1:])
            i += step
        self.buf = data[i:]
        return np.concatenate(out) if out else np.zeros(0)

    def feed(self, x):
        """→ (input frame indices of the hop ends, {'S': ms, 'F': ms, 'short': ms of the hop})."""
        y = self._filter(np.asarray(x, dtype=float))
        if self.delay:
            d = min(self.delay, len(y)); y = y[d:]; self.delay -= d
        empty = (np.zeros(0, dtype=np.int64), {"S": np.zeros(0), "F": np.zeros(0), "short": np.zeros(0)})
        if not len(y):
            return empty
        sq = y * y
        if getattr(self, "_capture", None) is not None:
            self._capture.append(sq)
        self.sum += float(sq.sum()); self.cnt += len(sq)
        res = {}
        for t in TAU:
            ms, self.zi[t] = lfilter([self.alpha[t]], [1, -(1 - self.alpha[t])], sq, zi=self.zi[t])
            res[t] = ms
        idx = np.arange(self.n_out, self.n_out + len(y))
        self.n_out += len(y)
        keep = np.flatnonzero((idx + 1) % self.hop == 0)
        # short-term mean square per hop (the hop boundaries in this block; the first may include carried samples)
        cs = np.concatenate([[0.0], np.cumsum(sq)])
        short, prev = [], 0
        for j in keep:
            short.append((self.short_acc + cs[j + 1] - cs[prev]) / (self.short_n + j + 1 - prev))
            self.short_acc, self.short_n, prev = 0.0, 0, j + 1
        self.short_acc += cs[-1] - cs[prev]; self.short_n += len(sq) - prev
        return idx[keep] + 1, {"S": res["S"][keep], "F": res["F"][keep], "short": np.asarray(short)}

    def flush(self, n_input):
        """Push the remaining input samples out (zeros behind them); returns feed()'s result cropped to the n_input real
        samples, and the Leq counts only those."""
        need = n_input - self.n_out
        if need <= 0:
            return np.zeros(0, dtype=np.int64), {"S": np.zeros(0), "F": np.zeros(0), "short": np.zeros(0)}
        start = self.n_out
        s0, c0 = self.sum, self.cnt
        y_sq = []
        self._capture = y_sq
        idx, res = self.feed(np.zeros(self.M + self.L))
        self._capture = None
        sq = np.concatenate(y_sq) if y_sq else np.zeros(0)
        real = max(0, min(len(sq), n_input - start))
        self.sum, self.cnt = s0 + float(sq[:real].sum()), c0 + real      # Leq: only the real samples
        keep = idx <= n_input
        return idx[keep], {k: v[keep] for k, v in res.items()}

    def leq(self):
        return self.sum / self.cnt if self.cnt else float("nan")


def thirds_hz(lo=1.0, hi=20000.0):
    k = np.arange(np.floor(3 * np.log2(lo / 1000)), np.ceil(3 * np.log2(hi / 1000)) + 1)
    return 1000 * 2 ** (k / 3)


def third_octave_spectrum(segments, fs, cal=None, offset_db=0.0, nfft=1 << 20):
    """1/3-oct band levels (dB, + offset) of the raw audio with the FULL cal correction (no clamp, no HP), Welch (Hann,
    50 %) over the given segments; plus the energy split below 10 Hz, 10–20 Hz and below the cal file's first point."""
    win = np.hanning(nfft)
    scale = 1.0 / (np.sum(win ** 2) * nfft)              # Σ_k P[k] (one-sided) = mean square
    acc, n = np.zeros(nfft // 2 + 1), 0
    for x in segments:
        x = np.asarray(x, dtype=float)
        for i in range(0, len(x) - nfft + 1, nfft // 2):
            X = np.fft.rfft(x[i:i + nfft] * win)
            acc += np.abs(X) ** 2; n += 1
    if not n:
        return None
    P = acc / n * scale
    P[1:-1] *= 2
    f = np.fft.rfftfreq(nfft, 1 / fs)
    G2 = np.ones_like(f)
    if cal is not None:
        G2[1:] = 10 ** (g_db(cal, f[1:], "iii") / 10)
    Pc = P * G2
    fc = thirds_hz()
    lv = []
    for c in fc:
        m = (f >= c * 2 ** (-1 / 6)) & (f < c * 2 ** (1 / 6))
        s = Pc[m].sum()
        lv.append(10 * np.log10(s) + offset_db if s > 0 else None)
    tot = Pc[f >= 0.9].sum()

    def share(m):
        s = Pc[m].sum()
        return {"db": 10 * np.log10(s) + offset_db if s > 0 else None, "fractionOfTotal": float(s / tot) if tot > 0 else None}
    first = float(cal[0][0]) if cal is not None else None
    return {"fHz": fc.tolist(), "db": lv, "nfft": nfft, "averages": n,
            "totalZFrom1HzDb": 10 * np.log10(tot) + offset_db if tot > 0 else None,
            "below10Hz": share((f >= 0.9) & (f < 10)), "from10to20Hz": share((f >= 10) & (f < 20)),
            "belowCalFirstPoint": share((f >= 0.9) & (f < first)) if first else None, "calFirstPointHz": first}

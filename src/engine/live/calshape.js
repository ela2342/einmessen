// E-61a (engine-spec v1.103, AE): the mic's cal curve SHAPE for the SPL meter and the per-band SPL. Display only — every
// safety threshold stays on raw dBFS. G(f) = 10^(−clamp(cal(f) − cal(1 kHz), ±12 dB)/20) (edges held, calDbAt), times an
// LR4 high-pass at 10 Hz and a low-pass at 20 kHz (the IEC 61672 Z band), so infrasound and the mic's own LF noise aren't
// amplified without bound. The 1 kHz value stays in the SPL offset K (E-80). Pure; Node and worker.

import { calDbAt } from '../cal.js';
import { rfft, irfft } from '../dsp/fft.js';

export const CAL_SHAPE_LIMIT_DB = 12, CAL_SHAPE_HP_HZ = 10, CAL_SHAPE_LP_HZ = 20000;
// E-61d v1.127 (owner decision): the REW-compatible wide Z band — the full cal correction (clamp widened to ±20 dB as a
// guard only), a 1st-order high-pass at 2.0 Hz instead of the LR4 at 10 Hz, the same BW4 low-pass at 20 kHz. Z only.
export const CAL_SHAPE_WIDE_LIMIT_DB = 20, CAL_SHAPE_WIDE_HP_HZ = 2.0;
export const CAL_SHAPE_BANDS = Object.freeze(['iec', 'wide']);

/** |LR4 high-pass at fc|² = (f/fc)^8 / (1 + (f/fc)^4)² (Butterworth² ), in dB. */
const lr4HpDb = (f, fc) => { if (!(f > 0)) return -Infinity; const r = Math.pow(f / fc, 4); return 20 * Math.log10(r / (1 + r)); };
/** |1st-order high-pass at fc|² = 1 / (1 + (fc/f)²), in dB. */
const hp1Db = (f, fc) => (f > 0 ? -10 * Math.log10(1 + Math.pow(fc / f, 2)) : -Infinity);
/** a 4th-order Butterworth low-pass at fc, in dB (|H|² = 1 / (1 + (f/fc)^8)). */
const bw4LpDb = (f, fc) => -10 * Math.log10(1 + Math.pow(f / fc, 8));

/**
 * The correction in dB at f. band 'iec' (E-61a, default): −clamp(cal(f) − cal(1 kHz), ±12) + LR4 HP 10 Hz + LP 20 kHz.
 * band 'wide' (E-61d v1.127): −clamp(…, ±20) + 1st-order HP 2.0 Hz + LP 20 kHz. micCal null → only the band.
 */
export function calShapeDb(micCal, f, band = 'iec') {
  if (band === 'wide') return wideFirDb(micCal, f) + hp1Db(f, CAL_SHAPE_WIDE_HP_HZ);
  const rel = micCal ? calDbAt(micCal, f) - calDbAt(micCal, 1000) : 0;
  if (band !== 'iec') throw new Error(`cal-shape band ${band} ('iec' | 'wide')`);
  return -Math.max(-CAL_SHAPE_LIMIT_DB, Math.min(CAL_SHAPE_LIMIT_DB, rel)) + lr4HpDb(f, CAL_SHAPE_HP_HZ) + bw4LpDb(f, CAL_SHAPE_LP_HZ);
}

/** The wide band without its 1st-order HP (the part the FIR realises; the HP runs as an exact IIR after it). Finite at DC. */
function wideFirDb(micCal, f) {
  const rel = micCal ? calDbAt(micCal, f) - calDbAt(micCal, 1000) : 0;
  return -Math.max(-CAL_SHAPE_WIDE_LIMIT_DB, Math.min(CAL_SHAPE_WIDE_LIMIT_DB, rel)) + bw4LpDb(f, CAL_SHAPE_LP_HZ);
}

/**
 * Per-bin POWER factors on an n-point FFT grid for the spectrum: |G(f)|² · 10^(−cal(1 kHz)/10) (the absolute part the RTA
 * always applied, so the UI's offsetCalibratedDb is unchanged) — E-61a: the shape clamped to ±12 dB.
 */
export function calShapePowerFactors(micCal, n, fs) {
  const h = n / 2, K = new Float64Array(h + 1), c1k = micCal ? calDbAt(micCal, 1000) : 0;
  for (let k = 0; k <= h; k++) { const f = k * fs / n; K[k] = k === 0 ? 0 : Math.pow(10, (calShapeDb(micCal, f) - c1k) / 10); }
  return K;
}

/** E-61c (v1.119, BUG-103): the block hop is at most 0.1 s, a power of two (4096 at 44.1/48 kHz, 8192 at 96 kHz). */
export const calShapeHop = (fs) => 2 ** Math.floor(Math.log2(0.1 * fs));

/**
 * Streaming linear-phase FIR of G (frequency sampling, L = 16384 taps at 44.1/48 kHz, 32768 at 96 kHz; Tukey-tapered so the bin
 * values are exact), applied by overlap-save on M = 2L with a SHORT hop (E-61c): every H = calShapeHop(fs) new samples the
 * latest M input samples are transformed and the newest H outputs (all valid, H ≤ M − L + 1) are released. The SLM's
 * exponential therefore advances every ≤ 0.1 s (was 16385 samples = 0.34 s), and the latency is L/2 + H ≈ 0.26 s at 48 kHz
 * (was ≈ 0.51 s). The output is the same exact linear convolution as before (zero history), only released in shorter
 * blocks. process(x) → the filtered samples available so far (same total count as fed, delayed). Accuracy vs G on the
 * 1/6-oct grid: see tests (±0.2 dB, AE).
 */
export class CalShapeFilter {
  constructor(micCal, fs, band = 'iec') {
    this.fs = fs;
    const L = fs >= 88200 ? 32768 : 16384, M = 2 * L, h = M / 2;
    // zero-phase design on the M grid, then a linear-phase kernel of L taps centred at L/2 (a Tukey taper on the outer 5 %
    // keeps the truncation ripple down)
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    if (!CAL_SHAPE_BANDS.includes(band)) throw new Error(`cal-shape band ${band} ('iec' | 'wide')`);
    this.band = band;
    // 'wide' (E-61d): the FIR carries the cal + LP, flat into DC; the 1st-order HP at 2 Hz is a bilinear IIR on the output
    // (exact in magnitude; a 16384-tap FIR resolves only ≈ 3 Hz and would miss the 1–5 Hz region by up to 2 dB)
    if (band === 'wide') for (let k = 0; k <= h; k++) re[k] = Math.pow(10, wideFirDb(micCal, k * fs / M) / 20);
    else for (let k = 1; k <= h; k++) re[k] = Math.pow(10, calShapeDb(micCal, k * fs / M, band) / 20);
    const imp = irfft(re, im, M);                                        // zero-phase, circular
    const kern = new Float64Array(M);
    const half = L / 2, taper = Math.round(0.05 * half);
    for (let j = -half; j < half; j++) {
      const a = Math.abs(j), w = a > half - taper ? 0.5 * (1 + Math.cos(Math.PI * (a - (half - taper)) / taper)) : 1;
      kern[j + half] = imp[(j + M) % M] * w;
    }
    this.L = L; this.M = M; this.H = Math.min(calShapeHop(fs), M - L + 1);   // hop (new samples per block), E-61c
    this.K = rfft(kern, M);
    this.buf = new Float64Array(M); this.fill = M - this.H;                // the history before the first sample is zeros
    this.out = [];
    if (band === 'wide') {
      const t = Math.tan(Math.PI * CAL_SHAPE_WIDE_HP_HZ / fs);
      this.hp = { b0: 1 / (1 + t), a1: (t - 1) / (t + 1), x1: 0, y1: 0 };
    } else this.hp = null;
  }
  /** Latency of the released output in samples: the kernel's centre (L/2) plus at most one hop of buffering. */
  get latencySamples() { return this.L / 2 + this.H; }
  /** Feed samples, get the filtered samples that became available (delayed by L/2 + buffering). */
  process(x) {
    const res = [];
    for (let i = 0; i < x.length; i++) {
      this.buf[this.fill++] = x[i];
      if (this.fill === this.M) {
        const X = rfft(this.buf, this.M), re = new Float64Array(X.re.length), im = new Float64Array(X.im.length);
        for (let k = 0; k < re.length; k++) { re[k] = X.re[k] * this.K.re[k] - X.im[k] * this.K.im[k]; im[k] = X.re[k] * this.K.im[k] + X.im[k] * this.K.re[k]; }
        const y = irfft(re, im, this.M);
        res.push(y.subarray(this.M - this.H));                          // the newest H outputs (valid: M − H ≥ L − 1)
        this.buf.copyWithin(0, this.H); this.fill = this.M - this.H;    // slide the window by one hop
      }
    }
    if (!res.length) return new Float64Array(0);
    let o;
    if (res.length === 1) o = Float64Array.from(res[0]);
    else { const n = res.reduce((s, r) => s + r.length, 0); o = new Float64Array(n); let p = 0; for (const r of res) { o.set(r, p); p += r.length; } }
    const hp = this.hp;
    if (hp) {
      for (let i = 0; i < o.length; i++) { const v = o[i], y = hp.b0 * (v - hp.x1) - hp.a1 * hp.y1; hp.x1 = v; hp.y1 = y; o[i] = y; }
    }
    return o;
  }
}

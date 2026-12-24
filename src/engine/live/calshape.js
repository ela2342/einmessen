// E-61a (engine-spec v1.103, AE): the mic's cal curve SHAPE for the SPL meter and the per-band SPL. Display only — every
// safety threshold stays on raw dBFS. G(f) = 10^(−clamp(cal(f) − cal(1 kHz), ±12 dB)/20) (edges held, calDbAt), times an
// LR4 high-pass at 10 Hz and a low-pass at 20 kHz (the IEC 61672 Z band), so infrasound and the mic's own LF noise aren't
// amplified without bound. The 1 kHz value stays in the SPL offset K (E-80). Pure; Node and worker.

import { calDbAt } from '../cal.js';
import { rfft, irfft } from '../dsp/fft.js';

export const CAL_SHAPE_LIMIT_DB = 12, CAL_SHAPE_HP_HZ = 10, CAL_SHAPE_LP_HZ = 20000;

/** |LR4 high-pass at fc|² = (f/fc)^8 / (1 + (f/fc)^4)² (Butterworth² ), in dB. */
const lr4HpDb = (f, fc) => { if (!(f > 0)) return -Infinity; const r = Math.pow(f / fc, 4); return 20 * Math.log10(r / (1 + r)); };
/** a 4th-order Butterworth low-pass at fc, in dB (|H|² = 1 / (1 + (f/fc)^8)). */
const bw4LpDb = (f, fc) => -10 * Math.log10(1 + Math.pow(f / fc, 8));

/** The correction in dB at f: −clamp(cal(f) − cal(1 kHz)) + HP 10 Hz + LP 20 kHz. micCal null → only the Z band. */
export function calShapeDb(micCal, f) {
  const rel = micCal ? calDbAt(micCal, f) - calDbAt(micCal, 1000) : 0;
  return -Math.max(-CAL_SHAPE_LIMIT_DB, Math.min(CAL_SHAPE_LIMIT_DB, rel)) + lr4HpDb(f, CAL_SHAPE_HP_HZ) + bw4LpDb(f, CAL_SHAPE_LP_HZ);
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

/**
 * Streaming linear-phase FIR of G (frequency sampling, L = 16384 taps at 44.1/48 kHz, 32768 at 96 kHz; Tukey-tapered so the bin
 * values are exact), applied by overlap-save. Latency ≈ L/2 + one hop (display only). process(x) → the filtered samples
 * available so far (same total count as fed, delayed). Accuracy vs G on the 1/6-oct grid: see tests (±0.2 dB, AE).
 */
export class CalShapeFilter {
  constructor(micCal, fs) {
    this.fs = fs;
    const L = fs >= 88200 ? 32768 : 16384, M = 2 * L, h = M / 2;
    // zero-phase design on the M grid, then a linear-phase kernel of L taps centred at L/2 (a Tukey taper on the outer 5 %
    // keeps the truncation ripple down)
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let k = 1; k <= h; k++) re[k] = Math.pow(10, calShapeDb(micCal, k * fs / M) / 20);
    const imp = irfft(re, im, M);                                        // zero-phase, circular
    const kern = new Float64Array(M);
    const half = L / 2, taper = Math.round(0.05 * half);
    for (let j = -half; j < half; j++) {
      const a = Math.abs(j), w = a > half - taper ? 0.5 * (1 + Math.cos(Math.PI * (a - (half - taper)) / taper)) : 1;
      kern[j + half] = imp[(j + M) % M] * w;
    }
    this.L = L; this.M = M; this.H = M - L + 1;                           // hop (new samples per block)
    this.K = rfft(kern, M);
    this.buf = new Float64Array(M); this.fill = L - 1;                    // the first L − 1 history samples are zeros
    this.out = [];
  }
  /** Feed samples, get the filtered samples that became available (delayed by L/2 + buffering). */
  process(x) {
    const res = [];
    for (let i = 0; i < x.length; i++) {
      this.buf[this.fill++] = x[i];
      if (this.fill === this.M) {
        const X = rfft(this.buf, this.M), re = new Float64Array(X.re.length), im = new Float64Array(X.im.length);
        for (let k = 0; k < re.length; k++) { re[k] = X.re[k] * this.K.re[k] - X.im[k] * this.K.im[k]; im[k] = X.re[k] * this.K.im[k] + X.im[k] * this.K.re[k]; }
        const y = irfft(re, im, this.M);
        res.push(y.subarray(this.L - 1));                               // the valid part (H samples)
        this.buf.copyWithin(0, this.M - (this.L - 1)); this.fill = this.L - 1;
      }
    }
    if (!res.length) return new Float64Array(0);
    if (res.length === 1) return Float64Array.from(res[0]);
    const n = res.reduce((s, r) => s + r.length, 0), o = new Float64Array(n); let p = 0;
    for (const r of res) { o.set(r, p); p += r.length; }
    return o;
  }
}

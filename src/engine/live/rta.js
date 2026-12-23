// Real-time analyser (architecture §13.1, AE ruling): multi-resolution FFT frames, Hann, one frame per hop (~fs/15).
// N_LF = 65536 (96 k: 131072) for bands with centre < 500 Hz, N_HF = 8192 (96 k: 16384) above. Fractional-octave bands
// 1/1, 1/3, 1/6, 1/12, 1/24 with base-2 centres 1000·2^(i/b) Hz, 20 Hz–20 kHz. Band power = Σ |X_k|² weighted by the
// overlap fraction of each bin with the band, scaled so that Σ bands = mean square of the frame (Hann power correction).
// Bands narrower than 2·ENBW of their FFT are widened symmetrically (in log f) to 2·ENBW and flagged resolution-limited.
// Averaging: none | F | S | inf (since reset), optional peak hold. dBFS. Mic cal (architecture §13.1, AE): applied PER FFT BIN
// before banding with engine/cal.js (|X|² · 10^(−cal(f)/10)); events say calibrated: true + micCalSha, else false/null.

import { rfft } from '../dsp/fft.js';
import { analogWeightingDb } from './weighting.js';
import { calDbAt } from '../cal.js';

export const RTA_SPLIT_HZ = 500;
export const BAND_FRACTIONS = Object.freeze([1, 3, 6, 12, 24]);
const ENBW_HANN = 1.5;                                                  // bins
const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);

export function rtaSizes(fs) {
  return fs === 96000 ? { nLF: 131072, nHF: 16384 } : { nLF: 65536, nHF: 8192 };
}

export function bandCentres(b, lo = 20, hi = 20000) {
  const out = [];
  for (let i = Math.ceil(b * Math.log2(lo / 1000) - 1e-9); 1000 * Math.pow(2, i / b) <= hi * (1 + 1e-9); i++) out.push(1000 * Math.pow(2, i / b));
  return out;
}

const hannCache = new Map();
function hann(n) {
  let w = hannCache.get(n);
  if (!w) { w = new Float64Array(n); let s2 = 0; for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); s2 += w[i] * w[i]; } w.s2 = s2; hannCache.set(n, w); }
  return w;
}

/** One-sided power spectrum of the last n samples of `ring` (Float64Array, `head` = next write index), Hann. */
export function frameSpectrum(ring, head, n) {
  const N = ring.length, w = hann(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = ring[(head - n + i + N) % N] * w[i];
  const X = rfft(x, n), P = new Float64Array(n / 2 + 1), scale = 2 / (n * w.s2);
  for (let k = 0; k <= n / 2; k++) P[k] = (X.re[k] ** 2 + X.im[k] ** 2) * scale * (k === 0 || k === n / 2 ? 0.5 : 1);
  return P;                                                             // Σ P = mean square of the windowed-corrected frame
}

/** Overlap-weighted band power of [f1, f2] from a one-sided power spectrum with bin spacing df. */
function bandPower(P, df, f1, f2) {
  const k0 = Math.max(0, Math.floor(f1 / df - 0.5)), k1 = Math.min(P.length - 1, Math.ceil(f2 / df + 0.5));
  let s = 0;
  for (let k = k0; k <= k1; k++) {
    const lo = Math.max(f1, (k - 0.5) * df), hi = Math.min(f2, (k + 0.5) * df);
    if (hi > lo) s += P[k] * (hi - lo) / df;
  }
  return s;
}

/** Per-bin power correction 10^(−cal(f)/10) on an n-point FFT grid (E-41 rule, held edges). */
function calPowerFactors(micCal, n, fs) {
  const h = n / 2, K = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) K[k] = Math.pow(10, -calDbAt(micCal, k * fs / n) / 10);
  return K;
}

export class Rta {
  /** opts: { fs, bands: 1|3|6|12|24, weighting 'A'|'C'|'Z', averaging 'none'|'F'|'S'|'inf'|τ seconds, peakHold } */
  constructor({ fs, bands = 3, weighting = 'Z', averaging = 'F', peakHold = false, rangeHz = [20, 20000] }) {
    if (!BAND_FRACTIONS.includes(bands)) throw new Error(`bands must be one of ${BAND_FRACTIONS}`);
    this.fs = fs; this.bands = bands; this.weighting = weighting; this.averaging = averaging; this.peakHold = peakHold;
    const { nLF, nHF } = rtaSizes(fs);
    this.nLF = nLF; this.nHF = nHF; this.hop = Math.round(fs / 15);
    this.fc = bandCentres(bands, rangeHz[0], rangeHz[1]);
    const half = Math.pow(2, 1 / (2 * bands));
    this.edges = this.fc.map((f) => {
      const n = f < RTA_SPLIT_HZ ? nLF : nHF, df = fs / n, need = 2 * ENBW_HANN * df;
      let f1 = f / half, f2 = f * half, limited = false;
      if (f2 - f1 < need) {                                             // widen symmetrically in log f to 2·ENBW
        const r = (need + Math.sqrt(need * need + 4 * f * f)) / (2 * f);  // f·r − f/r = need
        f1 = f / r; f2 = f * r; limited = true;
      }
      return { f1, f2, n, limited, wDb: analogWeightingDb(weighting, f) };
    });
    this.resolutionLimited = Uint8Array.from(this.edges, (e) => (e.limited ? 1 : 0));
    this.tau = typeof averaging === 'number' ? averaging : { F: 0.125, S: 1 }[averaging];   // number = exponential τ in s (programme-diff)
    this.reset();
  }
  reset() { this.avg = null; this.count = 0; this.hold = null; }
  /** Set/clear the mic cal: per-bin power factors for both FFT grids (exact for any spectrum). Resets averaging. */
  setMicCal(micCal) {
    this.micCal = micCal ?? null;
    this.calLF = micCal ? calPowerFactors(micCal, this.nLF, this.fs) : null;
    this.calHF = micCal ? calPowerFactors(micCal, this.nHF, this.fs) : null;
    this.reset();
  }
  /** Compute one frame from the ring buffer (needs ≥ nLF samples). Returns band mean squares (linear). */
  /** Band mean squares (linear, this RTA's bands, weighting and cal) from raw per-bin spectra of both FFT sizes. */
  bandsFromSpectra(PLraw, PHraw) {
    let PL = PLraw, PH = PHraw;
    if (this.calLF) { PL = Float64Array.from(PLraw, (v, k) => v * this.calLF[k]); PH = Float64Array.from(PHraw, (v, k) => v * this.calHF[k]); }
    return Float64Array.from(this.edges, (e) => {
      const P = e.n === this.nLF ? PL : PH, df = this.fs / e.n;
      return bandPower(P, df, e.f1, e.f2) * Math.pow(10, e.wDb / 10);
    });
  }
  frame(ring, head) {
    const cur = this.bandsFromSpectra(frameSpectrum(ring, head, this.nLF), frameSpectrum(ring, head, this.nHF));
    if (!this.avg || this.averaging === 'none') this.avg = Float64Array.from(cur);
    else if (this.averaging === 'inf') { const k = this.count + 1; for (let i = 0; i < cur.length; i++) this.avg[i] += (cur[i] - this.avg[i]) / k; }
    else { const a = 1 - Math.exp(-this.hop / (this.tau * this.fs)); for (let i = 0; i < cur.length; i++) this.avg[i] += a * (cur[i] - this.avg[i]); }
    this.count++;
    if (this.peakHold) { if (!this.hold) this.hold = Float64Array.from(this.avg); else for (let i = 0; i < cur.length; i++) this.hold[i] = Math.max(this.hold[i], this.avg[i]); }
    return this.avg;
  }
  read() {
    return { fHz: Float32Array.from(this.fc), dbfs: this.avg ? Float32Array.from(this.avg, db10) : null,
             peakDbfs: this.hold ? Float32Array.from(this.hold, db10) : null,
             resolutionLimited: Uint8Array.from(this.resolutionLimited), bands: this.bands, weighting: this.weighting,
             averaging: this.averaging, calibrated: !!this.micCal, micCalSha: this.micCal?.sha256 ?? null };
  }
}

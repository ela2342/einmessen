// Display-only helpers (architecture §3.4 `display`). Derived per-bin quantities are computed here from a stored
// ChannelResult, never stored (one implementation, no stale copies). Pure; Node and browser.

import { rfft } from './dsp/fft.js';
import { logGrid, smoothPowers, smoothComplex, smoothPower, binWindow } from './dsp/smoothing.js';
import { hilbertEnvelope, taper } from './analysis.js';
import { calDbAt, calFactorBins } from './cal.js';

export { logGrid, smoothPower, smoothComplex };

const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);

/**
 * Per-bin statistics of a channel (E-35), from the stored RAW data (no hRaw exists, architecture v1.0):
 * H̄·W = rfft(ir)·e^(−j2πk·D_shift/L) and |H̄|² = |rfft(ir)|²/W² where the taper W > 0 (W = 1 in 20 Hz–20 kHz).
 * Returns Float64Arrays over bins 0…L/2: { h2: |H̄|², nbar: N̄ = σ²/B, sigma2, shat: max(|H̄|² − N̄, 0) }, or null
 * for imports (no σ²).
 * opts: { sampleRate, stimulusBandHz, validBandHz } (defaults 48 kHz, [16, 21000], [20, 20000]).
 */
export function binStats(channel, opts = {}) {
  const s2 = channel.sigma2Raw, B = channel.blocks;
  if (!s2 || !(B >= 1) || !channel.ir) return null;
  const fs = opts.sampleRate ?? 48000, band = opts.stimulusBandHz ?? [16, 21000], valid = opts.validBandHz ?? [20, 20000];
  const n = s2.length, L = 2 * (n - 1);
  const X = rfft(channel.ir, L);
  const h2 = new Float64Array(n), nbar = new Float64Array(n), shat = new Float64Array(n), sigma2 = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const w = taper(k * fs / L, band, valid);
    if (w > 0) h2[k] = (X.re[k] ** 2 + X.im[k] ** 2) / (w * w);
    sigma2[k] = s2[k]; nbar[k] = s2[k] / B; shat[k] = Math.max(h2[k] - nbar[k], 0);
  }
  return { h2, nbar, sigma2, shat };
}

/**
 * SNR / coherence for display (E-35/E-36): numerator and denominator smoothed SEPARATELY over max(1/12 oct, 5 bins),
 * then Ŝ_sm = max(⟨|H̄|²⟩ − ⟨N̄⟩, 0); SNR_avg = Ŝ_sm/⟨N̄⟩, SNR_blk = Ŝ_sm/⟨σ²⟩, γ² = SNR_blk/(1 + SNR_blk).
 * opts: { fHz (grid, default 20 Hz–20 kHz 48 ppo), sampleRate (48000), oct (1/12), minBins (5) }.
 * Returns { fHz, magDb, noiseDb, snrAvgDb, snrBlkDb, coherence } (Float64Array each), or null for imports.
 */
export function snr(channel, opts = {}) {
  const st = binStats(channel, opts);
  if (!st) return null;
  const fs = opts.sampleRate ?? 48000, n = st.h2.length, L = 2 * (n - 1), df = fs / L;
  const fHz = opts.fHz ?? logGrid(20, 20000, 48);
  const [h2, nb, s2] = smoothPowers([st.h2, st.nbar, st.sigma2], df, fHz, { oct: opts.oct ?? 1 / 12, minBins: opts.minBins ?? 5, kMin: 1, kMax: n - 2 });
  const m = fHz.length, magDb = new Float64Array(m), noiseDb = new Float64Array(m), snrAvgDb = new Float64Array(m),
        snrBlkDb = new Float64Array(m), coherence = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const S = Math.max(h2[i] - nb[i], 0);
    magDb[i] = db10(h2[i]); noiseDb[i] = db10(nb[i]);
    const sa = nb[i] > 0 ? S / nb[i] : Infinity, sb = s2[i] > 0 ? S / s2[i] : Infinity;
    snrAvgDb[i] = db10(sa); snrBlkDb[i] = db10(sb);
    coherence[i] = Number.isFinite(sb) ? sb / (1 + sb) : 1;
  }
  return { fHz, magDb, noiseDb, snrAvgDb, snrBlkDb, coherence };
}

/** Band SNR (E-37) over the bins of [loHz, hiHz], dB: n_β·max(Σ|H̄|² − ΣN̄, 0)/ΣN̄. */
export function bandSnrDb(channel, loHz, hiHz, sampleRate = 48000) {
  const st = binStats(channel, { sampleRate });
  if (!st) return NaN;
  const n = st.h2.length, df = sampleRate / (2 * (n - 1));
  const k0 = Math.ceil(loHz / df), k1 = Math.floor(hiHz / df);
  let h = 0, nn = 0;
  for (let k = k0; k <= k1; k++) { h += st.h2[k]; nn += st.nbar[k]; }
  return db10((k1 - k0 + 1) * Math.max(h - nn, 0) / nn);     // bias correction on the band sum (see analysis.bandSnr)
}

/** Transfer function of (ir, t0S) on an nfft grid with absolute timing: H(f) = e^(−j2πf·t0)·DFT_N(ir). */
export function irToTf(ir, t0S, nfft = 1 << Math.ceil(Math.log2(ir.length)), sampleRate = 48000) {
  const X = rfft(ir, nfft), n = X.re.length, re = new Float64Array(n), im = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const ph = -2 * Math.PI * (k * sampleRate / nfft) * t0S, c = Math.cos(ph), s = Math.sin(ph);
    re[k] = X.re[k] * c - X.im[k] * s; im[k] = X.re[k] * s + X.im[k] * c;
  }
  return { re, im, df: sampleRate / nfft };
}

/** Group delay in ms on grid fHz from a complex spectrum (bins, spacing df), smoothed complex over `oct`. */
export function groupDelayMs(re, im, df, fHz, { oct = 1 / 24, minBins = 3 } = {}) {
  const n = re.length, out = new Float64Array(fHz.length);
  for (let i = 0; i < fHz.length; i++) {
    const [k0, k1] = binWindow(fHz[i], oct, df, n, Math.max(minBins, 3), 1, n - 2);
    if (k1 - k0 < 2) { out[i] = NaN; continue; }
    // average of phase differences between neighbouring bins, weighted by magnitude (robust to wraps)
    let sr = 0, si = 0;
    for (let k = k0; k < k1; k++) { // H[k+1]·conj(H[k])
      sr += re[k + 1] * re[k] + im[k + 1] * im[k];
      si += im[k + 1] * re[k] - re[k + 1] * im[k];
    }
    const dphi = Math.atan2(si, sr);
    out[i] = -dphi / (2 * Math.PI * df) * 1000;
  }
  return out;
}

/** Energy-time curve: 10·log10(Hilbert envelope²) re its peak, dB. ir length must be a power of two. */
export function etc(ir) {
  const n = 1 << Math.ceil(Math.log2(ir.length));
  const x = new Float64Array(n); x.set(ir);
  const e = hilbertEnvelope(x);
  let m = 0; for (const v of e) if (v > m) m = v;
  return Float64Array.from(e.subarray(0, ir.length), (v) => 20 * Math.log10(Math.max(v / m, 1e-15)));
}

/**
 * applyCal (D-016, architecture §3.3): the ONLY JS application of a mic calibration, for DISPLAY of series derived from a
 * Measurement (never for DesignResult curves, never written back into stored data).
 * H_true = H_meas · 10^(−cal(f)/20), cal linear in dB over log2 f, held outside the file range (E-41).
 * tf: { re, im } (complex, any grid) or { db } (magnitude in dB); freqs: Hz per element. Returns a NEW object of the same kind.
 * micCal null → returns a copy unchanged (callers show the "uncalibrated" state).
 */
export function applyCal(tf, freqs, micCal) {
  const n = freqs.length;
  if (tf.db) {
    const db = new Float64Array(n);
    for (let i = 0; i < n; i++) db[i] = tf.db[i] - (micCal ? calDbAt(micCal, freqs[i]) : 0);
    return { db };
  }
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const g = micCal ? Math.pow(10, -calDbAt(micCal, freqs[i]) / 20) : 1;
    re[i] = tf.re[i] * g; im[i] = tf.im[i] * g;
  }
  return { re, im };
}

export { calDbAt, calFactorBins };

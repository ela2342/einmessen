// Measurement analysis (engine-spec §2–§5): pass 0 arrival, pass 1 drift + clock-slip detection, pass 2 resampling +
// residual check, Hadamard separation, H̄ / σ² / ambient noise, IR with absolute timing, t_peak / t_onset / polarity,
// quality (E-37a/b), window checks (E-21). Pure: Float32Array in, plain objects out. Node and browser (engine worker).
//
// Recording convention: recording[0] is r = −preroll, i.e. playback start (r = 0) is at index P = round(tPrerollS·fs).

import { rfft, irfft, fft, nextPow2 } from './dsp/fft.js';
import { resampleDrift, kernelForRate } from './dsp/resample.js';
import { median, percentile, lineFit, parabolicPeak, madSigma } from './dsp/stats.js';
import { refinePeak } from './dsp/peak.js';
import { channelStimulus, segmentSign, stimulusBins, timeline, buildProgram, fadeGainAt } from './stimulus.js';

export const ENGINE_VERSION = 'einmessen-engine/0.1.0';

const LN10_20 = Math.LN10 / 20;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));
const db20 = (x) => 20 * Math.log10(Math.max(Math.abs(x), 1e-300));

/** Thrown for conditions that make the measurement invalid (status 'invalid'); carries a stable code. */
export class AnalysisError extends Error {
  constructor(code, message) { super(message ?? code); this.code = code; }
}

// ---------------------------------------------------------------------------------------------------------------
// Pass 0 (E-19)

export const ARRIVAL_EXCERPT_S = 2;          // E-19 v1.27: the stimulus from t = 0 (segment 0 with its fade-in)
export const ARRIVAL_MIN_PEAK_DB = 15;       // a valid arrival: correlation peak ≥ 15 dB over the correlation RMS
export const LOW_MIC_SNR_DB = 10;            // signal vs ambient over the first block below this → warning 'low-mic-snr'
export const NO_DRIFT_MESSAGE = 'Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise.';
export const NO_SIGNAL_MESSAGE = 'No test signal found at the microphone: check the output routing, the mic and the input selection.';

const excerptCache = new WeakMap();
/** Per channel the first ARRIVAL_EXCERPT_S of what was played (buffer × the master-gain fade), float64. */
function stimulusExcerpts(plan) {
  let ex = excerptCache.get(plan);
  if (ex) return ex;
  const prog = buildProgram(plan), n = Math.min(prog.playFrames, Math.round(ARRIVAL_EXCERPT_S * plan.sampleRate));
  ex = plan.channels.map((ch) => { const b = prog.buffers.get(ch.out), x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = b[i] * fadeGainAt(prog.fade, i); return x; });
  excerptCache.set(plan, ex);
  return ex;
}

/**
 * Pass 0 (E-19 v1.27, AE): ambient = median 10 ms-frame power of the pre-roll; arrival per channel by a LINEAR matched
 * filter — cross-correlation of the recording (r ≥ 0) with that channel's own stimulus from t = 0, lags 0…searchEnd
 * (one FFT correlation per channel). A channel's arrival is valid if its peak is ≥ 15 dB over the correlation RMS;
 * D_env = the earliest valid arrival (null: no valid channel → 'no-signal'). micSnrDb: signal vs ambient over the first
 * block after D_env. Partial recordings (interim): null until a full excerpt + some lag range is available.
 * Without a plan (legacy callers): the previous energy onset.
 */
export function pass0(rec, P, fs, searchEnd, plan = null) {
  const F = Math.round(0.01 * fs);
  const fr = [];
  for (let i = 0; i + F <= P; i += F) {
    let s = 0; for (let j = i; j < i + F; j++) s += rec[j] * rec[j];
    fr.push(s / F);
  }
  const ambPow = fr.length ? median(fr) : 0;
  const ambientDbfs = db10(ambPow);
  if (!plan) {                                                          // legacy energy onset (A + 10 dB)
    const thr = Math.max(ambPow, 1e-30) * 10, end = Math.min(rec.length, P + searchEnd);
    for (let i = P; i + F <= end; i += F) { let s = 0; for (let j = i; j < i + F; j++) s += rec[j] * rec[j]; if (s / F > thr) return { ambientDbfs, ambientPow: ambPow, dEnvSamples: i - P }; }
    return { ambientDbfs, ambientPow: ambPow, dEnvSamples: null };
  }
  const xs = stimulusExcerpts(plan), nx = xs[0].length;
  // E-21c limit + 3 s: an arrival somewhat beyond the limit is still FOUND, so E-21c reports 'latency-exceeds-postroll'
  const latencyLimit = Math.round((plan.tPostrollS + plan.tSuffixS + plan.tPreS + 3) * fs);
  const maxLag = Math.min(searchEnd, latencyLimit, rec.length - P - nx);
  if (maxLag < Math.round(0.05 * fs)) return { ambientDbfs, ambientPow: ambPow, dEnvSamples: null, perChannel: [], incomplete: true };
  const N = nextPow2(nx + maxLag + 1);
  const Sre = new Float64Array(N), Sim = new Float64Array(N);
  for (let i = 0; i < nx + maxLag && P + i < rec.length; i++) Sre[i] = rec[P + i];
  fft(Sre, Sim);
  const perChannel = plan.channels.map((ch, c) => {
    const Xre = new Float64Array(N), Xim = new Float64Array(N); Xre.set(xs[c]); fft(Xre, Xim);
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k < N; k++) { re[k] = Sre[k] * Xre[k] + Sim[k] * Xim[k]; im[k] = Sim[k] * Xre[k] - Sre[k] * Xim[k]; }   // S · conj(X)
    fft(re, im, true);
    let pk = 0, lag = 0, ss = 0;
    for (let l = 0; l <= maxLag; l++) { const v = Math.abs(re[l]); ss += v * v; if (v > pk) { pk = v; lag = l; } }
    // the stimulus is periodic (L < excerpt): the same peak recurs at D + L, D + 2L… → the EARLIEST peak within 3 dB of the max
    const near = pk * Math.pow(10, -3 / 20);
    for (let l = 0; l < lag; l++) if (Math.abs(re[l]) >= near) { let m = l; while (m + 1 <= maxLag && Math.abs(re[m + 1]) > Math.abs(re[m])) m++; lag = m; break; }
    const rms = Math.sqrt(ss / (maxLag + 1)), peakToRmsDb = rms > 0 ? db20(pk / rms) : -Infinity;
    return { out: ch.out, valid: peakToRmsDb >= ARRIVAL_MIN_PEAK_DB, lagSamples: lag, peakToRmsDb };
  });
  const valid = perChannel.filter((x) => x.valid);
  const dEnvSamples = valid.length ? Math.min(...valid.map((x) => x.lagSamples)) : null;
  let micSnrDb = null;
  if (dEnvSamples !== null) {
    const tl = timeline(plan), n = Math.min(tl.M * tl.segSamples, rec.length - P - dEnvSamples);
    let s = 0; for (let i = 0; i < n; i++) { const v = rec[P + dEnvSamples + i]; s += v * v; }
    micSnrDb = n > 0 ? db10(Math.max(s / n - ambPow, 1e-30) / Math.max(ambPow, 1e-30)) : null;
  }
  return { ambientDbfs, ambientPow: ambPow, dEnvSamples, perChannel, micSnrDb };
}

// ---------------------------------------------------------------------------------------------------------------
// Segment spectra

function windowStarts(plan, tl, P, dShift, opts) {
  const per = plan.periodsPerSegment, L = tl.L, out = [];
  const analysed = opts.testHooks?.disableCyclicPrefix ? 0 : per - 1;   // E-08: analyse the last period
  for (let s = 0; s < tl.S; s++) out.push(P + s * tl.segSamples + analysed * L + dShift);
  return out;
}

function segmentSpectra(y, starts, L) {
  return starts.map((st) => rfft(y, L, st));
}

export const DRIFT_PEAK_MIN_DB = 15, DRIFT_VALID_FRACTION = 0.8;   // E-25 v1.28 (AE)
let lastXcorrPeakDb = -Infinity;                                       // set by every xcorrLag call (peak / correlation RMS)
const peakFraction = (dbs) => (dbs.length ? dbs.filter((d) => d >= DRIFT_PEAK_MIN_DB).length / dbs.length : 0);
// Circular cross-correlation lag between H_a = Za/X and H_b = Zb/X (E-23), parabolic refinement. Band kLo…kHi.
function xcorrLag(aRe, aIm, bRe, bIm, X, kLo, kHi, L, signA = 1, signB = 1) {
  const h = L / 2, re = new Float64Array(h + 1), im = new Float64Array(h + 1);
  const s = signA * signB;
  for (let k = kLo; k <= kHi; k++) {
    const m = X.re[k] * X.re[k] + X.im[k] * X.im[k];
    // a · conj(b) / |X|²
    re[k] = s * (aRe[k] * bRe[k] + aIm[k] * bIm[k]) / m;
    im[k] = s * (aIm[k] * bRe[k] - aRe[k] * bIm[k]) / m;
  }
  const r = irfft(re, im, L);
  let pk = 0, pv = -1, ss = 0;
  for (let i = 0; i < L; i++) { const v = Math.abs(r[i]); ss += v * v; if (v > pv) { pv = v; pk = i; } }
  lastXcorrPeakDb = ss > 0 ? db20(pv / Math.sqrt(ss / L)) : -Infinity;   // E-25 v1.28: peak over the correlation RMS
  let lag = refinePeak(re, im, kLo, kHi, L, pk).t;
  if (lag > L / 2) lag -= L;
  return lag;
}

/**
 * Per-channel lags λ_cs (E-22…E-24), unwrapped, and the line fit over the window centres.
 * DEVIATION from E-23 (AE consultation pending): the reference is not segment s* but the crosstalk-free template
 * H̄_c⁰ = (1/S)·Σ_s σ_cs·Y_s / X_c. Segment-vs-segment correlation contains the other channels coherently
 * (|X_d H_d|² with sign products) and fails completely for 2 channels of similar level; against the template the
 * other channels enter as X_d/X_c random-phase terms, i.e. as real noise. Returns { lags, eps, a, rho, residuals }.
 */
function channelDrift(Ys, ch, X, M, kLo, kHi, L, tCentres) {
  const S = Ys.length, h = L / 2;
  const tRe = new Float64Array(h + 1), tIm = new Float64Array(h + 1);
  for (let s = 0; s < S; s++) {
    const sg = segmentSign(ch.row, s, M) / S, Y = Ys[s];
    for (let k = kLo; k <= kHi; k++) { tRe[k] += sg * Y.re[k]; tIm[k] += sg * Y.im[k]; }
  }
  const lags = new Float64Array(S);
  const peakDbs = [];
  for (let s = 0; s < S; s++) { lags[s] = xcorrLag(Ys[s].re, Ys[s].im, tRe, tIm, X, kLo, kHi, L, segmentSign(ch.row, s, M), 1); peakDbs.push(lastXcorrPeakDb); }
  for (let s = 1; s < S; s++) {                                        // E-24 unwrap
    while (lags[s] - lags[s - 1] > L / 2) lags[s] -= L;
    while (lags[s] - lags[s - 1] < -L / 2) lags[s] += L;
  }
  const fit = lineFit(tCentres, lags);
  return { lags, eps: fit.b, a: fit.a, rho: fit.rms, residuals: fit.residuals, peakFraction: peakFraction(peakDbs) };
}

function lsq(cols, y) {
  // least squares with a few columns via normal equations (Gaussian elimination with partial pivoting)
  const p = cols.length, A = Array.from({ length: p }, () => new Float64Array(p + 1));
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) { let s = 0; for (let n = 0; n < y.length; n++) s += cols[i][n] * cols[j][n]; A[i][j] = s; }
    let s = 0; for (let n = 0; n < y.length; n++) s += cols[i][n] * y[n]; A[i][p] = s;
  }
  for (let i = 0; i < p; i++) {
    let m = i; for (let r = i + 1; r < p; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]];
    if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let r = 0; r < p; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let j = i; j <= p; j++) A[r][j] -= f * A[i][j]; }
  }
  return Array.from({ length: p }, (_, i) => A[i][p] / A[i][i]);
}

/**
 * Clock-slip test, engine-spec v1.2 E-26 (AE procedure). lagsPerChannel: segment lags λ_cs (unwrapped) of the
 * channels valid by level; tCentres: window centres.
 * 1. common lag λ_s = inverse-variance-weighted mean of (λ_cs − mean_s λ_cs), σ_c = 1.4826·MAD(Δλ_cs)/√2;
 * 2. step model λ_s = a + ε·t_s + δ·[s ≥ k] for every k (with and without segment k);
 * 3. edge test: first/last segment against the line through the others;
 * 4. slip if max(|δ|, d_edge) > 0.5 samples; 5. common σ > 0.1 → unreliable.
 * Returns { slip, segment, sizeSamples, sigma, unreliable }.
 */
export function slipTest(lagsPerChannel, tCentres) {
  const S = tCentres.length;
  if (!lagsPerChannel.length || S < 3) return { slip: false, sigma: NaN, unreliable: false };
  const t = Float64Array.from(tCentres, (v) => v / 1e6);
  const one = new Float64Array(S).fill(1);
  let wsum = 0;
  const lam = new Float64Array(S);
  for (const lags of lagsPerChannel) {
    const m = lags.reduce((a, b) => a + b, 0) / S;
    const d = Float64Array.from({ length: S - 1 }, (_, s) => lags[s + 1] - lags[s]);
    const md = median(d);
    const sc = Math.max(1.4826 * median(Array.from(d, (v) => Math.abs(v - md))) / Math.SQRT2, 1e-4);
    const w = 1 / (sc * sc);
    wsum += w;
    for (let s = 0; s < S; s++) lam[s] += w * (lags[s] - m);
  }
  for (let s = 0; s < S; s++) lam[s] /= wsum;
  const sigma = 1 / Math.sqrt(wsum);
  const cands = [];
  const consider = (size, k, type = 'step') => { cands.push({ size, segment: k, type }); };
  for (let k = 1; k < S; k++) {
    const u = Float64Array.from({ length: S }, (_, s) => (s >= k ? 1 : 0));
    const full = lsq([one, t, u], lam);
    if (full) consider(full[2], k);
    if (S - 1 >= 5) {                                                 // excluding segment k leaves ≥ 2 dof
      const keep = [...Array(S).keys()].filter((s) => s !== k);
      const sel = (a) => Float64Array.from(keep, (s) => a[s]);
      const ex = lsq([sel(one), sel(t), sel(u)], sel(lam));
      if (ex && keep.some((s) => s >= k) && keep.some((s) => s < k)) consider(ex[2], k, 'step-excluded');
    }
  }
  for (const e of [0, S - 1]) {                                       // edge test
    const keep = [...Array(S).keys()].filter((s) => s !== e);
    const sel = (a) => Float64Array.from(keep, (s) => a[s]);
    const f = lsq([sel(one), sel(t)], sel(lam));
    if (f) consider(lam[e] - (f[0] + f[1] * t[e]), e, 'edge');
  }
  // the largest step; among candidates within 0.05 samples of it, the tightest location (plain step < edge < k excluded)
  const top = cands.reduce((m, c) => Math.max(m, Math.abs(c.size)), 0), rank = { step: 0, edge: 1, 'step-excluded': 2 };
  const best = cands.filter((c) => Math.abs(c.size) >= top - 0.05).sort((a, b) => rank[a.type] - rank[b.type] || Math.abs(b.size) - Math.abs(a.size))[0] ?? { size: 0, segment: -1, type: 'step' };
  // E-26 step 5 (v1.30, AE): σ_common > 0.1 samples → no verdict at all (warning 'slip-detection-unreliable' only)
  const unreliable = sigma > 0.1;
  // bracketing windows (AE): a step at k lies between windows k−1 and k; an edge outlier between the edge and its neighbour
  // 'step-excluded': segment k itself is excluded (a slip inside or around window k) → between windows k−1 and k+1
  const bracket = best.type === 'edge' ? (best.segment === 0 ? [0, 1] : [S - 2, S - 1])
    : best.type === 'step-excluded' ? [best.segment - 1, Math.min(S - 1, best.segment + 1)] : [best.segment - 1, best.segment];
  return { slip: !unreliable && Math.abs(best.size) > 0.5, segment: best.segment, type: best.type, bracket, sizeSamples: best.size, sigma, unreliable };
}

/**
 * Clock-slip detector on identical excitation (addition to E-26, AE consultation pending): segments s and s + M carry
 * exactly the same signal on every channel, so after drift correction the lag of Y_{s+M} against Y_s (full mix,
 * whitened by 1/|X_0|²) is ≈ 0, independent of crosstalk. A slip of q samples between them shows as a step of q in
 * these lags. Flag if max − min > 0.5 samples. Needs B ≥ 2. Returns { slip, segment, rangeSamples, deltas }.
 */
export function pairSlip(Ys, M, X, kLo, kHi, L) {
  const S = Ys.length, deltas = [], peaks = [];
  for (let s = 0; s + M < S; s++) { deltas.push(xcorrLag(Ys[s + M].re, Ys[s + M].im, Ys[s].re, Ys[s].im, X, kLo, kHi, L)); peaks.push(lastXcorrPeakDb); }
  if (!deltas.length) return { slip: false, deltas };
  // E-26b (v1.30, AE): a verdict only if EVERY pair's correlation peak is ≥ 15 dB over its RMS; else skipped (unreliable)
  if (peaks.some((p) => !(p >= DRIFT_PEAK_MIN_DB))) return { slip: false, unreliable: true, deltas, minPeakDb: Math.min(...peaks) };
  let lo = 0, hi = 0;
  deltas.forEach((d, i) => { if (d < deltas[lo]) lo = i; if (d > deltas[hi]) hi = i; });
  const range = deltas[hi] - deltas[lo];
  // E-26b v1.33 (AE): a verdict only for a CONSISTENT step pattern — (i) ≥ 2 pairs with |Δ| > 0.5 samples (Δ against the
  // median pair lag), agreeing within 0.3 samples; (ii) the affected pairs contiguous; (iii) overlap with E-26's range
  // (checked by the caller when E-26 is reliable). Anything else with range > 0.5 → unreliable (no verdict).
  const med = median(deltas), dev = deltas.map((d) => d - med);
  const aff = dev.map((v, i) => (Math.abs(v) > 0.5 ? i : -1)).filter((i) => i >= 0);
  const vals = aff.map((i) => dev[i]);
  const agree = vals.length >= 2 && Math.max(...vals) - Math.min(...vals) <= 0.3;
  const contiguous = aff.length >= 2 && aff.every((v, k) => k === 0 || v === aff[k - 1] + 1);
  if (!(agree && contiguous)) return { slip: false, unreliable: range > 0.5, deltas, rangeSamples: range, reason: 'inconsistent' };
  // interval: the intersection of the affected pairs' spans [window s, window s+M] → windows max(s) … min(s)+M
  const j0 = Math.max(...aff), j1 = Math.min(S - 1, Math.min(...aff) + M);
  return { slip: true, segment: j1, bracket: [j0, j1], rangeSamples: range, stepSamples: vals.reduce((x, y) => x + y, 0) / vals.length, deltas };
}

// ---------------------------------------------------------------------------------------------------------------
// Separation (E-29…E-31)

function separateBlocks(Ys, ch, X, M, B, kLo, kHi, L, dShift) {
  const h = L / 2, blocks = [];
  for (let b = 0; b < B; b++) {
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let j = 0; j < M; j++) {
      const s = b * M + j, sg = segmentSign(ch.row, s, M) / M, Y = Ys[s];
      for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; }
    }
    // H_cb = Z_cb · e^(−j2πk·D_shift/L) / X_c
    for (let k = kLo; k <= kHi; k++) {
      const ph = -2 * Math.PI * ((k * dShift) % L) / L, c = Math.cos(ph), sn = Math.sin(ph);
      const zr = re[k] * c - im[k] * sn, zi = re[k] * sn + im[k] * c;
      const xr = X.re[k], xi = X.im[k], m = xr * xr + xi * xi;
      re[k] = (zr * xr + zi * xi) / m; im[k] = (zi * xr - zr * xi) / m;
    }
    blocks.push({ re, im });
  }
  return blocks;
}

/** Noise from spare Hadamard rows (E-38): σ² estimate per bin, |Z_row,b|²/|X_c|² averaged over rows and blocks. */
function spareRowSigma2(Ys, spareRows, X, M, B, kLo, kHi, L) {
  const h = L / 2, acc = new Float64Array(h + 1);
  let n = 0;
  for (const row of spareRows) for (let b = 0; b < B; b++) {
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let j = 0; j < M; j++) {
      const s = b * M + j, sg = segmentSign(row, s, M) / M, Y = Ys[s];
      for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; }
    }
    for (let k = kLo; k <= kHi; k++) acc[k] += (re[k] * re[k] + im[k] * im[k]) / (X.re[k] ** 2 + X.im[k] ** 2);
    n++;
  }
  for (let k = kLo; k <= kHi; k++) acc[k] /= n;
  return acc;
}

// ---------------------------------------------------------------------------------------------------------------
// IR (E-32/E-33), timing (E-34)

/** Taper W(f) (E-32): 1 in 20 Hz–20 kHz, raised cosine over log2 f to 0 at 16 Hz / 21 kHz. */
export function taper(f, band = [16, 21000], valid = [20, 20000]) {
  if (f <= band[0] || f >= band[1]) return 0;
  if (f >= valid[0] && f <= valid[1]) return 1;
  if (f < valid[0]) {
    const u = Math.log2(f / band[0]) / Math.log2(valid[0] / band[0]);
    return 0.5 - 0.5 * Math.cos(Math.PI * u);
  }
  const u = Math.log2(band[1] / f) / Math.log2(band[1] / valid[1]);
  return 0.5 - 0.5 * Math.cos(Math.PI * u);
}

function irFromH(re, im, L, fs, plan, kLo, kHi) {
  const h = L / 2, R = new Float64Array(h + 1), I = new Float64Array(h + 1);
  for (let k = kLo; k <= kHi; k++) {
    const w = taper(k * fs / L, plan.stimulusBandHz, plan.validBandHz);
    R[k] = re[k] * w; I[k] = im[k] * w;
  }
  // H was referred to absolute time; e^(+j2πk·D_shift/L) puts it back into the window rotation: ir[i] ↔ (D_shift+i)/fs.
  return { R, I };
}

function rotateToWindow(R, I, L, dShift, kLo, kHi) {
  const h = L / 2, re = new Float64Array(h + 1), im = new Float64Array(h + 1);
  for (let k = kLo; k <= kHi; k++) {
    const ph = 2 * Math.PI * ((k * dShift) % L) / L, c = Math.cos(ph), s = Math.sin(ph);
    re[k] = R[k] * c - I[k] * s; im[k] = R[k] * s + I[k] * c;
  }
  return { ir: irfft(re, im, L), re, im };
}

/** Hilbert envelope |analytic signal| of a real signal (length power of two). */
export function hilbertEnvelope(x) {
  const n = x.length, re = Float64Array.from(x), im = new Float64Array(n);
  fft(re, im);
  for (let k = 1; k < n / 2; k++) { re[k] *= 2; im[k] *= 2; }
  for (let k = n / 2 + 1; k < n; k++) { re[k] = 0; im[k] = 0; }
  fft(re, im, true);
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) e[i] = Math.hypot(re[i], im[i]);
  return e;
}

/** t_peak, ambiguity, t_onset, polarity (E-34). Indices are into ir (index i ↔ absolute (D_shift + i)/fs). */
export function irTiming(ir, fs, spec = null) {
  const L = ir.length;
  let pk = 0, pv = -1;
  for (let i = 0; i < L; i++) { const v = Math.abs(ir[i]); if (v > pv) { pv = v; pk = i; } }
  const g = (i) => Math.abs(ir[(i + L) % L]);
  let peakIdx, peakVal = pv;
  if (spec) { const r = refinePeak(spec.re, spec.im, spec.kLo, spec.kHi, L, pk); peakIdx = r.t; peakVal = Math.abs(r.value); }
  else peakIdx = pk + parabolicPeak(g(pk - 1), g(pk), g(pk + 1)).offset;
  // ambiguity: another local maximum of |ir| within ±5 ms within 1 dB of the peak
  const w = Math.round(0.005 * fs), lim = pv * Math.pow(10, -1 / 20);
  let ambiguous = false;
  for (let d = -w; d <= w && !ambiguous; d++) {
    if (Math.abs(d) <= 1) continue;
    const i = pk + d, v = g(i);
    if (v >= lim && v >= g(i - 1) && v >= g(i + 1)) ambiguous = true;
  }
  const env = hilbertEnvelope(ir);
  const ePk = env[pk], thr = ePk * 0.1;                               // −20 dB
  let onsetIdx = null;
  for (let d = 1; d < L / 2; d++) {
    const i = (pk - d + L) % L, i1 = (pk - d + 1 + L) % L;
    if (env[i] < thr) {
      const f = (thr - env[i]) / (env[i1] - env[i] || 1);           // linear interpolation between i and i+1
      onsetIdx = pk - d + f;
      break;
    }
  }
  return { peakIdx, peakAbs: peakVal, ambiguous, onsetIdx, polarity: ir[pk] >= 0 ? 1 : -1,
           polarityConfidence: ePk > 0 ? Math.min(1, pv / ePk) : 0 };
}

// ---------------------------------------------------------------------------------------------------------------
// Quality (E-37, E-37a, E-37b)

export const USEFUL_BAND_BY_KIND = { sub: [30, 250], main: [150, 12000] };

/** 1/12-octave bands within [lo, hi]: [{ k0, k1 }] (bins inclusive). */
function twelfthOctaveBands(lo, hi, L, fs) {
  const out = [], step = Math.pow(2, 1 / 12);
  for (let f = lo; f * step <= hi * (1 + 1e-9); f *= step) {
    const k0 = Math.ceil(f * L / fs), k1 = Math.floor(f * step * L / fs - 1e-9);
    if (k1 >= k0) out.push({ k0, k1, fHz: f * Math.sqrt(step) });
  }
  return out;
}

/** Auto useful band (E-37a): 1/3-octave Ŝ within 20 dB of its maximum, clamped to 20 Hz–20 kHz. */
function autoUsefulBand(Shat, L, fs) {
  const centres = [];
  for (let i = -17; i <= 13; i++) centres.push(1000 * Math.pow(2, i / 3));    // ≈ 20 Hz … 20 kHz
  const p = centres.map((fc) => {
    const k0 = Math.max(1, Math.ceil(fc * Math.pow(2, -1 / 6) * L / fs)), k1 = Math.floor(fc * Math.pow(2, 1 / 6) * L / fs);
    let s = 0, n = 0; for (let k = k0; k <= k1; k++) { s += Shat[k]; n++; }
    return n ? s / n : 0;
  });
  const pmax = Math.max(...p), thr = pmax * 0.01;
  let lo = -1, hi = -1;
  p.forEach((v, i) => { if (v >= thr) { if (lo < 0) lo = i; hi = i; } });
  if (lo < 0) return [20, 20000];
  return [Math.max(20, centres[lo]), Math.min(20000, centres[hi])];
}

/**
 * E-37 band SNR, SNR_β = n_β·Ŝ_β/ΣN̄ with the bias correction applied to the band sum, Ŝ_β = max(Σ|H̄|² − ΣN̄, 0)
 * (deviation from ΣŜ_k, AE pending: clipping per bin leaves E[Ŝ_k] ≈ 0.37·N̄ for pure noise, so a silent channel
 * would read n_β·0.37, i.e. 6–15 dB, and never "no signal").
 */
export function bandSnr(H2, Nbar, k0, k1) {
  let h = 0, n = 0; for (let k = k0; k <= k1; k++) { h += H2[k]; n += Nbar[k]; }
  const s = Math.max(h - n, 0), nb = k1 - k0 + 1;
  return n > 0 ? db10(nb * s / n) : (s > 0 ? 300 : -300);
}

export function bandQuality(H2, Nbar, band, L, fs) {
  const bands = twelfthOctaveBands(band[0], band[1], L, fs);
  const snr = bands.map(({ k0, k1 }) => bandSnr(H2, Nbar, k0, k1));
  if (!snr.length) return { q10Db: NaN, q50Db: NaN, coverage: 0, bands: 0 };
  return { q10Db: percentile(snr, 10), q50Db: percentile(snr, 50), coverage: snr.filter((v) => v >= 20).length / snr.length,
           bands: snr.length };
}

export function gradeFor(q10Db, caps) {
  let g = q10Db >= 30 ? 'good' : q10Db >= 20 ? 'ok' : q10Db >= 3 ? 'weak' : 'unusable';
  const order = ['unusable', 'weak', 'ok', 'good'];
  for (const c of caps) if (order.indexOf(g) > order.indexOf(c)) g = c;
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// Main entry

/**
 * analyse(recording, plan, opts) → internal analysis result (see measurement.js for the contract mapping).
 * opts.testHooks: { disableDriftCorrection, disableCyclicPrefix } (tests only, L-P01 / A3).
 * opts.onProgress({ phase, pass }) optional. opts.signal: AbortSignal-like { aborted } checked between passes.
 * Throws AnalysisError for invalid measurements (code from contracts/measurement.js).
 */
export function analyse(recording, plan, opts = {}) {
  const tl = timeline(plan), fs = plan.sampleRate, L = tl.L, M = tl.M, B = plan.blocks, S = tl.S;
  const P = tl.preroll, warnings = [], errors = [], unverified = new Set();   // E-26c (D-047): reasons for 'unverified'
  const kernel = kernelForRate(fs);                                       // engine-spec v1.9 §0.1
  const progress = opts.onProgress ?? (() => {});
  const check = () => { if (opts.signal?.aborted) throw new AnalysisError('aborted', 'analysis cancelled'); };
  const { kLo, kHi } = stimulusBins(L, fs, plan.stimulusBandHz);
  if (recording.length < tl.recFrames) throw new AnalysisError('recording-too-short', `recording has ${recording.length} frames, plan needs ${tl.recFrames}`);

  // E-18 clipping; peak
  let peak = 0;
  for (let i = 0; i < recording.length; i++) { const a = Math.abs(recording[i]); if (a > peak) peak = a; }
  const peakDbfs = db20(peak);
  // audit set (owner: a warning never blocks): a clipped recording is kept and flagged (the watchdog's overload stop stays)
  if (peak >= 0.99) warnings.push('input-clipping');

  // stimulus references (E-05)
  const stim = plan.channels.map((ch) => channelStimulus({ seed: ch.seed, L, fs, bandHz: plan.stimulusBandHz, hpHz: ch.stimulusHpHz ?? null,
    levelDbfsRms: plan.levelDbfsRms + (ch.trimDb ?? 0), version: plan.stimulusVersion }));

  // ---- pass 0
  progress({ phase: 'analysing', pass: 0 });
  const p0 = pass0(recording, P, fs, tl.playFrames + tl.postroll, plan);
  if (p0.dEnvSamples == null) throw new AnalysisError('no-signal', NO_SIGNAL_MESSAGE);
  if (p0.micSnrDb !== null && p0.micSnrDb < LOW_MIC_SNR_DB) warnings.push('low-mic-snr');
  const dShift = Math.round(p0.dEnvSamples - plan.tPreS * fs);
  const starts = windowStarts(plan, tl, P, dShift, opts);
  if (starts[S - 1] + L > recording.length - Math.round(0.05 * fs))     // E-21c v1.4: 50 ms margin
    throw new AnalysisError('latency-exceeds-postroll', `latency > post-roll (E-21c): limit ${(plan.tPostrollS + plan.tSuffixS + plan.tPreS - 0.05).toFixed(2)} s`);
  if (starts[0] < 0) throw new AnalysisError('arrival-before-window', 'analysis window starts before the recording');
  const tCentres = starts.map((st) => st - P + L / 2);                 // window centres in r (E-24)

  // ambient spectrum from the pre-roll: the L samples just before r = 0 (E-39)
  const amb = P >= L ? rfft(recording, L, P - L) : null;

  // ---- pass 1: drift (E-22…E-26) on the original recording
  check(); progress({ phase: 'analysing', pass: 1 });
  let Ys = segmentSpectra(recording, starts, L);
  const validity = plan.channels.map((ch, c) => channelValidity(Ys, ch, stim[c], M, kLo, kHi, L, amb, S, fs));
  let est;
  if (B >= 2) est = estimateDrift(Ys, plan, stim, M, kLo, kHi, L, tCentres, validity, false, 'blocks');
  // B = 1 (quick check): no block pairs, and the all-segment template is biased (it contains the correlated segment
  // itself, separate peaks once the lag moves ≳ 1 sample per segment). Use the IR peak of each segment's deconvolution
  // σ_cs·Y_s/X_c (spike method; the other channels enter as random-phase noise), refined on the band-limited IR.
  // At high drift the in-window lag change (ε·L, 6.5 samples at 100 ppm) flattens the peak, so iterate: estimate →
  // resample → re-estimate (≤ 3 ×, level-valid channels, ρ ignored until the last step); not converged → error.
  else {
    let eps0 = 0, Yi = Ys, converged = false;
    for (let it = 0; it < 4; it++) {
      const r = estimateDrift(Yi, plan, stim, M, kLo, kHi, L, tCentres, validity, false, 'peaks');
      const levelValid = plan.channels.map((_, c) => c).filter((c) => r.perChannel[c].corrValid);   // E-25 v1.28: correlation-valid
      const d = levelValid.length ? median(levelValid.map((c) => r.perChannel[c].eps)) : 0;
      if (it > 0 && Math.abs(d) <= 0.01e-6) { converged = true; est = r; break; }
      if (it === 3) break;
      eps0 += d;
      Yi = segmentSpectra(resampleDrift(recording, eps0, P, kernel), starts, L);
    }
    // audit set: not converged → the last estimate, with the note 'drift-uncertain' (never a refusal)
    if (!converged) { est = estimateDrift(Yi, plan, stim, M, kLo, kHi, L, tCentres, validity, false, 'peaks'); if (!warnings.includes('drift-uncertain')) warnings.push('drift-uncertain'); }
    est.eps = eps0 + (est.valid.length ? est.eps : 0);
    for (const d of est.perChannel) d.eps += eps0;
  }
  // audit set: no drift-valid channel → the best estimate (the median over the channels that gave one, else 0) and the
  // note 'drift-uncertain' (never a refusal; the drift correction then uses that estimate)
  if (!est.valid.length) {
    const all = est.perChannel.map((d) => d.eps).filter(Number.isFinite);
    const m = all.length ? median(all) : 0;
    est.eps = Math.abs(m) <= 1e-3 ? m : 0;                              // a noise-only fit beyond ±1000 ppm is no estimate: 0
    if (!warnings.includes('drift-uncertain')) warnings.push('drift-uncertain');
  }
  // the slip LOCATION as a time range in RECORDING time (sample index / fs, index 0 = recording start): from the start of
  // the earlier bracketing window to the end of the later one (AE / QE: a field, plus the text)
  const intervalOf = (br) => [starts[Math.max(0, br[0])] / fs, (starts[Math.min(S - 1, br[1])] + L) / fs];
  const slipErr = (sl, what) => { const iv = intervalOf(sl.bracket);
    return Object.assign(new AnalysisError('clock-discontinuity', `${what} between t = ${iv[0].toFixed(2)} s and ${iv[1].toFixed(2)} s`), { slipIntervalS: iv }); };
  const slipError = (sl) => slipErr(sl, `clock discontinuity / dropout (${sl.sizeSamples.toFixed(2)} samples)`);
  if (est.slip?.slip) throw slipError(est.slip);
  // hotfix-slip (owner at the rig, 2026-12-26: every clean take came out 'clock slip inconclusive'): an inconclusive slip
  // test is a warning note only; it no longer makes the take unverified (D-047's slip-unverified status is withdrawn).
  // A detected slip still refuses the take (clock-discontinuity, above and below).
  if (est.slip?.unreliable) warnings.push('slip-detection-unreliable');
  if (B === 1) unverified.add('single-block');                         // E-26c: slip freedom not provable with one block
  // E-23 v1.6: with B = 1 a disagreement > 0.5 ppm between channels means ε is not determinable — never report a wrong ε
  if (B === 1 && est.inconsistent && !warnings.includes('drift-uncertain')) warnings.push('drift-uncertain');   // audit set: a note, the estimate is used
  if (est.inconsistent) warnings.push('drift-inconsistent');
  let eps = est.eps, epsRes = 0, y = recording, iterations = 0;
  let slipStat = est.slip ? { k: est.slip.segment, type: est.slip.type, sizeSamples: est.slip.sizeSamples, sigma: est.slip.sigma, pairRange: null } : null;   // diagnostics (AE bias check)

  // ---- pass 2: resample + residual check (E-27, E-28)
  check(); progress({ phase: 'analysing', pass: 2 });
  let driftFinal = est;
  if (!opts.testHooks?.disableDriftCorrection) {
    for (;;) {
      y = resampleDrift(recording, eps, P, kernel);
      Ys = segmentSpectra(y, starts, L);
      if (iterations === 0 && B >= 2) {
        // E-26 (v1.2) on the drift-corrected segment lags, without crosstalk removal (a slip corrupts Z̄_d)
        const sl = estimateDrift(Ys, plan, stim, M, kLo, kHi, L, tCentres, validity, false).slip;
        if (sl?.slip) throw slipError(sl);
        if (sl?.unreliable && !warnings.includes('slip-detection-unreliable')) warnings.push('slip-detection-unreliable');   // a note only (hotfix-slip)
        // BUG-082 sibling (rehearsal 2026-12-24, AE v1.94 drift-band rule): the pair lags are whitened by 1/|X_0|², so the
        // band starts at channel 0's E-03b valid band (≥ hpHz / 1.5) — below it its stop band amplifies the noise
        const ps = pairSlip(Ys, M, { re: stim[0].Xre, im: stim[0].Xim }, driftKLo(plan.channels[0], kLo, L, fs), kHi, L);
        if (ps.unreliable && !warnings.includes('slip-detection-unreliable')) warnings.push('slip-detection-unreliable');   // a note only (hotfix-slip)
        // E-26b v1.33 (iii): with a reliable E-26, the pair verdict must overlap E-26's best-step range, else no verdict
        if (ps.slip && sl && !sl.unreliable && sl.bracket) {
          const e = intervalOf(sl.bracket), q = intervalOf(ps.bracket);
          if (!(q[0] <= e[1] && e[0] <= q[1])) { ps.slip = false; ps.unreliable = true; }
        }
        if (ps.unreliable && !ps.slip && !warnings.includes('slip-detection-unreliable')) warnings.push('slip-detection-unreliable');   // a note only
        if (ps.slip) throw slipErr(ps, `lag step between identical segments: clock slip or mic moved (${ps.stepSamples.toFixed(2)} samples, E-26b)`);
        slipStat = { k: sl?.segment ?? null, type: sl?.type ?? null, sizeSamples: sl?.sizeSamples ?? null, sigma: sl?.sigma ?? null, pairRange: ps.rangeSamples ?? null };
      }
      const r = estimateDrift(Ys, plan, stim, M, kLo, kHi, L, tCentres, validity, true);
      epsRes = r.valid.length ? r.eps : 0;
      driftFinal = r;
      // E-28 re-resamples above 0.02 ppm; we already do so above 0.001 ppm (tighter: block lags at 20 kHz, AE pending)
      if (Math.abs(epsRes) <= 0.001e-6 || iterations >= 2) break;
      eps += epsRes; iterations++;
      check();
    }
  }
  if (Math.abs(epsRes) > 0.02e-6) warnings.push('drift-residual-high');

  // ---- separation, statistics, IR, timing, quality
  check(); progress({ phase: 'analysing', pass: 3 });
  const usedRows = new Set(plan.channels.map((c) => c.row));
  const spareRows = [];
  for (let r = 1; r < M; r++) if (!usedRows.has(r)) spareRows.push(r);

  const channels = plan.channels.map((ch, c) => {
    const X = { re: stim[c].Xre, im: stim[c].Xim };
    const blocks = separateBlocks(Ys, ch, X, M, B, kLo, kHi, L, dShift);
    const h = L / 2, hRe = new Float64Array(h + 1), hIm = new Float64Array(h + 1);
    for (const b of blocks) for (let k = kLo; k <= kHi; k++) { hRe[k] += b.re[k] / B; hIm[k] += b.im[k] / B; }
    // σ² (E-35)
    let sigma2 = new Float64Array(h + 1), noiseSource = 'blocks';
    if (B >= 2) {
      for (const b of blocks) for (let k = kLo; k <= kHi; k++) sigma2[k] += ((b.re[k] - hRe[k]) ** 2 + (b.im[k] - hIm[k]) ** 2) / (B - 1);
    } else if (spareRows.length) { sigma2 = spareRowSigma2(Ys, spareRows, X, M, B, kLo, kHi, L); noiseSource = 'spare-row'; }
    else noiseSource = 'ambient';
    // ambient N_amb (E-39) in N̄ units
    const ambientNoise = new Float64Array(h + 1);
    if (amb) for (let k = kLo; k <= kHi; k++)
      ambientNoise[k] = (amb.re[k] ** 2 + amb.im[k] ** 2) / (M * B * (X.re[k] ** 2 + X.im[k] ** 2));
    if (noiseSource === 'ambient') for (let k = kLo; k <= kHi; k++) sigma2[k] = ambientNoise[k] * B;
    // quality
    const Nbar = new Float64Array(h + 1), Shat = new Float64Array(h + 1), H2 = new Float64Array(h + 1);
    for (let k = kLo; k <= kHi; k++) { Nbar[k] = sigma2[k] / B; H2[k] = hRe[k] ** 2 + hIm[k] ** 2; Shat[k] = Math.max(H2[k] - Nbar[k], 0); }
    let usefulBandHz = USEFUL_BAND_BY_KIND[ch.kind] ?? autoUsefulBand(Shat, L, fs);
    if (ch.stimulusHpHz) usefulBandHz = [Math.max(usefulBandHz[0], ch.stimulusHpHz / 1.5), usefulBandHz[1]];   // E-03b valid band
    const q = bandQuality(H2, Nbar, usefulBandHz, L, fs);
    // lag per block (E-31, display + grade cap only; E-37a v1.129, AE): H_cb against H̄ over the useful band U_c, weighted
    // W_k = Ŝ_k/(Ŝ_k + N̄_k) so noise-only bins can't steer the peak; a block counts only with a correlation peak ≥ 15 dB
    // over its RMS (NaN = too little signal to time this block). The drift paths keep their own lags and gates.
    const lagPerBlock = blockLags(blocks, hRe, hIm, Shat, Nbar, usefulBandHz, kLo, kHi, L, fs);
    // IR (E-32): uncalibrated, window rotation, ir[i] ↔ (D_shift + i)/fs
    const { R, I } = irFromH(hRe, hIm, L, fs, plan, kLo, kHi);
    const rot = rotateToWindow(R, I, L, dShift, kLo, kHi), ir = rot.ir;
    const tm = irTiming(ir, fs, { re: rot.re, im: rot.im, kLo, kHi });
    // E-37b spike metric via Parseval: mean_i var_b(ir_b[i]) = (1/L²)·Σ_full σ²·W²
    let vs = 0;
    for (let k = kLo; k <= kHi; k++) { const w = taper(k * fs / L, plan.stimulusBandHz, plan.validBandHz); vs += 2 * sigma2[k] * w * w; }
    const meanVar = vs / (L * L);
    const irPeakToNoiseDb = meanVar > 0 ? db20(tm.peakAbs / Math.sqrt(meanVar / B)) : 300;
    const spread = lagSpreadOf(lagPerBlock);
    const caps = [];
    if (spread !== null && spread > (ch.kind === 'sub' ? 2 : 0.5)) caps.push('ok');
    if (Math.abs(eps) > 100e-6 || Math.abs(epsRes) > 0.1e-6) caps.push('ok');
    if (peakDbfs >= -1) caps.push('weak');
    const dr = est.perChannel[c];
    return {
      out: ch.out, role: ch.role, kind: ch.kind, row: ch.row,
      ir: Float32Array.from(ir), irF64: ir, hRe, hIm, sigma2, ambientNoise, noiseSource,
      peakIdx: tm.peakIdx, onsetIdx: tm.onsetIdx, ambiguous: tm.ambiguous, peakAbs: tm.peakAbs,
      polarity: tm.polarity, polarityConfidence: tm.polarityConfidence,
      lagPerBlockSamples: lagPerBlock, lagSpreadSamples: spread,
      driftPpm: dr.eps * 1e6, rhoSamples: dr.rho, driftValid: est.valid.includes(c),
      quality: { usefulBandHz, q10Db: q.q10Db, q50Db: q.q50Db, coverage: q.coverage, irPeakToNoiseDb,
                 grade: gradeFor(q.q10Db, caps) },
    };
  });

  // E-19 v1.27: the matched-filter arrival per channel ('no-signal' = no valid peak: unrouted / silent channel)
  channels.forEach((ch, c) => { const a = p0.perChannel[c]; ch.quality.arrival = a?.valid ? 'found' : 'no-signal'; ch.quality.arrivalPeakToRmsDb = a ? a.peakToRmsDb : null; });
  for (const ch of channels) {
    const w = { ambient: 'noise-from-ambient', 'spare-row': 'noise-from-spare-row' }[ch.noiseSource];
    if (w && !warnings.includes(w)) warnings.push(w);
    if (ch.kind === 'main' && ch.lagSpreadSamples !== null && ch.lagSpreadSamples > 0.5 && !warnings.includes('block-lag-step')) warnings.push('block-lag-step');
  }

  // ---- E-21 window checks — only on channels that carry signal (BUG-012, S6/A6): a silent channel (below ambient + 20 dB,
  // E-25, or graded 'unusable' = no signal) is analysed and reported normally, but its "arrival" is noise and must not
  // trigger arrival warnings or the spread error.
  const tPreSamples = plan.tPreS * fs;
  const withSignal = channels.filter((ch) => ch.driftValid && ch.quality.grade !== 'unusable' && ch.quality.arrival !== 'no-signal');
  for (const ch of withSignal) {
    if (ch.onsetIdx == null || ch.onsetIdx < tPreSamples / 2 || ch.onsetIdx > tPreSamples + 0.5 * fs) {
      if (!warnings.includes('arrival-outside-window')) warnings.push('arrival-outside-window');
    }
    if (ch.ambiguous && !warnings.includes('arrival-ambiguous')) warnings.push('arrival-ambiguous');
    // (b) tail energy in the last 50 ms ≤ −50 dB re peak, or within +3 dB of the block-noise floor
    const n50 = Math.round(0.05 * fs);
    let e = 0; for (let i = L - n50; i < L; i++) e += ch.irF64[i] ** 2;
    e /= n50;
    let vs = 0;
    for (let k = kLo; k <= kHi; k++) vs += 2 * ch.sigma2[k] / B;
    const noiseFloor = vs / (L * L);
    if (e > Math.max(ch.peakAbs ** 2 * 1e-5, 2 * noiseFloor) && !warnings.includes('decay-longer-than-window')) warnings.push('decay-longer-than-window');
  }
  const onsets = withSignal.map((c) => c.onsetIdx).filter((v) => v != null);
  if (onsets.length > 1 && Math.max(...onsets) - Math.min(...onsets) > 0.5 * fs && !warnings.includes('arrival-spread'))
    warnings.push('arrival-spread');                                   // audit set: a note on the take, never a refusal
  for (const ch of channels) if (!withSignal.includes(ch) && !warnings.includes('channel-low-level')) warnings.push('channel-low-level');

  progress({ phase: 'analysing', pass: 'done' });
  return {
    engineVersion: ENGINE_VERSION, warnings, errors,
    dEnvSamples: p0.dEnvSamples, dShiftSamples: dShift, ambientDbfs: p0.ambientDbfs, peakDbfs, micSnrDb: p0.micSnrDb,
    verification: unverified.size ? 'unverified' : 'verified', verificationReasons: [...unverified], slipStat,
    driftPpm: eps * 1e6, residualDriftPpm: epsRes * 1e6, driftIterations: iterations,
    driftPerChannel: plan.channels.map((ch, c) => ({ out: ch.out, ppm: est.perChannel[c].eps * 1e6, rhoSamples: est.perChannel[c].rho,
                                                     valid: est.valid.includes(c) })),
    stimulus: stim.map((s, c) => ({ out: plan.channels[c].out, seed: s.seed, seedRequested: s.seedRequested, rotation: s.rotation,
                                    levelDbfsRms: periodRmsDbfs(s.period), levelRequestedDbfsRms: s.levelDbfsRms, crestDb: s.crestDb })),
    spareRows, kLo, kHi, L, fs, channels,
  };
}

/** RMS in dBFS of one written Float32 period (E-01 convention) — the level actually played. */
export function periodRmsDbfs(period) {
  let s = 0; for (let i = 0; i < period.length; i++) s += period[i] * period[i];
  return db10(s / period.length);
}

export const BLOCK_LAG_MIN_PEAK_DB = 15;   // E-37a v1.129 (AE): the presence threshold of E-19 / E-70e
/** E-37a v1.129: max − min over the timeable blocks; null with fewer than 2 (then no 'block-lag-step' and no grade cap) */
export function lagSpreadOf(lags) {
  const v = [...lags].filter(Number.isFinite);
  return v.length >= 2 ? Math.max(...v) - Math.min(...v) : null;
}

/**
 * E-37a v1.129 (AE): the per-block lag for the display and the grade cap — the cross-correlation of each block H_cb with
 * H̄ over the useful band, weighted W_k = Ŝ_k/(Ŝ_k + N̄_k); NaN where its peak is < BLOCK_LAG_MIN_PEAK_DB over the
 * correlation RMS (or the band holds no signal).
 */
export function blockLags(blocks, hRe, hIm, Shat, Nbar, band, kLo, kHi, L, fs) {
  const out = new Float32Array(blocks.length).fill(NaN);
  const k0 = Math.max(kLo, Math.ceil(band[0] * L / fs)), k1 = Math.min(kHi, Math.floor(band[1] * L / fs));
  if (!(k1 > k0)) return out;
  const h = L / 2, W = new Float64Array(h + 1);
  let any = false;
  for (let k = k0; k <= k1; k++) { const d = Shat[k] + Nbar[k]; W[k] = d > 0 ? Shat[k] / d : 0; if (W[k] > 0) any = true; }
  if (!any) return out;
  blocks.forEach((b, i) => {
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let k = k0; k <= k1; k++) {                                    // W · H_cb · conj(H̄)
      re[k] = W[k] * (b.re[k] * hRe[k] + b.im[k] * hIm[k]);
      im[k] = W[k] * (b.im[k] * hRe[k] - b.re[k] * hIm[k]);
    }
    const r = irfft(re, im, L);
    let pk = 0, pv = -1, ss = 0;
    for (let j = 0; j < L; j++) { const v = Math.abs(r[j]); ss += v * v; if (v > pv) { pv = v; pk = j; } }
    const peakDb = ss > 0 ? db20(pv / Math.sqrt(ss / L)) : -Infinity;
    if (!(peakDb >= BLOCK_LAG_MIN_PEAK_DB)) return;
    let lag = refinePeak(re, im, k0, k1, L, pk).t;
    if (lag > L / 2) lag -= L;
    out[i] = lag;
  });
  return out;
}

/**
 * E-25 validity: in-band separated level ≥ ambient + 20 dB (over the bins where the channel carries energy:
 * 1/3-octave smoothed power within 20 dB of its max). Uses the Hadamard average over all S segments (no drift
 * correction yet; enough for a level check). Without a usable pre-roll (P < L) every channel counts as valid.
 */
function channelValidity(Ys, ch, st, M, kLo, kHi, L, amb, S, fs) {
  const h = L / 2, re = new Float64Array(h + 1), im = new Float64Array(h + 1);
  for (let s = 0; s < S; s++) {
    const sg = segmentSign(ch.row, s, M) / S, Y = Ys[s];
    for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; }
  }
  if (!amb) return { valid: true, ratioDb: Infinity };
  // power per bin (output units) of the separated signal and of ambient noise after averaging S segments
  const pSig = new Float64Array(h + 1), pAmb = new Float64Array(h + 1);
  for (let k = kLo; k <= kHi; k++) { pSig[k] = re[k] ** 2 + im[k] ** 2; pAmb[k] = (amb.re[k] ** 2 + amb.im[k] ** 2) / S; }
  // energy band: bins of 1/3-octave groups within 20 dB of the strongest group
  const groups = [];
  for (let f = 20; f < 20000; f *= Math.pow(2, 1 / 3)) {
    const k0 = Math.max(kLo, Math.ceil(f * L / fs)), k1 = Math.min(kHi, Math.floor(f * Math.pow(2, 1 / 3) * L / fs));
    if (k1 < k0) continue;
    let s = 0, a = 0; for (let k = k0; k <= k1; k++) { s += pSig[k]; a += pAmb[k]; }
    groups.push({ s: s / (k1 - k0 + 1), a: a / (k1 - k0 + 1) });
  }
  const smax = Math.max(...groups.map((g) => g.s));
  let S1 = 0, A1 = 0;
  for (const g of groups) if (g.s >= smax * 0.01) { S1 += g.s; A1 += g.a; }
  const ratioDb = A1 > 0 ? db10(S1 / A1) : Infinity;
  return { valid: ratioDb >= 20, ratioDb };
}

/**
 * Crosstalk cancellation for the residual-drift estimate (refinement of E-28, AE consultation pending): per channel c,
 * segment spectra with the other channels' separated averages removed, Y_s − Σ_{d≠c} σ_ds·Z̄_d, Z̄_d = (1/S)Σ_s σ_ds·Y_s.
 * In pass 1 the other channels act as noise in the segment cross-correlation and bias the lag slope (~0.003 ppm with
 * 3 noise-free channels); after resampling the drift is small, so Z̄_d is accurate and this removes that bias.
 */
function cancelCrosstalk(Ys, plan, M, kLo, kHi, L) {
  const S = Ys.length, h = L / 2;
  const zbar = plan.channels.map((ch) => {
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let s = 0; s < S; s++) { const sg = segmentSign(ch.row, s, M) / S, Y = Ys[s];
      for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; } }
    return { re, im };
  });
  return plan.channels.map((ch, c) => Ys.map((Y, s) => {
    const re = Float64Array.from(Y.re), im = Float64Array.from(Y.im);
    plan.channels.forEach((dch, d) => {
      if (d === c) return;
      const sg = segmentSign(dch.row, s, M), z = zbar[d];
      for (let k = kLo; k <= kHi; k++) { re[k] -= sg * z.re[k]; im[k] -= sg * z.im[k]; }
    });
    return { re, im };
  }));
}

/**
 * Block-level drift per channel (pass 1 for B ≥ 2; deviation from E-22/E-23, AE consultation pending): separated
 * Z_cb = (1/M)·Σ σ_cs·Y_s is crosstalk-free; drift smears it within a block, but identically in every block, so the
 * lag between blocks (cross-correlation of Z_cb with Z_c,b*, b* = floor(B/2), weighted by 1/|X_c|²) is unbiased.
 * Fit over block centres. ρ is the block-lag residual RMS (0 for B = 2).
 */
function blockDrift(Ys, ch, X, M, B, kLo, kHi, L, tCentres) {
  const h = L / 2, Z = [];
  for (let b = 0; b < B; b++) {
    const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let j = 0; j < M; j++) { const s = b * M + j, sg = segmentSign(ch.row, s, M) / M, Y = Ys[s];
      for (let k = kLo; k <= kHi; k++) { re[k] += sg * Y.re[k]; im[k] += sg * Y.im[k]; } }
    Z.push({ re, im });
  }
  const bRef = Math.floor(B / 2), lags = new Float64Array(B), t = new Float64Array(B);
  const peakDbs = [];
  for (let b = 0; b < B; b++) {
    if (b === bRef) lags[b] = 0; else { lags[b] = xcorrLag(Z[b].re, Z[b].im, Z[bRef].re, Z[bRef].im, X, kLo, kHi, L); peakDbs.push(lastXcorrPeakDb); }
    let m = 0; for (let j = 0; j < M; j++) m += tCentres[b * M + j] / M;
    t[b] = m;
  }
  for (let b = 1; b < B; b++) { while (lags[b] - lags[b - 1] > L / 2) lags[b] -= L; while (lags[b] - lags[b - 1] < -L / 2) lags[b] += L; }
  const fit = lineFit(t, lags);
  return { lags, eps: fit.b, a: fit.a, rho: fit.rms, residuals: fit.residuals, blockLevel: true, peakFraction: peakFraction(peakDbs) };
}

/** Segment lags from the band-limited IR peak of σ_cs·Y_s/X_c (B = 1 pass 1). */
function peakDrift(Ys, ch, X, M, kLo, kHi, L, tCentres) {
  const S = Ys.length, h = L / 2, lags = new Float64Array(S), peakDbs = [];
  for (let s = 0; s < S; s++) {
    const sg = segmentSign(ch.row, s, M), Y = Ys[s], re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let k = kLo; k <= kHi; k++) {
      const xr = X.re[k], xi = X.im[k], m = xr * xr + xi * xi;
      re[k] = sg * (Y.re[k] * xr + Y.im[k] * xi) / m; im[k] = sg * (Y.im[k] * xr - Y.re[k] * xi) / m;
    }
    const r = irfft(re, im, L);
    let pk = 0, pv = -1, ss = 0; for (let i = 0; i < L; i++) { const v = Math.abs(r[i]); ss += v * v; if (v > pv) { pv = v; pk = i; } }
    peakDbs.push(ss > 0 ? db20(pv / Math.sqrt(ss / L)) : -Infinity);
    lags[s] = refinePeak(re, im, kLo, kHi, L, pk).t;
  }
  for (let s = 1; s < S; s++) { while (lags[s] - lags[s - 1] > L / 2) lags[s] -= L; while (lags[s] - lags[s - 1] < -L / 2) lags[s] += L; }
  const fit = lineFit(tCentres, lags);
  return { lags, eps: fit.b, a: fit.a, rho: fit.rms, residuals: fit.residuals, peakFraction: peakFraction(peakDbs) };
}

/**
 * Lowest drift bin for channel ch (BUG, rehearsal 2026-12-24): with a protection high-pass the stimulus X_c is ~ −50 dB
 * or less in the stop band (LR4, 100 Hz → −56 dB at 20 Hz), and the 1/|X_c|² weighting of the drift correlation turns the
 * ambient noise there into the dominant term: the correlation peak drops below 15 dB and no channel is drift-valid.
 * Restrict the drift band to the E-03b valid band (≥ hpHz / 1.5, LR4 ≈ −16 dB there), like the quality band.
 */
function driftKLo(ch, kLo, L, fs) {
  return ch.stimulusHpHz ? Math.max(kLo, Math.ceil(ch.stimulusHpHz / 1.5 * L / fs)) : kLo;
}

function estimateDrift(Ys, plan, stim, M, kLo0, kHi, L, tCentres, validity, cancel = false, mode = 'segments') {
  const B = plan.blocks;
  const perCh = mode === 'segments' && cancel && plan.channels.length > 1 ? cancelCrosstalk(Ys, plan, M, kLo0, kHi, L) : null;
  const perChannel = plan.channels.map((ch, c) => {
    const X = { re: stim[c].Xre, im: stim[c].Xim };
    const kLo = driftKLo(ch, kLo0, L, plan.sampleRate);
    if (mode === 'blocks') return blockDrift(Ys, ch, X, M, B, kLo, kHi, L, tCentres);
    if (mode === 'peaks') return peakDrift(Ys, ch, X, M, kLo, kHi, L, tCentres);
    return channelDrift(perCh ? perCh[c] : Ys, ch, X, M, kLo, kHi, L, tCentres);
  });
  const valid = [];
  // E-25 v1.28 (AE): correlation-based — ≥ 80 % of the lag estimates with a peak ≥ 15 dB over the correlation RMS, and ρ ≤ 0.5
  perChannel.forEach((d, c) => { d.corrValid = (d.peakFraction ?? 0) >= DRIFT_VALID_FRACTION; if (d.corrValid && d.rho <= 0.5) valid.push(c); });
  let eps = NaN;
  if (valid.length === 2) {
    const w = valid.map((c) => 1 / Math.max(perChannel[c].rho, 1e-9) ** 2);
    eps = (w[0] * perChannel[valid[0]].eps + w[1] * perChannel[valid[1]].eps) / (w[0] + w[1]);
  } else if (valid.length) eps = median(valid.map((c) => perChannel[c].eps));
  const inconsistent = valid.some((c) => Math.abs(perChannel[c].eps - eps) > 0.5e-6);
  // E-26 on segment lags (channels valid by level; a slip can push ρ above 0.5, so ρ is not used here)
  let slip = null;
  if ((mode === 'segments' || mode === 'peaks') && !cancel) {
    const cand = plan.channels.map((_, c) => c).filter((c) => perChannel[c].corrValid);
    slip = slipTest(cand.map((c) => perChannel[c].lags), tCentres);
  }
  return { perChannel, valid, eps, inconsistent, slip };
}

export { LN10_20 };

/** Internals shared with the interim pass (interim.js, D-040). Not part of the public API. */
export const _internal = Object.freeze({ windowStarts, segmentSpectra, separateBlocks, blockDrift, peakDrift, autoUsefulBand });

// US-007 live transfer function, stimulus mode (engine-spec §12 E-50…E-54a, architecture §14). Pure; Node-testable.
//
// The reference X is RECOMPUTED from the stimulus parameters (seed, level, HP, L, rate — the generator is a format, A-6)
// plus the first chunk's { startFrame, phaseOffset }: mic frame t (adapter audio clock) faces stimulus sample
// o = (phaseOffset + t − startFrame) mod L, and in steady state ANY window of L samples is one full period (E-50):
//   H_n = Y_n / (X · e^(j2πk·o/L)).
// Drift (E-51): lag of each frame against the running average (integer cross-correlation peak + weighted phase-slope
// fraction), ε from a linear fit over the last 30 s, correction by a phase ramp; a lag step > 0.5 samples off the fit on
// two consecutive frames → reset the averaging + warning 'clock-slip'.
// Averaging (E-52): exponential, τ = 1/2/4/8/16 periods or ∞ (default 4 periods ≈ 5.5 s at 48 kHz); normalised weights;
// N_eff = (Σw)²/Σw² over frames × hop/L (independent periods); γ² = max(0, (N_eff·γ²_raw − 1)/(N_eff − 1)), "collecting"
// while N_eff < 2. Display smoothing: numerator and denominator separately (E-36), live default 1/24 oct < 300 Hz →
// 1/12 → 1/6 above 2 kHz (E-54a), or a fixed 1/3…1/48. Delay (E-53): t_peak of the IR of H̄ (+ the current drift lag);
// the phase is shown with the bulk delay removed (frozen value if given). Valid frames (E-54a): t ≥ startFrame + fade +
// latency + L + 0.2 s, then t ≥ startFrame + fade + D + L (retroactive reset if D turns out larger); windows must end before
// the output's fade-out/stop and must not contain an input gap ('seam-gap' if a seam lies in the gap, else 'capture-gap').

import { rfft, irfft } from '../dsp/fft.js';
import { channelStimulus, stimulusBins } from '../stimulus.js';
import { lineFit } from '../dsp/stats.js';
import { refinePeak } from '../dsp/peak.js';
import { interpAt, kernelForRate, HALF_WIDTH } from '../dsp/resample.js';
import { logGrid, binWindow } from '../dsp/smoothing.js';

export const TF_HOP_S = 0.1;
export const TF_AVERAGING = Object.freeze([1, 2, 4, 8, 16, 'inf']);   // periods (E-52)
export const TF_DEFAULT_AVERAGING = 4;
export const TF_SLIP_SAMPLES = 0.5;
export const TF_DRIFT_FIT_S = 30;
export const TF_LAG_MAX_HZ = 2000;
export const TF_LAG_MIN_RHO = 0.5;
export const TF_START_MARGIN_S = 0.2;
export const TF_COHERENCE_LABEL = 'coherence (1-period frames, 1.4 s)';
export const TF_ETC_WINDOWS = Object.freeze({ measure: [-0.05, 0.3], verify: [-0.6, 0.5] });   // s around t_peak (E-54a)
const FADE_S = 0.05;
const INTERP_HW = 2 * HALF_WIDTH;                                        // margin for the 44.1 kHz kernel too
const WARMUP_FRAMES = 10;

/** Live default smoothing width (octaves) at f (E-54a). */
export const liveSmoothingOct = (f) => (f < 300 ? 1 / 24 : f < 2000 ? 1 / 12 : 1 / 6);

/**
 * opts: { fs, stimulus: { seed, levelDbfsRms, stimulusHpHz, L, startFrame, phaseOffset, latencyFrames, endFrame?, seams? },
 *         averaging (periods | 'inf'), smoothing ('live' | octave fraction 1/3…1/48), etc ('measure'|'verify'),
 *         delayMs (number = frozen bulk delay for the phase display, null = tracked) }
 */
export class LiveTf {
  constructor({ fs, stimulus, averaging = TF_DEFAULT_AVERAGING, smoothing = 'live', etc = 'measure', delayMs = null }) {
    if (!stimulus || !Number.isInteger(stimulus.startFrame)) throw Object.assign(new Error('tf: stimulus reference { seed, levelDbfsRms, L, startFrame, … } required'), { code: 'tf-reference' });
    if (!TF_AVERAGING.includes(averaging)) throw Object.assign(new Error(`tf: averaging must be one of ${TF_AVERAGING.join('/')}`), { code: 'tf-options' });
    if (!(smoothing === 'live' || (typeof smoothing === 'number' && smoothing >= 1 / 48 - 1e-12 && smoothing <= 1 / 3 + 1e-12)))
      throw Object.assign(new Error('tf: smoothing must be "live" or 1/3…1/48 octave'), { code: 'tf-options' });
    if (!TF_ETC_WINDOWS[etc]) throw Object.assign(new Error("tf: etc must be 'measure' or 'verify'"), { code: 'tf-options' });
    this.fs = fs;
    const L = this.L = stimulus.L ?? 65536;
    const hp = stimulus.stimulusHpHz ?? null;
    const st = channelStimulus({ seed: stimulus.seed, L, fs, bandHz: [16, 21000], levelDbfsRms: stimulus.levelDbfsRms, version: hp !== null ? 2 : 1, hpHz: hp });
    this.Xre = st.Xre; this.Xim = st.Xim;
    const { kLo, kHi } = stimulusBins(L, fs, [16, 21000]);
    this.validFromHz = hp !== null ? hp / 1.5 : 16;
    this.kLo = Math.max(kLo, Math.ceil(this.validFromHz * L / fs)); this.kHi = kHi;
    // lag band (E-51): ≤ 2 kHz, where an uncorrected drift stretch inside the window (ε·k bins) stays < 0.25 bin up to ~90 ppm
    this.kLag = Math.max(this.kLo + 64, Math.floor(TF_LAG_MAX_HZ * L / fs));
    // |X|² weights for the lag estimate; reciprocal of X for the deconvolution
    const K = L / 2 + 1;
    this.Xinv = { re: new Float64Array(K), im: new Float64Array(K) }; this.wX = new Float64Array(K);
    for (let k = this.kLo; k <= this.kHi; k++) {
      const p = st.Xre[k] ** 2 + st.Xim[k] ** 2;
      if (p > 0) { this.Xinv.re[k] = st.Xre[k] / p; this.Xinv.im[k] = -st.Xim[k] / p; this.wX[k] = p; }
    }
    this.ref = { startFrame: stimulus.startFrame, phaseOffset: stimulus.phaseOffset ?? 0, latencyFrames: Math.max(0, Math.round(stimulus.latencyFrames ?? 0)) };
    this.endFrame = stimulus.endFrame ?? Infinity; this.seams = [...(stimulus.seams ?? [])];
    this.hop = Math.round(TF_HOP_S * fs);
    this.averaging = averaging; this.alpha = averaging === 'inf' ? 0 : 1 - Math.exp(-this.hop / (averaging * L));
    this.smoothing = smoothing; this.etcWin = TF_ETC_WINDOWS[etc]; this.frozenDelayMs = delayMs;
    this.fGrid = logGrid(20, 20000, 48).filter((f) => f < fs / 2);
    // input ring (mic, adapter frames)
    this.R = L + 4 * 4096 + this.hop; this.ring = new Float32Array(this.R); this.newest = null;   // newest = frame after the last sample
    this.gapEnd = -Infinity; this.warnings = new Set(); this.frames = 0; this.discarded = 0;
    this.F = Math.round(FADE_S * fs);
    this.minStart = this.ref.startFrame + this.F + this.ref.latencyFrames + L + Math.round(TF_START_MARGIN_S * fs);
    this.nextT = this.minStart;
    this.model = { a: 0, b: 0 }; this.kernel = kernelForRate(fs);
    this.resetAverage();
  }

  resetAverage() {
    const K = this.L / 2 + 1;
    this.Hre = new Float64Array(K); this.Him = new Float64Array(K); this.P = new Float64Array(K);
    this.n = 0; this.S2 = 0; this.lags = []; this.slipCandidate = 0; this.warm = false;
  }

  /** User "Reset averaging" (AE E-51 v1.24): H̄, P, S2, N_eff restart; the drift model, its lags and the warm-up state stay. */
  resetAveraging() {
    const { lags, warm, model } = this;
    this.resetAverage();
    this.lags = lags; this.warm = warm; this.model = model;
  }

  /** Update the reference after Extend/STOP (CC-1): endFrame = end of the last chunk or the stop frame; seams = chunk joins. */
  update({ endFrame, seams, delayMs, smoothing, etc } = {}) {
    if (endFrame !== undefined) this.endFrame = endFrame ?? Infinity;
    if (seams) this.seams = [...seams];
    if (delayMs !== undefined) this.frozenDelayMs = delayMs;
    if (smoothing !== undefined) this.smoothing = smoothing;
    if (etc !== undefined && TF_ETC_WINDOWS[etc]) this.etcWin = TF_ETC_WINDOWS[etc];
  }

  /** A gap in the mic stream [from, to): windows containing it are discarded; the averaging continues after it (E-54). */
  gap(from, to) {
    this.gapEnd = Math.max(this.gapEnd, to);
    this.warnings.add(this.seams.some((s) => s >= from - this.L && s <= to + this.L) ? 'seam-gap' : 'capture-gap');
  }

  /** Mic position (adapter frames) of stimulus sample τ under the drift model m = τ + a + b·τ (E-51). */
  pos(tau) { return tau + this.model.a + this.model.b * tau; }

  /** Feed one chunk of mic samples starting at adapter frame `frame`. Computes every due frame (hop 0.1 s). */
  push(frame, data) {
    if (this.newest !== null && frame !== this.newest) {
      if (frame < this.newest) return;                                  // old/overlapping chunk
      this.gap(this.newest, frame);
    }
    const R = this.R;
    for (let i = 0; i < data.length; i++) this.ring[(frame + i) % R] = data[i];
    this.newest = frame + data.length;
    // frames are scheduled in STIMULUS time τ (hop 0.1 s); the mic window is read at the drift-model positions
    while (Math.ceil(this.pos(this.nextT + this.L)) + INTERP_HW + 1 <= this.newest) {
      const t = this.nextT;
      this.nextT += this.hop;
      const p0 = Math.floor(this.pos(t)) - INTERP_HW;
      if (p0 < this.newest - R + 1) { this.discarded++; continue; }     // fell out of the ring (worker behind)
      if (p0 < this.gapEnd) { this.discarded++; continue; }
      if (t + this.L > this.endFrame - this.F) continue;              // output fading out / stopped: no steady state
      this.frame(t);
    }
  }

  /** The L-sample mic window for stimulus samples [τ0, τ0 + L), resampled by the drift model (E-51, as E-27). */
  window(t) {
    const L = this.L, R = this.R, y = new Float64Array(L), { a, b } = this.model;
    if (a === 0 && b === 0) { for (let i = 0; i < L; i++) y[i] = this.ring[(t + i) % R]; return y; }
    const p0 = Math.floor(this.pos(t)) - INTERP_HW, p1 = Math.ceil(this.pos(t + L)) + INTERP_HW, lin = new Float64Array(p1 - p0 + 1);
    for (let i = 0; i < lin.length; i++) lin[i] = this.ring[(((p0 + i) % R) + R) % R];
    for (let i = 0; i < L; i++) y[i] = interpAt(lin, this.pos(t + i) - p0, this.kernel);
    return y;
  }

  frame(t) {
    const L = this.L;
    const Y = rfft(this.window(t), L);
    const o = (((this.ref.phaseOffset + t - this.ref.startFrame) % L) + L) % L;
    const Hr = new Float64Array(L / 2 + 1), Hi = new Float64Array(L / 2 + 1);
    for (let k = this.kLo; k <= this.kHi; k++) {
      // H = Y / (X e^{j2πko/L}) = Y · Xinv · e^{−j2πko/L}
      const ph = -2 * Math.PI * ((k * o) % L) / L, c = Math.cos(ph), sn = Math.sin(ph);
      const ar = Y.re[k] * this.Xinv.re[k] - Y.im[k] * this.Xinv.im[k], ai = Y.re[k] * this.Xinv.im[k] + Y.im[k] * this.Xinv.re[k];
      Hr[k] = ar * c - ai * sn; Hi[k] = ar * sn + ai * c;
    }
    this.frames++;
    // E-54a: once D is known, the window must start ≥ startFrame + fade + D + L; a later, larger D → retroactive reset
    if (this.n > 0 && (this.n < 20 || this.n % 50 === 0)) {
      const D = this.peakSamples();
      const need = this.ref.startFrame + this.F + Math.ceil(D) + L;
      if (need > this.minStart) {
        this.minStart = need;
        if (this.firstT < need) { this.resetAverage(); this.discarded++; if (t < need) { this.nextT = Math.max(this.nextT, need); return; } }
      }
    }
    if (this.n === 0) { this.firstT = t; this.accumulate(Hr, Hi, 0); return; }
    // E-51: residual lag of this (model-resampled) frame against H̄; absolute shift s = a + b·τ + r; fit over 30 s
    // shifts are recorded at the window CENTRE: a window read without the stretch correction measures the centre shift
    const tc = t + L / 2, before = this.model.a + this.model.b * tc, r = this.residualLag(Hr, Hi, 0);
    if (!(this.lastRho >= TF_LAG_MIN_RHO)) { this.accumulate(Hr, Hi, 0); return; }   // too noisy for a lag: model as is
    // slip test against the fit of the lags OLDER than one window (L): overlapping windows turn a step into a ramp over
    // ~L samples, which the running fit would otherwise absorb before it ever exceeds 0.5 samples
    const old = this.lags.filter((q) => q[0] <= tc - L);
    let ref = this.model;
    if (old.length >= 10) { const f = lineFit(old.map((q) => q[0] - old[0][0]), old.map((q) => q[1])); ref = { a: f.a - f.b * old[0][0], b: f.b }; }
    const dev = before + r - (ref.a + ref.b * tc);
    if (this.lags.length >= 10 && Math.abs(dev) > TF_SLIP_SAMPLES + 1e-9) {
      if (++this.slipCandidate >= 2) {                                  // two consecutive frames off the fit → slip
        this.warnings.add('clock-slip');
        this.model = { a: before + r - ref.b * tc, b: ref.b };           // keep ε, take the step into the offset
        this.lags = []; this.slipCandidate = 0;
        this.resetAverage(); this.nextT = t + L;                        // restart after the windows straddling the step
        return;
      }
      this.accumulateIfSteady(Hr, Hi, 0);                                // a single outlier: model as is, not recorded
      return;
    }
    this.slipCandidate = 0;
    this.lags.push([tc, before + r]);
    while (this.lags.length && this.lags[0][0] < tc - TF_DRIFT_FIT_S * this.fs) this.lags.shift();
    if (this.lags.length >= 3) { const f = lineFit(this.lags.map((q) => q[0] - this.lags[0][0]), this.lags.map((q) => q[1])); this.model = { a: f.a - f.b * this.lags[0][0], b: f.b }; }
    // phase ramp: align this frame to the updated fit (it was read with the previous model)
    const corr = (this.lags.length >= 3 ? this.model.a + this.model.b * tc : before + r) - before;
    // warm-up: frames read before ε was known are smeared (a stretch of ε·L samples inside the window) → once the fit
    // exists, the average restarts with model-resampled frames only (keeps the drift model)
    if (!this.warm && this.lags.length >= WARMUP_FRAMES) { const keep = this.lags; this.resetAverage(); this.lags = keep; this.warm = true; this.firstT = t; this.accumulate(Hr, Hi, corr); return; }
    this.accumulate(Hr, Hi, corr);
  }

  accumulateIfSteady(Hr, Hi, lag) { if (this.warm) this.accumulate(Hr, Hi, lag); }

  /** Residual lag (samples) of frame H (after applying `pred`) against H̄: integer xcorr peak + weighted phase slope. */
  residualLag(Hr, Hi, pred) {
    const L = this.L, K = L / 2 + 1, Cr = new Float64Array(K), Ci = new Float64Array(K), kTop = Math.min(this.kHi, this.kLag);
    let sr = 0, si = 0, e1 = 0, e2 = 0;
    for (let k = this.kLo; k <= kTop; k++) {
      const ph = 2 * Math.PI * ((k * pred) % L) / L, c = Math.cos(ph), sn = Math.sin(ph);
      const hr = Hr[k] * c - Hi[k] * sn, hi = Hr[k] * sn + Hi[k] * c;     // H · e^{+j2πk·pred/L}
      // C = H_corr · conj(H̄) · |X|²  (SNR weighting: the noise in H ∝ 1/|X|)
      Cr[k] = (hr * this.Hre[k] + hi * this.Him[k]) * this.wX[k]; Ci[k] = (hi * this.Hre[k] - hr * this.Him[k]) * this.wX[k];
      sr += Cr[k]; si += Ci[k]; e1 += (hr * hr + hi * hi) * this.wX[k]; e2 += (this.Hre[k] ** 2 + this.Him[k] ** 2) * this.wX[k];
    }
    // reliability: |Σ C|² / (Σ|H|²w · Σ|H̄|²w) — a frame that doesn't resemble the average (noise only) gives no lag
    this.lastRho = e1 > 0 && e2 > 0 ? Math.sqrt((sr * sr + si * si) / (e1 * e2)) : 0;
    const r = irfft(Cr, Ci, L);
    let m = 0, best = -Infinity;
    for (let i = -64; i <= 64; i++) { const v = r[(i + L) % L]; if (v > best) { best = v; m = i; } }
    let num = 0, den = 0;
    for (let k = this.kLo; k <= kTop; k++) {
      const ph = 2 * Math.PI * ((k * m) % L) / L, c = Math.cos(ph), sn = Math.sin(ph);
      const re = Cr[k] * c - Ci[k] * sn, im = Cr[k] * sn + Ci[k] * c;   // remove the integer part
      const w = Math.hypot(re, im); if (!(w > 0)) continue;
      num += w * k * Math.atan2(im, re); den += w * k * k;
    }
    return m + (den > 0 ? -(num / den) * L / (2 * Math.PI) : 0);
  }

  accumulate(Hr, Hi, lag) {
    const L = this.L, a = this.averaging === 'inf' ? 1 / (this.n + 1) : Math.max(this.alpha, 1 / (this.n + 1));
    for (let k = this.kLo; k <= this.kHi; k++) {
      let hr = Hr[k], hi = Hi[k];
      if (lag !== 0) { const ph = 2 * Math.PI * ((k * lag) % L) / L, c = Math.cos(ph), sn = Math.sin(ph); const t = hr * c - hi * sn; hi = hr * sn + hi * c; hr = t; }
      this.Hre[k] += a * (hr - this.Hre[k]); this.Him[k] += a * (hi - this.Him[k]); this.P[k] += a * (hr * hr + hi * hi - this.P[k]);
    }
    this.S2 = (1 - a) ** 2 * this.S2 + a * a;                           // Σw² of the normalised weights
    this.n++;
  }

  /** N_eff in independent periods (E-52). */
  get nEff() { return this.n ? (1 / this.S2) * this.hop / this.L : 0; }

  /** IR peak of H̄ (samples, band-limited refinement). */
  peakSamples() {
    const h = irfft(this.Hre, this.Him, this.L);
    let i0 = 0, best = -1;
    for (let i = 0; i < h.length; i++) { const v = Math.abs(h[i]); if (v > best) { best = v; i0 = i; } }
    return refinePeak(this.Hre, this.Him, this.kLo, this.kHi, this.L, i0, 24).t;
  }

  /** Display event (E-53/E-54a). */
  read() {
    const fs = this.fs, L = this.L, df = fs / L, f = this.fGrid, G = f.length;
    const ev = { layer: 'tf', reference: 'stimulus', status: this.n === 0 ? 'waiting' : this.nEff < 2 ? 'collecting' : 'running',
                 frames: this.n, nEff: this.nEff, validFromHz: this.validFromHz, calibrated: false, coherenceLabel: TF_COHERENCE_LABEL,
                 warnings: [...this.warnings], discarded: this.discarded, averaging: this.averaging, fHz: Float32Array.from(f) };
    if (this.n === 0) return { ...ev, magDb: null, phaseDeg: null, coherence: null, delayMs: null, driftPpm: null, etc: null };
    const tPeak = this.peakSamples(), tNow = this.nextT - this.hop + L / 2, delayS = (tPeak + this.model.a + this.model.b * tNow) / fs;
    const bulkS = this.frozenDelayMs !== null ? this.frozenDelayMs / 1000 : tPeak / fs;
    // per-bin arrays: power of H̄, P, and H̄ with the bulk delay removed
    const K = L / 2 + 1, pw = new Float64Array(K), Pp = new Float64Array(K), cr = new Float64Array(K), ci = new Float64Array(K);
    for (let k = this.kLo; k <= this.kHi; k++) {
      pw[k] = this.Hre[k] ** 2 + this.Him[k] ** 2; Pp[k] = this.P[k];
      const ph = 2 * Math.PI * k * df * bulkS, c = Math.cos(ph), sn = Math.sin(ph);
      cr[k] = this.Hre[k] * c - this.Him[k] * sn; ci[k] = this.Hre[k] * sn + this.Him[k] * c;
    }
    const pre = (x) => { const p = new Float64Array(x.length + 1); for (let i = 0; i < x.length; i++) p[i + 1] = p[i] + x[i]; return p; };
    const [sp, sP, sr, si] = [pw, Pp, cr, ci].map(pre);
    const magDb = new Float32Array(G), phaseDeg = new Float32Array(G), coherence = new Float32Array(G);
    const N = this.nEff;
    for (let g = 0; g < G; g++) {
      const oct = this.smoothing === 'live' ? liveSmoothingOct(f[g]) : this.smoothing;
      const [k0, k1] = binWindow(f[g], oct, df, K, 1, this.kLo, this.kHi);
      if (f[g] < this.validFromHz || k1 < k0) { magDb[g] = NaN; phaseDeg[g] = NaN; coherence[g] = NaN; continue; }
      const m = k1 - k0 + 1, P2 = (sp[k1 + 1] - sp[k0]) / m, PP = (sP[k1 + 1] - sP[k0]) / m;
      magDb[g] = 10 * Math.log10(Math.max(P2, 1e-30));
      phaseDeg[g] = Math.atan2((si[k1 + 1] - si[k0]) / m, (sr[k1 + 1] - sr[k0]) / m) * 180 / Math.PI;
      const raw = PP > 0 ? P2 / PP : 0;
      coherence[g] = N < 2 ? NaN : Math.max(0, Math.min(1, (N * raw - 1) / (N - 1)));
    }
    // ETC: |h| in dB over the window around t_peak, max-decimated to ≤ 1000 points
    const h = irfft(this.Hre, this.Him, L), [w0, w1] = this.etcWin;
    const i0 = Math.round(tPeak + w0 * fs), i1 = Math.round(tPeak + w1 * fs), nPts = Math.min(1000, i1 - i0), step = (i1 - i0) / nPts;
    const db = new Float32Array(nPts);
    for (let p = 0; p < nPts; p++) {
      let mx = 0; for (let i = Math.floor(i0 + p * step); i < Math.floor(i0 + (p + 1) * step); i++) mx = Math.max(mx, Math.abs(h[((i % L) + L) % L]));
      db[p] = 20 * Math.log10(Math.max(mx, 1e-12));
    }
    return { ...ev, magDb, phaseDeg, coherence: N < 2 ? null : coherence, delayMs: delayS * 1000, delayFrozen: this.frozenDelayMs !== null,
             bulkDelayMs: bulkS * 1000, driftPpm: this.lags.length >= 3 || this.warm ? this.model.b * 1e6 : null,
             etc: { t0Ms: (i0 - tPeak) / fs * 1000 + delayS * 1000, dtMs: step / fs * 1000, db } };
  }
}

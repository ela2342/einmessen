// engine-spec §14 (v1.136) E-102…E-107: the continuous estimator — every output plays the same periodic sequence,
// circularly delayed by c·Δ; ANY L samples of the mic recording (steady state) deconvolved against that one sequence hold
// every output's impulse response side by side, output c in slot [c·Δ, c·Δ + Δ) (after the D_shift rotation). A fresh
// result per hop. Pure (no DOM/WebAudio); it runs in the engine worker. The machinery is the live TF's (live/tf.js,
// E-50…E-54a): the drift model m(τ) = τ + a + b·τ with lag tracking against the running average (E-51), the Kaiser
// kernel reads (E-27), exponential averaging with N_eff in independent periods (E-52).
// Quality findings are data only (tailDb, warnings): nothing here stops, refuses or blocks anything (E-108).

import { rfft, irfft, twiddles } from '../dsp/fft.js';
import { lineFit } from '../dsp/stats.js';
import { refinePeak } from '../dsp/peak.js';
import { interpAt, kernelForRate, HALF_WIDTH } from '../dsp/resample.js';
import { logGrid, binWindow } from '../dsp/smoothing.js';
import { stimulusBins, lr4HpMag } from '../stimulus.js';
import { taper, bandQuality, USEFUL_BAND_BY_KIND } from '../analysis.js';
import { contSequence, contReference, CONT_BAND_HZ, CONT_AVERAGING, CONT_DEFAULT_AVERAGING } from './stimulus.js';

export const CONT_SLIP_SAMPLES = 0.5;
export const CONT_DRIFT_FIT_S = 30;
export const CONT_LAG_MAX_HZ = 2000;
export const CONT_LAG_MIN_RHO = 0.5;
export const CONT_ARRIVAL_MIN_PEAK_DB = 15;        // E-19's validity criterion, per slot
/** E-107 feed: the IR-derived fields (delay, tail, polarity) are recomputed every this many hops (≈ 0.2 s at a 1024 hop). */
export const CONT_TIMING_EVERY = 10;
/** The window ring (E-51 reads): cached samples are re-read once the model moved them by more than this. */
export const CONT_RING_TOL_SAMPLES = 0.01;
const FADE_S = 0.05;
const INTERP_HW = 2 * HALF_WIDTH;
const WARMUP_FRAMES = 10;
const nextPow2 = (n) => { let p = 1; while (p < n) p *= 2; return p; };
const liveSmoothingOct = (f) => (f < 300 ? 1 / 24 : f < 2000 ? 1 / 12 : 1 / 6);

/**
 * new ContEstimator({ plan (buildContPlan), startFrame (adapter frame of the programme's first sample, stimulus phase 0),
 *   latencyFrames? (a lower bound for the first window, E-103), averaging (periods | 'inf', default 2), smoothing ('live' |
 *   octave fraction), endFrame? }). push(frame, data) feeds mic samples (adapter frames); each due hop is analysed.
 *   read() → the E-107 feed (per output). results() → the per-output averages (for tests and the stored take).
 */
export class ContEstimator {
  constructor({ plan, startFrame, latencyFrames = 0, averaging = CONT_DEFAULT_AVERAGING, smoothing = 'live', endFrame = Infinity, maxTailS = null, hop = null, lagOnly = false, storedTake = false }) {
    if (plan?.kind !== 'cont') throw Object.assign(new Error('cont estimator: a continuous plan is required'), { code: 'cont-plan' });
    if (!Number.isInteger(startFrame)) throw Object.assign(new Error('cont estimator: startFrame (integer) required'), { code: 'cont-plan' });
    if (!CONT_AVERAGING.includes(averaging)) throw Object.assign(new Error(`cont estimator: averaging one of ${CONT_AVERAGING.join('/')}`), { code: 'cont-plan' });
    const fs = this.fs = plan.sampleRate, L = this.L = plan.L, D = this.delta = plan.delta, C = this.C = plan.channels.length;
    this.plan = plan; this.startFrame = startFrame; this.endFrame = endFrame; this.smoothing = smoothing;
    const seq = contSequence({ L, fs, hps: plan.channels.map((c) => c.stimulusHpHz) });
    if (seq.seed !== plan.seed) throw Object.assign(new Error('cont estimator: the plan\'s sequence does not regenerate'), { code: 'cont-plan' });
    const X = contReference(seq, fs), { kLo, kHi } = stimulusBins(L, fs, CONT_BAND_HZ), K = L / 2 + 1, df = fs / L;
    this.kLo = kLo; this.kHi = kHi;
    // the reciprocal of X, the E-32 band taper W, and |X|² weights for the lag (E-51)
    this.Xinv = { re: new Float64Array(K), im: new Float64Array(K) }; this.wX = new Float64Array(K); this.W = new Float64Array(K);
    for (let k = kLo; k <= kHi; k++) {
      const p = X.Xre[k] ** 2 + X.Xim[k] ** 2;
      if (p > 0) { this.Xinv.re[k] = X.Xre[k] / p; this.Xinv.im[k] = -X.Xim[k] / p; this.wX[k] = p; }
      this.W[k] = taper(k * df, CONT_BAND_HZ);
    }
    this.kLag = Math.min(kHi, Math.max(kLo + 64, Math.floor(CONT_LAG_MAX_HZ * L / fs)));
    // per output: the slot DFT size, its valid band (E-03b: ≥ HP/1.5) and the magnitude correction g_c·|HP_c|
    const Ns = this.Ns = nextPow2(D), Ks = Ns / 2 + 1, dfs = fs / Ns;
    this.outs = plan.channels.map((c) => {
      const g = Math.pow(10, c.levelDbfsRms / 20), hp = c.stimulusHpHz, valid = hp != null ? hp / 1.5 : CONT_BAND_HZ[0];
      const k0 = Math.max(1, Math.ceil(Math.max(valid, CONT_BAND_HZ[0]) / dfs)), k1 = Math.min(Ks - 1, Math.floor(CONT_BAND_HZ[1] / dfs));
      const inv = new Float64Array(Ks);
      for (let k = k0; k <= k1; k++) { const m = g * (hp != null ? lr4HpMag(k * dfs, hp) : 1); inv[k] = m > 0 ? 1 / m : 0; }
      return { out: c.out, slot: c.slot, kind: c.kind, validFromHz: valid, k0, k1, inv };
    });
    // hop / lagOnly: the stored take's lag track (take.js) needs neither the live hop nor the per-output slots
    this.hop = hop ?? plan.hop; this.lagOnly = lagOnly; this.averaging = averaging;
    this.alpha = averaging === 'inf' ? 0 : 1 - Math.exp(-this.hop / (averaging * L));
    this.F = Math.round(FADE_S * fs); this.tPre = Math.round(plan.tPreS * fs);
    // E-103 (worker-ui's page run: the first event came 6–8 s after the start): this is the window's START. The first
    // window to look at starts after the fade and the latency (it only locates the arrivals); the first one analysed is
    // steady-state, below. (Before, the first START was one period later than E-103 asks: ≈ 2.7 s of lead-in lost.)
    // AD: the STORED take's lag track (take.js, storedTake) keeps its earlier start (one period after the fade), so its
    // arrivals, D_shift and drift are exactly as before; only the live feed starts sooner
    this.storedTake = storedTake;
    this.minStart = startFrame + this.F + Math.max(0, Math.round(latencyFrames)) + (storedTake ? L : 0);
    this.nextT = this.minStart;
    this.R = 2 * L + 4 * 4096 + this.hop; this.ring = new Float32Array(this.R); this.newest = null; this.gapEnd = -Infinity;
    this.model = { a: 0, b: 0 }; this.kernel = kernelForRate(fs);
    this.dShift = null; this.arrivals = null;
    this.fGrid = logGrid(20, 20000, 48).filter((f) => f < fs / 2);
    this.warnings = new Set(); this.discarded = 0; this.hops = 0; this.lagLog = []; this.slips = []; this.slipSteps = []; this.newHops = [];
    this.maxTailS = maxTailS;
    this.resetAverage();
  }

  resetAverage() {
    const K = this.L / 2 + 1, Ks = this.Ns / 2 + 1;
    this.Hre = new Float64Array(K); this.Him = new Float64Array(K); this.n = 0; this.S2 = 0;   // combined H̃ (lag reference)
    this.per = this.outs.map(() => ({ re: new Float64Array(Ks), im: new Float64Array(Ks), P: new Float64Array(Ks), lre: null, lim: null }));
    this.lags = []; this.slipCandidate = 0; this.warm = false;
  }

  /** "Reset averaging" (E-51): the averages restart; the drift model, its lags, the warm-up and D_shift stay. */
  resetAveraging() { const { lags, warm, model } = this; this.resetAverage(); this.lags = lags; this.warm = warm; this.model = model; }

  update({ endFrame, averaging, smoothing } = {}) {
    if (endFrame !== undefined) this.endFrame = endFrame ?? Infinity;
    if (smoothing !== undefined) this.smoothing = smoothing;
    if (averaging !== undefined && CONT_AVERAGING.includes(averaging)) { this.averaging = averaging; this.alpha = averaging === 'inf' ? 0 : 1 - Math.exp(-this.hop / (averaging * this.L)); }
  }

  gap(from, to) { this.gapEnd = Math.max(this.gapEnd, to); this.warnings.add('capture-gap'); this.rsTo = null; }

  pos(tau) { return tau + this.model.a + this.model.b * tau; }

  /**
   * Feed mic samples (adapter frames). opts.behind (v1.141 E-103, "keeping up with real time"): more audio is already
   * waiting (the live worker's queue isn't empty) — the samples are stored, the hops due now are SKIPPED (counted), never
   * queued; the next push that isn't behind analyses its newest windows. So the live view never lags behind the sound.
   */
  push(frame, data, { behind = false } = {}) {
    // BUG-137 (a live view that subscribes after the take started): nothing before the first sample received exists in the
    // ring, so no window may reach back before it (it would read zeros and corrupt the lag reference)
    if (this.newest === null) this.gapEnd = Math.max(this.gapEnd, frame);
    if (this.newest !== null && frame !== this.newest) { if (frame < this.newest) return; this.gap(this.newest, frame); }
    const R = this.R;
    for (let i = 0; i < data.length; i++) this.ring[(frame + i) % R] = data[i];
    this.newest = frame + data.length;
    const due = () => Math.ceil(this.pos(this.nextT + this.L)) + INTERP_HW + 1 <= this.newest;
    if (behind && this.dShift !== null) {                               // skip every hop due now (the arrivals need one first window)
      while (due()) { this.nextT += this.hop; this.skippedHops = (this.skippedHops ?? 0) + 1; }
      this.wasBehind = true;
      return;
    }
    // the first push after a behind stretch: only its NEWEST due window (no catch-up burst over the chunk's older hops)
    if (this.wasBehind && this.dShift !== null) {
      this.wasBehind = false;
      while (due() && Math.ceil(this.pos(this.nextT + this.hop + this.L)) + INTERP_HW + 1 <= this.newest) { this.nextT += this.hop; this.skippedHops = (this.skippedHops ?? 0) + 1; }
    }
    while (Math.ceil(this.pos(this.nextT + this.L)) + INTERP_HW + 1 <= this.newest) {
      const t = this.nextT;
      this.nextT += this.hop;
      const p0 = Math.floor(this.pos(t)) - INTERP_HW;
      if (p0 < this.newest - R + 1) { this.discarded++; continue; }
      if (p0 < this.gapEnd) { this.discarded++; continue; }
      if (t + this.L > this.endFrame - this.F) continue;
      this.hopAt(t);
    }
  }

  /**
   * The L-sample window for stimulus samples [t, t + L), read at the drift-model positions (E-51/E-27). Performance (QE's
   * soak: 22 ms per hop, 9.7 ms of it re-interpolating the whole window every hop): each stimulus sample is interpolated
   * ONCE, with the model current when it is first needed, into a stimulus-time ring; consecutive windows overlap by L − hop.
   * The model moves by far less than a sample over one window once tracked; its residual is the next lag measurement's.
   * A slip (the step into a) or a gap restarts the ring.
   */
  window(t) {
    const L = this.L, R = this.R, y = new Float64Array(L), { a, b } = this.model;
    this.rs ??= new Float64Array(R);
    // the cached samples were read with the model rsModel: once the current model places any sample of this window more
    // than CONT_RING_TOL_SAMPLES elsewhere (the warm-up fit, a refit), the ring restarts — a window never mixes models by more
    const m0 = this.rsModel, off = (tau) => (m0 ? Math.abs(a - m0.a + (b - m0.b) * tau) : Infinity);
    if (this.rsTo === undefined || this.rsTo === null || t < this.rsFrom || this.rsTo < t || Math.max(off(t), off(t + L)) > CONT_RING_TOL_SAMPLES) {
      this.rsFrom = t; this.rsTo = t; this.rsModel = { a, b };
    }
    const from = this.rsTo, to = t + L;
    if (to > from) {
      if (a === 0 && b === 0) for (let tau = from; tau < to; tau++) this.rs[tau % R] = this.ring[tau % R];
      else {
        const p0 = Math.floor(this.pos(from)) - INTERP_HW, p1 = Math.ceil(this.pos(to)) + INTERP_HW, lin = new Float64Array(p1 - p0 + 1);
        for (let i = 0; i < lin.length; i++) lin[i] = this.ring[(((p0 + i) % R) + R) % R];
        for (let tau = from; tau < to; tau++) this.rs[tau % R] = interpAt(lin, this.pos(tau) - p0, this.kernel);
      }
      this.rsTo = to;
    }
    if (this.rsTo - this.rsFrom > R - this.hop) this.rsFrom = this.rsTo - (R - this.hop);
    for (let i = 0; i < L; i++) y[i] = this.rs[(t + i) % R];
    return y;
  }

  /** The combined H̃ of the window starting at stimulus time t (phase o = t − startFrame mod L, E-103). */
  combined(t) { return this.combinedOf(this.window(t), t); }

  /** The combined H̃ of an L-sample window y that faces stimulus time t (the stored take reads its periods with it). */
  combinedOf(y, t) {
    const L = this.L, Y = rfft(y, L), o = (((t - this.startFrame) % L) + L) % L, h = L / 2, tw = (this.tw ??= twiddles(L));
    const Hr = new Float64Array(L / 2 + 1), Hi = new Float64Array(L / 2 + 1);
    for (let k = this.kLo; k <= this.kHi; k++) {
      const m = (k * o) % L, c = m < h ? tw.cos[m] : -tw.cos[m - h], sn = m < h ? tw.sin[m] : -tw.sin[m - h];   // e^(−j2πko/L)
      const ar = Y.re[k] * this.Xinv.re[k] - Y.im[k] * this.Xinv.im[k], ai = Y.re[k] * this.Xinv.im[k] + Y.im[k] * this.Xinv.re[k];
      Hr[k] = ar * c - ai * sn; Hi[k] = ar * sn + ai * c;
    }
    return { Hr, Hi };
  }

  /** E-102: arrivals per output from one combined response — the peak of |h̃| in [c·Δ, c·Δ + Δ) (lag range [0, Δ)). */
  locate(Hr, Hi) {
    const L = this.L, D = this.delta, h = this.tapered(Hr, Hi);
    const arr = this.outs.map((o) => {
      const a = o.slot * D, b = Math.min(L, a + D);
      let i0 = a, best = -1, ss = 0;
      for (let i = a; i < b; i++) { const v = Math.abs(h[i]); ss += v * v; if (v > best) { best = v; i0 = i; } }
      const rms = Math.sqrt(ss / (b - a)), peakDb = 20 * Math.log10(Math.max(best, 1e-300) / Math.max(rms, 1e-300));
      return { out: o.out, valid: peakDb >= CONT_ARRIVAL_MIN_PEAK_DB, lagSamples: i0 - a, peakToRmsDb: peakDb };
    });
    const v = arr.filter((x) => x.valid);
    if (!v.length) return null;
    const Dmin = Math.min(...v.map((x) => x.lagSamples));
    return { arrivals: arr, dShift: Math.round(Dmin - this.tPre) };
  }

  hopAt(t) {
    this.lastHopT = t;
    const { Hr, Hi } = this.combined(t);
    this.hops++;
    if (this.dShift === null) {
      const loc = this.locate(Hr, Hi);
      if (!loc) { this.discarded++; return; }
      this.dShift = loc.dShift; this.arrivals = loc.arrivals;
      // E-103: the first valid window ENDS ≥ start + fade + D_max + T_tail + L, i.e. it STARTS ≥ start + fade + D_max + T_tail
      // (every output has played for its arrival and the tail its slot holds: T_tail = Δ − T_pre, E-101)
      const Dmax = Math.max(...loc.arrivals.filter((x) => x.valid).map((x) => x.lagSamples));
      const need = this.startFrame + this.F + Dmax + (this.storedTake ? this.L : Math.max(0, this.delta - this.tPre));
      if (t < need) { this.nextT = Math.max(this.nextT, need); return; }
    }
    if (this.n === 0) { this.firstT = t; this.lagRefT ??= t + this.L / 2; this.accumulate(Hr, Hi, 0); return; }   // lagRefT: where the lag model is 0 (BUG-137)
    const tc = t + this.L / 2, before = this.model.a + this.model.b * tc, r = this.residualLag(Hr, Hi);
    if (!(this.lastRho >= CONT_LAG_MIN_RHO)) { this.lagLog.push({ tc, rho: this.lastRho, used: false }); this.accumulate(Hr, Hi, 0); return; }
    const old = this.lags.filter((q) => q[0] <= tc - this.L);
    let ref = this.model;
    if (old.length >= 10) { const f = lineFit(old.map((q) => q[0] - old[0][0]), old.map((q) => q[1])); ref = { a: f.a - f.b * old[0][0], b: f.b }; }
    const dev = before + r - (ref.a + ref.b * tc);
    if (this.lags.length >= 10 && Math.abs(dev) > CONT_SLIP_SAMPLES + 1e-9) {
      if (++this.slipCandidate >= 2) {                                  // E-104: the step goes into a; the windows straddling it are dropped
        this.warnings.add('clock-slip-repaired'); this.slips.push(tc); this.slipSteps.push(dev); this.rsTo = null;   // E-104: where, and the measured step
        this.model = { a: before + r - ref.b * tc, b: ref.b };
        this.lags = []; this.slipCandidate = 0;
        this.resetAveraging(); this.nextT = t + this.L;
        return;
      }
      if (this.warm) this.accumulate(Hr, Hi, 0);
      return;
    }
    this.slipCandidate = 0;
    this.lags.push([tc, before + r]); this.lagLog.push({ tc, rho: this.lastRho, used: true, lag: before + r });
    while (this.lags.length && this.lags[0][0] < tc - CONT_DRIFT_FIT_S * this.fs) this.lags.shift();
    if (this.lags.length >= 3) { const f = lineFit(this.lags.map((q) => q[0] - this.lags[0][0]), this.lags.map((q) => q[1])); this.model = { a: f.a - f.b * this.lags[0][0], b: f.b }; }
    const corr = (this.lags.length >= 3 ? this.model.a + this.model.b * tc : before + r) - before;
    if (!this.warm && this.lags.length >= WARMUP_FRAMES) { const keep = this.lags; this.resetAverage(); this.lags = keep; this.warm = true; this.firstT = t; }
    this.accumulate(Hr, Hi, corr);
  }

  /** E-51: residual lag (samples) of the combined H̃ against its running average (|X|²-weighted, ≤ 2 kHz). */
  residualLag(Hr, Hi) {
    const L = this.L, K = L / 2 + 1, Cr = new Float64Array(K), Ci = new Float64Array(K);
    let sr = 0, si = 0, e1 = 0, e2 = 0;
    for (let k = this.kLo; k <= this.kLag; k++) {
      Cr[k] = (Hr[k] * this.Hre[k] + Hi[k] * this.Him[k]) * this.wX[k]; Ci[k] = (Hi[k] * this.Hre[k] - Hr[k] * this.Him[k]) * this.wX[k];
      sr += Cr[k]; si += Ci[k]; e1 += (Hr[k] ** 2 + Hi[k] ** 2) * this.wX[k]; e2 += (this.Hre[k] ** 2 + this.Him[k] ** 2) * this.wX[k];
    }
    this.lastRho = e1 > 0 && e2 > 0 ? Math.sqrt((sr * sr + si * si) / (e1 * e2)) : 0;
    // the integer part (a cross-correlation peak, one inverse FFT of L) only while the model isn't tracked yet, after a
    // large residual, and every 16th hop as a check; otherwise the residual is sub-sample and the phase slope alone gives it
    let m = 0;
    this.lagHops = (this.lagHops ?? 0) + 1;
    if (!this.warm || !(Math.abs(this.lastResidual ?? Infinity) < 0.3) || this.lagHops % 16 === 0) {
      const r = irfft(Cr, Ci, L);
      let best = -Infinity;
      for (let i = -64; i <= 64; i++) { const v = r[(i + L) % L]; if (v > best) { best = v; m = i; } }
    }
    let num = 0, den = 0;
    for (let k = this.kLo; k <= this.kLag; k++) {
      const ph = 2 * Math.PI * ((k * m) % L) / L, c = Math.cos(ph), sn = Math.sin(ph);
      const re = Cr[k] * c - Ci[k] * sn, im = Cr[k] * sn + Ci[k] * c;
      const w = Math.hypot(re, im); if (!(w > 0)) continue;
      num += w * k * Math.atan2(im, re); den += w * k * k;
    }
    const res = m + (den > 0 ? -(num / den) * L / (2 * Math.PI) : 0);
    this.lastResidual = res;
    return res;
  }

  /** Per-output slot spectra H_c,n of a combined H̃ (E-102/E-103): taper, IFFT, rotate by D_shift, cut, DFT_Ns, ÷ g_c|HP_c|. */
  tapered(Hr, Hi) {
    const K = Hr.length, tr = (this.tR ??= new Float64Array(K)), ti = (this.tI ??= new Float64Array(K));
    for (let k = 0; k < K; k++) { const w = this.W[k]; tr[k] = Hr[k] * w; ti[k] = Hi[k] * w; }
    return irfft(tr, ti, this.L);
  }

  slots(Hr, Hi) {
    const L = this.L, D = this.delta, Ns = this.Ns, h = this.tapered(Hr, Hi);
    return this.outs.map((o) => {
      const s = new Float64Array(Ns), a = o.slot * D + this.dShift;
      for (let i = 0; i < D; i++) s[i] = h[(((a + i) % L) + L) % L];
      const S = rfft(s, Ns);
      for (let k = 0; k < S.re.length; k++) { const g = k >= o.k0 && k <= o.k1 ? o.inv[k] : 0; S.re[k] *= g; S.im[k] *= g; }
      return { re: S.re, im: S.im, h: s };
    });
  }

  accumulate(Hr, Hi, lag) {
    const L = this.L, a = this.averaging === 'inf' ? 1 / (this.n + 1) : Math.max(this.alpha, 1 / (this.n + 1));
    if (lag !== 0) for (let k = this.kLo; k <= this.kHi; k++) {
      const ph = 2 * Math.PI * ((k * lag) % L) / L, c = Math.cos(ph), sn = Math.sin(ph), t = Hr[k] * c - Hi[k] * sn;
      Hi[k] = Hr[k] * sn + Hi[k] * c; Hr[k] = t;
    }
    for (let k = this.kLo; k <= this.kHi; k++) { this.Hre[k] += a * (Hr[k] - this.Hre[k]); this.Him[k] += a * (Hi[k] - this.Him[k]); }
    const sl = this.lagOnly ? [] : this.slots(Hr, Hi);
    sl.forEach((s, i) => {
      const p = this.per[i];
      for (let k = 0; k < s.re.length; k++) { p.re[k] += a * (s.re[k] - p.re[k]); p.im[k] += a * (s.im[k] - p.im[k]); p.P[k] += a * (s.re[k] ** 2 + s.im[k] ** 2 - p.P[k]); }
      p.lre = s.re; p.lim = s.im; p.lh = s.h;
    });
    this.S2 = (1 - a) ** 2 * this.S2 + a * a;
    this.n++;
    this.newHops.push(this.lastHopT); this.accumulated = (this.accumulated ?? 0) + 1;
  }

  /** The stimulus times of the hops analysed since the last call (the live layer emits one event per hop, E-107). */
  takeHops() { const h = this.newHops; this.newHops = []; return h; }

  get nEff() { return this.n ? (1 / this.S2) * this.hop / this.L : 0; }

  /** Per output: the averaged spectrum and IR, its peak (samples into the slot), tail energy (E-101). */
  results() {
    const fs = this.fs, Ns = this.Ns, D = this.delta, n50 = Math.round(0.05 * fs);
    return this.outs.map((o, i) => {
      const p = this.per[i], h = irfft(p.re, p.im, Ns);
      let i0 = 0, best = -1; for (let j = 0; j < D; j++) { const v = Math.abs(h[j]); if (v > best) { best = v; i0 = j; } }
      const t = this.n ? refinePeak(p.re, p.im, o.k0, o.k1, Ns, i0, 14).t : null;   // ±0.002 samples: plenty for a display
      let e = 0; for (let j = D - n50; j < D; j++) e += h[j] * h[j];
      const tailDb = this.n && best > 0 ? 10 * Math.log10(Math.max(e / n50, 1e-300) / (best * best)) : null;
      return { out: o.out, slot: o.slot, re: p.re, im: p.im, P: p.P, ir: h, peakIdx: i0, peakSamples: t, tailDb, validFromHz: o.validFromHz, k0: o.k0, k1: o.k1,
               polarity: this.n && best > 0 ? Math.sign(h[i0]) : null,
               // BUG-137 (AE: live delayMs 0.375 ms above the stored tPeakS): the live windows are aligned to the clock of the
               // first analysed window (the lag model is 0 there), so the drift up to it sits in the IR. Referred to the take's
               // own r = 0 (startFrame, E-27's origin for the stored take) by the model's lag between the two: same axis as tPeakS
               delayMs: t === null ? null : (this.dShift + t + this.lagAtStart()) / fs * 1000 };
    });
  }

  /** BUG-137: the drift-model lag at the take's start relative to the lag reference (the first window): b·(startFrame − τ₀). */
  lagAtStart() {
    if (this.lagRefT === undefined || !(this.lags.length >= 3 || this.warm)) return 0;
    const { a, b } = this.model;
    return (a + b * this.startFrame) - (a + b * this.lagRefT);
  }

  /**
   * ux-spec v1.211 §10.3.6 (the AE): the complete loops played since the take started — the stored take's own first-window
   * terms (take.js: first = start + F + D_max + Δ), so it counts as the stored take's P will (apart from periods a repaired
   * slip drops: a progress count, the AE). 0 until the arrivals are found; monotonic (one per loop of L).
   */
  completeLoops() {
    const v = this.arrivals?.filter((a) => a.valid) ?? [];
    if (this.dShift === null || !v.length || this.newest === null) return 0;
    const first = this.startFrame + this.F + Math.max(...v.map((a) => a.lagSamples)) + this.delta;
    return Math.max(0, Math.floor((this.newest - first) / this.L));
  }

  /** The E-107 feed: per output magDb/phase of H̄_c, γ²_c, latestDb, delayMs, tailDb; lag / ε. */
  read() {
    const fs = this.fs, Ns = this.Ns, dfs = fs / Ns, f = this.fGrid, G = f.length, Ks = Ns / 2 + 1, N = this.nEff;
    const status = this.n === 0 ? 'waiting' : N < 2 ? 'collecting' : 'running';
    const base = { layer: 'cont', status, hops: this.hops, skippedHops: this.skippedHops ?? 0, frames: this.n, nEff: N, loops: Math.floor(N), completeLoops: this.completeLoops(), periodS: this.L / fs, averaging: this.averaging, warnings: [...this.warnings], discarded: this.discarded,
                   driftPpm: this.lags.length >= 3 || this.warm ? this.model.b * 1e6 : null, lagSamples: this.model.a, fHz: Float32Array.from(f), dShift: this.dShift };
    if (this.n === 0) return { ...base, outputs: this.outs.map((o) => ({ out: o.out, magDb: null, phaseDeg: null, coherence: null, latestDb: null, delayMs: null, tailDb: null })) };
    // the slow parts (each output's IR: its peak refinement, delay, tail, polarity) are refreshed every
    // CONT_TIMING_EVERY hops (≈ 0.2 s at a 1024 hop); the spectra, γ², latestDb and Q10 are fresh on every hop
    if (!this.resCache || this.n - this.resCache.n >= CONT_TIMING_EVERY || this.n < this.resCache.n) {
      const res = this.results();
      // the bulk-delay rotation per bin (for the phase display) changes with the timing only: computed here, not per event
      const rot = res.map((r, i) => {
        const o = this.outs[i], bulk = (r.peakSamples ?? 0) / fs, c = new Float64Array(Ks), sn = new Float64Array(Ks);
        for (let k = o.k0; k <= o.k1; k++) { const ph = 2 * Math.PI * k * dfs * bulk; c[k] = Math.cos(ph); sn[k] = Math.sin(ph); }
        return { c, sn };
      });
      this.resCache = { n: this.n, res, rot };
    }
    const res = this.resCache.res;
    // the grid's bin windows per output (they depend on the smoothing only): computed once per smoothing setting
    if (this.winCache?.smoothing !== this.smoothing) {
      this.winCache = { smoothing: this.smoothing, per: this.outs.map((o) => Array.from(f, (fg) => {   // (f is typed: .map would coerce)
        const oct = this.smoothing === 'live' ? liveSmoothingOct(fg) : this.smoothing;
        const [k0, k1] = binWindow(fg, oct, dfs, Ks, 1, o.k0, o.k1);
        return fg < o.validFromHz || k1 < k0 ? null : [k0, k1];
      })) };
    }
    const buf = (this.readBuf ??= Array.from({ length: 5 }, () => new Float64Array(Ks + 1)));
    const outputs = this.outs.map((o, i) => {
      const p = this.per[i], r = res[i], { c, sn } = this.resCache.rot[i], win = this.winCache.per[i];
      const [sp, sP, sr, si, sl] = buf;
      // prefix sums over the output's valid bins only (index k + 1 ↔ bins ≤ k), reusable buffers, no per-bin trig
      sp[o.k0] = sP[o.k0] = sr[o.k0] = si[o.k0] = sl[o.k0] = 0;
      for (let k = o.k0; k <= o.k1; k++) {
        const re = p.re[k], im = p.im[k];
        sp[k + 1] = sp[k] + re * re + im * im;
        sP[k + 1] = sP[k] + p.P[k];
        sr[k + 1] = sr[k] + re * c[k] - im * sn[k];
        si[k + 1] = si[k] + re * sn[k] + im * c[k];
        sl[k + 1] = sl[k] + (p.lre ? p.lre[k] * p.lre[k] + p.lim[k] * p.lim[k] : 0);
      }
      const magDb = new Float32Array(G), phaseDeg = new Float32Array(G), coherence = new Float32Array(G), latestDb = new Float32Array(G);
      for (let g = 0; g < G; g++) {
        const w = win[g];
        if (!w) { magDb[g] = NaN; phaseDeg[g] = NaN; coherence[g] = NaN; latestDb[g] = NaN; continue; }
        const [k0, k1] = w, m = k1 - k0 + 1, P2 = (sp[k1 + 1] - sp[k0]) / m, PP = (sP[k1 + 1] - sP[k0]) / m;
        magDb[g] = 10 * Math.log10(Math.max(P2, 1e-30));
        latestDb[g] = 10 * Math.log10(Math.max((sl[k1 + 1] - sl[k0]) / m, 1e-30));
        phaseDeg[g] = Math.atan2((si[k1 + 1] - si[k0]) / m, (sr[k1 + 1] - sr[k0]) / m) * 180 / Math.PI;
        const raw = PP > 0 ? P2 / PP : 0;
        coherence[g] = N < 2 ? NaN : Math.max(0, Math.min(1, (N * raw - 1) / (N - 1)));
      }
      // E-37a Q10 per output from the loop-to-loop variation (ux-spec v1.201): N̄ = (P − |H̄|²)/N_eff over the useful band
      let q10Db = null;
      if (N >= 2) {
        const H2 = (this.qH2 ??= new Float64Array(Ks)), Nb = (this.qNb ??= new Float64Array(Ks));
        for (let k = o.k0; k <= o.k1; k++) { const pw = p.re[k] * p.re[k] + p.im[k] * p.im[k]; H2[k] = pw; Nb[k] = Math.max(p.P[k] - pw, 0) / N; }
        let band = USEFUL_BAND_BY_KIND[o.kind] ?? [20, 20000];
        band = [Math.max(band[0], o.validFromHz), band[1]];
        q10Db = bandQuality(H2, Nb, band, Ns, fs).q10Db;
      }
      return { out: o.out, magDb, phaseDeg, coherence: N < 2 ? null : coherence, latestDb, q10Db, delayMs: r.delayMs, tailDb: r.tailDb, polarity: r.polarity,
               validFromHz: o.validFromHz, arrival: this.arrivals?.[i] ?? null };
    });
    return { ...base, outputs };
  }
}

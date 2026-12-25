// US-024 "we're live": the live transfer function with the PROGRAMME as the reference (engine-spec E-96 items 1–7,
// E-55…E-57 adapted). ANALYSIS ONLY: this module plays nothing and imports nothing that can (static test
// live-progtf-noplay). Pure; Node-testable.
//
// Inputs: the mic stream Y and the programme stream X (the selected programme channels, SIGNAL-summed: stereo v1,
// E-96 item 6), both frame-stamped on the same audio-context clock. Same input device → no drift (milestone 1);
// two devices → drift tracking (milestone 3, not built yet: driftPpm null, clock 'same-device'|null).
//  - Delay search X→Y over 0…1.5 s: GCC-PHAT every 2 s over ~4 s of mic against ~5.5 s of programme, PHAT band
//    200 Hz–8 kHz; an estimate is valid when its peak is ≥ 25 dB above the median |r| (the first arrival within 6 dB of the maximum is taken); the lag is
//    taken when 3 consecutive valid estimates agree within 0.1 ms. A lag that moves by > 1 ms on 2 consecutive valid
//    estimates → 're-syncing', both averages restart with the new lag. No valid estimate for 10 s while the programme
//    is above −60 dBFS → 'no-correlation'.
//  - Welch cross-spectra, Hann, 75 % overlap, three time windows (LF < 200 Hz, MF 200 Hz–2 kHz, HF above; 65536 /
//    16384 / 4096 samples at 44.1/48 kHz, doubled at 96 kHz); X is shifted by the integer lag before framing, the
//    fractional rest is removed in the phase. H = G_xy/G_xx, γ² = |G_xy|²/(G_xx·G_yy) per display band (sums over the
//    band's bins), bias-corrected with N_eff per window (E-52a: α = 1 − e^(−hop/τ), α_n = max(α, 1/n),
//    S2 ← (1 − α_n)²S2 + α_n², N_eff = (1/S2)·hop/N).
//  - Two exponential averages from the same frames: the display one (τ = averagingTauS ≥ 10 s) and the quality
//    indicator's (τ = 30 s, E-96), judged by quality.js on 1/3-octave bands with 10 s persistence.

import { rfft, irfft } from '../dsp/fft.js';
import { logGrid, binWindow } from '../dsp/smoothing.js';
import { bandCentres } from './rta.js';
import { calDbAt } from '../cal.js';
import { liveQuality, QualityHold, Q_TAU_S } from './quality.js';
import { interpAt, kernelForRate, HALF_WIDTH } from '../dsp/resample.js';
import { lineFit } from '../dsp/stats.js';

export const PTF_MIN_TAU_S = 10, PTF_DEFAULT_TAU_S = 10;
export const PTF_SPLIT_HZ = Object.freeze([200, 2000]);
export const PTF_MAX_DELAY_S = 1.5, PTF_SEARCH_EVERY_S = 2, PTF_PHAT_BAND_HZ = Object.freeze([200, 8000]);
// validity: the peak ≥ 25 dB above the MEDIAN |r| over the lag range (uncorrelated ≈ 16 dB, music through a room ≥ 40 dB
// in sim). E-56's "10 dB above the largest sidelobe outside ±2 ms" fails for two speakers at different distances (stereo
// sum) and for strong early reflections (AE question pending); the lag is the EARLIEST local peak within 6 dB of the
// maximum in the 50 ms before it (the first arrival, stable when two arrivals have similar heights)
export const PTF_PEAK_MIN_DB = 25, PTF_FIRST_ARRIVAL_DB = 6, PTF_FIRST_ARRIVAL_MS = 50, PTF_AGREE_MS = 0.1, PTF_AGREE_N = 3;
export const PTF_RESYNC_MS = 1, PTF_RESYNC_N = 2, PTF_NOCORR_S = 10, PTF_PROG_MIN_DBFS = -60;
export const PTF_TAP_POINTS = Object.freeze(['before-filters', 'after-filters']);
export const PTF_MAX_RATE_HZ = 10;
export const PTF_COHERENCE_LABEL = 'coherence (music, multi-window)';
// two input devices (E-96 item 1, E-57): fine lag tracking on the MF frames against their running average (E-51 style)
export const PTF_DRIFT_FIT_S = 30, PTF_SLIP_SAMPLES = 0.5, PTF_TRACK_BAND_HZ = Object.freeze([300, 2000]), PTF_TRACK_MIN_RHO = 0.5;
const TRACK_WARMUP = 10;
const IHW = 2 * HALF_WIDTH;
const db10 = (x) => (x > 0 ? 10 * Math.log10(x) : -Infinity);

/** Welch frame sizes per window at a rate (E-96 item 3; powers of two near 1.4 / 0.35 / 0.1 s). */
export function ptfWindowSizes(fs) {
  const k = fs >= 88200 ? 2 : 1;
  return { lf: 65536 * k, mf: 16384 * k, hf: 4096 * k };
}
/** Delay-search FFT size: ≥ 1.5 s of lag + ~4 s of mic. */
export function ptfSearchSize(fs) { let n = 1; while (n < 5.4 * fs) n *= 2; return n; }

/** Live display smoothing (E-54a), the same as the stimulus TF. */
export const ptfSmoothingOct = (f) => (f < 300 ? 1 / 24 : f < 2000 ? 1 / 12 : 1 / 6);
const windowFor = (f) => (f < PTF_SPLIT_HZ[0] ? 'lf' : f <= PTF_SPLIT_HZ[1] ? 'mf' : 'hf');

const hannCache = new Map();
function hann(n) {
  let w = hannCache.get(n);
  if (!w) { w = new Float64Array(n); let s2 = 0; for (let i = 0; i < n; i++) { w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); s2 += w[i] * w[i]; } w.s2 = s2; hannCache.set(n, w); }
  return w;
}

class Avg {
  constructor(K, tauS, hopS, N, hop) { this.K = K; this.tauS = tauS; this.alpha = 1 - Math.exp(-hopS / tauS); this.ratio = hop / N; this.reset(); }
  reset() { const K = this.K; this.xx = new Float64Array(K); this.yy = new Float64Array(K); this.re = new Float64Array(K); this.im = new Float64Array(K); this.n = 0; this.S2 = 0; }
  get nEff() { return this.n ? (1 / this.S2) * this.ratio : 0; }
}

/** One Welch time window: frames of N samples, hop N/4, bins [kLo, kHi]. */
class Win {
  constructor(name, N, fs, tauS) {
    this.name = name; this.N = N; this.hop = N / 4; this.df = fs / N;
    const [fLo, fHi] = name === 'lf' ? [10, PTF_SPLIT_HZ[0] * 1.3] : name === 'mf' ? [PTF_SPLIT_HZ[0] / 1.3, PTF_SPLIT_HZ[1] * 1.3] : [PTF_SPLIT_HZ[1] / 1.3, fs / 2];
    this.kLo = Math.max(1, Math.floor(fLo / this.df)); this.kHi = Math.min(N / 2, Math.ceil(fHi / this.df));
    const K = N / 2 + 1, hopS = this.hop / fs;
    this.disp = new Avg(K, tauS, hopS, N, this.hop); this.qual = new Avg(K, Q_TAU_S, hopS, N, this.hop);
    this.nextEnd = null;
  }
  setTau(tauS, fs) { this.disp.tauS = tauS; this.disp.alpha = 1 - Math.exp(-(this.hop / fs) / tauS); }
}

/**
 * ProgrammeTf: pushMic(frame, data), pushProgramme(frame, channels[]), read() → the 'tf' event (reference 'programme-input').
 * opts: { fs, averagingTauS (≥ 10), smoothing ('live' | 1/3…1/48 oct), tapPoint, compare, sameDevice (true = no drift),
 *         ambient: () => ({ fHz, dbfs } | null) (held room noise, raw dBFS on 1/3 oct) }
 */
export class ProgrammeTf {
  constructor({ fs, averagingTauS = PTF_DEFAULT_TAU_S, smoothing = 'live', tapPoint = 'before-filters', compare = null, sameDevice = true, ambient = null }) {
    if (!(averagingTauS >= PTF_MIN_TAU_S)) throw Object.assign(new Error(`tf (programme-input): averagingTauS ≥ ${PTF_MIN_TAU_S} s`), { code: 'tf-options' });
    if (!PTF_TAP_POINTS.includes(tapPoint)) throw Object.assign(new Error(`tf (programme-input): tapPoint must be ${PTF_TAP_POINTS.join(' | ')}`), { code: 'tf-options' });
    checkSmoothing(smoothing);
    this.fs = fs; this.tauS = averagingTauS; this.smoothing = smoothing; this.tapPoint = tapPoint; this.compare = compare;
    this.sameDevice = sameDevice; this.ambient = ambient; this.micCal = null;
    const sz = ptfWindowSizes(fs);
    this.wins = ['lf', 'mf', 'hf'].map((n) => new Win(n, sz[n], fs, averagingTauS));
    this.searchN = ptfSearchSize(fs); this.maxLag = Math.round(PTF_MAX_DELAY_S * fs);
    this.R = 2 * this.searchN;
    this.y = new Float32Array(this.R); this.x = new Float32Array(this.R);
    this.micNewest = null; this.progNewest = null; this.micStart = null; this.progStart = null;
    this.micGapEnd = -Infinity; this.progGapEnd = -Infinity;
    this.fGrid = logGrid(20, 20000, 48).filter((f) => f < fs / 2);
    this.thirds = bandCentres(3).filter((f) => f * Math.pow(2, 1 / 6) < fs / 2);
    this.hold = new QualityHold();
    this.warnings = new Set(); this.discarded = 0;
    this.lag = null;                 // { int, frac (samples, float) }
    this.valid = []; this.pending = []; this.lastSearchEnd = null; this.lastValidAt = null; this.loudSince = null;
    this.state = 'waiting'; this.searchInfo = null;
    this.kernel = kernelForRate(fs); this.track = []; this.slipCandidate = 0; this.warm = false;
  }

  setMicCal(m) { this.micCal = m ?? null; }
  /** Programme→mic lag (samples) at mic frame t under the model (same device: constant). */
  lagAt(t) { const L = this.lag; return L.a + L.b * (t - L.t0); }
  get tracking() { return !this.sameDevice; }
  update({ compare, tapPoint, smoothing, averagingTauS } = {}) {
    if (compare !== undefined) this.compare = compare;
    if (tapPoint !== undefined) { if (!PTF_TAP_POINTS.includes(tapPoint)) throw Object.assign(new Error('tf: tapPoint'), { code: 'tf-options' }); this.tapPoint = tapPoint; }
    if (smoothing !== undefined) { checkSmoothing(smoothing); this.smoothing = smoothing; }
    if (averagingTauS !== undefined) {
      if (!(averagingTauS >= PTF_MIN_TAU_S)) throw Object.assign(new Error(`tf: averagingTauS ≥ ${PTF_MIN_TAU_S} s`), { code: 'tf-options' });
      this.tauS = averagingTauS; for (const w of this.wins) w.setTau(averagingTauS, this.fs);
    }
  }
  /** User "Reset averaging": both averages restart; the lag is kept. */
  resetAveraging() { for (const w of this.wins) { w.disp.reset(); w.qual.reset(); } this.hold.reset(); }

  /** The programme input closed (or was unlinked): its stream, the lag and both averages restart on the next chunk. */
  programmeClosed() {
    this.progNewest = null; this.progStart = null; this.progGapEnd = -Infinity;
    this.lag = null; this.valid = []; this.pending = []; this.lastSearchEnd = null; this.lastValidAt = null; this.loudSince = null;
    this.resetAveraging(); this.state = 'waiting'; this.searchInfo = null; this.track = []; this.slipCandidate = 0; this.warm = false;
  }

  pushMic(frame, data) {
    if (this.micNewest !== null && frame !== this.micNewest) {
      if (frame < this.micNewest) return;
      this.micGapEnd = frame; this.warnings.add('capture-gap');
    }
    if (this.micStart === null) this.micStart = frame;
    const R = this.R; for (let i = 0; i < data.length; i++) this.y[(frame + i) % R] = data[i];
    this.micNewest = frame + data.length;
    this.process();
  }
  /** channels: Float32Array per selected programme channel; X = their sum (a signal sum). */
  pushProgramme(frame, chans) {
    const n = chans[0].length;
    if (this.progNewest !== null && frame !== this.progNewest) {
      if (frame < this.progNewest) return;
      this.progGapEnd = frame; this.warnings.add('capture-gap');
    }
    if (this.progStart === null) this.progStart = frame;
    const R = this.R;
    for (let i = 0; i < n; i++) { let s = 0; for (const c of chans) s += c[i]; this.x[(frame + i) % R] = s; }
    this.progNewest = frame + n;
    this.process();
  }

  /** The latest frame for which both streams have data (mic time; the programme is read lag samples earlier). */
  process() {
    if (this.micNewest === null || this.progNewest === null) return;
    const T = Math.min(this.micNewest, this.progNewest);
    if (this.lastSearchEnd === null || T - this.lastSearchEnd >= PTF_SEARCH_EVERY_S * this.fs) this.search(T);
    if (this.lag && this.state !== 're-syncing') for (const w of this.wins) this.frames(w);
  }

  // ---- delay search (GCC-PHAT) ----
  /**
   * One GCC-PHAT estimate over the segment ending at T: ~4 s of mic against ~5.5 s of programme, lags 0…1.5 s. slope b
   * (two devices, once known): the programme segment is read de-stretched (Kaiser interpolation) so the lag is constant
   * over the segment (no smeared peak). → { frac (samples, at the mic segment's centre tc), tc, peakDb, ok, loud, … } | null.
   */
  phat(Tend, b = 0) {
    const N = this.searchN, Ly = N - this.maxLag, fs = this.fs, R = this.R;
    const pad = b ? IHW + Math.ceil(Math.abs(b) * N) + 2 : 0, T = Tend - pad, from = T - N, tc = T - Ly / 2;   // de-stretching reads ≤ pad beyond T
    if (from - pad < Math.max(this.progStart, this.progGapEnd) || T - Ly < Math.max(this.micStart, this.micGapEnd) || this.micNewest - T >= R - N || this.progNewest - (from - pad) >= R || T + pad > this.progNewest) return null;
    const bx = new Float64Array(N), by = new Float64Array(N);
    let px = 0;
    if (!b) for (let j = 0; j < N; j++) { const v = this.x[(from + j) % R]; bx[j] = v; px += v * v; }
    else {
      // x′[n] = x(n − b·(n − n_c)), n_c = the programme sample facing the mic centre (≈ tc − lag; the lag's size is irrelevant here)
      const lin = new Float64Array(N + 2 * pad), base = from - pad, nc = tc - (this.lag ? this.lagAt(tc) : 0);
      for (let i = 0; i < lin.length; i++) lin[i] = this.x[(base + i) % R];
      for (let j = 0; j < N; j++) { const n = from + j, v = interpAt(lin, n - b * (n - nc) - base, this.kernel); bx[j] = v; px += v * v; }
    }
    for (let j = N - Ly; j < N; j++) by[j] = this.y[(from + j) % R];
    const progDbfs = db10(px / N), loud = progDbfs >= PTF_PROG_MIN_DBFS;
    const X = rfft(bx, N), Y = rfft(by, N), K = N / 2 + 1, Cr = new Float64Array(K), Ci = new Float64Array(K);
    const k0 = Math.ceil(PTF_PHAT_BAND_HZ[0] * N / fs), k1 = Math.min(K - 1, Math.floor(PTF_PHAT_BAND_HZ[1] * N / fs));
    for (let k = k0; k <= k1; k++) {
      const re = Y.re[k] * X.re[k] + Y.im[k] * X.im[k], im = Y.im[k] * X.re[k] - Y.re[k] * X.im[k], m = Math.hypot(re, im);
      if (m > 0) { Cr[k] = re / m; Ci[k] = im / m; }
    }
    const r = irfft(Cr, Ci, N);
    const M = this.maxLag, a = new Float64Array(M + 1);
    let best = 0, bi = -1;
    for (let t = 0; t <= M; t++) { const v = Math.abs(r[t]); a[t] = v; if (v > best) { best = v; bi = t; } }
    const med = Float64Array.from(a).sort()[M >> 1];
    const peakDb = med > 0 ? 20 * Math.log10(best / med) : Infinity;
    const thr = best * Math.pow(10, -PTF_FIRST_ARRIVAL_DB / 20);
    for (let t = Math.max(1, bi - Math.round(PTF_FIRST_ARRIVAL_MS * fs / 1000)); t < bi; t++) if (a[t] >= thr && a[t] >= a[t - 1] && a[t] >= a[t + 1]) { bi = t; best = a[t]; break; }
    let frac = bi;
    if (bi > 0 && bi < this.maxLag) { const u = Math.abs(r[bi - 1]), c = Math.abs(r[bi + 1]), d = u - 2 * best + c; if (d < 0) frac = bi + 0.5 * (u - c) / d; }
    return { frac, tc, peakDb, progDbfs, loud, ok: loud && best > 0 && peakDb >= PTF_PEAK_MIN_DB, polarity: r[bi] < 0 ? -1 : 1 };
  }

  search(T) {
    const fs = this.fs, b = this.tracking && this.lag ? this.lag.b : 0;
    const est = this.phat(T, b);
    if (!est) return;
    this.lastSearchEnd = T;
    const { frac, tc, ok, loud } = est;
    this.searchInfo = { atFrame: T, lagSamples: frac, peakDb: est.peakDb, progDbfs: est.progDbfs, valid: ok, polarity: est.polarity };
    const tS = T / fs;
    if (loud) { if (this.loudSince === null) this.loudSince = tS; } else this.loudSince = null;
    if (!ok) {
      this.valid = [];
      const since = this.lastValidAt ?? this.loudSince;
      if (loud && since !== null && tS - since >= PTF_NOCORR_S) this.state = 'no-correlation';
      return;
    }
    this.lastValidAt = tS;
    if (this.state === 'no-correlation') this.state = this.lag ? 'ok' : 'searching';
    const agree = PTF_AGREE_MS * fs / 1000;
    if (!this.lag) {
      this.state = 'searching';
      this.valid.push([tc, frac]); if (this.valid.length > PTF_AGREE_N) this.valid.shift();
      if (this.valid.length < PTF_AGREE_N) return;
      const m = this.agreeing(this.valid, agree);
      if (!m) return;
      if (this.tracking && m.b) {                                        // two devices: re-estimate de-stretched (precise offset)
        const e2 = this.phat(T, m.b);
        if (!e2?.ok) return;
        this.takeLag({ a: e2.frac, b: m.b, t0: e2.tc }, T);
      } else this.takeLag(m, T);
      return;
    }
    const d = frac - this.lagAt(tc);
    if (Math.abs(d) > PTF_RESYNC_MS * fs / 1000) {
      this.pending.push([tc, frac - b * (tc - this.lag.t0)]);           // slope removed: two estimates 2 s apart compare
      this.state = 're-syncing';
      if (this.pending.length >= PTF_RESYNC_N) {
        const p = this.pending.slice(-PTF_RESYNC_N), lags = p.map((q) => q[1]);
        if (Math.max(...lags) - Math.min(...lags) <= agree) {
          this.takeLag({ a: frac, b, t0: tc }, T); this.warnings.add('re-synced');
        } else this.pending = this.pending.slice(-1);
      }
      return;
    }
    // agrees with the current lag (within 1 ms): a lone outlier is forgotten
    if (this.pending.length) { this.pending = []; this.state = this.wins.some((w) => w.disp.n) ? 'ok' : 'collecting'; }
    // two devices: the fine tracking is relative; the de-stretched search re-anchors the absolute offset when it is
    // > 0.5 samples off on two consecutive searches that agree within 0.25 samples (averages restart)
    if (this.tracking) {
      if (Math.abs(d) <= PTF_SLIP_SAMPLES) { this.anchor = []; return; }
      this.anchor = [...(this.anchor ?? []), d].slice(-2);
      if (this.anchor.length === 2 && Math.abs(this.anchor[0] - this.anchor[1]) <= PTF_SLIP_SAMPLES / 2) {
        const shift = 0.5 * (this.anchor[0] + this.anchor[1]);
        this.lag = { ...this.lag, a: this.lag.a + shift };
        this.track = this.track.map(([t, l]) => [t, l + shift]);
        this.anchor = []; this.resetAveraging(); this.state = 'collecting';
      }
    }
  }

  /**
   * Do these [t, lag] estimates agree? Same device: all within `tol` of each other → constant lag. Two devices: a line
   * through them (≥ 3) with residuals within `tol` (the lag moves with the clock drift) → { a, b, t0 }; else null.
   */
  agreeing(est, tol) {
    const lags = est.map((e) => e[1]);
    if (!this.tracking || est.length < 3) {
      if (Math.max(...lags) - Math.min(...lags) > tol) return null;
      return { a: median(lags), b: 0, t0: est.at(-1)[0] };
    }
    const t0 = est[0][0], f = lineFit(est.map((e) => e[0] - t0), lags);
    if (est.some((e) => Math.abs(f.a + f.b * (e[0] - t0) - e[1]) > tol)) return null;
    return { a: f.a, b: f.b, t0 };
  }

  takeLag(model, T) {
    this.lag = { a: model.a, b: model.b ?? 0, t0: model.t0 ?? T };
    this.track = []; this.slipCandidate = 0; this.warm = false;
    this.pending = []; this.valid = [];
    this.resetAveraging();
    this.state = 'collecting';
    for (const w of this.wins) w.nextEnd = T;                          // frames from here on (both streams aligned)
  }

  // ---- Welch frames ----
  /** Integer lag (same device) or null (two devices: X is read by Kaiser interpolation at the model positions). */
  frames(w) {
    const N = w.N, R = this.R;
    while (true) {
      const e = w.nextEnd, s0 = e - N;
      // programme samples needed: positions m − lag(m) for m in [s0, e)
      const pLo = s0 - this.lagAt(s0), pHi = e - this.lagAt(e);
      const need = this.tracking ? Math.ceil(pHi) + IHW + 1 : Math.round(pHi);
      if (e > this.micNewest || need > this.progNewest) return;
      w.nextEnd += w.hop;
      const xFrom = this.tracking ? Math.floor(pLo) - IHW : Math.round(pLo);
      if (s0 < Math.max(this.micStart, this.micGapEnd) || xFrom < Math.max(this.progStart, this.progGapEnd)) { this.discarded++; continue; }
      if (this.micNewest - s0 > R || this.progNewest - xFrom > R) { this.discarded++; continue; }   // fell out of the ring
      const win = hann(N), xs = new Float64Array(N), ys = new Float64Array(N);
      for (let i = 0; i < N; i++) ys[i] = this.y[(s0 + i) % R] * win[i];
      if (!this.tracking) { const D = Math.round(this.lag.a); for (let i = 0; i < N; i++) xs[i] = this.x[(s0 - D + i) % R] * win[i]; }
      else {
        const lin = new Float64Array(need - xFrom + 1);
        for (let i = 0; i < lin.length; i++) lin[i] = this.x[(xFrom + i) % R];
        for (let i = 0; i < N; i++) { const m = s0 + i; xs[i] = interpAt(lin, m - this.lagAt(m) - xFrom, this.kernel) * win[i]; }
      }
      const X = rfft(xs, N), Y = rfft(ys, N);
      if (this.tracking && w.name === 'mf' && this.trackLag(w, X, Y, e - N / 2) === 'slip') return;
      for (const a of [w.disp, w.qual]) {
        const al = Math.max(a.alpha, 1 / (a.n + 1));
        for (let k = w.kLo; k <= w.kHi; k++) {
          const xr = X.re[k], xi = X.im[k], yr = Y.re[k], yi = Y.im[k];
          a.xx[k] += al * (xr * xr + xi * xi - a.xx[k]);
          a.yy[k] += al * (yr * yr + yi * yi - a.yy[k]);
          a.re[k] += al * (xr * yr + xi * yi - a.re[k]);                  // G_xy = conj(X)·Y
          a.im[k] += al * (xr * yi - xi * yr - a.im[k]);
        }
        a.S2 = (1 - al) ** 2 * a.S2 + al * al; a.n++;
      }
      if (this.state === 'collecting' && this.nEffMin('disp') >= 2) this.state = 'ok';
    }
  }

  /**
   * Two devices (E-51 style, between inputs): the residual lag of this MF frame against the running G_xy (weighted
   * phase slope over 300 Hz–2 kHz), recorded at the frame centre; the lag model is a line fit over the last 30 s. A step
   * > 0.5 samples off the fit of the records older than one frame, on two consecutive frames → 'clock-slip': both
   * averages restart, the step goes into the offset, the drift rate is kept. Returns 'slip' | undefined.
   */
  trackLag(w, X, Y, tc) {
    const a = w.disp;
    if (a.n < 4) return;
    const k0 = Math.max(w.kLo, Math.ceil(PTF_TRACK_BAND_HZ[0] / w.df)), k1 = Math.min(w.kHi, Math.floor(PTF_TRACK_BAND_HZ[1] / w.df));
    let sr = 0, si = 0, sa = 0, num = 0, den = 0;
    const cr = new Float64Array(k1 - k0 + 1), ci = new Float64Array(k1 - k0 + 1);
    for (let k = k0; k <= k1; k++) {
      const xr = X.re[k], xi = X.im[k], yr = Y.re[k], yi = Y.im[k];
      const fr = xr * yr + xi * yi, fi = xr * yi - xi * yr;              // this frame's conj(X)·Y
      const r = fr * a.re[k] + fi * a.im[k], im = fi * a.re[k] - fr * a.im[k];   // · conj(Ḡ_xy)
      cr[k - k0] = r; ci[k - k0] = im; sr += r; si += im; sa += Math.hypot(r, im);
    }
    const rho = sa > 0 ? Math.hypot(sr, si) / sa : 0;
    if (rho < PTF_TRACK_MIN_RHO) return;
    for (let k = k0; k <= k1; k++) { const wgt = Math.hypot(cr[k - k0], ci[k - k0]); if (wgt > 0) { num += wgt * k * Math.atan2(ci[k - k0], cr[k - k0]); den += wgt * k * k; } }
    const resid = den > 0 ? -(num / den) * w.N / (2 * Math.PI) : 0;    // extra delay of y vs the model, samples
    const abs = this.lagAt(tc) + resid;
    const old = this.track.filter((q) => q[0] <= tc - w.N);
    let ref = this.lag;
    if (old.length >= TRACK_WARMUP) { const t0 = old[0][0], f = lineFit(old.map((q) => q[0] - t0), old.map((q) => q[1])); ref = { a: f.a, b: f.b, t0 }; }
    const dev = abs - (ref.a + ref.b * (tc - ref.t0));
    if (this.track.length >= TRACK_WARMUP && Math.abs(dev) > PTF_SLIP_SAMPLES) {
      if (++this.slipCandidate >= 2) {
        this.warnings.add('clock-slip');
        this.lag = { a: abs, b: ref.b, t0: tc };
        this.track = []; this.slipCandidate = 0;
        this.resetAveraging(); this.state = 'collecting';
        for (const v of this.wins) v.nextEnd = Math.max(v.nextEnd, Math.round(tc + w.N / 2));
        return 'slip';
      }
      return;
    }
    this.slipCandidate = 0;
    this.track.push([tc, abs]);
    while (this.track.length && this.track[0][0] < tc - PTF_DRIFT_FIT_S * this.fs) this.track.shift();
    if (this.track.length >= 3) { const t0 = this.track[0][0], f = lineFit(this.track.map((q) => q[0] - t0), this.track.map((q) => q[1])); this.lag = { a: f.a, b: f.b, t0 }; }
    // warm-up: frames read before the fine fit existed are smeared → restart the averages once, keep the model
    if (!this.warm && this.track.length >= TRACK_WARMUP) { this.warm = true; const keep = this.track; this.resetAveraging(); this.track = keep; }
  }

  nEffMin(which) { return Math.min(...this.wins.map((w) => w[which].nEff)); }

  /**
   * Band sums of one average over bins [k0, k1] (E-36: numerator and denominator separately). |H|² is the G_xx-weighted
   * mean of the per-bin |H_k|² = |G_xy,k|²/G_xx,k² (power smoothing; a complex sum would cancel on a reverberant phase);
   * γ²_raw = Σ|G_xy|²/Σ(G_xx·G_yy); the phase from Σ G_xy with the fractional lag rest removed.
   */
  bandSums(w, a, k0, k1) {
    const rest = this.lag && !this.tracking ? this.lag.a - Math.round(this.lag.a) : 0;
    let xx = 0, yy = 0, re = 0, im = 0, hw = 0, num = 0, den = 0;
    for (let k = k0; k <= k1; k++) {
      const gxx = a.xx[k], p = a.re[k] * a.re[k] + a.im[k] * a.im[k];
      xx += gxx; yy += a.yy[k]; num += p; den += gxx * a.yy[k];
      if (gxx > 0) hw += p / gxx;
      const ph = 2 * Math.PI * k * rest / w.N, c = Math.cos(ph), s = Math.sin(ph);
      re += a.re[k] * c - a.im[k] * s; im += a.re[k] * s + a.im[k] * c;
    }
    return { xx, yy, re, im, h2: xx > 0 ? hw / xx : 0, g2: den > 0 ? num / den : 0, m: k1 - k0 + 1 };
  }

  /** The display event (≤ 10 Hz; LiveCore throttles). */
  read(tS = null) {
    const f = this.fGrid, G = f.length, nEff = this.nEffMin('disp');
    const ev = { layer: 'tf', reference: 'programme-input', state: this.state, tapPoint: this.tapPoint, tauS: this.tauS,
                 fHz: Float32Array.from(f), nEff, calibrated: !!this.micCal, micCalSha: this.micCal?.sha256 ?? null, coherenceLabel: PTF_COHERENCE_LABEL,
                 delayMs: this.lag ? this.lagAt(this.micNewest ?? 0) / this.fs * 1000 : null,
                 driftPpm: this.tracking && this.lag && this.track.length >= 3 ? this.lag.b * 1e6 : null,
                 clock: this.sameDevice ? 'same-device' : this.lag ? 'tracking' : null,
                 search: this.searchInfo ? { ...this.searchInfo } : null, warnings: [...this.warnings], discarded: this.discarded };
    const empty = !this.lag || this.wins.some((w) => w.disp.n === 0);
    let magDb = null, phaseDeg = null, coherence = null;
    if (!empty) {
      magDb = new Float32Array(G); phaseDeg = new Float32Array(G); coherence = new Float32Array(G);
      const byName = Object.fromEntries(this.wins.map((w) => [w.name, w]));
      for (let g = 0; g < G; g++) {
        const w = byName[windowFor(f[g])], oct = this.smoothing === 'live' ? ptfSmoothingOct(f[g]) : this.smoothing;
        const [k0, k1] = binWindow(f[g], oct, w.df, w.N / 2 + 1, 1, w.kLo, w.kHi);
        if (k1 < k0) { magDb[g] = NaN; phaseDeg[g] = NaN; coherence[g] = NaN; continue; }
        const s = this.bandSums(w, w.disp, k0, k1);
        magDb[g] = db10(s.h2) - (this.micCal ? calDbAt(this.micCal, f[g]) : 0); phaseDeg[g] = Math.atan2(s.im, s.re) * 180 / Math.PI;
        coherence[g] = biasCorrected(s.g2, w.disp.nEff);
      }
      if (nEff < 2) coherence = null;
    }
    const quality = this.hold.update(this.quality(), tS ?? (this.micNewest ?? 0) / this.fs);
    return { ...ev, magDb, phaseDeg, coherence, quality };
  }

  /** 1/3-octave snapshot from the 30 s average → quality.js (pure). */
  qualityBands() {
    const fc = this.thirds, G = fc.length, byName = Object.fromEntries(this.wins.map((w) => [w.name, w]));
    const magDb = new Float64Array(G).fill(NaN), coherence = new Float64Array(G).fill(NaN), nEff = new Float64Array(G);
    const progDb = new Float64Array(G).fill(-Infinity), micDb = new Float64Array(G).fill(-Infinity);
    for (let i = 0; i < G; i++) {
      const w = byName[windowFor(fc[i])], a = w.qual;
      nEff[i] = a.nEff;
      if (!this.lag || a.n === 0) continue;
      const k0 = Math.max(w.kLo, Math.ceil(fc[i] / Math.pow(2, 1 / 6) / w.df)), k1 = Math.min(w.kHi, Math.floor(fc[i] * Math.pow(2, 1 / 6) / w.df));
      if (k1 < k0) continue;
      const s = this.bandSums(w, a, k0, k1), scale = 2 / (w.N * hann(w.N).s2);
      const cal = this.micCal ? calDbAt(this.micCal, fc[i]) : 0;             // the same cal'd domain as the display magDb (D-016)
      magDb[i] = db10(s.h2) - cal;
      coherence[i] = biasCorrected(s.g2, a.nEff);
      progDb[i] = db10(s.xx * scale); micDb[i] = db10(s.yy * scale);   // raw dBFS band powers (frameSpectrum scaling)
    }
    return { fHz: fc, magDb, coherence, nEff, progDb, micDb };
  }

  quality() {
    const b = this.qualityBands(), amb = this.ambient?.() ?? null;
    const ambientDb = amb ? Float64Array.from(b.fHz, (f) => { const i = nearest(amb.fHz, f); return i >= 0 && Math.abs(Math.log2(amb.fHz[i] / f)) < 0.05 ? amb.dbfs[i] : NaN; }) : null;
    const state = this.state === 'collecting' || this.state === 'ok' ? 'ok' : this.state;
    return liveQuality({ ...b, ambientDb, compare: this.compare, state, programmeOpen: this.progNewest !== null });
  }
}

function biasCorrected(raw, N) { return N < 2 ? NaN : Math.max(0, Math.min(1, (N * raw - 1) / (N - 1))); }
function median(v) { const s = [...v].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]); }
function nearest(F, f) { let bi = -1, bd = Infinity; for (let i = 0; i < F.length; i++) { const d = Math.abs(Math.log(F[i] / f)); if (d < bd) { bd = d; bi = i; } } return bi; }
function checkSmoothing(s) {
  if (!(s === 'live' || (typeof s === 'number' && s >= 1 / 48 - 1e-12 && s <= 1 / 3 + 1e-12)))
    throw Object.assign(new Error('tf: smoothing must be "live" or 1/3…1/48 octave'), { code: 'tf-options' });
}

// engine-spec §14 E-104/E-105, architecture §3.3a: the STORED continuous take → the analysis result toMeasurement() maps
// to an ordinary Measurement (plan.method 'cont'). Additive: the Hadamard path (analysis.js) is unchanged.
//  1. Pass 1: the continuous estimator over the whole recording (the live machinery: arrivals, D_shift, the lag track).
//  2. ε = the line fit over the whole take's reliable lags (after the last repaired slip); the ORIGINAL recording is
//     resampled once (E-27), with the E-28 residual check (re-fit on y′, resample the original with ε + ε_res, ≤ 2 ×).
//  3. Every complete steady-state period p = 1 … P on y′ (non-overlapping L-windows from the first valid window): per
//     output H_c,p (E-103), and E-35 with B := P — H̄_c, σ² (P ≥ 2), N̄ = σ²/P; IR, timing, quality as the Hadamard path.
// Quality findings are notes (warnings) only: nothing here makes a take unverified or invalid except no signal at all.
// Pure; Node and the engine worker.

import { irfft } from '../dsp/fft.js';
import { lineFit } from '../dsp/stats.js';
import { resampleDrift, kernelForRate, interpAt, HALF_WIDTH } from '../dsp/resample.js';
import { AnalysisError, NO_SIGNAL_MESSAGE, ENGINE_VERSION, taper, irTiming, bandQuality, gradeFor, blockLags, lagSpreadOf, USEFUL_BAND_BY_KIND, _internal } from '../analysis.js';
import { ContEstimator, CONT_LAG_MIN_RHO } from './estimator.js';
import { contSequence, contPeriod, contHop, CONT_BAND_HZ } from './stimulus.js';

const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));
const db20 = (x) => 20 * Math.log10(Math.max(x, 1e-300));
export const CONT_LAG_RELIABLE_FRACTION = 0.8;   // E-104: below it → the note 'lag-unreliable' (never unverified, v1.139)

/** §3.3a plan (method 'cont') → the engine's continuous plan (buildContPlan form). */
export function contPlanOfMeasurement(mp) {
  const fs = mp.sampleRate, channels = [...mp.channels].sort((a, b) => a.slot - b.slot);
  const seq = contSequence({ L: mp.periodSamples, fs, hps: channels.map((c) => c.stimulusHpHz ?? null) });
  if (seq.seed !== mp.seed) throw new AnalysisError('internal', `cont: the plan's seed ${mp.seed} does not regenerate (${seq.seed})`);
  return Object.freeze({ kind: 'cont', sampleRate: fs, L: mp.periodSamples, delta: mp.slotSamples, hop: contHop(mp.periodSamples, fs), tPreS: mp.tPreS,
    seed: seq.seed, rotation: seq.rotation,
    channels: Object.freeze(channels.map((c) => Object.freeze({ out: c.out, kind: c.kind, levelDbfsRms: mp.levelDbfsRms + (c.trimDb ?? 0), stimulusHpHz: c.stimulusHpHz ?? null, slot: c.slot,
                                                                ...(c.driverId ? { driverId: c.driverId } : {}) }))) });
}

/**
 * The §3.3a plan of a continuous take from the engine plan and the session's names: roles per output, the timing
 * reference, the pre-roll. levelDbfsRms = the loudest output, trimDb = each output's level below it.
 */
export function measurementPlanOfCont(plan, { roles = {}, timingRefOut = null, tPrerollS = 0.5, tFadeS = 0.05, driverIds = {} } = {}) {
  const top = Math.max(...plan.channels.map((c) => c.levelDbfsRms));
  const ref = timingRefOut ?? plan.channels.find((c) => c.kind === 'main')?.out ?? plan.channels[0].out;
  const v2 = plan.channels.some((c) => c.stimulusHpHz != null);
  return { method: 'cont', sampleRate: plan.sampleRate, stimulusVersion: v2 ? 2 : 1, periodSamples: plan.L, slotSamples: plan.delta, seed: plan.seed,
           stimulusBandHz: [...CONT_BAND_HZ], validBandHz: [20, 20000], levelDbfsRms: top,
           channels: plan.channels.map((c) => ({ out: c.out, role: roles[c.out] ?? `out ${c.out + 1}`, kind: c.kind, slot: c.slot,
                                                 ...(c.levelDbfsRms < top ? { trimDb: c.levelDbfsRms - top } : {}),
                                                 ...(c.stimulusHpHz != null ? { stimulusHpHz: c.stimulusHpHz } : {}),
                                                 ...(driverIds[c.out] ?? c.driverId ? { driverId: driverIds[c.out] ?? c.driverId } : {}) })),
           timingRef: { out: ref }, tPrerollS, tPreS: plan.tPreS, tFadeS };
}

/** Run the continuous estimator over a whole recording; → the estimator (arrivals, D_shift, lag log, slips). */
// worker-ui's page run: finish() waited 19.6 s for a 16 s take — the two lag-track passes ran the live estimator (hop
// 1024, every output's slots). The track needs only the combined response's lag: a 4× coarser hop, no slots
export const CONT_TAKE_TRACK_HOP = 4096;
function track(y, plan, P0, chunk = 1 << 15) {
  const est = new ContEstimator({ plan, startFrame: P0, averaging: 'inf', hop: Math.max(plan.hop, CONT_TAKE_TRACK_HOP), lagOnly: true, storedTake: true });
  for (let o = 0; o < y.length; o += chunk) est.push(o, Float32Array.from(y.subarray(o, Math.min(y.length, o + chunk))));
  return est;
}

/** The whole take's ε (the line over the reliable lags after the last repaired slip; slope = −drift, live/tf.js convention). */
function takeSlope(est) {
  const from = est.slips.length ? est.slips[est.slips.length - 1] : -Infinity;
  const pts = est.lagLog.filter((q) => q.used && q.tc > from);
  if (pts.length < 3) return { b: est.model.b, n: pts.length };
  const f = lineFit(pts.map((q) => q.tc - pts[0].tc), pts.map((q) => q.lag));
  return { b: f.b, n: pts.length };
}

/** E-104 (the AE): a clock slip is a whole number of samples; a measured step within ±0.2 of an integer is that integer. */
export const CONT_SLIP_INTEGER_TOL = 0.2;
/**
 * E-104 (the AE, 2026-12-27): the take's lag model with its repaired slips — one common slope ε over EVERY segment (an
 * offset per segment; the whole take's lags, not only those after the last slip; each segment's lags are only consistent
 * within it). Segments are split at the slips' tc; the first one (it holds the take's r = 0, E-27) is the reference, so the
 * stored arrival times keep the live delay's axis (BUG-137). Without a slip → takeSlope exactly (bit-identical).
 * → { b, bounds: [tc…], offsets } (offsets filled by slipOffsets).
 */
export function takeLagModel(est, { L = est.L, hop = est.hop } = {}) {
  if (!est.slips.length) return { b: takeSlope(est).b, bounds: [], offsets: [0] };
  const S = est.slips, segOf = (t) => { let k = 0; while (k < S.length && t >= S[k]) k++; return k; };
  // a lag whose window can hold the slip is part old, part new delay (below the slip threshold it was still used): the
  // slip lies in [tc − L/2 − 2·hop, tc + L/2], so every window centre within L/2 of that is left out of the fit
  const near = (t) => S.some((tc) => t > tc - L - 2 * hop && t < tc + L);
  const groups = S.map(() => []).concat([[]]);
  for (const q of est.lagLog) if (q.used && Number.isFinite(q.lag) && !near(q.tc)) groups[segOf(q.tc)].push(q);
  let sxy = 0, sxx = 0;
  const means = groups.map((g) => { if (!g.length) return null; let mt = 0, my = 0; for (const q of g) { mt += q.tc; my += q.lag; } return { mt: mt / g.length, my: my / g.length }; });
  groups.forEach((g, k) => { const m = means[k]; if (!m) return; for (const q of g) { sxy += (q.tc - m.mt) * (q.lag - m.my); sxx += (q.tc - m.mt) ** 2; } });
  const b = sxx > 0 ? sxy / sxx : est.model.b;
  return { b, bounds: [...S], offsets: [0, ...S.map(() => 0)] };   // the steps: slipOffsets (from the data)
}

/**
 * E-104 (the AE): the step at each slip, measured from the take itself. The lag log can't give it: after a repair the
 * estimator's lag reference is rebuilt from windows read with the step as first measured (part of a straddling window),
 * so the lags after it are relative to a new reference. Here: the recording resampled with ε only; the mean combined
 * response of the slip-free periods on each side; the delay between consecutive segments' means (the cross-spectrum's
 * integer peak + its phase slope, as the lag track measures). A whole sample within ±0.2 → that integer (a real slip).
 * → cumulative offsets [0, A1, …] in samples (the first segment, which holds r = 0, is the reference).
 */
function slipOffsets(y1, starts, bounds, est, L) {
  const K = L / 2 + 1, kLo = est.kLo, kHi = est.kHi, segOf = (s) => { let k = 0; while (k < bounds.length && s >= bounds[k]) k++; return k; };
  const sums = bounds.map(() => null).concat([null]);
  for (const s of starts) {
    const { Hr, Hi } = est.combinedOf(Float64Array.from(y1.subarray(s, s + L)), s), k = segOf(s);
    const acc = (sums[k] ??= { re: new Float64Array(K), im: new Float64Array(K), n: 0 });
    for (let j = kLo; j <= kHi; j++) { acc.re[j] += Hr[j]; acc.im[j] += Hi[j]; }
    acc.n++;
  }
  const delay = (A, B) => {                                            // B's delay relative to A (samples)
    const Cr = new Float64Array(K), Ci = new Float64Array(K);
    for (let j = kLo; j <= kHi; j++) { Cr[j] = B.re[j] * A.re[j] + B.im[j] * A.im[j]; Ci[j] = B.im[j] * A.re[j] - B.re[j] * A.im[j]; }   // B · conj(A)
    const r = irfft(Cr, Ci, L); let m = 0, best = -Infinity;
    for (let i = -64; i <= 64; i++) { const v = r[(i + L) % L]; if (v > best) { best = v; m = i; } }
    let num = 0, den = 0;
    for (let j = kLo; j <= kHi; j++) {
      const ph = 2 * Math.PI * ((j * m) % L) / L, c = Math.cos(ph), sn = Math.sin(ph), re = Cr[j] * c - Ci[j] * sn, im = Cr[j] * sn + Ci[j] * c, w = Math.hypot(re, im);
      if (w > 0) { num += w * j * Math.atan2(im, re); den += w * j * j; }
    }
    return m + (den > 0 ? -(num / den) * L / (2 * Math.PI) : 0);
  };
  // the AD (review of 4bf861a): never a guessed step. A segment WITHOUT slip-free periods (two slips close together, a slip
  // near the end) uses none of its periods, so its own offset doesn't matter: each segment that HAS periods is measured
  // against the previous one that has (two close slips → their combined step, each slip counted once). Only if the reference
  // segment 0 (r = 0) has none, the later segments can't be tied to the take's time axis: their steps stay unmeasured
  // (null), the take keeps them on the first measured segment's axis, and cont.slipStepUnmeasured says so.
  const offsets = [0], steps = bounds.map(() => null);
  let prev = sums[0] ? 0 : null, unmeasured = !sums[0];
  for (let k = 1; k < sums.length; k++) {
    if (!sums[k]) { offsets.push(offsets[k - 1]); continue; }            // no period of its own: unused
    if (prev === null) { offsets.push(0); prev = k; continue; }        // the first measured segment (segment 0 had none)
    let d = delay(sums[prev], sums[k]);
    if (Math.abs(d - Math.round(d)) <= CONT_SLIP_INTEGER_TOL) d = Math.round(d);
    offsets.push(offsets[prev] + d);
    if (k - prev === 1) steps[k - 1] = d;                              // one slip between them: its own step
    prev = k;
  }
  return { offsets, steps, unmeasured };
}

/**
 * resampleDrift with a stepped lag (E-104/E-51): sample i of segment k (bounds[k−1] ≤ i < bounds[k]) is read at
 * origin + (i − origin)(1 + ε) + offsets[k]. One segment (no slip) → resampleDrift itself.
 */
function resampleStepped(y, eps, origin, kernel, bounds, offsets) {
  if (!bounds.length) return resampleDrift(y, eps, origin, kernel);
  const n = y.length, out = new Float64Array(n), ratio = 1 + eps, hw = kernel?.halfWidth ?? HALF_WIDTH;
  for (let i = 0, k = 0; i < n; i++) {
    while (k < bounds.length && i >= bounds[k]) k++;
    const t = origin + (i - origin) * ratio + offsets[k];
    if (t <= -hw || t >= n + hw) continue;
    out[i] = interpAt(y, t, kernel);
  }
  return out;
}

/**
 * analyseCont(recording, plan (§3.3a), opts) → the internal analysis result (the shape analyse() returns, plus `cont`).
 * recording index 0 = r = −preroll (the take's first content sample at round(tPrerollS·fs)).
 */
export function analyseCont(recording, mplan, opts = {}) {
  const plan = contPlanOfMeasurement(mplan), fs = plan.sampleRate, L = plan.L, D = plan.delta;
  const P0 = Math.round(mplan.tPrerollS * fs), F = Math.round((mplan.tFadeS ?? 0.05) * fs), kernel = kernelForRate(fs);
  const check = () => { if (opts.signal?.aborted) throw new AnalysisError('aborted', 'analysis cancelled'); };
  const progress = opts.onProgress ?? (() => {});
  const warnings = [];
  if (recording.length < P0 + 2 * L + F) throw new AnalysisError('recording-too-short', `a continuous take needs at least two periods (${(2 * L / fs).toFixed(1)} s) after the pre-roll`);
  let peak = 0; for (let i = 0; i < recording.length; i++) { const a = Math.abs(recording[i]); if (a > peak) peak = a; }
  if (peak >= 0.99) warnings.push('input-clipping');                   // E-18 / audit set: kept and flagged
  // ---- pass 1: the lag track over the original recording
  progress({ phase: 'analysing', pass: 1 });
  const e1 = track(recording, plan, P0);
  if (e1.dShift === null) throw new AnalysisError('no-signal', NO_SIGNAL_MESSAGE);
  const logged = e1.lagLog.length, reliable = e1.lagLog.filter((q) => q.used && q.rho >= CONT_LAG_MIN_RHO).length;
  const lagReliableFraction = logged ? reliable / logged : 0;
  if (lagReliableFraction < CONT_LAG_RELIABLE_FRACTION) warnings.push('lag-unreliable');
  if (e1.slips.length) warnings.push('clock-slip-repaired');
  // ---- pass 2: resample the original by ε (+ E-28 residual, ≤ 2 ×)
  check(); progress({ phase: 'analysing', pass: 2 });
  // the periods: non-overlapping L-windows from the first steady-state window to the fade-out
  const valid = e1.arrivals.filter((a) => a.valid), Dmax = Math.max(...valid.map((a) => a.lagSamples));
  const first = P0 + F + Dmax + D, last = recording.length - F;            // content fade-in … the end of the recording
  // E-104 (the AE): a period that overlaps a repaired slip is not used — conservatively every [s, s + L) touching
  // [tc − L/2 − 2·hop, tc + L/2] (the slip lies there; no sample-exact location needed; at most 1–2 periods per slip)
  const trackHop = Math.max(plan.hop, CONT_TAKE_TRACK_HOP);
  const est = new ContEstimator({ plan, startFrame: P0, averaging: 'inf' });
  est.dShift = e1.dShift; est.arrivals = e1.arrivals;
  // E-104 (the AE): the lag model with its repaired slips — one ε over the whole take; the step at each slip measured from
  // the data (slipOffsets); none: exactly as before
  let bounds = [...e1.slips], starts = [], candidates = 0, offsets = [0], slipSteps = null, slipStepUnmeasured = false;
  let eps = takeLagModel(e1, { L, hop: trackHop }).b;
  const plan2 = () => {                                                 // the periods and the steps for the current slips
    const zones = bounds.map((tc) => [tc - L / 2 - 2 * trackHop, tc + L / 2]);
    starts = []; candidates = 0;
    for (let s = first; s + L <= last; s += L) { candidates++; if (!zones.some(([za, zb]) => s < zb && s + L > za)) starts.push(s); }
    offsets = [0]; slipSteps = null; slipStepUnmeasured = false;
    if (bounds.length && !opts.testHooks?.disableDriftCorrection) {
      const so = slipOffsets(resampleDrift(recording, eps, P0, kernel), starts, bounds, est, L);
      offsets = so.offsets; slipSteps = so.steps; slipStepUnmeasured = so.unmeasured;   // recorded in cont (the AD); never a block
    }
  };
  plan2();
  let epsRes = 0, iterations = 0, slipRounds = 0, y = recording;
  if (!opts.testHooks?.disableDriftCorrection) for (;;) {
    y = resampleStepped(recording, eps, P0, kernel, bounds, offsets);
    const tr = track(y, plan, P0);
    // the AD (two slips about a period apart): after a repair the lag track needs 10 fresh lags before it can see another
    // slip, so a second one close behind is missed in pass 1. In the take aligned at the known slips it has a clean run of
    // lags before it: a slip found HERE joins the bounds (not within L of a known one), and ε and the steps are re-measured
    const fresh = tr.slips.filter((tc) => !bounds.some((b0) => Math.abs(b0 - tc) < L));
    if (fresh.length && slipRounds < 2) {
      bounds = [...bounds, ...fresh].sort((p, q) => p - q); slipRounds++;
      e1.slips.splice(0, e1.slips.length, ...bounds);                   // the take's record of its slips
      eps = takeLagModel(e1, { L, hop: trackHop }).b;
      plan2(); check(); continue;
    }
    epsRes = takeSlope(tr).b;
    if (Math.abs(epsRes) <= 0.001e-6 || iterations >= 2) break;
    eps += epsRes; iterations++;
    check();
  }
  if (bounds.length && !warnings.includes('clock-slip-repaired')) warnings.push('clock-slip-repaired');   // a slip found in pass 2 too
  if (Math.abs(epsRes) > 0.02e-6) warnings.push('drift-residual-high');
  check(); progress({ phase: 'analysing', pass: 3 });
  const per = starts.map((s) => est.slots(...Object.values(est.combinedOf(Float64Array.from(y.subarray(s, s + L)), s))));
  const P = per.length;
  if (!P) throw new AnalysisError('recording-too-short', 'no complete steady-state period in the take');
  // ambient (E-39 analogue): the pre-roll read through the same pipeline, per output, in N̄ units
  const ambW = Math.min(L, P0), ambY = new Float64Array(L);
  if (ambW > 0) ambY.set(recording.subarray(P0 - ambW, P0));
  const amb = ambW > 0 ? est.slots(...Object.values(est.combinedOf(ambY, P0 - ambW))) : null;
  const ambScale = ambW > 0 ? L / ambW : 0;
  let ambSS = 0; for (let i = Math.max(0, P0 - ambW); i < P0; i++) ambSS += recording[i] ** 2;
  const ambientDbfs = ambW > 0 ? db10(ambSS / ambW) : -Infinity;
  const Ns = est.Ns, K = Ns / 2 + 1, seq = contSequence({ L, fs, hps: plan.channels.map((c) => c.stimulusHpHz) });
  const channels = plan.channels.map((pc, ci) => {
    const o = est.outs[ci], mc = mplan.channels.find((c) => c.out === pc.out);
    const hRe = new Float64Array(K), hIm = new Float64Array(K);
    for (const p of per) for (let k = o.k0; k <= o.k1; k++) { hRe[k] += p[ci].re[k] / P; hIm[k] += p[ci].im[k] / P; }
    let sigma2 = null;
    if (P >= 2) { sigma2 = new Float64Array(K); for (const p of per) for (let k = o.k0; k <= o.k1; k++) sigma2[k] += ((p[ci].re[k] - hRe[k]) ** 2 + (p[ci].im[k] - hIm[k]) ** 2) / (P - 1); }
    const ambientNoise = new Float64Array(K);
    if (amb) for (let k = o.k0; k <= o.k1; k++) ambientNoise[k] = (amb[ci].re[k] ** 2 + amb[ci].im[k] ** 2) * ambScale / P;
    // IR (E-32 analogue): H̄ × the band taper on the slot grid; ir[i] ↔ (D_shift + i)/fs
    const tr = new Float64Array(K), ti = new Float64Array(K);
    for (let k = o.k0; k <= o.k1; k++) { const w = taper(k * fs / Ns, mplan.stimulusBandHz, mplan.validBandHz); tr[k] = hRe[k] * w; ti[k] = hIm[k] * w; }
    const ir = irfft(tr, ti, Ns);
    const tm = irTiming(ir, fs, { re: tr, im: ti, kLo: o.k0, kHi: o.k1 });
    let quality = null, lagPerBlock = new Float32Array(P).fill(NaN), spread = null;
    if (sigma2) {
      const Nbar = new Float64Array(K), Shat = new Float64Array(K), H2 = new Float64Array(K);
      for (let k = o.k0; k <= o.k1; k++) { Nbar[k] = sigma2[k] / P; H2[k] = hRe[k] ** 2 + hIm[k] ** 2; Shat[k] = Math.max(H2[k] - Nbar[k], 0); }
      let usefulBandHz = USEFUL_BAND_BY_KIND[pc.kind] ?? _internal.autoUsefulBand(Shat, Ns, fs);
      if (pc.stimulusHpHz) usefulBandHz = [Math.max(usefulBandHz[0], pc.stimulusHpHz / 1.5), usefulBandHz[1]];
      const q = bandQuality(H2, Nbar, usefulBandHz, Ns, fs);
      lagPerBlock = blockLags(per.map((p) => p[ci]), hRe, hIm, Shat, Nbar, usefulBandHz, o.k0, o.k1, Ns, fs);
      spread = lagSpreadOf(lagPerBlock);
      let vs = 0; for (let k = o.k0; k <= o.k1; k++) { const w = taper(k * fs / Ns, mplan.stimulusBandHz, mplan.validBandHz); vs += 2 * sigma2[k] * w * w; }
      const meanVar = vs / (Ns * Ns);
      const caps = [];
      if (spread !== null && spread > (pc.kind === 'sub' ? 2 : 0.5)) caps.push('ok');
      if (Math.abs(eps) > 100e-6 || Math.abs(epsRes) > 0.1e-6) caps.push('ok');
      if (db20(peak) >= -1) caps.push('weak');
      quality = { usefulBandHz, q10Db: q.q10Db, q50Db: q.q50Db, coverage: q.coverage, irPeakToNoiseDb: meanVar > 0 ? db20(tm.peakAbs / Math.sqrt(meanVar / P)) : 300,
                  grade: gradeFor(q.q10Db, caps), arrival: e1.arrivals[ci].valid ? 'found' : 'no-signal', arrivalPeakToRmsDb: e1.arrivals[ci].peakToRmsDb };
    }
    const period = contPeriod(seq, pc.stimulusHpHz, pc.levelDbfsRms);
    let ss = 0, pk = 0; for (let i = 0; i < L; i++) { ss += period[i] ** 2; pk = Math.max(pk, Math.abs(period[i])); }
    const n50 = Math.round(0.05 * fs); let et = 0; for (let i = D - n50; i < D; i++) et += ir[i] ** 2;
    return {
      out: pc.out, role: mc.role, kind: pc.kind, row: null, slot: pc.slot,
      ir: Float32Array.from(ir), irF64: ir, hRe, hIm, sigma2, ambientNoise, noiseSource: sigma2 ? 'periods' : null, blocks: P,
      peakIdx: tm.peakIdx, onsetIdx: tm.onsetIdx, ambiguous: tm.ambiguous, peakAbs: tm.peakAbs, polarity: tm.polarity, polarityConfidence: tm.polarityConfidence,
      lagPerBlockSamples: Float32Array.from(lagPerBlock), lagSpreadSamples: spread, quality,
      tailDb: tm.peakAbs > 0 ? db10(et / n50 / (tm.peakAbs ** 2)) : null,
      stimulus: { out: pc.out, seed: seq.seed, seedRequested: 4242, rotation: seq.rotation, levelDbfsRms: db10(ss / L), levelRequestedDbfsRms: pc.levelDbfsRms, crestDb: db20(pk / Math.sqrt(ss / L)) },
    };
  });
  for (const ch of channels) if (ch.quality?.arrival === 'no-signal' && !warnings.includes('channel-low-level')) warnings.push('channel-low-level');
  for (const ch of channels) if (ch.ambiguous && !warnings.includes('arrival-ambiguous')) warnings.push('arrival-ambiguous');
  progress({ phase: 'analysing', pass: 'done' });
  return {
    engineVersion: ENGINE_VERSION, warnings, errors: [],
    dEnvSamples: 0, dShiftSamples: e1.dShift, ambientDbfs, peakDbfs: db20(peak), micSnrDb: null,
    verification: 'verified', verificationReasons: [], slipStat: null,
    driftPpm: eps * 1e6, residualDriftPpm: epsRes * 1e6, driftIterations: iterations,
    driftPerChannel: plan.channels.map((c) => ({ out: c.out, ppm: eps * 1e6, rhoSamples: null, valid: true })),
    stimulus: channels.map((c) => c.stimulus), spareRows: [], kLo: est.kLo, kHi: est.kHi, L, fs, channels,
    cont: { periods: P, slotSamples: D, hopSamples: plan.hop, tailDbByOut: Object.fromEntries(channels.map((c) => [c.out, c.tailDb])),
            lagReliableFraction, slipsRepaired: e1.slips.length,
            ...(e1.slips.length ? { slipStepsSamples: slipSteps ?? bounds.map(() => null), slipPeriodsDropped: candidates - starts.length, slipStepUnmeasured } : {}) },
  };
}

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
import { resampleDrift, kernelForRate } from '../dsp/resample.js';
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
  let eps = takeSlope(e1).b, epsRes = 0, iterations = 0, y = recording;
  if (!opts.testHooks?.disableDriftCorrection) for (;;) {
    y = resampleDrift(recording, eps, P0, kernel);
    const r = takeSlope(track(y, plan, P0));
    epsRes = r.b;
    if (Math.abs(epsRes) <= 0.001e-6 || iterations >= 2) break;
    eps += epsRes; iterations++;
    check();
  }
  if (Math.abs(epsRes) > 0.02e-6) warnings.push('drift-residual-high');
  // ---- the periods: non-overlapping L-windows from the first steady-state window to the fade-out
  check(); progress({ phase: 'analysing', pass: 3 });
  const valid = e1.arrivals.filter((a) => a.valid), Dmax = Math.max(...valid.map((a) => a.lagSamples));
  const first = P0 + F + Dmax + D, last = recording.length - F;            // content fade-in … the end of the recording
  const starts = []; for (let s = first; s + L <= last; s += L) starts.push(s);
  const est = new ContEstimator({ plan, startFrame: P0, averaging: 'inf' });
  est.dShift = e1.dShift; est.arrivals = e1.arrivals;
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
            lagReliableFraction, slipsRepaired: e1.slips.length },
  };
}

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
 * → { b, bounds: [tc…] } — the slope for the drift; the slips' places and steps come from slipScan (on the take itself).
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
  return { b, bounds: [...S], offsets: [0, ...S.map(() => 0)] };   // places and steps: slipScan (from the data)
}

/** B's delay relative to A in samples (the cross-spectrum's integer peak + its phase slope, as the lag track measures). */
function crossDelay(A, B, kLo, kHi, L) {
  const K = L / 2 + 1, Cr = new Float64Array(K), Ci = new Float64Array(K);
  for (let j = kLo; j <= kHi; j++) { Cr[j] = B.re[j] * A.re[j] + B.im[j] * A.im[j]; Ci[j] = B.im[j] * A.re[j] - B.re[j] * A.im[j]; }   // B · conj(A)
  const r = irfft(Cr, Ci, L); let m = 0, best = -Infinity;
  for (let i = -64; i <= 64; i++) { const v = r[(i + L) % L]; if (v > best) { best = v; m = i; } }
  let num = 0, den = 0;
  for (let j = kLo; j <= kHi; j++) {
    const ph = 2 * Math.PI * ((j * m) % L) / L, c = Math.cos(ph), sn = Math.sin(ph), re = Cr[j] * c - Ci[j] * sn, im = Cr[j] * sn + Ci[j] * c, w = Math.hypot(re, im);
    if (w > 0) { num += w * j * Math.atan2(im, re); den += w * j * j; }
  }
  return m + (den > 0 ? -(num / den) * L / (2 * Math.PI) : 0);
}
export const CONT_SLIP_SCAN_DIVISIONS = 8;   // the delay scan's hop: L / 8
const CONT_SLIP_PURE_TOL = 0.05;             // samples: a window without a slip inside has the delay of the one a hop before

/**
 * E-104 (the AE; the AD's review): where the take's slips are, and their steps — measured on the take itself. The lag
 * track can't be trusted for this: after a repair it rebuilds its reference from windows read with the step as first
 * seen, and it can't place a second slip within ~3.6 s of a repair (it needs 10 fresh lags). Here, on the take resampled
 * by ε only: the delay of every window (hop L/8) against ONE fixed reference (the first period). A slip shows as a ramp
 * one window long between two flat plateaus; a window is "pure" (no slip inside) when its delay equals the previous one's
 * (±0.05). Consecutive pure windows form a plateau; between two plateaus whose levels differ by > 0.3 samples lies a slip
 * (two slips closer than a window merge into one step — each counted once, the periods between dropped). The step is the
 * level difference (a whole sample within ±0.2: a real slip); the slip lies between the last pure window before and the
 * first after, and every period overlapping that zone is dropped. If a slip precedes the first pure window (the take's
 * first period isn't clean), the steps can't be tied to r = 0: unmeasured (the AD: said so, never guessed).
 * → { bounds, zones, offsets: [0, A1…], steps, unmeasured }.
 */
export function slipScan(y1, est, first, last, L, debug = null) {   // exported for its test
  const hop = L / CONT_SLIP_SCAN_DIVISIONS, kLo = est.kLo, kHi = est.kHi, K = L / 2 + 1;
  const H = (s) => { const { Hr, Hi } = est.combinedOf(Float64Array.from(y1.subarray(s, s + L)), s); const re = new Float64Array(K), im = new Float64Array(K);
    for (let j = kLo; j <= kHi; j++) { re[j] = Hr[j]; im[j] = Hi[j]; } return { re, im }; };
  const ref = H(first), d = [];
  for (let s = first; s + L <= last; s += hop) d.push({ s, v: s === first ? 0 : crossDelay(ref, H(s), kLo, kHi, L) });
  const plateaus = [];                                                  // runs of pure windows: { from, to (window starts), level }
  for (let i = 0; i < d.length; i++) {
    const pure = i > 0 && Math.abs(d[i].v - d[i - 1].v) <= CONT_SLIP_PURE_TOL;
    const cur = plateaus[plateaus.length - 1];
    if (pure && cur && cur.to === d[i - 1].s) { cur.to = d[i].s; cur.sum += d[i].v; cur.n++; cur.vs.push(d[i].v); }
    else if (pure) plateaus.push({ from: d[i - 1].s, to: d[i].s, sum: d[i - 1].v + d[i].v, n: 2, vs: [d[i - 1].v, d[i].v] });
  }
  for (const p of plateaus) p.level = p.sum / p.n;
  if (debug) { debug.d = d.map((x) => [x.s, +x.v.toFixed(3)]); debug.plateaus = plateaus.map((p) => ({ ...p })); }
  // a window holding part of a slip measures a delay that isn't linear in the shifted fraction (it flattens mid-ramp), so
  // two such windows can look pure: a real plateau is at a whole-sample level against the reference (whole-sample slips),
  // or long (≥ 3 windows: a non-integer step, e.g. a mic move, still holds still for longer than a ramp's middle)
  for (let k = plateaus.length - 1; k >= 0; k--) {
    const p = plateaus[k];
    if (!(Math.abs(p.level - Math.round(p.level)) <= CONT_SLIP_INTEGER_TOL || p.n >= 3)) plateaus.splice(k, 1);
  }
  const bounds = [], zones = [], offsets = [0], steps = [];
  for (let k = 1; k < plateaus.length; k++) {
    const A = plateaus[k - 1], B = plateaus[k];
    // the AE: the step LOCALLY — A's last ≤ 3 pure windows against B's first ≤ 3 — not the plateau means: a residual ε
    // error in the ε-only resampling enters a mean-based step as ε × the distance between the plateau centres (minutes on a
    // long take); a few windows either side of the slip keep it out, still against the one fixed reference
    const tail = A.vs.slice(-3), head = B.vs.slice(0, 3);
    let step = head.reduce((x, y) => x + y, 0) / head.length - tail.reduce((x, y) => x + y, 0) / tail.length;
    if (!(Math.abs(step) > 0.3)) { B.sum += A.sum; B.n += A.n; B.level = (B.sum) / B.n; B.from = A.from; B.vs = A.vs.concat(B.vs); continue; }   // no slip between them
    if (Math.abs(step - Math.round(step)) <= CONT_SLIP_INTEGER_TOL) step = Math.round(step);
    const z0 = A.to + L, z1 = B.from;                                   // the slip lies in [A's last window end, B's first window start]
    zones.push([z0 - hop, z1 + hop]); bounds.push((z0 + z1) / 2); steps.push(step);
    offsets.push(offsets[offsets.length - 1] + step);
  }
  const unmeasured = !plateaus.length || plateaus[0].from > first;      // no clean first period: the r = 0 tie is unknown
  return { bounds, zones, offsets, steps, unmeasured };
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
  if (e1.slips.length && opts.testHooks?.disableDriftCorrection) warnings.push('clock-slip-repaired');   // no scan without the drift pass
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
  // the data (slipScan); none: exactly as before
  let bounds = [], zones = [], starts = [], candidates = 0, offsets = [0], slipSteps = null, slipStepUnmeasured = false;
  let eps = takeLagModel(e1, { L, hop: trackHop }).b;
  const choose = () => {
    starts = []; candidates = 0;
    for (let s = first; s + L <= last; s += L) { candidates++; if (!zones.some(([za, zb]) => s < zb && s + L > za)) starts.push(s); }
  };
  // a slip seen by pass 1 triggers the scan on the take itself (its places and steps); none: exactly as before
  if (e1.slips.length && !opts.testHooks?.disableDriftCorrection) {
    // ε from the lag log stays as fitted on the estimator's own segments (its lags are consistent only between ITS resets;
    // refitting on the scan's places would mix them); pass 2's residual iterations below refine it on the aligned take
    const sc = slipScan(resampleDrift(recording, eps, P0, kernel), est, first, last, L);
    ({ bounds, zones, offsets } = sc); slipSteps = sc.steps; slipStepUnmeasured = sc.unmeasured;
  }
  choose();
  let epsRes = 0, iterations = 0, y = recording;
  if (!opts.testHooks?.disableDriftCorrection) for (;;) {
    y = resampleStepped(recording, eps, P0, kernel, bounds, offsets);
    epsRes = takeSlope(track(y, plan, P0)).b;
    if (Math.abs(epsRes) <= 0.001e-6 || iterations >= 2) break;
    eps += epsRes; iterations++;
    check();
  }
  if (bounds.length && !warnings.includes('clock-slip-repaired')) warnings.push('clock-slip-repaired');   // what the scan found and repaired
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
            lagReliableFraction, slipsRepaired: bounds.length,
            ...(e1.slips.length ? { slipStepsSamples: slipSteps ?? [], slipPeriodsDropped: candidates - starts.length, slipStepUnmeasured, slipsSeenByTrack: e1.slips.length } : {}) },
  };
}

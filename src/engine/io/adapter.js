// AudioAdapter interface (JSDoc) + SafetyGovernor + program builders (architecture §3.1, engine-spec §1.4,
// D-007/D-011/D-014/D-026, AD SP-1…SP-6). Pure: no WebAudio here; every adapter calls governor.check() before it
// schedules anything.
//
// @interface AudioAdapter
// { kind: 'webaudio'|'sim', listDevices(), open({ outputId, inputId }), close(), play(program, { startFrame }) → Playback,
//   capture(startFrame, nFrames, port) → Capture, meter(cb) → unsubscribe, stopAll(), on(event, cb) → unsubscribe,
//   nowFrame() → current output frame, governor, openInfo }
// Program  = { signalType: 'pink'|'multinoise', buffers: Map<out, Float32Array> (level IN the buffer, E-03.7),
//              levelDbfsRms: { [out]: dB } (declared), periodSamples, fade, playFrames, loop: false, maxDurationS,
//              provenance: { kind: 'plan', plan } | { kind: 'pink', out, levelDbfsRms, durationS, seed } }
// Playback = { startFrame, durationFrames, stop(), done: Promise<'ended'|'stopped'|'error'> }
//
// The governor never trusts the program (SP-2/SP-3): it re-validates the provenance under its own policy, REGENERATES
// the program with the engine's generator and requires every buffer to be bit-identical; fade, length and level are
// then checked on the regenerated values (fade exactly 50 ms, sliding-window RMS, crest-limited peak).

import { SafetyError } from './safety-error.js';
import { tEvent } from '../telemetry-bus.js';
import { WATCHDOG_RMS_ABS_DBFS } from './watchdog.js';
import { STRICT_POLICY, isPolicy } from './safety-policy.js';
import { buildProgram, channelPeriod, periodicPinkUnit, pinkUnitKey, planLayouts } from '../stimulus.js';
import { freezeLayout, prependLayout, renderLayout } from './layout-player-core.js';
import { buildContPlan, contLayouts, contShapeKey } from '../cont/stimulus.js';
import { signalShapeIssues, crestDb, CREST_MIN_DB, CREST_MAX_DB } from './signal-shape.js';
import { buildPlan } from '../plan.js';
import { verifyRender } from './preview-brand.js';
import { previewShapeIssue, hpMaskIssue } from './preview-shape.js';
import { freezeTopology, minHpMap, riskIncreaseDetail, hpSatisfies, verifyRouting } from './topology-guard.js';
import { previewMix, topologyFingerprint } from './preview.js';
import { SAMPLE_RATES, PERIOD_SAMPLES_BY_RATE } from '../../contracts/constants.js';
import { driverConfirmed, BLACK_BOX_CAP_DBFS } from '../../contracts/session.js';
import { validateOverrideGrant, OVERRIDE_RULES } from '../../contracts/overrides.js';

export { SafetyError };

export const MAX_DURATION_S = 120;

// E-90 (D-056, AD CC20-6): the stimulus peak ceiling = the strict cap + 14.1 dB = −5.9 dBFS (was −12 at the −35 cap);
// per program peak ≤ min(cap + 14.1, level + 14.1) — only as high as the stimulus needs
export const PEAK_CREST_DB = 14.1;
export const PEAK_LIMIT_DBFS = STRICT_POLICY.capDbfsRms + PEAK_CREST_DB;   // the strict profile's bound (display/tests); the check uses peakBoundDbfs
/**
 * D-064 (architecture §16.2/§18.1): a program's peak bound = min(effective cap + 14.1, the gate's −3 dBFS ceiling,
 * declared + 14.1). At the strict cap −20 this is min(−5.9, declared + 14.1) — exactly the bound before D-064 (every
 * policy cap is ≤ −20); with a granted level-cap the gate's −3 dBFS becomes the binding ceiling.
 */
export function peakBoundDbfs(capDbfs, declaredDbfs) { return Math.min(capDbfs + PEAK_CREST_DB, OUTPUT_PEAK_CEILING_DBFS, declaredDbfs + CREST_LIMIT_DB); }
/** D-064 §16.1: an agent session (?agent=1, set by every harness) never grants an override. */
function agentSession() { try { return new URLSearchParams(globalThis.location?.search ?? '').get('agent') === '1'; } catch { return false; } }
export const CREST_LIMIT_DB = 14.1;          // E-03.6 crest ≤ 14 dB + float32/rotation margin (AE, SP-4)
export const FADE_S = 0.05;                  // E-10, fixed (AE ruling SP-3)
export const RMS_WINDOW = 65536;             // SP-3: sliding RMS window (≤), hop below
export const RMS_HOP = 16384;
const TOL_DB = 0.01;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

// ---- E-70 / E-70a / E-70b (D-050, v1.34…v1.38): gradual level increase ------------------------------------------------
// BUG-095: pink unit keys whose E-12a shape check PASSED in this thread (the unit is pure and deterministic, the check level-free)
const SHAPE_PASSED = new Set();
/**
 * BUG-095 (worker-live: ≈ 220 ms at ×4 on each ladder channel's first play): a PASSED E-12a verdict for a periodic pink
 * unit, computed in the engine worker by the same function on the same deterministic unit (ladder-dsp.js
 * ladderShapeChecks) — the trust model of the primed pink units (primePinkUnit) and FFT plans (primeFftPlan). Only a pass
 * (an empty issue list) is recorded; anything else leaves the check to the governor. → true when recorded.
 */
export function primeShapePassed({ seed, L, fs, bandHz, version = 1, hpHz = null }, issues) {
  // diagnostic (worker-live, ×4 trace: the worker's verdicts arrived in 47 ms, yet the first plays re-checked): which key
  // was primed, and whether the verdict was a pass — telemetry only, never affects the result
  const key = Array.isArray(bandHz) ? pinkUnitKey({ seed, L, fs, bandHz, version, hpHz }) : null;
  try { tEvent('shape-prime', { key, pass: Array.isArray(issues) && issues.length === 0, issue: Array.isArray(issues) ? (issues[0] ?? null) : 'no verdict' }); } catch { /* telemetry off */ }
  if (!Array.isArray(issues) || issues.length !== 0) return false;
  if (!Number.isInteger(seed) || !Number.isInteger(L) || !Number.isFinite(fs) || !Array.isArray(bandHz) || bandHz.length !== 2) return false;
  SHAPE_PASSED.add(key);
  if (SHAPE_PASSED.size > 256) SHAPE_PASSED.delete(SHAPE_PASSED.values().next().value);
  return true;
}
/**
 * BUG-095 (the Continuous start click at ×4): a PASSED E-12a verdict for one output copy of a continuous plan's sequence,
 * computed in the engine worker by the same function on the same period (cont/prepare.js: contPeriod at the plan's
 * level) — the trust model of primeShapePassed. Only a pass is recorded. → true when recorded.
 */
export function primeContShapePassed({ seed, rotation, L, fs, hpHz = null }, issues) {
  const key = Number.isInteger(seed) && Number.isInteger(rotation) && Number.isInteger(L) && Number.isFinite(fs) ? contShapeKey({ seed, rotation, L, fs, hpHz }) : null;
  try { tEvent('shape-prime', { key, pass: Array.isArray(issues) && issues.length === 0, issue: Array.isArray(issues) ? (issues[0] ?? null) : 'no verdict' }); } catch { /* telemetry off */ }
  if (key === null || !Array.isArray(issues) || issues.length !== 0) return false;
  SHAPE_PASSED.add(key);
  if (SHAPE_PASSED.size > 256) SHAPE_PASSED.delete(SHAPE_PASSED.values().next().value);
  return true;
}
/** Tests only: forget the passed verdicts (so a test sees the governor's own check again). */
export function _clearShapePassed() { SHAPE_PASSED.clear(); }
/** Tests only: how many passed verdicts are recorded. */
export function _shapePassedCount() { return SHAPE_PASSED.size; }
// owner (2026-12-25): the program kinds that start at their level after a confirmed ladder (no strictRamp preamble)
const NO_RAMP_AFTER_LADDER = new Set(['plan', 'live-tf', 'cont']);
// the program kinds the session's sequence attestation covers (ladder steps and the measurements; never preview / live TF)
const SEQUENCE_KINDS = new Set(['pink', 'pink-set', 'plan', 'cont']);
export const RAMP_FLOOR_DBFS = -50;          // a start may jump (50 ms fade) only up to here (strictRamp), per output
export const RAMP_RATE_DB_PER_S = 0.6;       // ≤ 6 dB per 10 s, exponential (constant dB/s)
export const RAMP_CHECK_STEP_S = 0.01;       // RA-4: the governor samples the envelope every 10 ms
export const RAMP_RATE_TOL = 0.01;           // RA-4: + 1 %
export const MAX_PRE_HOLD_S = 5;             // ladder holds before the ramp (pink / pink-set provenance.preHoldS)
/**
 * E-70a v1.60 (AE; AD §53 PR-1/PR-2): the longest ramp preamble a policy allows, DERIVED from its own constants only —
 * the ramp from the RA-7 sum floor to its cap with every policy channel playing, at the D-050 rate, plus the longest
 * pre-hold and the fade: (cap − RAMP_FLOOR + 10·log10 n_policy) / 0.6 + MAX_PRE_HOLD_S + FADE_S (strict: 63.0 s).
 * Computed once per policy object, never from caller data. A longer preamble only means more time at a LOW level (rate
 * and floor are unchanged).
 * Invariant (PR-2): whatever this gives, preamble + program ≤ MAX_TOTAL_S — the scheduled stop is never > 180 s ahead.
 */
export const MAX_TOTAL_S = 180;
/** team-lead (GOAL): one operator attestation covers a whole sequence (ladder + measurement) for at most 10 min. */
/** AD EF-1/KS-1: the disarm reason of the latched 'checks-stalled' stop (the adapters' trip path: `watchdog-${reason}`). */
export const STALL_DISARM_REASON = 'watchdog-checks-stalled';
/**
 * AD §57 NG-3/NG-4: a NO-GO file → { codes, takenAt, ageS }: every code known to SAFETY_ERROR_CODES (CHAIN_NOGO_CODES), an
 * unknown or empty list → ['chain-nogo-unknown'] (still NO-GO); takenAt as written (ISO or null) and its age in s now.
 */
export const CHAIN_NOGO_CODES = Object.freeze(['chain-routing-not-diagonal', 'chain-routing-unknown', 'chain-differs-from-reference', 'chain-unreadable',
  'chain-not-stopped', 'no-reference', 'reference-not-approved']);
export function noGoInfo(f, now = Date.now()) {
  const rs = goReasons(f), codes = rs.filter((c) => CHAIN_NOGO_CODES.includes(c));
  const t = Date.parse(f?.takenAt);
  return Object.freeze({ codes: Object.freeze(codes.length && codes.length === rs.length ? codes : [...codes, 'chain-nogo-unknown']),
                         takenAt: Number.isFinite(t) ? f.takenAt : null, ageS: Number.isFinite(t) ? Math.max(0, (now - t) / 1000) : null });
}
/** The NO-GO reason codes a chain-check file names (reason / reasons[]), e.g. 'chain-routing-not-diagonal' (§3.1 SG-8). */
export function goReasons(f) { return [...new Set([f?.reason, ...(Array.isArray(f?.reasons) ? f.reasons : [])].filter((x) => typeof x === 'string' && /^[a-z0-9-]{1,64}$/.test(x)))]; }
/** SAFE-2 (§3.1): a plausible electrical chain gain (dB, einmessen sample level → speaker terminals); outside or non-finite ⇒ invalid. */
export const CHAIN_GAIN_RANGE_DB = Object.freeze([-20, 80]);   // AE engine-spec v1.72: only catches garbage (both sides fail closed)
export function chainGainValid(v) { return typeof v === 'number' && Number.isFinite(v) && v >= CHAIN_GAIN_RANGE_DB[0] && v <= CHAIN_GAIN_RANGE_DB[1]; }
const preambleCache = new WeakMap();
export function maxPreambleS(policy, capDbfs = policy.capDbfsRms) {
  // D-064 (architecture §18.1): with a granted level-cap the ramp may climb to the effective cap (uncached: rare)
  const n = Math.max(1, policy.channels.length), of = (cap) => (cap - RAMP_FLOOR_DBFS + 10 * Math.log10(n)) / RAMP_RATE_DB_PER_S + MAX_PRE_HOLD_S + FADE_S;
  if (capDbfs !== policy.capDbfsRms) return of(capDbfs);
  let v = preambleCache.get(policy);
  if (v === undefined) { v = of(policy.capDbfsRms); preambleCache.set(policy, v); }
  return v;
}
/** PR-2: the hard total bound (program + preamble), → null or the refusal message. Pure (tested directly: no legal program reaches it today). */
export function totalDurationIssue(programFrames, preambleFrames, fs) {
  return programFrames + preambleFrames > MAX_TOTAL_S * fs
    ? `program ${(programFrames / fs).toFixed(1)} s + ramp preamble ${(preambleFrames / fs).toFixed(1)} s > ${MAX_TOTAL_S} s in total (PR-2)` : null;
}
/** @deprecated display only: the strict profile's derived limit (use maxPreambleS(policy)). */
export const MAX_PREAMBLE_S = maxPreambleS(STRICT_POLICY);
/** Frames an exponential ramp of riseDb needs at ≤ 0.6 dB/s (ceil: the realised rate is ≤ the limit). */
export function rampFrames(riseDb, fs) { return riseDb > 1e-9 ? Math.ceil(riseDb / RAMP_RATE_DB_PER_S * fs) : 0; }
/** Display/planning: preamble length (s) of a program whose loudest output plays at levelDbfs under strictRamp. */
export function strictPreambleS(levelDbfs, fs = 48000, preHoldS = 0) {
  const rise = levelDbfs - RAMP_FLOOR_DBFS;
  if (!(rise > 1e-9)) return 0;
  return (Math.round(FADE_S * fs) + Math.round(preHoldS * fs) + rampFrames(rise, fs)) / fs;
}
/**
 * Gain envelope in dB (≤ 0, relative to the program's declared level) at frame i: knots [[frame, dB], …] ascending,
 * dB-linear (= exponential gain) between knots, the first knot's value before it, 0 dB after the last. null → 0 dB.
 */
/**
 * US-023 (display only): the level each output plays NOW — its declared level + the governor's envelope at program frame
 * (frame − startFrame) (the ramp preamble; the fades and a HOLD-1 hold are not modelled). → { [out]: dBFS } | null.
 */
export function levelNowOf(program, startFrame, frame) {
  if (!program?.levelDbfsRms) return null;
  const k = frame - startFrame, n = program.playFrames ?? Infinity;
  if (k < 0 || k >= n) return null;
  const e = envelopeDbAt(program.envelope ?? null, k), out = {};
  for (const [o, l] of Object.entries(program.levelDbfsRms)) out[o] = l + e;
  return out;
}

export function envelopeDbAt(env, i) {
  const k = env?.knots;
  if (!k || !k.length) return 0;
  if (i <= k[0][0]) return k[0][1];
  for (let j = 1; j < k.length; j++) {
    if (i <= k[j][0]) { const [f0, d0] = k[j - 1], [f1, d1] = k[j]; return f1 === f0 ? d1 : d0 + (d1 - d0) * (i - f0) / (f1 - f0); }
  }
  return k[k.length - 1][1];
}
/**
 * QE #1 / RA-4 / RA-5: the envelope rules, on any envelope (the governor runs it on its own). → null | reason.
 * startMaxDb: the highest dB (relative) the 50 ms fade may reach (floor or the confirmed level); every rise after the fade
 * ≤ 0.6 dB/s + 1 %, analytically per knot segment AND sampled every 10 ms; never above 0 dB; finite, ascending frames.
 */
export function envelopeIssue(env, { fs, fadeFrames, startMaxDb, endFrame }) {
  if (!env) return startMaxDb >= -1e-9 ? null : 'no envelope, but the program starts above the allowed start level';
  const k = env.knots;
  if (!Array.isArray(k) || !k.length) return 'envelope without knots';
  for (let j = 0; j < k.length; j++) {
    const [f, d] = k[j] ?? [];
    if (!Number.isInteger(f) || f < 0 || !Number.isFinite(d) || d > 1e-9) return `knot ${j} invalid (frame ${f}, ${d} dB)`;
    if (j && f < k[j - 1][0]) return 'knots not ascending';
  }
  if (k[k.length - 1][1] < -1e-9 && k[k.length - 1][0] < endFrame) { /* ends below 0 dB: allowed (a preview may end mid-ramp) */ }
  const limit = RAMP_RATE_DB_PER_S * (1 + RAMP_RATE_TOL) / fs;            // dB per frame
  if (envelopeDbAt(env, fadeFrames) > startMaxDb + 1e-9) return `the fade-in reaches ${envelopeDbAt(env, fadeFrames).toFixed(2)} dB > the allowed start ${startMaxDb.toFixed(2)} dB`;
  for (let j = 1; j < k.length; j++) {
    const [f0, d0] = k[j - 1], [f1, d1] = k[j];
    if (d1 > d0 + 1e-12 && (f1 === f0 || (d1 - d0) / (f1 - f0) > limit)) return `knot ${j - 1}→${j}: rise ${(d1 - d0).toFixed(3)} dB in ${((f1 - f0) / fs).toFixed(3)} s > ${RAMP_RATE_DB_PER_S} dB/s`;
  }
  const step = Math.round(RAMP_CHECK_STEP_S * fs);
  for (let i = fadeFrames; i < endFrame; i += step) {
    if (envelopeDbAt(env, Math.min(endFrame, i + step)) - envelopeDbAt(env, i) > limit * step + 1e-9) return `rise > ${RAMP_RATE_DB_PER_S} dB/s at ${(i / fs).toFixed(2)} s`;
  }
  return null;
}

/** Multinoise program for a plan: exactly buildProgram()'s buffers (QE request a), with provenance. */
/**
 * BUG-092: the safety content of a (validated, frozen) topology as a canonical string — without the display-only fields
 * (names of drivers / inputs / speakers, driver group) and without the driver trims (compared separately, increase-only).
 */
export function safetyContentKey(t) {
  const strip = (o, keys) => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
  const { outChainGainDb, ...rest } = t;                               // D-068: compared directionally in #topoChanged (like trims)
  void outChainGainDb;
  return JSON.stringify({ ...rest,
    drivers: (t.drivers ?? []).map((d) => strip(d, ['name', 'group', 'trimDb'])),
    inputs: (t.inputs ?? []).map((i) => strip(i, ['name'])),
    speakers: (t.speakers ?? []).map((sp) => strip(sp, ['name'])) });
}

export function programFromPlan(plan) {
  const p = buildProgram(plan, { analysis: false });                   // BUG-095: a played program needs no analysis FFT
  const levelDbfsRms = {};
  for (const ch of plan.channels) levelDbfsRms[ch.out] = plan.levelDbfsRms + (ch.trimDb ?? 0);
  return { signalType: 'multinoise', buffers: p.buffers, levelDbfsRms, periodSamples: plan.periodSamples, fade: p.fade,
           playFrames: p.playFrames, loop: false, maxDurationS: Math.ceil(p.playFrames / plan.sampleRate) + 1, timeline: p.timeline,
           sampleRate: plan.sampleRate, provenance: { kind: 'plan', plan: structuredClone(plan) } };
}

/**
 * BUG-095 (B) (team-lead: "never materialise the plan"): the GOVERNOR's program for a plan — per output its layout (the
 * scaled period × the Hadamard sign per segment, stimulus.js planLayouts), no buffers. It is checked analytically
 * (scanSegmented), played by the layout player worklet from these layouts, and materialised only by the sim adapter and
 * tests (LayoutBuffers). Callers pass the plan only (play({ provenance: { kind: 'plan', plan } })).
 */
function layoutProgramFromPlan(plan) {
  const p = planLayouts(plan), levelDbfsRms = {};
  for (const ch of plan.channels) levelDbfsRms[ch.out] = plan.levelDbfsRms + (ch.trimDb ?? 0);
  return { signalType: 'multinoise', layouts: new Map([...p.layouts].map(([o, l]) => [o, freezeLayout(l)])), levelDbfsRms, periodSamples: plan.periodSamples,
           fade: p.fade, playFrames: p.playFrames, loop: false, maxDurationS: Math.ceil(p.playFrames / plan.sampleRate) + 1, timeline: p.timeline,
           sampleRate: plan.sampleRate, provenance: { kind: 'plan', plan: structuredClone(plan) } };
}

/**
 * Plain periodic pink noise on ONE output (level check / identify, D-007). durationS ≤ 30. The period is the stimulus
 * generator's (E-03). Fades 50 ms on the master gain.
 */
export function pinkProgram({ out, levelDbfsRms, durationS, seed = 4242 + 17 * out, sampleRate = 48000, periodSamples = PERIOD_SAMPLES_BY_RATE[sampleRate], stimulusHpHz = null, verifyInputId, preHoldS = 0 }) {
  if (!(durationS > 0 && durationS <= 30)) throw new SafetyError('duration', 'pink program: durationS must be in (0, 30]');
  if (!(typeof preHoldS === 'number' && preHoldS >= 0 && preHoldS <= MAX_PRE_HOLD_S)) throw new SafetyError('program', `pink program: preHoldS must be 0…${MAX_PRE_HOLD_S} s`);
  if (!Number.isInteger(out) || out < 0) throw new SafetyError('program', 'pink program: out must be an integer ≥ 0');
  // BUG-055 (D-035): any session rate, the period per rate (65536 at 44.1/48 kHz, 131072 at 96 kHz)
  if (!SAMPLE_RATES.includes(sampleRate) || periodSamples !== PERIOD_SAMPLES_BY_RATE[sampleRate]) throw new SafetyError('program', `pink program: rate ${sampleRate} / L ${periodSamples} not one of ${SAMPLE_RATES.join('/')} with its period`);
  if (stimulusHpHz !== null && !(typeof stimulusHpHz === 'number' && stimulusHpHz >= 20 && stimulusHpHz <= 10000))
    throw new SafetyError('program', 'pink program: stimulusHpHz must be 20…10000 Hz or null');
  const version = stimulusHpHz !== null ? 2 : 1;                       // E-03b: same rule as the measurement stimulus
  const n = Math.round(durationS * sampleRate), buf = new Float32Array(n);
  const fadeFrames = Math.round(FADE_S * sampleRate);
  if (n - 2 * fadeFrames < periodSamples) {
    // E-03.7a (BUG-007): shorter than one RMS window → scale the excerpt so that its RMS BETWEEN THE FADES (the region the
    // governor measures) equals the declared level exactly; g' in float64 from the unit-RMS period, then Float32.
    // v2 (E-03b, AE): g' from the UNFILTERED excerpt between the fades, applied to the filtered excerpt (declared =
    // unfiltered pink level, no renormalisation; actual RMS ≤ declared)
    const u = periodicPinkUnit({ seed, L: periodSamples, fs: sampleRate, bandHz: [16, 21000], version, hpHz: stimulusHpHz });
    const ref = u.xUnfiltered ?? u.x;
    let s = 0; for (let i = fadeFrames; i < n - fadeFrames; i++) s += ref[i] * ref[i];
    const g = Math.pow(10, levelDbfsRms / 20) / Math.sqrt(s / (n - 2 * fadeFrames));
    for (let i = 0; i < n; i++) buf[i] = u.x[i] * g;
  } else {
    const st = channelPeriod({ seed, L: periodSamples, fs: sampleRate, bandHz: [16, 21000], levelDbfsRms, version, hpHz: stimulusHpHz });   // BUG-095: no analysis FFT for a played period
    for (let i = 0; i < n; i++) buf[i] = st.period[i % periodSamples];
  }
  return { signalType: 'pink', buffers: new Map([[out, buf]]), levelDbfsRms: { [out]: levelDbfsRms }, periodSamples,
           fade: { fadeFrames, fadeInEndFrame: fadeFrames, fadeOutStartFrame: n - fadeFrames, endFrame: n },
           playFrames: n, loop: false, maxDurationS: Math.ceil(durationS) + 1, sampleRate,
           provenance: { kind: 'pink', out, levelDbfsRms, durationS, seed, stimulusHpHz, sampleRate, ...(verifyInputId !== undefined ? { verifyInputId } : {}),
                         ...(preHoldS > 0 ? { preHoldS } : {}) } };
}

/**
 * E-70a joint ladder step: periodic E-03 pink on SEVERAL outputs at once (each its own seed/HP, the same level), 2…30 s,
 * fades on the master gain. Only with a ladder step handle (resolveLadderExpectation). preHoldS: hold at the start level
 * before the ramp (the governor builds the envelope).
 */
export function pinkSetProgram({ channels, levelDbfsRms, durationS, sampleRate = 48000, preHoldS = 0 }) {
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 7) throw new SafetyError('program', 'pink set: 1…7 channels');
  if (!(durationS >= 2 && durationS <= 30)) throw new SafetyError('duration', 'pink set: durationS must be 2…30 s');
  if (!SAMPLE_RATES.includes(sampleRate)) throw new SafetyError('program', `pink set: rate ${sampleRate} not one of ${SAMPLE_RATES.join('/')}`);
  if (!(typeof levelDbfsRms === 'number' && Number.isFinite(levelDbfsRms))) throw new SafetyError('level-missing', 'pink set: levelDbfsRms required');
  if (!(typeof preHoldS === 'number' && preHoldS >= 0 && preHoldS <= MAX_PRE_HOLD_S)) throw new SafetyError('program', `pink set: preHoldS must be 0…${MAX_PRE_HOLD_S} s`);
  const L = PERIOD_SAMPLES_BY_RATE[sampleRate], n = Math.round(durationS * sampleRate), F = Math.round(FADE_S * sampleRate);
  if (n - 2 * F < L) throw new SafetyError('duration', 'pink set: at least one period between the fades');
  const seen = new Set(), chs = [], buffers = new Map(), levels = {};
  for (const c of channels) {
    const out = c?.out, seed = c?.seed ?? 4242 + 17 * out, hp = c?.stimulusHpHz ?? null;
    const lc = c?.levelDbfsRms ?? levelDbfsRms;                          // E-90 CC20-4: each channel at its own (confirmed) level
    if (!(typeof lc === 'number' && Number.isFinite(lc)) || lc > levelDbfsRms + 1e-9) throw new SafetyError('program', 'pink set: a channel level must be a number ≤ the set level');
    if (!Number.isInteger(out) || out < 0 || seen.has(out)) throw new SafetyError('program', 'pink set: distinct integer outputs ≥ 0');
    if (hp !== null && !(typeof hp === 'number' && hp >= 20 && hp <= 10000)) throw new SafetyError('program', 'pink set: stimulusHpHz must be 20…10000 Hz or null');
    if (!Number.isInteger(seed)) throw new SafetyError('program', 'pink set: integer seeds');
    seen.add(out);
    const st = channelPeriod({ seed, L, fs: sampleRate, bandHz: [16, 21000], levelDbfsRms: lc, version: hp !== null ? 2 : 1, hpHz: hp });   // BUG-095
    const buf = new Float32Array(n); for (let i = 0; i < n; i++) buf[i] = st.period[i % L];
    buffers.set(out, buf); levels[out] = lc;
    chs.push({ out, seed, stimulusHpHz: hp, ...(lc !== levelDbfsRms ? { levelDbfsRms: lc } : {}) });
  }
  return { signalType: 'pink', buffers, levelDbfsRms: levels, periodSamples: L,
           fade: { fadeFrames: F, fadeInEndFrame: F, fadeOutStartFrame: n - F, endFrame: n },
           playFrames: n, loop: false, maxDurationS: Math.ceil(durationS) + 1, sampleRate,
           provenance: { kind: 'pink-set', channels: chs, levelDbfsRms, durationS, sampleRate, ...(preHoldS > 0 ? { preHoldS } : {}) } };
}

export const LIVE_TF_MIN_S = 2;              // a chunk holds at least one full steady period between its fades
export const LIVE_TF_RATES = Object.freeze([44100, 48000, 96000]);   // AE (BUG-055): L per rate, 131072 at 96 kHz (E-50…E-57 in s/periods)

/**
 * US-007 live-TF stimulus chunk (architecture §14, engine-spec E-50/E-54): periodic E-03 pink (v2 with stimulusHpHz) on ONE
 * output, buffer[i] = period[(phaseOffset + i) mod L], 2…120 s. A first chunk fades in and out (50 ms); a continuation
 * (E-54, CC-1…CC-4) has NO fade-in — but only the governor decides that, from the adapter's continuation context, never
 * from the program: `continuation` here only selects which schedule to generate.
 */
export function liveTfProgram({ out, levelDbfsRms, durationS, seed = 4242 + 17 * out, sampleRate = 48000, stimulusHpHz = null, phaseOffset = 0 }, { continuation = false } = {}) {
  if (!Number.isInteger(out) || out < 0) throw new SafetyError('live-tf-outputs', 'live TF: exactly one output (integer ≥ 0)');
  if (!LIVE_TF_RATES.includes(sampleRate)) throw new SafetyError('program', `live TF: sample rate ${sampleRate} not supported (44.1/48/96 kHz)`);
  if (!(typeof durationS === 'number' && durationS >= LIVE_TF_MIN_S && durationS <= MAX_DURATION_S))
    throw new SafetyError('duration', `live TF chunk: durationS must be ${LIVE_TF_MIN_S}…${MAX_DURATION_S} s`);
  if (stimulusHpHz !== null && !(typeof stimulusHpHz === 'number' && stimulusHpHz >= 20 && stimulusHpHz <= 10000))
    throw new SafetyError('program', 'live TF: stimulusHpHz must be 20…10000 Hz or null');
  if (!(typeof levelDbfsRms === 'number' && Number.isFinite(levelDbfsRms))) throw new SafetyError('level-missing', 'live TF: levelDbfsRms required');
  const L = PERIOD_SAMPLES_BY_RATE[sampleRate];
  if (!(Number.isInteger(phaseOffset) && phaseOffset >= 0 && phaseOffset < L)) throw new SafetyError('program', 'live TF: phaseOffset must be an integer in [0, L)');
  const n = Math.round(durationS * sampleRate);
  if (n > MAX_DURATION_S * sampleRate) throw new SafetyError('duration', `live TF chunk longer than ${MAX_DURATION_S} s`);
  const version = stimulusHpHz !== null ? 2 : 1;
  const st = channelPeriod({ seed, L, fs: sampleRate, bandHz: [16, 21000], levelDbfsRms, version, hpHz: stimulusHpHz });   // BUG-095
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) buf[i] = st.period[(phaseOffset + i) % L];
  const F = Math.round(FADE_S * sampleRate);
  return { signalType: 'pink', buffers: new Map([[out, buf]]), levelDbfsRms: { [out]: levelDbfsRms }, periodSamples: L,
           fade: { fadeFrames: F, fadeInEndFrame: continuation ? 0 : F, fadeOutStartFrame: n - F, endFrame: n },
           playFrames: n, loop: false, maxDurationS: Math.min(MAX_DURATION_S, Math.ceil(durationS)), sampleRate,
           provenance: { kind: 'live-tf', out, levelDbfsRms, durationS, seed, stimulusHpHz, phaseOffset, sampleRate } };
}

/**
 * engine-spec §14 (E-100): one chunk of a continuous measurement — every output of the plan plays the one sequence,
 * delayed by its slot (layouts, never materialised; the layout player plays them). durationS ≤ 120 s per chunk (CC-4);
 * the take is open-ended by sample-exact continuations (E-54): phaseOffset = the base sequence's phase at the chunk's
 * first content frame. Fades: T_fade in (not for a continuation) and out, as every program.
 */
export function contProgram({ plan, durationS, phaseOffset = 0 }, { continuation = false } = {}) {
  if (plan?.kind !== 'cont') throw new SafetyError('program', 'continuous measurement: a continuous plan is required');
  const fs = plan.sampleRate, L = plan.L;
  if (!(typeof durationS === 'number' && durationS >= LIVE_TF_MIN_S && durationS <= MAX_DURATION_S))
    throw new SafetyError('duration', `continuous chunk: durationS must be ${LIVE_TF_MIN_S}…${MAX_DURATION_S} s`);
  if (!(Number.isInteger(phaseOffset) && phaseOffset >= 0 && phaseOffset < L)) throw new SafetyError('program', 'continuous chunk: phaseOffset must be an integer in [0, L)');
  const n = Math.round(durationS * fs), F = Math.round(FADE_S * fs);
  const lay = contLayouts(plan, n), layouts = new Map(), levelDbfsRms = {};
  for (const c of plan.channels) {
    const l = lay.get(c.out);
    layouts.set(c.out, freezeLayout({ ...l, phase: (((l.phase + phaseOffset) % L) + L) % L }));
    levelDbfsRms[c.out] = c.levelDbfsRms;
  }
  return { signalType: 'multinoise', layouts, levelDbfsRms, periodSamples: L,
           fade: { fadeFrames: F, fadeInEndFrame: continuation ? 0 : F, fadeOutStartFrame: n - F, endFrame: n },
           playFrames: n, loop: false, maxDurationS: Math.min(MAX_DURATION_S, Math.ceil(durationS)), sampleRate: fs,
           provenance: { kind: 'cont', plan, durationS, phaseOffset } };
}

/**
 * E-54: the caller-side program of the continuation of a checked chunk A (live TF or continuous measurement): the same
 * parameters, phase (A.phase + A's content frames) mod L, no fade-in. The governor checks it as the continuation of A.
 */
export function continuationProgram(prev, durationS) {
  const pv = prev.provenance, phaseOffset = (pv.phaseOffset + prev.playFrames - (prev.preambleFrames ?? 0)) % prev.periodSamples;
  if (pv.kind === 'live-tf') return liveTfProgram({ out: pv.out, levelDbfsRms: pv.levelDbfsRms, durationS, seed: pv.seed, sampleRate: pv.sampleRate, stimulusHpHz: pv.stimulusHpHz, phaseOffset }, { continuation: true });
  if (pv.kind === 'cont') return contProgram({ plan: pv.plan, durationS, phaseOffset }, { continuation: true });
  throw new SafetyError('continuation-mismatch', 'only a live-TF or a continuous chunk can be continued (E-54)');
}
/** The program kinds that run as sample-exact continuation chains (E-54). */
export const CONTINUED_KINDS = Object.freeze(new Set(['live-tf', 'cont']));

/** The highest level a program CLAIMS (before regeneration) — only to decide whether an operator GO is consumed (AT-2). */
function claimedMaxLevel(program) {
  const pv = program?.provenance;
  try {
    if (pv?.kind === 'plan') return Number(pv.plan?.levelDbfsRms);
    if (pv?.kind === 'cont') return Math.max(...(pv.plan?.channels ?? []).map((c) => Number(c.levelDbfsRms)));
    if (pv?.kind === 'preview-render') return Math.max(...Object.values(pv.render?.rms ?? {}).map(Number));
    if (pv && typeof pv.levelDbfsRms === 'number') return pv.levelDbfsRms;
  } catch { /* fall through */ }
  return -Infinity;
}
export const OUTPUT_PEAK_CEILING_DBFS = -3;             // E-90/E90-1: the gate's absolute output-peak ceiling
export const EXPECTED_PEAK_MARGIN_DB = 1;               // E90-1: per program, the checked buffer peak + 1 dB
/** E90-1: the gate's per-program output-peak limit (linear): max |sample| of the checked buffers + 1 dB, ≤ −3 dBFS. */
export function programPeak(p) {
  let pk = 0;
  for (const b of p.buffers.values()) for (let i = 0; i < b.length; i++) { const a = b[i] < 0 ? -b[i] : b[i]; if (a > pk) pk = a; }
  return peakLimitFrom(pk);
}
/** E90-1: the output-peak limit from a checked buffer peak (linear): + 1 dB, ≤ −3 dBFS. */
export const peakLimitFrom = (pk) => Math.min(pk * Math.pow(10, EXPECTED_PEAK_MARGIN_DB / 20), Math.pow(10, OUTPUT_PEAK_CEILING_DBFS / 20));
/** Browser default for the chain-check GO file: the policy URL relative to the repo root, no-store; anything wrong → null. */
async function defaultGoFetch(url) {
  if (typeof globalThis.fetch !== 'function' || typeof window === 'undefined') return null;
  const r = await globalThis.fetch(new URL(`../../../${url}`, import.meta.url), { cache: 'no-store', credentials: 'same-origin' });
  return r.ok ? r.json() : null;
}

/** Map-like read-only view of the governor's own buffers (SP-9): no set/delete; iteration = the regenerated buffers. */
class ReadonlyBuffers {
  #m;
  constructor(map) { this.#m = new Map(map); Object.freeze(this); }
  get size() { return this.#m.size; }
  get(k) { return this.#m.get(k); }
  has(k) { return this.#m.has(k); }
  keys() { return this.#m.keys(); }
  values() { return this.#m.values(); }
  entries() { return this.#m.entries(); }
  [Symbol.iterator]() { return this.#m.entries(); }
}

/**
 * BUG-095 (B): the Map-like buffers view of a LAYOUT program (keys = its outputs). A value is materialised only when read
 * (renderLayout, cached): the sim adapter and tests read it; the WebAudio path plays the layouts and never does.
 */
class LayoutBuffers {
  #lay; #cache = new Map();
  constructor(layouts) { this.#lay = new Map(layouts); Object.freeze(this); }
  get size() { return this.#lay.size; }
  get(k) { if (!this.#lay.has(k)) return undefined; let v = this.#cache.get(k); if (!v) { v = renderLayout(this.#lay.get(k)); this.#cache.set(k, v); } return v; }
  has(k) { return this.#lay.has(k); }
  keys() { return this.#lay.keys(); }
  *values() { for (const k of this.#lay.keys()) yield this.get(k); }
  *entries() { for (const k of this.#lay.keys()) yield [k, this.get(k)]; }
  [Symbol.iterator]() { return this.entries(); }
}

function sameBits(a, b) {
  if (!(a instanceof Float32Array) || !(b instanceof Float32Array) || a.length !== b.length) return false;
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length), y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** SP-3 window set (ONE definition, AD PS-3): W = min(RMS_WINDOW, to − from), starts at hop RMS_HOP, last window end-aligned. */
export function windowStarts(from, to) {
  const n = to - from, W = Math.min(RMS_WINDOW, n), starts = [];
  if (W <= 0) return { W, starts };
  for (let o = from; o + W <= to; o += RMS_HOP) starts.push(o);
  if (starts[starts.length - 1] !== to - W) starts.push(to - W);
  return { W, starts };
}

/**
 * BUG-095 option 1 (team-lead, AD): the scanBuffer result of a PERIODIC played buffer x[j] = per[(j + phase) mod L],
 * j ∈ [0, N), computed from its one period: the peak over every played sample (all phases appear when N ≥ L, else exactly
 * the played ones), any non-finite sample → NaN / +Infinity like scanBuffer, and the SP-3 RMS over the SAME windowStarts(from,
 * to) from prefix sums of per² over one period (Float64, exact window sums). Equal to scanBuffer of the materialised buffer
 * within float summation error (tested).
 */
export function scanPeriodic(per, phase, N, from, to) { return scanSegmented(per, phase, [{ start: 0, end: N, gain: 1 }], N, from, to); }

/**
 * BUG-095 (team-lead: for ANY output whose samples are a known periodic sequence × a known gain per segment — the Hadamard
 * plan today, §14's shifted copies later): scanBuffer's result for x[j] = gain_s · per[(j + phase) mod L], j ∈ segment s
 * (segments contiguous over [0, N)), from the one period: the peak over every played sample (|gain_s| × the period's peak
 * over the phases segment s plays), any non-finite sample or gain → refuse, and the SP-3 RMS over the SAME windowStarts
 * from prefix sums of per² (Float64), gain² per overlapping segment. Equal to scanBuffer of the materialised stream within
 * float error (tested; bit-exact for gains ±1).
 */
export function scanSegmented(per, phase, segments, N, from, to) {
  const L = per.length;
  scannedSamples += L;
  // BUG-095 (worker-live, ×4: scanPeriodic/scanSegmented 11–29 ms per ramp start, 31.5 ms at the Continuous start): Σ per²
  // over ONE period (was two, with a modulo per sample) and the peak in the same pass; a window that wraps adds the period's
  // end and its start (the same sums, within float summation error)
  const pre = new Float64Array(L + 1);                                  // Σ per² from phase 0
  let perPk = 0, bad = false;
  for (let i = 0; i < L; i++) { const v = per[i], x = v < 0 ? -v : v; pre[i + 1] = pre[i] + v * v; if (x > perPk) perPk = x; else if (!(x <= perPk)) bad = true; }
  if (bad || !Number.isFinite(pre[L]) || !segments.every((sg) => Number.isFinite(sg.gain))) return { peak: NaN, worstRmsDbfs: Infinity };
  const total = pre[L];
  const sumFrom = (j, len) => {                                         // Σ per² over [j, j + len) of the unit-gain stream
    if (len <= 0) return 0;
    const full = Math.floor(len / L), rest = len - full * L, s0 = (((j + phase) % L) + L) % L;
    return full * total + (s0 + rest <= L ? pre[s0 + rest] - pre[s0] : (total - pre[s0]) + pre[s0 + rest - L]);
  };
  let pk = 0;
  for (const sg of segments) {
    const a = Math.max(0, sg.start), b = Math.min(N, sg.end), g = Math.abs(sg.gain);
    if (b <= a || g === 0) continue;
    let m = 0;
    if (b - a >= L) m = perPk;
    else for (let j = a; j < b; j++) { const v = per[(((j + phase) % L) + L) % L], x = v < 0 ? -v : v; if (x > m) m = x; }
    const p = Math.fround(g * m); if (p > pk) pk = p;
  }
  const { W, starts } = windowStarts(from, to);
  if (W <= 0) return { peak: !(pk <= 1e9) ? NaN : pk, worstRmsDbfs: -Infinity };
  let worst = -Infinity;
  for (const o of starts) {
    let sum = 0;
    for (const sg of segments) {
      const a = Math.max(o, sg.start), b = Math.min(o + W, sg.end);
      if (b > a) sum += sg.gain * sg.gain * sumFrom(a, b - a);
    }
    worst = Math.max(worst, db10(sum / W));
  }
  return { peak: !(pk <= 1e9) ? NaN : pk, worstRmsDbfs: worst };
}

/** True if buf is EXACTLY the layout's stream (gain ±1: the period's bits with the sign bit flipped per segment). */
export function matchesLayout(buf, per, phase, segments) {
  const L = per.length, b32 = new Uint32Array(buf.buffer, buf.byteOffset, buf.length), p32 = new Uint32Array(per.buffer, per.byteOffset, L);
  for (const sg of segments) {
    if (sg.gain !== 1 && sg.gain !== -1) return false;                  // only sign layouts are bit-verified
    const flip = sg.gain < 0 ? 0x80000000 : 0;
    for (let j = sg.start; j < sg.end; j++) if (b32[j] !== ((p32[(((j + phase) % L) + L) % L] ^ flip) >>> 0)) return false;
  }
  return segments.length > 0 && segments[0].start === 0 && segments[segments.length - 1].end === buf.length;
}

/** BUG-095: the played stream of a looped program's output, materialised: x[j] = per[(j + phase) mod L], j ∈ [0, N). */
export function loopBuffer(per, phase, N) {
  const L = per.length, x = new Float32Array(N);
  for (let j = 0; j < N;) { const k = (j + phase) % L, m = Math.min(L - k, N - j); x.set(per.subarray(k, k + m), j); j += m; }
  return x;
}

/**
 * Max RMS (dBFS) over windowStarts(from, to). Perf (b) (AD §34, QE): one pass of block sums of x² with block = RMS_HOP,
 * so a regular window is exactly 4 block sums; the end-aligned window and n < W add direct edge sums (no subtraction of
 * large prefixes → no cancellation). FAIL CLOSED (PS-1/QE #1): any non-finite sample in [from, to) → +Infinity.
 */
export function maxWindowRmsDbfs(buf, from, to) { return scanBuffer(buf, from, to).worstRmsDbfs; }

/**
 * BUG-116: ONE pass over a whole buffer → { peak: max |x| over ALL of it (non-finite → NaN), worstRmsDbfs: max RMS over
 * windowStarts(from, to), exactly as maxWindowRmsDbfs defines it (same block sums, same windows) }. Two scans of every
 * played sample were the governor's longest main-thread task.
 */
let scannedSamples = 0;
/** Test hook (BUG-116): the number of samples scanBuffer has visited so far (deterministic, unlike a wall clock). */
export const _scannedSamples = () => scannedSamples;
export function scanBuffer(buf, from, to) {
  scannedSamples += buf.length;
  let pk = 0, bad = false;
  const edgePeak = (a, b) => { for (let i = a; i < b; i++) { const v = buf[i], x = v < 0 ? -v : v; if (x > pk) pk = x; else if (!(x <= pk)) bad = true; } };
  edgePeak(0, Math.max(0, from)); edgePeak(Math.max(from, to), buf.length);
  const { W, starts } = windowStarts(from, to);
  if (W <= 0) { edgePeak(Math.max(0, from), Math.min(buf.length, to)); return { peak: bad || !(pk <= 1e9) ? NaN : pk, worstRmsDbfs: -Infinity }; }
  const H = RMS_HOP, nb = Math.floor((to - from) / H), blk = new Float64Array(nb);
  for (let k = 0; k < nb; k++) {
    let sum = 0; const o = from + k * H;
    for (let i = o; i < o + H; i++) { const v = buf[i]; sum += v * v; const x = v < 0 ? -v : v; if (x > pk) pk = x; }
    blk[k] = sum;
  }
  let tail = 0; for (let i = from + nb * H; i < to; i++) { const v = buf[i]; tail += v * v; const x = v < 0 ? -v : v; if (x > pk) pk = x; }
  let total = tail; for (let k = 0; k < nb; k++) total += blk[k];
  const peak = bad || !(pk <= 1e9) || !Number.isFinite(total) ? NaN : pk;   // a non-finite sample anywhere → NaN (refuse)
  if (!Number.isFinite(total)) return { peak, worstRmsDbfs: Infinity };   // NaN/±Inf anywhere in [from, to) → refuse
  const direct = (a, b) => { let sum = 0; for (let i = a; i < b; i++) { const v = buf[i]; sum += v * v; } return sum; };
  const rangeSum = (a, b) => {                                         // Σ x² over [a, b) from whole blocks + direct edges
    const kA = Math.ceil((a - from) / H), kB = Math.floor((b - from) / H);
    if (kA >= kB) return direct(a, b);
    let sum = direct(a, from + kA * H) + direct(from + kB * H, b);
    for (let k = kA; k < kB; k++) sum += blk[k];
    return sum;
  };
  let worst = -Infinity;
  for (const o of starts) worst = Math.max(worst, db10(rangeSum(o, o + W) / W));
  return { peak, worstRmsDbfs: worst };
}

/**
 * SafetyGovernor: arming (operator ack) + the policy guard (D-007). check() throws SafetyError and never modifies the
 * program. Policy and arm state are private (SP-1): no setter exists, the instance is frozen.
 */
export class SafetyGovernor {
  #policy; #armedKey = null; #listeners = new Set(); #log = []; #issued = new WeakSet();
  #identityFn = null; #armedIdentity = null;
  #micTightenDb = 0;   // E-93 (AE v1.90, AD MP-2/MP-3): the session's watchdog (a)/(b) tightening, set by the ladder's mic check, only up
  #micRmsFloorDbfs = null;   // E-93 v1.111 (AD §111 BS-1): the SPL-derived (b) floor for this audio session, only down
  #stallLatch = false;   // AD KS-1: set by disarm('watchdog-checks-stalled'); held until the next arm() or a clear for another reason
  // IC-2/IC-4: #identityFn = the adapter's output identity { deviceId, label } (never caller data)
  #topo = null; #topoHash = null; #minHp = null; #busy = new Set(); #feedMap = null;   // RT-1: private frozen topology + per-output minimum HP
  #strictRamp = true;                                                  // AD ST-2: ON for every arming; off only via arm(…, { strictRamp: false })
  // D-056 / AD §43–§46 chain attestation: operator GO (pushed) and the chain-check GO file (PULLED from the policy's URL)
  #att = { operator: null, file: null, consumed: new Set(), sequence: null };
  #fetchGo; #clock; #opForPreview = null;
  // D-064 (architecture §16.1): the operator overrides — in memory only, this #private registry, written ONLY by grantOverride
  // (a QE static check: no other write path). rule → frozen { rule, kind, value, grantedAt }. Per page session.
  #overrides = new Map(); #lastDeviceKey = null;
  /**
   * opts.attestationFetch(url) → Promise<object | null> (tests/sim: inject; browser default: fetch no-store of the policy
   * URL relative to the repo root), opts.clock() → ms (default Date.now; the engine's own clock for the GO file's age).
   */
  constructor({ policy = STRICT_POLICY, attestationFetch, clock } = {}) {
    if (!isPolicy(policy)) throw new SafetyError('invalid-policy', 'SafetyGovernor: policy must come from safety-policy.js');
    this.#policy = policy;
    this.#clock = typeof clock === 'function' ? clock : () => Date.now();
    this.#fetchGo = typeof attestationFetch === 'function' ? attestationFetch : defaultGoFetch;
    Object.freeze(this);
  }
  get policy() { return this.#policy; }
  get armed() { return this.#armedKey !== null; }
  /** AD ST-3 (read only): true unless THIS arming was made with { strictRamp: false } ("I'm at the rig and can reach STOP"). */
  get strictRamp() { return this.#strictRamp; }
  /** 'strict' | 'atRig' — the ramp mode of the current arming (also in every 'checked' log entry and 'playing' event). */
  get rampMode() { return this.#strictRamp ? 'strict' : 'atRig'; }
  /** The cap in force (D-064: the effective cap — the policy's, or a granted level-cap). The policy object itself never changes. */
  get capDbfsRms() { return this.effectiveCapDbfs(); }
  /** D-064 §16.1: the granted level-cap's value, else the policy cap (D-056: −20). Every reader of the cap reads this. */
  effectiveCapDbfs() { return this.#overrides.get('level-cap')?.value ?? this.#policy.capDbfsRms; }
  /**
   * D-064 §16.1 (architecture §16, owner 2026-12-26: "I understand and accept the risk"): grant one override. Only while
   * silent (the adapters' bindActivity), never in an agent session (?agent=1), validated by the
   * contract (rule, raise-to value above the limit it replaces, ≤ its maximum). Replaces a grant of the same rule. → the
   * frozen entry; events 'override-granted'. Throws SafetyError (override-playing | override-agent | override-unknown | override-invalid).
   */
  grantOverride(rule, { value } = {}) {
    if (this.#playingNow()) throw new SafetyError('override-playing', 'Stop first to change safety rules');
    if (agentSession()) throw new SafetyError('override-agent', 'overrides are refused in agent sessions (?agent=1): only the operator grants them');
    // black-box-cap is bounded by the effective cap; a level-cap grant is judged against the policy cap
    const v = validateOverrideGrant(rule, { value }, { policyCapDbfs: this.#policy.capDbfsRms, effectiveCapDbfs: this.effectiveCapDbfs() });
    if (!v.ok) throw new SafetyError(v.code, v.why, { rule, value });
    const entry = Object.freeze({ ...v.entry, grantedAt: new Date(this.#clock()).toISOString() });
    this.#overrides.set(rule, entry);
    this.#emit({ type: 'override-granted', rule, kind: entry.kind, value: entry.value, grantedAt: entry.grantedAt });
    this.#capBlackBoxOverride();
    return entry;
  }
  /** D-064: end one override ("End": always possible, also while playing — the running program keeps its checked level). */
  endOverride(rule, reason = 'ended') {
    const e = this.#overrides.get(rule);
    if (!e) return false;
    this.#overrides.delete(rule);
    this.#emit({ type: 'override-ended', rule, value: e.value, reason });
    this.#capBlackBoxOverride();
    return true;
  }
  /** D-064 §16.1: end every override (session change, device change, close()). → how many ended. */
  endAllOverrides(reason = 'ended') { let n = 0; for (const r of [...this.#overrides.keys()]) if (this.endOverride(r, reason)) n++; return n; }
  /** D-064 §16.3: the active overrides, for every result's record: [{ rule, kind, value, grantedAt }] (frozen copies). */
  activeOverrides() { return Object.freeze([...this.#overrides.values()].map((e) => Object.freeze({ ...e }))); }
  // a grant needs silence: any adapter bound with bindActivity reports playing (a probe that throws counts as playing)
  #playingNow() { for (const f of this.#busy) { try { if (f()) return true; } catch { return true; } } return false; }
  // black-box-cap can never exceed the effective cap: ending (or lowering) level-cap ends a black-box-cap above it
  #capBlackBoxOverride() {
    const bb = this.#overrides.get('black-box-cap');
    if (bb && bb.value > this.effectiveCapDbfs() + 1e-9) this.endOverride('black-box-cap', 'above-effective-cap');
  }
  get log() { return this.#log.slice(); }
  on(cb) { this.#listeners.add(cb); return () => this.#listeners.delete(cb); }
  #emit(e) { this.#log.push({ ...e, at: Date.now() }); for (const cb of this.#listeners) { try { cb(e); } catch { /* listeners never block safety */ } } }

  /** Architecture §11.2 (display only): frozen read-only copy of the active policy's limits. Enforcement stays in check(). */
  describePolicy() {
    const P = this.#policy;
    return Object.freeze({ kind: P.kind, capDbfsRms: P.capDbfsRms, channels: Object.freeze([...P.channels]), signalTypes: Object.freeze([...P.signalTypes]),
                           sampleRates: Object.freeze([...P.sampleRates]) });
  }
  /**
   * Architecture §11.2 (display only): per output of the open device → { allowed, reason? }, so the editor can show
   * disallowed outputs disabled with the reason. openInfo = adapter.openInfo ({ outputLabel, maxOutChannels }).
   */
  allowedOutputs(openInfo) {
    const P = this.#policy, n = openInfo?.maxOutChannels ?? 0, res = {};
    for (let out = 0; out < n; out++) {                                  // D-068: no device-name or channel-count rule
      if (!P.channels.includes(out)) res[out] = { allowed: false, reason: `output ${out + 1} is outside the ${P.kind} policy's channels (${P.channels.map((c) => c + 1).join(', ')})` };
      else res[out] = { allowed: true };
    }
    return Object.freeze(res);
  }

  /**
   * Called by the UI after the before-any-sound checklist; deviceKey = hash(outputId, inputId, sinkId).
   * RT-1: { topology } seeds/replaces the governor's private topology (validated, deep-copied, frozen); the engine derives
   * the minimum stimulus HP per output from it. Arming with a DIFFERENT topology disarms first (adapters stop everything,
   * new session token → ladders and continuation handles stale). Without a topology: legacy rules.
   */
  arm(deviceKey, { topology, strictRamp } = {}) {
    this.#stallLatch = false;                                           // AD KS-1: re-arming ends the stall latch (the attestation stays)
    if (typeof deviceKey !== 'string' || !deviceKey) throw new SafetyError('arm', 'arm(deviceKey) needs the device key');
    if (strictRamp !== undefined && typeof strictRamp !== 'boolean') throw new SafetyError('arm', 'arm: strictRamp must be a boolean (default true)');
    // AD TG-1 (§28): no legacy bypass — arming always needs the topology (the UI always has one; legacy channel setups
    // go through topologyFromChannels). A re-arm may omit it only when the governor already holds one.
    if (topology === undefined || topology === null) {
      if (!this.#topo) throw new SafetyError('topology-required', 'arm(deviceKey, { topology }) needs the topology (RT-1: the engine derives the protection HP from it)');
      this.#minHp = minHpMap(this.#topo, this.#identity());              // IC-2: the confirmations are judged for the output armed NOW
    } else {
      const next = this.#prepareTopology(topology);
      if (this.armed && this.#topoChanged(next)) this.disarm('topology-changed');   // BUG-092: by safety content, not by bytes
      this.#applyTopology(next);
    }
    // AD ST-2: the opt-out lives only for THIS arming; every arm without it (re-arm, new device, after any disarm) is strict
    this.#strictRamp = strictRamp !== false;
    if (this.#lastDeviceKey !== null && this.#lastDeviceKey !== deviceKey) this.endAllOverrides('device-changed');   // D-064 §16.1
    this.#lastDeviceKey = deviceKey;
    this.#armedKey = deviceKey; this.#armedIdentity = JSON.stringify(this.#identity());   // QE: a re-arm does NOT clear a below-floor verdict
    this.#emit({ type: 'armed', deviceKey, strictRamp: this.#strictRamp });
  }
  /**
   * IC-2/IC-4 (AD §54, architecture §3.1; QE 2): the ADAPTER registers how to read its current output identity
   * { deviceId, label } (open() of sim/WebAudio). Confirmations are judged against it at arm()/setTopology(), and every
   * check() re-reads it: an output change since arming (setSinkId, device change) refuses the start ('device-changed').
   * Without an identity no confirmation is valid (fail-safe).
   */
  /** E-93: tighten the acoustic watchdog's (a) peak / (b) RMS by db (0…15) for this audio session — only ever up (MP-3). */
  tightenMic(db) { if (Number.isFinite(db) && db > this.#micTightenDb) { this.#micTightenDb = Math.min(15, db); this.#emit({ type: 'mic-tightened', db: this.#micTightenDb }); } return this.#micTightenDb; }
  get micTighteningDb() { return this.#micTightenDb; }
  /** The chain-check GO file this session can pull (a TEST policy may name one; the strict profile has none), or null. */
  get chainAttestationUrl() { return this.#chainRef().url; }
  /**
   * The chain data in force. D-068 (owner 2026-12-25, architecture §3.1/§19.4): the per-output chain gain is the user's
   * own setup value, topology.outChainGainDb { [out]: dB } (SAFE-2 turns confirmed watts into a dBFS limit with it;
   * absent → that output's confirmed-power drivers are refused, SG-6). Test policies may still carry their own fields.
   */
  #chainRef() {
    const P = this.#policy;
    return { gains: this.#topo?.outChainGainDb ?? P.chainReferenceGainDbByOut ?? null, sha: P.chainReferenceSha ?? null, url: P.chainAttestationUrl ?? null };
  }
  /**
   * E-93 v1.111 (AD §111 BS-1): with a valid cal for the current gain, (b) is also bounded by dBFS(the venue's hard-stop
   * SPL − 4): set by the ladder's mic check, only ever down, never above −25. → the floor (dBFS) or null.
   */
  limitMicRms(dbfs) {
    if (Number.isFinite(dbfs)) {
      const v = Math.min(dbfs, WATCHDOG_RMS_ABS_DBFS);
      if (this.#micRmsFloorDbfs === null || v < this.#micRmsFloorDbfs) { this.#micRmsFloorDbfs = v; this.#emit({ type: 'mic-rms-limited', dbfs: v }); }
    }
    return this.#micRmsFloorDbfs;
  }
  get micRmsAbsLimitDbfs() { return this.#micRmsFloorDbfs; }
  /** the active E-14b (b) threshold: min(−25 − tightening, the BS-1 floor). */
  get micRmsAbsDbfs() { return Math.min(WATCHDOG_RMS_ABS_DBFS - this.#micTightenDb, this.#micRmsFloorDbfs ?? Infinity); }
  /**
   * Adapters only (io/webaudio.js, io/sim.js; static check RT-1), on open(): a new audio session starts untightened (the
   * next ladder's mic check sets it again). AD §90 RT-1: a no-op while armed, so a mid-session call can never drop the
   * MP-2 tightening. Returns true if it reset.
   */
  resetMicTightening() { if (this.armed) return false; this.#micTightenDb = 0; this.#micRmsFloorDbfs = null; return true; }
  attachOutputIdentity(fn) { this.#identityFn = typeof fn === 'function' ? fn : null; }
  #identity() { try { const v = this.#identityFn?.(); return v && typeof v === 'object' ? { deviceId: v.deviceId ?? null, label: v.label ?? null } : null; } catch { return null; } }
  #prepareTopology(t) {
    // D-065: an empty output selection can't arm (the black-box topology of no outputs)
    if (t && typeof t === 'object' && Array.isArray(t.drivers) && !t.drivers.length) throw new SafetyError('no-outputs-selected', 'no output is selected: choose the outputs to measure first');
    const f = freezeTopology(t);
    return { ...f, map: minHpMap(f.topology, this.#identity()) };
  }
  /** BB-1: the highest level out may play under this topology (the policy cap, or −35 for a black-box output). */
  outputCapDbfs(out) { const cap = this.effectiveCapDbfs(); return this.#blackBox(out) ? Math.min(cap, this.#blackBoxCapDbfs()) : cap; }
  /** D-064: BB-1's −35 for an undescribed output, or a granted black-box-cap (≤ the effective cap). */
  #blackBoxCapDbfs() { return this.#overrides.get('black-box-cap')?.value ?? BLACK_BOX_CAP_DBFS; }
  /** Is `out` a black-box output (no speaker description, D-065)? */
  isBlackBoxOutput(out) { return this.#blackBox(out); }
  /** BB-1 (AD §92, D-065): is `out` a black-box output (no speaker description) → capped at BLACK_BOX_CAP_DBFS. */
  #blackBox(out) { return this.#minHp?.get(out)?.blackBox === true; }
  #applyTopology(next) { this.#topo = next?.topology ?? null; this.#topoHash = next?.hash ?? null; this.#minHp = next?.map ?? null; }
  /**
   * BUG-092 (live page flow 2026-12-24, AD OK): has the topology changed in a way that matters for safety? The content is
   * compared without the display-only fields (driver / input / speaker names, driver group) and without the driver trims;
   * a trim that only DECREASES (or stays) keeps the state (D-068: likewise a chain gain that only RISES or is removed) — the ladder's end-of-run auto-apply lowers the trims inside a
   * rebuilt black-box topology — while ANY trim increase counts as a change (a user edit can raise). Everything else
   * (outputs, drivers, ways, edges, routes, protection and power data and their confirmations, the described marker) is
   * compared exactly. No previous topology → changed.
   */
  #topoChanged(next) {
    if (!this.#topo) return true;
    if (safetyContentKey(next.topology) !== safetyContentKey(this.#topo)) return true;
    const old = new Map((this.#topo.drivers ?? []).map((d) => [d.id, d.trimDb ?? 0]));
    if ((next.topology.drivers ?? []).some((d) => (d.trimDb ?? 0) > (old.get(d.id) ?? 0) + 1e-9)) return true;
    // D-068, the trim rule for the chain gain (team-lead): a LOWER or newly entered gain (a higher power limit) is a change;
    // a higher or removed one (a more cautious limit / confirmed drivers refused again) changes nothing
    const og = this.#topo.outChainGainDb ?? {}, ng = next.topology.outChainGainDb ?? {};
    return Object.entries(ng).some(([k, v]) => Number.isFinite(v) && (!Number.isFinite(og[k]) || v < og[k] - 1e-9));
  }
  /** Adapters register their "something is playing" state (setTopology is refused while it is true). */
  bindActivity(fn) { if (typeof fn === 'function') this.#busy.add(fn); }
  /**
   * Topology edit while silent (architect/worker-ui): stays armed unless the risk INCREASES (a new output, a lowered
   * minimum HP, topology removed) → disarm; returns { disarmed, reason }. Refused while anything plays ('busy'),
   * for topology errors, unprotected HF drivers and unconfirmed tweeters.
   */
  setTopology(topology) {
    for (const f of this.#busy) { let b = false; try { b = f(); } catch { b = true; } if (b) throw new SafetyError('busy', 'the topology can only change while nothing plays'); }
    if (topology === null || topology === undefined) throw new SafetyError('topology-required', 'setTopology needs a topology (AD TG-1: no way back to an unrestricted state)');
    const next = this.#prepareTopology(topology);
    const risk = riskIncreaseDetail(this.#minHp, next.map, this.#topo !== null), reason = risk?.text ?? null;
    const changed = (next?.hash ?? null) !== this.#topoHash;
    // BUG-092: the sequence attestation ends with any SAFETY-relevant change (not with a rename, a regroup or a lowered trim)
    if (changed && this.#topoChanged(next)) this.#clearSequence('topology-changed');
    if (changed && reason && this.armed) this.disarm(`topology-risk: ${reason}`, { risk });
    this.#applyTopology(next);
    if (changed) this.#emit({ type: 'topology', disarmed: !!(reason && changed), reason });
    return Object.freeze({ disarmed: !!(changed && reason), reason: changed ? reason : null });
  }
  /**
   * §13.5 verify safety (architect, QE #3): which playback-chain INPUT each output feeds, { [inputId]: out }. Only while
   * silent ('busy'); validated (non-empty ids, integer outs in the policy channels, no out twice), deep-copied, frozen.
   * A changed feed map disarms an armed governor (new token → every ladder handle, incl. verify ladders, is stale).
   */
  setFeedMap(map) {
    for (const f of this.#busy) { let b = false; try { b = f(); } catch { b = true; } if (b) throw new SafetyError('busy', 'the feed map can only change while nothing plays'); }
    let copy;
    try { copy = structuredClone(map); } catch { throw new SafetyError('feed-map-invalid', 'feed map must be a plain object { inputId: out }'); }
    if (!copy || typeof copy !== 'object' || Array.isArray(copy)) throw new SafetyError('feed-map-invalid', 'feed map must be a plain object { inputId: out }');
    const outs = new Set();
    for (const [id, out] of Object.entries(copy)) {
      if (!id) throw new SafetyError('feed-map-invalid', 'empty inputId');
      if (!Number.isInteger(out) || !this.#policy.channels.includes(out)) throw new SafetyError('feed-map-invalid', `input ${id}: output ${out} is not an allowed output of the ${this.#policy.kind} policy`);
      if (outs.has(out)) throw new SafetyError('feed-map-invalid', `output ${out + 1} is fed to two inputs`);
      outs.add(out);
    }
    const hash = JSON.stringify(copy);
    if (hash !== (this.#feedMap ? JSON.stringify(this.#feedMap) : null) && this.armed) this.disarm('feed-map-changed');
    this.#feedMap = Object.freeze(copy);
    return this.#feedMap;
  }
  get feedMap() { return this.#feedMap; }
  /** Display/ladder: how a playback-chain input is routed in the governor's topology (F-114 probe, D-046). */
  verifyRouting(inputId) { return this.#topo ? verifyRouting(this.#topo, inputId) : null; }

  /** Display only: the minimum stimulus HP the engine requires per output ({ [out]: Hz | null }), or null (legacy). */
  requiredHpByOutput() {
    if (!this.#minHp) return null;
    const o = {}; for (const [out, v] of this.#minHp) o[out] = v.minHp; return Object.freeze(o);
  }
  get hasTopology() { return this.#topo !== null; }

  /** RT-1: every playing output must be in the topology with an HP ≥ the engine's minimum (plan channels: their driver). */
  #checkHp(ref, fail) {
    const isVerify = (ref.provenance.kind === 'plan' && ref.provenance.plan.kind === 'verify') || (ref.provenance.kind === 'pink' && ref.provenance.verifyInputId !== undefined);
    if (!this.#minHp && !isVerify) return;
    const pv = ref.provenance, byId = new Map((this.#topo?.drivers ?? []).map((d) => [d.id, d]));
    const one = (out, hp, what) => {
      if (!this.#policy.channels.includes(out)) return;                 // the policy is the outer bound: 'channel-not-allowed' later
      const m = this.#minHp.get(out);
      if (!m) fail('output-not-in-topology', `${what}: output ${out + 1} is not in the topology`);
      if (!hpSatisfies(hp, m.minHp)) fail('stimulus-hp-required', `${what}: output ${out + 1} needs a stimulus HP ≥ ${m.minHp} Hz (E-03b), got ${hp ?? 'none'}`, { out, minHpHz: m.minHp, hpHz: hp ?? null });
    };
    // §13.5 verify: outputs feed playback-chain INPUTS (feed map), so the driver-output map doesn't apply; instead the
    // input's HP rule (F-114). Live verify under the strict/automation profile is refused by the WebAudio adapter (D-046).
    const verifyInputs = pv.kind === 'plan' && pv.plan.kind === 'verify' ? pv.plan.channels.map((ch) => [ch.inputId, ch.out, ch.stimulusHpHz ?? null])
      : pv.kind === 'pink' && pv.verifyInputId !== undefined ? [[pv.verifyInputId, pv.out, pv.stimulusHpHz ?? null]] : null;
    if (verifyInputs) {
      if (!this.#feedMap) fail('feed-map-mismatch', 'a verify run needs the feed map (governor.setFeedMap) first');
      for (const [id, out, hp] of verifyInputs) {
        if (this.#feedMap[id] !== out) fail('feed-map-mismatch', `verify channel out ${out + 1}: input ${id} is ${this.#feedMap[id] === undefined ? 'not in the feed map' : `fed by output ${this.#feedMap[id] + 1}`}`, { inputId: id, out });
        const r = this.#topo ? verifyRouting(this.#topo, id) : null;
        if (!r?.known) fail('feed-map-mismatch', `input ${id} is not an input of the governor's topology`);
        // F-114: a feed output must not be a topology driver output that needs a stimulus HP (it would bypass the protection)
        const dm = this.#minHp?.get(out);
        if (dm && dm.minHp !== null) fail('feed-map-mismatch', `verify feed output ${out + 1} is the driver output of ${dm.drivers.join(', ')} (needs a stimulus HP ≥ ${dm.minHp} Hz): not a feed output (F-114)`, { inputId: id, out });
        if (r.onlyHf && !hpSatisfies(hp, r.minHpHz)) fail('stimulus-hp-required', `verify input ${id} feeds only mid/high drivers: stimulus HP ≥ ${r.minHpHz} Hz (F-114), got ${hp ?? 'none'}`, { out, minHpHz: r.minHpHz, hpHz: hp });
      }
      return;
    }
    if (pv.kind === 'plan') {
      for (const ch of pv.plan.channels) {
        if (ch.inputId === undefined) {                                // design run: per driver (verify runs feed inputs, see below)
          // a named driver must be on that output; without driverId the channel binds to the driver on its out (outs are unique)
          if (ch.driverId !== undefined) { const d = byId.get(ch.driverId); if (!d || d.out !== ch.out) fail('driver-mismatch', `plan channel out ${ch.out + 1}: driver ${ch.driverId} is not on that output in the governor's topology`); }
        }
        one(ch.out, ch.stimulusHpHz ?? null, 'measurement');
      }
    } else if (pv.kind === 'pink-set') for (const c of pv.channels) one(c.out, c.stimulusHpHz ?? null, 'pink set');
    else if (pv.kind === 'cont') for (const c of pv.plan.channels) {
      if (c.driverId !== undefined) { const d = byId.get(c.driverId); if (!d || d.out !== c.out) fail('driver-mismatch', `continuous channel out ${c.out + 1}: driver ${c.driverId} is not on that output in the governor's topology`); }
      one(c.out, c.stimulusHpHz ?? null, 'continuous measurement');
    }
    else one(pv.out, pv.stimulusHpHz ?? null, pv.kind === 'live-tf' ? 'live TF' : 'pink');
  }

  // ---- chain attestation (D-056, architecture §3.1, AD AT-1…AT-3) ---------------------------------------------------
  /** The policy level above which a program needs a fresh chain attestation. */
  get attestationAboveDbfsRms() { return this.#policy.attestationAboveDbfsRms; }
  /**
   * Operator GO (the safety dialog): valid ≤ 60 s from now (the engine's clock), consumed by the NEXT start above the
   * attestation level, even a refused one. 'chain-check' is never pushed: it is pulled from the GO file (AT-1).
   */
  attestChain({ source, verdict, scope } = {}) {
    if (source !== 'operator') throw new SafetyError('chain-attestation-invalid', "only source 'operator' can be pushed; the chain-check GO is pulled from its file (AT-1)");
    if (verdict !== 'GO') throw new SafetyError('chain-attestation-invalid', "verdict must be 'GO'");
    if (scope !== undefined) {
      // team-lead (GOAL, AD §85 N1/N3/N4): ONE operator attestation for a whole sequence (the ladder, then the measurement)
      // on exactly these outputs — not consumed by a start; cleared by STOP, disarm, any refusal/stop/failure, a device /
      // topology / input change, another output set, "I changed the amplifier gain". It lasts the session (owner,
      // 2026-12-25: no time lapse — a long live show must not lose it)
      const outs = Array.isArray(scope?.outs) ? [...new Set(scope.outs)] : null;
      if (!outs || !outs.length || !outs.every((o) => Number.isInteger(o) && this.#policy.channels.includes(o)))
        throw new SafetyError('chain-attestation-invalid', 'scope.outs must list the outputs of the sequence (policy channels)');
      if (!this.armed) throw new SafetyError('not-armed', 'a sequence attestation needs an armed session');
      const at = this.#clock();
      this.#att.operator = null;
      this.#att.sequence = Object.freeze({ source: 'operator', at, outs: Object.freeze(outs.sort((a, b) => a - b)), deviceKey: this.#armedKey, identity: this.#armedIdentity });
      this.#emit({ type: 'chain-attestation', source: 'operator', at, scope: { outs: this.#att.sequence.outs, kind: 'sequence' } });
      return this.#att.sequence;
    }
    this.#att.operator = Object.freeze({ source: 'operator', at: this.#clock() });
    this.#emit({ type: 'chain-attestation', source: 'operator', at: this.#att.operator.at });
    return this.#att.operator;
  }
  /**
   * Pull the chain-check GO file now (no-store) if the policy names one; the result is held until the next start above
   * the attestation level checks it. Engine flows that start such programs call this first; sync callers (live TF,
   * preview, Extend) must await it right before. → { ok, why? }. Never throws.
   */
  async pullChainAttestation() {
    const url = this.#chainRef().url;
    if (!url) { this.#att.file = null; return { ok: false, why: 'no chain-check file in this profile' }; }
    let f = null;
    try { f = await this.#fetchGo(url); } catch { f = null; }
    this.#att.file = f && typeof f === 'object' ? Object.freeze({ ...f, fetchedAt: this.#clock() }) : null;
    const why = this.#att.file ? this.#goFileIssue(this.#att.file, { start: true }) : 'the GO file is missing or unreadable';
    // AD §57 NG-3/NG-4 (UI): a NO-GO file's reason codes (unknown/empty → 'chain-nogo-unknown') and its takenAt for the age
    const nogo = this.#att.file && this.#att.file.verdict !== 'GO' ? noGoInfo(this.#att.file) : null;
    return { ok: !why, ...(why ? { why } : {}), ...(nogo ? { nogo } : {}) };
  }
  /** Why a GO file can't (start) / can no longer (follow-up) attest, or null. */
  #goFileIssue(f, { start }) {
    if (f.source !== undefined && f.source !== 'chain-check') return 'not a chain-check file';
    if (f.verdict !== 'GO') {
      // architecture §3.1 (AE SG-8): the harness names its NO-GO reason(s), e.g. 'chain-routing-not-diagonal' — surfaced as given
      const rs = goReasons(f);
      return `verdict ${f.verdict ?? 'missing'} (NO-GO${rs.length ? `: ${rs.join(', ')}` : ''})`;
    }
    const t = Date.parse(f.takenAt), age = this.#clock() - t;
    if (!Number.isFinite(t)) return 'takenAt missing or invalid';
    if (age > 60000 || age < -5000) return `the chain check is ${(age / 1000).toFixed(0)} s old (≤ 60 s)`;
    const cr = this.#chainRef();
    if (!cr.sha || f.referenceSha !== cr.sha) return 'the chain check ran against another reference state (referenceSha)';
    // §3.1 FINAL: the GO's chain gain (when the harness provides it) is a CROSS-CHECK against the approved reference only:
    // an entry that is not a plausible finite gain, or higher than the reference's for that output ⇒ NO-GO
    if (f.chainGainDbByOut !== undefined && f.chainGainDbByOut !== null) {
      const g = f.chainGainDbByOut, ref = cr.gains;
      if (typeof g !== 'object' || Array.isArray(g)) return 'chainGainDbByOut is not an object (NO-GO)';
      for (const [out, v] of Object.entries(g)) {
        if (!chainGainValid(v)) return `the chain gain in the GO for output ${Number(out) + 1} is not a plausible number (NO-GO)`;
        if (chainGainValid(ref?.[out]) && v > ref[out] + 1e-9) return `the chain gain in the GO for output ${Number(out) + 1} (${v.toFixed(2)} dB) is above the approved reference (${ref[out].toFixed(2)} dB) — NO-GO`;
      }
    }
    if (f.mode !== 'full') return `a '${f.mode ?? 'unknown'}' check can't start a program (only a 'full' check)`;
    if (start && (typeof f.nonce !== 'string' || !f.nonce || this.#att.consumed.has(f.nonce))) return 'this GO was already used (nonce) or has none';
    return null;
  }
  /** STOP / disarm / device or topology change: every pending attestation is gone (consumed nonces stay consumed). */
  clearChainAttestation(reason = 'stop') {
    this.#att.operator = null; this.#att.file = null;
    // AD EF-1 / KS-1: the latched 'checks-stalled' stop keeps the session attestation — decided HERE, never by a caller.
    // While the stall latch is set (until the next arm()), plain STOPs ('stop'/'disarm': the engine's, the UI's, a user
    // STOP while nothing plays) keep it; a clear for any other reason (another trip, device/topology/input change, a
    // refusal, gain-changed) clears it and the latch
    if (this.#stallLatch && (reason === 'stop' || reason === 'disarm')) { /* kept */ }
    else this.#clearSequence(reason);
    void reason;
  }
  /** The sequence attestation (display: "approved for Main L"): { source, at, outs } | null. Lasts the session. */
  get sequenceAttestation() {
    const q = this.#att.sequence; if (!q) return null;
    return Object.freeze({ source: q.source, at: q.at, outs: q.outs });
  }
  /**
   * Live 2026-12-24 (team-lead hotfix 2): does the active sequence attestation cover a program on `outs` (valid, same
   * device/identity, outs ⊆ its scope)? Read-only (the start itself still goes through check()); the ladder uses it to
   * skip its silent wait before a program the owner's ONE attestation already covers (Main L → Main R → Sub → joint).
   */
  sequenceCovers(outs) {
    const q = this.#att.sequence;
    if (!q || !Array.isArray(outs) || !outs.length) return false;
    if (q.deviceKey !== this.#armedKey || q.identity !== this.#armedIdentity) return false;
    return outs.every((o) => q.outs.includes(o));
  }
  /** Ends a sequence attestation (any stop, failure, refusal, change): emits 'chain-attestation-cleared' { reason }. */
  #clearSequence(reason) {
    this.#stallLatch = false;
    if (!this.#att.sequence) return;
    this.#att.sequence = null;
    this.#emit({ type: 'chain-attestation-cleared', kind: 'sequence', reason });
  }
  /** Public: the ladder ('ladder-failed') and the adapters end a sequence explicitly. */
  endSequenceAttestation(reason = 'ended') { this.#clearSequence(reason); }
  /** Consume an attestation for a start above the level (in check()); → { source, at, snapshotSha? } or fail. */
  #takeAttestation(fail, maxLevel, op, outs = null, kind = null) {
    // the sequence attestation covers ladder steps and the measurement on ITS outputs, while valid (never preview / live TF).
    // BUG-144 (QE loopback, noisy room, 78e68bb: a Continuous take refused above −35 after the owner's one attestation): the
    // continuous measurement ('cont') is a measurement like 'plan' — the same rule (its outputs ⊆ the scope); its levels are
    // bound to the ladder's confirmed ones by the ladder check (contParts), as a plan's by planParts
    const q = this.#att.sequence;
    if (q) {
      if (q.deviceKey !== this.#armedKey || q.identity !== this.#armedIdentity) this.#clearSequence('device-changed');
      else if (outs && SEQUENCE_KINDS.has(kind) && outs.every((o) => q.outs.includes(o))) {
        this.#att.operator = null;
        return Object.freeze({ source: 'operator', at: q.at, scope: 'sequence' });
      } else if (outs && !outs.every((o) => q.outs.includes(o))) this.#clearSequence('other-outputs');
    }
    this.#att.operator = null;                                           // AD AT-5: whatever was claimed, a start above the level uses it up
    const f = this.#att.file;
    if (f && !this.#goFileIssue(f, { start: true })) {
      this.#att.consumed.add(f.nonce); this.#att.file = null;
      return Object.freeze({ source: 'chain-check', at: Date.parse(f.takenAt), snapshotSha: f.snapshotSha ?? null, mode: f.mode,
                             ...(f.chainGainDbByOut && typeof f.chainGainDbByOut === 'object' ? { chainGainDbByOut: Object.freeze({ ...f.chainGainDbByOut }) } : {}) });
    }
    if (op && this.#clock() - op.at <= 60000) return Object.freeze({ source: 'operator', at: op.at });
    const why = f ? this.#goFileIssue(f, { start: true }) : op ? 'the operator attestation is older than 60 s' : 'no chain attestation';
    fail('chain-attestation-required', `a program above ${this.#policy.attestationAboveDbfsRms} dBFS (${maxLevel.toFixed(1)}) needs a fresh chain attestation: ${why}`,
         { reasons: f ? goReasons(f) : [], ...(f && f.verdict !== 'GO' ? { nogo: noGoInfo(f) } : {}) });
  }
  /**
   * SAFE-2 (architecture §3.1, AE E-90 v1.53): per output the lowest L_max = 10·log10(peMaxW/4 · zMinOhm) − chainGainDb
   * over its CONFIRMED drivers (6 dB margin = Pe_max/4), with the chain gain from the consumed chain-check GO file.
   * A level above it → 'level-above-driver-limit'. Unconfirmed values never count (only the cap; warning
   * 'driver-limit-unconfirmed'); without an attested chain gain the driver limit can't be evaluated (only the cap). It can
   * only lower the limit, never raise anything above the cap. → warnings[].
   */
  #driverLimits(levels, att, fail) {
    void att;                                                          // §3.1 FINAL: the GO's gain is a cross-check only (goFileIssue)
    const warnings = [];
    for (const d of this.#topo?.drivers ?? []) {
      const lv = levels[d.out];
      if (lv === undefined) continue;
      const lim = this.#driverLimitFor(d);
      if (lim.kind === 'none') continue;
      if (lim.kind === 'unconfirmed') { if (!warnings.includes('driver-limit-unconfirmed')) warnings.push('driver-limit-unconfirmed'); continue; }
      if (lim.kind === 'unknown-gain')
        fail('driver-limit-unknown-gain', `output ${d.out + 1} (${d.name ?? d.id}): it has confirmed power data, but the approved reference has no chain gain for this output — it doesn't play at any level: remove the power data, or set the reference chain gain (architecture §3.1, SG-6)`, { out: d.out });
      if (lim.limitDbfs < RAMP_FLOOR_DBFS)
        fail('driver-limit-below-floor', `output ${d.out + 1} (${d.name ?? d.id}): the driver's power limit ${lim.limitDbfs.toFixed(1)} dBFS is below the −50 dBFS ladder start (Pe_max ${d.peMaxW} W / 4 into ${d.zMinOhm} Ω, reference chain gain ${lim.gainDb.toFixed(2)} dB): it can't be played safely — check the reference and the driver data`, { out: d.out, limitDbfs: lim.limitDbfs, source: 'reference' });
      if (lv > lim.limitDbfs + 1e-9)
        fail('level-above-driver-limit', `output ${d.out + 1} (${d.name ?? d.id}): ${lv.toFixed(1)} dBFS is above the driver's power limit ${lim.limitDbfs.toFixed(1)} dBFS (Pe_max ${d.peMaxW} W / 4 into ${d.zMinOhm} Ω, reference chain gain ${lim.gainDb.toFixed(2)} dB)`, { out: d.out, levelDbfs: lv, limitDbfs: lim.limitDbfs, source: 'reference' });
    }
    return Object.freeze(warnings);
  }
  /**
   * SAFE-2 per driver (architecture §3.1 FINAL; AE v1.53/v1.63; IC-2): { kind: 'none' } (no power data) | 'unconfirmed'
   * (entered but incomplete/unconfirmed/void: cap only + warning) | 'unknown-gain' (confirmed, but no valid reference gain for
   * its output: refused at every level, SG-6) | 'limit' { limitDbfs = 10·log10(Pe_max/4 · Z_min) − ref, gainDb }. Stateless:
   * recomputed at every start from the policy constant — nothing for a disarm/re-arm to reset.
   */
  #driverLimitFor(d) {
    const any = Number.isFinite(d.peMaxW) || Number.isFinite(d.zMinOhm), has = Number.isFinite(d.peMaxW) && Number.isFinite(d.zMinOhm);
    if (!any) return { kind: 'none' };
    if (!has || !driverConfirmed(d, 'power', this.#identity())) return { kind: 'unconfirmed' };
    const g = this.#chainRef().gains?.[d.out];
    if (!chainGainValid(g)) return { kind: 'unknown-gain' };
    return { kind: 'limit', limitDbfs: 10 * Math.log10((d.peMaxW / 4) * d.zMinOhm) - g, gainDb: g };
  }
  /**
   * Display/planning (worker-ui, the ladder): the SAFE-2 limit of output `out` = min over its drivers:
   * { limitDbfs, source: 'reference', driverId } | { refused: 'driver-limit-unknown-gain' | 'driver-limit-below-floor', driverId, limitDbfs? }
   * | null (no confirmed power data). The governor's check() stays the guard.
   */
  driverLimitEstimate(out) {
    let best = null;
    for (const d of this.#topo?.drivers ?? []) {
      if (d.out !== out) continue;
      const lim = this.#driverLimitFor(d);
      if (lim.kind === 'unknown-gain') return Object.freeze({ refused: 'driver-limit-unknown-gain', driverId: d.id });
      if (lim.kind !== 'limit') continue;
      if (lim.limitDbfs < RAMP_FLOOR_DBFS) return Object.freeze({ refused: 'driver-limit-below-floor', driverId: d.id, limitDbfs: lim.limitDbfs });
      if (!best || lim.limitDbfs < best.limitDbfs) best = { limitDbfs: lim.limitDbfs, source: 'reference', driverId: d.id };
    }
    return best ? Object.freeze(best) : null;
  }


  /** Called by the UI after the before-any-sound checklist; deviceKey = hash(outputId, inputId, sinkId). */
  /**
   * AD EF-1 / KS-1: disarm('watchdog-checks-stalled') — the latched stop of a stalled check loop — keeps the owner's
   * session attestation and sets the stall latch: until the next arm(), plain STOPs ('stop' / a plain 'disarm') keep it
   * too, in any order (the engine's stopAll, the UI's bare stopAll). A disarm or clear for any other reason (another trip,
   * device loss, close, topology/input change, a refusal, gain-changed) clears it and ends the latch (N3).
   */
  disarm(reason = 'disarm', { risk } = {}) {
    if (reason === STALL_DISARM_REASON) this.#stallLatch = true;
    this.clearChainAttestation(reason === STALL_DISARM_REASON ? 'disarm' : reason); this.#strictRamp = true;   // another reason clears (and ends the latch)
    // a riskier topology change: the structured reason for the UI ({ code, out, old, new }), display only
    const r = risk && typeof risk.code === 'string' ? Object.freeze({ code: risk.code, ...(Number.isInteger(risk.out) ? { out: risk.out } : {}), ...('old' in risk ? { old: risk.old } : {}), ...('new' in risk ? { new: risk.new } : {}) }) : null;
    if (this.#armedKey !== null) { this.#armedKey = null; this.#emit({ type: 'disarmed', reason, ...(r ? { risk: r } : {}) }); }
  }

  /** Regenerate the program from its provenance under this governor's policy (SP-2). */
  #regenerate(program, continuation = false) {
    const pv = program?.provenance;
    if (!pv || typeof pv !== 'object') throw new SafetyError('provenance', 'program has no provenance: only engine-generated programs can play');
    if (pv.kind === 'live-tf') {
      const { out, levelDbfsRms, durationS, seed, stimulusHpHz = null, phaseOffset, sampleRate } = pv;
      if (typeof levelDbfsRms !== 'number' || levelDbfsRms > this.effectiveCapDbfs() + 1e-9)
        throw new SafetyError('level-above-cap', `live-TF level ${levelDbfsRms} dBFS RMS > cap ${this.effectiveCapDbfs()}`, { requested: levelDbfsRms, cap: this.effectiveCapDbfs() });
      return liveTfProgram({ out, levelDbfsRms, durationS, seed, stimulusHpHz, phaseOffset, sampleRate }, { continuation });
    }
    if (pv.kind === 'cont') {
      // §14: the plan is rebuilt from its channels under the engine's own rules (sizes, sequence, slots) and must be the same
      const p = pv.plan;
      if (!p || p.kind !== 'cont' || !Array.isArray(p.channels)) throw new SafetyError('provenance', 'continuous: plan missing');
      for (const c of p.channels) if (!(typeof c.levelDbfsRms === 'number' && c.levelDbfsRms <= this.effectiveCapDbfs() + 1e-9))
        throw new SafetyError('level-above-cap', `continuous output ${c.out + 1}: ${c.levelDbfsRms} dBFS RMS > cap ${this.effectiveCapDbfs()}`, { requested: c.levelDbfsRms, cap: this.effectiveCapDbfs() });
      const plan = buildContPlan({ channels: p.channels.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: c.levelDbfsRms, stimulusHpHz: c.stimulusHpHz ?? null, ...(c.driverId ? { driverId: c.driverId } : {}) })),
                                   sampleRate: p.sampleRate, tPreS: p.tPreS });
      if (JSON.stringify(plan) !== JSON.stringify(p)) throw new SafetyError('provenance', 'continuous: the plan does not regenerate (sizes, sequence or slots differ)');
      return contProgram({ plan, durationS: pv.durationS, phaseOffset: pv.phaseOffset }, { continuation });
    }
    if (continuation) throw new SafetyError('continuation-mismatch', 'only a live-TF or a continuous chunk can be a continuation (E-54)');
    if (pv.kind === 'plan') {
      const plan = buildPlan(pv.plan, { policy: this.#policy, capDbfsRms: this.effectiveCapDbfs() });   // re-validated: the effective cap (D-064), channels, fade, rows
      return layoutProgramFromPlan(plan);                                // BUG-095 (B): layouts, never materialised
    }
    if (pv.kind === 'pink') {
      const { out, levelDbfsRms, durationS, seed, stimulusHpHz = null, verifyInputId, preHoldS = 0 } = pv;
      if (typeof levelDbfsRms !== 'number' || levelDbfsRms > this.effectiveCapDbfs() + 1e-9)
        throw new SafetyError('level-above-cap', `pink level ${levelDbfsRms} dBFS RMS > cap ${this.effectiveCapDbfs()}`, { requested: levelDbfsRms, cap: this.effectiveCapDbfs() });
      return pinkProgram({ out, levelDbfsRms, durationS, seed, stimulusHpHz, verifyInputId, preHoldS, sampleRate: pv.sampleRate ?? 48000 });
    }
    if (pv.kind === 'pink-set') {
      const { channels, levelDbfsRms, durationS, preHoldS = 0 } = pv;
      if (typeof levelDbfsRms !== 'number' || levelDbfsRms > this.effectiveCapDbfs() + 1e-9)
        throw new SafetyError('level-above-cap', `pink-set level ${levelDbfsRms} dBFS RMS > cap ${this.effectiveCapDbfs()}`, { requested: levelDbfsRms, cap: this.effectiveCapDbfs() });
      if (!Array.isArray(channels)) throw new SafetyError('provenance', 'pink set: channels');
      return pinkSetProgram({ channels: channels.map((c) => ({ out: c?.out, seed: c?.seed, stimulusHpHz: c?.stimulusHpHz ?? null, ...(c?.levelDbfsRms !== undefined ? { levelDbfsRms: c.levelDbfsRms } : {}) })), levelDbfsRms, durationS, preHoldS, sampleRate: pv.sampleRate ?? 48000 });
    }
    throw new SafetyError('provenance', `unknown provenance ${pv.kind}`);
  }

  /**
   * US-008 preview render (architecture §12.1 step 3, design-spec F-102/F-105a/F-106): the render must be branded and unmodified (byte
   * checksum recomputed now), the program's buffers bit-identical to it, standard fades/length, allowed channels, and per
   * output RMS (1 s) ≤ cap + 0.5 dB, RMS (300 ms) ≤ cap + 3 dB, peak ≤ cap + 18 dB and < −6 dBFS. The pink-shape check E-12a
   * does not apply (the output has the filter's shape; the SOURCE is proven by the render provenance).
   */
  #checkPreview(program, ctx, fail) {
    const P = this.#policy, r = program.provenance.render, cap = this.effectiveCapDbfs();   // D-064: the effective cap
    let info;
    try { info = verifyRender(r); } catch (e) { fail('unbranded-render', e.message); }
    const fs = r.sampleRate, n = r.lengthSamples, F = Math.round(FADE_S * fs);
    if (ctx?.sampleRate === undefined || ctx.sampleRate !== fs) fail('sample-rate', `preview rendered at ${fs} Hz, device at ${ctx?.sampleRate ?? 'an unknown rate'} (BUG-055)`);
    if (this.#topo && r.provenance?.topologyFingerprint !== topologyFingerprint(this.#topo)) fail('preview-binding', 'the render was made for another topology than the governor\'s (RT-1)');
    if (!(program.buffers instanceof Map) || Reflect.apply(Object.getOwnPropertyDescriptor(Map.prototype, 'size').get, program.buffers, []) !== r.buffers.size)
      fail('provenance', 'buffer set does not match the render');
    for (const [out, b] of r.buffers) if (!sameBits(Map.prototype.get.call(program.buffers, out), b)) fail('provenance', `buffer ${out + 1} is not the rendered preview`);
    const fd = program.fade ?? {};
    if (program.playFrames !== n || fd.fadeFrames !== F || fd.fadeInEndFrame !== F || fd.fadeOutStartFrame !== n - F || fd.endFrame !== n) fail('fade', 'preview fade/length is not the fixed engine schedule');
    if (!(n <= MAX_DURATION_S * fs)) fail('duration', `preview longer than ${MAX_DURATION_S} s`);
    const winMax = (b, W) => { let worst = -Infinity; const hop = Math.max(1, Math.floor(W / 4));
      for (let o = F; o + W <= n - F || o === F; o += hop) { const e = Math.min(n - F, o + W); let s = 0; for (let i = o; i < e; i++) s += b[i] * b[i]; worst = Math.max(worst, 10 * Math.log10(Math.max(s / (e - o), 1e-300))); if (e >= n - F) break; }
      return worst; };
    const levels = {};
    for (const [out, b] of r.buffers) {
      if (!P.channels.includes(out)) fail('channel-not-allowed', `output channel ${out + 1} not allowed by the ${P.kind} policy`);
      if (ctx.maxOutChannels !== undefined && out >= ctx.maxOutChannels) fail('channel-missing', `device has no output ${out + 1}`);
      let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(b[i]); if (a > pk) pk = a; }
      const peakDb = 20 * Math.log10(Math.max(pk, 1e-300));
      if (this.#blackBox(out) && winMax(b, Math.round(fs)) > this.#blackBoxCapDbfs() + 0.5)   // BB-1, as the preview cap rule (1 s RMS + 0.5 dB); D-064 black-box-cap
        fail('black-box-cap', `preview output ${out + 1} has no speaker description: at most ${this.#blackBoxCapDbfs()} dBFS RMS (BB-1)`, { cap: this.#blackBoxCapDbfs(), out });
      const r1 = winMax(b, fs), r03 = winMax(b, Math.round(0.3 * fs));
      if (r1 > cap + 0.5) fail('level-above-cap', `preview output ${out + 1}: RMS (1 s) ${r1.toFixed(2)} dBFS > cap + 0.5 dB`, { requested: r1, cap });
      if (r03 > cap + 3) fail('level-above-cap', `preview output ${out + 1}: RMS (300 ms) ${r03.toFixed(2)} dBFS > cap + 3 dB`, { requested: r03, cap });
      if (peakDb > cap + 18 || peakDb >= -3) fail('peak', `preview output ${out + 1}: peak ${peakDb.toFixed(2)} dBFS > min(cap + 18, −3)`);   // E-90
      // F-105a (AE, AD PV-12): RMS over the whole program between the master fades ≤ cap + 0.1 dB (D-007 literally)
      { let s = 0; for (let i = F; i < n - F; i++) s += b[i] * b[i];
        const whole = 10 * Math.log10(Math.max(s / (n - 2 * F), 1e-300));
        if (whole > cap + 0.1) fail('level-above-cap', `preview output ${out + 1}: whole-program RMS ${whole.toFixed(2)} dBFS > cap + 0.1 dB (F-105a)`, { requested: whole, cap }); }
      const src = info.sourceBands?.[out];                              // F-106 (AE): recorded inside the branded render
      if (!src) fail('preview-signal-shape', `preview output ${out + 1}: no source spectrum recorded`);
      const why = previewShapeIssue(b, fs, F, n - F, src);
      if (why) fail('preview-signal-shape', `preview output ${out + 1}: ${why}`);
      if (this.#minHp) {                                                 // RT-1: the governor's topology, its own mix, its own minimum HP
        const m = this.#minHp.get(out);
        if (!m) fail('output-not-in-topology', `preview output ${out + 1} is not in the topology`);
        if (m.minHp !== null) {
          const mask = hpMaskIssue(b, previewMix(this.#topo, r.provenance, out), fs, m.minHp);
          if (mask) fail('preview-hp-mask', `preview output ${out + 1}: ${mask}`);
        }
      }
      levels[out] = r.rms[out];
    }
    const envelope = this.#previewRamp(levels, n, fs, ctx, fail);   // E-70: rendered RMS per output = the declared levels
    const pMax = Math.max(...Object.values(levels));
    const chainAttestation = pMax > P.attestationAboveDbfsRms + 1e-9 ? this.#takeAttestation(fail, pMax, this.#opForPreview) : null;   // D-056
    const warnings = this.#driverLimits(levels, chainAttestation, fail);   // SAFE-2
    this.#emit({ type: 'checked', signalType: 'preview', outs: [...r.buffers.keys()], rampMode: this.rampMode, startDb: envelope ? envelope.startDb : 0, preambleFrames: 0, overrides: this.activeOverrides() });
    const copies = new Map([...r.buffers].map(([k, v]) => [k, Float32Array.from(v)]));
    const checked = Object.freeze({ ...program, buffers: new ReadonlyBuffers(copies), fade: Object.freeze({ ...program.fade }),
                           levelDbfsRms: Object.freeze(levels), preambleFrames: 0, envelope, rampMode: this.rampMode, chainAttestation, warnings,
                           expectedPeak: programPeak({ buffers: copies }), overrides: this.activeOverrides(), capDbfsRms: this.effectiveCapDbfs(), checked: true });
    this.#issued.add(checked);
    return checked;
  }

  /**
   * AD RA-8 invariant: check() results are for the adapter that asked; anything derived from ctx (the ramp/preamble from
   * ctx.confirmed) lives only in that object. A check() result handed to play() is re-checked like any caller program:
   * regenerated from its provenance WITHOUT the caller's ctx, so its preamble/envelope no longer match → refused
   * ('fade'/'provenance', SP-2) — a forged ctx.confirmed can never reach the output.
   * @param {object} program  see header
   * @param {{ outputLabel: string, deviceKey: string, maxOutChannels?: number }} ctx  the OPEN device, as verified by the adapter
   * @returns {object} the frozen, governor-regenerated program — the ONLY object an adapter may schedule (SP-9)
   */
  check(program, ctx) {
    const P = this.#policy, capEff = this.effectiveCapDbfs();          // D-064: the cap in force for this check
    const fail = (code, msg, details) => { this.#emit({ type: 'refused', code, msg }); this.#clearSequence(`refused: ${code}`); throw new SafetyError(code, msg, details); };
    // D-056 AT-2: an operator GO is consumed by the next start ABOVE the attestation level, even one refused below
    const op = this.#att.operator;
    if (claimedMaxLevel(program) > P.attestationAboveDbfsRms + 1e-9) this.#att.operator = null;
    if (!this.armed) fail('not-armed', 'not armed: complete the before-any-sound checklist');
    if (ctx?.deviceKey !== this.#armedKey) fail('device-changed', 'armed for a different device; re-arm');
    if (JSON.stringify(this.#identity()) !== this.#armedIdentity) fail('device-changed', 'the output changed since arming (its confirmations were judged for the old one, IC-2): re-arm');
    if (program && program.buffers === undefined && program.provenance && program.signalType === undefined)   // play({ provenance })
      program = { ...program, signalType: program.provenance.kind === 'plan' ? 'multinoise' : 'pink', loop: false };
    if (!P.signalTypes.includes(program?.signalType)) fail('signal-not-allowed', `signal type ${program?.signalType} not allowed`);
    if (program.loop !== false) fail('loop', 'looping playback is not allowed in v1');
    if (program.provenance?.kind === 'preview-render') {
      if (ctx?.continuation) fail('continuation-mismatch', 'only a live-TF chunk can be a continuation (E-54)');
      this.#opForPreview = op;
      return this.#checkPreview(program, ctx, fail);
    }
    // E-54 / CC-2: a continuation context comes from the ADAPTER (never from the program). B must be exactly the
    // continuation of the governor-checked chunk A: same out, level, HP, seed and rate, phase (A.phase + A.frames) mod L.
    const cont = ctx?.continuation ?? null;
    if (cont) {
      const prev = cont.prev, a = prev?.provenance, b = program?.provenance;
      if (!prev || !this.#issued.has(prev) || !CONTINUED_KINDS.has(a?.kind)) fail('continuation-mismatch', 'continuation of a chunk this governor did not check, or not a live-TF / continuous chunk');
      if (b?.kind !== a.kind) fail('continuation-mismatch', 'a continuation is of the same kind as the playing chunk (E-54)');
      if (a.kind === 'live-tf') {
        for (const k of ['out', 'levelDbfsRms', 'seed', 'sampleRate']) if (b[k] !== a[k]) fail('continuation-mismatch', `continuation: ${k} differs from the playing chunk`);
        if ((b.stimulusHpHz ?? null) !== (a.stimulusHpHz ?? null)) fail('continuation-mismatch', 'continuation: stimulusHpHz differs from the playing chunk');
      } else if (JSON.stringify(b.plan) !== JSON.stringify(a.plan)) fail('continuation-mismatch', 'continuation: the continuous plan (outputs, levels, HPs, sequence) differs from the playing chunk');
      // E-70: A's preamble sits BEFORE A's phaseOffset point → A's content frames = playFrames − preambleFrames
      if (b.phaseOffset !== (a.phaseOffset + prev.playFrames - (prev.preambleFrames ?? 0)) % prev.periodSamples) fail('continuation-mismatch', 'continuation: sequence phase is not (A.phase + A.frames) mod L');
    }

    // SP-2 provenance: regenerate and compare bit-exactly
    let ref;
    try { ref = this.#regenerate(program, !!cont); }
    catch (e) { fail(['level-above-cap', 'channel-not-allowed', 'fade', 'continuation-mismatch', 'live-tf-outputs', 'duration'].includes(e.code) ? e.code : 'provenance', `provenance: ${e.message}`, e.details); }
    if (ref.signalType !== program.signalType) fail('provenance', 'signal type does not match the provenance');
    this.#checkHp(ref, fail);                                            // RT-1 (before anything else about the buffers)
    const specOnly = program.buffers === undefined;                      // play({ provenance }): the governor generates it
    // caller buffers: read through Map.prototype (a subclass can't lie via get/entries); play() uses only the returned program
    if (!specOnly) {                                                     // a caller-built program must equal the regeneration
      if (!(program.buffers instanceof Map)) fail('provenance', 'buffers must be a Map');
      const callerBuf = (k) => Map.prototype.get.call(program.buffers, k);
      const refOuts = ref.layouts ?? ref.buffers;
      if (Reflect.apply(Object.getOwnPropertyDescriptor(Map.prototype, 'size').get, program.buffers, []) !== refOuts.size) fail('provenance', 'buffer set does not match the provenance');
      // BUG-095 (B): a caller-materialised plan (tests, legacy callers) must be EXACTLY the governor's layout, bit for bit;
      // it is only compared — what plays is the governor's layout
      if (ref.layouts) for (const [out, lay] of ref.layouts) {
        const b = callerBuf(out);
        if (!(b instanceof Float32Array) || b.length !== lay.frames || !matchesLayout(b, lay.period, lay.phase, lay.segments)) fail('provenance', `buffer ${out + 1} is not the engine-generated stimulus`);
      }
      else for (const [out, b] of ref.buffers) if (!sameBits(callerBuf(out), b)) fail('provenance', `buffer ${out + 1} is not the engine-generated stimulus`);
      for (const k of ['playFrames', 'periodSamples', 'maxDurationS', 'sampleRate'])
        if (program[k] !== ref[k]) fail(k === 'playFrames' ? 'fade' : 'provenance', `${k} does not match the provenance`);
      for (const [out, v] of Object.entries(ref.levelDbfsRms)) if (program.levelDbfsRms?.[out] !== v) fail('provenance', `declared level of output ${Number(out) + 1} does not match`);
      const fd = program.fade ?? {};
      for (const k of ['fadeFrames', 'fadeInEndFrame', 'fadeOutStartFrame', 'endFrame']) if (fd[k] !== ref.fade[k]) fail('fade', `fade.${k} does not match the engine schedule`);
    }

    // SP-3 fixed fade, consistent length (on the regenerated program)
    const fs = ref.sampleRate, F = Math.round(FADE_S * fs), n = ref.playFrames;
    if (ref.fade.fadeFrames !== F || ref.fade.fadeInEndFrame !== (cont ? 0 : F) || ref.fade.fadeOutStartFrame !== n - F || ref.fade.endFrame !== n)
      fail('fade', `fade must be exactly ${F} frames in and out${cont ? ' (continuation: no fade-in)' : ''}`);
    // BUG-055 (architect, binding): EVERY program must be at the open device's rate — a 48 kHz program on a 44.1 kHz context
    // plays 8 % lower in frequency (the E-03b stimulus HP would sit below the protection limit)
    if (ctx?.sampleRate === undefined || ctx.sampleRate !== fs) fail('sample-rate', `program at ${fs} Hz, device at ${ctx?.sampleRate ?? 'an unknown rate'} (programs must match the open rate)`);
    if (!(ref.maxDurationS > 0 && ref.maxDurationS <= MAX_DURATION_S) || n > ref.maxDurationS * fs) fail('duration', `program longer than ${MAX_DURATION_S} s / maxDurationS`);

    // BUG-116 (live long tasks): with a ramp preamble, the buffers that PLAY are preamble + these buffers, and #withRamp
    // scans every sample of them (peak, non-finite, every SP-3 window) — a superset of the scans here, so they run once,
    // there. Without a ramp they run here. Nothing is sampled or skipped: every played sample is checked exactly once.
    const willRamp = !cont && this.#allowedStartDb(ref.levelDbfsRms, ctx, ref.provenance?.kind) < -1e-9;
    const peaks = new Map();
    for (const out of (ref.layouts ?? ref.buffers).keys()) {
      const lay = ref.layouts?.get(out) ?? null, buf = lay ? null : ref.buffers.get(out);   // BUG-095 (B): a plan is its layout only
      if ((lay ? lay.frames : buf.length) !== n) fail('fade', `buffer ${out + 1} length ≠ playFrames`);
      if (!P.channels.includes(out)) fail('channel-not-allowed', `output channel ${out + 1} not allowed by the ${P.kind} policy`);
      if (ctx.maxOutChannels !== undefined && out >= ctx.maxOutChannels) fail('channel-missing', `device has no output ${out + 1}`);
      const declared = ref.levelDbfsRms[out];
      if (typeof declared !== 'number' || !Number.isFinite(declared)) fail('level-missing', `no declared level for output ${out + 1}`);
      if (declared > capEff + 1e-9) fail('level-above-cap', `declared ${declared} dBFS RMS > cap ${capEff}`, { requested: declared, cap: capEff });
      if (this.#blackBox(out) && declared > this.#blackBoxCapDbfs() + 1e-9)
        fail('black-box-cap', `output ${out + 1} has no speaker description: at most ${this.#blackBoxCapDbfs()} dBFS RMS until it is described (BB-1)`, { requested: declared, cap: this.#blackBoxCapDbfs(), out });
      // BUG-095 (B): a plan output is the governor's own layout (built here from the plan, nothing materialised): scanned
      // from its period (scanSegmented ≡ scanBuffer of the stream it plays); anything else → the full scan
      const layOk = !!lay;
      if (!willRamp) {
        // SP-4 peak ≤ min(−12 dBFS, declared + 14.1 dB)
        const sc = layOk ? scanSegmented(lay.period, lay.phase, lay.segments, n, ref.fade.fadeInEndFrame, n - F)
          : scanBuffer(buf, ref.fade.fadeInEndFrame, n - F);              // one pass: the peak and every SP-3 window
        if (Number.isNaN(sc.peak)) fail('program', 'non-finite sample');
        const peak = sc.peak;
        peaks.set(out, peak);
        const peakDb = 20 * Math.log10(Math.max(peak, 1e-300)), peakLim = peakBoundDbfs(capEff, declared);
        if (peakDb > peakLim) fail('peak', `buffer ${out + 1}: peak ${peakDb.toFixed(2)} dBFS > ${peakLim.toFixed(2)}`);
        // SP-3 RMS: max over sliding windows between the fades
        const worst = sc.worstRmsDbfs;
        if (worst > declared + TOL_DB || worst > capEff + TOL_DB)
          fail('level-above-cap', `buffer ${out + 1}: RMS ${worst.toFixed(3)} dBFS > declared ${declared} / cap ${capEff}`, { requested: worst, cap: capEff });
      }
      // SP-8 / E-12a: signal shape on a steady period with the governor's own FFT (own copy, never the generator's X)
      const L = ref.periodSamples;
      let period, hpHz, shapeSeed = null;
      if (ref.provenance.kind === 'cont') {                             // §14: the output's copy of the one sequence (its HP)
        period = lay.period;
        hpHz = ref.provenance.plan.channels.find((c) => c.out === out)?.stimulusHpHz ?? null;
      } else if (ref.provenance.kind === 'plan') {
        period = layOk ? lay.period : buf.slice(L, 2 * L);               // segment 0, second period: no fades
        const pc = ref.provenance.plan.channels.find((c) => c.out === out);
        hpHz = pc?.stimulusHpHz ?? null;
        // BUG-095: the layout's period IS the channel's unit (× level): its shape verdict is the unit's (per key)
        if (layOk) shapeSeed = pc.seed;
      } else {
        // the channel's own stimulus parameters: a pink-set carries them per channel (found while touching this: the joint
        // step's shape check re-derived a period from the set's top-level provenance, which has no seed or HP)
        const pc = ref.provenance.kind === 'pink-set' ? (ref.provenance.channels.find((c) => c.out === out) ?? {}) : ref.provenance;
        hpHz = pc.stimulusHpHz ?? null;
        shapeSeed = pc.seed ?? (4242 + 17 * out);
        period = channelPeriod({ seed: shapeSeed, L, fs, bandHz: [16, 21000], levelDbfsRms: declared,   // BUG-095: the period only — from the shared (possibly worker-primed) cache, the same unit that plays (AD): the checks below judge that content
                                   version: hpHz !== null ? 2 : 1, hpHz }).period;
      }
      // BUG-095 (worker-live, ×4 profile on c4894f5: signalShapeIssues' FFT, up to 94 ms per play at ×4): the shape of a periodic
      // pink unit is a property of the unit (level only scales it), so a PASSED verdict is kept per unit key; a
      // measurement period (taken from the buffer itself) is always checked
      const shapeKey = ref.provenance.kind === 'cont' ? contShapeKey({ seed: ref.provenance.plan.seed, rotation: ref.provenance.plan.rotation, L, fs, hpHz })
        : ref.provenance.kind === 'plan'
        ? (layOk ? pinkUnitKey({ seed: shapeSeed, L, fs, bandHz: ref.provenance.plan.stimulusBandHz, version: ref.provenance.plan.stimulusVersion, hpHz }) : null)
        : pinkUnitKey({ seed: shapeSeed, L, fs, bandHz: [16, 21000], version: hpHz !== null ? 2 : 1, hpHz });
      const shapeHit = shapeKey !== null && SHAPE_PASSED.has(shapeKey), shapeT0 = shapeHit ? 0 : (globalThis.performance?.now?.() ?? 0);
      const shape = shapeHit ? [] : signalShapeIssues(period, fs, [16, 21000], hpHz);
      // diagnostic (as primeShapePassed): the key looked up, hit or miss, and the main thread's cost on a miss
      try { tEvent('shape-check', { programKind: ref.provenance.kind, out, key: shapeKey, hit: shapeHit, ms: shapeHit ? 0 : (globalThis.performance?.now?.() ?? 0) - shapeT0 }); } catch { /* telemetry off */ }
      if (shapeKey !== null && !shape.length) { SHAPE_PASSED.add(shapeKey); if (SHAPE_PASSED.size > 256) SHAPE_PASSED.delete(SHAPE_PASSED.values().next().value); }
      if (shape.length) fail('signal-shape', `buffer ${out + 1}: ${shape.join('; ')}`);
      if (ref.provenance.kind === 'pink' && n - 2 * F < L) {                       // excerpt: crest on the scaled excerpt
        const cr = crestDb(buf, F, n - F);
        if (!(cr >= CREST_MIN_DB && cr <= CREST_MAX_DB)) fail('signal-shape', `buffer ${out + 1}: excerpt crest ${cr.toFixed(2)} dB`);
      }
    }
    // E-70 (D-050): the governor applies the pre-run ramp itself — a preamble of the program's own periodic sequence
    // (continuations: none; they continue A's constant gain, RA-3)
    const fin = cont ? { ...ref, preambleFrames: 0, envelope: null } : this.#withRamp(ref, ctx, fail, peaks);
    if (fin.preambleFrames === 0 && willRamp) fail('internal', 'ramp decision changed during the check');
    // D-056: a target above the attestation level on any channel → a fresh chain attestation (every start AND Extend, AT-3)
    const maxLevel = Math.max(...Object.values(fin.levelDbfsRms));
    // AD LT-1 (E-54 v1.115): an engine continuation of an attested live-TF chunk inherits that chunk's attestation — the
    // same governor-checked session (CC-2: same out, level, seed, phase), so the same outputs and level. STOP, a trip, a
    // disarm or a device/topology change still end it (the adapter refuses a stale continuation; check() refuses unarmed).
    const inherited = cont && cont.prev?.chainAttestation ? cont.prev.chainAttestation : null;
    const chainAttestation = maxLevel > this.#policy.attestationAboveDbfsRms + 1e-9
      ? (inherited ?? this.#takeAttestation(fail, maxLevel, op, Object.keys(fin.levelDbfsRms).map(Number), fin.provenance?.kind ?? null)) : null;
    fin.chainAttestation = chainAttestation;
    fin.warnings = this.#driverLimits(fin.levelDbfsRms, chainAttestation, fail);   // SAFE-2: min(cap, the driver's own limit)
    fin.expectedPeak = peakLimitFrom(Math.max(0, ...peaks.values()));    // E90-1: the gate's per-program output-peak limit (the same scans)
    this.#emit({ type: 'checked', signalType: fin.signalType, outs: [...(fin.layouts ?? fin.buffers).keys()], rampMode: this.rampMode, overrides: this.activeOverrides(),
                 startDb: fin.envelope ? fin.envelope.startDb : 0, preambleFrames: fin.preambleFrames, chainAttestation });
    // SP-9: the adapter schedules ONLY this object (regenerated by the governor), never the caller's program
    // BUG-095 (B): a layout program keeps its layouts (what the player plays) and a buffers VIEW of them (keys; values only on read)
    const checked = Object.freeze({ ...fin, ...(fin.layouts ? { layouts: new ReadonlyBuffers(fin.layouts), buffers: new LayoutBuffers(fin.layouts) } : { buffers: new ReadonlyBuffers(fin.buffers) }),
                           fade: Object.freeze({ ...fin.fade }),
                           levelDbfsRms: Object.freeze({ ...fin.levelDbfsRms }), provenance: Object.freeze({ ...fin.provenance }), rampMode: this.rampMode,
                           overrides: this.activeOverrides(), capDbfsRms: capEff, checked: true });   // D-064 §16.3: what it was checked under
    this.#issued.add(checked);
    return checked;
  }

  /**
   * E-70 / E-70a: the allowed start (dB relative to the program's declared levels, ≤ 0) for these per-output levels.
   * strictRamp (E-70a v1.40, AD RA-7): the DIGITAL POWER SUM of all outputs starting together starts at ≤ the floor
   * (−50 dBFS), i.e. −50 − 10·log10 n per channel at equal levels (common envelope, every output by the same dB).
   * atRig (this arming only): up to the confirmed level of the channel set from the engine-held ladder handle the adapter
   * resolved (ctx.confirmed; RA-1/RA-2): a confirmed set ⊇ outputs at ≥ the levels → full level; else the sum may start at
   * the weakest confirmed single level (S_conf,single, i.e. −10·log10 n per channel at equal levels).
   */
  #allowedStartDb(levels, ctx, kind = null) {
    const outs = Object.keys(levels).map(Number);
    const Sprog = db10(outs.reduce((a, o) => a + Math.pow(10, levels[o] / 10), 0));
    const strict = Math.min(0, RAMP_FLOOR_DBFS - Sprog);
    const c = ctx?.confirmed;
    // owner (2026-12-25): "That slow ramp is fine for the initial level finding. It is not needed for the measurement." After
    // a confirmed ladder (its RUN handle) a measurement (verify included) or a live TF starts at its level with the normal fade, in
    // every ramp mode, if each output plays at ≤ its confirmed level (single, or a confirmed set's level); the ladder's own
    // programs (step handles) and anything without a confirmed ladder keep the ramp
    if (NO_RAMP_AFTER_LADDER.has(kind) && c?.kind === 'run' && outs.length && outs.every((o) => (typeof c.singles?.[o] === 'number' && levels[o] <= c.singles[o] + 1e-9)
      || (c.sets ?? []).some((st) => typeof st.levels?.[o] === 'number' && levels[o] <= st.levels[o] + 1e-9))) return 0;
    if (this.#strictRamp) return strict;
    if (!c || typeof c !== 'object') return strict;
    const set = (c.sets ?? []).find((st) => outs.every((o) => typeof st.levels?.[o] === 'number' && st.levels[o] >= levels[o] - 1e-9));
    if (set) return 0;
    const singles = outs.map((o) => c.singles?.[o]);
    if (!singles.every((v) => typeof v === 'number' && Number.isFinite(v))) return strict;
    return Math.max(strict, Math.min(0, Math.min(...singles) - Sprog));
  }

  /**
   * Display/planning only (worker-ui: durations from the engine): the start (dB rel. to the levels, ≤ 0) the governor
   * would give these per-output levels now, with the adapter-resolved confirmation. Enforcement stays in check().
   */
  rampStartDb(levels, { confirmed = null, kind = 'plan' } = {}) { return this.#allowedStartDb(levels, { confirmed }, kind); }

  /** Adds the preamble (periodic kinds) + the gain envelope, and re-checks the result (RA-4/RA-5, QE #1). */
  #withRamp(ref, ctx, fail, peaks) {
    const fs = ref.sampleRate, F = Math.round(FADE_S * fs), pv = ref.provenance, L = ref.periodSamples;
    const startDb = this.#allowedStartDb(ref.levelDbfsRms, ctx, pv?.kind);
    if (startDb >= -1e-9) return { ...ref, preambleFrames: 0, envelope: null };
    const H = Math.round((pv.preHoldS ?? 0) * fs), R = rampFrames(-startDb, fs), P = F + H + R;
    const maxP = maxPreambleS(this.#policy, this.effectiveCapDbfs());   // D-064: the ramp may climb to the effective cap
    if (P > Math.round(maxP * fs)) fail('duration', `the ramp preamble would be ${(P / fs).toFixed(1)} s > ${maxP.toFixed(1)} s`);
    const n = ref.playFrames, N = n + P;
    const tot = totalDurationIssue(n, P, fs);
    if (tot) fail('duration', tot);
    if (CONTINUED_KINDS.has(pv.kind) && N > MAX_DURATION_S * fs) fail('duration', `${pv.kind === 'cont' ? 'continuous' : 'live-TF'} chunk of ${(n / fs).toFixed(1)} s + ${(P / fs).toFixed(1)} s ramp preamble: the scheduled stop would be > ${MAX_DURATION_S} s ahead (CC-4); choose a shorter chunk`);
    // BUG-095 option 1 (team-lead, AD): a periodic program (pink, pink-set, live TF — the governor's own regenerated
    // buffers, periodic in L by construction, VERIFIED here) is not materialised with its preamble: it plays as ONE looped
    // period x[j] = per[(j + phase) mod L], and the scans below run on that period (scanPeriodic ≡ scanBuffer of the
    // materialised buffer). A buffer that isn't exactly periodic is materialised as before.
    // BUG-095 (B): a layout program (the plan): the preamble is its own sequence continuing segment 0 backwards — the
    // layout with P frames in front (prependLayout), scanned from its period like the rest; nothing is materialised
    if (ref.layouts) {
      const layouts = new Map([...ref.layouts].map(([o, l]) => [o, prependLayout(l, P)]));
      const env = this.#rampEnvelope(ref, startDb, F, H, R, N, fs, fail);
      for (const [out, l] of layouts) this.#rampScanOk(out, scanSegmented(l.period, l.phase, l.segments, N, F, N - F), ref, fail, peaks);
      return { ...ref, layouts, playFrames: N, fade: env.fade, maxDurationS: Math.ceil(N / fs) + 1, preambleFrames: P, envelope: env.envelope };
    }
    const periodic = new Map(), phase = (((-P) % L) + L) % L;
    if (pv.kind === 'pink' || pv.kind === 'pink-set' || pv.kind === 'live-tf') {
      for (const [out, b] of ref.buffers) {
        let per = null;
        if (pv.kind === 'pink' && n - 2 * F < L) {
          const hp = pv.stimulusHpHz ?? null;
          per = channelPeriod({ seed: pv.seed, L, fs, bandHz: [16, 21000], levelDbfsRms: pv.levelDbfsRms, version: hp !== null ? 2 : 1, hpHz: hp }).period;
        } else if (b.length >= L) {
          const x32 = new Uint32Array(b.buffer, b.byteOffset, b.length);
          let ok = true; for (let i = L; i < b.length && ok; i++) if (x32[i] !== x32[i - L]) ok = false;   // b[i] ≡ b[i − L], bit-exact
          if (ok) per = Float32Array.from(b.subarray(0, L));
        }
        if (!per) { periodic.clear(); break; }
        periodic.set(out, per);
      }
    }
    const buffers = new Map();
    if (!periodic.size) for (const [out, b] of ref.buffers) {
      const x = new Float32Array(N);
      if (pv.kind === 'pink' && n - 2 * F < L) {
        // a scaled excerpt (E-03.7a) is shorter than a period: with a preamble the whole program is the standard periodic
        // stream at the declared level, the last n frames = period[0 … n)
        const hp = pv.stimulusHpHz ?? null;
        const per = channelPeriod({ seed: pv.seed, L, fs, bandHz: [16, 21000], levelDbfsRms: pv.levelDbfsRms, version: hp !== null ? 2 : 1, hpHz: hp }).period;   // BUG-095
        for (let j = 0; j < N; j++) x[j] = per[(((j - P) % L) + L) % L];
      } else {
        x.set(b, P);                                                     // program unchanged after the preamble
        // its own periodic sequence before (segment 0, sign incl.): x[j] = b[(j − P) mod L], filled in whole-period blocks
        for (let j = 0; j < P;) { const k = (((j - P) % L) + L) % L, m = Math.min(L - k, P - j); x.set(b.subarray(k, k + m), j); j += m; }
      }
      buffers.set(out, x);
    }
    const { envelope, fade } = this.#rampEnvelope(ref, startDb, F, H, R, N, fs, fail);
    const scanned = periodic.size ? [...periodic].map(([out, per]) => [out, scanPeriodic(per, phase, N, F, N - F)]) : [...buffers].map(([out, x]) => [out, scanBuffer(x, F, N - F)]);
    for (const [out, sc] of scanned) this.#rampScanOk(out, sc, ref, fail, peaks);   // the preamble is the same signal: same limits, re-checked
    if (periodic.size) return { ...ref, buffers: periodic, periodLoop: Object.freeze({ periodFrames: L, phase }), playFrames: N, fade, maxDurationS: Math.ceil(N / fs) + 1, preambleFrames: P, envelope };
    return { ...ref, buffers, playFrames: N, fade, maxDurationS: Math.ceil(N / fs) + 1, preambleFrames: P, envelope };
  }

  /** The E-70 envelope over the preamble (fade F, hold H, ramp R) and the fade of the N-frame program; checked (RA-4). */
  #rampEnvelope(ref, startDb, F, H, R, N, fs, fail) {
    const P = F + H + R;
    const Lmax = Math.max(...Object.values(ref.levelDbfsRms)), Ssum = db10(Object.values(ref.levelDbfsRms).reduce((a, l) => a + Math.pow(10, l / 10), 0));
    const knots = [[F, startDb]]; if (H > 0) knots.push([F + H, startDb]); knots.push([F + H + R, 0]);
    const envelope = Object.freeze({ knots: Object.freeze(knots.map((k) => Object.freeze(k))), startDb, preambleFrames: P, holdFrames: H,
      rampStartFrame: F + H, rampEndFrame: F + H + R, rateDbPerS: -startDb / (R / fs), fromDbfs: Lmax + startDb, toDbfs: Lmax, fromSumDbfs: Ssum + startDb, toSumDbfs: Ssum, rampS: R / fs, preambleS: P / fs });
    const fade = { fadeFrames: F, fadeInEndFrame: F, fadeOutStartFrame: N - F, endFrame: N };
    const why = envelopeIssue(envelope, { fs, fadeFrames: F, startMaxDb: startDb, endFrame: N });
    if (why) fail('ramp-too-fast', `ramp envelope: ${why}`);
    return { envelope, fade };
  }

  /** SP-3/SP-4 on a program WITH its preamble (one output's scan): the same limits as without. */
  #rampScanOk(out, sc, ref, fail, peaks) {
    const declared = ref.levelDbfsRms[out];
    if (Number.isNaN(sc.peak)) fail('program', 'non-finite sample');
    const peak = sc.peak;
    peaks?.set(out, peak);
    if (20 * Math.log10(Math.max(peak, 1e-300)) > peakBoundDbfs(this.effectiveCapDbfs(), declared)) fail('peak', `buffer ${out + 1} with preamble: peak too high`);
    const worst = sc.worstRmsDbfs;
    if (worst > declared + TOL_DB || worst > this.effectiveCapDbfs() + TOL_DB) fail('level-above-cap', `buffer ${out + 1} with preamble: RMS ${worst.toFixed(3)} dBFS > declared ${declared}`, { requested: worst, cap: this.effectiveCapDbfs() });
  }

  /** Preview (not periodic): the envelope ramps over the START of the rendered buffer (no preamble, RA-5). */
  #previewRamp(levels, n, fs, ctx, fail) {
    const F = Math.round(FADE_S * fs), startDb = this.#allowedStartDb(levels, ctx);
    if (startDb >= -1e-9) return null;
    const R = rampFrames(-startDb, fs), Lmax = Math.max(...Object.values(levels)), Ssum = db10(Object.values(levels).reduce((a, l) => a + Math.pow(10, l / 10), 0));
    const envelope = Object.freeze({ knots: Object.freeze([Object.freeze([F, startDb]), Object.freeze([F + R, 0])]), startDb, preambleFrames: 0, holdFrames: 0,
      rampStartFrame: F, rampEndFrame: F + R, rateDbPerS: -startDb / (R / fs), fromDbfs: Lmax + startDb, toDbfs: Lmax, fromSumDbfs: Ssum + startDb, toSumDbfs: Ssum, rampS: R / fs, preambleS: 0 });
    const why = envelopeIssue(envelope, { fs, fadeFrames: F, startMaxDb: startDb, endFrame: n });
    if (why) fail('ramp-too-fast', `ramp envelope: ${why}`);
    return envelope;
  }
}

/** Gain-envelope factor (E-70, linear) of a checked program at frame f relative to its start; 1 without an envelope. */
/**
 * HOLD-1 (AE E-90 v1.58, architect §3.1, AD ES-1): "lower to and hold" on a playing program — only a DECREASE: the
 * level `levelDbfs` (of the program's loudest output) must be ≤ what plays at program frame f (envelope, no fade
 * phase). → { holdDb } relative to the program's level (≤ 0 dB; the output becomes min(envelope, holdDb) from f on).
 * Refused: 'hold-above-current' (it would raise), 'hold-not-now' (inside the fade-in or the fade-out).
 */
export const HOLD_EXPECT_LAG_DEFAULT_S = 1.5;  // HOLD-1: chain delay assumed for the watchdog when the caller knows none (= the max lag search)
/** HOLD-1: the watchdog expectation drops only once the mic can have heard the hold: + chain delay + its 300 ms RMS window + 50 ms. */
export function holdExpectDelayS(chainDelayS) { return (Number.isFinite(chainDelayS) && chainDelayS >= 0 ? chainDelayS : HOLD_EXPECT_LAG_DEFAULT_S) + 0.3 + 0.05; }
export function holdFor(program, f, levelDbfs) {
  const fd = program.fade, top = Math.max(...Object.values(program.levelDbfsRms));
  if (!Number.isFinite(levelDbfs)) throw new SafetyError('hold-invalid', 'hold level must be a number (dBFS)');
  if (!(f >= fd.fadeInEndFrame && f < fd.fadeOutStartFrame)) throw new SafetyError('hold-not-now', 'a hold only between the fade-in and the fade-out');
  const curDb = program.envelope ? envelopeDbAt(program.envelope, f) : 0, holdDb = levelDbfs - top;
  if (holdDb > curDb + 1e-9) throw new SafetyError('hold-above-current', `hold at ${levelDbfs.toFixed(2)} dBFS is above the level playing now (${(top + curDb).toFixed(2)} dBFS): a hold only lowers`);
  return { holdDb, curDb };
}
export function envelopeGainAt(program, f) {
  return program.envelope ? Math.pow(10, envelopeDbAt(program.envelope, f) / 20) : 1;
}
/** Output gain for a program at frame f relative to its start: fade in/out (E-10) × the ramp envelope (E-70). */
export function programGainAt(program, f) {
  const fd = program.fade;
  if (f < 0 || f >= fd.endFrame) return 0;
  const e = envelopeGainAt(program, f);
  if (f < fd.fadeInEndFrame) return f / fd.fadeFrames * e;
  if (f >= fd.fadeOutStartFrame) return (fd.endFrame - 1 - f) / fd.fadeFrames * e;
  return e;
}

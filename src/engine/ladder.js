// A0 level ladder + branded ladder handles (engine-spec §9 A0, E-14b (c) v1.17/v1.18; AD §21 WD-1/WD-2, architecture
// §3.1/§11.3 binding).
//
// runLevelLadder (E-70 v1.34…v1.38, D-050): before the first run of a session, per channel ONE ramp program with exactly the
// run's stimulus shape (incl. E-03b HP): −50 dBFS (50 ms fade), 2 s hold, a 0.6 dB/s exponential ramp to −35 (≤ the cap,
// 25 s), 2 s hold, then 0.5 s silence; after all channels a JOINT step (E-70a RA-1: all channels together, ramped, 2 s hold),
// which confirms the channel set. Before each channel: acoustic-input check (ambient broadband RMS over 1 s ≥ −110 dBFS,
// else 'ladder-no-acoustic-input'). The mic is STREAMED (main thread, frame-stamped chunks): every 0.5 s on the last 1 s
// the first implausible reading stops the program at once — peak ≥ −10, RMS > −25, once in-band P_sig ≥ ambient + 10 dB
// the mic rise over the last 3 dB of gain ∉ [+1, +5] dB, at floor + 10 dB in-band P_sig < ambient + 3 dB (E-70b).
// Latency bound (QE #4): the cause is seen ≤ 0.5 s (check interval) after it enters a 1 s window, + capture/processing
// latency; at 0.6 dB/s that is ≤ 0.3 dB + 0.6 dB/s × latency of further rise (≈ 0.4 dB on hardware).
//
// WD-1: the result is an opaque, frozen HANDLE registered in a module-private WeakSet; its data lives in a module-private
// WeakMap. It is bound to the adapter session token (new per open(); renewed on close, device change and watchdog trip),
// deviceKey, rate, the governor's policy, the set of outputs and per output kind/trimDb/stimulusHpHz, and expires after
// 30 min. Callers never pass numbers: the ADAPTER asks resolveLadderExpectation(handle, checkedProgram, adapter) for the
// watchdog expectation of a program the governor has regenerated. Ladder steps use single-use step handles.

import { pinkProgram, pinkSetProgram, SafetyError, envelopeDbAt, RAMP_FLOOR_DBFS, RAMP_RATE_DB_PER_S, strictPreambleS, rampFrames } from './io/adapter.js';
import { CaptureAssembler } from './io/capture-assembler.js';
import { CAPTURE_CHUNK_FRAMES } from './io/gate-constants.js';
// BUG-124 (worker-live, loopback e0951b7: the Sub ladder's check stream 'registered-late' by 64 frames although the
// adapter's 150 ms lead check had passed): the audio thread renders up to ~170 ms ahead of ctx.currentTime and the
// registration message comes on top. The ladder's check streams (ramp, step, ambient windows) start this far ahead;
// a ladder check never needs a start sooner. Measurements keep the 0.3 s capture lead.
export const LADDER_CAPTURE_LEAD_S = 0.6;
// AD (engine-095): the bound on one engine-worker DSP batch (wall clock) — its floor; a batch gets max(this, 3 × its span)
export const LADDER_DSP_MIN_BOUND_MS = 2000;
const bounded = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error(`the level check's analysis didn't answer within ${(ms / 1000).toFixed(1)} s (engine worker)`), { code: 'ladder-checks-failed' })), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});
import { identityDb, identityBounds, PRESENCE_WINDOW_S, PRESENCE_MAX_LAG_S, IDENTITY_LOW_HZ, IDENTITY_HIGH_HZ } from './presence.js';
import { stats } from './ladder-dsp.js';
import { isVerifyReference, plausibilityRules, checkPlausibility, PLAUSIBILITY } from './verify.js';
import { NoiseEstimator } from './roomnoise.js';
import { STRICT_POLICY } from './io/safety-policy.js';
import { tPublish, tEvent } from './telemetry-bus.js';
import { PLAN_DEFAULTS } from './plan.js';
import { splCalibration } from './cal.js';
import { WeightingFilter } from './live/weighting.js';
import { WATCHDOG_RMS_ABS_DBFS } from './io/watchdog.js';
const MAX_BLOCKS = 10;                                                // plan.js: blocks 1…10   // D-059: write-only telemetry (never read back by the engine)

export const LADDER_STEPS_DBFS = Object.freeze([-50, -35]);          // E-70: the two HOLD levels (the ramp runs between them)
export const LADDER_STEP_S = 2, LADDER_GAP_S = 0.5, LADDER_AMBIENT_S = 1;
export const LADDER_TOP_DBFS = -35, LADDER_PRE_HOLD_S = 2, LADDER_HOLD_S = 2;   // E-70 A0 with ramps
export const LADDER_CHECK_S = 0.5, LADDER_WINDOW_S = 1;              // streaming checks: every 0.5 s on the last 1 s
export const LADDER_NO_SIGNAL_RISE_DB = 10, LADDER_NO_SIGNAL_MARGIN_DB = 3;   // E-70b
// D-060 / E-70e step 1 (team-lead partial scope): coherent presence = Z ≥ 15 dB in 2 consecutive checks; no-signal at −35
export const PRESENCE_CONSECUTIVE = 2, LADDER_NO_SIGNAL_DBFS = -35, IDENTITY_FROM_DBFS = -40;
export const PRESENCE_LOST_Z_DB = 9, PRESENCE_LOST_CONSECUTIVE = 3;   // E-70e (1)
// E-70e v1.114: 'checks-stalled' after this many check intervals without a completed check
export const LADDER_STALL_INTERVALS = 2;
// E-97 (v1.98): the HF-only check of black-box outputs — coherent M = 200–500 Hz vs H = 2–5 kHz (2 s matched filter)
export const HF_CHECK_M_HZ = Object.freeze([200, 500]), HF_CHECK_H_HZ = Object.freeze([2000, 5000]), HF_ONLY_D_DB = -15, HF_ONLY_H_Z_DB = 30, HF_CHECK_DEADLINE_DBFS = -40;
// v1.125 (2a), BUG-121: H present, M still absent → M's correlation window grows (+3 / +6 dB processing gain): 4 s from −45, 8 s from −42
export const HF_M_LONG_WINDOWS = Object.freeze([[-45, 4], [-42, 8]]);
export const COHERENT_JUDGE_MIN_M_DB = 10, EMERGENCE_MAX_RISE_DB = 3;   // the emergence rule needs m ≥ +10 (AE v1.79)
// AE v1.78/v1.79: confirm gate — present, identity passed, ≥ 1 coherent slope verdict passed (ΔG 6 dB, both Z ≥ Z_slope; waived
// at m ≥ +30), Z ≥ Z_confirm at the confirm level; band-relative Z thresholds (see rampStep); the sub band uses a 4 s window
// E-93 (AE v1.86–v1.90, D-063 minimal): the ladder's loudness target at the mic (dB SPL, coherent in the presence band, not
// A-weighted) with m ≥ +20; the hearing max (coherent + 3 dB) 85 dB SPL (81 with a provisional cal); the target option is
// capped by the same; the mic check of the silent room (hiss test with the unit's selfNoiseHfDbfs; without it the dB(A)
// fallback texts) and the session tightening of the watchdog (a)/(b); the mic-headroom stop (check-window RMS ≥ (b) − 6)
export const LADDER_TARGET_SPL_DB = 75, TARGET_MIN_MARGIN_DB = 20, HEARING_MAX_SPL_DB = 85, HEARING_MAX_PROVISIONAL_SPL_DB = 81, HEARING_COHERENT_EXTRA_DB = 3;
// E-93 v1.111 BS-1: the room venue profile's hard stop (architecture §15.8; the only profile built) and the margin below it
export const VENUE_ROOM_HARD_STOP_SPL_DB = 95, BS1_MARGIN_DB = 4;
export const MIC_LOW_D_DB = 6, MIC_TIGHTEN_MAX_DB = 15, MIC_ROOM_DBA_WARN = 22, MIC_ROOM_DBA_INFO = 28, MIC_HEADROOM_DB = 6, MIC_HISS_BAND_HZ = Object.freeze([10000, 16000]);
export const SLOPE_MIN_Z_DB = 20, SLOPE_DELTA_G_DB = 6, CONFIRM_MIN_Z_DB = 25, LOW_MARGIN_FULL_DB = 30, LOW_MARGIN_WARN_DB = 20, SUB_PRESENCE_WINDOW_S = 4, SUB_Z_THRESHOLD_DB = 16.5;
/** E-70e: coherent level uncertainty e(Z) = 20·log10(1 + 3·10^(−Z/20)) dB (3σ of the peak amplitude). */
export const coherentErrDb = (z) => 20 * Math.log10(1 + 3 * Math.pow(10, -z / 20));
// E-70c (v1.43…v1.51): sudden onset > gain rise + 6 dB; identity D = C(40–120) − C(1–4 kHz): sub ≥ +10 dB, mains ≤ +15 dB
// (AE v1.51: room gain lifts a flat main's bass by up to ~9 dB); the top-hold margin ≥ ambient + 10 dB; a noisy room = the
// p90 − p10 spread of 0.1 s windows of the 2 s ambient > 6 dB; the ambient = the median of its 0.5 s windows
export const ONSET_MARGIN_DB = 6, IDENTITY_SUB_MIN_DB = 10, IDENTITY_MAIN_MAX_DB = 15, TOP_MARGIN_DB = 10, NOISY_SPREAD_DB = 6;   // AE v1.51: mains D ≤ +15 (room gain)
// v1.125 (1), BUG-121: a sub's identity on the BOUNDS of D (an absent band counts at its detection limit): wrong only if
// even the largest possible D is < +10, confirmed only if even the smallest is ≥ +10; in between: no verdict yet
const subIdentityWrong = (pres) => { const b = identityBounds(pres); return b !== null && b.hi < IDENTITY_SUB_MIN_DB; };
const subIdentityOk = (pres) => { const b = identityBounds(pres); return b !== null && b.lo >= IDENTITY_SUB_MIN_DB; };
const identityText = (kind, pres) => {
  if (kind !== 'sub') {                                                // never "Infinity" in a text: name the absent band
    if (!pres.high?.present) { const v = pres.low.levelDbfs - (pres.high?.limDbfs ?? Infinity); return Number.isFinite(v) ? `C(40–120 Hz) − C(1–4 kHz) ≥ ${v.toFixed(1)} dB (1–4 kHz not detected)` : 'nothing detected at 1–4 kHz'; }
    return `C(40–120 Hz) − C(1–4 kHz) = ${identityDb(pres).toFixed(1)} dB`;
  }
  const b = identityBounds(pres);
  return b.lo === b.hi ? `C(40–120 Hz) − C(1–4 kHz) = ${b.hi.toFixed(1)} dB` : `C(40–120 Hz) − C(1–4 kHz) ≤ ${b.hi.toFixed(1)} dB (40–120 Hz not detected yet, counted at its detection limit)`;
};
export const LADDER_AMBIENT_E70C_S = 2, AMBIENT_WINDOW_S = 0.5, AMBIENT_SPREAD_WINDOW_S = 0.1;   // spread on 0.1 s windows: speech/music swing faster than 0.5 s
export const EARLY_STOP_MARGIN_DB = 30, CHAIN_GAIN_TOL_DB = 3;
export const CHAIN_WAIT_MAX_MS = 180000, CHAIN_POLL_MS = 2000;       // architect §3.1: the engine-held maximum wait, the file poll        // E-90 v1.52 ("as needed"), v1.48 (acoustic gain cross-check)
export const LADDER_CODES = Object.freeze(['chain-gain-changed', 'chain-too-quiet', 'ladder-no-signal', 'sudden-onset', 'unexpected-speaker', 'sub-unverified', 'noisy-room', 'watchdog-tripped']);
/**
 * Display (worker-ui): expected ladder duration (s) for n channels ramping to `plannedTop` (the planned level + trim, clamped
 * to the strict cap; strictRamp; + the joint step if n > 1). An early stop (E-90) only shortens it; chain waits aren't counted.
 */
export function ladderDurationS(n, plannedTop = LADDER_TOP_DBFS, fs = 48000) {
  const top = Math.min(plannedTop, STRICT_POLICY.capDbfsRms);
  const step = (sumDbfs) => LADDER_AMBIENT_E70C_S + LADDER_CAPTURE_LEAD_S + strictPreambleS(sumDbfs, fs, LADDER_PRE_HOLD_S) + LADDER_HOLD_S + LADDER_CAPTURE_LEAD_S + LADDER_GAP_S;
  return n * step(top) + (n > 1 ? step(top + 10 * Math.log10(n)) : 0);   // RA-7: the joint step ramps from a −50 dBFS SUM
}
export const LADDER_AMBIENT_FLOOR_DBFS = -110;                         // AE v1.17 (acoustic-input check)
export const PRE_LADDER_MAX_DBFS = -50;                                 // AE v1.18: before a valid ladder, per channel
export const PRE_LADDER_MAX_S = 2;                                      // Identify-length bursts only; level check needs a ladder
const BANDS = { main: [200, 5000], sub: [40, 120] };
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

const brand = new WeakSet(), data = new WeakMap();
// monotonic clock (AD §22): a system clock change must not shift the 30 min age
const monotonic = () => globalThis.performance.now();
let now = monotonic;
/** TEST HOOK (Node only; throws in a browser, AD §22): inject a clock to test expiry. Not exported from index.js. */
export function _setLadderClock(fn) {
  if (typeof window !== 'undefined') throw new SafetyError('test-only', '_setLadderClock is a Node test hook');
  now = fn ?? monotonic;
}

function issue(kind, d) {
  const h = Object.freeze({ kind: `einmessen-ladder-${kind}` });
  brand.add(h); data.set(h, d);
  return h;
}
export const isLadderHandle = (h) => brand.has(h);
/** BUG-047 (AD LD-1): display info of an engine-issued STEP handle (for the adapters' 'playing' event), else null. */
export function ladderStepInfo(h) {
  const d = brand.has(h) ? data.get(h) : null;
  return d && d.kind === 'step' ? Object.freeze({ out: d.out, levelDbfs: d.levelDbfs, index: d.index ?? null, hpHz: d.hpHz ?? null, verify: !!d.verify, probe: !!d.probe }) : null;
}

/** Plain summary for display/persistence (never accepted back as a handle). */
/**
 * AE (E-70c, step c): the acoustic reference values a SUCCESSFUL ladder in a QUIET room offers — per output { gainDb,
 * coherentGainDb } — merged over `existing` (an old energy-only reference gains its coherentGainDb, so the noisy-room
 * energy fallback dies out). Pure proposal: storing it needs the owner's consent (like the reference itself); the engine
 * never writes it. Outputs measured in a noisy room or without both values are left out. → { reference, outs } or null.
 */
/**
 * E-70d (AE, AD WD-FL-1): the silent gap after a ladder program = max(0.5 s, D_chain + 0.5 s), so its tail (latency + fade
 * + decay) is gone before the next window. D_chain = the last measured correlation lag; before the first: the device's
 * base + output latency + 0.5 s. Pure; → frames.
 */
export function ladderGapFrames({ chainDelayFrames = null, info = {}, fs }) {
  const d = chainDelayFrames ?? Math.round(((info.baseLatencyS ?? 0) + (info.outputLatencyS ?? 0) + 0.5) * fs);
  return Math.round(Math.max(LADDER_GAP_S * fs, d + LADDER_GAP_S * fs));
}

export function acousticReferenceProposal(result, existing = null) {
  if (!result?.ok || !result.channels) return null;
  const noisyOuts = new Set(result.warningOuts?.['noisy-room'] ?? []);
  const reference = Object.fromEntries(Object.entries(existing ?? {}).map(([k, v]) => [k, { ...v }])), outs = [];
  for (const [out, c] of Object.entries(result.channels)) {
    if (noisyOuts.has(Number(out)) || !Number.isFinite(c.gainDb) || !Number.isFinite(c.coherentGainDb)) continue;
    const old = reference[out];
    reference[out] = old && Number.isFinite(old.gainDb) ? { ...old, coherentGainDb: old.coherentGainDb ?? c.coherentGainDb } : { gainDb: c.gainDb, coherentGainDb: c.coherentGainDb };
    outs.push(Number(out));
  }
  return outs.length ? { reference, outs } : null;
}

export function ladderSummary(handle) {
  const d = brand.has(handle) ? data.get(handle) : null;
  if (!d || d.kind !== 'run') return null;
  const channels = {};
  for (const [out, c] of Object.entries(d.channels)) channels[out] = { kind: c.kind, trimDb: c.trimDb, stimulusHpHz: c.stimulusHpHz,
    refLevelDbfs: c.refLevelDbfs, confirmedDbfs: c.confirmedDbfs ?? null, marginDb: c.marginDb ?? null,
    zDb: c.coherentZDb ?? null, zConfirmDb: c.zThresholds?.confirm ?? (c.kind === 'sub' ? SUB_Z_THRESHOLD_DB : CONFIRM_MIN_Z_DB), ambientDbfs: db10(c.ambientMs), ambientP95Dbfs: Number.isFinite(c.ambientP95Ms) ? db10(c.ambientP95Ms) : null, steps: c.steps.map((s) => ({ ...s })) };
  return { at: new Date(d.createdAtWallMs).toISOString(), sampleRate: d.sampleRate, deviceKey: d.deviceKey, positionId: d.positionId ?? null, channels,
           sets: (d.sets ?? []).map((st) => ({ outs: [...st.outs], levels: { ...st.levels }, ...(st.limitedBy ? { limitedBy: { ...st.limitedBy } } : {}) })), referenceInvalidated: structuredClone(d.referenceInvalidated ?? []) };
}

/**
 * AE / ux-spec v1.147 §5.6 (the > 20 dB spread rule): would output `out` still be clearly detected at `levelDbfs`, i.e.
 * Δ = confirmed − level below its confirmed level? Predicted Z = Z_confirm,measured − Δ ≥ the channel's confirm threshold
 * (mains 25, sub 16.5). → { detectable, predictedZDb, zConfirmDb } | null (no confirmed level for that output).
 */
export function ladderDetectableAt(handle, out, levelDbfs) {
  const c = ladderSummary(handle)?.channels?.[out];
  if (!c || !Number.isFinite(c.confirmedDbfs) || !Number.isFinite(c.zDb) || !Number.isFinite(levelDbfs)) return null;
  const predictedZDb = c.zDb - Math.max(0, c.confirmedDbfs - levelDbfs);
  return { detectable: predictedZDb >= c.zConfirmDb, predictedZDb, zConfirmDb: c.zConfirmDb };
}

// the ladder's stats() lives in ladder-dsp.js (BUG-095: the engine worker runs it)

async function captureWindow(adapter, client, startFrame, nFrames, what = 'capture') {
  // BUG-037: say WHICH window is not integer (the CaptureAssembler only says "integer frames"); never round here
  if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0)
    throw Object.assign(new Error(`ladder ${what}: non-integer capture window (start ${startFrame}, frames ${nFrames}, rate ${adapter.openInfo?.sampleRate}); engine modules out of sync (stale cache)?`), { code: 'internal' });
  const { port1, port2 } = new MessageChannel();
  const p = client.capture(startFrame, nFrames, port1, { tolerateRerun: true });   // BUG-115: a check window, no data kept
  const cap = adapter.capture(startFrame, nFrames, port2);
  let r;
  try { r = await p; } catch (e) { cap?.end?.(); throw e; }          // CL-1: never leave the stream running
  if (r.rerunFrames > 0) { try { tEvent('ladder-rerun-dropped', { what, quanta: r.rerunFrames / 128 }); } catch { /* telemetry off */ } }
  if (r.restampedFrames > 0) { try { tEvent('ladder-chunk-restamped', { what, quanta: r.restampedFrames / 128 }); } catch { /* telemetry off */ } }   // BUG-115 (part 2)
  return r.samples;
}

const sleepVirtual = (adapter, frames) => new Promise((r) => { const end = adapter.nowFrame() + frames; const t = () => (adapter.nowFrame() >= end ? r() : setTimeout(t, 5)); t(); });

/**
 * Streams the mic for [startFrame, startFrame + nFrames) straight from the adapter (frame-stamped chunks, the E-17 gap
 * rules), calling onData(samples, filled) per chunk. → { done: Promise<Float32Array>, cancel() }.
 */
export function streamCapture(adapter, startFrame, nFrames, onData) {
  if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0)
    throw Object.assign(new Error(`ladder stream: non-integer capture window (start ${startFrame}, frames ${nFrames})`), { code: 'internal' });
  const { port1, port2 } = new MessageChannel();
  const asm = new CaptureAssembler(startFrame, nFrames, { tolerateRerun: true });   // BUG-115: check windows only, no data kept
  let settle;
  const done = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  let over = false;
  const end = (fn, v) => { if (over) return; over = true; port1.onmessage = null; try { port1.close(); } catch { /* closed */ } fn(v); };
  port1.onmessage = ({ data }) => {
    try {
      if (data?.type === 'chunk') { asm.push(data.frame, data.data); onData(asm.samples, asm.filled); }
      else if (data?.type === 'gap') throw (data.reason === 'registered-late'
        ? Object.assign(new Error(`capture started late: the recording start had passed (${data.lateFrames ?? '?'} frames) when the audio thread got it`), { code: 'capture-late' })
        : Object.assign(new Error(`capture gap (${data.reason ?? 'missing input'})`), { code: 'capture-gap' }));
      if (asm.done) end(settle.resolve, asm.samples);
    } catch (e) { end(settle.reject, e); }
  };
  port1.start?.();
  const cap = adapter.capture(startFrame, nFrames, port2);
  done.catch(() => cap?.end?.());                                      // CL-1: a cancelled/failed stream ends at the worklet too
  return { done, cancel: () => end(settle.reject, Object.assign(new Error('capture cancelled'), { code: 'aborted' })),
           stats: () => ({ rerunFrames: asm.rerunFrames, restampedFrames: asm.restampedFrames, duplicateFrames: asm.duplicateFrames }) };
}

/**
 * runLevelLadder({ adapter, client, channels: plan.channels (out, kind, trimDb, stimulusHpHz), onStep, onRamp, signal })
 * → { ok: true, handle, summary } | { ok: false, code, message, channel, levelDbfs }
 * onStep: the two holds per channel ({ out, levelDbfs, rmsDbfs, peakDbfs, inBandDbfs }); onRamp: every streaming check
 * ({ out | null (joint), outs, levelDbfs (the loudest output's level now), rmsDbfs, peakDbfs, phase: 'hold'|'ramp'|'top' }).
 * An aborted/tripped/refused ladder yields no handle, and every step handle it issued is dead (RA-2: an aborted ramp
 * confirms nothing).
 */
// live 2026-12-25 (BUG-102, worker-ui): a double click started TWO ladders on one adapter; on the real worklet the second
// one's captures closed the first one's check stream. One ladder per adapter at a time (engine backstop to the UI guard).
const activeLadders = new WeakSet();
export async function runLevelLadder(opts) {
  const adapter = opts?.adapter;
  if (adapter && activeLadders.has(adapter))
    return { ok: false, code: 'ladder-busy', message: 'a level check is already running on this audio device: wait for it to finish, or press STOP', channel: null, levelDbfs: null };
  if (adapter) activeLadders.add(adapter);
  try { return await runLevelLadderOnce(opts); } finally { if (adapter) activeLadders.delete(adapter); }
}
async function runLevelLadderOnce({ adapter, client, channels, onStep = () => {}, onRamp = () => {}, signal, plausibility, micCal = null, gainChangedOuts,
                                      levelDbfsRms = LADDER_TOP_DBFS, beforeProgram = null, onWaiting = () => {}, chainWaitMs, plannedBlocks = PLAN_DEFAULTS.blocks,
                                      targetSplDb = LADDER_TARGET_SPL_DB, meta = {} }) {
  // live 2026-12-25 (Main R stall): a DISPLAY callback must never stop or stall the ladder. A throw inside onRamp/onStep
  // used to escape into the capture handler, end the checks silently and leave the programme rising unchecked. Now it
  // is caught, logged (console + telemetry 'display-callback-error') and the ladder carries on.
  const guardCb = (name, fn) => (x) => {
    try { return fn(x); } catch (e) {
      const message = String(e?.message ?? e);
      try { console.error(`einmessen ladder: ${name} threw (display only, ignored):`, e); } catch { /* no console */ }
      try { tEvent('display-callback-error', { callback: name, message, stack: String(e?.stack ?? '').split('\n').slice(0, 3).join(' | ') }); } catch { /* telemetry off */ }
      return undefined;
    }
  };
  onRamp = guardCb('onRamp', onRamp); onStep = guardCb('onStep', onStep);
  // the active E-14b (b) threshold (dBFS): min(−25 − MP-2 tightening, the BS-1 floor) — the governor's, as in the gate
  const micRmsAbs = () => adapter.governor.micRmsAbsDbfs ?? (WATCHDOG_RMS_ABS_DBFS - (adapter.governor.micTighteningDb ?? 0));
  const info = adapter.openInfo, fs = info.sampleRate, policy = adapter.governor.policy, token = adapter.sessionToken;
  if (!token) throw new SafetyError('not-open', 'adapter not open');
  // §13.5 verify ladder (channels carry inputId): plausibility against an engine-issued prediction at −50 dBFS, as its own
  // 2 s step BEFORE the ramp starts (AE F-114 / E-70: never above −50 before it passed); tweeter inputs get the probe HP
  const verify = channels.some((c) => c.inputId !== undefined);
  let rules = null;
  if (verify) {
    if (!isVerifyReference(plausibility?.reference)) return { ok: false, code: 'verify-reference-missing', message: 'a verify ladder needs verifyReference(predict) (engine-issued)', channel: null, levelDbfs: null };
    try { rules = plausibilityRules(plausibility); } catch (e) { return { ok: false, code: e.code, message: e.message, channel: null, levelDbfs: null }; }
    for (const c of channels) if (!plausibility.reference.perInput[c.inputId]) return { ok: false, code: 'verify-reference-missing', message: `no prediction for input ${c.inputId}`, channel: c.out, levelDbfs: null };
  }
  // E-90 (v1.52): per channel the ramp goes to min(planned level + trim, cap) and stops EARLIER at ambient + 30 dB (correlated)
  if (!(typeof levelDbfsRms === 'number' && Number.isFinite(levelDbfsRms))) return { ok: false, code: 'ladder-options-invalid', message: 'levelDbfsRms (the planned level) must be a number', channel: null, levelDbfs: null };
  // SAFE-2 (architecture §3.1): the ladder caps its own top at the driver limit from the approved reference gain, and a
  // driver the governor would refuse at every level (unknown gain / below the −50 floor) stops the ladder before any sound
  const limitOf = (ch) => adapter.governor.driverLimitEstimate?.(ch.out) ?? null;
  const topFor = (ch) => { const l = limitOf(ch); return Math.min(levelDbfsRms + (ch.trimDb ?? 0), policy.capDbfsRms, adapter.governor.outputCapDbfs?.(ch.out) ?? Infinity, Number.isFinite(l?.limitDbfs) && !l.refused ? l.limitDbfs : Infinity); };   // BB-1: a black-box output's −35
  for (const ch of channels) {
    const l = limitOf(ch);
    if (l?.refused) return { ok: false, code: l.refused, message: l.refused === 'driver-limit-unknown-gain'
      ? `output ${ch.out + 1}: its driver has confirmed power data, but the approved reference has no chain gain for this output — it doesn't play (remove the power data, or set the reference)`
      : `output ${ch.out + 1}: the driver's power limit ${l.limitDbfs.toFixed(1)} dBFS is below the −50 dBFS ladder start — it can't be played safely`, channel: ch.out, levelDbfs: null };
  }
  const top = Math.min(levelDbfsRms, policy.capDbfsRms);                // the verify / display default
  const acousticRef = policy.acousticReference ?? null;
  // D-063: the SPL calibration of THIS mic input (E-80 one rule); the target applies only with a plausible cal
  const spl = splCalibration(micCal, { input: { label: info.inputLabel ?? null, channel: info.micChannel ?? 0 } });
  let micCheck = null, calOk = false;                                 // the silent-room plausibility, from the first ambient capture
  const hearingMax = spl.status === 'verified' ? HEARING_MAX_SPL_DB : HEARING_MAX_PROVISIONAL_SPL_DB;
  const targetCapped = Number.isFinite(targetSplDb) ? Math.min(targetSplDb, hearingMax) : Infinity;                 // v1.48 owner-rig acoustic reference (null = not evaluable)
  const steps = [-50, -45, -40, -35].filter((l) => l <= policy.capDbfsRms + 1e-9);   // verify retry levels (F-114)
  const ladderId = {}, issued = [];
  const result = { channels: {}, sets: [] };
  let tripped = null;
  // BUG-129 (AD): the FIRST adapter error is the cause (a gate trip mutes the output, and the watchdog's 'mic-silent' that
  // follows must not relabel it); the stop carries that error's own code, 'watchdog-tripped' only for a watchdog trip
  const off = adapter.on('error', (e) => { tripped ??= e; });
  const tripCode = (t) => (typeof t?.code === 'string' && t.code ? t.code : 'watchdog-tripped');
  const tripFail = (ch, lv) => {
    const code = tripCode(tripped), f = fail(code, tripped.message, ch, lv);
    f.reason = tripped.reason ?? null;
    if (Number.isFinite(tripped.peakDbfs)) f.details = { peakDbfs: tripped.peakDbfs, allowedDbfs: tripped.allowedDbfs ?? null };   // output-peak-tripped
    return f;
  };
  // team-lead: the warnings name their output(s): warningOuts { code: [out, …] } (null = the joint step's set)
  const warnings = [], warningOuts = {}, e70 = {}, referenceInvalidated = [];
  const warn = (code, out) => { if (!warnings.includes(code)) warnings.push(code); const l = (warningOuts[code] ??= []); if (!l.includes(out)) l.push(out); };
  // AE v1.78: infos (no warning severity): 'low-margin' at +20…+30, 'late-presence'
  const infos = [], infoOuts = {};
  const addInfo = (code, out) => { if (!infos.includes(code)) infos.push(code); const l = (infoOuts[code] ??= []); if (!l.includes(out)) l.push(out); };
  const fail = (code, message, ch, levelDbfs) => {
    // AD §85 N1: any ladder failure ends it — except 'checks-stalled' (AD EF-1: a latched stop, the user repeats the step)
    if (code !== 'checks-stalled') { try { adapter.governor.endSequenceAttestation?.(`ladder-${code}`); } catch { /* no governor support */ } }
    tEvent('ladder-stop', { code, message, channel: ch?.out ?? null, levelDbfs: levelDbfs ?? null });
    for (const h of issued) data.get(h).dead = true;
    if (ch && e70[ch.out]) { e70[ch.out].verdict = e70[ch.out].verdict ?? code; e70[ch.out].confirmed = false; }
    return { ok: false, code, message, channel: ch?.out ?? null, levelDbfs: levelDbfs ?? null, warnings: [...warnings], warningOuts: structuredClone(warningOuts), channels: structuredClone(e70),
             referenceInvalidated: structuredClone(referenceInvalidated), micCheck };
  };
  // AD §40 AG-2: "I changed the amplifier gain" for exactly these outputs — an option of THIS run only (never persisted),
  // only while armed; AG-3: recorded as referenceInvalidated { out, by, at } in the result and the summary
  if (gainChangedOuts !== undefined) {
    if (!Array.isArray(gainChangedOuts) || !gainChangedOuts.every((o) => channels.some((c) => c.out === o)))
      return { ok: false, code: 'ladder-options-invalid', message: 'gainChangedOuts must list outputs of this ladder', channel: null, levelDbfs: null };
    if (!adapter.governor.armed) return { ok: false, code: 'not-armed', message: 'gainChangedOuts only within the current arming', channel: null, levelDbfs: null };
    for (const o of new Set(gainChangedOuts)) referenceInvalidated.push({ out: o, by: 'gain-changed', at: new Date().toISOString() });
    adapter.governor.endSequenceAttestation?.('gain-changed');           // AD §85 N3: "I changed the amplifier gain" ends a sequence attestation
  }
  let stepIndex = 0;
  // E-70d (AE, AD WD-FL-1): the gap between programs = max(0.5 s, D_chain + 0.5 s) — the tail (latency + fade + decay)
  // must be gone before the next watchdog window starts with its low expectation. D_chain from the last correlation,
  // before the first: base + output latency + 0.5 s
  let chainDelayFrames = null;
  const gapFrames = () => ladderGapFrames({ chainDelayFrames, info, fs });
  // BUG-095 (worker-live's 4× profile): the ladder's spectral work (stats, presence) runs in the engine worker, in ONE batch
  // per check; the main thread only slices the mic span and fills the played reference (both transferred). tasks:
  // { kind: 'stats', a, b, band } | { kind: 'presence', a, b, bands, ref: a refAt (default: none) } on mic frames of x.
  const MLAG = Math.round(PRESENCE_MAX_LAG_S * fs);
  const dsp = async (x, tasks) => {
    let lo = Infinity, hi = -Infinity;
    const spans = new Map();
    for (const t of tasks) {
      lo = Math.min(lo, t.a); hi = Math.max(hi, t.b);
      if (t.kind === 'presence') { const sp = spans.get(t.ref) ?? [Infinity, -Infinity]; sp[0] = Math.min(sp[0], t.a - MLAG); sp[1] = Math.max(sp[1], t.b); spans.set(t.ref, sp); }
    }
    const refs = [], idx = new Map();
    for (const [r, [r0, r1]] of spans) { const arr = new Float64Array(r1 - r0); r.fill(r0, arr); idx.set(r, refs.length); refs.push({ ref: arr, ref0: r0 }); }
    const wire = tasks.map((t) => (t.kind === 'presence' ? { kind: 'presence', a: t.a, b: t.b, bands: t.bands, ref: idx.get(t.ref) } : { kind: 'stats', a: t.a, b: t.b, band: t.band }));
    // AD (engine-095): a worker that never answers must not hang the ladder — every batch is bounded (wall clock, max(2 s,
    // 3 × its span)); past it → 'ladder-checks-failed' (in the stream: failCheck, fail closed; elsewhere: the ladder's fail)
    return bounded(client.ladderDsp({ x: x.slice(lo, hi), x0: lo, refs, fs, tasks: wire }), Math.max(LADDER_DSP_MIN_BOUND_MS, 3000 * (hi - lo) / fs));
  };
  // BUG-095: plans built before the first check (bounded too: a cold plan only costs time, a hung worker never blocks)
  try { await bounded(client.warm?.(fs) ?? Promise.resolve(), LADDER_DSP_MIN_BOUND_MS); } catch { /* the batches carry their own bound */ }
  // E-70c: the ambient = the median of the 0.5 s windows of 2 s of silence; their spread > 6 dB → 'noisy-room'
  const ambientOf = async (band, out = null) => {
    const x = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(LADDER_CAPTURE_LEAD_S * fs), Math.round(LADDER_AMBIENT_E70C_S * fs), 'ambient');
    const w = Math.round(AMBIENT_WINDOW_S * fs), wins = [];
    { const tasks = []; for (let o = 0; o + w <= x.length; o += w) tasks.push({ kind: 'stats', a: o, b: o + w, band }); wins.push(...await dsp(x, tasks)); }   // BUG-095
    const med = (v) => { const a = [...v].sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };
    // the spread on a 20 Hz high-passed copy (2 × 1st order): sub-audio drift/rumble isn't "music or talking"
    const ws = Math.round(AMBIENT_SPREAD_WINDOW_S * fs), dbs = [], hpA = Math.exp(-2 * Math.PI * 20 / fs), h = new Float64Array(x.length);
    for (let pass = 0, src = x; pass < 2; pass++, src = h) { let px = 0, py = 0; for (let i = 0; i < src.length; i++) { const v = src[i]; py = hpA * (py + v - px); px = v; h[i] = py; } }
    for (let o = 0; o + ws <= h.length; o += ws) { let e = 0; for (let i = o; i < o + ws; i++) e += h[i] * h[i]; dbs.push(db10(e / ws)); }
    const sorted = [...dbs].sort((p, q) => p - q), pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    const spreadDb = pct(0.9) - pct(0.1);                                  // AE: p90 − p10 (stationary LF rumble scatters max − min)
    const ms = med(wins.map((q) => q.ms)), inBand = med(wins.map((q) => q.inBand));
    const noisy = spreadDb > NOISY_SPREAD_DB;
    if (noisy) warn('noisy-room', out);
    // BUG-075 (AE): the room's broadband p95 over 0.1 s windows — the measurement watchdog's floor (a room swing ≠ a fault)
    const ms01 = []; { const w1 = Math.round(0.1 * fs); for (let o = 0; o + w1 <= x.length; o += w1) { let e = 0; for (let i = o; i < o + w1; i++) e += x[i] * x[i]; ms01.push(e / w1); } }
    ms01.sort((p, q) => p - q);
    const p95Ms = ms01.length ? ms01[Math.min(ms01.length - 1, Math.floor(0.95 * ms01.length))] : ms;
    tPublish('ambient', { out, rmsDbfs: db10(ms), inBandDbfs: db10(inBand), p95Dbfs: db10(p95Ms), spreadDb, noisy });
    return { x, ms, p95Ms, inBand, rmsDbfs: db10(ms), peakDbfs: Math.max(...wins.map((q) => q.peakDbfs)), spreadDb, noisy };
  };

  /**
   * One ramp program (E-70): out(s) at `top`, hold at the governor's start level, ramp, hold at top. Streams the mic and
   * stops at the first implausible reading (E-70b/E-70c). → { holdStart, holdTop, verdict, … } or { failed }.
   */
  const rampStep = async ({ chs, band, amb, verifyCh = null, onHoldStart = null, chanRes = null, top, levels = null }) => {
    if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', chs[0], null) };
    const joint = chs.length > 1;
    // architect §3.1 "Waiting in silence": before each program above the attestation level the ladder waits SILENT until a
    // fresh FULL chain-check GO appears (the engine polls the file every ≤ 2 s — agent runs need no click) or the caller's
    // beforeProgram resolves true (the operator path, after attestChain('operator')); false → 'aborted'; 180 s →
    // 'chain-wait-timeout'. Nothing plays while waiting; the GO is re-validated (pull/consume) only at the start itself.
    if (top > (adapter.governor.attestationAboveDbfsRms ?? Infinity) && (beforeProgram || adapter.governor.chainAttestationUrl)) {
      // scope: what to pass to attestChain({ source: 'operator', verdict: 'GO', scope }) so ONE attestation covers this
      // ladder and the measurement on the same outputs (team-lead GOAL item 0, AD §85 N1)
      const info = { outs: chs.map((c) => c.out), levelDbfs: top, index: stepIndex + 1, joint, scope: { outs: channels.map((c) => c.out) } };
      // hotfix 2 (live 2026-12-24): the sequence attestation (one per ladder plan + measurement, AD §85) covers this program
      // → no silent wait (the governor still checks it at the start); otherwise a fresh GO file or the operator's click
      if (!adapter.governor.sequenceCovers?.(info.outs) && !(await adapter.governor.pullChainAttestation()).ok) {
        try { onWaiting({ state: 'waiting-chain', ...info }); } catch { /* display only */ }
        let decided = null;
        if (beforeProgram) Promise.resolve().then(() => beforeProgram(info)).then((v) => { decided ??= v === true ? 'operator' : 'abort'; }, () => { decided ??= 'abort'; });
        const t0 = Date.now(), wait = Math.min(CHAIN_WAIT_MAX_MS, chainWaitMs ?? CHAIN_WAIT_MAX_MS);
        while (!decided) {
          if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped while waiting for the chain check', joint ? null : chs[0], null) };
          if (Date.now() - t0 >= wait) return { failed: fail('chain-wait-timeout', `no fresh chain check (GO) within ${(wait / 1000).toFixed(0)} s before the program at ${top.toFixed(1)} dBFS`, joint ? null : chs[0], null) };
          await new Promise((r) => setTimeout(r, Math.min(CHAIN_POLL_MS, wait / 20)));
          if (!decided && (await adapter.governor.pullChainAttestation()).ok) decided = 'file';
        }
        if (decided === 'abort') return { failed: fail('aborted', 'the ladder was stopped before a program above the attestation level', joint ? null : chs[0], null) };
        try { onWaiting({ state: 'resumed', by: decided, ...info }); } catch { /* display only */ }
      }
    }
    const prog = joint
      ? pinkSetProgram({ channels: chs.map((c) => ({ out: c.out, stimulusHpHz: c.stimulusHpHz ?? null, levelDbfsRms: levels[c.out] })), levelDbfsRms: top, durationS: LADDER_HOLD_S, sampleRate: fs, preHoldS: LADDER_PRE_HOLD_S })
      : pinkProgram({ out: chs[0].out, levelDbfsRms: top, durationS: LADDER_HOLD_S, stimulusHpHz: chs[0].stimulusHpHz ?? null, sampleRate: fs, preHoldS: LADDER_PRE_HOLD_S,
                      ...(verifyCh ? { verifyInputId: verifyCh.inputId } : {}) });
    stepIndex++;
    const stepHandle = issue('step', { kind: 'step', ladderId, token, out: joint ? null : chs[0].out, outs: chs.map((c) => c.out), levelDbfs: top, hpHz: joint ? null : (chs[0].stimulusHpHz ?? null),
                                       index: stepIndex, verify, probe: false, ramp: true, joint, preHoldS: LADDER_PRE_HOLD_S, expected: null, used: false, dead: false, confirm: result,
                                       ...(joint ? { levels: { ...levels } } : {}) });
    issued.push(stepHandle);
    if (top > (adapter.governor.attestationAboveDbfsRms ?? Infinity)) await adapter.governor.pullChainAttestation();   // D-056
    const pb = adapter.play(prog, { startFrame: adapter.nowFrame() + Math.round(LADDER_CAPTURE_LEAD_S * fs), ladder: stepHandle });   // BUG-124: the ramp's check stream starts with it
    const env = pb.envelope ?? null, P = pb.preambleFrames ?? 0, N = pb.durationFrames, F = Math.round(0.05 * fs), L = prog.periodSamples;
    const levelAt = (k) => top + envelopeDbAt(env, k);                  // the loudest output's level at program frame k
    // E-70c v1.51: the mic hears the output `delay` frames later (chain latency up to 1.5 s): mic windows are compared
    // with the gain that was PLAYED delay earlier; the delay comes from the correlation (first at the end of the hold)
    let delay = 0;
    const heardAt = (k) => levelAt(k - delay);
    const holdA = env ? [F + Math.round(0.5 * fs), env.rampStartFrame] : null;             // hold at the start level
    const holdB = [P + Math.round(0.5 * fs), N - F];                                       // hold at the top
    // the check window = ONE PERIOD of the stimulus (1.37 s at 48 kHz): any full period contains every stimulus bin exactly,
    // so a narrow band's (the sub's 40–120 Hz) energy doesn't scatter with the window position (a 1 s window did by ±1 dB
    // → false 'ladder-nonlinear' in quiet chains); only the room noise varies
    const W = L, C = Math.round(LADDER_CHECK_S * fs);
    // AE v1.79: the sub band (40–120 Hz) uses a 4 s coherent window (processing gain ≈ 25 dB instead of ≈ 22); mains 2 s
    const subWin = !joint && (chs[0].kind ?? 'main') === 'sub';
    const CW = Math.round((subWin ? SUB_PRESENCE_WINDOW_S : PRESENCE_WINDOW_S) * fs);
    // a coherent level is only comparable once its whole presence window (CW back from b) lies after the sound arrived
    const settled = (bb) => bb - CW >= delay + F;
    // E-70c: the PLAYED stimulus (sum of the outputs' periodic buffers × the governor's envelope; the fade only lowers)
    const bufs = [...prog.buffers.values()];
    const sumBuf = new Float32Array(L);                                 // one period of the summed outputs
    for (const b of bufs) for (let i = 0; i < L; i++) sumBuf[i] += b[i];
    const refAt = { fill(k0, out) {                                     // gain re-evaluated every 64 frames (≤ 0.001 dB at 0.6 dB/s)
      for (let j0 = 0; j0 < out.length; j0 += 64) {
        const kc = k0 + j0, g = kc < 0 || kc >= N ? 0 : Math.pow(10, envelopeDbAt(env, kc) / 20);
        for (let j = j0; j < Math.min(out.length, j0 + 64); j++) {
          const k = k0 + j;
          out[j] = k < 0 || k >= N ? 0 : sumBuf[(((k - P) % L) + L) % L] * g * (k < F ? k / F : 1);
        }
      }
    } };
    // E-94 (v1.91): the joint step is judged PER CHANNEL on its own stimulus (the channels' stimuli are uncorrelated, so
    // their coherent levels separate): expected = its single-channel coherent level scaled to the joint level
    const jointRefs = joint && levels ? chs.map((c) => {
      const single = result.channels[c.out], b = prog.buffers.get(c.out);
      if (!single || !Number.isFinite(single.coherentDbfs) || !b) return null;
      const sub = (c.kind ?? 'main') === 'sub';
      const at = { fill(k0, out) {
        for (let j0 = 0; j0 < out.length; j0 += 64) {
          const kc = k0 + j0, g = kc < 0 || kc >= N ? 0 : Math.pow(10, envelopeDbAt(env, kc) / 20);
          for (let j = j0; j < Math.min(out.length, j0 + 64); j++) { const k = k0 + j; out[j] = k < 0 || k >= N ? 0 : b[(((k - P) % L) + L) % L] * g * (k < F ? k / F : 1); }
        }
      } };
      return { out: c.out, refAt: at, band: sub ? BANDS.sub : BANDS.main, CW: Math.round((sub ? SUB_PRESENCE_WINDOW_S : PRESENCE_WINDOW_S) * fs),
               zSlope: single.zThresholds?.slope ?? (sub ? SUB_Z_THRESHOLD_DB : SLOPE_MIN_Z_DB), cohSingle: single.coherentDbfs, zSingle: single.coherentZDb ?? 0,
               confSingle: single.confirmedDbfs, top: levels[c.out], run: 0, delay: 0, worst: null };
    }).filter(Boolean) : [];
    const kind = joint ? 'set' : (chs[0].kind ?? 'main');
    // AE v1.79: band-relative Z thresholds from the processing gain PG = 10·log10(B·T): Z_slope = min(20, PG − 5),
    // Z_confirm = min(25, PG − 5) (mains 2 s ≈ 40 dB → 20/25; sub 4 s ≈ 25 dB → 20/20)
    const inBandHz = joint ? [40, 5000] : kind === 'sub' ? BANDS.sub : BANDS.main;
    const PG = 10 * Math.log10((inBandHz[1] - inBandHz[0]) * CW / fs);
    // the sub's measured clean-signal Z ceiling at 4 s is ≈ 19.5–22 dB (signal-limited, AE): Z_slope = Z_confirm = 16.5 (AE v1.80, final)
    const zSlope = kind === 'sub' ? SUB_Z_THRESHOLD_DB : Math.min(SLOPE_MIN_Z_DB, PG - 5), zConfirm = kind === 'sub' ? SUB_Z_THRESHOLD_DB : Math.min(CONFIRM_MIN_Z_DB, PG - 5);
    if (chanRes) chanRes.zThresholds = { slope: zSlope, confirm: zConfirm, pgDb: PG };
    // E-97 (v1.98, AD §92 BB-2): a black-box output (no speaker description) gets the HF-only check on M/H coherent bands
    // (not for a 'sub' channel: there the EC-1 identity rule D ≥ +10 dB already stops a tweeter-like response, and a sub's
    // M/H bands are empty by design — AE asked)
    const hfCheck = !joint && (chs[0].kind ?? 'main') !== 'sub' && !!adapter.governor.isBlackBoxOutput?.(chs[0].out);
    const bandsFor0 = joint ? { in: [40, 5000] } : kind === 'sub' ? { in: BANDS.sub, low: IDENTITY_LOW_HZ, high: IDENTITY_HIGH_HZ } : { in: BANDS.main, low: IDENTITY_LOW_HZ, high: IDENTITY_HIGH_HZ };
    const bandsFor = hfCheck ? { ...bandsFor0, hfM: HF_CHECK_M_HZ, hfH: HF_CHECK_H_HZ } : bandsFor0;
    const hf = { mRun: 0, hRun: 0, mLowRun: 0, passed: false, mWinS: null, mLong: null, mLongBusy: false };   // v1.125 (2a): M's long window, once grown
    // AD §103 SB-1: a 'sub' on a BLACK-BOX output is unverified — its identity is judged from the FIRST check, not only once
    // the sub band is present (a tweeter gives nothing at 40–120 Hz, so presence would never come and the ramp would run
    // full-band pink into it): 1–4 kHz present (2 consecutive) while the sub band is absent, or D < +10 → unexpected-speaker
    const sbCheck = !joint && (chs[0].kind ?? 'main') === 'sub' && !!adapter.governor.isBlackBoxOutput?.(chs[0].out);
    const sb = { highRun: 0 };
    if (hfCheck && chanRes) chanRes.hfCheck = 'pending';
    const presTask = (bb) => ({ kind: 'presence', a: Math.max(0, bb - CW), b: bb, bands: bandsFor, ref: refAt });   // BUG-095: in the worker
    const noisy = !!amb.noisy;
    const cr = chanRes ?? {};
    cr.slopeCheck = noisy ? 'correlation' : 'energy';
    let nextCheck = W, why = null, noSignalChecked = !env || levelAt(env.rampEndFrame) < LADDER_NO_SIGNAL_DBFS - 1e-9;
    // E-70e step 1: the presence state — 'absent' until PRESENCE_CONSECUTIVE consecutive present windows; presFrom = the first
    // of them (onset/slope references must lie at or after it: before it the mic is room noise, never a verdict)
    let presRun = 0, isPresent = false, presFrom = Infinity, presRunFrom = null, lowZRun = 0, lastAbsentLv = null, justPresent = false, emergeLv = null, relWatchOn = false;
    const hist = [], chunks = [];                                        // chunks: 0.5 s broadband power, for sudden-onset
    let holdStart = null, lastFilled = 0, lastX = null, lastPres = null, hadPeak = false, early = null;
    cr.chainGainCheck = joint ? null : (acousticRef?.[chs[0].out] ? 'ok' : 'not-evaluable');
    const stopWith = (code, message, lv) => { why = { code, message, lv }; };
    // ≤ one window per task (team-lead: no main-thread task > 50 ms): a backlog continues in the next task. BUG-095: a check's
    // spectral work is ONE engine-worker batch; checks stay strictly one at a time (in order), a backlog continues after it
    let pending = false, inflight = null, streamError = null;
    const failCheck = (e) => {                                          // fail closed, as a failed check stream (BUG-102)
      if (why || streamError) return;
      streamError = e;
      try { console.error('einmessen ladder: a level check failed, programme stopped:', e); } catch { /* no console */ }
      try { tEvent('ladder-stream-failed', { code: e?.code ?? null, message: String(e?.message ?? e) }); } catch { /* telemetry off */ }
      try { pb.stop(); } catch { /* stopped */ }
      try { cap?.cancel(); } catch { /* ended */ }
    };
    const check = (x, filled) => {
      lastX = x; lastFilled = filled;
      if (pending || why || streamError) return;
      pending = true;
      inflight = checkOne(x, filled).then((worked) => worked, (e) => { failCheck(e); return false; })
        .then((worked) => { pending = false; inflight = null; if (worked && !why && !streamError) check(lastX, lastFilled); });
    };
    const checkOne = async (x, filled) => {
      // HOLD-1 (AD ES-1, AE E-90 v1.58): after the early-stop decision the output holds the decision level; the confirmed
      // stats come from one steady window at it, D + 50 ms after the hold (the mic hears it D later) — then STOP
      if (early) {
        if (why) return;
        lastCheckFrame = adapter.nowFrame();                              // v1.114: the hold's windows keep the liveness
        if (signal?.aborted) why = { code: 'aborted', message: 'ladder stopped' };
        else if (early.win && filled >= early.win[1]) {
          [early.held, early.heldPres] = await dsp(x, [{ kind: 'stats', a: early.win[0], b: early.win[1], band }, presTask(early.win[1])]);
          if (!why) why = { code: 'early', lv: early.lv };
        }
        if (why) { try { pb.stop(); } catch { /* stopped */ } cap.cancel(); }
        return false;
      }
      let worked = false;
      // worker-ui: the start hold's result as soon as its window is captured (not only after the whole program)
      if (holdA && !holdStart && filled >= holdA[1]) {
        worked = true;
        const [hs, ph] = await dsp(x, [{ kind: 'stats', a: holdA[0], b: holdA[1], band }, presTask(holdA[1])]);
        if (why) return false;
        holdStart = hs;
        if (ph.in.present) delay = ph.in.lagFrames;
        else if (!joint) warn('silent-at-start', chs[0].out);              // E-70c: info only
        try { onHoldStart?.(top + env.startDb, holdStart); } catch { /* a display callback never stops the ladder */ }
      }
      for (let once = 0; once < 1 && !why && filled >= nextCheck; once++) {
        worked = true;
        const a = nextCheck - W, b = nextCheck; nextCheck += C;
        if (signal?.aborted) { why = { code: 'aborted', message: 'ladder stopped' }; break; }
        // BUG-095: this check's whole spectral work in one worker batch (window stats, presence, the 0.5 s segment, the
        // joint step's per-channel presences); the rules below run on its results exactly as before
        const jointDue = joint && jointRefs.length ? jointRefs.filter((jr) => b >= jr.CW) : [];
        const rs = await dsp(x, [{ kind: 'stats', a, b, band }, presTask(b), { kind: 'stats', a: b - C, b, band },
          ...jointDue.map((jr) => ({ kind: 'presence', a: b - jr.CW, b, bands: { in: jr.band }, ref: jr.refAt }))]);
        if (why) break;                                                   // stopped meanwhile (STOP, a trip, stalled)
        const jointPres = new Map(jointDue.map((jr, i) => [jr, rs[3 + i].in]));
        const st = rs[0], lv = heardAt((a + b) / 2), sig = Math.max(st.inBand - amb.inBand, 0);
        const phase = env && b <= env.rampStartFrame ? 'hold' : env && (a + b) / 2 < env.rampEndFrame ? 'ramp' : 'top';
        // E-70e (D-060): presence on EVERY check (a start below the room noise is the normal case); computed before the
        // display callback so onRamp carries it (QE)
        const pres = rs[1];
        onRamp({ out: joint ? null : chs[0].out, outs: chs.map((c) => c.out), levelDbfs: lv, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, phase,
                 zDb: pres.in.peakDb, present: pres.in.present, coherentDbfs: pres.in.present ? pres.in.levelDbfs : null, ambientInBandDbfs: db10(amb.inBand) });
        const tg = adapter.governor.micTighteningDb ?? 0;                  // E-93 MP-2: the session tightening
        const bEff = micRmsAbs();                                         // (b)_eff: MP-2 tightening and the BS-1 floor
        if (st.peakDbfs >= -10 - tg) { stopWith('ladder-peak', `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ ${(-10 - tg).toFixed(0)} at ${lv.toFixed(1)} dBFS`, lv); break; }
        if (st.rmsDbfs > bEff) { stopWith('ladder-loud', `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > ${bEff.toFixed(1)} at ${lv.toFixed(1)} dBFS`, lv); break; }
        // E-70c sudden onset: the latest 0.5 s vs the 0.5 s one second earlier, broadband (noisy room: the coherent in-band level)
        const seg = rs[2], lvSeg = heardAt(b - C / 2);
        chunks.push({ ms: seg.ms, lv: lvSeg, a: b - C });
        // E-90: an early-stop candidate (in-band P_sig ≥ ambient + 30 dB) also gets its presence, so the identity and chain-gain
        // checks below judge the confirmed level even below −40 (an early stop never confirms an unchecked speaker)
        const earlyCandEnergy = !joint && !noisy && a >= delay + F && sig >= Math.pow(10, EARLY_STOP_MARGIN_DB / 10) * amb.inBand;
        // E-70b/c: the −40 checks trigger on the level at the window's END (a one-period window centres 0.68 s ≈ 0.4 dB
        // back; the QE bound is −40 + 0.7 dB for everything played)
        const lvEnd = heardAt(b), atFloor10 = lvEnd >= RAMP_FLOOR_DBFS + LADDER_NO_SIGNAL_RISE_DB - 1e-9;
        void atFloor10;
        lastPres = pres;
        if (pres.in.present) { if (presRun === 0) presRunFrom = a; presRun++; } else { presRun = 0; presRunFrom = null; }
        justPresent = false;
        if (!isPresent && presRun >= PRESENCE_CONSECUTIVE) { isPresent = true; justPresent = true; presFrom = presRunFrom; cr.presenceAtDb = lvEnd; if (lvEnd > IDENTITY_FROM_DBFS) addInfo('late-presence', chs[0].out); }
        lowZRun = pres.in.peakDb < PRESENCE_LOST_Z_DB ? lowZRun + 1 : 0;
        // D-063: our coherent loudness at the mic (dB SPL) reached the target → stop rising here (the early-stop path)
        // E-93 (1): SPL mode (a plausible cal and no 'mic-reads-low') — our coherent level in the presence band in dB SPL
        const mCohNow = pres.in.present ? pres.in.levelDbfs - db10(amb.inBand) : null;
        const splNow = calOk && pres.in.present ? pres.in.levelDbfs + spl.offsetDb : null;
        const targetHit = !joint && isPresent && splNow !== null && splNow >= targetCapped && mCohNow >= TARGET_MIN_MARGIN_DB;
        const hearingHit = !joint && isPresent && splNow !== null && splNow + HEARING_COHERENT_EXTRA_DB >= hearingMax;
        // E-70e (3) / E-93: the +30 early stop on the COHERENT margin, in every mode (the energy one below stays too)
        const cohEarly = !joint && isPresent && mCohNow !== null && mCohNow >= EARLY_STOP_MARGIN_DB;
        // BUG-120 (loopback, worker-live's probe): the ENERGY early stop fired at m_energy ≥ +30 while the coherent margin
        // was just below +30 and no slope verdict had passed yet; the confirm gate (AE v1.78: a slope verdict, or m_coh ≥ +30
        // when none can be made) then refused the held level ('the level rise could not be checked even once') — a dead
        // end on any well-coupled speaker. The energy early stop now only fires where the confirm gate can pass: after a
        // passed slope verdict, or at m_coh ≥ LOW_MARGIN_FULL_DB. Otherwise the ramp goes on (within every limit).
        const earlyCand = earlyCandEnergy && (cr.slopePassed === true || (mCohNow !== null && mCohNow >= LOW_MARGIN_FULL_DB));
        // E-93 v1.90: the mic's own headroom — the check-window broadband RMS reaching the active (b) threshold − 6 dB
        const headroomRaw = st.rmsDbfs >= bEff - MIC_HEADROOM_DB;
        const headroomHit = !joint && headroomRaw, jointHeadroom = joint && headroomRaw;   // E-94: the joint step on the SUM
        if (isPresent && pres.in.present) { hadPeak = true; delay = pres.in.lagFrames; }
        else if (!isPresent && pres.in.present) delay = pres.in.lagFrames;          // provisional, for the level mapping
        // E-70e step 1 (D-060; AE: coherent path only after presence, today's ±2 dB / +6 dB rules, judged only at m ≥ +10;
        // never in-band or broadband energy): m = C_in − A_in of this window
        const ambInDb = db10(amb.inBand), mNow = pres.in.present ? pres.in.levelDbfs - ambInDb : null;
        // E-70e EE-1: watchdog rule (c) only while our speaker dominates the mic (present and m ≥ +10); the adapter offers
        // the switch only for this ladder program (engine-issued step handle); the absolute limits always stay on
        // (AD §81 J-1: the same rule on the joint step's presence — it is the loudest ladder program)
        const relActive = isPresent && pres.in.present && mNow >= COHERENT_JUDGE_MIN_M_DB;
        if (relActive !== relWatchOn) { relWatchOn = relActive; try { pb.setRelativeWatch?.(relActive); } catch { /* playback over */ } }
        // AE v1.79: a coherent level belongs to the gain at ITS window's centre − D (2 s mains, 4 s sub)
        const lvC = heardAt(b - CW / 2);
        // emergence (E-70e (3), AD §68 L3a): absent → present already ≥ +10 above the room while the gain rose ≤ 3 dB since the
        // last absent check → the speaker jumped on (an amp waking from standby); not if present from the program's first check
        // (the 2 s presence window smears an abrupt start over ≈ 4 checks: judged while the gain is still within 3 dB of it)
        if (justPresent) emergeLv = lastAbsentLv;
        // (+ the ramp over one coherent window: a 4 s sub window smears the wake-up over 2.4 dB of gain — PROPOSAL, AE)
        if (isPresent && emergeLv !== null && mNow !== null && mNow >= COHERENT_JUDGE_MIN_M_DB && lv - emergeLv <= EMERGENCE_MAX_RISE_DB + RAMP_RATE_DB_PER_S * CW / fs) {
          stopWith('sudden-onset', `the speaker came on abruptly: from undetectable to ${mNow.toFixed(1)} dB above the room within ${(lv - emergeLv).toFixed(1)} dB of gain at ${lv.toFixed(1)} dBFS (an amplifier waking from standby? E-70e)`, lv); break;
        }
        if (isPresent && pres.in.present && pres.in.peakDb >= zSlope && settled(b)) {
          // the reference = the latest judged window that doesn't overlap this one's 2 s presence window (an abrupt step is
          // fully visible between them; overlapping windows would smear it into the slope check)
          // AE v1.79: no m precondition; both windows present with Z ≥ Z_slope; ΔC > ΔG + 6 + e(Z₁) + e(Z₂)
          const prevC = [...hist].reverse().find((h) => h.cIn !== undefined && h.a >= presFrom && settled(h.b) && h.z >= zSlope && h.b <= b - CW);
          if (prevC && b - prevC.b <= CW + 2 * C && pres.in.levelDbfs - prevC.cIn > (lvC - prevC.lvC) + ONSET_MARGIN_DB + coherentErrDb(pres.in.peakDb) + coherentErrDb(prevC.z)) { stopWith('sudden-onset', `the speaker came on abruptly (+${(pres.in.levelDbfs - prevC.cIn).toFixed(1)} dB of coherent level at ${lv.toFixed(1)} dBFS)`, lv); break; }
        }
        // E-70e step 1 (D-060): no-signal only at −35 (window end) if presence was never established — the end of the
        // unattested region; below it a quiet or noisy start is normal and the ramp continues
        if (!noSignalChecked && lvEnd >= LADDER_NO_SIGNAL_DBFS - 1e-9) {
          noSignalChecked = true;
          if (!isPresent) { stopWith('ladder-no-signal', `nothing from this speaker reaches the mic at ${lvEnd.toFixed(1)} dBFS (no correlation with the test signal, E-70e)`, lvEnd); break; }
        }
        // EC-1 identity on coherent levels, every check from −40 on and at an early stop (D = C(40–120 Hz) − C(1–4 kHz))
        if (!joint && isPresent && pres.in.present && (lvEnd >= IDENTITY_FROM_DBFS - 1e-9 || earlyCand || targetHit || cohEarly || hearingHit)) {
          const D = identityDb(pres);
          cr.cInDb = pres.in.levelDbfs; cr.cOutDb = kind === 'sub' ? (pres.high.present ? pres.high.levelDbfs : null) : (pres.low.present ? pres.low.levelDbfs : null);
          if (kind === 'sub' ? subIdentityWrong(pres) : D !== null && D > IDENTITY_MAIN_MAX_DB) {
            stopWith('unexpected-speaker', `the sound at this output doesn't match its speaker type (${kind}): ${identityText(kind, pres)}`, lvEnd); break;
          }
          if ((kind === 'sub' ? subIdentityOk(pres) : D !== null) && !cr.identityPassed) { cr.identityPassed = true; cr.identityPassedAtDbfs = lvEnd; }   // v1.125: a sub passes only on the bound
        }
        if (sbCheck) {
          const hi = pres.high;
          // v1.125 (1), BUG-121: "HF present, sub band absent" is a wrong speaker only if even the sub band's detection limit
          // stays > 10 dB below the HF level (a noisy room hides a real sub's bass longer than its faint 1–4 kHz leakage)
          sb.highRun = hi?.present && subIdentityWrong(pres) ? sb.highRun + 1 : 0;
          const subTxt = `the sound at output ${chs[0].out + 1} doesn't match a sub (almost nothing at 40–120 Hz, but present at 1–4 kHz): a tweeter or a main on this output? Check the wiring, or describe the speaker`;
          if (sb.highRun >= PRESENCE_CONSECUTIVE && !pres.in.present) { stopWith('unexpected-speaker', subTxt, lvEnd); break; }
          if (pres.in.present && subIdentityWrong(pres)) { stopWith('unexpected-speaker', `the sound at this output doesn't match its speaker type (sub): ${identityText('sub', pres)}`, lvEnd); break; }
          // AD (engine-bb, SB-1 keeps a deadline): the bound may leave a tweeter "undecided" in a rumbling room, so like
          // E-97's 'hf-only-unverified': 1–4 kHz present (2 checks) but the sub identity not proven by −40 → stop
          if (subIdentityOk(pres) && !cr.identityPassed) { cr.identityPassed = true; cr.identityPassedAtDbfs = lvEnd; }
          sb.hfRun = hi?.present ? (sb.hfRun ?? 0) + 1 : 0;
          if (sb.hfRun >= PRESENCE_CONSECUTIVE) sb.hfSeen = true;
          if (sb.hfSeen && !cr.identityPassed && lvEnd >= HF_CHECK_DEADLINE_DBFS - 1e-9) {
            stopWith('sub-unverified', `can't yet tell a sub from a tweeter on output ${chs[0].out + 1} here (it plays at 1–4 kHz, and the room's bass noise hides whether it plays deep bass): describe the speaker, or repeat in a quieter moment`, lvEnd); break;
          }
        }
        // E-97 BB-2: from the first present check on, every check: (i) M and H present and D_MH < −15 → 'hf-only-output';
        // (ii) H present with Z_H ≥ 30 and M absent (Z_M < 9 in 3 checks) → 'hf-only-output'; passed = both present, D ≥ −15.
        // Deadline: H present but not passed by −40 → 'hf-only-unverified' (v1 without the 10 s hold at −40: stricter, AE asked)
        if (hfCheck && isPresent) {
          const ph = pres.hfH;
          let pm = pres.hfM;
          // v1.125 (2a): H present but M absent at −45 / −42 → M in a 4 s / 8 s window (it stays grown); its level belongs to
          // the gain at ITS window's centre − D (v1.58), moved to the 2 s window's gain so D_MH compares like with like
          for (const [from, wS] of HF_M_LONG_WINDOWS) if (ph.present && !pm.present && lvEnd >= from - 1e-9 && (hf.mWinS ?? 0) < wS) hf.mWinS = wS;
          // team-lead (BUG-095): the long correlation (≤ 9.5 s of audio, ≈ 20 ms unthrottled) runs in the engine worker, one at
          // a time; a check uses the latest result from at most 2 checks back (its level moved to this check's 2 s window)
          if (hf.mWinS !== null) {
            const W = Math.min(b, Math.round(hf.mWinS * fs));
            if (W > CW && !hf.mLongBusy) {
              hf.mLongBusy = true;
              const bAt = b, a0 = b - W, Mlag = Math.round(PRESENCE_MAX_LAG_S * fs), xr = new Float64Array(W + Mlag);
              refAt.fill(a0 - Mlag, xr);
              client.presence(x.slice(a0, b), a0, xr, fs, { hfM: HF_CHECK_M_HZ })   // both transferred
                .then((r) => { hf.mLong = { pres: r.hfM, b: bAt, W }; }, () => { /* a failed long window: the 2 s one stays */ })
                .finally(() => { hf.mLongBusy = false; });
            }
            if (hf.mLong && b - hf.mLong.b <= 2 * C) {
              pm = { ...hf.mLong.pres, levelDbfs: hf.mLong.pres.levelDbfs + (heardAt(b - CW / 2) - heardAt(hf.mLong.b - hf.mLong.W / 2)) };
              cr.hfMWindowS = hf.mLong.W / fs;
            }
          }
          hf.mRun = pm.present ? hf.mRun + 1 : 0; hf.hRun = ph.present ? hf.hRun + 1 : 0; hf.mLowRun = pm.peakDb < PRESENCE_LOST_Z_DB ? hf.mLowRun + 1 : 0;
          const mOk = hf.mRun >= PRESENCE_CONSECUTIVE, hOk = hf.hRun >= PRESENCE_CONSECUTIVE;
          const D = mOk && hOk ? pm.levelDbfs - ph.levelDbfs : null;
          cr.hfDb = D;
          const tweeterText = `output ${chs[0].out + 1} sounds like a tweeter or a high-frequency driver alone (almost nothing below 500 Hz). Test noise contains deep bass, which can destroy such a driver. Describe it as a tweeter with its protection high-pass, or check the wiring.`;
          if (D !== null && D < HF_ONLY_D_DB) { cr.hfCheck = 'hf-only'; stopWith('hf-only-output', tweeterText, lvEnd); break; }
          if (hOk && ph.peakDb >= HF_ONLY_H_Z_DB && hf.mLowRun >= PRESENCE_LOST_CONSECUTIVE) { cr.hfCheck = 'hf-only'; stopWith('hf-only-output', tweeterText, lvEnd); break; }
          if (D !== null && D >= HF_ONLY_D_DB) { hf.passed = true; cr.hfCheck = 'passed'; }
          if (!hf.passed && hOk && lvEnd >= HF_CHECK_DEADLINE_DBFS - 1e-9) {
            cr.hfCheck = 'unverified';
            stopWith('hf-only-unverified', `couldn't confirm that output ${chs[0].out + 1} plays low frequencies; describe the speaker (its type and protection) to continue`, lvEnd); break;
          }
        }
        // v1.48 acoustic gain cross-check against the stored owner-rig reference: louder than +3 dB → stop before going higher.
        // AE (E-70c, step c): two measures, each compared with its own reference value (like with like):
        //  · gainDb: the ambient-subtracted in-band ENERGY per dB of output (gated by the correlation's "present"), once it
        //    is ≥ 10 dB above the ambient (below that the noise estimate scatters it) — the quiet-room check;
        //  · coherentGainDb: the COHERENT in-band level per dB of output (full-rate envelope peak) — the noisy-room check
        //    (music inflates the energy). A reference without coherentGainDb → in a noisy room the energy is compared anyway
        //    (it can only read louder: a false stop, never a missed one).
        if (!joint && isPresent && pres.in.present) {
          const eGain = !noisy && sig >= 10 * amb.inBand ? db10(sig) - lv : noisy && sig > 0 ? db10(sig) - lv : null;   // QE: never log(≤ 0) → null
          const cGain = pres.in.levelDbfs - lv;
          cr.coherentGainDb = cGain;
          if (eGain !== null) cr.gainDb = eGain;
          const ref = acousticRef?.[chs[0].out];
          if (ref && Number.isFinite(ref.gainDb)) {
            const useCoh = noisy && Number.isFinite(ref.coherentGainDb);
            const d = useCoh ? cGain - ref.coherentGainDb : eGain !== null ? eGain - ref.gainDb : null;
            if (d !== null) {
              cr.chainGainCheck = cr.chainGainCheck === 'changed' ? 'changed' : 'ok'; cr.chainGainBasis = useCoh ? 'coherent' : 'energy';
              if (d > CHAIN_GAIN_TOL_DB) { cr.chainGainCheck = 'changed'; stopWith('chain-gain-changed', `the chain is ${d.toFixed(1)} dB louder at the mic than the stored owner-rig reference (> +${CHAIN_GAIN_TOL_DB} dB, ${useCoh ? 'coherent level' : 'energy'}): has a gain in the chain changed?`, lv); break; }
            }
          }
        }
        // E-94 joint step: per channel, coherent level vs its single-channel coherent gain × the joint level; beyond
        // ±(2 + e(Z₁) + e(Z₂)) → 'joint-nonlinear' naming the channel (a shared amp or limiter compressing only when several play)
        if (joint && jointRefs.length) {
          let jn = null;
          for (const jr of jointRefs) {
            if (b < jr.CW) continue;
            const pc = jointPres.get(jr);                                // BUG-095: from this check's worker batch
            if (pc.present && pc.peakDb >= jr.zSlope) { jr.run++; jr.delay = pc.lagFrames; } else { jr.run = 0; continue; }
            if (jr.run < PRESENCE_CONSECUTIVE || b - jr.CW < jr.delay + F) continue;
            const lvc = jr.top + envelopeDbAt(env, Math.round(b - jr.CW / 2 - jr.delay));
            const dev = pc.levelDbfs - (jr.cohSingle + lvc - jr.confSingle), tol = 2 + coherentErrDb(jr.zSingle) + coherentErrDb(pc.peakDb);
            if (!jr.worst || Math.abs(dev) > Math.abs(jr.worst.deltaDb)) jr.worst = { deltaDb: dev, toleranceDb: tol, levelDbfs: lvc };
            if (Math.abs(dev) > tol) { jn = { jr, dev, tol, lvc }; break; }
          }
          if (jn) {
            cr.jointNonlinear = { out: jn.jr.out, deltaDb: jn.dev, toleranceDb: jn.tol };
            stopWith('joint-nonlinear', `output ${jn.jr.out + 1} is ${jn.dev > 0 ? '+' : ''}${jn.dev.toFixed(1)} dB off its own level-check level while all outputs play (tolerance ±${jn.tol.toFixed(1)} dB at ${jn.lvc.toFixed(1)} dBFS): a shared amplifier or limiter compressing when several play? (E-94)`, lv);
            break;
          }
        }
        // E-94 ⚑: mic headroom on the SUM of the joint step (the E-93 (1b) rule): stop rising; every channel's run level is
        // lowered by the same excess (keeps the balance), limitedBy 'mic-headroom' for the set
        if (jointHeadroom && isPresent && pres.in.present && a >= delay + F) {
          const by = { code: 'mic-headroom', rmsDbfs: st.rmsDbfs, limitDbfs: micRmsAbs() - MIC_HEADROOM_DB };
          early = { lv, st, pres, win: null, hold: null, by };
          try {
            early.hold = pb.holdAt(lv, { chainDelayS: delay / fs });
            const h = early.hold.atFrame - pb.startFrame, w0 = h + delay + F, w1 = Math.min(w0 + L, N - F);
            if (w1 - w0 >= Math.round(L / 2)) early.win = [w0, w1];
          } catch { early.hold = null; }
          if (!early.win) why = { code: 'early', lv };
          break;
        }
        // E-90: "only as high as needed" — the first check with correlation and in-band P_sig ≥ ambient + 30 dB confirms this
        // level (the window's centre, its P_c and margin) and stops the ramp (50 ms)
        if ((earlyCand || targetHit || cohEarly || hearingHit || (headroomHit && isPresent)) && isPresent && pres.in.present && a >= delay + F) {
          const by = hearingHit ? { code: 'hearing-limit', splDb: splNow, hearingMaxSplDb: hearingMax, source: 'cal' }
            : headroomHit ? { code: 'mic-headroom', rmsDbfs: st.rmsDbfs, limitDbfs: micRmsAbs() - MIC_HEADROOM_DB }
            : targetHit ? { code: 'target-spl', splDb: splNow, targetSplDb: targetCapped, marginDb: mCohNow, source: 'cal' }
            : { code: 'margin', marginDb: cohEarly ? mCohNow : db10(sig / amb.inBand), source: 'room' };
          early = { lv, st, pres, win: null, hold: null, by };
          try {
            early.hold = pb.holdAt(lv, { chainDelayS: delay / fs });       // instant decrease to the decision level
            const h = early.hold.atFrame - pb.startFrame, w0 = h + delay + F;
            // one period L at the held level; if the program's scheduled end comes first, the part before its fade-out
            const w1 = Math.min(w0 + L, N - F);
            if (w1 - w0 >= Math.round(L / 2)) early.win = [w0, w1];
          } catch { early.hold = null; }
          if (!early.win) why = { code: 'early', lv };                    // no room for a held window: the decision window stands
          break;
        }
        // coherent slope (E-70e (3), AE v1.78): over ΔG = 6 dB, a verdict only if both windows have Z ≥ 20 dB (settled, after
        // presence), tolerance ±(2 + e(Z₁) + e(Z₂)); a passed verdict is a confirm condition (v1.78 (c))
        if (isPresent) {
          if (pres.in.present) {
            if (pres.in.peakDb >= zSlope && settled(b)) {
              let ref = null;
              for (const h of hist) if (h.cIn !== undefined && h.a >= presFrom && settled(h.b) && h.z >= zSlope && Math.abs(h.lvC - (lvC - SLOPE_DELTA_G_DB)) <= 0.31 && (!ref || Math.abs(h.lvC - (lvC - SLOPE_DELTA_G_DB)) < Math.abs(ref.lvC - (lvC - SLOPE_DELTA_G_DB)))) ref = h;
              if (ref) {
                const d = pres.in.levelDbfs - ref.cIn, dG = lvC - ref.lvC, tol = 2 + coherentErrDb(ref.z) + coherentErrDb(pres.in.peakDb);
                cr.slopeCheck = 'coherent';
                if (d > dG + tol || d < dG - tol) {
                  // classify: a wrong speaker type explains a bad coherent slope in the expected band
                  const Di = !joint ? identityDb(pres) : null;
                  if (!joint && (kind === 'sub' ? subIdentityWrong(pres) : Di !== null && Di > IDENTITY_MAIN_MAX_DB)) { stopWith('unexpected-speaker', `the sound at this output doesn't match its speaker type (${kind}): ${identityText(kind, pres)}`, lv); break; }
                  stopWith('ladder-nonlinear', `+${dG.toFixed(1)} dB of gain gave ${d.toFixed(1)} dB of coherent level (expected ${(dG - tol).toFixed(1)}…${(dG + tol).toFixed(1)})`, lv); break;
                }
                cr.slopePassed = true;
              }
            } else if (cr.slopeCheck !== 'coherent') cr.slopeCheck = 'no-verdict';
          } else if (lowZRun >= PRESENCE_LOST_CONSECUTIVE) {
            // presence lost (Z < 9 dB in 3 checks): never continue rising unchecked — stop (the E-70e hold comes later)
            cr.slopeCheck = 'holding';
            stopWith('noisy-room', `the rise can't be checked while the room is this noisy (${lv.toFixed(1)} dBFS): pause the noise and repeat`, lv); break;
          }
        }
        if (!isPresent && !pres.in.present) lastAbsentLv = lv;           // the last check that heard nothing (emergence reference)
        lastCheckFrame = adapter.nowFrame(); lastCheckLv = lv;            // E-70e v1.114: a COMPLETED check (liveness)
        tPublish('ladder', { outs: chs.map((c) => c.out), joint, step: stepIndex, phase, levelDbfs: lv, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs,
                             inBandDbfs: db10(Math.max(sig, 1e-300)), ambientInBandDbfs: db10(amb.inBand), coherentDbfs: pres?.in.present ? pres.in.levelDbfs : null,
                             present: pres ? pres.in.present : null, delayMs: delay / fs * 1000, gainDb: cr.gainDb ?? null, chainGainCheck: cr.chainGainCheck ?? null, noisy });
        hist.push({ a, b, lv, lvC, sig, ...(pres?.in.present ? { cIn: pres.in.levelDbfs, z: pres.in.peakDb } : {}) });
      }
      if (why) { try { pb.stop(); } catch { /* stopped */ } cap.cancel(); }
      return worked;
    };
    let cap;
    // AD HD-2: on the sim the clock waits for the checks (≤ one capture chunk + 0.1 s past the next frame a check needs);
    // a real device has no pace() — there the checks keep up by themselves
    // (Infinity once the stream has ended — a capture gap/late/cancel must never freeze the clock with the program still on)
    let streamOver = false;
    // E-70e v1.114 'checks-stalled' (AD/AE consolidated, BUG-102): a ladder programme expects its checks for its WHOLE
    // duration (incl. the joint step). An independent timer, outside the analysis chain: no COMPLETED check within two
    // check intervals (≈ 1 s; the first one is due one window after the start) → hold at the last checked level at once,
    // then a latched STOP 'checks-stalled' (latched: re-arm needed; the session attestation is kept, AD EF-1/KS-1). No resume: the step is repeated.
    let lastCheckFrame = null, lastCheckLv = null;
    const STALL_FRAMES = Math.round(LADDER_STALL_INTERVALS * LADDER_CHECK_S * fs);
    const liveness = setInterval(() => {
      if (why || streamOver) return;                                 // also during the HOLD-1 hold (a dead stream there would never end)
      const nowF = adapter.nowFrame(), k = nowF - pb.startFrame;
      if (k < 0 || k >= N) return;
      const since = lastCheckFrame ?? (pb.startFrame + W);             // the first check is due one window after the start
      if (nowF - since <= STALL_FRAMES) return;
      why = { code: 'checks-stalled', stalledS: (nowF - since) / fs, message: `the level check's analysis stopped (no completed check for ${((nowF - since) / fs).toFixed(1)} s while the programme played): stopped to be safe, repeat the step`, lv: lastCheckLv };
      try { console.error('einmessen ladder: checks stalled, programme stopped'); } catch { /* no console */ }
      try { tEvent('ladder-checks-stalled', { outs: chs.map((c) => c.out), lastCheckedDbfs: lastCheckLv, idleS: (nowF - since) / fs }); } catch { /* telemetry off */ }
      if (lastCheckLv !== null) { try { pb.holdAt(lastCheckLv, { chainDelayS: delay / fs }); } catch { /* hold not possible: the stop follows */ } }
      // the LATCHED stop (the coherent trip path: disarms, re-arm needed); a plain stop if the adapter has none
      let latched = false;
      try { latched = !!adapter.tripCoherent?.('checks-stalled', why.message); } catch { /* falls back to the plain stop */ }
      if (!latched) { try { pb.stop(); } catch { /* stopped */ } }
      try { cap?.cancel(); } catch { /* ended */ }
    }, 100);
    // during the HOLD-1 hold: the clock waits for each next chunk (the liveness rule also runs there)
    const unpace = adapter.pace?.(() => (why || streamOver ? Infinity
      : pb.startFrame + (early ? lastFilled + CAPTURE_CHUNK_FRAMES : nextCheck) + CAPTURE_CHUNK_FRAMES + Math.round(0.1 * fs))) ?? (() => {});
    try { cap = streamCapture(adapter, pb.startFrame, N, check); }
    catch (e) { unpace(); clearInterval(liveness); pb.stop(); throw e; }
    // fail closed (live 2026-12-25): if the check stream fails (a capture gap, a throw in a check), the programme stops
    // AT ONCE — never keeps rising without its checks — and the real reason is reported (console + telemetry + the stop)
    cap.done.then(() => { streamOver = true; }, (e) => {
      streamOver = true;
      if (why || streamError || e?.code === 'aborted') return;          // our own stop / cancel / a failed check
      streamError = e;
      try { console.error('einmessen ladder: the check stream failed, programme stopped:', e); } catch { /* no console */ }
      try { tEvent('ladder-stream-failed', { code: e?.code ?? null, message: String(e?.message ?? e) }); } catch { /* telemetry off */ }
      try { pb.stop(); } catch { /* stopped */ }
    });
    const [x, how] = await Promise.all([cap.done.catch((e) => e), pb.done]).finally(() => { unpace(); clearInterval(liveness); });
    while (inflight) await inflight;                                      // BUG-095: the check in flight (and its backlog) first
    { const st = cap.stats?.(); if (st?.rerunFrames > 0) { try { tEvent('ladder-rerun-dropped', { outs: chs.map((c) => c.out), quanta: st.rerunFrames / 128 }); } catch { /* telemetry off */ } }   // BUG-115
      if (st?.restampedFrames > 0) { try { tEvent('ladder-chunk-restamped', { outs: chs.map((c) => c.out), quanta: st.restampedFrames / 128 }); } catch { /* telemetry off */ } } }   // BUG-115 (part 2)
    if (early && !why) why = { code: 'early', lv: early.lv };          // the program ended before the held window (never expected)
    const lvNow = why?.lv ?? null;
    // our own latched 'checks-stalled' stop also arrives as a watchdog trip: it is reported as what it is
    if (why?.code === 'checks-stalled') { cr.verdict = why.code; const f = fail(why.code, why.message, joint ? null : chs[0], lvNow); f.stalledS = why.stalledS; return { failed: f }; }   // worker-ui: a numeric field
    if (tripped) {
      if (tripCode(tripped) !== 'watchdog-tripped') { cr.verdict = tripCode(tripped); return { failed: tripFail(chs[0], lvNow) }; }   // BUG-129: a gate trip, a lost device… as what it is
      // E-70e (D-060, BUG live 2026-12-24): the watchdog stopped it. 'sudden-onset' ONLY if OUR coherent level jumped (the
      // E-70e threshold ΔG + 6 + e₁ + e₂ against the window one coherent window earlier); a broadband jump with the
      // coherent level flat is the room (a loud sound), reported as the watchdog stop it is
      // short windows: the trip comes ≈ 0.3 s after a jump, which a 2 s window would hide (0.25 s at the end vs 0.5 s before)
      let coh = null;
      const shortT = (end, len) => ({ kind: 'presence', a: Math.max(0, end - len), b: end, bands: { in: bandsFor.in }, ref: refAt });   // BUG-095: in the worker
      const nA = Math.round(0.25 * fs), nB = Math.round(0.5 * fs), gapB = Math.round(0.75 * fs);
      if (!joint && lastX && lastFilled - gapB - nB >= delay + F) {
        const [rNow, rBef] = await dsp(lastX, [shortT(lastFilled, nA), shortT(lastFilled - gapB, nB)]);
        const pNow = rNow.in, pBef = rBef.in;
        if (pNow.present && pBef.present) {
          const lvA = heardAt(lastFilled - nA / 2), lvB = heardAt(lastFilled - gapB - nB / 2);
          const jump = pNow.levelDbfs - pBef.levelDbfs - (lvA - lvB);
          coh = { jump, onset: jump > ONSET_MARGIN_DB + coherentErrDb(pNow.peakDb) + coherentErrDb(pBef.peakDb), lv: lvA };
        }
      }
      if (coh?.onset) { cr.verdict = 'sudden-onset'; return { failed: fail('sudden-onset', `the speaker came on abruptly (+${coh.jump.toFixed(1)} dB of coherent level at ${coh.lv.toFixed(1)} dBFS; the watchdog stopped it)`, chs[0], coh.lv) }; }
      cr.verdict = 'watchdog-tripped'; cr.cause = /mic-rms-expected/.test(tripped.message ?? '') ? 'room-transient' : null;
      const f = fail('watchdog-tripped', cr.cause === 'room-transient'
        ? `${tripped.message}: the microphone got much louder, but not from this speaker (its test signal didn't change) — a loud sound in the room? Repeat the level check in a quiet moment`
        : tripped.message, chs[0], lvNow);
      f.cause = cr.cause; f.reason = tripped.reason ?? null; return { failed: f };
    }
    chainDelayFrames = delay > 0 ? delay : chainDelayFrames;
    if (why?.code === 'early') return { early, presTop: early.heldPres ?? early.pres, holdStart, holdTop: early.held ?? early.st, startLevel: env ? top + env.startDb : top };
    if (why) { cr.verdict = why.code; return { failed: fail(why.code, why.message, joint ? null : chs[0], lvNow) }; }
    if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', chs[0], null) };
    if (streamError) return { failed: fail(streamError.code === 'capture-gap' || streamError.code === 'capture-late' ? streamError.code : 'ladder-checks-failed',
      `the level check's analysis failed, the programme was stopped: ${streamError.message ?? streamError}`, joint ? null : chs[0], null) };
    if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', `ladder step did not complete (${how}${x instanceof Error ? `: ${x.message}` : ''})`, chs[0], null) };
    const [hsEnd, holdTop, presTop] = await dsp(x, [{ kind: 'stats', a: holdA ? holdA[0] : holdB[0], b: holdA ? holdA[1] : holdB[1], band },
      { kind: 'stats', a: holdB[0], b: holdB[1], band }, presTask(holdB[1])]);   // BUG-095: in the worker
    if (holdA && !holdStart) holdStart = hsEnd;
    return { holdStart, holdTop, presTop, startLevel: env ? top + env.startDb : top };
  };

  /** E-70c: a broadband rise > gain rise + 6 dB within 1 s in the last 1.5 s before `filled` (watchdog-trip classification). */
  const onsetBefore = (x, filled, levelAt) => {
    const C = Math.round(LADDER_CHECK_S * fs);
    for (let b = filled; b - 3 * C >= 0 && b > filled - 3 * C; b -= Math.round(C / 4)) {
      const now = stats(x.subarray(b - C, b), fs, [20, 20000]), old = stats(x.subarray(b - 3 * C, b - 2 * C), fs, [20, 20000]);
      const rise = db10(now.ms) - db10(old.ms), gRise = levelAt(b - C / 2) - levelAt(b - 2.5 * C);
      if (rise > gRise + ONSET_MARGIN_DB) return { riseDb: rise, lv: levelAt(b - C / 2) };
    }
    return null;
  };

  try {
   try {
    for (const ch of channels) {
      const band = BANDS[ch.kind] ?? BANDS.main;
      const amb = await ambientOf(band, ch.out);
      if (!micCheck) {
        // E-93 (2) (AE v1.86–v1.90), before any sound: the hiss test with the unit's own selfNoiseHfDbfs (local mic profile,
        // R9) — d = selfNoise − the idle 10–16 kHz level; d ≥ 6 → 'mic-reads-low', tighten (a)/(b) by min(d, 15), relative
        // mode. Without the unit's value (tonight): tighten 15 unconditionally + relative mode; the dB(A) texts stay.
        // the unit's value: the local mic profile (micCal.selfNoiseHfDbfs), or what the adapter knows of its mic (sim only)
        const hiss = Number.isFinite(micCal?.selfNoiseHfDbfs) ? micCal.selfNoiseHfDbfs : Number.isFinite(info.micSelfNoiseHfDbfs) ? info.micSelfNoiseHfDbfs : null;
        const hf = (await dsp(amb.x, [{ kind: 'stats', a: 0, b: amb.x.length, band: MIC_HISS_BAND_HZ }]))[0].inBand;   // BUG-095
        const d = hiss !== null ? hiss - db10(hf) : null;
        const roomDbA = Number.isFinite(spl.offsetDb) ? (() => { const w = new WeightingFilter('A', fs), y = w.process(amb.x); let e = 0; for (let k = 0; k < y.length; k++) e += y[k] * y[k]; return db10(e / y.length) + spl.offsetDb; })() : null;
        const readsLow = d !== null ? d >= MIC_LOW_D_DB : true;
        const tighten = d !== null ? (readsLow ? Math.min(d, MIC_TIGHTEN_MAX_DB) : 0) : MIC_TIGHTEN_MAX_DB;
        adapter.governor.tightenMic?.(tighten);
        // E-93 v1.111 (AD §111 BS-1): with a valid cal for the current gain, (b) is also bounded in SPL — dBFS(the venue's
        // hard stop − 4 dB) (room: 95 − 4 = 91 dB SPL); only tightens, never above −25. Otherwise the MP-2 tightening alone.
        const calForGain = Number.isFinite(spl.offsetDb) && (spl.status === 'verified' || spl.status === 'provisional') && !spl.warnings.includes('mic-gain-mismatch');
        if (calForGain) adapter.governor.limitMicRms?.(VENUE_ROOM_HARD_STOP_SPL_DB - BS1_MARGIN_DB - spl.offsetDb);
        const sev = d !== null ? (readsLow ? 'warning' : null) : roomDbA === null ? null : roomDbA < MIC_ROOM_DBA_WARN ? 'warning' : roomDbA < MIC_ROOM_DBA_INFO ? 'info' : null;
        if (sev === 'warning') warn('mic-reads-low', ch.out); else if (sev === 'info') addInfo('mic-reads-low', ch.out);
        calOk = Number.isFinite(spl.offsetDb) && (spl.status === 'verified' || spl.status === 'provisional') && d !== null && !readsLow;
        micCheck = { roomDbfs: amb.rmsDbfs, roomDbA, lowByDb: d !== null && readsLow ? d : null, hfDbfs: db10(hf), selfNoiseHfDbfs: hiss,
                     severity: sev, tightenDb: adapter.governor.micTighteningDb ?? tighten, rmsAbsDbfs: micRmsAbs(), mode: calOk ? 'spl' : 'relative',
                     source: hiss !== null ? 'hiss' : 'room-fallback', plausible: !readsLow };
        try { onWaiting({ state: 'mic-check', ...micCheck }); } catch { /* display only */ }
      }
      if (amb.rmsDbfs < LADDER_AMBIENT_FLOOR_DBFS)                     // WD-2: digital loopback or dead input
        return fail('ladder-no-acoustic-input', `input isn't acoustic (ambient ${amb.rmsDbfs.toFixed(1)} dBFS < ${LADDER_AMBIENT_FLOOR_DBFS}): digital loopback or dead input?`, ch, null);
      const r = { kind: ch.kind, trimDb: ch.trimDb ?? 0, stimulusHpHz: ch.stimulusHpHz ?? null, ambientMs: amb.ms, ambientP95Ms: amb.p95Ms, ambientInBand: amb.inBand,
                  steps: [], refLevelDbfs: null, pBroadband: null, confirmedDbfs: null };
      result.channels[ch.out] = r;
      let prev = null;
      // one constant step (verify plausibility, F-114): pink at `level` with HP `hp`, captured after the governor's preamble
      const playStep = async (level, hp, record) => {
        if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', ch, level) };
        const prog = pinkProgram({ out: ch.out, levelDbfsRms: level, durationS: LADDER_STEP_S, stimulusHpHz: hp, sampleRate: fs,
                                   ...(verify ? { verifyInputId: ch.inputId } : {}) });
        stepIndex++;
        const stepHandle = issue('step', { kind: 'step', ladderId, token, out: ch.out, outs: [ch.out], levelDbfs: level, hpHz: hp, index: stepIndex, verify, probe: !record,
                                           expected: prev === null ? null : prev + 5, used: false, dead: false, confirm: result });
        issued.push(stepHandle);
        const pb = adapter.play(prog, { startFrame: adapter.nowFrame() + Math.round(LADDER_CAPTURE_LEAD_S * fs), ladder: stepHandle });   // BUG-124
        const capP = captureWindow(adapter, client, pb.startFrame + (pb.preambleFrames ?? 0), Math.round(LADDER_STEP_S * fs), `step ${level} dBFS`);
        const [x, how] = await Promise.all([capP.catch((e) => e), pb.done]);
        if (tripped) return { failed: tripFail(ch, level) };              // BUG-129: its own code
        if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', 'ladder step did not complete', ch, level) };
        const st = (await dsp(x, [{ kind: 'stats', a: Math.round(0.5 * fs), b: x.length, band }]))[0];   // BUG-095
        onStep({ out: ch.out, levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, probe: !record || undefined, plausibility: true });
        if (st.peakDbfs >= -10) return { failed: fail('ladder-peak', `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ −10 at ${level} dBFS`, ch, level) };
        if (st.rmsDbfs > micRmsAbs()) return { failed: fail('ladder-loud', `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > ${micRmsAbs().toFixed(1)} at ${level} dBFS`, ch, level) };
        prev = st.rmsDbfs;
        return { x, st, prog };
      };
      if (verify) {
        // F-114 v1.25/v1.27: plausibility BEFORE anything louder. Tweeter inputs: the probe (HP at the confirmed limit), then
        // the full-band ramp from −50. 'inconclusive' (too few bands above the room noise) never passes; only with the
        // user's explicit consent (supervised) the check is repeated at −45 and −40 (ramped up by the governor), still with the probe.
        const route = adapter.governor.verifyRouting(ch.inputId);
        const probeHp = route && route.feedsHigh && !route.onlyHf ? route.probeHpHz : null;
        const hp = probeHp ?? (ch.stimulusHpHz ?? null);
        const ambX = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(LADDER_CAPTURE_LEAD_S * fs), Math.round(PLAUSIBILITY.ambientS * fs), 'verify ambient');
        const ambEst = new NoiseEstimator({ fs, bands: 3, micCal }); ambEst.push(ambX);
        const ambient = ambEst.result().spectrum;
        const levels = plausibility.retryInconclusive === true ? steps.filter((l) => l <= PLAUSIBILITY.maxRetryLevelDbfs) : [steps[0]];
        let passedAt = null;
        for (const level of levels) {
          const res = await playStep(level, hp, probeHp === null);
          if (res.failed) return res.failed;
          const pc = checkPlausibility({ x: res.x.subarray(Math.round(0.5 * fs)), fs, program: res.prog, ref: plausibility.reference.perInput[ch.inputId], micCal,
                                         probeHpHz: probeHp, ambient, rules });
          r.plausibility = { status: pc.status, offsetDb: pc.offsetDb, rows: pc.rows, inconclusive: pc.inconclusive, evaluated: pc.evaluated, probeHpHz: probeHp, levelDbfs: level };
          if (pc.status === 'implausible') { const f = fail('verify-implausible', `input ${ch.inputId}: ${pc.rows.length} band(s) > ${rules.maxDevDb} dB off the prediction (${pc.rows.map((q) => `${Math.round(q.fHz)} Hz ${q.devDb.toFixed(1)} dB`).join(', ')})`, ch, level); f.rows = pc.rows; return f; }
          if (pc.status === 'ok') { passedAt = level; break; }
          await sleepVirtual(adapter, gapFrames());
        }
        if (passedAt === null) { const f = fail('verify-inconclusive', `input ${ch.inputId}: too quiet against the room noise to check the filters (${r.plausibility.evaluated} band(s) evaluable): raise nothing, check the routing`, ch, levels[levels.length - 1]); f.plausibility = r.plausibility; return f; }
        await sleepVirtual(adapter, gapFrames());
      }
      const rec = (level, st) => { const step = { levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, inBandDbfs: db10(Math.max(st.inBand - amb.inBand, 1e-300)) }; r.steps.push(step); onStep({ out: ch.out, ...step }); };
      e70[ch.out] = { verdict: null, marginDb: null, cInDb: null, cOutDb: null, slopeCheck: amb.noisy ? 'correlation' : 'energy', confirmed: false };
      const topC = topFor(ch);
      { const l = limitOf(ch); if (l && !l.refused && l.limitDbfs < Math.min(levelDbfsRms + (ch.trimDb ?? 0), policy.capDbfsRms) - 1e-9) e70[ch.out].limitedBy = { code: 'driver-limit-estimate', limitDbfs: l.limitDbfs, driverId: l.driverId }; }   // QE 5: never silent
      const res = await rampStep({ chs: [ch], band, amb, verifyCh: verify ? ch : null, onHoldStart: rec, chanRes: e70[ch.out], top: topC });   // the start hold: reported when it ends
      if (res.failed) return res.failed;
      const confLevel = res.early ? res.early.lv : topC;                // E-90: the confirmed level = the window centre (early) or the top
      rec(confLevel, res.holdTop);
      // E-70c verdict at the top hold: correlation decides "present", the energy margin its size
      // E-70e (D-060): in a noisy room the in-band ENERGY margin is meaningless (room > signal): the margin is the coherent
      // m = C_in − A_in there (conservative by the late-reverb share); a quiet room keeps the energy margin (E-70c)
      const cohM = amb.noisy && res.presTop?.in.present ? res.presTop.in.levelDbfs - db10(amb.inBand) : null;
      const cr = e70[ch.out], marginDb = cohM ?? db10(Math.max(res.holdTop.inBand - amb.inBand, 1e-300) / amb.inBand);
      cr.marginDb = marginDb;
      if (res.presTop.in.present) { cr.cInDb = res.presTop.in.levelDbfs; if (res.presTop.low && res.presTop.high) cr.cOutDb = ch.kind === 'sub' ? (res.presTop.high.present ? res.presTop.high.levelDbfs : null) : (res.presTop.low.present ? res.presTop.low.levelDbfs : null); }
      if (!res.presTop.in.present) return fail('ladder-no-signal', `nothing from this speaker reaches the mic at ${topC} dBFS (no correlation with the test signal): check routing, the amplifier and the speaker connection`, ch, topC);
      // E-97: a black-box channel is confirmed only if the HF-only check passed. An early stop (m ≥ +30 at the first present
      // checks) can come before two consecutive M/H windows: then the confirm window (the HOLD-1 held window, or the top
      // hold) is the second look — both present there decides it like any check
      if (cr.hfCheck === 'pending' && res.presTop?.hfM && res.presTop?.hfH && res.presTop.hfM.present && res.presTop.hfH.present) {
        const D = res.presTop.hfM.levelDbfs - res.presTop.hfH.levelDbfs;
        cr.hfDb = D;
        if (D < HF_ONLY_D_DB) { cr.hfCheck = 'hf-only'; return fail('hf-only-output', `output ${ch.out + 1} sounds like a tweeter or a high-frequency driver alone (almost nothing below 500 Hz). Test noise contains deep bass, which can destroy such a driver. Describe it as a tweeter with its protection high-pass, or check the wiring.`, ch, topC); }
        cr.hfCheck = 'passed';
      }
      if (cr.hfCheck && cr.hfCheck !== 'passed') return fail('hf-only-unverified', `couldn't confirm that output ${ch.out + 1} plays low frequencies; describe the speaker (its type and protection) to continue`, ch, topC);
      // AE v1.78: confirm iff present, identity passed, ≥ 1 coherent slope verdict passed and Z ≥ 25 at the confirm level;
      // the margin m (coherent) only grades the result ('low-margin' info/warning), it is no gate
      const zConf = res.presTop.in.peakDb, mCoh = res.presTop.in.levelDbfs - db10(amb.inBand);
      cr.zDb = zConf;
      // (c) is waived at m ≥ +30 (an early stop at the first checks leaves no 6 dB of rise to judge; the margin itself is the
      // proof, as before v1.78) — PROPOSAL pending the AE's confirmation
      const zNeed = cr.zThresholds?.confirm ?? CONFIRM_MIN_Z_DB;
      const gate0 = !cr.identityPassed ? 'type' : !cr.slopePassed && mCoh < LOW_MARGIN_FULL_DB ? 'rise' : zConf < zNeed ? 'detect' : null;
      if (gate0) {
        const why0 = gate0 === 'type' ? 'its speaker type could not be checked' : gate0 === 'rise' ? 'the level rise could not be checked even once'
          : `the test signal is too weak at the mic (Z ${zConf.toFixed(1)} dB < ${zNeed.toFixed(1)})`;
        referenceInvalidated.push({ out: ch.out, by: 'chain-too-quiet', at: new Date().toISOString() });   // EC-3
        cr.confirmGate = why0; cr.confirmGateCode = gate0;              // worker-ui: a stable code ('type' | 'rise' | 'detect')
        // AE (v1.78): the message says the real reason — the confirm gate (Z, slope, identity), never "x dB above the room"
        return fail('chain-too-quiet', `at ${confLevel.toFixed(1)} dBFS this speaker could not be confirmed: ${why0}. Raise the test level (up to ${policy.capDbfsRms} dBFS) or the amplifier gain, and repeat the level check`, ch, confLevel);
      }
      if (mCoh < LOW_MARGIN_FULL_DB) {
        const bPlan = Math.max(1, plannedBlocks), need = Math.ceil(bPlan * Math.pow(10, (LOW_MARGIN_FULL_DB - mCoh) / 10) - 1e-9), blocks = Math.min(need, MAX_BLOCKS);
        cr.lowMargin = { severity: mCoh < LOW_MARGIN_WARN_DB ? 'warning' : 'info', marginDb: mCoh, blocks, blocksCapped: need > MAX_BLOCKS };
        if (mCoh < LOW_MARGIN_WARN_DB) warn('low-margin', ch.out); else addInfo('low-margin', ch.out);
      }
      cr.verdict = 'ok'; cr.confirmed = true;
      r.refLevelDbfs = confLevel; r.pBroadband = Math.max(res.holdTop.ms - amb.ms, 0);
      r.confirmedDbfs = confLevel; r.marginDb = marginDb;                // RA-2/E-90: confirmed by a completed ramp (+ its window)
      // E-94 v1.94/v1.95: the coherent level at the confirm level and its Z (presence band, the ladder's window) — the
      // reference of the measurement's position check / PS-1 and the post-hoc 'chain-changed-since-ladder' check
      r.coherentDbfs = res.presTop.in.levelDbfs; r.coherentZDb = zConf; r.zThresholds = cr.zThresholds ? { ...cr.zThresholds } : null;
      cr.confirmedDbfs = confLevel; cr.early = !!res.early;
      if (res.early?.by) cr.limitedBy = res.early.by;                     // D-063: why the ladder stopped below its top
      tEvent('ladder-channel', { out: ch.out, ...cr });
      await sleepVirtual(adapter, gapFrames());
    }
    // E-70a RA-1: the joint step confirms the channel SET (design ladders; verify runs are sim-only and play one input at a time)
    if (channels.length > 1 && !verify) {
      const band = [20, 20000];
      const amb = await ambientOf(band);
      const levels = Object.fromEntries(channels.map((c) => [c.out, result.channels[c.out].confirmedDbfs]));   // CC20-4: each to its own
      const jointTop = Math.max(...Object.values(levels));
      const res = await rampStep({ chs: channels, band, amb, top: jointTop, levels });
      if (res.failed) return res.failed;
      const pSet = Math.max(res.holdTop.ms - amb.ms, 0);
      if (!res.presTop.in.present) return fail('ladder-no-signal', 'no signal from the channel set at the top level (no correlation): check routing (E-70a/c)', null, top);
      // E-94: a mic-headroom stop of the joint step lowers every channel of the set by the same excess (top − held level)
      const setLevels = res.early ? Object.fromEntries(Object.entries(levels).map(([o, l]) => [o, l - Math.max(0, jointTop - res.early.lv)])) : levels;
      result.sets.push({ outs: channels.map((c) => c.out), levels: setLevels, pBroadband: pSet, rmsDbfs: res.holdTop.rmsDbfs,
                         ...(res.early?.by ? { limitedBy: res.early.by } : {}) });
      await sleepVirtual(adapter, gapFrames());
    } else if (channels.length === 1) result.sets.push({ outs: [channels[0].out], levels: { [channels[0].out]: result.channels[channels[0].out].confirmedDbfs }, pBroadband: result.channels[channels[0].out].pBroadband });
    if (adapter.sessionToken !== token) return fail('ladder-stale', 'the audio session changed during the ladder', null, null);
    const handle = issue('run', { kind: 'run', token, deviceKey: adapter.deviceKey(), sampleRate: fs, policy, verify,
                                 outs: new Set(channels.map((c) => c.out)), channels: result.channels, sets: result.sets, createdAtMs: now(), createdAtWallMs: Date.now(),
                                 referenceInvalidated: structuredClone(referenceInvalidated),
                                 positionId: typeof meta?.positionId === 'string' && meta.positionId ? meta.positionId : null });   // expiry: monotonic; display: wall clock; AD §96: where the ladder ran
    for (const h of issued) data.get(h).dead = true;                  // step handles end with the ladder
    tEvent('ladder-done', { outs: channels.map((c) => c.out), warnings });
    return { ok: true, code: null, handle, summary: ladderSummary(handle), warnings: [...warnings], warningOuts: structuredClone(warningOuts), info: [...infos], infoOuts: structuredClone(infoOuts), micCheck, channels: structuredClone(e70), referenceInvalidated: structuredClone(referenceInvalidated) };
   } catch (e) {
    // QE: a capture that fails anywhere (ambient, hold, plausibility) is RETURNED like every ladder failure, never thrown
    if (e?.code === 'capture-late' || e?.code === 'capture-gap' || e?.code === 'ladder-checks-failed') return fail(e.code, e.message, null, null);   // AD: a bounded DSP batch too
    throw e;
   }
  } finally { off(); }
}

/**
 * Display/planning (worker-ui): the preamble a program will get on this adapter now — exactly the governor's rule
 * (strictRamp/atRig, RA-7 sum floor, the handle's confirmations). Give { plan } (measurement / verify plan) or
 * { levels: { [out]: dBFS } } (live TF, level check); preHoldS only for ladder programs. → { preambleS, startDb, rampMode }.
 */
export function plannedPreamble({ adapter, ladder = null, plan, levels, preHoldS = 0 }) {
  const fs = adapter.openInfo?.sampleRate ?? plan?.sampleRate ?? 48000;
  const lv = levels ?? Object.fromEntries(plan.channels.map((c) => [c.out, plan.levelDbfsRms + (c.trimDb ?? 0)]));
  const startDb = adapter.governor.rampStartDb(lv, { confirmed: ladderConfirmation(ladder, adapter) });
  const preambleS = startDb >= -1e-9 ? 0 : (Math.round(0.05 * fs) + Math.round(preHoldS * fs) + rampFrames(-startDb, fs)) / fs;
  return Object.freeze({ preambleS, startDb, rampMode: adapter.governor.rampMode });
}

/**
 * E-70a RA-1/RA-2 (called by the ADAPTERS only, to pass to governor.check as ctx.confirmed): the confirmed levels of an
 * engine-issued handle — { singles: { [out]: dBFS }, sets: [{ outs, levels }] } — or null (no/invalid/stale handle).
 * Step handles carry the confirmations of their (still running) ladder. Never a caller-supplied number.
 */
export function ladderConfirmation(handle, adapter) {
  if (!brand.has(handle)) return null;
  const d = data.get(handle);
  try {
    if (d.kind === 'run') checkRun(d, adapter);
    else if (d.dead || d.token !== adapter.sessionToken) return null;
  } catch { return null; }
  const src = d.kind === 'run' ? d : d.confirm;
  const singles = {};
  for (const [out, c] of Object.entries(src?.channels ?? {})) if (typeof c.confirmedDbfs === 'number') singles[out] = c.confirmedDbfs;
  const sets = (src?.sets ?? []).map((st) => Object.freeze({ outs: Object.freeze([...st.outs]), levels: Object.freeze({ ...st.levels }) }));
  return Object.freeze({ singles: Object.freeze(singles), sets: Object.freeze(sets) });
}

/** Expected broadband mic level of channel c at level L from its ladder data (AE formula, ambient-subtracted P_c). */
const channelPower = (c, level) => c.pBroadband * Math.pow(10, (level - c.refLevelDbfs) / 10);

/**
 * E-94 (v1.94/v1.95): the per-channel coherent reference a measurement is judged against (position check, PS-1, post-hoc
 * 'chain-changed-since-ladder'). Engine-internal (measure.js); validates the handle like play() does.
 * → { [out]: { kind, bandHz, windowS, coherentDbfs, coherentZDb, confirmedDbfs, zSlope, zConfirm } } (channels without a
 * coherent reference are left out: no judgement, absolute limits only).
 */
export function measurementReference(handle, adapter) {
  if (!brand.has(handle)) throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle');
  const d = data.get(handle);
  if (d.kind !== 'run') throw new SafetyError('ladder-stale', 'a measurement needs the ladder run handle');
  checkRun(d, adapter);
  const out = {};
  Object.defineProperty(out, 'ladderPositionId', { value: d.positionId ?? null, enumerable: false });   // AD §96
  for (const [o, c] of Object.entries(d.channels)) {
    if (!Number.isFinite(c.coherentDbfs) || !Number.isFinite(c.confirmedDbfs)) continue;
    const sub = (c.kind ?? 'main') === 'sub';
    out[o] = Object.freeze({ kind: c.kind ?? 'main', bandHz: sub ? BANDS.sub : BANDS.main, windowS: sub ? SUB_PRESENCE_WINDOW_S : PRESENCE_WINDOW_S,
      coherentDbfs: c.coherentDbfs, coherentZDb: c.coherentZDb, confirmedDbfs: c.confirmedDbfs,
      zSlope: c.zThresholds?.slope ?? (sub ? SUB_Z_THRESHOLD_DB : SLOPE_MIN_Z_DB), zConfirm: c.zThresholds?.confirm ?? (sub ? SUB_Z_THRESHOLD_DB : CONFIRM_MIN_Z_DB) });
  }
  return Object.freeze(out);
}

function checkRun(d, adapter) {
  if (d.dead) throw new SafetyError('ladder-stale', 'ladder handle is no longer valid');
  if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder ran in another audio session (reopen, device change or watchdog trip): run it again');
  if (d.deviceKey !== adapter.deviceKey() || d.sampleRate !== adapter.openInfo?.sampleRate) throw new SafetyError('ladder-stale', 'ladder ran on another device or rate');
  if (d.policy !== adapter.governor.policy) throw new SafetyError('ladder-stale', 'the safety policy changed since the ladder');
  // owner 2026-12-25: no time limit — a ladder stays valid until one of the change triggers above (or a trim/HP/kind change)
}

/**
 * E-90 v1.52 (AE): nothing above what the ladder confirmed for a channel — only the ladder enters unchecked level territory.
 * SafetyError 'level-above-confirmed' with details { out, levelDbfs, confirmedDbfs, marginDb } (worker-ui reads them).
 */
function assertConfirmed(c, out, level) {
  if (typeof c.confirmedDbfs === 'number' && level > c.confirmedDbfs + 1e-9)
    throw new SafetyError('level-above-confirmed', `${level.toFixed(1)} dBFS on output ${out + 1} is above what the level ladder confirmed (${c.confirmedDbfs.toFixed(1)} dBFS). The confirmed level already gives ${(c.marginDb ?? NaN).toFixed(1)} dB above the room noise; lower the level to it. If a region of the result is still noisy (often the deep bass), use more blocks instead of more level.`,
      { out, levelDbfs: level, confirmedDbfs: c.confirmedDbfs, marginDb: c.marginDb ?? null });
}

function planParts(d, plan) {
  let amb = 0, sum = 0;
  for (const ch of plan.channels) {
    const c = d.channels[ch.out];
    if (!d.outs.has(ch.out) || !c) throw new SafetyError('ladder-stale', `output ${ch.out + 1} was not part of the ladder`);
    assertConfirmed(c, ch.out, plan.levelDbfsRms + (ch.trimDb ?? 0));
    // E-90 (worker-ui/AE): a different trim is fine — the played level (plan + trim) must stay ≤ the confirmed level
    if ((c.stimulusHpHz ?? null) !== (ch.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `stimulus HP of output ${ch.out + 1} changed since the ladder`);
    if (c.kind !== ch.kind) throw new SafetyError('ladder-stale', `kind of output ${ch.out + 1} changed since the ladder`);
    // BUG-075 (AE v1.78 follow-up): a MEASUREMENT's (c) expectation uses the room's p95 (not its median) as the floor, so a
    // normal room swing can't trip the measurement
    amb = Math.max(amb, c.ambientP95Ms ?? c.ambientMs);
    sum += channelPower(c, plan.levelDbfsRms + (ch.trimDb ?? 0));
  }
  // E-94 ⚑: a joint step limited by the mic headroom lowered its SET levels below the single confirmations; a measurement of
  // several of those outputs together must stay ≤ the set's levels (each output to its own)
  if (plan.channels.length > 1) for (const st of d.sets ?? []) {
    if (!st.limitedBy || !plan.channels.every((ch) => st.outs.includes(ch.out))) continue;
    for (const ch of plan.channels) {
      const lvl = plan.levelDbfsRms + (ch.trimDb ?? 0), cap = st.levels[ch.out];
      if (Number.isFinite(cap) && lvl > cap + 1e-9)
        throw new SafetyError('level-above-confirmed', `${lvl.toFixed(1)} dBFS on output ${ch.out + 1} is above what the level ladder confirmed for these outputs playing together (${cap.toFixed(1)} dBFS, limited by the mic's headroom); lower the level to it.`,
          { out: ch.out, levelDbfs: lvl, confirmedDbfs: cap, limitedBy: st.limitedBy.code });
    }
  }
  // the existing additive form P_c + room p95 (≥ max(P_c, room p95), ≤ 3 dB above it; the env-mode ramp keeps working)
  return { ambMs: amb, sigMs: sum };
}
const planExpectation = (d, plan) => { const p = planParts(d, plan); return db10(p.ambMs + p.sigMs); };

/**
 * Non-throwing check for the UI (disabled reasons, ok/stale chips) — exactly the rules play() applies to a measurement
 * plan. Returns { ok: true } | { ok: false, code: 'ladder-required'|'ladder-untrusted'|'ladder-stale', what }.
 * Display only: enforcement stays in play().
 */
export function ladderCheck(handle, plan, adapter) {
  try {
    if (!handle) throw new SafetyError('ladder-required', 'no level ladder in this audio session');
    if (!brand.has(handle)) throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a measurement');
    checkRun(d, adapter);
    planExpectation(d, plan);
    return { ok: true };
  } catch (e) {
    if (!(e instanceof SafetyError)) throw e;
    return { ok: false, code: e.code, what: e.message };
  }
}

/**
 * The watchdog expectation for a GOVERNOR-CHECKED program (called by the adapters inside play(); never by callers).
 * Returns expected mic RMS in dBFS at the program's full level, or null (rules a/b/d only). Throws SafetyError:
 *   'ladder-required'  multinoise without a handle; pink > −50 dBFS or > 2 s without a handle (AE v1.18); a pink set
 *   'ladder-untrusted' not an engine-issued handle (copy, JSON, proxy, forged object)
 *   'ladder-stale'     another session/device/rate/policy, expired, dead step handle, or an output/trim/HP/kind mismatch
 */
export function resolveLadderExpectation(handle, checked, adapter) { return resolveLadderWatch(handle, checked, adapter).expected; }

/**
 * E-70 watchdog expectation that follows the ramp: { expected, ambMs?, sigMs?, hold? } — with { ambMs, sigMs } (ladder
 * data) the adapters derive expected(t) = 10·log10(ambMs + sigMs·10^(envelope dB(t)/10)); with hold: true (a ladder ramp
 * step, no ladder yet) the watchdog measures the mic over the hold at the start level and follows the gain from there
 * (AE: hold RMS + gain rise (+ the 10 dB margin of rule c); during the hold rules a/b/d only). Same validation as above.
 */
export function resolveLadderWatch(handle, checked, adapter) {
  if (handle !== undefined && handle !== null && !brand.has(handle))
    throw new SafetyError('ladder-untrusted', 'not an engine-issued ladder handle (copied, serialised or forged)');
  const pv = checked.provenance;
  const parts = (p) => ({ expected: db10(p.ambMs + p.sigMs), ambMs: p.ambMs, sigMs: p.sigMs });
  if (checked.signalType === 'multinoise') {
    if (!handle) throw new SafetyError('ladder-required', 'a measurement needs the level ladder of this audio session (E-14b c)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a measurement');
    // §13.5: a verify run needs a verify ladder (its plausibility passed for every channel); a design run a design ladder
    if ((pv.plan.kind === 'verify') !== !!d.verify) throw new SafetyError('ladder-stale', pv.plan.kind === 'verify' ? 'a verify run needs the verify ladder (plausibility)' : 'a verify ladder cannot start a design measurement');
    checkRun(d, adapter);
    return parts(planParts(d, pv.plan));
  }
  // US-008 preview (AE F-105): a run handle covering EVERY playing output with the same kind/trim/HP is required.
  // Expectation per AE Q2: 10·log10(ambient + Σ_out P_c·10^((rendered RMS_out − L_ref,c)/10)), from the actual rendered RMS
  // (incl. a shared driver's L+R sum). Through a low-pass the acoustic conversion differs from the ladder pink, so (c) can
  // read up to ~5 dB low; the +10 dB margin covers it. The 30 min age is checked at play start (not during the preview).
  if (pv.kind === 'preview-render') {
    if (!handle) throw new SafetyError('preview-needs-ladder', 'a preview needs the level ladder of this audio session for every output (F-105)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start a preview');
    checkRun(d, adapter);
    const rp = pv.render.provenance;
    let amb = 0, sum = 0;
    for (const [outS, po] of Object.entries(rp.perOut)) {
      const out = Number(outS), c = d.channels[out];
      if (!d.outs.has(out) || !c || c.refLevelDbfs === null) throw new SafetyError('preview-needs-ladder', `output ${out + 1} was not part of the ladder`);
      if ((c.stimulusHpHz ?? null) !== (po.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `stimulus HP of output ${out + 1} differs from the ladder`);
      if (c.kind !== po.kind) throw new SafetyError('ladder-stale', `kind of output ${out + 1} differs from the ladder`);
      assertConfirmed(c, out, pv.render.rms[out]);
      amb = Math.max(amb, c.ambientMs);
      sum += channelPower(c, pv.render.rms[out]);
    }
    return parts({ ambMs: amb, sigMs: sum });
  }
  // E-70a joint ladder step: only with the ladder's own step handle
  if (pv.kind === 'pink-set') {
    const d = handle ? data.get(handle) : null;
    if (!d || d.kind !== 'step' || !d.joint) throw new SafetyError('ladder-required', 'a pink set is the ladder\'s joint step (E-70a): only with its step handle');
    if (d.dead || d.used) throw new SafetyError('ladder-stale', 'ladder step handle already used or expired');
    if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder step from another audio session');
    const outs = pv.channels.map((c) => c.out);
    const lvOk = pv.channels.every((c) => (c.levelDbfsRms ?? pv.levelDbfsRms) === (d.levels?.[c.out] ?? d.levelDbfs));
    if (outs.length !== d.outs.length || outs.some((o, i) => o !== d.outs[i]) || pv.levelDbfsRms !== d.levelDbfs || !lvOk || pv.durationS !== LADDER_HOLD_S || (pv.preHoldS ?? 0) !== d.preHoldS)
      throw new SafetyError('ladder-stale', 'ladder step handle does not match this joint step (outputs, level, duration or hold)');
    for (const c of pv.channels) {
      const rc = d.confirm?.channels?.[c.out];
      if (!rc || (rc.stimulusHpHz ?? null) !== (c.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `joint step: output ${c.out + 1} has no completed ramp with this HP`);
    }
    d.used = true;
    return { expected: null, hold: true };
  }
  // US-007 live TF (AE Q5, QE #3): continuous output → a RUN handle of this session, checked again on every Extend
  // (30 min age, token), same expectation rule as a level check on that output (WD-4: the continuation carries it)
  if (pv.kind === 'live-tf') {
    if (!handle) throw new SafetyError('ladder-required', 'the live TF needs the level ladder of this audio session (E-14b c)');
    const d = data.get(handle);
    if (d.kind !== 'run') throw new SafetyError('ladder-untrusted', 'a step handle cannot start the live TF');
  }
  // pink (ladder step, identify, level check)
  const out = pv.out, level = pv.levelDbfsRms, hp = pv.stimulusHpHz ?? null;
  if (!handle) {
    if (level > PRE_LADDER_MAX_DBFS + 1e-9 || pv.durationS > PRE_LADDER_MAX_S || (pv.preHoldS ?? 0) > 0)
      throw new SafetyError('ladder-required', `before the ladder: ≤ ${PRE_LADDER_MAX_DBFS} dBFS and ≤ ${PRE_LADDER_MAX_S} s per burst (E-14b v1.18); the level check needs the ladder`);
    return { expected: null };
  }
  const d = data.get(handle);
  if (d.kind === 'step') {
    if (d.dead || d.used) throw new SafetyError('ladder-stale', 'ladder step handle already used or expired');
    if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder step from another audio session');
    if (d.joint || d.out !== out || d.levelDbfs !== level || d.hpHz !== hp || pv.durationS !== (d.ramp ? LADDER_HOLD_S : LADDER_STEP_S) || (pv.preHoldS ?? 0) !== (d.ramp ? d.preHoldS : 0))
      throw new SafetyError('ladder-stale', 'ladder step handle does not match this step (output, level, HP, duration or hold)');
    d.used = true;
    return d.ramp ? { expected: null, hold: true } : { expected: d.expected };
  }
  checkRun(d, adapter);
  const c = d.channels[out];
  if (!c || c.refLevelDbfs === null) throw new SafetyError('ladder-stale', `output ${out + 1} was not part of the ladder`);
  if ((c.stimulusHpHz ?? null) !== hp) throw new SafetyError('ladder-stale', `stimulus HP of output ${out + 1} differs from the ladder`);
  assertConfirmed(c, out, level);
  return parts({ ambMs: c.ambientMs, sigMs: channelPower(c, level) });
}

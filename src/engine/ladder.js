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

import { pinkProgram, pinkSetProgram, SafetyError, envelopeDbAt, RAMP_FLOOR_DBFS, strictPreambleS, rampFrames } from './io/adapter.js';
import { CaptureAssembler } from './io/capture-assembler.js';
import { CAPTURE_LEAD_S, CAPTURE_CHUNK_FRAMES } from './io/gate-constants.js';
import { bandPresence, identityDb, PRESENCE_WINDOW_S, IDENTITY_LOW_HZ, IDENTITY_HIGH_HZ } from './presence.js';
import { rfft } from './dsp/fft.js';
import { isVerifyReference, plausibilityRules, checkPlausibility, PLAUSIBILITY } from './verify.js';
import { NoiseEstimator } from './roomnoise.js';
import { STRICT_POLICY } from './io/safety-policy.js';

export const LADDER_STEPS_DBFS = Object.freeze([-50, -35]);          // E-70: the two HOLD levels (the ramp runs between them)
export const LADDER_STEP_S = 2, LADDER_GAP_S = 0.5, LADDER_AMBIENT_S = 1;
export const LADDER_TOP_DBFS = -35, LADDER_PRE_HOLD_S = 2, LADDER_HOLD_S = 2;   // E-70 A0 with ramps
export const LADDER_CHECK_S = 0.5, LADDER_WINDOW_S = 1;              // streaming checks: every 0.5 s on the last 1 s
export const LADDER_NO_SIGNAL_RISE_DB = 10, LADDER_NO_SIGNAL_MARGIN_DB = 3;   // E-70b
// E-70c (v1.43…v1.51): sudden onset > gain rise + 6 dB; identity D = C(40–120) − C(1–4 kHz): sub ≥ +10 dB, mains ≤ +15 dB
// (AE v1.51: room gain lifts a flat main's bass by up to ~9 dB); the top-hold margin ≥ ambient + 10 dB; a noisy room = the
// p90 − p10 spread of 0.1 s windows of the 2 s ambient > 6 dB; the ambient = the median of its 0.5 s windows
export const ONSET_MARGIN_DB = 6, IDENTITY_SUB_MIN_DB = 10, IDENTITY_MAIN_MAX_DB = 15, TOP_MARGIN_DB = 10, NOISY_SPREAD_DB = 6;   // AE v1.51: mains D ≤ +15 (room gain)
export const LADDER_AMBIENT_E70C_S = 2, AMBIENT_WINDOW_S = 0.5, AMBIENT_SPREAD_WINDOW_S = 0.1;   // spread on 0.1 s windows: speech/music swing faster than 0.5 s
export const EARLY_STOP_MARGIN_DB = 30, CHAIN_GAIN_TOL_DB = 3;
export const CHAIN_WAIT_MAX_MS = 180000, CHAIN_POLL_MS = 2000;       // architect §3.1: the engine-held maximum wait, the file poll        // E-90 v1.52 ("as needed"), v1.48 (acoustic gain cross-check)
export const LADDER_CODES = Object.freeze(['chain-gain-changed', 'chain-too-quiet', 'ladder-no-signal', 'sudden-onset', 'unexpected-speaker', 'noisy-room', 'watchdog-tripped']);
/**
 * Display (worker-ui): expected ladder duration (s) for n channels ramping to `plannedTop` (the planned level + trim, clamped
 * to the strict cap; strictRamp; + the joint step if n > 1). An early stop (E-90) only shortens it; chain waits aren't counted.
 */
export function ladderDurationS(n, plannedTop = LADDER_TOP_DBFS, fs = 48000) {
  const top = Math.min(plannedTop, STRICT_POLICY.capDbfsRms);
  const step = (sumDbfs) => LADDER_AMBIENT_E70C_S + CAPTURE_LEAD_S + strictPreambleS(sumDbfs, fs, LADDER_PRE_HOLD_S) + LADDER_HOLD_S + 0.3 + LADDER_GAP_S;
  return n * step(top) + (n > 1 ? step(top + 10 * Math.log10(n)) : 0);   // RA-7: the joint step ramps from a −50 dBFS SUM
}
export const LADDER_MAX_AGE_MS = 30 * 60 * 1000;                       // AE v1.17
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
    refLevelDbfs: c.refLevelDbfs, confirmedDbfs: c.confirmedDbfs ?? null, marginDb: c.marginDb ?? null, ambientDbfs: db10(c.ambientMs), steps: c.steps.map((s) => ({ ...s })) };
  return { at: new Date(d.createdAtWallMs).toISOString(), sampleRate: d.sampleRate, deviceKey: d.deviceKey, channels,
           sets: (d.sets ?? []).map((st) => ({ outs: [...st.outs], levels: { ...st.levels } })), referenceInvalidated: structuredClone(d.referenceInvalidated ?? []) };
}

function stats(x, fs, band) {
  let ss = 0, pk = 0;
  for (let i = 0; i < x.length; i++) { ss += x[i] * x[i]; const a = Math.abs(x[i]); if (a > pk) pk = a; }
  // Hann-windowed (E-70c, QE v1.51 d): a rectangular window leaks a strong low band (a sub path) into the 200 Hz bins and
  // made the in-band power of a sub on a main output fluctuate by ±2 dB (false 'ladder-nonlinear'); the window's scale
  // cancels in the in-band fraction pb/all
  const off = Math.max(0, x.length - 65536), m = x.length - off, w = new Float64Array(m);
  for (let i = 0; i < m; i++) w[i] = x[off + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / m));
  const N = 65536, X = rfft(w, N), df = fs / N;
  let pb = 0, all = 0;
  for (let k = 1; k < N / 2; k++) { const p = X.re[k] ** 2 + X.im[k] ** 2; all += p; if (k * df >= band[0] && k * df <= band[1]) pb += p; }
  const ms = ss / x.length;
  return { ms, rmsDbfs: db10(ms), peakDbfs: 20 * Math.log10(Math.max(pk, 1e-15)), inBand: all > 0 ? ms * pb / all : 0 };
}

async function captureWindow(adapter, client, startFrame, nFrames, what = 'capture') {
  // BUG-037: say WHICH window is not integer (the CaptureAssembler only says "integer frames"); never round here
  if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0)
    throw Object.assign(new Error(`ladder ${what}: non-integer capture window (start ${startFrame}, frames ${nFrames}, rate ${adapter.openInfo?.sampleRate}); engine modules out of sync (stale cache)?`), { code: 'internal' });
  const { port1, port2 } = new MessageChannel();
  const p = client.capture(startFrame, nFrames, port1);
  const cap = adapter.capture(startFrame, nFrames, port2);
  try { return (await p).samples; } catch (e) { cap?.end?.(); throw e; }   // CL-1: never leave the stream running
}

const sleepVirtual = (adapter, frames) => new Promise((r) => { const end = adapter.nowFrame() + frames; const t = () => (adapter.nowFrame() >= end ? r() : setTimeout(t, 5)); t(); });

/**
 * Streams the mic for [startFrame, startFrame + nFrames) straight from the adapter (frame-stamped chunks, the E-17 gap
 * rules), calling onData(samples, filled) per chunk. → { done: Promise<Float32Array>, cancel() }.
 */
function streamCapture(adapter, startFrame, nFrames, onData) {
  if (!Number.isInteger(startFrame) || !Number.isInteger(nFrames) || nFrames <= 0)
    throw Object.assign(new Error(`ladder stream: non-integer capture window (start ${startFrame}, frames ${nFrames})`), { code: 'internal' });
  const { port1, port2 } = new MessageChannel();
  const asm = new CaptureAssembler(startFrame, nFrames);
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
  return { done, cancel: () => end(settle.reject, Object.assign(new Error('capture cancelled'), { code: 'aborted' })) };
}

/**
 * runLevelLadder({ adapter, client, channels: plan.channels (out, kind, trimDb, stimulusHpHz), onStep, onRamp, signal })
 * → { ok: true, handle, summary } | { ok: false, code, message, channel, levelDbfs }
 * onStep: the two holds per channel ({ out, levelDbfs, rmsDbfs, peakDbfs, inBandDbfs }); onRamp: every streaming check
 * ({ out | null (joint), outs, levelDbfs (the loudest output's level now), rmsDbfs, peakDbfs, phase: 'hold'|'ramp'|'top' }).
 * An aborted/tripped/refused ladder yields no handle, and every step handle it issued is dead (RA-2: an aborted ramp
 * confirms nothing).
 */
export async function runLevelLadder({ adapter, client, channels, onStep = () => {}, onRamp = () => {}, signal, plausibility, micCal = null, gainChangedOuts,
                                      levelDbfsRms = LADDER_TOP_DBFS, beforeProgram = null, onWaiting = () => {}, chainWaitMs }) {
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
  const topFor = (ch) => { const l = limitOf(ch); return Math.min(levelDbfsRms + (ch.trimDb ?? 0), policy.capDbfsRms, Number.isFinite(l?.limitDbfs) && !l.refused ? l.limitDbfs : Infinity); };
  for (const ch of channels) {
    const l = limitOf(ch);
    if (l?.refused) return { ok: false, code: l.refused, message: l.refused === 'driver-limit-unknown-gain'
      ? `output ${ch.out + 1}: its driver has confirmed power data, but the approved reference has no chain gain for this output — it doesn't play (remove the power data, or set the reference)`
      : `output ${ch.out + 1}: the driver's power limit ${l.limitDbfs.toFixed(1)} dBFS is below the −50 dBFS ladder start — it can't be played safely`, channel: ch.out, levelDbfs: null };
  }
  const top = Math.min(levelDbfsRms, policy.capDbfsRms);                // the verify / display default
  const acousticRef = policy.acousticReference ?? null;                 // v1.48 owner-rig acoustic reference (null = not evaluable)
  const steps = [-50, -45, -40, -35].filter((l) => l <= policy.capDbfsRms + 1e-9);   // verify retry levels (F-114)
  const ladderId = {}, issued = [];
  const result = { channels: {}, sets: [] };
  let tripped = null;
  const off = adapter.on('error', (e) => { tripped = e; });
  // team-lead: the warnings name their output(s): warningOuts { code: [out, …] } (null = the joint step's set)
  const warnings = [], warningOuts = {}, e70 = {}, referenceInvalidated = [];
  const warn = (code, out) => { if (!warnings.includes(code)) warnings.push(code); const l = (warningOuts[code] ??= []); if (!l.includes(out)) l.push(out); };
  const fail = (code, message, ch, levelDbfs) => {
    for (const h of issued) data.get(h).dead = true;
    if (ch && e70[ch.out]) { e70[ch.out].verdict = e70[ch.out].verdict ?? code; e70[ch.out].confirmed = false; }
    return { ok: false, code, message, channel: ch?.out ?? null, levelDbfs: levelDbfs ?? null, warnings: [...warnings], warningOuts: structuredClone(warningOuts), channels: structuredClone(e70),
             referenceInvalidated: structuredClone(referenceInvalidated) };
  };
  // AD §40 AG-2: "I changed the amplifier gain" for exactly these outputs — an option of THIS run only (never persisted),
  // only while armed; AG-3: recorded as referenceInvalidated { out, by, at } in the result and the summary
  if (gainChangedOuts !== undefined) {
    if (!Array.isArray(gainChangedOuts) || !gainChangedOuts.every((o) => channels.some((c) => c.out === o)))
      return { ok: false, code: 'ladder-options-invalid', message: 'gainChangedOuts must list outputs of this ladder', channel: null, levelDbfs: null };
    if (!adapter.governor.armed) return { ok: false, code: 'not-armed', message: 'gainChangedOuts only within the current arming', channel: null, levelDbfs: null };
    for (const o of new Set(gainChangedOuts)) referenceInvalidated.push({ out: o, by: 'gain-changed', at: new Date().toISOString() });
  }
  let stepIndex = 0;
  // E-70d (AE, AD WD-FL-1): the gap between programs = max(0.5 s, D_chain + 0.5 s) — the tail (latency + fade + decay)
  // must be gone before the next watchdog window starts with its low expectation. D_chain from the last correlation,
  // before the first: base + output latency + 0.5 s
  let chainDelayFrames = null;
  const gapFrames = () => ladderGapFrames({ chainDelayFrames, info, fs });
  // E-70c: the ambient = the median of the 0.5 s windows of 2 s of silence; their spread > 6 dB → 'noisy-room'
  const ambientOf = async (band, out = null) => {
    const x = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(CAPTURE_LEAD_S * fs), Math.round(LADDER_AMBIENT_E70C_S * fs), 'ambient');
    const w = Math.round(AMBIENT_WINDOW_S * fs), wins = [];
    for (let o = 0; o + w <= x.length; o += w) wins.push(stats(x.subarray(o, o + w), fs, band));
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
    return { ms, inBand, rmsDbfs: db10(ms), peakDbfs: Math.max(...wins.map((q) => q.peakDbfs)), spreadDb, noisy };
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
    if (top > (adapter.governor.attestationAboveDbfsRms ?? Infinity) && (beforeProgram || adapter.governor.policy.chainAttestationUrl)) {
      const info = { outs: chs.map((c) => c.out), levelDbfs: top, index: stepIndex + 1, joint };
      if (!(await adapter.governor.pullChainAttestation()).ok) {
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
    const pb = adapter.play(prog, { ladder: stepHandle });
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
    const W = L, C = Math.round(LADDER_CHECK_S * fs), CW = Math.round(PRESENCE_WINDOW_S * fs);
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
    const kind = joint ? 'set' : (chs[0].kind ?? 'main');
    const bandsFor = joint ? { in: [40, 5000] } : kind === 'sub' ? { in: BANDS.sub, low: IDENTITY_LOW_HZ, high: IDENTITY_HIGH_HZ } : { in: BANDS.main, low: IDENTITY_LOW_HZ, high: IDENTITY_HIGH_HZ };
    const presenceAt = (x, b) => bandPresence(x.subarray(Math.max(0, b - CW), b), Math.max(0, b - CW), refAt, fs, bandsFor);
    const noisy = !!amb.noisy;
    const cr = chanRes ?? {};
    cr.slopeCheck = noisy ? 'correlation' : 'energy';
    let nextCheck = W, why = null, noSignalChecked = !env || levelAt(env.rampEndFrame) < RAMP_FLOOR_DBFS + LADDER_NO_SIGNAL_RISE_DB;
    const hist = [], chunks = [];                                        // chunks: 0.5 s broadband power, for sudden-onset
    let holdStart = null, lastFilled = 0, lastX = null, lastPres = null, hadPeak = false, early = null;
    cr.chainGainCheck = joint ? null : (acousticRef?.[chs[0].out] ? 'ok' : 'not-evaluable');
    const stopWith = (code, message, lv) => { why = { code, message, lv }; };
    // ≤ one window per task (team-lead: no main-thread task > 50 ms): a backlog continues in the next task
    let pending = false;
    const check = (x, filled) => {
      lastX = x; lastFilled = filled;
      if (pending) return;
      checkOne(x, filled);
      if (!why && filled >= nextCheck) { pending = true; setTimeout(() => { pending = false; check(lastX, lastFilled); }, 0); }
    };
    const checkOne = (x, filled) => {
      // HOLD-1 (AD ES-1, AE E-90 v1.58): after the early-stop decision the output holds the decision level; the confirmed
      // stats come from one steady window at it, D + 50 ms after the hold (the mic hears it D later) — then STOP
      if (early) {
        if (why) return;
        if (signal?.aborted) why = { code: 'aborted', message: 'ladder stopped' };
        else if (early.win && filled >= early.win[1]) {
          early.held = stats(x.subarray(early.win[0], early.win[1]), fs, band);
          early.heldPres = presenceAt(x, early.win[1]);
          why = { code: 'early', lv: early.lv };
        }
        if (why) { try { pb.stop(); } catch { /* stopped */ } cap.cancel(); }
        return;
      }
      // worker-ui: the start hold's result as soon as its window is captured (not only after the whole program)
      if (holdA && !holdStart && filled >= holdA[1]) {
        holdStart = stats(x.subarray(holdA[0], holdA[1]), fs, band);
        const ph = presenceAt(x, holdA[1]);
        if (ph.in.present) delay = ph.in.lagFrames;
        else if (!joint) warn('silent-at-start', chs[0].out);              // E-70c: info only
        try { onHoldStart?.(top + env.startDb, holdStart); } catch { /* a display callback never stops the ladder */ }
      }
      for (let once = 0; once < 1 && !why && filled >= nextCheck; once++) {
        const a = nextCheck - W, b = nextCheck; nextCheck += C;
        if (signal?.aborted) { why = { code: 'aborted', message: 'ladder stopped' }; break; }
        const st = stats(x.subarray(a, b), fs, band), lv = heardAt((a + b) / 2), sig = Math.max(st.inBand - amb.inBand, 0);
        const phase = env && b <= env.rampStartFrame ? 'hold' : env && (a + b) / 2 < env.rampEndFrame ? 'ramp' : 'top';
        onRamp({ out: joint ? null : chs[0].out, outs: chs.map((c) => c.out), levelDbfs: lv, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, phase });
        if (st.peakDbfs >= -10) { stopWith('ladder-peak', `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ −10 at ${lv.toFixed(1)} dBFS`, lv); break; }
        if (st.rmsDbfs > -25) { stopWith('ladder-loud', `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > −25 at ${lv.toFixed(1)} dBFS`, lv); break; }
        // E-70c sudden onset: the latest 0.5 s vs the 0.5 s one second earlier, broadband (noisy room: the coherent in-band level)
        const seg = stats(x.subarray(b - C, b), fs, band), lvSeg = heardAt(b - C / 2);
        chunks.push({ ms: seg.ms, lv: lvSeg, a: b - C });
        // E-90: an early-stop candidate (in-band P_sig ≥ ambient + 30 dB) also gets its presence, so the identity and chain-gain
        // checks below judge the confirmed level even below −40 (an early stop never confirms an unchecked speaker)
        const earlyCand = !joint && !noisy && a >= delay + F && sig >= Math.pow(10, EARLY_STOP_MARGIN_DB / 10) * amb.inBand;
        // E-70b/c: the −40 checks trigger on the level at the window's END (a one-period window centres 0.68 s ≈ 0.4 dB
        // back; the QE bound is −40 + 0.7 dB for everything played)
        const lvEnd = heardAt(b), atFloor10 = lvEnd >= RAMP_FLOOR_DBFS + LADDER_NO_SIGNAL_RISE_DB - 1e-9;
        const pres = (atFloor10 || noisy || earlyCand) ? presenceAt(x, b) : null;
        if (pres) { lastPres = pres; if (pres.in.present) { hadPeak = true; delay = pres.in.lagFrames; } }
        if (chunks.length >= 3 && !noisy && chunks[chunks.length - 3].a >= delay + F) {
          const old = chunks[chunks.length - 3], rise = db10(seg.ms) - db10(old.ms), gRise = lvSeg - old.lv;
          if (rise > gRise + ONSET_MARGIN_DB) { stopWith('sudden-onset', `the speaker came on abruptly (+${rise.toFixed(1)} dB within 1 s at ${lv.toFixed(1)} dBFS)`, lv); break; }
        }
        if (noisy && pres?.in.present) {
          const prevC = hist.findLast?.((h) => h.cIn !== undefined) ?? [...hist].reverse().find((h) => h.cIn !== undefined);
          if (prevC && pres.in.levelDbfs - prevC.cIn > (lv - prevC.lv) + ONSET_MARGIN_DB) { stopWith('sudden-onset', `the speaker came on abruptly (+${(pres.in.levelDbfs - prevC.cIn).toFixed(1)} dB at ${lv.toFixed(1)} dBFS)`, lv); break; }
        }
        // E-70b/E-70c at floor + 10 dB: presence by correlation in the expected band
        if (!noSignalChecked && atFloor10) {
          noSignalChecked = true;
          if (!pres?.in.present) { stopWith('ladder-no-signal', `nothing from this speaker reaches the mic at ${lvEnd.toFixed(1)} dBFS (no correlation with the test signal, E-70b/c)`, lvEnd); break; }
        }
        // EC-1 identity on coherent levels, every check from −40 on and at an early stop (D = C(40–120 Hz) − C(1–4 kHz))
        if (!joint && pres && pres.in.present) {
          const D = identityDb(pres);
          cr.cInDb = pres.in.levelDbfs; cr.cOutDb = kind === 'sub' ? (pres.high.present ? pres.high.levelDbfs : null) : (pres.low.present ? pres.low.levelDbfs : null);
          if (D !== null && (kind === 'sub' ? D < IDENTITY_SUB_MIN_DB : D > IDENTITY_MAIN_MAX_DB)) {
            stopWith('unexpected-speaker', `the sound at this output doesn't match its speaker type (${kind}): C(40–120 Hz) − C(1–4 kHz) = ${D.toFixed(1)} dB`, lvEnd); break;
          }
        }
        // v1.48 acoustic gain cross-check against the stored owner-rig reference: louder than +3 dB → stop before going higher.
        // AE (E-70c, step c): two measures, each compared with its own reference value (like with like):
        //  · gainDb: the ambient-subtracted in-band ENERGY per dB of output (gated by the correlation's "present"), once it
        //    is ≥ 10 dB above the ambient (below that the noise estimate scatters it) — the quiet-room check;
        //  · coherentGainDb: the COHERENT in-band level per dB of output (full-rate envelope peak) — the noisy-room check
        //    (music inflates the energy). A reference without coherentGainDb → in a noisy room the energy is compared anyway
        //    (it can only read louder: a false stop, never a missed one).
        if (!joint && pres?.in.present) {
          const eGain = !noisy && sig >= 10 * amb.inBand ? db10(sig) - lv : noisy ? db10(Math.max(st.inBand - amb.inBand, 1e-300)) - lv : null;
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
        // E-90: "only as high as needed" — the first check with correlation and in-band P_sig ≥ ambient + 30 dB confirms this
        // level (the window's centre, its P_c and margin) and stops the ramp (50 ms)
        if (earlyCand && pres.in.present && a >= delay + F) {
          early = { lv, st, pres, win: null, hold: null };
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
        // slope over the last 3 dB of gain: energy (quiet room) or the coherent in-band level (EC-2, noisy room)
        if (!noisy && sig >= 10 * amb.inBand) {
          let ref = null;
          for (const h of hist) if (h.a >= delay + F && h.sig >= 10 * amb.inBand && Math.abs(h.lv - (lv - 3)) <= 0.31 && (!ref || Math.abs(h.lv - (lv - 3)) < Math.abs(ref.lv - (lv - 3)))) ref = h;
          if (ref && a >= delay + F) {
            const d = db10(sig) - db10(ref.sig), dG = lv - ref.lv;
            if (d > dG + 2 || d < dG - 2) {
              // classify: a narrow in-band skirt (e.g. a sub on a main output) makes the energy slope noisy — if the coherent
              // identity is violated, that's the cause
              const pi = pres ?? (joint ? null : presenceAt(x, b)), Di = pi?.in.present ? identityDb(pi) : null;
              if (Di !== null && (kind === 'sub' ? Di < IDENTITY_SUB_MIN_DB : Di > IDENTITY_MAIN_MAX_DB)) { stopWith('unexpected-speaker', `the sound at this output doesn't match its speaker type (${kind}): C(40–120 Hz) − C(1–4 kHz) = ${Di.toFixed(1)} dB`, lv); break; }
              stopWith('ladder-nonlinear', `+${dG.toFixed(1)} dB of gain gave ${d.toFixed(1)} dB at the mic (expected ${(dG - 2).toFixed(1)}…${(dG + 2).toFixed(1)})`, lv); break;
            }
          }
        }
        if (noisy && pres) {
          if (pres.in.present) {
            let ref = null;
            for (const h of hist) if (h.cIn !== undefined && Math.abs(h.lv - (lv - 3)) <= 0.31 && (!ref || Math.abs(h.lv - (lv - 3)) < Math.abs(ref.lv - (lv - 3)))) ref = h;
            if (ref) {
              const d = pres.in.levelDbfs - ref.cIn, dG = lv - ref.lv;
              if (d > dG + 2 || d < dG - 2) { stopWith('ladder-nonlinear', `+${dG.toFixed(1)} dB of gain gave ${d.toFixed(1)} dB of coherent level (noisy room, expected ${(dG - 2).toFixed(1)}…${(dG + 2).toFixed(1)})`, lv); break; }
            }
          } else if (hadPeak) {
            // EC-2: the rise can no longer be checked → never continue rising unchecked (stop; the AE's 10 s hold is not built yet)
            cr.slopeCheck = 'holding';
            stopWith('noisy-room', `the rise can't be checked while the room is this noisy (${lv.toFixed(1)} dBFS): pause the noise and repeat`, lv); break;
          }
        }
        hist.push({ a, lv, sig, ...(pres?.in.present ? { cIn: pres.in.levelDbfs } : {}) });
      }
      if (why) { try { pb.stop(); } catch { /* stopped */ } cap.cancel(); }
    };
    let cap;
    // AD HD-2: on the sim the clock waits for the checks (≤ one capture chunk + 0.1 s past the next frame a check needs);
    // a real device has no pace() — there the checks keep up by themselves
    // (Infinity once the stream has ended — a capture gap/late/cancel must never freeze the clock with the program still on)
    let streamOver = false;
    const unpace = adapter.pace?.(() => (why || streamOver ? Infinity : pb.startFrame + Math.max(nextCheck, early?.win?.[1] ?? 0) + CAPTURE_CHUNK_FRAMES + Math.round(0.1 * fs))) ?? (() => {});
    try { cap = streamCapture(adapter, pb.startFrame, N, check); }
    catch (e) { unpace(); pb.stop(); throw e; }
    cap.done.then(() => { streamOver = true; }, () => { streamOver = true; });
    const [x, how] = await Promise.all([cap.done.catch((e) => e), pb.done]).finally(unpace);
    if (early && !why) why = { code: 'early', lv: early.lv };          // the program ended before the held window (never expected)
    const lvNow = why?.lv ?? null;
    if (tripped) {
      // E-70c: the watchdog (second line) stopped it; classify a sudden onset from the mic captured up to the trip
      const onset = !joint && lastX ? onsetBefore(lastX, lastFilled, heardAt) : null;
      if (onset) { cr.verdict = 'sudden-onset'; return { failed: fail('sudden-onset', `the speaker came on abruptly (+${onset.riseDb.toFixed(1)} dB within 1 s at ${onset.lv.toFixed(1)} dBFS; the watchdog stopped it)`, chs[0], onset.lv) }; }
      return { failed: fail('watchdog-tripped', tripped.message, chs[0], lvNow) };
    }
    chainDelayFrames = delay > 0 ? delay : chainDelayFrames;
    if (why?.code === 'early') return { early, presTop: early.heldPres ?? early.pres, holdStart, holdTop: early.held ?? early.st, startLevel: env ? top + env.startDb : top };
    if (why) { cr.verdict = why.code; return { failed: fail(why.code, why.message, joint ? null : chs[0], lvNow) }; }
    if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', chs[0], null) };
    if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', 'ladder step did not complete', chs[0], null) };
    if (holdA && !holdStart) holdStart = stats(x.subarray(holdA[0], holdA[1]), fs, band);
    const holdTop = stats(x.subarray(holdB[0], holdB[1]), fs, band);
    const presTop = presenceAt(x, holdB[1]);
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
      if (amb.rmsDbfs < LADDER_AMBIENT_FLOOR_DBFS)                     // WD-2: digital loopback or dead input
        return fail('ladder-no-acoustic-input', `input isn't acoustic (ambient ${amb.rmsDbfs.toFixed(1)} dBFS < ${LADDER_AMBIENT_FLOOR_DBFS}): digital loopback or dead input?`, ch, null);
      const r = { kind: ch.kind, trimDb: ch.trimDb ?? 0, stimulusHpHz: ch.stimulusHpHz ?? null, ambientMs: amb.ms, ambientInBand: amb.inBand,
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
        const pb = adapter.play(prog, { startFrame: adapter.nowFrame() + Math.round(0.3 * fs), ladder: stepHandle });
        const capP = captureWindow(adapter, client, pb.startFrame + (pb.preambleFrames ?? 0), Math.round(LADDER_STEP_S * fs), `step ${level} dBFS`);
        const [x, how] = await Promise.all([capP.catch((e) => e), pb.done]);
        if (tripped) return { failed: fail('watchdog-tripped', tripped.message, ch, level) };
        if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', 'ladder step did not complete', ch, level) };
        const st = stats(x.subarray(Math.round(0.5 * fs)), fs, band);
        onStep({ out: ch.out, levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, probe: !record || undefined, plausibility: true });
        if (st.peakDbfs >= -10) return { failed: fail('ladder-peak', `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ −10 at ${level} dBFS`, ch, level) };
        if (st.rmsDbfs > -25) return { failed: fail('ladder-loud', `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > −25 at ${level} dBFS`, ch, level) };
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
        const ambX = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(CAPTURE_LEAD_S * fs), Math.round(PLAUSIBILITY.ambientS * fs), 'verify ambient');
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
      const cr = e70[ch.out], marginDb = db10(Math.max(res.holdTop.inBand - amb.inBand, 1e-300) / amb.inBand);
      cr.marginDb = marginDb;
      if (res.presTop.in.present) { cr.cInDb = res.presTop.in.levelDbfs; if (res.presTop.low && res.presTop.high) cr.cOutDb = ch.kind === 'sub' ? (res.presTop.high.present ? res.presTop.high.levelDbfs : null) : (res.presTop.low.present ? res.presTop.low.levelDbfs : null); }
      if (!res.presTop.in.present) return fail('ladder-no-signal', `nothing from this speaker reaches the mic at ${topC} dBFS (no correlation with the test signal): check routing, the amplifier and the speaker connection`, ch, topC);
      if (marginDb < TOP_MARGIN_DB) {
        referenceInvalidated.push({ out: ch.out, by: 'chain-too-quiet', at: new Date().toISOString() });   // EC-3
        return fail('chain-too-quiet', `at ${topC.toFixed(1)} dBFS this speaker is only ${marginDb.toFixed(1)} dB above the room noise: raise the test level (up to ${policy.capDbfsRms} dBFS) or the amplifier gain, and repeat the level check`, ch, topC);
      }
      cr.verdict = 'ok'; cr.confirmed = true;
      r.refLevelDbfs = confLevel; r.pBroadband = Math.max(res.holdTop.ms - amb.ms, 0);
      r.confirmedDbfs = confLevel; r.marginDb = marginDb;                // RA-2/E-90: confirmed by a completed ramp (+ its window)
      cr.confirmedDbfs = confLevel; cr.early = !!res.early;
      await sleepVirtual(adapter, gapFrames());
    }
    // E-70a RA-1: the joint step confirms the channel SET (design ladders; verify runs are sim-only and play one input at a time)
    if (channels.length > 1 && !verify) {
      const band = [20, 20000];
      const amb = await ambientOf(band);
      const levels = Object.fromEntries(channels.map((c) => [c.out, result.channels[c.out].confirmedDbfs]));   // CC20-4: each to its own
      const res = await rampStep({ chs: channels, band, amb, top: Math.max(...Object.values(levels)), levels });
      if (res.failed) return res.failed;
      const pSet = Math.max(res.holdTop.ms - amb.ms, 0);
      if (!res.presTop.in.present) return fail('ladder-no-signal', 'no signal from the channel set at the top level (no correlation): check routing (E-70a/c)', null, top);
      result.sets.push({ outs: channels.map((c) => c.out), levels, pBroadband: pSet, rmsDbfs: res.holdTop.rmsDbfs });
      await sleepVirtual(adapter, gapFrames());
    } else if (channels.length === 1) result.sets.push({ outs: [channels[0].out], levels: { [channels[0].out]: result.channels[channels[0].out].confirmedDbfs }, pBroadband: result.channels[channels[0].out].pBroadband });
    if (adapter.sessionToken !== token) return fail('ladder-stale', 'the audio session changed during the ladder', null, null);
    const handle = issue('run', { kind: 'run', token, deviceKey: adapter.deviceKey(), sampleRate: fs, policy, verify,
                                 outs: new Set(channels.map((c) => c.out)), channels: result.channels, sets: result.sets, createdAtMs: now(), createdAtWallMs: Date.now(),
                                 referenceInvalidated: structuredClone(referenceInvalidated) });   // expiry: monotonic; display: wall clock
    for (const h of issued) data.get(h).dead = true;                  // step handles end with the ladder
    return { ok: true, code: null, handle, summary: ladderSummary(handle), warnings: [...warnings], warningOuts: structuredClone(warningOuts), channels: structuredClone(e70), referenceInvalidated: structuredClone(referenceInvalidated) };
   } catch (e) {
    // QE: a capture that fails anywhere (ambient, hold, plausibility) is RETURNED like every ladder failure, never thrown
    if (e?.code === 'capture-late' || e?.code === 'capture-gap') return fail(e.code, e.message, null, null);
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

function checkRun(d, adapter) {
  if (d.dead) throw new SafetyError('ladder-stale', 'ladder handle is no longer valid');
  if (d.token !== adapter.sessionToken) throw new SafetyError('ladder-stale', 'ladder ran in another audio session (reopen, device change or watchdog trip): run it again');
  if (d.deviceKey !== adapter.deviceKey() || d.sampleRate !== adapter.openInfo?.sampleRate) throw new SafetyError('ladder-stale', 'ladder ran on another device or rate');
  if (d.policy !== adapter.governor.policy) throw new SafetyError('ladder-stale', 'the safety policy changed since the ladder');
  if (now() - d.createdAtMs > LADDER_MAX_AGE_MS) throw new SafetyError('ladder-stale', 'ladder older than 30 min: run it again');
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
    amb = Math.max(amb, c.ambientMs);
    sum += channelPower(c, plan.levelDbfsRms + (ch.trimDb ?? 0));
  }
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

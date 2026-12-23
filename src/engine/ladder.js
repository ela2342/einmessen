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
import { rfft } from './dsp/fft.js';
import { isVerifyReference, plausibilityRules, checkPlausibility, PLAUSIBILITY } from './verify.js';
import { NoiseEstimator } from './roomnoise.js';

export const LADDER_STEPS_DBFS = Object.freeze([-50, -35]);          // E-70: the two HOLD levels (the ramp runs between them)
export const LADDER_STEP_S = 2, LADDER_GAP_S = 0.5, LADDER_AMBIENT_S = 1;
export const LADDER_TOP_DBFS = -35, LADDER_PRE_HOLD_S = 2, LADDER_HOLD_S = 2;   // E-70 A0 with ramps
export const LADDER_CHECK_S = 0.5, LADDER_WINDOW_S = 1;              // streaming checks: every 0.5 s on the last 1 s
export const LADDER_NO_SIGNAL_RISE_DB = 10, LADDER_NO_SIGNAL_MARGIN_DB = 3;   // E-70b
/** Display (worker-ui): expected ladder duration (s) for n channels under the cap (strictRamp; + the joint step if n > 1). */
export function ladderDurationS(n, cap = LADDER_TOP_DBFS, fs = 48000) {
  const top = Math.min(LADDER_TOP_DBFS, cap);
  const step = (sumDbfs) => LADDER_AMBIENT_S + 0.05 + strictPreambleS(sumDbfs, fs, LADDER_PRE_HOLD_S) + LADDER_HOLD_S + 0.3 + LADDER_GAP_S;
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
export function ladderSummary(handle) {
  const d = brand.has(handle) ? data.get(handle) : null;
  if (!d || d.kind !== 'run') return null;
  const channels = {};
  for (const [out, c] of Object.entries(d.channels)) channels[out] = { kind: c.kind, trimDb: c.trimDb, stimulusHpHz: c.stimulusHpHz,
    refLevelDbfs: c.refLevelDbfs, confirmedDbfs: c.confirmedDbfs ?? null, ambientDbfs: db10(c.ambientMs), steps: c.steps.map((s) => ({ ...s })) };
  return { at: new Date(d.createdAtWallMs).toISOString(), sampleRate: d.sampleRate, deviceKey: d.deviceKey, channels,
           sets: (d.sets ?? []).map((st) => ({ outs: [...st.outs], levels: { ...st.levels } })) };
}

function stats(x, fs, band) {
  let ss = 0, pk = 0;
  for (let i = 0; i < x.length; i++) { ss += x[i] * x[i]; const a = Math.abs(x[i]); if (a > pk) pk = a; }
  const N = 65536, X = rfft(x, N, Math.max(0, x.length - N)), df = fs / N;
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
  adapter.capture(startFrame, nFrames, port2);
  return (await p).samples;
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
      else if (data?.type === 'gap') throw Object.assign(new Error(`capture gap (${data.reason ?? 'missing input'})`), { code: 'capture-gap' });
      if (asm.done) end(settle.resolve, asm.samples);
    } catch (e) { end(settle.reject, e); }
  };
  port1.start?.();
  adapter.capture(startFrame, nFrames, port2);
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
export async function runLevelLadder({ adapter, client, channels, onStep = () => {}, onRamp = () => {}, signal, plausibility, micCal = null }) {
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
  const top = Math.min(LADDER_TOP_DBFS, policy.capDbfsRms);
  const steps = [-50, -45, -40, -35].filter((l) => l <= policy.capDbfsRms + 1e-9);   // verify retry levels (F-114)
  const ladderId = {}, issued = [];
  const result = { channels: {}, sets: [] };
  let tripped = null;
  const off = adapter.on('error', (e) => { tripped = e; });
  const fail = (code, message, ch, levelDbfs) => {
    for (const h of issued) data.get(h).dead = true;
    return { ok: false, code, message, channel: ch?.out ?? null, levelDbfs: levelDbfs ?? null };
  };
  let stepIndex = 0;
  const ambientOf = async (band) => stats(await captureWindow(adapter, client, adapter.nowFrame() + Math.round(0.05 * fs), Math.round(LADDER_AMBIENT_S * fs), 'ambient'), fs, band);

  /**
   * One ramp program (E-70): out(s) at `top`, hold at the governor's start level, ramp, hold at top. Streams the mic and
   * stops at the first implausible reading. → { holdStart, holdTop } (stats) or { failed }.
   */
  const rampStep = async ({ chs, band, amb, verifyCh = null, onHoldStart = null }) => {
    if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', chs[0], null) };
    const joint = chs.length > 1;
    const prog = joint
      ? pinkSetProgram({ channels: chs.map((c) => ({ out: c.out, stimulusHpHz: c.stimulusHpHz ?? null })), levelDbfsRms: top, durationS: LADDER_HOLD_S, sampleRate: fs, preHoldS: LADDER_PRE_HOLD_S })
      : pinkProgram({ out: chs[0].out, levelDbfsRms: top, durationS: LADDER_HOLD_S, stimulusHpHz: chs[0].stimulusHpHz ?? null, sampleRate: fs, preHoldS: LADDER_PRE_HOLD_S,
                      ...(verifyCh ? { verifyInputId: verifyCh.inputId } : {}) });
    stepIndex++;
    const stepHandle = issue('step', { kind: 'step', ladderId, token, out: joint ? null : chs[0].out, outs: chs.map((c) => c.out), levelDbfs: top, hpHz: joint ? null : (chs[0].stimulusHpHz ?? null),
                                       index: stepIndex, verify, probe: false, ramp: true, joint, preHoldS: LADDER_PRE_HOLD_S, expected: null, used: false, dead: false, confirm: result });
    issued.push(stepHandle);
    const pb = adapter.play(prog, { ladder: stepHandle });
    const env = pb.envelope ?? null, P = pb.preambleFrames ?? 0, N = pb.durationFrames, F = Math.round(0.05 * fs);
    const levelAt = (k) => top + envelopeDbAt(env, k);                  // the loudest output's level at program frame k
    const holdA = env ? [F + Math.round(0.5 * fs), env.rampStartFrame] : null;             // hold at the start level
    const holdB = [P + Math.round(0.5 * fs), N - F];                                       // hold at the top
    const W = Math.round(LADDER_WINDOW_S * fs), C = Math.round(LADDER_CHECK_S * fs);
    let nextCheck = W, why = null, noSignalChecked = !env || levelAt(env.rampEndFrame) < RAMP_FLOOR_DBFS + LADDER_NO_SIGNAL_RISE_DB;
    const hist = [];
    let holdStart = null;
    const check = (x, filled) => {
      // worker-ui: the start hold's result as soon as its window is captured (not only after the whole program)
      if (holdA && !holdStart && filled >= holdA[1]) { holdStart = stats(x.subarray(holdA[0], holdA[1]), fs, band); try { onHoldStart?.(top + env.startDb, holdStart); } catch { /* a display callback never stops the ladder */ } }
      while (!why && filled >= nextCheck) {
        const a = nextCheck - W, b = nextCheck; nextCheck += C;
        if (signal?.aborted) { why = { code: 'aborted', message: 'ladder stopped' }; break; }
        const st = stats(x.subarray(a, b), fs, band), lv = levelAt((a + b) / 2), sig = Math.max(st.inBand - amb.inBand, 0);
        const phase = env && b <= env.rampStartFrame ? 'hold' : env && (a + b) / 2 < env.rampEndFrame ? 'ramp' : 'top';
        onRamp({ out: joint ? null : chs[0].out, outs: chs.map((c) => c.out), levelDbfs: lv, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, phase });
        if (st.peakDbfs >= -10) { why = { code: 'ladder-peak', message: `mic peak ${st.peakDbfs.toFixed(1)} dBFS ≥ −10 at ${lv.toFixed(1)} dBFS`, lv }; break; }
        if (st.rmsDbfs > -25) { why = { code: 'ladder-loud', message: `mic RMS ${st.rmsDbfs.toFixed(1)} dBFS > −25 at ${lv.toFixed(1)} dBFS`, lv }; break; }
        if (!noSignalChecked && lv >= RAMP_FLOOR_DBFS + LADDER_NO_SIGNAL_RISE_DB) {
          noSignalChecked = true;                                        // E-70b: once, at floor + 10 dB
          if (sig < amb.inBand * Math.pow(10, LADDER_NO_SIGNAL_MARGIN_DB / 10)) { why = { code: 'ladder-no-signal', message: `no signal at ${lv.toFixed(1)} dBFS (in-band < ambient + ${LADDER_NO_SIGNAL_MARGIN_DB} dB): check routing (E-70b)`, lv }; break; }
        }
        if (sig >= 10 * amb.inBand) {                                    // slope over the last 3 dB of gain
          let ref = null;
          for (const h of hist) if (h.sig >= 10 * amb.inBand && Math.abs(h.lv - (lv - 3)) <= 0.31 && (!ref || Math.abs(h.lv - (lv - 3)) < Math.abs(ref.lv - (lv - 3)))) ref = h;
          if (ref) {
            const d = db10(sig) - db10(ref.sig), dG = lv - ref.lv;
            if (d > dG + 2 || d < dG - 2) { why = { code: 'ladder-nonlinear', message: `+${dG.toFixed(1)} dB of gain gave ${d.toFixed(1)} dB at the mic (expected ${(dG - 2).toFixed(1)}…${(dG + 2).toFixed(1)})`, lv }; break; }
          }
        }
        hist.push({ lv, sig });
      }
      if (why) { try { pb.stop(); } catch { /* stopped */ } cap.cancel(); }
    };
    let cap;
    try { cap = streamCapture(adapter, pb.startFrame, N, check); }
    catch (e) { pb.stop(); throw e; }
    const [x, how] = await Promise.all([cap.done.catch((e) => e), pb.done]);
    const lvNow = why?.lv ?? null;
    if (tripped) return { failed: fail('watchdog-tripped', tripped.message, chs[0], lvNow) };
    if (why) return { failed: fail(why.code, why.message, joint ? null : chs[0], lvNow) };
    if (signal?.aborted) return { failed: fail('aborted', 'ladder stopped', chs[0], null) };
    if (how !== 'ended' || !(x instanceof Float32Array)) return { failed: fail('aborted', 'ladder step did not complete', chs[0], null) };
    if (holdA && !holdStart) holdStart = stats(x.subarray(holdA[0], holdA[1]), fs, band);
    const holdTop = stats(x.subarray(holdB[0], holdB[1]), fs, band);
    return { holdStart, holdTop, startLevel: env ? top + env.startDb : top };
  };

  try {
    for (const ch of channels) {
      const band = BANDS[ch.kind] ?? BANDS.main;
      const amb = await ambientOf(band);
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
        const ambX = await captureWindow(adapter, client, adapter.nowFrame() + Math.round(0.05 * fs), Math.round(PLAUSIBILITY.ambientS * fs), 'verify ambient');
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
          await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
        }
        if (passedAt === null) { const f = fail('verify-inconclusive', `input ${ch.inputId}: too quiet against the room noise to check the filters (${r.plausibility.evaluated} band(s) evaluable): raise nothing, check the routing`, ch, levels[levels.length - 1]); f.plausibility = r.plausibility; return f; }
        await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
      }
      const rec = (level, st) => { const step = { levelDbfs: level, rmsDbfs: st.rmsDbfs, peakDbfs: st.peakDbfs, inBandDbfs: db10(Math.max(st.inBand - amb.inBand, 1e-300)) }; r.steps.push(step); onStep({ out: ch.out, ...step }); };
      const res = await rampStep({ chs: [ch], band, amb, verifyCh: verify ? ch : null, onHoldStart: rec });   // the start hold: reported when it ends
      if (res.failed) return res.failed;
      rec(top, res.holdTop);
      if (res.holdTop.inBand - amb.inBand < 10 * amb.inBand) return fail('ladder-no-signal', 'no signal at the top level: check routing (A0)', ch, top);
      r.refLevelDbfs = top; r.pBroadband = Math.max(res.holdTop.ms - amb.ms, 0);
      r.confirmedDbfs = top;                                             // RA-2: confirmed by a completed ramp + hold
      await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
    }
    // E-70a RA-1: the joint step confirms the channel SET (design ladders; verify runs are sim-only and play one input at a time)
    if (channels.length > 1 && !verify) {
      const band = [20, 20000];
      const amb = await ambientOf(band);
      const res = await rampStep({ chs: channels, band, amb });
      if (res.failed) return res.failed;
      const pSet = Math.max(res.holdTop.ms - amb.ms, 0);
      if (pSet < 10 * amb.ms && res.holdTop.inBand - amb.inBand < 10 * amb.inBand) return fail('ladder-no-signal', 'no signal from the channel set at the top level: check routing (E-70a)', null, top);
      result.sets.push({ outs: channels.map((c) => c.out), levels: Object.fromEntries(channels.map((c) => [c.out, top])), pBroadband: pSet, rmsDbfs: res.holdTop.rmsDbfs });
      await sleepVirtual(adapter, Math.round(LADDER_GAP_S * fs));
    } else if (channels.length === 1) result.sets.push({ outs: [channels[0].out], levels: { [channels[0].out]: top }, pBroadband: result.channels[channels[0].out].pBroadband });
    if (adapter.sessionToken !== token) return fail('ladder-stale', 'the audio session changed during the ladder', null, null);
    const handle = issue('run', { kind: 'run', token, deviceKey: adapter.deviceKey(), sampleRate: fs, policy, verify,
                                 outs: new Set(channels.map((c) => c.out)), channels: result.channels, sets: result.sets, createdAtMs: now(), createdAtWallMs: Date.now() });   // expiry: monotonic; display: wall clock
    for (const h of issued) data.get(h).dead = true;                  // step handles end with the ladder
    return { ok: true, handle, summary: ladderSummary(handle) };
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

function planParts(d, plan) {
  let amb = 0, sum = 0;
  for (const ch of plan.channels) {
    const c = d.channels[ch.out];
    if (!d.outs.has(ch.out) || !c) throw new SafetyError('ladder-stale', `output ${ch.out + 1} was not part of the ladder`);
    if ((c.trimDb ?? 0) !== (ch.trimDb ?? 0)) throw new SafetyError('ladder-stale', `trim of output ${ch.out + 1} changed since the ladder`);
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
      if ((c.trimDb ?? 0) !== (po.trimDb ?? 0)) throw new SafetyError('ladder-stale', `trim of output ${out + 1} differs from the ladder`);
      if ((c.stimulusHpHz ?? null) !== (po.stimulusHpHz ?? null)) throw new SafetyError('ladder-stale', `stimulus HP of output ${out + 1} differs from the ladder`);
      if (c.kind !== po.kind) throw new SafetyError('ladder-stale', `kind of output ${out + 1} differs from the ladder`);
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
    if (outs.length !== d.outs.length || outs.some((o, i) => o !== d.outs[i]) || pv.levelDbfsRms !== d.levelDbfs || pv.durationS !== LADDER_HOLD_S || (pv.preHoldS ?? 0) !== d.preHoldS)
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
  return parts({ ambMs: c.ambientMs, sigMs: channelPower(c, level) });
}

// US-007 live-TF session, stimulus mode (architecture §14, engine-spec E-50…E-54). Owns the output side of one live TF
// run: the first chunk (adapter.play with the ladder handle), the continuations, and STOP. E-54 v1.115 (owner,
// 2026-12-25): the live TF runs until STOP — no inactivity stop, no Extend click. The engine schedules each continuation
// itself (adapter.extend with the adapter-issued continuation handle); every chunk still goes through the governor and
// stays ≤ 120 s (CC-4), so the scheduled stop is never more than 120 s ahead. It ends only on STOP, any stop (E-14b, the
// checks-stalled stop, a governor refusal of a continuation) or a device/topology/mic change. Independent of the gate's
// dead-man heartbeat (D-014). The live TF never produces takes: nothing here builds a Measurement, stores or exports.

import { liveTfProgram, strictPreambleS, MAX_DURATION_S, LIVE_TF_MIN_S } from './io/adapter.js';
import { SafetyError } from './io/safety-error.js';

/** The next chunk is scheduled this long before the current one's end (well before the ≥ 1 s Extend deadline, CC-2). */
export const LIVE_TF_CONTINUE_LEAD_S = 5;
/** The shortest first chunk: the lead + the CC-2 last second + margin, so the engine can always continue it. */
export const LIVE_TF_FIRST_CHUNK_MIN_S = LIVE_TF_CONTINUE_LEAD_S + 3;

/**
 * startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz, durationS, seed })
 * → session { reference, status, stop(), on(event, cb), subscribeTf(live, opts, cb) }.
 * Events: 'chunk' { startFrame, endFrame }, 'stopped' { reason: 'user'|'stopped'|'ended'|'error', code?, message? } — 'error': a
 * continuation was refused (code = the refusal's SafetyError code); 'stopped': any stop not by session.stop() (STOP/Esc,
 * a watchdog/gate trip, the device lost); 'ended': the last chunk played out without a continuation (a fallback: the
 * timer could not run in time, e.g. a starved main thread).
 */
export function startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz = null, durationS, seed }) {
  if (typeof levelDbfsRms !== 'number') throw new SafetyError('level-missing', 'live TF: the level is chosen by the user (no default)');
  const fs = adapter.openInfo?.sampleRate;
  if (!fs) throw new SafetyError('not-open', 'adapter not open');
  // E-70 / CC-4: chunk A's ramp preamble (from −50 dBFS under strictRamp) counts to the 120 s schedule ahead → A is at
  // most 120 s − the strict preamble (whole seconds; shorter is always safe, a continuation follows); the TF frames count
  // only after the ramp (reference.startFrame)
  const maxA = Math.max(LIVE_TF_MIN_S, Math.floor(MAX_DURATION_S - strictPreambleS(levelDbfsRms, fs) - 0.5));
  if (durationS === undefined || (typeof durationS === 'number' && durationS <= MAX_DURATION_S)) durationS = Math.min(durationS ?? maxA, maxA);   // > 120 s: refused below
  // QE finding: a first chunk shorter than the continuation lead (+ the CC-2 last second, + one timer step) could end
  // before the engine continues it, i.e. the live TF would stop by itself. The first chunk is at least that long.
  if (typeof durationS === 'number' && durationS >= LIVE_TF_MIN_S && durationS < LIVE_TF_FIRST_CHUNK_MIN_S) durationS = Math.min(LIVE_TF_FIRST_CHUNK_MIN_S, Math.max(maxA, LIVE_TF_MIN_S));   // only lengthens a short valid request; invalid ones stay refused
  const program = liveTfProgram({ out, levelDbfsRms, durationS, seed, sampleRate: fs, stimulusHpHz });
  const first = adapter.play(program, { ladder });                     // governor + ladder (WD-1) + watchdog inside
  const pv = program.provenance, info = adapter.openInfo;
  const contentStart = first.programStartFrame ?? first.startFrame;    // after the preamble: phase = phaseOffset here
  const listeners = new Map();
  const emit = (ev, x) => { for (const cb of listeners.get(ev) ?? []) { try { cb(x); } catch { /* listeners never block safety */ } } };
  let current = first, stopped = false, reason = null, autoTimer = null;
  const chunks = [{ startFrame: first.startFrame, endFrame: first.startFrame + first.durationFrames }];
  const tfSubs = new Set();
  const seams = () => chunks.slice(1).map((c) => c.startFrame);
  const endFrame = () => chunks[chunks.length - 1].endFrame;
  const pushTf = (u) => { for (const off of tfSubs) off.update(u); };

  const finish = (why, message, code) => {
    if (stopped) return;
    stopped = true; reason = why;
    clearInterval(autoTimer);
    emit('stopped', { reason: why, ...(code ? { code } : {}), ...(message ? { message } : {}) });
  };
  const continueNow = () => {
    const next = adapter.extend(current.continuation, {});             // governor + CC-2/CC-4 + ladder watch, as before
    current = next;
    chunks.push({ startFrame: next.startFrame, endFrame: next.startFrame + next.durationFrames });
    track(next);
    pushTf({ endFrame: endFrame(), seams: seams() });
    emit('chunk', { startFrame: next.startFrame, endFrame: endFrame() });
  };
  // E-54 v1.115: the engine continues the run itself, LIVE_TF_CONTINUE_LEAD_S before the current chunk's end, once its
  // ramp has reached the level (RA-3); a refused continuation ends the run (the current chunk fades out as scheduled)
  autoTimer = setInterval(() => {
    if (stopped) return;
    const nowF = adapter.nowFrame(), c = current;
    const rampEnd = c.envelope ? c.startFrame + c.envelope.rampEndFrame : c.startFrame;
    if (nowF < rampEnd || c.startFrame + c.durationFrames - nowF > LIVE_TF_CONTINUE_LEAD_S * fs) return;
    try { continueNow(); }
    catch (e) { finish('error', String(e?.message ?? e), e?.code ?? 'internal'); }   // worker-ui: the code for its own text
  }, 100);
  autoTimer.unref?.();
  const track = (pb) => pb.done.then((how) => {
    if (how === 'continued' || stopped) return;
    if (how === 'stopped') { pushTf({ endFrame: Math.min(endFrame(), adapter.nowFrame()) }); finish(reason ?? 'stopped'); }
    else finish('ended');
  });
  track(first);

  const session = {
    /** Plain reference for live.subscribe({ layer: 'tf', reference: 'stimulus', stimulus }) — X is recomputed from it. */
    get reference() {
      return { seed: pv.seed, levelDbfsRms: pv.levelDbfsRms, stimulusHpHz: pv.stimulusHpHz, L: program.periodSamples, phaseOffset: pv.phaseOffset,
               startFrame: contentStart, outputStartFrame: first.startFrame, rampEndFrame: first.envelope ? first.startFrame + first.envelope.rampEndFrame : first.startFrame, latencyFrames: Math.round(((info.baseLatencyS ?? 0) + (info.outputLatencyS ?? 0)) * fs),
               endFrame: endFrame(), seams: seams(), out: pv.out };
    },
    get status() { return { running: !stopped, reason, endFrame: endFrame(), chunks: chunks.map((c) => ({ ...c })) }; },
    stop() {
      if (stopped) return;
      reason = 'user';
      current.stop();
      pushTf({ endFrame: Math.min(endFrame(), adapter.nowFrame()) });
      finish('user');
    },
    on(ev, cb) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(cb); return () => listeners.get(ev).delete(cb); },
    /** live.subscribe for this session's TF; Extend/STOP are forwarded to it (endFrame, seams). Returns unsubscribe. */
    subscribeTf(live, opts, cb) {
      const off = live.subscribe({ ...opts, layer: 'tf', reference: 'stimulus', stimulus: session.reference }, cb);
      tfSubs.add(off);
      const un = () => { tfSubs.delete(off); off(); };
      un.update = off.update; un.resetAveraging = off.resetAveraging;
      return un;
    },
  };
  return session;
}

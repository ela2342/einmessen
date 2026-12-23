// US-007 live-TF session, stimulus mode (architecture §14, engine-spec E-50…E-54a). Owns the output side of one live
// TF run: the first chunk (adapter.play with the ladder handle), Extend (adapter.extend with the adapter-issued
// continuation handle — one user action each, CC-3), STOP, and the engine-side INACTIVITY AUTO-STOP (AE, E-54a): without
// keepAlive() for 10 min the session stops by itself (normal stop: 50 ms ramp), after a 'live-stop-warning' event 30 s
// before. keepAlive never extends beyond now + 10 min and never restarts a stopped session (a new explicit start is
// needed). Independent of the gate's dead-man heartbeat (D-014). The live TF never produces takes: nothing here builds
// a Measurement, stores or exports anything.

import { liveTfProgram } from './io/adapter.js';
import { SafetyError } from './io/safety-error.js';

export const LIVE_TF_INACTIVITY_MS = 10 * 60 * 1000;
export const LIVE_TF_WARNING_MS = 30 * 1000;

/**
 * startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz, durationS = 120, seed, inactivityMs (≤ 10 min), warningMs })
 * → session { reference, status, extend({ durationS }), keepAlive(), stop(), on(event, cb), subscribeTf(live, opts, cb) }.
 * Events: 'live-stop-warning' { inMs }, 'chunk' { startFrame, endFrame }, 'stopped' { reason: 'user'|'inactivity'|'ended'|'error' }.
 */
export function startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz = null, durationS = 120, seed,
                              inactivityMs = LIVE_TF_INACTIVITY_MS, warningMs = LIVE_TF_WARNING_MS }) {
  if (typeof levelDbfsRms !== 'number') throw new SafetyError('level-missing', 'live TF: the level is chosen by the user (no default)');
  if (!(inactivityMs > 0 && inactivityMs <= LIVE_TF_INACTIVITY_MS)) throw new SafetyError('program', 'live TF: inactivity limit must be (0, 10 min]');
  const fs = adapter.openInfo?.sampleRate;
  if (!fs) throw new SafetyError('not-open', 'adapter not open');
  const program = liveTfProgram({ out, levelDbfsRms, durationS, seed, sampleRate: fs, stimulusHpHz });
  const first = adapter.play(program, { ladder });                     // governor + ladder (WD-1) + watchdog inside
  const pv = program.provenance, info = adapter.openInfo;
  const listeners = new Map();
  const emit = (ev, x) => { for (const cb of listeners.get(ev) ?? []) { try { cb(x); } catch { /* listeners never block safety */ } } };
  let current = first, stopped = false, reason = null, warnTimer = null, stopTimer = null;
  const chunks = [{ startFrame: first.startFrame, endFrame: first.startFrame + first.durationFrames }];
  const tfSubs = new Set();
  const seams = () => chunks.slice(1).map((c) => c.startFrame);
  const endFrame = () => chunks[chunks.length - 1].endFrame;
  const pushTf = (u) => { for (const off of tfSubs) off.update(u); };

  const finish = (why) => {
    if (stopped) return;
    stopped = true; reason = why;
    clearTimeout(warnTimer); clearTimeout(stopTimer);
    emit('stopped', { reason: why });
  };
  const arm = () => {
    clearTimeout(warnTimer); clearTimeout(stopTimer);
    warnTimer = setTimeout(() => { if (!stopped) emit('live-stop-warning', { inMs: Math.min(warningMs, inactivityMs) }); }, Math.max(0, inactivityMs - warningMs));
    stopTimer = setTimeout(() => { if (!stopped) { current.stop(); pushTf({ endFrame: adapter.nowFrame() }); finish('inactivity'); } }, inactivityMs);
  };
  const track = (pb) => pb.done.then((how) => {
    if (how === 'continued' || stopped) return;
    if (how === 'stopped') { pushTf({ endFrame: Math.min(endFrame(), adapter.nowFrame()) }); finish(reason ?? 'stopped'); }
    else finish('ended');
  });
  track(first);
  arm();

  const session = {
    /** Plain reference for live.subscribe({ layer: 'tf', reference: 'stimulus', stimulus }) — X is recomputed from it. */
    get reference() {
      return { seed: pv.seed, levelDbfsRms: pv.levelDbfsRms, stimulusHpHz: pv.stimulusHpHz, L: program.periodSamples, phaseOffset: pv.phaseOffset,
               startFrame: first.startFrame, latencyFrames: Math.round(((info.baseLatencyS ?? 0) + (info.outputLatencyS ?? 0)) * fs),
               endFrame: endFrame(), seams: seams(), out: pv.out };
    },
    get status() { return { running: !stopped, reason, endFrame: endFrame(), chunks: chunks.map((c) => ({ ...c })) }; },
    /** Extend (one user action; the adapter checks transient activation, handle, timing, CC-4 and the ladder again). */
    extend({ durationS: d } = {}) {
      if (stopped) throw new SafetyError('live-tf-stopped', 'the live-TF session has stopped; start a new one');
      const next = adapter.extend(current.continuation, d === undefined ? {} : { durationS: d });
      current = next;
      chunks.push({ startFrame: next.startFrame, endFrame: next.startFrame + next.durationFrames });
      track(next);
      pushTf({ endFrame: endFrame(), seams: seams() });
      emit('chunk', { startFrame: next.startFrame, endFrame: endFrame() });
      return next;
    },
    /** UI interaction: pushes the inactivity deadline to now + limit (never beyond); no effect once stopped. */
    keepAlive() { if (!stopped) arm(); },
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

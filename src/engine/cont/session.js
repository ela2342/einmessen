// engine-spec §14 (E-100, E-108): the output side of one continuous measurement — the first chunk (adapter.play with the
// ladder handle), the engine's own sample-exact continuations (E-54, as livetf.js: every chunk through the governor, each
// ≤ 120 s, CC-4), and STOP / finish. No time limit and no automatic end: it ends on STOP / finish, any stop (E-14b, the
// gate, a refused continuation) or a device/topology/mic change. The estimator (cont/estimator.js) reads the mic in the
// live worker from session.reference. Nothing here adds a stop, warning, threshold or hold.

import { contProgram, strictPreambleS, MAX_DURATION_S, LIVE_TF_MIN_S } from '../io/adapter.js';
import { SafetyError } from '../io/safety-error.js';

export const CONT_CONTINUE_LEAD_S = 5;                 // the next chunk is scheduled this long before the current one's end
export const CONT_FIRST_CHUNK_MIN_S = CONT_CONTINUE_LEAD_S + 3;

/**
 * startContinuous({ adapter, ladder, plan (buildContPlan, at the confirmed levels), durationS? (first chunk) })
 * → session { reference, status, stop(), on(event, cb), subscribe(live, opts, cb) }.
 * Events: 'chunk' { startFrame, endFrame }, 'stopped' { reason: 'user'|'stopped'|'ended'|'error', code?, message? }.
 */
export function startContinuous({ adapter, ladder, plan, durationS }) {
  if (plan?.kind !== 'cont') throw new SafetyError('program', 'a continuous plan is required');
  const fs = adapter.openInfo?.sampleRate;
  if (!fs) throw new SafetyError('not-open', 'adapter not open');
  if (fs !== plan.sampleRate) throw new SafetyError('sample-rate', `plan at ${plan.sampleRate} Hz, device at ${fs} Hz`);
  const top = Math.max(...plan.channels.map((c) => c.levelDbfsRms));
  const maxA = Math.max(LIVE_TF_MIN_S, Math.floor(MAX_DURATION_S - strictPreambleS(top, fs) - 0.5));
  let d = Math.min(durationS ?? maxA, maxA);
  if (d < CONT_FIRST_CHUNK_MIN_S) d = Math.min(CONT_FIRST_CHUNK_MIN_S, Math.max(maxA, LIVE_TF_MIN_S));
  const first = adapter.play(contProgram({ plan, durationS: d }), { ladder });
  const info = adapter.openInfo, contentStart = first.programStartFrame ?? first.startFrame;
  const listeners = new Map();
  const emit = (ev, x) => { for (const cb of listeners.get(ev) ?? []) { try { cb(x); } catch { /* listeners never block safety */ } } };
  let current = first, stopped = false, reason = null;
  const chunks = [{ startFrame: first.startFrame, endFrame: first.startFrame + first.durationFrames }];
  const subs = new Set();
  const endFrame = () => chunks[chunks.length - 1].endFrame;
  const push = (u) => { for (const off of subs) off.update?.(u); };
  const finish = (why, message, code) => {
    if (stopped) return;
    stopped = true; reason = why; clearInterval(timer);
    emit('stopped', { reason: why, ...(code ? { code } : {}), ...(message ? { message } : {}) });
  };
  const track = (pb) => pb.done.then((how) => {
    if (how === 'continued' || stopped) return;
    if (how === 'stopped') { push({ endFrame: Math.min(endFrame(), adapter.nowFrame()) }); finish(reason ?? 'stopped'); }
    else finish('ended');
  });
  const timer = setInterval(() => {
    if (stopped) return;
    const nowF = adapter.nowFrame(), c = current;
    const rampEnd = c.envelope ? c.startFrame + c.envelope.rampEndFrame : c.startFrame;
    if (nowF < rampEnd || c.startFrame + c.durationFrames - nowF > CONT_CONTINUE_LEAD_S * fs) return;
    try {
      const next = adapter.extend(current.continuation, {});
      current = next;
      chunks.push({ startFrame: next.startFrame, endFrame: next.startFrame + next.durationFrames });
      track(next); push({ endFrame: endFrame() });
      emit('chunk', { startFrame: next.startFrame, endFrame: endFrame() });
    } catch (e) { finish('error', String(e?.message ?? e), e?.code ?? 'internal'); }
  }, 100);
  timer.unref?.();
  track(first);
  const session = {
    /** The estimator's reference: the plan, the frame of content phase 0, the latency lower bound, the current end. */
    get reference() {
      return { plan, startFrame: contentStart, outputStartFrame: first.startFrame,
               latencyFrames: Math.round(((info.baseLatencyS ?? 0) + (info.outputLatencyS ?? 0)) * fs), endFrame: endFrame() };
    },
    get status() { return { running: !stopped, reason, endFrame: endFrame(), chunks: chunks.map((c) => ({ ...c })) }; },
    stop() {
      if (stopped) return;
      reason = 'user';
      current.stop();
      push({ endFrame: Math.min(endFrame(), adapter.nowFrame()) });
      finish('user');
    },
    on(ev, cb) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(cb); return () => listeners.get(ev).delete(cb); },
    /** live.subscribe({ layer: 'cont', reference }) for this session; continuations and STOP are forwarded. */
    subscribe(live, opts, cb) {
      const off = live.subscribe({ ...opts, layer: 'cont', reference: session.reference }, cb);
      subs.add(off);
      const un = () => { subs.delete(off); off(); };
      un.update = off.update; un.resetAveraging = off.resetAveraging;
      return un;
    },
  };
  return session;
}

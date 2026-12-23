// US-007 live-TF session, stimulus mode (architecture §14, engine-spec E-50…E-54a). Owns the output side of one live
// TF run: the first chunk (adapter.play with the ladder handle), Extend (adapter.extend with the adapter-issued
// continuation handle — one user action each, CC-3), STOP, and the engine-side INACTIVITY AUTO-STOP (AE, E-54a): without
// keepAlive() for 10 min the session stops by itself (normal stop: 50 ms ramp), after a 'live-stop-warning' event 30 s
// before. keepAlive never extends beyond now + 10 min and never restarts a stopped session (a new explicit start is
// needed). Independent of the gate's dead-man heartbeat (D-014). The live TF never produces takes: nothing here builds
// a Measurement, stores or exports anything.

import { liveTfProgram, strictPreambleS, MAX_DURATION_S, LIVE_TF_MIN_S } from './io/adapter.js';
import { SafetyError } from './io/safety-error.js';
import { audioMode } from './io/audio-mode.js';

export const LIVE_TF_INACTIVITY_MS = 10 * 60 * 1000;
export const LIVE_TF_WARNING_MS = 30 * 1000;

export const LIVE_IDLE_TEST_MIN_S = 5;

/**
 * QE test lever (team-lead 2026-12-23): `?liveIdleS=<5…600>` lowers the inactivity limit ONLY when the page runs with
 * audio=sim; in live (or off/node) mode it is ignored. Pure (testable): returns seconds or null.
 */
export function liveIdleFromSearch(search, mode) {
  if (mode !== 'sim' || typeof search !== 'string') return null;
  let v;
  try { v = new URLSearchParams(search.split('#')[0].replace(/^\?/, '')).getAll('liveIdleS'); } catch { return null; }
  if (v.length !== 1 || !/^\d+$/.test(v[0])) return null;
  const s = Number(v[0]);
  return s >= LIVE_IDLE_TEST_MIN_S && s <= LIVE_TF_INACTIVITY_MS / 1000 ? s : null;
}
const BOOT_IDLE_S = liveIdleFromSearch(globalThis.location?.search ?? '', audioMode());

/**
 * startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz, durationS, seed, inactivityMs, warningMs }) — the last two
 * only for the sim adapter (≤ 10 min; default ?liveIdleS= under audio=sim, else 10 min / 30 s)
 * → session { reference, status, extend({ durationS }), keepAlive(), stop(), on(event, cb), subscribeTf(live, opts, cb) }.
 * Events: 'live-stop-warning' { inMs }, 'chunk' { startFrame, endFrame }, 'stopped' { reason: 'user'|'inactivity'|'ended'|'error' }.
 */
export function startLiveTf({ adapter, ladder, out, levelDbfsRms, stimulusHpHz = null, durationS, seed, inactivityMs, warningMs }) {
  // a shorter limit is a SIM-only test lever (?liveIdleS= or the explicit option); a real (webaudio) adapter always
  // gets the AE limit, whatever is passed
  if (adapter?.kind !== 'sim') { inactivityMs = LIVE_TF_INACTIVITY_MS; warningMs = LIVE_TF_WARNING_MS; }
  else {
    inactivityMs ??= BOOT_IDLE_S !== null ? BOOT_IDLE_S * 1000 : LIVE_TF_INACTIVITY_MS;
    warningMs ??= Math.min(LIVE_TF_WARNING_MS, inactivityMs / 2);
  }
  if (typeof levelDbfsRms !== 'number') throw new SafetyError('level-missing', 'live TF: the level is chosen by the user (no default)');
  if (!(inactivityMs > 0 && inactivityMs <= LIVE_TF_INACTIVITY_MS)) throw new SafetyError('program', 'live TF: inactivity limit must be (0, 10 min]');
  const fs = adapter.openInfo?.sampleRate;
  if (!fs) throw new SafetyError('not-open', 'adapter not open');
  // E-70 / CC-4: chunk A's ramp preamble (from −50 dBFS under strictRamp) counts to the 120 s schedule ahead → A is at
  // most 120 s − the strict preamble (whole seconds; shorter is always safe, Extend continues it); the TF frames count
  // only after the ramp (reference.startFrame)
  const maxA = Math.max(LIVE_TF_MIN_S, Math.floor(MAX_DURATION_S - strictPreambleS(levelDbfsRms, fs) - 0.5));
  if (durationS === undefined || (typeof durationS === 'number' && durationS <= MAX_DURATION_S)) durationS = Math.min(durationS ?? maxA, maxA);   // > 120 s: refused below
  const program = liveTfProgram({ out, levelDbfsRms, durationS, seed, sampleRate: fs, stimulusHpHz });
  const first = adapter.play(program, { ladder });                     // governor + ladder (WD-1) + watchdog inside
  const pv = program.provenance, info = adapter.openInfo;
  const contentStart = first.programStartFrame ?? first.startFrame;    // after the preamble: phase = phaseOffset here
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
               startFrame: contentStart, outputStartFrame: first.startFrame, rampEndFrame: first.envelope ? first.startFrame + first.envelope.rampEndFrame : first.startFrame, latencyFrames: Math.round(((info.baseLatencyS ?? 0) + (info.outputLatencyS ?? 0)) * fs),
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

// engine-spec §14 (E-100, E-108): the output side of one continuous measurement — the first chunk (adapter.play with the
// ladder handle), the engine's own sample-exact continuations (E-54, as livetf.js: every chunk through the governor, each
// ≤ 120 s, CC-4), and STOP / finish. No time limit and no automatic end: it ends on STOP / finish, any stop (E-14b, the
// gate, a refused continuation) or a device/topology/mic change. The estimator (cont/estimator.js) reads the mic in the
// live worker from session.reference. Nothing here adds a stop, warning, threshold or hold.

import { contProgram, strictPreambleS, MAX_DURATION_S, LIVE_TF_MIN_S } from '../io/adapter.js';
import { SafetyError } from '../io/safety-error.js';
import { CAPTURE_LEAD_S } from '../io/gate-constants.js';
import { measurementPlanOfCont } from './take.js';
import { ladderSummary } from '../ladder.js';
import { buildContPlan } from './stimulus.js';
import { measurementSummary } from '../measurement-summary.js';
import { tEvent } from '../telemetry-bus.js';

/**
 * The continuous plan at the ladder's confirmed levels (worker-ui: the UI never computes levels). outs: the outputs in
 * measurement order, numbers or { out, driverId? }. Per output: the ladder's kind and stimulus HP, its confirmed level,
 * and — several outputs together — at most what a headroom-limited joint step confirmed for them (contParts' rule), so
 * the governor and the ladder check accept it. → buildContPlan(...) | throws 'ladder-untrusted' without a run handle.
 */
export function contPlanFromLadder(handle, outs, { tPreS } = {}) {
  const sum = ladderSummary(handle);
  if (!sum) throw new SafetyError('ladder-untrusted', 'a continuous plan needs a finished level ladder (run handle)');
  const list = outs.map((o) => (typeof o === 'number' ? { out: o } : o));
  const channels = list.map(({ out, driverId }) => {
    const c = sum.channels[out];
    if (!c || typeof c.confirmedDbfs !== 'number') throw new SafetyError('ladder-stale', `output ${out + 1} has no confirmed level from the ladder`);
    let lv = c.confirmedDbfs;
    if (list.length > 1) for (const st of sum.sets) if (st.limitedBy && list.every((q) => st.outs.includes(q.out)) && Number.isFinite(st.levels[out])) lv = Math.min(lv, st.levels[out]);
    return { out, kind: c.kind, levelDbfsRms: lv, stimulusHpHz: c.stimulusHpHz ?? null, ...(driverId ? { driverId } : {}) };
  });
  return buildContPlan({ channels, sampleRate: sum.sampleRate, ...(tPreS !== undefined ? { tPreS } : {}) });
}

/** The stored take's recorder: consecutive capture windows of this length, assembled in the engine worker. */
export const CONT_RECORD_WINDOW_S = 2;
export const CONT_RECORD_TAIL_S = 0.2;               // recorded after the output's end (the room's tail, as a post-roll)

export const CONT_CONTINUE_LEAD_S = 5;                 // the next chunk is scheduled this long before the current one's end
export const CONT_FIRST_CHUNK_MIN_S = CONT_CONTINUE_LEAD_S + 3;

/**
 * startContinuous({ adapter, ladder, plan (buildContPlan, at the confirmed levels), durationS? (first chunk),
 *   record?: { client, tPrerollS = 0.5, roles?, timingRefOut?, driverIds? } })
 * → session { reference, status, stop(), finish(meta?) (with record), on(event, cb), subscribe(live, opts, cb) }.
 * record: the take is recorded (pre-roll + the whole take + a 0.2 s tail) in consecutive capture windows the engine worker
 * assembles; finish() fades the output out (as STOP) and analyses the take (E-105, architecture §3.3a) → a Measurement.
 * stop() discards.
 * Events: 'chunk' { startFrame, endFrame }, 'stopped' { reason: 'user'|'stopped'|'ended'|'error', code?, message? }.
 */
/**
 * BUG-095/147 (team-lead: the LoAF catch, a 163 ms task at the Continuous start, engine and UI in one task): the
 * synchronous start's own duration as the 'cont-start' telemetry event { ok, code, outs, ms } (as cont-prepare's ms), so a
 * profile run splits that task into the engine's share and the caller's. Diagnostics only: the start itself is unchanged.
 */
export function startContinuous(args) {
  const t0 = globalThis.performance?.now?.() ?? Date.now();
  const report = (ok, code) => { try { tEvent('cont-start', { ok, code, outs: Array.isArray(args?.plan?.channels) ? args.plan.channels.map((c) => c.out) : null, ms: (globalThis.performance?.now?.() ?? Date.now()) - t0 }); } catch { /* telemetry off */ } };
  let s;
  try { s = startContinuousSync(args); } catch (e) { report(false, e?.code ?? 'internal'); throw e; }
  report(true, null);
  return s;
}

function startContinuousSync({ adapter, ladder, plan, durationS, record = null }) {
  if (plan?.kind !== 'cont') throw new SafetyError('program', 'a continuous plan is required');
  const fs = adapter.openInfo?.sampleRate;
  if (!fs) throw new SafetyError('not-open', 'adapter not open');
  if (fs !== plan.sampleRate) throw new SafetyError('sample-rate', `plan at ${plan.sampleRate} Hz, device at ${fs} Hz`);
  const top = Math.max(...plan.channels.map((c) => c.levelDbfsRms));
  const maxA = Math.max(LIVE_TF_MIN_S, Math.floor(MAX_DURATION_S - strictPreambleS(top, fs) - 0.5));
  let d = Math.min(durationS ?? maxA, maxA);
  if (d < CONT_FIRST_CHUNK_MIN_S) d = Math.min(CONT_FIRST_CHUNK_MIN_S, Math.max(maxA, LIVE_TF_MIN_S));
  const rec = record ? { P0: Math.round((record.tPrerollS ?? 0.5) * fs), windows: [], failed: null } : null;
  // with a recorder the start is chosen here: the pre-roll's first frame must still be ≥ CAPTURE_LEAD_S ahead (D1)
  const f0 = rec ? adapter.nowFrame() + Math.round(CAPTURE_LEAD_S * fs) + rec.P0 : undefined;
  const W = Math.round(CONT_RECORD_WINDOW_S * fs);
  const addWindow = () => {
    const i = rec.windows.length, start = f0 - rec.P0 + i * W, { port1, port2 } = new MessageChannel();
    const w = { start, frames: W, samples: null };
    w.p = record.client.capture(start, W, port1).then((r) => { w.samples = r.samples; }, (e) => { if (e?.code !== 'aborted') rec.failed ??= e; });
    w.cap = adapter.capture(start, W, port2, { throughStop: true });   // finish() fades the output; the recorder records the tail
    rec.windows.push(w);
  };
  if (rec) { addWindow(); addWindow(); }                               // the next window is always registered ahead
  let first;
  try { first = adapter.play(contProgram({ plan, durationS: d }), { ladder, ...(f0 !== undefined ? { startFrame: f0 } : {}) }); }
  catch (e) { if (rec) for (const w of rec.windows) { try { w.cap?.end?.(); } catch { /* ended */ } } throw e; }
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
    if (rec && !rec.closed) {                                           // keep one capture window registered ahead
      const lastW = rec.windows[rec.windows.length - 1];
      if (adapter.nowFrame() >= lastW.start - W / 2) addWindow();
    }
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
  const closeRecorder = () => { rec.closed = true; for (const w of rec.windows) { try { w.cap?.end?.(); } catch { /* ended */ } } };
  async function finishTake(meta, st) {
    if (!rec) throw new SafetyError('program', 'this continuous session was started without a recorder');
    st.stage = 'windows';
    const endF = Math.min(endFrame(), adapter.nowFrame() + Math.round(0.05 * fs));
    if (!stopped) { reason = 'finished'; current.stop(); push({ endFrame: endF }); finish('finished'); }
    const recEnd = endF + Math.round(CONT_RECORD_TAIL_S * fs), r0 = f0 - rec.P0;
    while (rec.windows[rec.windows.length - 1].start + W < recEnd) addWindow();
    rec.closed = true;
    const need = rec.windows.filter((w) => w.start < recEnd);
    for (const w of rec.windows.filter((x) => x.start >= recEnd)) { try { w.cap?.end?.(); } catch { /* ended */ } }
    // the last window completes ≤ 2 s (one window) after the tail; never wait forever (worker-ui's page run: finish()
    // hung): past the bound, finish rejects with the windows that never arrived (a 'capture-gap', not a silent hang)
    const boundMs = Math.max(0, (need[need.length - 1].start + W - adapter.nowFrame()) / fs * 1000) / (adapter.speed ?? 1) + 10000;
    let timer;
    const timedOut = await Promise.race([Promise.all(need.map((w) => w.p)).then(() => false), new Promise((r) => { timer = setTimeout(() => r(true), boundMs); })]);
    clearTimeout(timer);
    if (timedOut) {
      const missing = need.filter((w) => !w.samples).map((w) => `${((w.start - r0) / fs).toFixed(1)} s`);
      throw Object.assign(new Error(`the take's recording didn't complete: ${missing.length} capture window(s) never arrived (at ${missing.join(', ')} into the recording)`), { code: 'capture-gap' });
    }
    if (rec.failed) throw rec.failed;
    if (need.some((w) => !w.samples)) throw Object.assign(new Error('the take\'s recording is incomplete'), { code: 'capture-gap' });
    st.stage = 'recording';
    const n = recEnd - r0, recording = new Float32Array(n);
    for (const w of need) if (w.samples) recording.set(w.samples.subarray(0, Math.min(w.samples.length, n - (w.start - r0))), w.start - r0);
    // the take's content (stimulus phase 0) starts at contentStart (after any governor preamble): that is the pre-roll's end
    const mplan = measurementPlanOfCont(plan, { tPrerollS: (contentStart - r0) / fs, roles: record.roles, timingRefOut: record.timingRefOut, driverIds: record.driverIds });
    st.stage = 'analyse';
    let parts = null;                                                  // worker-live (×4): the summary's heavy parts come from the worker
    // D-064 §16.3: the cap and overrides the take was checked under (its first chunk; a grant needs silence)
    const fullMeta = { capDbfsRms: first.capDbfsRms ?? adapter.governor.effectiveCapDbfs(), policyKind: adapter.governor.policy.kind, ...meta, overrides: [...(first.overrides ?? [])] };
    const m = await record.client.analyse(recording, mplan, { meta: fullMeta, onProgress: (p) => { if (p?.type === 'measurement-summary-parts') parts = p.parts; } });
    // diagnostics for defect reports (worker-live: continuous takes emitted none), as measure.js does for block takes:
    // one small summary per finished analysis, never shown; telemetry never affects the take
    try { tEvent('measurement-summary', measurementSummary(m, { take: meta.take ?? null, parts })); } catch { /* telemetry off */ }
    return m;
  }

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
      if (rec) closeRecorder();                                         // STOP discards the take
    },
    /**
     * Finish the take (E-105): the output fades out as on STOP, the recorder runs CONT_RECORD_TAIL_S past it, and the
     * recording (pre-roll, the take, the tail) is analysed in the engine client → Promise<Measurement> (plan.method 'cont').
     */
    async finish(meta = {}) {
      // the silent Finish defect (gate 52101407276: finish() rejected, the reason never reached anyone): ONE 'cont-finish'
      // telemetry event per finish — ok, or the error's code and message and the stage it failed in. Diagnostics only.
      const t0 = globalThis.performance?.now?.() ?? Date.now(), st = { stage: 'start' };
      const report = (x) => { try { tEvent('cont-finish', { ...x, stage: st.stage, ms: (globalThis.performance?.now?.() ?? Date.now()) - t0 }); } catch { /* telemetry off */ } };
      try {
        const m = await finishTake(meta, st);
        st.stage = 'done'; report({ ok: true, code: null, message: null, status: m?.status ?? null });
        return m;
      } catch (e) { report({ ok: false, code: e?.code ?? 'internal', message: String(e?.message ?? e).slice(0, 300), status: null }); throw e; }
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

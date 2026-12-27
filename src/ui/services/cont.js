// ux-spec v1.200–v1.205 §10.3.6 (D-070, US-032; engine-spec §14, architecture §3.3a): the continuous take. All outputs play
// at once until the user finishes the take; the live per-output feed (E-107, one event per hop) is drawn from the latest
// event at the frame rate (state/cont.js latestPerFrame). No timer, no automatic end, no new stop, warning, threshold,
// hold or refusal (E-108): the safety layers are the existing ones (governor, watchdog, gate, STOP). Finish → the stored
// take (plan.method 'cont') goes to the result card like every take; STOP / Esc discards it.
// Engine API (worker-engine, engine-cont a91a37b): buildContPlan({ channels: [{ out, kind, levelDbfsRms, stimulusHpHz, driverId }],
// sampleRate }), startContinuous({ adapter, ladder, plan, durationS, record: { client, roles, timingRefOut, driverIds } }),
// session.finish(meta) → Measurement (plan.method 'cont'), session.stop() discards, session.subscribe(live, opts, cb).
import { safetyCodeText } from './audio.js';
import { confirmedFromSummary } from './ladder.js';
import { latestPerFrame, CONT_DEFAULT_AVERAGING, CONT_AVERAGING_CHOICES, loopSeconds } from '../state/cont.js';

export const CONT_FIRST_CHUNK_S = 120;
const ENGINE_MISSING = "The continuous measurement isn't available in this engine. Reload the page (Shift+Reload); if it stays, the banner above says why.";

export function createContService({ store, audio, getEngine, getLadder, getLive, getClient = () => null, measure = null, raf, caf }) {
  let sess = null, handle = null, feedOff = null, offs = [], latch = null, last = null;
  const listeners = new Set();
  const get = () => store.get();
  const setC = (fn) => store.set((s) => ({ ...s, cont: fn(s.cont || { phase: 'idle', averaging: CONT_DEFAULT_AVERAGING }) }));
  const publish = (ev) => { last = ev; for (const fn of listeners) { try { fn(ev); } catch { /* display only */ } } };
  const outsOf = () => (get().session?.setup?.channels || []).map((c) => c.out);

  /** Why a start isn't possible now (null = ok): the measurement rules (audio, safety, ladder), nothing new. */
  function blockReason(outs = outsOf()) {
    const why = audio.blockReason({ outs, kind: 'measure' });
    if (why) return why;
    const lad = getLadder ? getLadder() : null;
    if (!lad || !lad.handle || lad.invalidatedBy) return 'Run the level ladder first (Setup → Safety & level).';
    if (!getLive || !getLive()) return 'The live analyser isn’t running (open audio first).';
    return null;
  }

  /**
   * The plan at the level the user set (level + trim), never above what the ladder confirmed for that output when all play
   * together (confirmedFromSummary: own level and every joint set, BUG-125). The governor checks it again and refuses
   * anything above; nothing here raises a level.
   */
  async function planFor(eng, outs) {
    const lad = getLadder(), setup = get().session.setup;
    const conf = confirmedFromSummary(lad.summary || (eng.ladderSummary ? eng.ladderSummary(lad.handle) : null));
    const channels = setup.channels.filter((c) => outs.includes(c.out)).map((c) => {
      const eff = setup.levelDbfsRms + Math.max(-20, Math.min(0, c.trimDb || 0));
      const top = conf && Number.isFinite(conf.confirmed?.[c.out]) ? conf.confirmed[c.out] : null;
      return { out: c.out, kind: c.kind, levelDbfsRms: top === null ? eff : Math.min(eff, top), stimulusHpHz: c.stimulusHpHz ?? null, ...(c.driverId ? { driverId: c.driverId } : {}) };
    });
    const sampleRate = audio.adapter.raw.openInfo?.sampleRate || 48000;
    // BUG-095 (×4: a 265 ms start-click task): the sequence and its shape checks are built in the engine worker first; the
    // same plan as buildContPlan (bounded, falls back to the main thread); the click's synchronous start then does no FFT
    return typeof eng.prepareContinuous === 'function' ? eng.prepareContinuous({ client: await getClient(), channels, sampleRate }) : eng.buildContPlan({ channels, sampleRate });
  }

  async function start(positionId) {
    const outs = outsOf();
    const why = blockReason(outs);
    if (why) return { ok: false, reason: why };
    if (sess) return { ok: false, reason: '✕ Not started: a continuous take is already running. Finish it, or press STOP to end it.' };
    const gen = audio.stopGeneration;   // a STOP while the start is being prepared cancels it (the existing rule, as the live TF)
    // BUG-141: the live view (and its plot) is laid out while the take is prepared, before any sound; any early return
    // below goes back to idle
    publish(null);   // QE + gate 52051864738: cleared before the live view appears, so its very first frame reads 0 loops
    setC((c) => ({ ...c, phase: 'preparing', positionId, startedAt: null, stopReason: null, stopWhere: null, stopMessage: null }));
    let r;
    // a rejection on the way (engine load, the client, keeping a pending take) is a refusal with its reason, never a
    // live view stuck in 'preparing' (AD review of the QE harness, team-lead 2026-12-27)
    try { r = await startPrepared(positionId, outs, gen); }
    catch (e) { r = { ok: false, reason: (e && (safetyCodeText(e.code, e) || e.message)) || 'Not started: the engine gave no reason.', ...(e && e.code ? { code: e.code } : {}) }; }
    if (!r.ok) setC((c) => (c.phase === 'preparing' ? { ...c, phase: 'idle' } : c));
    return r;
  }

  async function startPrepared(positionId, outs, gen) {
    const pend = get().measure?.phase === 'review' ? get().measure.pendingResult : null;
    if (pend && measure && measure.keep) await measure.keep({ pendingHint: true });   // v1.192: a pending take never blocks
    const eng = await getEngine();
    if (!eng || typeof eng.startContinuous !== 'function' || typeof eng.buildContPlan !== 'function') return { ok: false, reason: ENGINE_MISSING };
    let plan;
    try { plan = await planFor(eng, outs); } catch (e) { return { ok: false, reason: safetyCodeText(e.code, e) || e.message, code: e.code }; }
    if (!plan) return { ok: false, reason: ENGINE_MISSING };
    const setup = get().session.setup;   // the last await (the client) comes before the re-checks below
    const record = { client: await getClient(), roles: Object.fromEntries(setup.channels.filter((c) => outs.includes(c.out)).map((c) => [c.out, c.role])),
      timingRefOut: setup.timingRefOut ?? setup.channels.find((c) => c.kind === 'main')?.out ?? outs[0],
      driverIds: Object.fromEntries(setup.channels.filter((c) => outs.includes(c.out) && c.driverId).map((c) => [c.out, c.driverId])) };
    // from here to startContinuous nothing awaits (AD): the re-checks hold when the take starts
    if (gen !== undefined && gen !== audio.stopGeneration) return { ok: false, reason: 'Stopped before it started.' };
    const again = blockReason(outs);   // the same start rules, re-checked after the asynchronous preparation
    if (again) return { ok: false, reason: again };
    if (sess) return { ok: false, reason: '✕ Not started: a continuous take is already running. Finish it, or press STOP to end it.' };
    try { sess = eng.startContinuous({ adapter: audio.adapter.raw, ladder: getLadder().handle, plan, durationS: CONT_FIRST_CHUNK_S, record }); }
    catch (e) { sess = null; return { ok: false, reason: safetyCodeText(e.code, e) || e.message, code: e.code }; }
    const my = sess;
    // AD (set3): a refusal always means nothing plays. A throw after startContinuous (beginExternal, the subscription, …)
    // stops the engine take and tears down before it is reported as not started
    try {
      const names = new Map(get().session.setup.channels.map((c) => [c.out, c.name]));
      const top = Math.max(...plan.channels.map((c) => c.levelDbfsRms));
      // the band shows the elapsed time only (open-ended); the backstop follows each engine-continued part
      handle = audio.beginExternal({ kind: 'cont', label: `Measure ${positionId} · continuous · ${outs.map((o) => names.get(o) || o + 1).join(' ')}`, outs, levelDbfs: top,
        durationS: CONT_FIRST_CHUNK_S, outputEndsS: CONT_FIRST_CHUNK_S + 0.5, openEnded: true }, () => { my.stop(); });
      publish(null);   // QE: a new take never shows the previous take's feed (loops, curves, Q10) for a moment
      setC((c) => ({ ...c, phase: 'running', positionId, startedAt: Date.now(), loopS: loopSeconds(plan), stopReason: null, stopMessage: null }));
      latch = latestPerFrame((ev) => { if (sess === my) publish(ev); }, { ...(raf ? { raf } : {}), ...(caf ? { caf } : {}) });
      offs = [my.on('chunk', (x) => onChunk(my, x)), my.on('stopped', (x) => ended(my, x))];
      feedOff = my.subscribe(getLive(), { averaging: get().cont?.averaging ?? CONT_DEFAULT_AVERAGING }, (ev) => latch && latch.push(ev));
    } catch (e) {
      try { my.stop(); } catch { /* already gone */ }
      teardown(); sess = null; publish(null);
      setC((c) => ({ ...c, phase: 'idle', stopReason: null, stopWhere: null, stopMessage: null }));   // the refusal line says why
      throw e;   // start() turns it into the refusal with its reason
    }
    return { ok: true };
  }

  function onChunk(my, { endFrame }) {
    if (sess !== my || !handle || !handle.active()) return;
    const raw = audio.adapter && audio.adapter.raw, fs = raw && raw.openInfo ? raw.openInfo.sampleRate : null, now = raw && raw.nowFrame ? raw.nowFrame() : null;
    if (!fs || !Number.isFinite(now) || !Number.isFinite(endFrame)) return;
    const endS = Math.max(0, (endFrame - now) / fs);
    handle.extendTo(endS + 0.5, (Date.now() - (get().cont?.startedAt || Date.now())) / 1000 + endS);
  }

  function teardown() {
    for (const off of offs) off(); offs = [];
    if (feedOff) { feedOff(); feedOff = null; }
    if (latch) { latch.cancel(); latch = null; }
    if (handle && handle.active()) handle.end();
    handle = null;
  }

  // the take ended without Finish (STOP, a safety stop, a refused continuation): discarded, nothing stored
  function ended(my, x) {
    if (sess !== my || my.finishing) return;
    teardown(); sess = null;
    setC((c) => ({ ...c, phase: 'idle', stopReason: x?.reason ?? 'stopped', stopWhere: 'running', stopMessage: x?.reason === 'error' ? (x.code ? safetyCodeText(x.code, x) || x.message : x.message) || null : null }));
  }

  /** ■ Finish take: the output fades out, the recorded take is analysed and goes to the result card (never refused). */
  async function finish() {
    if (!sess || typeof sess.finish !== 'function') return { ok: false, reason: ENGINE_MISSING };
    const my = sess, pid = get().cont?.positionId;
    my.finishing = true;
    setC((c) => ({ ...c, phase: 'analysing' }));
    let m;
    try { m = await my.finish({ positionId: pid }); }
    catch (e) { teardown(); sess = null; setC((c) => ({ ...c, phase: 'idle', stopReason: 'error', stopWhere: 'finish', stopMessage: safetyCodeText(e.code, e) || e.message || null })); return { ok: false, reason: e.message }; }
    teardown(); sess = null;
    setC((c) => ({ ...c, phase: 'idle', stopReason: 'finished' }));
    if (m && measure && measure.toReview) measure.toReview({ ...m, positionId: m.positionId || pid });
    return { ok: true, measurement: m };
  }

  function stop() { if (sess) sess.stop(); }
  function setAveraging(v) {
    if (!CONT_AVERAGING_CHOICES.includes(v)) return;
    setC((c) => ({ ...c, averaging: v }));
    if (feedOff && feedOff.update) feedOff.update({ averaging: v });
  }
  function resetAveraging() { if (feedOff && feedOff.resetAveraging) feedOff.resetAveraging(); }

  return { start, finish, stop, blockReason, setAveraging, resetAveraging, latest: () => last,
    onFeed: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, running: () => !!sess };
}

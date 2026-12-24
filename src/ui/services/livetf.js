// US-007 Live TF (ux-spec §13, architecture §14, engine startLiveTf). One driver, periodic pink, ≤ 120 s per program,
// "+120 s" continues seamlessly, the engine auto-stops after 10 min without interaction (warning 30 s before).
//
// AD §24 — binding UI rules (tests: tests/unit/ui/livetf.test.js):
//   EX-1  extend() is called ONLY from the explicit "+120 s" button handler. The browser's transient activation counts for
//         any click, so nothing else (no other handler, no timer, no keyboard shortcut) may call it. In this module that
//         is enforced by `extendFromButton(evt)`, which requires the trusted click event of that button.
//   EX-2  keepAlive() is called ONLY on deliberate user actions (clicks/changes on the live controls, the "Keep running"
//         button). Never from mouse movement, scroll, hover or timers, or the 10-min auto-stop is defeated.
// The live TF never produces takes: nothing here builds a Measurement, stores or exports anything.
import { safetyCodeText } from './audio.js';   // D-056 (b) texts (ux-spec §5.6)

export const LIVE_TF_DEFAULT_S = 120;

export function createLiveTfService({ store, audio, getEngine, getLadder, getLive, inactivityMs, warningMs }) {   // inactivityMs/warningMs: test hooks (engine default 10 min / 30 s)
  let sess = null, handle = null, tfOff = null, offs = [];
  const listeners = new Set();   // latest TF event → dock/dashboard/Measure (outside the store: ~1 update per 1.4 s frame)
  let last = null;
  const get = () => store.get();
  const setL = (fn) => store.set((s) => ({ ...s, liveTf: fn(s.liveTf || { phase: 'idle' }) }));
  const publish = (ev) => { last = ev; for (const fn of listeners) { try { fn(ev); } catch { /* display only */ } } };

  function opts() {
    const l = get().liveTf || {};
    return { averaging: l.averaging ?? 4, smoothing: l.smoothing ?? 'live', delayMs: l.frozenDelayMs ?? null };
  }

  /** Why a start isn't possible (null = ok): audio, safety, ladder, one output at a time. */
  function blockReason(out) {
    const why = audio.blockReason({ outs: [out], kind: 'liveTf' });
    if (why) return why;
    const lad = getLadder ? getLadder() : null;
    if (!lad || !lad.handle || lad.invalidatedBy) return 'Run the level ladder first (Setup → Safety & level).';
    if (!getLive || !getLive()) return 'The live analyser isn’t running (open audio first).';
    return null;
  }

  async function start(out) {
    const why = blockReason(out);
    if (why) return { ok: false, reason: why };
    const eng = await getEngine();
    if (!eng || !eng.startLiveTf) return { ok: false, reason: "The live TF engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." };
    const s = get().session, ch = s.setup.channels.find((c) => c.out === out);
    const level = s.setup.levelDbfsRms + (ch?.trimDb || 0);
    if (audio.needsAttestation && audio.needsAttestation(level)) {   // D-056 (b): a sync start above −35 pulls the GO right before
      const gen = audio.stopGeneration;
      await audio.prepareAttestation(level);
      if (gen !== audio.stopGeneration) return { ok: false, reason: 'Stopped before it started.' };
      const again = blockReason(out);
      if (again) return { ok: false, reason: again };
    }
    try {
      sess = eng.startLiveTf({ adapter: audio.adapter.raw, ladder: getLadder().handle, out, levelDbfsRms: level,
        stimulusHpHz: ch && ch.stimulusHpHz != null ? ch.stimulusHpHz : null, durationS: LIVE_TF_DEFAULT_S,
        ...(inactivityMs ? { inactivityMs } : {}), ...(warningMs ? { warningMs } : {}) });
    } catch (e) { if (audio.useChainCheck) audio.useChainCheck(level); return { ok: false, reason: safetyCodeText(e.code, e) || e.message, code: e.code }; }
    if (audio.useChainCheck) audio.useChainCheck(level);   // D-056 (b): used by this start
    const my = sess;
    handle = audio.beginExternal({ kind: 'liveTf', label: `Live TF ${ch ? ch.name : out + 1}`, outs: [out], levelDbfs: level,
      durationS: LIVE_TF_DEFAULT_S, outputEndsS: LIVE_TF_DEFAULT_S + 0.5 }, (why) => { if (why === 'level-change') my.stopCause = why; my.stop(); });
    // UX L4: the counter counts frames = stimulus periods (L / fs ≈ 1.4 s), not engine updates (hop < period)
    const periodS = (my.reference?.L || 65536) / (audio.adapter.raw.openInfo?.sampleRate || 48000);
    setL((l) => ({ ...l, phase: 'running', out, startedAt: Date.now(), endsAt: Date.now() + LIVE_TF_DEFAULT_S * 1000, periodS, warning: null, stopReason: null, frozenDelayMs: null }));
    offs = [
      my.on('live-stop-warning', (x) => setL((l) => ({ ...l, warning: { at: Date.now(), inMs: x.inMs } }))),
      my.on('stopped', (x) => finish(my, x.reason)),
    ];
    tfOff = my.subscribeTf(getLive(), opts(), (ev) => { if (sess === my) publish(ev); });
    return { ok: true };
  }

  function finish(my, reason) {
    if (sess !== my) return;
    for (const off of offs) off(); offs = [];
    if (tfOff) { tfOff(); tfOff = null; }
    if (handle && handle.active()) handle.end();
    handle = null; sess = null;
    // QE: a level/trim change stops the live TF (§13.3); say so, with the new level, like the level check does
    const why = my.stopCause === 'level-change' ? 'level-change' : reason;
    const s = get().session, ch = s && s.setup.channels.find((c) => c.out === get().liveTf.out);
    const newLevel = why === 'level-change' && s ? s.setup.levelDbfsRms + (ch ? ch.trimDb || 0 : 0) : null;
    setL((l) => ({ ...l, phase: 'idle', stopReason: why, stopLevelDbfs: newLevel, warning: null }));
  }

  /**
   * EX-1: the ONLY path to extend(). Must be called synchronously from the "+120 s" button's own click handler with
   * its trusted event (the adapter also checks the transient user activation, CC-3).
   */
  function extendFromButton(evt) {
    if (!evt || evt.type !== 'click' || evt.isTrusted === false) return { ok: false, reason: 'Extend needs a click on +120 s.' };
    if (!sess) return { ok: false, reason: 'The live TF isn’t running.' };
    const doExtend = () => {
      try {
        const next = sess.extend();
        const fs = audio.adapter.raw.openInfo.sampleRate;
        const endS = (sess.status.endFrame - audio.adapter.raw.nowFrame()) / fs;
        if (handle) handle.extendTo(endS + 0.5, (Date.now() - get().liveTf.startedAt) / 1000 + endS);
        setL((l) => ({ ...l, endsAt: Date.now() + endS * 1000 }));
        sess.keepAlive();   // the click on +120 s is a deliberate action (EX-2)
        if (audio.useChainCheck) audio.useChainCheck(level);
        return { ok: true, next };
      } catch (e) { if (audio.useChainCheck) audio.useChainCheck(level); return { ok: false, reason: safetyCodeText(e.code, e) || e.message, code: e.code }; }
    };
    // D-056 (b): each +120 s above −35 is a new start: pull the chain-check GO first (then a Promise of the result)
    const s = get().session, ch = s && s.setup.channels.find((c) => c.out === get().liveTf.out);
    const level = s ? s.setup.levelDbfsRms + (ch?.trimDb || 0) : null;
    if (audio.needsAttestation && audio.needsAttestation(level)) {
      const my = sess, gen = audio.stopGeneration;
      return audio.prepareAttestation(level).then(() => (sess === my && gen === audio.stopGeneration ? doExtend() : { ok: false, reason: 'The live TF stopped meanwhile.' }));
    }
    return doExtend();
  }

  /** EX-2: deliberate user actions only (wired to clicks/changes of the live controls and "Keep running"). */
  function userAction() { if (sess) { sess.keepAlive(); setL((l) => (l.warning ? { ...l, warning: null } : l)); } }

  // averaging is a construction option of the tf layer: a change re-subscribes (which restarts the averaging, as a reset)
  function setAveraging(v) {
    userAction(); setL((l) => ({ ...l, averaging: v }));
    if (sess && tfOff) { const my = sess; tfOff(); tfOff = my.subscribeTf(getLive(), opts(), (ev) => { if (sess === my) publish(ev); }); }
  }
  function resetAveraging() { userAction(); if (tfOff && tfOff.resetAveraging) tfOff.resetAveraging(); }
  function setSmoothing(v) { userAction(); setL((l) => ({ ...l, smoothing: v })); if (tfOff) tfOff.update({ smoothing: v }); }
  function freezeDelay(ms) { userAction(); setL((l) => ({ ...l, frozenDelayMs: ms })); if (tfOff) tfOff.update({ delayMs: ms }); }
  function stop() { if (sess) sess.stop(); }

  return {
    start, stop, blockReason, extendFromButton, userAction, setAveraging, resetAveraging, setSmoothing, freezeDelay,
    latest: () => last,
    onTf: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    running: () => !!sess,
  };
}

// US-007 Live TF (ux-spec §13.3, architecture §14, engine startLiveTf E-54 v1.115). One driver, periodic pink. It runs until
// the user stops it (or STOP): the engine continues it seamlessly on its own, each part checked by the governor ('chunk'
// events; the band's backstop follows them). No inactivity stop, no Extend click (owner 2026-12-25).
// The live TF never produces takes: nothing here builds a Measurement, stores or exports anything.
import { safetyCodeText } from './audio.js';   // D-056 (b) texts (ux-spec §5.6)

export const LIVE_TF_DEFAULT_S = 120;

export function createLiveTfService({ store, audio, getEngine, getLadder, getLive }) {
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
        stimulusHpHz: ch && ch.stimulusHpHz != null ? ch.stimulusHpHz : null, durationS: LIVE_TF_DEFAULT_S });
    } catch (e) { if (audio.useChainCheck) audio.useChainCheck(level); return { ok: false, reason: safetyCodeText(e.code, e) || e.message, code: e.code }; }
    if (audio.useChainCheck) audio.useChainCheck(level);   // D-056 (b): used by this start
    const my = sess;
    // the band shows the elapsed time only (open-ended); the backstop follows each engine-continued part
    handle = audio.beginExternal({ kind: 'liveTf', label: `Live TF ${ch ? ch.name : out + 1}`, outs: [out], levelDbfs: level,
      durationS: LIVE_TF_DEFAULT_S, outputEndsS: LIVE_TF_DEFAULT_S + 0.5, openEnded: true }, (why) => { if (why === 'level-change') my.stopCause = why; my.stop(); });
    // UX L4: the counter counts frames = stimulus periods (L / fs ≈ 1.4 s), not engine updates (hop < period)
    const periodS = (my.reference?.L || 65536) / (audio.adapter.raw.openInfo?.sampleRate || 48000);
    setL((l) => ({ ...l, phase: 'running', out, startedAt: Date.now(), periodS, stopReason: null, stopMessage: null, frozenDelayMs: null }));
    offs = [
      my.on('chunk', (x) => onChunk(my, x)),
      // a refused continuation: the UI's own safety text for the governor's code (a whole sentence), else the engine's message
      my.on('stopped', (x) => finish(my, x.reason, x.message || null, x.code ? safetyCodeText(x.code, x) || null : null)),
    ];
    tfOff = my.subscribeTf(getLive(), opts(), (ev) => { if (sess === my) publish(ev); });
    return { ok: true };
  }

  /** E-54 v1.115: the engine continued the run; the backstop now ends just after the new part's end (never longer). */
  function onChunk(my, { endFrame }) {
    if (sess !== my || !handle || !handle.active()) return;
    const raw = audio.adapter && audio.adapter.raw;
    const fs = raw && raw.openInfo ? raw.openInfo.sampleRate : null, now = raw && raw.nowFrame ? raw.nowFrame() : null;
    if (!fs || !Number.isFinite(now) || !Number.isFinite(endFrame)) return;
    const endS = Math.max(0, (endFrame - now) / fs);
    handle.extendTo(endS + 0.5, (Date.now() - get().liveTf.startedAt) / 1000 + endS);
  }

  function finish(my, reason, message = null, codeText = null) {
    if (sess !== my) return;
    for (const off of offs) off(); offs = [];
    if (tfOff) { tfOff(); tfOff = null; }
    if (handle && handle.active()) handle.end();
    handle = null; sess = null;
    // QE: a level/trim change stops the live TF (§13.3); say so, with the new level, like the level check does
    const why = my.stopCause === 'level-change' ? 'level-change' : reason;
    const s = get().session, ch = s && s.setup.channels.find((c) => c.out === get().liveTf.out);
    const newLevel = why === 'level-change' && s ? s.setup.levelDbfsRms + (ch ? ch.trimDb || 0 : 0) : null;
    setL((l) => ({ ...l, phase: 'idle', stopReason: why, stopMessage: why === 'error' ? message || null : null, stopCodeText: why === 'error' ? codeText : null, stopLevelDbfs: newLevel }));
  }

  // averaging is a construction option of the tf layer: a change re-subscribes (which restarts the averaging, as a reset)
  function setAveraging(v) {
    setL((l) => ({ ...l, averaging: v }));
    if (sess && tfOff) { const my = sess; tfOff(); tfOff = my.subscribeTf(getLive(), opts(), (ev) => { if (sess === my) publish(ev); }); }
  }
  function resetAveraging() { if (tfOff && tfOff.resetAveraging) tfOff.resetAveraging(); }
  function setSmoothing(v) { setL((l) => ({ ...l, smoothing: v })); if (tfOff) tfOff.update({ smoothing: v }); }
  function freezeDelay(ms) { setL((l) => ({ ...l, frozenDelayMs: ms })); if (tfOff) tfOff.update({ delayMs: ms }); }
  function stop() { if (sess) sess.stop(); }

  return {
    start, stop, blockReason, setAveraging, resetAveraging, setSmoothing, freezeDelay,
    latest: () => last,
    onTf: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    running: () => !!sess,
  };
}

// US-012 Verify run (ux-spec §10.3.5, architecture §13.5, design-spec F-114 v1.26, D-046):
//   (1) while silent: predict the position's response (design client) → engine verifyReference;
//   (2) the feed map {inputId: out} is in the governor (setFeedMap, while silent; a change disarms → checklist again);
//   (3) per input (default one at a time): a verify LADDER with the plausibility reference — the engine stops at the
//       first step with 'verify-implausible' if the mic doesn't match the loaded filters ("filters loaded" must be
//       reconfirmed) — then the verify measurement with that ladder's handle;
//   (4) after the sound: compareVerify per take (Python), stored with the take. Verify takes never enter the design.
// No design/Pyodide work while anything plays. Live verify is refused by the engine ('verify-supervised-only', D-046).
import { plannedPreambleS, runWindow, rearmFromProgress } from './run-window.js';   // BUG-108
import { safetyCodeText } from './audio.js';   // D-056 (b) texts (ux-spec §5.6)
import { levelAboveConfirmedText } from './ladder.js';
import { measurementCodeText } from '../measurement-texts.js';
/** The plain-number part of a VerifyComparison (what the take card shows). */
export function compact(c) {
  const inputs = {};
  for (const [id, r] of Object.entries(c.inputs || {})) {
    inputs[id] = { bandHz: r.bandHz ? [...r.bandHz] : null, levelOffsetDb: r.levelOffsetDb ?? null, maxAbsDeviationDb: r.maxAbsDeviationDb ?? null,
      toleranceDb: r.toleranceDb ?? null, pass: !!r.pass,
      timing: (r.timing || []).map((t) => ({ edge: t.edge, fcHz: t.fcHz, deltaGdMs: t.deltaGdMs, toleranceMs: t.toleranceMs, polarityOk: !!t.polarityOk, informational: !!t.informational })),
      excluded: (r.excluded || []).map((x) => ({ loHz: x.loHz, hiHz: x.hiHz, reason: x.reason })) };
  }
  return { source: c.source, inputs, notes: (c.notes || []).map((n) => ({ code: n.code, text: n.text })) };
}

/** An empty comparison: the design's 'input-unmatched' note (worker-design) if present, else a plain fallback. */
export function emptyComparisonText(comparison, m) {
  const n = (comparison.notes || []).find((x) => x.code === 'input-unmatched');
  if (n) return `${n.text} Re-design the variant after the routing change, then verify again.`;
  return `The comparison found no input of this take (${(m.channels || []).map((c) => c.inputId).join(', ')}) in the variant's prediction.`;
}

export const VERIFY_TEXT = {
  'verify-supervised-only': 'Live Verify runs only with you present — not available yet. Try it in the simulation (?audio=sim).',
  'verify-implausible': 'The response doesn’t match the loaded filters ({variant}). Are the filters really loaded and not bypassed? Tick “Filters loaded” again to retry.',
  'verify-reference-missing': 'No prediction for this position yet: design the variant first.',
  'verify-options-invalid': 'Internal error: the plausibility settings are invalid. Nothing was played; please report this.',
  'feed-map-mismatch': 'The feed map doesn’t match what the safety system holds: check the feed map, then run the safety check again.',
  'feed-map-invalid': 'The feed map isn’t valid: each input needs its own allowed output.',
};

/**
 * A legacy design (no topology in its params) keys its prediction by role combination ('L+Sub'); the verify plan and the
 * engine's reference work per topology input id ('in-L'). Map each input to the key that is its name or starts with
 * '{name}+'. Inputs without a match are left out (the engine then refuses that input: 'verify-reference-missing').
 */
export function keyByInput(predict, inputs) {
  const keys = Object.keys(predict.inputs || {});
  const out = {};
  for (const i of inputs) {
    const k = keys.find((x) => x === i.id) || keys.find((x) => x === i.name) || keys.find((x) => x.split('+')[0] === i.name);
    if (k) out[i.id] = predict.inputs[k];
  }
  return { ...predict, inputs: out };
}

/**
 * A legacy design answers with its own keys ('L+Sub'); store the comparison per session input id ('in-L') like the take,
 * using the same matcher as keyByInput, so the take card names the input ("L") whatever the design's key scheme.
 */
export function rekeyComparison(comparison, inputs) {
  if (!comparison || !comparison.inputs) return comparison;
  const keys = Object.keys(comparison.inputs), out = {}, used = new Set();
  for (const i of inputs) {
    const k = keys.find((x) => x === i.id) || keys.find((x) => x === i.name) || keys.find((x) => x.split('+')[0] === i.name);
    if (k && !used.has(k)) { out[i.id] = comparison.inputs[k]; used.add(k); }
  }
  for (const k of keys) if (!used.has(k)) out[k] = comparison.inputs[k];   // never drop a result
  return { ...comparison, inputs: out };
}

export function createVerifyService({ store, audio, getEngine, design, db, toast = () => {}, newId = () => globalThis.crypto.randomUUID(), ladderHooks = null }) {   // ladderHooks: the ladder service's chainHooks (D-056 pause)
  const get = () => store.get();
  const setV = (fn) => store.set((s) => ({ ...s, verify: fn(s.verify || { phase: 'idle' }) }));
  let client = null, ctl = null, lastFeedHash = null;
  // BUG-114: the reason of a safety stop (watchdog …) during a verify run, so its 'aborted' result names it
  let safetyStop = null;   // { ctl, code }
  if (audio.onStop) audio.onStop((reason, _had, detail) => { if (ctl && reason === 'watchdog' && detail && detail.code) safetyStop = { ctl, code: detail.code }; });

  /** Apply the session's feed map to the governor (only while silent; called on edits). Returns { ok, reason? }. */
  function syncFeedMap() {
    const g = audio.adapter && audio.adapter.governor;
    if (!g || typeof g.setFeedMap !== 'function' || get().audio.status !== 'open') return { ok: false };
    const feed = get().session?.setup?.verifyFeed || {};
    const map = Object.fromEntries(Object.entries(feed).filter(([, o]) => Number.isInteger(o)));
    const h = JSON.stringify(map);
    if (h === lastFeedHash || !Object.keys(map).length) return { ok: true };
    if (get().audio.playing || get().audio.countdown) return { ok: false, reason: 'busy' };
    try { g.setFeedMap(map); lastFeedHash = h; return { ok: true }; }
    catch (e) { setV((v) => ({ ...v, error: { code: e.code || 'error', text: VERIFY_TEXT[e.code] || e.message } })); return { ok: false, reason: e.message }; }
  }
  store.subscribe((st) => { if (st.session && st.audio.status === 'open' && st.measure.mode === 'verify') syncFeedMap(); });

  function planFor(eng, inputs, maxLevelDbfs = Infinity) {
    const s = get().session, a = get().audio, g = audio.adapter.governor;
    const feed = s.setup.verifyFeed || {};
    return eng.buildPlan({
      kind: 'verify', sampleRate: a.openInfo.sampleRate, blocks: s.setup.blocks, levelDbfsRms: Math.min(s.setup.levelDbfsRms, maxLevelDbfs), tPreS: 0.6,
      channels: inputs.map((i) => {
        const r = g.verifyRouting ? g.verifyRouting(i.id) : null;   // F-114: inputs feeding only mid/high drivers keep their HP
        return { out: feed[i.id], role: i.name, kind: 'main', inputId: i.id, trimDb: 0, ...(r && r.onlyHf && r.minHpHz ? { stimulusHpHz: r.minHpHz } : {}) };
      }),
      timingRef: { out: feed[inputs[0].id] },
    }, { policy: g.policy });
  }

  /**
   * Run verify at `positionId` for `designId` over `inputs` [{id, name}]: one run per input (default) or one run with all
   * (`together`). Resolves when done or stopped. Never starts without the UI preconditions (checked by the caller).
   */
  async function start({ designId, positionId, inputs, together = false }) {
    const eng = await getEngine();
    if (!eng || !audio.adapter.raw) return { ok: false, reason: "The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why." };
    if (get().audio.playing || get().audio.countdown) return { ok: false, reason: 'Stop the current output first.' };
    const variant = get().designs[designId];
    const label = variant ? variant.label || variant.id : designId;
    // (1) prediction while silent (no Pyodide work may run while the ladder plays)
    setV(() => ({ phase: 'predicting', designId, positionId, error: null, step: null }));
    let ref;
    try { ref = eng.verifyReference(keyByInput(await design.predict(designId, positionId), inputs)); }
    catch (e) {
      setV((v) => ({ ...v, phase: 'idle', error: { code: e.code || 'verify-reference-missing', text: `${VERIFY_TEXT['verify-reference-missing']} (${e.message})` } }));
      return { ok: false };
    }
    // (2) feed map in the governor
    const fm = syncFeedMap();
    if (!fm.ok && fm.reason) { setV((v) => ({ ...v, phase: 'idle' })); return { ok: false, reason: fm.reason }; }
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    const groups = together ? [inputs] : inputs.map((i) => [i]);
    const takes = [];
    for (const group of groups) {
      let plan;
      try { plan = planFor(eng, group); } catch (e) { setV((v) => ({ ...v, phase: 'idle', error: { code: e.code || 'error', text: VERIFY_TEXT[e.code] || e.message } })); return { ok: false }; }
      const why = audio.blockReason({ outs: plan.channels.map((c) => c.out), kind: 'verify', ignoreChain: true });   // the chain check comes right before the measurement
      if (why) { setV((v) => ({ ...v, phase: 'idle', error: { code: 'blocked', text: why } })); return { ok: false, reason: why }; }
      const names = group.map((i) => i.name).join('+');
      // (3a) verify ladder with the plausibility reference
      const myCtl = new AbortController(); ctl = myCtl;
      let pausedBefore = null;
      setV((v) => ({ ...v, phase: 'ladder', step: { inputs: names } }));
      // E-90: the verify ladder ramps to the planned level too: the engine's own duration (+ the −50 plausibility step)
      const capV = audio.adapter.governor.policy.capDbfsRms;
      const topV = Math.min(capV, plan.levelDbfsRms);
      const ladS = Math.max(30, (typeof eng.ladderDurationS === 'function' ? eng.ladderDurationS(plan.channels.length, topV) : 30) + 5);
      const lh = audio.beginExternal({ kind: 'ladder', label: `Verify ladder ${names}`, outs: plan.channels.map((c) => c.out), levelDbfs: plan.levelDbfsRms,
        durationS: ladS, outputEndsS: ladS + 1 }, () => myCtl.abort());
      const t0 = Date.now();
      let endsAt = t0 + (ladS + 1) * 1000, waitAt = null, remS = 0;
      const onWait = (w) => {   // D-056: a silent chain wait shifts the backstop (≤ 180 s)
        const t = Date.now();
        if (w && !waitAt) { waitAt = t; remS = Math.max(0, endsAt - t) / 1000; lh.extendTo(remS + 181, (t - t0) / 1000 + remS + 180); }
        else if (!w && waitAt) { endsAt = t + remS * 1000; lh.extendTo(remS, (t - t0) / 1000 + remS); waitAt = null; }
      };
      let lad;
      try {
        lad = await eng.runLevelLadder({ adapter: audio.adapter.raw, client, channels: plan.channels, signal: myCtl.signal, plausibility: { reference: ref },
          levelDbfsRms: plan.levelDbfsRms, ...(ladderHooks ? ladderHooks(() => names, onWait, (n) => { pausedBefore = n; }) : {}),
          onStep: (st) => setV((v) => ({ ...v, step: { inputs: names, levelDbfs: st.levelDbfs, micDbfs: st.rmsDbfs } })) });
      } catch (e) { lad = { ok: false, code: e.code || 'error', message: e.message }; }
      finally { if (lh.active()) lh.end(); }
      if (ctl !== myCtl || myCtl.signal.aborted) { setV((v) => ({ ...v, phase: 'idle', error: pausedBefore ? { code: 'chain-pause-ended', text: `Run ended before ${pausedBefore}: no chain check. Nothing was saved.` } : { code: 'stopped', text: 'Stopped.' } })); return { ok: false }; }
      if (!lad.ok && ((lad.code === 'aborted' && pausedBefore) || lad.code === 'chain-wait-timeout')) {   // ux-spec v1.62 / v1.215 §5.6: ended at a chain-check pause
        setV((v) => ({ ...v, phase: 'idle', error: { code: 'chain-pause-ended', text: `Run ended before ${pausedBefore || names}: no chain check. Nothing was saved.` } }));
        return { ok: false, code: 'chain-pause-ended' };
      }
      if (!lad.ok) {
        const text = (VERIFY_TEXT[lad.code] || lad.message || 'The verify ladder stopped.').replace('{variant}', label);
        // F-114: an implausible response requires the "filters loaded" reconfirmation before any retry
        store.set((st) => ({ ...st, measure: { ...st.measure, verifyFiltersLoaded: lad.code === 'verify-implausible' ? null : st.measure.verifyFiltersLoaded } }));
        setV((v) => ({ ...v, phase: 'idle', error: { code: lad.code, text, rows: lad.rows || null } }));
        return { ok: false, code: lad.code };
      }
      // E-90 / AE Q1: the verify measurement never goes above what its own ladder confirmed (lower only)
      const confs = Object.values(lad.summary?.channels || {}).map((c) => c && c.confirmedDbfs).filter(Number.isFinite);
      if (confs.length && Math.min(...confs) < plan.levelDbfsRms) {
        try { plan = planFor(eng, group, Math.floor(Math.min(...confs) * 10 + 1e-9) / 10); }
        catch (e) { setV((v) => ({ ...v, phase: 'idle', error: { code: e.code || 'error', text: VERIFY_TEXT[e.code] || e.message } })); return { ok: false }; }
      }
      // (3b) D-056 (b), architecture §3.1 A / OA-5/OA-6: before a measurement above −35, pause in the silence for a fresh
      // operator chain check
      const runMax = Math.max(...plan.channels.map((c) => plan.levelDbfsRms + (c.trimDb ?? 0)));
      if (audio.needsChainPause && audio.needsChainPause(runMax)) {
        setV((v) => ({ ...v, phase: 'chain-pause' }));
        const go = await audio.chainPause({ driver: names, out: plan.channels.map((c) => c.out + 1).join(', '), levelDbfs: runMax });
        if (!go || ctl !== myCtl) { setV((v) => ({ ...v, phase: 'idle', error: { code: 'chain-pause-ended', text: `Run ended before ${names}: no chain check. Nothing was saved.` } })); return { ok: false, code: 'chain-pause-ended' }; }
      }
      if (audio.useChainCheck) audio.useChainCheck(runMax);
      // (3b) the verify measurement with that ladder's handle
      setV((v) => ({ ...v, phase: 'playing' }));
      const tl = eng.timeline(plan);
      // BUG-108: the backstop covers the engine's strictRamp preamble too (as in Measure)
      const preS = plannedPreambleS(eng, { adapter: audio.adapter.raw, ladder: lad.handle, plan });
      let rearmed = false;
      const mh = audio.beginExternal({ kind: 'measure', label: `Verify ${positionId} · ${names}`, outs: plan.channels.map((c) => c.out), levelDbfs: plan.levelDbfsRms,
        ...runWindow(tl, plan.sampleRate, preS) }, () => myCtl.abort());
      let m;
      try {
        m = await eng.runMeasurement({ adapter: audio.adapter.raw, client, plan, signal: myCtl.signal, ladder: lad.handle,
          onProgress: (p) => { if (p && p.phase === 'playing' && !rearmed) { rearmed = true; const w = rearmFromProgress(p, tl, plan.sampleRate, preS); if (w && mh.active()) mh.extendTo(w.outputEndsS, w.durationS); } },
          meta: { sessionId: get().session.id, positionId, micCalId: get().session.setup.micCalId,
            verify: { designId, designFingerprint: variant?.inputsFingerprint || variant?.result?.designFingerprint || designId } } });
      } catch (e) {
        if (mh.active()) mh.end();
        const d = e.details || {};
        const lac = e.code === 'level-above-confirmed' && Number.isFinite(d.confirmedDbfs) ? levelAboveConfirmedText({ levelDbfs: d.levelDbfs, driver: names, confirmedDbfs: d.confirmedDbfs, marginDb: d.marginDb }) : null;
        setV((v) => ({ ...v, phase: 'idle', error: { code: e.code || 'error', text: VERIFY_TEXT[e.code] || lac || safetyCodeText(e.code, e) || e.message } }));
        return { ok: false, code: e.code };
      }
      if (mh.active()) mh.end();
      if (m.status === 'aborted') {
        const ss = safetyStop && safetyStop.ctl === myCtl ? safetyStop : null; safetyStop = null;
        const code = ss ? ss.code : (m.analysis?.errors?.[0] && m.analysis.errors[0] !== 'aborted' ? m.analysis.errors[0] : 'aborted');
        setV((v) => ({ ...v, phase: 'idle', error: { code, text: code === 'aborted' ? 'Stopped — nothing saved.' : `Stopped, nothing was saved. ${measurementCodeText(code)}` } }));
        return { ok: false };
      }
      m.id = newId();
      takes.push(m);
    }
    // (4) after the sound: compare and store (verify takes never enter session.measurementIds → never the design)
    setV((v) => ({ ...v, phase: 'comparing' }));
    for (const m of takes) {
      let comparison = null, cmpError = null;
      try { comparison = rekeyComparison(await design.compareVerify(designId, m, { positionId }), inputs); } catch (e) { cmpError = e.message; }
      if (comparison && !Object.keys(comparison.inputs || {}).length) cmpError = emptyComparisonText(comparison, m);
      if (db) await db.measurements.put(m);
      // compact, persisted with the session (plain numbers only; the full curves stay in the stored measurement)
      const rec = { id: m.id, positionId, designId, designFingerprint: m.verify?.designFingerprint ?? null, at: new Date().toISOString(),
        inputs: m.channels.map((c) => c.inputId), cmpError, comparison: comparison ? compact(comparison) : null };
      store.set((st) => {
        const s = st.session;
        return { ...st, session: { ...s, verifyIds: [...(s.verifyIds || []), m.id], verifyResults: { ...(s.verifyResults || {}), [m.id]: rec }, updatedAt: new Date().toISOString() } };
      });
    }
    setV((v) => ({ ...v, phase: 'idle', error: null }));
    toast(`Verified ${positionId} (${takes.length} take${takes.length === 1 ? '' : 's'})`);
    return { ok: true, takes: takes.map((m) => m.id) };
  }

  function stop() { if (ctl) ctl.abort(); }

  return { start, stop, syncFeedMap, planFor };
}

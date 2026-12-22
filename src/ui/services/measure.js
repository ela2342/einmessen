// Measure run state machine (ux-spec §1.5, §5.5; Tier A reviewed): idle → countdown → playing → analysing → review → idle.
// Esc/STOP in countdown/playing/analysing discards the run (nothing saved). In review Esc never discards. Redo → idle on
// the same position, nothing auto-starts. Measurements are persisted only after the output has ended (architecture §1.8).

import { setIn } from '../state/store.js';

export const AUTO_KEEP_S = 3;

/** Default position pattern "Head cluster + wide (7)" (ux-spec §1.5). */
export const PATTERNS = {
  'cluster-wide': [
    { label: 'MLP', note: 'Head position, ear height', isMlp: true, bassCluster: true },
    { label: 'cluster L', note: '10 cm left of head, ear height', bassCluster: true },
    { label: 'cluster R', note: '10 cm right of head, ear height', bassCluster: true },
    { label: 'cluster front', note: '10 cm in front of head, ear height', bassCluster: true },
    { label: 'cluster back', note: '10 cm behind head, ear height', bassCluster: true },
    { label: 'wide L', note: '40–50 cm left of head, ear height', bassCluster: false },
    { label: 'wide R', note: '40–50 cm right of head, ear height', bassCluster: false },
  ],
  wide: [
    { label: 'MLP', note: 'Head position, ear height', isMlp: true, bassCluster: true },
    { label: 'wide L', note: '40–50 cm left of head, ear height', bassCluster: false },
    { label: 'wide R', note: '40–50 cm right of head, ear height', bassCluster: false },
    { label: 'wide front', note: '40–50 cm in front of head, ear height', bassCluster: false },
    { label: 'wide back', note: '40–50 cm behind head, ear height', bassCluster: false },
  ],
};

export function makePositions(pattern = 'cluster-wide') {
  return PATTERNS[pattern].map((p, i) => ({ id: `P${i + 1}`, label: p.label, order: i, weight: 1, bassCluster: !!p.bassCluster,
    isMlp: !!p.isMlp, excluded: false, patternSlot: i, note: p.note }));
}

const GRADE = { good: { glyph: '●', cls: 'ok', text: 'good' }, ok: { glyph: '◐', cls: 'warn', text: 'usable' },
  weak: { glyph: '○', cls: 'error', text: 'poor' }, unusable: { glyph: '✕', cls: 'error', text: 'no signal' } };
export const gradeInfo = (g) => GRADE[g] || { glyph: '—', cls: 'none', text: 'not measured' };

/** Small summary kept in app state (architecture §5.2: big arrays stay in IDB). */
export function summarize(m) {
  return {
    id: m.id, positionId: m.positionId, createdAt: m.createdAt, status: m.status, sampleRate: m.sampleRate, source: m.source,
    engineVersion: m.analysis?.engineVersion ?? null, driftPpm: m.analysis?.driftPpm ?? null,
    channels: (m.channels || []).map((c) => ({ out: c.out, role: c.role, kind: c.kind, grade: c.quality?.grade ?? null, q10Db: c.quality?.q10Db ?? null,
      usefulBandHz: c.quality?.usefulBandHz ?? null, tPeakS: c.tPeakS ?? null })),
  };
}

/** Lag spread in samples (max − min of the per-block lags). */
export function lagSpread(ch) {
  const l = ch.lagPerBlockSamples;
  if (!l || !l.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const v of l) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return hi - lo;
}

/** One-line likely cause for a poor run (ux-spec §1.5). */
export function likelyCause(m) {
  const errs = m.analysis?.errors || [];
  if (m.capture?.clipped || errs.includes('input-clipping')) return 'Clipping → lower level by 6 dB';
  if (errs.includes('clock-discontinuity')) return 'Clock discontinuity (dropped/inserted samples) → Redo';
  if (errs.includes('no-signal')) return 'No signal at the mic → check routing, amp and mute';
  const bad = (m.channels || []).filter((c) => c.quality && (c.quality.grade === 'weak' || c.quality.grade === 'unusable'));
  if (!bad.length) return null;
  const c = bad[0];
  if (c.quality.grade === 'unusable') return `No arrival on ${c.role} → check routing/amp`;
  return c.kind === 'sub' ? `${c.role} SNR low in its band → raise level or add blocks` : `${c.role} SNR low → raise level or add blocks`;
}

export function createMeasureService({ store, audio, db, toast, getEngine, newId = () => globalThis.crypto.randomUUID() }) {
  let run = null;               // { ctl, positionId, handle }
  let autoKeepTimer = 0;
  let client = null;

  const get = () => store.get();
  const setMeasure = (fn) => store.set((s) => ({ ...s, measure: fn(s.measure) }));
  const posLabel = (id) => id;

  audio.onStop((reason) => {
    const ph = get().measure.phase;
    if (!run || !(ph === 'countdown' || ph === 'playing' || ph === 'analysing')) return;
    const r = run; run = null;
    r.ctl.abort();
    setMeasure((m) => ({ ...m, phase: 'idle', progress: null }));
    const word = ph === 'analysing' ? 'cancelled' : 'stopped';
    if (reason === 'hidden') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'warn', text: `Output stopped because the tab was hidden — measurement ${posLabel(r.positionId)} discarded.` }));
    else if (reason === 'device') store.set((s) => setIn(s, ['ui', 'banner'], { kind: 'error', text: `Output device lost — output stopped, measurement ${posLabel(r.positionId)} discarded.` }));
    else toast(`Measurement ${posLabel(r.positionId)} ${word} — nothing saved`);
  });

  /** Build the plan from the session (engine buildPlan validates it under the active policy). */
  function planFor(eng) {
    const s = get().session, a = get().audio;
    return eng.buildPlan({
      sampleRate: a.openInfo.sampleRate,
      blocks: s.setup.blocks,
      levelDbfsRms: s.setup.levelDbfsRms,
      channels: s.setup.channels.map((c) => ({ out: c.out, role: c.role, kind: c.kind, trimDb: c.trimDb || 0 })),
      timingRef: { out: s.setup.timingRefOut ?? s.setup.channels.find((c) => c.kind === 'main')?.out },
    }, { policy: audio.adapter.governor.policy });
  }

  /** Planned playback duration in s (for the start-button label), or null if no plan can be built yet. */
  async function plannedDurationS() {
    const eng = await getEngine();
    if (!eng || get().audio.status !== 'open') return null;
    try { const p = planFor(eng); const tl = eng.timeline(p); return tl.playFrames / p.sampleRate; } catch { return null; }
  }

  async function start(positionId) {
    const s = get().session;
    const outs = s.setup.channels.map((c) => c.out);
    const why = audio.blockReason({ outs, kind: 'measure' });
    if (why) return { ok: false, reason: why };
    const eng = await getEngine();
    if (!eng || !audio.adapter.raw) return { ok: false, reason: 'The measurement engine is not available.' };
    let plan;
    try { plan = planFor(eng); } catch (e) { return { ok: false, reason: e.message }; }
    clearTimeout(autoKeepTimer);
    const delay = get().measure.startDelayS || 0;
    setMeasure((m) => ({ ...m, activePositionId: positionId, errors: { ...m.errors, [positionId]: null } }));
    const ctl = new AbortController();
    run = { ctl, positionId };
    const go = () => { if (run && run.ctl === ctl) execute(eng, plan, positionId, ctl); };
    if (delay > 0) {
      setMeasure((m) => ({ ...m, phase: 'countdown', countdownEndsAt: Date.now() + delay * 1000 }));
      audio.countdown(delay, `Measure ${positionId}`, go);
    } else go();
    return { ok: true };
  }

  async function execute(eng, plan, positionId, ctl) {
    const tl = eng.timeline(plan), s = get().session;
    const playS = tl.playFrames / plan.sampleRate, recS = tl.recFrames / plan.sampleRate;
    if (!client) client = eng.createEngineClient({ mode: typeof Worker === 'function' ? 'worker' : 'inline' });
    const handle = audio.beginExternal({ kind: 'measure', label: `Measure ${positionId}`, outs: plan.channels.map((c) => c.out),
      levelDbfs: plan.levelDbfsRms, durationS: recS, outputEndsS: 0.3 + tl.preroll / plan.sampleRate + playS }, () => ctl.abort());
    if (run && run.ctl === ctl) run.handle = handle;
    setMeasure((m) => ({ ...m, phase: 'playing', progress: { elapsedS: 0, totalS: recS, playS, blocks: plan.blocks, M: plan.hadamardOrder, segS: tl.segSamples / plan.sampleRate, prerollS: tl.preroll / plan.sampleRate } }));
    let m;
    try {
      m = await eng.runMeasurement({ adapter: audio.adapter.raw, client, plan, signal: ctl.signal,
        meta: { sessionId: s.id, positionId, micCalId: s.setup.micCalId },
        onProgress: (p) => {
          if (!run || run.ctl !== ctl) return;
          if (p.phase === 'playing') setMeasure((x) => ({ ...x, progress: { ...x.progress, elapsedS: p.elapsedS, totalS: p.totalS } }));
          if (p.phase === 'analysing') { if (handle.active()) handle.end(); setMeasure((x) => (x.phase === 'analysing' ? x : { ...x, phase: 'analysing' })); }
        } });
    } catch (e) {
      if (handle.active()) handle.end();
      if (!run || run.ctl !== ctl) return;   // already discarded by STOP
      run = null;
      setMeasure((x) => ({ ...x, phase: 'idle', progress: null, errors: { ...x.errors, [positionId]: { code: e.code || 'error', message: e.message } } }));
      return;
    }
    if (handle.active()) handle.end();
    if (!run || run.ctl !== ctl) return;     // discarded meanwhile
    run = null;
    if (m.status === 'aborted') {
      const code = m.analysis?.errors?.[0] || 'aborted';
      setMeasure((x) => ({ ...x, phase: 'idle', progress: null, errors: { ...x.errors, [positionId]: { code, message: m.analysis?.errorMessages?.[0] || code } } }));
      toast(`Measurement ${positionId} stopped — nothing saved`);
      return;
    }
    m.id = newId();
    const allGood = m.status === 'ok' && m.channels.every((c) => c.quality?.grade === 'good');
    const autoKeepAt = allGood ? Date.now() + AUTO_KEEP_S * 1000 : null;
    setMeasure((x) => ({ ...x, phase: 'review', progress: null, pendingResult: { measurement: m, autoKeepAt } }));
    store.set((st) => setIn(st, ['ui', 'lastDriftPpm'], m.analysis?.driftPpm ?? null));
    if (autoKeepAt) autoKeepTimer = setTimeout(() => { if (get().measure.pendingResult?.measurement === m) keep(); }, AUTO_KEEP_S * 1000);
  }

  function cancelAutoKeep() {
    clearTimeout(autoKeepTimer);
    setMeasure((x) => (x.pendingResult && x.pendingResult.autoKeepAt ? { ...x, pendingResult: { ...x.pendingResult, autoKeepAt: null } } : x));
  }

  async function keep() {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    if (!pr) return;
    const m = pr.measurement;
    if (db) await db.measurements.put(m);
    const replaced = Object.values(get().measurements).filter((x) => x.positionId === m.positionId && x.id !== m.id).map((x) => x.id);
    store.set((st) => {
      const sess = st.session;
      const old = Object.values(st.measurements).filter((x) => x.positionId === m.positionId).map((x) => x.id);
      const measurementIds = [...sess.measurementIds.filter((id) => !old.includes(id)), m.id];
      const measurements = { ...st.measurements }; for (const id of old) delete measurements[id];
      measurements[m.id] = summarize(m);
      return { ...st, measurements, measure: { ...st.measure, phase: 'idle', pendingResult: null, activePositionId: nextPosition(sess, measurements, m.positionId) },
        session: { ...sess, measurementIds, updatedAt: new Date().toISOString() } };
    });
    // one measurement per position in v1: a re-measured position replaces the old run in storage too
    if (db) for (const id of replaced) await db.measurements.delete(id);
    toast(`Kept ${m.positionId}`);
  }

  function redo() {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    setMeasure((x) => ({ ...x, phase: 'idle', pendingResult: null, activePositionId: pr ? pr.measurement.positionId : x.activePositionId }));
  }

  function discard() {
    clearTimeout(autoKeepTimer);
    const pr = get().measure.pendingResult;
    setMeasure((x) => ({ ...x, phase: 'idle', pendingResult: null }));
    if (pr) toast(`Measurement ${pr.measurement.positionId} discarded`);
  }

  return { start, keep, redo, discard, cancelAutoKeep, plannedDurationS, planFor };
}

/** Next position to measure: first non-excluded position without a kept measurement after `after`, else first missing. */
export function nextPosition(session, measurements, after = null) {
  const done = new Set(Object.values(measurements).map((m) => m.positionId));
  const list = [...session.positions].sort((a, b) => a.order - b.order).filter((p) => !p.excluded);
  const i = after ? list.findIndex((p) => p.id === after) : -1;
  const rest = [...list.slice(i + 1), ...list.slice(0, i + 1)];
  return (rest.find((p) => !done.has(p.id)) || list.find((p) => p.id === after) || list[0] || {}).id ?? null;
}

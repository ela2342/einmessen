// US-024 "We're live" monitor (ux-spec §12.8, engine E-96): einmessen plays NOTHING here; it only listens. The live TF of
// the mic against the programme input (worker-live's layer { layer: 'tf', reference: 'programme-input' }), plus the
// quality indicator, judged by the engine against a comparison curve this service supplies (the active design's
// predicted average, or the target). Display only: nothing is stored, nothing is armed, no output path is touched.
// STOP (any effective stop) ends monitoring too.

export const MONITOR_TEXT = Object.freeze({
  start: '◉ Start monitoring · plays nothing',
  stop: 'Stop monitoring',
  band: '◉ LISTENING · Live monitor · einmessen plays nothing',
  programmeHint: "Choose the input that carries a copy of what goes to your PA (e.g. your mixer's record out, or a loopback of your DAW's output).",
  lane: 'How it sounds',
  bassInfo: 'Bass varies a lot from seat to seat; not part of the rating here.',
  areaNote: 'Compared with what the design predicted for the measured area; other positions differ, most in the bass.',
  resync: 'Re-syncing to the programme (a few seconds)…',
  noAudio: 'Open audio first (Setup → Audio devices): the monitor listens to the mic and the programme input.',
});

/** The comparison curve for the engine from the session's designs: kind 'design' (predicted average) | 'target'. */
export function compareCurve(st, kind = 'design') {
  const id = st.design?.selectedId || (st.session?.designIds || []).find((x) => st.designs?.[x]?.result);
  const d = id ? st.designs?.[id] : null, r = d?.result;
  if (!r?.grid?.f) return null;
  const y = kind === 'target' ? r.curves?.target : r.curves?.predictedAverage;
  if (!y) return null;
  return { kind, label: kind === 'target' ? 'target' : `Design ${d.label ?? ''}`.trim(), fHz: Float64Array.from(r.grid.f), db: Float64Array.from(y),
    atMeasuredPosition: false, rangeHz: null, excludeHz: [] };
}

/**
 * worker-design's predictionMask(design, { positionId }) (the F-111 rules, the same as compareVerify) → the engine's compare
 * for kind 'design': the predicted average (or that position's prediction), its comparison band and the excluded ranges
 * (design dips, position nulls, stimulus HP). Low SNR stays on the live side (the engine's γ² / margin gates).
 */
export function maskToCompare(mask, label = 'design') {
  const a = mask && mask.average;
  if (!a || !mask.grid || !mask.grid.f || !a.predictedDb) return null;
  return { kind: 'design', label, fHz: Float64Array.from(mask.grid.f), db: Float64Array.from(a.predictedDb), atMeasuredPosition: !!mask.atMeasuredPosition,
    rangeHz: Array.isArray(a.statusBandHz) ? [a.statusBandHz[0], a.statusBandHz[1]] : Array.isArray(a.bandHz) ? [a.bandHz[0], a.bandHz[1]] : null, displayHz: Array.isArray(a.bandHz) ? [a.bandHz[0], a.bandHz[1]] : null, excludeHz: (a.excluded || []).map((e) => [e.loHz, e.hiHz]) };
}

export const MONITOR_STOP_REASONS = Object.freeze(['button', 'esc', 'space', 'close', 'device', 'unload', 'pagehide']);

export function createMonitorService({ store, audio, getLive, design = null }) {
  let off = null, last = null, maskKey = null, maskCompare = null;
  const listeners = new Set();
  const get = () => store.get();
  const setM = (fn) => store.set((s) => ({ ...s, monitor: fn(s.monitor || { phase: 'idle', compareWith: 'design' }) }));
  const publish = (ev) => { last = ev; for (const fn of listeners) { try { fn(ev); } catch { /* display only */ } } };

  /** Why monitoring can't start (null = ok). No safety checklist: it plays nothing. */
  function blockReason() {
    if (get().audio?.status !== 'open') return MONITOR_TEXT.noAudio;
    const live = getLive && getLive();
    if (!live || typeof live.subscribe !== 'function') return 'The live analyser isn’t running (open audio first).';
    return null;
  }

  function start() {
    const why = blockReason();
    if (why) return { ok: false, reason: why };
    if (off) return { ok: true };
    const kind = (get().monitor && get().monitor.compareWith) || 'design';
    try {
      off = getLive().subscribe({ layer: 'tf', reference: 'programme-input', tapPoint: 'before-filters', averagingTauS: 10, smoothing: 'live', compare: compareFor(kind) }, (ev) => {
        publish(ev);
        const q = ev && ev.quality ? { status: ev.quality.status, worst: ev.quality.worst, judgedHz: ev.quality.judgedHz, reasons: ev.quality.reasons, alignDb: ev.quality.alignDb } : null;
        const prev = get().monitor?.quality;
        if (JSON.stringify(prev ?? null) !== JSON.stringify(q)) setM((m) => ({ ...m, quality: q, state: ev.state, driftPpm: ev.driftPpm ?? null, clock: ev.clock ?? null }));
      });
    } catch (e) { off = null; return { ok: false, reason: e && e.message ? e.message : String(e) }; }
    setM((m) => ({ ...m, phase: 'running', startedAt: Date.now(), quality: null, state: 'waiting' }));
    if (maskKey !== designKey()) loadMask();
    return { ok: true };
  }

  function stop() {
    if (off) { try { off(); } catch { /* already gone */ } }
    off = null; last = null; publish(null);
    setM((m) => ({ ...m, phase: 'idle', quality: null, state: null }));
  }

  /** kind 'design': the F-111 mask (async, once per design × position) when available, else the plain predicted average. */
  function compareFor(kind) {
    if (kind === 'design' && maskCompare && maskKey === designKey()) return maskCompare;
    return compareCurve(get(), kind);
  }
  function designKey() { const st = get(); return st.design?.selectedId || (st.session?.designIds || []).find((x) => st.designs?.[x]?.result) || null; }
  async function loadMask() {
    const id = designKey();
    if (!design || typeof design.predictionMask !== 'function' || !id) return;
    try {
      const mask = await design.predictionMask(id, { positionId: null });
      const c = maskToCompare(mask, `Design ${get().designs?.[id]?.label ?? ''}`.trim());
      if (!c || designKey() !== id) return;
      maskKey = id; maskCompare = c;
      if (off && typeof off.update === 'function' && (get().monitor?.compareWith || 'design') === 'design') off.update({ compare: c });
    } catch { /* display only: the plain predicted average stays */ }
  }

  function setCompare(kind) {
    setM((m) => ({ ...m, compareWith: kind === 'target' ? 'target' : 'design' }));
    if (off && typeof off.update === 'function') { try { off.update({ compare: compareFor(kind) }); } catch { /* display only */ } }
  }

  // STOP ends monitoring too (§12.8); closing audio as well
  // (a hidden tab, a level or routing change, a backstop or the watchdog stop OUTPUT; the monitor plays none, so it listens on)
  if (audio && typeof audio.onStop === 'function') audio.onStop((reason) => { if (off && MONITOR_STOP_REASONS.includes(reason)) stop(); });
  store.subscribe?.((s) => { if (off && s.audio?.status !== 'open') stop(); });

  return { start, stop, setCompare, blockReason, running: () => !!off, latest: () => last,
    onTf: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
}

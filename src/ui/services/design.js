// Design variants (ux-spec §1.7, architecture §4): lazy design client (Pyodide), presets, params resolution, runs,
// stale detection, persistence. No design run and no Pyodide load while output plays (they queue, ux-spec §5.3).

import { designIssue, issueCode } from '../issue-texts.js';
import { legacyDriverId, legacyInputMap, topologyFromChannels } from '../state/topology.js';
import { legacyAlignmentKeys } from '../../contracts/session.js';
import { fnv, inputsFingerprint, setupHash } from '../../contracts/dependencies.js';
import { activeMeasurements, takeValidity } from '../state/takes.js';

export { fnv };   // one implementation (contracts, US-011)

export const TEMPLATES = ['dj', 'dj-lowlatency', 'live'];
export const DEFAULT_VARIANTS = ['dj', 'live'];
export const LIVE_BUDGET_MS = 10;
/** Card titles (ux-spec §1.7 v1.4); used until presets.json carries labels. */
export const TEMPLATE_LABELS = {
  dj: { label: 'DJ', sub: 'linear phase + LF phase correction' },
  'dj-lowlatency': { label: 'DJ low latency', sub: 'linear-phase crossover, 50 ms' },
  live: { label: 'Live', sub: 'minimum phase' },
  custom: { label: 'Custom', sub: '' },
};

const clone = (x) => structuredClone(x);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x);

/** Deep merge of plain objects (arrays and typed arrays replace). */
export function deepMerge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

/** Leaf paths where `params` differs from `preset` (for the "modified from default" dots). */
export function modifiedPaths(preset, params, prefix = '') {
  const out = [];
  if (!isObj(preset) || !isObj(params)) return JSON.stringify(preset) === JSON.stringify(params) ? out : [prefix];
  for (const k of new Set([...Object.keys(preset), ...Object.keys(params)])) {
    if (['measurementIds', 'channels', 'weighting', 'micCalId', 'name', 'preset', 'allowUncalibrated'].includes(k) && !prefix) continue;
    out.push(...modifiedPaths(preset[k], params[k], prefix ? `${prefix}.${k}` : k));
  }
  return out;
}


/**
 * Resolve the DesignParams of a variant from its preset + overrides and the session (architecture §4.2, §5.2):
 * measurements of included positions, channels from the map, mic cal, bass-cluster tags → weighting.bass.positions.
 */
/**
 * D-047: has the user chosen to use this (unverified) take in designs anyway? The ONE place that knows where that choice is
 * stored: session.takeOverrides {[measurementId]: {useUnverified: true}} (architect, §11.2: session-level user data;
 * measurement records stay immutable engine results).
 */
export function takeUseAnyway(session, id) { return !!(session && session.takeOverrides && session.takeOverrides[id] && session.takeOverrides[id].useUnverified === true); }

/** Session with the use-anyway choice for take `id` set (on) or removed (off). Pure. */
export function withTakeUseAnyway(session, id, on) {
  const t = { ...(session.takeOverrides || {}) };
  if (on) t[id] = { useUnverified: true }; else delete t[id];
  const { takeOverrides, ...rest } = session; void takeOverrides;
  return Object.keys(t).length ? { ...rest, takeOverrides: t } : rest;
}

export function resolveParams(variant, preset, session, measurements) {
  const p = deepMerge(clone(preset), variant.overrides || {});
  const included = new Set(session.positions.filter((x) => !x.excluded).map((x) => x.id));
  // US-011: only the ACTIVE take of each included position is a design input (older takes stay in the session)
  const ms = Object.values(activeMeasurements(session, measurements)).filter((m) => m.status === 'ok' && m.kind !== 'verify' && included.has(m.positionId)
    && takeValidity(session, m)?.state !== 'invalid');   // US-011 step 2: an invalid take (rate/driver/chain gain changed) is no input
  p.measurementIds = ms.map((m) => m.id).sort();
  // D-047: "Use this take anyway" → params.measurementOverrides[id].useUnverified (storage of the choice: takeUseAnyway)
  const ov = Object.fromEntries(ms.filter((m) => takeUseAnyway(session, m.id)).map((m) => [m.id, { useUnverified: true }]));
  if (Object.keys(ov).length) p.measurementOverrides = { ...(p.measurementOverrides || {}), ...ov };
  p.channels = session.setup.channels.map((c) => ({ out: c.out, role: c.role, kind: c.kind }));
  p.micCalId = session.setup.micCalId ?? null;
  // architecture §11.2 (B'): the design ALWAYS gets the topology from the UI. A legacy session sends the one projection
  // (topologyFromChannels: driver ids drv-{out+1}, as arm and the measurements use), with the variant's crossover /
  // sub-HP fc and order, so legacy variants design as before. The variant's phases go into every crossover /
  // protect-hp edge; a stored topology keeps its fc/order (the design warns 'phase-mismatch' if they disagree).
  const legacy = !session.setup.topology;
  const t = legacy
    ? topologyFromChannels(session.setup.channels, session.setup.timingRefOut ?? null, null)   // D-065 (architect §11.2 (2)): no stored topology = black box, never preset edges
    : clone(session.setup.topology);
  t.edges = (t.edges || []).map((e) => (e.kind === 'crossover' ? { ...e, phase: p.crossover?.phase ?? e.phase }
    : e.kind === 'protect-hp' ? { ...e, phase: p.subHighpass?.phase ?? e.phase } : e));
  p.topology = t;
  // F-89 manual alignment keys stored by legacy role ('Sub') → the projection's driver id
  if (legacy && p.alignment?.manual) p.alignment.manual = legacyAlignmentKeys(p.alignment.manual, session.setup.channels);
  // consent to design uncalibrated only means anything without a cal: with a cal it's false (QE pass 4 item 4)
  p.allowUncalibrated = !!variant.allowUncalibrated && !p.micCalId;
  p.name = variant.label;
  p.preset = variant.template;
  const posIds = ms.map((m) => m.positionId);
  p.weighting = deepMerge(p.weighting || {}, {
    positions: Object.fromEntries(posIds.map((id) => [id, session.positions.find((x) => x.id === id)?.weight ?? 1])),
    bass: { ...(p.weighting?.bass || {}), positions: Object.fromEntries(posIds.filter((id) => session.positions.find((x) => x.id === id)?.bassCluster).map((id) => [id, 1])) },
  });
  return p;
}

export { legacyAlignmentKeys } from '../../contracts/session.js';

/**
 * Names and colour keys for DesignResult keys (architecture §11.2: results are keyed by driver id, predictions by input
 * id; pre-topology results by role / 'L+Sub'). The label and colour come from the topology driver (its projected channel:
 * L/R/Sub keep their names and colours under drv-N ids). Topology: the result's own params, else the session's.
 */
export function resultNaming(result, session) {
  const t = result?.params?.topology || session?.setup?.topology || null;
  const chans = session?.setup?.channels || [];
  const drv = (k) => (t ? (t.drivers || []).find((d) => d.id === k) : null);
  const inp = (k) => (t ? (t.inputs || []).find((i) => i.id === k) : null);
  const chOf = (d) => chans.find((c) => (c.driverId || legacyDriverId(c)) === d.id) || chans.find((c) => c.out === d.out);
  const name = (k) => {
    const d = drv(k);
    if (d) { const c = chOf(d); return (c && (c.name || c.role)) || d.name || String(k); }
    const i = inp(k);
    if (i) return i.name || String(k);
    const c = chans.find((x) => x.role === k || (x.driverId || legacyDriverId(x)) === k);
    return c ? c.name || c.role : String(k);
  };
  const colourKey = (k) => {
    if (drv(k)) return k;
    const i = inp(k);
    if (i) return i.refDriver || k;
    return String(k).includes('+') ? String(k).split('+')[0] : k;
  };
  return { name, colourKey };
}

/**
 * BUG-042: manual-alignment keys of resolved params that match no driver of params.topology (the design ignores them),
 * as design-style warning strings 'alignment-manual-unmatched: {key}' for the issue templates.
 */
export function unmatchedAlignment(params) {
  const ids = new Set(((params && params.topology && params.topology.drivers) || []).map((d) => d.id));
  return Object.keys((params && params.alignment && params.alignment.manual) || {}).filter((k) => !ids.has(k))
    .map((k) => `alignment-manual-unmatched: ${k} matches no driver of the routing`);
}

/**
 * §13.3 Compare "prediction at position": the prediction key (predictions are summed per input) for a live-TF driver:
 * the first input of the result's topology that routes to `driverId`; pre-topology results: the 'L+Sub'-style key that
 * contains the driver's role. null when no prediction covers it.
 */
export function predictionKeyFor(result, positionId, driverId, role) {
  const pred = result?.curves?.predicted?.[positionId];
  if (!pred) return null;
  const t = result.params?.topology;
  if (t && Array.isArray(t.routes)) {
    const k = t.routes.filter((r) => r.driver === driverId).map((r) => r.input).find((i) => i in pred);
    if (k) return k;
  }
  return Object.keys(pred).find((k) => k.split('+').includes(role)) || null;
}

/** compareVerify options: a design without a topology in its params gets the explicit inputMap (architect, BUG-038). */
export function verifyCompareOpts(params, session, opts) {
  if (params && params.topology) return opts;
  return { ...opts, inputMap: legacyInputMap(session?.setup?.channels || []) };
}

/** Setup hash of the session (architect §13.4): the topology (legacy sessions: their B' projection), rate and mic cal. */
export function sessionSetupHash(session) {
  const u = session?.setup;
  if (!u) return '';
  const topology = u.topology || (u.channels && u.channels.length ? topologyFromChannels(u.channels, u.timingRefOut) : null);
  return setupHash({ topology, sampleRate: u.sampleRate ?? null, micCalId: u.micCalId ?? null });
}

/** US-011: THE inputsFingerprint from src/contracts/dependencies.js (resolved params + takes' engine versions + setup hash). */
export function fingerprint(params, measurements, session = null) {
  const ev = Object.fromEntries((params.measurementIds || []).map((id) => [id, measurements[id]?.engineVersion ?? '']));
  return inputsFingerprint(params, ev, session ? sessionSetupHash(session) : '');   // contracts canonicalises the topology (names, groups, speakers)
}

/** Short pre-ringing figure for a card: worst channel's preEnergy30msDb · onsetMs (onset < 2 ms → none). */
export function preRingSummary(result) {
  const pr = result?.preRinging;
  if (!pr) return null;
  let worst = null;
  for (const [role, v] of Object.entries(pr)) {
    if (role === 'system' || !v) continue;
    if (!worst || v.preEnergy30msDb > worst.preEnergy30msDb) worst = { role, ...v };
  }
  return worst;
}

/** Last meaningful line of a Python traceback (the full text stays in `detail`). */
export function shortError(e) {
  const m = String(e && e.message ? e.message : e);
  const lines = m.split('\n').map((l) => l.trim()).filter(Boolean);
  const py = lines.filter((l) => /^[A-Za-z]*(Error|Exception):/.test(l)).pop();
  return (py || lines[0] || 'design failed').replace(/^PythonError:\s*/, '').slice(0, 300);
}

export function createDesignService({ store, db, toast, loadClient, newId = () => globalThis.crypto.randomUUID() }) {
  let client = null, presets = null, queued = new Set(), loadedKey = null;
  const get = () => store.get();
  const setDesign = (fn) => store.set((s) => ({ ...s, design: fn(s.design) }));
  const isPlaying = () => !!(get().audio.playing || get().audio.countdown);

  async function ensureClient() {
    if (client) return client;
    const mod = await loadClient();
    client = mod.createDesignClient();
    client.on && client.on('status', (st) => setDesign((d) => ({ ...d, workerStatus: st.status, workerSource: st.source, workerError: st.error })));
    return client;
  }

  /** Load the design session's measurements into the client once per (session, measurements, cal). */
  async function ensureLoaded(params) {
    const c = await ensureClient(), st = get();
    const key = `${st.session.id}:${params.measurementIds.join(',')}:${params.micCalId}`;
    if (loadedKey !== key) {
      const recs = [];
      for (const mid of params.measurementIds) { const m = db ? await db.measurements.get(mid) : null; if (m && m.kind !== 'verify') recs.push({ ...m, recording: null }); }
      const cal = params.micCalId && db ? await db.micCals.get(params.micCalId) : null;
      await c.loadMeasurements(st.session.id, recs, cal ? { id: cal.id, f: cal.f, db: cal.db, sha256: cal.sha256, orientation: st.session.setup.micOrientation } : null);
      loadedKey = key;
    }
    return c;
  }

  /** US-012 (architecture §13.5): predicted response of a designed variant at a position (before any verify sound). */
  async function predict(designId, positionId) {
    const rec = get().designs[designId];
    if (!rec || !rec.result || !rec.params) throw new Error('This variant has no design result yet.');
    const c = await ensureLoaded(rec.params);
    return c.predict({ ...rec.result, params: rec.result.params || rec.params }, { positionId, sessionKey: get().session.id });
  }

  /** US-012: verified vs predicted for one verify measurement (never enters the design session). */
  async function compareVerify(designId, measurement, { positionId, micAtPosition = true } = {}) {
    const rec = get().designs[designId];
    if (!rec || !rec.result || !rec.params) throw new Error('This variant has no design result yet.');
    const c = await ensureLoaded(rec.params);
    const params = rec.result.params || rec.params;
    return c.compareVerify({ ...rec.result, params }, measurement, verifyCompareOpts(params, get().session, { positionId, micAtPosition, sessionKey: get().session.id }));
  }

  /** US-024: the F-111 comparison mask (worker-design predictionMask) for the live monitor; static per design × position. */
  async function predictionMask(designId, { positionId = null } = {}) {
    const rec = get().designs[designId];
    if (!rec || !rec.result || !rec.params) throw new Error('This variant has no design result yet.');
    const c = await ensureLoaded(rec.params);
    if (typeof c.predictionMask !== 'function') return null;   // an older design client: the monitor falls back to predictedAverage
    return c.predictionMask({ ...rec.result, params: rec.result.params || rec.params }, { positionId, sessionKey: get().session.id });
  }

  async function getPresets() {
    if (presets) return presets;
    const c = await ensureClient();
    presets = await c.getPresets();
    setDesign((d) => ({ ...d, presets }));
    return presets;
  }

  /** Create default variants once a session has ≥ 3 measured positions (ux-spec §1.3 step 4). */
  async function ensureDefaults() {
    const s = get().session;
    if (!s || (s.designIds || []).length) return;
    await getPresets();
    for (const t of DEFAULT_VARIANTS) await addVariant(t, { run: false });
  }

  async function addVariant(template, { run = true, from = null } = {}) {
    const ps = await getPresets();
    const s = get().session;
    const id = newId();
    const base = from || { template, label: ps[template]?.label || TEMPLATE_LABELS[template]?.label || template, overrides: {}, allowUncalibrated: false };
    const v = { schemaVersion: 1, id, sessionId: s.id, label: from ? `${from.label} copy` : base.label, template: base.template ?? template,
      latencyBudgetMs: (base.template ?? template) === 'live' ? LIVE_BUDGET_MS : null, overrides: clone(base.overrides || {}),
      allowUncalibrated: !!base.allowUncalibrated, params: null, inputsFingerprint: null, result: null, note: '' };
    store.set((st) => ({ ...st, designs: { ...(st.designs || {}), [id]: v }, session: { ...st.session, designIds: [...(st.session.designIds || []), id], activeDesignId: st.session.activeDesignId || id } }));
    if (db) await db.designs.put(v);
    setDesign((d) => ({ ...d, selectedId: d.selectedId || id }));
    if (run) await runVariant(id);
    return id;
  }

  function currentParams(id) {
    const st = get(), v = st.designs[id];
    if (!v || !presets || !presets[v.template]) return null;
    return resolveParams(v, presets[v.template], st.session, st.measurements);
  }

  /** Is the stored result out of date (architecture §5.2 isStale)? */
  function isStale(id) {
    const st = get(), v = st.designs[id];
    if (!v || !v.result) return false;
    const p = currentParams(id);
    return !!p && fingerprint(p, st.measurements, st.session) !== v.inputsFingerprint;
  }

  async function runVariant(id) {
    if (isPlaying()) { queued.add(id); setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'queued' } } })); return; }
    const st = get(), v = st.designs[id];
    const params = currentParams(id);
    if (!params) return;
    if (!params.micCalId && !params.allowUncalibrated) { setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'needs-confirm' } } })); return; }
    if (params.measurementIds.length < 1) { setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'error', error: 'No usable measurements.' } } })); return; }
    setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'running' } } }));
    try {
      const c = await ensureLoaded(params);
      const result = await c.run(params);
      const { diagnostics, ...clean } = result || {};   // transient, never stored (architecture §4.3)
      void diagnostics;
      const fp = fingerprint(params, get().measurements, get().session);
      const rec = { ...get().designs[id], params, inputsFingerprint: fp, result: { ...clean, createdAt: clean.createdAt || new Date().toISOString() } };
      store.set((s2) => ({ ...s2, designs: { ...s2.designs, [id]: rec } }));
      if (db) await db.designs.put(rec);
      setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'done' } } }));
    } catch (e) {
      setDesign((d) => ({ ...d, variants: { ...d.variants, [id]: { status: 'error', error: shortError(e), detail: e.message } } }));
    }
  }

  /** Change a parameter override (path 'target.shelfDb'), debounced recompute (ux-spec §1.7: 300 ms). */
  let timers = {};
  function setParam(id, path, value) {
    const st = get(), v = st.designs[id];
    const keys = path.split('.'), over = clone(v.overrides || {});
    let o = over;
    for (const k of keys.slice(0, -1)) o = o[k] = isObj(o[k]) ? o[k] : {};
    o[keys.at(-1)] = value;
    const hist = st.design.history[id] || { past: [], future: [] };
    store.set((s2) => ({ ...s2, designs: { ...s2.designs, [id]: { ...v, overrides: over } },
      design: { ...s2.design, history: { ...s2.design.history, [id]: { past: [...hist.past, v.overrides || {}].slice(-50), future: [] } } } }));
    if (db) db.designs.put(get().designs[id]);
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => runVariant(id), 300);
  }

  function resetParam(id, path) {
    const v = get().designs[id];
    const over = clone(v.overrides || {});
    const keys = path.split('.');
    let o = over;
    const chain = [];
    for (const k of keys.slice(0, -1)) { if (!isObj(o[k])) return; chain.push([o, k]); o = o[k]; }
    delete o[keys.at(-1)];
    // prune containers the reset left empty (an empty `alignment.manual {}` must not count as "modified" or change the fingerprint)
    for (let i = chain.length - 1; i >= 0; i--) { const [parent, k] = chain[i]; if (isObj(parent[k]) && !Object.keys(parent[k]).length) delete parent[k]; else break; }
    store.set((s2) => ({ ...s2, designs: { ...s2.designs, [id]: { ...v, overrides: over } } }));
    if (db) db.designs.put(get().designs[id]);
    clearTimeout(timers[id]); timers[id] = setTimeout(() => runVariant(id), 300);
  }

  function undo(id, redo = false) {
    const st = get(), v = st.designs[id], h = st.design.history[id];
    if (!h) return;
    const from = redo ? h.future : h.past;
    if (!from.length) return;
    const prev = from.at(-1);
    const nh = redo ? { past: [...h.past, v.overrides], future: h.future.slice(0, -1) } : { past: h.past.slice(0, -1), future: [...h.future, v.overrides] };
    store.set((s2) => ({ ...s2, designs: { ...s2.designs, [id]: { ...v, overrides: prev } }, design: { ...s2.design, history: { ...s2.design.history, [id]: nh } } }));
    clearTimeout(timers[id]); timers[id] = setTimeout(() => runVariant(id), 300);
  }

  async function removeVariant(id) {
    store.set((st) => { const designs = { ...st.designs }; delete designs[id];
      return { ...st, designs, session: { ...st.session, designIds: st.session.designIds.filter((x) => x !== id), activeDesignId: st.session.activeDesignId === id ? null : st.session.activeDesignId },
        design: { ...st.design, selectedId: st.design.selectedId === id ? null : st.design.selectedId, compareId: st.design.compareId === id ? null : st.design.compareId } }; });
    if (db) await db.designs.delete(id);
  }

  function update(id, patch) {
    const v = get().designs[id];
    store.set((s2) => ({ ...s2, designs: { ...s2.designs, [id]: { ...v, ...patch } } }));
    if (db) db.designs.put(get().designs[id]);
  }

  // queued runs start when output ends
  let wasPlaying = false;
  store.subscribe((s) => {
    const p = !!(s.audio.playing || s.audio.countdown);
    if (wasPlaying && !p && queued.size) { const ids = [...queued]; queued.clear(); ids.forEach(runVariant); }
    wasPlaying = p;
  });

  /** Confirm "design without calibration" for every variant of the session (explicit, ux-spec §1.4). */
  function allowUncalibratedAll() {
    for (const id of get().session.designIds || []) { update(id, { allowUncalibrated: true }); runVariant(id); }
  }

  /** D-047: does the active choice include this unverified take in designs? */
  function usesUnverified(id) { return takeUseAnyway(get().session, id); }

  return { usesUnverified, allowUncalibratedAll, ensureClient, getPresets, ensureDefaults, addVariant, runVariant, setParam, resetParam, undo, removeVariant, update, isStale, currentParams, predict, compareVerify, predictionMask };
}

// ---------------------------------------------------------------------------------------------------- issue texts

/** Thin wrapper over the §6.2 templates (src/ui/issue-texts.js): { code, text, sev, action, raw }. */
export function issueText(raw, ctx) { return designIssue(raw, ctx); }

/** Variant card subtitle from what was actually designed (ux-spec §6.2): LF phase correction off when the design dropped it. */
export function variantSubtitle(template, result) {
  const base = TEMPLATE_LABELS[template]?.sub ?? '';
  const off = (result?.warnings || []).some((w) => issueCode(w) === 'ap-validation-failed');
  if (off && /LF phase correction/.test(base)) return { text: base.replace(/\s*\+\s*LF phase correction/, ' · LF phase correction off'), warn: true };
  return { text: base, warn: false };
}

/**
 * Drivers whose delay/polarity can be set manually (design-spec F-89): with a topology every driver that isn't an
 * input's alignment reference; legacy sessions: the sub. Key = driver id (legacy: legacyDriverId, as in the params).
 */
export function alignableDrivers(session) {
  const t = session?.setup?.topology;
  if (t && Array.isArray(t.drivers) && t.drivers.length) {
    const refs = new Set((t.inputs || []).map((i) => i.refDriver));
    return t.drivers.filter((d) => !refs.has(d.id)).map((d) => ({ key: d.id, name: d.name, out: d.out }));
  }
  return (session?.setup?.channels || []).filter((c) => c.kind === 'sub').map((c) => ({ key: legacyDriverId(c), legacyKey: c.role, name: c.name || c.role, out: c.out }));
}

/** US-003: positions in the average, the head cluster (MLP + ◎) and whether "Bass from head cluster" is usable (≥ 3 incl. MLP). */
export function averagingSummary(session, measurements = {}) {
  const measured = new Set(Object.values(activeMeasurements(session, measurements)).filter((m) => m.status === 'ok').map((m) => m.positionId));
  const used = [...(session?.positions || [])].sort((a, b) => a.order - b.order).filter((p) => !p.excluded && measured.has(p.id));
  const cluster = used.filter((p) => p.isMlp || p.bassCluster);
  const hasMlp = cluster.some((p) => p.isMlp);
  return { used, cluster, hasMlp, clusterUsable: cluster.length >= 3 && hasMlp };
}

/** Predicted − target spread over the correction band (variant card "Fit", dashboard deviation readout). */
export function fitRange(result) {
  const f = result?.grid?.f, d = result?.curves?.predictedMinusTarget;
  if (!f || !d) return null;
  const [lo, hi] = result.params?.correction?.bandsHz?.main || [150, 12000];
  let mn = Infinity, mx = -Infinity;
  for (let i = 0; i < f.length; i++) if (f[i] >= lo && f[i] <= hi && Number.isFinite(d[i])) { mn = Math.min(mn, d[i]); mx = Math.max(mx, d[i]); }
  return Number.isFinite(mn) ? { lo, hi, mn, mx } : null;
}

/**
 * Export staleness for the dashboard status tile (§10.2.3): 'never' | 'current' (latest export at/after the design result)
 * | 'older' (files exported before the current result). `records` = export records of this design (§13.4).
 */
export function exportState(design, records = []) {
  const mine = records.filter((r) => r.designId === design?.id);
  if (!mine.length) return { state: 'never' };
  mine.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const last = mine[0], made = design?.result?.createdAt;
  return { state: made && String(last.createdAt) < String(made) ? 'older' : 'current', at: last.createdAt };
}


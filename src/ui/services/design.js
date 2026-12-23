// Design variants (ux-spec §1.7, architecture §4): lazy design client (Pyodide), presets, params resolution, runs,
// stale detection, persistence. No design run and no Pyodide load while output plays (they queue, ux-spec §5.3).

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

/** Small deterministic hash (FNV-1a, hex) for inputsFingerprint. */
export function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * Resolve the DesignParams of a variant from its preset + overrides and the session (architecture §4.2, §5.2):
 * measurements of included positions, channels from the map, mic cal, bass-cluster tags → weighting.bass.positions.
 */
export function resolveParams(variant, preset, session, measurements) {
  const p = deepMerge(clone(preset), variant.overrides || {});
  const included = new Set(session.positions.filter((x) => !x.excluded).map((x) => x.id));
  const ms = Object.values(measurements).filter((m) => m.status === 'ok' && included.has(m.positionId));
  p.measurementIds = ms.map((m) => m.id).sort();
  p.channels = session.setup.channels.map((c) => ({ out: c.out, role: c.role, kind: c.kind }));
  p.micCalId = session.setup.micCalId ?? null;
  // with a topology (architecture §11.2): the variant's crossover/sub-HP phase goes into every crossover / protect-hp
  // edge; the topology keeps fc/order (the design warns 'phase-mismatch' if they disagree)
  if (session.setup.topology) {
    const t = clone(session.setup.topology);
    t.edges = (t.edges || []).map((e) => (e.kind === 'crossover' ? { ...e, phase: p.crossover?.phase ?? e.phase }
      : e.kind === 'protect-hp' ? { ...e, phase: p.subHighpass?.phase ?? e.phase } : e));
    p.topology = t;
  }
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

export function fingerprint(params, measurements) {
  const ev = params.measurementIds.map((id) => `${id}:${measurements[id]?.engineVersion ?? ''}`).join(',');
  return fnv(JSON.stringify({ params, ev }));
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
    return !!p && fingerprint(p, st.measurements) !== v.inputsFingerprint;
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
      const c = await ensureClient();
      const key = `${st.session.id}:${params.measurementIds.join(',')}:${params.micCalId}`;
      if (loadedKey !== key) {
        const recs = [];
        for (const mid of params.measurementIds) { const m = db ? await db.measurements.get(mid) : null; if (m) recs.push({ ...m, recording: null }); }
        const cal = params.micCalId && db ? await db.micCals.get(params.micCalId) : null;
        await c.loadMeasurements(st.session.id, recs, cal ? { id: cal.id, f: cal.f, db: cal.db, sha256: cal.sha256, orientation: st.session.setup.micOrientation } : null);
        loadedKey = key;
      }
      const result = await c.run(params);
      const { diagnostics, ...clean } = result || {};   // transient, never stored (architecture §4.3)
      void diagnostics;
      const fp = fingerprint(params, get().measurements);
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
    for (const k of keys.slice(0, -1)) { if (!isObj(o[k])) return; o = o[k]; }
    delete o[keys.at(-1)];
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

  return { allowUncalibratedAll, ensureClient, getPresets, ensureDefaults, addVariant, runVariant, setParam, resetParam, undo, removeVariant, update, isStale, currentParams };
}

// ---------------------------------------------------------------------------------------------------- issue texts

/**
 * Design warnings/errors arrive as "code: detail" strings (design.py). Known codes get a plain-language line;
 * the raw string stays available for the tooltip value. Texts pending ux-specialist review.
 */
export const ISSUE_TEXTS = {
  'band-clipped-stimulus-hp': 'Correction starts higher for this driver: below its valid band the measurement has no usable signal (tweeter protection high-pass).',
  'band-empty-stimulus-hp': 'Nothing left to correct for this driver: its whole band lies below the valid band (tweeter protection high-pass).',
  'alignment-band-narrow': 'Alignment had only ½–1 octave of valid band near the crossover; the delay is less certain.',
  'alignment-band-empty': 'Automatic alignment isn’t possible: too little valid band near the crossover. Set delay and polarity manually.',
  'alignment-manual': 'Delay and polarity are set manually (no scan).',
  'alignment-low-snr': 'The alignment band is noisy (SNR below 20 dB over more than a quarter of it); the delay may be unreliable.',
};

const sig = (x) => String(Number(Number(x).toPrecision(2))).replace('-', '−');

/** Templates that need numbers from the raw line (ux-spec §6.2: rounded to 2–3 significant digits). */
const ISSUE_TEMPLATES = {
  'ap-validation-failed': (s) => {
    const err = /GD error ([\d.]+) % > (\d+) %/.exec(s);
    const rng = /\[\s*([\d.]+)\s*,\s*([\d.]+)\s*\]\s*Hz/.exec(s);
    const at = rng ? ` at ${sig(rng[1])}–${sig(rng[2])} Hz` : '';
    const reason = (/^\s*ap-validation-failed \(([^)]*)\)/.exec(s) || [])[1] || '';
    const why = err ? `group-delay error ${Math.round(Number(err[1]))} %${at}, limit ${err[2]} %`
      : reason === 'slope-at-range-limit' ? `the slope is at its range limit${at}`
        : reason === 'stimulus-hp' ? 'the valid band doesn\u2019t reach low enough because of the protection high-pass'
          : at ? at.trim() : '';
    return `LF phase correction is off: the sub's roll-off model couldn't be confirmed${why ? ` (${why})` : ''}. Use a roll-off profile from another measurement, or leave it off.`;
  },
};

export function issueText(raw) {
  const s = String(raw ?? '');
  const m = /^\s*(?:[A-Za-z]*Error:\s*)?([a-z0-9]+(?:-[a-z0-9]+)+)\b/.exec(s);
  const code = m ? m[1] : null;
  const text = code && ISSUE_TEMPLATES[code] ? ISSUE_TEMPLATES[code](s) : code && ISSUE_TEXTS[code] ? ISSUE_TEXTS[code] : null;
  return { code, text, raw: s };
}

/** Variant card subtitle from what was actually designed (ux-spec §6.2): LF phase correction off when the design dropped it. */
export function variantSubtitle(template, result) {
  const base = TEMPLATE_LABELS[template]?.sub ?? '';
  const off = (result?.warnings || []).some((w) => issueText(w).code === 'ap-validation-failed');
  if (off && /LF phase correction/.test(base)) return { text: base.replace(/\s*\+\s*LF phase correction/, ' · LF phase correction off'), warn: true };
  return { text: base, warn: false };
}

/**
 * Drivers whose delay/polarity can be set manually (design-spec F-89): with a topology every driver that isn't an
 * input's alignment reference (key = driver id); legacy sessions: the sub (key = role).
 */
export function alignableDrivers(session) {
  const t = session?.setup?.topology;
  if (t && Array.isArray(t.drivers) && t.drivers.length) {
    const refs = new Set((t.inputs || []).map((i) => i.refDriver));
    return t.drivers.filter((d) => !refs.has(d.id)).map((d) => ({ key: d.id, name: d.name, out: d.out }));
  }
  return (session?.setup?.channels || []).filter((c) => c.kind === 'sub').map((c) => ({ key: c.role, name: c.name || c.role, out: c.out }));
}

/** US-003: positions in the average, the head cluster (MLP + ◎) and whether "Bass from head cluster" is usable (≥ 3 incl. MLP). */
export function averagingSummary(session, measurements = {}) {
  const measured = new Set(Object.values(measurements).filter((m) => m.status === 'ok').map((m) => m.positionId));
  const used = [...(session?.positions || [])].sort((a, b) => a.order - b.order).filter((p) => !p.excluded && measured.has(p.id));
  const cluster = used.filter((p) => p.isMlp || p.bassCluster);
  const hasMlp = cluster.some((p) => p.isMlp);
  return { used, cluster, hasMlp, clusterUsable: cluster.length >= 3 && hasMlp };
}

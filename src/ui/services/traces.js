// Reference traces ("snapshots", architecture §14, ux-spec §10.2.4 / §13.3): frozen copies of live RTA / Diff / live-TF
// curves for comparison. Own IDB store `traces` (architect: principle 8, the session record stays small); never a take,
// never part of a design or a verify result. ≤ 8 per kind and session. Shape = contracts validateTrace.

import { validateTrace, TRACE_MAX_POINTS, TRACES_PER_KIND_MAX } from '../../contracts/session.js';

const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** "Snap 12:44", made unique against `taken` names ("Snap 12:44 (2)"). */
export function snapshotName(at, taken = []) {
  const base = `Snap ${hhmm(at)}`;
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} (${i})`)) return `${base} (${i})`;
}

/**
 * Reduce a curve to at most `max` points on its own log-f axis (architect: ≤ the 1/48-oct display grid, a few kB):
 * consecutive points are grouped into equal log-f bins and averaged (power mean for dB values; plain mean for phase/coherence).
 */
export function reduceCurve(fHz, cols, max = TRACE_MAX_POINTS) {
  const n = fHz.length;
  if (n <= max) return { fHz: Float32Array.from(fHz), cols: Object.fromEntries(Object.entries(cols).map(([k, v]) => [k, v ? Float32Array.from(v) : v])) };
  const lo = Math.log(fHz[0]), hi = Math.log(fHz[n - 1]);
  const bin = (f) => Math.min(max - 1, Math.floor(((Math.log(f) - lo) / (hi - lo || 1)) * max));
  const groups = Array.from({ length: max }, () => []);
  for (let i = 0; i < n; i++) groups[bin(fHz[i])].push(i);
  const used = groups.filter((g) => g.length);
  const f = Float32Array.from(used, (g) => Math.exp(g.reduce((s, i) => s + Math.log(fHz[i]), 0) / g.length));
  const out = {};
  for (const [k, v] of Object.entries(cols)) {
    if (!v) { out[k] = v; continue; }
    const isDb = k === 'db';
    out[k] = Float32Array.from(used, (g) => {
      const vals = g.map((i) => v[i]).filter(Number.isFinite);
      if (!vals.length) return NaN;
      if (!isDb) return vals.reduce((s, x) => s + x, 0) / vals.length;
      return 10 * Math.log10(vals.reduce((s, x) => s + 10 ** (x / 10), 0) / vals.length);
    });
  }
  return { fHz: f, cols: out };
}

/**
 * A trace record from a live event. `source.layer`: 'rta' (mic RTA, dBFS) | 'programme-rta' | 'programme-diff' (dB) | 'tf'.
 * `ev` fields: fHz + dbfs (rta) / diffDb (diff) / magDb, phaseDeg, coherence (tf); calibrated + micCalSha; resolutionLimited.
 */
export function buildTrace({ ev, kind, source, sessionId, id, at, name, micCalSha = null }) {
  const y = source.layer === 'programme-diff' ? ev.diffDb : kind === 'livetf' ? ev.magDb : ev.dbfs;
  const cols = { db: y };
  if (kind === 'livetf') { cols.phaseDeg = ev.phaseDeg || null; cols.coherence = ev.coherence || null; }
  if (ev.resolutionLimited) cols.resolutionLimited = Float32Array.from(ev.resolutionLimited);   // Uint8Array in the event → Float32 (principle 4)
  const r = reduceCurve(ev.fHz, cols);
  const sha = ev.micCalSha || micCalSha || null;
  const calibrated = !!ev.calibrated && !!sha;
  const t = {
    schemaVersion: 1, id, sessionId, kind, name, at: at.toISOString(), source,
    fHz: r.fHz, db: r.cols.db, calibrated, micCalSha: calibrated ? sha : null, hidden: false,
  };
  if (r.cols.resolutionLimited) t.resolutionLimited = r.cols.resolutionLimited;
  if (kind === 'livetf') { if (r.cols.phaseDeg) t.phaseDeg = r.cols.phaseDeg; if (r.cols.coherence) t.coherence = r.cols.coherence; }
  return t;
}

/** Display state of a trace against the current mic cal: 'ok' | 'other-cal' (calibrated with a different cal) | 'uncalibrated'. */
export function traceCalState(t, currentSha) {
  if (!t.calibrated) return currentSha ? 'uncalibrated' : 'ok';
  return t.micCalSha === currentSha ? 'ok' : 'other-cal';
}

/** Store service: state.traces { [id]: Trace } for the open session; persistence in the IDB `traces` store. */
export function createTracesService({ store, db, toast = () => {}, newId = () => globalThis.crypto.randomUUID(), now = () => new Date() }) {
  const get = () => store.get();
  const all = () => Object.values(get().traces || {});
  const set = (fn) => store.set((s) => ({ ...s, traces: fn(s.traces || {}) }));
  const persist = async (t) => { if (db && db.traces) await db.traces.put(t); };

  /** Freeze `ev` as a new trace. Returns { ok, trace } or { ok: false, reason }. */
  async function snapshot({ ev, kind = 'rta', source }) {
    const s = get().session;
    if (!s) return { ok: false, reason: 'No session is open.' };
    if (!ev || !ev.fHz || !ev.fHz.length) return { ok: false, reason: 'Nothing to freeze yet: wait for the live curve.' };
    if (all().filter((t) => t.kind === kind).length >= TRACES_PER_KIND_MAX) return { ok: false, reason: `At most ${TRACES_PER_KIND_MAX} snapshots: delete one first.` };
    const at = now();
    const t = buildTrace({ ev, kind, source, sessionId: s.id, id: newId(), at, name: snapshotName(at, all().map((x) => x.name)), micCalSha: get().micCal?.sha256 ?? null });
    const v = validateTrace(t);
    if (!v.ok) return { ok: false, reason: `Snapshot not saved: ${v.errors.slice(0, 2).map((e) => (typeof e === 'string' ? e : `${e.path} ${e.message}`)).join('; ')}` };
    set((m) => ({ ...m, [t.id]: t }));
    await persist(t);
    toast(`Saved ${t.name}`);
    return { ok: true, trace: t };
  }
  async function update(id, patch) {
    const t = (get().traces || {})[id];
    if (!t) return;
    const n = { ...t, ...patch };
    if (!validateTrace(n).ok) return;
    set((m) => ({ ...m, [id]: n }));
    await persist(n);
  }
  const rename = (id, name) => { const v = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 64); return v ? update(id, { name: v }) : undefined; };
  const toggle = (id) => update(id, { hidden: !((get().traces || {})[id] || {}).hidden });
  /** Delete; returns the removed trace for undo (restore()). */
  async function remove(id) {
    const t = (get().traces || {})[id];
    if (!t) return null;
    set((m) => { const n = { ...m }; delete n[id]; return n; });
    if (db && db.traces) await db.traces.delete(id);
    return t;
  }
  async function restore(t) { if (!t) return; set((m) => ({ ...m, [t.id]: t })); await persist(t); }
  /** Load a session's traces into the store (session open). */
  function load(list = []) { store.set((s) => ({ ...s, traces: Object.fromEntries(list.map((t) => [t.id, t])) })); }
  return { snapshot, rename, toggle, remove, restore, load, list: all };
}

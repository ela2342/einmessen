/**
 * Speakers & routing (ux-spec §9, architecture §11.2): pure helpers on the Topology model for the Setup editor.
 * No DOM, no store. Every edit returns a NEW topology (callers write it with updateSetup).
 *
 * Model reminders: drivers[].out is 0-based; a 'crossover' edge is ONE object shared by both neighbours; speakers are UI
 * grouping only; routes are the input → driver matrix (a driver with several routes is shared = fed by their sum).
 */

import { driverConfirmed, confirmationValue, validateTopology } from '../../contracts/session.js';

/**
 * team-lead (ladder-end main thread): validateTopology memoised per topology object (and options). Topologies in the store
 * are replaced, never mutated (every writer here returns a new object; tests/unit/ui/topology-immutable.test.js runs them
 * on deep-frozen input), so one object always has the same issues. The result is frozen: callers share it.
 */
const validCache = new WeakMap();
export function validateTopologyCached(t, opts = {}) {
  if (!t || typeof t !== 'object') return validateTopology(t, opts);
  const key = JSON.stringify(opts || {});
  let m = validCache.get(t);
  if (!m) { m = new Map(); validCache.set(t, m); }
  if (!m.has(key)) m.set(key, Object.freeze(validateTopology(t, opts)));
  return m.get(key);
}

export const WAYS_BY_KIND = Object.freeze({ full: ['full'], '2way': ['low', 'high'], '3way': ['low', 'mid', 'high'], sub: ['sub'] });
export const KIND_LABEL = Object.freeze({ full: 'full-range', '2way': '2-way', '3way': '3-way', sub: 'sub' });
export const WAY_LABEL = Object.freeze({ full: 'Full', low: 'Low', mid: 'Mid', high: 'High', sub: 'Sub' });

/** §9.D defaults (UX, AE to confirm). All are examples: the UI marks them `default` until edited. */
export const DEFAULTS = Object.freeze({
  subXoHz: 100, subHpHz: 25,
  twoWayXoHz: 1600, threeWayLowXoHz: 250, threeWayHighXoHz: 2500,
  order: 4, xoPhase: 'zero', hpPhase: 'minimum',
});

/** Templates (§9.3 / §9.D). `inputs` = programme channels; `mains` = speaker kind per main; `sub` = shared sub. */
export const TEMPLATES = Object.freeze([
  { id: '2.0', label: '2.0 stereo', inputs: ['L', 'R'], mains: 'full', sub: false },
  { id: '2.1', label: '2.1 — L/R mains + shared sub', inputs: ['L', 'R'], mains: 'full', sub: true },
  { id: '2way', label: '2-way active stereo', inputs: ['L', 'R'], mains: '2way', sub: false },
  { id: '2way-sub', label: '2-way active + sub', inputs: ['L', 'R'], mains: '2way', sub: true },
  { id: '3way-sub', label: '3-way active + sub', inputs: ['L', 'R'], mains: '3way', sub: true },
  { id: 'lcr-sub', label: 'L C R + sub', inputs: ['L', 'C', 'R'], mains: 'full', sub: true },
  { id: 'custom', label: 'Custom (empty)', inputs: [], mains: null, sub: false },
]);

const clone = (t) => JSON.parse(JSON.stringify(t));

export function emptyTopology() {
  return { inputs: [], speakers: [], drivers: [], edges: [], routes: [], timingRefDriver: '' };
}

/** A fresh id with `prefix` that isn't used by any entity of `t`. */
export function freshId(t, prefix) {
  const used = new Set([...(t.inputs || []), ...(t.drivers || []), ...(t.edges || []), ...(t.speakers || [])].map((x) => x.id));
  for (let i = 1; ; i++) { const id = `${prefix}-${i}`; if (!used.has(id)) return id; }
}

const uniqueName = (taken, base) => {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
};

/**
 * The next free output (0-based): outputs the safety profile allows first, then any other output below maxOut.
 * Returns null when every output is used.
 */
export function nextFreeOutput(t, { allowed = null, maxOut = 8 } = {}) {
  const used = new Set(t.drivers.map((d) => d.out));
  const pref = (allowed || []).filter((o) => o < maxOut && !used.has(o)).sort((a, b) => a - b);
  if (pref.length) return pref[0];
  for (let o = 0; o < maxOut; o++) if (!used.has(o)) return o;
  return null;
}

const edge = (t, kind, fcHz, phase) => {
  const e = { id: freshId(t, kind === 'crossover' ? 'xo' : kind === 'protect-hp' ? 'hp' : 'lp'), kind, fcHz, type: 'lr', order: DEFAULTS.order, phase };
  t.edges.push(e);
  return e.id;
};

/** The shared sub crossover of a topology (the edge used as `high` by a sub driver), or null. */
export function subCrossover(t) {
  for (const d of t.drivers) if (d.way === 'sub' && d.band.high) {
    const e = t.edges.find((x) => x.id === d.band.high && x.kind === 'crossover');
    if (e) return e.id;
  }
  return null;
}

/**
 * Add a speaker of `kind` that plays `inputIds` (default: the first input without a main speaker; a sub plays all inputs).
 * Ways, crossovers between ways, the sub crossover / protection HP and the next free outputs come from §9.D.
 * opts: { name, inputIds, allowed, maxOut }.
 */
export function addSpeaker(t0, kind, opts = {}) {
  const t = clone(t0);
  if (!WAYS_BY_KIND[kind]) throw new Error(`unknown speaker kind ${kind}`);
  t.speakers = t.speakers || [];
  const mainsOf = (inputId) => t.speakers.filter((sp) => sp.kind !== 'sub' && sp.drivers.some((id) => t.routes.some((r) => r.driver === id && r.input === inputId)));
  let inputIds = opts.inputIds;
  if (!inputIds) {
    if (kind === 'sub') inputIds = t.inputs.map((i) => i.id);
    else { const free = t.inputs.find((i) => !mainsOf(i.id).length); inputIds = free ? [free.id] : t.inputs.slice(0, 1).map((i) => i.id); }
  }
  const inNames = inputIds.map((id) => t.inputs.find((i) => i.id === id)?.name).filter(Boolean);
  const takenSp = new Set(t.speakers.map((s) => s.name));
  const name = opts.name || uniqueName(takenSp, kind === 'sub' ? 'Sub' : `Main ${inNames.join('+') || ''}`.trim());
  const sp = { id: freshId(t, 'spk'), name, kind, drivers: [] };
  t.speakers.push(sp);

  const ways = WAYS_BY_KIND[kind];
  // crossovers between the ways of this box (one shared edge each)
  const inner = kind === '2way' ? [edge(t, 'crossover', DEFAULTS.twoWayXoHz, DEFAULTS.xoPhase)]
    : kind === '3way' ? [edge(t, 'crossover', DEFAULTS.threeWayLowXoHz, DEFAULTS.xoPhase), edge(t, 'crossover', DEFAULTS.threeWayHighXoHz, DEFAULTS.xoPhase)] : [];
  const hasSub = t.drivers.some((d) => d.way === 'sub');
  let subXo = subCrossover(t);
  const takenDrv = new Set(t.drivers.map((d) => d.name));
  ways.forEach((way, i) => {
    const out = nextFreeOutput(t, opts);
    const d = {
      id: freshId(t, 'drv'), name: uniqueName(takenDrv, ways.length > 1 ? `${name} ${WAY_LABEL[way]}` : name), out: out ?? t.drivers.length,
      way, protectionHpHz: null, band: { low: i > 0 ? inner[i - 1] : null, high: i < ways.length - 1 ? inner[i] : null },
      trimDb: 0, group: kind === 'sub' ? 'Sub' : 'Mains',
    };
    takenDrv.add(d.name);
    if (way === 'sub') {
      if (!subXo) subXo = edge(t, 'crossover', DEFAULTS.subXoHz, DEFAULTS.xoPhase);
      d.band = { low: edge(t, 'protect-hp', DEFAULTS.subHpHz, DEFAULTS.hpPhase), high: subXo };
    }
    t.drivers.push(d);
    sp.drivers.push(d.id);
    for (const input of inputIds) t.routes.push({ input, driver: d.id, gainDb: 0 });
  });
  // a new sub: the lowest way of every main speaker gets the sub crossover as its low edge (if still open)
  if (kind === 'sub' && !hasSub) linkMainsToSub(t, subXo);
  // a new main next to an existing sub: its lowest way joins the sub crossover
  if (kind !== 'sub' && hasSub && subXo) { const low = t.drivers.find((d) => d.id === sp.drivers[0]); if (low.band.low === null) low.band.low = subXo; }
  fixRefs(t);
  return t;
}

function linkMainsToSub(t, xo) {
  for (const sp of t.speakers) {
    if (sp.kind === 'sub') continue;
    const low = t.drivers.find((d) => d.id === sp.drivers[0]);
    if (low && low.band.low === null) low.band.low = xo;
  }
}

/** Keep refs valid after an edit: input refDriver (a main it feeds, else any), timingRefDriver (a main, else any). */
export function fixRefs(t) {
  const fed = (inputId) => t.routes.filter((r) => r.input === inputId).map((r) => r.driver);
  const isMain = (id) => { const d = t.drivers.find((x) => x.id === id); return d && d.way !== 'sub'; };
  for (const i of t.inputs) {
    const ds = fed(i.id);
    if (!ds.includes(i.refDriver)) i.refDriver = ds.find(isMain) || ds[0] || null;   // feeds nothing → null (only 'input-unrouted')
  }
  if (!t.drivers.some((d) => d.id === t.timingRefDriver)) t.timingRefDriver = (t.drivers.find((d) => d.way !== 'sub') || t.drivers[0] || {}).id || '';
  // drop edges no driver uses any more
  const usedEdges = new Set(t.drivers.flatMap((d) => [d.band.low, d.band.high]).filter(Boolean));
  t.edges = t.edges.filter((e) => usedEdges.has(e.id));
  return t;
}

/** Build a template topology (§9.D). opts: { allowed, maxOut }. */
export function fromTemplate(id, opts = {}) {
  const tpl = TEMPLATES.find((x) => x.id === id);
  if (!tpl) throw new Error(`unknown template ${id}`);
  let t = emptyTopology();
  t.inputs = tpl.inputs.map((n) => ({ id: `in-${n}`, name: n, refDriver: null }));
  if (tpl.mains) for (const inp of t.inputs) t = addSpeaker(t, tpl.mains, { ...opts, inputIds: [inp.id], name: `Main ${inp.name}` });
  if (tpl.sub) t = addSpeaker(t, 'sub', { ...opts, name: 'Sub' });
  return fixRefs(t);
}

/** Remove a speaker and its drivers (their routes go too). */
export function removeSpeaker(t0, spId) {
  const t = clone(t0);
  const sp = t.speakers.find((s) => s.id === spId);
  if (!sp) return t;
  const ids = new Set(sp.drivers);
  t.speakers = t.speakers.filter((s) => s.id !== spId);
  t.drivers = t.drivers.filter((d) => !ids.has(d.id));
  t.routes = t.routes.filter((r) => !ids.has(r.driver));
  return fixRefs(t);
}

/** Set which inputs a speaker plays (all its drivers get exactly these routes; existing gains are kept). */
export function setSpeakerInputs(t0, spId, inputIds) {
  const t = clone(t0);
  const sp = t.speakers.find((s) => s.id === spId);
  if (!sp) return t;
  for (const dId of sp.drivers) {
    const keep = new Map(t.routes.filter((r) => r.driver === dId).map((r) => [r.input, r.gainDb]));
    t.routes = t.routes.filter((r) => r.driver !== dId);
    for (const i of inputIds) t.routes.push({ input: i, driver: dId, gainDb: keep.get(i) ?? 0 });
  }
  return fixRefs(t);
}

export function renameSpeaker(t0, spId, name) {
  const t = clone(t0);
  const sp = t.speakers.find((s) => s.id === spId);
  const clean = String(name || '').trim();
  if (!sp || !clean || t.speakers.some((s) => s.id !== spId && s.name === clean)) return t0;
  const old = sp.name;
  sp.name = clean;
  // drivers that still carry the default `{speaker} {way}` name follow the rename
  for (const id of sp.drivers) {
    const d = t.drivers.find((x) => x.id === id);
    if (!d) continue;
    const suffix = sp.drivers.length > 1 ? ` ${WAY_LABEL[d.way]}` : '';
    if (d.name === `${old}${suffix}`) d.name = `${clean}${suffix}`;
  }
  return t;
}

/** Patch one driver. */
export function setDriver(t0, driverId, patch) {
  const t = clone(t0);
  const d = t.drivers.find((x) => x.id === driverId);
  if (d) Object.assign(d, patch);
  return t;
}

/**
 * Assign output `out` to a driver. If another driver uses it, the two swap (one click, undoable: the caller keeps
 * the previous topology). Returns the new topology.
 */
export function assignOutput(t0, driverId, out) {
  const t = clone(t0);
  const d = t.drivers.find((x) => x.id === driverId);
  if (!d) return t;
  const other = t.drivers.find((x) => x.out === out && x.id !== driverId);
  if (other) other.out = d.out;
  d.out = out;
  return t;
}

/** Swap two outputs (identification found them the wrong way round). */
export function swapOutputs(t0, outA, outB) {
  const t = clone(t0);
  for (const d of t.drivers) { if (d.out === outA) d.out = outB; else if (d.out === outB) d.out = outA; }
  return t;
}

export function setEdge(t0, edgeId, patch) {
  const t = clone(t0);
  const e = t.edges.find((x) => x.id === edgeId);
  if (e) Object.assign(e, patch);
  return t;
}

/** Set (or clear with null) a driver's own protection edge on `side` ('low' → protect-hp, 'high' → protect-lp). */
export function setProtection(t0, driverId, side, fcHz) {
  const t = clone(t0);
  const d = t.drivers.find((x) => x.id === driverId);
  if (!d) return t;
  const cur = t.edges.find((e) => e.id === d.band[side]);
  if (cur && cur.kind === 'crossover') return t0;   // a crossover is edited as a crossover, not replaced here
  if (fcHz === null) d.band[side] = null;
  else if (cur) cur.fcHz = fcHz;
  else d.band[side] = edge(t, side === 'low' ? 'protect-hp' : 'protect-lp', fcHz, DEFAULTS.hpPhase);
  return fixRefs(t);
}

/**
 * AD §26 RT-3: removing a driver's lower protection edge must not remove its stimulus protection. The driver keeps the
 * HP it is played with now (`currentHpHz`, the projected channel's) as its own limit `protectionHpHz` (never lowered).
 */
export function removeLowerEdgeKeepingLimit(t0, driverId, currentHpHz) {
  let t = setProtection(t0, driverId, 'low', null);
  const d = t.drivers.find((x) => x.id === driverId);
  if (d && currentHpHz != null) t = setDriver(t, driverId, { protectionHpHz: Math.max(d.protectionHpHz ?? 0, currentHpHz) });
  return t;
}

/** Crossover display names `XO1`, `XO2`, … in edge order; protection edges get `HP`/`LP`. */
export function edgeNames(t) {
  const out = {};
  const xos = t.edges.filter((e) => e.kind === 'crossover').sort((a, b) => a.fcHz - b.fcHz || t.edges.indexOf(a) - t.edges.indexOf(b));
  xos.forEach((e, i) => { out[e.id] = `XO${i + 1}`; });   // numbered low → high, so XO1 is always the lowest crossover
  for (const e of t.edges) if (e.kind !== 'crossover') out[e.id] = e.kind === 'protect-hp' ? 'HP' : 'LP';
  return out;
}

/**
 * Identification results that still hold after a topology change (§9.E): an entry survives only if its driver still
 * exists with the same output, way and name. Returns the pruned `setup.identify` map.
 */
export function pruneIdentify(identify, before, after) {
  if (!identify) return identify;
  const old = new Map((before?.drivers || []).map((d) => [d.id, d]));
  const out = {};
  for (const [id, r] of Object.entries(identify)) {
    const a = after.drivers.find((d) => d.id === id), b = old.get(id);
    if (a && b && a.out === b.out && a.way === b.way && a.name === b.name) out[id] = r;
  }
  return out;
}

/** Drivers (names) that use an edge, with the side: for the "Shared by …" popover line. */
export function edgeUsers(t, edgeId) {
  const out = [];
  for (const d of t.drivers) {
    if (d.band.low === edgeId) out.push({ driver: d, side: 'low' });
    if (d.band.high === edgeId) out.push({ driver: d, side: 'high' });
  }
  return out;
}

export const speakerOf = (t, driverId) => (t.speakers || []).find((s) => s.drivers.includes(driverId)) || null;
export const inputsOf = (t, driverId) => t.routes.filter((r) => r.driver === driverId).map((r) => r.input);

/** Palette slot per speaker (speaker order; ux-spec §9.B), repeating after 8. */
export function speakerPalette(t) {
  const out = {};
  (t.speakers || []).forEach((s, i) => { out[s.id] = i % 8; });
  return out;
}

/** Way pattern (§9.B): low solid, mid dashed, high dotted; full/sub solid. */
export const wayPattern = (way) => (way === 'mid' ? 'dashed' : way === 'high' ? 'dotted' : 'solid');

/** Band of a driver in Hz: { lo, hi, loOrder, hiOrder } (lo 0 / hi Infinity = open). */
export function driverBand(t, d) {
  const e = (id) => t.edges.find((x) => x.id === id);
  const lo = e(d.band.low), hi = e(d.band.high);
  return { lo: lo ? lo.fcHz : 0, hi: hi ? hi.fcHz : Infinity, loOrder: lo ? lo.order : 0, hiOrder: hi ? hi.order : 0,
    loKind: lo ? lo.kind : null, hiKind: hi ? hi.kind : null };
}

/** Bands per input (§9.1 band strip): [{ input, bars: [{ driver, lo, hi, … }] }] sorted by lower edge. */
export function bandsPerInput(t) {
  return t.inputs.map((input) => {
    const bars = t.routes.filter((r) => r.input === input.id)
      .map((r) => t.drivers.find((d) => d.id === r.driver)).filter(Boolean)
      .map((d) => ({ driver: d, ...driverBand(t, d) })).sort((a, b) => a.lo - b.lo);
    return { input, bars };
  });
}

/**
 * Stimulus limits the user must confirm (§9.D, E-03b; D-058 SAFE-3): a `high` (tweeter) way always (`protectionHpHz` stays
 * null until then; the UI pre-fills XO/2), and ANY driver whose `protectionHpHz` is entered but not confirmed (the engine
 * refuses it with 'protection-unconfirmed'). Returns the value to confirm, or null when no confirmation is needed.
 */
export function stimulusConfirmNeeded(t, d) {
  if (d.protectionHpHz != null && protectionConfirmedNow(d)) return null;
  if (d.protectionHpHz != null) return d.protectionHpHz;   // set but not confirmed (typed, imported): confirm that value
  if (d.way !== 'high') return null;
  const lo = t.edges.find((e) => e.id === d.band.low);
  return lo ? Math.round(lo.fcHz / 2) : null;
}

/** D-058 SAFE-3: drivers with an entered but unconfirmed protection high-pass (they never play until confirmed). */
export function unconfirmedProtection(t) {
  return (t?.drivers || []).filter((d) => d.protectionHpHz != null && !protectionConfirmedNow(d));
}

/**
 * Set or clear a driver's protection high-pass. IC-2/IC-4 (AD §54, architecture §3.1): a confirmation is a person's
 * statement about THIS output, stored as the binding the UI's confirm handler made (bindConfirmation, on the click);
 * without a binding the value is stored unconfirmed (it then never plays until confirmed).
 */
export function setProtectionHp(t, driverId, hz, binding = null) {
  return setDriver(t, driverId, hz == null ? { protectionHpHz: null, protectionConfirmed: false } : { protectionHpHz: hz, protectionConfirmed: binding || false });
}

// ---------------------------------------------------------------------------- IC-2: confirmation status (display + guards)

let identityOf = () => null;
let importedOf = () => [];
/** BUG-068: the session's drivers whose confirmations were cleared by an import (session.importedUnconfirmed). */
export function setConfirmImported(fn) { importedOf = typeof fn === 'function' ? fn : () => []; }
/** The audio service registers the open output's identity ({ deviceId, label }; null while closed). */
export function setConfirmIdentity(fn) { identityOf = typeof fn === 'function' ? fn : () => null; }
export const confirmIdentity = () => { try { return identityOf(); } catch { return null; } };

const isBindingObj = (b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.outputKey === 'string';
const sameValue = (b, d) => { const v = confirmationValue('protection', d); return isBindingObj(b) && b.value && Object.keys(v).every((k) => Object.is(b.value[k], v[k])) && Object.keys(b.value).length === Object.keys(v).length; };
const labelOfKey = (k) => { try { const a = JSON.parse(k); return Array.isArray(a) && typeof a[1] === 'string' ? a[1] : null; } catch { return null; } };

/**
 * A driver's protection confirmation (QE 4: exact). → { state: 'none' | 'confirmed' | 'reconfirm' | 'unconfirmed', reason?, device? }
 * - with an open output: confirmed only if the binding is valid for THIS output and the current value (contracts);
 * - audio closed: a binding whose value still matches shows as confirmed (the governor re-checks at every start);
 * - a legacy `true` (IC-3), or a binding made on another output, needs re-confirmation ('legacy' / 'device');
 * - an edited value voids it (value mismatch → unconfirmed).
 */
export function protectionStatus(d, identity = confirmIdentity()) {
  if (!d || d.protectionHpHz == null) return { state: 'none' };
  const b = d.protectionConfirmed;
  if (identity ? driverConfirmed(d, 'protection', identity) : sameValue(b, d)) return { state: 'confirmed' };
  if (b === true) return { state: 'reconfirm', reason: 'legacy' };
  if (isBindingObj(b) && sameValue(b, d)) return { state: 'reconfirm', reason: 'device', device: labelOfKey(b.outputKey) };
  if (!b) { let ids = []; try { ids = importedOf() || []; } catch { ids = []; } if (ids.includes(d.id)) return { state: 'reconfirm', reason: 'file' }; }   // BUG-068
  return { state: 'unconfirmed' };
}

/** ux-spec §5.6 (AD §54 IC-1…IC-3): the re-confirm prompt for a 'reconfirm' status, or null. */
export function reconfirmText(st) {
  if (!st || st.state !== 'reconfirm') return null;
  const reason = st.reason === 'file' ? 'this session comes from a file'
    : st.reason === 'device' ? `this session was set up with another audio device (${st.device || 'unknown device'})`
      : 'this session was saved by an older einmessen version';
  return `! Confirm the protection limits for this rig: ${reason}. The values are kept as proposals; check them against your speakers' data sheets, then confirm.`;
}
export const protectionConfirmedNow = (d) => protectionStatus(d).state === 'confirmed';

// ------------------------------------------------------------------------- SAFE-2 power data (BUG-069, AE E-90 v1.63)

export const PE_MAX_RANGE = Object.freeze([0.5, 5000]);
export const Z_MIN_RANGE = Object.freeze([1, 32]);
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

/** Store a driver's power data; with a binding from the confirm click it counts, otherwise it's entered but unconfirmed. */
export function setPowerData(t, driverId, { peMaxW, zMinOhm }, binding = null) {
  return setDriver(t, driverId, { peMaxW: fin(peMaxW) ? peMaxW : null, zMinOhm: fin(zMinOhm) ? zMinOhm : null, peMaxConfirmed: binding || false });
}
/** The Confirm button's disabled reason (ux-spec §5.6), or null. */
export function powerInputWhy(pe, z) {
  if (!fin(pe) || !fin(z)) return 'Enter both values first (rated power and minimum impedance).';
  if (pe < PE_MAX_RANGE[0] || pe > PE_MAX_RANGE[1]) return 'Rated power must be 0.5–5000 W.';
  if (z < Z_MIN_RANGE[0] || z > Z_MIN_RANGE[1]) return 'Minimum impedance must be 1–32 Ω.';
  return null;
}
const samePower = (b, d) => { const v = confirmationValue('power', d); return isBindingObj(b) && b.value && Object.keys(b.value).length === Object.keys(v).length && Object.keys(v).every((k) => Object.is(b.value[k], v[k])); };
/**
 * → { state: 'none' (no values) | 'confirmed' | 'reconfirm' (reason legacy/device/file) | 'unconfirmed' (entered/edited/incomplete) }.
 * Same rules as protectionStatus: valid only for this output, this position and these exact values (QE 4).
 */
export function powerStatus(d, identity = confirmIdentity()) {
  if (!d || (!fin(d.peMaxW) && !fin(d.zMinOhm))) return { state: 'none' };
  if (!fin(d.peMaxW) || !fin(d.zMinOhm)) return { state: 'unconfirmed' };
  const b = d.peMaxConfirmed;
  if (identity ? driverConfirmed(d, 'power', identity) : samePower(b, d)) return { state: 'confirmed' };
  if (b === true) return { state: 'reconfirm', reason: 'legacy' };
  if (isBindingObj(b) && samePower(b, d)) return { state: 'reconfirm', reason: 'device', device: labelOfKey(b.outputKey) };
  if (!b) { let ids = []; try { ids = importedOf() || []; } catch { ids = []; } if (ids.includes(d.id)) return { state: 'reconfirm', reason: 'file' }; }
  return { state: 'unconfirmed' };
}
/** L_max = 10·log10(Pe/4 · Z) − chain gain (dBFS RMS); null without a chain gain (then only the cap applies). */
export function powerLimitDbfs(d, chainGainDb) {
  if (!fin(d?.peMaxW) || !fin(d?.zMinOhm) || !fin(chainGainDb)) return null;
  return 10 * Math.log10((d.peMaxW / 4) * d.zMinOhm) - chainGainDb;
}
const dB1 = (x) => (Math.floor(x * 10 + 1e-9) / 10).toFixed(1).replace('-', '−');   // a limit is shown rounded DOWN (never suggests louder)
const nf = (x) => String(x);
/** ux-spec §5.6 state line for the power data. */
export function powerStateText(st, d) {
  if (st.state === 'none') return 'ⓘ No power data: only the level cap limits this driver.';
  if (st.state === 'confirmed') return `✓ power data confirmed · ${nf(d.peMaxW)} W, ${nf(d.zMinOhm)} Ω`;
  if (st.state === 'reconfirm') {
    const reason = st.reason === 'file' ? 'this session comes from a file' : st.reason === 'device' ? `this session was set up with another audio device (${st.device || 'unknown device'})` : 'this session was saved by an older einmessen version';
    return `! Confirm the power data for this rig: ${reason}.`;
  }
  return "! Power data entered but not confirmed: it doesn't count until you confirm it.";
}
/**
 * ux-spec v1.166 §5.6 limit line (owner 2026-12-25): one source, this output's chain gain as the user entered it in
 * Speakers & routing (topology.outChainGainDb). lMax = the power limit from it (null = no chain gain: the driver is
 * refused at every level); cap = the level cap. Unconfirmed or empty data: no power limit.
 */
export function powerLimitText(lMax, state = 'confirmed', { cap = null, driver = 'This driver', out = null } = {}) {
  if (state !== 'confirmed') return 'No power limit: the level cap applies.';
  if (lMax === null) return noChainGainText(driver, out);
  if (Number.isFinite(cap) && lMax >= cap) return `Limit ${dB1(cap)} dBFS (level cap; the power limit ${dB1(lMax)} dBFS isn't reached)`;
  return `Limit ${dB1(lMax)} dBFS (from your power data and this output's chain gain)`;
}
const noChainGainText = (driver, out = null) => `✕ Doesn't play: ${driver} has confirmed power data, but no chain gain is entered for ${Number.isInteger(out) ? `output ${out + 1}` : 'its output'} (how much your mixer, processor and amplifier raise it), so einmessen can't work out which test level stays within the driver's rating. Two ways out: enter this output's chain gain in Setup → Speakers & routing, next to the power data; or press "Remove power data" for ${driver}, so it plays without a power limit and only the level cap applies.`;
/** ux-spec v1.166: the hint next to "Confirm power data" while this output has no chain gain. */
export const POWER_CONFIRM_BLOCKS = 'Without a chain gain for this output, confirming blocks this driver. Enter it next to the power data.';
/** ux-spec v1.166: the hint under the Chain gain field. */
export const CHAIN_GAIN_HINT = 'Optional. Only used for drivers with confirmed power data: einmessen then keeps them within a quarter of their rating.';
/**
 * Owner 2026-12-25 / architecture §19.4 (BUG-112): an output's chain gain, user-entered in Speakers & routing:
 * topology.outChainGainDb = { [out as decimal string]: dB } (dB from einmessen's sample level to that output's speaker
 * terminals; shared by all drivers on the output). → the number, or null when not entered. Shape only, no range check.
 */
export function chainGainOf(t, out) {
  const v = t && t.outChainGainDb ? t.outChainGainDb[String(out)] : undefined;
  return fin(v) ? v : null;
}
/** Sets (a number) or clears (anything else) output `out`'s chain gain. No range check, no confirmation (owner). */
export function setChainGain(t0, out, db) {
  const t = clone(t0);
  const m = { ...(t.outChainGainDb || {}) };
  if (fin(db)) m[String(out)] = db; else delete m[String(out)];
  if (Object.keys(m).length) t.outChainGainDb = m; else delete t.outChainGainDb;
  return t;
}
/** ux-spec §5.6 plausibility warnings (never a refusal). */
export function powerWarnings(d) {
  const out = [];
  if (fin(d?.zMinOhm) && d.zMinOhm < 2) out.push(`! ${nf(d.zMinOhm)} Ω is unusually low for a speaker; check that it's Re from the data sheet.`);
  if (fin(d?.zMinOhm) && d.zMinOhm > 16) out.push(`! ${nf(d.zMinOhm)} Ω is unusually high; most drivers are 2–16 Ω. Check that it's Re, not a system value.`);
  if (fin(d?.peMaxW) && d.peMaxW < 1) out.push(`! ${nf(d.peMaxW)} W is unusually low; check that it's this driver's thermal rating.`);
  if (fin(d?.peMaxW) && d.peMaxW > 2000 && (d.way === 'high' || d.way === 'mid')) out.push(`! ${nf(d.peMaxW)} W is unusually high for a tweeter or mid; that's probably a system or program rating. Use the driver's own thermal rating.`);
  return out;
}
/** ux-spec §5.6 texts for the engine's SAFE-2 refusals. */
export function driverLimitText(code, { driver = 'this driver', limitDbfs = null, levelDbfs = null, out = null } = {}) {
  if (code === 'driver-limit-below-floor') return `✕ Not started: with these power values and this chain gain, even einmessen's quietest test level would be too much for ${driver}. Check the values (the thermal “Pe” rating, Re) and your amplifier gain.`;
  if (code === 'level-above-driver-limit') {   // ux-spec v1.76 §5.6: the engine refuses (nothing played)
    const lm = limitDbfs === null ? '—' : dB1(limitDbfs);
    return `✕ Not started: ${levelDbfs === null ? '—' : (Math.round(levelDbfs * 10) / 10).toFixed(1).replace('-', '−')} dBFS is above ${driver}'s power limit (${lm} dBFS, a quarter of its rated power). Lower the level or that driver's trim to ${lm} dBFS or below. Nothing was played.`;
  }
  if (code === 'driver-limit-unknown-gain') return noChainGainText(driver, out);   // v1.166
  if (code === 'driver-limit-stop') return `ⓘ Limited to ${limitDbfs === null ? '—' : dB1(limitDbfs)} dBFS by ${driver}'s power rating.`;   // the level control's stop reason
  return null;
}

// ------------------------------------------------------------------------------------------- legacy channel map bridge

const LEGACY_ROLE = (d, t) => {
  // owner-equivalent topologies keep the legacy roles L / R / Sub (plan role, colours, legacy design path)
  const ins = inputsOf(t, d.id).map((id) => t.inputs.find((i) => i.id === id)?.name);
  if (d.way === 'sub') return 'Sub';
  if (ins.length === 1 && ['L', 'R', 'C'].includes(ins[0]) && (d.way === 'full')) return ins[0];
  return d.name;
};

/**
 * Projection Topology → legacy `setup.channels` (+ timingRefOut) so measure / ladder / identify / live keep working.
 * `hpFor(driver, topology)` = the engine's requiredStimulusHpHz (throws for an unprotected HF driver → null here; the
 * topology validation reports `unprotected-hf-driver` and blocks output).
 */
export function channelsFromTopology(t, hpFor = () => null) {
  const pal = speakerPalette(t);
  const channels = [...t.drivers].sort((a, b) => a.out - b.out).map((d) => {
    const sp = speakerOf(t, d.id);
    let hp = null;
    try { hp = hpFor(d, t) ?? null; } catch { hp = null; }
    // AD §27 RT-3b: the per-output protection floor raises the HP (the engine uses the same max)
    const floor = t.outProtection ? t.outProtection[String(d.out)] : undefined;
    if (typeof floor === 'number' && (hp === null || floor > hp)) hp = floor;
    return { out: d.out, role: LEGACY_ROLE(d, t), kind: d.way === 'sub' ? 'sub' : 'main', name: d.name, group: d.group || 'Mains',
      chainGainDb: d.chainGainDb ?? null, trimDb: d.trimDb ?? 0, driverId: d.id, way: d.way, ...(sp ? { palette: pal[sp.id] } : {}),
      ...(hp != null ? { stimulusHpHz: hp } : {}) };
  });
  const ref = t.drivers.find((d) => d.id === t.timingRefDriver);
  return { channels, timingRefOut: ref ? ref.out : (channels.find((c) => c.kind === 'main')?.out ?? null) };
}

// The ONE legacy channel map → topology projection lives in src/contracts/session.js (architecture §11.2; shared with the
// engine). Re-exported here unchanged so UI callers keep their imports.
export { topologyFromChannels, legacyDriverId, legacyInputMap, blackBoxTopology, topologyDescribed, describedMarkerValid } from '../../contracts/session.js';   // D-065: no LEGACY_EDGES

// ------------------------------------------------------------------------------------------------- validation texts

const fmtHz = (f) => (f >= 1000 ? `${String(+(f / 1000).toFixed(2))} kHz` : `${Math.round(f)} Hz`);   // 1250 → 1.25 kHz, never rounded up

/**
 * Plain-language text per validateTopology issue (ux-spec §9.4). Returns { text, where } where `where` names the UI spot
 * ('name', 'out', 'ref', 'input', 'row', 'timing', 'edge', 'strip', 'sigma', 'way', 'card', 'summary', 'field').
 */
export function topologyIssueText(issue, t) {
  const drv = (id) => t.drivers.find((d) => d.id === id);
  const inp = (id) => t.inputs.find((i) => i.id === id);
  const spk = (id) => (t.speakers || []).find((s) => s.id === id);
  const nameOf = (id) => drv(id)?.name || inp(id)?.name || spk(id)?.name || id;
  const d = drv(issue.id);
  switch (issue.code) {
    case 'duplicate-name': return { where: 'name', text: `Name already used by another ${issue.entity === 'input' ? 'input' : 'driver'}.` };
    case 'duplicate-output': {
      const other = t.drivers.find((x) => d && x.out === d.out && x.id !== d.id);
      return { where: 'out', text: `Output ${d ? d.out + 1 : '?'} is already used by ${other ? other.name : 'another driver'}.` };
    }
    case 'output-out-of-range': {
      const m = /device's (\d+) outputs/.exec(issue.message || '');
      return { where: 'out', text: `Output ${d ? d.out + 1 : '?'} doesn't exist on this device${m ? ` (${m[1]} outputs)` : ''}.` };
    }
    case 'unknown-ref': case 'ref-driver-not-routed': return { where: 'ref', text: 'Reference driver must be one this input feeds.' };
    case 'input-unrouted': return { where: 'input', text: `${nameOf(issue.id)} feeds no driver. Fine if it's an unused programme channel.` };
    case 'driver-unrouted': return { where: 'row', text: `${nameOf(issue.id)} gets no input; no filter is exported for it.` };
    case 'timing-ref-missing': return { where: 'timing', text: 'Pick one driver as the timing reference for measurement runs.' };
    case 'band-invalid': return { where: 'edge', text: 'Low edge must be below the high edge.' };
    case 'xo-mismatch': {
      const f = mismatchFix(t, issue);
      if (f && f.fLower && f.fUpper) return { where: 'edge', text: `${f.lower.name} and ${f.upper.name} should share one crossover (${fmtHz(f.fLower)} vs ${fmtHz(f.fUpper)}).` };
      return { where: 'edge', text: 'These drivers should share one crossover here. Link them to the same ⇄ edge.' };
    }
    case 'band-gap': case 'band-overlap': {
      const input = inp(issue.id), msg = issue.message || '';
      const pair = t.drivers.filter((x) => msg.includes(x.id)).sort((p, q) => msg.indexOf(p.id) - msg.indexOf(q.id));
      const [a, b] = pair.map((x) => ({ d: x, ...driverBand(t, x) }));
      const inName = input ? input.name : issue.id;
      if (!a || !b) return { where: 'strip', text: `${issue.code === 'band-gap' ? 'Gap' : 'Overlap'} between two drivers for input ${inName}.` };
      if (issue.code === 'band-gap') return { where: 'strip', text: `Gap ${fmtHz(a.hi)}–${fmtHz(b.lo)} between ${a.d.name} and ${b.d.name} for input ${inName}.` };
      const range = a.hi === Infinity ? `above ${fmtHz(b.lo)}` : `${fmtHz(b.lo)}–${fmtHz(a.hi)}`;
      return { where: 'strip', text: `${a.d.name} and ${b.d.name} overlap ${range} for input ${inName}.` };
    }
    case 'shared-driver': {
      const ins = inputsOf(t, issue.id).map((id) => inp(id)?.name || id);
      return { where: 'sigma', text: `Fed by the sum of ${ins.join(' + ')}. Your playback system must sum them (see export notes).` };
    }
    case 'unprotected-hf-driver': return { where: 'way', text: `${d ? d.name : 'This driver'} is a ${d ? d.way : 'mid/high'} way without a lower edge or protection filter. Set one before it can play.` };
    case 'driver-in-several-speakers': return { where: 'card', text: `${nameOf(issue.id)} belongs to more than one speaker. Remove it from one of them.` };
    case 'speaker-kind-mismatch': {
      const sp = spk(issue.id);
      return { where: 'card', text: `${sp ? sp.name : 'This speaker'} is set as ${sp ? KIND_LABEL[sp.kind] : 'another kind'} but has ${sp ? sp.drivers.length : '?'} way${sp && sp.drivers.length === 1 ? '' : 's'}. Change the kind or the ways.` };
    }
    case 'duplicate-route': return { where: 'row', text: 'This input feeds the driver twice. Remove one route (two routes add up to +6 dB).' };
    case 'duplicate-id': return { where: 'summary', text: 'Internal error: duplicate id. Please keep the session file.' };
    case 'field-invalid':
      if (issue.entity === 'input' && issue.field === 'refDriver')
        return { where: 'ref', text: `${nameOf(issue.id)} feeds no speaker yet. Let a speaker play it, or remove the input.` };
      return { where: 'field', text: `${issue.field || 'Field'}: ${(issue.message || 'invalid value').replace(/\.$/, '')}.` };
    default: return { where: 'field', text: `${issue.message || issue.code}.` };
  }
}

/** Header summary (§9.4): `✓ valid` or `2 errors · 1 warning — measurement blocked`. */
export function issueSummary(issues) {
  const e = issues.filter((i) => i.severity === 'error').length, w = issues.filter((i) => i.severity === 'warning').length;
  if (!e && !w) return { ok: true, text: '✓ valid' };
  const parts = [];
  if (e) parts.push(`${e} error${e === 1 ? '' : 's'}`);
  if (w) parts.push(`${w} warning${w === 1 ? '' : 's'}`);
  return { ok: !e, text: `${parts.join(' · ')}${e ? ' — measurement blocked' : ''}` };
}

/** Runs per position (§9.4): ≤ 7 drivers per run (M = 8), every run includes the timing reference. */
export function runsPerPosition(nDrivers) {
  if (nDrivers <= 7) return 1;
  return 1 + Math.ceil((nDrivers - 7) / 6);
}

/**
 * Safety guard for output to one physical output (§9.D, E-03b; AD §26 RT-2), on top of the governor. With a topology:
 * - an output that isn't a driver of the topology never plays (a stale projection can't sneak one in);
 * - a tweeter plays only after the user confirmed its limit;
 * - the channel's stimulus HP must be ≥ the HP the engine's rule `hpRule(d, t)` requires (not merely present: an imported
 *   20 Hz must not pass for a 2.5 kHz tweeter). Without the rule, every driver that may need a HP is blocked.
 * Returns a disabled reason or null. `channel` = the projected setup.channels entry that will be played.
 */
export function outputGuard(t, out, channel, hpRule = null) {
  if (!t || !Array.isArray(t.drivers)) return null;
  const d = t.drivers.find((x) => x.out === out);
  if (!d) return `Output ${out + 1} isn't part of Speakers & routing.`;
  const lo = t.edges.find((e) => e.id === d.band.low) || null;
  const hf = d.way === 'mid' || d.way === 'high';
  if (hf && !lo) return `Set a lower edge or protection filter for ${d.name} before it can play.`;
  if (d.way === 'high' && !(d.protectionHpHz != null && protectionConfirmedNow(d))) return "Confirm the tweeter's protection filter first.";
  if (d.protectionHpHz != null && !protectionConfirmedNow(d)) return `Confirm ${d.name}'s protection high-pass (${fmtHpHz(d.protectionHpHz)}) first.`;
  const have = channel && channel.stimulusHpHz != null ? channel.stimulusHpHz : null;
  if (!hpRule) {
    const mayNeed = hf || (lo && lo.kind === 'crossover' && lo.fcHz >= 500) || d.protectionHpHz != null || (t.outProtection && t.outProtection[String(d.out)] != null);
    return mayNeed ? 'Not available yet: the engine is still loading (a few seconds). If it stays, reload the page.' : null;
  }
  let need;
  try { need = hpRule(d, t); } catch { return `Set a lower edge or protection filter for ${d.name} before it can play.`; }
  const floor = t.outProtection ? t.outProtection[String(d.out)] : undefined;
  if (typeof floor === 'number' && (need == null || floor > need)) need = floor;
  if (need != null && !(have != null && have >= need)) return `${d.name} needs its stimulus high-passed at ${fmtHpHz(need)} or above; the routing is out of date. Reopen Setup.`;
  return null;
}


/** HP values are displayed rounded UP to 0.1 Hz (worker-engine / AE E-03b v1.26: never show less protection than applies). */
export function fmtHpHz(f) {
  const c = Math.ceil(f * 10 - 1e-9) / 10;
  return c >= 1000 ? `${String(+(c / 1000).toFixed(4))} kHz` : `${String(+c.toFixed(1))} Hz`;
}

/**
 * AD §27 RT-3b: per-output protection floor. Every HP an output was ever played with (its projected channel HP) becomes
 * a floor for that output in the NEXT topology too (template replace, a new speaker on the same output), unless the user
 * lowered it explicitly for that output (`lowerOuts`). Returns the new topology with `outProtection` set.
 */
export function carryProtectionFloor(next, prevTopology, prevChannels, lowerOuts = []) {
  const floor = { ...((prevTopology && prevTopology.outProtection) || {}) };
  for (const c of prevChannels || []) {
    if (c.stimulusHpHz == null) continue;
    const k = String(c.out);
    if (!(floor[k] >= c.stimulusHpHz)) floor[k] = c.stimulusHpHz;
  }
  for (const [k, v] of Object.entries(next.outProtection || {})) if (!(floor[k] >= v)) floor[k] = v;
  for (const o of lowerOuts) delete floor[String(o)];
  for (const k of Object.keys(floor)) if (!(floor[k] >= 20 && floor[k] <= 10000)) delete floor[k];
  const out = { ...next };
  if (Object.keys(floor).length) out.outProtection = floor; else delete out.outProtection;
  return out;
}

/** Outputs whose floor would apply to a different driver than now (for the template confirmation). */
export function floorsAffected(prevTopology, prevChannels, next) {
  const carried = carryProtectionFloor(next, prevTopology, prevChannels);
  return Object.entries(carried.outProtection || {}).map(([k, hz]) => ({ out: Number(k), hz }))
    .filter((x) => { const d = next.drivers.find((y) => y.out === x.out); return !d || d.way === 'full' || d.way === 'low' || d.way === 'sub'; })
    .sort((a, b) => a.out - b.out);
}

/**
 * UX G3: for an 'xo-mismatch' issue, the two neighbouring drivers that should share the crossover and the two candidate
 * frequencies, with apply(fc) → a topology where both use ONE ⇄ edge at fc. Returns null when no neighbour is found.
 */
export function mismatchFix(t, issue) {
  if (!issue || issue.code !== 'xo-mismatch') return null;
  const e = t.edges.find((x) => x.id === issue.id);
  const m = /input (\S+)$/.exec(issue.message || '');
  if (!e || !m) return null;
  const lane = bandsPerInput(t).find((l) => l.input.id === m[1]);
  if (!lane) return null;
  const i = lane.bars.findIndex((b) => b.driver.band.high === e.id || b.driver.band.low === e.id);
  if (i < 0) return null;
  const asHigh = lane.bars[i].driver.band.high === e.id;
  const lower = asHigh ? lane.bars[i] : lane.bars[i - 1], upper = asHigh ? lane.bars[i + 1] : lane.bars[i];
  if (!lower || !upper) return null;
  const fLow = lower.hi === Infinity ? null : lower.hi, fUp = upper.lo || null;
  return {
    lower: lower.driver, upper: upper.driver, fLower: fLow, fUpper: fUp,
    apply(fc) {
      const n = JSON.parse(JSON.stringify(t));
      const edge = n.edges.find((x) => x.id === e.id);
      edge.fcHz = fc;
      n.drivers.find((d) => d.id === lower.driver.id).band.high = e.id;
      n.drivers.find((d) => d.id === upper.driver.id).band.low = e.id;
      return fixRefs(n);
    },
  };
}

// ------------------------------------------------------------------------------------------- output names (§9.F)

export const OUTPUT_NAME_MAX = 64;   // = validateSession's limit (contracts/session.js)

/** "out 3 · Amp 2 A" (selects) or "out 3"; `names` = setup.outputNames { [out]: string }. */
export function outLabel(out, names) {
  const n = names && typeof names[out] === 'string' ? names[out].trim() : '';
  return n ? `out ${out + 1} · ${n}` : `out ${out + 1}`;
}

/** New outputNames with `out` renamed (trimmed, ≤ 64 characters); an empty name removes the entry. Never mutates. */
export function withOutputName(names, out, name) {
  const next = { ...(names || {}) };
  const v = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, OUTPUT_NAME_MAX);
  if (v) next[String(out)] = v; else delete next[String(out)];
  return next;
}

/**
 * Outputs listed in the names editor (§9.F "many channels"): all of them up to 16; above that the used ones plus the
 * next 8 unused, the rest behind "More…" (`all` = true lists everything).
 */
export function namesEditorOutputs(maxOut, usedOuts, all = false) {
  const outs = Array.from({ length: maxOut }, (_, o) => o);
  if (all || maxOut <= 16) return { outs, more: 0 };
  const used = new Set(usedOuts);
  const unused = outs.filter((o) => !used.has(o));
  const shown = new Set([...used, ...unused.slice(0, 8)]);
  return { outs: outs.filter((o) => shown.has(o)), more: maxOut - shown.size };
}

// ------------------------------------------------------------------------------------ identify walkthrough (§9.E)

/** An identify result counts only for the same output, way, name and device (§9.E: invalidated when they change). */
export function identifyValid(setup, d) {
  const r = setup && setup.identify && setup.identify[d.id];
  if (!r || r.out !== d.out || r.way !== d.way || r.name !== d.name || (r.device || null) !== (setup.outputLabel || null)) return null;
  return r;
}

/** Drivers in walkthrough order: speaker by speaker (card order), then any driver not in a speaker, by output. */
export function checkOrder(t) {
  const seen = new Set(), out = [];
  for (const sp of t.speakers || []) for (const id of sp.drivers) { const d = t.drivers.find((x) => x.id === id); if (d && !seen.has(d.id)) { seen.add(d.id); out.push(d); } }
  for (const d of [...t.drivers].sort((a, b) => a.out - b.out)) if (!seen.has(d.id)) out.push(d);
  return out;
}

/**
 * "Check all outputs" progress: a driver is checked once its valid answer is `expected` (`several` is a fault, `nothing` keeps it
 * "not yet", §9.E; `other` ends in a swap, which invalidates it). `current` = the first unchecked, unskipped driver.
 */
export function checkProgress(t, setup, skipped = []) {
  const order = checkOrder(t);
  // ux-spec v1.68: 'several' (two speakers from one output) is a routing fault, never "checked"; it stays in the to-check list
  const isChecked = (d) => { const r = identifyValid(setup, d); return !!r && r.result === 'expected'; };
  const checked = order.filter(isChecked).length;
  const current = order.find((d) => !isChecked(d) && !skipped.includes(d.id)) || null;
  const skippedLeft = order.filter((d) => !isChecked(d) && skipped.includes(d.id));
  return { order, checked, total: order.length, current, skippedLeft };
}

// ------------------------------------------------------------------------------------------ guided setup (§9.C)

/** AE: centre into each of two side subs (equal split of a coherent sum). */
export const GUIDE_CENTRE_TO_SIDE_SUB_DB = -6;

export const GUIDE_DEFAULTS = Object.freeze({ programme: 'stereo', customInputs: 2, mainKind: 'full', mainsPerInput: 1, subs: 'none', customSubs: 1 });

/** Programme channel names of a guided answer: Stereo L R · Mono M · L C R · Custom In 1…n (1–8). */
export function guideInputs(a) {
  if (a.programme === 'mono') return ['Mono'];
  if (a.programme === 'lcr') return ['L', 'C', 'R'];
  if (a.programme === 'custom') return Array.from({ length: Math.min(8, Math.max(1, a.customInputs | 0)) }, (_, i) => `In ${i + 1}`);
  return ['L', 'R'];
}

/**
 * §9.C: a normal Topology from the "What do you have?" answers (all §9.D defaults, editable afterwards). Outputs are
 * auto-assigned in order (Main L Low → 1, Main L High → 2, …), outputs the safety profile allows first (opts.allowed);
 * `a.outs` { [driver name]: out } overrides single assignments (swap semantics, as in the editor).
 * Subs: none · shared (one, all inputs summed) · perSide (one per input) · custom n (all shared).
 */
export function guidedTopology(answers, opts = {}) {
  const a = { ...GUIDE_DEFAULTS, ...(answers || {}) };
  let t = emptyTopology();
  t.inputs = guideInputs(a).map((n) => ({ id: `in-${n.replace(/\s+/g, '-')}`, name: n, refDriver: null }));
  const per = Math.min(4, Math.max(1, a.mainsPerInput | 0));
  for (const inp of t.inputs) for (let k = 0; k < per; k++) t = addSpeaker(t, a.mainKind, { ...opts, inputIds: [inp.id], name: `Main ${inp.name}${per > 1 ? ` ${k + 1}` : ''}` });
  if (a.subs === 'shared') t = addSpeaker(t, 'sub', { ...opts, name: 'Sub' });
  else if (a.subs === 'perSide') {
    // UX + AE: with L C R there is no "Sub C": C feeds both side subs at −6 dB each (coherent sum in the sub range = 0 dB)
    const lr = t.inputs.some((i) => i.name === 'L') && t.inputs.some((i) => i.name === 'R');
    const sides = lr ? t.inputs.filter((i) => i.name !== 'C') : t.inputs;
    const centre = lr ? t.inputs.find((i) => i.name === 'C') : null;
    for (const inp of sides) {
      t = addSpeaker(t, 'sub', { ...opts, inputIds: [inp.id], name: sides.length > 1 ? `Sub ${inp.name}` : 'Sub' });
      if (centre) t.routes.push({ input: centre.id, driver: t.drivers[t.drivers.length - 1].id, gainDb: GUIDE_CENTRE_TO_SIDE_SUB_DB });
    }
  }
  else if (a.subs === 'custom') { const n = Math.min(4, Math.max(1, a.customSubs | 0)); for (let k = 0; k < n; k++) t = addSpeaker(t, 'sub', { ...opts, name: n > 1 ? `Sub ${k + 1}` : 'Sub' }); }
  for (const [name, out] of Object.entries(a.outs || {})) {
    const d = t.drivers.find((x) => x.name === name);
    if (d && Number.isInteger(out) && out >= 0) t = assignOutput(t, d.id, out);
  }
  return fixRefs(t);
}

/** "2 inputs, 3 speakers, 5 drivers" (§9.C end line). */
export function guideSummary(t) {
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return `${n(t.inputs.length, 'input', 'inputs')}, ${n(t.speakers.length, 'speaker', 'speakers')}, ${n(t.drivers.length, 'driver', 'drivers')}`;
}

/**
 * §9.F many channels: the outputs an output select lists. Up to 16 outputs: all. Above: the used ones, the current one and
 * the next 8 unused, the rest behind "More…" (`all` = true lists everything). Returns { outs, more }.
 */
export function outputsForSelect(maxOut, usedOuts, current, all = false) {
  const n = Math.max(maxOut, current + 1);
  const every = Array.from({ length: n }, (_, o) => o);
  if (all || n <= 16) return { outs: every, more: 0 };
  const used = new Set([...usedOuts, current]);
  const unused = every.filter((o) => !used.has(o)).slice(0, 8);
  const shown = new Set([...used, ...unused]);
  return { outs: every.filter((o) => shown.has(o)), more: n - shown.size };
}

/**
 * §9.F outputs bar filter: mode 'used' | 'unused' | 'all' plus a search over the number ("12") and the user's name
 * ("amp 2"). Returns the matching output indices (0-based).
 */
export function filterOutputs(maxOut, usedOuts, names, mode = 'all', query = '') {
  const used = new Set(usedOuts);
  const q = String(query || '').trim().toLowerCase();
  return Array.from({ length: maxOut }, (_, o) => o).filter((o) => {
    if (mode === 'used' && !used.has(o)) return false;
    if (mode === 'unused' && used.has(o)) return false;
    if (!q) return true;
    const name = (names && names[String(o)]) || '';
    return String(o + 1) === q || String(o + 1).startsWith(q) || name.toLowerCase().includes(q);
  });
}

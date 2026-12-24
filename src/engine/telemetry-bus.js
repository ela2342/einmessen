// D-059 telemetry bus (engine-internal, WRITE-ONLY for the engine): the ladder / room noise publish their latest numbers
// and their stops here; only telemetry.js reads it. Nothing in the engine ever reads it back, so it can't affect output,
// arming or any safety decision. Publishing never throws and copies into plain JSON-safe data (no references kept).
const latest = new Map();
const events = [];
const MAX_EVENTS = 500;
let seq = 0;

/** JSON-safe plain copy: numbers non-finite → null, typed arrays dropped, depth ≤ 4, functions dropped. */
export function plain(v, depth = 0) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' || typeof v === 'boolean') return v;
  if (depth >= 4 || typeof v !== 'object' || ArrayBuffer.isView(v)) return null;
  if (Array.isArray(v)) return v.slice(0, 64).map((x) => plain(x, depth + 1));
  const o = {};
  for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') o[k] = plain(x, depth + 1);
  return o;
}
/** The latest value of `kind` (e.g. 'ladder', 'ambient'). */
export function tPublish(kind, data) { try { latest.set(kind, { at: Date.now(), ...plain(data) }); } catch { /* never affects the caller */ } }
/** A discrete event (a stop, a verdict). */
export function tEvent(kind, data) {
  try { events.push({ seq: ++seq, kind, at: Date.now(), ...plain(data) }); if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS); } catch { /* never affects the caller */ }
}
/** telemetry.js only: a copy of the latest values, and the events after `afterSeq`. */
export function tRead(afterSeq = 0) {
  return { latest: Object.fromEntries([...latest].map(([k, v]) => [k, structuredClone(v)])), events: events.filter((e) => e.seq > afterSeq).map((e) => structuredClone(e)), seq };
}
/** Tests: forget everything. */
export function tReset() { latest.clear(); events.length = 0; }

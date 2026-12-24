// Session export/import as one store-only zip (architecture §6, US-005, AD A-7):
//   session.json = { format: 'einmessen-session', formatVersion: 1, exportedAt, session, measurements, designs, micCals, profiles, exports, traces }
//   arrays/<n>.f32 | arrays/<n>.f64 = raw little-endian typed arrays, referenced as { "$array": "arrays/<n>.f32", "length": n }
// Lossless: arrays round-trip bit-identically; non-finite numbers are encoded as { "$num": "NaN"|"Infinity"|"-Infinity" }
// (JSON would turn them into null). Pure: no DOM, no IndexedDB.

import { writeZip, readZip } from './zip.js';
import { stripDiagnostics } from './strip.js';
import { generatorBlock } from './provenance.js';
import { ID_REFERENCES, validateSession, validateMicCal, validateTrace, remapKeyRefs } from '../contracts/session.js';
import { validateMeasurement } from '../contracts/measurement.js';

export const SESSION_FORMAT = 'einmessen-session';
export const SESSION_FORMAT_VERSION = 1;

export class CodecError extends Error {
  constructor(code, message) { super(message || code); this.name = 'CodecError'; this.code = code; }
}

const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Every field holding a global id (architecture §6), owned by the contracts. */
export { ID_REFERENCES };

// ---------------------------------------------------------------------------------------------------------------- encode

function encodeTree(value, arrays) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return value;
    return { $num: Number.isNaN(value) ? 'NaN' : value > 0 ? 'Infinity' : '-Infinity' };
  }
  if (value === undefined) return undefined;
  if (value instanceof Float32Array || value instanceof Float64Array) {
    const ext = value instanceof Float32Array ? 'f32' : 'f64';
    const name = `arrays/${arrays.length}.${ext}`;
    arrays.push({ name, data: toLittleEndianBytes(value) });
    return { $array: name, length: value.length };
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    throw new CodecError('unsupported-array', `cannot export ${value.constructor.name} (only Float32Array/Float64Array)`);
  }
  if (Array.isArray(value)) return value.map((v) => { const e = encodeTree(v, arrays); return e === undefined ? null : e; });
  if (typeof value === 'object') {
    if (value instanceof Map || value instanceof Set || value instanceof Date || value instanceof Blob) {
      throw new CodecError('unsupported-type', `cannot export ${value.constructor.name}`);
    }
    if ('$array' in value || '$num' in value) throw new CodecError('reserved-key', 'objects must not use the keys $array/$num');
    const out = {};
    for (const [k, v] of Object.entries(value)) { const e = encodeTree(v, arrays); if (e !== undefined) out[k] = e; }
    return out;
  }
  throw new CodecError('unsupported-type', `cannot export a ${typeof value}`);
}

function toLittleEndianBytes(ta) {
  const bytes = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
  if (LITTLE_ENDIAN) return bytes;
  const out = new Uint8Array(ta.byteLength), w = ta.BYTES_PER_ELEMENT;
  for (let i = 0; i < ta.byteLength; i += w) for (let j = 0; j < w; j++) out[i + j] = bytes[i + w - 1 - j];
  return out;
}

/**
 * @param {{ session, measurements?: object[], designs?: object[], micCals?: object[], profiles?: object[] }} data
 * @param {{ includeRecordings?: boolean, date?: Date, appVersion?: string|null, gitCommit?: string|null }} [opts]
 * @returns {Promise<{ blob: Blob, name: string, arrays: number }>}
 */
export async function exportSession(data, { includeRecordings = true, date = new Date(), appVersion = null, gitCommit = null, gitDirty = null } = {}) {
  if (!data || !data.session || !data.session.id) throw new CodecError('no-session', 'nothing to export: no session');
  let measurements = data.measurements || [];
  if (!includeRecordings) measurements = measurements.map((m) => ({ ...m, recording: null }));
  const arrays = [];
  const doc = encodeTree({
    format: SESSION_FORMAT,
    formatVersion: SESSION_FORMAT_VERSION,
    exportedAt: date.toISOString(),
    generator: generatorBlock({ appVersion, gitCommit, gitDirty, designs: data.designs || [], measurements: data.measurements || [] }),   // architecture §6
    session: data.session,
    measurements,
    designs: (data.designs || []).map(stripDiagnostics),
    micCals: data.micCals || [],
    profiles: data.profiles || [],
    exports: data.exports || [],
    traces: data.traces || [],   // §14 reference traces (own IDB store)
  }, arrays);
  const entries = [{ name: 'session.json', data: JSON.stringify(doc) }, ...arrays];
  const blob = await writeZip(entries, { date });
  return { blob, name: `${safeName(data.session.name || 'session')}.einmessen.zip`, arrays: arrays.length };
}

/** File-name-safe [A-Za-z0-9._-] version of a user name (diacritics folded). */
export function safeName(s, fallback = 'session') {
  const t = String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return t || fallback;
}

// ---------------------------------------------------------------------------------------------------------------- decode

function decodeTree(value, files) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => decodeTree(v, files));
  if ('$num' in value) {
    const map = { NaN: NaN, Infinity: Infinity, '-Infinity': -Infinity };
    if (!(value.$num in map)) throw new CodecError('corrupt', `bad $num ${value.$num}`);
    return map[value.$num];
  }
  if ('$array' in value) return readArray(value, files);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = decodeTree(v, files);
  return out;
}

function readArray(ref, files) {
  const m = /^arrays\/\d+\.(f32|f64)$/.exec(ref.$array);
  if (!m) throw new CodecError('corrupt', `bad array reference ${ref.$array}`);
  const bytes = files.get(ref.$array);
  if (!bytes) throw new CodecError('missing-array', `session file lacks ${ref.$array}`);
  const T = m[1] === 'f32' ? Float32Array : Float64Array;
  if (!Number.isInteger(ref.length) || bytes.length !== ref.length * T.BYTES_PER_ELEMENT) {
    throw new CodecError('corrupt', `${ref.$array}: ${bytes.length} bytes, expected ${ref.length} × ${T.BYTES_PER_ELEMENT}`);
  }
  const out = new T(ref.length);   // fresh, aligned buffer (zip entries may sit at odd offsets)
  const dst = new Uint8Array(out.buffer);
  if (LITTLE_ENDIAN) dst.set(bytes);
  else { const w = T.BYTES_PER_ELEMENT; for (let i = 0; i < bytes.length; i += w) for (let j = 0; j < w; j++) dst[i + j] = bytes[i + w - 1 - j]; }
  return out;
}

/**
 * Parse a session file. If any id collides with `existingIds`, new ids are assigned and every reference in
 * ID_REFERENCES is remapped consistently.
 * @param {ArrayBuffer|Uint8Array} input
 * @param {{ existingIds?: Set<string>|((id: string) => boolean), newId?: () => string }} [opts]
 * @returns {{ session, measurements, designs, micCals, profiles, exportedAt, idMap: Map<string, string> }}
 */
export function importSession(input, { existingIds = new Set(), newId = () => globalThis.crypto.randomUUID(), validate = true } = {}) {
  let files;
  try { files = readZip(input); } catch (e) { throw new CodecError('not-a-session', `not an einmessen session file (${e.message})`); }
  const raw = files.get('session.json');
  if (!raw) throw new CodecError('not-a-session', 'not an einmessen session file (no session.json)');
  let doc;
  try { doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw new CodecError('corrupt', 'session.json is not valid JSON'); }
  if (doc.format !== SESSION_FORMAT) throw new CodecError('not-a-session', `unknown format ${doc.format}`);
  if (doc.formatVersion > SESSION_FORMAT_VERSION) {
    throw new CodecError('newer-format', `session file format ${doc.formatVersion} is newer than this app supports (${SESSION_FORMAT_VERSION}). Update einmessen.`);
  }
  const data = decodeTree(doc, files);
  const out = {
    session: data.session,
    measurements: data.measurements || [],
    designs: data.designs || [],
    micCals: data.micCals || [],
    profiles: data.profiles || [],
    exports: data.exports || [],
    traces: data.traces || [],
    exportedAt: data.exportedAt,
  };
  if (validate) validateImport(out);
  out.idMap = remapIds(out, existingIds, newId);
  return out;
}

/** Refuse a session file whose records don't satisfy the contracts (src/contracts), with the first problems listed. */
function validateImport(d) {
  const problems = [];
  const add = (what, r) => { if (!r.ok) problems.push(...r.errors.slice(0, 3).map((e) => `${what}: ${typeof e === 'string' ? e : `${e.path} ${e.message}`}`)); };
  add('session', validateSession(d.session));
  d.measurements.forEach((m, i) => add(`measurement ${m && m.positionId ? m.positionId : i}`, validateMeasurement(m)));
  d.micCals.forEach((c, i) => add(`mic calibration ${i}`, validateMicCal(c)));
  (d.traces || []).forEach((t, i) => add(`snapshot ${t && t.name ? t.name : i}`, validateTrace(t)));
  if (problems.length) throw new CodecError('invalid', `The session file is damaged or incompatible: ${problems.slice(0, 5).join('; ')}`);
}

// ---------------------------------------------------------------------------------------------------------------- ids

function getPath(obj, parts, visit) {
  if (obj === null || obj === undefined) return;
  const [head, ...rest] = parts;
  const many = head.endsWith('[]'), key = many ? head.slice(0, -2) : head;
  if (!rest.length) {
    if (many) { const arr = obj[key]; if (Array.isArray(arr)) arr.forEach((v, i) => visit(arr, i, v)); }
    else if (key in obj) visit(obj, key, obj[key]);
    return;
  }
  if (many) { const arr = obj[key]; if (Array.isArray(arr)) arr.forEach((el) => getPath(el, rest, visit)); }
  else getPath(obj[key], rest, visit);
}

/** Value references only; map-KEY references ('…{}', D-047) go through contracts remapKeyRefs in remapIds. */
function forEachRef(data, visit) {
  // exports records (§13.4): until src/contracts lists them, remap their own fields here
  const refs = { ...ID_REFERENCES, ...(ID_REFERENCES.exports ? {} : { exports: ['id', 'sessionId', 'designId'] }) };
  for (const [kind, paths] of Object.entries(refs)) {
    const list = kind === 'session' ? [data.session] : data[kind] || [];
    for (const rec of list) for (const p of paths) if (!p.endsWith('{}')) getPath(rec, p.split('.'), visit);
  }
}

/** Remap colliding entity ids in place; returns old → new for the ids that changed. */
export function remapIds(data, existingIds, newId) {
  const has = typeof existingIds === 'function' ? existingIds : (id) => existingIds.has(id);
  const own = [data.session, ...data.measurements, ...data.designs, ...data.micCals, ...data.profiles, ...(data.exports || []), ...(data.traces || [])].map((r) => r && r.id);
  const idMap = new Map();
  for (const id of own) if (typeof id === 'string' && has(id) && !idMap.has(id)) idMap.set(id, newId());
  if (!idMap.size) return idMap;
  forEachRef(data, (holder, key, v) => { if (typeof v === 'string' && idMap.has(v)) holder[key] = idMap.get(v); });
  // D-047: map-KEY references (params.measurementOverrides{measurementId: …}) via the one contracts implementation
  for (const [kind, paths] of Object.entries(ID_REFERENCES)) {
    const list = kind === 'session' ? [data.session] : data[kind] || [];
    for (const p of paths) if (p.endsWith('{}')) for (const rec of list) remapKeyRefs(rec, p, idMap);
  }
  return idMap;
}

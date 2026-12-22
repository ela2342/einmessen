// Golden fixture codec (architecture §2/§6): typed arrays inline as base64 little-endian,
// { "$f32": "<base64>" } / { "$f64": "<base64>" }. Isomorphic (atob/btoa), no Buffer. Non-finite numbers are not
// allowed in golden fixtures (JSON can't carry them).

const LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

function bytesOf(ta) {
  const u8 = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
  if (LE) return u8;
  const out = new Uint8Array(u8.length), w = ta.BYTES_PER_ELEMENT;
  for (let i = 0; i < u8.length; i += w) for (let j = 0; j < w; j++) out[i + j] = u8[i + w - 1 - j];
  return out;
}

function toBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64, Ctor) {
  const s = atob(b64), u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  if (u8.length % Ctor.BYTES_PER_ELEMENT) throw new Error('golden: byte length not a multiple of the element size');
  if (!LE) { const w = Ctor.BYTES_PER_ELEMENT; for (let i = 0; i < u8.length; i += w) u8.subarray(i, i + w).reverse(); }
  return new Ctor(u8.buffer);
}

/** Value tree → JSON-safe tree. Float32Array/Float64Array → { $f32|$f64 }. */
export function encodeGolden(v) {
  if (v instanceof Float32Array) return { $f32: toBase64(bytesOf(v)) };
  if (v instanceof Float64Array) return { $f64: toBase64(bytesOf(v)) };
  if (ArrayBuffer.isView(v)) throw new Error(`golden: unsupported ${v.constructor.name}`);
  if (Array.isArray(v)) return v.map(encodeGolden);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = encodeGolden(x);
    return o;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('golden: non-finite number');
  return v;
}

/** JSON tree → value tree with typed arrays. */
export function decodeGolden(v) {
  if (Array.isArray(v)) return v.map(decodeGolden);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '$f32') return fromBase64(v.$f32, Float32Array);
    if (keys.length === 1 && keys[0] === '$f64') return fromBase64(v.$f64, Float64Array);
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = decodeGolden(x);
    return o;
  }
  return v;
}

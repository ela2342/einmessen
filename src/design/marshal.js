// JS side of the design wire format (architecture §4.1; Python counterpart: einmessen_design/api.py).
// One JSON document + a flat list of typed arrays; arrays are referenced as {"$a": i} (out of Python also with "t").
// Pure functions, isomorphic (Node + browser + worker).

const CTORS = { f32: Float32Array, f64: Float64Array, u8: Uint8Array, i8: Int8Array, i16: Int16Array,
  u16: Uint16Array, i32: Int32Array, u32: Uint32Array };

const isTyped = (v) => ArrayBuffer.isView(v) && !(v instanceof DataView);

/** obj → { json, arrays }. Typed arrays (and ArrayBuffers, as Uint8Array) are replaced by {"$a": i}. */
export function encode(obj) {
  const arrays = [];
  const json = JSON.stringify(obj, function (key, v) {
    const raw = this[key];                            // before toJSON (typed arrays have none, but be explicit)
    if (isTyped(raw)) { arrays.push(raw); return { $a: arrays.length - 1 }; }
    if (raw instanceof ArrayBuffer) { arrays.push(new Uint8Array(raw)); return { $a: arrays.length - 1 }; }
    if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError(`non-finite number at "${key}"`);
    return v;
  });
  return { json, arrays };
}

/** (json, arrays) → obj with {"$a": i} replaced by arrays[i]. */
export function decode(json, arrays) {
  return JSON.parse(json, (key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && '$a' in v) {
      const a = arrays[v.$a];
      if (a === undefined) throw new RangeError(`array ref ${v.$a} out of range (${arrays.length})`);
      if (v.t && CTORS[v.t] && !(a instanceof CTORS[v.t])) throw new TypeError(`array ${v.$a}: expected ${v.t}`);
      return a;
    }
    return v;
  });
}

/** Typed-array constructor for a dtype tag from Python ("f32", "f64", …). */
export function ctorFor(tag) {
  const C = CTORS[tag];
  if (!C) throw new TypeError(`unknown dtype tag ${tag}`);
  return C;
}

/** Copy typed arrays (so the caller keeps its own; transfer only what we own). */
export function cloneArrays(arrays) {
  return arrays.map((a) => a.slice());
}

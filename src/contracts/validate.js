// Tiny validation helpers shared by the contract validators. Collects all problems (path + message), never throws.

export class Checker {
  constructor() { this.errors = []; }
  fail(path, msg) { this.errors.push(`${path}: ${msg}`); return false; }
  obj(v, path) { return v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v) ? true : this.fail(path, 'expected an object'); }
  num(v, path, { min = -Infinity, max = Infinity, int = false, nullable = false } = {}) {
    if (v === null && nullable) return true;
    if (typeof v !== 'number' || !Number.isFinite(v)) return this.fail(path, `expected a finite number${nullable ? ' or null' : ''}, got ${describe(v)}`);
    if (int && !Number.isInteger(v)) return this.fail(path, 'expected an integer');
    if (v < min || v > max) return this.fail(path, `out of range [${min}, ${max}]: ${v}`);
    return true;
  }
  str(v, path, { nullable = false } = {}) {
    if (v === null && nullable) return true;
    return typeof v === 'string' ? true : this.fail(path, `expected a string${nullable ? ' or null' : ''}, got ${describe(v)}`);
  }
  bool(v, path) { return typeof v === 'boolean' ? true : this.fail(path, `expected a boolean, got ${describe(v)}`); }
  oneOf(v, list, path) { return list.includes(v) ? true : this.fail(path, `expected one of ${list.join('|')}, got ${describe(v)}`); }
  arr(v, path) { return Array.isArray(v) ? true : this.fail(path, `expected an array, got ${describe(v)}`); }
  f32(v, path, { length, nullable = false } = {}) {
    if (v === null && nullable) return true;
    if (!(v instanceof Float32Array)) return this.fail(path, `expected Float32Array${nullable ? ' or null' : ''}, got ${describe(v)}`);
    if (length !== undefined && v.length !== length) return this.fail(path, `expected length ${length}, got ${v.length}`);
    return true;
  }
  f64(v, path, { nullable = false } = {}) {
    if (v === null && nullable) return true;
    return v instanceof Float64Array ? true : this.fail(path, `expected Float64Array, got ${describe(v)}`);
  }
  typed(v, path, { nullable = false } = {}) {
    if (v === null && nullable) return true;
    return v instanceof Float32Array || v instanceof Float64Array ? true : this.fail(path, `expected Float32Array|Float64Array, got ${describe(v)}`);
  }
  range(v, path) {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(v[0] < v[1]))
      return this.fail(path, `expected [lo, hi] with lo < hi, got ${describe(v)}`);
    return true;
  }
  forbid(o, keys, path) { for (const k of keys) if (o && k in o) this.fail(`${path}.${k}`, 'field is not part of the contract (architecture v1.0)'); }
  result() { return { ok: this.errors.length === 0, errors: this.errors }; }
}

export function describe(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `array(${v.length})`;
  if (ArrayBuffer.isView(v)) return `${v.constructor.name}(${v.length})`;
  return typeof v === 'object' ? 'object' : `${typeof v} ${String(v).slice(0, 40)}`;
}

export const isIsoDate = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s)) && /^\d{4}-\d{2}-\d{2}T/.test(s);

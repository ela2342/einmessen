// Number formatting per ux-spec §2.5. Pure functions, used by every view (never format numbers inline).
// Real minus U+2212, thin space U+2009 between value and unit, thin-space thousands separator for taps.

export const MINUS = '\u2212';
export const THIN = '\u2009';

/** Fixed decimals with U+2212; `sign` adds an explicit '+' for positive values (gains, deltas, delays). */
export function num(v, decimals = 1, { sign = false } = {}) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '+∞' : `${MINUS}∞`;
  let s = Math.abs(v).toFixed(decimals);
  const isZero = Number(s) === 0;
  if (v < 0 && !isZero) return MINUS + s;
  if (sign && !isZero) return '+' + s;
  if (sign && isZero) return '±' + s;
  return s;
}

const withUnit = (s, unit) => (unit ? `${s}${THIN}${unit}` : s);

/** Frequency: < 100 Hz → 1 decimal, 100–999 → integer, ≥ 1 k → kHz with 3 significant digits. */
export function freq(hz, { unit = true } = {}) {
  if (hz === null || hz === undefined || Number.isNaN(hz)) return '—';
  let s, u = 'Hz';
  if (hz < 99.95) s = hz.toFixed(1);
  else if (hz < 999.5) s = String(Math.round(hz));
  else { s = Number((hz / 1000).toPrecision(3)).toPrecision(3); u = 'kHz'; }
  return unit ? withUnit(s, u) : s;
}

/** Short axis label: 20 50 100 200 500 1k 2k 5k 10k 20k. */
export function freqTick(hz) {
  if (hz >= 1000) { const k = hz / 1000; return `${Number.isInteger(k) ? k : k.toFixed(1)}k`; }
  return String(Math.round(hz));
}

/** dB: 1 decimal; `precise` (metrics checked against limits, e.g. max gain): 2 decimals. */
export function db(v, { unit = 'dB', precise = false, sign = false } = {}) {
  return withUnit(num(v, precise ? 2 : 1, { sign }), unit);
}

export function dbfs(v, { rms = false } = {}) { return db(v, { unit: rms ? 'dBFS RMS' : 'dBFS' }); }

/** ms: 3 decimals < 1 ms, 2 < 10 ms, 1 ≥ 10 ms (by magnitude). */
export function ms(v, { sign = false, unit = true } = {}) {
  const a = Math.abs(v);
  const d = a < 1 ? 3 : a < 10 ? 2 : 1;
  return unit ? withUnit(num(v, d, { sign }), 'ms') : num(v, d, { sign });
}

export function ppm(v) { return withUnit(num(v, 2), 'ppm'); }
export function samples(v) { return withUnit(num(v, 2), 'samples'); }

/** Integer with thin-space thousands separators: 57 600. */
export function int(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = String(Math.round(Math.abs(v))).replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
  return v < 0 ? MINUS + s : s;
}
export function taps(v) { return `${int(v)}${THIN}taps`; }

/** Seconds as mm:ss (countdowns, elapsed/total). */
export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Byte sizes for toasts: 1.9 MB. */
export function bytes(n) {
  if (n < 1024) return `${n}${THIN}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}${THIN}kB`;
  return `${(n / 1024 / 1024).toFixed(1)}${THIN}MB`;
}

/** Local time hh:mm for "Saved 12:41", "Checked 12:20". */
export function hhmm(dateOrIso) {
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Frequency range with an en dash (ux-spec §2.5): `30–250 Hz`, `150 Hz–12 kHz` (unit once if shared, trailing .0 dropped). */
export function freqRange(lo, hi) {
  const split = (f) => { const s = freq(f); const i = s.lastIndexOf(THIN); return [s.slice(0, i).replace(/\.0+$/, ''), s.slice(i + 1)]; };
  const [a, ua] = split(lo), [b, ub] = split(hi);
  return ua === ub ? `${a}–${b}${THIN}${ub}` : `${a}${THIN}${ua}–${b}${THIN}${ub}`;
}

/** Engine/design messages carry raw floats ("18.20813719614425 Hz"): long decimals → 3 significant digits for display. */
export function tidyNumbers(text) {
  return String(text).replace(/-?\d+\.\d{4,}/g, (m) => String(Number(Number(m).toPrecision(3))));
}

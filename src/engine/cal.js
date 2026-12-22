// Mic calibration (engine-spec §6, E-40/E-41). Parser for REW/miniDSP text files and the single JS implementation of
// the cal rule: H_true = H_meas · 10^(−cal(f)/20), cal interpolated linearly in dB over log2 f, held constant outside
// the file's range. Pure; Node and browser.

export class CalError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'CalError'; this.code = code; }
}

/** Decode bytes as UTF-8, falling back to Latin-1 when the bytes are not valid UTF-8 (METHOD reads latin-1). */
export function decodeCalBytes(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
  catch { let s = ''; for (const b of u8) s += String.fromCharCode(b); return s; }
}

/**
 * Parse a cal file (E-40). Lines whose first token is a number → `freq dB [phase…]` (separators: space, tab, comma,
 * semicolon). Lines starting with `"`, `*`, `#` or text are header/comments; `Sens Factor` and `SERNO` are read from
 * them (stored, not applied). ≥ 10 points, frequencies > 0 and strictly increasing, else CalError.
 * Returns { name, serial, sensFactorDb, f: Float64Array, db: Float64Array, notes: string[], filename }.
 */
export function parseMicCal(text, filename = '') {
  if (typeof text !== 'string') text = decodeCalBytes(text);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const f = [], db = [], notes = [];
  let sensFactorDb = null, serial = null, phaseSeen = false;
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((raw, n) => {
    const line = raw.trim();
    if (!line) return;
    const sens = /sens(?:itivity)?\s*factor\s*=\s*([-+]?\d+(?:\.\d+)?)/i.exec(line);
    if (sens) sensFactorDb = Number(sens[1]);
    const ser = /SERNO\s*:?\s*([A-Za-z0-9-]+)/i.exec(line);
    if (ser) serial = ser[1];
    if (/^["*#]/.test(line)) return;
    const tok = line.split(/[\s,;]+/).filter(Boolean);
    const num = (s) => (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s) ? Number(s) : NaN);
    const a = num(tok[0]);
    if (!Number.isFinite(a)) return;                                  // text line → header
    const b = num(tok[1]);
    if (!Number.isFinite(b)) throw new CalError('cal-format', `line ${n + 1}: expected "freq dB", got "${line}"`);
    if (tok.length > 2 && Number.isFinite(num(tok[2]))) phaseSeen = true;
    f.push(a); db.push(b);
  });
  if (f.length < 10) throw new CalError('cal-too-few-points', `calibration file has ${f.length} data points (need ≥ 10)`);
  for (let i = 0; i < f.length; i++) {
    if (!(f[i] > 0)) throw new CalError('cal-frequency', `frequency ${f[i]} must be > 0`);
    if (i && !(f[i] > f[i - 1])) throw new CalError('cal-not-increasing', `frequencies not strictly increasing at ${f[i - 1]} → ${f[i]} Hz`);
  }
  if (phaseSeen) notes.push('phase column ignored (magnitude-only calibration)');
  const name = (filename || '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || (serial ? `mic ${serial}` : 'mic calibration');
  return { name, serial, sensFactorDb, f: Float64Array.from(f), db: Float64Array.from(db), notes, filename };
}

/** cal(f) in dB (E-41): linear in dB over log2 f, held constant outside the file range. f ≤ 0 → first value. */
export function calDbAt(micCal, fHz) {
  const F = micCal.f, D = micCal.db, n = F.length;
  if (!(fHz > F[0])) return D[0];
  if (fHz >= F[n - 1]) return D[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m] <= fHz) lo = m; else hi = m; }
  const u = Math.log2(fHz / F[lo]) / Math.log2(F[hi] / F[lo]);
  return D[lo] + u * (D[hi] - D[lo]);
}

/** cal in dB on an array of frequencies. */
export function calDbOn(micCal, fHz) {
  return Float64Array.from(fHz, (f) => calDbAt(micCal, f));
}

/** Linear correction factor K(f) = 10^(−cal(f)/20) on rfft bins 0…N/2 of an N-point FFT at fs. */
export function calFactorBins(micCal, N, fs) {
  const h = N / 2, K = new Float64Array(h + 1);
  for (let k = 0; k <= h; k++) K[k] = Math.pow(10, -calDbAt(micCal, k * fs / N) / 20);
  return K;
}

/** SHA-256 hex of the cal file text (UTF-8 of the decoded text). Async (WebCrypto; Node ≥ 20 has globalThis.crypto). */
export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const d = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

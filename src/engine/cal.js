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
 * Returns { name, serial, sensFactorDb, againDb, f: Float64Array, db: Float64Array, notes: string[], filename }.
 */
export function parseMicCal(text, filename = '') {
  if (typeof text !== 'string') text = decodeCalBytes(text);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const f = [], db = [], notes = [];
  let sensFactorDb = null, serial = null, againDb = null, phaseSeen = false;
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((raw, n) => {
    const line = raw.trim();
    if (!line) return;
    const sens = /sens(?:itivity)?\s*factor\s*=\s*([-+]?\d+(?:\.\d+)?)/i.exec(line);
    if (sens) sensFactorDb = Number(sens[1]);
    const ser = /SERNO\s*:?\s*([A-Za-z0-9-]+)/i.exec(line);
    if (ser) serial = ser[1];
    const ag = /AGain\s*[:=]?\s*([-+]?\d+(?:\.\d+)?)/i.exec(line);   // E-80: UMIK-2 style adjustable gain (header only)
    if (ag && /^["*#]|^[A-Za-z]/.test(line)) againDb = Number(ag[1]);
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
  return { name, serial, sensFactorDb, againDb, f: Float64Array.from(f), db: Float64Array.from(db), notes, filename };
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

// ---- E-80 (engine-spec v1.41, D-052/D-053): dB SPL from the cal file — DISPLAY ONLY (every safety limit stays dBFS) ----
export const SPL_SINE_REF_DB = 10 * Math.log10(2);                   // E-01 sample RMS → AES17 sine reference (+3.01 dB)
export const SPL_REF_DB = 94, SPL_NOMINAL_SENS_DBFS = -18;            // miniDSP nominal: 94 dB SPL at 1 kHz → −18 dBFS
export const SPL_SIGMA_PROVISIONAL = 1;                              // the Sens Factor sign, provisional until verified (D-053)
export const SPL_DEFAULT_CAL_GAIN_DB = 18;                           // E-80 v1.42: G_cal without AGain = the UMIK-1 default
/** E-80 v1.42: the mic gain from an input device label ("Umik-1  Gain: 18dB") → dB, or null. */
export function micGainFromLabel(label) {
  const m = /Gain:\s*(-?\d+(?:\.\d+)?)\s*dB/i.exec(String(label ?? ''));
  return m ? Number(m[1]) : null;
}

/** Calibrator verification (AE): K = L_cal − (L_E01,tone + 3.01 − cal(f_cal)). */
export function calibratorK({ micCal, calibratorDbSpl, toneLevelDbfs, toneHz = 1000 }) {
  if (![94, 114].includes(calibratorDbSpl)) throw new CalError('spl-calibrator', 'calibrator level must be 94 or 114 dB SPL');
  if (!Number.isFinite(toneLevelDbfs)) throw new CalError('spl-calibrator', 'measured tone level (dBFS, E-01) required');
  return calibratorDbSpl - (toneLevelDbfs + SPL_SINE_REF_DB - calDbAt(micCal, toneHz));
}

/**
 * E-80: the SPL offset of a mic cal on a given input. L_SPL = L_E01 + 3.01 − cal(1 kHz) + K, K = 94 + 18 − σ·SensFactor
 * (provisional, σ = +1), or from micCal.splVerified when it matches the cal (sha256 + serial) AND the input (device label
 * + channel, architect: the preamp chain belongs to the verification) AND the mic gain G_dev (v1.42): method 'rew' → its
 * σ, 'calibrator' → its kDb. v1.42 gain check: G_dev from the device label, G_cal = AGain ?? 18 dB; G_dev ≠ G_cal →
 * 'mic-gain-mismatch', no label gain → 'mic-gain-unknown'; both keep the status provisional, never compensated.
 * → { offsetDb (for raw, un-calibrated levels: the SLM), offsetCalibratedDb (for levels with the cal curve already applied
 *    per bin: + cal(1 kHz) back), status: 'provisional'|'verified'|null, sigma, warnings: string[] }.
 * No cal / no Sens Factor (and no valid calibrator verification) → offsets null, status null (dBFS only).
 */
export function splCalibration(micCal, { input = null } = {}) {
  const none = (warnings = []) => Object.freeze({ offsetDb: null, offsetCalibratedDb: null, status: null, sigma: null, warnings: Object.freeze(warnings) });
  if (!micCal || !micCal.f?.length) return none();
  const warnings = [];
  const cal1k = calDbAt(micCal, 1000), sf = Number.isFinite(micCal.sensFactorDb) ? micCal.sensFactorDb : null;
  const gDev = micGainFromLabel(input?.label), gCal = Number.isFinite(micCal.againDb) ? micCal.againDb : SPL_DEFAULT_CAL_GAIN_DB;
  const gainIssue = gDev === null ? 'mic-gain-unknown' : Math.abs(gDev - gCal) > 1e-9 ? 'mic-gain-mismatch' : null;
  let v = micCal.splVerified ?? null;
  if (v) {
    const okCal = v.calSha256 === micCal.sha256 && (v.calSerial ?? null) === (micCal.serial ?? null);
    const okIn = input && v.inputDeviceLabel === input.label && v.inputChannel === input.channel && (v.micGainDb ?? null) === gDev;
    if (!okCal || !okIn) { warnings.push(okCal ? 'spl-verification-other-input' : 'spl-verification-other-cal'); v = null; }
    else if (gainIssue) { warnings.push('spl-verification-other-input'); v = null; }   // a verification only holds at the cal's gain
  }
  let K = null, status = null, sigma = null;
  if (v?.method === 'calibrator' && Number.isFinite(v.kDb)) { K = v.kDb; status = 'verified'; }
  else if (v?.method === 'rew' && (v.sigma === 1 || v.sigma === -1) && sf !== null) { sigma = v.sigma; K = SPL_REF_DB - SPL_NOMINAL_SENS_DBFS - sigma * sf; status = 'verified'; }
  else if (sf !== null) { sigma = SPL_SIGMA_PROVISIONAL; K = SPL_REF_DB - SPL_NOMINAL_SENS_DBFS - sigma * sf; status = 'provisional'; }
  if (K === null) return none(warnings);
  if (gainIssue) warnings.push(gainIssue);                            // status provisional, no automatic compensation
  const offsetDb = SPL_SINE_REF_DB - cal1k + K;
  return Object.freeze({ offsetDb, offsetCalibratedDb: offsetDb + cal1k, status, sigma, warnings: Object.freeze(warnings) });
}

/** Warning texts (display). */
export const SPL_WARNING_TEXTS = Object.freeze({
  'mic-gain-mismatch': "the mic's gain setting (device label) differs from the cal file's (AGain, or 18 dB): the SPL is off by the difference and stays unverified — set the gain to match",
  'mic-gain-unknown': "the mic's gain setting is not in the device label: SPL from the cal file assumes the cal file's gain and stays unverified",
  'spl-verification-other-cal': 'the stored SPL verification belongs to another cal file: SPL from the cal file, not yet verified',
  'spl-verification-other-input': 'the stored SPL verification was made on another input (device/channel): SPL from the cal file, not yet verified',
});

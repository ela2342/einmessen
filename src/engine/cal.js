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
  let sensFactorDb = null, serial = null, againDb = null, againUnreadable = false, phaseSeen = false;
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
    else if (/AGain/i.test(line) && /^["*#]|^[A-Za-z]/.test(line)) againUnreadable = true;   // E-80 v1.117: present but not a number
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
  return { name, serial, sensFactorDb, againDb, ...(againUnreadable && againDb === null ? { againUnreadable: true } : {}), f: Float64Array.from(f), db: Float64Array.from(db), notes, filename };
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
// E-80 v1.109 (BUG-101, REW API dBFSAt94dBSPL): S_nom = −30 + 10·log10 2 = −26.9897 dBFS (REW's convention; was −18,
// which read ≈ 9 dB low). v1.121 gain rule (replaces the v1.110 1:1 shift): S_nom = −26.9897 for EVERY gain, because the
// Sens Factor already contains the mic's internal gain (a shift would count it twice). Only G = 18 is confirmed against
// REW: another stated gain → 'provisional-gain' (display only, never for SPL targets or SPL hearing limits).
export const SPL_REF_DB = 94, SPL_NOMINAL_SENS_DBFS = -30 + 10 * Math.log10(2), SPL_NOMINAL_GAIN_DB = 18;
export const SPL_SIGMA_PROVISIONAL = 1;                              // the Sens Factor sign (σ = +1 confirmed against REW, v1.109)
/** E-80 v1.121: the nominal sensitivity (dBFS at 94 dB SPL, 1 kHz, sine reference): the same for every gain G (no shift;
 *  the parameter is kept for callers and documents that G does not enter). */
export const SPL_GAIN_MIN_DB = 0, SPL_GAIN_MAX_DB = 60;             // E-80 v1.117: a readable AGain lies in 0…60 dB
export const splNominalSensDbfs = (gainDb) => SPL_NOMINAL_SENS_DBFS;   // eslint-disable-line no-unused-vars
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
 * E-80: the SPL offset of a mic cal on a given input. L_SPL = L_E01 + 3.01 − cal(1 kHz) + K, K = 94 − S_nom − σ·SensFactor
 * (v1.109/v1.121: S_nom = −26.9897 for every gain; G = the cal's gain — header AGain, else the user-entered gain
 * micCal.userGainDb or the `userGainDb` option — only decides the status),
 * or from micCal.splVerified when it matches the cal (sha256 + serial) AND the input (device label + channel, architect:
 * the preamp chain belongs to the verification) AND the mic gain G_dev (v1.42): method 'calibrator' → its kDb. v1.122: the REW
 * cross-check is retired; a stored method 'rew' (older sessions) no longer counts: the status is as without a verification,
 * plus info 'rew-check-retired'.
 * Status: 'verified' | 'provisional' (G = 18, REW-confirmed convention) | 'provisional-gain' (G ≠ 18: the same offset,
 * but unconfirmed for that gain — DISPLAY ONLY, never for SPL targets or SPL hearing limits) | null (no cal / no Sens Factor).
 * v1.116: no AGain and no user gain → the nominal 18 dB is assumed, as REW does: 'provisional' + info 'gain-assumed-18'.
 * v1.117: an AGain line present but unreadable (not a number, or outside 0…60 dB) → 'unsupported-gain' (offsets null,
 * warning 'mic-gain-unsupported') unless a user gain is entered; no Sens Factor → 'no-sensitivity' (offsets null).
 * v1.42 gain check: G_dev from the device label; G_dev ≠ G → 'mic-gain-mismatch', no label gain → 'mic-gain-unknown'; both
 * only warn, never compensated.
 * → { offsetDb (raw, un-calibrated levels: the SLM), offsetCalibratedDb (levels with the cal curve applied per bin:
 *    + cal(1 kHz) back), status, sigma, gainDb (G used), warnings: string[], infos: string[] ('gain-assumed-18') }.
 */
export function splCalibration(micCal, { input = null, userGainDb = null } = {}) {
  const none = (warnings = [], status = null) => Object.freeze({ offsetDb: null, offsetCalibratedDb: null, status, sigma: null, gainDb: null, warnings: Object.freeze(warnings), infos: Object.freeze([]) });
  if (!micCal || !micCal.f?.length) return none();
  const warnings = [];
  const cal1k = calDbAt(micCal, 1000), sf = Number.isFinite(micCal.sensFactorDb) ? micCal.sensFactorDb : null;
  // the cal's gain (v1.116): the header AGain, else the user's entry (stored on the cal, or passed in), else the nominal
  // 18 dB assumed as REW does (info 'gain-assumed-18')
  const userG = Number.isFinite(micCal.userGainDb) ? micCal.userGainDb : Number.isFinite(userGainDb) ? userGainDb : null;
  // v1.117: an AGain line that is present but unreadable (not a number, or outside 0…60 dB) → no assumption:
  // 'unsupported-gain' (no cal-derived SPL) unless the user enters the gain
  const hdr = Number.isFinite(micCal.againDb) ? micCal.againDb : null;
  const hdrBad = micCal.againUnreadable === true || (hdr !== null && (hdr < SPL_GAIN_MIN_DB || hdr > SPL_GAIN_MAX_DB));
  if (hdrBad && userG === null) return none(['mic-gain-unsupported'], 'unsupported-gain');
  const gainAssumed = hdr === null && !hdrBad && userG === null;
  const gCal = hdr !== null && !hdrBad ? hdr : userG ?? SPL_NOMINAL_GAIN_DB;
  const infos = gainAssumed ? ['gain-assumed-18'] : [];
  const gDev = micGainFromLabel(input?.label);
  const gainIssue = gDev === null ? 'mic-gain-unknown' : Math.abs(gDev - gCal) > 1e-9 ? 'mic-gain-mismatch' : null;
  let v = micCal.splVerified ?? null;
  if (v?.method === 'rew') { infos.push('rew-check-retired'); v = null; }   // v1.122: only a calibrator verifies
  if (v) {
    const okCal = v.calSha256 === micCal.sha256 && (v.calSerial ?? null) === (micCal.serial ?? null);
    const okIn = input && v.inputDeviceLabel === input.label && v.inputChannel === input.channel && (v.micGainDb ?? null) === gDev;
    if (!okCal || !okIn) { warnings.push(okCal ? 'spl-verification-other-input' : 'spl-verification-other-cal'); v = null; }
    else if (gainIssue) { warnings.push('spl-verification-other-input'); v = null; }   // a verification only holds at the cal's gain
  }
  let K = null, status = null, sigma = null;
  if (v?.method === 'calibrator' && Number.isFinite(v.kDb)) { K = v.kDb; status = 'verified'; }
  else if (sf !== null) {
    sigma = SPL_SIGMA_PROVISIONAL; K = SPL_REF_DB - splNominalSensDbfs(gCal) - sigma * sf;
    status = Math.abs(gCal - SPL_NOMINAL_GAIN_DB) < 1e-9 ? 'provisional' : 'provisional-gain';
  }
  if (K === null) return none(warnings, sf === null ? 'no-sensitivity' : null);   // v1.117: no Sens Factor → no SPL (the response cal still applies)
  if (gainIssue) warnings.push(gainIssue);                            // no automatic compensation
  const offsetDb = SPL_SINE_REF_DB - cal1k + K;
  return Object.freeze({ offsetDb, offsetCalibratedDb: offsetDb + cal1k, status, sigma, gainDb: gCal, warnings: Object.freeze(warnings), infos: Object.freeze(infos) });
}

/** Warning texts (display). */
export const SPL_WARNING_TEXTS = Object.freeze({
  'mic-gain-mismatch': "the mic's gain setting (device label) differs from the cal file's gain (AGain in its header, or the gain you entered): the SPL is off by the difference and stays unverified — set the gain to match",
  'mic-gain-unsupported': "The calibration file's gain line (AGain) can't be read, so einmessen can't work out dB SPL from it. Enter the mic's gain setting; until then levels stay in dBFS.",
  'gain-assumed-18': "The calibration file doesn't state the mic's gain setting; assuming the standard 18 dB, as REW does.",
  'rew-check-retired': 'An earlier check against REW is no longer used. Check the level with a calibrator to remove the ≈.',
  'mic-gain-unknown': "the mic's gain setting is not in the device label: SPL from the cal file assumes the cal file's gain and stays unverified",
  'spl-verification-other-cal': 'the stored SPL verification belongs to another cal file: SPL from the cal file, not yet verified',
  'spl-verification-other-input': 'the stored SPL verification was made on another input (device/channel): SPL from the cal file, not yet verified',
});

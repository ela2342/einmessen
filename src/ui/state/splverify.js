// E-80 SPL check with an acoustic calibrator (ux-spec §10.2.1 v1.159, engine-spec E-80, D-053): pure logic of the
// "Calibrate…" dialog. Only the owner's own calibrator reading can mark SPL as checked; nothing here invents a value.
// Pure (no DOM, no store): Node-testable.

import { validateSplVerification } from '../../contracts/session.js';

/**
 * ux-spec v1.159 (owner: REW verification gone entirely): only a calibrator check counts. A record saved by the removed
 * REW flow is not honoured: the cal is treated as not checked (≈ from the cal file). The stored record is left as it is.
 */
export function honouredCal(micCal) {
  if (!micCal || !micCal.splVerified || micCal.splVerified.method === 'calibrator') return micCal;
  const { splVerified, ...rest } = micCal;   // eslint-disable-line no-unused-vars
  return rest;
}

export const CALIBRATOR_MIN_DBFS = -60;  // a calibrator tone below this isn't a tone at the mic
export const TONE_NOMINALS_HZ = [1000, 250];   // calibrator frequencies (most at 1 kHz, some at 250 Hz)
export const TONE_TOLERANCE = 0.1;       // dominant frequency within ±10 % of the nominal
export const TONE_STABLE_DB = 0.2;       // level stable within ±0.2 dB over the 10 s

/**
 * The micCal.splVerified record (contracts/session.js validateSplVerification). Throws when it doesn't validate.
 * `input` = the adapter's openInfo binding { label, channel }; micGainDb = the gain read from that label (or null).
 */
export function buildSplVerification({ micCal, input, micGainDb = null, method = 'calibrator', kDb, note, id, now = new Date() }) {
  const rec = {
    schemaVersion: 1, id, calSerial: micCal.serial ?? null, calSha256: micCal.sha256,
    inputDeviceLabel: input.label, inputChannel: input.channel, micGainDb, method,
    kDb, createdAt: now.toISOString(), ...(note ? { note } : {}),
  };
  const v = validateSplVerification(rec);
  if (v.errors && v.errors.length) throw new Error(`invalid SPL verification: ${v.errors.join('; ')}`);
  return rec;
}

/**
 * Calibrator tone check (AE): the dominant band of the live RTA must sit within ±10 % of a calibrator nominal
 * (1 kHz or 250 Hz). → the nominal in Hz, or null ("no calibrator tone detected").
 */
export function calibratorToneHz(fHz, db) {
  if (!fHz || !db || !fHz.length) return null;
  let k = -1, best = -Infinity;
  for (let i = 0; i < db.length; i++) if (Number.isFinite(db[i]) && db[i] > best) { best = db[i]; k = i; }
  if (k < 0) return null;
  const f = fHz[k];
  return TONE_NOMINALS_HZ.find((n) => Math.abs(f - n) <= TONE_TOLERANCE * n) ?? null;
}

/** Level stability over the reading (AE): every sample within ±0.2 dB of their mean. */
export function toneStable(levels) {
  const v = (levels || []).filter(Number.isFinite);
  if (v.length < 3) return false;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return v.every((x) => Math.abs(x - m) <= TONE_STABLE_DB + 1e-9);
}

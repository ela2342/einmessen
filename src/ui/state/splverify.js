// E-80 SPL verification (ux-spec §10.2.1, engine-spec E-80, D-053): pure logic of the "Verify against REW…" and
// "Calibrate…" dialog. Only the owner's own reading (REW's LCeq or a calibrator) can mark SPL as verified; nothing here
// invents a value. Δ = einmessen − REW. Pure (no DOM, no store): Node-testable.

import { REPORT_LINE } from '../report.js';   // ux-spec §3.10 (10)
import { validateSplVerification } from '../../contracts/session.js';

export const REW_PASS_DB = 0.5;          // |Δ| ≤ 0.5 dB passes (ux-spec §10.2.1 step 4)
export const SECOND_ROUND_DROP_DB = 5;   // step 5: the second check at a level at least 5 dB lower
export const CALIBRATOR_MIN_DBFS = -60;  // a calibrator tone below this isn't a tone at the mic
export const LINEARITY_DB = 0.3;         // AE E-80 step 5: the two rounds' Δ must agree within 0.3 dB
export const TONE_NOMINALS_HZ = [1000, 250];   // calibrator frequencies (most at 1 kHz, some at 250 Hz)
export const TONE_TOLERANCE = 0.1;       // dominant frequency within ±10 % of the nominal
export const TONE_STABLE_DB = 0.2;       // level stable within ±0.2 dB over the 10 s

/**
 * einmessen's SPL for another Sens-Factor sign: K(σ) = 94 + 18 − σ·SensFactor (engine cal.js), so a reading made with
 * the provisional σp converts by (σp − σ)·SensFactor.
 */
export function einForSigma(einDb, { provisionalSigma = 1, sigma = 1, sensFactorDb = 0 } = {}) {
  return einDb + (provisionalSigma - sigma) * (Number.isFinite(sensFactorDb) ? sensFactorDb : 0);
}

/**
 * One REW comparison. → { kind: 'pass', delta } | { kind: 'flip', delta, sigma } (the other sign of the Sens Factor
 * explains Δ: repeat with it) | { kind: 'deviation', delta } (report it; SPL stays ≈).
 */
export function rewVerdict({ einDb, rewDb, sigma = 1, sensFactorDb = 0 }) {
  const delta = einDb - rewDb;
  if (!Number.isFinite(delta)) return { kind: 'deviation', delta: NaN };
  if (Math.abs(delta) <= REW_PASS_DB) return { kind: 'pass', delta };
  const sf = Number.isFinite(sensFactorDb) ? sensFactorDb : 0;
  // flipping σ → −σ changes einmessen's value by (σ − (−σ))·SensFactor = 2σ·SensFactor (einForSigma), so the flip
  // explains Δ when Δ + 2σ·SensFactor ≈ 0 (UMIK-1, SensFactor −1.38: Δ ≈ +2.8 dB, ux-spec §10.2.1)
  if (sf !== 0 && Math.abs(delta + 2 * sigma * sf) <= REW_PASS_DB) return { kind: 'flip', delta, sigma: -sigma };
  return { kind: 'deviation', delta };
}

/** Result line for a REW round (ux-spec §10.2.1 step 4). */
export function rewVerdictText(v) {
  const d = Number.isFinite(v.delta) ? `${v.delta >= 0 ? '+' : '−'}${Math.abs(v.delta).toFixed(1)}` : '—';
  if (v.kind === 'pass') return `✓ verified (Δ ${d} dB)`;
  if (v.kind === 'flip') return 'Sign of the cal file\'s sensitivity corrected — please repeat the check.';
  return `Deviation ${d} dB — please report it (the formula may not fit this mic).`;
}

/** Step 5: is the second round's level low enough (≥ 5 dB below the first)? */
export function secondRoundLevelOk(firstLevelDbfs, levelDbfs) {
  return Number.isFinite(firstLevelDbfs) && Number.isFinite(levelDbfs) && levelDbfs <= firstLevelDbfs - SECOND_ROUND_DROP_DB + 1e-9;
}

/**
 * The micCal.splVerified record (contracts/session.js validateSplVerification). Throws when it doesn't validate.
 * `input` = the adapter's openInfo binding { label, channel }; micGainDb = the gain read from that label (or null).
 */
export function buildSplVerification({ micCal, input, micGainDb = null, method, sigma, kDb, note, id, now = new Date() }) {
  const rec = {
    schemaVersion: 1, id, calSerial: micCal.serial ?? null, calSha256: micCal.sha256,
    inputDeviceLabel: input.label, inputChannel: input.channel, micGainDb, method,
    ...(method === 'rew' ? { sigma } : { kDb }), createdAt: now.toISOString(), ...(note ? { note } : {}),
  };
  const v = validateSplVerification(rec);
  if (v.errors && v.errors.length) throw new Error(`invalid SPL verification: ${v.errors.join('; ')}`);
  return rec;
}

/** Step 5 (AE): both rounds passed; do their Δ agree within 0.3 dB? → { ok, d }. */
export function linearityCheck(delta1, delta2) {
  const d = Math.abs(delta1 - delta2);
  return { ok: Number.isFinite(d) && d <= LINEARITY_DB + 1e-9, d };
}

/** The ux-spec v1.50 §10.2.1 line when the two rounds disagree. */
export function linearityText(d) {
  return `The two checks differ by ${Number.isFinite(d) ? d.toFixed(1) : '—'} dB (more than 0.3 dB). Most likely the two 10 s readings didn't cover the same moment, or a noise disturbed one round. Start REW's average together with einmessen's, keep the room quiet, and repeat. If it stays, report it. ${REPORT_LINE}`;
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

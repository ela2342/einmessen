// D-064 (owner, 2026-12-26; architecture §16/§18): the operator overrides — exactly two, each a deliberate "I understand and
// accept the risk" in the UI. Pure contract: the rules and the grant validation. The registry itself lives in the governor
// (a #private field, adapter.js grantOverride); nothing here grants anything.
import { BLACK_BOX_CAP_DBFS } from './session.js';

/** The ceiling of every raise: 0 dBFS RMS (level-cap); black-box-cap is bounded by the effective cap. */
export const OVERRIDE_MAX_DBFS = 0;

/**
 * The two overrides (§16.2). kind 'raise-to': the value is the new limit in dBFS RMS.
 * - 'level-cap': above the policy cap (−20, D-056) up to 0 dBFS RMS; replaces the cap everywhere it is read.
 * - 'black-box-cap': above BB-1's −35 up to the effective cap; for outputs without a speaker description.
 */
export const OVERRIDE_RULES = Object.freeze({
  'level-cap': Object.freeze({ kind: 'raise-to', above: 'policy cap', max: OVERRIDE_MAX_DBFS }),
  'black-box-cap': Object.freeze({ kind: 'raise-to', above: BLACK_BOX_CAP_DBFS, max: 'effective cap' }),
});

/**
 * Validates a grant: rule ∈ OVERRIDE_RULES, value a finite number strictly above the limit it replaces and ≤ its maximum.
 * limits: { policyCapDbfs, effectiveCapDbfs } (the governor's, at the grant; effectiveCapDbfs with level-cap if granted).
 * → { ok: true, entry: { rule, kind, value } } | { ok: false, code, why }.
 */
export function validateOverrideGrant(rule, { value } = {}, { policyCapDbfs, effectiveCapDbfs } = {}) {
  const r = OVERRIDE_RULES[rule];
  if (!r || !Object.prototype.hasOwnProperty.call(OVERRIDE_RULES, rule)) return { ok: false, code: 'override-unknown', why: `unknown override '${rule}' (only ${Object.keys(OVERRIDE_RULES).join(', ')})` };
  if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, code: 'override-invalid', why: `${rule}: the value must be a number (dBFS RMS)` };
  if (rule === 'level-cap') {
    if (!(Number.isFinite(policyCapDbfs))) return { ok: false, code: 'override-invalid', why: 'level-cap: no policy cap to raise' };
    if (!(value > policyCapDbfs + 1e-9)) return { ok: false, code: 'override-invalid', why: `level-cap: ${value} dBFS is not above the cap ${policyCapDbfs} dBFS` };
    if (value > OVERRIDE_MAX_DBFS + 1e-9) return { ok: false, code: 'override-invalid', why: `level-cap: at most ${OVERRIDE_MAX_DBFS} dBFS RMS` };
  } else {
    if (!(value > BLACK_BOX_CAP_DBFS + 1e-9)) return { ok: false, code: 'override-invalid', why: `black-box-cap: ${value} dBFS is not above ${BLACK_BOX_CAP_DBFS} dBFS` };
    if (!(Number.isFinite(effectiveCapDbfs)) || value > effectiveCapDbfs + 1e-9) return { ok: false, code: 'override-invalid', why: `black-box-cap: at most the effective cap (${effectiveCapDbfs} dBFS)` };
  }
  return { ok: true, entry: { rule, kind: r.kind, value } };
}

/** A result's record of the overrides active at its time (§16.3): [{ rule, kind, value, grantedAt }] — a valid list? */
export function validOverridesRecord(list) {
  return Array.isArray(list) && list.every((o) => o && Object.prototype.hasOwnProperty.call(OVERRIDE_RULES, o.rule) && o.kind === 'raise-to'
    && typeof o.value === 'number' && Number.isFinite(o.value) && typeof o.grantedAt === 'string');
}

// SafetyPolicy (D-011, D-014, architecture §3.1, AD A-3). STRICT BY DEFAULT: the D-007 limits hold without anyone
// clicking anything. The only way to widen it is the owner-only file `local/safety-unlock.json` (git-ignored), read
// once at startup in the browser. Values are clamped to the absolute ceiling −30 dBFS RMS.
// Not via URL parameters, dialogs, settings or the console: policies can only be created here (branded, frozen), and
// the governor accepts nothing else. Agents and tests never create or edit anything under local/ (D-014).

export const ABSOLUTE_CEILING_DBFS_RMS = -30;
export const KNOWN_SIGNAL_TYPES = Object.freeze(['pink', 'multinoise']);
const UNLOCK_URL_FROM_HERE = '../../../local/safety-unlock.json';     // src/engine/io/ → repo root/local/

import { SafetyError } from './safety-error.js';

const brand = new WeakSet();

function make(fields) {
  const p = Object.freeze({
    ...fields,
    channels: Object.freeze([...fields.channels]),
    signalTypes: Object.freeze([...fields.signalTypes]),
    outputLabelPatterns: Object.freeze([...fields.outputLabelPatterns]),
  });
  brand.add(p);
  return p;
}

/** The strict D-007 policy: pink/multinoise, ≤ −35 dBFS RMS per channel, outputs 0–2, BlackHole only. */
export const STRICT_POLICY = make({
  kind: 'strict',
  capDbfsRms: -35,
  channels: [0, 1, 2],
  signalTypes: ['pink', 'multinoise'],
  outputLabelPatterns: ['^BlackHole'],
  source: 'built-in (D-007/D-011/D-014)',
});

export const isPolicy = (p) => brand.has(p);

/**
 * Parse the TEXT of an owner unlock file (pure; tests pass strings, never files under local/, AD A-19).
 * Every present field must be valid, otherwise the WHOLE unlock is rejected (architecture v1.0 §3.1: never clamped,
 * never partially applied): capDbfsRms finite and ≤ −30 (absolute ceiling); channels non-empty integers 0…31;
 * signalTypes ⊆ {pink, multinoise}; outputLabels non-empty strings (exact match). Unknown keys → rejected.
 * Returns limits { capDbfsRms?, channels?, signalTypes?, outputLabels? } or throws SafetyError('unlock-invalid').
 */
export function parseSafetyUnlock(text) {
  const fail = (why) => { throw new SafetyError('unlock-invalid', `local/safety-unlock.json rejected: ${why}`); };
  let obj;
  try { obj = JSON.parse(text); } catch (e) { fail(`not valid JSON (${e.message})`); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('not an object');
  const known = ['capDbfsRms', 'channels', 'signalTypes', 'outputLabels'];
  for (const k of Object.keys(obj)) if (!known.includes(k)) fail(`unknown key ${k}`);
  const out = {};
  if ('capDbfsRms' in obj) {
    const v = obj.capDbfsRms;
    if (typeof v !== 'number' || !Number.isFinite(v)) fail('capDbfsRms is not a number');
    if (v > ABSOLUTE_CEILING_DBFS_RMS) fail(`capDbfsRms ${v} is above the absolute ceiling ${ABSOLUTE_CEILING_DBFS_RMS} dBFS RMS`);
    out.capDbfsRms = v;
  }
  if ('channels' in obj) {
    const v = obj.channels;
    if (!Array.isArray(v) || !v.length || !v.every((c) => Number.isInteger(c) && c >= 0 && c < 32)) fail('channels must be non-empty integers 0…31');
    out.channels = [...new Set(v)].sort((a, b) => a - b);
  }
  if ('signalTypes' in obj) {
    const v = obj.signalTypes;
    if (!Array.isArray(v) || !v.length || !v.every((t) => KNOWN_SIGNAL_TYPES.includes(t))) fail('signalTypes must be a non-empty subset of pink/multinoise');
    out.signalTypes = [...new Set(v)];
  }
  if ('outputLabels' in obj) {
    const v = obj.outputLabels;
    if (!Array.isArray(v) || !v.length || !v.every((x) => typeof x === 'string' && x.length > 0)) fail('outputLabels must be non-empty strings');
    out.outputLabels = [...v];
  }
  return out;
}

/** Policy from parsed limits; no argument → the strict policy. Limits are re-checked (same rules as the parser). */
export function createSafetyPolicy(limits) {
  if (limits === undefined || limits === null) return STRICT_POLICY;
  const l = parseSafetyUnlock(JSON.stringify(limits));
  return make({
    kind: 'owner-unlock',
    capDbfsRms: l.capDbfsRms ?? STRICT_POLICY.capDbfsRms,
    channels: l.channels ?? STRICT_POLICY.channels,
    signalTypes: l.signalTypes ?? STRICT_POLICY.signalTypes,
    outputLabelPatterns: l.outputLabels ? l.outputLabels.map((x) => '^' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') : STRICT_POLICY.outputLabelPatterns,
    source: 'local/safety-unlock.json',
  });
}

/**
 * Load the active policy. Browser main thread only: fetches local/safety-unlock.json once (same origin). Anything
 * other than a 200 with valid JSON → strict. In Node (tests) always strict.
 * Returns { policy, reasons }.
 */
export async function loadSafetyPolicy() {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return { policy: STRICT_POLICY, reasons: ['not a browser: strict'] };
  try {
    const url = new URL(UNLOCK_URL_FROM_HERE, import.meta.url);
    const r = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return { policy: STRICT_POLICY, reasons: [`no owner unlock (${r.status})`] };
    const text = await r.text();
    try { return { policy: createSafetyPolicy(parseSafetyUnlock(text)), reasons: [] }; }
    catch (e) { return { policy: STRICT_POLICY, reasons: [e.message] }; }   // rejected as a whole, strict stays
  } catch (e) {
    return { policy: STRICT_POLICY, reasons: [`no owner unlock (${e?.message ?? e})`] };
  }
}

/** Does the output device label satisfy the policy? */
export function outputLabelAllowed(policy, label) {
  if (typeof label !== 'string' || !label) return false;
  return policy.outputLabelPatterns.some((p) => new RegExp(p).test(label));
}

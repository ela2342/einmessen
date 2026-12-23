// SafetyPolicy (D-011, D-014, D-026, D-032, architecture §3.1, AD A-3/SP-1). STRICT BY DEFAULT: the D-007 limits hold
// without anyone clicking anything. Device rule, channel set and cap are policy DATA (D-032: the product is
// setup-agnostic; the strict profile is this machine's test/automation profile). The only way to widen it is the
// owner-only file `local/safety-unlock.json` (git-ignored), read once at startup in the browser; an invalid file is
// rejected as a whole (never clamped). Policies are created only here (branded, frozen). Two brands (SP-1):
//   - DEPLOYABLE: STRICT_POLICY and policies loaded from local/ by loadSafetyPolicy() — the only ones the WebAudio
//     adapter accepts;
//   - TEST-ONLY: createSafetyPolicy(limits) (QE factory; works with buildPlan, the governor and the sim adapter).
// index.js does not export createSafetyPolicy/parseSafetyUnlock. Agents/tests never touch local/ (D-014).

export const ABSOLUTE_CEILING_DBFS_RMS = -30;
export const KNOWN_SIGNAL_TYPES = Object.freeze(['pink', 'multinoise']);
const UNLOCK_URL_FROM_HERE = '../../../local/safety-unlock.json';     // src/engine/io/ → repo root/local/
/**
 * BUG-009: the one optional request the app makes. A missing file answers 404, and browsers always log a failed fetch in the
 * console; no client-side code can suppress that. Console-cleanliness checks whitelist exactly this path (and only a
 * 404 for it). Exported so tests/QE checks use the same string.
 */
export const SAFETY_UNLOCK_PATH = '/local/safety-unlock.json';
// AD SP-10: reference to fetch taken at module load, so later page code can't substitute it for the unlock read
const fetchRef = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;

import { SafetyError } from './safety-error.js';

const brand = new WeakSet();
const deployable = new WeakSet();

function make(fields, isDeployable) {
  const p = Object.freeze({
    ...fields,
    channels: Object.freeze([...fields.channels]),
    signalTypes: Object.freeze([...fields.signalTypes]),
    outputLabelPatterns: Object.freeze([...fields.outputLabelPatterns]),
    micInputRule: Object.freeze({ ...fields.micInputRule, denyLabelPatterns: Object.freeze([...(fields.micInputRule?.denyLabelPatterns ?? [])]) }),
    programmeInputRule: Object.freeze({ ...fields.programmeInputRule, denyLabelPatterns: Object.freeze([...(fields.programmeInputRule?.denyLabelPatterns ?? [])]) }),
  });
  brand.add(p);
  if (isDeployable) deployable.add(p);
  return p;
}

/**
 * The strict D-007 profile (D-026): pink/multinoise, ≤ −35 dBFS RMS per channel, outputs 0–2, output label exactly
 * "BlackHole 16ch" (Chrome may append " (Virtual)") and the device must report exactly 16 output channels.
 */
export const STRICT_POLICY = make({
  kind: 'strict',
  capDbfsRms: -35,
  channels: [0, 1, 2],
  signalTypes: ['pink', 'multinoise'],
  outputLabelPatterns: ['^BlackHole 16ch( \\(Virtual\\))?$'],
  requiredMaxChannelCount: 16,
  // WD-2 (architecture §3.1): the MEASUREMENT MIC must be an acoustic input — not the output device, not a loopback
  micInputRule: { denyLabelPatterns: ['^BlackHole'], forbidOutputDevice: true, requireVerifiedDeviceId: true },
  // programme inputs (§13.2, US-007, US-009) may be loopbacks, even the output device with disjoint channels (D-036/D-039)
  programmeInputRule: { denyLabelPatterns: [], forbidOutputDevice: false },
  source: 'built-in (D-007/D-011/D-014/D-026)',
}, true);

export const isPolicy = (p) => brand.has(p);
/** Only deployable policies may drive real audio output (WebAudio adapter, SP-1). */
export const isDeployablePolicy = (p) => deployable.has(p);

/**
 * Parse the TEXT of an owner unlock file (pure; tests pass strings, never files under local/, AD A-19).
 * Every present field must be valid, otherwise the WHOLE unlock is rejected (architecture v1.0 §3.1: never clamped,
 * never partially applied): capDbfsRms finite and ≤ −30 (absolute ceiling); channels non-empty integers 0…31;
 * signalTypes ⊆ {pink, multinoise}; outputLabels non-empty strings (exact match); requiredMaxChannelCount integer
 * 1…64 or null. Unknown keys → rejected.
 * Returns limits { capDbfsRms?, channels?, signalTypes?, outputLabels?, requiredMaxChannelCount? } or throws
 * SafetyError('unlock-invalid').
 */
export function parseSafetyUnlock(text) {
  const fail = (why) => { throw new SafetyError('unlock-invalid', `local/safety-unlock.json rejected: ${why}`); };
  let obj;
  try { obj = JSON.parse(text); } catch (e) { fail(`not valid JSON (${e.message})`); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('not an object');
  const known = ['capDbfsRms', 'channels', 'signalTypes', 'outputLabels', 'requiredMaxChannelCount'];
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
  if ('requiredMaxChannelCount' in obj) {
    const v = obj.requiredMaxChannelCount;
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 64)) fail('requiredMaxChannelCount must be an integer 1…64 or null');
    out.requiredMaxChannelCount = v;
  }
  return out;
}

function fromLimits(limits, isDeployable) {
  const l = parseSafetyUnlock(JSON.stringify(limits));
  return make({
    kind: 'owner-unlock',
    capDbfsRms: l.capDbfsRms ?? STRICT_POLICY.capDbfsRms,
    channels: l.channels ?? STRICT_POLICY.channels,
    signalTypes: l.signalTypes ?? STRICT_POLICY.signalTypes,
    outputLabelPatterns: l.outputLabels ? l.outputLabels.map((x) => '^' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') : STRICT_POLICY.outputLabelPatterns,
    // own labels → no channel-count requirement unless the owner states one; strict labels keep the strict rule
    requiredMaxChannelCount: 'requiredMaxChannelCount' in l ? l.requiredMaxChannelCount
      : (l.outputLabels ? null : STRICT_POLICY.requiredMaxChannelCount),
    micInputRule: STRICT_POLICY.micInputRule,                           // not widenable by the unlock file
    programmeInputRule: STRICT_POLICY.programmeInputRule,
    source: isDeployable ? 'local/safety-unlock.json' : 'test factory (not deployable)',
  }, isDeployable);
}

/**
 * TEST-ONLY policy from limits (QE factory). No argument → the strict policy. Same validation as the unlock file.
 * Result is NOT deployable: the WebAudio adapter refuses it ('policy-not-deployable').
 */
export function createSafetyPolicy(limits) {
  if (limits === undefined || limits === null) return STRICT_POLICY;
  return fromLimits(limits, false);
}

/**
 * Load the active policy. Browser main thread only: fetches local/safety-unlock.json once (same origin). Anything
 * other than a 200 with valid JSON → strict. In Node (tests) always strict.
 * Returns { policy, reasons }.
 */
export async function loadSafetyPolicy() {
  if (typeof window === 'undefined' || !fetchRef) return { policy: STRICT_POLICY, reasons: ['not a browser: strict'] };
  try {
    const url = new URL(UNLOCK_URL_FROM_HERE, import.meta.url);
    const r = await fetchRef(url, { cache: 'no-store', credentials: 'same-origin' });
    if (!r.ok) return { policy: STRICT_POLICY, reasons: [`no owner unlock (${r.status})`] };
    const text = await r.text();
    try { return { policy: fromLimits(parseSafetyUnlock(text), true), reasons: [] }; }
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

/**
 * §13.2: may this input be the PROGRAMME input (analysis only, nothing plays)? Returns { why: null | reason, ownOutput }.
 * Loopbacks and the output device are allowed (D-036/D-039); the mic's own device too, with channels disjoint from the
 * mic channel (mic = { id, label, channel }; overlap → 'programme-overlaps-mic').
 * ownOutput[i] = true when channel i of a same-device input carries einmessen's own output (policy channels) — a label
 * for the UI, not a refusal (disjointness becomes a refusal only when US-009 plays programme).
 */
export function programmeInputAllowed(policy, input, channels, mic, output) {
  const r = policy.programmeInputRule;
  const ownOutput = (channels ?? []).map(() => false);
  if (!input?.id) return { why: 'no programme input selected', code: 'input-required', ownOutput };
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 2 || !channels.every((c) => Number.isInteger(c) && c >= 0) || new Set(channels).size !== channels.length)
    return { why: 'programme channels: 1–2 distinct input channel indices', code: 'programme-channels', ownOutput };
  // architect §13.2: the mic's device is allowed (Smaart setup: mic on 1, console feed on 3/4) with DISJOINT channels
  if (mic?.id && input.id === mic.id && channels.includes(mic.channel ?? 0))
    return { why: `programme channel ${(mic.channel ?? 0) + 1} is the measurement mic's channel`, code: 'programme-overlaps-mic', ownOutput };
  if (r.denyLabelPatterns.some((p) => new RegExp(p).test(input.label ?? ''))) return { why: `"${input.label}" is not allowed as a programme input by the ${policy.kind} policy`, code: 'input-not-allowed', ownOutput };
  const same = !!output && (input.id === output.id || (!!input.label && input.label === output.label));
  if (same && r.forbidOutputDevice) return { why: 'the programme input must not be the output device', code: 'input-not-allowed', ownOutput };
  return { why: null, code: null, ownOutput: channels.map((c) => same && policy.channels.includes(c)) };
}

/**
 * WD-2: may this input be the MEASUREMENT MIC under the policy? Returns null if allowed, else the reason.
 * input/output: { id, label }. Programme inputs use programmeInputRule (not checked here).
 */
export function micInputAllowed(policy, input, output) {
  const r = policy.micInputRule;
  if (!input?.id) return 'no measurement-mic input selected';
  if (r.denyLabelPatterns.some((p) => new RegExp(p).test(input.label ?? ''))) return `"${input.label}" is a loopback/virtual device and can't be the measurement mic`;
  if (r.forbidOutputDevice && output && (input.id === output.id || (input.label && input.label === output.label)))
    return 'the measurement mic must not be the output device';
  return null;
}

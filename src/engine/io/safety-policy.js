// SafetyPolicy (D-011, D-014, D-026, D-032, D-058, architecture §3.1, AD A-3/SP-1/§47). STRICT ALWAYS: the strict profile
// is the ONLY deployable policy. D-058 SAFE-1: the owner unlock path is removed entirely — local/safety-unlock.json is
// never read, parsed or applied (labels, channels, counts, levels, signal types); loadSafetyPolicy() only reports that
// such a file exists (unlockFileIgnored: true) so the UI can warn. Policies are created only here (branded, frozen):
//   - DEPLOYABLE: STRICT_POLICY only — the only one the WebAudio adapter accepts;
//   - TEST-ONLY: createSafetyPolicy(limits) (QE factory; works with buildPlan, the governor and the sim adapter, never
//     with real audio).
// index.js does not export createSafetyPolicy. Agents/tests never touch local/ (D-014).

/** Test-only policies (createSafetyPolicy) may not exceed this cap; they never drive real audio (not deployable). */
const TEST_POLICY_CEILING_DBFS_RMS = -20;
export const KNOWN_SIGNAL_TYPES = Object.freeze(['pink', 'multinoise']);
export const KNOWN_SAMPLE_RATES = Object.freeze([44100, 48000, 96000]);   // D-035 (= contracts SAMPLE_RATES)
/** BUG-055: may a LIVE device run at this rate under the policy? */
export const sampleRateAllowed = (policy, rate) => policy.sampleRates.includes(rate);
const UNLOCK_URL_FROM_HERE = '../../../local/safety-unlock.json';     // src/engine/io/ → repo root/local/
/**
 * BUG-009: the one optional request the app makes (D-058: only to WARN that the file is ignored). A missing file answers
 * 404, and browsers always log a failed fetch in the console; no client-side code can suppress that. Console-cleanliness
 * checks whitelist exactly this path (and only a 404 for it). Exported so tests/QE checks use the same string.
 */
export const SAFETY_UNLOCK_PATH = '/local/safety-unlock.json';
// AD SP-10: reference to fetch taken at module load, so later page code can't substitute it for the unlock read
const fetchRef = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;

import { SafetyError } from './safety-error.js';
import { audioMode } from './audio-mode.js';

const brand = new WeakSet();
const deployable = new WeakSet();

function make(fields, isDeployable) {
  const p = Object.freeze({
    ...fields,
    channels: Object.freeze([...fields.channels]),
    signalTypes: Object.freeze([...fields.signalTypes]),
    sampleRates: Object.freeze([...fields.sampleRates]),
    attestationAboveDbfsRms: fields.attestationAboveDbfsRms ?? -35,
    chainAttestationUrl: fields.chainAttestationUrl ?? null,
    chainReferenceSha: fields.chainReferenceSha ?? null,
    chainReferenceGainDbByOut: fields.chainReferenceGainDbByOut ? Object.freeze({ ...fields.chainReferenceGainDbByOut }) : null,
    acousticReference: fields.acousticReference ? Object.freeze(Object.fromEntries(Object.entries(fields.acousticReference).map(([k, v]) => [k, Object.freeze({ ...v })]))) : null,
    outputLabelPatterns: Object.freeze([...fields.outputLabelPatterns]),
    micInputRule: Object.freeze({ ...fields.micInputRule, denyLabelPatterns: Object.freeze([...(fields.micInputRule?.denyLabelPatterns ?? [])]) }),
    programmeInputRule: Object.freeze({ ...fields.programmeInputRule, denyLabelPatterns: Object.freeze([...(fields.programmeInputRule?.denyLabelPatterns ?? [])]) }),
  });
  brand.add(p);
  if (isDeployable) deployable.add(p);
  return p;
}

/**
 * The strict D-007 profile (D-026, D-056): pink/multinoise, ≤ −20 dBFS RMS per channel (E-90; default plan level −35), outputs 0–2, output label exactly
 * "BlackHole 16ch" (Chrome may append " (Virtual)") and the device must report exactly 16 output channels.
 */
export const STRICT_POLICY = make({
  kind: 'strict',
  capDbfsRms: -20,                                                     // D-056 / E-90 (was −35)
  channels: [0, 1, 2],
  signalTypes: ['pink', 'multinoise'],
  outputLabelPatterns: ['^BlackHole 16ch( \\(Virtual\\))?$'],
  requiredMaxChannelCount: 16,
  // BUG-055 (architect §11.2): the rates a LIVE device may run at. Strict = 48 kHz, the verified rig rate and the A8
  // reference; widened by a decision after a QE live check at 44.1/96 kHz. Enforced where real audio opens (WebAudio
  // open()); the sim measures the D-035 rates under any policy. Every program must match the open rate (governor, any rate).
  sampleRates: [48000],
  // D-056 / AD §43–§46 (architecture §3.1): every program with a target above this level on any channel needs a fresh
  // chain attestation (governor.attestChain operator GO, or the PULLED chain-check GO file at chainAttestationUrl, whose
  // referenceSha must equal chainReferenceSha — a hard constant: sha256 of tests/live/reference/chain_reference.json as
  // approved by the owner, D-028; value from the QE). Only this machine's strict profile names the file.
  attestationAboveDbfsRms: -35,
  // v1.48 (AE, test profile): the owner-rig acoustic reference { [out]: { gainDb } } (coherent in-band mic level − played
  // level) from an owner-approved ladder in the REAPER reference state; null = 'not evaluable' (never "passed")
  acousticReference: null,
  chainAttestationUrl: 'tests/live/out/chain-go.json',
  chainReferenceSha: '9062ec8a8096c0421dc4ba4cabee482e0995f902e3c95d6ba10806cb0deb9855',   // D-057: tests/live/reference/chain_reference.json, owner-approved 2026-12-24
  // SAFE-2 trusted chain gain (architecture §3.1 FINAL, AD §55, SG-5/SG-6): { [out]: dB } from the chain snapshot of the
  // approved reference (D-057), owner-approved, changed ONLY together with chainReferenceSha. It is the electrical gain
  // from the einmessen sample level to the speaker terminals and INCLUDES the DAC and amplifier gain — rig facts, never
  // measured, confidence LOW. An amplifier-knob change is NOT caught by the REAPER chain check, only acoustically
  // (chain-gain-changed, +3 dB). null = not set yet ⇒ every driver with confirmed power data is refused at every level.
  chainReferenceGainDbByOut: { 0: 21.54, 1: 21.54, 2: 28.28 },     // from the same file (chain_gain.py, V_FS +18 dBu); changed only with the sha
  // WD-2 (architecture §3.1): the MEASUREMENT MIC must be an acoustic input — not the output device, not a loopback
  micInputRule: { denyLabelPatterns: ['^BlackHole'], forbidOutputDevice: true, requireVerifiedDeviceId: true },
  // programme inputs (§13.2, US-007, US-009) may be loopbacks, even the output device with disjoint channels (D-036/D-039)
  programmeInputRule: { denyLabelPatterns: [], forbidOutputDevice: false },
  source: 'built-in (D-007/D-011/D-014/D-026)',
}, true);

/**
 * QE loopback mode (?audio=loopback, BUG-102): the strict profile's limits (cap, attestation level, channels, signal
 * types, rates, chain fields) with the TEST-ONLY loopback output identity instead of the device label. NEVER deployable:
 * the WebAudio adapter accepts it only in loopback mode (sinkId { type: 'none' }, no device output) and refuses every
 * other policy there; in live mode it is refused like any non-deployable policy ('policy-not-deployable').
 */
export const LOOPBACK_OUTPUT = Object.freeze({ id: 'loopback-out', label: 'einmessen loopback (no sound)' });
export const LOOPBACK_INPUT = Object.freeze({ id: 'loopback-in', label: 'einmessen loopback mic' });
const loopbackBrand = new WeakSet();
export const LOOPBACK_POLICY = (() => {
  const p = make({ ...STRICT_POLICY, kind: 'loopback', outputLabelPatterns: ['^einmessen loopback \\(no sound\\)$'], requiredMaxChannelCount: null,
                   source: 'test-only loopback (?audio=loopback, no sound)' }, false);
  loopbackBrand.add(p);
  return p;
})();
/** The loopback test policy (only that object, never a copy). */
export const isLoopbackPolicy = (p) => loopbackBrand.has(p);

export const isPolicy = (p) => brand.has(p);
/** Only deployable policies may drive real audio output (WebAudio adapter, SP-1). */
export const isDeployablePolicy = (p) => deployable.has(p);

/**
 * TEST-ONLY limits for createSafetyPolicy (pure, never from a file): every present field must be valid, else the whole
 * set is refused (SafetyError 'test-policy-invalid'): capDbfsRms finite and ≤ the test ceiling; channels non-empty
 * integers 0…31; signalTypes ⊆ {pink, multinoise}; outputLabels non-empty strings; requiredMaxChannelCount integer 1…64
 * or null; sampleRates ⊆ {44100, 48000, 96000}. Unknown keys → refused.
 */
function parseTestLimits(text) {
  const fail = (why) => { throw new SafetyError('test-policy-invalid', `test policy rejected: ${why}`); };
  let obj;
  try { obj = JSON.parse(text); } catch (e) { fail(`not valid JSON (${e.message})`); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('not an object');
  const known = ['capDbfsRms', 'channels', 'signalTypes', 'outputLabels', 'requiredMaxChannelCount', 'sampleRates', 'attestationAboveDbfsRms', 'chainAttestationUrl', 'chainReferenceSha', 'chainReferenceGainDbByOut', 'acousticReference'];
  for (const k of Object.keys(obj)) if (!known.includes(k)) fail(`unknown key ${k}`);
  const out = {};
  if ('capDbfsRms' in obj) {
    const v = obj.capDbfsRms;
    if (typeof v !== 'number' || !Number.isFinite(v)) fail('capDbfsRms is not a number');
    if (v > TEST_POLICY_CEILING_DBFS_RMS) fail(`capDbfsRms ${v} is above the test ceiling ${TEST_POLICY_CEILING_DBFS_RMS} dBFS RMS`);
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
  if ('sampleRates' in obj) {
    const v = obj.sampleRates;
    if (!Array.isArray(v) || !v.length || !v.every((r) => KNOWN_SAMPLE_RATES.includes(r))) fail(`sampleRates must be a non-empty subset of ${KNOWN_SAMPLE_RATES.join('/')}`);
    out.sampleRates = [...new Set(v)].sort((a, b) => a - b);
  }
  if ('attestationAboveDbfsRms' in obj) { if (!Number.isFinite(obj.attestationAboveDbfsRms)) fail('attestationAboveDbfsRms must be a number'); out.attestationAboveDbfsRms = obj.attestationAboveDbfsRms; }
  if ('chainAttestationUrl' in obj) { if (obj.chainAttestationUrl !== null && typeof obj.chainAttestationUrl !== 'string') fail('chainAttestationUrl must be a string or null'); out.chainAttestationUrl = obj.chainAttestationUrl; }
  if ('chainReferenceSha' in obj) { if (obj.chainReferenceSha !== null && !/^[0-9a-f]{64}$/.test(obj.chainReferenceSha)) fail('chainReferenceSha must be a sha256 hex or null'); out.chainReferenceSha = obj.chainReferenceSha; }
  if ('chainReferenceGainDbByOut' in obj) {
    const v = obj.chainReferenceGainDbByOut;   // test policies may carry any numbers: validity is judged where it's used (chainGainValid)
    if (v !== null && !(v && typeof v === 'object' && !Array.isArray(v))) fail('chainReferenceGainDbByOut must be { [out]: dB } or null');
    out.chainReferenceGainDbByOut = v;
  }
  if ('acousticReference' in obj) {
    const v = obj.acousticReference;
    // AE (E-70c): both measures, compared like with like — gainDb (energy, quiet room), coherentGainDb (noisy room; optional)
    if (v !== null && !(v && typeof v === 'object' && Object.values(v).every((r) => r && Number.isFinite(r.gainDb) && (r.coherentGainDb === undefined || Number.isFinite(r.coherentGainDb)))))
      fail('acousticReference must be { [out]: { gainDb, coherentGainDb? } } or null');
    out.acousticReference = v;
  }
  if ('requiredMaxChannelCount' in obj) {
    const v = obj.requiredMaxChannelCount;
    if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 64)) fail('requiredMaxChannelCount must be an integer 1…64 or null');
    out.requiredMaxChannelCount = v;
  }
  return out;
}

/**
 * D-058 SAFE-1: the owner unlock is REMOVED. Kept only so old imports load; any text (valid or not, any fields) is
 * refused as a whole with 'unlock-invalid' and nothing is ever applied.
 */
export function parseSafetyUnlock(text) {
  void text;
  throw new SafetyError('unlock-invalid', 'local/safety-unlock.json is no longer supported (D-058): the strict profile is the only policy; the file is ignored');
}

function fromLimits(limits) {
  const l = parseTestLimits(JSON.stringify(limits));
  return make({
    kind: 'owner-unlock',
    capDbfsRms: l.capDbfsRms ?? STRICT_POLICY.capDbfsRms,
    channels: l.channels ?? STRICT_POLICY.channels,
    signalTypes: l.signalTypes ?? STRICT_POLICY.signalTypes,
    sampleRates: l.sampleRates ?? STRICT_POLICY.sampleRates,
    attestationAboveDbfsRms: l.attestationAboveDbfsRms ?? STRICT_POLICY.attestationAboveDbfsRms,
    chainAttestationUrl: 'chainAttestationUrl' in l ? l.chainAttestationUrl : null,      // test policies: no file unless given
    chainReferenceSha: 'chainReferenceSha' in l ? l.chainReferenceSha : STRICT_POLICY.chainReferenceSha,
    acousticReference: l.acousticReference ?? null,
    chainReferenceGainDbByOut: 'chainReferenceGainDbByOut' in l ? l.chainReferenceGainDbByOut : STRICT_POLICY.chainReferenceGainDbByOut,
    outputLabelPatterns: l.outputLabels ? l.outputLabels.map((x) => '^' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') : STRICT_POLICY.outputLabelPatterns,
    // own labels → no channel-count requirement unless the owner states one; strict labels keep the strict rule
    requiredMaxChannelCount: 'requiredMaxChannelCount' in l ? l.requiredMaxChannelCount
      : (l.outputLabels ? null : STRICT_POLICY.requiredMaxChannelCount),
    micInputRule: STRICT_POLICY.micInputRule,                           // not widenable by the unlock file
    programmeInputRule: STRICT_POLICY.programmeInputRule,
    source: 'test factory (not deployable)',
  }, false);
}

/**
 * TEST-ONLY policy from limits (QE factory). No argument → the strict policy. Never deployable (D-058).
 * Result is NOT deployable: the WebAudio adapter refuses it ('policy-not-deployable').
 */
export function createSafetyPolicy(limits) {
  if (limits === undefined || limits === null) return STRICT_POLICY;
  return fromLimits(limits);
}

/**
 * The active policy: ALWAYS strict (D-058 SAFE-1). Browser main thread only: checks once whether local/safety-unlock.json
 * exists (same origin, no-store) — its content is never read — and reports unlockFileIgnored so the UI can warn that the
 * file has no effect. In Node (tests) never fetches. Returns { policy: STRICT_POLICY, reasons, unlockFileIgnored }.
 */
export async function loadSafetyPolicy() {
  if (audioMode() === 'loopback') return { policy: LOOPBACK_POLICY, reasons: ['?audio=loopback: the test-only loopback policy (simulated room, no sound)'], unlockFileIgnored: false };
  if (typeof window === 'undefined' || !fetchRef) return { policy: STRICT_POLICY, reasons: ['not a browser: strict'], unlockFileIgnored: false };
  try {
    const url = new URL(UNLOCK_URL_FROM_HERE, import.meta.url);
    const r = await fetchRef(url, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
    if (r.ok) return { policy: STRICT_POLICY, reasons: ['local/safety-unlock.json exists but is ignored (D-058): the strict profile is the only one'], unlockFileIgnored: true };
    return { policy: STRICT_POLICY, reasons: [], unlockFileIgnored: false };
  } catch (e) {
    return { policy: STRICT_POLICY, reasons: [], unlockFileIgnored: false };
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

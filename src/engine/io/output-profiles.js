// D-068 / architecture §19.4: the owner's per-output chain data, out of the code. local/output-profiles.json is git-ignored,
// owner-only (agents never create or edit anything under local/). einmessen only READS it, once per device open, from this
// fixed relative path (no URL parameter, setting or console path). It applies only to the opened device it names:
//   { "schemaVersion": 1, "profiles": [ { "outputLabel": "<exact label as the adapter reports it>", "maxOutChannels": <int>,
//       "chainGainDbByOut": { "0": <dB>, … }, "chainReferenceSha": "<64 hex>" | null, "attestationPath": "<relative path>" | null,
//       "approvedAt": "<ISO time>" } ] }
// Exactly one profile must match the opened device (exact label AND exact channel count); none or several → unknown.
// Anything malformed → the whole file is ignored (never parsed partly). Unknown = the existing SG-6 path (confirmed-power
// drivers refused, everything else from −50 dBFS with the ladder first, BB-1, strictRamp, the watchdog).

const PROFILES_URL_FROM_HERE = '../../../local/output-profiles.json';   // src/engine/io/ → repo root/local/
const fetchRef = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;   // taken at load (AD SP-10)
const PROFILE_KEYS = ['outputLabel', 'maxOutChannels', 'chainGainDbByOut', 'chainReferenceSha', 'attestationPath', 'approvedAt'];
// T7: a same-origin relative path to a .json file — no scheme, no leading '/', no '..', no query or fragment
const RELATIVE_JSON_PATH = /^(?!\/)(?!.*\.\.)(?!.*:)[A-Za-z0-9._\-/]+\.json$/;

/** Parse the file text → { status: 'ok', profiles } | { status: 'invalid', why }. Strict: any problem invalidates all. */
export function parseOutputProfiles(text) {
  const bad = (why) => ({ status: 'invalid', why });
  let o;
  try { o = JSON.parse(text); } catch { return bad('not valid JSON'); }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return bad('not an object');
  if (Object.keys(o).some((k) => k !== 'schemaVersion' && k !== 'profiles')) return bad('unknown top-level key');
  if (o.schemaVersion !== 1) return bad('schemaVersion must be 1');
  if (!Array.isArray(o.profiles)) return bad('profiles must be an array');
  const profiles = [];
  for (const [i, p] of o.profiles.entries()) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return bad(`profiles[${i}] is not an object`);
    if (Object.keys(p).some((k) => !PROFILE_KEYS.includes(k))) return bad(`profiles[${i}]: unknown key`);
    if (typeof p.outputLabel !== 'string' || !p.outputLabel) return bad(`profiles[${i}].outputLabel`);
    if (!Number.isInteger(p.maxOutChannels) || p.maxOutChannels < 1) return bad(`profiles[${i}].maxOutChannels`);
    const g = p.chainGainDbByOut;
    if (!g || typeof g !== 'object' || Array.isArray(g) || !Object.entries(g).every(([k, v]) => /^\d+$/.test(k) && Number(k) < p.maxOutChannels && typeof v === 'number' && Number.isFinite(v)))
      return bad(`profiles[${i}].chainGainDbByOut`);
    if (p.chainReferenceSha !== undefined && p.chainReferenceSha !== null && !/^[0-9a-f]{64}$/.test(p.chainReferenceSha)) return bad(`profiles[${i}].chainReferenceSha`);
    if (p.attestationPath !== undefined && p.attestationPath !== null && (typeof p.attestationPath !== 'string' || !RELATIVE_JSON_PATH.test(p.attestationPath)))
      return bad(`profiles[${i}].attestationPath (a relative .json path)`);
    if (typeof p.approvedAt !== 'string' || Number.isNaN(Date.parse(p.approvedAt))) return bad(`profiles[${i}].approvedAt`);
    profiles.push(Object.freeze({ outputLabel: p.outputLabel, maxOutChannels: p.maxOutChannels, gainDbByOut: Object.freeze({ ...g }),
      referenceSha: p.chainReferenceSha ?? null, attestationUrl: p.attestationPath ?? null, approvedAt: p.approvedAt }));
  }
  return { status: 'ok', profiles: Object.freeze(profiles) };
}

/** The ONE profile for the opened device (exact label and channel count), or null (none, or several: fail closed). */
export function matchOutputProfile(profiles, { outputLabel, maxOutChannels }) {
  const m = (profiles ?? []).filter((p) => p.outputLabel === outputLabel && p.maxOutChannels === maxOutChannels);
  return m.length === 1 ? m[0] : null;
}

/**
 * Read the file (browser only; Node and a missing file → 'none'). → { status: 'ok' | 'none' | 'invalid', profiles }.
 * `fetchFn` is for tests; the adapters call it with no argument.
 */
export async function loadOutputProfiles(fetchFn = fetchRef) {
  if (typeof fetchFn !== 'function' || (fetchFn === fetchRef && typeof window === 'undefined')) return { status: 'none', profiles: [] };
  let r;
  try { r = await fetchFn(new URL(PROFILES_URL_FROM_HERE, import.meta.url), { cache: 'no-store', credentials: 'same-origin' }); } catch { return { status: 'none', profiles: [] }; }
  if (!r || !r.ok) return { status: 'none', profiles: [] };
  let text;
  try { text = await r.text(); } catch { return { status: 'invalid', profiles: [] }; }
  const p = parseOutputProfiles(text);
  return p.status === 'ok' ? p : { status: 'invalid', profiles: [], why: p.why };
}

/** For the adapters' open(): the governor's chain context and the display status for the opened device. */
export async function resolveOutputChain(device, fetchFn) {
  const f = await loadOutputProfiles(fetchFn);
  if (f.status !== 'ok') return { chain: null, outputProfile: f.status };
  const m = matchOutputProfile(f.profiles, device);
  return m ? { chain: { gainDbByOut: m.gainDbByOut, referenceSha: m.referenceSha, attestationUrl: m.attestationUrl }, outputProfile: 'matched' }
    : { chain: null, outputProfile: 'none' };
}

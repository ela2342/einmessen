// US-011 / architecture §13.4 "Contract details" (architect, 2026-12-23): takes, the dependency model and export states.
// Pure selectors — they RETURN states and never store them. One implementation of inputsFingerprint (moved from the UI).
//   setup hash (fields that change results) → takes (invalid vs topology/rate/chain gain) → designs (stale/invalid)
//   → exports (current/stale/orphaned). New-take checks: nothing is refused at save (the new take becomes active; old
//   mismatching takes turn invalid); warning on a > 1 dB level change, info on another audio session / > 24 h apart.

import { legacyDriverId } from './session.js';

/** FNV-1a (32 bit, hex) — the deterministic hash of the dependency model. */
export function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * Setup hash over the fields that change results only (architect (1)): drivers { id, out, band, way, protectionHpHz,
 * chainGainDb }, edges { id, kind, fcHz, order, phase }, routes, inputs { id, refDriver }, timingRefDriver,
 * sampleRate, micCalId. Names, groups, speakers, outputNames, notes, identify are excluded (a rename invalidates nothing).
 * drivers[].trimDb is excluded too (architect §13.4): a trim is divided out of H (X_c = the written stimulus, E-05), so it
 * never changes a result — and the step (c) ladder's auto-trims would otherwise make every design stale.
 */
export function setupHash({ topology, sampleRate, micCalId = null }) {
  const t = topology ?? {};
  const canon = {
    d: (t.drivers ?? []).map((d) => [d.id, d.out, d.band?.low ?? null, d.band?.high ?? null, d.way ?? null, d.protectionHpHz ?? null, d.chainGainDb ?? null]),
    e: (t.edges ?? []).map((e) => [e.id, e.kind, e.fcHz, e.order ?? null, e.phase ?? null]),
    r: (t.routes ?? []).map((r) => [r.input, r.driver, r.gainDb]),
    i: (t.inputs ?? []).map((i) => [i.id, i.refDriver ?? null]),
    ref: t.timingRefDriver ?? null, fs: sampleRate ?? null, cal: micCalId ?? null,
  };
  return fnv(JSON.stringify(canon));
}

/**
 * params.topology without the fields that never affect a design result (architect §13.4): drivers[].name, drivers[].group,
 * inputs[].name and the whole speakers list. A rename or regroup must not make a design stale.
 */
export function canonicalDesignTopology(t) {
  if (!t || typeof t !== 'object') return t ?? null;
  const { speakers, ...rest } = t;
  void speakers;
  return { ...rest,
    // architect §13.4: trimDb is no design input (divided out of H; design.py never reads it) — stripped like the names
    drivers: (t.drivers ?? []).map(({ name, group, trimDb, ...d }) => { void name; void group; void trimDb; return d; }),
    inputs: (t.inputs ?? []).map(({ name, ...i }) => { void name; return i; }) };
}

/** THE inputsFingerprint (architect (3)): resolved DesignParams (topology canonicalised) + the takes' engine versions + the setup hash. */
export function inputsFingerprint(resolvedParams, engineVersions = {}, setupHashValue = '') {
  const ev = (resolvedParams?.measurementIds ?? []).map((id) => `${id}:${engineVersions[id] ?? ''}`).join(',');
  let params = resolvedParams && resolvedParams.topology !== undefined ? { ...resolvedParams, topology: canonicalDesignTopology(resolvedParams.topology) } : resolvedParams;
  // legacy params.channels[].trimDb (pre-topology designs): ignored the same way (resolveParams may keep it as metadata)
  if (params && Array.isArray(params.channels)) params = { ...params, channels: params.channels.map((c) => { if (!c || typeof c !== 'object') return c; const { trimDb, ...r } = c; void trimDb; return r; }) };
  return fnv(JSON.stringify({ params, ev, setup: setupHashValue }));
}

const engineVersionOf = (m) => m?.analysis?.engineVersion ?? m?.engineVersion ?? '';
const asList = (x) => (Array.isArray(x) ? x : Object.values(x ?? {}));

/**
 * A take's state against the current setup (architect (2)): 'excluded' (verify takes are no design inputs) | 'valid' |
 * 'invalid' with reasons: status ≠ ok; rate ≠ setup; a design channel's driver (driverId, legacy: drv-{out+1}) missing
 * from the topology or on another output; the recorded plan chainGainDb ≠ the driver's current chainGainDb.
 * A different mic cal does NOT invalidate (cal is a view).
 */
export function takeState(m, { topology, sampleRate }) {
  if (m?.kind === 'verify') return { state: 'excluded', reasons: [], notes: [] };
  const reasons = [], notes = [];
  if (m?.status !== 'ok') reasons.push(`status ${m?.status}`);
  if (sampleRate !== undefined && m?.sampleRate !== sampleRate) reasons.push(`recorded at ${m?.sampleRate} Hz, setup is ${sampleRate} Hz`);
  const byId = new Map((topology?.drivers ?? []).map((d) => [d.id, d]));
  for (const ch of m?.channels ?? []) {
    const id = ch.driverId ?? legacyDriverId(ch);
    const d = byId.get(id);
    if (!d) { reasons.push(`driver ${id} is not in the topology`); continue; }
    if (d.out !== ch.out) reasons.push(`driver ${id} is now on output ${d.out + 1}, measured on ${ch.out + 1}`);
    const pc = (m.plan?.channels ?? []).find((p) => p.out === ch.out);
    // audit set (owner: a warning never blocks): a changed chain gain is a NOTE on the take, never invalidating
    if (pc && pc.chainGainDb !== undefined && (pc.chainGainDb ?? null) !== (d.chainGainDb ?? null))
      notes.push({ code: 'chain-gain-changed', driverId: id, fromDb: pc.chainGainDb ?? null, toDb: d.chainGainDb ?? null });
  }
  return { state: reasons.length ? 'invalid' : 'valid', reasons, notes };
}

/** Active take per position (architect (6)): positions[].activeTakeId if it names a take of that position, else the newest. */
export function activeTakes(session, measurements) {
  const ms = asList(measurements).filter((m) => m && m.kind !== 'verify');
  const out = {};
  for (const p of session?.positions ?? []) {
    const own = ms.filter((m) => m.positionId === p.id);
    const named = own.find((m) => m.id === p.activeTakeId);
    const newest = own.slice().sort((a, b) => (b.take ?? 0) - (a.take ?? 0) || String(b.createdAt).localeCompare(String(a.createdAt)))[0];
    out[p.id] = (named ?? newest)?.id ?? null;
  }
  return out;
}

/**
 * The whole dependency model (selectors, never stored):
 *   input { session, measurements (map | array), designs [{ id, params, inputsFingerprint }], exports [records],
 *           topology, sampleRate, micCalId, currentDesignFingerprints { [designId]: sha256 } (precomputed by the caller) }
 *   → { setupHash, activeTakes, takes { [id]: { state, reasons, notes: [{ code: 'chain-gain-changed', driverId, fromDb, toDb }] } }, designs { [id]: { state: 'current'|'stale'|'invalid', reasons } },
 *       exports { [id]: 'current'|'stale'|'orphaned' } }
 */
export function dependencyStates({ session, measurements, designs = [], exports = [], topology, sampleRate, micCalId = null, currentDesignFingerprints = {} }) {
  const hash = setupHash({ topology, sampleRate, micCalId });
  const byId = new Map(asList(measurements).map((m) => [m.id, m]));
  const takes = {};
  for (const [id, m] of byId) takes[id] = takeState(m, { topology, sampleRate });
  const ds = {};
  for (const d of designs) {
    const ids = d.params?.measurementIds ?? [];
    const reasons = [];
    for (const id of ids) {
      if (!byId.has(id)) reasons.push(`input take ${id} is missing`);
      else if (takes[id].state === 'invalid') reasons.push(`input take ${id} is invalid: ${takes[id].reasons.join('; ')}`);
    }
    if (reasons.length) { ds[d.id] = { state: 'invalid', reasons }; continue; }
    const ev = Object.fromEntries(ids.map((id) => [id, engineVersionOf(byId.get(id))]));
    const fp = d.params ? inputsFingerprint(d.params, ev, hash) : null;
    ds[d.id] = fp !== null && fp === d.inputsFingerprint ? { state: 'current', reasons: [] } : { state: 'stale', reasons: ['inputs or setup changed since the design was computed'] };
  }
  const ex = {};
  for (const r of exports) {
    const known = designs.some((d) => d.id === r.designId);
    ex[r.id] = !known ? 'orphaned' : currentDesignFingerprints[r.designId] === r.designFingerprint ? 'current' : 'stale';
  }
  return { setupHash: hash, activeTakes: activeTakes(session, measurements), takes, designs: ds, exports: ex };
}

// ---------------------------------------------------------------------------------------------------------------- new take

const LEVEL_BANDS = [500, 630, 800, 1000, 1250, 1600, 2000];   // 1/3 oct, 500 Hz–2 kHz
export const TAKE_LEVEL_DIFF_DB = 1;
export const TAKE_FAR_APART_MS = 24 * 3600 * 1000;

/** Mean |H|² over a 1/3-oct band of an IR (sparse DFT at 16 log-spaced frequencies; pure, no engine import). */
function bandLevelDb(ir, fs, fc) {
  const lo = fc * Math.pow(2, -1 / 6), hi = fc * Math.pow(2, 1 / 6), K = 16;
  let p = 0;
  for (let j = 0; j < K; j++) {
    const f = lo * Math.pow(hi / lo, (j + 0.5) / K), w = -2 * Math.PI * f / fs;
    let re = 0, im = 0;
    for (let n = 0; n < ir.length; n++) { const v = ir[n]; if (v !== 0) { re += v * Math.cos(w * n); im += v * Math.sin(w * n); } }
    p += re * re + im * im;
  }
  return 10 * Math.log10(Math.max(p / K, 1e-300));
}
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : 0.5 * (s[n / 2 - 1] + s[n / 2]); };

/**
 * New-take checks (architect (5), AE): NOTHING is refused (the new take becomes active; old takes turn invalid via
 * takeState). previous = the position's active take. → [{ severity: 'warning'|'info', code, message, ... }]:
 *   'take-level-diff' (warning): |median over 1/3-oct 500 Hz–2 kHz of the timing-ref driver's level difference| > 1 dB;
 *   'take-other-session' (info): capture.audioSessionId differs; 'take-far-apart' (info): createdAt > 24 h apart.
 */
export function newTakeChecks(newTake, previous) {
  if (!previous || !newTake) return [];
  const out = [];
  const refOut = newTake.plan?.timingRef?.out;
  const a = newTake.channels?.find((c) => c.out === refOut), b = previous.channels?.find((c) => (a?.driverId ? c.driverId === a.driverId : c.out === refOut));
  if (a?.ir && b?.ir && newTake.sampleRate === previous.sampleRate) {
    const d = median(LEVEL_BANDS.map((fc) => bandLevelDb(a.ir, newTake.sampleRate, fc) - bandLevelDb(b.ir, previous.sampleRate, fc)));
    if (Math.abs(d) > TAKE_LEVEL_DIFF_DB) out.push({ severity: 'warning', code: 'take-level-diff', diffDb: d,
      message: `level ${d > 0 ? '+' : ''}${d.toFixed(1)} dB vs the active take (timing-reference driver, 500 Hz–2 kHz): mic moved, gain changed?` });
  }
  const sa = newTake.capture?.audioSessionId, sb = previous.capture?.audioSessionId;
  if (sa && sb && sa !== sb) out.push({ severity: 'info', code: 'take-other-session', message: 'the takes come from different audio sessions' });
  const dt = Math.abs(Date.parse(newTake.createdAt) - Date.parse(previous.createdAt));
  if (dt > TAKE_FAR_APART_MS) out.push({ severity: 'info', code: 'take-far-apart', hours: dt / 3600000, message: `the takes are ${(dt / 3600000).toFixed(0)} h apart` });
  return out;
}

// Session + MicCal contracts (architecture v1.0 §6) and ID_REFERENCES (every global-id field; import remapping).

import { SAMPLE_RATES, SCHEMA_VERSIONS, CHANNEL_KINDS } from './constants.js';
import { Checker, isIsoDate } from './validate.js';

/**
 * Every field holding a global id, per record kind (keys = session-export collections). Paths are dot-separated,
 * `[]` = every element of an array, a trailing `{}` = the KEYS of that object are ids (rename the keys; see remapKeyRefs). Position ids are session-scoped and intentionally absent (never remapped).
 */
export const ID_REFERENCES = Object.freeze({
  session: Object.freeze(['id', 'measurementIds[]', 'designIds[]', 'activeDesignId', 'setup.micCalId', 'positions[].activeTakeId', 'takeOverrides{}']),
  measurements: Object.freeze(['id', 'sessionId', 'micCalId']),
  designs: Object.freeze(['id', 'sessionId', 'params.measurementIds[]', 'params.micCalId',
    'result.params.measurementIds[]', 'result.params.micCalId', 'result.micCal.id',
    // D-047: map KEYS are measurement ids ('{}' = rename the keys of that object), and the unverifiedTakes lists
    'params.measurementOverrides{}', 'result.params.measurementOverrides{}',
    'result.unverifiedTakes.used[].measurementId', 'result.unverifiedTakes.excluded[].measurementId']),
  micCals: Object.freeze(['id']),
  profiles: Object.freeze(['id', 'sourceDesignId']),
  traces: Object.freeze(['id', 'sessionId']),                        // §14: driverId / positionId are session-scoped (not remapped)
  exports: Object.freeze(['id', 'sessionId', 'designId']),            // US-011 / §13.4 (positions[].activeTakeId is in session)
});

/** @typedef {Object} Session see architecture §6. */

/** Export/level group name (D-039): free text, non-empty, trimmed, ≤ 64 characters. */
export const isGroupName = (g) => typeof g === 'string' && g.length > 0 && g.length <= 64 && g.trim() === g;
/** @typedef {{ id, name, serial, sensFactorDb, againDb?, userGainDb?, f: Float64Array, db: Float64Array, filename, text, sha256, splVerified? }} MicCal */
// userGainDb (E-80 v1.110, BUG-101): the gain the cal file was made at, entered by the user when the header has no AGain
/**
 * E-80 (architecture §13.1): SPL verification, a field on its MicCal (cannot drift from its cal). Bound to the cal
 * (calSha256 + calSerial) AND the input (device label + channel: the preamp chain). Written by the store, never by the engine.
 * @typedef {{ schemaVersion: 1, id, calSerial: string|null, calSha256: string, inputDeviceLabel: string, inputChannel: number, micGainDb: number|null,
 *             method: 'rew'|'calibrator', sigma?: 1|-1, kDb?: number, createdAt: string, note?: string }} SplVerification
 */

/** setup.identify results (architecture §11.2). */
export const IDENTIFY_RESULTS = Object.freeze(['expected', 'other', 'nothing', 'several']);

export function validateSession(s) {
  const c = new Checker();
  if (!c.obj(s, 'session')) return c.result();
  c.num(s.schemaVersion, 'schemaVersion', { min: SCHEMA_VERSIONS.session, max: SCHEMA_VERSIONS.session });
  c.str(s.id, 'id'); c.str(s.name, 'name');
  for (const k of ['createdAt', 'updatedAt']) if (!isIsoDate(s[k])) c.fail(k, 'expected an ISO 8601 date string');
  c.str(s.appVersion, 'appVersion');
  if (c.obj(s.setup, 'setup')) {
    const u = s.setup;
    c.oneOf(u.adapterKind, ['webaudio', 'sim', 'mugge'], 'setup.adapterKind');
    c.str(u.outputLabel, 'setup.outputLabel', { nullable: true }); c.str(u.inputLabel, 'setup.inputLabel', { nullable: true });
    c.oneOf(u.sampleRate, SAMPLE_RATES, 'setup.sampleRate');
    if (c.arr(u.channels, 'setup.channels')) u.channels.forEach((ch, i) => {
      const q = `setup.channels[${i}]`;
      if (!c.obj(ch, q)) return;
      c.num(ch.out, `${q}.out`, { int: true, min: 0 }); c.str(ch.role, `${q}.role`); c.oneOf(ch.kind, CHANNEL_KINDS, `${q}.kind`);
      if (!isGroupName(ch.group)) c.fail(`${q}.group`, 'group must be a non-empty, trimmed string of ≤ 64 characters (D-039)');
      c.num(ch.chainGainDb, `${q}.chainGainDb`, { nullable: true });
      c.num(ch.trimDb, `${q}.trimDb`, { min: -20, max: 0 });
    });
    c.num(u.levelDbfsRms, 'setup.levelDbfsRms', { max: -30 });
    c.num(u.timingRefOut, 'setup.timingRefOut', { int: true, min: 0, nullable: true });
    c.str(u.micCalId, 'setup.micCalId', { nullable: true });
    if (u.micOrientation !== 0 && u.micOrientation !== 90) c.fail('setup.micOrientation', 'must be 0 or 90');
    c.num(u.blocks, 'setup.blocks', { int: true, min: 1, max: 10 });
    // architecture §13.2: the programme input (analysis only) remembered for reopen; opened only on a user action
    if (u.programmeInput !== undefined && u.programmeInput !== null && c.obj(u.programmeInput, 'setup.programmeInput')) {
      c.str(u.programmeInput.deviceLabel, 'setup.programmeInput.deviceLabel');
      const ch = u.programmeInput.channels;
      if (!Array.isArray(ch) || ch.length < 1 || ch.length > 2 || !ch.every((x) => Number.isInteger(x) && x >= 0) || new Set(ch).size !== ch.length)
        c.fail('setup.programmeInput.channels', '1–2 distinct input channel indices ≥ 0');
    }
    // architecture §11.2 additive optional fields (no schemaVersion bump): shape checks only
    if (u.outputNames !== undefined && u.outputNames !== null && c.obj(u.outputNames, 'setup.outputNames'))
      for (const [k, v] of Object.entries(u.outputNames)) {
        if (!/^(0|[1-9]\d*)$/.test(k)) c.fail(`setup.outputNames.${k}`, 'key must be an output index ≥ 0');
        if (typeof v !== 'string' || v.length > 64) c.fail(`setup.outputNames.${k}`, 'name must be a string of ≤ 64 characters');
      }
    if (u.identify !== undefined && u.identify !== null && c.obj(u.identify, 'setup.identify'))
      for (const [id, r] of Object.entries(u.identify)) {
        if (!c.obj(r, `setup.identify.${id}`)) continue;
        c.oneOf(r.result, IDENTIFY_RESULTS, `setup.identify.${id}.result`);
        if (!isIsoDate(r.at)) c.fail(`setup.identify.${id}.at`, 'expected an ISO 8601 date string');
      }
    // informational only (never fed to the watchdog, architecture ruling 2026-12-23): ladderSummary() shape, extra keys allowed
    if (u.levelLadder !== undefined && u.levelLadder !== null && c.obj(u.levelLadder, 'setup.levelLadder')) {
      const l = u.levelLadder;
      if (!isIsoDate(l.at)) c.fail('setup.levelLadder.at', 'expected an ISO 8601 date string');
      if (l.sampleRate !== undefined) c.oneOf(l.sampleRate, SAMPLE_RATES, 'setup.levelLadder.sampleRate');
      if (c.obj(l.channels, 'setup.levelLadder.channels'))
        for (const [out, ch] of Object.entries(l.channels)) {
          const q = `setup.levelLadder.channels.${out}`;
          if (!/^(0|[1-9]\d*)$/.test(out)) c.fail(q, 'key must be an output index ≥ 0');
          if (!c.obj(ch, q)) continue;
          if (ch.refLevelDbfs !== undefined) c.num(ch.refLevelDbfs, `${q}.refLevelDbfs`, { nullable: true });
          if (ch.trimDb !== undefined) c.num(ch.trimDb, `${q}.trimDb`);
          if (ch.stimulusHpHz !== undefined) c.num(ch.stimulusHpHz, `${q}.stimulusHpHz`, { nullable: true });
          if (ch.steps !== undefined) c.arr(ch.steps, `${q}.steps`);
        }
    }
    if (u.topology !== undefined && u.topology !== null)
      for (const i of validateTopology(u.topology)) if (i.severity === 'error') c.fail(`setup.topology`, `${i.code}: ${i.message}`);
  }
  if (s.safety !== null && c.obj(s.safety, 'safety')) { if (!isIsoDate(s.safety.ackAt)) c.fail('safety.ackAt', 'ISO date'); c.str(s.safety.deviceKey, 'safety.deviceKey'); }
  if (s.roomNoise !== null && c.obj(s.roomNoise, 'roomNoise')) { c.num(s.roomNoise.dbfsRms, 'roomNoise.dbfsRms'); c.f32(s.roomNoise.spectrum, 'roomNoise.spectrum'); }
  if (c.arr(s.positions, 'positions')) {
    const ids = new Set();
    let mlp = 0;
    s.positions.forEach((p, i) => {
      const q = `positions[${i}]`;
      if (!c.obj(p, q)) return;
      c.str(p.id, `${q}.id`); if (ids.has(p.id)) c.fail(`${q}.id`, 'duplicate'); ids.add(p.id);
      c.str(p.label, `${q}.label`); c.num(p.order, `${q}.order`, { int: true });
      c.num(p.weight, `${q}.weight`, { min: 0 });
      for (const k of ['bassCluster', 'isMlp', 'excluded']) c.bool(p[k], `${q}.${k}`);
      if (p.activeTakeId !== undefined) c.str(p.activeTakeId, `${q}.activeTakeId`, { nullable: true });   // US-011 (default = newest)
      if (p.isMlp) mlp++;
    });
    if (s.positions.length && mlp !== 1) c.fail('positions', `exactly one isMlp position required, found ${mlp}`);
  }
  for (const k of ['measurementIds', 'designIds']) if (c.arr(s[k], k)) s[k].forEach((id, i) => c.str(id, `${k}[${i}]`));
  // D-047: per-take override { [measurementId (global)]: { useUnverified: boolean } }, optional and additive
  if (s.takeOverrides !== undefined && s.takeOverrides !== null && c.obj(s.takeOverrides, 'takeOverrides'))
    for (const [id, v] of Object.entries(s.takeOverrides)) {
      if (!id) c.fail('takeOverrides', 'empty measurement id');
      if (c.obj(v, `takeOverrides.${id}`)) { c.bool(v.useUnverified, `takeOverrides.${id}.useUnverified`);
        for (const k of Object.keys(v)) if (k !== 'useUnverified') c.fail(`takeOverrides.${id}.${k}`, 'unknown field'); }
    }
  c.str(s.activeDesignId, 'activeDesignId', { nullable: true });
  return c.result();
}

export function validateSplVerification(v) {
  const c = new Checker();
  if (!c.obj(v, 'splVerification')) return c.result();
  if (v.schemaVersion !== 1) c.fail('schemaVersion', 'must be 1');
  c.str(v.id, 'id'); c.str(v.calSerial, 'calSerial', { nullable: true }); c.str(v.createdAt, 'createdAt');
  if (typeof v.calSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(v.calSha256)) c.fail('calSha256', 'lowercase hex SHA-256');
  c.str(v.inputDeviceLabel, 'inputDeviceLabel');
  if (!Number.isInteger(v.inputChannel) || v.inputChannel < 0) c.fail('inputChannel', 'integer ≥ 0');
  c.num(v.micGainDb, 'micGainDb', { nullable: true });                 // E-80 v1.42: G_dev at the verification
  if (v.method === 'rew') { if (v.sigma !== 1 && v.sigma !== -1) c.fail('sigma', '1 or −1 for method rew'); }
  else if (v.method === 'calibrator') { if (!(typeof v.kDb === 'number' && Number.isFinite(v.kDb))) c.fail('kDb', 'finite number for method calibrator'); }
  else c.fail('method', "'rew' | 'calibrator'");
  if (v.note !== undefined) c.str(v.note, 'note');
  return c.result();
}

export function validateMicCal(m) {
  const c = new Checker();
  if (!c.obj(m, 'micCal')) return c.result();
  c.str(m.id, 'id'); c.str(m.name, 'name');
  c.str(m.serial, 'serial', { nullable: true });
  c.num(m.sensFactorDb, 'sensFactorDb', { nullable: true });
  if (m.againDb !== undefined) c.num(m.againDb, 'againDb', { nullable: true });
  if (m.userGainDb !== undefined) c.num(m.userGainDb, 'userGainDb', { nullable: true, min: -20, max: 60 });
  if (m.splVerified !== undefined && m.splVerified !== null) for (const e of validateSplVerification(m.splVerified).errors) c.errors.push(`splVerified.${e}`);
  if (c.f64(m.f, 'f') && c.f64(m.db, 'db')) {
    if (m.f.length !== m.db.length) c.fail('db', 'length must equal f');
    if (m.f.length < 10) c.fail('f', '≥ 10 points (E-40)');
    for (let i = 1; i < m.f.length; i++) if (!(m.f[i] > m.f[i - 1])) { c.fail('f', 'strictly increasing'); break; }
  }
  c.str(m.filename, 'filename'); c.str(m.text, 'text');
  if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) c.fail('sha256', 'lowercase hex SHA-256');
  return c.result();
}

// ------------------------------------------------------------------------------------------------------------------
// Topology (D-034, architecture §11.2): routing matrix inputs → drivers, shared crossover edges, protection filters.

/**
 * @typedef {{ id: string, name: string, refDriver: string|null }} TopologyInput     programme channel; refDriver = its alignment reference (null/omitted only for an unrouted input)
 * @typedef {{ id: string, name: string, out: number, way?: 'full'|'low'|'mid'|'high'|'sub', protectionHpHz?: number|null, protectionConfirmed?: boolean,
 *             band: { low: string|null, high: string|null }, trimDb: number, chainGainDb?: number, group: string }} TopologyDriver
 *             out = physical output (0-based), unique; protectionHpHz = the user's physical protection limit (E-03b)
 * @typedef {{ id: string, name: string, kind: 'full'|'2way'|'3way'|'sub', drivers: string[] }} TopologySpeaker   UI grouping only
 * @typedef {{ id: string, kind: 'crossover'|'protect-hp'|'protect-lp', fcHz: number, type: 'lr', order: number,
 *             phase: 'zero'|'minimum' }} TopologyEdge   a 'crossover' edge is ONE object shared by both neighbours
 * @typedef {{ input: string, driver: string, gainDb: number }} TopologyRoute  a driver with several routes is shared (sum)
 * @typedef {{ inputs: TopologyInput[], speakers?: TopologySpeaker[], drivers: TopologyDriver[], edges: TopologyEdge[],
 *             routes: TopologyRoute[], timingRefDriver: string, outProtection?: { [out: string]: number } }} Topology
 * @typedef {{ code: string, severity: 'error'|'warning'|'info', entity: 'input'|'driver'|'route'|'edge'|'topology',
 *             id: string|null, field?: string, message: string }} TopologyIssue
 * ids are stable session-scoped strings (never remapped on import); names are unique per entity kind.
 */

/** Issue codes → default severity (architecture §11.2). 'field-invalid' covers malformed fields (schema). */
export const TOPOLOGY_ISSUE_CODES = Object.freeze({
  'field-invalid': 'error',
  'duplicate-id': 'error',
  'duplicate-name': 'error',
  'duplicate-output': 'error',
  'duplicate-route': 'error',          // AD PV-10: two routes (input, driver) add coherently, up to +6 dB
  'output-out-of-range': 'error',
  'unknown-ref': 'error',
  'input-unrouted': 'warning',         // architect: a deliberately unused programme channel is legitimate
  'driver-unrouted': 'warning',
  'ref-driver-not-routed': 'error',
  'timing-ref-missing': 'error',
  'band-invalid': 'error',
  'xo-mismatch': 'error',
  'band-gap': 'warning',               // > 1/3 octave; info below (AE)
  'band-overlap': 'warning',           // > 1/3 octave; info below (AE)
  'shared-driver': 'info',
  'driver-in-several-speakers': 'error',  // a physical driver belongs to at most one speaker box
  'speaker-kind-mismatch': 'warning',      // speaker kind vs number/ways of its drivers
  'unprotected-hf-driver': 'error',        // a 'mid'/'high' driver without a lower edge (AE, E-03b)
  'driver-power-implausible': 'warning',   // SAFE-2 v1.63: zMinOhm < 2 or > 16 Ω, peMaxW < 1 W, > 2000 W on a mid/high (no refusal)
});

export const DRIVER_WAYS = Object.freeze(['full', 'low', 'mid', 'high', 'sub']);
export const SPEAKER_KINDS = Object.freeze(['full', '2way', '3way', 'sub']);

const EDGE_KINDS = ['crossover', 'protect-hp', 'protect-lp'];

/**
 * Validate a topology. opts: { maxOutChannels } (device outputs; default 32). Returns TopologyIssue[] (empty = clean).
 * Errors block measurement and design; warnings and info are shown.
 */
export function validateTopology(t, opts = {}) {
  const issues = [];
  const add = (code, entity, id, message, field, severity = TOPOLOGY_ISSUE_CODES[code]) =>
    issues.push({ code, severity, entity, id: id ?? null, ...(field ? { field } : {}), message });
  if (!t || typeof t !== 'object' || Array.isArray(t)) { add('field-invalid', 'topology', null, 'topology must be an object'); return issues; }
  const list = (k) => (Array.isArray(t[k]) ? t[k] : (add('field-invalid', 'topology', null, `${k} must be an array`, k), []));
  const inputs = list('inputs'), drivers = list('drivers'), edges = list('edges'), routes = list('routes');
  const maxOut = opts.maxOutChannels ?? 32;
  const str = (v) => typeof v === 'string' && v.length > 0;

  // ids and names per kind
  for (const [entity, arr] of [['input', inputs], ['driver', drivers], ['edge', edges]]) {
    const ids = new Set(), names = new Set();
    arr.forEach((x, i) => {
      if (!x || typeof x !== 'object') { add('field-invalid', entity, null, `${entity} ${i} is not an object`); return; }
      if (!str(x.id)) add('field-invalid', entity, null, `${entity} ${i}: id must be a non-empty string`, 'id');
      else if (ids.has(x.id)) add('duplicate-id', entity, x.id, `duplicate ${entity} id ${x.id}`, 'id');
      else ids.add(x.id);
      if (entity !== 'edge') {
        if (!str(x.name)) add('field-invalid', entity, x.id, `${entity} ${x.id}: name must be a non-empty string`, 'name');
        else if (names.has(x.name)) add('duplicate-name', entity, x.id, `duplicate ${entity} name "${x.name}"`, 'name');
        else names.add(x.name);
      }
    });
  }
  const inputById = new Map(inputs.filter((x) => str(x?.id)).map((x) => [x.id, x]));
  const driverById = new Map(drivers.filter((x) => str(x?.id)).map((x) => [x.id, x]));
  const edgeById = new Map(edges.filter((x) => str(x?.id)).map((x) => [x.id, x]));

  // edges
  for (const e of edges) {
    if (!e || !str(e.id)) continue;
    if (!EDGE_KINDS.includes(e.kind)) add('field-invalid', 'edge', e.id, `kind must be ${EDGE_KINDS.join('|')}`, 'kind');
    if (!(typeof e.fcHz === 'number' && Number.isFinite(e.fcHz) && e.fcHz > 0)) add('field-invalid', 'edge', e.id, 'fcHz must be a positive number', 'fcHz');
    if (e.type !== 'lr') add('field-invalid', 'edge', e.id, "type must be 'lr'", 'type');
    if (!(Number.isInteger(e.order) && e.order >= 2 && e.order % 2 === 0)) add('field-invalid', 'edge', e.id, 'order must be an even integer ≥ 2', 'order');
    if (e.phase !== 'zero' && e.phase !== 'minimum') add('field-invalid', 'edge', e.id, "phase must be 'zero' or 'minimum'", 'phase');
  }

  // drivers
  const outs = new Map();
  for (const d of drivers) {
    if (!d || !str(d.id)) continue;
    if (!Number.isInteger(d.out) || d.out < 0) add('field-invalid', 'driver', d.id, 'out must be an integer ≥ 0', 'out');
    else {
      if (d.out >= maxOut) add('output-out-of-range', 'driver', d.id, `output ${d.out + 1} exceeds the device's ${maxOut} outputs`, 'out');
      if (outs.has(d.out)) add('duplicate-output', 'driver', d.id, `output ${d.out + 1} already used by driver ${outs.get(d.out)}`, 'out');
      else outs.set(d.out, d.id);
    }
    if (!(typeof d.trimDb === 'number' && d.trimDb <= 0 && d.trimDb >= -20)) add('field-invalid', 'driver', d.id, 'trimDb must be 0…−20', 'trimDb');
    if (!isGroupName(d.group)) add('field-invalid', 'driver', d.id, 'group must be a non-empty, trimmed string of ≤ 64 characters (D-039)', 'group');
    if (d.way !== undefined && !DRIVER_WAYS.includes(d.way)) add('field-invalid', 'driver', d.id, `way must be ${DRIVER_WAYS.join('|')}`, 'way');
    // IC-2/IC-4 (architecture §3.1 "Confirmations are bound"): absent | false | true (legacy: loads, counts as unconfirmed) |
    // a binding { confirmedAt, outputKey, value } — its VALIDITY for this output is confirmationValid(), not the validator
    if (!confirmationShapeOk(d.protectionConfirmed)) add('field-invalid', 'driver', d.id, 'protectionConfirmed must be a boolean or a binding { confirmedAt, outputKey, value }', 'protectionConfirmed');
    // SAFE-2 (architecture §3.1, AE E-90 v1.53): optional power data; only peMaxConfirmed === true makes them count
    for (const k of ['peMaxW', 'zMinOhm', 'sensitivity']) if (d[k] !== undefined && d[k] !== null && !(typeof d[k] === 'number' && Number.isFinite(d[k]) && (k === 'sensitivity' || d[k] > 0))) add('field-invalid', 'driver', d.id, `${k} must be a positive number or null`, k);
    // v1.63 (AE, BUG-069): input ranges — outside → field-invalid (refused, never clamped); plausibility → warning only
    if (typeof d.peMaxW === 'number' && Number.isFinite(d.peMaxW) && d.peMaxW > 0 && !(d.peMaxW >= 0.5 && d.peMaxW <= 5000)) add('field-invalid', 'driver', d.id, 'peMaxW must be 0.5…5000 W (the thermal/continuous rating)', 'peMaxW');
    if (typeof d.zMinOhm === 'number' && Number.isFinite(d.zMinOhm) && d.zMinOhm > 0 && !(d.zMinOhm >= 1 && d.zMinOhm <= 32)) add('field-invalid', 'driver', d.id, 'zMinOhm must be 1.0…32.0 Ω (Re or the data-sheet minimum)', 'zMinOhm');
    if (typeof d.zMinOhm === 'number' && d.zMinOhm >= 1 && d.zMinOhm <= 32 && (d.zMinOhm < 2 || d.zMinOhm > 16)) add('driver-power-implausible', 'driver', d.id, `zMinOhm ${d.zMinOhm} Ω is unusual (2…16 Ω expected): check Re / the data-sheet minimum`, 'zMinOhm');
    if (typeof d.peMaxW === 'number' && d.peMaxW >= 0.5 && d.peMaxW <= 5000) {
      if (d.peMaxW < 1) add('driver-power-implausible', 'driver', d.id, `peMaxW ${d.peMaxW} W is very low: check the thermal rating`, 'peMaxW');
      if (d.peMaxW > 2000 && (d.way === 'mid' || d.way === 'high')) add('driver-power-implausible', 'driver', d.id, `peMaxW ${d.peMaxW} W on a ${d.way} driver: a system rating ("with a crossover at X")? Use the driver's own Pe`, 'peMaxW');
    }
    if (!confirmationShapeOk(d.peMaxConfirmed)) add('field-invalid', 'driver', d.id, 'peMaxConfirmed must be a boolean or a binding { confirmedAt, outputKey, value }', 'peMaxConfirmed');
    if (d.protectionHpHz !== undefined && d.protectionHpHz !== null && !(typeof d.protectionHpHz === 'number' && d.protectionHpHz >= 20 && d.protectionHpHz <= 10000))
      add('field-invalid', 'driver', d.id, 'protectionHpHz must be 20…10000 Hz or null', 'protectionHpHz');
    if (d.chainGainDb !== undefined && d.chainGainDb !== null && !(typeof d.chainGainDb === 'number' && Number.isFinite(d.chainGainDb))) add('field-invalid', 'driver', d.id, 'chainGainDb must be a number', 'chainGainDb');
    if ((d.way === 'mid' || d.way === 'high') && (d.band?.low ?? null) === null)
      add('unprotected-hf-driver', 'driver', d.id, `a '${d.way}' driver needs a lower edge (crossover or protection HP); refused as an output (E-03b)`, 'band.low');
    const b = d.band;
    if (!b || typeof b !== 'object') { add('field-invalid', 'driver', d.id, 'band must be { low, high }', 'band'); continue; }
    for (const side of ['low', 'high']) {
      const ref = b[side];
      if (ref === null) continue;
      const e = edgeById.get(ref);
      if (!e) { add('unknown-ref', 'driver', d.id, `band.${side} references unknown edge ${ref}`, `band.${side}`); continue; }
      const okKind = side === 'low' ? ['crossover', 'protect-hp'] : ['crossover', 'protect-lp'];
      if (!okKind.includes(e.kind)) add('band-invalid', 'driver', d.id, `band.${side} cannot be a ${e.kind} edge`, `band.${side}`);
    }
    const lo = edgeById.get(b.low)?.fcHz, hi = edgeById.get(b.high)?.fcHz;
    if (b.low !== null && b.low === b.high) add('band-invalid', 'driver', d.id, 'band.low and band.high are the same edge', 'band');
    else if (Number.isFinite(lo) && Number.isFinite(hi) && !(lo < hi)) add('band-invalid', 'driver', d.id, `band low ${lo} Hz ≥ high ${hi} Hz`, 'band');
  }

  // routes
  const pairs = new Set(), routedInputs = new Map(), routedDrivers = new Map();
  routes.forEach((r, i) => {
    if (!r || typeof r !== 'object') { add('field-invalid', 'route', null, `route ${i} is not an object`); return; }
    const rid = `${r.input}→${r.driver}`;
    let ok = true;
    if (!inputById.has(r.input)) { add('unknown-ref', 'route', rid, `route ${i}: unknown input ${r.input}`, 'input'); ok = false; }
    if (!driverById.has(r.driver)) { add('unknown-ref', 'route', rid, `route ${i}: unknown driver ${r.driver}`, 'driver'); ok = false; }
    if (!(typeof r.gainDb === 'number' && Number.isFinite(r.gainDb))) add('field-invalid', 'route', rid, 'gainDb must be a finite number', 'gainDb');
    if (!ok) return;
    if (pairs.has(rid)) { add('duplicate-route', 'route', rid, `input ${r.input} → driver ${r.driver} appears more than once (coherent sum, up to +6 dB)`); return; }
    pairs.add(rid);
    (routedInputs.get(r.input) ?? routedInputs.set(r.input, []).get(r.input)).push(r.driver);
    (routedDrivers.get(r.driver) ?? routedDrivers.set(r.driver, []).get(r.driver)).push(r.input);
  });

  // inputs: routed, reference driver
  for (const inp of inputs) {
    if (!inp || !str(inp.id)) continue;
    const ds = routedInputs.get(inp.id) ?? [];
    if (!ds.length) add('input-unrouted', 'input', inp.id, `input ${inp.name ?? inp.id} feeds no driver`);
    // architect: an unrouted input is only a warning — it may have refDriver null/omitted; a SET refDriver must be valid
    if (!ds.length && (inp.refDriver === null || inp.refDriver === undefined)) { /* input-unrouted (warning) only */ }
    else if (!str(inp.refDriver)) add('field-invalid', 'input', inp.id, 'refDriver must be a driver id', 'refDriver');
    else if (!driverById.has(inp.refDriver)) add('unknown-ref', 'input', inp.id, `refDriver ${inp.refDriver} is not a driver`, 'refDriver');
    else if (!ds.includes(inp.refDriver)) add('ref-driver-not-routed', 'input', inp.id, `reference driver ${inp.refDriver} is not fed by input ${inp.id}`, 'refDriver');
  }
  for (const d of drivers) {
    if (!d || !str(d.id)) continue;
    const ins = routedDrivers.get(d.id) ?? [];
    if (!ins.length) add('driver-unrouted', 'driver', d.id, `driver ${d.name ?? d.id} is fed by no input`);
    if (ins.length > 1) add('shared-driver', 'driver', d.id,
      `driver ${d.name ?? d.id} is shared by ${ins.join(', ')}: the playback system must feed it Σ(input·10^(gainDb/20)) (+20·log10(${ins.length}) dB if it averages instead of sums)`);
  }

  // speakers (UI grouping; ignored by the design)
  if (t.speakers !== undefined) {
    if (!Array.isArray(t.speakers)) add('field-invalid', 'topology', null, 'speakers must be an array', 'speakers');
    else {
      const ids = new Set(), owner = new Map();
      for (const sp of t.speakers) {
        if (!sp || !str(sp.id)) { add('field-invalid', 'topology', null, 'speaker id must be a non-empty string', 'speakers'); continue; }
        if (ids.has(sp.id)) add('duplicate-id', 'topology', sp.id, `duplicate speaker id ${sp.id}`, 'speakers'); ids.add(sp.id);
        if (!str(sp.name)) add('field-invalid', 'topology', sp.id, 'speaker name must be a non-empty string', 'speakers');
        if (!SPEAKER_KINDS.includes(sp.kind)) add('field-invalid', 'topology', sp.id, `speaker kind must be ${SPEAKER_KINDS.join('|')}`, 'speakers');
        const ds = Array.isArray(sp.drivers) ? sp.drivers : (add('field-invalid', 'topology', sp.id, 'speaker drivers must be an array', 'speakers'), []);
        for (const id of ds) {
          if (!driverById.has(id)) add('unknown-ref', 'topology', sp.id, `speaker ${sp.id} references unknown driver ${id}`, 'speakers');
          else if (owner.has(id) && owner.get(id) !== sp.id) add('driver-in-several-speakers', 'driver', id, `driver ${id} is in speakers ${owner.get(id)} and ${sp.id}`);
          else owner.set(id, sp.id);
        }
        const ways = ds.map((id) => driverById.get(id)?.way).filter(Boolean);
        const want = { full: 1, '2way': 2, '3way': 3 }[sp.kind];
        if (want !== undefined && ds.length !== want) add('speaker-kind-mismatch', 'topology', sp.id, `speaker kind ${sp.kind} but ${ds.length} driver(s)`);
        else if (sp.kind === 'sub' && ways.some((w) => w !== 'sub')) add('speaker-kind-mismatch', 'topology', sp.id, 'a sub speaker with non-sub drivers');
        else if (sp.kind === 'full' && ways.some((w) => w !== 'full')) add('speaker-kind-mismatch', 'topology', sp.id, "a full-range speaker whose driver isn't 'full'");
      }
    }
  }

  // timing reference
  // RT-3b (worker-ui, AD §27): per-output protection floor { [out]: hpHz }, survives template replacement
  if (t.outProtection !== undefined && t.outProtection !== null) {
    if (typeof t.outProtection !== 'object' || Array.isArray(t.outProtection)) add('field-invalid', 'topology', null, 'outProtection must be an object { [out]: Hz }', 'outProtection');
    else for (const [k, v] of Object.entries(t.outProtection))
      if (!/^(0|[1-9]\d*)$/.test(k) || !(typeof v === 'number' && v >= 20 && v <= 10000)) add('field-invalid', 'topology', null, `outProtection.${k}: output index → 20…10000 Hz`, 'outProtection');
  }
  if (!str(t.timingRefDriver)) add('timing-ref-missing', 'topology', null, 'timingRefDriver is required (every run includes it)', 'timingRefDriver');
  else if (!driverById.has(t.timingRefDriver)) add('unknown-ref', 'topology', null, `timingRefDriver ${t.timingRefDriver} is not a driver`, 'timingRefDriver');

  // per input: crossover consistency, gaps and overlaps between its drivers' bands
  for (const [inputId, dIds] of routedInputs) {
    const ds = dIds.map((id) => driverById.get(id)).filter((d) => d?.band && typeof d.band === 'object');
    const asLow = new Set(), asHigh = new Set();
    for (const d of ds) {
      if (edgeById.get(d.band.low)?.kind === 'crossover') asLow.add(d.band.low);
      if (edgeById.get(d.band.high)?.kind === 'crossover') asHigh.add(d.band.high);
    }
    for (const e of new Set([...asLow, ...asHigh])) if (asLow.has(e) !== asHigh.has(e))
      add('xo-mismatch', 'edge', e, `crossover ${e} is used only as ${asLow.has(e) ? 'low' : 'high'} edge by the drivers of input ${inputId}`);
    const bands = ds.map((d) => ({ d, lo: d.band.low === null ? 0 : edgeById.get(d.band.low)?.fcHz ?? NaN,
                                   hi: d.band.high === null ? Infinity : edgeById.get(d.band.high)?.fcHz ?? NaN }))
      .filter((b) => Number.isFinite(b.lo) && !Number.isNaN(b.hi)).sort((a, b) => a.lo - b.lo);
    for (let i = 0; i + 1 < bands.length; i++) {
      const a = bands[i], b = bands[i + 1];
      if (a.d.band.high !== null && a.d.band.high === b.d.band.low) continue;     // shared crossover: exact boundary
      if (a.hi === Infinity) {
        add('band-overlap', 'input', inputId, `drivers ${a.d.id} and ${b.d.id} overlap above ${b.lo} Hz`, undefined, 'warning');
        continue;
      }
      if (b.lo === 0) continue;
      const oct = Math.log2(b.lo / a.hi);
      if (oct > 0) add('band-gap', 'input', inputId, `gap of ${oct.toFixed(2)} oct between ${a.d.id} (${a.hi} Hz) and ${b.d.id} (${b.lo} Hz)`, undefined, oct > 1 / 3 ? 'warning' : 'info');
      else if (oct < 0) add('band-overlap', 'input', inputId, `overlap of ${(-oct).toFixed(2)} oct between ${a.d.id} (${a.hi} Hz) and ${b.d.id} (${b.lo} Hz)`, undefined, -oct > 1 / 3 ? 'warning' : 'info');
    }
  }
  return issues;
}

export const topologyErrors = (issues) => issues.filter((i) => i.severity === 'error');

// ------------------------------------------------------------------------------------------------------------------
// THE legacy channel-map → topology projection (architecture §11.2, B'; moved unchanged from src/ui/state/topology.js,
// architect + team-lead 2026-12-23). The ONLY projection: arm, the measure plan's driverId, the design params and the
// verify inputMap all use it. Pure; ids: drv-{out+1}, in-L/in-R/in-C or in-{out+1} (architect F1), spk-{out+1}, xo-1 / hp-k.

/** The legacy design presets' edge values. */
// D-065 / BUG-079: no default crossover/sub-HP edges any more (they were a real rig's values); topologyFromChannels needs explicit edges

/**
 * BB-3 (AD §97) + AD §108 BB3-1/BB3-2 (fail-safe default): is each output DESCRIBED? → { [out]: boolean }. Judged PER
 * OUTPUT, over EVERY driver on it: each driver must be COMPLETE — an explicit way (DRIVER_WAYS) and, where the rule needs
 * one (a 'high' way, or any way with a protectionHpHz), a protection confirmation valid for the output identity — AND be
 * vouched for, either by its own `described` marker ({ at: ISO time, by: non-empty string }, set by the editor for THAT
 * driver — or a test fixture) or by an owner-made protection / power confirmation (IC-1…IC-4). A whole-topology
 * `described` field is IGNORED (a stray marker from an import can never lift the cap of every output). Everything else is
 * black-box (BB-1 cap). The `blackBox: true` flag of blackBoxTopology() is informational only.
 */
export function describedMarkerValid(m) {
  return !!m && typeof m === 'object' && !Array.isArray(m) && typeof m.at === 'string' && Number.isFinite(Date.parse(m.at)) && typeof m.by === 'string' && m.by.length > 0;
}
export function topologyDescribed(topology, identity = null, now) {
  return Object.fromEntries(Object.entries(topologyDescribedDetail(topology, identity, now)).map(([o, v]) => [o, v.described]));
}
/**
 * The same judgement with the reasons, for the UI's per-output rows: { [out]: { described, missing: [{ driverId, what }] } },
 * what ∈ 'way' (no explicit way) | 'protection-hp' (a protection HP needed but not confirmed) | 'marker' (neither a
 * driver marker nor an owner confirmation).
 */
export function topologyDescribedDetail(topology, identity = null, now) {
  const out = {};
  for (const d of topology?.drivers ?? []) {
    const o = (out[d.out] ??= { described: true, missing: [] });
    const protOk = driverConfirmed(d, 'protection', identity, now);
    const needsProt = d.way === 'high' || typeof d.protectionHpHz === 'number';
    if (!DRIVER_WAYS.includes(d.way)) o.missing.push({ driverId: d.id, what: 'way' });
    if (needsProt && !protOk) o.missing.push({ driverId: d.id, what: 'protection-hp' });
    if (!(describedMarkerValid(d.described) || protOk || driverConfirmed(d, 'power', identity, now))) o.missing.push({ driverId: d.id, what: 'marker' });
    o.described = o.missing.length === 0;
  }
  return out;
}
/** Test fixtures / the editor's per-driver marker: every driver of `t` marked described (a copy). */
export function withDriversDescribed(t, marker = { at: '2026-01-01T00:00:00.000Z', by: 'fixture' }) {
  return { ...t, drivers: (t.drivers ?? []).map((d) => ({ ...d, described: { ...marker } })) };
}

/** D-065 / AD §92 BB-1 (architecture §3.1): the cap of an output without a speaker description (the unattested region). */
export const BLACK_BOX_CAP_DBFS = -35;
/**
 * D-065 (architecture §3.1/§4.2): the BLACK-BOX topology — what arm() gets without a user speaker setup. One input and
 * one full-range driver per SELECTED output (ids drv-{out+1}, in-{out+1}, spk-{out+1}), open band edges, routes 1:1, no
 * edges, no protection data; every driver is marked blackBox: true (BB-1: such outputs are capped at ≤ −35 dBFS RMS until
 * a speaker description exists). channels: [{ out, name? }] or [out]. An empty selection gives an empty topology, which
 * the governor refuses ('no-outputs-selected').
 */
export function blackBoxTopology(channels = []) {
  const list = channels.map((c) => (typeof c === 'number' ? { out: c } : c)).filter((c) => Number.isInteger(c?.out) && c.out >= 0);
  const seen = new Set(), t = { inputs: [], speakers: [], drivers: [], edges: [], routes: [], timingRefDriver: '' };
  for (const c of list) {
    if (seen.has(c.out)) continue;
    seen.add(c.out);
    const n = c.name || `Out ${c.out + 1}`, id = `drv-${c.out + 1}`, inId = `in-${c.out + 1}`, sub = c.kind === 'sub';   // kind: a hint only
    t.inputs.push({ id: inId, name: n, refDriver: id });
    t.drivers.push({ id, name: n, out: c.out, way: sub ? 'sub' : 'full', protectionHpHz: null, band: { low: null, high: null }, trimDb: 0, group: 'Outputs', blackBox: true });
    t.speakers.push({ id: `spk-${c.out + 1}`, name: n, kind: sub ? 'sub' : 'full', drivers: [id] });
    t.routes.push({ input: inId, driver: id, gainDb: 0 });
  }
  t.timingRefDriver = t.drivers[0]?.id ?? '';
  return t;
}
const LEGACY_PHASES = Object.freeze({ xoPhase: 'zero', hpPhase: 'minimum' });

/** THE legacy driver id: `drv-{out+1}`, from the output only (a rename never orphans measurements or designs). */
export function legacyDriverId(c) { return `drv-${c.out + 1}`; }

// ---- IC-2 / IC-4 (AD §54, architecture §3.1 "Confirmations are bound"; QE conditions 1–4) ------------------------------
// A driver confirmation (protection HP: drivers[].protectionConfirmed; SAFE-2 power data: drivers[].peMaxConfirmed) counts
// only for THIS output and THESE values: { confirmedAt (ISO, not in the future), outputKey (output deviceId | label |
// channel | driver id), value (every confirmed field) }. Legacy `true` loads but counts as unconfirmed.
const WEAK_DEVICE_IDS = new Set(['', 'default', 'communications']);
const CONF_KEYS = ['confirmedAt', 'outputKey', 'value'];
/** The confirmed fields per kind: protection → { protectionHpHz }; power → { peMaxW, zMinOhm }. */
export function confirmationValue(kind, d) {
  if (kind === 'protection') return { protectionHpHz: d?.protectionHpHz ?? null };
  if (kind === 'power') return { peMaxW: d?.peMaxW ?? null, zMinOhm: d?.zMinOhm ?? null };
  throw new Error(`confirmation kind ${kind}`);
}
/** outputKey of a driver on an output identity { deviceId, label } → string, or null if the identity is weak (fail-safe). */
export function confirmationOutputKey(identity, driver) {
  const id = identity?.deviceId, label = identity?.label;
  if (typeof id !== 'string' || WEAK_DEVICE_IDS.has(id.trim().toLowerCase()) || id !== id.trim()) return null;
  if (typeof label !== 'string' || !label.trim()) return null;
  if (!Number.isInteger(driver?.out) || driver.out < 0 || typeof driver?.id !== 'string' || !driver.id) return null;
  return JSON.stringify([id, label, driver.out, driver.id]);
}
/** A new binding (only the UI's confirm handler, on a user action — QE 5). Throws 'confirmation-weak-output' on a weak identity. */
export function bindConfirmation({ identity, driver, kind, at = new Date() }) {
  const outputKey = confirmationOutputKey(identity, driver);
  if (outputKey === null) throw Object.assign(new Error("can't bind a confirmation to this output (no device id, the system default, or no label)"), { code: 'confirmation-weak-output' });
  const t = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(t.getTime())) throw Object.assign(new Error('confirmedAt invalid'), { code: 'confirmation-invalid' });
  return { confirmedAt: t.toISOString(), outputKey, value: confirmationValue(kind, driver) };
}
const plainObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype;
const isBinding = (b) => plainObj(b) && Object.keys(b).length === CONF_KEYS.length && CONF_KEYS.every((k) => Object.hasOwn(b, k));
function confirmationShapeOk(b) { return b === undefined || b === null || typeof b === 'boolean' || (isBinding(b) && typeof b.outputKey === 'string' && plainObj(b.value)); }
/**
 * Is `binding` a valid confirmation for this outputKey and these CURRENT values (QE 4: exact)? Exactly the three own keys;
 * confirmedAt a parseable ISO date not in the future (+5 s clock slack); outputKey a string, exact match (and not
 * null: a weak output never confirms); value exactly the current fields (same keys, Object.is per field). Else false.
 */
export function confirmationValid(binding, { outputKey, value, now = Date.now() } = {}) {
  if (!isBinding(binding) || typeof outputKey !== 'string' || !outputKey) return false;
  if (typeof binding.confirmedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(binding.confirmedAt)) return false;
  const t = Date.parse(binding.confirmedAt);
  if (!Number.isFinite(t) || t > now + 5000) return false;
  if (typeof binding.outputKey !== 'string' || binding.outputKey !== outputKey) return false;
  const v = binding.value;
  if (!plainObj(v) || !plainObj(value)) return false;
  const ka = Object.keys(v), kb = Object.keys(value);
  const fieldOk = (x) => x === null || (typeof x === 'number' && Number.isFinite(x));   // NaN/∞/strings never confirm (QE 4)
  if (ka.length !== kb.length || !kb.every((k) => Object.hasOwn(v, k) && fieldOk(v[k]) && Object.is(v[k], value[k]))) return false;
  return true;
}
/** Convenience: is driver d's `kind` confirmation valid on the output identity? (governor + UI) */
export function driverConfirmed(d, kind, identity, now) {
  const b = kind === 'protection' ? d?.protectionConfirmed : d?.peMaxConfirmed;
  return confirmationValid(b, { outputKey: confirmationOutputKey(identity, d), value: confirmationValue(kind, d), now });
}

/** Verify inputMap for a design without a topology in its params: session input id → design input id (= the role). */
export function legacyInputMap(channels = []) {
  const t = topologyFromChannels(channels);
  return Object.fromEntries(t.inputs.map((i) => [i.id, i.name]));
}

/** Legacy manual-alignment keys (a channel role) → legacyDriverId of that channel; driver-id keys stay as they are. */
export function legacyAlignmentKeys(manual, channels = []) {
  const out = {};
  for (const [k, v] of Object.entries(manual || {})) {
    const c = channels.find((x) => x.role === k);
    out[c && !/^drv-\d+$/.test(k) ? legacyDriverId(c) : k] = v;
  }
  return out;
}

function legacyFixRefs(t) {
  const fed = (inputId) => t.routes.filter((r) => r.input === inputId).map((r) => r.driver);
  const isMain = (id) => { const d = t.drivers.find((x) => x.id === id); return d && d.way !== 'sub'; };
  for (const i of t.inputs) {
    const ds = fed(i.id);
    if (!ds.includes(i.refDriver)) i.refDriver = ds.find(isMain) || ds[0] || null;   // feeds nothing → null (only 'input-unrouted')
  }
  if (!t.drivers.some((d) => d.id === t.timingRefDriver)) t.timingRefDriver = (t.drivers.find((d) => d.way !== 'sub') || t.drivers[0] || {}).id || '';
  const usedEdges = new Set(t.drivers.flatMap((d) => [d.band.low, d.band.high]).filter(Boolean));
  t.edges = t.edges.filter((e) => usedEdges.has(e.id));
  return t;
}

/**
 * Legacy channel map → equivalent topology (L / R / C mains full-range, Sub shared by all inputs). The crossover and the
 * sub protection HP are those the legacy design used (`legacy` = { xoHz, xoOrder, hpHz, hpOrder }, default 200 Hz LR4 /
 * 22 Hz LR8), so the first edit doesn't silently change the design.
 */
export function topologyFromChannels(channels = [], timingRefOut = null, edges = null) {
  // D-065 (architecture §11.2): no default rig values. Without explicit edges { xoHz, xoOrder, hpHz, hpOrder } (all four)
  // a channel list is the BLACK-BOX projection: one full-range driver per channel (a 'sub' channel too — its kind no
  // longer implies a crossover), open band edges, no protection, blackBox: true, routes 1:1; BB-3 then judges the outputs
  // by topologyDescribed() (an editor marker or owner-confirmed data), so this never lifts the −35 cap on its own.
  const L = edges && ['xoHz', 'xoOrder', 'hpHz', 'hpOrder'].every((k) => Number.isFinite(edges[k])) ? edges : null;
  const t = { inputs: [], speakers: [], drivers: [], edges: [], routes: [], timingRefDriver: '' };
  const mains = channels.filter((c) => c.kind !== 'sub');
  const subs = channels.filter((c) => c.kind === 'sub');
  // architect F1 (B' review): L/R/C → in-L / in-R / in-C; any other main → in-{out+1} (never from the mutable name)
  const inputIdOf = (c) => (['L', 'R', 'C'].includes(c.role) ? `in-${c.role}` : `in-${c.out + 1}`);
  for (const c of mains) {
    const n = ['L', 'R', 'C'].includes(c.role) ? c.role : c.name || `In ${c.out + 1}`;
    if (!t.inputs.some((i) => i.id === inputIdOf(c))) t.inputs.push({ id: inputIdOf(c), name: n, refDriver: null });
  }
  const extra = (c) => (c.chainGainDb != null ? { chainGainDb: c.chainGainDb } : {});
  if (!L) {
    for (const c of channels) {
      const sub = c.kind === 'sub', n = sub ? c.name || 'Sub' : (['L', 'R', 'C'].includes(c.role) ? c.role : c.name || `In ${c.out + 1}`);
      const id = legacyDriverId(c), inId = sub ? `in-${c.out + 1}` : inputIdOf(c);
      if (sub && !t.inputs.some((i) => i.id === inId)) t.inputs.push({ id: inId, name: n, refDriver: null });
      // worker-ui D-065 finding: the channel's kind stays a HINT (a 'sub' output plays bass: way 'sub' → the ladder's sub
      // band and identity rule), but no edges, no protection, still black-box — it implies no crossover and lifts nothing
      t.drivers.push({ id, name: c.name || n, out: c.out, way: sub ? 'sub' : 'full', protectionHpHz: null, band: { low: null, high: null },
        trimDb: c.trimDb ?? 0, group: c.group || (sub ? 'Sub' : 'Mains'), blackBox: true, ...extra(c) });
      t.speakers.push({ id: `spk-${c.out + 1}`, name: c.name || n, kind: sub ? 'sub' : 'full', drivers: [id] });
      t.routes.push({ input: inId, driver: id, gainDb: 0 });
    }
  } else {
    const xo = subs.length ? { id: 'xo-1', kind: 'crossover', fcHz: L.xoHz, type: 'lr', order: L.xoOrder, phase: LEGACY_PHASES.xoPhase } : null;
    if (xo) t.edges.push(xo);
    for (const c of mains) {
      const n = ['L', 'R', 'C'].includes(c.role) ? c.role : c.name || `In ${c.out + 1}`;
      const id = legacyDriverId(c);
      t.drivers.push({ id, name: c.name || n, out: c.out, way: 'full', protectionHpHz: null, band: { low: xo ? xo.id : null, high: null },
        trimDb: c.trimDb ?? 0, group: c.group || 'Mains', ...extra(c) });
      t.speakers.push({ id: `spk-${c.out + 1}`, name: c.name || n, kind: 'full', drivers: [id] });
      t.routes.push({ input: inputIdOf(c), driver: id, gainDb: 0 });
    }
    subs.forEach((c, k) => {
      const id = legacyDriverId(c);
      const hp = { id: `hp-${k + 1}`, kind: 'protect-hp', fcHz: L.hpHz, type: 'lr', order: L.hpOrder, phase: LEGACY_PHASES.hpPhase };
      t.edges.push(hp);
      t.drivers.push({ id, name: c.name || 'Sub', out: c.out, way: 'sub', protectionHpHz: null, band: { low: hp.id, high: xo.id },
        trimDb: c.trimDb ?? 0, group: c.group || 'Sub', ...extra(c) });
      t.speakers.push({ id: `spk-${c.out + 1}`, name: c.name || 'Sub', kind: 'sub', drivers: [id] });
      for (const i of t.inputs) t.routes.push({ input: i.id, driver: id, gainDb: 0 });
    });
  }
  const ref = t.drivers.find((d) => d.out === timingRefOut);
  t.timingRefDriver = ref ? ref.id : '';
  return legacyFixRefs(t);
}

// ------------------------------------------------------------------------------------------------------------------
// Reference traces (architecture §14 "Persistence"): RTA / live-TF snapshots in their own IDB store `traces`. Display only:
// never a take, never in a design or verify result.

export const TRACE_KINDS = Object.freeze(['rta', 'livetf']);
/** Points of the finest allowed display grid: 1/48 oct, 20 Hz…20 kHz (logGrid(20, 20000, 48)). */
export const TRACE_MAX_POINTS = Math.floor(Math.log2(20000 / 20) * 48 + 1e-9) + 1;
export const TRACES_PER_KIND_MAX = 8;

/**
 * { schemaVersion, id, sessionId, kind: 'rta'|'livetf', name ≤ 64, at (ISO), source: { layer, bands?, weighting?, averaging?,
 *   driverId?, out?, positionId? }, fHz, db, phaseDeg?, coherence?, resolutionLimited? (Float32Array, equal length,
 *   ≤ TRACE_MAX_POINTS; fHz finite, > 0, ascending; the others may hold NaN/−∞ = blank), calibrated, micCalSha, hidden }
 */
export function validateTrace(t) {
  const c = new Checker();
  if (!c.obj(t, 'trace')) return c.result();
  c.num(t.schemaVersion, 'schemaVersion', { min: SCHEMA_VERSIONS.trace, max: SCHEMA_VERSIONS.trace });
  c.str(t.id, 'id'); if (t.id === '') c.fail('id', 'must not be empty');
  c.str(t.sessionId, 'sessionId'); if (t.sessionId === '') c.fail('sessionId', 'must not be empty');
  c.oneOf(t.kind, TRACE_KINDS, 'kind');
  if (c.str(t.name, 'name') && (t.name.length > 64 || t.name.trim() !== t.name || !t.name)) c.fail('name', 'non-empty, trimmed, ≤ 64 characters');
  if (!isIsoDate(t.at)) c.fail('at', 'expected an ISO 8601 date string');
  if (c.obj(t.source, 'source')) {
    const s = t.source;
    c.str(s.layer, 'source.layer');
    if (s.bands !== undefined) c.num(s.bands, 'source.bands', { int: true, min: 1, max: 48 });
    if (s.weighting !== undefined) c.oneOf(s.weighting, ['A', 'C', 'Z'], 'source.weighting');
    if (s.averaging !== undefined && !(typeof s.averaging === 'string' || (typeof s.averaging === 'number' && Number.isFinite(s.averaging))))
      c.fail('source.averaging', 'a string or a finite number');
    if (s.driverId !== undefined) c.str(s.driverId, 'source.driverId', { nullable: true });
    if (s.out !== undefined) c.num(s.out, 'source.out', { int: true, min: 0, nullable: true });
    if (s.positionId !== undefined) c.str(s.positionId, 'source.positionId', { nullable: true });
  }
  let n;
  if (c.f32(t.fHz, 'fHz')) {
    n = t.fHz.length;
    if (n < 1 || n > TRACE_MAX_POINTS) c.fail('fHz', `1…${TRACE_MAX_POINTS} points (≤ the 1/48-oct grid)`);
    for (let i = 0; i < n; i++) if (!(Number.isFinite(t.fHz[i]) && t.fHz[i] > 0 && (i === 0 || t.fHz[i] > t.fHz[i - 1]))) { c.fail('fHz', 'finite, > 0 and strictly ascending'); break; }
  }
  c.f32(t.db, 'db', n !== undefined ? { length: n } : {});
  for (const k of ['phaseDeg', 'coherence', 'resolutionLimited']) if (t[k] !== undefined && t[k] !== null) c.f32(t[k], k, n !== undefined ? { length: n } : {});
  if (t.kind === 'rta' && (t.phaseDeg != null || t.coherence != null)) c.fail('kind', 'an rta trace has no phase/coherence');
  c.bool(t.calibrated, 'calibrated');
  if (t.micCalSha !== null && (typeof t.micCalSha !== 'string' || !/^[0-9a-f]{64}$/.test(t.micCalSha))) c.fail('micCalSha', 'lowercase hex SHA-256 or null');
  if (t.calibrated === true && t.micCalSha === null) c.fail('micCalSha', 'a calibrated trace names its cal');
  c.bool(t.hidden, 'hidden');
  return c.result();
}

// ------------------------------------------------------------------------------------------------------------------
// US-011 / architecture §13.4: export records (IDB store `exports`, metadata only, no blobs)

export const SHA256_RE = /^[0-9a-f]{64}$/;
/** { schemaVersion?, id, sessionId, designId, designFingerprint (SHA-256 hex), createdAt (ISO), files: [{ name, sha256 }] (≥ 1, unique names) } */
export function validateExportRecord(r) {
  const c = new Checker();
  if (!c.obj(r, 'export')) return c.result();
  if (r.schemaVersion !== undefined) c.num(r.schemaVersion, 'schemaVersion', { min: 1, max: 1 });
  for (const k of ['id', 'sessionId', 'designId']) if (c.str(r[k], k) && !r[k]) c.fail(k, 'must not be empty');
  if (typeof r.designFingerprint !== 'string' || !SHA256_RE.test(r.designFingerprint)) c.fail('designFingerprint', 'lowercase hex SHA-256');
  if (!isIsoDate(r.createdAt)) c.fail('createdAt', 'expected an ISO 8601 date string');
  if (c.arr(r.files, 'files')) {
    if (!r.files.length) c.fail('files', 'at least one file');
    const names = new Set();
    r.files.forEach((f, i) => {
      const q = `files[${i}]`;
      if (!c.obj(f, q)) return;
      if (c.str(f.name, `${q}.name`) && (!f.name || names.has(f.name))) c.fail(`${q}.name`, 'non-empty and unique');
      names.add(f.name);
      if (typeof f.sha256 !== 'string' || !SHA256_RE.test(f.sha256)) c.fail(`${q}.sha256`, 'lowercase hex SHA-256');
      for (const k of Object.keys(f)) if (k !== 'name' && k !== 'sha256') c.fail(`${q}.${k}`, 'metadata only: no other fields (no blobs)');
    });
  }
  for (const k of Object.keys(r)) if (!['schemaVersion', 'id', 'sessionId', 'designId', 'designFingerprint', 'createdAt', 'files'].includes(k)) c.fail(k, 'unknown field (metadata only)');
  return c.result();
}

/**
 * Import helper for ID_REFERENCES paths ending in `{}` (D-047): rename the KEYS of the object at `path` (dot path,
 * `[]` allowed) in `rec` through idMap (Map old → new). Pure apart from mutating rec in place; returns rec.
 */
export function remapKeyRefs(rec, path, idMap) {
  const parts = path.replace(/\{\}$/, '').split('.');
  const walk = (obj, i) => {
    if (obj === null || obj === undefined) return;
    if (i === parts.length) {
      if (typeof obj !== 'object' || Array.isArray(obj)) return;
      for (const k of Object.keys(obj)) if (idMap.has(k)) { const v = obj[k]; delete obj[k]; obj[idMap.get(k)] = v; }
      return;
    }
    const p = parts[i], many = p.endsWith('[]'), key = many ? p.slice(0, -2) : p;
    if (many) { if (Array.isArray(obj[key])) obj[key].forEach((el) => walk(el, i + 1)); } else walk(obj[key], i + 1);
  };
  walk(rec, 0);
  return rec;
}

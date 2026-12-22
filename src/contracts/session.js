// Session + MicCal contracts (architecture v1.0 §6) and ID_REFERENCES (every global-id field; import remapping).

import { SAMPLE_RATE, SCHEMA_VERSIONS, CHANNEL_KINDS } from './constants.js';
import { Checker, isIsoDate } from './validate.js';

/**
 * Every field holding a global id, per record kind (keys = session-export collections). Paths are dot-separated,
 * `[]` = every element of an array. Position ids are session-scoped and intentionally absent (never remapped).
 */
export const ID_REFERENCES = Object.freeze({
  session: Object.freeze(['id', 'measurementIds[]', 'designIds[]', 'activeDesignId', 'setup.micCalId']),
  measurements: Object.freeze(['id', 'sessionId', 'micCalId']),
  designs: Object.freeze(['id', 'sessionId', 'params.measurementIds[]', 'params.micCalId',
    'result.params.measurementIds[]', 'result.params.micCalId', 'result.micCal.id']),
  micCals: Object.freeze(['id']),
  profiles: Object.freeze(['id', 'sourceDesignId']),
});

/** @typedef {Object} Session see architecture §6. */
/** @typedef {{ id, name, serial, sensFactorDb, f: Float64Array, db: Float64Array, filename, text, sha256 }} MicCal */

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
    c.num(u.sampleRate, 'setup.sampleRate', { min: SAMPLE_RATE, max: SAMPLE_RATE });
    if (c.arr(u.channels, 'setup.channels')) u.channels.forEach((ch, i) => {
      const q = `setup.channels[${i}]`;
      if (!c.obj(ch, q)) return;
      c.num(ch.out, `${q}.out`, { int: true, min: 0 }); c.str(ch.role, `${q}.role`); c.oneOf(ch.kind, CHANNEL_KINDS, `${q}.kind`);
      c.oneOf(ch.group, ['tops', 'sub'], `${q}.group`);
      c.num(ch.chainGainDb, `${q}.chainGainDb`, { nullable: true });
      c.num(ch.trimDb, `${q}.trimDb`, { min: -20, max: 0 });
    });
    c.num(u.levelDbfsRms, 'setup.levelDbfsRms', { max: -30 });
    c.num(u.timingRefOut, 'setup.timingRefOut', { int: true, min: 0, nullable: true });
    c.str(u.micCalId, 'setup.micCalId', { nullable: true });
    if (u.micOrientation !== 0 && u.micOrientation !== 90) c.fail('setup.micOrientation', 'must be 0 or 90');
    c.num(u.blocks, 'setup.blocks', { int: true, min: 1, max: 10 });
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
      if (p.isMlp) mlp++;
    });
    if (s.positions.length && mlp !== 1) c.fail('positions', `exactly one isMlp position required, found ${mlp}`);
  }
  for (const k of ['measurementIds', 'designIds']) if (c.arr(s[k], k)) s[k].forEach((id, i) => c.str(id, `${k}[${i}]`));
  c.str(s.activeDesignId, 'activeDesignId', { nullable: true });
  return c.result();
}

export function validateMicCal(m) {
  const c = new Checker();
  if (!c.obj(m, 'micCal')) return c.result();
  c.str(m.id, 'id'); c.str(m.name, 'name');
  c.str(m.serial, 'serial', { nullable: true });
  c.num(m.sensFactorDb, 'sensFactorDb', { nullable: true });
  if (c.f64(m.f, 'f') && c.f64(m.db, 'db')) {
    if (m.f.length !== m.db.length) c.fail('db', 'length must equal f');
    if (m.f.length < 10) c.fail('f', '≥ 10 points (E-40)');
    for (let i = 1; i < m.f.length; i++) if (!(m.f[i] > m.f[i - 1])) { c.fail('f', 'strictly increasing'); break; }
  }
  c.str(m.filename, 'filename'); c.str(m.text, 'text');
  if (typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256)) c.fail('sha256', 'lowercase hex SHA-256');
  return c.result();
}

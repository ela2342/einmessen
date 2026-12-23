// US-011 / architecture §13.4 contracts: Measurement.take, positions[].activeTakeId, export records, ID_REFERENCES.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { validateMeasurement } from '../../../src/contracts/measurement.js';
import { validateSession, validateExportRecord, ID_REFERENCES } from '../../../src/contracts/session.js';

const load = (n) => decodeGolden(JSON.parse(readFileSync(new URL(`../../../src/contracts/golden/${n}`, import.meta.url), 'utf8')));
const sha = (c) => c.repeat(64);

test('Measurement.take (int ≥ 1, optional) and pinned (bool)', () => {
  const m = load('measurement-einmessen.json');
  assert.ok(validateMeasurement({ ...m, take: 2, pinned: true }).ok);
  assert.ok(validateMeasurement({ ...m, take: null }).ok);
  for (const bad of [{ take: 0 }, { take: 1.5 }, { take: '2' }, { pinned: 'yes' }]) assert.equal(validateMeasurement({ ...m, ...bad }).ok, false, JSON.stringify(bad));
});

test('positions[].activeTakeId: string | null | absent; remapped with the session (ID_REFERENCES)', () => {
  const s = load('session.json');
  const withTake = (v) => ({ ...s, positions: s.positions.map((p, i) => (i === 0 ? { ...p, activeTakeId: v } : p)) });
  assert.ok(validateSession(withTake('m-123')).ok); assert.ok(validateSession(withTake(null)).ok);
  assert.equal(validateSession(withTake(7)).ok, false);
  assert.ok(ID_REFERENCES.session.includes('positions[].activeTakeId'));
  assert.deepEqual([...ID_REFERENCES.exports], ['id', 'sessionId', 'designId']);
});

test('validateExportRecord: metadata only, SHA-256 fingerprints, unique file names', () => {
  const r = { id: 'x-1', sessionId: 's-1', designId: 'd-1', designFingerprint: sha('a'), createdAt: '2026-12-23T12:00:00.000Z',
              files: [{ name: 'L.wav', sha256: sha('b') }, { name: 'Sub.wav', sha256: sha('c') }] };
  assert.deepEqual(validateExportRecord(r).errors, []);
  assert.ok(validateExportRecord({ ...r, schemaVersion: 1 }).ok);
  for (const [bad, why] of [[{ id: '' }, 'id'], [{ designId: 3 }, 'designId'], [{ designFingerprint: 'ABC' }, 'fingerprint'], [{ createdAt: 'now' }, 'createdAt'],
    [{ files: [] }, 'no files'], [{ files: [{ name: 'L.wav', sha256: sha('b') }, { name: 'L.wav', sha256: sha('c') }] }, 'duplicate name'],
    [{ files: [{ name: 'L.wav', sha256: 'x' }] }, 'file sha'], [{ files: [{ name: 'L.wav', sha256: sha('b'), data: new Uint8Array(4) }] }, 'blob'],
    [{ blob: new Uint8Array(4) }, 'unknown top field'], [{ schemaVersion: 2 }, 'schema']])
    assert.equal(validateExportRecord({ ...r, ...bad }).ok, false, why);
});

test('D-047 contracts: DesignParams.measurementOverrides, DesignResult.unverifiedTakes, codes, ID_REFERENCES map keys + remapKeyRefs', async () => {
  const { validateDesignParams, validateDesignResult, DESIGN_CODES } = await import('../../../src/contracts/design.js');
  const { remapKeyRefs } = await import('../../../src/contracts/session.js');
  const r = load('design-result.json');
  assert.ok(validateDesignResult(r).ok, JSON.stringify(validateDesignResult(r).errors));
  assert.deepEqual(r.unverifiedTakes.used.map((x) => x.measurementId), ['golden-m2']);
  for (const c of ['design-uses-unverified-take', 'unverified-takes-excluded', 'override-unknown-measurement', 'no-usable-take']) assert.ok(DESIGN_CODES[c], c);
  const p = load('design-params-dj.json');
  assert.ok(validateDesignParams({ ...p, measurementOverrides: { 'golden-m1': { useUnverified: false } } }).ok);
  for (const bad of [{ 'golden-m1': { useUnverified: 'yes' } }, { 'golden-m1': { useUnverified: true, extra: 1 } }, { 'golden-m1': true }])
    assert.equal(validateDesignParams({ ...p, measurementOverrides: bad }).ok, false, JSON.stringify(bad));
  assert.equal(validateDesignResult({ ...r, unverifiedTakes: { used: [{ positionId: 'P2', reasons: [] }], excluded: [] } }).ok, false, 'measurementId required');
  const { unverifiedTakes, ...old } = r; void unverifiedTakes;
  assert.ok(validateDesignResult(old).ok, 'older results without unverifiedTakes stay valid');
  assert.ok(ID_REFERENCES.designs.includes('params.measurementOverrides{}') && ID_REFERENCES.designs.includes('result.params.measurementOverrides{}'));
  assert.ok(ID_REFERENCES.designs.includes('result.unverifiedTakes.used[].measurementId'));
  const rec = { params: { measurementOverrides: { a: { useUnverified: true }, b: { useUnverified: false } } }, result: { params: { measurementOverrides: { a: { useUnverified: true } } } } };
  const map = new Map([['a', 'a2']]);
  remapKeyRefs(rec, 'params.measurementOverrides{}', map); remapKeyRefs(rec, 'result.params.measurementOverrides{}', map);
  assert.deepEqual(rec, { params: { measurementOverrides: { a2: { useUnverified: true }, b: { useUnverified: false } } }, result: { params: { measurementOverrides: { a2: { useUnverified: true } } } } });
});

test('D-047: session.takeOverrides { [measurementId]: { useUnverified } } — shape check and map-key ID reference', async () => {
  const { remapKeyRefs } = await import('../../../src/contracts/session.js');
  const s = load('session.json');
  assert.ok(validateSession({ ...s, takeOverrides: { 'm-1': { useUnverified: true } } }).ok);
  assert.ok(validateSession({ ...s, takeOverrides: null }).ok);
  for (const bad of [{ 'm-1': { useUnverified: 1 } }, { 'm-1': { useUnverified: true, x: 1 } }, { 'm-1': 'yes' }, []])
    assert.equal(validateSession({ ...s, takeOverrides: bad }).ok, false, JSON.stringify(bad));
  assert.ok(ID_REFERENCES.session.includes('takeOverrides{}'));
  const rec = { takeOverrides: { a: { useUnverified: true } } };
  remapKeyRefs(rec, 'takeOverrides{}', new Map([['a', 'a2']]));
  assert.deepEqual(rec, { takeOverrides: { a2: { useUnverified: true } } });
});

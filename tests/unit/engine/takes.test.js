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

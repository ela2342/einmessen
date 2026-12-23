// T1 tests for src/store/db.js against an in-memory IndexedDB fake (real IDB: E2E P-IDB).
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, upgradeRecord, StoreError, STORES, DB_NAME } from '../../../src/store/db.js';
import { FakeIndexedDB } from './fake-idb.js';

const session = (id, updatedAt, extra = {}) => ({ schemaVersion: 1, id, name: id, createdAt: updatedAt, updatedAt, setup: { micCalId: 'C1' }, ...extra });
const meas = (id, sessionId) => ({ schemaVersion: 1, id, sessionId, positionId: 'P1', micCalId: 'C1', channels: [{ ir: new Float32Array([1, 2, 3]) }] });

async function fresh(storage = null) { const idb = new FakeIndexedDB(); return { idb, db: await openDb({ indexedDB: idb, storage }) }; }

test('creates exactly the stores and indexes of architecture §6', async () => {
  const { idb } = await fresh();
  const raw = idb.dbs.get(DB_NAME);
  assert.deepEqual(raw.objectStoreNames.sort(), Object.keys(STORES).sort());
  assert.deepEqual([...raw.stores.get('measurements').indexes.keys()].sort(), ['positionId', 'sessionId']);
  assert.deepEqual([...raw.stores.get('sessions').indexes.keys()], ['updatedAt']);
  assert.equal(raw.stores.get('settings').keyPath, 'key');
});

test('put/get/list/delete; typed arrays survive (structured clone)', async () => {
  const { db } = await fresh();
  await db.sessions.put(session('S1', '2026-12-22T10:00:00Z'));
  await db.sessions.put(session('S2', '2026-12-22T12:00:00Z'));
  await db.measurements.put(meas('M1', 'S1'));
  await db.measurements.put(meas('M2', 'S2'));
  assert.deepEqual((await db.listSessions()).map((s) => s.id), ['S2', 'S1'], 'newest first');
  const m = await db.measurements.get('M1');
  assert.ok(m.channels[0].ir instanceof Float32Array); assert.deepEqual([...m.channels[0].ir], [1, 2, 3]);
  assert.deepEqual((await db.listMeasurements('S1')).map((x) => x.id), ['M1']);
  await db.measurements.delete('M1');
  assert.equal(await db.measurements.get('M1'), undefined);
});

test('settings get/set with fallback', async () => {
  const { db } = await fresh();
  assert.equal(await db.getSetting('level', -45), -45);
  await db.setSetting('analyze:S1', { panels: ['mag', 'snr'] });
  assert.deepEqual(await db.getSetting('analyze:S1'), { panels: ['mag', 'snr'] });
});

test('saveAll is atomic; loadSession collects measurements, designs, mic cal, profiles', async () => {
  const { db } = await fresh();
  await db.saveAll({
    session: session('S1', '2026-12-22T10:00:00Z'),
    measurements: [meas('M1', 'S1'), meas('M2', 'S1')],
    designs: [{ schemaVersion: 1, id: 'D1', sessionId: 'S1' }],
    micCals: [{ schemaVersion: 1, id: 'C1', f: new Float64Array([20, 20000]), db: new Float64Array([0, 1]) }],
    profiles: [{ schemaVersion: 1, id: 'R1', sourceDesignId: 'D1' }, { schemaVersion: 1, id: 'R2', sourceDesignId: 'other' }],
  });
  const all = await db.loadSession('S1');
  assert.deepEqual(all.measurements.map((m) => m.id).sort(), ['M1', 'M2']);
  assert.deepEqual(all.designs.map((d) => d.id), ['D1']);
  assert.deepEqual(all.micCals.map((c) => c.id), ['C1']);
  assert.deepEqual(all.profiles.map((p) => p.id), ['R1']);
  assert.equal(await db.loadSession('nope'), null);
  // a bad record aborts the whole batch
  await assert.rejects(db.saveAll({ session: session('S9', 'x'), measurements: [{ id: 'bad' }] }), StoreError);
  assert.equal(await db.sessions.get('S9'), undefined, 'nothing written');
});

test('deleteSession removes its measurements and designs, keeps mic cals', async () => {
  const { db } = await fresh();
  await db.saveAll({ session: session('S1', 'a'), measurements: [meas('M1', 'S1')], designs: [{ schemaVersion: 1, id: 'D1', sessionId: 'S1' }],
    micCals: [{ schemaVersion: 1, id: 'C1' }] });
  await db.saveAll({ session: session('S2', 'b'), measurements: [meas('M2', 'S2')] });
  await db.deleteSession('S1');
  assert.equal(await db.sessions.get('S1'), undefined);
  assert.equal(await db.measurements.get('M1'), undefined);
  assert.equal(await db.designs.get('D1'), undefined);
  assert.ok(await db.micCals.get('C1'));
  assert.ok(await db.measurements.get('M2'), 'other session untouched');
});

test('record validation and schema versions', async () => {
  const { db } = await fresh();
  await assert.rejects(db.sessions.put({ id: 'x' }), (e) => e.code === 'bad-record');
  await assert.rejects(db.sessions.put({ schemaVersion: 1 }), (e) => e.code === 'bad-record');
  assert.throws(() => upgradeRecord('sessions', { schemaVersion: 2, id: 'x' }), (e) => e.code === 'newer-schema' && /newer einmessen/.test(e.message));
  assert.throws(() => upgradeRecord('sessions', { id: 'x' }), (e) => e.code === 'bad-record');
  const migrations = { sessions: { 1: (r) => ({ ...r, extra: true }) } };
  assert.deepEqual(upgradeRecord('sessions', { schemaVersion: 1, id: 'x' }, migrations, 2), { schemaVersion: 2, id: 'x', extra: true });
  assert.throws(() => upgradeRecord('designs', { schemaVersion: 1, id: 'x' }, migrations, 2), (e) => e.code === 'no-migration');
});

test('quota errors map to storage-full with the ux-spec message', async () => {
  const { idb, db } = await fresh();
  idb.failWrites = 'QuotaExceededError';
  await assert.rejects(db.sessions.put(session('S1', 'a')), (e) => e.code === 'storage-full' && e.message === 'Storage full. Export the session file, then delete old sessions.');
});

test('persist() is asked once on the first save and reports the result', async () => {
  let asked = 0;
  const storage = { persisted: async () => false, persist: async () => { asked++; return true; } };
  const { db } = await fresh(storage);
  await db.sessions.put(session('S1', 'a'));
  await db.sessions.put(session('S2', 'b'));
  assert.deepEqual(await db.persist(), { supported: true, persisted: true });
  assert.equal(asked, 1);
  const { db: db2 } = await fresh(null);
  assert.deepEqual(await db2.persist(), { supported: false, persisted: false });
});

test('no IndexedDB → clear error', async () => {
  await assert.rejects(openDb({ indexedDB: null }), (e) => e.code === 'no-idb');
});

test('designs are stored without DesignResult.diagnostics', async () => {
  const { db } = await fresh();
  const d = { schemaVersion: 1, id: 'D1', sessionId: 'S1', result: { latencyMaxMs: 1, diagnostics: { mask: new Uint8Array(3) } } };
  await db.designs.put(d);
  await db.saveAll({ designs: [{ ...d, id: 'D2' }] });
  for (const id of ['D1', 'D2']) { const r = await db.designs.get(id); assert.ok(!('diagnostics' in r.result)); assert.equal(r.result.latencyMaxMs, 1); }
});

test('v3: own `traces` store (index sessionId); upgrading a v2 database adds it; load/delete include traces', async () => {
  const { upgradeDatabase } = await import('../../../src/store/db.js');
  // a v2 database gets exactly the new store on upgrade (no re-create of the old ones)
  const created = [];
  upgradeDatabase({ createObjectStore: (n) => { created.push(n); return { createIndex: () => {} }; } }, 2);
  assert.deepEqual(created, ['traces']);
  const { db } = await fresh();
  const tr = (id, sessionId) => ({ schemaVersion: 1, id, sessionId, kind: 'rta', name: id, at: '2026-12-23T12:00:00.000Z', source: { layer: 'rta' },
    fHz: new Float32Array([20, 40]), db: new Float32Array([-60, -61]), calibrated: false, micCalSha: null, hidden: false });
  await db.saveAll({ session: session('S1', '2026-12-23T12:00:00Z'), traces: [tr('T1', 'S1'), tr('T2', 'S1')] });
  await db.traces.put(tr('T9', 'S9'));
  const loaded = await db.loadSession('S1');
  assert.deepEqual(loaded.traces.map((t) => t.id).sort(), ['T1', 'T2']);
  assert.ok(loaded.traces[0].fHz instanceof Float32Array);
  await db.deleteSession('S1');
  assert.deepEqual((await db.traces.list()).map((t) => t.id), ['T9'], 'another session\'s trace stays');
});

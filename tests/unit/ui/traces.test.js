// §14 reference traces (snapshots): builder → validateTrace, reduction to ≤ the 1/48-oct grid, names, limits, undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { buildTrace, reduceCurve, snapshotName, traceCalState, createTracesService } from '../../../src/ui/services/traces.js';
import { validateTrace, TRACE_MAX_POINTS, TRACES_PER_KIND_MAX } from '../../../src/contracts/session.js';

const SHA = 'a'.repeat(64);
const logF = (n, lo = 20, hi = 20000) => Float32Array.from({ length: n }, (_, i) => lo * (hi / lo) ** (i / (n - 1)));
const rtaEv = (n = 31) => ({ fHz: logF(n), dbfs: Float32Array.from({ length: n }, (_, i) => -60 - i * 0.1), calibrated: true, micCalSha: SHA, resolutionLimited: new Uint8Array(n) });

test('names: "Snap hh:mm", unique', () => {
  const at = new Date(2026, 11, 23, 12, 44);
  assert.equal(snapshotName(at, []), 'Snap 12:44');
  assert.equal(snapshotName(at, ['Snap 12:44']), 'Snap 12:44 (2)');
  assert.equal(snapshotName(at, ['Snap 12:44', 'Snap 12:44 (2)']), 'Snap 12:44 (3)');
});

test('buildTrace: an RTA event becomes a valid trace (Float32, resolutionLimited as Float32, cal flag + sha)', () => {
  const t = buildTrace({ ev: rtaEv(), kind: 'rta', source: { layer: 'rta', bands: 3, weighting: 'Z', averaging: 'S' }, sessionId: 'S1', id: 'T1', at: new Date('2026-12-23T12:00:00Z'), name: 'Snap 12:00' });
  assert.deepEqual(validateTrace(t), { ok: true, errors: [] });
  assert.ok(t.db instanceof Float32Array && t.resolutionLimited instanceof Float32Array);
  assert.equal(t.calibrated, true); assert.equal(t.micCalSha, SHA);
  const u = buildTrace({ ev: { ...rtaEv(), calibrated: true, micCalSha: null }, kind: 'rta', source: { layer: 'rta' }, sessionId: 'S1', id: 'T2', at: new Date(), name: 'x' });
  assert.equal(u.calibrated, false, 'calibrated without a known cal sha is stored as uncalibrated (validateTrace rule)');
  assert.ok(validateTrace(u).ok);
});

test('reduceCurve: a dense live-TF curve is reduced to ≤ TRACE_MAX_POINTS, ascending, power mean for dB', () => {
  const n = 4000, f = logF(n), db = new Float32Array(n).fill(-20);
  const r = reduceCurve(f, { db, phaseDeg: new Float32Array(n).fill(10), coherence: null });
  assert.ok(r.fHz.length <= TRACE_MAX_POINTS && r.fHz.length > 300);
  for (let i = 1; i < r.fHz.length; i++) assert.ok(r.fHz[i] > r.fHz[i - 1]);
  assert.ok(Math.abs(r.cols.db[10] + 20) < 1e-4); assert.ok(Math.abs(r.cols.phaseDeg[10] - 10) < 1e-4); assert.equal(r.cols.coherence, null);
  const t = buildTrace({ ev: { fHz: f, magDb: db, phaseDeg: new Float32Array(n), coherence: new Float32Array(n).fill(0.9), calibrated: false }, kind: 'livetf', source: { layer: 'tf', driverId: 'drv-1', out: 0 }, sessionId: 'S1', id: 'T3', at: new Date(), name: 'TF' });
  assert.ok(validateTrace(t).ok, JSON.stringify(validateTrace(t).errors));
});

test('cal state: same cal ok, different cal marked, uncalibrated trace with a cal now marked', () => {
  assert.equal(traceCalState({ calibrated: true, micCalSha: SHA }, SHA), 'ok');
  assert.equal(traceCalState({ calibrated: true, micCalSha: SHA }, 'b'.repeat(64)), 'other-cal');
  assert.equal(traceCalState({ calibrated: false, micCalSha: null }, SHA), 'uncalibrated');
  assert.equal(traceCalState({ calibrated: false, micCalSha: null }, null), 'ok');
});

test('service: snapshot persists, ≤ 8 per kind, rename/toggle persist, remove + restore (undo)', async () => {
  const st = createStore({ ...initialState(), session: { id: 'S1' } });
  const saved = new Map();
  const db = { traces: { put: async (t) => { saved.set(t.id, t); return t; }, delete: async (id) => { saved.delete(id); } } };
  let n = 0;
  const svc = createTracesService({ store: st, db, newId: () => `T${++n}`, now: () => new Date(2026, 11, 23, 12, 44) });
  const r = await svc.snapshot({ ev: rtaEv(), source: { layer: 'rta' } });
  assert.ok(r.ok); assert.equal(r.trace.name, 'Snap 12:44'); assert.ok(saved.has('T1'));
  for (let i = 1; i < TRACES_PER_KIND_MAX; i++) assert.ok((await svc.snapshot({ ev: rtaEv(), source: { layer: 'rta' } })).ok);
  const over = await svc.snapshot({ ev: rtaEv(), source: { layer: 'rta' } });
  assert.equal(over.ok, false); assert.match(over.reason, /At most 8/);
  await svc.rename('T1', '  before   EQ ');
  assert.equal(st.get().traces.T1.name, 'before EQ'); assert.equal(saved.get('T1').name, 'before EQ');
  await svc.toggle('T1'); assert.equal(st.get().traces.T1.hidden, true);
  const gone = await svc.remove('T1');
  assert.equal(st.get().traces.T1, undefined); assert.equal(saved.has('T1'), false);
  await svc.restore(gone); assert.equal(st.get().traces.T1.name, 'before EQ'); assert.ok(saved.has('T1'));
  assert.equal((await svc.snapshot({ ev: null, source: { layer: 'rta' } })).ok, false);
});

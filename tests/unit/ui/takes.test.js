// US-011 step 1: takes per position, the active take, read-time defaults (architecture §13.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { takesByPosition, activeTakeMap, activeMeasurements, positionTakeInfo, nextTakeNumber } from '../../../src/ui/state/takes.js';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createMeasureService, makePositions } from '../../../src/ui/services/measure.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { resolveParams } from '../../../src/ui/services/design.js';
import { storageUsage } from '../../../src/ui/state/selectors.js';
import { readFileSync } from 'node:fs';
import { LRSUB } from './fixtures.js';

const sess = (positions) => ({ ...makeSession('t', undefined, { channels: LRSUB }), positions });
const ms = {
  a: { id: 'a', positionId: 'P1', status: 'ok', createdAt: '2026-12-23T08:00:00Z' },               // legacy: no take → take 1
  b: { id: 'b', positionId: 'P1', status: 'ok', take: 2, createdAt: '2026-12-23T09:00:00Z' },
  c: { id: 'c', positionId: 'P2', status: 'ok', take: 1, createdAt: '2026-12-23T08:30:00Z' },
};

test('takes: by position, newest active by default, activeTakeId wins, next number = max + 1', () => {
  const s = sess(makePositions());
  assert.deepEqual(takesByPosition(ms).P1.map((m) => m.id), ['a', 'b']);
  assert.deepEqual(activeTakeMap(s, ms).P1, 'b', 'no activeTakeId → the newest take');
  const s2 = { ...s, positions: s.positions.map((p) => (p.id === 'P1' ? { ...p, activeTakeId: 'a' } : p)) };
  assert.equal(activeTakeMap(s2, ms).P1, 'a');
  assert.deepEqual(Object.keys(activeMeasurements(s2, ms)).sort(), ['a', 'c']);
  assert.equal(nextTakeNumber(ms, 'P1'), 3);
  assert.equal(nextTakeNumber(ms, 'P5'), 1);
});

test('takes: a stale activeTakeId falls back to the newest take and says so (architect: visible note)', () => {
  const s = sess(makePositions().map((p) => (p.id === 'P1' ? { ...p, activeTakeId: 'gone' } : p)));
  const i = positionTakeInfo(s, ms, 'P1');
  assert.equal(i.active.id, 'b'); assert.equal(i.count, 2); assert.equal(i.takeNo, 2); assert.equal(i.fallback, true);
  assert.equal(positionTakeInfo(sess(makePositions()), ms, 'P1').fallback, false, 'no activeTakeId is not a fallback note');
  assert.equal(positionTakeInfo(s, ms, 'P3').count, 0);
});

test('Keep: a re-measure becomes take 2 and the active take; take 1 is kept (never deleted)', async () => {
  const s = sess(makePositions());
  const store = createStore({ ...initialState(), session: s, measurements: { a: ms.a }, measure: { ...initialState().measure, phase: 'review' } });
  const saved = [], deleted = [];
  const db = { measurements: { put: async (m) => saved.push(m), delete: async (id) => deleted.push(id) } };
  const toasts = [];
  const audio = { onStop: () => () => {}, blockReason: () => null, adapter: null };
  const measure = createMeasureService({ store, audio, db, toast: (t) => toasts.push(t), getEngine: async () => null, getLadder: () => null });
  const m = { id: 'n', positionId: 'P1', status: 'ok', createdAt: '2026-12-23T10:00:00Z', channels: [], analysis: { engineVersion: 'e' } };
  store.set((st) => ({ ...st, measure: { ...st.measure, pendingResult: { measurement: m, autoKeepAt: null } } }));
  await measure.keep();
  assert.equal(saved[0].take, 2);
  assert.deepEqual(deleted, [], 'nothing deleted');
  const st = store.get();
  assert.deepEqual(Object.keys(st.measurements).sort(), ['a', 'n']);
  assert.equal(st.session.positions.find((p) => p.id === 'P1').activeTakeId, 'n');
  assert.ok(st.session.measurementIds.includes('n'));
  assert.match(toasts[0], /take 2/);
});

test('design inputs: only the active take of each included position', () => {
  const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url), 'utf8'));
  const s = sess(makePositions().map((p) => (p.id === 'P1' ? { ...p, activeTakeId: 'a' } : p)));
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, s, ms);
  assert.deepEqual(p.measurementIds, ['a', 'c']);
});

test('storage usage text (status bar)', () => {
  assert.equal(storageUsage(null), null);
  const u = storageUsage({ usage: 12.4 * 1048576, quota: 2 * 1073741824 });
  assert.match(u.text, /^Storage 12 MB$/); assert.equal(u.warn, false);
  assert.equal(storageUsage({ usage: 9, quota: 10 }).warn, true);
});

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

test('D-047: unverified helpers; the use-anyway choice becomes params.measurementOverrides', async () => {
  const { isUnverified, verificationReasonText, summarize } = await import('../../../src/ui/services/measure.js');
  assert.equal(isUnverified({ analysis: { verification: 'unverified' } }), true);
  assert.equal(isUnverified({ verification: 'verified' }), false);
  assert.equal(isUnverified({ analysis: {} }), false, 'old records without the field count as verified');
  assert.equal(verificationReasonText(['single-block', 'slip-detection-unreliable:E-26']), 'only one block measured; too noisy to check for a lost sample');
  const sm = summarize({ id: 'x', positionId: 'P1', status: 'ok', channels: [], analysis: { verification: 'unverified', verificationReasons: ['single-block'] }, plan: { channels: [{ out: 0, chainGainDb: -27 }] } });
  assert.equal(sm.verification, 'unverified'); assert.deepEqual(sm.plan.channels, [{ out: 0, chainGainDb: -27 }]);
  const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url), 'utf8'));
  const { withTakeUseAnyway, takeUseAnyway } = await import('../../../src/ui/services/design.js');
  const s = withTakeUseAnyway(sess(makePositions()), 'c', true);
  assert.deepEqual(s.takeOverrides, { c: { useUnverified: true } }, 'session-level user data (architect, option a)');
  assert.equal(takeUseAnyway(s, 'c'), true);
  const m2 = { ...ms, c: { ...ms.c, verification: 'unverified' } };
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, s, m2);
  assert.deepEqual(p.measurementOverrides, { c: { useUnverified: true } });
  const off = withTakeUseAnyway(s, 'c', false);
  assert.equal(off.takeOverrides, undefined, 'the empty map is dropped');
  assert.equal(resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, off, m2).measurementOverrides, undefined);
});

test('step 2: a take measured at another rate, or on a driver that moved, is invalid and no design input', async () => {
  const { takeValidity, takeInvalidText } = await import('../../../src/ui/state/takes.js');
  const s = sess(makePositions()); s.setup.sampleRate = 48000;
  const good = { id: 'g', positionId: 'P1', status: 'ok', sampleRate: 48000, channels: [{ out: 0 }, { out: 1 }, { out: 2 }] };
  assert.equal(takeValidity(s, good).state, 'valid');
  const rate = { ...good, id: 'r', sampleRate: 96000 };
  assert.equal(takeValidity(s, rate).state, 'invalid');
  assert.match(takeInvalidText(takeValidity(s, rate), s), /96000 Hz/);
  const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url), 'utf8'));
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: {} }, presets.dj, s, { g: good, r: { ...rate, positionId: 'P2' } });
  assert.deepEqual(p.measurementIds, ['g']);
});

test('D-047: the Last run card marks an unverified take', async () => {
  const { lastRunSummary } = await import('../../../src/ui/services/measure.js');
  assert.equal(lastRunSummary({ id: 'x', positionId: 'P1', status: 'ok', channels: [], analysis: { verification: 'unverified' } }).unverified, true);
  assert.equal(lastRunSummary({ id: 'x', positionId: 'P1', status: 'ok', channels: [], analysis: {} }).unverified, false);
});

test('store.set: a throwing subscriber neither aborts the change nor starves the others (deleted session stayed listed)', () => {
  const st = createStore({ session: { setup: {} }, n: 0 });
  const seen = [];
  const orig = console.error; console.error = () => {};
  try {
    st.subscribe((s) => s.session.setup);   // a stale selector: throws once session is null
    st.subscribe((s) => seen.push(s.n));
    st.set({ session: null, n: 1 });
  } finally { console.error = orig; }
  assert.equal(st.get().session, null);
  assert.deepEqual(seen, [1]);
});

test('US-011 new-take notes and raw-drop candidates (ux-spec §10.3.2, D-039 §6)', async () => {
  const T = await import('../../../src/ui/state/takes.js');
  const n = T.takeNoteTexts([{ code: 'take-level-diff', severity: 'warning', diffDb: 1.64 }, { code: 'take-other-session' }, { code: 'take-far-apart', hours: 30 }], 'P4');
  assert.deepEqual(n.map((x) => x.text), ['! P4 is 1.6 dB louder than its previous take. Chain gain or mic changed?', 'ⓘ Takes from different sessions.']);
  assert.match(T.takeNoteTexts([{ code: 'take-level-diff', diffDb: -2 }], 'P1')[0].text, /2\.0 dB quieter/);
  assert.deepEqual(T.takeNoteTexts([], 'P1'), []);
  const ms = { a: { id: 'a', positionId: 'P1', hasRecording: true }, b: { id: 'b', positionId: 'P1', hasRecording: true, pinned: true },
    c: { id: 'c', positionId: 'P1', hasRecording: false }, d: { id: 'd', positionId: 'P1', hasRecording: true }, e: { id: 'e', positionId: 'P2', hasRecording: true } };
  assert.deepEqual(T.rawDropCandidates(ms, 'P1', 'd'), ['a'], 'not the active, not pinned, not already dropped, not other positions');
});

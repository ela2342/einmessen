import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../../src/ui/state/store.js';
import { createMonitorService, compareCurve, maskToCompare } from '../../../src/ui/services/monitor.js';

function rig({ designs = true } = {}) {
  const store = createStore({ audio: { status: 'open' }, monitor: { phase: 'idle', compareWith: 'design' },
    design: { selectedId: designs ? 'd1' : null }, session: { designIds: designs ? ['d1'] : [] },
    designs: designs ? { d1: { label: 'A', result: { grid: { f: [100, 1000] }, curves: { predictedAverage: [0, -1], target: [1, 0] } } } } : {} });
  const subs = [];
  const live = { subscribe(o, cb) { const off = () => { off.closed = true; }; off.update = (u) => { off.updates.push(u); }; off.updates = []; subs.push({ o, cb, off }); return off; } };
  let stopFn = null;
  const audio = { onStop: (fn) => { stopFn = fn; return () => {}; } };
  const m = createMonitorService({ store, audio, getLive: () => live });
  return { store, m, subs, stop: (r) => stopFn(r) };
}

test('monitor: subscribes the programme-input TF with the design compare; quality lands in the store; plays nothing', () => {
  const { store, m, subs } = rig();
  assert.equal(m.start().ok, true);
  assert.equal(subs.length, 1);
  assert.equal(subs[0].o.layer, 'tf'); assert.equal(subs[0].o.reference, 'programme-input');
  assert.equal(subs[0].o.compare.kind, 'design'); assert.deepEqual([...subs[0].o.compare.db], [0, -1]);
  subs[0].cb({ state: 'ok', quality: { status: 'good', judgedHz: [200, 12500], worst: { fHz: 4000, deltaDb: 2 }, reasons: [] } });
  assert.equal(store.get().monitor.phase, 'running');
  assert.equal(store.get().monitor.quality.status, 'good');
  assert.equal(store.get().audio.playing, undefined);                   // nothing armed, nothing playing
});

test('monitor: Compare with Target updates the running subscription', () => {
  const { store, m, subs } = rig();
  m.start(); m.setCompare('target');
  assert.equal(store.get().monitor.compareWith, 'target');
  assert.equal(subs[0].off.updates[0].compare.kind, 'target');
});

test('monitor: STOP/Esc end it; a hidden tab or a level change do not (it plays nothing)', () => {
  const { store, m, subs, stop } = rig();
  m.start(); stop('hidden'); stop('level-change');
  assert.equal(store.get().monitor.phase, 'running');
  stop('esc');
  assert.equal(store.get().monitor.phase, 'idle'); assert.equal(subs[0].off.closed, true);
});

test('monitor: refuses without open audio; compareCurve null without a design', () => {
  const { store, m } = rig({ designs: false });
  assert.equal(compareCurve(store.get()), null);
  store.set((s) => ({ ...s, audio: { status: 'closed' } }));
  assert.equal(m.start().ok, false);
});

test('maskToCompare: predictionMask average → the engine compare (band, exclusions, at-position flag)', () => {
  const mask = { atMeasuredPosition: true, grid: { f: Float32Array.from([100, 1000]) }, average: { bandHz: [40, 12500], statusBandHz: [40, 12500], predictedDb: Float32Array.from([0, -2]),
    excluded: [{ loHz: 60, hiHz: 70, reason: 'position-null' }, { loHz: 3000, hiHz: 3400, reason: 'design-dip:drv-1' }] } };
  const c = maskToCompare(mask, 'Design A');
  assert.deepEqual({ kind: c.kind, label: c.label, at: c.atMeasuredPosition, range: c.rangeHz, ex: c.excludeHz, db: [...c.db] },
    { kind: 'design', label: 'Design A', at: true, range: [40, 12500], ex: [[60, 70], [3000, 3400]], db: [0, -2] });
  assert.deepEqual(maskToCompare({ ...mask, atMeasuredPosition: false, average: { ...mask.average, statusBandHz: [200, 12500] } }).rangeHz, [200, 12500]);   // E-96: status 200 Hz–12.5 kHz off-position
  assert.equal(maskToCompare(null), null);
});

test('monitor: the F-111 mask replaces the plain predicted average once loaded (update on the running subscription)', async () => {
  const store = createStore({ audio: { status: 'open' }, monitor: { phase: 'idle', compareWith: 'design' }, design: { selectedId: 'd1' }, session: { designIds: ['d1'] },
    designs: { d1: { label: 'A', result: { grid: { f: [100, 1000] }, curves: { predictedAverage: [0, -1], target: [1, 0] } } } } });
  const subs = [];
  const live = { subscribe(o, cb) { const off = () => {}; off.updates = []; off.update = (u) => off.updates.push(u); subs.push({ o, cb, off }); return off; } };
  const mask = { atMeasuredPosition: false, grid: { f: [100, 1000] }, average: { bandHz: [35, 12500], statusBandHz: [200, 12500], predictedDb: [0, -1.5], excluded: [{ loHz: 3000, hiHz: 3300, reason: 'design-dip:drv-1' }] } };
  const design = { predictionMask: async (id, o) => { assert.equal(id, 'd1'); assert.equal(o.positionId, null); return mask; } };
  const m = createMonitorService({ store, audio: { onStop: () => () => {} }, getLive: () => live, design });
  m.start();
  assert.equal(subs[0].o.compare.excludeHz.length, 0);                  // first frame: the plain predicted average
  await new Promise((r) => setTimeout(r, 0));
  const c = subs[0].off.updates.at(-1).compare;
  assert.deepEqual([c.rangeHz, c.excludeHz], [[200, 12500], [[3000, 3300]]]);
});

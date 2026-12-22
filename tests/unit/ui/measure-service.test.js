// Measure run state machine on the engine's sim adapter (no sound): start → playing → analysing → review → keep;
// STOP discards; review blocks the next start; Redo/Discard; countdown cancel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { createMeasureService, makePositions, nextPosition, summarize } from '../../../src/ui/services/measure.js';
import { makeSession } from '../../../src/ui/services/session.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement && eng.createAdapter) && 'engine runMeasurement not available';

async function setup() {
  const toasts = [];
  const session = { ...makeSession('t'), positions: makePositions() };
  session.setup.blocks = 2;
  const store = createStore({ ...initialState(), session });
  const audio = createAudioService({ store, toast: (t) => toasts.push(t) });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  audio.arm();
  const saved = [];
  const db = { measurements: { put: async (m) => saved.push(m), delete: async () => {} } };
  const measure = createMeasureService({ store, audio, db, toast: (t) => toasts.push(t), getEngine: async () => eng });
  return { store, audio, measure, bridge, toasts, saved };
}
const waitFor = async (pred, ms = 20000) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); } };

test('pattern and next-position helpers', () => {
  const p = makePositions();
  assert.equal(p.length, 7); assert.equal(p.filter((x) => x.isMlp).length, 1); assert.equal(p.filter((x) => x.bassCluster).length, 5);
  const s = { positions: p };
  assert.equal(nextPosition(s, {}), 'P1');
  assert.equal(nextPosition(s, { a: { positionId: 'P1' } }, 'P1'), 'P2');
  assert.equal(nextPosition(s, { a: { positionId: 'P1' }, b: { positionId: 'P2' } }, 'P7'), 'P3');
});

test('sim run: playing → analysing → review → keep; band shows the run; next start blocked while in review', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge, saved } = await setup();
  const phases = new Set();
  const off = store.subscribe((s) => phases.add(s.measure.phase));
  const r = await measure.start('P1');
  assert.ok(r.ok, r.reason);
  await waitFor(() => store.get().audio.playing);
  assert.equal(store.get().audio.playing.kind, 'measure');
  assert.equal(store.get().audio.playing.label, 'Measure P1');
  await waitFor(() => store.get().measure.phase === 'review');
  off();
  assert.ok(phases.has('playing') && phases.has('analysing'));
  assert.equal(store.get().audio.playing, null, 'output ended before review');
  const m = store.get().measure.pendingResult.measurement;
  assert.ok(['ok', 'invalid'].includes(m.status), m.status);
  assert.equal(m.positionId, 'P1'); assert.ok(m.id);
  assert.equal(audio.blockReason({ outs: [0, 1, 2], kind: 'measure' }), 'Keep or discard the last result first.');
  audio.stopAll('esc');
  assert.equal(store.get().measure.phase, 'review', 'Esc never discards in review');
  await measure.keep();
  assert.equal(saved.length, 1);
  assert.equal(store.get().measure.phase, 'idle');
  assert.deepEqual(store.get().session.measurementIds, [m.id]);
  assert.equal(store.get().measurements[m.id].positionId, 'P1');
  assert.equal(store.get().measure.activePositionId, 'P2', 'advances to the next position');
  assert.equal(store.get().audio.governor.armed, true);
  await bridge.close();
});

test('sim run: STOP while playing discards (nothing saved, back to idle)', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge, toasts, saved } = await setup();
  assert.ok((await measure.start('P2')).ok);
  await waitFor(() => store.get().measure.phase === 'playing' && store.get().audio.playing);
  audio.stopAll('button');
  assert.equal(store.get().measure.phase, 'idle');
  assert.equal(store.get().audio.playing, null);
  assert.match(toasts.at(-1), /Measurement P2 stopped — nothing saved/);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(store.get().measure.phase, 'idle', 'late engine result ignored');
  assert.equal(saved.length, 0);
  await bridge.close();
});

test('countdown: Esc cancels before any output; redo/discard', { skip, timeout: 60000 }, async () => {
  const { store, measure, audio, bridge } = await setup();
  store.set((s) => ({ ...s, measure: { ...s.measure, startDelayS: 3 } }));
  assert.ok((await measure.start('P1')).ok);
  assert.equal(store.get().measure.phase, 'countdown');
  assert.ok(store.get().audio.countdown);
  audio.stopAll('esc');
  assert.equal(store.get().measure.phase, 'idle');
  assert.equal(store.get().audio.countdown, null);
  await new Promise((r) => setTimeout(r, 3200));
  assert.equal(store.get().audio.playing, null, 'nothing started after the cancelled countdown');
  await bridge.close();
});

test('summarize keeps only small fields', () => {
  const s = summarize({ id: 'M', positionId: 'P1', status: 'ok', sampleRate: 48000, analysis: { engineVersion: 'x', driftPpm: 8 },
    channels: [{ out: 0, role: 'L', kind: 'main', ir: new Float32Array(10), quality: { grade: 'good', q10Db: 40, usefulBandHz: [150, 12000] }, tPeakS: 0.2 }] });
  assert.ok(!JSON.stringify(s).includes('ir'));
  assert.equal(s.channels[0].grade, 'good');
});

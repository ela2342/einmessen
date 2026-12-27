// US-012 verify run through the UI service on the engine sim (no sound): prediction first, feed map, verify ladder with
// plausibility, the verify measurement, comparison stored compactly with the session — never in the design's takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createVerifyService, VERIFY_TEXT, emptyComparisonText, rekeyComparison } from '../../../src/ui/services/verify.js';
import { LRSUB } from './fixtures.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.verifyReference && eng.runLevelLadder) && 'engine verify not available';

async function predictResult(bump = null) {
  const { decodeGolden } = await import('../../../src/contracts/golden-codec.js');
  const p = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/predict-result-position.json', import.meta.url), 'utf8')));
  const f = Float32Array.from({ length: 481 }, (_, i) => 20 * Math.pow(2, i / 48)).filter((x) => x <= 20000);
  p.grid = { f };
  p.inputs = Object.fromEntries(['in-L', 'in-R'].map((id) => [id, { magDb6: new Float32Array(f.length), magDb3: Float32Array.from(f, (x) => (bump && x >= bump[0] && x <= bump[1] ? bump[2] : 0)) }]));
  p.drivers = null; p.timing = null;
  return p;
}

async function setup(bump) {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const s0 = store.get().session;
  store.set((s) => ({ ...s, designs: { d1: { id: 'd1', label: 'DJ', inputsFingerprint: 'fp1', result: { x: 1 }, params: {} } },
    session: { ...s.session, designIds: ['d1'], setup: { ...s.session.setup, verifyFeed: { 'in-L': 0, 'in-R': 1 } } }, measure: { ...s.measure, mode: 'verify' } }));
  void s0;
  const audio = createAudioService({ store, toast: () => {} });
  audio.init(await createEngineBridge(eng, 'sim', { speed: 400, room: 'ideal' }), 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  const calls = [];
  const design = {
    predict: async (id, pos) => { calls.push(['predict', id, pos, !!store.get().audio.playing]); return predictResult(bump); },
    compareVerify: async (id, m) => { calls.push(['compare', id, m.kind, !!store.get().audio.playing]);
      return { source: 'position', inputs: { [m.channels[0].inputId]: { bandHz: [35, 12500], levelOffsetDb: 0.4, maxAbsDeviationDb: 0.8, toleranceDb: 1.5, pass: true, timing: [] } }, notes: [] }; },
  };
  const verify = createVerifyService({ store, audio, getEngine: async () => eng, design, db: null, toast: () => {} });
  verify.syncFeedMap();          // the feed map is set while silent, BEFORE the checklist (a change disarms)
  assert.ok(audio.arm(), store.get().audio.armError || 'arm');
  return { store, audio, verify, calls };
}
const inputs = [{ id: 'in-L', name: 'L' }, { id: 'in-R', name: 'R' }];

test('verify on the sim: prediction while silent, one run per input, comparison after the sound, stored outside the design takes', { skip, timeout: 180000 }, async () => {
  const { store, verify, calls } = await setup();
  const r = await verify.start({ designId: 'd1', positionId: 'P1', inputs });
  assert.ok(r.ok, JSON.stringify(store.get().verify));
  assert.equal(r.takes.length, 2);
  assert.deepEqual(calls[0], ['predict', 'd1', 'P1', false]);
  assert.ok(calls.filter((c) => c[0] === 'compare').every((c) => c[2] === 'verify' && c[3] === false), 'compare runs only when silent');
  const s = store.get().session;
  assert.equal(Object.keys(s.verifyResults).length, 2);
  assert.equal(s.measurementIds.length, 0, 'verify takes never become design takes');
  assert.equal(Object.values(s.verifyResults)[0].comparison.inputs[Object.values(s.verifyResults)[0].inputs[0]].pass, true);
});

test('verify: an implausible response stops at the first ladder step and requires "filters loaded" again', { skip, timeout: 180000 }, async () => {
  const { store, verify } = await setup([2400, 5200, 10]);
  store.set((s) => ({ ...s, measure: { ...s.measure, verifyDesignId: 'd1', verifyFiltersLoaded: 'd1' } }));
  const r = await verify.start({ designId: 'd1', positionId: 'P1', inputs });
  assert.equal(r.code, 'verify-implausible');
  assert.match(store.get().verify.error.text, /doesn’t match the loaded filters \(DJ\)/);
  assert.equal(store.get().measure.verifyFiltersLoaded, null);
  assert.equal(Object.keys(store.get().session.verifyResults || {}).length, 0);
  assert.ok(VERIFY_TEXT['verify-supervised-only'].includes('only with you present'));
});

test('legacy predictions keyed L+Sub / R+Sub map onto the topology inputs', async () => {
  const { keyByInput } = await import('../../../src/ui/services/verify.js');
  const p = { inputs: { 'L+Sub': { a: 1 }, 'R+Sub': { a: 2 } } };
  assert.deepEqual(Object.keys(keyByInput(p, [{ id: 'in-L', name: 'L' }, { id: 'in-R', name: 'R' }]).inputs), ['in-L', 'in-R']);
  assert.deepEqual(keyByInput({ inputs: { 'in-C': 1 } }, [{ id: 'in-C', name: 'C' }]).inputs, { 'in-C': 1 });
});

test('verify texts: options-invalid has a text; an empty comparison shows the design\'s input-unmatched note', () => {
  assert.match(VERIFY_TEXT['verify-options-invalid'], /plausibility settings are invalid/);
  const m = { channels: [{ inputId: 'in-L' }] };
  const note = { code: 'input-unmatched', text: 'Verify channel input(s) in-L match no input of this design (L, R); not compared.' };
  assert.match(emptyComparisonText({ inputs: {}, notes: [note] }, m), /^Verify channel input\(s\) in-L .*Re-design the variant/);
  assert.match(emptyComparisonText({ inputs: {}, notes: [] }, m), /no input of this take \(in-L\)/);
});

test('rekeyComparison: legacy design keys → session input ids; unmatched results are kept', () => {
  const c = { source: 'design', inputs: { 'L+Sub': { pass: true }, 'R+Sub': { pass: false }, X: { pass: true } } };
  const r = rekeyComparison(c, [{ id: 'in-L', name: 'L' }, { id: 'in-R', name: 'R' }]);
  assert.deepEqual(Object.keys(r.inputs), ['in-L', 'in-R', 'X']);
  assert.equal(r.inputs['in-R'].pass, false);
  assert.deepEqual(rekeyComparison({ inputs: { 'in-L': 1 } }, [{ id: 'in-L', name: 'L' }]).inputs, { 'in-L': 1 });
});

test('BUG-114: a safety stop during the verify measurement names its reason (not just "Stopped"), back to idle', { skip, timeout: 180000 }, async () => {
  const { store, audio, verify } = await setup();
  const p = verify.start({ designId: 'd1', positionId: 'P1', inputs });
  const t0 = Date.now();
  while (!(store.get().audio.playing && /^Verify P1/.test(store.get().audio.playing.label || ''))) { if (Date.now() - t0 > 120000) throw new Error('no verify run'); await new Promise((r) => setTimeout(r, 10)); }
  audio.stopAll('watchdog', { code: 'checks-stalled' });   // the audio service's stop on the engine's checks-stalled trip
  const r = await p;
  assert.equal(r.ok, false);
  const v = store.get().verify;
  assert.equal(v.phase, 'idle');
  assert.equal(v.error.code, 'checks-stalled');
  assert.match(v.error.text, /^Stopped, nothing was saved\. The safety checks during playback stopped keeping up, .* then repeat\.$/);
});

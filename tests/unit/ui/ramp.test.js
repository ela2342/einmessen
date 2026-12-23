// E-70 UI: the ramp shown from the checked program, the at-rig arming (AD §37 ST-1/ST-2), durations incl. the preamble.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rampNow, bandNow } from '../../../src/ui/services/ladder.js';
import { statusLines } from '../../../src/ui/state/selectors.js';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';

const FS = 48000;
const ev = (over = {}) => ({ playing: true, kind: 'plan', outs: [0], levelDbfsRms: { 0: -35 }, startFrame: 0, endFrame: 60 * FS, chunk: 0,
  ramp: { fromDbfs: -50, toDbfs: -35, rateDbPerS: 0.6, rampS: 25, holdS: 0, preambleS: 25.05, rampEndFrame: 25 * FS }, ...over });

test('rampNow: level and time left from the checked ramp and the frame clock; null after the ramp', () => {
  const a = rampNow(ev(), 10 * FS, FS);
  assert.equal(a.ramping, true);
  assert.ok(Math.abs(a.levelDbfs - (-44)) < 1e-9, String(a.levelDbfs));
  assert.equal(a.leftS, 15);
  assert.equal(rampNow(ev(), 25 * FS, FS), null);
  assert.equal(rampNow({ ...ev(), ramp: undefined }, 10 * FS, FS), null);
  assert.equal(rampNow(ev(), null, FS), null, 'no clock, no claim');
});

test('bandNow during the ramp shows the level playing NOW, not the target; the status tile says "ramping up"', () => {
  const b = bandNow({ kind: 'measure', label: 'Measure P1', outs: [0], durationS: 60 }, ev(), [{ out: 0, name: 'Main L', role: 'L' }], 5 * FS, FS);
  assert.ok(b.ramp); assert.ok(Math.abs(b.levelDbfs - (-47)) < 1e-9);
  const after = bandNow({ kind: 'measure', label: 'Measure P1', outs: [0], durationS: 60 }, ev(), [{ out: 0, name: 'Main L', role: 'L' }], 30 * FS, FS);
  assert.equal(after.ramp, null); assert.equal(after.levelDbfs, -35);
  const line = statusLines({ band: b, playingKind: 'measure' }).find((l) => l.key === 'output');
  assert.match(line.text, /ramping up −47\.0 dBFS → −35/);
});

test('ST-2: the at-rig choice only reaches governor.arm for that arming; the default is strictRamp; nothing is stored', () => {
  const calls = [];
  const a = { kind: 'sim', governor: { policy: { kind: 'strict', capDbfsRms: -35, channels: [] }, armed: false, arm(k, o) { calls.push(o); this.armed = true; }, disarm() { this.armed = false; }, check: () => null },
    listDevices: async () => ({ inputs: [], outputs: [] }), on: () => () => {}, stopAll() {}, meter: () => () => {} };
  const store = createStore({ ...initialState(), session: { id: 's', setup: { channels: [{ out: 0, role: 'L', kind: 'main', name: 'L' }], timingRefOut: 0 }, positions: [], measurementIds: [] } });
  store.set((s) => ({ ...s, audio: { ...s.audio, selected: { outputId: 'o', inputId: 'i' } } }));
  const audio = createAudioService({ store, toast: () => {}, adapter: a, adapterSource: 'engine' });
  audio.init(a, 'engine');
  audio.arm();
  assert.equal(calls[0].strictRamp, undefined, 'default: strictRamp (engine default true)');
  audio.arm({ atRig: true });   // qe-allow-atrig: proves the ST-2 plumbing against a FAKE governor (no real adapter, never persisted)
  assert.equal(calls[1].strictRamp, false);
  const json = JSON.stringify(store.get());
  assert.doesNotMatch(json, /atRig|strictRamp/, 'never persisted in the store/session');
});

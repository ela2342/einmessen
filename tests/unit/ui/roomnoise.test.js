// Setup §5: room noise is recorded through the engine (capture only, no output) into session.roomNoise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createRoomNoiseService } from '../../../src/ui/services/roomnoise.js';
import { LRSUB } from './fixtures.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.recordRoomNoise && eng.createAdapter) && 'engine recordRoomNoise not available';

test('room noise: refused before audio is open; recorded in sim without any output; stored in the session', { skip, timeout: 60000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const audio = createAudioService({ store, toast: () => {} });
  const rn = createRoomNoiseService({ store, audio, getEngine: async () => eng });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 400 });
  audio.init(bridge, 'engine');
  assert.equal(rn.blockReason(), 'Open audio first.');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  const played = [];
  const off = store.subscribe((s) => { if (s.audio.playing) played.push(s.audio.playing.kind); });
  const r = await rn.record(2);
  off();
  assert.ok(r.ok, r.reason);
  assert.equal(played.length, 0, 'capture only: nothing played');
  const s = store.get().session.roomNoise;
  assert.ok(Number.isFinite(s.dbfsRms) && s.dbfsRms < -40, `room noise ${s.dbfsRms}`);
  assert.ok(s.spectrum instanceof Float32Array && s.spectrum.length === s.fHz.length && s.fHz.length >= 30);
  assert.equal(store.get().roomNoiseRec.phase, 'done');
  await bridge.close();
});

test('BUG-044: with a live pipeline, ONE live.captureAmbient feeds both (the Diff ambient stays in the worker); only the 1/3-oct summary is stored', { skip, timeout: 60000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const audio = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 400 });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  const live = eng.createLive({ mode: 'inline' });
  live.attach(audio.adapter.raw);
  let calls = 0;
  const engineLive = { captureAmbient: (s) => { calls++; return live.captureAmbient(s); } };
  const rn = createRoomNoiseService({ store, audio, getEngine: async () => eng, getLive: () => ({ engineLive }) });
  const r = await rn.record(1);
  assert.ok(r.ok, r.reason);
  assert.equal(calls, 1, 'one capture');
  const s = store.get().session.roomNoise;
  assert.equal(s.bands, 3); assert.ok(s.spectrum instanceof Float32Array && s.spectrum.length === s.fHz.length);
  assert.ok(Number.isFinite(s.dbfsRms)); assert.equal(s.live, true);
  assert.equal(s.diffAmbient, undefined, 'the per-bin ambient is never persisted');
  // the live worker now holds it: a programme-diff subscription reports it (status ok), not 'missing'
  let st = null;
  const off = live.subscribe({ layer: 'rta', bands: 3, weighting: 'Z', averaging: 'S' }, (e) => { if (e.ambient) st = e.ambient.status; });
  await new Promise((res) => setTimeout(res, 1500));
  off();
  assert.equal(st, 'ok');
  live.close && live.close();
  await bridge.close();
});

test('Esc/STOP cancels the live room-noise capture at once: neutral "cancelled", the previous room noise is kept', { skip, timeout: 60000 }, async () => {
  const prev = { dbfsRms: -70, spectrum: new Float32Array([1]), fHz: new Float32Array([100]), bands: 3, at: '2026-12-23T08:00:00Z' };
  const store = createStore({ ...initialState(), session: { ...makeSession('t', undefined, { channels: LRSUB }), roomNoise: prev } });
  const audio = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 400 });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  const live = eng.createLive({ mode: 'inline' });
  live.attach(audio.adapter.raw);
  const rn = createRoomNoiseService({ store, audio, getEngine: async () => eng, getLive: () => ({ engineLive: live }) });
  const t0 = Date.now();
  const p = rn.record(10);
  await new Promise((res) => setTimeout(res, 200));
  assert.equal(store.get().roomNoiseRec.phase, 'recording');
  audio.stopAll('esc');
  const r = await p;
  assert.ok(Date.now() - t0 < 2000, 'resolves at once, not after 10 s');
  assert.equal(r.cancelled, true);
  assert.equal(store.get().roomNoiseRec.phase, 'cancelled', 'neutral, not failed');
  assert.equal(store.get().roomNoiseRec.error, null);
  assert.equal(store.get().session.roomNoise, prev, 'previous room noise untouched');
  live.close && live.close();
  await bridge.close();
});

// Setup §5: room noise is recorded through the engine (capture only, no output) into session.roomNoise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createRoomNoiseService } from '../../../src/ui/services/roomnoise.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.recordRoomNoise && eng.createAdapter) && 'engine recordRoomNoise not available';

test('room noise: refused before audio is open; recorded in sim without any output; stored in the session', { skip, timeout: 60000 }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t') });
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

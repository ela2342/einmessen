// The UI audio service on top of the ENGINE's sim adapter + governor (no sound: sim). Skips if the engine API is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge, policyReason } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.createAdapter && eng.pinkProgram) && 'engine index.js not available';

test('policy reasons mirror the strict policy', { skip }, () => {
  const P = eng.STRICT_POLICY;
  assert.equal(policyReason(P, { outs: [0], levelsDbfs: { 0: -45 } }), null);
  assert.match(policyReason(P, { outs: [3], levelsDbfs: { 3: -45 } }), /channel 4 is not allowed/);
  assert.match(policyReason(P, { outs: [0], levelsDbfs: { 0: -30 } }), /above the cap -35/);
  assert.match(policyReason(P, { outs: [0], levelsDbfs: {}, outputLabel: 'USBStreamer', outputLabelAllowed: eng.outputLabelAllowed }), /not allowed/);
});

test('sim: open → arm → level check through the engine governor → STOP', { skip }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t') });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  assert.equal(store.get().audio.governor.capDbfs, -35);
  assert.equal(store.get().audio.governor.policy, 'strict');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  assert.equal(store.get().audio.status, 'open', store.get().audio.error);
  assert.equal(svc.start('levelCheck', 0).ok, false, 'disarmed');
  svc.arm();
  const r = svc.start('levelCheck', 0);
  assert.ok(r.ok, r.reason);
  assert.equal(store.get().audio.outputState, 'playing');
  assert.equal(svc.stopAll('esc'), true);
  assert.equal(store.get().audio.playing, null);
  await bridge.close();
});

test('sim: a level change during a level check stops it (level is in the buffer)', { skip }, async () => {
  const msgs = [];
  const store = createStore({ ...initialState(), session: makeSession('t') });
  const svc = createAudioService({ store, toast: (m) => msgs.push(m) });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  svc.arm();
  assert.ok(svc.start('levelCheck', 1).ok);
  svc.setLevel(-48);
  assert.equal(store.get().audio.playing, null);
  assert.deepEqual(store.get().audio.levelCheckNote, { out: 1, levelDbfs: -48 }, 'inline note, no toast');
  assert.equal(msgs.length, 0);
  const again = svc.start('levelCheck', 1);
  assert.ok(again.ok, `one deliberate click restarts: ${again.reason}`);
  assert.equal(store.get().audio.levelCheckNote, null);
  svc.stopAll();
  await bridge.close();
});

test('sim: output ending or STOP never disarms; the governor stays armed for the next deliberate start', { skip }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t') });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  svc.arm();
  const r = svc.start('identify', 0);   // out 0: identify on out 2 is refused by the engine (1 s RMS window, reported)
  assert.ok(r.ok, r.reason);
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(store.get().audio.playing, null, 'ended by itself');
  assert.equal(store.get().audio.governor.armed, true);
  assert.equal(store.get().audio.outputState, 'armed');
  bridge.governor.disarm('test-trip');
  assert.equal(store.get().audio.governor.armed, false, 'UI follows an engine disarm');
  await bridge.close();
});

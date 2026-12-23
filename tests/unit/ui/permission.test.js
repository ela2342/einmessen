// BUG-051/052 and the Close-audio control: permission state, re-list after the grant and on devicechange, closeAudio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';

function fakeAdapter({ perm = 'prompt', grant = 'granted' } = {}) {
  const listeners = {};
  let named = false;
  const raw = {
    permissionState: async () => perm,
    requestPermission: async () => { if (grant === 'granted') named = true; return grant; },
  };
  return {
    kind: 'webaudio', raw, closed: 0,
    governor: { policy: { kind: 'strict', capDbfsRms: -35, channels: [] }, armed: true, disarm() { this.armed = false; }, arm() {}, check: () => null },
    listDevices: async () => ({ inputs: [{ id: 'i1', label: named ? 'UMIK-1' : '' }], outputs: [{ id: 'o1', label: named ? 'USBStreamer' : '' }] }),
    open: async () => ({ sampleRate: 48000, maxOutChannels: 8 }), close: async function () { this.closed++; }, stopAll() {}, meter: () => () => {},
    on(ev, cb) { (listeners[ev] ||= new Set()).add(cb); return () => listeners[ev].delete(cb); },
    emit(ev, x) { for (const cb of listeners[ev] || []) cb(x); },
  };
}

test('permission: prompt → Allow → granted and the device list gets its names without a reload', async () => {
  const store = createStore(initialState());
  const a = fakeAdapter();
  const audio = createAudioService({ store, toast: () => {}, adapter: a, adapterSource: 'engine' });
  audio.init(a, 'engine');
  assert.equal(await audio.refreshPermission(), 'prompt');
  await audio.listDevices();
  assert.equal(store.get().audio.devices.outputs[0].label, '');
  const r = await audio.requestPermission();
  assert.equal(r.ok, true);
  assert.equal(store.get().audio.permission, 'granted');
  assert.equal(store.get().audio.devices.outputs[0].label, 'USBStreamer');
});

test('permission: a refusal is a clear denied state; devicechange re-lists once a list exists', async () => {
  const store = createStore(initialState());
  const a = fakeAdapter({ grant: 'denied' });
  const audio = createAudioService({ store, toast: () => {}, adapter: a, adapterSource: 'engine' });
  audio.init(a, 'engine');
  await audio.refreshPermission();
  assert.equal((await audio.requestPermission()).state, 'denied');
  assert.equal(store.get().audio.permission, 'denied');
  await audio.listDevices();
  assert.equal(store.get().audio.permission, 'denied', 'unnamed devices keep the denied state');
  let calls = 0; const orig = a.listDevices; a.listDevices = async () => { calls++; return orig(); };
  a.emit('devicechange');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls, 1);
});

test('Close audio: stops, disarms and closes; status closed', async () => {
  const store = createStore(initialState());
  const a = fakeAdapter({ perm: 'granted' });
  const audio = createAudioService({ store, toast: () => {}, adapter: a, adapterSource: 'engine' });
  audio.init(a, 'engine');
  await audio.listDevices();
  await audio.open({ outputId: 'o1', inputId: 'i1' });
  assert.equal(store.get().audio.status, 'open');
  await audio.closeAudio();
  assert.equal(store.get().audio.status, 'closed');
  assert.equal(a.closed, 1);
  assert.equal(a.governor.armed, false);
});

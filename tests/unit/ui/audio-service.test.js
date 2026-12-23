// UI output control against the mock adapter (no sound): stop, start rules, level rules, backstop, reload clamp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createMockAdapter } from '../../../src/ui/services/mock-adapter.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { LRSUB } from './fixtures.js';

async function setup({ arm = true, now } = {}) {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {}, now });
  svc.init(createMockAdapter(), 'mock');
  await svc.listDevices();
  await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' });
  if (arm) svc.arm();
  return { store, svc, a: () => store.get().audio };
}

test('start is refused until audio is open and the safety check is confirmed', async () => {
  const { svc, store } = await setup({ arm: false });
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), 'Complete the safety check first.');
  assert.equal(svc.start('levelCheck', 0).ok, false);
  assert.equal(store.get().audio.playing, null);
  svc.arm();
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), null);
});

test('level check plays one channel at the effective level; only one output at a time; STOP is synchronous', async () => {
  const { svc, a } = await setup();
  assert.ok(svc.start('levelCheck', 0).ok);
  assert.equal(a().outputState, 'playing');
  assert.deepEqual([a().playing.kind, a().playing.outs, a().playing.levelDbfs, a().playing.durationS], ['levelCheck', [0], -45, 30]);
  assert.equal(svc.blockReason({ outs: [1], kind: 'identify' }), 'Stop the current output first.');
  assert.equal(svc.start('identify', 1).ok, false);
  assert.equal(svc.stopAll('esc'), true);
  assert.equal(a().playing, null, 'state cleared synchronously');
  assert.equal(a().outputState, 'stopped');
  assert.equal(svc.stopAll('esc'), false, 'idempotent');
});

test('strict policy: channel 4 is refused by the governor reason, not started', async () => {
  const { svc, store, a } = await setup();
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, channels: [...s.session.setup.channels, { out: 3, role: 'C', kind: 'main', name: 'C', group: 'tops', chainGainDb: null, trimDb: 0 }] } } }));
  assert.match(svc.blockReason({ outs: [3], kind: 'identify' }), /^Not allowed by the safety policy: .*channels 1–3/);
  assert.equal(svc.start('identify', 3).ok, false);
  assert.equal(a().playing, null);
});

test('level never above the cap; raise rate-limited while a level check plays; locked during identify', async () => {
  let t = 0;
  const { svc, store, a } = await setup({ now: () => t });
  const lvl = () => store.get().session.setup.levelDbfsRms;
  svc.setLevel(-10); assert.equal(lvl(), -35);
  svc.setLevel(-45);
  svc.start('levelCheck', 0);
  t = 1000; svc.setLevel(-30); assert.equal(lvl(), -42, '+3 dB max per action');
  t = 1200; svc.setLevel(-41); assert.equal(lvl(), -42, 'second raise within 500 ms ignored');
  assert.equal(store.get().ui.levelFlash.reason, 'rate');
  t = 1600; svc.setLevel(-41); assert.equal(lvl(), -41);
  assert.equal(a().playing.levelDbfs, -41, 'running level check follows');
  svc.setLevel(-70); assert.equal(lvl(), -70, 'lowering unlimited');
  svc.stopAll();
  svc.start('identify', 0); svc.setLevel(-50); assert.equal(lvl(), -70, 'locked during identify');
  svc.stopAll();
});

test('output ends by itself after its fixed duration (identify 1 s)', async () => {
  const { svc, a } = await setup();
  svc.start('identify', 2);
  assert.equal(a().playing.durationS, 1);
  await new Promise((r) => setTimeout(r, 1150));
  assert.equal(a().playing, null);
  assert.equal(a().outputState, 'armed');
});

test('session open: level = min(stored, −45) with a restore hint; never re-armed', async () => {
  const { svc, store, a } = await setup();
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, levelDbfsRms: -38 } } }));
  svc.onSessionOpened();
  assert.equal(store.get().session.setup.levelDbfsRms, -45);
  assert.deepEqual(store.get().ui.levelRestore, { from: -38 });
  assert.equal(a().governor.armed, false);
  svc.restoreLevel();
  assert.equal(store.get().session.setup.levelDbfsRms, -38);
  assert.equal(a().playing, null, 'restore never plays');
});

test('device change disarms and stops', async () => {
  const { svc, a } = await setup();
  svc.start('levelCheck', 0);
  await svc.open({ outputId: 'mock-usb', inputId: 'mock-umik' });
  assert.equal(a().playing, null);
  assert.equal(a().governor.armed, false);
  assert.match(svc.blockReason({ outs: [0], kind: 'levelCheck' }), /safety check/);
});

test('RT-4: with a topology the trim is written to topology.drivers[].trimDb, so a later routing edit keeps it', async () => {
  const T = await import('../../../src/ui/state/topology.js');
  const R = await import('../../../src/ui/services/routing.js');
  const { svc, store } = await setup();
  const t = T.topologyFromChannels(store.get().session.setup.channels, 0);
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, ...R.setupPatchFor(t, s.session.setup) } } }));
  svc.setTrim(1, -10);
  const u = store.get().session.setup;
  assert.equal(u.topology.drivers.find((d) => d.out === 1).trimDb, -10);
  assert.equal(u.channels.find((c) => c.out === 1).trimDb, -10);
  // the next topology write (e.g. a rename) keeps the trim
  const next = T.renameSpeaker(u.topology, u.topology.speakers[0].id, 'Left');
  const after = R.setupPatchFor(next, u);
  assert.equal(after.channels.find((c) => c.out === 1).trimDb, -10);
});

test('UX B1: Measure names the drivers on outputs the profile blocks', async () => {
  const T = await import('../../../src/ui/state/topology.js');
  const R = await import('../../../src/ui/services/routing.js');
  const { svc, store } = await setup();
  const t = T.fromTemplate('2way-sub', { allowed: [0, 1, 2], maxOut: 16 });
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, ...R.setupPatchFor(t, s.session.setup) } },
    audio: { ...s.audio, governor: { ...s.audio.governor, allowed: null, channels: [0, 1, 2] } } }));
  const why = svc.blockReason({ outs: t.drivers.map((d) => d.out), kind: 'measure' });
  assert.equal(why, 'Main R High and Sub are on outputs the safety profile blocks.');
});

test('no silent mock: a failing engine import is an error state with the reason; the mock only with ?audio=mock', async () => {
  const { resolveAdapter } = await import('../../../src/ui/services/audio.js');
  const bad = await resolveAdapter('sim', {}, async () => { throw new Error("The requested module './plan.js' does not provide an export named 'x'"); });
  assert.equal(bad.source, 'engine-error');
  assert.match(bad.error, /does not provide an export/);
  assert.equal(bad.adapter.kind, 'off');
  const live = await resolveAdapter('webaudio', {}, async () => ({}));
  assert.equal(live.source, 'engine-error');
  assert.equal((await resolveAdapter('mock')).source, 'mock');
  assert.equal((await resolveAdapter(null)).source, 'off');
});

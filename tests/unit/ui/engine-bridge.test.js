// The UI audio service on top of the ENGINE's sim adapter + governor (no sound: sim). Skips if the engine API is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge, policyReason } from '../../../src/ui/services/engine-bridge.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createMeasureService } from '../../../src/ui/services/measure.js';
import { createLadderService } from '../../../src/ui/services/ladder.js';
import { LRSUB } from './fixtures.js';

/** E-14b: a real level ladder in the sim, wired like app.js (the level check needs its handle). */
async function withLadder(store, svc) {
  let lad = null;
  const measure = createMeasureService({ store, audio: svc, db: { measurements: { put: async () => {} } }, toast: () => {}, getEngine: async () => eng, getLadder: () => lad && lad.current() });
  lad = createLadderService({ store, audio: svc, getEngine: async () => eng, planFor: (e) => measure.planFor(e) });
  svc.setLadderSource(() => (lad.current() && !lad.current().invalidatedBy ? lad.current().handle : null));
  const r = await lad.run();
  assert.ok(r.ok, r.reason);
  return lad;
}

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.createAdapter && eng.pinkProgram) && 'engine index.js not available';

test('policy reasons mirror the strict policy; no device-name rule (D-068, BUG-112)', { skip }, () => {
  const P = eng.STRICT_POLICY;
  assert.equal(policyReason(P, { outs: [0], levelsDbfs: { 0: -45 } }), null);
  assert.equal(policyReason(P, { outs: [3], levelsDbfs: { 3: -45 } }), null, 'every output inside the policy channels');
  const n = P.channels.length;
  assert.match(policyReason(P, { outs: [n], levelsDbfs: { [n]: -45 } }), new RegExp(`channel ${n + 1} is not allowed .*\\(channels 1–${n} only\\)`));
  assert.match(policyReason(P, { outs: [0], levelsDbfs: { 0: P.capDbfsRms + 5 } }), new RegExp(`above the cap ${P.capDbfsRms}`));
  assert.equal(policyReason(P, { outs: [0], levelsDbfs: {}, outputLabel: 'Any interface' }), null, 'a device name never refuses');
  assert.equal(eng.outputLabelAllowed, undefined);
});

test('sim: open → arm → level check through the engine governor → STOP', { skip }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  assert.equal(store.get().audio.governor.capDbfs, eng.STRICT_POLICY.capDbfsRms);
  assert.equal(store.get().audio.governor.policy, 'strict');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  assert.equal(store.get().audio.status, 'open', store.get().audio.error);
  assert.equal(svc.start('levelCheck', 0).ok, false, 'disarmed');
  svc.arm();
  svc.setLadderSource(() => null);
  assert.match(svc.blockReason({ outs: [0], kind: 'levelCheck' }), /level ladder first/, 'E-14b: no level check before the ladder');
  await withLadder(store, svc);
  const r = svc.start('levelCheck', 0);
  assert.ok(r.ok, r.reason);
  assert.equal(store.get().audio.outputState, 'playing');
  assert.equal(svc.stopAll('esc'), true);
  assert.equal(store.get().audio.playing, null);
  await bridge.close();
});

test('sim: a level change during a level check stops it (level is in the buffer)', { skip }, async () => {
  const msgs = [];
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: (m) => msgs.push(m) });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  svc.arm();
  await withLadder(store, svc);
  assert.ok(svc.start('levelCheck', 1).ok);
  const l0 = store.get().session.setup.levelDbfsRms, t1 = store.get().session.setup.channels.find((c) => c.out === 1).trimDb || 0;
  svc.setLevel(l0 - 3);   // a change DOWN (a raise may stop at the ladder-confirmed level, AE Q1)
  assert.equal(store.get().audio.playing, null);
  assert.deepEqual(store.get().audio.levelCheckNote, { out: 1, levelDbfs: Math.round((l0 - 3 + t1) * 10) / 10 }, 'inline note, no toast');
  assert.equal(msgs.length, 0);
  const again = svc.start('levelCheck', 1);
  assert.ok(again.ok, `one deliberate click restarts: ${again.reason}`);
  assert.equal(store.get().audio.levelCheckNote, null);
  svc.stopAll();
  await bridge.close();
});

test('sim: output ending or STOP never disarms; the governor stays armed for the next deliberate start', { skip }, async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  svc.arm();
  svc.setLadderSource(() => null);
  const r = svc.start('identify', 0);   // out 0: identify on out 2 is refused by the engine (1 s RMS window, reported)
  assert.ok(r.ok, r.reason);
  assert.equal(store.get().audio.playing.levelDbfs, -50, 'AE v1.18: identify before the ladder plays at ≤ −50 dBFS');
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(store.get().audio.playing, null, 'ended by itself');
  assert.equal(store.get().audio.governor.armed, true);
  assert.equal(store.get().audio.outputState, 'armed');
  bridge.governor.disarm('test-trip');
  assert.equal(store.get().audio.governor.armed, false, 'UI follows an engine disarm');
  await bridge.close();
});

test('§13.2 programme input: opens on the mic device on other channels, refuses the mic channel, loss stops nothing', { skip }, async () => {
  if (!eng.createLive) return;
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id, inputChannel: 0 });
  const bad = await svc.openProgramme({ inputId: d.inputs[0].id, channels: [0] });
  assert.equal(bad.ok, false); assert.equal(bad.code, 'programme-overlaps-mic');
  assert.equal(store.get().audio.programme.code, 'programme-overlaps-mic');
  const ok = await svc.openProgramme({ inputId: d.inputs[0].id, channels: [1] });
  assert.ok(ok.ok, ok.reason);
  assert.deepEqual(store.get().session.setup.programmeInput, { deviceLabel: ok.info.label, channels: [1] }, 'persisted for the next open');
  svc.arm();
  bridge.raw.simulateProgrammeLoss && bridge.raw.simulateProgrammeLoss();
  if (bridge.raw.simulateProgrammeLoss) {
    assert.equal(store.get().audio.programme.lost, true);
    assert.equal(store.get().audio.governor.armed, true, 'nothing stopped or disarmed');
    assert.equal(store.get().ui.banner, null, 'no stop banner');
  }
  svc.closeProgramme();
  assert.equal(store.get().audio.programme, null);
  await bridge.close();
});

test('D-039 Diff: the live pipeline delivers mic − programme events while a programme input is open (analysis only)', { skip, timeout: 120000 }, async () => {
  if (!eng.createLive) return;
  const { subscribeLive } = await import('../../../src/ui/services/live.js');
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50, liveStream: 'audio' });
  svc.init(bridge, 'engine');
  const d = await svc.listDevices();
  await svc.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id, inputChannel: 0 });
  let last = null;
  const live = subscribeLive(svc.adapter, (e) => { if (e.programme && e.programme.diff) last = e.programme.diff; });
  const ok = await svc.openProgramme({ inputId: d.inputs[0].id, channels: [1] });
  assert.ok(ok.ok, ok.reason);
  const t0 = Date.now();
  while (!last && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
  assert.ok(last, 'a programme-diff event arrives');
  assert.equal(last.layer, 'programme-diff');
  assert.ok(last.fHz && last.diffDb && last.fHz.length === last.diffDb.length);
  assert.ok(['waiting', 'collecting', 'running'].includes(last.status));
  assert.equal(store.get().audio.playing, null, 'nothing plays');
  live.unsubscribe(); svc.closeProgramme(); await bridge.close();
});

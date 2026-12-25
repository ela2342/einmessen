// BUG-114 (QE gate, 2026-12-25): a safety stop from the engine during a measurement (the checks-stalled watchdog trip,
// which makes the audio service call stopAll('watchdog')) must end the run in a visible state: back to idle with a
// failure for the position, never stuck in 'playing'. Sim only (no sound); the stall is made like the engine's own test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createEngineBridge } from '../../../src/ui/services/engine-bridge.js';
import { createMeasureService, makePositions } from '../../../src/ui/services/measure.js';
import { createLadderService } from '../../../src/ui/services/ladder.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { LRSUB } from './fixtures.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement && eng.createAdapter) && 'engine runMeasurement not available';
const waitFor = async (pred, ms) => { const t0 = Date.now(); while (!pred()) { if (Date.now() - t0 > ms) return false; await new Promise((r) => setTimeout(r, 20)); } return true; };

async function setup() {
  const toasts = [];
  const session = { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() };
  session.setup.blocks = 2;
  const store = createStore({ ...initialState(), session });
  const audio = createAudioService({ store, toast: (t) => toasts.push(t) });
  const bridge = await createEngineBridge(eng, 'sim', { speed: 50 });
  audio.init(bridge, 'engine');
  const d = await audio.listDevices();
  await audio.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  audio.arm();
  const db = { measurements: { put: async () => {}, get: async () => null, delete: async () => {} } };
  let ladder = null;
  const measure = createMeasureService({ store, audio, db, toast: (t) => toasts.push(t), getEngine: async () => eng, getLadder: () => ladder && ladder.current() });
  ladder = createLadderService({ store, audio, getEngine: async () => eng, planFor: (e) => measure.planFor(e) });
  const r = await ladder.run(); assert.ok(r.ok, r.reason);
  return { store, audio, measure, bridge, toasts };
}

/** The engine test's stall: the device clock runs on, the position watch's capture stream goes silent after ≈ 5 s. */
function stallChecks(raw, relays) {
  raw.pace = () => () => {};
  const capture = raw.capture.bind(raw);
  let calls = 0;
  raw.capture = (startFrame, nFrames, port) => {
    if (++calls !== 2) return capture(startFrame, nFrames, port);
    const mc = new MessageChannel(); relays.push(mc.port1, mc.port2); let k = 0;
    mc.port1.onmessage = ({ data }) => { if (k++ < 60) port.postMessage(data); };
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
}

test('BUG-114: a checks-stalled safety stop during a measurement ends in idle with a visible failure, never stuck in playing', { skip, timeout: 90000 }, async () => {
  const { store, audio, measure, bridge } = await setup();
  const relays = [];
  const orig = console.error; console.error = () => {};
  try {
    stallChecks(audio.adapter.raw, relays);
    assert.ok((await measure.start('P1')).ok);
    assert.ok(await waitFor(() => store.get().measure.phase === 'playing', 20000), 'the run started');
    const stopped = await waitFor(() => store.get().audio.stopReason === 'watchdog', 30000);
    assert.ok(stopped, `the stall stop fired (phase ${store.get().measure.phase})`);
    const t0 = Date.now();
    const ended = await waitFor(() => store.get().measure.phase === 'idle' && store.get().measure.errors?.P1, 1000);
    assert.ok(ended, `within 1 s of the stop: phase ${store.get().measure.phase}, error ${JSON.stringify(store.get().measure.errors?.P1)}`);
    void t0;
    assert.equal(store.get().measure.errors.P1.code, 'checks-stalled', 'the safety stop names its own reason at once');
    await new Promise((r) => setTimeout(r, 4000));   // the engine's (aborted) result arrives meanwhile
    assert.equal(store.get().measure.errors.P1.code, 'checks-stalled', `still the stall after the engine result: ${JSON.stringify(store.get().measure.errors.P1)} banner ${JSON.stringify(store.get().ui.banner)}`);
    assert.equal(store.get().measure.phase, 'idle');
  } finally { console.error = orig; for (const p of relays) { try { p.close(); } catch { /* closed */ } } await bridge.close(); }
});

test('BUG-114: a user STOP still discards quietly (no failure from the late engine result)', { skip, timeout: 90000 }, async () => {
  const { store, audio, measure, bridge, toasts } = await setup();
  try {
    assert.ok((await measure.start('P2')).ok);
    assert.ok(await waitFor(() => store.get().measure.phase === 'playing' && store.get().audio.playing, 20000));
    audio.stopAll('button');
    assert.equal(store.get().measure.phase, 'idle');
    await new Promise((r) => setTimeout(r, 2000));   // the engine's aborted result arrives meanwhile
    assert.equal(store.get().measure.errors?.P2 ?? null, null, 'no failure for a user STOP');
    assert.match(toasts.at(-1), /Measurement P2 stopped — nothing saved/);
  } finally { await bridge.close(); }
});

test('BUG-114: the same for a watchdog stop the audio service makes directly (any reason code), view idle with it', { skip, timeout: 90000 }, async () => {
  const { store, audio, measure, bridge } = await setup();
  try {
    assert.ok((await measure.start('P3')).ok);
    assert.ok(await waitFor(() => store.get().measure.phase === 'playing' && store.get().audio.playing, 20000));
    audio.stopAll('watchdog', { code: 'watchdog-tripped' });
    assert.equal(store.get().measure.phase, 'idle');
    assert.equal(store.get().measure.errors.P3.code, 'watchdog-tripped');
    await new Promise((r) => setTimeout(r, 2000));
    assert.equal(store.get().measure.errors.P3.code, 'watchdog-tripped', 'not replaced by the generic aborted');
  } finally { await bridge.close(); }
});

// ?audio=loopback page (own test process, QE BUG-102 mode): the REAL WebAudio adapter with only its device ends replaced.
// The graph is recorded by a fake WebAudio (no audio): sinkId { type: 'none' }, nothing ever connected to destination,
// gate → room → mic splitter → capture worklet, no getUserMedia / enumerateDevices, loopback policy and identities only.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeWebAudio } from './_fake-webaudio.js';

const log = installFakeWebAudio({ search: '?audio=loopback&room=living-room-noisy', port: '8771' });
const { audioMode } = await import('../../../src/engine/io/audio-mode.js');
const { createAdapter, loadSafetyPolicy, STRICT_POLICY } = await import('../../../src/engine/index.js');
const { SafetyGovernor } = await import('../../../src/engine/io/adapter.js');
const { LOOPBACK_POLICY, LOOPBACK_OUTPUT, LOOPBACK_INPUT } = await import('../../../src/engine/io/safety-policy.js');

// a failing assertion must not leave an adapter open (its heartbeat interval would keep the test process alive)
const made = [];
after(async () => { for (const x of made) { try { await x.close(); } catch { /* closed */ } } });
const open = (a) => { made.push(a); return a.open({ outputId: LOOPBACK_OUTPUT.id, inputId: LOOPBACK_INPUT.id }); };

test('loopback page: the mode, the policy the UI loads, the device list, permission without a mic', async () => {
  assert.equal(audioMode(), 'loopback');
  const { policy } = await loadSafetyPolicy();
  assert.equal(policy, LOOPBACK_POLICY);
  assert.throws(() => createAdapter('sim'), (e) => e.code === 'audio-mode');
  const a = createAdapter('webaudio', { governor: new SafetyGovernor({ policy }) });
  assert.deepEqual(await a.listDevices(), { inputs: [{ ...LOOPBACK_INPUT }], outputs: [{ ...LOOPBACK_OUTPUT }] });
  assert.equal(await a.permissionState(), 'granted');
  assert.equal(log.enumerate, 0); assert.equal(log.gum, 0);
});

test('loopback refuses the strict policy and any other identity, before any AudioContext', async () => {
  const n0 = log.contexts.length;
  const strict = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: STRICT_POLICY }) });
  await assert.rejects(open(strict), (e) => e.code === 'policy-not-loopback');
  const a = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: LOOPBACK_POLICY }) });
  await assert.rejects(a.open({ outputId: 'some-device', inputId: LOOPBACK_INPUT.id }), (e) => e.code === 'sink-not-verified');
  await assert.rejects(a.open({ outputId: LOOPBACK_OUTPUT.id, inputId: 'some-mic' }), (e) => e.code === 'input-not-verified' || e.code === 'sink-not-verified');
  assert.equal(log.contexts.length, n0, 'no AudioContext for a refused open');
});

test('open: sinkId none, gate → room (never destination), room → mic splitter → capture, no getUserMedia', async () => {
  const a = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: LOOPBACK_POLICY }) });
  const info = await open(a);
  const ctx = log.contexts.at(-1);
  assert.deepEqual(ctx.opts.sinkId, { type: 'none' });
  assert.equal(ctx.sampleRate, 48000, 'the loopback policy rate');
  assert.equal(info.outputLabel, LOOPBACK_OUTPUT.label); assert.equal(info.inputLabel, LOOPBACK_INPUT.label);
  assert.equal(info.rawInputOk, true);
  assert.equal(log.gum, 0, 'no getUserMedia'); assert.equal(log.enumerate, 0);
  assert.ok(!log.connects.some((c) => c.to === ctx.destination), 'nothing is connected to ctx.destination');
  const gate = log.nodes.find((n) => n.type === 'AudioWorkletNode' && n.name !== 'einmessen-loopback-noise' && n.numberOfOutputs === 1 && n.opts.outputChannelCount);
  const gateOut = log.connects.filter((c) => c.from === gate);
  assert.equal(gateOut.length, 1); assert.equal(gateOut[0].to, a.graph && log.nodes.find((n) => n === gateOut[0].to));
  assert.equal(gateOut[0].to.type, 'GainNode', 'the room input');
  assert.equal(gateOut[0].to.opts.channelCount, 3, 'all policy channels reach the room');
  const capture = log.nodes.find((n) => n.type === 'AudioWorkletNode' && n.numberOfOutputs === 0);
  const toCapture = log.connects.filter((c) => c.to === capture);
  assert.equal(toCapture.length, 1); assert.equal(toCapture[0].from.type, 'ChannelSplitterNode');
  assert.ok(log.nodes.some((n) => n.type === 'DelayNode') && log.nodes.some((n) => n.type === 'ConvolverNode') && log.nodes.some((n) => n.type === 'BiquadFilterNode'));
  assert.ok(log.modules.some((m) => m.endsWith('/loopback-noise-worklet.js')));
  assert.deepEqual(a.outputIdentity(), { deviceId: LOOPBACK_OUTPUT.id, label: LOOPBACK_OUTPUT.label });
  assert.equal(a.loopback.room, 'living-room-noisy'); assert.equal(a.loopback.label, 'living room, noisy');
  assert.equal(a.loopback.sinkNone, true, 'PL-1: the open context verifiably has no output device');
  assert.deepEqual(a.graph.destinationInputs, []);
  await assert.rejects(a.openProgrammeInput({ inputId: LOOPBACK_INPUT.id, channels: [0] }), (e) => e.code === 'programme-not-available');
  await a.close();
});

test('AD PL-2: a context that ignores sinkId { type: "none" } (reports the default device) is refused before any connect, and closed', async () => {
  globalThis.__fakeIgnoreSinkId = true;
  try {
    const a = createAdapter('webaudio', { governor: new SafetyGovernor({ policy: LOOPBACK_POLICY }) });
    const nConn = log.connects.length, nNodes = log.nodes.length;
    await assert.rejects(open(a), (e) => e.code === 'sink-not-verified');
    const ctx = log.contexts.at(-1);
    assert.equal(ctx.sinkId, '');
    assert.equal(ctx.state, 'closed', 'the refused context is closed');
    assert.equal(log.connects.length, nConn, 'no connection made'); assert.equal(log.nodes.length, nNodes, 'no node built');
    assert.equal(a.loopback.sinkNone, false);
    assert.equal(a.openInfo, null);
  } finally { delete globalThis.__fakeIgnoreSinkId; }
});

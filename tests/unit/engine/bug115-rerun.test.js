// BUG-115 (AE verdict, worker-live's loopback repro "capture overlap: expected frame 616704, got 616576"): Chrome re-ran
// process() for a quantum under load and the re-delivered copy carried DIFFERENT samples. The ladder (check windows, no
// data kept) keeps the first copy, drops the second and goes on (counted); a measurement keeps stopping with 'capture-gap'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CaptureAssembler, DUP_MAX_FRAMES } from '../../../src/engine/io/capture-assembler.js';
import { createEngineCore } from '../../../src/engine/rpc-core.js';

const chunk = (frame, n, v) => Float32Array.from({ length: n }, (_, i) => v + i * 1e-6);

test('BUG-115: a differing whole-quantum re-run → dropped in a check stream (first copy kept, counted); a gap or a partial quantum still fails', () => {
  const a = new CaptureAssembler(0, 4096, { tolerateRerun: true });
  a.push(0, chunk(0, 1024, 0.1));
  a.push(896, chunk(896, 1152, 0.5));                                   // re-runs 896…1023 (128 frames) with OTHER samples
  a.push(2048, chunk(2048, 2048, 0.2)); assert.ok(a.done);              // BUG-121: the next chunk settles it as a re-run
  assert.equal(a.rerunFrames, 128); assert.equal(a.samples[900], chunk(0, 1024, 0.1)[900], 'the first copy is kept');
  assert.equal(a.samples[1024], chunk(896, 1152, 0.5)[128], 'the new frames follow');
  const g = new CaptureAssembler(0, 4096, { tolerateRerun: true }); g.push(0, chunk(0, 1024, 0.1));
  assert.throws(() => g.push(1100, chunk(1100, 100, 0.1)), (e) => e.code === 'capture-gap', 'a gap is never repaired');
  const p = new CaptureAssembler(0, 4096, { tolerateRerun: true }); p.push(0, chunk(0, 1024, 0.1));
  assert.throws(() => p.push(1000, chunk(1000, 100, 0.1)), (e) => e.code === 'capture-gap', 'a partial quantum stays a failure');
  const l = new CaptureAssembler(0, 8192, { tolerateRerun: true }); l.push(0, chunk(0, 4096, 0.1));
  assert.throws(() => l.push(4096 - DUP_MAX_FRAMES - 128, chunk(0, 2048, 0.3)), (e) => e.code === 'capture-gap', 'a longer overlap stays a failure');
});

test('BUG-115: a measurement capture (no tolerateRerun) keeps stopping with capture-gap on the same differing re-run', async () => {
  const m = new CaptureAssembler(0, 4096);
  m.push(0, chunk(0, 1024, 0.1));
  assert.throws(() => m.push(896, chunk(896, 1152, 0.5)), (e) => e.code === 'capture-gap' && /overlap/.test(e.message));
  // through the engine core (the worker's capture op): a ladder window tolerates, a measurement window refuses
  const core = createEngineCore();
  const run = (tolerateRerun) => new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    core.handle({ id: 1, op: 'capture', args: { startFrame: 0, nFrames: 2048, port: port1, tolerateRerun } }, (msg) => { port1.close(); port2.close(); resolve(msg); });
    port2.postMessage({ type: 'chunk', frame: 0, data: chunk(0, 1024, 0.1) });
    port2.postMessage({ type: 'chunk', frame: 896, data: chunk(896, 1152, 0.5) });
  });
  const ok = await run(true), bad = await run(false);
  assert.equal(ok.ok, true); assert.equal(ok.result.rerunFrames, 128);
  assert.equal(bad.ok, false); assert.equal(bad.error.code, 'capture-gap');
});

test('BUG-115 (ladder end to end, sim): a differing re-run quantum in the ramp stream → the ladder goes on and confirms', async () => {
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const { runLevelLadder } = await import('../../../src/engine/ladder.js');
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } = await import('../../../src/engine/index.js');
  const { armQe } = await import('../../lib/topology.js');
  const { quietRoom } = await import('./_ladder.js');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 20, governor });
  await a.open(); armQe(governor, a.deviceKey());
  const capture = a.capture.bind(a), ports = [];
  let injected = 0;
  a.capture = (startFrame, nFrames, port) => {
    if (nFrames < 10 * 48000) return capture(startFrame, nFrames, port);
    const mc = new MessageChannel(); ports.push(mc.port1, mc.port2); let k = 0;
    mc.port1.onmessage = ({ data }) => {
      if (data?.type === 'chunk' && ++k === 8 && !injected) {           // re-deliver the last quantum with other samples first
        injected++;
        port.postMessage({ type: 'chunk', frame: data.frame - 128, data: new Float32Array(128).fill(1e-4) });
        port.postMessage({ type: 'chunk', frame: data.frame - 128, data: Float32Array.from([...new Float32Array(128).fill(1e-4), ...data.data]) });
        return;
      }
      port.postMessage(data);
    };
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  try {
    const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, levelDbfsRms: -35 });
    assert.equal(injected, 1, 'the re-run was injected');
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  } finally { for (const p of ports) { try { p.close(); } catch { /* closed */ } } await a.close(); }
});

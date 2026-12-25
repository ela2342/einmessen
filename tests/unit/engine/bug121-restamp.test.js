// BUG-121 (worker-live, loopback on f261833: 'capture gap: expected frame 662784, got 663040' and '… 1049856, got
// 1050368', no audio lost): a check stream's chunk stamped k frames too early (a stale frame stamp for one render
// batch) looked like a BUG-115 re-run; dropping its overlap turned the correctly stamped next chunk into a forward gap
// of exactly k. The next chunk now tells the two apart: right after the held chunk's TRUE place → it is placed there
// whole; right after its stamped place → a re-run as before; anything else stays 'capture-gap'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CaptureAssembler } from '../../../src/engine/io/capture-assembler.js';
import { createEngineCore } from '../../../src/engine/rpc-core.js';

const ramp = (from, n) => Float32Array.from({ length: n }, (_, i) => (from + i) * 1e-6);   // sample value = its true frame

test('BUG-121: a chunk stamped 2 quanta too early, then a correct stamp → every frame in its true place, nothing dropped', () => {
  const a = new CaptureAssembler(0, 4096, { tolerateRerun: true });
  a.push(0, ramp(0, 1024));
  a.push(1024 - 256, ramp(1024, 512));                                  // true frames 1024…1535, stamped 768
  a.push(1536, ramp(1536, 2560));                                       // stamp right again (was: 'expected 1280, got 1536')
  assert.ok(a.done);
  const r = a.result();
  for (let i = 0; i < 4096; i += 97) assert.equal(r.samples[i], Math.fround(i * 1e-6), `frame ${i} in its true place`);
  assert.equal(r.restampedFrames, 512); assert.equal(r.rerunFrames, 0);
});

test('BUG-121: a real re-run (the next chunk follows the stamped place) is still dropped as in BUG-115; a gap still fails', () => {
  const a = new CaptureAssembler(0, 4096, { tolerateRerun: true });
  a.push(0, ramp(0, 1024));
  a.push(768, ramp(768, 512).map((v) => v + 0.5));                      // other samples for 768…1023, then 1024…1279
  a.push(1280, ramp(1280, 2816));
  assert.ok(a.done); const r = a.result();
  assert.equal(r.rerunFrames, 256); assert.equal(r.restampedFrames, 0);
  assert.equal(r.samples[800], Math.fround(800 * 1e-6), 'the first copy is kept');
  const g = new CaptureAssembler(0, 4096, { tolerateRerun: true });
  g.push(0, ramp(0, 1024)); g.push(768, ramp(1024, 512));
  assert.throws(() => g.push(1664, ramp(1664, 128)), (e) => e.code === 'capture-gap', 'neither place → still a gap, never repaired');
});

test('BUG-121: a held chunk that completes the window as a re-run settles at once (no next chunk will come)', () => {
  const a = new CaptureAssembler(0, 1280, { tolerateRerun: true });
  a.push(0, ramp(0, 1024));
  a.push(768, ramp(768, 512).map((v) => v + 0.5));
  assert.ok(a.done, 'done without waiting for another chunk'); assert.equal(a.result().rerunFrames, 256);
});

test('BUG-121: a measurement (no tolerateRerun) is unchanged: the same stamps stop it with capture-gap', () => {
  const m = new CaptureAssembler(0, 4096);
  m.push(0, ramp(0, 1024));
  assert.throws(() => m.push(768, ramp(1024, 512)), (e) => e.code === 'capture-gap');
});

test('BUG-121: through the engine core (the ladder\'s captureWindow op) the early-stamped chunk completes the window', async () => {
  const core = createEngineCore();
  const msg = await new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    core.handle({ id: 1, op: 'capture', args: { startFrame: 0, nFrames: 4096, port: port1, tolerateRerun: true } }, (m) => { port1.close(); port2.close(); resolve(m); });
    port2.postMessage({ type: 'chunk', frame: 0, data: ramp(0, 1024) });
    port2.postMessage({ type: 'chunk', frame: 512, data: ramp(1024, 512) });   // 4 quanta early
    port2.postMessage({ type: 'chunk', frame: 1536, data: ramp(1536, 2560) });
  });
  assert.equal(msg.ok, true, JSON.stringify(msg.error)); assert.equal(msg.result.restampedFrames, 512);
});

test('BUG-121 (ladder end to end, sim): an early-stamped chunk in a short check window → the ladder goes on and confirms', async () => {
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
    if (nFrames >= 10 * 48000 || injected) return capture(startFrame, nFrames, port);
    const mc = new MessageChannel(); ports.push(mc.port1, mc.port2); let k = 0;
    mc.port1.onmessage = ({ data }) => {
      if (data?.type === 'chunk' && ++k === 2 && !injected && data.data.length >= 1024) {
        injected++;                                                     // split it: the middle part stamped 2 quanta early
        const d = data.data, F = data.frame, h = d.length >> 1;
        port.postMessage({ type: 'chunk', frame: F, data: d.slice(0, h) });
        port.postMessage({ type: 'chunk', frame: F + h - 256, data: d.slice(h, h + 512) });
        port.postMessage({ type: 'chunk', frame: F + h + 512, data: d.slice(h + 512) });
        return;
      }
      port.postMessage(data);
    };
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  try {
    const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, levelDbfsRms: -35 });
    assert.equal(injected, 1, 'the early stamp was injected');
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  } finally { for (const p of ports) { try { p.close(); } catch { /* closed */ } } await a.close(); }
});

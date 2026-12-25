// Live 2026-12-24 (owner, Main L at the −30 top, build 646048e): "capture overlap: expected frame 11923712, got 11923584"
// — the audio thread re-delivered one 128-frame render quantum. A bit-identical replay of whole quanta (≤ 8) is dropped
// and counted; a partial quantum, different samples, a longer overlap or any gap still aborts with 'capture-gap'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CaptureAssembler, DUP_MAX_FRAMES } from '../../../src/engine/io/capture-assembler.js';

const sig = (f) => Math.sin(f * 0.0137) * 0.01 + (f % 7) * 1e-4;            // a distinct value per frame
const chunk = (f, n) => Float32Array.from({ length: n }, (_, i) => sig(f + i));

test('a replayed 128-frame quantum (the live case: worklet re-stamps the same frame) → de-duplicated, recording exact', () => {
  const a = new CaptureAssembler(11919360, 8192);
  a.push(11919360, chunk(11919360, 4352));                               // ends at 11923712 (expected next)
  a.push(11923584, chunk(11923584, 4096));                               // starts 128 frames early: the replayed quantum first
  assert.ok(a.done);
  const r = a.result();
  assert.equal(r.duplicateFrames, 128);
  for (let i = 0; i < 8192; i++) assert.equal(r.samples[i], Math.fround(sig(11919360 + i)), `frame ${i}`);
});

test('a chunk that is entirely a replay of the last quanta is dropped; the next chunk continues', () => {
  const a = new CaptureAssembler(0, 1024);
  a.push(0, chunk(0, 512));
  a.push(256, chunk(256, 256));                                          // frames 256…511 again, nothing new
  a.push(512, chunk(512, 512));
  assert.equal(a.result().duplicateFrames, 256);
});

test('NOT a replay → still capture-gap: different samples, a partial quantum, > 8 quanta, a gap', () => {
  const diff = new CaptureAssembler(0, 2048);
  diff.push(0, chunk(0, 512));
  const d = chunk(384, 512); d[3] += 1e-3;
  assert.throws(() => diff.push(384, d), (e) => e.code === 'capture-gap' && /overlap/.test(e.message));
  const part = new CaptureAssembler(0, 2048);
  part.push(0, chunk(0, 512));
  assert.throws(() => part.push(500, chunk(500, 512)), (e) => e.code === 'capture-gap');
  const long = new CaptureAssembler(0, 8192);
  long.push(0, chunk(0, 4096));
  assert.throws(() => long.push(4096 - DUP_MAX_FRAMES - 128, chunk(4096 - DUP_MAX_FRAMES - 128, 4096)), (e) => e.code === 'capture-gap');
  const gap = new CaptureAssembler(0, 2048);
  gap.push(0, chunk(0, 512));
  assert.throws(() => gap.push(640, chunk(640, 512)), (e) => e.code === 'capture-gap' && /gap/.test(e.message));
});

test('with the measurement preamble excised, a replay inside the cut region is de-duplicated too', () => {
  const a = new CaptureAssembler(0, 1024, { excise: { fromFrame: 256, frames: 512 } });
  a.push(0, chunk(0, 512));
  a.push(384, chunk(384, 1152));                                         // replays 384…511 (inside the cut), ends at 1536
  const r = a.result();
  assert.equal(r.duplicateFrames, 128);
  assert.equal(r.samples[255], Math.fround(sig(255))); assert.equal(r.samples[256], Math.fround(sig(768)));
});

test('end to end (sim hook replayQuantum: every chunk re-delivers its predecessor quantum): ladder + measurement ok', async () => {
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const { runLevelLadder } = await import('../../../src/engine/ladder.js');
  const { runMeasurement } = await import('../../../src/engine/measure.js');
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } = await import('../../../src/engine/index.js');
  const { armQe } = await import('../../lib/topology.js');
  const { quietRoom } = await import('./_ladder.js');
  const client = createEngineClient({ mode: 'inline' });
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 50, governor, replayQuantum: true });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main', stimulusHpHz: 100 }];
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    const m = await runMeasurement({ adapter: a, client, plan: buildPlan({ channels: ch, blocks: 2, levelDbfsRms: Math.min(-35, lad.channels[0].confirmedDbfs) }), ladder: lad.handle, interim: false });
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    assert.equal(m.analysis.verification, 'verified');
    assert.ok(m.capture.replayedQuantaDropped > 0, `E-17a: the take shows the dropped replays (${m.capture.replayedQuantaDropped})`);
  } finally { await a.close(); }
});

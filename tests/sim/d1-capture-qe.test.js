// QE regression for live defect D1 (2026-12-23 evening): the ladder's −35 hold failed with "capture-gap: capture started
// late: first chunk at 244173952 > start 244173152" (800 frames = 16.7 ms) on the real WebAudio adapter. worker-engine's
// fix: captures are registered CAPTURE_LEAD_S (0.3 s) ahead, the ladder's check streams start LADDER_CAPTURE_LEAD_S (0.6 s,
// BUG-124) ahead; a late start is 'capture-late' (no longer 'capture-gap');
// sim hook captureLatencyS models the worklet getting the registration that much later. Sim only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder, LADDER_CAPTURE_LEAD_S } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { CAPTURE_LEAD_S } from '../../src/engine/io/gate-constants.js';
import { armQe } from '../lib/topology.js';

async function ladder(captureLatencyS) {
  const a = createSimAdapter({ room: 'default', speed: 5, captureLatencyS });
  await a.open(); armQe(a.governor, a.deviceKey());
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
  // worker-engine 2026-12-23: every failing capture (ambient, hold, plausibility) is RETURNED as { ok: false, code }, never
  // thrown — a throw fails this test
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  const playingAfter = a.isPlaying;
  await a.close();
  return { r, playingAfter };
}

test('D1: a capture registered up to 0.1 s late (live: 16.7 ms) no longer fails the ladder', async () => {
  assert.ok(CAPTURE_LEAD_S >= 0.15, `lead ${CAPTURE_LEAD_S} s`);
  for (const lat of [0.0167, 0.1]) {
    const { r } = await ladder(lat);
    assert.equal(r.ok, true, `captureLatencyS ${lat}: ${r.code} ${r.message}`);
  }
});

test('D1: a capture registered later than the lead → capture-late (never capture-gap), no handle, nothing left playing', async () => {
  const { r, playingAfter } = await ladder(LADDER_CAPTURE_LEAD_S + 0.2);
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'capture-late', `${r.code}: ${r.message}`);
  assert.match(String(r.message), /capture started late/, 'the message names the late start (not "capture gap")');
  assert.ok(!r.handle, 'no handle');
  assert.equal(playingAfter, false, 'the adapter is idle after the abort');
});

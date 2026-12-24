// Drift estimate with a protection stimulus HP (rehearsal finding 2026-12-24, QE): the 1/|X|² weighting of the drift
// correlation amplified the ambient noise in the HP stop band, so a single main with stimulusHpHz 100 was 'invalid' /
// 'no-valid-drift-channel' even in a clean room. The drift band now starts at the E-03b valid band (hpHz / 1.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' });

async function measureWithHp(hpHz, room) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main', stimulusHpHz: hpHz }];
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    return await runMeasurement({ adapter: a, client, plan: buildPlan({ channels: ch, blocks: 2, levelDbfsRms: Math.min(-35, lad.channels[0].confirmedDbfs) }), ladder: lad.handle, interim: false });
  } finally { await a.close(); }
}

for (const hp of [100, 150]) {
  test(`stimulus HP ${hp} Hz: a single main measures ok in a clean room (drift valid)`, async () => {
    const m = await measureWithHp(hp, quietRoom(SIM_ROOMS.default));
    assert.equal(m.status, 'ok', `status ${m.status} ${JSON.stringify(m.analysis?.errors)}`);
    // the E-26b sibling: the pair-slip band starts at hpHz / 1.5 too, so the take is verified (D-047)
    assert.equal(m.analysis.verification, 'verified', JSON.stringify(m.analysis.verificationReasons));
  });
}

test('stimulus HP 100 Hz: a single main measures ok in the default (noisy) sim room', async () => {
  const m = await measureWithHp(100, SIM_ROOMS.default);
  assert.equal(m.status, 'ok', `status ${m.status} ${JSON.stringify(m.analysis?.errors)}`);
});

// H-1 (QE S2, E-94): the sim hook that moves the mic between positions inside one audio session.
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

test('H-1 simSetPosition: a new position changes the measured path in the same session; refused while playing', async () => {
  const room = structuredClone(quietRoom(SIM_ROOMS.default));
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main' }];
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    const plan = () => buildPlan({ channels: ch, blocks: 2, levelDbfsRms: Math.min(-35, lad.channels[0].confirmedDbfs) });
    const m1 = await runMeasurement({ adapter: a, client, plan: plan(), ladder: lad.handle, interim: false });
    assert.equal(m1.status, 'ok');
    // move: 5 ms later arrival, 3 dB quieter (no re-ladder, E-94)
    a.simSetPosition({ ...room.channels, 0: { ...room.channels[0], delayMs: room.channels[0].delayMs + 5, gain: (room.channels[0].gain ?? 1) * 0.7 } });
    const p = runMeasurement({ adapter: a, client, plan: plan(), ladder: lad.handle, interim: false });
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(a.isPlaying, 'the measurement plays'); assert.throws(() => a.simSetPosition(room.channels), (e) => e.code === 'sim-position-busy');
    const m2 = await p;
    assert.equal(m2.status, 'ok');
    const d1 = m1.channels[0].tPeakS, d2 = m2.channels[0].tPeakS;
    assert.ok(Number.isFinite(d1) && Number.isFinite(d2), `delays ${d1} ${d2}`);
    assert.ok(Math.abs((d2 - d1) * 1000 - 5) < 0.5, `arrival moved by ${((d2 - d1) * 1000).toFixed(2)} ms, expected 5`);
  } finally { await a.close(); }
});

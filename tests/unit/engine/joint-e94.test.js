// E-94 (v1.91) joint step: judged per channel on its own stimulus ('joint-nonlinear'), mic headroom on the SUM lowers every
// channel of the set by the same excess (limitedBy 'mic-headroom'), and a measurement of the set stays ≤ the set's levels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder, ladderSummary } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' });
async function ladder(room, ch, lv = -35, after = null) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch }).channels, levelDbfsRms: lv });
    return { lad, extra: after ? await after(a, lad) : null };
  } finally { await a.close(); }
}

test('E-94 joint: L + R + Sub in a clean room → the set confirmed at the single levels, no joint stop', async () => {
  const { lad } = await ladder(quietRoom(SIM_ROOMS.default), [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }]);
  assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  const set = ladderSummary(lad.handle).sets[0];
  assert.deepEqual(set.outs, [0, 1, 2]);
  for (const o of [0, 1, 2]) assert.equal(set.levels[o], lad.channels[o].confirmedDbfs);
  assert.equal(set.limitedBy, undefined);
});

test("E-94 joint: the chain compresses only when several play (−8 dB in the joint program) → 'joint-nonlinear'", async () => {
  const room = structuredClone(quietRoom(SIM_ROOMS.default));
  room.channels[1].gainStep = { atS: 0, db: -8, kind: 'pink-set' };   // sim: the whole joint program, never the singles
  const { lad } = await ladder(room, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  assert.equal(lad.ok, false);
  assert.equal(lad.code, 'joint-nonlinear', lad.message);
});

test("E-94 joint ⚑: the SUM reaches the mic headroom → every channel lowered by the same excess, limitedBy 'mic-headroom'; a measurement above the set levels is refused", async () => {
  const G = Math.pow(10, 2 / 20);
  const room = { driftPpm: 8, noise: { rmsDbfs: -58, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: G }, 1: { delayMs: 10.6, gain: G } } };
  const ch = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
  const { lad, extra } = await ladder(room, ch, -35, async (a, l) => {
    if (!l.ok) return null;
    let refused = null;
    try { await runMeasurement({ adapter: a, client, plan: buildPlan({ channels: ch, levelDbfsRms: -35, blocks: 1 }), ladder: l.handle, interim: false }); } catch (e) { refused = e.code; }
    return { refused };
  });
  assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
  const set = ladderSummary(lad.handle).sets[0];
  assert.equal(set.limitedBy?.code, 'mic-headroom');
  assert.ok(set.levels[0] < -35 && Math.abs(set.levels[0] - set.levels[1]) < 1e-9, JSON.stringify(set));
  assert.equal(lad.channels[0].confirmedDbfs, -35, 'the single confirmations are unchanged');
  assert.equal(extra.refused, 'level-above-confirmed');
});

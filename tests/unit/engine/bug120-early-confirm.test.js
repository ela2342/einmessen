// BUG-120 (worker-live's loopback probe: "R held at −50, then 'too quiet'"): the ladder's ENERGY early stop (+30 dB in band)
// fired while the COHERENT margin was just below +30 and no slope verdict had passed yet, so the confirm gate (AE v1.78)
// then refused the held level: "the level rise could not be checked even once". Reproduced in the plain sim (a direct
// path with a reverb tail: energy ≥ +30, coherent < +30 at the start). Now the energy early stop fires only where the
// confirm gate can pass; otherwise the ramp goes on, checks the rise, and confirms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

test('BUG-120: energy margin ≥ +30 but coherent < +30 at the start → no dead-end early stop: the ramp checks the rise and confirms', async () => {
  const room = { driftPpm: 8, noise: { rmsDbfs: -82, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: Math.pow(10, -15 / 20), filters: [{ type: 'hp', fHz: 60 }], tail: { rt60S: 0.8, levelDb: 0 } } } };
  const a = createSimAdapter({ room, speed: 50, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) });
  try {
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }]) });
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), levelDbfsRms: -30, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
    assert.equal(r.ok, true, `${r.code} ${r.message}`);
    const c = r.channels[0];
    assert.equal(c.confirmed, true);
    assert.ok(c.slopePassed === true || c.marginDb >= 30, `confirmed through the gate (slope ${c.slopePassed}, m ${c.marginDb})`);
    assert.ok(r.summary.channels[0].confirmedDbfs > -50, `the ramp went on past the start (${r.summary.channels[0].confirmedDbfs})`);
  } finally { await a.close(); }
});

test('BUG-120 (AE/PM condition 2): an early stop where no held window fits → the verdict judges the HELD level, never the top', async () => {
  const { SIM_ROOMS } = await import('../../../src/engine/index.js');
  const a = createSimAdapter({ room: SIM_ROOMS.default, speed: 50, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) });
  try {
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }]) });
    // no room for a held window: the hold itself is refused ('hold-not-now'), so early.win stays null
    const play = a.play.bind(a);
    a.play = (prog, o) => { const pb = play(prog, o); return Object.freeze({ ...pb, holdAt: () => { throw Object.assign(new Error('no room'), { code: 'hold-not-now' }); } }); };
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), levelDbfsRms: -30, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
    assert.equal(r.ok, true, `${r.code} ${r.message}`);
    const c = r.channels[0];
    assert.equal(c.early, true, 'recorded as an early stop');
    assert.ok(r.summary.channels[0].confirmedDbfs < -30 - 1, `confirmed at the decision level ${r.summary.channels[0].confirmedDbfs}, not the −30 top`);
    assert.ok(c.limitedBy, 'with its reason');
  } finally { await a.close(); }
});

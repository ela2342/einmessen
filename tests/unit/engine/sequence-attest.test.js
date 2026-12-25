// team-lead GOAL (AD §85 N1/N3/N4): ONE operator attestation for the Main L sequence — the ladder, then the measurement on
// the same outputs; not consumed by a start; cleared by STOP, disarm, refusals/failures, a device/topology/output change,
// or the operator's amp-gain statement — no time lapse (owner 2026-12-25: it lasts the session). Engine unit test of the operator path (sim/governor only).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { confirmedPlan } from './_ladder.js';

const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
const rig = () => { let t = 1e6; const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }), clock: () => t }); g.arm('k', { topology: simpleTopology() }); return { g, tick: (ms) => { t += ms; } }; };
const code = (g, lv, out = 0) => { try { g.check(pinkProgram({ out, levelDbfsRms: lv, durationS: 2 }), CTX); return 'ok'; } catch (e) { return e.code; } };

test('sequence attestation: covers several starts above −35 on its outputs; scope/expiry exposed; a single-use GO stays single-use', () => {
  const { g, tick } = rig();
  const evs = []; g.on?.((e) => evs.push(e));
  g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: engine unit test of the sequence attestation (governor only)
  assert.equal(code(g, -30), 'ok'); assert.equal(code(g, -25), 'ok'); assert.equal(code(g, -20), 'ok');
  const q = g.sequenceAttestation;
  assert.deepEqual([...q.outs], [0]); assert.ok(!('expiresAt' in q) && !('remainingS' in q), 'no lapse');
  tick(3 * 60 * 60 * 1000);                                              // a 3-hour show
  assert.equal(code(g, -30), 'ok', 'still valid after hours (owner 2026-12-25)');
  g.clearChainAttestation('stop'); assert.equal(g.sequenceAttestation, null, 'STOP ends it');
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: the plain operator GO stays single-use
  assert.equal(code(g, -30), 'ok'); assert.equal(code(g, -30), 'chain-attestation-required');
});

test('sequence attestation is cleared by: another output, a refusal, STOP/disarm, a topology change', () => {
  const att = (g) => g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: engine unit test (governor only)
  let { g } = rig(); att(g);
  assert.equal(code(g, -30, 1), 'chain-attestation-required', 'another output'); assert.equal(g.sequenceAttestation, null);
  ({ g } = rig()); att(g);
  assert.equal(code(g, -19), 'level-above-cap'); assert.equal(g.sequenceAttestation, null, 'any refusal ends it');
  ({ g } = rig()); att(g); g.clearChainAttestation('stop'); assert.equal(g.sequenceAttestation, null, 'STOP');
  ({ g } = rig()); att(g); g.disarm('t'); assert.equal(g.sequenceAttestation, null, 'disarm');
  // BUG-092: a LOWERED trim keeps it (the ladder's auto-apply), a raised trim or a routing change ends it
  ({ g } = rig()); att(g); const t1 = simpleTopology(); t1.drivers[0].trimDb = -3; g.setTopology(t1); assert.ok(g.sequenceAttestation, 'a lowered trim keeps it');
  ({ g } = rig()); att(g); const t2a = simpleTopology(); t2a.drivers[0].trimDb = -6; g.setTopology(t2a); assert.ok(g.sequenceAttestation);
  const t2 = simpleTopology(); t2.drivers[0].trimDb = -3; g.setTopology(t2); assert.equal(g.sequenceAttestation, null, 'a raised trim (−6 → −3) ends it');
  ({ g } = rig()); att(g); const t3 = simpleTopology(); t3.routes[0].gainDb = -3; g.setTopology(t3); assert.equal(g.sequenceAttestation, null, 'a routing change ends it');
  assert.throws(() => rig().g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [7] } }), (e) => e.code === 'chain-attestation-invalid');   // qe-allow-operator-attest: refusal of a bad scope
});

test('the Main L sequence: ONE attestation → ladder to −20 and the measurement at the confirmed level; a failed ladder or "gain changed" ends it', async () => {
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.02, filters: [{ type: 'hp', fHz: 60 }] } } };
  const a = createSimAdapter({ room, speed: 50, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  a.governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: the owner's one attestation, engine sim test
  const chans = buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels;
  const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -20, channels: chans });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const plan = confirmedPlan(r.handle, { channels: [{ out: 0, kind: 'main' }], blocks: 1, levelDbfsRms: -20 });
  assert.ok(plan.levelDbfsRms + (plan.channels[0].trimDb ?? 0) > -35, `measurement above −35 (${plan.levelDbfsRms} + ${plan.channels[0].trimDb})`);
  const m = await runMeasurement({ adapter: a, client, plan, ladder: r.handle, interim: false });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  assert.ok(a.governor.sequenceAttestation, 'still valid after a successful measurement');
  // gain changed → ends it
  await assert.rejects(runLevelLadder({ adapter: a, client, levelDbfsRms: -20, channels: chans, gainChangedOuts: [0] }),   // qe-allow-gainchange: AD §85 N3
    (e) => e.code === 'chain-attestation-required', 'the next ladder above −35 needs a new attestation');
  assert.equal(a.governor.sequenceAttestation, null, 'the amp-gain statement ends it');
});

test('hotfix 2 (live 2026-12-24): ONE attestation covers the whole ladder plan L → R → Sub → joint and the 3-channel measurement — no second wait', async () => {
  const { quietRoom } = await import('./_ladder.js');
  const { SIM_ROOMS } = await import('../../../src/engine/index.js');
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 50, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }]) });
  const spec = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];
  const asks = [];
  const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -30, channels: buildPlan({ channels: spec }).channels,
    beforeProgram: (info) => { asks.push(info.outs); a.governor.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; } });   // qe-allow-operator-attest: the owner's one click, engine sim test
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.equal(asks.length, 1, `asked ${asks.length}× (${JSON.stringify(asks)}): only before the first program above −35`);
  assert.deepEqual([...a.governor.sequenceAttestation.outs].sort(), [0, 1, 2]);
  const plan = confirmedPlan(r.handle, { channels: spec, blocks: 1, levelDbfsRms: -30 });
  const m = await runMeasurement({ adapter: a, client, plan, ladder: r.handle, interim: false });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  assert.equal(asks.length, 1, 'the measurement needed no second attestation');
});

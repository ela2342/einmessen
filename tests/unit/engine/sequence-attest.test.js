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

test('the Main L sequence: ONE attestation → ladder to −20 and the measurement at the confirmed level; a failed ladder ends it', async () => {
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

// BUG-144 (QE loopback, noisy room, main 78e68bb): a Continuous take was refused 'chain-attestation-required' when the ladder
// confirmed above −35 — the sequence attestation covered 'pink' | 'pink-set' | 'plan' only. 'cont' is a measurement like
// 'plan': the same rule (its outputs ⊆ the scope); its levels stay bound to the confirmed ones by the ladder check.
test('BUG-144 governor: the sequence attestation covers a Continuous chunk above −35 on its outputs; without one, or on another output, it is refused', async () => {
  const { buildContPlan } = await import('../../../src/engine/cont/stimulus.js');
  const { contProgram } = await import('../../../src/engine/io/adapter.js');
  const cont = (outs, lv = -30) => contProgram({ plan: buildContPlan({ channels: outs.map((out) => ({ out, kind: 'main', levelDbfsRms: lv })) }), durationS: 10 });
  const ccode = (g, prog) => { try { g.check(prog, CTX); return 'ok'; } catch (e) { return e.code; } };
  let { g } = rig();
  assert.equal(ccode(g, cont([0])), 'chain-attestation-required', 'no attestation → refused (unchanged)');
  ({ g } = rig());
  g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: engine unit test of the sequence attestation (governor only)
  assert.equal(ccode(g, cont([0])), 'ok', 'covered on its output');
  assert.equal(ccode(g, cont([0], -25)), 'ok', 'again: the sequence attestation is not consumed by a start');
  assert.ok(g.sequenceAttestation, 'still valid');
  assert.equal(ccode(g, cont([0, 1])), 'chain-attestation-required', 'an output outside the scope → refused');
  assert.equal(g.sequenceAttestation, null, '… and that ends it (as for every kind)');
  ({ g } = rig());
  g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: engine unit test (governor only)
  assert.equal(ccode(g, cont([0], -36)), 'ok', 'below −35 needs none anyway');
});

test('BUG-144 the Continuous sequence (sim): ONE attestation → ladder to −20 and a Continuous take at the confirmed level (> −35) starts and runs; the same without the attestation is refused', async () => {
  const { contPlanFromLadder, startContinuous } = await import('../../../src/engine/cont/session.js');
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.02, filters: [{ type: 'hp', fHz: 60 }] } } };
  const pol = () => new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  const a = createSimAdapter({ room, speed: 50, governor: pol() }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  a.governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: the owner's one attestation, engine sim test
  const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -20, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const plan = contPlanFromLadder(r.handle, [0]);
  assert.ok(plan.channels[0].levelDbfsRms > -35, `the continuous level is above −35 (${plan.channels[0].levelDbfsRms})`);
  const s = startContinuous({ adapter: a, ladder: r.handle, plan, durationS: 20 });
  assert.ok(s.reference.startFrame > 0, 'started');
  await new Promise((res) => { const until = s.reference.startFrame + 2 * 48000; const t = () => (a.nowFrame() >= until ? res() : setTimeout(t, 5)); t(); });
  s.stop();
  assert.ok(a.governor.sequenceAttestation, 'the sequence attestation is still valid after the take (not consumed)');
  // the same session without the attestation: refused, exactly as before
  a.governor.endSequenceAttestation('test');
  assert.throws(() => startContinuous({ adapter: a, ladder: r.handle, plan, durationS: 20 }), (e) => e.code === 'chain-attestation-required');
});

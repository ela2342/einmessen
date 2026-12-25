// AD EF-1 / KS-1: the latched 'checks-stalled' stop keeps the owner's session attestation — decided by the governor from
// the stop's own reason, never by a caller option. A user STOP, any other trip or a later clear still ends it (N3).
// qe-allow-operator-attest: engine unit test of the sequence attestation (governor only)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, STALL_DISARM_REASON } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

const rig = () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  g.arm('k', { topology: simpleTopology() });
  g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: governor unit test
  assert.ok(g.sequenceAttestation);
  return g;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('KS-1: a user STOP or a real watchdog trip clears the attestation even if a caller asks to keep it', async () => {
  let g = rig(); g.clearChainAttestation('stop', { keepSequence: true });
  assert.equal(g.sequenceAttestation, null, 'user STOP');
  g = rig(); g.disarm('watchdog-mic-rms-abs', { keepSequence: true }); g.clearChainAttestation('stop', { keepSequence: true });
  assert.equal(g.sequenceAttestation, null, "a 'mic-rms-abs' trip");
  g = rig(); g.disarm('stop'); assert.equal(g.sequenceAttestation, null, 'a plain disarm');
});

test("KS-1: disarm('watchdog-checks-stalled') keeps it, with the stop/clear calls of that same event; any later STOP clears it", async () => {
  assert.equal(STALL_DISARM_REASON, 'watchdog-checks-stalled');
  const g = rig();
  g.disarm(STALL_DISARM_REASON);
  g.clearChainAttestation('stop');                                      // the adapter's 'disarmed' listener → stopAll, same task
  assert.ok(g.sequenceAttestation, 'kept through the stall event');
  assert.equal(g.armed, false, 'latched');
  await tick();
  g.arm('k', { topology: simpleTopology() });                           // re-arming is the one click
  assert.equal(g.sequenceCovers([0]), true, 'the repeated step needs no new attestation');
  g.clearChainAttestation('stop');                                      // a later user STOP
  assert.equal(g.sequenceAttestation, null, 'a later STOP clears it (N3)');
});

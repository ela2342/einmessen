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

test("KS-1 (the real order): stall → disarm → engine stopAll → the UI's bare stopAll later → re-arm → covered; after re-arm a STOP clears it", async () => {
  assert.equal(STALL_DISARM_REASON, 'watchdog-checks-stalled');
  const g = rig();
  g.disarm(STALL_DISARM_REASON);
  g.clearChainAttestation('stop');                                      // the engine's own stopAll in the trip handler
  await tick();
  g.clearChainAttestation('stop');                                      // the UI's bare stopAll('watchdog'), a later task
  g.clearChainAttestation('stop');                                      // a user STOP while nothing plays
  assert.ok(g.sequenceAttestation, 'kept while the stall latch is set');
  assert.equal(g.armed, false, 'latched');
  g.arm('k', { topology: simpleTopology() });                           // re-arming is the one click; it ends the latch
  assert.equal(g.sequenceCovers([0]), true, 'the repeated step needs no new attestation');
  g.clearChainAttestation('stop');
  assert.equal(g.sequenceAttestation, null, 'after re-arm a STOP clears it (N3)');
});

test('KS-1: while latched, a clear for another reason (device loss, topology change, gain-changed, another trip) clears it and ends the latch', async () => {   // qe-allow-gainchange: governor unit test of the 'gain-changed' clear reason (no control, no ladder)
  for (const act of [(g) => g.disarm('device-lost'), (g) => g.clearChainAttestation('topology'), (g) => g.endSequenceAttestation('gain-changed'), (g) => g.disarm('watchdog-mic-rms-abs')]) {   // qe-allow-gainchange: governor unit test of the 'gain-changed' clear reason (no control, no ladder)
    const g = rig();
    g.disarm(STALL_DISARM_REASON);
    act(g);
    assert.equal(g.sequenceAttestation, null, String(act));
  }
});

test("KS-1: a 'mic-rms-abs' trip clears the sequence whatever stopAll calls follow", async () => {
  const g = rig();
  g.disarm('watchdog-mic-rms-abs'); g.clearChainAttestation('stop'); await tick(); g.clearChainAttestation('stop');
  assert.equal(g.sequenceAttestation, null);
});

test('KS-1 (static, AD low item): the stall disarm reason is built only from the gate/watchdog trip reason in the two adapters; no other code names it', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../../src/', import.meta.url).pathname;
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
  walk(root);
  const bad = [];
  for (const p of files) {
    const rel = p.slice(root.length), src = readFileSync(p, 'utf8');
    if (/'watchdog-checks-stalled'|STALL_DISARM_REASON/.test(src) && rel !== 'engine/io/adapter.js') bad.push(`${rel}: names the stall disarm reason`);
    if (/disarm\(`watchdog-/.test(src) && !['engine/io/webaudio.js', 'engine/io/sim.js'].includes(rel)) bad.push(`${rel}: builds a watchdog disarm reason`);
  }
  assert.deepEqual(bad, []);
});

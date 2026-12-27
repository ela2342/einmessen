// D-056 / architecture §3.1 / AD §43–§46 (AT-1…AT-3, CW-2/CW-3): chain attestation above −35 dBFS, and AE E90-1: the gate's
// per-program output-peak limit. Pure Node, sim only. §19.4 (D-068): the chain-check GO file is deleted — the operator's
// attestation is the only source; its GO-file cases are gone (deleted, not rewritten: the QE's rule 1).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, liveTfProgram, programPeak } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy, STRICT_POLICY } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';

const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const policy = createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 });
function rig() {
  let t = 1_000_000;
  const g = new SafetyGovernor({ policy, clock: () => t });
  g.arm('k', { topology: simpleTopology() });
  return { g, tick: (ms) => { t += ms; } };
}
const loud = (lv = -30) => pinkProgram({ out: 0, levelDbfsRms: lv, durationS: 2 });
const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code; } };
const opened = [];
after(async () => { for (const a of opened) await a.close(); });

test('strict profile: attestation above −35; no chain data at all in a policy (D-068, §19.4: no GO file, no reference)', () => {
  assert.equal(STRICT_POLICY.attestationAboveDbfsRms, -35);
  for (const k of ['chainAttestationUrl', 'chainReferenceSha', 'chainReferenceGainDbByOut']) {
    assert.ok(!(k in STRICT_POLICY), `${k} is gone from the strict profile`);
    assert.throws(() => createSafetyPolicy({ capDbfsRms: -30, [k]: k === 'chainReferenceGainDbByOut' ? { 0: 10 } : 'x' }), (e) => e.code === 'test-policy-invalid', `a test policy naming ${k} is refused`);
  }
  assert.equal(typeof new SafetyGovernor({ policy }).pullChainAttestation, 'undefined', 'no GO file to pull');
});

test('a program above −35 without attestation → chain-attestation-required; at ≤ −35 nothing is needed', () => {
  const { g } = rig();
  assert.equal(code(() => g.check(loud(-30), CTX)), 'chain-attestation-required');
  assert.equal(code(() => g.check(loud(-35), CTX)), 'ok');
  assert.equal(g.check(loud(-35), CTX).chainAttestation, null);
});

test('operator GO: ≤ 60 s, single use, consumed even by a refused start; STOP and disarm reset it; only operator can be pushed', () => {
  const { g, tick } = rig();
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  const c = g.check(loud(), CTX);
  assert.equal(c.chainAttestation.source, 'operator');
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', 'single use');
  g.attestChain({ source: 'operator', verdict: 'GO' }); tick(61000);   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', '61 s old');
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  assert.equal(code(() => g.check(loud(-10), CTX)), 'level-above-cap', 'a refused start above −35 …');
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', '… consumed the GO');
  g.attestChain({ source: 'operator', verdict: 'GO' }); g.clearChainAttestation('stop');   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', 'STOP resets');
  assert.throws(() => g.attestChain({ source: 'chain-check', verdict: 'GO' }), (e) => e.code === 'chain-attestation-invalid');   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  assert.throws(() => g.attestChain({ source: 'operator', verdict: 'NO-GO' }), (e) => e.code === 'chain-attestation-invalid');   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
});

test('AT-3 / AD LT-1: an engine continuation above −35 inherits its attested chunk\'s attestation; a new start needs a fresh one', async () => {
  const { g } = rig();
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: engine unit test of the continuation inheritance (governor only; moved from the GO file, the QE's rule 2)
  const A = g.check(liveTfProgram({ out: 0, levelDbfsRms: -30, durationS: 10 }), CTX);
  assert.equal(A.chainAttestation.source, 'operator');
  const B = liveTfProgram({ out: 0, levelDbfsRms: -30, durationS: 5, phaseOffset: (A.playFrames - A.preambleFrames) % 65536 }, { continuation: true });
  assert.equal(g.check(B, { ...CTX, continuation: { prev: A } }).chainAttestation, A.chainAttestation, 'the continuation inherits it');
  assert.equal(code(() => g.check(liveTfProgram({ out: 0, levelDbfsRms: -30, durationS: 10 }), CTX)), 'chain-attestation-required', 'a new start needs a fresh one');
});

test('E90-1: the gate trips above the checked program peak + 1 dB (and never passes > −3 dBFS)', () => {
  const p = loud(-35), pk = programPeak({ buffers: p.buffers });
  let raw = 0; for (const v of p.buffers.get(0)) raw = Math.max(raw, Math.abs(v));
  assert.ok(Math.abs(pk / raw - Math.pow(10, 1 / 20)) < 1e-9);
  const fs = 48000, gate = new GateCore(fs);
  gate.arm(0); gate.expectPeak(0.05);
  const out = [new Float32Array(128)];
  gate.process([Float32Array.from({ length: 128 }, () => 0.04)], out, 0.001);
  assert.equal(gate.tripped, false);
  gate.process([Float32Array.from({ length: 128 }, (_, i) => (i === 7 ? 0.06 : 0.01))], out, 0.004);
  assert.equal(gate.tripped, true); assert.equal(gate.takeEvents().find((e) => e.type === 'tripped').reason, 'output-peak');
  const g2 = new GateCore(fs); g2.arm(0); g2.expectPeak(null);
  g2.process([Float32Array.from({ length: 128 }, () => 0.7)], out, 0.001);
  assert.equal(g2.tripped, false, '0.7 < −3 dBFS (0.708)');
  g2.process([Float32Array.from({ length: 128 }, () => 0.71)], out, 0.004);
  assert.equal(g2.tripped, true, 'the −3 dBFS ceiling');
});

test('E90-1 end to end (QE hook brokenGraphGainDb): a −50 program on a broken graph (+40 dB after the check) trips output-peak at once', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 50, brokenGraphGainDb: 40 }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const errs = [], evs = []; a.on('error', (e) => { errs.push(e.code); evs.push(e); });
  const prog = pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 });
  const pb = a.play(prog);
  assert.equal(await pb.done, 'stopped');
  assert.ok(errs.includes('output-peak-tripped'), `${errs}`);
  // worker-ui: the event names the measured peak and the allowed one (dBFS): allowed = the checked buffer peak + 1 dB
  const ev = evs.find((e) => e.code === 'output-peak-tripped'), allowed = 20 * Math.log10(programPeak({ buffers: prog.buffers }));
  assert.ok(Math.abs(ev.allowedDbfs - allowed) < 0.05, `allowed ${ev.allowedDbfs} vs ${allowed}`);
  assert.ok(ev.peakDbfs > ev.allowedDbfs && /allowed/.test(ev.message), JSON.stringify(ev));
  assert.equal(a.lastPlayback.tripReason, 'output-peak');
  assert.ok((a.lastPlayback.tripFrame - a.lastPlayback.startFrame) / 48000 < 0.1, 'within the first 100 ms (during the fade-in)');
  assert.equal(a.governor.armed, false);
});

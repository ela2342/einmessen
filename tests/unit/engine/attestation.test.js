// D-056 / architecture §3.1 / AD §43–§46 (AT-1…AT-3, CW-2/CW-3): chain attestation above −35 dBFS, and AE E90-1: the gate's
// per-program output-peak limit. Pure Node, sim only, injected GO "file" (never a file on disk).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, liveTfProgram, programPeak } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy, STRICT_POLICY } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { withLadder } from './_ladder.js';

// E-90: a −30 program needs a ladder that CONFIRMED ≥ −30 ('level-above-confirmed'): a quiet chain (−34 dB path, −80 dBFS
// room noise) keeps the margin at −30 below the +30 dB early stop, and the ladder's own programs above −35 take a fresh GO
const QUIET30 = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.02, filters: [{ type: 'hp', fHz: 60 }] } } };
async function ladder30(a, r) {
  r.go();   // the harness GO the ladder's waiting-chain poll picks up
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }], { levelDbfsRms: -30 });
  return lad;
}

const REF = 'a'.repeat(64), CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const policy = createSafetyPolicy({ capDbfsRms: -20, chainAttestationUrl: 'go.json', chainReferenceSha: REF, attestationAboveDbfsRms: -35 });
function rig() {
  let t = 1_000_000, file = null, n = 0;
  const go = (o = {}) => { file = { source: 'chain-check', verdict: 'GO', snapshotSha: 's'.repeat(64), takenAt: new Date(t).toISOString(), referenceSha: REF, nonce: `n${++n}`, mode: 'full', ...o }; };
  const g = new SafetyGovernor({ policy, clock: () => t, attestationFetch: async () => (file ? structuredClone(file) : null), followUpMs: 50 });
  g.arm('k', { topology: simpleTopology() });
  return { g, go, setFile: (f) => { file = f; }, tick: (ms) => { t += ms; } };
}
const loud = (lv = -30) => pinkProgram({ out: 0, levelDbfsRms: lv, durationS: 2 });
const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code; } };
const opened = [];
after(async () => { for (const a of opened) await a.close(); });

test('strict profile: attestation above −35; the GO file URL and the reference sha are policy constants', () => {
  assert.equal(STRICT_POLICY.attestationAboveDbfsRms, -35);
  assert.equal(STRICT_POLICY.chainAttestationUrl, 'tests/live/out/chain-go.json');
  assert.match(STRICT_POLICY.chainReferenceSha, /^[0-9a-f]{64}$/);
  assert.equal(createSafetyPolicy({ capDbfsRms: -30 }).chainAttestationUrl, null, 'test policies: no file unless given');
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

test('chain-check GO file (pulled): fresh full GO → ok once (nonce); stale, wrong reference, light, NO-GO, missing → refused', async () => {
  const { g, go, setFile, tick } = rig();
  go(); assert.deepEqual(await g.pullChainAttestation(), { ok: true });
  const c = g.check(loud(), CTX);
  assert.equal(c.chainAttestation.source, 'chain-check'); assert.equal(c.chainAttestation.snapshotSha, 's'.repeat(64));
  await g.pullChainAttestation();
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', 'the same nonce twice');
  g.clearChainAttestation('stop');
  for (const [o, what] of [[{ referenceSha: 'b'.repeat(64) }, 'wrong reference'], [{ mode: 'light' }, 'light'], [{ verdict: 'NO-GO' }, 'NO-GO']]) {
    go(o); await g.pullChainAttestation();
    assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', what);
  }
  go(); tick(61000); await g.pullChainAttestation();
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', 'stale (61 s)');
  setFile(null); assert.equal((await g.pullChainAttestation()).ok, false);
  assert.equal(code(() => g.check(loud(), CTX)), 'chain-attestation-required', 'missing file');
});

test('AT-3: an Extend above −35 needs a fresh attestation too', async () => {
  const { g, go } = rig();
  go(); await g.pullChainAttestation();
  const A = g.check(liveTfProgram({ out: 0, levelDbfsRms: -30, durationS: 10 }), CTX);
  const B = liveTfProgram({ out: 0, levelDbfsRms: -30, durationS: 5, phaseOffset: (A.playFrames - A.preambleFrames) % 65536 }, { continuation: true });
  assert.equal(code(() => g.check(B, { ...CTX, continuation: { prev: A } })), 'chain-attestation-required');
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  assert.equal(g.check(B, { ...CTX, continuation: { prev: A } }).chainAttestation.source, 'operator');
});

test('CW-2: while a chain-check-attested program plays, a NO-GO (or a stale / missing file) stops it with chain-attestation-lost; operator programs are not followed up', async () => {
  for (const lose of [(r) => r.go({ verdict: 'NO-GO' }), (r) => r.setFile(null), (r) => r.tick(31000)]) {
    const r = rig();
    const a = createSimAdapter({ room: QUIET30, speed: 20, governor: r.g }); opened.push(a);
    await a.open(); r.g.arm(a.deviceKey(), { topology: simpleTopology() });
    const lad = await ladder30(a, r);
    const errs = []; a.on('error', (e) => errs.push(e.code));
    r.go(); await r.g.pullChainAttestation();
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 30 }), { ladder: lad });   // ≈ 2.8 s real at speed 20
    await new Promise((res) => setTimeout(res, 120));
    assert.deepEqual(errs, [], 'GO still valid: keeps playing');
    lose(r);
    const t0 = Date.now(); while (!errs.includes('chain-attestation-lost') && Date.now() - t0 < 2000) await new Promise((res) => setTimeout(res, 20));
    assert.ok(errs.includes('chain-attestation-lost'), `errors ${errs}`);
    assert.equal(await pb.done, 'stopped');
    await a.close();
  }
  // an operator-attested program has no follow-up: a NO-GO file changes nothing
  const r = rig();
  const a = createSimAdapter({ room: QUIET30, speed: 20, governor: r.g }); opened.push(a);
  await a.open(); r.g.arm(a.deviceKey(), { topology: simpleTopology() });
  const lad = await ladder30(a, r);
  const errs = []; a.on('error', (e) => errs.push(e.code));
  r.g.attestChain({ source: 'operator', verdict: 'GO' }); r.go({ verdict: 'NO-GO' });   // qe-allow-operator-attest: engine unit test of the operator GO rules (sim/governor only)
  const evs = []; a.on('playing', (e) => evs.push(e));
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 30 }), { ladder: lad });
  assert.equal(evs[0].chainAttestation.source, 'operator', 'the playing event carries the attestation');
  await new Promise((res) => setTimeout(res, 300));
  assert.deepEqual(errs, []);
  pb.stop(); await pb.done;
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

test('architecture §3.1 (AE SG-8): a NO-GO file naming chain-routing-not-diagonal → no start; the reason is surfaced (message + details.reasons), also on a follow-up loss', async () => {
  const { SAFETY_ERROR_CODES } = await import('../../../src/contracts/safety.js');
  assert.ok(SAFETY_ERROR_CODES['chain-routing-not-diagonal']);
  const r = rig();
  r.go({ verdict: 'NO-GO', reason: 'chain-routing-not-diagonal' });
  await r.g.pullChainAttestation();
  assert.throws(() => r.g.check(loud(-30), CTX), (e) => e.code === 'chain-attestation-required' && /chain-routing-not-diagonal/.test(e.message) && e.details.reasons.includes('chain-routing-not-diagonal'));
  const r2 = rig(); r2.go({ verdict: 'NO-GO', reasons: ['chain-routing-not-diagonal', 'x y'] }); await r2.g.pullChainAttestation();
  assert.throws(() => r2.g.check(loud(-30), CTX), (e) => e.details.reasons.length === 1, 'only well-formed codes are surfaced');
});

test('AD §57 NG-5 (iii)/(iv) + NG-3/NG-4: a NO-GO file refuses the start and stops a playing program at the follow-up; GO-shaped extra fields change nothing; codes mapped (unknown → generic) with takenAt/age', async () => {
  const { noGoInfo, CHAIN_NOGO_CODES } = await import('../../../src/engine/io/adapter.js');
  const { SAFETY_ERROR_CODES } = await import('../../../src/contracts/safety.js');
  for (const c of [...CHAIN_NOGO_CODES, 'chain-nogo-unknown']) assert.ok(SAFETY_ERROR_CODES[c], c);
  const nogo = (o = {}) => ({ source: 'chain-check', verdict: 'NO-GO', reasons: ['chain-differs-from-reference'], takenAt: new Date(Date.now() - 12000).toISOString(), ...o });
  // (iii) start refused; the pull reports the mapped codes and the age
  const r = rig(); r.setFile(nogo());
  const p = await r.g.pullChainAttestation();
  assert.equal(p.ok, false); assert.deepEqual([...p.nogo.codes], ['chain-differs-from-reference']); assert.ok(p.nogo.ageS >= 11 && p.nogo.ageS < 20, `age ${p.nogo.ageS}`);
  assert.throws(() => r.g.check(loud(-30), CTX), (e) => e.code === 'chain-attestation-required' && e.details.nogo.codes.includes('chain-differs-from-reference'));
  // (iv) GO-shaped extras (nonce, referenceSha, mode, chainGainDbByOut) on a NO-GO file: still refused
  const r2 = rig(); r2.setFile(nogo({ nonce: 'n1', referenceSha: 'a'.repeat(64), mode: 'full', chainGainDbByOut: { 0: 1 }, snapshotSha: 's'.repeat(64) }));
  assert.equal((await r2.g.pullChainAttestation()).ok, false);
  assert.throws(() => r2.g.check(loud(-30), CTX), (e) => e.code === 'chain-attestation-required');
  // (iii) follow-up: a playing attested program is stopped when the file turns into a NO-GO
  const r3 = rig();
  const a = createSimAdapter({ room: QUIET30, speed: 20, governor: r3.g }); opened.push(a);
  await a.open(); r3.g.arm(a.deviceKey(), { topology: simpleTopology() });
  const lad = await ladder30(a, r3);
  const errs = []; a.on('error', (e) => errs.push(e));
  r3.go(); await r3.g.pullChainAttestation();
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 30 }), { ladder: lad });
  await new Promise((res) => setTimeout(res, 120));
  r3.setFile(nogo({ reasons: ['chain-not-stopped'] }));
  const t0 = Date.now(); while (!errs.some((e) => e.code === 'chain-attestation-lost') && Date.now() - t0 < 2000) await new Promise((res) => setTimeout(res, 20));
  const lost = errs.find((e) => e.code === 'chain-attestation-lost');
  assert.ok(lost, 'stopped by the follow-up'); assert.deepEqual(lost.reasons, ['chain-not-stopped']);
  assert.equal(await pb.done, 'stopped');
  // NG-3: unknown / empty → generic (still NO-GO); NG-4: takenAt missing → null age
  assert.deepEqual([...noGoInfo({ verdict: 'NO-GO', reasons: ['made-up'] }).codes], ['chain-nogo-unknown']);
  assert.deepEqual([...noGoInfo({ verdict: 'NO-GO', reasons: [] }).codes], ['chain-nogo-unknown']);
  assert.deepEqual([...noGoInfo({ verdict: 'NO-GO', reasons: ['chain-unreadable', 'zzz'] }).codes], ['chain-unreadable', 'chain-nogo-unknown']);
  assert.equal(noGoInfo({ verdict: 'NO-GO', reasons: ['no-reference'] }).takenAt, null);
});

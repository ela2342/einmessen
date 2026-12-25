// D-068 (owner 2026-12-25, architecture §3.1/§19.4): the chain gain for SAFE-2 is the user's own per-output setup value,
// topology.outChainGainDb { [out]: dB }, stored with the topology. Present → L_max = min(cap, 10·log10(Pe/4·Z) − gain);
// absent → that output's confirmed-power drivers are refused (SG-6). No rig chain data in shipped code. Neutral fixtures.
// qe-allow-operator-attest: governor unit tests of the attestation on topology edits (never live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram } from '../../../src/engine/io/adapter.js';
import { STRICT_POLICY } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { validateTopology } from '../../../src/contracts/session.js';
import { SIM_OUTPUT, bound } from './_confirm.js';

const CTX = { outputLabel: SIM_OUTPUT.label, deviceKey: 'k', maxOutChannels: 8, sampleRate: 48000 };
const topo = (gain) => {
  const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true });
  if (gain !== undefined) t.outChainGainDb = { 0: gain };
  return bound(t, SIM_OUTPUT);
};
const gov = (t) => { const g = new SafetyGovernor({ policy: STRICT_POLICY }); g.attachOutputIdentity(() => SIM_OUTPUT); g.arm('k', { topology: t }); return g; };
const lMax = (gain) => 10 * Math.log10((7 / 4) * 3.2) - gain;

test('D-068: a confirmed-power driver without a chain gain is refused (SG-6); with the topology value its limit is min(cap, f(Pe, Z, gain))', () => {
  assert.equal(gov(topo()).driverLimitEstimate(0)?.refused, 'driver-limit-unknown-gain');
  assert.throws(() => gov(topo()).check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }), CTX), (e) => e.code === 'driver-limit-unknown-gain');
  const g = gov(topo(45));                                                // f = 7.5 − 45 = −37.5 dBFS
  assert.ok(Math.abs(g.driverLimitEstimate(0).limitDbfs - lMax(45)) < 1e-9);
  assert.throws(() => g.check(pinkProgram({ out: 0, levelDbfsRms: -36, durationS: 2 }), CTX), (e) => e.code === 'level-above-driver-limit', 'above f');
  assert.ok(g.check(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), CTX), 'below f');
  const lowGain = gov(topo(0));                                           // f above the cap → the cap decides
  assert.throws(() => lowGain.check(pinkProgram({ out: 0, levelDbfsRms: -19, durationS: 2 }), CTX), (e) => e.code === 'level-above-cap');
});

test('D-068: the field is shape-checked only (a finite number per output index), no range', () => {
  const t = simpleTopology();
  for (const v of [-100, 0, 21.5, 200]) assert.deepEqual(validateTopology({ ...t, outChainGainDb: { 0: v } }).filter((i) => i.severity === 'error'), [], String(v));
  for (const bad of [{ 0: 'x' }, { 0: NaN }, { a: 1 }, { '01': 1 }, [1], 5]) {
    const errs = validateTopology({ ...t, outChainGainDb: bad }).filter((i) => i.severity === 'error');
    assert.ok(errs.some((i) => i.code === 'field-invalid' && i.field === 'outChainGainDb'), JSON.stringify(bad));
  }
});

test('D-068 (the trim rule): a lower or newly entered chain gain disarms and ends the attestation; a higher or removed one changes nothing', () => {
  const att = (g) => g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: governor unit test
  const g = gov(topo(30)); att(g);
  g.setTopology(topo(35)); assert.equal(g.armed, true, 'higher gain: a lower power limit'); assert.ok(g.sequenceAttestation, 'attestation kept');
  g.setTopology(topo()); assert.equal(g.armed, true, 'removed: confirmed drivers refused again'); assert.ok(g.sequenceAttestation, 'attestation kept');
  g.setTopology(topo(25)); assert.equal(g.armed, false, 'newly entered after removal: a higher power limit');
  const k = gov(topo(30)); att(k);
  k.setTopology(topo(25)); assert.equal(k.armed, false, 'lower gain: a higher power limit'); assert.equal(k.sequenceAttestation, null, 'attestation ended');
  const h = gov(topo()); h.setTopology(topo(30)); assert.equal(h.armed, false, 'newly entered');
  // the structured reason for the UI (worker-ui switches on the code, not the text)
  const evs = [], m = gov(topo(30)); m.on((e) => { if (e.type === 'disarmed') evs.push(e); });
  m.setTopology(topo(25));
  assert.deepEqual({ ...evs[0].risk }, { code: 'chain-gain-lowered', out: 0, old: 30, new: 25 });
  const evs2 = [], m2 = gov(topo()); m2.on((e) => { if (e.type === 'disarmed') evs2.push(e); });
  m2.setTopology(topo(30));
  assert.deepEqual({ ...evs2[0].risk }, { code: 'chain-gain-entered', out: 0, old: null, new: 30 });
});

test('D-068 (static): no rig chain data in shipped code (no reference sha, no GO-file path); no code writes under local/', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../../src/', import.meta.url).pathname, files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|py|json)$/.test(p)) files.push(p); } };
  walk(root);
  const bad = [];
  for (const p of files) {
    const rel = p.slice(root.length), src = readFileSync(p, 'utf8');
    if (/chainReferenceSha:\s*'[0-9a-f]{64}'/.test(src)) bad.push(`${rel}: a chain reference sha`);
    if (/chain-go\.json/.test(src)) bad.push(`${rel}: a GO-file path`);
    if (/chainReferenceGainDbByOut:\s*\{\s*\d/.test(src)) bad.push(`${rel}: chain gains in code`);
    for (const line of src.split('\n')) if (/local\//.test(line) && /method:\s*['"](PUT|POST|PATCH|DELETE)|writeFile|createWritable/.test(line)) bad.push(`${rel}: writes under local/`);
  }
  assert.deepEqual(bad, []);
});

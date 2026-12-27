// QE SAFE-2 v1.63/v1.68 (AE engine-spec E-90, BUG-069; architecture §3.1 FINAL: the only trusted gain is the policy constant
// chainReferenceGainDbByOut, a GO's chainGainDbByOut is a cross-check only): input ranges + plausibility warnings (validator), the governor's
// warnings for missing/incomplete/unconfirmed power data, and 'driver-limit-below-floor'. Independent of
// tests/unit/engine/confirm.test.js. Pure Node, no device, no sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, STRICT_POLICY } from '../../src/engine/index.js';
import { bindConfirmation, validateTopology } from '../../src/contracts/session.js';
import { qeTopology } from '../lib/topology.js';
import { safe2Governor } from '../lib/attest.js';

const FS = 48000;
const ID = Object.freeze({ deviceId: 'qe-dev-safe2', label: 'Example Interface 16ch' });
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: FS };
const lMax = (pe, z, g) => 10 * Math.log10((pe / 4) * z) - g;
const code = (fn) => { try { return { code: 'ok', v: fn() }; } catch (e) { return { code: e.code ?? e.name, details: e.details, e }; } };
const pink = (out, lv) => pinkProgram({ out, levelDbfsRms: lv, durationS: 1, sampleRate: FS });

// ---- validator: ranges (field-invalid, never clamped) and plausibility (warning only)
function issuesFor(patch, way) {
  const t = qeTopology(); const d = t.drivers[0]; Object.assign(d, patch); if (way) d.way = way;
  return validateTopology(t).filter((i) => i.id === d.id && ['peMaxW', 'zMinOhm'].includes(i.field));
}
const has = (iss, c, f) => iss.some((i) => i.code === c && i.field === f);
test('v1.63 ranges: peMaxW 0.5…5000 W, zMinOhm 1.0…32.0 Ω inclusive; outside, non-finite, ≤ 0 or non-number → field-invalid (never clamped)', () => {
  for (const v of [0.5, 1, 7, 5000]) assert.ok(!has(issuesFor({ peMaxW: v }), 'field-invalid', 'peMaxW'), `peMaxW ${v} valid`);
  for (const v of [0.49, 5000.01, 0, -7, NaN, Infinity, '7']) assert.ok(has(issuesFor({ peMaxW: v }), 'field-invalid', 'peMaxW'), `peMaxW ${String(v)} invalid`);
  for (const v of [1, 3.2, 32]) assert.ok(!has(issuesFor({ zMinOhm: v }), 'field-invalid', 'zMinOhm'), `zMinOhm ${v} valid`);
  for (const v of [0.99, 32.01, 0, -4, NaN, -Infinity, '4']) assert.ok(has(issuesFor({ zMinOhm: v }), 'field-invalid', 'zMinOhm'), `zMinOhm ${String(v)} invalid`);
  // never clamped: the validator does not rewrite the value
  const t = qeTopology(); t.drivers[0].peMaxW = 9000; validateTopology(t); assert.equal(t.drivers[0].peMaxW, 9000);
  for (const v of [null, undefined]) assert.deepEqual(issuesFor({ peMaxW: v, zMinOhm: v }), [], `${v}: no power data is fine`);
});
test('v1.63 plausibility: zMin < 2 or > 16 Ω, peMax < 1 W, peMax > 2000 W on mid/high → driver-power-implausible (warning, not invalid)', () => {
  const warn = (patch, way) => has(issuesFor(patch, way), 'driver-power-implausible', Object.keys(patch)[0]);
  assert.ok(warn({ zMinOhm: 1.99 }) && warn({ zMinOhm: 16.01 }) && warn({ zMinOhm: 1 }) && warn({ zMinOhm: 32 }), 'zMin outside 2…16');
  assert.ok(!warn({ zMinOhm: 2 }) && !warn({ zMinOhm: 16 }) && !warn({ zMinOhm: 3.2 }), 'zMin 2…16 inclusive: no warning');
  assert.ok(warn({ peMaxW: 0.99 }) && warn({ peMaxW: 0.5 }) && !warn({ peMaxW: 1 }), 'peMax < 1 W');
  for (const way of ['mid', 'high']) { assert.ok(warn({ peMaxW: 2000.01 }, way), `${way} > 2000`); assert.ok(!warn({ peMaxW: 2000 }, way), `${way} 2000`); }
  for (const way of ['low', 'full', 'sub']) assert.ok(!warn({ peMaxW: 4000 }, way), `${way} 4000 W: plausible`);
  const iss = issuesFor({ zMinOhm: 1.5 });
  assert.ok(iss.every((i) => i.code !== 'field-invalid'), 'implausible but in range: not invalid');
  assert.equal(validateTopology(Object.assign(qeTopology(), {})).some((i) => i.code === 'driver-power-implausible'), false, 'no power data: no warning');
});

// ---- governor: a driver on out 0 (way full, so no protection HP needed) with optional power data; the trusted gain is the
// policy constant (test policy via tests/lib/attest.js safe2Governor); out 1 has no power data
function gov({ pe, z, confirm = true, gain = 22.56, ref, goGain, edit } = {}) {
  const g = safe2Governor(ref !== undefined ? ref : { 0: gain, 1: gain }, { goGain });
  g.attachOutputIdentity(() => ID);
  const t = qeTopology(); const d = t.drivers[0];
  if (pe !== undefined) d.peMaxW = pe;
  if (z !== undefined) d.zMinOhm = z;
  if (confirm && pe !== undefined && z !== undefined) d.peMaxConfirmed = bindConfirmation({ identity: ID, driver: d, kind: 'power' });
  if (edit) edit(d);
  g.arm('k', { topology: t });
  return { g, t };
}
const warnings = (r) => (r.v?.warnings ?? []).map((w) => w.code ?? w);
async function at(g, lv, out = 0) { if (lv > STRICT_POLICY.attestationAboveDbfsRms) await g.pullChainAttestation(); return code(() => g.check(pink(out, lv), CTX)); }

test('v1.63 warnings: none without power values; only one value, unconfirmed, or a void binding → driver-limit-unconfirmed (cap only)', async () => {
  for (const lv of [-50, -34]) {
    const r = await at(gov().g, lv);
    assert.equal(r.code, 'ok'); assert.deepEqual(warnings(r), [], `no power data at ${lv}: no warning`);
  }
  const cases = {
    'peMaxW only': { pe: 7 }, 'zMinOhm only': { z: 3.2 }, 'both, unconfirmed': { pe: 7, z: 3.2, confirm: false },
    'void binding (zMin edited after confirming)': { pe: 7, z: 3.2, edit: (d) => { d.zMinOhm = 6; } },
    'legacy true': { pe: 7, z: 3.2, confirm: false, edit: (d) => { d.peMaxConfirmed = true; } },
  };
  for (const [name, o] of Object.entries(cases)) {
    const r = await at(gov({ ...o, gain: 60 }).g, -20);   // reference gain 60: if the values counted, −20 (even the floor) would be refused
    assert.equal(r.code, 'ok', `${name}: the cap alone decides (${r.code})`);
    assert.ok(warnings(r).includes('driver-limit-unconfirmed'), `${name}: warning (${JSON.stringify(warnings(r))})`);
  }
});

test('§3.1 FINAL: the reference constant limits EVERY level (also ≤ −35, no GO involved); exact boundary', async () => {
  // gain 57 → L_max = 7.48 − 57 = −49.52: −50 plays, −49.5 is refused even though it needs no GO
  const lim = lMax(7, 3.2, 57);
  const { g } = gov({ pe: 7, z: 3.2, gain: 57 });
  assert.equal(code(() => g.check(pink(0, -50), CTX)).code, 'ok', `−50 ≤ L_max ${lim.toFixed(2)}`);
  const r = code(() => g.check(pink(0, -49.5), CTX));
  assert.equal(r.code, 'level-above-driver-limit', `−49.5 > L_max, no GO needed for the refusal (${r.code})`);
  if (r.details) { assert.equal(r.details.out, 0); assert.ok(Math.abs(r.details.limitDbfs - lim) < 1e-6); }
  assert.equal(code(() => g.check(pink(0, lim), CTX)).code, 'ok', 'exactly at L_max');
  assert.equal(code(() => g.check(pink(0, lim + 0.01), CTX)).code, 'level-above-driver-limit', 'L_max + 0.01');
  assert.equal(code(() => g.check(pink(1, -36), CTX)).code, 'ok', 'out 1 (no power data): cap only');
  // the owner tops at the AE's policy value (+24.54 at 6.15 V): L_max −17.06 > the −20 cap → −20 plays, no warning
  const ok = await at(gov({ pe: 7, z: 3.2, gain: 24.54 }).g, -20);
  assert.equal(ok.code, 'ok'); assert.deepEqual(warnings(ok), []);
  // (two drivers on one output can't arm: validateTopology refuses 'duplicate-output', so the per-output min is one driver)
});

test('v1.63 floor: L_max < −50 → driver-limit-below-floor at every level (stateless); exactly −50 → the normal limit', async () => {
  const { g } = gov({ pe: 7, z: 3.2, gain: 60 });
  for (const lv of [-50, -45, -36]) {
    const r = code(() => g.check(pink(0, lv), CTX));
    assert.equal(r.code, 'driver-limit-below-floor', `${lv} at reference gain 60 (L_max ${lMax(7, 3.2, 60).toFixed(2)})`);
    if (r.details) { assert.equal(r.details.out, 0); assert.ok(Math.abs(r.details.limitDbfs - lMax(7, 3.2, 60)) < 1e-6, `limitDbfs ${r.details.limitDbfs}`); }
  }
  assert.equal((await at(g, -34)).code, 'driver-limit-below-floor', 'and above −35 with a GO');
  assert.equal(code(() => g.check(pink(1, -50), CTX)).code, 'ok', 'out 1 (no power data) is not affected');
  const gEdge = 10 * Math.log10((7 / 4) * 3.2) + 50;
  assert.equal(code(() => gov({ pe: 7, z: 3.2, gain: gEdge }).g.check(pink(0, -50), CTX)).code, 'ok', 'L_max exactly −50: −50 plays');
  assert.equal(code(() => gov({ pe: 7, z: 3.2, gain: gEdge + 0.01 }).g.check(pink(0, -50), CTX)).code, 'driver-limit-below-floor', 'L_max −50.01');
  // a plain re-arm (same output, same data) changes nothing: the limit is recomputed from the constant
  const r2 = gov({ pe: 7, z: 3.2, gain: 60 });
  r2.g.disarm('test'); r2.g.arm('k', { topology: r2.t });
  assert.equal(code(() => r2.g.check(pink(0, -50), CTX)).code, 'driver-limit-below-floor', 're-armed: still refused');
});

test('SG-3/SG-6: no valid reference gain → a driver with CONFIRMED power data is refused at every level; unconfirmed / no data unaffected', async () => {
  const refs = { 'constant null': null, 'out 0 missing': { 1: 22.56 }, NaN: { 0: NaN }, Infinity: { 0: Infinity }, string: { 0: '22.56' },
    'implausibly high (1000)': { 0: 1000 }, 'implausibly low (−100)': { 0: -100 } };
  for (const [name, ref] of Object.entries(refs)) {
    const { g } = gov({ pe: 7, z: 3.2, ref });
    for (const lv of [-50, -36]) assert.equal(code(() => g.check(pink(0, lv), CTX)).code, 'driver-limit-unknown-gain', `${name} at ${lv}`);
    assert.equal((await at(g, -34)).code, 'driver-limit-unknown-gain', `${name} above −35`);
    assert.equal(code(() => g.check(pink(1, -50), CTX)).code, 'ok', `${name}: out 1 without power data plays`);
    const u = code(() => gov({ pe: 7, z: 3.2, ref, confirm: false }).g.check(pink(0, -50), CTX));
    assert.equal(u.code, 'ok', `${name}: unconfirmed data → cap only`);
    assert.ok(warnings(u).includes('driver-limit-unconfirmed'), `${name}: with the warning`);
  }
  const d = gov({ pe: 7, z: 3.2, ref: null }).g.driverLimitEstimate(0);
  assert.equal(d?.refused, 'driver-limit-unknown-gain', `display: ${JSON.stringify(d)}`);
});

test('§3.1 FINAL cross-check: a GO gain above the constant, or not a plausible number → NO-GO; lower or absent → the constant decides', async () => {
  const startAbove35 = async (goGain) => { const { g } = gov({ pe: 7, z: 3.2, gain: 24.54, goGain }); return at(g, -30); };
  for (const [name, gg] of [['above the constant', { 0: 24.6 }], ['NaN', { 0: NaN }], ['a string', { 0: '20' }], ['implausible 500', { 0: 500 }], ['not an object', [24]]]) {
    const r = await startAbove35(gg);
    assert.equal(r.code, 'chain-attestation-required', `${name}: the GO is refused (${r.code})`);
  }
  for (const [name, gg] of [['equal', { 0: 24.54 }], ['absent', undefined], ['lower (does not lift anything)', { 0: 0 }]]) {
    const r = await startAbove35(gg);
    assert.equal(r.code, 'ok', `${name}: −30 below L_max −17.06 plays (${r.code})`);
  }
  // a lower GO gain never raises the limit: at reference 57 (L_max −49.5), a GO claiming 0 dB does not let −40 play
  const { g } = gov({ pe: 7, z: 3.2, gain: 57, goGain: { 0: 0 } });
  await g.pullChainAttestation();
  assert.equal(code(() => g.check(pink(0, -40), CTX)).code, 'level-above-driver-limit', 'the GO gain is not a source');
});

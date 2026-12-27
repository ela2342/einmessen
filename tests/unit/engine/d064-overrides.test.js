// D-064 (owner 2026-12-26; architecture §16/§18.3): the two operator overrides, engine side. Pinned: without an override
// every limit is what it was (cap −20, black-box −35, peak bound −5.9 dBFS); 'level-cap' raises the cap everywhere it is read
// and the gate's −3 dBFS becomes the binding peak; 'black-box-cap' raises BB-1's −35 up to the effective cap; SAFE-2, the
// confirmed level and the gate still bind; a grant needs silence and no agent session; it ends on a device change, close()
// and End (also while playing); every result records it. Neutral fixtures; governor/sim only.
// qe-allow-operator-attest: governor unit tests of the cap above −35 need the sequence attestation (never live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, peakBoundDbfs, PEAK_LIMIT_DBFS, CREST_LIMIT_DB, OUTPUT_PEAK_CEILING_DBFS } from '../../../src/engine/io/adapter.js';
import { STRICT_POLICY, createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { blackBoxTopology, BLACK_BOX_CAP_DBFS } from '../../../src/contracts/session.js';
import { OVERRIDE_RULES, validateOverrideGrant } from '../../../src/contracts/overrides.js';
import { channelPeriod } from '../../../src/engine/stimulus.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SIM_OUTPUT, bound } from './_confirm.js';

const CTX = { outputLabel: SIM_OUTPUT.label, deviceKey: 'k', maxOutChannels: 8, sampleRate: 48000 };
const gov = (topology = simpleTopology(), policy = STRICT_POLICY) => {
  const g = new SafetyGovernor({ policy }); g.attachOutputIdentity(() => SIM_OUTPUT); g.arm('k', { topology: bound(topology, SIM_OUTPUT) });
  return g;
};
// any refusal ends the sequence attestation (sequence-attest.test.js), so each check here gets its own, as one owner start would
const attest = (g, out = 0) => g.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [out] } });   // qe-allow-operator-attest: governor unit test (above −35)
const check = (g, prog, out = 0) => { attest(g, out); return g.check(prog, CTX); };
const code = (g, lv, out = 0) => { try { check(g, pinkProgram({ out, levelDbfsRms: lv, durationS: 2 }), out); return 'ok'; } catch (e) { return e.code; } };
// the pink unit's own crest (dB) on out 0, so a level can be placed with its real peak just above or below a bound
const crestOf = (out = 0) => { const p = channelPeriod({ seed: 4242 + 17 * out, L: 65536, fs: 48000, bandHz: [16, 21000], levelDbfsRms: 0, version: 1, hpHz: null }).period;
  let pk = 0, s = 0; for (const v of p) { pk = Math.max(pk, Math.abs(v)); s += v * v; } return 20 * Math.log10(pk / Math.sqrt(s / p.length)); };

test('D-064: without an override every limit is what it was — cap −20, black-box −35, peak bound −5.9 dBFS; no overrides recorded', () => {
  const g = gov();
  assert.equal(g.effectiveCapDbfs(), -20); assert.equal(g.capDbfsRms, -20); assert.equal(g.policy.capDbfsRms, -20);
  assert.deepEqual([...g.activeOverrides()], []);
  assert.equal(code(g, -20), 'ok'); assert.equal(code(g, -19.9), 'level-above-cap');
  // the peak bound: min(cap + 14.1, −3, declared + 14.1) ≡ the old min(cap + 14.1, −5.9, declared + 14.1) for every cap ≤ −20
  for (const cap of [-20, -30, -35]) for (let d = -60; d <= cap; d += 0.5)
    assert.equal(peakBoundDbfs(cap, d), Math.min(cap + 14.1, PEAK_LIMIT_DBFS, d + CREST_LIMIT_DB), `cap ${cap}, declared ${d}`);
  assert.ok(Math.abs(PEAK_LIMIT_DBFS - -5.9) < 1e-9);
  const bb = gov(blackBoxTopology([0]));
  assert.equal(bb.outputCapDbfs(0), BLACK_BOX_CAP_DBFS); assert.equal(code(bb, -35), 'ok'); assert.equal(code(bb, -34.9), 'black-box-cap');
  const c = check(g, pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 2 }));
  assert.deepEqual([...c.overrides], []); assert.equal(c.capDbfsRms, -20);
});

test('D-064 level-cap −15: a −16 dBFS program passes the cap; −14 is above it; a real peak above −3 dBFS is refused (peak); SAFE-2 still binds', () => {
  const g = gov();
  const e = g.grantOverride('level-cap', { value: -15 });
  assert.equal(e.rule, 'level-cap'); assert.equal(e.kind, 'raise-to'); assert.equal(e.value, -15); assert.ok(typeof e.grantedAt === 'string');
  assert.equal(g.effectiveCapDbfs(), -15); assert.equal(g.policy.capDbfsRms, -20, 'the policy object never changes');
  // pink's crest is ≈ 10.5–14 dB (E-12a): at −16 … −15 its real peak can already reach the gate's −3 (§16.2's plain fact), so the
  // cap is shown below that, and the peak bound separately
  const lv = Math.min(-16, OUTPUT_PEAK_CEILING_DBFS - crestOf() - 0.3);
  assert.ok(lv > -20, `a level above the policy cap (${lv.toFixed(2)})`);
  assert.equal(code(g, lv), 'ok'); assert.equal(code(g, -14.9), 'level-above-cap');
  // the gate's −3 dBFS is the binding peak: a cap of −1 accepts the value, a program whose real peak is above −3 is refused
  const g2 = gov(); g2.grantOverride('level-cap', { value: -1 });
  const cr = crestOf(), above = OUTPUT_PEAK_CEILING_DBFS - cr + 0.3, below = OUTPUT_PEAK_CEILING_DBFS - cr - 0.3;
  assert.equal(code(g2, above), 'peak', `peak ${(above + cr).toFixed(2)} dBFS > −3`);
  assert.equal(code(g2, below), 'ok', `peak ${(below + cr).toFixed(2)} dBFS < −3`);
  const chk = check(g2, pinkProgram({ out: 0, levelDbfsRms: below, durationS: 2 }));
  assert.ok(chk.expectedPeak <= Math.pow(10, OUTPUT_PEAK_CEILING_DBFS / 20) + 1e-12, 'the gate\'s own ceiling stays −3 dBFS');
  assert.deepEqual(chk.overrides.map((o) => [o.rule, o.value]), [['level-cap', -1]]); assert.equal(chk.capDbfsRms, -1);
  // SAFE-2: a confirmed driver keeps its power limit under level-cap
  const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true }); t.outChainGainDb = { 0: 25 };   // L_max ≈ −17.5
  const gs = gov(t); gs.grantOverride('level-cap', { value: -10 });
  assert.equal(code(gs, -16), 'level-above-driver-limit');
  // buildPlan takes the effective cap (a convenience check; the governor re-checks with its own)
  assert.throws(() => buildPlan({ channels: [{ out: 0, kind: 'main' }], levelDbfsRms: -16 }), (er) => er.code === 'level-above-cap');
  assert.doesNotThrow(() => buildPlan({ channels: [{ out: 0, kind: 'main' }], levelDbfsRms: -16 }, { capDbfsRms: g.effectiveCapDbfs() }));
});

test('D-064 black-box-cap −25 on an undescribed output: plays to −25, above → black-box-cap; never above the effective cap', () => {
  const g = gov(blackBoxTopology([0]));
  assert.throws(() => g.grantOverride('black-box-cap', { value: -15 }), (e) => e.code === 'override-invalid', 'above the effective cap −20');
  g.grantOverride('black-box-cap', { value: -25 });
  assert.equal(g.outputCapDbfs(0), -25); assert.equal(code(g, -25), 'ok'); assert.equal(code(g, -24.9), 'black-box-cap');
  // with level-cap −10 the black-box value may go to −10; ending level-cap ends a black-box-cap above the policy cap
  g.grantOverride('level-cap', { value: -10 }); g.grantOverride('black-box-cap', { value: -12 });
  const lv = Math.min(-12, OUTPUT_PEAK_CEILING_DBFS - crestOf() - 0.3);   // below the gate's peak (crest ≈ 12 dB)
  assert.equal(g.outputCapDbfs(0), -12); assert.ok(lv > -20); assert.equal(code(g, lv), 'ok'); assert.equal(code(g, -11.9), 'black-box-cap');
  g.endOverride('level-cap');
  assert.deepEqual(g.activeOverrides().map((o) => o.rule), [], 'black-box-cap −12 > −20 ended with level-cap');
  assert.equal(g.outputCapDbfs(0), BLACK_BOX_CAP_DBFS);
});

test('D-064 the contract: only the two rules, raise-to above the limit they replace, at most 0 dBFS / the effective cap', () => {
  assert.deepEqual(Object.keys(OVERRIDE_RULES), ['level-cap', 'black-box-cap']);
  const L = { policyCapDbfs: -20, effectiveCapDbfs: -20 };
  for (const [rule, value, ok] of [['level-cap', -15, true], ['level-cap', -20, false], ['level-cap', 0, true], ['level-cap', 0.1, false], ['level-cap', NaN, false],
    ['black-box-cap', -25, true], ['black-box-cap', -35, false], ['black-box-cap', -19, false], ['watchdog', -10, false], ['toString', -10, false]])
    assert.equal(validateOverrideGrant(rule, { value }, L).ok, ok, `${rule} ${value}`);
  const g = gov();
  assert.throws(() => g.grantOverride('level-cap', { value: '−10' }), (e) => e.code === 'override-invalid');
  assert.throws(() => g.grantOverride('nope', { value: -10 }), (e) => e.code === 'override-unknown');
  assert.equal(Object.isFrozen(g), true, 'the governor is frozen: the registry is a #private field, written only by grantOverride');
});

test('D-064 scope: refused while playing and in an agent session; ends on a device change, close() and End (End also while playing); events', async () => {
  const governor = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  const a = createSimAdapter({ room: 'ideal', speed: 20, governor });
  await a.open(); governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const evs = []; governor.on((e) => { if (String(e.type).startsWith('override-')) evs.push([e.type, e.rule, e.reason ?? null]); });
  try {
    governor.grantOverride('level-cap', { value: -18 });
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }));
    assert.throws(() => governor.grantOverride('level-cap', { value: -16 }), (e) => e.code === 'override-playing');
    assert.equal(governor.endOverride('level-cap'), true, 'End works while playing');
    pb.stop?.(); await pb.done;
    governor.grantOverride('level-cap', { value: -18 });
    governor.arm('another-device', { topology: simpleTopology() });
    assert.deepEqual([...governor.activeOverrides()], [], 'a device change ends it');
    governor.arm(a.deviceKey(), { topology: simpleTopology() });
    governor.grantOverride('level-cap', { value: -18 });
    const prev = globalThis.location;
    globalThis.location = { search: '?audio=sim&agent=1' };
    try { assert.throws(() => governor.grantOverride('level-cap', { value: -16 }), (e) => e.code === 'override-agent'); }
    finally { if (prev === undefined) delete globalThis.location; else globalThis.location = prev; }
  } finally { await a.close(); }
  assert.deepEqual([...governor.activeOverrides()], [], 'close() ends it');
  assert.deepEqual(evs, [['override-granted', 'level-cap', null], ['override-ended', 'level-cap', 'ended'], ['override-granted', 'level-cap', null],
    ['override-ended', 'level-cap', 'device-changed'], ['override-granted', 'level-cap', null], ['override-ended', 'level-cap', 'close']]);
});

test('D-064 level-cap −15 in the sim: the ladder confirms above −20; the measurement at that level records the override and the effective cap; above the confirmed level it is still refused', async () => {
  const { runLevelLadder, ladderSummary } = await import('../../../src/engine/ladder.js');
  const { runMeasurement } = await import('../../../src/engine/measure.js');
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const client = createEngineClient({ mode: 'inline' });
  // a quiet chain (−46 dB path, −80 dBFS room): at −18 the margin stays below the +30 dB early stop, so the top decides
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.005, filters: [{ type: 'hp', fHz: 60 }] } } };
  const governor = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  const a = createSimAdapter({ room, speed: 50, governor });
  await a.open(); governor.arm(a.deviceKey(), { topology: simpleTopology() });
  try {
    governor.grantOverride('level-cap', { value: -15 });
    governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: the owner's one attestation, engine sim test
    const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -18, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }, { capDbfsRms: -15 }).channels });
    assert.ok(r.ok, `${r.code} ${r.message}`);
    const conf = ladderSummary(r.handle).channels[0].confirmedDbfs;
    assert.ok(conf > -20 + 1e-9, `the ladder confirmed ${conf} dBFS, above the policy cap −20`);
    assert.deepEqual(r.overrides.map((o) => [o.rule, o.value]), [['level-cap', -15]], 'the ladder result records it');
    const plan = buildPlan({ channels: [{ out: 0, kind: 'main' }], blocks: 1, levelDbfsRms: conf }, { capDbfsRms: governor.effectiveCapDbfs() });
    const m = await runMeasurement({ adapter: a, client, plan, ladder: r.handle, interim: false });
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    assert.deepEqual(m.analysis.overrides.map((o) => [o.rule, o.kind, o.value]), [['level-cap', 'raise-to', -15]]);
    assert.equal(m.analysis.stimulus.capDbfsRms, -15, 'the measurement records the effective cap');
    const higher = buildPlan({ channels: [{ out: 0, kind: 'main' }], blocks: 1, levelDbfsRms: conf + 1 }, { capDbfsRms: -15 });   // still below the peak bound
    await assert.rejects(runMeasurement({ adapter: a, client, plan: higher, ladder: r.handle, interim: false }), (e) => { assert.equal(e.code, 'level-above-confirmed', `${e.code}: ${e.message}`); return true; });
  } finally { await a.close(); }
});

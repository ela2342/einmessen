// E4 (part): SafetyPolicy strict default + unlock parsing (reject as a whole), buildPlan reject-not-clamp (U2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRICT_POLICY, parseSafetyUnlock, createSafetyPolicy, isPolicy, loadSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { buildPlan } from '../../../src/engine/plan.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];

test('strict policy is the default and frozen', async () => {
  assert.equal(STRICT_POLICY.capDbfsRms, -20);                         // D-056 / E-90
  assert.deepEqual([...STRICT_POLICY.channels], Array.from({ length: 32 }, (_, i) => i), 'D-068: every output a device offers');
  assert.deepEqual([...STRICT_POLICY.signalTypes], ['pink', 'multinoise']);
  assert.ok(!('outputLabelPatterns' in STRICT_POLICY), 'D-068: no device-name rule');
  assert.deepEqual([...createSafetyPolicy({ capDbfsRms: -30 }).channels], [0, 1, 2], 'test policies: outputs 1–3 unless given');
  assert.throws(() => { 'use strict'; STRICT_POLICY.capDbfsRms = 0; });
  assert.equal((await loadSafetyPolicy()).policy, STRICT_POLICY, 'Node: always strict');
});

test('D-058 SAFE-1: the unlock path is removed — any unlock text (levels, labels, channels, valid or not) is refused whole; the strict profile is the only deployable policy', async () => {
  for (const t of ['{"capDbfsRms": -30}', '{"capDbfsRms": -40}', '{"channels": [0,1,2,3]}', '{"outputLabels": ["USBStreamer"]}', 'not json', '{}'])
    assert.throws(() => parseSafetyUnlock(t), (e) => e.code === 'unlock-invalid', t);
  const lp = await loadSafetyPolicy();
  assert.equal(lp.policy, STRICT_POLICY); assert.equal(lp.unlockFileIgnored, false);
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../../src/engine/io/safety-policy.js', import.meta.url), 'utf8');
  const load = src.slice(src.indexOf('export async function loadSafetyPolicy'), src.indexOf('export function programmeInputAllowed'));
  assert.ok(load.length > 100 && load.includes('HEAD'), 'the slice is the function');
  assert.match(load, /method: 'HEAD'/, 'only checks existence');
  assert.doesNotMatch(load, /\.text\(\)|\.json\(\)|JSON\.parse|fromLimits|parseSafetyUnlock/, 'never reads or applies the file');
  // the QE's test factory stays (never deployable)
  const p = createSafetyPolicy({ capDbfsRms: -30, channels: [0, 1, 2, 3] });
  assert.equal(p.capDbfsRms, -30); assert.ok(isPolicy(p));
  for (const k of ['outputLabels', 'requiredMaxChannelCount']) assert.throws(() => createSafetyPolicy({ [k]: k === 'outputLabels' ? ['X'] : 16 }), (e) => e.code === 'test-policy-invalid', `${k}: gone (D-068)`);
  assert.throws(() => createSafetyPolicy({ capDbfsRms: -19 }), (e) => e.code === 'test-policy-invalid');
  assert.equal(createSafetyPolicy(), STRICT_POLICY);
  assert.throws(() => buildPlan({ channels: chans }, { policy: { ...STRICT_POLICY, capDbfsRms: 0 } }), (e) => e.code === 'invalid-policy');
});

test('U2 buildPlan: above the cap → SafetyError level-above-cap {requested, cap}, never clamped; trim counts; channels', () => {
  assert.throws(() => buildPlan({ channels: chans, levelDbfsRms: -10 }), (e) => e.code === 'level-above-cap' && e.details.requested === -10 && e.details.cap === -20);
  assert.throws(() => buildPlan({ channels: chans, levelDbfsRms: -19.99 }), (e) => e.code === 'level-above-cap');
  assert.equal(buildPlan({ channels: chans }).levelDbfsRms, -35, 'the default plan level stays −35 (E-90)');
  assert.equal(buildPlan({ channels: chans, levelDbfsRms: -40 }).levelDbfsRms, -40);
  assert.throws(() => buildPlan({ channels: [{ out: 0 }, { out: 32 }] }), (e) => e.code === 'channel-not-allowed');
  assert.throws(() => buildPlan({ channels: [{ out: 0 }, { out: 3 }] }, { policy: createSafetyPolicy({ capDbfsRms: -20 }) }), (e) => e.code === 'channel-not-allowed', 'a test policy: outputs 1–3');
  const owner = createSafetyPolicy({ capDbfsRms: -30 });
  assert.equal(buildPlan({ channels: chans, levelDbfsRms: -30 }, { policy: owner }).levelDbfsRms, -30);
  assert.throws(() => buildPlan({ channels: chans, levelDbfsRms: -29 }, { policy: owner }), (e) => e.code === 'level-above-cap');
  assert.equal(buildPlan({ channels: [{ out: 0, trimDb: -6 }] }).channels[0].trimDb, -6);
});

test('post-roll rule: max(1.5 s, latency + 0.5 s); 4 channels → M = 8 rows 1,2,4,7', () => {
  assert.equal(buildPlan({ channels: chans }, { latencyS: 0.6 }).tPostrollS, 1.5);
  assert.equal(buildPlan({ channels: chans }, { latencyS: 1.8 }).tPostrollS, 2.3);
  const p4 = buildPlan({ channels: [...chans, { out: 3 }] }, { policy: createSafetyPolicy({ channels: [0, 1, 2, 3] }) });
  assert.equal(p4.hadamardOrder, 8); assert.deepEqual(p4.hadamardRows, [1, 2, 4, 7]);
});

test('BUG-009: the only optional request is the unlock probe; its path is exported for console whitelists', async () => {
  const { SAFETY_UNLOCK_PATH } = await import('../../../src/engine/io/safety-policy.js');
  assert.equal(SAFETY_UNLOCK_PATH, '/local/safety-unlock.json');
  assert.equal(new URL('../../../local/safety-unlock.json', 'http://127.0.0.1:8765/src/engine/io/safety-policy.js').pathname, SAFETY_UNLOCK_PATH);
});

test('governor.describePolicy / allowedOutputs (architecture §11.2): display-only views of the strict policy', async () => {
  const { SafetyGovernor } = await import('../../../src/engine/io/adapter.js');
  const g = new SafetyGovernor();
  const d = g.describePolicy();
  assert.ok(Object.isFrozen(d) && Object.isFrozen(d.channels));
  assert.equal(d.kind, 'strict'); assert.equal(d.capDbfsRms, -20); assert.equal(d.channels.length, 32);
  assert.ok(!('outputLabelRule' in d), 'D-068: no device-name rule to show');
  assert.throws(() => { d.channels.push(5); });
  const a = g.allowedOutputs({ outputLabel: 'Any Interface', maxOutChannels: 16 });
  assert.equal(Object.keys(a).length, 16); for (let o = 0; o < 16; o++) assert.deepEqual(a[o], { allowed: true }, `out ${o + 1}`);
  assert.deepEqual(g.allowedOutputs({ outputLabel: 'Speakers', maxOutChannels: 2 }), { 0: { allowed: true }, 1: { allowed: true } }, 'D-068: any device, any count');
  const t = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20 }) }).allowedOutputs({ outputLabel: 'X', maxOutChannels: 8 });
  assert.equal(t[3].allowed, false); assert.match(t[3].reason, /outside/, 'a policy with fewer outputs still says why');
});

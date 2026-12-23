// E4 (part): SafetyPolicy strict default + unlock parsing (reject as a whole), buildPlan reject-not-clamp (U2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRICT_POLICY, parseSafetyUnlock, createSafetyPolicy, isPolicy, outputLabelAllowed, loadSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { buildPlan } from '../../../src/engine/plan.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];

test('strict policy is the default and frozen', async () => {
  assert.equal(STRICT_POLICY.capDbfsRms, -35);
  assert.deepEqual([...STRICT_POLICY.channels], [0, 1, 2]);
  assert.deepEqual([...STRICT_POLICY.signalTypes], ['pink', 'multinoise']);
  assert.ok(outputLabelAllowed(STRICT_POLICY, 'BlackHole 16ch'));
  assert.ok(!outputLabelAllowed(STRICT_POLICY, 'MacBook Pro Speakers'));
  assert.ok(!outputLabelAllowed(STRICT_POLICY, 'USBStreamer BlackHole'));
  assert.throws(() => { 'use strict'; STRICT_POLICY.capDbfsRms = 0; });
  assert.equal((await loadSafetyPolicy()).policy, STRICT_POLICY, 'Node: always strict');
});

test('unlock text: valid → owner policy; above −30, unparseable, unknown key, bad field → rejected as a whole', () => {
  const p = createSafetyPolicy(parseSafetyUnlock('{"capDbfsRms": -30, "channels": [0,1,2,3], "outputLabels": ["USBStreamer"]}'));
  assert.equal(p.kind, 'owner-unlock'); assert.equal(p.capDbfsRms, -30); assert.ok(isPolicy(p));
  assert.ok(outputLabelAllowed(p, 'USBStreamer') && !outputLabelAllowed(p, 'USBStreamer 2'));
  for (const t of ['{"capDbfsRms": -29.9}', '{"capDbfsRms": 0, "channels": [0]}', 'not json', '[]', '{"cap": -35}',
                   '{"channels": []}', '{"signalTypes": ["sine"]}', '{"capDbfsRms": "loud"}', '{"outputLabels": [""]}'])
    assert.throws(() => parseSafetyUnlock(t), (e) => e.code === 'unlock-invalid', t);
  assert.equal(createSafetyPolicy(), STRICT_POLICY);
  assert.throws(() => buildPlan({ channels: chans }, { policy: { ...STRICT_POLICY, capDbfsRms: 0 } }), (e) => e.code === 'invalid-policy');
});

test('U2 buildPlan: above the cap → SafetyError level-above-cap {requested, cap}, never clamped; trim counts; channels', () => {
  assert.throws(() => buildPlan({ channels: chans, levelDbfsRms: -20 }), (e) => e.code === 'level-above-cap' && e.details.requested === -20 && e.details.cap === -35);
  assert.throws(() => buildPlan({ channels: chans, levelDbfsRms: -34.99 }), (e) => e.code === 'level-above-cap');
  assert.equal(buildPlan({ channels: chans, levelDbfsRms: -40 }).levelDbfsRms, -40);
  assert.throws(() => buildPlan({ channels: [{ out: 0 }, { out: 3 }] }), (e) => e.code === 'channel-not-allowed');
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

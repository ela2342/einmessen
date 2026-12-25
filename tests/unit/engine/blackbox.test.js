// D-065 / AD §92: black-box outputs (no speaker description). BB-1: capped at ≤ −35 dBFS RMS ('black-box-cap'), an empty
// selection can't arm ('no-outputs-selected'), describing an output later disarms (risk increase). BB-2 (E-97 v1.98): the
// ladder's HF-only check — a bare tweeter → 'hf-only-output' at the first present checks; a full-range speaker passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';
import { blackBoxTopology, BLACK_BOX_CAP_DBFS } from '../../../src/contracts/session.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { quietRoom } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' });
const open = async (room) => {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room, speed: 50, governor });
  await a.open();
  return { a, governor };
};

test('BB-1: blackBoxTopology shape; −35 cap per black-box output; empty selection refused; a description later disarms', async () => {
  const t = blackBoxTopology([{ out: 0, name: 'Main L' }, 2, 2]);
  assert.deepEqual(t.drivers.map((d) => [d.id, d.out, d.way, d.blackBox, d.protectionHpHz]), [['drv-1', 0, 'full', true, null], ['drv-3', 2, 'full', true, null]]);
  assert.deepEqual(t.routes, [{ input: 'in-1', driver: 'drv-1', gainDb: 0 }, { input: 'in-3', driver: 'drv-3', gainDb: 0 }]);
  const { a, governor } = await open('ideal');
  try {
    assert.throws(() => governor.arm(a.deviceKey(), { topology: blackBoxTopology([]) }), (e) => e.code === 'no-outputs-selected');
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([0]) });
    assert.equal(governor.isBlackBoxOutput(0), true);
    assert.equal(governor.outputCapDbfs(0), BLACK_BOX_CAP_DBFS);
    const ctx = { outputLabel: a.openInfo.outputLabel, deviceKey: a.deviceKey(), maxOutChannels: a.openInfo.maxOutChannels, sampleRate: 48000 };
    assert.doesNotThrow(() => governor.check(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1 }), ctx));
    // a describing topology for the same output lifts the cap → a risk increase → disarm
    const r = governor.setTopology(simpleTopology([{ out: 0, kind: 'main' }]));
    assert.equal(r.disarmed, true, JSON.stringify(r));
    assert.equal(governor.isBlackBoxOutput(0), false);
  } finally { await a.close(); }
});

test('BB-1: a ladder on a black-box output tops out at −35 (asked −30), never plays above it', async () => {
  const { a, governor } = await open(quietRoom(SIM_ROOMS.default));
  try {
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([0]) });
    let top = -Infinity;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, levelDbfsRms: -30,
      onRamp: (r) => { top = Math.max(top, r.levelDbfs); } });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    assert.ok(lad.channels[0].confirmedDbfs <= -35 + 1e-9 && top <= -35 + 0.01, `confirmed ${lad.channels[0].confirmedDbfs}, top ${top}`);
    assert.equal(lad.channels[0].hfCheck, 'passed', 'a full-range speaker passes the HF-only check');
  } finally { await a.close(); }
});

test("BB-2 (E-97): a bare tweeter (HP 1.5 kHz) on a black-box output → 'hf-only-output' at ≤ −45 dBFS", async () => {
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 1500 }, { type: 'hp', fHz: 1500 }] } } };
  const { a, governor } = await open(room);
  try {
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([0]) });
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'hf-only-output', `${lad.code} ${lad.message}`);
    assert.ok(lad.levelDbfs <= -45, `stopped at ${lad.levelDbfs}`);
  } finally { await a.close(); }
});

test('BB-2: a dead black-box output → ladder-no-signal at −35, unchanged', async () => {
  const { a, governor } = await open({ noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {} });
  try {
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([0]) });
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, levelDbfsRms: -35 });
    assert.equal(lad.code, 'ladder-no-signal', lad.message);
  } finally { await a.close(); }
});

test('BB-1: above −35 on a black-box output is refused with black-box-cap even with a fresh operator attestation', async () => {
  const { a, governor } = await open('ideal');
  try {
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([0]) });
    governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: governor-only unit test, isolates BB-1 from the attestation rule
    const ctx = { outputLabel: a.openInfo.outputLabel, deviceKey: a.deviceKey(), maxOutChannels: a.openInfo.maxOutChannels, sampleRate: 48000 };
    assert.throws(() => governor.check(pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 1 }), ctx), (e) => e.code === 'black-box-cap');
  } finally { await a.close(); }
});

test('BB-3 (AD §97): bare full-range drivers WITHOUT a described marker are black-box (−35), with the marker or a confirmed protection described', async () => {
  const { topologyDescribed } = await import('../../../src/contracts/session.js');
  const bare = simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }], { described: false });
  assert.deepEqual(topologyDescribed(bare), { 0: false, 1: false });
  // AD §108 BB3-1: a WHOLE-TOPOLOGY marker (e.g. a stray field from an import) never lifts anything; the marker is per driver
  assert.deepEqual(topologyDescribed({ ...bare, described: { at: '2026-12-24T20:00:00Z', by: 'editor' } }), { 0: false, 1: false }, 'a whole-topology marker is ignored');
  const mark = { at: '2026-12-24T20:00:00Z', by: 'editor' };
  assert.deepEqual(topologyDescribed({ ...bare, drivers: [{ ...bare.drivers[0], described: mark }, bare.drivers[1]] }), { 0: true, 1: false }, 'per output: only the marked one');
  assert.deepEqual(topologyDescribed({ ...bare, drivers: bare.drivers.map((d) => ({ ...d, described: { at: 'nope', by: 'editor' } })) }), { 0: false, 1: false }, 'a malformed marker never describes');
  // BB3-2: a completed description — every driver on the output marked, typed, and protected where the rule needs it
  const two = { ...bare, drivers: [{ ...bare.drivers[0], described: mark }, { ...bare.drivers[1], out: 0, described: undefined }] };
  assert.equal(topologyDescribed(two)[0], false, 'one unmarked driver on the output keeps it black-box');
  const hp = { ...bare, drivers: [{ ...bare.drivers[0], described: mark, protectionHpHz: 300 }, bare.drivers[1]] };
  assert.equal(topologyDescribed(hp)[0], false, 'a protection HP without its confirmation is no completed description');
  const noWay = { ...bare, drivers: [{ ...bare.drivers[0], described: mark, way: undefined }, bare.drivers[1]] };
  assert.equal(topologyDescribed(noWay)[0], false, 'a driver without an explicit way is no completed description');
  const { topologyDescribedDetail } = await import('../../../src/contracts/session.js');
  assert.deepEqual(topologyDescribedDetail(hp)[0].missing, [{ driverId: 'drv-0', what: 'protection-hp' }]);
  assert.deepEqual(topologyDescribedDetail(noWay)[0].missing.map((m) => m.what), ['way']);
  assert.deepEqual(topologyDescribedDetail(bare)[1], { described: false, missing: [{ driverId: 'drv-1', what: 'marker' }] });
  const { a, governor } = await open('ideal');
  try {
    governor.arm(a.deviceKey(), { topology: bare });
    assert.equal(governor.isBlackBoxOutput(0), true, 'no marker, no confirmation → black-box');
    assert.equal(governor.outputCapDbfs(1), BLACK_BOX_CAP_DBFS);
    governor.attestChain({ source: 'operator', verdict: 'GO', scope: { outs: [0] } });   // qe-allow-operator-attest: governor-only unit test, isolates BB-3 from the attestation rule
    const ctx = { outputLabel: a.openInfo.outputLabel, deviceKey: a.deviceKey(), maxOutChannels: a.openInfo.maxOutChannels, sampleRate: 48000 };
    assert.throws(() => governor.check(pinkProgram({ out: 0, levelDbfsRms: -30, durationS: 1 }), ctx), (e) => e.code === 'black-box-cap');
    // an owner-confirmed protection (IC-2 bound to this output) describes that output even without the marker
    const { ownerRigTopology } = await import('../../lib/topology.js');
    const t = ownerRigTopology({ identity: a.outputIdentity() }); delete t.described; t.drivers.forEach((x) => { delete x.described; });
    const d = topologyDescribed(t, a.outputIdentity());
    assert.equal(d[0], true); assert.equal(d[1], true);
  } finally { await a.close(); }
});

test("D-065 kind hint: a black-box 'sub' channel keeps way 'sub' (the ladder's sub band + identity rule), no HF-only check, confirms", async () => {
  const t = blackBoxTopology([{ out: 2, kind: 'sub' }]);
  assert.equal(t.drivers[0].way, 'sub'); assert.equal(t.speakers[0].kind, 'sub'); assert.equal(t.drivers[0].blackBox, true);
  const { a, governor } = await open(quietRoom(SIM_ROOMS.default));
  try {
    governor.arm(a.deviceKey(), { topology: t });
    assert.equal(governor.isBlackBoxOutput(2), true);
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }] }).channels.filter((c) => c.out === 2), levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    assert.equal(lad.channels[2].hfCheck, undefined, 'no HF-only check on a sub channel');
  } finally { await a.close(); }
});

test("AD §103 SB-1: a tweeter-like response (HP 2 kHz) on a black-box output marked 'sub' → unexpected-speaker at ≤ −45, never at −35", async () => {
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 2: { delayMs: 10, gain: 1, filters: [{ type: 'hp', fHz: 2000 }, { type: 'hp', fHz: 2000 }] } } };
  const { a, governor } = await open(room);
  try {
    governor.arm(a.deviceKey(), { topology: blackBoxTopology([{ out: 0 }, { out: 2, kind: 'sub' }]) });
    let top = -Infinity;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }] }).channels.filter((c) => c.out === 2), levelDbfsRms: -35,
      onRamp: (r) => { top = Math.max(top, r.levelDbfs); } });
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'unexpected-speaker', `${lad.code} ${lad.message}`);
    assert.ok(lad.levelDbfs <= -45 && top <= -45, `stopped at ${lad.levelDbfs}, highest ${top}`);
  } finally { await a.close(); }
});

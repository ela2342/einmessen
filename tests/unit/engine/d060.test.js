// D-060 / engine-spec E-70e step 1 (team-lead partial scope, AE/AD quick OK pending): the ladder works when its start is
// below the room noise — no onset / slope judgement before coherent presence (Z ≥ 15 dB in 2 consecutive checks), the
// no-signal stop at −35, coherent slope/onset with the SNR tolerance e(Z) once present. Sim (no audio).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder, coherentErrDb, LADDER_NO_SIGNAL_DBFS, PRESENCE_CONSECUTIVE } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';

const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
// the live case (QE report 2026-12-24): LF-dominated room noise modulated 15 dB at 2 Hz (p90−p10 ≫ 6 dB → noisy-room),
// our speaker far below it in broadband terms at −50
const room = (gain, o = {}) => ({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -60, color: 'pink', modHz: 2, depthDb: 15, seed: 7 },
  channels: gain > 0 ? { 0: { delayMs: 10, gain, filters: [{ type: 'hp', fHz: 60 }] } } : {}, ...o });
async function run(r, { top = -20 } = {}) {
  const a = createSimAdapter({ room: r, speed: 20, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const plays = []; a.on('playing', (e) => { if (e.playing) plays.push(e); });
  const res = await runLevelLadder({ adapter: a, client, levelDbfsRms: top, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
  return { a, res, plays };
}
const FALSE = ['sudden-onset', 'ladder-nonlinear'];

test('E-70e constants: e(Z) per the AE table (for the full E-70e); presence needs 2 consecutive checks; no-signal at −35; judged from m ≥ +10', async () => {
  const { COHERENT_JUDGE_MIN_M_DB } = await import('../../../src/engine/ladder.js'); assert.equal(COHERENT_JUDGE_MIN_M_DB, 10);
  for (const [z, e] of [[15, 3.7], [20, 2.3], [25, 1.35], [30, 0.8], [40, 0.26]]) assert.ok(Math.abs(coherentErrDb(z) - e) < 0.06, `e(${z}) ${coherentErrDb(z)}`);
  assert.equal(PRESENCE_CONSECUTIVE, 2); assert.equal(LADDER_NO_SIGNAL_DBFS, -35);
});

test('D-060 live case (L1-like): a speaker far below the noisy room at −50 ramps to −20 — no false onset/nonlinear stop, presence recorded, coherent margin', async () => {
  const { res } = await run(room(0.03));
  assert.ok(res.ok, `${res.code} ${res.message}`);
  const c = res.channels[0];
  assert.equal(c.confirmedDbfs, -20);
  assert.ok(Number.isFinite(c.presenceAtDb), 'presence level recorded');
  assert.ok(c.marginDb > 10 && c.marginDb < 20, `coherent margin ${c.marginDb}`);
  assert.ok(res.warnings.includes('noisy-room'));
});

test('D-060: quieter speakers in the same room — never a false onset/nonlinear stop; an honest chain-too-quiet (coherent margin) instead', async () => {
  for (const g of [0.003, 0.006, 0.01]) {
    const { res } = await run(room(g));
    assert.ok(!FALSE.includes(res.code), `gain ${g}: ${res.code} ${res.message}`);
    assert.ok(res.ok || ['chain-too-quiet', 'noisy-room', 'ladder-no-signal'].includes(res.code), `gain ${g}: ${res.code}`);   // honest outcomes (no-signal: not detectable by −35)
    if (res.code === 'chain-too-quiet') assert.ok(res.channels[0].marginDb > -60 && res.channels[0].marginDb < 10, `margin ${res.channels[0].marginDb}`);
  }
});

test('D-060 dead path / presence false positive: no speaker in the noisy room → ladder-no-signal at −35 (window end, +0.7), never earlier, never an onset', async () => {
  const { res, a } = await run(room(0));
  assert.equal(res.code, 'ladder-no-signal', `${res.code} ${res.message}`);
  assert.ok(res.levelDbfs >= -35.01 && res.levelDbfs <= -34.3, `at ${res.levelDbfs}`);
  const pb = a.lastPlayback, lvAt = (f) => -20 + 20 * Math.log10(Math.max(a.outputGainAt(f), 1e-12));
  assert.ok(lvAt(pb.stopFrame) <= -35 + 0.7 + 0.3, `played up to ${lvAt(pb.stopFrame).toFixed(2)} at STOP`);
});

test('D-060: a real nonlinearity after presence is still caught (coherent slope ±2 dB, judged once m ≥ +10 — AE)', async () => {
  for (const above of [-40, -30]) {
    const { res } = await run(room(0.03, { expander: { aboveDbfs: above, dbPerDb: 4 } }));
    assert.equal(res.code, 'ladder-nonlinear', `expander above ${above}: ${res.code} ${res.message}`);
    assert.ok(res.levelDbfs < -21, `caught at ${res.levelDbfs} (before the top)`);
  }
});

test('D-060 / EE-1 scope: the governor has no E-70e code; the watchdog only gained the adapter-gated (c) suspension (no ladder state in it)', () => {
  const src = (p) => readFileSync(new URL(`../../../src/engine/${p}`, import.meta.url), 'utf8');
  assert.doesNotMatch(src('io/adapter.js'), /E-70e|isPresent|presRun|suspendRelative/, 'governor');
  for (const f of ['io/watchdog.js', 'io/gate-core.js', 'io/gate-worklet.js']) assert.doesNotMatch(src(f), /isPresent|presRun|bandPresence/, f);
  assert.match(src('io/watchdog.js'), /suspendRelative\(on\)/);
});

// AD §68 (ii): an amp waking from standby, and a +12 dB chain step while present, still stop (sim hooks standby / gainStep)
test('D-060 / AD §68 L3a: an amp in standby until −45 that wakes with m ≈ +15 → sudden-onset (emergence rule) or a watchdog stop — never confirmed', async () => {
  const quietRoomNoisy = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }], standby: { belowDbfs: -45 } } } };
  for (const r of [quietRoomNoisy, room(0.8, {})]) {   // m at the wake-up ≈ +11 (quiet room) / ≈ +13 (noisy room); below +10 is EE-3 (accepted)
    if (r !== quietRoomNoisy) r.channels[0].standby = { belowDbfs: -45 };
    const { res } = await run(r);
    assert.equal(res.code, 'sudden-onset', `${res.code} ${res.message}`);
    assert.ok(!res.handle);
  }
});

test('D-060 / AD §68 L3b: a +12 dB chain-gain step while present → stopped (coherent onset/slope or the watchdog) — never confirmed', async () => {
  for (const r of [{ driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }], gainStep: { atS: 20, db: 12 } } } },
                   room(0.3, {})]) {
    if (!r.channels[0].gainStep) r.channels[0].gainStep = { atS: 20, db: 12 };
    const { res } = await run(r);
    assert.ok(['sudden-onset', 'ladder-nonlinear', 'watchdog-tripped'].includes(res.code), `${res.code} ${res.message}`);
    assert.ok(!res.handle);
  }
});

test('D-060 / AD §70: L3b in a quiet room — a chain step while present (Z ≥ 25) → +12 dB: sudden-onset (the watchdog (c) is the faster detector); +9 dB (below (c)): stopped by the coherent rules (onset or slope)', async () => {
  for (const [db, codes, how] of [[12, ['sudden-onset', 'ladder-nonlinear'], /coherent|watchdog/], [9, ['sudden-onset', 'ladder-nonlinear'], /coherent/]]) {   // EE-1: (c) waits for m ≥ +10, so the coherent rules often come first (AD §70: any stop)
    const r = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }], gainStep: { atS: 20, db } } } };
    const { res } = await run(r);
    assert.ok(codes.includes(res.code), `+${db}: ${res.code} ${res.message}`);
    assert.match(res.message, how, `+${db}: ${res.message}`);
    assert.ok(!res.handle);
  }
});

test('D-060 (AE, run 3): a room NOT flagged noisy (stationary noise), speaker below it at −50 → no false onset/nonlinear stop; the coherent path judges', async () => {
  for (const g of [0.003, 0.01, 0.03]) {
    const r = { driftPpm: 8, noise: { rmsDbfs: -66, color: 'pink', seed: 11 }, channels: { 0: { delayMs: 9, gain: g, filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } } } };
    const { res } = await run(r);
    assert.ok(!(res.warnings ?? []).includes('noisy-room'), 'stationary: not flagged noisy');
    assert.ok(!FALSE.includes(res.code), `gain ${g}: ${res.code} ${res.message}`);
    assert.ok(res.ok || ['chain-too-quiet', 'ladder-no-signal'].includes(res.code), `gain ${g}: ${res.code}`);
    if (res.ok) assert.notEqual(res.channels[0].slopeCheck, 'energy');
  }
});

test('AE v1.78/v1.79: the owner case (QE live room) → confirmed at −20 with the low-margin warning and max blocks; a sub confirms in a clean room (4 s window); band-relative Z thresholds', async () => {
  // the QE's live-room calibration (tests/sim/d060-live1224-qe.test.js LIVE_1224), restated here (no cross-tier import)
  const LIVE_1224 = { driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 },
    channels: { 0: { delayMs: 9.0, gain: Math.pow(10, -46 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } } } };
  {
    const { res } = await run(LIVE_1224);
    assert.ok(res.ok, `${res.code} ${res.message}`);
    const c = res.channels[0];
    assert.equal(c.confirmedDbfs, -20); assert.ok(c.zDb >= 25 && c.slopePassed && c.identityPassed);
    assert.equal(c.lowMargin.severity, 'warning'); assert.equal(c.lowMargin.blocks, 10); assert.equal(c.lowMargin.blocksCapped, true);
    assert.ok(res.warnings.includes('low-margin'));
  }
  const a = createSimAdapter({ room: 'default', speed: 200 }); opened.push(a); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }] }).channels });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.deepEqual({ ...r.channels[0].zThresholds, pgDb: Math.round(r.channels[0].zThresholds.pgDb) }, { slope: 20, confirm: 25, pgDb: 40 });
  assert.equal(r.channels[2].zThresholds.slope, 16.5); assert.equal(Math.round(r.channels[2].zThresholds.pgDb), 25);
});

test('AE v1.80: the sub in the default room at −26 dB path gain (Z ≈ 19.5 at 4 s) → confirmed; a sub in standby until −45 waking at m ≈ +15 → sudden-onset (emergence, 4 s window)', async () => {
  const { ROOMS } = await import('../../../src/engine/io/sim-room.js');
  const { quietRoom } = await import('./_ladder.js');
  const q = quietRoom(ROOMS.default);
  const a = createSimAdapter({ room: q, speed: 200 }); opened.push(a); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const chans = buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 2, kind: 'sub' }] }).channels.filter((c) => c.out === 2);
  const r = await runLevelLadder({ adapter: a, client, channels: chans });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.ok(r.channels[2].zDb >= 16.5 && r.channels[2].zDb < 25, `sub Z ${r.channels[2].zDb}`);
  const ws = { ...q, channels: { ...q.channels, 2: { ...q.channels[2], gain: q.channels[2].gain * 4, standby: { belowDbfs: -45 } } } };
  const b = createSimAdapter({ room: ws, speed: 200 }); opened.push(b); await b.open(); b.governor.arm(b.deviceKey(), { topology: simpleTopology() });
  const w = await runLevelLadder({ adapter: b, client, channels: chans });
  assert.ok(['sudden-onset', 'watchdog-tripped'].includes(w.code), `${w.code} ${w.message}`);
});

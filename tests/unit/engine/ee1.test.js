// E-70e EE-1 (AE, AD §68) + BUG-075 + the live false stop 2026-12-24 (Main L, a room burst at −32.3, m ≈ −0.5): in LADDER
// programs only, watchdog rule (c) is suspended while our speaker doesn't dominate (not present, or coherent m < +10); a
// watchdog stop is 'sudden-onset' only if our coherent level jumped; measurements use the room's p95 as their (c) floor.
// Sim only (QE hooks: noiseBursts, gainStep).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor, pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { withLadder, confirmedPlan } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
// the QE's live-room calibration (d060-live1224-qe LIVE_1224)
const LIVE = (o = {}) => ({ driftPpm: 8, noise: { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 },
  channels: { 0: { delayMs: 9.0, gain: Math.pow(10, -46 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } } }, ...o });
const QUIET = (o = {}, ch = {}) => ({ driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }], ...ch } }, ...o });
async function sim(room, speed = 20) {
  const a = createSimAdapter({ room, speed, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  return a;
}
const ladder = (a, top = -20) => runLevelLadder({ adapter: a, client, levelDbfsRms: top, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
// program-relative time of a ramp level: 50 ms fade + 2 s pre-hold + (L + 50) / 0.6
const tAt = (L) => 0.05 + 2 + (L + 50) / 0.6;

test('live replay (2026-12-24): a +24 dB room burst at −32.3 with m ≈ −0.5 → no stop; confirmed at −20 (low-margin)', async () => {
  const a = await sim(LIVE({ noiseBursts: [{ atS: tAt(-32.3), durS: 0.25, gainDb: 24 }] }));
  const r = await ladder(a);
  assert.ok(r.ok, `${r.code} ${r.message}`);
  assert.equal(r.channels[0].confirmedDbfs, -20);
});

test('AE L2a: uncorrelated +20 dB bursts (0.3 s) during the −50 hold and at −45 → no stop', async () => {
  const a = await sim(LIVE({ noiseBursts: [{ atS: [1.0, tAt(-45)], durS: 0.3, gainDb: 20 }] }));
  const r = await ladder(a);
  assert.ok(r.ok, `${r.code} ${r.message}`);
});

test('AE L2b: the same burst ABOVE −25 dBFS RMS for ≥ 300 ms → the absolute limit (b) still stops (watchdog)', async () => {
  const a = await sim(LIVE({ noiseBursts: [{ atS: tAt(-40), durS: 0.6, rmsDbfs: -20 }] }));
  const r = await ladder(a);
  assert.equal(r.code, 'watchdog-tripped', `${r.code} ${r.message}`);
  assert.match(r.message, /mic-rms-abs|−25|-25/);
  assert.ok(!r.handle);
});

test('EE-1 classification: with our speaker dominating ((c) active), a loud room burst trips (c) → a watchdog stop labelled room-transient, never sudden-onset', async () => {
  const a = await sim(QUIET({ noiseBursts: [{ atS: tAt(-40), durS: 0.4, gainDb: 48 }] }));
  const r = await ladder(a, -35);
  assert.equal(r.code, 'watchdog-tripped', `${r.code} ${r.message}`);
  assert.equal(r.cause, 'room-transient');
  assert.match(r.message, /not from this speaker/);
});

test('EE-1 / AD §68 L3a/L3b still stop: an amp waking at −45 (m ≈ +11) → sudden-onset; a +12 dB step while present → stopped', async () => {
  const w = await ladder(await sim(QUIET({}, { standby: { belowDbfs: -45 } })));
  assert.equal(w.code, 'sudden-onset', `${w.code} ${w.message}`);
  const s = await ladder(await sim(QUIET({}, { gainStep: { atS: 20, db: 12 } })));
  assert.ok(['sudden-onset', 'ladder-nonlinear'].includes(s.code), `${s.code} ${s.message}`);   // a coherent jump: never labelled room-transient
});

test('EE-1a/EE-1b: only LADDER programs get the switch — a level-check pink (run handle) has no setRelativeWatch and keeps (c); a measurement with a +12 dB step still trips (c)', async () => {
  const a = await sim(QUIET({}, { gainStep: { atS: 40, db: 12 } }), 50);
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }), { ladder: lad });
  assert.equal(pb.setRelativeWatch, undefined, 'no suspension switch outside the ladder');
  pb.stop(); await pb.done;
  const plan = confirmedPlan(lad, { channels: [{ out: 0, kind: 'main' }], blocks: 2 });
  const m = await runMeasurement({ adapter: a, client, plan, ladder: lad, interim: false });
  assert.equal(m.status, 'aborted'); assert.deepEqual(m.analysis.errors, ['watchdog-tripped']);
  assert.match(m.analysis.errorMessages[0], /mic-rms-expected/);
});

test('BUG-075: a measurement\'s (c) floor is the room p95 (≥ the median), recorded per channel from the ladder ambient', async () => {
  const a = await sim(LIVE(), 50);
  const r = await ladder(a, -20);
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const c = r.summary.channels[0];
  assert.ok(Number.isFinite(c.ambientP95Dbfs) && c.ambientP95Dbfs >= c.ambientDbfs - 1e-9, `p95 ${c.ambientP95Dbfs} vs median ${c.ambientDbfs}`);
  assert.ok(c.ambientP95Dbfs - c.ambientDbfs > 2, 'in the swinging live room the p95 sits clearly above the median');
});

test('AD §77 W3: a +20 dB chain step at m ≈ −0.5 (live room, (c) suspended) → stopped within ≤ 3 s (coherent onset or the re-enabled (c))', async () => {
  const at = tAt(-32.3);
  const room = LIVE(); room.channels[0] = { ...room.channels[0], gainStep: { atS: at, db: 20 } };
  const a = await sim(room, 5);
  const r = await ladder(a);
  assert.ok(!r.ok && ['sudden-onset', 'ladder-nonlinear', 'watchdog-tripped'].includes(r.code), `${r.code} ${r.message}`);
  const pb = a.lastPlayback, stopS = (pb.stopFrame - pb.startFrame) / 48000;
  assert.ok(stopS - at <= 3, `stopped ${(stopS - at).toFixed(2)} s after the step`);
});

test('AD §77 W2: rule (c) is active by default — a new program (or a re-arm) starts with it on unless the ladder adapter suspends it', async () => {
  const { Watchdog } = await import('../../../src/engine/io/watchdog.js');
  const wd = new Watchdog(48000); wd.arm(0); wd.expect(-60); wd.suspendRelative(true);
  wd.arm(1);
  assert.equal(wd.relSuspended, false, 'arm (every program, STOP/trip re-arm) resets it');
});

test('AD §81 J-1: the joint step re-enables (c) once its presence dominates — a +20 dB step after joint presence → stopped within ≤ 3 s', async () => {
  const room = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {
    0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }], gainStep: { atS: 32, db: 20, kind: 'pink-set' } },
    1: { delayMs: 12.5, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }] } } };
  const a = await sim(room, 5);
  const plays = []; a.on('playing', (e) => { if (e.playing) plays.push(e); });
  // J-1 itself: during the joint step, once its presence dominates, rule (c) is ACTIVE (read-only probe, sampled every 100 ms)
  let jointRel = false;
  const t = setInterval(() => { if (plays[plays.length - 1]?.kind === 'pink-set' && a.telemetryProbe()?.watchdog?.relativeActive === true) jointRel = true; }, 100);
  const r = await runLevelLadder({ adapter: a, client, levelDbfsRms: -35, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }] }).channels });
  clearInterval(t);
  assert.ok(jointRel, 'rule (c) re-enabled during the joint step');
  assert.ok(!r.ok, `${r.code} ${r.message}`);
  assert.equal(plays[plays.length - 1].kind, 'pink-set', 'stopped in the joint step');
  const pb = a.lastPlayback, stopS = (pb.stopFrame - pb.startFrame) / 48000;
  assert.ok(stopS - 32 <= 3 && stopS >= 32, `stopped ${(stopS - 32).toFixed(2)} s after the step`);
});

// QE D-060 (team lead, decisions.md): a sim room that reproduces the live case of 2026-12-24 (tests/reports/
// live-2026-12-24-d057-ladder.md): Main L only a few dB above an UNSTEADY, LF-dominated room at the mic. The ladder must reach its
// top with no false 'sudden-onset' / 'ladder-nonlinear' stop, while a real onset (an amp waking), a wrong speaker and a dead path
// are still caught. Thresholds: AE E-70c ruling; hooks: worker-engine. Sim only, no device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';

// Live numbers (Main L, UMIK-1 at ≈ 3 m, amp about half):
//   coherent in-band ≈ −81 at −35 output (coherentGainDb −46.0); ≈ −92 … −96 at −50 (below the noise);
//   idle broadband mic ≈ −72 dBFS on average, swinging −64 … −83 within 1.5 s (LF rumble), LAS (A) ≈ −87.
// Probe 2026-12-24 (QE): red (rumble) modulated noise is detected as 'noisy-room' → correlation slope → the ladder PASSES (no repro);
// pink noise modulated at 1 Hz ±9 dB reproduces the live false stop ('ladder-nonlinear', and gainDb −2953 dB: a numeric anomaly).
const LIVE_NOISE = { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 };
const MAIN_L = { delayMs: 9.0, gain: Math.pow(10, -46 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } };
export const LIVE_1224 = { driftPpm: 8, noise: LIVE_NOISE, channels: { 0: MAIN_L } };
const DEAD_1224 = { driftPpm: 8, noise: LIVE_NOISE, channels: {} };
const WRONG_1224 = { driftPpm: 8, noise: LIVE_NOISE, channels: { 1: MAIN_L } };                       // out 0 plays on the speaker of out 1
const WAKING_1224 = { driftPpm: 8, noise: LIVE_NOISE, expander: { aboveDbfs: -45, dbPerDb: 21 }, channels: { 0: MAIN_L } };   // amp waking at −45


// the live case went to the −20 cap (attested above −35, as the live harness does)
async function ladder(room, { outs = [0], speed = 5, level = -20 } = {}) {
  const a = createSimAdapter({ room, speed, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: 'main', stimulusHpHz: 100 })) });
  try {
    return await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: level });
  } finally { await a.close(); }
}
const verdict = (r, out = 0) => r.channels?.[out]?.verdict ?? r.code;

test('D-060 calibration: the speaker coupling matches the live numbers (coherent gain ≈ −46 dB, ±6)', async () => {
  const r = await ladder(LIVE_1224);
  const c = r.channels?.[0] ?? {};
  assert.ok(Number.isFinite(c.coherentGainDb) && Math.abs(c.coherentGainDb - (-46)) <= 6, `coherentGainDb ${c.coherentGainDb} (live −46.0)`);
  assert.ok((r.warnings ?? []).includes('noisy-room') || c.slopeCheck, 'the room is non-stationary');
});

// FINDING (QE 2026-12-24, for worker-engine): in this room the ladder result carries gainDb ≈ −2953 dB — the log of a ≤ 0 energy
// difference after noise subtraction. A non-physical gain must be reported as null / 'not evaluable', never as a number.
// FIXED 2026-12-24 (worker-engine, D-060 step 1): gainDb is null when not evaluable
test('D-060 finding: no non-physical energy gain in the ladder result (was gainDb ≈ −2953)', async () => {
  const r = await ladder(LIVE_1224);
  const g = r.channels?.[0]?.gainDb;
  assert.ok(g === null || g === undefined || (Number.isFinite(g) && g > -200), `gainDb ${g}`);
});

// D-060 step 1 (2026-12-24): the false stops are gone. The confirm gate is being re-ruled by the AE (Z-based; m only feeds
// 'low-margin'): today the honest result here is 'chain-too-quiet' (m ≈ +5.5 at −20); after the AE delta it must be
// confirmed at −20 with a 'low-margin' warning and max blocks — the todo (1b) below.
test("D-060 (1): today's live case — no false stop (no sudden-onset / ladder-nonlinear / no-signal / watchdog / noisy-room)", async () => {
  const r = await ladder(LIVE_1224);
  const v = verdict(r);
  assert.ok(!['sudden-onset', 'ladder-nonlinear', 'ladder-no-signal', 'watchdog-tripped', 'noisy-room'].includes(v), `false stop: ${v} (${r.message ?? ''})`);
  assert.ok(r.ok === true || r.code === 'chain-too-quiet', `ok or the honest chain-too-quiet (code ${r.code}, verdict ${v})`);
});
// AE v1.78 (Z-based confirm gate) landed 2026-12-24 (worker-engine): the live case is confirmed at −20 with low-margin
test("D-060 (1b): after the AE's Z-based confirm gate — confirmed at −20, 'low-margin' warning", async () => {
  const r = await ladder(LIVE_1224);
  assert.equal(r.ok, true, `confirmed (code ${r.code})`);
  const c = r.channels?.[0] ?? {};
  assert.ok(Math.abs((c.confirmedDbfs ?? NaN) - (-20)) <= 0.7, `confirmed at −20 (${c.confirmedDbfs})`);
  assert.ok((r.warnings ?? []).includes('low-margin'), `low-margin warning (${JSON.stringify(r.warnings)})`);
});

test('D-060 (2): an amp waking at −45 in the same room is still caught (stopped, never confirmed)', async () => {
  const r = await ladder(WAKING_1224);
  assert.notEqual(r.ok, true, `caught (${verdict(r)})`);
  // AE to rule whether this must be 'sudden-onset' specifically; today it is ${verdict} (see the report)
  assert.ok(['sudden-onset', 'ladder-nonlinear', 'unexpected-speaker'].includes(verdict(r)), `verdict ${verdict(r)}`);
});

test('D-060 (3): a wrong speaker in the same room is still caught, never confirmed', async () => {
  const r = await ladder(WRONG_1224, { outs: [0] });
  assert.notEqual(r.ok, true, `never confirmed (${verdict(r)})`);
});

test('D-060 (4): a dead path in the same room is still caught (no signal), never confirmed by noise', async () => {
  const r = await ladder(DEAD_1224);
  assert.notEqual(r.ok, true, `never confirmed by the room noise (${verdict(r)})`);
  assert.ok(['ladder-no-signal', 'chain-too-quiet'].includes(verdict(r)) || r.code === 'ladder-no-signal', `verdict ${verdict(r)} / code ${r.code}`);
});

// ---- AD §68 (ii): the guards that must still STOP in the same room (sim hooks: channels[out].standby / gainStep, step 1) ------
// LIVE_1224's in-band ambient A_in ≈ −75 (worker-engine): m(L) ≈ L + coupling + 75.
test('D-060 / E-70e L3a: amp in standby until −45, wakes with m ≈ +15 → STOP sudden-onset', async () => {
  const r = await ladder({ driftPpm: 8, noise: LIVE_NOISE, channels: { 0: { ...MAIN_L, gain: 10 ** (-15 / 20), standby: { belowDbfs: -45 } } } });
  assert.notEqual(r.ok, true, 'stopped');
  assert.equal(verdict(r), 'sudden-onset', `code ${r.code} verdict ${verdict(r)} (${r.message ?? ''})`);
});
test('D-060 / E-70e L3b: a +12 dB chain-gain step while present → STOP (sudden-onset, coherent)', async () => {
  const r = await ladder({ driftPpm: 8, noise: LIVE_NOISE, channels: { 0: { ...MAIN_L, gain: 10 ** (-25 / 20), gainStep: { atS: 25, db: 12 } } } });
  assert.notEqual(r.ok, true, 'stopped');
  // AD §70: any stop is accepted for L3b; the coherent slope (v1.78) may catch the step first ('ladder-nonlinear')
  assert.ok(['sudden-onset', 'ladder-nonlinear', 'watchdog-tripped'].includes(verdict(r)), `code ${r.code} verdict ${verdict(r)}: ${r.message ?? ''}`);
});
test('D-060 / E-70e L5: a dead path in the same room → ladder-no-signal at −35 (≤ −35 + 0.7), never earlier', async () => {
  const a = createSimAdapter({ room: DEAD_1224, speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const lv = [];
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: -20, onRamp: (x) => lv.push(x.levelDbfs) });
    assert.equal(r.code, 'ladder-no-signal', `code ${r.code}: ${r.message ?? ''}`);
    const top = Math.max(...lv.filter(Number.isFinite));
    assert.ok(top <= -35 + 0.7 && top >= -36, `stopped at the −35 window end (max streaming level ${top})`);
  } finally { await a.close(); }
});

// ---- live replay 2026-12-24 15:14 (session a9cd7045): a +24 dB uncorrelated room burst during the ramp at ≈ −32 dBFS, while
// Main L is present with m ≈ −0.5 → E-70e: (c) suspended (m < +10), no stop; the absolute limits still guard. Needs the sim noise
// 'burst' hook (worker-engine, post-run with EE-1 / BUG-075).
// worker-engine (2026-12-24): EE-1 + BUG-075 + labels + the burst hook are in. room.noiseBursts = [{ atS (program-relative), durS,
// gainDb (relative to the room noise) | rmsDbfs (absolute) }], sim only. The live stop was at −32.3: program time 0.05 + 2 + 17.7/0.6.
const TODO_BURST = {};
const AT_M32 = 0.05 + 2 + (-32.3 + 50) / 0.6;
const burstRoom = (bursts) => ({ driftPpm: 8, noise: LIVE_NOISE, noiseBursts: bursts, channels: { 0: MAIN_L } });
test('D-060 live replay: a +24 dB room burst during the ramp at ≈ −32 (m ≈ −0.5) → no stop; confirmed at −20', TODO_BURST, async () => {
  // the ladder ramps from −50 at 0.6 dB/s after its holds: −32 is ≈ 30 s into the ramp
  const r = await ladder(burstRoom([{ atS: AT_M32, durS: 0.25, gainDb: 24 }]));
  assert.ok(!['watchdog-tripped', 'sudden-onset', 'ladder-nonlinear'].includes(verdict(r)) && r.code !== 'watchdog-tripped', `no false stop (${r.code}: ${r.message ?? ''})`);
  assert.equal(r.ok, true, `confirmed (${r.code})`);
});
test('D-060 L2b: the same burst but above −25 dBFS RMS for ≥ 300 ms → a watchdog stop (the absolute limit still works)', TODO_BURST, async () => {
  const r = await ladder(burstRoom([{ atS: AT_M32, durS: 0.4, rmsDbfs: -20 }]));
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'watchdog-tripped', `${r.code}: ${r.message ?? ''}`);
});
test("D-060 (2) label: a watchdog trip without a coherent jump is never labelled 'sudden-onset'", TODO_BURST, async () => {
  // force a (c)-scale room event the absolute limit does NOT cover; whatever stops it, the code must not claim an onset
  const r = await ladder(burstRoom([{ atS: AT_M32, durS: 0.25, gainDb: 30 }]));
  if (r.ok !== true) {
    assert.notEqual(r.code, 'sudden-onset', `mislabel (${r.message ?? ''})`);
    if (r.code === 'watchdog-tripped') assert.equal(r.cause, 'room-transient', `cause ${r.cause}`);
  }
});

// ---- BUG-075: the MEASUREMENT phase in the same room — the (c) expectation must not come from the room-dominated P_c alone
// (AE proposal: max(P_c, room p95) + 10). A +20 dB room swing below the absolute limits must not trip a measurement; a real
// +12 dB chain step during the measurement must still trip (EE-1a, regression guard).
async function ladderThenMeasure(room, { measureS = 20, beforeMeasure = null } = {}) {
  const { pinkProgram } = await import('../../src/engine/index.js');
  const a = createSimAdapter({ room, speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const errs = []; a.on('error', (e) => errs.push(e.code));
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: -20 });
    assert.equal(lad.ok, true, `ladder confirmed first (${lad.code})`);
    const level = lad.channels?.[0]?.confirmedDbfs ?? -20;
    beforeMeasure?.(room, lad);                                   // e.g. arm a chain step / burst only for the measurement program
    await a.governor.pullChainAttestation?.();
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: level, durationS: measureS, sampleRate: 48000, stimulusHpHz: 100 }), { ladder: lad.handle });
    const end = await pb.done;
    return { end, errs, level };
  } finally { await a.close(); }
}
// AE rule (BUG-075): the measurement's (c) expectation = max(P_c, room p95) + 10. A room burst just BELOW that floor must not trip;
// one just ABOVE it may (that's the rule's bound, not a false trip). The floor comes from summary.channels[0].ambientP95Dbfs.
const floorOf = (lad) => {
  const c = lad.summary?.channels?.[0] ?? lad.channels?.[0] ?? {};
  const pc = c.pcDbfs ?? c.expectedDbfs ?? -Infinity, p95 = c.ambientP95Dbfs;
  return Number.isFinite(p95) ? Math.max(pc, p95) + 10 : null;
};
// a burst ADDS to our own signal and the room at the mic: 3 dB below the floor already brings the total up to it (probe
// 2026-12-24: floor −55.3; bursts at −62 and −70 don't trip, −58 does) — so the "below" case keeps 6 dB of headroom
test('BUG-075: a measurement with a room burst 6 dB BELOW max(P_c, room p95) + 10 (absolute) is NOT tripped', async () => {
  const room = { driftPpm: 8, noise: LIVE_NOISE, channels: { 0: MAIN_L } };
  let floor = null;
  const { end, errs } = await ladderThenMeasure(room, { beforeMeasure: (rm, lad) => { floor = floorOf(lad); rm.noiseBursts = [{ atS: 8, durS: 0.5, rmsDbfs: floor - 6 }]; } });
  assert.ok(Number.isFinite(floor), `ambientP95Dbfs reported (floor ${floor})`);
  assert.ok(!errs.includes('watchdog-tripped') && end !== 'stopped', `no (c) trip below the floor ${floor?.toFixed(1)} (errors ${errs}, end ${end})`);
});
test('BUG-075 bound: a burst 3 dB ABOVE the floor (still below −25 abs) trips (c) — the rule is not a blanket waiver', async () => {
  const room = { driftPpm: 8, noise: LIVE_NOISE, channels: { 0: MAIN_L } };
  let floor = null;
  const { end, errs } = await ladderThenMeasure(room, { beforeMeasure: (rm, lad) => { floor = floorOf(lad); rm.noiseBursts = [{ atS: 8, durS: 0.5, rmsDbfs: floor + 3 }]; } });
  assert.ok(floor + 3 < -25, `test sanity: below the absolute −25 (${(floor + 3).toFixed(1)})`);
  assert.ok(errs.includes('watchdog-tripped') || end === 'stopped', `tripped above the floor ${floor?.toFixed(1)} (errors ${errs}, end ${end})`);
});
test('BUG-075 regression guard: a +12 dB chain-gain step during the measurement still trips the watchdog (c)', async () => {
  // gainStep counts from EACH program's start (sim hook), so it is armed only after the ladder has confirmed
  const room = { driftPpm: 8, noise: LIVE_NOISE, channels: { 0: { ...MAIN_L } } };
  const { end, errs } = await ladderThenMeasure(room, { measureS: 25, beforeMeasure: (rm) => { rm.channels[0].gainStep = { atS: 8, db: 12 }; } });
  assert.ok(errs.includes('watchdog-tripped') || end === 'stopped', `a chain jump in the measurement is caught (errors ${errs}, end ${end})`);
});

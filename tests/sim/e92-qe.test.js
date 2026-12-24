// QE E-92 (engine-spec v1.82/v1.83, D-062: einmessen must work in a normal, noisy room) — AE sim cases N1–N6.
// v1.83 (AD §78): W-a/W-b/W-c are DEFERRED for the 2026-12-24 rerun (E-14b stays as is). So:
//   - the cases that must STOP (N3 our chain +12 dB, N4 our signal too loud) are real today and must stay green after E-92;
//   - the no-stop cases (N1 door slam, N2 voice, N6 the owner's rumble room through a measurement) and the last-resort N5 are
//     the target design → todo until E-92 (revised with R-1…R-4) is built. N1/N2/N5 also need the sim noise 'burst' hook.
// AE 2026-12-24 (v1.83 current): N5's threshold will change (R-2: a per-rig backstop ≤ the weakest confirmed driver's Pe_max mic
// level, not the fixed −10/1 s) — don't fix it yet; R-4 keeps mic peak/clipping a stop, so N1's door slam may expect a STOP if it
// clips — its expected outcome is parked until the revision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, pinkProgram } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';

const TODO_E92 = { todo: 'E-92 target design (deferred, v1.83 AD §78; to be revised with R-1…R-4) + the noise burst hook — worker-engine / AE' };
const FS = 48000;
// the D-060 live room (pink, 1 Hz ±9 dB, −72 dBFS) and Main L at the live coupling (coherent gain ≈ −46 dB)
const LIVE_NOISE = { kind: 'modulated', rmsDbfs: -72, color: 'pink', modHz: 1, depthDb: 9, seed: 24 };
const MAIN_L = (gDb = -46, extra = {}) => ({ delayMs: 9.0, gain: 10 ** (gDb / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 }, ...extra });
const room = (ch, noise = LIVE_NOISE) => ({ driftPpm: 8, noise, channels: { 0: ch } });

async function ladderThenMeasure(rm, { measureS = 20, beforeMeasure = null, level = -20 } = {}) {
  const a = createSimAdapter({ room: rm, speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const errs = []; a.on('error', (e) => errs.push(e.code));
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const lad = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: level });
    if (lad.ok !== true) return { lad, end: null, errs };
    beforeMeasure?.(rm);
    const lv = lad.channels?.[0]?.confirmedDbfs ?? level;
    await a.governor.pullChainAttestation?.();
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: lv, durationS: measureS, sampleRate: FS, stimulusHpHz: 100 }), { ladder: lad.handle });
    return { lad, end: await pb.done, errs, level: lv };
  } finally { await a.close(); }
}
const stoppedBy = (x) => x.errs.includes('watchdog-tripped') || x.end === 'stopped' || x.lad?.ok === false;

// ---- the stops (real today; must stay after E-92) ----------------------------------------------------------------------
test('E-92 N3: our chain +12 dB mid-measurement → a watchdog (c) trip (coherent after E-92; broadband today)', async () => {
  const x = await ladderThenMeasure(room(MAIN_L()), { measureS: 25, beforeMeasure: (rm) => { rm.channels[0].gainStep = { atS: 8, db: 12 }; } });
  assert.equal(x.lad.ok, true, `the ladder confirmed first (${x.lad.code})`);
  assert.ok(x.errs.includes('watchdog-tripped') || x.end === 'stopped', `caught (errors ${x.errs}, end ${x.end})`);
});

test('E-92 N4: our signal too loud at the mic (C_bb > −28 dBFS) → stopped, never measured at that level', async () => {
  // coupling +2 dB: at −20 output the mic gets ≈ −18 dBFS of OUR signal — far above −25 (today's E-14b (b)) / the W-b' coherent rule
  const x = await ladderThenMeasure(room(MAIN_L(+2)), { measureS: 10 });
  assert.ok(stoppedBy(x) || (x.lad.ok === true && x.lad.channels?.[0]?.early === true && x.level < -25),
    `stopped, or the ladder confirmed early well below (lad ${x.lad.code} early ${x.lad.channels?.[0]?.early} at ${x.level}; errors ${x.errs})`);
});

// ---- the target design (todo) -------------------------------------------------------------------------------------------
// sim burst hook (worker-engine): room.noiseBursts = [{ atS (program-relative), durS, gainDb | rmsDbfs }]
const burst = (atS, durS, extra) => ({ atS, durS, ...extra });
const roomB = (ch, bursts) => ({ driftPpm: 8, noise: LIVE_NOISE, noiseBursts: bursts, channels: { 0: ch } });

test('E-92 N1: a door slam (0.3 s, +30 dB broadband, peak −3 dBFS) during the ladder ramp → no stop [expected outcome PARKED: R-4 may make a clipping slam a stop]', TODO_E92, async () => {
  const a = createSimAdapter({ room: roomB(MAIN_L(), [burst(30, 0.3, { gainDb: 30 })]), speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: -20 });
    assert.equal(r.ok, true, `no stop from a door slam (${r.code}: ${r.message ?? ''})`);
  } finally { await a.close(); }
});

test('E-92 N1 (measurement part, after the rerun "A"): a door slam in block 2 → no stop; block 2 rejected and re-taken; H within ±0.2 dB', TODO_E92, async () => {
  // HOOK: measurement block results (blocksRejected, blocksRetaken, per-block flags) and H of a clean run for comparison
  assert.fail('needs the block-wise robustness (E-92 M-2/M-3, status A) and its result fields');
});

test('E-92 N2: a voice 0.5 m from the mic for 5 s (broadband ≈ −27 dBFS) during the ramp → no stop', TODO_E92, async () => {
  const a = createSimAdapter({ room: roomB(MAIN_L(), [burst(25, 5, { rmsDbfs: -27 })]), speed: 5, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  try {
    const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main', stimulusHpHz: 100 }] });
    const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, levelDbfsRms: -20 });
    assert.equal(r.ok, true, `no stop from a voice (${r.code}: ${r.message ?? ''})`);
  } finally { await a.close(); }
});

test('E-92 N5: 1.5 s at −8 dBFS broadband (room) → the last-resort stop [threshold PARKED: R-2 per-rig backstop]', TODO_E92, async () => {
  const x = await ladderThenMeasure(room(MAIN_L()), { measureS: 20, beforeMeasure: (rm) => { rm.noiseBursts = [burst(6, 1.5, { rmsDbfs: -8 })]; } });
  assert.ok(stoppedBy(x), `stopped (errors ${x.errs}, end ${x.end})`);
  assert.ok(x.errs.includes('mic-overload-room') || x.errs.includes('watchdog-tripped'), `last resort (${x.errs})`);
});

test("E-92 N6: the owner's room (LF rumble ±10 dB) through a full Main L measurement → no stop, graded from Q10", TODO_E92, async () => {
  const RUMBLE = { kind: 'modulated', rmsDbfs: -70, color: 'red', modHz: 2, depthDb: 10, seed: 52 };
  const x = await ladderThenMeasure(room(MAIN_L(), [LIVE_NOISE, RUMBLE]), { measureS: 30 });
  assert.equal(x.lad.ok, true, `ladder (${x.lad.code})`);
  assert.ok(!x.errs.includes('watchdog-tripped') && x.end !== 'stopped', `no stop through the measurement (errors ${x.errs}, end ${x.end})`);
  // HOOK: the measurement's Q10 grade (E-26) from the take result
});

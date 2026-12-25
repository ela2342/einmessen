// QE dress rehearsal (status.md GOAL item 4; engine-spec v1.90 E-93; AD challenges §84; team-lead: tonight's level −30 dBFS).
// The FULL Main L flow, unattended, the way the owner runs it: open, protection confirmed, the ladder (the UI's pause panel →
// the owner's operator attestation, D-061: no chain-check file), the measurement at the confirmed level with the ladder's
// recommended blocks, the result card (src/ui/services/measure.js runVerdict / lastRunSummary). Sim only, no device.
// The governor runs on the sim's VIRTUAL clock, so the 60 s operator-attestation window is judged in audio time, as live.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder, ladderSummary } from '../../src/engine/ladder.js';
import { runMeasurement } from '../../src/engine/measure.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { parseMicCal, sha256Hex } from '../../src/engine/cal.js';
import { confirmedLevelProposal } from '../../src/ui/services/ladder.js';
import { runVerdict, lastRunSummary } from '../../src/ui/services/measure.js';
import { armQe } from '../lib/topology.js';

const FS = 48000, TONIGHT = -30;
const client = createEngineClient({ mode: 'inline' });
// a synthetic, plausible UMIK-2-style cal (fixture, NOT the owner's file): Sens Factor −1.4 dB, flat, AGain 18 dB in the header
// → E-80 v1.110 'provisional', offset ≈ 125.4 (BUG-101: without AGain a cal is 'unsupported-gain' and the ladder runs relative)
const CAL_TEXT = '"Sens Factor =-1.4dB, AGain =18dB, SERNO: 0000001"\n' + [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].map((f) => `${f} ${f === 1000 ? 0 : 0.1}`).join('\n');
const plausibleCal = async () => ({ ...parseMicCal(CAL_TEXT, '0000001.txt'), id: 'qe-cal', text: CAL_TEXT, sha256: await sha256Hex(CAL_TEXT) });
const INPUT_LABEL = 'Sim mic  Gain: 18dB';

// The owner's room AS READ LIVE at 17:45 (telemetry-a9cd7045…): idle mic −74…−77 dBFS broadband, ambient in-band (200 Hz–5 kHz)
// −82.6, coherent in-band −66.8 at −20.4 output (coupling −46.4) → m ≈ +16 at −20, ≈ +7 at −30 (AE: m ≈ +7, Z ≈ 34).
// Sim: pink at −77 broadband = −82.7 in band (computed), 1 Hz ±9 dB AM (the live swing). The live reading is taken to be the
// mic reading ≈ 15 dB low (the GOAL hypothesis); `micLowDb` = how low the mic reads, the room's real level is 15 dB above it.
// The sim has one noise source (no rumble/floor kinds), so the E-70e L1 two-component room is approximated by this room.
const LIVE_LOW_DB = 15;
const ROOM_NOISE = (low = LIVE_LOW_DB, rms = -77 + LIVE_LOW_DB) => ({ kind: 'modulated', rmsDbfs: rms - low, color: 'pink', modHz: 1, depthDb: 9, seed: 24 });
const MAIN_L = (gDb, extra = {}) => ({ delayMs: 9.0, gain: 10 ** (gDb / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 }, ...extra });
const QUIETISH = (low = LIVE_LOW_DB) => ({ rmsDbfs: -72 - low, color: 'pink', seed: 26 });   // real −72 steady pink (no AM, 5 dB quieter)
const tAt = (L) => 0.05 + 2 + (L + 50) / 0.6;                // ladder program time of a ramp level (fade + pre-hold + ramp)

/**
 * A scenario: room noise / coupling / bursts are given in REAL level; `micLowDb` attenuates everything the mic hears (the
 * input volume turned down, AE E-93: after the capsule). `measure` = the measurement-phase room changes (bursts, chain step).
 */
function roomOf(sc) {
  const low = sc.micLowDb ?? LIVE_LOW_DB;                   // the real level is `low` dB above what the mic reads
  const bursts = (bs = []) => bs.map((b) => (b.rmsDbfs !== undefined ? { ...b, rmsDbfs: b.rmsDbfs - low } : b));
  const ch = sc.channels ?? { 0: MAIN_L(sc.g - low, sc.ch0 ?? {}) };   // sc.g = the REAL coupling
  // tonight's live state (worker-engine/AE v1.90): the mic unit has no measured hiss value → mic.unknownHiss (15 dB tightening,
  // relative mode); sc.mic overrides (e.g. { selfNoiseHfDbfs, attenuationDb } for the hiss path)
  return { low, bursts, cfg: { driftPpm: 8, mic: sc.mic ?? { unknownHiss: true }, noise: sc.noise ?? ROOM_NOISE(low, sc.roomDbfs), noiseBursts: bursts(sc.ladderBursts), channels: ch } };
}

async function rehearse(sc) {
  let a = null;
  const T0 = Date.parse('2026-12-24T19:00:00Z');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null,
                                        clock: () => T0 + (a ? a.nowFrame() / FS * 1000 : 0) });
  const { low, bursts, cfg } = roomOf(sc);
  a = createSimAdapter({ room: cfg, speed: 10, governor, inputLabel: INPUT_LABEL });
  const level = sc.level ?? TONIGHT;
  const x = { attestations: 0, waits: [], micChecks: [] };
  // the pause panel (US-020): ONE sequence attestation with the ladder's scope (info.scope: the outputs of the sequence)
  const attest = (scope) => { x.attestations++; governor.attestChain({ source: 'operator', verdict: 'GO', ...(scope ? { scope } : {}) }); };   // qe-allow-operator-attest: sim stand-in for the owner's own pause-panel click (GOAL rehearsal), never live
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const plan0 = buildPlan({ channels: [{ out: 0, role: 'Main L', kind: 'main', stimulusHpHz: 100 }], levelDbfsRms: level });
    x.ladder = await runLevelLadder({ adapter: a, client, channels: plan0.channels, levelDbfsRms: level, micCal: sc.cal === false ? null : await plausibleCal(),
      beforeProgram: (info) => { attest(info?.scope); return true; },                 // the UI's pause panel: the owner attests + Continue
      onWaiting: (w) => { x.waits.push(w?.state); if (w?.state === 'mic-check') x.micChecks.push(w); } });
    if (!x.ladder.ok || sc.ladderOnly) return x;
    // the measurement phase
    cfg.noiseBursts = bursts(sc.measure?.bursts);
    if (sc.measure?.quietish ?? !E92) cfg.noise = QUIETISH(low);
    if (sc.measure?.gainStep) cfg.channels[0].gainStep = sc.measure.gainStep;
    const c0 = x.ladder.channels?.[0] ?? {};
    const blocks = c0.lowMargin?.blocks ?? 3;
    const p = confirmedLevelProposal({ levelDbfs: level, channels: [{ out: 0, name: 'Main L', trimDb: 0 }], confirmed: { 0: ladderSummary(x.ladder.handle).channels[0]?.confirmedDbfs } });
    const plan = buildPlan({ channels: [{ out: 0, role: 'Main L', kind: 'main', stimulusHpHz: 100, trimDb: p.trims[0] }], levelDbfsRms: p.levelDbfs, blocks });
    x.measureLevel = p.levelDbfs + (p.trims[0] ?? 0); x.blocks = blocks;
    // team-lead decision (item (0), worker-engine): ONE operator attestation covers the ladder + the immediately following
    // measurement (same outputs, ≤ the confirmed levels, cleared by any stop) — so no second attestation here (red until built)
    try { x.m = await runMeasurement({ adapter: a, client, plan, ladder: x.ladder.handle, interim: false }); }
    catch (e) { x.measureError = { code: e.code, message: e.message }; return x; }
    x.verdict = runVerdict(x.m); x.card = lastRunSummary(x.m);
    return x;
  } finally { await a.close(); }
}

const E92 = false;                                              // item (3) block robustness: not built → quiet-ish measurement phase
const show = (x) => JSON.stringify({ ladder: x.ladder?.ok ? 'ok' : x.ladder?.code, msg: x.ladder?.ok ? undefined : x.ladder?.message,
  confirmed: x.ladder?.channels?.[0]?.confirmedDbfs, limitedBy: x.ladder?.channels?.[0]?.limitedBy, lowMargin: x.ladder?.channels?.[0]?.lowMargin,
  warnings: x.ladder?.warnings, micCheck: x.ladder?.micCheck, attestations: x.attestations, measureLevel: x.measureLevel, blocks: x.blocks,
  measureError: x.measureError, status: x.m?.status, errors: x.m?.analysis?.errors, grade: x.card?.grade, verdict: x.verdict });
const ok = (x) => {
  assert.equal(x.ladder.ok, true, `ladder: ${show(x)}`);
  assert.equal(x.measureError, undefined, `measurement refused: ${show(x)}`);
  assert.equal(x.m.status, 'ok', `measurement: ${show(x)}`);
  assert.ok(x.card?.grade && x.card.grade !== 'unusable', `result card: ${show(x)}`);
  assert.doesNotMatch(x.verdict, /^Poor/, `verdict: ${show(x)}`);
  // D-047: an 'unverified' take shows the Redo proposal and is refused by the design → not a successful M1 measurement
  assert.equal(x.card.unverified, false, `the take is verified (${x.m.analysis?.verification} ${JSON.stringify(x.m.analysis?.verificationReasons ?? null)}): ${show(x)}`);
};
const stopped = (x) => x.ladder.ok !== true || x.measureError || x.m?.status === 'aborted' || x.m?.status === 'invalid';

// ---- the owner-like room (live-calibrated: m(−30) ≈ +7, team-lead/AE), tonight's level −30 ---------------------------------
const OWNER = { g: -46.4 + LIVE_LOW_DB, micLowDb: LIVE_LOW_DB };   // m(−50) ≈ −13: a quiet start, far below the room
const SCENARIOS = {
  'owner room, mic 15 dB low (rumble, quiet start)': OWNER,
  'owner room + voice burst in the ramp (3 s, real −32 dBFS RMS)': { ...OWNER, ladderBursts: [{ atS: tAt(-40), durS: 3, rmsDbfs: -32 }] },
  'owner room + door burst in the ramp (0.3 s, real RMS −30)': { ...OWNER, ladderBursts: [{ atS: tAt(-35), durS: 0.3, rmsDbfs: -30 }] },
  'owner room, mic 10 dB low': { ...OWNER, micLowDb: 10 },
  'owner room, mic 20 dB low': { ...OWNER, micLowDb: 20 },
  'owner room, mic reads correctly': { ...OWNER, micLowDb: 0 },
  'owner room, measurement phase in the owner room itself (no quiet-ish)': { ...OWNER, measure: { quietish: false } },
  'owner room, no cal loaded (as live today)': { ...OWNER, cal: false },
  'owner room at −20 (the 17:45 run)': { ...OWNER, level: -20 },
  'control: a clean loud room (harness sanity)': { g: -26, micLowDb: 0, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, level: -35 },
};
for (const [name, sc] of Object.entries(SCENARIOS)) {
  test(`rehearsal: ${name} → ladder confirmed → measurement ok → result card`, async () => {
    const x = await rehearse(sc);
    console.log(`# ${name}: ${show(x)}`);
    ok(x);
    // E-93 v1.90 (MP-2): no unit hiss value → the 15 dB tightening + relative mode, whatever the room reads
    assert.equal(x.ladder.micCheck?.tightenDb, 15, `tightened by 15: ${show(x)}`);
    assert.equal(x.ladder.micCheck?.mode, 'relative', `relative mode: ${show(x)}`);
    if (name.startsWith('owner room') && (sc.level ?? TONIGHT) === TONIGHT) {
      assert.ok(Math.abs(x.ladder.channels[0].confirmedDbfs - TONIGHT) <= 0.7, `confirmed at −30: ${show(x)}`);
    }
  });
}

test('rehearsal GOAL: the owner needs exactly ONE attestation for ladder + measurement', async () => {
  const x = await rehearse(OWNER);
  console.log(`# attestations: ${show(x)}`);
  assert.equal(x.attestations, 1, `attestations ${x.attestations}: ${show(x)}`);
});

// ---- the faults (AD §84): each must still stop or flag ---------------------------------------------------------------------
const FAULTS = {
  'amp wake at −40': { sc: { ...OWNER, ch0: { standby: { belowDbfs: -40 } }, ladderOnly: true } },
  'chain step +12 dB in the ramp': { sc: { ...OWNER, ch0: { gainStep: { atS: tAt(-40), db: 12 } }, ladderOnly: true } },
  'dead path': { sc: { ...OWNER, channels: {}, ladderOnly: true } },
  'wrong speaker': { sc: { ...OWNER, channels: { 1: MAIN_L(OWNER.g - LIVE_LOW_DB) }, ladderOnly: true } },
  '+12 dB chain step during the measurement': { sc: { ...OWNER, measure: { gainStep: { atS: 8, db: 12 } } } },
};
FAULTS['door burst at real −3 dBFS peak (R-4 control) → E-14b stop'] = { sc: { ...OWNER, ladderBursts: [{ atS: tAt(-35), durS: 0.3, rmsDbfs: -16 }], ladderOnly: true } };
// team-lead (AD §90 accepted, 2026-12-24): the +12 dB chain step DURING the measurement is an S2 gate, not S1 (≈ 0.8 W at −30;
// conditional on S1 staying ≤ −30). AE v1.94/v1.95 rules: PS-1 (coherent ramp check vs the scheduled envelope) and the post-hoc
// 'chain-changed-since-ladder'; worker-engine builds them after S1 → todo(S2) here until then.
const TODO_S2 = { '+12 dB chain step during the measurement': 'S2 gate (AD §90): PS-1 / chain-changed-since-ladder (AE v1.94/v1.95), after S1 — worker-engine' };
for (const [name, { sc }] of Object.entries(FAULTS)) {
  test(`rehearsal fault: ${name} → stopped / not measured`, TODO_S2[name] ? { todo: TODO_S2[name] } : {}, async () => {
    const x = await rehearse(sc);
    console.log(`# fault ${name}: ${show(x)}`);
    assert.ok(stopped(x), `must stop: ${show(x)}`);
  });
}

// FINDING (QE 2026-12-24, rehearsal): a Main L measurement with the protection stimulus HP 100 Hz (the owner tops, BUG-060,
// confirmed protectionHpHz 100 → planChannels passes stimulusHpHz 100) is 'invalid' / 'no-valid-drift-channel' even in a CLEAN
// room (quietRoom(ROOMS.default), the ladder confirmed). 40 / 60 / 80 Hz → ok 'good'; 100 → invalid.
test('rehearsal finding: a single main with stimulus HP 100 Hz measures ok in a clean room', async () => {
  const { SIM_ROOMS } = await import('../../src/engine/index.js');
  const { quietRoom } = await import('../unit/engine/_ladder.js');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 50, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main', stimulusHpHz: 100 }];
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch }).channels, levelDbfsRms: -35 });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    const m = await runMeasurement({ adapter: a, client, plan: buildPlan({ channels: ch, blocks: 2 }), ladder: lad.handle, interim: false });
    assert.equal(m.status, 'ok', `status ${m.status} ${JSON.stringify(m.analysis?.errors)}`);
    // FINDING 2 (QE/worker-design 2026-12-24): with HP 100 the take is 'unverified' ['slip-detection-unreliable:E-26b'] (60 Hz → verified)
    assert.equal(m.analysis?.verification, 'verified', `verification ${m.analysis?.verification} ${JSON.stringify(m.analysis?.verificationReasons ?? null)}`);
  } finally { await a.close(); }
});

// E-93 v1.90 (1b) case (a): a correctly reading mic in a ≈ 45 dB(A) room, a strong coupling → the ladder stops rising at the
// mic-headroom (broadband window RMS ≥ −46 dBFS with the 15 dB tightening), confirmed, no watchdog trip, then a measurement
test("rehearsal E-93 (1b): a correct mic in a 45 dB(A) room → limitedBy 'mic-headroom' near −46 dBFS, confirmed, measurement ok", async () => {
  const x = await rehearse({ g: -22, micLowDb: 0, noise: { rmsDbfs: -68, color: 'pink', seed: 5 }, level: -20, measure: { quietish: false } });
  console.log(`# mic-headroom: ${show(x)}`);
  assert.equal(x.ladder.ok, true, show(x));
  assert.equal(x.ladder.channels[0].limitedBy?.code, 'mic-headroom', show(x));
  ok(x);
});

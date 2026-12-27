// E-94 v1.94/v1.95 (AE; AD §91): the coherent position check / PS-1 (real time, latched (c) stop 'position-much-louder')
// and the post-hoc 'chain-changed-since-ladder' check. The room is owner-like (our speaker near the room noise, m ≈ 0…+7
// at −30), where broadband rule (c) can't see a +12 dB chain step (the S1 rehearsal fault).
// qe-allow-operator-attest: engine unit test, the sim stand-in for the owner's pause-panel click (never live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';

const FS = 48000, client = createEngineClient({ mode: 'inline' });
const room = () => ({ driftPpm: 8, mic: { unknownHiss: true },
  noise: { kind: 'modulated', rmsDbfs: -77, color: 'pink', modHz: 1, depthDb: 9, seed: 24 },
  channels: { 0: { delayMs: 9, gain: Math.pow(10, -46.4 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } } } });

async function run({ step = null, level = -30, meta = {}, ladderMeta = {} } = {}) {
  let a = null;
  const T0 = Date.parse('2026-12-24T19:00:00Z');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null, clock: () => T0 + (a ? a.nowFrame() / FS * 1000 : 0) });
  const cfg = room();
  a = createSimAdapter({ room: cfg, speed: 10, governor });
  const evs = [];
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main', stimulusHpHz: 100 }];
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: ch, levelDbfsRms: level }).channels, levelDbfsRms: level,
      meta: ladderMeta, beforeProgram: (info) => { governor.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; } });   // qe-allow-operator-attest: sim stand-in
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    cfg.noise = { rmsDbfs: -77 - 5, color: 'pink', seed: 26 };           // the QE's quiet-ish measurement phase
    if (step) cfg.channels[0].gainStep = step;
    const plan = buildPlan({ channels: ch, levelDbfsRms: Math.min(level, lad.channels[0].confirmedDbfs), blocks: 3 });
    a.on('error', (e) => evs.push(e));
    const lv = []; const iv = setInterval(() => { const x = a.outputLevelNow?.(); if (x) lv.push(x[0]); }, 20);   // US-023
    const m = await runMeasurement({ adapter: a, client, plan, ladder: lad.handle, interim: false, meta });
    clearInterval(iv);
    return { m, evs, governor, lv };
  } finally { await a.close(); }
}

test('E-94: a normal run at the level-check spot → ok, position check ok, chain check ok', async () => {
  const { m, lv } = await run({ ladderMeta: { positionId: 'P1' }, meta: { positionId: 'P1' } });   // AD §96: the ladder ran at P1
  assert.ok(m.analysis.chainCheck[0].toleranceDb < 10, 'the take at the ladder position gets T = 3 dB + e(Z)');
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  // owner (2026-12-25): no ramp preamble after a confirmed ladder — the measurement plays at its level from the start
  assert.ok(Math.abs(Math.max(...lv) + 30) < 0.01 && Math.min(...lv.slice(5)) > -30.5, `US-023 outputLevelNow at −30 without a ramp: ${Math.min(...lv)} … ${Math.max(...lv)}`);
  assert.equal(m.analysis.positionCheck[0].verdict, 'ok', JSON.stringify(m.analysis.positionCheck));
  assert.equal(m.analysis.chainCheck[0].verdict, 'ok', JSON.stringify(m.analysis.chainCheck));
  assert.ok(Math.abs(m.analysis.chainCheck[0].deltaDb) < 3, JSON.stringify(m.analysis.chainCheck));
});

test('audit set: a +12 dB chain step before the position check → no position stop (deleted); the E-14b watchdog stays the only stop', async () => {
  const { m, evs } = await run({ step: { atS: 0.5, db: 12 } });
  assert.ok(!(m.analysis?.errors ?? []).some((c) => c === 'position-much-louder' || c === 'position-watch-failed'), JSON.stringify(m.analysis?.errors));
  assert.ok(!evs.some((e) => e.code === 'watchdog-tripped' && /^position-/.test(e.reason ?? '')), 'no coherent position trip');
  if (m.status === 'aborted') assert.ok(evs.some((e) => e.code === 'watchdog-tripped' && /^mic-/.test(e.reason ?? '')), `aborted only by the E-14b watchdog: ${JSON.stringify(m.analysis?.errors)}`);
  else { assert.equal(m.status, 'ok'); assert.equal(m.analysis.positionCheck[0].verdict, 'louder', JSON.stringify(m.analysis.positionCheck)); assert.ok(m.analysis.warnings.includes('position-louder')); }
});

test('E-94 post-hoc / audit set: a +12 dB step after the position check → the take stays ok, with the note chain-louder-than-ladder', async () => {
  // no ramp after a confirmed ladder: the position check judges the first window at level (≈ +3.5 s); step at +12 s
  const { m } = await run({ step: { atS: 12, db: 12 } });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis.errors));
  assert.ok(m.analysis.warnings.includes('chain-louder-than-ladder'), `warnings ${m.analysis.warnings}`);
  assert.equal(m.analysis.positionCheck[0].verdict, 'ok', 'the step came after the position check');
  assert.equal(m.analysis.chainCheck[0].verdict, 'louder');
});

test('E-94 PC-1: a quieter position tightens the (c) signal expectation (only down), info position-quieter', async () => {
  const { Watchdog } = await import('../../../src/engine/io/watchdog.js');
  const w = new Watchdog(48000);
  w.expectEnvelope({ mode: 'env', knotsS: [[0, 0]], ambMs: 1e-8, sigMs: 1e-6 });
  const e0 = w.expectedAt(1, 0, 0);
  assert.equal(w.lowerSignalExpectation(6), 6);
  assert.ok(Math.abs(w.expectedAt(1, 0, 0) - 10 * Math.log10(1e-8 + 1e-6 * Math.pow(10, -0.6))) < 1e-9, 'signal part −6 dB, floor kept');
  assert.equal(w.lowerSignalExpectation(3), 6, 'never raised again');
  assert.ok(w.expectedAt(1, 0, 0) < e0);
});

test('E-94: a 12 dB quieter position → info position-quieter, (c) tightened, run ok; chain check warns quieter', async () => {
  // the quieter position from the program's first sample (no preamble after a confirmed ladder to hide a later step in)
  const { m } = await run({ step: { atS: 0, db: -12 }, ladderMeta: { positionId: 'P1' }, meta: { positionId: 'P2' } });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis.errors));
  assert.equal(m.analysis.positionCheck[0].verdict, 'quieter', JSON.stringify(m.analysis.positionCheck));
  assert.ok(m.analysis.warnings.includes('position-quieter'));
  assert.ok(m.analysis.positionTightenedDb > 6, `tightened ${m.analysis.positionTightenedDb}`);
  assert.equal(m.analysis.chainCheck[0].toleranceDb, 10, 'not the level-check spot: T = 10 dB');
  assert.ok(m.analysis.warnings.includes('chain-quieter-than-ladder'));
});

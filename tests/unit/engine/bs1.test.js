// E-93 v1.111 (AD §111 BS-1, BUG-101 bundle): with a valid cal for the current gain, E-14b (b)_eff =
// min(−25 − tightening, dBFS(the venue's hard stop − 4 dB)); tighten only, never above −25; the gate (watchdog), the
// governor and the ladder's own ladder-loud / mic-headroom stops use the same value. Synthetic cal values only.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Watchdog, WATCHDOG_RMS_ABS_DBFS } from '../../../src/engine/io/watchdog.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder, VENUE_ROOM_HARD_STOP_SPL_DB, BS1_MARGIN_DB } from '../../../src/engine/ladder.js';
import { splCalibration } from '../../../src/engine/cal.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';

const fs = 48000, Q = 128, lin = (db) => Math.pow(10, db / 20);
const feed = (wd, rmsDb, seconds, t0, peakDb = rmsDb + 10) => {
  let t = t0, r = null;
  for (let i = 0; i < Math.round(seconds * fs / Q) && !r; i++) { t += Q / fs; r = wd.quantum(Q * lin(rmsDb) ** 2, lin(peakDb), Q, t); }
  return { r, t };
};

test('BS-1 watchdog: the (b) floor trips at floor + 0.5, not at floor − 1; only ever down; never above −25; with the tightening: the min', () => {
  for (const [d, want] of [[0.5, 'mic-rms-abs'], [-1, null]]) {
    const wd = new Watchdog(fs); wd.setRmsAbsLimit(-34.4); wd.arm(0);
    assert.equal(feed(wd, -34.4 + d, 1, 0, -30).r, want, `rms floor ${d}`);
  }
  const wd = new Watchdog(fs);
  wd.setRmsAbsLimit(-34); wd.setRmsAbsLimit(-30); assert.equal(wd.rmsAbsDbfs(), -34, 'never loosened');
  const w2 = new Watchdog(fs); w2.setRmsAbsLimit(-10); assert.equal(w2.rmsAbsDbfs(), WATCHDOG_RMS_ABS_DBFS, 'never above −25');
  const w3 = new Watchdog(fs); w3.setTightening(15); w3.setRmsAbsLimit(-34.4); assert.equal(w3.rmsAbsDbfs(), -40, 'min(−25 − 15, −34.4)');
  const w4 = new Watchdog(fs); w4.setTightening(5); w4.setRmsAbsLimit(-34.4); assert.equal(w4.rmsAbsDbfs(), -34.4);
  w4.arm(0); assert.equal(w4.rmsAbsDbfs(), -34.4, 'survives arm()');
  const g = new GateCore(fs); g.rmsAbsLimit(-33); assert.equal(g.wd.rmsAbsDbfs(), -33, 'the gate message path');
});

test('BS-1 governor: limitMicRms only down, ≤ −25; micRmsAbsDbfs = min(−25 − tightening, floor); a new audio session resets it (not while armed)', () => {
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  assert.equal(g.micRmsAbsLimitDbfs, null); assert.equal(g.micRmsAbsDbfs, -25);
  g.limitMicRms(-34.4); g.limitMicRms(-30); assert.equal(g.micRmsAbsLimitDbfs, -34.4);
  g.limitMicRms(-5); assert.equal(g.micRmsAbsLimitDbfs, -34.4);
  g.tightenMic(15); assert.equal(g.micRmsAbsDbfs, -40);
  g.arm('k', { topology: simpleTopology() });
  assert.equal(g.resetMicTightening(), false); assert.equal(g.micRmsAbsLimitDbfs, -34.4, 'kept while armed');
  g.disarm('t'); assert.equal(g.resetMicTightening(), true); assert.equal(g.micRmsAbsLimitDbfs, null);
  const h = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -35 }) });
  h.limitMicRms(-10); assert.equal(h.micRmsAbsLimitDbfs, -25, 'clamped to −25');
});

const client = createEngineClient({ mode: 'inline' }), opened = [];
after(async () => { for (const a of opened) await a.close(); });
const golden = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/mic-cal.json', import.meta.url), 'utf8')));
const room = { driftPpm: 8, noise: { rmsDbfs: -72, color: 'pink', seed: 24 }, channels: { 0: { delayMs: 9, gain: Math.pow(10, -40 / 20), filters: [{ type: 'hp', fHz: 90 }] } } };
async function ladderWith(micCal, label = 'Umik-1  Gain: 18dB') {
  const a = createSimAdapter({ room, speed: 20, inputLabel: label, governor: new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const res = await runLevelLadder({ adapter: a, client, levelDbfsRms: -40, micCal, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
  return { a, res };
}

test('BS-1 ladder: a valid cal at the current gain (AGain 18) sets the floor dBFS(95 − 4); provisional-gain / a gain mismatch leave it unset', async () => {
  assert.equal(VENUE_ROOM_HARD_STOP_SPL_DB, 95); assert.equal(BS1_MARGIN_DB, 4);
  const cal18 = { ...golden, againDb: 18 };
  const { a, res } = await ladderWith(cal18);
  assert.ok(res.ok, `${res.code} ${res.message}`);
  const want = 91 - splCalibration(cal18, { input: { label: 'Umik-1  Gain: 18dB', channel: 0 } }).offsetDb;
  assert.ok(want < -25, `synthetic: ${want}`);
  assert.ok(Math.abs(a.governor.micRmsAbsLimitDbfs - want) < 1e-9, `${a.governor.micRmsAbsLimitDbfs} vs ${want}`);
  assert.equal(res.micCheck.rmsAbsDbfs, Math.min(-25 - a.governor.micTighteningDb, want));
  for (const [cal, label] of [[{ ...golden, againDb: 0 }, 'Umik-1  Gain: 0dB'], [cal18, 'Umik-1  Gain: 0dB']]) {
    const r = await ladderWith(cal, label);
    assert.ok(r.res.ok, `${r.res.code} ${r.res.message}`);
    assert.equal(r.a.governor.micRmsAbsLimitDbfs, null, `againDb ${cal.againDb} / ${label}`);
  }
});

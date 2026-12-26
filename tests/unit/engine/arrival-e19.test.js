// E-19 v1.27 (AE, QE finding): arrival by a per-channel matched filter. Low SNR → warning 'low-mic-snr', analysed;
// no valid stimulus peak at all → 'no-signal' with the new message; an unrouted channel → quality.arrival 'no-signal'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { analyse, NO_SIGNAL_MESSAGE } from '../../../src/engine/analysis.js';
import { SimRoom, coloredNoise } from '../../../src/engine/io/sim-room.js';
import { MEASUREMENT_WARNINGS, MEASUREMENT_ERRORS } from '../../../src/contracts/measurement.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
function record(room, { noiseRelDb = null, blocks = 2 } = {}) {
  const plan = buildPlan({ channels: chans, blocks });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom({ ...room, clip: false }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  if (noiseRelDb !== null) {                                            // broadband white noise relative to the mic signal RMS
    let s = 0; for (let i = tl.preroll; i < tl.preroll + tl.playFrames; i++) s += rec[i] * rec[i];
    const sigRms = Math.sqrt(s / tl.playFrames), nz = coloredNoise(rec.length, sigRms * Math.pow(10, noiseRelDb / 20), 'white', 21);
    for (let i = 0; i < rec.length; i++) rec[i] += nz[i];
  }
  return { plan, rec };
}
const ROOM = { channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5, gain: 0.8 }, 2: { delayMs: 13.37, gain: 1.5 } } };

test('codes in contracts: low-mic-snr (warning), no-signal with the new user text', () => {
  assert.ok(MEASUREMENT_WARNINGS['low-mic-snr']);
  assert.match(MEASUREMENT_ERRORS['no-signal'], /No test signal found at the microphone: check the output routing, the mic and the input selection\./);
  assert.equal(NO_SIGNAL_MESSAGE, 'No test signal found at the microphone: check the output routing, the mic and the input selection.');
});

test('~3 dB SNR (noise 3 dB below the mic signal): analysed, warning low-mic-snr, arrival found on every channel', () => {
  const { plan, rec } = record(ROOM, { noiseRelDb: -3 });
  const r = analyse(rec, plan);
  assert.ok(r.warnings.includes('low-mic-snr'), JSON.stringify(r.warnings));
  assert.ok(r.micSnrDb < 10, `${r.micSnrDb}`);
  assert.ok(r.channels.every((c) => c.quality.arrival === 'found'), JSON.stringify(r.channels.map((c) => c.quality.arrivalPeakToRmsDb)));
  assert.ok(Math.abs(r.dEnvSamples / 48000 - 0.01) < 0.002, `arrival ${r.dEnvSamples / 48000} s (direct sound of out 1 at 10 ms)`);
});

test('a clean recording does not warn', () => {
  const clean = record(ROOM);
  const r = analyse(clean.rec, clean.plan);
  assert.ok(!r.warnings.includes('low-mic-snr')); assert.ok(r.micSnrDb > 40, `${r.micSnrDb}`);
});

test('mic hears only noise (no stimulus) → refused with the new message', () => {
  const { plan, rec } = record({ channels: {} }, {});
  const nz = coloredNoise(rec.length, 0.01, 'pink', 5); for (let i = 0; i < rec.length; i++) rec[i] += nz[i];
  assert.throws(() => analyse(rec, plan), (e) => e.code === 'no-signal' && e.message === NO_SIGNAL_MESSAGE);
});

test('one channel unrouted → that channel quality.arrival no-signal, the others analysed normally', () => {
  const room = { noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: 10 }, 2: { delayMs: 13.37, gain: 1.5 } } };
  const { plan, rec } = record(room);
  const r = analyse(rec, plan);
  const byOut = Object.fromEntries(r.channels.map((c) => [c.out, c]));
  assert.equal(byOut[1].quality.arrival, 'no-signal');
  for (const o of [0, 2]) { assert.equal(byOut[o].quality.arrival, 'found'); assert.ok(byOut[o].quality.q10Db > 20, `${o}: ${byOut[o].quality.q10Db}`); }
  assert.ok(r.warnings.includes('channel-low-level'));
});

test('E-25 v1.28/v1.30: noise +5 and +10 dB above the mic signal (8 ppm drift) → analysed with a correct ε or refused with the drift text — never clock-discontinuity; an inconclusive slip test is a warning, not unverified (hotfix-slip)', () => {
  const room = { driftPpm: 8, channels: ROOM.channels };
  const truth = (1 / (1 - 8e-6) - 1) * 1e6;
  for (const [db, seed] of [[5, 1], [10, 2], [10, 3]]) {
    const plan = buildPlan({ channels: chans, blocks: 2 }), prog = buildProgram(plan), tl = timeline(plan);
    const rec = new SimRoom({ ...room, clip: false }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
    let s = 0; for (let i = tl.preroll; i < tl.preroll + tl.playFrames; i++) s += rec[i] * rec[i];
    const nz = coloredNoise(rec.length, Math.sqrt(s / tl.playFrames) * Math.pow(10, db / 20), 'white', 100 + seed);
    for (let i = 0; i < rec.length; i++) rec[i] += nz[i];
    let r = null, err = null;
    try { r = analyse(rec, plan); } catch (e) { err = e; }
    if (err) { assert.equal(err.code, 'no-valid-drift-channel', `+${db} dB seed ${seed}: ${err.code} ${err.message}`); assert.match(err.message, /^Too much noise to determine the clock drift/); continue; }
    assert.ok(Math.abs(r.driftPpm - 8) < 0.5 || Math.abs(r.driftPpm - truth) < 0.5, `+${db} dB seed ${seed}: ε ${r.driftPpm}`);
    assert.ok(r.warnings.includes('low-mic-snr'));
    assert.equal(r.verification, r.verificationReasons.length ? 'unverified' : 'verified');
    assert.ok(!r.verificationReasons.some((x) => /^slip-detection-unreliable/.test(x)), `+${db} dB seed ${seed}: an inconclusive slip test is a note only (hotfix-slip)`);
  }
});

test('E-26c: a clean B ≥ 2 run is verified; B = 1 is unverified (single-block); the contract checks the field', async () => {
  const { validateMeasurement } = await import('../../../src/contracts/measurement.js');
  const clean = record(ROOM);
  const r2 = analyse(clean.rec, clean.plan);
  assert.equal(r2.verification, 'verified'); assert.deepEqual(r2.verificationReasons, []);
  const one = record(ROOM, { blocks: 1 });
  const r1 = analyse(one.rec, one.plan);
  assert.equal(r1.verification, 'unverified'); assert.ok(r1.verificationReasons.includes('single-block'));
  const { readFileSync } = await import('node:fs'); const { decodeGolden } = await import('../../../src/contracts/golden-codec.js');
  const m = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/measurement-einmessen.json', import.meta.url), 'utf8')));
  assert.ok(validateMeasurement({ ...m, analysis: { ...m.analysis, verification: 'unverified', verificationReasons: ['single-block'] } }).ok);
  assert.equal(validateMeasurement({ ...m, analysis: { ...m.analysis, verification: 'unverified', verificationReasons: [] } }).ok, false);
  assert.equal(validateMeasurement({ ...m, analysis: { ...m.analysis, verification: 'verified', verificationReasons: ['made-up'] } }).ok, false);
});

test('slip location (AE/QE): a 1-sample slip at 0.6·recFrames → clock-discontinuity with error.slipIntervalS (recording time) containing it, and the same range in the text', () => {
  const plan = buildPlan({ channels: chans }), prog = buildProgram(plan), tl = timeline(plan);
  const tSlip = 0.6 * tl.recFrames / 48000;                             // recording time (index 0 = recording start)
  const room = { driftPpm: 8, channels: ROOM.channels, insertions: [{ atS: tSlip - tl.preroll / 48000, samples: -1 }] };
  const rec = new SimRoom({ ...room, clip: false }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  let err = null; try { analyse(rec, plan); } catch (e) { err = e; }
  assert.ok(err && err.code === 'clock-discontinuity', `expected a slip verdict, got ${err?.code}`);
  const [a, b] = err.slipIntervalS;
  assert.ok(a <= tSlip && tSlip <= b, `slip at ${tSlip.toFixed(2)} s, interval [${a.toFixed(2)}, ${b.toFixed(2)}]`);
  assert.ok(b - a <= (2 * tl.segSamples + tl.L) / 48000 + 0.01, 'at most from the window before to the window after');
  assert.match(err.message, new RegExp(`between t = ${a.toFixed(2)} s and ${b.toFixed(2)} s`));
});

test('hotfix-slip (owner at the rig, 2026-12-26): a slip-free take whose slip test is inconclusive is verified, with the warning as a note', () => {
  // noisy lags, no slip: the first slip-free run (B = 3) whose E-26/E-26b test is inconclusive (σ_common > 0.1 or no pair verdict)
  const plan = buildPlan({ channels: chans, blocks: 3 }), prog = buildProgram(plan), tl = timeline(plan);
  const clean = new SimRoom({ ...ROOM, driftPpm: 8.6, clip: false }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  let s = 0; for (let i = tl.preroll; i < tl.preroll + tl.playFrames; i++) s += clean[i] * clean[i];
  const sigRms = Math.sqrt(s / tl.playFrames), tried = [];
  let hit = null;
  for (const db of [10, 15, 20]) for (const seed of [41, 42, 43, 44]) {
    if (hit) break;
    const rec = Float32Array.from(clean), nz = coloredNoise(rec.length, sigRms * 10 ** (db / 20), 'white', 300 + seed);
    for (let i = 0; i < rec.length; i++) rec[i] += nz[i];
    let r = null; try { r = analyse(rec, plan); } catch (e) { tried.push(`+${db}/${seed}: ${e.code}`); continue; }
    tried.push(`+${db}/${seed}: ${r.warnings.join(',')}`);
    if (r.warnings.includes('slip-detection-unreliable')) hit = { r, db, seed };
  }
  assert.ok(hit, `no inconclusive slip test produced: ${tried.join(' | ')}`);
  assert.equal(hit.r.verification, 'verified', `+${hit.db} dB seed ${hit.seed}: reasons ${hit.r.verificationReasons}`);
  assert.deepEqual(hit.r.verificationReasons, []);
});

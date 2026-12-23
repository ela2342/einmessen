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

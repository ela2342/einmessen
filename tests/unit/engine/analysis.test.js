// E3 analysis against the engine's own sim room (fast engine-level checks; the QE's independent S1–S15 live in tests/sim).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { analyse, slipTest, taper } from '../../../src/engine/analysis.js';
import { SimRoom } from '../../../src/engine/io/sim-room.js';

const fs = 48000;
function run(room, planPartial = {}, chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }], opts = {}) {
  const plan = buildPlan({ channels: chans, ...planPartial });
  const prog = buildProgram(plan);
  const tl = timeline(plan);
  const rec = new SimRoom(room).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  return { plan, rec, res: () => analyse(rec, plan, opts) };
}

test('single channel, integer delay, no noise: t_peak exact, |H| flat, SNR ≥ 100 dB (S1-like)', () => {
  const { res } = run({ channels: { 0: { delayMs: 10 } } }, {}, [{ out: 0, role: 'L' }]);
  const r = res();
  const c = r.channels[0];
  const tPeak = r.dShiftSamples + c.peakIdx;
  assert.ok(Math.abs(tPeak - 480) <= 0.01, `t_peak ${tPeak}`);
  assert.ok(Math.abs(r.driftPpm) < 0.005, `drift ${r.driftPpm}`);
  // |H̄| at 1 kHz and 15 kHz (bins) ≈ 1
  for (const f of [100, 1000, 15000]) {
    const k = Math.round(f * 65536 / fs), m = Math.hypot(c.hRe[k], c.hIm[k]);
    assert.ok(Math.abs(20 * Math.log10(m)) < 0.001, `|H| at ${f} Hz = ${20 * Math.log10(m)} dB`);
  }
  assert.ok(c.quality.q10Db >= 100, `Q10 ${c.quality.q10Db}`);
  assert.equal(c.polarity, 1);
});

test('3 channels with drift: delays, polarity, drift, residual', () => {
  const room = { driftPpm: -50, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5, gain: 0.8, polarity: -1 }, 2: { delayMs: 641.76 / 48, gain: 1.5 } } };
  const r = run(room, {}, [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'C' }]).res();
  assert.ok(Math.abs(r.driftPpm + 50) < 0.005, `drift ${r.driftPpm}`);
  assert.ok(Math.abs(r.residualDriftPpm) < 0.005, `residual ${r.residualDriftPpm}`);
  const t = r.channels.map((c) => r.dShiftSamples + c.peakIdx);
  assert.ok(Math.abs(t[1] - t[0] - 120) < 0.02, `R−L ${t[1] - t[0]}`);
  assert.ok(Math.abs(t[2] - t[0] - 161.76) < 0.02, `C−L ${t[2] - t[0]}`);
  assert.deepEqual(r.channels.map((c) => c.polarity), [1, -1, 1]);
  assert.ok(r.channels[1].polarityConfidence > 0.9);
});

test('E-26 clock slip of 1 sample is detected at the start, middle and end (S = 12 and S = 8)', () => {
  const base = { driftPpm: 8, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 }, 2: { delayMs: 13.37 } } };
  const segS = 2 * 65536 / fs;
  for (const [blocks, seg] of [[3, 1], [3, 6], [3, 10], [2, 1], [2, 6]]) {
    for (const samples of [1, -1]) {
      const room = { ...base, insertions: [{ atS: (seg + 0.3) * segS, samples }] };
      assert.throws(() => run(room, { blocks }, undefined).res(), (e) => e.code === 'clock-discontinuity',
        `slip ${samples} in segment ${seg}, B = ${blocks}`);
    }
  }
});

test('E-26 v1.2 slipTest: clean lags with noise → no slip; 1-sample step / edge → slip', () => {
  const t = Array.from({ length: 12 }, (_, s) => 72000 + s * 131072 + 98304);
  let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const lin = (s) => 3 + 8e-6 * t[s];
  const clean = [0, 1, 2].map(() => Float64Array.from(t, (_, s) => lin(s) + 0.05 * rnd()));
  const r0 = slipTest(clean, t);
  assert.equal(r0.slip, false, `false alarm δ ${r0.sizeSamples}`);
  assert.equal(r0.unreliable, false);
  for (const k of [1, 6, 11]) {
    const step = [0, 1, 2].map(() => Float64Array.from(t, (_, s) => lin(s) + (s >= k ? 1 : 0) + 0.05 * rnd()));
    const r = slipTest(step, t);
    assert.ok(r.slip, `step at ${k}: δ ${r.sizeSamples}`);
  }
  const noisy = [0].map(() => Float64Array.from(t, (_, s) => lin(s) + 0.5 * rnd()));
  assert.ok(slipTest(noisy, t).unreliable);
});

test('E-18 clipping → analysed and flagged input-clipping (audit set: kept, never refused); no signal → no-signal', () => {
  const c = run({ channels: { 0: { delayMs: 10, gain: 200 } } }, {}, [{ out: 0, role: 'L' }]).res();
  assert.ok(c.warnings.includes('input-clipping'), `warnings ${c.warnings}`); assert.ok(c.peakDbfs >= 20 * Math.log10(0.99));
  assert.throws(() => run({ channels: {} }, {}, [{ out: 0, role: 'L' }]).res(), (e) => e.code === 'no-signal');
});

test('E-21c latency 1.9 s beyond post-roll + suffix + T_pre → latency-exceeds-postroll; longer post-roll passes', () => {
  const room = { channels: { 0: { delayMs: 1900, lengthS: 2.0 } } };
  assert.throws(() => run(room, {}, [{ out: 0, role: 'L' }]).res(), (e) => e.code === 'latency-exceeds-postroll');
  const r = run(room, { tPostrollS: 2.5 }, [{ out: 0, role: 'L' }]).res();
  assert.ok(Math.abs(r.dShiftSamples + r.channels[0].peakIdx - 1900 * 48) < 0.1);
});

test('silent channel: SNR unbiased (≈ 0 dB), grade unusable; others fine', () => {
  const room = { noise: { rmsDbfs: -60, color: 'white', seed: 2 }, channels: { 0: { delayMs: 10 }, 2: { delayMs: 13 } } };
  const r = run(room).res();
  const silent = r.channels[1];
  assert.equal(silent.quality.grade, 'unusable');
  // mean over 1/3-oct bands of 10·log10(⟨|H̄|²⟩/⟨N̄⟩) ≈ 0 dB
  const L = 65536, vals = [];
  for (let f = 50; f < 16000; f *= Math.pow(2, 1 / 3)) {
    const k0 = Math.ceil(f * L / fs), k1 = Math.floor(f * Math.pow(2, 1 / 3) * L / fs);
    let h = 0, n = 0; for (let k = k0; k <= k1; k++) { h += silent.hRe[k] ** 2 + silent.hIm[k] ** 2; n += silent.sigma2[k] / 3; }
    vals.push(10 * Math.log10(h / n));
  }
  const mean = vals.reduce((a, b) => a + b) / vals.length;
  assert.ok(Math.abs(mean) < 1.5, `silent channel bias ${mean} dB`);
  assert.ok(r.channels[0].quality.grade === 'good');
  assert.ok(r.warnings.includes('channel-low-level'));
});

test('A3 hooks: disabling drift correction or the cyclic prefix degrades the result', () => {
  const room = { driftPpm: 50, channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 } } };
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
  const good = run(room, {}, chans).res().channels[0].quality.q10Db;
  const noDrift = run(room, {}, chans, { testHooks: { disableDriftCorrection: true } }).res().channels[0].quality.q10Db;
  const noPrefix = run(room, {}, chans, { testHooks: { disableCyclicPrefix: true } }).res().channels[0].quality.q10Db;
  assert.ok(good > 90 && noDrift < good - 40 && noPrefix < good - 40, `Q10 good ${good}, no drift ${noDrift}, no prefix ${noPrefix}`);
});

test('E-32 taper: 1 inside 20 Hz–20 kHz, 0 at/below 16 Hz and at/above 21 kHz', () => {
  assert.equal(taper(20), 1); assert.equal(taper(20000), 1); assert.equal(taper(16), 0); assert.equal(taper(21000), 0);
  assert.ok(taper(18) > 0 && taper(18) < 1);
});

test('S16-like: 1 and 2 channels of equal gain at ±100 ppm, B = 1 and B = 3 → ε within 0.005 ppm', () => {
  for (const [chans, B, ppm] of [[1, 1, 100], [2, 1, -100], [2, 3, 100], [2, 1, 50]]) {
    const room = { driftPpm: ppm, noise: { rmsDbfs: -75, color: 'pink', seed: 9 }, channels: { 0: { delayMs: 10 }, 1: { delayMs: 11 } } };
    const r = run(room, { blocks: B }, [{ out: 0, role: 'L' }, { out: 1, role: 'R' }].slice(0, chans)).res();
    assert.ok(Math.abs(r.driftPpm - ppm) < 0.005, `${chans} ch B ${B} ${ppm} ppm → ${r.driftPpm}`);
  }
});

test('E-23 v1.6 / audit set: B = 1 with channels disagreeing by > 0.5 ppm → analysed with the best estimate and the note drift-uncertain', () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }], blocks: 1 });
  const prog = buildProgram(plan), tl = timeline(plan), g = (i) => fadeGainAt(prog.fade, i);
  const a = new SimRoom({ driftPpm: 8, channels: { 0: { delayMs: 10 } } }).render(prog.buffers, -tl.preroll, tl.recFrames, g);
  const b = new SimRoom({ driftPpm: 10, channels: { 1: { delayMs: 11 } } }).render(prog.buffers, -tl.preroll, tl.recFrames, g);
  const rec = Float32Array.from(a, (v, i) => v + b[i]);
  const r = analyse(rec, plan);
  assert.ok(r.warnings.includes('drift-uncertain'), `warnings ${r.warnings}`);
  assert.ok(r.driftPpm >= 7 && r.driftPpm <= 11, `the best estimate lies between the channels' drifts: ${r.driftPpm}`);
});

test('S17-like (D-035): 44.1 and 96 kHz — drift, t_peak, Q10 as at 48 kHz; plan constants per rate', () => {
  for (const fs of [44100, 96000]) {
    const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
    const plan = buildPlan({ channels: chans, sampleRate: fs });
    assert.equal(plan.periodSamples, fs === 96000 ? 131072 : 65536);
    const prog = buildProgram(plan), tl = timeline(plan);
    const room = { driftPpm: 50, noise: { rmsDbfs: -80, color: 'pink', seed: 4 },
                   channels: { 0: { delayMs: 10 }, 1: { delayMs: 12.5 }, 2: { delayMs: 13, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }] } } };
    const rec = new SimRoom(room, fs).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
    const r = analyse(rec, plan);
    assert.ok(Math.abs(r.driftPpm - 50) < 0.005, `${fs}: drift ${r.driftPpm}`);
    const tL = (r.dShiftSamples + r.channels[0].peakIdx) / fs, tR = (r.dShiftSamples + r.channels[1].peakIdx) / fs;
    assert.ok(Math.abs(tL - 0.010) < 0.02 / fs && Math.abs(tR - tL - 0.0025) < 0.02 / fs, `${fs}: t_peak ${tL} ${tR}`);
    for (const c of r.channels) assert.ok(c.quality.q10Db > 50 && c.quality.grade === 'good', `${fs} ${c.role}: Q10 ${c.quality.q10Db}`);
  }
  assert.throws(() => buildPlan({ channels: [{ out: 0 }], sampleRate: 88200 }), (e) => e.code === 'sample-rate');
  assert.throws(() => buildPlan({ channels: [{ out: 0 }], sampleRate: 96000, periodSamples: 65536 }), (e) => e.code === 'period');
});

test('BUG-012 (S6/A6): one silent channel among three, white noise −30 dB re mic RMS → analysed normally, graded no signal, others unchanged', () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
  const plan = buildPlan({ channels: chans });
  const prog = buildProgram(plan), tl = timeline(plan);
  const irs = { 0: { delayMs: 10 }, 2: { delayMs: 13, filters: [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }] } };
  const clean = new SimRoom({ channels: irs }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  let s = 0; for (let i = tl.preroll; i < tl.preroll + tl.playFrames; i++) s += clean[i] ** 2;
  const rmsDb = 10 * Math.log10(s / tl.playFrames);
  const rec = new SimRoom({ channels: irs, noise: { rmsDbfs: rmsDb - 30, color: 'white', seed: 11 } }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const r = analyse(rec, plan);                                       // must not throw arrival-spread
  assert.equal(r.channels[1].quality.grade, 'unusable');
  assert.ok(r.channels[0].quality.grade !== 'unusable' && r.channels[2].quality.grade !== 'unusable');
  assert.ok(r.warnings.includes('channel-low-level'));
  assert.ok(Math.abs((r.dShiftSamples + r.channels[0].peakIdx) - 480) < 0.1);
});

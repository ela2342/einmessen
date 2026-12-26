// QE engine simulation acceptance (test-plan §2.1; engine-spec §8.2 S1–S16, Q-SENS, Q-SLIP).
// Truth comes from tests/lib/sim-room.js (independent reference simulator, 129-tap Kaiser resampler) and analytic DFTs.
// Engine under test: buildPlan / buildProgram (fades baked in, simulation only) / pure analyse().
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../src/engine/plan.js';
import { buildProgram, timeline, channelStimulus } from '../../src/engine/stimulus.js';
import { analyse } from '../../src/engine/analysis.js';
import { renderRoom, fracDelayIR } from '../lib/sim-room.js';
import { gaussian } from '../lib/rng.js';

const FS = 48000;
const CH3 = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'main' }];
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

/** Play `plan` through per-channel IRs (null = channel silent) and return the recording (index 0 = r = −preroll). */
function record(plan, irs, room = {}) {
  const tl = timeline(plan), prog = buildProgram(plan, { fadesInBuffer: true });
  const stimuli = plan.channels.map((c, i) => {
    const x = new Float64Array(tl.recFrames);
    if (irs[i]) x.set(prog.buffers.get(c.out), tl.preroll);
    return x;
  });
  const used = irs.map((h) => h ?? Float64Array.of(0));
  return { tl, ...renderRoom({ stimuli, irs: used, length: tl.recFrames, ...room }) };
}

/** Exact DFT of a real FIR at bin k of an L-point grid, delayed by `shift` samples. */
function dft(h, k, L, shift = 0) {
  let re = 0, im = 0;
  for (let n = 0; n < h.length; n++) { if (!h[n]) continue; const a = -2 * Math.PI * k * (n + shift) / L; re += h[n] * Math.cos(a); im += h[n] * Math.sin(a); }
  return [re, im];
}

/** 1/3-octave bands between 20 Hz and 20 kHz as bin ranges [k0, k1). */
function thirdOctaveBins(L) {
  const out = [];
  for (let fc = 20 * 2 ** (1 / 6); fc * 2 ** (1 / 6) <= 20000; fc *= 2 ** (1 / 3)) {
    const k0 = Math.ceil(fc * 2 ** (-1 / 6) * L / FS), k1 = Math.floor(fc * 2 ** (1 / 6) * L / FS) + 1;
    if (k1 > k0) out.push({ fc, k0, k1 });
  }
  return out;
}

/** NE_β per band (engine-spec §8.1): 10·log10(Σ|H_est − H_true|² / Σ|H_true|²). Truth bins cached per IR. */
function neBands(ch, h, L, shift = 0, step = 1) {
  return thirdOctaveBins(L).map(({ fc, k0, k1 }) => {
    let e = 0, s = 0;
    for (let k = k0; k < k1; k += step) {
      const [tr, ti] = dft(h, k, L, shift);
      e += (ch.hRe[k] - tr) ** 2 + (ch.hIm[k] - ti) ** 2; s += tr * tr + ti * ti;
    }
    return { fc, ne: db10(e / s) };
  });
}

const absPeak = (r, c) => r.dShiftSamples + r.channels[c].peakIdx;
const epsOf = (ppm) => 1 / (1 - ppm * 1e-6) - 1;      // lag growth for the simulator's t = i·(1 − ppm·1e-6)

test('S1: 1 ch, δ(n − 480), no drift, no noise → t_peak 480 ± 0.01, |H| ± 0.001 dB, phase ± 0.01°', () => {
  const plan = buildPlan({ channels: [CH3[0]] }), h = fracDelayIR(480, 1);
  const { mic } = record(plan, [h]);
  const r = analyse(mic, plan), c = r.channels[0], L = r.L;
  assert.ok(Math.abs(absPeak(r, 0) - 480) <= 0.01, `t_peak ${absPeak(r, 0)}`);
  let maxDb = 0, maxDeg = 0;
  for (let k = Math.ceil(20 * L / FS); k <= Math.floor(20000 * L / FS); k += 7) {
    const [tr, ti] = dft(h, k, L);
    const mag = Math.hypot(c.hRe[k], c.hIm[k]) / Math.hypot(tr, ti);
    maxDb = Math.max(maxDb, Math.abs(20 * Math.log10(mag)));
    const dp = Math.atan2(c.hIm[k] * tr - c.hRe[k] * ti, c.hRe[k] * tr + c.hIm[k] * ti) * 180 / Math.PI;
    maxDeg = Math.max(maxDeg, Math.abs(dp));
  }
  assert.ok(maxDb <= 0.001, `|H| error ${maxDb} dB`); assert.ok(maxDeg <= 0.01, `phase error ${maxDeg}°`);
  assert.ok(c.quality.q10Db >= 100, `SNR/Q10 ${c.quality.q10Db}`);
  assert.deepEqual(r.errors, []);
});

test('S2: 3 ch, delays 480/600/641.76, gains 1/0.8/1.5 → relative delays ± 0.01 samples, NE_β ≤ −80 dB', () => {
  const plan = buildPlan({ channels: CH3 }), D = [480, 600, 641.76], G = [1, 0.8, 1.5];
  const irs = D.map((d, i) => fracDelayIR(d, G[i]));
  const r = analyse(record(plan, irs).mic, plan);
  for (const c of [1, 2]) {
    const rel = absPeak(r, c) - absPeak(r, 0);
    assert.ok(Math.abs(rel - (D[c] - D[0])) <= 0.01, `ch${c} relative delay ${rel} vs ${D[c] - D[0]}`);
  }
  for (let c = 0; c < 3; c++) {
    const worst = Math.max(...neBands(r.channels[c], irs[c], r.L, 0, 5).map((b) => b.ne));
    assert.ok(worst <= -80, `ch${c} worst NE_β ${worst.toFixed(1)} dB`);
  }
});

test('S2/S6 crosstalk: only ch 0 plays, ch 1/2 analysed → ≤ −100 dB re ch 0', () => {
  const plan = buildPlan({ channels: CH3 });
  const r = analyse(record(plan, [fracDelayIR(480, 1), null, null]).mic, plan);
  const pow = (c) => { let s = 0; for (let k = r.kLo; k <= r.kHi; k++) s += c.hRe[k] ** 2 + c.hIm[k] ** 2; return s; };
  for (const c of [1, 2]) { const x = db10(pow(r.channels[c]) / pow(r.channels[0])); assert.ok(x <= -100, `crosstalk into ch${c}: ${x.toFixed(1)} dB`); }
});

for (const ppm of [-100, -50, -8, 8, 50, 100]) {
  test(`S3: drift ${ppm} ppm → |ε_est − ε| ≤ 0.005 ppm, relative ± 0.02, absolute ± 0.1 samples, NE_β ≤ −50 dB`, () => {
    const plan = buildPlan({ channels: CH3 }), D = [480, 600, 641.76], G = [1, 0.8, 1.5];
    const irs = D.map((d, i) => fracDelayIR(d, G[i]));
    const { mic, tl } = record(plan, irs, { ppm });
    const r = analyse(mic, plan), eps = epsOf(ppm);
    assert.ok(Math.abs(r.driftPpm - eps * 1e6) <= 0.005, `ε ${r.driftPpm} vs ${eps * 1e6}`);
    assert.ok(Math.abs(r.residualDriftPpm) <= 0.005, `ε_res ${r.residualDriftPpm}`);
    for (let c = 0; c < 3; c++) {
      const expAbs = D[c] + tl.preroll * eps;          // drift origin = recording start (worker-engine convention)
      assert.ok(Math.abs(absPeak(r, c) - expAbs) <= 0.1, `ch${c} absolute ${absPeak(r, c)} vs ${expAbs}`);
      if (c) assert.ok(Math.abs(absPeak(r, c) - absPeak(r, 0) - (D[c] - D[0])) <= 0.02, `ch${c} relative`);
      const shift = absPeak(r, 0) - D[0];               // compare after removing the common delay ("relative")
      const worst = Math.max(...neBands(r.channels[c], irs[c], r.L, shift, 9).map((b) => b.ne));
      assert.ok(worst <= -50, `ch${c} worst NE_β ${worst.toFixed(1)} dB`);
    }
  });
}

test('S16 (part): 2 channels with equal gain, ±100 ppm, B = 3 → ε ≤ 0.005 ppm', () => {
  for (const ppm of [100, -100]) {
    const plan = buildPlan({ channels: CH3.slice(0, 2) });
    const r = analyse(record(plan, [fracDelayIR(480, 1), fracDelayIR(530.3, 1)], { ppm }).mic, plan);
    assert.ok(Math.abs(r.driftPpm - epsOf(ppm) * 1e6) <= 0.005, `${ppm} ppm: ε ${r.driftPpm}`);
  }
});

test('S5a: white noise −30 dB re mic RMS → N̄ = truth ± 2 dB (1/3 oct), actual error = N̄ ± 2 dB, ε ± 0.05 ppm', () => {
  const plan = buildPlan({ channels: CH3 }), irs = [480, 600, 641.76].map((d, i) => fracDelayIR(d, [1, 0.8, 1.5][i]));
  const clean = record(plan, irs, { ppm: 50 });
  let s = 0; for (const v of clean.clean) s += v * v;
  const noiseRms = Math.sqrt(s / clean.clean.length) * 10 ** (-30 / 20);
  const { mic } = record(plan, irs, { ppm: 50, noise: { rms: noiseRms, seed: 77 } });
  const r = analyse(mic, plan), tl = timeline(plan), L = r.L, MB = tl.M * plan.blocks;
  assert.ok(Math.abs(r.driftPpm - epsOf(50) * 1e6) <= 0.05, `ε ${r.driftPpm}`);
  const shift = absPeak(r, 0) - 480;
  for (let c = 0; c < 3; c++) {
    const st = channelStimulus({ seed: plan.channels[c].seed, L, fs: FS, bandHz: plan.stimulusBandHz, levelDbfsRms: plan.levelDbfsRms, version: 1 });
    const ch = r.channels[c];
    for (const { fc, k0, k1 } of thirdOctaveBins(L)) {
      if (fc < 40 || fc > 16000) continue;             // stay clear of the stimulus band edges
      let nEst = 0, nTrue = 0, err = 0, n = 0;
      for (let k = k0; k < k1; k++) {                  // every bin: B = 3 gives only 4 dof per bin
        const X2 = st.Xre[k] ** 2 + st.Xim[k] ** 2;
        nTrue += (L * noiseRms ** 2) / (MB * X2);       // white noise: E|FFT_L|² = L·σ²
        nEst += ch.sigma2[k] / plan.blocks;
        const [tr, ti] = dft(irs[c], k, L, shift);
        err += (ch.hRe[k] - tr) ** 2 + (ch.hIm[k] - ti) ** 2; n++;
      }
      const dN = db10(nEst / nTrue), dE = db10(err / nEst);
      assert.ok(Math.abs(dN) <= 2, `ch${c} ${fc.toFixed(0)} Hz: N̄ ${dN.toFixed(2)} dB off truth`);
      assert.ok(Math.abs(dE) <= 2, `ch${c} ${fc.toFixed(0)} Hz: actual error vs N̄ ${dE.toFixed(2)} dB`);
    }
  }
});

test('S6: silent channel (plays 0, analysed) → band-mean 10·log10(⟨|H̄|²⟩/⟨N̄⟩) = 0 ± 1.5 dB, not graded good', () => {   // BUG-012 fixed 2026-12-22
  const plan = buildPlan({ channels: CH3 }), irs = [fracDelayIR(480, 1), null, fracDelayIR(641.76, 1.5)];
  const { clean } = record(plan, irs);
  let s = 0; for (const v of clean) s += v * v;
  const rms = Math.sqrt(s / clean.length) * 10 ** (-30 / 20);
  const r = analyse(record(plan, irs, { noise: { rms, seed: 5 } }).mic, plan), ch = r.channels[1];
  const vals = thirdOctaveBins(r.L).filter((b) => b.fc >= 40 && b.fc <= 16000).map(({ k0, k1 }) => {
    let h2 = 0, nb = 0; for (let k = k0; k < k1; k++) { h2 += ch.hRe[k] ** 2 + ch.hIm[k] ** 2; nb += ch.sigma2[k] / plan.blocks; }
    return db10(h2 / nb);
  });
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  assert.ok(Math.abs(mean) <= 1.5, `silent channel bias ${mean.toFixed(2)} dB`);
  assert.ok(ch.quality.q10Db < 3, `Q10 ${ch.quality.q10Db}`); assert.notEqual(ch.quality.grade, 'good');
});

function code(fn) { try { fn(); } catch (e) { return e.code ?? e.message; } return 'no error'; }

test('S11c / audit set: a sample at full scale → analysed, warning input-clipping', () => {
  const plan = buildPlan({ channels: [CH3[0]] });
  const { mic } = record(plan, [fracDelayIR(480, 1)]);
  mic[500000] = 1.0;
  const r = analyse(mic, plan);
  assert.ok(r.warnings.includes('input-clipping'), `warnings ${r.warnings}`);
});

for (const [at, n] of [[17 * FS, 1], [17 * FS, -1], [9 * FS, 4], [30 * FS, -64]]) {
  test(`Q-SLIP / S11a: clock slip of ${n} sample(s) at ${(at / FS).toFixed(0)} s → flagged invalid, never a silently wrong result`, () => {
    const plan = buildPlan({ channels: CH3 });
    const irs = [480, 600, 641.76].map((d, i) => fracDelayIR(d, [1, 0.8, 1.5][i]));
    const { mic } = record(plan, irs, { slips: [{ at, samples: n }] });
    let r = null; const c = code(() => { r = analyse(mic, plan); });
    // safety property: never a silently wrong result. engine-spec S11a names "clock discontinuity"; another
    // invalidating error is accepted here and listed in the test report.
    assert.notEqual(c, 'no error', `slip ${n}@${at}: analysed without error (warnings ${r?.warnings})`);
    if (c !== 'clock-discontinuity') console.log(`  note: slip ${n}@${at / FS}s → ${c} (not clock-discontinuity)`);
  });
}

test('Q-SENS (A3): disabling drift correction or the cyclic prefix degrades S3 at 50 ppm (tests are sensitive)', () => {
  const plan = buildPlan({ channels: CH3 }), D = [480, 600, 641.76];
  const irs = D.map((d, i) => fracDelayIR(d, [1, 0.8, 1.5][i]));
  const { mic } = record(plan, irs, { ppm: 50 });
  const worstNe = (r) => {
    const shift = absPeak(r, 0) - D[0];
    return Math.max(...[0, 1, 2].map((c) => Math.max(...neBands(r.channels[c], irs[c], r.L, shift, 17).map((b) => b.ne))));
  };
  const good = worstNe(analyse(mic, plan));
  for (const hook of ['disableDriftCorrection', 'disableCyclicPrefix']) {
    let bad; const c = code(() => { bad = worstNe(analyse(mic, plan, { testHooks: { [hook]: true } })); });
    if (c !== 'no error') continue;                    // refusing to produce a result is also "degraded"
    assert.ok(bad > -50 && bad > good + 20, `${hook}: worst NE_β ${bad.toFixed(1)} dB vs ${good.toFixed(1)} dB with it on`);
  }
});

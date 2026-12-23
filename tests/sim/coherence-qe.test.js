// QE US-001 "SNR and coherence per frequency, derived from the block-to-block variation" — the coherence part (E-35/E-36,
// engine display.snr): γ² = SNR_blk / (1 + SNR_blk), SNR_blk = Ŝ/σ² with numerator and denominator smoothed separately.
// Oracle: the TRUE per-bin signal power |H|² (exact DFT of the room IR) and the TRUE per-block noise variance of the H
// estimate for white mic noise, σ²_true = B·L·σ_n² / (M·B·|X_k|²) (as S5a), smoothed the same way (ratio of band sums).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../src/engine/plan.js';
import { buildProgram, timeline, channelStimulus } from '../../src/engine/stimulus.js';
import { analyse } from '../../src/engine/analysis.js';
import { display } from '../../src/engine/index.js';
import { toMeasurement } from '../../src/engine/result.js';
import { renderRoom, fracDelayIR } from '../lib/sim-room.js';

const FS = 48000;
const CH = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }];

function record(plan, irs, room = {}) {
  const tl = timeline(plan), prog = buildProgram(plan, { fadesInBuffer: true });
  const stimuli = plan.channels.map((c) => { const x = new Float64Array(tl.recFrames); x.set(prog.buffers.get(c.out), tl.preroll); return x; });
  return { tl, ...renderRoom({ stimuli, irs, length: tl.recFrames, ...room }) };
}
function dft2(h, k, L, shift = 0) { let re = 0, im = 0; for (let n = 0; n < h.length; n++) { if (!h[n]) continue; const a = -2 * Math.PI * k * (n + shift) / L; re += h[n] * Math.cos(a); im += h[n] * Math.sin(a); } return re * re + im * im; }

test('US-001 coherence: γ² per frequency matches the truth-based S/(S+σ²) within 0.05 from high to low SNR; noise-free → 1', () => {
  const plan = buildPlan({ channels: CH }), irs = [fracDelayIR(480, 1), fracDelayIR(600, 0.8)];
  const clean = record(plan, irs);
  let p = 0; for (const v of clean.clean) p += v * v;
  const micRms = Math.sqrt(p / clean.clean.length);
  // white mic noise 6 dB below the mic RMS: the pink stimulus gives high SNR in the bass and low SNR at HF → γ² sweeps 1 … ≪ 1
  const noiseRms = micRms * 10 ** (-6 / 20);
  const { mic } = record(plan, irs, { noise: { rms: noiseRms, seed: 91 } });
  const r = analyse(mic, plan), tl = timeline(plan), L = r.L, MB = tl.M * plan.blocks, B = plan.blocks;
  const rows = [];
  for (let c = 0; c < 2; c++) {
    const ch = r.channels[c], stored = toMeasurement({ result: r, plan, recording: null }).channels[c];   // as the app stores it
    const d = display.snr(stored, { sampleRate: FS });
    const st = channelStimulus({ seed: plan.channels[c].seed, L, fs: FS, bandHz: plan.stimulusBandHz, levelDbfsRms: plan.levelDbfsRms, version: 1 });
    const shift = r.dShiftSamples + ch.peakIdx - [480, 600][c];
    for (const f of [63, 250, 1000, 4000, 8000, 12500]) {
      const i = d.fHz.reduce((b, x, j) => (Math.abs(Math.log(x / f)) < Math.abs(Math.log(d.fHz[b] / f)) ? j : b), 0), fc = d.fHz[i];
      const w = Math.max(fc * (2 ** (1 / 24) - 2 ** (-1 / 24)) * L / FS, 5) / 2;      // the engine's max(1/12 oct, 5 bins)
      const k0 = Math.max(1, Math.round(fc * L / FS - w)), k1 = Math.round(fc * L / FS + w);
      let S = 0, N = 0;
      for (let k = k0; k <= k1; k++) {
        S += dft2(irs[c], k, L, shift);
        N += B * (L * noiseRms ** 2) / (MB * (st.Xre[k] ** 2 + st.Xim[k] ** 2));        // per-block variance σ² = B·N̄
      }
      const want = S / (S + N), got = d.coherence[i];
      rows.push(`ch${c} ${fc.toFixed(0)} Hz: γ² ${got.toFixed(3)} vs ${want.toFixed(3)}`);
      assert.ok(Math.abs(got - want) <= 0.05, rows[rows.length - 1]);
    }
  }
  // the sweep really covers high and low coherence (otherwise the test proves little)
  const vals = rows.map((s) => Number(/γ² ([\d.]+)/.exec(s)[1]));
  assert.ok(Math.max(...vals) > 0.95 && Math.min(...vals) < 0.75, `coherence range ${Math.min(...vals)}…${Math.max(...vals)}: ${rows.join('; ')}`);
  // noise-free: γ² → 1 everywhere in the band
  const r0 = analyse(clean.mic, plan), d0 = display.snr(toMeasurement({ result: r0, plan, recording: null }).channels[0], { sampleRate: FS });
  const band = [...d0.coherence].filter((_, j) => d0.fHz[j] >= 40 && d0.fHz[j] <= 16000);
  assert.ok(Math.min(...band) > 0.999, `noise-free γ² min ${Math.min(...band)}`);
});

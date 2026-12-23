// QE US-007 condition 6: the live-TF estimator (engine-spec v1.20 E-50…E-53, E-52a) against QE oracles.
// Inputs: the E-03 stimulus period (channelStimulus, hash-pinned in tests/fixtures/stimulus-hash.json) — everything else is
// QE-side: room IRs, convolution (tests/lib/signal), noise (tests/lib/rng), FFT of X, and the expected values from the spec
// formulas (N_eff recursion, MSC per display band, comb response, t_peak).
import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveTf, liveSmoothingOct } from '../../src/engine/live/tf.js';
import { channelStimulus } from '../../src/engine/stimulus.js';
import { convolve, fft } from '../lib/signal.js';
import { gaussian } from '../lib/rng.js';

const fs = 48000, L = 65536, SEED = 777, LEVEL = -40, HOP = 4800;
const period = () => channelStimulus({ seed: SEED, L, fs, bandHz: [16, 21000], levelDbfsRms: LEVEL }).period;

/** Mic = steady periodic stimulus (offset `phase`) through h, plus white Gaussian noise of RMS sigma (QE-generated). */
function mic({ h, seconds, sigma = 0, phase = 0, startFrame = 20000, seed = 5 }) {
  const p = period(), n = Math.round(seconds * fs) + h.length + L;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = p[(phase + i) % L];
  const y0 = convolve(x, h), g = gaussian(seed), total = Math.round(seconds * fs), y = new Float32Array(total);
  for (let i = 0; i < total; i++) y[i] = y0[i + h.length] + sigma * g();            // skip the convolution start-up (steady state)
  // stimulus sample at mic frame startFrame+i is phase + i + h.length (the h.length skip shifts the phase)
  return { y, startFrame, ref: { seed: SEED, levelDbfsRms: LEVEL, stimulusHpHz: null, L, startFrame, phaseOffset: (phase + h.length) % L, latencyFrames: 0 } };
}
function run(tfOpts, m, chunk = 4096) {
  const tf = new LiveTf({ fs, stimulus: m.ref, ...tfOpts });
  for (let o = 0; o < m.y.length; o += chunk) tf.push(m.startFrame + o, m.y.subarray(o, Math.min(m.y.length, o + chunk)));
  return tf.read();
}
const idx = (ev, f) => { let b = 0; for (let i = 0; i < ev.fHz.length; i++) if (Math.abs(Math.log(ev.fHz[i] / f)) < Math.abs(Math.log(ev.fHz[b] / f))) b = i; return b; };

/** E-52a: N_eff after n frames, from the spec formulas only. */
function nEffOracle(n, averaging) {
  const tau = averaging === 'inf' ? Infinity : averaging * L / fs, alpha = averaging === 'inf' ? 0 : 1 - Math.exp(-(HOP / fs) / tau);
  let S2 = 0;
  for (let k = 0; k < n; k++) { const a = averaging === 'inf' ? 1 / (k + 1) : Math.max(alpha, 1 / (k + 1)); S2 = (1 - a) ** 2 * S2 + a * a; }
  return (1 / S2) * HOP / L;
}

test('E-52a: N_eff equals the spec recursion for the frames actually averaged (averaging 1, 4, 16, ∞)', () => {
  const h = new Float64Array(64); h[10] = 1;
  for (const averaging of [1, 4, 16, 'inf']) {
    const ev = run({ averaging }, mic({ h, seconds: 14 }));
    const want = nEffOracle(ev.frames, averaging);
    assert.ok(ev.frames > 20, `${averaging}: ${ev.frames} frames averaged`);
    assert.ok(Math.abs(ev.nEff - want) < 1e-9 * want, `averaging ${averaging}: N_eff ${ev.nEff} vs spec ${want} (${ev.frames} frames)`);
    if (averaging !== 'inf') {   // the exponential window saturates: N_eff → (2 − α)/α · hop/L
      const a = 1 - Math.exp(-(HOP / fs) / (averaging * L / fs)), sat = ((2 - a) / a) * HOP / L;
      assert.ok(ev.nEff <= sat * (1 + 1e-9), `averaging ${averaging}: N_eff ${ev.nEff.toFixed(2)} ≤ saturation ${sat.toFixed(2)}`);
    }
  }
});

test('E-52: bias-corrected γ² matches the true MSC per display band at mid SNR (QE oracle from |X_k|² and σ²)', () => {
  const h = new Float64Array(256); h[200] = 1;                                   // gain 1, pure delay: |H_k|² = 1
  const p = period(), re = Float64Array.from(p), im = new Float64Array(L); fft(re, im);
  const X2 = Float64Array.from(re, (v, k) => v * v + im[k] * im[k]);
  // σ so that the per-bin frame SNR |X|²/(L σ²) is ≈ 1 around 1 kHz (pink: lower above, higher below)
  const k1k = Math.round(1000 * L / fs); let mid = 0; for (let k = k1k - 20; k <= k1k + 20; k++) mid += X2[k]; mid /= 41;
  const sigma = Math.sqrt(mid / L);
  const ev = run({ averaging: 'inf' }, mic({ h, seconds: 30, sigma, seed: 11 }));
  assert.ok(ev.nEff > 15, `N_eff ${ev.nEff.toFixed(1)}`);
  const rows = [];
  for (const f of [200, 500, 1000, 2000, 5000, 10000]) {
    const i = idx(ev, f), fc = ev.fHz[i], w = liveSmoothingOct(fc);
    const k0 = Math.ceil(fc * Math.pow(2, -w / 2) * L / fs), k1 = Math.floor(fc * Math.pow(2, w / 2) * L / fs);
    let num = 0, den = 0; for (let k = k0; k <= k1; k++) { num += 1; den += 1 + L * sigma * sigma / X2[k]; }
    const msc = num / den, got = ev.coherence[i];
    rows.push(`${f} Hz: γ² ${got.toFixed(3)} vs MSC ${msc.toFixed(3)}`);
    assert.ok(Math.abs(got - msc) < 0.03, rows[rows.length - 1]);
  }
  // and the ordering of pink vs white: coherence falls with frequency
  assert.ok(ev.coherence[idx(ev, 200)] > ev.coherence[idx(ev, 1000)] && ev.coherence[idx(ev, 1000)] > ev.coherence[idx(ev, 10000)], rows.join('; '));
});

test('E-50/E-53: a two-path room (direct 2.000 ms, reflection −6 dB at +3.1 ms): |H| = |1 + 0.5·e^(−jωT)| within 0.1 dB at 1/48 oct; delay = direct path ± 0.01 ms', () => {
  const D = 96, T = Math.round(0.0031 * fs), h = new Float64Array(D + T + 64); h[D] = 1; h[D + T] = 0.5;
  const m = mic({ h, seconds: 10, sigma: 1e-6, phase: 31337 });
  const ev = run({ averaging: 4, smoothing: 1 / 48 }, m);
  for (const f of [60, 100, 250, 400, 560]) {            // notches at (k + ½)/T ≈ 161, 484 Hz: test between them and away from them
    const i = idx(ev, f), fc = ev.fHz[i], want = 10 * Math.log10(1.25 + Math.cos(2 * Math.PI * fc * T / fs));
    assert.ok(Math.abs(ev.magDb[i] - want) < 0.1, `${fc.toFixed(1)} Hz: ${ev.magDb[i].toFixed(3)} vs ${want.toFixed(3)} dB`);
  }
  // the h.length skip in mic() moves the stimulus reference, not the acoustic delay: delayMs is the direct path
  assert.ok(Math.abs(ev.delayMs - D / fs * 1000) < 0.01, `delay ${ev.delayMs} ms vs ${(D / fs * 1000).toFixed(4)} ms`);
});

test('E-51: 50 ppm drift with noise at 30 dB SNR: drift ± 1 ppm, |H| 0 dB ± 0.2 dB to 10 kHz, no false clock-slip', () => {
  const D = 300, h = new Float64Array(D + 64); h[D] = 1;
  const p = period(); let ps = 0; for (const v of p) ps += v * v; const sigma = Math.sqrt(ps / L) * Math.pow(10, -30 / 20);
  // drift: mic frame i sees stimulus sample t = i/(1 + ε) − D (stimulus sample 0 leaves at startFrame). The period is band-limited and
  // exactly periodic, so a periodic Kaiser-windowed sinc (64 taps, β 9, 4096-phase table) evaluates it to < −100 dB.
  const eps = 50e-6, seconds = 24, total = Math.round(seconds * fs), g = gaussian(3), y = new Float32Array(total);
  const half = 32, beta = 9, PH = 4096, I0 = (x) => { let s0 = 1, t0 = 1; for (let k = 1; k < 40; k++) { t0 *= (x / (2 * k)) ** 2; s0 += t0; } return s0; };
  const table = Array.from({ length: PH + 1 }, (_, q) => Float64Array.from({ length: 2 * half }, (_, jj) => {
    const d = q / PH - (jj - half + 1), r = d / half, s0 = d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d);
    return Math.abs(r) < 1 ? s0 * I0(beta * Math.sqrt(1 - r * r)) / I0(beta) : 0;
  }));
  for (let i = 0; i < total; i++) {
    const t = i / (1 + eps) - D, n0 = Math.floor(t), w = table[Math.round((t - n0) * PH)];
    let v = 0; for (let jj = 0; jj < 2 * half; jj++) { const n = n0 + jj - half + 1; v += p[((n % L) + L) % L] * w[jj]; }
    y[i] = v + sigma * g();
  }
  const ev = run({ averaging: 'inf' }, { y, startFrame: 0, ref: { seed: SEED, levelDbfsRms: LEVEL, stimulusHpHz: null, L, startFrame: 0, phaseOffset: 0, latencyFrames: 0 } });
  assert.ok(Math.abs(ev.driftPpm - 50) < 1, `drift ${ev.driftPpm} ppm`);
  for (const f of [100, 1000, 5000, 10000]) assert.ok(Math.abs(ev.magDb[idx(ev, f)]) < 0.2, `${f} Hz: ${ev.magDb[idx(ev, f)].toFixed(3)} dB`);
  assert.ok(!ev.warnings.includes('clock-slip'), `warnings ${ev.warnings}`);
});

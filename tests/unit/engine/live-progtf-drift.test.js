// US-024 milestone 3: programme and mic on two input devices (two clocks, E-96 item 1 / E-57). The mic hears the
// programme through a clock with ratio 1 + ε (lag(m) = D − ε·m), plus an optional one-sample slip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgrammeTf } from '../../../src/engine/live/progtf.js';
import { channelIR, fftConvolve, coloredNoise } from '../../../src/engine/io/sim-room.js';
import { resampleDrift, kernelForRate } from '../../../src/engine/dsp/resample.js';

const fs = 48000, CH = 480;

function scene({ seconds, h, eps, slipAtS = null }) {
  const n = Math.round(seconds * fs);
  const L = coloredNoise(n + fs, 0.05, 'pink', 21), R = coloredNoise(n + fs, 0.05, 'pink', 22);
  const z = fftConvolve(Float64Array.from(L, (v, i) => v + R[i]), h);
  let y = resampleDrift(z.subarray(0, n + fs), eps, 0, kernelForRate(fs)).subarray(0, n);
  if (slipAtS !== null) { const c = Math.round(slipAtS * fs); const y2 = new Float64Array(n); y2.set(y.subarray(0, c)); y2.set(y.subarray(c - 1, n - 1), c); y = y2; }   // one sample repeated
  return { L: Float32Array.from(L.subarray(0, n)), R: Float32Array.from(R.subarray(0, n)), y: Float32Array.from(y), n };
}
function run(tf, sc) {
  const evs = [];
  for (let i = 0; i + CH <= sc.n; i += CH) {
    tf.pushProgramme(i, [sc.L.subarray(i, i + CH), sc.R.subarray(i, i + CH)]); tf.pushMic(i, sc.y.subarray(i, i + CH));
    if (i % (fs / 2) < CH) evs.push(tf.read(i / fs));
  }
  return evs;
}
const at = (e, fc) => e.fHz.findIndex((f) => f >= fc);
const D_MS = 120, h = channelIR({ delayMs: D_MS, gain: 0.7, filters: [{ type: 'hp', fHz: 40 }], lengthS: 0.2 }, fs);

for (const ppm of [-80, 40]) {
  test(`two devices, ${ppm} ppm: tracks the drift, keeps the TF and the HF coherence`, () => {
    const eps = ppm * 1e-6, secs = 40, sc = scene({ seconds: secs, h, eps });
    const tf = new ProgrammeTf({ fs, sameDevice: false });
    run(tf, sc);
    const e = tf.read(secs);
    assert.equal(e.clock, 'tracking');
    assert.ok(Math.abs(e.driftPpm - -ppm) < 3, `driftPpm ${e.driftPpm} (want ${-ppm})`);
    const want = D_MS - eps * secs * 1000;
    assert.ok(Math.abs(e.delayMs - want) < 0.05, `delay ${e.delayMs} want ${want}`);
    assert.ok(!e.warnings.includes('clock-slip'), e.warnings.join());
    for (const fc of [100, 1000, 5000, 10000]) {
      const g = at(e, fc);
      assert.ok(Math.abs(e.magDb[g] - 20 * Math.log10(0.7)) < 0.6, `|H| ${fc}: ${e.magDb[g]}`);
      assert.ok(e.coherence[g] > 0.9, `γ² ${fc}: ${e.coherence[g]}`);
    }
  });
}

test('the same drifting scene WITHOUT tracking loses the high-frequency coherence (tracking is what keeps it)', () => {
  const sc = scene({ seconds: 30, h, eps: -80e-6 });
  const tf = new ProgrammeTf({ fs, sameDevice: true });
  run(tf, sc);
  const e = tf.read(30);
  assert.ok(e.coherence === null || !(e.coherence[at(e, 10000)] > 0.9), `γ² 10k ${e.coherence?.[at(e, 10000)]}`);
});

test('a one-sample slip between the clocks → clock-slip, the averages restart, the lag follows', () => {
  const eps = 30e-6, secs = 40, sc = scene({ seconds: secs, h, eps, slipAtS: 24 });
  const tf = new ProgrammeTf({ fs, sameDevice: false });
  run(tf, sc);
  const e = tf.read(secs);
  assert.ok(e.warnings.includes('clock-slip'), e.warnings.join());
  const want = D_MS - eps * secs * 1000 + 1000 / fs;                   // the repeated sample delays the mic by one sample
  assert.ok(Math.abs(e.delayMs - want) < 0.05, `delay ${e.delayMs} want ${want}`);
  assert.ok(e.coherence[at(e, 10000)] > 0.9);
});

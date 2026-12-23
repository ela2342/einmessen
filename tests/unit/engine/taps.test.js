// PV-9 shared tap re-validation (src/contracts/taps.js): finite, ≤ 2.0 s, max gain ≤ 0.0 dB by ≥ 8× DFT; flag not trusted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTaps, validateFilterSet, maxGainDb, MAX_TAP_SECONDS } from '../../../src/contracts/taps.js';

const cutOnly = (n, seed = 1) => {   // a minimum-ish decaying filter scaled to max gain −0.5 dB
  let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const t = Float32Array.from({ length: n }, (_, i) => r() * Math.exp(-i / (n / 8)));
  const g = Math.pow(10, (-0.5 - maxGainDb(t, 48000).maxGainDb) / 20);
  return Float32Array.from(t, (v) => v * g);
};

test('cut-only filter passes; a gain of +0.001 dB anywhere is refused; the DFT catches an inter-bin peak', () => {
  const t = cutOnly(4096);
  const v = validateTaps(t, 48000);
  assert.ok(v.ok && Math.abs(v.maxGainDb + 0.5) < 0.01, JSON.stringify(v));
  const up = Float32Array.from(t, (x) => x * Math.pow(10, 0.501 / 20));
  assert.ok(!validateTaps(up, 48000).ok);
  const d = new Float32Array(16); d[0] = 1; assert.ok(validateTaps(d, 48000).ok, 'unit impulse = 0 dB exactly passes');
  const d2 = new Float32Array(16); d2[0] = 1; d2[1] = 1e-4; assert.ok(!validateTaps(d2, 48000).ok, '> 0 dB at DC refused');
});

test('non-finite taps and excessive length are refused per rate (2.0 s: 88200 / 96000 / 192000)', () => {
  const t = cutOnly(64); t[10] = NaN;
  assert.match(validateTaps(t, 48000).problems.join(), /non-finite/);
  for (const fs of [44100, 48000, 96000]) {
    const n = Math.round(MAX_TAP_SECONDS * fs);
    const ok = new Float32Array(n); ok[0] = 0.5;
    assert.ok(validateTaps(ok, fs).ok, `${n} taps at ${fs}`);
    const long = new Float32Array(n + 1); long[0] = 0.5;
    assert.match(validateTaps(long, fs).problems.join(), /exceed/);
  }
  assert.ok(!validateTaps(new Float32Array(8), 22050).ok);
});

test('validateFilterSet: cutOnlyPass is only a hint — true with a bad filter, or false, is refused', () => {
  const good = { out: 0, role: 'L', taps: cutOnly(1024), sampleRate: 48000 };
  const bad = { out: 1, role: 'R', taps: Float32Array.from(cutOnly(1024, 7), (x) => x * 2), sampleRate: 48000 };
  assert.ok(validateFilterSet({ filters: [good], checks: { cutOnlyPass: true } }).ok);
  const r = validateFilterSet({ filters: [good, bad], checks: { cutOnlyPass: true } });
  assert.ok(!r.ok && r.problems.some((p) => /contradicts/.test(p)));
  assert.ok(!validateFilterSet({ filters: [good], checks: { cutOnlyPass: false } }).ok);
});

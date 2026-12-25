// Perf (b) (team-lead; AD §34 PS-1…PS-4; QE): the governor's SP-3 sliding RMS via block sums. The previous
// implementation is kept HERE as the oracle; window starts are compared as sets, not only the maximum.
import test from 'node:test';
import assert from 'node:assert/strict';
import { maxWindowRmsDbfs, windowStarts, RMS_WINDOW, RMS_HOP, SafetyGovernor, pinkProgram, programFromPlan, liveTfProgram } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));
/** The previous implementation, verbatim (oracle). */
function oldStarts(from, to) {
  const n = to - from, W = Math.min(RMS_WINDOW, n);
  if (W <= 0) return { W, starts: [] };
  const starts = [];
  for (let o = from; o + W <= to; o += RMS_HOP) starts.push(o);
  if (starts[starts.length - 1] !== to - W) starts.push(to - W);
  return { W, starts };
}
function oldMax(buf, from, to) {
  const { W, starts } = oldStarts(from, to);
  if (W <= 0) return -Infinity;
  let worst = -Infinity;
  for (const o of starts) { let s = 0; for (let i = o; i < o + W; i++) s += buf[i] * buf[i]; worst = Math.max(worst, db10(s / W)); }
  return worst;
}
const rnd = (n, seed, amp = 0.05) => { const r = mulberry32(seed); return Float32Array.from({ length: n }, () => (r() - 0.5) * 2 * amp); };

test('window starts identical to the previous rule (QE #2 / PS-3) for edge lengths and offsets', () => {
  const W = RMS_WINDOW, H = RMS_HOP;
  for (const from of [0, 1, 2400, 4800])
    for (const n of [1, 100, W - 1, W, W + 1, W + H - 1, W + H, W + H + 1, 3 * H + W, 5 * H + W - 1, 10 * W + 7, 48000 * 3])
      assert.deepEqual(windowStarts(from, from + n), oldStarts(from, from + n), `from ${from}, n ${n}`);
  assert.deepEqual(windowStarts(5, 5), { W: 0, starts: [] });
});

test('maxWindowRmsDbfs equals the previous implementation within 1e-6 dB on random and edge signals', () => {
  const W = RMS_WINDOW, H = RMS_HOP;
  let seed = 1;
  for (const n of [100, W - 1, W, W + 1, W + H, 2 * W + 3, 7 * H + 5, 48000 * 4 + 17])
    for (const from of [0, 2400]) {
      const x = rnd(from + n + 2400, seed++, 0.01 + 0.09 * ((seed % 7) / 7));
      const a = maxWindowRmsDbfs(x, from, from + n), b = oldMax(x, from, from + n);
      assert.ok(Math.abs(a - b) < 1e-6, `n ${n} from ${from}: ${a} vs ${b}`);
    }
  // a single loud stretch that only the END-ALIGNED window fully contains
  const n = 5 * H + W + 1000, x = new Float32Array(n).fill(0.001);
  for (let i = n - 1500; i < n; i++) x[i] = 0.5;
  assert.ok(Math.abs(maxWindowRmsDbfs(x, 0, n) - oldMax(x, 0, n)) < 1e-6);
  assert.equal(maxWindowRmsDbfs(new Float32Array(W * 2), 0, W * 2), -3000, 'all zero → the db10 floor, as before');
});

test('fail closed (PS-1 / QE #1): NaN or ±Inf anywhere in [from, to) → +Infinity; outside the range → ignored', () => {
  const W = RMS_WINDOW;
  for (const bad of [NaN, Infinity, -Infinity]) for (const pos of [0, 5, W + 3, 3 * W - 1]) {
    const x = rnd(3 * W, 9); x[pos] = bad;
    assert.equal(maxWindowRmsDbfs(x, 0, 3 * W), Infinity, `${bad} at ${pos}`);
  }
  const y = rnd(3 * W, 9); y[3 * W - 1] = NaN;
  assert.ok(Number.isFinite(maxWindowRmsDbfs(y, 0, 3 * W - 1)), 'a NaN after `to` is outside the judged range');
});

test('the governor refuses a non-finite sample through the RMS rule alone (independent of the peak loop order)', () => {
  // direct: a regenerated program can't contain NaN, so exercise the decision line exactly as check() does
  const declared = -40, worst = maxWindowRmsDbfs(Float32Array.of(...rnd(70000, 3), NaN), 0, 70001);
  assert.ok(worst > declared + 0.01, 'NaN window is above any limit → refused');
});

test('accept/refuse at the cap boundary is unchanged: + 0.009 dB passes, + 0.011 dB is refused (scaled pink)', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const ctx = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
  const base = pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 3 });
  const b = base.buffers.get(0), F = 2400;
  const w = maxWindowRmsDbfs(b, F, b.length - F);
  for (const [extra, refused] of [[0.009, false], [0.011, true]]) {
    const k = Math.pow(10, (-35 + extra - w) / 20), y = Float32Array.from(b, (v) => v * k);
    const got = maxWindowRmsDbfs(y, F, y.length - F), old = oldMax(y, F, y.length - F);
    assert.ok(Math.abs(got - old) < 1e-6);
    assert.equal(got > -35 + 0.01, refused, `cap + ${extra}: ${got}`);
  }
  // and real programs keep passing the governor unchanged
  assert.ok(g.check(programFromPlan(buildPlan({ channels: [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }] })), ctx).checked);
  assert.ok(g.check(base, ctx).checked);
});

test('drift: 120 s at 96 kHz, block sums vs a naive float64 reference within 1e-6 dB', () => {
  const fs = 96000, n = 120 * fs, x = rnd(n, 77, 0.03);
  for (let i = n - 300000; i < n - 200000; i++) x[i] *= 3;                 // the loudest window near the end
  const got = maxWindowRmsDbfs(x, 0, n), old = oldMax(x, 0, n);
  assert.ok(Math.abs(got - old) < 1e-6, `${got} vs ${old}`);
  const live = liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 120 }), lb = live.buffers.get(0);
  assert.ok(Math.abs(maxWindowRmsDbfs(lb, 2400, lb.length - 2400) - oldMax(lb, 2400, lb.length - 2400)) < 1e-6);
});

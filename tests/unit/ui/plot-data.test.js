import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../../../src/ui/plot/data.js';

test('log ticks 20 Hz–20 kHz: labels 20 50 100 200 500 1k 2k 5k 10k 20k, majors at decades', () => {
  const t = d.logTicks(20, 20000);
  assert.deepEqual(t.filter((x) => x.label).map((x) => x.f), [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]);
  assert.deepEqual(t.filter((x) => x.major).map((x) => x.f), [100, 1000, 10000]);
  assert.equal(t[0].f, 20); assert.equal(t.at(-1).f, 20000);
});

test('linear ticks: nice steps, 6–10 lines', () => {
  assert.equal(d.niceStep(525), 100);
  const t = d.linTicks(-20, 500);
  assert.ok(t.length >= 5 && t.length <= 11); assert.ok(t.includes(0));
  assert.deepEqual(d.linTicks(-180, 180, 4, 90), [-180, -90, 0, 90, 180]);
});

test('min/max reduction keeps extremes per column and order', () => {
  const n = 100000, x = new Float64Array(n), y = new Float64Array(n);
  for (let i = 0; i < n; i++) { x[i] = 20 * 1000 ** (i / (n - 1)); y[i] = Math.sin(i / 3); }
  y[54321] = 10; y[12345] = -10;
  const r = d.reduceMinMax(x, y, { xmin: 20, xmax: 20000, columns: 500 });
  assert.ok(r.x.length <= 1000 && r.x.length > 500);
  assert.ok(r.y.includes(10) && r.y.includes(-10));
  for (let i = 1; i < r.x.length; i++) assert.ok(r.x[i] >= r.x[i - 1], 'x ascending');
  const small = d.reduceMinMax([10, 20, 30], [1, 2, 3], { xmin: 15, xmax: 40, columns: 100 });
  assert.deepEqual([...small.x], [20, 30]);
});

test('gaps survive reduction as NaN', () => {
  const n = 5000, x = Float64Array.from({ length: n }, (_, i) => 20 + i), y = Float64Array.from({ length: n }, (_, i) => (i > 2000 && i < 2500 ? NaN : 1));
  const r = d.reduceMinMax(x, y, { xmin: 20, xmax: 5100, columns: 100 });
  assert.ok([...r.y].some(Number.isNaN));
});

test('align: shared x passes through; different x merged with nulls', () => {
  const x = [1, 2, 3];
  assert.deepEqual(d.align([{ x, y: [1, NaN, 3] }, { x, y: [4, 5, 6] }]), [[1, 2, 3], [1, null, 3], [4, 5, 6]]);
  assert.deepEqual(d.align([{ x: [1, 3], y: [1, 3] }, { x: [2, 3], y: [2, 30] }]), [[1, 2, 3], [1, null, 3], [null, 2, 30]]);
});

test('fade by coherence: 100 % at ≥ 20 dB, 15 % at ≤ 0 dB, 6 buckets', () => {
  assert.equal(d.snrOpacity(25), 1); assert.equal(d.snrOpacity(20), 1);
  assert.equal(d.snrOpacity(0), 0.15); assert.equal(d.snrOpacity(-5), 0.15); assert.equal(d.snrOpacity(NaN), 0.15);
  const vals = new Set(Array.from({ length: 201 }, (_, i) => d.snrOpacity(i / 10)));
  assert.equal(vals.size, 6);
});

test('nearest index (log), magnitude fit, zoom', () => {
  const xs = [20, 40, 80, 160];
  assert.equal(d.nearestIndex(xs, 55), 1); assert.equal(d.nearestIndex(xs, 58), 2); assert.equal(d.nearestIndex(xs, 1), 0);
  assert.deepEqual(d.fitMagnitude([-60, -42.1, null, NaN]), [-90, -40]);
  const z = d.zoomRange([20, 20000], 632, 0.5);
  assert.ok(Math.abs(Math.log(z[0] * z[1]) - Math.log(20 * 20000) / 1 - (Math.log(632) * 2 - Math.log(20 * 20000)) * 0.5) < 1e-9);
  assert.deepEqual(d.zoomRange([20, 20000], 100, 4, { limits: [10, 24000] }), [10, 24000]);
  const lin = d.zoomRange([0, 100], 50, 0.5, { log: false });
  assert.deepEqual(lin, [25, 75]);
});

test('M5: spreadLabels keeps order, ≥ gap spacing, stays inside the plot', async () => {
  const { spreadLabels } = await import('../../../src/ui/plot/data.js');
  const y = spreadLabels([100, 101, 102], 12, 0, 1000);
  assert.deepEqual(y, [100, 112, 124]);
  const z = spreadLabels([995, 996, 10], 12, 0, 1000);
  assert.ok(z[0] >= 0 && z[1] <= 1000 && Math.abs(z[1] - z[0]) >= 12 && z[2] === 10);
});

test('M6: swatches carry the trace dash and alpha; peak hold is dotted 2-3 at 60 %', async () => {
  const { swatchCss, TRACE_STYLES } = await import('../../../src/ui/plot/styles.js');
  assert.deepEqual([TRACE_STYLES['peak-hold'].dash, TRACE_STYLES['peak-hold'].alpha], [[2, 3], 0.6]);
  assert.equal(swatchCss({ colour: '#fff', dash: [2, 3], alpha: 0.6 }), 'background:repeating-linear-gradient(90deg, #fff 0 2px, transparent 2px 5px);opacity:0.6');
  assert.equal(swatchCss({ colour: '#fff', dash: null, alpha: 1 }), 'background:#fff;opacity:1');
});

test('prediction window: fit around data with ≥ 20 dB, snapped to 5 dB', async () => {
  const { fitWindow } = await import('../../../src/ui/plot/data.js');
  assert.deepEqual(fitWindow([Float32Array.from([-10, 1.5]), Float32Array.from([-3])]), [-15, 5]);
  assert.deepEqual(fitWindow([Float32Array.from([-1, 0])]), [-10, 10]);   // narrow data: centred 20 dB
  assert.equal(fitWindow([Float32Array.from([NaN])]), null);
});

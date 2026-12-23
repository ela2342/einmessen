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

test('§13.3 coherence display: blank < 0.5, fade 0.5–0.9, full ≥ 0.9', async () => {
  const { coherenceOpacity } = await import('../../../src/ui/plot/data.js');
  assert.equal(coherenceOpacity(0.3), 0); assert.equal(coherenceOpacity(NaN), 0);
  assert.equal(coherenceOpacity(0.5), 0.2); assert.ok(Math.abs(coherenceOpacity(0.7) - 0.6) < 1e-9);
  assert.equal(coherenceOpacity(0.95), 1);
});

test('UX P1: the live RTA window keeps the mic in view (60 → 80 dB → follow the mic, programme clipped)', async () => {
  const { liveWindow } = await import('../../../src/ui/plot/data.js');
  assert.deepEqual(liveWindow(-50, null), { range: [-100, -40], clipped: false });
  assert.deepEqual(liveWindow(-50, -45), { range: [-100, -40], clipped: false }, 'both fit in 60 dB');
  assert.deepEqual(liveWindow(-80, -25), { range: [-100, -20], clipped: false }, 'widened to 80 dB');
  const r = liveWindow(-110, -25);
  assert.equal(r.clipped, true); assert.ok(r.range[0] < -110 && r.range[1] < -25, 'follows the mic, programme above');
});

test('§4.2: phase wraps become gaps (no vertical lines)', async () => {
  const { breakWraps } = await import('../../../src/ui/plot/data.js');
  const y = breakWraps([170, 178, -178, -170, -100]);
  assert.ok(Number.isNaN(y[2]) && y[1] === 178 && y[3] === -170);
});

test('stackHeights: the live TF stack (5/1/2) fits its host exactly, the coherence strip keeps its 60 px floor (UX L2)', () => {
  for (const total of [416, 476, 520, 300]) {
    const hs = d.stackHeights(total, [5, 1, 2]);
    assert.equal(hs.length, 3);
    assert.ok(hs.every((h) => h >= 60));
    assert.ok(hs.reduce((a, b) => a + b, 0) + 2 <= total, `sum + separators must fit ${total}: ${hs}`);
    assert.ok(hs[0] > hs[2] && hs[2] >= hs[1]);
  }
  assert.deepEqual(d.stackHeights(400, []), []);
  assert.equal(d.stackHeights(500, [1])[0], 500);
});

test('thinStep: a 60 px coherence strip gets 0 / 0.5 / 1, a tall panel keeps the 0.25 step', () => {
  assert.equal(d.thinStep(0, 1, 0.25, 3), 0.5);
  assert.equal(d.thinStep(0, 1, 0.25, 12), 0.25);
  assert.equal(d.thinStep(-180, 180, 90, 4), 180);
  assert.equal(d.thinStep(-180, 180, 90, 6), 90);
});

test('§9.B trace styles: topology drivers get their speaker palette colour and their way pattern; legacy roles unchanged', async () => {
  const S = await import('../../../src/ui/plot/styles.js');
  const theme = { channels: { L: '#l', R: '#r', Sub: '#s' }, palette: ['#p0', '#p1', '#p2', '#p3', '#p4', '#p5', '#p6', '#p7'], other: '#o', target: '#t', noise: '#n' };
  S.setDriverStyles({ 'Main L High': { palette: 0, way: 'high' }, 'Main R Mid': { palette: 1, way: 'mid' }, 'Main R Low': { palette: 1, way: 'low' } });
  assert.equal(S.styleFor(theme, { role: 'average', channelRole: 'Main L High' }).colour, '#p0');
  assert.deepEqual(S.styleFor(theme, { role: 'average', channelRole: 'Main L High' }).dash, [2, 3]);
  assert.deepEqual(S.styleFor(theme, { role: 'average', channelRole: 'Main R Mid' }).dash, [6, 3]);
  assert.equal(S.styleFor(theme, { role: 'average', channelRole: 'Main R Low' }).dash, null);
  assert.deepEqual(S.styleFor(theme, { role: 'target', channelRole: 'Main L High' }).dash, [6, 4]);   // role dashes win
  assert.equal(S.styleFor(theme, { role: 'average', channelRole: 'L' }).colour, '#l');
  assert.equal(S.styleFor(theme, { role: 'average', channelRole: 'unknown' }).colour, '#o');
  S.setDriverStyles({});
});

test('diffYRange: symmetric around 0, NaN ignored, ±10…±30 in 5 dB steps', () => {
  assert.deepEqual(d.diffYRange(Float32Array.from([NaN, 2, -3])), [-10, 10]);
  assert.deepEqual(d.diffYRange([-14.2, 6, NaN]), [-20, 20]);
  assert.deepEqual(d.diffYRange([80]), [-30, 30]);
  assert.deepEqual(d.diffYRange(null), [-10, 10]);
});

test('§13.3 compare: interpLog and the level-match offset (median over 500 Hz–2 kHz)', () => {
  const x = Float32Array.from([100, 1000, 10000]), y = Float32Array.from([0, 10, 20]);
  assert.ok(Math.abs(d.interpLog(x, y, Math.sqrt(1000 * 10000)) - 15) < 1e-6);
  assert.ok(Number.isNaN(d.interpLog(x, y, 50)));
  const xa = Float32Array.from({ length: 50 }, (_, i) => 20 * 1000 ** (i / 49));
  const ya = Float32Array.from(xa, () => -40), yb = Float32Array.from(xa, () => -12);
  assert.equal(d.levelMatchOffset(xa, ya, xa, yb), -28);
  assert.equal(d.levelMatchOffset(Float32Array.from([30, 40]), Float32Array.from([0, 0]), xa, yb), null);
});

test('stackHeights: per-panel floors (§15.4: 140 px plots, 60 px coherence strip)', () => {
  const hs = d.stackHeights(500, [3, 1.3, 1], [140, 140, 140]);
  assert.ok(hs.every((h) => h >= 140), String(hs));
  assert.ok(hs.reduce((a, b) => a + b, 0) + 2 <= 500);
  const h2 = d.stackHeights(300, [5, 1, 2], [140, 60, 140]);
  assert.ok(h2[1] >= 60 && h2[0] >= 140 && h2[2] >= 70);
});

test('fitStack (§15.4): the lowest-priority panels become tabs instead of shrinking below 140 px', () => {
  const P = (k) => ({ id: k, kind: k });
  const pick = ({ inline, tabs, active, shown }) => ({ inline, tabs, active, shown });
  const four = ['mag', 'phase', 'gd', 'snr'].map(P);
  assert.deepEqual(pick(d.fitStack(800, four)), { inline: ['mag', 'phase', 'gd', 'snr'], tabs: [], active: null, shown: ['mag', 'phase', 'gd', 'snr'] });
  // 4 × 140 + 3 = 563 doesn't fit 500: three slots → mag, snr inline; phase and gd share the bottom slot (phase first)
  assert.deepEqual(pick(d.fitStack(500, four, { tabBarPx: 24 })), { inline: ['mag', 'snr'], tabs: ['phase', 'gd'], active: 'phase', shown: ['mag', 'snr', 'phase'] });
  assert.deepEqual(d.fitStack(500, four, { tabBarPx: 24, active: 'gd' }).shown, ['mag', 'snr', 'gd']);
  // two slots: mag + one tab among the rest (priority order snr > phase > gd)
  assert.deepEqual(pick(d.fitStack(320, four, { tabBarPx: 24 })), { inline: ['mag'], tabs: ['snr', 'phase', 'gd'], active: 'snr', shown: ['mag', 'snr'] });
  // one slot: everything is a tab, magnitude first
  assert.deepEqual(pick(d.fitStack(150, four, { tabBarPx: 24 })), { inline: [], tabs: ['mag', 'snr', 'phase', 'gd'], active: 'mag', shown: ['mag'] });
  // display order of the inline panels follows the input, not the priority
  assert.deepEqual(d.fitStack(500, ['phase', 'mag', 'snr', 'gd'].map(P)).inline, ['mag', 'snr']);
  // a single panel never becomes a tab
  assert.deepEqual(d.fitStack(100, [P('mag')]).tabs, []);
  assert.deepEqual(d.fitStack(0, []).shown, []);
});

test('fitStack (§15.3): the live TF coherence strip stays with magnitude; phase becomes the tab', () => {
  const live = [{ id: 'ltf-mag', kind: 'mag' }, { id: 'ltf-coh', kind: 'coh' }, { id: 'ltf-ph', kind: 'phase' }];
  assert.deepEqual(d.fitStack(420, live).tabs, [], 'mag 140 + coh 60 + phase 140 + 2 fits 420');
  const f = d.fitStack(330, live, { tabBarPx: 24 });
  assert.deepEqual(f.tabs, ['ltf-mag', 'ltf-ph']);
  assert.deepEqual(f.shown, ['ltf-mag', 'ltf-coh'], 'the magnitude tab shows magnitude + coherence');
  assert.deepEqual(d.fitStack(330, live, { tabBarPx: 24, active: 'ltf-ph' }).shown, ['ltf-ph']);
});

test('freqLabelTicks (§15.4): ≥ 6 labels at ≥ 600 px, 20/100/1k/10k narrower, never fewer than 2', () => {
  const wide = d.freqLabelTicks(20, 20000, 800);
  assert.ok(wide.length >= 6, String(wide));
  assert.deepEqual(d.freqLabelTicks(20, 20000, 400), [20, 100, 1000, 10000]);
  const zoom = d.freqLabelTicks(30, 90, 300);   // no decade inside: keep the 1/2/5 labels
  assert.deepEqual(zoom, [50]);
  assert.deepEqual(d.freqLabelTicks(80, 500, 300), [100, 200, 500]);
});

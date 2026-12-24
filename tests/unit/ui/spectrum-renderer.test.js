// Live spectrum renderer (owner request 2026-12-24, ported from mugge): pure helpers + the draw loop on a fake canvas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildColorLut, pixelLogF, resampleLogF, createAutoRange, createPeakHold, createSpectrumRenderer, PEAK } from '../../../src/ui/plot/spectrum-renderer.js';

function fakeCanvas(w = 800, h = 200) {
  const calls = { fillRect: 0, stroke: 0, fillText: [], fillStyles: new Set() };
  const ctx = new Proxy({}, {
    get(t, k) {
      if (k === 'fillRect') return () => { calls.fillRect++; calls.fillStyles.add(t.fillStyle); };
      if (k === 'stroke') return () => { calls.stroke++; };
      if (k === 'fillText') return (s) => { calls.fillText.push(String(s)); };
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { calls, canvas: { width: 0, height: 0, getBoundingClientRect: () => ({ width: w, height: h }), getContext: () => ctx } };
}
const bands24 = () => { const f = []; for (let k = -240; k <= 239; k++) { const fc = 1000 * 2 ** (k / 24); if (fc >= 20 && fc <= 20000) f.push(fc); } return Float32Array.from(f); };
function fakeRaf() { const q = []; return { raf: (cb) => { q.push(cb); return q.length; }, caf: () => {}, step: (n) => { for (let i = 0; i < n && q.length; i++) q.shift()(); } }; }

test('colour LUT: 256 entries from deep blue to white (mugge stops)', () => {
  const lut = buildColorLut();
  assert.equal(lut.length, 256);
  assert.equal(lut[0], 'rgba(20,22,55,0.80)');
  assert.equal(lut[255], 'rgba(255,255,255,0.95)');
});

test('resampleLogF: linear in log f between bands; NaN outside the data or next to a non-finite band', () => {
  const pix = pixelLogF(5, 100, 1600);   // 100, 200, 400, 800, 1600 Hz
  const out = resampleLogF(Float32Array.from([100, 400, 1600]), Float32Array.from([-60, -40, -20]), pix);
  assert.deepEqual([...out].map((v) => Math.round(v * 10) / 10), [-60, -50, -40, -30, -20]);
  const gap = resampleLogF(Float32Array.from([100, 400, 1600]), [-60, NaN, -20], pix);
  assert.ok([...gap].every((v) => Number.isNaN(v) || v === -60 || v === -20));
  const wide = resampleLogF(Float32Array.from([200, 800]), [-50, -30], pixelLogF(5, 100, 1600));
  assert.ok(Number.isNaN(wide[0]) && Number.isNaN(wide[4]), 'no extrapolation');
});

test('auto-range: snaps to 12 dB, at least 36 dB tall, never above 0 dBFS; follows a louder signal quickly', () => {
  const ar = createAutoRange();
  const quiet = new Float64Array(100).fill(-70);
  ar.update(quiet, 1 / 60);
  let [lo, hi] = ar.range();
  assert.ok(hi <= 0 && hi - lo >= 36, `${lo} ${hi}`);
  assert.equal(hi, -60, 'the first signal sets the range at once: −70 + 6 dB margin, snapped up to 12 dB');
  assert.equal(Math.abs(lo % 12), 0);
  for (let i = 0; i < 600; i++) ar.update(quiet, 1 / 60);
  assert.deepEqual(ar.range(), [lo, hi], 'steady signal: steady axis');
  const loud = new Float64Array(100).fill(-20);
  for (let i = 0; i < 60; i++) ar.update(loud, 1 / 60);   // 1 s
  [lo, hi] = ar.range();
  assert.ok(hi >= -14, `attack ≤ 1 s: ${hi}`);
});

test('peak hold: holds 2 s, then falls 20 dB/s; NaN where nothing was held', () => {
  const p = createPeakHold(3);
  p.update([-10, NaN, -30], 0);
  p.update([-40, NaN, -40], 1000);
  assert.ok(Math.abs(p.line(1000)[0] - -10) < 6, 'held (smoothing mixes neighbours)');
  const late = p.line(PEAK.holdMs + 1000)[2];
  assert.ok(late < -30 - 15, `decayed: ${late}`);
  assert.ok(Number.isNaN(p.line(0)[1]));
});

test('draw loop: coloured columns + outline + peak line + labels from the caller; no signal → the caller\'s text only', () => {
  const { canvas, calls } = fakeCanvas();
  const r = fakeRaf();
  let t = 0;
  const s = createSpectrumRenderer({ canvas, raf: r.raf, caf: r.caf, now: () => (t += 16.7), dpr: 1, labels: { noSignal: 'Open audio to see the spectrum', unit: 'dBFS', freqUnit: 'Hz' } });
  s.start(); r.step(2);
  assert.ok(calls.fillText.includes('Open audio to see the spectrum'));
  assert.ok(calls.fillText.includes('dBFS') && calls.fillText.includes('1k'));
  assert.equal(calls.fillText.filter((x) => /Hz/.test(x)).length / calls.fillText.filter((x) => x === '1k').length, 1, 'Hz once per frame');
  assert.ok(calls.fillText.includes('20k Hz'));
  assert.ok(calls.fillText.some((x) => /^−\d+$/.test(x)), 'dB labels with a real minus sign');
  const f = bands24(), db = Float32Array.from(f, (x) => -40 - 10 * Math.log10(x / 100));
  calls.fillRect = 0; calls.stroke = 0; calls.fillStyles.clear();
  s.setData({ fHz: f, dbfs: db }); r.step(30);
  assert.ok(calls.fillRect > 30 * 600, `one column per pixel per frame: ${calls.fillRect}`);
  assert.ok(calls.fillStyles.size > 10, `colour gradient: ${calls.fillStyles.size} colours`);
  assert.ok(calls.stroke >= 30 * 2);
  s.setData(null); calls.fillText.length = 0; r.step(1);
  assert.ok(calls.fillText.includes('Open audio to see the spectrum'));
  s.stop(); const before = s.stats().frames; r.step(5);
  assert.equal(s.stats().frames, before, 'stopped: no more frames');
});

test('glide: a step in the data is approached smoothly over frames, not jumped', () => {
  const { canvas } = fakeCanvas(400, 100);
  const r = fakeRaf();
  let t = 0;
  const s = createSpectrumRenderer({ canvas, raf: r.raf, caf: r.caf, now: () => (t += 16.7), dpr: 1 });
  const f = bands24();
  s.setData({ fHz: f, dbfs: new Float32Array(f.length).fill(-80) }); s.start(); r.step(120);
  assert.ok(Math.abs(s.stats().maxShownDb - -80) < 0.01);
  s.setData({ fHz: f, dbfs: new Float32Array(f.length).fill(-20) }); r.step(1);
  const m1 = s.stats().maxShownDb;
  assert.ok(m1 > -80 && m1 < -40, `one frame later: part way, not a jump (${m1})`);
  r.step(15);
  assert.ok(s.stats().maxShownDb > -21, `there within 0.25 s: ${s.stats().maxShownDb}`);
  s.setData({ fHz: f, dbfs: new Float32Array(f.length).fill(-80) }); r.step(3);
  assert.ok(s.stats().maxShownDb > -60, 'falls slower than it rises');
});

test('performance: a 1200 px frame costs well under a 30 fps budget in JS (fake canvas)', () => {
  const { canvas } = fakeCanvas(1200, 240);
  const r = fakeRaf();
  let t = 0;
  const s = createSpectrumRenderer({ canvas, raf: r.raf, caf: r.caf, now: () => (t += 16.7), dpr: 2 });
  const f = bands24();
  s.start();
  const t0 = performance.now();
  for (let i = 0; i < 300; i++) { s.setData({ fHz: f, dbfs: Float32Array.from(f, (x, k) => -50 + 10 * Math.sin(k / 7 + i / 5)) }); r.step(1); }
  const per = (performance.now() - t0) / 300;
  console.log(`renderer JS: ${per.toFixed(2)} ms per 1200 px frame`);
  assert.ok(per < 8, `${per.toFixed(2)} ms per frame`);
});

test('owner 2026-12-24: setAxis shows ≈ dB SPL labels (dBFS + offset); the curve itself is unchanged', () => {
  const { canvas, calls } = fakeCanvas();
  const r = fakeRaf();
  let t = 0;
  const s = createSpectrumRenderer({ canvas, raf: r.raf, caf: r.caf, now: () => (t += 16.7), dpr: 1, labels: { unit: 'dBFS', freqUnit: 'Hz' } });
  const f = bands24();
  s.setData({ fHz: f, dbfs: new Float32Array(f.length).fill(-60) }); s.start(); r.step(3);
  assert.ok(calls.fillText.includes('dBFS'));
  assert.ok(calls.fillText.some((x) => /^−\d+$/.test(x)));
  calls.fillText.length = 0;
  s.setAxis(120, '≈ dB SPL'); r.step(2);
  assert.ok(calls.fillText.includes('≈ dB SPL'));
  assert.ok(calls.fillText.some((x) => /^\d+$/.test(x) && Number(x) > 40), `SPL labels: ${calls.fillText.join(' ')}`);
  s.setAxis(null, null); calls.fillText.length = 0; r.step(2);
  assert.ok(calls.fillText.includes('dBFS'), 'back to dBFS without a cal');
});

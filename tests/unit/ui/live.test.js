import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlm, subscribeLive } from '../../../src/ui/services/live.js';

test('SLM stand-in: slow level converges, Leq is the energy mean, peak and clip latch, reset with undo', () => {
  const s = createSlm();
  let t = 0;
  for (let i = 0; i < 100; i++) { s.push({ rmsDbfs: -40, peakDbfs: -30 }, t); t += 100; }
  assert.ok(Math.abs(s.get().ls + 40) < 0.01);
  for (let i = 0; i < 100; i++) { s.push({ rmsDbfs: -30, peakDbfs: -0.5 }, t); t += 100; }
  const g = s.get();
  assert.ok(Math.abs(g.leq - 10 * Math.log10((1e-4 + 1e-3) / 2)) < 0.1, `leq ${g.leq}`);
  assert.equal(g.peak, -0.5); assert.ok(g.clipAt !== null);
  const undo = s.reset(t);
  assert.equal(s.get().leq, null); assert.equal(s.get().peak, null);
  undo(); assert.equal(s.get().peak, -0.5);
  s.clearClip(); assert.equal(s.get().clipAt, null);
});

test('subscribeLive falls back to the adapter meter (stand-in) and unsubscribes', () => {
  let cb = null, off = false;
  const adapter = { meter: (f) => { cb = f; return () => { off = true; }; } };
  const got = [];
  const sub = subscribeLive(adapter, (x) => got.push(x));
  assert.equal(sub.source, 'stand-in');
  cb({ rmsDbfs: -50, peakDbfs: -40 });
  assert.equal(got[0].source, 'stand-in'); assert.ok(Math.abs(got[0].slm.ls + 50) < 1e-9);
  sub.unsubscribe(); assert.ok(off);
});

test('subscribeLive uses the engine createLive API (architecture §13.1) when present', () => {
  const subs = {};
  const live = { attach: (a) => { live.attached = a; }, subscribe: (spec, cb) => { const k = spec.layer === 'slm' && spec.weighting === 'Z' ? 'meter' : spec.layer; subs[k] = cb; return () => { delete subs[k]; }; }, reset: (l) => { (live.resets ||= []).push(l); } };
  const adapter = { raw: { id: 'raw' }, engine: { createLive: () => live } };
  const got = [];
  const sub = subscribeLive(adapter, (x) => got.push(x));
  assert.equal(sub.source, 'engine'); assert.equal(live.attached.id, 'raw');
  subs.slm({ levelDbfs: -40, leqDbfs: -42, lcpeakDbfs: -0.5, splOffsetDb: null, weighting: 'A', timeWeighting: 'S', at: 5 });
  assert.equal(got.at(-1).slm.ls, -40); assert.equal(got.at(-1).slm.leq, -42); assert.equal(got.at(-1).slm.clipAt, 5);
  subs.meter({ levelDbfs: -37, at: Date.now() });
  assert.equal(got.at(-1).meter.rmsDbfs, -37, 'BUG-021: Z/Fast meter from the same live pipeline');
  subs.rta({ fHz: [100], dbfs: [-50], calibrated: true, micCalSha: 'x' });
  assert.equal(got.at(-1).rta.calibrated, true);
  sub.reset(); assert.deepEqual(live.resets, ['slm', 'rta']);
  sub.unsubscribe(); assert.deepEqual(Object.keys(subs), []);
});

test('limitedBands: contiguous resolution-limited RTA bands merge into hatched x-bands', async () => {
  const { limitedBands } = await import('../../../src/ui/services/live.js');
  const fHz = Float32Array.from([20, 25, 31.5, 40, 50]);
  const b = limitedBands({ fHz, bands: 3, resolutionLimited: Uint8Array.from([1, 1, 0, 1, 0]) });
  assert.equal(b.length, 2);
  assert.ok(Math.abs(b[0].x0 - 20 / 2 ** (1 / 6)) < 1e-3 && Math.abs(b[0].x1 - 25 * 2 ** (1 / 6)) < 1e-3);
  assert.equal(b[1].label, 'resolution-limited');
  assert.deepEqual(limitedBands(null), []);
});

test('M1/M2: SPL labels follow the one weighting/time setting; the peak is always LCpeak', async () => {
  const { splLabels } = await import('../../../src/ui/services/live.js');
  assert.deepEqual(splLabels({ weighting: 'A', time: 'S' }), { ls: 'LAS', leq: 'LAeq', peak: 'LCpeak', unit: 'dBFS(A) · Slow · relative' });
  assert.deepEqual(splLabels({ weighting: 'Z', time: 'F' }), { ls: 'LZF', leq: 'LZeq', peak: 'LCpeak', unit: 'dBFS(Z) · Fast · relative' });
});

test('subscribeLive passes the weighting/time setting to the engine SLM', () => {
  const specs = [];
  const live = { attach() {}, subscribe: (spec) => { specs.push(spec); return () => {}; }, reset() {} };
  const adapter = { raw: {}, engine: { createLive: () => live } };
  subscribeLive(adapter, () => {}, { weighting: 'C', time: 'F' });
  assert.deepEqual([specs[0].weighting, specs[0].timeWeighting], ['C', 'F']);
});

test('UX R4: programSpectrum of a pink program gives the dock its output line (≈ L − 14.9 dB per band)', async () => {
  let eng = null; try { eng = await import('../../../src/engine/index.js'); } catch { return; }
  if (!eng.programSpectrum) return;
  const sp = eng.programSpectrum(eng.pinkProgram({ out: 1, levelDbfsRms: -45, durationS: 2 }));
  const b = sp[1] || sp['1'];
  assert.ok(b && b.fHz.length === 31);
  const mid = b.dbfs[Math.floor(b.dbfs.length / 2)];
  assert.ok(Math.abs(mid - (-45 - 14.9)) < 2, `mid band ${mid}`);
});

test('BUG-021: the live meter carries the ~100 ms sample peak (peakRecentDbfs) for every adapter', () => {
  const subs = {};
  const live = { attach() {}, subscribe: (spec, cb) => { const k = spec.layer === 'slm' && spec.weighting === 'Z' ? 'meter' : spec.layer; subs[k] = cb; return () => {}; }, reset() {} };
  const got = [];
  subscribeLive({ raw: {}, engine: { createLive: () => live } }, (x) => got.push(x));
  subs.meter({ levelDbfs: -40, peakRecentDbfs: -28 });
  assert.equal(got.at(-1).meter.peakDbfs, -28);
});

test('§13.2: subscribeLive forwards programme-rta (sum) and programme-slm as `programme`', () => {
  const subs = {};
  const live = { attach() {}, subscribe: (spec, cb) => { const k = spec.layer === 'slm' && spec.weighting === 'Z' ? 'meter' : spec.layer; subs[k] = cb; subs[`${k}:spec`] = spec; return () => {}; }, reset() {} };
  const got = [];
  subscribeLive({ raw: {}, engine: { createLive: () => live } }, (x) => got.push(x));
  assert.equal(subs['programme-rta:spec'].channel, 'sum');
  subs['programme-rta']({ layer: 'programme-rta', fHz: [100], dbfs: [-40], source: 'programme' });
  assert.equal(got.at(-1).programme.rta.dbfs[0], -40);
  subs['programme-slm']({ layer: 'programme-slm', perChannel: [{ channel: 2, levelDbfs: -20 }] });
  assert.equal(got.at(-1).programme.slm.perChannel[0].levelDbfs, -20);
});

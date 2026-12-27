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
  const live = { attach: (a) => { live.attached = a; }, subscribe: (spec, cb) => { const k = spec.layer === 'slm' ? `slm${spec.weighting}${spec.timeWeighting}` : spec.layer; subs[k] = cb; return () => { delete subs[k]; }; }, reset: (l) => { (live.resets ||= []).push(l); } };
  const adapter = { raw: { id: 'raw' }, engine: { createLive: () => live } };
  const got = [];
  const sub = subscribeLive(adapter, (x) => got.push(x));
  assert.equal(sub.source, 'engine'); assert.equal(live.attached.id, 'raw');
  subs.slmAS({ levelDbfs: -40, leqDbfs: -42, lcpeakDbfs: -0.5, splOffsetDb: null, weighting: 'A', timeWeighting: 'S', at: 5 });
  assert.equal(got.at(-1).slm.ls, -40); assert.equal(got.at(-1).slm.leq, -42); assert.equal(got.at(-1).slm.clipAt, 5);
  subs.slmZF({ levelDbfs: -37, at: Date.now() });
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

test('BUG-100 follow-up: all six weighting × time SLMs run on the one pipeline; the setting picks one, select() switches at once', () => {
  const subs = {};
  const live = { attach() {}, subscribe: (spec, cb) => { if (spec.layer === 'slm') subs[`${spec.weighting}${spec.timeWeighting}`] = cb; return () => { delete subs[`${spec.weighting}${spec.timeWeighting}`]; }; }, reset() {} };
  const got = [];
  const sub = subscribeLive({ raw: {}, engine: { createLive: () => live } }, (x) => got.push(x), { weighting: 'C', time: 'F' });
  assert.deepEqual(Object.keys(subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS']);
  const ev = (w, t, l, spl) => ({ levelDbfs: l, leqDbfs: l - 1, lcpeakDbfs: -20, weighting: w, timeWeighting: t, spl, splStatus: 'provisional' });
  subs.AS(ev('A', 'S', -50, 44)); subs.ZS(ev('Z', 'S', -45, 49)); subs.CF(ev('C', 'F', -47, 47));
  assert.equal(got.at(-1).slm.ls, -47, 'the chosen C/Fast figure');
  assert.equal(got.at(-1).slm.peak, -20, 'LCpeak from one weighting-independent source');
  sub.select({ weighting: 'Z', time: 'S' });
  assert.equal(got.at(-1).slm.ls, -45, 'Z/Slow shows at once, from the meter that was already running');
  assert.equal(got.at(-1).slm.spl, 49); assert.equal(got.at(-1).slm.splStatus, 'provisional', 'the SPL stays: no "relative" flash');
  const n = got.length; subs.CF(ev('C', 'F', -30, 64));
  assert.equal(got.length, n, 'an unselected combination emits nothing (Z/Fast feeds the mic meter only)');
  sub.select({ weighting: 'A', time: 'F' });
  assert.equal(got.at(-1).slm, null, 'no reading yet for a combination that has not reported');
  sub.unsubscribe(); assert.deepEqual(Object.keys(subs), []);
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
  const live = { attach() {}, subscribe: (spec, cb) => { const k = spec.layer === 'slm' ? `slm${spec.weighting}${spec.timeWeighting}` : spec.layer; subs[k] = cb; return () => {}; }, reset() {} };
  const got = [];
  subscribeLive({ raw: {}, engine: { createLive: () => live } }, (x) => got.push(x));
  subs.slmZF({ levelDbfs: -40, peakRecentDbfs: -28 });
  assert.equal(got.at(-1).meter.peakDbfs, -28);
});

test('§13.2: subscribeLive forwards programme-rta (sum) and programme-slm as `programme`', () => {
  const subs = {};
  const live = { attach() {}, subscribe: (spec, cb) => { const k = spec.layer === 'slm' ? `slm${spec.weighting}${spec.timeWeighting}` : spec.layer; subs[k] = cb; subs[`${k}:spec`] = spec; return () => {}; }, reset() {} };
  const got = [];
  subscribeLive({ raw: {}, engine: { createLive: () => live } }, (x) => got.push(x));
  assert.equal(subs['programme-rta:spec'].channel, 'sum');
  subs['programme-rta']({ layer: 'programme-rta', fHz: [100], dbfs: [-40], source: 'programme' });
  assert.equal(got.at(-1).programme.rta.dbfs[0], -40);
  subs['programme-slm']({ layer: 'programme-slm', perChannel: [{ channel: 2, levelDbfs: -20 }] });
  assert.equal(got.at(-1).programme.slm.perChannel[0].levelDbfs, -20);
});

test('ux-spec v1.172 Z variant: Z wide runs as two more SLMs when the engine offers it (SLM_WEIGHTINGS); names, unit, fallback', async () => {
  const { engineWeighting, splLabels: L } = await import('../../../src/ui/services/live.js');
  assert.equal(engineWeighting({ weighting: 'Z', zBand: 'wide' }), 'Zwide');
  assert.equal(engineWeighting({ weighting: 'Z', zBand: 'iec' }), 'Z');
  assert.equal(engineWeighting({ weighting: 'A', zBand: 'wide' }), 'A', 'only Z has a variant; the choice is kept for later');
  assert.deepEqual(L({ weighting: 'Zwide', time: 'S' }), { ls: 'LZwS', leq: 'LZweq', peak: 'LCpeak', unit: 'dBFS(Z wide) · Slow · relative' });
  assert.equal(L({ weighting: 'Zwide', time: 'F' }).ls, 'LZwF');
  const mk = (weightings) => {
    const subs = {};
    const live = { attach() {}, subscribe: (spec, cb) => { if (spec.layer === 'slm') subs[`${spec.weighting}${spec.timeWeighting}`] = cb; return () => {}; }, reset() {} };
    const got = [];
    const sub = subscribeLive({ raw: {}, engine: { createLive: () => live, ...(weightings ? { SLM_WEIGHTINGS: weightings } : {}) } }, (x) => got.push(x), { weighting: 'Zwide', time: 'S' });
    return { subs, got, sub };
  };
  const a = mk(['A', 'C', 'Z', 'Zwide']);
  assert.deepEqual(Object.keys(a.subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS', 'ZwideF', 'ZwideS'], 'started on Z wide → its meters run');
  a.subs.ZwideS({ levelDbfs: -40, weighting: 'Zwide', band: '≈ 2 Hz–20 kHz' }); a.subs.ZS({ levelDbfs: -42, weighting: 'Z' });
  assert.equal(a.got.at(-1).slm.ls, -40, 'the wide figure when chosen'); assert.equal(a.got.at(-1).zWide, true);
  a.sub.select({ weighting: 'Z', time: 'S' }); assert.equal(a.got.at(-1).slm.ls, -42, 'back to IEC at once');
  const b = mk(null);   // an engine without Z wide: never subscribed (its worker would refuse it); the choice falls back to IEC Z
  assert.deepEqual(Object.keys(b.subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS']);
  b.subs.ZS({ levelDbfs: -42, weighting: 'Z' });
  assert.equal(b.got.at(-1).slm.ls, -42); assert.equal(b.got.at(-1).zWide, false);
});

test('team-lead (gate load): the two Z-wide meters run only while Z wide is chosen; A/C/Z × S/F always', () => {
  const subs = {}; let n = 0;
  const live = { attach() {}, subscribe: (spec, cb) => { if (spec.layer !== 'slm') return () => {}; const k = `${spec.weighting}${spec.timeWeighting}`; subs[k] = cb; n++; return () => { delete subs[k]; }; }, reset() {} };
  const got = [];
  const sub = subscribeLive({ raw: {}, engine: { createLive: () => live, SLM_WEIGHTINGS: ['A', 'C', 'Z', 'Zwide'] } }, (x) => got.push(x), { weighting: 'A', time: 'S' });
  assert.deepEqual(Object.keys(subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS'], 'six meters while A/C/Z is shown');
  sub.select({ weighting: 'Zwide', time: 'S' });
  assert.deepEqual(Object.keys(subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS', 'ZwideF', 'ZwideS'], 'Z wide chosen → its two meters start');
  subs.ZwideS({ levelDbfs: -40, weighting: 'Zwide' });
  assert.equal(got.at(-1).slm.ls, -40);
  sub.select({ weighting: 'Z', time: 'S' });
  assert.deepEqual(Object.keys(subs).sort(), ['AF', 'AS', 'CF', 'CS', 'ZF', 'ZS'], 'back to IEC → they stop');
  const before = n; sub.select({ weighting: 'A', time: 'F' });
  assert.equal(n, before, 'switching among A/C/Z subscribes nothing new');
  sub.unsubscribe(); assert.deepEqual(Object.keys(subs), []);
});

test('UX (v1.177): a Z-wide meter just started by the switch never looks like a dead mic feed — the pipeline keeps emitting', () => {
  const subs = {};
  const live = { attach() {}, subscribe: (spec, cb) => { if (spec.layer !== 'slm') return () => {}; const k = `${spec.weighting}${spec.timeWeighting}`; subs[k] = cb; return () => { delete subs[k]; }; }, reset() {} };
  const got = [];
  const sub = subscribeLive({ raw: {}, engine: { createLive: () => live, SLM_WEIGHTINGS: ['A', 'C', 'Z', 'Zwide'] } }, (x) => got.push(x), { weighting: 'Z', time: 'S' });
  sub.select({ weighting: 'Zwide', time: 'S' });
  const n = got.length;
  assert.equal(got.at(-1).slm, null, 'warm-up: no Z-wide figure yet ("—")');
  subs.ZF({ levelDbfs: -60 });   // the always-on Z/Fast meter keeps arriving
  assert.equal(got.length, n + 1, 'every pipeline event still reaches the dock (its receipt time drives the stale note, not the chosen figure)');
  assert.equal(got.at(-1).slm, null);
});

// Live pipeline §13.1: weighting, SLM, multi-resolution RTA, LiveCore throttling/drops, inline client attached to the sim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analogWeightingDb, weightingDeviationDb, WeightingFilter } from '../../../src/engine/live/weighting.js';
import { SoundLevelMeter } from '../../../src/engine/live/slm.js';
import { Rta, bandCentres } from '../../../src/engine/live/rta.js';
import { LiveCore } from '../../../src/engine/live/live.js';
import { createLive } from '../../../src/engine/live/client.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';

const sine = (f, a, n, fs) => Float64Array.from({ length: n }, (_, i) => a * Math.sin(2 * Math.PI * f * i / fs));

test('weighting: analog curve = IEC 61672-1 table ± 0.15 dB; digital within 0.3 dB of analog 31.5 Hz–16 kHz at 44.1/48/96 kHz', () => {
  const iec = { A: { 31.5: -39.4, 63: -26.2, 125: -16.1, 250: -8.6, 500: -3.2, 1000: 0, 2000: 1.2, 4000: 1.0, 8000: -1.1, 16000: -6.6 },
                C: { 31.5: -3.0, 63: -0.8, 125: -0.2, 1000: 0, 4000: -0.8, 8000: -3.0, 16000: -8.5 } };
  for (const k of ['A', 'C']) {
    for (const [f, v] of Object.entries(iec[k])) assert.ok(Math.abs(analogWeightingDb(k, +f) - v) <= 0.15, `${k} ${f}`);
    for (const fs of [44100, 48000, 96000]) for (let f = 31.5; f <= 16000; f *= Math.pow(2, 1 / 6))
      assert.ok(Math.abs(weightingDeviationDb(k, f, fs)) <= 0.3, `${k} @${fs}: ${f.toFixed(0)} Hz ${weightingDeviationDb(k, f, fs).toFixed(3)} dB`);
  }
  // time-domain filter matches the response: 1 kHz sine passes at 0 dB, 100 Hz A-weighted ≈ −19.1 dB
  const fs = 48000, w = new WeightingFilter('A', fs);
  const y = w.process(sine(100, 1, fs * 2, fs));
  let s = 0; for (let i = fs; i < 2 * fs; i++) s += y[i] ** 2;
  assert.ok(Math.abs(10 * Math.log10(2 * s / fs) - analogWeightingDb('A', 100)) < 0.1);
});

test('SLM: 1 kHz sine → level/Leq = 20·log10(a/√2); F/S time constants; LCpeak = sample peak; rolling Leq_T', () => {
  const fs = 48000, m = new SoundLevelMeter({ fs, weighting: 'A', timeWeighting: 'F' });
  m.push(sine(1000, 0.1, fs * 3, fs));
  const r = m.read(), want = 20 * Math.log10(0.1 / Math.SQRT2);
  assert.ok(Math.abs(r.levelDbfs - want) < 0.05 && Math.abs(r.leqDbfs - want) < 0.05, `${r.levelDbfs} ${r.leqDbfs} vs ${want}`);
  // LCpeak includes the filters' start-up transient; after a reset on a settled signal it is the sine's sample peak
  m.reset(); m.push(sine(1000, 0.1, fs, fs));
  assert.ok(Math.abs(m.read().lcpeakDbfs - 20 * Math.log10(0.1)) < 0.05, `LCpeak ${m.read().lcpeakDbfs}`);
  m.reset(); m.push(sine(1000, 0.1, fs * 3, fs));
  assert.equal(r.peakKind, 'sample'); assert.equal(r.splOffsetDb, null);
  assert.ok(r.leqT[1].partial && Math.abs(r.leqT[1].dbfs - want) < 0.05);
  // F: after the signal stops, the level drops by 10·log10(e) ≈ 4.34 dB per τ = 125 ms
  m.push(new Float64Array(fs * 0.125));
  assert.ok(Math.abs(m.read().levelDbfs - (want - 4.343)) < 0.1, `F decay ${m.read().levelDbfs - want}`);
  const s = new SoundLevelMeter({ fs, weighting: 'Z', timeWeighting: 'S' });
  s.push(sine(1000, 0.1, fs * 5, fs)); s.push(new Float64Array(fs));
  assert.ok(Math.abs(s.read().levelDbfs - (want - 4.343)) < 0.1, 'S decay over 1 s');
});

test('RTA: pink noise is flat per band, Σ bands = mean square; a sine lands in its band; resolution-limited flags per AE table', () => {
  const fs = 48000;
  // periodic pink from the stimulus generator (exact 1/f per bin)
  const rnd = mulberry32(3), n = 1 << 17, x = new Float64Array(n);
  // build pink via sum of random-phase bins
  const re = new Float64Array(n / 2 + 1), im = new Float64Array(n / 2 + 1);
  for (let k = 1; k < n / 2; k++) { const f = k * fs / n; if (f < 16 || f > 21000) continue; const ph = 2 * Math.PI * rnd(); re[k] = Math.cos(ph) / Math.sqrt(f); im[k] = Math.sin(ph) / Math.sqrt(f); }
  return import('../../../src/engine/dsp/fft.js').then(({ irfft }) => {
    const p = irfft(re, im, n); let ms = 0; for (const v of p) ms += v * v; ms /= n;
    const g = 0.01 / Math.sqrt(ms); for (let i = 0; i < n; i++) x[i] = p[i] * g;
    const rta = new Rta({ fs, bands: 3, weighting: 'Z', averaging: 'inf' });
    const R = new Float64Array(rta.nLF + 8192); let head = 0;
    // 8 periods: the LF bands average enough frames to converge (1 period: ±1 dB estimator variance below 100 Hz)
    for (let r = 0; r < 8; r++) for (let i = 0; i < n; i++) { R[head] = x[i]; head = (head + 1) % R.length; if ((r > 0 || i >= rta.nLF) && i % rta.hop === 0) rta.frame(R, head); }
    const out = rta.read(), mid = out.fHz.findIndex((f) => Math.abs(f - 1000) < 1);
    for (let i = 0; i < out.fHz.length; i++) if (out.fHz[i] >= 25 && out.fHz[i] <= 16000)
      assert.ok(Math.abs(out.dbfs[i] - out.dbfs[mid]) < 0.3, `pink flat: ${out.fHz[i].toFixed(0)} Hz ${(out.dbfs[i] - out.dbfs[mid]).toFixed(2)} dB`);
    // Σ bands = the exact band power of the periodic signal (from its own spectrum, same band edges)
    let sum = 0; for (const v of out.dbfs) sum += Math.pow(10, v / 10);
    let truth = 0;
    for (const e of rta.edges) for (let k = 1; k < n / 2; k++) { const f = k * fs / n; if (f >= e.f1 && f < e.f2) truth += 2 * g * g * (re[k] ** 2 + im[k] ** 2) / (n * n); }
    assert.ok(Math.abs(10 * Math.log10(sum / truth)) < 0.05, `Σ bands ${10 * Math.log10(sum)} vs ${10 * Math.log10(truth)}`);
    // a sine at a band centre lands in that band at its mean square
    const r2 = new Rta({ fs, bands: 3, averaging: 'none' }), R2 = new Float64Array(r2.nLF + 8192);
    const sn = sine(2000, 0.02, r2.nLF + 8192, fs); R2.set(sn); r2.frame(R2, 0);
    const o2 = r2.read(), k2 = o2.fHz.findIndex((f) => Math.abs(f - 2000) < 1);
    assert.ok(Math.abs(o2.dbfs[k2] - 20 * Math.log10(0.02 / Math.SQRT2)) < 0.1, `sine band ${o2.dbfs[k2]}`);
    assert.ok(o2.dbfs[k2 - 2] < o2.dbfs[k2] - 30 && o2.dbfs[k2 + 2] < o2.dbfs[k2] - 30, 'leakage two bands away');
    // AE validity table at 48k: 1/24 limited below ~76 Hz (LF FFT) and around 500–600 Hz (HF FFT); 1/3 never below 20 Hz
    const r24 = new Rta({ fs, bands: 24 });
    const lim = (f) => r24.resolutionLimited[r24.fc.findIndex((c) => c >= f)];
    assert.equal(lim(40), 1); assert.equal(lim(100), 0); assert.equal(lim(520), 1); assert.equal(lim(2000), 0);
    assert.equal(new Rta({ fs, bands: 3 }).resolutionLimited.reduce((a, b) => a + b, 0), 0);
    assert.deepEqual(bandCentres(1).map(Math.round), [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
  });
});

test('LiveCore: ≤ 20 Hz per subscription, latest value; gaps reported as dropped frames, never filled', () => {
  const fs = 48000, evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push([id, e]) });
  core.subscribe(1, { layer: 'slm', weighting: 'A' });
  core.subscribe(2, { layer: 'rta', bands: 3 });
  const chunk = (f) => ({ frame: f, data: Float32Array.from({ length: 4096 }, (_, i) => 0.01 * Math.sin(2 * Math.PI * 1000 * (f + i) / fs)) });
  let f = 0;
  for (let i = 0; i < 120; i++) { const c = chunk(f); core.push(c.frame, c.data); f += 4096; }
  const slm = evs.filter(([id]) => id === 1);
  const durS = f / fs;
  // chunks of 4096 frames (85 ms) → one event per chunk here; never more than 20 Hz of sample time
  assert.ok(slm.length <= Math.ceil(durS * 20) + 1, `${slm.length} events in ${durS.toFixed(1)} s`);
  for (let i = 1; i < slm.length; i++) assert.ok(slm[i][1].at - slm[i - 1][1].at >= 0.05 - 1e-9);
  const fast = new LiveCore({ fs, emit: () => fastN++ }); let fastN = 0;
  fast.subscribe(1, { layer: 'slm' });
  for (let i = 0; i < 480; i++) fast.push(i * 512, new Float32Array(512));   // 10.7 ms chunks → throttled
  assert.ok(fastN <= Math.ceil(480 * 512 / fs * 20) + 1, `throttled: ${fastN}`);
  assert.ok(evs.some(([id, e]) => id === 2 && e.dbfs));
  evs.length = 0;
  const c = chunk(f + 8192); core.push(c.frame, c.data);                  // two chunks lost
  const c2 = chunk(f + 8192 + 4096 * 20); core.push(c2.frame, c2.data);
  const d = evs.map(([, e]) => e.dropped).reduce((a, b) => a + b, 0);
  assert.ok(d >= 8192, `dropped ${d}`);
  assert.throws(() => core.subscribe(3, { layer: 'programme-rta' }), (e) => e.code === 'layer-unavailable');
});

test('inline live client attached to the sim adapter: follows open/close, emits slm/rta, raw (calibrated: false)', async () => {
  const adapter = createSimAdapter({ room: 'noisy', speed: 50 });
  const live = createLive({ mode: 'inline' });
  live.attach(adapter);
  const got = { slm: 0, rta: 0 };
  const off1 = live.subscribe({ layer: 'slm', weighting: 'A' }, (e) => { got.slm++; assert.equal(e.splOffsetDb, null); });
  const off2 = live.subscribe({ layer: 'rta', bands: 6 }, (e) => { got.rta++; assert.equal(e.calibrated, false); });
  await adapter.open();
  await new Promise((r) => setTimeout(r, 2500));
  await adapter.close();
  const n = { ...got };
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(n.slm > 10 && n.rta > 3, JSON.stringify(n));
  assert.deepEqual(got, n, 'stops on close');
  off1(); off2(); live.close();
});

test('A21 for the live RTA: cal applied per bin before banding; constant +3 dB cal → exactly −3.000 ± 0.001 dB; flags', async () => {
  const { parseMicCal } = await import('../../../src/engine/cal.js');
  const plus3 = parseMicCal(['* +3', ...[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 24000].map((f) => `${f}\t3.0`)].join('\n'));
  plus3.sha256 = 'a'.repeat(64);
  const fs = 48000, rnd = mulberry32(5);
  const x = Float32Array.from({ length: 65536 + 8192 + 4096 * 30 }, () => (rnd() - 0.5) * 0.05);
  const run = (cal) => {
    const core = new LiveCore({ fs, emit: (id, e) => { if (e.dbfs) last = e; } }); let last = null;
    core.subscribe(1, { layer: 'rta', bands: 6, averaging: 'inf' });
    if (cal) core.setMicCal(cal);
    for (let o = 0; o + 4096 <= x.length; o += 4096) core.push(o, x.subarray(o, o + 4096));
    return last;
  };
  const raw = run(null), cal = run(plus3);
  assert.equal(raw.calibrated, false); assert.equal(raw.micCalSha, null);
  assert.equal(cal.calibrated, true); assert.equal(cal.micCalSha, 'a'.repeat(64));
  // E-61a (v1.103): G also carries the Z band (LR4 HP 10 Hz, LP 20 kHz): exact −3.000 where it is flat (150 Hz–6 kHz),
  // elsewhere −3 plus at most the Z band's attenuation over the band
  const { calShapeDb } = await import('../../../src/engine/live/calshape.js');
  for (let i = 0; i < raw.dbfs.length; i++) {
    const d = cal.dbfs[i] - raw.dbfs[i], f = raw.fHz[i];
    if (f >= 150 && f <= 6000) assert.ok(Math.abs(d + 3) <= 0.001, `${f} Hz: ${d}`);
    else { const zMin = Math.min(calShapeDb(null, f / Math.pow(2, 1 / 12)), calShapeDb(null, f * Math.pow(2, 1 / 12))); assert.ok(d <= -3 + 0.001 && d >= -3 + zMin - 0.05, `${f} Hz: ${d} (Z band ≥ ${zMin.toFixed(2)})`); }
  }
});

test('R4: programSpectrum for pink programs (pink: flat per 1/3 oct at level − 14.9 dB), ambientSpectrum in the first block, SLM peakRecentDbfs', async () => {
  const { programSpectrum } = await import('../../../src/engine/interim.js');
  const { pinkProgram, programFromPlan } = await import('../../../src/engine/io/adapter.js');
  const { buildPlan } = await import('../../../src/engine/plan.js');
  const s = programSpectrum(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 3 }))['1'];
  const mid = s.dbfs[s.fHz.findIndex((f) => Math.abs(f - 1000) < 1)];
  assert.ok(Math.abs(mid - (-50 - 14.9)) < 0.5, `1 kHz band ${mid}`);
  let tot = 0; for (const v of s.dbfs) tot += Math.pow(10, v / 10);
  assert.ok(Math.abs(10 * Math.log10(tot) + 50) < 0.3, 'Σ bands ≈ level');
  assert.deepEqual(Object.keys(programSpectrum(programFromPlan(buildPlan({ channels: [{ out: 0 }, { out: 2, kind: 'sub', role: 'Sub' }] })))), ['0', '2']);
  const fs = 48000, m = new SoundLevelMeter({ fs, weighting: 'A' });
  m.push(Float64Array.from({ length: fs }, (_, i) => (i === fs - 2400 ? 0.5 : 0.001)));
  assert.ok(Math.abs(m.read().peakRecentDbfs - 20 * Math.log10(0.5)) < 1e-6, 'recent peak within 100 ms');
  m.push(new Float64Array(fs * 0.2).fill(0.001));
  assert.ok(m.read().peakRecentDbfs < -50, 'old peak dropped after ~100 ms');
});

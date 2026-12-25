// US-008 preview (src/engine/io/preview.js): source rule, refusals, branding/TOCTOU, binding, governor F-102, ladder, WAV.
import test from 'node:test';
import { withDriversDescribed } from '../../../src/contracts/session.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withLadder, RAMP_ROOM } from './_ladder.js';
import { render, play, toWav, previewReference, sourceLevelRule } from '../../../src/engine/io/preview.js';
import { maxGainDb } from '../../../src/contracts/taps.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';

const fs = 48000;
const topo = () => withDriversDescribed(decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/topology-example.json', import.meta.url), 'utf8'))));   // BB-3: a described fixture
function lowpass(n, fc) {
  const h = new Float64Array(n), m = (n - 1) / 2;
  for (let i = 0; i < n; i++) { const x = i - m, s = x === 0 ? 2 * fc / fs : Math.sin(2 * Math.PI * fc / fs * x) / (Math.PI * x); h[i] = s * (0.54 - 0.46 * Math.cos(2 * Math.PI * i / (n - 1))); }
  return h;
}
const scaleTo = (h, db) => { const t = Float32Array.from(h); const g = Math.pow(10, (db - maxGainDb(t, fs).maxGainDb) / 20); return Float32Array.from(t, (v) => v * g); };
function design() {
  const lp = lowpass(2401, 200), hp = Float64Array.from(lp, (v, i) => (i === 1200 ? 1 : 0) - v);
  const f = (out, role, driver, taps) => ({ out, role, driver, taps, sampleRate: fs, preDelaySamples: 1200, lengthSamples: taps.length });
  return { filters: [f(0, 'L', 'drv-1', scaleTo(hp, -0.2)), f(1, 'R', 'drv-2', scaleTo(hp, -0.2)), f(2, 'Sub', 'drv-3', scaleTo(lp, -0.2))],
           checks: { cutOnlyPass: true } };
}
const src = (o = {}) => ({ kind: 'pink', durationS: 2, ...o });

test('source rule: n_max 2 (shared sub) → −38 dBFS, distinct seeds per input; exact render = reference; frozen branded render', async () => {
  assert.deepEqual(sourceLevelRule(topo()), { nMax: 2, maxLevelDbfs: -20 - 10 * Math.log10(2) });   // E-90: cap − 10·log10 n_max
  const r = await render({ design: design(), topology: topo(), source: src(), sampleRate: fs });
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.provenance));
  assert.ok(Math.abs(r.provenance.sourceLevelDbfs + 38.01) < 0.01);
  assert.notEqual(r.provenance.seeds['in-L'], r.provenance.seeds['in-R']);
  assert.deepEqual([...r.buffers.keys()].sort(), [0, 1, 2]);
  // E-70 (AE option a) + RA-7: lead-in = the ramp from a −50 dBFS sum to the bound of the output sum (source −38 + 10·log10 2
  // per output, + 10·log10 3 outputs = −30.2 dBFS): 50 ms + 19.77 dB / 0.6 dB/s, then the requested 2 s
  assert.equal(r.leadInFrames, 2400 + Math.ceil((-35 + 10 * Math.log10(3) + 50) / 0.6 * fs)); assert.equal(r.provenance.leadInS, r.leadInFrames / fs);
  assert.equal(r.lengthSamples, r.leadInFrames + 2 * fs + 2401);
  const r0 = await render({ design: design(), topology: topo(), source: src({ leadIn: false }), sampleRate: fs });
  assert.equal(r0.leadInFrames, 0); assert.equal(r0.lengthSamples, 2 * fs + 2401);
  for (const [out, rms] of Object.entries(r.rms)) assert.ok(rms < -35, `output ${out} rendered ${rms} dBFS ≤ source`);
  assert.equal(previewReference(Float64Array.of(1, 2), Float64Array.of(1, 1)).length, 3);
});

test('E-70 preview lead-in: the governor ramp ends inside the lead-in, the requested duration plays at the full level', async () => {
  const { createSimAdapter } = await import('../../../src/engine/io/sim.js');
  const { play } = await import('../../../src/engine/io/preview.js');
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });   // E-90: confirms −35
  try {
    const ladder = await withLadder(a, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }]);
    const r = await render({ design: design(), topology: topo(), source: src(), sampleRate: fs });
    const pb = play(r, { adapter: a, ladder, design: design(), topology: topo() });
    assert.ok(pb.envelope && pb.envelope.rampEndFrame <= r.leadInFrames, `ramp ends at ${pb.envelope?.rampEndFrame} ≤ lead-in ${r.leadInFrames}`);
    assert.ok(pb.envelope.fromDbfs <= -50 + 1e-9);
    assert.equal(a.outputGainAt(pb.startFrame + r.leadInFrames + 100), 1, 'full level for the requested duration');
    pb.stop(); await pb.done;
  } finally { await a.close(); }
});

test('refusals: source kind, file/device, duration, taps (NaN, > 0 dB, flag false), route gain, topology errors, rate', async () => {
  const go = (o) => render({ design: design(), topology: topo(), source: src(), sampleRate: fs, ...o });
  await assert.rejects(go({ source: src({ kind: 'multinoise' }) }), (e) => e.code === 'preview-source-kind');
  for (const kind of ['file', 'device']) await assert.rejects(go({ source: src({ kind }) }), (e) => e.code === 'source-not-available');
  for (const durationS of [0.5, 30.01, NaN]) await assert.rejects(go({ source: src({ durationS }) }), (e) => e.code === 'preview-duration');
  const nan = design(); nan.filters[0].taps[5] = NaN; await assert.rejects(go({ design: nan }), (e) => e.code === 'taps-invalid');
  const loud = design(); loud.filters[2].taps = scaleTo(lowpass(2401, 200), 0.1); await assert.rejects(go({ design: loud }), (e) => e.code === 'taps-invalid');
  const flag = design(); flag.checks.cutOnlyPass = false; await assert.rejects(go({ design: flag }), (e) => e.code === 'taps-invalid');
  const rg = topo(); rg.routes[2].gainDb = 1; await assert.rejects(go({ topology: rg }), (e) => e.code === 'route-gain');
  const te = topo(); te.routes.push({ ...te.routes[0] }); await assert.rejects(go({ topology: te }), (e) => e.code === 'topology-invalid');
  await assert.rejects(go({ sampleRate: 44100 }), (e) => e.code === 'sample-rate');
});

async function simWithLadder(outs = [0, 1, 2]) {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });   // E-90: confirms −35
  const kinds = { 0: 'main', 1: 'main', 2: 'sub' };
  const ladder = await withLadder(a, outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] })));
  return { a, ladder };
}

test('play: needs a ladder covering every output; plays via the governor; TOCTOU-safe (bytes rechecked, private copies)', async () => {
  const d = design(), t = topo();
  const r = await render({ design: d, topology: t, source: src(), sampleRate: fs });
  const { a, ladder } = await simWithLadder();
  assert.throws(() => play(r, { adapter: a, design: d, topology: t }), (e) => e.code === 'preview-needs-ladder');
  const pb = play(r, { adapter: a, ladder, design: d, topology: t });
  assert.ok(pb);
  const tap = a.outputTap, snap = Float32Array.from(tap.buffers.get(2));
  r.buffers.get(2)[100] = 0.9;                                         // modify AFTER play: what plays is unchanged …
  assert.deepEqual(Array.from(a.outputTap.buffers.get(2).subarray(0, 200)), Array.from(snap.subarray(0, 200)));
  pb.stop(); await pb.done;
  assert.throws(() => play(r, { adapter: a, ladder, design: d, topology: t }), (e) => e.code === 'unbranded-render');   // … and it can't play again
  await a.close();
  const b = await simWithLadder([0, 1]);                               // ladder without the sub
  const r2 = await render({ design: d, topology: t, source: src(), sampleRate: fs });
  assert.throws(() => play(r2, { adapter: b.a, ladder: b.ladder, design: d, topology: t }), (e) => e.code === 'preview-needs-ladder');
  await b.a.close();
});

test('binding, forged/injected renders: other design/topology, a copied object, an injected renderer on WebAudio, a loud injected render', async () => {
  const d = design(), t = topo();
  const r = await render({ design: d, topology: t, source: src(), sampleRate: fs });
  const { a, ladder } = await simWithLadder();
  const t2 = topo(); t2.drivers[0].trimDb = -3;
  assert.throws(() => play(r, { adapter: a, ladder, design: d, topology: t2 }), (e) => e.code === 'preview-binding');
  const d2 = design(); d2.filters[0].taps = scaleTo(lowpass(2401, 300), -0.3);
  assert.throws(() => play(r, { adapter: a, ladder, design: d2, topology: t }), (e) => e.code === 'preview-binding');
  assert.throws(() => play({ ...r }, { adapter: a, ladder, design: d, topology: t }), (e) => e.code === 'unbranded-render');
  // injected renderer: a 0 dBFS sine on every output → the governor refuses the bytes; on WebAudio it is refused outright
  const sine = async ({ length, drivers }) => new Map(drivers.map((x) => [x.out, Float32Array.from({ length }, (_, i) => 0.9 * Math.sin(2 * Math.PI * 1000 * i / fs))]));
  const bad = await render({ design: d, topology: t, source: src(), sampleRate: fs, renderer: sine });
  assert.throws(() => play(bad, { adapter: a, ladder, design: d, topology: t }), (e) => e.code === 'level-above-cap' || e.code === 'peak');
  assert.throws(() => play(bad, { adapter: { kind: 'webaudio', openInfo: { sampleRate: fs } }, ladder, design: d, topology: t }), (e) => e.code === 'renderer-not-deployable');
  // shared-driver sum above the cap (injected renderer, +20 dB on every route: −38.01 + 20 > the −20 cap) → refused (the cap or F-106, whichever check fires first)
  const exact = (await import('../../../src/engine/io/preview.js'));
  const dbl = async (job) => { const m = new Map(); for (const x of job.drivers) { let s = new Float64Array(job.inputs.values().next().value.length);
    for (const rt of x.routes) { const v = job.inputs.get(rt.input); for (let i = 0; i < v.length; i++) s[i] += 10 * v[i]; }
    const y = exact.previewReference(s, x.taps), o = new Float32Array(job.length); for (let i = 0; i < job.length; i++) o[i] = y[i] ?? 0; m.set(x.out, o); } return m; };
  const hot = await render({ design: d, topology: t, source: src(), sampleRate: fs, renderer: dbl });
  assert.throws(() => play(hot, { adapter: a, ladder, design: d, topology: t }), (e) => e.code === 'level-above-cap' || /F-106/.test(e.message));
  await a.close();
});

test('toWav: float32 RIFF, channels 0…max(out), no output', async () => {
  const r = await render({ design: design(), topology: topo(), source: src({ durationS: 1 }), sampleRate: fs });
  const ab = toWav(r), v = new DataView(ab);
  assert.equal(String.fromCharCode(...new Uint8Array(ab, 0, 4)), 'RIFF');
  assert.equal(v.getUint16(20, true), 3); assert.equal(v.getUint16(22, true), 3); assert.equal(v.getUint32(24, true), fs);
  assert.equal(ab.byteLength, 44 + r.lengthSamples * 3 * 4);
  assert.equal(v.getFloat32(44 + (5000 * 3 + 2) * 4, true), r.buffers.get(2)[5000]);
});

test('F-106 (AE cases): 1/3-oct band-pass refused, +1 dB everywhere refused, super-tweeter 10–20 kHz OK, owner sub OK', async () => {
  const t = topo();
  const { a, ladder } = await simWithLadder();
  const tryPlay = async (d, renderer) => {
    const r = await render({ design: d, topology: t, source: src(), sampleRate: fs, ...(renderer ? { renderer } : {}) });
    const pb = play(r, { adapter: a, ladder, design: d, topology: t }); pb.stop(); await pb.done;
  };
  // owner design: sub LP 200 Hz + tops (complement) → OK
  await tryPlay(design());
  // super-tweeter on L: high-pass at 10 kHz (spectral inversion of a 10 kHz low-pass)
  const st = design(); const lp10 = lowpass(2401, 10000);
  st.filters[0].taps = scaleTo(Float64Array.from(lp10, (v, i) => (i === 1200 ? 1 : 0) - v), -0.2);
  await tryPlay(st);
  // 1/3-octave band-pass around 1 kHz on L → tone-like / too narrow
  const bp = design(); const hi = lowpass(9601, 1122), lo = lowpass(9601, 891);
  bp.filters[0].taps = scaleTo(Float64Array.from(hi, (v, i) => v - lo[i]), -0.2);
  await assert.rejects(tryPlay(bp), (e) => e.code === 'preview-signal-shape' && /adjacent/.test(e.message));
  // +1 dB on every band of the sub (an injected renderer that "renormalises") → spectral domination fails
  const { previewReference: ref } = await import('../../../src/engine/io/preview.js');
  const plus1 = async (job) => { const m = new Map(); for (const x of job.drivers) { const s = new Float64Array(job.inputs.values().next().value.length);
    for (const rt of x.routes) { const v = job.inputs.get(rt.input); for (let i = 0; i < v.length; i++) s[i] += v[i]; }
    const y = ref(s, x.taps), g = x.out === 2 ? Math.pow(10, 1 / 20) : 1, o = new Float32Array(job.length); for (let i = 0; i < job.length; i++) o[i] = (y[i] ?? 0) * g; m.set(x.out, o); } return m; };
  await assert.rejects(tryPlay(design(), plus1), (e) => e.code === 'preview-signal-shape' && /above the source/.test(e.message));
  await a.close();
});

test('F-105a: source excerpt scaled to the declared level; whole-program RMS ≤ cap + 0.1 dB (render manipulated to cap + 0.2 dB → refused)', async () => {
  const t = topo(), d = design();
  const { a, ladder } = await simWithLadder();
  // an "unfiltered" injected renderer (Σ routed inputs, no taps) scaled so the whole program sits at cap + 0.2 dB
  const at = (db) => async (job) => { const m = new Map(); for (const x of job.drivers) { const s = new Float64Array(job.length);
    for (const rt of x.routes) { const v = job.inputs.get(rt.input); for (let i = 0; i < v.length; i++) s[i] += v[i]; }
    const F = 2400, n = job.inputs.values().next().value.length; let e = 0; for (let i = F; i < n - F; i++) e += s[i] * s[i];
    const g = Math.pow(10, db / 20) / Math.sqrt(e / (job.length - 2 * F)); m.set(x.out, Float32Array.from(s, (v) => v * g)); } return m; };
  const hot = await render({ design: d, topology: t, source: src({ durationS: 5 }), sampleRate: fs, renderer: at(-20 + 0.2) });   // E-90: the cap is −20
  assert.throws(() => play(hot, { adapter: a, ladder, design: d, topology: t }), (e) => e.code === 'level-above-cap' && /F-105a/.test(e.message));
  // a normal render: each input's source excerpt has RMS exactly the declared level between the source fades
  let seen = null;
  const spy = async (job) => { seen = job; const { previewReference: ref } = await import('../../../src/engine/io/preview.js');
    return new Map(job.drivers.map((x) => [x.out, Float32Array.from({ length: job.length }, () => 0)])); };
  await render({ design: d, topology: t, source: src({ durationS: 3 }), sampleRate: fs, renderer: spy });
  for (const [id, x] of seen.inputs) {
    let e = 0; for (let i = 2400; i < x.length - 2400; i++) e += x[i] * x[i];
    const db = 10 * Math.log10(e / (x.length - 4800));
    assert.ok(Math.abs(db - (-35 - 10 * Math.log10(2))) < 1e-3, `${id}: source excerpt ${db} dBFS between the fades`);
  }
  await a.close();
});

test('F-105b: an explicit source level above the rule level is refused (reject, never clamp); omitted → the −35 default (−38.01)', async () => {
  // E-90: the rule level = cap − 10·log10 n_max = −23.01; the omitted default stays −35 − 10·log10 n_max = −38.01
  const rule = -20 - 10 * Math.log10(2), dflt = -35 - 10 * Math.log10(2);
  await assert.rejects(render({ design: design(), topology: topo(), source: src({ levelDbfsRms: -20 }), sampleRate: fs }),
    (e) => e.code === 'level-above-cap' && /-23\.01/.test(e.message));
  await assert.rejects(render({ design: design(), topology: topo(), source: src({ levelDbfsRms: -22 }), sampleRate: fs }), (e) => e.code === 'level-above-cap');
  assert.equal((await render({ design: design(), topology: topo(), source: src({ levelDbfsRms: rule }), sampleRate: fs })).provenance.sourceLevelDbfs, rule);
  const r = await render({ design: design(), topology: topo(), source: src(), sampleRate: fs });
  assert.ok(Math.abs(r.provenance.sourceLevelDbfs - dflt) < 1e-12);
  const r2 = await render({ design: design(), topology: topo(), source: src({ levelDbfsRms: -45 }), sampleRate: fs });
  assert.equal(r2.provenance.sourceLevelDbfs, -45);
});

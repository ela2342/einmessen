// QE US-008 preview (architecture §12, design-spec F-100…F-106, AE F-105/F-106 cases, QE conditions 1–6).
// Independent of tests/unit/engine/preview.test.js: own filters (Kaiser-windowed sinc, tests/lib), own convolution oracle,
// own band analysis. Pure Node, sim adapter only, no device, nothing under local/.
import test from 'node:test';
import { withDriversDescribed } from '../../src/contracts/session.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render, play, toWav, sourceLevelRule, PREVIEW_MAX_S } from '../../src/engine/io/preview.js';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder, _setLadderClock, LADDER_MAX_AGE_MS } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, pinkProgram } from '../../src/engine/index.js';
import { decodeGolden } from '../../src/contracts/golden-codec.js';
import { convolve, rspectrum, besselI0, db10, db20 } from '../lib/signal.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';
const RETIRED_TIMERS = 'RETIRED (owner 2026-12-25: the live TF 10-min stop, the 120 s Extend, the 10-min sequence lapse and the 30-min ladder staleness are deleted) — kept as todo until the removal lands, then deleted';

const fs = 48000;
const topo = () => withDriversDescribed(decodeGolden(JSON.parse(readFileSync(new URL('../fixtures/rew-reference-topology.json', import.meta.url), 'utf8'))));   // BB-3 (AD §108): described per driver (BUG-079: fixture under tests/)
const src = (o = {}) => ({ kind: 'pink', levelDbfsRms: -38.5, durationS: 2, ...o });   // below the owner rule (−38.01)

// ---- QE filters: Kaiser-windowed sinc (β 8), linear phase, scaled so the dense-FFT maximum is exactly `peakDb` (cut only)
function kaiser(n, beta = 8) { const w = new Float64Array(n), m = (n - 1) / 2; for (let i = 0; i < n; i++) w[i] = besselI0(beta * Math.sqrt(1 - ((i - m) / m) ** 2)) / besselI0(beta); return w; }
function lp(n, fc) { const h = new Float64Array(n), m = (n - 1) / 2, w = kaiser(n); for (let i = 0; i < n; i++) { const x = i - m; h[i] = (x === 0 ? 2 * fc / fs : Math.sin(2 * Math.PI * fc / fs * x) / (Math.PI * x)) * w[i]; } return h; }
const hp = (n, fc) => { const h = lp(n, fc); return Float64Array.from(h, (v, i) => (i === (n - 1) / 2 ? 1 : 0) - v); };
const bp = (n, f1, f2) => { const a = lp(n, f2), b = lp(n, f1); return Float64Array.from(a, (v, i) => v - b[i]); };
function maxGain(h) { const S = rspectrum(h, 1 << 18); let m = 0; for (let k = 0; k < S.re.length; k++) m = Math.max(m, S.re[k] ** 2 + S.im[k] ** 2); return db10(m); }
const scaled = (h, peakDb = -0.3) => { const g = Math.pow(10, (peakDb - maxGain(h)) / 20); return Float32Array.from(h, (v) => v * g); };
function design(taps = {}) {
  const n = 2401;
  const T = { 0: taps[0] ?? scaled(hp(n, 200)), 1: taps[1] ?? scaled(hp(n, 200)), 2: taps[2] ?? scaled(bp(n, 22, 200)) };
  const f = (out, role, driver) => ({ out, role, driver, taps: T[out], sampleRate: fs, preDelaySamples: (T[out].length - 1) / 2, lengthSamples: T[out].length });
  return { filters: [f(0, 'L', 'drv-tops-l'), f(1, 'R', 'drv-tops-r'), f(2, 'Sub', 'drv-sub')], checks: { cutOnlyPass: true } };
}

async function simLadder(outs = [0, 1, 2]) {
  // step (c): RAMP_ROOM so the ladder confirms the planned −35 (the default room stops early at −50, below the −38.5 source)
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });   // RT-1: the governor's topology = the one the preview is rendered for
  const kinds = { 0: 'main', 1: 'main', 2: 'sub' };
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] })) });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  assert.equal(r.ok, true, `sim ladder: ${r.code} ${r.message}`);
  return { a, ladder: r.handle };
}
let lastMsg = '';
async function playCode(fn) { lastMsg = ''; try { const pb = await fn(); if (pb && pb.stop) { pb.stop(); await pb.done; } } catch (e) { lastMsg = e.message; return e.code ?? e.name; } return 'ok'; }

// ---------------------------------------------------------------------------------------------------------------- F-100 (Node side)
test('F-100 Node renderer = independent convolution of the routed inputs (Σ g·x → taps), every output, full length', async () => {
  const d = design(), t = topo();
  let job = null;
  const spy = async (j) => { job = j; return new Map(j.drivers.map((x) => [x.out, new Float32Array(j.length)])); };
  await render({ design: d, topology: t, source: src(), sampleRate: fs, renderer: spy });   // captures the exact inputs (deterministic seeds)
  const r = await render({ design: d, topology: t, source: src(), sampleRate: fs });         // the default (exact) renderer
  assert.ok(job && job.inputs.size === 2, 'two inputs (L, R)');
  for (const drv of job.drivers) {
    const n = job.inputs.values().next().value.length, mix = new Float64Array(n);
    for (const rt of drv.routes) { const x = job.inputs.get(rt.input), g = Math.pow(10, rt.gainDb / 20); for (let i = 0; i < n; i++) mix[i] += g * x[i]; }
    const y = convolve(mix, Float64Array.from(drv.taps)), got = r.buffers.get(drv.out);
    assert.equal(got.length, n + Math.max(...job.drivers.map((x) => x.taps.length)), `output ${drv.out} length`);
    let e = 0, p = 0, s = 0;
    for (let i = 0; i < got.length; i++) { const ref = y[i] ?? 0, dlt = got[i] - ref; e += dlt * dlt; s += ref * ref; p = Math.max(p, Math.abs(dlt)); }
    const errDb = db10(e / s);
    assert.ok(errDb < -120, `output ${drv.out}: error ${errDb.toFixed(1)} dB re signal (float32 rounding only)`);
  }
  // sub = L + R (shared driver), so it must be fed by both inputs
  assert.deepEqual(job.drivers.find((x) => x.out === 2).routes.map((x) => x.input).sort(), ['in-L', 'in-R']);
});

// ---------------------------------------------------------------------------------------------------------------- level rule
test('source level rule (step c, cap −20): n_max 1 → −20, 2 → −23.01, 3 → −24.77 dBFS; a lower cap lowers it; above the rule → refused (AE: never clamp)', async () => {
  const t = topo();
  assert.equal(sourceLevelRule(t).nMax, 2);
  const one = topo(); one.routes = one.routes.filter((r) => !(r.driver === 'drv-sub' && r.input === 'in-R'));
  assert.deepEqual(sourceLevelRule(one), { nMax: 1, maxLevelDbfs: -20 });   // = cap − 10·log10 1
  const three = topo(); three.inputs.push({ id: 'in-C', name: 'C', refDriver: 'drv-sub' }); three.routes.push({ input: 'in-C', driver: 'drv-sub', gainDb: 0 });
  assert.ok(Math.abs(sourceLevelRule(three).maxLevelDbfs + 20 + 10 * Math.log10(3)) < 1e-12);
  assert.ok(Math.abs(sourceLevelRule(t, -40).maxLevelDbfs - (-40 - 10 * Math.log10(2))) < 1e-12);
  // AE ruling 2026-12-23 (F-105, E-11): a request above the rule level is REFUSED, never clamped
  const rule = sourceLevelRule(t).maxLevelDbfs;
  assert.ok(Math.abs(rule - (-20 - 10 * Math.log10(2))) < 1e-12, `n_max 2 rule ${rule}`);
  for (const lv of [0, -10, -20, rule + 0.01])
    await assert.rejects(render({ design: design(), topology: t, source: src({ levelDbfsRms: lv }), sampleRate: fs }),
      (e) => e.code === 'level-above-cap' && /-?2[0-9]|maximum|max/i.test(e.message), `source ${lv} dBFS (rule ${rule.toFixed(2)})`);
  const r = await render({ design: design(), topology: t, source: src({ levelDbfsRms: rule }), sampleRate: fs });
  assert.ok(Math.abs(r.provenance.sourceLevelDbfs - rule) < 1e-9, `at the rule level it plays at exactly ${rule}`);
  for (const [out, v] of Object.entries(r.rms)) assert.ok(v <= -20 + 1e-9, `output ${out} ${v.toFixed(2)} dBFS ≤ cap`);
});

// ---------------------------------------------------------------------------------------------------------------- AE F-105 cases
test('AE F-105: preview without a ladder → preview-needs-ladder; with a handle > 30 min old → ladder-stale; just under → ok', { todo: RETIRED_TIMERS }, async () => {
  const d = design(), t = topo();
  let now = Date.now();
  _setLadderClock(() => now);
  try {
    const { a, ladder } = await simLadder();
    try {
      const r = () => render({ design: d, topology: t, source: src({ durationS: 1 }), sampleRate: fs });
      assert.equal(await playCode(async () => play(await r(), { adapter: a, design: d, topology: t })), 'preview-needs-ladder', 'no handle');
      now += LADDER_MAX_AGE_MS - 1000;
      assert.equal(await playCode(async () => play(await r(), { adapter: a, ladder, design: d, topology: t })), 'ok', '29:59 old');
      now += 2000;
      assert.equal(await playCode(async () => play(await r(), { adapter: a, ladder, design: d, topology: t })), 'ladder-stale', '30:01 old');
    } finally { a.stopAll?.(); await a.close(); }
  } finally { _setLadderClock(null); }
});

test('AE F-105: before the ladder only Identify (≤ 2 s, ≤ −50 dBFS): 3 s or −49 dBFS → ladder-required; 2 s at −50 → ok', async () => {
  const a = createSimAdapter({ room: 'default', speed: 400 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: topo() });   // RT-1: the governor's topology = the one the preview is rendered for
  try {
    const id = (o) => playCode(() => a.play(pinkProgram({ out: 0, sampleRate: fs, ...o })));
    assert.equal(await id({ levelDbfsRms: -50, durationS: 3 }), 'ladder-required', 'Identify of 3 s');
    assert.equal(await id({ levelDbfsRms: -49, durationS: 2 }), 'ladder-required', 'Identify at −49 dBFS');
    assert.equal(await id({ levelDbfsRms: -50, durationS: 2 }), 'ok', 'Identify 2 s at −50 dBFS');
  } finally { await a.close(); }
});

// ---------------------------------------------------------------------------------------------------------------- F-106 shape
test('F-106: owner sub 22–200 Hz band-pass + super-tweeter tops (10–20 kHz) pass; ⅓-oct band-pass refused; chirp (crest < 10 dB) refused', async () => {
  const t = topo();
  const { a, ladder } = await simLadder();
  try {
    const go = async (d, renderer) => playCode(async () => play(await render({ design: d, topology: t, source: src(), sampleRate: fs, ...(renderer ? { renderer } : {}) }),
      { adapter: a, ladder, design: d, topology: t }));
    assert.equal(await go(design()), 'ok', 'owner design (tops HP 200, sub BP 22–200)');
    const st = scaled(bp(2401, 10000, 20000));
    assert.equal(await go(design({ 0: st, 1: st })), 'ok', 'super-tweeter 10–20 kHz on both tops');
    const third = scaled(bp(19201, 891, 1122));
    const c = await go(design({ 0: third }));
    assert.equal(c, 'preview-signal-shape', `⅓-oct band-pass at 1 kHz: ${c}`);
    assert.match(lastMsg, /adjacent/, 'refused by F-106 (2), the width rule');
    // F-106 (3): a broadband but deterministic signal (linear chirp 20 Hz–20 kHz, crest ≈ 3 dB) at −60 dBFS: passes (1) and (2), fails (3)
    const chirp = async (job) => new Map(job.drivers.map((x) => {
      const n = job.inputs.values().next().value.length, o = new Float32Array(job.length), A = Math.SQRT2 * Math.pow(10, -60 / 20), T = n / fs;
      for (let i = 0; i < n; i++) { const tt = i / fs; o[i] = A * Math.sin(2 * Math.PI * (20 * tt + (20000 - 20) / (2 * T) * tt * tt)); }
      return [x.out, o];
    }));
    const cc = await go(design(), chirp);
    assert.equal(cc, 'preview-signal-shape', `chirp: ${cc}`);
    assert.match(lastMsg, /crest/, 'refused by F-106 (3), not by (1)/(2)');
  } finally { await a.close(); }
});

test('F-106 (1) / PV-9: taps with +1 dB in one band are refused at render (taps-invalid)', async () => {
  const h = Float64Array.from(scaled(hp(2401, 200), -0.3)), b = bp(2401, 1800, 2200);
  const boosted = Float32Array.from(h, (v, i) => v + 0.6 * b[i]);   // ≈ +1 dB around 2 kHz on top of −0.3 dB
  assert.ok(maxGain(boosted) > 0.5, `fixture really boosts: ${maxGain(boosted).toFixed(2)} dB`);
  await assert.rejects(render({ design: design({ 0: boosted }), topology: topo(), source: src(), sampleRate: fs }), (e) => e.code === 'taps-invalid');
});

// ---------------------------------------------------------------------------------------------------------------- QE conditions 1, 5, 6
test('QE cond. 1: the render Map is not a back door: replacing, adding or deleting a buffer after render → refused', async () => {
  const d = design(), t = topo();
  const { a, ladder } = await simLadder();
  try {
    const mk = () => render({ design: d, topology: t, source: src({ durationS: 1 }), sampleRate: fs });
    const loud = (r) => Float32Array.from(r.buffers.get(2), (v) => v * 4);
    const cases = {
      replace: (r) => { r.buffers.set(2, loud(r)); },
      add: (r) => { r.buffers.set(3, Float32Array.from(r.buffers.get(0))); },
      delete: (r) => { r.buffers.delete(2); },
      'same-bytes copy': (r) => { r.buffers.set(2, Float32Array.from(r.buffers.get(2))); },
    };
    for (const [name, mut] of Object.entries(cases)) {
      const r = await mk();
      let threw = null; try { mut(r); } catch (e) { threw = e; }
      const c = await playCode(() => play(r, { adapter: a, ladder, design: d, topology: t }));
      if (name === 'same-bytes copy') assert.ok(threw || c === 'ok' || c === 'unbranded-render', `${name}: ${c}`);
      else assert.ok(threw || ['unbranded-render', 'provenance'].includes(c), `${name}: mutation allowed and play() → ${c}`);
    }
  } finally { await a.close(); }
});

test('QE cond. 5/6: duration 1…30 s; binding to design, topology and rate', async () => {
  const d = design(), t = topo();
  for (const s of [PREVIEW_MAX_S + 1e-6, 0.999, -1, Infinity]) await assert.rejects(render({ design: d, topology: t, source: src({ durationS: s }), sampleRate: fs }), (e) => e.code === 'preview-duration', `durationS ${s}`);
  const { a, ladder } = await simLadder();
  try {
    const r = await render({ design: d, topology: t, source: src({ durationS: 1 }), sampleRate: fs });
    const t2 = topo(); t2.routes.find((x) => x.driver === 'drv-sub' && x.input === 'in-R').gainDb = -6;
    assert.equal(await playCode(() => play(r, { adapter: a, ladder, design: d, topology: t2 })), 'preview-binding', 'route gain changed');
    const t3 = topo(); [t3.drivers[0].out, t3.drivers[1].out] = [1, 0];
    assert.equal(await playCode(() => play(r, { adapter: a, ladder, design: d, topology: t3 })), 'preview-binding', 'channel map swapped');
    const d2 = design(); d2.filters[2].taps = Float32Array.from(d2.filters[2].taps); d2.filters[2].taps[1200] *= 0.999;
    assert.equal(await playCode(() => play(r, { adapter: a, ladder, design: d2, topology: t })), 'preview-binding', 'one tap changed');
    const r44 = await render({ design: design(), topology: t, source: src({ durationS: 1 }), sampleRate: fs });
    assert.equal(await playCode(() => play(r44, { adapter: { ...a, kind: 'sim', openInfo: { sampleRate: 44100 }, play: () => { throw new Error('reached'); } }, ladder, design: d, topology: t })), 'sample-rate', 'context at 44.1 kHz');
  } finally { await a.close(); }
});

test('toWav: every sample of every output round-trips bit-exactly; unrouted channels are silent', async () => {
  const r = await render({ design: design(), topology: topo(), source: src({ durationS: 1 }), sampleRate: fs });
  const v = new DataView(toWav(r)), nCh = v.getUint16(22, true), n = v.getUint32(40, true) / (4 * nCh);
  assert.equal(nCh, 3); assert.equal(n, r.lengthSamples); assert.equal(v.getUint16(34, true), 32);
  for (let c = 0; c < nCh; c++) {
    const b = r.buffers.get(c);
    for (let i = 0; i < n; i++) if (v.getFloat32(44 + (i * nCh + c) * 4, true) !== b[i]) assert.fail(`ch ${c} sample ${i}`);
  }
  assert.ok(db20(Math.max(...r.buffers.get(0).subarray(0, 10000).map(Math.abs))) < -6);
});

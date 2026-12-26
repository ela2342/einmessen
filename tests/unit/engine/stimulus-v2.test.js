// E-03b stimulus protection high-pass (stimulusVersion 2): generator, plan rules, governor, analysis.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { periodicPinkUnit, channelStimulus, buildProgram, lr4HpMag, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { buildPlan, requiredStimulusHpHz } from '../../../src/engine/plan.js';
import { rfft } from '../../../src/engine/dsp/fft.js';
import { SafetyGovernor, programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { signalShapeIssues } from '../../../src/engine/io/signal-shape.js';
import { analyse } from '../../../src/engine/analysis.js';
import { SimRoom } from '../../../src/engine/io/sim-room.js';

const L = 65536, fs = 48000, band = [16, 21000];
const ctx = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };
const armed = () => { const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() }); return g; };

test('v2 generator: v1 phases shaped by |LR4 HP| exactly, no renormalisation, crest on the played signal', () => {
  const v1 = periodicPinkUnit({ seed: 4242, L, fs, bandHz: band });
  const v2 = periodicPinkUnit({ seed: 4242, L, fs, bandHz: band, version: 2, hpHz: 1000 });
  assert.equal(v2.seed, 4242);
  const X1 = rfft(v2.xUnfiltered, L), X2 = rfft(v2.x, L);
  for (const k of [100, 1000, 1365, 2000, 10000, 28000]) {
    const r = Math.hypot(X2.re[k], X2.im[k]) / Math.hypot(X1.re[k], X1.im[k]);
    assert.ok(Math.abs(r - lr4HpMag(k * fs / L, 1000)) < 1e-9, `bin ${k}`);
    assert.ok(Math.abs(Math.atan2(X2.im[k], X2.re[k]) - Math.atan2(X1.im[k], X1.re[k])) < 1e-6 || r < 1e-6, 'zero phase');
  }
  let s1 = 0, s2 = 0; for (let i = 0; i < L; i++) { s1 += v2.xUnfiltered[i] ** 2; s2 += v2.x[i] ** 2; }
  assert.ok(Math.abs(s1 / L - 1) < 1e-12, 'unfiltered RMS 1'); assert.ok(s2 / L < 0.5, 'filtered RMS below (not renormalised)');
  // unfiltered v2 = v1 up to the rotation (rotation is chosen on the played signal)
  let pk = 0, sq = 0; for (let i = 0; i < L; i++) { pk = Math.max(pk, Math.abs(v2.x[i])); sq += v2.x[i] ** 2; }
  assert.ok(Math.abs(v2.crestDb - 20 * Math.log10(pk / Math.sqrt(sq / L))) < 1e-9);
  assert.ok(v1.x !== v2.x);
});

test('AE request: crest at f_HP = 10 kHz over 100 seeds stays inside 10.5…14 dB (minimum reported)', () => {
  const cr = [];
  for (let c = 0; c < 100; c++) cr.push(periodicPinkUnit({ seed: 4242 + 17 * c, L, fs, bandHz: band, version: 2, hpHz: 10000 }).crestDb);
  const min = Math.min(...cr), max = Math.max(...cr);
  console.log(`  crest at f_HP 10 kHz, 100 seeds: min ${min.toFixed(2)}, median ${cr.sort((a, b) => a - b)[50].toFixed(2)}, max ${max.toFixed(2)} dB`);
  assert.ok(min >= 10.5 && max <= 14);
});

// A18 for v2: pinned per runtime; v1 hashes are unchanged (stimulus.test.js)
const GOLDEN_V2 = {
  4242: '84952fdc45f82f9b73e60ad6d55ecae4f1bbe2c856597de490581f107eed25ff/4242/37223',
  4259: '1055357353d2bbed4d058aeffa969e7763b051cf65bb85466ab4580fc1ee64e7/4259/62145',
  4276: '94aebac7b8b9a0f8b06b8cdafccb8cda69c88f2a050552f62a5a7f7432642064/4276/37720',
};
test('A18 v2 golden SHA-256 (f_HP 1000 Hz, −35 dBFS)', () => {
  const got = {};
  for (const seed of Object.keys(GOLDEN_V2)) {
    const st = channelStimulus({ seed: Number(seed), L, fs, bandHz: band, levelDbfsRms: -35, version: 2, hpHz: 1000 });
    got[seed] = createHash('sha256').update(Buffer.from(st.period.buffer)).digest('hex') + `/${st.seed}/${st.rotation}`;
  }
  console.log('  A18 v2 hashes', JSON.stringify(got));
  for (const [k, v] of Object.entries(GOLDEN_V2)) if (v) assert.equal(got[k], v, `stimulus v2 seed ${k} changed`);
});

test('plan: v2 iff any stimulusHpHz; explicit version mismatches refused; HP range', () => {
  const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'Tw', stimulusHpHz: 1000 }];
  assert.equal(buildPlan({ channels: [{ out: 0 }] }).stimulusVersion, 1);
  const p2 = buildPlan({ channels: chans });
  assert.equal(p2.stimulusVersion, 2); assert.equal(p2.channels[1].stimulusHpHz, 1000); assert.ok(!('stimulusHpHz' in p2.channels[0]));
  assert.throws(() => buildPlan({ channels: chans, stimulusVersion: 1 }), (e) => e.code === 'stimulus-version');
  assert.throws(() => buildPlan({ channels: [{ out: 0 }], stimulusVersion: 2 }), (e) => e.code === 'stimulus-version');
  for (const hp of [5, 20000, 'x']) assert.throws(() => buildPlan({ channels: [{ out: 0, stimulusHpHz: hp }] }), (e) => e.code === 'stimulus-hp');
  // v2 channel without HP = exactly v1
  const a = channelStimulus({ seed: 4242, L, fs, bandHz: band, levelDbfsRms: -35 });
  const b = channelStimulus({ seed: 4242, L, fs, bandHz: band, levelDbfsRms: -35, version: 2, hpHz: null });
  assert.deepEqual(Buffer.from(a.period.buffer), Buffer.from(b.period.buffer));
});

test('requiredStimulusHpHz: mandatory for mid/high or lower XO ≥ 500 Hz at max(user, XO/2); high without lower edge refused', () => {
  const topo = { edges: [{ id: 'xo2k', kind: 'crossover', fcHz: 2000 }, { id: 'xo200', kind: 'crossover', fcHz: 200 }, { id: 'hp22', kind: 'protect-hp', fcHz: 22 }] };
  assert.equal(requiredStimulusHpHz({ id: 't', way: 'high', band: { low: 'xo2k', high: null }, protectionHpHz: null }, topo), 1000);
  assert.equal(requiredStimulusHpHz({ id: 't', way: 'high', band: { low: 'xo2k', high: null }, protectionHpHz: 1500 }, topo), 1500);
  assert.equal(requiredStimulusHpHz({ id: 'm', way: 'full', band: { low: 'xo2k', high: null }, protectionHpHz: null }, topo), 1000);
  assert.equal(requiredStimulusHpHz({ id: 'tops', way: 'full', band: { low: 'xo200', high: null }, protectionHpHz: null }, topo), null);
  assert.equal(requiredStimulusHpHz({ id: 'sub', way: 'sub', band: { low: 'hp22', high: 'xo200' }, protectionHpHz: null }, topo), null);
  assert.throws(() => requiredStimulusHpHz({ id: 't', way: 'high', band: { low: null, high: null } }, topo), (e) => e.code === 'unprotected-hf-driver');
});

test('governor: v2 program passes E-12/E-12a; v1↔v2 swaps, removed/changed HP in the provenance → provenance', () => {
  const g = armed();
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'Tw', stimulusHpHz: 1000 }] });
  const prog = programFromPlan(plan);
  assert.ok(g.check(prog, ctx));
  const v1plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'Tw' }] }), v1prog = programFromPlan(v1plan);
  assert.throws(() => g.check({ ...prog, buffers: v1prog.buffers }, ctx), (e) => e.code === 'provenance');          // v1 buffers declared v2
  assert.throws(() => g.check({ ...v1prog, buffers: prog.buffers }, ctx), (e) => e.code === 'provenance');      // v2 buffers declared v1
  const stripped = structuredClone(plan); delete stripped.channels[1].stimulusHpHz; stripped.stimulusVersion = 1;
  assert.throws(() => g.check({ ...prog, provenance: { kind: 'plan', plan: stripped } }, ctx), (e) => e.code === 'provenance');
  const moved = structuredClone(plan); moved.channels[1].stimulusHpHz = 999;
  assert.throws(() => g.check({ ...prog, provenance: { kind: 'plan', plan: moved } }, ctx), (e) => e.code === 'provenance');
  // pink identify with the same HP; short excerpt: actual RMS between fades ≤ declared
  const pk = pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 1, stimulusHpHz: 2000 });
  assert.ok(g.check(pk, ctx));
  const b = pk.buffers.get(1); let s = 0; for (let i = 2400; i < b.length - 2400; i++) s += b[i] ** 2;
  assert.ok(10 * Math.log10(s / (b.length - 4800)) < -40, 'filtered excerpt below the declared (unfiltered) level');
  // E-12a: a v1 period checked against a v2 profile (missing HP) is refused by the stopband rule
  const v1p = channelStimulus({ seed: 4259, L, fs, bandHz: band, levelDbfsRms: -35 }).period;
  assert.ok(signalShapeIssues(v1p, fs, band, 2000).length > 0);
  assert.deepEqual(signalShapeIssues(channelStimulus({ seed: 4259, L, fs, bandHz: band, levelDbfsRms: -35, version: 2, hpHz: 2000 }).period, fs, band, 2000), []);
});

test('analysis of a v2 channel: H exact through the HP (X_c known), valid band from f_HP/1.5', async () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'Tw', stimulusHpHz: 1000 }] });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom({ channels: { 0: { delayMs: 10 }, 1: { delayMs: 11 } } }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const r = analyse(rec, plan), tw = r.channels[1];
  for (const f of [800, 2000, 10000]) { const k = Math.round(f * L / fs); assert.ok(Math.abs(20 * Math.log10(Math.hypot(tw.hRe[k], tw.hIm[k]))) < 0.01, `|H| at ${f} Hz`); }
  assert.ok(Math.abs(tw.quality.usefulBandHz[0] - 1000 / 1.5) < 1e-9);
  assert.ok(r.stimulus[1].levelDbfsRms < -35 - 0.5, 'actual played level of the HP channel is below the declared');
  const { toMeasurement } = await import('../../../src/engine/result.js');
  const m = toMeasurement({ result: r, error: null, plan, recording: null, meta: {} });
  assert.deepEqual(m.channels.map((c) => c.validFromHz), [20, 1000 / 1.5], 'validFromHz written for every channel');
});

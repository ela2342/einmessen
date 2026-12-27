// BUG-055 (D-035, architect §11.2, AE): live at the device rate. The governor refuses any program at another rate than the
// open device (binding, all kinds); the program builders run at 44.1/48/96 kHz with L per rate; live TF at 96 kHz with
// L = 131072; the policy's sampleRates gate the LIVE open (strict: 48 kHz). Pure Node, sim only.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SafetyGovernor, pinkProgram, pinkSetProgram, liveTfProgram, programFromPlan } from '../../../src/engine/io/adapter.js';
import { STRICT_POLICY, sampleRateAllowed } from '../../../src/engine/io/safety-policy.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { LiveTf } from '../../../src/engine/live/tf.js';
import { channelStimulus } from '../../../src/engine/stimulus.js';
import { interpAt, kernelForRate } from '../../../src/engine/dsp/resample.js';
import { mulberry32 } from '../../../src/engine/dsp/prng.js';
import { PERIOD_SAMPLES_BY_RATE } from '../../../src/contracts/constants.js';

const SP3_96K = 'pending architect + AD ruling: SP-3 RMS window = one period at 96 kHz (65536 samples refuse valid 96 k programs by ≈ 0.2 dB)';
const CTX = (fs) => ({ outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs });
const opened = [];
after(async () => { for (const a of opened) await a.close(); });

test('governor (binding): every program kind at another rate than the device → sample-rate; no rate in ctx → refused', { todo: SP3_96K }, () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const progs = {
    plan: (fs) => programFromPlan(buildPlan({ channels: [{ out: 0, kind: 'main' }], sampleRate: fs, levelDbfsRms: -50 })),
    pink: (fs) => pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, sampleRate: fs }),
    'pink-set': (fs) => pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -55, durationS: 2, sampleRate: fs }),
    'live-tf': (fs) => liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 3, sampleRate: fs }),
  };
  for (const [kind, mk] of Object.entries(progs)) {
    for (const fs of [44100, 48000, 96000]) {
      assert.ok(g.check(mk(fs), CTX(fs)).checked, `${kind} at ${fs} on a ${fs} device`);
      for (const dev of [44100, 48000, 96000].filter((d) => d !== fs)) assert.throws(() => g.check(mk(fs), CTX(dev)), (e) => e.code === 'sample-rate', `${kind} ${fs} on ${dev}`);
    }
    const { sampleRate, ...noRate } = CTX(48000); void sampleRate;
    assert.throws(() => g.check(mk(48000), noRate), (e) => e.code === 'sample-rate', `${kind}: ctx without a rate`);
  }
});

test('governor (binding) at 44.1/48 kHz: a program at the other rate → sample-rate (every kind); no rate in ctx → refused', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const mk = [(fs) => programFromPlan(buildPlan({ channels: [{ out: 0, kind: 'main' }], sampleRate: fs, levelDbfsRms: -50 })),
              (fs) => pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, sampleRate: fs }),
              (fs) => pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -55, durationS: 2, sampleRate: fs }),
              (fs) => liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 3, sampleRate: fs })];
  for (const m of mk) {
    assert.ok(g.check(m(44100), CTX(44100)).checked); assert.ok(g.check(m(48000), CTX(48000)).checked);
    assert.throws(() => g.check(m(48000), CTX(44100)), (e) => e.code === 'sample-rate');
    assert.throws(() => g.check(m(44100), CTX(48000)), (e) => e.code === 'sample-rate');
    assert.throws(() => g.check(m(48000), { ...CTX(48000), sampleRate: undefined }), (e) => e.code === 'sample-rate');
  }
});

test('builders at 44.1/48/96 kHz: L per rate (65536/65536/131072); pink-set needs a full period', () => {
  for (const fs of [44100, 48000, 96000]) {
    const L = PERIOD_SAMPLES_BY_RATE[fs];
    assert.equal(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, sampleRate: fs }).periodSamples, L);
    assert.equal(pinkSetProgram({ channels: [{ out: 0 }], levelDbfsRms: -50, durationS: 3, sampleRate: fs }).periodSamples, L);
    assert.equal(liveTfProgram({ out: 0, levelDbfsRms: -50, durationS: 3, sampleRate: fs }).periodSamples, L);
  }
  assert.throws(() => pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, sampleRate: 32000 }), (e) => e.code === 'program');
  assert.throws(() => pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2, sampleRate: 96000, periodSamples: 65536 }), (e) => e.code === 'program');
});

test('policy: strict sampleRates = every D-035 rate (D-068, universal); a test policy may list fewer; describePolicy shows them', () => {
  assert.deepEqual([...STRICT_POLICY.sampleRates], [44100, 48000, 96000]);
  assert.equal(sampleRateAllowed(STRICT_POLICY, 48000), true); assert.equal(sampleRateAllowed(STRICT_POLICY, 44100), true); assert.equal(sampleRateAllowed(STRICT_POLICY, 32000), false);
  assert.deepEqual([...createSafetyPolicy({ sampleRates: [96000, 44100] }).sampleRates], [44100, 96000]);   // test factory (D-058: no unlock)
  for (const bad of [[], [32000], ['48000'], 48000]) assert.throws(() => createSafetyPolicy({ sampleRates: bad }), (e) => e.code === 'test-policy-invalid', JSON.stringify(bad));
  assert.deepEqual([...new SafetyGovernor().describePolicy().sampleRates], [44100, 48000, 96000]);
});

test('sim (D-035): ladder + measurement at 44.1 and 96 kHz under the strict governor (the sim measures every rate)', { todo: SP3_96K }, async () => {
  for (const fs of [44100, 96000]) {
    const a = createSimAdapter({ room: 'ideal', speed: 100, sampleRate: fs }); opened.push(a);
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
    const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }], sampleRate: fs, blocks: 1 });
    const client = createEngineClient({ mode: 'inline' });
    const lad = await runLevelLadder({ adapter: a, client, channels: plan.channels });
    assert.ok(lad.ok, `${fs}: ladder ${lad.code} ${lad.message}`);
    const m = await runMeasurement({ adapter: a, client, plan, ladder: lad.handle, interim: false });
    assert.equal(m.status, 'ok', `${fs}: ${JSON.stringify(m.analysis.errors)}`);
    assert.equal(m.sampleRate, fs);
    assert.ok(Math.abs(m.channels[1].tPeakS - m.channels[0].tPeakS - 0.0025) < 2 / fs, `${fs}: R − L ${(m.channels[1].tPeakS - m.channels[0].tPeakS) * 1000} ms`);
  }
});

test('live TF at 96 kHz (AE: L = 131072): pure delay → |H| ±0.1 dB, delay ±0.01 ms; 50 ppm drift + 30 dB SNR → drift ±1 ppm, |H| ±0.2 dB to 10 kHz', () => {
  const fs = 96000, L = 131072, SEED = 4242;
  const st = channelStimulus({ seed: SEED, L, fs, bandHz: [16, 21000], levelDbfsRms: -40 });
  const p = st.period;
  const ref = { seed: SEED, levelDbfsRms: -40, stimulusHpHz: null, L, startFrame: 0, phaseOffset: 0, latencyFrames: 0 };
  const near = (ev, f) => { let b = 0; for (let i = 0; i < ev.fHz.length; i++) if (Math.abs(Math.log(ev.fHz[i] / f)) < Math.abs(Math.log(ev.fHz[b] / f))) b = i; return b; };
  const run = (y, opts) => { const tf = new LiveTf({ fs, stimulus: ref, ...opts }); for (let o = 0; o < y.length; o += 8192) tf.push(o, y.subarray(o, Math.min(y.length, o + 8192))); return tf.read(); };
  // pure delay 960.74 samples (10.0077 ms) × 0.5
  const D = 960.74, k = kernelForRate(fs), n = 12 * fs, y = new Float32Array(n);
  const ext = new Float64Array(n + 2 * L); for (let i = 0; i < ext.length; i++) ext[i] = p[i % L];
  for (let i = 0; i < n; i++) y[i] = 0.5 * interpAt(ext, i - D + L, k);
  const ev = run(y, { averaging: 4 });
  assert.equal(ev.status, 'running');
  for (const f of [100, 1000, 10000]) assert.ok(Math.abs(ev.magDb[near(ev, f)] + 6.0206) < 0.1, `${f} Hz: ${ev.magDb[near(ev, f)]}`);
  assert.ok(Math.abs(ev.delayMs - D / fs * 1000) < 0.01, `delay ${ev.delayMs} vs ${D / fs * 1000}`);
  // 50 ppm drift, noise 30 dB below the stimulus
  let ps = 0; for (const v of p) ps += v * v; const sigma = Math.sqrt(ps / L) * Math.pow(10, -30 / 20);
  const r = mulberry32(5), gauss = () => { let u = 0; while (u === 0) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  const eps = 50e-6, n2 = 30 * fs, y2 = new Float32Array(n2), ext2 = new Float64Array(n2 + 2 * L); for (let i = 0; i < ext2.length; i++) ext2[i] = p[i % L];
  for (let i = 0; i < n2; i++) y2[i] = interpAt(ext2, i / (1 + eps) - 300 + L, k) + sigma * gauss();
  const ev2 = run(y2, { averaging: 'inf' });
  assert.ok(Math.abs(ev2.driftPpm - 50) < 1, `drift ${ev2.driftPpm}`);
  for (const f of [100, 1000, 5000, 10000]) assert.ok(Math.abs(ev2.magDb[near(ev2, f)]) < 0.2, `${f} Hz: ${ev2.magDb[near(ev2, f)]}`);
  assert.ok(!ev2.warnings.includes('clock-slip'), `${ev2.warnings}`);
});

test('static (BUG-055): no 48 kHz literal left in the WebAudio adapter; open() checks the policy rate; the governor rate check is for every kind', () => {
  const wa = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(wa, /48000/, 'webaudio.js: no fixed 48 kHz');
  assert.match(wa, /sampleRateAllowed\(policy, ctx\.sampleRate\)/);
  assert.match(wa, /sampleRate === 'device' \? \{\} : \{ sampleRate \}/, "'device' opens without a rate");
  assert.doesNotMatch(wa, /getUserMedia\(\{ audio: \{[^}]*sampleRate/, 'no mic rate constraint');
  const ad = readFileSync(new URL('../../../src/engine/io/adapter.js', import.meta.url), 'utf8');
  assert.doesNotMatch(ad, /kind === 'live-tf' && ctx\?\.sampleRate/, 'the old live-TF-only rate check is gone');
});

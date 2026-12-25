// E-70 / E-70a / E-70b (D-050, engine-spec v1.34…v1.38) and AD ST-2/ST-3: gradual level increase. The governor builds
// the ramp itself (preamble of the program's own periodic sequence, or a ramp over a preview's start), strictRamp is ON
// for every arming, the ladder ramps with streaming checks and a joint step, the watchdog follows the gain.
// Pure Node, sim adapter only (no device, no audio).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SafetyGovernor, pinkProgram, pinkSetProgram, liveTfProgram, programFromPlan, envelopeIssue, envelopeDbAt, rampFrames,
         strictPreambleS, RAMP_FLOOR_DBFS, RAMP_RATE_DB_PER_S } from '../../../src/engine/io/adapter.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { Watchdog, watchSpec } from '../../../src/engine/io/watchdog.js';
import { runLevelLadder, ladderDurationS, plannedPreamble, LADDER_CAPTURE_LEAD_S } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { ROOMS } from '../../../src/engine/io/sim-room.js';
import { SAFETY_ERROR_CODES } from '../../../src/contracts/safety.js';
import { withLadder, RAMP_ROOM, quietRoom } from './_ladder.js';   // E-90: RAMP_ROOM ramps to −35 (no +30 dB early stop below it)

const fs = 48000, F = 2400;
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
const chans3 = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
async function sim(room = 'ideal', extra = {}, armOpts = {}) {
  const a = createSimAdapter({ room, speed: 200, ...extra }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology(), ...armOpts });
  return a;
}
/** Worst rise (dB) of the APPLIED gain over any 1 s, sampled every 10 ms, counted from −50 dBFS at the first sound (E-70b oracle). */
function worstRise(gainDbAt, from, to, startDbfs) {
  const step = 480, pts = [];
  for (let f = from; f <= to; f += step) pts.push(gainDbAt(f));
  let worst = -Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = Math.max(0, i - 100); j < i; j++) worst = Math.max(worst, pts[i] - pts[j]);
  return { worst, peak: Math.max(...pts), start: startDbfs };
}

test('ST-2/ST-3: strictRamp is ON for every arming; only arm(…, { strictRamp: false }) turns it off, for that arming only', () => {   // qe-allow-atrig: test name: the opt-out exists only via arm
  const g = new SafetyGovernor();
  assert.equal(g.strictRamp, true);
  g.arm('k', { topology: simpleTopology() }); assert.equal(g.strictRamp, true); assert.equal(g.rampMode, 'strict');
  g.arm('k', { strictRamp: false }); assert.equal(g.strictRamp, false); assert.equal(g.rampMode, 'atRig');   // qe-allow-atrig: proves the arm option is the only opt-out
  g.arm('k'); assert.equal(g.strictRamp, true, 're-arm without the option → strict again');
  g.arm('k', { strictRamp: false }); g.disarm('x'); assert.equal(g.strictRamp, true, 'any disarm → strict');   // qe-allow-atrig: disarm resets the opt-out
  g.arm('k2'); assert.equal(g.strictRamp, true, 'another device → strict');
  for (const v of ['false', 0, null, {}]) assert.throws(() => g.arm('k', { strictRamp: v }), (e) => e.code === 'arm', String(v));
  assert.deepEqual(g.log.filter((e) => e.type === 'armed').map((e) => e.strictRamp), [true, false, true, false, true]);
  assert.throws(() => { g.strictRamp = false; }, TypeError, 'read only');   // qe-allow-atrig: setter must not exist
  // no other path: the policy, the program and the check context cannot turn it off
  const ch = g.check(pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 2 }), { ...CTX, deviceKey: 'k2', strictRamp: false, rampMode: 'atRig' });   // qe-allow-atrig: ctx cannot turn it off
  assert.equal(ch.rampMode, 'strict'); assert.ok(ch.preambleFrames > 0);
  assert.equal(g.log.filter((e) => e.type === 'checked').pop().rampMode, 'strict');
  for (const c of ['ramp-too-fast', 'extend-during-ramp']) assert.ok(SAFETY_ERROR_CODES[c], c);
});

test('E-70: the governor ramps a pink program from −50 dBFS at ≤ 0.6 dB/s as a preamble; the requested program follows bit-exactly', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const p = pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 4 });
  const c = g.check(p, CTX), e = c.envelope;
  const R = rampFrames(15, fs);
  assert.equal(R, Math.ceil(25 * fs));
  assert.equal(c.preambleFrames, F + R); assert.equal(c.playFrames, p.playFrames + F + R);
  assert.deepEqual(e.knots.map((k) => [...k]), [[F, -15], [F + R, 0]]);
  assert.equal(e.fromDbfs, -50); assert.equal(e.toDbfs, -35); assert.ok(e.rateDbPerS <= RAMP_RATE_DB_PER_S && e.rateDbPerS > 0.5999);
  const x = c.buffers.get(1), y = p.buffers.get(1);
  for (let i = 0; i < y.length; i += 101) assert.equal(x[c.preambleFrames + i], y[i]);
  for (let j = 0; j < c.preambleFrames; j += 97) assert.equal(x[j], x[j + 65536], 'the preamble is the same periodic sequence');
  assert.equal(c.fade.fadeInEndFrame, F); assert.equal(c.fade.fadeOutStartFrame, c.playFrames - F);
  assert.ok(Math.abs(strictPreambleS(-35) - c.preambleFrames / fs) < 1e-9);
  // at or below the floor: no ramp, the program as before
  const q = g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 2 }), CTX);
  assert.equal(q.preambleFrames, 0); assert.equal(q.envelope, null);
  // a short excerpt (< 1 period) above the floor becomes the standard periodic stream (governor-checked levels)
  const s = g.check(pinkProgram({ out: 0, levelDbfsRms: -45, durationS: 1 }), CTX);
  assert.equal(s.playFrames, 48000 + F + rampFrames(5, fs));
});

test('E-70: measurement preamble = segment 0 (with its Hadamard sign) continued backwards; RA-7: the power SUM starts at −50', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R', trimDb: -6 }, { out: 2, role: 'Sub', kind: 'sub' }] });
  const p = programFromPlan(plan), c = g.check(p, CTX), P = c.preambleFrames;
  const S = 10 * Math.log10(2 * Math.pow(10, -3.5) + Math.pow(10, -4.1));     // −35, −41, −35 → power sum
  assert.ok(Math.abs(c.envelope.startDb - (-50 - S)) < 1e-9, `start ${c.envelope.startDb}`);
  assert.ok(Math.abs(c.envelope.fromSumDbfs + 50) < 1e-9 && Math.abs(c.envelope.toSumDbfs - S) < 1e-9);
  assert.equal(P, F + rampFrames(-c.envelope.startDb, fs));
  for (const [out, y] of p.buffers) {
    const x = c.buffers.get(out);
    for (let i = 0; i < 2 * 65536; i += 257) assert.equal(x[P + i], y[i]);
    for (let j = P - 3; j < P + 3; j++) assert.equal(x[j], y[((j - P) % 65536 + 65536) % 65536], `seam out ${out} frame ${j - P}`);
  }
});

test('QE #1 / RA-4 / RA-5: envelopeIssue refuses a fade-in above the start, a fast segment, a jump, > 0 dB; accepts the governor\'s', () => {
  const opt = { fs, fadeFrames: F, startMaxDb: -15, endFrame: 40 * fs };
  const ok = { knots: [[F, -15], [F + rampFrames(15, fs), 0]] };
  assert.equal(envelopeIssue(ok, opt), null);
  assert.match(envelopeIssue({ knots: [[F, -10], [F + 25 * fs, 0]] }, opt), /fade-in reaches/);                 // "fade-in" to −40 for a −35 program
  assert.match(envelopeIssue({ knots: [[F, -15], [F + 20 * fs, 0]] }, opt), /0\.6 dB\/s/);                      // 0.75 dB/s
  assert.match(envelopeIssue({ knots: [[F, -15], [F + 10 * fs, -15], [F + 10 * fs + 1, -9], [F + 30 * fs, 0]] }, opt), /0\.6 dB\/s/);   // a 6 dB jump
  assert.match(envelopeIssue({ knots: [[F, -15], [F + 25 * fs, 1]] }, opt), /invalid/);
  assert.match(envelopeIssue(null, opt), /starts above/);
  assert.equal(envelopeIssue(null, { ...opt, startMaxDb: 0 }), null);
  // + 1 % tolerance, not more
  assert.equal(envelopeIssue({ knots: [[F, -15], [F + Math.round(25 / 1.009 * fs), 0]] }, opt), null);
  assert.ok(envelopeIssue({ knots: [[F, -15], [F + Math.round(25 / 1.02 * fs), 0]] }, opt));
});

test('E-70 sim oracle: the applied gain (outputGainAt × level) never rises > 0.6 dB in 1 s, first sound ≤ −50 dBFS; STOP still instant', async () => {
  const a = await sim(RAMP_ROOM, { speed: 400 });
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 2 }), { ladder: lad });
  const lv = (f) => { const g = a.outputGainAt(f); return g > 0 ? -35 + 20 * Math.log10(g) : -Infinity; };
  const s0 = pb.startFrame + F;                                          // the end of the 50 ms fade
  assert.ok(lv(s0) <= RAMP_FLOOR_DBFS + 1e-6, `start ${lv(s0)}`);
  const r = worstRise(lv, s0, pb.startFrame + pb.durationFrames - F, -50);
  assert.ok(r.worst <= 0.6 * 1.01 + 1e-6, `worst rise ${r.worst} dB/s`);
  assert.ok(Math.abs(r.peak + 35) < 1e-6);
  await new Promise((res) => { const t = () => (a.nowFrame() > pb.startFrame + 10 * fs ? res() : setTimeout(t, 2)); t(); });
  a.stopAll();
  const sf = a.lastPlayback.stopFrame;
  assert.equal(a.outputGainAt(sf + Math.round(0.05 * fs)), 0, 'STOP within 50 ms (decreases are instant)');
  assert.equal(await pb.done, 'stopped');
});

test('atRig (this arming only): after the ladder the confirmed set may start at once; a superset/higher level or no handle ramps; stale → refused', async () => {
  const a = await sim(RAMP_ROOM, { speed: 400 }, { strictRamp: false });   // qe-allow-atrig: atRig confirmed-set start (sim, no audio)
  const lad = await withLadder(a, chans3);
  const plan = buildPlan({ channels: chans3 });
  assert.equal(plannedPreamble({ adapter: a, ladder: lad, plan }).preambleS, 0, 'planning helper = what play() does');
  assert.ok(plannedPreamble({ adapter: a, plan }).preambleS > 30, 'without the handle: the strict sum floor');
  const confirmed = a.play(programFromPlan(plan), { ladder: lad });
  assert.equal(confirmed.preambleFrames, 0, 'set {0,1,2} at −35 confirmed by the joint step → 50 ms fade only');
  assert.equal(confirmed.rampMode, 'atRig');
  confirmed.stop(); await confirmed.done;
  const single = a.play(pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 2 }), { ladder: lad });   // subset of the set at ≤ the level
  assert.equal(single.preambleFrames, 0);
  single.stop(); await single.done;
  // re-arm (no option) → strict: the same program ramps from −50 again
  a.governor.arm(a.deviceKey());
  const again = a.play(programFromPlan(plan), { ladder: lad });
  assert.equal(plannedPreamble({ adapter: a, ladder: lad, plan }).preambleS, again.preambleFrames / fs, 'planning helper = play() under strict');
  assert.equal(plannedPreamble({ adapter: a, ladder: lad, levels: { 0: -40 } }).preambleS, (F + rampFrames(10, fs)) / fs);
  assert.ok(again.preambleFrames > 25 * fs && again.rampMode === 'strict');
  again.stop(); await again.done;
});

test('atRig: a set confirmed only per channel starts at S_conf,single − 10·log10 n (RA-1) and ramps the rest', async () => {
  const a = await sim('ideal', { speed: 400 }, { strictRamp: false });   // qe-allow-atrig: atRig RA-1 start level (sim)
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);           // only out 0 confirmed
  const g = a.governor;
  // a direct check with the adapter-resolved confirmation (the governor never takes caller numbers: here ctx comes from the test,
  // standing in for the adapter; play() derives it from the handle)
  const c = g.check(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -35, durationS: 2 }),
                    { ...CTX, deviceKey: a.deviceKey(), confirmed: { singles: { 0: -35, 1: -35 }, sets: [] } });
  assert.ok(Math.abs(c.envelope.startDb + 10 * Math.log10(2)) < 1e-9, `start ${c.envelope.startDb}`);
  assert.equal(c.preambleFrames, F + rampFrames(10 * Math.log10(2), fs));
  // with an unconfirmed channel in the set → the floor rule
  const d = g.check(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -35, durationS: 2 }), { ...CTX, deviceKey: a.deviceKey(), confirmed: { singles: { 0: -35 }, sets: [] } });
  assert.ok(Math.abs(d.envelope.startDb - (-50 - (-35 + 10 * Math.log10(2)))) < 1e-9, 'RA-7: the strict floor on the sum');
  void lad;
});

const DEFAULT_QUIET = quietRoom(ROOMS.default);   // E-90: the ladder ramps to the planned −35 (no +30 dB early stop below it)
test('E-70 analysis: a strict run (25 s preamble cut out) equals an atRig run without preamble (same seed): |H| ±0.05 dB, drift ±0.5 ppm', async () => {
  const client = createEngineClient({ mode: 'inline' }), plan = buildPlan({ channels: chans3, blocks: 2 });
  const run = async (armOpts) => {
    const a = await sim(DEFAULT_QUIET, { speed: 400 }, armOpts);
    const ladder = await withLadder(a, plan.channels);
    let pre = null;
    const m = await runMeasurement({ adapter: a, client, plan, ladder, interim: false, onProgress: (p) => { if (p.preambleS !== undefined) pre = p.preambleS; } });
    await a.close();
    return { m, pre };
  };
  const s = await run({}), r = await run({ strictRamp: false });   // qe-allow-atrig: analysis equivalence strict vs atRig (sim)
  assert.ok(s.pre > 25 && r.pre === 0, `${s.pre} / ${r.pre}`);
  assert.equal(s.m.status, 'ok', JSON.stringify(s.m.analysis.errors)); assert.equal(r.m.status, 'ok', JSON.stringify(r.m.analysis.errors));
  assert.ok(Math.abs(s.m.analysis.driftPpm - r.m.analysis.driftPpm) < 0.5, `${s.m.analysis.driftPpm} vs ${r.m.analysis.driftPpm}`);
  for (let c = 0; c < 3; c++) {
    const hs = s.m.channels[c], hr = r.m.channels[c];
    // the sim's mic clock starts at the capture start: arrivals shift by ε·P, common to all channels (≈ latency)
    const shift = s.m.analysis.driftPpm * 1e-6 * s.pre;
    assert.ok(Math.abs(hs.tPeakS - hr.tPeakS - shift) < 1.5 / fs, `ch ${c}: ${hs.tPeakS} vs ${hr.tPeakS} + ${shift}`);
    const mag = (ch) => ch.tf?.magDb ?? ch.magDb;
    const ms = mag(hs), mr = mag(hr);
    if (ms && mr) {
      let worst = 0; for (let k = 0; k < ms.length; k++) if (Number.isFinite(ms[k]) && Number.isFinite(mr[k])) worst = Math.max(worst, Math.abs(ms[k] - mr[k]));
      assert.ok(worst < 0.05, `ch ${c}: |H| differs by ${worst} dB`);
    }
  }
});

test('E-70 watchdog: the expectation follows the envelope — no trip on a normal ramp (10 seeds), a trip when the mic rises faster', () => {
  const knots = [[F, -15], [F + rampFrames(15, fs), 0]];
  const env = { knots, holdFrames: 0, rampStartFrame: F, rampEndFrame: knots[1][0] };
  const spec = watchSpec({ envelope: env }, { expected: -60, ambMs: Math.pow(10, -9), sigMs: Math.pow(10, -6) }, 0, fs);
  assert.equal(spec.mode, 'env');
  const run = (seed, extraDbAt) => {
    const wd = new Watchdog(fs); wd.arm(0); wd.expectEnvelope(spec);
    let st = seed;
    const rnd = () => { st = (st * 1103515245 + 12345) & 0x7fffffff; return st / 0x7fffffff - 0.5; };
    for (let q = 0; q * 128 < 28 * fs; q++) {
      const t = (q + 1) * 128 / fs, gDb = envelopeDbAt(env, (q + 1) * 128), level = 10 * Math.log10(Math.pow(10, -9) + Math.pow(10, -6) * Math.pow(10, gDb / 10)) + extraDbAt(t);
      const ms = Math.pow(10, level / 10) * (1 + 0.3 * rnd());
      const r = wd.quantum(ms * 128, Math.sqrt(ms) * 3, 128, t);
      if (r) return { r, t };
    }
    return { r: null };
  };
  for (let seed = 1; seed <= 10; seed++) assert.equal(run(seed, () => 0).r, null, `seed ${seed}`);
  const fast = run(3, (t) => (t > 5 ? 2.5 * (t - 5) : 0));                // mic +2.5 dB/s faster than the envelope
  assert.equal(fast.r, 'mic-rms-expected'); assert.ok(fast.t > 9 && fast.t < 10, `trip at ${fast.t}`);
  // hold mode (ladder before any handle): nothing during the hold, then hold RMS + gain rise
  const henv = { knots: [[F, -15], [F + 2 * fs, -15], [F + 2 * fs + rampFrames(15, fs), 0]], holdFrames: 2 * fs, rampStartFrame: F + 2 * fs };
  const hs = watchSpec({ envelope: henv }, { expected: null, hold: true }, 0, fs);
  assert.equal(hs.mode, 'hold');
  const wd = new Watchdog(fs); wd.arm(0); wd.expectEnvelope(hs);
  for (let q = 0; q * 128 < 2.1 * fs; q++) assert.equal(wd.quantum(Math.pow(10, -7) * 128, 0.001, 128, (q + 1) * 128 / fs), null);
  assert.ok(Math.abs(wd.expectedAt(F / fs + 2 + 10) - (-70 + 6)) < 0.1, `expected ${wd.expectedAt(F / fs + 12)}`);
  assert.throws(() => new Watchdog(fs).expectEnvelope({ mode: 'env', knotsS: [[0, 3]], ambMs: 0, sigMs: 0 }), /invalid/);
});

test('E-70 ladder: per channel one 0.6 dB/s ramp −50 → −35 with 2 s holds, then the joint step; ≈ 30 s per channel', async () => {
  const a = await sim(RAMP_ROOM, { speed: 400 });
  const plays = [];
  a.on('playing', (e) => { if (e.playing) plays.push(e); });
  const ramps = [], steps = [], log = [];
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: chans3 }).channels,
    onRamp: (x) => { ramps.push(x); log.push(['ramp', x.out, x.phase]); }, onStep: (x) => { steps.push(x); log.push(['step', x.out, x.levelDbfs]); } });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  // worker-ui: the start hold (−50) is reported when it ends, i.e. while its program still ramps; the top hold at its end
  assert.deepEqual(steps.map((x) => [x.out, x.levelDbfs]), [[0, -50], [0, -35], [1, -50], [1, -35], [2, -50], [2, -35]]);
  for (const out of [0, 1, 2]) {                                        // load-independent: in stream order, not wall time
    const iHold = log.findIndex((e) => e[0] === 'step' && e[1] === out && e[2] === -50);
    const iTop = log.findIndex((e) => e[0] === 'ramp' && e[1] === out && e[2] === 'top');
    assert.ok(iHold >= 0 && iHold < iTop, `out ${out}: the −50 hold is reported before the ramp reaches the top (${iHold} < ${iTop})`);
  }
  assert.deepEqual(plays.map((e) => e.kind), ['pink', 'pink', 'pink', 'pink-set']);
  for (const e of plays) { assert.ok(Math.abs(e.ramp.fromSumDbfs + 50) < 1e-9); assert.equal(e.ramp.toDbfs, -35); assert.equal(e.ramp.holdS, 2); assert.ok(e.ramp.rateDbPerS <= 0.6); }
  assert.ok(Math.abs(plays[3].ramp.fromDbfs - (-50 - 10 * Math.log10(3))) < 1e-9, 'RA-7: the joint step starts at −54.8 per channel');
  assert.ok(ramps.length > 4 * 50, `streaming checks: ${ramps.length}`);
  assert.ok(ramps.some((x) => x.phase === 'hold') && ramps.some((x) => x.phase === 'ramp') && ramps.some((x) => x.phase === 'top'));
  // display duration = the programs actually scheduled + per step 2 s ambient + the capture lead + the play lead + 0.5 s gap
  // (BUG-124: both leads are LADDER_CAPTURE_LEAD_S)
  const progS = plays.reduce((t, e) => t + (e.endFrame - e.startFrame) / 48000, 0);
  assert.ok(Math.abs(ladderDurationS(3) - (progS + plays.length * (2 + 2 * LADDER_CAPTURE_LEAD_S + 0.5))) < 0.2, `display ${ladderDurationS(3)} vs ${progS} + steps`);
  assert.deepEqual(r.summary.sets.map((s) => s.outs), [[0, 1, 2]]);
});

test('E-70e (D-060): a deaf path aborts with ladder-no-signal at −35 (never earlier: a start below the room is normal); nothing plays afterwards', async () => {
  const deaf = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {} };
  const a = await sim(deaf, { speed: 5 });
  let maxLv = -Infinity;
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0 }] }).channels, onRamp: (x) => { maxLv = Math.max(maxLv, x.levelDbfs); } });
  assert.equal(r.ok, false); assert.equal(r.code, 'ladder-no-signal', r.message);
  assert.ok(r.levelDbfs >= -35.3 && r.levelDbfs <= -34.4, `abort at ${r.levelDbfs}`);
  const pb = a.lastPlayback, stop = pb.stopFrame;
  assert.ok(stop !== null, 'stopped');
  const lvAt = (f) => -35 + 20 * Math.log10(Math.max(a.outputGainAt(f), 1e-12));
  assert.ok(lvAt(stop) < r.levelDbfs + 1, `level at STOP ${lvAt(stop)} (latency bound: +1 dB)`);
  assert.equal(a.outputGainAt(stop + Math.round(0.05 * fs) + 1), 0);
  void maxLv;
});

test('E-70: a non-linear path (+2 dB per dB above −44 dBFS) → ladder-nonlinear; the output never goes > 1 dB above the first implausible reading', async () => {
  const room = { ...RAMP_ROOM, expander: { aboveDbfs: -44, dbPerDb: 2 } };
  const a = await sim(room, { speed: 5 });                              // slow virtual clock: the bound is about the engine, not sim lag under load
  const reads = [];
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0 }] }).channels, onRamp: (x) => reads.push(x) });
  assert.equal(r.ok, false); assert.equal(r.code, 'ladder-nonlinear', `${r.code} ${r.message}`);
  const stop = a.lastPlayback.stopFrame, lvStop = -35 + 20 * Math.log10(a.outputGainAt(stop));
  // the first implausible reading: the first window whose last-3-dB rise is > 5 dB (the expander makes it 6)
  assert.ok(r.levelDbfs < -40.5, `detected at ${r.levelDbfs}`);
  assert.ok(lvStop <= r.levelDbfs + 1 + 1e-6, `stopped at ${lvStop.toFixed(2)} dBFS, detected at ${r.levelDbfs.toFixed(2)}`);
});

test('a loud path (clip room) stops in the first hold, at −50 dBFS; pink sets only as the ladder\'s joint step; pre-ladder rules unchanged', async () => {
  const a = await sim({ ...ROOMS.clip, noise: { rmsDbfs: -80, color: 'pink', seed: 5 } }, { speed: 20 });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0 }] }).channels });
  assert.equal(r.ok, false); assert.match(r.code, /ladder-(peak|loud)|watchdog-tripped/);
  assert.ok(r.levelDbfs === null || r.levelDbfs <= -49.9, `abort at ${r.levelDbfs}`);
  const b = await sim('ideal', { speed: 400 });
  assert.throws(() => b.play(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -50, durationS: 2 })), (e) => e.code === 'ladder-required');
  const lad = await withLadder(b, [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]);
  assert.throws(() => b.play(pinkSetProgram({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -35, durationS: 2 }), { ladder: lad }), (e) => e.code === 'ladder-required');
  // QE #10: before a ladder ≤ −50 dBFS and ≤ 2 s, refused (never clamped) otherwise
  assert.throws(() => b.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 3 })), (e) => e.code === 'ladder-required');
  assert.throws(() => b.play(pinkProgram({ out: 0, levelDbfsRms: -49, durationS: 1 })), (e) => e.code === 'ladder-required');
  assert.throws(() => b.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1, preHoldS: 1 })), (e) => e.code === 'ladder-required');
});

test('RA-8: a check() result (even one made with a forged ctx.confirmed) is re-checked by play(): its ctx-derived ramp is lost → refused', async () => {
  const a = await sim('ideal', { speed: 400 }, { strictRamp: false });   // qe-allow-atrig: RA-8 needs the atRig path to forge ctx.confirmed
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const forged = a.governor.check(pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 2 }), { ...CTX, deviceKey: a.deviceKey(), confirmed: { singles: { 1: -35 }, sets: [] } });
  assert.equal(forged.preambleFrames, 0, 'the forged confirmation gives an unramped object …');
  assert.throws(() => a.play(forged, { ladder: lad }), (e) => ['fade', 'provenance', 'ladder-stale'].includes(e.code), '… that play() never schedules');
  const strictCheck = new SafetyGovernor(); strictCheck.arm('k', { topology: simpleTopology() });
  const ramped = strictCheck.check(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 2 }), CTX);
  assert.throws(() => a.play(ramped, { ladder: lad }), (e) => ['fade', 'provenance'].includes(e.code), 'a ramped check() result is not a program either');
});

test('live TF: the scheduled stop stays ≤ 120 s ahead with the preamble (CC-4) — a 120 s chunk at −35 is refused, 90 s plays', async () => {
  const a = await sim(RAMP_ROOM, { speed: 400 });
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  assert.throws(() => a.play(liveTfProgram({ out: 0, levelDbfsRms: -35, durationS: 120 }), { ladder: lad }), (e) => e.code === 'duration' && /CC-4/.test(e.message));
  const pb = a.play(liveTfProgram({ out: 0, levelDbfsRms: -35, durationS: 90 }), { ladder: lad });
  assert.ok(pb.durationFrames <= 120 * fs);
  pb.stop(); await pb.done;
});

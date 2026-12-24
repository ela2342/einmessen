// HOLD-1 / AD ES-1 (AE E-90 v1.58, architect §3.1, QE conditions 1–5): at an early stop the ladder lowers the output to
// the decision level (instant decrease) and holds it for one window (D + L), confirms from that steady window, then
// STOPs. Sim only (no audio); the WebAudio scheduling is checked statically (no AudioContext in Node).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pinkProgram, holdFor, SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { Watchdog } from '../../../src/engine/io/watchdog.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { withLadder } from './_ladder.js';

const fs = 48000, L = 65536, client = createEngineClient({ mode: 'inline' });
const opened = [];
after(async () => { for (const a of opened) await a.close(); });
const hp60 = [{ type: 'hp', fHz: 60 }];
// 0.6 s chain latency (0.5 s FIR + 0.1 s device); gain 0.25: the margin reaches +30 dB mid-ramp (≈ −41 dBFS)
const D_S = 0.6;
const FIR = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: { 0: { delayMs: D_S * 1000, gain: 0.25, filters: hp60 } } };
async function sim(room, speed = 2, governor) {
  const a = createSimAdapter({ room, speed, ...(governor ? { governor } : {}) }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  return a;
}
const lvOf = (a, f, top) => { const g = a.outputGainAt(f); return g > 0 ? top + 20 * Math.log10(g) : -Infinity; };

test('ES-1 / HOLD-1: early stop at 0.6 s latency — decision attributed one latency back (a), held at it (b), the two-part bound (c), then STOP', async () => {
  const a = await sim(FIR, 2);
  const held = [], reads = [];
  a.on('held', (e) => held.push(e));
  const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels, onRamp: (x) => reads.push(x) });
  assert.ok(r.ok, `${r.code} ${r.message}`);
  const c = r.channels[0], conf = c.confirmedDbfs, pb = a.lastPlayback, top = -35;
  assert.equal(c.early, true);
  assert.ok(conf > -50 && conf < -36, `confirmed ${conf}`);
  // QE 5: the hold is reported (event + lastPlayback)
  assert.equal(held.length, 1); assert.deepEqual({ ...pb.hold }, { levelDbfs: held[0].levelDbfs, atFrame: held[0].atFrame });
  const h = pb.hold.atFrame;
  // (b)/(c1): the held level = the decision level = the confirmed level; strictly ≤ decision + 0.05 dB
  assert.ok(Math.abs(pb.hold.levelDbfs - conf) <= 0.05, `held ${pb.hold.levelDbfs} vs confirmed ${conf}`);
  let maxHeld = -Infinity, prev = Infinity, rose = 0;
  for (let f = h; f < pb.stopFrame; f += 48) { const v = lvOf(a, f, top); maxHeld = Math.max(maxHeld, v); if (v > prev + 1e-9) rose++; prev = v; }
  assert.ok(maxHeld <= conf + 0.05, `held output ${maxHeld.toFixed(3)} > confirmed ${conf.toFixed(3)} + 0.05`);
  assert.equal(rose, 0, 'no increase during or after the hold (QE 1)');
  // the hold lasts one window: D + 50 ms + L (± one check interval), then the 50 ms STOP fade
  const holdS = (pb.stopFrame - h) / fs;
  assert.ok(holdS >= D_S + L / fs - 0.01 && holdS <= D_S + L / fs + 0.05 + 0.6, `held ${holdS.toFixed(2)} s`);
  assert.equal(a.outputGainAt(pb.stopFrame + Math.round(0.05 * fs) + 1), 0, 'STOP within 50 ms after the hold');
  // (c2): the transient before the hold ≤ 0.6 dB/s × (D + L/2 + 0.5 s) + 0.1 dB above the decision level
  let maxPre = -Infinity; for (let f = pb.startFrame; f < h; f += 48) maxPre = Math.max(maxPre, lvOf(a, f, top));
  const bound = conf + 0.6 * (D_S + L / fs / 2 + 0.5) + 0.1;
  assert.ok(maxPre <= bound, `transient ${maxPre.toFixed(2)} dBFS > bound ${bound.toFixed(2)} (confirmed ${conf.toFixed(2)})`);
  // (a): the decision is attributed one latency back — what played at the decision was clearly above the confirmed level
  assert.ok(lvOf(a, h - 128, top) - conf >= 0.6 * D_S * 0.8, `at the decision ${lvOf(a, h - 128, top).toFixed(2)} vs confirmed ${conf.toFixed(2)}`);
  // the steady window decides the margin (AE 1/2): still ≥ +10 (here ≈ +30)
  assert.ok(c.marginDb >= 10, `margin ${c.marginDb}`);
});

test('HOLD-1 adapter rules: only lower (hold-above-current), not in the fades (hold-not-now), once; the program ends at its ORIGINAL end; STOP during the hold → 0 in 50 ms', async () => {
  const a = await sim({ ...FIR, channels: { 0: { delayMs: 10, gain: 0.05, filters: hp60 } } }, 20);
  const lad = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 3 }), { ladder: lad });   // strict: ramps from −50
  assert.throws(() => pb.holdAt(-40), (e) => e.code === 'hold-not-now', 'inside the fade-in');
  await new Promise((res) => { const t = () => (a.nowFrame() > pb.startFrame + 5 * fs ? res() : setTimeout(t, 2)); t(); });
  const now = a.nowFrame() - pb.startFrame, cur = -35 + 20 * Math.log10(a.outputGainAt(a.nowFrame() + 128));
  assert.throws(() => pb.holdAt(cur + 1), (e) => e.code === 'hold-above-current');
  const hd = pb.holdAt(cur - 2);
  assert.ok(hd.atFrame > pb.startFrame + now);
  assert.throws(() => pb.holdAt(cur - 3), (e) => e.code === 'hold-not-now', 'once');
  const endFrame = pb.startFrame + pb.durationFrames;
  assert.equal(await pb.done, 'ended', 'the scheduled end stays (no early end by the hold itself)');
  assert.equal(a.lastPlayback.stopFrame, null);
  const fadeAt = pb.fadeOutStartFrame;
  assert.ok(Math.abs(20 * Math.log10(a.outputGainAt(fadeAt - 1)) - (cur - 2 + 35)) < 0.01, 'held up to the fade-out');
  assert.ok(a.outputGainAt(fadeAt + Math.round(0.025 * fs)) < a.outputGainAt(fadeAt - 1) * 0.6, 'the original fade-out still runs');
  assert.equal(a.outputGainAt(endFrame), 0);
  // STOP during a hold
  const pb2 = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 3 }), { ladder: lad });
  await new Promise((res) => { const t = () => (a.nowFrame() > pb2.startFrame + 5 * fs ? res() : setTimeout(t, 2)); t(); });
  pb2.holdAt(-48);
  await new Promise((res) => setTimeout(res, 20));
  pb2.stop();
  assert.equal(await pb2.done, 'stopped');
  assert.equal(a.outputGainAt(a.lastPlayback.stopFrame + Math.round(0.05 * fs) + 1), 0);
});

test('HOLD-1: the watchdog expectation and the gate peak limit follow the hold from its audio time (QE 4)', () => {
  const wd = new Watchdog(fs);
  wd.arm(0); wd.expectEnvelope({ mode: 'env', knotsS: [[0, -15], [10, 0], [20, 0]], ambMs: 0, sigMs: 1e-4 });
  const before = wd.expectedAt(5);
  wd.hold(5, -12);
  assert.ok(Math.abs(wd.expectedAt(4) - (-40 - 9)) < 1e-6 && Math.abs(before - (-40 - 7.5)) < 1e-6, 'before the hold: the envelope');
  assert.ok(Math.abs(wd.expectedAt(6) - (-52)) < 1e-6, `after the hold ${wd.expectedAt(6)}`);
  assert.ok(Math.abs(wd.expectedAt(15) - (-52)) < 1e-6, 'held (the later ramp knots are gone)');
  const c = new Watchdog(fs); c.arm(0); c.expect(-40); c.hold(3, -6);
  assert.equal(c.expectedAt(2), -40); assert.equal(c.expectedAt(3), -46);
  assert.throws(() => c.hold(4, 1), /invalid hold/);
  const gate = new GateCore(fs); gate.arm(0); gate.expectPeak(0.1); gate.hold(0.01, -6);
  const out = [new Float32Array(128)];
  gate.process([Float32Array.from({ length: 128 }, () => 0.09)], out, 0.001);
  assert.equal(gate.tripped, false, 'before the hold time: the program limit');
  gate.process([Float32Array.from({ length: 128 }, () => 0.09)], out, 0.02);
  assert.equal(gate.tripped, true, '0.09 > 0.1 × −6 dB after the hold');
  assert.equal(holdFor(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 2 }), 48000, -41).holdDb, -6);
});

test('HOLD-1 WebAudio (static, architect): the adapter uses webaudio-chunk.js; the hold replaces only the envelope stage, or re-schedules the end fade-out on g_i in the same call; src.stop untouched; the gate gets the hold', () => {
  const wa = readFileSync(new URL('../../../src/engine/io/webaudio.js', import.meta.url), 'utf8');
  const h = wa.slice(wa.indexOf('const holdAt = (levelDbfs, { chainDelayS } = {}) => {'), wa.indexOf('let handle = null;', wa.indexOf('const holdAt = (levelDbfs, { chainDelayS } = {}) => {')));
  assert.ok(h.length > 200, 'holdAt found');
  assert.match(h, /applyHold\(\{ e, g \}, program, chunk\.startFrame, t, levelDbfs, \{ fs: FS, fadeOutStartS, end \}\)/);
  assert.match(h, /s\.gate\.port\.postMessage\(holdMessage\(t, holdDb, chainDelayS\)\)/);
  assert.match(wa, /scheduleChunkAutomation\(\{ src, e, g \}, program, t0, FS\)/); assert.match(wa, /createGateNode\(ctx, nOut\)/);
  const ch = readFileSync(new URL('../../../src/engine/io/webaudio-chunk.js', import.meta.url), 'utf8');
  const ap = ch.slice(ch.indexOf('export function applyHold('), ch.indexOf('export function holdMessage('));
  const envPart = ap.slice(ap.indexOf('if (e) {'), ap.indexOf('} else {'));
  assert.doesNotMatch(envPart, /\bg\.gain/, 'with an envelope stage, g_i (the fades) is not touched');
  const gPart = ap.slice(ap.indexOf('} else {'));
  const iCancel = gPart.indexOf('g.gain.cancelScheduledValues(t)'), iFade = gPart.indexOf('g.gain.setValueAtTime(lin, fadeOutStartS)'), iRamp = gPart.indexOf('g.gain.linearRampToValueAtTime(0, end)');
  assert.ok(iCancel >= 0 && iFade > iCancel && iRamp > iFade, 'without one: cancel, then the original fade-out re-scheduled');
  assert.doesNotMatch(ap, /src\.stop/, 'the scheduled src.stop stays');
  assert.match(ap, /holdFor\(program/);
  assert.doesNotMatch(ch, /mediaDevices\.|getUserMedia\(|\.setSinkId\(|new AudioContext\(/, 'offline-safe (QE): only nodes on the given context');
  const gw = readFileSync(new URL('../../../src/engine/io/gate-worklet.js', import.meta.url), 'utf8');
  assert.match(gw, /type === 'hold'\) \{ try \{ this\.core\.hold\(data\.atS, data\.db, data\.expectAtS\)/);
  assert.match(gw, /type === 'probe'\)/);
});

test('HOLD-1: a ladder ≤ −35 under a test policy works with the hold too (no attestation involved)', async () => {
  const a = await sim(FIR, 20, new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20 }) }));
  const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, kind: 'main' }] }).channels });
  assert.ok(r.ok && r.channels[0].early && a.lastPlayback.hold, `${r.code} ${r.message}`);
});

test('HOLD-1: a large hold step (≈ −14 dB, the sim checks lagging at high speed) never false-trips the watchdog — the expectation drops only after D + the 300 ms window', async () => {
  for (const latencyS of [0, 0.25]) {
    const a = createSimAdapter({ room: 'ideal', speed: 200, captureLatencyS: latencyS }); opened.push(a);
    await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
    const r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }] }).channels });
    assert.ok(r.ok, `latency ${latencyS}: ${r.code} ${r.message}`);
  }
  const wd = new Watchdog(fs); wd.arm(0); wd.expect(-40);
  const g = new GateCore(fs); g.arm(0); g.expect(-40); g.hold(1, -14, 2.5);
  assert.equal(g.wd.expectedAt(2), -40, 'still the old expectation while the mic hears the louder past');
  assert.equal(g.wd.expectedAt(2.5), -54);
});

test('webaudio-chunk.js (QE offline check): holdMessage = the gate message the adapter posts; scheduleChunkAutomation / applyHold on recording fakes', async () => {
  const { holdMessage, scheduleChunkAutomation, applyHold } = await import('../../../src/engine/io/webaudio-chunk.js');
  assert.deepEqual(holdMessage(10, -6, 0.6), { type: 'hold', atS: 10, db: -6, expectAtS: 10 + 0.6 + 0.35 });
  const param = () => { const ev = []; return { ev, setValueAtTime: (v, t) => ev.push(['set', v, t]), linearRampToValueAtTime: (v, t) => ev.push(['lin', v, t]),
    exponentialRampToValueAtTime: (v, t) => ev.push(['exp', v, t]), cancelScheduledValues: (t) => ev.push(['cancel', t]), cancelAndHoldAtTime: (t) => ev.push(['cancelHold', t]) }; };
  const mk = () => { const src = { ev: [], start: (t) => src.ev.push(['start', t]), stop: (t) => src.ev.push(['stop', t]) }; return { src, e: { gain: param() }, g: { gain: param() } }; };
  // a constant program (no envelope): the hold acts on g and re-schedules its end fade-out after the cancel
  const p = pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 4 }), n = mk(); n.e = null;
  const r = scheduleChunkAutomation(n, p, 1, fs);
  assert.deepEqual(n.src.ev, [['start', 1], ['stop', r.end + 0.01]]);
  const h = applyHold(n, p, fs, 2, -46, { fs, ...r });
  assert.equal(h.holdDb, -6); assert.equal(h.atFrame, 2 * fs);
  const ev = n.g.gain.ev, iC = ev.findIndex((x) => x[0] === 'cancel' && x[1] === 2);
  assert.ok(iC > 0);
  assert.deepEqual(ev.slice(iC + 1), [['set', Math.pow(10, -6 / 20), 2], ['set', Math.pow(10, -6 / 20), r.fadeOutStartS], ['lin', 0, r.end]], 'the end fade-out is scheduled again');
  assert.deepEqual(n.src.ev, [['start', 1], ['stop', r.end + 0.01]], 'src.stop untouched');
  assert.throws(() => applyHold(n, p, fs, 2, -39, { fs, ...r }), (e) => e.code === 'hold-above-current');
});

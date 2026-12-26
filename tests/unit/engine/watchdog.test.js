// E-14b acoustic watchdog: thresholds (+0.5 dB trips, −1 dB doesn't), quantum-boundary peak, 300 ms window, lost/silent
// mic, latching via the gate, ladder-required, mid-run loudness step in the sim (gate at 0 within 50 ms + 1 quantum).
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { Watchdog, WATCHDOG_PEAK_DBFS, WATCHDOG_RMS_ABS_DBFS, WATCHDOG_EXPECTED_MARGIN_DB, WATCHDOG_LOST_S } from '../../../src/engine/io/watchdog.js';
import { GateCore } from '../../../src/engine/io/gate-core.js';
import { pinkProgram, programFromPlan } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { runLevelLadder, resolveLadderExpectation, isLadderHandle, ladderSummary, _setLadderClock } from '../../../src/engine/ladder.js';
import { withLadder, RAMP_ROOM, quietRoom } from './_ladder.js';
import { ROOMS } from '../../../src/engine/io/sim-room.js';   // E-90: rooms that ramp to the planned −35 (no early stop)
import { validateMeasurement } from '../../../src/contracts/measurement.js';

const fs = 48000, Q = 128, lin = (db) => Math.pow(10, db / 20);
// a quantum of a steady sine-free noise-like signal with RMS r and peak p (only Σx², peak and n matter)
const feed = (wd, rmsDb, seconds, t0, peakDb = rmsDb + 10) => {
  let t = t0, r = null;
  for (let i = 0; i < Math.round(seconds * fs / Q) && !r; i++) { t += Q / fs; r = wd.quantum(Q * lin(rmsDb) ** 2, lin(peakDb), Q, t); }
  return { r, t };
};

test('(a) peak ≥ −6 dBFS trips at +0.5 dB, not at −1 dB; a single sample in the last position of a quantum counts', () => {
  for (const [d, want] of [[0.5, 'mic-peak'], [-1, null]]) {
    const wd = new Watchdog(fs); wd.arm(0);
    assert.equal(feed(wd, -60, 0.1, 0, WATCHDOG_PEAK_DBFS + d).r, want, `peak ${d}`);
  }
  const g = new GateCore(fs); g.arm(0);
  const x = new Float32Array(Q); x[Q - 1] = lin(-6);                   // last sample of the quantum
  let ss = 0, pk = 0; for (const v of x) { ss += v * v; pk = Math.max(pk, Math.abs(v)); }
  g.micQuantum(ss, pk, Q, Q / fs);
  assert.ok(g.takeEvents().some((e) => e.type === 'tripped' && e.reason === 'watchdog:mic-peak'));
});

test('(b) RMS (300 ms) > −25 dBFS absolute: +0.5 dB trips, −1 dB doesn\'t; a 100 ms burst inside the window is averaged', () => {
  for (const [d, want] of [[0.5, 'mic-rms-abs'], [-1, null]]) {
    const wd = new Watchdog(fs); wd.arm(0);
    assert.equal(feed(wd, WATCHDOG_RMS_ABS_DBFS + d, 1, 0, -20).r, want, `rms ${d}`);
  }
  const wd = new Watchdog(fs); wd.arm(0);
  let { t } = feed(wd, -60, 1, 0, -50);
  ({ t } = feed(wd, -22, 0.1, t, -15));                                // 100 ms at −22 among −60 → 300 ms RMS ≈ −26.8
  assert.equal(wd.tripped, null);
  assert.ok(wd.rms300Dbfs() < -25 && wd.rms300Dbfs() > -28, `window ${wd.rms300Dbfs()}`);
});

test('(c) RMS > expected + 10 dB: +0.5 dB trips, −1 dB doesn\'t; expected must be finite', () => {
  for (const [d, want] of [[0.5, 'mic-rms-expected'], [-1, null]]) {
    const wd = new Watchdog(fs); wd.arm(0); wd.expect(-50);
    assert.equal(feed(wd, -50 + WATCHDOG_EXPECTED_MARGIN_DB + d, 1, 0, -30).r, want, `expected ${d}`);
  }
  const wd = new Watchdog(fs); wd.arm(0);
  for (const bad of [NaN, Infinity, 'x']) assert.throws(() => wd.expect(bad));
});

test('(d) mic lost (> 200 ms without quanta) and mic silent (> 200 ms of exact zeros) trip; 150 ms doesn\'t', () => {
  const wd = new Watchdog(fs); wd.arm(0);
  assert.equal(wd.poll(WATCHDOG_LOST_S - 0.05), null);
  assert.equal(wd.poll(WATCHDOG_LOST_S + 0.01), 'mic-lost');
  const z = new Watchdog(fs); z.arm(0);
  let t = 0, r = null;
  for (let i = 0; i < Math.round(0.15 * fs / Q); i++) { t += Q / fs; r = z.quantum(0, 0, Q, t); }
  assert.equal(r, null);
  for (let i = 0; i < Math.round(0.1 * fs / Q) && !r; i++) { t += Q / fs; r = z.quantum(0, 0, Q, t); }
  assert.equal(r, 'mic-silent');
});

test('gate latches a watchdog trip: output fades to 0 and stays muted until re-armed', () => {
  const g = new GateCore(fs); g.arm(0);
  const inp = [new Float32Array(Q).fill(0.1)];
  let t = 0;
  const step = (rmsDb, peakDb = rmsDb + 10) => { t += Q / fs; g.heartbeat(t); g.micQuantum(Q * lin(rmsDb) ** 2, lin(peakDb), Q, t); const o = [new Float32Array(Q)]; g.process(inp, o, t); return o[0][Q - 1]; };
  for (let i = 0; i < 100; i++) step(-60);
  assert.ok(step(-60) > 0.099);
  step(-20, -3);                                                        // peak −3 dBFS → trip (a)
  let last; for (let i = 0; i < Math.ceil(0.05 * fs / Q) + 1; i++) last = step(-60);
  assert.equal(last, 0, 'muted within 50 ms + 1 quantum');
  for (let i = 0; i < 50; i++) last = step(-60);
  assert.equal(last, 0, 'latched');
});

test('WD-1: no free numbers — multinoise without a handle, a number, null, a JSON/structured copy, a forged object or a Proxy → refused', async () => {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const prog = programFromPlan(buildPlan({ channels: [{ out: 0 }] }));
  for (const bad of [undefined, null]) assert.throws(() => a.play(prog, { ladder: bad }), (e) => e.code === 'ladder-required');
  for (const bad of [0, 100, -30, 'x', {}, { kind: 'einmessen-ladder-run' }]) assert.throws(() => a.play(prog, { ladder: bad }), (e) => e.code === 'ladder-untrusted', String(bad));
  const h = await withLadder(a, [{ out: 0 }]);
  assert.ok(isLadderHandle(h) && Object.isFrozen(h));
  for (const fake of [JSON.parse(JSON.stringify(h)), structuredClone(h), Object.assign(Object.create(Object.getPrototypeOf(h)), h), new Proxy(h, {})])
    assert.throws(() => a.play(prog, { ladder: fake }), (e) => e.code === 'ladder-untrusted');
  await assert.rejects(runMeasurement({ adapter: a, client: createEngineClient({ mode: 'inline' }), plan: buildPlan({ channels: [{ out: 0 }] }), ladder: 42 }), (e) => e.code === 'ladder-untrusted');
  assert.equal(ladderSummary(h).channels[0].refLevelDbfs, -35);
  await a.close();
});

test('WD-1: stale handles — another adapter, reopen, after a trip, HP/kind changed (no age limit), outputs not covered; a quieter trim keeps it (AE v1.56), a louder level is refused', async () => {
  const mk = async () => { const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() }); return a; };
  const a = await mk(), b = await mk();
  const h = await withLadder(a, [{ out: 0 }, { out: 1 }]);
  const plan = (chs) => programFromPlan(buildPlan({ channels: chs }));
  assert.ok(a.play(plan([{ out: 0 }, { out: 1 }]), { ladder: h }));             // valid
  a.stopAll(); await new Promise((r) => setTimeout(r, 5));
  assert.throws(() => b.play(plan([{ out: 0 }, { out: 1 }]), { ladder: h }), (e) => e.code === 'ladder-stale');
  assert.throws(() => a.play(plan([{ out: 0 }, { out: 1 }, { out: 2 }]), { ladder: h }), (e) => e.code === 'ladder-stale');   // QE (a)
  // AE (E-90 v1.56): a quieter trim keeps the handle valid; louder than confirmed → 'level-above-confirmed' (never 'ladder-stale')
  const quieter = a.play(plan([{ out: 0, trimDb: -6 }, { out: 1 }]), { ladder: h }); a.stopAll(); await quieter.done;
  assert.throws(() => a.play(plan([{ out: 0, stimulusHpHz: 500 }, { out: 1 }]), { ladder: h }), (e) => e.code === 'ladder-stale');
  assert.throws(() => a.play(plan([{ out: 0, kind: 'sub', role: 'Sub' }, { out: 1 }]), { ladder: h }), (e) => e.code === 'ladder-stale');
  const t = performance.now(); _setLadderClock(() => t + 31 * 60 * 1000);
  try { const p = a.play(plan([{ out: 0 }, { out: 1 }]), { ladder: h }); assert.ok(p, 'no age limit (owner 2026-12-25)'); a.stopAll(); await p.done; } finally { _setLadderClock(null); }
  const { ladderCheck } = await import('../../../src/engine/ladder.js');
  assert.deepEqual(ladderCheck(h, buildPlan({ channels: [{ out: 0 }, { out: 1 }] }), a), { ok: true });
  assert.deepEqual(ladderCheck(h, buildPlan({ channels: [{ out: 0, trimDb: -6 }, { out: 1 }] }), a), { ok: true });
  assert.equal(ladderCheck(null, buildPlan({ channels: [{ out: 0 }] }), a).code, 'ladder-required');
  assert.equal(ladderCheck({}, buildPlan({ channels: [{ out: 0 }] }), a).code, 'ladder-untrusted');
  const h40 = await withLadder(a, [{ out: 0 }, { out: 1 }], { levelDbfsRms: -40 });   // confirmed −40: louder (−39.9) → refused
  assert.throws(() => a.play(programFromPlan(buildPlan({ channels: [{ out: 0 }, { out: 1 }], levelDbfsRms: -39.9 })), { ladder: h40 }), (e) => e.code === 'level-above-confirmed');
  await a.close(); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  assert.throws(() => a.play(plan([{ out: 0 }, { out: 1 }]), { ladder: h }), (e) => e.code === 'ladder-stale', 'reopen');
  assert.equal(ladderCheck(h, buildPlan({ channels: [{ out: 0 }, { out: 1 }] }), a).code, 'ladder-stale');
  await a.close(); await b.close();
});

test('WD-1: before the ladder pink ≤ −50 dBFS and ≤ 2 s only (AE v1.18); the level check needs a handle; step handles are single-use and exact', async () => {
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 400 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  assert.ok(a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1 }))); a.stopAll(); await new Promise((r) => setTimeout(r, 5));
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -45, durationS: 1 })), (e) => e.code === 'ladder-required');
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 10 })), (e) => e.code === 'ladder-required');
  const h = await withLadder(a, [{ out: 0 }]);
  const lc = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 10 }), { ladder: h });   // level check after the ladder
  assert.ok(lc); a.stopAll(); await lc.done;
  // step handles: issued only inside runLevelLadder; after the ladder they are dead (QE b/d)
  let step = null;
  const orig = a.play;
  a.play = (p, o) => { step ??= o.ladder; return orig(p, o); };
  a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  await withLadder(a, [{ out: 0 }]);
  a.play = orig;
  assert.throws(() => a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 2 }), { ladder: step }), (e) => e.code === 'ladder-stale');
  await a.close();
});

test('sim: +20 dB mid-run (at 40 s, after every ladder program; no measurement preamble since the owner\'s 2026-12-25 change) → watchdog trips during playback, gate at 0 within 50 ms + 1 quantum, run aborted with the reason, latched', async () => {
  const room = { noise: { rmsDbfs: -80, color: 'pink', seed: 2 }, channels: { 0: { delayMs: 10, gain: 0.05 }, 1: { delayMs: 11, gain: 0.05 } }, loudStep: { atS: 40, db: 20 } };   // after every ladder program (joint step 34.1 s)
  const adapter = createSimAdapter({ room, speed: 50 }); await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const client = createEngineClient({ mode: 'inline' }), plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }], blocks: 5 });   // long enough to contain 40 s without a preamble
  const ladder = await withLadder(adapter, plan.channels);
  // AD WD-FL-1: the step lands INSIDE the program (relative to its actual start, from the 'playing' event), and the sim
  // watchdog judges every quantum before the program may end (deterministic under any load)
  let prog = null; const off = adapter.on('playing', (e) => { if (e.playing && e.kind === 'plan') prog = e; });
  const m = await runMeasurement({ adapter, client, plan, ladder, interim: false });
  off();
  assert.ok(prog && (prog.endFrame - prog.startFrame) / fs > 40 + 1, `the +20 dB step at 40 s lies inside the ${((prog?.endFrame - prog?.startFrame) / fs).toFixed(1)} s program`);
  assert.equal(m.status, 'aborted'); assert.deepEqual(m.analysis.errors, ['watchdog-tripped']);
  assert.match(m.analysis.errorMessages[0], /mic-(peak|rms-abs|rms-expected)/);
  assert.ok(validateMeasurement(m).ok);
  const tap = adapter.lastPlayback, rel = (tap.tripFrame - tap.startFrame) / fs;
  assert.ok(rel > 40 && rel < 40.4, `tripped ${rel.toFixed(3)} s after the start (step at 40 s)`);
  assert.equal(adapter.outputGainAt(tap.tripFrame + Math.round(0.05 * fs) + 128), 0, 'gate at 0 within 50 ms + 1 quantum');
  assert.equal(adapter.governor.armed, false, 'disarmed: the checklist must be completed again');
  assert.throws(() => adapter.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1 })), (e) => e.code === 'not-armed');
  adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });                            // operator re-arms: the old ladder is stale after the trip
  assert.throws(() => adapter.play(programFromPlan(plan), { ladder }), (e) => e.code === 'ladder-stale');
  await adapter.close();
});

test('ladder on the sim: A0 steps per channel; a run with its handle passes; an aborted ladder yields no handle', async () => {
  const adapter = createSimAdapter({ room: quietRoom(ROOMS.default), speed: 400 }); await adapter.open(); adapter.governor.arm(adapter.deviceKey(), { topology: simpleTopology() });
  const client = createEngineClient({ mode: 'inline' });
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }] });
  const lad = await runLevelLadder({ adapter, client, channels: plan.channels });
  assert.ok(lad.ok, JSON.stringify(lad.code ? { code: lad.code, message: lad.message } : {}));
  for (const out of [0, 1, 2]) {
    const r = lad.summary.channels[out];
    assert.deepEqual(r.steps.map((s) => s.levelDbfs), [-50, -35]);    // E-70: the two holds of the ramp program
    const d = r.steps[1].rmsDbfs - r.steps[0].rmsDbfs;
    assert.ok(d > 13 && d < 16, `broadband rise over the ramp ${d}`);
    assert.equal(r.confirmedDbfs, -35);
  }
  assert.deepEqual(lad.summary.sets, [{ outs: [0, 1, 2], levels: { 0: -35, 1: -35, 2: -35 } }], 'the joint step confirms the set (E-70a)');
  const m = await runMeasurement({ adapter, client, plan, ladder: lad.handle, interim: false });
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis.errors));
  const ac = new AbortController(); setTimeout(() => ac.abort(), 1);
  const ab = await runLevelLadder({ adapter, client, channels: plan.channels, signal: ac.signal });
  assert.equal(ab.ok, false); assert.equal(ab.handle, undefined);
  await adapter.close();
});

test('WD-2: digital-zero / dead ambient → ladder-no-acoustic-input; the output device as mic → input-not-allowed (D-068: no device-name rule)', async () => {
  const dead = createSimAdapter({ room: { channels: { 0: { delayMs: 10 } } }, speed: 400 }); await dead.open(); dead.governor.arm(dead.deviceKey(), { topology: simpleTopology() });
  const r = await runLevelLadder({ adapter: dead, client: createEngineClient({ mode: 'inline' }), channels: buildPlan({ channels: [{ out: 0 }] }).channels });
  assert.equal(r.code, 'ladder-no-acoustic-input');
  await dead.close();
  {
    const a = createSimAdapter({ room: 'ideal', inputLabel: 'Sim output' });   // the mic named like the output device
    await assert.rejects(a.open(), (e) => e.code === 'input-not-allowed', 'same label as the output');
  }
  const { micInputAllowed, STRICT_POLICY } = await import('../../../src/engine/io/safety-policy.js');
  assert.match(micInputAllowed(STRICT_POLICY, { id: 'x', label: 'USB Audio' }, { id: 'x', label: 'Other' }), /output device/);
  assert.match(micInputAllowed(STRICT_POLICY, { id: 'm', label: 'Same' }, { id: 'o', label: 'Same' }), /output device/);
  assert.equal(micInputAllowed(STRICT_POLICY, { id: 'm', label: 'Umik-1  Gain: 18dB' }, { id: 'o', label: 'Any Interface' }), null);
  assert.equal(micInputAllowed(STRICT_POLICY, { id: 'v', label: 'Virtual Loopback 2ch' }, { id: 'o', label: 'Any Interface' }), null, 'D-068: a name never refuses; a digital loopback is caught by the ambient floor (above)');
  assert.equal(STRICT_POLICY.programmeInputRule.forbidOutputDevice, false, 'programme inputs keep their own (open) rule');
});

test('mic-silent: RMS < −120 dBFS over 200 ms trips (dead 24-bit input ≈ −130); −100 dBFS does not', () => {
  for (const [db, want] of [[-130, 'mic-silent'], [-100, null]]) {
    const wd = new Watchdog(fs); wd.arm(0);
    assert.equal(feed(wd, db, 0.5, 0, db + 10).r, want, `${db} dBFS`);
  }
});

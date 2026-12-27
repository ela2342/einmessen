// QE D-050 (owner, 2026-12-23): every level increase einmessen plays rises gradually, at most 6 dB per 10 s (0.6 dB/s),
// preferably as a smooth ramp; the governor enforces the rate, not just the UI.
// Written before the implementation; E-70/E-70a/E-70b landed 2026-12-23 (worker-engine) and the product tests are real now.
// Independent of the engine: the level trace is rebuilt from the sim's own output hook (outputSample = program × fades ×
// stop ramp), per output channel, on absolute frames. Pure Node, sim adapter only, no device, nothing under local/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { buildPlan, pinkProgram, programFromPlan } from '../../src/engine/index.js';
import { ladderSummary } from '../../src/engine/ladder.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from '../lib/attest.js';
import { RAMP_ROOM, quietRoom } from '../unit/engine/_ladder.js';
import { ROOMS } from '../../src/engine/io/sim-room.js';

const TODO = false;   // E-70 landed 2026-12-23
// FIXED 2026-12-24 (worker-engine, AD §53 PR-1…PR-3): the preamble limit is derived from the policy, maxPreambleS(strict) =
// (cap + 50 + 10·log10 n_channels) / 0.6 + 5.05 = 63.0 s, so the 3-output joint ramp to −20 fits; the 5 RAMP20 tests are real again.
const TODO_JOINT60 = false;
const FS = 48000;
// ---- constants per engine-spec E-70 / E-70a / E-70b (v1.38, AE answers 2026-12-23) --------------------------------------
const RATE_DB = 6, RATE_WINDOW_S = 10;          // D-050: ≤ 6 dB in any 10 s
const SMOOTH_DB = 0.6, SMOOTH_WINDOW_S = 1;     // E-70: continuous exponential ramp, ≤ 0.6 dB in any 1 s
const ENV_TOL_DB = 0.05;                        // tolerance on the applied gain envelope (AE: measure on the envelope)
const TOL_DB = 0.5;                             // tolerance on the pink short-term RMS (fluctuates ±0.5 dB): cross-check only
const ENV_HOP = 480;                            // 10 ms envelope sampling (as the governor's automation check)
const NO_SIGNAL_ABORT_DBFS = -35;               // E-70e (2) (v1.74, D-060): deaf room → 'ladder-no-signal' at −35 (was −40 under E-70b)
const WIN_S = 0.5;                              // short-term RMS window of the level trace
const SILENT_DBFS = -100;                       // windows below this count as silence
const FLOOR_DBFS = -50;                         // E-70: a start from silence up to −50 dBFS is instant (50 ms fade); above it ramps
const TOP_DBFS = -20;                           // step (c): the strict cap; the ramp properties are exercised all the way up to it

// ============================================================================================ the rate oracle (pure)
/**
 * trace: [{ tS, db }] at a fixed hop (db = -Infinity for silence). Silence carries the last sounding level (a gap is not
 * a "fresh start"); before the first sound the reference is FLOOR_DBFS. Returns the worst rise
 * max over t of ( L(t) − min L over [t − windowS, t] ), with the time it happens.
 */
export function worstRise(trace, { windowS = RATE_WINDOW_S, floorDb = FLOOR_DBFS } = {}) {
  let last = floorDb;
  // levels at or below the floor are free (a start from silence up to the floor is instant, E-70): clamp them to the floor
  const eff = trace.map((p) => { if (p.db > SILENT_DBFS) last = Math.max(p.db, floorDb); return { tS: p.tS, db: last }; });
  let worst = { riseDb: -Infinity, atS: null, fromDb: null, toDb: null };
  for (let i = 0; i < eff.length; i++) {
    let lo = eff[i].db;
    // before the first sample the reference is the floor (the first sounding window is a rise from the floor)
    if (eff[i].tS - eff[0].tS < windowS) lo = Math.min(lo, floorDb);
    for (let j = i; j >= 0 && eff[i].tS - eff[j].tS <= windowS + 1e-9; j--) lo = Math.min(lo, eff[j].db);
    const r = eff[i].db - lo;
    if (r > worst.riseDb) worst = { riseDb: r, atS: eff[i].tS, fromDb: lo, toDb: eff[i].db };
  }
  return worst;
}

const synth = (fn, durS, hopS = WIN_S) => Array.from({ length: Math.round(durS / hopS) + 1 }, (_, k) => ({ tS: k * hopS, db: fn(k * hopS) }));

test('oracle: a 0.6 dB/s ramp −50 → −35 passes (rise in 10 s = 6 dB)', () => {
  const w = worstRise(synth((t) => Math.min(-50 + 0.6 * t, -35), 40));
  assert.ok(w.riseDb <= RATE_DB + 1e-9, `rise ${w.riseDb}`);
  assert.ok(w.riseDb >= RATE_DB - 0.01, 'the oracle sees the full 6 dB');
});
test('oracle: the pre-D-050 ladder shape (5 dB per 2.5 s) fails', () => {
  const lad = (t) => (t < 2 ? -50 : t < 2.5 ? -Infinity : t < 4.5 ? -45 : t < 5 ? -Infinity : t < 7 ? -40 : t < 7.5 ? -Infinity : t < 9.5 ? -35 : -Infinity);
  const w = worstRise(synth(lad, 10));
  assert.ok(w.riseDb >= 15 - 1e-9, `rise ${w.riseDb} (expected 15 dB within 10 s)`);
});
test('oracle: a 6.5 dB step held 10 s fails; a 6 dB step every 10 s passes', () => {
  assert.ok(worstRise(synth((t) => (t < 5 ? -50 : -43.5), 20)).riseDb > RATE_DB);
  assert.ok(worstRise(synth((t) => -50 + 6 * Math.min(2, Math.floor(t / 10.5)), 30)).riseDb <= RATE_DB + 1e-9);
});
test('oracle: gaps do not reset the reference; an onset from silence counts from the floor', () => {
  // −50 for 3 s, 0.5 s silence, back at −44: 6 dB in 3.5 s → at the limit, passes; −43 fails
  assert.ok(worstRise(synth((t) => (t < 3 ? -50 : t < 3.5 ? -Infinity : -44), 8)).riseDb <= RATE_DB + 1e-9);
  assert.ok(worstRise(synth((t) => (t < 3 ? -50 : t < 3.5 ? -Infinity : -43), 8)).riseDb > RATE_DB);
  // starting directly at −35 from silence = 15 dB above the floor → fails (the strict reading, see the AE question)
  assert.ok(worstRise(synth((t) => (t < 1 ? -Infinity : -35), 5)).riseDb >= 15 - 1e-9);
});
test('oracle: a 50 ms fade-in from silence to the floor is free; a fade-in to −45 is a 5 dB rise', () => {
  const fade = (to) => (t) => (t < 0.05 ? -100 + (to + 100) * t / 0.05 : to);
  assert.ok(worstRise(synth(fade(-50), 2, 0.01)).riseDb <= 1e-9);
  assert.ok(Math.abs(worstRise(synth(fade(-45), 2, 0.01)).riseDb - 5) < 1e-9);
  assert.ok(worstRise(synth(fade(-45), 2, 0.01), { windowS: SMOOTH_WINDOW_S }).riseDb > SMOOTH_DB + ENV_TOL_DB, 'and fails the smoothness rule');
});
test('oracle: a level that only falls never fails', () => {
  assert.ok(worstRise(synth((t) => -50 - t, 20)).riseDb <= 1e-9);
});

// ============================================================================================ the sim level recorder
/**
 * Wraps adapter.play so every scheduled chain is rendered (via the sim's outputSample hook) before the next play replaces
 * it as "last". trace(out) → [{ tS, db }] on absolute frames (WIN_S windows; partial windows at sound edges dropped);
 * sounding(out) → the same with all silence removed and re-timed back to back (the "compressed" trace).
 * Why compressed: the sim's virtual clock keeps running while the inline analysis computes, so the gaps between ladder
 * steps in the sim are load-dependent and much longer than on hardware (0.5 s). Removing silence can only make a schedule
 * look LESS safe, so the compressed trace is the strict, load-independent oracle; a continuous ramp passes it unchanged.
 * opts.stopAt = { play: n, afterS }: STOP (stopAll + abort) afterS seconds into the n-th play (1-based).
 */
function recordLevels(a, outs, { stopAt = null, onStop = () => {} } = {}) {
  const n = WIN_S * FS;
  const ms = new Map(outs.map((o) => [o, new Map()]));   // out → window index → { s: Σ x², nz: non-zero samples }
  const env = new Map(outs.map((o) => [o, []]));        // out → [{ f, db }] applied level = target + gain envelope (10 ms)
  let pending = null, plays = 0, stopFrame = null;
  const playLog = [];
  const targetOf = (prog, o) => { const L = prog.levelDbfsRms ?? prog.meta?.levelDbfsRms; return typeof L === 'number' ? L : L?.[o] ?? L?.[String(o)]; };
  const render = () => {
    if (!pending) return;
    const { start } = pending, end = start + 600 * FS;
    for (const o of outs) {
      const acc = ms.get(o);
      let zeros = 0;
      for (let f = start; f < end; f++) {
        const v = a.outputSample(o, f);
        if (v === 0) { if (++zeros > 2 * FS && f > start + 2 * FS) break; continue; }
        zeros = 0;
        const k = Math.floor(f / n), w = acc.get(k) ?? { s: 0, nz: 0 };
        w.s += v * v; w.nz++; acc.set(k, w);
      }
    }
    // the applied gain envelope of this chain (outputGainAt = program fades/ramp × the stop ramp), on the outputs it feeds
    const fed = outs.filter((o) => pending.program.buffers?.has?.(o));
    let zeros = 0;
    for (let f = start; f < end; f += ENV_HOP) {
      const g = a.outputGainAt(f);
      if (!(g > 0)) { if (++zeros > 200 && f > start + 2 * FS) break; continue; }
      zeros = 0;
      for (const o of fed) { const L = targetOf(pending.program, o); if (typeof L === 'number') env.get(o).push({ f, db: L + 20 * Math.log10(g) }); }
    }
    pending = null;
  };
  const orig = a.play.bind(a);
  a.play = (program, opts = {}) => {
    render();
    const pb = orig(program, opts);
    pending = { start: a.lastPlayback.startFrame, program };
    playLog.push({ start: a.lastPlayback.startFrame, outs: [...(program.buffers?.keys?.() ?? [])], kind: program.kind ?? program.provenance?.kind });
    plays++;
    if (stopAt && plays === stopAt.play) {
      const at = a.lastPlayback.startFrame + Math.round(stopAt.afterS * FS);
      const iv = setInterval(() => { if (a.nowFrame() >= at) { clearInterval(iv); const before = a.nowFrame(); a.stopAll(); stopFrame = a.lastPlayback.stopFrame ?? before; onStop(); } }, 1);
      // stopFrame: the sim's own STOP frame (the gate ramp starts there); reading nowFrame() ourselves is load-dependent
    }
    return pb;
  };
  const full = (o) => [...ms.get(o)].filter(([, w]) => w.nz >= 0.9 * n).sort((x, y) => x[0] - y[0]);
  return {
    flush: render,
    get stopFrame() { return stopFrame; },
    plays: playLog,
    trace: (o) => full(o).map(([k, w]) => ({ tS: k * WIN_S, db: 10 * Math.log10(w.s / n) })),
    sounding: (o) => full(o).map(([, w], i) => ({ tS: i * WIN_S, db: 10 * Math.log10(w.s / n) })),
    /** the applied level envelope, compressed (silence removed, 10 ms hop) — the primary D-050 oracle (AE) */
    envelope: (o) => env.get(o).map((p, i) => ({ tS: i * ENV_HOP / FS, db: p.db })),
    envelopeAbs: (o) => env.get(o),
  };
}

// step (c) rooms. RAMP20: the default room at −34 dB path gain — margin ≈ +21 dB at −20, so the ladder RAMPS all the way to the
// planned −20 (no early stop at +30, no chain-too-quiet below +10). EARLY: −20 dB path gain — the +30 dB margin is reached
// mid-ramp at ≈ −35, so the ladder stops "as soon as needed" below the planned −20.
// RAMP20 = the default room at −40 dB path gain (worker-engine 2026-12-24: at −34 dB out 1 was borderline, +30.5 dB margin at
// −20.5 → it early-stopped there and the result depended on check timing under load). The sub path is 2× the mains in the
// default room, i.e. −34 dB here (its earlier value). Every output now ramps to −20 with ≈ +24 dB (no early stop, no
// chain-too-quiet); the test asserts early === false first.
const RAMP20 = quietRoom(ROOMS.default, 0.01);
const EARLY = quietRoom(ROOMS.default, 0.1);
async function simLadder({ room = RAMP20, outs = [0, 1, 2], stopAt = null, speed = 20, level = TOP_DBFS } = {}) {
  // above −35 every ladder program needs a chain attestation: attestedGovernor() answers each pull like the live harness
  const a = createSimAdapter({ room, speed, governor: attestedGovernor() });
  await a.open(); armQe(a.governor, a.deviceKey());
  const ac = new AbortController();
  const rec = recordLevels(a, outs, { stopAt, onStop: () => ac.abort() });
  const kinds = { 0: 'main', 1: 'main', 2: 'sub' };
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] })) });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, signal: ac.signal, levelDbfsRms: level });
  rec.flush();
  return { a, r, rec };
}
// a room where nothing reaches the mic, but with room noise (so the ambient check passes and the ladder starts)
const DEAF = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {} };

const maxDb = (tr) => Math.max(...tr.map((p) => p.db));
const risingS = (tr) => { const i = tr.findIndex((p) => p.db >= TOP_DBFS - TOL_DB); return i < 0 ? 0 : tr[i].tS - tr[0].tS; };   // first sound → top

// ============================================================================================ product tests (todo until D-050)
test('oracle cross-check: the envelope hook matches the rendered output (0.5 s RMS within ±1 dB), every output', { todo: TODO_JOINT60 }, async () => {
  // independence: the envelope comes from outputGainAt, the RMS from outputSample (program buffer × gains); they must agree
  const { rec } = await simLadder();
  for (const o of [0, 1, 2]) {
    const ea = rec.envelopeAbs(o), byWin = new Map();
    for (const p of ea) { const k = Math.floor(p.f / (WIN_S * FS)); const w = byWin.get(k) ?? []; w.push(Math.pow(10, p.db / 10)); byWin.set(k, w); }
    const tr = rec.trace(o);
    assert.ok(tr.length >= 6, `out ${o + 1}: ${tr.length} full windows`);
    for (const p of tr) {
      const w = byWin.get(Math.round(p.tS / WIN_S));
      if (!w || w.length < 45) continue;                              // edge window
      const envDb = 10 * Math.log10(w.reduce((x, y) => x + y, 0) / w.length);
      assert.ok(Math.abs(p.db - envDb) <= 1, `out ${o + 1} @ ${p.tS} s: RMS ${p.db.toFixed(2)} vs envelope ${envDb.toFixed(2)} dBFS`);
    }
  }
});

test('D-050: the level ladder rises ≤ 6 dB in any 10 s, on every output (envelope; RMS cross-check)', { todo: TODO_JOINT60 }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) {
    const w = worstRise(rec.envelope(o));
    assert.ok(w.riseDb <= RATE_DB + ENV_TOL_DB, `out ${o + 1}: envelope +${w.riseDb.toFixed(2)} dB within ${RATE_WINDOW_S} s (${w.fromDb.toFixed(1)} → ${w.toDb.toFixed(1)})`);
    const x = worstRise(rec.sounding(o));
    assert.ok(x.riseDb <= RATE_DB + 2 * TOL_DB, `out ${o + 1}: RMS +${x.riseDb.toFixed(1)} dB within ${RATE_WINDOW_S} s`);
  }
});

test('D-050 / E-70: the ramp is continuous — ≤ 0.6 dB in any 1 s of the applied envelope, every output', { todo: TODO_JOINT60 }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) {
    const w = worstRise(rec.envelope(o), { windowS: SMOOTH_WINDOW_S });
    assert.ok(w.riseDb <= SMOOTH_DB + ENV_TOL_DB, `out ${o + 1}: +${w.riseDb.toFixed(2)} dB within ${SMOOTH_WINDOW_S} s (${w.fromDb.toFixed(1)} → ${w.toDb.toFixed(1)})`);
  }
});

test('D-050 (step c): the ladder reaches the planned −20, and rising −50 → −20 takes ≥ 50 s per output', { todo: TODO_JOINT60 }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) assert.equal(r.channels?.[o]?.early, false, `precondition: out ${o + 1} ramps all the way (no early stop) in RAMP20`);
  for (const o of [0, 1, 2]) {
    const ev = rec.envelope(o);
    assert.ok(Math.abs(maxDb(ev) - TOP_DBFS) <= ENV_TOL_DB, `out ${o + 1} max ${maxDb(ev).toFixed(2)} dBFS (expected ${TOP_DBFS})`);
    assert.ok(Math.min(...ev.map((p) => p.db)) <= FLOOR_DBFS + ENV_TOL_DB, `out ${o + 1} starts at the floor`);
    const rs = (() => { const i = ev.findIndex((p) => p.db >= TOP_DBFS - ENV_TOL_DB); const j = ev.findIndex((p) => p.db > FLOOR_DBFS + ENV_TOL_DB); return i < 0 || j < 0 ? 0 : ev[i].tS - ev[j].tS; })();
    const need = (TOP_DBFS - FLOOR_DBFS - 2 * ENV_TOL_DB) / (RATE_DB / RATE_WINDOW_S) - 0.02;   // the ±0.05 dB end tolerances
    assert.ok(rs >= need, `out ${o + 1}: ${rs.toFixed(2)} s from leaving the floor to the top (≥ ${need.toFixed(2)} s = 50 s minus the tolerances)`);
  }
});

test('D-050 / E-70a: one output at a time while laddering each channel; then ONE joint ramp of all planned outputs, which also obeys the rate', { todo: TODO_JOINT60 }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  const singles = rec.plays.filter((p) => p.outs.length === 1), joint = rec.plays.filter((p) => p.outs.length > 1);
  assert.deepEqual(singles.map((p) => p.outs[0]), [0, 1, 2], 'one single-output program per channel, in order');
  assert.equal(joint.length, 1, 'exactly one joint (pink-set) program');
  assert.deepEqual([...joint[0].outs].sort(), [0, 1, 2], 'the joint ramp covers all planned outputs');
  assert.ok(joint[0].start > Math.max(...singles.map((p) => p.start)), 'the joint ramp comes last');
  // no two single-channel programs sound at the same time (from the envelope samples on absolute frames)
  const by = new Map();
  for (const o of [0, 1, 2]) for (const p of rec.envelopeAbs(o)) if (p.f < joint[0].start) { const k = Math.floor(p.f / FS * 10); by.set(k, new Set([...(by.get(k) ?? []), o])); }
  const both = [...by].filter(([, os]) => os.size > 1);
  assert.ok(both.length <= 1, `outputs overlapping before the joint ramp at ${both.slice(0, 3).map(([k, os]) => `${k / 10}s:${[...os]}`).join(', ')}`);
  // the joint ramp: every output starts at the floor (strict) and the summed power rises ≤ 0.6 dB/s as well
  const sum = new Map();
  for (const o of [0, 1, 2]) for (const p of rec.envelopeAbs(o)) if (p.f >= joint[0].start) sum.set(p.f, (sum.get(p.f) ?? 0) + Math.pow(10, p.db / 10));
  const tr = [...sum].sort((x, y) => x[0] - y[0]).map(([f, w], i) => ({ tS: i * ENV_HOP / FS, db: 10 * Math.log10(w) }));
  assert.ok(tr.length > 100, 'joint ramp recorded');
  // AD RA-7 / E-70a v1.40: the instant-start floor applies to the digital POWER SUM of the outputs starting together:
  // Σ ≤ −50 dBFS in the first 60 ms. (Step c: the joint step goes to each channel's OWN confirmed level, so with unequal
  // levels the channels start unequally under one envelope; "each ≤ −50 − 10·log10 n" only holds for equal levels and is
  // asserted only then. Reformulated 2026-12-24 for the AD's step (c) review — the binding rule, the sum, is unchanged.)
  const n = joint[0].outs.length, perCh = FLOOR_DBFS - 10 * Math.log10(n);
  const firstMax = {};
  for (const o of joint[0].outs) {
    const first = rec.envelopeAbs(o).filter((p) => p.f >= joint[0].start && p.f < joint[0].start + Math.round(0.06 * FS));
    assert.ok(first.length, `out ${o + 1}: joint start recorded`);
    firstMax[o] = Math.max(...first.map((p) => p.db));
  }
  const startSum = 10 * Math.log10(Object.values(firstMax).reduce((x, v) => x + Math.pow(10, v / 10), 0));
  assert.ok(startSum <= FLOOR_DBFS + ENV_TOL_DB, `power sum at the joint start ${startSum.toFixed(2)} dBFS (RA-7: ≤ −50)`);
  const vals = Object.values(firstMax);
  if (Math.max(...vals) - Math.min(...vals) < 0.1) for (const [o, v] of Object.entries(firstMax)) assert.ok(v <= perCh + ENV_TOL_DB, `equal levels: out ${+o + 1} ≤ ${perCh.toFixed(2)} (${v.toFixed(2)})`);
  const w = worstRise(tr, { windowS: SMOOTH_WINDOW_S, floorDb: FLOOR_DBFS });
  assert.ok(w.riseDb <= SMOOTH_DB + ENV_TOL_DB, `summed power +${w.riseDb.toFixed(2)} dB in 1 s`);
});

test('D-050: STOP mid-ramp → silence within 50 ms, nothing plays afterwards, the ladder yields no handle', async () => {
  // E-70: one ramp program per channel (−50 fade, 2 s hold, ramp): 8 s in = 6 s into the ramp (≈ −46.4 dBFS)
  const { a, r, rec } = await simLadder({ outs: [0], stopAt: { play: 1, afterS: 8 } });
  const stopFrame = rec.stopFrame;
  assert.ok(stopFrame !== null, 'STOP happened');
  assert.notEqual(r.ok, true, 'a stopped ladder is not ok');
  assert.ok(!r.handle, 'no handle from a stopped ladder');
  for (let f = stopFrame + Math.round(0.05 * FS); f < stopFrame + 3 * FS; f += 97) assert.equal(a.outputSample(0, f), 0, `out 1 silent at +${((f - stopFrame) / FS).toFixed(2)} s`);
  const w = worstRise(rec.envelope(0));
  assert.ok(w.riseDb <= RATE_DB + ENV_TOL_DB, `rate held up to STOP: +${w.riseDb.toFixed(2)} dB`);
  const top = maxDb(rec.envelope(0));
  assert.ok(top > FLOOR_DBFS + 1 && top < TOP_DBFS - 5, `STOP hit mid-ramp (max ${top.toFixed(2)} dBFS)`);
  // load-independent (worker-engine 2026-12-23: the setInterval poll overshoots under a busy main thread): the level the
  // envelope oracle recorded at the sim's OWN stop frame must be the maximum played (nothing louder after STOP), and STOP
  // must have landed inside the ramp (after the −50 hold, before −35)
  const env0 = rec.envelopeAbs(0), atStop = env0.filter((p) => p.f <= stopFrame).pop();
  assert.ok(atStop, 'envelope sample at the stop frame');
  assert.ok(Math.abs(top - atStop.db) <= 0.1, `max ${top.toFixed(2)} = level at STOP ${atStop.db.toFixed(2)} (nothing louder afterwards)`);
  assert.ok(atStop.db > FLOOR_DBFS + 0.5, `STOP after the −50 hold (${atStop.db.toFixed(2)})`);
  assert.equal(rec.plays.length, 1, 'no program was started after STOP (one ramp program, nothing else)');
  assert.ok(rec.plays.every((p) => p.start < stopFrame), 'no play() scheduled after the STOP frame');
  assert.equal(a.isPlaying, false, 'the adapter is idle');
});

test('D-050 / E-70e: no acoustic response (deaf room) → \'ladder-no-signal\' at −35 dBFS, nothing louder', { todo: TODO }, async () => {
  // E-70e (2) (v1.74, D-060) supersedes E-70b's −40: still `absent` at −40 → extend the window to 4 s and continue; stop
  // 'ladder-no-signal' if still absent at −35 (window end). Binding overshoot ≤ −35 + 0.7 dB (as E-70b); never earlier.
  const { r, rec } = await simLadder({ room: DEAF, outs: [0], speed: 5 });
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'ladder-no-signal');
  const top = maxDb(rec.envelope(0));
  assert.ok(top <= NO_SIGNAL_ABORT_DBFS + 0.7, `played up to ${top.toFixed(2)} dBFS (E-70e: abort at ${NO_SIGNAL_ABORT_DBFS})`);
  assert.ok(top >= NO_SIGNAL_ABORT_DBFS - 1, `but did reach the check level (${top.toFixed(2)})`);
});

test('D-050 / E-70: before the ladder, a direct play() above −50 is refused (no free start), whatever its envelope', async () => {
  // v1.36: the governor ramps (preamble) instead of refusing 'ramp-too-fast' on a normal path; before any ladder a program
  // above the floor is refused outright (pre-ladder rule: ≤ −50 dBFS, ≤ 2 s).
  const a = createSimAdapter({ room: 'default', speed: 20 });
  await a.open(); armQe(a.governor, a.deviceKey());
  let code = 'ok';
  try { const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 2, sampleRate: FS })); pb.stop?.(); }
  catch (e) { code = e.code ?? e.name; }
  assert.equal(code, 'ladder-required');
  await a.close();
});

async function afterLadder({ strict = true } = {}) {
  // step (c): RAMP_ROOM confirms the planned −35, so the −35 level check below is at (not above) the confirmed level
  const a = createSimAdapter({ room: RAMP_ROOM, speed: 20 });
  await a.open();
  if (strict) armQe(a.governor, a.deviceKey());
  else { const { qeTopology } = await import('../lib/topology.js'); a.governor.arm(a.deviceKey(), { topology: qeTopology(), strictRamp: false }); }   // qe-allow-atrig: sim-only E-70a case (AE answer 2), never in e2e/live
  const plan = buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }] });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  return { a, handle: r.handle };
}
function envOfLast(a, target) {    // applied level of the last playback, 10 ms, from outputGainAt (independent of envelope fields)
  const pb = a.lastPlayback, out = [];
  let zeros = 0;
  for (let f = pb.startFrame; f < pb.startFrame + 120 * FS; f += ENV_HOP) { const g = a.outputGainAt(f); if (!(g > 0)) { if (++zeros > 200 && out.length) break; continue; } zeros = 0; out.push({ tS: out.length * ENV_HOP / FS, db: target + 20 * Math.log10(g) }); }
  return out;
}

test('D-050 strictRamp (default): after the ladder, a level-check program at −35 starts at −50 and ramps at ≤ 0.6 dB/s; governor.rampMode strict', async () => {
  const { a, handle } = await afterLadder();
  try {
    assert.equal(a.governor.strictRamp, true); assert.equal(a.governor.rampMode, 'strict');
    let seen = null; const off = a.on('playing', (e) => { seen = e; });
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 4, sampleRate: FS }), { ladder: handle });
    off?.();
    const ev = envOfLast(a, -35);
    assert.ok(ev.length > 100, 'envelope recorded');
    assert.ok(ev[0].db <= FLOOR_DBFS + ENV_TOL_DB, `starts at ${ev[0].db.toFixed(2)} dBFS (floor −50)`);
    assert.ok(worstRise(ev, { windowS: SMOOTH_WINDOW_S }).riseDb <= SMOOTH_DB + ENV_TOL_DB, 'smooth');
    assert.ok(worstRise(ev).riseDb <= RATE_DB + ENV_TOL_DB, '≤ 6 dB / 10 s');
    assert.ok(Math.abs(maxDb(ev) - (-35)) <= ENV_TOL_DB, `reaches −35 (${maxDb(ev).toFixed(2)})`);
    assert.ok((a.lastPlayback.preambleFrames ?? 0) >= 24.9 * FS, `preamble ${(a.lastPlayback.preambleFrames / FS).toFixed(2)} s (15 dB at 0.6 dB/s)`);
    if (seen) { assert.equal(seen.rampMode, 'strict'); assert.ok(seen.ramp && seen.ramp.fromDbfs <= -50 + 1e-9 && Math.abs(seen.ramp.rateDbPerS - 0.6) < 1e-9, `playing.ramp ${JSON.stringify(seen.ramp)}`); }
    pb.stop?.();
  } finally { a.stopAll(); await a.close(); }
});

test('D-050 / E-70a atRig (sim only): a start may jump (50 ms fade) to the confirmed level; strictRamp resets on the next plain arm', async () => {
  const { a, handle } = await afterLadder({ strict: false });
  try {
    assert.equal(a.governor.strictRamp, false); assert.equal(a.governor.rampMode, 'atRig');
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 4, sampleRate: FS }), { ladder: handle });
    const ev = envOfLast(a, -35);
    assert.equal(a.lastPlayback.preambleFrames ?? 0, 0, 'no preamble at the confirmed level');
    assert.ok(ev.length > 100 && Math.abs(ev[10].db - (-35)) <= ENV_TOL_DB, `at −35 within 100 ms (${ev[10]?.db.toFixed(2)})`);
    pb.stop?.(); a.stopAll();
    armQe(a.governor, a.deviceKey());
    assert.equal(a.governor.strictRamp, true, 'a plain arm resets strictRamp to ON');
  } finally { a.stopAll(); await a.close(); }
});

// ---- step (c): "only as high as needed" + level-above-confirmed (team-lead / AD: nothing above confirmed + 0.7 dB)
// ---- HOLD-1 / ES-1 (AD; engine-spec v1.58, architecture §3.1): at an early stop the ladder drops at once to the decision
// level, HOLDS it for one window, then stops. Two-part bound: (1) held ≤ decision + 0.05 dB and confirmed === held;
// (2) the transient before the hold ≤ 0.6 dB/s × (D + L/2 + 0.5 s) + 0.1 dB, D = chain latency (0.5 s FIR + 0.1 s device
// = room delayMs 600), L = one period (65536 / 48000 s). Speed 5 (the sim clock would otherwise run ahead of the checks).
const D_S = 0.6, L_S = 65536 / FS;
const EARLY_D = { ...EARLY, channels: Object.fromEntries(Object.entries(EARLY.channels).map(([k, c]) => [k, { ...c, delayMs: D_S * 1000 }])) };
test('HOLD-1: early stop with 0.6 s chain latency — held ≤ decision + 0.05 (= confirmed), transient ≤ 0.6·(D + L/2 + 0.5) + 0.1, no rise after, then silence', async () => {
  const { a, r, rec } = await simLadder({ room: EARLY_D, outs: [0], speed: 5 });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  const hold = a.lastPlayback.hold;
  assert.ok(hold && Number.isFinite(hold.levelDbfs) && Number.isFinite(hold.atFrame), `the ladder held (${JSON.stringify(hold)})`);
  const confirmed = r.channels?.[0]?.confirmedDbfs ?? ladderSummary(r.handle).channels[0].confirmedDbfs;
  assert.ok(Math.abs(confirmed - hold.levelDbfs) <= 0.05, `confirmed ${confirmed} === held ${hold.levelDbfs}`);
  assert.ok(confirmed < TOP_DBFS - 5, `stopped early, below the planned −20 (${confirmed.toFixed(2)})`);
  const env = rec.envelopeAbs(0);
  const before = env.filter((p) => p.f < hold.atFrame), after = env.filter((p) => p.f >= hold.atFrame + Math.round(0.002 * FS));
  // (1) the hold: constant, at ≤ decision + 0.05 dB, never above it
  assert.ok(after.length > 50, 'hold recorded');
  const hMax = Math.max(...after.map((p) => p.db));
  assert.ok(hMax <= hold.levelDbfs + 0.05, `held max ${hMax.toFixed(3)} ≤ decision ${hold.levelDbfs.toFixed(3)} + 0.05`);
  // no rise at any point after the hold started (the stop fade only goes down)
  for (let i = 1; i < after.length; i++) assert.ok(after[i].db <= after[i - 1].db + 0.01, `no rise after the hold (frame ${after[i].f})`);
  // (2) the transient before the hold
  const bound = 0.6 * (D_S + L_S / 2 + 0.5) + 0.1, tMax = Math.max(...before.map((p) => p.db));
  assert.ok(tMax <= hold.levelDbfs + bound, `transient ${(tMax - hold.levelDbfs).toFixed(2)} dB ≤ ${bound.toFixed(2)} dB above the decision level`);
  // the rate held everywhere, and silence after the stop
  assert.ok(worstRise(rec.envelope(0), { windowS: SMOOTH_WINDOW_S }).riseDb <= SMOOTH_DB + ENV_TOL_DB, '≤ 0.6 dB/s');
  const last = env[env.length - 1].f;
  for (let f = last + Math.round(0.06 * FS); f < last + FS; f += 97) assert.equal(a.outputSample(0, f), 0, 'silent after the stop');
  a.stopAll(); await a.close();
});

test('HOLD-1 adapter: holdAt keeps the program\'s original end (fade-out scheduled); refusals hold-above-current / hold-not-now', async () => {
  const { a, handle } = await afterLadder();                            // RAMP_ROOM: confirmed −35
  try {
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -35, durationS: 4, sampleRate: FS }), { ladder: handle });
    const info = a.lastPlayback, env = info.envelope;
    const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code ?? e.name; } };
    assert.equal(code(() => pb.holdAt(-40)), 'hold-not-now', 'no hold during the fade-in');
    const rampEnd = env.rampEndFrame >= info.startFrame ? env.rampEndFrame : info.startFrame + env.rampEndFrame;
    await new Promise((res) => { const t = () => (a.nowFrame() > rampEnd + Math.round(0.5 * FS) ? res() : setTimeout(t, 2)); t(); });
    const plannedEnd = info.startFrame + a.outputTap.playFrames;          // the checked program's own end (incl. preamble)
    assert.equal(code(() => pb.holdAt(-30)), 'hold-above-current', 'a hold may only lower');
    assert.equal(code(() => pb.holdAt(-40)), 'ok');
    assert.equal(code(() => pb.holdAt(-42)), 'hold-not-now', 'a second hold is refused');
    const h = a.lastPlayback.hold;
    assert.ok(h && Math.abs(h.levelDbfs + 40) < 1e-6, `hold recorded at −40 (${JSON.stringify(h)})`);
    const how = await pb.done;
    assert.equal(how, 'ended', 'the program ends by itself (not stopped)');
    assert.equal(a.lastPlayback.stopFrame ?? null, null, 'no STOP frame: the original end');
    // the level after the hold is −40 until the scheduled fade-out, then the fade (only down)
    const lv = []; for (let f = h.atFrame + Math.round(0.06 * FS); f < info.startFrame + 40 * FS; f += 480) { const g = a.outputGainAt(f); if (g > 0) lv.push(-35 + 20 * Math.log10(g)); }
    assert.ok(lv.length > 10 && Math.abs(lv[0] + 40) < 0.05, `held at −40 (${lv[0]?.toFixed(3)})`);
    for (let k = 1; k < lv.length; k++) assert.ok(lv[k] <= lv[k - 1] + 0.01, 'only down after the hold (the scheduled fade-out)');
    // architect: the program ends at its ORIGINAL frame (the hold doesn't move the scheduled fade-out)
    let lastSound = h.atFrame; for (let f = h.atFrame; f < plannedEnd + FS; f += 16) if (a.outputGainAt(f) > 0) lastSound = f;
    assert.ok(Math.abs(lastSound - plannedEnd) <= 128, `last audible frame ${lastSound} = the planned end ${plannedEnd} (±1 quantum)`);
  } finally { a.stopAll(); await a.close(); }
});

test('step (c): after a ladder confirmed at −50 (default room), a −35 run is refused level-above-confirmed; the ladder never played above −50 + 0.7 dB', async () => {
  const { a, r, rec } = await simLadder({ room: 'default', outs: [0], level: -35 });
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  const confirmed = ladderSummary(r.handle).channels[0].confirmedDbfs;
  assert.ok(Math.abs(confirmed - FLOOR_DBFS) <= 0.1, `confirmed at the −50 hold (${confirmed})`);
  assert.ok(maxDb(rec.envelope(0)) <= confirmed + 0.7, `ladder max ${maxDb(rec.envelope(0)).toFixed(2)} ≤ confirmed + 0.7 dB`);
  let code = 'ok', details = null;
  try { const pb = a.play(programFromPlan(buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }], levelDbfsRms: -35 })), { ladder: r.handle }); pb.stop?.(); }
  catch (e) { code = e.code ?? e.name; details = e.details ?? null; }
  assert.equal(code, 'level-above-confirmed');
  if (details) assert.equal(details.out, 0);
  let atConfirmed = 'ok';
  try { const pb = a.play(programFromPlan(buildPlan({ channels: [{ out: 0, role: 'o0', kind: 'main' }], levelDbfsRms: confirmed })), { ladder: r.handle }); pb.stop?.(); }
  catch (e) { atConfirmed = e.code ?? e.name; }
  assert.equal(atConfirmed, 'ok', 'a run AT the confirmed level plays');
  a.stopAll(); await a.close();
});

// ---- AD §53 PR-1…PR-3 (derived preamble limit, hard total): an independent oracle of worker-engine's rule
test('PR-1/PR-2: maxPreambleS(strict) = (cap + 50 + 10·log10 n) / 0.6 + 5.05 ≈ 80.1 s (n = 32, D-068); program + preamble ≤ 180 s, one frame more → duration', async () => {
  const { maxPreambleS, totalDurationIssue, MAX_TOTAL_S } = await import('../../src/engine/io/adapter.js');
  const { STRICT_POLICY } = await import('../../src/engine/index.js');
  const n = STRICT_POLICY.channels.length;
  const oracle = (STRICT_POLICY.capDbfsRms + 50 + 10 * Math.log10(n)) / 0.6 + 5 + 0.05;
  assert.ok(Math.abs(maxPreambleS(STRICT_POLICY) - oracle) < 1e-9, `maxPreambleS ${maxPreambleS(STRICT_POLICY)} vs oracle ${oracle}`);
  assert.equal(n, 32, 'D-068: the strict policy allows every output up to 32');
  assert.ok(Math.abs(oracle - 80.136) < 0.05, `strict (32 outputs) ≈ 80.1 s (${oracle.toFixed(3)})`);
  // the 3-output joint ramp to −20 from the RA-7 floor fits under it (the case that failed before)
  const jointS = (-20 - (-50 - 10 * Math.log10(3))) / 0.6;
  assert.ok(jointS + 2 < maxPreambleS(STRICT_POLICY), `joint ramp ${jointS.toFixed(1)} s + hold fits`);
  assert.equal(MAX_TOTAL_S, 180);
  const pre = Math.round(60 * FS);
  assert.equal(totalDurationIssue(180 * FS - pre, pre, FS) ?? null, null, 'exactly 180 s total is allowed');
  assert.ok(totalDurationIssue(180 * FS - pre + 1, pre, FS), 'one frame over 180 s → an issue (duration)');
});

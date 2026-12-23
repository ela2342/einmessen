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
import { buildPlan, pinkProgram } from '../../src/engine/index.js';
import { armQe } from '../lib/topology.js';

const TODO = false;   // E-70 landed 2026-12-23
const FS = 48000;
// ---- constants per engine-spec E-70 / E-70a / E-70b (v1.38, AE answers 2026-12-23) --------------------------------------
const RATE_DB = 6, RATE_WINDOW_S = 10;          // D-050: ≤ 6 dB in any 10 s
const SMOOTH_DB = 0.6, SMOOTH_WINDOW_S = 1;     // E-70: continuous exponential ramp, ≤ 0.6 dB in any 1 s
const ENV_TOL_DB = 0.05;                        // tolerance on the applied gain envelope (AE: measure on the envelope)
const TOL_DB = 0.5;                             // tolerance on the pink short-term RMS (fluctuates ±0.5 dB): cross-check only
const ENV_HOP = 480;                            // 10 ms envelope sampling (as the governor's automation check)
const NO_SIGNAL_ABORT_DBFS = -40;               // E-70b: deaf room → 'ladder-no-signal' at −40 (10 dB above the floor)
const WIN_S = 0.5;                              // short-term RMS window of the level trace
const SILENT_DBFS = -100;                       // windows below this count as silence
const FLOOR_DBFS = -50;                         // E-70: a start from silence up to −50 dBFS is instant (50 ms fade); above it ramps
const TOP_DBFS = -35;                           // strict cap; the ladder must still reach it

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

async function simLadder({ room = 'default', outs = [0, 1, 2], stopAt = null, speed = 20 } = {}) {
  const a = createSimAdapter({ room, speed });
  await a.open(); armQe(a.governor, a.deviceKey());
  const ac = new AbortController();
  const rec = recordLevels(a, outs, { stopAt, onStop: () => ac.abort() });
  const kinds = { 0: 'main', 1: 'main', 2: 'sub' };
  const plan = buildPlan({ channels: outs.map((o) => ({ out: o, role: `o${o}`, kind: kinds[o] })) });
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, signal: ac.signal });
  rec.flush();
  return { a, r, rec };
}
// a room where nothing reaches the mic, but with room noise (so the ambient check passes and the ladder starts)
const DEAF = { driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {} };

const maxDb = (tr) => Math.max(...tr.map((p) => p.db));
const risingS = (tr) => { const i = tr.findIndex((p) => p.db >= TOP_DBFS - TOL_DB); return i < 0 ? 0 : tr[i].tS - tr[0].tS; };   // first sound → top

// ============================================================================================ product tests (todo until D-050)
test('oracle cross-check: the envelope hook matches the rendered output (0.5 s RMS within ±1 dB), every output', async () => {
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

test('D-050: the level ladder rises ≤ 6 dB in any 10 s, on every output (envelope; RMS cross-check)', { todo: TODO }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) {
    const w = worstRise(rec.envelope(o));
    assert.ok(w.riseDb <= RATE_DB + ENV_TOL_DB, `out ${o + 1}: envelope +${w.riseDb.toFixed(2)} dB within ${RATE_WINDOW_S} s (${w.fromDb.toFixed(1)} → ${w.toDb.toFixed(1)})`);
    const x = worstRise(rec.sounding(o));
    assert.ok(x.riseDb <= RATE_DB + 2 * TOL_DB, `out ${o + 1}: RMS +${x.riseDb.toFixed(1)} dB within ${RATE_WINDOW_S} s`);
  }
});

test('D-050 / E-70: the ramp is continuous — ≤ 0.6 dB in any 1 s of the applied envelope, every output', { todo: TODO }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) {
    const w = worstRise(rec.envelope(o), { windowS: SMOOTH_WINDOW_S });
    assert.ok(w.riseDb <= SMOOTH_DB + ENV_TOL_DB, `out ${o + 1}: +${w.riseDb.toFixed(2)} dB within ${SMOOTH_WINDOW_S} s (${w.fromDb.toFixed(1)} → ${w.toDb.toFixed(1)})`);
  }
});

test('D-050: the ladder still reaches the top level, and rising −50 → −35 takes ≥ 25 s per output', { todo: TODO }, async () => {
  const { r, rec } = await simLadder();
  assert.equal(r.ok, true, `ladder: ${r.code} ${r.message}`);
  for (const o of [0, 1, 2]) {
    const ev = rec.envelope(o);
    assert.ok(Math.abs(maxDb(ev) - TOP_DBFS) <= ENV_TOL_DB, `out ${o + 1} max ${maxDb(ev).toFixed(2)} dBFS (expected ${TOP_DBFS})`);
    assert.ok(Math.min(...ev.map((p) => p.db)) <= FLOOR_DBFS + ENV_TOL_DB, `out ${o + 1} starts at the floor`);
    const rs = (() => { const i = ev.findIndex((p) => p.db >= TOP_DBFS - ENV_TOL_DB); const j = ev.findIndex((p) => p.db > FLOOR_DBFS + ENV_TOL_DB); return i < 0 || j < 0 ? 0 : ev[i].tS - ev[j].tS; })();
    const need = (TOP_DBFS - FLOOR_DBFS - 2 * ENV_TOL_DB) / (RATE_DB / RATE_WINDOW_S) - 0.02;   // the ±0.05 dB end tolerances
    assert.ok(rs >= need, `out ${o + 1}: ${rs.toFixed(2)} s from leaving the floor to the top (≥ ${need.toFixed(2)} s = 25 s minus the tolerances)`);
  }
});

test('D-050 / E-70a: one output at a time while laddering each channel; then ONE joint ramp of all planned outputs, which also obeys the rate', async () => {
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
  // Σ ≤ −50 dBFS, i.e. each channel ≤ −50 − 10·log10 n in the first 50 ms (−54.8 for n = 3); above that the sum ramps.
  const n = joint[0].outs.length, perCh = FLOOR_DBFS - 10 * Math.log10(n);
  for (const o of joint[0].outs) {
    const first = rec.envelopeAbs(o).filter((p) => p.f >= joint[0].start && p.f < joint[0].start + Math.round(0.06 * FS));
    assert.ok(first.length && Math.max(...first.map((p) => p.db)) <= perCh + ENV_TOL_DB, `out ${o + 1} starts the joint ramp at ${Math.max(...first.map((p) => p.db)).toFixed(2)} dBFS (RA-7: ≤ ${perCh.toFixed(2)})`);
  }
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

test('D-050 / E-70b: no acoustic response (deaf room) → \'ladder-no-signal\' at −40 dBFS, nothing louder', { todo: TODO }, async () => {
  // E-70b: abort at −40 (floor + 10 dB) if the in-band signal is still < ambient + 3 dB. Measured overshoot at sim speed 5:
  // 0.50–0.54 dB (deterministic, speed-independent). Binding bound (AE, E-70b): ≤ −40 + 0.7 dB (window centre + 0.5 s
  // window end + ≤ 0.5 s check interval + the 50 ms stop = 0.63 dB worst case).
  const { r, rec } = await simLadder({ room: DEAF, outs: [0], speed: 5 });
  assert.notEqual(r.ok, true);
  assert.equal(r.code, 'ladder-no-signal');
  const top = maxDb(rec.envelope(0));
  assert.ok(top <= NO_SIGNAL_ABORT_DBFS + 0.7, `played up to ${top.toFixed(2)} dBFS (E-70b: abort at ${NO_SIGNAL_ABORT_DBFS})`);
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
  const a = createSimAdapter({ room: 'default', speed: 20 });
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
    assert.ok(Math.abs(maxDb(ev) - TOP_DBFS) <= ENV_TOL_DB, `reaches −35 (${maxDb(ev).toFixed(2)})`);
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
    assert.ok(ev.length > 100 && Math.abs(ev[10].db - TOP_DBFS) <= ENV_TOL_DB, `at −35 within 100 ms (${ev[10]?.db.toFixed(2)})`);
    pb.stop?.(); a.stopAll();
    armQe(a.governor, a.deviceKey());
    assert.equal(a.governor.strictRamp, true, 'a plain arm resets strictRamp to ON');
  } finally { a.stopAll(); await a.close(); }
});

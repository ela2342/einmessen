// QE, engine-spec §14 E-109 (5) and (6): the continuous measurement's long-running acceptance, as opt-in soak tests
// (EINMESSEN_SOAK=1: CI or on request only, never in the default tiers). worker-engine covers (1)–(4) and (7) as engine tests.
//   (5) live feed (engine-spec v1.141): one result per hop, no skipped hops, over 10 min at hop 1024; the whole live
//       worker (estimator + per-hop events) ≤ 80 % of one core (busy ÷ wall); no growing backlog (last minute ≤ first).
//   (6) long take: 30 min open-ended, no automatic end; STOP fades the output to 0 within T_stop (GATE_FADE_MS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContPlan, contLayouts } from '../../src/engine/cont/stimulus.js';
import { LiveCore } from '../../src/engine/live/live.js';
import { renderLayout } from '../../src/engine/io/layout-player-core.js';
import { simpleTopology } from '../../src/engine/io/topology-guard.js';
import { startContinuous } from '../../src/engine/cont/session.js';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { GATE_FADE_MS } from '../../src/engine/io/gate-constants.js';
import { withLadder, confirmedOf } from '../unit/engine/_ladder.js';

const SOAK = process.env.EINMESSEN_SOAK === '1' ? {} : { skip: 'soak test: set EINMESSEN_SOAK=1 (CI or on request)' };
const fs = 48000;

test('E-109 (5) v1.141: one result per hop, no skipped hops over 10 min; the whole live worker ≤ 80 % of one core, no growing backlog', SOAK, (t) => {
  const plan = buildContPlan({ channels: [0, 1, 2].map((out) => ({ out, levelDbfsRms: -30 })) });
  const L = plan.L, lay = contLayouts(plan, 3 * L);
  const per = [0, 1, 2].map((i) => Float64Array.from(renderLayout(lay.get(i))));
  for (const v of per) for (const k of [0, 17, L - 1]) assert.equal(v[k + L], v[k], 'precondition: each output is L-periodic');
  const arrival = [480, 600, 700], gain = [1, 0.8, 1.1];
  const evs = [];
  const core = new LiveCore({ fs, emit: (id, e) => evs.push(e.hopFrame) });
  core.subscribe('c', { layer: 'cont', reference: { plan, startFrame: 0 }, averaging: 2 });
  const inst = core.subs.get('c').inst;
  let estMs = 0; const origPush = inst.push.bind(inst);
  inst.push = (f, d) => { const t0 = performance.now(); const r = origPush(f, d); estMs += performance.now() - t0; return r; };
  const MIN = Number(process.env.EINMESSEN_SOAK_FEED_MIN || 10);       // E-109: 10 min (shorter only for a quick iteration)
  const total = Math.round(MIN * 60 * fs), CH = 4096, buf = new Float32Array(CH);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296 - 0.5);
  const tWall = performance.now();
  let busyMs = 0; const perMin = new Map(), perPush = new Map();                             // the live worker's busy time: core.push incl. its events
  for (let o = 0; o < total; o += CH) {
    const n = Math.min(CH, total - o);
    for (let j = 0; j < n; j++) {
      const f = o + j; let y = 1e-5 * rnd();
      for (let c = 0; c < 3; c++) { const k = f - arrival[c]; if (k >= 0) y += gain[c] * per[c][k % L]; }
      buf[j] = y;
    }
    const tb = performance.now();
    core.push(o, n === CH ? buf : buf.subarray(0, n));
    const dt = performance.now() - tb; busyMs += dt;
    const mi = Math.floor(o / (60 * fs)); perMin.set(mi, (perMin.get(mi) ?? 0) + dt);
    if (!perPush.has(mi)) perPush.set(mi, []); perPush.get(mi).push(dt);
  }
  const wallMs = performance.now() - tWall;
  const audioMs = total / fs * 1000, estPct = 100 * estMs / audioMs, allPct = 100 * wallMs / audioMs, busyPct = 100 * busyMs / audioMs;
  const mins = [...perMin.keys()].sort((x, y) => x - y), share = (m) => 100 * perMin.get(m) / 60000;
  const lastFull = mins.filter((m) => (m + 1) * 60 * fs <= total).at(-1) ?? mins[0];
  t.diagnostic(`${MIN} min, hop ${plan.hop}, L ${L}: ${evs.length} results; live worker busy ${busyPct.toFixed(1)} % of one core (estimator ${estPct.toFixed(1)} %), per minute [${mins.map((m) => share(m).toFixed(0)).join(", ")}] %; incl. synthesis ${allPct.toFixed(1)} %`);
  assert.ok(evs.length > 0, 'results arrived');
  let gaps = 0;
  for (let i = 1; i < evs.length; i++) if (evs[i] - evs[i - 1] !== plan.hop) gaps++;
  assert.equal(gaps, 0, `hopFrame steps by plan.hop (${plan.hop}) for all ${evs.length} results`);
  // a hop is analysed once its window (one period L) is complete: hops from the first result to the last full window
  const expected = Math.floor((total - L - evs[0]) / plan.hop) + 1;
  assert.ok(Math.abs(evs.length - expected) <= 2, `one result per hop: ${evs.length} vs ≈ ${expected}`);
  assert.equal(plan.hop, 1024, 'E-109 (5) soaks the default hop 1024');
  assert.ok(busyPct <= 80, `the whole live worker ${busyPct.toFixed(1)} % ≤ 80 % of one core (busy ÷ wall)`);
  // no growing backlog: the per-push cost doesn't grow over the soak. Medians, so load spikes from other processes don't
  // count (the busy share per minute swings ±15 points under load); the last full minute ≤ 1.25 × the first
  const med = (xs) => { const v = [...xs].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  const m0 = med(perPush.get(mins[0])), m1 = med(perPush.get(lastFull));
  t.diagnostic(`per-push median: first minute ${m0.toFixed(2)} ms, last ${m1.toFixed(2)} ms`);
  assert.ok(m1 <= 1.25 * m0, `no growing backlog: per-push median ${m1.toFixed(2)} ms vs ${m0.toFixed(2)} ms at the start`);
});

test('E-109 (6): a 30-min continuous take runs open-ended (no automatic end, no other stop); STOP fades it to 0 within T_stop', { ...SOAK, timeout: 15 * 60 * 1000 }, async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20, liveStream: 'audio' });   // 20×: the 5 s continuation lead ≫ the 100 ms timer
  await a.open();
  a.governor.arm(a.deviceKey(), { topology: simpleTopology([0, 1, 2].map((out) => ({ out, kind: 'main' }))) });
  try {
    const chans = [0, 1, 2].map((out) => ({ out, kind: 'main' }));
    const ladder = await withLadder(a, chans);
    const plan = buildContPlan({ channels: chans.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: confirmedOf(ladder, c.out) })) });
    const s = startContinuous({ adapter: a, ladder, plan });
    const stops = [], chunks = [];
    s.on('stopped', (e) => stops.push(e)); s.on('chunk', (c) => chunks.push(c));
    const until = s.reference.startFrame + 30 * 60 * fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until || stops.length ? r() : setTimeout(t, 50)); t(); });
    assert.deepEqual(stops, [], `no automatic end and no other stop in 30 min: ${JSON.stringify(stops)}`);
    assert.equal(s.status.running, true, 'still running after 30 min');
    assert.ok(chunks.length >= 14, `the engine continued it by itself (${chunks.length} continuations; chunks ≤ 120 s)`);
    s.stop();
    const stopFrame = a.lastPlayback.stopFrame, fade = Math.round(GATE_FADE_MS / 1000 * fs);
    await new Promise((r) => { const t = () => (a.nowFrame() >= stopFrame + fade + fs ? r() : setTimeout(t, 10)); t(); });
    assert.equal(s.status.running, false); assert.equal(s.status.reason, 'user', 'ended by STOP');
    for (const f of [stopFrame + fade + 1, stopFrame + fade + 480, stopFrame + fs]) assert.equal(a.outputGainAt(f), 0, `gain 0 at stop + ${f - stopFrame} frames`);
  } finally { await a.close(); }
});

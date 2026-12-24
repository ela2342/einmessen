// The sim must not block the main thread (team-lead 2026-12-23, QE e2e "Esc during a run"): the capture mic is produced
// incrementally (MicStream / LazyConv) with a time budget, bit-compatible with the whole-program SimRoom.render.
import test from 'node:test';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import assert from 'node:assert/strict';
import { SimRoom, ROOMS, MicStream } from '../../../src/engine/io/sim-room.js';
import { programFromPlan, pinkProgram } from '../../../src/engine/io/adapter.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { timeline, fadeGainAt } from '../../../src/engine/stimulus.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { withLadder, quietRoom } from './_ladder.js';

const DEFAULT_QUIET = quietRoom(ROOMS.default);   // E-90: the ladder confirms the planned −35 (no early stop): the same workload as before

/** Time of one LazyConv block step on this machine, right now (scales with CPU contention from parallel test files). */
async function blockStepMs() {
  const { LazyConv } = await import('../../../src/engine/io/sim-room.js');
  const cal = new LazyConv((o, m) => Float64Array.from({ length: m }, () => 1e-3), 1 << 20, new Float64Array(24000).fill(1e-4));
  const t = performance.now(); for (let i = 0; i < 4; i++) cal.step(); return (performance.now() - t) / 4;
}
/** CPU time (process.cpuUsage) of one LazyConv block step, measured in the same run as the task it calibrates. */
async function blockStepCpuMs() {
  const { LazyConv } = await import('../../../src/engine/io/sim-room.js');
  const cal = new LazyConv((o, m) => Float64Array.from({ length: m }, () => 1e-3), 1 << 20, new Float64Array(24000).fill(1e-4));
  const c0 = process.cpuUsage(); for (let i = 0; i < 4; i++) cal.step(); const d = process.cpuUsage(c0);
  return (d.user + d.system) / 1000 / 4;
}
/**
 * Bound for one sim task's CPU time (team-lead/worker-ui: 59.5 ms at load 16): a task runs until its 8 ms budget is spent
 * plus at most one block step per output channel (deadline checked between steps), so ≤ 8 ms + 3 steps; allow 5 steps
 * plus 10 ms, with the step calibrated in the SAME run (before and after, the max). A whole-program render (the old
 * code, ~1000 ms ≈ 150 steps) still fails by a wide margin.
 */
// QE (flakes.log 06:56/07:09, load 16): never below a 250 ms ceiling — the old defect was ~800–1000 ms per task, and the
// real < 100 ms guarantee is checked end-to-end in the browser (monitor_checks A15)
const taskBoundMs = (stepMs) => Math.max(250, 8 + 5 * stepMs + 10);

const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];

test('MicStream = SimRoom.render (no noise; drift 8 ppm, reverb tails) within float32 rounding; every produce() call ≤ budget + one block', async () => {
  const plan = buildPlan({ channels: chans }), prog = programFromPlan(plan), tl = timeline(plan);
  const cfg = { ...ROOMS.default, noise: undefined, clip: false };
  const n = 4 * 48000, r0 = -tl.preroll, g = (i) => fadeGainAt(prog.fade, i);
  const ref = new SimRoom(cfg).render(prog.buffers, r0, n, g);
  const st = new MicStream(new SimRoom(cfg), [{ buffers: prog.buffers, r0, gainAt: g }], n);
  const got = new Float32Array(n); let have = 0, worst = 0;
  while (have < n) {
    const t = performance.now(), d = st.produce(n, t + 8); worst = Math.max(worst, performance.now() - t);
    got.set(d, have); have += d.length;
  }
  let err = 0; for (let i = 0; i < n; i++) err = Math.max(err, Math.abs(got[i] - ref[i]));
  assert.ok(err < 1e-6, `max |Δ| ${err}`);
  // AD TG-4: machine-independent bound. produce() checks its deadline between LazyConv blocks, so one call may overrun
  // the 8 ms budget by about one block step per output channel. Calibrate one block step on THIS machine first.
  const { LazyConv } = await import('../../../src/engine/io/sim-room.js');
  const cal = new LazyConv((o, m) => Float64Array.from({ length: m }, () => 1e-3), 1 << 20, new Float64Array(24000).fill(1e-4));
  const t1 = performance.now(); for (let i = 0; i < 4; i++) cal.step(); const step = (performance.now() - t1) / 4;
  // wall clock under parallel load (team-lead run: 121 ms vs 111 ms): the same 250 ms floor as taskBoundMs (QE); the old
  // whole-program render was ~1000 ms
  const bound = Math.max(250, 8 + (prog.buffers.size + 1) * step * 2 + 20);
  assert.ok(worst < bound, `longest produce() ${worst.toFixed(1)} ms > bound ${bound.toFixed(1)} ms (block step ${step.toFixed(1)} ms)`);
});

test('sim adapter: a full measurement capture never blocks the main thread — every sim task within a CPU bound calibrated in the same run (was ~1 s per run)', async () => {
  let worstCpu = 0;
  const step0 = await blockStepCpuMs();
  const a = createSimAdapter({ room: DEFAULT_QUIET, speed: 50, taskProbe: (ms) => { worstCpu = Math.max(worstCpu, ms); } }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const plan = buildPlan({ channels: chans }), ladder = await withLadder(a, chans), tl = timeline(plan);
  worstCpu = 0;
  const start = a.nowFrame() + 24000;
  a.play(programFromPlan(plan), { startFrame: start + tl.preroll, ladder });
  const { port1, port2 } = new MessageChannel(); port1.onmessage = () => {};
  await a.capture(start, tl.recFrames, port2).done;
  port1.close(); await a.close();
  // CPU time, not wall-clock: independent of parallel test files (AD TG-4); the 8 ms budget + one block step per channel
  const step = Math.max(step0, await blockStepCpuMs()), bound = taskBoundMs(step);
  assert.ok(worstCpu > 0, 'the probe saw the sim tasks');
  assert.ok(worstCpu < bound, `longest sim task ${worstCpu.toFixed(1)} ms CPU > ${bound.toFixed(1)} ms (block step ${step.toFixed(1)} ms CPU)`);
  assert.ok(800 > 2 * bound || bound === 250, `the bound (${bound.toFixed(0)} ms) must stay far below the old blocking render (~800–1000 ms)`);
});

test('audio-clock live stream (US-007) renders lazily too: a 120 s live-TF chunk never blocks for long', async () => {
  let active = true;
  let worstCpu = 0;
  const step0 = await blockStepCpuMs();
  const a = createSimAdapter({ room: DEFAULT_QUIET, speed: 20, liveStream: 'audio', userActivation: () => active, taskProbe: (ms) => { worstCpu = Math.max(worstCpu, ms); } }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const { liveTfProgram } = await import('../../../src/engine/io/adapter.js');
  const port = a.livePort(); let chunks = 0; port.onmessage = () => chunks++;
  worstCpu = 0;
  const pb = a.play(liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 100 }), { ladder });   // + 16.7 s ramp preamble: ≤ 120 s scheduled (CC-4)
  await new Promise((r) => setTimeout(r, 800));
  pb.stop(); await pb.done; await a.close();
  assert.ok(chunks > 20, `chunks ${chunks}`);
  const step = Math.max(step0, await blockStepCpuMs()), bound = taskBoundMs(step);
  assert.ok(worstCpu > 0 && worstCpu < bound, `longest sim task ${worstCpu.toFixed(1)} ms CPU > ${bound.toFixed(1)} ms (block step ${step.toFixed(1)} ms; a whole-program render was ~1–3 s)`);
});

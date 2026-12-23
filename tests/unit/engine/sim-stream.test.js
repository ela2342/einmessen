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
import { withLadder } from './_ladder.js';

/** Time of one LazyConv block step on this machine, right now (scales with CPU contention from parallel test files). */
async function blockStepMs() {
  const { LazyConv } = await import('../../../src/engine/io/sim-room.js');
  const cal = new LazyConv((o, m) => Float64Array.from({ length: m }, () => 1e-3), 1 << 20, new Float64Array(24000).fill(1e-4));
  const t = performance.now(); for (let i = 0; i < 4; i++) cal.step(); return (performance.now() - t) / 4;
}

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
  const bound = 8 + (prog.buffers.size + 1) * step * 2 + 20;
  assert.ok(worst < bound, `longest produce() ${worst.toFixed(1)} ms > bound ${bound.toFixed(1)} ms (block step ${step.toFixed(1)} ms)`);
});

test('sim adapter: a full measurement capture never blocks the event loop for long (was ~1 s per run)', async () => {
  const a = createSimAdapter({ room: 'default', speed: 50 }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const plan = buildPlan({ channels: chans }), ladder = await withLadder(a, chans), tl = timeline(plan);
  const start = a.nowFrame() + 24000;
  a.play(programFromPlan(plan), { startFrame: start + tl.preroll, ladder });
  let last = performance.now(), worst = 0;
  const iv = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; }, 2);
  const { port1, port2 } = new MessageChannel(); port1.onmessage = () => {};
  await a.capture(start, tl.recFrames, port2).done;
  clearInterval(iv); port1.close(); await a.close();
  // AD TG-4 / flaky under parallel load: the bound scales with the machine's current block-step time (old code: ~1000 ms)
  const step = await blockStepMs(), bound = Math.max(150, 8 + 8 * step + 60);
  assert.ok(worst < bound, `longest event-loop gap during the capture ${worst.toFixed(0)} ms > ${bound.toFixed(0)} ms (block step ${step.toFixed(1)} ms)`);
});

test('audio-clock live stream (US-007) renders lazily too: a 120 s live-TF chunk never blocks for long', async () => {
  let active = true;
  const a = createSimAdapter({ room: 'default', speed: 20, liveStream: 'audio', userActivation: () => active }); await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const ladder = await withLadder(a, [{ out: 0, kind: 'main' }]);
  const { liveTfProgram } = await import('../../../src/engine/io/adapter.js');
  const port = a.livePort(); let chunks = 0; port.onmessage = () => chunks++;
  const pb = a.play(liveTfProgram({ out: 0, levelDbfsRms: -40, durationS: 120 }), { ladder });
  let last = performance.now(), worst = 0;
  const iv = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last); last = t; }, 2);
  await new Promise((r) => setTimeout(r, 800));
  clearInterval(iv); pb.stop(); await pb.done; await a.close();
  assert.ok(chunks > 20, `chunks ${chunks}`);
  const step = await blockStepMs(), bound = Math.max(150, 8 + 8 * step + 60);
  assert.ok(worst < bound, `longest event-loop gap ${worst.toFixed(0)} ms > ${bound.toFixed(0)} ms (block step ${step.toFixed(1)} ms)`);
});

// gate 52118299337 (team-lead: top priority): the sim recorder's 2 s windows fell 20–36 s behind real time on long takes —
// every window convolved its playback from sample 0 into full-length buffers (quadratic). Now a window convolves only
// what it reads (from the first block that reaches it) and stores only that; a steady block's gain is one constant.
// Pinned: (1) bit-identical to the old full path (MicStream legacy) for windows anywhere in a take, with drift, an
// insertion, fades and a STOP; (2) a 75 s sim Continuous take's recorder windows all arrive within one window of real
// time, and finish() stores the take; (3) each window costs about the same early and late (linear, not quadratic).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimRoom, ROOMS, MicStream } from '../../../src/engine/io/sim-room.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { buildContPlan } from '../../../src/engine/cont/stimulus.js';
import { startContinuous } from '../../../src/engine/cont/session.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { withLadder, confirmedOf } from './_ladder.js';

const fs = 48000;
const bytes = (x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);

test('the windowed recorder is bit-identical to the old full path — windows at 0, 2 s, 17 s and 37 s of a 40 s program; drift 8 ppm, an insertion, fades', () => {
  const room = new SimRoom({ ...ROOMS.slip, channels: { 0: ROOMS.default.channels[0], 1: ROOMS.default.channels[2] }, noise: { rmsDbfs: -80, color: 'pink', seed: 4 } });
  const a = pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 40 }), b = pinkProgram({ out: 1, levelDbfsRms: -40, durationS: 40 });
  const buffers = new Map([[0, a.buffers.get(0)], [1, b.buffers.get(1)]]), fd = a.fade, F = fd.fadeFrames;
  const gainAt = (k) => (k < 0 || k >= fd.endFrame ? 0 : k < F ? k / F : k >= fd.fadeOutStartFrame ? (fd.endFrame - 1 - k) / F : 1);
  const gainConst = (o, m) => (o >= F && o + m <= fd.fadeOutStartFrame ? 1 : null);   // as sim.js steadyGain: 1 on the plateau
  for (const startS of [0, 2, 17, 37]) {
    const r0 = Math.round(startS * fs) - (startS === 0 ? 24000 : 0), n = 2 * fs;
    const part = { buffers, r0, gainAt, gainConst };
    const neu = new MicStream(room, [part], n).produce(n), old = new MicStream(room, [part], n, undefined, { legacy: true }).produce(n);
    assert.equal(neu.length, n); assert.ok(bytes(neu).equals(bytes(old)), `window at ${startS} s: bit-identical`);
  }
});

test('each window costs about the same early and late in a long program (linear, not quadratic)', () => {
  const room = new SimRoom({ channels: { 0: ROOMS.default.channels[0] }, driftPpm: 8 });
  const p = pinkProgram({ out: 0, levelDbfsRms: -40, durationS: 100 }), fd = p.fade, F = fd.fadeFrames;
  const part = (r0) => ({ buffers: p.buffers, r0, gainAt: (k) => (k < 0 || k >= fd.endFrame ? 0 : k < F ? k / F : k >= fd.fadeOutStartFrame ? (fd.endFrame - 1 - k) / F : 1), gainConst: (o, m) => (o >= F && o + m <= fd.fadeOutStartFrame ? 1 : null) });
  const cost = (startS) => { const t0 = performance.now(); new MicStream(room, [part(startS * fs)], 2 * fs).produce(2 * fs); return performance.now() - t0; };
  cost(5);                                                              // warm
  const early = Math.min(cost(5), cost(6)), late = Math.min(cost(90), cost(91));
  assert.ok(late < 3 * early + 20, `a window at 90 s costs ${late.toFixed(1)} ms against ${early.toFixed(1)} ms at 5 s`);
});

test('a 75 s sim Continuous take with a recorder: every 2 s window arrives within one window of real time, and finish() stores the take', { timeout: 300000 }, async () => {
  const a = createSimAdapter({ room: 'default', speed: 1 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }]) });
  try {
    const chans = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }];
    const ladder = await withLadder(a, chans);
    const plan = buildContPlan({ channels: chans.map((c) => ({ out: c.out, kind: c.kind, levelDbfsRms: confirmedOf(ladder, c.out) })) });
    const real = createEngineClient({ mode: 'inline' }), lag = [];
    // the recorder's capture windows, timed: when each one's samples arrived against the audio clock at its end
    const client = { ...real, analyse: real.analyse.bind(real), capture: (start, frames, port, o) => real.capture(start, frames, port, o).then((r) => { lag.push((a.nowFrame() - (start + frames)) / fs); return r; }) };
    const s = startContinuous({ adapter: a, ladder, plan, durationS: 60, record: { client, roles: { 0: 'L', 1: 'R', 2: 'Sub' }, timingRefOut: 0 } });
    const until = s.reference.startFrame + 75 * fs;
    await new Promise((r) => { const t = () => (a.nowFrame() >= until ? r() : setTimeout(t, 20)); t(); });
    const m = await s.finish({ positionId: 'P1' });
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    assert.ok(lag.length >= 35, `${lag.length} windows`);
    const worst = Math.max(...lag);
    assert.ok(worst <= 2, `every window within one window (2 s) of real time: worst ${worst.toFixed(2)} s`);
  } finally { await a.close(); }
});

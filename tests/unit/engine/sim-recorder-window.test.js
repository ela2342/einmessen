// gate 52118299337 (team-lead: top priority): the sim recorder's 2 s windows fell 20–36 s behind real time on long takes —
// every window convolved its playback from sample 0 into full-length buffers (quadratic). Now a window convolves only
// what it reads (from the first block that reaches it) and stores only that; a steady block's gain is one constant.
// Pinned: (1) bit-identical to the old full path (MicStream legacy) for windows anywhere in a take, with drift, an
// insertion, fades and a STOP; (2) a 75 s sim Continuous take's recorder windows all arrive within one window of real
// time, and finish() stores the take; (3) each window costs about the same early and late (linear, not quadratic).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimRoom, ROOMS, MicStream } from '../../../src/engine/io/sim-room.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { buildContPlan } from '../../../src/engine/cont/stimulus.js';
import { startContinuous } from '../../../src/engine/cont/session.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { withLadder, confirmedOf } from './_ladder.js';

const fs = 48000;
const bytes = (x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
// a long test signal (the recorder only needs buffers and a gain): white noise at about −40 dBFS RMS, fades of 50 ms
const noise = (n, seed) => { let x = seed >>> 0; const b = new Float32Array(n); for (let i = 0; i < n; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; b[i] = ((x >>> 0) / 4294967296 - 0.5) * 0.035; } return b; };
const fadesOf = (n) => { const F = Math.round(0.05 * fs);
  return { gainAt: (k) => (k < 0 || k >= n ? 0 : k < F ? k / F : k >= n - F ? (n - 1 - k) / F : 1), gainConst: (o, m) => (o >= F && o + m <= n - F ? 1 : null) }; };

test('the windowed recorder is bit-identical to the old full path — windows at 0, 2 s, 17 s and 37 s of a 40 s program; drift 8 ppm, an insertion, fades', () => {
  const room = new SimRoom({ ...ROOMS.slip, channels: { 0: ROOMS.default.channels[0], 1: ROOMS.default.channels[2] }, noise: { rmsDbfs: -80, color: 'pink', seed: 4 } });
  const N = 40 * fs, buffers = new Map([[0, noise(N, 7)], [1, noise(N, 9)]]), { gainAt, gainConst } = fadesOf(N);   // gainConst as sim.js steadyGain: 1 on the plateau
  for (const startS of [0, 2, 17, 37]) {
    const r0 = Math.round(startS * fs) - (startS === 0 ? 24000 : 0), n = 2 * fs;
    const part = { buffers, r0, gainAt, gainConst };
    const neu = new MicStream(room, [part], n).produce(n), old = new MicStream(room, [part], n, undefined, { legacy: true }).produce(n);
    assert.equal(neu.length, n); assert.ok(bytes(neu).equals(bytes(old)), `window at ${startS} s: bit-identical`);
  }
});

test('each window convolves only its own span (linear, not quadratic) — asserted on the work, not wall time (team-lead: CI\'s 2-core runner)', () => {
  const room = new SimRoom({ channels: { 0: ROOMS.default.channels[0] }, driftPpm: 8 });
  const N = 100 * fs, buffers = new Map([[0, noise(N, 3)]]), g = fadesOf(N), n = 2 * fs;
  for (const startS of [5, 50, 90]) {
    const st = new MicStream(room, [{ buffers, r0: startS * fs, ...g }], n);
    st.produce(n);
    const c = st.parts[0].convs[0], work = c.done - c.base;
    assert.ok(c.base >= startS * fs - c.N - c.blk, `window at ${startS} s: the convolution starts at ${c.base}, near the window (not at 0)`);
    assert.ok(work <= n + 2 * c.N, `window at ${startS} s: ${work} samples convolved for a ${n}-sample window`);
    assert.ok(st.parts[0].acc.length <= n + 2 * c.N, `window at ${startS} s: only its span is stored (${st.parts[0].acc.length})`);
  }
  // the old path, for contrast: a window at 90 s convolved everything from 0
  const old = new MicStream(room, [{ buffers, r0: 90 * fs, ...g }], n, undefined, { legacy: true }); old.produce(n);
  assert.equal(old.parts[0].convs[0].base, 0); assert.ok(old.parts[0].convs[0].done >= 90 * fs);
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

test('steadyGain (sim.js) is never wrong: where it gives a constant, pbGainAt and pathGainAt equal it at every frame — envelopes ending at 0 dB and below 0 dB (the AD), fades, a STOP, a hold, noFadeOut', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 20 });
  await a.open();
  try {
    const { steadyGain, pbGainAt, pathGainAt } = a._gainHooks();
    const F = 2400, n = 10 * fs;
    const prog = (knots) => ({ fade: { fadeFrames: F, fadeInEndFrame: F, fadeOutStartFrame: n - F, endFrame: n }, envelope: knots ? { knots } : null, levelDbfsRms: { 0: -40 }, buffers: new Map([[0, new Float32Array(1)]]) });
    const pbs = [
      { program: prog(null), startFrame: 1000 },
      { program: prog([[F, -20], [F + 48000, 0]]), startFrame: 1000 },
      { program: prog([[F, -20], [F + 48000, -6]]), startFrame: 1000 },          // ends below 0 dB, before the fade-out (the AD's case)
      { program: prog([[F, -20], [F + 48000, 0]]), startFrame: 1000, stopFrame: 1000 + 5 * fs },
      { program: prog([[F, -20], [F + 48000, 0]]), startFrame: 1000, hold: { i: 3 * fs, g: 0.5 } },
      { program: prog(null), startFrame: 1000, noFadeOut: true },
    ];
    let constants = 0;
    for (const pb of pbs) for (let o = 0; o + 4096 <= n; o += 4096) for (const path of [false, true]) {
      const g = steadyGain(pb, o, 4096, path);
      if (g === null) continue;
      constants++;
      for (let i = o; i < o + 4096; i += 97) assert.equal((path ? pathGainAt : pbGainAt)(pb, i), g, `frame ${i}: steadyGain ${g} ≠ the per-sample gain`);
    }
    assert.ok(constants > 100, `the fast path is used (${constants} blocks)`);
    assert.equal(steadyGain(pbs[2], 4 * fs, 4096, false), null, 'an envelope ending at −6 dB: never the constant 1');
  } finally { await a.close(); }
});

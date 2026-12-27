// BUG-095 option (B) (team-lead, AD): the measurement plan is never materialised. The governor builds the layouts itself
// (period × sign per segment), checks them analytically, and the layout player worklet plays exactly them. Claims the AD
// checks, in Node:
//  - the player's process() output ≡ the governor's layout stream bit for bit, over a full plan (segment boundaries, the
//    preamble's phase wrap, a start that isn't quantum-aligned, the end frame), and ≡ the old materialised program
//    (buildProgram's buffers with the old preamble rule x[j] = b[(j − P) mod L]);
//  - outside [start, start + N) it writes zeros, and it stops by its own frame count (end + 10 ms) or an earlier stop;
//  - its frame clock is the capture worklet's (stale currentFrame stamps don't shift it);
//  - the governor builds the layouts from the plan (no caller data reaches the player), a caller-materialised buffer must
//    match them bit for bit, and the checked program carries the layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, programFromPlan } from '../../../src/engine/io/adapter.js';
import { buildProgram, planLayouts } from '../../../src/engine/stimulus.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { LayoutPlayerCore, fillLayout, renderLayout, prependLayout, freezeLayout } from '../../../src/engine/io/layout-player-core.js';

const fs = 48000, Q = 128;
const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
const CHANS = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
const governor = () => { const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'main' }]) }); return g; };
const bitsEqual = (a, b, what) => {
  assert.equal(a.length, b.length, `${what}: length`);
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length), y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) assert.fail(`${what}: sample ${i} differs (${a[i]} vs ${b[i]})`);
};
/** Run a player core quantum by quantum from frame f0 over nQ quanta → per channel the concatenated output. */
function runPlayer(core, f0, nQ, nOut, stamp = (f) => f) {
  const outs = Array.from({ length: nOut }, () => new Float32Array(nQ * Q));
  for (let q = 0; q < nQ; q++) {
    const o = [Array.from({ length: nOut }, () => new Float32Array(Q))];
    core.render(o, stamp(f0 + q * Q));
    for (let c = 0; c < nOut; c++) outs[c].set(o[0][c], q * Q);
  }
  return outs;
}

test('planLayouts ≡ buildProgram: every output\'s rendered layout is the materialised buffer, bit for bit', () => {
  const plan = buildPlan({ channels: CHANS, blocks: 2 });
  const full = buildProgram(plan), { layouts } = planLayouts(plan);
  for (const [out, b] of full.buffers) bitsEqual(renderLayout(layouts.get(out)), b, `out ${out}`);
});

test('the player\'s process() ≡ the governor\'s layout stream ≡ the old materialised program (preamble phase wrap, segment boundaries, unaligned start, end frame)', () => {
  const plan = buildPlan({ channels: CHANS, blocks: 1, levelDbfsRms: -40 });   // strictRamp: the governor puts a preamble in front
  const c = governor().check({ provenance: { kind: 'plan', plan } }, CTX);
  assert.ok(c.layouts && c.preambleFrames > 0, 'a checked layout program with a preamble');
  const P = c.preambleFrames, N = c.playFrames, full = buildProgram(plan), L = plan.periodSamples;
  assert.equal(N, P + full.playFrames);
  // the old #withRamp materialisation, written out independently: x[j] = b[(j − P) mod L] for j < P, then b
  const old = new Map([...full.buffers].map(([o, b]) => { const x = new Float32Array(N); x.set(b, P); for (let j = 0; j < P; j++) x[j] = b[(((j - P) % L) + L) % L]; return [o, x]; }));
  for (const [o, lay] of c.layouts) bitsEqual(renderLayout(lay), old.get(o), `out ${o}: layout stream vs the old materialisation`);
  const start = 5000 + 37, stopFrame = start + N + Math.round(0.01 * fs);   // not quantum-aligned
  const core = new LayoutPlayerCore({ startFrame: start, stopFrame, channels: [...c.layouts].map(([ch, layout]) => ({ ch, layout })) });
  const f0 = 4096, nQ = Math.ceil((stopFrame + 3 * Q - f0) / Q), outs = runPlayer(core, f0, nQ, 4);
  for (const [o, x] of old) {
    const y = outs[o];
    for (let i = 0; i < start - f0; i++) if (y[i] !== 0) assert.fail(`out ${o}: non-zero before the start (frame ${f0 + i})`);
    bitsEqual(y.subarray(start - f0, start - f0 + N), x, `out ${o}: played`);
    for (let i = start - f0 + N; i < y.length; i++) if (y[i] !== 0) assert.fail(`out ${o}: non-zero after the end (frame ${f0 + i})`);
  }
  for (let i = 0; i < outs[3].length; i++) if (outs[3][i] !== 0) assert.fail('an output that is not in the layout stays silent');
  assert.equal(core.render([[new Float32Array(Q)]], stopFrame), false, 'past its own stop frame it has nothing more to give');
});

test('self-bounded: an earlier stop gives zeros from that frame; a later stop never extends it; zeros before the start', () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }], blocks: 1 });
  const lay = freezeLayout(planLayouts(plan).layouts.get(0)), N = lay.frames, start = 1000;
  const core = new LayoutPlayerCore({ startFrame: start, stopFrame: start + N + 480, channels: [{ ch: 0, layout: lay }] });
  core.stopAt(start + N + 10 * fs);                                     // later: ignored
  assert.equal(core.stopFrame, start + N + 480);
  const cut = start + 3 * fs + 17;
  core.stopAt(cut);
  const nQ = Math.ceil((cut + 2 * Q) / Q), [y] = runPlayer(core, 0, nQ, 1);
  const ref = renderLayout(lay);
  for (let f = 0; f < y.length; f++) {
    const want = f < start || f >= cut ? 0 : ref[f - start];
    if (y[f] !== want) assert.fail(`frame ${f}: ${y[f]} vs ${want}`);
  }
  assert.throws(() => new LayoutPlayerCore({ startFrame: 0, stopFrame: 10, channels: [{ ch: 0, layout: { ...lay, segments: [{ start: 0, end: 5, gain: 1 }] } }] }), /malformed/);
});

test('the worklet: its clock is the capture\'s (stale currentFrame stamps don\'t shift the output), it posts ended once and returns false', async () => {
  let Proc = null; const posted = [];
  globalThis.AudioWorkletProcessor ??= class { constructor() { this.port = { onmessage: null, postMessage() {} }; } };
  globalThis.registerProcessor = (_n, cls) => { Proc = cls; };
  await import('../../../src/engine/io/layout-player-worklet.js');
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 2, role: 'Sub', kind: 'sub' }], blocks: 1 });
  const layouts = planLayouts(plan).layouts, N = planLayouts(plan).playFrames, start = 640 + 5;
  const opts = { processorOptions: { startFrame: start, stopFrame: start + N + 480, channels: [...layouts].map(([ch, l]) => ({ ch, layout: l })) } };
  const p = new Proc(opts); p.port = { postMessage: (m) => posted.push(m) };
  const nQ = Math.ceil((start + N + 480 + 4 * Q) / Q), outs = [new Float32Array(nQ * Q), new Float32Array(nQ * Q), new Float32Array(nQ * Q)];
  let alive = true, last = 0;
  for (let q = 0; q < nQ && alive; q++) {
    const f = q * Q;
    globalThis.currentFrame = q % 50 === 7 || q % 50 === 8 ? f - Q : f;   // BUG-123: a render batch carries the stamp before it
    const o = [[new Float32Array(Q), new Float32Array(Q), new Float32Array(Q)]];
    alive = p.process([], o); last = q;
    for (let c = 0; c < 3; c++) outs[c].set(o[0][c], f);
  }
  assert.equal(alive, false, 'returns false after its stop frame');
  assert.ok(last * Q >= start + N, 'ran to its end');
  assert.deepEqual(posted.filter((m) => m.type === 'ended').length, 1, 'ended once');
  for (const [ch, l] of layouts) bitsEqual(outs[ch].subarray(start, start + N), renderLayout(l), `ch ${ch}`);
  for (let i = 0; i < start; i++) assert.equal(outs[0][i], 0);
  for (let i = 0; i < outs[1].length; i++) if (outs[1][i] !== 0) assert.fail('channel 1 (not in the plan) silent');
});

test('the governor builds the layouts from the plan; a caller-materialised plan must match them bit for bit; the checked program carries them', () => {
  const plan = buildPlan({ channels: CHANS, blocks: 1, levelDbfsRms: -50 });
  const g = governor();
  const spec = g.check({ provenance: { kind: 'plan', plan } }, CTX);
  assert.ok(spec.layouts && spec.layouts.size === 3);
  const full = buildProgram(plan), P = spec.preambleFrames;            // strictRamp: 3 × −50 dBFS sum above the floor → a preamble
  for (const [o, b] of full.buffers) bitsEqual(spec.buffers.get(o).subarray(P), b, `checked buffers view after the preamble, out ${o}`);
  const caller = programFromPlan(plan);
  const ok = g.check(caller, CTX);
  for (const [o, lay] of ok.layouts) bitsEqual(renderLayout(lay).subarray(P), full.buffers.get(o), `legacy caller, out ${o}`);
  const bad = programFromPlan(plan); const b1 = Float32Array.from(bad.buffers.get(1)); b1[123456] = -b1[123456]; bad.buffers.set(1, b1);
  assert.throws(() => g.check(bad, CTX), (e) => e.code === 'provenance');
  // the layout objects in the checked program are the governor's (frozen), not the caller's
  for (const lay of ok.layouts.values()) { assert.ok(Object.isFrozen(lay) && Object.isFrozen(lay.segments)); }
});

test('fillLayout: extendBefore continues the first segment; prependLayout ≡ the layout with its own sequence in front', () => {
  const per = Float32Array.from({ length: 64 }, (_, i) => Math.fround(Math.sin(i * 0.37) * 0.3));
  const lay = freezeLayout({ period: per, phase: 5, frames: 300, segments: [{ start: 0, end: 128, gain: -1 }, { start: 128, end: 300, gain: 1 }] });
  const out = fillLayout(lay, -70, new Float32Array(400), { extendBefore: true });
  for (let j = 0; j < 400; j++) {
    const k = j - 70, g = k < 128 ? -1 : 1, want = k >= 300 ? 0 : g * per[(((k + 5) % 64) + 64) % 64];
    if (out[j] !== Math.fround(want)) assert.fail(`k ${k}: ${out[j]} vs ${want}`);
  }
  const pre = prependLayout(lay, 70), r = renderLayout(pre);
  for (let j = 0; j < 370; j++) assert.equal(r[j], out[j], `prepended frame ${j}`);
  const z = fillLayout(lay, -10, new Float32Array(20));
  for (let j = 0; j < 10; j++) assert.equal(z[j], 0, 'no extension by default');
});

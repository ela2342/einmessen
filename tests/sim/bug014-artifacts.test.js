// QE BUG-014 / A21 (AE ruling 2026-12-23): produce engine measurements of a simulated room whose decay outlasts the design's
// IR window (−20…+500 ms), so that Analyze (full period) and Design (windowed) legitimately differ. The Python side
// (tests/py/validation/test_bug014_like_for_like.py) then checks like-for-like: the same positions, averaged with the design IR
// window computed independently (rew-api oracle fr()/smooth()), against einmessen_design curves.measured ≤ 0.01 dB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildPlan } from '../../src/engine/plan.js';
import { buildProgram, timeline } from '../../src/engine/stimulus.js';
import { analyse } from '../../src/engine/analysis.js';
import { renderRoom, multipathIR, decayTail } from '../lib/sim-room.js';

const OUT = fileURLToPath(new URL('../reports/bug014/', import.meta.url));
const FS = 48000;
const CH = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }];

function roomIR(seed, delay, gain) {
  const n = Math.round(1.2 * FS);                               // RT60 0.8 s tail, truncated at 1.2 s (< L = 1.365 s)
  const h = new Float64Array(n);
  const d = multipathIR([[delay, gain], [delay + 0.0031 * FS, -0.4 * gain], [delay + 0.0087 * FS, 0.25 * gain]]);
  h.set(d);
  const tail = decayTail(n, Math.round(delay + 0.002 * FS), 0.8 * FS, 0.03 * gain, seed);
  for (let i = 0; i < n; i++) h[i] += tail[i];
  return h;
}

test('BUG-014 artifacts: 3 positions × L/R/Sub, long room tail, analysed by the engine', () => {
  mkdirSync(OUT, { recursive: true });
  const plan = buildPlan({ channels: CH }), tl = timeline(plan), prog = buildProgram(plan, { fadesInBuffer: true });
  const items = [];
  for (const [p, pos] of ['MLP', 'P2', 'P3'].entries()) {
    const irs = CH.map((c, i) => roomIR(100 + 10 * p + i, 480 + 17 * p + 30 * i, [1, 0.9, 1.2][i]));
    const stimuli = CH.map((c) => { const x = new Float64Array(tl.recFrames); x.set(prog.buffers.get(c.out), tl.preroll); return x; });
    let s = 0; const { clean } = renderRoom({ stimuli, irs, length: tl.recFrames });
    for (const v of clean) s += v * v;
    const { mic } = renderRoom({ stimuli, irs, length: tl.recFrames, noise: { rms: Math.sqrt(s / clean.length) * 1e-3, seed: 7 + p } });
    const r = analyse(mic, plan);
    assert.deepEqual(r.errors, []);
    for (const ch of r.channels) {
      const key = `${pos}_${ch.role}`;
      writeFileSync(OUT + key + '.f32', Buffer.from(ch.ir.buffer, ch.ir.byteOffset, ch.ir.byteLength));
      items.push({ key, position: pos, channel: ch.role, file: key + '.f32', t0: r.dShiftSamples / FS, n: ch.ir.length });
    }
  }
  writeFileSync(OUT + 'manifest.json', JSON.stringify({ sr: FS, items, note: 'engine Measurement IRs (uncalibrated), t0 = dShift/fs, timeRef 0' }, null, 1));
  assert.equal(items.length, 9);
});

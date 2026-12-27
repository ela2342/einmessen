// E5 (part): capture assembly (E-17), inline engine client, Node-importability of the engine modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CaptureAssembler } from '../../../src/engine/io/capture-assembler.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { SimRoom } from '../../../src/engine/io/sim-room.js';
import { validateMeasurement } from '../../../src/contracts/measurement.js';

test('E-17 capture assembler: chunks before start discarded, contiguous fill, gap/overlap → capture-gap, late start → capture-late', () => {
  const a = new CaptureAssembler(1000, 300);
  const chunk = (f, n) => Float32Array.from({ length: n }, (_, i) => f + i);
  a.push(872, chunk(872, 128));  // ends at 1000
  a.push(1000, chunk(1000, 128)); a.push(1128, chunk(1128, 128)); a.push(1256, chunk(1256, 128));
  assert.ok(a.done);
  const r = a.result();
  assert.equal(r.samples[0], 1000); assert.equal(r.samples[299], 1299);
  const b = new CaptureAssembler(1000, 300);
  b.push(900, chunk(900, 128));
  assert.throws(() => b.push(1100, chunk(1100, 128)), (e) => e.code === 'capture-gap');
  const c = new CaptureAssembler(1000, 300);
  c.push(900, chunk(900, 128));
  assert.throws(() => c.push(1000, chunk(1000, 128)), (e) => e.code === 'capture-gap' && /overlap/.test(e.message));
  const d = new CaptureAssembler(1000, 300);
  assert.throws(() => d.push(1010, chunk(1010, 128)), (e) => e.code === 'capture-late');   // D1: a late start is its own code
});

test('inline engine client: analyse → Measurement (status ok, absolute timing, refs)', async () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }] });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom({ channels: { 0: { delayMs: 10 }, 1: { delayMs: 11 } } }).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const client = createEngineClient({ mode: 'inline' });
  const progress = [];
  const m = await client.analyse(rec, plan, { meta: { positionId: 'MLP' }, onProgress: (p) => progress.push(p.pass) });
  assert.equal(m.status, 'ok');
  assert.equal(rec.length, tl.recFrames, 'caller recording untouched');
  assert.ok(Math.abs(m.channels[0].tPeakS - 0.010) < 1e-6 && Math.abs(m.channels[1].tPeakS - 0.011) < 1e-6);
  assert.equal(m.timeRefS, m.channels[0].tPeakS);
  assert.equal(m.channels[0].sigma2Raw.length, 65536 / 2 + 1);
  assert.ok(!('hRaw' in m.channels[0]) && !('rawLagSamples' in m.channels[0]));
  const v = validateMeasurement(m); assert.ok(v.ok, v.errors.join('\n'));
  assert.ok(progress.includes(0) && progress.includes('done'));
  // a clipped recording comes back analysed and flagged (audit set: kept, never refused)
  const loud = Float32Array.from(rec, (v) => v * 1000);
  const bad = await client.analyse(loud, plan);
  assert.equal(bad.status, 'ok'); assert.ok(bad.analysis.warnings.includes('input-clipping'));
  const vb = validateMeasurement(bad); assert.ok(vb.ok, vb.errors.join('\n'));
});

test('every module in src/engine and src/contracts imports in Node without DOM/WebAudio/Worker access', async () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../../src');
  const files = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith('.js')) files.push(p); } };
  walk(join(root, 'engine')); walk(join(root, 'contracts'));
  const browserOnly = new Set(['worker.js', 'capture-worklet.js', 'gate-worklet.js', 'layout-player-worklet.js']);   // entry files with top-level self/registerProcessor
  for (const f of files) {
    if (browserOnly.has(f.split('/').pop())) continue;
    await import(pathToFileURL(f).href);
  }
  assert.ok(files.length > 5);
});

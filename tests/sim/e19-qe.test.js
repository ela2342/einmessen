// QE engine-spec E-19 v1.27 (AE 2026-12-23): arrival by matched filter; refuse only if NO channel has a valid peak, with the
// new message; low broadband SNR (< 10 dB) is a warning 'low-mic-snr', the analysis continues. Pure Node, QE sim harness.
// TODO until worker-engine lands E-19 v1.27 (then drop the todo flag): today analyse() refuses at ≈ −3 dB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../src/engine/plan.js';
import { buildProgram, timeline } from '../../src/engine/stimulus.js';
import { analyse } from '../../src/engine/analysis.js';
import { renderRoom, fracDelayIR } from '../lib/sim-room.js';

const TODO = process.env.EINMESSEN_E19 ? false : 'E-19 v1.27 not landed yet (worker-engine)';
const CH = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }];
function record(plan, irs, room = {}) {
  const tl = timeline(plan), prog = buildProgram(plan, { fadesInBuffer: true });
  const stimuli = plan.channels.map((c, i) => { const x = new Float64Array(tl.recFrames); if (irs[i]) x.set(prog.buffers.get(c.out), tl.preroll); return x; });
  return renderRoom({ stimuli, irs: irs.map((h) => h ?? Float64Array.of(0)), length: tl.recFrames, ...room });
}
const analyseCode = (mic, plan) => { try { return { r: analyse(mic, plan) }; } catch (e) { return { code: e.code ?? e.name, message: e.message }; } };
const plan = buildPlan({ channels: CH }), irs = [fracDelayIR(480, 1), fracDelayIR(600, 0.8), fracDelayIR(641.76, 1.5)];
const clean = record(plan, irs);
let p = 0; for (const v of clean.clean) p += v * v;
const micRms = Math.sqrt(p / clean.clean.length);

test('E-19 v1.27: noise at −3, 0, +5, +10 dB re the mic → analysed with warning low-mic-snr; Q10 falls with the noise', { todo: TODO }, () => {
  let prevQ = Infinity;
  for (const db of [-3, 0, 5, 10]) {
    const mic = record(plan, irs, { noise: { rms: micRms * 10 ** (db / 20), seed: 31 + db } }).mic;
    const { r, code, message } = analyseCode(mic, plan);
    assert.ok(r, `noise ${db} dB: refused (${code}: ${message})`);
    const warns = [...(r.warnings || []), ...r.channels.flatMap((c) => c.warnings || [])].join(',');
    assert.match(warns, /low-mic-snr/, `noise ${db} dB: warnings ${warns}`);
    const q = Math.max(...r.channels.map((c) => c.quality?.q10Db ?? -Infinity));
    assert.ok(q <= prevQ + 1, `Q10 should not rise with more noise: ${q} after ${prevQ} (${db} dB)`);
    prevQ = q;
  }
});

test('E-19 v1.27: mic noise only (no stimulus reaches the mic) → refused with the new message', { todo: TODO }, () => {
  const mic = record(plan, [null, null, null], { noise: { rms: micRms, seed: 7 } }).mic;
  const { r, message } = analyseCode(mic, plan);
  assert.ok(!r, 'must refuse');
  assert.match(message, /No test signal found at the microphone: check the output routing, the mic and the input selection\./, message);
});

test('E-19 v1.27: one channel unrouted (plays into nothing) → that channel no-signal, the others analysed', { todo: TODO }, () => {
  const mic = record(plan, [irs[0], null, irs[2]], { noise: { rms: micRms * 10 ** (-30 / 20), seed: 9 } }).mic;
  const { r, code, message } = analyseCode(mic, plan);
  assert.ok(r, `refused: ${code} ${message}`);
  const ch = r.channels;
  assert.ok(/no-signal/.test(JSON.stringify(ch[1].quality ?? ch[1])) || ch[1].quality?.grade === 'no-signal', `channel 2: ${JSON.stringify(ch[1].quality)}`);
  for (const c of [ch[0], ch[2]]) assert.ok(c.quality && Number.isFinite(c.quality.q10Db) && c.quality.q10Db > 20, `analysed channel ${c.out}: ${JSON.stringify(c.quality)}`);
});

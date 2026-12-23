// QE engine-spec E-19 v1.27 (AE 2026-12-23): arrival by matched filter; refuse only if NO channel has a valid peak, with the
// new message; low broadband SNR (< 10 dB) is a warning 'low-mic-snr', the analysis continues. Pure Node, QE sim harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../src/engine/plan.js';
import { buildProgram, timeline } from '../../src/engine/stimulus.js';
import { analyse } from '../../src/engine/analysis.js';
import { renderRoom, fracDelayIR } from '../lib/sim-room.js';

const TODO = false;   // E-19 v1.27 / E-25 v1.29 landed (worker-engine); AE ruling for +5/+10 dB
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

const PPM = 8, epsPpm = (1 / (1 - PPM * 1e-6) - 1) * 1e6;               // the harness drift truth (as engine-acceptance S5a)
const REPORT = [];

test('E-19 v1.27 / E-25 v1.28: noise at −3, 0 dB re the mic → analysed with low-mic-snr, ε within ±0.5 ppm; Q10 never rises with more noise', { todo: TODO }, () => {
  let prevQ = Infinity;
  for (const db of [-3, 0]) {
    const mic = record(plan, irs, { ppm: PPM, noise: { rms: micRms * 10 ** (db / 20), seed: 31 + db } }).mic;
    const { r, code, message } = analyseCode(mic, plan);
    REPORT.push(`${db} dB: ${r ? `analysed, ε ${r.driftPpm.toFixed(3)} ppm (truth ${epsPpm.toFixed(3)}), Q10 ${Math.max(...r.channels.map((c) => c.quality?.q10Db ?? -Infinity)).toFixed(1)} dB, warnings ${[...(r.warnings || [])].join(',')}` : `refused ${code}: ${message}`}`);
    assert.ok(r, `noise ${db} dB: refused (${code}: ${message})`);
    const warns = [...(r.warnings || []), ...r.channels.flatMap((c) => c.warnings || [])].join(',');
    assert.match(warns, /low-mic-snr/, `noise ${db} dB: warnings ${warns}`);
    assert.ok(Math.abs(r.driftPpm - epsPpm) <= 0.5, `noise ${db} dB: ε ${r.driftPpm} vs ${epsPpm}`);
    const q = Math.max(...r.channels.map((c) => c.quality?.q10Db ?? -Infinity));
    assert.ok(q <= prevQ + 1, `Q10 should not rise with more noise: ${q} after ${prevQ} (${db} dB)`);
    prevQ = q;
  }
});

test('E-25 v1.29 (AE ruling): white noise +5 and +10 dB → refused no-valid-drift-channel (known limit ≈ 0 dB), never a wrong ε', { todo: TODO }, () => {
  for (const [db, seed] of [[5, 36], [10, 41], [10, 42], [10, 43]]) {
    const mic = record(plan, irs, { ppm: PPM, noise: { rms: micRms * 10 ** (db / 20), seed } }).mic;
    const { r, code, message } = analyseCode(mic, plan);
    REPORT.push(`+${db} dB seed ${seed}: ${r ? `analysed, ε ${r.driftPpm.toFixed(3)} ppm` : `refused ${code}: ${message}`}`);
    assert.ok(!r, `+${db} dB seed ${seed}: analysed with ε ${r && r.driftPpm} (expected a refusal)`);
    assert.equal(code, 'no-valid-drift-channel', `+${db} dB seed ${seed}: ${code} ${message}`);
  }
  console.log('E19/E25 REPORT\n' + REPORT.join('\n'));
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

test('E-25 information point (AE, no pass/fail): pink mic noise at +5 dB', { todo: TODO }, () => {
  const mic = record(plan, irs, { ppm: PPM, noise: { rms: micRms * 10 ** (5 / 20), seed: 55, color: 'pink' } }).mic;
  const { r, code, message } = analyseCode(mic, plan);
  console.log(`E-25 INFO pink +5 dB: ${r ? `analysed, ε ${r.driftPpm.toFixed(3)} ppm (truth ${epsPpm.toFixed(3)}), Q10 ${Math.max(...r.channels.map((c) => c.quality?.q10Db ?? -Infinity)).toFixed(1)} dB, warnings ${[...(r.warnings || [])].join(',')}` : `refused ${code}: ${message}`}`);
  if (r) assert.ok(Math.abs(r.driftPpm - epsPpm) <= 0.5, `if analysed, ε must be right: ${r.driftPpm}`);   // the only hard rule: never a wrong ε
});

test('E-25 v1.29 user text: "Too much noise to determine the clock drift …"', { todo: 'worker-engine: E-25 v1.29 text pending (AE 2026-12-23)' }, () => {
  const mic = record(plan, irs, { ppm: PPM, noise: { rms: micRms * 10 ** (10 / 20), seed: 41 } }).mic;
  const { message } = analyseCode(mic, plan);
  assert.equal(message, 'Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise.');
});

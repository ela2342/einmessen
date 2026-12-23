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

const E26 = 'E-26 v1.30 (σ_common > 0.1 → slip-detection-unreliable, no verdict) not implemented yet (worker-engine)';
const DRIFT_TEXT = 'Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise.';
function outcome(db, seed, color = 'white', slips) {
  const mic = record(plan, irs, { ppm: PPM, noise: { rms: micRms * 10 ** (db / 20), seed, color }, ...(slips ? { slips } : {}) }).mic;
  const { r, code, message } = analyseCode(mic, plan);
  return { r, code, message, line: `${color} +${db} dB seed ${seed}${slips ? ' + slip' : ''}: ${r ? `analysed, ε ${r.driftPpm.toFixed(3)} ppm, warnings ${[...(r.warnings || [])].join(',')}${r.analysis?.verification ? `, verification ${r.analysis.verification}` : ''}` : `refused ${code}: ${message}`}` };
}

test('E-25/E-26 v1.30 (AE): +5/+10 dB white and pink → analysed with ε ±0.5 ppm or refused no-valid-drift-channel; never clock-discontinuity on a slip-free stream, never a wrong ε', { todo: E26 }, () => {
  for (const color of ['white', 'pink']) for (const db of [5, 10]) for (const seed of [36, 41, 42, 43]) {
    const o = outcome(db, seed, color);
    REPORT.push(o.line);
    if (o.r) {
      assert.ok(Math.abs(o.r.driftPpm - epsPpm) <= 0.5, `${o.line}: wrong ε (truth ${epsPpm})`);
      const v = o.r.analysis?.verification ?? o.r.verification;      // D-047: if unverified, then only for this reason
      if (v === 'unverified') assert.match(String(o.r.analysis?.verificationReason ?? o.r.verificationReason ?? ''), /^slip-detection-unreliable/, o.line);
    }
    else {
      assert.notEqual(o.code, 'clock-discontinuity', `${o.line}: a false slip on a slip-free stream`);
      assert.equal(o.code, 'no-valid-drift-channel', o.line);
      assert.equal(o.message, DRIFT_TEXT, `${o.line}: user text`);
    }
  }
  console.log('E-25/E-26 REPORT\n' + REPORT.join('\n'));
});

test('E-26 v1.30: white +10 dB seed 41 (noisy lags) → no slip verdict, warning slip-detection-unreliable', { todo: E26 }, () => {
  const o = outcome(10, 41);
  assert.ok(o.r, o.line);
  assert.match([...(o.r.warnings || [])].join(','), /slip-detection-unreliable/, o.line);
});

const D047 = 'D-047 (E-26c): analysis.verification not implemented yet (worker-engine)';
test('E-26c / D-047: a REAL 1-sample slip at +5 dB → invalid (clock-discontinuity) OR verification "unverified" with reason slip-detection-unreliable:… — never "verified" with a hidden slip', { todo: D047 }, () => {
  const res = [];
  for (const seed of [36, 37, 38]) {
    const o = outcome(5, seed, 'white', [{ at: Math.round(0.6 * clean.mic.length), samples: 1 }]);
    res.push(o.line);
    if (o.r) {
      assert.equal(o.r.analysis?.verification ?? o.r.verification, 'unverified', `${o.line}: must not be verified`);
      assert.match(String(o.r.analysis?.verificationReason ?? o.r.verificationReason ?? ''), /^slip-detection-unreliable:/, o.line);
    } else assert.equal(o.code, 'clock-discontinuity', o.line);
  }
  console.log('E-26c SLIP REPORT\n' + res.join('\n'));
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


test('E-26 location (AE): a reported slip interval contains the injected slip time (21.5 s)', { todo: 'worker-engine: slip location as an interval (field name pending)' }, () => {
  const at = Math.round(0.6 * clean.mic.length), tSlip = at / 48000;
  for (const [db, seed] of [[-30, 3], [5, 36], [5, 37], [5, 38]]) {
    const o = outcome(db, seed, 'white', [{ at, samples: 1 }]);
    const iv = o.r ? null : (/between t = ([\d.]+) s and ([\d.]+) s/.exec(o.message) || []).slice(1).map(Number);
    if (o.r) { assert.equal(o.r.analysis?.verification ?? o.r.verification, 'unverified', o.line); continue; }
    assert.ok(iv && iv.length === 2 && iv[0] <= tSlip && tSlip <= iv[1], `${o.line}: interval ${iv} must contain ${tSlip.toFixed(2)} s`);
  }
});

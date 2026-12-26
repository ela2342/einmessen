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
const analyseCode = (mic, plan) => { try { return { r: analyse(mic, plan) }; } catch (e) { return { code: e.code ?? e.name, message: e.message, slipIntervalS: e.slipIntervalS ?? null }; } };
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
  const res = analyseCode(mic, plan), { r, code, message } = res;
  return { r, code, message, slipIntervalS: res.slipIntervalS, line: `${color} ${db > 0 ? "+" : ""}${db} dB seed ${seed}${slips ? ' + slip' : ''}: ${r ? `analysed, ε ${r.driftPpm.toFixed(3)} ppm, warnings ${[...(r.warnings || [])].join(',')}${r.verification ? `, verification ${r.verification}${r.verificationReasons?.length ? ` (${r.verificationReasons.join('; ')})` : ''}` : ''}` : `refused ${code}: ${message}`}` };
}

test('E-25/E-26 v1.30 (AE): +5/+10 dB white and pink → analysed with ε ±0.5 ppm or refused no-valid-drift-channel; never clock-discontinuity on a slip-free stream, never a wrong ε', () => {
  for (const color of ['white', 'pink']) for (const db of [5, 10]) for (const seed of [36, 41, 42, 43]) {
    const o = outcome(db, seed, color);
    REPORT.push(o.line);
    if (o.r) {
      assert.ok(Math.abs(o.r.driftPpm - epsPpm) <= 0.5, `${o.line}: wrong ε (truth ${epsPpm})`);
      // D-047: if unverified, then only for this reason; the engine result carries verification + verificationReasons[]
      if (o.r.verification === 'unverified') assert.ok((o.r.verificationReasons || []).length && o.r.verificationReasons.every((x) => /^slip-detection-unreliable/.test(x)), `${o.line}: reasons ${o.r.verificationReasons}`);
    }
    else {
      assert.notEqual(o.code, 'clock-discontinuity', `${o.line}: a false slip on a slip-free stream`);
      assert.equal(o.code, 'no-valid-drift-channel', o.line);
      assert.equal(o.message, DRIFT_TEXT, `${o.line}: user text`);
    }
  }
  console.log('E-25/E-26 REPORT\n' + REPORT.join('\n'));
});

test('E-26 v1.30/v1.31: white +10 dB seed 41 (noisy lags) → analysed, no slip verdict, warning slip-detection-unreliable, verification verified (hotfix-slip: a note only)', () => {
  const o = outcome(10, 41);
  assert.ok(o.r, o.line);
  assert.match([...(o.r.warnings || [])].join(','), /slip-detection-unreliable/, o.line);
  assert.equal(o.r.verification, 'verified', `${o.line}: an inconclusive slip test is a note only (hotfix-slip)`);
  assert.ok(!(o.r.verificationReasons || []).some((x) => /^slip-detection-unreliable/.test(x)), `${o.line}: no slip-detection-unreliable reason`);
  assert.ok(Math.abs(o.r.driftPpm - epsPpm) <= 0.5, `${o.line}: ε`);
});

const D047 = 'D-047 (E-26c): analysis.verification not implemented yet (worker-engine)';
test('E-26c: a REAL 1-sample slip at +5 dB → invalid (clock-discontinuity) OR analysed with the warning slip-detection-unreliable present — never a false ε (hotfix-slip: the warning is a note only)', () => {
  const res = [];
  for (const seed of [36, 37, 38]) {
    const o = outcome(5, seed, 'white', [{ at: Math.round(0.6 * clean.mic.length), samples: 1 }]);
    res.push(o.line);
    if (!o.r) { assert.equal(o.code, 'clock-discontinuity', o.line); continue; }
    assert.ok((o.r.warnings || []).includes('slip-detection-unreliable'), `${o.line}: the inconclusive slip test is flagged`);
    assert.ok(Math.abs(o.r.driftPpm - epsPpm) <= 0.5, `${o.line}: wrong ε`);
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


test('E-26 location (AE): err.slipIntervalS (recording time) contains the injected slip time, and the text says "between t = a s and b s"', () => {
  const rows = [];
  for (const frac of [0.3, 0.6]) for (const [db, seed] of [[-30, 3], [5, 36], [5, 37], [5, 38]]) {
    const at = Math.round(frac * clean.mic.length), tSlip = at / 48000;
    const o = outcome(db, seed, 'white', [{ at, samples: 1 }]);
    if (o.r) { rows.push(`${o.line}`); assert.ok((o.r.warnings || []).includes('slip-detection-unreliable'), `${o.line}: an analysed slipped take carries the warning`); continue; }
    assert.equal(o.code, 'clock-discontinuity', o.line);
    const iv = o.slipIntervalS;
    rows.push(`${db} dB seed ${seed}, slip ${tSlip.toFixed(2)} s → [${iv && iv.map((x) => x.toFixed(2))}] (${iv ? (iv[1] - iv[0]).toFixed(1) : '?'} s wide)`);
    const m = /between t = ([\d.]+) s and ([\d.]+) s/.exec(o.message);
    const ok = Array.isArray(iv) && iv.length === 2 && iv[0] <= tSlip && tSlip <= iv[1] && iv[1] - iv[0] <= 7 && m && Math.abs(+m[1] - iv[0]) < 0.006 && Math.abs(+m[2] - iv[1]) < 0.006;
    rows[rows.length - 1] += ok ? '  ok' : `  MISS (${/E-26b/.test(o.message) ? 'E-26b' : 'E-26'})`;
  }
  console.log('E-26 LOCATION\n' + rows.join('\n'));
  const miss = rows.filter((x) => /MISS/.test(x));
  assert.deepEqual(miss, [], 'every reported interval contains the injected slip');
});

const N_SLIPFREE = process.env.EINMESSEN_SOAK ? 50 : 10;   // 50 (≈ 100 s) on demand; 10 in the regular sim tier
test('E-26b v1.33 (AE): slip-free white streams at +5 dB (10; 50 with EINMESSEN_SOAK=1) → 0 × clock-discontinuity; analysed ε within ±0.5 ppm; unverified only for slip-detection-unreliable', () => {
  const tally = { verified: 0, unverified: 0, refusedDrift: 0 }, bad = [];
  for (let seed = 1000; seed < 1000 + N_SLIPFREE; seed++) {
    const o = outcome(5, seed);
    if (!o.r) {
      if (o.code === 'no-valid-drift-channel') { tally.refusedDrift++; continue; }
      bad.push(o.line); continue;
    }
    if (Math.abs(o.r.driftPpm - epsPpm) > 0.5) bad.push(`${o.line}: wrong ε`);
    if (o.r.verification === 'unverified') {
      tally.unverified++;
      if (!(o.r.verificationReasons || []).every((x) => /^slip-detection-unreliable/.test(x))) bad.push(`${o.line}: reasons`);
    } else tally.verified++;
  }
  console.log(`E-26b ${N_SLIPFREE} slip-free +5 dB: ${JSON.stringify(tally)}`);
  assert.deepEqual(bad, [], `false verdicts / wrong ε: ${bad.slice(0, 3).join(' | ')}`);
});

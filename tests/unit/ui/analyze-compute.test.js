// Analyze curves from a REAL engine measurement (sim adapter, inline client): finite, plausible, average/spread maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { channelCurves, spatialAverage, spreadAt, timeCurves, analyzeGrid, varWidthOct, smoothedPower } from '../../../src/ui/analyze/compute.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement && eng.display) && 'engine not available';

let M = null;
async function measurement() {
  if (M) return M;
  const g = new eng.SafetyGovernor({ policy: eng.STRICT_POLICY });
  const a = eng.createAdapter('sim', { governor: g, speed: 200 });
  const d = await a.listDevices(); await a.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id }); g.arm(a.deviceKey());
  const plan = eng.buildPlan({ blocks: 2, levelDbfsRms: -40, channels: [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }] });
  M = await eng.runMeasurement({ adapter: a, client: eng.createEngineClient({ mode: 'inline' }), plan });
  await a.close();
  return M;
}

test('variable smoothing widths', () => {
  assert.equal(varWidthOct(50), 1 / 24); assert.equal(varWidthOct(5000), 1 / 3);
  assert.ok(Math.abs(varWidthOct(600) - 1 / 6) < 1e-12);
  assert.ok(varWidthOct(300) > 1 / 24 && varWidthOct(300) < 1 / 6);
});

test('smoothing a flat power spectrum stays flat for every mode', { skip }, () => {
  const p = new Float64Array(32769).fill(2), f = analyzeGrid(eng.display, 20, 20000);
  for (const mode of ['none', '1/48', '1/6', 'var']) {
    const s = smoothedPower(eng.display, p, 48000 / 65536, f, mode);
    for (const v of s) assert.ok(Math.abs(v - 2) < 1e-9, mode);
  }
});

test('curves of a sim measurement: finite magnitude, SNR high in the band, GD finite, IR peak at its arrival', { skip, timeout: 60000 }, async () => {
  const m = await measurement();
  assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
  const fHz = analyzeGrid(eng.display, 20, 20000);
  for (const ch of m.channels) {
    const c = channelCurves(eng.display, m, ch, { fHz, smoothing: 'var' });
    const iMid = fHz.findIndex((f) => f >= (ch.kind === 'sub' ? 60 : 1000));
    assert.ok(Number.isFinite(c.magDb[iMid]), `${ch.role} mag finite`);
    assert.ok(c.snrDb[iMid] > 20, `${ch.role} SNR ${c.snrDb[iMid]}`);
    assert.ok(Math.abs(c.phaseDeg[iMid]) <= 180);
    const t = timeCurves(eng.display, m, ch);
    const ip = t.ir.reduce((b, v, i, a) => (Math.abs(v) > Math.abs(a[b]) ? i : b), 0);
    assert.ok(Math.abs(t.tMs[ip] - (ch.tPeakS - m.timeRefS) * 1000) < 0.1, `${ch.role} peak at arrival`);
    assert.equal(Math.max(...t.etcDb), 0);
  }
  // timing reference channel arrives at t = 0
  const ref = m.channels.find((c) => c.out === m.plan.timingRef.out);
  assert.ok(Math.abs(ref.tPeakS - m.timeRefS) < 1e-9);
});

test('calibration moves the magnitude by exactly −cal (A21 hook: +3 dB cal → −3 dB)', { skip, timeout: 60000 }, async () => {
  const m = await measurement();
  const fHz = analyzeGrid(eng.display, 20, 20000);
  const lines = Array.from({ length: 20 }, (_, i) => `${(10 * 2 ** (i * 0.6)).toFixed(3)} 3`).join('\n');
  const cal = eng.parseMicCal(`"Sens Factor =0dB"\n${lines}\n`, 'flat3.txt');
  const a = channelCurves(eng.display, m, m.channels[0], { fHz, smoothing: '1/6' });
  const b = channelCurves(eng.display, m, m.channels[0], { fHz, smoothing: '1/6', micCal: cal });
  for (let i = 0; i < fHz.length; i += 37) if (Number.isFinite(a.magDb[i])) assert.ok(Math.abs(b.magDb[i] - a.magDb[i] + 3) < 1e-9, `${fHz[i]}`);
  assert.deepEqual(Array.from(b.snrDb.slice(0, 50)), Array.from(a.snrDb.slice(0, 50)), 'SNR independent of the cal');
});

test('spatial average of P identical results = same magnitude, SNR + 10·log10(P); spread zero', () => {
  const magDb = Float64Array.from([-50, -60]), h2Sm = Float64Array.from([1e-5, 1e-6]), nbarSm = Float64Array.from([1e-8, 1e-8]);
  const c = { magDb, h2Sm, nbarSm };
  const avg = spatialAverage([c, c, c, c]);
  assert.ok(Math.abs(avg.magDb[0] + 50) < 1e-9);
  const single = 10 * Math.log10((1e-5 - 1e-8) / 1e-8);
  assert.ok(Math.abs(avg.snrDb[0] - (single + 10 * Math.log10(4))) < 1e-9);
  assert.deepEqual(spreadAt([c, c], 0), { min: -50, max: -50, sigma: 0, n: 2 });
});

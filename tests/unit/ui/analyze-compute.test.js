// Analyze curves from a REAL engine measurement (sim adapter, inline client): finite, plausible, average/spread maths.
import test from 'node:test';
import assert from 'node:assert/strict';
import { channelCurves, spatialAverage, spreadAt, timeCurves, analyzeGrid, varWidthOct, smoothedPower, computeAnalyze } from '../../../src/ui/analyze/compute.js';

let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement && eng.display) && 'engine not available';

let M = null;
async function measurement() {
  if (M) return M;
  const g = new eng.SafetyGovernor({ policy: eng.STRICT_POLICY });
  const a = eng.createAdapter('sim', { governor: g, speed: 200 });
  const chans = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }];
  const T = await import('../../../src/ui/state/topology.js');   // RT-1: arming always needs the topology (legacy: the equivalent one)
  const d = await a.listDevices(); await a.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  g.arm(a.deviceKey(), { topology: T.topologyFromChannels(chans.map((c) => ({ ...c, name: c.role, group: c.kind === 'sub' ? 'Sub' : 'Mains', trimDb: 0 })), 0) });
  const plan = eng.buildPlan({ blocks: 2, levelDbfsRms: -40, channels: chans.map((c) => ({ ...c, driverId: T.legacyDriverId(c) })) });
  const client = eng.createEngineClient({ mode: 'inline' });
  const lad = await eng.runLevelLadder({ adapter: a, client, channels: plan.channels });   // E-14b / WD-1: the run needs the ladder handle
  assert.ok(lad.ok, lad.message);
  // E-90: the run never goes above what the ladder confirmed
  const lvl = Math.min(-40, ...Object.values(lad.summary?.channels || {}).map((c) => c && c.confirmedDbfs).filter(Number.isFinite));
  const runPlan = lvl < -40 ? eng.buildPlan({ blocks: 2, levelDbfsRms: lvl, channels: chans.map((c) => ({ ...c, driverId: T.legacyDriverId(c) })) }) : plan;
  M = await eng.runMeasurement({ adapter: a, client, plan: runPlan, ladder: lad.handle });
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

test('BUG-011 / A21: a cal loaded AFTER measuring (measurement.micCalId = null) moves Analyze by exactly −3 dB', { skip, timeout: 60000 }, async () => {
  const m = { ...(await measurement()), id: 'M1', micCalId: null };
  const lines = Array.from({ length: 20 }, (_, i) => `${(10 * 2 ** (i * 0.6)).toFixed(3)} 3`).join('\n');
  const cal = { id: 'C3', ...eng.parseMicCal(`${lines}\n`, 'plus3.txt') };
  const args = { display: eng.display, ids: ['M1'], smoothing: '1/6', getMeasurement: async () => m, getMicCal: async (id) => (id === 'C3' ? cal : null) };
  const before = await computeAnalyze({ ...args, calId: null });
  const after = await computeAnalyze({ ...args, calId: 'C3' });
  assert.equal(before.records.M1.uncalibrated, true);
  assert.equal(after.records.M1.uncalibrated, false, 'label updates');
  const a = before.byRole['drv-1'].avg.magDb, b = after.byRole['drv-1'].avg.magDb;   // keyed by driverId (§11.2)
  for (let i = 0; i < a.length; i += 31) if (Number.isFinite(a[i])) assert.ok(Math.abs(b[i] - a[i] + 3) < 1e-6, `${before.fHz[i]} Hz: ${b[i] - a[i]}`);
});

test('UX A1: Var smoothing applies the variable width everywhere (at 300 Hz it equals a fixed varWidth(300) smoothing)', { skip }, () => {
  const n = 32769, df = 48000 / 65536, u = (() => { let a = 7; return () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }; })();
  const p = Float64Array.from({ length: n }, () => 0.5 + u());
  const fHz = Float64Array.from([60, 300, 600, 5000]);
  const v = smoothedPower(eng.display, p, df, fHz, 'var');
  for (let i = 0; i < fHz.length; i++) {
    const w = Math.round(varWidthOct(fHz[i]) * 96) / 96;
    const fixed = eng.display.smoothPower(p, df, Float64Array.from([fHz[i]]), { oct: w, minBins: 1, kMin: 1 })[0];
    assert.ok(Math.abs(v[i] - fixed) < 1e-12, `${fHz[i]} Hz`);
  }
  assert.ok(varWidthOct(300) > 1 / 12 && varWidthOct(300) < 1 / 6);
});

test('US-003: head-weighted average = cluster below the blend, all above, raised-cosine crossfade over one octave', async () => {
  const { headWeightedAverage } = await import('../../../src/ui/analyze/compute.js');
  const f = Float64Array.from([50, 100, 150, 212, 400, 1000]);
  const mk = (db) => ({ magDb: Float64Array.from(f, () => db) });
  const e = [{ curves: mk(0), isCluster: true }, { curves: mk(0), isCluster: true }, { curves: mk(-10), isCluster: false }];
  const r = headWeightedAverage(f, e, 150).magDb;
  assert.ok(Math.abs(r[0]) < 1e-9 && Math.abs(r[1]) < 1e-9, 'below 106 Hz: cluster only (0 dB)');
  const all = 10 * Math.log10((1 + 1 + 0.1) / 3);
  assert.ok(Math.abs(r[4] - all) < 1e-9 && Math.abs(r[5] - all) < 1e-9, 'above 212 Hz: all positions');
  assert.ok(r[2] < 0 && r[2] > all, 'crossfade at the blend frequency');
  assert.equal(headWeightedAverage(f, [{ curves: mk(0), isCluster: false }], 150), null, 'no cluster → none');
});

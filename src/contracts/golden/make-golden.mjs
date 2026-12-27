// Generates the golden contract fixtures (architecture A19) in this directory. Deterministic; no audio, no network.
//   nix shell nixpkgs#nodejs --command node src/contracts/golden/make-golden.mjs
// The fixtures are validated by tests/unit/engine/contracts.test.js (JS) and tests/py/unit (Python, worker-design).
// a21-cal-golden.json is NOT made here (worker-design's tests/py/unit/make_cal_golden.py, Python reference).

import { writeFileSync, readFileSync } from 'node:fs';
import { encodeGolden } from '../golden-codec.js';
import { buildPlan } from '../../engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../engine/stimulus.js';
import { SimRoom } from '../../engine/io/sim-room.js';
import { createEngineCore } from '../../engine/rpc-core.js';
import { parseMicCal } from '../../engine/cal.js';

const here = (n) => new URL(n, import.meta.url);
const write = (name, value) => {
  const text = JSON.stringify(encodeGolden(value), null, 1) + '\n';
  writeFileSync(here(name), text);
  console.log(`${name}: ${(text.length / 1024).toFixed(0)} kB`);
};
const CREATED = '2026-12-22T12:00:00.000Z';
const SIM_OUTPUT_LABEL = 'Sim output (16 ch)';   // §19: a neutral sim output label (metadata only)

// --- einmessen Measurement: 1 channel (L), engine sim room, analysed by the real engine core
{
  const plan = buildPlan({ channels: [{ out: 0, role: 'L', kind: 'main' }] });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom({ channels: { 0: { delayMs: 10, filters: [{ type: 'hp', fHz: 60 }] } }, noise: { rmsDbfs: -80, color: 'pink', seed: 1 } })
    .render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  const core = createEngineCore();
  const m = await core.ops.analyse(1, { recording: rec, plan, meta: {
    id: 'golden-m1', sessionId: 'golden-s1', positionId: 'MLP', createdAt: CREATED, source: 'sim', micCalId: 'golden-cal1',
    keepRecording: false, capDbfsRms: -35, policyKind: 'strict',
    capture: { inputLabel: 'sim mic', outputLabel: SIM_OUTPUT_LABEL, inputSettings: { echoCancellation: false, noiseSuppression: false,
      autoGainControl: false, sampleRate: 48000, channelCount: 1 }, baseLatencyS: 0, outputLatencyS: 0, browser: 'node', peakDbfs: -30, clipped: false },
  } }, () => {});
  m.analysis.engineVersion = 'golden';   // keep the fixture stable across engine versions
  write('measurement-einmessen.json', m);
}

// --- architecture §3.3a: a continuous take (plan.method 'cont', engine-spec §14): 1 output (L = Δ = 65536), 5 periods,
// the same sim room as above, analysed by the real engine core
{
  const { buildContPlan, contLayouts } = await import('../../engine/cont/stimulus.js');
  const { measurementPlanOfCont } = await import('../../engine/cont/take.js');
  const { renderLayout } = await import('../../engine/io/layout-player-core.js');
  const cp = buildContPlan({ channels: [{ out: 0, kind: 'main', levelDbfsRms: -35 }] });
  const plan = measurementPlanOfCont(cp, { roles: { 0: 'L' }, timingRefOut: 0, tPrerollS: 0.5 });
  const fs = 48000, P0 = Math.round(0.5 * fs), N = 7 * cp.L, F = Math.round(0.05 * fs);
  const x = renderLayout(contLayouts(cp, N).get(0));
  const prog = new Map([[0, x]]);
  const fadeAt = (i) => (i < F ? i / F : i >= N - F ? (N - 1 - i) / F : 1);
  const rec = new SimRoom({ channels: { 0: { delayMs: 10, filters: [{ type: 'hp', fHz: 60 }] } }, noise: { rmsDbfs: -80, color: 'pink', seed: 1 } })
    .render(prog, -P0, P0 + N + Math.round(0.2 * fs), fadeAt);
  const core = createEngineCore();
  const m = await core.ops.analyse(1, { recording: rec, plan, meta: {
    id: 'golden-m3', sessionId: 'golden-s1', positionId: 'MLP', createdAt: CREATED, source: 'sim', micCalId: 'golden-cal1',
    keepRecording: false, capDbfsRms: -35, policyKind: 'strict',
    capture: { inputLabel: 'sim mic', outputLabel: SIM_OUTPUT_LABEL, inputSettings: { echoCancellation: false, noiseSuppression: false,
      autoGainControl: false, sampleRate: 48000, channelCount: 1 }, baseLatencyS: 0, outputLatencyS: 0, browser: 'node', peakDbfs: -30, clipped: false },
  } }, () => {});
  m.analysis.engineVersion = 'golden';
  write('measurement-cont.json', m);
}

// --- REW import Measurement: 3 channels, short synthetic IRs (shape of npz_import output)
{
  const mk = (d, g) => { const ir = new Float32Array(4096); ir[d] = g; ir[d + 1] = g * 0.3; return ir; };
  write('measurement-rew-import.json', {
    schemaVersion: 1, id: 'golden-m2', sessionId: 'golden-s1', positionId: 'P2', createdAt: CREATED, source: 'rew-import',
    status: 'ok', sampleRate: 48000, plan: null, analysis: null, capture: null, micCalId: 'golden-cal1', timeRefS: 0,
    recording: null,
    channels: [['L', 0, 'main', 100], ['R', 1, 'main', 104], ['Sub', 2, 'sub', 140]].map(([role, out, kind, d]) => ({
      out, role, kind, ir: mk(d, 0.5), t0S: -1.0 + out * 1e-3, sigma2Raw: null, ambientNoiseRaw: null, blocks: 0, quality: null })),
  });
}

// --- DesignParams per preset (values from src/design/presets.json, the only defaults table)
{
  const presets = JSON.parse(readFileSync(here('../../design/presets.json'), 'utf8'));
  for (const name of ['dj', 'dj-lowlatency', 'live']) {
    const p = { ...presets[name], name: `example-${name}`, measurementIds: ['golden-m1', 'golden-m2'], micCalId: 'golden-cal1' };   // §19: neutral name
    write(`design-params-${name}.json`, p);
  }
}

// --- DesignResult: small synthetic (8-point grid, 64-tap filters)
{
  const presets = JSON.parse(readFileSync(here('../../design/presets.json'), 'utf8'));
  const params = { ...presets.dj, name: 'example-dj', measurementIds: ['golden-m1', 'golden-m2'], micCalId: 'golden-cal1', measurementOverrides: { 'golden-m2': { useUnverified: true } } };
  const n = 8, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** i);
  const curve = (v) => new Float32Array(n).fill(v);
  const taps = (k) => { const t = new Float32Array(64); t[k] = 0.5; return t; };
  write('design-result.json', {
    schemaVersion: 1, designVersion: 'golden', params, createdAt: CREATED, runtimeMs: 1, positions: ['MLP', 'P2'],
    micCal: { id: 'golden-cal1', sha256: 'f'.repeat(64), orientation: 0 },
    grid: { f },
    filters: [['L', 0], ['R', 1], ['Sub', 2]].map(([role, out]) => ({ out, role, taps: taps(10), sampleRate: 48000,
      preDelaySamples: 10, extraDelaySamples: 0, lengthSamples: 64 })),
    latencyMs: { L: 10 / 48, R: 10 / 48, Sub: 10 / 48 }, latencyMaxMs: 10 / 48,
    alignment: { subDelaySamples: 39, subDelayMs: 39 / 48, polarity: -1, lossDb: -1, worstDb: -3, lossNoAlignDb: -6,
                 scan: { delayMs: Float32Array.of(-1, 0, 1), lossDb: Float32Array.of(-2, -1, -2), lossDbInverted: Float32Array.of(-3, -3, -3) } },
    level: { targetLevelDb: -12.415, perChannelDb: { L: -12.4, R: -12.4, Sub: -12.4 }, dipsHz: { L: [], R: [], Sub: [[40, 45]] } },
    makeupDb: 3.5, splOffsetDb: null, validFromHz: { L: 20, R: 20, Sub: 20 },
    checks: { maxGainDb: { L: -0.01, R: -0.02, Sub: -0.01 }, maxGainAtHz: { L: 1000, R: 1000, Sub: 50 },
              maxGainDbFloat32: { L: -0.01, R: -0.02, Sub: -0.01 }, maxGainDb10to20k: { L: -0.01, R: -0.02, Sub: -0.01 },
              cutOnlyTrimDb: 0, cutOnlyPass: true,
              firErrorDb: { L: 0.01, R: 0.01, Sub: 0.05 }, firErrorDeg: { L: 0.1, R: 0.1, Sub: 1 }, truncationDb: { L: -80, R: -80, Sub: -60 } },
    preRinging: null,
    curves: { measured: { L: curve(0), R: curve(0), Sub: curve(0) }, measuredPerPosition: { L: { MLP: curve(0) } },
              target: curve(0), correction: { L: curve(-1) }, rolloffModel: curve(0),
              filterMagDb: { L: curve(-1) }, filterPhaseDeg: { L: curve(0) }, filterGroupDelayMs: { L: curve(0.2) },
              predicted: null, predictedAverage: null, predictedMinusTarget: null, systemGroupDelayMedianMs: curve(1) },
    warnings: ['design-uses-unverified-take'],
    unverifiedTakes: { used: [{ measurementId: 'golden-m2', positionId: 'P2', reasons: ['single-block'] }], excluded: [] },   // D-047
    overrides: [], inputOverrides: [],                                                                                         // D-064 (§16.3)
  });
}

// --- MicCal and Session
{
  const text = '"Sens Factor =-2.000dB, AGain =20dB, SERNO: 0000000"\n' +   // §19: synthetic header values
    Array.from({ length: 12 }, (_, i) => `${(10 * 2 ** i).toFixed(1)}\t${(Math.sin(i) * 0.5).toFixed(4)}`).join('\n') + '\n';
  const c = parseMicCal(text, 'golden-cal.txt');
  const { createHash } = await import('node:crypto');
  write('mic-cal.json', { id: 'golden-cal1', name: c.name, serial: c.serial, sensFactorDb: c.sensFactorDb, f: c.f, db: c.db,
    filename: 'golden-cal.txt', text, sha256: createHash('sha256').update(text, 'utf8').digest('hex') });
  write('session.json', {
    schemaVersion: 1, id: 'golden-s1', name: 'Golden venue', createdAt: CREATED, updatedAt: CREATED, appVersion: 'golden',
    setup: { adapterKind: 'sim', outputLabel: SIM_OUTPUT_LABEL, inputLabel: 'sim mic', sampleRate: 48000,
      channels: [
        { out: 0, role: 'L', kind: 'main', name: 'Left', group: 'Mains', chainGainDb: null, trimDb: 0 },
        { out: 1, role: 'R', kind: 'main', name: 'Right', group: 'Mains', chainGainDb: null, trimDb: 0 },
        { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', group: 'sub', chainGainDb: null, trimDb: -3 }],
      levelDbfsRms: -35, timingRefOut: 0, micCalId: 'golden-cal1', micOrientation: 0, blocks: 3 },
    safety: null, roomNoise: null,
    positions: [
      { id: 'MLP', label: 'MLP', order: 0, weight: 1, bassCluster: true, isMlp: true, excluded: false, patternSlot: null, note: '' },
      { id: 'P2', label: 'P2', order: 1, weight: 1, bassCluster: false, isMlp: false, excluded: false, patternSlot: null, note: '' }],
    measurementIds: ['golden-m1', 'golden-m2'], designIds: [], activeDesignId: null,
  });
}

// The A8 reference topology is a hand-kept test fixture under tests/fixtures/, not
// generated here: src/ holds no rig data (CLAUDE.md, BUG-079).
// --- Topology: a GENERIC 2.1 example (architecture §19, BUG-079): two full-range mains over a shared sub, crossover
// 120 Hz, sub protection 30 Hz — arbitrary shape values, no real rig's. Same ids in every golden that refers to it.
export const EXAMPLE_TOPOLOGY = {
  inputs: [{ id: 'in-L', name: 'L', refDriver: 'drv-1' }, { id: 'in-R', name: 'R', refDriver: 'drv-2' }],
  drivers: [
    { id: 'drv-1', name: 'Left', out: 0, way: 'full', protectionHpHz: null, band: { low: 'xo-1', high: null }, trimDb: 0, group: 'Mains' },
    { id: 'drv-2', name: 'Right', out: 1, way: 'full', protectionHpHz: null, band: { low: 'xo-1', high: null }, trimDb: 0, group: 'Mains' },
    { id: 'drv-3', name: 'Sub', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp-1', high: 'xo-1' }, trimDb: 0, group: 'Sub' }],
  edges: [
    { id: 'xo-1', kind: 'crossover', fcHz: 120, type: 'lr', order: 4, phase: 'zero' },
    { id: 'hp-1', kind: 'protect-hp', fcHz: 30, type: 'lr', order: 8, phase: 'zero' }],
  routes: [
    { input: 'in-L', driver: 'drv-1', gainDb: 0 }, { input: 'in-R', driver: 'drv-2', gainDb: 0 },
    { input: 'in-L', driver: 'drv-3', gainDb: 0 }, { input: 'in-R', driver: 'drv-3', gainDb: 0 }],
  timingRefDriver: 'drv-1',
};
write('topology-example.json', EXAMPLE_TOPOLOGY);

// --- PredictResult (US-012, architecture §13.5): one per source
{
  const n = 8, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** i), curve = (v) => new Float32Array(n).fill(v);
  const base = { schemaVersion: 1, positionId: 'MLP', designVersion: 'golden', grid: { f },
                 micCal: { id: 'golden-cal1', sha256: 'f'.repeat(64), orientation: 0 } };
  write('predict-result-position.json', { ...base, source: 'position', measurementId: 'golden-m1',
    inputs: { 'in-L': { magDb6: curve(-1), magDb3: curve(-1) }, 'in-R': { magDb6: curve(-1.2), magDb3: curve(-1.2) } },
    drivers: { 'drv-1': { magDb3: curve(-2) }, 'drv-2': { magDb3: curve(-2) }, 'drv-3': { magDb3: curve(-6) } },
    timing: { 'in-L': { tPeakS: 0.0105, edges: [{ edge: 'xo-1', fcHz: 120, gdXoMinusRefMs: 0.4 }] } }, notes: [] });
  write('predict-result-average.json', { ...base, source: 'average', measurementId: null,
    inputs: { 'in-L': { magDb6: curve(-1), magDb3: curve(-1) } }, drivers: null, timing: null,
    notes: [{ code: 'average-no-take', text: 'No design-input take at this position: deviations below 300 Hz are expected.' }] });
}

// --- PredictionMask (US-024 live monitor, architecture §13.5; worker-design's predictionMask): the example topology's ids
{
  const n = 8, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** i), curve = (v) => new Float32Array(n).fill(v);
  const excluded = [{ loHz: 60, hiHz: 70, reason: 'design-dip:drv-3' }, { loHz: 18, hiHz: 30, reason: 'position-null' }];
  write('prediction-mask.json', { schemaVersion: 1, designVersion: 'golden', positionId: 'P1', measurementId: 'golden-m1', atMeasuredPosition: true,
    grid: { f },
    average: { bandHz: [35, 12000], statusBandHz: [35, 12000], excluded, predictedDb: curve(-1) },
    inputs: { 'in-L': { bandHz: [35, 12000], excluded, predictedDb: curve(-1) }, 'in-R': { bandHz: [35, 12000], excluded: [], predictedDb: curve(-1.2) } },
    notes: [] });
}

// --- VerifyComparison (US-012, architecture §13.5)
{
  const n = 8, f = Float32Array.from({ length: n }, (_, i) => 20 * 2 ** i), curve = (v) => new Float32Array(n).fill(v);
  write('verify-comparison.json', { schemaVersion: 1, positionId: 'MLP', verifyMeasurementId: 'golden-v1', designMeasurementId: 'golden-m1',
    source: 'position', grid: { f },
    inputs: { 'in-L': { bandHz: [40, 16000], levelOffsetDb: -0.3, verifiedDb3: curve(-1.1), predictedDb3: curve(-1), deviationDb3: curve(-0.1),
      used: Float32Array.of(0, 1, 1, 1, 1, 1, 1, 1), excluded: [{ loHz: 18, hiHz: 30, reason: 'position-null' }, { loHz: 60, hiHz: 70, reason: 'design-dip:drv-3' }],
      maxAbsDeviationDb: 0.4, toleranceDb: 1.5, pass: true,
      timing: [{ edge: 'xo-1', fcHz: 120, deltaGdMs: 0.2, toleranceMs: 1, withinTolerance: true, polarity: 1, polarityCorrelation: 0.93, polarityOk: true, informational: true, referenceHz: [1000, 4000] }] } },
    micCal: { id: 'golden-cal1', sha256: 'f'.repeat(64), orientation: 0 },
    notes: [{ code: 'timing-informational', text: 'Timing is informational.' }] });
}

// E0 contracts: golden fixtures decode and validate (A19); validators reject contract violations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { encodeGolden, decodeGolden } from '../../../src/contracts/golden-codec.js';
import { validateMeasurement, MEASUREMENT_CODES } from '../../../src/contracts/measurement.js';
import { validateDesignParams, validateDesignResult } from '../../../src/contracts/design.js';
import { validateSession, validateMicCal, ID_REFERENCES } from '../../../src/contracts/session.js';

const load = (n) => decodeGolden(JSON.parse(readFileSync(new URL(`../../../src/contracts/golden/${n}`, import.meta.url), 'utf8')));
const ok = (v) => assert.ok(v.ok, v.errors.join('\n'));
const bad = (v, re) => { assert.ok(!v.ok, 'expected a validation error'); assert.ok(v.errors.some((e) => re.test(e)), v.errors.join('\n')); };

test('golden codec round-trips Float32/Float64 bit-exactly', () => {
  const v = { a: Float32Array.of(1.5, -0, 3.4028234663852886e38, 1e-45), b: Float64Array.of(Math.PI, -1e-300), n: [1, { c: Float32Array.of(2) }] };
  const back = decodeGolden(JSON.parse(JSON.stringify(encodeGolden(v))));
  assert.deepEqual(new Uint8Array(back.a.buffer), new Uint8Array(v.a.buffer));
  assert.deepEqual(new Uint8Array(back.b.buffer), new Uint8Array(v.b.buffer));
  assert.ok(back.n[1].c instanceof Float32Array);
  assert.throws(() => encodeGolden({ x: NaN }));
});

test('A19 golden fixtures validate', () => {
  ok(validateMeasurement(load('measurement-einmessen.json'), { requireIds: true }));
  ok(validateMeasurement(load('measurement-cont.json'), { requireIds: true }));   // architecture §3.3a: a continuous take (plan.method 'cont')
  ok(validateMeasurement(load('measurement-rew-import.json'), { requireIds: true }));
  for (const p of ['dj', 'dj-lowlatency', 'live']) ok(validateDesignParams(load(`design-params-${p}.json`)));
  ok(validateDesignResult(load('design-result.json')));
  ok(validateSession(load('session.json')));
  ok(validateMicCal(load('mic-cal.json')));
});

test('measurement: forbidden calibration/legacy fields, timing, codes', () => {
  const m = load('measurement-einmessen.json');
  bad(validateMeasurement({ ...m, channels: [{ ...m.channels[0], hRaw: new Float32Array(4) }] }), /hRaw/);
  bad(validateMeasurement({ ...m, cal: { applied: true } }), /cal/);
  bad(validateMeasurement({ ...m, timeRefS: null }), /timeRefS/);
  bad(validateMeasurement({ ...m, channels: [{ ...m.channels[0], t0S: Float32Array.of(0) }] }), /t0S/);
  bad(validateMeasurement({ ...m, analysis: { ...m.analysis, warnings: ['made-up'] } }), /unknown code/);
  bad(validateMeasurement({ ...m, plan: { ...m.plan, hadamardRows: [0] } }), /row 0/);
  bad(validateMeasurement({ ...m, plan: { ...m.plan, levelDbfsRms: -20 } }), /levelDbfsRms/);
  bad(validateMeasurement({ ...m, channels: [{ ...m.channels[0], ir: new Float32Array(100) }] }), /length 65536/);
  bad(validateMeasurement({ ...m, id: null }, { requireIds: true }), /^id/);
  assert.ok('clock-discontinuity' in MEASUREMENT_CODES && 'arrival-ambiguous' in MEASUREMENT_CODES);
});

test('design result: cutOnlyPass must agree with maxGainDb (D-002); micCal null needs allowUncalibrated', () => {
  const r = load('design-result.json');
  bad(validateDesignResult({ ...r, checks: { ...r.checks, maxGainDb: { L: 0.001, R: -1, Sub: -1 } } }), /cutOnlyPass/);
  bad(validateDesignResult({ ...r, micCal: null }), /allowUncalibrated/);
  bad(validateDesignResult({ ...r, curves: { ...r.curves, target: new Float32Array(3) } }), /curves.target/);
  ok(validateDesignResult({ ...r, diagnostics: { tapsFloat64Sha256: { L: 'a'.repeat(64) }, dipMask: { L: new Uint8Array(8) },
    levelMask: { L: new Uint8Array(8) }, makeupRawDb: 3.2, tapsFloat64: { L: new Float64Array(64) }, extra: 'x' } }));
  bad(validateDesignResult({ ...r, diagnostics: { dipMask: { L: [1, 0] } } }), /diagnostics.dipMask.L/);
  bad(validateDesignResult({ ...r, _internal: {} }), /_internal/);
});

test('session: exactly one MLP, trim range; ID_REFERENCES covers the architecture §6 list', () => {
  const s = load('session.json');
  bad(validateSession({ ...s, positions: s.positions.map((p) => ({ ...p, isMlp: true })) }), /isMlp/);
  bad(validateSession({ ...s, setup: { ...s.setup, channels: [{ ...s.setup.channels[0], trimDb: 3 }] } }), /trimDb/);
  assert.deepEqual(Object.keys(ID_REFERENCES), ['session', 'measurements', 'designs', 'micCals', 'profiles', 'traces', 'exports']);   // §14 traces, §13.4 exports
  assert.ok(ID_REFERENCES.designs.includes('result.micCal.id'));
  assert.ok(ID_REFERENCES.session.includes('setup.micCalId'));
});

test('PredictResult (§13.5): golden fixtures validate; average has no drivers/timing; curve lengths; Measurement.kind verify', async () => {
  const { validatePredictResult } = await import('../../../src/contracts/design.js');
  const pos = load('predict-result-position.json'), avg = load('predict-result-average.json');
  ok(validatePredictResult(pos)); ok(validatePredictResult(avg));
  bad(validatePredictResult({ ...avg, drivers: pos.drivers }), /drivers/);
  bad(validatePredictResult({ ...avg, timing: {} }), /timing/);
  bad(validatePredictResult({ ...pos, inputs: { x: { magDb6: new Float32Array(3), magDb3: pos.inputs['in-L'].magDb3 } } }), /length 8/);
  bad(validatePredictResult({ ...pos, inputs: {} }), /at least one/);
  bad(validatePredictResult({ ...pos, micCal: { ...pos.micCal, orientation: 45 } }), /orientation/);
  bad(validatePredictResult({ ...pos, notes: [{ code: 1 }] }), /notes/);
  const m = load('measurement-einmessen.json');
  // kind must match plan.kind (a design-plan measurement can't claim to be a verify run); verify runs: see the §13.5 test
  bad(validateMeasurement({ ...m, kind: 'verify', verify: { designId: 'd1', designFingerprint: 'abc' } }), /plan\.kind/);
  bad(validateMeasurement({ ...m, plan: { ...m.plan, kind: 'verify' }, kind: 'verify' }), /verify/);
  bad(validateMeasurement({ ...m, verify: { designId: 'd1', designFingerprint: 'abc' } }), /verify/);
});

test('§13.5 verify: plan inputId required; ChannelResult inputId/driverId; VerifyComparison golden + rules; PredictResult timing per input', async () => {
  const { validateVerifyComparison, validatePredictResult } = await import('../../../src/contracts/design.js');
  const { buildPlan } = await import('../../../src/engine/plan.js');
  assert.throws(() => buildPlan({ kind: 'verify', channels: [{ out: 0, role: 'L' }] }), (e) => e.code === 'verify-input');
  const vp = buildPlan({ kind: 'verify', channels: [{ out: 0, role: 'L', inputId: 'in-L' }, { out: 1, role: 'R', inputId: 'in-R' }] });
  assert.equal(vp.kind, 'verify'); assert.equal(vp.channels[1].inputId, 'in-R');
  const dp = buildPlan({ channels: [{ out: 0, role: 'L', driverId: 'drv-tops-l' }] });
  assert.ok(!('kind' in dp) && dp.channels[0].driverId === 'drv-tops-l');
  const { toMeasurement } = await import('../../../src/engine/result.js');
  const fake = { engineVersion: 'x', warnings: [], errors: [], dEnvSamples: 0, dShiftSamples: 0, ambientDbfs: -90, peakDbfs: -20, driftPpm: 0,
    residualDriftPpm: 0, driftIterations: 0, driftPerChannel: [], stimulus: [], spareRows: [], kLo: 22, kHi: 28672,
    channels: vp.channels.map((c) => ({ out: c.out, role: c.role, kind: 'main', row: c.row, ir: new Float32Array(65536), sigma2: new Float64Array(32769),
      ambientNoise: new Float64Array(32769), noiseSource: 'blocks', peakIdx: 100, onsetIdx: 90, polarity: 1, polarityConfidence: 1,
      lagPerBlockSamples: new Float32Array(3), quality: { usefulBandHz: [150, 12000], q10Db: 40, q50Db: 45, coverage: 1, irPeakToNoiseDb: 60, grade: 'good' } })) };
  const m = toMeasurement({ result: fake, error: null, plan: vp, recording: null, meta: { verify: { designId: 'd1', designFingerprint: 'fp' } } });
  assert.equal(m.kind, 'verify'); assert.equal(m.channels[0].inputId, 'in-L'); assert.equal(m.channels[0].driverId, null);
  ok(validateMeasurement(m));
  bad(validateMeasurement({ ...m, channels: [{ ...m.channels[0], driverId: 'x' }, m.channels[1]] }), /driverId/);
  const v = load('verify-comparison.json');
  ok(validateVerifyComparison(v));
  const inL = v.inputs['in-L'];
  bad(validateVerifyComparison({ ...v, inputs: { 'in-L': { ...inL, used: Float32Array.of(0, 2, 1, 1, 1, 1, 1, 1) } } }), /0 or 1/);
  bad(validateVerifyComparison({ ...v, inputs: { 'in-L': { ...inL, excluded: [{ loHz: 1, hiHz: 2, reason: 'guess' }] } } }), /reason/);
  bad(validateVerifyComparison({ ...v, inputs: { 'in-L': { ...inL, timing: [{ ...inL.timing[0], polarity: 0 }] } } }), /polarity/);
  ok(validateVerifyComparison({ ...v, inputs: { 'in-L': { ...inL, timing: [{ ...inL.timing[0], polarity: null }] } } }));
  bad(validateVerifyComparison({ ...v, inputs: { 'in-L': { ...inL, timing: [{ ...inL.timing[0], referenceHz: [4000, 1000] }] } } }), /referenceHz/);
  const pos = load('predict-result-position.json');
  ok(validatePredictResult(pos));
  bad(validatePredictResult({ ...pos, timing: { 'in-L': { tPeakS: 'x', edges: [] } } }), /tPeakS/);
});

test('BUG-081 / D-065: rig fields optional in DesignParams, checked when present; full-range-default code', async () => {
  const { DESIGN_CODES } = await import('../../../src/contracts/design.js');
  const p = load('design-params-dj.json');
  assert.ok(!('channels' in p) && !('fcHz' in p.crossover) && !('fcHz' in p.subHighpass) && !('bandHz' in p.alignment));
  ok(validateDesignParams(p));                                           // the rig-free preset
  ok(validateDesignParams({ ...p, channels: [{ out: 0, role: 'L', kind: 'main' }], crossover: { ...p.crossover, fcHz: 200, order: 4, type: 'lr' },
    subHighpass: { ...p.subHighpass, fcHz: 22, order: 8 }, alignment: { ...p.alignment, bandHz: [90, 400] } }));   // stored legacy params
  bad(validateDesignParams({ ...p, crossover: { ...p.crossover, fcHz: 'x' } }), /crossover.fcHz/);
  bad(validateDesignParams({ ...p, alignment: { ...p.alignment, bandHz: [400, 90] } }), /alignment.bandHz/);
  bad(validateDesignParams({ ...p, channels: [{ out: 0, role: 'Sub', kind: 'sub' }] }), /at least one main/);
  ok(validateDesignParams({ ...p, correction: { ...p.correction, bandsHz: { 'drv-1': [150, 12000] } } }));
  bad(validateDesignParams({ ...p, correction: { ...p.correction, bandsHz: { 'drv-1': [12000, 150] } } }), /correction.bandsHz.drv-1/);
  bad(validateDesignParams({ ...p, correction: { ...p.correction, bandsHz: { main: 'x' } } }), /correction.bandsHz.main/);
  bad(validateDesignParams({ ...p, level: { ...p.level, bandsHz: { sub: [180, 32] } } }), /level.bandsHz.sub/);
  bad(validateDesignParams({ ...p, crossover: { ...p.crossover, order: 0 } }), /crossover.order/);
  bad(validateDesignParams({ ...p, subHighpass: { ...p.subHighpass, order: 2.5 } }), /subHighpass.order/);
  assert.ok('full-range-default' in DESIGN_CODES);
  assert.ok('makeup-implausible' in DESIGN_CODES);                       // F-87a
});

test('F-89 alignment.manual in DesignParams; DESIGN_CODES', async () => {
  const { DESIGN_CODES } = await import('../../../src/contracts/design.js');
  const p = load('design-params-dj.json');
  ok(validateDesignParams({ ...p, alignment: { ...p.alignment, manual: { 'drv-sub': { delaySamples: 39, polarity: -1 } } } }));
  bad(validateDesignParams({ ...p, alignment: { ...p.alignment, manual: { 'drv-sub': { delaySamples: 3.5, polarity: -1 } } } }), /delaySamples/);
  bad(validateDesignParams({ ...p, alignment: { ...p.alignment, manual: { 'drv-sub': { delaySamples: 3, polarity: 0 } } } }), /polarity/);
  assert.ok('alignment-manual' in DESIGN_CODES && 'alignment-band-empty' in DESIGN_CODES);
  for (const k of ['invalid-takes-excluded', 'phase-correction-not-applicable', 'take-invalid']) assert.ok(k in DESIGN_CODES, k);   // worker-design 2026-12-24
  // architect §11.2: level.excludeFromTarget (params) / level.excludedFromTarget (result)
  assert.ok('exclude-unknown-driver' in DESIGN_CODES);
  ok(validateDesignParams({ ...p, level: { ...p.level, excludeFromTarget: ['drv-sub'] } }));
  ok(validateDesignParams({ ...p, level: { ...p.level, excludeFromTarget: [] } }));
  bad(validateDesignParams({ ...p, level: { ...p.level, excludeFromTarget: 'drv-sub' } }), /excludeFromTarget/);
  bad(validateDesignParams({ ...p, level: { ...p.level, excludeFromTarget: ['a', 'a'] } }), /duplicate/);
  bad(validateDesignParams({ ...p, level: { ...p.level, excludeFromTarget: [3] } }), /excludeFromTarget\[0\]/);
  const r = load('design-result.json');
  ok(validateDesignResult({ ...r, level: { excludedFromTarget: ['drv-sub'] } }));
  bad(validateDesignResult({ ...r, level: { excludedFromTarget: [] } }), /non-empty/);
});

test('validateSession: additive optional setup fields (architecture §11.2) — outputNames, identify, levelLadder, programmeInput; no schema bump', async () => {
  const { validateSession } = await import('../../../src/contracts/session.js');
  const { decodeGolden } = await import('../../../src/contracts/golden-codec.js');
  const { readFileSync } = await import('node:fs');
  const s = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/session.json', import.meta.url), 'utf8')));
  const ok = (extra) => validateSession({ ...s, setup: { ...s.setup, ...extra } });
  const at = '2026-12-23T10:00:00.000Z';
  const good = { outputNames: { 0: 'Amp 1 A', 2: 'Sub amp' }, identify: { 'drv-sub': { result: 'expected', at } }, programmeInput: { deviceLabel: 'Example Interface 16ch', channels: [2, 3] },
                 levelLadder: { at, sampleRate: 48000, deviceKey: 'k', invalidatedBy: null, channels: { 0: { kind: 'main', trimDb: 0, stimulusHpHz: null, refLevelDbfs: -62.1, ambientDbfs: -95, steps: [] } } } };
  assert.ok(ok(good).ok, JSON.stringify(ok(good).errors));
  assert.ok(ok({ outputNames: null, identify: null, levelLadder: null, programmeInput: null }).ok);
  for (const [bad, why] of [[{ outputNames: { x: 'a' } }, 'key'], [{ outputNames: { 0: 'x'.repeat(65) } }, 'length'], [{ identify: { d: { result: 'maybe', at } } }, 'result'],
    [{ identify: { d: { result: 'other', at: 'yesterday' } } }, 'at'], [{ levelLadder: { at, channels: { 0: { refLevelDbfs: 'loud' } } } }, 'ref'], [{ levelLadder: { channels: {} } }, 'no at'],
    [{ levelLadder: { at, sampleRate: 22050, channels: {} } }, 'rate']])
    assert.ok(!ok(bad).ok, why);
});

test('index.js exports requiredStimulusHpHz (the UI never mirrors E-03b)', async () => {
  const e = await import('../../../src/engine/index.js');
  assert.equal(typeof e.requiredStimulusHpHz, 'function');
});

test('PredictionMask (US-024, architecture §13.5): the golden validates; reasons, bands, statusBandHz and the position rules are checked', async () => {
  const { validatePredictionMask } = await import('../../../src/contracts/design.js');
  const g = load('prediction-mask.json');
  ok(validatePredictionMask(g));
  bad(validatePredictionMask({ ...g, average: { ...g.average, excluded: [{ loHz: 10, hiHz: 20, reason: 'guess' }] } }), /reason/);
  bad(validatePredictionMask({ ...g, average: { ...g.average, excluded: [{ loHz: 30, hiHz: 20, reason: 'position-null' }] } }), /loHz > hiHz/);
  bad(validatePredictionMask({ ...g, average: { ...g.average, statusBandHz: [200, 12000] } }), /statusBandHz/);   // at a measured position = bandHz
  ok(validatePredictionMask({ ...g, atMeasuredPosition: false, measurementId: null, average: { ...g.average, statusBandHz: [200, 12000] } }));
  bad(validatePredictionMask({ ...g, atMeasuredPosition: false, measurementId: null, average: { ...g.average, statusBandHz: [20, 12000] } }), /inside/);
  bad(validatePredictionMask({ ...g, atMeasuredPosition: true, measurementId: null }), /atMeasuredPosition/);
  bad(validatePredictionMask({ ...g, inputs: {} }), /at least one/);
  bad(validatePredictionMask({ ...g, inputs: { 'in-L': { ...g.inputs['in-L'], predictedDb: new Float32Array(3) } } }), /predictedDb/);
  ok(validatePredictionMask({ ...g, inputs: { 'in-L': { ...g.inputs['in-L'], excluded: [{ loHz: 50, hiHz: 80, reason: 'stimulus-hp:drv-1' }] } } }));
});

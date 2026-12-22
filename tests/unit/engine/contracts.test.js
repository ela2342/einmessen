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
  assert.deepEqual(Object.keys(ID_REFERENCES), ['session', 'measurements', 'designs', 'micCals', 'profiles']);
  assert.ok(ID_REFERENCES.designs.includes('result.micCal.id'));
  assert.ok(ID_REFERENCES.session.includes('setup.micCalId'));
});

// US-023: the sent spectrum model (engine data faked).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sentCurve, SENT_TEXT } from '../../../src/ui/services/sent.js';

const spec = (out, lv, db, hpHz = null) => ({ fHz: Float32Array.from([100, 1000]), dbfs: Float32Array.from(db), levelDbfsRms: lv, out, hpHz });

test('sentCurve: shifts by the level playing now, power-sums the outputs, one output on request', () => {
  const per = { 0: spec(0, -35, [-50, -50]), 2: spec(2, -35, [-40, -60], 100) };
  assert.equal(sentCurve(per, null), null);
  assert.equal(sentCurve(per, {}), null, 'nothing playing');
  const ramp = sentCurve(per, { 0: -45 });   // only out 0 plays, 10 dB under its declared level (ramp)
  assert.deepEqual(Array.from(ramp.dbfs, (v) => Math.round(v * 10) / 10), [-60, -60]);
  const both = sentCurve(per, { 0: -35, 2: -35 });
  assert.ok(Math.abs(both.dbfs[0] - 10 * Math.log10(10 ** -5 + 10 ** -4)) < 1e-4);
  assert.equal(both.hpHz, 100);
  assert.deepEqual(sentCurve(per, { 0: -35, 2: -35 }, { only: 2 }).outs, [2]);
  assert.equal(SENT_TEXT.nothing, 'Nothing is being sent right now.');
});

test('sentSpectraFor: a measurement plan via planFor, pink per output otherwise; nothing when silent', async () => {
  const { sentSpectraFor } = await import('../../../src/ui/services/sent.js');
  const calls = [];
  const eng = { stimulusBandSpectrum: (src) => { calls.push(src.kind || 'plan'); return src.kind === 'pink' ? { [src.out]: { out: src.out } } : { 0: {}, 1: {} }; },
    pinkProgram: (o) => ({ kind: 'pink', ...o }) };
  assert.equal(sentSpectraFor(null, eng), null);
  assert.equal(sentSpectraFor({ playing: false }, eng), null);
  assert.deepEqual(Object.keys(sentSpectraFor({ playing: true, kind: 'plan', outs: [0, 1] }, eng, { planFor: () => ({ periodSamples: 1 }) })), ['0', '1']);
  const pink = sentSpectraFor({ playing: true, kind: 'pink-set', outs: [0, 2], levelDbfsRms: { 0: -40, 2: -45 }, stimulusHpHz: { 0: null, 2: 100 } }, eng);
  assert.deepEqual(Object.keys(pink), ['0', '2']);
  assert.deepEqual(calls, ['plan', 'pink', 'pink']);
});

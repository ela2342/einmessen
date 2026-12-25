// E6: cal parser (E-40, U5) + display applyCal (E-41, D-016) + A21 golden (JS side, vs worker-design's Python reference).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMicCal, calDbAt, sha256Hex, decodeCalBytes } from '../../../src/engine/cal.js';
import { applyCal } from '../../../src/engine/display.js';
import { rfft } from '../../../src/engine/dsp/fft.js';

const golden = JSON.parse(readFileSync(new URL('../../../src/contracts/golden/a21-cal-golden.json', import.meta.url), 'utf8'));
const TOL = golden.tolDb;

test('A21 golden: parser reproduces f/db of every golden cal file', () => {
  for (const [name, c] of Object.entries(golden.cals)) {
    const m = parseMicCal(c.text, `${name}.txt`);
    assert.deepEqual(Array.from(m.f), c.f, `${name} f`);
    assert.deepEqual(Array.from(m.db), c.db, `${name} db`);
  }
  const u = parseMicCal(golden.cals['synthetic-mic'].text);   // BUG-079 §19: synthetic header values
  assert.equal(u.sensFactorDb, -2); assert.equal(u.againDb, 20); assert.equal(u.serial, '0000000');
});

test('A21 golden: calDbAt (log2-linear, held edges) = Python within 0.001 dB', () => {
  const { freqsHz, calDb } = golden.interpolation;
  for (const [name, ref] of Object.entries(calDb)) {
    const m = parseMicCal(golden.cals[name].text);
    let worst = 0;
    freqsHz.forEach((f, i) => { worst = Math.max(worst, Math.abs(calDbAt(m, f) - ref[i])); });
    assert.ok(worst <= TOL, `${name}: max |Δ| ${worst} dB`);
  }
});

test('A21 golden: display applyCal on the golden IR = Python within 0.001 dB; +3 dB cal → exactly −3 dB', () => {
  const g = golden.measurement, ir = Float32Array.from(g.ir), X = rfft(ir, g.nfft);
  const re = Float64Array.from(g.bins, (k) => X.re[k]), im = Float64Array.from(g.bins, (k) => X.im[k]);
  const raw = Float64Array.from(re, (r, i) => 10 * Math.log10(r * r + im[i] * im[i]));
  raw.forEach((v, i) => assert.ok(Math.abs(v - g.rawDb[i]) <= TOL, `raw dB at bin ${g.bins[i]}`));
  for (const [name, ref] of Object.entries(g.calDb)) {
    const m = parseMicCal(golden.cals[name].text);
    const c = applyCal({ re, im }, g.freqsHz, m);
    let worst = 0;
    for (let i = 0; i < ref.length; i++) worst = Math.max(worst, Math.abs(10 * Math.log10(c.re[i] ** 2 + c.im[i] ** 2) - ref[i]));
    assert.ok(worst <= TOL, `${name}: max |Δ| ${worst} dB`);
    const d = applyCal({ db: raw }, g.freqsHz, m);
    for (let i = 0; i < ref.length; i++) assert.ok(Math.abs(d.db[i] - ref[i]) <= TOL);
  }
  const p3 = parseMicCal(golden.cals.plus3.text);
  const c = applyCal({ db: raw }, g.freqsHz, p3);
  c.db.forEach((v, i) => assert.ok(Math.abs(v - raw[i] + 3) <= 1e-9, 'exactly −3 dB'));
});

test('U5 parser: separators, comments, phase column, errors, latin-1', () => {
  const rows = Array.from({ length: 12 }, (_, i) => [10 * 2 ** i, (i % 3) - 1]);
  const tab = '"Sens Factor =-1.0dB, SERNO: 123"\n* comment\n# also\n' + rows.map(([f, d]) => `${f}\t${d}\t12.5`).join('\n');
  const m = parseMicCal(tab, 'x.txt');
  assert.equal(m.f.length, 12); assert.ok(m.notes.some((n) => /phase/.test(n)));
  const comma = rows.map(([f, d]) => `${f},${d}`).join('\r\n');
  assert.deepEqual(Array.from(parseMicCal(comma).db), rows.map((r) => r[1]));
  assert.throws(() => parseMicCal(rows.slice(0, 5).map(([f, d]) => `${f} ${d}`).join('\n')), (e) => e.code === 'cal-too-few-points');
  const bad = [...rows]; bad[5] = [bad[4][0], 0];
  assert.throws(() => parseMicCal(bad.map(([f, d]) => `${f} ${d}`).join('\n')), (e) => e.code === 'cal-not-increasing');
  const latin = new Uint8Array([...'"M\xfcller"\n'].map((ch) => ch.charCodeAt(0)).concat([...rows.map(([f, d]) => `${f} ${d}`).join('\n')].map((ch) => ch.charCodeAt(0))));
  assert.equal(parseMicCal(decodeCalBytes(latin)).f.length, 12);
  // held outside the range
  assert.equal(calDbAt(m, 1), rows[0][1]); assert.equal(calDbAt(m, 1e6), rows[11][1]);
});

test('sha256Hex is lowercase hex of the text', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

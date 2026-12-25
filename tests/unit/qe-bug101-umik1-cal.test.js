// QE, BUG-101 decision (team lead via AE, 2026-12-25): a cal file WITHOUT "AGain" in its header gets the assumed 18 dB gain,
// exactly what REW does with it, and the UI says it's assumed. Pinned on a real UMIK-1 file used unchanged
// (tests/fixtures/mic/7161942.txt, versioned D-030; no AGain line) and on a synthetic UMIK-2-style header with AGain 18.
// Names per E-80 v1.116 (AE). REW reference for that UMIK-1 file: −28.3677 dBFS at 94 dB SPL (Sens Factor −1.378 dB at the nominal −26.9897 dBFS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMicCal, calDbAt, splCalibration, SPL_SINE_REF_DB, SPL_REF_DB } from '../../src/engine/cal.js';

const REW_SENS_DBFS = -28.3677, TOL = 0.001;
// offsetDb = 3.01 − cal(1 kHz) + K, K = 94 − S  →  S = 94 − (offsetDb − 3.01 + cal(1 kHz))
// E-80 v1.116 (AE): the assumption marker is the INFO code 'gain-assumed-18' (looked up in infos and warnings)
const notes = (r) => [...(r.warnings || []), ...(r.infos || r.info || [])].map((w) => String(w.code ?? w));
const sensOf = (cal, r) => SPL_REF_DB - (r.offsetDb - SPL_SINE_REF_DB + calDbAt(cal, 1000));

test('BUG-101: a real UMIK-1 cal without AGain (unchanged file) → assumed 18 dB, sensitivity = REW −28.3677 dBFS ± 0.001', () => {
  const text = readFileSync(new URL('../fixtures/mic/7161942.txt', import.meta.url), 'utf8');
  assert.doesNotMatch(text.split('\n')[0], /AGain/i, 'fixture precondition: the header has no AGain');
  const cal = parseMicCal(text, '7161942.txt');
  const r = splCalibration(cal);
  assert.equal(r.status, 'provisional', `a missing AGain must not drop dB SPL: assumed 18 dB → 'provisional' (status ${r.status})`);
  assert.ok(Number.isFinite(r.offsetDb), `offsetDb finite (got ${r.offsetDb})`);
  assert.equal(r.gainDb, 18, 'the assumed gain is 18 dB');
  const s = sensOf(cal, r);
  assert.ok(Math.abs(s - REW_SENS_DBFS) <= TOL, `sensitivity ${s.toFixed(4)} dBFS vs REW ${REW_SENS_DBFS}`);
  assert.ok(notes(r).includes('gain-assumed-18'), `the info 'gain-assumed-18' (the UI says it's assumed); got ${JSON.stringify(notes(r))}`);
});

test('BUG-101: the same cal with "AGain =18dB" in the header gives the same sensitivity (no assumption note needed)', () => {
  const text = readFileSync(new URL('../fixtures/mic/7161942.txt', import.meta.url), 'utf8')
    .replace(/^"Sens Factor =(-?[\d.]+)dB,/, '"Sens Factor =$1dB, AGain =18dB,');
  assert.match(text.split('\n')[0], /AGain =18dB/);
  const cal = parseMicCal(text, 'synthetic-again18.txt');
  const r = splCalibration(cal);
  assert.equal(r.status, 'provisional');
  assert.equal(r.gainDb, 18);
  assert.ok(Math.abs(sensOf(cal, r) - REW_SENS_DBFS) <= TOL, `sensitivity ${sensOf(cal, r).toFixed(4)} dBFS`);
  assert.ok(!notes(r).includes('gain-assumed-18'), `no 'gain-assumed-18' when the header states the gain; got ${JSON.stringify(notes(r))}`);
});

test('BUG-101: "AGain =0dB" → provisional-gain, sensitivity −46.3677 dBFS ± 0.001 (display only; SPL targets refused elsewhere)', () => {
  const text = readFileSync(new URL('../fixtures/mic/7161942.txt', import.meta.url), 'utf8')
    .replace(/^"Sens Factor =(-?[\d.]+)dB,/, '"Sens Factor =$1dB, AGain =0dB,');
  const cal = parseMicCal(text, 'synthetic-again0.txt');
  const r = splCalibration(cal);
  assert.equal(r.status, 'provisional-gain');
  assert.equal(r.gainDb, 0);
  assert.ok(Math.abs(sensOf(cal, r) - (REW_SENS_DBFS - 18)) <= TOL, `sensitivity ${sensOf(cal, r).toFixed(4)} dBFS`);
  assert.ok(!notes(r).includes('gain-assumed-18'));
});

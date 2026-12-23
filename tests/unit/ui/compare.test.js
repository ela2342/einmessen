// Compare takes (U6, design-spec F-115): alignment, per-band rules, arrival rule, verdicts. Fake display: an "ir" is a
// function f → dB, so the spectra are exact and the rules are tested at their boundaries.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareTakes, previousTakeId, bandCentres, F115, verdictText, arrivalText, alignText, UNVERIFIED_NOTE } from '../../../src/ui/analyze/compare.js';

const fs = 48000, N = 65536;
const display = { irToTf(ir, t0, nfft, sr) {
  const n = nfft / 2 + 1, re = new Float64Array(n), im = new Float64Array(n), df = sr / nfft;
  for (let k = 0; k < n; k++) re[k] = Math.pow(10, ir.fn(k * df) / 20);
  return { re, im, df };
} };
const ir = (fn) => Object.assign({ length: N }, { fn });
const flat = () => 0;
const take = (id, take, chans, extra = {}) => ({ id, take, positionId: 'P1', status: 'ok', sampleRate: fs, createdAt: `2026-12-23T1${take}:00:00Z`,
  plan: { timingRef: { out: 0 } }, channels: chans, ...extra });
const ch = (out, kind, fn, tPeakS = 0.01, more = {}) => ({ out, kind, role: kind === 'sub' ? 'Sub' : `M${out}`, driverId: `d${out}`, ir: ir(fn), tPeakS, ...more });
const range = (c) => (c.kind === 'sub' ? [30, 250] : [150, 12000]);

test('identical takes: Still fits, offset 0', () => {
  const a = take('a', 1, [ch(0, 'main', flat), ch(2, 'sub', flat, 0.012)]), b = take('b', 2, [ch(0, 'main', flat), ch(2, 'sub', flat, 0.012)]);
  const r = compareTakes(display, b, a, { rangeFor: range });
  assert.equal(r.verdict.kind, 'fits'); assert.ok(Math.abs(r.offsetDb) < 1e-9);
  assert.ok(r.drivers[0].high.length > 5 && r.drivers[1].low.length > 5);
});

test('a pure level shift (+4 dB everywhere) is aligned away: level-only, no redesign', () => {
  const a = take('a', 1, [ch(0, 'main', flat), ch(2, 'sub', flat)]), b = take('b', 2, [ch(0, 'main', () => 4), ch(2, 'sub', () => 4)]);
  const r = compareTakes(display, b, a, { rangeFor: range });
  assert.ok(Math.abs(r.offsetDb - 4) < 1e-6); assert.equal(r.levelShift, true); assert.equal(r.verdict.kind, 'level-only');
});

test('bass: one 1/6-oct band > 3 dB is normal; two adjacent ones fire', () => {
  const bump = (f0, w) => (f) => (Math.abs(Math.log2(f / f0)) < w ? 3.5 : 0);
  const a = take('a', 1, [ch(0, 'main', flat), ch(2, 'sub', flat)]);
  const one = compareTakes(display, take('b', 2, [ch(0, 'main', flat), ch(2, 'sub', bump(1000 * 2 ** (-20 / 6), 1 / 24))]), a, { rangeFor: range });
  assert.equal(one.verdict.kind, 'fits', JSON.stringify(one.drivers[1].low.filter((b) => b.over)));
  const two = compareTakes(display, take('b', 2, [ch(0, 'main', flat), ch(2, 'sub', bump(1000 * 2 ** (-20.5 / 6), 1 / 6))]), a, { rangeFor: range });
  assert.equal(two.verdict.kind, 'redesign'); assert.equal(two.verdict.reasons[0].code, 'low'); assert.ok(two.verdict.reasons[0].bandsHz.length >= 2);
});

test('above 300 Hz: > 1.5 dB in one 1/3-oct band fires, 1.4 dB does not', () => {
  const at = (dB) => (f) => (Math.abs(Math.log2(f / 4000)) < 1 / 6 ? dB : 0);
  const a = take('a', 1, [ch(0, 'main', flat)]);
  assert.equal(compareTakes(display, take('b', 2, [ch(0, 'main', at(1.4))]), a, { rangeFor: range }).verdict.kind, 'fits');
  const r = compareTakes(display, take('b', 2, [ch(0, 'main', at(1.6))]), a, { rangeFor: range });
  assert.equal(r.verdict.kind, 'redesign'); assert.deepEqual(r.verdict.reasons.map((x) => x.code), ['high']);
  // outside the correction range: not counted
  const out = compareTakes(display, take('b', 2, [ch(0, 'main', at(1.6))]), a, { rangeFor: () => [150, 2500] });
  assert.equal(out.verdict.kind, 'fits');
});

test('sub arrival vs the timing-reference main: > 0.25 ms fires; both moving together does not', () => {
  const a = take('a', 1, [ch(0, 'main', flat, 0.010), ch(2, 'sub', flat, 0.012)]);
  assert.equal(compareTakes(display, take('b', 2, [ch(0, 'main', flat, 0.010), ch(2, 'sub', flat, 0.0122)]), a, { rangeFor: range }).verdict.kind, 'fits');
  const r = compareTakes(display, take('b', 2, [ch(0, 'main', flat, 0.010), ch(2, 'sub', flat, 0.0123)]), a, { rangeFor: range });
  assert.equal(r.verdict.kind, 'redesign'); assert.equal(r.verdict.reasons[0].code, 'arrival'); assert.ok(Math.abs(r.verdict.reasons[0].dMs - 0.3) < 1e-6);
  assert.equal(compareTakes(display, take('b', 2, [ch(0, 'main', flat, 0.011), ch(2, 'sub', flat, 0.013)]), a, { rangeFor: range }).verdict.kind, 'fits');
});

test('valid band (stimulus HP) and useful band limit the compared bands', () => {
  const a = take('a', 1, [ch(0, 'main', flat, 0.01, { validFromHz: 67 })]);
  const lowBump = (f) => (f < 140 ? 10 : 0);
  const r = compareTakes(display, take('b', 2, [ch(0, 'main', lowBump, 0.01, { quality: { usefulBandHz: [150, 9000] } })]), a, { rangeFor: () => null });
  assert.equal(r.drivers[0].rangeSource, 'valid-band'); assert.equal(r.drivers[0].rangeHz[0], 150); assert.equal(r.drivers[0].rangeHz[1], 9000);
  assert.equal(r.verdict.kind, 'fits');
});

test('previousTakeId: the newest ok take older than the active one', () => {
  const ms = { a: { id: 'a', positionId: 'P1', take: 1, status: 'ok' }, b: { id: 'b', positionId: 'P1', take: 2, status: 'aborted' },
    c: { id: 'c', positionId: 'P1', take: 3, status: 'ok' }, d: { id: 'd', positionId: 'P2', take: 1, status: 'ok' } };
  assert.equal(previousTakeId(ms, 'P1', 'c'), 'a'); assert.equal(previousTakeId(ms, 'P1', 'a'), 'c'); assert.equal(previousTakeId(ms, 'P2', 'd'), null);
});

test('band centres: 1/6 oct below 300 Hz, 1/3 oct 300 Hz–10 kHz', () => {
  const lo = bandCentres(1 / 6, 30, F115.splitHz), hi = bandCentres(1 / 3, F115.splitHz, F115.topHz);
  assert.ok(lo.every((f) => f >= 30 && f < 300)); assert.ok(Math.abs(hi[0] - 315) < 1) ; assert.ok(hi[hi.length - 1] < 10000);
});

test('verdict texts (ux-spec v1.58 §10.3.2)', () => {
  const a = take('a', 1, [ch(0, 'main', flat, 0.010), ch(2, 'sub', flat, 0.012)]);
  const r = compareTakes(display, take('b', 2, [ch(0, 'main', flat, 0.010), ch(2, 'sub', flat, 0.0123)]), a, { rangeFor: range });
  assert.equal(verdictText(r, { pos: 'P1' }).text, 'Redesign recommended: sub timing changed by +0.30 ms (limit 0.25 ms). Something in the room or setup changed. Re-measure the other positions too, then let the design recompute.');
  assert.equal(arrivalText(r.arrivals[0]), 'Sub vs mains arrival: +2.00 ms → +2.30 ms (change +0.30 ms, limit 0.25 ms)');
  const l = compareTakes(display, take('b', 2, [ch(0, 'main', () => -2), ch(2, 'sub', () => -2, 0.012)]), a, { rangeFor: range });
  assert.equal(verdictText(l).text, 'Level shift only (−2.0 dB): a gain in the chain changed. Check faders and amplifiers; this alone is no reason to redesign.');
  assert.equal(alignText(l), 'Previous take shifted −2.0 dB so both have the same median level 500 Hz–2 kHz.');
  assert.equal(verdictText(compareTakes(display, a, a, { rangeFor: range }), { pos: 'P1' }).text, "Still fits: no difference beyond the limits at P1. The filters very likely still fit (other seats aren't re-checked).");
  const hi = compareTakes(display, take('b', 2, [ch(0, 'main', (f) => (Math.abs(Math.log2(f / 4000)) < 1 / 6 ? -1.6 : 0)), ch(2, 'sub', flat, 0.012)]), a, { rangeFor: range });
  const v = verdictText(hi, { name: (k, role) => role, unverified: true });
  assert.match(v.text, /^Redesign recommended: M0 −1\.\d dB at 4 kHz \(limit 1\.5 dB above 300 Hz\)\./); assert.equal(v.note, UNVERIFIED_NOTE);
  const miss = compareTakes(display, take('b', 2, [ch(0, 'main', flat)]), a, { rangeFor: range });
  assert.equal(verdictText(miss).text, "Can't judge: the two takes don't measure the same speakers (Sub only in the previous take).");
  assert.equal(verdictText(r, { invalid: { takeNo: 1, why: 'measured at 44.1 kHz, the device now runs at 48 kHz' } }).text, "Can't judge: take 1 is invalid (measured at 44.1 kHz, the device now runs at 48 kHz).");
});

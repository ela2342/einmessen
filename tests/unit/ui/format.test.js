import test from 'node:test';
import assert from 'node:assert/strict';
import * as f from '../../../src/ui/format.js';

const T = '\u2009', M = '\u2212';

test('frequency formatting per ux-spec §2.5', () => {
  assert.equal(f.freq(63.24), `63.2${T}Hz`);
  assert.equal(f.freq(99.97), `100${T}Hz`);
  assert.equal(f.freq(250.4), `250${T}Hz`);
  assert.equal(f.freq(999.6), `1.00${T}kHz`);
  assert.equal(f.freq(1250), `1.25${T}kHz`);
  assert.equal(f.freq(12500), `12.5${T}kHz`);
  assert.equal(f.freq(20000), `20.0${T}kHz`);
  assert.equal(f.freqTick(1000), '1k'); assert.equal(f.freqTick(20), '20'); assert.equal(f.freqTick(20000), '20k');
});

test('frequency ranges with en dash and units', () => {
  assert.equal(f.freqRange(30, 250), `30.0–250${T}Hz`.replace('30.0', '30'));
  assert.equal(f.freqRange(150, 12000), `150${T}Hz–12${T}kHz`);
  assert.equal(f.freqRange(500, 2000), `500${T}Hz–2${T}kHz`);
});

test('no hyphen-minus in any formatted negative number (ux-spec §2.5)', () => {
  for (const s of [f.num(-1), f.db(-57), f.dbfs(-35), f.ms(-1.88, { sign: true }), f.int(-1200), f.ppm(-3)]) assert.ok(!s.includes('-'), s);
});

test('dB, signs and minus', () => {
  assert.equal(f.db(-40), `${M}40.0${T}dB`);
  assert.equal(f.db(-0.04, { precise: true }), `${M}0.04${T}dB`);
  assert.equal(f.db(0.3, { sign: true }), `+0.3${T}dB`);
  assert.equal(f.db(-0.01), `0.0${T}dB`, 'no negative zero');
  assert.equal(f.dbfs(-45, { rms: true }), `${M}45.0${T}dBFS RMS`);
  assert.equal(f.num(NaN), '—');
});

test('ms decimals by magnitude, ppm, taps, clock', () => {
  assert.equal(f.ms(0.424, { sign: true }), `+0.424${T}ms`);
  assert.equal(f.ms(-3.5), `${M}3.50${T}ms`);
  assert.equal(f.ms(12.41, { sign: true }), `+12.4${T}ms`);
  assert.equal(f.ppm(8.071), `8.07${T}ppm`);
  assert.equal(f.taps(57600), `57${T}600${T}taps`);
  assert.equal(f.int(1234567), `1${T}234${T}567`);
  assert.equal(f.clock(33), '00:33'); assert.equal(f.clock(75.4), '01:15');
  assert.equal(f.bytes(1.9 * 1024 * 1024), `1.9${T}MB`);
});

test('tidyNumbers: long raw floats in engine messages → 3 significant digits, short numbers untouched', async () => {
  const { tidyNumbers } = await import('../../../src/ui/format.js');
  assert.equal(tidyNumbers('GD error 30.7 % > 10 %, [18.20813719614425, 24.76306658675618] Hz'), 'GD error 30.7 % > 10 %, [18.2, 24.8] Hz');
  assert.equal(tidyNumbers('fc 1234.56789 Hz, F-86a'), 'fc 1230 Hz, F-86a');
});

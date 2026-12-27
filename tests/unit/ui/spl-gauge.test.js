// BUG-098 (ux-spec v1.139): the Safety & level gauge in ≈ dB SPL (Z) with a cal file; dBFS only without one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaugeSpl, GAUGE_SPL_TIP, meterOnZWide } from '../../../src/ui/state/spl.js';

test('gaugeSpl: raw Z level + the engine offset; ≈ until verified; null without a sensitivity or a signal', () => {
  assert.deepEqual(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'provisional' }), { prefix: '≈ ', value: -42.3 + 117.1, unit: 'dB SPL (Z)' });
  assert.equal(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'verified' }).prefix, '');
  assert.equal(gaugeSpl(-42.3, null), null);
  assert.equal(gaugeSpl(-42.3, { offsetDb: null }), null);
  assert.equal(gaugeSpl(-120, { offsetDb: 117.1 }), null);
  assert.match(GAUGE_SPL_TIP, /limits use the dBFS input level/);
});

test('ux-spec v1.211: the gauge / mic card read (Z, IEC) while the sound level meter is on Z wide; (Z) otherwise', () => {
  assert.equal(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'provisional' }, { meterZWide: true }).unit, 'dB SPL (Z, IEC)');
  assert.equal(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'provisional' }, { meterZWide: false }).unit, 'dB SPL (Z)');
  assert.equal(meterOnZWide({ weighting: 'Z', zBand: 'wide' }, true), true);
  assert.equal(meterOnZWide({ weighting: 'Z', zBand: 'wide' }, false), false, 'wide not offered: the meter is on IEC Z');
  assert.equal(meterOnZWide({ weighting: 'Z', zBand: 'iec' }, true), false);
  assert.equal(meterOnZWide({ weighting: 'A', zBand: 'wide' }, true), false, 'A chosen: the kept Z variant does not count');
  assert.equal(meterOnZWide(null, true), false);
});

// BUG-098 (ux-spec v1.139): the Safety & level gauge in ≈ dB SPL (Z) with a cal file; dBFS only without one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaugeSpl, GAUGE_SPL_TIP } from '../../../src/ui/state/spl.js';

test('gaugeSpl: raw Z level + the engine offset; ≈ until verified; null without a sensitivity or a signal', () => {
  assert.deepEqual(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'provisional' }), { prefix: '≈ ', value: -42.3 + 117.1, unit: 'dB SPL (Z)' });
  assert.equal(gaugeSpl(-42.3, { offsetDb: 117.1, status: 'verified' }).prefix, '');
  assert.equal(gaugeSpl(-42.3, null), null);
  assert.equal(gaugeSpl(-42.3, { offsetDb: null }), null);
  assert.equal(gaugeSpl(-120, { offsetDb: 117.1 }), null);
  assert.match(GAUGE_SPL_TIP, /limits use the dBFS input level/);
});

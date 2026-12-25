import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driverChips, chipNow } from '../../../src/ui/services/driver-chips.js';

const channels = [{ out: 1, name: 'Main L' }, { out: 3, name: 'Sub' }];

test('chipNow: coherent level and the margin over the room in-band level; null before presence', () => {
  assert.deepEqual(chipNow({ coherentDbfs: -50, ambientInBandDbfs: -78 }), { coherentDbfs: -50, marginDb: 28 });
  assert.equal(chipNow({ coherentDbfs: null, ambientInBandDbfs: -78 }), null);
  assert.deepEqual(chipNow({ coherentDbfs: -50 }), { coherentDbfs: -50, marginDb: null });
});

test('driverChips: ≈ dB SPL with an offset, dBFS without; only while running; a muted chip for drivers not heard yet', () => {
  const ladder = { phase: 'running', rows: { 1: { now: { coherentDbfs: -50.4, marginDb: 28.2 } }, 3: { status: 'pending' } } };
  const c = driverChips({ ladder, channels, splOffsetDb: 122 });
  assert.deepEqual(c.map((x) => [x.text, x.heard]), [['Main L ≈ 72 dB SPL · 28 dB above room', true], ['Sub · not heard yet', false]]);
  assert.equal(c[0].tipValue, "Main L ≈ 72 dB SPL · 28 dB above room (coherent level in Main L's band, measured now)");
  assert.deepEqual(driverChips({ ladder, channels }).map((x) => x.text), ['Main L −50 dBFS · 28 dB above room', 'Sub · not heard yet']);
  assert.deepEqual(driverChips({ ladder: { ...ladder, phase: 'done' }, channels, splOffsetDb: 122 }), []);
  assert.deepEqual(driverChips({ ladder: null, channels }), []);
});

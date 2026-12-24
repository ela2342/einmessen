// D-063 / ux-spec v1.103 §10.2.1a: the measurement loudness control (pure model).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loudnessState, parseLoudness, louderVenueReason, ladderTargetLabel, LOUDNESS_TEXT } from '../../../src/ui/state/loudness.js';

const CAL = { id: 'c', sensFactorDb: -1.4 };
test('relative mode without a sensitivity value, or when the mic check flags the mic', () => {
  assert.equal(loudnessState({}).mode, 'relative');
  assert.equal(loudnessState({ micCal: { id: 'c' } }).mode, 'relative');
  assert.equal(loudnessState({ micCal: CAL, micCheck: { plausible: false } }).mode, 'relative');
  assert.equal(ladderTargetLabel(loudnessState({})), null);
  assert.match(LOUDNESS_TEXT.relativeHint, /^Measuring relative to the room\./);
});
test('SPL mode: default 75, max = venue 85 − 4 dB while unchecked; checked → 85; the stored target is clamped', () => {
  assert.deepEqual(loudnessState({ micCal: CAL }), { mode: 'spl', targetDb: 75, maxDb: 81, chip: '≈ from your cal file · not checked yet' });
  assert.equal(loudnessState({ micCal: { ...CAL, splVerified: { method: 'rew' } } }).maxDb, 85);
  assert.equal(loudnessState({ micCal: CAL, setup: { loudnessTargetSplDb: 90 } }).targetDb, 81);
  assert.equal(ladderTargetLabel(loudnessState({ micCal: CAL })), 'to ≈ 75 dB SPL (or the safe limit)');
  assert.equal(parseLoudness('78', 81), 78); assert.equal(parseLoudness('95', 81), 81); assert.equal(parseLoudness('', 81), null); assert.equal(parseLoudness('x', 81), null);
});
test('louder venues are disabled in v1 with the first missing condition', () => {
  assert.equal(louderVenueReason({}), 'your mic has no calibration file for its current gain');
  assert.match(louderVenueReason({ micCal: CAL }), /weakest speaker/);
});

test('ux-spec v1.114: the Room line matches the engine (85, or 81 unchecked; no separate 95 stop)', async () => {
  const { VENUES } = await import('../../../src/ui/state/loudness.js');
  assert.equal(VENUES.room.text, "Room: living room, studio, small club. Aims up to 85 dB SPL at the mic (81 while the calibration isn't checked) and never goes above it.");
});

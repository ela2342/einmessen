// E-94 (team-lead, AD placement; gate: loopback default room): when the joint step stops early on mic headroom, the set's
// levels are below each output's own confirmed level and the governor holds a measurement to the set. The UI's confirmed
// levels (run levels, level-control ceiling) therefore follow the set, so Measure can start; never above it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedFromSummary, confirmedLevelProposal } from '../../../src/ui/services/ladder.js';

const summary = {
  channels: { 0: { confirmedDbfs: -50, marginDb: 31 }, 1: { confirmedDbfs: -50, marginDb: 29 }, 2: { confirmedDbfs: -50, marginDb: 35 } },
  sets: [{ outs: [0, 1, 2], levels: { 0: -51.6, 1: -51.6, 2: -51.6 }, limitedBy: { code: 'mic-headroom', rmsDbfs: -18, limitDbfs: -18 } }],
};

test('E-94: a joint set limited by mic headroom lowers every output\'s confirmed level to the set level; the margin follows', () => {
  const c = confirmedFromSummary(summary);
  assert.deepEqual(c.confirmed, { 0: -51.6, 1: -51.6, 2: -51.6 });
  assert.ok(Math.abs(c.margin[0] - 29.4) < 1e-9 && Math.abs(c.margin[2] - 33.4) < 1e-9);
  assert.ok(Math.abs(c.headroomDb - 1.6) < 1e-9);
});

test('E-94: the proposal then puts every run level at or below the set level (plan −50 → −51.7 after the 0.1 dB floor)', () => {
  const c = confirmedFromSummary(summary);
  const channels = [0, 1, 2].map((out) => ({ out, name: `D${out}`, trimDb: 0 }));
  const p = confirmedLevelProposal({ levelDbfs: -50, channels, confirmed: c.confirmed, margin: c.margin });
  for (const l of p.lines) assert.ok(l.levelDbfs <= -51.6 + 1e-9, `${l.name} plays ${l.levelDbfs}`);
  assert.equal(p.blocked, undefined, 'ux-spec v1.191: nothing ever blocks');
});

test('E-94: single-output sets and sets at or above the own confirmed level change nothing; no sets → as before', () => {
  assert.deepEqual(confirmedFromSummary({ channels: summary.channels, sets: [{ outs: [0], levels: { 0: -60 } }] }).confirmed, { 0: -50, 1: -50, 2: -50 });
  assert.deepEqual(confirmedFromSummary({ channels: summary.channels, sets: [{ outs: [0, 1], levels: { 0: -48, 1: -50 } }] }).confirmed, { 0: -50, 1: -50, 2: -50 });
  const other = confirmedFromSummary({ channels: summary.channels, sets: [{ outs: [0, 1], levels: { 0: -53, 1: -53 }, limitedBy: { code: 'joint-loud' } }] });
  assert.deepEqual([other.confirmed[0], other.headroomDb, other.jointLowerDb], [-53, null, 3], 'another reason → its own note, never unexplained');
  const noBy = confirmedFromSummary({ channels: summary.channels, sets: [{ outs: [0, 1], levels: { 0: -52, 1: -52 } }] });
  assert.equal(noBy.jointLowerDb, 2);
  const none = confirmedFromSummary({ channels: summary.channels });
  assert.deepEqual(none.confirmed, { 0: -50, 1: -50, 2: -50 }); assert.equal(none.headroomDb, null);
  assert.equal(confirmedFromSummary(null), null);
});

test('BUG-125 (AD gap): the note text for a joint set lowered for another reason', async () => {
  const { jointLowerText, micHeadroomText } = await import('../../../src/ui/measurement-texts.js');
  assert.equal(jointLowerText(3), 'ⓘ All speakers were turned down by 3.0 dB together, because the level ladder stopped earlier with all of them playing at once than with each alone. Their balance stays the same; measure as usual.');
  assert.match(micHeadroomText(1.6), /^ⓘ All speakers were turned down by 1\.6 dB together, so the mic doesn't overload/);
});

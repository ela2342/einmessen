// GOAL items 1–3 (ux-spec v1.99 §5.6 drafts): ladder target line, mic plausibility warning, re-taken blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ladderTargetText } from '../../../src/ui/services/ladder.js';
import { micPlausibilityText, blockRetakeProgressText, blockRetakeSummaryText, blockRetakeFailText } from '../../../src/ui/measurement-texts.js';

test('ladder target (v1.101): target SPL, loud enough above the room, electrical limit', () => {
  assert.equal(ladderTargetText({ kind: 'target-spl', levelDbfs: -31.24, marginDb: 34.7, splDb: 75.2 }),
    '✓ Reached its target loudness at −31.2 dBFS (≈ 75 dB SPL, 35 dB above the room).');
  assert.equal(ladderTargetText({ kind: 'margin', levelDbfs: -33, marginDb: 30.2 }), '✓ Loud enough above the room at −33.0 dBFS (30 dB above the room noise).');
  assert.equal(ladderTargetText({ kind: 'electrical', levelDbfs: -20, marginDb: 22 }), '✓ Stopped at the safe electrical limit (−20.0 dBFS): 22 dB above the room noise.');
  assert.equal(ladderTargetText({ kind: 'x', levelDbfs: -30, marginDb: 40 }), null);
});

test('mic plausibility (v1.101): with d, without d (dB(A)); names the effect (MP-4) and the mic', () => {
  const t = micPlausibilityText({ lowByDb: 12.4, micName: 'UMIK-1' });
  assert.match(t, /^! The mic seems to read about 12 dB too low: its own background hiss is quieter than this mic model makes\. einmessen tightens its mic safety limits by 12 dB for this session/);
  assert.match(t, /Audio MIDI Setup → UMIK-1 → Input volume/);
  assert.match(micPlausibilityText({ lowByDb: 22 }), /tightens its mic safety limits by 15 dB/);
  assert.match(micPlausibilityText({ roomDbA: 18.4 }), /^! The room reads 18 dB\(A\); real rooms are rarely below 25 dB\(A\)\. einmessen tightens its mic safety limits by 15 dB/);
  assert.equal(micPlausibilityText({}), null);
});

test('re-taken blocks: progress, result card (only when any), failure', () => {
  assert.equal(blockRetakeProgressText(7), 'Block 7 was disturbed by a short noise and is being measured again.');
  assert.equal(blockRetakeSummaryText(2, 16), '2 of 16 blocks were measured again because of short noises; the result uses only undisturbed blocks.');
  assert.equal(blockRetakeSummaryText(0, 16), null);
  assert.match(blockRetakeFailText(), /^✕ Stopped: every block was disturbed by noise, .*Nothing was saved\.$/);
});

test('GOAL (1) wiring: ladderStopText — only for a confirmed driver; target / margin / electrical cap; none otherwise', async () => {
  const { ladderStopText } = await import('../../../src/ui/services/ladder.js');
  const ok = { verdict: 'ok', confirmed: true };
  assert.match(ladderStopText({ ...ok, confirmedDbfs: -31.2, marginDb: 34, limitedBy: { code: 'target-spl', splDb: 75.4, targetSplDb: 75 } }), /^✓ Reached its target loudness at −31\.2 dBFS \(≈ 75 dB SPL, 34 dB above the room\)\.$/);
  assert.match(ladderStopText({ ...ok, confirmedDbfs: -33, limitedBy: { code: 'margin', marginDb: 30.2 } }), /^✓ Loud enough above the room at −33\.0 dBFS \(30 dB/);
  assert.match(ladderStopText({ ...ok, confirmedDbfs: -50, marginDb: 34.9, limitedBy: { code: 'margin', marginDb: 34.2 } }), /\(35 dB above the room noise\)/, 'same number as the verdict chip (sim check: 34 vs 35)');
  assert.match(ladderStopText({ ...ok, confirmedDbfs: -20, marginDb: 12 }, { capDbfs: -20 }), /^✓ Stopped at the safe electrical limit \(−20\.0 dBFS\): 12 dB/);
  assert.equal(ladderStopText({ ...ok, confirmedDbfs: -35, marginDb: 31 }, { capDbfs: -20 }), null, 'reached the planned level: nothing extra');
  assert.equal(ladderStopText({ verdict: 'chain-too-quiet', confirmedDbfs: -20, marginDb: 5 }, { capDbfs: -20 }), null, 'not confirmed: no ✓');
  assert.equal(ladderStopText({ ...ok, confirmedDbfs: -25, marginDb: 40, limitedBy: { code: 'driver-limit-estimate', limitDbfs: -25 } }, { capDbfs: -20 }), null, 'power limit keeps its own line');
});

test('GOAL (2) wiring: micCheckText from the engine shape (dB(A) only with a cal); flagged only by the engine', async () => {
  const { micCheckText, micCheckFlagged, ladderWarningText } = await import('../../../src/ui/services/ladder.js');
  assert.match(micCheckText({ lowByDb: 11, source: 'uncalibrated' }, 'UMIK-1'), /about 11 dB too low.*Audio MIDI Setup → UMIK-1/);
  assert.match(micCheckText({ roomSplDb: 17.6, source: 'cal' }), /^! The room reads 18 dB\(A\)/);
  assert.equal(micCheckText({ roomSplDb: 17.6, source: 'uncalibrated' }), null, 'no dB(A) without the cal');
  assert.equal(micCheckFlagged({ lowByDb: 11 }), false, 'a reading alone is not a warning');
  assert.equal(micCheckFlagged({ lowByDb: 11, warning: 'mic-implausibly-quiet' }), true);
  assert.equal(micCheckFlagged({ roomDbfs: -97, plausible: false, source: 'uncalibrated' }), true, 'worker-engine shape');
  assert.equal(micCheckFlagged({ roomDbfs: -60, plausible: true }), false);
  assert.match(ladderWarningText('mic-implausibly-quiet', [], { lowByDb: 13 }), /about 13 dB too low/);
  assert.match(ladderWarningText('mic-implausibly-quiet', [], null), /^! The mic seems to read too low: .*tightens its mic safety limits/);
});

test('worker-engine final micCheck shape: mic-reads-low, roomDbA, tightenDb, severity', async () => {
  const { micCheckText, micCheckFlagged, ladderWarningText } = await import('../../../src/ui/services/ladder.js');
  const mc = { roomDbfs: -96, roomDbA: 19.6, lowByDb: 12, tightenDb: 12, severity: 'warning', mode: 'relative', source: 'hiss', plausible: false };
  assert.equal(micCheckFlagged(mc), true);
  assert.match(ladderWarningText('mic-reads-low', [], mc), /about 12 dB too low.*tightens its mic safety limits by 12 dB/);
  assert.match(micCheckText({ roomDbA: 19.6, severity: 'warning' }), /^! The room reads 20 dB\(A\)/);
  assert.equal(micCheckFlagged({ severity: 'info', plausible: true }), false);
});

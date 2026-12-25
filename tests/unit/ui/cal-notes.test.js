// ux-spec v1.152/v1.153 (E-80 v1.116): the cal notes at the SPL value. Uses the owner's real cal file UNCHANGED
// (team-lead: no AGain line → 18 dB assumed, the note shows, dB SPL is shown).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMicCal, splCalibration } from '../../../src/engine/cal.js';
import { calNotes, CAL_NOTE_TEXT } from '../../../src/ui/state/spl.js';

test('real cal file without AGain: dB SPL is shown and the gain-assumed-18 note appears (tooltip term.mic-gain)', () => {
  const micCal = parseMicCal(readFileSync(new URL('../../fixtures/mic/7161942.txt', import.meta.url), 'utf8'), '7161942.txt');
  assert.equal(micCal.againDb, null);
  const sp = splCalibration(micCal, { input: { label: 'Mic', channel: 0 } });
  assert.ok(Number.isFinite(sp.offsetDb), 'dB SPL available');
  const notes = calNotes(micCal, sp);
  assert.deepEqual(notes.map((n) => [n.code, n.tip]), [['gain-assumed-18', 'term.mic-gain']]);
  assert.equal(notes[0].text, CAL_NOTE_TEXT['gain-assumed-18']);
  assert.equal(notes[0].value, 'Gain from: assumed (18 dB); the cal file has no AGain line');
});

const PTS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].map((f) => `${f}\t0`).join('\n');

test('cal file with AGain: no note; without a sensitivity value: the no-sensitivity note (term.sensitivity)', () => {
  const withGain = parseMicCal(`"Sens Factor =-1.378dB, AGain =18dB, SERNO: X"\n${PTS}\n`, 'x.txt');
  assert.deepEqual(calNotes(withGain, splCalibration(withGain, { input: { label: 'Mic Gain: 18dB', channel: 0 } })), [], 'gain stated and checkable: no note');
  const noSens = parseMicCal(`"SERNO: Y"\n${PTS}\n`, 'y.txt');
  assert.deepEqual(calNotes(noSens, splCalibration(noSens)).map((n) => [n.code, n.tip]), [['no-sensitivity', 'term.sensitivity']]);
  assert.deepEqual(calNotes(null, null), []);
});

test('ux-spec v1.151: ladder-checks-failed has its stop text with the report target', async () => {
  const L = await import('../../../src/ui/services/ladder.js');
  const t = L.ladderAbortText({ code: 'ladder-checks-failed', channel: 0 }, () => 'Main L').text;
  assert.match(t, /^✕ Stopped: einmessen's level-check analysis failed \(an internal error\), so nothing was confirmed/);
  assert.match(t, /report it to the einmessen issue tracker/);
});

test('ux-spec v1.154/1.155: provisional-gain badge names the cal gain; mic-gain-mismatch in UI words; v1.148 no bracket without seconds', async () => {
  const { splBadge, splWarningLines } = await import('../../../src/ui/state/spl.js');
  const b = splBadge('provisional-gain', null, { gainDb: 24 });
  assert.equal(b.text, '≈ dB SPL (estimated: the cal file was made at 24 dB mic gain, not the standard 18 dB)');
  assert.equal(b.state, 'provisional');
  assert.match(b.value, /^The file states a mic gain other than the standard 18 dB\./);
  assert.equal(splBadge('provisional-gain').text, '≈ dB SPL (estimated: the cal file states a mic gain other than the standard 18 dB)');
  const { splWarningTip } = await import('../../../src/ui/state/spl.js');
  assert.deepEqual([splWarningTip('mic-gain-mismatch'), splWarningTip('mic-gain-unknown')], ['term.mic-gain', 'term.spl-estimate']);
  const busy = (await import('../../../src/ui/services/ladder.js')).ladderAbortText({ code: 'ladder-busy' }, () => 'x').text;
  assert.equal(busy, '✕ Not started: a level ladder is already running. Wait for it to finish, or press STOP to end it.');
  assert.deepEqual(splWarningLines(['mic-gain-mismatch'], {}, { micGainDb: 18, calGainDb: 24 }),
    ["Your mic is set to 18 dB gain, but its calibration file was made at 24 dB, so the dB SPL is off by about 6 dB. Set the mic's gain to 24 dB, or load the file made for 18 dB."]);
  assert.deepEqual(splWarningLines(['mic-gain-mismatch'], { 'mic-gain-mismatch': 'engine text' }), ['Engine text.'], 'without numbers: the engine text');
  const L = await import('../../../src/ui/services/ladder.js');
  const t = L.ladderAbortText({ code: 'checks-stalled', channel: 0, message: 'stopped' }, () => 'Main L').text;
  assert.match(t, /while Main L played, so the sound was stopped/);
  assert.doesNotMatch(t, /no result for —/);
});

test('ux-spec v1.158: gain notes never contradict: assumed-18 alone; mic-gain-unknown as an info only with a stated cal gain', async () => {
  const { SPL_WARNINGS_AS_NOTES } = await import('../../../src/ui/state/spl.js');
  const micCal = parseMicCal(readFileSync(new URL('../../fixtures/mic/7161942.txt', import.meta.url), 'utf8'), '7161942.txt');
  const noLabelGain = splCalibration(micCal, { input: { label: 'Sim mic', channel: 0 } });
  assert.ok(noLabelGain.warnings.includes('mic-gain-unknown'), 'fixture: the engine warns');
  assert.deepEqual(calNotes(micCal, noLabelGain).map((n) => n.code), ['gain-assumed-18'], 'no second, contradicting gain note');
  const withGain = parseMicCal(`"Sens Factor =-1.378dB, AGain =18dB, SERNO: X"\n${PTS}\n`, 'x.txt');
  const n = calNotes(withGain, splCalibration(withGain, { input: { label: 'Sim mic', channel: 0 } }));
  assert.deepEqual(n.map((x) => [x.code, x.tip]), [['mic-gain-unknown', 'term.mic-gain']]);
  assert.match(n[0].text, /^ⓘ Your mic doesn't report its gain setting, so einmessen can't check it against the 18 dB/);
  assert.ok(SPL_WARNINGS_AS_NOTES.includes('mic-gain-unknown'), 'never shown as a ! warning line');
});

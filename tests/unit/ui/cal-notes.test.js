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

test('cal file with AGain: no note; without a sensitivity value: the no-sensitivity note (term.sensitivity)', () => {
  const withGain = parseMicCal('"Sens Factor =-1.378dB, AGain =18dB, SERNO: X"\n10\t0\n1000\t0\n20000\t0\n', 'x.txt');
  assert.deepEqual(calNotes(withGain, splCalibration(withGain)), []);
  const noSens = parseMicCal('"SERNO: Y"\n10\t0\n1000\t0\n20000\t0\n', 'y.txt');
  assert.deepEqual(calNotes(noSens, splCalibration(noSens)).map((n) => [n.code, n.tip]), [['no-sensitivity', 'term.sensitivity']]);
  assert.deepEqual(calNotes(null, null), []);
});

test('ux-spec v1.151: ladder-checks-failed has its stop text with the report target', async () => {
  const L = await import('../../../src/ui/services/ladder.js');
  const t = L.ladderAbortText({ code: 'ladder-checks-failed', channel: 0 }, () => 'Main L').text;
  assert.match(t, /^✕ Stopped: einmessen's level-check analysis failed \(an internal error\), so nothing was confirmed/);
  assert.match(t, /report it to the einmessen issue tracker/);
});

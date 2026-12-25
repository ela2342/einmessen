import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qualityLine, fmtHz, signedDb } from '../../../src/ui/services/live-quality.js';

test('formats (ux-spec v1.137): whole Hz, kHz ≤ 1 decimal, signed dB with U+2212', () => {
  assert.deepEqual([fmtHz(200), fmtHz(2500), fmtHz(4000), fmtHz(12500)], ['200 Hz', '2.5 kHz', '4 kHz', '12.5 kHz']);
  assert.deepEqual([signedDb(2.14), signedDb(-4.5), signedDb(0)], ['+2.1 dB', '−4.5 dB', '+0.0 dB']);
});

test('qualityLine: good / off / far-off name what is compared', () => {
  const worst = { fHz: 4000, deltaDb: 2.1 };
  assert.equal(qualityLine({ status: 'good', judgedHz: [200, 12500], worst }).text, '● Good: within ±3 dB of the design from 200 Hz to 12.5 kHz · worst +2.1 dB around 4 kHz');
  assert.equal(qualityLine({ status: 'off', worst: { fHz: 125, deltaDb: -4.5 } }, { compareWith: 'target' }).text, '◐ Off from the target: −4.5 dB around 125 Hz');
  assert.equal(qualityLine({ status: 'far-off', worst: { fHz: 2500, deltaDb: 7 } }).text, '○ Far off from the design: +7.0 dB around 2.5 kHz. Check the system.');
});

test('qualityLine: reasons, no-compare, no-programme', () => {
  assert.equal(qualityLine({ status: 'cant-judge', reasons: [{ code: 'music-thin-above', fHz: 8000 }] }).text, "… Can't judge right now: the music has too little treble above 8 kHz to judge that range: that's the music, not your system");
  assert.equal(qualityLine({ status: 'collecting', reasons: [{ code: 'collecting' }] }).state, 'collecting');
  assert.match(qualityLine({ status: 'cant-judge', reasons: [{ code: 'no-compare' }] }).text, /^… Can't judge yet: there's nothing to compare with\./);
  const np = qualityLine({ status: 'cant-judge', reasons: [{ code: 'no-programme' }] });
  assert.equal(np.action, 'choose-programme');
});

test('v1.138: with a status, thin-music reasons are second lines, largest first, with the value line', () => {
  const q = { status: 'good', judgedHz: [200, 6300], worst: { fHz: 1000, deltaDb: 1 }, reasons: [{ code: 'music-thin-below', fHz: 250, bands: 1 }, { code: 'music-thin-above', fHz: 6300, bands: 3 }] };
  const l = qualityLine(q);
  assert.deepEqual(l.notes.map((n) => n.text), ["Not judged above 6.3 kHz: the music has too little treble there. That's the music, not your system.", "Not judged below 250 Hz: the music has too little bass there. That's the music, not your system."]);
  assert.equal(l.notes[0].value, 'Judged 200 Hz to 6.3 kHz; above 6.3 kHz the programme is more than 50 dB below its loudest band.');
});

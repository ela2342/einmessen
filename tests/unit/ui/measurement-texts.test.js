// The UI's measurement-code texts: every engine code has one, and no spec reference reaches the user (ux-spec §14 P1-3).
import { REPORT_LINE } from '../../../src/ui/report.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { MEASUREMENT_CODES } from '../../../src/contracts/measurement.js';
import { measurementCodeText, measurementCodeShort, stripSpecRef, MEASUREMENT_TEXT_CODES } from '../../../src/ui/measurement-texts.js';

// the UX's agreed texts that are longer than a chip line (ux-spec v1.104–v1.132; v1.192/v1.193 take warnings)
const LONG_UX_TEXTS = ['capture-gap', 'position-much-louder', 'chain-changed-since-ladder', 'position-louder', 'position-quieter', 'chain-quieter-than-ladder', 'position-watch-failed', 'position-check-missing',
  'drift-uncertain', 'input-clipping', 'arrival-spread', 'chain-louder-than-ladder'];

test('every measurement code has a UI text without spec references', () => {
  for (const code of Object.keys(MEASUREMENT_CODES)) {
    assert.ok(MEASUREMENT_TEXT_CODES.includes(code), `no UI text for ${code}`);
    const t = measurementCodeText(code, null);
    assert.doesNotMatch(t, /\b[EFD]-\d+|\bv1\.\d+/, `${code}: ${t}`);
    // UX-reviewed: a dropout text names its possible causes (capture-gap, 384); everything else stays short
    const extra = t.includes(REPORT_LINE) ? REPORT_LINE.length + 1 : 0;   // ux-spec §3.10 (10): the how-to-report line
    assert.ok(t.length > 10 && t.length <= (LONG_UX_TEXTS.includes(code) ? 420 : 200) + extra, `${code}: ${t.length}`);
  }
});

test('E-19: low-mic-snr carries the measured SNR; unknown codes fall back without the spec prefix', () => {
  assert.match(measurementCodeText('low-mic-snr', { analysis: { micSnrDb: 7.4 } }), /only 7 dB above the room noise/);
  assert.match(measurementCodeText('low-mic-snr', { analysis: {} }), /less than 10 dB/);
  assert.equal(measurementCodeText('no-signal'), 'No test signal found at the microphone: check the output routing, the mic and the input selection.');
  assert.equal(measurementCodeText('new-code', null, 'E-99 v1.40: Something new'), 'Something new');
  assert.equal(stripSpecRef('E-16 (v1.9): mic rate'), 'mic rate');
  assert.equal(stripSpecRef('E-26/E-26b: clock slip'), 'clock slip');
  assert.equal(measurementCodeShort('low-mic-snr'), 'low mic SNR');
  assert.equal(measurementCodeShort('whatever-else'), 'whatever else');
});

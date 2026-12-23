// ux-spec §6.2 v1.22: design issue templates with numbers from the raw string, names instead of ids, actions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { designIssue, ISSUE_CODES } from '../../../src/ui/issue-texts.js';

const ctx = { nameOf: (d) => ({ 0: 'L', 1: 'R', 2: 'Sub', Sub: 'Sub' })[d], fs: 48000 };
const T = (raw) => designIssue(raw, ctx);

test('every §6.2 code has a template; unknown codes fall back', () => {
  for (const c of ['ap-validation-failed', 'rolloff-self-with-cluster', 'alignment-at-range-limit', 'alignment-band-narrow', 'alignment-low-snr', 'alignment-manual',
    'alignment-band-empty', 'band-clipped-stimulus-hp', 'band-empty-stimulus-hp', 'cut-only-trim', 'cut-only-trim-large', 'cut-only-trim-excessive', 'cut-only-violated',
    'fir-truncation-large', 'legacy-xo-ignored', 'level-outlier', 'phase-mismatch', 'cal-not-increasing', 'cal-too-few-points', 'calibration', 'topology', 'predict']) assert.ok(ISSUE_CODES.includes(c), c);
  assert.equal(T('brand-new-code: x').text, 'Design message (brand-new-code). Details in the tooltip.');
});

test('templates carry names, rounded numbers and the action', () => {
  const a = T('ap-validation-failed (error-too-large): component c0: self roll-off model not confirmed (GD error 30.7 % > 10 %, [18.20813719614425, 24.76306658675618] Hz); phase correction off (F-86a). Use an override/profile.');
  assert.equal(a.sev, 'warning'); assert.match(a.text, /group-delay error 31 % at 18–25 Hz, limit 10 %/); assert.equal(a.action.label, 'Choose roll-off profile');
  const e = T("ValueError: alignment-band-empty: 2 at 200 Hz: only 0.31 oct of the alignment band lie above the valid band (from 133 Hz, E-03b)");
  assert.equal(e.sev, 'error'); assert.match(e.text, /^Automatic alignment of Sub at 200 Hz isn't possible/); assert.equal(e.action.kind, 'manual-alignment');
  const b = T('band-empty-stimulus-hp: driver 0 correction band 20–60 Hz lies below its valid band (from 133 Hz, E-03b)');
  assert.match(b.text, /No correction for L: its band 20–60 Hz/); assert.equal(b.action.label, 'Open L in Setup');
  assert.match(T('alignment-manual: 2 delay 48 samples, polarity -1 set by the user (not scanned)').text, /Delay \(1\.0 ms\) and polarity \(inverted\) of Sub/);
  assert.match(T('cut-only-trim: all channels -0.350 dB (max gain was +0.3500 dB)').text, /turned down by 0\.35 dB .* was \+0\.35 dB/);
  assert.match(T('level-outlier: driver 1 level 9.4 dB is > 6 dB from the component median 1.2 dB (F-82)').text, /^R is 8\.2 dB away/);
  assert.match(T("legacy-xo-ignored: edge xo1 uses 200 Hz / order 4 from the topology; the variant's 180 Hz / order 8 is ignored").text, /Setup says 200 Hz \/ order 4, this variant says 180 Hz \/ order 8/);
  assert.match(T('predict: measurement M3 is a verify measurement, not a design input').text, /this is a verify measurement/);
  for (const raw of ['ap-validation-failed (stimulus-hp): component c0: self roll-off model not confirmed (GD error nan % > 10 %, None Hz); x']) assert.doesNotMatch(T(raw).text, /nan|None|NaN/);
});

test('UX §14 P1-8: short card form for the LF phase warning only', () => {
  const a = designIssue('ap-validation-failed (stimulus-hp): component c0: self roll-off model not confirmed; phase correction off.');
  assert.equal(a.short, 'LF phase correction off');
  assert.match(a.text, /^LF phase correction is off/);
  assert.equal(designIssue('rolloff-self-with-cluster: x').short, null);
  assert.equal(designIssue('totally-unknown: x').short, null);
});

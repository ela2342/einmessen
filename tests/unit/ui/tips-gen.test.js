// ux-spec §3.8 (D-054): generated tooltips for dynamic labels — title = label as shown, short = label + ":" + every part.
import test from 'node:test';
import assert from 'node:assert/strict';
import { slmFigureTip, levelUnitTip, octFractionTip, crossoverChipTip, tipFor, explainKey, genTip } from '../../../src/ui/tips-gen.js';
import { renderTip } from '../../../src/ui/tooltip.js';
import { TIPS } from '../../../src/ui/tips.js';

const starts = (t, label) => assert.ok(t.short.startsWith(`${label}: `), `${label}: ${t.short}`);

test('SPL figures: L + weighting + time/eq/peak, every part spelled out (spec examples LAS, LCeq,10 s)', () => {
  const las = slmFigureTip('LAS');
  assert.equal(las.title, 'LAS'); starts(las, 'LAS');
  for (const w of ['Level', 'A-weighted', 'Slow']) assert.match(las.short, new RegExp(w));
  assert.match(las.why, /Calmer to read than Fast/);
  assert.match(slmFigureTip('LAF').why, /Follows quick changes/);
  assert.match(crossoverChipTip('⛨ HP 22 Hz LR8 min').why, /cuts more steeply/);
  const lc = slmFigureTip('LCeq,10 s');
  assert.equal(lc.short, 'LCeq,10 s: sound Level, C-weighted, equivalent continuous (energy average) over the last 10 s.');
  assert.match(slmFigureTip('LCpeak').short, /C-weighted, highest instantaneous peak/);
  assert.match(slmFigureTip('LZF').short, /Z-weighted \(unweighted\), Fast \(125 ms\)/);
  assert.match(slmFigureTip('LAeq since reset').short, /energy average\) since the last reset/);
  assert.match(slmFigureTip('LAeq,30 min').short, /over the last 30 min/);
  assert.equal(slmFigureTip('LXS'), null);
});

test('level units: dBFS / dB, weighting, RMS, ≈ estimate', () => {
  assert.match(levelUnitTip('dBFS(A)').short, /^dBFS\(A\): decibels relative to digital Full Scale .*A-weighted/);
  assert.match(levelUnitTip('≈ dB(C)').short, /sound pressure.*C-weighted.*≈ = estimated from the mic calibration file/);
  assert.match(levelUnitTip('dBFS RMS').short, /RMS = root-mean-square/);
  assert.match(levelUnitTip('dB SPL').why, /quiet room/);
  assert.equal(levelUnitTip('Hz'), null);
});

test('smoothing fractions and crossover chips', () => {
  assert.match(octFractionTip('1/3 oct').short, /^1\/3 oct: 1\/3 octave, a band 1\/3 of an octave wide/);
  assert.match(octFractionTip('48').short, /^48: 1\/48 octave/);
  assert.match(octFractionTip('Var').short, /variable smoothing, 1\/24 octave in the bass/);
  const x = crossoverChipTip('⇄ 200 Hz LR4 zero');
  starts(x, '⇄ 200 Hz LR4 zero');
  for (const w of ['shared crossover', '200 Hz', 'Linkwitz-Riley 4th order \\(24 dB per octave\\)', 'zero-phase']) assert.match(x.short, new RegExp(w));
  const h = crossoverChipTip('⛨ HP 22 Hz LR8 min');
  for (const w of ['protection filter', 'high-pass', 'LR8', '48 dB per octave', 'minimum phase']) assert.match(h.short, new RegExp(w));
});

test('tipFor: generated keys carry the base learn text; "? Explain" opens the base key; renderTip uses the generated title', () => {
  const k = genTip('slm', 'LAS');
  const t = tipFor(k);
  assert.equal(t.title, 'LAS'); assert.equal(t.learn, TIPS['term.slm-figure'].learn);
  assert.equal(explainKey(k), 'term.slm-figure'); assert.equal(explainKey('term.snr'), 'term.snr');
  const html = renderTip(k, { learning: false });
  assert.match(html, /<span class="tip-title">LAS<\/span>/); assert.match(html, /LAS: sound Level/);
  assert.equal(tipFor('gen:slm|nonsense'), undefined);
  assert.equal(tipFor('gen:nofamily|x'), undefined);
  for (const base of ['term.slm-figure', 'term.level-unit', 'term.oct-fraction', 'term.lr-order', 'term.hp-lp']) assert.ok(TIPS[base], base);
});

test('ux-spec v1.172: Z wide figures and units get generated tooltips', async () => {
  const { slmFigureTip, levelUnitTip } = await import('../../../src/ui/tips-gen.js');
  assert.match(slmFigureTip('LZwS').short, /^LZwS: sound Level, Z-weighted, wide \(unweighted from about 2 Hz, like REW\), Slow/);
  assert.ok(slmFigureTip('LZweq'));
  assert.match(levelUnitTip('≈ dB(Z wide)').short, /Z-weighted, wide \(unweighted from about 2 Hz, like REW\)/);
  assert.doesNotMatch(levelUnitTip('≈ dB(Z wide)').short, /\) \(/, 'no two bracket pairs in a row');
  assert.match(levelUnitTip('dBFS(Z wide)').short, /Z wide/);
});

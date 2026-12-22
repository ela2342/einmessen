import test from 'node:test';
import assert from 'node:assert/strict';
import { searchGlossary, GUIDES, SYNONYMS } from '../../../src/ui/help-data.js';
import { TIPS } from '../../../src/ui/tips.js';
import { renderTip } from '../../../src/ui/tooltip.js';

test('help search: synonyms and text match; every synonym key exists', () => {
  for (const keys of Object.values(SYNONYMS)) for (const k of keys) assert.ok(k in TIPS, k);
  assert.ok(searchGlossary('RTA').some(([k]) => k === 'term.rta'));
  assert.ok(searchGlossary('latency').length > 0);
  assert.equal(searchGlossary('').length, Object.keys(TIPS).length);
});

test('guides link only to views; tooltips with learn text get the Explain footer, inline learn only in Learning mode', () => {
  for (const g of GUIDES) for (const [v] of g.steps) assert.ok(['setup', 'measure', 'analyze', 'design', 'export'].includes(v));
  const k = Object.keys(TIPS).find((x) => TIPS[x].learn);
  assert.ok(renderTip(k).includes('? Explain'));
  assert.ok(!renderTip(k).includes('tip-learn'));
  assert.ok(renderTip(k, { learning: true }).includes('tip-learn'));
});

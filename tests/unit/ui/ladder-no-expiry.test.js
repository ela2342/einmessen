// The level ladder has no time limit (owner, 2026-12-25: the ladder's 30-min staleness is rejected and deleted).
// A ladder stays valid until the device, routing, policy, a stimulus limit or a raised trim changes it, never by age.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? jsFiles(p) : e.name.endsWith('.js') ? [p] : [];
  });
}

test('no ladder age limit: an hours-old ladder still reads "Ladder ✓" with no countdown', async () => {
  const { statusLines } = await import('../../../src/ui/state/selectors.js');
  const now = Date.parse('2026-12-26T18:00:00Z');
  for (const at of ['2026-12-26T17:59:00Z', '2026-12-26T17:00:00Z', '2026-12-26T08:00:00Z']) {
    const line = statusLines({ ladder: { state: 'ok', at }, nowMs: now }).find((l) => l.key === 'ladder');
    assert.equal(line.text, 'Ladder ✓', `ladder from ${at}`);
    assert.equal(line.sev, 'ok');
  }
});

test('no time-based ladder expiry text or constant is left in src/ui', () => {
  const bad = [
    /LADDER_VALID/,
    /valid \$\{/,                    // "(valid ${left} min)"
    /valid for another/,
    /\(valid \d+ min\)/,
    /\d+-min expiry/,
    /expir\w*[^\n]{0,40}\b\d+ ?min/i,
  ];
  const hits = [];
  for (const f of jsFiles(path.join(ROOT, 'src/ui'))) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      for (const re of bad) if (re.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('the ladder chip and status hook carry no age arithmetic', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/components/ladder.js'), 'utf8');
  const hook = src.slice(src.indexOf('export function useLadderStatus'), src.indexOf('function LadderChip'));
  const chip = src.slice(src.indexOf('function LadderChip'), src.indexOf('\n}\n', src.indexOf('function LadderChip')));
  assert.doesNotMatch(hook, /setInterval/, 'no periodic re-check that exists only to expire the ladder');
  for (const part of [hook, chip]) assert.doesNotMatch(part, /Date\.now\(\)\s*-|60\s*\*\s*1000/, 'no age computed from the ladder time');
});

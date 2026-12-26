// hotfix-slip / hotfix-unverified (owner, 2026-12-26: "while a warning is good, it should never stop me from doing the
// next steps, like calculating filters"): an unverified take is used in designs. No UI text says it is excluded, and
// there is no "use anyway" control.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measurementCodeText as codeText, measurementCodeShort } from '../../../src/ui/measurement-texts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? files(p) : e.name.endsWith('.js') && !['tips.js', 'sources.js'].includes(e.name) ? [p] : [];
});

test('no UI code or text excludes unverified takes or offers "use anyway"', () => {
  const bad = [/use (this|a) take anyway/i, /use it anyway/i, /\bUse anyway\b/, /used anyway/i, /left out of designs unless/i,
    /Keep \(excluded from designs\)/, /unverified-takes-excluded/, /override-unknown-measurement/, /takeUseAnyway|withTakeUseAnyway|usesUnverified/,
    /marked unverified and left out/];
  const hits = [];
  for (const f of files(path.join(ROOT, 'src/ui'))) fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
    for (const re of bad) if (re.test(l)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${l.trim().slice(0, 110)}`);
  });
  assert.deepEqual(hits, []);
});

test('an inconclusive slip check is plain information', () => {
  const t = codeText('slip-detection-unreliable', {});
  assert.match(t, /The take is used\./);
  assert.doesNotMatch(t, /unverified|left out|excluded/);
  assert.equal(measurementCodeShort('slip-detection-unreliable'), 'slip check incomplete');
});

test('the Design view counts unverified takes as usable', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/views/design.js'), 'utf8');
  assert.doesNotMatch(src, /isUnverified/, 'no unverified filter on the design inputs');
  assert.doesNotMatch(src, /All takes are unverified/);
});

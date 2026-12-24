// ux-spec §3.9.1 source lines: generated verbatim; every id the UI uses names an existing spec row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOURCE_LINES } from '../../../src/ui/sources.js';
import { SRC, sourceLine } from '../../../src/ui/sourceline.js';
import { parseSources } from '../../../src/ui/tools/sync-glossary.js';

test('sources.js equals ux-spec §3.9.1 verbatim (run the glossary sync after a spec change)', () => {
  const spec = readFileSync(new URL('../../../docs/ux-spec.md', import.meta.url), 'utf8');
  assert.deepEqual(Object.entries(SOURCE_LINES), parseSources(spec));
});

test('every SRC id names a §3.9.1 row; values and slots are filled, markdown stripped', () => {
  for (const [id, label] of Object.entries(SRC)) assert.ok(SOURCE_LINES[label], `${id}: "${label}" is not a §3.9.1 row`);
  const b = sourceLine('baseLatency', { value: '21.3 ms', vars: { frames: 1024, rate: '48 000 Hz' } });
  assert.match(b, /^21\.3 ms\. Reported by the browser \(AudioContext\.baseLatency, 1024 frames at 48 000 Hz\)/);
  assert.doesNotMatch(b, /`/);
  assert.match(sourceLine('baseLatency'), /\{frames\} frames at \{rate\}/, 'an unfilled slot stays visible');
});

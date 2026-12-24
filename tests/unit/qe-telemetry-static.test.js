// QE D-059 / AD §67 TL-4 remainder (static): telemetry is write-only for the page and read-only for agents.
//   - the chain tool (tests/live/chain_snapshot.py, chain_gain.py) and the engine (src/engine/**) never read telemetry-*.jsonl;
//   - tests/live/telemetry_summary.py has no write path (no open for writing, no os.remove/replace/rename/write, no shutil);
//   - tests/serve.py writes only telemetry files under TELEMETRY_DIR and never names chain-go.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(js|mjs)$/.test(n) ? [p] : []; });
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const code = (s) => s.split('\n').filter((l) => !/^\s*(#|\/\/)/.test(l)).join('\n');

test('TL-4: the chain tool and the engine never read the telemetry log', () => {
  const files = ['tests/live/chain_snapshot.py', 'tests/live/chain_gain.py', ...walk(join(ROOT, 'src', 'engine')).map((p) => relative(ROOT, p))];
  const hits = files.filter((f) => /telemetry-[^'"\s]*\.jsonl|telemetry_summary|tests\/live\/out\/telemetry/.test(code(read(f))));
  assert.deepEqual(hits, []);
});

test('TL-4: telemetry_summary.py has no write path', () => {
  const s = code(read('tests/live/telemetry_summary.py'));
  for (const re of [/open\([^)]*['"][wax+]/, /\.write\(/, /os\.(remove|unlink|replace|rename|makedirs|mkdir|truncate)/, /shutil/, /json\.dump\(/, /subprocess/])
    assert.doesNotMatch(s, re, String(re));
});

test('TL-3: serve.py writes telemetry only under TELEMETRY_DIR, by a fixed name, and never chain-go.json', () => {
  const s = code(read('tests/serve.py'));
  assert.doesNotMatch(s, /chain-go/);
  assert.match(s, /os\.path\.join\(TELEMETRY_DIR, f"telemetry-\{sid\}\.jsonl"\)/, 'the fixed name');
  assert.match(s, /_SESSION_RE\.fullmatch/, 'TM-1');
  assert.match(s, /O_NOFOLLOW/, 'TM-3');
  const writes = [...s.matchAll(/os\.open\(|open\([^)]*['"][wa]/g)].length;
  assert.equal(writes, 1, 'exactly one write site (the telemetry append)');
});

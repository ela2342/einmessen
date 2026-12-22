#!/usr/bin/env node
// Regenerates the GLOSSARY block of src/ui/tips.js from docs/ux-spec.md §3.3 (verbatim texts, ux-spec §3.2).
//   nix shell nixpkgs#nodejs --command node src/ui/tools/sync-glossary.js
// tests/unit/ui/tips.test.js fails whenever the two differ. Node only (never loaded by the app).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export function parseGlossary(md) {
  const sec = md.slice(md.indexOf('### 3.3 Glossary'), md.indexOf('## 4. Plot conventions'));
  const out = []; let group = null;
  for (const line of sec.split('\n')) {
    const g = /^\*\*(.+)\*\*$/.exec(line.trim()); if (g) { group = g[1]; continue; }
    const m = /^\| `([a-z0-9.-]+)` \| (.*?) \| (.*?) \| (.*?) \|$/.exec(line);
    if (m) out.push([m[1], { group, title: m[2], short: m[3], ...(m[4] && m[4] !== '—' ? { why: m[4] } : {}) }]);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const entries = parseGlossary(readFileSync(join(ROOT, 'docs/ux-spec.md'), 'utf8'));
  const p = join(ROOT, 'src/ui/tips.js');
  const s = readFileSync(p, 'utf8');
  const head = 'export const GLOSSARY = {\n', end = '};\n/* glossary:end */';
  const a = s.indexOf(head) + head.length, b = s.indexOf(end);
  const body = entries.map(([k, e]) => `  ${JSON.stringify(k)}: ${JSON.stringify(e)},\n`).join('');
  writeFileSync(p, s.slice(0, a) + body + s.slice(b));
  console.log(`glossary: ${entries.length} entries written to src/ui/tips.js`);
}

#!/usr/bin/env node
// Regenerates the GLOSSARY block (and GROUPS) of src/ui/tips.js from docs/ux-spec.md (verbatim texts, ux-spec §3.2):
//   §3.3 glossary tables (4 columns: key | term | short | why) under bold group headings → { group, title, short, why? }
//   §3.4 learn table (3 columns: key | learn | related keys)                               → { learn, related[] }
//   nix shell nixpkgs#nodejs --command node src/ui/tools/sync-glossary.js
// tests/unit/ui/tips.test.js fails whenever tips.js and the spec differ. Node only (never loaded by the app).
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function section(md, startRe, endRe) {
  const a = md.search(startRe);
  if (a < 0) return '';
  const rest = md.slice(a + 1);
  const b = rest.search(endRe);
  return b < 0 ? md.slice(a) : md.slice(a, a + 1 + b);
}

/** §3.3 → { entries: [[key, entry]], groups: [names in order] } */
export function parseGlossary(md) {
  const sec = section(md, /^### 3\.3 /m, /^### 3\.4 |^## 4\. /m);
  const out = [], groups = [];
  let group = null;
  for (const line of sec.split('\n')) {
    const g = /^\*\*(.+?)\*\*\s*$/.exec(line.trim());
    if (g) { group = g[1]; if (!groups.includes(group)) groups.push(group); continue; }
    const m = /^\| `([a-z0-9.-]+)` \| (.*?) \| (.*?) \| (.*?) \|$/.exec(line);
    if (m) out.push([m[1], { group, title: m[2], short: m[3], ...(m[4] && m[4] !== '—' ? { why: m[4] } : {}) }]);
  }
  return { entries: out, groups };
}

/** §3.4 → Map key → { learn, related } */
export function parseLearn(md) {
  const sec = section(md, /^### 3\.4 /m, /^### 3\.5 |^## 4\. /m);
  const out = new Map();
  for (const line of sec.split('\n')) {
    const m = /^\| `([a-z0-9.-]+)` \| (.*?) \| (.*?) \|$/.exec(line);
    if (!m) continue;
    const related = [...m[3].matchAll(/`([a-z0-9.-]+)`/g)].map((x) => x[1]);
    out.set(m[1], { learn: m[2], related });
  }
  return out;
}

/** Glossary entries with learn/related merged in. */
export function buildGlossary(md) {
  const { entries, groups } = parseGlossary(md);
  const learn = parseLearn(md);
  return { groups, entries: entries.map(([k, e]) => [k, learn.has(k) ? { ...e, ...learn.get(k) } : e]) };
}

/** §3.9.1 → [[value label, source line]] (verbatim; the tooltip's third part, filled with the actual number at runtime). */
export function parseSources(md) {
  const sec = section(md, /^#### 3\.9\.1 /m, /^#### 3\.9\.2 |^### 3\.10 /m);
  const out = [];
  for (const line of sec.split('\n')) {
    const m = /^\| (.+?) \| (.+) \|$/.exec(line);
    if (!m || m[1] === 'Value (where shown)' || /^-+$/.test(m[1].replace(/\|/g, '').trim())) continue;
    out.push([m[1], m[2]]);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { entries, groups } = buildGlossary(readFileSync(join(ROOT, 'docs/ux-spec.md'), 'utf8'));
  const p = join(ROOT, 'src/ui/tips.js');
  let s = readFileSync(p, 'utf8');
  const head = 'export const GLOSSARY = {\n', end = '};\n/* glossary:end */';
  const a = s.indexOf(head) + head.length, b = s.indexOf(end);
  s = s.slice(0, a) + entries.map(([k, e]) => `  ${JSON.stringify(k)}: ${JSON.stringify(e)},\n`).join('') + s.slice(b);
  s = s.replace(/export const GROUPS = \[[^\]]*\];/, `export const GROUPS = ${JSON.stringify([...new Set([...groups, 'App'])])   /* App: UI_TIPS group; the spec has its own App heading since v1.43 */};`);
  writeFileSync(p, s);
  const src = parseSources(readFileSync(join(ROOT, 'docs/ux-spec.md'), 'utf8'));
  writeFileSync(join(ROOT, 'src/ui/sources.js'), `// GENERATED from docs/ux-spec.md §3.9.1 by src/ui/tools/sync-glossary.js: do not edit by hand (tests/unit/ui/sources.test.js).\n`
    + `// The tooltip's third part (§3.9): where a displayed number comes from. Keyed by the spec's "Value (where shown)" column.\n`
    + `export const SOURCE_LINES = {\n${src.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('')}};\n`);
  console.log(`sources: ${src.length} lines → src/ui/sources.js`);
  console.log(`glossary: ${entries.length} entries (${entries.filter(([, e]) => e.learn).length} with learn), ${groups.length} groups → src/ui/tips.js`);
}

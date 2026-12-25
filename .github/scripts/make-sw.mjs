#!/usr/bin/env node
// Generate <site>/sw.js from sw-template.js with a precache manifest of EVERY file in <site> (path + SHA-256) and the
// commit as the cache version. Also marks <site>/version.json with "sw": true (the page registers only then).
//   node .github/scripts/make-sw.mjs <site-dir> <commit-sha>
import { readFileSync, writeFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export function siteManifest(site) {
  const out = [];
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else out.push(p); } };
  walk(site);
  return out.map((p) => relative(site, p).split(sep).join('/')).filter((r) => r !== 'sw.js')
    .map((r) => [r, createHash('sha256').update(readFileSync(join(site, r))).digest('hex')]);
}

export function makeSw(site, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`commit must be a full 40-hex sha, got '${sha}'`);
  const vpath = join(site, 'version.json');
  const v = JSON.parse(readFileSync(vpath, 'utf8'));
  if (v.commit !== sha) throw new Error('version.json commit differs from the sw commit');
  writeFileSync(vpath, JSON.stringify({ ...v, sw: true }) + '\n');      // before the manifest: its hash is the final one
  const manifest = siteManifest(site);
  const tpl = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'sw-template.js'), 'utf8');
  const sw = tpl.replace('__SHA__', JSON.stringify(sha)).replace('__MANIFEST__', JSON.stringify(manifest));
  writeFileSync(join(site, 'sw.js'), sw);
  return { files: manifest.length, bytes: manifest.reduce((s, [r]) => s + statSync(join(site, r)).size, 0) };
}

// run as a script (realpath: /tmp is a symlink on macOS, and the module URL is the resolved path)
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const [site, sha] = process.argv.slice(2);
  const r = makeSw(site, sha);
  console.log(`sw.js: ${r.files} files, ${(r.bytes / 1e6).toFixed(1)} MB precached (cache einmessen-${sha.slice(0, 12)}…)`);
}

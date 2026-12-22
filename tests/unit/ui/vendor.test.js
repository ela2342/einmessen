// vendor/README.md pins every vendored file by SHA-256 (D-012). This test re-hashes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const VENDOR = join(ROOT, 'vendor');

function pins() {
  const md = readFileSync(join(VENDOR, 'README.md'), 'utf8');
  const block = md.slice(md.indexOf('<!-- sha256:begin -->'), md.indexOf('<!-- sha256:end -->'));
  return [...block.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map((m) => ({ hash: m[1], path: m[2] }));
}

function listFiles(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'pyodide') listFiles(p, out); }
    else if (n !== 'README.md' && n !== '.DS_Store') out.push(relative(VENDOR, p));
  }
  return out;
}

test('every pinned vendor file matches its SHA-256', () => {
  const list = pins();
  assert.ok(list.length >= 6, 'pin table found');
  for (const { hash, path } of list) {
    const got = createHash('sha256').update(readFileSync(join(VENDOR, path))).digest('hex');
    assert.equal(got, hash, path);
  }
});

test('no unpinned files in vendor/ (outside vendor/pyodide/)', () => {
  const pinned = new Set(pins().map((p) => p.path));
  for (const f of listFiles(VENDOR)) assert.ok(pinned.has(f), `unpinned vendor file: ${f}`);
});

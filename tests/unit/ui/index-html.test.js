// index.html: the CSP pins the import map by SHA-256; every import map target and stylesheet exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

test('CSP script-src contains the SHA-256 of the inline import map', () => {
  const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1];
  const h = createHash('sha256').update(map).digest('base64');
  assert.match(html, new RegExp(`script-src[^;]*'sha256-${h.replace(/[+/=]/g, '\\$&')}'`));
  const imports = JSON.parse(map).imports;
  assert.deepEqual(Object.keys(imports).sort(), ['htm', 'preact', 'preact/hooks', 'uplot']);
  for (const p of Object.values(imports)) assert.ok(existsSync(join(ROOT, p)), p);
});

test('no inline scripts other than the import map; all local assets exist', () => {
  const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  for (const [, attrs, body] of scripts) if (!/importmap/.test(attrs)) assert.equal(body.trim(), '', 'inline script');
  for (const [, href] of html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) assert.ok(existsSync(join(ROOT, href)), href);
  assert.ok(!/\stitle=/.test(html), 'no title= attributes (ux-spec §3)');
});

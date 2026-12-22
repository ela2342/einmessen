// Tooltip dictionary (architecture §5.4, ux-spec §3.2): glossary verbatim from ux-spec §3.3; every key used by the UI exists.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOSSARY, UI_TIPS, TIPS, GROUPS } from '../../../src/ui/tips.js';
import { placeTip, renderTip } from '../../../src/ui/tooltip.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

function specGlossary() {
  const src = readFileSync(join(ROOT, 'docs/ux-spec.md'), 'utf8');
  const sec = src.slice(src.indexOf('### 3.3 Glossary'), src.indexOf('## 4. Plot conventions'));
  const out = {}; let group = null;
  for (const line of sec.split('\n')) {
    const g = /^\*\*(.+)\*\*$/.exec(line.trim()); if (g) { group = g[1]; continue; }
    const m = /^\| `([a-z0-9.-]+)` \| (.*?) \| (.*?) \| (.*?) \|$/.exec(line);
    if (m) out[m[1]] = { group, title: m[2], short: m[3], why: m[4] === '—' ? undefined : m[4] };
  }
  return out;
}

test('GLOSSARY equals ux-spec §3.3 verbatim (keys, groups, texts)', () => {
  const spec = specGlossary();
  assert.ok(Object.keys(spec).length > 90, 'spec table parsed');
  assert.deepEqual(Object.keys(GLOSSARY).sort(), Object.keys(spec).sort());
  for (const [k, s] of Object.entries(spec)) {
    const t = GLOSSARY[k];
    assert.equal(t.group, s.group, `${k} group`); assert.equal(t.title, s.title, `${k} title`);
    assert.equal(t.short, s.short, `${k} short`); assert.equal(t.why, s.why, `${k} why`);
  }
});

test('UI_TIPS do not override glossary keys; every entry is well-formed', () => {
  for (const k of Object.keys(UI_TIPS)) assert.ok(!(k in GLOSSARY), `${k} shadows a glossary key`);
  for (const [k, t] of Object.entries(TIPS)) {
    assert.ok(GROUPS.includes(t.group), `${k}: group ${t.group}`);
    assert.ok(t.title && t.short, `${k}: title + short`);
  }
  const VERBATIM = new Set(['term.local-only']);   // text given verbatim elsewhere in ux-spec (§1.2)
  for (const [k, t] of Object.entries(UI_TIPS)) if (!VERBATIM.has(k)) assert.ok(t.short.length <= 90, `${k}: short line > 90 characters (ux-spec §3.2): ${t.short.length}`);
});

function srcFiles(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) srcFiles(p, out); else if (n.endsWith('.js') && n !== 'tips.js') out.push(p);
  }
  return out;
}

test('every data-tip / tip key referenced in src/ui exists', () => {
  const used = new Set();
  for (const f of srcFiles(join(ROOT, 'src/ui'))) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/(?:data-tip|tip)=\\?"([a-z][a-z0-9.-]+)"/g)) used.add(m[1]);
    for (const m of s.matchAll(/tip:\s*'([a-z][a-z0-9.-]+)'/g)) used.add(m[1]);
    assert.ok(!/\stitle=/.test(s), `${f}: title= attribute (ux-spec §3: tooltips only)`);
  }
  assert.ok(used.size > 10);
  for (const k of used) if (!/^(nav|ctl|term|metric|status)\./.test(k)) used.delete(k);
  for (const k of used) assert.ok(k in TIPS, `unknown tip key ${k}`);
});

test('placement: above by default, flips below at the top edge, clamps horizontally', () => {
  const vp = { width: 1000, height: 800 }, tip = { width: 300, height: 60 };
  assert.deepEqual(placeTip({ top: 400, bottom: 420, left: 100, width: 100 }, tip, vp), { left: 4, top: 332, side: 'top' });
  assert.equal(placeTip({ top: 10, bottom: 30, left: 500, width: 20 }, tip, vp).side, 'bottom');
  assert.equal(placeTip({ top: 400, bottom: 420, left: 950, width: 40 }, tip, vp).left, 696);
});

test('renderTip escapes and shows reason/value lines', () => {
  const h = renderTip('ctl.stop', { value: '<b>', reason: 'x & y' });
  assert.ok(h.includes('STOP') && h.includes('&lt;b&gt;') && h.includes('x &amp; y'));
  assert.ok(renderTip('nope.key').includes('Missing tooltip'));
});

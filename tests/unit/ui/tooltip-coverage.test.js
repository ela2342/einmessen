// D-038 / BUG-010: every interactive element in the UI templates carries a tooltip — on the element itself, via the
// Button/StartButton `tip` prop, or through an enclosing <label data-tip> (the tooltip trigger is closest('[data-tip]')).
// Static scan of the htm templates in src/ui (the E2E sweep U-TIP checks the rendered DOM as well).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPS } from '../../../src/ui/tips.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const files = (d, out = []) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) { if (n !== 'dev' && n !== 'tools') files(p, out); } else if (n.endsWith('.js')) out.push(p); } return out; };

/** End of an opening tag starting at i, skipping `${…}` expressions and quoted strings (arrow functions contain '>'). */
function tagEnd(src, i) {
  let depth = 0, q = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (q) { if (c === q && src[j - 1] !== '\\') q = null; continue; }
    if (depth > 0 && (c === '"' || c === "'" || c === '`')) { q = c; continue; }
    if (c === '$' && src[j + 1] === '{') { depth++; j++; continue; }
    if (c === '{' && depth > 0) { depth++; continue; }
    if (c === '}' && depth > 0) { depth--; continue; }
    if (c === '>' && depth === 0) return j;
  }
  return src.length;
}

/** Interactive opening tags: <button …>, <input …>, <select …>, <textarea …>, <a …>, any tag with tabindex="0". */
function interactiveTags(src) {
  const out = [];
  for (const m of src.matchAll(/<([a-z]+)\b/g)) {
    const end = tagEnd(src, m.index);
    const text = src.slice(m.index, end + 1);
    if (/^(button|input|select|textarea|a)$/.test(m[1]) || /tabindex="0"/.test(text)) out.push({ tag: m[1], text, at: m.index });
  }
  return out;
}

function coveredByLabel(src, at) {
  const open = src.lastIndexOf('<label', at), close = src.lastIndexOf('</label>', at);
  if (open < 0 || open < close) return false;
  return /data-tip=/.test(src.slice(open, tagEnd(src, open)));
}

function coveredByParent(src, at) {
  // elements nested directly in a row/cell that carries data-tip (e.g. param rows, setup checks)
  const before = src.slice(Math.max(0, at - 400), at);
  const lastOpen = before.lastIndexOf('<div class="param-row" data-tip=');
  const lastClose = before.lastIndexOf('</div>');
  return lastOpen >= 0 && lastOpen > lastClose;
}

test('every interactive element in src/ui templates has a tooltip (BUG-010)', () => {
  const misses = [];
  for (const f of files(join(ROOT, 'src/ui'))) {
    const src = readFileSync(f, 'utf8');
    for (const t of interactiveTags(src)) {
      if (/data-tip=/.test(t.text)) continue;
      if (/\shidden[\s>]/.test(t.text) || /type="file"/.test(t.text) || /type="radio"/.test(t.text) && coveredByLabel(src, t.at)) continue;
      if (t.tag === 'a' && /href=\$\{`#\/\$\{v\}`\}/.test(t.text)) continue;   // help-panel navigation links: text is the view name
      if (coveredByLabel(src, t.at) || coveredByParent(src, t.at)) continue;
      const line = src.slice(0, t.at).split('\n').length;
      misses.push(`${relative(ROOT, f)}:${line} ${t.text.slice(0, 90)}`);
    }
    // Button/StartButton components need the tip prop
    for (const m of src.matchAll(/<\$\{(Button|StartButton)\}([^>]*)>/g)) {
      if (!/\btip=/.test(m[2])) misses.push(`${relative(ROOT, f)}: <${m[1]}> without tip: ${m[2].slice(0, 80)}`);
    }
  }
  assert.deepEqual(misses, [], `interactive elements without a tooltip:\n${misses.join('\n')}`);
});

test('the BUG-010 cases are covered: design group toggles, latency budget, focusable plot container', () => {
  const d = readFileSync(join(ROOT, 'src/ui/views/design.js'), 'utf8');
  assert.match(d, /class="param-head"[^>]*data-tip=/);
  assert.match(d, /data-tip="ctl.latency-budget"/);
  assert.ok('ctl.latency-budget' in TIPS);
  const g = readFileSync(join(ROOT, 'src/ui/plot/group.js'), 'utf8');
  assert.match(g, /root\.dataset\.tip = 'ctl\.plot'/);
});

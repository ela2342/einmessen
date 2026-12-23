// BUG-019: reactions to a pointer press that change layout must wait until the press (and its click) is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deferUntilPressEnds } from '../../../src/ui/press.js';

function fakeDoc() {
  const l = {};
  return { addEventListener: (t, f) => { (l[t] ||= new Set()).add(f); }, removeEventListener: (t, f) => l[t]?.delete(f), fire: (t) => [...(l[t] || [])].forEach((f) => f({ type: t })) };
}

test('deferUntilPressEnds: immediate without a press; after pointerup + a tick during a press', async () => {
  const doc = fakeDoc();
  let n = 0;
  deferUntilPressEnds(() => n++, { type: 'focusin' }, doc);
  assert.equal(n, 1, 'keyboard focus: immediate');
  deferUntilPressEnds(() => n++, { type: 'pointerdown' }, doc);
  assert.equal(n, 1, 'not during the press');
  doc.fire('pointerup');
  assert.equal(n, 1, 'not before the click of this release');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(n, 2, 'after the release and its click');
});

test('no press-time handler in the views changes layout directly (BUG-019 guard)', () => {
  const dir = new URL('../../../src/ui/views/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/on(?:PointerDown|MouseDown|FocusIn)=\$\{([^}]*)\}/g)) {
      const h = m[1];
      if (/^\s*work\s*$/.test(h)) continue;   // Setup sections: work() defers itself
      assert.match(h, /deferUntilPressEnds|e\.target === e\.currentTarget/, `${f}: press handler must defer layout changes: ${h.slice(0, 80)}`);
    }
  }
});

test('BUG-022: the start guard accepts the very first click (even at page time < 1 s) and drops a second within 1 s', async () => {
  const { guardAccepts } = await import('../../../src/ui/press.js');
  assert.equal(guardAccepts(-Infinity, 120), true, 'first click 120 ms after load');
  assert.equal(guardAccepts(120, 700), false, 'double click');
  assert.equal(guardAccepts(120, 1120), true);
  const src = readFileSync(new URL('../../../src/ui/components/safety.js', import.meta.url), 'utf8');
  assert.match(src, /useRef\(-Infinity\)/); assert.match(src, /start-ignored/);
});

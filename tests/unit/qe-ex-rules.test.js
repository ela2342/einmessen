// QE, independent of tests/unit/ui/livetf.test.js: AD §24 EX-1 / EX-2 as a static scan of src/ui (complemented at run time by
// tests/e2e/live_checks.py: hover/scroll/Tab → no keepAlive; an untrusted click on +120 s → no extend).
//   EX-1 engine extend() only inside services/livetf.js extendFromButton; extendFromButton only from an onClick handler.
//   EX-2 keepAlive() only in extendFromButton/userAction; userAction and the control setters only from onClick/onChange;
//        never from move/hover/scroll/wheel/key handlers, timers, effects or event listeners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const RETIRED_TIMERS = 'RETIRED (owner 2026-12-25: the live TF 10-min stop, the 120 s Extend, the 10-min sequence lapse and the 30-min ladder staleness are deleted) — kept as todo until the removal lands, then deleted';

const UI = fileURLToPath(new URL('../../src/ui/', import.meta.url));
const files = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : n.endsWith('.js') ? [p] : []; });
const SRC = files(UI).map((p) => ({ name: relative(UI, p), src: readFileSync(p, 'utf8') }));
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const ACTIONS = ['userAction', 'extendFromButton', 'setAveraging', 'resetAveraging', 'setSmoothing', 'freezeDelay'];
const FORBIDDEN_CONTEXT = /\b(setTimeout|setInterval|requestAnimationFrame|useEffect|useLayoutEffect|addEventListener|onPointerMove|onMouseMove|onMouseOver|onMouseEnter|onPointerEnter|onScroll|onWheel|onKeyDown|onKeyUp|onFocus|onFocusIn|onInput)\b/;

/** Body of `function name(` in src (balanced braces). */
function body(src, name) {
  const i = src.search(new RegExp(`function ${name}\\s*\\(`));
  if (i < 0) return null;
  let k = src.indexOf('{', i), depth = 0;
  for (let j = k; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(k, j + 1); }
  return null;
}

test('EX-1 (static): engine extend() is called only inside services/livetf.js extendFromButton', { todo: RETIRED_TIMERS }, () => {
  for (const { name, src } of SRC) {
    const s = stripComments(src);
    const calls = [...s.matchAll(/\.extend\s*\(/g)].length;
    if (name !== join('services', 'livetf.js')) { assert.equal(calls, 0, `${name}: .extend( outside services/livetf.js`); continue; }
    const fb = body(s, 'extendFromButton');
    assert.ok(fb, 'extendFromButton exists');
    assert.equal([...fb.matchAll(/\.extend\s*\(/g)].length, 1, 'one extend() inside extendFromButton');
    assert.equal(calls, 1, 'no other extend() in services/livetf.js');
    assert.match(fb, /evt\.type !== 'click'/, 'requires a click event');
    assert.match(fb, /isTrusted === false/, 'refuses untrusted (script-dispatched) events');
  }
});

test('EX-2 (static): keepAlive() only in extendFromButton/userAction; userAction only from the control setters', { todo: RETIRED_TIMERS }, () => {
  const s = stripComments(SRC.find((f) => f.name === join('services', 'livetf.js')).src);
  for (const { name, src } of SRC) if (name !== join('services', 'livetf.js')) assert.doesNotMatch(stripComments(src), /keepAlive\s*\(/, `${name}: keepAlive outside the service`);
  const total = [...s.matchAll(/keepAlive\s*\(/g)].length;
  const inFb = [...body(s, 'extendFromButton').matchAll(/keepAlive\s*\(/g)].length, inUa = [...body(s, 'userAction').matchAll(/keepAlive\s*\(/g)].length;
  assert.equal(total, inFb + inUa, `keepAlive() outside extendFromButton/userAction (${total} total)`);
  const uaCallers = ['setAveraging', 'resetAveraging', 'setSmoothing', 'freezeDelay'];
  const calls = [...s.matchAll(/(?<!function )userAction\s*\(\s*\)/g)].length;
  const allowed = uaCallers.reduce((n, f) => n + [...(body(s, f) || '').matchAll(/userAction\s*\(\s*\)/g)].length, 0);
  assert.equal(calls, allowed, 'userAction() called only from the control setters inside the service');
  for (const f of uaCallers) assert.ok(body(s, f) && /userAction\s*\(\s*\)/.test(body(s, f)), `${f} counts as a deliberate action`);
});

test('EX-1/EX-2 (static): in the views every live-TF action runs from an onClick/onChange handler, never from timers, effects, hover/scroll/key handlers', { todo: RETIRED_TIMERS }, () => {
  let n = 0;
  for (const { name, src } of SRC) {
    if (name === join('services', 'livetf.js')) continue;
    const lines = stripComments(src).split('\n');
    lines.forEach((line, i) => {
      for (const a of ACTIONS) {
        for (const m of line.matchAll(new RegExp(`\\b${a}\\s*\\(`, 'g'))) {
          n++;
          const before = line.slice(0, m.index);
          const handler = [...before.matchAll(/\b(on[A-Z]\w*)=\$\{/g)].pop();
          assert.ok(handler, `${name}:${i + 1} ${a}() not inside a JSX handler`);
          const h = handler[1];
          assert.ok(h === 'onClick' || h === 'onChange', `${name}:${i + 1} ${a}() inside ${h}`);
          if (a === 'extendFromButton') assert.equal(h, 'onClick', `${name}:${i + 1} extendFromButton must be onClick`);
          assert.doesNotMatch(line.slice(handler.index, m.index), FORBIDDEN_CONTEXT, `${name}:${i + 1} ${a}() wrapped in a timer/effect/listener`);
        }
      }
    });
    // aliasing the service (const x = services.liveTf; x.userAction()) would hide calls from this scan
    assert.doesNotMatch(stripComments(src), /=\s*services\.liveTf\s*[;,\n]/, `${name}: services.liveTf aliased`);
    assert.doesNotMatch(stripComments(src), /\{[^}]*\b(userAction|extendFromButton|keepAlive)\b[^}]*\}\s*=\s*services\.liveTf/, `${name}: live-TF actions destructured`);
  }
  assert.ok(n >= 8, `found ${n} call sites (the scan must see them)`);
});

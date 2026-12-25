// BUG-100 follow-up (QE, 2026-12-25): below ~820 px viewport height the dock is a strip, and the strip had no A·C·Z and
// no Slow·Fast switch (the owner's laptop, ≈1440×780: "I can't set einmessen to Z"). The switches must render in every
// dock size. The layout check itself (switch count and a Z click at 1366×768 and 1440×780) needs a browser; this pins the
// render path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../../src/ui/components/dock.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../../../src/styles/components.css', import.meta.url), 'utf8');

test('BUG-100: the A·C·Z and Slow·Fast switches are rendered in every dock size, the strip included', () => {
  const lines = src.split('\n');
  const i = lines.findIndex((l) => l.includes('data-testid="spl-choices"'));
  assert.ok(i > 0, 'spl-choices block exists');
  // the block opens at the SplBlock's top level (a plain `<div`, not a branch of a size ternary)
  assert.match(lines[i], /^\s*<div class="spl-choices small" data-testid="spl-choices">/);
  assert.match(lines[i - 1], /`\}\s*$/, 'the line before closes the unit-line ternary, so the switches sit outside it');
  const block = lines.slice(i, i + 4).join('\n');
  for (const w of ['A', 'C', 'Z']) assert.ok(block.includes("['A', 'C', 'Z']"), w);
  assert.ok(block.includes("[['S', 'Slow'], ['F', 'Fast']]"));
  assert.ok(block.includes('spl-weighting-${w}') && block.includes('spl-time-${t}'));
  assert.ok(!/size\s*[!=]==\s*'strip'/.test(block), 'no size condition on the switches');
});

test('BUG-100: the strip SPL column fits its content (the switches are never clipped)', () => {
  assert.match(css, /\.dock\.strip\s*\{\s*grid-template-columns:\s*max-content minmax\(0, 1fr\);/);
  assert.match(css, /\.dock\.strip \.spl-choices\s*\{[^}]*flex-direction:\s*column/);
});

test('team-lead/AD (heartbeat trips under load): live events are coalesced into one flush per animation frame; the stale note keys on any event', () => {
  const i = src.indexOf('const sub = subscribeLive(services.audio.adapter, (x) => {');
  assert.ok(i > 0);
  const cb = src.slice(i, src.indexOf('},', i));
  assert.match(cb, /pending = x; lastAt = Date\.now\(\);/, 'every event records its receipt time');
  assert.match(cb, /if \(!scheduled\) scheduled = raf\(flush\);/, 'and schedules at most one flush');
  assert.doesNotMatch(cb, /liveMeterListeners|liveSlmListeners|setLive\(/, 'no listener call or render per event');
  assert.match(src, /setLive\(\{ \.\.\.x, at: lastAt \}\)/);
  assert.match(src, /const staleS = open && live && Number\.isFinite\(live\.at\)/, 'the stale note follows the pipeline, not the chosen figure (UX v1.177: Z-wide warm-up is not a dead feed)');
});

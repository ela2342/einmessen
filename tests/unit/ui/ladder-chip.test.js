// BUG-122 (CI gate run 51831933019): the ladder grid showed the raw engine code ("✕ capture-gap Tops L"). Every verdict or
// stop code gets a readable chip; unknown codes say "stopped"; the raw code never appears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladderStopShort, ladderVerdictText, LADDER_VERDICT_SHORT } from '../../../src/ui/services/ladder.js';
import { MEASUREMENT_TEXT_CODES } from '../../../src/ui/measurement-texts.js';

const src = readFileSync(new URL('../../../src/ui/services/ladder.js', import.meta.url), 'utf8');
const abortCodes = [...new Set([...src.matchAll(/case '([a-z0-9-]+)'/g)].map((m) => m[1]))];

test('BUG-122: capture-gap reads "audio dropout" in the ladder chip', () => {
  assert.equal(ladderStopShort('capture-gap'), 'audio dropout');
  assert.equal(ladderVerdictText({ verdict: 'capture-gap' }).text, '✕ audio dropout');
});

test('BUG-122: no ladder verdict or stop code is ever shown raw; unknown → "stopped"', () => {
  const codes = [...new Set([...abortCodes, ...Object.keys(LADDER_VERDICT_SHORT), ...MEASUREMENT_TEXT_CODES, 'chain-wait-timeout', 'chain-pause-ended', 'some-new-code'])];
  assert.ok(abortCodes.length >= 15, `the scan sees the abort switch (${abortCodes.length})`);
  for (const c of codes) {
    const t = ladderStopShort(c);
    assert.notEqual(t, c, c);
    assert.doesNotMatch(t, /^[a-z0-9]+(-[a-z0-9]+)+$/, `${c} → "${t}" looks like a code`);
    assert.equal(ladderVerdictText({ verdict: c }).text, `✕ ${t}`);
  }
  assert.equal(ladderStopShort('some-new-code'), 'stopped');
  assert.equal(ladderStopShort(null), 'stopped');
});

test('BUG-122 (static): the ladder grid never interpolates the raw error code', () => {
  const view = readFileSync(new URL('../../../src/ui/components/ladder.js', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /\$\{lad\.error\?\.code/, 'components/ladder.js prints lad.error.code raw');
});

test('AD (gate red): a watchdog stop after the output gate muted (page too busy) names that cause, not the chain', async () => {
  const { ladderAbortText, gateTrippedText } = await import('../../../src/ui/services/ladder.js');
  const nameOf = () => 'Tops L';
  const plain = ladderAbortText({ code: 'watchdog-tripped', channel: 0, levelDbfs: -53.4 }, nameOf).text;
  assert.match(plain, /^✕ Stopped by the acoustic watchdog on Tops L at −53\.4 dBFS\. Check the chain/);
  const busy = ladderAbortText({ code: 'watchdog-tripped', channel: 0, levelDbfs: -53.4 }, nameOf, { gateTripped: true }).text;
  assert.equal(busy, gateTrippedText('Tops L', ' at −53.4 dBFS'));
  assert.match(busy, /too busy/); assert.doesNotMatch(busy, /Check the chain/);
});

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
  assert.equal(busy, "✕ Stopped on Tops L at −53.4 dBFS: einmessen's page stopped answering for a moment, so the output's safety gate muted the sound to be safe. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the level ladder. If it happens again, keep the session file and report it to the einmessen issue tracker (github.com/ela2342/einmessen/issues).");
  assert.doesNotMatch(busy, /Check the chain/);
  assert.equal(ladderAbortText({ code: 'gate-tripped', channel: 0 }, nameOf).text.startsWith("✕ Stopped on Tops L: einmessen's page stopped answering"), true, 'without a level, no " at … dBFS"');
  const { measurementCodeText } = await import('../../../src/ui/measurement-texts.js');
  assert.equal(measurementCodeText('gate-tripped'), "einmessen's page stopped answering for a moment, so the output's safety gate muted the run to be safe. Close other heavy programs, then measure again.");
});

test("team-lead: a stopped driver's chip never says ok (2ae7040 showed '✕ ok' after a watchdog stop)", () => {
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: false }).text, '✕ stopped');
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: false, marginDb: 12 }).ok, false);
  for (const c of [...abortCodes, ...Object.keys(LADDER_VERDICT_SHORT), 'ok']) {
    const v = ladderVerdictText({ verdict: c, confirmed: false });
    assert.doesNotMatch(v.text, /\bok\b/, `${c} → ${v.text}`);
  }
});

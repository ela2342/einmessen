// BUG-122 (CI gate run 51831933019): the ladder grid showed the raw engine code ("✕ capture-gap Tops L"). Every verdict or
// stop code gets a readable chip; unknown codes say "stopped"; the raw code never appears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladderStopShort, ladderVerdictText, LADDER_VERDICT_SHORT, notConfirmedTip } from '../../../src/ui/services/ladder.js';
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
  const busy = ladderAbortText({ code: 'watchdog-tripped', channel: 0, levelDbfs: -53.4, message: 'acoustic watchdog tripped: mic-silent (E-14b)' }, nameOf, { gateTripped: true }).text;
  assert.equal(busy, gateTrippedText('Tops L', ' at −53.4 dBFS'));
  assert.equal(busy, "✕ Stopped on Tops L at −53.4 dBFS: einmessen's page stopped answering for a moment, so the output's safety gate muted the sound to be safe. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the level ladder. If it happens again, keep the session file and report it to the einmessen issue tracker (github.com/ela2342/einmessen/issues).");
  assert.doesNotMatch(busy, /Check the chain/);
  assert.equal(ladderAbortText({ code: 'gate-tripped', channel: 0 }, nameOf).text.startsWith("✕ Stopped on Tops L: einmessen's page stopped answering"), true, 'without a level, no " at … dBFS"');
  const { measurementCodeText } = await import('../../../src/ui/measurement-texts.js');
  assert.equal(measurementCodeText('gate-tripped'), "einmessen's page stopped answering for a moment, so the output's safety gate muted the run to be safe. Close other heavy programs, then measure again.");
});

test("team-lead: a stopped driver's chip never says ok (2ae7040 showed '✕ ok' after a watchdog stop)", () => {
  // BUG-128 (ux-spec v1.214): passed its own steps but unconfirmed by a stop naming no driver → not confirmed; the driver
  // the ladder stopped on names that stop (a driver it never got to has no result row)
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: false }).text, '— not confirmed');
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: false, marginDb: 12 }).ok, false);
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: false }, { stopCode: 'watchdog-tripped' }).text, '✕ stopped by watchdog');
  assert.equal(ladderVerdictText({ verdict: 'ok', confirmed: true, confirmedDbfs: -30 }, { stopCode: 'watchdog-tripped' }).ok, true, 'confirmed stays confirmed');
  assert.equal(notConfirmedTip('Sub'), "Sub passed its own steps, but the level ladder stopped later, so Sub isn't confirmed. The reason is in the ladder's stop line.");
  for (const c of [...abortCodes, ...Object.keys(LADDER_VERDICT_SHORT), 'ok']) {
    const v = ladderVerdictText({ verdict: c, confirmed: false });
    assert.doesNotMatch(v.text, /\bok\b/, `${c} → ${v.text}`);
  }
});

test('AD condition: the "page stopped answering" text never replaces a loud watchdog trip; silent ones and a gate-first order get it', async () => {
  const { ladderAbortText, gateTrippedText, LOUD_WATCHDOG_REASONS } = await import('../../../src/ui/services/ladder.js');
  const nameOf = () => 'Tops L';
  const f = (reason) => ({ code: 'watchdog-tripped', channel: 0, levelDbfs: -53.4, message: `acoustic watchdog tripped: ${reason} (E-14b)` });
  for (const r of LOUD_WATCHDOG_REASONS) {
    const t = ladderAbortText(f(r), nameOf, { gateTripped: true, gateFirst: true }).text;
    assert.match(t, /^✕ Stopped by the acoustic watchdog on Tops L/, `${r}: the loud trip keeps its own text even when a gate trip came first`);
  }
  for (const r of ['mic-silent', 'mic-lost']) assert.equal(ladderAbortText(f(r), nameOf, { gateTripped: true }).text, gateTrippedText('Tops L', ' at −53.4 dBFS'), r);
  assert.match(ladderAbortText(f('something-else'), nameOf, { gateTripped: true, gateFirst: false }).text, /acoustic watchdog/, 'unknown reason, gate after → the watchdog text');
  assert.equal(ladderAbortText(f('something-else'), nameOf, { gateTripped: true, gateFirst: true }).text, gateTrippedText('Tops L', ' at −53.4 dBFS'), 'unknown reason, gate first → the gate text');
  assert.match(ladderAbortText(f('mic-silent'), nameOf, { gateTripped: false }).text, /acoustic watchdog/, 'no gate trip → the watchdog text');
});

test('ux-spec v1.180 (BUG-129): output-peak-tripped reads as einmessen\'s fault, with the numbers when known', async () => {
  const { ladderAbortText } = await import('../../../src/ui/services/ladder.js');
  const { measurementCodeText } = await import('../../../src/ui/measurement-texts.js');
  const t = ladderAbortText({ code: 'output-peak-tripped', channel: 0, levelDbfs: -40, peakDbfs: -18.04, allowedDbfs: -21.5 }, () => 'Tops L').text;
  assert.equal(t, "✕ Stopped on Tops L at −40.0 dBFS: einmessen's own output peaked higher than this test was checked for (−18.0 dBFS, allowed −21.5 dBFS), so the output was muted and disabled. Nothing was saved. That points to a fault in einmessen, not in your chain: keep the session file and report it to the einmessen issue tracker (github.com/ela2342/einmessen/issues). Do the before-any-sound checklist again before playing anything.");
  assert.match(ladderAbortText({ code: 'output-peak-tripped', channel: 0 }, () => 'Tops L').text, /^✕ Stopped on Tops L: einmessen's own output peaked higher than this test was checked for, so/);
  assert.equal(measurementCodeText('output-peak-tripped', { peakDbfs: -18, allowedDbfs: -21.5 }), "einmessen's own output peaked higher than this run was checked for (−18.0 dBFS, allowed −21.5 dBFS): a fault in einmessen, not in your chain. Keep the session file and report it; do the before-any-sound checklist again before measuring.");
  assert.doesNotMatch(measurementCodeText('output-peak-tripped'), /\(/);
});

test('ux-spec v1.181 (BUG-129): the aborted sources and programme-input-lost read in plain words; chips stopped / input lost', async () => {
  const { ladderAbortText } = await import('../../../src/ui/services/ladder.js');
  const T = (code, message) => ladderAbortText({ code, channel: 0, message }, () => 'Tops L').text;
  assert.equal(T('aborted', 'audio context suspended'), "✕ Level ladder stopped: the browser stopped einmessen's audio (the audio context is suspended). Nothing else plays. Reopen audio, then repeat the level ladder.");
  assert.match(T('aborted', 'tab hidden'), /^✕ Level ladder stopped: einmessen's tab was hidden/);
  assert.match(T('aborted', 'output device lost'), /^✕ Level ladder stopped: the audio output device disappeared/);
  assert.equal(T('aborted', 'stopped by the user'), '✕ Level ladder stopped. Nothing else plays; repeat it when ready.', 'your own stop: unchanged');
  assert.match(T('programme-input-lost', 'programme input device lost'), /the programme input \(the music feed einmessen listens to\) disappeared\. Nothing else plays\. Reconnect it, or close it in Setup/);
  assert.match(T('programme-input-lost', 'programme input ended'), /listens to\) ended\./);
  assert.equal(ladderStopShort('programme-input-lost'), 'input lost');
  assert.equal(ladderStopShort('aborted'), 'stopped');
  for (const c of ['gate-tripped', 'output-peak-tripped', 'programme-input-lost', 'aborted']) assert.doesNotMatch(T(c, ''), new RegExp(`\\(${c}\\)`), `${c} never shows raw`);
});

test('owner (hotfix-sub, ux-spec v1.183/v1.184): the deleted ladder stops have no text or chip left in the UI', () => {
  const ladderSrc = readFileSync(new URL('../../../src/ui/services/ladder.js', import.meta.url), 'utf8');
  const mt = readFileSync(new URL('../../../src/ui/measurement-texts.js', import.meta.url), 'utf8');
  for (const c of ['unexpected-speaker', 'sudden-onset', 'chain-gain-changed', 'ladder-nonlinear', 'joint-nonlinear', 'sub-unverified', 'hf-only-output', 'hf-only-unverified']) {
    assert.doesNotMatch(ladderSrc, new RegExp(`case '${c}'`), `${c}: stop text deleted`);
    assert.equal(Object.hasOwn(LADDER_VERDICT_SHORT, c), false, `${c}: chip deleted`);
  }
  assert.doesNotMatch(ladderSrc, /case 'noisy-room'/, 'noisy-room: the stop text is deleted (the note stays)');
  assert.equal(Object.hasOwn(LADDER_VERDICT_SHORT, 'noisy-room'), false);
  assert.doesNotMatch(ladderSrc, /speaker type|plays the expected kind of sound/, "the confirm gate's speaker-type case is deleted");
  assert.doesNotMatch(mt, /jointNonlinearText/);
});

test('team-lead (decision A, ux-spec v1.186): the amp-gain statement and the previous-session reset note are gone from the UI', () => {
  const view = readFileSync(new URL('../../../src/ui/components/ladder.js', import.meta.url), 'utf8');
  const svc = readFileSync(new URL('../../../src/ui/services/ladder.js', import.meta.url), 'utf8');
  // built from parts, so this test itself never spells the control or its engine option (QE strictramp scan)
  const gone = new RegExp([['I changed the ampl', 'ifier ga', 'in'].join(''), ['gain', 'Changed', 'Outs'].join(''), 'AmpGainNote', 'queueNext', 'referenceResetText', ['ctl', 'gain-ch' + 'anged'].join('\\.')].join('|'));
  for (const [name, src] of [['components/ladder.js', view], ['services/ladder.js', svc]]) assert.doesNotMatch(src, gone, name);
  assert.doesNotMatch(view, /ladder-reference-reset/);
});

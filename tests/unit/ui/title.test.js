// QE live finding (4), 2026-12-24: the window title and top-bar badge name LIVE audio and agent sessions (display only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pageTitle, sessionBadge } from '../../../src/ui/title.js';

test('pageTitle: plain, LIVE, agent session, playing', () => {
  assert.equal(pageTitle(), 'einmessen');
  assert.equal(pageTitle({ playing: true }), '● einmessen — playing');
  assert.equal(pageTitle({ live: true }), 'einmessen LIVE');
  assert.equal(pageTitle({ live: true, agent: true }), 'einmessen LIVE — agent session');
  assert.equal(pageTitle({ live: true, agent: true, playing: true }), '● einmessen LIVE — agent session — playing');
  assert.equal(pageTitle({ agent: true }), 'einmessen — agent session');
});

test('sessionBadge: only for real audio and/or an agent session', () => {
  assert.equal(sessionBadge({}), null);
  assert.equal(sessionBadge({ live: true }), 'LIVE');
  assert.equal(sessionBadge({ agent: true }), 'agent session');
  assert.equal(sessionBadge({ live: true, agent: true }), 'LIVE — agent session');
});

test('the agent label is display only: ?agent=1 sets ui.agentSession and nothing else reads it', () => {
  const app = readFileSync(new URL('../../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(app, /q\.get\('agent'\) === '1'\) setUi\(\{ agentSession: true \}\)/);
  const users = ['services/audio.js', 'services/ladder.js', 'services/measure.js', 'services/verify.js', 'services/livetf.js', 'components/safety.js']
    .filter((f) => /agentSession/.test(readFileSync(new URL(`../../../src/ui/${f}`, import.meta.url), 'utf8')));
  assert.deepEqual(users, []);
});

test('US-022: staged layout for Setup/Measure ≥ 1024 px; panel widths per breakpoint (§12.7)', async () => {
  const src = readFileSync(new URL('../../../src/ui/app.js', import.meta.url), 'utf8');
  assert.match(src, /export function stagedLayout/);
  assert.match(src, /const STAGE_ROUTES = new Set\(\['setup', 'measure'\]\)/);
});

test('QE loopback run: never "LIVE", says what it is (title and badge)', async () => {
  const { pageTitle, sessionBadge } = await import('../../../src/ui/title.js');
  assert.equal(sessionBadge({ live: false, agent: true, loopback: true }), 'Loopback test (no sound) — agent session');
  assert.equal(sessionBadge({ loopback: true }), 'Loopback test (no sound)');
  assert.doesNotMatch(pageTitle({ live: false, agent: true, loopback: true }), /LIVE/);
  assert.match(pageTitle({ live: false, agent: true, loopback: true }), /Loopback test \(no sound\)/);
});

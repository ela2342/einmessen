import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../../src/ui/state/store.js';
import { stepBadges, setupStatus, readyToMeasure, deviceProblems, channelProblems } from '../../../src/ui/state/selectors.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions } from '../../../src/ui/services/measure.js';

const base = () => ({ ...initialState(), session: { ...makeSession('t'), positions: makePositions() } });
const open = (st, info = {}) => ({ ...st, audio: { ...st.audio, status: 'open', governor: { ...st.audio.governor, armed: true },
  openInfo: { sampleRate: 48000, maxOutChannels: 16, inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, ...info } } });

test('setup status and readiness', () => {
  const st = base();
  assert.equal(readyToMeasure(st), false);
  const o = open(st);
  assert.deepEqual(setupStatus(o), { devices: 'ok', channels: 'ok', mic: 'warn', safety: 'ok', noise: 'warn' });
  assert.equal(readyToMeasure(o), true);
  assert.equal(stepBadges(o).setup.glyph, '!');
});

test('device problems: unsupported rate, rate change vs measurements, input processing', () => {
  assert.match(deviceProblems(open(base(), { sampleRate: 88200 }))[0].text, /88\u2009200 Hz\. Supported: 44\.1, 48, 96 kHz/);
  assert.equal(deviceProblems(open(base(), { sampleRate: 96000 })).length, 0);
  const withM = { ...open(base(), { sampleRate: 96000 }), measurements: { a: { positionId: 'P1', sampleRate: 48000 } } };
  assert.match(deviceProblems(withM)[0].text, /measured at 48 kHz; the device now runs at 96 kHz/);
  assert.match(deviceProblems(open(base(), { inputSettings: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } }))[0].text, /Echo cancellation/);
});

test('channel problems', () => {
  const s = makeSession('t');
  assert.equal(channelProblems(s).length, 0);
  s.setup.channels.push({ ...s.setup.channels[0], out: 5 });
  assert.match(channelProblems(s)[0].text, /Role L is used twice/);
});

test('measure badge counts positions with kept measurements', () => {
  const st = { ...open(base()), measurements: { a: { positionId: 'P1' }, b: { positionId: 'P2' } } };
  const b = stepBadges(st);
  assert.equal(b.measure.glyph, '2/7');
  assert.equal(b.analyze.glyph, '✓');
});

test('guide strip: one next action along the primary path; actions only navigate', async () => {
  const { nextGuide } = await import('../../../src/ui/state/selectors.js');
  const st = base();
  assert.match(nextGuide(st).text, /open audio/);
  const armed0 = open(st);
  assert.match(nextGuide(armed0).text, /run the level ladder/);
  const armed = { ...armed0, ladder: { phase: 'done' }, session: { ...armed0.session, setup: { ...armed0.session.setup, levelLadder: { at: '2026-12-23T00:00:00Z', channels: {} } } } };
  assert.match(nextGuide(armed).text, /place the mic at P1/);
  const tripped = { ...armed, ladder: { phase: 'done', invalidated: 'watchdog' } };
  assert.match(nextGuide(tripped).text, /repeat the level ladder/);
  const reloaded = { ...armed, ladder: { phase: 'idle' } };   // the handle is per audio session: after a reload it must run again
  assert.match(nextGuide(reloaded).text, /repeat the level ladder/);
  const all = { ...armed, measurements: Object.fromEntries(armed.session.positions.map((p) => [p.id, { positionId: p.id }])) };
  assert.match(nextGuide(all).text, /Design/);
  for (const g of [nextGuide(st), nextGuide(armed), nextGuide(all)]) assert.deepEqual(Object.keys(g.action), ['route', 'label']);
});

test('BUG-044: Diff noise-reference chip by live ambient status; age text', async () => {
  const { diffRefChip, agoText } = await import('../../../src/ui/state/selectors.js');
  const now = Date.parse('2026-12-23T12:40:00Z');
  const rn = { at: '2026-12-23T12:05:00Z' };
  assert.equal(diffRefChip({ status: 'ok', roomNoise: rn, nowMs: now }), null);
  assert.deepEqual(diffRefChip({ status: 'stale', roomNoise: rn, nowMs: now }), { text: 'noise reference out of date (35 min ago): noisy bands may show', link: 'Record it again in Setup (music off)' });
  assert.match(diffRefChip({ status: 'missing', roomNoise: rn, nowMs: now }).text, /not recorded in this audio session/);
  assert.equal(diffRefChip({ status: 'missing', roomNoise: rn, nowMs: now }).link, 'Record it again in Setup (music off)', 'ux-spec v1.29: one link text for both chips');
  assert.deepEqual(diffRefChip({ status: 'missing', roomNoise: null }), { text: 'no room-noise reference: noisy bands aren’t hidden', link: 'Record it in Setup (music off)' });
  assert.match(diffRefChip({ warnings: ['ambient-missing'] }).text, /no room-noise reference/, 'older engines: from the warnings');
  assert.equal(diffRefChip({ warnings: [] }), null);
  assert.equal(agoText('2026-12-23T12:39:40Z', now), 'just now');
  assert.equal(agoText('2026-12-23T09:40:00Z', now), '3 h ago');
});

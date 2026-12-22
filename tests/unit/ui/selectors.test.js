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

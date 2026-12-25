import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState } from '../../../src/ui/state/store.js';
import { stepBadges, setupStatus, readyToMeasure, deviceProblems, channelProblems } from '../../../src/ui/state/selectors.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions } from '../../../src/ui/services/measure.js';
import { LRSUB } from './fixtures.js';

const base = () => ({ ...initialState(), session: { ...makeSession('t', undefined, { channels: LRSUB }), positions: makePositions() } });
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
  // ux-spec v1.51: a rate outside D-035's list is "not supported at all"
  assert.match(deviceProblems(open(base(), { sampleRate: 88200 }))[0].text, /^Sample rate is 88\u2009200 Hz\. Supported: 44\.1, 48, 96 kHz\.$/);
  const sim = (st) => ({ ...st, audio: { ...st.audio, adapterKind: 'sim' } });
  assert.equal(deviceProblems(sim(open(base(), { sampleRate: 96000 }))).length, 0);
  const withM = { ...sim(open(base(), { sampleRate: 96000 })), measurements: { a: { positionId: 'P1', sampleRate: 48000 } } };
  assert.match(deviceProblems(withM)[0].text, /measured at 48 kHz; the device now runs at 96 kHz/);
  assert.match(deviceProblems(open(base(), { inputSettings: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } }))[0].text, /Echo cancellation/);
});

test('channel problems', () => {
  const s = makeSession('t', undefined, { channels: LRSUB });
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

test('UX P0-1: a new session has no routing: Speakers & routing "not started", not ready to measure', async () => {
  const { makeSession } = await import('../../../src/ui/services/session.js');
  const { setupStatus, readyToMeasure, routingNotStarted } = await import('../../../src/ui/state/selectors.js');
  const s = makeSession('new');
  assert.deepEqual(s.setup.channels, []); assert.equal(s.setup.topology, undefined); assert.equal(s.setup.timingRefOut, null);
  const st = { ...initialState(), session: s };
  assert.equal(routingNotStarted(s), true);
  assert.equal(setupStatus(st).channels, 'none');
  assert.equal(readyToMeasure(st), false);
  const withRig = makeSession('rig', undefined, { channels: LRSUB });
  assert.equal(setupStatus({ ...initialState(), session: withRig }).channels, 'ok');
  assert.equal(withRig.setup.timingRefOut, 0);
});

test('UX P1-1/P1-2/P1-3: guide names running actions; Identify before the ladder; no spec references', async () => {
  const { nextGuide } = await import('../../../src/ui/state/selectors.js');
  const { topologyFromChannels } = await import('../../../src/ui/state/topology.js');
  const armed0 = open(base());
  assert.match(nextGuide(armed0).text, /^Next: identify each output/);
  const t = topologyFromChannels(armed0.session.setup.channels, 0);
  const d = t.drivers[0];
  const ided = { ...armed0, session: { ...armed0.session, setup: { ...armed0.session.setup, identify: { [d.id]: { result: 'expected', at: 'x', out: d.out, way: d.way, name: d.name, device: null } } } } };
  assert.equal(nextGuide(ided).text, 'Next: run the level ladder.');
  assert.equal(nextGuide({ ...ided, ladder: { phase: 'running' } }).text, 'Ladder running — keep quiet.');
  assert.equal(nextGuide({ ...ided, ladder: { phase: 'done' }, measure: { ...ided.measure, phase: 'playing', activePositionId: 'P1' } }).text, 'Measuring P1 — keep quiet · Esc stops.');
  assert.equal(nextGuide({ ...ided, ladder: { phase: 'running' } }).action, null, 'no navigation while running');
  const fresh = open({ ...initialState(), session: { ...makeSession('n'), positions: makePositions() } });
  assert.match(nextGuide(fresh).text, /choose a template, or let Guide me build it/);
  for (const g of [nextGuide(armed0), nextGuide(ided), nextGuide(fresh)]) assert.doesNotMatch(`${g.text} ${g.why}`, /\((E|D|AD|US|BUG)-\d|§/);
});

test('UX §14 P1-4: safety dialog start level is the pre-ladder limit until the ladder has run', async () => {
  const { startLevelLine } = await import('../../../src/ui/state/selectors.js');
  assert.deepEqual(startLevelLine(-45, false, -50), { value: -50, note: 'until the level ladder has run' });
  assert.deepEqual(startLevelLine(-45, true, -50), { value: -45, note: null });
});

test('ux-spec v1.51 (BUG-055 landed): the device opens at its own rate; a rate the profile does not allow names the allowed list', async () => {
  const { deviceProblems, allowedRatesText } = await import('../../../src/ui/state/selectors.js');
  const st = (kind, rate, sampleRates) => ({ ...initialState(), session: makeSession('x', undefined, { channels: [] }), measurements: {},
    audio: { ...initialState().audio, adapterKind: kind, status: 'open', openInfo: { sampleRate: rate, maxOutChannels: 8 },
      governor: { ...initialState().audio.governor, sampleRates } } });
  const p = deviceProblems(st('webaudio', 96000, [48000])).filter((x) => /Hz/.test(x.text));
  assert.equal(p.length, 1);
  assert.match(p[0].text, /^The device runs at 96\s000 Hz; the safety profile currently allows 48 kHz\.$/u);
  assert.match(p[0].fix, /^Set the device to an allowed rate .*Audio MIDI Setup → your device → Format\), then Re-open audio\.$/);
  assert.equal(deviceProblems(st('webaudio', 48000, [48000])).filter((x) => /Hz/.test(x.text)).length, 0);
  assert.equal(deviceProblems(st('sim', 96000, null)).filter((x) => /profile/.test(x.text)).length, 0, 'no profile list: every supported rate');
  assert.equal(allowedRatesText([44100, 48000, 96000]), '44.1, 48 and 96 kHz');
  assert.equal(allowedRatesText([48000]), '48 kHz');
});

test('guide scenarios (§10.3.1): S2 quick re-check and S3 verify change only the texts after the shared setup steps', async () => {
  const { nextGuide } = await import('../../../src/ui/state/selectors.js');
  const st = (ui = {}, measure = {}) => { const o = open(base()); return { ...o, ladder: { phase: 'done' }, ui: { ...o.ui, ...ui }, measure: { ...o.measure, ...measure } }; };
  const mlp = base().session.positions.find((p) => p.isMlp).id;
  assert.match(nextGuide(st()).text, /^Next: place the mic at P1/, 'S1 (default): the full setup flow');
  const g2 = nextGuide(st({ guideScenario: 'S2' }));
  assert.equal(g2.text, `Next: re-measure the main listening position (${mlp}) and compare it with its stored take.`); assert.equal(g2.action.route, 'measure');
  // after the re-measure, with only one take: nothing to compare yet, so the strip stays on the re-measure step
  assert.equal(nextGuide(st({ guideScenario: 'S2' }, { lastRun: { positionId: mlp } })).action.route, 'measure');
  // with two takes of the MLP (U6): the short strip line, the full text for the tooltip, the Compare takes action
  const two = (o) => ({ ...o, measurements: { ...o.measurements, t1: { id: 't1', positionId: mlp, take: 1, status: 'ok' }, t2: { id: 't2', positionId: mlp, take: 2, status: 'ok' } } });
  const g3 = nextGuide(two(st({ guideScenario: 'S2' }, { lastRun: { positionId: mlp } })));
  assert.equal(g3.text, `Next: compare the new take of ${mlp} with the previous one; redesign if it differs beyond the limits.`);
  assert.match(g3.full, /\(Analyze → Compare takes\)\. Redesign if the Compare view shows more than 3 dB below 300 Hz/); assert.match(g3.why, /very likely still fit/);
  assert.deepEqual(g3.action, { route: 'analyze', label: 'Compare takes', compare: mlp });
  assert.match(nextGuide(st({ guideScenario: 'S3' })).text, /into your playback system, then run Verify \(Measure → Verify\)/);
  // before the shared steps are done, every scenario shows the same next step
  const notOpen = { ...base(), ui: { ...base().ui, guideScenario: 'S3' } };
  assert.equal(nextGuide(notOpen).text, nextGuide(base()).text);
});

test('§10.2: the dashboard opens by default only for a complete setup (routing without problems + a kept measurement)', async () => {
  const { setupComplete } = await import('../../../src/ui/services/session.js');
  const s = base().session;
  assert.equal(setupComplete(s, {}), false, 'no measurement yet');
  assert.equal(setupComplete(s, { m1: { id: 'm1', positionId: 'P1' } }), true);
  assert.equal(setupComplete({ ...s, setup: { ...s.setup, channels: [] } }, { m1: {} }), false, 'no routing');
  assert.equal(setupComplete(null, {}), false);
});

test('policyLabel: strict, the loopback test policy, else owner unlock (never "owner unlock" for loopback)', async () => {
  const { policyLabel, statusLines } = await import('../../../src/ui/state/selectors.js');
  assert.equal(policyLabel('strict'), 'strict');
  assert.equal(policyLabel('loopback'), 'Loopback test (no sound)');
  assert.equal(policyLabel('owner-unlock'), 'owner unlock');
  assert.match(statusLines({ policy: 'loopback', capDbfs: -20 }).find((l) => l.key === 'output').text, /Loopback test \(no sound\) · cap −20/);
});

// UI output control against the mock adapter (no sound): stop, start rules, level rules, backstop, reload clamp.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createMockAdapter } from '../../../src/ui/services/mock-adapter.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { LRSUB } from './fixtures.js';

async function setup({ arm = true, now } = {}) {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {}, now });
  svc.init(createMockAdapter(), 'mock');
  await svc.listDevices();
  await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' });
  if (arm) svc.arm();
  return { store, svc, a: () => store.get().audio };
}

test('start is refused until audio is open and the safety check is confirmed', async () => {
  const { svc, store } = await setup({ arm: false });
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), 'Complete the safety check first.');
  assert.equal(svc.start('levelCheck', 0).ok, false);
  assert.equal(store.get().audio.playing, null);
  svc.arm();
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), null);
});

test('level check plays one channel at the effective level; only one output at a time; STOP is synchronous', async () => {
  const { svc, a } = await setup();
  assert.ok(svc.start('levelCheck', 0).ok);
  assert.equal(a().outputState, 'playing');
  assert.deepEqual([a().playing.kind, a().playing.outs, a().playing.levelDbfs, a().playing.durationS], ['levelCheck', [0], -35, 30]);
  assert.equal(svc.blockReason({ outs: [1], kind: 'identify' }), 'Stop the current output first.');
  assert.equal(svc.start('identify', 1).ok, false);
  assert.equal(svc.stopAll('esc'), true);
  assert.equal(a().playing, null, 'state cleared synchronously');
  assert.equal(a().outputState, 'stopped');
  assert.equal(svc.stopAll('esc'), false, 'idempotent');
});

test('strict policy: channel 4 is refused by the governor reason, not started', async () => {
  const { svc, store, a } = await setup();
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, channels: [...s.session.setup.channels, { out: 3, role: 'C', kind: 'main', name: 'C', group: 'tops', chainGainDb: null, trimDb: 0 }] } } }));
  assert.match(svc.blockReason({ outs: [3], kind: 'identify' }), /^Not allowed by the safety policy: .*channels 1–3/);
  assert.equal(svc.start('identify', 3).ok, false);
  assert.equal(a().playing, null);
});

test('level never above the cap; raise rate-limited while a level check plays; locked during identify', async () => {
  let t = 0;
  const { svc, store, a } = await setup({ now: () => t });
  const lvl = () => store.get().session.setup.levelDbfsRms;
  svc.setLevel(-10); assert.equal(lvl(), -35);
  svc.setLevel(-45);
  svc.start('levelCheck', 0);
  t = 1000; svc.setLevel(-30); assert.equal(lvl(), -42, '+3 dB max per action');
  t = 1200; svc.setLevel(-41); assert.equal(lvl(), -42, 'second raise within 500 ms ignored');
  assert.equal(store.get().ui.levelFlash.reason, 'rate');
  t = 1600; svc.setLevel(-41); assert.equal(lvl(), -41);
  assert.equal(a().playing.levelDbfs, -41, 'running level check follows');
  svc.setLevel(-70); assert.equal(lvl(), -70, 'lowering unlimited');
  svc.stopAll();
  svc.start('identify', 0); svc.setLevel(-50); assert.equal(lvl(), -70, 'locked during identify');
  svc.stopAll();
});

test('output ends by itself after its fixed duration (identify 1 s)', async () => {
  const { svc, a } = await setup();
  svc.start('identify', 2);
  assert.equal(a().playing.durationS, 1);
  await new Promise((r) => setTimeout(r, 1150));
  assert.equal(a().playing, null);
  assert.equal(a().outputState, 'armed');
});

test('session open: level = min(stored, −35, cap); never re-armed (mock cap −35 = the default: nothing to restore)', async () => {
  const { svc, store, a } = await setup();
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, levelDbfsRms: -30 } } }));
  svc.onSessionOpened();
  assert.equal(store.get().session.setup.levelDbfsRms, -35);
  assert.equal(store.get().ui.levelRestore ?? null, null);
  assert.equal(a().governor.armed, false);
  assert.equal(a().playing, null);
});

test('device change disarms and stops', async () => {
  const { svc, a } = await setup();
  svc.start('levelCheck', 0);
  await svc.open({ outputId: 'mock-usb', inputId: 'mock-umik' });
  assert.equal(a().playing, null);
  assert.equal(a().governor.armed, false);
  assert.match(svc.blockReason({ outs: [0], kind: 'levelCheck' }), /safety check/);
});

test('RT-4: with a topology the trim is written to topology.drivers[].trimDb, so a later routing edit keeps it', async () => {
  const T = await import('../../../src/ui/state/topology.js');
  const R = await import('../../../src/ui/services/routing.js');
  const { svc, store } = await setup();
  const t = T.topologyFromChannels(store.get().session.setup.channels, 0);
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, ...R.setupPatchFor(t, s.session.setup) } } }));
  svc.setTrim(1, -10);
  const u = store.get().session.setup;
  assert.equal(u.topology.drivers.find((d) => d.out === 1).trimDb, -10);
  assert.equal(u.channels.find((c) => c.out === 1).trimDb, -10);
  // the next topology write (e.g. a rename) keeps the trim
  const next = T.renameSpeaker(u.topology, u.topology.speakers[0].id, 'Left');
  const after = R.setupPatchFor(next, u);
  assert.equal(after.channels.find((c) => c.out === 1).trimDb, -10);
});

test('UX B1: Measure names the drivers on outputs the profile blocks', async () => {
  const T = await import('../../../src/ui/state/topology.js');
  const R = await import('../../../src/ui/services/routing.js');
  const { svc, store } = await setup();
  const t = T.fromTemplate('2way-sub', { allowed: [0, 1, 2], maxOut: 16 });
  store.set((s) => ({ ...s, session: { ...s.session, setup: { ...s.session.setup, ...R.setupPatchFor(t, s.session.setup) } },
    audio: { ...s.audio, governor: { ...s.audio.governor, allowed: null, channels: [0, 1, 2] } } }));
  const why = svc.blockReason({ outs: t.drivers.map((d) => d.out), kind: 'measure' });
  assert.equal(why, 'Main R High and Sub are on outputs the safety profile blocks.');
});

test('no silent mock: a failing engine import is an error state with the reason; the mock only with ?audio=mock', async () => {
  const { resolveAdapter } = await import('../../../src/ui/services/audio.js');
  const bad = await resolveAdapter('sim', {}, async () => { throw new Error("The requested module './plan.js' does not provide an export named 'x'"); });
  assert.equal(bad.source, 'engine-error');
  assert.match(bad.error, /does not provide an export/);
  assert.equal(bad.adapter.kind, 'off');
  const live = await resolveAdapter('webaudio', {}, async () => ({}));
  assert.equal(live.source, 'engine-error');
  assert.equal((await resolveAdapter('mock')).source, 'mock');
  assert.equal((await resolveAdapter(null)).source, 'off');
});

test('D-056 (b): a level check above the attestation level pulls the chain-check GO first; STOP during the pull cancels it', async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  let pulls = 0, release = null;
  m.governor.attestationAboveDbfsRms = -50;   // so the −45 default level counts as "above"
  m.governor.chainAttestationUrl = 'tests/live/out/chain-go.json';   // the rig's file path (BUG-112: a governor field, not in the policy)
  m.prepareChainAttestation = () => { pulls++; return new Promise((r) => { release = () => r({ ok: true }); }); };
  svc.init(m, 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  assert.equal(svc.needsAttestation(-45), true); assert.equal(svc.needsAttestation(-50), false);
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), null, 'with a chain-check file the engine decides at the start');
  // 1. the pull happens before the play; nothing plays until it resolves
  const p = svc.start('levelCheck', 0);
  assert.equal(typeof p.then, 'function'); assert.equal(pulls, 1); assert.equal(store.get().audio.playing, null);
  release(); assert.equal((await p).ok, true); assert.equal(store.get().audio.playing.kind, 'levelCheck');
  svc.stopAll('esc');
  // 2. STOP while the pull is pending: the start is cancelled, nothing plays afterwards
  const q = svc.start('levelCheck', 0);
  svc.stopAll('esc'); release();
  const r = await q;
  assert.equal(r.ok, false); assert.equal(store.get().audio.playing, null);
  // 3. Identify (≤ −50) stays synchronous and pulls nothing
  m.governor.attestationAboveDbfsRms = -35;
  assert.equal(svc.start('identify', 0).ok, true); assert.equal(pulls, 2);
});

test('D-056 (b), ux-spec §5.6: without a chain-check file a start above −35 waits for the operator check; it is used by one start and cancelled by STOP', async () => {
  const { CHAIN_CHECK_WHY, safetyCodeText } = await import('../../../src/ui/services/audio.js');
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  let govCb = null;
  m.governor.attestationAboveDbfsRms = -50;
  m.governor.on = (cb) => { govCb = cb; return () => {}; };
  m.prepareChainAttestation = async () => ({ ok: false, why: 'no file' });
  svc.init(m, 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), CHAIN_CHECK_WHY);
  assert.equal(svc.blockReason({ outs: [0, 1, 2], kind: 'ladder' }), null, 'the ladder plays to its own top (≤ −35)');
  // the governor reports the operator GO (the control's click) → the start is allowed, and the check is used by it
  govCb({ type: 'chain-attestation', source: 'operator', at: 1 });
  assert.ok(store.get().audio.chainCheck);
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), null);
  const r = await svc.start('levelCheck', 0);
  assert.equal(r.ok, true); assert.equal(store.get().audio.chainCheck, null, 'used by this start');
  svc.stopAll('esc');
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), CHAIN_CHECK_WHY, 'one start only');
  // STOP cancels a pending check, with the note
  govCb({ type: 'chain-attestation', source: 'operator', at: 2 });
  svc.stopAll('button');
  assert.equal(store.get().audio.chainCheck, null); assert.equal(store.get().audio.chainCheckNote, 'cancelled');
  // texts (§5.6)
  assert.match(safetyCodeText('chain-attestation-required'), /^✕ Not started: above −35 dBFS each start needs a fresh chain check/);
  assert.match(safetyCodeText('output-peak-tripped', { peakDbfs: -12.34, allowedDbfs: -15 }), /\(−12\.3 dBFS, allowed −15\.0 dBFS\)/);
  assert.doesNotMatch(safetyCodeText('output-peak-tripped', {}), /allowed/);
});

test('D-056 (b), OA-5/OA-6: the sequence pause waits for a fresh check + Continue; Cancel, STOP or expiry end it; no timeout', async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  let govCb = null;
  m.governor.attestationAboveDbfsRms = -50;
  m.governor.on = (cb) => { govCb = cb; return () => {}; };
  svc.init(m, 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  assert.equal(svc.needsChainPause(-45), true); assert.equal(svc.needsChainPause(-55), false);
  // Continue is refused without a check; with one it resumes
  let p = svc.chainPause({ driver: 'Main L', out: '1', levelDbfs: -45 });
  assert.deepEqual(store.get().audio.chainPause, { driver: 'Main L', out: '1', levelDbfs: -45, scope: null });
  assert.equal(svc.continueChainPause(), false, 'no check yet');
  govCb({ type: 'chain-attestation', source: 'operator', at: 1 });
  assert.equal(svc.continueChainPause(), true); assert.equal(await p, true); assert.equal(store.get().audio.chainPause, null);
  // Cancel ends it
  p = svc.chainPause({ driver: 'Sub', out: '3', levelDbfs: -45 }); svc.cancelChainPause(); assert.equal(await p, false);
  // STOP ends it
  p = svc.chainPause({ driver: 'Sub', out: '3', levelDbfs: -45 }); svc.stopAll('esc'); assert.equal(await p, false);
});

test('AE Q1 / ux-spec v1.64 §5.6: raises stop at the ladder-confirmed level; the ladder levels apply lower only; a block blocks starts', async () => {
  const { setup: _ } = { setup: null };
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  svc.init(createMockAdapter(), 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  const lvl = () => store.get().session.setup.levelDbfsRms, trim = (o) => store.get().session.setup.channels.find((c) => c.out === o).trimDb || 0;
  let ceiling = { confirmed: { 0: -44.63, 1: -44.9, 2: -41.23 }, block: null };
  svc.setCeilingSource(() => ceiling);
  // apply (from a proposal): every channel ends at or below its confirmed level, never louder than before
  const { confirmedLevelProposal } = await import('../../../src/ui/services/ladder.js');
  svc.setLevel(-36);
  const before = [0, 1, 2].map((o) => lvl() + trim(o));
  const p = confirmedLevelProposal({ levelDbfs: lvl(), channels: store.get().session.setup.channels.map((c) => ({ out: c.out, name: c.name, trimDb: c.trimDb || 0 })), confirmed: ceiling.confirmed });
  assert.ok(svc.applyLadderLevels(p));
  for (const o of [0, 1, 2]) { const e = lvl() + trim(o); assert.ok(e <= ceiling.confirmed[o] + 1e-9 && e <= before[o] + 1e-9, `out ${o}: ${e}`); }
  // a raise stops at the first channel's confirmed level, with the §5.6 reason
  const r = svc.setLevel(lvl() + 3);
  assert.equal(r.reason, 'confirmed'); assert.match(store.get().ui.levelFlash.text, /is confirmed up to −4\d\.\d dBFS by the level ladder\. Higher isn't needed/);
  for (const o of [0, 1, 2]) assert.ok(lvl() + trim(o) <= ceiling.confirmed[o] + 1e-9);
  // a trim raise stops too
  svc.setTrim(0, 0);
  assert.ok(lvl() + trim(0) <= ceiling.confirmed[0] + 1e-9);
  // lowering is always fine
  const l0 = lvl(); svc.setLevel(l0 - 6); assert.equal(lvl(), l0 - 6);
  // ux-spec v1.191: a > 20 dB spread never blocks a start, even if an old source still reports a block text
  ceiling = { ...ceiling, block: '✕ The speakers differ by more than 20 dB at the mic' };
  assert.doesNotMatch(String(svc.blockReason({ outs: [0], kind: 'levelCheck' })), /more than 20 dB/);
  assert.equal(svc.blockReason({ outs: [0, 1, 2], kind: 'ladder' }), null);
  // no valid ladder: no ceiling
  ceiling = null; svc.setLevel(-36); assert.equal(lvl(), -36);
});

test('ux-spec §3.10 (10): every "report it" text carries the how-to-report line with the one REPORT_TARGET', async () => {
  const { safetyCodeText } = await import('../../../src/ui/services/audio.js');
  const { REPORT_LINE, REPORT_TARGET } = await import('../../../src/ui/report.js');
  assert.ok(REPORT_LINE.endsWith(`send both to ${REPORT_TARGET}.`));   // REPORT_TARGET has parentheses: no RegExp
  for (const c of ['chain-attestation-invalid', 'output-peak-tripped']) assert.ok(safetyCodeText(c).includes(REPORT_LINE), c);
});

test('SAFE-2 (ux-spec v1.82 §5.6): the level control stops at the engine\'s power-limit estimate with "ⓘ Limited to … by {driver}\'s power rating."', async () => {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  m.governor.driverLimitEstimate = (out) => (out === 2 ? { limitDbfs: -41.27, basis: 'T1', source: 'reference' } : null);
  svc.init(m, 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  svc.setLevel(-45);
  const r = svc.setLevel(-38);
  assert.equal(r.reason, 'confirmed'); assert.equal(store.get().session.setup.levelDbfsRms, -41.3);
  assert.match(store.get().ui.levelFlash.text, /^ⓘ Limited to −41\.3 dBFS by .*'s power rating\.$/);
});

test('ux-spec v1.85 §5.6: the chain-check texts append the routing reason (chain-routing-not-diagonal)', async () => {
  const { safetyCodeText } = await import('../../../src/ui/services/audio.js');
  const req = safetyCodeText('chain-attestation-required', { details: { reasons: ['chain-routing-not-diagonal'] } });
  assert.match(req, /^✕ Not started: above −35 dBFS each start needs a fresh chain check.* Reason: the test rig's chain check found that the approved reference setting of your playback software doesn't send each einmessen output to exactly one hardware output/);
  assert.doesNotMatch(safetyCodeText('chain-attestation-required', {}), /Reason:/);
});

test('ux-spec v1.87 §5.6 (AD §57 NG-2/NG-3/NG-4): every NO-GO code has a reason line, then the age of the check', async () => {
  const { safetyCodeText, chainCheckAgeText } = await import('../../../src/ui/services/audio.js');
  const { noGoInfo, CHAIN_NOGO_CODES } = await import('../../../src/engine/io/adapter.js');
  const takenAt = '2026-12-24T09:30:05.000Z', now = Date.parse(takenAt) + 42400;
  const d = new Date(takenAt), hms = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  for (const code of [...CHAIN_NOGO_CODES, 'chain-nogo-unknown']) {
    const nogo = noGoInfo({ verdict: 'NO-GO', reason: code, takenAt }, now);
    const t = safetyCodeText('chain-attestation-required', { details: { reasons: [code], nogo } });
    assert.match(t, / Reason: /, code);
    assert.ok(t.endsWith(` (chain check at ${hms}, 42 s ago)`), `${code}: ${t}`);
    assert.doesNotMatch(t, /\{|undefined|null/, code);
  }
  // NG-2: the file carries no program name or diff; the texts never name them, extra fields are ignored
  const nogo = noGoInfo({ verdict: 'NO-GO', reason: 'chain-differs-from-reference', takenAt }, now);
  assert.match(safetyCodeText('chain-attestation-required', { nogo: { ...nogo, software: 'REAPER', what: 'Tops fader +3 dB' } }),
    /Reason: your playback software isn't set as in the approved reference: a fader, an effect, the routing, a track's record or monitoring setting, or the audio device differs\. Put it back/);
  assert.match(safetyCodeText('chain-attestation-required', { nogo: noGoInfo({ verdict: 'NO-GO', reason: 'chain-routing-unknown', takenAt }, now) }),
    /Reason: einmessen can't work out exactly how loud the approved reference setting of your playback software plays its outputs: .* record and approve a new reference; until then nothing starts above −35 dBFS\./);
  // an unknown or empty reason list in a NO-GO still says no (engine → chain-nogo-unknown), shown once
  const unk = safetyCodeText('chain-attestation-required', { reasons: ['bogus-code'], nogo: noGoInfo({ verdict: 'NO-GO', reasons: ['bogus-code'], takenAt }, now) });
  assert.equal(unk.split('without a reason einmessen knows').length, 2);
  assert.match(unk, /report it to the einmessen issue tracker \(github\.com\/ela2342\/einmessen\/issues\)\./);
  // NG-4 without a time: treat it as old
  assert.equal(chainCheckAgeText({ codes: ['chain-unreadable'], takenAt: null, ageS: null }), '(time of the check unknown: treat it as old)');
  assert.ok(safetyCodeText('chain-attestation-required', { nogo: noGoInfo({ verdict: 'NO-GO', reason: 'chain-unreadable' }, now) }).endsWith(' (time of the check unknown: treat it as old)'));
  // reasons without a NO-GO (no nogo): known lines only, no age, unknown codes (incl. inherited names) dropped
  const go = safetyCodeText('chain-attestation-required', { reasons: ['chain-routing-not-diagonal', 'bogus-code', 'constructor'] });
  assert.doesNotMatch(go, /chain check at|treat it as old|without a reason|function|\[object/);
  assert.match(go, /Reason: the test rig's chain check found/);
});

// live bug 2026-12-24 (QE): after a watchdog trip the start buttons name the cause; the next output clears the old banner
async function setupWithEvents() {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter(), errs = [], gov = [];
  const on0 = m.on.bind(m);
  m.on = (ev, cb) => { if (ev === 'error') errs.push(cb); return on0(ev, cb); };
  m.governor.on = (cb) => { gov.push(cb); return () => {}; };
  svc.init(m, 'mock');
  await svc.listDevices();
  await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' });
  svc.arm();
  const trip = (reason) => { m.governor.disarm(); gov.forEach((cb) => cb({ type: 'disarmed', reason: `watchdog-${reason}` })); errs.forEach((cb) => cb({ code: 'watchdog-tripped', reason })); };
  return { store, svc, m, gov, trip };
}

test('live bug: after a watchdog trip every start is refused with the watchdog reason until the safety check is done again', async () => {
  const { WATCHDOG_REARM_WHY } = await import('../../../src/ui/services/audio.js');
  const { store, svc, trip } = await setupWithEvents();
  assert.equal(svc.blockReason({ outs: [0, 1, 2], kind: 'ladder' }), null);
  trip('mic-rms-expected');
  assert.equal(WATCHDOG_REARM_WHY, 'Run the safety check again (output was disabled by the acoustic watchdog).');
  assert.equal(svc.blockReason({ outs: [0, 1, 2], kind: 'ladder' }), WATCHDOG_REARM_WHY);
  assert.equal(svc.blockReason({ outs: [0], kind: 'identify' }), WATCHDOG_REARM_WHY);
  const r = svc.start('identify', 0);
  assert.deepEqual(r, { ok: false, refused: true, reason: WATCHDOG_REARM_WHY });
  assert.equal(store.get().audio.governor.armed, false);
  assert.equal(store.get().audio.governor.disarmedBy, 'watchdog-mic-rms-expected');
  svc.arm();
  assert.equal(svc.blockReason({ outs: [0], kind: 'identify' }), null);
  assert.equal(store.get().audio.governor.disarmedBy, null);
});

test('live bug: only a watchdog disarm gets the watchdog text; any other disarm keeps "Complete the safety check first."', async () => {
  const { svc, m, gov } = await setupWithEvents();
  m.governor.disarm(); gov.forEach((cb) => cb({ type: 'disarmed', reason: 'device change' }));
  assert.equal(svc.blockReason({ outs: [0], kind: 'identify' }), 'Complete the safety check first.');
});

test('live bug: the watchdog banner and stop reason of an earlier run are cleared when the next output starts', async () => {
  const { store, svc, trip } = await setupWithEvents();
  assert.ok(svc.start('identify', 0).ok);
  trip('mic-silent');
  assert.match(store.get().ui.banner.code, /^watchdog-tripped/);
  assert.equal(store.get().audio.stopReason, 'watchdog');
  svc.arm();
  assert.ok(svc.start('identify', 1).ok);
  assert.equal(store.get().ui.banner, null, 'stale watchdog banner gone');
  assert.equal(store.get().audio.stopReason, null);
  svc.stopAll('esc');
  // a banner of another kind stays
  store.set((s) => ({ ...s, ui: { ...s.ui, banner: { kind: 'warn', text: 'Output device lost — output stopped.' } } }));
  assert.ok(svc.start('identify', 2).ok);
  assert.equal(store.get().ui.banner.text, 'Output device lost — output stopped.');
});

test('US-020: the engine sequence attestation covers later starts on its outputs; display text', async () => {
  const { sequenceText } = await import('../../../src/ui/services/audio.js');
  assert.equal(sequenceText({ outs: [0] }), '✓ Chain approved by you · valid for this sequence', 'owner 2026-12-25: no time limit, no countdown');
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  let seq = null;
  m.raw = { governor: { get sequenceAttestation() { return seq; } } };
  svc.init(m, 'mock');
  assert.equal(svc.sequenceCovers([0]), false);
  seq = { outs: [0, 1] };
  assert.equal(svc.sequenceCovers([0]), true); assert.equal(svc.sequenceCovers([0, 2]), false);
  seq = null;
  assert.equal(svc.sequenceCovers([0]), false, 'ended (stop, disarm, device …)');
});

test('AD KS-1: a checks-stalled watchdog stop calls plain stopAll (the governor decides about the attestation); its banner names the stall', async () => {
  const { m, trip, store } = await setupWithEvents();
  const calls = [];
  const s0 = m.stopAll.bind(m);
  m.stopAll = (...a) => { calls.push(a.length); return s0(); };
  trip('checks-stalled');
  assert.deepEqual(calls, [0], 'stopAll() without any option');
  assert.match(store.get().ui.banner.text, /^The safety checks during playback stopped keeping up/);
});

test('AD KS-1 (static): no keepSequence anywhere in src/ui', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../../src/ui/', import.meta.url).pathname;
  const hits = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.js$/.test(n) && /keepSequence/.test(readFileSync(p, 'utf8'))) hits.push(p.slice(root.length)); } };
  walk(root);
  assert.deepEqual(hits, []);
});

test('worker-engine (BUG-112): a riskier setup change disarms with a structured risk code; the start buttons say why (ux-spec v1.169), never the engine text', async () => {
  const { topologyRearmWhy } = await import('../../../src/ui/services/audio.js');
  const R = 'Run the safety check again: ';
  assert.equal(topologyRearmWhy({ code: 'chain-gain-entered', out: 1, old: null, new: 20 }), `${R}you entered a chain gain for output 2, so its driver may now play louder than before.`);
  assert.equal(topologyRearmWhy({ code: 'chain-gain-lowered', out: 2, old: 30, new: 20 }), `${R}you lowered output 3's chain gain, so its driver may now play louder than before.`);
  assert.equal(topologyRearmWhy({ code: 'new-output', out: 3 }), `${R}you added output 4, and it hasn't been checked yet.`);
  assert.equal(topologyRearmWhy({ code: 'protection-hp-lowered', out: 0, old: 2000, new: 1000 }), `${R}you lowered output 1's protection high-pass from 2000 Hz to 1000 Hz, so more bass now reaches that driver.`);
  assert.equal(topologyRearmWhy({ code: 'protection-hp-removed', out: 0, old: 2000, new: null }), `${R}you removed output 1's protection high-pass (2000 Hz), so more bass now reaches that driver.`);
  assert.equal(topologyRearmWhy({ code: 'black-box-described', out: 1 }), `${R}you described the speaker on output 2, so it's no longer held to the −35 dBFS limit for undescribed outputs and may play louder than before.`);
  assert.equal(topologyRearmWhy({ code: 'topology-removed' }), `${R}you removed the speaker description, so einmessen's older rules for outputs apply again and a speaker may play louder than before.`);
  const general = `${R}a change in Speakers & routing can let a speaker play louder than before.`;
  assert.equal(topologyRearmWhy({ code: 'something-new', out: 0 }), general);
  assert.equal(topologyRearmWhy(null), general, 'no risk object → the general line');
  assert.equal(topologyRearmWhy({ code: 'chain-gain-entered' }), general, 'a code without its output → the general line');
  // wired: the governor's disarmed event → blockReason, until the next arm
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter();
  let on = null; m.governor.on = (cb) => { on = cb; };
  svc.init(m, 'mock');
  await svc.listDevices(); await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' }); svc.arm();
  m.governor.disarm();
  on({ type: 'disarmed', reason: 'topology-risk: output 2: chain gain lowered (a higher power limit)', risk: { code: 'chain-gain-lowered', out: 1, old: 30, new: 20 } });
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), `${R}you lowered output 2's chain gain, so its driver may now play louder than before.`);
  svc.arm();
  m.governor.disarm(); on({ type: 'disarmed', reason: 'disarm' });
  assert.equal(svc.blockReason({ outs: [0], kind: 'levelCheck' }), 'Complete the safety check first.', 'the risk is forgotten after an arm');
});

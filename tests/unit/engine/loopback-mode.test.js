// QE loopback mode (?audio=loopback, BUG-102): parser incl. the live-port refusal, decision table, the loopback test
// policy (never deployable; the strict policy never accepts its identity), the shared room preset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { audioModeFromSearch, adapterAllowed, LIVE_PAGE_PORT } from '../../../src/engine/io/audio-mode.js';
import { STRICT_POLICY, LOOPBACK_POLICY, LOOPBACK_OUTPUT, LOOPBACK_INPUT, isDeployablePolicy, isLoopbackPolicy, micInputAllowed, loadSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { ROOMS, channelIR, delayIR } from '../../../src/engine/io/sim-room.js';
import { loopbackRoomFromSearch, loopbackRoomLabel, biquadOptions, tailIr } from '../../../src/engine/io/loopback-room.js';

test('parser: ?audio=loopback is loopback except on the live page port 8765', () => {
  assert.equal(LIVE_PAGE_PORT, '8765');
  assert.equal(audioModeFromSearch('?audio=loopback', '8771'), 'loopback');
  assert.equal(audioModeFromSearch('?audio=loopback&room=ideal', ''), 'loopback');
  assert.equal(audioModeFromSearch('?audio=loopback', '8765'), 'off');
  assert.equal(audioModeFromSearch('?audio=loopback', 8765), 'off');
  for (const q of ['?audio=Loopback', '?audio=loopback&audio=live', '?audio=loopback%20', '?#audio=loopback']) assert.equal(audioModeFromSearch(q, '8771'), 'off', q);
  assert.equal(audioModeFromSearch('?audio=live', '8765'), 'live');
});

test('decision table: loopback allows the WebAudio adapter only; never the sim adapter', () => {
  assert.equal(adapterAllowed('webaudio', 'loopback'), true);
  assert.equal(adapterAllowed('sim', 'loopback'), false);
});

test('the loopback policy: strict limits, test identity, never deployable; strict never accepts the loopback identity', () => {
  assert.equal(LOOPBACK_POLICY.kind, 'loopback');
  assert.equal(isDeployablePolicy(LOOPBACK_POLICY), false);
  assert.equal(isLoopbackPolicy(LOOPBACK_POLICY), true); assert.equal(isLoopbackPolicy(STRICT_POLICY), false);
  assert.equal(isLoopbackPolicy({ ...LOOPBACK_POLICY }), false, 'a copy is not the policy');
  for (const k of ['capDbfsRms', 'attestationAboveDbfsRms', 'sampleRates', 'signalTypes']) assert.deepEqual(LOOPBACK_POLICY[k], STRICT_POLICY[k], k);
  assert.deepEqual([...LOOPBACK_POLICY.channels], [0, 1, 2], 'the simulated rooms model outputs 1–3');
  assert.ok(!('outputLabelPatterns' in LOOPBACK_POLICY), 'D-068: no label rule; the adapter pins the loopback identities');
  assert.equal(micInputAllowed(LOOPBACK_POLICY, LOOPBACK_INPUT, LOOPBACK_OUTPUT), null);
});

test('Node: loadSafetyPolicy stays strict outside loopback mode', async () => {
  assert.equal((await loadSafetyPolicy()).policy, STRICT_POLICY);
});

test('rooms: ?room= picks a SIM_ROOMS preset (default "default"); the owner-like noisy room is shared with the sim', () => {
  assert.equal(loopbackRoomFromSearch('?audio=loopback'), 'default');
  assert.equal(loopbackRoomFromSearch('?audio=loopback&room=living-room-noisy'), 'living-room-noisy');
  assert.equal(loopbackRoomFromSearch('?room=nope'), null);
  assert.equal(loopbackRoomFromSearch('?room=toString'), null);
  assert.equal(loopbackRoomFromSearch('?room=ideal&room=noisy'), null);
  assert.equal(loopbackRoomLabel('living-room-noisy'), 'living room, noisy');
  assert.equal(loopbackRoomLabel('ideal'), 'ideal'); assert.equal(loopbackRoomLabel('a-b'), 'a b');
  const r = ROOMS['living-room-noisy'];
  assert.equal(r.noise.kind, 'modulated'); assert.equal(r.noise.rmsDbfs, -72); assert.equal(r.noise.modHz, 1); assert.equal(r.noise.depthDb, 9);
  assert.ok(Math.abs(20 * Math.log10(r.channels[0].gain) - -46) < 0.1, 'coupling −46 dB');
});

test('room helpers: WebAudio biquad Q conventions; the tail IR as channelIR builds it', () => {
  assert.deepEqual(biquadOptions({ type: 'hp', fHz: 60 }), { type: 'highpass', frequency: 60, Q: 20 * Math.log10(Math.SQRT1_2) });
  assert.deepEqual(biquadOptions({ type: 'peak', fHz: 2000, q: 2, gainDb: 6 }), { type: 'peaking', frequency: 2000, Q: 2, gain: 6 });
  assert.throws(() => biquadOptions({ type: 'notch', fHz: 1 }));
  const h = tailIr({ rt60S: 0.5, levelDb: -10 }, 48000, 0.5, 3);
  assert.equal(h.length, 24000); assert.equal(h[0], 0); assert.equal(h[95], 0); assert.notEqual(h[96], 0);
  const e = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += h[i] * h[i]; return s; };
  const ratioDb = 10 * Math.log10(e(96, 96 + 4800) / e(96 + 4800, 96 + 9600));
  assert.ok(Math.abs(ratioDb - 60 * 0.1 / 0.5) < 2, `decay ${ratioDb} dB per 0.1 s (rt60 0.5 s → 12)`);
});

test('tail IR: sample-equal to the tail SimRoom\'s channelIR adds (same seed stream; polarity undone, AE 2026-12-26)', () => {
  // channelIR = delayIR(delay) [+ filters] + tail; with delayMs 0 and no filters the delay kernel ends at k ≤ 32, before
  // the tail's start (2 ms = 96 samples), so channelIR − delayIR is exactly the tail
  const fs = 48000, tail = { rt60S: 0.4, levelDb: -12, startMs: 2 };
  for (const [seed, polarity, gain] of [[3, 1, 1], [3, -1, 1], [12, -1, 0.5]]) {
    const desc = { delayMs: 0, gain, polarity, tail, lengthS: 0.5 };
    const full = channelIR(desc, fs, seed), direct = delayIR(0, gain * polarity, full.length);
    // loopback: GainNode (gain · polarity) → convolver(tailIr(…, polarity)) → the tail is gain · polarity² · tailIr
    const h = tailIr(tail, fs, 0.5, seed, polarity);
    assert.equal(h.length, full.length);
    let worst = 0;
    for (let i = 0; i < h.length; i++) worst = Math.max(worst, Math.abs(gain * polarity * h[i] - (full[i] - direct[i])));
    assert.ok(worst < 1e-7, `seed ${seed} polarity ${polarity}: max |Δ| ${worst} (Float32 rounding only)`);
  }
});

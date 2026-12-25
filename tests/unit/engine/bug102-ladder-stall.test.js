// BUG-102 (live 2026-12-25, her Main R ladder): the ladder's checks run inside the capture-stream handler; a throw there
// (a UI display callback) or a dead stream silently ended the checks while the programme kept rising to its top, then
// 'ladder step did not complete'. Now: display callbacks are guarded; a failed stream stops the programme at once with
// its real reason; and E-70e v1.114 'checks-stalled': no completed check within 2 intervals (≈ 1 s) → hold at the last
// checked level and a latched STOP (the sequence attestation ends), measured by a timer outside the analysis chain.
// qe-allow-operator-attest: engine sim test of the owner's one pause-panel attestation (never live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

const client = createEngineClient({ mode: 'inline' });
const CH = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
async function rig(speed = 20) {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed, governor });
  await a.open(); armQe(governor, a.deviceKey());
  return { a, governor };
}
const openPorts = [];                                                  // injector channels: closed after each test (an open port keeps Node alive)
const relay = () => { const mc = new MessageChannel(); openPorts.push(mc.port1, mc.port2); return mc; };
const closePorts = () => { for (const p of openPorts.splice(0)) { try { p.close(); } catch { /* closed */ } } };
const attest = (governor) => (info) => { governor.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; };   // qe-allow-operator-attest: the owner's one click

test('BUG-102 (her signature): onRamp throws on the 2nd speaker\'s 2nd check → guarded (logged), the ladder completes', async () => {
  const { a, governor } = await rig();
  const errs = []; const orig = console.error; console.error = (...x) => errs.push(x.map(String).join(' '));
  try {
    let n1 = 0;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => { if (rp.out === 1 && ++n1 === 2) throw new TypeError('injected UI render error'); } });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    assert.ok(n1 > 2, 'the checks of the 2nd programme went on');
    assert.ok(errs.some((e) => /onRamp threw/.test(e) && /injected UI render error/.test(e)), 'the real reason is on the console');
  } finally { console.error = orig; await a.close(); }
});

test("BUG-102 / E-70e v1.114: the 2nd programme's check stream goes silent → 'checks-stalled' within ≈ 1 s, held, latched stop, the session attestation kept (EF-1)", async () => {
  const { a, governor } = await rig(2);   // speed 2: the 100 ms liveness tick = 0.2 s of programme
  a.pace = () => () => {};      // no sim pacing: on a device the clock runs on although the checks stop (the paced sim clock would wait for them)
  let attests = 0; const att0 = attest(governor); const attestCount = (info) => { attests++; return att0(info); };
  const cleared = []; governor.on((e) => { if (e.type === 'chain-attestation-cleared') cleared.push(e.reason); });
  a.on('error', (e) => { if (e?.code === 'watchdog-tripped') a.stopAll(); });   // like the UI: a synchronous STOP in the trip handler (KS-1: still the same stall event)
  const capture = a.capture.bind(a);
  let longStreams = 0, lastCheckAt = null, checksOut1 = 0;
  a.capture = (startFrame, nFrames, port) => {                           // stall injector: the 2nd ramp stream delivers 40 chunks (≈ 3.4 s), then nothing
    if (nFrames < 10 * 48000) return capture(startFrame, nFrames, port);
    const isTarget = ++longStreams === 2;
    const mc = relay(); let k = 0;
    mc.port1.onmessage = ({ data }) => { if (!isTarget || k++ < 40) port.postMessage(data); };
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  const errs = []; const orig = console.error; console.error = (...x) => errs.push(x.map(String).join(' '));
  try {
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -30, beforeProgram: attestCount,
      onRamp: (rp) => { if (rp.out === 1) { checksOut1++; lastCheckAt = a.nowFrame(); } } });
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'checks-stalled', `${lad.code} ${lad.message}`);
    assert.ok(lad.stalledS >= 0.95 && lad.stalledS < 2, `stalledS ${lad.stalledS} (numeric, for the UI text)`);
    assert.ok(checksOut1 >= 3, `the 2nd programme had completed checks before the stall (${checksOut1})`);
    const pi = a.lastPlayback, stop = pi.stopFrame, idle = (stop - lastCheckAt) / 48000;
    assert.ok(stop !== null && idle >= 0.95 && idle < 1.5, `stopped ${idle.toFixed(2)} s after the last completed check (rule: 2 × 0.5 s)`);
    assert.equal(pi.tripReason, 'checks-stalled', 'the latched stop (coherent trip path)');
    assert.equal(governor.armed, false, 'latched: disarmed, re-arm needed');
    assert.ok(attests >= 1, 'the programmes above −35 were attested');
    const seq = governor.sequenceAttestation;
    assert.ok(seq, `AD EF-1: the session attestation is kept (cleared: ${JSON.stringify(cleared)})`);
    armQe(governor, a.deviceKey());                                         // re-arming is the one click
    assert.equal(governor.armed, true);
    assert.equal(governor.sequenceCovers([...seq.outs]), true, 'the repeated step needs no new attestation');
    assert.ok(errs.some((e) => /checks stalled/.test(e)), 'on the console');
  } finally { console.error = orig; closePorts(); await a.close(); }
});

test('BUG-102: a capture gap in the 2nd programme → stopped at once with the real reason (capture-gap), not "did not complete"', async () => {
  const { a, governor } = await rig();
  const capture = a.capture.bind(a);
  let longStreams = 0, target = null;
  a.capture = (startFrame, nFrames, port) => {
    if (nFrames < 10 * 48000) return capture(startFrame, nFrames, port);
    const isTarget = ++longStreams === 2;
    if (isTarget) target = { startFrame, nFrames };
    const mc = relay(); let k = 0, skipped = false;
    mc.port1.onmessage = ({ data }) => { if (isTarget && data?.type === 'chunk' && ++k === 7 && !skipped) { skipped = true; return; } port.postMessage(data); };   // drop one chunk → a gap
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  try {
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'capture-gap', `${lad.code} ${lad.message}`);
    assert.doesNotMatch(lad.message, /did not complete/);
    const stop = a.lastPlayback.stopFrame;
    assert.ok(target && stop !== null && stop < target.startFrame + target.nFrames - 10 * 48000, 'stopped right after the gap, not at its scheduled end');
  } finally { closePorts(); await a.close(); }
});

test("E-70e v1.114: the joint step expects its checks too → its stream going silent stops it with 'checks-stalled'", async () => {
  const { a, governor } = await rig(2);
  a.pace = () => () => {};
  const capture = a.capture.bind(a);
  let longStreams = 0, jointChecks = 0;
  a.capture = (startFrame, nFrames, port) => {                           // the 3rd ramp stream = the joint step (both outputs)
    if (nFrames < 10 * 48000) return capture(startFrame, nFrames, port);
    const isTarget = ++longStreams === 3;
    const mc = relay(); let k = 0;
    mc.port1.onmessage = ({ data }) => { if (!isTarget || k++ < 40) port.postMessage(data); };
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  const orig = console.error; console.error = () => {};
  try {
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => { if (rp.out == null) jointChecks++; } });
    assert.equal(longStreams, 3, 'the joint step ran');
    assert.ok(jointChecks >= 3, `the joint step had checks before the stall (${jointChecks})`);
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'checks-stalled', `${lad.code} ${lad.message}`);
    assert.equal(a.lastPlayback.tripReason, 'checks-stalled');
  } finally { console.error = orig; closePorts(); await a.close(); }
});

test("BUG-102 (double start): a second runLevelLadder on the same adapter while one runs → refused 'ladder-busy' at once; the first completes", async () => {
  const { a, governor } = await rig();
  try {
    const first = runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
    const second = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
    assert.equal(second.ok, false); assert.equal(second.code, 'ladder-busy');
    const r = await first;
    assert.equal(r.ok, true, `${r.code} ${r.message}`);
    const again = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
    assert.notEqual(again.code, 'ladder-busy', 'free again after the first ended');
  } finally { await a.close(); }
});

test('AD (HOLD-1): the stream going silent during the early-stop hold → stopped (checks-stalled), never held to its scheduled end or hung', async () => {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: SIM_ROOMS.default, speed: 2, governor });   // a loud room: the ladder stops early (HOLD-1)
  await a.open(); armQe(governor, a.deviceKey());
  a.pace = () => () => {};
  const capture = a.capture.bind(a);
  let first = true, stalledAt = null;
  a.capture = (startFrame, nFrames, port) => {
    if (nFrames < 10 * 48000 || !first) return capture(startFrame, nFrames, port);
    first = false;
    const mc = relay();
    mc.port1.onmessage = ({ data }) => { if (!a.lastPlayback?.hold) port.postMessage(data); else stalledAt ??= a.nowFrame(); };   // silent from the hold on
    mc.port1.start?.();
    return capture(startFrame, nFrames, mc.port2);
  };
  const orig = console.error; console.error = () => {};
  try {
    const t0 = Date.now();
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
    assert.ok(Date.now() - t0 < 120000, 'never hung');
    assert.ok(a.lastPlayback.hold, 'the early-stop hold happened');
    assert.equal(lad.ok, false); assert.equal(lad.code, 'checks-stalled', `${lad.code} ${lad.message}`);
    assert.ok(stalledAt !== null && a.lastPlayback.stopFrame - stalledAt < 2 * 48000, `stopped ${((a.lastPlayback.stopFrame - stalledAt) / 48000).toFixed(2)} s after the stream went silent`);
  } finally { console.error = orig; closePorts(); await a.close(); }
});

test("AD: the 'ladder-busy' flag is released on every exit — after a ladder that throws and after one refused by the governor, the next ladder starts normally", async () => {
  const { a, governor } = await rig();
  const play = a.play.bind(a);
  try {
    for (const inject of [() => { throw new TypeError('injected internal error'); }, () => { throw Object.assign(new Error('injected refusal'), { code: 'level-above-cap' }); }]) {
      a.play = () => inject();
      let r = null;
      try { r = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [CH[0]] }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) }); } catch (e) { r = { threw: e.message }; }
      assert.ok(r.threw || r.ok === false, JSON.stringify(r));
      a.play = play;
      if (!governor.armed) armQe(governor, a.deviceKey());
      const next = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: [CH[0]] }).channels, levelDbfsRms: -35, beforeProgram: attest(governor) });
      assert.notEqual(next.code, 'ladder-busy', 'released');
      assert.equal(next.ok, true, `${next.code} ${next.message}`);
    }
  } finally { a.play = play; await a.close(); }
});

// BUG-102 acceptance (AD, team-lead): her telemetry shows, in both runs, Main R getting exactly ONE check at the L → R
// programme switch and then nothing, while the programme went on. Replayed here on the REAL capture-worklet code (not the
// sim's concurrent captures): every ladder capture registers with one shared CaptureProcessor, fed quantum by quantum
// from the simulated mic, exactly as the live audio thread does. Both candidate causes at the switch are injected:
//  (1) a throw in a display callback / in the check itself → guarded (checks go on) or stopped at once with the reason;
//  (2) the worklet closing the R stream (here: an id-less 'end', which ends every measurement stream) → 'checks-stalled'
//      within 2 check intervals — never the silent rise.
// qe-allow-operator-attest: engine sim test of the owner's one pause-panel attestation (never live)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY, SIM_ROOMS } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';
import { quietRoom } from './_ladder.js';

let Proc = null;
globalThis.AudioWorkletProcessor ??= class { constructor() { this.port = { onmessage: null, postMessage() {} }; } };
globalThis.registerProcessor = (_n, cls) => { Proc = cls; };
globalThis.currentFrame ??= 0;
await import('../../../src/engine/io/capture-worklet.js');

const FS = 48000, client = createEngineClient({ mode: 'inline' });
const CH = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }];
const attest = (g) => (info) => { g.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; };   // qe-allow-operator-attest: the owner's one click

/** The sim adapter with its captures served by ONE real CaptureProcessor (the live worklet's semantics). */
async function workletRig() {
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null });
  const a = createSimAdapter({ room: quietRoom(SIM_ROOMS.default), speed: 2, governor });
  await a.open(); armQe(governor, a.deviceKey());
  a.pace = () => () => {};                                              // a device clock: it never waits for the checks
  const P = new Proc(), simCapture = a.capture.bind(a), ports = [];
  const tap = new MessageChannel(); ports.push(tap.port1, tap.port2);
  tap.port1.onmessage = ({ data }) => {                                 // the audio thread: the mic, 128 frames per quantum
    if (data?.type !== 'chunk') return;
    for (let i = 0; i < data.data.length; i += 128) { globalThis.currentFrame = data.frame + i; P.process([[data.data.subarray(i, i + 128)]]); }
  };
  tap.port1.start?.();
  const tapCap = simCapture(a.nowFrame() + Math.round(0.3 * FS), 600 * FS, tap.port2);
  let id = 0;
  a.capture = (startFrame, nFrames, port) => {                          // webaudio.js: { type: 'port', id, port, startFrame, endFrame }
    const myId = ++id;
    P.port.onmessage({ data: { type: 'port', id: myId, port, startFrame, endFrame: startFrame + nFrames } });
    let t = null, resolve;
    const done = new Promise((r) => { resolve = r; t = setInterval(() => { if (a.nowFrame() >= startFrame + nFrames + 4096) { clearInterval(t); r(); } }, 50); });
    return { done, end() { clearInterval(t); P.port.onmessage({ data: { type: 'end', id: myId } }); resolve(); } };
  };
  const close = async () => { try { tapCap?.end?.(); } catch { /* ended */ } for (const p of ports) { try { p.close(); } catch { /* closed */ } } await a.close(); };
  return { a, governor, P, close };
}
const quiet = () => { const orig = console.error; const errs = []; console.error = (...x) => errs.push(x.map(String).join(' ')); return { errs, restore: () => { console.error = orig; } }; };

test('BUG-102 on the real worklet: a display callback throwing at R\'s first check → guarded, R\'s checks go on, the ladder completes', async () => {
  const { a, governor, close } = await workletRig(), q = quiet();
  try {
    let r = 0;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => { if (rp.out === 1 && ++r === 1) throw new TypeError('injected at the L → R switch'); } });
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    assert.ok(r > 5, `R's checks went on after the first (${r})`);
    assert.ok(q.errs.some((e) => /onRamp threw/.test(e)));
  } finally { q.restore(); await close(); }
});

test("BUG-102 on the real worklet: the check itself throwing right after R's first check → stopped at once with the real reason, never a silent rise", async () => {
  const { a, governor, close } = await workletRig(), q = quiet();
  try {
    let r = 0, armedThrow = false, thrownAt = null;
    const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(governor), 'micTighteningDb');
    Object.defineProperty(governor, 'micTighteningDb', { configurable: true, get() {
      if (armedThrow) { armedThrow = false; thrownAt = a.nowFrame(); throw new RangeError('injected engine fault in the check'); }
      return desc.get.call(governor);
    } });
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => { if (rp.out === 1 && ++r === 1) armedThrow = true; } });
    assert.ok(thrownAt !== null, 'the fault was injected in R');
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'ladder-checks-failed', `${lad.code} ${lad.message}`);
    assert.match(lad.message, /injected engine fault/, 'the real reason');
    const stop = a.lastPlayback.stopFrame;
    assert.ok(stop !== null && stop - thrownAt < 0.5 * FS, `stopped ${((stop - thrownAt) / FS).toFixed(2)} s after the fault`);
  } finally { q.restore(); await close(); }
});

test("BUG-102 on the real worklet: R's stream closed by the worklet at the switch → 'checks-stalled' within 2 check intervals, never a silent rise", async () => {
  const { a, governor, P, close } = await workletRig(), q = quiet();
  try {
    let r = 0, lastR = null;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => { if (rp.out !== 1) return; lastR = a.nowFrame(); if (++r === 1) P.port.onmessage({ data: { type: 'end' } }); } });   // an id-less end closes every stream
    assert.equal(r, 1, 'exactly her pattern: one R check, then the stream is gone');
    assert.equal(lad.ok, false);
    assert.equal(lad.code, 'checks-stalled', `${lad.code} ${lad.message}`);
    const idle = (a.lastPlayback.stopFrame - lastR) / FS;
    assert.ok(idle >= 0.95 && idle < 1.5, `stopped ${idle.toFixed(2)} s after R's only check`);
    assert.equal(a.lastPlayback.tripReason, 'checks-stalled', 'the latched stop');
  } finally { q.restore(); await close(); }
});

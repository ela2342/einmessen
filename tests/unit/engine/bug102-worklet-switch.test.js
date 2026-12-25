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
  const P = new Proc(), simCapture = a.capture.bind(a), ports = [], simCaps = [];
  // the audio thread: the simulated mic (rendered by the sim per registration window), fed to the ONE processor quantum
  // by quantum, each frame once and in order — every registered stream sees the same quanta, as on the live worklet
  let fedUpTo = -Infinity;
  const feed = (frame, data) => {
    for (let i = 0; i < data.length; i += 128) {
      const f = frame + i;
      if (f < fedUpTo) continue;
      globalThis.currentFrame = f; P.process([[data.subarray(i, Math.min(data.length, i + 128))]]);
      fedUpTo = f + Math.min(128, data.length - i);
    }
  };
  let id = 0;
  a.capture = (startFrame, nFrames, port) => {                          // webaudio.js: { type: 'port', id, port, startFrame, endFrame }
    const myId = ++id;
    P.port.onmessage({ data: { type: 'port', id: myId, port, startFrame, endFrame: startFrame + nFrames } });
    const mic = new MessageChannel(); ports.push(mic.port1, mic.port2);
    mic.port1.onmessage = ({ data }) => { if (data?.type === 'chunk') feed(data.frame, data.data); };   // a sim 'gap' (its playback stopped) is not the worklet's
    mic.port1.start?.();
    const sc = simCapture(startFrame, nFrames, mic.port2); simCaps.push(sc);
    return { done: sc.done, end() { P.port.onmessage({ data: { type: 'end', id: myId } }); try { sc.end?.(); } catch { /* ended */ } } };
  };
  const close = async () => { for (const c of simCaps) { try { c.end?.(); } catch { /* ended */ } } for (const p of ports) { try { p.close(); } catch { /* closed */ } } await a.close(); };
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

test("BUG-102 on the real worklet: the check path throwing right after R's first check (a malformed chunk) → stopped at once with the real reason, never a silent rise", async () => {
  const { a, governor, P, close } = await workletRig(), q = quiet();
  try {
    let r = 0, thrownAt = null;
    const lad = await runLevelLadder({ adapter: a, client, channels: buildPlan({ channels: CH }).channels, levelDbfsRms: -35, beforeProgram: attest(governor),
      onRamp: (rp) => {
        if (rp.out !== 1 || ++r !== 1) return;
        const [, st] = [...P.meas.entries()].at(-1);                    // R's stream: the newest registration
        thrownAt = a.nowFrame();
        st.port.postMessage({ type: 'chunk', frame: 0, data: 'not samples' });   // the stream handler throws on it
      } });
    assert.ok(thrownAt !== null, 'the fault was injected in R');
    assert.equal(lad.ok, false);
    assert.ok(['ladder-checks-failed', 'capture-gap'].includes(lad.code), `${lad.code} ${lad.message}`);
    assert.doesNotMatch(lad.message, /did not complete/);
    assert.ok(q.errs.some((e) => /check stream failed/.test(e)), 'the real reason on the console');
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

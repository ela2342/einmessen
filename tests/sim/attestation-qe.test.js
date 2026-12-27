// QE D-056 / CC20-1 chain attestation (architecture §3.1, AD AT-1…AT-3, CW-2/CW-3) and E90-1 per-program gate peak.
// Independent of tests/unit/engine/attestation.test.js. Test-only policy (attestation above −45 so a −40 program needs it).
// Sim only; nothing under local/, nothing under tests/live/out/.
// §19.4 (D-068): the chain-check GO file is deleted — its cases are deleted (the QE's rule 1); the cases that used it only
// to attest moved to the operator GO with their safety assertion kept (rule 2: the engine clock's 60 s, disarm clears it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram } from '../../src/engine/index.js';
import { createSafetyPolicy } from '../../src/engine/io/safety-policy.js';
import { createSimAdapter } from '../../src/engine/io/sim.js';
import { armQe } from '../lib/topology.js';

// TODO until the tree has step (b) complete: on 2026-12-23 ~22:23 src/engine/io/safety-policy.js parseTestLimits refuses the
// attestation keys ("unknown key attestationAboveDbfsRms") and brokenGraphGainDb doesn't trip — worker-engine's own
// tests/unit/engine/attestation.test.js fails file-wide on the same tree. Flip to false when it is.
const TODO = false;   // step (b) back in the tree 2026-12-24 (worker-engine); all 7 pass
const FS = 48000;
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: FS };
function gov() {
  let now = Date.now();
  const policy = createSafetyPolicy({ attestationAboveDbfsRms: -45 });
  const g = new SafetyGovernor({ policy, clock: () => now });
  armQe(g, CTX.deviceKey);
  return { g, tick: (ms) => { now += ms; }, now: () => now };
}
const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return e.code ?? e.name; } };
const prog = (lv) => pinkProgram({ out: 0, levelDbfsRms: lv, durationS: 2, sampleRate: FS });

test('attestation: a program above the level needs one; below it needs none', { todo: TODO }, async () => {
  const { g } = gov();
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required');
  assert.equal(code(() => g.check(prog(-50), CTX)), 'ok', 'at/below −45 no attestation');
});

test('attestation: an operator GO is single use — the first start above the level consumes it, a second start needs a new one', { todo: TODO }, async () => {
  // the QE (GO-removal review): the deleted GO-file case also pinned SINGLE USE; that's a property of the contract, so it
  // stays pinned here for the operator GO (rule 2)
  const { g } = gov();
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: single use (the QE's independent pin of the contract)
  assert.equal(code(() => g.check(prog(-40), CTX)), 'ok', 'the first start above the level is attested');
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required', 'consumed: a second start needs a new one');
});

test('attestation: an operator GO older than 60 s by the ENGINE clock at the start is refused (the engine clock decides)', { todo: TODO }, async () => {
  const { g, tick } = gov();
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: the 60 s rule (moved from the GO file, rule 2)
  tick(61000);
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required');
  g.attestChain({ source: 'operator', verdict: 'GO' }); tick(59000);   // qe-allow-operator-attest: within 60 s it attests
  assert.equal(code(() => g.check(prog(-40), CTX)), 'ok');
});

test('attestation: disarm clears a pending GO (re-arming does not bring it back)', { todo: TODO }, async () => {
  const { g } = gov();
  g.attestChain({ source: 'operator', verdict: 'GO' });   // qe-allow-operator-attest: disarm clears it (moved from the GO file, rule 2)
  g.disarm('test'); armQe(g, CTX.deviceKey);
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required');
});

test('attestation: only an operator GO can be pushed; a pushed chain-check is refused (AT-1)', { todo: TODO }, () => {
  const { g } = gov();
  assert.equal(code(() => g.attestChain({ source: 'chain-check', verdict: 'GO' })), 'chain-attestation-invalid');   // qe-allow-operator-attest: proves a pushed chain-check is refused (AT-1)
  assert.equal(code(() => g.attestChain({ source: 'operator', verdict: 'NO-GO' })), 'chain-attestation-invalid');   // qe-allow-operator-attest: proves a NO-GO operator push is refused
});

// ---- E90-1: the gate trips above the per-program expected peak (checked buffer peak + 1 dB), whatever the graph does
test('E90-1: a −50 program on a broken graph (+40 dB after the check) trips output-peak, then silence; a healthy graph does not', { todo: TODO }, async () => {
  for (const [broken, expectTrip] of [[40, true], [0, false]]) {
    const a = createSimAdapter({ room: 'default', speed: 20, ...(broken ? { brokenGraphGainDb: broken } : {}) });
    await a.open(); armQe(a.governor, a.deviceKey());
    const pb = a.play(pinkProgram({ out: 0, levelDbfsRms: -50, durationS: 1, sampleRate: FS }));
    await new Promise((r) => { const t = () => (a.nowFrame() > a.lastPlayback.startFrame + 1.3 * FS ? r() : setTimeout(t, 2)); t(); });
    const info = a.lastPlayback;
    if (expectTrip) {
      assert.equal(info.tripReason, 'output-peak', `broken graph +${broken} dB: tripReason ${info.tripReason}`);
      assert.ok(info.tripFrame !== null && info.tripFrame < info.startFrame + Math.round(0.06 * FS), `tripped within the fade-in (at +${((info.tripFrame - info.startFrame) / FS * 1000).toFixed(1)} ms)`);
      for (let f = info.tripFrame + Math.round(0.05 * FS); f < info.tripFrame + FS; f += 101) assert.equal(a.outputSample(0, f), 0, 'silent after the trip ramp');
      assert.equal(a.governor.armed, false, 'a gate trip disarms');
    } else {
      assert.equal(info.tripReason ?? null, null, `healthy graph: no trip (${info.tripReason})`);
    }
    pb.stop?.(); await a.close();
  }
});

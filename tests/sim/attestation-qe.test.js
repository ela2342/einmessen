// QE D-056 / CC20-1 chain attestation (architecture §3.1, AD AT-1…AT-3, CW-2/CW-3) and E90-1 per-program gate peak.
// Independent of tests/unit/engine/attestation.test.js. The GO file objects use EXACTLY the fields
// tests/live/chain_snapshot.py write_go() produces (source, verdict, snapshotSha, takenAt ISO-seconds+offset, referenceSha,
// nonce, mode), so the harness ↔ engine contract is pinned here. Test-only policy (attestation above −45 so a −40 program
// needs it under today's −35 cap). Sim only; nothing under local/, nothing under tests/live/out/.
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
const REF = 'a'.repeat(64), FS = 48000;
const CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: FS };
const iso = (ms) => { const d = new Date(ms), off = -d.getTimezoneOffset(), p = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(off / 60)}:${p(off % 60)}`; };   // python isoformat(timespec='seconds') with offset
let nonceN = 0;
const goFile = (now, o = {}) => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 'b'.repeat(64), takenAt: iso(now - 17000), referenceSha: REF,
  nonce: (++nonceN).toString(16).padStart(32, '0'), mode: 'full', ...o });

function gov({ file = () => null } = {}) {
  let now = Date.now();
  const policy = createSafetyPolicy({ attestationAboveDbfsRms: -45, chainAttestationUrl: 'tests/live/out/chain-go.json', chainReferenceSha: REF });
  const g = new SafetyGovernor({ policy, attestationFetch: async () => file(now), clock: () => now });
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

test('attestation: a fresh FULL chain-check GO in the harness\'s exact format is accepted once (single use by nonce)', { todo: TODO }, async () => {
  let f = null;
  const { g, now } = gov({ file: () => f });
  f = goFile(now());
  assert.deepEqual(await g.pullChainAttestation(), { ok: true });
  assert.equal(code(() => g.check(prog(-40), CTX)), 'ok', 'accepted');
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required', 'consumed: a second start needs a new one');
  await g.pullChainAttestation();                                      // the SAME file (same nonce) pulled again
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required', 'the same nonce never attests twice');
});

test('attestation: every invalid GO file is refused for a start (age, future, light, reference, verdict, source, nonce)', { todo: TODO }, async () => {
  const bad = [
    ['61 s old', (n) => goFile(n, { takenAt: iso(n - 61000) })],
    ['6 s in the future', (n) => goFile(n, { takenAt: iso(n + 6000) })],
    ["mode 'light' (CW-3)", (n) => goFile(n, { mode: 'light' })],
    ['another reference', (n) => goFile(n, { referenceSha: 'c'.repeat(64) })],
    ['verdict NO-GO', (n) => goFile(n, { verdict: 'NO-GO' })],
    ['source operator in the file', (n) => goFile(n, { source: 'operator' })],
    ['no nonce', (n) => { const x = goFile(n); delete x.nonce; return x; }],
    ['takenAt garbage', (n) => goFile(n, { takenAt: 'yesterday' })],
  ];
  for (const [name, mk] of bad) {
    let f = null;
    const { g, now } = gov({ file: () => f });
    f = mk(now());
    const p = await g.pullChainAttestation();
    assert.equal(p.ok, false, `${name}: pull reports not ok`);
    assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required', `${name}: refused`);
  }
});

test('attestation: a valid GO older than 60 s by the ENGINE clock at the start is refused (the clock, not the file, decides)', { todo: TODO }, async () => {
  let f = null;
  const { g, now, tick } = gov({ file: () => f });
  f = goFile(now());                                                    // takenAt = now − 17 s
  await g.pullChainAttestation();
  tick(44000);                                                          // → 61 s old at the start
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required');
});

test('attestation: disarm clears a pending GO (re-arming does not bring it back)', { todo: TODO }, async () => {
  let f = null;
  const { g, now } = gov({ file: () => f });
  f = goFile(now());
  await g.pullChainAttestation();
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

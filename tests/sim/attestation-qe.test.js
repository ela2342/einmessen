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
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: FS };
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

// ---- AD §57 NG-5 (iii)–(v): the NO-GO reason file exactly as tests/live/chain_snapshot.py write_nogo() writes it
// ({source, verdict 'NO-GO', reasons[≥1], takenAt}); the code list is the harness's NOGO_CODES (= the engine's CHAIN_NOGO_CODES,
// pinned by chain_snapshot --selftest)
const NOGO_CODES = ['chain-routing-not-diagonal', 'chain-routing-unknown', 'chain-differs-from-reference', 'chain-unreadable',
  'chain-not-stopped', 'no-reference', 'reference-not-approved', 'watch-stopped'];
const noGoFile = (now, reasons) => ({ source: 'chain-check', verdict: 'NO-GO', reasons, takenAt: iso(now - 9000) });
const errOf = (fn) => { try { fn(); return null; } catch (e) { return e; } };

test('NG-5 (iii): a NO-GO reason file refuses the start (chain-attestation-required, the reason passed on), for every code', async () => {
  const { CHAIN_NOGO_CODES } = await import('../../src/engine/io/adapter.js');
  assert.deepEqual([...CHAIN_NOGO_CODES], NOGO_CODES, 'engine list = harness list');
  for (const c of NOGO_CODES) {
    let f = null;
    const { g, now } = gov({ file: () => f });
    f = noGoFile(now(), [c]);
    await g.pullChainAttestation();
    const e = errOf(() => g.check(prog(-40), CTX));
    assert.equal(e?.code, 'chain-attestation-required', c);
    assert.ok((e.details?.reasons ?? []).includes(c) || String(e.message).includes(c), `${c}: the reason reaches the error (${JSON.stringify(e.details)})`);
    assert.equal(code(() => g.check(prog(-50), CTX)), 'ok', `${c}: below the attestation level nothing changes`);
  }
});

test('NG-5 (iii): a NO-GO file during a chain-check-attested program stops it in the follow-up (chain-attestation-lost with the reason)', async () => {
  let f = null, now = Date.now();
  const policy = createSafetyPolicy({ attestationAboveDbfsRms: -45, chainAttestationUrl: 'tests/live/out/chain-go.json', chainReferenceSha: REF });
  const g = new SafetyGovernor({ policy, attestationFetch: async () => f, clock: () => now, followUpMs: 50 });
  armQe(g, CTX.deviceKey);
  g.bindActivity(() => true);                                          // "a program is playing"
  const lost = []; g.on((e) => { if (e.type === 'chain-attestation-lost') lost.push(e); });
  f = goFile(now); await g.pullChainAttestation();
  assert.equal(code(() => g.check(prog(-40), CTX)), 'ok', 'started on a full GO');
  f = goFile(now, { mode: 'light' });
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(lost, [], 'a valid light follow-up keeps it going');
  f = noGoFile(now, ['chain-routing-not-diagonal']);
  const t0 = Date.now(); while (!lost.length && Date.now() - t0 < 2000) await new Promise((r) => setTimeout(r, 20));
  assert.equal(lost.length, 1, 'stopped by the NO-GO');
  assert.deepEqual(lost[0].reasons, ['chain-routing-not-diagonal']);
  assert.deepEqual([...(lost[0].nogo?.codes ?? [])], ['chain-routing-not-diagonal']);
  g.disarm('test');
});

test('NG-5 (iv): a NO-GO file with GO-shaped extra fields (nonce, referenceSha, mode, chainGainDbByOut) is still refused', async () => {
  let f = null;
  const { g, now } = gov({ file: () => f });
  f = { ...goFile(now()), verdict: 'NO-GO', reasons: ['chain-differs-from-reference'], chainGainDbByOut: { 0: 20 } };
  await g.pullChainAttestation();
  assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required');
  for (const v of ['no-go', 'NOGO', 'go', ' GO', 'GO ', true, 1, null]) {
    f = { ...goFile(now()), verdict: v };
    await g.pullChainAttestation();
    assert.equal(code(() => g.check(prog(-40), CTX)), 'chain-attestation-required', `verdict ${JSON.stringify(v)}`);
  }
});

test('NG-5 (v): unknown, empty or malformed reason codes → the generic "unknown reason" (still NO-GO); known codes keep their text', async () => {
  const { noGoInfo } = await import('../../src/engine/io/adapter.js');
  const { SAFETY_ERROR_CODES } = await import('../../src/contracts/safety.js');
  const now = Date.now();
  for (const reasons of [['bogus-code'], [], ['Chain-Routing'], ['x'.repeat(65)], ['chain-routing-not-diagonal', 'bogus']]) {
    const info = noGoInfo({ verdict: 'NO-GO', reasons, takenAt: iso(now) }, now);
    assert.ok(info.codes.includes('chain-nogo-unknown'), `${JSON.stringify(reasons)} → ${JSON.stringify(info.codes)}`);
  }
  for (const c of NOGO_CODES) assert.deepEqual([...noGoInfo({ verdict: 'NO-GO', reasons: [c], takenAt: iso(now) }, now).codes], [c], c);
  const info = noGoInfo({ verdict: 'NO-GO', reasons: ['watch-stopped'] }, now);
  assert.equal(info.takenAt, null, 'no takenAt → shown as old (NG-4)');
  assert.equal(typeof SAFETY_ERROR_CODES['chain-nogo-unknown'], 'string', 'the generic contract text exists');
  for (const c of NOGO_CODES) assert.equal(typeof SAFETY_ERROR_CODES[c], 'string', `${c}: a contract text exists`);
  // the UI's text (tests/unit/ui/audio-service.test.js pins the wording): an unknown code in a NO-GO → the generic reason
  const { safetyCodeText } = await import('../../src/ui/services/audio.js');
  const t = safetyCodeText('chain-attestation-required', { reasons: ['bogus-code'], nogo: noGoInfo({ verdict: 'NO-GO', reasons: ['bogus-code'], takenAt: iso(now) }, now) });
  assert.match(t, /without a reason einmessen knows/, t);
});

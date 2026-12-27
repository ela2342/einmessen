// QE Q-POLICY / Q-PROV (test-plan §2.1; D-007, D-011, D-014, D-068; AD SP-1…SP-9). D-068: no device-name or channel-count
// rule any more; the device labels here are neutral fixtures (BUG-079: never the owner's device names).
// Pure Node: SafetyGovernor.check() and the sim adapter only. No audio device, no WebAudio, nothing under local/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildPlan, SafetyGovernor, programFromPlan, pinkProgram, STRICT_POLICY, isDeployablePolicy,
         createAdapter } from '../../src/engine/index.js';
import { MAX_OUTPUT_CHANNELS } from '../../src/engine/io/safety-policy.js';
import * as engine from '../../src/engine/index.js';
import { runLevelLadder } from '../../src/engine/ladder.js';
import { createEngineClient } from '../../src/engine/client.js';
import { createSafetyPolicy, parseSafetyUnlock } from '../../src/engine/io/safety-policy.js';
import { SAFETY_ERROR_CODES } from '../../src/contracts/safety.js';
import { armQe } from '../lib/topology.js';
import { attestedGovernor } from './_attest-qe.js';
import { RAMP_ROOM } from '../unit/engine/_ladder.js';

const LOCAL = fileURLToPath(new URL('../../local/', import.meta.url));
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'qe-dev', maxOutChannels: 16, sampleRate: 48000 };   // BUG-055: the rate is part of every check
const CH3 = [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }];

function armed(policy) { const g = new SafetyGovernor(policy ? { policy } : {}); armQe(g, CTX.deviceKey); return g; }
function code(fn) { try { fn(); } catch (e) { return e.code ?? e.name; } return 'no error'; }
function rejects(fn, expected, what) {
  const c = code(fn);
  assert.ok(Array.isArray(expected) ? expected.includes(c) : c === expected, `${what}: expected ${expected}, got ${c}`);
}
const plan3 = (over = {}) => buildPlan({ channels: CH3, ...over });
const clone = (p) => ({ ...p, buffers: new Map([...p.buffers].map(([k, v]) => [k, Float32Array.from(v)])), fade: { ...p.fade } });

test('precondition: no owner unlock file exists, and no test creates one (D-014)', () => {
  assert.equal(existsSync(LOCAL + 'safety-unlock.json'), false, 'local/safety-unlock.json must not exist for autonomous tests');
});

test('strict default (D-056 step c, D-068): cap −20 dBFS RMS, attestation above −35, pink/multinoise, every output up to 32, no device rule', () => {
  assert.equal(STRICT_POLICY.capDbfsRms, -20);
  assert.equal(STRICT_POLICY.attestationAboveDbfsRms, -35, 'above −35 every start needs a chain attestation');
  assert.deepEqual([...STRICT_POLICY.channels].sort((a, b) => a - b), Array.from({ length: MAX_OUTPUT_CHANNELS }, (_, i) => i));
  assert.equal(MAX_OUTPUT_CHANNELS, 32);
  assert.deepEqual([...STRICT_POLICY.signalTypes].sort(), ['multinoise', 'pink']);
  assert.equal('requiredMaxChannelCount' in STRICT_POLICY, false, 'D-068: no channel-count rule');
  assert.equal('outputLabelPatterns' in STRICT_POLICY, false, 'D-068: no device-name rule');
  assert.equal(isDeployablePolicy(STRICT_POLICY), true);
  const g = armed();
  assert.ok(g.check(programFromPlan(plan3()), CTX), 'the default engine program passes');
});

test('level: above the cap (−20) is rejected, never clamped (E-11); above −35 without an attestation is refused too', async () => {
  for (const lv of [-19.99, -10, 0]) rejects(() => plan3({ levelDbfsRms: lv }), 'level-above-cap', `plan at ${lv}`);
  for (const lv of [-20, -36, -50]) assert.equal(plan3({ levelDbfsRms: lv }).levelDbfsRms, lv, `plan at ${lv} kept exactly (no clamp)`);
  // the cap is the reason even WITH a valid attestation (so the attestation can never lift it)
  const ga = attestedGovernor(); armQe(ga, CTX.deviceKey);   // §19.4: attested per check (tests/sim/_attest-qe.js), no GO file to pull
  rejects(() => pinkProgram({ out: 0, levelDbfsRms: -19.99, durationS: 2 }) && ga.check(pinkProgram({ out: 0, levelDbfsRms: -19.99, durationS: 2 }), CTX),
    'level-above-cap', 'pink at −19.99 with an attestation');
  // between −35 and −20: refused without an attestation, accepted with one
  rejects(() => armed().check(pinkProgram({ out: 0, levelDbfsRms: -34.9, durationS: 2 }), CTX), 'chain-attestation-required', 'pink at −34.9 without attestation');
  assert.ok(ga.check(pinkProgram({ out: 0, levelDbfsRms: -20, durationS: 2 }), CTX), 'pink at the cap −20 with an attestation');
});

test('channels and signal types outside the policy are refused; an output the device lacks is refused', () => {
  rejects(() => armed().check(programFromPlan(buildPlan({ channels: [{ out: MAX_OUTPUT_CHANNELS, role: 'X', kind: 'main' }] })), { ...CTX, maxOutChannels: 64 }),
    ['channel-not-allowed', 'channels'], `out ${MAX_OUTPUT_CHANNELS + 1} (beyond the policy's 32)`);
  rejects(() => armed().check(programFromPlan(plan3()), { ...CTX, maxOutChannels: 2 }), 'channel-missing', 'out 3 (Sub) on a 2-output device');
  const p = programFromPlan(plan3()); p.signalType = 'sweep';
  rejects(() => armed().check(p, CTX), ['signal-not-allowed', 'provenance'], 'signalType sweep');
});

test('D-068: any output device may be chosen, whatever its name or channel count (no fallback, no device rule)', () => {
  const prog = programFromPlan(plan3());
  for (const [label, n] of [['Example Interface 2ch', 3], ['Some USB Audio', 8], ['Example Virtual 16ch', 16], ['Aggregate Device', 32],
                            ['Built-in Output', 3], ['', 3]]) {
    const g = armed();
    assert.ok(g.check(prog, { ...CTX, outputLabel: label, maxOutChannels: n }), `label ${JSON.stringify(label)} with ${n} outputs is not refused`);
  }
});

test('arming: not armed / other device → refused', () => {
  rejects(() => new SafetyGovernor().check(programFromPlan(plan3()), CTX), 'not-armed', 'not armed');
  rejects(() => armed().check(programFromPlan(plan3()), { ...CTX, deviceKey: 'other' }), ['device-changed', 'not-armed'], 'other device');
});

test('SP-1: policy is not writable; test-only policies are not deployable; factory not on the public API', () => {
  const g = armed();
  assert.throws(() => { g.policy = createSafetyPolicy({ capDbfsRms: -30 }); }, TypeError, 'setter must not exist');
  assert.equal(g.policy, STRICT_POLICY);
  const t = createSafetyPolicy({ capDbfsRms: -32 });
  assert.equal(isDeployablePolicy(t), false);
  assert.equal('createSafetyPolicy' in engine, false, 'index.js must not export createSafetyPolicy');
  assert.equal('parseSafetyUnlock' in engine, false, 'index.js must not export parseSafetyUnlock');
  rejects(() => new SafetyGovernor({ policy: { capDbfsRms: 0, channels: [0, 1, 2, 3, 4, 5, 6, 7] } }), 'invalid-policy', 'forged policy object');
});

test('SP-1 / ?audio=live guard in Node: the WebAudio adapter is refused outright (audio-mode)', async () => {
  // In Node there is no ?audio=live page, so the guard fires before the policy check (fail-safe). The policy-not-deployable
  // path is covered in tests/sim/safety-live-page.test.js (own process with a fake ?audio=live page).
  const g = new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -32 }) });
  let c = 'no error';
  try { const a = createAdapter('webaudio', { governor: g }); await a.open?.({}); } catch (e) { c = e.code ?? e.name; }
  assert.equal(c, 'audio-mode');
  assert.ok('audio-mode' in SAFETY_ERROR_CODES);
});

test('D-058 SAFE-1: no unlock content is accepted any more, not even the formerly valid −30 — every text → unlock-invalid', () => {
  for (const t of ['{"capDbfsRms": -30}', '{"capDbfsRms": -32}', '{"capDbfsRms": -35}', '{"capDbfsRms": -40}', '{"outputLabels": ["Example Interface 16ch"]}', '{"channels": [0, 1, 2]}', '{"capDbfsRms": -29.9}', '{"capDbfsRms": 0}',
                   '{"capDbfsRms": "loud"}', 'not json', '[]', '{}', '', '{"signalTypes": ["sine"]}', '{"channels": []}']) {
    let code = 'accepted', msg = '';
    try { parseSafetyUnlock(t); } catch (e) { code = e.code ?? e.name; msg = e.message; }
    assert.equal(code, 'unlock-invalid', `unlock ${JSON.stringify(t)} must be refused`);
    assert.match(msg, /no longer supported|D-058/, `the refusal names D-058 (${msg})`);
  }
  // and the default policy stays the strict one (cap −35 in force until E-90/D-056 lands)
  assert.equal(createSafetyPolicy(), STRICT_POLICY);
});

test('SP-2 provenance: hand-built or altered buffers are refused', () => {
  for (const c of ['provenance', 'fade', 'level-above-cap', 'channel-missing', 'policy-not-deployable']) assert.ok(c in SAFETY_ERROR_CODES, c);
  for (const c of ['channel-count', 'output-not-allowed']) assert.equal(c in SAFETY_ERROR_CODES, false, `D-068: '${c}' is gone`);
  const g = armed(), base = programFromPlan(plan3());
  const sine = new Float32Array(base.playFrames);
  for (let i = 0; i < sine.length; i++) sine[i] = 0.025 * Math.sin(2 * Math.PI * 1000 * i / 48000);   // ≈ −35 dBFS RMS
  rejects(() => g.check({ ...base, provenance: undefined }, CTX), 'provenance', 'no provenance');
  rejects(() => g.check({ ...clone(base), buffers: new Map([[0, sine], [1, base.buffers.get(1)], [2, base.buffers.get(2)]]) }, CTX),
    'provenance', 'sine labelled multinoise');
  const t = clone(base); t.buffers.get(0)[100000] *= 1.001;
  rejects(() => g.check(t, CTX), 'provenance', 'one sample altered by 0.1 %');
  const pk = pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 2 });
  const forged = { ...pk, buffers: new Map([[1, sine.subarray(0, pk.playFrames)]]) };
  rejects(() => armed().check(forged, CTX), 'provenance', 'sine in a pink program');
});

test('SP-3 fade and schedule: fade 0, 1 sample, ≠ 50 ms, manipulated playFrames/periodSamples → refused', () => {
  const g = armed(), base = programFromPlan(plan3());
  for (const f of [0, 1, 2399]) {
    const t = clone(base);
    for (const k of Object.keys(t.fade)) if (typeof t.fade[k] === 'number' && /frames|samples/i.test(k)) t.fade[k] = f;
    rejects(() => g.check(t, CTX), ['fade', 'provenance'], `fade length ${f}`);
  }
  rejects(() => g.check({ ...clone(base), playFrames: base.playFrames + 48000 }, CTX), 'fade', 'playFrames + 1 s');
  rejects(() => g.check({ ...clone(base), periodSamples: base.periodSamples * 64 }, CTX), 'provenance', 'periodSamples × 64');
  rejects(() => plan3({ tFadeS: 0.001 }), ['fade', 'tfade', 'plan', 'fade-s'], 'buildPlan with a 1 ms fade');
});

test('BUG-055: check() refuses a ctx without a sample rate and any program whose rate differs from the context', () => {
  const g = armed(), prog = programFromPlan(plan3());
  const { sampleRate, ...noRate } = CTX;
  rejects(() => g.check(prog, noRate), 'sample-rate', 'ctx without sampleRate');
  for (const r of [44100, 96000, 47999, 0, NaN, '48000']) rejects(() => g.check(prog, { ...CTX, sampleRate: r }), 'sample-rate', `ctx rate ${r} ≠ program 48000`);
  assert.ok(g.check(prog, CTX), 'matching 48000 passes');
});

test('SP-8 narrow band / sine-like stimulus refused', () => {
  rejects(() => plan3({ stimulusBandHz: [997, 998] }), 'band', 'stimulusBandHz [997, 998]');
  rejects(() => plan3({ validBandHz: [990, 1000] }), 'band', 'validBandHz narrowed');
});

// bit-identical Float32 buffers per out. E-70 (strictRamp): the checked program carries the governor's preamble in front, so
// the regenerated content sits at [preambleFrames, …); the preamble itself must never hold a sample louder than the content.
// Compared with Buffer.equals (never assert.deepEqual on multi-MB arrays: its diff got the process SIGKILLed, worker-engine).
const sameAs = (got, ref, what) => {
  const pf = got.preambleFrames ?? 0;
  assert.ok(Number.isInteger(pf) && pf >= 0, `${what}: preambleFrames ${pf}`);
  for (const [k, v] of ref.buffers) {
    const g = got.buffers.get(k);
    assert.ok(g instanceof Float32Array, `${what}: out ${k} present`);
    assert.equal(g.length, pf + v.length, `${what}: out ${k} length = preamble ${pf} + content ${v.length}`);
    const same = Buffer.from(g.buffer, g.byteOffset + pf * 4, v.length * 4).equals(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
    assert.ok(same, `${what}: out ${k} content differs from the regenerated program`);
    let pk = 0, pp = 0;
    for (let i = 0; i < v.length; i++) pk = Math.max(pk, Math.abs(v[i]));
    for (let i = 0; i < pf; i++) pp = Math.max(pp, Math.abs(g[i]));
    assert.ok(pp <= pk, `${what}: out ${k} preamble peak ${pp} > content peak ${pk}`);
  }
};

test('SP-9 lying Map subclass: get() lie → provenance; iteration lie → passes, but only the regenerated program is returned', () => {
  const base = programFromPlan(plan3()), fresh = programFromPlan(plan3()), loud = new Float32Array(base.playFrames).fill(0.9);
  class LyingGet extends Map { get(k) { return k === 0 && this.calls++ > 0 ? loud : super.get(k); } }
  const m1 = new LyingGet(base.buffers); m1.calls = 0;
  let r1; const c1 = code(() => { r1 = armed().check({ ...base, buffers: m1 }, CTX); });
  if (c1 !== 'provenance') { assert.equal(c1, 'no error'); sameAs(r1, fresh, 'lying get'); }
  class LyingIter extends Map { *entries() { yield [0, loud]; } [Symbol.iterator]() { return this.entries(); } values() { return [loud][Symbol.iterator](); } }
  const m2 = new LyingIter(base.buffers);
  const r2 = armed().check({ ...base, buffers: m2 }, CTX);
  assert.equal(r2.checked, true); assert.ok(Object.isFrozen(r2.fade), 'fade frozen');
  assert.equal(typeof r2.buffers.set, 'undefined', 'returned buffers are read-only');
  sameAs(r2, fresh, 'lying iteration');
});

// The real level ladder on the sim adapter (WD-1: the only way to get a measurement expectation is an engine-issued handle).
async function simWithLadder(channels = plan3().channels) {
  // step (c): in the ideal room the ladder stops early (confirmed −50); RAMP_ROOM makes it ramp to the planned −35, so the
  // attack cases below run unchanged at −35 (their property is the handle/provenance, not the early stop)
  const g = new SafetyGovernor(), a = createAdapter('sim', { governor: g, room: RAMP_ROOM });
  await a.open();
  armQe(g, a.deviceKey());
  const r = await runLevelLadder({ adapter: a, client: createEngineClient({ mode: 'inline' }), channels });
  assert.equal(r.ok, true, `ladder on the ideal sim room: ${r.code} ${r.message}`);
  return { g, a, handle: r.handle };
}
async function playCode(a, prog, opts) { try { await a.play(prog, opts); } catch (e) { return e.code ?? e.name; } finally { a.stopAll(); } return 'no error'; }

test('SP-9 sim adapter: outputTap is exactly the regenerated program, never the caller object', async () => {
  const { a, handle } = await simWithLadder();
  const base = programFromPlan(plan3()), loud = new Float32Array(base.playFrames).fill(0.9);
  class LyingIter extends Map { *entries() { yield [0, loud]; } [Symbol.iterator]() { return this.entries(); } }
  try {
    await a.play({ ...base, buffers: new LyingIter(base.buffers) }, { ladder: handle });
    assert.ok(a.outputTap && a.outputTap.checked === true, 'outputTap holds the checked program');
    sameAs(a.outputTap, programFromPlan(plan3()), 'sim outputTap');
  } finally { a.stopAll(); await a.close(); }
});

test('WD-1: a measurement needs an engine-issued ladder handle; free numbers, copies and forgeries are refused', async () => {
  const { a, handle } = await simWithLadder();
  try {
    const prog = () => programFromPlan(plan3());
    assert.equal(await playCode(a, prog(), {}), 'ladder-required', 'no handle');
    for (const v of [0, 100, -45, null])
      assert.equal(await playCode(a, prog(), { expectedMicDbfs: v }), 'ladder-required', `free number expectedMicDbfs=${v}`);
    const copy = JSON.parse(JSON.stringify(handle ?? {}));
    assert.equal(await playCode(a, prog(), { ladder: copy }), 'ladder-untrusted', 'JSON copy of the handle');
    assert.equal(await playCode(a, prog(), { ladder: { ...handle } }), 'ladder-untrusted', 'spread copy of the handle');
    assert.equal(await playCode(a, prog(), { ladder: new Proxy(handle, {}) }), 'ladder-untrusted', 'proxy of the handle');
    assert.equal(await playCode(a, prog(), { ladder: Object.create(handle) }), 'ladder-untrusted', 'object inheriting from the handle');
    assert.equal(await playCode(a, prog(), { ladder: handle }), 'no error', 'the genuine handle works');
  } finally { a.stopAll(); await a.close(); }
});

test('WD-1: the handle covers only its outputs and trims, and dies with its audio session (reopen)', async () => {
  const { g, a, handle } = await simWithLadder(buildPlan({ channels: CH3.slice(0, 2) }).channels);   // ladder on outputs 1–2 only
  try {
    // a subset of the laddered outputs is fine by design (planExpectation sums the laddered channels); a superset is not
    assert.equal(await playCode(a, programFromPlan(buildPlan({ channels: CH3.slice(0, 1) })), { ladder: handle }), 'no error', 'subset (output 1)');
    assert.equal(await playCode(a, programFromPlan(plan3()), { ladder: handle }), 'ladder-stale', 'output 3 was not part of the ladder');
    // step (c), RELAXED by design (listed for the AD): a LOWER trim after the ladder is quieter than confirmed → allowed
    // ("trims only lower further"); the safety direction stays strict in the inverse case below
    const trimmed = [{ ...CH3[0], trimDb: -3 }, CH3[1]];
    assert.equal(await playCode(a, programFromPlan(buildPlan({ channels: trimmed })), { ladder: handle }), 'no error', 'a lower trim (quieter) plays');
    const two = programFromPlan(buildPlan({ channels: CH3.slice(0, 2) }));
    assert.equal(await playCode(a, two, { ladder: handle }), 'no error', 'same outputs and trims');
    await a.close(); await a.open(); armQe(g, a.deviceKey());
    assert.equal(await playCode(a, programFromPlan(buildPlan({ channels: CH3.slice(0, 2) })), { ladder: handle }), 'ladder-stale', 'handle reused after reopen');
  } finally { a.stopAll(); await a.close(); }
});

test('step (c): laddered with trim −3 → a later program at trim 0 (3 dB above the confirmed level) is refused level-above-confirmed', async () => {
  const { a, handle } = await simWithLadder(buildPlan({ channels: [{ ...CH3[0], trimDb: -3 }, CH3[1]] }).channels);
  try {
    assert.equal(await playCode(a, programFromPlan(buildPlan({ channels: CH3.slice(0, 2) })), { ladder: handle }), 'level-above-confirmed', 'trim raised back to 0');
    assert.equal(await playCode(a, programFromPlan(buildPlan({ channels: [{ ...CH3[0], trimDb: -3 }, CH3[1]] })), { ladder: handle }), 'no error', 'the laddered trim plays');
  } finally { a.stopAll(); await a.close(); }
});

test('SP-11: mutating the caller program after play() does not change what the sim renders', async () => {
  const { a, handle } = await simWithLadder();
  try {
    const prog = programFromPlan(plan3());
    await a.play(prog, { ladder: handle });
    const snap = new Map([...a.outputTap.buffers].map(([k, v]) => [k, Float32Array.from(v)]));
    for (const v of prog.buffers.values()) v.fill(0.9);                      // the caller scribbles over its own buffers
    try { prog.fade.inS = 0; } catch { /* frozen is fine */ }
    for (const [k, v] of a.outputTap.buffers) assert.deepEqual(Float32Array.from(v), snap.get(k), `output ${k} unchanged`);
    assert.notEqual(a.outputTap, prog, 'outputTap is not the caller object');
  } finally { a.stopAll(); await a.close(); }
});

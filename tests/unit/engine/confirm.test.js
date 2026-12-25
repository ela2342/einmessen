// IC-2 / IC-4 (AD §54, architecture §3.1 "Confirmations are bound", QE conditions 1–4): a protection / power confirmation
// counts only for the output identity it was made on, the driver's channel and id, and exactly the confirmed values.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { bindConfirmation, confirmationValid, confirmationOutputKey, confirmationValue, driverConfirmed, validateTopology } from '../../../src/contracts/session.js';
import { SafetyGovernor, pinkProgram } from '../../../src/engine/io/adapter.js';
import { createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SIM_OUTPUT, bound, withId } from './_confirm.js';

const opened = [];
after(async () => { for (const a of opened) await a.close(); });
const A = SIM_OUTPUT, B = Object.freeze({ deviceId: 'other-out', label: 'Example Interface 16ch' });
const tops = (o = {}) => { const t = simpleTopology(); Object.assign(t.drivers[0], { protectionHpHz: 100, protectionConfirmed: true, ...o }); return t; };
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };

test('IC-2/IC-4 helpers: key = deviceId | label | channel | driver; weak outputs never bind; value covers every confirmed field', () => {
  const d = { id: 'drv-0', out: 0, protectionHpHz: 100, peMaxW: 7, zMinOhm: 3.2 };
  assert.equal(confirmationOutputKey(A, d), JSON.stringify(['sim-out', 'Sim output', 0, 'drv-0']));
  for (const weak of [{ deviceId: '', label: 'X' }, { deviceId: 'default', label: 'X' }, { deviceId: 'Communications', label: 'X' }, { deviceId: 'x', label: '' }, { deviceId: 'x', label: '  ' }, null, { label: 'X' }]) {
    assert.equal(confirmationOutputKey(weak, d), null, JSON.stringify(weak));
    assert.throws(() => bindConfirmation({ identity: weak, driver: d, kind: 'protection' }), (e) => e.code === 'confirmation-weak-output');
  }
  assert.deepEqual(confirmationValue('protection', d), { protectionHpHz: 100 });
  assert.deepEqual(confirmationValue('power', d), { peMaxW: 7, zMinOhm: 3.2 });
  const b = bindConfirmation({ identity: A, driver: d, kind: 'power', at: '2026-12-24T00:00:00Z' });
  assert.deepEqual(Object.keys(b), ['confirmedAt', 'outputKey', 'value']);
  assert.ok(driverConfirmed({ ...d, peMaxConfirmed: b }, 'power', A));
  assert.ok(driverConfirmed(JSON.parse(JSON.stringify({ ...d, peMaxConfirmed: b })), 'power', A), 'a JSON round-trip keeps it valid');
});

test('IC-2 confirmationValid is exact (QE 4): other output, channel, driver, value (type too), extra/missing key, future or bad date, legacy true → false', () => {
  const d = { id: 'drv-0', out: 0, protectionHpHz: 100 };
  const b = bindConfirmation({ identity: A, driver: d, kind: 'protection', at: '2026-12-24T00:00:00Z' });
  const ok = (bb, dd = d, id = A) => driverConfirmed({ ...dd, protectionConfirmed: bb }, 'protection', id);
  assert.equal(ok(b), true);
  assert.equal(ok(b, d, B), false, 'another output device');
  assert.equal(ok(b, d, { ...A, label: 'sim output' }), false, 'label case');
  assert.equal(ok(b, d, { ...A, deviceId: 'sim-out ' }), false, 'whitespace');
  assert.equal(ok(b, { ...d, out: 1 }), false, 'the driver moved to another channel');
  assert.equal(ok(b, { ...d, id: 'drv-x' }), false, 'another driver');
  assert.equal(ok(b, { ...d, protectionHpHz: 40 }), false, 'the value was edited (100 → 40 Hz)');
  assert.equal(ok({ ...b, value: { protectionHpHz: '100' } }), false, 'string value');
  assert.equal(ok({ ...b, value: { protectionHpHz: NaN } }, { ...d, protectionHpHz: NaN }), false, 'NaN never confirms, even matching itself');
  assert.equal(ok({ ...b, extra: 1 }), false, 'extra key');
  const { confirmedAt, ...noDate } = b; void confirmedAt;
  assert.equal(ok(noDate), false, 'missing key');
  assert.equal(ok({ ...b, confirmedAt: new Date(Date.now() + 3600e3).toISOString() }), false, 'in the future');
  assert.equal(ok({ ...b, confirmedAt: 'yesterday' }), false, 'not ISO');
  assert.equal(ok(true), false, 'legacy true → unconfirmed');
  assert.equal(ok(Object.assign(Object.create({ x: 1 }), b)), false, 'not a plain object');
  assert.equal(confirmationValid(b, { outputKey: null, value: { protectionHpHz: 100 } }), false, 'a weak output (null key) never confirms');
  // the validator: legacy true loads; a binding loads; anything else is field-invalid
  const t = simpleTopology();
  for (const [v, okShape] of [[true, true], [false, true], [b, true], ['yes', false], [{ ...b, extra: 1 }, false], [[b], false]]) {
    t.drivers[0].protectionConfirmed = v; t.drivers[0].protectionHpHz = 100;
    assert.equal(validateTopology(t).some((i) => i.code === 'field-invalid' && i.field === 'protectionConfirmed'), !okShape, JSON.stringify(v));
  }
});

test('IC-2 governor: protection bound to output A — arm on A ok; on B, without identity, or legacy true → protection-unconfirmed; edited value → refused', () => {
  const tA = bound(tops(), A);
  assert.equal(withId(new SafetyGovernor(), A).arm('k', { topology: tA }), undefined);
  assert.throws(() => withId(new SafetyGovernor(), B).arm('k', { topology: tA }), (e) => e.code === 'protection-unconfirmed');
  assert.throws(() => new SafetyGovernor().arm('k', { topology: tA }), (e) => e.code === 'protection-unconfirmed', 'no identity: fail-safe');
  assert.throws(() => withId(new SafetyGovernor(), A).arm('k', { topology: tops() }), (e) => e.code === 'protection-unconfirmed', 'legacy true');
  const edited = structuredClone(tA); edited.drivers[0].protectionHpHz = 40;
  assert.throws(() => withId(new SafetyGovernor(), A).arm('k', { topology: edited }), (e) => e.code === 'protection-unconfirmed', 'value edited after confirming');
  const g = withId(new SafetyGovernor(), A); g.arm('k', { topology: tA });
  assert.throws(() => g.setTopology(edited), (e) => e.code === 'protection-unconfirmed', 'setTopology judges it too');
});


test('IC-2 sim: confirmations judged for the opened output; an output change after arming refuses the next start (device-changed) until re-armed', async () => {
  const a = createSimAdapter({ room: 'ideal', speed: 400 }); opened.push(a);
  await a.open();
  assert.deepEqual({ ...a.outputIdentity() }, { ...SIM_OUTPUT });
  a.governor.arm(a.deviceKey(), { topology: bound(tops(), A) });
  const pb = a.play(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1 })); pb.stop(); await pb.done;
  // simulate a device change without a re-arm: the governor re-reads the identity at every start
  a.governor.attachOutputIdentity(() => B);
  assert.throws(() => a.play(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 1 })), (e) => e.code === 'device-changed');
  assert.throws(() => a.governor.arm(a.deviceKey()), (e) => e.code === 'protection-unconfirmed', 're-arm on B: the A confirmation does not count');
});

// SAFE-2 (architecture §3.1 FINAL): the only trusted chain gain is policy.chainReferenceGainDbByOut; the GO's is a cross-check
const REF = 'a'.repeat(64);
function gov({ gain = 39.48, d0 = {}, id = A, att = -10, file = null } = {}) {
  let f = file;
  const g = withId(new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: att, chainAttestationUrl: 'go.json', chainReferenceSha: REF,
    chainReferenceGainDbByOut: gain === null ? null : { 0: gain } }), attestationFetch: async () => f }), id);
  const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true });
  const tb = bound(t, A); Object.assign(tb.drivers[0], d0);
  g.arm('k', { topology: tb });
  return { g, setFile: (x) => { f = x; } };
}
const codeOf = (g, lv, out = 0) => { try { const r = g.check(pinkProgram({ out, levelDbfsRms: lv, durationS: 1 }), CTX); return { ok: r }; } catch (e) { return { e }; } };

test('IC-2 governor: power data bound to output + { peMaxW, zMinOhm } — on B or with zMinOhm/peMaxW raised → only the cap + driver-limit-unconfirmed', () => {
  assert.equal(codeOf(gov().g, -31).e?.code, 'level-above-driver-limit', 'bound to A, armed on A: the limit (−32.0) applies');
  for (const [id, d0, why] of [[B, {}, 'another output'], [A, { zMinOhm: 8 }, 'zMinOhm raised after confirming (would raise L_max)'], [A, { peMaxW: 70 }, 'peMaxW raised']]) {
    const r = codeOf(gov({ id, d0 }).g, -31);
    assert.ok(r.ok, `${why}: ${r.e}`); assert.deepEqual([...r.ok.warnings], ['driver-limit-unconfirmed'], why);
  }
});

test('SAFE-2 v1.63: input ranges refused (never clamped), plausibility warnings; no values → no warning; incomplete/unconfirmed → warning', () => {
  const issues = (d0) => { const t = simpleTopology(); Object.assign(t.drivers[0], d0); return validateTopology(t).filter((i) => i.id === t.drivers[0].id); };
  const inv = (d0, f) => issues(d0).some((i) => i.code === 'field-invalid' && i.field === f);
  for (const v of [0.4, 5001, 0, -1, NaN, Infinity]) assert.ok(inv({ peMaxW: v }, 'peMaxW'), `peMaxW ${v}`);
  for (const v of [0.5, 7, 5000]) assert.ok(!inv({ peMaxW: v }, 'peMaxW'), `peMaxW ${v} ok`);
  for (const v of [0.9, 32.1, 0, NaN]) assert.ok(inv({ zMinOhm: v }, 'zMinOhm'), `zMinOhm ${v}`);
  for (const v of [1, 3.2, 32]) assert.ok(!inv({ zMinOhm: v }, 'zMinOhm'), `zMinOhm ${v} ok`);
  const warn = (d0) => issues(d0).filter((i) => i.code === 'driver-power-implausible' && i.severity === 'warning').length;
  assert.equal(warn({ zMinOhm: 1.5 }), 1); assert.equal(warn({ zMinOhm: 20 }), 1); assert.equal(warn({ zMinOhm: 3.2 }), 0);
  assert.equal(warn({ peMaxW: 0.8 }), 1); assert.equal(warn({ peMaxW: 3000, way: 'high', band: { low: 'x', high: null } }) >= 1, true); assert.equal(warn({ peMaxW: 3000 }), 0, 'a full-range driver may be rated that high');
  const w = (d0) => { const g = withId(new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10, chainReferenceGainDbByOut: { 0: 30 } }) }), A);
    const t = simpleTopology(); Object.assign(t.drivers[0], d0); g.arm('k', { topology: bound(t, A) }); return [...g.check(pinkProgram({ out: 0, levelDbfsRms: -31, durationS: 1 }), CTX).warnings]; };
  assert.deepEqual(w({}), [], 'no values → no warning');
  assert.deepEqual(w({ peMaxW: 7 }), ['driver-limit-unconfirmed'], 'incomplete values');
  assert.deepEqual(w({ peMaxW: 7, zMinOhm: 3.2 }), ['driver-limit-unconfirmed'], 'complete but unconfirmed');
});

test('SAFE-2 §3.1: the limit comes from the reference constant at EVERY level; < −50 → driver-limit-below-floor at every level; null/missing/implausible → driver-limit-unknown-gain at every level; stateless across re-arms', () => {
  // L_max = 10·log10(7/4·3.2) − ref = 7.48 − ref
  const g30 = gov({ gain: 30 }).g;                                    // L_max −22.5: below −35 nothing changes, −22 refused
  assert.ok(codeOf(g30, -50).ok); assert.ok(codeOf(g30, -23).ok);
  assert.equal(codeOf(g30, -22).e?.code, 'level-above-driver-limit');
  assert.deepEqual({ ...g30.driverLimitEstimate(0), limitDbfs: Math.round(g30.driverLimitEstimate(0).limitDbfs * 100) / 100 }, { limitDbfs: -22.52, source: 'reference', driverId: 'drv-0' });
  const g45 = gov({ gain: 45 }).g;                                    // L_max −37.5: binds BELOW −35 too (no GO involved)
  assert.equal(codeOf(g45, -37).e?.code, 'level-above-driver-limit'); assert.ok(codeOf(g45, -38).ok);
  const below = gov({ gain: 60 });                                    // L_max −52.5
  for (const lv of [-31, -50, -60]) { const r = codeOf(below.g, lv); assert.equal(r.e?.code, 'driver-limit-below-floor', `${lv}`); assert.ok(r.e.details.limitDbfs < -50); }
  below.g.disarm('t'); below.g.arm('k');
  assert.equal(codeOf(below.g, -50).e?.code, 'driver-limit-below-floor', 'a re-arm changes nothing (stateless)');
  assert.equal(codeOf(below.g, -50, 1).ok !== undefined, true, 'other outputs unaffected');
  assert.equal(below.g.driverLimitEstimate(0).refused, 'driver-limit-below-floor');
  assert.equal(codeOf(gov({ gain: 57 }).g, -49).e?.code, 'level-above-driver-limit', 'L_max −49.5 ≥ −50: the normal limit');
  for (const gain of [null, NaN, 200, -30, '30']) {
    const g = gov({ gain }).g;
    for (const lv of [-31, -50]) assert.equal(codeOf(g, lv).e?.code, 'driver-limit-unknown-gain', `gain ${gain} at ${lv}`);
    assert.equal(g.driverLimitEstimate(0).refused, 'driver-limit-unknown-gain');
  }
  // without confirmed power data a missing constant changes nothing (cap only)
  const g0 = withId(new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 }) }), A); g0.arm('k', { topology: simpleTopology() });
  assert.ok(codeOf(g0, -21).ok); assert.equal(g0.driverLimitEstimate(0), null);
});

test('SAFE-2 §3.1: the GO chain gain is a cross-check only — above the reference or implausible → NO-GO (start refused); absent or ≤ the reference → fine; it never lifts the limit', async () => {
  const go = (o = {}) => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 's'.repeat(64), takenAt: new Date().toISOString(), referenceSha: REF, nonce: `n${Math.random()}`, mode: 'full', ...o });
  const at = async (file, lv = -25) => { const { g, setFile } = gov({ gain: 30, att: -35 }); setFile(file); await g.pullChainAttestation(); return codeOf(g, lv); };
  assert.ok((await at(go())).ok, 'no gain in the GO: no cross-check');
  assert.ok((await at(go({ chainGainDbByOut: { 0: 29 } }))).ok, 'below the reference');
  assert.ok((await at(go({ chainGainDbByOut: { 0: 30 } }))).ok, 'equal');
  for (const v of [30.1, NaN, 'x', 1000]) assert.equal((await at(go({ chainGainDbByOut: { 0: v } }))).e?.code, 'chain-attestation-required', `GO gain ${v} → NO-GO`);
  assert.equal((await at(go({ chainGainDbByOut: { 0: 10 } }), -22)).e?.code, 'level-above-driver-limit', 'a lower GO gain never raises the reference limit (−22.5)');
});

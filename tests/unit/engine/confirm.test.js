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
const A = SIM_OUTPUT, B = Object.freeze({ deviceId: 'other-out', label: 'BlackHole 16ch' });
const tops = (o = {}) => { const t = simpleTopology(); Object.assign(t.drivers[0], { protectionHpHz: 100, protectionConfirmed: true, ...o }); return t; };
const CTX = { outputLabel: 'BlackHole 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: 48000 };

test('IC-2/IC-4 helpers: key = deviceId | label | channel | driver; weak outputs never bind; value covers every confirmed field', () => {
  const d = { id: 'drv-0', out: 0, protectionHpHz: 100, peMaxW: 7, zMinOhm: 3.2 };
  assert.equal(confirmationOutputKey(A, d), JSON.stringify(['sim-out', 'BlackHole 16ch', 0, 'drv-0']));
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
  assert.equal(ok(b, d, { ...A, label: 'blackhole 16ch' }), false, 'label case');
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

test('IC-2 governor: power data bound to output + { peMaxW, zMinOhm } — on B or with zMinOhm raised → only the cap + driver-limit-unconfirmed', async () => {
  const REF = 'a'.repeat(64);
  const mk = (id, d0) => {
    let file = null;
    const g = withId(new SafetyGovernor({ policy: createSafetyPolicy({ capDbfsRms: -20, chainAttestationUrl: 'go.json', chainReferenceSha: REF, attestationAboveDbfsRms: -35 }),
                                          attestationFetch: async () => file }), id);
    const t = simpleTopology(); Object.assign(t.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true });
    const tb = bound(t, A); Object.assign(tb.drivers[0], d0);
    g.arm('k', { topology: tb });
    file = { source: 'chain-check', verdict: 'GO', snapshotSha: 's'.repeat(64), takenAt: new Date().toISOString(), referenceSha: REF, nonce: `n${Math.random()}`, mode: 'full', chainGainDbByOut: { 0: 39.48 } };
    return g.pullChainAttestation().then(() => { try { return { ok: g.check(pinkProgram({ out: 0, levelDbfsRms: -31, durationS: 2 }), CTX) }; } catch (e) { return { e }; } });
  };
  assert.equal((await mk(A, {})).e?.code, 'level-above-driver-limit', 'bound to A, armed on A: the limit applies');
  for (const [id, d0, why] of [[B, {}, 'another output'], [A, { zMinOhm: 8 }, 'zMinOhm raised after confirming (would raise L_max)'], [A, { peMaxW: 70 }, 'peMaxW raised']]) {
    const r = await mk(id, d0);
    assert.ok(r.ok, `${why}: ${r.e}`); assert.deepEqual([...r.ok.warnings], ['driver-limit-unconfirmed'], why);
  }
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

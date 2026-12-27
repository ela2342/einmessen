// QE IC-2 / IC-4 (AD §54, architecture §3.1 "Confirmations are bound"; QE conditions 1–4 + 7): independent attacks on the
// confirmation bindings, beyond worker-engine's tests/unit/engine/confirm.test.js. Pure Node, no device, no sound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, STRICT_POLICY } from '../../src/engine/index.js';
import { safe2Governor } from '../lib/attest.js';
import { bindConfirmation, confirmationValid, confirmationOutputKey, confirmationValue, driverConfirmed } from '../../src/contracts/session.js';

const FS = 48000;
const A = Object.freeze({ deviceId: 'qe-dev-A', label: 'Example Interface 16ch' });
const B = Object.freeze({ deviceId: 'qe-dev-B', label: 'Example Interface 16ch' });
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: FS };
const code = (fn) => { try { return { code: 'ok', v: fn() }; } catch (e) { return { code: e.code ?? e.name, e }; } };
const UNCONF = ['protection-unconfirmed', 'tweeter-unconfirmed'];

// mono 2-way + sub; tweeter (out 1) XO 3 kHz, protection 1200 Hz confirmed → required 1500 Hz (as rt1-qe)
function topo(tw = {}) {
  return {
    described: { at: '2026-01-01T00:00:00.000Z', by: 'fixture' },   // BB-3: a described fixture
    inputs: [{ id: 'i', name: 'M', refDriver: 'w' }],
    drivers: [
      { id: 'w', name: 'W', out: 0, way: 'low', protectionHpHz: null, band: { low: 'x1', high: 'x2' }, trimDb: 0, group: 'm' },
      { id: 't', name: 'T', out: 1, way: 'high', protectionHpHz: 1200, band: { low: 'x2', high: null }, trimDb: 0, group: 'm', ...tw },
      { id: 's', name: 'S', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp', high: 'x1' }, trimDb: 0, group: 's' },
    ],
    edges: [{ id: 'x1', kind: 'crossover', fcHz: 120, type: 'lr', order: 4, phase: 'zero' }, { id: 'x2', kind: 'crossover', fcHz: 3000, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp', kind: 'protect-hp', fcHz: 25, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'i', driver: 'w', gainDb: 0 }, { input: 'i', driver: 't', gainDb: 0 }, { input: 'i', driver: 's', gainDb: 0 }],
    timingRefDriver: 'w',
  };
}
const tweeter = (t) => t.drivers.find((d) => d.id === 't');
const boundTopo = (identity = A, tw = {}) => { const t = topo(tw); tweeter(t).protectionConfirmed = bindConfirmation({ identity, driver: tweeter(t), kind: 'protection' }); return t; };
const pink = (out, hp, lv = -50) => pinkProgram({ out, levelDbfsRms: lv, durationS: 1, sampleRate: FS, stimulusHpHz: hp });
/** Arm with identity `seen`; → { armCode, g }. The tweeter "sounds" only if arming succeeded AND its program is accepted. */
function armWith(t, seen) {
  let id = seen;
  const g = new SafetyGovernor(); g.attachOutputIdentity(() => id);
  const r = code(() => g.arm('k', { topology: t }));
  return { armCode: r.code, g, setSeen: (x) => { id = x; } };
}
/** Fail-safe outcome for an unconfirmed tweeter: arming refused with an *-unconfirmed code, or its programs refused. */
function assertTweeterSilent({ armCode, g }, what) {
  if (armCode !== 'ok') { assert.ok(UNCONF.includes(armCode), `${what}: arm refused with ${armCode}`); return; }
  for (const hp of [1500, 3000, 8000]) assert.notEqual(code(() => g.check(pink(1, hp), CTX)).code, 'ok', `${what}: tweeter program (HP ${hp}) must be refused`);
}
function assertTweeterPlays({ armCode, g }, what) {
  assert.equal(armCode, 'ok', `${what}: arm`);
  assert.equal(code(() => g.check(pink(1, 1500), CTX)).code, 'ok', `${what}: tweeter at its 1500 Hz minimum`);
}

test('IC-4 key: JSON array of [deviceId, label, out, driverId]; "|" in an id or label cannot collide (QE 7)', () => {
  const d = tweeter(topo());
  assert.equal(confirmationOutputKey(A, d), JSON.stringify(['qe-dev-A', 'Example Interface 16ch', 1, 't']));
  const k1 = confirmationOutputKey({ deviceId: 'x|y', label: 'z' }, d), k2 = confirmationOutputKey({ deviceId: 'x', label: 'y|z' }, d);
  assert.ok(k1 && k2 && k1 !== k2, `${k1} vs ${k2}`);
  // the same driver id on another channel, or another driver on the same channel: other keys
  assert.notEqual(confirmationOutputKey(A, { ...d, out: 2 }), confirmationOutputKey(A, d));
  assert.notEqual(confirmationOutputKey(A, { ...d, id: 't2' }), confirmationOutputKey(A, d));
});

test('QE 3: a weak output never binds and never validates (system default, communications, empty/blank id or label, bad driver)', () => {
  const d = tweeter(topo());
  const weak = [
    { deviceId: '', label: 'Example Interface 16ch' }, { deviceId: 'default', label: 'Default - Example Interface 16ch' }, { deviceId: 'Default', label: 'x' },
    { deviceId: ' default ', label: 'x' }, { deviceId: 'COMMUNICATIONS', label: 'x' }, { deviceId: 'qe-dev-A', label: '' }, { deviceId: 'qe-dev-A', label: '   ' },
    { deviceId: 'qe-dev-A' }, { label: 'x' }, { deviceId: 7, label: 'x' }, null, undefined,
  ];
  for (const id of weak) {
    assert.equal(confirmationOutputKey(id, d), null, `key for ${JSON.stringify(id)}`);
    assert.equal(code(() => bindConfirmation({ identity: id, driver: d, kind: 'protection' })).code, 'confirmation-weak-output', `bind ${JSON.stringify(id)}`);
  }
  for (const bad of [{ ...d, out: -1 }, { ...d, out: 1.5 }, { ...d, out: '1' }, { ...d, id: '' }, { ...d, id: 5 }])
    assert.equal(confirmationOutputKey(A, bad), null, `driver ${JSON.stringify({ out: bad.out, id: bad.id })}`);
  // a valid binding judged on a weak output: invalid
  const b = bindConfirmation({ identity: A, driver: d, kind: 'protection' });
  assert.equal(driverConfirmed({ ...d, protectionConfirmed: b }, 'protection', { deviceId: 'default', label: 'Example Interface 16ch' }), false);
  assert.equal(confirmationValid(b, { outputKey: null, value: confirmationValue('protection', d) }), false);
  assert.equal(confirmationValid(b, { outputKey: '', value: confirmationValue('protection', d) }), false);
});

test('QE 4: every mutation of a valid binding invalidates it (keys, prototype, date, outputKey, value type/fields)', () => {
  const d = tweeter(topo());
  const now = Date.parse('2026-12-24T12:00:00Z');
  const good = bindConfirmation({ identity: A, driver: d, kind: 'protection', at: '2026-12-24T10:00:00Z' });
  const ctx = { outputKey: confirmationOutputKey(A, d), value: confirmationValue('protection', d), now };
  assert.equal(confirmationValid(good, ctx), true, 'the reference binding is valid');
  assert.equal(confirmationValid(JSON.parse(JSON.stringify(good)), ctx), true, 'a JSON round-trip keeps it valid');
  const m = (f) => { const b = structuredClone(good); f(b); return b; };
  const bad = {
    'extra key': m((b) => { b.extra = 1; }),
    'missing confirmedAt': m((b) => { delete b.confirmedAt; }),
    'missing value': m((b) => { delete b.value; }),
    'null prototype': Object.assign(Object.create(null), good),
    'class instance': Object.assign(new (class X {})(), good),
    'array': [good.confirmedAt, good.outputKey, good.value],
    'confirmedAt 1 h in the future': m((b) => { b.confirmedAt = new Date(now + 3600e3).toISOString(); }),
    'confirmedAt 10 s in the future': m((b) => { b.confirmedAt = new Date(now + 10e3).toISOString(); }),
    'confirmedAt not a date': m((b) => { b.confirmedAt = '2026-12-24Tnoon'; }),
    'confirmedAt date only': m((b) => { b.confirmedAt = '2026-12-24'; }),
    'confirmedAt a number': m((b) => { b.confirmedAt = now - 1000; }),
    'outputKey case': m((b) => { b.outputKey = b.outputKey.replace('qe-dev-A', 'QE-DEV-A'); }),
    'outputKey trailing space': m((b) => { b.outputKey += ' '; }),
    'outputKey of output B': m((b) => { b.outputKey = confirmationOutputKey(B, d); }),
    'value as string': m((b) => { b.value.protectionHpHz = '1200'; }),
    'value NaN': m((b) => { b.value.protectionHpHz = NaN; }),
    'value Infinity': m((b) => { b.value.protectionHpHz = Infinity; }),
    'value extra field': m((b) => { b.value.peMaxW = 7; }),
    'value missing field': m((b) => { delete b.value.protectionHpHz; }),
    'value other number': m((b) => { b.value.protectionHpHz = 1199.999; }),
    'value an array': m((b) => { b.value = [1200]; }),
    'legacy true': true, 'false': false, 'null': null, 'string': 'yes',
  };
  for (const [name, b] of Object.entries(bad)) assert.equal(confirmationValid(b, ctx), false, name);
  // the driver's value edited after binding (100 → 40 Hz on a tops-like edit; here 1200 → 400): no longer confirmed
  assert.equal(driverConfirmed({ ...d, protectionHpHz: 400, protectionConfirmed: good }, 'protection', A, now), false, 'value edited');
  assert.equal(driverConfirmed({ ...d, protectionConfirmed: good }, 'protection', A, now), true, 'unedited');
});

test('governor: bound to output A → the tweeter plays on A; on B, as legacy true, or after its value is edited it stays silent', () => {
  assertTweeterPlays(armWith(boundTopo(A), A), 'bound A, seen A');
  assertTweeterSilent(armWith(boundTopo(A), B), 'bound A, seen B');
  assertTweeterSilent(armWith(topo({ protectionConfirmed: true }), A), 'legacy true');
  const edited = boundTopo(A); tweeter(edited).protectionHpHz = 400;            // edited after confirming
  assertTweeterSilent(armWith(edited, A), 'value edited 1200 → 400');
  const moved = boundTopo(A); tweeter(moved).out = 3;                          // same driver id, another channel
  assertTweeterSilent(armWith(moved, A), 'driver moved to out 3');
  assertTweeterSilent(armWith(boundTopo(A), null), 'no output identity');
  assertTweeterSilent(armWith(boundTopo(A), { deviceId: 'default', label: 'Example Interface 16ch' }), 'system default output');
  assertTweeterPlays(armWith(JSON.parse(JSON.stringify(boundTopo(A))), A), 'a JSON round-tripped session');
});

test('QE 2: an output change after arming refuses EVERY start (device-changed) until re-armed; re-arming re-judges', () => {
  const s = armWith(boundTopo(A), A);
  assertTweeterPlays(s, 'armed on A');
  s.setSeen(B);                                                    // setSinkId / device change, no re-arm
  for (const [out, hp] of [[0, null], [1, 1500], [2, null]]) assert.equal(code(() => s.g.check(pink(out, hp), CTX)).code, 'device-changed', `out ${out} after the change`);
  s.setSeen(null);
  assert.equal(code(() => s.g.check(pink(0, null), CTX)).code, 'device-changed', 'identity gone');
  s.setSeen(B);
  const re = code(() => s.g.arm('k'));
  assertTweeterSilent({ armCode: re.code, g: s.g }, 're-armed on B');
  if (re.code === 'ok') assert.equal(code(() => s.g.check(pink(0, null), CTX)).code, 'ok', 're-armed on B: the unprotected woofer plays');
  s.setSeen(A); s.g.disarm('test');
  assertTweeterPlays({ armCode: code(() => s.g.arm('k')).code, g: s.g }, 're-armed back on A');
});

// SAFE-2 power data (E-90): an invalid power binding → only the cap + 'driver-limit-unconfirmed' (QE 1: zMinOhm is bound)
function powerGov(seen, edit = () => {}) {
  const g = safe2Governor({ 0: 30, 1: 30 });   // architecture §3.1 FINAL: the reference constant is the trusted gain (test policy)
  g.attachOutputIdentity(() => seen);
  const t = boundTopo(seen); const w = t.drivers[0]; Object.assign(w, { way: 'full', peMaxW: 7, zMinOhm: 3.2 });   // tweeter protection valid on the seen output: only the power data is under test
  w.peMaxConfirmed = bindConfirmation({ identity: A, driver: w, kind: 'power' });
  edit(w);
  g.arm('k', { topology: t });
  return g;
}
const warned = (r) => (r.v?.warnings ?? []).some((w) => (w.code ?? w) === 'driver-limit-unconfirmed');
test('QE 1: power data bound with zMinOhm; raising zMin or peMax, or another output → cap only + driver-limit-unconfirmed', async () => {
  // valid: L_max = 10·log10(7/4 · 3.2) − 30 = −22.5 → −20 refused
  const ok = powerGov(A); await ok.pullChainAttestation();
  assert.equal(code(() => ok.check(pink(0, null, -20), CTX)).code, 'level-above-driver-limit', 'bound on A: the driver limit applies');
  for (const [name, seen, edit] of [['zMinOhm 3.2 → 8 after binding', A, (w) => { w.zMinOhm = 8; }], ['peMaxW 7 → 50 after binding', A, (w) => { w.peMaxW = 50; }],
    ['bound on A, seen B', B, () => {}]]) {
    const g = powerGov(seen, edit); await g.pullChainAttestation();
    const r = code(() => g.check(pink(0, null, -20), CTX));
    assert.equal(r.code, 'ok', `${name}: −20 (the cap) plays with unconfirmed driver data (${r.code})`);
    assert.ok(warned(r), `${name}: warning driver-limit-unconfirmed (${JSON.stringify(r.v?.warnings)})`);
  }
});

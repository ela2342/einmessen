// QE RT-1 (AD §26, BUG-025; engine-spec E-03b v1.26) — attacks beyond tests/unit/engine/rt1.test.js. Pure Node, no device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram } from '../../src/engine/io/adapter.js';
import { bindTopology, attachQe } from '../lib/confirm.js';

const fs = 48000;
const CTX = { outputLabel: 'Example Interface 16ch', deviceKey: 'k', maxOutChannels: 16, sampleRate: fs };
/** QE topology: stereo-less mono 2-way + sub; tweeter XO 3 kHz, confirmed limit 1200 Hz → min = max(XO/2, limit) = 1500 Hz. */
function topo(o = {}) {
  return {
    inputs: [{ id: 'i', name: 'M', refDriver: 'w' }],
    drivers: [
      { id: 'w', name: 'W', out: 0, way: 'low', protectionHpHz: null, band: { low: 'x1', high: 'x2' }, trimDb: 0, group: 'm' },
      { id: 't', name: 'T', out: 1, way: 'high', protectionHpHz: 1200, protectionConfirmed: true, band: { low: 'x2', high: null }, trimDb: 0, group: 'm', ...o.t },
      { id: 's', name: 'S', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp', high: 'x1' }, trimDb: 0, group: 's', ...o.s },
    ],
    edges: [{ id: 'x1', kind: 'crossover', fcHz: 120, type: 'lr', order: 4, phase: 'zero' }, { id: 'x2', kind: 'crossover', fcHz: o.xo ?? 3000, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp', kind: 'protect-hp', fcHz: 25, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'i', driver: 'w', gainDb: 0 }, { input: 'i', driver: 't', gainDb: 0 }, { input: 'i', driver: 's', gainDb: 0 }],
    timingRefDriver: 'w',
  };
}
// IC-2: confirmations are bindings to the governor's output identity; `true` in topo() is bound in place here
const gov = () => attachQe(new SafetyGovernor());
const arm = (t) => { const g = gov(); g.arm('k', { topology: bindTopology(t) }); return g; };
const code = (fn) => { try { fn(); } catch (e) { return e.code ?? e.name; } return 'ok'; };
const pink = (out, hp) => pinkProgram({ out, levelDbfsRms: -50, durationS: 1, stimulusHpHz: hp });

test('the minimum is max(XO/2, confirmed limit), exact at the boundary, and no malformed HP passes', () => {
  const g = arm(topo());
  assert.equal(g.requiredHpByOutput()[1], 1500);
  assert.equal(code(() => g.check(pink(1, 1500), CTX)), 'ok', 'exactly the minimum');
  assert.equal(code(() => g.check(pink(1, 1500 - 1e-9), CTX)), 'stimulus-hp-required', 'just below');
  for (const hp of [NaN, -Infinity, 0, -1500, '1500', null, undefined]) {
    const c = code(() => g.check(pink(1, hp), CTX));
    assert.ok(c !== 'ok', `stimulus HP ${String(hp)} must not pass (got ${c})`);
  }
  // the confirmed limit dominates when it is above XO/2
  assert.equal(arm(topo({ t: { protectionHpHz: 2000 } })).requiredHpByOutput()[1], 2000);
});

test('arm copies values, not behaviour: getters, prototype properties and toJSON tricks change nothing after arm', () => {
  // a getter that reports a safe limit at arm time and an unsafe one later
  let reads = 0;
  const t = bindTopology(topo());   // bound to 1200 BEFORE the getter exists (the getter's first read then matches the binding)
  Object.defineProperty(t.drivers[1], 'protectionHpHz', { get: () => (reads++ === 0 ? 1200 : 20), enumerable: true, configurable: true });
  let g2 = null;
  const c1 = code(() => { g2 = arm(t); });
  if (c1 === 'ok') {
    const g = arm(topo());
    assert.equal(g.requiredHpByOutput()[1], 1500, 'reference');
    assert.equal(g2.requiredHpByOutput()[1], 1500, `getter read at arm; later reads (${reads}) cannot lower it`);
    assert.equal(code(() => g2.check(pink(1, 30), CTX)), 'stimulus-hp-required');
  } else assert.ok(['topology-invalid', 'protection-unconfirmed', 'tweeter-unconfirmed'].includes(c1), `a getter topology is refused (${c1})`);
  // way inherited from a prototype: dropped by the copy → never silently "full"
  const proto = topo(); const tw = proto.drivers[1]; delete tw.way;
  proto.drivers[1] = Object.assign(Object.create({ way: 'high' }), tw);
  const c2 = code(() => arm(proto));
  assert.ok(c2 !== 'ok' || arm(proto).requiredHpByOutput()[1] >= 1500, `prototype way: ${c2}`);
  // toJSON on the topology must not be what the governor hashes/derives from
  const j = topo(); j.toJSON = () => topo({ t: { way: 'full', protectionHpHz: null, protectionConfirmed: undefined, band: { low: null, high: null } } });
  const c3 = code(() => arm(j));
  assert.ok(c3 !== 'ok' || arm(j).requiredHpByOutput()[1] === 1500, `toJSON trick: ${c3}`);
});

test('setTopology risk rules: moving the tweeter to another output, lowering its XO, or un-confirming it disarms; raising the XO does not', () => {
  const cases = [
    ['tweeter ↔ sub outputs swapped', topo({ t: { out: 2 }, s: { out: 1 } }), true],
    ['tweeter XO lowered 3 kHz → 2 kHz', topo({ xo: 2000 }), true],
    ['tweeter confirmation removed', topo({ t: { protectionConfirmed: false } }), 'refused-or-disarm'],
    ['tweeter limit lowered 1200 → 1000 (still below XO/2: minimum unchanged)', topo({ t: { protectionHpHz: 1000 } }), false],
    ['tweeter XO raised 3 kHz → 4 kHz', topo({ xo: 4000 }), false],
  ];
  for (const [name, next, expect] of cases) {
    const g = arm(topo());
    let r, err = null;
    try { r = g.setTopology(bindTopology(next)); } catch (e) { err = e.code ?? e.name; }
    if (expect === 'refused-or-disarm') {
      // D-058 / AE v1.49 (AD §48): un-confirming is REFUSED by setTopology ('protection-unconfirmed'); the governor keeps the
      // protected topology (the UI disarms on the refusal), so nothing may become less protected
      const before = arm(topo()).requiredHpByOutput();
      assert.equal(err, 'protection-unconfirmed', `${name}: ${err ?? JSON.stringify(r)}`);
      assert.deepEqual(g.requiredHpByOutput(), before, `${name}: the protected minimum is kept`);
      assert.equal(code(() => g.check(pink(1, before[1] - 1), CTX)), 'stimulus-hp-required', `${name}: below the kept minimum still refused`);
      continue;
    }
    assert.equal(err, null, `${name}: threw ${err}`);
    assert.equal(r.disarmed, expect, `${name}: ${JSON.stringify(r)}`);
    assert.equal(g.armed, !expect, `${name}: armed state`);
    // whatever happened, the new minimum is enforced
    const min = g.requiredHpByOutput();
    const tOut = next.drivers.find((d) => d.way === 'high').out;
    if (g.armed) assert.equal(code(() => g.check(pink(tOut, min[tOut] - 1), CTX)), 'stimulus-hp-required', `${name}: new minimum enforced`);
  }
});

test('a disarmed governor stays closed: no path plays until re-armed, and re-arming keeps the new (stricter) topology', () => {
  const g = arm(topo());
  g.setTopology(bindTopology(topo({ xo: 2000 })));                                   // riskier → disarmed
  assert.equal(g.armed, false);
  assert.ok(code(() => g.check(pink(0, null), CTX)) !== 'ok', 'disarmed: even the woofer is refused');
  g.arm('k');
  assert.equal(g.requiredHpByOutput()[1], 1200, 'max(XO 2000/2, confirmed 1200) = 1200');
  assert.equal(code(() => g.check(pink(1, 1199), CTX)), 'stimulus-hp-required');
  assert.equal(code(() => g.check(pink(1, 1200), CTX)), 'ok');
});

test('TG-1 (AD §28, BUG-033): no way to arm without a topology, no way back to "unrestricted"', () => {
  for (const t of [undefined, null]) {
    const g = new SafetyGovernor();
    assert.equal(code(() => g.arm('k', t === undefined ? {} : { topology: t })), 'topology-required', `arm with topology ${t}`);
    assert.equal(code(() => g.arm('k')), 'topology-required', 'arm(key) alone');
    assert.equal(g.armed, false);
  }
  const g = arm(topo());
  for (const t of [null, undefined]) assert.equal(code(() => g.setTopology(t)), 'topology-required', `setTopology(${t})`);
  assert.equal(g.requiredHpByOutput()[1], 1500, 'the topology is still in force');
  assert.equal(code(() => g.setTopology({})), 'topology-invalid', 'an empty object is not a topology');
  // re-arm without passing it again keeps the held topology (no reset to legacy)
  g.disarm('test'); g.arm('k');
  assert.equal(g.requiredHpByOutput()[1], 1500);
});

test('AD §28 demo: full-band pink on an HP-protected output is refused at any level (pink path; plan/live/preview paths: rt1.test.js + preview-qe)', () => {
  const g = arm(topo());
  for (const lvl of [-80, -60, -50, -40]) {
    assert.equal(code(() => g.check(pinkProgram({ out: 1, levelDbfsRms: lvl, durationS: 1 }), CTX)), 'stimulus-hp-required', `pink without HP at ${lvl} dBFS`);
    assert.equal(code(() => g.check(pinkProgram({ out: 1, levelDbfsRms: lvl, durationS: 1, stimulusHpHz: 20 }), CTX)), 'stimulus-hp-required', `pink HP 20 Hz at ${lvl} dBFS`);
  }
  // the same output with the required HP is fine; the full-range main beside it needs none
  assert.equal(code(() => g.check(pink(1, 1500), CTX)), 'ok');
  assert.equal(code(() => g.check(pink(0, null), CTX)), 'ok');
});

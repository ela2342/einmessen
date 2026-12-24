// Topology contract (D-034, architecture §11.2): validateTopology codes and severities; reference example fixture (tests/fixtures).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTopology, topologyErrors, TOPOLOGY_ISSUE_CODES, validateSession } from '../../../src/contracts/session.js';
import { decodeGolden } from '../../../src/contracts/golden-codec.js';

const reference = () => decodeGolden(JSON.parse(readFileSync(new URL('../../fixtures/rew-reference-topology.json', import.meta.url), 'utf8')));
const codes = (t, o) => validateTopology(t, o).map((i) => `${i.code}:${i.severity}:${i.id}`);
const has = (t, code, o) => validateTopology(t, o).some((i) => i.code === code);

test('reference topology (2 tops + shared sub): no errors, one shared-driver info', () => {
  const issues = validateTopology(reference(), { maxOutChannels: 16 });
  assert.deepEqual(issues.map((i) => `${i.code}:${i.severity}:${i.id}`), ['shared-driver:info:drv-sub']);
  assert.match(issues[0].message, /Σ\(input·10\^\(gainDb\/20\)\).*\+20·log10\(2\)/);
});

test('every issue code is reachable with its severity', () => {
  const t0 = reference;
  const mod = (f) => { const t = t0(); f(t); return t; };
  assert.ok(has(mod((t) => { t.inputs[1].id = 'in-L'; }), 'duplicate-id'));
  assert.ok(has(mod((t) => { t.drivers[1].name = 'Tops L'; }), 'duplicate-name'));
  assert.ok(has(mod((t) => { t.drivers[1].out = 0; }), 'duplicate-output'));
  assert.ok(has(mod((t) => { t.routes.push({ input: 'in-L', driver: 'drv-sub', gainDb: 0 }); }), 'duplicate-route'));
  assert.ok(has(mod((t) => { t.drivers[2].out = 16; }), 'output-out-of-range', { maxOutChannels: 16 }));
  assert.ok(has(mod((t) => { t.routes[0].driver = 'nope'; }), 'unknown-ref'));
  assert.ok(has(mod((t) => { t.drivers[0].band.low = 'xo-999'; }), 'unknown-ref'));
  assert.ok(has(mod((t) => { t.inputs.push({ id: 'in-C', name: 'C', refDriver: 'drv-tops-l' }); }), 'input-unrouted'));
  assert.ok(has(mod((t) => { t.drivers.push({ id: 'drv-x', name: 'X', out: 5, band: { low: null, high: null }, trimDb: 0, group: 'tops' }); }), 'driver-unrouted'));
  assert.ok(has(mod((t) => { t.inputs[0].refDriver = 'drv-tops-r'; }), 'ref-driver-not-routed'));
  assert.ok(has(mod((t) => { delete t.timingRefDriver; }), 'timing-ref-missing'));
  assert.ok(has(mod((t) => { t.edges[1].fcHz = 300; }), 'band-invalid'));                 // sub: 300 Hz HP ≥ 200 Hz XO
  assert.ok(has(mod((t) => { t.drivers[2].band.low = 'xo-200'; }), 'band-invalid'));       // same edge both sides
  assert.ok(has(mod((t) => { t.drivers[0].band.low = 'hp-22'; t.drivers[2].band.high = 'xo-200'; t.drivers[1].band.low = 'hp-22'; }), 'xo-mismatch'));
  assert.ok(has(mod((t) => { t.drivers[0].band.low = 'xo-400'; t.drivers[1].band.low = 'xo-400'; t.drivers[2].band.high = 'xo-200';
    t.edges.push({ id: 'xo-400', kind: 'crossover', fcHz: 400, type: 'lr', order: 4, phase: 'zero' }); }), 'xo-mismatch'));
  assert.ok(has(mod((t) => { t.edges[0].order = 3; }), 'field-invalid'));
  for (const code of Object.keys(TOPOLOGY_ISSUE_CODES)) assert.ok(['error', 'warning', 'info'].includes(TOPOLOGY_ISSUE_CODES[code]));
});

test('band gap / overlap between non-shared edges: warning above 1/3 octave, info below', () => {
  // 3-way per input: woofer (open–250), mid (300–3000, separate edges), tweeter (3000 shared–open)
  const t = {
    inputs: [{ id: 'i', name: 'Main', refDriver: 'm' }],
    drivers: [
      { id: 'w', name: 'Woofer', out: 0, band: { low: null, high: 'lp-250' }, trimDb: 0, group: 'a' },
      { id: 'm', name: 'Mid', out: 1, band: { low: 'hp-300', high: 'xo-3k' }, trimDb: 0, group: 'a' },
      { id: 'tw', name: 'Tweeter', out: 2, band: { low: 'xo-3k', high: null }, trimDb: 0, group: 'a' }],
    edges: [
      { id: 'lp-250', kind: 'protect-lp', fcHz: 250, type: 'lr', order: 4, phase: 'zero' },
      { id: 'hp-300', kind: 'protect-hp', fcHz: 300, type: 'lr', order: 4, phase: 'zero' },
      { id: 'xo-3k', kind: 'crossover', fcHz: 3000, type: 'lr', order: 4, phase: 'zero' }],
    routes: [{ input: 'i', driver: 'w', gainDb: 0 }, { input: 'i', driver: 'm', gainDb: 0 }, { input: 'i', driver: 'tw', gainDb: 0 }],
    timingRefDriver: 'm',
  };
  assert.deepEqual(codes(t), ['band-gap:info:i']);                       // 250 → 300 Hz = 0.26 oct
  t.edges[1].fcHz = 400;
  assert.deepEqual(codes(t), ['band-gap:warning:i']);                    // 0.68 oct
  t.edges[1].fcHz = 200;
  assert.deepEqual(codes(t), ['band-overlap:info:i']);                   // 0.32 oct
  t.edges[1].fcHz = 150;
  assert.deepEqual(codes(t), ['band-overlap:warning:i']);
  assert.equal(topologyErrors(validateTopology(t)).length, 0);
});

test('session.setup.topology is validated (errors block)', () => {
  const s = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/session.json', import.meta.url), 'utf8')));
  assert.ok(validateSession({ ...s, setup: { ...s.setup, topology: reference() } }).ok);
  const bad = reference(); bad.routes.push({ ...bad.routes[0] });
  const v = validateSession({ ...s, setup: { ...s.setup, topology: bad } });
  assert.ok(!v.ok && v.errors.some((e) => /duplicate-route/.test(e)));
});

test('D-039: group is free text (non-empty, trimmed, ≤ 64) in session channels and topology drivers; input-unrouted = warning', () => {
  const s = decodeGolden(JSON.parse(readFileSync(new URL('../../../src/contracts/golden/session.json', import.meta.url), 'utf8')));
  const withGroup = (g) => validateSession({ ...s, setup: { ...s.setup, channels: s.setup.channels.map((c) => ({ ...c, group: g })) } });
  for (const g of ['tops', 'sub', 'Delay line 2', 'Front-fill L+R', 'x'.repeat(64)]) assert.ok(withGroup(g).ok, g);
  for (const g of ['', ' tops', 'tops ', 'x'.repeat(65), 3, null]) assert.ok(!withGroup(g).ok, JSON.stringify(g));
  const t = reference(); t.drivers[0].group = 'Front fill';
  assert.equal(topologyErrors(validateTopology(t)).length, 0);
  t.drivers[0].group = ' padded';
  assert.ok(validateTopology(t).some((i) => i.code === 'field-invalid' && i.field === 'group'));
  const u = reference(); u.inputs.push({ id: 'in-C', name: 'C', refDriver: 'drv-tops-l' });
  const iss = validateTopology(u).find((i) => i.code === 'input-unrouted');
  assert.equal(iss.severity, 'warning');
});

test('topology additions: speakers, way, protectionHpHz, driver-in-several-speakers, speaker-kind-mismatch, unprotected-hf-driver', () => {
  const t = reference();
  t.speakers = [{ id: 'sp-l', name: 'Top L', kind: 'full', drivers: ['drv-tops-l'] }, { id: 'sp-r', name: 'Top R', kind: 'full', drivers: ['drv-tops-r'] },
                { id: 'sp-sub', name: 'Sub', kind: 'sub', drivers: ['drv-sub'] }];
  assert.deepEqual(codes(t, { maxOutChannels: 16 }), ['shared-driver:info:drv-sub']);
  const two = reference(); two.speakers = [{ id: 'a', name: 'A', kind: 'full', drivers: ['drv-tops-l'] }, { id: 'b', name: 'B', kind: '2way', drivers: ['drv-tops-l', 'drv-sub'] }];
  assert.ok(has(two, 'driver-in-several-speakers'));
  const mm = reference(); mm.speakers = [{ id: 'a', name: 'A', kind: '3way', drivers: ['drv-tops-l'] }];
  assert.equal(validateTopology(mm).find((i) => i.code === 'speaker-kind-mismatch').severity, 'warning');
  const sm = reference(); sm.speakers = [{ id: 'a', name: 'A', kind: 'sub', drivers: ['drv-tops-l'] }];
  assert.ok(has(sm, 'speaker-kind-mismatch'));
  const un = reference(); un.speakers = [{ id: 'a', name: 'A', kind: 'full', drivers: ['nope'] }];
  assert.ok(has(un, 'unknown-ref'));
  const hf = reference(); hf.drivers[0].way = 'high'; hf.drivers[0].band.low = null;
  assert.equal(validateTopology(hf).find((i) => i.code === 'unprotected-hf-driver').severity, 'error');
  const bw = reference(); bw.drivers[0].way = 'tweeter'; assert.ok(has(bw, 'field-invalid'));
  const bp = reference(); bp.drivers[0].protectionHpHz = 5; assert.ok(has(bp, 'field-invalid'));
  const okp = reference(); okp.drivers[0].protectionHpHz = 120; assert.equal(topologyErrors(validateTopology(okp)).length, 0);
});

test('architect rule: an unrouted input with refDriver null/omitted → only the warning input-unrouted; a SET but invalid refDriver → error', () => {
  for (const ref of [null, undefined]) {
    const t = reference(); const inp = { id: 'in-C', name: 'C' }; if (ref === null) inp.refDriver = null; t.inputs.push(inp);
    const issues = validateTopology(t, { maxOutChannels: 16 }).filter((i) => i.id === 'in-C');
    assert.deepEqual(issues.map((i) => `${i.code}:${i.severity}`), ['input-unrouted:warning'], `refDriver ${ref}`);
    assert.deepEqual(topologyErrors(validateTopology(t, { maxOutChannels: 16 })), [], 'does not block Measure');
  }
  const bad = reference(); bad.inputs.push({ id: 'in-C', name: 'C', refDriver: '' });
  assert.ok(validateTopology(bad).some((i) => i.id === 'in-C' && i.code === 'field-invalid' && i.severity === 'error'));
  const bad2 = reference(); bad2.inputs.push({ id: 'in-C', name: 'C', refDriver: 'nope' });
  assert.ok(validateTopology(bad2).some((i) => i.id === 'in-C' && i.code === 'unknown-ref'));
  const routed = reference(); routed.inputs[0].refDriver = null;     // a ROUTED input still needs its reference driver
  assert.ok(validateTopology(routed).some((i) => i.code === 'field-invalid' && i.field === 'refDriver'));
});

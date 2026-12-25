// QE verification of BUG-041 (stable legacy input ids), BUG-042 (unmatched manual-alignment keys surface) and BUG-043
// (export routingSource / assumed-legacy note / driver names in the README). Pure Node; independent fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { topologyFromChannels } from '../../src/contracts/session.js';
import { unmatchedAlignment } from '../../src/ui/services/design.js';
import { buildFilterZip, readZip } from '../../src/store/index.js';

// ---------------------------------------------------------------------------------------------------------------- BUG-041
test('BUG-041: legacy input ids are in-{out+1} for non-L/R/C mains, independent of the channel name (rename-stable)', () => {
  const chans = (names) => names.map(([name, kind], out) => ({ out, name, role: name, kind }));
  const a = topologyFromChannels(chans([['Fill', 'main'], ['Delay', 'main'], ['Sub', 'sub']]));
  const b = topologyFromChannels(chans([['Front fill', 'main'], ['Tower 2', 'main'], ['Sub', 'sub']]));
  const ids = (t) => t.inputs.map((i) => i.id).sort();
  assert.deepEqual(ids(a), ['in-1', 'in-2', 'in-3'], `non-L/R/C mains + the sub's own input (D-065): ${ids(a)}`);
  assert.deepEqual(ids(b), ids(a), 'renaming the channels keeps the input ids');
  assert.deepEqual(a.drivers.map((d) => d.id), b.drivers.map((d) => d.id), 'driver ids are rename-stable too (B′: drv-{out+1})');
  assert.ok(a.drivers.every((d) => /^drv-\d+$/.test(d.id)), a.drivers.map((d) => d.id));
  // L/R(/C) keep their semantic ids
  const lr = topologyFromChannels(chans([['L', 'main'], ['R', 'main'], ['Sub', 'sub']]));
  assert.deepEqual(ids(lr), ['in-3', 'in-L', 'in-R'], `D-065: the sub gets its own input: ${ids(lr)}`);
  // the ids never contain the (user-chosen) name
  for (const t of [a, b]) for (const i of t.inputs) assert.doesNotMatch(i.id, /fill|delay|tower/i);
});

// ---------------------------------------------------------------------------------------------------------------- BUG-042
test('BUG-042: a manual-alignment key matching no driver of the routing is reported (not silently ignored)', () => {
  const params = { topology: { drivers: [{ id: 'drv-1' }, { id: 'drv-2' }, { id: 'drv-3' }] }, alignment: { manual: { 'drv-3': { delayMs: 1.2 }, ghost: { delayMs: 3 }, Sub: { delayMs: 0.5 } } } };
  const w = unmatchedAlignment(params);
  assert.equal(w.length, 2, w.join('; '));
  assert.ok(w.some((x) => /\bghost\b/.test(x)) && w.some((x) => /\bSub\b/.test(x)), 'legacy role keys and unknown keys both surface');
  assert.ok(w.every((x) => x.startsWith('alignment-manual-unmatched:')), 'a stable code for the UI');
  assert.deepEqual(unmatchedAlignment({ topology: params.topology, alignment: { manual: { 'drv-1': {} } } }), []);
  assert.deepEqual(unmatchedAlignment({}), []);
});

// ---------------------------------------------------------------------------------------------------------------- BUG-043
const fs = 48000;
const tap = (gainDb, n = 257) => { const t = new Float32Array(n); t[(n - 1) / 2] = Math.pow(10, gainDb / 20); return t; };
const flt = (role, out, driver, g) => ({ role, out, driver, taps: tap(g), sampleRate: fs, preDelaySamples: 128, lengthSamples: 257 });
const resultBase = (extra = {}) => ({ filters: [flt('L', 0, 'drv-1', -1), flt('R', 1, 'drv-2', -1), flt('Sub', 2, 'drv-3', -2)], checks: { cutOnlyPass: true, cutOnlyTrimDb: 0 },
  latencyMs: { 'drv-1': 2.7, 'drv-2': 2.7, 'drv-3': 2.7 }, latencyMaxMs: 2.7, makeupDb: 0, alignment: { subDelaySamples: 0, polarity: 1 }, ...extra });
const CH = [{ out: 0, role: 'L', name: 'Main L', kind: 'main', group: 'Mains' }, { out: 1, role: 'R', name: 'Main R', kind: 'main', group: 'Mains' }, { out: 2, role: 'Sub', name: 'Woofer', kind: 'sub', group: 'Sub' }];
const session = { name: 'qe-043', setup: { channels: CH } };
async function exportOf(design) {
  const res = await buildFilterZip(design, { session, subFeed: 'average', date: new Date('2026-12-23T06:00:00Z') });
  const z = await readZip(await res.blob.arrayBuffer());
  return { meta: JSON.parse(new TextDecoder().decode(z.get('meta.json'))), readme: new TextDecoder().decode(z.get('README.txt')) };
}

test('BUG-043: a pre-topology design is exported as routingSource "assumed-legacy" with the README warning', async () => {
  const legacy = { label: 'Old DJ', params: { name: 'Old DJ', channels: CH }, result: resultBase() };
  const { meta, readme } = await exportOf(legacy);
  assert.equal(meta.routingSource, 'assumed-legacy');
  assert.match(readme, /routingSource: assumed-legacy/);
  assert.match(readme, /ASSUMED from the channel map/);
});

test('BUG-043: a topology design states its routing as "topology", no assumed-legacy note, and the README names drivers, never drv-N', async () => {
  const topology = topologyFromChannels(CH.map((c) => ({ ...c })));
  const named = { ...topology, drivers: topology.drivers.map((d) => ({ ...d, name: CH.find((c) => c.out === d.out).name })) };
  const design = { label: 'New DJ', params: { name: 'New DJ', channels: CH, topology: named }, result: resultBase({ params: { topology: named } }) };
  const { meta, readme } = await exportOf(design);
  assert.equal(meta.routingSource, 'topology');
  assert.doesNotMatch(readme, /assumed-legacy|ASSUMED/);
  assert.doesNotMatch(readme, /\bdrv-\d+\b/, 'no driver ids in the README');
  for (const n of ['Main L', 'Main R', 'Woofer']) assert.match(readme, new RegExp(n), `README names ${n}`);
  // and a design with its own summing (no topology) is 'design-summing'
  const summing = { label: 'Sum', params: { name: 'Sum', channels: CH }, result: resultBase({ routing: { summing: [{ driver: 'drv-3', inputs: ['in-L', 'in-R'] }] } }) };
  assert.equal((await exportOf(summing)).meta.routingSource, 'design-summing');
});

test('BUG-041 (team-lead): a non-L/R/C main (custom 4th input on out 4) keeps in-4 across two renames, and its verify take still matches', async () => {
  const { verifyInputs } = await import('../../src/ui/state/verify.js');
  const { rekeyComparison } = await import('../../src/ui/services/verify.js');
  const { legacyInputMap } = await import('../../src/contracts/session.js');
  const legacy = (fillName) => ({ topology: null, channels: [
    { out: 0, name: 'L', role: 'L', kind: 'main' }, { out: 1, name: 'R', role: 'R', kind: 'main' },
    { out: 2, name: 'Sub', role: 'Sub', kind: 'sub' }, { out: 3, name: fillName, role: fillName, kind: 'main' }] });
  // the verify take is made while the channel is called "Fill"; the engine's comparison is keyed by the input name
  const atTake = verifyInputs(legacy('Fill'));
  const fill = atTake.find((i) => i.name === 'Fill');
  assert.equal(fill?.id, 'in-4', `the custom main's input id: ${JSON.stringify(atTake)}`);
  const engineCmp = { source: 'position', inputs: { L: { maxAbsDeviationDb: 1 }, R: { maxAbsDeviationDb: 1 }, Fill: { maxAbsDeviationDb: 0.7, pass: true } } };
  const stored = rekeyComparison(engineCmp, atTake);
  assert.ok(stored.inputs['in-4'] && stored.inputs['in-4'].maxAbsDeviationDb === 0.7, `stored under the id: ${Object.keys(stored.inputs)}`);
  // renamed twice later: same ids, the stored take is still found under the current input list, and the legacy input map
  // (what compareVerify gets for a pre-topology design) still resolves in-4 to the current name
  for (const name of ['Front fill', 'Stage lip']) {
    const now = verifyInputs(legacy(name));
    assert.deepEqual(now.map((i) => i.id), atTake.map((i) => i.id), `ids after renaming to "${name}"`);
    const mine = now.find((i) => i.id === 'in-4');
    assert.equal(mine.name, name);
    assert.ok(stored.inputs[mine.id], `take still matches input ${mine.id} ("${name}")`);
    assert.equal(legacyInputMap(legacy(name).channels)['in-4'], name);
  }
});

test('BUG-038: a design WITHOUT a topology in its params gets the explicit legacy inputMap for compareVerify; a topology design keeps its opts', async () => {
  const { verifyCompareOpts } = await import('../../src/ui/services/design.js');
  const session = { setup: { channels: [{ out: 0, role: 'L', name: 'L', kind: 'main' }, { out: 1, role: 'R', name: 'R', kind: 'main' }, { out: 2, role: 'Sub', name: 'Sub', kind: 'sub' }] } };
  const legacy = verifyCompareOpts({ name: 'old' }, session, { positionId: 'P1' });
  assert.equal(legacy.positionId, 'P1');
  // D-065 (black-box projection): a 'sub' channel gets its own input in-{out+1}
  assert.deepEqual(legacy.inputMap, { 'in-L': 'L', 'in-R': 'R', 'in-3': 'Sub' }, `explicit map, no name fallback: ${JSON.stringify(legacy.inputMap)}`);
  const withTopo = verifyCompareOpts({ topology: { inputs: [] } }, session, { positionId: 'P1' });
  assert.equal(withTopo.inputMap, undefined, 'a topology design maps by id itself');
  // a renamed legacy main keeps its id in the map (BUG-041 interplay)
  const renamed = verifyCompareOpts({}, { setup: { channels: session.setup.channels.map((c) => (c.out === 0 ? { ...c, name: 'Front' } : c)) } }, {});
  assert.equal(Object.keys(renamed.inputMap).includes('in-L'), true, JSON.stringify(renamed.inputMap));
});

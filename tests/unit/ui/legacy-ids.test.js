// Team-lead HIGH (main_flow "no channel for driver 'L'") / BUG-038, architecture §11.2 (B'): exactly ONE legacy → topology
// projection (topologyFromChannels, driver ids drv-{out+1} from the output only). Arm, the measure plan, the recorded
// measurement, the design params and the verify inputMap all agree; the UI still shows L / R / Sub names and colours.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions, planChannels } from '../../../src/ui/services/measure.js';
import { effectiveTopology } from '../../../src/ui/services/audio.js';
import { resolveParams, verifyCompareOpts, resultNaming, legacyAlignmentKeys, alignableDrivers } from '../../../src/ui/services/design.js';
import { legacyDriverId, legacyInputMap } from '../../../src/ui/state/topology.js';
import { driverStyleMap, setDriverStyles, channelColour, channelName, traceLabel } from '../../../src/ui/plot/styles.js';
import { gainsStatement } from '../../../src/store/export-filters.js';
import { LRSUB } from './fixtures.js';

const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url)));
let eng = null;
try { eng = await import('../../../src/engine/index.js'); } catch { /* not there */ }
const skip = !(eng && eng.runMeasurement) && 'engine not available';

const legacySession = () => {
  const s = { ...makeSession('legacy', undefined, { channels: LRSUB }), positions: makePositions() };
  delete s.setup.topology;
  s.setup.channels = [{ out: 0, role: 'L', kind: 'main', name: 'L' }, { out: 1, role: 'R', kind: 'main', name: 'R' }, { out: 2, role: 'Sub', kind: 'sub', name: 'Sub' }];
  s.setup.timingRefOut = 0;
  return s;
};
const variant = (overrides = {}) => ({ template: 'dj', label: 'DJ', overrides, allowUncalibrated: true });
const byOut = (a) => Object.fromEntries(a.map(([o, id]) => [o, id]));

const atConfirmed = (lad, lvl) => Math.min(lvl, ...Object.values(lad.summary?.channels || {}).map((c) => c && c.confirmedDbfs).filter(Number.isFinite));   // E-90: never above what the ladder confirmed
test('legacyDriverId depends on the output only (a rename never changes it)', () => {
  assert.equal(legacyDriverId({ out: 0, role: 'L' }), 'drv-1');
  assert.equal(legacyDriverId({ out: 0, role: 'Left' }), 'drv-1');
});

test('one projection: arm topology, plan, design params and verify inputMap agree (legacy session)', () => {
  const s = legacySession();
  const arm = byOut(effectiveTopology(s).drivers.map((d) => [d.out, d.id]));
  const plan = byOut(planChannels(s.setup).map((c) => [c.out, c.driverId]));
  const p = resolveParams(variant(), presets.dj, s, {});
  assert.ok(p.topology, 'B\': the design always gets the UI topology');
  assert.deepEqual(plan, arm);
  assert.deepEqual(byOut(p.topology.drivers.map((d) => [d.out, d.id])), arm);
  assert.deepEqual(arm, { 0: 'drv-1', 1: 'drv-2', 2: 'drv-3' });
  // D-065 (architect §11.2 (2)): a session without a stored topology designs as a black box, whatever the variant's
  // crossover / sub-HP values (presets no longer carry rig values); only a described topology has edges
  const p2 = resolveParams(variant({ crossover: { fcHz: 90, order: 4 }, subHighpass: { fcHz: 25, order: 8 } }), presets.dj, s, {});
  assert.deepEqual(p2.topology.edges, []);
  // verify: new designs (params.topology) match by id; designs from before B' get the explicit inputMap
  assert.deepEqual(verifyCompareOpts(p, s, { positionId: 'P1' }), { positionId: 'P1' });
  assert.deepEqual(verifyCompareOpts({ channels: p.channels }, s, { positionId: 'P1' }), { positionId: 'P1', inputMap: { 'in-L': 'L', 'in-R': 'R', 'in-3': 'Sub' } });   // D-065: the black-box sub has its own input
  assert.deepEqual(Object.keys(legacyInputMap(s.setup.channels)), p.topology.inputs.map((i) => i.id));
});

test('legacy manual-alignment keys (role) are translated to the driver id; alignable drivers use that id', () => {
  const s = legacySession();
  const p = resolveParams(variant({ alignment: { manual: { Sub: { delaySamples: 12, polarity: -1 } } } }), presets.dj, s, {});
  assert.deepEqual(p.alignment.manual, { 'drv-3': { delaySamples: 12, polarity: -1 } });
  assert.deepEqual(legacyAlignmentKeys({ 'drv-3': 1 }, s.setup.channels), { 'drv-3': 1 });
  assert.deepEqual(alignableDrivers(s).map((d) => d.key), ['drv-3']);
});

test('a legacy session shows L / R / Sub labels and colours with drv-N ids underneath', () => {
  const s = legacySession();
  setDriverStyles(driverStyleMap(s.setup.channels));
  const theme = { channels: { L: '#l', R: '#r', Sub: '#s' }, palette: [], other: '#o' };
  assert.deepEqual(['drv-1', 'drv-2', 'drv-3'].map((k) => channelColour(theme, k)), ['#l', '#r', '#s']);
  assert.deepEqual(['drv-1', 'drv-2', 'drv-3'].map(channelName), ['L', 'R', 'Sub']);
  assert.equal(traceLabel({ role: 'average', channelRole: 'drv-3' }), 'Sub avg');
  const p = resolveParams(variant(), presets.dj, s, {});
  const N = resultNaming({ params: p }, s);
  assert.deepEqual(['drv-1', 'drv-3', 'in-L', 'in-R'].map(N.name), ['L', 'Sub', 'L', 'R']);
  assert.deepEqual(['drv-3', 'in-R', 'L+Sub'].map(N.colourKey), ['drv-3', 'drv-2', 'L']);
  // pre-B' results keyed by role keep working
  assert.equal(resultNaming({ params: { channels: p.channels } }, s).name('Sub'), 'Sub');
  setDriverStyles({});
});

test('export: the routing statement names inputs by name from the design topology (never "drv-1" / "in-L")', () => {
  const s = legacySession();
  const p = resolveParams(variant(), presets.dj, s, {});
  const filters = p.topology.drivers.map((d) => ({ out: d.out, role: d.id, driver: d.id, taps: new Float32Array(8), sampleRate: 48000, preDelaySamples: 0, extraDelaySamples: 0, lengthSamples: 8 }));
  const g = gainsStatement({ label: 'DJ', params: p, result: { params: p, filters, latencyMs: 1, makeupDb: null } }, s, { subFeed: 'sum' });
  const texts = g.playbackMustProvide ? g.playbackMustProvide.map((x) => x.text) : g.map((x) => x.text);
  const all = JSON.stringify(texts);
  assert.match(all, /Feed L with L\./);
  assert.match(all, /Feed Sub with Sub\./);   // D-065: a black-box sub is fed 1:1 by its own input
  assert.doesNotMatch(all, /drv-|in-L|undefined/);
});

test('real sim run: armed with the legacy topology, the recorded driverIds are the design params\' ids', { skip }, async () => {
  const s = legacySession();
  const g = new eng.SafetyGovernor({ policy: eng.STRICT_POLICY });
  const a = eng.createAdapter('sim', { governor: g, speed: 200 });
  const d = await a.listDevices(); await a.open({ outputId: d.outputs[0].id, inputId: d.inputs[0].id });
  g.arm(a.deviceKey(), { topology: effectiveTopology(s) });
  const plan = eng.buildPlan({ blocks: 2, levelDbfsRms: -40, channels: planChannels(s.setup), timingRef: { out: 0 } });
  const client = eng.createEngineClient({ mode: 'inline' });
  const lad = await eng.runLevelLadder({ adapter: a, client, channels: plan.channels });
  assert.ok(lad.ok, lad.message);
  const runPlan = eng.buildPlan({ blocks: 2, levelDbfsRms: atConfirmed(lad, -40), channels: planChannels(s.setup), timingRef: { out: 0 } });
  const m = await eng.runMeasurement({ adapter: a, client, plan: runPlan, ladder: lad.handle });
  await a.close();
  const want = byOut(resolveParams(variant(), presets.dj, s, {}).topology.drivers.map((x) => [x.out, x.id]));
  for (const ch of m.channels) assert.equal(ch.driverId, want[ch.out], `out ${ch.out}`);
});

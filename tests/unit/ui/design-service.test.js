import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deepMerge, modifiedPaths, resolveParams, fingerprint, preRingSummary, fnv } from '../../../src/ui/services/design.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { makePositions } from '../../../src/ui/services/measure.js';

const presets = JSON.parse(readFileSync(new URL('../../../src/design/presets.json', import.meta.url)));

test('deepMerge replaces arrays, merges objects, does not mutate', () => {
  const a = { x: { y: 1, z: [1, 2] } }, b = { x: { z: [3] } };
  assert.deepEqual(deepMerge(a, b), { x: { y: 1, z: [3] } });
  assert.deepEqual(a, { x: { y: 1, z: [1, 2] } });
});

test('modified paths ignore session-derived fields', () => {
  const p = deepMerge(structuredClone(presets.dj), { target: { shelfDb: 8 }, measurementIds: ['x'] });
  assert.deepEqual(modifiedPaths(presets.dj, p), ['target.shelfDb']);
});

test('resolveParams: uncalibrated consent is dropped once a cal is set (QE pass 4)', () => {
  const s = { ...makeSession('t'), positions: makePositions() };
  const ms = { a: { id: 'a', positionId: 'P1', status: 'ok' } };
  const v = { template: 'dj', label: 'DJ', overrides: {}, allowUncalibrated: true };
  assert.equal(resolveParams(v, presets.dj, s, ms).allowUncalibrated, true);
  s.setup.micCalId = 'C1';
  assert.equal(resolveParams(v, presets.dj, s, ms).allowUncalibrated, false);
});

test('resolveParams: included ok measurements, channels, cal, cluster tags → bass positions', () => {
  const s = { ...makeSession('t'), positions: makePositions() };
  s.positions[6].excluded = true;
  s.setup.micCalId = 'C1';
  const ms = { a: { id: 'a', positionId: 'P1', status: 'ok' }, b: { id: 'b', positionId: 'P6', status: 'ok' }, c: { id: 'c', positionId: 'P7', status: 'ok' }, d: { id: 'd', positionId: 'P2', status: 'invalid' } };
  const p = resolveParams({ template: 'dj', label: 'DJ', overrides: { crossover: { fcHz: 180 } } }, presets.dj, s, ms);
  assert.deepEqual(p.measurementIds, ['a', 'b']);
  assert.equal(p.crossover.fcHz, 180);
  assert.equal(p.micCalId, 'C1'); assert.equal(p.allowUncalibrated, false);
  assert.deepEqual(p.channels.map((c) => c.role), ['L', 'R', 'Sub']);
  assert.deepEqual(Object.keys(p.weighting.bass.positions), ['P1']);
  assert.deepEqual(Object.keys(p.weighting.positions).sort(), ['P1', 'P6']);
  assert.equal(p.preset, 'dj');
  assert.equal(fingerprint(p, ms), fingerprint(structuredClone(p), ms));
  assert.notEqual(fingerprint(p, ms), fingerprint({ ...p, crossover: { ...p.crossover, fcHz: 200 } }, ms));
});

test('pre-ringing summary picks the worst channel; fnv is stable', () => {
  const s = preRingSummary({ preRinging: { L: { preEnergy30msDb: -40, onsetMs: -100 }, Sub: { preEnergy30msDb: -20, onsetMs: -180 }, system: {} } });
  assert.equal(s.role, 'Sub');
  assert.equal(preRingSummary({ preRinging: null }), null);
  assert.equal(fnv('abc'), fnv('abc'));
});

test('resolveParams writes the variant phases into topology edges, keeping fc/order (architecture §11.2)', () => {
  const s = { ...makeSession('t'), positions: makePositions() };
  s.setup.topology = { edges: [{ id: 'xo', kind: 'crossover', fcHz: 200, order: 4, phase: 'zero' }, { id: 'hp-22', kind: 'protect-hp', fcHz: 22, order: 8, phase: 'zero' }, { id: 'lp', kind: 'protect-lp', fcHz: 20000 }] };
  const p = resolveParams({ template: 'dj-lowlatency', label: 'x', overrides: {} }, presets['dj-lowlatency'], s, {});
  const e = Object.fromEntries(p.topology.edges.map((x) => [x.id, x]));
  assert.equal(e['hp-22'].phase, presets['dj-lowlatency'].subHighpass.phase);
  assert.equal(e.xo.phase, presets['dj-lowlatency'].crossover.phase);
  assert.equal(e.xo.fcHz, 200); assert.equal(e['hp-22'].order, 8); assert.equal(e.lp.phase, undefined);
  assert.equal(s.setup.topology.edges[1].phase, 'zero', 'session not mutated');
});

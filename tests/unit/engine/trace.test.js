// validateTrace (architecture §14 "Persistence"): reference traces in their own IDB store; ID_REFERENCES traces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTrace, TRACE_MAX_POINTS, ID_REFERENCES, TRACE_KINDS } from '../../../src/contracts/session.js';
import { logGrid } from '../../../src/engine/dsp/smoothing.js';
import { SCHEMA_VERSIONS } from '../../../src/contracts/constants.js';

const grid = Float32Array.from(logGrid(20, 20000, 48));
const rta = () => ({ schemaVersion: 1, id: 'tr-1', sessionId: 's-1', kind: 'rta', name: 'Before EQ', at: '2026-12-23T12:00:00.000Z',
  source: { layer: 'rta', bands: 6, weighting: 'Z', averaging: 'S', out: null, positionId: 'P1' },
  fHz: Float32Array.from([25, 31.5, 40, 50]), db: Float32Array.from([-60, -58, -Infinity, NaN]), resolutionLimited: Float32Array.from([1, 1, 0, 0]),
  calibrated: false, micCalSha: null, hidden: false });
const tf = () => ({ ...rta(), id: 'tr-2', kind: 'livetf', name: 'Live TF L', source: { layer: 'tf', averaging: 4, driverId: 'drv-1', out: 0 },
  fHz: grid, db: new Float32Array(grid.length), phaseDeg: new Float32Array(grid.length).fill(NaN), coherence: new Float32Array(grid.length),
  resolutionLimited: undefined, calibrated: true, micCalSha: 'a'.repeat(64) });

test('valid rta and livetf traces (the 1/48-oct grid is the maximum); constants and ID_REFERENCES', () => {
  assert.deepEqual(validateTrace(rta()).errors, []);
  assert.deepEqual(validateTrace(tf()).errors, []);
  assert.equal(TRACE_MAX_POINTS, grid.length);
  assert.deepEqual([...TRACE_KINDS], ['rta', 'livetf']);
  assert.equal(SCHEMA_VERSIONS.trace, 1);
  assert.deepEqual([...ID_REFERENCES.traces], ['id', 'sessionId']);
});

test('refusals: every field', () => {
  const bad = (f, why) => { const t = f(); assert.equal(validateTrace(t).ok, false, why); };
  bad(() => ({ ...rta(), schemaVersion: 2 }), 'schema');
  bad(() => ({ ...rta(), id: '' }), 'id');
  bad(() => ({ ...rta(), sessionId: 7 }), 'sessionId');
  bad(() => ({ ...rta(), kind: 'measurement' }), 'kind');
  bad(() => ({ ...rta(), name: 'x'.repeat(65) }), 'name length');
  bad(() => ({ ...rta(), name: ' padded' }), 'name trimmed');
  bad(() => ({ ...rta(), at: 'today' }), 'at');
  bad(() => ({ ...rta(), source: null }), 'source');
  bad(() => ({ ...rta(), source: { layer: 'rta', bands: 0 } }), 'bands');
  bad(() => ({ ...rta(), source: { layer: 'rta', weighting: 'B' } }), 'weighting');
  bad(() => ({ ...rta(), source: { layer: 'rta', out: -1 } }), 'out');
  bad(() => ({ ...rta(), fHz: [25, 31.5] }), 'fHz type');
  bad(() => ({ ...rta(), fHz: Float32Array.from([31.5, 25, 40, 50]) }), 'fHz order');
  bad(() => ({ ...rta(), fHz: Float32Array.from([0, 25, 40, 50]) }), 'fHz > 0');
  bad(() => ({ ...rta(), db: new Float32Array(3) }), 'db length');
  bad(() => ({ ...rta(), db: new Float64Array(4) }), 'db type');
  bad(() => ({ ...tf(), fHz: Float32Array.from({ length: grid.length + 1 }, (_, i) => 20 + i), db: new Float32Array(grid.length + 1), phaseDeg: undefined, coherence: undefined }), 'longer than the 1/48 grid');
  bad(() => ({ ...tf(), coherence: new Float32Array(3) }), 'coherence length');
  bad(() => ({ ...rta(), phaseDeg: new Float32Array(4) }), 'rta has no phase');
  bad(() => ({ ...rta(), calibrated: 'yes' }), 'calibrated');
  bad(() => ({ ...rta(), calibrated: true, micCalSha: null }), 'calibrated needs its sha');
  bad(() => ({ ...rta(), micCalSha: 'ABC' }), 'sha format');
  bad(() => ({ ...rta(), hidden: undefined }), 'hidden');
});

// BUG-095 (worker-live on 974c842: 60 % of the remaining measurement-start task was interim.js stimulusSpectrum >
// channelStimulus > rfft on the main thread): the interim display's stimulus spectrum comes from the engine worker
// ('stimulusSpectrum' op), identical to the local computation, and runMeasurement no longer computes it itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngineClient } from '../../../src/engine/client.js';
import { stimulusSpectrum } from '../../../src/engine/interim.js';
import { buildPlan } from '../../../src/engine/plan.js';

test('the engine op gives exactly the local stimulus spectrum', async () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 2, role: 'Sub', kind: 'sub' }], blocks: 1 });
  const got = await createEngineClient({ mode: 'inline' }).stimulusSpectrum(plan), want = stimulusSpectrum(plan);
  assert.deepEqual(Object.keys(got).sort(), Object.keys(want).sort());
  for (const k of Object.keys(want)) { assert.deepEqual([...got[k].fHz], [...want[k].fHz]); assert.deepEqual([...got[k].dbfs], [...want[k].dbfs]); }
});

test('runMeasurement asks the engine client for it (the local call is only the fallback for a client without the op)', () => {
  const src = readFileSync(new URL('../../../src/engine/measure.js', import.meta.url), 'utf8');
  assert.match(src, /client\.stimulusSpectrum\(plan\)\.then/);
  assert.match(src, /if \(client\.stimulusSpectrum\)[\s\S]{0,300}else onProgress\(\{ type: 'prepare', stimulusSpectrum: stimulusSpectrum\(plan\) \}\)/);
});

test('AD: no late prepare after ANY exit — runOver is set on the early abort and in the finally path', () => {
  const src = readFileSync(new URL('../../../src/engine/measure.js', import.meta.url), 'utf8');
  assert.match(src, /if \(signal\?\.aborted\) \{ runOver = true; return abortedMeasurement\(plan, 'aborted', 'aborted before start'/);
  assert.match(src, /\} finally \{\n    runOver = true;/);
});

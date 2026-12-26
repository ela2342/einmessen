// BUG-095 (worker-live, ×4: the dock's pink-line shape — programSpectrum(pinkProgram(…)) on the main thread, a 245 ms task):
// the engine client computes it in the worker ('pinkSpectrum'), identical to the local call, for every HP and rate it's
// asked for; the reply never detaches the worker's pink-unit cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngineClient } from '../../../src/engine/client.js';
import { createEngineCore, transferablesOf } from '../../../src/engine/rpc-core.js';
import { programSpectrum } from '../../../src/engine/interim.js';
import { pinkProgram } from '../../../src/engine/io/adapter.js';

test('client.pinkSpectrum ≡ programSpectrum(pinkProgram(…)) — with and without an HP, at 48 and 96 kHz', async () => {
  const client = createEngineClient({ mode: 'inline' });
  for (const [out, hp, sampleRate] of [[0, null, 48000], [2, 60, 48000], [1, 1000, 96000]]) {
    const got = await client.pinkSpectrum({ out, levelDbfsRms: -30, stimulusHpHz: hp, sampleRate });
    const want = programSpectrum(pinkProgram({ out, levelDbfsRms: -30, durationS: 2, stimulusHpHz: hp, sampleRate }));
    assert.deepEqual(Object.keys(got), [String(out)]);
    assert.deepEqual([...got[out].fHz], [...want[out].fHz]); assert.deepEqual([...got[out].dbfs], [...want[out].dbfs], `out ${out} hp ${hp} @ ${sampleRate}`);
  }
});

test('the reply is transferable without detaching the worker\'s units (a second call gives the same spectrum)', async () => {
  const core = createEngineCore(), msgs = [];
  const ask = async (id) => { await core.handle({ id, op: 'pinkSpectrum', args: { out: 5, levelDbfsRms: -30 } }, (m) => msgs.push(m)); return msgs.find((m) => m.id === id && m.ok).result; };
  const a = await ask(1), copy = [...a[5].dbfs];
  for (const buf of transferablesOf(a)) structuredClone(buf, { transfer: [buf] });
  const b = await ask(2);
  assert.deepEqual([...b[5].dbfs], copy);
});

// BUG-095 (worker-live's ×4 profile): the dock's "output (digital)" line for pink programs used to regenerate a 2 s
// program and rfft it on every ladder level, inside a render. Now: one shape per output/HP, shifted per level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as engine from '../../../src/engine/index.js';
import { pinkShape, cachedPinkShape, shiftSpectrum, PINK_REF_DBFS } from '../../../src/ui/services/pink-line.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const direct = (out, lvl, hp) => engine.programSpectrum(engine.pinkProgram({ out, levelDbfsRms: lvl, durationS: 2, stimulusHpHz: hp }));

test('shifted shape equals the directly computed spectrum at every level (with and without a protection HP)', () => {
  for (const hp of [null, 80]) {
    for (const lvl of [-50, -43.7, -35, -20]) {
      const want = direct(1, lvl, hp)['1'], got = shiftSpectrum(pinkShape(engine, 1, hp), lvl - PINK_REF_DBFS)['1'];
      assert.deepEqual(Array.from(got.fHz), Array.from(want.fHz));
      want.dbfs.forEach((v, i) => {
        if (!Number.isFinite(v)) assert.ok(!Number.isFinite(got.dbfs[i]) || got.dbfs[i] < -200, `band ${i}`);
        else assert.ok(Math.abs(got.dbfs[i] - v) < 1e-3, `hp ${hp} level ${lvl} band ${i}: ${got.dbfs[i]} vs ${v}`);
      });
    }
  }
});

test('the shape is computed once per engine, output and HP', () => {
  let calls = 0;
  const eng = { ...engine, programSpectrum: (p) => { calls += 1; return engine.programSpectrum(p); } };
  assert.equal(cachedPinkShape(eng, 0, null), undefined);
  const a = pinkShape(eng, 0, null);
  for (let i = 0; i < 5; i++) assert.equal(pinkShape(eng, 0, null), a);
  assert.equal(calls, 1);
  assert.equal(cachedPinkShape(eng, 0, null), a);
  pinkShape(eng, 0, 120); pinkShape(eng, 2, null);
  assert.equal(calls, 3, 'another HP or output is its own shape');
});

test('the dock no longer builds a pink program during a render', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/components/dock.js'), 'utf8');
  assert.doesNotMatch(src, /eng\.programSpectrum\(\s*eng\.pinkProgram/, 'no direct program + spectrum in the dock');
  assert.match(src, /requestIdleCallback/, 'the one shape computation runs in an idle callback');
});

test('BUG-095 (×4 trace, 245 ms): the shape comes from the engine worker — same values, one request per key, retried after a failure', async () => {
  const { pinkShapeRemote } = await import('../../../src/ui/services/pink-line.js');
  const { createEngineClient } = await import('../../../src/engine/client.js');
  const client = createEngineClient({ mode: 'inline' });
  for (const hp of [null, 80]) {
    const got = (await pinkShapeRemote(client, 1, hp, 48000))['1'], want = pinkShape(engine, 1, hp)['1'];
    assert.deepEqual([...got.fHz], [...want.fHz]);
    want.dbfs.forEach((v, i) => assert.ok(Number.isFinite(v) ? Math.abs(got.dbfs[i] - v) < 1e-6 : !Number.isFinite(got.dbfs[i]), `hp ${hp} band ${i}`));
  }
  let calls = 0, fail = true;
  const fake = { pinkSpectrum: async () => { calls += 1; if (fail) throw new Error('worker busy'); return { 0: { fHz: [1], dbfs: [0] } }; } };
  const a = pinkShapeRemote(fake, 0, null), b = pinkShapeRemote(fake, 0, null);
  assert.equal(a, b, 'concurrent renders share one request');
  await assert.rejects(a);
  fail = false;
  assert.deepEqual(await pinkShapeRemote(fake, 0, null), { 0: { fHz: [1], dbfs: [0] } });
  assert.equal(calls, 2, 'asked again after the failure, then cached');
  await pinkShapeRemote(fake, 0, null); assert.equal(calls, 2);
  const src = fs.readFileSync(path.join(ROOT, 'src/ui/components/dock.js'), 'utf8');
  assert.match(src, /pinkShapeRemote\(c, out, hpHz, fsNow\)/, 'the dock asks the engine worker first');
});

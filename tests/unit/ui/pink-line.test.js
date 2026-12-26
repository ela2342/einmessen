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

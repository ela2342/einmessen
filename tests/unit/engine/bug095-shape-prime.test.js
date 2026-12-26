// BUG-095 (worker-live, 821c62c ×4: each ladder channel's first play paid ≈ 220 ms for the governor's E-12a shape FFT):
// the ladder has the engine worker run the SAME check (signalShapeIssues) on the SAME unit before it plays; only a pass is
// recorded for the governor (primeShapePassed). Claims (the AD checks the trust): worker verdict ≡ the main thread's;
// a non-empty or malformed verdict records nothing; the ladder asks for each channel at its top level.
// Plus (AE): the measurement summary carries the signs of both IR lobes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ladderShapeChecks } from '../../../src/engine/ladder-dsp.js';
import { signalShapeIssues } from '../../../src/engine/io/signal-shape.js';
import { channelPeriod } from '../../../src/engine/stimulus.js';
import { primeShapePassed, _clearShapePassed } from '../../../src/engine/io/adapter.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { measurementSummary } from '../../../src/engine/measurement-summary.js';

const fs = 48000, L = 65536;
const P = (o) => ({ seed: 4242 + 17 * o.out, L, fs, bandHz: [16, 21000], version: o.hp != null ? 2 : 1, hpHz: o.hp ?? null, levelDbfsRms: o.level ?? -35 });

test('the worker verdict is the main thread\'s own signalShapeIssues on the same unit (pass and HP variants)', async () => {
  const params = [P({ out: 0 }), P({ out: 2, hp: 60 })];
  const got = await createEngineClient({ mode: 'inline' }).shapeChecks(params);
  const local = ladderShapeChecks(params);
  params.forEach((p, i) => {
    const own = signalShapeIssues(channelPeriod(p).period, fs, [16, 21000], p.hpHz);
    assert.deepEqual(got[i].issues, own); assert.deepEqual(local[i].issues, own);
  });
  assert.deepEqual(got.map((v) => v.issues.length), [0, 0], 'the engine\'s own units pass');
});

test('primeShapePassed records only a pass; issues, a non-array or malformed params record nothing', () => {
  _clearShapePassed();
  assert.equal(primeShapePassed(P({ out: 0 }), []), true);
  assert.equal(primeShapePassed(P({ out: 1 }), ['not pink']), false);
  assert.equal(primeShapePassed(P({ out: 1 }), undefined), false);
  assert.equal(primeShapePassed({ ...P({ out: 1 }), seed: 'x' }, []), false);
  _clearShapePassed();
});

test('the ladder asks the worker for every channel at its top level, before the first play, bounded, failure-tolerant', () => {
  const src = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  assert.match(src, /client\.shapeChecks\(params\.map\(\(p, i\) => \(\{ \.\.\.p, levelDbfsRms: topFor\(channels\[i\]\) \}\)\)\), LADDER_DSP_MIN_BOUND_MS \* 2\)/);
  assert.match(src, /verdicts\.forEach\(\(v, i\) => primeShapePassed\(params\[i\], v\?\.issues\)\)/);
});

test('measurement summary (AE): the signs of the IR peak and the second lobe', () => {
  const ir = new Float32Array(4800); ir[480] = -0.9; ir[1200] = 0.85;      // two lobes 0.5 dB apart, opposite signs
  const s = measurementSummary({ sampleRate: fs, analysis: {}, plan: {}, channels: [{ out: 0, ir }] });
  assert.equal(s.channels[0].ir.peakIdx, 480); assert.equal(s.channels[0].ir.peakSign, -1);
  assert.equal(s.channels[0].ir.secondIdx, 1200); assert.equal(s.channels[0].ir.secondSign, 1);
});

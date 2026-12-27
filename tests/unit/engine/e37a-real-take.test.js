// E-37a v1.129 on a REAL loopback take (worker-live, app a320705, loopback living-room-noisy, P1 status ok; its card read
// "Lag spread L 27441.14 / R 25553.28 / Sub 0.00 samples"). The take was made with a private topology fixture, so it is
// NOT in the repository: it is read from tests/fixtures/private/e37a-noisy-take.{f32,json} (git-ignored) or from
// $EINMESSEN_E37A_TAKE (a path without the extension), and the test skips cleanly without it. No plan value is copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { analyse } from '../../../src/engine/analysis.js';

const base = process.env.EINMESSEN_E37A_TAKE || new URL('../../fixtures/private/e37a-noisy-take', import.meta.url).pathname;
const have = existsSync(`${base}.f32`) && existsSync(`${base}.json`);

test('E-37a v1.129 (real noisy loopback take): the mains lag spread is null or ≤ 2 samples, no timing-jump warning', { skip: have ? false : 'private take not present' }, () => {
  const meta = JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  const b = readFileSync(`${base}.f32`);
  const r = analyse(new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), meta.plan);
  for (const c of r.channels) {
    const lim = c.kind === 'sub' ? 2 : 0.5;
    assert.ok(c.lagSpreadSamples === null || c.lagSpreadSamples <= Math.max(lim, 2), `${c.role}: spread ${c.lagSpreadSamples} (lags ${[...c.lagPerBlockSamples]})`);
  }
  assert.ok(!r.warnings.includes('block-lag-step'), r.warnings.join(','));
});

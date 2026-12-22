// Browser self-test of the shared tests/lib modules (they must be isomorphic).
import { test } from './harness.js';
import { mulberry32 } from '../lib/rng.js';
import { rspectrum, db20 } from '../lib/signal.js';
import { close } from '../lib/approx.js';
import { fracDelayIR, renderRoom } from '../lib/sim-room.js';
import { fixtureExists, loadRewSet } from '../lib/fixtures.js';

test('lib: fractional delay is flat in the browser too', () => {
  const h = fracDelayIR(50.5, 1), S = rspectrum(h, 2048);
  for (let k = 10; k < 800; k += 50) close(db20(Math.hypot(S.re[k], S.im[k])), 0, 0.01, `bin ${k}`);
});

test('lib: renderRoom runs', () => {
  const u = mulberry32(1), x = Float64Array.from({ length: 8192 }, () => u() - 0.5);
  const { mic } = renderRoom({ stimuli: [x], irs: [fracDelayIR(10.25)], ppm: 8, noise: { rms: 1e-4, seed: 2 } });
  return { samples: mic.length };
});

test('fixtures: REW new-seat set loads via fetch', async () => {
  const s = await loadRewSet('new');
  return { sr: s.sr, items: s.items.length, n: s.items[0].ir.length };
}, { skip: async () => !(await fixtureExists('rew/new/manifest.json')) && 'REW fixtures missing (make_fixtures.py)' });

// E-37a v1.129 (AE; QE's owner-build gate on 4e4ee5b, loopback living-room-noisy: mains "Lag spread" 8230 / 30115 / 25071 /
// 1127 samples, also on the pre-change 333639a): the per-block lag for the display and the grade cap came from an
// unweighted, ungated correlation peak, which lands anywhere when a block has little signal. Now: over the useful band,
// weighted Ŝ/(Ŝ+N̄), valid only with a peak ≥ 15 dB over the correlation RMS; the spread uses the valid blocks, < 2 → null
// (no 'block-lag-step', no grade cap). A real timing jump in a clean run is still reported and caps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { analyse, BLOCK_LAG_MIN_PEAK_DB } from '../../../src/engine/analysis.js';
import { SimRoom, ROOMS } from '../../../src/engine/io/sim-room.js';

const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }];
function analyseRoom(room, blocks = 4) {
  const plan = buildPlan({ channels: chans, blocks });
  const prog = buildProgram(plan), tl = timeline(plan);
  const rec = new SimRoom(room).render(prog.buffers, -tl.preroll, tl.recFrames, (i) => fadeGainAt(prog.fade, i));
  return { plan, tl, r: analyse(rec, plan) };
}
const mains = (r) => r.channels.filter((c) => c.kind === 'main');

test('E-37a v1.129: the noisy living room → mains lag spread null or ≤ 2 samples, never thousands; no timing-jump warning from noise', () => {
  assert.equal(BLOCK_LAG_MIN_PEAK_DB, 15);
  const { r } = analyseRoom(ROOMS['living-room-noisy']);
  for (const c of mains(r)) {
    assert.ok(c.lagSpreadSamples === null || c.lagSpreadSamples <= 2, `${c.role}: spread ${c.lagSpreadSamples} (lags ${[...c.lagPerBlockSamples]})`);
    for (const v of c.lagPerBlockSamples) assert.ok(Number.isNaN(v) || Math.abs(v) <= 2, `${c.role}: a block lag ${v}`);
  }
  if (mains(r).every((c) => c.lagSpreadSamples === null || c.lagSpreadSamples <= 0.5)) assert.ok(!r.warnings.includes('block-lag-step'), r.warnings.join(','));
});

test('E-37a v1.129: a clean room → every block timeable, spread ≈ 0, grade not capped', () => {
  const { r } = analyseRoom(ROOMS.ideal);
  for (const c of r.channels) {
    assert.ok([...c.lagPerBlockSamples].every(Number.isFinite), `${c.role}: all blocks timeable`);
    assert.ok(c.lagSpreadSamples !== null && c.lagSpreadSamples < 0.05, `${c.role}: spread ${c.lagSpreadSamples}`);
  }
  assert.ok(mains(r).every((c) => c.quality.grade === 'good'), mains(r).map((c) => c.quality.grade).join(','));
});

test('E-37a v1.129 (AE acceptance): a deliberate 3-sample jump in the last block of a clean run is still reported and caps', () => {
  const plan = buildPlan({ channels: chans, blocks: 4 }), tl = timeline(plan);
  const lastBlockS = (tl.recFrames - 0.5 * plan.periodSamples) / 48000;   // inside the last block, after drift's first segments
  const room = { ...ROOMS.ideal, insertions: [{ atS: lastBlockS, samples: 3 }] };
  const { r } = analyseRoom(room);
  const L = mains(r)[0];
  assert.ok(L.lagSpreadSamples !== null && L.lagSpreadSamples >= 0.5, `spread ${L.lagSpreadSamples} (lags ${[...L.lagPerBlockSamples]})`);
  assert.notEqual(L.quality.grade, 'good', 'the jump caps the grade');
  assert.ok(r.warnings.includes('block-lag-step'), r.warnings.join(','));
});

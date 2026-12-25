// E-37a v1.129 (AE; QE's owner-build gate on 4e4ee5b, loopback living-room-noisy: mains "Lag spread" 8230 / 30115 / 25071 /
// 1127 samples, also on the pre-change 333639a): the per-block lag for the display and the grade cap came from an
// unweighted, ungated correlation peak, which lands anywhere when a block has little signal. Now: over the useful band,
// weighted Ŝ/(Ŝ+N̄), valid only with a peak ≥ 15 dB over the correlation RMS; the spread uses the valid blocks, < 2 → null
// (no 'block-lag-step', no grade cap). A real timing jump in a clean run is still reported and caps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../../src/engine/plan.js';
import { buildProgram, fadeGainAt, timeline } from '../../../src/engine/stimulus.js';
import { analyse, BLOCK_LAG_MIN_PEAK_DB, blockLags, lagSpreadOf } from '../../../src/engine/analysis.js';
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

test('E-37a v1.129 (AE acceptance): a deliberate 3-sample jump in one block of a clean signal is still timed and reported', () => {
  // the per-block estimator on synthetic spectra: H̄ = a short IR; block 3 = H̄ delayed 3 samples; blocks are noise-free
  const L = 65536, fs = 48000, h = L / 2, ir = new Float64Array(L);
  ir[100] = 1; ir[140] = -0.4; ir[400] = 0.2;
  const { re, im } = (() => { const re = new Float64Array(h + 1), im = new Float64Array(h + 1);
    for (let k = 0; k <= h; k++) for (const [n, a] of [[100, 1], [140, -0.4], [400, 0.2]]) { const w = -2 * Math.PI * k * n / L; re[k] += a * Math.cos(w); im[k] += a * Math.sin(w); }
    return { re, im }; })();
  const shifted = (d) => ({ re: re.map((x, k) => x * Math.cos(-2 * Math.PI * k * d / L) - im[k] * Math.sin(-2 * Math.PI * k * d / L)),
                            im: im.map((y, k) => re[k] * Math.sin(-2 * Math.PI * k * d / L) + y * Math.cos(-2 * Math.PI * k * d / L)) });
  const blocks = [shifted(0), shifted(0), shifted(0), shifted(3)];
  const Shat = new Float64Array(h + 1).fill(1), Nbar = new Float64Array(h + 1).fill(1e-6);
  const kLo = Math.ceil(20 * L / fs), kHi = Math.floor(20000 * L / fs);
  const lags = blockLags(blocks, re, im, Shat, Nbar, [150, 12000], kLo, kHi, L, fs);
  assert.ok([0, 1, 2].every((i) => Math.abs(lags[i]) < 0.01) && Math.abs(lags[3] - 3) < 0.05, `lags ${[...lags]}`);
  const spread = lagSpreadOf(lags);
  assert.ok(Math.abs(spread - 3) < 0.05, `spread ${spread}: reported; > 0.5 → 'block-lag-step' and the grade cap`);
  // the same jump buried in noise (Ŝ ≪ N̄ in every bin) → not timeable, no spread
  let a = 7;                                                          // mulberry32 (an LCG's structured low bits correlate)
  const rnd = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 - 0.5; };
  const noisy = blocks.map((b) => ({ re: b.re.map((x) => x + 200 * rnd()), im: b.im.map((y) => y + 200 * rnd()) }));
  const nl = blockLags(noisy, re, im, new Float64Array(h + 1).fill(1), new Float64Array(h + 1).fill(900), [150, 12000], kLo, kHi, L, fs);
  assert.ok([...nl].every(Number.isNaN), `noisy lags ${[...nl]}: none timeable`); assert.equal(lagSpreadOf(nl), null);
  assert.equal(lagSpreadOf([NaN, 1.5, NaN]), null, 'fewer than 2 timeable blocks → null');
});

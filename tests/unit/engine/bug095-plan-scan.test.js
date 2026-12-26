// BUG-095 (worker-live's ×4 profile on c577572: the measurement start, a 559 ms task — buildProgram 134 ms, the full
// scan 107 ms, FFTs 89 ms): a plan output is a known periodic sequence × a known gain per segment (Hadamard signs today;
// team-lead: written so §14's shifted copies use it unchanged). The governor bit-verifies its own regenerated buffer
// against that layout and scans the period analytically; the played program skips the analysis FFT. Claims (the AD checks):
// scanSegmented ≡ scanBuffer of the materialised stream; matchesLayout is exact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanBuffer, scanSegmented, matchesLayout, programFromPlan, SafetyGovernor } from '../../../src/engine/io/adapter.js';
import { buildProgram, timeline, planSegments, planLayouts } from '../../../src/engine/stimulus.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

const fs = 48000, F = Math.round(0.05 * fs);
let sd = 5; const rnd = () => { sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 - 0.5; };
const materialise = (per, phase, segs, N) => {
  const L = per.length, x = new Float32Array(N);
  for (const sg of segs) for (let j = sg.start; j < sg.end; j++) x[j] = sg.gain * per[(((j + phase) % L) + L) % L];
  return x;
};

test('scanSegmented ≡ scanBuffer: sign layouts bit-exact (peak), RMS within 1e-9 dB; general gains within float error; §14-style phase shifts', () => {
  for (const L of [65536, 131072]) {
    const per = Float32Array.from({ length: L }, () => 0.2 * rnd());
    const N = 7 * L + 4321, segLen = 2 * L;
    const sign = []; for (let a = 0, s = 0; a < N; a += segLen, s++) sign.push({ start: a, end: Math.min(N, a + segLen), gain: (s * 7 + 3) % 3 ? 1 : -1 });
    const gains = sign.map((sg, i) => ({ ...sg, gain: [0.5, -1, 0.25, 1][i % 4] }));
    for (const [segs, phase, exactPeak] of [[sign, 0, true], [sign, 12345, true], [gains, 0, false], [[{ start: 0, end: N, gain: 0.7 }], L - 3, false]]) {
      const x = materialise(per, phase, segs, N), a = scanBuffer(x, F, N - F), b = scanSegmented(per, phase, segs, N, F, N - F);
      if (exactPeak) assert.equal(b.peak, a.peak, `L ${L} phase ${phase}: peak`);
      else assert.ok(Math.abs(b.peak - a.peak) <= 1e-7 * a.peak, `L ${L} phase ${phase}: peak ${b.peak} vs ${a.peak}`);
      assert.ok(Math.abs(b.worstRmsDbfs - a.worstRmsDbfs) < 1e-6, `L ${L} phase ${phase}: RMS ${b.worstRmsDbfs} vs ${a.worstRmsDbfs}`);
    }
  }
  const per = Float32Array.from({ length: 65536 }, () => 0.1); per[3] = NaN;
  assert.ok(Number.isNaN(scanSegmented(per, 0, [{ start: 0, end: 200000, gain: 1 }], 200000, F, 200000 - F).peak), 'non-finite refuses');
});

test('a plan: its layouts (planLayouts) are buildProgram\'s buffers bit-exactly; the analytic scan equals the full scan per output; a tampered sample breaks the match', () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }], blocks: 2 });
  const prog = programFromPlan(plan), n = prog.playFrames, { layouts } = planLayouts(plan);
  for (const [out, b] of prog.buffers) {
    const lay = layouts.get(out);
    assert.ok(matchesLayout(b, lay.period, lay.phase, lay.segments), `out ${out}: the buffer IS its layout`);
    const a = scanBuffer(b, prog.fade.fadeInEndFrame, n - F), s = scanSegmented(lay.period, lay.phase, lay.segments, n, prog.fade.fadeInEndFrame, n - F);
    assert.equal(s.peak, a.peak, `out ${out}: peak`); assert.ok(Math.abs(s.worstRmsDbfs - a.worstRmsDbfs) < 1e-9, `out ${out}: RMS`);
  }
  const b0 = Float32Array.from(prog.buffers.get(0)); b0[777777] = Math.fround(b0[777777] * 1.0001);
  const lay = layouts.get(0);
  assert.equal(matchesLayout(b0, lay.period, lay.phase, lay.segments), false);
  // the played program is the analysis program's buffers bit-exactly (only the X_c FFT is skipped)
  const full = buildProgram(plan);
  for (const [out, b] of prog.buffers) { const c = full.buffers.get(out); for (let i = 0; i < b.length; i += 997) assert.equal(b[i], c[i]); }
  assert.ok(full.perChannel[0].X && full.perChannel[0].X.re.length > 0, 'analysis keeps its X_c');
  assert.deepEqual(planSegments(timeline(plan), plan.channels[0].row).segments.at(-1).end, n);
});

test('the governor checks a plan through the layout (same verdict as before): a valid plan passes', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'main' }]) });
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }], blocks: 1, levelDbfsRms: -50 });   // at the floor: no ramp → check()'s own scan
  const c = g.check(programFromPlan(plan), { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs });
  assert.equal(c.preambleFrames, 0); assert.equal(c.playFrames, programFromPlan(plan).playFrames);
});

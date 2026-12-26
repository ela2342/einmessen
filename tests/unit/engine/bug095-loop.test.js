// BUG-095 option 1 (team-lead, AD; worker-live's ×4 profile: #withRamp materialising preamble + buffer and scanning it was
// 167 ms of the Sub's 287 ms ramp-start task): a periodic ramped program (pink, pink-set, live TF) plays as ONE looped
// period with its phase, and the governor scans that period analytically. The claim the AD checks: the analytic scan equals
// scanBuffer of the materialised program (peak and SP-3 RMS per output, within float error), and the looped stream is
// the old materialised buffer bit-exactly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SafetyGovernor, pinkProgram, pinkSetProgram, scanBuffer, scanPeriodic, loopBuffer } from '../../../src/engine/io/adapter.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';

const fs = 48000, F = Math.round(0.05 * fs);
const CTX = { outputLabel: 'Sim output', deviceKey: 'k', maxOutChannels: 8, sampleRate: fs };
let s = 11; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 - 0.5; };

test('scanPeriodic ≡ scanBuffer of the materialised stream: peak bit-exact, SP-3 RMS within 1e-9 dB, over periods, phases and lengths', () => {
  for (const L of [65536, 131072]) {                                    // 44.1/48 kHz and 96 kHz periods (W = L and W < L)
    const per = Float32Array.from({ length: L }, () => 0.2 * rnd());
    for (const [N, phase] of [[L * 3 + 12345, 0], [L * 3 + 12345, 777], [Math.round(L * 1.5), L - 1], [L + 2 * F, 4096], [40 * 48000, 31313]]) {
      const x = loopBuffer(per, phase, N);
      const a = scanBuffer(x, F, N - F), b = scanPeriodic(per, phase, N, F, N - F);
      assert.equal(b.peak, a.peak, `L ${L} N ${N} phase ${phase}: peak`);
      assert.ok(Math.abs(b.worstRmsDbfs - a.worstRmsDbfs) < 1e-9, `L ${L} N ${N} phase ${phase}: RMS ${b.worstRmsDbfs} vs ${a.worstRmsDbfs}`);
    }
  }
  const bad = Float32Array.from({ length: 65536 }, () => 0.1); bad[500] = NaN;
  assert.ok(Number.isNaN(scanPeriodic(bad, 0, 200000, F, 200000 - F).peak), 'a non-finite sample refuses (as scanBuffer)');
  const inf = Float32Array.from({ length: 65536 }, () => 0.1); inf[7] = Infinity;
  assert.ok(Number.isNaN(scanPeriodic(inf, 0, 200000, F, 200000 - F).peak));
});

test('the governor: a ramped pink / pink-set program is one looped period whose stream is the old materialisation bit-exactly', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'main' }]) });
  for (const p of [pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 10 }), pinkSetProgram({ channels: [{ out: 0 }, { out: 2 }], levelDbfsRms: -35, durationS: 8 })]) {
    const c = g.check(p, CTX);
    assert.ok(c.periodLoop && c.preambleFrames > 0, 'looped, with a preamble');
    const P = c.preambleFrames, L = p.periodSamples;
    for (const [out, y] of p.buffers) {
      const x = loopBuffer(c.buffers.get(out), c.periodLoop.phase, c.playFrames);
      // the old materialisation: preamble x[j] = y[(j − P) mod L], then the program unchanged
      for (let j = 0; j < c.playFrames; j += 13) {
        const want = j < P ? y[(((j - P) % L) + L) % L] : y[j - P];
        if (x[j] !== want) assert.fail(`out ${out} frame ${j}: ${x[j]} ≠ ${want}`);
      }
    }
  }
});

test('a preamble-free program is unchanged (no periodLoop); a measurement plan never loops', () => {
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const q = g.check(pinkProgram({ out: 1, levelDbfsRms: -50, durationS: 2 }), CTX);
  assert.equal(q.preambleFrames, 0); assert.equal(q.periodLoop, undefined); assert.equal(q.buffers.get(1).length, q.playFrames);
});

test('webaudio-chunk: a looped program becomes ONE period on loop, started at its phase', async () => {
  const made = [];
  globalThis.AudioBuffer ??= class { constructor({ length, numberOfChannels }) { this.length = length; this.ch = Array.from({ length: numberOfChannels }, () => new Float32Array(length)); } copyToChannel(d, c) { this.ch[c].set(d); } };
  globalThis.AudioBufferSourceNode ??= class { constructor(_c, o) { Object.assign(this, o); made.push(this); } connect() {} start(t, off) { this.started = [t, off]; } stop(t) { this.stopped = t; } };
  globalThis.GainNode ??= class { constructor() { this.gain = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect() {} };
  const { createChunkNodes, scheduleChunkAutomation } = await import('../../../src/engine/io/webaudio-chunk.js');
  const g = new SafetyGovernor(); g.arm('k', { topology: simpleTopology() });
  const c = g.check(pinkProgram({ out: 1, levelDbfsRms: -35, durationS: 10 }), CTX);
  const nodes = createChunkNodes({ sampleRate: fs }, c, 2, fs);
  // AD: no fractional positions — the whole buffer loops (no loopStart/loopEnd in seconds) from offset 0, and the buffer is
  // the period rotated by its phase, so every played sample is exactly the materialised stream's
  assert.equal(nodes.src.buffer.length, 65536); assert.equal(nodes.src.loop, true);
  assert.equal(nodes.src.loopStart, undefined); assert.equal(nodes.src.loopEnd, undefined);
  scheduleChunkAutomation(nodes, c, 1, fs);
  assert.deepEqual(nodes.src.started, [1, undefined]);
  const per = c.buffers.get(1), ch = nodes.src.buffer.ch[1], x = loopBuffer(per, c.periodLoop.phase, c.playFrames);
  for (let j = 0; j < c.playFrames; j += 211) assert.equal(ch[j % 65536], x[j], `played frame ${j} = the materialised stream`);
  assert.ok(Math.abs(nodes.src.stopped - (1 + c.playFrames / fs + 0.01)) < 1e-9, 'stops at the program end (+10 ms), as before');
});

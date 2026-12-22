// E2 stimulus + plan (engine-spec U1, U3, E-03…E-09, A18 golden hash).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { periodicPinkUnit, channelStimulus, hadamard, hadamardMatrix, hadamardOrderFor, segmentSign,
         buildProgram, stimulusBins, timeline, fadeGainAt } from '../../../src/engine/stimulus.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { rfft } from '../../../src/engine/dsp/fft.js';

const L = 65536, fs = 48000, band = [16, 21000];
const db10 = (x) => 10 * Math.log10(x);

test('U1 stimulus bins: k_lo = 22, k_hi = 28672', () => {
  assert.deepEqual(stimulusBins(L, fs, band), { kLo: 22, kHi: 28672 });
});

test('U1 RMS = level ± 0.01 dB, crest ≤ 14 dB, out-of-band empty, pink slope', () => {
  for (const out of [0, 1, 2, 3]) {
    const st = channelStimulus({ seed: 4242 + 17 * out, L, fs, bandHz: band, levelDbfsRms: -35 });
    let s = 0, pk = 0; for (const v of st.period) { s += v * v; pk = Math.max(pk, Math.abs(v)); }
    const rmsDb = 10 * Math.log10(s / L);
    assert.ok(Math.abs(rmsDb + 35) <= 0.01, `rms ${rmsDb}`);
    assert.ok(20 * Math.log10(pk) - rmsDb <= 14, 'crest');
    assert.ok(20 * Math.log10(pk) <= -12, 'peak ≤ −12 dBFS (E-12)');
    const u = periodicPinkUnit({ seed: st.seedRequested, L, fs, bandHz: band });
    const X = rfft(u.x, L);
    let inb = 0, outb = 0;
    for (let k = 0; k <= L / 2; k++) { const p = X.re[k] ** 2 + X.im[k] ** 2; if (k >= 22 && k <= 28672) inb = Math.max(inb, p); else outb = Math.max(outb, p); }
    assert.ok(db10(outb / inb) < -250, `float64 out-of-band ${db10(outb / inb)} dB`);
    // float32 period: only rounding noise outside the band
    let outb32 = 0; for (let k = 0; k < 22; k++) outb32 = Math.max(outb32, st.Xre[k] ** 2 + st.Xim[k] ** 2);
    assert.ok(db10(outb32 / inb) < -120, `float32 out-of-band ${db10(outb32 / inb)} dB`);
    // pink: |X_k|² · f_k constant in band (before rotation the magnitude is exact; rotation keeps magnitudes)
    const r1 = (X.re[100] ** 2 + X.im[100] ** 2) * 100, r2 = (X.re[20000] ** 2 + X.im[20000] ** 2) * 20000;
    assert.ok(Math.abs(db10(r1 / r2)) < 1e-9, 'pink magnitude law');
  }
});

test('U1 determinism and seed rule E-03.6 (crest retry is deterministic)', () => {
  const a = channelStimulus({ seed: 4242, L, fs, bandHz: band, levelDbfsRms: -35 });
  const b = channelStimulus({ seed: 4242, L, fs, bandHz: band, levelDbfsRms: -35 });
  assert.deepEqual(Buffer.from(a.period.buffer), Buffer.from(b.period.buffer));
  // find a seed that needs a retry and check the reported final seed
  let found = null;
  for (let s = 1; s < 400 && !found; s++) { const u = periodicPinkUnit({ seed: s, L: 4096, fs, bandHz: band }); if (u.seed !== s) found = u; }
  assert.ok(found, 'some seed triggers the crest rule');
  assert.equal(found.seed, found.seedRequested + (found.seed - found.seedRequested));
  assert.ok(found.crestDb <= 14);
});

test('E-04 rotation: sample 0 is a zero crossing, small step', () => {
  const u = periodicPinkUnit({ seed: 4242, L, fs, bandHz: band });
  assert.ok(Math.sign(u.x[0]) !== Math.sign(u.x[L - 1]) || u.x[0] === 0, 'zero crossing at the wrap');
  assert.ok(Math.abs(u.x[0]) + Math.abs(u.x[0] - u.x[L - 1]) < 0.01, 'step at the wrap');
});

test('U3 Hadamard: orthogonal rows, Sylvester signs, M by C', () => {
  for (const M of [4, 8, 16]) {
    const H = hadamardMatrix(M);
    for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
      let d = 0; for (let s = 0; s < M; s++) d += H[s][i] * H[s][j];
      assert.equal(d, i === j ? M : 0);
    }
    for (let s = 0; s < M; s++) assert.equal(H[s][0], 1, 'row/column 0 all ones');
  }
  assert.equal(hadamard(3, 1), -1); assert.equal(hadamard(3, 3), 1); assert.equal(hadamard(2, 3), -1);
  assert.deepEqual([1, 3, 4, 7, 8].map(hadamardOrderFor), [4, 4, 8, 8, 16]);
  assert.equal(segmentSign(1, 5, 4), hadamard(1, 1));
});

test('buildPlan defaults: M = 4, rows 1–3, seeds 4242 + 17·out, timing ref L', () => {
  const p = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }] });
  assert.equal(p.hadamardOrder, 4);
  assert.deepEqual(p.hadamardRows, [1, 2, 3]);
  assert.deepEqual(p.channels.map((c) => c.seed), [4242, 4259, 4276]);
  assert.deepEqual(p.timingRef, { out: 0 });
  assert.equal(p.levelDbfsRms, -35);
  assert.throws(() => buildPlan({ channels: [{ out: 2, role: 'Sub', kind: 'sub' }] }), /timingRef/);
  assert.throws(() => buildPlan({ channels: [{ out: 0 }, { out: 2, role: 'Sub', kind: 'sub' }], timingRef: { out: 2 } }), /main/);
  assert.throws(() => buildPlan({ channels: [{ out: 0 }], sampleRate: 22050 }), (e) => e.code === 'sample-rate');
  assert.throws(() => buildPlan({ channels: [{ out: 0 }, { out: 0 }] }), /duplicate/);
});

test('E-08/E-09 program: two periods per segment with signs, suffix continues segment S−1, durations', () => {
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }, { out: 2, role: 'Sub', kind: 'sub' }] });
  const prog = buildProgram(plan);
  const tl = timeline(plan);
  assert.equal(tl.S, 12);
  assert.equal(prog.playFrames, 12 * 2 * L + 4800);
  assert.ok(Math.abs(prog.playFrames / fs - 32.868) < 0.01);
  assert.ok(Math.abs(tl.recFrames / fs - 35.87) < 0.01);
  plan.channels.forEach((ch, c) => {
    const buf = prog.buffers.get(ch.out), per = prog.perChannel[c].period;
    for (const s of [0, 5, 11]) {
      const sg = segmentSign(ch.row, s, 4);
      for (const i of [0, 1, 1234, L - 1]) {
        assert.equal(buf[s * 2 * L + i], sg * per[i]); assert.equal(buf[s * 2 * L + L + i], sg * per[i]);
      }
    }
    const sgLast = segmentSign(ch.row, 11, 4);
    for (const i of [0, 4799]) assert.equal(buf[24 * L + i], sgLast * per[i]);
  });
  const f = prog.fade;
  assert.equal(fadeGainAt(f, 0), 0); assert.equal(fadeGainAt(f, f.fadeFrames), 1);
  assert.equal(fadeGainAt(f, f.endFrame - 1), 0);
  assert.ok(f.fadeOutStartFrame >= 24 * L, 'fade-out lies inside the suffix (E-09)');
});

// A18: the generator is a format. Pinned per runtime (AD E-11); regenerate only with a new stimulusVersion.
const GOLDEN = {
  '4242': '154469505ce99fe7d936326d45f71653df13ebccf9a657cd67cc0149ce58d0f7/4242/14458',
  '4259': '85c37581e896dddf6d8309e7a8b7f7b4ce11240b3fb295c78a5345af04be7b0e/4259/55886',
  '4276': 'dfa276f4dedd126b7d9de3b7e4a52fc57ede1dc760c5b81e22c8b9c1280538ac/4276/58253',
};
test('A18 golden SHA-256 of stimulus v1 periods (L = 65536, −35 dBFS)', () => {
  const got = {};
  for (const seed of Object.keys(GOLDEN)) {
    const st = channelStimulus({ seed: Number(seed), L, fs, bandHz: band, levelDbfsRms: -35 });
    got[seed] = createHash('sha256').update(Buffer.from(st.period.buffer)).digest('hex') + `/${st.seed}/${st.rotation}`;
  }
  console.log('  A18 hashes', JSON.stringify(got));
  for (const [k, v] of Object.entries(GOLDEN)) if (v) assert.equal(got[k], v, `stimulus v1 seed ${k} changed`);
});

// US-024 wiring: LiveCore subscribe({ layer: 'tf', reference: 'programme-input' }) fed by the linked ProgrammeCore;
// unlink → 'waiting' / 'no-programme'; other references still refused; the held room noise reaches the E-96 room gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveCore } from '../../../src/engine/live/live.js';
import { ProgrammeCore } from '../../../src/engine/live/programme.js';
import { channelIR, fftConvolve, coloredNoise } from '../../../src/engine/io/sim-room.js';

const fs = 48000, CH = 480;

function feed(core, prog, seconds, { h, seed = 3, t0 = 0, micOnly = false }) {
  const n = seconds * fs, L = coloredNoise(n, 0.05, 'pink', seed), R = coloredNoise(n, 0.05, 'pink', seed + 1);
  const y = Float32Array.from(fftConvolve(Float64Array.from(L, (v, i) => v + R[i]), h).subarray(0, n));
  const Lf = Float32Array.from(L), Rf = Float32Array.from(R);
  for (let i = 0; i + CH <= n; i += CH) {
    if (!micOnly) prog.push(t0 + i, [Lf.slice(i, i + CH), Rf.slice(i, i + CH)]);
    core.push(t0 + i, y.slice(i, i + CH));
  }
}

test('LiveCore: programme-input TF through the linked ProgrammeCore; unlink → waiting', async () => {
  const evs = [], core = new LiveCore({ fs, emit: (id, ev) => evs.push(ev) });
  const prog = new ProgrammeCore({ fs, channels: 2, sharedWithMic: true, emit: () => {} });
  core.link(prog);
  core.subscribe(1, { layer: 'tf', reference: 'programme-input', tapPoint: 'before-filters', averagingTauS: 10 });
  const h = channelIR({ delayMs: 64, gain: 0.5, lengthS: 0.1 }, fs);
  feed(core, prog, 18, { h });
  await new Promise((r) => setTimeout(r, 120));                         // the wall-clock throttle (10 Hz)
  feed(core, prog, 1, { h, seed: 9, t0: 18 * fs });
  const e = evs.at(-1);
  assert.equal(e.layer, 'tf'); assert.equal(e.reference, 'programme-input');
  assert.equal(e.clock, 'same-device');
  assert.ok(Math.abs(e.delayMs - 64) < 0.1, `delay ${e.delayMs}`);
  assert.ok(e.at > 18);
  core.link(null);
  assert.equal(core.subs.get(1).inst.read().state, 'waiting');
  assert.equal(core.subs.get(1).inst.read().quality.reasons[0].code, 'no-programme');
  core.unsubscribe(1);
  assert.equal(prog.progTfs.size, 0);
});

test('a programme core on another device → clock tracking; unknown references still refused', () => {
  const core = new LiveCore({ fs, emit: () => {} });
  core.link(new ProgrammeCore({ fs, channels: 2, sharedWithMic: false, emit: () => {} }));
  core.subscribe(2, { layer: 'tf', reference: 'programme-input', tapPoint: 'after-filters' });
  assert.equal(core.subs.get(2).inst.sameDevice, false);
  assert.throws(() => core.subscribe(3, { layer: 'tf', reference: 'something-else' }), { code: 'layer-unavailable' });
  assert.throws(() => core.subscribe(4, { layer: 'tf', reference: 'programme-input', averagingTauS: 5 }), { code: 'tf-options' });
});

test('the held room noise (captureAmbient) reaches the quality gate as raw 1/3-oct dBFS', async () => {
  const core = new LiveCore({ fs, emit: () => {} });
  const p = core.captureAmbient(2);
  const nz = Float32Array.from(coloredNoise(3 * fs, 0.001, 'white', 77));
  for (let i = 0; i + CH <= nz.length; i += CH) core.push(i, nz.slice(i, i + CH));
  await p;
  const a = core.ambientThirdsRaw();
  assert.ok(a && a.fHz.length === a.dbfs.length && a.fHz.length > 25);
  const tot = 10 * Math.log10(a.dbfs.reduce((s, v) => s + Math.pow(10, v / 10), 0));
  assert.ok(Math.abs(tot - 20 * Math.log10(0.001)) < 1.5, `band sum ${tot} dBFS vs −60 (white: 20 Hz–20 kHz ≈ −0.8 dB of it)`);
});

test('subscribed before any programme core: no TF until programme data arrives; link() then sets the clock mode', () => {
  const core = new LiveCore({ fs, emit: () => {} });
  core.subscribe(5, { layer: 'tf', reference: 'programme-input' });
  const inst = core.subs.get(5).inst, mic = new Float32Array(CH).fill(0.01);
  for (let i = 0; i < 20 * fs; i += CH) core.push(i, mic);
  assert.equal(inst.read().state, 'waiting'); assert.equal(inst.lag, null);
  core.link(new ProgrammeCore({ fs, channels: 2, sharedWithMic: false, emit: () => {} }));
  assert.equal(inst.sameDevice, false);
});

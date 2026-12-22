import test from 'node:test';
import assert from 'node:assert/strict';
import { createSlm, subscribeLive } from '../../../src/ui/services/live.js';

test('SLM stand-in: slow level converges, Leq is the energy mean, peak and clip latch, reset with undo', () => {
  const s = createSlm();
  let t = 0;
  for (let i = 0; i < 100; i++) { s.push({ rmsDbfs: -40, peakDbfs: -30 }, t); t += 100; }
  assert.ok(Math.abs(s.get().ls + 40) < 0.01);
  for (let i = 0; i < 100; i++) { s.push({ rmsDbfs: -30, peakDbfs: -0.5 }, t); t += 100; }
  const g = s.get();
  assert.ok(Math.abs(g.leq - 10 * Math.log10((1e-4 + 1e-3) / 2)) < 0.1, `leq ${g.leq}`);
  assert.equal(g.peak, -0.5); assert.ok(g.clipAt !== null);
  const undo = s.reset(t);
  assert.equal(s.get().leq, null); assert.equal(s.get().peak, null);
  undo(); assert.equal(s.get().peak, -0.5);
  s.clearClip(); assert.equal(s.get().clipAt, null);
});

test('subscribeLive falls back to the adapter meter (stand-in) and unsubscribes', () => {
  let cb = null, off = false;
  const adapter = { meter: (f) => { cb = f; return () => { off = true; }; } };
  const got = [];
  const sub = subscribeLive(adapter, (x) => got.push(x));
  assert.equal(sub.source, 'stand-in');
  cb({ rmsDbfs: -50, peakDbfs: -40 });
  assert.equal(got[0].source, 'stand-in'); assert.ok(Math.abs(got[0].slm.ls + 50) < 1e-9);
  sub.unsubscribe(); assert.ok(off);
});

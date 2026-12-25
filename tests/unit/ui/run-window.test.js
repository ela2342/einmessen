// BUG-108: the measurement/verify backstop covers the engine's strictRamp preamble; still fires on a real overrun.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../../../src/ui/state/store.js';
import { initialState } from '../../../src/ui/state/store.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createMockAdapter } from '../../../src/ui/services/mock-adapter.js';
import { plannedPreambleS, runWindow, rearmFromProgress } from '../../../src/ui/services/run-window.js';

const fs = 48000;
const tl = { recFrames: 45 * fs, preroll: 1 * fs, playFrames: 40 * fs };   // a 3-output run: 40 s play, 45 s recording

test('runWindow adds the planned preamble; plannedPreambleS asks the engine and never throws', () => {
  assert.deepEqual(runWindow(tl, fs, 0), { durationS: 45, outputEndsS: 41.3 });
  assert.deepEqual(runWindow(tl, fs, 41), { durationS: 86, outputEndsS: 82.3 });
  assert.equal(plannedPreambleS({ plannedPreamble: () => ({ preambleS: 41 }) }, {}), 41);
  assert.equal(plannedPreambleS({ plannedPreamble: () => { throw new Error('x'); } }, {}), 0);
  assert.equal(plannedPreambleS(null, {}), 0);
});

test('rearmFromProgress: re-arms only when the engine\'s real preamble differs from the planned one', () => {
  assert.equal(rearmFromProgress({ phase: 'playing', elapsedS: 0, totalS: 86, preambleS: 41 }, tl, fs, 41), null);
  const w = rearmFromProgress({ phase: 'playing', elapsedS: 0.1, totalS: 90, preambleS: 45 }, tl, fs, 41);
  assert.ok(Math.abs(w.outputEndsS - (86.3 - 0.1)) < 1e-9); assert.equal(w.durationS, 90);
  // AD low item: a bad progress value can never stretch the window past the engine's 180 s bound (+ lead + fade)
  const bad = rearmFromProgress({ phase: 'playing', elapsedS: 0, totalS: 1e6, preambleS: 1e5 }, tl, fs, 41);
  assert.ok(bad.outputEndsS <= 180.35 + 1e-9, 'the backstop window is capped');
  assert.equal(rearmFromProgress({ phase: 'playing', elapsedS: 0, totalS: 181, preambleS: 45 }, tl, fs, 41).durationS, 181, 'the recording length (band) is not capped');
});

test('BUG-108: with a 41 s strictRamp preamble (3 outputs) the backstop does not fire before the engine\'s end, and still fires on an overrun', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: [{ out: 0, role: 'L', name: 'Main L' }, { out: 1, role: 'R', name: 'Main R' }, { out: 2, role: 'Sub', name: 'Sub' }] }) });
  const svc = createAudioService({ store, toast: () => {} });
  svc.init(createMockAdapter(), 'mock');
  let stopped = 0;
  const h = svc.beginExternal({ kind: 'measure', label: 'Measure P1', outs: [0, 1, 2], levelDbfs: -30, ...runWindow(tl, fs, 41) }, () => { stopped++; });
  t.mock.timers.tick(60_000);                                               // the old window (41.3 + 2 s) is long past
  assert.equal(h.active(), true, 'not stopped during the preamble'); assert.equal(stopped, 0);
  t.mock.timers.tick(24_000);                                               // 84 s: output ended at 82.3 s, backstop at 84.3 s
  assert.equal(h.active(), true);
  t.mock.timers.tick(1_000);                                                // 85 s: a real overrun → the backstop stops it
  assert.equal(h.active(), false); assert.equal(stopped, 1);
});

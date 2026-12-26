// Measurement-summary telemetry (worker-live, team-lead OK): one small JSON-safe event per finished analysis with the fields
// that explain a take (drift, arrivals, lag spread, IR double peaks, per-band SNR), never shown to the owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { tRead, tReset } from '../../../src/engine/telemetry-bus.js';
import { measurementSummary, SUMMARY_BANDS_HZ } from '../../../src/engine/measurement-summary.js';
import { withLadder, confirmedPlan } from './_ladder.js';

test('measurement-summary: one event per finished run, small, JSON-safe, with the per-channel diagnostics', async () => {
  const a = createSimAdapter({ room: 'default', speed: 50 });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology([{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }]) });
  try {
    const chans = [{ out: 0, role: 'L' }, { out: 1, role: 'R' }];
    const ladder = await withLadder(a, chans);
    tReset();
    const m = await runMeasurement({ adapter: a, client: createEngineClient({ mode: 'inline' }), plan: confirmedPlan(ladder, { channels: chans, blocks: 2 }), ladder, interim: false, meta: { positionId: 'P1', take: 1 } });
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    const ev = tRead().events.filter((e) => e.kind === 'measurement-summary');
    assert.equal(ev.length, 1);
    const s = ev[0];
    assert.equal(s.positionId, 'P1'); assert.equal(s.take, 1); assert.equal(s.status, 'ok'); assert.equal(s.plan.blocks, 2);
    assert.ok(Number.isFinite(s.analysis.driftPpm) && Array.isArray(s.analysis.warnings));
    assert.equal(s.channels.length, 2);
    for (const c of s.channels) {
      assert.ok(Number.isFinite(c.tPeakS) && Number.isFinite(c.ir.peakIdx) && Number.isFinite(c.ir.peakDb));
      assert.equal(c.lagPerBlockSamples.length, 2);
      assert.deepEqual(Object.keys(c.bandSnrDb), SUMMARY_BANDS_HZ.map(([f1, f2]) => `${f1}-${f2}`));
      assert.ok(Number.isFinite(c.bandSnrDb['500-2000']) && c.bandSnrDb['500-2000'] > 10, JSON.stringify(c.bandSnrDb));
      assert.ok(Number.isFinite(c.quality.usefulBandLoHz) && c.quality.grade);
    }
    const json = JSON.stringify(s);
    assert.ok(json.length < 8000, `small: ${json.length} bytes`);
  } finally { await a.close(); }
});

test('measurement-summary: an invalid measurement (no channels) still summarises without throwing', () => {
  const s = measurementSummary({ sampleRate: 48000, status: 'invalid', plan: { blocks: 1 }, channels: [], analysis: { errors: ['no-signal'], warnings: [] } });
  assert.equal(s.status, 'invalid'); assert.deepEqual(s.analysis.errors, ['no-signal']); assert.deepEqual(s.channels, []);
});

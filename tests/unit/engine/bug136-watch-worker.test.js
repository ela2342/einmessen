// BUG-136 (worker-live's ×1 trace on 7b4b4c0: the position watch's bandPresence FFTs on the main thread, 78 + 206 ms back to
// back, tripped the gate's heartbeat during S1's measurement): the watch's and the post-hoc chain check's presence
// correlations run in the engine worker ('ladderDsp'), ONE check in flight, ONE window per watch check, and a backlog
// skips to the newest due round instead of catching up. The verdicts are the ones the main thread computed before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { runMeasurement } from '../../../src/engine/measure.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan, SafetyGovernor, STRICT_POLICY } from '../../../src/engine/index.js';
import { armQe } from '../../lib/topology.js';

const FS = 48000;
const room = () => ({ driftPpm: 8, mic: { unknownHiss: true }, noise: { rmsDbfs: -82, color: 'pink', seed: 26 },
  channels: { 0: { delayMs: 9, gain: Math.pow(10, -46.4 / 20), filters: [{ type: 'hp', fHz: 90 }], tail: { rt60S: 0.5, levelDb: -12 } } } });

test('BUG-136: every presence correlation of the watch and the chain check goes to the engine client, one at a time; the verdicts stand', async () => {
  const base = createEngineClient({ mode: 'inline' });
  let calls = 0, inFlight = 0, maxInFlight = 0, watchTasks = [], maxX = 0, maxRef = 0;
  const client = { ...base, ladderDsp: async (args) => {
    calls++; inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    watchTasks.push(args.tasks.length);
    maxX = Math.max(maxX, args.x.length); maxRef = Math.max(maxRef, ...args.refs.map((r) => r.ref.length));
    await new Promise((r) => setTimeout(r, 5));                          // a worker answers later
    try { return await base.ladderDsp(args); } finally { inFlight--; }
  } };
  let a = null;
  const T0 = Date.parse('2026-12-24T19:00:00Z');
  const governor = new SafetyGovernor({ policy: STRICT_POLICY, attestationFetch: async () => null, clock: () => T0 + (a ? a.nowFrame() / FS * 1000 : 0) });
  a = createSimAdapter({ room: room(), speed: 10, governor });
  try {
    await a.open(); armQe(governor, a.deviceKey());
    const ch = [{ out: 0, kind: 'main', stimulusHpHz: 100 }];
    const lad = await runLevelLadder({ adapter: a, client: base, channels: buildPlan({ channels: ch, levelDbfsRms: -30 }).channels, levelDbfsRms: -30,
      meta: { positionId: 'P1' }, beforeProgram: (info) => { governor.attestChain({ source: 'operator', verdict: 'GO', scope: info.scope }); return true; } });   // qe-allow-operator-attest: sim stand-in
    assert.equal(lad.ok, true, `${lad.code} ${lad.message}`);
    const plan = buildPlan({ channels: ch, levelDbfsRms: Math.min(-30, lad.channels[0].confirmedDbfs), blocks: 3 });
    const m = await runMeasurement({ adapter: a, client, plan, ladder: lad.handle, interim: false, meta: { positionId: 'P1' } });
    assert.equal(m.status, 'ok', JSON.stringify(m.analysis?.errors));
    assert.ok(calls >= 2, `the checks went to the engine client (${calls} calls)`);
    assert.equal(maxInFlight, 1, 'one check in flight at a time');
    assert.ok(watchTasks.every((n) => n === 1), `one window per call (watch and chain check): ${watchTasks}`);
    // AD: the main thread's copy per call is ONE window (CW ≤ 4 s) and its reference CW + M (M = 1.5 s), never the whole take
    assert.ok(maxX <= 4 * FS && maxRef <= 5.5 * FS, `per call: x ${maxX} frames, ref ${maxRef} frames`);
    assert.equal(m.analysis.positionCheck?.[0]?.verdict, 'ok', JSON.stringify(m.analysis.positionCheck));
    assert.equal(m.analysis.chainCheck?.[0]?.verdict, 'ok', JSON.stringify(m.analysis.chainCheck));
  } finally { await a.close(); }
});

test('BUG-136 (static): the watch\'s check path never calls bandPresence on the main thread; a backlog skips, never catches up', () => {
  const src = readFileSync(new URL('../../../src/engine/position-watch.js', import.meta.url), 'utf8');
  const watch = src.slice(src.indexOf('export function startPositionWatch'), src.indexOf('export async function chainChangedCheck'));
  assert.doesNotMatch(watch, /bandPresence\(/, 'the watch sends its correlations to the engine client (presenceBatch)');
  assert.match(watch, /presenceBatch\(client, job\)/);
  assert.match(watch, /if \(outIdx === 0 && filled - nextCheck >= C\) \{ const k = Math\.floor\(\(filled - nextCheck\) \/ C\); nextCheck \+= k \* C; skipped \+= k; \}/);
  assert.match(watch, /if \(inflight \|\| over \|\| !lastX\) return false;/, 'one check in flight');
});

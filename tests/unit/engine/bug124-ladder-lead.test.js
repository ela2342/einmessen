// BUG-124 (worker-live, loopback e0951b7, default room: the Sub ladder stopped with 'capture started late: the recording
// start had passed (64 frames)'): the adapter's lead check (≥ 150 ms on the main thread) had passed, but the
// registration reached the audio thread after the stream's start — it renders up to ~170 ms ahead of ctx.currentTime, and
// the message comes on top. The ladder's check streams (ramp, step, ambient windows) now start LADDER_CAPTURE_LEAD_S
// (0.6 s) ahead; measurements keep CAPTURE_LEAD_S. A late start is never accepted (AD): the lead prevents it.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { runLevelLadder, LADDER_CAPTURE_LEAD_S } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';
import { CAPTURE_LEAD_S, CAPTURE_MIN_LEAD_S } from '../../../src/engine/io/gate-constants.js';

const opened = [];
after(async () => { for (const a of opened) await a.close(); });
const client = createEngineClient({ mode: 'inline' });

test('BUG-124: a registration that reaches the audio thread 450 ms late (past the old 0.3 s lead) → the ladder still captures every check stream', async () => {
  // the sim's D1 hook: the worklet gets the registration captureLatencyS later; a start it has passed → 'registered-late'
  const a = createSimAdapter({ room: 'ideal', speed: 200, captureLatencyS: 0.45 }); opened.push(a);
  await a.open(); a.governor.arm(a.deviceKey(), { topology: simpleTopology() });
  const plan = buildPlan({ channels: [{ out: 0, role: 'L' }, { out: 1, role: 'R' }], blocks: 1 });
  const lad = await runLevelLadder({ adapter: a, client, channels: plan.channels });
  assert.ok(lad.ok, `ladder: ${lad.code} ${lad.message}`);
});

test('BUG-124: the ladder lead is larger than the audio thread\'s render-ahead plus the adapter\'s refusal margin; measurements keep theirs', () => {
  assert.ok(LADDER_CAPTURE_LEAD_S >= CAPTURE_LEAD_S + 0.25, `${LADDER_CAPTURE_LEAD_S}`);
  assert.ok(LADDER_CAPTURE_LEAD_S >= 2 * CAPTURE_MIN_LEAD_S + 0.17);
  const src = readFileSync(new URL('../../../src/engine/ladder.js', import.meta.url), 'utf8');
  // every ladder start (play and capture) uses the ladder lead — none falls back to the adapter's default 0.3 s
  for (const m of src.matchAll(/adapter\.play\(prog, \{([^}]*)\}/g)) assert.match(m[1], /startFrame: adapter\.nowFrame\(\) \+ Math\.round\(LADDER_CAPTURE_LEAD_S \* fs\)/, `play(${m[1]})`);
  for (const m of src.matchAll(/captureWindow\(adapter, client, adapter\.nowFrame\(\) \+ Math\.round\((\w+) \* fs\)/g)) assert.equal(m[1], 'LADDER_CAPTURE_LEAD_S');
  const meas = readFileSync(new URL('../../../src/engine/measure.js', import.meta.url), 'utf8');
  assert.doesNotMatch(meas, /LADDER_CAPTURE_LEAD_S/, 'measurements are unchanged');
});

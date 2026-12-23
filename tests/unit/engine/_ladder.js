// Test helper: run the real level ladder on a sim adapter and return its handle (WD-1: no free numbers anywhere).
import { runLevelLadder } from '../../../src/engine/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';

export async function withLadder(adapter, channels) {
  const plan = buildPlan({ channels });
  const r = await runLevelLadder({ adapter, client: createEngineClient({ mode: 'inline' }), channels: plan.channels });
  if (!r.ok) throw Object.assign(new Error(`ladder failed: ${r.code} ${r.message}`), { code: r.code });
  return r.handle;
}

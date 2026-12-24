// Test helper: run the real level ladder on a sim adapter and return its handle (WD-1: no free numbers anywhere).
// E-90 (step c): the ladder stops "as soon as needed" (ambient + 30 dB), so later programs must stay at or below each
// channel's CONFIRMED level ('level-above-confirmed'): confirmedPlan() builds the plan with THE UI's rule (AE: the single
// implementation is worker-ui's confirmedLevelProposal — imported read-only, never mirrored here).
import { runLevelLadder, ladderSummary } from '../../../src/engine/ladder.js';
import { confirmedLevelProposal } from '../../../src/ui/services/ladder.js';
import { createEngineClient } from '../../../src/engine/client.js';
import { buildPlan } from '../../../src/engine/plan.js';

export async function withLadder(adapter, channels, opts = {}) {
  const plan = buildPlan({ channels });
  const r = await runLevelLadder({ adapter, client: createEngineClient({ mode: 'inline' }), channels: plan.channels, ...opts });
  if (!r.ok) throw Object.assign(new Error(`ladder failed: ${r.code} ${r.message}`), { code: r.code });
  return r.handle;
}

/** The plan at the ladder's confirmed levels (partial: any buildPlan fields; its channels' trims only lower further). */
export function confirmedPlan(handle, partial) {
  const base = buildPlan(partial), sum = ladderSummary(handle);
  const confirmed = Object.fromEntries(base.channels.map((c) => [c.out, sum.channels[c.out]?.confirmedDbfs]));
  const p = confirmedLevelProposal({ levelDbfs: base.levelDbfsRms, channels: base.channels.map((c) => ({ out: c.out, name: `out ${c.out + 1}`, trimDb: c.trimDb ?? 0 })), confirmed });
  if (!p) throw new Error('confirmedPlan: nothing confirmed');
  return buildPlan({ ...partial, levelDbfsRms: p.levelDbfs, channels: partial.channels.map((c) => ({ ...c, trimDb: p.trims[c.out] })) });
}

/** The confirmed level of one output (for pink / live-TF programs on it). */
export const confirmedOf = (handle, out) => ladderSummary(handle).channels[out].confirmedDbfs;

/**
 * E-90 test room where the ladder RAMPS to the planned −35 (margins ≈ +21…+26 dB, below the +30 early stop): ideal-like
 * delays with −26 dB path gain and −80 dBFS pink room noise; output 2 plays like a sub. For tests about ramps/levels at −35.
 */
const SUB = [{ type: 'lp', fHz: 120 }, { type: 'lp', fHz: 120 }];
export const RAMP_ROOM = Object.freeze({ driftPpm: 8, noise: { rmsDbfs: -80, color: 'pink', seed: 3 }, channels: {
  0: { delayMs: 10, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }] }, 1: { delayMs: 12.5, gain: 0.05, filters: [{ type: 'hp', fHz: 60 }] },
  2: { delayMs: 13.37, gain: 0.1, filters: SUB } } });

/** A sim room with every path gain scaled (default −26 dB): the ladder then ramps to the planned level instead of stopping early. */
export const quietRoom = (room, scale = 0.05) => ({ ...room, channels: Object.fromEntries(Object.entries(room.channels).map(([k, c]) => [k, { ...c, gain: (c.gain ?? 1) * scale }])) });

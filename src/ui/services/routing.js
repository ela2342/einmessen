// Speakers & routing (ux-spec §9) — the engine's stimulus-protection rule for the UI side (AD §26 RT-2).
// Holds the engine's requiredStimulusHpHz once loaded (engine() is async), and projects a topology into the legacy
// setup.channels. No store access: callers write the result.
import { channelsFromTopology, pruneIdentify, topologyFromChannels, carryProtectionFloor } from '../state/topology.js';

let rule = null;
/** Set by app.js once the engine is loaded (also by tests). */
export function setHpRule(fn) { rule = typeof fn === 'function' ? fn : null; }
/** The engine's E-03b rule, or null while it isn't loaded (then every driver that may need a HP is blocked). */
export function hpRule() { return rule; }

/** Required HP for the projection; without the rule, drivers that may need one project WITHOUT a HP (guard blocks them). */
function hpFor(d, t) {
  if (rule) return rule(d, t);
  const lo = t.edges.find((e) => e.id === d.band.low);
  if (d.way === 'mid' || d.way === 'high' || (lo && lo.kind === 'crossover' && lo.fcHz >= 500)) return null;
  return d.protectionHpHz ?? null;
}

/** The setup patch for a topology: { topology, channels, timingRefOut, identify } (identify pruned against `prevSetup`). */
export function setupPatchFor(t0, prevSetup, { lowerOuts = [] } = {}) {
  // AD §27 RT-3b: protection floors per output carry over to every new topology; only an explicit per-output action lowers one
  const t = prevSetup ? carryProtectionFloor(t0, prevSetup.topology || null, prevSetup.channels, lowerOuts) : t0;
  const proj = channelsFromTopology(t, hpFor);
  const before = prevSetup ? (prevSetup.topology || topologyFromChannels(prevSetup.channels, prevSetup.timingRefOut)) : null;
  const patch = { topology: t, channels: proj.channels, timingRefOut: proj.timingRefOut };
  const identify = prevSetup ? pruneIdentify(prevSetup.identify, before, t) : undefined;
  if (identify !== undefined) patch.identify = identify;
  return patch;
}

/**
 * RT-2: never trust a stored projection (import, old session, a rule that wasn't loaded yet): recompute channels and
 * timingRefOut from the topology. Returns the new setup, or the same object when nothing changes.
 */
export function reprojectSetup(setup) {
  if (!setup || !setup.topology) return setup;
  const proj = channelsFromTopology(setup.topology, hpFor);
  const same = JSON.stringify(proj.channels) === JSON.stringify(setup.channels) && proj.timingRefOut === setup.timingRefOut;
  return same ? setup : { ...setup, channels: proj.channels, timingRefOut: proj.timingRefOut };
}

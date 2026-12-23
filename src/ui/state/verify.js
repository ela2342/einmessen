// US-012 Verify mode: pure helpers (no DOM, no store).
import * as T from './topology.js';

/** The playback system's inputs: the topology's inputs (legacy sessions: the equivalent topology's L/R/C). */
export function verifyInputs(setup) {
  const t = setup.topology || T.topologyFromChannels(setup.channels, setup.timingRefOut);
  return t.inputs.map((i) => ({ id: i.id, name: i.name }));
}

/** Variants with a finished design result, newest first. */
export function verifiableDesigns(session, designs) {
  return (session.designIds || []).map((id) => designs[id]).filter((d) => d && d.result);
}

/**
 * Why a verify run can't start (UI-side preconditions; the audio/safety reasons come from services.audio.blockReason).
 * Returns a reason or null.
 */
export function verifyPrecondition({ designId, filtersLoaded, feed, inputs, together, allowed }) {
  if (!designId) return 'Choose the variant whose filters are loaded in your playback system.';
  if (!filtersLoaded) return 'Tick “Filters loaded” first: verify measures through your playback system.';
  const missing = inputs.filter((i) => !Number.isInteger(feed[i.id]));
  if (missing.length) return `Choose the output that feeds ${missing.map((i) => i.name).join(', ')} (feed map).`;
  const outs = inputs.map((i) => feed[i.id]);
  if (new Set(outs).size !== outs.length) return 'Each input needs its own output in the feed map.';
  if (allowed) { const bad = outs.filter((o) => !allowed.includes(o)); if (bad.length) return `Output ${bad.map((o) => o + 1).join(', ')} is blocked by the safety profile.`; }
  void together;
  return null;
}

/**
 * BUG-045: the display name of a verify take's input id, from the same source as the feed map (verifyInputs: the topology,
 * legacy sessions the equivalent topology, where non-L/R/C mains are `in-{out+1}`). Unknown ids: the id without "in-".
 */
export function verifyInputName(setup, id) {
  const i = verifyInputs(setup || { channels: [] }).find((x) => x.id === id);
  return i ? i.name : String(id).replace(/^in-/, '');
}

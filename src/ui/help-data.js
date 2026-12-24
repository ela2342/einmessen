// Help panel data (ux-spec §3.5): synonyms, guides, where-you-see-it. Pure (Node-testable).
import { TIPS } from './tips.js';

/** Common abbreviations engineers search for (ux-spec §3.5) → glossary keys. */
export const SYNONYMS = { rta: ['term.rta'], fr: ['term.tf', 'term.magnitude'], tf: ['term.tf'], spl: ['term.spl'], gd: ['term.group-delay'],
  ir: ['term.ir'], etc: ['term.etc'], mlp: ['term.mlp'], xo: ['term.crossover'], hp: ['term.sub-hp'], snr: ['term.snr'], coh: ['term.coherence'] };

/** Where a term appears (view routes), for "Where you see it" (by key prefix/group; navigation only). */
export const GROUP_VIEWS = { 'Safety and level': ['setup', 'measure'], 'Devices and calibration': ['setup'], 'Measurement method': ['measure'],
  Analysis: ['analyze'], Design: ['design'], 'Export and session': ['export'], Routing: ['setup'], 'Live analysis': ['measure'],
  Workflow: ['measure', 'design'], Preview: ['design'], 'Units and basics': ['setup', 'measure', 'analyze', 'design', 'export'], App: [] };
export const VIEW_NAMES = { setup: 'Setup', measure: 'Measure', analyze: 'Analyze', design: 'Design', export: 'Export' };

/** Guides S1–S6 (ux-spec §10.1) as short step lists; every step links to the view where it happens. */
export const GUIDES = [
  { id: 'S1', title: 'Unfamiliar room, full setup', steps: [['setup', 'Pick devices, map the channels, load the mic calibration.'], ['setup', 'Run the safety check, then the level ladder (Safety & level).'],
    ['measure', 'Measure 5–7 positions: head first, then the cluster, then wide points.'], ['design', 'Check the variant cards: latency, pre-ringing, cut-only.'], ['export', 'Download the filters and load them into your processor.']] },
  { id: 'S2', title: 'Quick re-check', steps: [['setup', 'Open audio and identify each driver.'], ['measure', 'Measure only the main listening position (★).'], ['analyze', 'Compare the new take with the stored one.'], ['design', 'Redesign only if the design shows ↻ out of date.']] },
  { id: 'S3', title: 'Before / after', steps: [['analyze', 'Look at the measured average (before).'], ['design', 'Look at the predicted response (after) against the target.']] },
  { id: 'S4', title: 'Tweak a single driver', steps: [['design', 'Change one parameter (sub delay, crossover or trim).'], ['design', 'Shift+click a second variant to compare the prediction and metrics.']] },
  { id: 'S5', title: 'Re-measure one position', steps: [['measure', 'Select the noisy position and measure it again; Keep replaces the old take.'], ['design', 'The design shows ↻; it recomputes, then compare.']] },
  { id: 'S6', title: 'Soundcheck / show, no stimulus', steps: [['measure', 'The app plays nothing; it only listens (SPL and RTA in the monitor dock).']] },
];

export function searchGlossary(q) {
  const ql = q.trim().toLowerCase();
  if (!ql) return Object.entries(TIPS);
  const syn = new Set(SYNONYMS[ql] || []);
  return Object.entries(TIPS).filter(([k, t]) => syn.has(k) || k.includes(ql) || [t.title, t.short, t.why, t.learn].some((x) => x && x.toLowerCase().includes(ql)));
}


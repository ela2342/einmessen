// US-022 gap 4 / ux-spec §12.7 heights: the spectrum takes the stage above the lower lane (default 40 % of the stage
// height) and never gets below 220 px; below that the lower lane becomes a tab next to the spectrum (`Spectrum | Live TF`).
// Pure.

export const STAGE_SPECTRUM_MIN_PX = 220, LOWER_LANE_SHARE = 0.4;

/** true when the lanes area (px) can't hold the spectrum's 220 px next to a lower lane at its default share. */
export function stageLaneTabs({ stage = false, hasLower = false, lanesH = null } = {}) {
  if (!stage || !hasLower || !Number.isFinite(lanesH) || lanesH <= 0) return false;
  return lanesH * (1 - LOWER_LANE_SHARE) < STAGE_SPECTRUM_MIN_PX;
}

/** The tab labels (ux-spec v1.133 §12.7): the lower lane is named for what it shows: `Live TF`, `Run` (the run monitor)
 * or `Response` (a take or design response). */
export function laneTabLabels(ctx) {
  return { spectrum: 'Spectrum', lower: ctx && ctx.live ? 'Live TF' : ctx && ctx.kind === 'run' ? 'Run' : 'Response' };
}

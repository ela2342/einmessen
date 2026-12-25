// BUG-108 (architect): the UI backstop of a measurement / verify run must cover the strictRamp preamble the engine
// prepends (engine measure.js: plannedPreamble — about 41 s for 3 outputs at −30 dBFS), or the backstop stops a
// normal run early ("Nothing was saved"). Pure: the engine's own numbers in, the UI's window out.

/** The planned preamble (s) by the engine's own rule, or 0 when the engine can't say. */
export function plannedPreambleS(eng, { adapter, ladder, plan }) {
  try { const p = eng && typeof eng.plannedPreamble === 'function' ? eng.plannedPreamble({ adapter, ladder, plan }) : null; return p && Number.isFinite(p.preambleS) ? p.preambleS : 0; }
  catch { return 0; }
}

/** beginExternal's window: { durationS (recording incl. preamble), outputEndsS (end of the actual output) } from now. */
export function runWindow(tl, sampleRate, preambleS = 0) {
  const pre = Number.isFinite(preambleS) && preambleS > 0 ? preambleS : 0;
  return { durationS: tl.recFrames / sampleRate + pre, outputEndsS: 0.3 + pre + tl.preroll / sampleRate + tl.playFrames / sampleRate };
}

/**
 * The engine's first 'playing' progress carries its real preamble; when it differs from the planned one, the window is
 * re-armed from it. → { outputEndsS (from now), durationS } or null (nothing to change).
 */
// AD (low, 149acc4): belt and braces against a bad progress value — the engine bounds program + preamble at 180 s
// (adapter MAX_TOTAL_S, PR-2) plus its fade; the re-armed output window never exceeds that (+ the capture lead)
export const ENGINE_MAX_TOTAL_S = 180, ENGINE_FADE_S = 0.05;
export function rearmFromProgress(p, tl, sampleRate, plannedPre = 0, { maxTotalS = ENGINE_MAX_TOTAL_S } = {}) {
  if (!p || p.phase !== 'playing' || !Number.isFinite(p.preambleS) || Math.abs(p.preambleS - plannedPre) < 0.05) return null;
  const el = Number.isFinite(p.elapsedS) ? p.elapsedS : 0;
  const w = runWindow(tl, sampleRate, p.preambleS);
  const cap = 0.3 + maxTotalS + ENGINE_FADE_S;
  // only the OUTPUT end is capped (the backstop); durationS is the band's recording length incl. the capture tail (AD note)
  return { outputEndsS: Math.min(cap, Math.max(0, w.outputEndsS - el)), durationS: Number.isFinite(p.totalS) ? p.totalS : w.durationS };
}

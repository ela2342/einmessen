// Level rules (ux-spec §5.4, AE): pure, unit-tested. The engine rejects anything above the cap; this is the UI's
// convenience layer so the control can never even ask for it.
export const LEVEL_MIN = -80;
export const LEVEL_DEFAULT = -35;   // "Highest digital level" default (AE, ux-spec v1.113; team-lead ruling 2026-12-24)
export const RAISE_STEP_MAX_DB = 3;
export const RAISE_INTERVAL_MS = 500;

/**
 * @param {{ current: number, requested: number, capDbfs: number, playing: null|'measure'|'levelCheck'|'identify'|string,
 *           lastRaiseAt: number, now: number }} a
 * @returns {{ level: number, changed: boolean, reason: null|'cap'|'min'|'rate'|'step'|'locked' }}
 */
export function nextLevel({ current, requested, capDbfs, playing = null, lastRaiseAt = -Infinity, now = 0 }) {
  if (playing === 'measure' || playing === 'identify') return { level: current, changed: false, reason: 'locked' };
  if (!Number.isFinite(requested)) return { level: current, changed: false, reason: 'min' };
  let level = Math.round(requested * 10) / 10, reason = null;
  if (level > capDbfs) { level = capDbfs; reason = 'cap'; }
  if (level < LEVEL_MIN) { level = LEVEL_MIN; reason = 'min'; }
  if (playing === 'levelCheck' && level > current) {
    if (now - lastRaiseAt < RAISE_INTERVAL_MS) return { level: current, changed: false, reason: 'rate' };
    if (level - current > RAISE_STEP_MAX_DB) { level = current + RAISE_STEP_MAX_DB; reason = 'step'; }
  }
  return { level, changed: level !== current, reason };
}

/** UX decision #6: on reload/session open the level is min(stored, LEVEL_DEFAULT), and never above the cap. */
export function levelOnLoad(stored, capDbfs) {
  const s = Number.isFinite(stored) ? stored : LEVEL_DEFAULT;
  const level = Math.min(s, LEVEL_DEFAULT, capDbfs);
  const from = Math.min(s, capDbfs);
  return { level, loweredFrom: from > level ? from : null };   // a hint only when something was really lowered
}

/** Effective per-channel level = global + trim (0…−20 dB). */
export function effective(levelDbfs, trimDb) { return levelDbfs + Math.max(-20, Math.min(0, trimDb || 0)); }

// BUG-047 (AD §35 LD-1, team-lead): the adapters' 'playing' event — the safety display comes from the GOVERNOR-CHECKED
// program (levels = checked.levelDbfsRms of the regenerated program), never from caller intent. Emitted on every program
// start, every continuation chunk (Extend) and once with { playing: false } when the output has ended or was stopped.
import { ladderStepInfo } from '../ladder.js';

/** { playing: true, kind, planKind?, verifyInputId?, outs, levelDbfsRms, startFrame, endFrame, chunk, ladderStep? } (frozen). */
export function playingEvent(checked, { startFrame, endFrame, chunk = 0, ladder = null }) {
  const pv = checked.provenance;
  const levels = { ...checked.levelDbfsRms };
  const ev = {
    playing: true, kind: pv.kind, outs: Object.keys(levels).map(Number).sort((a, b) => a - b), levelDbfsRms: Object.freeze(levels),
    startFrame, endFrame, chunk,
    ...(pv.kind === 'plan' ? { planKind: pv.plan.kind === 'verify' ? 'verify' : 'design' } : {}),
    ...(pv.verifyInputId !== undefined ? { verifyInputId: pv.verifyInputId } : {}),
  };
  const step = ladder ? ladderStepInfo(ladder) : null;
  if (step) ev.ladderStep = step;
  return Object.freeze(ev);
}
export const notPlayingEvent = (reason) => Object.freeze({ playing: false, reason });

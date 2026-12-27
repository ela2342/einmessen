// BUG-047 (AD §35 LD-1, team-lead): the adapters' 'playing' event — the safety display comes from the GOVERNOR-CHECKED
// program (levels = checked.levelDbfsRms of the regenerated program), never from caller intent. Emitted on every program
// start, every continuation chunk (Extend) and once with { playing: false } when the output has ended or was stopped.
import { ladderStepInfo } from '../ladder.js';

/**
 * { playing: true, kind, planKind?, verifyInputId?, outs, levelDbfsRms, stimulusHpHz, startFrame, endFrame, chunk, ladderStep?,
 *   rampMode: 'strict'|'atRig' (AD ST-3), ramp: null | { fromDbfs, toDbfs (loudest output), fromSumDbfs, toSumDbfs (power sum, RA-7), rateDbPerS, rampS, holdS, preambleS, rampEndFrame } (E-70) } (frozen).
 * levelDbfsRms = the program's full (target) level; ramp.fromDbfs = the loudest output's start level.
 */
export function playingEvent(checked, { startFrame, endFrame, chunk = 0, ladder = null }) {
  const pv = checked.provenance;
  const levels = { ...checked.levelDbfsRms };
  const outs = Object.keys(levels).map(Number).sort((a, b) => a - b);
  // BUG-048: the stimulus protection HP per output, from the checked provenance (null = none)
  const hp = {};
  for (const o of outs) {
    if (pv.kind === 'plan') hp[o] = pv.plan.channels.find((c) => c.out === o)?.stimulusHpHz ?? null;
    else if (pv.kind === 'preview-render') hp[o] = pv.render?.provenance?.perOut?.[o]?.stimulusHpHz ?? null;
    else if (pv.kind === 'pink-set') hp[o] = pv.channels.find((c) => c.out === o)?.stimulusHpHz ?? null;
    else hp[o] = pv.stimulusHpHz ?? null;
  }
  const env = checked.envelope ?? null;
  const ev = {
    playing: true, kind: pv.kind, outs, levelDbfsRms: Object.freeze(levels), stimulusHpHz: Object.freeze(hp),
    startFrame, endFrame, chunk,
    rampMode: checked.rampMode ?? 'strict',
    overrides: Object.freeze([...(checked.overrides ?? [])]),          // D-064 §16.3: the overrides it was checked under (live/preview runs too)
    chainAttestation: checked.chainAttestation ? Object.freeze({ source: checked.chainAttestation.source, at: checked.chainAttestation.at,
                                                                 ...(checked.chainAttestation.snapshotSha ? { snapshotSha: checked.chainAttestation.snapshotSha } : {}) }) : null,   // D-056
    ramp: env ? Object.freeze({ fromDbfs: env.fromDbfs, toDbfs: env.toDbfs, fromSumDbfs: env.fromSumDbfs, toSumDbfs: env.toSumDbfs, rateDbPerS: env.rateDbPerS, rampS: env.rampS, holdS: env.holdFrames / (checked.sampleRate ?? 48000),
                                preambleS: env.preambleS, rampEndFrame: startFrame + env.rampEndFrame }) : null,
    ...(pv.kind === 'plan' ? { planKind: pv.plan.kind === 'verify' ? 'verify' : 'design' } : {}),
    ...(pv.verifyInputId !== undefined ? { verifyInputId: pv.verifyInputId } : {}),
  };
  const step = ladder ? ladderStepInfo(ladder) : null;
  if (step) ev.ladderStep = step;
  return Object.freeze(ev);
}
export const notPlayingEvent = (reason) => Object.freeze({ playing: false, reason });

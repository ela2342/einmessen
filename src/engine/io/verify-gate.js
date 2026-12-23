// D-046 (amended, decisions.md) / D-033 / F-114 / BUG-036: a LIVE adapter never plays a verify run. Unconditional for
// every policy — no profile detection, no automation heuristic (the playwright-mcp Chrome reports webdriver = false).
// The WebAudio adapter calls assertLiveVerifyAllowed() on the governor-checked program in play() — the single path of
// measurement plans AND level-ladder steps — before the ladder check and before anything is scheduled. The sim doesn't.
import { SafetyError } from './safety-error.js';

/** Program kind from a provenance: 'design-plan' | 'verify-plan' | 'pink' | 'verify-step' | 'live-tf' | 'pink-set' | 'preview' | 'unknown'. */
export function programKind(pv) {
  if (pv?.kind === 'plan') return pv.plan?.kind === 'verify' ? 'verify-plan' : 'design-plan';
  if (pv?.kind === 'pink') return pv.verifyInputId !== undefined ? 'verify-step' : 'pink';
  if (pv?.kind === 'live-tf') return 'live-tf';
  if (pv?.kind === 'pink-set') return 'pink-set';                       // E-70a joint ladder step (design ladders only)
  if (pv?.kind === 'preview-render') return 'preview';
  return 'unknown';
}

/** Pure gate for LIVE adapters: → 'verify-supervised-only' for verify plans/steps under ANY policy, else null. */
export function verifyGate(policy, kind) {
  void policy;                                                          // deliberately independent of the policy (D-046)
  return kind === 'verify-plan' || kind === 'verify-step' ? 'verify-supervised-only' : null;
}

/** Throws the gate's code for a live adapter. */
export function assertLiveVerifyAllowed(program, policy) {
  const code = verifyGate(policy, programKind(program?.provenance));
  if (code) throw new SafetyError(code, 'live verify runs are refused (D-046): verify runs only on the sim adapter for now');
}

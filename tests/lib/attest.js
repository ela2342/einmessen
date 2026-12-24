// QE helper (D-056 step (c)): a governor whose chain attestation behaves like the live harness — every pull gets a FRESH
// full GO against the strict policy's chainReferenceSha (as tests/live/chain_snapshot.py --check writes it). Sim/Node only.
import { SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { createSafetyPolicy } from '../../src/engine/io/safety-policy.js';   // test-only factory (AD SP-1: not in index.js)

export function attestedGovernor(policy = STRICT_POLICY) {
  let n = 0;
  return new SafetyGovernor({ policy, attestationFetch: async () => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 'q'.repeat(64),
    takenAt: new Date().toISOString(), referenceSha: policy.chainReferenceSha, nonce: `qe-${++n}-${Math.random().toString(16).slice(2)}`, mode: 'full' }) });
}

/**
 * SAFE-2 (architecture §3.1 FINAL, constant-only): a TEST policy (strict limits, never deployable) whose trusted chain gain
 * is `gainDbByOut` (= STRICT_POLICY.chainReferenceGainDbByOut in production), plus a governor whose every pull gets a fresh
 * full GO. `goGain` (optional) is written into the GO as the cross-check chainGainDbByOut.
 */
export function safe2Policy(gainDbByOut, extra = {}) {
  return createSafetyPolicy({ capDbfsRms: STRICT_POLICY.capDbfsRms, attestationAboveDbfsRms: STRICT_POLICY.attestationAboveDbfsRms,
    chainAttestationUrl: STRICT_POLICY.chainAttestationUrl, chainReferenceSha: STRICT_POLICY.chainReferenceSha, chainReferenceGainDbByOut: gainDbByOut, ...extra });
}
export function safe2Governor(gainDbByOut, { goGain } = {}) {
  let n = 0;
  const policy = safe2Policy(gainDbByOut);
  return new SafetyGovernor({ policy, attestationFetch: async () => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 'q'.repeat(64),
    takenAt: new Date().toISOString(), referenceSha: policy.chainReferenceSha, nonce: `s2-${++n}-${Math.random().toString(16).slice(2)}`, mode: 'full',
    ...(goGain !== undefined ? { chainGainDbByOut: typeof goGain === 'function' ? goGain() : goGain } : {}) }) });
}

// QE helper (D-056 step (c)): a governor whose chain attestation behaves like the live harness — every pull gets a FRESH
// full GO against the strict policy's chainReferenceSha (as tests/live/chain_snapshot.py --check writes it). Sim/Node only.
import { SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';

export function attestedGovernor(policy = STRICT_POLICY) {
  let n = 0;
  return new SafetyGovernor({ policy, attestationFetch: async () => ({ source: 'chain-check', verdict: 'GO', snapshotSha: 'q'.repeat(64),
    takenAt: new Date().toISOString(), referenceSha: policy.chainReferenceSha, nonce: `qe-${++n}-${Math.random().toString(16).slice(2)}`, mode: 'full' }) });
}

// QE helper (D-056 step (c)): a governor whose chain attestation behaves like the live harness did — every start above the
// attestation level is freshly attested. Sim/Node only — it lives in tests/sim (moved from tests/lib/attest.js with §19.4):
// it now calls attestChain, and tests/lib is imported by e2e/live, where no operator attestation may ever happen (AD PG-1,
// tests/unit/qe-strictramp-static.test.js NEVER_ALLOWED_DIRS). Same exports and signatures as before.
// §19.4 (D-068): the chain-check GO file is deleted, so the fresh attestation is now the operator's GO, given right before
// each check() (single use, as the GO file's nonce was). The signatures stay (the QE's rule 4), so the callers don't change.
// qe-allow-operator-attest: the harness helper's own operator GO (sim/governor only, never live)
import { SafetyGovernor, STRICT_POLICY } from '../../src/engine/index.js';
import { createSafetyPolicy } from '../../src/engine/io/safety-policy.js';   // test-only factory (AD SP-1: not in index.js)

/** §19.4: a policy carries no chain fields any more; kept (empty) for the callers that spread it. */
export const QE_CHAIN = Object.freeze({});
export const QE_ATTEST_POLICY = createSafetyPolicy({ capDbfsRms: STRICT_POLICY.capDbfsRms, attestationAboveDbfsRms: STRICT_POLICY.attestationAboveDbfsRms });

/** A governor that gives itself a fresh operator GO right before every check() (what the harness's GO file was per pull). */
class AttestedGovernor extends SafetyGovernor {
  check(program, ctx) {
    try { this.attestChain({ source: 'operator', verdict: 'GO' }); } catch { /* not armed: check() refuses on its own */ }   // qe-allow-operator-attest: the harness helper (sim/governor only)
    return super.check(program, ctx);
  }
}
export function attestedGovernor(policy = QE_ATTEST_POLICY) { return new AttestedGovernor({ policy }); }

/**
 * SAFE-2 (architecture §3.1, D-068 / §19.4): the trusted chain gain is the user's topology field, topology.outChainGainDb.
 * safe2Policy: the strict limits as a TEST policy (the gain no longer lives in a policy; `gainDbByOut` is ignored here).
 * safe2Governor: an attested governor that arms every topology with outChainGainDb = gainDbByOut (null → none entered).
 * `goGain` (the deleted GO file's cross-check gain) is accepted and ignored: there is no GO file to carry it.
 */
export function safe2Policy(gainDbByOut, extra = {}) {
  void gainDbByOut;
  return createSafetyPolicy({ capDbfsRms: STRICT_POLICY.capDbfsRms, attestationAboveDbfsRms: STRICT_POLICY.attestationAboveDbfsRms, ...extra });
}
export function safe2Governor(gainDbByOut, { goGain } = {}) {
  void goGain;
  const withGain = (t) => {
    if (!t || typeof t !== 'object') return t;
    const { outChainGainDb, ...rest } = t;
    void outChainGainDb;
    return gainDbByOut === null || gainDbByOut === undefined ? rest : { ...rest, outChainGainDb: { ...gainDbByOut } };
  };
  const G = class extends AttestedGovernor {
    arm(deviceKey, opts = {}) { return super.arm(deviceKey, opts?.topology ? { ...opts, topology: withGain(opts.topology) } : opts); }
    setTopology(t, ...rest) { return super.setTopology(withGain(t), ...rest); }
  };
  return new G({ policy: safe2Policy(gainDbByOut) });
}

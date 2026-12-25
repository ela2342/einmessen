// QE IC-2/IC-4 helper (independent of tests/unit/engine/_confirm.js): a topology's `protectionConfirmed: true` /
// `peMaxConfirmed: true` become real bindings { confirmedAt, outputKey, value } for one output identity, built from the
// driver's CURRENT values via the contract's bindConfirmation. IN PLACE (no clone): rt1-qe's getter / prototype / toJSON
// attacks must reach the governor unchanged; already-bound or false fields are left alone (idempotent).
import { bindConfirmation } from '../../src/contracts/session.js';

/** Identity for standalone governors (no adapter). Adapters bring their own: use a.outputIdentity(). */
export const QE_OUTPUT = Object.freeze({ deviceId: 'qe-out-blackhole', label: 'Example Interface 16ch' });
const AT = '2026-12-24T00:00:00.000Z';

export function bindTopology(t, identity = QE_OUTPUT) {
  if (!identity) throw new Error('bindTopology: an output identity is required');
  for (const d of t?.drivers ?? []) {
    if (d.protectionConfirmed === true) d.protectionConfirmed = bindConfirmation({ identity, driver: d, kind: 'protection', at: AT });
    if (d.peMaxConfirmed === true) d.peMaxConfirmed = bindConfirmation({ identity, driver: d, kind: 'power', at: AT });
  }
  return t;
}
/** A standalone governor sees `identity` as its output (what an adapter's open() does). */
export function attachQe(governor, identity = QE_OUTPUT) { governor.attachOutputIdentity(() => identity); return governor; }

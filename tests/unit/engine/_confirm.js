// IC-2/IC-4 test helper: confirmations are bindings { confirmedAt, outputKey, value } for one output identity. Engine tests
// write `protectionConfirmed: true` / `peMaxConfirmed: true` in their topology factories for readability; bound() turns
// every such `true` into the real binding for the given output (default: the sim's output), with the driver's CURRENT
// values. Standalone governors get the identity via withId() (adapters attach their own on open()).
import { bindConfirmation } from '../../../src/contracts/session.js';

export const SIM_OUTPUT = Object.freeze({ deviceId: 'sim-out', label: 'Sim output' });   // the sim adapter's neutral output (D-068)
const AT = '2026-12-24T00:00:00.000Z';

export function bound(topology, identity = SIM_OUTPUT) {
  const t = structuredClone(topology);
  for (const d of t.drivers ?? []) {
    if (d.protectionConfirmed === true) d.protectionConfirmed = bindConfirmation({ identity, driver: d, kind: 'protection', at: AT });
    if (d.peMaxConfirmed === true) d.peMaxConfirmed = bindConfirmation({ identity, driver: d, kind: 'power', at: AT });
  }
  return t;
}
export function withId(governor, identity = SIM_OUTPUT) { governor.attachOutputIdentity(() => identity); return governor; }

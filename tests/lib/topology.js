import { bindTopology } from './confirm.js';
import { withDriversDescribed } from '../../src/contracts/session.js';

// QE test topology (AD TG-1 §28: the governor only arms with a topology). Mirrors the owner's 2.1 rig on outputs 1–3:
// L/R full-range mains (lower edge = the 120 Hz sub crossover) and a sub (25 Hz protection HP). No mid/high driver, so no
// stimulus-HP minimum on any output: tests that are not about RT-1 keep their programs unchanged.
export function qeTopology() {
  return withDriversDescribed({   // BB-3 (AD §97/§108): a described QE fixture, PER DRIVER (a whole-topology marker is ignored)
    inputs: [{ id: 'in-L', name: 'L', refDriver: 'drv-l' }, { id: 'in-R', name: 'R', refDriver: 'drv-r' }],
    drivers: [
      { id: 'drv-l', name: 'L', out: 0, way: 'full', protectionHpHz: null, band: { low: 'xo-sub', high: null }, trimDb: 0, group: 'Mains' },
      { id: 'drv-r', name: 'R', out: 1, way: 'full', protectionHpHz: null, band: { low: 'xo-sub', high: null }, trimDb: 0, group: 'Mains' },
      { id: 'drv-sub', name: 'Sub', out: 2, way: 'sub', protectionHpHz: null, band: { low: 'hp-sub', high: 'xo-sub' }, trimDb: 0, group: 'Sub' },
    ],
    edges: [{ id: 'xo-sub', kind: 'crossover', fcHz: 120, type: 'lr', order: 4, phase: 'zero' },
            { id: 'hp-sub', kind: 'protect-hp', fcHz: 25, type: 'lr', order: 8, phase: 'zero' }],
    routes: [{ input: 'in-L', driver: 'drv-l', gainDb: 0 }, { input: 'in-R', driver: 'drv-r', gainDb: 0 },
             { input: 'in-L', driver: 'drv-sub', gainDb: 0 }, { input: 'in-R', driver: 'drv-sub', gainDb: 0 }],
    timingRefDriver: 'drv-l',
  }, { at: '2026-12-24T00:00:00.000Z', by: 'fixture' });
}

/** Arm a governor (or an adapter's governor) for device `key` with the QE topology. */
export function armQe(governor, key) { governor.arm(key, { topology: qeTopology() }); return governor; }

// QE owner-rig topology (AE engine-spec v1.50, rig-facts-from-mugge.md): 2 tops (CHN-50P, Xmax 3.5 mm; owner: tops only
// above 200 Hz → protection HP 100 Hz = XO/2, CONFIRMED) on outs 0/1 and a sub on out 2 (HP 22 Hz), XO 200 Hz. Every driver with a confirmed protectionHpHz gets
// a stimulus HP ≥ that value whatever its way (AE ruling), so the tops are never driven full band.
// IC-2/IC-4: pass `identity` (a.outputIdentity(), or QE_OUTPUT for a standalone governor) to get bound confirmations;
// without it the confirmations stay `true` (= UNconfirmed for the governor) for callers that add fields first and bind later.
export function ownerRigTopology({ topsConfirmed = true, identity = null } = {}) {
  const t = qeTopology();
  for (const d of t.drivers) {
    if (d.out === 0 || d.out === 1) { d.protectionHpHz = 100; d.protectionConfirmed = topsConfirmed; }
    if (d.out === 2) { d.protectionHpHz = 22; d.protectionConfirmed = true; }
  }
  t.edges = t.edges.map((e) => (e.id === 'xo-sub' ? { ...e, fcHz: 200 } : e.id === 'hp-sub' ? { ...e, fcHz: 22 } : e));
  return identity ? bindTopology(t, identity) : t;
}

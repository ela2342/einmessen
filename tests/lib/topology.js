// QE test topology (AD TG-1 §28: the governor only arms with a topology). Mirrors the owner's 2.1 rig on outputs 1–3:
// L/R full-range mains (lower edge = the 120 Hz sub crossover) and a sub (25 Hz protection HP). No mid/high driver, so no
// stimulus-HP minimum on any output: tests that are not about RT-1 keep their programs unchanged.
export function qeTopology() {
  return {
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
  };
}

/** Arm a governor (or an adapter's governor) for device `key` with the QE topology. */
export function armQe(governor, key) { governor.arm(key, { topology: qeTopology() }); return governor; }

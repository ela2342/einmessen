// Test fixture: the classic 2.1 channel map. New sessions start with NO routing (UX P0-1); tests that need a rig pass this.
export const LRSUB = Object.freeze([
  { out: 0, role: 'L', kind: 'main', name: 'L', group: 'Mains', chainGainDb: null, trimDb: 0 },
  { out: 1, role: 'R', kind: 'main', name: 'R', group: 'Mains', chainGainDb: null, trimDb: 0 },
  { out: 2, role: 'Sub', kind: 'sub', name: 'Sub', group: 'Sub', chainGainDb: null, trimDb: 0 },
]);

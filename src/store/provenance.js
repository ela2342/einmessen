// Provenance of every export (architecture §6): the generator block in meta.json and session.json, and its README line.
// Pure, no imports (export-filters.js and codec.js both use it).

/**
 * Architecture §6 "Provenance of every export": who made this file, with which method versions. measurements: full records
 * or store summaries (engineVersion / analysis.engineVersion, plan.stimulusVersion). designs: one design (meta.json) or
 * several (session file: designVersion = the single common one or null, designVersions = the distinct list).
 */
/** designs: several → designVersion null + designVersions[] (architect: the same shape in the session file). */
export function generatorBlock({ appVersion = null, gitCommit = null, gitDirty = null, designs = [], measurements = [] } = {}) {
  const distinct = (xs) => [...new Set(xs.filter((x) => x !== null && x !== undefined))].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  const dv = distinct(designs.map((d) => d?.result?.designVersion ?? null));
  return { app: 'einmessen', appVersion: appVersion ?? null, gitCommit: gitCommit ?? null, gitDirty: gitCommit ? (gitDirty ?? null) : null,
    designVersion: dv.length === 1 ? dv[0] : null, ...(designs.length > 1 ? { designVersions: dv } : {}),
    engineVersions: distinct(measurements.map((m) => m?.engineVersion ?? m?.analysis?.engineVersion ?? null)),
    stimulusVersions: distinct(measurements.map((m) => m?.plan?.stimulusVersion ?? null)) };
}

/** The generator block in plain words (README). */
export function generatorText(g) {
  const list = (xs) => (xs && xs.length ? xs.join(', ') : 'unknown');
  return `Made with einmessen ${g.appVersion ?? '(version unknown)'}${g.gitCommit ? `, code version ${g.gitCommit}${g.gitDirty ? ' (with uncommitted changes)' : ''}` : ''}; design method ${g.designVersion ?? (g.designVersions ? list(g.designVersions) : 'unknown')}; measurement engine ${list(g.engineVersions)}; test signal version ${list(g.stimulusVersions)}.`;
}


// Design contracts (architecture v1.0 §4.2/§4.3): DesignParams + DesignResult typedefs and structural validators.
// Default VALUES live only in src/design/presets.json (worker-design, AE-owned content); this file checks shape and
// ranges, it defines no defaults. Extra keys inside sections are tolerated (the design may add explicit parameters).

import { SAMPLE_RATES, SCHEMA_VERSIONS, CHANNEL_KINDS } from './constants.js';
import { Checker } from './validate.js';

export const DESIGN_PRESETS = Object.freeze(['dj', 'dj-lowlatency', 'live', 'custom']);

/** Design warning/error codes with a contract meaning (architecture §11.2, design-spec F-89); texts live in the UI. */
export const DESIGN_CODES = Object.freeze({
  // F-81b (worker-design, D-058): the exported filter passes below a driver's protection limit
  'music-unprotected': 'warning: a driver with protectionHpHz has an exported filter that passes below it (band.low missing or fc < protectionHpHz)',
  'alignment-manual': 'warning: a driver uses the user-set delay/polarity instead of the scan (F-89)',
  'alignment-low-snr': 'warning: SNR_β (1/12 oct) < 20 dB over > 25 % of the alignment band',
  'alignment-band-empty': 'error: < ½ octave of the alignment band above the valid band and no manual entry',
  // D-047 (AE spec v1.29, worker-design): unverified takes
  'design-uses-unverified-take': 'warning: a design input take is unverified (slip freedom not provable) and used by explicit override',
  // no longer produced (the per-take override is deleted; unverified takes are no longer excluded); kept so stored designs stay readable
  'unverified-takes-excluded': 'warning (no longer produced): unverified takes were excluded from the design',
  'override-unknown-measurement': 'warning (no longer produced): measurementOverrides named a measurement that is not a design input',
  'no-usable-take': 'error: no usable (verified or explicitly allowed) take for a required position/driver; also when all takes are invalid',
  // worker-design 2026-12-24: invalid takes and the phase correction without a low driver
  'invalid-takes-excluded': "warning: takes with status ≠ 'ok' were left out of the design",
  'phase-correction-not-applicable': 'info: no low driver, so no all-pass phase correction (replaces ap-validation-failed for no-low-driver)',
  // a note code (PredictResult/VerifyComparison notes[].code): a take referenced there is invalid (status ≠ 'ok')
  // architect §11.2 (worker-design): level.excludeFromTarget names an id that is not a driver of the topology
  'exclude-unknown-driver': 'warning: level.excludeFromTarget names an id that is not a driver (ignored)',
  'take-invalid': "note: a take used for the prediction/verification has status ≠ 'ok'",
  // D-065 (worker-design): no speaker setup → each output is one full-range channel
  'full-range-default': 'info: no speaker setup; every output is corrected as one full-range channel (no crossover, alignment or protection)',
  // D-064 (architecture §16.3): design input takes were taken/accepted under an operator override
  'design-input-overridden': 'warning: input takes carry operator overrides (DesignResult.inputOverrides); their data may be wrong',
  // F-87a (design-spec v1.37): a make-up proposal above +12 dB is not proposed (makeupDb null)
  'makeup-implausible': 'warning: the outputs\' levels differ too much to propose a make-up gain (> +12 dB); makeupDb is null',
});
const PHASES = ['zero', 'minimum'];

/** @typedef {Object} DesignParams  see architecture §4.2 (all fields explicit). */
/** @typedef {Object} DesignResult  see architecture §4.3. */

export function validateDesignParams(p) {
  const c = new Checker();
  if (!c.obj(p, 'params')) return c.result();
  c.num(p.schemaVersion, 'schemaVersion', { min: SCHEMA_VERSIONS.designParams, max: SCHEMA_VERSIONS.designParams });
  c.oneOf(p.preset, DESIGN_PRESETS, 'preset');
  c.str(p.name, 'name');
  if (c.arr(p.measurementIds, 'measurementIds')) p.measurementIds.forEach((id, i) => c.str(id, `measurementIds[${i}]`));
  // D-047: per-take override { [measurementId (global)]: { useUnverified: boolean } } — no longer written (the override is
  // deleted); still validated when present so stored params stay readable
  if (p.measurementOverrides !== undefined && p.measurementOverrides !== null && c.obj(p.measurementOverrides, 'measurementOverrides'))
    for (const [id, v] of Object.entries(p.measurementOverrides)) {
      if (!id) c.fail('measurementOverrides', 'empty measurement id');
      if (c.obj(v, `measurementOverrides.${id}`)) { c.bool(v.useUnverified, `measurementOverrides.${id}.useUnverified`);
        for (const k of Object.keys(v)) if (k !== 'useUnverified') c.fail(`measurementOverrides.${id}.${k}`, 'unknown field'); }
    }
  // BUG-081 / D-065 (architecture §4.2): the rig fields are optional (presets carry none; without a topology the design
  // builds one full-range channel per output) and checked only when present (stored legacy params)
  if (p.channels !== undefined && p.channels !== null && c.arr(p.channels, 'channels')) {
    p.channels.forEach((ch, i) => {
      if (!c.obj(ch, `channels[${i}]`)) return;
      c.num(ch.out, `channels[${i}].out`, { int: true, min: 0 });
      c.str(ch.role, `channels[${i}].role`);
      c.oneOf(ch.kind, CHANNEL_KINDS, `channels[${i}].kind`);
    });
    if (!p.channels.some((ch) => ch?.kind === 'main')) c.fail('channels', 'at least one main');
  }
  if (c.obj(p.fft, 'fft') && !(Number.isInteger(p.fft.n) && p.fft.n >= 1024 && (p.fft.n & (p.fft.n - 1)) === 0)) c.fail('fft.n', 'power of two ≥ 1024');
  if (c.obj(p.grid, 'grid')) { c.num(p.grid.fminHz, 'grid.fminHz', { min: 0 }); c.num(p.grid.fmaxHz, 'grid.fmaxHz', { min: 0 }); c.num(p.grid.ppo, 'grid.ppo', { min: 1 }); }
  if (c.obj(p.irWindow, 'irWindow')) for (const k of ['startS', 'fadeInS', 'fadeOutStartS', 'endS']) c.num(p.irWindow[k], `irWindow.${k}`);
  c.str(p.micCalId, 'micCalId', { nullable: true });
  c.bool(p.allowUncalibrated, 'allowUncalibrated');
  if (c.obj(p.weighting, 'weighting')) {
    c.obj(p.weighting.positions, 'weighting.positions');
    if (c.obj(p.weighting.bass, 'weighting.bass')) { c.bool(p.weighting.bass.enabled, 'weighting.bass.enabled'); c.obj(p.weighting.bass.positions, 'weighting.bass.positions'); }
  }
  if (c.obj(p.smoothing, 'smoothing')) { c.arr(p.smoothing.breakpointsHz, 'smoothing.breakpointsHz'); c.arr(p.smoothing.widthsOct, 'smoothing.widthsOct'); }
  c.obj(p.target, 'target');
  // bandsHz maps { kind | driverId: [lo, hi] } (F-81): every entry is a range, refused here rather than deep in the design
  const bandMap = (m, q) => { if (c.obj(m, q)) for (const [k, v] of Object.entries(m)) c.range(v, `${q}.${k}`); };
  if (c.obj(p.level, 'level')) {
    c.num(p.level.percentile, 'level.percentile', { min: 0, max: 100 });
    if (p.level.bandsHz !== undefined) bandMap(p.level.bandsHz, 'level.bandsHz');
    // architect §11.2 (worker-design): optional, default []; session-scoped driver ids left out of the level target.
    // Unknown ids are the design's 'exclude-unknown-driver' warning (the contract has no topology to check them against).
    if (p.level.excludeFromTarget !== undefined && c.arr(p.level.excludeFromTarget, 'level.excludeFromTarget')) {
      p.level.excludeFromTarget.forEach((id, i) => c.str(id, `level.excludeFromTarget[${i}]`));
      if (new Set(p.level.excludeFromTarget).size !== p.level.excludeFromTarget.length) c.fail('level.excludeFromTarget', 'duplicate driver id');
    }
  }
  if (c.obj(p.correction, 'correction')) { bandMap(p.correction.bandsHz, 'correction.bandsHz'); c.oneOf(p.correction.phase, ['minimum', 'zero', 'linear'], 'correction.phase'); }
  if (c.obj(p.crossover, 'crossover')) { if (p.crossover.fcHz !== undefined) c.num(p.crossover.fcHz, 'crossover.fcHz', { min: 0 });
    if (p.crossover.order !== undefined) c.num(p.crossover.order, 'crossover.order', { int: true, min: 1 }); c.oneOf(p.crossover.phase, PHASES, 'crossover.phase'); }
  if (c.obj(p.subHighpass, 'subHighpass')) { if (p.subHighpass.fcHz !== undefined) c.num(p.subHighpass.fcHz, 'subHighpass.fcHz', { min: 0 });
    if (p.subHighpass.order !== undefined) c.num(p.subHighpass.order, 'subHighpass.order', { int: true, min: 1 }); c.oneOf(p.subHighpass.phase, PHASES, 'subHighpass.phase'); }
  if (c.obj(p.phaseCorrection, 'phaseCorrection')) {
    c.bool(p.phaseCorrection.enabled, 'phaseCorrection.enabled');
    c.oneOf(p.phaseCorrection.modelSource, ['self', 'override'], 'phaseCorrection.modelSource');
    const mo = p.phaseCorrection.modelOverride;
    if (mo !== null) { if (c.obj(mo, 'phaseCorrection.modelOverride')) { c.typed(mo.f, 'phaseCorrection.modelOverride.f'); c.typed(mo.db, 'phaseCorrection.modelOverride.db'); } }
    if (p.phaseCorrection.modelSource === 'override' && !mo) c.fail('phaseCorrection.modelOverride', "required when modelSource is 'override'");
  }
  if (c.obj(p.alignment, 'alignment')) {
    if (p.alignment.bandHz !== undefined) c.range(p.alignment.bandHz, 'alignment.bandHz');   // legacy only (now [0.45, 2]·fc of the edge)
    c.range(p.alignment.delayRangeMs, 'alignment.delayRangeMs'); c.oneOf(p.alignment.polarity, ['scan', 'normal', 'inverted'], 'alignment.polarity');
    // F-89 manual alignment: { [driverId | legacy role]: { delaySamples: int, polarity: 1 | −1 } }, default {}
    if (p.alignment.manual !== undefined && c.obj(p.alignment.manual, 'alignment.manual'))
      for (const [k, v] of Object.entries(p.alignment.manual)) {
        if (!c.obj(v, `alignment.manual.${k}`)) continue;
        c.num(v.delaySamples, `alignment.manual.${k}.delaySamples`, { int: true });
        if (v.polarity !== 1 && v.polarity !== -1) c.fail(`alignment.manual.${k}.polarity`, 'must be 1 or −1');
      }
  }
  if (c.obj(p.fir, 'fir')) for (const k of ['preS', 'postS', 'fadeInS', 'fadeOutS']) c.num(p.fir[k], `fir.${k}`, { min: 0 });
  if (c.obj(p.checks, 'checks')) { c.range(p.checks.errorBandHz, 'checks.errorBandHz'); c.arr(p.checks.gainBandHz, 'checks.gainBandHz'); }
  if (c.obj(p.makeup, 'makeup')) c.range(p.makeup.bandHz, 'makeup.bandHz');
  return c.result();
}

const roleMap = (c, v, path, check) => { if (c.obj(v, path)) for (const [k, x] of Object.entries(v)) check(x, `${path}.${k}`); };

export function validateDesignResult(r) {
  const c = new Checker();
  if (!c.obj(r, 'result')) return c.result();
  c.num(r.schemaVersion, 'schemaVersion', { min: SCHEMA_VERSIONS.designResult, max: SCHEMA_VERSIONS.designResult });
  c.str(r.designVersion, 'designVersion');
  const pv = validateDesignParams(r.params);
  pv.errors.forEach((e) => c.fail('params', e));
  if (c.arr(r.positions, 'positions')) r.positions.forEach((p, i) => c.str(p, `positions[${i}]`));
  if (r.micCal !== null && c.obj(r.micCal, 'micCal')) { c.str(r.micCal.id, 'micCal.id'); c.str(r.micCal.sha256, 'micCal.sha256'); }
  if (r.micCal === null && r.params && r.params.allowUncalibrated !== true) c.fail('micCal', 'null requires params.allowUncalibrated = true');
  // D-064 (architecture §16.3): the operator overrides active when the design was requested; absent in older results
  const isoTime = (v, path) => { if (c.str(v, path) && !Number.isFinite(Date.parse(v))) c.fail(path, `expected an ISO time, got ${JSON.stringify(v)}`); };
  if (r.overrides !== undefined && c.arr(r.overrides, 'overrides')) r.overrides.forEach((o, i) => {
    if (!c.obj(o, `overrides[${i}]`)) return;
    c.str(o.rule, `overrides[${i}].rule`); c.str(o.kind, `overrides[${i}].kind`); isoTime(o.grantedAt, `overrides[${i}].grantedAt`);
  });
  // D-064: the overrides recorded on the design's input takes (analysis.overrides), per take; absent in older results
  if (r.inputOverrides !== undefined && c.arr(r.inputOverrides, 'inputOverrides')) r.inputOverrides.forEach((o, i) => {
    if (!c.obj(o, `inputOverrides[${i}]`)) return;
    c.str(o.measurementId, `inputOverrides[${i}].measurementId`);
    c.str(o.rule, `inputOverrides[${i}].rule`); c.str(o.kind, `inputOverrides[${i}].kind`); isoTime(o.grantedAt, `inputOverrides[${i}].grantedAt`);
  });
  let nGrid;
  if (c.obj(r.grid, 'grid') && c.f32(r.grid.f, 'grid.f')) nGrid = r.grid.f.length;
  if (c.arr(r.filters, 'filters')) r.filters.forEach((f, i) => {
    const q = `filters[${i}]`;
    if (!c.obj(f, q)) return;
    c.num(f.out, `${q}.out`, { int: true, min: 0 }); c.str(f.role, `${q}.role`);
    c.f32(f.taps, `${q}.taps`);
    c.oneOf(f.sampleRate, SAMPLE_RATES, `${q}.sampleRate`);
    c.num(f.preDelaySamples, `${q}.preDelaySamples`, { int: true, min: 0 });
    if (f.extraDelaySamples !== undefined) c.num(f.extraDelaySamples, `${q}.extraDelaySamples`, { int: true, min: 0 });
    if (f.taps instanceof Float32Array) c.num(f.lengthSamples, `${q}.lengthSamples`, { min: f.taps.length, max: f.taps.length });
  });
  roleMap(c, r.latencyMs, 'latencyMs', (v, p) => c.num(v, p, { min: 0 }));
  c.num(r.latencyMaxMs, 'latencyMaxMs', { min: 0 });
  // alignment: null when the design has no aligned pair (team-lead (c))
  if (r.alignment !== null && c.obj(r.alignment, 'alignment')) {
    c.num(r.alignment.subDelaySamples, 'alignment.subDelaySamples', { int: true, nullable: true });
    if (r.alignment.polarity !== null && r.alignment.polarity !== 1 && r.alignment.polarity !== -1) c.fail('alignment.polarity', '1, −1 or null');
  }
  if (c.obj(r.checks, 'checks')) {
    c.bool(r.checks.cutOnlyPass, 'checks.cutOnlyPass');
    c.num(r.checks.cutOnlyTrimDb, 'checks.cutOnlyTrimDb', { max: 0 });
    roleMap(c, r.checks.maxGainDb, 'checks.maxGainDb', (v, p) => c.num(v, p));
    if (r.checks.cutOnlyPass === true && r.checks.maxGainDb && Object.values(r.checks.maxGainDb).some((v) => v > 0))
      c.fail('checks.cutOnlyPass', 'true although a maxGainDb > 0 (D-002)');
    if (r.checks.cutOnlyPass === true && r.checks.maxGainDbFloat32 && Object.values(r.checks.maxGainDbFloat32).some((v) => v > 0))
      c.fail('checks.cutOnlyPass', 'true although a maxGainDbFloat32 > 0 (D-002)');
  }
  c.num(r.makeupDb, 'makeupDb', { nullable: true });
  // architect §11.2: level.excludedFromTarget [driverId…], present only when non-empty
  if (r.level !== undefined && c.obj(r.level, 'level') && r.level.excludedFromTarget !== undefined && c.arr(r.level.excludedFromTarget, 'level.excludedFromTarget')) {
    if (!r.level.excludedFromTarget.length) c.fail('level.excludedFromTarget', 'present only when non-empty');
    r.level.excludedFromTarget.forEach((id, i) => c.str(id, `level.excludedFromTarget[${i}]`));
  }
  // E-03b (architecture §11.2): lower valid edge per driver / legacy role, Hz or null
  if (c.obj(r.validFromHz, 'validFromHz')) for (const [k, v] of Object.entries(r.validFromHz)) c.num(v, `validFromHz.${k}`, { min: 0, nullable: true });
  if (r.curves !== null && c.obj(r.curves, 'curves') && nGrid !== undefined) {
    const walk = (v, path) => {
      if (v === null) return;
      // an empty rolloffModel = no roll-off model (the D-065 full-range design; team-lead (c)); every other curve is on the grid
      if (ArrayBuffer.isView(v)) { if (v.length === 0 && /(^|\.)rolloffModel$/.test(path)) { c.f32(v, path); return; } c.f32(v, path, { length: nGrid }); return; }
      if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(r.curves, 'curves');
  }
  if (c.arr(r.warnings, 'warnings')) r.warnings.forEach((w, i) => c.str(w, `warnings[${i}]`));
  // D-047: { used: [{ measurementId, positionId, reasons: string[] }], excluded: [same] } (always written by the design; optional for older results)
  if (r.unverifiedTakes !== undefined && c.obj(r.unverifiedTakes, 'unverifiedTakes'))
    for (const k of ['used', 'excluded']) if (c.arr(r.unverifiedTakes[k], `unverifiedTakes.${k}`)) r.unverifiedTakes[k].forEach((t, i) => {
      const q = `unverifiedTakes.${k}[${i}]`;
      if (!c.obj(t, q)) return;
      c.str(t.measurementId, `${q}.measurementId`); c.str(t.positionId, `${q}.positionId`, { nullable: true });
      if (c.arr(t.reasons, `${q}.reasons`)) t.reasons.forEach((x, j) => c.str(x, `${q}.reasons[${j}]`));
    });
  if ('_internal' in r) c.fail('_internal', 'CPython-internal output must never reach JS');
  // optional, TRANSIENT (store strips it before persistence/export): the only place Uint8Array is allowed
  if (r.diagnostics !== undefined && r.diagnostics !== null && c.obj(r.diagnostics, 'diagnostics')) {
    const ok = (v) => typeof v === 'number' || typeof v === 'string' || v instanceof Uint8Array || v instanceof Float32Array || v instanceof Float64Array;
    const walk = (v, path, depth) => {
      if (ok(v)) return;
      if (depth < 2 && v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v)) { for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, depth + 1); return; }
      c.fail(path, 'diagnostics values: number, string, Uint8Array/Float32Array/Float64Array or maps of those');
    };
    for (const [k, x] of Object.entries(r.diagnostics)) walk(x, `diagnostics.${k}`, 1);
    const d = r.diagnostics;
    if (d.tapsFloat64Sha256 !== undefined) roleMap(c, d.tapsFloat64Sha256, 'diagnostics.tapsFloat64Sha256', (v, p) => { if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) c.fail(p, 'hex SHA-256'); });
    if (d.makeupRawDb !== undefined) c.num(d.makeupRawDb, 'diagnostics.makeupRawDb');
  }
  return c.result();
}

/**
 * PredictResult (US-012 "verified vs predicted", architecture §13.5). Curves are CALIBRATED like DesignResult curves
 * (series source 'design', never applyCal, A21).
 * { schemaVersion: 1, source: 'position'|'average', positionId, measurementId|null, designVersion, grid: { f },
 *   inputs: { [key]: { magDb6, magDb3 } }, drivers: { [key]: { magDb3 } } | null, timing: object | null,
 *   micCal: { id, sha256, orientation } | null, notes: [{ code, text }] }
 */
export function validatePredictResult(r) {
  const c = new Checker();
  if (!c.obj(r, 'predict')) return c.result();
  c.num(r.schemaVersion, 'schemaVersion', { min: 1, max: 1 });
  c.oneOf(r.source, ['position', 'average'], 'source');
  c.str(r.positionId, 'positionId');
  c.str(r.measurementId, 'measurementId', { nullable: true });
  c.str(r.designVersion, 'designVersion');
  let n;
  if (c.obj(r.grid, 'grid') && c.f32(r.grid.f, 'grid.f')) n = r.grid.f.length;
  const curves = (obj, path, keys) => {
    if (!c.obj(obj, path)) return;
    if (!Object.keys(obj).length) c.fail(path, 'at least one entry');
    for (const [k, v] of Object.entries(obj)) if (c.obj(v, `${path}.${k}`)) for (const key of keys) c.f32(v[key], `${path}.${k}.${key}`, n !== undefined ? { length: n } : {});
  };
  curves(r.inputs, 'inputs', ['magDb6', 'magDb3']);
  if (r.drivers !== null) curves(r.drivers, 'drivers', ['magDb3']);
  // timing per input: { [inputId]: { tPeakS, edges: [{ edge, fcHz, gdXoMinusRefMs }] } } (informational)
  if (r.timing !== null && c.obj(r.timing, 'timing')) for (const [k, t] of Object.entries(r.timing)) {
    if (!c.obj(t, `timing.${k}`)) continue;
    c.num(t.tPeakS, `timing.${k}.tPeakS`);
    if (c.arr(t.edges, `timing.${k}.edges`)) t.edges.forEach((e, i) => { const q = `timing.${k}.edges[${i}]`;
      if (c.obj(e, q)) { c.str(e.edge, `${q}.edge`); c.num(e.fcHz, `${q}.fcHz`, { min: 0 }); c.num(e.gdXoMinusRefMs, `${q}.gdXoMinusRefMs`); } });
  }
  if (r.source === 'average') {
    if (r.drivers !== null) c.fail('drivers', "must be null for source 'average'");
    if (r.timing !== null) c.fail('timing', "must be null for source 'average'");
  }
  if (r.micCal !== null && c.obj(r.micCal, 'micCal')) {
    c.str(r.micCal.id, 'micCal.id');
    if (typeof r.micCal.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.micCal.sha256)) c.fail('micCal.sha256', 'lowercase hex SHA-256');
    if (r.micCal.orientation !== 0 && r.micCal.orientation !== 90) c.fail('micCal.orientation', 'must be 0 or 90');
  }
  if (c.arr(r.notes, 'notes')) r.notes.forEach((x, i) => { if (c.obj(x, `notes[${i}]`)) { c.str(x.code, `notes[${i}].code`); c.str(x.text, `notes[${i}].text`); } });
  return c.result();
}

/** PredictionMask (US-024 live monitor; the static half of compareVerify, design-spec F-111). */
const MASK_REASON = /^(design-dip:.+|position-null|stimulus-hp:.+)$/;
export function validatePredictionMask(r) {
  const c = new Checker();
  if (!c.obj(r, 'predictionMask')) return c.result();
  c.num(r.schemaVersion, 'schemaVersion', { min: 1, max: 1 });
  c.str(r.designVersion, 'designVersion');
  c.str(r.positionId, 'positionId', { nullable: true });
  c.str(r.measurementId, 'measurementId', { nullable: true });
  c.bool(r.atMeasuredPosition, 'atMeasuredPosition');
  if (r.atMeasuredPosition === true && (r.positionId === null || r.measurementId === null)) c.fail('atMeasuredPosition', 'true needs positionId and measurementId');
  if (r.atMeasuredPosition === false && r.measurementId !== null) c.fail('measurementId', 'must be null when not at a measured position');
  let n;
  if (c.obj(r.grid, 'grid') && c.f32(r.grid.f, 'grid.f')) n = r.grid.f.length;
  const entry = (e, q) => {
    if (!c.obj(e, q)) return;
    if (c.range(e.bandHz, `${q}.bandHz`) === false) return;
    c.f32(e.predictedDb, `${q}.predictedDb`, n !== undefined ? { length: n } : {});
    if (c.arr(e.excluded, `${q}.excluded`)) e.excluded.forEach((x, i) => {
      const p = `${q}.excluded[${i}]`;
      if (!c.obj(x, p)) return;
      c.num(x.loHz, `${p}.loHz`, { min: 0 }); c.num(x.hiHz, `${p}.hiHz`, { min: 0 });
      if (typeof x.loHz === 'number' && typeof x.hiHz === 'number' && x.loHz > x.hiHz) c.fail(p, 'loHz > hiHz');
      if (typeof x.reason !== 'string' || !MASK_REASON.test(x.reason)) c.fail(`${p}.reason`, `expected design-dip:<driver> | position-null | stimulus-hp:<driver>, got ${JSON.stringify(x.reason)}`);
    });
  };
  entry(r.average, 'average');
  // E-96: the band the live STATUS uses (200 Hz–… against the predicted average; = bandHz at a measured position)
  if (r.average && c.range(r.average.statusBandHz, 'average.statusBandHz') !== false && Array.isArray(r.average.bandHz)) {
    const [s0, s1] = r.average.statusBandHz, [b0, b1] = r.average.bandHz;
    if (s0 < b0 || s1 > b1) c.fail('average.statusBandHz', 'must lie inside average.bandHz');
    if (r.atMeasuredPosition === true && (s0 !== b0 || s1 !== b1)) c.fail('average.statusBandHz', 'equals bandHz at a measured position');
  }
  if (c.obj(r.inputs, 'inputs')) {
    if (!Object.keys(r.inputs).length) c.fail('inputs', 'at least one entry');
    for (const [k, v] of Object.entries(r.inputs)) entry(v, `inputs.${k}`);
  }
  if (c.arr(r.notes, 'notes')) r.notes.forEach((x, i) => { if (c.obj(x, `notes[${i}]`)) { c.str(x.code, `notes[${i}].code`); c.str(x.text, `notes[${i}].text`); } });
  return c.result();
}

/**
 * VerifyComparison (US-012, architecture §13.5): computed in Python only (compareVerify). Curves on the design grid.
 */
export function validateVerifyComparison(r) {
  const c = new Checker();
  if (!c.obj(r, 'verify')) return c.result();
  c.num(r.schemaVersion, 'schemaVersion', { min: 1, max: 1 });
  c.str(r.positionId, 'positionId'); c.str(r.verifyMeasurementId, 'verifyMeasurementId');
  c.str(r.designMeasurementId, 'designMeasurementId', { nullable: true });
  c.oneOf(r.source, ['position', 'average'], 'source');
  let n;
  if (c.obj(r.grid, 'grid') && c.f32(r.grid.f, 'grid.f')) n = r.grid.f.length;
  if (c.obj(r.inputs, 'inputs')) {
    if (!Object.keys(r.inputs).length) c.fail('inputs', 'at least one entry');
    for (const [k, v] of Object.entries(r.inputs)) {
      const q = `inputs.${k}`;
      if (!c.obj(v, q)) continue;
      c.range(v.bandHz, `${q}.bandHz`);
      c.num(v.levelOffsetDb, `${q}.levelOffsetDb`);
      for (const key of ['verifiedDb3', 'predictedDb3', 'deviationDb3', 'used']) c.f32(v[key], `${q}.${key}`, n !== undefined ? { length: n } : {});
      if (v.used instanceof Float32Array && v.used.some((x) => x !== 0 && x !== 1)) c.fail(`${q}.used`, 'values must be 0 or 1');
      if (c.arr(v.excluded, `${q}.excluded`)) v.excluded.forEach((e, i) => { const p = `${q}.excluded[${i}]`;
        if (!c.obj(e, p)) return;
        c.num(e.loHz, `${p}.loHz`, { min: 0 }); c.num(e.hiHz, `${p}.hiHz`, { min: 0 });
        if (!(typeof e.reason === 'string' && /^(design-dip:.+|position-null|low-snr)$/.test(e.reason))) c.fail(`${p}.reason`, "design-dip:<driverId> | position-null | low-snr");
      });
      c.num(v.maxAbsDeviationDb, `${q}.maxAbsDeviationDb`, { min: 0 }); c.num(v.toleranceDb, `${q}.toleranceDb`, { min: 0 }); c.bool(v.pass, `${q}.pass`);
      if (c.arr(v.timing, `${q}.timing`)) v.timing.forEach((t, i) => { const p = `${q}.timing[${i}]`;
        if (!c.obj(t, p)) return;
        c.str(t.edge, `${p}.edge`); c.num(t.fcHz, `${p}.fcHz`, { min: 0 }); c.num(t.deltaGdMs, `${p}.deltaGdMs`); c.num(t.toleranceMs, `${p}.toleranceMs`, { min: 0 });
        for (const b of ['withinTolerance', 'polarityOk', 'informational']) c.bool(t[b], `${p}.${b}`);
        if (t.polarity !== 1 && t.polarity !== -1 && t.polarity !== null) c.fail(`${p}.polarity`, '1, −1 or null (polarity-inconclusive, F-112b)');
        c.num(t.polarityCorrelation, `${p}.polarityCorrelation`, { min: -1, max: 1 });
        c.range(t.referenceHz, `${p}.referenceHz`);                     // high-side reference band (design-spec F-112a)
      });
    }
  }
  if (r.micCal !== null && c.obj(r.micCal, 'micCal')) { c.str(r.micCal.id, 'micCal.id'); if (typeof r.micCal.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.micCal.sha256)) c.fail('micCal.sha256', 'lowercase hex SHA-256'); }
  if (c.arr(r.notes, 'notes')) r.notes.forEach((x, i) => { if (c.obj(x, `notes[${i}]`)) { c.str(x.code, `notes[${i}].code`); c.str(x.text, `notes[${i}].text`); } });
  return c.result();
}

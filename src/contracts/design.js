// Design contracts (architecture v1.0 §4.2/§4.3): DesignParams + DesignResult typedefs and structural validators.
// Default VALUES live only in src/design/presets.json (worker-design, AE-owned content); this file checks shape and
// ranges, it defines no defaults. Extra keys inside sections are tolerated (the design may add explicit parameters).

import { SAMPLE_RATE, SCHEMA_VERSIONS, CHANNEL_KINDS } from './constants.js';
import { Checker } from './validate.js';

export const DESIGN_PRESETS = Object.freeze(['dj', 'dj-lowlatency', 'live', 'custom']);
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
  if (c.arr(p.channels, 'channels')) {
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
  if (c.obj(p.level, 'level')) c.num(p.level.percentile, 'level.percentile', { min: 0, max: 100 });
  if (c.obj(p.correction, 'correction')) { c.obj(p.correction.bandsHz, 'correction.bandsHz'); c.oneOf(p.correction.phase, ['minimum', 'zero', 'linear'], 'correction.phase'); }
  if (c.obj(p.crossover, 'crossover')) { c.num(p.crossover.fcHz, 'crossover.fcHz', { min: 0 }); c.oneOf(p.crossover.phase, PHASES, 'crossover.phase'); }
  if (c.obj(p.subHighpass, 'subHighpass')) { c.num(p.subHighpass.fcHz, 'subHighpass.fcHz', { min: 0 }); c.oneOf(p.subHighpass.phase, PHASES, 'subHighpass.phase'); }
  if (c.obj(p.phaseCorrection, 'phaseCorrection')) {
    c.bool(p.phaseCorrection.enabled, 'phaseCorrection.enabled');
    c.oneOf(p.phaseCorrection.modelSource, ['self', 'override'], 'phaseCorrection.modelSource');
    const mo = p.phaseCorrection.modelOverride;
    if (mo !== null) { if (c.obj(mo, 'phaseCorrection.modelOverride')) { c.typed(mo.f, 'phaseCorrection.modelOverride.f'); c.typed(mo.db, 'phaseCorrection.modelOverride.db'); } }
    if (p.phaseCorrection.modelSource === 'override' && !mo) c.fail('phaseCorrection.modelOverride', "required when modelSource is 'override'");
  }
  if (c.obj(p.alignment, 'alignment')) { c.range(p.alignment.bandHz, 'alignment.bandHz'); c.range(p.alignment.delayRangeMs, 'alignment.delayRangeMs'); c.oneOf(p.alignment.polarity, ['scan', 'normal', 'inverted'], 'alignment.polarity'); }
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
  let nGrid;
  if (c.obj(r.grid, 'grid') && c.f32(r.grid.f, 'grid.f')) nGrid = r.grid.f.length;
  if (c.arr(r.filters, 'filters')) r.filters.forEach((f, i) => {
    const q = `filters[${i}]`;
    if (!c.obj(f, q)) return;
    c.num(f.out, `${q}.out`, { int: true, min: 0 }); c.str(f.role, `${q}.role`);
    c.f32(f.taps, `${q}.taps`);
    c.num(f.sampleRate, `${q}.sampleRate`, { min: SAMPLE_RATE, max: SAMPLE_RATE });
    c.num(f.preDelaySamples, `${q}.preDelaySamples`, { int: true, min: 0 });
    if (f.extraDelaySamples !== undefined) c.num(f.extraDelaySamples, `${q}.extraDelaySamples`, { int: true, min: 0 });
    if (f.taps instanceof Float32Array) c.num(f.lengthSamples, `${q}.lengthSamples`, { min: f.taps.length, max: f.taps.length });
  });
  roleMap(c, r.latencyMs, 'latencyMs', (v, p) => c.num(v, p, { min: 0 }));
  c.num(r.latencyMaxMs, 'latencyMaxMs', { min: 0 });
  if (c.obj(r.alignment, 'alignment')) {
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
  if (r.curves !== null && c.obj(r.curves, 'curves') && nGrid !== undefined) {
    const walk = (v, path) => {
      if (v === null) return;
      if (ArrayBuffer.isView(v)) { c.f32(v, path, { length: nGrid }); return; }
      if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(r.curves, 'curves');
  }
  if (c.arr(r.warnings, 'warnings')) r.warnings.forEach((w, i) => c.str(w, `warnings[${i}]`));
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

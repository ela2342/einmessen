// Measurement contract (architecture v1.0 §3.2/§3.3, engine-spec §7). Typedefs, stable codes, validator.
// Invariants (D-016): measurement data is NEVER calibrated (no hRaw, no cal object, no calApplied flag); all time fields
// are float64 numbers on the measurement's own axis (einmessen: playback start = 0).

import { SAMPLE_RATES, PERIOD_SAMPLES_BY_RATE, SCHEMA_VERSIONS, CHANNEL_KINDS, MEASUREMENT_SOURCES, MEASUREMENT_STATUS, QUALITY_GRADES } from './constants.js';
import { Checker, isIsoDate } from './validate.js';

/**
 * @typedef {Object} MeasurementPlan
 * @property {44100|48000|96000} sampleRate     D-035
 * @property {1|2} stimulusVersion                 2 iff a channel has stimulusHpHz (E-03b)
 * @property {number} periodSamples                L: PERIOD_SAMPLES_BY_RATE[fs] or twice that
 * @property {number} hadamardOrder                 M (4 for 1–3 channels, 8 for 4–7)
 * @property {number[]} hadamardRows                row per channel, never 0 (M = 4: [1,2,3]; M = 8: [1,2,4,7,…])
 * @property {2} periodsPerSegment
 * @property {number} blocks                        B, 1–10
 * @property {[number, number]} stimulusBandHz      [16, 21000]
 * @property {[number, number]} validBandHz         [20, 20000]
 * @property {number} levelDbfsRms                  requested per channel (≤ active cap, never clamped)
 * @property {{out:number, role:string, kind:'main'|'sub', seed:number, row:number, trimDb?:number}[]} channels
 * @property {{out:number}} timingRef               a main channel of this plan
 * @property {number} tPrerollS
 * @property {number} tSuffixS
 * @property {number} tPostrollS
 * @property {number} tFadeS
 * @property {number} tPreS
 */

/**
 * @typedef {Object} ChannelResult
 * @property {number} out
 * @property {string} role
 * @property {'main'|'sub'} kind
 * @property {number|null} row
 * @property {Float32Array} ir                      RAW, length L for einmessen; ir[i] at t0S + i/fs
 * @property {number} t0S                           float64
 * @property {number} [validFromHz]                 lower valid edge: stimulusHpHz/1.5 (E-03b) or plan.validBandHz[0]
 * @property {Float32Array|null} sigma2Raw          σ² per bin 0…L/2 (one-block noise power of H̄), raw
 * @property {number} blocks                        B (0 for imports)
 * @property {'blocks'|'spare-row'|'ambient'|null} noiseSource
 * @property {Float32Array|null} ambientNoiseRaw    N_amb per bin 0…L/2 (E-39)
 * @property {number|null} tPeakS
 * @property {number|null} tOnsetS
 * @property {1|-1|null} polarity
 * @property {number|null} polarityConfidence
 * @property {Float32Array|null} lagPerBlockSamples   per-block lag; NaN = too little signal to time that block (E-37a v1.129)
 * @property {number|null} [lagSpreadSamples]      max − min over the timeable blocks; null = fewer than 2 (E-37a v1.129)
 * @property {{usefulBandHz:[number,number], q10Db:number, q50Db:number, coverage:number, irPeakToNoiseDb:number,
 *             grade:'good'|'ok'|'weak'|'unusable', arrival?:'found'|'no-signal', arrivalPeakToRmsDb?:number}|null} quality
 */

/**
 * @typedef {Object} Measurement
 * @property {1} schemaVersion
 * @property {string|null} id
 * @property {string|null} sessionId
 * @property {string|null} positionId
 * @property {string} createdAt                     ISO 8601
 * @property {'einmessen'|'rew-import'|'sim'} source
 * @property {'ok'|'invalid'|'aborted'} status
 * @property {44100|48000|96000} sampleRate
 * @property {MeasurementPlan|null} plan
 * @property {Object|null} analysis               { engineVersion, stimulus, dEnvSamples, dShiftSamples, ambientDbfs, peakDbfs,
 *                                                  driftPpm, residualDriftPpm, driftPerChannel, warnings, errors }
 * @property {Object|null} capture
 * @property {string|null} micCalId               cal that belongs to this run — NOT applied
 * @property {number|null} timeRefS               float64; null unless status 'ok'
 * @property {Float32Array|null} recording        raw capture, index 0 = r = −preroll (null when dropped, US-011)
 * @property {number} [take]                        1, 2, … per position (set by the store, US-011)
 * @property {boolean} [pinned]                     keep the raw recording of a superseded take (US-011)
 * @property {ChannelResult[]} channels
 */

/** Stable codes (errors make a run invalid/aborted; warnings don't). Text for tooltips lives in the UI (tips.js). */
export const MEASUREMENT_ERRORS = Object.freeze({
  'clock-discontinuity': 'E-26/E-26b: clock slip / dropout, or lag step between identical segments (mic moved); no repair',
  'capture-gap': 'E-17: gap or overlap in the capture stream (run aborted)',
  'capture-late': 'E-17 (D1): the capture start had passed when the audio thread received it (start too close to now; run aborted)',
  'no-signal': 'E-19 v1.27: No test signal found at the microphone: check the output routing, the mic and the input selection.',
  'latency-exceeds-postroll': 'E-21c: last analysed window ends after the recording (− 50 ms margin)',
  'arrival-before-window': 'E-20: analysis window would start before the recording',
  // audit set (owner: a warning never blocks, 2026-12-26): no longer produced (now the warning 'drift-uncertain'); kept so stored takes stay valid
  'no-valid-drift-channel': 'E-25 v1.28 (no longer produced): too much noise to determine the clock drift',
  'drift-not-determinable': 'E-23 (no longer produced): B = 1 and the channels disagree by > 0.5 ppm',
  'recording-too-short': 'recording shorter than the plan',
  'raw-input-not-confirmed': 'E-16: EC/NS/AGC not reported off',
  'aborted': 'E-14: stopped (STOP/Esc, hidden tab, device loss, gate trip, …); never analysed',
  'gate-tripped': 'output gate muted during the run (heartbeat lost)',
  'watchdog-tripped': 'E-14b: acoustic watchdog muted the output (mic peak ≥ −6 dBFS, RMS > −25 dBFS or > expected + 10 dB, mic lost/silent)',
  'internal': 'unexpected engine error',
  // E-94 v1.94/v1.95 (AE; AD §91) — audit set: the position watch never stops a run; no longer produced, kept for stored takes
  'position-much-louder': 'E-94 (no longer produced): a channel\'s coherent level at the mic was > +10 dB above the level check\'s prediction; the run was stopped',
  'position-watch-failed': 'E-94 (no longer produced): the coherent position check failed while the run was playing; the run was stopped',
  'checks-stalled': 'E-70e v1.114 (BUG-102): no completed level/position check within 2 check intervals (≈ 1 s) while the programme expected checks; latched stop, no resume (repeat the step)',
  'chain-changed-since-ladder': 'E-94 v1.94 (no longer produced: now the warning chain-louder-than-ladder; kept for stored takes): the chain got louder since the level check',
});

export const MEASUREMENT_WARNINGS = Object.freeze({
  'mic-resampled': 'E-16 (v1.9): mic rate ≠ context rate; the browser resampled it (warning only, drift correction handles the rest)',
  'drift-inconsistent': 'E-25: channel drifts differ by > 0.5 ppm',
  'drift-residual-high': 'E-28: residual drift > 0.02 ppm after 2 iterations',
  'slip-detection-unreliable': 'E-26: common lag noise σ > 0.1 samples',
  'arrival-ambiguous': 'E-34: second peak within ±5 ms and 1 dB',
  'arrival-outside-window': 'E-21a: arrival not within [T_pre/2, T_pre + 0.5 s] of the window',
  'decay-longer-than-window': 'E-21b: IR energy in the last 50 ms above −50 dB re peak',
  'channel-low-level': 'E-25: channel below ambient + 20 dB (not used for the drift)',
  'noise-from-ambient': 'E-39: B = 1 without spare row, noise from the pre-roll',
  'noise-from-spare-row': 'E-38: B = 1, noise from a spare Hadamard row',
  'low-mic-snr': 'E-19 v1.27: test signal less than 10 dB above the room noise over the first block (analysed; results noisier)',
  'block-lag-step': 'E-31: per-block lags jump after correction (possible slip in the last segment)',
  // engine-spec §14 / architecture §3.3a (v1.139): notes only — a take with them stays verified
  'clock-slip-repaired': 'E-104: a clock slip was found and repaired (the lag model took the step; the windows across it were left out)',
  'lag-unreliable': 'E-104: fewer than 80 % of the take\'s windows had a reliable lag (rho ≥ 0.5): the drift estimate rests on fewer windows',
  // E-94 position check (first window at the run level), info only
  'position-louder': 'E-94: this position is > 6 dB louder for a channel than where the level check ran (fine; re-run the level check if you moved much closer)',
  'position-quieter': 'E-94: this position is > 10 dB quieter for a channel than where the level check ran (lower margin; more blocks help)',
  'position-unverified': 'E-94: the position check could not judge a channel (test signal too weak at the mic)',
  'position-check-missing': 'E-94: the position check could not be completed for this take (a note; the take stays verified)',
  // audit set (owner, 2026-12-26: a warning never blocks): former errors, now notes on a valid take
  'input-clipping': 'E-18: an input sample reached ≥ 0.99 FS; the take is kept and flagged as clipped (analysis.peakDbfs, capture.peakDbfs)',
  'arrival-spread': 'E-21: channel arrivals differ by more than 0.5 s (analysed; check the routing and the latency)',
  'drift-uncertain': 'E-23/E-25: the clock drift could not be determined reliably (too noisy, or B = 1 with disagreeing channels); the best estimate is used',
  'chain-louder-than-ladder': 'E-94 v1.94: the run\'s coherent level is more than T above the level check\'s prediction for an output (analysis.chainCheck[out]); the chain may have got louder since the level check',
  'chain-quieter-than-ladder': 'E-94 v1.94: the run\'s coherent level is more than T below the level check\'s prediction (the chain got quieter, or the mic moved away)',
});

/** E-26c reasons for analysis.verification 'unverified'. */
// 'slip-detection-unreliable:*' (hotfix-slip) and 'position-check-missing' (audit set) are no longer produced (notes only);
// kept so stored takes stay valid
export const VERIFICATION_REASONS = Object.freeze(['slip-detection-unreliable:E-26', 'slip-detection-unreliable:E-26b', 'single-block', 'position-check-missing']);

export const MEASUREMENT_CODES = Object.freeze({ ...MEASUREMENT_ERRORS, ...MEASUREMENT_WARNINGS });

const FORBIDDEN_CHANNEL_KEYS = ['hRaw', 'calApplied', 'cal', 'irCal', 'hCal'];
const FORBIDDEN_TOP_KEYS = ['cal', 'calApplied'];

/** §3.3a: the measurement method of a plan; absent ⇒ 'hadamard' (every stored session). */
export const planMethod = (p) => (p?.method === undefined ? 'hadamard' : p.method);
const HADAMARD_ONLY_PLAN_KEYS = ['hadamardOrder', 'hadamardRows', 'periodsPerSegment', 'blocks', 'tSuffixS', 'tPostrollS'];

/** §3.3a: the plan of a continuous take (engine-spec §14, E-100/E-101). */
function validateContPlan(c, p, path) {
  c.oneOf(p.sampleRate, SAMPLE_RATES, `${path}.sampleRate`);
  c.num(p.stimulusVersion, `${path}.stimulusVersion`, { int: true, min: 1, max: 2 });
  for (const k of HADAMARD_ONLY_PLAN_KEYS) if (k in p) c.fail(`${path}.${k}`, "a Hadamard key in a 'cont' plan (field-invalid, §3.3a)");
  const C = Array.isArray(p.channels) ? p.channels.length : 0;
  if (!(Number.isInteger(p.periodSamples) && p.periodSamples >= 1024 && (p.periodSamples & (p.periodSamples - 1)) === 0)) c.fail(`${path}.periodSamples`, 'a power of two (E-101)');
  else if (C && SAMPLE_RATES.includes(p.sampleRate)) {                 // E-101: the smallest power of two with floor(L/C)/fs ≥ 0.9 s
    let L = 1024; while (Math.floor(L / C) / p.sampleRate < 0.9) L *= 2;
    if (p.periodSamples !== L) c.fail(`${path}.periodSamples`, `must be ${L} for ${C} output(s) at ${p.sampleRate} Hz (E-101)`);
    if (p.slotSamples !== Math.floor(p.periodSamples / C)) c.fail(`${path}.slotSamples`, 'must be floor(L / C) (E-101)');
  }
  c.num(p.seed, `${path}.seed`, { int: true });
  c.range(p.stimulusBandHz, `${path}.stimulusBandHz`);
  c.range(p.validBandHz, `${path}.validBandHz`);
  c.num(p.levelDbfsRms, `${path}.levelDbfsRms`, { max: -20 });
  if (c.arr(p.channels, `${path}.channels`)) {
    if (!p.channels.length) c.fail(`${path}.channels`, 'empty');
    const slots = new Set();
    p.channels.forEach((ch, i) => {
      const q = `${path}.channels[${i}]`;
      if (!c.obj(ch, q)) return;
      c.num(ch.out, `${q}.out`, { int: true, min: 0 });
      c.str(ch.role, `${q}.role`);
      c.oneOf(ch.kind, CHANNEL_KINDS, `${q}.kind`);
      c.num(ch.slot, `${q}.slot`, { int: true, min: 0, max: C - 1 });
      if (slots.has(ch.slot)) c.fail(`${q}.slot`, 'duplicate'); slots.add(ch.slot);
      for (const k of ['row', 'seed']) if (k in ch) c.fail(`${q}.${k}`, "a Hadamard key in a 'cont' plan (field-invalid, §3.3a)");
      if (ch.trimDb !== undefined) c.num(ch.trimDb, `${q}.trimDb`, { min: -40, max: 0 });
      if (ch.stimulusHpHz !== undefined && ch.stimulusHpHz !== null) c.num(ch.stimulusHpHz, `${q}.stimulusHpHz`, { min: 20, max: 10000 });
      if (ch.chainGainDb !== undefined) c.num(ch.chainGainDb, `${q}.chainGainDb`, { nullable: true });
    });
  }
  if (c.obj(p.timingRef, `${path}.timingRef`) && Array.isArray(p.channels)) {
    const ref = p.channels.find((ch) => ch.out === p.timingRef.out);
    if (!ref) c.fail(`${path}.timingRef`, 'not one of the channels');
    else if (ref.kind !== 'main') c.fail(`${path}.timingRef`, 'must be a main channel');
  }
  for (const k of ['tPrerollS', 'tPreS', 'tFadeS']) c.num(p[k], `${path}.${k}`, { min: 0 });
  if (p.kind !== undefined) c.oneOf(p.kind, ['design'], `${path}.kind`);
}

function validatePlan(c, p, path) {
  if (!c.obj(p, path)) return;
  if (p.method !== undefined) c.oneOf(p.method, ['hadamard', 'cont'], `${path}.method`);
  if (p.method === 'cont') return validateContPlan(c, p, path);
  c.oneOf(p.sampleRate, SAMPLE_RATES, `${path}.sampleRate`);
  c.num(p.stimulusVersion, `${path}.stimulusVersion`, { int: true, min: 1, max: 2 });
  if (Array.isArray(p.channels) && (p.stimulusVersion === 2) !== p.channels.some((ch) => ch?.stimulusHpHz != null))
    c.fail(`${path}.stimulusVersion`, 'stimulusVersion 2 iff a channel has stimulusHpHz (E-03b)');
  const L0 = PERIOD_SAMPLES_BY_RATE[p.sampleRate];
  if (L0 && p.periodSamples !== L0 && p.periodSamples !== 2 * L0) c.fail(`${path}.periodSamples`, `must be ${L0} or ${2 * L0} at ${p.sampleRate} Hz`);
  c.num(p.hadamardOrder, `${path}.hadamardOrder`, { int: true, min: 4 });
  if (c.arr(p.hadamardRows, `${path}.hadamardRows`) && p.hadamardRows.some((r) => !Number.isInteger(r) || r <= 0 || r >= p.hadamardOrder))
    c.fail(`${path}.hadamardRows`, 'rows must be integers in 1…M−1 (row 0 never assigned)');
  c.num(p.periodsPerSegment, `${path}.periodsPerSegment`, { min: 2, max: 2 });
  c.num(p.blocks, `${path}.blocks`, { int: true, min: 1, max: 10 });
  c.range(p.stimulusBandHz, `${path}.stimulusBandHz`);
  c.range(p.validBandHz, `${path}.validBandHz`);
  c.num(p.levelDbfsRms, `${path}.levelDbfsRms`, { max: -30 });
  if (c.arr(p.channels, `${path}.channels`)) {
    if (!p.channels.length) c.fail(`${path}.channels`, 'empty');
    p.channels.forEach((ch, i) => {
      const q = `${path}.channels[${i}]`;
      if (!c.obj(ch, q)) return;
      c.num(ch.out, `${q}.out`, { int: true, min: 0 });
      c.str(ch.role, `${q}.role`);
      c.oneOf(ch.kind, CHANNEL_KINDS, `${q}.kind`);
      c.num(ch.seed, `${q}.seed`, { int: true });
      c.num(ch.row, `${q}.row`, { int: true, min: 1 });
      if (ch.trimDb !== undefined) c.num(ch.trimDb, `${q}.trimDb`, { min: -20, max: 0 });
      if (ch.stimulusHpHz !== undefined && ch.stimulusHpHz !== null) c.num(ch.stimulusHpHz, `${q}.stimulusHpHz`, { min: 20, max: 10000 });   // E-03b
      if (ch.chainGainDb !== undefined) c.num(ch.chainGainDb, `${q}.chainGainDb`, { nullable: true });   // US-011 snapshot
    });
    if (Array.isArray(p.hadamardRows) && p.hadamardRows.length !== p.channels.length) c.fail(`${path}.hadamardRows`, 'one row per channel');
  }
  if (c.obj(p.timingRef, `${path}.timingRef`) && Array.isArray(p.channels)) {
    const ref = p.channels.find((ch) => ch.out === p.timingRef.out);
    if (!ref) c.fail(`${path}.timingRef`, 'not one of the channels');
    else if (ref.kind !== 'main') c.fail(`${path}.timingRef`, 'must be a main channel');
  }
  for (const k of ['tPrerollS', 'tSuffixS', 'tPostrollS', 'tFadeS', 'tPreS']) c.num(p[k], `${path}.${k}`, { min: 0 });
  if (p.kind !== undefined) c.oneOf(p.kind, ['design', 'verify'], `${path}.kind`);
  if (p.kind === 'verify' && Array.isArray(p.channels)) p.channels.forEach((ch, i) => { if (!(typeof ch?.inputId === 'string' && ch.inputId)) c.fail(`${path}.channels[${i}].inputId`, 'required for verify plans (§13.5)'); });
}

/**
 * Validate a Measurement. opts.requireIds (default false): id/sessionId/positionId must be strings (stored records).
 * Returns { ok, errors: string[] }.
 */
export function validateMeasurement(m, opts = {}) {
  const c = new Checker();
  if (!c.obj(m, 'measurement')) return c.result();
  c.num(m.schemaVersion, 'schemaVersion', { min: SCHEMA_VERSIONS.measurement, max: SCHEMA_VERSIONS.measurement });
  for (const k of ['id', 'sessionId', 'positionId']) c.str(m[k], k, { nullable: !opts.requireIds });
  if (!isIsoDate(m.createdAt)) c.fail('createdAt', 'expected an ISO 8601 date string');
  c.oneOf(m.source, MEASUREMENT_SOURCES, 'source');
  c.oneOf(m.status, MEASUREMENT_STATUS, 'status');
  c.oneOf(m.sampleRate, SAMPLE_RATES, 'sampleRate');
  if (m.plan && m.plan.sampleRate !== m.sampleRate) c.fail('sampleRate', 'differs from plan.sampleRate');
  c.str(m.micCalId, 'micCalId', { nullable: true });
  // §13.5 verification measurements: kind 'design' (default) | 'verify' (+ verify { designId, designFingerprint })
  if (m.kind !== undefined) c.oneOf(m.kind, ['design', 'verify'], 'kind');
  if (m.plan && (m.plan.kind === 'verify') !== (m.kind === 'verify')) c.fail('kind', 'must match plan.kind');
  if (m.kind === 'verify') { if (c.obj(m.verify, 'verify')) { c.str(m.verify.designId, 'verify.designId'); c.str(m.verify.designFingerprint, 'verify.designFingerprint'); } }
  else if (m.verify !== undefined && m.verify !== null) c.fail('verify', "only for kind 'verify'");
  // E-26c (v1.31, D-047): 'verified' | 'unverified' + reasons (slip freedom not provable); invalid runs stay status 'invalid'
  if (m.analysis && m.analysis.verification !== undefined) {
    c.oneOf(m.analysis.verification, ['verified', 'unverified'], 'analysis.verification');
    if (c.arr(m.analysis.verificationReasons, 'analysis.verificationReasons')) {
      m.analysis.verificationReasons.forEach((x, i) => c.oneOf(x, VERIFICATION_REASONS, `analysis.verificationReasons[${i}]`));
      if ((m.analysis.verification === 'unverified') !== (m.analysis.verificationReasons.length > 0)) c.fail('analysis.verificationReasons', "non-empty iff 'unverified'");
    }
  }
  // US-011 / §13.4: take number per position (1, 2, … set by the store); optional, absent on unsaved runs
  if (m.take !== undefined && m.take !== null) c.num(m.take, 'take', { int: true, min: 1 });
  if (m.capture && m.capture.audioSessionId !== undefined) c.str(m.capture.audioSessionId, 'capture.audioSessionId', { nullable: true });
  if (m.pinned !== undefined) c.bool(m.pinned, 'pinned');               // keep the raw recording of a superseded take
  c.forbid(m, FORBIDDEN_TOP_KEYS, 'measurement');
  c.f32(m.recording, 'recording', { nullable: true });
  const imported = m.source === 'rew-import';
  if (imported) {
    for (const k of ['plan', 'analysis', 'recording']) if (m[k] !== null) c.fail(k, 'must be null for rew-import');
  } else {
    validatePlan(c, m.plan, 'plan');
    if (c.obj(m.analysis, 'analysis')) {
      for (const k of ['warnings', 'errors']) if (c.arr(m.analysis[k], `analysis.${k}`))
        m.analysis[k].forEach((code, i) => { if (!(code in MEASUREMENT_CODES)) c.fail(`analysis.${k}[${i}]`, `unknown code ${code}`); });
      if (m.status === 'ok') {
        for (const k of ['dEnvSamples', 'dShiftSamples']) c.num(m.analysis[k], `analysis.${k}`, { int: true });
        for (const k of ['driftPpm', 'residualDriftPpm', 'ambientDbfs']) c.num(m.analysis[k], `analysis.${k}`, { min: -Infinity });
        c.str(m.analysis.engineVersion, 'analysis.engineVersion');
        if (c.obj(m.analysis.stimulus, 'analysis.stimulus')) c.arr(m.analysis.stimulus.perChannel, 'analysis.stimulus.perChannel');
        c.arr(m.analysis.driftPerChannel, 'analysis.driftPerChannel');
        if (m.analysis.errors?.length) c.fail('analysis.errors', 'status ok with errors');
      } else if (Array.isArray(m.analysis.errors) && !m.analysis.errors.length) c.fail('analysis.errors', `status ${m.status} needs an error code`);
    }
  }
  if (m.status === 'ok') c.num(m.timeRefS, 'timeRefS');
  else if (m.timeRefS !== null && m.timeRefS !== undefined) c.num(m.timeRefS, 'timeRefS');
  if (c.arr(m.channels, 'channels')) {
    if (m.status === 'ok' && !m.channels.length) c.fail('channels', 'status ok needs channels');
    const cont = planMethod(m.plan) === 'cont';                         // §3.3a
    const L = cont ? (m.plan?.slotSamples ? 2 ** Math.ceil(Math.log2(m.plan.slotSamples)) : undefined) : m.plan?.periodSamples;   // 'cont': Ns = nextPow2(Δ)
    const outs = new Set();
    m.channels.forEach((ch, i) => {
      const q = `channels[${i}]`;
      if (!c.obj(ch, q)) return;
      c.forbid(ch, FORBIDDEN_CHANNEL_KEYS, q);
      c.num(ch.out, `${q}.out`, { int: true, min: 0 });
      if (outs.has(ch.out)) c.fail(`${q}.out`, 'duplicate');
      outs.add(ch.out);
      c.str(ch.role, `${q}.role`);
      c.oneOf(ch.kind, CHANNEL_KINDS, `${q}.kind`);
      c.f32(ch.ir, `${q}.ir`, L ? { length: L } : {});
      c.num(ch.t0S, `${q}.t0S`);
      if (ch.validFromHz !== undefined) c.num(ch.validFromHz, `${q}.validFromHz`, { min: 0 });   // optional for older measurements
      c.num(ch.blocks, `${q}.blocks`, { int: true, min: 0, ...(cont ? {} : { max: 10 }) });   // 'cont': blocks = P, no upper bound
      const nb = ch.ir instanceof Float32Array ? ch.ir.length / 2 + 1 : undefined;
      if (imported) {
        for (const k of ['sigma2Raw', 'ambientNoiseRaw', 'quality']) if (ch[k] !== null && ch[k] !== undefined) c.fail(`${q}.${k}`, 'must be null for rew-import');
        return;
      }
      if (cont) { if (ch.row !== null) c.fail(`${q}.row`, "null in a 'cont' take"); c.num(ch.slot, `${q}.slot`, { int: true, min: 0 }); }
      else c.num(ch.row, `${q}.row`, { int: true, min: 1 });
      const collecting = cont && ch.blocks < 2 && m.status === 'ok';     // E-105: P < 2 → no noise figure yet ("collecting")
      if (m.plan?.kind === 'verify') { c.str(ch.inputId, `${q}.inputId`); if (ch.driverId !== null) c.fail(`${q}.driverId`, 'must be null in a verify run'); }
      else { if (ch.inputId !== undefined) c.fail(`${q}.inputId`, 'only in verify runs'); if (ch.driverId !== undefined) c.str(ch.driverId, `${q}.driverId`); }
      if (collecting) { for (const k of ['sigma2Raw', 'quality', 'noiseSource']) if (ch[k] !== null) c.fail(`${q}.${k}`, "null while P < 2 ('cont')"); }
      else c.f32(ch.sigma2Raw, `${q}.sigma2Raw`, { length: nb, nullable: m.status !== 'ok' });
      c.f32(ch.ambientNoiseRaw, `${q}.ambientNoiseRaw`, { length: nb, nullable: true });
      if (!collecting) c.oneOf(ch.noiseSource, cont ? ['periods'] : ['blocks', 'spare-row', 'ambient'], `${q}.noiseSource`);
      c.num(ch.tPeakS, `${q}.tPeakS`);
      c.num(ch.tOnsetS, `${q}.tOnsetS`, { nullable: true });
      if (ch.polarity !== 1 && ch.polarity !== -1) c.fail(`${q}.polarity`, 'must be 1 or −1');
      c.num(ch.polarityConfidence, `${q}.polarityConfidence`, { min: 0, max: 1 });
      c.f32(ch.lagPerBlockSamples, `${q}.lagPerBlockSamples`, { length: cont ? ch.blocks : m.plan?.blocks });
      if (ch.lagSpreadSamples !== undefined) c.num(ch.lagSpreadSamples, `${q}.lagSpreadSamples`, { nullable: true, min: 0 });   // older records lack it
      if (!collecting && c.obj(ch.quality, `${q}.quality`)) {
        c.range(ch.quality.usefulBandHz, `${q}.quality.usefulBandHz`);
        for (const k of ['q10Db', 'q50Db', 'irPeakToNoiseDb']) c.num(ch.quality[k], `${q}.quality.${k}`);
        c.num(ch.quality.coverage, `${q}.quality.coverage`, { min: 0, max: 1 });
        c.oneOf(ch.quality.grade, QUALITY_GRADES, `${q}.quality.grade`);
        if (ch.quality.arrival !== undefined) c.oneOf(ch.quality.arrival, ['found', 'no-signal'], `${q}.quality.arrival`);
      }
    });
    if (m.status === 'ok' && m.plan?.timingRef && !m.channels.some((ch) => ch.out === m.plan.timingRef.out))
      c.fail('channels', 'timing-reference channel missing');
  }
  return c.result();
}

// buildPlan(): fills defaults and validates a MeasurementPlan (architecture §3.2, engine-spec §0/§1).
import { hadamardOrderFor, hadamardRowsFor, channelStimulus } from './stimulus.js';
import { STRICT_POLICY, isPolicy } from './io/safety-policy.js';
import { SafetyError } from './io/safety-error.js';
import { SAMPLE_RATES, PERIOD_SAMPLES_BY_RATE } from '../contracts/constants.js';

export const PLAN_DEFAULTS = Object.freeze({
  sampleRate: 48000,
  stimulusVersion: 1,
  periodSamples: 65536,
  periodsPerSegment: 2,
  blocks: 3,
  stimulusBandHz: [16, 21000],
  validBandHz: [20, 20000],
  levelDbfsRms: -35,
  tPrerollS: 1.5,
  tSuffixS: 0.1,
  tPostrollS: 1.5,
  tFadeS: 0.05,
  tPreS: 0.2,
});

export const defaultSeed = (out) => 4242 + 17 * out;               // E-03.1

export class PlanError extends Error {
  constructor(code, message) { super(message ?? code); this.code = code; }
}

/**
 * @param {object} partial  any subset of MeasurementPlan; `channels` required ([{ out, role, kind, seed?, trimDb? }]).
 * @param {object} [opts]   { policy } active SafetyPolicy (default strict); { capDbfsRms } the governor's effective cap (D-064,
 *                          default the policy's); { latencyS } from the Setup level check.
 * Level above the active cap → SafetyError('level-above-cap') (engine-spec E-11 v1.1: reject, never clamp).
 */
export function buildPlan(partial, opts = {}) {
  const policy = opts.policy ?? STRICT_POLICY;
  if (!isPolicy(policy)) throw new SafetyError('invalid-policy', 'buildPlan: policy must come from safety-policy.js');
  // D-064 (architecture §18.1): the cap in force is the governor's effective cap (governor.effectiveCapDbfs(), a granted
  // level-cap); without it, the policy's. A convenience check only: the governor re-validates every plan with its own
  const cap = opts.capDbfsRms ?? policy.capDbfsRms;
  if (typeof cap !== 'number' || !Number.isFinite(cap) || cap > 0) throw new SafetyError('invalid-policy', 'buildPlan: capDbfsRms must be a number ≤ 0 dBFS');
  const p = { ...PLAN_DEFAULTS, ...partial };
  if (!SAMPLE_RATES.includes(p.sampleRate)) throw new PlanError('sample-rate', `sampleRate must be one of ${SAMPLE_RATES.join('/')} (E-02, D-035), got ${p.sampleRate}`);
  const L0 = PERIOD_SAMPLES_BY_RATE[p.sampleRate];
  if (partial.periodSamples === undefined) p.periodSamples = L0;              // engine-spec v1.9 §0.1
  if (p.stimulusVersion !== 1 && p.stimulusVersion !== 2) throw new PlanError('stimulus-version', `unknown stimulusVersion ${p.stimulusVersion}`);
  // AD SP-8 / E-12a (1): the bands are part of stimulusVersion 1, not plan parameters (a narrow band = a sine)
  const sameBand = (a, b) => Array.isArray(a) && a.length === 2 && a[0] === b[0] && a[1] === b[1];
  if (!sameBand(p.stimulusBandHz, [16, 21000]) || !sameBand(p.validBandHz, [20, 20000]))
    throw new PlanError('band', 'stimulusVersion 1 has stimulusBandHz [16, 21000] and validBandHz [20, 20000]; they are not adjustable')
  if (p.periodSamples !== L0 && p.periodSamples !== 2 * L0) throw new PlanError('period', `periodSamples must be ${L0} or ${2 * L0} at ${p.sampleRate} Hz`);
  if (p.periodsPerSegment !== 2) throw new PlanError('periods-per-segment', 'periodsPerSegment must be 2 (cyclic prefix, E-08)');
  if (!Number.isInteger(p.blocks) || p.blocks < 1 || p.blocks > 10) throw new PlanError('blocks', 'blocks must be 1…10');
  if (!Array.isArray(p.channels) || !p.channels.length) throw new PlanError('channels', 'at least one channel');
  if (p.channels.length > 7) throw new PlanError('channels', 'at most 7 channels (M = 8)');
  const outs = new Set();
  const channels = p.channels.map((c, i) => {
    if (!Number.isInteger(c.out) || c.out < 0) throw new PlanError('channels', `channel ${i}: out must be an integer ≥ 0`);
    if (outs.has(c.out)) throw new PlanError('channels', `duplicate out ${c.out}`);
    outs.add(c.out);
    const kind = c.kind ?? (c.role === 'Sub' ? 'sub' : 'main');
    if (kind !== 'main' && kind !== 'sub') throw new PlanError('channels', `channel ${i}: kind must be main|sub`);
    const trimDb = c.trimDb ?? 0;
    if (!(trimDb <= 0 && trimDb >= -20)) throw new PlanError('channels', `channel ${i}: trimDb must be 0…−20`);
    const hp = c.stimulusHpHz ?? null;                                  // E-03b protection HP (null = none)
    if (hp !== null && !(typeof hp === 'number' && hp >= 20 && hp <= 10000)) throw new PlanError('stimulus-hp', `channel ${i}: stimulusHpHz must be 20…10000 Hz or null`);
    // §13.5: verify runs feed the playback system's INPUTS → inputId required; design runs may carry the topology driverId
    if (partial.kind === 'verify' && !(typeof c.inputId === 'string' && c.inputId)) throw new PlanError('verify-input', `channel ${i}: a verify plan needs channels[].inputId (no fallback via role)`);
    if (c.driverId !== undefined && !(typeof c.driverId === 'string' && c.driverId)) throw new PlanError('channels', `channel ${i}: driverId must be a non-empty string`);
    if (c.chainGainDb !== undefined && c.chainGainDb !== null && !(typeof c.chainGainDb === 'number' && Number.isFinite(c.chainGainDb))) throw new PlanError('channels', `channel ${i}: chainGainDb must be a finite number or null`);
    return { out: c.out, role: c.role ?? `ch${c.out + 1}`, kind, seed: c.seed ?? defaultSeed(c.out), row: 0, trimDb,
             ...(hp !== null ? { stimulusHpHz: hp } : {}),
             ...(c.chainGainDb !== undefined ? { chainGainDb: c.chainGainDb } : {}),   // US-011: snapshot (metadata, no effect on the stimulus)
             ...(partial.kind === 'verify' ? { inputId: c.inputId } : (c.driverId ? { driverId: c.driverId } : {})) };
  });
  // stimulusVersion: 2 iff any channel has a protection HP (E-03b); otherwise 1 (bit-identical, owner setup, A8)
  const anyHp = channels.some((c) => c.stimulusHpHz != null);
  if (partial.stimulusVersion === 1 && anyHp) throw new PlanError('stimulus-version', 'stimulusVersion 1 has no protection high-pass');
  if (partial.stimulusVersion === 2 && !anyHp) throw new PlanError('stimulus-version', 'stimulusVersion 2 needs a stimulusHpHz on at least one channel');
  p.stimulusVersion = anyHp ? 2 : 1;
  const M = hadamardOrderFor(channels.length);
  const rows = hadamardRowsFor(channels.length);
  channels.forEach((c, i) => { c.row = rows[i]; });
  if (partial.hadamardOrder !== undefined && partial.hadamardOrder !== M)
    throw new PlanError('hadamard', `hadamardOrder ${partial.hadamardOrder} does not match ${channels.length} channels (M = ${M})`);
  // timing reference (AD A-9): must be one of the channels and a main
  const ref = p.timingRef?.out ?? channels.find((c) => c.kind === 'main')?.out;
  const refCh = channels.find((c) => c.out === ref);
  if (!refCh) throw new PlanError('timing-ref', 'timingRef must be one of the measured channels (re-measuring always plays the reference)');
  if (refCh.kind !== 'main') throw new PlanError('timing-ref', 'timingRef must be a main channel');
  // level (E-11): reject above the active cap
  if (typeof p.levelDbfsRms !== 'number' || !Number.isFinite(p.levelDbfsRms)) throw new PlanError('level', 'levelDbfsRms must be a number');
  for (const c of [{ trimDb: 0 }, ...channels]) {
    const requested = p.levelDbfsRms + c.trimDb;
    if (requested > cap + 1e-9)
      throw new SafetyError('level-above-cap', `requested ${requested} dBFS RMS exceeds the active cap ${cap} dBFS RMS (${policy.kind}); never clamped`,
                            { requested, cap });
  }
  for (const c of channels) if (!policy.channels.includes(c.out))
    throw new SafetyError('channel-not-allowed', `output channel ${c.out + 1} is not allowed by the ${policy.kind} policy`);
  if (!policy.signalTypes.includes('multinoise')) throw new SafetyError('signal-not-allowed', 'multinoise not allowed by policy');
  const L = p.periodSamples, fs = p.sampleRate;
  if (p.tPrerollS * fs < L) throw new PlanError('preroll', `tPrerollS must be ≥ L/fs = ${(L / fs).toFixed(3)} s (E-39)`);
  if (p.tSuffixS < p.tFadeS + 0.01 - 1e-12) throw new PlanError('suffix', 'tSuffixS must be ≥ tFadeS + 10 ms (E-09)');
  if (p.tFadeS !== 0.05) throw new SafetyError('fade', 'tFadeS is fixed at 0.05 s (E-10, AD SP-3)');
  if (!(p.tPreS >= 0.05 && p.tPreS <= 0.7)) throw new PlanError('tpre', 'tPreS must be 0.05…0.7 s');
  // post-roll rule (engine-spec v1.2 §0): max(1.5 s, latency from the Setup level check + 0.5 s), unless given explicitly
  let tPostrollS = p.tPostrollS;
  if (partial.tPostrollS === undefined && Number.isFinite(opts.latencyS)) tPostrollS = Math.max(1.5, opts.latencyS + 0.5);
  if (partial.kind !== undefined && partial.kind !== 'design' && partial.kind !== 'verify') throw new PlanError('kind', "kind must be 'design' or 'verify'");
  return {
    ...(partial.kind === 'verify' ? { kind: 'verify' } : {}),
    sampleRate: fs, stimulusVersion: p.stimulusVersion, periodSamples: L,
    hadamardOrder: M, hadamardRows: channels.map((c) => c.row), periodsPerSegment: 2, blocks: p.blocks,
    stimulusBandHz: [...p.stimulusBandHz], validBandHz: [...p.validBandHz],
    levelDbfsRms: p.levelDbfsRms, channels, timingRef: { out: ref },
    tPrerollS: p.tPrerollS, tSuffixS: p.tSuffixS, tPostrollS, tFadeS: p.tFadeS, tPreS: p.tPreS,
  };
}

/**
 * Required stimulus protection HP for a topology driver (engine-spec E-03b, architecture §11.2): mandatory if
 * way ∈ {mid, high} or the driver's lower crossover ≥ 500 Hz → max(protectionHpHz, lowerXo/2); a 'high' (or 'mid')
 * driver without a lower edge → PlanError('unprotected-hf-driver'); otherwise the user's protectionHpHz or null — for EVERY
 * way (E-03b v1.48: a confirmed protectionHpHz always counts; an unconfirmed one refuses the arming, topology-guard v1.49).
 */
export function requiredStimulusHpHz(driver, topology) {
  const edges = new Map((topology?.edges ?? []).map((e) => [e.id, e]));
  const low = driver.band?.low != null ? edges.get(driver.band.low) : null;
  const lowXo = low?.kind === 'crossover' ? low.fcHz : null;
  const user = driver.protectionHpHz ?? null;
  const hf = driver.way === 'mid' || driver.way === 'high';
  if (hf && !low) throw new PlanError('unprotected-hf-driver', `driver ${driver.id} (${driver.way}) has no lower edge: refused as an output (E-03b)`);
  const lowEdgeHz = low ? low.fcHz : null;
  if (hf || (lowXo !== null && lowXo >= 500)) return Math.max(user ?? 0, (lowXo ?? lowEdgeHz) / 2);
  return user;
}

/** Per-channel requested level including trim (trimDb ≤ 0 only lowers). */
export const channelLevel = (plan, ch) => plan.levelDbfsRms + (ch.trimDb ?? 0);

/**
 * Architecture §11.2 / E-03b (UI display): per plan channel the level that is ACTUALLY played, computed from the
 * generator's Float32 period after the protection HP and level (the same numbers the governor checks; v2 HP lowers the
 * played RMS below the requested level, never above). → [{ out, driverId, requestedDbfsRms, playedDbfsRms, peakDbfs, stimulusHpHz }]
 */
export function describeStimulus(plan) {
  return plan.channels.map((ch) => {
    const requested = channelLevel(plan, ch);
    const st = channelStimulus({ seed: ch.seed, L: plan.periodSamples, fs: plan.sampleRate, bandHz: plan.stimulusBandHz, levelDbfsRms: requested,
                                 version: plan.stimulusVersion, hpHz: ch.stimulusHpHz ?? null });
    let ss = 0, pk = 0; for (const v of st.period) { ss += v * v; const a = Math.abs(v); if (a > pk) pk = a; }
    return Object.freeze({ out: ch.out, driverId: ch.driverId ?? null, requestedDbfsRms: requested, playedDbfsRms: 10 * Math.log10(ss / st.period.length),
                           peakDbfs: 20 * Math.log10(pk), stimulusHpHz: ch.stimulusHpHz ?? null });
  });
}

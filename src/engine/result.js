// Analysis result → Measurement contract (src/contracts/measurement.js). Timing: every time is on the measurement's own
// axis, playback start = 0 (engine-spec E-33/E-34): ir[i] ↔ t0S + i/fs with t0S = D_shift/fs; timeRefS = tPeakS of the
// timing-reference channel. Calibration is NOT applied here (engine-spec v1.1 E-42; see contracts).

import { SCHEMA_VERSIONS } from '../contracts/constants.js';
/** D-064 §16.3: the overrides active at the take's time, as recorded (plain copies; [] when none). */
const overridesOf = (meta) => (Array.isArray(meta?.overrides) ? meta.overrides.map((o) => ({ rule: o.rule, kind: o.kind, value: o.value, grantedAt: o.grantedAt })) : []);

/**
 * @param {{ result: object|null, error: Error|null, plan, recording: Float32Array|null, meta: object }} a
 *   meta: { capture, micCalId, positionId, sessionId, createdAt, source, keepRecording (default true) }
 */
export function toMeasurement({ result, error, plan, recording, meta = {} }) {
  const fs = plan.sampleRate;
  const base = {
    schemaVersion: SCHEMA_VERSIONS.measurement,
    id: meta.id ?? null, sessionId: meta.sessionId ?? null, positionId: meta.positionId ?? null,
    createdAt: meta.createdAt ?? new Date().toISOString(),
    source: meta.source ?? 'einmessen',
    ...(plan.kind === 'verify' ? { kind: 'verify', verify: meta.verify ?? null } : {}),
    sampleRate: fs,
    plan,
    capture: meta.capture ?? null,
    micCalId: meta.micCalId ?? null,
    recording: meta.keepRecording === false ? null : (recording ?? null),
  };
  if (!result) {
    return { ...base, status: 'invalid', timeRefS: null, channels: [],
             analysis: { engineVersion: null, warnings: [], errors: [error?.code ?? 'internal'], errorMessages: [String(error?.message ?? error)], overrides: overridesOf(meta) } };
  }
  const r = result, t0S = r.dShiftSamples / fs, cont = plan.method === 'cont';   // §3.3a: a continuous take
  const channels = r.channels.map((c) => ({
    out: c.out, role: c.role, kind: c.kind, row: c.row, ...(cont ? { slot: c.slot } : {}),
    ...(plan.kind === 'verify' ? { inputId: plan.channels.find((p) => p.out === c.out).inputId, driverId: null }
                               : (plan.channels.find((p) => p.out === c.out).driverId ? { driverId: plan.channels.find((p) => p.out === c.out).driverId } : {})),
    ir: c.ir, t0S,
    // E-03b (architecture §11.2): the ONE place the lower valid edge is computed; design and UI read it from here
    validFromHz: (() => { const hp = plan.channels.find((p) => p.out === c.out)?.stimulusHpHz; return hp ? hp / 1.5 : plan.validBandHz[0]; })(),
    sigma2Raw: c.sigma2 ? Float32Array.from(c.sigma2) : null,         // 'cont' with P < 2: null ("collecting", E-105)
    noiseSource: c.noiseSource,
    blocks: cont ? c.blocks : plan.blocks,                              // 'cont': P, the periods averaged
    ambientNoiseRaw: Float32Array.from(c.ambientNoise),
    tPeakS: t0S + c.peakIdx / fs,
    tOnsetS: c.onsetIdx == null ? null : t0S + c.onsetIdx / fs,
    polarity: c.polarity, polarityConfidence: c.polarityConfidence,
    lagPerBlockSamples: c.lagPerBlockSamples,
    lagSpreadSamples: c.lagSpreadSamples,             // E-37a v1.129: null = fewer than 2 timeable blocks
    quality: c.quality ? { ...c.quality, usefulBandHz: [...c.quality.usefulBandHz] } : null,
  }));
  const ref = channels.find((c) => c.out === plan.timingRef.out);
  return {
    ...base,
    status: 'ok',
    analysis: {
      engineVersion: r.engineVersion,
      overrides: overridesOf(meta),                                     // D-064 §16.3: the overrides active when it was made
      stimulus: { perChannel: r.stimulus,
                  capDbfsRms: meta.capDbfsRms ?? null, policy: meta.policyKind ?? null },
      dEnvSamples: r.dEnvSamples, dShiftSamples: r.dShiftSamples, ambientDbfs: r.ambientDbfs, peakDbfs: r.peakDbfs, micSnrDb: r.micSnrDb ?? null,
      verification: r.verification, verificationReasons: [...(r.verificationReasons ?? [])],
      driftPpm: r.driftPpm, residualDriftPpm: r.residualDriftPpm, driftIterations: r.driftIterations,
      driftPerChannel: r.driftPerChannel,
      spareRows: r.spareRows,
      warnings: [...r.warnings], errors: [...r.errors],
      ...(cont && r.cont ? { cont: { ...r.cont, tailDbByOut: { ...r.cont.tailDbByOut } } } : {}),
    },
    timeRefS: ref.tPeakS,
    channels,
  };
}

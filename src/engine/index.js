// Public engine API (architecture §3.4): the only module the UI imports from src/engine/. Node-importable: nothing
// here touches DOM, window, Worker or WebAudio at module load.

import * as display from './display.js';
import { createSimAdapter } from './io/sim.js';
import { createWebAudioAdapter } from './io/webaudio.js';
import { assertAdapterAllowed } from './io/audio-mode.js';

/**
 * createAdapter('sim', { room, governor, speed }) | createAdapter('webaudio', { governor }).
 * Guard (architecture §3.1, AD §17): WebAudio only with ?audio=live, sim only with ?audio=sim (or in Node);
 * no audio parameter → no adapter (SafetyError 'audio-mode').
 */
export function createAdapter(kind, opts = {}) {
  assertAdapterAllowed(kind);                                          // first statement: before any device/API access
  if (kind === 'sim') return createSimAdapter(opts);
  if (kind === 'webaudio') return createWebAudioAdapter(opts);
  throw new Error(`createAdapter: unknown kind ${kind}`);
}

export { buildPlan, PLAN_DEFAULTS, PlanError, requiredStimulusHpHz, describeStimulus } from './plan.js';
export { buildProgram, timeline, STIMULUS_VERSIONS } from './stimulus.js';
export { createEngineClient } from './client.js';
export { parseMicCal, decodeCalBytes, sha256Hex, CalError, splCalibration, calibratorK, micGainFromLabel, SPL_WARNING_TEXTS } from './cal.js';
export { SafetyError } from './io/safety-error.js';
/** D-056: before a SYNC start above the attestation level (live TF, preview, Extend): pull the chain-check GO file. */
export const prepareChainAttestation = (adapter) => adapter.governor.pullChainAttestation();
export { SafetyGovernor, programFromPlan, pinkProgram, liveTfProgram, MAX_DURATION_S,
         RAMP_FLOOR_DBFS, RAMP_RATE_DB_PER_S, strictPreambleS, envelopeDbAt, MAX_TOTAL_S } from './io/adapter.js';
export { startLiveTf, LIVE_TF_CONTINUE_LEAD_S, LIVE_TF_FIRST_CHUNK_MIN_S } from './livetf.js';
export { TF_AVERAGING, TF_DEFAULT_AVERAGING, TF_COHERENCE_LABEL, TF_ETC_WINDOWS, liveSmoothingOct } from './live/tf.js';
export { SLM_WEIGHTINGS, SLM_BAND_TEXT } from './live/slm.js';   // E-61d: the UI offers Z wide only if the engine has it
// createSafetyPolicy is deliberately NOT exported (AD SP-1): tests import io/safety-policy.js. D-058: no unlock path.
export { STRICT_POLICY, loadSafetyPolicy, isDeployablePolicy, MAX_OUTPUT_CHANNELS } from './io/safety-policy.js';
// D-064 (architecture §16/§18): the operator overrides' rules; the grant goes through governor.grantOverride (the UI's dialog only)
export { OVERRIDE_RULES, OVERRIDE_MAX_DBFS, validateOverrideGrant } from '../contracts/overrides.js';
export { GATE_HEARTBEAT_MS, GATE_TRIP_MS, GATE_FADE_MS } from './io/gate-constants.js';
export { ROOMS as SIM_ROOMS } from './io/sim-room.js';
export { runMeasurement } from './measure.js';
export { programSpectrum, stimulusSpectrum, stimulusBandSpectrum } from './interim.js';
export { recordRoomNoise, ROOM_NOISE_DEFAULT_S } from './roomnoise.js';
export { verifyReference, PLAUSIBILITY } from './verify.js';
import { render as previewRender, play as previewPlay, toWav as previewToWav, sourceLevelRule as previewSourceLevelRule } from './io/preview.js';
/** US-008 convolution preview (architecture §12): render → play | toWav. The injectable renderer is NOT exposed here. */
export const preview = Object.freeze({
  render: ({ design, topology, source, sampleRate, capDbfsRms }) => previewRender({ design, topology, source, sampleRate, capDbfsRms }),
  play: previewPlay, toWav: previewToWav, sourceLevelRule: previewSourceLevelRule,
});
export { runLevelLadder, acousticReferenceProposal, ladderSummary, ladderDetectableAt, isLadderHandle, ladderCheck, LADDER_STEPS_DBFS, PRE_LADDER_MAX_DBFS,
         ladderDurationS, plannedPreamble, LADDER_TOP_DBFS, LADDER_PRE_HOLD_S, LADDER_HOLD_S, LADDER_STEP_S, LADDER_GAP_S, LADDER_AMBIENT_S } from './ladder.js';
export { WATCHDOG_PEAK_DBFS, WATCHDOG_RMS_ABS_DBFS, WATCHDOG_EXPECTED_MARGIN_DB, WATCHDOG_WINDOW_S, WATCHDOG_LOST_S } from './io/watchdog.js';
export { createLive } from './live/client.js';
export { audioMode, audioModeFromSearch } from './io/audio-mode.js';
export { ENGINE_VERSION } from './analysis.js';
export { display };
export { createTelemetry, TELEMETRY_VERSION } from './telemetry.js';   // D-059: read-only live telemetry
// engine-spec §14 (architecture §3.3a): the continuous measurement — plan, session (open-ended), stored take
export { buildContPlan, contSizes, CONT_AVERAGING, CONT_DEFAULT_AVERAGING } from './cont/stimulus.js';
export { startContinuous, contPlanFromLadder, CONT_CONTINUE_LEAD_S } from './cont/session.js';
export { measurementPlanOfCont } from './cont/take.js';
export { prepareContinuous, CONT_PREPARE_BOUND_MS } from './cont/prepare.js';   // BUG-095: await before startContinuous (the sequence off the main thread)

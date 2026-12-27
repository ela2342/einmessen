// ux-spec §3.9/§3.9.2: the tooltip's third part, "where this number comes from", filled with the actual value. The texts
// are the spec's §3.9.1 lines (generated into sources.js by the glossary sync); this file only maps ids and fills values.
import { SOURCE_LINES } from './sources.js';

/** id → the §3.9.1 "Value (where shown)" label (tests/unit/ui/sources.test.js: every label exists in the spec). */
export const SRC = Object.freeze({
  sampleRate: 'Sample rate (Setup §1, inspector, status bar)', baseLatency: 'Base latency', outputLatency: 'Output latency',
  outputChannels: 'Output channels `(3/16)`', deviceNames: 'Device names', inputProcessing: 'Echo cancellation / noise suppression / auto gain / track channels',
  audioPath: 'Audio path `sim` / `WebAudio`', micMeter: 'Mic meter RMS / peak', slm: 'SPL figures LAS, LAF, LAeq, LCpeak, LCeq,10 s',
  splEstimate: '`≈ dB SPL`', splChip: 'SPL status chip', rta: 'RTA bands', roomNoise: 'Room noise (Setup §5)',
  ladderMic: 'Ladder mic level', ladderVerdict: 'Ladder verdict / expected level', outputLevel: 'Output level dBFS (top bar, buttons)',
  ramp: 'Ramp (`from −50 dBFS at 0.6 dB/s`)', runTime: 'Block / segment / time left', drift: 'Drift ppm / residual', arrival: 'Arrival / `re L`',
  polarity: 'Polarity', lagSpread: 'Lag spread', q10: 'Q10', snr: 'SNR (per frequency)', snrSource: 'SNR source', blockDelta: 'Δ (block)',
  coherence: 'γ² (block) / γ² (live)', grade: 'Grade good/usable/poor', spread: 'Spatial average / spread σ', targetLevel: 'Target level',
  maxCutGain: 'Max cut / max gain', fit: 'Fit', preRing: 'Pre-ring', latency: 'Latency per driver', taps: 'Taps', subAlign: 'Sub delay / polarity',
  summationLoss: 'Summation loss', makeup: 'Make-up proposal', cutOnlyTrim: 'Cut-only trim', firError: 'FIR error', runtime: 'Runtime',
  dsp: 'DSP state', storage: 'Storage persistent', verifyDiff: 'Verified vs predicted', liveDelay: 'Live TF delay', liveFrames: 'Live TF frames',
  watchdog: 'Watchdog reasons', sensFactor: 'Sens Factor', stimLimit: 'Stimulus limit (stim HP)', outFloor: 'Protection floor', ladderValidity: 'Ladder validity',
});

const plain = (t) => t.replace(/`/g, '').replace(/\*\*/g, '');

/**
 * The data-tip-value for a displayed number: "{value}. {source line}" (or just the source line). vars fill `{name}` slots
 * of the spec line (e.g. {frames}, {rate}); unknown slots stay visible so a missing value is never hidden.
 */
export function sourceLine(id, { value = null, vars = {} } = {}) {
  const line = SOURCE_LINES[SRC[id] || id];
  if (!line) return value ?? undefined;
  const t = plain(line.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m)));
  return value !== null && value !== undefined && value !== '' ? `${value}. ${t}` : t;
}

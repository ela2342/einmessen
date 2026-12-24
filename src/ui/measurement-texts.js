// Plain-language texts for the engine's measurement codes (contracts/measurement.js MEASUREMENT_ERRORS / _WARNINGS). The
// contracts strings are engine descriptions with spec references; the UI never shows them (ux-spec §14 P1-3: no spec
// references in the UI). Pure: no DOM, no store (Node-testable). Texts reviewed by the UX Specialist.

import { REPORT_LINE } from './report.js';   // ux-spec §3.10 (10)
import { num } from './format.js';

const T = {
  // errors (the run is invalid or aborted)
  'input-clipping': 'The mic input clipped. Lower the output level or the mic gain, then measure again.',
  'clock-discontinuity': 'A clock slip or dropout was detected, or the mic moved during the run. Measure again.',
  // UX final texts after BUG-056 (worker-engine root cause: capture-late is ours, capture-gap is a real dropout)
  'capture-gap': (m) => (/microphone track ended/i.test(String(m?.message ?? m?.analysis?.errorMessages?.[0] ?? ''))
    ? 'The microphone disappeared during the recording (unplugged or switched off), so the run was discarded. Nothing was saved. Reconnect it, choose it again in Setup, then measure again.'
    : "The recording lost audio for a moment (a dropout in the audio stream), so the run was discarded. Nothing was saved. Possible causes: the computer was very busy, the audio interface or USB connection briefly dropped out, or the device's buffer is set very small. Close heavy apps or browser tabs, check the cable, then measure again. If it repeats, keep the session file and report it. " + REPORT_LINE),
  'capture-late': "einmessen started the recording too late. That's on our side, not your computer; nothing was saved. Measure again. If it repeats, keep the session file and report it. " + REPORT_LINE,
  'no-signal': 'No test signal found at the microphone: check the output routing, the mic and the input selection.',
  'latency-exceeds-postroll': 'The system delay is longer than the recording allows. Check for extra latency in the playback chain (large buffers, plug-ins).',
  'arrival-spread': 'The speakers’ sound arrives more than 0.5 s apart. Check the routing and any delays in the chain.',
  'arrival-before-window': 'The sound arrived earlier than the analysis allows. Measure again.',
  'no-valid-drift-channel': 'Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise.',
  'drift-not-determinable': 'The clock drift can’t be determined from one block. Measure with at least 2 blocks.',
  'recording-too-short': 'The recording is shorter than planned. Measure again.',
  'raw-input-not-confirmed': 'The browser didn’t confirm a raw mic input: echo cancellation, noise suppression or auto gain may be on, or the sample rate doesn’t match the session.',
  aborted: 'Stopped before the end; nothing was analysed.',
  'gate-tripped': 'The output safety gate muted the run. Measure again.',
  'watchdog-tripped': 'The acoustic watchdog muted the output: the mic heard much more than expected, or nothing at all.',
  internal: 'Unexpected engine error. Measure again; if it repeats, keep the session file.',
  // warnings (analysed; results usable with care)
  'mic-resampled': 'The browser resampled the mic input; the drift correction takes care of it.',
  'drift-inconsistent': 'The clock drift differs between speakers by more than 0.5 ppm. Usually harmless; if it repeats, check that the devices run at their nominal rate.',
  'drift-residual-high': 'Some clock drift remains after the correction. Measure again; if it repeats, check the device rates.',
  'slip-detection-unreliable': 'Too noisy to prove that no sample was lost. This take is marked unverified and left out of designs. Measure again when it’s quieter.',
  'arrival-ambiguous': 'Two similar peaks near the arrival: the arrival time may be off by a few ms.',
  'arrival-outside-window': 'The arrival is outside the expected window. Check the routing and any extra delay, then measure again.',
  'decay-longer-than-window': 'The room’s decay is longer than the analysis window. The results are usable; the bass may look a little less steady.',
  'channel-low-level': 'A speaker is barely above the room noise: check its routing and level.',
  'noise-from-ambient': 'With one block, the noise estimate comes from the room noise before the run (normal for 1 block).',
  'noise-from-spare-row': 'With one block, the noise estimate comes from a spare pattern row (normal for 1 block).',
  'low-mic-snr': (m) => {
    const x = m && m.analysis && Number.isFinite(m.analysis.micSnrDb) ? m.analysis.micSnrDb : null;
    return `The test signal is ${x !== null ? `only ${num(x, 0)} dB` : 'less than 10 dB'} above the room noise, so the results are noisier. Raise the level or lower the room noise.`;
  },
  'block-lag-step': 'The timing jumped between blocks (possibly a slip in the last segment). Measure again.',
};

/** Short labels for the warning chips on the result card. */
const SHORT = {
  'low-mic-snr': 'low mic SNR', 'channel-low-level': 'speaker level low', 'mic-resampled': 'mic resampled', 'drift-inconsistent': 'drift differs',
  'drift-residual-high': 'drift residual', 'slip-detection-unreliable': 'unverified', 'arrival-ambiguous': 'arrival ambiguous',
  'arrival-outside-window': 'arrival outside window', 'decay-longer-than-window': 'long decay', 'noise-from-ambient': 'noise from pre-roll',
  'noise-from-spare-row': 'noise from spare row', 'block-lag-step': 'timing jump',
  'capture-late': 'recording started late', 'capture-gap': 'audio dropout',
};

/** Strips an engine/spec prefix ("E-19 v1.27: …", "E-16 (v1.9): …") from an unknown code's contracts text. */
export function stripSpecRef(s) {
  return String(s ?? '').replace(/^\s*(?:[EFD]-\d+[a-z]?(?:\/[EFD]-\d+[a-z]?)*)(?:\s*\(v[\d.]+\))?(?:\s+v[\d.]+)?:\s*/, '');
}

/** Plain text for a measurement code; `m` (the measurement) fills in values. Unknown codes: the code itself. */
export function measurementCodeText(code, m = null, fallback = null) {
  const t = T[code];
  if (typeof t === 'function') return t(m);
  if (t) return t;
  return fallback ? stripSpecRef(fallback) : String(code);
}

/** Chip label for a warning code. */
export function measurementCodeShort(code) { return SHORT[code] || String(code).replace(/-/g, ' '); }

export const MEASUREMENT_TEXT_CODES = Object.keys(T);

const dbS = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('-', '−');
/**
 * ux-spec v1.101 §5.6 (GOAL item 2, AE E-93; AD MP-4: names the effect): the mic reads implausibly low. A warning,
 * never a block. { lowByDb (d) | null, roomDbA (only with a cal) | null, micName }
 */
export function micPlausibilityText({ lowByDb = null, roomDbA = null, micName = null, tightenDb = null } = {}) {
  const d = Number.isFinite(lowByDb) ? lowByDb : null;
  if (d === null && !Number.isFinite(roomDbA)) return null;
  const first = d !== null ? `! The mic seems to read about ${Math.round(d)} dB too low: its own background hiss is quieter than this mic model makes.`
    : `! The room reads ${Math.round(roomDbA)} dB(A); real rooms are rarely below 25 dB(A).`;
  const tighten = Math.round(Number.isFinite(tightenDb) ? tightenDb : d !== null ? Math.min(d, 15) : 15);   // the engine's own value when given
  return `${first} einmessen tightens its mic safety limits by ${tighten} dB for this session and measures relative to the room instead of in dB SPL. Set the mic's input volume to maximum (Mac: Audio MIDI Setup → ${micName || 'your mic'} → Input volume), or raise the gain on your interface for an analog mic, then record the room noise again. Less likely: the wrong input is selected.`;
}

/** ux-spec v1.99 §5.6 (GOAL item 3): disturbed blocks measured again (progress, result card, failure). */
export function blockRetakeProgressText(n) { return Number.isInteger(n) ? `Block ${n} was disturbed by a short noise and is being measured again.` : null; }
export function blockRetakeSummaryText(k, total) {
  return Number.isInteger(k) && k > 0 && Number.isInteger(total) ? `${k} of ${total} blocks were measured again because of short noises; the result uses only undisturbed blocks.` : null;
}
export function blockRetakeFailText() {
  return "✕ Stopped: every block was disturbed by noise, so einmessen couldn't get a clean measurement. Wait for a quiet moment (no talking, doors or traffic), then measure again. Nothing was saved.";
}
export const BLOCK_ONE_LEFT_TEXT = 'Only one undisturbed block: lower accuracy. Measure again in a quiet moment if you can.';
export const BLOCK_LEVEL_CHANGED_TEXT = "✕ Stopped: the speaker's level changed during the measurement, so something in the chain changed (a fader, an amp, a gate). Nothing was saved. Check the chain, then run the level ladder and measure again.";

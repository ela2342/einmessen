// Plain-language texts for the engine's measurement codes (contracts/measurement.js MEASUREMENT_ERRORS / _WARNINGS). The
// contracts strings are engine descriptions with spec references; the UI never shows them (ux-spec §14 P1-3: no spec
// references in the UI). Pure: no DOM, no store (Node-testable). Texts reviewed by the UX Specialist.

import { REPORT_LINE, REPORT_TARGET } from './report.js';   // ux-spec §3.10 (10)
import { num } from './format.js';

const T = {
  // errors (the run is invalid or aborted)
  'input-clipping': (m) => {   // ux-spec v1.192/v1.193: a take warning (peak ≥ 0.99 FS), the take is kept and computed
    const p = Number.isFinite(m?.capture?.peakDbfs) ? m.capture.peakDbfs : Number.isFinite(m?.analysis?.peakDbfs) ? m.analysis.peakDbfs : null;
    return `! The mic input clipped${p !== null ? ` (peak ${num(p, 1)} dBFS)` : ''}: the result has extra distortion. Keep it if it looks fine, or lower the output level or the mic gain by about 6 dB and measure again.`;
  },
  'drift-uncertain': "! einmessen couldn't measure the clock drift between output and mic reliably, so it used its best estimate. That mostly affects the high frequencies: the higher the frequency, the less exact the result. Above 10 kHz it's marked preliminary.",   // ux-spec v1.193
  'clock-discontinuity': 'A clock slip or dropout was detected, or the mic moved during the run. Measure again.',
  // UX final texts after BUG-056 (worker-engine root cause: capture-late is ours, capture-gap is a real dropout)
  'capture-gap': (m) => (/microphone track ended/i.test(String(m?.message ?? m?.analysis?.errorMessages?.[0] ?? ''))
    ? 'The microphone disappeared during the recording (unplugged or switched off), so the run was discarded. Nothing was saved. Reconnect it, choose it again in Setup, then measure again.'
    : "The recording lost audio for a moment (a dropout in the audio stream), so the run was discarded. Nothing was saved. Possible causes: the computer was very busy, the audio interface or USB connection briefly dropped out, or the device's buffer is set very small. Close heavy apps or browser tabs, check the cable, then measure again. If it repeats, keep the session file and report it. " + REPORT_LINE),
  'capture-late': "einmessen started the recording too late. That's on our side, not your computer; nothing was saved. Measure again. If it repeats, keep the session file and report it. " + REPORT_LINE,
  'no-signal': 'No test signal found at the microphone: check the output routing, the mic and the input selection.',
  'latency-exceeds-postroll': 'The system delay is longer than the recording allows. Check for extra latency in the playback chain (large buffers, plug-ins).',
  'clock-slip-repaired': 'ⓘ A clock slip (one or more audio samples lost or doubled) was found and repaired. The loop during which it happened was left out; the rest of the take is used.',   // ux-spec v1.205 (E-104, note only)
  'lag-unreliable': 'ⓘ The timing could only be followed reliably in part of the take (under 80 %), so the clock-drift correction rests on less data. If the highs look off, measure again in a quieter moment.',   // ux-spec v1.204
  'arrival-spread': "! The speakers' arrival times differ by more than 0.5 s, which is unusual (a long delay somewhere in the chain?). The analysis continued; check the arrival times in the result.",   // ux-spec v1.192
  'arrival-before-window': 'The sound arrived earlier than the analysis allows. Measure again.',
  'no-valid-drift-channel': 'Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise.',
  'drift-not-determinable': 'The clock drift can’t be determined from one block. Measure with at least 2 blocks.',
  'recording-too-short': 'The recording is shorter than planned. Measure again.',
  'raw-input-not-confirmed': 'The browser didn’t confirm a raw mic input: echo cancellation, noise suppression or auto gain may be on, or the sample rate doesn’t match the session.',
  aborted: 'Stopped before the end; nothing was analysed.',
  'output-peak-tripped': (m) => {   // ux-spec v1.180 (BUG-129)
    const pk = m?.peakDbfs ?? m?.details?.peakDbfs, al = m?.allowedDbfs ?? m?.details?.allowedDbfs;
    const nums = Number.isFinite(pk) && Number.isFinite(al) ? ` (${num(pk, 1)} dBFS, allowed ${num(al, 1)} dBFS)` : '';
    return `einmessen's own output peaked higher than this run was checked for${nums}: a fault in einmessen, not in your chain. Keep the session file and report it; do the before-any-sound checklist again before measuring.`;
  },
  'gate-tripped': "einmessen's page stopped answering for a moment, so the output's safety gate muted the run to be safe. Close other heavy programs, then measure again.",   // ux-spec v1.178
  'watchdog-tripped': 'The acoustic watchdog muted the output: the mic heard much more than expected, or nothing at all.',
  'checks-stalled': 'The safety checks during playback stopped keeping up, so einmessen stopped to be safe. Close other heavy programs, then repeat.',   // ux-spec v1.148 (BUG-102)
  internal: 'Unexpected engine error. Measure again; if it repeats, keep the session file.',
  // warnings (analysed; results usable with care)
  'mic-resampled': 'The browser resampled the mic input; the drift correction takes care of it.',
  'drift-inconsistent': 'The clock drift differs between speakers by more than 0.5 ppm. Usually harmless; if it repeats, check that the devices run at their nominal rate.',
  'drift-residual-high': 'Some clock drift remains after the correction. Measure again; if it repeats, check the device rates.',
  'slip-detection-unreliable': "Couldn't fully check for a lost audio sample (the recording was noisy). The timing checks that did run were clean. The take is used.",   // hotfix-slip: a note only (ux-spec v1.190)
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
  // AD §106 WS-A (ux-spec v1.130: "position check", never "level check" = the ladder)
  'position-watch-failed': (m) => { const P = m && m.positionId ? m.positionId : 'this position';
    return `✕ Stopped: einmessen couldn't keep watching the speakers' level at the mic during this run (an internal error), so it stopped to be safe. Nothing was saved. Measure ${P} again; if it repeats, keep the session file and report it to ${REPORT_TARGET}.`; },
  'position-check-missing': (m) => { const P = m && m.positionId ? m.positionId : 'this position';   // ux-spec v1.132
    const outs = (m && m.analysis && Array.isArray(m.analysis.positionCheckMissing)) ? m.analysis.positionCheckMissing : [];
    const names = outs.map((o) => { const c = ((m && m.channels) || []).find((x) => x.out === o); return (c && (c.name || c.role)) || `output ${o + 1}`; });
    const who = names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} at ${P}` : P;
    return `! The position check for ${who} couldn't be completed (it compares the speaker's level here with the level check; often because the computer was busy right after the run). The take is used as measured; measuring ${P} again would confirm it.`; },   // ux-spec v1.192
  // E-94 (ux-spec v1.104/v1.116): position and chain checks, per driver from analysis.positionCheck / chainCheck
  'position-much-louder': (m) => positionLine('position-much-louder', m, 'positionCheck', (c) => c.verdict === 'much-louder'),
  'chain-changed-since-ladder': (m) => positionLine('chain-changed-since-ladder', m, 'chainCheck', (c) => Number.isFinite(c.deltaDb) && Number.isFinite(c.toleranceDb) && c.deltaDb > c.toleranceDb),
  'position-louder': (m) => positionLine('position-louder', m, 'positionCheck', (c) => c.verdict === 'louder'),
  'position-quieter': (m) => positionLine('position-quieter', m, 'positionCheck', (c) => c.verdict === 'quieter'),
  'position-unverified': (m) => positionLine('position-unverified', m, 'positionCheck', (c) => c.verdict === 'unverified'),
  'chain-louder-than-ladder': (m) => positionLine('chain-louder-than-ladder', m, 'chainCheck', (c) => Number.isFinite(c.deltaDb) && Number.isFinite(c.toleranceDb) && c.deltaDb > c.toleranceDb),   // ux-spec v1.192
  'chain-quieter-than-ladder': (m) => positionLine('chain-quieter-than-ladder', m, 'chainCheck', (c) => Number.isFinite(c.deltaDb) && Number.isFinite(c.toleranceDb) && c.deltaDb < -c.toleranceDb),
};

/** The drivers a check flags (names from the take's channels), as one line per code; a generic line without details. */
function positionLine(code, m, key, pick) {
  const per = m && m.analysis && m.analysis[key] ? m.analysis[key] : {};
  const chans = (m && m.channels) || [];
  const hits = Object.entries(per).filter(([, c]) => c && pick(c));
  const nameOf = (o) => { const c = chans.find((x) => x.out === Number(o)); return (c && (c.name || c.role)) || `output ${Number(o) + 1}`; };
  const pos = m && m.positionId ? m.positionId : null;
  if (!hits.length) return positionCheckText(code, { pos });
  return hits.map(([o, c]) => positionCheckText(code, { pos, driver: nameOf(o), x: c.deltaDb, tol: c.toleranceDb, atLadderPosition: m.meta ? m.meta.atLadderPosition : undefined })).join(' ');
}

/** Short labels for the warning chips on the result card. */
const SHORT = {
  'low-mic-snr': 'low mic SNR', 'channel-low-level': 'speaker level low', 'mic-resampled': 'mic resampled', 'drift-inconsistent': 'drift differs',
  'drift-residual-high': 'drift residual', 'slip-detection-unreliable': 'slip check incomplete', 'arrival-ambiguous': 'arrival ambiguous',
  'arrival-outside-window': 'arrival outside window', 'decay-longer-than-window': 'long decay', 'noise-from-ambient': 'noise from pre-roll',
  'noise-from-spare-row': 'noise from spare row', 'block-lag-step': 'timing jump',
  'position-watch-failed': 'position watch failed', 'position-check-missing': 'position not checked',
  'position-much-louder': 'position much louder', 'chain-changed-since-ladder': 'chain turned up', 'chain-louder-than-ladder': 'chain louder', 'clock-slip-repaired': 'slip repaired', 'lag-unreliable': 'timing partly tracked', 'drift-uncertain': 'drift uncertain', 'position-louder': 'position louder', 'position-quieter': 'position quieter',
  'position-unverified': 'position not compared', 'chain-quieter-than-ladder': 'chain quieter',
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
/** The chip label only when there is a real one (never the code made readable by replacing dashes). */
export function measurementCodeShortOrNull(code) { return Object.hasOwn(SHORT, code) ? SHORT[code] : null; }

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

/**
 * ux-spec v1.104/v1.115 (E-94, worker-engine S2 codes): position check and chain check lines, per driver. Values come from
 * analysis.positionCheck[out] / analysis.chainCheck[out]. Pure; wired when the S2 engine branch lands. (AE check pending.)
 * v = { pos: 'P3', driver: 'Main L', x (dB, magnitude), tol (dB), louder: boolean }
 */
export function positionCheckText(code, v = {}) {
  const x = Number.isFinite(v.x) ? num(Math.abs(v.x), 1) : '?', tol = Number.isFinite(v.tol) ? num(v.tol, 0) : '?';
  const P = v.pos || 'this position', D = v.driver || 'a speaker';
  switch (code) {
    case 'position-louder': return `ⓘ ${P} is ${x} dB louder for ${D} than where the level check ran. That's fine; if you moved much closer to a speaker, run the level check again.`;
    case 'position-quieter': return `ⓘ ${P} is ${x} dB quieter for ${D} than where the level check ran: less margin above the room, so consider more blocks.`;
    case 'position-unverified': return `ⓘ einmessen couldn't compare ${D}'s level at ${P} with the level check (too weak to tell); the usual safety checks still run.`;
    case 'position-much-louder': return `✕ Stopped: ${P} is ${x} dB louder for ${D} than where the level check ran, more than the safety margin allows. Nothing was saved. If you moved the mic much closer to a speaker, run the level check again; otherwise check whether an amplifier or fader was turned up.`;
    // v1.116 (AE): fires only when louder; quieter is only the warning below
    case 'chain-changed-since-ladder': return `✕ This take can't be used: ${D} played ${x} dB louder than the level check predicted for this level (more than ${tol} dB), so something in the chain was turned up (a fader, an amplifier). Nothing was saved. Check the chain, run the level check again, then measure ${P} again.`;
    case 'chain-louder-than-ladder': return `! ${D} played ${x} dB louder than the level check predicted for this level: the chain changed since the level check. Run the level check again if that wasn't intended.`;
    case 'chain-quieter-than-ladder': return `! ${D} played ${x} dB quieter than at the level check. If you turned something down on purpose${v.atLadderPosition === false ? ', or this position is simply farther from the speaker' : ''}, that's fine; otherwise check the chain.`;
    default: return null;
  }
}

/** Joint step (ladder): the mic-headroom info (ux-spec v1.105). */
/** BUG-125 (team-lead/AD; ux-spec v1.174): the joint step lowered the levels for another reason than mic headroom. */
export const jointLowerText = (x) => `ⓘ All speakers were turned down by ${Number.isFinite(x) ? num(Math.abs(x), 1) : '?'} dB together, because the level ladder stopped earlier with all of them playing at once than with each alone. Their balance stays the same; measure as usual.`;
export const micHeadroomText = (x) => `ⓘ All speakers were turned down by ${Number.isFinite(x) ? num(Math.abs(x), 1) : '?'} dB together, so the mic doesn't overload when they play at once; their balance stays the same.`;
/** US-023 sent-pane tooltip addition when a protection HP applies (ux-spec v1.116): x computed from the stimulus itself. */
export function sentHpNote(hpHz, xDb) {
  if (!Number.isFinite(hpHz) || !Number.isFinite(xDb)) return null;
  return `The bass below the protection high-pass (${Math.round(hpHz)} Hz) isn't sent, so this reads about ${num(Math.max(0, xDb), 1)} dB below the set level.`;
}
/** x for sentHpNote: the declared level minus the power sum of the stimulus bands (worker-engine stimulusBandSpectrum). */
export function sentDeficitDb(spec) {
  if (!spec || !spec.dbfs || !Number.isFinite(spec.levelDbfsRms)) return null;
  let p = 0; for (const d of spec.dbfs) if (Number.isFinite(d)) p += 10 ** (d / 10);
  return p > 0 ? spec.levelDbfsRms - 10 * Math.log10(p) : null;
}


const invalidWhy = (m) => [...new Set((m?.analysis?.errors || []).map((e) => measurementCodeShort(e)))].join(', ') || 'no result';
/** ux-spec v1.194 §10.3.2: the Keep tooltip value for an invalid run. */
export function invalidKeepTip(m) { return `Keeps this run as a record. It's invalid (${invalidWhy(m)}) and has no curves, so designs can't use it; the position's active take stays as it was.`; }
/** ux-spec v1.194 §10.3.2: an invalid take can be kept (as a record); it shows its reason. */
export function invalidTakeText(m) {
  const why = invalidWhy(m);
  return `✕ Measurement invalid (${why}): it has no curves, so designs can't use it. Redo it, or keep it as a record.`;
}

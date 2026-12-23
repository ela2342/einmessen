// Live-analysis event shapes (architecture §13.1/§13.2/§14): typedefs only. The data is transient (display only, never
// stored as measurement data), so there is no validator; engine (src/engine/live/) and UI share these definitions.

/** Live layers the live worker accepts. */
export const LIVE_LAYER_NAMES = Object.freeze(['slm', 'rta', 'programme-rta', 'programme-slm', 'programme-diff', 'tf']);

/**
 * @typedef {object} LiveChunk  capture/programme port message
 * @property {'chunk'} type
 * @property {number} frame  first frame on the AudioContext clock
 * @property {Float32Array} data  channel 0 (mic) / first programme channel
 * @property {Float32Array[]} [channels]  programme port: one array per selected channel (same length as data)
 */

/**
 * @typedef {object} RtaEvent  layer 'rta' | 'programme-rta'
 * @property {'rta'|'programme-rta'} layer
 * @property {'mic'|'programme'} [source]
 * @property {0|1|'sum'} [channel]  programme: input channel index into the selection, or 'sum' = power sum L+R
 * @property {Float32Array} fHz
 * @property {Float32Array|null} dbfs  band levels (mic: calibrated if a cal is set; programme: "dBFS (electrical)")
 * @property {Float32Array|null} peakDbfs
 * @property {Uint8Array} resolutionLimited
 * @property {number} bands  1|3|6|12|24 (1/b octave)
 * @property {'A'|'C'|'Z'} weighting
 * @property {string} averaging
 * @property {boolean} calibrated
 * @property {string|null} micCalSha
 * @property {string} [unitLabel]  programme: 'dBFS (electrical)'
 * @property {number} at  stream time (s)
 * @property {number} dropped  frames lost since the last event
 */

/**
 * @typedef {object} SlmEvent  layer 'slm' (mic)
 * @property {'slm'} layer
 * @property {'A'|'C'|'Z'} weighting
 * @property {'F'|'S'} timeWeighting
 * @property {number} levelDbfs
 * @property {number} leqDbfs
 * @property {Object<string, {dbfs: number, partial: boolean}>} leqT
 * @property {number} lcpeakDbfs
 * @property {number} peakRecentDbfs
 * @property {number|null} splOffsetDb  E-80: dB to add to the (un-calibrated) dBFS values; null = dBFS only
 * @property {'provisional'|'verified'|null} splStatus
 * @property {string[]} splWarnings  'mic-gain-mismatch' | 'mic-gain-unknown' | 'spl-verification-other-cal' | 'spl-verification-other-input'
 * @property {number} leq10sDbfs  Leq over the last 10 s (the LCeq readout with weighting C)
 * @property {boolean} leq10sPartial
 * @property {null|{levelDb: number, leqDb: number, leq10sDb: number, leq10sPartial: boolean, lcpeakDb: number,
 *                  leqT: Object<string, {db: number, partial: boolean}>}} spl  display only; every safety value stays dBFS
 */

/**
 * @typedef {object} ProgrammeLevelEvent  layer 'programme-slm' (AE: unweighted, no A/C on an electrical signal)
 * @property {'programme-slm'} layer
 * @property {'programme'} source
 * @property {'F'|'S'} timeWeighting
 * @property {Array<{channel: number, levelDbfs: number, leqDbfs: number, samplePeakDbfs: number, truePeakDbtp: number,
 *                   peakRecentDbfs: number, ownOutput: boolean}>} perChannel
 * @property {number} truePeakDbtp  max over the channels since reset (4× oversampled, BS.1770 style)
 * @property {string} unitLabel  'dBFS (electrical)'
 */

/**
 * @typedef {object} ProgrammeDiffEvent  layer 'programme-diff' (P1, AE: approximate power ratio mic/programme)
 * @property {'programme-diff'} layer
 * @property {Float32Array} fHz  1/6-oct centres
 * @property {Float32Array} diffDb  normalised (median 200 Hz–2 kHz → 0 dB); NaN = hidden band
 * @property {number|null} offsetDb  the removed normalisation offset
 * @property {Uint8Array} hidden  bit 1 = too little programme (< max − 50 dB), bit 2 = mic < ambient + 10 dB
 * @property {number} tauS
 * @property {boolean} settled  ≥ tau seconds of both streams averaged
 * @property {string[]} warnings  'ambient-stale' | 'ambient-missing' | 'ambient-mismatch' | 'capture-gap'
 * @property {boolean} calibrated
 * @property {string} label  'approximate (power ratio)'
 */

/**
 * @typedef {object} RoomNoise  shared room-noise result (engine/roomnoise.js NoiseEstimator): Setup recordRoomNoise
 *   (10 s, bands 3 = programSpectrum's 31 centres → session.roomNoise) and live.captureAmbient (10 s, bands 6, programme-diff)
 * @property {number} dbfsRms
 * @property {Float32Array} spectrum  band levels, dBFS (RTA estimator, Z, 'inf' average)
 * @property {Float32Array} fHz
 * @property {3|6} bands
 * @property {boolean} calibrated
 * @property {string|null} micCalSha
 * @property {string} at  ISO time (stale after 30 min for the diff)
 * @property {number} durationS
 */

/** TF event: see src/engine/live/tf.js read() (US-007). */

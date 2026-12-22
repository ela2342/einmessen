// WAV writer (IEEE float 32-bit, any length, n channels; D-005) + reader (for import and tests).
// Pure: no DOM. Samples are written little-endian explicitly (DataView), independent of platform endianness.
// Header: RIFF/WAVE, `fmt ` (18 bytes, WAVE_FORMAT_IEEE_FLOAT = 3, cbSize 0), `fact` (sample frames), `data`.

export class WavError extends Error {
  constructor(code, message) { super(message || code); this.name = 'WavError'; this.code = code; }
}

const FMT_PCM = 1, FMT_FLOAT = 3, FMT_EXTENSIBLE = 0xfffe;
const CHUNK = 1 << 16;   // frames per Blob part
export const HEADER_BYTES = 58;

function ascii(dv, off, s) { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); }

/** Header bytes (58) for a float32 WAV with `nch` channels and `frames` sample frames (architecture §6: fmt 18 + fact). */
export function wavHeader(nch, frames, sampleRate) {
  const dataBytes = frames * nch * 4;
  const dv = new DataView(new ArrayBuffer(HEADER_BYTES));
  ascii(dv, 0, 'RIFF'); dv.setUint32(4, HEADER_BYTES - 8 + dataBytes, true); ascii(dv, 8, 'WAVE');
  ascii(dv, 12, 'fmt '); dv.setUint32(16, 18, true);
  dv.setUint16(20, FMT_FLOAT, true); dv.setUint16(22, nch, true); dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * nch * 4, true); dv.setUint16(32, nch * 4, true); dv.setUint16(34, 32, true);
  dv.setUint16(36, 0, true);                                   // cbSize = 0
  ascii(dv, 38, 'fact'); dv.setUint32(42, 4, true); dv.setUint32(46, frames, true);
  ascii(dv, 50, 'data'); dv.setUint32(54, dataBytes, true);
  return new Uint8Array(dv.buffer);
}

/**
 * Encode channels as a 32-bit float WAV. Values are written as-is (no normalisation, no clipping).
 * @param {Float32Array[]} channels  equal lengths, ≥ 1 channel
 * @param {number} sampleRate
 * @returns {Blob} audio/wav
 */
export function encodeWavFloat32(channels, sampleRate) {
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 0xffff) throw new WavError('bad-channels', 'need 1…65535 channels');
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new WavError('bad-rate', `invalid sample rate ${sampleRate}`);
  const nch = channels.length, frames = channels[0].length;
  for (const c of channels) {
    if (!(c instanceof Float32Array)) throw new WavError('bad-channels', 'channels must be Float32Array');
    if (c.length !== frames) throw new WavError('bad-channels', 'channels differ in length');
  }
  if (HEADER_BYTES - 8 + frames * nch * 4 > 0xffffffff) throw new WavError('too-large', 'WAV > 4 GB');
  const parts = [wavHeader(nch, frames, sampleRate)];
  for (let f0 = 0; f0 < frames; f0 += CHUNK) {
    const n = Math.min(CHUNK, frames - f0);
    const dv = new DataView(new ArrayBuffer(n * nch * 4));
    for (let i = 0; i < n; i++) for (let c = 0; c < nch; c++) dv.setFloat32((i * nch + c) * 4, channels[c][f0 + i], true);
    parts.push(dv.buffer);
  }
  return new Blob(parts, { type: 'audio/wav' });
}

/**
 * Decode a WAV: PCM 16/24/32-bit, IEEE float 32/64-bit, WAVE_FORMAT_EXTENSIBLE with either subformat.
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {{ sampleRate: number, format: 'float'|'pcm', bitsPerSample: number, channels: Float32Array[] }}
 */
export function decodeWav(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (o) => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  if (u8.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new WavError('not-wav', 'not a RIFF/WAVE file');
  let p = 12, fmt = null, data = null;
  while (p + 8 <= u8.length) {
    const id = tag(p), size = dv.getUint32(p + 4, true), body = p + 8;
    if (id === 'fmt ') {
      let code = dv.getUint16(body, true);
      const bits = dv.getUint16(body + 14, true);
      if (code === FMT_EXTENSIBLE && size >= 40) code = dv.getUint16(body + 24, true);   // first 2 bytes of the subformat GUID
      fmt = { code, nch: dv.getUint16(body + 2, true), sampleRate: dv.getUint32(body + 4, true), blockAlign: dv.getUint16(body + 12, true), bits };
    } else if (id === 'data') {
      data = { off: body, size: Math.min(size, u8.length - body) };
    }
    p = body + size + (size & 1);
  }
  if (!fmt) throw new WavError('no-fmt', 'WAV has no fmt chunk');
  if (!data) throw new WavError('no-data', 'WAV has no data chunk');
  const { code, nch, bits, blockAlign } = fmt;
  const bytesPer = bits / 8;
  const ok = (code === FMT_FLOAT && (bits === 32 || bits === 64)) || (code === FMT_PCM && (bits === 16 || bits === 24 || bits === 32));
  if (!ok || nch < 1 || blockAlign !== nch * bytesPer) throw new WavError('unsupported', `unsupported WAV format ${code}/${bits} bit`);
  const frames = Math.floor(data.size / blockAlign);
  const channels = Array.from({ length: nch }, () => new Float32Array(frames));
  let read;
  if (code === FMT_FLOAT) read = bits === 32 ? (o) => dv.getFloat32(o, true) : (o) => dv.getFloat64(o, true);
  else if (bits === 16) read = (o) => dv.getInt16(o, true) / 32768;
  else if (bits === 24) read = (o) => (((dv.getUint8(o + 2) << 24) | (dv.getUint8(o + 1) << 16) | (dv.getUint8(o) << 8)) >> 8) / 8388608;
  else read = (o) => dv.getInt32(o, true) / 2147483648;
  for (let i = 0; i < frames; i++) {
    const base = data.off + i * blockAlign;
    for (let c = 0; c < nch; c++) channels[c][i] = read(base + c * bytesPer);
  }
  return { sampleRate: fmt.sampleRate, format: code === FMT_FLOAT ? 'float' : 'pcm', bitsPerSample: bits, channels };
}

// Store-only zip writer/reader (architecture §6). No compression, no ZIP64, UTF-8 names.
// The writer builds a Blob from parts, so large entries (raw recordings, long filters) are never copied into one string.
// Pure: no DOM, runs unchanged in Node (Blob is global there) and in the browser.

const MAX_U32 = 0xffffffff;

let CRC_TABLE = null;
function crcTable() {
  if (CRC_TABLE) return CRC_TABLE;
  CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
  }
  return CRC_TABLE;
}

/** CRC-32 (IEEE 802.3) of a byte array; `crc` continues a previous value. */
export function crc32(bytes, crc = 0) {
  const t = crcTable();
  let c = (crc ^ MAX_U32) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ MAX_U32) >>> 0;
}

export class ZipError extends Error {
  constructor(code, message) { super(message || code); this.name = 'ZipError'; this.code = code; }
}

function dosDateTime(date) {
  const y = Math.max(1980, date.getFullYear());
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

async function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data && typeof data.arrayBuffer === 'function') return new Uint8Array(await data.arrayBuffer());
  throw new ZipError('bad-entry', 'zip entry data must be bytes, a string or a Blob');
}

/**
 * Build a store-only zip.
 * @param {Array<{name: string, data: Uint8Array|ArrayBufferView|ArrayBuffer|Blob|string}>} entries
 * @param {{ date?: Date }} [opts]  date for all entries (deterministic output in tests)
 * @returns {Promise<Blob>} application/zip
 */
export async function writeZip(entries, { date = new Date() } = {}) {
  if (entries.length > 0xffff) throw new ZipError('too-many-entries', 'more than 65535 zip entries (no ZIP64)');
  const enc = new TextEncoder();
  const { time, day } = dosDateTime(date);
  const parts = [], central = [];
  const seen = new Set();
  let offset = 0;
  for (const e of entries) {
    if (!e.name || e.name.startsWith('/') || e.name.includes('\\') || e.name.split('/').includes('..')) {
      throw new ZipError('bad-name', `invalid zip entry name: ${e.name}`);
    }
    if (seen.has(e.name)) throw new ZipError('duplicate-name', `duplicate zip entry: ${e.name}`);
    seen.add(e.name);
    const name = enc.encode(e.name);
    const bytes = await toBytes(e.data);
    const size = bytes.length, crc = crc32(bytes);
    if (size >= MAX_U32 || offset + size + 30 + name.length >= MAX_U32) throw new ZipError('too-large', 'zip > 4 GB (no ZIP64)');
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, day, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, name, bytes);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, time, true); ch.setUint16(14, day, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true); ch.setUint16(32, 0, true);
    ch.setUint16(34, 0, true); ch.setUint16(36, 0, true); ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.byteLength, 0);
  if (offset + cdSize + 22 >= MAX_U32) throw new ZipError('too-large', 'zip > 4 GB (no ZIP64)');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

/**
 * Read a store-only zip (as written by writeZip; also any zip whose entries are stored, method 0).
 * Verifies every CRC. Entry bytes are views into the input buffer (no copy).
 * @param {ArrayBuffer|Uint8Array} input
 * @returns {Map<string, Uint8Array>}
 */
export function readZip(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('not-a-zip', 'not a zip file (no end-of-central-directory record)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder('utf-8', { fatal: true });
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new ZipError('corrupt', 'corrupt central directory');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (method !== 0 || csize !== usize) throw new ZipError('compressed', `zip entry ${name} is compressed (only stored entries are supported)`);
    if (flags & 1) throw new ZipError('encrypted', `zip entry ${name} is encrypted`);
    if (dv.getUint32(lho, true) !== 0x04034b50) throw new ZipError('corrupt', `bad local header for ${name}`);
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    if (start + usize > u8.length) throw new ZipError('corrupt', `truncated entry ${name}`);
    const bytes = u8.subarray(start, start + usize);
    if (crc32(bytes) !== crc) throw new ZipError('crc', `CRC mismatch in ${name}`);
    out.set(name, bytes);
    p += 46 + nl + xl + cl;
  }
  return out;
}

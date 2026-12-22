// T1 tests for src/store/wav.js and src/store/zip.js (test-plan P-WAV, P-ZIP, A11).
import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeWavFloat32, decodeWav, WavError } from '../../../src/store/wav.js';
import { writeZip, readZip, crc32, ZipError } from '../../../src/store/zip.js';
import { mulberry32 } from '../../lib/rng.js';

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const randF32 = (n, seed) => { const u = mulberry32(seed); return Float32Array.from({ length: n }, () => (u() - 0.5) * 2); };

test('crc32 matches known vectors', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
  const a = new TextEncoder().encode('hello '), b = new TextEncoder().encode('world');
  assert.equal(crc32(b, crc32(a)), crc32(new TextEncoder().encode('hello world')));
});

test('WAV header fields are exact (float32, 2 ch, 48 kHz)', async () => {
  const l = randF32(1000, 1), r = randF32(1000, 2);
  const u8 = await bytesOf(encodeWavFloat32([l, r], 48000));
  const dv = new DataView(u8.buffer);
  const tag = (o) => String.fromCharCode(...u8.subarray(o, o + 4));
  assert.equal(u8.length, 58 + 1000 * 2 * 4);
  assert.equal(tag(0), 'RIFF'); assert.equal(dv.getUint32(4, true), u8.length - 8); assert.equal(tag(8), 'WAVE');
  assert.equal(tag(12), 'fmt '); assert.equal(dv.getUint32(16, true), 18, 'fmt chunk 18 bytes');
  assert.equal(dv.getUint16(20, true), 3, 'IEEE float');
  assert.equal(dv.getUint16(22, true), 2); assert.equal(dv.getUint32(24, true), 48000);
  assert.equal(dv.getUint32(28, true), 48000 * 8, 'byte rate'); assert.equal(dv.getUint16(32, true), 8, 'block align');
  assert.equal(dv.getUint16(34, true), 32); assert.equal(dv.getUint16(36, true), 0, 'cbSize');
  assert.equal(tag(38), 'fact'); assert.equal(dv.getUint32(42, true), 4); assert.equal(dv.getUint32(46, true), 1000);
  assert.equal(tag(50), 'data'); assert.equal(dv.getUint32(54, true), 8000);
  assert.equal(dv.getFloat32(58, true), l[0]); assert.equal(dv.getFloat32(62, true), r[0]);   // interleaved L, R
  assert.equal(dv.getFloat32(58 + 8 * 999 + 4, true), r[999]);
});

test('WAV round trip is bit-identical for a 57 600-tap stereo and mono filter (A11)', async () => {
  const taps = 57600;
  const l = randF32(taps, 3), r = randF32(taps, 4), sub = randF32(taps, 5);
  l[10] = 1e-38; l[11] = -0; l[12] = 3.4e38;   // denormal-ish, negative zero, large
  const st = decodeWav(await bytesOf(encodeWavFloat32([l, r], 48000)));
  assert.equal(st.sampleRate, 48000); assert.equal(st.format, 'float'); assert.equal(st.bitsPerSample, 32);
  assert.equal(st.channels.length, 2);
  assert.deepEqual(new Uint8Array(st.channels[0].buffer), new Uint8Array(l.buffer));
  assert.deepEqual(new Uint8Array(st.channels[1].buffer), new Uint8Array(r.buffer));
  const mo = decodeWav(await bytesOf(encodeWavFloat32([sub], 48000)));
  assert.equal(mo.channels.length, 1);
  assert.deepEqual(new Uint8Array(mo.channels[0].buffer), new Uint8Array(sub.buffer));
});

test('WAV writer refuses bad input', () => {
  assert.throws(() => encodeWavFloat32([], 48000), WavError);
  assert.throws(() => encodeWavFloat32([new Float32Array(3), new Float32Array(4)], 48000), WavError);
  assert.throws(() => encodeWavFloat32([new Float64Array(3)], 48000), WavError);
  assert.throws(() => encodeWavFloat32([new Float32Array(3)], 0), WavError);
});

test('WAV reader decodes PCM 16 (fmt 16) and refuses non-WAV', () => {
  const dv = new DataView(new ArrayBuffer(44 + 4));
  const s = (o, t) => { for (let i = 0; i < 4; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); dv.setUint32(4, 40, true); s(8, 'WAVE'); s(12, 'fmt '); dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 44100, true); dv.setUint32(28, 88200, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); s(36, 'data'); dv.setUint32(40, 4, true);
  dv.setInt16(44, -32768, true); dv.setInt16(46, 16384, true);
  const w = decodeWav(dv.buffer);
  assert.equal(w.sampleRate, 44100); assert.equal(w.format, 'pcm');
  assert.deepEqual([...w.channels[0]], [-1, 0.5]);
  assert.throws(() => decodeWav(new Uint8Array(20)), WavError);
});

test('zip round trip: names, bytes, CRCs; UTF-8 names', async () => {
  const big = new Uint8Array(randF32(300000, 6).buffer);
  const entries = [
    { name: 'meta.json', data: '{"a":1}' },
    { name: 'arrays/0.f32', data: big },
    { name: 'Ü-süß.txt', data: new Blob(['blob part ', 'two']) },
    { name: 'empty', data: new Uint8Array(0) },
  ];
  const z = await writeZip(entries, { date: new Date(2026, 11, 22, 12, 41, 30) });
  assert.equal(z.type, 'application/zip');
  const m = readZip(await z.arrayBuffer());
  assert.deepEqual([...m.keys()], entries.map((e) => e.name));
  assert.equal(new TextDecoder().decode(m.get('meta.json')), '{"a":1}');
  assert.deepEqual(m.get('arrays/0.f32'), big);
  assert.equal(new TextDecoder().decode(m.get('Ü-süß.txt')), 'blob part two');
  assert.equal(m.get('empty').length, 0);
});

test('zip output is deterministic for a fixed date', async () => {
  const e = [{ name: 'a', data: 'x' }];
  const d = new Date(2026, 0, 1);
  assert.deepEqual(await bytesOf(await writeZip(e, { date: d })), await bytesOf(await writeZip(e, { date: d })));
});

test('zip reader detects corruption; writer refuses bad names', async () => {
  const u8 = await bytesOf(await writeZip([{ name: 'a.bin', data: new Uint8Array([1, 2, 3, 4]) }]));
  const bad = u8.slice(); bad[30 + 5 + 1] ^= 0xff;   // flip a data byte
  assert.throws(() => readZip(bad), (e) => e instanceof ZipError && e.code === 'crc');
  assert.throws(() => readZip(new Uint8Array(100)), (e) => e.code === 'not-a-zip');
  for (const name of ['', '/abs', '../x', 'a/../b', 'a\\b']) {
    await assert.rejects(writeZip([{ name, data: 'x' }]), ZipError, name);
  }
  await assert.rejects(writeZip([{ name: 'a', data: 'x' }, { name: 'a', data: 'y' }]), (e) => e.code === 'duplicate-name');
});

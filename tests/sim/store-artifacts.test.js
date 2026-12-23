// QE: independent checks of src/store (US-005, P-WAV / P-ZIP / P-LONG / P-JSON; architecture A11, A13).
// JS side: produce artifacts with the store API and write them plus the raw expected float32 data to tests/reports/u3/.
// Python side (tests/py/validation/test_store_independent.py) re-reads them with scipy.io.wavfile and zipfile.
// Runs in the `sim` tier, which `node tests/run.js all` executes before `py`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeWavFloat32, decodeWav, writeZip, readZip, exportSession, importSession, buildFilterZip } from '../../src/store/index.js';
import { mulberry32 } from '../lib/rng.js';

const OUT = fileURLToPath(new URL('../reports/u3/', import.meta.url));
const FIX = fileURLToPath(new URL('../fixtures/rew/ref/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());
const f32file = (name, a) => writeFileSync(OUT + name, Buffer.from(a.buffer, a.byteOffset, a.byteLength));

// minimal RIFF float32 reader for the rew-api reference WAVs (independent of src/store)
function readRefWav(path) {
  const b = readFileSync(path), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12, nch = 0, data = null;
  while (i + 8 <= b.length) {
    const id = b.toString('ascii', i, i + 4), size = dv.getUint32(i + 4, true);
    if (id === 'fmt ') nch = dv.getUint16(i + 10, true);
    if (id === 'data') data = [i + 8, size];
    i += 8 + size + (size & 1);
  }
  const n = data[1] / 4 / nch, ch = Array.from({ length: nch }, () => new Float32Array(n));
  for (let k = 0; k < n; k++) for (let c = 0; c < nch; c++) ch[c][k] = dv.getFloat32(data[0] + 4 * (k * nch + c), true);
  return ch;
}

const haveRef = existsSync(FIX + 'FIR_EA_Tops.wav');
const synth = (n, seed) => { const u = mulberry32(seed), a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = (u() - 0.5) * Math.exp(-i / (n / 4)); return a; };

test('P-WAV: EA Tops (57600 taps, stereo) and Sub through encodeWavFloat32; decodeWav round trip bit-identical', { skip: !haveRef && 'REW fixtures missing' }, async () => {
  const [l, r] = readRefWav(FIX + 'FIR_EA_Tops.wav'), [s] = readRefWav(FIX + 'FIR_EA_Sub.wav');
  assert.equal(l.length, 57600);
  const tops = await bytes(encodeWavFloat32([l, r], 48000)), sub = await bytes(encodeWavFloat32([s], 48000));
  writeFileSync(OUT + 'EA_Tops.wav', tops); writeFileSync(OUT + 'EA_Sub.wav', sub);
  f32file('EA_L.f32', l); f32file('EA_R.f32', r); f32file('EA_Sub.f32', s);
  const d = decodeWav(tops.buffer);
  assert.equal(d.sampleRate, 48000);
  for (const [i, ref] of [l, r].entries()) assert.deepEqual(Buffer.from(d.channels[i].buffer), Buffer.from(ref.buffer));
});

test('P-LONG: 2^17-tap mono and 3-channel 1-sample edge cases', async () => {
  const long = synth(1 << 17, 7);
  writeFileSync(OUT + 'long_mono.wav', await bytes(encodeWavFloat32([long], 48000))); f32file('long_mono.f32', long);
  const tiny = [Float32Array.of(0.5), Float32Array.of(-0.25), Float32Array.of(0)];
  writeFileSync(OUT + 'tiny_3ch.wav', await bytes(encodeWavFloat32(tiny, 48000)));
});

test('P-ZIP: writeZip artifacts (binary, text, empty, nested name) + readZip round trip', async () => {
  const bin = synth(10000, 3), text = 'äöü ✓ einmessen\n'.repeat(50);
  const entries = [{ name: 'a/bin.f32', data: new Uint8Array(bin.buffer) }, { name: 'text.txt', data: text }, { name: 'empty.bin', data: new Uint8Array(0) }];
  const z = await bytes(await writeZip(entries, { date: new Date('2026-12-22T12:00:00Z') }));
  writeFileSync(OUT + 'misc.zip', z); f32file('misc_bin.f32', bin); writeFileSync(OUT + 'misc_text.txt', text);
  const m = await readZip(z.buffer);
  assert.equal(new TextDecoder().decode(m.get('text.txt')), text);
  assert.equal(m.get('empty.bin').length, 0);
});

test('P-ZIP/P-META: buildFilterZip for EA (tops-sub) is a valid zip with both WAVs + meta.json', { skip: !haveRef && 'REW fixtures missing' }, async () => {
  const [l, r] = readRefWav(FIX + 'FIR_EA_Tops.wav'), [s] = readRefWav(FIX + 'FIR_EA_Sub.wav');
  const flt = (role, out, taps) => ({ role, out, taps, sampleRate: 48000, preDelaySamples: 24000, lengthSamples: taps.length });
  const design = { label: 'EA', params: { name: 'EA', channels: [{ out: 0, role: 'L', kind: 'main', group: 'tops' }, { out: 1, role: 'R', kind: 'main', group: 'tops' }, { out: 2, role: 'Sub', kind: 'sub', group: 'sub' }] },   // legacy groups → FIR_EA_Tops/Sub (orchestrator)
    result: { filters: [flt('L', 0, l), flt('R', 1, r), flt('Sub', 2, s)], checks: { cutOnlyPass: true, cutOnlyTrimDb: 0 },
      latencyMs: { L: 500, R: 500, Sub: 500 }, latencyMaxMs: 500, makeupDb: 7.5, alignment: { subDelaySamples: 39, polarity: -1 } } };
  let res;
  // groups come from the session Setup (architecture §6 v1.1); legacy 'tops'/'sub' → FIR_EA_Tops/Sub (orchestrator)
  const session = { name: 'qe-u3', setup: { channels: design.params.channels.map((c) => ({ out: c.out, role: c.role, kind: c.kind, group: c.group })) } };
  try { res = await buildFilterZip(design, { session, subFeed: 'average', date: new Date('2026-12-22T12:00:00Z') }); }
  catch (e) { writeFileSync(OUT + 'filterzip_error.txt', String(e?.stack ?? e)); throw e; }
  writeFileSync(OUT + 'EA_filters.zip', await bytes(res.blob));
  writeFileSync(OUT + 'EA_filters_expected.json', JSON.stringify({ files: res.files, name: res.name }));
  const blocked = { ...design, result: { ...design.result, checks: { cutOnlyPass: false } } };
  await assert.rejects(buildFilterZip(blocked, { session: { name: 'x' }, subFeed: 'average' }), (e) => e.name === 'ExportError' && /cut-only/.test(e.code ?? e.message));
});

test('P-JSON: exportSession → importSession keeps typed arrays bit-identical (incl. NaN payload-free values, ±0, denormals)', async () => {
  const f32 = Float32Array.of(0, -0, 1e-45, -3.4028234663852886e38, 1.5, Number.NaN);
  const f64 = Float64Array.of(-0, 5e-324, Math.PI, Number.MAX_VALUE, -1e-300);
  const data = { session: { id: 's1', name: 'qe' }, measurements: [{ id: 'm1', sessionId: 's1', channels: [{ role: 'L', ir: f32, t0S: -1.0000341582691123 }] }],
    designs: [], micCals: [], extra64: f64 };
  let exp;
  try { exp = await exportSession(data, { includeRecordings: true, date: new Date('2026-12-22T12:00:00Z') }); }
  catch (e) { writeFileSync(OUT + 'session_error.txt', String(e?.stack ?? e)); throw e; }
  const buf = await bytes(exp.blob);
  writeFileSync(OUT + 'session.json', buf);
  const back = importSession(buf.buffer, { existingIds: new Set(), validate: false });
  const ir = (back.data ?? back).measurements[0].channels[0].ir;
  assert.ok(ir instanceof Float32Array, 'ir type');
  assert.deepEqual(Buffer.from(ir.buffer, ir.byteOffset, ir.byteLength), Buffer.from(f32.buffer));
  assert.equal((back.data ?? back).measurements[0].channels[0].t0S, -1.0000341582691123);
});

// ---- US-005 at 44.1 / 96 kHz (D-035): export at the session rate; PV-9 re-validation over 0 … fs/2
function rateDesign(fs, { boostHz = null, mixRates = false } = {}) {
  const n = Math.round(0.2 * fs), pre = Math.round(0.005 * fs);
  const mk = (seed) => { const u = mulberry32(seed), a = new Float32Array(n); a[pre] = 0.5; for (let i = pre + 1; i < n; i++) a[i] = 0.02 * (u() - 0.5) * Math.exp(-(i - pre) / (0.01 * fs)); return a; };
  const taps = [mk(1), mk(2), mk(3)];
  if (boostHz) for (let i = 0; i < n; i++) taps[0][i] += 0.9 * Math.sin(2 * Math.PI * boostHz * i / fs) * Math.exp(-((i - n / 2) ** 2) / (2 * (0.02 * fs) ** 2));
  const flt = (role, out, t, rate) => ({ role, out, taps: t, sampleRate: rate, preDelaySamples: pre, lengthSamples: t.length });
  return { label: `R${fs}`, params: { name: `R${fs}`, channels: [{ out: 0, role: 'L', kind: 'main', group: 'tops' }, { out: 1, role: 'R', kind: 'main', group: 'tops' }, { out: 2, role: 'Sub', kind: 'sub', group: 'sub' }] },
    result: { filters: [flt('L', 0, taps[0], fs), flt('R', 1, taps[1], fs), flt('Sub', 2, taps[2], mixRates ? 48000 : fs)], checks: { cutOnlyPass: true, cutOnlyTrimDb: 0 },
      latencyMs: { L: pre / fs * 1e3, R: pre / fs * 1e3, Sub: pre / fs * 1e3 }, latencyMaxMs: pre / fs * 1e3, makeupDb: 0, alignment: { subDelaySamples: 0, polarity: 1 } } };
}

for (const fs of [44100, 96000]) {
  test(`US-005 at ${fs} Hz: filter zip written at the session rate; taps written as float32 raw data`, async () => {
    const design = rateDesign(fs);
    const session = { name: `qe-rate-${fs}`, setup: { channels: design.params.channels } };
    const res = await buildFilterZip(design, { session, subFeed: 'average', date: new Date('2026-12-23T00:00:00Z') });
    writeFileSync(OUT + `rate_${fs}.zip`, await bytes(res.blob));
    for (const f of design.result.filters) f32file(`rate_${fs}_${f.role}.f32`, f.taps);
  });
  test(`US-005 at ${fs} Hz: PV-9 refuses a boost above 20 kHz (checked up to fs/2) and mixed rates`, async () => {
    const session = { name: 'x', setup: { channels: rateDesign(fs).params.channels } };
    await assert.rejects(buildFilterZip(rateDesign(fs, { boostHz: 21000 }), { session, subFeed: 'average' }), (e) => e.name === 'ExportError' && /max gain/.test(e.message) && /2[01][0-9]{3}\.[0-9] Hz/.test(e.message), 'boost at 21 kHz');
    await assert.rejects(buildFilterZip(rateDesign(fs, { mixRates: true }), { session, subFeed: 'average' }), (e) => e.name === 'ExportError' && /sample rate/.test(e.message), 'mixed rates');
  });
}

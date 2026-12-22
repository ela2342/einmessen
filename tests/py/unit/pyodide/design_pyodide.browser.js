// Pyodide parity for einmessen_design (D4): the same package, run through the real design client + worker, must
// reproduce FIR_EA_* (preset dj) and FIR_EA0_* (preset live) within the A8 tolerances (audio-engineer 2026-12-22).
// Page: /tests/py/unit/pyodide/design_pyodide.html — results in window.__testResults (QE harness).
// Network: none if vendor/pyodide/ exists; otherwise Pyodide comes from the CDN (reported as source 'cdn').
import { test } from '../../../browser/harness.js';
import { fixtureExists, loadJSON, loadRewSet } from '../../../lib/fixtures.js';
import { createDesignClient } from '../../../../src/design/client.js';

const TAP_REL = 1e-6;
const CAL_ID = 'umik1-7161942';
const client = createDesignClient();
const statuses = [];
client.on('status', (s) => statuses.push(s.status));
const FIX = new URL('../../../fixtures/', import.meta.url);

async function bytes(rel) {
  const r = await fetch(new URL(rel, FIX));
  if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
  return r.arrayBuffer();
}

// Same rule as einmessen_design.spectra.parse_cal_text / design_fir.load_cal.
function parseCal(text) {
  const f = [], db = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.replace(/,/g, ' ').trim().split(/\s+/);
    if (p.length >= 2 && /^[0-9]/.test(p[0])) { f.push(Number(p[0])); db.push(Number(p[1])); }
  }
  return { id: CAL_ID, f: Float64Array.from(f), db: Float64Array.from(db), sha256: null, orientation: 0 };
}

function readWavF32(buf) {
  const dv = new DataView(buf); let i = 12, fmt = null, data = null;
  while (i + 8 <= buf.byteLength) {
    const id = String.fromCharCode(...new Uint8Array(buf, i, 4)), size = dv.getUint32(i + 4, true);
    if (id === 'fmt ') fmt = { tag: dv.getUint16(i + 8, true), nch: dv.getUint16(i + 10, true), sr: dv.getUint32(i + 12, true), bits: dv.getUint16(i + 22, true) };
    if (id === 'data') data = [i + 8, size];
    i += 8 + size + (size & 1);
  }
  if (!fmt || fmt.tag !== 3 || fmt.bits !== 32) throw new Error('not float32 WAV');
  const n = data[1] / 4 / fmt.nch, ch = Array.from({ length: fmt.nch }, () => new Float32Array(n));
  for (let k = 0; k < n; k++) for (let c = 0; c < fmt.nch; c++) ch[c][k] = dv.getFloat32(data[0] + 4 * (k * fmt.nch + c), true);
  return { sr: fmt.sr, ch };
}

function toMeasurements(set, sessionId) {
  const byPos = new Map();
  const roles = { L: [0, 'main'], R: [1, 'main'], Sub: [2, 'sub'] };
  for (const it of set.items) {
    if (!byPos.has(it.position)) byPos.set(it.position, []);
    const [out, kind] = roles[it.channel];
    byPos.get(it.position).push({ out, role: it.channel, kind, ir: Float32Array.from(it.ir), t0S: it.t0,
      sigma2Raw: null, ambientNoiseRaw: null, blocks: 0, quality: null });
  }
  return [...byPos].map(([positionId, channels]) => ({
    schemaVersion: 1, id: `${sessionId}:${positionId}`, sessionId, positionId, createdAt: null, source: 'rew-import',
    status: 'ok', sampleRate: set.sr, plan: null, analysis: null, capture: null, recording: null, timeRefS: 0,
    micCalId: CAL_ID,
    channels: channels.sort((a, b) => a.out - b.out),
  }));
}

const need = ['rew/new/manifest.json', 'rew/old/manifest.json', 'rew/ref/FIR_EA_Tops.wav', 'private/7161942.txt'];
const skipData = async () => {
  for (const f of need) if (!(await fixtureExists(f))) return `fixture missing: tests/fixtures/${f}`;
  return false;
};

test('design: getPresets works without loading Pyodide', async () => {
  const p = await client.getPresets();
  if (client.status !== 'idle') throw new Error(`status ${client.status} after getPresets`);
  if (p.dj.name !== 'EA' || p['dj-lowlatency'].name !== 'EA0' || p['dj-lowlatency'].fir.preS !== 0.05
    || p.live.crossover.phase !== 'minimum' || p.live.fir.preS !== 0.002) throw new Error('unexpected presets');
  return { presets: Object.keys(p) };
});

test('design: Pyodide loads lazily, package imports', async () => {
  const t0 = performance.now();
  const info = await client.load();
  const v = await client.version();
  return { ...info, designVersion: v.version, loadMs: Math.round(performance.now() - t0), statuses: [...statuses] };
});

let roll = null, cal = null;
test('design: roll-off model from the old seat (Pyodide)', async () => {
  cal = parseCal(new TextDecoder('latin1').decode(await bytes('private/7161942.txt')));
  const presets = await client.getPresets();
  await client.loadMeasurements('old', toMeasurements(await loadRewSet('old'), 'old'), cal);
  roll = await client.rolloffModel('old', { ...presets.dj, micCalId: CAL_ID }, 5);
  if (!(roll.db instanceof Float64Array) || roll.db.length !== roll.f.length) throw new Error('roll-off model shape/dtype');
  return { points: roll.db.length };
}, { skip: skipData });

for (const [variant, presetName] of [['EA', 'dj'], ['EA0', 'dj-lowlatency']]) {
  test(`design: ${presetName} reproduces FIR_${variant}_* in Pyodide (A8)`, async () => {
    if (!roll) throw new Error('roll-off model missing (previous test failed)');
    const presets = await client.getPresets();
    const golden = await loadJSON(`rew/golden_${variant}.json`).catch(() => null);
    const p = presets[presetName];
    p.micCalId = CAL_ID;
    p.phaseCorrection.modelSource = 'override';
    p.phaseCorrection.modelOverride = roll;
    await client.loadMeasurements('new', toMeasurements(await loadRewSet('new'), 'new'), cal);
    const t0 = performance.now();
    const res = await client.run(p, { diagnostics: true });
    const runMs = Math.round(performance.now() - t0);
    const tops = readWavF32(await bytes(`rew/ref/FIR_${variant}_Tops.wav`));
    const sub = readWavF32(await bytes(`rew/ref/FIR_${variant}_Sub.wav`));
    const ref = { L: tops.ch[0], R: tops.ch[1], Sub: sub.ch[0] };
    const info = { runMs, pythonMs: Math.round(res.runtimeMs), delay: res.alignment.subDelaySamples,
      polarity: res.alignment.polarity, L0: res.level.targetLevelDb, maxGainDb: res.checks.maxGainDb, tapRel: {},
      trimDb: res.checks.cutOnlyTrimDb, makeupDb: res.makeupDb, preRinging: res.preRinging,
      // D-PAR (AD T-12): float64 taps and the discrete decisions, for the QE's native comparison
      dipMaskSum: Object.fromEntries(Object.entries(res.diagnostics.dipMask).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0)])),
      levelMaskSum: Object.fromEntries(Object.entries(res.diagnostics.levelMask).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0)])) };
    window.__designParity = window.__designParity || {};
    window.__designParity[variant] = { taps64: res.diagnostics.tapsFloat64, dipMask: res.diagnostics.dipMask,
      levelMask: res.diagnostics.levelMask, level: res.level, alignment: { delay: info.delay, polarity: info.polarity } };
    if (!res.checks.cutOnlyPass) throw new Error('cut-only failed');
    for (const f of res.filters) {
      const w = ref[f.role];
      if (!(f.taps instanceof Float32Array)) throw new Error(`${f.role}: taps not Float32Array`);
      if (f.taps.length !== w.length) throw new Error(`${f.role}: length ${f.taps.length} vs ${w.length}`);
      let d = 0, pk = 0;
      for (let k = 0; k < w.length; k++) { d = Math.max(d, Math.abs(f.taps[k] - w[k])); pk = Math.max(pk, Math.abs(w[k])); }
      info.tapRel[f.role] = d / pk;
      if (d / pk > TAP_REL) throw new Error(`${f.role}: max|Δtap|/peak ${d / pk}`);
    }
    if (golden) {
      if (golden.delay !== info.delay || golden.pol !== info.polarity) throw new Error(`alignment ${info.delay}/${info.polarity} vs golden ${golden.delay}/${golden.pol}`);
      if (Math.abs(golden.L0 - info.L0) > 0.01) throw new Error(`L0 ${info.L0} vs golden ${golden.L0}`);
    }
    if (runMs > 30000) throw new Error(`design run ${runMs} ms > 30 s (A15)`);
    return info;
  }, { skip: skipData });
}

test('design: abort = hard cancel, client recovers', async () => {
  const presets = await client.getPresets();
  const ac = new AbortController();
  const low = presets['dj-lowlatency'];
  const p = client.run({ ...low, micCalId: CAL_ID, phaseCorrection: { ...low.phaseCorrection, modelSource: 'self' } },
    { signal: ac.signal, sessionKey: 'new' });
  setTimeout(() => ac.abort(), 50);
  let aborted = false;
  try { await p; } catch (e) { aborted = e.name === 'AbortError'; }
  if (!aborted) throw new Error('run was not aborted');
  if (client.status !== 'idle') throw new Error(`status after abort: ${client.status}`);
  const t0 = performance.now();
  const res = await client.run({ ...low, micCalId: CAL_ID }, { sessionKey: 'new' });   // respawns + replays the session
  return { recoveredMs: Math.round(performance.now() - t0), filters: res.filters.length };
}, { skip: skipData });

// E-61d (Z wide) evidence: a recorded rig session's raw audio through the SHIPPED LiveCore, SLM Z (IEC) and Zwide, S, with
// the session's mic cal and input (so the same SPL offset as on the page), in 4096-frame chunks like the capture worklet.
// Writes JSON { offsetDb, latency, segments, series: { Z: [[at, levelDb, E, n, weighting, band]], Zwide: […] } } for
// zwide_check.py: E = the meter's running energy sum (dBFS², the same sum its Leq is made of), n = its sample count, so
// zwide_check can form exact window Leqs (test tooling: it reads the meter's sum/n, which the event carries only as a ratio).
// No device, no network.
//   node tests/live/slm_compare/zwide_replay.mjs <session base (…/slm-<ts>, without .jsonl)> <out.json> [cal file]
import { readFileSync, writeFileSync } from 'node:fs';
import { LiveCore } from '../../../src/engine/live/live.js';
import { parseMicCal } from '../../../src/engine/cal.js';

const [base, outPath, calArg] = process.argv.slice(2);
if (!base || !outPath) { console.error('usage: zwide_replay.mjs <session base> <out.json> [cal file]'); process.exit(2); }
const meta = JSON.parse(readFileSync(base + '.jsonl', 'utf8').split('\n', 1)[0]);
if (meta.kind !== 'meta') throw new Error('the session log must start with its meta record');
const calPath = calArg ?? new URL(`../../fixtures/mic/${meta.calName}`, import.meta.url);
const micCal = parseMicCal(readFileSync(calPath, 'latin1'), meta.calName);
const buf = readFileSync(base + '.f32'), audio = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const idx = readFileSync(base + '.f32.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const series = { Z: [], Zwide: [] };
const core = new LiveCore({
  fs: meta.fs,
  emit: (id, e) => { const m = core.subs.get(id).inst; if (e.spl) series[id].push([e.at, e.spl.levelDb, m.sum, m.n, e.weighting, e.band]); },
});
for (const w of ['Z', 'Zwide']) core.subscribe(w, { layer: 'slm', weighting: w, timeWeighting: 'S' });
core.setMicCal(micCal, meta.input);
for (const e of idx) {
  for (let i = 0; i < e.n; i += 4096) {
    const n = Math.min(4096, e.n - i);
    core.push(e.frame + i, audio.subarray(e.offsetSamples + i, e.offsetSamples + i + n));
  }
}
// the meter's n-th output sample is the cal-shape FIR's output, centred L/2 samples earlier on the input (linear phase)
const latency = Object.fromEntries(Object.keys(series).map((id) => [id, core.subs.get(id).inst.g?.L / 2 ?? 0]));
writeFileSync(outPath, JSON.stringify({ fs: meta.fs, offsetDb: core.splOffsetDb, sessionOffsetDb: meta.splOffsetDb, latency, chunks: idx.map((e) => [e.frame, e.n]), series }));
console.log(`zwide_replay: ${series.Z.length} + ${series.Zwide.length} readings, SPL offset ${core.splOffsetDb?.toFixed(3)} dB (session ${meta.splOffsetDb?.toFixed(3)})`);

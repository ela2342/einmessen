// Offline replay for the SLM comparison rig: a recorded (or synthetic) session's raw audio through the SAME einmessen
// path as the page (RigCore = the shipped LiveCore + cal), in 4096-frame chunks like the capture worklet. Writes the
// records as JSONL (meta, em, clock with a synthetic wall clock = frame time). No audio device, no network.
//   node tests/live/slm_compare/replay.mjs <session.f32> <session.f32.jsonl> <calText file | -> <fs> <out.jsonl> [device label]
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { RigCore } from './rigcore.js';

const [f32, idxPath, calPath, fsArg, outPath, label = 'replay'] = process.argv.slice(2);
const fs = Number(fsArg);
const buf = readFileSync(f32);
const audio = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const idx = readFileSync(idxPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const calText = calPath === '-' ? null : readFileSync(calPath, 'latin1');
const core = new RigCore({ fs, calText, calName: calPath === '-' ? '' : calPath.split('/').pop(), input: { label, channel: 0 } });
writeFileSync(outPath, JSON.stringify({ ...core.meta, device: label, session: 'replay' }) + '\n');
const CH = 4096;
for (const e of idx) {
  for (let i = 0; i < e.n; i += CH) {
    const n = Math.min(CH, e.n - i), frame = e.frame + i;
    core.push(frame, audio.subarray(e.offsetSamples + i, e.offsetSamples + i + n), ((frame + n) / fs) * 1000);
  }
  appendFileSync(outPath, core.drain().map((r) => JSON.stringify(r)).join('\n') + '\n');
}

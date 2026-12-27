// (c) drift: correct the simulated mic signal with the engine's own resampler (src/engine/dsp/resample.js, E-27).
import { resampleDrift } from '../../../src/engine/dsp/resample.js';
import { readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2];
for (const ppm of [20, 100]) {
  const b = readFileSync(`${dir}/mic_${ppm}.f64`); const y = new Float64Array(b.buffer, b.byteOffset, b.length / 8);
  const out = resampleDrift(y, ppm * 1e-6, 0); writeFileSync(`${dir}/cor_${ppm}.f64`, Buffer.from(out.buffer));
  const e = readFileSync(`${dir}/eps_${ppm}.f64`).readDoubleLE(0);                 // the drift read from the recording
  const out2 = resampleDrift(y, e, 0); writeFileSync(`${dir}/core_${ppm}.f64`, Buffer.from(out2.buffer));
}

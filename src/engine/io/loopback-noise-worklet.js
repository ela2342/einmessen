// QE loopback mode: the simulated room's noise source (AudioWorklet, audio thread). Seeded white or pink (Paul Kellet's
// filter) noise at rmsDbfs, optionally modulated like sim-room noiseModulation: a = norm · 10^(d·sin(2π·modHz·t)),
// d = depthDb/20, norm so the long-term RMS stays rmsDbfs. No inputs; one mono output into the room's mic sum only.

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Node-importable (tests import every src/engine module): the base class and registerProcessor exist only in a worklet scope.
const Processor = globalThis.AudioWorkletProcessor ?? class {};

class LoopbackNoise extends Processor {
  constructor({ processorOptions: o = {} } = {}) {
    super();
    this.rnd = mulberry32(o.seed ?? 11); this.pink = (o.color ?? 'white') === 'pink';
    this.b = new Float64Array(7); this.n = 0;
    this.d = o.modulated ? (o.depthDb ?? 15) / 20 : 0; this.w = 2 * Math.PI * (o.modHz ?? 3) / sampleRate;
    let s = 0; const K = 4096; for (let i = 0; i < K; i++) s += Math.pow(10, 2 * this.d * Math.sin(2 * Math.PI * i / K));
    this.norm = this.d ? 1 / Math.sqrt(s / K) : 1;
    // calibrate the raw generator's RMS once (seeded copy), so the output is rmsDbfs
    const save = this.rnd; this.rnd = mulberry32((o.seed ?? 11) ^ 0x5bd1e995);
    let e = 0; const M = 1 << 16; for (let i = 0; i < M; i++) { const v = this.raw(); e += v * v; }
    this.rnd = save; this.b.fill(0);
    this.k = Math.pow(10, (o.rmsDbfs ?? -100) / 20) / Math.sqrt(e / M);
  }
  raw() {
    const w = 2 * this.rnd() - 1;
    if (!this.pink) return w;
    const b = this.b;
    b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759; b[2] = 0.969 * b[2] + w * 0.153852;
    b[3] = 0.8665 * b[3] + w * 0.3104856; b[4] = 0.55 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.016898;
    const v = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362; b[6] = w * 0.115926;
    return v;
  }
  process(_inputs, outputs) {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++, this.n++) {
      const m = this.d ? this.norm * Math.pow(10, this.d * Math.sin(this.w * this.n)) : 1;
      out[i] = this.k * m * this.raw();
    }
    return true;
  }
}
if (typeof globalThis.registerProcessor === 'function') globalThis.registerProcessor('einmessen-loopback-noise', LoopbackNoise);

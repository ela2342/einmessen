// US-008 convolution preview, engine side (architecture §12, design-spec F-100…F-105, D-036/D-037, AD PV-1…PV-9;
// AE + QE consulted). Render offline → verify → play. The UI never builds audio graphs.
//
//  render({ design, topology, source: { kind: 'pink', levelDbfsRms, durationS }, sampleRate })
//    - re-validates the taps (contracts/taps.js; cutOnlyPass is only a hint), the topology (no errors), every route gain
//      ≤ 0 dB, the design rate = the context rate; source kind 'pink' only ('multinoise' → 'preview-source-kind',
//      'file'/'device' → 'source-not-available', US-009); 1…30 s;
//    - source = E-03 periodic pink per INPUT with distinct seeds at ≤ min(level, −35 − 10·log10(n_max), cap − 10·log10(n_max)),
//      n_max = the largest number of inputs feeding one driver; 50 ms raised-cosine source fades BEFORE the convolution;
//    - E-70 (AE 2026-12-23, option a): the source gets a RAMP LEAD-IN of the same pink before the requested duration —
//      as long as the strictRamp ramp from −50 dBFS to the highest possible output power sum (source level + 10·log10 n_max
//      per output, + 10·log10 n_outputs; RA-7),
//      so the requested duration plays at the target level; source.leadIn: false omits it (atRig with a confirmed set:
//      the UI's choice; the governor still ramps whatever it plays, E-70). provenance.leadInS, render.leadInFrames;
//    - render length = lead-in + duration + the longest filter; OfflineAudioContext in the browser (Σ routed inputs → mono GainNode
//      → ConvolverNode, disableNormalization asserted → merger(out)), the exact float64 convolution in Node/sim;
//    - the result is frozen and BRANDED (preview-brand.js: WeakSet + byte checksum recomputed at every check).
//  play(render, { adapter, ladder, design, topology }) — the render must belong to this design and topology (fingerprints),
//    then the normal adapter.play() (governor F-102 byte checks, gate, fades, STOP, watchdogs; a ladder handle covering
//    every output is required: 'preview-needs-ladder').
//  toWav(render) → ArrayBuffer (float32 WAV, no output).
// An injected renderer (tests) makes the render NON-DEPLOYABLE: the WebAudio adapter refuses it (QE condition 2).

import { SafetyError } from './safety-error.js';
import { STRICT_POLICY } from './safety-policy.js';
import { brandRender, verifyRender, bufferChecksum } from './preview-brand.js';
import { validateFilterSet } from '../../contracts/taps.js';
import { validateTopology } from '../../contracts/session.js';
import { channelStimulus } from '../stimulus.js';
import { fftConvolve } from './sim-room.js';
import { requiredStimulusHpHz } from '../plan.js';
import { PERIOD_SAMPLES_BY_RATE } from '../../contracts/constants.js';
import { thirdOctaveEnergies } from './preview-shape.js';
import { nextPow2 } from '../dsp/fft.js';
import { strictPreambleS } from './adapter.js';

export const PREVIEW_MIN_S = 1, PREVIEW_MAX_S = 30;                    // AE Q3
export const PREVIEW_SOURCE_FADE_S = 0.05;
export const PREVIEW_SEED_BASE = 9001;
const db10 = (x) => 10 * Math.log10(Math.max(x, 1e-300));

/** Pure reference for the F-100 equivalence test: exact float64 convolution, full length (input + taps − 1). */
export function previewReference(input, taps) { return fftConvolve(input, taps); }

function hashString(str) { let h = 0x811c9dc5 >>> 0; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0; return h; }
export function designFingerprint(design) {
  const taps = new Map((design?.filters ?? []).map((f, i) => [i, f.taps instanceof Float32Array ? f.taps : new Float32Array(0)]));
  return `${hashString(JSON.stringify((design?.filters ?? []).map((f) => [f.driver ?? null, f.out, f.role, f.sampleRate, f.lengthSamples])))}:${bufferChecksum(taps)}`;
}
export function topologyFingerprint(t) {
  return String(hashString(JSON.stringify({ d: (t?.drivers ?? []).map((d) => [d.id, d.out, d.trimDb, d.way ?? null, d.protectionHpHz ?? null]),
    r: (t?.routes ?? []).map((r) => [r.input, r.driver, r.gainDb]), i: (t?.inputs ?? []).map((i) => i.id) })));
}

/**
 * The preview source per input (F-101/F-105a): E-03 pink with a distinct seed per input index, excerpt scaled so its
 * RMS between the 50 ms raised-cosine source fades = level. Shared by render() and the governor's RT-1 HP mask.
 */
export function previewInputs(topology, { level, n, fs }) {
  const L = PERIOD_SAMPLES_BY_RATE[fs], F = Math.round(PREVIEW_SOURCE_FADE_S * fs);
  const inputs = new Map(), seeds = {};
  topology.inputs.forEach((inp, i) => {
    const seed = PREVIEW_SEED_BASE + 17 * i;                           // distinct seed per input (uncorrelated sum)
    const st = channelStimulus({ seed, L, fs, bandHz: [16, 21000], levelDbfsRms: level });
    // F-105a (AE, AD PV-12): scale the excerpt so its RMS between the source fades = the declared level exactly (as E-03.7a)
    let ss = 0; for (let k = F; k < n - F; k++) { const v = st.period[k % L]; ss += v * v; }
    const g = Math.pow(10, level / 20) / Math.sqrt(ss / (n - 2 * F));
    const x = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const w = k < F ? 0.5 - 0.5 * Math.cos(Math.PI * k / F) : k >= n - F ? 0.5 - 0.5 * Math.cos(Math.PI * (n - 1 - k) / F) : 1;
      x[k] = st.period[k % L] * g * w;                                 // raised-cosine source fades before the convolution
    }
    inputs.set(inp.id, x); seeds[inp.id] = st.seed;
  });
  return { inputs, seeds };
}

/** RT-1: the routed source mix Σ g·x_i of output `out` regenerated from a render's provenance and a topology. */
export function previewMix(topology, provenance, out) {
  const fs = provenance.sampleRate, n = Math.round(((provenance.leadInS ?? 0) + provenance.durationS) * fs);
  const { inputs } = previewInputs(topology, { level: provenance.sourceLevelDbfs, n, fs });
  const mix = new Float64Array(n);
  for (const d of topology.drivers.filter((x) => x.out === out))
    for (const r of topology.routes.filter((x) => x.driver === d.id)) { const x = inputs.get(r.input), g = Math.pow(10, r.gainDb / 20); for (let i = 0; i < n; i++) mix[i] += g * x[i]; }
  return mix;
}

/** Largest number of inputs feeding one driver, and the source level rule (F-101 / §12.2). */
export const PREVIEW_DEFAULT_LEVEL_DBFS = -35;                       // E-90: the default stays −35 (− 10·log10 n_max); higher only by choice
export function sourceLevelRule(topology, capDbfsRms = STRICT_POLICY.capDbfsRms) {
  const per = new Map();
  for (const r of topology.routes) per.set(r.driver, (per.get(r.driver) ?? 0) + 1);
  const nMax = Math.max(1, ...per.values());
  return { nMax, maxLevelDbfs: capDbfsRms - 10 * Math.log10(nMax) };   // E-90: per input ≤ cap − 10·log10 n_max
}

function exactRenderer({ length, inputs, drivers }) {
  const out = new Map();
  for (const d of drivers) {
    const sum = new Float64Array(inputs.values().next().value.length);
    for (const r of d.routes) { const x = inputs.get(r.input), g = Math.pow(10, r.gainDb / 20); for (let i = 0; i < x.length; i++) sum[i] += g * x[i]; }
    const y = fftConvolve(sum, d.taps), o = new Float32Array(length);
    for (let i = 0; i < length && i < y.length; i++) o[i] = y[i];
    out.set(d.out, o);
  }
  return out;
}

async function offlineRenderer({ fs, length, inputs, drivers }) {
  const nCh = Math.max(...drivers.map((d) => d.out)) + 1;
  const ctx = new OfflineAudioContext({ numberOfChannels: nCh, length, sampleRate: fs });
  ctx.destination.channelCount = nCh; ctx.destination.channelCountMode = 'explicit'; ctx.destination.channelInterpretation = 'discrete';
  const merger = new ChannelMergerNode(ctx, { numberOfInputs: nCh });
  merger.connect(ctx.destination);
  const srcs = new Map();
  for (const [id, x] of inputs) {
    const b = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: fs }); b.copyToChannel(x, 0);
    const s = new AudioBufferSourceNode(ctx, { buffer: b, channelCount: 1, channelCountMode: 'explicit' }); srcs.set(id, s);
  }
  for (const d of drivers) {
    const mono = { channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'discrete' };
    const sum = new GainNode(ctx, { gain: 1, ...mono });
    for (const r of d.routes) {
      const g = Math.pow(10, r.gainDb / 20);
      if (!(g <= 1)) throw new SafetyError('route-gain', 'route gain > 0 dB in the render graph');
      const rg = new GainNode(ctx, { gain: g, ...mono }); srcs.get(r.input).connect(rg); rg.connect(sum);
    }
    const ir = new AudioBuffer({ length: d.taps.length, numberOfChannels: 1, sampleRate: fs }); ir.copyToChannel(d.taps, 0);
    const conv = new ConvolverNode(ctx, { buffer: ir, disableNormalization: true, ...mono });
    if (conv.normalize !== false) throw new SafetyError('render-graph', 'ConvolverNode normalisation is on (PV-4)');
    sum.connect(conv); conv.connect(merger, 0, d.out);
  }
  for (const s of srcs.values()) s.start(0);
  const buf = await ctx.startRendering(), out = new Map();
  for (const d of drivers) out.set(d.out, Float32Array.from(buf.getChannelData(d.out)));
  return out;
}

/**
 * Render a preview. opts.renderer (tests only) → non-deployable render. Returns a frozen branded render:
 * { buffers: Map<out, Float32Array>, rms: {out: dBFS}, peak: {out: dBFS}, sampleRate, provenance }.
 */
export async function render({ design, topology, source, sampleRate, capDbfsRms = STRICT_POLICY.capDbfsRms, renderer = null }) {
  if (!source || source.kind === 'file' || source.kind === 'device') throw new SafetyError('source-not-available', 'file/device sources come with US-009 (D-036)');
  if (source.kind !== 'pink') throw new SafetyError('preview-source-kind', "preview source must be 'pink' (uncorrelated pink per input, AE)");
  const durationS = source.durationS;
  if (!(durationS >= PREVIEW_MIN_S && durationS <= PREVIEW_MAX_S)) throw new SafetyError('preview-duration', `preview duration must be ${PREVIEW_MIN_S}…${PREVIEW_MAX_S} s`);
  const fs = sampleRate;
  const fv = validateFilterSet(design);
  if (!fv.ok) throw new SafetyError('taps-invalid', `taps re-validation failed (PV-9): ${fv.problems.join('; ')}`);
  if (design.filters.some((f) => f.sampleRate !== fs)) throw new SafetyError('sample-rate', `design rate ≠ context rate ${fs} (PV-5)`);
  const issues = validateTopology(topology).filter((i) => i.severity === 'error');
  if (issues.length) throw new SafetyError('topology-invalid', `topology: ${issues.map((i) => i.code).join(', ')}`);
  if (topology.routes.some((r) => !(r.gainDb <= 0))) throw new SafetyError('route-gain', 'a route gain is > 0 dB (D-037)');
  const { nMax, maxLevelDbfs } = sourceLevelRule(topology, capDbfsRms);
  // F-105b / D-016 §2 (team-lead, AE): reject, never clamp. Omitted level → the −35 default (−35 − 10·log10 n_max); an explicit level above the rule level → refused.
  if (source.levelDbfsRms !== undefined && !(source.levelDbfsRms <= maxLevelDbfs))
    throw new SafetyError('level-above-cap', `preview source level ${source.levelDbfsRms} dBFS > allowed ${maxLevelDbfs.toFixed(2)} dBFS (cap − 10·log10 n_max, n_max ${nMax}; F-105b, E-90)`,
      { requested: source.levelDbfsRms, cap: maxLevelDbfs });
  const level = source.levelDbfsRms ?? Math.min(maxLevelDbfs, PREVIEW_DEFAULT_LEVEL_DBFS - 10 * Math.log10(nMax));   // omitted → the −35 default
  // drivers with routes need a filter
  const routed = topology.drivers.filter((d) => topology.routes.some((r) => r.driver === d.id));
  const drivers = routed.map((d) => {
    const f = design.filters.find((x) => x.driver === d.id) ?? design.filters.find((x) => x.driver === undefined && x.out === d.out);
    if (!f) throw new SafetyError('taps-invalid', `no filter for driver ${d.id}`);
    return { id: d.id, out: d.out, taps: f.taps, routes: topology.routes.filter((r) => r.driver === d.id).map((r) => ({ input: r.input, gainDb: r.gainDb })),
             kind: d.way === 'sub' ? 'sub' : 'main', trimDb: d.trimDb ?? 0, stimulusHpHz: requiredStimulusHpHz(d, topology) };
  });
  if (source.leadIn !== undefined && typeof source.leadIn !== 'boolean') throw new SafetyError('preview-duration', 'source.leadIn must be a boolean');
  // the bound for the governor's ramp (RA-7: from the power SUM of the outputs): every output ≤ level + 10·log10 n_max
  const leadInFrames = source.leadIn === false ? 0 : Math.round(strictPreambleS(level + 10 * Math.log10(nMax) + 10 * Math.log10(new Set(drivers.map((d) => d.out)).size), fs) * fs);
  const leadInS = leadInFrames / fs;
  const n = leadInFrames + Math.round(durationS * fs), length = n + Math.max(...drivers.map((d) => d.taps.length));
  const { inputs, seeds } = previewInputs(topology, { level, n, fs });
  const job = { fs, length, inputs, drivers: drivers.map((d) => ({ out: d.out, taps: d.taps, routes: d.routes })) };
  const deployable = renderer === null;
  const fn = renderer ?? (typeof OfflineAudioContext === 'function' ? offlineRenderer : exactRenderer);
  const buffers = await fn(job);
  const rms = {}, peak = {};
  for (const [out, b] of buffers) {
    let s = 0, p = 0; for (let i = 0; i < b.length; i++) { s += b[i] * b[i]; const a = Math.abs(b[i]); if (a > p) p = a; if (!(a <= 1e9)) throw new SafetyError('render-invalid', 'non-finite rendered sample'); }
    if (b.length !== length) throw new SafetyError('render-invalid', 'rendered length mismatch');
    rms[out] = db10(s / n); peak[out] = 20 * Math.log10(Math.max(p, 1e-15));
  }
  const perOut = {};
  for (const d of drivers) perOut[d.out] = { driverId: d.id, kind: d.kind, trimDb: d.trimDb, stimulusHpHz: d.stimulusHpHz };
  const provenance = Object.freeze({ kind: 'preview-render', designFingerprint: designFingerprint(design), topologyFingerprint: topologyFingerprint(topology),
    sourceLevelDbfs: level, nMax, seeds: Object.freeze(seeds), durationS, leadInS, sampleRate: fs, perOut: Object.freeze(perOut) });
  // F-106 (1): source band energies of the actual routed input mix Σ g·x_i per output (the reference "gain ≤ 1" is tested against)
  const sourceBands = {};
  for (const d of drivers) {
    const mix = new Float64Array(n);
    for (const rt of d.routes) { const x = inputs.get(rt.input), g = Math.pow(10, rt.gainDb / 20); for (let i = 0; i < n; i++) mix[i] += g * x[i]; }
    sourceBands[d.out] = thirdOctaveEnergies(mix, fs, nextPow2(length)); // F-106 v1.20: same N as the output, N ≥ n + taps − 1 (linear)
  }
  const r = Object.freeze({ buffers: new Map(buffers), rms: Object.freeze(rms), peak: Object.freeze(peak), sampleRate: fs, lengthSamples: length, leadInFrames, provenance });
  return brandRender(r, { deployable, sourceBands });
}

/**
 * Play a branded render through the adapter's normal play() path. design/topology must be the ones it was rendered for.
 */
export function play(rendered, { adapter, ladder, design, topology, startFrame } = {}) {
  const info = verifyRender(rendered);                                 // brand + byte checksum, recomputed now
  if (adapter.kind === 'webaudio' && !info.deployable) throw new SafetyError('renderer-not-deployable', 'renders from an injected renderer cannot drive real output');
  const pv = rendered.provenance;
  if (designFingerprint(design) !== pv.designFingerprint || topologyFingerprint(topology) !== pv.topologyFingerprint)
    throw new SafetyError('preview-binding', 'the render belongs to a different design or topology');
  if (adapter.openInfo?.sampleRate !== rendered.sampleRate) throw new SafetyError('sample-rate', 'render rate ≠ context rate');
  const fs = rendered.sampleRate, n = rendered.lengthSamples, F = Math.round(0.05 * fs);
  const program = {
    signalType: 'pink', buffers: new Map([...rendered.buffers].map(([k, v]) => [k, Float32Array.from(v)])),
    levelDbfsRms: { ...rendered.rms }, periodSamples: PERIOD_SAMPLES_BY_RATE[fs], playFrames: n,
    fade: { fadeFrames: F, fadeInEndFrame: F, fadeOutStartFrame: n - F, endFrame: n }, loop: false,
    maxDurationS: Math.ceil(n / fs) + 1, sampleRate: fs, provenance: { kind: 'preview-render', render: rendered },
  };
  return adapter.play(program, { ladder, startFrame });
}

/** Float32 WAV (RIFF, format 3) of the render, channels 0…max(out); no output. */
export function toWav(rendered) {
  verifyRender(rendered);
  const outs = [...rendered.buffers.keys()], nCh = Math.max(...outs) + 1, n = rendered.lengthSamples;
  const bytes = 44 + n * nCh * 4, ab = new ArrayBuffer(bytes), v = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, bytes - 8, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 3, true); v.setUint16(22, nCh, true); v.setUint32(24, rendered.sampleRate, true);
  v.setUint32(28, rendered.sampleRate * nCh * 4, true); v.setUint16(32, nCh * 4, true); v.setUint16(34, 32, true);
  str(36, 'data'); v.setUint32(40, n * nCh * 4, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < nCh; c++) v.setFloat32(44 + (i * nCh + c) * 4, rendered.buffers.get(c)?.[i] ?? 0, true);
  return ab;
}

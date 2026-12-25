// A recording fake of the WebAudio graph API (Node tests of the loopback wiring): every node records its constructor
// options and connect() targets; AudioContext records its options; navigator.locks grants the lock; getUserMedia and
// enumerateDevices are counted (loopback must never call them). No audio is computed.
export function installFakeWebAudio({ search, port }) {
  const log = { contexts: [], nodes: [], connects: [], gum: 0, enumerate: 0, modules: [] };
  globalThis.window = globalThis;
  globalThis.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  globalThis.location = { search, port };
  globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    locks: { request: async (_n, _o, cb) => cb({}) },
    mediaDevices: { getUserMedia: async () => { log.gum++; throw new Error('getUserMedia touched'); }, enumerateDevices: async () => { log.enumerate++; return []; },
                    addEventListener() {}, removeEventListener() {} },
    permissions: { query: async () => ({ state: 'prompt' }) },
  } });
  class Node {
    constructor(ctx, opts = {}) { this.ctx = ctx; this.opts = opts; this.type = this.constructor.name; log.nodes.push(this); }
    connect(dst, out = 0, inp = 0) { log.connects.push({ from: this, to: dst, out, inp }); return dst; }
    disconnect() {}
  }
  const param = (v) => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {} });
  globalThis.GainNode = class GainNode extends Node { constructor(c, o) { super(c, o); this.gain = param(o?.gain ?? 1); } };
  globalThis.ChannelSplitterNode = class ChannelSplitterNode extends Node {};
  globalThis.ChannelMergerNode = class ChannelMergerNode extends Node {};
  globalThis.DelayNode = class DelayNode extends Node { constructor(c, o) { super(c, o); this.delayTime = param(o?.delayTime ?? 0); } };
  globalThis.BiquadFilterNode = class BiquadFilterNode extends Node {};
  globalThis.ConvolverNode = class ConvolverNode extends Node {};
  globalThis.AnalyserNode = class AnalyserNode extends Node {};
  globalThis.MediaStreamAudioSourceNode = class MediaStreamAudioSourceNode extends Node {};
  globalThis.AudioBufferSourceNode = class AudioBufferSourceNode extends Node { start() {} stop() {} };
  globalThis.AudioWorkletNode = class AudioWorkletNode extends Node {
    constructor(c, name, o) { super(c, o); this.name = name; this.numberOfOutputs = o?.numberOfOutputs ?? 1; this.port = { postMessage() {}, onmessage: null, start() {} }; }
  };
  globalThis.AudioBuffer = class AudioBuffer { constructor(o) { this.opts = o; this.length = o.length; } copyToChannel() {} getChannelData() { return new Float32Array(this.length); } };
  globalThis.AudioContext = class AudioContext {
    constructor(o = {}) {
      this.opts = o; log.contexts.push(this);
      // ignoreSinkId (AD PL-2): a browser that silently ignores the sinkId option reports the default device ''
      this.sinkId = globalThis.__fakeIgnoreSinkId ? '' : o.sinkId && typeof o.sinkId === 'object' ? { ...o.sinkId } : o.sinkId; this.sampleRate = o.sampleRate ?? 44100;
      this.currentTime = 0; this.state = 'running'; this.baseLatency = 0.005; this.outputLatency = 0;
      this.destination = { maxChannelCount: 2, connectedFrom: 0, kind: 'destination' };
      this.audioWorklet = { addModule: async (u) => { log.modules.push(String(u)); } };
    }
    async resume() { this.state = 'running'; } async close() { this.state = 'closed'; }
  };
  return log;
}

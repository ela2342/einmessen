// UI-side stand-in for the engine's AudioAdapter + SafetyGovernor (architecture §3.1) until E4 lands.
// It NEVER produces sound: no AudioContext, no getUserMedia. It mimics the interface and the strict policy so the UI
// flows (Tier A: STOP, band, level, checklist, start buttons) can be built and tested. Selected automatically when
// src/engine/index.js has no createAdapter; the status bar then shows "UI mock (no sound)".

export class MockSafetyError extends Error {
  constructor(code, message) { super(message || code); this.name = 'SafetyError'; this.code = code; }
}

const STRICT = Object.freeze({ kind: 'strict', capDbfsRms: -35, channels: [0, 1, 2], signalTypes: ['pink', 'multinoise'], outputLabelPatterns: ['^BlackHole'] });

export function createMockAdapter() {
  const listeners = { state: new Set(), error: new Set(), devicechange: new Set(), playing: new Set(), held: new Set() };
  let open = null, armedKey = null, current = null;
  const emit = (ev, x) => listeners[ev].forEach((cb) => cb(x));
  const governor = {
    policy: STRICT,
    get armed() { return armedKey !== null; },
    arm(deviceKey) { if (!open) throw new MockSafetyError('not-open', 'Open audio first.'); armedKey = deviceKey; },
    disarm() { armedKey = null; },
    /** Checks a play request like the real governor: reject, never clamp. Returns null or a SafetyError. */
    check(program) {
      if (!open) return new MockSafetyError('not-open', 'Audio is not open.');
      if (armedKey === null) return new MockSafetyError('not-armed', 'Complete the safety check first.');
      if (!STRICT.signalTypes.includes(program.signalType)) return new MockSafetyError('signal-type', `signal type ${program.signalType} not allowed`);
      for (const ch of program.channels) if (!STRICT.channels.includes(ch)) return new MockSafetyError('channel-not-allowed', `output channel ${ch + 1} is not allowed by the strict policy (channels 1–3 only)`);
      for (const l of Object.values(program.levelsDbfs)) if (l > STRICT.capDbfsRms + 1e-9) return new MockSafetyError('level-above-cap', `level ${l} dBFS above the cap ${STRICT.capDbfsRms}`);
      if (!new RegExp(STRICT.outputLabelPatterns[0]).test(open.outputLabel)) return new MockSafetyError('output-not-allowed', `output "${open.outputLabel}" is not allowed by the strict policy (BlackHole only)`);
      if (!(program.maxDurationS > 0 && program.maxDurationS <= 120)) return new MockSafetyError('duration', 'maxDurationS must be 0 < d ≤ 120 s');
      return null;
    },
  };
  return {
    kind: 'mock',
    governor,
    async listDevices() {
      return {
        outputs: [{ id: 'mock-bh16', label: 'BlackHole 16ch (mock)' }, { id: 'mock-usb', label: 'USBStreamer (mock)' }],
        inputs: [{ id: 'mock-umik', label: 'UMIK-1 (mock)' }],
      };
    },
    async open({ outputId, inputId }) {
      const devs = await this.listDevices();
      const out = devs.outputs.find((d) => d.id === outputId), inp = devs.inputs.find((d) => d.id === inputId);
      if (!out || !inp) throw new MockSafetyError('device-not-found', 'Device not found.');
      open = { outputLabel: out.label.replace(/ \(mock\)$/, ''), inputLabel: inp.label };
      armedKey = null;
      emit('state', 'open');
      return { sampleRate: 48000, maxOutChannels: 16, baseLatencyS: 0.0213, outputLatencyS: 0.03, rawInputOk: true,
        inputSettings: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, sampleRate: 48000, channelCount: 2 } };
    },
    async close() { this.stopAll(); open = null; armedKey = null; emit('state', 'closed'); },
    /** program: { signalType, channels: [out], levelsDbfs: { out: dB }, maxDurationS }. Throws on refusal. */
    play(program) {
      const err = governor.check(program);
      if (err) throw err;
      let resolve;
      const done = new Promise((r) => { resolve = r; });
      // BUG-047: the same 'playing' event shape as the engine adapters (checked levels = the levels this check accepted)
      const lv = { ...program.levelsDbfs };
      emit('playing', Object.freeze({ playing: true, kind: 'pink', outs: [...program.channels].sort((x, y) => x - y), levelDbfsRms: Object.freeze(lv), startFrame: 0, endFrame: Math.round(program.maxDurationS * 48000), chunk: 0 }));
      const t = setTimeout(() => { current = null; emit('playing', Object.freeze({ playing: false, reason: 'ended' })); resolve('ended'); }, program.maxDurationS * 1000);
      const pb = {
        startFrame: 0, durationFrames: Math.round(program.maxDurationS * 48000), done,
        setLevels(levels) { const e = governor.check({ ...program, levelsDbfs: levels }); if (e) throw e; program.levelsDbfs = levels;
          emit('playing', Object.freeze({ playing: true, kind: 'pink', outs: [...program.channels].sort((x, y) => x - y), levelDbfsRms: Object.freeze({ ...levels }), startFrame: 0, endFrame: 0, chunk: 0 })); },
        stop() { clearTimeout(t); if (current === pb) { current = null; emit('playing', Object.freeze({ playing: false, reason: 'stopped' })); } resolve('stopped'); },
      };
      current = pb;
      return pb;
    },
    meter(cb) {
      const id = setInterval(() => cb({ rmsDbfs: current ? -42 + Math.random() : -79 + Math.random(), peakDbfs: current ? -30 + Math.random() : -66 }), 100);
      return () => clearInterval(id);
    },
    stopAll() { if (current) current.stop(); },
    on(ev, cb) { listeners[ev].add(cb); return () => listeners[ev].delete(cb); },
  };
}

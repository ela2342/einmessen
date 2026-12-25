// Bridges the engine's AudioAdapter + SafetyGovernor (src/engine/index.js, architecture §3.1/§3.4) to the UI audio
// service's small interface (the same one mock-adapter.js implements). The engine stays the guard: every play goes
// through its governor.check() on the regenerated buffers. This file adds no safety of its own.

/** Policy reasons the UI can show BEFORE trying (start-button tooltips): pure, mirrors the policy fields. */
export function policyReason(policy, { outs = [], levelsDbfs = {}, signalType = 'pink', outputLabel, outputLabelAllowed }) {
  if (!policy.signalTypes.includes(signalType)) return `signal type ${signalType} is not allowed by the ${policy.kind} policy`;
  for (const o of outs) if (!policy.channels.includes(o)) return `output channel ${o + 1} is not allowed by the ${policy.kind} policy (channels ${policy.channels.map((c) => c + 1).join(', ')} only)`;
  for (const [o, l] of Object.entries(levelsDbfs)) if (l > policy.capDbfsRms + 1e-9) return `level ${l} dBFS RMS on channel ${Number(o) + 1} is above the cap ${policy.capDbfsRms}`;
  if (outputLabel !== undefined && outputLabelAllowed && !outputLabelAllowed(policy, outputLabel)) return `output “${outputLabel}” is not allowed by the ${policy.kind} policy`;
  return null;
}

/** opts (sim only): { room, speed } — the UI runs the sim in real time (speed 1) unless told otherwise (E2E: ?simspeed=). */
export async function createEngineBridge(eng, kind, opts = {}) {
  const { policy, reasons, unlockFileIgnored = false } = await eng.loadSafetyPolicy();
  const gov = new eng.SafetyGovernor({ policy });
  const a = eng.createAdapter(kind, kind === 'sim' ? { governor: gov, speed: opts.speed ?? 1, ...(opts.room ? { room: opts.room } : {}), ...(opts.userActivation ? { userActivation: opts.userActivation } : {}), ...(opts.liveStream ? { liveStream: opts.liveStream } : {}) } : { governor: gov });   // userActivation: test hook (sim only)
  let info = null;
  return {
    kind: a.kind,
    /** QE loopback mode: { room, outputs, unmodelled } (the simulated room behind the WebAudio adapter), else null. */
    get loopback() { return a.loopback ?? null; },
    policyReasons: reasons,
    unlockFileIgnored: !!unlockFileIgnored,   // D-058: local/safety-unlock.json exists but is ignored (strict only)
    governor: {
      policy,
      get armed() { return gov.armed; },
      // RT-1: the governor holds its own copy of the topology and derives the minimum stimulus HP per output from it
      arm(deviceKey, opts = {}) { gov.arm(a.deviceKey ? a.deviceKey() || deviceKey : deviceKey, opts); },
      setTopology: (t) => gov.setTopology(t),
      requiredHpByOutput: () => (typeof gov.requiredHpByOutput === 'function' ? gov.requiredHpByOutput() : null),
      get hasTopology() { return !!gov.hasTopology; },
      // §13.5 verify: which output feeds which playback-chain input (only while silent; a change disarms)
      setFeedMap: (m) => gov.setFeedMap(m),
      get feedMap() { return gov.feedMap || null; },
      verifyRouting: (inputId) => (typeof gov.verifyRouting === 'function' ? gov.verifyRouting(inputId) : null),
      disarm(reason) { gov.disarm(reason); },
      // D-056 step (b): the level above which a start needs a fresh chain attestation (the operator GO goes to raw.governor)
      /** SAFE-2 (architecture §3.1): the engine's power-limit estimate for an output, or null (display/ceiling only). */
      driverLimitEstimate: (out) => (typeof gov.driverLimitEstimate === 'function' ? gov.driverLimitEstimate(out) : null),
      /** D-065 BB-1: the governor's own black-box verdict for an output (display only; the engine enforces the cap). */
      isBlackBoxOutput: (out) => (typeof gov.isBlackBoxOutput === 'function' ? gov.isBlackBoxOutput(out) : null),
      get attestationAboveDbfsRms() { return Number.isFinite(gov.attestationAboveDbfsRms) ? gov.attestationAboveDbfsRms : (policy.attestationAboveDbfsRms ?? -35); },
      check(req) {
        if (!info) return Object.assign(new Error('Audio is not open.'), { code: 'not-open' });
        if (!gov.armed) return Object.assign(new Error('Complete the safety check first.'), { code: 'not-armed' });
        const r = policyReason(policy, { outs: req.channels, levelsDbfs: req.levelsDbfs, signalType: req.signalType,
          outputLabel: info.outputLabel, outputLabelAllowed: eng.outputLabelAllowed });
        return r ? Object.assign(new Error(r), { code: 'policy' }) : null;
      },
      on: (cb) => gov.on(cb),
      // architecture §11.2, display only (the governor enforces on every play)
      describePolicy: () => (typeof gov.describePolicy === 'function' ? gov.describePolicy() : null),
      allowedOutputs: (openInfo) => (typeof gov.allowedOutputs === 'function' ? gov.allowedOutputs(openInfo || info) : null),
    },
    listDevices: () => a.listDevices(),
    async open(o) { info = await a.open(o); return info; },
    async close() { info = null; return a.close(); },
    /** req: { signalType: 'pink', channels: [out], levelsDbfs: { out: dB }, maxDurationS }. Throws SafetyError on refusal. */
    play(req) {
      if (req.signalType !== 'pink' || req.channels.length !== 1) throw Object.assign(new Error('only single-channel pink here'), { code: 'program' });
      const out = req.channels[0];
      const program = eng.pinkProgram({ out, levelDbfsRms: req.levelsDbfs[out], durationS: req.maxDurationS, stimulusHpHz: req.stimulusHpHz ?? null });
      const pb = a.play(program, { ladder: req.ladder ?? null });   // WD-1: the engine resolves the watchdog expectation
      return {
        done: pb.done,
        stop: () => pb.stop(),
        // The engine's level is inside the buffer (E-03.7): no live level change. The service stops instead.
        setLevels() { throw Object.assign(new Error('The level is part of the generated buffer; the level check stops when you change it.'), { code: 'live-level-change' }); },
      };
    },
    meter: (cb) => a.meter(cb),
    stopAll: () => a.stopAll(),
    on: (ev, cb) => a.on(ev, cb),
    deviceKey: () => (a.deviceKey ? a.deviceKey() : null),
    /** IC-2/IC-4: the open output's identity { deviceId (the current sinkId), label } for confirmation bindings; null when closed. */
    outputIdentity: () => (typeof a.outputIdentity === 'function' ? a.outputIdentity() : null),
    /** D-056 (b): pull the chain-check GO file right before a SYNC start above the attestation level. Never throws. */
    prepareChainAttestation: async () => (typeof eng.prepareChainAttestation === 'function' ? eng.prepareChainAttestation(a) : { ok: false, why: 'this engine has no chain attestation' }),
    raw: a,
    engine: eng,
  };
}

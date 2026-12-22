# einmessen — project context

Read `README.md` first (goal, architecture, the owner's decisions).

## Related
- `../rew-api/design/METHOD.md` — the method developed with REW, with the rationale for every step. **The reference.**
- `../rew-api/scripts/design_fir.py` — numpy implementation of that method.
- `../mugge` — target system for re-integration. Its own team process applies there (`.claude/team/`); this
  directory is standalone. **Never access mugge's Pi from here.**
- mugge `src/room-correction/room_correction/` — pure numpy/scipy library (cut-only correction, crossover, verify,
  coeffs_store). Can be reused via Pyodide.

## Rules
- **Cut only, always.** No filter may be > 0 dB at any frequency (check after windowing as well).
- **Level safety:** every audio output has a hard cap, fade ramps and an emergency stop. The amp chain is far
  more powerful than needed. Warn the owner before anything produces sound; she chooses the level.
- Be clear about direct output to the USBStreamer: that bypasses REAPER's attenuation (−27/−25 dB).
- With ReaVerb **bypassed**, REAPER passes at 0 dB (the wet attenuation is gone too). Check the chain state before any output.
- Commit only when asked.

## ToDo
- [x] Spike T1, T3–T5 passed (2026-12-22, results in `spike/README.md`): browser-only works; T4 timing matches REW within 0.02 ms
- [x] Spike T2: Ch 1/2/3 play L/R/Sub correctly (owner, 2026-12-22)
- [x] Decided after the spike: browser-only (WebAudio + Pyodide), no helper needed
- [ ] Measurement engine: periodic multi-noise + Hadamard (+ cyclic prefix, drift correction from the spike), noise/coherence estimate from the
      segment-to-segment variation, transfer functions per channel, log sweep, acoustic timing reference; validate against REW (rew-api irs.npz, same positions)
- [ ] Bring over the rew-api pipeline (Pyodide), plus head-position weighting
- [ ] SPA views: setup/level, live TF + coherence, measurement wizard, results, variant comparison, export
- [ ] mugge adapter (signal-gen RPC with per-channel buffers, PCM v2 WebSocket); needs mugge US-121, US-160, US-171, F-037

# einmessen

Measure a PA in a room and compute correction filters for it, in the browser.

Standalone room-correction and speaker-management tool. It's meant to be re-integrated later into
[mugge](../mugge) (Raspberry Pi 5 + PipeWire live audio system) and builds on the method developed with REW in
[rew-api](../rew-api) (`design/METHOD.md`).

## Goal
- **Single-page app, no server component.** DSP runs in the browser: Python (numpy/scipy) via Pyodide, which
  reuses mugge's `room_correction` library and the rew-api pipeline. Offline-capable (PWA), because venues often
  have no internet.
- **Measure:** all speakers at once, with one periodic pink-noise sequence per channel and Hadamard sign patterns
  across periods for exact separation. Also log sweeps. Continuous dual-FFT transfer function with coherence
  (Smaart-like).
- **Calculate:** spatial power average, weighting towards the head position, cut-only correction, crossover,
  sub alignment (delay + polarity scan over all positions), optional low-end phase correction, verification.
- **Output:** one filter set per application (e.g. DJ: linear-phase crossover with phase correction; live: short
  minimum phase), as WAV/zip download or into mugge's filter store.

## Architecture
```
Browser (SPA/PWA)
 ├─ UI (views, plots)
 ├─ DSP: Pyodide (numpy/scipy)
 └─ Audio adapter
     ├─ WebAudio: output → interface (discrete channels), mic → getUserMedia (no processing)
     └─ mugge: signal-gen RPC + PCM WebSocket (re-integration; level cap, gate, lease stay with mugge)
```

## Decisions (owner, 2026-12-22)
- Strict **cut only** (gain ≤ 0 dB everywhere).
- **Different filter sets per application** are fine.
- **Pre-ringing** is acceptable where it's justified (the linear-phase crossover + low-end phase correction
  sounded clearly better in a listening test).
- **Long filters are fine** (57,600 taps / 1.2 s): there's plenty of compute. Latency (= the filter's pre-delay)
  is the limit, not CPU.

## Status
Spike (`spike/`): checks whether a browser-only app is workable at all. See `spike/README.md`.

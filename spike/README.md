# Spike: is a browser-only app workable?

Open `http://localhost:8765/` in **Chrome** (served by `python3 -m http.server --bind 127.0.0.1 8765 -d spike`).
`localhost` counts as a secure context, so mic access is allowed.

## Before each test
- REAPER routing as for the REW measurements: BlackHole 1/2 → "mixxx main out" → **Tops**, BlackHole 3 → "mixxx hp out" → **Sub**.
- A limiter in REAPER is recommended. The page starts at −45 dBFS RMS with a hard cap of −30 dBFS RMS.
- **STOP** (red) or **Esc** cuts all output with a 50 ms fade.
- REW must not be playing at the same time.

## Tests
| | What | Pass if |
|---|---|---|
| T1 | Output BlackHole, input UMIK-1, AudioContext at 48 kHz | 48000 Hz, maxChannelCount ≥ 3 |
| T2 | 1 s pink noise on exactly one channel | only the expected speaker plays (Ch 1 = L, 2 = R, 3 = Sub) |
| T3 | Mic settings + level meter | echoCancellation/noiseSuppression/autoGainControl = false, sampleRate 48000 |
| T4 | Periodic pink noise on 1,2,3 at once, Hadamard pattern over 4 segments, each segment 2 periods (cyclic prefix), B blocks (default 3 = 33 s) | peak/noise > 40 dB per channel; after drift correction stable lag across blocks (residual drift ≈ 0, spread < 1 sample) |
| T5 | Pyodide + numpy/scipy, benchmark of the core operations | load < ~30 s (once, then cached); operations in seconds, not minutes |

## How T4 works (validated by simulation)
1. Each channel plays its own periodic pink noise (L = 65536, random phases, its own seed).
2. Over 4 segments its sign follows a row of the Hadamard matrix. Each segment contains the sequence twice; only the
   second half is analysed (cyclic prefix), so delay + decay < 1.365 s can't spoil the separation.
3. Pass 1: lag per segment and channel → drift from a straight-line fit (median over channels). Pass 2: resample the
   recording by that drift (Lanczos-3), then exact Hadamard separation: H_c = (Σ ±Y_seg / 4) / X_c.
4. Simulation (`spike/sim_t4.js` (run: `nix shell nixpkgs#nodejs --command node spike/sim_t4.js`): 3 channels, 10 / 12.5 / 13.37 ms, 50 ppm drift, noise −30 dB): drift 50.01 ppm,
   delays to within 0.07 samples, peak/noise 61–72 dB. Without the cyclic prefix and drift correction: errors of
   ~5 samples and only ~30 dB separation.

## Interpreting T4
- **Delay** = everything from output to input: browser → BlackHole → REAPER (incl. the active FIR with 500 ms pre-delay) →
  USBStreamer → amp → air → UMIK-1 → browser. The absolute value isn't meaningful; the **differences between channels**
  and **stability over time** are.
- **Drift**: BlackHole/REAPER/USBStreamer and the UMIK-1 are separate clocks. Chrome resamples the mic into the
  AudioContext; any leftover drift shows up as a linear lag trend.
- **Peak/noise** is measured 0.68–1.23 s after the peak. With the phase-corrected sub filter (EA), its pre-ringing
  (up to 0.5 s before the peak) falls into that window circularly. So the sub's value is pessimistic.

## Result (2026-12-22, Mac + Chrome → BlackHole → REAPER, ReaVerbs bypassed = raw system, chain 0 dB)
| Test | Result |
|---|---|
| T1 | 48 kHz, BlackHole maxChannelCount 16 (8 used), sinkId works, baseLatency 21.3 ms |
| T2 | Ch 1/2/3 → L/R/Sub correct (confirmed by ear) |
| T3 | EC/NS/AGC = false (UMIK reports channelCount 2; channel 1 used) |
| T4 | drift 7.91 ppm (REW: 5–11 ppm), residual 0.1 ppm; jitter L/R ≤ 0.13 samples, sub 1.06; **Sub − L 0.407 ms, R − L −0.015 ms** (REW at the same seat, measured one after another: 0.425 / 0.003 ms); peak/noise L/R 37–40 dB, sub 24–26 dB |
| T5 | Pyodide 1.9 s + numpy/scipy 1.1 s; 21 × rfft 2^18 36 ms, smoothing 28 ms, cepstrum min-phase 22 ms, alignment scan 26 ms |

**Verdict:** browser-only works. Timing and drift match REW, three channels simultaneously in 33 s.
Open: −45 dBFS RMS is close to the room noise (more level/blocks give more separation). The sub noise metric is too pessimistic
(the window 0.68–1.23 s after the peak contains the room's bass decay) → in the engine, estimate noise from the segment-to-segment
variation or from the area before the arrival.
**Safety:** with ReaVerb bypassed, REAPER passes at 0 dB (instead of wet −19.5 / −11.5 dB).

### Run 2 (−35 dBFS RMS, room quieter: mic idle −79 instead of −66.5 dBFS RMS)
| | L | R | Sub |
|---|---|---|---|
| drift (pass 1) | 8.07 ppm (run 1: 7.91) | | |
| lag spread over 3 blocks | 0.11 samples | 0.17 | 0.65 |
| peak/noise block-to-block (per block → mean of 3) | 56.4 → 61.2 dB | 55.3 → 60.1 dB | 34.3 → 39.1 dB |
| peak/noise before arrival | 63.2 dB | 62.2 dB | 35.3 dB |
| relative delay re L | — | 0.058 ms (run 1: −0.015) | 0.424 ms (run 1: 0.407; REW 0.425) |

- L/R: about 60 dB separation/noise distance, all three metrics agree → the method holds up in the real room.
- Sub: the broadband peak/noise metric is misleading. Dividing by the pink stimulus spectrum amplifies the noise at high frequencies
  (∝ √f), where the sub contributes nothing; and its band-limited IR has a low peak relative to its energy. → The engine needs
  **SNR/coherence per frequency** (block-to-block variance per bin), not a broadband value.
- R − L differs by 0.07 ms (3.4 samples ≈ 2.5 cm) between the runs. Plausibly the mic moved slightly; check in the engine with a fixed mic.

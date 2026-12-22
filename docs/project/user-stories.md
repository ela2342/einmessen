# User Stories

Format: see `~/mobile/gabriela-bogk/team-protocol/project-state/format.md`. Deploy-verify is disabled (no deploy step), so the DoD has three levels.
US-001 to US-005 were selected by the owner (D-010).

## US-001: Measurement engine (multi-noise)

**As** a sound engineer measuring a PA in a room,
**I want** a browser measurement engine that measures 1-4 channels simultaneously with periodic pink noise and returns the exact transfer function and impulse response per channel,
**so that** I get absolute-timing, per-frequency-quality data for filter design without a server or external measurement software.

**Status:** in-progress
**Depends on:** none
**Blocks:** US-002 (UI consumes the engine), US-004 (live comparison), US-005 (persists measurements)
**Decisions:** D-001, D-006, D-007, D-011, D-014, D-015, D-016, D-032, D-033, D-035

**Acceptance criteria:**
- [ ] Stimulus generation for 1-4 channels: periodic pink noise, L=65536, own seed/random phases per channel, Hadamard sign pattern with row 0 unused (M=4 segments, rows {1,2,3}, for 1-3 channels; M=8, rows {1,2,4,7}, for 4 channels; D-017), each segment = 2 periods (cyclic prefix); stimulus band 16 Hz-21 kHz, valid analysis band 20 Hz-20 kHz (D-015)
- [ ] Setup-agnostic (D-032): output/input device chosen explicitly by the user (never a silent fallback), any channel map; the owner setup (BlackHole 16ch, channels 1-3) is only the test/automation profile
- [ ] Device sample rate 44.1/48/96 kHz (D-035): stimulus length, timings and windows defined in seconds and valid per rate; tests per rate
- [ ] Capture via AudioWorklet with frame-accurate alignment to the playback start
- [ ] Two-pass drift correction (lag fit, then Kaiser sinc resampling, 32 taps, D-015)
- [ ] Exact separation per channel into a complex transfer function and impulse response with absolute timing (Hadamard sum over the segments, divided by X_c); analysis windows shifted by the detected arrival, so latency may exceed one period (D-015)
- [ ] SNR and coherence per frequency, derived from the block-to-block variation
- [ ] Safety: hard-coded strict limit (D-007/D-033: pink/multi-noise only, <= -35 dBFS RMS per channel, no UI/URL/console path raises it), fades on start/stop, emergency stop
- [ ] Pure DSP functions are separate from WebAudio I/O and testable in Node
- [ ] Audio-adapter interface with a WebAudio implementation and a simulated-room implementation (development and E2E without hardware)
- [ ] Simulation tests with known truth (delays, drift, filtering, noise) pass
- [ ] Live test at -35 dBFS RMS reproduces the spike: relative delays stable within +/-0.05 ms between runs
- [ ] Live test: E-37b broadband IR peak/noise reproduces the spike's L/R figure (the former >= 50 dB criterion; threshold per engine-spec A5)
- [ ] Live test: Q10 per-frequency quality >= 25 dB in the valid band (provisional; live thresholds per engine-spec A5, to be confirmed after the first engine run)
- [ ] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; Analyze spatial average vs. the Design view's measured curve for the same positions/smoothing <= 0.01 dB. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-002: SPA shell + UX

**As** a sound engineer,
**I want** a slick, usable single-page app with views for Setup, Measure, Analyze, Design and Export,
**so that** I can run the whole measure-analyze-design-export workflow quickly and understand every number on screen.

Owner requirements (verbatim): "the UI looks slick, is usable and easy to understand, tooltips everywhere, good flows, good information density suitable for engineers."

**Status:** in-progress
**Depends on:** US-001 (engine, simulated adapter), US-003 (Design view), US-005 (Export view)
**Blocks:** none
**Decisions:** D-001, D-004, D-007, D-010

**Acceptance criteria:**
- [ ] Setup view: devices, channel map/names, level, safety status
- [ ] Measure view: positions, live input meter, progress, per-position quality
- [ ] Analyze view: per channel/position magnitude with selectable smoothing, phase, group delay, impulse response/ETC, SNR/coherence; overlays; spatial average
- [ ] Design view: target, variants, predicted response (pre-ringing and latency shown per variant, D-004)
- [ ] Export view
- [ ] Tooltips on every control and every technical term
- [ ] Esc = stop everywhere
- [ ] Hover readouts on all plots
- [ ] Look and feel: slick, easy to understand, good flows, information density suitable for engineers (reviewed by UX Specialist)
- [ ] Playwright E2E for the main flows in simulated mode

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-003: Design pipeline in Pyodide

**As** a sound engineer,
**I want** the cut-only FIR correction design (as in rew-api) running in the browser via Pyodide,
**so that** I get correction filter variants from my measurements without a server.

Reference: `~/hacks/rew-api/scripts/design_fir.py`, method in `~/hacks/rew-api/design/METHOD.md`.

**Status:** in-progress
**Depends on:** US-001 (measurement data format)
**Blocks:** US-002 (Design view), US-004 (offline comparison), US-005 (export of variants)
**Decisions:** D-001, D-002, D-003, D-004, D-005, D-016, D-032, D-034, D-035, D-021, D-022, D-023

**Acceptance criteria:**
- [ ] Mic calibration applied
- [ ] Power average over positions
- [ ] Variable smoothing
- [ ] Explicit target (Harman shelf, tilt)
- [ ] Robust level (percentile, dips excluded)
- [ ] Cut-only correction (D-002)
- [ ] Minimum-phase filters
- [ ] Linear-phase L-R4 crossover
- [ ] Sub high-pass
- [ ] Delay/polarity alignment scan
- [ ] Optional low-end phase correction
- [ ] Windowing
- [ ] Checks: cut-only holds after windowing (no bin above 0 dB), truncation error reported
- [ ] Topology (D-034): arbitrary routing matrix from input channels (programme, e.g. L/R/C) to drivers; each driver has its own lower and upper crossover point (HP/LP, multi-way allowed); shared drivers (e.g. one sub fed from several input channels, summed); measurement and design per driver, alignment per input channel across its drivers; the owner setup (2 tops + 1 sub, 200 Hz / 22 Hz) is one example configuration (details: architecture section 11)
- [ ] Sample rate (D-035): filters are designed at the device/target rate (44.1/48/96 kHz), never produced by resampling taps; crossover/HP/target are parameters (D-032)
- [ ] Head-position weighting (METHOD.md section 12): measurements/positions can be weighted, e.g. a tight cluster around the actual head position for the bass below ~150 Hz and the broad spatial average above; weights are visible in the UI and saved in the export metadata
- [ ] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; Analyze spatial average vs. the Design view's measured curve for the same positions/smoothing <= 0.01 dB. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019)
- [ ] Preset `live`: everything minimum phase, <= 10 ms per filter, HP+LP sum +/-0.01 dB, causality <= -80 dB, summation vs. dj-lowlatency >= -0.5 dB (worst >= -1 dB); presets `dj` (= EA) and `dj-lowlatency` (= EA0) reproduce bit-exact (D-021, D-022, D-023)
- [ ] Long filters supported (no 16,384-tap cap; 57,600 taps works, D-005)
- [ ] On the same input data (EA = new seat, `~/hacks/rew-api/design/irs.npz`, 7 positions, with the roll-off model from `~/hacks/rew-api/design/old_position_1/irs.npz`, 8 positions; cached) the pipeline reproduces the rew-api variant EA within stated tolerances (tolerances documented)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-004: Validation against REW

**As** the project owner,
**I want** einmessen's measurement and design results compared against REW and rew-api,
**so that** I can trust the results of the browser tool.

**Status:** selected
**Depends on:** US-001 (live measurement), US-003 (design)
**Blocks:** none
**Decisions:** D-001, D-006, D-007

**Acceptance criteria:**
- [ ] Fixtures from the REW data (`irs.npz` converted into a browser-loadable format)
- [ ] Offline comparison: design in einmessen vs rew-api, with a report
- [ ] Live comparison: einmessen measurement vs REW measurement (relative delays, magnitude shape), with a report (D-007 limits apply). Needs the owner (REW measurement + mic placement; not possible autonomously under D-007). The offline comparison above stays autonomous.

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-005: Persistence + export

**As** a sound engineer,
**I want** sessions stored locally, importable/exportable, and filters exported as WAV files with metadata,
**so that** I can resume work, share sessions and load the filters into my playback system.

**Status:** in-progress
**Depends on:** US-001 (measurement data), US-003 (variants)
**Blocks:** US-002 (Export view), US-006 (mugge adapter)
**Decisions:** D-001, D-003, D-005, D-032, D-034, D-035

**Acceptance criteria:**
- [ ] Sessions in IndexedDB (measurements, settings, mic calibration)
- [ ] JSON export/import of sessions (round trip lossless)
- [ ] WAV export: one filter per driver per the topology (D-034), 32-bit float, at the device/target rate 44.1/48/96 kHz (D-035); the owner setup (Tops stereo L/R + Sub mono, 48 kHz) is one example
- [ ] Zip with metadata: latency/pre-delay, gains, variant, design parameters
- [ ] Mic calibration file loading (REW/miniDSP format)
- [ ] Arbitrary filter lengths exportable (D-005)
- [ ] Export states explicitly which gains it carries and which the playback system provides (AD S-5), stated generically, D-032; e.g. in the owner setup sub +6 dB because REAPER averages L+R at the mono output; shared drivers: how the inputs are summed

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-006: mugge adapter

**As** the project owner,
**I want** einmessen results re-integrated into mugge,
**so that** the measured filters are used by mugge directly.

**Status:** deferred (D-029: einmessen is standalone, mugge out of scope for now)
**Depends on:** US-005 (export format), mugge US-121, US-160, US-171, F-037
**Blocks:** none
**Decisions:** D-003, D-005

Deferred to later; acceptance criteria not yet defined.

**Acceptance criteria:**
- [ ] To be defined

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-007: Live transfer function (Smaart-like)

**As** a sound engineer,
**I want** a continuous dual-FFT live transfer function measurement with a coherence display, using the program or stimulus as the reference signal,
**so that** I can watch the system response live while adjusting the PA, without a dedicated measurement signal.

Origin: the owner's original idea (README goal). Limitation: with music as the reference, only the combined system can be measured (L/R are correlated, sub = mono sum), not individual channels.

**Status:** draft
**Depends on:** US-001 (engine, audio adapter)
**Blocks:** none
**Decisions:** D-001, D-007

Draft; the owner selects it later. Acceptance criteria not yet defined.

**Acceptance criteria:**
- [ ] To be defined (continuous dual-FFT, coherence display, program/stimulus as reference)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-008: Convolution in the browser (live preview)

**As** a sound engineer,
**I want** to run an audio input (programme) through the designed filters to the driver outputs in real time, in the browser,
**so that** I can audition the correction as a test/preview before using the filters elsewhere (not production use).

**Status:** draft
**Depends on:** US-001 (audio adapter), US-003 (designed filters), US-005 (filter data)
**Blocks:** none
**Decisions:** D-007, D-033, D-034, D-035

Owner request. Acceptance criteria to be written after the architect's approach sketch. Notes so far:
- Safety under D-007/D-033: agents only with a pink-noise input or an offline render; no programme material through the live path in autonomous tests.
- Latency is displayed (input to output, per variant).
- Long filters (D-005, e.g. 57,600 taps) must be supported.

**Acceptance criteria:**
- [ ] To be defined after the architect's approach sketch

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-009: Product level mechanism

**As** a sound engineer,
**I want** a mechanism that raises playback level gradually, calculates the maximum RMS and watches SPL,
**so that** I can measure at useful levels with safety instead of the fixed test limit.

**Status:** deferred (D-033: the strict limit stays hard-coded for now; the product mechanism comes later)
**Depends on:** US-001
**Blocks:** none
**Decisions:** D-007, D-011, D-014, D-033

Scope noted by the owner: gradual ramp-up, max-RMS calculation, SPL watchdog, auto level. Acceptance criteria not yet defined.

**Acceptance criteria:**
- [ ] To be defined

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

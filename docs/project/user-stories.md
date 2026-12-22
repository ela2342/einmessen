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

**Status:** ready (owner request counts as selection; priority after US-001..US-005)
**Depends on:** US-001 (audio adapter), US-003 (designed filters), US-005 (filter data)
**Blocks:** none
**Decisions:** D-007, D-033, D-034, D-035, D-036

Owner request ("Could we do the convolution in the browser too? ... certainly useful enough to test"). Acceptance criteria from architecture section 12. Notes so far:
- Scope v1 (D-036): offline render plus live preview with generated pink/multinoise only; no programme material (files, device input) until US-009.
- The same device (BlackHole) may be used for input and output, with disjoint input and output channels.
- Safety under D-007/D-033: agents only with a pink-noise input or an offline render.
- Latency is displayed (input to output, per variant).
- Long filters (D-005, e.g. 57,600 taps) must be supported.

**Acceptance criteria:**
- [ ] Source: the preview uses only generated pink/multinoise; file and device sources are refused in v1 (programme material goes to US-009)
- [ ] Render-then-play: filters are applied offline (OfflineAudioContext at the session rate; per driver: sum of routed inputs x route gain, then ConvolverNode with the exported taps, disableNormalization asserted) and only the finished buffer is played
- [ ] The renderer matches an exact float64 convolution at each supported rate (44.1/48/96 kHz) with RMS error <= -90 dB re output, max error <= -80 dB re peak, and lag exactly 0 per driver (AE design-spec section 13)
- [ ] Before playing, the governor checks the rendered output: per-channel sliding RMS <= active cap (-35 dBFS RMS), peak limit, only allowed channels non-zero, pink provenance, design cutOnlyPass true, no route gain > 0 dB; shared-driver sums above the cap are refused. The check refuses if RMS (1 s) > cap + 0.5 dB, RMS (300 ms) > cap + 3 dB, peak > cap + 18 dB, or peak >= -6 dBFS. Source rule: per-input level <= -35 - 10*log10(n_max) dBFS RMS (owner topology: -38) with a distinct seed per input
- [ ] Playback goes through the normal play() path (gate, fades, STOP/Esc/hidden tab, scheduled stop, acoustic watchdog); nothing can be swapped during playback
- [ ] Refusals: design sample rate differs from the device rate; route gains > 0 dB (a missing or false cutOnlyPass is covered by PV-9)
- [ ] The same render can be downloaded as a WAV (no output)
- [ ] The preview never connects to the measurement capture path (tested)
- [ ] Latency per driver is shown (filter latency + baseLatency + outputLatency), with a UI note that long 96 kHz filters may glitch under CPU load; the acoustic watchdog (E-14b) is active during previews too
- [ ] PV-8: only branded renders play. Renders come exclusively from the engine-internal render function (frozen, module-private registration); an unbranded, copied or modified render is refused (AD challenges section 16, architecture section 12.1)
- [ ] PV-9: the taps are re-validated before rendering, independently of the stored cutOnlyPass flag: all values finite, length within the limit, max gain <= 0.0 dB by exact DFT (>= 8x zero-padding, 0..fs/2); a mismatch is refused (AD challenges section 16, architecture section 12.1)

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
**Decisions:** D-007, D-011, D-014, D-033, D-036

Scope noted by the owner: gradual ramp-up, max-RMS calculation, SPL watchdog, auto level. Also in scope (D-036): programme preview in US-008, i.e. programme material (files, device input) through the designed filters. Architect's plan: render-then-play for files, with the governor checking the maximum over the whole file; the same device for input and output is allowed (D-036) with feedback protection by disjoint channels (input channels read and output channels written must not intersect, else refuse) plus watchdogs; a streaming device path needs the PV-3 output watchdog (design work then). Acceptance criteria not yet defined.

**Acceptance criteria:**
- [ ] To be defined

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-010: Engineer dashboard + flexible workflow

**As** an audio engineer,
**I want** a dashboard view with the live instruments I rely on (SPL meter, spectrum as seen by the measurement microphone, spectrum of the audio input, visualization of the target curve, etc.) and a workflow that is guided but not rigid,
**so that** I can work the way an engineer works in the room: monitor, measure, adjust and compare in any order, instead of being forced through a fixed wizard.

Owner quote: "Maybe have a UX specialist think about how an audio engineer would use this. I think there needs to be some sort of dashboard view. Definitely needs to include an SPL meter, needs to display spectrum as seen by the measurement microphone, the spectrum of the audio input, visualization of target curve, etc. And while a wizard type of workflow is good, there also needs to be flexibility in the workflow."

**Status:** draft (owner request counts as selection; priority alongside US-002, since it changes its flows)
**Depends on:** US-001 (capture path, input meter), US-002 (shell and views), US-003 (target curve)
**Blocks:** none
**Decisions:** D-007, D-033

Overlap with US-007 (live transfer function, draft): the dashboard's live spectra (mic spectrum, input spectrum) share the real-time FFT analysis and capture plumbing with US-007's continuous dual-FFT. The transfer function with coherence (input vs. mic as reference) stays in US-007; US-010 covers spectra, SPL meter, target visualization and the dashboard/flow concept. To be reconciled when the UX concept is available (shared analysis module vs. one story).

The UX specialist is drafting the concept (ux-spec, new section); the acceptance criteria follow from it. Constraints known so far: the dashboard must respect the safety rules (D-007/D-033); any live sound only via the app's normal play path.

**Acceptance criteria:**
- [ ] To be defined from the UX specialist's concept. Elements named by the owner: SPL meter; spectrum as seen by the measurement microphone; spectrum of the audio input; visualization of the target curve; flexible (non-linear) workflow alongside a wizard-style guided path

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

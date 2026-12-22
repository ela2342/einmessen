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
**Decisions:** D-040, D-001, D-006, D-007, D-011, D-014, D-015, D-016, D-032, D-033, D-035

**Acceptance criteria:**
- [ ] Stimulus generation for 1-4 channels: periodic pink noise, L=65536, own seed/random phases per channel, Hadamard sign pattern with row 0 unused (M=4 segments, rows {1,2,3}, for 1-3 channels; M=8, rows {1,2,4,7}, for 4 channels; D-017), each segment = 2 periods (cyclic prefix); stimulus band 16 Hz-21 kHz, valid analysis band 20 Hz-20 kHz (D-015)
- [ ] Setup-agnostic (D-032): output/input device chosen explicitly by the user (never a silent fallback), any channel map; the owner setup (BlackHole 16ch, channels 1-3) is only the test/automation profile
- [ ] Device sample rate 44.1/48/96 kHz (D-035): stimulus length, timings and windows defined in seconds and valid per rate; tests per rate
- [ ] Capture via AudioWorklet with frame-accurate alignment to the playback start
- [ ] Two-pass drift correction (lag fit, then Kaiser sinc resampling, 32 taps, D-015)
- [ ] Exact separation per channel into a complex transfer function and impulse response with absolute timing (Hadamard sum over the segments, divided by X_c); analysis windows shifted by the detected arrival, so latency may exceed one period (D-015)
- [ ] SNR and coherence per frequency, derived from the block-to-block variation
- [ ] P0 (D-040): the engine delivers interim results during a run: the per-output stimulus spectrum, the mic input for the live RTA, and progressively (per block, as soon as the Hadamard separation is possible) the separated per-driver transfer functions; interim results never disturb the recording or the final result (details with the UX specialist)
- [ ] Safety: hard-coded strict limit (D-007/D-033: pink/multi-noise only, <= -35 dBFS RMS per channel, no UI/URL/console path raises it), fades on start/stop, emergency stop
- [ ] Pure DSP functions are separate from WebAudio I/O and testable in Node
- [ ] Audio-adapter interface with a WebAudio implementation and a simulated-room implementation (development and E2E without hardware)
- [ ] Simulation tests with known truth (delays, drift, filtering, noise) pass
- [ ] Live test at -35 dBFS RMS reproduces the spike: relative delays stable within +/-0.05 ms between runs
- [ ] Live test: E-37b broadband IR peak/noise reproduces the spike's L/R figure (the former >= 50 dB criterion; threshold per engine-spec A5)
- [ ] Live test: Q10 per-frequency quality >= 25 dB in the valid band (provisional; live thresholds per engine-spec A5, to be confirmed after the first engine run)
- [ ] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; cross-view comparison is like-for-like only (Analyze vs Design measured curve for the same positions, smoothing and the same window: <= 0.01 dB); full-period (Analyze) vs IR-windowed (Design) curves are informational (<= 0.1 dB) and labelled unambiguously in the views. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019; BUG-014 ruling, confirmed by the architect)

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
**Decisions:** D-042, D-041, D-040, D-001, D-004, D-007, D-010, D-038

**Acceptance criteria:**
- [ ] Setup view: devices, channel map/names, level, safety status
- [ ] P0 (D-034, ux-spec section 9): Speakers & routing editor in Setup (speaker builder with templates + routing matrix of input channels to drivers, per-driver crossovers, shared drivers, validation display); after the monitor dock
- [ ] P0 (D-041): persistent spectrum pane in the app shell, visible in every view: base layer is the live input RTA, with context layers per view; collapsible, but never fully hidden while audio is open
- [ ] P0 (D-042): a large, easily readable SPL meter is always visible in the shell (every view, next to the spectrum pane); unit and weighting visible, peak/clip visible; never fully hidden while audio is open
- [ ] Measure view: positions, live input meter, progress, per-position quality
- [ ] P0 (D-040, U5): during a measurement run the Measure view shows live (1) the test-signal spectrum per output, (2) the mic RTA, (3) the separated per-driver transfer functions as soon as they can be separated (progressively per block); details from the UX specialist
- [ ] Analyze view: per channel/position magnitude with selectable smoothing, phase, group delay, impulse response/ETC, SNR/coherence; overlays; spatial average
- [ ] Design view: target, variants, predicted response (pre-ringing and latency shown per variant, D-004)
- [ ] Export view
- [ ] Tooltips (D-038): every technical term in every view (labels, values, units, axis labels, legends, warnings, errors, tiles, export metadata view) has a tooltip from the central glossary; a missing one is a defect
- [ ] Two levels: pro tooltip (short, <= 90 chars, plus why); learn text for newcomers reachable via the `? Explain` footer, the `?` key or a click on a dotted term, which opens the help panel at the entry; learn texts exist for every key in the groups Safety and level, Measurement method, Analysis, Design, Routing, Live analysis
- [ ] Help panel: non-modal right drawer that never covers the top bar/STOP; tabs Glossary (searchable incl. synonyms, related links, "where you see it"), Guides (scenarios S1-S6; links navigate only, never start output), Shortcuts
- [ ] Learning mode (per-browser setting Pro | Learning, default Pro, one-time question on the landing page) only adds text (inline learn text, plot captions, verdict lines, guide why-line); it never changes defaults, safety behaviour or data; Pro mode shows none of it
- [ ] Tooltip tests: glossary = ux-spec section 3.3/3.4 verbatim (generated tips.js); learn coverage for the required groups; E2E per view: no glossary term visible without a tooltip marker
- [ ] No setup-specific wording in the product UI (D-039 section 3): no BlackHole/REAPER/USBStreamer, no fixed "Tops/Sub"; owner values only as "example" in tooltips; export file names come from the Setup groups
- [ ] Esc = stop everywhere
- [ ] Hover readouts on all plots
- [ ] Look and feel: slick, easy to understand, good flows, information density suitable for engineers (reviewed by UX Specialist)
- [ ] Playwright E2E for the main flows in simulated mode

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), tooltip coverage test green (D-038)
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
- [ ] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; cross-view comparison is like-for-like only (Analyze vs Design measured curve for the same positions, smoothing and the same window: <= 0.01 dB); full-period (Analyze) vs IR-windowed (Design) curves are informational (<= 0.1 dB) and labelled unambiguously in the views. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019; BUG-014 ruling, confirmed by the architect)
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
- [ ] WAV export: one file per Setup group or one mono file per driver, named `FIR_<variant>_<group|driver>.wav`, 32-bit float, at the session rate (44.1/48/96 kHz, D-035); the 2.1 template = Tops + Sub (the owner setup is one example) (architecture section 6, D-034)
- [ ] Generic gains statement per driver; for shared drivers +20*log10(n) dB if the inputs are averaged instead of summed
- [ ] `meta.json` carries the routing matrix, the designFingerprint and the SHA-256 of each file
- [ ] The export re-validates the taps itself (PV-9: finite, length within the limit, max gain <= 0.0 dB by exact DFT)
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

**Status:** selected (owner request: "don't forget in the target UX that we already planned things like continuous measurement with coherency display"; priority after US-010; the UX specialist folds it into the target concept)
**Depends on:** US-001 (engine, audio adapter), US-010 (shared live pipeline `src/engine/live/`)
**Blocks:** none
**Decisions:** D-001, D-007

Acceptance criteria to be defined with the UX concept (ux-spec); the dashboard (US-010) and this story share the live-analysis pipeline `src/engine/live/`. Dual-channel needs drift handling because the two inputs have independent clocks (architecture section 13.2).

**Boundaries (architecture section 14):** US-007 is the live transfer-function pipeline (shared `src/engine/live/`); US-010 is the dock that hosts it; US-012 is the exact verification measurement (kind 'verify'). Live TF through the playback system is a qualitative check inside US-007 and never a verify measurement. The method spec comes from the AE.

**Acceptance criteria:** (ux-spec section 13, architecture section 14, engine-spec section 12)
- [ ] v1 = noise reference only (periodic pink noise, einmessen plays it) and a single driver at a time, or one input through the user's playback system; the UI shows "Reference: test noise" with "programme - later" greyed and the reason in the tooltip
- [ ] Continuously updating transfer function per frame (one period, about 1.4 s) with magnitude, phase (bulk delay removed), coherence and IR/ETC; exponential averaging over frames (1/2/4/8/16/infinity, default 4), variable smoothing by default
- [ ] Delay from IR-peak tracking (smoothed over 4 frames) with a Freeze button; no separate delay finder
- [ ] Coherence display: blank below 0.5, fade from 0.5 to 0.9, full at >= 0.9; the label always names the frame length ("coherence (1.4 s frames)"), never on one axis with the measurement's block coherence
- [ ] Programs run at most 120 s and stop by themselves; an explicit seamless "+120 s" continues at the end of the current program; no auto-continuation; each program is checked by the governor; level locked while it plays; hidden-tab stop and all watchdogs apply. (An AD challenge on the fade-less continuation is still open.)
- [ ] Never produces takes or design inputs; a live result can only be kept as a snapshot reference trace; a live TF through the playback system is a qualitative check, never a verify measurement
- [ ] Reachable via Measure mode `Measure | Verify | Live`; dock context lane `Live TF {driver}` in every view, selected automatically when it starts (a context change, navigation never stops output); the dashboard response panel can show it at full size
- [ ] Compare overlays: target, previous take of a position, prediction at a position, reference traces
- [ ] Tooltips on every term (D-038), including coherence and frame length
- [ ] Programme reference (music as the reference, drift tracking between two input clocks) = P2, later; not part of v1

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), tooltip coverage test green (D-038)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-008: Convolution in the browser (live preview)

**As** a sound engineer,
**I want** to run an audio input (programme) through the designed filters to the driver outputs in real time, in the browser,
**so that** I can audition the correction as a test/preview before using the filters elsewhere (not production use).

**Status:** ready (selected by the owner request; ACs final; priority after US-001..US-005)
**Depends on:** US-001 (audio adapter), US-003 (designed filters), US-005 (filter data)
**Blocks:** none
**Decisions:** D-007, D-033, D-034, D-035, D-036, D-037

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
- [ ] Unity-gain rule (D-037: filtered pink counts as noise if the filter gain is <= unity): every path from the pink source to an output has gain <= 0 dB at every frequency, i.e. re-validated taps (PV-9), route gains <= 0 dB, and no other gain stage in the preview graph, which the render asserts; the source rule (-35 - 10*log10(n_max), distinct seeds) stays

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

**Status:** selected (owner request, D-039 section 1; priority alongside US-002; ACs still depend on the UX build list)
**Depends on:** US-001 (capture path, input meter), US-002 (shell and views), US-003 (target curve)
**Blocks:** US-007 (shared live pipeline)
**Decisions:** D-041, D-007, D-033, D-038, D-039

Boundaries (architecture sections 13.3 and 14): US-010 is single-channel analysis (SPL, RTA of mic and programme, no output) and the dock that hosts the live TF of US-007; US-007 is the dual-channel live transfer function pipeline. Both share the pipeline `src/engine/live/`. Affected lanes: E (live worker, second capture port), U (dashboard view), contracts.

Concept: ux-spec section 10; data flow: architecture section 13. Constraints known so far: the dashboard must respect the safety rules (D-007/D-033); any live sound only via the app's normal play path.

**Acceptance criteria:** (from ux-spec section 10 and architecture section 13; P0 = first build, P1 = next)
- [ ] Dashboard view `#/dashboard` (key 0) as a sixth view, left of Setup; default when a session with a complete setup opens; it produces no sound (only STOP, plus one labelled P1 re-measure button that follows the safety rules)
- [ ] SPL tile (D-039 section 2): relative dBFS(A/C/Z) first, caption "relative, no SPL calibration", never shown as dB SPL until verified; weighting A/C/Z, time F/S, Leq period selector, Reset with 10 s undo, LAeq / LAS / LCpeak max; weighting runs on the audio thread
- [ ] Indicative dB SPL (+/-2 dB, caption "indicative SPL, not a class 1/2 meter") only after the AE has verified the dBFS-to-SPL formula against REW with the owner's UMIK (owner needed, later); calibrator step (94 dB @ 1 kHz) later
- [ ] DIN 15905-5 preset (P1): LAeq 30 min rolling (reference <= 99 dB(A)) + LCpeak (<= 135 dB(C)), with the note "At the mic position, indicative, not a compliance measurement"; optional user limit warning
- [ ] Meters tile (mic, programme input, last-run output levels with clip indicator) and status tile (output state, profile and cap, rate, cal state, active variant + latency, design/export staleness, each line links to where it is resolved)
- [ ] RTA of the measurement mic ("FFT RTA", Hann-windowed fractional-octave band power, 1/3 default, 1/6 / 1/12 / 1/24, Fast/Slow/Infinite averaging, bars or line); resolution-limited bands are merged and greyed, never faked detail; peak hold; Y axis dBFS (dB SPL once verified)
- [ ] The dashboard is the large form of the persistent spectrum pane in the app shell (D-041, US-002); the pane and the dashboard RTA share the live-analysis data
- [ ] Programme input (P1): a freely chosen input device and channels in Setup (D-039 section 3: the app knows only audio devices, no BlackHole or REAPER concept), 1-2 channels, analysis only with no route to any output; if the programme device is also the output device, an info hint asks the user to pick the channels carrying the mix (the app cannot know which channel carries what)
- [ ] Mic minus programme difference "Diff" (P1): ratio of long-averaged power spectra, only with Slow/Infinite averaging and >= 10 s of data, smoothed to at least 1/6 oct, bands where the programme is less than 10 dB above the mic noise floor hidden, labelled "approx. magnitude from programme (power ratio), no phase, no coherence, biased by room noise and reverb"
- [ ] RTA snapshots (P1, up to 8, stored in the session); target overlay on the RTA as level-matched shape only (in Diff mode or with the pink-noise reference), otherwise disabled with the reason
- [ ] Response panel: measured spatial average, predicted for the active variant, target, verified (P1), pinned reference (P1), SNR band; deviation readout; stale designs drawn at 50 % with "out of date, Recompute"
- [ ] Positions column with per-driver grades, take counts and last run; status-bar mini SPL readout on every view (P1)
- [ ] Safety-neutral: no output, no route to destination (tested, same rule as the mic, PV-7); live analysis in its own worker so measurements and meters never disturb each other; updates <= 20 Hz, latest value only, outside the store; a hidden tab pauses the display; plot wrapper RTA mode at about 15 fps
- [ ] Flexible workflow (ux-spec 10.3): every view reachable at any time (keys 0-5) and never blocking; the guide strip is the dismissable wizard and offers "do this next" per scenario (full setup, quick re-check, verify filters) that changes only guidance texts; the current/stale/invalid vocabulary and badges are the same everywhere, each badge tooltip says what changed; undo/redo covers design parameters, routing edits, exclude/include and deletions; pin variant result as reference (P1)
- [ ] Tooltips (D-038): every technical term in the dashboard has a two-level tooltip (short definition plus expandable why/how and glossary link); the tooltip coverage test is green
- [ ] Learning-mode captions for the SPL tile, RTA and response panel (ux-spec section 3.6)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), tooltip coverage test green (D-038)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-011: Takes, dependency model and export records

**As** a sound engineer,
**I want** several takes per measurement position with a clear active take, and to see which designs and exports are out of date when a take or the setup changes,
**so that** I can re-measure a position without losing data and always know whether my exported files match the current design.

**Status:** selected (part of the owner's flexible-workflow request; architecture section 13.4, D-039 section 6)
**Depends on:** US-001 (measurement), US-003 (designs), US-005 (store/export)
**Blocks:** none
**Decisions:** D-034, D-035, D-039

**Acceptance criteria:**
- [ ] `Measurement.take` (1, 2, ... per position, set by the store) and `positions[].activeTakeId` (default = newest); designs use the active takes
- [ ] Changing the active take makes dependent designs stale automatically (`inputsFingerprint` over the measurement ids)
- [ ] Dependency states are selectors, never stored: setup/topology hash, then takes (`invalid` if its drivers or rate don't match the current topology/rate), then designs (`stale` if the fingerprint differs, `invalid` if any input take is invalid), then exports; shown in the UI
- [ ] Exports are records: new IndexedDB store `exports` { id, sessionId, designId, designFingerprint (SHA-256 over the exported taps + meta), createdAt, files: [{ name, sha256 }] }, metadata only, no blobs; the UI states when exported files are older than the current design
- [ ] Session export includes the export records; ID_REFERENCES gain export.id/sessionId/designId
- [ ] `Pin take` keeps the raw recording of a superseded take; unpinned superseded takes keep only their results
- [ ] A take without raw data remains usable for the design; `Re-analyse` is disabled with the reason "Raw recording was dropped; pin takes to keep it"
- [ ] New take checks (AE): refused if rate, cal, routing or chain gains differ from the session; warning if the level vs the previous take of the same position differs by > 1 dB (timing-ref driver, 1/3 oct, 500 Hz-2 kHz); info if the takes come from different audio sessions or are > 24 h apart
- [ ] Storage (D-039 section 6): raw recordings of superseded takes are dropped automatically by default (their results stay); the user can pin a take to keep its raw data; quota/persistence status shown (`navigator.storage.estimate()`, `persist()`)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-012: Verification measurements

**As** a sound engineer,
**I want** to measure the system again after applying the filters and compare the result with the prediction,
**so that** I can check that the correction does what the design predicted.

Boundary (architecture section 14): US-012 is the exact verification measurement (kind 'verify'); the live transfer function through the playback system in US-007 is only a qualitative check.

**Status:** selected (owner: "build now", D-039 section 4; P1; live only under the owner's supervision, never autonomously by agents; architecture section 13.5)
**Depends on:** US-001 (measurement), US-003 (design, predict op), US-011 (takes)
**Blocks:** none
**Decisions:** D-007, D-033, D-039

**Acceptance criteria:**
- [ ] `Measurement.kind: 'design' | 'verify'` (default `'design'`); verify adds `verify: { designId, designFingerprint }`
- [ ] The design refuses verify measurements as inputs (assert in `spectra.py`); they can never enter an average
- [ ] Stimulus and safety identical to any measurement (D-007/D-033); the plan uses the verification settings (tPreS = 0.6, periodSamples = 131072 at 44.1/48 kHz when the design has phase correction)
- [ ] Design-client op `predict({ designId, positionId })` returns predicted curves at that position from the active design-input take times the design's filters; without a design-input take the UI shows the verify curve against the target only
- [ ] "Verified vs predicted" view (ux-spec 10.3.5): Measure | Verify mode with its own feed map, filters-loaded checklist, per-input measurement; per position deviation, timing and polarity
- [ ] The verify stimulus goes to the playback system's inputs via a feed map (input to output channel), not to the drivers; default one input at a time (L, then R); L+R together is optional with the comb-filter note
- [ ] The before-any-sound checklist adds "Filters loaded: {variant} in your playback system" in verify mode
- [ ] Per position: verified vs predicted at 1/3 oct, level-aligned at 500 Hz-2 kHz, within the drivers' correction ranges, guide +/-1.5 dB at 35 Hz-12.5 kHz, design-flagged nulls excluded; timing sub vs main within +/-0.25 ms of predicted (determined from the group delay of the summed response in the crossover band; valid only when the mic is at a measured position, otherwise informational; AE, ux-spec section 10.3.5 v1.17); polarity check
- [ ] Verify takes stay tagged with their variant and are marked "verified against an older design" after a design change
- [ ] Autonomous tests use only the simulated adapter; a live verify run is not done by agents (D-039)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

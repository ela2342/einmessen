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
**Decisions:** D-050, D-040, D-001, D-006, D-007, D-011, D-014, D-015, D-016, D-032, D-033, D-035

**Acceptance criteria:**
- [ ] Stimulus generation for 1-4 channels: periodic pink noise, L=65536, own seed/random phases per channel, Hadamard sign pattern with row 0 unused (M=4 segments, rows {1,2,3}, for 1-3 channels; M=8, rows {1,2,4,7}, for 4 channels; D-017), each segment = 2 periods (cyclic prefix); stimulus band 16 Hz-21 kHz, valid analysis band 20 Hz-20 kHz (D-015) (built, verification open: 1-3 ch verified (tests/sim/stimulus-provenance, engine-acceptance S1-S3, S5a, S16); 4-ch M=8 only worker-tested)
- [ ] Setup-agnostic (D-032): output/input device chosen explicitly by the user (never a silent fallback), any channel map; the owner setup (BlackHole 16ch, channels 1-3) is only the test/automation profile (built, verification open: label/channel-count refusals verified (safety-attacks D-026); no-fallback on a real device needs T4-W)
- [ ] Device sample rate 44.1/48/96 kHz (D-035): stimulus length, timings and windows defined in seconds and valid per rate; tests per rate (built, verification open: engine worker tests only; sim kernel verified at 44.1/96 (lib-harness S17)) (note: BUG-055 partially fixed: the adapter opens the device at its own rate; only the strict profile limits it to 48 kHz for now; 44.1/96 kHz need a live check, and 96 kHz also needs the one-period RMS window, still to be built)
- [ ] Capture via AudioWorklet with frame-accurate alignment to the playback start (built, verification open: needs T4-W (blocked by D-044))
- [x] Two-pass drift correction (lag fit, then Kaiser sinc resampling, 32 taps, D-015) (verified: tests/sim/engine-acceptance S3, Q-SENS)
- [x] Exact separation per channel into a complex transfer function and impulse response with absolute timing (Hadamard sum over the segments, divided by X_c); analysis windows shifted by the detected arrival, so latency may exceed one period (D-015) (verified: engine-acceptance S1-S3 (absolute delay); latency > one period (S9) worker-tested)
- [x] SNR and coherence per frequency, derived from the block-to-block variation (verified: QE sweep 2026-12-23: tests/sim/coherence-qe.test.js, coherence gamma^2 vs truth-based S/(S+sigma^2) on 2 channels, white noise 6 dB below the mic, 63 Hz-12.5 kHz: deviation <= 0.005 (tolerance 0.05), noise-free gamma^2 > 0.999; SNR earlier (S5a, S6). Note: with noise only 3 dB below the mic RMS analyse() refuses with 'no signal at the microphone')
- [x] P0 (D-040): the engine delivers interim results during a run: the per-output stimulus spectrum, the mic input for the live RTA, and progressively (per block, as soon as the Hadamard separation is possible) the separated per-driver transfer functions; interim results never disturb the recording or the final result (details with the UX specialist) (verified: QE sweep 2026-12-23: monitor_checks, block events arrive during the run (0-3-6-9 cells), delta finite at blocks >= 2; sweep_us002, the stimulus spectrum per output, the mic RTA and the TF plot are drawn during the run)
- [ ] Safety: hard-coded strict limit (D-007/D-033: pink/multi-noise only, per channel: strict cap -35 dBFS RMS until the D-056/E-90 implementation lands and the AD review passes, then -20 dBFS RMS (peak <= level + 14.1, absolute -5.9; above -35 only with a fresh D-018 chain attestation); no UI, URL, console or file path raises it, D-058), fades on start/stop, emergency stop (built, verification open: verified in Node/sim (safety-attacks 15 tests, safety-live-page, stimulus-provenance, Esc stop 12-53 ms in E2E); real WebAudio gate/fades open (T4-W))
- [ ] D-050: every level increase einmessen plays (the level ladder, the verify ladder and any later level change) rises gradually, at most 6 dB per 10 s (0.6 dB/s), preferably as a smooth ramp; enforced in the engine (the governor), not only in the UI; the -50 to -35 dBFS ladder therefore takes at least 25 s of rising level; the AE specifies the exact form (ramp vs small steps, mic plausibility checks and abort criteria while rising); the live ladder over the speakers waits for it
- [x] Pure DSP functions are separate from WebAudio I/O and testable in Node (verified: all engine tests import src/engine in Node)
- [ ] Audio-adapter interface with a WebAudio implementation and a simulated-room implementation (development and E2E without hardware) (built, verification open: sim adapter verified (E2E passes 1-5); WebAudio needs T4-W)
- [x] Simulation tests with known truth (delays, drift, filtering, noise) pass (verified: tests/sim/engine-acceptance.test.js, 19 tests)
- [ ] Live test at -35 dBFS RMS reproduces the spike: relative delays stable within +/-0.05 ms between runs (built, verification open: not run (D-044: no devices; T4-W first, then D-018 snapshot + level ladder))
- [ ] Live test: E-37b broadband IR peak/noise reproduces the spike's L/R figure (the former >= 50 dB criterion; threshold per engine-spec A5) (built, verification open: not run (D-044))
- [ ] Live test: Q10 per-frequency quality >= 25 dB in the valid band (provisional; live thresholds per engine-spec A5, to be confirmed after the first engine run) (built, verification open: not run (D-044))
- [x] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; cross-view comparison is like-for-like only (Analyze vs Design measured curve for the same positions, smoothing and the same window: <= 0.01 dB); full-period (Analyze) vs IR-windowed (Design) curves are informational (<= 0.1 dB) and labelled unambiguously in the views. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019; BUG-014 ruling, confirmed by the architect) (verified: E2E pass 4 (-3.00000 dB per view), tests/py/validation/test_bug014_like_for_like.py (0.00001 dB), test_rew_regression cal-once; note: worker-ui A21 unit tests are red since E-14b landed)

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
**Decisions:** D-054, D-042, D-041, D-040, D-001, D-004, D-007, D-010, D-038

**Acceptance criteria:**
- [x] Setup view: devices, channel map/names, level, safety status (verified: E2E passes 1-5)
- [ ] P0 (D-034, ux-spec section 9): Speakers & routing editor in Setup (speaker builder with templates + routing matrix of input channels to drivers, per-driver crossovers, shared drivers, validation display); after the monitor dock (built, verification open: speaker builder with templates and routing matrix built; ux-spec 9 P1 items done: output names, Identify walkthrough, Guide me, outputs filter/search; `tests/e2e/routing_checks.py` passes 31/31 per the QE; the per-criterion QE sweep is pending; saved device profiles wait for UX-3)
- [x] P0 (D-041): persistent spectrum pane in the app shell, visible in every view: base layer is the live input RTA, with context layers per view; collapsible, but never fully hidden while audio is open (verified: QE sweep 2026-12-23: the dock is visible in 5 views at normal and strip size with the SPL readout; on the dashboard it is the large form; `\` toggles normal and strip only)
- [x] P0 (D-042): a large, easily readable SPL meter is always visible in the shell (every view, next to the spectrum pane); unit and weighting visible, peak/clip visible; never fully hidden while audio is open (verified: QE sweep 2026-12-23: the SPL readout is in the dock in every view, at both sizes)
- [x] Measure view: positions, live input meter, progress, per-position quality (verified: E2E passes 1-5)
- [x] P0 (D-040, U5): during a measurement run the Measure view shows live (1) the test-signal spectrum per output, (2) the mic RTA, (3) the separated per-driver transfer functions as soon as they can be separated (progressively per block); details from the UX specialist (verified: QE sweep 2026-12-23: see US-001 #8; stimulus spectrum, mic RTA and TF plot drawn during the run)
- [ ] Analyze view: per channel/position magnitude with selectable smoothing, phase, group delay, impulse response/ETC, SNR/coherence; overlays; spatial average (built, verification open: magnitude, smoothing, SNR and hover verified (pass 2/4); phase/GD/IR-ETC values not checked)
- [x] Design view: target, variants, predicted response (pre-ringing and latency shown per variant, D-004) (verified: E2E passes 1/2/4)
- [x] Export view (verified: E2E passes 1/4 (file list, sub feed, meta preview, download contents))
- [ ] Tooltips (D-038): every technical term in every view (labels, values, units, axis labels, legends, warnings, errors, tiles, export metadata view) has a tooltip from the central glossary; a missing one is a defect (built, verification open: controls verified (0 misses on 5 views, pass 4); 'every term has a marker' not provable by sweep)
- [ ] D-054 (tightens D-038): every abbreviation, unit and compound label in the UI (e.g. LAS, LAeq, LCpeak, dBFS(A), Q10, ppm, RMS, XO, LR4, HP, ETC, GD, SNR) has a tooltip that spells it out word by word, says in plain language what it measures and how to read the number, and explains every part of a compound; the UX specialist audits the UI, worker-ui wires the tooltips after the live run, and a QE coverage test checks it
- [x] Two levels: pro tooltip (short, <= 90 chars, plus why); learn text for newcomers reachable via the `? Explain` footer, the `?` key or a click on a dotted term, which opens the help panel at the entry; learn texts exist for every key in the groups Safety and level, Measurement method, Analysis, Design, Routing, Live analysis (verified: QE sweep 2026-12-23, E2E: `?` opens the help panel, `?` with a tooltip open explains that term, a click on a dotted term opens the panel at its entry)
- [x] Help panel: non-modal right drawer that never covers the top bar/STOP; tabs Glossary (searchable incl. synonyms, related links, "where you see it"), Guides (scenarios S1-S6; links navigate only, never start output), Shortcuts (verified: QE sweep 2026-12-23, E2E: non-modal right drawer (no aria-modal, page stays usable), never covers the top bar or STOP, tabs Glossary/Guides/Shortcuts, search finds RTA/coherence/latency, all 16 Guides links only navigate)
- [x] Learning mode (per-browser setting Pro | Learning, default Pro, one-time question on the landing page) only adds text (inline learn text, plot captions, verdict lines, guide why-line); it never changes defaults, safety behaviour or data; Pro mode shows none of it (verified: QE sweep 2026-12-23, E2E: Pro shows 0 learn captions, Learning shows them, and the defaults/safety/data snapshot is unchanged)
- [x] Tooltip tests: glossary = ux-spec section 3.3/3.4 verbatim (generated tips.js); learn coverage for the required groups; E2E per view: no glossary term visible without a tooltip marker (verified: tests/unit/ui tips.test.js + tooltip-coverage.test.js, E2E sweep pass 4)
- [x] No setup-specific wording in the product UI (D-039 section 3): no BlackHole/REAPER/USBStreamer, no fixed "Tops/Sub"; owner values only as "example" in tooltips; export file names come from the Setup groups (verified: QE sweep 2026-12-23: sweep of all 6 views (text plus tooltip/aria/title) and all TIPS finds no BlackHole/REAPER/USBStreamer/fixed Tops outside device names and 'e.g.' examples; the static scan of src/ui finds only the dev mock adapter (?audio=mock))
- [x] Esc = stop everywhere (verified: E2E in sim: run 12 ms, level check 50-53 ms, idle Esc on all 5 views (passes 1/3/5))
- [ ] Hover readouts on all plots (built, verification open: dock spectrum, dashboard RTA and dashboard response verified (QE sweep) in addition to Analyze and Design; the live-TF IR/ETC plot hover is still open)
- [ ] Look and feel: slick, easy to understand, good flows, information density suitable for engineers (reviewed by UX Specialist) (built, verification open: needs the UX specialist's review, not a QE item)
- [x] Playwright E2E for the main flows in simulated mode (verified: checked-in replayable E2E in `tests/e2e/` run by `node tests/run.js e2e`, headless Chromium, sim, real clicks; QE-reported results: main_flow 26/26, verify_flow 16/16, monitor_checks 34/34, routing_checks 31/31, live_checks 27/27, stop_overlap 17/17; also engine_error.py and preview_equiv.py)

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
**Decisions:** D-001, D-002, D-003, D-004, D-005, D-016, D-032, D-034, D-035, D-021, D-022, D-023, D-047, D-048

**Acceptance criteria:**
- [x] Mic calibration applied (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Power average over positions (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Variable smoothing (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Explicit target (Harman shelf, tilt) (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Robust level (percentile, dips excluded) (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Cut-only correction (D-002) (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Minimum-phase filters (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Linear-phase L-R4 crossover (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Sub high-pass (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Delay/polarity alignment scan (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Optional low-end phase correction (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Windowing (verified: bit-exact rew-api EA/EA0 reproduction: tests/py/validation/test_rew_regression.py + test_design_d3_qe.py)
- [x] Checks: cut-only holds after windowing (no bin above 0 dB), truncation error reported (verified: test_cut_only_full_band_float32 (0-24 kHz), CutOnlyTrim; checks.truncationDb in result/meta (pass 4))
- [ ] Topology (D-034): arbitrary routing matrix from input channels (programme, e.g. L/R/C) to drivers; each driver has its own lower and upper crossover point (HP/LP, multi-way allowed); shared drivers (e.g. one sub fed from several input channels, summed); measurement and design per driver, alignment per input channel across its drivers; the owner setup (2 tops + 1 sub, 200 Hz / 22 Hz) is one example configuration (details: architecture section 11) (built, verification open: worker test_design_topology.py; QE has not reviewed)
- [ ] Sample rate (D-035): filters are designed at the device/target rate (44.1/48/96 kHz), never produced by resampling taps; crossover/HP/target are parameters (D-032) (built, verification open: worker test_design_rates.py)
- [ ] Head-position weighting (METHOD.md section 12): measurements/positions can be weighted, e.g. a tight cluster around the actual head position for the bass below ~150 Hz and the broad spatial average above; weights are visible in the UI and saved in the export metadata (built, verification open: maths verified (test_design_d3_qe BassBlend) and saved in export meta.json (meta.weighting, passes 1/4); not verified as visible in the UI)
- [ ] D-047: a DesignResult records which unverified takes were used anyway; a design that uses such a take shows a visible issue on the variant card and in the export metadata (quality risk, not a safety risk: cut-only holds)
- [ ] D-048 (position count per driver): fewer than 3 positions gives the warning `few-positions`; 3-4 positions give the info "5-7 recommended"; a single position stays allowed; if the D-047 exclusion of unverified takes leaves no usable take, the design fails with the error `no-usable-take` (owner: worker-design, with the D-047 work)
- [x] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; cross-view comparison is like-for-like only (Analyze vs Design measured curve for the same positions, smoothing and the same window: <= 0.01 dB); full-period (Analyze) vs IR-windowed (Design) curves are informational (<= 0.1 dB) and labelled unambiguously in the views. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019; BUG-014 ruling, confirmed by the architect) (verified: as US-001 A21)
- [x] Preset `live`: everything minimum phase, <= 10 ms per filter, HP+LP sum +/-0.01 dB, causality <= -80 dB, summation vs. dj-lowlatency >= -0.5 dB (worst >= -1 dB); presets `dj` (= EA) and `dj-lowlatency` (= EA0) reproduce bit-exact (D-021, D-022, D-023) (verified: test_rew_regression (dj=EA, dj-lowlatency=EA0 bit-exact), test_design_d3_qe::LivePreset (5 tests))
- [x] Long filters supported (no 16,384-tap cap; 57,600 taps works, D-005) (verified: 57,600 taps exported and re-read by scipy (test_store_independent), 2^17 taps P-LONG, pass 4)
- [x] On the same input data (EA = new seat, `~/hacks/rew-api/design/irs.npz`, 7 positions, with the roll-off model from `~/hacks/rew-api/design/old_position_1/irs.npz`, 8 positions; cached) the pipeline reproduces the rew-api variant EA within stated tolerances (tolerances documented) (verified: test_rew_regression.py green 2026-12-23 00:34, taps bit-identical to FIR_EA_*/FIR_EA0_* WAVs)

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
- [x] Fixtures from the REW data (`irs.npz` converted into a browser-loadable format) (verified: tests/fixtures/make_fixtures.py, py test_harness, browser fetch in runner.html)
- [x] Offline comparison: design in einmessen vs rew-api, with a report (verified: report `tests/reports/us004-offline-comparison.md` generated by `tests/tools/us004_report.py`, 54/54 checks pass, taps bit-identical to the rew-api WAVs)
- [ ] Live comparison: einmessen measurement vs REW measurement (relative delays, magnitude shape), with a report (D-007 limits apply). Needs the owner (REW measurement + mic placement; not possible autonomously under D-007). The offline comparison above stays autonomous. (needs the owner (D-007))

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
- [ ] Sessions in IndexedDB (measurements, settings, mic calibration) (built, verification open: reload restores positions and variants (passes 2/4); bit-identical comparison and mic-cal persistence not checked; db tests use a fake IDB)
- [ ] JSON export/import of sessions (round trip lossless) (built, verification open: codec level verified (tests/sim/store-artifacts P-JSON); UI import/export round trip not E2E-tested)
- [ ] WAV export: one file per Setup group or one mono file per driver, named `FIR_<variant>_<group|driver>.wav`, 32-bit float, at the session rate (44.1/48/96 kHz, D-035); the 2.1 template = Tops + Sub (the owner setup is one example) (architecture section 6, D-034) (built, verification open: verified at 48 kHz (pass 4, test_store_independent); 44.1/96 kHz export open)
- [ ] Generic gains statement per driver; for shared drivers +20*log10(n) dB if the inputs are averaged instead of summed (built, verification open: verified for n = 2 (+6.02 dB, pass 4); n > 2 worker-tested only)
- [x] `meta.json` carries the routing matrix, the designFingerprint and the SHA-256 of each file (verified: downloaded meta.json for both DJ and Live has designFingerprint (SHA-256 per variant), sha256 per file and the topology, E2E pass 6; the metadata preview only fills these at download time, a low UI hint)
- [ ] The export re-validates the taps itself (PV-9: finite, length within the limit, max gain <= 0.0 dB by exact DFT) (built, verification open: cut-only refusal verified (store-artifacts); non-finite/max-gain paths worker-tested only)
- [x] Zip with metadata: latency/pre-delay, gains, variant, design parameters (verified: Python zipfile testzip (test_store_independent), pass 4 download)
- [ ] Mic calibration file loading (REW/miniDSP format) (built, verification open: REW format verified (cal_plus3.txt, passes 2/4); miniDSP format worker-tested only)
- [x] Arbitrary filter lengths exportable (D-005) (verified: 57,600 / 33,696 / 2^17 taps)
- [x] Export states explicitly which gains it carries and which the playback system provides (AD S-5), stated generically, D-032; e.g. in the owner setup sub +6 dB because REAPER averages L+R at the mono output; shared drivers: how the inputs are summed (verified: meta gains carriedByFiles / playbackMustProvide (passes 1/4))
- [ ] Low (worker-ui): the session export has an option that leaves out all raw recordings (architecture section 6 allows it; the UI has no option yet)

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

**Build state (2026-12-23, from status.md, defects.md and the commit log; the QE per-criterion sweep is pending):** in progress (worker-engine). Built so far: the shared live analysis (SLM/RTA), Live-mode Compare in the UI (ux-spec 13.3), stop reasons (BUG-024 verified, `live_checks` 27/27). The engine side of the live transfer function is still in progress.

**Acceptance criteria:** (ux-spec section 13, architecture section 14, engine-spec section 12)
- [ ] v1 = noise reference only (periodic pink noise, einmessen plays it) and a single driver at a time, or one input through the user's playback system; the UI shows "Reference: test noise" with "programme - later" greyed and the reason in the tooltip
- [ ] Continuously updating transfer function per frame (one period, about 1.4 s) with magnitude, phase (bulk delay removed), coherence and IR/ETC; exponential averaging over frames (1/2/4/8/16/infinity, default 4), variable smoothing by default
- [ ] Delay from the averaged response, smoothed with the averaging time tau (default 4 periods), with a Freeze button; no separate delay finder (engine-spec E-54a v1.19)
- [ ] Coherence display: blank below 0.5, fade from 0.5 to 0.9, full at >= 0.9; the label always names the frame length ("coherence (1.4 s frames)"), never on one axis with the measurement's block coherence
- [ ] Programs run at most 120 s and stop by themselves; an explicit seamless "+120 s" continues at the end of the current program; no auto-continuation; each program is checked by the governor; level locked while it plays; hidden-tab stop and all watchdogs apply. (An AD challenge on the fade-less continuation is still open.)
- [ ] Never produces takes or design inputs; a live result can only be kept as a snapshot reference trace; a live TF through the playback system is a qualitative check, never a verify measurement
- [ ] Reachable via Measure mode `Measure | Verify | Live`; dock context lane `Live TF {driver}` in every view, selected automatically when it starts (a context change, navigation never stops output); the dashboard response panel can show it at full size
- [ ] Compare overlays: target, previous take of a position, prediction at a position, reference traces
- [ ] Tooltips on every term (D-038), including coherence and frame length
- [ ] Live mode stops by itself after 10 minutes without user interaction, after a visible 30 s warning (engine-spec E-54a v1.19); in v1 it is defense in depth, unreachable thanks to the 120 s cap, and testable via a sim-only hook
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

**Build state (2026-12-23, from status.md, defects.md and the commit log; the QE per-criterion sweep is pending):** the engine side is built and AD-approved (render-then-play preview, governor checks, unity-gain rule); `tests/e2e/preview_equiv.py` exists. UI and the per-criterion verification are to be confirmed by the QE sweep.

**Acceptance criteria:**
- [ ] Source: the preview uses only generated pink/multinoise; file and device sources are refused in v1 (programme material goes to US-009)
- [ ] Render-then-play: filters are applied offline (OfflineAudioContext at the session rate; per driver: sum of routed inputs x route gain, then ConvolverNode with the exported taps, disableNormalization asserted) and only the finished buffer is played
- [ ] The renderer matches an exact float64 convolution at each supported rate (44.1/48/96 kHz) with RMS error <= -90 dB re output, max error <= -80 dB re peak, and lag exactly 0 per driver (AE design-spec section 13)
- [ ] Before playing, the governor checks the rendered output: per-channel sliding RMS <= active cap (strict cap -35 dBFS RMS until the D-056/E-90 implementation lands and the AD review passes, then -20 dBFS RMS (peak <= level + 14.1, absolute -5.9; above -35 only with a fresh D-018 chain attestation)), peak limit, only allowed channels non-zero, pink provenance, design cutOnlyPass true, no route gain > 0 dB; shared-driver sums above the cap are refused. The check refuses if RMS (1 s) > cap + 0.5 dB, RMS (300 ms) > cap + 3 dB, peak > cap + 18 dB, or peak >= -6 dBFS. Source rule: per-input level <= -35 - 10*log10(n_max) dBFS RMS (owner topology: -38) with a distinct seed per input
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
**Decisions:** D-052, D-041, D-007, D-033, D-038, D-039

Boundaries (architecture sections 13.3 and 14): US-010 is single-channel analysis (SPL, RTA of mic and programme, no output) and the dock that hosts the live TF of US-007; US-007 is the dual-channel live transfer function pipeline. Both share the pipeline `src/engine/live/`. Affected lanes: E (live worker, second capture port), U (dashboard view), contracts.

Concept: ux-spec section 10; data flow: architecture section 13. Constraints known so far: the dashboard must respect the safety rules (D-007/D-033); any live sound only via the app's normal play path.

**Build state (2026-12-23, from status.md, defects.md and the commit log; the QE per-criterion sweep is pending):** partly built: the dashboard with SPL, RTA, the mic-minus-programme Diff with a live room-noise reference (BUG-044 verified, `monitor_checks` 34/34), dashboard snapshots in a traces store (DB v3, `validateTrace` in the contracts) and the live dock lane. Remaining criteria to be confirmed by the QE sweep.

**Acceptance criteria:** (from ux-spec section 10 (v1.31) and architecture section 13; P0 = first build, P1 = next; the open ones are all specified to build in ux-spec 10.2, including the dashboard learning captions in 10.2.6b)
- [ ] Dashboard view `#/dashboard` (key 0) as a sixth view, left of Setup; default when a session with a complete setup opens; it produces no sound (only STOP, plus one labelled P1 re-measure button that follows the safety rules)
- [ ] SPL tile (D-039 section 2): relative dBFS(A/C/Z) first, caption "relative, no SPL calibration", never shown as dB SPL until verified; weighting A/C/Z, time F/S, Leq period selector, Reset with 10 s undo, LAeq / LAS / LCpeak max; weighting runs on the audio thread (built, verification open: SPL tile details (weighting/time/Leq/Reset undo) not yet checked)
- [ ] D-052: readings (SLM, meters, dock) are shown in dB SPL (with weighting, e.g. dB(A)) as the primary unit, estimated from the cal file and clearly marked "approx. dB SPL (from the cal file, not yet verified)" until the REW cross-check (+/-0.5 dB, same UMIK, same signal; the owner starts REW's SPL meter by hand, agents only read) or a 94 dB calibrator step confirms it, after which the mark goes; dBFS stays visible as the secondary unit and all safety limits stay in dBFS (sequence: after BUG-054 and D-050)
- [ ] DIN 15905-5 preset (P1): LAeq 30 min rolling (reference <= 99 dB(A)) + LCpeak (<= 135 dB(C)), with the note "At the mic position, indicative, not a compliance measurement"; while SPL is only relative, the limit lines read "limits need SPL calibration" and show no margin; optional user limit warning (built, verification open: DIN 15905-5 preset not yet checked)
- [ ] Meters tile (mic, programme input, last-run output levels with clip indicator) and status tile (output state, profile and cap, rate, cal state, active variant + latency, design/export staleness, each line links to where it is resolved) (built, verification open: meters/status tile links not yet checked)
- [ ] RTA of the measurement mic ("FFT RTA", Hann-windowed fractional-octave band power, 1/3 default, 1/6 / 1/12 / 1/24, Fast/Slow/Infinite averaging, bars or line); resolution-limited bands are merged and greyed, never faked detail; peak hold; Y axis dBFS (dB SPL once verified)
- [x] The dashboard is the large form of the persistent spectrum pane in the app shell (D-041, US-002); the pane and the dashboard RTA share the live-analysis data (verified: QE sweep 2026-12-23: the dock check (the dashboard is the large form of the dock))
- [x] Programme input (P1): a freely chosen input device and channels in Setup (D-039 section 3: the app knows only audio devices, no BlackHole or REAPER concept), 1-2 channels, analysis only with no route to any output; if the programme device is also the output device, an info hint asks the user to pick the channels carrying the mix (the app cannot know which channel carries what) (verified: QE sweep 2026-12-23: live_checks: mic device with disjoint channels, the mic channel refused, 'also an einmessen output', loss stops nothing)
- [ ] Mic minus programme difference "Diff" (P1): ratio of long-averaged power spectra, only with Slow/Infinite averaging and >= 10 s of data, smoothed to at least 1/6 oct, bands where the programme is less than 10 dB above the mic noise floor hidden, labelled "approx. magnitude from programme (power ratio), no phase, no coherence, biased by room noise and reverb" (built, verification open: verified against ux-spec v1.29 section 10.2.4 in monitor_checks (disabled with a reason, collecting text, dB-only mode, titles, info, no-reference/missing/stale chips with links, re-record clears); one check is red until worker-ui changes the missing chip's link text)
- [ ] RTA snapshots (P1, up to 8, stored in the session); target overlay on the RTA as level-matched shape only (in Diff mode or with the pink-noise reference), otherwise disabled with the reason (built, verification open: snapshots and target overlay not yet checked)
- [ ] Response panel: measured spatial average, predicted for the active variant, target, verified (P1), pinned reference (P1), SNR band; deviation readout; stale designs drawn at 50 % with "out of date, Recompute"
- [ ] Positions column with per-driver grades, take counts and last run; SPL visible in every session view via the monitor dock's SPL block (no separate status-bar readout; D-041/D-042, ux-spec 12.6 and 10.2.1) (built, verification open: positions column and the status-bar mini SPL on every view not yet checked)
- [ ] Safety-neutral: no output, no route to destination (tested, same rule as the mic, PV-7); live analysis in its own worker so measurements and meters never disturb each other; updates <= 20 Hz, latest value only, outside the store; a hidden tab pauses the display; plot wrapper RTA mode at about 15 fps (built, verification open: verified for the Diff link (navigates only) and the programme input (plays nothing); the rest of the dashboard not yet checked)
- [ ] Flexible workflow (ux-spec 10.3): every view reachable at any time (keys 0-5) and never blocking; the guide strip is the dismissable wizard and offers "do this next" per scenario (full setup, quick re-check, verify filters) that changes only guidance texts; the current/stale/invalid vocabulary and badges are the same everywhere, each badge tooltip says what changed; undo/redo covers design parameters, routing edits, exclude/include and deletions; pin variant result as reference (P1)
- [ ] Tooltips (D-038): every technical term in the dashboard has a two-level tooltip (short definition plus expandable why/how and glossary link); the tooltip coverage test is green
- [ ] Learning-mode captions for the SPL tile, RTA and response panel (ux-spec section 3.6) (built, verification open: learning captions on the dashboard not yet checked)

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
**Decisions:** D-034, D-035, D-039, D-047

**Build state (2026-12-23, from status.md, defects.md and the commit log; the QE per-criterion sweep is pending):** the IndexedDB `exports` store is built; verify takes exist as stored measurements outside the design; takes per position with an active take and the dependency states are to be confirmed by the QE sweep.

**Acceptance criteria:**
- [ ] `Measurement.take` (1, 2, ... per position, set by the store) and `positions[].activeTakeId` (default = newest); designs use the active takes
- [ ] Changing the active take makes dependent designs stale automatically (`inputsFingerprint` over the measurement ids)
- [ ] Dependency states are selectors, never stored: setup/topology hash, then takes (`invalid` if its drivers or rate don't match the current topology/rate), then designs (`stale` if the fingerprint differs, `invalid` if any input take is invalid), then exports; shown in the UI
- [ ] Exports are records: new IndexedDB store `exports` { id, sessionId, designId, designFingerprint (SHA-256 over the exported taps + meta), createdAt, files: [{ name, sha256 }] }, metadata only, no blobs; the UI states when exported files are older than the current design
- [ ] Session export includes the export records; ID_REFERENCES gain export.id/sessionId/designId
- [ ] `Pin take` keeps the raw recording of a superseded take; unpinned superseded takes keep only their results
- [ ] A take without raw data remains usable for the design; `Re-analyse` is disabled with the reason "Raw recording was dropped; pin takes to keep it"
- [ ] Take status (D-047, AD challenges section 36): a take whose slip detection is inconclusive (engine warning `slip-detection-unreliable`) has status "unverified", not "good"; it is excluded from designs by default; an explicit per-take "use anyway" includes it; there is no auto-keep for unverified takes; the run result card proposes Redo with the cause
- [ ] New take checks (architecture section 13.4, revised): a new take is never refused for a rate, cal, routing or chain-gain mismatch; it becomes the active take, and earlier takes turn invalid via the dependency states on a rate mismatch, a driver no longer in the topology or on a different output, or a recorded chain gain that no longer matches (also a take that did not finish OK); a different cal file never invalidates a take (calibration is applied at display time, D-016); a warning if the level vs the previous take of the same position differs by > 1 dB (timing-ref driver, 1/3 oct, 500 Hz-2 kHz); an info note if the takes come from different audio sessions or are > 24 h apart
- [ ] P1 (ux-spec roadmap U6, worker-ui): Analyze "Compare takes" compares the new take of the main listening position with the previous one, level-aligned on the 500 Hz-2 kHz median, and shows a one-line verdict "Redesign recommended" or "Still fits" per the AE's design-spec v1.32 F-115 thresholds: below 300 Hz more than 3 dB over at least 2 adjacent 1/6-octave bands; 300 Hz-10 kHz more than 1.5 dB in any 1/3-octave band; a sub arrival change of more than 0.25 ms; a level-only shift gives "check the chain gain". Texts from the UX specialist, AE agrees the verdict rules, QE verifies; the guide strip's quick re-check (S2) already points there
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
**Decisions:** D-007, D-033, D-039, D-046

**Build state (2026-12-23, from status.md, defects.md and the commit log; the QE per-criterion sweep is pending):** built end to end in the simulator: design side (refuses kind 'verify', predict, `compareVerify`), Verify run path in the UI (predict, setFeedMap, verify ladder, runMeasurement kind 'verify', compareVerify; verify takes excluded from the design), `tests/e2e/verify_flow.py` 16/16 per the QE; live Verify is refused (D-046). Open: BUG-038 (compareVerify for legacy designs; a projection fix is in the log, QE verification not yet reported) and BUG-045 (take card name, fix pending verification).

**Acceptance criteria:**
- [x] `Measurement.kind: 'design' | 'verify'` (default `'design'`); verify adds `verify: { designId, designFingerprint }` (verified: QE sweep 2026-12-23: verify_flow: kind 'verify', separate verifyIds, tagged with the variant)
- [ ] The design refuses verify measurements as inputs (assert in `spectra.py`); they can never enter an average (built, verification open: verified at UI level (verify takes are never design inputs; the design takes stay at 3); the spectra.py assert is worker-tested only)
- [x] Stimulus and safety identical to any measurement (D-007/D-033); the plan uses the verification settings (tPreS = 0.6, periodSamples = 131072 at 44.1/48 kHz when the design has phase correction) (verified: QE sweep 2026-12-23: -50 dBFS first step, the ladder steps and the safety checklist; a feed-map change disarms, so the safety check is repeated)
- [x] Design-client op `predict({ designId, positionId })` returns predicted curves at that position from the active design-input take times the design's filters; without a design-input take the UI shows the verify curve against the target only (verified: QE sweep 2026-12-23: verify_flow, the predict op feeds the card 'Verified vs predicted')
- [x] "Verified vs predicted" view (ux-spec 10.3.5): Measure | Verify mode with its own feed map, filters-loaded checklist, per-input measurement; per position deviation, timing and polarity (verified: QE sweep 2026-12-23: verify_flow, the card 'Verified vs predicted +/-x dB ... timing ... polarity')
- [x] The verify stimulus goes to the playback system's inputs via a feed map (input to output channel), not to the drivers; default one input at a time (L, then R); L+R together is optional with the comb-filter note (verified: QE sweep 2026-12-23: 'Feed L to out n, R to out m', one input at a time)
- [x] The before-any-sound checklist adds "Filters loaded: {variant} in your playback system" in verify mode (verified: QE sweep 2026-12-23: 'Filters loaded: {variant} in your playback system' in the view and in the safety dialog)
- [ ] Per position: verified vs predicted at 1/3 oct, level-aligned at 500 Hz-2 kHz, within the drivers' correction ranges, guide +/-1.5 dB at 35 Hz-12.5 kHz, design-flagged nulls excluded; timing sub vs main within +/-0.25 ms of predicted (determined from the group delay of the summed response in the crossover band; valid only when the mic is at a measured position, otherwise informational; AE, ux-spec section 10.3.5 v1.17); polarity check (built, verification open: deviation, timing and polarity are shown (verified); the numeric tolerances are checked at engine level only)
- [x] Verify takes stay tagged with their variant and are marked "verified against an older design" after a design change (verified: QE sweep 2026-12-23: 2 takes marked 'verified against an older design', variant tag kept)
- [x] D-046 (amended): under the strict profile every live Verify is refused by the engine ('verify-supervised-only', AE F-114, AD-agreed); Verify in the simulated adapter is allowed; live Verify only in a future supervised mode (owner present) (verified: QE sweep 2026-12-23: live adapter: start disabled with the D-046 text; engine gate in the sim tests)
- [x] Autonomous tests use only the simulated adapter; a live verify run is not done by agents (D-039) (verified: QE sweep 2026-12-23: all QE verify E2E use ?audio=sim)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-013: Measurement runs with more than 7 drivers per position (multi-run merge)

**As** a sound engineer with a large system (e.g. 3-way stereo + 2 subs = 8 drivers),
**I want** to measure more than 7 drivers per position as several runs that are merged,
**so that** the universal topology (D-034) is not limited by the 7-driver maximum of one Hadamard run.

**Status:** draft (backlog; not yet selected; recommendation for the owner)
**Depends on:** US-001 (engine), US-002 (Measure view, routing editor)
**Blocks:** none
**Decisions:** D-034

The routing editor limits a position to 7 drivers for now ("several runs per position - not yet supported"). The architect already envisaged the merge: runs are merged only if the reference main driver repeats to A7 precision. Engine and UI work.

**Acceptance criteria:**
- [ ] To be defined (several runs per position with a merge check: merge only if the reference main repeats to A7 precision; Measure view and routing editor support it)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)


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
- [ ] Setup-agnostic (D-032): output/input device chosen explicitly by the user (never a silent fallback), any channel map; the owner setup (a virtual output device, channels 1-3) is only the test/automation profile (built, verification open: label/channel-count refusals verified (safety-attacks D-026); no-fallback on a real device needs T4-W)
- [ ] Device sample rate 44.1/48/96 kHz (D-035): stimulus length, timings and windows defined in seconds and valid per rate; tests per rate (built, verification open: engine worker tests only; sim kernel verified at 44.1/96 (lib-harness S17)) (note: BUG-055 partially fixed: the adapter opens the device at its own rate; only the strict profile limits it to 48 kHz for now; 44.1/96 kHz need a live check, and 96 kHz also needs the one-period RMS window, still to be built)
- [ ] Capture via AudioWorklet with frame-accurate alignment to the playback start (built, verification open: needs T4-W (blocked by D-044))
- [x] Two-pass drift correction (lag fit, then Kaiser sinc resampling, 32 taps, D-015) (verified: tests/sim/engine-acceptance S3, Q-SENS)
- [x] Exact separation per channel into a complex transfer function and impulse response with absolute timing (Hadamard sum over the segments, divided by X_c); analysis windows shifted by the detected arrival, so latency may exceed one period (D-015) (verified: engine-acceptance S1-S3 (absolute delay); latency > one period (S9) worker-tested)
- [x] SNR and coherence per frequency, derived from the block-to-block variation (verified: QE sweep 2026-12-23: tests/sim/coherence-qe.test.js, coherence gamma^2 vs truth-based S/(S+sigma^2) on 2 channels, white noise 6 dB below the mic, 63 Hz-12.5 kHz: deviation <= 0.005 (tolerance 0.05), noise-free gamma^2 > 0.999; SNR earlier (S5a, S6). Note: with noise only 3 dB below the mic RMS analyse() refuses with 'no signal at the microphone')
- [x] P0 (D-040): the engine delivers interim results during a run: the per-output stimulus spectrum, the mic input for the live RTA, and progressively (per block, as soon as the Hadamard separation is possible) the separated per-driver transfer functions; interim results never disturb the recording or the final result (details with the UX specialist) (verified: QE sweep 2026-12-23: monitor_checks, block events arrive during the run (0-3-6-9 cells), delta finite at blocks >= 2; sweep_us002, the stimulus spectrum per output, the mic RTA and the TF plot are drawn during the run)
- [ ] Safety: hard-coded strict limit (D-007/D-033: pink/multi-noise only, per channel: strict cap -35 dBFS RMS until the D-056/E-90 implementation lands and the AD review passes, then -20 dBFS RMS (peak <= level + 14.1, absolute -5.9; above -35 only with a fresh D-018 chain attestation); no UI, URL, console or file path raises it, D-058), fades on start/stop, emergency stop (built, verification open: verified in Node/sim (safety-attacks 15 tests, safety-live-page, stimulus-provenance, Esc stop 12-53 ms in E2E); real WebAudio gate/fades open (T4-W))
- [ ] D-050: every level increase einmessen plays (the level ladder, the verify ladder and any later level change) rises gradually, at most 6 dB per 10 s (0.6 dB/s), preferably as a smooth ramp; enforced in the engine (the governor), not only in the UI; the -50 to -35 dBFS ladder therefore takes at least 25 s of rising level; the AE specifies the exact form (ramp vs small steps, mic plausibility checks and abort criteria while rising); the live ladder over the speakers waits for it **Amended (owner, 2026-12-25, after her first live measurements): the slow ramp is for the initial level finding only; after a confirmed ladder, measurements, verify and the live transfer function start at their level with the normal fade, without the strictRamp preamble ("That slow ramp is fine for the initial level finding. It is not needed for the measurement.").**
- [x] Pure DSP functions are separate from WebAudio I/O and testable in Node (verified: all engine tests import src/engine in Node)
- [ ] Audio-adapter interface with a WebAudio implementation and a simulated-room implementation (development and E2E without hardware) (built, verification open: sim adapter verified (E2E passes 1-5); WebAudio needs T4-W)
- [x] Simulation tests with known truth (delays, drift, filtering, noise) pass (verified: tests/sim/engine-acceptance.test.js, 19 tests)
- [ ] Live test at -35 dBFS RMS reproduces the spike: relative delays stable within +/-0.05 ms between runs (built, verification open: not run (D-044: no devices; T4-W first, then D-018 snapshot + level ladder))
- [ ] Live test: E-37b broadband IR peak/noise reproduces the spike's L/R figure (the former >= 50 dB criterion; threshold per engine-spec A5) (built, verification open: not run (D-044))
- [ ] Live test: Q10 per-frequency quality >= 25 dB in the valid band (provisional; live thresholds per engine-spec A5, to be confirmed after the first engine run) (built, verification open: not run (D-044))
- [x] A21: calibration exactly once in every view: a constant +3 dB calibration file moves the design-result curves, the Analyze plot and the Design-view plot each by exactly -3.000 +/- 0.001 dB (not -6); JS cal.js vs. Python golden <= 0.001 dB; cross-view comparison is like-for-like only (Analyze vs Design measured curve for the same positions, smoothing and the same window: <= 0.01 dB); full-period (Analyze) vs IR-windowed (Design) curves are informational (<= 0.1 dB) and labelled unambiguously in the views. Measurement data stays uncalibrated; design curves are calibrated and never get the display calibration (D-016, D-019; BUG-014 ruling, confirmed by the architect) (verified: E2E pass 4 (-3.00000 dB per view), tests/py/validation/test_bug014_like_for_like.py (0.00001 dB), test_rew_regression cal-once; note: worker-ui A21 unit tests are red since E-14b landed)
- [ ] Low priority (AE, queued; removes a refusal): the cut-only trim range is 0 to -60 dB (it was 0 to -20 dB), so every channel runs at its own confirmed level and the spread block practically never fires; the remedy order is: einmessen trims further, then the Z-based block with "turn the louder amp down" as the last resort; the control range and its text ("0 to -60 dB") follow (worker-ui, UX)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-002: SPA shell + UX

**As** a sound engineer,
**I want** a slick, usable single-page app with views for Setup, Measure, Analyze, Design and Export,
**so that** I can run the whole measure-analyze-design-export workflow quickly and understand every number on screen.

Owner requirements (verbatim): "the UI looks slick, is usable and easy to understand, tooltips everywhere, good flows, good information density suitable for engineers."

**Status:** in-progress
**Depends on:** US-001 (engine, simulated adapter), US-003 (Design view), US-005 (Export view)
**Blocks:** none
**Decisions:** D-051, D-054, D-042, D-041, D-040, D-001, D-004, D-007, D-010, D-038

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
- [x] No setup-specific wording in the product UI (D-039 section 3): no device or DAW names of any particular rig, no fixed "Tops/Sub"; owner values only as "example" in tooltips; export file names come from the Setup groups (verified: QE sweep 2026-12-23: sweep of all 6 views (text plus tooltip/aria/title) and all TIPS finds no rig-specific device or DAW names or fixed Tops outside device names and 'e.g.' examples; the static scan of src/ui finds only the dev mock adapter (?audio=mock))
- [x] Esc = stop everywhere (verified: E2E in sim: run 12 ms, level check 50-53 ms, idle Esc on all 5 views (passes 1/3/5))
- [x] STOP sits top left, fixed, and is always visible and uncovered at every window size, zoom and font size; the whole UI is responsive (D-051; BUG-054 part 1 verified by the QE's `stop_matrix` 589/664; the step-nav overflow BUG-050 stays open)
- [ ] Hover readouts on all plots (built, verification open: dock spectrum, dashboard RTA and dashboard response verified (QE sweep) in addition to Analyze and Design; the live-TF IR/ETC plot hover is still open)
- [ ] Look and feel: slick, easy to understand, good flows, information density suitable for engineers (reviewed by UX Specialist) (built, verification open: needs the UX specialist's review, not a QE item)
- [x] Playwright E2E for the main flows in simulated mode (verified: checked-in replayable E2E in `tests/e2e/` run by `node tests/run.js e2e`, headless Chromium, sim, real clicks; QE-reported results: main_flow 26/26, verify_flow 16/16, monitor_checks 34/34, routing_checks 31/31, live_checks 27/27, stop_overlap 17/17; also engine_error.py and preview_equiv.py)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass), tooltip coverage test green (D-038)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] The live TF continues on its own while it plays (one engineer carries the microphone around, the other monitors): no per-120 s click and no inactivity timer; it stops only on the watchdog, a stalled-checks stop (LC-1) or STOP; each program is checked by the governor; the level is locked while it plays; hidden-tab stop and all watchdogs apply (owner decision, 2026-12-25)
- [ ] Never produces takes or design inputs; a live result can only be kept as a snapshot reference trace; a live TF through the playback system is a qualitative check, never a verify measurement
- [ ] Reachable via Measure mode `Measure | Verify | Live`; dock context lane `Live TF {driver}` in every view, selected automatically when it starts (a context change, navigation never stops output); the dashboard response panel can show it at full size
- [ ] Compare overlays: target, previous take of a position, prediction at a position, reference traces
- [ ] Tooltips on every term (D-038), including coherence and frame length
- [ ] Programme reference (music as the reference, drift tracking between two input clocks) = P2, later; not part of v1

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass), tooltip coverage test green (D-038)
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
- The same device (a virtual loopback device) may be used for input and output, with disjoint input and output channels.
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] D-052: readings (SLM, meters, dock) are shown in dB SPL (with weighting, e.g. dB(A)) as the primary unit, estimated from the cal file and clearly marked "approx. dB SPL (from the cal file, not yet verified)" until a 94 dB calibrator step confirms it (the in-app REW cross-check was removed by the owner, 2026-12-25, BUG-113; the comparison with REW lives only in the test rig under tests/), after which the mark goes; dBFS stays visible as the secondary unit and all safety limits stay in dBFS (sequence: after BUG-054 and D-050)
- [ ] DIN 15905-5 preset (P1): LAeq 30 min rolling (reference <= 99 dB(A)) + LCpeak (<= 135 dB(C)), with the note "At the mic position, indicative, not a compliance measurement"; while SPL is only relative, the limit lines read "limits need SPL calibration" and show no margin; optional user limit warning (built, verification open: DIN 15905-5 preset not yet checked)
- [ ] Meters tile (mic, programme input, last-run output levels with clip indicator) and status tile (output state, profile and cap, rate, cal state, active variant + latency, design/export staleness, each line links to where it is resolved) (built, verification open: meters/status tile links not yet checked)
- [ ] RTA of the measurement mic ("FFT RTA", Hann-windowed fractional-octave band power, 1/3 default, 1/6 / 1/12 / 1/24, Fast/Slow/Infinite averaging, bars or line); resolution-limited bands are merged and greyed, never faked detail; peak hold; Y axis dBFS (dB SPL once verified)
- [x] The dashboard is the large form of the persistent spectrum pane in the app shell (D-041, US-002); the pane and the dashboard RTA share the live-analysis data (verified: QE sweep 2026-12-23: the dock check (the dashboard is the large form of the dock))
- [x] Programme input (P1): a freely chosen input device and channels in Setup (D-039 section 3: the app knows only audio devices, no concept of any particular virtual device or DAW), 1-2 channels, analysis only with no route to any output; if the programme device is also the output device, an info hint asks the user to pick the channels carrying the mix (the app cannot know which channel carries what) (verified: QE sweep 2026-12-23: live_checks: mic device with disjoint channels, the mic channel refused, 'also an einmessen output', loss stops nothing)
- [ ] Mic minus programme difference "Diff" (P1): ratio of long-averaged power spectra, only with Slow/Infinite averaging and >= 10 s of data, smoothed to at least 1/6 oct, bands where the programme is less than 10 dB above the mic noise floor hidden, labelled "approx. magnitude from programme (power ratio), no phase, no coherence, biased by room noise and reverb" (built, verification open: verified against ux-spec v1.29 section 10.2.4 in monitor_checks (disabled with a reason, collecting text, dB-only mode, titles, info, no-reference/missing/stale chips with links, re-record clears); one check is red until worker-ui changes the missing chip's link text)
- [ ] RTA snapshots (P1, up to 8, stored in the session); target overlay on the RTA as level-matched shape only (in Diff mode or with the pink-noise reference), otherwise disabled with the reason (built, verification open: snapshots and target overlay not yet checked)
- [ ] Response panel: measured spatial average, predicted for the active variant, target, verified (P1), pinned reference (P1), SNR band; deviation readout; stale designs drawn at 50 % with "out of date, Recompute"
- [ ] Positions column with per-driver grades, take counts and last run; SPL visible in every session view via the monitor dock's SPL block (no separate status-bar readout; D-041/D-042, ux-spec 12.6 and 10.2.1) (built, verification open: positions column and the status-bar mini SPL on every view not yet checked)
- [ ] Safety-neutral: no output, no route to destination (tested, same rule as the mic, PV-7); live analysis in its own worker so measurements and meters never disturb each other; updates <= 20 Hz, latest value only, outside the store; a hidden tab pauses the display; plot wrapper RTA mode at about 15 fps (built, verification open: verified for the Diff link (navigates only) and the programme input (plays nothing); the rest of the dashboard not yet checked)
- [ ] Flexible workflow (ux-spec 10.3): every view reachable at any time (keys 0-5) and never blocking; the guide strip is the dismissable wizard and offers "do this next" per scenario (full setup, quick re-check, verify filters) that changes only guidance texts; the current/stale/invalid vocabulary and badges are the same everywhere, each badge tooltip says what changed; undo/redo covers design parameters, routing edits, exclude/include and deletions; pin variant result as reference (P1)
- [ ] Tooltips (D-038): every technical term in the dashboard has a two-level tooltip (short definition plus expandable why/how and glossary link); the tooltip coverage test is green
- [ ] Learning-mode captions for the SPL tile, RTA and response panel (ux-spec section 3.6) (built, verification open: learning captions on the dashboard not yet checked)
- [ ] The SPL readout updates at least 5 times per second, with a latency of at most 0.3 s (owner request, 2026-12-25; engine-spec E-61c: filter hop at most 0.1 s; BUG-103)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass), tooltip coverage test green (D-038)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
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
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-014: Room-noise robustness (einmessen works in a normal, noisy room)

**As** an audio engineer measuring in a real venue,
**I want** room noise never to stop or fail a ladder or a measurement, only to lower the grade, cost averaging time or trigger a re-take of the affected blocks,
**so that** I can measure in a normal, noisy room and not only in an absolutely quiet one.

Owner (verbatim): "If you're building something that only works in an absolutely quiet room, you are building the wrong thing." (D-062)

**Status:** selected (owner decision D-062)
**Depends on:** US-001 (engine, watchdog, ladder)
**Blocks:** M1/M2 measurement runs in noisy rooms (US-002, US-007)
**Decisions:** D-062, D-060, D-050
**Links:** decisions.md D-062; engine-spec E-70e, E-92, E-93 (v1.86); AD challenges.md sections 84-86; BUG-072, BUG-075, BUG-078
**Roadmap:** M1 (ladder), M2/M3 (block re-takes in a noisy room)
**Build state (2026-12-24, PM, from status.md and defects.md):** E-93 is specified and AD-reviewed for the ladder stop (green); the block re-take and the mic items wait for the AE amendment and the AD re-review (MP-2, BR-4); BUG-075 (watchdog (c) in the measurement) is an open follow-up.

**Acceptance criteria:**
- [ ] Uncorrelated room noise (doors, voices, traffic, HVAC, bumps) never stops a ladder or a measurement and never fails a channel; it may only lower the result's grade, cost averaging time or cause re-takes (D-062)
- [ ] Only evidence correlated with einmessen's own stimulus stops an acoustic rule, plus the fixed absolute mic limit as a last resort, set far above normal room events; applies to the ladder, the watchdog, measurement validity, Verify and the live TF
- [ ] The AE audits every acoustic rule against this principle (keep, convert to coherent, or demote to grade/info), recorded in the engine-spec
- [ ] The ladder works when its start is below the room noise (D-060): a start below audibility is the normal case, with presence judged on the coherent level
- [ ] Block-wise robustness (E-92 measurement row, E-93): a burst test on the residual (200 Hz-8 kHz, 50 ms frames, above the run median + 12 dB) plus a band-outlier test for B >= 3; disturbed blocks are rejected whole and re-taken as a sample-exact continuation (at most B extra, within 120 s); the mean over the accepted blocks; rejected blocks are counted and shown (BR-3); too few accepted blocks gives poor/refused
- [ ] A burst never makes a measurement 'invalid'; a burst loud enough to trip the watchdog (a)/(b)/(d) still stops (BR-1); measurement (c) stays broadband with the p95 floor (BR-2); a coherent level jump between blocks is a stop or invalid, never "repaired away" (BR-4)
- [ ] The QE's dress-rehearsal sim proves it with room swings and bursts (rumble, quiet start, door burst, voice burst) and the fault cases (amp wake, chain step, dead path, wrong speaker, a +12 dB step during the measurement) which must still stop or flag; H within +/-0.3 dB of the clean run
- [ ] Watchdog stops are labelled with the real cause: 'sudden-onset' only if the coherent level jumped, otherwise a room-transient code (BUG-078)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-015: Levels in dB SPL: a user-settable target, venue profiles and a relative mode

**As** an audio engineer,
**I want** to set and read the measurement level as actual loudness at the mic in dB SPL, with a target I can change per venue,
**so that** the level means the same thing in a living room and a stadium, and the ladder stops at a loudness I chose instead of at a dBFS number.

Owner (verbatim): "I think things would be much more sane if you started using actual loudness instead of dBFS." And: "Setting the measurement SPL should be supported, 75dB is the target SPL for my living room, a stadium might work completely differently. And uncalibrated measurement can be supported, it's not desirable though." (D-063)

**Status:** selected (owner decision D-063; design draft in architecture section 15)
**Depends on:** US-001, US-002, US-010 (SPL readings), US-017 (mic plausibility)
**Blocks:** M6 (the full design); the minimal loudness stop is part of M1
**Decisions:** D-063, D-052, D-053, D-056
**Links:** decisions.md D-063, D-052, D-053; architecture.md section 15 (15.1-15.8); engine-spec E-80, E-92, E-93; AD challenges.md sections 77, 78, 84, 86; BUG-055 (sample rates)
**Roadmap:** M1 (the minimal stop), M6 (the full design)
**Owner answers (2026-12-24, via team-lead):** REW may be used in S3 for the SPL cross-check (agents read only, the owner operates REW); she has a second uncalibrated mic (the device US-016 calibrates against the UMIK-1). M6's calibration evidence is the UMIK cal file plus the REW SPL cross-check and the mic-vs-mic run.
**Build state (2026-12-24, PM, from status.md and defects.md):** The minimal D-063 ladder loudness stop (E-93 item 1) is specified and AD-green; UI wired and sim-verified; engine build in progress. Readings are still marked "approx. dB SPL (from the cal file, not yet verified)" (D-052); verifying needs a calibrator (the REW cross-check is removed). The rest (user-settable target, venue profiles, relative mode) is design draft.

**Acceptance criteria:**
- [ ] What the user sees and sets is loudness at the mic in dB SPL (e.g. "measure at 75 dB SPL; room 42 dB(A)"); dBFS is secondary information; electrical protection (cap, per-driver power limit, ramp, peak gate) stays in dBFS/W, and the acoustic layer can never raise an electrical limit (architecture 15.1)
- [ ] The target is user-settable, default 75 dB SPL per driver (coherent in-band, Z-weighted, sub included); the ladder stops rising at the first of: coherent SPL >= target with m >= +20, relative mode m >= +30, the electrical limit, the hearing maximum; the stop reason is one of 'target' | 'electrical-limit' | 'hearing-limit' | 'correlated-stop' | 'user' and the UI says which (E-93 (1), architecture 15.3)
- [ ] Readings are in dB SPL from the cal file, marked "approx. dB SPL (from the cal file, not yet verified)" until a 94 dB calibrator step confirms it (the in-app REW cross-check is removed, BUG-113), then the mark goes (D-052, D-053)
- [ ] Uncalibrated (room-relative) measurement is supported but discouraged: targets are expressed relative to the room ("signal 30 dB above the room noise"), the UI shows a persistent non-blocking hint towards calibration and the result card marks "relative (uncalibrated)"; no feature is blocked (architecture 15.7)
- [ ] Venue profiles (session.setup.venue: room / hall / large) set the hearing limits (room 85/95, hall 95/105, large 100/110 dB SPL; code-held absolute ceiling 115 dB SPL); hall/large are a deliberate operator action with a hearing-protection notice, per session, never pre-selected, never persisted, never set by agents, and available only with a valid cal for the current mic gain, a chain-check attestation with live follow-up, and the rig-derived Pe_max-equivalent mic level (architecture 15.8; otherwise the room profile applies and the UI explains)
- [ ] Stored data and exports are unchanged in meaning (data model and migration per architecture 15.6); the safety limits stay dBFS (the strict cap, D-056)
- [ ] Sample rates 44.1/48/96 kHz work for the SPL path (BUG-055: the 96 kHz one-period RMS window and a live check at 44.1/96 kHz)
- [ ] Tooltips explain every new term and unit (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-016: Calibrate a mic against an already calibrated mic

**As** an audio engineer with a second, uncalibrated mic,
**I want** to calibrate a microphone against an already calibrated one: both mics at the same location, a measurement through both, and a calibration computed,
**so that** I can use any mic for real dB SPL numbers without a manufacturer cal file.

Owner (verbatim): "A good feature to have would be to calibrate a microphone against an already calibrated: both mics go to the same location, a measurement is taken through both, and a calibration computed." (D-063 owner answers)

**Status:** selected (the owner set "24 hours to M6", and M6 includes mic-vs-mic; first item to cut if time runs short, see roadmap.md)
**Depends on:** US-015 (SPL), US-001 (measurement path)
**Blocks:** none
**Decisions:** D-063
**Links:** architecture.md section 15.9 (AE method, v1 sequential); engine-spec E-41, E-80; ux-spec (Setup, Microphone)
**Roadmap:** M6
**Owner answer (2026-12-24, corrected via team-lead):** she has a second UNCALIBRATED mic, which is the device the feature calibrates (D) against the calibrated UMIK-1 (the reference, R). The run is live in S3: R = UMIK, then D = her second mic, then R again. Open: the second mic's type and connection (USB vs analog via an interface; the calibration is bound to the input gain). M6's calibration evidence also includes the REW SPL cross-check (US-015).
**Build state (2026-12-24, PM, from status.md and defects.md):** Not built (design draft: the AE's method and the architecture section).

**Acceptance criteria:** (verified in the simulator first, then live in S3)
- [ ] Procedure (v1 sequential): reference mic R (with a cal, ideally SPL-verified) and mic D measured R1, D, R2 at the same spot (capsule position within +/-1 cm, same orientation), one driver alone, B >= 3, level so that m >= +30 in-band (minimum +20), the normal measurement path with raw H (D-016) and the same window and length for all takes
- [ ] Repeat gate: R1 vs R2 differing by more than 0.5 dB (mean 500 Hz-2 kHz) gives "the setup moved or the room changed, repeat" and no result
- [ ] Frequency response: d(f) = 10*log10(S(|H_D|^2) / S(|H_R|^2)) with the powers smoothed first (1/6 octave up to 2 kHz, 1/3 octave above); cal_D(f) = cal_R(f) + d(f); a valid band of SNR >= 30 dB and |R1-R2| <= 1.0 dB, contiguous around 1 kHz, held constant outside
- [ ] Sensitivity: K_D = K_R - the mean of d(f) over 500 Hz-2 kHz, valid only for D's input gain at measurement time (recorded); the SPL status is inherited (verified reference gives "derived from a verified reference", provisional gives provisional), never a copied splVerified
- [ ] Uncertainty per band u(f) with bands above 1.0 dB flagged and held; the result card reads "good to +/-x dB between a and b Hz; sensitivity +/-y dB"
- [ ] Output: a MicCal with source 'derived' (referenceCalSha, referenceSplStatus, againDb, uncertaintyDb, validBandHz) plus a REW-format text export
- [ ] UI flow in Setup, Microphone: "Calibrate this mic against a calibrated one": choose R, place both, measure R, swap, measure D, swap back, measure R; show the curve with its uncertainty band, then "Use as calibration for D"
- [ ] Tooltips and plain-language explanations for every term (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-017: Mic plausibility check: warn when the mic reads implausibly low

**As** an audio engineer,
**I want** einmessen to notice when the mic input is attenuated (for example a turned-down input volume) and to tell me the effect,
**so that** a mic reading 10-20 dB low does not silently move the safety margin and the dB SPL numbers.

Owner (verbatim): No verbatim quote recorded: found in the first live runs (the owner's mic read low) and specified by the AE and the AD as part of the GOAL (E-93 item 2; AD MP-1..MP-4).

**Status:** selected (part of the GOAL, 2026-12-24)
**Depends on:** US-001 (ladder), US-015 (SPL), US-002 (warning display)
**Blocks:** M1
**Decisions:** D-062, D-063, D-056
**Links:** engine-spec E-93 (v1.86); AD challenges.md sections 84 and 86 (MP-1..MP-4); ux-spec v1.101 text; worker-engine item (2)
**Roadmap:** M1
**Build state (2026-12-24, PM, from status.md and defects.md):** UI warning built (worker-ui, unit-verified; the sim room's mic is plausible so it did not fire in the browser); the engine side (E-93 item 2, v1.90) was not in the tree at the last QE check; the primary hiss test needs one read-only measurement by the QE on the owner's UMIK-1; the AD's MP-2 condition (tighten the limits by the offset) is part of the pending amendment.

**Acceptance criteria:**
- [ ] 'mic-reads-low' is a warning, never a block: the primary test compares the mic's own hiss in 10-16 kHz (at maximum input volume, a per-model constant) with what is measured; a reading more than 6 dB below it means the input is attenuated; it needs one read-only measurement by the QE on the owner's UMIK-1 (no sound), until then the test is off
- [ ] Fallback test: an idle room below 22 dB(A) gives a warning, 22-28 dB(A) an info
- [ ] Offset estimate (MP-1): the offset d is estimated from the ladder's coherent gain against the expectation (AE formula)
- [ ] Effect (MP-2): at d >= about 6 dB the mic limits (a)/(b) are tightened by min(d, 15) dB for the session, or the run above -35 dBFS is refused without a chain-check GO; SPL is switched to relative mode
- [ ] A high reading never loosens anything (MP-3)
- [ ] The warning names the effect (MP-4): a mic reading low moves the loudness backstop up and shrinks the safety margin, not only "check your mic's input volume"; it shows before any sound and in the ladder result
- [ ] The QE's dress rehearsal includes the mic reading 10, 15 and 20 dB low and asserts the warning, relative mode and the tightening
- [ ] BS-1 (AD section 111) is a condition on recording the mic's self-noise: recording it drops the 15 dB mic-limit tightening, so an SPL-defined mic limit (about 91 dB SPL for the room profile, tighten-only) must land first; until then the self-noise is not recorded and the 15 dB tightening stays

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-018: Operator overrides: every safety block can be overridden by the operator

**As** an audio engineer under time pressure,
**I want** to override any safety refusal or stop with an explicit "I understand and accept the risk", with an unmistakable indication that the override is active,
**so that** the tool never tries to be smarter than me when the show starts in ten minutes.

Owner (verbatim): "This is supposed to be a tool for audio engineers. Every time safety prevents something, there should be the possibility to say 'I understand and accept the risk', with ample visual indication to the override being active. Nothing worse than a tool trying to be smarter than you under pressure when the show starts in ten minutes." (D-064)

**Status:** selected (owner decision D-064; owner-requested priority 2026-12-25; design draft in architecture sections 16 and 18)
**Depends on:** US-001 (governor), US-002 (UI), the architect, UX and AD designs
**Blocks:** M2
**Decisions:** D-064, D-058, D-033, D-056
**Links:** decisions.md D-064; architecture.md sections 16 and 18 (implementation plan); ux-spec 5.7; AD challenges.md sections 80, 82; CLAUDE.md (agents never override)
**Roadmap:** M2
**Build state (2026-12-24, PM, from status.md and defects.md):** Design draft v3 (architect) with AD risk notes; the implementation is in the parked override build (/tmp/worker-ui-park/override) and is on the deferred backlog; not built in the tree.

**Acceptance criteria:**
- [ ] FIRST (owner-requested priority, 2026-12-25; owner: "I explicitly asked for an override option. Can I override the -35 dBFS? Or the -20?"): the two overrides she named: 'level-cap' (above the -20 dBFS hard cap) and 'black-box-cap' (above -35 dBFS for undescribed outputs), after BUG-102 and BUG-101; worker-engine builds the registry and the grant flow (architecture 16 and 18.4), worker-ui wires `lane/override`, the AD reviews; then the rest of the override list
- [ ] Every refusal or stop rule offers an override, after a plain-words statement of what is overridden and the risk, per the inventory in architecture 16.2 (rules the architect proposes as not overridable are an owner decision: output device no-fallback, sample-rate mismatch, provenance, gate dead-man; the cut-only export rule)
- [ ] Override row 'black-box-cap' (architecture 16.2; per the owner, via the architect): the black-box cap BB-1 (at most -35 dBFS for outputs without a speaker description) is overridable like every block: raise-to at most -20 dBFS, or further only together with the level-cap override
- [ ] One override registry in the engine, in memory only, a #private governor field with a single grantOverride(rule, params, assertion) method that verifies the assertion itself; no other write path (a static check by the QE)
- [ ] Scope: per rule and per page session; ends on reload, session change, device change, close() or "End override"; never persisted, exported as a setting, or copied by session import
- [ ] Granting is the dialog plus a plain "I understand and accept the risk" button; never possible for agents or automation: no grants in agent sessions (CLAUDE.md rule, like the at-rig box and the attestation)
- [ ] While any override is active it is conspicuous and persistent: a coloured frame around the app, a banner "Safety override active: {rules}, End all", the window title prefixed with a warning mark, the output band and STOP area badged, the safety chip red; "End override" is always one click and never needs verification
- [ ] Every result carries the overrides active at its time (measurements, ladder results, designs, exports with meta.json and a README line, live and preview runs); telemetry events override-granted, override-ended, allowed-under-override
- [ ] The override build is reviewed by the AD (which rules, scoping, logging) and tested by the QE (no other write path; agents cannot grant; the visual state)
- [ ] Tooltips and plain-language texts for every override dialog and banner (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-019: Per-setup profiles: no rig in the code

**As** an audio engineer with any rig,
**I want** einmessen to hold my chain data and rig defaults as per-setup data, never as constants in the code,
**so that** einmessen works for any setup and does not even know which interface or virtual device the owner's rig uses.

Owner (her exact words name her interface and her virtual device and are omitted here; the point: which interface and virtual device her rig uses is a detail of her setup, and einmessen shouldn't even know about it). And: "einmessen is supposed to be universal, independent of concrete setup." (D-032); CLAUDE.md rule: "NEVER let the owner's setup leak into the code."

**Status:** selected (owner request, D-032)
**Depends on:** US-001 (safety policy), US-003 (design presets), US-002 (setup UI)
**Blocks:** M4
**Decisions:** D-032, D-057, D-058
**Links:** architecture.md sections 17 and 18; AD challenges.md section 82 (trust model, T1..T8); BUG-079 (safety-policy.js), BUG-081 (presets.json); CLAUDE.md rule
**Roadmap:** M4 (with M2 for the safety-policy part if the owner wants it earlier)
**Build state (2026-12-24, PM, from status.md and defects.md):** Design draft (architecture 17, AD trust model); implementation on the deferred backlog; BUG-079 and BUG-081 open; the parked presets rig removal (worker-design) is waiting.

**Acceptance criteria:**
- [ ] Output profiles are local per output (key = the output identity: device id + label + channel), stored in the browser profile, never exported and never imported: a session from elsewhere never brings trust with it (architecture 17.1)
- [ ] A chain-gain record counts only if the owner approved it through the same plain confirmation dialog as overrides, and it matches the output key and every stored value; a stored flag alone means nothing; versions never go backwards; the trust model of architecture section 17 follows the plain-button grant (the architect revises it)
- [ ] An unknown or changed output means an unknown gain: confirmed-power drivers are refused (no source), everything else starts at -50 dBFS and the ladder measures before anything louder; the ladder's acoustic lower bound voids a record that is too low for the session (T4)
- [ ] Agents can use approved records but never create, change or approve them (a static check, T8)
- [ ] The owner's current code constants (reference sha, per-output gains, attestation URL) become her approved output-profile records, created once by her, and are then deleted from the code; tests use fixtures, never real rig values in code (BUG-079)
- [ ] Design presets keep only method values; rig values (crossover 200 Hz, sub HP 22 Hz, the subsonic roll-off, bands, alignment band) move to the owner profile or test fixture; a design without a topology does not refuse: per D-065 every output is treated as a black-box full-range channel (pure room correction, no crossover, alignment or driver-protection assumptions; the correction bands come from the measured response); a speaker topology is optional extra knowledge; A8 (the rew-api EA reproduction) runs from the fixture, bit-exact (BUG-081)
- [ ] The UI's design service never uses the bare preset or a hard-coded rig fallback: with a topology it passes it as params.topology, without one it passes black-box params (D-065)
- [ ] (pending the owner's answer, architecture 19.4) The names of the allowed output devices are not in the code: they live in `local/device-profile.json` with an approved checksum `local/device-profile.sha256`, written only by the owner; the shipped app knows no device and allows none until the file exists; a device added this way stays at -50 dBFS or lower until its chain gain is approved (section 17); a malformed file allows nothing; agents' live runs stop if the file or its checksum does not match. Alternative: keep the name in the code until the signed per-output profiles exist

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-020: One attestation per measurement sequence

**As** the owner at the rig,
**I want** to attest the amplifier chain once for the whole Main L ladder-and-measurement sequence,
**so that** the live session needs only my start and one attestation, not one per step.

Owner (verbatim): Owner escalation 2026-12-24: "Another day wasted, and not a single successful measurement yet. Heck, we're stuck at the initial calibration!" The goal set by the orchestrator: one successful Main L measurement with the owner doing only start + one attestation.

**Status:** selected (GOAL item (0); orchestrator decision)
**Depends on:** US-001 (governor, ladder, measurement), US-002 (display)
**Blocks:** M1
**Decisions:** D-056, D-061, D-064
**Links:** status.md GOAL section (decision (b), item (0)); AD challenges.md sections 65, 84; worker-engine item (0), worker-ui display
**Roadmap:** M1
**Build state (2026-12-24, PM, from status.md and defects.md):** Not built at the last QE check (the QE counted 2 attestations); worker-engine builds it as item (0); the UI display ("Chain approved by you, valid for this sequence, m:ss left") waits for worker-engine's state shape.

**Acceptance criteria:**
- [ ] One operator attestation covers the Main L ladder and measurement sequence for the same outputs
- [ ] It lasts the session and is cleared only by STOP, any stop (except a 'checks-stalled' stop, see below), a disarm, a device, topology or mic change, "I changed the amp gain", a different output set, or the chain-changed detection (owner decision, 2026-12-25: no time limit)
- [ ] "Start" means the owner's safety statements, start and that one attestation; the QE (or a setup step) does open audio, the mic and the session
- [ ] The attestation is never clicked by agents (CLAUDE.md); the QE harness asserts it is not set by automation
- [ ] Decision (team-lead; AD section 85 N3 stands): any stop clears the attestation. A recovery re-ladder after a more-than +10 dB watchdog (c) trip at some position therefore needs a fresh operator attestation (one click, rare; the owner takes a fresh look after something went wrong). The normal multi-position flow (no trip) runs on the one sequence attestation. Position runs never evaluate chain-gain-changed; only the ladder at the MLP does (AE E-94 v1.92)
- [ ] Decided (team-lead, under the no-features rule; AD section 120 EF-1): a 'checks-stalled' stop latches and re-arms with one click; it does NOT reset the session attestation. Open owner question (c): should a watchdog, onset or chain-change stop still reset the session attestation (rule N3)? Recommendation (team-lead): keep it
- [ ] The UI shows "Chain approved by you, valid for this sequence" (no countdown: the 10-minute lapse was deleted, owner 2026-12-25; the timer removals in worker-engine's change set) and what ended it when it ends
- [ ] The dress rehearsal measures exactly one attestation for the full sequence (not two)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-021: A colourful, fast live spectrum ("mountain range") like mugge's

**As** an audio engineer,
**I want** a colourful, fast live spectrum display like the one in her mugge,
**so that** I can read the room and the signal at a glance in the dock and the dashboard.

Owner (verbatim): "BTW that spectrum view you have there is super boring and slow. for mugge, on the main screen, we had a very pretty, colorful and fast one." (2026-12-24; the parked renderer by worker-ui is adapted from her mugge renderer, F-101/F-133/F-143/F-148)

**Status:** selected (owner request, 2026-12-24; low priority behind the GOAL)
**Depends on:** US-010 (dashboard), US-002 (the monitor dock), US-001 (the live RTA)
**Blocks:** none
**Decisions:** D-041, D-042
**Links:** ux-spec section 10 and 12.6 (dock); worker-ui's parked renderer /tmp/worker-ui-park/spectrum-renderer.js (and its test)
**Roadmap:** M3 (spectrum wiring)
**Build state (2026-12-24, PM, from status.md and defects.md):** A renderer was written and parked by worker-ui (colour LUT, per-column fill with an outline, peak hold with hold + decay and a 3-pass smooth, 12 dB snapped auto-range with fast attack and slow release, display-rate gliding); not wired into the dock.

**Acceptance criteria:**
- [ ] The monitor dock and the dashboard draw the engine's fractional-octave live RTA as a colourful filled spectrum with a peak-hold outline, at display rate with gliding between the 20 Hz updates
- [ ] The colour map, the auto-range (12 dB snapped, fast attack, slow release), the frequency grid and labels follow the mugge renderer; every text on the canvas comes from the UX's labels
- [ ] The level reference is stated (dBFS or approx. dB SPL, D-052) and the cal is applied exactly once (A21)
- [ ] No allocations per frame, no effect on audio state (display only); a hidden tab pauses the display
- [ ] Hover readouts, the tooltips and the plain-language explanations stay (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-022: Live measurement as the primary screen area

**As** an audio engineer,
**I want** the live measurement data (spectrum, approx. dB SPL, live transfer function) to be the large, primary area of the screen, with compact controls,
**so that** I can read what matters at a glance, also on a laptop screen, without wasted space.

Owner (verbatim): "There is a UX thing: those measurements are the most interesting data on the screen. But currently it's squished at the bottom. A lot of the space is wasted." (2026-12-24)

**Status:** selected (owner request; now, not deferred)
**Depends on:** US-002 (the app shell and the monitor dock), US-010 (the dashboard), US-021 (the colourful spectrum), US-007 (live TF)
**Blocks:** none
**Decisions:** D-041, D-042, D-051
**Links:** ux-spec section 12.6 (dock) and section 10 (dashboard); the UX spec for this story is to be written by the UX specialist
**Roadmap:** now (M1 to M3), not deferred. Owners: the UX specialist (spec), worker-ui (build, together with US-021).

**Acceptance criteria:**
- [ ] The live mic data (the spectrum, approx. dB SPL and the live transfer function) is the primary, large, resizable area of the screen
- [ ] The controls are compact, so that the data area gets the freed space
- [ ] STOP and the output band are always visible, at every size, zoom and font size (D-051), and never covered by the data area or its resize handle
- [ ] It works on a laptop screen (the responsive layout rules of D-051; the QE's size matrix still passes)
- [ ] The tooltips and plain-language explanations stay for every term and unit (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-023: Spectrum of the signal sent to the output, next to the mic spectrum

**As** an audio engineer,
**I want** to see the spectrum of the input signal, be it the generated test signal or the live signal going to the PA, next to what the mic hears,
**so that** I can compare what was sent with what came back.

Owner (verbatim): "I also want to see the spectrum of the input signal, be it the generated test signal or the live signal going to the PA." (2026-12-24)

**Status:** selected (owner request; with US-021 and US-022)
**Depends on:** US-021 (the colour renderer), US-022 (the primary screen area), US-010 (the dashboard), US-007 (the live TF reference channel), US-001 (the engine tap)
**Blocks:** none
**Decisions:** D-041, D-042
**Links:** ux-spec section 12.6 (dock) and section 10 (dashboard); the UX spec (together with US-022) is to be written
**Roadmap:** with US-021 and US-022 (M1 to M3). Owners: the UX specialist (spec, with US-022), worker-ui (build), worker-engine (expose a read-only stimulus spectrum tap).

**Acceptance criteria:**
- [ ] A spectrum of the signal sent to the output is shown alongside or overlaid on the mic spectrum in the primary area (US-022): either einmessen's generated stimulus (tapped from the engine, no capture) or, in live/TF mode, the live program reference input (the US-007 reference channel)
- [ ] The same colour renderer and axes as the mic spectrum (US-021), so the two can be compared directly
- [ ] Clearly labelled: "sent to the speakers" versus "heard by the mic"
- [ ] No new output path and no effect on audio state: display only; worker-engine exposes a read-only stimulus spectrum tap
- [ ] The tooltips and plain-language explanations for every term and unit (D-038, D-054), and the level reference is stated

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-024: "We're live" monitor mode

**As** an audio engineer running a show,
**I want** a Live monitor mode in which einmessen plays nothing and only listens, showing the signal going out, the signal the mic sees, and how good or bad we are,
**so that** I can watch the system during the show.

Owner (verbatim): "One use case is 'we're live'. I want to see the signal going out, the signal the mic sees, and how good or bad we are." (2026-12-24)

**Status:** selected (owner request; the owner's real-world use case)
**Depends on:** US-023 (the spectrum of the signal going out), US-021 (the colourful spectrum), US-022 (the primary screen area), US-007 (the live TF with the programme as the reference), US-010 (the dashboard)
**Blocks:** none
**Decisions:** D-036, D-041, D-042, D-062
**Links:** ux-spec sections 10 and 13; architecture sections 13 and 14; engine-spec section 12 and E-54a
**Roadmap:** M3 at the latest (the owner's real-world use case). Owners: the UX specialist (one spec with US-021/022/023), worker-ui, worker-engine (the live TF exists per US-007; check what is missing).

**Scope change to note:** the live TF with the programme as the reference was P2 and "later" in US-007 and in the owner question UX-5 (it needs drift tracking between the two input clocks). The owner's "we're live" use case needs exactly that, so it comes into scope here; the owner question UX-5 is answered by this request.

**Acceptance criteria:**
- [ ] A "Live" monitor mode in which einmessen produces no output at all and only listens (analysis only, no new output path; D-036: programme material is analysed, never played)
- [ ] (a) The spectrum of the program going out (the reference input, US-023) is shown
- [ ] (b) The mic spectrum (US-021) is shown, with approx. dB SPL
- [ ] (c) "How good or bad": the live transfer function (mic against program, US-007) with coherence, its deviation from the target curve or the measured design, and one plain-words quality indicator
- [ ] All of it in the primary area of US-022, with STOP and the output band always visible
- [ ] The live TF with the programme as the reference works for real program material (the drift between the two input clocks is tracked), and says plainly when the margin is low or the room noise dominates (D-062); a room noise burst never stops the monitor
- [ ] The tooltips and plain-language explanations for every term and unit, including the quality indicator (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-025: The default setup is no speaker setup: pure room correction of a black-box PA

**As** an audio engineer with any PA, whose speakers einmessen knows nothing about,
**I want** einmessen to work without any speaker setup, treating every output as one black-box full-range channel,
**so that** I can measure and correct the room without describing my loudspeakers first.

Owner (verbatim): "Default setup is no speaker setup - pure room correction on a black box PA." (D-065)

**Status:** selected (owner decision D-065)
**Depends on:** US-001, US-002 (Setup), US-003 (design), US-019 (per-setup profiles)
**Blocks:** none
**Decisions:** D-065, D-032, D-034
**Links:** decisions.md D-065; architecture sections 4.2 and 11.2; BUG-081 (design side), BUG-033 (arm() requires a topology)
**Roadmap:** M1 (the black-box path is the S1 path: Main L alone), M4 (design)
**Build state (2026-12-24, PM, from status.md and defects.md):** The design side and the UI adaptation are open (BUG-081, with worker-design, the architect, the AE and worker-ui); the tonight path (Main L as one channel) already runs as a single main; BUG-082 (100 Hz HP) blocks it.

**Acceptance criteria:**
- [ ] Without a speaker topology einmessen does not refuse ('topology-required' is replaced): each output channel is one black-box full-range channel, measured and corrected cut-only for the room, with no crossover, sub-alignment or driver-protection assumptions beyond what the measurement shows (D-065)
- [ ] The correction bands come from the measured response of each channel (F-81c on an open edge), never from presets; the design presets hold only method values (BUG-081)
- [ ] A speaker topology is optional extra knowledge (crossover, sub alignment, per-driver protection) that enables more, never a prerequisite; the Setup flow shows it as optional and off by default
- [ ] Safety still applies to black-box outputs: the cap, the ramp, the ladder and the watchdog; without protection data only the cap applies (SAFE-2 refuses nothing it does not know)
- [ ] BB-1 (architecture 3.1/16.2): black-box outputs (no speaker description) default to a cap of at most -35 dBFS RMS; BB-2: the ladder has an HF-only check that stops on a tweeter-like response (a response that is only high-frequency); the per-output "full-range" confirmation (option c) is not built
- [ ] BB-3 (architecture 3.1 and 16.2): a driver counts as "described" only with an explicit `described: true` from the Speakers editor, or with user-entered confirmed protection or way data; anything else, including imported and old sessions, is black-box and capped at -35 dBFS, which is overridable per D-064 (override row 'black-box-cap')
- [ ] BB3-1 to BB3-4 (AD section 108): (BB3-1) the 'described' marker is per output, not per session; (BB3-2) it is set only with a completed description (the driver types plus the required protection high-pass); (BB3-3) templates are confirmed output by output; (BB3-4) the marker is never set by an import or a re-projection. Owners: worker-ui (the editor) and worker-engine (`topologyDescribed` per output), after the morning; `lane/ui` (`0a2dbfb`) stays off main until then
- [ ] BB3-5 (AD section 108): an imported session file can no longer switch off the -35 dBFS protection for undescribed speakers; until this fix is on the live build, nobody imports a session file on the live page (the owner continues her existing session; agents do not import on :8765)
- [ ] BUG-033 reading (confirmed by the architect, architecture section 3.1): the governor's arm() keeps requiring a topology object, and without a speaker setup the UI supplies the black-box topology (one full-range channel per output), so the governor is never topology-less; the verified BUG-033 rule is not weakened (the AD's confirmation is still open)
- [ ] The UI's design service never uses a hard-coded rig fallback (BUG-081 second leak, `LEGACY_EDGES`): without a topology it passes black-box params
- [ ] Tooltips and plain-language texts explain what a black-box channel means (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-027: Live telemetry so the team can read every number without the owner's screen time

**As** an owner with little screen time and a team that must diagnose live runs,
**I want** einmessen to log every number of a live session to a local file that agents can read,
**so that** a failed run can be diagnosed without me reading the meters.

Owner (verbatim): "Can you maybe add a bit of telemetry so you can see all the numbers yourself? I don't have much screen time today and need to use it efficiently." (D-059)

**Status:** selected (owner request, D-059; built and in use)
**Depends on:** US-001 (engine events), US-002 (the UI poster)
**Blocks:** none
**Decisions:** D-059, D-024
**Links:** decisions.md D-059; `tests/serve.py` POST /telemetry; `tests/live/out/`; BUG-080 (file cap)
**Roadmap:** M1 (diagnosis of the live runs); continuous
**Build state (2026-12-24, PM, from status.md and defects.md):** Built (engine events, the UI poster, the endpoint and a summary script); BUG-080 (rotation or warning) is open.

**Acceptance criteria:**
- [ ] The engine emits read-only telemetry about 4 times a second while audio is open: output level and program per out, the attestation source and age, the ladder phase/step/verdicts, the mic levels (RMS unweighted, LAS, C-peak, the in-band coherent level and delay, peak and room noise), the watchdog's expected and measured levels and margins and the gate state, and every stop with its code and details
- [ ] The UI posts it in small batches only to the local test server (`tests/serve.py` POST /telemetry), appended as JSONL under `tests/live/out/` (git-ignored); agents read that file
- [ ] Telemetry never influences output, arming or any safety decision; it is never sent anywhere but the page's own origin on localhost; it is off unless the page was served by `tests/serve.py`
- [ ] A long session does not silently lose telemetry: files rotate or a visible warning appears when the server's 32 MiB per-file cap is reached (the server answers 507, the poster must not switch off for good), and the idle rate is lowered (BUG-080: about 18 MiB per hour at 4 records per second, even idle)
- [ ] A summary script and a QE test cover the endpoint and the poster

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-028: Load, check and verify the microphone calibration

**As** an audio engineer,
**I want** to load my mic's calibration file in Setup, see whether it is usable and whether its SPL numbers are verified, and be told plainly when no calibration is loaded,
**so that** the readings and the loudness stop use a calibration I know about, and I am never surprised by an absent one.

Owner (verbatim): No verbatim quote recorded: found in the live sessions of 2026-12-24 (no calibration file was ever loaded in the live session, so the SPL path ran in relative mode). Related owner decisions: D-052 (readings in dB SPL, marked until verified) and D-030 (the UMIK-1 cal file may go into the repo).

**Status:** selected (found in the live session; part of M6, with the first parts needed from S1)
**Depends on:** US-015 (dB SPL), US-017 (mic plausibility), US-005 (loading REW/miniDSP cal files)
**Blocks:** none
**Decisions:** D-052, D-053, D-030, D-016, D-019
**Links:** architecture section 15.2 (the calibration source table), 13.1; engine-spec E-80, E-41; tests/fixtures (the UMIK-1 cal file, versioned)
**Roadmap:** S1 (load and show the state), M6 (verified SPL)
**Build state (2026-12-24, PM, from status.md and defects.md):** Partly built (REW-format loading; the SPL mark; the E-80 formula pinned by the AE); the verified path needs a 94 dB calibrator step; the REW cross-check session (S3) is removed with the in-app REW verification (owner, 2026-12-25, BUG-113); the SPL comparison rig under tests/ remains as a test.

**Acceptance criteria:**
- [ ] Setup has a clear "Microphone calibration" step: load a REW or miniDSP calibration file (the format check and the Sens Factor sign convention shown), or run without one; the state is always visible (loaded / not loaded / provisional / verified) in Setup, in the dock and in the result card
- [ ] With no calibration loaded the app says so plainly and uses the relative (room-based) mode instead of dB SPL (US-015); it never shows dB SPL without a calibration; it is never a silent absence
- [ ] The calibration is applied exactly once per view and never stored into measurement data (D-016, D-019, A21)
- [ ] The SPL status is bound to the calibration file and the mic input gain: a change of file or gain voids "verified"; verified means a 94 dB calibrator step passed (the in-app REW cross-check is removed, BUG-113) (D-052, D-053)
- [ ] The one-off REW query for the Sens Factor sign (D-053, `GET /audio/input-cal`, once, after the AD's review) is available as a documented step; any further REW call needs a new decision
- [ ] The file's serial and provenance are shown; the UMIK-1 file in the repo is a fixture, not a product default
- [ ] Tooltips and plain-language texts for every term (Sens Factor, AGain, provisional, verified; D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-029: Hearing dose of a measurement session for the people in the room

**As** an audio engineer measuring in a hall or a large venue,
**I want** einmessen to track the cumulative noise dose of a session above the room profile and warn before it becomes a hearing risk,
**so that** measurement runs, which can last minutes per position, do not exceed a safe daily dose for the people near the speakers.

Owner (verbatim): No verbatim quote recorded: the AE and the AD raised it (AD challenges.md section 89: HQ-1 and HQ-2); they are owner decisions, not yet decided.

**Status:** draft (owner decisions HQ-1 and HQ-2 pending)
**Depends on:** US-015 (venue profiles), US-018 (overrides)
**Blocks:** none
**Decisions:** D-063, D-064
**Links:** AD challenges.md section 89 (HQ-1, HQ-2); architecture section 15.8; engine-spec E-95
**Roadmap:** M6 (with the venue profiles)
**Build state (2026-12-24, PM, from status.md and defects.md):** Not built; the two owner decisions (HQ-1, HQ-2) are open and are listed in status.md.

**Acceptance criteria:**
- [ ] HQ-1 (the AE's recommendation, the AD agrees): for profiles above 'room' (hall, large) the UI shows a cumulative session dose (reference: 100 dB(A) is about 15 min/day, 105 about 4.7 min, 110 about 1.5 min, NIOSH); a warning at 50 % of the dose; no new program at 100 % without a D-064 override
- [ ] HQ-2 (the AE's recommendation, the AD agrees): the hearing notice says that the SPL at the mic is not the SPL at a person standing near a speaker, which can be much higher
- [ ] The dose is computed from the actual output levels and durations (the coherent SPL at the mic with the venue margin); it is display and a stop on the next program only, never a new way to raise a level
- [ ] Choosing hall or large stays a deliberate operator action, per session, never pre-selected, never set by agents (architecture 15.8)
- [ ] Tooltips and plain-language texts for the dose and its limits (D-038, D-054)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-030: Published on GitHub Pages, self-contained and usable offline

**As** an audio engineer,
**I want** einmessen published as a web page that works without any third party at runtime, also offline,
**so that** I can open it at a venue without internet and without depending on a CDN.

Owner (verbatim): "Can we build a gh action that build the SPA and publishes it on github?"; "can't we bake everything in, instead of depending on a third party CDN?"; "Checksums and build time downloads are fine. Just want to make sure the result works offline."; for the service worker: "Yes, approved." (D-066)

**Status:** selected (owner request, D-066; the workflow, "bake everything in" and the service worker are approved by the owner)
**Depends on:** US-002 (the app), US-003 (Pyodide design)
**Blocks:** none
**Decisions:** D-066
**Links:** decisions.md D-066; the GitHub Actions workflow; `lane/pages` (to be created by the change manager)
**Roadmap:** after the feature freeze is not required: it is owner-requested publishing work, started by worker-live on `lane/pages` once the change manager has created the lane. Owner: worker-live.

**Acceptance criteria:**
- [ ] A GitHub Actions workflow tests (static, unit, sim) and publishes main to https://ela2342.github.io/einmessen/; Pages is enabled with the source "GitHub Actions" (done by the owner, 2026-12-25)
- [ ] No third party at runtime: Pyodide and its packages are baked into the published site; the build downloads them and verifies them against SHA-256 checksums committed to the repo; any mismatch fails the deploy; the runtime CDN fallback is removed; Pyodide's (MPL-2.0) and numpy's (BSD-3-Clause) licences are published with it
- [ ] Offline: a service worker precaches the whole built site, versioned by commit; it activates only once every einmessen tab is closed, never mid-session; it exists only on the built site and never registers under `tests/serve.py` (:8765, :8790, test servers)
- [ ] Unchanged: real audio still needs an explicit `?audio=live`; all protection stays in the engine
- [ ] Follow-up (eventually): the CI also runs the Python design tier; today it does not, because of git-ignored generated fixtures; the design tests must run in CI

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-031: A Z-weighting variant switch: IEC Z (10 Hz to 20 kHz) by default, plus a REW-compatible wide-band Z

**As** an audio engineer comparing einmessen with REW,
**I want** to switch the dB(Z) reading between the IEC Z and a REW-compatible wide-band Z,
**so that** I can match REW's numbers when I need to, and still have the standard IEC reading by default.

Owner (2026-12-25, on the explanation of BUG-106): "Ok, this is a good explanation. A way to switch between IEC and REW would probably help. IEC is the default, of course."

**Status:** selected (owner decision; not on the critical path to the owner's measurement build)
**Depends on:** US-015 / US-028 (dB SPL readings and the cal), engine-spec E-61a, E-61d
**Blocks:** BUG-106 closes with it
**Decisions:** the owner's answer above (BUG-106, a definition difference confirmed live: REW's Z also counts energy below 10 Hz)
**Links:** BUG-106; engine-spec E-61d; the SLM comparison rig (`lane/slm-rig`)
**Roadmap:** after the critical path; `lane/z-variant` (worker-design); worker-ui after engine-fix lands if the files overlap
**Owners:** the audio engineer (E-61d, reviews the method), worker-design (the engine part, `lane/z-variant`), the UX specialist (the texts, reviews them), worker-ui (the UI)

**Acceptance criteria:**
- [ ] A visible control switches the dB(Z) variant; the default is the IEC Z (10 Hz to 20 kHz), labelled "Z (10 Hz-20 kHz)"
- [ ] The wide-band variant is REW-compatible: the full mic calibration plus a first-order high-pass at about 2 Hz (the fit on the rig data: 2.02 Hz); it is labelled so that nobody mistakes it for the IEC reading ("Z, wide band, like REW")
- [ ] Both variants, with the SLM rig on the same input, agree with their references: the IEC Z with the independent IEC reference, the wide-band Z with REW's Z within 0.5 dB on the rig data
- [ ] The choice does not change any safety limit (all limits stay in dBFS) and is remembered like the other display choices
- [ ] Texts explain, for a smart 18-year-old, why the two readings differ (energy below 10 Hz) and what each one is for

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

## US-032: Continuous multi-output measurement with a live per-output transfer function and coherence view

**As** an audio engineer measuring several speakers at once,
**I want** all outputs measured continuously, with each output's frequency response and coherence updating live on screen until I press Stop,
**so that** I watch the measurement settle and stop when it looks good, instead of waiting for fixed blocks.

Owner (2026-12-25, after her first live measurements, verbatim): "when I suggested the multiple speakers at the same time measurement, and the convolution with a known signal to isolate the speakers, I had a continuous model in mind, not a block based model. You built something else."; "All in all, I would have expected a more dynamic measurement update."; "Why not with a 60Hz refresh rate?". **Decision (owner, going to bed, 2026-12-25):** "Whenever AE comes back, build the recommendation."

**Status:** selected (owner decision D-070; the method is the AE's recommendation from the measured comparison; no further yes is needed for the chosen method)
**Depends on:** US-001 (the measurement engine), US-007 / US-024 (the live transfer function), the hotfix lane and the engine-bb and BUG-095 work (the build starts after them)
**Blocks:** none
**Decisions:** D-070 (to be written in decisions.md by the team lead); D-006 (her decorrelated-noise idea; the team had turned it into periodic Hadamard blocks)
**Links:** the AE's note (the measured comparison); the UX's live-view design (ux-spec, to follow); BUG-095
**Roadmap:** after the hotfix lane and engine-bb / BUG-095. Owners: the AE (spec), worker-engine (engine), worker-ui (the view, about 2 to 3 days, reusing the live TF view), the UX specialist (texts and layout)
**Scope:** a continuous multi-output measurement (plan.method 'cont') is built next to the Hadamard blocks (plan.method 'hadamard'; an absent method means 'hadamard'), and both stay working until the continuous path has worked live for her; the Hadamard path is removed only then, and only with her yes (team lead's direction, 2026-12-26; engine-spec v1.140, architecture 3.3a). The method is the one the AE picks from the measured comparison of (a) a sliding Hadamard, (b) non-repeating noise with exact least squares and (c) circularly time-shifted copies of one sequence. No new stops, warnings or thresholds: the existing safety rules (caps, ramp, watchdog, gate, STOP) apply unchanged.

**Acceptance criteria:** (the method is (c), shifted copies of one sequence; engine-spec v1.136 section 14, E-100 to E-109, `lane/spec` `3c07074`; the figures are E-109: sim, 3 outputs, 48 kHz, loop L = 131 072, bands 40-200 / 200-2k / 2k-16k Hz)
- [ ] The method is chosen per session in Measure's run parameters (`Method: Continuous · Blocks`, ux-spec v1.206); the default is Continuous (team lead's direction, 2026-12-26: "that's what she asked for; Blocks is the fallback"); switching needs no confirmation and starts nothing; a session can mix both kinds of take
- [ ] The take runs until she presses `Finish take` or STOP, with no timer and no automatic end; a fresh result arrives about 47 times a second (every 21 ms); each output's magnitude and coherence update on screen about 50 times a second (30 when the page is busy); phase on `P`, as in the live TF
- [ ] The honest limit is stated on screen: a change shows within one loop (1.4 s with 1 speaker, 2.7 s with 2 to 3, 5.5 s with 4 to 6, 11 s with 7); two curves per output: the averaged one (settles over about three averaging times, about 16 s at the default with 2 to 3 speakers; the averaging length is selectable) and, faint behind it, the newest window alone; until two loops have run the coherence strips read `collecting`
- [ ] Layout at 1440x780: one plot with all outputs in their colours, and under it a thin coherence strip per output (0 to 1); where coherence is low the curve fades (blank below 0.5, fully drawn from 0.9); hover shows the value and where it comes from
- [ ] A plain-words explanation of coherence for a smart 18-year-old (D-054): how much of what the mic hears at that frequency really comes from this speaker's test signal; the room's echoes of the speaker do not lower it; it rises as the take runs longer or the room gets quieter
- [ ] The mic meter and per-output numbers stay in the right column; after Stop, the full analysis replaces the live curves in one step; the design pipeline is unchanged; no new stops, warnings or thresholds
- [ ] E-109.1: crosstalk and own error at most -65 dB at reverb 0.5 s; crosstalk at most -55 dB at reverb 0.8 s
- [ ] E-109.2: drift of 20 and 100 ppm over a 30 s take: error at most -40 dB at 2 to 16 kHz and at most -55 dB below 2 kHz
- [ ] E-109.3: room noise 10 dB below the speakers, 10 s take: error at most -12 dB, and the reported SNR matches the measured error within 3 dB per third octave
- [ ] E-109.4: a -6 dB step on one output shows in the newest result within 3.7 s; the other outputs move by at most 0.1 dB
- [ ] E-109.5: one result per hop with no gaps over 10 minutes; CPU at most 40 % of one core in node
- [ ] E-109.6: a 30 minute open-ended take with no automatic end; STOP fades out within T_stop
- [ ] E-109.7: the distortion property shows at -40 +- 6 dB in the other slots, with coherence unaffected
- [ ] The chosen method is validated on real recordings from normal rigs, including hers, not only in the sim (L-P25)

**DoD:**
- [ ] Code written
- [ ] Statically validated (lint, types, syntax)
- [ ] Tested (unit, integration, E2E per project), by the branch owner on a clean detached checkout of a committed hash (`tests/test_hash.sh`), the report naming the hash; before main the branch merges main and that exact hash is tested again; the change manager only checks the report and fast-forwards main (`--ff-only`); workers commit and merge main into their own lane themselves, in their own worktree only; tests in proportion to the change (docs-only: none; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds; the worker names what was run, the reviewer checks the fit; full tiers run asynchronously in CI or on the owner's request, never as a merge gate; a green CI run on a pushed lane hash counts as that lane's test report; reviewers run no tests: they check the evidence on that hash and name missing tests; fixing failures from a full run: iterate on each fix with only that one test, then one final full pass)
- [ ] Deployed and verified: not applicable (deploy-verify disabled)

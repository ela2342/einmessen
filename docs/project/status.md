# Project Status

## Morning summary for the owner (2026-12-23)

**Done.** US-001..US-005 are built to a large extent, in simulated mode only (no sound was played overnight, D-044). 44 local commits, 0 pushed.
Suite at 00:34 (QE, `node tests/run.js all`): static 155 JS + 44 Python files ok; sim 45/45; Python 158/158; unit 210/216 (the 6 red are worker-ui tests broken by
the new engine watchdog E-14b, integration in progress). Acceptance criteria verified by tests or QE runs: 33 of 68 for US-001..US-005
(US-003 17/20, US-001 5/16, US-002 6/19, US-005 4/10, US-004 1/3); the rest is "built, verification open" or not built (see user-stories.md).
Highlights: the design pipeline reproduces rew-api EA/EA0 bit-exactly (max |diff| = 0) and has the `live` preset; the Setup, Measure, Analyze, Design and Export flow runs end to end in sim, exports
real zips (WAV + meta.json); defects BUG-008, 010, 011, 012, 013, 014 verified fixed.

**Not done yet.** Routing/speaker editor (US-002, P0), dashboard, live transfer function, takes, verify UI, convolution preview (US-007, 008, 010, 011, 012). No live (real audio) test has been run.

**Blocked on you.** (Live sound is also held by open defects BUG-017/BUG-018, the AD's E-14b findings.)
1. GitHub: the repo ela2342/einmessen does not exist and all tokens are invalid. Create it or run `gh auth login`; then I can push the 44 commits.
2. Live tests (T4-W, the real WebAudio path with BlackHole): need your go-ahead and the preflight (AD's four-part check, challenges section 17), including microphone permission for the UMIK-1 in the Playwright browser. Until then the live ACs of US-001 and the SPL formula check stay open.
3. Open questions (non-blocking, each with a recommendation, see below): D-015 review, template crossover defaults, joint sub alignment, device profiles, auto-detection, live TF with programme reference.
4. Needs you physically later: the live REW comparison (US-004 live AC), the SPL formula check against REW with your UMIK, a verify run through the real playback chain.

**Team next.** Engine: finish the E-14b watchdog and the ladder level in the UI, interim results. UI: fix the 6 red unit tests, routing editor, then the dashboard dock. Design: topology and rates review by the QE. QE: re-run the UI measure flow after E-14b, checked-in E2E script. AD: re-review of the safety fixes. The safety defects BUG-001..007 are verified (AD re-review challenges.md sections 15/18, QE Q-POLICY sim tests, commits d0f2d1b and 7f588cf); SP-8..10 resolved (AD section 18, QE SP-9 test). SP-6 (raw input check) is verified in Node; the browser part is in T4-W.

## Overall Status
US-001, US-002, US-003, US-005 in IMPLEMENT; US-004 still selected (DECOMPOSE; depends on US-001/US-003). Spike verified; US-003 D1-D4 verified by QE. Health: green, with an external blocker on the GitHub remote (see Blockers). Last updated 2026-12-22.

## Component Status
| Component | Status | Version/Commit | Notes |
|-----------|--------|----------------|-------|
| Spike (`spike/`) | verified | b06ca0b (local, not pushed) | See `spike/README.md` |
| Measurement engine | in progress | local commits (D-027) | US-001, worker-engine: E0-E5 done in the simulator (M1 engine half runs end to end); unit tier 108/108 (verified); browser tier for WebAudio adapter open |
| SPA shell + UX | in progress | local commits (D-027) | US-002, U1 shell + U2 plot wrapper largely done; Tier A safety elements next |
| Design pipeline (Pyodide) | in progress | local commits (D-027) | US-003 D1-D4 implemented and independently verified by QE (no defects); D3b preset `live` done and confirmed by the AE (QE verification pending) |
| REW validation | pending | - | US-004 |
| Persistence + export | in progress | local commits (D-027) | US-005, U3 (store/export) delivered, QE verification pending |
| mugge adapter | deferred | - | US-006, deferred per D-029 (mugge out of scope) |
| Live transfer function | selected | - | US-007, owner request; live TF pipeline (10 ACs per ux-spec section 13; v1 noise reference, programme reference P2); priority after US-010; UX specialist folds it into the target concept |
| Browser convolution (live preview) | ready, queued after US-001..005 | - | US-008, ready; v1 = offline render + generated-noise live preview (D-036); 12 ACs (architecture section 12 + AD PV-8/PV-9 + D-037 unity-gain rule) (architect, awaiting selection) |
| Engineer dashboard + flexible workflow | selected (D-039) | - | US-010, selected (D-039), alongside US-002; 15 ACs from ux-spec section 10 and architecture section 13; split with US-007 decided |
| Takes + dependency model | backlog | - | US-011, selected (architecture 13.4) |
| Verification measurements | backlog | - | US-012, selected; build now as P1, live only with the owner (D-039) |
| Product level mechanism | deferred | - | US-009, deferred per D-033 |

## DoD Tracking
| Story | Phase | Score | Status |
|-------|-------|-------|--------|
| US-001 | IMPLEMENT | 5/16 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-002 | IMPLEMENT | 6/19 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-003 | IMPLEMENT | 17/20 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-004 | DECOMPOSE | 1/3 ACs verified; DoD 0/4 (deploy N/A) | selected |
| US-005 | IMPLEMENT | 4/10 ACs verified; DoD 0/4 (deploy N/A) | in-progress |

Acceptance criteria (verified / total, QE audit `tests/reports/ac-audit-2026-12-23.md`): US-001 5/16, US-002 6/19, US-003 17/20, US-004 1/3, US-005 4/10. Not yet audited (mostly not built): US-007 10, US-008 12, US-010 16, US-011 9, US-012 10.

## Backlog
- US-006 mugge adapter (deferred, D-029)
- US-008 Convolution in the browser, live preview (ready; owner request counts as selection; priority after US-001..US-005; v1 per D-036; 12 ACs (architecture section 12 + AD PV-8/PV-9 + D-037 unity-gain rule); AE thresholds delivered (design-spec section 13))
- US-010 Engineer dashboard + flexible workflow (selected, D-039; priority alongside US-002; 15 ACs from ux-spec section 10 and architecture section 13; US-007 stays dual-channel live TF, shared pipeline)
- US-011 Takes, dependency model, export records (selected, architecture 13.4)
- US-012 Verification measurements (selected, architecture 13.5; depends on US-011)
- US-009 Product level mechanism (deferred, D-033; scope includes programme preview, D-036)
- US-007 Live transfer function, Smaart-like, continuous dual-channel TF + coherence (selected, owner request; priority after US-010; depends on US-001, US-010)

## In Progress
- US-002/US-001 (D-040): run monitor and dock live lane built (worker-ui), checked in the browser in sim; limits: BUG-015 (deltaDb NaN, UI shows a dash) and BUG-016 (sim chunks only at run end).
- US-002 (worker-ui): routing editor (ux-spec section 9, speaker builder + matrix) is a P0 task, after the dock (monitor dock / run monitor).
- US-002: U5 Measure built (worker-ui), sim end-to-end in the browser; unit tier 141/141 verified.
- Lanes in IMPLEMENT: US-001 (worker-engine E0-E6), US-002/US-005 (worker-ui U3, then U1...), US-003 (worker-design D3/D4). Architecture v0.4 final for the E/U/Q lanes.
- US-003 D1+D2 verified by QE: EA/EA0 taps bit-identical to the rew-api WAVs, cut-only 0-24 kHz OK, FIR vs ideal within METHOD section 9, "cal exactly once" test sensitive, `node tests/run.js all` rc=0 (37 py tests).
- US-003 D3 (design-spec v1) + D4 (Pyodide worker) independently verified by QE, no defects: make-up recomputed, pre-ringing recomputed with scipy, bass blend, cut-only trim, cal refusal; D-PAR closed (browser vs. native float64 <= 6e-16, masks identical). Pyodide vendored locally (26 MB, hash-checked, git-ignored), loads locally in 1.1 s; the A14 zero-network proof with the request log is still with the QE. D3b (preset `live`, min-phase, D-023) done and confirmed by the AE (F-44: latency mains 3.0 / sub 2.0 ms, FIR error <= 0.018 dB vs. binding limit 0.05 dB/0.5 deg; dj/dj-lowlatency bit-exact); independent QE verification of D3b pending.
- Low-priority task (QE, safety fixes BUG-001..006 are now verified): move the UMIK-1 calibration file (7161942) out of `tests/fixtures/private/` to a versioned location, update `.gitignore` and the references (D-030).
- Live prerequisite D-024: no arbitrary page code (console, `browser_evaluate`, `browser_run_code`) during live sessions; read-only queries only; live sound only via the app's UI or the QE harness reviewed by the AD.
- Open UI defects: BUG-020 (critical, STOP overlapped by the live band), BUG-021 (medium, mic meters / duplicate meter / hatch), BUG-022 (low, StartButton drops clicks within 1 s of page load or of the last start). BUG-019 (real mouse click on the safety-check button) verified fixed by the replayable E2E tests/e2e/main_flow.py.
- Safety path: BUG-001..007 verified (SP-6 in Node, browser part in T4-W). New AD findings on the E-14b watchdog: BUG-017 (high, expectation comes unchecked from the caller) and BUG-018 (medium, silent default input / loopback input); both block live sound in addition to D-044 and the preflight.
- Other open defects: BUG-009 (low, console 404 noise), BUG-015 (medium, interim deltaDb NaN at blocks >= 2), BUG-016 (low, sim posts capture chunks only at run end). Note: BUG-014 is verified (spec clarification), worker-ui labels still to be confirmed.
- Verified (QE pass 4, 2026-12-23): BUG-010 (tooltips), BUG-011 (late-loaded cal), BUG-012 (silent channel); BUG-013 and BUG-008 verified (QE pass 5, 2026-12-23); BUG-014 verified 2026-12-23 (spec clarification, like-for-like test green).
- US-001: E0 done (src/contracts: constants, validate, measurement/design/session validators, ID_REFERENCES, golden codec + 8 fixtures; arch v1.0.3/D-016); engine adapted to engine-spec v1.4/v1.5; unit tier 94/97 (3 red = A21 fixture, being regenerated by worker-design with 12 points). E4/E5 done in the simulator: the M1 engine half runs end to end (sim -> governor -> runMeasurement -> valid Measurement: drift 8.00 ppm, L t_peak 10.000 ms, level -35.00 dBFS). Unit tier 103/106; the 3 red are the A21 golden, which worker-engine regenerates now that the 12-point plus3 cal is in.
- Open for US-001: (a) browser tier for the WebAudio adapter, the capture worklet with no outputs and the worker client, assigned to the QE (silent first, live only after D-018); (b) the B = 1 drift rule (band-limited IR peak in pass 1) is consented by the AE (engine-spec v1.7 E-23), no longer open.
- `diagnostics` in DesignResult resolved (architecture section 4.3); the store strip is with worker-ui.
- US-005: U3 (store/export) delivered, QE verification pending. US-002: U1 shell + U2 plot wrapper largely done, Tier A safety elements next.
- Architecture v1.0 final; mic calibration location resolved by D-016. Test plan v2 done (verified by the AD).
- AD high points: E-1 (clock slip, fixed in engine-spec v1.2), T-1..T-13 (test plan v2, verified by the AD) and V-2 (architecture v1.0.1) closed. Still open: design-spec.md (AE, for D3).
- Project state files created (user-stories, status, defects). No implementation started.

## Overnight plan (D-044)
The owner is asleep: no audio tests until her next message, and no blocking questions to her. Open Questions for the Owner is the collection point; items go in tidy and with a recommendation.
- worker-engine: D-040 interim results, then watchdog, then BUG-008/BUG-009
- worker-design: D-034 topology in the design
- worker-ui: glossary sync, BUG-010, review fixes, monitor dock / run monitor
- UX specialist: routing-editor concept
- QE: sim E2E plus S-tests
- AD: re-review SP-8..SP-10; live preflight is now the AD's four-part check (challenges section 17: all debuggable Chromes use an ms-playwright mcp-chrome profile, nothing on 127.0.0.1:9222, in-page origin/adapter/strict policy, no `local/safety-unlock.json`), not `navigator.webdriver`

## Blockers
| Blocker | Affects | Owner | Since |
|---------|---------|-------|-------|
| GitHub repo ela2342/einmessen does not exist; all gh/keychain tokens are invalid. Owner must create the repo or run `gh auth login`. Local commits (b06ca0b and 9 commits c5a859b..479ce63, D-027) are waiting for a push. | Push of any commit | Owner (Gabriela) | 2026-12-22 |
| BUG-017 (high) and BUG-018 (medium): E-14b watchdog findings by the AD (challenges.md section 21), owner worker-engine; block live sound | US-001 live ACs, all live tests | worker-engine | 2026-12-23 |
| BUG-020 (CRITICAL): while a measurement plays, the live band overlaps the step nav and the STOP label at about 970 px; STOP must always be free and legible. Close: QE e2e check at 768/1024/1280 px | US-002 DoD (critical blocks DoD), all live tests | worker-ui, QE | 2026-12-23 |
| Live comparison AC of US-004 needs owner (REW measurement + mic placement) | US-004 live AC | Owner | 2026-12-22 |
| D-024: no arbitrary page code during live sessions (procedural, closes the SP-1 residual risk) | All live tests | All agents | 2026-12-22 |

## Open Questions for the Owner
Collection point (D-044): each entry with a recommendation; nothing blocks on the owner overnight.
- D-015 (method refinements: Kaiser resampler instead of Lanczos-3, Hadamard row 0 unused, M=8 for 4 channels, stimulus 16 Hz-21 kHz): owner review requested by the AD, since it departs from D-006 (the owner's idea). The Hadamard-rows caveat is closed by D-016 (rows 1-3 stay). Recommendation: accept; the changes are numerically justified in engine-spec and checked by simulation tests.
- UX-1 (ux-spec 9.I, non-blocking): are the template crossover defaults (2.1 at 100 Hz with sub HP 25 Hz; 2-way 1.6 kHz; 3-way 250 Hz / 2.5 kHz) sensible starting points, or should templates require an explicit value? Recommendation: keep them as editable starting points, shown clearly as defaults.
- UX-2: joint alignment of several subs soon or later? v1 works with per-side / independent alignment and a warning. Recommendation: later.
- UX-3: saved device profiles per browser wanted (P1)? Recommendation: yes, P1.
- UX-4: interest in automatic detection of driver types by measurement (P2)? Recommendation: keep as P2, no commitment now.
(The recommendations are summarised by the PM from ux-spec 9.I; the ux-spec text is authoritative.)
- UX-5 (non-blocking): live TF with the programme as the reference (measuring with music during a show, Smaart style) already in v1, or later? It needs drift tracking between two input clocks. Recommendation: later (P2); v1 with the noise reference.
- Later, needs the owner physically: (a) verify the SPL formula against REW with the same UMIK (engine-spec section 12; until then the SPL meter shows only relative dBFS); (b) a verify run through the real playback chain (US-012). Recommendation: do both in one supervised session, since both need the owner's UMIK and rig.

## External Dependencies
| Dependency | Status | Contact | Notes |
|------------|--------|---------|-------|
| GitHub repo ela2342/einmessen | waiting | Owner | See blockers |
| REW data `~/hacks/rew-api/design/irs.npz` | available | - | US-003, US-004 |
| rew-api `scripts/design_fir.py`, `design/METHOD.md` | available | - | US-003 reference |
| BlackHole / REAPER setup for live tests | available (owner-configured) | Owner | D-007 limits: pink noise only, max -35 dBFS RMS, channels 1-3 |
| REW measurement + mic placement by the owner | waiting | Owner | Blocks only the live-comparison AC of US-004 (not possible autonomously under D-007); offline comparison unaffected |
| mugge US-121, US-160, US-171, F-037 | not needed now | Owner | US-006 only (deferred per D-029) |

## Key Decisions Since Last Update
- D-001: Browser-only, no server
- D-002: Strict cut only
- D-003: Filter sets per application
- D-004: Pre-ringing can be acceptable
- D-005: Long filters allowed
- D-006: Measurement method: periodic multi-noise + Hadamard
- D-007: Audio safety for autonomous tests
- D-008: No commits while the owner is away (superseded in practice by D-027)
- D-009: Lean team roster
- D-010: Owner selects US-001..US-005
- D-011: Output limits as default, widened only by the owner via a local config file (`local-limits.json`, superseded by `local/safety-unlock.json` per D-014); no device fallback; watchdog stop (see decisions.md)
- D-012: UI stack: Preact + htm + uPlot, vendored, no build step
- D-013: einmessen_design as successor implementation of the method (D-029: mugge re-integration deferred, so no longer an open owner question)
- D-014: Safety mechanism: `local/safety-unlock.json` (owner-only, ceiling -30 dBFS RMS) replaces `local-limits.json` from D-011; audio-side watchdog gate; agents never touch `local/`
- D-015: Method refinements: Kaiser sinc resampler, Hadamard row 0 unused (M=4/M=8; the 'under review' caveat closed by D-016), band 16 Hz-21 kHz (valid 20 Hz-20 kHz), arrival-shifted windows, E-37b and Q10 quality figures
- D-016: Mic calibration is a view (stored data never calibrated; applied exactly once each by design and display, test A21); level cap rejects instead of clamping; timing t0S/timeRefS; Hadamard rows 1-3 stay (closes the D-015 caveat). Architecture v1.0 final.
- D-017: Hadamard rows: M=4 {1,2,3} for 1-3 channels, M=8 {1,2,4,7} for 4 channels
- D-018: Live protocol: read-only REAPER snapshot plus AE level ladder -50 to -35 dBFS, both required
- D-019: Design curves already calibrated, so no display calibration; cut-only by construction via equal trim of all channels
- D-020: REAPER access only through a Get*/Count* whitelist
- D-021: Preset live is minimum phase, EA0 stays
- D-022: Refinement of D-021: live <= 15 ms total latency, everything min-phase, pre 5 ms; EA0 = preset `short`; dj = EA
- D-023: Supersedes D-022 on two points: EA0 preset renamed `dj-lowlatency` (not `short`); `live` has <= 10 ms latency per filter (not <= 15 ms). Preset names frozen.
- D-024: No arbitrary page code (console, browser_evaluate) during live sound; read-only queries only (follow-up to D-011/D-014, AD SP-1)
- D-027: Commits now run regularly through the change-manager (9 commits c5a859b..479ce63, local; push waits for the GitHub repo)
- D-028: The owner confirmed the REAPER reference snapshot
- D-029: einmessen is standalone; mugge is out of scope for now (US-006 deferred; D-013 deferred, not open)
- D-030: The owner allows the UMIK-1 calibration file (7161942) in the repo (resolves open question S-4)
- D-032: einmessen is setup-agnostic; the owner setup is only the test/automation profile
- D-033: Strict level limit stays hard-coded (only profile); product level mechanism later (US-009); answers the D-011/D-014 owner question
- D-034: Topology: arbitrary routing matrix input channels to drivers, each driver with its own low/high crossover, shared subs
- D-035: Sample rate = device rate (44.1/48/96 kHz); design at the target rate
- D-036: US-008 v1 = offline render + live preview with generated pink/multinoise only; programme material waits for US-009; same device for input and output allowed with disjoint channels
- D-037: Filtered pink counts as noise if the filter gain is <= unity (closes Q-b; US-008 unity-gain AC)
- D-038: Tooltips for every technical term everywhere, two levels, central glossary, coverage test (cross-cutting AC in US-002/US-010, DoD)
- D-039: Dashboard decisions: US-010 own story; SPL relative dBFS first; inputs/outputs are just audio devices; verify build now, live only with the owner; DIN 15905-5 preset and mic-minus-programme difference wanted; raw recordings of superseded takes auto-dropped
- D-040: During a measurement run the Measure view shows live the per-output stimulus spectrum, the mic RTA and the progressively separated per-driver transfer functions (P0; ACs in US-001 and US-002)
- D-041: Persistent spectrum pane in the app shell, visible in every view (live input RTA base layer, context layers per view, collapsible, never fully hidden while audio is open); dashboard is its large form (P0 AC in US-002, referenced in US-010)
- D-042: Large, readable SPL meter always visible in the shell (every view, next to the spectrum pane; unit/weighting, peak/clip visible; never fully hidden while audio is open); P0 AC in US-002
- D-044: Overnight mode: owner asleep, no audio tests until her next message, no blocking questions; open questions are collected in status.md

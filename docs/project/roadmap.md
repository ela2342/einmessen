# einmessen roadmap (plan of record)

Owner of this file: the project manager. It is the plan of record; `status.md` tracks the current state, `user-stories.md` the criteria, `decisions.md` the decisions. Last revised 2026-12-24 (evening), after the owner's two corrections: "That is a ridiculously long delivery time line." and "24 hours to M6." This revision replaces the first draft (3-4 weeks) and the intermediate one-week plan.

**Deadline: M6 done by about 17:30 UTC on 2026-12-25 (24 hours).** Three live sessions with the owner: S1 tonight, S2 tomorrow morning, S3 tomorrow afternoon. The deadline is the owner's; the estimates below are the team's best effort inside it, not a forecast. Where a milestone cannot be finished safely inside it, the lane says so early (see Risks).

## Principles

- **Goal:** a verified, exported room correction, then levels in dB SPL and mic-vs-mic calibration.
- **Every live session is gated by its own dress rehearsal:** no live call until a full end-to-end sim rehearsal of what that session will do passes unattended in an owner-like room (rumble, bursts, quiet start, the mic reading low, the fault cases). The QE designs and runs them; S2 and S3 rehearsals are designed now.
- **Owner time:** three sessions, batched; the owner does start + attestation(s) and nothing else. Agents never click the attestation, the at-rig box or any override (CLAUDE.md).
- **The lanes run in parallel from now on, sim- and REW-data-driven, with no live dependency until their session.**
- **Review process (change from today):** the AD reviews only changes that touch speaker or hearing protection (governor, gate, watchdog, policy, attestation, levels). Design, UI and documentation changes need a tier-green change-manager commit only. No re-review loops for wording.
- **While the owner is away the team does not idle:** the live page is frozen in the worktree `~/hacks/einmessen-live` after a green rehearsal; the main tree continues.
- **Fix the tool, not the setup; einmessen works in a normal, noisy room and for any rig** (D-032, D-062). The owner's rig is only the test profile.
- **Safety stays engine-held:** electrical protection (cap, per-driver power limit, ramp, peak gate, watchdog) stays in the engine; operator overrides (D-064) never reach agents.

## Sessions and milestones

| Session | When | Milestones | What the owner does | Rehearsal gate |
|---|---|---|---|---|
| S1 | tonight (2026-12-24) | M1: first Main L measurement | start + one attestation | the M1 dress rehearsal (QE; blocked on BUG-082 and the attestation handover) |
| S1+S2 (combined, the owner sets the time) | tomorrow morning (2026-12-25) | M2 + M3 + M4: all channels, the joint step, multi-position in one sequence, then the correction design | start + attestation(s); moves the mic between positions | the S2 rehearsal (QE; designed now): ladder and measurement for Main L, Main R and Sub with the joint step, a multi-position sequence, and the design from the takes |
| S3 | tomorrow afternoon (by about 17:30 UTC) | M5 + M6: export, Verify, mic-vs-mic calibration (the in-app REW cross-check is removed by the owner, BUG-113) | start + attestation; supervised Verify (D-046: owner present); the mic-vs-mic run with her second (uncalibrated) mic | the S3 rehearsal (QE; designed now): export, a Verify run in sim, the SPL path, the mic-vs-mic procedure in the sim, then live in S3 (reference R = the calibrated UMIK-1, device D = her second mic) |

| M | Name | Deliverable the owner sees |
|---|---|---|
| M1 | First Main L measurement | Ladder to the target level, one valid Main L measurement, a result card |
| M2 | All channels, including the joint step | Main L, Main R and Sub measured, one result card per driver |
| M3 | Multi-position measurement | A position grid, takes per position with re-measure, per-position quality, all in one sequence |
| M4 | Correction design from einmessen takes | Design variants (dj, dj-lowlatency, live) from the measured takes with prediction, pre-ringing and latency |
| M5 | Export and Verify | Filter files exported (WAV per driver and meta.json), and a verification measurement compared with the prediction |
| M6 | Levels in dB SPL and mic-vs-mic calibration | Target level in dB SPL (user-settable, venue profiles), readings from the UMIK cal file, verified only with a 94 dB calibrator (the in-app REW cross-check is removed, BUG-113; the comparison with REW lives in the test rig), and the mic-vs-mic calibration of her second (uncalibrated) mic against the calibrated UMIK-1, run live in S3 |

**Update (overnight 2026-12-24/25):** the owner went to bed ("Keep working"). The morning session is S1 and S2 in one (all channels and the joint step, multi-position, then the design), gated by a green page rehearsal on the frozen hash. S3 stays in the afternoon. The overnight lanes are in `status.md`.

**Update (2026-12-25 morning):** the morning gate is met: the live build is frozen at `2c29889` after the QE's page rehearsal passed 14/14. The S2 multi-position flow (`lane/engine-s2`) and US-022 are not in the live build yet. The morning checklist is in `status.md`.

### Stories by milestone (the criteria live in `user-stories.md`)

| M | Stories |
|---|---|
| M1 | US-001 (engine, live tests), US-014 (room-noise robustness: the ladder part), US-015 (the minimal loudness stop), US-017 (mic plausibility), US-020 (one attestation per sequence), US-025 (the default setup without a speaker setup, for Main L), US-027 (telemetry), US-028 (load/show the calibration state), US-002 (the display) |
| M2 | US-001 (all channels, the joint step), US-014 (block re-takes in a noisy room) |
| M3 | US-011 (takes), US-010 (dashboard), US-007 (live TF, optional), US-021 (the colourful spectrum), US-022 (live measurement as the primary screen area; now, from M1 on), US-023 (the spectrum of the signal sent to the output), US-024 (the "we're live" monitor mode, with the live TF using the programme as the reference), US-014 (noisy room over many positions) |
| M4 | US-003 (design from takes), US-019 (per-setup profiles, only the part M4 needs), US-005 (the export part the design needs) |
| M5 | US-005 (export), US-012 (Verify) |
| M6 | US-015 (the full dB SPL design, venue profiles, the REW cross-check), US-016 (mic-vs-mic calibration), US-028 (verified calibration), US-029 (hearing dose, owner decisions pending) |

## Lanes (all start now; each has its own dress rehearsal)

| Lane | Work, in order | Notes |
|---|---|---|
| worker-engine | the S1 items (BUG-082, item (0) one attestation, E-93 items 1-3) -> multi-channel / joint step / multi-position readiness -> the full D-063 SPL target | safety-touching: AD review applies |
| worker-design | design from einmessen takes + export + F-81c + the presets patch (BUG-081) after S1 | sim- and REW-data-driven; a tier-green CM commit is enough |
| worker-ui | the position grid and the dashboard, the spectrum wiring (US-021), the D-063 UI, the mic-vs-mic wizard (architecture 15.9) | display work; a tier-green CM commit is enough, unless it touches levels or the attestation |
| QE | the S2 and S3 dress rehearsals, designed now; S1 rehearsal until green | the gates below |
| AE | specs on demand (loudness, mic calibration, block robustness, design method) | |
| AD | safety reviews on demand only (the process change above) | |
| Architect | supports the lanes; D-064 (overrides) and section 17 (per-setup profiles) are off the critical path | |

## Rehearsal gates

- **S1:** ladder, measurement and result card for Main L, unattended in the owner-like room including the fault cases; exactly one attestation.
- **S2:** Main L, Main R and Sub (the joint step), a multi-position sequence (several positions with takes and the re-measure flow), and the design from those takes, unattended in the owner-like room; the fault cases still stop or flag; the attestation count is as designed (one per sequence in the normal multi-position flow; a recovery ladder after a (c) trip at a position needs a fresh attestation, since any stop clears it); the design result checks (cut-only, prediction, latency).
- **S3:** the export (WAV per driver, meta.json, the generated README), a Verify run in the simulator (D-046: live Verify needs the owner), the dB SPL target path (relative mode and SPL mode), and the mic-vs-mic procedure with its repeat gate and uncertainty, first in the simulator, then live in S3 (R = the UMIK-1, D = her second mic).

## Decisions to stories (every decision has a story, or is a process decision)

| Decision | Story | Milestone |
|---|---|---|
| D-001 browser-only | US-001, US-002 | M1 (done) |
| D-002 strict cut only | US-003 | M4 |
| D-003 filter sets per application | US-003, US-005 | M4/M5 |
| D-004 pre-ringing acceptable | US-003, US-002 | M4 |
| D-005 long filters | US-003, US-005 | M4/M5 |
| D-006 multi-noise + Hadamard | US-001 | M1 (done in sim) |
| D-007 safety for autonomous tests | US-001 | M1 |
| D-008, D-027 commits | process (no story) | - |
| D-009 lean team, D-010 selection | process (no story) | - |
| D-011, D-014 output limits, safety mechanism | US-001 | M1 |
| D-012 UI stack | US-002 | done |
| D-013 einmessen_design successor, D-029 standalone | US-006 (deferred) | deferred |
| D-015, D-016, D-017 method refinements, cal as a view, Hadamard rows | US-001 | M1 |
| D-018, D-020, D-028, D-031 live protocol, REAPER whitelist, reference, aggregate device | US-001 | M1 |
| D-019 design curves already calibrated | US-001 (A21), US-003, US-028 | M1/M4 |
| D-021, D-022, D-023 presets (live, dj, dj-lowlatency) | US-003 | M4 |
| D-024, D-045 no page code during live | process (no story); CLAUDE.md | - |
| D-025, D-026 output device rule | US-001, US-018 (override question) | M1/M2 |
| D-030 UMIK-1 cal file in the repo | US-005, US-028 | M6 |
| D-032 setup-agnostic | US-019, US-025 | M4 |
| D-033 hard-coded limit, later a product mechanism | US-001, US-009 (deferred) | M1 |
| D-034 topology / routing matrix | US-002, US-003, US-005, US-025 | M2/M4 |
| D-035 sample rate = the device rate | US-001, US-003, US-005 | M1/M5 |
| D-036 preview, no programme material | US-008, US-009 (deferred) | optional |
| D-037 filtered pink counts as noise | US-008 | optional |
| D-038, D-054 tooltips for every term and abbreviation | US-002 (cross-cutting), every UI story | continuous |
| D-039 dashboard | US-010 | M3 |
| D-040 live spectra during a run | US-001, US-002 | M1 |
| D-041, D-042 persistent spectrum pane and SPL meter | US-002, US-010, US-021, US-022 | M1-M3 |
| D-043 mic permission by hand for Playwright | process (no story); BUG-051 | - |
| D-044, D-049 owner away / live run approval | process (no story) | - |
| D-046 live Verify only supervised | US-012 | M5 |
| D-047, D-048 unverified takes, few positions | US-011, US-003 | M3/M4 |
| D-050 gradual ramp | US-001 | M1 |
| D-051 STOP top left, responsive UI | US-002, US-022 | done (STOP); layout M1-M3 |
| D-052, D-053 dB SPL readings, one REW query | US-015, US-028 | M6 |
| D-055 Tops +0.65 dB for one session | process (no story) | expired |
| D-056 cap -20 dBFS | US-001 (transitional wording), US-015 | M1 |
| D-057 new REAPER reference | US-019 | off the critical path |
| D-058 owner-unlock path removed, Pe_max engine-held | US-001, US-019, BUG-069 | M1/M4 |
| D-059 telemetry | US-027 | M1 (built; BUG-080 open) |
| D-060 ladder works below the room noise | US-014 | M1 |
| D-061 the owner attests the chain herself | US-020 | M1 |
| D-062 works in a noisy room | US-014 | M1/M2 |
| D-063 levels in dB SPL, target, venue profiles, mic-vs-mic | US-015, US-016, US-017, US-028, US-029 | M1/M6 |
| D-064 operator overrides | US-018 | M2 (off the critical path) |
| D-065 default setup without a speaker setup | US-025 | M1/M4 |
| D-066 published on GitHub Pages, self-contained, offline | US-030 | owner-requested, worker-live on lane/pages |
| D-068 device choice is universal; the BlackHole/16-channel lock is removed (reverses D-026) | US-019, US-025 | BUG-112, worker-engine after engine-fix |
| D-070 continuous multi-output measurement, next to the Hadamard blocks until it has worked live (then they go, with her yes) (owner: "Whenever AE comes back, build the recommendation.") | US-032 | after the hotfix lane and engine-bb / BUG-095; AE, worker-engine, worker-ui |

Rule: every new owner decision gets its story in the same step it is recorded (see `status.md`). Process decisions (commits, team roster, test-session rules) have no story and are listed above for completeness.

## Hardening backlog, where it lands now

| Item | Lands in | Note |
|---|---|---|
| Block-wise robustness (US-014) | M1 if green, else before S2 | a noisy room over many positions needs it |
| Spectrum wiring and the colourful spectrum (US-021) | worker-ui lane, before S2 | |
| Per-setup profiles (US-019, BUG-079/081) | the design part (BUG-081 presets; per D-065 a black-box default, no refusal) with M4; the safety-policy part (section 17) off the critical path | |
| D-064 operator overrides (US-018) | off the critical path; interleaved as needed | |
| T4-W tap harness | before S3 if the WebAudio path needs it for the supervised Verify | |
| GitHub repo and push | done: the repo is PUBLIC under GPL-3.0 (main pushed as it is, with history) | every push is public from now on |

## Open owner decisions

1. GitHub: the repo is public under GPL-3.0 (github.com/ela2342/einmessen), published as it is with its history; every push is public from now on.
2. S2 and S3 timing, and that she is available for them (S3: a supervised Verify, REW operated by her, and her second mic for the mic-vs-mic run).
3. D-064: the override scope.
4. D-015 review; UX-1 to UX-5; US-013 priority; where bug reports go.
5. D-046: how presence is established for live Verify.
6. D-052 and D-053: the REW SPL cross-check in S3 (answered: REW may be used; agents read only, the owner operates it). Corrected: the owner has a second UNCALIBRATED mic, which is exactly the device US-016 calibrates against the calibrated UMIK-1 (the reference); the mic-vs-mic run is live in S3. Open: the second mic's type and connection (USB vs analog via an interface; the calibration is bound to the input gain).
7. The audio interface's reference level (+16 or +18 dBu), the ReaEQ in the main-mix track and the routing matrix.

## Risks (said early, on purpose)

- **S1 has not happened yet.** Each live attempt so far exposed a new engine or design gap (watchdog tuning, the 100 Hz protection HP, the attestation flow). If S1 slips, S2 and S3 slip with it; the lanes run in parallel but the live sessions are serial.
- **The two-session plan inside 24 hours is tight.** S2 combines three milestones and the design; S3 combines export, Verify, the SPL cross-check and a new feature (mic-vs-mic). The first thing to cut if time runs short is the mic-vs-mic wizard (US-016, called "a good feature to have"), then the colourful spectrum (US-021); the deadline stays.
- **Safety rules versus usability:** strict rules false-stop in a normal room. D-062 (room noise never stops anything) and the override (D-064) are the way through; both need AD sign-off on the safety-touching parts.
- **The live session of 2026-12-24 evening found eight more items (BUG-083 to BUG-090):** a replayed capture quantum (fixed), the sequence attestation not covering the L to R step (BUG-084, the S1/S2 gate), the idle mic-limit trip stopping a waiting ladder (BUG-085, a D-062 violation), the SPL display under-reading by about 4 dB against REW (BUG-086, the M6 cross-check), and four UI items. BUG-083, BUG-084 and BUG-085 are committed in 441df92 and AD-OK'd; their live verification (the QE page rehearsal and the morning session) is the gate.
- **Verification debt:** the live acceptance criteria (US-001 live tests, T4-W, the WebAudio path) close in S1, S2 and S3.
- **Review bypass risk:** the AD reviews only safety-touching changes. The boundary (governor, gate, watchdog, policy, attestation, levels) must be applied strictly: a design or UI change that alters a level or the attestation gets the AD review.

# Project Status

## GOAL (the only goal; owner escalation 2026-12-24)

Owner: "Another day wasted, and not a single successful measurement yet. Heck, we're stuck at the initial calibration!" No sound until the orchestrator says otherwise. The owner is back ≈ 19:00 UTC for the next live session (dress rehearsal green first).

**GOAL: one successful Main L measurement in the next live session, with the owner doing only start + one attestation.**

**Gate (a new rule, also going into CLAUDE.md):** no live call until a full end-to-end sim dress rehearsal (ladder, measurement, result card) passes unattended in the owner-like room: rumble, door burst, voice burst, quiet start, the mic reading 10-20 dB low.

| # | Work item | Owner |
|---|---|---|
| 0 | One operator attestation for the Main L ladder + measurement sequence (the same outputs; cleared by STOP, disarm, a device/topology change, a different output set, or 10 min) | worker-engine |
| 1 | The minimal D-063 ladder loudness stop: stop rising at the target (75 dB SPL with a plausible cal, else room +X dB per the AE) or at the electrical cap, whichever comes first | AE (rule), worker-engine, AD (review) |
| 2 | The mic plausibility check plus a warning (idle room implausibly quiet: "check your mic's input volume") | AE, worker-engine / worker-ui |
| 3 | Block-wise robustness for the measurement (E-92 measurement row: reject and re-take disturbed blocks) without weakening the fast guards (AD R-2 / R-4) | AE, worker-engine, AD |
| 4 | The QE dress-rehearsal sim covering items 1-3 end to end | QE |

**Deadline and scope cut (team-lead, same day):** the owner is back in 2-3 hours, so the live session is not over. Dress rehearsal green and the page set up by about 19:00 UTC. Scope for that deadline, in priority order: (1) the ladder loudness stop; (2) the mic plausibility warning; (4) the dress-rehearsal sim of the full flow. Item (3), block-wise robustness, only if it is green in time; otherwise the measurement keeps today's behaviour and the dress rehearsal uses a quiet-ish room for the measurement phase. Every owner reports only green or blocked, no intermediate reports.

**Decision on OP-1/OP-2 (team-lead):** deferred. There is no chain watch under D-061, hence no NO-GO files, so they are not needed for this goal. worker-engine's other queued items stay deferred.

**Decision on the attestation flow (team-lead; sent to worker-engine, worker-ui and the AD):** (b) one operator attestation covers the Main L ladder + measurement sequence (the same outputs); it is cleared by STOP, disarm, a device/topology change, a different output set, or 10 minutes. Built by worker-engine as item (0). (c) "Start" = the owner's safety statements + start + that one attestation; the QE does open audio, the mic and the session. The AD's MP-2 (tighten the limits on a low-reading mic) is part of item (2).

**AD review criteria in advance (challenges.md section 84):**
- (1) Ladder loudness stop: LS-1 an additional stop only, never raising or skipping another rule; LS-2 an implausible cal falls back to room + X, never to "no SPL stop"; LS-3 HOLD-1 unchanged; LS-4 the values are product defaults (R9).
- (2) Mic plausibility is safety-relevant, not just a warning: a mic reading 10-20 dB low moves the dBFS backstop (b) from about 87 to about 97-107 dB SPL, beyond the tops' Pe_max at 3 m. MP-1 estimate the offset d from the ladder's coherent gain against the expectation (AE formula); MP-2 at d >= about 6 dB tighten (a)/(b) by min(d, 15) for the session, or refuse above -35 without a chain-check GO; MP-3 a high reading never loosens anything; MP-4 the warning names the effect.
- (3) Block robustness is OK as analysis only: BR-1 (a)/(b)/(d) unchanged and a trip still stops; BR-2 measurement (c) stays broadband with the p95 floor; BR-3 rejected blocks are counted and shown, too few gives poor/refused; BR-4 a coherent level jump between blocks is a stop/invalid, never "repaired away".
- Dress rehearsal: it must include the fault cases too (amp wake, chain step, dead path, wrong speaker, a +12 dB step during the measurement, the mic 15 dB low), and all must still stop or flag.

**Owner rule: no idling while waiting for her.** Verbatim: "if I am not at the console when you're ready for a run, don't just sit there twiddling thumbs. There's stuff to build." Mechanism: when the dress rehearsal is green, the change manager creates a git worktree `~/hacks/einmessen-live` at that commit, and team-lead restarts :8765 to serve from it. From then on the live page is frozen in that worktree, and everyone continues in the main tree on the deferred backlog, in this order: (1) the D-064 override build, (2) section 17 per-setup profiles (BUG-079), (3) the spectrum wiring, (4) block-wise robustness if it is not done, (5) OP-1/OP-2, (6) the low items. No "waiting for owner" idling.

**Specified by the AE: engine-spec v1.85, E-93 (items 1 to 3); worker-engine builds, the AD reviews, the QE gets the dress-rehearsal room.**
- (1) Loudness stop: the ladder stops rising at the first of: SPL mode (only with a plausible cal) coherent in-band >= 75 dB SPL with m >= +20; relative mode m >= +30 (so X = 30, today's behaviour); in SPL mode also m >= +30; the electrical limit; the hearing maximum of 85 dB SPL (81 with a provisional cal). Z-based confirmation unchanged.
- (2) Mic plausibility ('mic-reads-low', a warning, never a block): the primary test uses the mic's own hiss in 10-16 kHz at maximum input volume (a per-model constant; reading more than 6 dB below it means the input is attenuated; catches a 10-20 dB error). It needs one read-only measurement by the QE on the owner's UMIK-1, no sound; until then this test is off. Fallback: an idle room below 22 dB(A) gives a warning, 22-28 dB(A) an info. Effect: relative mode instead of SPL, with a wording rule for the UX. To reconcile in the AD review: the AD's MP-2 wants the limits (a)/(b) tightened by min(d, 15) at d >= about 6 dB, or a refusal above -35 without a chain-check GO.
- (3) Block-wise robustness (fast guards unchanged, R-2/R-4): a burst test on the residual (200 Hz-8 kHz, 50 ms frames, above the run median + 12 dB) plus a band-outlier test for B >= 3; disturbed blocks are rejected whole and re-taken as a sample-exact continuation (at most B extra, within 120 s); the mean over accepted blocks; never 'invalid' from a burst; a burst loud enough to trip the watchdog still stops.
- Dress-rehearsal room (end of E-93): rumble, a quiet start, the mic reading 15 dB low (self-noise before the attenuation), a door burst (peak -12 dBFS) in block 2, a voice burst in the ramp and in block 3. Expected: mic-low warning, relative mode, ladder confirmed, blocks 2 and 3 re-taken, H within +/-0.3 dB of the clean run, the result card with notes. Control run: a door burst at -3 dBFS peak gives a watchdog stop.

**AD review of E-93 (challenges.md section 86), sent to the AE:** item (1), the loudness stop, is GREEN as specified. The spec is BLOCKED on two small conditions: (MP-2) with 'mic-reads-low', tighten the mic limits by the measured offset (at most 15 dB) instead of only switching SPL off; (BR-4) a chain change mid-measurement must stop, not be rejected as a burst and re-taken. Items (2) and (3) wait for the AE's amendment and the AD's re-review.

**AE update:** engine-spec v1.86 E-93 is aligned with the AD criteria (LS-1..4, MP-1..4, BR-1..4) and was sent to worker-engine, the UX and the QE; the AE considers the rules delivered. Whether block robustness (3) is included today is the orchestrator's call (it is specified). A fast diagnostic for the owner's low mic reading went to the QE: a read-only check of the macOS input volume. The AD's re-review of v1.86 (the MP-2 and BR-4 conditions) is still pending on my side.

**Dress rehearsal status (QE, `tests/sim/rehearsal-qe.test.js`): BLOCKED.** The harness runs the full Main L flow unattended, with the owner's operator attestation via the pause panel, the governor on the sim's virtual clock, the room calibrated to the live 17:45 telemetry, and the result card via runVerdict/lastRunSummary.
- Blocker 1: BUG-082 (high, worker-engine, AE): a single main with `stimulusHpHz` 100 always measures 'invalid' / 'no-valid-drift-channel', even in a clean room; HP 40/60/80 are fine. The owner's tops use 100 Hz, so tonight's Main L measurement would be invalid. Every scenario fails at this point.
- Blocker 2: the attestation decision (b), one attestation for the ladder + measurement sequence, is item (0) and is not built yet: the QE measured 2 attestations (the ladder consumes the GO, the measurement at -30 dBFS needs a second fresh one within 60 s).
- Green so far (-30, owner room, mic reading low): the ladder confirms at -30 in every room case (rumble/AM, quiet start, voice burst, door burst, mic 10/15/20 dB low or correct, no cal), with no false stops; the faults stop (amp wake at -40 and a +12 dB chain step in the ramp: ladder-nonlinear; dead path and wrong speaker: ladder-no-signal). The "+12 dB during the measurement" case is not discriminating until BUG-082 is fixed.
- Not testable yet: E-93 items 1-2 (v1.90) are not in the tree (still the 20 dB SPL / -95 dBFS micCheck: no 'mic-reads-low', no tightening, no 'mic-headroom'); the QE needs the field names from worker-engine. The sim lacks two-component noise and band-limited bursts, so the rumble-plus-floor room and the 200 Hz-4 kHz voice are approximations.
- Side note: the UMIK-1 has no OS input-volume control (read-only CoreAudio check), so a turned-down input is not the cause of the low mic reading.
- On hold, not tonight: worker-design's presets change (BUG-081) reddens 22 of the QE's py validation tests (they need `owner_profile.json`).

**Deferred (tracked, not worked now):** the D-064 override build, section 17, the spectrum wiring, and the BUG backlog (open defects stay listed below).

## Summary for the owner (2026-12-23, after the first live run)

**State.** HEAD `529da4e`, 180 local commits, tree clean, none pushed (the live run happened at `5b275c6`). The owner is present today; D-044 ended with D-049. Decisions today: D-049..D-055.

**Live run (D-049).**
- Preflight and the D-018 chain checks: GO (with the D-055 exception: REAPER Tops are +0.65 dB above the reference, accepted for this session only).
- Muted pass (no speakers, option C): PASSED (gradual ramp, STOP mid-ramp, the no-signal abort).
- Live level ladder over the speakers: did not complete. Attempts 1 and 2 were watchdog trips on Main L (attempt 1: the mic was moved; attempt 2: a sudden +20 dB at -43 dBFS, unexplained, did not recur). Attempt 3 reached the -35 dBFS hold on Main L, then a live capture-gap engine error (16.7 ms late) aborted it. Main R and Sub never played.
- Main L is only +8 dB above the room noise at -35 dBFS (a low margin for a measurement).
- The QE is filing the defects from the run (the capture gap on the live path is the main one); I'll enter them as they arrive.

**Safety limits now (D-056, D-057, D-058; engine-spec v1.50).** Strict cap: -35 dBFS RMS until the D-056/E-90 implementation lands and the AD review passes, then -20 dBFS RMS (peak <= level + 14.1, absolute -5.9; above -35 only with a fresh D-018 chain attestation). No file, setting or URL can raise any limit (D-058). Owner-rig tops: `protectionHpHz` 100 Hz, confirmed (UI control: BUG-060). Thermal: -20 dBFS via the REAPER Tops reference is about 0.56 W, about 11 dB below Pe_max 7 W (source: `docs/project/rig-facts-from-mugge.md`, AE ruling, and D-056/D-058).

**Defects open and relevant.** BUG-056 (high, worker-engine: live capture-gap at the ladder hold window; 800 frames = 16.7 ms late; blocks the live ladder), BUG-057 (medium, a capture-gap shows no cause), BUG-058 and BUG-059 (low, UI texts). BUG-053 (Close audio) and BUG-052 (explicit output choice) verified live. BUG-054 part 1 (STOP top-left, visible and uncovered at every size, zoom and state) is verified by the QE's `stop_matrix` (589/664, no open STOP findings); the step-nav overflow stays open (BUG-050). BUG-053 and BUG-054 no longer block a resumed live run: the blocker is BUG-056. Also open: BUG-051 (mic-permission step; could not be exercised live, fixed with verification pending), BUG-055 (48 kHz only on the live adapter, against D-035), BUG-050, BUG-038 and low items. For BUG-051..053 and BUG-054 part 1 fixes are in the commit log; QE verification has not been reported to me, so they stay open in `defects.md`.

**What is verified.** Unit, sim and e2e suites were green at the last QE reports (see `tests/reports/`); the safety path (RT-1..RT-6, TG-1..TG-3, VS-1, the gradual ramp D-050) held in the muted pass. Acceptance criteria verified for US-001..US-005: 44 of 68 (QE audit and sweep, sim only); US-010 2/16, US-012 9/11.

**Next.** Fix BUG-056 (the live capture gap) (BUG-060, the protection high-pass confirm on every driver way, D-058 SAFE-3, is fixed in commits 3e2100a, a97994f, b86d854; live verification pending at the next session), then repeat the live ladder (Main L, Main R, Sub) with the owner present. D-052 dB SPL readings, D-054 tooltips and the T4-W tap harness follow.

**Blocked on you.**
1. GitHub: the repo ela2342/einmessen does not exist and all tokens are invalid. Create it or run `gh auth login`; then the 180 commits can be pushed.
2. The live ladder and Verify need you at the rig (STOP within reach) and the microphone "Allow" click.
3. Questions, none blocking, each with a recommendation (section "Open Questions for the Owner"): D-015 review, UX-1..UX-5, D-046 (presence for live Verify), US-013 priority, the REW SPL cross-check (D-052).

## Overall Status
US-001, US-002, US-003, US-005 in IMPLEMENT; US-004 offline done (live comparison needs the owner); US-007, US-010, US-011, US-012 selected (partly built); US-008 ready (engine built). First live run done 2026-12-23: preflight, chain checks and the muted pass passed; the live ladder over the speakers did not complete (see the summary). Health: green in simulation; live path has open defects. Last updated 2026-12-23 evening (HEAD 5b275c6).

## Component Status
| Component | Status | Version/Commit | Notes |
|-----------|--------|----------------|-------|
| Spike (`spike/`) | verified | b06ca0b (local, not pushed) | See `spike/README.md` |
| Measurement engine | built, verification partly open | local commits (D-027) | US-001: engine, watchdog + level ladder, interim results (D-040), stimulus v2, safety path all in the simulator; browser/WebAudio tier and live tests need T4-W (owner) |
| SPA shell + UX | in progress | local commits (D-027) | US-002: Setup, Measure, Analyze, Design, Export, run monitor and dock, routing/speaker editor built; dashboard and overlays in progress |
| Design pipeline (Pyodide) | built, verified | local commits (D-027) | US-003: bit-exact EA/EA0, presets dj / dj-lowlatency / live, topology (D-034), sample rates; open: topology/rates QE review, head weighting visibility in the UI |
| REW validation | offline done | - | US-004: offline report 54/54; live comparison needs the owner |
| Persistence + export | built, verification partly open | local commits (D-027) | US-005: store, JSON round trip (byte-identical), zip + meta.json; 44.1/96 kHz export and miniDSP cal open |
| mugge adapter | deferred | - | US-006, deferred per D-029 (mugge out of scope) |
| Live transfer function | selected, in progress | - | US-007 (11 ACs per ux-spec section 13; v1 noise reference, programme reference P2); worker-engine |
| Browser convolution (live preview) | ready, engine built | - | US-008, v1 = offline render + generated-noise live preview (D-036); 12 ACs; AD-approved engine |
| Engineer dashboard + flexible workflow | selected, in progress | - | US-010 (15 ACs per ux-spec section 10 and architecture section 13); worker-ui |
| Takes + dependency model | selected, not started | - | US-011 (only the IndexedDB `exports` store exists) |
| Verification measurements | selected, partly built | - | US-012: design side, safety and the Verify run path built (F-114, D-046); live Verify disabled; sim Verify runs end to end in the browser; BUG-038 open (legacy designs) |
| Product level mechanism | deferred | - | US-009, deferred per D-033 |

## DoD Tracking
| Story | Phase | Score | Status |
|-------|-------|-------|--------|
| US-001 | IMPLEMENT | 7/16 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-002 | IMPLEMENT | 14/19 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-003 | IMPLEMENT | 17/20 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-004 | IMPLEMENT | 2/3 ACs verified; DoD 0/4 (deploy N/A) | in-progress |
| US-005 | IMPLEMENT | 4/10 ACs verified; DoD 0/4 (deploy N/A) | in-progress |

Acceptance criteria (verified / total; QE audit and verification sweep of 2026-12-23): US-001 7/17, US-002 14/20, US-003 17/22, US-004 2/3, US-005 4/11; US-010 2/16, US-012 9/11. Not yet audited: US-007 11, US-008 12, US-011 11, US-013 placeholder.

## Backlog
- US-006 mugge adapter (deferred, D-029)
- US-008 Convolution in the browser, live preview (ready; owner request counts as selection; priority after US-001..US-005; v1 per D-036; 12 ACs (architecture section 12 + AD PV-8/PV-9 + D-037 unity-gain rule); AE thresholds delivered (design-spec section 13))
- US-010 Engineer dashboard + flexible workflow (selected, D-039; priority alongside US-002; 15 ACs from ux-spec section 10 and architecture section 13; US-007 stays dual-channel live TF, shared pipeline)
- US-011 Takes, dependency model, export records (selected, architecture 13.4)
- US-012 Verification measurements (selected, architecture 13.5; depends on US-011)
- US-013 Measurement runs with more than 7 drivers per position, multi-run merge (draft, not yet selected; engine + UI)
- US-009 Product level mechanism (deferred, D-033; scope includes programme preview, D-036)
- US-007 Live transfer function, Smaart-like, continuous dual-channel TF + coherence (selected, owner request; priority after US-010; depends on US-001, US-010)
- Backlog (QE request, D-049 amendment): T4-W tap harness (option A of the live-run plan). worker-engine: a test-only, non-deployable tap mode for the WebAudio adapter (the graph goes to a MediaStreamAudioDestination/analyser instead of `ctx.destination`; refused under the deployable policy). QE: `tests/browser/runner.html?suite=webaudio`, measuring the rendered output per channel: RMS <= -35 dBFS, peak <= -12 dBFS, 50 ms fades, silence <= 50 ms + 128 frames after STOP, channels >= 4 exactly 0, plus contiguous capture frame stamps and r = 0 at f0. Reason: test-plan section 1 requires T4-W before T5; the owner accepted "C then B" for today instead.

## In Progress
- US-007 live transfer function (worker-engine); US-010 dashboard and overlays (worker-ui); US-012 compareVerify for legacy designs (BUG-038).
- BUG-024, BUG-031 and BUG-032 verified (QE: live_checks 27/27, routing_checks 31/31). Pending QE verification: BUG-034 (both sim-stream timing tests hardened); AE F-114 v1.27 room-noise rule ('verify-inconclusive') is done by worker-engine.
- US-012 Verify run path built by worker-ui (predict, setFeedMap, verify ladder, runMeasurement kind 'verify', compareVerify; verify takes excluded from the design; live Verify disabled with the D-046 text). BUG-037 ("CaptureAssembler: integer frames") was a stale module cache on :8765, fixed in the environment (`tests/serve.py`, no-store) and verified by worker-ui's browser run: the sim Verify runs end to end in the browser (L and R, 2 verify takes outside the design). Open: BUG-038 (medium, worker-design): compareVerify returns empty inputs for legacy designs (topology input ids vs legacy keys 'L+Sub'); interim message in the take card. UX floor notes F1-F6 done; glossary synced (200 terms).
- BUG-040 (refused ladder step leaked a capture) verified; sim 104/104.
- BUG-041, 042 and 043 verified (QE: all four tiers pass, main_flow 26/26, verify_flow 16/16).
- UX review (ux-spec section 14 v1.30): BUG-046 (a new session was pre-filled with the owner's routing) is verified (QE: routing_checks 33/33). BUG-047 (level shown during the ladder) is verified (AD, and QE `level_display.py` 6/6, 262 samples; engine 'playing' event, UI shows only that; accepted residuals: the band switches up to 0.3 s early at scheduling and stays about 50 ms after STOP until the adapter confirms).
- worker-ui queue after the P0s: the 10 P1 items of the UX holistic review, see ux-spec section 14.
- Owner-ask assessment (UX review): spectrum/SPL and live spectra met; tooltips and flexible workflow largely met; setup-agnostic NOT met until BUG-046 is fixed.
- BUG-045 (verify take card shows "4" instead of the channel name in legacy sessions): fixed by worker-ui, uncommitted, QE verification pending (unit level). BUG-044 (dashboard Diff room-noise reference) verified (QE: monitor_checks 34/34).
- Routing editor section 9 P1 items done by worker-ui: output names, check-all Identify, Guide me, outputs filter/search (saved device profiles wait for UX-3). Snapshots designed (architecture section 14, traces store, `validateTrace` in the contracts); worker-ui builds them next.
- Open: BUG-035 (low, protection floor per device, backlog); VS-2 (sub-HP probe in Verify, AE design item).
- Open items from the AC audit: head-position weighting visible in the UI (US-003 #16), WebAudio tier and live tests (T4-W), 44.1/96 kHz export, miniDSP cal format.
- D-047 work (quality risk, not a safety risk): AE spec wording, then worker-engine (take status in the measurement quality), worker-design (DesignResult record + issue + export meta), worker-ui (take model, default exclusion, use anyway, no auto-keep, issue on the variant card), then QE (tests of the guard, incl. a real 1-sample slip at +5 dB). New criteria in US-011 (take status) and US-003; D-048 (position counts, 'few-positions', 'no-usable-take') is tracked with it in worker-design.
- BUG-049 (Esc does not cancel the room-noise recording) verified (QE: live_checks 28/28).
- Open: BUG-050 (medium, worker-ui: the step nav overflows during a measurement run, UX release gate L1; stop_overlap 6 of 79 checks fail; STOP stays free and legible).
- Open: BUG-048 (low, backlog, display only: the dock output trace takes the HP from the channel projection; add stimulusHpHz per out to the 'playing' event; worker-engine then worker-ui).
- Engine/UI notes: BUG-048 fixed on the engine side (`stimulusHpHz` per out in the 'playing' event), worker-ui dock trace switch pending. UX section 14 P1-8 fixed (the Design overlap; root cause a plot-host min-height). The engine's slip location is now an interval field; E-26b v1.33 consistency gating is specified and assigned. US-011 step 1 is approved by the architect and in progress (worker-ui).
- Open (found in the live run): BUG-051 (medium, no microphone-permission step; the device lists stay empty in a fresh profile; the permission button is dead: the store never leaves 'unknown' and `requestPermission` does not exist; a list read before permission sticks) and BUG-052 (medium, safety-adjacent: the output select pre-selects the first output without the user choosing; needs an explicit choice like the mic, WD-2).
- Open (live run): BUG-053 (medium, safety-relevant, needed before the live run resumes: Setup has no control to disarm output or close audio; the only way out is leaving or reloading the page).
- Live run, muted pass (option C, no speakers): all PASS: output 1 only, the no-signal abort after -35, STOP at -45 latched. The tap-level checks remain open (option A backlog, T4-W tap harness). Next: D-050 gradual level ramp (AE spec, then worker-engine) before the live ladder over the speakers; BUG-053 (disarm / close audio) before the live run resumes.
- BUG-054 part 1 (STOP top-left) verified by the QE's `stop_matrix` (589/664); the step-nav overflow stays open as BUG-050. BUG-053 verified live.
- Backlog (worker-ui, low-medium): a read-only Inspector/status field "Ramp mode: strict | at rig" showing `governor.strictRamp`/`rampMode`, so the live preflight item 9a can read it directly (today it can only be proven indirectly).
- BUG-055 partially fixed: the adapter now opens the device at its own rate and checks it against the policy; only the strict profile limits it to 48 kHz for now. Open: the 96 kHz one-period RMS window (worker-engine step (d), parked) and the live check at 44.1 and 96 kHz. UX texts switched (ux-spec v1.51).
- AE items from the live run: F1 (E-70b no-signal check in a noisy room: with a piano in the room the abort at -40 did not fire because in-band noise kept the signal >= ambient + 3 dB; only the top-hold check caught it); F2 (acoustics: Main L at -35 dBFS is only about +8 dB above the room; the slope check needs ambient + 10 dB and the top-hold no-signal check will likely still fail after BUG-056; AE to judge: criteria, a mic position/gain hint in the UI, or a clear "too quiet to verify" outcome); F3 (open question: the watchdog tripped at -43 dBFS in attempts 1 and 2, a +20 dB jump between -45 and -43, not reproduced after the owner raised the gain; handling noise or a chain effect; cause unknown).
- D-053 one-off REW GET: refused (REW not reachable), no data, not retried.
- Backlog (P1, worker-ui; US-011 criterion): Analyze "Compare takes" (ux-spec roadmap U6) with the verdict "Redesign recommended" / "Still fits" per design-spec v1.32 F-115; UX texts, AE OK on the verdict rules, QE verification.
- Live round of the night of 2026-12-23: closed without sound. The preflight passed, but the D-057 reference snapshot was refused because REAPER's transport was playing. The owner has been away since 22:18 UTC. The old reference is kept as `tests/live/reference/chain_reference.2026-12-22.json`; there is no `chain_reference.json`, so every chain check is NO-GO (fail-safe) until the D-057 snapshot is taken at the next session.
- Known load flakes (QE): BUG-061 (e70c-qe (3), sudden onset vs watchdog tripped; fixed by the QE, test-side) and BUG-062 (sim-stream CPU bound > 250 ms at a machine load of about 32); low; owner worker-engine.
- Step (b) is signed off by the AD (BUG-063 verified: 26/26 passes, 8 under load). Step (c) is in progress with the QE's conditional OK. BUG-065 (low, worker-ui: the output band shows about 1 dB too high after a hold; fixed by worker-ui, pending the commit and verification) and BUG-067 (watch, low, QE: the live TF sim test timed out once under load and passed on re-run; promote it if it recurs) and BUG-064 (low, worker-ui): Identify / level check can show "ended" while a watchdog trip on the program's tail follows within about 0.6 s; the UI should mark it "tripped after the end".
- Watch: one earlier 15-minute tier timeout, attributed to orphaned test processes before the QE's `run.js` process-group kill (now in place); promote it if it recurs.
- The derived preamble limit (E-70a v1.60, AD PR-1..PR-3) is built and AD-signed (challenges sections 50-53).
- State (2026-12-24): HEAD `529da4e`, the tree is clean, all tiers green (unit 604, sim 173, py 177). D-056 steps (a), (b), (c) and the derived preamble limit are AD-signed; BUG-066 is closed; the T4-W hold check is done. The engine and UI are complete for live runs up to -20 dBFS.
- Next live session checklist (blockers for levels above -35 dBFS), in order: (1) the owner stops REAPER's transport and confirms the REAPER state to approve; (2) [ReaEQ decision] the einmessen path probably runs through "Main Mix", which has an ENABLED ReaEQ, so the chain gain cannot be computed unless the owner either (a) approves the AE's computed upper bound for that ReaEQ (engine-spec v1.73: output gain + positive band gains + 1 dB per boosting shelf + a resonance term per LP/HP band; a guaranteed maximum) as part of approving the reference, or (b) bypasses that EQ for measurement sessions; until then the chain gain is "cannot compute" and drivers with confirmed power data are refused (safe); the QE's chain-gain tool also waits for the AD's review of 4 new read-only REAPER calls (channel names); then the QE takes the D-057 reference snapshot and runs `--check` for an exact GO, then reports the sha (AD section 55 SG-5): the owner also confirms that the amp knobs (PA4504) have not changed since the reference was taken; the owner decides on the ReaEQ in "Main Mix" (see below); the owner also confirms the ADA8200 reference level (+16 dBu or +18 dBu): the reference gain constant uses +18 dBu (stricter) until she confirms; at that session the QE reports REAPER's routing matrix, and if it is not one-to-one the chain check gives NO-GO, which is an owner decision (change the routing, or build matrix support later); the snapshot also yields the per-output chain gain constant (`chainReferenceGainDbByOut`), set by worker-engine together with `chainReferenceSha`; the constant's DAC and amp part come from the mugge rig facts (never measured, confidence low), so a turned-up amp knob is caught only acoustically, by 'chain-gain-changed' (+3 dB) during the ladder; (3) worker-engine sets `chainReferenceSha` to that sha (a small commit), then the AD quick-checks it; (4) the QE runs the chain tool in watch mode (light, every 15 s) for the whole session; (5) the preflight including SAFE-3 (BUG-060 fixed, verified live at this step): the tops protection HP 100 Hz confirmed in the armed topology; (6) a muted pass, then the live ladder up to -20 dBFS with the owner within reach of STOP.
- Backlog (low, worker-ui; US-005 criterion): a session export option that leaves out all raw recordings (architecture section 6 allows it; the UI has no option yet, per worker-ui's behaviour check).
- AD IC-1..IC-4 signed off (challenges section 54). Two low fail-safe gaps: BUG-068 (an imported session shows only "not confirmed", without the reason that it comes from a file; needs a small flag on import) and BUG-069 (no UI to enter and confirm a driver's peMaxW / zMinOhm for SAFE-2, so only the -20 dBFS cap applies; not needed for the next session since the tops' L_max of -15.1 dBFS is above the cap).
- BUG-070 (SAFE-2 refusal not sticky) resolved by construction and verified (AD section 55; `safe2-v163-qe` 7/7): the driver limit is recomputed statelessly from the policy constant at every check. SAFE-2 constant-only is AD-signed. The D-057 chain gain constant is computed only after the QE's GN-1..GN-3 fixes in `chain_gain.py` (AD section 56).
- Backlog (low, later product path; AD section 55 (2)): a user-entered, confirmed per-output chain gain for rigs without an owner reference.
- Live session 2026-12-24 (QE report `tests/reports/live-2026-12-24-d057-ladder.md`, local): BUG-071 (medium, worker-ui: after a watchdog trip "Repeat level ladder" stays enabled while the governor is disarmed, a stale banner, and the ladder label shows the wrong top) and BUG-072 (medium, worker-engine/AE: E-70c gives 'ladder-nonlinear' / 'sudden-onset' for low-SNR steps instead of continuing the ramp under the electrical safety layer and judging only after coherent presence, D-060). Open and not yet a defect: H2, a capture-worklet lag feeding the watchdog (a bench check is proposed to worker-engine).
- Flakes: BUG-073 (unit tier red once; the red tests are `interim.test.js:124` BUG-016 and `livetf.test.js:296` CC-2 Extend, virtual-clock timing under load; hardening pending) and BUG-074 (`test_serve_telemetry` connection reset; fixed test-side, 3 runs in a row pass).
- Follow-up after today's run (AD review needed, touches the watchdog): BUG-075 (measurement watchdog rule (c) takes its expectation from the room-dominated ladder P_c; a +20 dB room swing can false-trip a measurement; AE proposal: expectation = max(P_c, room p95) + 10 dB, absolute limits unchanged). Link any false trip in today's measurement to it.
- Chain check defects (live session 2026-12-24): BUG-076 (medium, product: the chain check needs an exact fader match, so a hand-set fader about +/-0.3 dB always gives NO-GO; fix the tool: a fader tolerance, quieter OK, louder bounded with SAFE-2 using the bound, mutes/FX/routing exact; architect and AD decide) and BUG-077 (low-medium, QE: the light chain check takes 14-16 s per cycle against its 10 s period, 17 overruns; puts the 30 s GO follow-up budget at risk; cause unknown, REAPER load?).
- Live run 2026-12-24 15:14: BUG-078 (medium, worker-engine): after a watchdog (c) trip the ladder stop is labelled 'sudden-onset' although the coherent level did not jump; expected a room-transient code. The underlying false stop (rule (c) not suspended at m < +10 dB) is the known E-70e gap (EE-1), tracked with BUG-075 and not a new defect. `ladder.delayMs` 98.3 ms is the intended correlation lag (chain plus device latency); UX note: say so if it is shown to the owner.
- BUG-079 (medium, design owner: the architect): `safety-policy.js` hard-codes the owner's rig (`chainReferenceSha`, `chainReferenceGainDbByOut` 21.54/21.54/28.28, D-057), against D-032; fix: per-setup data per output device and channel with the trust model kept (architecture section 3.1). Owner: "USBStreamer vs. Blackhole. That is a detail of my setup, einmessen shouldn't even know about that."
- BUG-080 (medium, worker-ui poster and QE `serve.py`): session telemetry hits the server's 32 MiB per-file cap after about 2 h (about 18 MiB/h at 4 records/s, even idle); the server answers 507 and the poster switches off for good, so a long session silently loses telemetry; fix: rotate files or warn visibly, and lower the idle rate.
- BUG-081 (medium, worker-design with the AE and the architect, AD reviews for R9; same class as BUG-079; not on tonight's path): `src/design/presets.json` carries the owner's rig as product defaults (crossover 200 Hz, sub HP 22 Hz, subsonic roll-off, bands, alignment band); fix: only method values in the presets, the rig values in the owner profile / test fixture, 'topology-required' without a topology, A8 bit-exact from the fixture. Deferred backlog (section 17 per-setup profiles).
- Live prerequisite D-024: no arbitrary page code (console, `browser_evaluate`, `browser_run_code`) during live sessions; read-only queries only; live sound only via the app's UI or the QE harness reviewed by the AD.
- Low-priority QE task: move the UMIK-1 calibration file (7161942) out of `tests/fixtures/private/` to a versioned location, update `.gitignore` and the references (D-030).

## Blockers
| Blocker | Affects | Owner | Since |
|---------|---------|-------|-------|
| GitHub repo ela2342/einmessen does not exist; all gh/keychain tokens are invalid. Owner must create the repo or run `gh auth login`. 180 local commits (HEAD 529da4e) are waiting for a push. | Push of any commit | Owner (Gabriela) | 2026-12-22 |
| BUG-056 (HIGH, worker-engine): live capture-gap at the ladder hold window (800 frames late); aborts the live ladder | resuming the live ladder over the speakers | worker-engine | 2026-12-23 |
| First live run above -35 dBFS: the engine and UI are complete up to -20 dBFS (D-056 steps (a), (b), (c) and the derived preamble limit are AD-signed, challenges sections 50-53; the T4-W hold check is done). What remains is the next-session checklist below: the owner's REAPER state approval, the D-057 snapshot, `chainReferenceSha`, chain watch mode, SAFE-3 | live runs above -35 dBFS | owner, QE, worker-engine, AD | 2026-12-24 |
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
- D-046 (non-blocking): live Verify needs a supervised mode (owner present). How should presence be established? (cf. D-033 "later we build a mechanism".) Recommendation: decide together when you run the first live Verify.
- Next session, for the D-057 snapshot (non-blocking): please stop REAPER's transport for the snapshot (the snapshot was refused while it was playing). Question: does your routing need the transport running? Recommendation: stop it for the snapshot. The snapshot tool's stopped-transport rule is a deliberate safety design (AD G-1), so any exception (accepting a playing transport with a documented reason) needs an AD/QE ruling first and is not a default.
- Bug reports (non-blocking): where should bug reports go ("keep the session file and report it")? Recommendation: the GitHub issues of the einmessen repo once it exists (this depends on the repo and auth item above). Interim: a neutral wording in the UI through one constant, so the text changes in one place.
- D-057 session (needed for the reference; the checklist in In Progress has the order): (a) confirm the ADA8200 reference level, +16 dBu or +18 dBu (+18 dBu, the stricter value, is used until you confirm); (b) if REAPER's routing matrix is not one-to-one, the chain check gives NO-GO: decide whether to change the routing or to build matrix support later. Recommendation for (b): change the routing for the test session; matrix support is a later product item.
- D-057 session, ReaEQ in "Main Mix" (needs your decision; the chain gain is "cannot compute" until then, which is safe: drivers with confirmed power data are refused): (a) approve the AE's computed upper bound for that ReaEQ (engine-spec v1.73: output gain + positive band gains + 1 dB per boosting shelf + a resonance term per LP/HP band; a guaranteed maximum) as part of approving the reference, or (b) bypass that EQ for measurement sessions. Recommendation: (a), if the bound is small enough not to cost useful level; otherwise (b) for measurement sessions.
- Backlog priority (non-blocking): should US-013 (more than 7 drivers per position, as several runs with a merge check) come soon? The routing editor limits one position to 7 drivers for now; a 3-way stereo system with 2 subs has 8. Recommendation: later, unless your own system needs more than 7 drivers.
- D-052 (owner item, needs the owner present): REW SPL cross-check of the dB SPL readings: the owner starts REW's SPL meter by hand with the same UMIK and the same signal; agents only read; agreement within +/-0.5 dB removes the "not yet verified" mark (a 94 dB calibrator step also works). Recommendation: do it in the same supervised session as the first live Verify.
- Later, needs the owner physically: (a) verify the SPL formula against REW with the same UMIK (engine-spec section 12; until then the SPL meter shows only relative dBFS); (b) a verify run through the real playback chain (US-012). Recommendation: do both in one supervised session, since both need the owner's UMIK and rig.

## Known commit-message errata
- Commit `689fae8`: the body states a wrong SAFE-2 formula (an FS_V term, "reference gain ~ +6.3 dB"). The code (`adapter.js`) correctly computes L_max = 10*log10(peMaxW/4 * zMinOhm) - chainReferenceGainDbByOut[out], with the GO gain only as a cross-check. The history cannot be amended; the docs (architecture section 3.1, engine-spec E-90) are authoritative.

## External Dependencies
| Dependency | Status | Contact | Notes |
|------------|--------|---------|-------|
| GitHub repo ela2342/einmessen | waiting | Owner | See blockers |
| REW data `~/hacks/rew-api/design/irs.npz` | available | - | US-003, US-004 |
| rew-api `scripts/design_fir.py`, `design/METHOD.md` | available | - | US-003 reference |
| BlackHole / REAPER setup for live tests | available (owner-configured) | Owner | D-007 limits: pink noise only, channels 1-3; level cap: strict cap -35 dBFS RMS until the D-056/E-90 implementation lands and the AD review passes, then -20 dBFS RMS (peak <= level + 14.1, absolute -5.9; above -35 only with a fresh D-018 chain attestation) |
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
- D-046 (amended): under the strict profile every live Verify is refused ('verify-supervised-only'); simulated Verify is allowed (AD section 29 VS-1, AE F-114)
- D-047: Takes with inconclusive slip detection are "unverified", excluded from designs by default; per-take "use anyway" recorded in the DesignResult; a visible design issue on the variant card and in the export metadata; no auto-keep (AD section 36; quality risk, not a safety risk)
- D-048: Position count per driver: fewer than 3 gives the warning 'few-positions'; 3-4 gives the info "5-7 recommended"; a single position stays allowed; if the D-047 exclusion leaves none, the error 'no-usable-take' (US-003 criterion, worker-design with the D-047 work)
- D-049: D-044 ends with the owner's next message; the owner approved a first live test run (QE: four-part preflight and D-018 chain check, then with the owner present for the mic "Allow" click: level ladder and T4-W, within D-007/D-033). Amendment: the T4-W tap harness was never built, so the owner chose option C then B (a no-speaker pass first); the tap harness is a backlog item
- D-050: Every level increase einmessen plays rises gradually, at most 6 dB per 10 s (ramp), enforced in the engine; applies to the level ladder, the verify ladder and any later level change; the live ladder over the speakers waits for it (owner request during the first live run)
- D-051: STOP is always visible, top left, at every window size, zoom and font size; responsive layout per the UX specialist's rules (BUG-054; found by the owner in the live run)
- D-050 amendments: (1) a level reached through a ramp in this session ("confirmed level", handle at most 30 min old, same devices, routing and policy) may be started later with the normal 50 ms fade; anything above ramps at <= 0.6 dB/s (engine-spec E-70). (2) The ladder confirms the channel set (power sum; ends with a joint ramp of all planned channels, E-70a); agent runs use strictRamp (ramp from -50 before every measurement); a dialog box "I'm at the rig and can reach STOP" disables it per arming only; agents never tick it (CLAUDE.md rule); the QE harness asserts strictRamp is on in agent runs.
- D-052: Readings in dB SPL (primary unit, estimated from the cal file, marked "not yet verified" until the REW/calibrator cross-check); dBFS stays visible and all safety limits stay dBFS; sequence after BUG-054 and D-050 (US-010 criterion)
- D-054: Every abbreviation and unit in the UI gets a tooltip that spells it out, explains it in plain language and explains compound parts (tightens D-038); sequence: UX audit, worker-ui wiring after the live run, QE coverage test (US-002 criterion)
- D-053: One read-only REW query (`GET /audio/input-cal`, once, after the AD's review) for the Sens Factor sign (E-80); any further REW calls need a new decision
- D-055: The owner accepts the REAPER Tops +0.65 dB above the D-018 reference for this live session only (Sub at the reference); everything else keeps the D-018 rule
- D-056: The strict cap rises from -35 to -20 dBFS RMS per channel (digital); the margin stays in REAPER. Unchanged: pink/multi-noise only, channels 1-3, the gradual ramp (D-050), strictRamp for agents, the acoustic watchdog, the absolute mic limits (peak -10 / RMS -25 dBFS at the mic, now the binding acoustic limit). Amendments (AD sections 43/45): the read-only REAPER chain check runs right before every program above -35 dBFS (a GO is valid about 60 s); the ladder climbs only as high as the AE's margin above the room needs; the level part of the owner-unlock file is removed
- D-057: The new approved REAPER reference is the current REAPER state (owner: "Yes, current state"); an exact match to the approved reference is the only GO above -35 dBFS; the old reference file is kept for history; the engine's reference fingerprint is updated in the same change (AD review)
- D-058: The owner-unlock path is removed entirely: no file, setting or URL can change the strict policy; the preflight still requires `local/safety-unlock.json` to be absent; per-driver Pe_max/sensitivity and the tops HP are engine-held topology data with a confirmed flag (SAFE-2); SAFE-3 before the next live run (confirming the protection high-pass on every driver way, BUG-060)

## History (moved from earlier status updates, 2026-12-22 to 2026-12-23)

### Earlier morning summary and overall status (superseded)
**State.** HEAD `c132661`, 60 local commits, none pushed; green: static ok, unit 257, sim 61, py 163; QE e2e 22/22, STOP-overlap 17/17, F-100 9/9. Everything ran in simulated mode: no sound was played overnight (D-044).

**Done overnight.** Acoustic watchdog and level ladder (AD WD-1/WD-2), stimulus v2 with tweeter protection, US-008 convolution preview engine (AD-approved), level-ladder UI, run monitor and live dock lane, verification design side (US-012), D-034 topology in the design and contracts, sample rates 44.1/48/96 kHz, the US-004 offline report (54/54 checks, EA/EA0 bit-identical to the rew-api WAVs), a byte-identical session round trip, the UMIK-1 cal file versioned (D-030).
Acceptance criteria verified (QE audit of 00:35 plus the US-004 report; refresh pending): 35 of 68 for US-001..US-005. Defects: BUG-001..023 verified (incl. the whole safety path and the STOP overlap). BUG-009, 015, 016, 017, 018, 021 and 022 are verified too (018 in Node, browser part in T4-W); the tweeter-protection findings BUG-025..030, 033 and 034 are verified too (closing fully once committed green). Open: BUG-034 (fixed, verification pending: both flaky timing tests hardened), BUG-035 (low, backlog); BUG-031 and 032 fixed, QE verification pending. Live sound with HF drivers still needs only the AD review of TG-3 (verify via `setFeedMap`); VS-1 is implemented and verified.

**In progress.** US-007 live transfer function (worker-engine); dashboard and overlays (worker-ui). Not started: routing/speaker editor, takes (US-011), verify UI.

**Blocked on you.**
1. GitHub: the repo ela2342/einmessen does not exist and all tokens are invalid. Create it or run `gh auth login`; then the 60 commits can be pushed.
2. Live test (T4-W): needs your go-ahead, the AD's four-part preflight (challenges section 17) and the microphone permission for the UMIK-1 (one "Allow" click in the Playwright browser). Until then the live ACs of US-001 and the SPL formula check stay open.
3. Questions, none blocking, each with a recommendation (section "Open Questions for the Owner"): D-015 review, UX-1 template crossover defaults, UX-2 joint sub alignment, UX-3 device profiles, UX-4 driver auto-detection, UX-5 programme reference for the live TF.
4. Needs you physically later: live REW comparison (US-004), SPL check against REW with your UMIK, a verify run through the real playback chain.

US-001, US-002, US-003, US-005 in IMPLEMENT; US-004 still selected (DECOMPOSE; depends on US-001/US-003). Spike verified; US-003 D1-D4 verified by QE. Health: green, with an external blocker on the GitHub remote (see Blockers). Last updated 2026-12-22.

### Earlier component table (superseded)
| Component | Status | Version/Commit | Notes |
|-----------|--------|----------------|-------|
| Spike (`spike/`) | verified | b06ca0b (local, not pushed) | See `spike/README.md` |
| Measurement engine | in progress | local commits (D-027) | US-001, worker-engine: E0-E5 done in the simulator (M1 engine half runs end to end); unit tier 108/108 (verified); browser tier for WebAudio adapter open |
| SPA shell + UX | in progress | local commits (D-027) | US-002, U1 shell + U2 plot wrapper largely done; Tier A safety elements next |
| Design pipeline (Pyodide) | in progress | local commits (D-027) | US-003 D1-D4 implemented and independently verified by QE (no defects); D3b preset `live` done and confirmed by the AE (QE verification pending) |
| REW validation | pending | - | US-004 |
| Persistence + export | in progress | local commits (D-027) | US-005, U3 (store/export) delivered, QE verification pending |
| mugge adapter | deferred | - | US-006, deferred per D-029 (mugge out of scope) |
| Live transfer function | selected | - | US-007, owner request; live TF pipeline (11 ACs per ux-spec section 13; v1 noise reference, programme reference P2); priority after US-010; UX specialist folds it into the target concept |
| Browser convolution (live preview) | ready, queued after US-001..005 | - | US-008, ready; v1 = offline render + generated-noise live preview (D-036); 12 ACs (architecture section 12 + AD PV-8/PV-9 + D-037 unity-gain rule) (architect, awaiting selection) |
| Engineer dashboard + flexible workflow | selected (D-039) | - | US-010, selected (D-039), alongside US-002; 15 ACs from ux-spec section 10 and architecture section 13; split with US-007 decided |
| Takes + dependency model | backlog | - | US-011, selected (architecture 13.4) |
| Verification measurements | backlog | - | US-012, selected; build now as P1, live only with the owner (D-039) |
| Product level mechanism | deferred | - | US-009, deferred per D-033 |

### Earlier In Progress log
- US-002/US-001 (D-040): run monitor and dock live lane built (worker-ui), checked in the browser in sim; limits: BUG-015 (deltaDb NaN, UI shows a dash) and BUG-016 (sim chunks only at run end).
- US-002 (worker-ui): routing editor (ux-spec section 9, speaker builder + matrix) is a P0 task, after the dock (monitor dock / run monitor).
- US-002: U5 Measure built (worker-ui), sim end-to-end in the browser; unit tier 141/141 verified.
- Lanes in IMPLEMENT: US-001 (worker-engine E0-E6), US-002/US-005 (worker-ui U3, then U1...), US-003 (worker-design D3/D4). Architecture v0.4 final for the E/U/Q lanes.
- US-003 D1+D2 verified by QE: EA/EA0 taps bit-identical to the rew-api WAVs, cut-only 0-24 kHz OK, FIR vs ideal within METHOD section 9, "cal exactly once" test sensitive, `node tests/run.js all` rc=0 (37 py tests).
- US-003 D3 (design-spec v1) + D4 (Pyodide worker) independently verified by QE, no defects: make-up recomputed, pre-ringing recomputed with scipy, bass blend, cut-only trim, cal refusal; D-PAR closed (browser vs. native float64 <= 6e-16, masks identical). Pyodide vendored locally (26 MB, hash-checked, git-ignored), loads locally in 1.1 s; the A14 zero-network proof with the request log is still with the QE. D3b (preset `live`, min-phase, D-023) done and confirmed by the AE (F-44: latency mains 3.0 / sub 2.0 ms, FIR error <= 0.018 dB vs. binding limit 0.05 dB/0.5 deg; dj/dj-lowlatency bit-exact); independent QE verification of D3b pending.
- Low-priority task (QE, safety fixes BUG-001..006 are now verified): move the UMIK-1 calibration file (7161942) out of `tests/fixtures/private/` to a versioned location, update `.gitignore` and the references (D-030).
- Live prerequisite D-024: no arbitrary page code (console, `browser_evaluate`, `browser_run_code`) during live sessions; read-only queries only; live sound only via the app's UI or the QE harness reviewed by the AD.
- Safety path: BUG-001..007 verified (SP-6 in Node, browser part in T4-W). The AD's E-14b watchdog findings BUG-017 and BUG-018 are verified (018: browser part in T4-W).
- BUG-023 verified (sim main-thread block, QE: one 61 ms long task per run); the real path is measured in T4-W.
- Tweeter protection (AD section 30): RT-1..RT-6 and TG-1/TG-2 closed; BUG-025..030, 033 and 036 verified, closing fully once committed green. Open before live sound with HF drivers: TG-3 (verify via `setFeedMap`, worker-engine in progress) and VS-1 enforcement in the code. BUG-035 (low, floor should persist per device; backlog, later).
- Open design item (AE): VS-2, the sub-HP probe in Verify (AD section 29).
- Open UI defects (worker-ui): BUG-024 (low, Live shows only "Stopped."). BUG-031 (Setup ladder chip) and BUG-032 (Measure message) are fixed, QE verification pending; also fixed: the silent-mock fallback (engine-error state).
- BUG-036 verified (AD section 32): VS-1 is implemented in the code, live Verify is unconditionally refused on the WebAudio adapter (D-046).
- BUG-034: both load-sensitive sim-stream tests (lines 27 and 37) hardened by worker-engine; verification pending.
- AE design-spec v1.27 F-114 adds a room-noise rule for Verify plausibility (inconclusive bands, 'verify-inconclusive'); worker-engine is implementing it.
- Verified (QE pass 4, 2026-12-23): BUG-010 (tooltips), BUG-011 (late-loaded cal), BUG-012 (silent channel); BUG-013 and BUG-008 verified (QE pass 5, 2026-12-23); BUG-014 verified 2026-12-23 (spec clarification, like-for-like test green).
- US-001: E0 done (src/contracts: constants, validate, measurement/design/session validators, ID_REFERENCES, golden codec + 8 fixtures; arch v1.0.3/D-016); engine adapted to engine-spec v1.4/v1.5; unit tier 94/97 (3 red = A21 fixture, being regenerated by worker-design with 12 points). E4/E5 done in the simulator: the M1 engine half runs end to end (sim -> governor -> runMeasurement -> valid Measurement: drift 8.00 ppm, L t_peak 10.000 ms, level -35.00 dBFS). Unit tier 103/106; the 3 red are the A21 golden, which worker-engine regenerates now that the 12-point plus3 cal is in.
- Open for US-001: (a) browser tier for the WebAudio adapter, the capture worklet with no outputs and the worker client, assigned to the QE (silent first, live only after D-018); (b) the B = 1 drift rule (band-limited IR peak in pass 1) is consented by the AE (engine-spec v1.7 E-23), no longer open.
- `diagnostics` in DesignResult resolved (architecture section 4.3); the store strip is with worker-ui.
- US-005: U3 (store/export) delivered, QE verification pending. US-002: U1 shell + U2 plot wrapper largely done, Tier A safety elements next.
- Architecture v1.0 final; mic calibration location resolved by D-016. Test plan v2 done (verified by the AD).
- AD high points: E-1 (clock slip, fixed in engine-spec v1.2), T-1..T-13 (test plan v2, verified by the AD) and V-2 (architecture v1.0.1) closed. Still open: design-spec.md (AE, for D3).
- Project state files created (user-stories, status, defects). No implementation started.

### Overnight plan (D-044)
The owner is asleep: no audio tests until her next message, and no blocking questions to her. Open Questions for the Owner is the collection point; items go in tidy and with a recommendation.
- worker-engine: D-040 interim results, then watchdog, then BUG-008/BUG-009
- worker-design: D-034 topology in the design
- worker-ui: glossary sync, BUG-010, review fixes, monitor dock / run monitor
- UX specialist: routing-editor concept
- QE: sim E2E plus S-tests
- AD: re-review SP-8..SP-10; live preflight is now the AD's four-part check (challenges section 17: all debuggable Chromes use an ms-playwright mcp-chrome profile, nothing on 127.0.0.1:9222, in-page origin/adapter/strict policy, no `local/safety-unlock.json`), not `navigator.webdriver`

### Earlier summary, written before the live run (superseded)
**State.** HEAD `29f1153`, 83 local commits, none pushed. Green: unit 365/365, sim 99/99, F-114 room-noise rule done (worker-engine); at HEAD `c132661` also py 163, static ok, QE e2e 22/22, STOP-overlap 17/17, F-100 9/9 (not re-run since). Everything ran in simulated mode: no sound was played overnight (D-044).

**Done overnight.** Acoustic watchdog and level ladder (AD WD-1/WD-2), stimulus v2 with tweeter protection, US-008 convolution preview engine (AD-approved), level-ladder UI, run monitor and live dock lane, routing/speaker editor, verify design side and safety (US-012), D-034 topology in design and contracts, sample rates 44.1/48/96 kHz, the US-004 offline report (54/54 checks, EA/EA0 bit-identical to the rew-api WAVs), a byte-identical session round trip, the UMIK-1 cal file versioned (D-030).
**Main flow.** BUG-039 (high, Design failed for a session without a routing edit) is fixed (commit 3bf9302) and verified by the QE: `main_flow` 22/22.
**Safety.** All safety findings that stood in the way of live HF drivers are closed: RT-1..RT-6, TG-1..TG-3, VS-1 (BUG-036); BUG-001..033, 036, 037 verified (BUG-034 fixed, QE verification pending; BUG-035 open, low; BUG-038 open, medium; BUG-046 and BUG-047 verified; BUG-049 verified (Esc cancels the room-noise recording); BUG-050 open, medium (step nav overflows during a run); BUG-048 fixed on the engine side, the worker-ui dock switch pending; BUG-048 open, low, display only). Live Verify is refused on the WebAudio adapter (D-046).
**UX-review defects.** From the UX review: BUG-046 (a new session started pre-filled with your routing, against D-032) is fixed and verified (QE: routing_checks 33/33, new sessions start with no routing). BUG-047 (during the level ladder the output band showed -35 dBFS while -50 was playing) is verified (AD, and QE `level_display.py` 6/6; engine 'playing' event, the UI shows only that). It was a display error only: nothing louder than the ladder level was ever played.
**Acceptance criteria** verified by tests or QE runs: 44 of 68 for US-001..US-005 (QE audit and verification sweep of 2026-12-23; sim only, live items open), plus US-010 2/16 and US-012 9/11.

**In progress.** US-007 live transfer function (worker-engine); dashboard and overlays (worker-ui); BUG-038 open (compareVerify for legacy designs). Engine: E-19 (matched-filter arrival, low-mic-snr warning instead of a refusal) is done; the known limit (refused at +5 dB white/pink mic noise or worse, never a wrong drift) is documented, the new refusal text is pending. US-011 (takes) has started: the design fingerprint now comes from the contracts, so existing designs read stale once.

**Blocked on you.**
1. GitHub: the repo ela2342/einmessen does not exist and all tokens are invalid. Create it or run `gh auth login`; then the 83 commits can be pushed.
2. First live sound: only the QE's live preflight (AD four-part check, challenges section 17) and T4-W remain; they wait for your go-ahead (D-044) and the microphone permission for the UMIK-1 (one "Allow" click in the Playwright browser). Until then the live ACs of US-001 and the SPL formula check stay open.
3. Questions, none blocking, each with a recommendation (section "Open Questions for the Owner"): D-015 review, UX-1..UX-5, D-046 (how presence is established for live Verify), US-013 priority.
4. Needs you physically later: live REW comparison (US-004), SPL check against REW with your UMIK, a verify run through the real playback chain.

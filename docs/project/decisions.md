# Decisions

Append-only. Superseding decisions reference the decision they replace.

## D-001: Browser-only, no server (2026-12-22)

**Context:** The spike (`spike/README.md`) tested discrete multichannel output, raw mic input, sample-accurate simultaneous
measurement and Python in the browser.
**Decision:** einmessen is a single-page app without a server component. Audio via WebAudio (`AudioContext` with `sinkId`,
discrete channels, mic via `getUserMedia` with EC/NS/AGC off). Filter design in Python via Pyodide (numpy/scipy).
Offline-capable as a PWA later.
**Rationale:** All spike tests passed. Timing matches REW to within 0.001–0.02 ms. Drift 8 ppm, correctable. Pyodide loads in about 3 s,
core operations take about 20–40 ms.
**Impact:** No backend. A static file server only for development (`python3 -m http.server --bind 127.0.0.1 8765`).

## D-002: Strict cut only (2026-12-22)

**Context:** The owner's standing preference (also mugge D-009).
**Decision:** No filter may be above 0 dB at any frequency, also checked after windowing.
**Rationale:** Headroom, sub excursion, and boosts into room nulls do nothing but add ringing.
**Impact:** Target level is chosen robustly (percentile, dips excluded); the bass shelf comes from cutting above it.

## D-003: Filter sets per application (2026-12-22)

**Context:** mugge assumed one minimum-phase set for every mode.
**Decision:** Multiple filter sets per venue are allowed, e.g. DJ (linear-phase crossover + low-end phase correction, long) and
live (short minimum phase, minimal latency).
**Rationale:** Linear phase with phase correction was clearly better in the listening test; live mode needs latency < 20 ms.
**Impact:** The design produces variants; the export carries the latency (pre-delay) in its metadata.

## D-004: Pre-ringing can be acceptable (2026-12-22)

**Context:** Listening test of the rew-api variants CA vs CA0.
**Decision:** Pre-ringing from the linear-phase crossover and the low-end phase correction is acceptable where it's justified.
**Rationale:** Not audible on the test track; kick and bass sounded markedly tighter.
**Impact:** The UI shows pre-ringing and latency transparently per variant, and the user picks.

## D-005: Long filters allowed (2026-12-22)

**Context:** The phase-corrected sub filter needs about 1.2 s (57,600 taps @ 48 kHz).
**Decision:** Filter length isn't capped at 16,384. Plenty of compute is available.
**Rationale:** Owner: "57600 taps is fine". Latency (= pre-delay) is the real limit, not CPU.
**Impact:** Export supports any length; mugge's coeffs_store/verify must allow longer filters when re-integrated.

## D-006: Measurement method: periodic multi-noise + Hadamard (2026-12-22)

**Context:** The owner's idea (decorrelated noise per channel); the spike validated it.
**Decision:** Main stimulus: periodic pink noise per channel (L = 65536, own random phases/seed), Hadamard sign pattern over
4 segments, each segment 2 periods (cyclic prefix), two-pass drift correction (lag fit → Lanczos-3 resampling), then exact
separation H_c = (Σ ±Y_seg/4) / X_c. SNR/coherence per frequency from the block-to-block variation.
**Rationale:** Spike: drift 8 ppm corrected, L/R about 60 dB separation, sub−L timing = REW to within 0.001 ms.
**Impact:** Up to 4 channels at once (more → larger Hadamard matrix). Sweeps are optional/later.

## D-007: Audio safety for autonomous tests (2026-12-22)

**Context:** The owner is away and has authorised autonomous tests with the Playwright browser.
**Decision:** Autonomous tests may play **only pink noise** (including the multi-noise stimulus), **at most −35 dBFS RMS per
channel**, on channels 1–3 (L, R, Sub). No sweeps, sines, bursts above that level, or other signals. Never change the
REAPER/REW state (routing, faders, plugins). Output only via BlackHole.
**Rationale:** Owner: "as long as you stay at -35 db and play pink noise, we're good". The owner has set the REAPER channels so
this is safe.
**Impact:** The app has a hard level cap (default −30 dBFS RMS); test code sets −35 explicitly. Every playback has fades and stops itself.

## D-008: No commits while the owner is away (2026-12-22)

**Context:** Rule 13 (stakeholder approval) and the owner's global rule "commit only when asked". The owner asked for one commit
(the spike state, `b06ca0b`) and asked for state to be kept on disk.
**Decision:** Further work stays uncommitted in the working tree until the owner is back. State is tracked on disk in `docs/project/`.
**Rationale:** Commits and pushes are the owner's call; the GitHub repo doesn't exist yet anyway (tokens invalid, see status.md).
**Impact:** No Change Manager during this session phase.

## D-009: Lean team roster (2026-12-22)

**Context:** The owner asked: "read the team orchestration protocol, build a team". Greenfield single-repo project, no deployment.
**Decision:** Core: PM, Architect, Audio Engineer, UX Specialist, QE, Advocatus Diaboli; workers: engine, design, ui. No CM (D-008),
security or technical writer (rationale in `.claude/team/config.md`).
**Rationale:** Proportional to the project; keeps the protocol's quality gates (consultation, test, review).
**Impact:** See `.claude/team/config.md`. `TeamCreate` isn't available in this environment; agents are spawned as named agents.

## D-010: Owner selects US-001…US-005 (2026-12-22)

**Context:** The owner: "make it so … see what you can do … Make sure the UI looks slick, is usable and easy to understand, tooltips
everywhere, good flows, good information density suitable for engineers."
**Decision:** The stories for the measurement engine, the SPA shell + UX, the design pipeline in Pyodide, validation against REW
and persistence/export (US-001…US-005 in `user-stories.md`) count as **selected** by the owner.
**Rationale:** An explicit instruction to implement this scope autonomously.
**Impact:** The team implements these stories; owner acceptance (done) happens after the owner returns.

## D-011: Strict output limits are the default; only the owner widens them, outside the UI (2026-12-22)

**Context:** AD challenge: the D-007 limits applied only with `?test=1`; Playwright can click through the safety checklist itself, and the UX spec
allowed raising the cap in Settings. In the spike, a failed `sinkId` silently fell back to the system default device (possibly MacBook
speakers or the USBStreamer directly, bypassing REAPER).
**Decision:** (1) The app's **default** is the D-007 limit: only pink noise/multi-noise, ≤ −35 dBFS RMS per channel, at most 3 output channels.
(2) It can be widened **only by the owner** via a local, non-versioned config file (e.g. `local-limits.json`, git-ignored), not via the UI, a URL parameter or
the console in normal use. (3) If the selected output device can't be set, the app **refuses** to play (no fallback). (4) There's a stop
mechanism that doesn't depend on the main thread (e.g. a watchdog on the audio side that mutes when the heartbeat is missing).
**Rationale:** Implements D-007 robustly against automation and mistakes; the owner keeps control. Reversible.
**Impact:** Architecture §3.1, UX spec (level control/Settings), test plan (tests that prove the limits hold). Superseded or
widened only by the owner.

## D-012: UI stack: Preact + htm + uPlot, vendored, no build step (2026-12-22)

**Context:** Architect (architecture.md v0.3), after the AD challenge.
**Decision:** Plain ES modules without a build step; Preact + htm for views, uPlot for plots; files vendored locally in `vendor/`,
SHA-256 pinned, loaded via an import map.
**Rationale:** No build tooling, offline-capable, small footprint; uPlot is fast for large traces.
**Impact:** worker-ui vendors and pins; changes to the vendored libraries go through the Architect.

## D-013: einmessen's design core as the successor implementation of the method (2026-12-22) — *owner confirmation pending*

**Context:** Architect: mugge's `room_correction` depends on soundfile/yaml/file I/O and assumes 16,384 taps; the method is in rew-api.
**Decision:** `einmessen_design` (Python, Pyodide-capable) is the successor implementation of the method; on re-integration mugge imports
einmessen_design (not the other way round).
**Rationale:** One implementation of the method instead of two diverging ones; matches D-005 (long filters).
**Impact:** Affects mugge's architecture (D-001/D-088 there) → the owner confirms this when they're back.

## D-014: Concrete safety mechanism for D-011 (2026-12-22)

**Context:** Architect + AD (architecture.md §3.1, challenges.md §1); details D-011.
**Decision:** A `SafetyPolicy` that is strict by default (only pink/multi-noise, ≤ −35 dBFS RMS, channels 1–3, output only to the BlackHole device),
independent of any dialog or URL parameter. Widened only via the owner-only file `local/safety-unlock.json` (git-ignored) with
an **absolute ceiling of −30 dBFS RMS**. **Agents and tests never create or change anything under `local/`.** Plus a watchdog/gate on the audio
side (`io/gate-worklet.js`) that mutes when the main-thread heartbeat is missing.
**Rationale:** D-011 made concrete; the file name from D-011 ("local-limits.json") is replaced by `local/safety-unlock.json`.
**Impact:** worker-engine owns `src/engine/io/safety-policy.js` and `io/gate-worklet.js`; the QE tests that the limits hold.

## D-015: Refinements to the measurement method (refines D-006) (2026-12-22)

**Context:** Audio Engineer, `docs/engine-spec.md` §11 (departures from D-006 and the US-001 AC).
**Decision:**
1. Drift resampling with a **Kaiser sinc (32 taps)** instead of Lanczos-3 (Lanczos-3: −2.2 dB / −11 dB time-varying error at 20 kHz → HF noise/crosstalk).
2. **Hadamard row 0 stays unused** (it collects even-order distortion). 1–3 channels: M=4, rows 1–3; 4 channels: M=8.
   *(Under review: intermodulation through row products, see the consultation with the AE; may be adjusted via a follow-up decision.)*
3. Stimulus band **16 Hz–21 kHz**, valid analysis band **20 Hz–20 kHz**.
4. Analysis windows are **shifted by the detected arrival** → latency may exceed one period.
5. Two quality figures, not interchangeable: **E-37b** broadband IR peak/noise (the old "≥ 50 dB L/R" criterion) and **Q10** per-frequency quality
   (E-37a, live threshold ≥ 25 dB, provisional until the first engine run).
**Rationale:** Numerically justified in engine-spec.md; avoids errors the spike didn't yet show.
**Impact:** The US-001 AC are updated (PM); architecture.md follows engine-spec.md for method details.

## D-016: Mic calibration as a view, level cap rejects, timing convention; Hadamard rows stay (2026-12-22)

**Context:** Contradiction architecture v0.4 (cal in the engine) vs. engine-spec v1.1 (cal in design/display); AD measurement: cal before windowing
deviates by up to 0.075 dB on the sub from rew-api (`docs/challenges.md` V-1). Open Hadamard question from D-015.
**Decision (architecture.md v1.0, binding):**
1. **Stored measurement data is never calibrated.** Calibration is a view, applied **exactly once by each of exactly two consumers**:
   the design (`src/design/py/…/spectra.py`, after the IR window as in rew-api) and the display (`src/engine/cal.js`). Test hook A21: JS vs. Python
   golden ≤ 0.001 dB; a constant +3 dB calibration → exactly −3 dB.
2. **Level cap: reject, never clamp** (`SafetyError 'level-above-cap'` in buildPlan and governor). An unlock file > −30 dBFS RMS or
   unparseable → rejected as a whole, strict default stays active (refines D-014).
3. **Timing:** `t0S = D_shift/fs` on the measurement's own axis, `timeRefS` = peak of the reference main (REW import = 0); the design uses `t0S − timeRefS`, float64.
4. **Hadamard rows 1–3 stay** for 1–3 channels (closes the D-015 caveat): intermodulation via row products would need a nonlinearity shared by both
   channels. The only shared stage is the mic chain (UMIK-1), whose nonlinearity is negligible at measurement levels (~75–80 dB SPL).
**Rationale:** Excludes 0×/2× calibration by construction, keeps the bit-exact EA reproduction valid, fail-safe level behaviour.
**Impact:** worker-engine: `cal.js` only as a display view, no calibration in stored data. worker-design: cal code stays in spectra.py
(after the window). The AE aligns engine-spec.md (E-11, E-33/34, E-42).

## D-017: Hadamard row assignment (follow-up to D-015/D-016) (2026-12-22)

**Context:** AE ruling (engine-spec v1.2 E-07 / §1.2) on intermodulation via Hadamard row products.
**Decision:** 1–3 channels: **M=4, rows {1,2,3}**. 4 channels: **M=8, rows {1,2,4,7}** (all pairwise products 3, 5, 6 land on unused rows;
triple products unavoidable and negligible). Precondition: one output per speaker, no digital summing of measured channels into another
speaker's feed.
**Rationale:** The only shared nonlinearity is mic + preamp + ADC; UMIK-1 at ~80 dB SPL is ~50 dB below 1 % THD → IM2 ≈ −90 dB re signal,
below the room noise. M=8 for 3 channels would cost double the measuring time with no benefit.
**Impact:** Engine stimulus/analysis per E-07; replaces the "under review" note in D-015.

## D-018: Live test protocol: read-only chain snapshot + level ladder (2026-12-22)

**Context:** CLAUDE.md (orchestrator) required a read-only REAPER snapshot before live output; the AE ruled the level ladder instead and
classed read-only REAPER calls as forbidden. Both are compatible with D-007 (reads aren't changes; −50 dBFS < −35 dBFS).
**Decision:** Every live session needs **both**: (1) the **read-only snapshot** (script only reads, no Set*/SetTrackStateChunk, reviewed by the AD
before its first use) compared with the owner-authorised reference; if anything would be louder or can't be read → no sound.
(2) The AE's **level ladder**: pink noise per channel from −50 dBFS in steps up to at most −35 dBFS RMS; abort and wait for the owner if
the mic levels deviate from the expected range (thresholds in engine-spec / test-plan).
**Rationale:** The snapshot catches routing/plugin changes before the first sound; the ladder measures what actually comes out of the speakers.
**Impact:** QE: checklist + scripts; AE: ladder thresholds. CLAUDE.md is consistent with this.

## D-019: Design curves already calibrated; cut-only by construction via equal trim (2026-12-22)

**Context:** AD V-2 (architecture v1.0.1) and AD T-3 / AE ruling on cut-only in flat rooms.
**Decision:** (1) The design result's curves are the only calibrated product (with micCal ID + SHA-256); they **never** get the display calibration
(plot series are marked measurement vs. design; A21 extended to the Design view, Analyze vs. Design ≤ 0.01 dB). Addendum to D-016.
(2) **Cut-only is guaranteed by construction:** if windowing pushes any channel of a set above 0 dB, **all channels of the set are trimmed
equally** and the trim is recorded (relative balance preserved, export never blocked by ripple).
**Rationale:** Excludes double calibration in the display; makes D-002 robust without blocking flat rooms.
**Impact:** worker-ui (plot series), worker-design (D3 trim), QE (A21, A9).

## D-020: Read-only REAPER access only through a whitelist (addendum to D-018) (2026-12-22)

**Context:** The AE's objection: reapy is a risky interface (the server executes any named function; METHOD.md §14).
**Decision:** The D-018 snapshot (`tests/live/chain_snapshot.py`) accesses REAPER **only through a whitelist wrapper** that allows exclusively
`Get*`/`Count*`/`Enum*` RPR functions and read-only reapy properties, and aborts on any other name before the call. No `Set*`, no
`SetTrackStateChunk`, no actions. AD review before the first run.
**Rationale:** Turns "read-only" from a convention into a technical guarantee; the snapshot's benefit (catching changes before the first sound) stays.
**Impact:** QE implements; the AE's level ladder stays mandatory in addition.

## D-021: Preset "live" is minimum phase; EA0 stays as a low-latency DJ preset (2026-12-22)

**Context:** AD DS-1 (challenges.md §11): preset `live` = EA0 (linear-phase L-R4, 50 ms latency) contradicts D-003 (live: short minimum phase,
latency < 20 ms for the singer). The design core doesn't offer a minimum-phase crossover yet.
**Decision:** (1) `live` = **minimum phase**: minimum-phase L-R4 crossover, minimum-phase sub HP, no low-end phase correction, pre-delay only as long
as the window needs (target ≤ 10 ms total filter latency); the sub alignment scan runs on that phase. (2) EA0 stays as its own preset
(e.g. `dj-lowlatency`, 50 ms). (3) `dj` = EA unchanged.
**Rationale:** Follows directly from the owner decision D-003 (Rule 12); no owner question needed.
**Impact:** The AE specifies it in design-spec.md; worker-design implements; UX/UI show latency per variant.

## D-022: Refinement of D-021 (live ≤ 15 ms, EA0 = "short") (2026-12-22)

**Context:** AE, design-spec v1.1 (implementing D-021).
**Decision:** `live` = everything minimum phase (minimum-phase L-R4 via cepstrum, sums flat ≤ 0.0034 dB; no AP), pre-delay 5 ms; a negative sub delay
goes onto the mains (the system stays causal) → **total latency ≤ 15 ms** (replaces the "≤ 10 ms" target of D-021; D-003's < 20 ms is met).
EA0 is the preset **`short`** (A8 reference); `dj` = EA. Also: makeup from smoothed values; the bass cluster is a user tag; warning for a
self-derived roll-off with the cluster on.
**Rationale:** 5 ms of pre-delay is enough for the windowing; moving the delay onto the mains avoids non-causal sub filters.
**Impact:** Format: `crossover.phase`, latency per filter, preset `short` (architect); UX labels (UX specialist); implementation worker-design.

## D-023: Final preset names and live latency (supersedes D-022 in these points) (2026-12-22)

**Context:** AE design-spec v1.2 tightens D-022 again; D-022/architecture v1.0.3/UX v1.3 still say "short" and ≤ 15 ms.
**Decision:** Preset names are **final and frozen**: `dj` (= EA, linear-phase XO + low-end phase correction, 500 ms), **`dj-lowlatency`** (= EA0,
linear-phase XO, 50 ms; A8 reference), `live` (everything minimum phase). `live`: pre-delay 2 ms / fade-in 1 ms, alignment scan on the live phase in
the range ±8 ms (a negative sub delay goes onto the mains; warning at the range limit), **every filter ≤ 10 ms latency**. Tests per design-spec v1.2 F-44.
Further renames only with an owner decision.
**Rationale:** Avoids churn between documents; ≤ 10 ms gives margin to D-003's < 20 ms.
**Impact:** The architect and UX specialist bring architecture/ux-spec to "dj-lowlatency" and ≤ 10 ms; the PM adjusts the US-003 AC.

## D-024: No arbitrary page code during live sound (follow-up to D-011/D-014, AD SP-1) (2026-12-22)

**Context:** AD review of the engine safety path (`docs/challenges.md` §12). Even with a frozen policy, code run in the page
(DevTools console, Playwright `browser_evaluate` / `browser_run_code`) can always create its own `AudioContext` and bypass the governor.
**Decision:** While a live session is possible (audio device BlackHole reachable, live test running or prepared),
agents and tests may run page code **only read-only** (reading state/DOM/measurement results); no code that creates or changes
audio objects, no import/call of engine functions outside the app's UI flow. Live sound is started only through the app's UI or
the QE harness reviewed by the AD. Simulated tests (`?adapter=sim` without a real output) are unaffected.
**Rationale:** Closes the residual risk of SP-1 procedurally, since it can't be closed technically.
**Impact:** QE: the live checklist gets this point; AD reviews live harnesses. Applies in addition to D-007/D-018/D-020.

## D-025: Output device narrowed to BlackHole 16ch (tightens D-014, AD SP-5) (2026-12-22)

**Context:** AD SP-5: `/^BlackHole/` also matches "BlackHole 2ch" and user-named aggregate devices (e.g. "BlackHole + USBStreamer").
The owner-authorised REAPER routing (D-007) refers to inputs 1–3 of **BlackHole 16ch**. The actual Chrome label (spike protocol
`~/Downloads/einmessen spike.pdf`) is **"BlackHole 16ch (Virtual)"**, so an exact `^BlackHole 16ch$` would refuse the right device (AE).
**Decision:** The strict policy allows only outputs whose label matches `/^BlackHole 16ch\b/` **and** whose
`destination.maxChannelCount === 16` after `open()`. Anything else → refuse (no fallback, D-011). Widening only through the owner's
unlock file (D-014).
**Rationale:** Tightening within the owner's instruction "only via BlackHole" and the authorised routing; reversible, so no owner decision
needed (Rule 12). Two features (name + channel count) make a renamed aggregate device less likely to slip through.
**Impact:** worker-engine implements in `safety-policy.js`/`webaudio.js` (BUG-005) with tests, including the label "BlackHole 16ch (Virtual)" → allowed,
"BlackHole 2ch" / "BlackHole + USBStreamer" / 16ch label with maxChannelCount ≠ 16 → refused.

## D-026: Exact BlackHole label (supersedes D-025 for the label rule) (2026-12-22)

**Context:** Architect ruling (architecture §3.1) at the same time as D-025. D-025's `/^BlackHole 16ch\b/` would also accept an aggregate device named
"BlackHole 16ch + USBStreamer" (word boundary after "16ch") — a hole.
**Decision:** The strict policy allows only outputs whose label matches **exactly** `/^BlackHole 16ch( \(Virtual\))?$/` **and** whose
`destination.maxChannelCount === 16` after `open()` (the stricter of the architect's "≥ 3" and D-025's "=== 16"). Anything else → refuse.
**Rationale:** Exact name (architect) + channel count (AE/D-025) combined; tighter than both individual proposals.
**Impact:** worker-engine (BUG-005), tests as in D-025 plus "BlackHole 16ch + USBStreamer" → refused. The QE verifies the real Chrome label
via `enumerateDevices()` without sound.

## D-027: Commit regularly, without waiting for the owner (supersedes D-008) (2026-12-22)

**Context:** Owner: "Keep committing. This is how you roll back if you break something by accident. Do not wait for me."
**Decision:** Commits are made regularly and autonomously (at least after every verified work package), by a Change Manager
(`change-manager`). Local commits only; push as soon as the GitHub repo/auth exists (status.md). No history rewriting
(no rebase/amend/force) of existing commits; never commit `local/`, `vendor/pyodide/`, `tests/fixtures/private/`, `tests/fixtures/rew/` or
`tests/reports/`.
**Rationale:** Commits are the rollback mechanism; the owner has delegated the decision.
**Impact:** The orchestrator spawns the Change Manager; `.claude/team/config.md` Git Workflow is updated.

## D-028: Owner confirms the REAPER reference state; the limit is manual in REAPER (2026-12-22)

**Context:** Open question in status.md: the REAPER reference snapshot was taken by an agent (approvedByOwner=false).
**Decision:** Owner: "Limit for now is manual using REAPER, so your read is correct." The snapshot state (ReaVerbs on Tops/Sub bypassed,
faders as the owner set them) is the owner-authorised reference for D-018. The effective level limit downstream of the app is the owner's
manual REAPER fader setting. The app's limits (D-007/D-014/D-026) stay in place in addition.
**Rationale:** Explicit owner confirmation.
**Impact:** The QE marks the reference as approved by the owner (quoting this). Every deviation from the reference still means no sound (D-018).

## D-029: einmessen is standalone; mugge out of scope for now (defers D-013, US-006) (2026-12-22)

**Context:** Owner: "Do not think about mugge design for now. This is supposed a standalone tool. We consider mugge later."
**Decision:** No design work, interfaces, compatibility constraints or open questions for mugge. D-013 (einmessen_design as successor/import
by mugge) is **deferred**, not an owner question. US-006 (mugge adapter) is deferred. Decisions are made purely for the standalone tool
(browser, BlackHole/REAPER, WAV/zip export).
**Rationale:** Explicit owner decision; keeps the focus.
**Impact:** PM: US-006 → deferred, remove D-013 from the owner questions. Architect: remove mugge points from the architecture as "later", don't introduce new ones.

## D-030: The UMIK-1 calibration file may go into the repo (resolves S-4) (2026-12-22)

**Context:** S-4: may the UMIK-1 calibration file (serial 7161942) be versioned (repo possibly public later)?
**Decision:** Owner: "Mic calibration can go into the repo, sure." The file may be committed (e.g. as a test fixture).
**Rationale:** Explicit owner approval.
**Impact:** QE (owner of `tests/fixtures/`) moves the file out of the ignored `tests/fixtures/private/` to a versioned place and
updates `.gitignore` and the references accordingly (low priority, after the safety fixes); change-manager commits.

## D-031: REAPER runs on an aggregate device (BlackHole + USBStreamer) (2026-12-22)

**Context:** AD (challenges.md §13): REAPER's audio device reports "CoreAudio Hauptgerät"; the input numbering suggests an aggregate.
**Decision:** Owner: "since reaper needs to read from blackhole and write to usbstreamer, it needs a composite device." This is the intended setup.
The app plays only to "BlackHole 16ch" (D-026), never to the aggregate device; channels 1–3 arrive in REAPER behind the aggregate's 8 inputs.
**Impact:** Informational; the chain snapshot treats a changed audio device as NO-GO.

## D-032: einmessen is setup-agnostic; the owner setup is only the test profile (2026-12-22)

**Context:** Owner: "Mind you: this is my current local setup. einmessen is supposed to be universal, independent of concrete setup."
Several decisions/specs hard-code the owner setup: BlackHole 16ch + REAPER chain (D-007, D-018, D-020, D-026, D-031), 2 tops + 1 sub on
channels 1–3, crossover 200 Hz, sub HP 22 Hz, the sub +6 dB note (REAPER L+R averaging), UMIK-1 cal.
**Decision:**
1. **Product:** universal. Output/input device freely chosen by the user (explicitly, never a silent fallback), any speaker topology
   (number of mains/subs, channel map), crossover/HP/target as parameters with the owner values as defaults/examples, any mic calibration file.
   Export metadata describes the gains generically (what the export contains, what the playback system has to provide).
2. **Owner setup = test/automation profile:** BlackHole 16ch, channels 1–3, REAPER chain snapshot, −35 dBFS pink noise are the
   **profile for autonomous agent tests on this machine** (D-007 stays fully in force for agents), not product defaults.
3. **Safety mechanisms stay universal:** provenance, fixed fades, level governor/gate, reject-never-clamp, no device fallback,
   emergency stop. Which limits apply to a human user in the product (start level, cap, unlock) is redesigned (architect + AE + UX + AD);
   under automation (`navigator.webdriver` or the test profile) the strict D-007 profile must apply unbypassably.
**Rationale:** Explicit owner decision; the product shouldn't be built around one studio.
**Impact:** Architect: impact analysis + architecture update (consult AE, UX, AD). PM: adjust stories/ACs. worker-engine: hold device/channel rules
as policy data, not hard-coded. The owner-specific checks (REAPER snapshot, ladder) stay as the test profile.

## D-033: Level limit stays hard-coded for now; no human unlock in the UI (owner answer to architecture §11.5 Q1/Q2) (2026-12-22)

**Context:** Architect §11.5 Q1 (UI raise up to −20 dBFS) and Q2 (human proof, e.g. Touch ID; AD: navigator.webdriver is probably false under CDP attach).
**Decision:** Owner: "Hardcode the limit for now, so nothing bad happens during unsupervised testing. Later we build a mechanism to ramp
up volumes gradually, calculate max RMS, etc." → The strict profile (D-007: pink/multi-noise, ≤ −35 dBFS RMS/ch, D-026 device, ch 1–3) is
**the only profile**; `PRODUCT_PROFILE_AVAILABLE = false` stays; no UI/URL/console path raises the limit. The local unlock file (D-014, ceiling −30)
stays as it is. No Touch ID/WebAuthn (confirmed 2026-12-25: none at all, also not for overrides). The product level mechanism (gradual ramp-up, max-RMS calculation, SPL watchdog, auto level) is
**later** (a separate story).
**Impact:** Architect: §11 records Q1/Q2 as "later"; nothing is built for product mode. The acoustic watchdog (AD DS32-3) is allowed as an
additional tightening.

## D-034: Topology: arbitrary routing matrix inputs → drivers (owner answer to §11.5 Q3) (2026-12-22)

**Decision:** Owner: "I want to be able to map an arbitrary number of input channels to an arbitrary number of drivers with their individual
low and high crossover points, including shared subs for multiple channels." → The model is: **input channels** (programme, e.g. L/R/C) →
**drivers** (physical outputs/ways), each driver with its own **lower and upper crossover point** (HP/LP; multi-way speakers allowed),
and **shared drivers** (e.g. one sub fed from several input channels, summed). Measurement and design per driver; alignment per
input channel across its drivers. Replaces the "n mains + ≤ 1 sub group" proposal.
**Impact:** Architect + AE: data model, design pipeline (crossover per driver, summation/alignment of shared drivers), export (one filter per
driver; the summing/gain notes generic). The owner values (2 tops + 1 sub at 200 Hz/22 Hz) are one example configuration of it.

## D-035: Sample rate = the device rate (44.1/48/96 kHz) (owner answer to §11.5 Q4) (2026-12-22)

**Decision:** Measure and design at the rate the device runs at; export at that rate. Filters are **designed** at the target rate, never
produced by resampling taps (AE). The AE checks stimulus length/timing/windows per rate. (The AE recommended 48 kHz only for v1; the owner decided otherwise.)
**Impact:** Engine (stimulus L, timings in seconds instead of samples), design (fs as a parameter), export, tests per rate.

## D-036: Convolution preview (US-008): no programme material yet; same device for input/output allowed (2026-12-22)

**Context:** Architect §12 (US-008 approach): programme preview through the unlock file? Device input deferred because of feedback risk, same device refused.
**Decision:**
1. **No programme material for now** (owner: "Not until later"): neither files nor device input with music, not even through the unlock file.
   Comes with the later level story (US-009). D-033 stays unchanged (the unlock file isn't widened).
   Allowed now: offline render (no output) and live preview with generated pink/multi-noise within D-007.
2. **Same device for input and output is allowed** (owner: "The device is blackhole, same device is ok."). BlackHole loops every output channel
   back onto the same input channel → feedback is prevented by **disjoint channels**: the read input channels must not overlap the written
   output channels (refuse otherwise), plus the acoustic/output-level watchdog. The "device source = output device → refuse" rule is dropped.
   The device-input path is designed so it's ready for US-009.
**Impact:** Architect §12, US-008 ACs (PM), later worker-engine (preview.js).

## D-037: Filtered pink noise counts as pink noise if the filter gain is ≤ unity (clarifies D-007, AD PV-6) (2026-12-22)

**Context:** In the US-008 preview, every driver gets pink noise through its filter (the sub gets low-passed pink). D-007 only says "pink noise".
**Decision:** Owner: "filtered pink noise counts as noise, as long as the filter gain is no more than unity." Allowed if the whole path
from the pink source to the output has **gain ≤ 0 dB at every frequency**: the filter recomputed (PV-9, max ≤ 0.0 dB), route gains ≤ 0 dB, no
other gain stage. The source rule stays: each input ≤ −35 − 10·log10(n_max) dBFS RMS (AE, so shared drivers don't sum above the cap).
**Impact:** Closes PV-6 / §12 Q-b. US-008 AC unchanged (already covered by PV-9 + route gains).

## D-038: Tooltips for every technical term everywhere; pros and newcomers alike (2026-12-22)

**Context:** Owner: "Make sure every technical term has tooltips everywhere. As a principle, we need to cater to professionals, but at the same
time also to newcomers and people just learning."
**Decision:** (1) **Every** technical term in the UI (labels, values, units, warnings, errors, plot axes, tiles, export metadata view) has
a tooltip, in **every** view, including dashboard, routing editor and preview. No exceptions; a missing tooltip is a defect.
(2) **Two levels:** tooltip = short, precise definition (for professionals); expandable "why/how" (for newcomers: what it means,
what's good/bad, what to do) plus a link to a help/glossary page. Information density for professionals isn't reduced; explanations
stay optional (progressive disclosure).
(3) **Testable:** a central glossary as the single source; an automated test checks that every term marked in the UI has a glossary entry
and that no known term appears without a marker.
**Impact:** UX (glossary coverage incl. §9/§10, two levels, help page), worker-ui (markers + coverage test), QE (E2E check per view).

## D-039: Dashboard decisions (owner answers to ux-spec §10) (2026-12-22)

1. **Dashboard = its own story US-010**, priority alongside US-002 (orchestrator, per the architect's recommendation).
2. **SPL:** relative dBFS (A/C/Z) first; dB SPL "indicative ±2 dB" only after the AE has verified the formula against REW with the owner's UMIK
   (owner present); calibrator step (94 dB @ 1 kHz) later. Owner: "Yes, that order".
3. **Inputs/outputs are just audio devices.** Owner: "For einmessen, there is only audio devices. The difference between virtual and physical
   inputs is outside the application, in the computer's audio configuration. For our development, that will be blackhole, and we route whatever
   we need there using reaper (which is test scaffolding, not product). In real life, this might very well be a physical input."
   → The programme input is a freely chosen input device + channels in Setup; the app knows no "BlackHole"/"REAPER" concept. BlackHole/REAPER
   appear only in the test profile and the test docs (consistent with D-032).
4. **Verify mode:** build now (P1); live only under the owner's supervision, never autonomously by agents.
5. **Extras:** DIN 15905-5 preset wanted; "mic − programme" difference (rough, labelled) wanted, before US-007.
6. **Raw recordings of superseded takes:** not kept by default (the owner didn't pick "keep") → dropped automatically, results stay;
   the user can pin a take to keep its raw data.

## D-040: Live spectra during a measurement (2026-12-22)

**Context:** Owner, after seeing the UI tests: "if there is a measurement running, I absolutely want to see a spectrum. Maybe multiple, the test
signal and the measurement. All of the measurements when we can separate them."
**Decision:** The Measure view shows **during** a measurement run, live:
(1) the spectrum of the **test signal** played (per output channel),
(2) the spectrum of the **mic signal** (live RTA),
(3) the **separated transfer functions per driver**, as soon as they can be separated (after every complete Hadamard cycle/block, updated
progressively as a running average, with coherence/quality per frequency).
Nothing about safety or the stimulus changes; it's purely an analysis/display addition. A measurement without a visible spectrum isn't acceptable.
**Impact:** UX (Measure view layout), AE (which interim results are metrologically valid, from when), architect (engine progress events with
interim results, data flow alongside the live analysis from §13), worker-engine (progressive analysis API), worker-ui (display). Part of US-002/US-001.

## D-041: Persistent spectrum view — "always seeing what happens" (2026-12-22)

**Context:** Owner: "Consider that there's something like a default spectrum view that is essentially always there. And while parts of the UI
change, there should be a constant sense of 'seeing what happens'."
**Decision:** A **persistent spectrum pane** is part of the app shell (not a single view): visible in every view and step, stays in place
when the rest of the UI changes. Base layer always: live RTA of the input (mic; optionally programme input) as soon as audio is open.
On top, context-dependent: during a run the test signal + separated drivers (D-040), in Design target/predicted, in Analyze the selected
measurement, in Verify verified vs predicted. Same axes/scaling everywhere, so the eye stays oriented; collapsible to a strip, never
fully hidden while audio is open. The dashboard (US-010) is the "large" version of the same pane.
Safety-neutral: input analysis only, no output.
**Impact:** UX (shell layout, layering, density/responsiveness), architect (live analysis runs continuously while audio is open; one pipeline for the
pane, dashboard and D-040), worker-ui (shell component), PM (AC in US-002/US-010).

## D-042: A readable SPL meter is part of the "always on" UX (addendum to D-041) (2026-12-22)

**Decision:** Owner: "A well readable SPL meter is also a part of the 'always on' ux." Next to the persistent spectrum pane (D-041), a
**large, easily readable SPL meter** is permanently visible in the shell (in every view, not only on the dashboard and not only as a small
status-bar readout): value readable from a distance, weighting/time constant visibly labelled, peak/clip state clearly visible. SPL
calibration per D-039 (relative dBFS until the REW check, unit always visible). Collapsible together with the spectrum pane, never fully hidden while audio is open.
**Impact:** UX (shell layout), worker-ui, PM (AC in US-002).

## D-043: Mic permission for the Playwright browser is granted by the owner by hand (2026-12-22)

**Context:** QE: the Playwright MCP browser has no mic permission; granting it from code (`browser_run_code`/grantPermissions) hung the tool for 30 min twice.
**Decision:** Owner: grants the permission once by hand ("Allow" in the Playwright window for http://127.0.0.1:8765) when the QE asks.
No change to the MCP config, no `browser_run_code` for permissions. Only after the owner has handed the audio back.
**Impact:** QE: ask the orchestrator when step 1 is ready; the orchestrator asks the owner.

## D-044: No audio tests until the owner is back; work continues autonomously (2026-12-22)

**Context:** Owner (night): "Audio is safe again, but people are asleep - so am I in a second. So no audio tests before tomorrow. And don't
prompt me with blocking tools, it will be a while. Make progress."
**Decision:** Until the owner's next message: **no access to audio devices** (no live sound, no silent browser step with real devices,
no getUserMedia/sinkId/enumerateDevices with permission), no REAPER reads. Sim/mock/Node/Python/browser without audio devices are allowed.
No blocking owner questions; open questions are collected in status.md ("Open Questions for the Owner") and the team works on according to
recorded decisions and sensible defaults (each documented as a decision).
**Impact:** All agents; QE: E2E only in sim mode.

## D-045: Wording fix for D-024 — `?audio=sim` instead of `?adapter=sim` (2026-12-23)

**Context:** AD (challenges.md §20): after the `?audio=live` guard (architecture §3.1) the audio mode is set exclusively via `?audio=live|sim`; no parameter = audio off.
**Decision:** In D-024, "Simulated tests (`?adapter=sim` without a real output)" means **`?audio=sim`**. Real output only with `?audio=live` after the four-part live preflight (CLAUDE.md).

## D-046: Verify on tweeter-fed inputs only in supervised mode (2026-12-23)

**Context:** AD challenges.md §29 VS-1 (high): the F-114 v1.25 tweeter-safe probe can't detect a missing tweeter HP above 1.5·HP; the only remaining guard is the "filters loaded" checkbox, which under automation is ticked by an agent. After the probe the full-band ladder could reach −35 dBFS into an unprotected tweeter at an unknown external gain.
**Decision:** Under the strict profile (the only profile, D-033), Verify (US-012) on an input whose routing reaches a driver of kind 'high' (or any driver with a confirmed HP protection limit, i.e. not full-range/sub) is **refused by the engine** with `verify-tweeter-supervised-only`. Allowed only in a later supervised product mode (not built yet; needs an owner decision). The owner's current test topology (2 full-range tops + sub) is unaffected. VS-2 (second probe below the HP to make a missing tweeter HP acoustically detectable) is handed to the AE for judgement; if adopted it can later relax this rule, only with the AD's re-review.
**Owner check:** recorded in status.md for confirmation; reversible.

**Amendment (2026-12-23, same day):** The AE (design-spec F-114, AD-agreed in challenges.md §29) rules more strictly, following D-039.4 ("Verify: build now, run with me"): under the strict/automation profile **every live Verify run is refused** with `verify-supervised-only` (replacing `verify-tweeter-supervised-only`). Verify in the simulator stays allowed. Live Verify needs a supervised mode that doesn't exist yet; how the owner's presence is established (cf. D-033, "later we build a mechanism") is an **owner decision** → status.md. VS-2 (sub-HP probe, stop-only, never pass-only) is specified for that supervised mode.

## D-047: Takes with inconclusive slip detection are "unverified" and excluded from designs by default (2026-12-23)

**Context:** engine-spec v1.30 (AE): under high noise the slip tests E-26/E-26b give no verdict and only warn `slip-detection-unreliable`, instead of a false "clock discontinuity" refusal. AD challenges.md §36: a real 1-sample slip could then enter a design unnoticed (≈ −2…−3 dB at 10 kHz, more at 20 kHz, plus crosstalk): a quality risk, not a safety risk (cut-only holds).
**Decision:** adopt the AD's minimum guard. SL-1: such a take has status "unverified" (not "good") and is excluded from designs by default; an explicit per-take "use anyway" includes it, and that choice is recorded in the DesignResult. SL-2: a design that uses such a take shows a visible issue on the variant card and in the export metadata. SL-3: the run result card proposes Redo with the cause; no auto-keep for unverified takes.
**Owners:** AE (spec wording), worker-engine (status in the measurement quality), worker-ui (take model, default exclusion, use anyway, no auto-keep, issue), worker-design (DesignResult record + issue + export meta), QE (tests of the guard, incl. a real 1-sample slip at +5 dB).

## D-048: Few measurement positions are a warning, never an error (2026-12-23)

**Context:** while specifying D-047, design-spec F-122 assumed a minimum-positions error that doesn't exist (the design accepts a single position). The orchestrator ruled out a new hard minimum; the AE proposed a visible warning instead (METHOD §4/§12: the spatial power average is the main protection against cutting position-specific peaks; cut-only alone doesn't prevent that).
**Decision:** < 3 positions per driver → warning `few-positions` ("With fewer than 3 positions the correction follows position-specific interference (comb filtering, a single room mode) that doesn't hold for the listening area."); 3–4 positions → info "5–7 positions recommended". One position remains allowed (e.g. a deliberate near-field or single-seat design). If excluding unverified takes (D-047) leaves no usable position → error `no-usable-take` with the hint.

## D-049: D-044 ends; owner approves the first live test run (2026-12-23 morning)

**Context:** the owner's next message ends D-044. Owner, 2026-12-23: "Let's do a test run if you are ready."
**Decision:** the QE runs the four-part live preflight + D-018 read-only chain check, then (with the owner present for the mic "Allow" click, D-043) the level ladder and T4-W, within D-007/D-033 (pink/multi-noise only, ≤ −35 dBFS RMS, channels 1–3). Checkpoints: after the preflight, at the mic prompt, and before the first sound (the owner confirms what plays). worker-ui freezes src edits during the run (the page serves the working tree).

**Amendment (same morning):** the QE found that the T4-W tap harness was never built (test-plan §1 requires it before T5). Owner decision: option C, then B. First a no-speaker pass (the owner mutes REAPER's BlackHole input track or switches the amp off): gate, fades, STOP, levels into BlackHole and capture timing on the real WebAudio adapter, and the watchdog is expected to abort on the silent mic. Then, after the owner unmutes, the level ladder (−50 → max −35 dBFS pink, outputs 1–3) with the owner present. Building the real T4-W tap harness (option A) stays a backlog item.

## D-050: Level ramps are gradual: at most 6 dB per 10 s (2026-12-23)

**Context:** the owner, during the first live run: "I think the ladder is a bit fast, 25dB in 10 seconds is a lot. We should give the audio engineer a chance to reach for the emergency shutdown, pick up hearing protection, etc. Best would be a gradual increase, with no more than 6db per 10s."
**Decision:** every level increase einmessen plays (the level ladder, the verify ladder, and any later level change) rises gradually, at no more than 6 dB per 10 s (0.6 dB/s), preferably as a smooth ramp rather than steps. The −50 → −35 dBFS ladder therefore takes at least 25 s of rising level. The AE specifies the exact form (ramp vs small steps, where the mic plausibility checks happen during the ramp, the abort criteria while rising); worker-engine implements it in the engine (the governor enforces the rate, not just the UI); the AD reviews; the QE tests. The live ladder over the speakers waits for this change.

**Amendment (owner, same morning):** a level that has been reached through a ramp in this session ("confirmed level": e.g. by the level ladder; the handle is at most 30 min old, same devices, routing and policy) may be started later with the normal 50 ms fade. Anything above the confirmed level ramps at ≤ 0.6 dB/s. Spec: engine-spec E-70 (v1.34, AE).

**Amendment 3 (owner, 2026-12-25, after her first live measurements):** "That slow ramp is fine for the initial level finding. It is not needed for the measurement." The ≤ 6 dB per 10 s ramp applies to the level ladder (finding the level). Once the ladder has confirmed a level, measurements, verify and the live TF start at their level with the normal fade, without the strictRamp preamble, whether or not "I'm at the rig" is ticked. Without a confirmed ladder, nothing changes. The engine caps, the confirmed-level bound, the watchdog, the gate and STOP stay.

## D-051: STOP sits top left and is always visible; the UI is responsive (2026-12-23)

**Context:** owner, during the live run: "the UI isn't responsive to resizes. It is built for exactly one size currently, and doesn't resize. Which hides the stop button in some configurations, this definitely needs to go to the top left."
**Decision:** the emergency STOP moves to the top-left corner of the app shell, fixed (position: fixed or equivalent), never scrolled, clipped, covered (drawers, dialogs, popovers, toasts) or wrapped away, at every window size, zoom level and font size, and is reachable by keyboard (Esc stays). The whole UI becomes responsive (fluid layout, sensible breakpoints, no fixed single-size layout). The UX specialist specifies the layout rules and breakpoints; worker-ui implements them, with STOP first; the QE extends stop_overlap to a size matrix (narrow/wide, short/tall, zoom 50–200 %, font 125 %) as a release gate. BUG-054 (high).

**Amendment 2 (owner, same morning):** AD §37 RA-1 adopted as engine-spec E-70a (AE): the confirmed level applies per channel set (power sum); the ladder ends with a joint ramp of all planned channels. On RA-6 the owner decided (against the AE's "no"): **unsupervised agent runs ramp from −50 before every measurement (strictRamp on)**. With the owner present, the confirmed-level start applies. Implementation rule (orchestrator): strictRamp defaults ON for every arming; the safety-check dialog gets an explicit box "I'm at the rig and can reach STOP" that turns it off for that arming only. Agents must never tick that box (CLAUDE.md rule); the QE harness asserts strictRamp is on in agent runs.

## D-052: Show readings in dB SPL (cal-file estimate until verified) (2026-12-23)

**Context:** owner: "it would be nice if we would get the readings in actual dB instead of dbFS." So far engine-spec OI-1 keeps everything in dBFS until the dBFS → dB SPL formula is verified against REW.
**Decision (orchestrator, owner away, no blocking prompt):** resolve OI-1 now. The AE pins the formula for UMIK/miniDSP cal files (Sens Factor sign, nominal sensitivity, AGain, our RMS convention). The SLM, the meters and the dock show dB SPL (with weighting, e.g. dB(A)) as the primary unit, clearly marked "≈ dB SPL (from the cal file, not yet verified)" until the REW cross-check (±0.5 dB, same UMIK, same signal; the owner starts REW's SPL meter by hand, agents only read) or a 94 dB calibrator step confirms it; then the mark goes. dBFS stays visible as the secondary unit and is what all safety limits use: the governor caps and the watchdog limits remain in dBFS, unchanged. Without a cal file, or with an unknown mic: dBFS only. Priority: after BUG-054 (STOP) and D-050 (ramp).

## D-053: One read-only REW query for the Sens Factor sign (2026-12-23)

**Context:** E-80 (D-052) leaves σ (the Sens Factor sign) provisional. REW's `GET /audio/input-cal` returns `dBFSAt94dBSPL`, which REW derived from the same cal file. test-plan §5.1 forbids REW API calls; D-007 forbids only changes.
**Decision:** a single exception, like chain_snapshot.py: `tests/live/rew_input_cal.py` (whitelisted GET /audio/input-cal only, localhost:4735, stdlib, no state change) may run exactly once, after the AD's review OK; the QE reports the JSON to the AE. Any further REW calls need a new decision.

## D-054: Tooltips go out of their way to explain every abbreviation and unit (2026-12-23)

**Context:** owner: "it is great to have tool tips for everything. But they need to go out of their way to explain everything. LAS? dbFS(A)? LCpeak?"
**Decision:** every abbreviation, unit and compound label shown anywhere in the UI (e.g. LAS, LAF, LAeq, LCpeak, dBFS, dBFS(A), dB(C), Q10, ppm, RMS, XO, LR4, HP, ETC, GD, SNR, Leq 10 s) gets a tooltip that (1) spells it out word by word ("LAS = sound Level, A-weighted, Slow time weighting"), (2) says in plain language what it measures and how to read the number (direction, typical values, what's good or bad), and (3) explains every part of a compound (e.g. dBFS(A): decibels relative to digital full scale, A-weighted). The pro tooltip leads with the expansion; the learn level explains the concept. The UX specialist audits the whole UI and writes/extends the glossary entries; worker-ui syncs and wires every occurrence (after the live run); the QE adds a coverage test: every unit/abbreviation token rendered in the UI has a glossary entry whose text contains its expansion.
**Owner OK (same day):** "REW ok": the owner approves the single read-only `GET /audio/input-cal` (D-053, AD §38 RE-1…RE-3).

**Amendment (owner, same day):** "that tool tip thing is applicable to EVERYTHING we display. 'base latency', what is it, what does it mean, how is it calculated and measured?" D-054 therefore covers every displayed label and value, not only abbreviations: each says (1) what it is, (2) what it means for the user / how to read it, (3) where the number comes from: how it is calculated or measured, or that it is reported by the browser/OS/device and not measured by einmessen, and how exact it is.

**Amendment 2 (owner, same day): the reference reader.** "Imagine you hired a smart 18 year old as your new assistant. Everything must be discoverable. No gatekeeping by jargon allowed." Every text in the product (tooltips, labels, messages, errors, warnings, dialogs, guides, export READMEs) is written so that a smart 18-year-old without an audio background can understand it and find their way: no unexplained jargon anywhere, every term reachable with one hover/click, and every state saying what to do next. The UX specialist uses this persona as the review standard for D-054 and for all future texts.

**Status (2026-12-24):** delivered from the team side in ux-spec v1.70, pending the owner's own review:
- 361 glossary entries in 12 groups, each fact-checked by the AE and behaviour-checked by worker-ui;
- zero failures in the QE's content rule;
- UI_TIPS empty and the KNOWN list empty after the v1.69 sync;
- every displayed value mapped to a tooltip (§3.9.2), with source lines (§3.9.1);
- the 12 "18-year-old gets stuck" gaps covered (§3.10).
Features not yet built are labelled "planned" in their texts. The live frame counter now shows the engine's count of whole periods in the average (worker-ui, v1.70 sync). Still open: a few values with no element or §3.9.1 row yet (Analyze plot readout, dock SPL/spectrum source lines, Sens Factor, ladder chip expiry). New texts keep following this standard.

## D-055: Owner accepts REAPER Tops +0.65 dB above the reference for this live session (2026-12-23 evening)

**Context:** in the live run, the ladder on Main L was silent at −50…−45 dBFS and jumped ~20 dB at −43 (watchdog trip, twice). The owner raised the REAPER faders: Tops D_VOL 0.04921 (+0.65 dB above the D-018 reference 0.04564), Sub 0.04869 (−0.09 dB, at the reference); everything else unchanged. The chain check correctly said NO-GO.
**Decision (owner):** "OK, accept +0.65 dB": for this live session only, Tops may be 0.65 dB above the reference. Everything else keeps the D-018 rule (nothing louder than the reference). The reference snapshot itself is not changed.

## D-056: The strict cap rises from −35 to −20 dBFS RMS per channel; the margin stays in REAPER (2026-12-23 evening)

**Context:** in the live run Main L was only ~+8 dB above the room at −35 dBFS. Owner: "I do not want to further raise the gain of the output channel, I am afraid of an accident blowing my ears or speakers. The solution is to allow you to go beyond −35dB in the tests. I'd rather have the margin in Reaper." Chosen value: −20 dBFS RMS (matches her earlier "human cap up to −20").
**Decision:** the hard-coded strict cap (D-007/D-033) becomes −20 dBFS RMS per channel (digital, sample RMS) for autonomous and supervised tests; still pink/multi-noise only, channels 1–3. Unchanged: the gradual ramp (D-050, ≤ 0.6 dB/s; −50 → −20 now takes ≥ 50 s), strictRamp for agents, the acoustic watchdog, the absolute mic limits, and the D-018 chain check (REAPER at or below the authorised reference, which keeps the acoustic margin; D-055's Tops exception expired with its session). The AE re-derives the dependent numbers (the peak cap: today min(level + 14.1, −12) dBFS would block −20 pink; the crest/peak rules, the ladder targets, the watchdog expectations); the AD reviews; worker-engine changes the policy constant and its tests; worker-ui updates the texts; the QE updates CLAUDE.md-referenced checks and tests. Supersedes the −35 figure in D-007, D-033, CLAUDE.md and the team config.

**Amendment (orchestrator, same evening; AD challenges.md §43):** adopted as binding for D-056: (CC20-1) the read-only REAPER chain check runs immediately before every program with a target above −35 dBFS (ladder, run, live TF, preview); a GO is valid for at most ~60 s, otherwise no start; (CC20-2) the absolute mic limits (peak −10 / RMS −25 dBFS at the mic) stay unchanged and are now the binding acoustic limit; (CC20-3) the ladder climbs only as high as needed for the AE's margin above the room, not automatically to −20; (CC20-4) the joint-step sum is per output, not compared with the per-channel cap, and the RA-7 start floor stays; (CC20-5) the owner-unlock ceiling is raised to −20 dBFS as well (never above the strict cap), so the two don't contradict; (CC20-6) the peak rule keeps its crest-relative part, and the absolute peak ceiling rises only as far as the stimulus needs (~−5.5 dBFS), not to 0 dBFS.
**Amendment 2 (orchestrator, same evening; AD §45 CC20-5):** instead of raising its ceiling, the level part of the owner-unlock file is removed: no file can raise any level limit; the strict profile (cap −20 dBFS RMS) is the only level authority, consistent with the owner's D-033 ("hardcode the limit for now; later we build a mechanism", US-009). The preflight still requires local/safety-unlock.json to be absent. AD §45 E90-1 (a per-program peak expectation in the gate) and E90-2 (align stale −35 values in the A0/A1 tables and QE checks) are adopted.

## D-057: New approved REAPER reference = the current REAPER state (2026-12-23 evening)

**Context:** under D-056/CC20-1 and AD §46 only an exact match to the approved D-018/D-028 reference counts as a chain-check GO above −35 dBFS ("quieter" no longer suffices, because a changed track chunk can hide automation). The current REAPER state differs from the 2026-12-22 22:10 reference (Tops +0.65 dB, Sub −0.09 dB, Main Mix −43.6 dB; tracks 6/7 as the reference).
**Decision (owner):** "Yes, current state": the QE takes a new read-only snapshot of REAPER exactly as it is now, which becomes the approved reference. The old reference file is kept for history, not deleted. The reference fingerprint constant in the engine's safety policy (architecture §3.1) is updated to the new snapshot's hash in the same change, reviewed by the AD. Thermal context (AE, rig-facts-from-mugge.md): at this state −20 dBFS pink gives ≈ 0.6 W into the tops (rated 7 W).

**Executed (2026-12-24, owner at the rig):** an earlier attempt was refused because REAPER's transport was running; the owner stopped it. The QE took the read-only reference snapshot; routing one-to-one per output, no enabled FX on einmessen's paths, the per-output chain gains measured (the values are the owner's rig data and live in local profile data, BUG-079). The owner confirmed this state as the reference, her amplifier settings as unchanged, and other audio apps as silent during measurements.

Owner, after the session: her amplifier gain knobs had been below full all along, so the real chain gain is lower than the constant assumes (the safe direction).

Next: the QE writes the approval note (which changes the file, so the sha is recomputed afterwards). worker-engine then sets chainReferenceSha + chainReferenceGainDbByOut together; the AD reviews; the CM commits.

## D-058: The owner-unlock path is removed entirely; Pe_max and the tops HP are engine-held (2026-12-23 evening)

**Context:** AD challenges.md §47. SAFE-1 (high): even without its level part (D-056 amendment 2), the unlock file could still widen the allowed output labels/channels, i.e. allow the USBStreamer directly; with the new rig facts, −20 dBFS straight onto the interface ≈ 270 W into 7 W tops. SAFE-2/SAFE-3 follow from rig-facts-from-mugge.md.
**Decision (orchestrator, in line with D-033 "hardcode for now"):** (1) the owner-unlock path is **removed entirely**: no file, setting or URL can change any part of the strict policy (labels, channels, counts, levels, signal types). The preflight keeps requiring local/safety-unlock.json to be absent, and the engine ignores it if present (with a visible warning). A future product mechanism is US-009, and needs its own owner decision. (2) SAFE-2: per-driver Pe_max/sensitivity are engine-held topology data with a confirmed flag (like protectionHpHz); the governor applies min(cap, the per-driver limit at the attested gain); unconfirmed values don't count. (3) SAFE-3 (before the next live run): the armed topology carries protectionHpHz 100 Hz (AE engine-spec v1.50; the owner: "the tops only really make sense above 200"), confirmed, on the owner's tops; a live-preflight item reads governor.requiredHpByOutput() and requires ≥ 100 Hz on outputs 1/2, otherwise no sound. The chain-gain-changed reference is engine-held/approved; missing means "not evaluable", never "passed".

## D-059: Live telemetry log, so agents can read every number without the owner's screen time (2026-12-24)

**Context:** live session 2026-12-24.
- **What happened:** three ladder stops on Main L (sudden-onset ×2, ladder-nonlinear).
- **What was missing:** diagnosis depended on the owner reading the meters (LAS rising while the ladder's dBFS RMS bar didn't).
- **Owner:** "Can you maybe add a bit of telemetry so you can see all the numbers yourself? I don't have much screen time today and need to use it efficiently."

**Decision:**
- **What the engine emits:** read-only telemetry, sampled ≈ 4×/s while audio is open.
  - The output level and program per out, the attestation source/age and the ladder phase/step/verdicts.
  - The mic levels: RMS unweighted, A-weighted (LAS) and C-peak, the in-band coherent level and the detected delay, plus peak and room noise.
  - The watchdog's expected vs measured levels and margins, and the gate state.
  - Every stop with its code and details.
- **Where it goes:** the UI posts it in small batches only to the local test server: `tests/serve.py` POST /telemetry, appended as JSONL under `tests/live/out/`, which is git-ignored. Agents read that file.
- **What it may not do:**
  - Telemetry can never influence output, arming or any safety decision.
  - It is never sent anywhere but the page's own origin on localhost.
  - It is off unless the page was served by tests/serve.py (the endpoint answers).
- **Built and reviewed:** worker-engine (event source), worker-ui (batched post), the QE (endpoint + a summary script), the AD review. Done between live sessions (D-024), and live runs wait for it.

## D-060: The ladder must work when its start is below the room noise (2026-12-24)

**Context:** live 2026-12-24, three Main L stops (sudden-onset ×2, ladder-nonlinear) with the speaker below or near the room noise at the mic (3 m, amp at half; that is normal for many rigs). The AD settled that room-noise swings were judged as onsets and nonlinearity at low SNR (§65, H1). Owner: "this stuff should work when the start of the ladder is too silent. Trying to work around bugs in einmessen by changing my test setup is very backwards."

**Owner, same day:** "audio engineers who value their hearing and their equipment will likely want to start off too silent, just to have a safety margin." So a start below audibility is the intended, normal case, not an edge case. The ladder is designed around it, and the sim's default room starts below the room noise.

**Decision:** the fix belongs in einmessen, not in the owner's setup.
- **Low SNR at the mic never produces a false stop.** While the test signal isn't yet reliably detected (coherent presence), the ladder doesn't judge onset or linearity from broadband levels. It keeps ramping under the electrical safety layer (cap, ramp, peak gate, chain attestation) and the absolute mic limits.
- **The acoustic checks start once presence is established,** and judge on the coherent in-band level.
- **"No signal" stays a real stop,** at a defined level (AE).
- **If presence is reached only near the top,** the result says so plainly ("low margin: more blocks needed").
- **Process:** the AE rules the exact thresholds (E-70c), worker-engine builds it, and the QE reproduces the live case in sim (a speaker below the room noise at −50, an idle room swinging ±10 dB at LF, a 3 m-like level) and proves no false stops while real onsets and wrong speakers are still caught. The AD reviews. A prerequisite for the next live run.

## D-061: No live REAPER reading for today's session; the owner attests the chain herself (2026-12-24)
**Context:** after a reference re-take of the owner's chain (her fingerprint and gains are local profile data, not in the engine), REAPER reading during the session had become slow enough to fail runs above −35 dBFS, and the exact-match rule had already blocked runs over hand-set faders (BUG-076).
**Decision (owner, verbatim):** "I think we just drop the silly 'reading reaper live' thing."
**For her sessions:** no REAPER reading at all. Above −35 dBFS the owner attests the chain herself ("I have just checked the amplifier chain"; agents never click it). SAFE-2 uses the approved reference gain constants (BUG-079: to move into local profile data). Still active: the cap, the ramp, the peak gate, SAFE-2, the acoustic watchdog, the ladder (presence, identity, linearity) and the absolute mic limits.
**Resolved (owner, 2026-12-25):** "I don't want the watch mode for reaper." No REAPER watching in the product. Only a one-off read-only check before an agent run plays remains (agent harness, never during her sessions).

## D-062: einmessen must work in a normal, noisy room (2026-12-24)
**Context:** the live ladder of 14:11–14:14 UTC false-stopped on Main L at −32.3 dBFS. A room transient (broadband +24 dB, the coherent level flat) tripped watchdog rule (c), which step 1 of E-70e had deliberately left unchanged.
**Decision (owner, verbatim):** "If you're building something that only works in an absolutely quiet room, you are building the wrong thing."
**Principle:**
- **Room noise never stops anything.** Uncorrelated room noise (doors, voices, traffic, HVAC, bumps) never stops a ladder or a measurement and never fails a channel. It may only lower the result's grade, cost averaging time, or make einmessen re-take the affected blocks.
- **Only correlated evidence stops.** Acoustic stops are triggered only by evidence correlated with einmessen's own stimulus, plus the fixed absolute mic limit as a last resort, set far above normal room events.
- **Applies everywhere:** the ladder, the watchdog, measurement validity, verify and the live TF.
**Process:** the AE audits every acoustic rule against this principle (keep, convert to coherent, or demote to grade/info). worker-engine builds, the QE proves it in sim with room bursts and swings, and the AD reviews. Today's rerun needs at least EE-1 (watchdog (c) in the ladder) and BUG-075 (watchdog (c) in the measurement).
**Related:** D-060 (the ladder below the room noise), fix-the-tool-not-the-setup.

## D-063: Levels in actual loudness (dB SPL), not dBFS (2026-12-24, direction; design pending)
**Decision (owner, verbatim):** "I think things would be much more sane if you started using actual loudness instead of dBFS."
**Direction:**
- **What the user sees and sets:** the level and the ladder target become acoustic loudness at the mic in dB SPL, from the calibrated measurement mic (e.g. "measure at 75 dB SPL; room 42 dB(A)").
- **What the ladder does:** it ramps until the target loudness at the mic is reached (or the safe maximum), not to a dBFS number.
- **What stays in dBFS/W, underneath:** the electrical protection (cap, per-driver power limit, ramp, peak gate). Loudness at the mic depends on mic position and can't replace it, but it drives the target and the display. dBFS is shown only as secondary information.
**Process:** the architect drafts the design with the AE and the UX (mic calibration source, weighting, the watchdog and mic limits in dB SPL, UI texts, migration). The owner reviews it. Not on the path of the 2026-12-24 rerun.
**Owner answers (2026-12-24, verbatim):** "Setting the measurement SPL should be supported, 75dB is the target SPL for my living room, a stadium might work completely differently. And uncalibrated measurement can be supported, it's not desirable though. A good feature to have would be to calibrate a microphone against an already calibrated: both mics go to the same location, a measurement is taken through both, and a calibration computed."
- **Target SPL:** user-settable. 75 dB SPL is the living-room default, and other venues need other targets.
- **Uncalibrated mode:** supported but discouraged.
- **New feature:** calibrate a mic against an already calibrated reference mic at the same position (architect + AE draft).

## D-064: Every safety block can be overridden by the operator ("I understand and accept the risk") (2026-12-24, principle; design pending)
**Decision (owner, verbatim):** "This is supposed to be a tool for audio engineers. Every time safety prevents something, there should be the possibility to say 'I understand and accept the risk', with ample visual indication to the override being active. Nothing worse than a tool trying to be smarter than you under pressure when the show starts in ten minutes."
**Principle:**
- **Every refusal or stop rule offers an override:** this covers every safety refusal and every acoustic or electrical stop rule. The operator can override it explicitly, after a plain-words statement of what is being overridden and what the risk is.
- **The override is impossible to miss:** while active, it is shown persistently and conspicuously (e.g. a coloured frame, a banner, the window title, the output band), and recorded in the result and the telemetry.
- **Scope:** per rule and per session. It ends at reload or at a session change, and is never remembered silently.
- **Agents never override:** the same rule as for the at-rig, attestation and safety statements (CLAUDE.md).
**Process:** the architect designs the override mechanism with the UX (texts, visuals) and the AD (which rules, how scoped, how logged). The AD may name specific risks for the owner to decide on, but the principle stands. Not on the path of today's rerun.

## D-065: The default setup is no speaker setup: pure room correction of a black-box PA (2026-12-24)
**Decision (owner, verbatim):** "Default setup is no speaker setup - pure room correction on a black box PA."
**Consequences:**
- **Without a speaker topology,** einmessen does not refuse ('topology-required' is replaced). Each output channel is treated as one black-box full-range channel: measured, corrected cut-only for the room, with no crossover, sub-alignment or driver-protection assumptions beyond what the measurement shows.
- **Correction bands** come from the measured response of each channel (F-81c on an open edge), never from presets.
- **A speaker topology is optional extra knowledge** (crossover, sub alignment, per-driver protection) that enables more, never a prerequisite.
- **Safety still applies to black-box outputs:** cap, ramp, ladder, watchdog. Without protection data only the cap applies (SAFE-2 refuses nothing that it doesn't know).
**Process:** the architect, AE and worker-design adapt BUG-081 (no 'topology-required' refusal; a black-box default), worker-ui adapts the Setup flow (topology optional, off by default), and the UX texts follow.
**Addendum (owner, same day), the black-box cap:** the AD (§92) required a cap of ≤ −35 dBFS for outputs without a speaker description (BB-1) plus an HF-only ladder check (BB-2, E-97). Asked whether to keep the cap, the owner answered: "Can I defer to the decision that EVERYTHING needs to be overridable?" So BB-1 and BB-2 are the default, and both are overridable per D-064 (arch §16.2: 'black-box-cap' raise-to ≤ −20 dBFS, beyond only with the level-cap override). The per-output "full-range" confirmation is not built. Stories: US-025, US-018.

## D-066: Published on GitHub Pages, self-contained and usable offline (2026-12-25)
**Owner:** "Can we build a gh action that build the SPA and publishes it on github?"; "can't we bake everything in, instead of depending on a third party CDN?"; "Checksums and build time downloads are fine. Just want to make sure the result works offline."; service worker: "Yes, approved."
- **Publishing:** a GitHub Actions workflow tests (static, unit, sim) and publishes main to https://ela2342.github.io/einmessen/. Pages is enabled with source = GitHub Actions (owner, 2026-12-25).
- **No third party at runtime:** Pyodide and its packages are baked into the published site. The build downloads them and verifies them against SHA-256 checksums committed to the repo; any mismatch fails the deploy. The runtime jsdelivr fallback is removed. Pyodide's (MPL-2.0) and numpy's (BSD-3-Clause) licences are published with it.
- **Offline:** a service worker precaches the whole built site, versioned by commit. It activates only once every einmessen tab is closed, never mid-session. It only exists on the built site and never registers under tests/serve.py (:8765, :8790, test servers).
- **Unchanged:** real audio still needs an explicit `?audio=live`; all protection stays in the engine.

## D-067: No review log in the repo; the AD reports to the authors (2026-12-25)
**Owner:** asked "Why is the devil's advocate editing files in the repo?"; offered (A) the AD reports only to the authors and the log leaves the repo, or (B) keep docs/challenges.md as the AD's file: "A is fine."
- The AD sends each finding and verdict as a message to the author (and the CM), naming the commit hash. The author records what matters in the document that owns it (spec, architecture, defects).
- docs/challenges.md is removed once the rules it holds that are still in force (cited as "AD §N" across docs, CLAUDE.md and code comments) have moved into their owning documents. The architect does that after BUG-102 has landed; lane/ad is not merged.
- The AD's role is unchanged: it reviews the final merge-ready hash of safety-touching lanes, and its OK is the CM's gate for those.

## D-068: Device choice is universal; the BlackHole/16-channel lock is removed (2026-12-25, reverses D-026)
**Owner:** "The software also seems to not allow me to choose any output but blackhole, which violates the 'no dependency on my setup' rule." The architect found the built-in STRICT_POLICY hard-coding her rig as the only allowed output (safety-policy.js: the outputLabelPatterns '^BlackHole 16ch…', requiredMaxChannelCount 16, channels [0,1,2], sampleRates [48000], the mic deny pattern '^BlackHole'), plus her chain constants (reference fingerprint, per-output gains) applied to any device (BUG-079).
- **Product:** any output device and any channel the device reports can be chosen; sample rates 44.1/48/96 kHz. The checks that don't depend on a rig stay: an explicit device choice, and the opened sinkId equals the chosen one. The OS default device may be chosen like any other (owner, 2026-12-25: blocked choosing her MacBook speakers "because it is the default"); D-011's intent was "no silent fallback", not "never the default".
- **Unknown devices stay safe by the existing design:** unknown chain gain ⇒ the SG-6 path (start ≤ −50 dBFS, the ladder measures first), the −35 dBFS black-box cap (BB-1), strictRamp, the acoustic watchdog and the audio-thread gate.
- **Her chain constants leave the code.** They live in her local profile data and apply only when the opened device matches the outputKey stored with them; otherwise the "unknown" path applies.
- **Agent safety on her rig, outside the product:** agents make no real sound on her rig at all (sim or loopback only, CLAUDE.md). If real-sound agent runs are ever re-enabled with her approval, they get pinned to her approved route (BlackHole through REAPER's attenuation, never a direct interface output) by the QE harness and her local profile, never by product code.
- Owner of the change: worker-engine (policy and adapters), after lane/engine-fix lands; worker-ui for texts; the QE for tests and the agent-run pin; the AD reviews. Defect: BUG-112.

**Amendment (owner, 2026-12-25 evening: "Exactly. Drop that file."):** there is no `local/output-profiles.json`. An output's chain gain (how much mixer and amplifiers amplify it) is an optional per-output field in Setup → Speakers & routing, next to the power data, entered by the user and stored with the topology. SAFE-2 SG-6 is unchanged: confirmed power data plus a chain gain gives the dBFS limit; confirmed power data without one is refused. No range checks, confirmations or displays around the entered value (owner-agreements: she is the operator). Agents never fill the field (CLAUDE.md). The file was a detour of the team lead's: the old rule that agents may not enter a chain gain had been turned into "nobody can enter one in the app" (L-P23).

## D-069: Two Z variants, IEC by default (2026-12-25)
**Context:** BUG-106. Live on her rig, einmessen's dB(Z) read about 5 dB below REW's. The comparison rig showed it is a
definition difference: IEC Z ends at 10 Hz, while REW's Z with its high-pass off counts infrasound down to about 2 Hz
(fitted: full cal plus a first-order high-pass at ≈ 2 Hz). dB(A) agreed with an independent IEC reference.
**Decision (owner, 2026-12-25):** "A way to switch between IEC and REW would probably help. IEC is the default, of
course." einmessen offers two Z variants: IEC Z (10 Hz–20 kHz, the default) and a REW-compatible wide-band Z. Every
reading and export names its variant. A and C stay IEC. Built as US-031 (AE spec E-61d, worker-design engine,
the UX texts, worker-ui UI); not on the critical path to her measurement build. BUG-106 closes with it.

## D-070: Continuous multi-output measurement, next to the Hadamard blocks (2026-12-25)

**Context:** the owner, after her first live measurements: "when I suggested the multiple speakers at the same time
measurement, and the convolution with a known signal to isolate the speakers, I had a continuous model in mind, not a
block based model. You built something else." D-006 credited her idea (decorrelated noise per speaker) but turned it into
periodic Hadamard blocks. They update only once per cycle: an interim result about every 11 s, level curve only. She also
asked "Why not with a 60Hz refresh rate?" and pointed to a dual-FFT analyser's live coherence view. The comb proposal
(one share of the frequency bins per speaker) was rejected: every speaker must play full-band, so the crossover overlap
is excited as in real use.
**Decision (owner, going to bed):** "Whenever AE comes back, build the recommendation." The AE picks the method from
measured simulations of (a) sliding Hadamard, (b) non-repeating noise per speaker solved by exact least squares against
the known signals, and (c) circularly time-shifted copies of one periodic sequence. The criteria are separation,
reaction time, CPU, clock drift and distortion, and the sims are committed as evidence. All speakers play full-band at the
same time. The take runs until she stops it. Each output's TF and coherence update live (the view draws at display rate).
There are no new stops, warnings or thresholds, and the safety layers are unchanged.
**Both methods side by side (team lead, 2026-12-26):** the continuous path (plan.method 'cont') is built next to the
Hadamard blocks (plan.method 'hadamard'; an absent method means 'hadamard'). Both stay working until the continuous path
has worked live for her; the Hadamard path is removed only then, and only with her yes (engine-spec v1.140 §14,
architecture §3.3a). The method chosen from the AE's comparison is (c), shifted copies of one sequence.
**Impact:** the AE (engine-spec §14, the continuous method next to the Hadamard method of D-006), worker-engine (the estimator in the
engine worker, after the hotfix and engine-bb/095), worker-ui (the live view, UX design), the QE (rehearsal of a
stop-ended take). Story US-032.

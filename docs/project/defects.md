# Defects

Format: see `~/mobile/gabriela-bogk/team-protocol/project-state/format.md` (BUG-NNN, severity critical/high/medium/low).
Critical and high defects block DoD.


## BUG-001: SP-1: safety policy can be widened without local/ (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-1)
**Owner:** worker-engine

**Description:** `governor.policy` is writable and `createSafetyPolicy()` is exported, so any module or console code can set a policy with arbitrary device and channels (e.g. directly to the audio interface, bypassing the DAW's gain staging), contradicting D-011/D-014. Demanded: do not export `createSafetyPolicy` to the browser (Node-only factory), private `#policy` with getter only and a frozen instance, adapter remembers the policy at `open()` and refuses `play()` on mismatch, plus a test. Residual risk (hand-written console code can create its own AudioContext) to be documented; during live tests `browser_evaluate` is read-only.

**Root cause:** see challenges.md section 12 SP-1.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count).

## BUG-002: SP-2: 'only pink noise' is only a label (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-2)
**Owner:** worker-engine

**Description:** `check()` trusts `program.signalType`. Any buffer with RMS <= -35 dBFS and peak <= -12 dBFS plays (sine, click train, burst, DC), which D-007 forbids. Demanded: provenance check in the governor (regenerate the expected buffer from seed/level/plan and require bit-identical periods up to the sign pattern), or the governor builds the buffers itself.

**Root cause:** see challenges.md section 12 SP-2.

**AE ruling (challenges.md section 12):** provenance by regeneration from the plan (bit-identical / SHA-256) is accepted; the RMS is measured by the governor over the plan's periods (maximum over complete periods L; a buffer shorter than L is measured whole, without fades). AD condition applies for the re-review.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count).

## BUG-003: SP-3: fade and window parameters are caller-supplied and unchecked (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-3)
**Owner:** worker-engine

**Description:** `program.fade`, `program.playFrames` and `program.periodSamples` are taken unchecked: no fade-in is possible (step at full level), and the RMS window can be made to hide a loud part. `buildPlan` allows `tFadeS` down to 1 sample. Demanded: governor enforces fadeFrames = round(0.05*fs), fadeInEndFrame, fadeOutStartFrame, playFrames === buffer.length, duration <= maxDurationS, RMS over a fixed 65536-sample sliding window (hop <= 16384), and `buildPlan` tFadeS === 0.05.

**Root cause:** see challenges.md section 12 SP-3.

**AE ruling (challenges.md section 12):** fixed 50 ms fade accepted.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count).

## BUG-004: SP-4: peak limit not relative to the declared level (crest rule) (2026-12-22)

**Severity:** medium
**Status:** verified
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-4)
**Owner:** worker-engine

**Description:** The peak limit of -12 dBFS is 23 dB above the cap and allows bursts. Demanded: additionally peak <= declared level + 14.0 + 0.1 dB (crest rule), keeping -12 dBFS as the absolute ceiling.

**Root cause:** see challenges.md section 12 SP-4.

**AE ruling (challenges.md section 12):** peak <= min(level + 14.1 dB, -12 dBFS) accepted.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count).

## BUG-005: SP-5: output device match too broad (the exact virtual-device label is required) (2026-12-22)

**Severity:** medium
**Status:** verified
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-5)
**Owner:** worker-engine

**Description:** The pattern `'^<virtual-device-prefix>'` also matches '<other virtual device>' and user-named aggregate/multi-output devices that could route directly into the interface. Demanded: a strict policy matching the exact virtual-device label (D-007).

**Root cause:** see challenges.md section 12 SP-5.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count).

## BUG-006: SP-6: raw-input check accepts undefined for EC/NS/AGC (2026-12-22)

**Severity:** low
**Status:** verified (Node); browser part in T4-W
**Found in:** `src/engine/io/*` (`rawInputOk`)
**Affects:** US-001 (E-16)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-6)
**Owner:** worker-engine

**Description:** `rawInputOk` accepts `undefined` for echoCancellation/noiseSuppression/autoGainControl (`!== true`), but E-16 demands `false`. Chrome reports the fields, so in practice it is fine. Required: strict comparison, each of the three must be exactly `=== false`.

**Root cause:** loose comparison.

**Fix:** worker-engine, commit d0f2d1b.

**Verified:** AD re-review "SP-1..SP-6 fixed and checked" (challenges.md section 15). QE Q-POLICY tests `tests/sim/safety-attacks.test.js` + `tests/sim/safety-live-page.test.js` (green; SP-1 setter/test-only/forged policy, SP-2 provenance/sine/single-sample, SP-3 fades/playFrames/periodSamples, D-026 labels/channel count). Verified in Node; the browser part is covered by T4-W (live path, blocked by D-044).

## BUG-007: pinkProgram 1 s (Identify) refused by the governor (2026-12-22)

**Severity:** medium
**Status:** verified
**Found in:** `src/engine/io/*` (governor RMS check) / `pinkProgram`
**Affects:** US-001, US-002 (the Identify function)
**Found by:** team-lead (repro `/tmp/einm-gen/t.mjs`)
**Owner:** worker-engine

**Description:** `pinkProgram` with a 1 s duration (Identify) is refused by the governor with "level-above-cap ... RMS -44.942 > declared -45", because the RMS of the 1 s excerpt differs from the RMS of the period. The refusal is fail-safe (nothing plays), but it blocks Identify.

**Root cause:** the declared level refers to the period RMS, while the governor measures the excerpt RMS. Not yet fixed; fix has to keep the governor strict (see BUG-002 AE ruling on the RMS window).

**Fix:** worker-engine, commit 7f588cf.

**Verified:** AD section 18: "BUG-007 fix plausible"; worker-engine unit test (Identify out 1-3, -35...-50 dBFS, 0.5-1.3 s, within 0.001 dB) green; QE E2E: Identify is used in the sim flow without a refusal (passes 4/5).

## BUG-008: Sim adapter intermittently reports capture-gap at default speed (2026-12-22)

**Severity:** medium
**Status:** verified
**Found in:** sim adapter (`src/engine/io/*`), inline client
**Affects:** US-001, US-002; QE E2E
**Found by:** team-lead report (QE/worker-ui E2E)
**Owner:** worker-engine

**Description:** At the default speed 50x the sim adapter intermittently fails with `capture-gap` ("capture gap at frame ... (stopped)") on a busy page when the inline client is used; the worker client passes. Workaround: the UI uses speed 1 (`?simspeed=` for E2E).

**Root cause:** not yet understood.

**Fix:** worker-engine, in `src/engine/io/sim.js`, plus their unit test "BUG-013/BUG-008".

**Verified:** quality-engineer, sim E2E pass 5 (2026-12-23 00:11-00:14, 127.0.0.1:8766), `tests/reports/e2e-sim-2026-12-22.md`. 8/8 measurements in a row at the default 50x with no capture-gap.

## BUG-009: Console 404 for local/safety-unlock.json on every load (2026-12-22)

**Severity:** low
**Status:** verified
**Found in:** `loadSafetyPolicy`
**Affects:** QE console checks (U-LOAD), standalone
**Found by:** team-lead report
**Owner:** worker-engine / QE

**Description:** `loadSafetyPolicy` logs a console 404 for `local/safety-unlock.json` on every load when no unlock file exists. This is expected behaviour but adds noise to console-cleanliness checks. Fix: probe differently or whitelist the request in the checks.

**Root cause:** the missing optional file is fetched directly.

**Fix:** worker-engine / QE: the E2E tolerates exactly the expected 404 of the optional unlock file (`SAFETY_UNLOCK_PATH`).

**Verified:** QE `tests/e2e/main_flow.py` tolerates exactly the `SAFETY_UNLOCK_PATH` 404 and fails on every other console error; green 22/22.

## BUG-010: Controls without tooltips in the Design and Analyze views (U-TIP) (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/ui/views/design.js` (inspector), `src/ui/views/analyze.js`
**Affects:** US-002 (AC "tooltips on every control and every technical term", D-038)
**Found by:** quality-engineer, E2E sim pass 2026-12-22 23:3x (report `tests/reports/e2e-sim-2026-12-22.md`)

**Description:** On `index.html?audio=sim`, a sweep of all visible interactive elements (button, input, select, a[href], role=button/slider/tab, focusable tabindex) checked for `data-tip` on the element or an ancestor, `aria-describedby`, or `title`. Expected: 0 misses per view. Actual: Setup 0, Measure 0, Export 0. Analyze: the focusable plot container `analyze-plot`. Design: the 7 inspector section toggles "Target", "Averaging", "Correction", "Crossover", "Sub", "LF phase correction", "Filter", plus the "Latency budget" input.

**Repro:** create a session, open audio (sim), confirm the safety check, measure 3 positions, then "Design without calibration"; open each view and run the sweep.

**Root cause:** (not yet analysed; QE expects a small fix.)

**Fix:** (worker-ui; details in the QE report)

**Verified:** quality-engineer, E2E sim pass 4 (2026-12-23 00:0x), `tests/reports/e2e-sim-2026-12-22.md`. Tooltip sweep on all five views finds 0 controls without a tooltip.

## BUG-011: Analyze view ignores a mic calibration loaded after measuring (A21 / D-016) (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/ui/views/analyze.js`, `src/ui/analyze/compute.js` (cal lookup)
**Affects:** US-002 (Analyze view), US-003 AC "mic calibration applied", A21 (architecture v1.0.1)
**Found by:** quality-engineer, E2E sim pass 2 (`tests/reports/e2e-sim-2026-12-22.md`)
**Owner:** worker-ui

**Description:** Breaks A21 (+3 dB cal moves the design curves, Analyze plot and Design plot by exactly -3.000 dB; Analyze average vs Design measured <= 0.01 dB) and D-016/D-019. In sim mode: P1-P3 measured without a cal, then `tests/fixtures/cal_plus3.txt` (constant +3.000 dB) loaded in Setup; the status bar shows "Cal ok". Expected: every view's measured magnitude moves by -3.0 dB. Actual: the Design view moves by exactly -3.0 dB (L/R/Sub at 158 Hz, 1.26 kHz, 7.05 kHz); the Analyze view is unchanged (e.g. L avg 2.6 dB at 158 Hz before and after) and still shows "uncalibrated". The user sees the uncalibrated response next to the calibrated design.

**Root cause:** (to be confirmed by worker-ui) likely Analyze resolves the cal per measurement (`records[].uncalibrated = !cal`, set at measurement time) instead of using the session's current calibration, as the D-016 view model requires.

**Fix:** (worker-ui; details in the QE report)

**Verified:** quality-engineer, E2E sim pass 4 (2026-12-23 00:0x), `tests/reports/e2e-sim-2026-12-22.md`. With a +3 dB cal loaded after measuring, Analyze and Design both move by exactly -3.00000 dB at 9 points (full-precision readout); Analyze no longer says "uncalibrated".

## BUG-012: analyse() rejects the whole measurement ('arrival-spread') when one channel is silent (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** `src/engine/analysis.js` (E-21 arrival-spread check)
**Affects:** US-001 (AC "simulation tests with known truth pass"); engine-spec section 8.2 S6, live acceptance A6
**Found by:** quality-engineer, `tests/sim/engine-acceptance.test.js` "S6" (currently a node:test `todo` referencing this defect)
**Owner:** worker-engine

**Description:** engine-spec section 8.2 S6 requires a silent channel to be analysed normally (verdict "no signal", band-mean SNR 0 +/- 1.5 dB) with the other channels unchanged; live acceptance A6 relies on exactly this. Actual: `analyse()` throws AnalysisError 'arrival-spread' ("channel arrivals differ by more than 0.5 s") because the noise-only channel's onset lands at a random place.

**Repro:** `buildPlan` with 3 channels (L/R/Sub). Simulator: ch 0 = delta(480)*1.0, ch 1 plays nothing, ch 2 = delta(641.76)*1.5, white noise -30 dB re mic RMS (seed 5), no drift. Call `analyse(recording, plan)`. Expected: a result with ch 1 graded not-good and SNR about 0 dB.

**Root cause:** (QE hypothesis, to be confirmed) the arrival-spread check also includes channels whose level/validity check failed (driftValid false / channel-low-level); they should be excluded, as the drift estimator already does.

**Note (QE, low, no defect unless the AE wants one):** a +4-sample clock slip at 9 s is rejected with 'no-valid-drift-channel' instead of 'clock-discontinuity'. The measurement is invalid either way, so it is safe, but the code differs from S11a's.

**Fix:** (worker-engine; details in the QE report)

**Verified:** quality-engineer, E2E sim pass 4 (2026-12-23 00:0x), `tests/reports/e2e-sim-2026-12-22.md`. `tests/sim` S6 passes and the `todo` is removed.

## BUG-013: After a level check is stopped with Esc, every following measurement fails with capture-gap until reload (2026-12-22)

**Severity:** high
**Status:** verified
**Found in:** sim adapter / capture path (`src/engine/io/sim.js`, capture assembler) or the measure service (`src/ui/services/measure.js`); owner to be decided
**Affects:** US-001, US-002 (the Setup to Measure flow is unusable after a normal Esc stop)
**Found by:** quality-engineer, E2E sim pass 3, 2026-12-22 23:5x, on `http://127.0.0.1:8766/index.html?audio=sim&simspeed=10` (report `tests/reports/e2e-sim-2026-12-22.md`)
**Related:** BUG-008 (same symptom, different trigger; this one is deterministic)

**Description:** After "Level check R" is stopped with Esc, every following measurement fails with "Measurement P4 failed: E-17: gap or overlap in the capture stream (run aborted) - capture gap at frame 67657920 (stopped)"; the frame counter keeps growing (e.g. 76753440) on each retry. 8 of 8 attempts in one session and 2 of 2 in a second failed; a page reload is the only way out. The output stopped in 52 ms as it should. Measurements before the level check work. Unknown whether the real WebAudio adapter is affected (cannot be tested while D-044 holds).

**Repro:** new session, open audio, safety check, measure P1-P3 (all work). Setup, "Level check R", press Esc after about 0.5 s. Then measure P4. Expected: a normal measurement.

**Root cause:** not yet analysed.

**Fix:** worker-engine, in `src/engine/io/sim.js`, plus their unit test "BUG-013/BUG-008".

**Verified:** quality-engineer, sim E2E pass 5 (2026-12-23 00:11-00:14, 127.0.0.1:8766), `tests/reports/e2e-sim-2026-12-22.md`. After an Esc-stopped level check (stop in 50-53 ms): 4/4 measurements ok at speed 10 and 2/2 ok at 50x; before the fix 0/10.

## BUG-014: Analyze spatial average and Design "measured before" differ by up to 0.077 dB below 2 kHz (A21: <= 0.01 dB) (2026-12-23)

**Severity:** high (per the definitions, architecture acceptance criterion A21 v1.0.1); may need a spec decision instead of a code fix
**Status:** verified (resolved, spec clarification)
**Found in:** `src/ui/views/analyze.js` / `src/ui/analyze/compute.js` vs `src/design` (`curves.measured`)
**Affects:** US-002, US-003, A21
**Found by:** quality-engineer, E2E sim pass 4

**Description:** Same 3 sim positions, both views on "Var" smoothing, read via `data-readout-precise`:

| Freq | L | R | Sub |
|---|---|---|---|
| 158 Hz | 0.029 | 0.077 | 0.075 dB |
| 1.26 kHz | 0.008 | 0.003 | 0.032 dB |
| 7.05 kHz | 0.001 | 0.0003 | 0.0015 dB |

**Root cause:** (QE hypothesis) different processing: the design windows the IR (-20...+500 ms) on a 2^18 grid, while Analyze uses the engine's averaged H over the full 65,536-sample period. Decision owner: architect/AE (is 0.01 dB the right bound, or must Analyze replicate the design's IR window?); then worker-ui or worker-design.

**AE ruling (confirmed by the architect, architecture section 3.3 / A21 section 7, 2026-12-23):** a spec clarification, not a computation defect. The two curves are legitimately different (Analyze = full period, Design = after the IR window). A21 is reworded: the calibration shift per view stays exact; the cross-view comparison is like-for-like only (<= 0.01 dB); full vs windowed is informational (<= 0.1 dB).

**Close condition:** the QE's like-for-like test passes (this proves the cause) and worker-ui has unambiguous labels in the views (full period vs IR-windowed). The like-for-like test is test-only in `tests/py/validation` (QE), with no new product code.

**Verified:** quality-engineer, 2026-12-23: an independently computed IR-windowed average of the same positions matches the Design `curves.measured` within 0.00001 dB (limit 0.01 dB); `tests/py/validation/test_bug014_like_for_like.py`, part of `node tests/run.js all`, currently green. The Analyze full-period difference is informational, as ruled. Still to confirm: worker-ui's unambiguous labels (full period vs IR-windowed), part of the close condition; the QE did not report them.

## BUG-015: Interim deltaDb is NaN at blocks >= 2 (D-040) (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** `src/engine/interim.js` lines 133-140 (the delta loop)
**Affects:** US-001 (D-040 interim results); the run monitor status/worst are affected
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The interim `deltaDb` is NaN at blocks >= 2, because of -Inf bins in the delta loop; the status and worst values are affected. The UI shows "Delta -" as a workaround.

**Root cause:** -Inf bins in the delta loop (per the report; not yet fixed).

**Fix:** worker-engine (commit 06021f7).

**Verified:** quality-engineer, `tests/e2e/monitor_checks.py` (run by `node tests/run.js e2e`; headless Chromium, sim mode at real-time speed, real mouse clicks, no audio device; 13/13 in two consecutive full e2e runs; `main_flow` 22/22 three times without its old BUG-022 workaround). Every block >= 2 of every driver shows a finite delta; across 139 snapshots the run monitor never shows NaN, Infinity or a dash at a block >= 2 (block 1 shows a dash by design). The code computes a real RMS over 1/6-octave bands and skips only -inf bins.

## BUG-016: Sim adapter posts capture chunks only at the end of the run (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** sim adapter (`src/engine/io/sim.js`)
**Affects:** US-001 / US-002 (D-040 run monitor cannot be seen in sim and E2E)
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The sim adapter posts capture chunks only at the end of the run, so the D-040 run monitor shows nothing progressive in sim/E2E. Expected: chunks posted progressively during the run, as the real adapter does.

**Root cause:** not yet analysed.

**Fix:** worker-engine (commit 06021f7).

**Verified:** quality-engineer, `tests/e2e/monitor_checks.py` (run by `node tests/run.js e2e`; headless Chromium, sim mode at real-time speed, real mouse clicks, no audio device; 13/13 in two consecutive full e2e runs; `main_flow` 22/22 three times without its old BUG-022 workaround). While the output is playing, the convergence cells fill in steps of 0, 3, 6, 9 of 9, not all at once at the end.

## BUG-017: Watchdog expectation (expectedMicDbfs) comes unchecked from the caller (AD WD-1) (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** `src/engine/io/` (`resolveExpectation()`, `play()` option `expectedMicDbfs`), E-14b acoustic watchdog
**Affects:** US-001 (safety); blocks live sound in addition to D-044/T4-W
**Found by:** Advocatus Diaboli, review of E-14b (`docs/challenges.md` section 21, WD-1)
**Owner:** worker-engine

**Description:** `resolveExpectation()` accepts any finite number for multinoise (`expectedMicDbfs: 0` means rule (c) can never fire); for pink, `null`/omitted switches rule (c) off. `play(..., { expectedMicDbfs })` is a public option, so the architect's ruling "only the in-memory ladder result of the current audio session" is not enforced.

**Root cause:** the expectation is a caller number whose origin the engine does not guarantee. AD demand (pattern CC-2/PV-8): (1) `runLevelLadder` creates the result only internally, frozen and registered in a module-private WeakSet, bound to an adapter session token (new per `open()`, invalid after close/reopen/device change/trip), deviceKey, sampleRate, policy identity, per-channel kind/trimDb/stimulusHpHz, plus a maximum age (AE value, e.g. 30 min); (2) `play()`/`runMeasurement()` take a `ladder` handle instead of a number and compute the expectation from the governor-regenerated plan, a copied/imported result gives `SafetyError('ladder-untrusted')`; (3) the ladder's own expectation (prev + 5) goes through an internal ladder-only path; (4) tests: a number instead of a handle is refused, a handle from another session gives `ladder-stale`, a JSON round-tripped handle gives `ladder-untrusted`.

**Fix:** worker-engine (handle-based expectation; see commit history).

**Verified:** AD re-review "resolved" (challenges.md section 22) and QE attack tests in `tests/sim/safety-attacks.test.js` (free number, copy, Proxy and stale handle refused), green.

## BUG-018: open() without inputId silently falls back to the default input; loopback input gives no acoustic protection (AD WD-2) (2026-12-23)

**Severity:** medium
**Status:** verified (Node/fake-live); browser part in T4-W
**Found in:** `src/engine/io/` (`open({ inputId })`, level ladder)
**Affects:** US-001 (safety); blocks live sound in addition to D-044/T4-W
**Found by:** Advocatus Diaboli, review of E-14b (`docs/challenges.md` section 21, WD-2)
**Owner:** worker-engine

**Description:** `open()` without `inputId` takes the default input (silent input fallback, `deviceId: undefined`). With a virtual loopback device as the input, the "mic" sees the electrical loopback: the ladder passes (exactly +5 dB per step), rule (c) is perfectly predictable, so there is no acoustic protection and the measurement is worthless.

**Root cause:** the watchdog assumes "input = acoustic mic" and nothing checks it. AD demand: (a) `inputId` required, no default input; (b) strict policy: input label differs from the output label and does not match `/^<virtual-device-prefix>/` (owner setup: UMIK-1, as policy data, D-032); (c) ladder plausibility: ambient is not digital zero (`ambientMs > 0`) and above a minimum floor (AE value), otherwise `ladder-no-acoustic-input`.

**Fix:** worker-engine (see commit history).

**Verified:** AD re-review "resolved" (challenges.md section 22) and worker-engine's fake-live test `audio-mode-live-input`, green. Browser part in T4-W (live path, held by D-044).

## BUG-019: "Run safety check..." does not respond to a real mouse click (layout shift between mousedown and mouseup) (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** `src/ui/views/setup.js` (run-safety-check) or whatever re-lays out the Setup page on mousedown/focus
**Affects:** US-002 (Setup view, main flow); the safety checklist is the gate to all output
**Found by:** quality-engineer, the new replayable E2E (`tests/e2e/main_flow.py`, `node tests/run.js e2e`, headless Chromium from nixpkgs, sim mode, 2026-12-23 ~00:5x)
**Owner:** worker-ui (to be confirmed)

**Description:** A mouse user cannot start the flow, at least at a 1280x720 viewport. Event trace: `pointerdown`/`mousedown` on run-safety-check, then `pointerup`/`mouseup` on `trim-0`, and `click` on a containing DIV. The layout moves between press and release, so the click never reaches the button. A DOM `element.click()` opens the dialog. The earlier manual MCP E2E passes used DOM clicks for buttons, which is why they did not catch this.

**Repro:** new session, Open audio, click "Run safety check..." with a real mouse click (Playwright `locator.click()`). Expected: the "Before any sound" dialog opens. Actual: no dialog.

**Root cause:** (QE hypothesis) a layout shift between mousedown and mouseup. Not yet checked: other buttons on the same page with the same pattern.

**Fix:** worker-ui, press guard in `src/ui/press.js`.

**Verified:** quality-engineer, `tests/e2e/main_flow.py` (headless Chromium, 1280x720, sim, real mouse clicks): "safety: dialog opens on a real click" and "ladder: starts on a real click" passed in each of the last 6 runs (`node tests/run.js e2e`).

## BUG-020: Live band overlaps the step nav and the STOP label while a measurement is playing (2026-12-23)

**Severity:** critical
**Status:** verified
**Found in:** app shell top bar (worker-ui; live band, step nav, STOP)
**Affects:** US-002 (safety UI; STOP must always be free and legible, D-007/D-033)
**Found by:** UX specialist screenshot review (via team-lead)
**Owner:** worker-ui

**Description:** While a measurement is playing, the live band in the top bar overlaps the step nav and the STOP label at about 970 px width (the label reads "00:31 / 0STOP"). STOP must be free and fully legible in every playing state.

**Close condition:** an E2E check by the QE at 768, 1024 and 1280 px widths that STOP is free and fully legible while playing.

**Root cause:** not yet analysed (layout of the top bar).

**Fix:** worker-ui (details in the QE test and the commit history).

**Verified:** quality-engineer, `tests/e2e/stop_overlap.py` (run by `node tests/run.js e2e`; headless Chromium, sim mode at real-time speed, real clicks). States ladder, level check, countdown (3 s start delay) and measurement run at 768, 970, 1024 and 1280 px: all 16 pass plus the ladder-completion precondition, 17/17. Checks: no visible painted element in the top bar intersects the STOP rect; `elementFromPoint` at STOP's centre and two corners hits STOP; STOP label reads "STOP" and is not truncated (scrollWidth/scrollHeight within client size); the output state is not clipped. Negative controls both caught (an overlapping span; STOP squeezed to 12 px). Failures write screenshots to `tests/reports/e2e/bug020-<state>-<width>.png`. The close condition asked for 768/1024/1280; 970 (the original failing width) is covered too.

## BUG-021: Mic meters do not follow the live signal; mic meter shown twice in the run monitor; wrong hatch for "preliminary > 10 kHz" (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** Setup and Measure views, run monitor (worker-ui)
**Affects:** US-002 (Setup, Measure, D-040 live display)
**Found by:** UX specialist screenshot review (via team-lead)
**Owner:** worker-ui

**Description:** Three symptoms: (1) the mic meters in Setup and Measure do not follow the live signal; (2) the mic meter appears twice in the run monitor; (3) the "preliminary > 10 kHz" hatch is drawn wrongly.

**Root cause:** not yet analysed.

**Fix:** worker-ui (commit 1e61087 and earlier).

**Verified:** quality-engineer, `tests/e2e/monitor_checks.py` (run by `node tests/run.js e2e`; headless Chromium, sim mode at real-time speed, real mouse clicks, no audio device; 13/13 in two consecutive full e2e runs; `main_flow` 22/22 three times without its old BUG-022 workaround). (1) Setup meter follows the signal (ladder -82.9 to -39.4 dBFS, 74 distinct values in 8 s; level check -79.7 before, -44.4 during, -79.9 after); Measure meter -79.9 idle, -80.0 to -36.8 dBFS during the run (84 distinct values). (2) Exactly one mic meter visible while the run monitor is shown. (3) The preliminary hatch's clip region is an axis-aligned rectangle of constant height (41x212 px); its left edge is vertical at 10 kHz (cursor readout 10194 Hz) and stays inside the band. Screenshot: `tests/reports/e2e/monitor-after-run.png`.

## BUG-022: StartButton silently drops a click within 1 s of the last start, counted from page time 0 (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** `src/ui/components/safety.js` lines 57-60 (`useRef(0)` with `if (t - last.current < 1000) return;`)
**Affects:** US-002 (Start buttons: ladder, measure, ...)
**Found by:** quality-engineer, replayable E2E (`tests/e2e/main_flow.py`), 2026-12-23 ~01:20
**Owner:** worker-ui

**Description:** Effect A: in the first second after a page load (`performance.now() < 1000`), a click on any Start button does nothing: no message, the phase stays idle, `run()` is never called (the pointer and click events reach ladder-start, a wrapped `services.ladder.run` is never called, and it works when the click comes at >= 1000 ms). Effect B: "Repeat level ladder" clicked < 1 s after Esc-aborting a ladder is silently ignored the same way. Not safety-relevant (it fails toward no sound), but the click looks lost to the user. The E2E now waits past the guard.

**Root cause:** the debounce reference starts at 0 and counts from page time 0, and a dropped click gives no feedback.

**Suggested fix (QE, for worker-ui):** initialise the ref to -Infinity; give feedback when a click is dropped (e.g. a tooltip reason), or debounce only while a start is still pending.

**Fix:** worker-ui.

**Verified:** quality-engineer, `tests/e2e/monitor_checks.py` (run by `node tests/run.js e2e`; headless Chromium, sim mode at real-time speed, real mouse clicks, no audio device; 13/13 in two consecutive full e2e runs; `main_flow` 22/22 three times without its old BUG-022 workaround). The first Start click at page time 0.24 s starts the ladder; two clicks in the same task show "Already started - wait a moment" and start one ladder; a real double click also starts exactly one ladder.

## BUG-023: Sim adapter blocks the main thread for about 0.8 s at the start of every run, plus about 0.4 s during it (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** `src/engine/io/sim.js` (live stream on the audio clock: `render`, `mixFor`, sim-room `render`, `fftConvolve` of the whole program; and `acoustic`, `coloredNoise`)
**Affects:** US-001, US-002 in the sim/E2E tier (A15: Esc/STOP responsiveness)
**Found by:** quality-engineer (Long Tasks observer and CDP CPU profile, headless Chromium, `?audio=sim`)
**Owner:** worker-engine

**Description:** Long tasks during one run: at simspeed 1 [63, 809, 410] ms; at simspeed 50 [69, 961, 765] ms. The output is already "playing" during the 809 ms task. Inclusive profile: sim render/mixFor/fftConvolve 797 ms, sim acoustic/coloredNoise 410 ms, governor check 51 ms, programFromPlan 46 ms. Consequences: in the sim, Esc and STOP are handled only after the task, up to about 0.8 s later; at simspeed 50 the page does not answer until the run is over. `main_flow` "Esc stops output during a run" now fails ("the run was over before the page answered"; main_flow 21/22), and the new A15 check in `tests/e2e/monitor_checks.py` ("main thread never blocked > 100 ms during a run") fails too.

**Real WebAudio path:** the expensive part is sim-specific, so it is not shown to be affected. The governor check plus programFromPlan (about 100 ms) also run on the main thread there, which is borderline for A15; to be measured in T4-W.

**Root cause:** the sim renders the whole room convolution on the main thread. Suggested fix (QE, for worker-engine): render the sim room in chunks (e.g. <= 20 ms per task, overlap-add per hop) or in a worker.

**Close condition:** `monitor_checks` A15 passes (no long task > 100 ms during a run at simspeed 1), and `main_flow` "Esc stops output during a run" passes at simspeed 50.

**Fix:** worker-engine, changes to `src/engine/io/sim.js` and the sim-room (2026-12-23 04:15-04:16).

**Verified:** quality-engineer. Before: long tasks [63, 809, 410] ms at simspeed 1 and [69, 961, 765] ms at simspeed 50. After: exactly one long task per run, 61 ms at simspeed 1 and 58 ms at simspeed 50, none above 100 ms. `monitor_checks` "A15: main thread never blocked > 100 ms during a run" passes (14/14); `main_flow` "Esc stops output during a run" passes at simspeed 50 (22/22); full e2e tier passes. The real WebAudio path (governor + programFromPlan, about 100 ms) is still to be measured in T4-W.

## BUG-024: Live TF shows only "Stopped." after a level change instead of the reason (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** Live view (Measure mode Live), worker-ui
**Affects:** US-007 (live TF), US-002 (message quality)
**Found by:** team-lead report
**Owner:** worker-ui

**Description:** After a level change the Live view shows only "Stopped." and not the reason (the level is locked while a program plays, and changing it stops the live TF). The user cannot tell why it stopped.

**Root cause:** not yet analysed.

**Fix:** worker-ui (2026-12-23).

**Verified:** quality-engineer. After a level change Live shows "Stopped: level changed to -46.0 dBFS. Start again to continue." (stopReason 'level-change'); `live_checks` 27/27.

## BUG-025: RT-1: the engine does not enforce the stimulus high-pass; only the UI does (2026-12-23)

**Severity:** high
**Status:** verified (closes fully once committed green)
**Found in:** `src/engine/io/` governor, `plan.js` (`requiredStimulusHpHz`), `buildPlan`, `pinkProgram`, `liveTfProgram`
**Affects:** US-001 / US-002 (safety: tweeter protection; trim) ; blocks live sound with mid/HF drivers in the topology (the owner setup with 2.1 passive tops has no HF ways)
**Found by:** Advocatus Diaboli, review (`docs/challenges.md` section 26, RT-1)
**Owner:** worker-engine

**Description:** `requiredStimulusHpHz(driver, topology)` is only a helper used by the UI projection and the preview. The governor, `buildPlan`, `pinkProgram` and `liveTfProgram` accept `stimulusHpHz: null` (or any value 20-10000 Hz) for every output, and the governor does not know which output is a tweeter. Any caller, a stale `setup.channels` projection or an imported session can send full-band pink (16 Hz-21 kHz, -35 dBFS RMS) into a tweeter.

**AD demand:** a protection map in the governor, computed by the engine from the topology: `governor.arm(deviceKey, { topology })` computes per output `minHpHz = requiredStimulusHpHz(d, t)` (refuses `unprotected-hf-driver`; a `high` driver without a confirmed `protectionHpHz` gives `tweeter-unconfirmed`) and stores the map privately; `check()` refuses any program whose `provenance.stimulusHpHz < minHpHz(out)` (`stimulus-hp-required`) and outputs not in the map (`output-not-in-topology`); a topology change makes the UI re-arm (stale ladder handles). The UI rule stays as convenience; the engine is the authority.

**Fix:** worker-engine implemented the protection map in the governor (`topology-guard.js`); the AD reviewed it (`docs/challenges.md` section 28), except for TG-1 (BUG-033). TG-2 (the per-output protection floor in `minHpMap`, `max(requiredStimulusHpHz, outProtection[out])`) is done in the engine and AD-confirmed.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-026: RT-2: outputGuard only checks 'HP present', not 'HP sufficient' (2026-12-23)

**Severity:** high
**Status:** verified (closes fully once committed green)
**Found in:** `outputGuard` (UI, worker-ui)
**Affects:** US-001 / US-002 (safety: tweeter protection; trim) ; blocks live sound with mid/HF drivers in the topology (the owner setup with 2.1 passive tops has no HF ways)
**Found by:** Advocatus Diaboli, review (`docs/challenges.md` section 26, RT-2)
**Owner:** worker-ui

**Description:** `mandatory && !(channel.stimulusHpHz != null)` passes a channel with `stimulusHpHz: 20` (imported session, stale projection, hand edit) for a tweeter with a 2.5 kHz crossover (requires >= 1250 Hz).

**AD demand:** `channel.stimulusHpHz >= requiredStimulusHpHz(d, t)` (with the engine rule; block while the rule is not loaded), and `setup.channels` is always recomputed from the topology when loading or importing a session (never trust the stored projection). With RT-1 this becomes a second line.

**Fix:** worker-ui.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 27). `outputGuard` compares `channel.stimulusHpHz >= hpRule(d, t)`; while the rule is not loaded, every driver that may need an HP is blocked; an output without a driver in the topology is refused; `services/routing.js reprojectSetup()` recomputes the projection from the topology, never the stored copy.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-027: RT-3: a changed way (high to full) removes the tweeter protection without confirmation (2026-12-23)

**Severity:** medium
**Status:** verified (closes fully once committed green)
**Found in:** UI topology edit (worker-ui)
**Affects:** US-001 / US-002 (safety: tweeter protection; trim)
**Found by:** Advocatus Diaboli, review (`docs/challenges.md` section 26, RT-3)
**Owner:** worker-ui

**Description:** Changing a driver's way from `high` to `full` (and removing the lower edge) makes `requiredStimulusHpHz` return only the user value (possibly `null`), so the output becomes full band. The software cannot check the physics, but it can check the edit.

**AD demand:** a driver that was `mid/high` once (or had a confirmed `protectionHpHz`) keeps its HP as `protectionHpHz` on a way change, and the change requires an explicit confirmation ("This removes the tweeter protection for <name> ..."); the before-any-sound checklist shows the HP per output.

**Fix (partial):** removing an edge now needs a confirmation and `removeLowerEdgeKeepingLimit` (the current HP becomes `protectionHpHz`, never lowered); the checklist shows the HP per output.

**Verified (partially):** Advocatus Diaboli re-review (`docs/challenges.md` section 27). The gap (replacing a template) is BUG-029.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-028: RT-4: a trim change is written only to setup.channels; a routing edit resets it (2026-12-23)

**Severity:** medium
**Status:** verified (closes fully once committed green)
**Found in:** `services/audio.js:256` (worker-ui)
**Affects:** US-001 / US-002 (safety: tweeter protection; trim)
**Found by:** Advocatus Diaboli, review (`docs/challenges.md` section 26, RT-4)
**Owner:** worker-ui

**Description:** A trim change writes only `setup.channels`, not the topology. The next `writeTopology` projects the old `driver.trimDb` again, so the user's trim is silently reset (e.g. sub -10 dB back to 0 dB). Within the cap and with the ladder then stale, but against "the owner chooses the level".

**AD demand:** a trim change writes `topology.drivers[].trimDb` (single source of truth), and the projection follows.

**Fix:** worker-ui.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 27). `setTrim` writes `topology.drivers[].trimDb` and the channels follow. (A residual low item is filed as BUG-030.)

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-029: Replacing a template (or re-creating a speaker) rebuilds drivers without protection (AD RT-3b) (2026-12-23)

**Severity:** medium (blocks live sound with HF drivers together with BUG-025)
**Status:** verified (closes fully once committed green)
**Found in:** `applyTemplate` / `fromTemplate` (worker-ui), engine RT-1 rule (worker-engine)
**Affects:** US-002 (routing editor), US-001 (safety: tweeter protection)
**Found by:** Advocatus Diaboli, re-review (`docs/challenges.md` section 27, RT-3b)
**Owner:** worker-ui + worker-engine

**Description:** Replacing a template rebuilds all drivers with `protectionHpHz: null`. An output that had a tweeter (e.g. 2-way replaced by the template "2.1") becomes `way: 'full'` with no HP, so full-band pink goes to the physical tweeter. The confirmation text ("Replace the current routing...") does not mention losing the protection. The same applies to deleting a speaker and re-creating it on the same output.

**AD demand:** a protection floor per output (`topology.outProtection: { [out]: hpHz }`), set from the highest HP an output has ever needed or confirmed and carried over to every new topology (template, new speaker on the same output); lowering it only through an explicit per-output action ("Remove tweeter protection of output N"); the template confirmation names the affected outputs. The engine (RT-1) uses `max(requiredStimulusHpHz, outProtection[out])`.

**Progress (AD section 28):** the engine side (TG-2: the floor in `minHpMap`, shape check in `validateTopology`) is done and AD-confirmed; the UI side (`outProtection` set on template replacement and carried over, per-output removal action, template confirmation naming the outputs) is still open with worker-ui.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-030: Trim rounding goes toward louder (AD RT-6) (2026-12-23)

**Severity:** low
**Status:** verified (closes fully once committed green)
**Found in:** `setTrim` (worker-ui): `Math.round(trimDb * 10) / 10`
**Affects:** US-002 (level/trim)
**Found by:** Advocatus Diaboli, re-review (`docs/challenges.md` section 27, RT-6)
**Owner:** worker-ui

**Description:** `Math.round(trimDb * 10) / 10` rounds toward 0, i.e. louder (e.g. -0.04 becomes 0.0; `Math.round(-0.5)` is -0). Within the cap and tiny, but it breaks the rule "never round safety-adjacent values up".

**AD demand:** round toward quieter (`Math.floor(t * 10) / 10` for t <= 0).

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-031: Setup ladder chip stays "ok" after a routing edit that makes the ladder stale (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** Setup view ladder chip (worker-ui)
**Affects:** US-002 / D-018 (safety status display in Setup sections 2 and 4)
**Found by:** quality-engineer, routing-editor E2E (`tests/e2e/routing_checks.py`, sim, real clicks); reproduces deterministically
**Owner:** worker-ui

**Description:** Steps: 2.1 template, run the ladder, then in section 2 set the Sub's output to out 1 (swaps Sub and Main L). Expected: the chip immediately shows "Level ladder out of date (kind of output 1 changed)". Actual: the chip stays "Level ladder ok - valid for this setup". Measure correctly says "Level ladder out of date (kind of output 1 changed). Repeat it before measuring.", and only after leaving and re-entering Setup does the chip show stale. Enforcement is intact (Measure and the engine refuse), but the safety display in Setup is wrong until a re-render.

**Root cause:** (QE hypothesis) the ladder status does not re-render when the topology changes.

**Close condition:** `routing_checks` "ladder: swapping Sub <-> Main L makes it stale ..." passes.

**Fix:** worker-ui (2026-12-23). Verification pending: the QE's `routing_checks` swap test must pass.

**Fix:** worker-ui (2026-12-23).

**Verified:** quality-engineer. Right after the Sub <-> Main L swap the Setup chip shows "Level ladder out of date (kind of output 1 changed)", matching Measure; `routing_checks` 31/31.

## BUG-032: Measure says "Finish setup first: channel map." when the routing has an error (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** Measure view message (worker-ui)
**Affects:** US-002 (message wording)
**Found by:** quality-engineer, routing-editor E2E (`tests/e2e/routing_checks.py`)
**Owner:** worker-ui

**Description:** With a routing error (for example band low >= high), Measure shows "Finish setup first: channel map." The section is now called "Speakers & routing", and the routing summary says "1 error ... measurement blocked". The wording should name the routing, as the start button's reason "Fix the routing first: ..." already does.

**Fix:** worker-ui (2026-12-23). Verification pending (QE).

**Fix:** worker-ui (2026-12-23).

**Verified:** quality-engineer. With a routing error, Measure says "Fix speakers & routing first: Low edge must be below the high edge. Also: safety check."; no "channel map" any more.

## BUG-033: arm() without a topology switches the stimulus-HP protection off (AD TG-1) (2026-12-23)

**Severity:** high (blocks live sound with HF drivers, together with BUG-029)
**Status:** verified (closes fully once committed green)
**Found in:** `src/engine/io/` governor `arm()`, `setTopology`
**Affects:** US-001 (safety: tweeter protection, RT-1)
**Found by:** Advocatus Diaboli, re-check (`docs/challenges.md` section 28, TG-1; AD test `/tmp/ad-sp/rt1.mjs`)
**Owner:** worker-engine

**Description:** `governor.arm('k')` without a `topology`, then `pinkProgram({ out: 1 })` with no HP, is accepted: arming without a topology switches RT-1 off completely ("legacy"). Under the strict profile outputs 0-2 are allowed, and a 2-way speaker with its tweeter on output 2 is entirely possible, so full-band pink on out 2 is still accepted. A UI bug that arms without a topology (or with `topology: null`) is exactly the RT-1 hole again.

**AD demand:** `arm()` requires a topology (`undefined`/`null` gives `SafetyError('topology-required')`); `setTopology(null)` is refused instead of "back to legacy"; tests/sim pass `topologyFromChannels(...)`. Then there is no state without enforcement.

**Fix:** worker-engine; resolved on the engine side per the AD re-attack (`docs/challenges.md` sections 28/29). Close condition: the QE and worker-ui test migration (tests that arm without a topology) lands green and is committed.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). RT-1..RT-6 and TG-1/TG-2 are closed; they close fully once committed green.

## BUG-034: Flaky wall-clock unit test sim-stream.test.js:27 (AD TG-4) (2026-12-23)

**Severity:** low
**Status:** fixed (verification pending)
**Found in:** `tests/unit/engine/sim-stream.test.js:27` ("longest produce() 79.6 ms")
**Affects:** US-001 (test reliability; a flake is a defect per test plan section 1)
**Found by:** Advocatus Diaboli (failed once in the AD's run: unit 344/345, sim 88/88)
**Owner:** worker-engine

**Description:** The test uses a wall-clock budget and fails under load from parallel agents.

**AD demand:** make the budget machine-independent (count blocks instead of measuring ms), or justify the tolerance.

**Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 30). Fixed by worker-engine; the AD saw the test pass.

**Reopened (2026-12-23, team-lead):** a second load-sensitive test, `tests/unit/engine/sim-stream.test.js:37` ("full measurement capture never blocks the event loop"), flaked in 1 of 3 runs for worker-ui. Owner: worker-engine. Both wall-clock budgets need to be made machine-independent.

**Fix (2026-12-23):** worker-engine hardened `sim-stream.test.js:37` as well (after the line 27 fix). Verification pending (repeat runs under load).

## BUG-035: The tweeter protection floor is per session, not per device (AD RT-7) (2026-12-23)

**Severity:** low (backlog, later)
**Status:** open
**Found in:** `topology.outProtection` (worker-ui + engine)
**Affects:** US-002 (routing editor), US-001 (safety)
**Found by:** Advocatus Diaboli, re-review (`docs/challenges.md` section 30, RT-7)
**Owner:** worker-ui + worker-engine (later)

**Description:** The protection floor is stored per session. A session imported or newly created for the same rig starts without the floor memory of the physical outputs. Not a gap as long as RT-1/RT-2 apply (the engine enforces the HP from the topology), but the floor should persist per device.

**Sweep (2026-12-27):** still true: the protection floor is still per session, with no per-device store; marked 'later' (worker-ui, worker-engine).

## BUG-036: The live Verify gate used navigator.webdriver, which is ineffective (D-046) (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** live Verify gate, WebAudio adapter (worker-engine)
**Affects:** US-001 / US-012 (safety; D-046 'verify-supervised-only')
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The gate that refuses live Verify under automation used `navigator.webdriver`. That check is ineffective, because the playwright-mcp Chrome reports `false` (see the QE evidence in `tests/reports/e2e-sim-2026-12-22.md`).

**Fix (in progress):** worker-engine is changing it to an unconditional refusal on the WebAudio adapter (D-046: under the strict profile every live Verify is refused, 'verify-supervised-only'; simulated Verify stays allowed).

**Verified:** Advocatus Diaboli (`docs/challenges.md` section 32): VS-1 is implemented in the code (unconditional refusal of live Verify on the WebAudio adapter, D-046).

## BUG-037: Sim Verify run in the browser fails with "CaptureAssembler: integer frames" (2026-12-23)

**Severity:** medium
**Status:** verified (environment)
**Found in:** engine capture path (`CaptureAssembler`), sim Verify run
**Affects:** US-012 (blocks the browser E2E of Verify); US-001
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The sim Verify run in the browser fails with "CaptureAssembler: integer frames". The same run passes in Node, so only the browser path is affected. This blocks the browser E2E of Verify.

**Root cause:** a stale module cache: the :8765 server was a plain `http.server` without Cache-Control (the same problem the QE found in pass 3).

**Fix:** environment: the orchestrator restarted :8765 with `tests/serve.py` (no-store) and added a CLAUDE.md rule; plus worker-engine's diagnostic guard and test.

**Verified:** worker-ui's browser run: the sim Verify runs end to end in the browser (L and R, 2 verify takes outside the design, about 100 s).

## BUG-038: compareVerify returns empty inputs for legacy designs (2026-12-23)

**Severity:** medium
**Status:** fixed on main: `830dfed` (compare_verify matches the verify channels through an explicit input map, never by name) and `e28ab6a` (the UI's legacy topology projection passes the map) (sweep, 2026-12-27)
**Found in:** `compareVerify` (worker-design)
**Affects:** US-012 (verified vs predicted comparison for legacy designs)
**Found by:** team-lead report
**Owner:** worker-design

**Description:** `compareVerify` returns empty inputs for legacy designs, because verify takes use topology input ids ('in-L') while legacy predictions are keyed 'L+Sub'. worker-ui shows an interim message in the take card.

**Root cause:** the two id schemes (topology input ids vs legacy prediction keys) are not mapped to each other.

**Sweep (2026-12-27):** fixed (worker-design).

## BUG-039: Design fails in the plain main flow: "no channel for driver 'L' (output 0)" (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** legacy topology bridge (worker-ui); `design.py` `_channels_for` (worker-design)
**Affects:** US-002, US-003, US-004: the main flow (measure, design, export) for every session the user has not edited in Setup section 2
**Found by:** quality-engineer, `tests/e2e/main_flow.py` (reproduced in 2 of 2 runs; it passed before TG-1)
**Owner:** worker-ui (owns the legacy bridge); worker-design may add a consistency check with a clear message

**Description:** After measuring 3 positions, Design fails with "ValueError: measurement ...: no channel for driver 'L' (output 0)".

**Root cause (QE diagnosis, sim):** in a legacy/new session `session.setup.topology` is null. At measure time the governor arms with a bridged topology whose driver ids are 'drv-1/2/3', and the engine binds plan channels without a driverId to "the driver on their out", so every stored measurement channel carries driverId 'drv-1'/'drv-2'/'drv-3'. At design time a different bridge gives driver ids like 'L'. `design.py` `_channels_for` matches by driverId whenever any channel carries one and never falls back to the output, so no driver is found.

**Fix direction (QE):** the bridge ids must be identical in both places, or the bridged topology must be persisted at the first arm.

**Close condition:** `main_flow` "design: variants computed" passes.

**Fix:** worker-ui, the B' rework (legacy bridge uses drv-{out+1} only); `main_flow` 22/22 per worker-ui; architect review PASS. Commit 3bf9302.

**Verified:** quality-engineer: `tests/e2e/main_flow.py` passes 22/22, including "design: variants computed".

## BUG-040: A refused level-ladder step leaves a capture running; closing the adapter then gives an unhandled rejection (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** `src/engine/ladder.js` (`runLevelLadder`)
**Affects:** US-001 (no sound, no safety impact; a console error "Uncaught (in promise)" in the browser)
**Found by:** quality-engineer
**Owner:** worker-engine

**Description:** When a step is refused by the governor (e.g. 'stimulus-hp-required'), the capture that `runLevelLadder` already started is neither stopped nor awaited. A subsequent `adapter.close()` rejects it unhandled ("capture gap at frame 0 (closed)").

**Close condition:** `tests/sim/verify-qe.test.js` "a ladder refused at a step leaves no capture behind ..." passes.

**Fix:** worker-engine (`src/engine/ladder.js`).

**Verified:** quality-engineer: `tests/sim/verify-qe.test.js` "a ladder refused at a step leaves no capture behind ..." passes; sim 104/104.

## BUG-041: Legacy input ids for non-L/R/C mains are derived from the name (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** legacy bridge / contracts move (worker-engine)
**Affects:** US-001 / US-003 (legacy sessions)
**Found by:** architect (follow-up to the BUG-039 review), via team-lead
**Owner:** worker-engine (in the contracts move)

**Description:** Legacy input ids for mains other than L, R and C are derived from the driver name, so they are not stable ids.

**Fix:** `topologyFromChannels` in the contracts now derives `in-{out+1}`, commit 1e59c5a; the UI re-exports it from the contracts. Verification pending (QE).

**Verified:** quality-engineer (suite: static, unit, sim and py pass; main_flow 26/26, verify_flow 16/16). Node `tests/sim/bug041-043-qe.test.js`: non-L/R/C mains ('Fill', 'Delay') get in-1/in-2, renaming them keeps the ids, driver ids are drv-{out+1}, L/R stay in-L/in-R. E2E `verify_flow`: renaming input L to "Front" keeps the id in-L and the existing verify take still shows its comparison.

**Additional verification (QE):** the non-L/R/C main case (covered at engine level; the UI path for out 4 is unreachable under the strict profile, out 4 is blocked): a legacy custom 4th main "Fill" on out 4 gets in-4; after two renames ("Front fill", "Stage lip") the id is unchanged and the stored verify take still matches (`tests/sim/bug041-043-qe.test.js`; UI rename path in `verify_flow`).

## BUG-042: A manual-alignment key that matches no channel is silently ignored (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** design input handling (worker-ui)
**Affects:** US-002 / US-003
**Found by:** architect (follow-up to the BUG-039 review), via team-lead
**Owner:** worker-ui

**Description:** A manual-alignment key that matches no channel is silently ignored, with no message to the user.

**Fix:** worker-ui.

**Verified:** quality-engineer (suite: static, unit, sim and py pass; main_flow 26/26, verify_flow 16/16). Node: `unmatchedAlignment` reports unknown and legacy-role keys with the code alignment-manual-unmatched. E2E `main_flow`: a planted key "ghost" shows a warning that it matches no driver in Speakers & routing, with a Remove action that deletes it.

## BUG-043: The export states a guessed legacy sub feed as fact (2026-12-23)

**Severity:** low
**Status:** verified
**Found in:** export (worker-ui)
**Affects:** US-005
**Found by:** architect (follow-up to the BUG-039 review), via team-lead
**Owner:** worker-ui

**Description:** The export states a guessed legacy sub feed as fact, although the feed was not chosen by the user.

**Fix:** worker-ui.

**Verified:** quality-engineer (suite: static, unit, sim and py pass; main_flow 26/26, verify_flow 16/16). Node: a pre-topology design gives meta.routingSource 'assumed-legacy' plus the README warning "ASSUMED from the channel map"; a topology design gives 'topology' with no note and the README names the drivers (never drv-N); a design with its own summing gives 'design-summing'. E2E `main_flow`: a real export has routingSource 'topology' and no drv-N in the README.

## BUG-044: Dashboard Diff never gets a room-noise reference; its warning cannot be cleared (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** dashboard Diff (worker-ui); design consult with the architect and AE in progress
**Affects:** US-010 (Diff)
**Found by:** architect (follow-up to the BUG-039 review), via team-lead
**Owner:** worker-ui

**Description:** The dashboard Diff needs a room-noise reference at 1/6 octave, but the Setup ambient recording is 1/3 octave, so the Diff warning can never be cleared.

**Design decision (architecture section 13.2):** in-memory per-bin ambient in the live worker, AE staleness rules, and a small 1/3-octave summary stored in the session. Engine side: worker-engine; then the UI side: worker-ui.

**Fix:** engine side by worker-engine, UI side by worker-ui, per architecture section 13.2 (in-memory per-bin ambient in the live worker, AE staleness rules, summary in the session); the reference is recorded through the Setup section 5 "Record room noise" button.

**Verified:** quality-engineer, `tests/e2e/monitor_checks.py` 34/34 (sim, real clicks). Current reference (recorded in this audio session): no Diff warning chip and no Setup re-record prompt. Recording is silent: no 'playing' state at any point. IndexedDB: `session.roomNoise` keeps only the summary (dbfsRms, 31 third-octave bands, metadata, about 1.4 kB), no array longer than 64 entries, nothing per FFT bin. Stale (sim-only `?ambientAgeS=1900`): Setup and the Diff chip say the reference is out of date and link to re-recording. Missing (same session reopened after a reload): Setup and the Diff chip say it was not recorded in this audio session and link to re-recording. Re-recording in this session clears both.

## BUG-045: Verify take card shows the input id without prefix as the name in legacy sessions (2026-12-23)

**Severity:** low
**Status:** fixed on main: `3d99444` (verify input names); verification pending (sweep, 2026-12-27)
**Found in:** `VerifyTake.inName` (worker-ui)
**Affects:** US-012 (verify take card display)
**Found by:** quality-engineer
**Owner:** worker-ui

**Description:** In a legacy session (no stored topology) the verify take card shows the input id without its prefix as the name ("4" for in-4) instead of the channel name. `VerifyTake.inName` reads only `session.setup.topology?.inputs`; `verifyInputs(setup)` would give the right name.

**Note (team-lead):** the example is a custom main on out 4, shown as "4" instead of its name ("Fill"). The fix is to use `verifyInputs(setup)` as the name source. BUG-041 is fully covered at engine level; the UI path for out 4 is unreachable under the strict profile (out 4 is blocked).

**Fix:** worker-ui: `verifyInputName` from `verifyInputs(setup)`, with a unit test; not yet committed. Verification pending (QE, at engine/unit level, since the UI path for a custom main is blocked by the strict profile).

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-046: A new session starts pre-filled with the owner's routing, marked "ok" (violates D-032) (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** Setup defaults / new session (worker-ui)
**Affects:** US-002 (setup-agnostic UI, D-032)
**Found by:** UX holistic review (`docs/ux-spec.md` section 14, v1.30), via team-lead
**Owner:** worker-ui

**Description:** A new session starts pre-filled with the owner's routing (L/R/Sub on outputs 1-3, 200 Hz / 22 Hz) and shows it as ok. This hard-codes the owner setup into the product defaults, which violates D-032 (einmessen is setup-agnostic; the owner rig is only the test profile).

**Fix direction:** no default routing; the owner rig only as an explicit test fixture.

**Fix:** worker-ui: new sessions start with no routing ("- not started"). Verification pending the QE's e2e update.

**Verified:** quality-engineer: `routing_checks` 33/33: a new session has stored topology null and no channels, and Measure is blocked with "Set up speakers & routing first: choose a template, or let Guide me build it."; old sessions (a planted channel map) still show the equivalent topology. All E2E suites now set up the owner rig explicitly through the UI (`tests/e2e/owner_rig.py`: template 2.1 + crossover 200 Hz + sub HP 22 Hz on outputs 1-3).

## BUG-047: During the level ladder the output band shows -35 dBFS while -50 dBFS is playing (2026-12-23)

**Severity:** high
**Status:** verified
**Found in:** output band / safety display (worker-ui)
**Affects:** US-002 (safety display), US-001 (level ladder)
**Found by:** UX holistic review (`docs/ux-spec.md` section 14, v1.30), via team-lead
**Owner:** worker-ui

**Description:** During the level ladder the output band shows -35 dBFS while -50 dBFS is playing. A safety display must show the level currently playing.

**Fix direction:** the display shows the level currently playing.

**Fix attempt rejected by the AD (`docs/challenges.md` section 35):** the first fix derives the band from UI intent (LD-1); OutputStatus / aria-live still announces -35 (LD-2); the verify ladder shows the wrong state (LD-4). **New fix direction:** an engine 'playing' event (worker-engine first) with worker-ui showing only that. 

**Fix:** the engine 'playing' event (worker-engine) with worker-ui showing only that. **Verified:** Advocatus Diaboli re-review (`docs/challenges.md` section 35). Accepted residuals: the band switches up to 0.3 s early at scheduling; it stays about 50 ms after STOP until the adapter confirms (the safe direction). 

**Verified (QE):** `tests/e2e/level_display.py` passes 6/6 (262 samples: the shown level equals the playing level within 0.05 dB and is never higher; "-" between steps; the cap is shown separately).

## BUG-048: Dock output trace takes the high-pass for its display spectrum from the channel projection (AD LD-5) (2026-12-23)

**Severity:** low (backlog; display only)
**Status:** fixed (engine side; UI switch pending)
**Found in:** dock output trace, synthesised display spectrum (worker-engine, then worker-ui)
**Affects:** US-002 (dock display)
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 35, LD-5), via team-lead
**Owner:** worker-engine, then worker-ui

**Description:** The dock output trace takes the stimulus HP for its synthesised display spectrum from the channel projection instead of from the checked program. Display only; no safety effect.

**Fix direction:** add `stimulusHpHz` per output to the engine's 'playing' event; the UI uses that.

**Fix:** worker-engine: `stimulusHpHz` per output in the 'playing' event. The worker-ui switch of the dock trace to that field is pending.

**Sweep (2026-12-27):** still true, UI side only: the engine has `stimulusHpHz` per output in the 'playing' event (`e63a699`), but `src/ui/components/dock.js:416` still takes it from `session.setup.channels` (worker-ui).

## BUG-049: Esc does not cancel the room-noise recording (2026-12-23)

**Severity:** medium
**Status:** verified
**Found in:** Setup section 5 "Record room noise" (worker-ui, possibly worker-engine: `captureAmbient` in the live worker)
**Affects:** US-002 (Esc = stop everywhere), US-010 (Diff room-noise reference, BUG-044)
**Found by:** quality-engineer
**Owner:** worker-ui (possibly worker-engine)

**Description:** Steps: Setup section 5 "Record room noise (10 s, silent)", then press Esc after 1.5 s. Expected (ux-spec and the button's own text "Esc or a click cancels; nothing is saved."): the recording stops at once. Actual: `roomNoiseRec` stays in phase 'recording' and the UI keeps showing "Recording... n s" for the full 10 s. Only then does it switch to phase 'failed' with "Stopped - nothing saved." Nothing is saved, which is correct, but the cancel takes effect only when the capture ends, and the cancelled outcome is shown as a failure. No sound is involved, so there is no safety impact; the user believes it is cancelled while it is not.

**Root cause:** it started with BUG-044, since the capture now runs through the live worker's `captureAmbient`.

**Close condition:** `live_checks` "room noise: Esc cancels the recording and nothing is saved" passes, and `stop_overlap` no longer times out at the room-noise step.

**Fix:** the UI side landed (worker-ui). Verification pending: `live_checks` "room noise: Esc cancels the recording and nothing is saved" and `stop_overlap` (QE).

**Verified:** quality-engineer: `live_checks` 28/28. Esc during a first recording: nothing saved. Esc during a re-recording: "Cancelled - nothing saved. The previous room noise is kept." (data-testid noise-cancelled, role=status) appears 5 ms after Esc (including the driver round trip), the "Recording..." counter is gone, and `session.roomNoise` is identical to before. `stop_overlap` gets through its room-noise step at all widths again.

## BUG-050: The step nav overflows during a measurement run (UX release gate L1) (2026-12-23)

**Severity:** medium
**Status:** fixed on main: `4c437c9` (the step nav fix) and later the top bar's yield order (sweep, 2026-12-27)
**Found in:** app shell top bar: `.stepnav`, run header (worker-ui)
**Affects:** US-002 (UX release gate L1; STOP stays free and legible)
**Found by:** quality-engineer, `tests/e2e/stop_overlap.py`
**Owner:** worker-ui

**Description:** During the "measurement run" state `.stepnav` overflows: 194 > 109 at 1024 px, 194 > 177 at 1280 px and 194 > 174 at 1440 px, the same at 125 % font. 6 of 79 checks fail. Every other state passes (ladder, level check, identify, room noise, countdown, analysing, live TF), and STOP stays free and legible everywhere.

**Root cause (QE hypothesis):** probably from UX P1-4: the run header now sits on the progress header while playing, and the band/run header takes width from the nav without `data-nav-compact` switching.

**Close condition:** `stop_overlap` 79/79.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-051: No microphone-permission step, so the device lists stay empty (2026-12-23)

**Severity:** medium (proposed by the QE; it blocks first-time live use)
**Status:** fixed on main: `074ad7e` ("Allow microphone access", the mic-permission prompt in setup.js); verification pending (sweep, 2026-12-27)
**Found in:** Setup device listing (`?audio=live`); owner to be decided (worker-ui, with worker-engine for the permission call)
**Affects:** US-001, US-002 (first-time live use, Setup devices)
**Found by:** quality-engineer, live run 2026-12-23
**Owner:** worker-ui (to be confirmed)

**Description:** With a fresh browser profile, open `index.html?audio=live`, create a session and click "List audio devices". `navigator.permissions` reports microphone 'prompt', and `enumerateDevices` returns entries with no `deviceId` and no label. Neither the output nor the input device can be picked, and the app gives no explanation or button that requests the permission.

**Expected:** an explicit "Allow microphone access" step (a single `getUserMedia` call, input only, track stopped right away), after which the device list is re-read. The denied state needs a clear message too.

**Workaround used:** the QE triggered `getUserMedia` via evaluate, with the approval of team-lead and the owner.

**Root cause (QE addendum):** in `src/ui/views/setup.js:126` the "Allow microphone access" button renders only when `audio.permission === 'prompt'`, but the store initialises it to 'unknown' (`src/ui/state/store.js:51`) and nothing updates it; and `services.audio.requestPermission` does not exist, so the button would be dead anyway. Also, a device list read before permission was granted (entries with empty ids) hides the "List audio devices" button (`!outs.length` is false): the list stays stuck until a full page reload, and there is no re-list or `devicechange` refresh.

**Fix:** in the commit log (worker-ui). Could not be exercised live (the microphone permission was already granted); stays fixed, verification pending.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-052: The output device select pre-selects the first output without the user choosing (2026-12-23)

**Severity:** medium (proposed by the QE; safety-adjacent)
**Status:** verified (live)
**Found in:** `src/ui/views/setup.js` (`o = ... ?? outs[0]?.id`)
**Affects:** US-002 (Setup), US-001 (safety: output device choice, D-026/D-032)
**Found by:** quality-engineer, live run 2026-12-23
**Owner:** worker-ui (proposed), with the UX specialist and the AD consulted

**Description:** The output device select pre-selects `outs[0]` without the user choosing. In the live run that was the laptop's built-in speakers. In another device order it could be a direct interface such as the audio interface itself, which bypasses the DAW's attenuation.

**Expected:** an explicit output choice, as WD-2 already requires for the mic (a placeholder, and Open audio disabled until a choice is made).

**Verified:** quality-engineer, live run 2026-12-23 evening (owner present). The output select requires an explicit choice; the earlier pre-select is fixed.

## BUG-053: Setup has no control to disarm output or close audio (2026-12-23)

**Severity:** medium (team-lead: a safety-relevant control is missing, needed before the live run resumes)
**Status:** verified (live)
**Found in:** Setup view (worker-ui)
**Affects:** US-002 (safety UX: leaving a live session cleanly)
**Found by:** quality-engineer, live run 2026-12-23
**Owner:** worker-ui (proposed), with the UX specialist consulted

**Description:** Once audio is open and armed, the only clean way out is leaving or reloading the page.

**Expected:** a "Close audio" action (stop, disarm, close the AudioContext and the mic track) and/or a "Disarm" control next to "Checked hh:mm".

**Verified:** quality-engineer, live run 2026-12-23 evening (owner present). The "Close audio" control works: it closed the context and the mic; the inspector shows a dash, "Mic meter: open audio first", and Safety check is disabled.

## BUG-054: The UI is not responsive and STOP is hidden in some configurations (2026-12-23)

**Severity:** high
**Status:** fixed (part 1 verified: STOP; stepnav overflow follow-up open as BUG-050)
**Found in:** app shell layout (worker-ui; layout rules from the UX specialist)
**Affects:** US-002 (safety UI: STOP must always be visible, D-051); blocks resuming the live run
**Found by:** the owner, during the first live run (via team-lead)
**Owner:** worker-ui

**Description:** The UI is built for one window size and is not responsive. In some configurations STOP is hidden.

**Fix (D-051):** STOP top left, always visible at every size, zoom and font size, plus a responsive layout per the UX specialist's rules.

**Close condition:** the QE's extended `stop_overlap` size matrix passes.

**Part 1 verified (QE, live run evidence):** STOP top-left, visible and uncovered in every size, zoom and state: the QE's `stop_matrix` passes 589 of 664 checks with no open STOP findings. The remaining responsive-layout item is the step-nav overflow (BUG-050), which stays open. BUG-054 no longer blocks a resumed live run.

## BUG-055: The WebAudio adapter requests 48 kHz and refuses other rates, against D-035 (2026-12-23)

**Severity:** medium (to be confirmed)
**Status:** partially fixed (open for the 96 kHz window and the live check)
**Found in:** WebAudio adapter (`src/engine/io/webaudio.js`, worker-engine)
**Affects:** US-001 (sample-rate criterion: the sim side is verified, the live side is not)
**Found by:** UX specialist (discrepancy); facts from worker-engine (via team-lead)
**Owner:** worker-engine

**Description:** Per worker-engine's facts, the WebAudio adapter requests 48 kHz and refuses other rates, while D-035 (owner) requires the device rate (44.1/48/96 kHz) for measuring, designing and exporting.

**Next step:** worker-engine confirms which behaviour is current and raises it with the architect.

**Progress (worker-engine, via team-lead):** einmessen now opens the device at its own rate and checks it against the policy. Only the strict profile limits it to 48 kHz for now. 44.1 kHz and 96 kHz need a live check, and 96 kHz also needs the approved one-period RMS window, which is not built yet (worker-engine step (d), parked). The UX has already switched the texts (ux-spec v1.51).

**Still open:** the 96 kHz RMS window (step (d)) and the live check at 44.1 and 96 kHz.

**Sweep (2026-12-27):** still true for the 96 kHz SP-3 window; two unit TODOs wait for the architect's and the AD's ruling (`rates.test.js`, sim D-035) (worker-engine).

## BUG-056: Live capture-gap at the ladder hold window (2026-12-23)

**Severity:** high
**Status:** open
**Found in:** real WebAudio adapter / level ladder hold window (worker-engine)
**Affects:** US-001 (blocks the live ladder over the speakers)
**Found by:** quality-engineer, live run 2026-12-23 evening (owner present, D-049/D-055)
**Owner:** worker-engine

**Description:** Attempt 3: Main L ramped to the -35 dBFS hold, then the ladder failed with `capture-gap: capture started late: first chunk at 244173952 > start 244173152`, i.e. the window's requested start was 800 frames (16.7 ms at 48 kHz) before the first delivered capture chunk. Real WebAudio adapter, the virtual audio device / UMIK-1, base latency 21.3 ms, output latency 43 ms. Not seen in the sim.

**Expected:** hold windows scheduled at or after the capture's real start, or a defined tolerance, so a late first chunk never aborts a valid ladder.

**Sweep (2026-12-27):** probably superseded, to be verified live: BUG-124 (`9b3f9b3`, the ladder's check streams start 0.6 s ahead) and BUG-123's stale-stamp fix address the late first chunk; never seen in the sim, so only a live or loopback ladder can close it (worker-engine).

## BUG-057: A capture-gap ladder failure shows only "Level ladder failed on a driver. Repeat it." (2026-12-23)

**Severity:** medium
**Status:** fixed on main: `384b1e7` (`ladderAbortText` has its own capture-gap case) (sweep, 2026-12-27)
**Found in:** Setup / level ladder messages (worker-ui)
**Affects:** US-002 (message quality)
**Found by:** quality-engineer, live run 2026-12-23 evening (owner present, D-049/D-055)
**Owner:** worker-ui

**Description:** The cause is visible only in the tooltip (`data-tip-value`). It needs a cause and action text (ux-spec section 5.6 style), plus generic handling for unmapped codes.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-058: Watchdog abort text lacks the level; a stale top banner stays after a later, different failure (2026-12-23)

**Severity:** low
**Status:** fixed on main: `384b1e7` (watchdog texts with the level) and `202f95e` (stale watchdog banners cleared) (sweep, 2026-12-27)
**Found in:** level ladder / alerts (worker-ui)
**Affects:** US-002 (safety messages)
**Found by:** quality-engineer, live run 2026-12-23 evening (owner present, D-049/D-055)
**Owner:** worker-ui

**Description:** The abort text says "Stopped by the acoustic watchdog on Main L at - dBFS": the level is missing. The top banner "Stopped by the acoustic watchdog..." from an earlier attempt also stays visible after a later, different failure (stale alert).

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-059: The ladder tooltip still says "Pink rising in 2 s steps from -50 dBFS...", contradicting E-70 (2026-12-23)

**Severity:** low
**Status:** fixed on main: `074ad7e` (the "2 s steps" wording is gone from the tips) (sweep, 2026-12-27)
**Found in:** ladder tooltip text (worker-ui, tips)
**Affects:** US-002 (tooltips, D-038/D-054)
**Found by:** quality-engineer, live run 2026-12-23 evening (owner present, D-049/D-055)
**Owner:** worker-ui

**Description:** The tooltip says the level rises in 2 s steps, while E-70 (a continuous 0.6 dB/s ramp), which is in the same tooltip a line below, says otherwise.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-060: No UI control to set and confirm protectionHpHz on a full-range or mid driver (2026-12-23)

**Severity:** high (prerequisite for the next live run, D-058 SAFE-3)
**Status:** fixed on main: `be4cb68` (the `protectionHpHz` control); live verification pending at the next session (sweep, 2026-12-27)
**Found in:** `src/ui/components/speakers.js` (the StimConfirm control, "confirm: manufacturer's minimum crossover?")
**Affects:** US-002 (routing editor), US-001 (safety: tweeter protection); blocks setting up the owner rig through the UI and the e2e fixture `tests/e2e/owner_rig.py`
**Found by:** quality-engineer (via team-lead)
**Owner:** worker-ui

**Description:** The StimConfirm control appears only for way 'high'. The AE's v1.49/v1.50 rule needs it for every way: the owner-rig tops need `protectionHpHz` 100 Hz, confirmed, and a set-but-unconfirmed value must refuse arming ('protection-unconfirmed'). Without the control the owner rig cannot be set up through the UI, and `tests/e2e/owner_rig.py` cannot follow.

**Expected:** the same confirm flow for full, mid and low drivers, plus a visible "confirmed" state.

**Fix:** worker-ui, commit 3e2100a (a protection HP control for every driver, SAFE-3); the confirmations were later bound to the output and the values (IC-2 to IC-4) in commits a97994f (engine, contracts) and b86d854 (UI). Verification pending: the live preflight at the next session (the owner-rig tops: protectionHpHz 100 Hz, confirmed, in the armed topology) and the QE's e2e check.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-061: Load flake: e70c-qe (3) "sudden-onset vs watchdog-tripped" fails under load (2026-12-24)

**Severity:** low
**Status:** fixed (by the QE; test-side)
**Found in:** QE test e70c-qe (3) (sudden onset vs watchdog tripped)
**Affects:** US-001 (test reliability; a flake is a defect per test plan section 1)
**Found by:** quality-engineer (via team-lead)
**Owner:** worker-engine

**Description:** The test is sensitive to machine load and fails intermittently.

**Fix direction:** make the test independent of wall-clock timing (count events or blocks instead of measuring time), or justify the tolerance.

**Cause (QE):** `tests/sim/e70c-qe.test.js` (3), expander/onset: under CPU load the gate watchdog (per audio quantum) stopped the ladder before its 0.5 s onset check named it, so the reason was 'watchdog-tripped' instead of 'sudden-onset'. Both stop at the onset.

**Fix:** the QE: the test now accepts both names and keeps the safety property strict (stopped at the onset, nothing louder). Note for the AE: if the name must be 'sudden-onset' even under load, the engine would have to report both reasons.

**Sweep (2026-12-27):** fixed (QE, test-side), as recorded.

## BUG-062: Load flake: sim-stream CPU bound > 250 ms under load of about 32 (2026-12-24)

**Severity:** low
**Status:** probably fixed (to verify in the CI history): `tests/unit/engine/sim-stream.test.js` now calibrates the CPU bound in the same run (`process.cpuUsage` of a `LazyConv` step) with a 250 ms floor (sweep, 2026-12-27)
**Found in:** `tests/unit/engine/sim-stream.test.js` (a CPU time bound of 250 ms)
**Affects:** US-001 (test reliability; related to BUG-034)
**Found by:** quality-engineer (via team-lead)
**Owner:** worker-engine

**Description:** The CPU bound of 250 ms is exceeded under a machine load of about 32.

**Fix direction:** make the budget machine-independent (as for BUG-034).

**QE detail (tests/reports/flakes.log):** the failing test is `tests/unit/engine/sim-stream.test.js:62` "a full measurement capture never blocks the main thread: every sim task within a CPU bound calibrated in the same run"; it failed once at 21:04Z under a full parallel run (the longest task over the bound). **Fix direction:** a bound relative to a per-run calibration taken under the same load, or run it in isolation.

**Sweep (2026-12-27):** probably fixed (worker-engine).

## BUG-063: Flaky watchdog test: "+20 dB mid-run -> watchdog trips, run aborted" finished 'ok' in 2 of 5 runs (AD WD-FL-1) (2026-12-24)

**Severity:** high
**Status:** verified
**Found in:** `tests/unit/engine/watchdog.test.js:142` (worker-engine)
**Affects:** US-001 (the safety test of the acoustic watchdog; blocks any live run with step (b) active, and the AD sign-off of step (b))
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 50, WD-FL-1), via team-lead
**Owner:** worker-engine

**Description:** The test "+20 dB mid-run: watchdog trips, run aborted" is load-dependent and flaky: in 2 of 5 runs the run finished 'ok', so the proof that the watchdog aborts a +20 dB step is not reliable.

**Fix direction:** make the test deterministic: inject relative to the 'playing' event, and prove that the injection lands before the program end. Also check whether the step (b) capture flush changed the ordering.

**Close condition:** at least 20 consecutive passes, including at least 5 under parallel load (another full tier running), plus the AD's sign-off of step (b). The flake only shows under load.

**Fix:** a sim-only change (worker-engine): a program ends only after its watchdog has judged up to the end.

**Verified:** Advocatus Diaboli (`docs/challenges.md` section 50): 26 of 26 consecutive passes since the fix, 8 of them under parallel load; the AD signed off step (b). The close condition is met.

## BUG-064: Identify / level check can show "ended" while a watchdog trip on the program's tail follows (AD WD-FL-2) (2026-12-24)

**Severity:** low
**Status:** open
**Found in:** Identify and level-check UI (worker-ui)
**Affects:** US-002 (safety messages)
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 50, WD-FL-2), via team-lead
**Owner:** worker-ui

**Description:** For Identify and the level check, the UI can show "ended" while a watchdog trip on the program's tail follows within about 0.6 s. The gate is already latched and disarmed, so there is no sound.

**Fix:** the UI marks it "tripped after the end".

**Sweep (2026-12-27):** still true on main `e279a3b` (worker-ui): `audio.js` `onEnded` clears the program, and a watchdog trip on the 1.5 s idle tail then goes into the normal watchdog path ("Stopped by the acoustic watchdog... Nothing saved." without the driver or level); folded into worker-ui's small set with BUG-128 and BUG-133, after BUG-141 (`b0ba3d7`, not yet on main); the fix remembers the ended program until the next start (no timer), and a trip while silent gets an "after the end" banner text (the UX is asked for it).

## BUG-065: The UI does not consume the engine's 'held' event; the output band shows about 1 dB too high after a hold (AD HD-1) (2026-12-24)

**Severity:** low
**Status:** fixed on main: `56e9a07` (the UI consumes 'held'; the output band shows the held level) (sweep, 2026-12-27)
**Found in:** output band / dock (worker-ui)
**Affects:** US-002 (safety display), US-001 (level hold, step (c))
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 52, HD-1), via team-lead
**Owner:** worker-ui

**Description:** The UI does not consume the engine's 'held' event, so the output band shows about 1 dB too high after a hold.

**Fix:** worker-ui (done during the HD-1 work), pending the commit. Verification pending.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-066: Load-flaky hold test: `hold.test.js:126` HOLD-1 (AD HD-2) (2026-12-24)

**Severity:** medium
**Status:** verified
**Found in:** `tests/unit/engine/hold.test.js:126` (HOLD-1 test)
**Affects:** US-001 (step (c); blocks the first live run above -35 dBFS)
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 52, HD-2), via team-lead
**Owner:** worker-engine

**Description:** The HOLD-1 test is load-flaky: under load there is no hold (3 of 3 pass when run alone).

**Close condition (as BUG-063):** at least 20 consecutive passes, including at least 5 under parallel load (another full tier running), plus the AD's OK.

**Root cause (AD, challenges section 53):** under load the sim's speed-times clock outran the ladder checks by more than 25 virtual seconds, so the early-stop decision came after the program end ('hold-not-now').

**Fix:** worker-engine, sim-only: clock pacing of at most 1 capture chunk plus 0.1 s ahead, with a release on stream end or close and a 2 s real-time escape.

**Verified:** Advocatus Diaboli (section 53): 21 of 21 consecutive passes (15 alone, 6 under load), 3 more loaded tiers without a timeout, and the AD's own 5 of 5 in parallel. Watch: one earlier 15-minute tier timeout is attributed to orphaned test processes from before the QE's `run.js` process-group kill, which is now in place.

## BUG-067: Possible flake: the live TF sim test timed out once under load (2026-12-24)

**Severity:** low
**Status:** moot as a separate item: the same test as BUG-073 (`livetf.test.js` CC-2 Extend), reworked since (`c6e3204`, `e65167c`, `c0c5639`); no recurrence in `tests/reports/flakes.log` after 2026-12-24 18:04; folded into BUG-073 (sweep, 2026-12-27)
**Found in:** the live TF sim test (name to be added by the QE)
**Affects:** US-007 (live TF), test reliability
**Found by:** worker-ui, once, during the HD-1/BUG-065 work (via team-lead)
**Owner:** QE

**Description:** The live TF sim test timed out once under load and passed on re-run.

**Sweep (2026-12-27):** folded into BUG-073 (QE).

## BUG-068: An imported session shows only "not confirmed", without the reason that it comes from a file (AD IC-2) (2026-12-24)

**Severity:** low (fail-safe functional gap)
**Status:** fixed on main: `85e2d2c` (the reason for re-confirming imported limits) (sweep, 2026-12-27)
**Found in:** session import and the re-confirm prompt (worker-ui + UX)
**Affects:** US-005 (import), US-002 (safety messages)
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 54, IC-1..IC-4 sign-off), via team-lead
**Owner:** worker-ui (with the UX specialist for the text)

**Description:** An imported session shows only "not confirmed", without the reason that the session comes from a file.

**Fix:** a small flag set on import, so the UX's re-confirm prompt can name the reason.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-069: No UI to enter and confirm a driver's power data (peMaxW, zMinOhm) for SAFE-2 (AD IC-2) (2026-12-24)

**Severity:** low (fail-safe functional gap)
**Status:** fixed on main: `7b4da71` (enter and confirm power data), with `2f75a79` and `391e577` (display and texts) (sweep, 2026-12-27)
**Found in:** routing editor / speaker builder (worker-ui, texts with the AE)
**Affects:** US-002 (routing editor), US-001 (safety: SAFE-2, D-058)
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 54), via team-lead
**Owner:** worker-ui (texts with the AE)

**Description:** There is no UI to enter and confirm a driver's power data (`peMaxW`, `zMinOhm`) for SAFE-2, so the per-driver limit can never be confirmed and only the -20 dBFS cap applies. This is fail-safe and not needed for the owner's next session, because the tops' L_max of -15.1 dBFS is above the cap.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-070: SAFE-2 'driver-limit-below-floor' does not stick; the same driver still plays at -50 dBFS right after the refusal (2026-12-24)

**Severity:** medium (safety defence-in-depth)
**Status:** verified (resolved by construction)
**Found in:** the governor's per-driver limits (`#driverLimits`, worker-engine)
**Affects:** US-001 (safety: SAFE-2, D-058)
**Found by:** quality-engineer, `tests/sim/safe2-v163-qe.test.js` (the last test, parked as todo `TODO_FLOOR_STICKY`)
**Owner:** worker-engine

**Description:** Repro (pure Node): (1) a driver on out 0 has confirmed values peMaxW 7 / zMinOhm 3.2. (2) A chain-check GO arrives with `chainGainDbByOut {0: 60}`, so L_max = -52.5 dBFS. (3) A -34 dBFS program is correctly refused with `driver-limit-below-floor`. (4) Straight after that, on the same governor with no re-arm, `check()` of a -50 dBFS program on out 0 returns ok.

**Root cause:** `#driverLimits` only runs with a consumed GO (programs above -35 dBFS). The governor does not keep the knowledge that this driver has no safe level at all, so ladder-range programs (-50 to -35 dBFS), which need no GO, still reach it.

**Expected:** once a consumed GO has shown L_max < -50 dBFS for a driver, every program on that output is refused until a new GO shows a gain that is safe (or a re-arm with changed data).

**Context:** at the owner's reference gain (+22.56 dB) the owner tops have L_max -15.1 dBFS, so the owner rig is not affected today. This is about a chain gain far above the reference, or a very weak driver. Everything else in v1.63 passes the QE's independent tests: ranges, plausibility, warnings, and the floor boundary at exactly -50 dBFS.

**Close condition:** the parked test `TODO_FLOOR_STICKY` becomes a real test and passes.

**Fix:** worker-engine: the driver limit no longer depends on a session-held GO gain; it is recomputed statelessly from the policy constant at every check, so the refusal needs no memory.

**Verified:** Advocatus Diaboli (`docs/challenges.md` section 55): resolved by construction; `safe2-v163-qe` passes 7/7 including the formerly parked test. SAFE-2 constant-only is AD-signed.

## BUG-071: After a watchdog trip, "Repeat level ladder" stays enabled while the governor is disarmed; the watchdog banner is stale (2026-12-24)

**Severity:** medium (usability during live; fail-safe)
**Status:** fixed on main: `202f95e` (start buttons carry the watchdog re-arm reason; stale banners cleared) (sweep, 2026-12-27)
**Found in:** Setup level ladder controls and stop banners (worker-ui)
**Affects:** US-002 (safety UI, live use)
**Found by:** quality-engineer, live session 2026-12-24 (details in `tests/reports/live-2026-12-24-d057-ladder.md`, local)
**Owner:** worker-ui

**Description:** The watchdog disarmed at 12:26:05 and the safety check reset (checked null), but the ladder button stayed enabled with no disabled reason. The owner's click did nothing visible ("looks like a lockup"); the way out was to run the safety check again. After run 3 (ladder-nonlinear), `audio.stopReason` was still 'watchdog' with run 2's `stoppedAt`, and the watchdog banner was still or again shown. Also: the ladder button label read "-50 -> up to -45" while the level was -20 dBFS (and the ladder ramped to -20).

**Expected:** while disarmed, the ladder button is disabled with "Run the safety check again (output was disabled by ...)"; stale stop banners and state are cleared when a new run starts; the label shows the real planned top.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-072: E-70c classifies low-SNR ladder steps as 'ladder-nonlinear' / 'sudden-onset' instead of a "too quiet" verdict (2026-12-24)

**Severity:** medium (wrong verdict; fail-safe)
**Status:** moot: the owner deleted the 'ladder-nonlinear' and 'sudden-onset' stops (`ladder.js:594`, `:684`: data only now) (sweep, 2026-12-27)
**Found in:** E-70c ladder checks (worker-engine; the AE for the rule)
**Affects:** US-001 (level ladder, live use)
**Found by:** quality-engineer, live session 2026-12-24 (`tests/reports/live-2026-12-24-d057-ladder.md`, local)
**Owner:** worker-engine (the AE decides the rule and the code)

**Description:** Run 3: "+2.7 dB of gain gave 0.4 dB at the mic", with gainDb -40.3 (energy), i.e. about 2 dB over the room; cInDb -80.7 (coherent in-band, below the room's broadband level); slopeCheck 'energy'. The idle broadband room level swung -64...-83 dBFS within 1.5 s (LF-dominated). LAS rose +11.7 dB while broadband rose +5 dB at -36 dBFS output. Runs 1 and 2 gave 'sudden-onset' at in-band -93 / -92 dBFS at the -50 dBFS hold.

**Expected (per D-060; the fix is in einmessen, not in the owner's setup):** low SNR before coherent presence must not produce any stop. The ladder keeps ramping under the electrical safety layer, judges only after presence, and reports a low margin plainly if presence comes late. "Move the mic closer" is not the prescribed remedy.

**Related, not yet a defect:** H2, a capture-worklet lag feeding the watchdog; a bench check was proposed to worker-engine. It is filed only once measured.

**Sweep (2026-12-27):** moot (worker-engine and the AE).

## BUG-073: Unit tier red once and green on re-run, no reproducible test name (2026-12-24)

**Severity:** low
**Status:** open (cause named: virtual-clock timing under load; test hardening pending)
**Found in:** unit tier (test unknown)
**Affects:** test reliability (a flake is a defect per test plan section 1)
**Found by:** Advocatus Diaboli (about 12:1x), the change manager (at load about 37) and worker-ui (11:54), via team-lead
**Owner:** QE (when it recurs: find the load-sensitive test)

**Description:** The unit tier was red once and green on re-run, seen three times by three agents, with no reproducible test name.

**Candidates (worker-engine):** the timing tests "interim BUG-016" and "livetf Extend". They failed at a machine load of 27-33 and pass alone, 28 of 28. Not yet confirmed as the red tests behind the three sightings.

**Confirmed (QE, from `tests/reports/flakes.log`, 12:20 UTC):** the red tests are `tests/unit/engine/interim.test.js:124` (BUG-016) and `tests/unit/engine/livetf.test.js:296` (CC-2 Extend): virtual-clock timing under load. Fix direction: make both independent of load (as for BUG-034 and BUG-066).

**Sweep (2026-12-27):** still true, low (QE): `interim.test.js:124` (BUG-016) only got sim speed 5 (`a02e4d3`); neither it nor the livetf Extend test was made independent of load; no sighting since 2026-12-24 in `flakes.log`, which is weak evidence because local full tiers rarely ran; the hardening goes into a later harness set.

## BUG-074: tests/py/test_serve_telemetry: connection reset in the serial py tier (2026-12-24)

**Severity:** low
**Status:** fixed on main: `b0705b8` (a 413 or a connection reset is accepted; test-side) (sweep, 2026-12-27)
**Found in:** `tests/py/test_serve_telemetry` (serial py tier); passes 6 of 6 alone
**Affects:** test reliability
**Found by:** worker-engine (about 12:00), via team-lead
**Owner:** QE

**Description:** A connection reset occurred in the serial py tier; the test passes 6 of 6 when run alone.

**Fix:** the QE, test-side: for the oversized body, 413 or a connection reset is accepted; 3 runs in a row pass.

**Sweep (2026-12-27):** fixed (QE).

## BUG-075: Measurement watchdog rule (c) takes its expectation from the ladder's room-dominated broadband P_c (2026-12-24)

**Severity:** medium (a false trip is fail-safe; the follow-up is not for today's run)
**Status:** fixed on main: `3f9dd52` (the measurement's rule-(c) expectation uses the room's p95 as its floor, `ambientP95Ms` in planParts/contParts; rule (c) is suspended for ladder programs, EE-1); live verification pending (sweep, 2026-12-27)
**Found in:** measurement watchdog rule (c), expectation from the ladder (worker-engine; the AE proposes the rule)
**Affects:** US-001 (live measurement; false trips)
**Found by:** AE / team-lead
**Owner:** worker-engine (AE rule, AD review)

**Description:** Watchdog rule (c) for a measurement takes its expectation from the ladder's broadband P_c. That value is room-dominated when the margin m is below +10 dB, so a room swing (+20 dB, as in run 2) can false-trip a measurement.

**AE proposal:** expectation = max(P_c, room p95) + 10 dB, with the absolute limits unchanged.

**Note:** if today's measurement false-trips, link it to this defect.

**Live evidence (2026-12-24 15:14, session a9cd7045, via the QE):** a Main L ladder at m about -0.5 dB: at -32.3 dBFS the broadband mic RMS jumped +24 dB while the coherent level stayed flat, and rule (c) tripped ('mic-rms-expected'). This is the known E-70e gap (EE-1, E-70e (1) v1.79: rule (c) active only while present and m >= +10 dB). The mislabel of the stop is BUG-078.

**Sweep (2026-12-27):** fixed (worker-engine, the AE).

## BUG-076: The chain check needs an exact fader match to the reference, so a hand-set fader always gives NO-GO (2026-12-24)

**Severity:** medium (product defect: fix the tool, not the setup)
**Status:** moot for her flow: the chain-check GO path it concerned is deleted by decision (D-068); the product's GO-file pull path (`adapter.js:399`, `:583-594`, `:661`) still exists, but the strict policy names no GO file, so only a test policy can use it; close it with the engine's removal of that path (worker-engine, after BUG-134) (sweep, 2026-12-27)
**Found in:** the chain check (`tests/live/` chain tool) and the engine's reference comparison (D-057)
**Affects:** US-001 (live runs above -35 dBFS: the chain attestation); D-032 (setup-agnostic)
**Found by:** the live session 2026-12-24 (via team-lead)
**Owner:** worker-engine / QE (architect and AD decide the rule)

**Description:** The chain check needs an exact fader match to the reference, so a hand-set fader (about +/-0.3 dB) always gives NO-GO. Today the owner had to take a new reference instead. Owner context: "I can't set the faders precisely." Per the rule "fix the tool, not the setup", the tool has to tolerate this.

**Fix direction (to be decided by the architect and the AD):** a fader tolerance: quieter is OK, louder is bounded, and SAFE-2 uses the bound; mutes, FX and routing stay exact.

**Sweep (2026-12-27):** moot (architect, AD, worker-engine).

## BUG-078: After a watchdog (c) trip the ladder stop is labelled 'sudden-onset' although the coherent level did not jump (2026-12-24)

**Severity:** medium
**Status:** moot: the 'sudden-onset' relabelling was deleted with the stop (`ladder.js:751`); `3f9dd52` had already fixed the labels (sweep, 2026-12-27)
**Found in:** the ladder's stop labelling after a watchdog trip (worker-engine)
**Affects:** US-001 (level ladder messages); related to D-060, BUG-072
**Found by:** quality-engineer, live run 2026-12-24 15:14:31 (session a9cd7045; telemetry `tests/live/out/telemetry-a9cd7045....jsonl`)
**Owner:** worker-engine

**Description:** After a watchdog (c) trip the ladder stop is labelled 'sudden-onset' ("+19.3 dB within 1 s ... the watchdog stopped it") although the coherent level did not jump (flat at -78.8 dBFS while the broadband rose +24 dB, from -69 to -44.8 dBFS at -32.3 dBFS output; an uncorrelated room noise, below the -25 dBFS absolute limit).

**Expected:** 'sudden-onset' only if the coherent level jumped; otherwise a room-transient code.

**Note (QE correction):** the underlying false stop (rule (c) not suspended at a margin m < +10 dB, so a room transient trips the watchdog) is not a defect against the built scope. It is the known E-70e gap (EE-1, E-70e (1) v1.79), tracked with BUG-075, which is in progress. Link any further case there. **Also:** `ladder.delayMs` 98.3 ms is explained by worker-engine as the intended measured correlation lag (chain plus device latency): no defect. A UX note: if it is shown to the owner, it should say that it includes the device latency.

**Sweep (2026-12-27):** moot (worker-engine).

## BUG-079: The owner's rig is hard-coded in `safety-policy.js` (violates D-032, "einmessen is universal") (2026-12-24)

**Severity:** medium
**Status:** open (design owner: the architect)
**Found in:** `src/engine/io/safety-policy.js`
**Affects:** US-001 (safety policy), D-032 (setup-agnostic), D-057 (reference), architecture section 3.1 (trust model)
**Found by:** the owner (via team-lead)
**Owner:** the architect (design), then worker-engine

**Description:** `safety-policy.js` hard-codes the owner's rig: `chainReferenceSha` (a fingerprint of the owner's chain), `chainReferenceGainDbByOut` (the owner's per-output reference gains) (D-057). That violates the rule that her rig is only the test profile (einmessen is universal, D-032). The owner's point (her exact words name her interface and her virtual device and are omitted here): which interface and which virtual device her rig uses is a detail of her setup, and einmessen should not even know about it.

**Fix direction:** per-setup data (per output device and channel), with the trust model kept (architecture section 3.1).

**Another leak (found by worker-design, via team-lead):** `src/contracts/golden/topology-owner.json` (the owner topology) is in `src/`, plus `owner_*` helper names in `tests/py/unit/test_design_topology.py`. worker-design moves it to `tests/fixtures/rew-reference-topology.json` with neutral names (lane: design; worker-engine reviews).

**More leaks (worker-design, via team-lead):** `src/contracts/golden/make-golden.mjs` generates the owner topology (rig values in `src/`); `predict-result-position.json` and `verify-comparison.json` carry her tops' driver id and her crossover label; `docs/architecture.md` line 650 names `topology-owner.json`. **Direction:** the golden test vectors move to `tests/fixtures`, or use a neutral made-up topology (for example a 2.1 at 120 Hz), with nothing rig-specific under `src/`. **Owners:** worker-engine, after S2 part 1 (not tonight); the architect fixes architecture section 650; worker-design does the `topology-owner.json` move once the change manager has re-staged lane/design.

**Open part (deferred by worker-engine):** the owner's mic sensitivity value in `tests/unit/engine/spl.test.js` and `tests/unit/ui/spl.test.js` must be neutralised before the repo goes public.
**Ruling (team-lead, to the QE):** the committed rig-leak check must be structural, not a list of her values; an optional deny-list lives in an uncommitted local file.

**Widened (team-lead):** the owner's virtual-device and audio-interface labels are in product code: `safety-policy.js` (the strict policy's output label pattern and the mic deny pattern), `sim.js` (its default output label) and `mock-adapter.js` (its strict pattern and the mock device labels). **Design (the architect):** the agent allow-list moves to the per-machine profile, and with no profile agents get no output device. **Owners:** worker-engine and worker-ui, with AD review; built after the morning. It must be done before going public.

**Architect's ruling and the QE's sweep (architecture section 19.4):** rig data means her units and choices (device labels, the mic serial and her mic's sensitivity/gain, speaker/group names, her crossover / high-pass / protection / roll-off values, amplifier and DAC models) and any default that assumes her equipment; a product or format name used generically is not rig data. **Remaining instances, by owner (all after the morning session):** worker-engine: `safety-policy.js` (to the section 19.4 machine profile), `sim.js`, `cal.js`; worker-ui: `mock-adapter.js`, `splverify.js`, `export-filters.js` (the special-cased legacy group name becomes a generic title-case rule); worker-design: `spectra.py`; the AE: engine-spec and design-spec; the AD: `challenges.md`. `architecture.md` is clean (ab45a40) and the goldens are clean (the QE's static test). The QE's private deny-list is at `tests/fixtures/private/rig-denylist.json` (uncommitted).

**Rulings (team-lead, from the QE's sweep):** her speaker group name in `src/store/export-filters.js` is a real instance; the sim and mock device and mic labels are already in; the mic model name in `cal.js`, `splverify.js` and `spectra.py` is fine where it names a supported cal-file format (a product feature for a common mic), not her unit; her serial, sensitivity and gain must not be there.

**Progress:** the golden cleanup (the goldens and mic-cal values neutralised; worker-engine plus worker-design's py patch) is on main as `a1d0d2a`, committed after BUG-092 (`2c29889`). The rest (device-label rules in product code, the instances by owner above) is still open.

**Ruling (team-lead):** `cal.js` is not clean: its silent fallback default mic gain (used when the header has none) is a default that assumes her equipment (the architect's ruling). After the morning worker-engine removes the silent default: no header gain means ask the user or refuse. The sim output label stays until the section 19.4 profile work and the owner's answer.

**Noted (paused by the freeze):** the sim device labels show a rig-specific virtual-device name in product code (the BUG-079 class); for now the QE crops the README hero screenshot to hide it.

**Decision D-068 (2026-12-25, with BUG-112):** her chain constants (the reference fingerprint, the per-output gains and the attestation URL in the strict policy) move out of the code; **decided by the owner (2026-12-25): the chain gain is an optional per-output field in Setup, stored with the topology, and there is no local profile file**; an output without that field takes the 'unknown device' path (SG-6, start at most -50 dBFS, the black-box cap, strictRamp, the watchdog). The sim and mock device labels become neutral. Owner of the change: worker-engine, after engine-fix lands.

**Leftovers (quality-engineer, 2026-12-25):** two test files outside the QE's lane still carry the owner's device names: `tests/unit/ui/topology.test.js` (line 7 a device id and the label 'BlackHole 16ch', and line 366 the same label; owner worker-ui) and `tests/unit/store/codec.test.js` (line 19 an output label 'BlackHole 16ch' and an input label 'UMIK-1'; owner: worker-ui, as for the other file; team lead, 2026-12-25). Suggested neutral fixtures, as the QE's files now use: 'Example Interface 16ch', 'example-out-16', 'Example Mic'. The QE's own files are clean (`tests/lib/confirm.js` neutralised in `d7d93e6`).

**Sweep (2026-12-27):** fixed in code (architect): the device lock went in `89f228c` and the chain sha, gains and URL left the policy in `4d17dae`; main's `src` has no deny-list value left. Still open: the empty chain-attestation plumbing (`chainAttestationUrl` / `Sha` in `safety-policy.js` and `adapter.js`), which goes with the GO-path removal in worker-engine's next set, and one doc line in `architecture.md` (the architect's `lane/arch`, since landed). Mic-model mentions in `spectra.py:13` and `cal.js:100` are cal-file header-format examples, allowed.

## BUG-080: Session telemetry silently switches off at the server's 32 MiB file cap (2026-12-24)

**Severity:** medium
**Status:** the `serve.py` half fixed on main: `10c314f` (QE: rotation at 32 MiB, 128 MiB total cap), but BUG-132 (the cap counts the rotated parts) is open; the poster half is BUG-133 (worker-ui) (sweep, 2026-12-27)
**Found in:** the telemetry poster (worker-ui) and `tests/serve.py` (QE)
**Affects:** US-001 / US-002 (live-run evidence: a long session silently loses telemetry)
**Found by:** team-lead (a long live session)
**Owner:** worker-ui (poster) and the QE (`serve.py`)

**Description:** The session telemetry hit the server's 32 MiB per-file cap after about 2 hours (about 18 MiB per hour at 4 records per second, even while idle). The server answers 507, and the poster then switches off for good, so a long session silently loses telemetry.

**Fix direction:** rotate files, or warn visibly, and lower the idle rate.

**Recurrence (QE, 2026-12-25):** the telemetry file silently stopped at its 32 MiB cap twice (the QE rotated it by hand both times). The defect is still open; it is a recurring item for the list.

**Two parts (QE, 2026-12-25):**
(1) QE half, DONE (commit request with the change manager, main only, for the S2 re-freeze): `tests/serve.py` rotates the file to `.part<N>.jsonl` at the 32 MiB cap and keeps accepting; the 128 MiB total cap stays. Tests are green.
(2) worker-ui half, QUEUED for after the morning (team-lead): the idle record rate is too high (about 18 MiB per hour), and the page's poster switches telemetry off for good after any non-2xx; it should retry or back off, and say so.

**Sweep (2026-12-27):** partly fixed.

## BUG-081: `src/design/presets.json` carries the owner's rig as product defaults (same class as BUG-079) (2026-12-24)

**Severity:** medium (not on tonight's path; it affects every design for other rigs)
**Status:** fixed on main: `fe43319` (the presets carry no rig values), pinned by `tests/py/unit/test_design_no_rig.py` `test_presets_have_no_rig_values`; method versus rig is the AE's call (sweep, 2026-12-27)
**Found in:** `src/design/presets.json` (worker-design)
**Affects:** US-003 (design pipeline), D-032 (einmessen is universal); same class as BUG-079; the owner rule in `CLAUDE.md` "NEVER let the owner's setup leak into the code"
**Found by:** worker-design (assigned to worker-design by the orchestrator; the AD reviews for R9)
**Owner:** worker-design (with the AE for method vs rig, the architect for the schema)

**Description:** The presets carry the owner's rig as product defaults: channels L/R/Sub (legacy); crossover fcHz 200 / order 4; subHighpass fcHz 22 / order 8; phaseCorrection rolloffTopHz 38 / fitLoHz 27 / slopeDbPerOct 40 (her amp's subsonic at 28 Hz); correction/level bandsHz main 150-12000 / 250-10000 and sub 30-250 / 32-180; alignment.bandHz 90-400 (= 0.45/2 x her 200 Hz crossover). A design without a topology silently assumes her rig.

**Fix:** the presets keep only method values; the rig values go into the owner profile / test fixture; without a topology the design does not refuse: per D-065 every output is treated as a black-box full-range channel (one common level, no crossover, alignment or all-pass assumptions; correction bands come from the measured response, F-81c on an open edge, never from presets); a speaker topology is optional extra knowledge that enables more; A8 runs from the fixture, bit-exact.

**Related (worker-design, for worker-ui after tonight):** until the presets are cleaned, a design straight from the preset without `params.topology` fails for a single Main L take with "no channel for driver 'R'". The UI's design service must always resolve the session topology into `params.topology`, never use the bare preset.

**Second leak (found by worker-design, via team-lead):** `src/ui/services/design.js` `resolveParams` falls back to hard-coded crossover and high-pass values (`LEGACY_EDGES`) for old sessions. Owner: worker-ui, after S1. **Fix direction (D-065):** no fallback rig values: `LEGACY_EDGES` is replaced by black-box params (each output one black-box full-range channel), and there is no refusal.

**Update (D-065, 2026-12-24):** the earlier fix direction ("'topology-required' plus a prompt") is superseded: without a topology every output is a black-box full-range channel (pure room correction); architecture sections 4.2 and 11.2. The architect, AE and worker-design adapt BUG-081; worker-ui adapts the Setup flow (topology optional, off by default).

**Sweep (2026-12-27):** fixed (worker-design).

## BUG-082: A single main with stimulusHpHz 100 always measures 'invalid' / 'no-valid-drift-channel', even in a clean room (2026-12-24)

**Severity:** high (blocks the goal: tonight's Main L measurement would be invalid however loud or quiet the room)
**Status:** open
**Found in:** engine measurement of a main with a 100 Hz stimulus high-pass (`planChannels`, drift/analysis; worker-engine; the AE for the method)
**Affects:** US-001 (measurement of the owner's tops, protection HP 100 Hz, BUG-060); the GOAL
**Found by:** quality-engineer, dress rehearsal `tests/sim/rehearsal-qe.test.js`
**Owner:** worker-engine (the AE for the method)

**Description:** A single main with `stimulusHpHz` 100 always measures 'invalid' / 'no-valid-drift-channel', even in a clean room (`quietRoom(ROOMS.default)`, ladder confirmed, blocks 2). The same run at HP 40, 60 and 80 gives ok / 'good'. The owner's tops have the confirmed protection HP of 100 Hz (BUG-060) and `planChannels` passes it, so every scenario of the rehearsal fails at this point: the ladder confirms at -30 dBFS, then the measurement is invalid and the card says 'Poor'.

**Repro:** `node --test --test-name-pattern="rehearsal finding" tests/sim/rehearsal-qe.test.js` (red).

**Note:** the "+12 dB during the measurement" fault case is not discriminating until this is fixed.

**Sweep (2026-12-27):** fixed per the AE (the method fix is the v1.94 drift-band rule in analysis, `646048e` and the `analysis.js:547` sibling fix; since `17f553d` an undeterminable drift is the note 'drift-uncertain', never 'invalid'; her live P1 and P3 with the tops' 100 Hz high-pass measured fine); still to confirm: worker-engine re-runs the `tests/sim/rehearsal-qe` finding when a slot is free.

## BUG-083: The browser replays a capture quantum, giving a capture-gap (E-17a) (2026-12-24)

**Severity:** high
**Status:** fixed, live verification pending (QE page rehearsal and the morning session)
**Found in:** capture path on the WebAudio adapter (worker-engine)
**Affects:** US-001 (the live ladder and measurement)
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-engine

**Description:** A capture-gap at the live ladder came from the browser replaying a quantum (related to BUG-056).

**Fix:** worker-engine, E-17a.

**Fix:** committed in 441df92 (replay de-dup, worker-engine), AD-OK'd.

**Sweep (2026-12-27):** still true, live verification only (worker-engine): the dedupe is in the capture assembler and the sim `replayQuantum` test passes; a live or loopback page run with replays has to confirm it.

## BUG-084: The sequence attestation did not cover the L to R step (pullChainAttestation saw only the GO file) (2026-12-24)

**Severity:** high
**Status:** verified (page, same rehearsal on 2c29889; the live session is the final check)
**Found in:** `pullChainAttestation` (worker-engine)
**Affects:** US-020 (one attestation per sequence), US-001
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-engine

**Description:** The one attestation for a sequence did not cover the step from Main L to Main R: `pullChainAttestation` saw only the GO file and not the sequence attestation. Under D-061 the owner attests; the sequence must carry over.

**Fix:** committed in 441df92 (the attestation across the plan, worker-engine), AD-OK'd.

**Page-verified** by the same rehearsal run on `2c29889` (14/14).

## BUG-085: The idle mic-limit trip under the tightening stops the waiting ladder (a D-062 violation) (2026-12-24)

**Severity:** high (it stopped tonight's run)
**Status:** verified (page, same rehearsal on 2c29889; the live session is the final check)
**Found in:** mic absolute limits under the MP-2 tightening (worker-engine)
**Affects:** US-014 (D-062: room noise never stops anything), US-017
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-engine (the AD reviews, section 98)

**Description:** While the ladder is waiting (idle), the tightened mic limit trips on the room and stops it. Room noise must never stop a ladder (D-062).

**Fix:** committed in 441df92 (the idle mic limits, worker-engine), AD-OK'd (section 98 criteria).

**Page-verified** by the same rehearsal run on `2c29889` (14/14).

## BUG-086: The SPL display uses only the 1 kHz offset, so Z under-reads; REW reads about 4 dB higher (2026-12-24)

**Severity:** medium
**Status:** fixed on main: `0103c0f` (E-61a, the cal-curve shape in the SPL meter and per-band SPL, clamped to +-12 dB), its latency follow-up `fdd1b27` (BUG-103), and the Z difference resolved by the two Z variants (`769f7f2`); the live match with REW was within 0.1 dB (BUG-101 verification) (sweep, 2026-12-27)
**Found in:** SPL readout (engine live path, E-61/E-80)
**Affects:** US-015, US-028 (the dB SPL readings)
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** AE (spec), worker-engine

**Description:** The SPL display uses only the 1 kHz offset of the calibration, so the Z reading under-reads for broadband signals. REW reads about 4 dB above einmessen. The steady-pink LAeq check against REW is pending.

**Update:** the 4 dB above is the state before the E-80 fix (BUG-101). After the fix the Z reading is still off, now in the other direction: see BUG-106.

**Sweep (2026-12-27):** fixed (the AE, worker-engine).

## BUG-087: The calibration "Load" button is swallowed by Playwright's file-chooser interception (2026-12-24)

**Severity:** low
**Status:** moot for the product: Playwright's file-chooser interception is a test-harness issue, and the UI has the calibration paste fallback since (sweep, 2026-12-27)
**Found in:** Setup, microphone calibration load (worker-ui)
**Affects:** US-028 (load the calibration)
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-ui

**Description:** In the Playwright browser the file-chooser interception swallowed the "Load" click, so no calibration could be loaded.

**Fix:** a drag-and-drop and a paste fallback.

**Sweep (2026-12-27):** moot (worker-ui).

## BUG-088: The UI ladder cannot select channels (2026-12-24)

**Severity:** medium
**Status:** fixed on main: `7225e08` (ladder channel choice; merged via `9de80d0`) (sweep, 2026-12-27)
**Found in:** Setup, level ladder controls (worker-ui)
**Affects:** US-002, US-020 (the sequence), US-001
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-ui

**Description:** The UI ladder cannot select which channels to run, which the sequence (Main L, Main R, Sub) needs.

**Progress (worker-ui, via team-lead):** built on `lane/ui` and with the change manager. Limitation: a new ladder replaces the previous ladder result (one engine handle per run), so separate single-speaker ladders do not add up. Morning rule: tick all speakers and run ONE ladder; use a single-speaker ladder only to re-check one speaker, then measure just that one. Post-M6 backlog (worker-engine and the AD, it touches the joint step): ladder results from separate runs combine.

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-089: The spectrum shows dBFS although a calibration is loaded (2026-12-24)

**Severity:** medium
**Status:** fixed on main: `441df92` (the live spectrum in approx. dB SPL with a cal; live 2026-12-24) (sweep, 2026-12-27)
**Found in:** dock and dashboard spectrum (worker-ui)
**Affects:** US-021, US-022, US-028 (the calibration state), D-052
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-ui

**Description:** The spectrum is drawn in dBFS even with a calibration loaded; with a calibration it must show approx. dB SPL (D-052).

**Fix:** the spectrum in dB SPL when a cal is loaded, in commit 441df92 (worker-ui).

**Sweep (2026-12-27):** fixed (worker-ui).

## BUG-090: About 80 console 404s from the GO-file poll under D-061 (2026-12-24)

**Severity:** low
**Status:** moot for the page: the GO-file poll is gone (D-068; the strict policy names no GO file, so no polls and no 404s); the engine's GO-file pull path is removed with BUG-076's removal (sweep, 2026-12-27)
**Found in:** the chain-check GO-file poll (worker-ui / worker-engine)
**Affects:** console cleanliness (the QE's console checks), D-061
**Found by:** the live session of 2026-12-24 evening (via team-lead)
**Owner:** worker-ui / worker-engine

**Description:** Under D-061 there is no GO file, and the poll keeps asking for it: about 80 console 404s.

**Sweep (2026-12-27):** moot (worker-ui, AD).

## BUG-092: After the ladder, the Measure start is refused with 'chain-attestation-required': the sequence attestation does not reach the measurement in the page flow (2026-12-24)

**Severity:** high (it blocks the S1 page rehearsal and the goal: no take, no result card)
**Status:** verified (page rehearsal on 2c29889)
**Found in:** the page flow from the ladder to the first measurement (the attestation handover: worker-engine's sequence attestation and worker-ui's flow)
**Affects:** US-020 (one attestation per sequence), US-001, US-002; the GOAL (S1 rehearsal); related to BUG-084
**Found by:** quality-engineer, the S1 page rehearsal on commit 441df92
**Owner:** worker-engine and worker-ui

**Description:** The ladder (L/R/Sub plus the joint step, one attestation) passes. The following Measure start is refused with 'chain-attestation-required', so there is no take and no result card. The sequence attestation does not reach the measurement in the page flow. BUG-084 was committed in 441df92 (attestation across the plan) and AD-OK'd, but the page rehearsal shows the measurement step is still not covered.

**Close condition:** the S1 page rehearsal passes through to a result card with exactly one attestation.

**Verified (page):** the QE's page rehearsal on the frozen build `2c29889` passed 14/14 (the live tree is frozen at `2c29889`; the morning gate is met).

## BUG-093: On main, a tweeter or HF-only driver can get full-band pink at levels it may not survive (AD section 103 addendum) (2026-12-25)

**Severity:** high
**Status:** moot as written: the owner deleted the hf-only checks; the black-box cap BB-1 (`BLACK_BOX_CAP` in `adapter.js`) is on main; whether the rest of the S2 package (BB-2, BB-3, SB-1) is complete is moot with the deletions (sweep, 2026-12-27)
**Found in:** the governor's output rules on main (worker-engine)
**Affects:** US-001 (safety: speaker protection), US-025 (black-box default), US-019; the public-readiness list
**Found by:** Advocatus Diaboli (`docs/challenges.md` section 103 addendum), via team-lead
**Owner:** worker-engine and the AD

**Description:** On main a tweeter or an HF-only driver can get full-band pink at levels it may not survive: (i) on an output marked 'sub', up to -35 dBFS; (ii) on an output declared as a full-range main without protection data, up to -20 dBFS, because the main identity rule passes it.

**Fix:** the S2 package (BB-1, BB-2, BB-3 plus SB-1).

**Scope of the risk:** not a blocker for the owner's morning freeze: her rig has no HF-only drivers, and the tops carry the confirmed HP. The frozen build is safe for the owner's rig only.

**Public readiness:** until the S2 package lands on main, the README must warn "don't use with separately wired tweeters or passive-crossover-less HF drivers"; the change manager's public-readiness scan item includes that warning.

**Sweep (2026-12-27):** moot (worker-engine).

## BUG-094: Flaky test "BUG-016: the sim streams capture chunks in virtual real time" fails under full-tier load (2026-12-25)

**Severity:** low
**Status:** open (worker-engine, after the morning gate)
**Found in:** `tests/unit/engine/interim.test.js` (the BUG-016 streaming test)
**Affects:** test reliability (a flake is a defect per test plan section 1); it must not become a test we learn to ignore
**Found by:** the full tier runs: it failed twice tonight (`lane/engine-s2` a2c3f62, and the main merge 9de80d0 at 29 s) and passes alone (via team-lead)
**Owner:** worker-engine

**Description:** Under full-tier load the test fails; alone it passes. Either the timing assertion is too tight under load, or the run really is slow.

**Related:** BUG-073, whose named candidates included this same test (`interim.test.js:124`, "BUG-016"); this is a recurrence. Fix direction as for BUG-034, BUG-066 and BUG-073: make the assertion independent of machine load (count chunks and virtual time, not wall-clock), or establish that the run really is slow.

**Recurrence (change manager, 2026-12-25):** in the commit of the docs (`1f4ff5f`) the unit tier failed 760/1 on the first run, on this test, at a load average of 15; the rerun was 761/0.

**Sweep (2026-12-27):** still open, to verify (worker-engine): `interim.test.js:124` is unchanged and no recent failure is known; the QE's `flakes.log` would settle it.

## BUG-095: The S2 position watch costs about 17 ms of main thread per channel every 0.5 s during a measurement (2026-12-25)

**Severity:** medium-high (raised: the ladder-phase tasks reach about 180 ms on both builds, about 20 ms under the gate's 200 ms heartbeat; originally a low-to-medium performance item, harmless at 1x on the owner's Mac)
**Status:** open; partly improved by engine-095 (landing); three gaps over 200 ms remain in the governor's `check()` (below)
**Found in:** the S2 position watch on `lane/engine-s2` (worker-engine)
**Affects:** US-001 (multi-position measurement, M3); test reliability
**Found by:** team-lead (via a profile)
**Owner:** worker-engine, with the AE for a cheaper search that keeps the Z values comparable

**Description:** The position watch costs about 17 ms of main thread per channel every 0.5 s during a measurement: about 3.5 % CPU live, and more with more channels. It is harmless at 1x on the owner's Mac, but it starved the sim at speed 10: the BUG-016 streaming test (BUG-094) goes red on `lane/engine-s2`; it is now mitigated by running that test at speed 5.

**Related:** BUG-094 (the flaky BUG-016 streaming test).

**Fix direction:** a cheaper search that keeps the Z values comparable (the AE agrees the method).

**Follow-up (worker-engine's measurement, via team-lead):** a long main-thread task can eat into the gate's 200 ms heartbeat. The position watch is now split one channel per task, so the p99 lag is about 66 ms. The ladder's joint-step per-channel loop still runs as one task and needs the same split. Follow-up for worker-engine, **medium, before any rig with more than 3 channels** (this part is safety-adjacent because of the heartbeat; it may need the AD's look).

**Update (team-lead, 2026-12-25):** raised to medium-high. The ladder-phase tasks reach about 180 ms on both builds, about 20 ms under the gate's 200 ms heartbeat. worker-engine attributes and splits them after the morning.

**Reopened (the AD's analysis of gate 51841212154, via team-lead; the AD's analysis, not a lane regression):** the heartbeat send gaps are 172 to 207 ms during the ladder on main code (main-thread work of 150 to 200 ms, p95 159 to 172 ms). The gate mutes the output at the heartbeat limit, and on slower machines the watchdog then trips. The safety layers are right and stay. **Owner:** worker-live profiles and names the tasks; the fix goes to the code's owner (worker-engine or worker-ui). **Target:** heartbeat send gap p99 under 120 ms on the CI runner. **Gate check (the QE adds it):** FAIL at a gap of 200 ms or more, WARN at p99 of 120 ms or more. Related: BUG-116 (the `SafetyGovernor.check` scan), BUG-124 (capture-late), BUG-115.

**Causes named (worker-live's profile at 4x CPU on the CI runner, runs 51845252959, 51846616456 and 51846566393; via team-lead):** every heartbeat gap above 200 ms is one of three engine ladder tasks on the main thread: the ambient stats FFT, the presence checks (including the first-use FFT plans) and `shortP`. The same on main and on both ui-main builds. **Engine fix (worker-engine, its next set after engine-bb):** move the ladder analysis into the engine worker and pre-warm the FFT plans. **UI side (worker-ui, in the ui-main set):** BUG-127's dock fit adds a periodic forced layout, and the topbar's MutationObserver forces layout on every header text change. **Target unchanged:** heartbeat send gap p99 under 120 ms and no gap of 200 ms or more at 4x CPU.

**engine-095 lands as an improvement (team lead, 2026-12-26):** at 4x CPU the p99 heartbeat gap is 96.6 ms against the 120 ms target, and the gaps over 120 ms fall from 15 to 6. **Remaining cause:** three gaps over 200 ms remain, all in the governor's `check()` during `play()`: `signalShapeIssues`' rfft (up to 94 ms at 4x CPU), `#withRamp`'s buffer build (101 ms for the joint set) and `scanBuffer` (22 to 65 ms). The next step touches the safety path, so worker-engine brings a proposal to the team lead first. The bug stays open until no gap reaches 200 ms at 4x CPU.

**Progress (team lead, 2026-12-26): engine-loop `c577572` lands.** The ladder's pink programmes play as one looped, pre-rotated period, and the governor scans them analytically (an equivalence test against a full scan; the AD OK'd it; the loopback capture comparison shows lag, z and the confirmed level unchanged). At 4x CPU the whole ladder now passes, joint step included, for the first time (main stopped on the Sub before). **Still open:** the measurement start (a 559 ms task at 4x CPU: `buildProgram` 134 ms, `scanBuffer` 107 ms, the fft 89 ms, `createChunkNodes` 43 ms) and about 70 ms of the Dock's `programSpectrum` rfft during the ladder. **Owners:** worker-engine, with worker-ui for the Dock.

**See BUG-135 (high):** on a slower machine (the CI runner, no throttling) the measurement start blocks about 300 ms, the gate trips and no take is stored.

**Update (2026-12-26):** on main's `7b4b4c0` code, unthrottled on CI, takes were stored in 2 of 3 runs; run 51955440860 tripped the gate in S1 (345 ms) and S2 (226 ms). The class stays open: see BUG-135 and BUG-136.

**See BUG-147 (medium):** at 4x CPU, S1 intermittently trips the gate during the ladder's ramp starts, on main (runs 52051870190, 52057177728; run 52049322693 stored the take).

## BUG-096: The first merged-tree sim run on 7335e89 hung (2285 s against about 305 s normally), the rerun was green (2026-12-25)

**Severity:** medium
**Status:** fixed (in the live build 5eeccc8; verification: S1 19/19 and her S2 session fully green on the rehearsal)
**Found in:** the sim tier on the merged tree `7335e89`
**Affects:** test reliability; possibly a real defect (an await that never settles) from the task split
**Found by:** the change manager's full tier run (via team-lead)
**Owner:** worker-engine

**Description:** The first merged-tree sim run on `7335e89` hung: 2285 s against about 305 s normally, with no result count. The rerun was green. The cause is unknown: either machine load, or a real await-never-settles path introduced by the task split (BUG-095 follow-up).

**Next step:** worker-engine checks the code path; the change manager keeps full logs from now on. Promote to a high defect if it recurs or the path is confirmed.

**Update (team-lead, 2026-12-25):** it is present in the build frozen at `7335e89` as a hang / fail-open that only triggers if a position check throws, so it is rare. A second freeze with the WS-A/B/C fix follows once it is rehearsed.

**Fix (team-lead, 2026-12-25):** the position watch always settles and fails closed (WS-A/B/C, AD section 106), in commit `5eeccc8` (the live build, `7335e89` plus this fix). The original question (a hung sim run on `7335e89`, 2285 s) was about a possible await-never-settles path; this removes it. The rehearsal basis: S1 19/19 and her S2 session fully green.

**Sweep (2026-12-27):** fixed, as recorded (live build `5eeccc8`).

## BUG-097: A normal take can end 'position-check-missing': the plan does not make every take long enough for each speaker's first position-check window (2026-12-25)

**Severity:** low (a small item)
**Status:** moot: 'position-check-missing' is a note, never an end state (`measure.js:152`, `position-watch.js:9` and `:143`), so a take is never refused for it (sweep, 2026-12-27)
**Found in:** the measurement plan (worker-engine); proposed by the UX specialist
**Affects:** US-001 (multi-position measurement, the S2 position check)
**Found by:** the UX specialist, via team-lead
**Owner:** worker-engine

**Description:** The measurement plan should make every take long enough for each speaker's first full position-check window (the sub needs 4 s), so that a normal take never ends up 'position-check-missing'.

**Update (worker-engine, via team-lead):** the shortest normal measurement already runs far longer than 4 s after the ramp, so a normal take cannot be too short. **Next step:** one test (worker-engine, after the morning) confirming that the shortest plan the UI can start completes the position check on every output, the sub included. If it does, close this defect as not needed.

**Sweep (2026-12-27):** moot (worker-engine).

## BUG-098: With a calibration loaded, the level gauge in the Safety & Level panel still shows dBFS RMS (2026-12-25)

**Severity:** medium
**Status:** fixed on main: `ee3475f` (with a cal loaded, the Safety & Level gauge's main figure is "approx. x dB SPL (Z)", `src/ui/components/meter.js:18`, `state/spl.js:91`) (sweep, 2026-12-27)
**Found in:** the Safety & Level panel's level gauge (worker-ui)
**Affects:** US-015 (levels in dB SPL), US-028 (the calibration state), US-002; D-063 and D-052; related to BUG-089
**Found by:** the owner, in the live session of 2026-12-25 (via team-lead)
**Owner:** the UX specialist (decides the display), worker-ui (builds it)

**Description:** With a calibration loaded, the level gauge in the Safety & Level panel still shows dBFS RMS. She expects dB SPL there too (D-063: "use actual loudness"), like the spectrum since BUG-089.

**Display question (for the UX):** dB SPL as the main figure, with the dBFS level, in which the safety caps are expressed, as the second line? The safety limits stay in dBFS (D-063 electrical layer).

**Decided (UX, ux-spec v1.139; with worker-ui for after BUG-101/102):** with a calibration the level gauge shows "approx. x dB SPL (Z)" as the main figure; the second line shows the mic input in dBFS RMS and peak; the bar and its limit marks stay in dBFS, because the safety limits are electrical. The SPL is only right once BUG-101's constant is fixed.

**Sweep (2026-12-27):** fixed (the UX, worker-ui).

## BUG-099: The live telemetry lacks the input settings and SPL warning fields needed to diagnose SPL issues (2026-12-25)

**Severity:** medium
**Status:** open (after the live session)
**Found in:** the live telemetry (D-059): the engine events and the UI poster
**Affects:** US-027 (telemetry), US-015 and US-028 (the SPL readings); BUG-086
**Found by:** the AE, via team-lead; the owner's SPL gap in the live session of 2026-12-25 (einmessen 28.9 against REW 38.0 dB(A)) could not be decided from telemetry
**Owner:** the QE and worker-engine

**Description:** The telemetry lacks the fields needed to diagnose SPL issues. Add `capture.inputSettings` (noise suppression, auto gain control and echo cancellation as `getSettings` reports them), `rawInputOk`, `splStatus` / `splWarnings` (mic-gain-unknown, mismatch), the input device label and `micChannel`, logged at the session start and on any change.

**Context:** the owner's SPL gap live today (einmessen 28.9 against REW 38.0 dB(A)) could not be decided from telemetry.

**Sweep (2026-12-27):** still true (QE, worker-engine, worker-ui): `src/ui/services/telemetry.js` and `src/engine/telemetry.js` post none of `capture.inputSettings`, `rawInputOk`, `splStatus` / `splWarnings` or `micChannel`; it joined worker-ui's telemetry set with BUG-133, with the field list sent to worker-ui.

**UI part (worker-ui, 2026-12-27): `6b6b0bc` on `wui/set3`, not on main yet.** The page posts a flat, stable record `{ v: 1, t, ui: { input: { open, label, micChannel, rawInputOk, echoCancellation, noiseSuppression, autoGainControl, channelCount, inputSampleRate, splStatus, splWarnings } } }`. Every field is always present (null or an empty list when unknown). It is posted at the start and again on every change (input reopened or changed, SPL status or warnings changed), without repeats. The tests use a neutral fixture with no device values. The engine's own 4-per-second record is unchanged; if the QE or worker-engine want these fields there too, that is their file. The entry stays open until the set lands on main.

## BUG-100: The SPL meter's weighting cannot be switched to Z or C: the control is not visible (2026-12-25)

**Severity:** medium
**Status:** fixed for the full dock (`ee3475f`); incomplete for the compact dock strip, see BUG-111 (open)
**Found in:** the SPL meter (the monitor dock and dashboard SLM)
**Affects:** US-002 (D-042 SPL meter), US-010 (SPL tile: weighting A/C/Z and time F/S), US-015
**Found by:** the owner, live (via team-lead): she could not compare dB(Z) with REW
**Owner:** the UX specialist and worker-ui

**Description:** The SPL meter's weighting cannot be switched to Z (or C), because the control is not visible, so she could not compare dB(Z) with REW.

**Expected:** the SLM has a visible A / C / Z weighting choice, and the S / F time weighting shown next to the value.

**Decided (UX, ux-spec v1.139; with worker-ui for after BUG-101/102):** visible "A, C, Z" and "Slow, Fast" segmented controls under the SPL figure (dock and dashboard), so she can match REW; in the strip dock the weighting letter is a cycling button.

**See also BUG-111:** the controls decided here are missing in the compact dock strip at viewport heights below about 900 px, which is the owner's real viewport; BUG-111 is the open defect for that.

## BUG-101: E-80 uses a nominal mic sensitivity that is 8.99 dB off from REW's convention, so every SPL reading is 8.99 dB low (2026-12-25)

**Severity:** high (it affects every SPL figure)
**Status:** verified (live, on build 4ae5c87)
**Found in:** `cal.js` (one constant) and engine-spec E-80
**Affects:** US-015, US-028 (all dB SPL readings), BUG-086, BUG-099; D-052
**Found by:** the AE's live diagnosis (via team-lead); it explains the owner's gap of einmessen 28.9 against REW 38.0 dB(A)
**Owner:** worker-engine (the constant); the AE (the spec and the verification)

**Description:** E-80 uses a nominal mic sensitivity of -18 dBFS where REW's convention is -26.99 dBFS (= -30 + 3.0103; REW's dBFSAt94dBSPL for her file decomposes exactly as -30 + 3.01 + Sens Factor). So all einmessen SPL readings are 8.99 dB low.

**Fix:** one constant in `cal.js` (worker-engine), after the live session. The AE records E-80 as provisional, verified by the steady-pink LAeq comparison (|delta| <= 0.5 dB, plus a repeat 10 dB quieter within 0.3 dB).

**Safety:** the fix raises the readings (the safe direction). Tonight relative mode is forced, so the dBFS limits are unaffected. **Side effect (the AE):** E-93's room-fallback judgement was made on the low readings; recheck it.

**AE spec (engine-spec v1.110 to v1.113):** S_nom -18 -> -26.99 dBFS (reproduces REW's convention exactly; sigma = +1 confirmed; her room now reads about 38 dB(A)). Verification: steady pink at about 70 dB, REW A-weighted Leq over 10 s against einmessen's LAeq over 10 s: |delta| <= 0.5 dB verified; a repeat 10 dB quieter within 0.3. Gain rule (v1.110): S_nom shifts 1:1 with the header AGain; AGain != 18 is display only; no AGain means no SPL unless the user enters the gain. BS-1 (v1.111): (b)_eff = min(-25 - tightening, dBFS(hard stop - 4)), about 91 dB SPL (-34.4 dBFS) for the room profile, tighten only. E-93 recheck (v1.113): the earlier "mic reads low" came from this constant error.

**Acceptance (AE, 2026-12-25; sim/unit, no owner needed, before the next live session):** (a) for a UMIK header (synthetic Sens Factor, AGain 18) the derived dBFS-at-94 equals REW's formula (-30 + 3.0103 + Sens Factor) within 0.001 dB; (b) every SPL readout uses the same offset: the SLM (LAS/LAF/Leq/LCpeak), the RTA bands, the room-noise figure and the ladder's room dB(A); checked against one synthetic signal, all within 0.1 dB of each other. **Live verification (one owner step, 2 minutes):** steady pink (the REW generator or Main L) at about 70 dB; REW's SPL meter A-weighted Leq over 10 s against einmessen's LAeq over the same 10 s; |delta| <= 0.5 dB closes BUG-101 and sets splVerified; a repeat 10 dB quieter must agree within 0.3 dB; if a delta of about 3 dB remains, it is the REW dBFS convention: the AE adjusts by exactly 3.01 dB and re-checks.

**Rule change (AE, E-80 v1.116/v1.117; replaces the gain rule of v1.110 "no AGain: no SPL unless the user enters the gain"):** no AGain in the header: assume 18 dB as REW does, with a visible note 'gain-assumed-18'; an unreadable AGain: 'unsupported-gain'; no sensitivity: 'no-sensitivity'. **Acceptance addition:** her real calibration file gives -28.3677 dBFS at 94 dB SPL, within 0.001 dB. Parked (proposal, not built): a mic-gain entry field on the calibration card (the engine keeps `MicCal.userGainDb` internally; no UI uses it).

**Condition EF-2 (AD, R10): met on `0b2ab73`:** E-80 v1.116: a missing AGain assumes 18 dB with a visible note; her real calibration file gives -28.3677 dBFS at 94 dB SPL within 0.001 dB. BS-1 also on the final hash: the mic limit (b) only goes down, never above -25, survives arm, and is reset only while disarmed; the ladder-loud, mic-headroom and verify stops use `micRmsAbsDbfs`.

**Verified live (owner, 2026-12-25, :8765, build 4ae5c87, mic only, no sound output; 4ae5c87 is main's hash):** "REW and einmessen measurements within a tenth of a dB. Differences in decay though." The levels agree with REW within 0.1 dB, inside the +/-0.5 dB acceptance; the decay difference is filed as BUG-103.

## BUG-102: The ladder freezes at the second program; errors are swallowed instead of surfaced with their real reason (2026-12-25)

**Severity:** high (it ended today's live session without a measurement)
**Status:** mitigated (fails closed, now naming the reason 'ladder-stream-failed'); open. It closes when the cause is named (her next run's 'ladder-stream-failed' reason, or a reproduction) and is covered by a test; one passing live run does not close an intermittent bug (team lead, L-P24)
**Found in:** the level ladder's second program (the live WORKER analysis path); the error handling around it
**Affects:** US-001, US-020 (the sequence), US-014; the GOAL
**Found by:** the live session of 2026-12-25 (via team-lead)
**Owner:** worker-engine (the AD's LC-1 for the rule)

**Description:** The ladder freezes at the second programme. The root cause is the AD's LC-1: the ladder only rises while the checks are alive (it needs the live checks to keep running). Errors are swallowed and not surfaced with their real reason.

**Fix direction:** per the AD's LC-1, and errors surfaced with their real reason instead of being swallowed. **Why it slipped through (corrected by the QE):** the page rehearsals already use the Worker client (`ladder.js` picks 'worker' whenever Worker exists); only the QE's Node harness runs inline. The untested piece is the WebAudio ADAPTER (AudioWorklet capture to MessagePort, the gate worklet, real scheduling), whose check payloads reach the UI's `onRamp` callback, where worker-engine located the throw.

**Proposed test (QE, awaiting the team-lead's go; nobody builds before it):** a `?audio=loopback` mode: the real WebAudio adapter with its output wired into an in-browser simulated room, and that room's output fed in as the mic. Nothing reaches a speaker, there is a test-only output identity, and the "Simulated room" banner shows. worker-engine builds it (AD review); the QE adds the e2e mode and the L to R freeze repro.

**Loopback mode builder (team-lead):** worker-live builds the `?audio=loopback` mode, with worker-engine and the AD reviewing; the QE adds the e2e mode.

**Conditions for the final hash of `lane/engine-fix` (AD, R10):** EF-1: a 'checks-stalled' stop latches (disarm) and re-arming is one click, but it does NOT end the session attestation; stops that can mean a chain change (watchdog, coherent onset or position, chain-changed, refusals) still clear it. EF-3: the early-stop (HOLD-1) hold ends with the programme, with no continuation after `early`, with a test. Low item (not blocking, `f9086fb`): a duplicate measurement-stream id in the worklet overwrites without closing the old port; close first if the id exists.

**Cause of her 12:01 and 12:03 failure (worker-engine's check of her telemetry, via team-lead; it corrects the earlier link to BUG-120):** in both runs L did not early-stop (it confirmed through the slope), so BUG-120 is NOT the cause. R's programme played to its end, then the step aborted ("did not complete") with one ladder record: R's capture stream failed silently at R's start. That path is addressed by BUG-115 (re-run quanta tolerated in the ladder), the multi-stream worklet fix and BUG-102 (fail-closed, now with the reason 'ladder-stream-failed'). BUG-102 stays open as "mitigated" until her next live run either passes or names the reason.

## BUG-103: The SPL meter's time weighting decays differently from REW (2026-12-25)

**Severity:** medium (the levels are correct; how the reading moves is not)
**Status:** latency part fixed on main `b8fb2ca` (BUG-103 filter latency; the live check is parked until the owner is back at the rig); remainder: the minimum-phase cal shape is an owner proposal (no owner until she says yes), see status.md
**Found in:** the SLM time weighting (`src/engine/live/slm.js` and the E-80/SLM spec)
**Affects:** US-010 / D-042 (the SPL meter), US-015; the owner compares the meter with REW
**Found by:** the owner, live on :8765 (build 4ae5c87, mic only): "REW and einmessen measurements within a tenth of a dB. Differences in decay though."
**Owner:** worker-design (reassigned by team-lead, 2026-12-25, to unserialise worker-engine; includes E-61c, the filter hop); worker-ui only if the cause is in the on-screen value (E-61b suspect 1); the AE wrote the rule and the acceptance test (E-61b)

**Description:** The SLM time weighting decays differently from REW. Likely cause, to be confirmed: Slow/Fast is not implemented as IEC 61672 exponential time weighting (tau = 1 s for Slow, 0.125 s for Fast), but as a window or block average, or with a different tau.

**Acceptance test (AE):** a step response: after a tone-burst stop, the level falls at 4.34 dB/s for Slow and 34.7 dB/s for Fast.

**Open question to the owner (asked by the team-lead):** whether einmessen decays faster or slower than REW, and whether Fast differs too; the answer will be added here.

**First look by the AE (read-only, `src/engine/live/slm.js`; cc worker-engine):** the time weighting already matches IEC 61672: an exponential on the squared weighted signal, alpha = 1 - exp(-1/(tau*fs)), tau 0.125 s for Fast and 1 s for Slow, with no block average; that gives 4.34 and 34.7 dB/s by construction. So the visible decay difference most likely comes from the E-61a calibration-shape FIR (linear phase, about 0.35 s latency): einmessen's reading reacts later than REW's when a sound starts and stops, with the same slope but shifted. A second candidate: any UI-side smoothing or peak-hold on the readout; the AE found none in `services/live.js`, but worker-ui should confirm. **Rule and acceptance test: engine-spec E-61b (`lane/spec` commit 01fd6c0).** Slope test: a 1 kHz tone for 5 s, then silence; on the published readout the decay from -3 to -23 dB must be 4.34 +/- 0.2 dB/s (Slow) and 34.7 +/- 2 dB/s (Fast) (linear fit, R^2 >= 0.99); report the onset delay. Burst test: a 200 ms burst reads -7.4 +/- 1 dB (Slow) and -1.0 +/- 1 dB (Fast) relative to the steady level. Run both with the calibration-shape filter on and off. If the slope passes but she still sees a lag: the filter becomes minimum phase (about 20 ms latency; E-61a already allows that). **Her answer decides it:** if einmessen decays later with the same speed, it is the latency; if it decays at a different speed, it is the time weighting or UI smoothing.

**Updated defect line (AE):** the engine time weighting is IEC-correct (exponential, tau 1 s and 0.125 s). The slower decay comes after it: most likely smoothing, easing or hold on the displayed number (worker-ui), else a second readout path. Rule and test in engine-spec E-61b: decay 4.34 +/- 0.2 dB/s (Slow) and 34.7 +/- 2 dB/s (Fast) on the displayed value, a 200 ms burst at -7.4 and -1.0 dB, with the calibration shape on and off. Owners: worker-engine (the test), worker-ui (the display). This revises the earlier first look, which put the most likely cause on the calibration-shape FIR latency.

**Likely single cause found in the code (AE, `calshape.js`; spec E-61c, `lane/spec` `c4e1d6b`):** the calibration-shape FIR runs in 0.34 s blocks, so the SLM steps about every 0.34 s and lags about 0.5 s; that reads about 2 dB high during a Slow decay, i.e. it "decays slower". **Rule E-61c (also the owner's request that the readout update 5 times per second):** filter hop at most 0.1 s, readout at least 5 Hz, latency at most 0.3 s; it is not a UI throttle (the UI runs at 15 fps and the engine at 20 Hz). **Owner:** worker-engine, after BUG-102. All causes stay hypotheses until the comparison rig (see BUG-106) delivers.

**Cause confirmed in simulation (audio-engineer; worker-design's SLM rig, lane/slm-rig `9686a8e`, reviewed and approved to run):** with the cal-shape filter on, einmessen's value steps every 0.34 s, lags 0.50 s and reads +2.1 dB high 0.5 s after a drop; Fast with G reads +17 dB at 0.5 s. The Slow slope itself is correct at 4.2 dB/s. With the filter off: 0.085 s steps, 0.08 s lag. A and Z levels match their definitions within 0.1 dB. So E-61c stands: worker-engine shortens the filter hop to 0.1 s or less, or goes minimum-phase, after BUG-102. Not yet verified on the rig live.

**Verified live (audio-engineer, the live rig interim, 2026-12-25):** the readout fix is confirmed: 0.085 s per update.

## BUG-104: The Dashboard STATUS card still shows "Ladder (valid 30 min)": the deleted 30-minute ladder staleness is still in the code (2026-12-25)

**Severity:** low
**Status:** fixed on main: `bbc5042` (worker-ui: the texts, the constant and the 30 s re-check deleted, with `ladder-no-expiry.test.js`) and `e910cce` (the UI gate fails on any time-based validity text); verification pending: the QE's next gate (reconciled against git, 2026-12-27)
**Found in:** the Dashboard STATUS card text (preview build 18d728f, sim)
**Affects:** US-020 / US-010; the owner's decision that the 10-minute and 30-minute timers go
**Found by:** quality-engineer (screenshot `/tmp/qe-hero-18d728f/einmessen-dashboard.png`)
**Owner:** worker-ui (the UI texts, the constant and the re-check); worker-engine only for two stale comments in the engine; the UX edits the spec example

**Description:** The owner deleted the ladder's 30-minute staleness; the Dashboard STATUS card still shows "Ladder (valid 30 min)", so the timer (or its text) is still in the code.

**Update (worker-ui, found by team-lead in the QE's gate screenshots of main `9d2cfba`):** the dashboard status read "Ladder (valid 30 min)", and the Setup ladder chip's tooltip read "valid for another N min". The engine dropped the 30-minute staleness in `b3c4396`, but the UI countdown (`selectors.js` `LADDER_VALID_MS`, `components/ladder.js`) and the spec's section 10.2.3 example stayed. The fix, `lane/ui-main` `bbc5042`, deletes the texts, the constant and the 30 s re-check, and adds the test `tests/unit/ui/ladder-no-expiry.test.js`; the UX edits section 10.2.3. The engine's comments at `ladder.js:16-17` and `:90` still say "expires after 30 min": stale comments only, worker-engine's.

## BUG-105: The dock spectrum says "No sound from the mic yet" while the LAS next to it shows a live level (2026-12-25)

**Severity:** medium (two readings disagree on the same screen)
**Status:** moot for live: a sim-at-20x artefact (the live worker was saturated and the dock's fine-RTA subscription never arrived; the same cause as BUG-134); it does not happen at real-time speed; the engine's skip-to-newest rule (E-103, v1.141) should remove it at 20x too, not re-checked (sweep, 2026-12-27)
**Found in:** the dock spectrum empty state versus the SLM, Design view at the end of S2 (preview build 18d728f, sim)
**Affects:** US-002 (D-041/D-042 dock), US-021/US-022
**Found by:** quality-engineer (screenshot `/tmp/qe-hero-18d728f/einmessen-design.png`)
**Owner:** worker-ui

**Description:** In the Design view the dock spectrum says "No sound from the mic yet. Open audio in Setup, or check that the mic is connected." while the LAS next to it shows a live 41.9 dB(A). The two disagree.

**Sweep (2026-12-27):** moot for live (worker-ui).

## BUG-106: After the SPL fix the Z reading is about 6 dB too low (2026-12-25)

**Severity:** medium (the dB(A) level agrees with REW; the Z reading does not)
**Status:** decided by the owner (2026-12-25): a Z variant switch, IEC Z the default, plus a REW-compatible wide-band Z (US-031); closes with US-031; no change to the IEC Z
**Found in:** the SPL readout in Z weighting (engine live path, E-61/E-80; the cal-curve shape E-61a/E-61b)
**Affects:** US-015, US-028, US-010 (the SPL meter, D-042); BUG-086 was the pre-fix state
**Found by:** the owner, live on :8765, build 4ae5c87 (after the SPL fix): "Oh, and the Z reading is now 6dB too low."
**Owner:** worker-design (reassigned by team-lead, 2026-12-25; from the SLM rig's data), with the AE for the spec (E-61d)

**Description:** After the E-80 fix (BUG-101, verified live on 4ae5c87) the Z reading is about 6 dB too low against REW. BUG-086's "REW reads about 4 dB above" was the pre-fix state. The weighting of the 0.1 dB agreement in the live check was not stated by the owner.

**Spec E-61d (AE, `lane/spec` `c4e1d6b`):** A matches, Z reads about 6 dB low against REW; the cause sits below about 100 Hz: our 10 Hz high-pass, the +/-12 dB calibration clamp, or the hold below the calibration file's range. Target: LZ equals REW within 0.5 dB. The variant is decided by worker-design's comparison rig (the AE sent worker-design the exact measurement list: rate, decay slopes and lags, Z variants against REW, a 1 Hz to 20 kHz spectrum; the AE reviews its final hash); the implementer comes after the rig data. All causes stay hypotheses until then.

**Status (audio-engineer):** the sim rig shows A and Z match their definitions within 0.1 dB, so the -6 dB needs the live room data (energy below 20 Hz). The live rig run waits only for the AD's REW OK.

**Leading hypothesis (worker-design's synthetic analysis; engine-spec v1.124, lane/spec `5415cd0`):** a definition difference, not an error against IEC. With the committed cal file, einmessen's Z (LR4 high-pass at 10 Hz, the +-12 dB clamp, the hold) is within about 0.5 dB of IEC Z (flat 10 Hz to 20 kHz) in every synthetic room, rumble included; the clamp never acts (max G +5.75 dB); the hold matters only with content below 10 Hz. A -6 dB gap needs a meter that also counts energy below 10 Hz, and REW's SPL meter reports highPassActive: false (infrasound about 25 dB above the pink in 3 to 10 Hz would give about -6 dB). To be confirmed by the rig (1/3 octave from 1 Hz; einmessen vs REW read-only). If confirmed it is an owner question, not a fix (see status.md).

**Confirmed live (audio-engineer, the live rig interim, 2026-12-25):** a large share of the room's energy lies below 10 Hz. REW's Z counts it; einmessen's IEC Z (10 Hz to 20 kHz) does not. The reference computed with einmessen's band matches einmessen, the full-band reference matches REW, and A agrees within 0.06 dB. So it is a definition difference, not an error against IEC. The owner question in status.md is now unconditional. Recommendation: keep the IEC Z, labelled "Z (10 Hz-20 kHz)", with a note that REW's Z is wider.

**The REW-like alternative, concrete (AE, from worker-design's fit on the rig snapshot; evidence once the script and report are committed):** REW's Z behaves like the full cal plus a 1st-order high-pass at about 2 Hz (median +0.02 dB against REW over 23 windows). So the alternative to keeping the IEC Z is an additional wide-band Z from about 2 Hz that matches REW; it is a feature, only on her request. The AE's recommendation is unchanged: keep the IEC Z.

**Numbers from worker-design (via the AE; interim, 8.5 minutes of the owner's rig session, rig and einmessen code on main `333639a`, REW Z/Slow with its high-pass off; tools committed on `lane/slm-rig` `12a5f75`; the final report follows when she closes the tab; the rig-specific values stay out of the repo docs):** einmessen's dB(A) is correct within 0.1 dB of an independent IEC reference; einmessen's dB(Z) reads about 5 dB below REW's (median -5.0 dB over 10 s Leq windows). Fitted: REW's Z equals the full mic cal plus a 1st-order high-pass at 2.02 Hz (per 10 s window 1.5 to 2.4 Hz; the remaining difference only +-0.13 dB over 49 windows). This supersedes the earlier 23-window figure.

**Decided (owner, 2026-12-25):** "Ok, this is a good explanation. A way to switch between IEC and REW would probably help. IEC is the default, of course." The work is US-031: the IEC Z (10 Hz to 20 kHz) stays the default; a REW-compatible wide-band Z (full cal plus a first-order cut at about 2 Hz) is added; a switch chooses. Owners: the AE (E-61d, reviews the method), worker-design (engine, `lane/z-variant`), the UX specialist (texts), worker-ui (UI after engine-fix lands if files overlap). Not on the critical path to her measurement build. BUG-106 closes with US-031.

**Numbers from her complete 25 December comparison session (worker-design, 40.7 minutes, analysed on main `78e68bb`):** REW's Z counts sound down to about 2 Hz (fitted: first order, 2.08 Hz); einmessen's IEC Z starts at 10 Hz and the room has a lot of energy below 10 Hz, so IEC Z reads about 2.6 dB below REW (median over 30 s averages), more in some stretches. The new "Z wide" reading matches REW to within 0.03 dB on 30 s averages (median; worst 0.36 dB); moment to moment it wobbles about 0.5 dB against REW, because REW updates only every 0.2 s. dB(A) and dB(C) match the independent IEC reference within 0.05 dB (A) and 0.4 dB (C) on 10 s averages. Readout speed: einmessen about 12 updates a second, REW about 5. **Open item (for the AE to classify):** while she switched REW between A, C and Fast late in the session, REW's A reading sat about 0.5 to 1 dB higher than einmessen's; not conclusive, because of how the mode switches are recorded; checking it cleanly needs her to leave REW on A for a few minutes (when she is back).

**Sweep (2026-12-27, worker-design):** verified by the full-session numbers on main `78e68bb` (Z wide against REW: median -0.025 dB, worst 0.36 dB on 30 s Leq, n = 46, inside the 0.2 dB gate); BUG-106 closes with US-031's final checks (texts and screenshots, then her OK).

## BUG-107: A STOP pressed between Start and beginExternal does not cancel the ladder start; the ladder plays afterwards (2026-12-25)

**Severity:** medium (a safety-relevant STOP gap, in a short window)
**Status:** fixed on main `b1420b5` (worker-ui, AD binding OK); verification pending: the owner-build gate rehearsal
**Found in:** `src/ui/services/ladder.js`: `runOnce` awaits `getEngine` after Start; a STOP in that window is not seen
**Affects:** US-001, US-002 (STOP must always work; D-051); related to BUG-102 (its join guard itself is fine)
**Found by:** Advocatus Diaboli, on main `1538747` (sent to worker-ui, the owner, via the change manager)
**Owner:** worker-ui

**Description:** The BUG-102 join guard is fine. But a STOP pressed between Start and `beginExternal`, while `runOnce` awaits `getEngine`, does not cancel the start, so the ladder plays afterwards.

**Fix:** a pending-abort hook before the first await, plus a test.

**Scope (change manager, after the AD):** the live tree (`~/hacks/einmessen-live`, :8765) is at `4ae5c87` (moved by the team-lead at about 13:05 local for the owner's mic-only SPL measurement with the SPL fix), not `5eeccc8` as first written. The AD says the defect predates the BUG-102 guard, so `4ae5c87` is likely affected, and `5eeccc8` probably too. The owner knows and is not using the ladder on that build.

## BUG-108: The UI's backstop timer ignores the strictRamp preamble, so a measurement is stopped about 40 s early with "Nothing was saved" (2026-12-25)

**Severity:** high (under strictRamp, which is every agent arming and every arming without the at-rig box, a normal measurement cannot complete)
**Status:** fixed on main `b1420b5` and `f35bd23` (the backstop cap) by worker-ui, AD binding OK; verification pending: the QE's realtime before/after and the owner-build gate rehearsal. `livetf.js:60` was checked by worker-ui: not affected
**Found in:** `src/ui/services/measure.js` lines 272-273 (`beginExternal`), the same in `src/ui/services/verify.js` lines 185-186; the backstop itself is `src/ui/services/audio.js:371`
**Affects:** US-001, US-002, US-012 (measurement and verify under strictRamp); the rehearsal gate
**Found by:** the loopback rehearsal (log `/tmp/qe-loop-95c3628.log`), app `95c3628`; diagnosed read-only by the architect
**Owner:** worker-ui (UI files); the same text went to worker-engine and the team-lead

**Description:** The measurement does not fail to signal its end. The UI's backstop fires too early because it leaves out the strictRamp preamble. `beginExternal({ ..., outputEndsS: 0.3 + tl.preroll/fs + playS })` has no preamble, but the engine prepends one (`src/engine/measure.js:91` computes `preamble = plannedPreamble(...)`; `:102` captures `capFrames + preamble`). Under strictRamp (adapter.js:372, 443) the start is at a power sum of at most -50 dBFS, ramped at 0.6 dB/s (adapter.js:1016-1026, 97): for 3 outputs at -30 dBFS, Sprog = -25.2 dBFS, so startDb = -24.8 dB, a ramp of 41 s plus a 50 ms fade. The backstop (`audio.js:371`, wall clock, `outputEndsS + 2 s`) therefore fires about 40 s before the output really ends: `stopAll('backstop')`, "Output ran past its fixed duration ... Nothing was saved". An added offset: the D-056 chain-attestation pull (engine `measure.js:65`, for runs above -35 dBFS) and the UI's `useChainCheck` happen after `beginExternal` has started the backstop timer, so their latency also eats the margin. The ladder (`ladder.js` UI :207, totalS + 1) and the live TF already include their ramp.

**Why the sim passes:** the sim runs at simspeed=20 in `rehearsal_page.py:22` (default 50, `sim.js:52`), while the backstop is in wall-clock milliseconds, so in sim the backstop is 20 times generous and can never catch this. The loopback clock itself is fine (the QE's clock probe ratio is 1.000).

**Fix (worker-ui):** (a) `outputEndsS = 0.3 + preroll + plannedPreamble(...).preambleS + playS`, with the same call as `plannedDurationS` (also in `verify.js`), as the initial value; and, recommended (b), re-arm the backstop on the engine's first `phase: 'playing'` progress (it comes after the attestation pull and `play()`, carries `preambleS` and is reported at elapsedS 0): `handle.extendTo((totalS - elapsedS) + small margin)`, which removes the pull latency too.

**Tests:** (1) a fast unit test: a UI measure-service test with a stub engine whose `plannedPreamble` returns 41 s and whose `runMeasurement` resolves after preamble + play on a fake clock; assert `stopAll('backstop')` is never called and a result card appears; minimal version: a spy on `beginExternal` asserting `outputEndsS >= preamble + 0.3 + preroll + playS`. (2) The real-adapter path: the sim adapter at speed 1, or the WebAudio loopback at 3 outputs at -30 dBFS under strictRamp (about 75 s; in the heavy rehearsal tier). (3) Test-gap note: any wall-clock timer in the UI is unchecked by sim runs at speed above 1; the rehearsal should run at least one measurement at simspeed=1, or the backstop should run on the adapter's frame clock.

**Owner exposure (team-lead, per the architect):** keep high. The owner is only unaffected if she ticks "I'm at the rig" after a confirmed ladder (preamble 0). With strictRamp, the default, her measurement would hit it as well.

**Independent confirmation (worker-live; the QE's loopback diagnostic `c1a24e6`):** the same root cause found separately: `src/ui/services/measure.js:273` sets the UI backstop (outputEndsS + 2 s, wall clock) from the plan timeline without the governor's ramp preamble, so the run is stopped about (preamble - 2 s) before its output ends; the same pattern is in `verify.js:186`; also check `livetf.js:60`. Repro: `/tmp/worker-live/measure-backstop-repro.test.js` (fails on main `101751f`: backstop 23.7 s, output end 31.7 s, preamble 8.0 s). Not a loopback artefact: the none-sink audio clock measured at 0.99989 times wall time.

**Verified (worker-live):** their repro passes on main `b1420b5` (clean export). Their report is closed as a duplicate of this defect.

## BUG-109: Six unit tests fail on the GitHub runner (4 vCPU): timing and wall-clock assumptions; the unit tier also exceeds 15 minutes (2026-12-25)

**Severity:** medium (it blocks turning CI back on, and CI is meant to be the report for lane hashes)
**Status:** fixed by worker-live on `lane/bug109` `458f3a7` (CI sharded over 4 runners, `ci.yml` back to push '**'; green full run `51805882477`; team lead OK, landing as .github only); verification: CI green on main
**Found in:** unit tier on CI (run 51792388896 on `a2bcc71`; log `/tmp/worker-live/ci-51792388896.log`)
**Found by:** worker-live
**Owner:** worker-live, owner and coordinator (reassigned from worker-engine by team-lead, 2026-12-25, to unserialise worker-engine; it is not on the critical path). For each of the six tests worker-live checks the file's owner: tests in worker-engine's files go to worker-engine with a short note; tests in QE files (qe-*, tests/sim/*-qe) or UI files go to the QE or worker-ui with a short note. Per-test owners below are worker-live's first reading (team lead, 2026-12-25). When CI is green, worker-live switches ci.yml back to push: '**'.

**Description:** six tests assume more CPU or wall-clock speed than a 4-vCPU runner gives:
- E-70e L2b 'the same burst ABOVE -25 dBFS RMS for 300 ms or more: the absolute limit (b) still stops' (worker-engine, QE)
- EE-1 'a loud room burst trips (c): room-transient, never sudden-onset' (worker-engine)
- BUG-016 'the sim streams capture chunks in virtual real time: block events arrive DURING the run' (worker-engine)
- BUG-013/BUG-008 'level check stopped with Esc: the next measurements are OK' (120 s timeout; worker-engine)
- E-70 analysis 'a strict run equals an atRig run without preamble' (120 s timeout; worker-engine)
- US-023 'outputLevelNow follows the governor ramp' (worker-engine, worker-ui)

**Fix:** iterate on each single test (the single-test rule), then one full CI pass; lane/ci gives per-tier steps once it lands. Also bring the unit tier under 15 minutes. A failing safety test must be fixed, not loosened, unless the timing assumption itself is the defect (the test must not depend on the runner's speed).

## BUG-110: The export README names "drv-3" instead of the driver's name (2026-12-25)

**Severity:** medium (the export is the product's deliverable; a wrong label in its README misleads the person loading the filters)
**Status:** fixed on main: `0761966` and `86900ba` (the export README names the drivers, never drv-N; UX reviewed); verification pending: the QE's main_flow (reconciled against git, 2026-12-27)
**Found in:** export README; the QE's main_flow on lane/pages `a2bcc71` and `de8cb43` (same code as main at the time)
**Affects:** US-005
**Found by:** quality-engineer (main_flow), reported by worker-live; the QE agrees it is a product defect
**Owner:** whoever fixed BUG-043 (see its record), otherwise worker-ui, since the README text comes from the UI/store export path; they check whether the design-side metadata or the store's export writer drops the name. Priority: low, but fixed before the next owner build, because she reads that README (team lead, 2026-12-25).

**Description:** worker-live calls it a regression of BUG-043 (an earlier export-README defect); the README shows the driver's id 'drv-3' where it should show the driver's name. Not yet bisected.

**Fix:** use the driver's name; add a test in the export tests (a driver with a name, a README that contains the name and not the id).

## BUG-111: The compact dock strip has no visible A/C/Z or Slow/Fast controls below about 900 px viewport height; two elements are clipped (2026-12-25)

**Severity:** high (it is the owner's morning complaint: she could not switch the SPL weighting to Z; her MacBook viewport is about 1440x780)
**Status:** verified (the QE's owner-build gate on `b17a871`: layout sweep 56/56 at four viewport sizes)
**Found in:** the monitor dock's compact strip (UI), seen on `149acc4`
**Affects:** US-002, US-010, US-015 (D-042 SPL meter); linked to BUG-100 (the same control, decided there, not delivered in this layout)
**Found by:** quality-engineer (the UI gate at other viewport sizes), via team-lead
**Owner:** worker-ui (the UX specialist for the compact layout)

**Description (corrected by the QE, via team-lead):** below about 900 px viewport height the dock collapses to a compact strip. In it, Z is reachable only by clicking the unit text, which cycles A, C, Z (by design, ux-spec v1.139), and there is no Slow/Fast control at all; so nothing visible tells her the weighting can be switched, which is her complaint "the button is not visible". Seen at 1280x720 and 1366x768 (screenshot `/tmp/qe-acz-setup-1366x768.png`, build `149acc4`). The same screenshot shows two clipped elements: the dock strip's text and the "I have just ch..." buttons. BUG-100 was judged from a 1440x900 screenshot, but her real viewport is smaller (see L-P20).

**Decision (team lead, per the owner's complaint):** the compact strip gets visible, labelled A / C / Z and Slow / Fast switches; the hidden cycling by clicking the unit text may stay as an extra. This is a defect fix for a control she asked for (BUG-100), not a new feature.

**Expected:** the A / C / Z and Slow / Fast switches are visible, labelled and clickable at every supported viewport, including 1440x780 and 1366x768; nothing is clipped.

**Tests:** a UI check at 1440x780, 1366x768, 1280x720 and 1440x900 that counts the visible weighting and time-weighting controls and checks that no element's text is clipped; screenshots of each main view at those sizes before the next owner build (L-P20).

## BUG-112: The output choice is limited to BlackHole; no other output can be chosen (2026-12-25)

**Severity:** high (a violation of "einmessen is universal, no dependency on her setup"; with any other interface the tool is unusable)
**Status:** fixed on main in the D-068 set: `395cc2d`, `553aee7`, `9ff0e5c` (device choice with no device-name or channel-count lock; the chain gain as the topology's user-entered per-output field); verification pending: the loopback gate; live verification (her laptop speakers) pending her return (reconciled against git, 2026-12-27)
**Found in:** `src/engine/io/safety-policy.js` (the strict policy) and its enforcement points (below)
**Affects:** US-019, US-025 (no dependency on a concrete setup); BUG-079 (rig names in product code), arch 19.4 (device names out of code)
**Found by:** the owner, live (via team-lead): "not allow me to choose any output but blackhole"
**Owner:** worker-engine (policy and adapters), in worker-engine's ONE change set with the timer removals (WIP `4d17dae` on `lane/engine-fix`, the QE's and worker-ui's patches folded in, one AD review); the QE for the tests that encode the lock and the agent-run route pin in the harness; worker-ui for the texts; the AD reviews (team lead, D-068)

**Description:** the output selection offers or accepts only a BlackHole device. Likely cause: a device-name pattern in the strict safety policy or the UI that is her rig's virtual device (the BUG-079 pattern). Not yet diagnosed; the architect is diagnosing and will send file:line.

**Expected:** any output device the browser offers can be chosen; any limits come from what the user declares about the output (levels, protection), never from a device name. Tests use synthetic device labels; a test must prove an arbitrary label is selectable.

**Diagnosis (architect, read-only, on main `473cecf` and her live tree `4ae5c87`, same engine code):** `STRICT_POLICY` in `src/engine/io/safety-policy.js` hard-codes her rig: `:60` outputLabelPatterns (a fixed virtual-device label), `:61` requiredMaxChannelCount 16, `:58` channels [0, 1, 2], `:65` sampleRates [48000], `:83` a mic deny pattern for the same device name, `:72-80` her chain fingerprint, per-output gains and the attestation URL. Enforced at: `webaudio.js:144` (`open()` refuses 'output-not-allowed', which is what she sees); `webaudio.js:149-154` (the rate and the 16-channel check); `adapter.js:906-908` (the governor check); `adapter.js:410-417` `allowedOutputs()` (every output shown disabled, then `speakers.js:88`). The Setup dropdown (`setup.js:147-149`) lists every device, but opening any other one fails. The test doubles encode it too (`sim.js:56/58`, `mock-adapter.js:10/28/38`).

**Fix direction (architect, for worker-engine):** drop the label and 16-channel lock and the fixed channels and rates from the policy. An unknown device then goes through the already-designed path: unknown chain gain gives SG-6 / start at most -50 dBFS, plus the ladder first, the black-box cap of -35, strictRamp and the watchdog. Her chain constants leave the code (BUG-079): **decided by the owner (2026-12-25, "Exactly. Drop that file."):** the chain gain becomes an optional per-output field in Setup, Speakers and routing, stored with the topology; there is no local profile file. Sim and mock get neutral labels. QE: tests asserting 'output-not-allowed' or 'channel-count' change. This reverses D-026 (the exact BlackHole label), so a decision is needed; it is a safety-policy change (the AD reviews the final hash, R10).

**Added (owner, 2026-12-25, via team-lead):** she is blocked from choosing her laptop's built-in speakers "because it is the default". The "no default device" rule (D-011) wrongly refuses an explicitly chosen OS-default device; its intent was "no silent fallback", not "never the default". In BUG-112's scope for worker-engine: the OS default device may be chosen like any other; only a silent fallback (opening a different device than the chosen one) is refused. D-068 is corrected accordingly. Test: choosing the default device explicitly opens it, and the opened sinkId equals the chosen one.

## BUG-113: The "Verify against REW..." button is in the UI although the owner rejected it (2026-12-25)

**Severity:** medium (a rejected feature that must be deleted; gate before the next owner build)
**Status:** fixed on main `c79adea`; the QE's gate on `b17a871` saw no REW element; verification pending a dedicated check the QE adds
**Found in:** the UI (the "Verify against REW..." button), ux-spec, glossary, and anything in the engine-spec or code that exists only for it
**Affects:** US-015 and US-028 (the REW cross-check is done by the SLM comparison rig under tests/, not in the app); D-052
**Found by:** the owner, live (via team-lead): "should not be there" (she did not ask for it)
**Owner:** the UX specialist (ux-spec and glossary), then worker-ui (the UI and its code); the audio engineer checks the engine-spec for text and code that exist only for the button

**Description:** the owner never asked for this button and wants it gone. Per her rule, a rejected feature is deleted completely, not shelved: removed from the UI, the ux-spec, the glossary, and the engine-spec and code if anything exists only for it. This is a deletion, not a hiding of the button. The REW comparison itself stays a test rig (owner, 2026-12-25: "Build a rig for comparison, don't change and ship the whole app for this"); the rig is not part of the app.

**Expected:** no "Verify against REW" text or control in the app; spec and glossary without it; no code only it uses. A test (or a grep check) that the text is gone. User stories that name the button get the criterion removed (the PM checks the stories once the UX confirms the scope).

## BUG-114: A checks-stalled stop during the P1 measurement never reaches the UI: no result and no failure for 900 s (2026-12-25)

**Severity:** high (a stop that the user cannot see; the page hangs silently during a measurement)
**Status:** fixed on main: `8025d8f` (UI: a safety stop during a measurement or verify run is shown) and `5ceae0f` (engine: the sim's pace release, no false stall under load); verification pending: the gate (reconciled against git, 2026-12-27)
**Found in:** the position watch's new checks-stalled stop (engine) and its path to the UI (to be diagnosed); seen on main `ce96129`
**Affects:** US-001, US-005 (measurement flow); the stall rule E-70e (v1.114) and the position watch (E-94)
**Found by:** quality-engineer (the UI gate on main `ce96129`; log `/tmp/qe-gate-6c3b56e.log`), via team-lead
**Owner:** split: the UI part worker-ui (`lane/ui-main` `3024338`); the engine and sim part (sim pacing) worker-engine, in the one engine change set (`5ceae0f`)

**Description:** in S1 (sim, machine load 16-19), the position watch's new 'checks-stalled' stop fired during the P1 measurement. Afterwards the page showed no result and no failure for 900 s: the stop never reached the UI. Whether the stop itself is a sim-load artefact is under investigation (the stall timer is wall-clock, 2 check intervals, about 1 s, and a loaded sim machine can delay checks); the missing report is a defect either way.

**Expected:** any stop during a measurement, whatever its reason, ends with a visible state within a few seconds: a plain message naming the reason, "Nothing was saved" where true, and the controls back (a failure card, never a silent page). A stall stop in sim under load must not fire spuriously: check whether the timer counts wall-clock against a sim running slower than real time (the BUG-108 class: sim speed against wall-clock timers).

**Tests:** a unit or sim test that forces a 'checks-stalled' stop during a position measurement and asserts the UI shows the stop reason and a re-enabled start button within 5 s; a rehearsal run of S1 at machine load similar to the gate's, with no spurious stall.

## BUG-115: On the loopback path the level ladder stops at -30 dBFS with the capture-dropout stop (2026-12-25)

**Severity:** high (the real WebAudio path cannot complete a ladder; gate before the next owner build)
**Status:** proven on loopback with her fixture on `9c6d9c6` (0 capture gaps in 4 runs, her room green end to end); closed functionally (the AD); live verification stays pending her next run (L-P24)
**Found in:** the loopback (real WebAudio, no-device sink) run of the QE's owner-build gate on main `b17a871`, scenario S1 (log `/tmp/qe-owner-gate-loop.log`)
**Affects:** US-001, US-005 (the owner's ladder, which uses the same WebAudio path); the loopback rehearsal gate (D-049, L-P16)
**Found by:** quality-engineer (the owner gate), via team-lead
**Owner:** worker-live (trace); worker-engine if the fix is in the engine (in its one change set)

**Description:** on the loopback path the ladder stopped at -30 dBFS with the capture-dropout stop. The cause is unknown: the capture worklet under load, or the loopback room node. Not yet known whether the real page on her machine would show it (the loopback adds a synthetic room node); the stop itself is the engine's capture-gap protection working as designed. **Leading suspect (worker-live):** the capture-gap reason 'registered late' (main-thread work longer than the 0.3 s capture lead), which would tie BUG-115 to the same long main-thread tasks as BUG-116; the next run logs the reason string.

**Expected:** the ladder runs to its target through the real WebAudio path without a capture-dropout stop in an otherwise idle gate run; if the machine load is the cause, the gate must run at a load where the real page would not drop either (L-P22: gates do not hold the whole machine, but timing-critical parts may hold it briefly).

**Tests:** the loopback ladder rehearsal (S1) passes on the fixed hash, with the capture-gap statistics in the log.

**Update (team lead):** not reproduced in 2 runs; likely the same long tasks as BUG-116 (a late-registered capture); confirmed once the harness logs the gap reason.

**Cause found (worker-live, judged by the AE; via team-lead):** the gap reason string is 'capture overlap': Chrome re-ran `process()` for a quantum under audio-thread load, and the re-delivered copy had different samples, so the replay de-dup (E-17a) stopped the ladder. This supersedes the 'registered late' suspect above. It is not loopback-only: on a real input the copy may differ too, so it is a live risk of a spurious stop (not a safety risk; it fails closed). **Fix (worker-engine, in its one change set):** the ladder drops the second copy and continues; measurements keep stopping (E-93 later). worker-live's loopback replay (`d684a85`) is held, so the gate keeps exercising the live case.

**Update (gate run 51831933019 on `f261833`, via team-lead):** still red on the loopback path; root cause: a frame-stamp shift in the capture worklet (worker-engine); BUG-122 (the raw code on the chip) was found in the same run.

**Source filed as BUG-123:** after a short early flush the capture worklet stamps the next chunk 128 frames too early; worker-engine's assembler restamp (in engine-fix) handles it for the ladder's check streams only; the AD requires the source fix as a follow-up (BUG-123). Note: worker-engine's commits `a21d434`, `5fc5cc5` and `8fef744` (`lane/engine-fix`) say "bug121" by mistake (the test file `bug121-restamp.test.js`, too; worker-engine's `eb7cd40` renamed it to `tests/unit/engine/bug115-restamp.test.js` and fixed the comments; the history is not rewritten): they are BUG-115's fix (the misstamped chunk is held and placed at its true frames, for the check streams only). BUG-121 stays the AE's black-box defect.

## BUG-116: In the loopback S2 run, position P1 was stopped by gate-heartbeat-missed; the sim runs show main-thread tasks of 232 and 237 ms at the measurement start (BUG-095 class) (2026-12-25)

**Severity:** high (a measurement is stopped by the heartbeat watchdog in the sim at load 8 to 11; gate before the next owner build; same class as BUG-095)
**Status:** fixed on main: `45038ef` (the governor check scans every played sample once), `b472a27` and `bb1e3b5` (the pinning tests); verification pending: the unthrottled gate (S1 and S2, 3 of 3 runs) (reconciled against git, 2026-12-27)
**Found in:** the LOOPBACK run S2 of the QE's owner-build gate on main `b17a871` (log `/tmp/qe-owner-gate-loop.log`): the heartbeat stop; the long main-thread tasks were measured in the SIM runs S1 and S2 (log `/tmp/qe-owner-gate-sim.log`), where they only failed the longtask check; related to BUG-095 (the S2 position watch costs about 17 ms of main thread per channel every 0.5 s) and BUG-096
**Affects:** US-001 (multi-position measurement); the owner-build gate
**Found by:** quality-engineer (the owner gate), via team-lead
**Owner:** worker-live (trace), worker-engine (the fix, in its one change set)

**Description:** in the loopback S2 run, P1 was stopped by 'gate-heartbeat-missed'. In the sim S1 and S2 runs the main thread showed tasks of 232 and 237 ms at the measurement start, at machine load 8 to 11, above the gate's 200 ms heartbeat limit; there they only failed the longtask check. It may be partly a load artefact, but BUG-095 already found that the position watch itself costs main thread per channel, so the engine's own cost is the first suspect.

**Expected:** no main-thread task above the heartbeat limit at the measurement start; the position watch's work is split into slices or moved off the main thread (BUG-095's remedy), and the gate runs at a load where the real page would be fine.

**Tests:** the S2 sim rehearsal passes on the fixed hash with the longest main-thread task below the limit; a unit test of the slicing; the long-task log in the gate report.

**Cause named (worker-live's CPU profile on main `0b70554`, under normal load; via team-lead):** `SafetyGovernor.check` (`adapter.js:933`) inside `play()` (`webaudio.js:329`) does a synchronous full-buffer ramp plus peak/RMS scan: 244 ms at the measurement start and 120 to 158 ms per ladder step. It is a live risk, not only a gate artefact. **Fix (worker-engine, in its one change set):** the check stays complete; only where and when it runs changes (target: no main-thread task of 150 ms or more).

## BUG-118: Pyflakes leftovers in older tests/e2e files, which the static tier does not catch (2026-12-25)

**Severity:** low
**Status:** open (low priority; the number 117 is skipped on purpose: it was withdrawn)
**Found in:** `tests/e2e/live_checks.py:142` (an f-string without placeholders); `monitor_checks.py:16` (an unused `json` import) and `:339` (an unused `idle`); `routing_checks.py:11` (an unused `time` import); `verify_flow.py:13` (an unused `time` import) and `:118`, `:203` (unused `played`, `dpage`)
**Found by:** quality-engineer (via team-lead)
**Owner:** quality-engineer

**Description:** the static tier does not run pyflakes on the older e2e files; these leftovers show up when it is run by hand.

**Expected:** the leftovers are removed; consider running pyflakes in the static tier so new ones are caught (a proposal to the QE, not a requirement).

## BUG-119: With E2E_TOPOLOGY, clean_gate's screenshots overwrite the owner-topology run's (same E2E_HASH folder) (2026-12-25)

**Severity:** low
**Status:** fixed by the QE in `805157e` (landing on main as `c193645`): the screenshot folders are now `<app-hash>-<topology name>`; verification: the next gate run with `E2E_TOPOLOGY`
**Found in:** the QE harness, `clean_gate` with `E2E_TOPOLOGY` set
**Found by:** quality-engineer (via team-lead)
**Owner:** quality-engineer

**Description:** the screenshots of a run with `E2E_TOPOLOGY` go into the same `E2E_HASH` folder as the owner-topology run and overwrite its files.

**Expected:** the screenshots get a topology suffix, so no run overwrites another run's evidence (the team lead's screenshot check of the owner build depends on them).

## BUG-120: Ladder: after the first channel's early-stop hold, the next channel's ramp does not rise on the WebAudio path (2026-12-25)

**Severity:** high (likely the "second speaker" live bug: the level search stops working on the second speaker; gate before the next owner build)
**Status:** fixed on main: `b0856da` (the energy early stop fires only where the confirm gate can pass) and `d25f07f` (test); verification: the L-P24 proof, worker-live's loopback run with her fixture on the final hash (reconciled against git, 2026-12-27)
**Found in:** the loopback (real WebAudio path) ladder, main `c193645` (CI gate run 51823638788 plus 3 local runs; dump `/tmp/worker-live/ladder-loop.json`); suspect: the HOLD-1 hold state (`webaudio-chunk.js` `applyHold` / `pb.holdAt`)
**Affects:** US-001, US-005 (the ladder over all speakers); README "Status" (the known second-speaker problem)
**Found by:** worker-live (via team-lead)
**Owner:** worker-engine (in its one change set)

**Description:** the first channel (Tops L in the fixture topology) early-stops at -50 dBFS (margin 33.7 dB) and is confirmed. The second channel (Tops R) starts 2.3 dB below L at -50 (in-band -53.0), yet at the -35 top its coherent level at the mic is still about -53 dBFS (margin 31.3 dB), so the verdict is 'chain-too-quiet' ("the level rise could not be checked even once", slopePassed null). The room is not the cause: a probe puts the per-channel levels within 3 dB. The sim cannot show it, because there R early-stops too. Hypothesis: the HOLD-1 hold state (`applyHold` / `pb.holdAt` in `webaudio-chunk.js`) carries into the next program's envelope, so the second channel's ramp never rises on the real WebAudio path.

**Expected:** the second and every later channel's ramp rises like the first one's; each channel's program starts with a clean envelope.

**Tests:** a loopback ladder over at least two channels where the first early-stops (the case above) and the second reaches its own stop or the top with a checked slope; a unit test of the envelope reset between programs in the chunk player; the gate's S1 run on the fixed hash.

**Cause found (worker-engine, confirmed by the AE; via team-lead):** the energy early stop fired before any confirmable state: a reverberant tail adds energy but no coherence, so at the start hold the in-band energy margin m was already at +30 while the coherent margin m_coh was below +30 and no slope verdict existed yet; the held level was then refused ('chain-too-quiet', "the level rise could not be checked even once"). The fix (engine-spec v1.126; worker-engine's change set): the energy early stop fires only where the confirm gate can pass (a passed slope verdict, or m_coh at +30 or more); otherwise the ramp continues within every limit. This replaces both earlier hypotheses (the HOLD-1 envelope, and worker-live's 'hold record lost in `ladder.js`', which was a hypothesis from the dump). **Not her morning failure (correction, team lead):** worker-engine checked her 12:01 and 12:03 telemetry: in both runs L did not early-stop, so BUG-120 cannot be the cause of that failure; it is a separate real defect, found on the loopback path and fixed in engine-fix. Her failure is BUG-102 / BUG-115 (see BUG-102). **Closing rule (L-P24):** BUG-120 stays open until a test reproduces her symptom on the loopback path before the fix and passes after it. The proof is worker-live's loopback run with her fixture in the default room on the final hash: the symptom (the next channel gets one check, then a wrong verdict) must be gone.

## BUG-121: The black-box speaker checks fail for a normal undescribed rig in a normal noisy room ('hf-only-unverified', sub identity) (2026-12-25)

**Severity:** medium-high (undescribed black-box outputs, the D-065 default, cannot pass the ladder's black-box checks in a normal noisy room; her rig is described, so it does not gate her build; D-060/D-062: it must work in a normal noisy room)
**Status:** closed by deletion: the black-box checks ('hf-only-output', 'hf-only-unverified', 'sub-unverified') were deleted by the owner's decision of 2026-12-25 (see BUG-131); nothing to fix
**Found in:** the black-box checks in the ladder (BB-2 HF-only check, the sub identity check) in the sim room 'living-room-noisy'
**Affects:** US-025 (black-box default), US-014 (room-noise robustness); D-060, D-062, D-065
**Found by:** audio-engineer (via the AE's message; the team lead has the details)
**Owner:** worker-engine, the AD reviews; the NEXT change set, with the D-064 overrides, not the current one (team lead, 2026-12-25)

**Description:** both checks require detecting a band that the room's noise legitimately hides, so for a normal undescribed rig in a normal noisy room they fail: 'hf-only-unverified' and the sub identity check.

**Fix (AE's verdict, via team-lead):**
1. The sub identity check fails when the 1 to 4 kHz band is absent; fix: an absent band counts at its detection limit (an upper bound): method only.
2. (a) The HF-only check's M band (200 to 500 Hz) is detected too late before the -40 dBFS deadline; fix: a longer M correlation window from -45 dBFS: method only. (b) Move the deadline (to the -35 dBFS cap with a hold) only if (a) is not enough, and then as an owner question; it changes a safety condition, so the AD and the owner first, nothing built before.

**Acceptance (AE):** in 'living-room-noisy', a black-box full-range output and a black-box sub output confirm; a bare tweeter and a main on a sub output still stop.

**Tests:** the black-box checks pass in 'living-room-noisy' and other normal noisy sim rooms, and still stop for a real tweeter (the sim's bare-tweeter fixture); the AD's conditions are written as tests.

## BUG-122: The ladder result chip shows the raw engine code ("capture-gap Tops L") instead of a readable text (2026-12-25)

**Severity:** low-medium (it is a UI text defect: a user sees an engine code, which breaks the rule that every text is for a smart 18-year-old, D-054)
**Status:** fixed on main: `7ad6273` (the ladder grid never shows a raw engine code); verification pending: the gate's raw-code scan (reconciled against git, 2026-12-27)
**Found in:** the ladder result chip in the UI; found by the owner-build gate's raw-code scan on `f261833` (CI run 51831933019)
**Affects:** US-001, US-020 (the ladder); D-054 (no jargon, every text explained)
**Found by:** the gate (quality-engineer), via team-lead
**Owner:** worker-ui, right after engine-fix lands; the UX specialist reviews the text

**Description:** the chip shows "capture-gap" followed by the output name, with a cross mark, instead of a plain sentence that names the cause and what to do.

**Expected:** every ladder stop reason maps to a readable text in the UI (ux-spec section 6.2 pattern); the raw code appears only in the log. The gate's raw-code scan stays and must pass.

**Tests:** the gate's raw-code scan on the fixed hash (no engine code text on any main view); a unit test that every ladder stop reason has a text.

## BUG-123: After a short early flush the capture worklet stamps the next chunk 128 frames too early (the source of BUG-115) (2026-12-25)

**Severity:** high (it is the source of BUG-115, the ladder's capture-gap stop on the real WebAudio path; follow-up required by the AD)
**Status:** fixed on main: `79464eb` (the capture worklet stamps from its own frame clock) and `9b3f9b3`; proven on loopback with her fixture (0 gaps in 4 runs); live verification pending her next run (L-P24) (reconciled against git, 2026-12-27)
**Found in:** the capture worklet (worker-live's probe on `f261833`): after a short early flush of 3072 frames the next chunk is stamped 128 frames too early; the chunk stamps run (1571840, 3072) then (1574784, 128) then (1575040, 4096), where the second should start at 1574912
**Affects:** US-001, US-005 (every measurement path that reads the capture stream); BUG-115
**Found by:** worker-live (the probe), via team-lead
**Owner:** worker-engine (the AD requires the source fix as a follow-up); the AD reviews

**Description:** the worklet's stamping of the chunk after a short early flush is off by one quantum (128 frames). The engine's assembler restamp (in engine-fix, worker-engine) handles it for the ladder's check streams only; the other streams still see the shifted stamp, and the restamp hides the source.

**Expected:** the worklet stamps every chunk with the true frame position; after the source fix the assembler restamp path becomes a counted, never-taken branch (a counter in the telemetry that must stay at zero).

**Tests:** a unit test of the worklet's stamping across a short early flush, using the numbers above (the stamp after the flush is 1574912); a loopback run with the restamp counter at zero.

**Note (team lead):** worker-engine's commits `a21d434` and `5fc5cc5` say "BUG-121" but mean BUG-115 (BUG-121 is the black-box noisy-room defect).

## BUG-124: In loopback the Sub ladder stopped with 'capture-late': the stream registration reached the audio thread 64 frames after its start (2026-12-25)

**Severity:** medium (it fails closed, but it stops a normal ladder; a BUG-095-class main-thread and port latency under load; before her build if it recurs on `9c6d9c6`)
**Status:** fixed on main: `9b3f9b3` (the ladder's check streams start `LADDER_CAPTURE_LEAD_S` = 0.6 s ahead) with `ed9eaf4` and `2ae7040` (tests); verification pending: the loopback gate (reconciled against git, 2026-12-27)
**Found in:** the loopback run, default room, `e0951b7`, run 1 (the Sub ladder); related to BUG-095 and BUG-116 (main-thread work under load) and BUG-115 (the capture-gap family)
**Affects:** US-001, US-005 (the ladder's check streams); the loopback gate
**Found by:** the loopback gate run on `e0951b7` (via team-lead)
**Owner:** worker-engine, a small set after engine-fix; the AD reviews (a safety path: the late-start check)

**Description:** the Sub ladder stopped with 'capture-late': the stream registration reached the audio thread 64 frames after its start, although the main thread's 150 ms lead check had passed. The windows follow tightly when channels early-stop, so there is little slack. It fails closed.

**Fix:** more lead for the ladder's check streams only (for example 0.3 to 0.5 s), never accepting a late start (the AD's rule).

**Tests:** the loopback ladder over all channels with early-stops passes on the fixed hash; a unit test that a registration with a late start is still refused; a count of 'capture-late' stops in the gate log (zero expected). If it does not recur on `9c6d9c6`, it stays here as a low item.

**Gate (team lead, 2026-12-25):** goes before her build.

## BUG-125: In loud rooms, after a green ladder and joint step, P1 is refused: "level ladder out of date: -50 above the joint-confirmed -51.6, limited by mic headroom" (2026-12-25)

**Severity:** medium-high (it fails closed, but a loud room cannot get from the ladder to the first measurement; not her room, which is green end to end)
**Status:** fixed on main: `f31d329` (follow-up: a joint set lowered for another reason than mic headroom gets its note too) and the base set it follows (worker-ui to confirm the base hash); verification pending: the loopback loud-room case (reconciled against git, 2026-12-27)
**Found in:** loopback, default room, `9c6d9c6`; the CI gate run 51835163642 was red on it (worker-live's proof)
**Affects:** US-001, US-005, US-014 (room-noise robustness: it must work in a normal noisy room, D-060/D-062); BUG-124 (same set)
**Found by:** worker-live (the proof on `9c6d9c6`), via team-lead
**Owner:** worker-ui (corrected by team-lead, 2026-12-25: the AD ruled that the governor's refusal is correct and the UI must propose the confirmed joint-step levels as run levels via per-channel trims, never a plan level above the confirmed one); the AD reviews

**Description:** in a loud room, after a green ladder and joint step, the first position P1 is refused with the message "level ladder out of date: -50 above the joint-confirmed -51.6, limited by mic headroom". The measurement level (-50) is above the level the joint step confirmed (-51.6), because the mic headroom limited the joint step; the check treats the ladder as out of date. It fails closed.

**Expected (the AD's ruling):** the governor's refusal stays. The UI proposes the confirmed joint-step levels as the run levels, through per-channel trims, and never a plan level above the confirmed one; the position then runs at the confirmed level.

**Tests:** the loopback loud-room case passes end to end on the fixed hash (ladder, joint step, P1); a UI test that the plan after a headroom-limited joint step never exceeds the confirmed level (the governor's refusal is unchanged); the CI gate's loud room case green.

**How (the AD):** the UI applies the joint-confirmed levels from `ladderSummary(handle).sets` as the run levels; the governor's refusal is right and stays unchanged.

## BUG-126: The stale-stamp limit of 8 quanta has thin headroom: up to 7 stale quanta per batch were observed (2026-12-25)

**Severity:** low-medium (a stop limit with almost no headroom would turn a slightly worse load into a stop; it fails closed)
**Status:** open (worker-engine, with BUG-124; decided: the limit goes to 16 quanta, with the maximum observed per run logged)
**Found in:** the ladder's capture assembler restamp (engine-fix), observed up to 7 stale quanta per batch on loopback (`9c6d9c6`)
**Affects:** BUG-115 / BUG-123 (the stamping); the ladder's check streams
**Found by:** worker-live (the proof on `9c6d9c6`), via team-lead
**Owner:** worker-engine (with BUG-124); the AD agreed the new limit (16)

**Description:** the limit on stale-stamped quanta is 8; up to 7 were observed per batch, so a little more load would exceed it and stop a ladder that is otherwise fine.

**Expected:** a limit with real headroom over the observed maximum (the value is the AD's call with worker-engine), and a counter in the telemetry that shows how close each run came to it. After BUG-123's source fix the restamp path should never be taken at all.

**Tests:** a unit test of the new limit; the loopback runs log the maximum stale quanta per batch.

**Gate (team lead, 2026-12-25):** goes before her build.

## BUG-127: In the normal monitor dock at 1440x780 the SPL block's last line (the calibration badge and notes) is cut off at the dock's bottom edge (2026-12-25)

**Severity:** low-medium (a visible half-cut line on her real viewport; the block scrolls, so nothing is lost; it is the kind of defect the UI gate's screenshot check exists for, L-P20)
**Status:** fixed on main: `de25c6b` (nothing in the normal dock's SPL block is shown half, ux-spec v1.176); verification pending: the UI gate's layout sweep (reconciled against git, 2026-12-27)
**Found in:** the normal monitor dock at 1440x780, the SPL block: the line below the A / C / Z and Slow / Fast rows ("approx. dB SPL (from the cal file)" with the dBFS part, then the cal notes) is cut at the bottom edge of the dock
**Affects:** US-002, US-010, US-015 (the SPL readout); related to BUG-111 (the compact strip at small heights, fixed) and BUG-100
**Found by:** worker-ui (via team-lead); pre-existing
**Owner:** worker-ui; the UX specialist reviews and decides whether the line moves into a tooltip or stays visible

**Description:** at her real viewport (about 1440x780) the visible state of the dock shows a half-cut line at the bottom of the SPL block, below the A / C / Z and Slow / Fast rows. The block scrolls, so the content is reachable, but nothing tells the user and the cut line looks like a fault.

**Expected:** no half-cut line in the visible state at 1440x780, 1366x768 and 1440x900: either the block fits, or the line moves into a tooltip (the UX decides), or the scroll position ends on a whole line.

**Tests:** the UI gate's layout sweep (the four sizes) with a check that no text line is cut at a container's bottom edge in the dock; a screenshot of the dock at 1440x780 in the gate artefacts.

## BUG-128: A small "x ok" chip shows after a watchdog stop (2026-12-25)

**Severity:** low
**Status:** open
**Found in:** the UI after a watchdog stop (from the CI gate run 51841212154, via team-lead)
**Found by:** the gate (via team-lead)
**Owner:** worker-ui; the UX specialist reviews the text

**Description:** after a watchdog stop, a small chip shows a cross mark with "ok", which contradicts itself: a stop that is marked OK. The exact chip text is in the gate artefacts.

**Expected:** after a watchdog stop the chip names the stop in a readable text and does not say "ok" (the ladder-stop texts follow the same pattern as BUG-122: every stop reason has a readable text).

**Tests:** a unit test that the chip after a watchdog stop never shows "ok"; the gate's screenshot of the stop state.

## BUG-129: The ladder ends under the watchdog's stop code for every audio error, gate trips included, and a later error overwrites the earlier one (2026-12-25)

**Severity:** low-medium (a mislabelled stop: no safety impact, but telemetry and texts then name the wrong cause)
**Status:** fixed on main: `ecf2eaa` (the ladder stops with the first adapter error's own code), with the UI texts `dd7f38a` and `8639f27`; verification pending: the gate's stop-reason scan (reconciled against git, 2026-12-27)
**Found in:** `src/engine/ladder.js:293` (the AD's analysis)
**Affects:** US-001, US-005 (the ladder's stop reasons); BUG-122 (readable stop texts), BUG-128
**Found by:** the AD, via team-lead
**Owner:** worker-engine (next small set)

**Description:** `ladder.js:293` ends the ladder under the watchdog's stop code for every audio error, gate trips included, and a later error overwrites the earlier one. So the CI "acoustic watchdog" stops on Tops L were probably gate trips under the watchdog's label.

**Expected:** the stop code carries the first real cause (for example 'gate-tripped' against a watchdog reason); a later error never overwrites the first; telemetry and texts do not depend on the UI reconstructing the order. The UI's ordering logic stays as the display rule.

**Tests:** a unit test where a gate trip is followed by a watchdog error: the stop code is the gate trip, and the reverse order gives the watchdog reason; the CI gate's stop-reason scan names the true cause.

## BUG-130: A described sub's ladder plays sub band only, so a main or tweeter wrongly wired to that output gets bass up to -35 dBFS before the stop (wiring gap) (2026-12-25)

**Severity:** low (the AD, 2026-12-25: not a blocker; a main on the sub output is harmless at -35 dBFS; the only hazard is a bare tweeter or compression driver AND an extreme chain gain AND a skipped Identify step). Not a regression: the same on main, found in engine-bb's acceptance
**Status:** closed, superseded by the owner's decision (2026-12-25): the tweeter-on-a-sub-output case is no longer checked by design, because the identity stop is deleted (BUG-131). Only the AE's note stays: the human check, the Identify step. (The premise that a described sub gets a sub-band-only stimulus was also found wrong: the code gives it full-band pink with a 22 Hz high-pass.)
**Found in:** the ladder's identity check for a described sub (engine-spec E-97/EC-1, v1.130 and v1.131)
**Affects:** US-025 (described outputs), US-001; the protection of a tweeter or a main wired to a sub output (SAFE-2 context)
**Found by:** the audio engineer (via team-lead); found in engine-bb's acceptance
**Owner:** the AD (the safety assessment); the owner decides on the proposal; worker-engine builds only after both

**Description:** for a described sub, the ladder plays the sub band only (up to 120 Hz). A main or tweeter wrongly wired to that output therefore gets bass up to -35 dBFS before the 'ladder-no-signal' stop, because the identity check has no HF to compare.

**Mitigation now:** the Identify step's human check (the person confirms what is connected before the level rises).

**Proposal for the owner (after the AD):** a brief low-level 1 to 4 kHz probe at about -50 to -45 dBFS at the start of the sub's ladder, so the identity check has a band to compare. Alternatives named by the AE: an explicit "Identify" step. Nothing is built before her answer.

**Tests (if built):** in 'living-room-noisy' with a described 2.1 setup, the sub confirms; a main and a tweeter wired to the sub output stop at the probe level, before any bass above the probe's level; a described sub with no HF driver still passes.

**The AD's conditions for the probe (b), if she says yes:** 1 to 4 kHz at -45 dBFS or lower, for at most the first 2 checks; the bass ramp waits at -45 for its verdict; the same detection-limit bounds rule, with the AE re-deriving the +10 dB threshold for the mixed stimulus; and a sim test that a real sub's own 1 to 4 kHz does not trip it.

## BUG-131: The owner's real, correctly wired sub stopped with 'unexpected-speaker' live: the sub identity threshold of +10 dB is too strict for a full-band stimulus (2026-12-25)

**Severity:** high (a live false stop on her real sub blocks her ladder; gate before her next live run)
**Status:** fixed by deletion on main: `8d4722a` (the 'unexpected-speaker' stop deleted completely), `e7ef037` (its texts and chips) and `2c337e1` (its tests); live verification (her real sub passes the ladder) pending her return (reconciled against git, 2026-12-27)
**Found in:** the sub identity check in the ladder (engine-spec E-70c, EC-1); live 2026-12-25
**Affects:** US-001, US-005 (the ladder over all speakers), US-025; the sub identity, SB-1 and the v1.125/v1.130 detection-limit bounds (the same threshold constant)
**Found by:** the owner, live (via the audio engineer)
**Owner:** worker-engine (`lane/hotfix-sub`); the audio engineer replaces `c2c92fa` with the deletion in the engine-spec

**Description:** before any crossover exists, a sub's ladder stimulus is full-band pink noise, and a real unfiltered sub radiates up to 1 to 2 kHz (cone and cabinet). In the AE's sim the identity difference D is +4.5 to +19 dB depending on the sub's natural roll-off, so the +10 dB threshold stopped real subs ('unexpected-speaker').

**Decision (owner, 2026-12-25):** she ruled the identity check a feature she never asked for: "IT'S A USELESS FEATURE". The fix is to delete the 'unexpected-speaker' stop completely, for mains and subs, not to retune the threshold (the AE's v1.133 retune from +10 to 0 dB, with D on transfer gains, is withdrawn).

**Lesson:** a team-added stop condition (the identity check) ran first on her live rig and stopped her real, correctly wired sub, against the no-features-without-owner rule. Behaviour she did not ask for is a labelled proposal, not a build.

**Tests:** the 'unexpected-speaker' code, its texts and its tests are gone; a grep check that the code is absent; her real sub passes the ladder on loopback with her fixture; the other stops ('ladder-loud', 'ladder-peak', 'ladder-no-signal') still stop as before.

**Wider decision (owner, 2026-12-25, later the same day):** "Every single one of these rules is a failure to deliver a measurement under pressure in a real life situation." The deletion covers all the team-added ladder stops: 'unexpected-speaker', 'sudden-onset', 'noisy-room', 'chain-gain-changed', 'ladder-nonlinear', 'joint-nonlinear', 'hf-only-output', 'hf-only-unverified' and 'sub-unverified' (lane/hotfix-sub). Kept: 'ladder-loud', 'ladder-peak', 'ladder-no-signal', the engine caps, the ramp, the watchdog, the gate and STOP. This also closes BUG-121 (the black-box checks failing in a noisy room): the checks are gone.

## BUG-132: serve.py's total telemetry cap counts the rotated parts, so a long session silently hits 128 MiB and all telemetry stops (2026-12-25)

**Severity:** medium-high (it lost the diagnostics of her live ladder stop; found read-only on the owner's live server)
**Status:** open (fix after the sub hotfix, BUG-131; a workaround is applied: the old files were moved into `tests/live/out/archive/`, which the glob does not look into)
**Found in:** `tests/serve.py`: `POST /telemetry` is refused with 507 "telemetry cap reached" once the sum of all `tests/live/out/telemetry-*.jsonl` plus the batch would exceed `TELEMETRY_MAX_TOTAL` = 128 MiB (AD TM-2)
**Affects:** the live diagnostics (US-027); BUG-080 (the rotation)
**Found by:** worker-live (read-only on the owner's live server), via team-lead
**Owner:** worker-live (it wrote the endpoint's checks with the AD, TM-1 to TM-4); the AD reviews the fix

**Description:** the glob includes BUG-080's rotated `telemetry-<sid>.partN.jsonl` files, so rotation never frees anything, and after about 4 parts of 32 MiB all telemetry stops. Her live server (:8765) reached 134,217,273 of 134,217,728 bytes at 13:22 UTC, and from then on every batch was refused. Lost because of it: the ladder-stop event with D, and the per-check presence data for her Sub 'unexpected-speaker' stop on `2ae7040`.

**Fix direction (owners decide; no new behaviour without the owner's say-so):** exclude the rotated parts from the cap, or delete or archive the oldest part instead of refusing.

**Tests:** a serve.py test with a fake output folder whose rotated parts exceed 128 MiB: a new batch is accepted; the cap still bounds the live files.

## BUG-133: The page's telemetry poster turns itself off for good after one failed POST, with nothing shown or logged (2026-12-25)

**Severity:** medium (the page looks connected and then goes silent on its first real batch; the queued records are lost)
**Status:** open (fix after the sub hotfix, BUG-131)
**Found in:** `src/ui/services/telemetry.js` (lines 61 to 63 at `2ae7040`): a POST that is not ok, such as a 507, calls `off()`, which empties the queue and disables the poster for the rest of the page load
**Affects:** the live diagnostics (US-027); BUG-132 (the 507 that triggered it)
**Found by:** worker-live (read-only on the owner's live server), via team-lead
**Owner:** worker-ui (`src/ui/services`)

**Description:** the start-up probe posts an empty batch, which still passes at a full cap (0 bytes added), so the page looks connected and then goes silent on its first real batch. Only a reload restarts it, and the records queued at the failure are gone. Nothing is shown and nothing is logged.

**Fix direction (owners decide; no new behaviour without the owner's say-so):** keep the queue and retry with backoff after a 5xx, and/or say on the page that diagnostics are not being recorded.

**Tests:** a unit test of the poster: after a 507 the queue is kept and a later batch is retried; the page-level status tells that diagnostics are off.

## BUG-134: The live-analysis worker never processes new subscription control messages once it falls behind real time (2026-12-26)

**Severity:** low-medium (the live display stalls; on a slow machine it can happen at 1x; it does not touch measurements or the ladder)
**Status:** open (worker-engine, low priority, after engine-mstart)
**Found in:** `src/engine/live/worker.js`: mic and programme chunks are processed inside their MessagePort handlers, so a growing audio backlog queues ahead of the subscribe and update messages
**Affects:** the live display (RTA, SPL readout, live TF, programme TF) and Setup's room-noise capture; US-007, US-024. Not the measurements or the ladder
**Found by:** worker-ui (via worker-engine, team-lead)
**Owner:** worker-engine

**Description:** at sim speed 20x (the worker busy 99 % of wall time) the client posted subscriptions 14, 15 and 16, and the worker logged none of them. On a slow machine the same could happen at 1x.

**Fix:** the handlers only enqueue; one chunk is processed per task, yielding to control messages; the oldest backlog is dropped beyond a bound and counted. While a Setup room-noise capture (`captureAmbient`) runs, nothing is dropped (the capture is short, so the queue may grow), and dropping resumes afterwards (team lead's decision: no 'capture-gap' failure, because a failure she would have to repeat is a new refusal of the kind she has rejected). No new behaviour for the owner.

**Tests:** a worker test with a deliberate backlog: a subscribe posted behind it is handled within one chunk; the dropped count is reported; during a room-noise capture nothing is dropped, and dropping resumes after it.

**Symptom in the sim (QE, 2026-12-26; owner worker-ui for the display side, low):** at sim speed 20x the dashboard's live spectrum never draws ("No sound from the mic yet"), because the live-analysis worker saturates and never sees the new spectrum subscription (worker-ui's finding; this is the same cause). At 1x and in loopback it draws. It is sim-only: her live page is not affected. The gate takes the dashboard screenshot from loopback instead (harness `e01a0fa`, landing in `83b65fd`). No separate defect: it is closed by the BUG-134 fix.

**Second sim-only symptom (QE, 2026-12-26):** in the sim at sim speed 20x a Continuous take's loop count never moves ("0 loops after 84 s"), so `Finish take` never appears. At 1x it counts normally (3 loops in about 15 s). Same cause (the live worker starved at 20x). The harness runs Continuous at 1x by default from `lane/qe-harness` `6d02b8c` on. The BUG-134 fix closes it; her live page is not affected at 1x.

## BUG-135: On a slower machine (the GitHub runner) main blocks about 300 ms at the measurement start, the gate trips, and no take is stored (2026-12-26)

**Severity:** high (anyone whose computer is about as slow as the runner cannot take a measurement: the ladder passes, then P1 stops every time; her Mac is fast enough, she measured on `8d4722a`, so her live sessions are not affected today)
**Status:** open (the BUG-095 measurement-start step on `lane/engine-mstart`)
**Found in:** the CI gate, loopback mode, default room, no CPU throttling: main `0619844` (run 51913794124) and `lane/engine-mstart` `a7d17bf` (run 51913787571)
**Affects:** US-001, US-005 (multi-position measurement); BUG-095 (the same class: main-thread work at the measurement start)
**Found by:** worker-live (via team-lead)
**Owner:** worker-engine (with worker-ui if the fix touches `ui/services/measure.js`)

**Description:** P1 fails in both rehearsals (S1 and S2) on both hashes with "output gate muted: main thread unresponsive (heartbeat missed)", the governor disarmed 'gate-heartbeat-missed', take stored: false, and no measurement-summary. The gate's own trip trace shows the last heartbeat, then 200 ms (the trip), with the trip seen on the main thread 290 to 331 ms after the last beat sent. The blocking task, from the 4x CPU profile: the start (`ui/services/measure.js:259`) calling `runMeasurement` (`engine/measure.js:40`), made up of `programFromPlan` (`io/adapter.js:179`) calling `buildProgram` (`stimulus.js`), which builds the whole measurement buffer; the governor's plan check (`scanBuffer`, or `matchesLayout` on `a7d17bf`); and `createChunkNodes` (`io/webaudio-chunk.js:27`).

**Expected:** no main-thread task of 150 ms or more at the measurement start on the runner without throttling; a take is stored.

**Acceptance (team lead):** a take stored on CI unthrottled in S1 and S2; the capture comparison against her last good live numbers where possible; the paired 4x CPU profile against main.

**Update (2026-12-26):** on main's `7b4b4c0` code, unthrottled on CI, takes were stored in 2 of 3 runs; run 51955440860 tripped the gate in S1 (345 ms) and S2 (226 ms) with 'gate-heartbeat-missed'. Better than before, not fixed: see BUG-136, whose acceptance is 3 of 3 runs.

## BUG-136: The position watch's bandPresence FFTs run on the main thread in a catch-up burst; the 301 ms heartbeat gap trips the gate and S1's take is lost (2026-12-26)

**Severity:** high (a take is lost on the CI runner without throttling; it is also a risk on her page under load)
**Status:** fixed on main: `8c86943` (the position watch's and the chain check's presence correlations run in the engine worker, one check at a time), `1631a5a` and `16cabb2` (one window per call); verification pending: S1 unthrottled on CI, 3 of 3 runs (reconciled against git, 2026-12-27)
**Found in:** `7b4b4c0`, S1 unthrottled on CI: the position watch's `bandPresence` FFTs (`position-watch.js:111-122` calling `presence.js:20`) run on the main thread in a catch-up burst, about 78 ms and 206 ms back to back. The 301 ms heartbeat gap trips the gate, and S1's take is lost. Source: worker-live's 1x trace in run 51951102787
**Affects:** US-001, US-005 (multi-position measurement); related to BUG-095 and BUG-135 (main-thread work against the heartbeat)
**Found by:** worker-live (via team-lead)
**Owner:** worker-engine

**Description:** the position watch catches up on several windows at once, and each `bandPresence` FFT runs synchronously on the main thread. Two back-to-back FFTs block the thread for about 280 ms, past the gate's heartbeat limit.

**Fix direction:** move the analysis into the engine worker, or process one window per task, so the main thread never blocks long enough to miss the heartbeat. The safety layers stay unchanged.

**Tests:** a take stored on CI unthrottled in S1 on the fixed hash; a unit test that the watch never runs more than one window's FFT per task; the paired heartbeat-gap profile against main (no gap of 200 ms or more).

**Update (team lead, 2026-12-26): intermittent, about 1 in 3, on main's `7b4b4c0` code, unthrottled on CI.** Takes were stored in 2 of 3 runs. Run 51955440860 tripped the gate in both S1 (345 ms) and S2 (226 ms) with 'gate-heartbeat-missed' and no take stored. It is an improvement over the earlier main, which stored none, but it is not fixed. **The acceptance is now 3 of 3 runs** with a take stored in S1 and S2.

## BUG-137: In the continuous take's live view the per-output delay reads about 0.375 ms (18 samples) higher than the stored take's arrival (2026-12-26)

**Severity:** medium (display only: the stored take and the design are unaffected)
**Status:** fixed on main: `47413b8` (the live delay is referred to the take's r = 0), `4218303` and `06b82b4` (the sim's one mic clock; a late estimator never reads before its first sample), with the tests; verification pending: the QE's gate (reconciled against git, 2026-12-27)
**Found in:** the continuous take's live view, `lane/ui-cont` `7243812`, sim 'default' room
**Affects:** US-032 (the live per-output view); engine-spec E-34 (peak arrival) and E-104 (drift)
**Found by:** team-lead (via a sim check); the AE confirms that both numbers are E-34 peak arrivals by spec, so it is an offset bug in the live path
**Owner:** worker-engine

**Description:** the live per-output delay reads higher than the stored take's arrival for all three outputs: Tops L 10.38 against 10.0 ms, Tops R 10.98 against 10.6 ms, Sub 15.16 against 14.8 ms (an offset of about 0.375 ms, 18 samples). Two causes are suspected: the drift model's accumulated lag is not removed in the live path (it would grow by about 8 microseconds per second at 8 ppm), or a fixed 18-sample index offset.

**Expected:** the live delay equals the stored take's arrival (E-34), with no offset and no growth over the take.

**Tests:** a sim test that compares the live delay to the stored take's arrival for all outputs over a long take (the difference stays within one sample and does not grow); the drift case at 8 ppm.

**Cosmetic follow-up (the UX, worker-ui):** the bare "+" for polarity in the right column should read "polarity +".

## BUG-138: Since `c4894f5` the ladder's pink-unit rpc reply detached the engine worker's cache, so sim verify results may be wrong (2026-12-26)

**Severity:** low (sim verify only; her real takes are not affected: each other service has its own worker, and live verify is refused)
**Status:** fixed on main: `d2ffb4c` (the worker's pinkUnits reply carries copies), `c2a7da3` and `d6a95fa` (tests); the sim verify results made between `c4894f5` and these fixes must be re-run by the QE (reconciled against git, 2026-12-27)
**Found in:** `services/verify.js` shares one engine client between the verify ladder and the verify measurement; since `c4894f5` (2026-12-26 01:27 +0100) the ladder's pink-unit rpc reply detached the engine worker's cache
**Affects:** the verify flow in the sim (the QE's verify runs and rehearsals) between `c4894f5` and the landing of engine-prime
**Found by:** team-lead (via worker-engine's engine-prime work)
**Owner:** worker-engine (fixed); the QE re-runs the affected sim verify results

**Description:** since `c4894f5` the reply of the ladder's pink-unit rpc detached the engine worker's cache. `services/verify.js` shares one engine client between the verify ladder and the verify measurement, so sim verify results between `c4894f5` and the engine-prime landing may be wrong. Her real takes are not affected: each other service has its own worker, and live verify is refused.

**Action:** re-run the sim verify results made in that window; verify the fix with the engine-prime cache test.

**Detail (worker-engine, agreed by the AD and team-lead):** `c4894f5` is "BUG-095: the ladder's pink units are built in the engine worker". Each ladder emptied the pink-unit cache of the engine worker it ran in, because the rpc reply transferred the cached units. A verify take whose unit keys matched a ladder unit was then analysed on an emptied unit: silently wrong, while the status stayed 'ok'. **Reach:** sim verify runs on the page only. Live verify is refused under every policy (D-046), and design takes, interim results and the live TF run in other workers, so they were not affected. **Action:** re-run the sim verify results made between `c4894f5` and the landing of `lane/engine-prime` (`c2a7da3`, the fix plus tests).

## BUG-139: The golden `measurement-cont.json` no longer equals what the code generates (2026-12-26)

**Severity:** low (a ToDo: the golden still validates, so it is not a blocker, but a golden that no longer matches the code stops guarding anything)
**Status:** fixed on main: `8be3a86` (the measurement goldens regenerated deliberately); verification: the golden test passes on main (reconciled against git, 2026-12-27)
**Found in:** `src/contracts/golden/measurement-cont.json`: it was made at `0e7affb`, before the estimator's CPU work (window ring, twiddles), which shifted the float noise floor; the committed golden differs from the generated one from line 83 on
**Affects:** the contract tests for the continuous measurement (US-032, engine-spec section 14)
**Found by:** the AD, via worker-engine
**Owner:** worker-engine

**Fix:** regenerate `src/contracts/golden/measurement-cont.json` deliberately, with a diff review (every changed value is explained by the estimator work, not by a behaviour change).

**Tests:** the golden test passes against the regenerated file; the diff review is named in the commit.

## BUG-140: `tests/test_hash.sh` uses a shared /tmp path, so two runs on the same hash delete each other's checkout (2026-12-27)

**Severity:** low (a tooling defect: one run's cleanup deleted the QE's checkout in the middle of a gate)
**Status:** open (the QE has worked around it with `/tmp/qe-harness-<hash>`)
**Found in:** `tests/test_hash.sh`: it checks out into `/tmp/einmessen-test-<hash>` and removes the directory afterwards. Two agents testing the same hash share that path
**Affects:** every test run through `tests/test_hash.sh` (the clean-checkout rule for tests); the QE's gates
**Found by:** the QE, 2026-12-27 about 01:20Z on `c8c3d7a` ("not a git repository" in the middle of a gate), via team-lead
**Owner:** the QE, or whoever owns `tests/test_hash.sh`

**Description:** one run's cleanup deleted the QE's checkout mid-gate, because both runs used the same path for the same hash.

**Fix:** make the path unique per run (for example `mktemp -d` with the hash in the name), and only remove what that run created.

**Tests:** two concurrent runs of `tests/test_hash.sh` on the same hash do not interfere; the cleanup removes only its own directory.

## BUG-141: At 4x CPU the gate trips about 20 s into a Continuous take: a uPlot rebuild blocks the main thread (2026-12-27)

**Severity:** medium (a risk on slow machines only: at 1x every take is stored and there is no gap of 200 ms or more)
**Status:** partly fixed: `23dd437` is on main (green CI and gate, worker-live's PASS); one frame at 4x CPU remains and is parked until the owner has tried the continuous take on her rig (it matters only on very slow machines)
**Found in:** worker-live's run 52047275654 at 4x CPU, on `5b618ce` and `818f936`: about 20 s into a Continuous take, a 139 ms `FireAnimationFrame` task (a uPlot rebuild at `src/ui/plot/group.js:318`: axes and grid drawing, about 70 ms of native rendering) gives a 260 ms heartbeat gap, 'gate-heartbeat-missed', and no take stored. Main `e9b468a` also trips S1 at 4x, on a layout task
**Affects:** US-032 (the live view of a continuous take); BUG-095, BUG-135 and BUG-136 (main-thread work against the heartbeat)
**Found by:** worker-live (via team-lead)
**Owner:** worker-ui

**Description:** the plot rebuild during a live view blocks the main thread long enough to miss the heartbeat on a slow machine. **Correction (team lead):** the earlier statement that the 4x S1 failure was a harness timeout was wrong: it was this gate trip.

**Fix direction:** avoid the full uPlot rebuild during a take (update the data, not the axes and grid, or split the draw over frames), and keep layout work small; the safety layers stay unchanged.

**Tests:** the 4x CPU gate stores a take in S1 and S2 on the fixed hash, with no gap of 200 ms or more; a profile of the frame task against main.

**Landed (worker-ui, via team-lead): `23dd437` on main.** Three changes: the panel set is stable during a continuous take, so there is no mid-take uPlot rebuild; the plot is built before the take plays; the plot's panels are built one per animation frame. The start click at 4x CPU went from 189 ms to 61.5 ms.

**Parked:** one frame of about 122 ms at 4x CPU right after the click remains (about 30 ms on a normal machine): roughly 18 ms of the largest panel's uPlot build, about 33 ms of native layout and paint of the new view, and the dock spectrum draw, with a 272 ms gap. At 4x CPU, S1 still trips the gate there, as on main. At 1x every take is stored.

**Options for later:** (1) worker-live's suggestion: build the panel without its first draw and draw on the next frame (uPlot's deferred-init form); (2) worker-ui's one-line step, kept locally as `826a49a` and not pushed: start the staggered build one frame later, so the new view's layout gets its own frame. **When to revisit:** only after the owner has tried the continuous take on her rig.

## BUG-142: Flaky CI: unit shard 4 went silent for 28 minutes in the E-37a tests and was killed by the job timeout (2026-12-27)

**Severity:** low (flaky CI; the re-run passed)
**Status:** open (worker-engine, low priority)
**Found in:** CI run 52053073766 on `8abff49`, attempt 1, job `unit (4)`: the job went silent at 03:53:22, about 1.5 minutes in. Its last line was the E-37a v1.129 test "a deliberate 3-sample jump in one block of a clean signal is still timed and reported". No per-test timeout (300 s) was reported. The 30-minute job timeout killed it at 04:21:54, and the runner then killed 2 orphan node processes. The same shard normally takes about 4 minutes, and it passed on the re-run (attempt 2, 04:28)
**Affects:** BUG-109 (CI timing tests); the CI gate and the lane reports
**Found by:** the CM, at team-lead's request
**Owner:** worker-engine

**Description:** a test file in shard 4 never finished, probably near the E-37a tests. worker-ui checked that the `8abff49` UI tests exit cleanly. The per-test timeout did not fire, so the hang is outside a test body or in a test that does not use the timeout.

**Fix direction:** find the file that never finishes (run shard 4 repeatedly in CI with per-file logging), and make it finish or time out; consider a per-file timeout shorter than the 30-minute job timeout.

**Tests:** shard 4 passes repeatedly in CI (for example 10 runs in a row); a hung file ends with a named timeout and not a silent job.

## BUG-143: The per-row name check in the rehearsal expects a live-view row for every session output, so a partial take would fail falsely (2026-12-27)

**Severity:** low (a harness ToDo; no take is partial today)
**Status:** open (no hurry; it can ride with the QE's next harness change)
**Found in:** `tests/e2e/rehearsal_page.py`: the per-row name check expects a live-view row for every output of the session
**Found by:** the AD, on `lane/qe-harness` `d5bf9be`, via team-lead
**Owner:** the QE

**Description:** if a rehearsal take ever plays only some outputs, the check would falsely fail the outputs that have no row.

**Fix:** check only the rows that the take shows (the outputs the take plays).

**Tests:** a rehearsal take that plays a subset of the outputs passes the row check; a missing row for an output that the take does play still fails.

## BUG-144: A Continuous take is refused with 'chain-attestation-required' when the ladder confirms above -35 dBFS, even after the sequence attestation (2026-12-27)

**Severity:** high (in her room the ladder confirms above -35 dBFS, so she would be refused, or asked for a chain check at every start; Blocks is unaffected)
**Status:** open (gate before the Continuous default reaches her)
**Found in:** main `78e68bb` (the QE's loopback run, noisy room): `#takeAttestation` (`adapter.js:936`) covers the program kinds 'pink', 'pink-set' and 'plan', but not 'cont'
**Affects:** US-032 (the Continuous take), US-020 (one attestation for the sequence); the Continuous default
**Found by:** the QE (via team-lead)
**Owner:** worker-engine

**Description:** when the ladder confirms above -35 dBFS, a Continuous take is refused with 'chain-attestation-required', even after the one sequence attestation. The simulator did not catch it, because its rooms confirm at -50 dBFS.

**Fix direction:** the sequence attestation covers the 'cont' program kind the way it covers 'plan' (the same rule, no new refusal); the owner's rule is one attestation for the sequence.

**Tests:** the QE adds a sim room whose ladder confirms above -35 dBFS; a Continuous take after one sequence attestation in that room starts and is stored; Blocks in the same room still passes.

## BUG-145: CI has no Python test job: `tests/py` (the filter design and `serve.py`'s telemetry tests) never runs in CI (2026-12-27)

**Severity:** medium (the filter design's tests and the server's telemetry tests are covered only by workers' local runs; a red there is invisible to the lane reports and the CM)
**Status:** open (worker-live adds a py job)
**Found in:** `.github/workflows/ci.yml`: there is no job for the Python tier (`tests/py`); found in the AD's review of the BUG-132 fix
**Affects:** US-003 (the filter design in Pyodide); BUG-132 (`serve.py`'s telemetry cap); US-030 (the CI follow-up already named there: "the CI also runs the Python design tier"); BUG-109
**Found by:** the AD (via team-lead)
**Owner:** worker-live

**Description:** the Python tests, covering the filter design and `serve.py`'s telemetry tests, never run in CI. Only workers' local runs cover them. The py tier needs numpy and scipy and some git-ignored generated fixtures (the older note in US-030: "today it does not, because of git-ignored generated fixtures"), so the job has to skip or build those fixtures deliberately.

**Fix:** add a py job to `ci.yml` (numpy and scipy installed; the tests that need git-ignored fixtures skip cleanly, as they do locally), sharded like the other tiers if it takes long.

**Tests:** a CI run shows the py job green on a lane hash, with the count of tests run and skipped named in its log.

## BUG-146: An upstream 503 on one Pyodide file fails a whole CI gate mode (2026-12-27)

**Severity:** low-medium (CI reliability; no product impact)
**Status:** open (worker-live, as one set together with BUG-145's py job; the AD reviews)
**Found in:** `.github/workflows/gate.yml` (and `ci.yml`, where it fetches): the step "Pyodide (pinned manifest) into the app" runs `src/design/tools/fetch-pyodide.sh`, which downloads every file from the Pyodide CDN on each run
**Affects:** the CI gate (loopback and sim modes); BUG-145 (the same CI files)
**Found by:** worker-live (via team-lead)
**Owner:** worker-live

**Evidence:** gate run 52101418095 (main `e279a3b`, 4x loopback), job 161103127175: "curl: (22) The requested URL returned error: 503" three times for the Pyodide LICENSE file, then exit code 22. The serve step and the rehearsal were skipped, so the run yielded no data. It was an upstream outage, not the app.

**Impact:** a gate run or pair silently loses its loopback (or sim) result; whoever reads it has to notice that the rehearsal never ran.

**Fix:** cache `vendor/pyodide` in the workflows, keyed on the hash of the pinned manifest; keep the pinned sha256 check on cache hits; retry longer on misses.

**Tests:** a gate run with the cache warm does not call the CDN; a run with a cold cache and a failing CDN file retries and, if it still fails, names the missing file in the job summary so the lost rehearsal is visible.

## BUG-147: At 4x CPU throttle on the CI runner, S1 intermittently trips the gate during the ladder's ramp starts, on main, so S1's take is not stored (2026-12-27)

**Severity:** medium (slow machines only; her Mac is unaffected)
**Status:** open (worker-engine; the remaining BUG-095 step; related to BUG-095, BUG-135 and BUG-136)
**Found in:** the CI gate, loopback, `cpu_throttle=4`, `harness=main`, default room: main `725a5d4` (run 52051870190): S1 gate trip, blocked 250 ms, in the ladder, take not stored; main `8abff49` (run 52057177728): S1 gate trip, blocked 240 ms, take not stored; main `74f8206` (run 52049322693): S1 take stored (no fatal trip)
**Affects:** US-001, US-005 (the ladder and S1); BUG-095
**Found by:** worker-live (via team-lead)
**Owner:** worker-engine

**Description:** it is intermittent: the ladder's ramp-start tasks sit right at the 200 ms dead-man limit at 4x. From the traces, at each ladder ramp start one main-thread task of about 105 to 180 ms at 4x (`rampStep`, `play`, then the governor's check: `#withRamp`, `scanPeriodic` / `scanSegmented`, `pinkProgram` / `pinkSetProgram`, `ambientOf`). With the neighbouring work that makes heartbeat gaps of 200 to 312 ms. Unthrottled (1x) these tasks are about 30 to 45 ms and never trip. It is not caused by BUG-141's UI changes: it happens on main without them.

**Impact:** a machine about 4 times slower than the runner can lose S1's ladder or take.

**Fix direction (worker-engine; the governor check stays complete, only where and when it runs changes):** move or slice the governor's check at the ramp start, as the other BUG-095 steps did.

**Tests:** the 4x CPU gate stores S1's take in 3 of 3 runs on the fixed hash, with no gap of 200 ms or more in the ladder's ramp starts; the paired profile against main.

**Queue (team lead, 2026-12-27):** worker-engine takes it after the D-064 lane, together with the other BUG-095-family items (BUG-095, BUG-135), as one set.

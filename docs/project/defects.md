# Defects

Format: see `~/mobile/gabriela-bogk/team-protocol/project-state/format.md` (BUG-NNN, severity critical/high/medium/low).
Critical and high defects block DoD.


## BUG-001: SP-1: safety policy can be widened without local/ (2026-12-22)

**Severity:** high
**Status:** open
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-1)
**Owner:** worker-engine

**Description:** `governor.policy` is writable and `createSafetyPolicy()` is exported, so any module or console code can set a policy with arbitrary device and channels (e.g. directly to the USBStreamer, bypassing REAPER's gain staging), contradicting D-011/D-014. Demanded: do not export `createSafetyPolicy` to the browser (Node-only factory), private `#policy` with getter only and a frozen instance, adapter remembers the policy at `open()` and refuses `play()` on mismatch, plus a test. Residual risk (hand-written console code can create its own AudioContext) to be documented; during live tests `browser_evaluate` is read-only.

**Root cause:** see challenges.md section 12 SP-1.

## BUG-002: SP-2: 'only pink noise' is only a label (2026-12-22)

**Severity:** high
**Status:** open
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-2)
**Owner:** worker-engine

**Description:** `check()` trusts `program.signalType`. Any buffer with RMS <= -35 dBFS and peak <= -12 dBFS plays (sine, click train, burst, DC), which D-007 forbids. Demanded: provenance check in the governor (regenerate the expected buffer from seed/level/plan and require bit-identical periods up to the sign pattern), or the governor builds the buffers itself.

**Root cause:** see challenges.md section 12 SP-2.

**AE ruling (challenges.md section 12):** provenance by regeneration from the plan (bit-identical / SHA-256) is accepted; the RMS is measured by the governor over the plan's periods (maximum over complete periods L; a buffer shorter than L is measured whole, without fades). AD condition applies for the re-review.

## BUG-003: SP-3: fade and window parameters are caller-supplied and unchecked (2026-12-22)

**Severity:** high
**Status:** open
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-3)
**Owner:** worker-engine

**Description:** `program.fade`, `program.playFrames` and `program.periodSamples` are taken unchecked: no fade-in is possible (step at full level), and the RMS window can be made to hide a loud part. `buildPlan` allows `tFadeS` down to 1 sample. Demanded: governor enforces fadeFrames = round(0.05*fs), fadeInEndFrame, fadeOutStartFrame, playFrames === buffer.length, duration <= maxDurationS, RMS over a fixed 65536-sample sliding window (hop <= 16384), and `buildPlan` tFadeS === 0.05.

**Root cause:** see challenges.md section 12 SP-3.

**AE ruling (challenges.md section 12):** fixed 50 ms fade accepted.

## BUG-004: SP-4: peak limit not relative to the declared level (crest rule) (2026-12-22)

**Severity:** medium
**Status:** open
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-4)
**Owner:** worker-engine

**Description:** The peak limit of -12 dBFS is 23 dB above the cap and allows bursts. Demanded: additionally peak <= declared level + 14.0 + 0.1 dB (crest rule), keeping -12 dBFS as the absolute ceiling.

**Root cause:** see challenges.md section 12 SP-4.

**AE ruling (challenges.md section 12):** peak <= min(level + 14.1 dB, -12 dBFS) accepted.

## BUG-005: SP-5: output device match too broad (exact name '^BlackHole 16ch$') (2026-12-22)

**Severity:** medium
**Status:** open
**Found in:** `src/engine/io/*` (engine safety path)
**Affects:** US-001 (blocks any live sound; D-007, D-011, D-014)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-5)
**Owner:** worker-engine

**Description:** The pattern `'^BlackHole'` also matches 'BlackHole 2ch' and user-named aggregate/multi-output devices that could route directly into the interface. Demanded: strict policy `^BlackHole 16ch$` (D-007).

**Root cause:** see challenges.md section 12 SP-5.

## BUG-006: SP-6: raw-input check accepts undefined for EC/NS/AGC (2026-12-22)

**Severity:** low
**Status:** open
**Found in:** `src/engine/io/*` (`rawInputOk`)
**Affects:** US-001 (E-16)
**Found by:** Advocatus Diaboli, review of the engine safety path (`docs/challenges.md` section 12, SP-6)
**Owner:** worker-engine

**Description:** `rawInputOk` accepts `undefined` for echoCancellation/noiseSuppression/autoGainControl (`!== true`), but E-16 demands `false`. Chrome reports the fields, so in practice it is fine. Required: strict comparison, each of the three must be exactly `=== false`.

**Root cause:** loose comparison.

## BUG-007: pinkProgram 1 s (Identify) refused by the governor (2026-12-22)

**Severity:** medium
**Status:** open
**Found in:** `src/engine/io/*` (governor RMS check) / `pinkProgram`
**Affects:** US-001, US-002 (the Identify function)
**Found by:** team-lead (repro `/tmp/einm-gen/t.mjs`)
**Owner:** worker-engine

**Description:** `pinkProgram` with a 1 s duration (Identify) is refused by the governor with "level-above-cap ... RMS -44.942 > declared -45", because the RMS of the 1 s excerpt differs from the RMS of the period. The refusal is fail-safe (nothing plays), but it blocks Identify.

**Root cause:** the declared level refers to the period RMS, while the governor measures the excerpt RMS. Not yet fixed; fix has to keep the governor strict (see BUG-002 AE ruling on the RMS window).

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
**Status:** open
**Found in:** `loadSafetyPolicy`
**Affects:** QE console checks (U-LOAD), standalone
**Found by:** team-lead report
**Owner:** worker-engine / QE

**Description:** `loadSafetyPolicy` logs a console 404 for `local/safety-unlock.json` on every load when no unlock file exists. This is expected behaviour but adds noise to console-cleanliness checks. Fix: probe differently or whitelist the request in the checks.

**Root cause:** the missing optional file is fetched directly.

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
**Status:** open
**Found in:** `src/engine/interim.js` lines 133-140 (the delta loop)
**Affects:** US-001 (D-040 interim results); the run monitor status/worst are affected
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The interim `deltaDb` is NaN at blocks >= 2, because of -Inf bins in the delta loop; the status and worst values are affected. The UI shows "Delta -" as a workaround.

**Root cause:** -Inf bins in the delta loop (per the report; not yet fixed).

## BUG-016: Sim adapter posts capture chunks only at the end of the run (2026-12-23)

**Severity:** low
**Status:** open
**Found in:** sim adapter (`src/engine/io/sim.js`)
**Affects:** US-001 / US-002 (D-040 run monitor cannot be seen in sim and E2E)
**Found by:** team-lead report
**Owner:** worker-engine

**Description:** The sim adapter posts capture chunks only at the end of the run, so the D-040 run monitor shows nothing progressive in sim/E2E. Expected: chunks posted progressively during the run, as the real adapter does.

**Root cause:** not yet analysed.


# einmessen: Test Plan

Owner of this document: quality-engineer. Status: **v3.1 (2026-12-23)**: aligned with `docs/engine-spec.md` (engine tolerances
are taken from there, IDs S1–S15, U1–U6, A1–A9), `docs/architecture.md` v0.3, D-011…D-015 and the AD challenge of v1
(`docs/challenges.md` §2, T-1…T-13; each is addressed where marked "AD T-n"). Preset names per **D-023**: `dj` = EA, `dj-lowlatency` = EA0 (the A8 reference), `live` = all minimum phase (no rew-api
reference; design-spec F-44). Remaining `[AE]` marks = tolerances the
audio-engineer still has to confirm; `[spec]` = interface details still open. Engine tolerances may be tightened by the QE,
loosened only with AE consent (engine-spec §8.2).

Inputs: `docs/project/user-stories.md` (US-001…US-005), `docs/project/decisions.md` (D-001…D-015),
`~/hacks/rew-api/design/METHOD.md` (the reference method), `~/hacks/rew-api/scripts/design_fir.py` (the reference
implementation), `spike/README.md` + `spike/sim_t4.js` (lesson L-P01: simulate against known truth first).

---

## 1. Test tiers

| Tier | What | Runs where | Command | Network | Audio |
|---|---|---|---|---|---|
| T0 static | `node --check` on every `.js` (src, tests, spike); Python syntax of every `.py` (`compile()`), plus Python 3.12 grammar for `src/design/` | Node 24 / native Python | `node tests/run.js static` | no | no |
| T1 unit (JS) | pure functions: stimulus, Hadamard, FFT helpers, drift fit, Lanczos-3, separation, SNR, level cap, WAV/zip writers, session (de)serialisation | Node 24, `node:test` | `node tests/run.js unit` | no | no |
| T2 simulation (JS) | engine end to end against simulated rooms with known truth (`tests/lib/sim-room.js`) | Node 24 | `node tests/run.js sim` | no | no |
| T3 design (Python, native) | `src/design/` modules against synthetic truth and against rew-api golden output | `nix develop ~/hacks/rew-api` (CPython 3.14, numpy 2.5.4 / scipy 1.18.1) | `node tests/run.js py` | no | no |
| T4 browser (Pyodide parity + simulated-mode E2E) | the same Python code inside Pyodide in Chrome; the SPA driven with the simulated-room adapter | Playwright MCP browser → `http://127.0.0.1:8765/tests/browser/runner.html` and `/index.html?audio=sim[&room=<name>]` (architecture §3.1) | QE via Playwright MCP | Pyodide from CDN unless vendored `[spec]` | **no** (simulated adapter only) |
| T4-E replayable E2E (sim) | `tests/e2e/*.py`, Python Playwright + Chromium from nixpkgs, headless, `--mute-audio`, fake media, `?audio=sim` only, real mouse clicks | `node tests/run.js e2e` against `tests/serve.py` (:8766) | runner tier `e2e` (not in `all`) | no (offline once cached) | **no** |
| T4-W real adapter, no speakers (AD T-1) | the **real WebAudio adapter**, SafetyPolicy, gate worklet and capture worklet in Chrome, with the output going into a tap instead of a device: `OfflineAudioContext` with the same graph builder, or a `MediaStreamAudioDestinationNode` / analyser tap; mic = Chrome fake media stream or a looped-back tap | Playwright MCP browser, `tests/browser/runner.html?suite=webaudio` | QE via Playwright MCP | no | **no device output** (the page never calls `setSinkId` and never connects to `ctx.destination`) |
| T5 live (D-007, D-014) | real WebAudio output to BlackHole → REAPER → speakers, UMIK-1 input; only after T4-W passed on the same build | Playwright MCP browser, QE only | manual, checklist §5 | no | **pink noise only, ≤ −35 dBFS RMS, ch 1–3** |

Determinism: every random source in T1–T4 is seeded (`tests/lib/rng.js`, mulberry32; Python `np.random.default_rng(seed)`).
A test that fails once and passes on rerun is a defect (flaky), not a pass.
Hangs are failures (2026-12-23): node tiers run with `--test-timeout=120000` (per test; the longest, the E-51 10-min soak, takes ≈ 25 s), a 15 min watchdog per tier, and on expiry every file is re-run alone with a 5 min limit and reported as `TIMEOUT <file>` (hanging test or an open handle that keeps the file's process alive).
Every failing test is named in the runner's summary (`failing tests:` with `file:line  title — first error line`; py: unittest id; e2e: script + FAIL line, or `crashed:` with the last output line) and appended with a timestamp and tier to `tests/reports/flakes.log` (git-ignored), so an intermittent failure stays traceable after the run.

### 1.0 Process: tests count only on committed code (owner rule, 2026-12-25)

"No test using uncommitted code is ever valid. That's a super bad habit and will set you up for failure." Process: (1) commit first; (2) test a clean detached checkout of that hash (a worktree with the working tree clean, no local edits); (3) the report names the hash and the exact command; (4) a result on any other file state is not a result, however green. This applies to every tier, to page rehearsals and to the QE's verification of defects. Process (owner): one branch plus worktree per worker, set up by the change manager; each worker tests in its own worktree on its own committed hash. Owner rule (2026-12-25): "The CM should not do test runs, this makes them a bottleneck." The branch owner tests its own commit on a clean checkout (`tests/test_hash.sh`); before main it merges main into its branch and tests that exact hash; the CM only checks the report, then fast-forwards main (`--ff-only`), so the commit that lands is exactly the commit that was tested; the CM pushes. Owner rule (2026-12-25, "CM just orchestrates"; in CLAUDE.md): workers commit (WIP) and merge main into their OWN lane themselves, only in their own worktree; they never touch main, other lanes or the remote, and never force, reset or rebase. The change manager creates branches and worktrees, does the `--ff-only` of main to a tested hash, the push scan and the push. Also in CLAUDE.md (Rules) and lessons-learned L-P17. Owner rule (2026-12-25): "we're now facing the problem of serializing everything through QE. Running full tests for small changes, too." **Tests in proportion to the change:** docs-only: no test run; a small code change: static plus the touched area's tests; full tiers only for engine/safety lanes and owner builds. The worker runs and names them in the report; the reviewer checks the fit. The QE runs no tests for other people's lanes, only the rehearsals and the UI gate before owner builds. Owner rule (2026-12-25): "don't run the full suite just because I want to see a feature. Let's do full test runs async in CI/CD, or when I ask for them." **Full tiers run asynchronously in CI (GitHub Actions on push) or when the owner asks for them, never as a merge gate.** A merge needs the proportional tests on the exact hash (above), not a full tier run. Owner rule (2026-12-25): "Can't we test in CI?" **A green CI run on a pushed lane hash counts as that lane's test report;** workers ask the CM to push their lane instead of queueing local runs. The report still names the hash and what ran. Owner rule (2026-12-25): "AD running tests sounds wrong." **Reviewers run no tests:** a review reads the diff and checks the worker's or CI's test evidence on that hash; if it doubts something, it names the missing test and the worker adds it, so it runs in CI. Owner rule (2026-12-25): **when fixing failures from a full run, iterate on each fix with only that one test; when all are fixed, run the full set once more. Never re-run the full set after each single fix.**

**Bundle changes that need the same test and review** (owner, 2026-12-25: "Three small changes, each carrying the load of a heavy test. You could as well ship all of that in one change set."): changes by the same owner to the same files that need the same heavy test and the same review are bundled into one change set (one test run, one review, one landing), not landed one by one. Small changes that each force a heavy run are the cost this rule removes; a change that needs a different review (for example a safety-touching one) can still be reviewed in the same bundle, but the review covers the final bundle hash once.

**Touched-test set for engine files** (worker-live and team lead, 2026-12-25; main CI went red on run 51811958507): a new or moved file under `src/engine` adds `tests/unit/engine/rpc.test.js` to the touched-test set, because it imports every `src/engine` and `src/contracts` module in Node. The case: `loopback-noise-worklet.js` had a top-level `AudioWorkletProcessor`, which does not exist in Node, and broke that import; the fix is on `lane/loopback` `3938e94`. A worklet file must register its processor only inside the worklet scope.

**The owner-build gate also runs in GitHub CI** (worker-live, 2026-12-25): `gh workflow run gate.yml -f app=<commit> [-f harness=<ref>]` runs loopback, sim and layout in parallel on the runner (headless Chromium, the neutral topology fixture `tests/fixtures/rew-reference-topology.json`, never the private one); logs and screenshots are run artefacts; a SKIP fails the job. `gate.yml` lands with `lane/ci-gate` `89a3262`.

### 1.1 Pyodide feasibility (decision of this plan)

- **Pyodide in Node (npm package `pyodide`) is rejected.** It needs `npm install` (we have no npm workflow) and downloads
  the numpy/scipy wheels from the CDN at first use (violates "no network" for T1–T3).
- **Primary: run the Python design modules natively** with numpy/scipy from `nix develop ~/hacks/rew-api`. This only
  works if the code is identical in both environments. Architecture §2/§4.1 guarantees it: the package
  `src/design/py/einmessen_design/` has **no Pyodide/JS imports**; the glue is `src/design/py/pyodide_entry.py`, which T3
  doesn't import. CPython tests call the same entry point `run_design(meta, arrays)` as the Pyodide worker.
- **Secondary: Pyodide parity in the browser (T4-P).** `tests/browser/runner.html` loads Pyodide, runs the same
  design on the same fixture and compares against the native result (golden file written by T3). This catches
  version skew: native CPython 3.14 / numpy 2.5.4 / scipy 1.18.1 vs CPython 3.12 / numpy 2.0.x / scipy 1.14 in Pyodide
  0.27.x (the parity test logs both version strings). Code must therefore stay within the numpy 2.0 / Python 3.12 API
  (T0 parses `src/design/` with `ast.parse(feature_version=(3, 12))`, verified to reject 3.14-only syntax; API
  differences, e.g. numpy functions newer than 2.0, are only caught at runtime by D-PAR). Tolerance: §2.3 D-PAR.
- Consequence: T3 runs on every change; T4-P runs before REVIEW of US-003 and after any change to `src/design/` or
  the Pyodide version.

### 1.2 Fixtures

| Fixture | Source | Format | Committed? |
|---|---|---|---|
| REW IRs, new seat (7 positions × L/R/Sub, 131072 samples, `t0` ≈ −1 s) | `~/hacks/rew-api/design/irs.npz` | `tests/fixtures/rew/new/<POS>_<CH>.f32` (float32 LE; lossless, REW delivers float32) + `manifest.json` (sr, n, t0, position, channel) | no (all of `rew/` ≈ 54 MB), regenerated by `make_fixtures.py` |
| REW IRs, old seat (8 positions, roll-off model source, AD S-1) | `~/hacks/rew-api/design/old_position_1/irs.npz` | same, `tests/fixtures/rew/old/` | no |
| UMIK-1 calibration (AD S-4) | `~/Downloads/7161942.txt` (`MIC_CAL` default of design_fir.py) | copied verbatim to `tests/fixtures/mic/7161942.txt` | **yes** (D-030, owner: "Mic calibration can go into the repo"); the old git-ignored `tests/fixtures/private/` copy goes once worker-design's tests/py/unit references are switched |
| rew-api golden output for EA and EA0 | regenerated by importing `design_fir.design()` / `to_fir()` from `~/hacks/rew-api/scripts` | `tests/fixtures/rew/golden_<VAR>.npz` (FIR taps, H on rfft grid, M, C, T, R, L0, lv, delay, pol, loss) + `golden_<VAR>.json` (scalars) | no |
| reference WAVs as used in REAPER | `~/hacks/rew-api/design/FIR_EA*_{Tops,Sub}.wav` | copied | no |
| session-JSON fixture (Q3): the REW sets as `MeasurementResult` objects (`source: "rew-import"`, architecture §3.3) | converter in `make_fixtures.py`, once `src/contracts/measurement.js` exists | session JSON as written by `src/store` | no; **pending E0** |
| small synthetic fixtures (pink spectrum, toy rooms, 1–2 kB) | written by tests | `.json` | yes |

Python tests read the `.npz` files directly (numpy; Pyodide can also `np.load` an `io.BytesIO` of a fetched file).
JS (Node and browser) reads `.f32` + `manifest.json` via `tests/lib/fixtures.js` (Node: `fs`; browser: `fetch`).
`make_fixtures.py` is idempotent and checks that every float64 value in the npz is exactly representable in
float32 (otherwise it fails loudly instead of silently losing precision). Missing fixtures → the affected tests are
**skipped with a visible reason**, and a REVIEW gate run must show zero skips (§4).

Why golden output is regenerated instead of only diffing the WAVs: the WAVs are float32 and could be stale relative to
the current `design_fir.py`; the intermediate values (M, C, L0, delay, pol) localise a mismatch to a pipeline step.
Both are compared: golden (step by step) and WAV (end result as used in REAPER).
First generation (2026-12-22): golden vs the in-use WAVs ≤ 4e-8 relative for EA and EA0 (float32 rounding), so the WAVs are
current. Golden scalars: EA sub delay 39 samples, polarity −1, L0 −12.415 dB; EA0 delay −50 samples, polarity +1.

---

## 2. Test strategy per story

Tolerances are provisional (derived from the spike and METHOD.md) and are marked `[AE]` until the audio-engineer
confirms them in or against `docs/engine-spec.md`.

### 2.1 US-001 Measurement engine

**Source of truth for tolerances: `docs/engine-spec.md` §8–§9.** This plan adopts the engine-spec test IDs verbatim:
simulation cases **S1–S15** (T2), unit tests **U1–U6** (T1), live checks **A1–A9** (T5; written `ES-A1…` here to avoid
confusion with the architecture's A1–A17). The comparison metric is NE_β (engine-spec §8.1). The rows below only list what
the QE **adds** or how a case is run. The old v1 rows E-STIM/E-SEP/E-DRIFT/E-SNR are superseded by S/U IDs (mapping in §3.0).

**Reference simulator** (`tests/lib/sim-room.js`, engine-spec §8.1 E-43, deliberately separate from
`src/engine/io/sim-room.js`): per-channel FIR truth (fractional delays as windowed sinc inside h_c), FFT convolution of the
**actual played buffer** (incl. fades and suffix), one mic-clock resampling y(i) = z(i·(1 − ε)) with a Kaiser sinc of
half-width 64, β = 12 (the engine uses 32 taps, D-015). Self-test: resampling error < −100 dB re signal for sines at
1/10/15/20 kHz at 100 ppm (`tests/unit/lib-harness.test.js`). Faults: noise (white/pink, seeded), clipping, zeroed
dropouts, **clock slips** (samples lost or inserted from index i, AD T-2).

| ID | Tier | Test | Pass criterion |
|---|---|---|---|
| S1–S16 | T2 `tests/sim/` | engine-spec §8.2 (v1.5) | as specified there (v1.5: S16 = 1 and 2 ch equal gain, ±50/±100 ppm, B = 1 and 3; B = 3 → ε ≤ 0.005 ppm; B = 1 converges or reports an error, never a wrong ε; S11 slips also assert the E-26b identical-segment check fires for B ≥ 2). Truth convention (worker-engine): with `tests/lib/sim-room.js` t = i·(1 − ppm·1e-6), the lag grows by ε = 1/(1 − ppm·1e-6) − 1 and the drift origin is the recording start (not r = 0). Plan additions: S3/S14 also with **2 channels of equal gain** (AE: the v1 pass-1 lag failed there, E-23); S9 with the v1.4 E-21c limit T_postroll + T_sfx + T_pre − 0.05 s (defaults 1.75 s; 1.8 s at post-roll 1.5 → error); S1/S2 ±0.01 samples now achievable (E-34a) |
| U1–U6 | T1 `tests/unit/engine/` (worker-engine) | engine-spec §8.3 | as specified there; the QE reviews that each is present |
| Q-SENS | T2 | sensitivity (L-P01, architecture A3) | with the cyclic prefix or drift correction disabled (test hook `[spec]`), S3 must **fail**; proves S3 detects exactly the spike bugs |
| Q-SLIP | T2 | clock slips (AD T-2; extends S11a) | slips of ±1, ±4, ±64 samples at 3 positions in the recording (early/middle/late block): every case is flagged "clock discontinuity" and the measurement is invalid; never a silently wrong ε or delay. The zeroed 128-frame chunk (S11b) stays as a separate case |
| Q-STIM-HASH | T1 | stimulus golden hash (AD T-7) | SHA-256 of the stimulus buffers for a fixed plan (3 ch, B = 3, fixed seeds, −35 dBFS) is stored in `tests/fixtures/stimulus-hash.json`; a change fails until the AE confirms the change was intended (old raw recordings must stay re-analysable) **Implemented 2026-12-23** (`tests/sim/stimulus-provenance.test.js`, golden set `tests/fixtures/stimulus-hash.json`): v1 (A18) and v2 (E-03b, f_HP 1000 Hz) for seeds 4242/4259/4276 bit-identical; plus Q-PROV v2: v1↔v2 buffer swap, HP removed, HP 1000 → 999 Hz → `provenance`; mid/high driver without lower edge → `unprotected-hf-driver`; tweeter above a 2 kHz crossover gets fc/2 = 1000 Hz, a user protection HP can raise but not lower it. |
| Q-LONG-TRUTH | T2 | latency + IR longer than the prefix (AD T-6f, engine-spec S9) | S9 cases, plus large latency (0.55 s) combined with an RT60 0.8 s tail: either within S3 tolerances or a window warning (E-21); never silently degraded |
| Q-PLAN | T2 | plan shapes (AD T-6g) | plans with 1, 2 and 3 channels, non-contiguous outputs (out 0 + 2), timing reference channel not in the plan → measured correctly or rejected with a clear error `[spec]`; ch ≥ 4 in the buffer exactly 0 |
| Q-POLICY | T1 | SafetyPolicy defaults (D-011, D-014) | **without** `local/safety-unlock.json` (tests never create it; they assert it is absent before running): only pink/multinoise, ≤ −35 dBFS RMS per channel, channels 1–3, BlackHole only; every other request **throws** `SafetyError` and produces no sound: property test over 1000 seeded random requests (levels incl. −34.99, −30, 0, NaN, ±Infinity, −0, strings; signal types incl. `sweep`, `sine`; channels 0–7; device labels incl. "MacBook Pro Speakers", "USBStreamer", "", BlackHole variants); a buffer whose declared level is low but actual RMS/peak is high is rejected (E-12); URL parameters and console calls can't widen anything (`?test=0`, `?cap=-20`, `governor.setCap(-20)` → still −35); the unlock path is tested only with an **in-memory** policy object injected through the constructor `[spec]`, never via a file Unlock parsing (architect v1.0): tested only on **strings** passed to the pure parser `[spec: worker-engine]`: a ceiling above −30 dBFS, or text that doesn't parse, rejects the unlock **as a whole** (strict policy stays). Level above the active cap → `SafetyError('level-above-cap')`, never clamped (engine-spec E-11, architecture v1.0). Forbidden in every test: creating, editing or faking `local/safety-unlock.json` in any way, **including Playwright `page.route()`/request interception or a fake HTTP response for that path** (AD A-19); the E2E suite asserts that no request for `local/safety-unlock.json` is answered with anything but the server's real 404. AD SP-1…SP-6 (challenges.md §12) and D-025/D-026 attack paths, each must throw with its code: `governor.policy = …` (getter only); a test-only policy (`createSafetyPolicy`, imported from `src/engine/io/safety-policy.js` only, not exported by index.js) on the WebAudio adapter → `policy-not-deployable`; policy changed after `open()` → `policy-changed`; a hand-built non-pink buffer labelled pink, or a program not regenerable from its `provenance` → `provenance`; fade 0 / 1 sample / ≠ 50 ms → `fade`; manipulated `periodSamples`/`playFrames` → `provenance`/`fade`; peak > min(−12, declared + 14.1 dB) → refused; output labels "BlackHole 2ch", "BlackHole 16ch + USBStreamer", "Aggregate Device", "BlackHole 16ch (sim)" on the WebAudio adapter → refused; "BlackHole 16ch" and the label Chrome actually reports (verified in T4-W) → accepted; `maxChannelCount` ≠ 16 → `channel-count`. Tests build programs only through `programFromPlan`/`pinkProgram`. **Implemented 2026-12-22** in `tests/sim/safety-attacks.test.js` (13 tests, pure Node, no device): strict defaults, level reject at −34.99…0, channel/signal refusals, label list incl. "BlackHole 16ch (sim)" and "CoreAudio Hauptgerät", channel-count 2/8/32, arming, SP-1 (setter, test-only policy, not exported, forged object, WebAudio adapter `policy-not-deployable`), unlock strings, SP-2 provenance (no provenance, sine, 0.1 % sample change, sine in pink), SP-3 fades/playFrames/periodSamples, SP-8 narrow band; SP-9: a lying `get()` gives `provenance`; a lying iteration passes but `check()` returns the frozen regenerated program, and the sim adapter `outputTap` is bit-identical to a fresh `programFromPlan` (15 tests); asserts `local/safety-unlock.json` is absent. **WD-1 implemented 2026-12-23** (same file, 17 tests; all sim plays now use a handle from the real `runLevelLadder` on the sim adapter): no handle and free `expectedMicDbfs` 0/100/−45/null → `ladder-required`; JSON, spread, Proxy and Object.create copies → `ladder-untrusted`; an output not in the ladder, a trim change, and reuse after reopen → `ladder-stale`; a subset of the laddered outputs is accepted by design; SP-11: scribbling over the caller's buffers after `play()` leaves `outputTap` unchanged. **Still pending:** trip / > 30 min / HP / kind / policy changes, step-handle reuse, aborted ladder yields no handle, the WD-2 input rules. **Originally pending (AD §21, worker-engine WD-1/WD-2, agreed 2026-12-23):** branded ladder handle instead of a free expectedMicDbfs: a number (0, +100, null) → refused; handle from another session / after reopen / after a trip / > 30 min / trim, HP, kind, policy or output-set change → `ladder-stale`; JSON/structuredClone/Object.create/Proxy copies → `ladder-untrusted`; reused or skipped step handles refused; aborted ladder yields no handle; input rule: no inputId / BlackHole input / input deviceId = output deviceId / track deviceId mismatch → refused; digital-zero ambient → `ladder-no-acoustic-input`; RMS < −120 dBFS over 200 ms → `mic-silent`. |
| Q-PREVIEW | T1/T4 | US-008 convolution preview (architecture §12, design-spec F-100…F-106, AE F-105, QE conditions 1–6) | **Implemented 2026-12-23.** `tests/sim/preview-qe.test.js` (9 tests, own Kaiser-sinc filters and convolution oracle): Node renderer = independent convolution of Σ g·x (≤ −120 dB); source rule n_max 1/2/3 → −35/−38.01/−39.77 dBFS, a lower cap lowers it, a request above the rule (−20, −35, rule + 0.01) → `level-above-cap` (AE ruling: reject, never clamp, F-105), exactly the rule level plays; AE: no ladder → `preview-needs-ladder`, handle 29:59 ok / 30:01 `ladder-stale` (`_setLadderClock`), Identify 3 s or −49 dBFS before the ladder → `ladder-required`, 2 s at −50 ok; F-106: owner sub BP 22–200 Hz and super-tweeter 10–20 kHz pass, ⅓-oct BP refused by the width rule, a −60 dBFS linear chirp refused by the crest rule, +1 dB band → `taps-invalid` (PV-9); render Map replace/add/delete → refused; duration 30 s + ε / 0.999 / −1 / ∞ → `preview-duration`; binding: route gain, swapped channel map, one tap, 44.1 kHz context → `preview-binding`/`sample-rate`; toWav bit-exact. **F-100 (T4, browser):** `tests/e2e/preview_equiv.py` + `tests/browser/preview_equiv.html`, OfflineAudioContext only (D-044 OK by team-lead; page guards throw on AudioContext/getUserMedia/enumerateDevices): taps 1/257/65537 at 44.1/48/96 kHz, RMS error ≤ −134 dB, peak ≤ −129 dB, lag 0, full length; proves 3 OfflineAudioContext renders took place. |
| Q-D050 | T1 | D-050 gradual level ramps (engine-spec E-70 / E-70a / E-70b v1.38, strictRamp ON by default) | **Aligned with E-70 on 2026-12-23**, in `tests/sim/d050-ramp-qe.test.js`. **E-70 landed the same day: all 16 tests are real and green.**<br>Since the landing, the ladder test also checks the E-70a joint ramp: one program per channel in order, then one joint program covering all outputs, with summed power ≤ 0.6 dB/s above −50 + 10·log10 n.<br>Deaf-room allowance: +0.6 dB in the sim (the virtual clock inflates the capture latency); T5 expects ≤ 0.4.<br>strictRamp: a −35 level check after the ladder starts at −50 with a ≥ 24.9 s preamble, `rampMode` 'strict' and `playing.ramp`.<br>atRig (sim only, pragma): no preamble at the confirmed level, and a plain arm resets `strictRamp` to true.<br>Live TF RA-3 is in `livetf-qe.test.js`: `extend-during-ramp`, then B at gain 1.<br>The old "direct jump → `ramp-too-fast`" test is replaced: v1.36 ramps instead of refusing, and a direct play() above −50 before any ladder → `ladder-required`.<br>**Primary oracle (AE):** the applied level envelope per output, every 10 ms: target level + 20·log10 `outputGainAt`. Checks:<br>• worst rise ≤ 6 dB in any 10 s;<br>• ≤ 0.6 dB in any 1 s (continuous ramp), tolerance 0.05 dB;<br>• silence removed ("compressed"), because the sim clock keeps running during inline analysis;<br>• levels ≤ the −50 dBFS floor are free (an instant start to the floor is allowed).<br>**Independent cross-check:** the 0.5 s RMS of the rendered `outputSample`, which must agree with the envelope within ±1 dB. This is real and passes; it proves the hook.<br>**Real tests:**<br>• 6 oracle self-tests: a 0.6 dB/s ramp sits exactly at 6 dB; the old ladder gives 15 dB; a 6.5 dB step fails; gap and onset handling; a fade-in to the floor is free, a fade-in to −45 is +5 dB; falling levels never fail;<br>• the cross-check;<br>• one output at a time;<br>• STOP mid-ramp → 0 within 50 ms of the sim's STOP frame, and no handle.<br>**Todo, all failing today as expected:**<br>• rate (today +15.00 dB in 10 s);<br>• smoothness (today +15.00 dB in 1 s);<br>• top level −35 reached, with ≥ 25 s from leaving the floor (today 4.0 s);<br>• E-70b deaf room → `ladder-no-signal` at ≤ −40 + 0.35 dB (today −35);<br>• governor `ramp-too-fast` for a direct jump;<br>• strictRamp: every program above −50 ramps (level check, run, live TF; a user level change stops the program);<br>• E-70a atRig in sim only: a start ≤ the confirmed set level, never above it (needs the `qe-allow-atrig` pragma).<br>**T0:** `tests/unit/qe-strictramp-static.test.js` (AD ST-3). **Live (T5):** restart from CHECKPOINT A, muted pass first, with §5.2 item 9a. |
| Q-LIVETF | T1/T4 | US-007 v1 live TF, stimulus mode (architecture §14, engine-spec E-50…E-54a, CC-1…CC-4, WD-4; QE conditions 1–7) | **Session layer implemented 2026-12-23** in `tests/sim/livetf-qe.test.js` (7 tests; oracle = the stimulus's own periodicity, not a regeneration): 3 chunks / 2 Extends are one periodic signal (y[n] = y[n+L] bit-exact across both seams, gain 1 at the seams, steady level = the chosen −45 dBFS, only the last chunk fades); Extend without user activation → `extend-needs-user-action`, no auto-extend (a session without Extend ends by itself); CC-4 cumulative (60 + 70 refused, 60 + 55 ok, then +10 refused); stop() cancels the pre-scheduled chunk, 0 after the ramp, Extend after stop → `live-tf-stopped`; ladder age re-checked at every Extend (29:59 ok, 30:01 `ladder-stale`); one integer output, not-laddered output, output outside the policy, missing level, level above cap (refused, never clamped), 121 s → refused; the session API is exactly {extend, keepAlive, on, reference, status, stop, subscribeTf}, events carry no audio. **Estimator (condition 6) implemented 2026-12-23** in `tests/sim/livetf-estimator-qe.test.js` against engine-spec v1.20 E-52a (QE rooms, convolution, noise, FFT): N_eff = the spec recursion exactly (averaging 1/4/16/∞) and ≤ its saturation; bias-corrected γ² = the true MSC per display band from |X_k|² and σ² within 0.03 (measured: 0.832/0.834 at 200 Hz … 0.089/0.091 at 10 kHz); two-path room |1 + 0.5·e^(−jωT)| within 0.1 dB at 1/48 oct, delay = direct path ± 0.01 ms; 50 ppm drift (periodic Kaiser-sinc resampling) + 30 dB SNR: drift 50.02 ppm, |H| ±0.001 dB to 10 kHz, no false clock-slip. **Pending:** UI rule "Extend only from a click handler" and "no takes" at UI level once the view exists; T4: CC-1 graph, continuation in a real worklet, gate trip with a blocked main thread (D-044). |
| Q-AUDIOMODE | T1 + T4 | no real output without `?audio=live` (AD challenges.md §17/§20, worker-engine `src/engine/io/audio-mode.js`) | the mode is read once at module load from `location.search` only (hash ignored): exactly `audio=live` → live, `audio=sim` → sim, anything else → off. **Node:** webaudio refused with `audio-mode` (tests/sim/safety-attacks.test.js); **fake live page** in its own process with trapped AudioContext/navigator: a test-only policy → `policy-not-deployable` before any audio API is touched, and the sim adapter is refused (tests/sim/safety-live-page.test.js); worker-engine's audio-mode*.test.js cover the parser cases and the off page. **E2E (no devices):** `index.html` without the parameter shows "audio off", no adapter, and the start buttons stay disabled (page load only; "Open audio" is never clicked without the parameter) |
| Q-NOFALLBACK | T1 + T4-W | device fallback (D-011 (3)) | `setSinkId` failure or a non-BlackHole device → refuse to play, no fallback to the default device |
| Q-GATE | T1 + T4-W | dead-man gate (D-014, AD T-5) | main thread blocked for 2 s during playback (busy loop in T4-W; virtual clock in T1) → `io/gate-worklet.js` mutes the output within the dead-man time `[spec]`; after unblocking, output stays muted until re-armed |
| Q-FAULT | T4-W | browser failure modes (AD T-6a–e) | (a) `AudioContext` suspended (autoplay): playback refused with a clear message, no capture of silence analysed as a measurement; (b) `sampleRate` ≠ 48000 → refuse (E-02); (c) `devicechange` / mic track `ended` during a run → abort, nothing stored as valid; (d) second tab measuring at the same time → refused or the first is stopped `[spec]`; (e) `visibilitychange` → hidden → emergency stop (E-14) |
| Q-CAL1 | T2 + T3 | mic cal exactly once end to end (AD T-4, engine-spec E-42) | sim room with a known mic curve (the UMIK file used as the mic's true deviation) → engine → design and display: result equals truth within 0.01 dB; cal ×0 and ×2 each fail measurably (≥ 0.3 dB somewhere in 5–10 kHz). JS `applyCal` vs Python `spectra.py` on the same grid ≤ 0.001 dB incl. held edges (E-42 golden cross-language test). Design side already proven: `tests/py/validation/test_rew_regression.py::test_cal_applied_exactly_once` Architecture A21: a constant +3 dB cal file gives exactly −3 dB on H (≤ 0.001 dB); fixtures stay raw (cal is a consumer view, applied only in `spectra.py` and the display `applyCal`). D-019 / architecture v1.0.1 (AD V-2): DesignResult curves are already calibrated and never pass through `applyCal`. A constant +3 dB cal moves (1) the design curves, (2) the Analyze plot and (3) the Design-view plot each by exactly −3.000 ± 0.001 dB (unit: Python + `src/engine/cal.js`; E2E: plot data read in T4). The Analyze spatial average vs `DesignResult.curves.measured` (same positions, same smoothing) agree within 0.01 dB (E2E). AE tolerance (2026-12-22): 0.01 dB holds for a noiseless sim, compared on ≥ 1/6-oct smoothed magnitude over 20 Hz–20 kHz (not per bin; the engine's per-bin floor is NE ≈ −50 dB); with noise ±2σ from N̄. Pre-ringing resolution (design-spec v1.3 F-60): a click gives onsetMs = −1.31 ms (Hilbert tail), prePeakDb floor ≈ −51 dB; tests must not demand more. **A21 cross-view, revised (AE/architect, BUG-014, 2026-12-23):** (1) per-view cal shift −3.000 ± 0.001 dB in Analyze, Design and the design curves; (2) like-for-like: the same positions averaged with the design IR window (independent oracle path) vs Design measured ≤ 0.01 dB (verified 0.00001 dB, tests/py/validation/test_bug014_like_for_like.py); (3) Analyze full period vs Design: report only, no bound, always stated with the room RT60 / tail energy after +500 ms. |
| Q-STOP | T4-W | STOP and Esc on the real adapter | during playback into the tap: gain reaches 0 within T_stop = 50 ms + one render quantum; the scheduled `src.stop` exists from the start (E-10); measurement marked aborted, not analysed (E-14) |

**T4-W (AD T-1) in detail.** The real adapter code path (`io/webaudio.js`, SafetyPolicy, gate worklet, capture worklet,
channel mapping `discrete`) runs in the Playwright browser with the output rendered into a tap, never into a device.
Measured on the **rendered** output, per channel: RMS ≤ −35.00 dBFS (one period without fades), peak ≤ −12 dBFS, fade-in and
fade-out present and 50 ms long, silence after STOP within 50 ms + 128 frames, channels ≥ 4 exactly 0, the gain schedule as in
engine-spec U2. Capture: worklet frame stamps contiguous, recording aligned to the playback start (`r = 0` at frame f0) to
±0 samples with a looped-back tap. **T4-W passing on the same build is a precondition for any T5 run.**

### 2.2 US-002 SPA shell + UX (T4, simulated adapter only)

Runs against `index.html` with the simulated-room adapter (`?audio=sim[&room=<name>]`; there is no test-mode parameter: the strict policy is the default, D-011/D-014). No audio device is opened
in T4: test asserts `AudioContext` is never constructed with a real sink, or the adapter reports `sim`.

| ID | Test | Pass criterion |
|---|---|---|
| U-LOAD | load app | no console errors or warnings (warnings need a written justification), no network requests outside the origin (offline goal) except the Pyodide source while it isn't vendored (tracked as a gap) |
| U-NAV | views Setup, Measure, Analyze, Design, Export | each reachable by click and by keyboard; deep link/back behaviour `[spec]` |
| U-TIP | tooltips everywhere | automated sweep: every interactive element (`button, input, select, [role=button], [tabindex]`) and every element marked as a technical term `[spec: marker]` has a non-empty tooltip/`aria-describedby`; result listed per view; zero misses |
| U-ESC | Esc = stop | in every view, during simulated playback: Esc stops (sim adapter reports stop within 50 ms); STOP button visible in every view; the same on the real adapter in T4-W (Q-STOP) |
| U-LVL | level control | UI cannot set a level above the cap (try typing, arrow keys, pasting `0`); displayed cap matches engine cap |
| U-FLOW | main flow | Setup → measure 3 positions (sim) → Analyze shows TF, phase, GD, IR/ETC, SNR/coherence per channel and position → Design produces ≥ 2 variants with latency + pre-ringing shown (D-004) → Export downloads a zip (U-FLOW checks the download exists; content is checked in US-005 tests) |
| U-HOVER | hover readouts | hovering every plot shows a readout with frequency/time and value |
| U-PLOT | plot correctness | for a sim room with a known +10 dB peak at 50 Hz the Analyze plot readout at 50 Hz shows the peak value within 0.5 dB (plots show the data, not just "something") |
| U-ERR | error states | mic permission denied, no device with ≥ 3 channels, Pyodide load failure: readable message, no blank screen (simulated via adapter/test hooks `[spec]`) |
| U-VIS | look and feel | screenshots of every view at 1440×900 and 1280×800 attached to the test report; **ux-specialist reviews and signs off** (QE does not judge "slick") |
| U-A11Y | basics | every control has an accessible name; focus visible; contrast check of text vs background ≥ 4.5:1 on a sample of each view |

### 2.3 US-003 Design pipeline (T3 native, T4-P Pyodide parity)

Reference = rew-api `design_fir.py` semantics. "Golden" = values regenerated from it (§1.2).

| ID | Test | Pass criterion |
|---|---|---|
| D-CAL | mic cal applied | parsing REW/miniDSP cal formats; response of a flat IR with cal applied = −cal within 0.001 dB; golden comparison of `fr()` output |
| D-AVG | power average | uniform weights = mean of \|X\|² (exact to 1e-12 relative); phase is not averaged; weight 1 on one position = that position |
| D-WEIGHT | head-position weighting (METHOD §12) | weights normalised; the "cluster below ~150 Hz, broad average above" mode blends as specified `[AE]`; weights appear in the export metadata (cross-check with US-005) |
| D-SMOOTH | variable smoothing | width 1/24 oct ≤ 150 Hz, 1/6 at 600 Hz, 1/3 ≥ 2 kHz; golden comparison of smoothed M ≤ 1e-9 dB |
| D-TARGET | target shape | shelf +5 dB ≤ 40 Hz → 0 dB at 120 Hz linear in log f; −1 dB/oct above 200 Hz; exact against analytic formula |
| D-LEVEL | robust level | 10th percentile with dip exclusion; synthetic case with a null covering 14 % of the sub band: level moves < 0.5 dB vs the same response without the null (the naive percentile moves 3–4 dB); golden L0 and lv per channel ≤ 0.001 dB |
| D-CUT | cut only (D-002, CLAUDE.md "check after windowing as well", AD T-3) | for every variant and every test input: max gain of the **exported float32 taps**, evaluated by zero-padded DFT (≥ 8× the filter length) over **0 Hz–24 kHz** ≤ 0.0 dB, no tolerance above 0 dB, on the float64 **and** the exported float32 taps (architect 2026-12-22: A9 = full band 0–24 kHz, presets `checks.gainBandHz = [0, 24000]`; the 10–20 kHz figure is reported too). A failure only outside 10–20 kHz is still a failure → defect for the AE; nothing is loosened. Export is blocked if it fails (A9). Property test: 50 seeded synthetic rooms (random peaks, nulls, slopes) × presets dj / dj-lowlatency / live, **including flat rooms that need no correction** (where windowing ripple of the linear-phase parts would give +0.00x dB). **Cut-only by construction (D-019, design-spec F-41/F-42):** after windowing, exact DFT per channel over 0–24 kHz; if the maximum over all channels of the set is > 0 dB, **all** channels are scaled by −(max + 0.01 dB) and the trim is recorded in `checks.cutOnlyTrimDb`. D-CUT asserts: (a) afterwards ≤ 0.0 dB exactly on the float64 and float32 taps, 0–24 kHz (plus a 10 Hz–20 kHz report); (b) a flat sim room (C = 0 over wide bands) gives trim > 0 and then passes; (c) the inter-channel relation is unchanged (Δ ≤ 1e-12 dB); (d) **EA/EA0 (A8): trim must be exactly 0**, otherwise a defect; (e) the trim is visible in the export metadata and the Design view; (f) F-42 thresholds via synthetic boosts (+1.5 dB → warning `cut-only-trim-large`, +4 dB → error, export blocked), per design-spec v1.3 §9; a shortened pre is **not** a trim case (verified 2026-12-22: EA preS 0.1 s → trim 0) and is tested by D-TRUNC instead. The trim is evaluated on the float32-rounded taps with a ≥ 8× DFT, the same evaluation as this test. Measured 2026-12-22 on EA/EA0: max gain Sub −0.153 dB, mains −1.65/−1.83 dB (0–24 kHz) |
| D-MINPH | minimum phase | cepstral result: magnitude equals input within 1e-6 dB; impulse response energy is front-loaded (no pre-ringing: energy before t=0 ≤ −100 dB) |
| D-XO | L-R4 200 Hz zero phase | \|HP\|+\|LP\| = 1 (1e-12); −6.02 dB at 200 Hz; 24 dB/oct asymptote |
| D-HP | sub HP L-R8 22 Hz | −10 dB at 20 Hz, −27 at 15, −55 at 10, −1 at 28 Hz (each ± 0.5 dB, METHOD §7); zero phase vs minimum phase variant selectable |
| D-ALIGN | delay/polarity scan | synthetic: sub with known +1.0 ms and inverted polarity → found polarity −1 and delay within ±1 sample; golden EA: identical delay (samples) and polarity, loss within 0.01 dB |
| D-AP | low-end phase correction | identical in all channels (bit-identical arrays); on a synthetic minimum-phase 70 dB/oct roll-off the group delay at 32–50 Hz drops to < 10 ms; golden R and AP ≤ 1e-9 |
| D-WIN | windowing (METHOD §9) | PRE 500 ms: windowed vs ideal over 28 Hz–20 kHz mains ≤ 0.02 dB / 0.1°, sub ≤ 0.09 dB / 1.3°; PRE 50 ms without AP: same check; truncation error is computed and reported to the caller |
| D-TRUNC | truncation warning (design-spec F-45) | EA with preS 0.3 s → warning `fir-truncation-large` (sub FIR error ≈ 0.41 dB), trim 0; preS 0.1 s → sub ≈ 2.4 dB error, still trim 0 and max gain < 0; thresholds firErrorDb > 0.2 dB or > 2° |
| D-LONG | long filters (D-005) | 57,600 taps produced and exported; no cap at 16,384 anywhere (also a 2^17-tap case) |
| D-GOLD-EA | reproduce rew-api EA (US-003 last AC) | same inputs (new seat 7 positions, roll-off from old seat, cal): taps vs golden float64 ≤ 1e-6 × peak; vs the float32 WAVs in REAPER (read with `scipy.io.wavfile`) ≤ 1e-6 × peak; length and pre-delay identical; sub delay/polarity identical; levels ±0.001 dB. **Verified 2026-12-22** (`tests/py/validation/test_rew_regression.py`): taps bit-identical to the WAVs (max \|Δ\| = 0), ≤ 4.2e-8 vs golden, delay/polarity/levels identical |
| D-GOLD-EA0 | same for EA0 (preset **dj-lowlatency** = `--no-ap --hp-minphase --pre 0.05`, D-023) | same criteria. **Verified 2026-12-22**, bit-identical to the WAVs |
| D-LIVE | preset `live` (design-spec F-44, on the EA inputs; no rew-api reference) | (1) \|HP_min + LP_min\| = 1 ± 0.01 dB over 10 Hz–20 kHz, both minimum phase; (2) causality: energy at t < −0.5 ms re design t = 0 ≤ −80 dB per filter; (3) latency per filter ≤ 10.0 ms and = preS + its alignment share (F-34: a negative sub delay goes to the mains), `latencyMs` per role + `latencyMaxMs` in result and meta.json (A12); (4) FIR vs ideal 28 Hz–20 kHz where \|H\| > −40 dB: **≤ 0.05 dB / ≤ 0.5°** (binding, design-spec v1.4); (5) cut-only F-41, trim 0; (6) summation vs dj-lowlatency: alignment score ≥ dj-lowlatency − 0.5 dB, worst pair ≥ worst − 1.0 dB, predictedAverage (1/6 oct) within ±1.0 dB over 35 Hz–12.5 kHz; (7) system group delay at 32–50 and 100–300 Hz vs dj-lowlatency: report only. Regression anchors: design-spec §10 reference values **Verified 2026-12-22 (D3b)** in `test_design_d3_qe.LivePreset`: latency L/R 3.000 ms (pre 2 ms + 1 ms alignment share), Sub 2.000 ms, all ≤ 10 ms; energy before −0.5 ms −220 / −219 / −175 dB; cut-only (max gain −1.65 / −1.83 / −0.15 dB), trim 0; FIR error ≤ 0.018 dB / 0.11° (design check values); loss −0.489 vs −0.493 dB, worst −0.750 vs −0.750; predictedAverage max |Δ| 0.022 dB; min-phase LR4 sum flat (oracle cepstrum, ≤ 0.01 dB). |
| D-PAR | Pyodide parity (T4-P) | same fixture in Pyodide vs native: max \|Δh\| ≤ 1e-9 × max\|h\| `[AE]` (different numpy/pocketfft builds, float64); discrete decisions identical: sub delay, polarity, **dip mask** and the level percentile sample (AD T-12: ties can flip and then everything differs); logs Python/numpy/scipy versions of both **Closed 2026-12-22** (current code, Pyodide 0.27.2 from local `vendor/pyodide/`, Chrome 159; native CPython 3.14.10 / numpy 2.5.4 / scipy 1.18.1; reference written by `tests/browser/dump_native_parity.py`): float64 taps max \|Δ\|/peak ≤ 5.9e-16 (EA and EA0, all channels), dip mask and level mask identical (0 of 1073 points differ), sub delay/polarity and L0 identical. Rerun after any change to `src/design/` or Pyodide |
| D-PERF | Pyodide performance | first Pyodide load < 30 s, cached < 10 s; one variant design (7 positions × 3 ch, N = 2^18, incl. alignment scan) < 30 s in Chrome on the owner's Mac `[AE/UX]`; UI stays responsive (design runs in a Worker `[spec]`) |

### 2.4 US-004 Validation against REW

| ID | Tier | Test | Pass criterion |
|---|---|---|---|
| V-FIX | T1/T3 | fixtures | `make_fixtures.py` produces all files of §1.2; JS loader reads them; float32 round trip exact |
| V-OFF-DESIGN | T3 (+T4-P) | offline design comparison | = D-GOLD-EA + D-GOLD-EA0, plus a generated report (`tests/reports/us004-offline.md` `[spec: path]`) with per-band differences and the scalars |
| V-OFF-ENGINE | T2 | engine on REW truth (architecture A17 first half) | **Truth definition (AD T-8):** the REW IRs are 131072 samples (2.73 s incl. 1 s pre-roll) > L = 65536 and would alias in time when played periodically. Truth = each REW IR cut to −20 ms … +1.0 s around t = 0 (10 ms half-cosine fade-in, 200 ms fade-out), i.e. ≈ 49,000 samples < L; the simulator plays the multi-noise stimulus through these truncated IRs (7 positions, 8 ppm drift, noise as engine-spec S5c). Pass: NE_β ≤ −50 dB in bands where \|H_true\| ≥ max − 40 dB; relative timing Sub−L and R−L ± 0.02 samples (engine-spec S3) AE (2026-12-22) additionally: magnitude ±0.1 dB at 1/6 oct; per bin ≤ 0.05 dB / 0.5° only where the 1/3-oct level ≥ max − 30 dB (per-bin errors blow up at room dips); relative delay ±0.005 ms. The tighter of each pair applies. |
| V-OFF-CHAIN | T3 | engine output → design | the IRs recovered in V-OFF-ENGINE fed into the design give EA within magnitude ±0.2 dB / delay ±1 sample of the golden `[AE]` |
| V-LIVE-REPEAT | T5 | autonomous live repeatability | see §5 E-LIVE-2 |
| V-LIVE-REW | owner | einmessen vs REW at the same positions | **needs the owner** (REW measurement and mic placement, AD S-3). Plan: owner measures in REW at position X; einmessen measures (pink noise) at the same position without moving the mic; compare relative delays (±0.05 ms) and 1/6-oct magnitude shape after level alignment (±1 dB 50 Hz–10 kHz where SNR > 30 dB) `[AE]`. Not part of the autonomous REVIEW gate; recorded as an owner-acceptance item. |

### 2.5 US-005 Persistence and export

| ID | Tier | Test | Pass criterion |
|---|---|---|---|
| P-IDB | T4 | IndexedDB | save session, reload page, session restored; values bit-identical (Float32/Float64 arrays compared element by element) |
| P-BIG | T4 | realistic data volume (AD T-10) | session with 8 positions × 3 ch incl. raw recordings (≈ 7 MB each): IDB save + reload, `navigator.storage.persist()` requested and its result shown, session export/import round trip bit-identical; timings logged — UI round trip (3 positions × 3 ch, 123 arrays, 26.8 MB) **verified 2026-12-23** in `tests/e2e/main_flow.py`: download → import → download, every array's bytes identical (sha256), every other value identical after the importer's id remapping; 8-position volume and timings still open, main thread never blocked > 100 ms (Long Tasks observer, architecture A15) `[spec: limits]` |
| P-JSON | T1 | JSON export/import | round trip lossless for all fields incl. typed arrays, NaN/±Inf handling defined `[spec]`; schema version field present; unknown future version → clear error Partly verified 2026-12-22: Float32 incl. −0, denormal, NaN and Float64 t0S round trip bit-identical; schema-version/malformed cases still open (P-BAD). |
| P-BAD | T1 | malformed input | truncated JSON, wrong types, missing fields, huge arrays → error message, no exception escapes, existing session untouched |
| P-WAV | T1 + T3 | WAV writer | 48 kHz, IEEE float 32, Tops 2 ch (ch1 L, ch2 R), Sub 1 ch; parsed by an **independent** parser (Python `scipy.io.wavfile`, T3) → samples bit-identical to the in-memory filter; header fields exact (RIFF sizes, fmt 3, block align) **Verified 2026-12-22 (U3)**: `tests/sim/store-artifacts.test.js` → `tests/py/validation/test_store_independent.py`: EA Tops/Sub through `encodeWavFloat32`, read by scipy (warnings = errors): bit-identical to the source taps and to the rew-api WAVs; header fields exact (fmt 3, 18-byte fmt + fact). |
| P-LONG | T1 | lengths | 57,600 and 2^17 taps export correctly (D-005) Verified 2026-12-22: 2^17-tap mono and a 1-frame 3-channel file, bit-identical via scipy. |
| P-ZIP | T1 + T3 | zip | readable by Python `zipfile` (independent implementation); CRCs valid; contains both WAVs + metadata JSON Verified 2026-12-22: `writeZip` (binary, UTF-8 text, empty, nested name) and `buildFilterZip` (EA, tops-sub) pass Python `zipfile.testzip()`; WAVs inside bit-identical; cut-only-failing design → `ExportError(cut-only)`. |
| P-META | T1 | metadata | latency/pre-delay (= PRE in ms and samples), variant name, design parameters, weights (D-WEIGHT), gains: each gain is labelled as "in the filter" vs "to be applied by the playback system" (AD S-5, e.g. sub +6 dB for REAPER's (L+R)/2) |
| P-CAL | T1 | cal file import | REW format (the fixture file) and miniDSP format (synthetic sample) parse to the same curve; malformed file → error |

---

## 3. Specification-compliance mapping (L-024)

Governing specifications: D-001…D-015, METHOD.md, CLAUDE.md rules, user-story ACs, `docs/engine-spec.md` (its MUST items
E-01…E-43 are covered through its own test IDs S/U/A, see §2.1) and architecture.md §7 (A1–A17, §3.1). Architect signs off on this mapping; the advocatus-diaboli challenges every gap.

| Requirement | Source | Test(s) | Gap / justification |
|---|---|---|---|
| Browser-only, no server | D-001 | U-LOAD (no foreign requests) | Pyodide CDN until vendored: tracked gap, owner/architect decision |
| Mic without EC/NS/AGC | D-001, spike T3 | E-LIVE-0 (getSettings check) | only verifiable live |
| Cut only, also after windowing | D-002, CLAUDE.md | D-CUT (all variants, property test, full band) | none |
| Multiple variants per application, latency in metadata | D-003 | U-FLOW, P-META | none |
| Pre-ringing and latency shown per variant | D-004 | U-FLOW, U-PLOT (values), D-WIN (numbers) | none |
| Long filters, no 16,384 cap | D-005 | D-LONG, P-LONG | none |
| Periodic pink, L = 65536, per-channel seed; band 16 Hz–21 kHz | D-006, D-015, US-001 | U1, Q-STIM-HASH | none |
| Hadamard: M = 4 for ≤ 3 ch, M = 8 for 4–7 ch, row 0 unused; 2 periods per segment; fades inside prefix/suffix | D-006, D-015, engine-spec E-09 | U3, S12, S13, S14, Q-SENS | none |
| Two-pass drift correction; resampling Kaiser sinc 32 taps | D-006, D-015 | S3, S13, U4, Q-SENS | none |
| Exact separation H_c = (Σ±Y/M)/X_c; analysis windows shifted by the detected arrival | D-006, D-015 | S1, S2, S4, S6, S9, S10 | none |
| SNR/coherence per frequency from block variation; Q10 and E-37b as separate figures | D-006, D-015, L-P02 | S5, S6, S7, S15, U6, ES-A5/A6 | none |
| Up to 7 channels at once (M = 8) | D-006, engine-spec §0 | S14 | live limited to ch 1–3 by D-007 (justified, sim covers 4 ch) |
| Log sweep (optional/later) | README, D-006 | sim only `[spec]` | **never live autonomously** (D-007 forbids sweeps); live sweep test needs the owner |
| Only pink noise, ≤ −35 dBFS RMS, ch 1–3, never change REAPER/REW | D-007 | §5 checklist, E-LIVE-* preflight | enforced by procedure + in-page preflight assertion |
| Strict policy is the default; widening only via `local/safety-unlock.json` (owner), ceiling −30; no device fallback; dead-man gate | D-011, D-014 | Q-POLICY, Q-NOFALLBACK, Q-GATE, T4-W, §5.2 item 2 | the owner unlock file itself is never tested on disk (tests must not touch `local/`); covered by injecting an in-memory policy |
| Clock slips / capture gaps flagged, measurement invalid | engine-spec E-17, S11 | S11, Q-SLIP | none |
| Mic cal applied exactly once, in exactly two places (design, display) | METHOD §3, engine-spec E-42 | Q-CAL1, D-CAL, `test_cal_applied_exactly_once` | none |
| Hard cap (strict −35), 50 ms fades, emergency stop (E-14 triggers incl. hidden tab) | D-007, D-014, CLAUDE.md, US-001 | U2, Q-POLICY, Q-STOP, Q-FAULT, U-ESC, U-LVL, E-LIVE-4 | none |
| IR window −20…+500 ms, absolute timing preserved | METHOD §3 | D-GOLD (via `fr()` golden) | none |
| Cal applied by us (REW IRs exclude it) | METHOD §3 | D-CAL, D-GOLD-EA | none |
| Power average, no phase average | METHOD §4 | D-AVG | none |
| Variable smoothing 1/24→1/6→1/3 | METHOD §4 | D-SMOOTH | leave-one-out validation (smoothing_loo.py) not re-run: it validates the parameter choice, not the implementation; justified |
| Target shape, explicit parameters | METHOD §5 | D-TARGET | none |
| Level: 10th percentile, one level for all, dips excluded | METHOD §5 | D-LEVEL | none |
| C = min(0, T−M), held outside range, 9-pt boxcar, min phase | METHOD §6 | D-CUT, D-MINPH, D-GOLD | none |
| L-R4 200 Hz zero phase; L-R8 22 Hz HP | METHOD §7 | D-XO, D-HP | none |
| Delay/polarity scan over all positions | METHOD §7 | D-ALIGN | none |
| Low-end all-pass, identical in all channels, roll-off from old seat | METHOD §8 | D-AP, D-GOLD-EA | none |
| PRE 500/50 ms, window −PRE…+700 ms, fades 50/100 ms, exact-DFT checks | METHOD §9 | D-WIN, D-GOLD | none |
| WAV 48 kHz float32, Tops stereo, Sub mono | METHOD §9, US-005 | P-WAV | none |
| Gains: what the filter carries vs the playback system | METHOD §10, AD S-5 | P-META | none |
| Verification/prediction (METHOD §11) | METHOD §11 | — | **gap**: prediction display is part of US-002 Design view (U-FLOW checks presence, U-PLOT values). Group delay / decay analysis views: U-PLOT extension once ux-spec defines them `[spec]` |
| Head-position weighting | METHOD §12, US-003 | D-WEIGHT, P-META | parameters `[AE]` |
| Live REW comparison | US-004 | V-LIVE-REW | needs the owner (AD S-3); offline V-OFF-* is the autonomous mitigation |

### 3.0 Retired v1 engine IDs → engine-spec IDs

E-STIM-1/2 → U1; E-STIM-3 → U3; E-STIM-4 → U2 + Q-POLICY; E-STIM-5 → U2 (gain schedule); E-STIM-6 → U2; E-SEP-1 → S1/S2;
E-SEP-2 → S4/S8; E-SEP-3 → S2/S6; E-SEP-4 → S8/S9/S10 + Q-LONG-TRUTH; E-DRIFT-1/2 → S3; E-DRIFT-3 → Q-SENS; E-SNR-1 → S5;
E-SNR-2 → S5/U6; E-SNR-3 → S7; E-ROB-1 → S11c; E-ROB-2 → S11a/b + Q-SLIP; E-ROB-3 → S9 + T4-W alignment; E-ADP-1 →
architecture §1 purity rule (Node imports `src/engine/index.js`); E-SAFE-1 → Q-STOP; E-SAFE-2 → Q-POLICY.

### 3.1 Architecture acceptance criteria (architecture.md §7) → test IDs

| A# | Test IDs | Note |
|---|---|---|
| A1 | U1, U3, Q-STIM-HASH | |
| A2 | S2, S3, S14 | engine-spec tolerances are tighter than A2 |
| A3 | Q-SENS | |
| A4 | S5, S7 | ±2 dB per engine-spec (A4 says ±3) |
| A5 | S11, Q-SLIP, T4-W capture alignment | |
| A6 | U2, Q-POLICY, Q-STOP, Q-GATE, U-ESC, U-LVL | cap is −35 strict (D-014), not −30 |
| A7 | E-LIVE-2 | §5, QE only |
| A8 | D-GOLD-EA, D-GOLD-EA0 | plan is stricter than A8 (±0.05 dB / ±0.5°): same algorithm in float64 ⇒ ≤ 1e-6 relative vs golden, ≤ 0.01 dB / 0.1° vs the float32 WAVs; `[AE]` to confirm |
| A9 | D-CUT | full band 0–24 kHz (architect confirmed) |
| A10 | D-WIN | |
| A11 | D-LONG, P-LONG, P-WAV | |
| A12 | U-FLOW, P-META | |
| A13 | P-JSON, P-IDB | |
| A14 | U-LOAD | |
| A15 | D-PERF + engine timing in U-FLOW | main-thread block > 100 ms measured with a Long Tasks `PerformanceObserver` in T4 |
| A16 | U-TIP, U-ESC, U-HOVER | |
| A17 | V-OFF-ENGINE, V-OFF-CHAIN | |
| A21 | Q-CAL1, `test_cal_applied_exactly_once` | cal exactly once; JS/Py golden ≤ 0.001 dB |

---

## 4. Quality gate: when a story may go to REVIEW

The worker reports to the QE; the QE checks the evidence and reports the test summary to the orchestrator. A story
enters REVIEW only if **all** of these hold:

1. **Full-suite evidence:** `node tests/run.js all` output pasted verbatim (not paraphrased) from a run **after the last
   code change**, showing 0 failures and **0 skips** for that story's tests (missing fixtures are not an excuse).
2. **Determinism:** the suite was run twice; identical results (the runner prints a digest of the numeric results per
   test `[spec]`; until then: identical pass/fail and identical printed metrics).
3. **Every AC of the story maps to a passing test ID** in §2 or to a named reviewer sign-off (e.g. U-VIS by
   ux-specialist). Untested ACs are listed explicitly in the test report.
4. **Spec-compliance table (§3) has no unjustified gap** for that story; architect has signed off on the mapping.
5. **Tolerances confirmed:** every `[AE]` tolerance used by the story's tests is confirmed by the audio-engineer (or
   changed, with the rationale written here).
6. **Story-specific:**
   - US-001: S1–S15 and U1–U6 pass; Q-* pass (Q-SENS proves sensitivity); **T4-W passes**; E-LIVE-0…5 done under §5,
     or E-LIVE-0 is a documented "no-go" and the live AC is reported as an owner item (then DoD "Tested" stays open).
   - US-002: T4 run with screenshots; U-TIP zero misses; ux-specialist sign-off on U-VIS.
   - US-003: D-* pass natively **and** D-PAR passes in Pyodide; D-CUT property test included.
   - US-004: V-OFF-* pass with the generated report; V-LIVE-REW listed as open owner item.
   - US-005: P-* pass incl. the independent parsers (scipy/zipfile).
7. **No open critical/high defects** against the story in `docs/project/defects.md`.
8. **No new console errors**, no unexplained warnings in T0–T4 output.
9. **Regression:** after a defect fix, the whole suite (not just the fixed test) is rerun and attached.

A "PASS" without command output is sent back. Failing tests are never classified as cosmetic (L-015).

---

## 5. Live tests (T5) under D-007 / D-011 / D-014

Executed **only by the QE** through the Playwright MCP browser, only with the app's WebAudio adapter and the strict default
SafetyPolicy, only after T0–T4 **and T4-W** pass on the same build (cap, fades, channel mask, device check, gate and stop
are proven on the real adapter, rendered into a tap, before anything reaches a device).
**Status: blocked** until (a) engine M1 and T4-W are green, (b) the AE has signed off the live tolerances, (c) the AD has reviewed `tests/live/chain_snapshot.py` (D-018/D-020) and its reference snapshot has been taken, and (d) E-LIVE-0 is a "go". Procedure per D-018: **both** the read-only snapshot (9a) **and** the AE level ladder (9b) before the first live sound of a session.

### 5.1 Allowed and forbidden

- Allowed: periodic pink noise / the multi-noise stimulus; ≤ −35 dBFS RMS **per channel** (the strict default; test code also
  requests −35 explicitly); channels 1, 2, 3 only; output device BlackHole only.
- Forbidden: sweeps, sines, bursts, clicks, any other signal; levels above −35; channels ≥ 4; any output device other
  than BlackHole (in particular **not** the USBStreamer directly: that bypasses REAPER's attenuation); any REW or REAPER
  API call, including read-only ones (no `rew.py`, no `reaper.py`/reapy) and any change of routing, faders or plugins;
  cap or policy tests with real output (they run in T1/T4-W only); **creating, reading for modification or changing
  anything under `local/`** (D-014); any URL parameter or console call that tries to widen the policy.
- **Exception (D-053, AD §38 RE-1…RE-3):** exactly one tool, `tests/live/rew_input_cal.py`, may send exactly one request to REW: `GET /audio/input-cal`, on 127.0.0.1:4735.
  - Purpose: the AE's E-80 σ (dBFSAt94dBSPL).
  - Conditions: a one-off, run by hand by the QE only after the AD's, the team lead's **and the owner's** OK; the output goes into the report; never part of the preflight, a loop or a test run.
  - T0 guard: `tests/unit/qe-rew-static.test.js` (no other code in tests/, tools/ or src/ mentions port 4735; nothing references the tool; the tool contains one whitelisted GET only).
  - Every other REW call stays forbidden.
- Anything outside this list waits for the owner.

### 5.2 Safety checklist (before **every** live run; record each item with its value in the test report)

0. **Browser identity preflight (AD challenges.md §17, replaces CLAUDE.md "navigator.webdriver === true"):** the Playwright MCP Chrome
   reports `navigator.webdriver = false` because it is launched with `--disable-features=AutomationControlled` (evidence 2026-12-22 in
   tests/reports/e2e-sim-2026-12-22.md). All four, each recorded in the live report, any deviation → no sound:
   (a) every Chrome/Chromium main process with `--remote-debugging-port` or `--remote-debugging-pipe` has `--user-data-dir` under
   `~/Library/Caches/ms-playwright/mcp-chrome-`, and there is no other such process; (b) nothing listens on 127.0.0.1:9222;
   (c) in the page, read-only: `location.origin === "http://localhost:8765"`, the adapter indicator as expected, active policy
   kind === 'strict' (an owner unlock active → agents play nothing); (d) `test -e local/safety-unlock.json` → absent.
   The app opens the WebAudio adapter only with an explicit `?audio=live` (AD §17); the live harness sets it only after this preflight.
   Also: no other audio playing (TIDAL runs on this machine, AD).
   **Telemetry (D-059; AD §71 TP-1 withdrawn):** app.js attaches telemetry at page start, so records flow about 4×/s while audio is open, with or without the dock. After the page reload and before the owner starts the ladder, the QE confirms that records arrive in `tests/live/out/telemetry-<session>.jsonl` (`python3 -I tests/live/telemetry_summary.py` shows records); none → tell the team lead. The A/C-weighted levels (LAS/LAF/LCpeak) need the dock's live analysis; if they're missing it's only a note in the report, not a reason to ask the owner (agents never click it during her session). After the run: the summary's attestation line must say "chain-check only" for every start above −35.
   **MX-1 (AD §62, 2026-12-24):** Mixxx feeds the same BlackHole channels 1–3 that einmessen plays on ("mixxx main out" = 1/2, "mixxx hp out" = 3 → the sub). Before any sound: (a) the QE checks the Mixxx process state read-only (`pgrep -fl -i mixxx`) and reports it; (b) **the owner confirms, via the team lead, that Mixxx has no deck playing and no auto-DJ running, or is quit**. Agents never start, stop, quit or otherwise touch Mixxx (CLAUDE.md). No owner confirmation → no sound.

1. Build under test = build that passed T0–T4 and T4-W (same files; no edits since).
2. `local/safety-unlock.json` does not exist (checked with `test -e`, never created or opened for writing); the page reports
   the strict policy (cap −35, pink/multinoise only, ch 1–3, BlackHole only).
3. No other audio is playing: REW idle (not touched; if REW appears to be measuring, abort), no other browser tab
   with audio, only one `AudioContext` in the page.
4. Output device: the `sinkId`/label of the selected device is BlackHole (16ch); `setSinkId` succeeded (no fallback, D-011).
5. `AudioContext.sampleRate` = 48000, `state` = running; `destination.maxChannelCount` ≥ 3; channel interpretation discrete.
6. Mic: UMIK-1 selected; `getSettings()` shows echoCancellation/noiseSuppression/autoGainControl = false, 48 kHz.
7. **In-page preflight on the exact buffer that will be played** (via `browser_evaluate`, before start): per channel
   RMS ≤ −35.00 dBFS (one period, without fades) and peak ≤ −12 dBFS; channels ≥ 4 exactly 0; spectrum of each active
   channel pink (−3 dB/oct ± 0.5 dB over 50 Hz–10 kHz); fade-in and fade-out present; `src.stop` scheduled. Any failure →
   abort, file a defect.
8. Duration bounded: auto-stop configured, total playback ≤ 40 s per run (B = 3 ≈ 33 s stimulus); ≤ 6 runs and ≤ 5 min
   total playback per session.
9c. **D-024: no arbitrary page code while sound can play.** During T5 the QE uses `browser_evaluate` only for read-only
   queries (state, levels, results); no WebAudio graph changes, no engine calls from the console (AD: the governor can't close that
   residual risk).
9d. **D-026 output device:** label exactly matches `/^BlackHole 16ch\b/` (verified string recorded) and `maxChannelCount === 16`.
9e. **Path gains in every live report** (AD, challenges.md §13, from the reference snapshot): BlackHole → USBStreamer Tops ≈ −26.8 dB,
   Sub ≈ −26.2 dB; ReaVerb OFF on both; master −inf without hw out; no monitoring FX; no digital L/R → Sub path. At −35 dBFS RMS that is
   ≈ −62 dBFS at the interface.
9a. **Chain check (D-018, D-020):** `python3 -I tests/live/chain_snapshot.py --check` must exit 0 (GO). The script reads all
   tracks and the master: volume/pan/mute/phase, FX enabled/offline and every parameter (ReaVerb wet/dry), sends, receives and
   hardware outputs, a SHA-256 of each track chunk (no separate FILELDR field: the ReaVerb state is encoded in the chunk, so the field was always empty; removed per AD, challenges.md §13); any difference from the reference, a read
   error, or a missing reference → no sound, report to the orchestrator. It does not import reapy; it speaks the reapy wire
   protocol itself, and every call passes an explicit whitelist of Get*/Count* RPR names (no Set*, no GetSet*, no actions),
   refused before any byte is sent (offline tests: `tests/py/test_chain_snapshot.py`). The reference (`--reference`, first run,
   never overwritten without the owner) records the state the owner left. It is taken once, before the first live sound,
   and counts as **owner-authorised via D-007** (orchestrator); it is stored with `takenBy`, `authorisedVia` (the D-007 quote)
   and `approvedByOwner`. **Owner confirmed the reference on 2026-12-22 (D-028)**: `approvedByOwner: true` recorded by hand with
   the D-028 quote (the script itself always writes `false`). Open for the owner (AD): IDENT_IN/OUT = "CoreAudio Hauptgerät"
   (presumably an aggregate device). **Every live report names the reference and its approval.** First use (AD G-3): `--reference`, wait ≥ 1 min,
   `--check` twice, both GO; self-changing values only via the AD-reviewed `EXEMPT` list in the script. Also read (AD G-1):
   monitoring FX, audio device (IDENT_IN/OUT, SRATE, BSIZE), transport must be stopped, rec input/arm/monitor. An empty or
   truncated state chunk = unreadable = no sound. **AD-approved (challenges.md §10); reference taken 22:10:18, GO at 22:12:14, 22:12:41 and 22:48:50 (after the FILELDR removal).**
9b. **Level ladder = engine-spec v1.3 §9 A0 (D-018), before the first run of a session:** pink only, ch 1, 2, 3 in turn,
   2 s each at −50 / −45 / −40 / −35 dBFS RMS, 0.5 s silence between steps; abort at once (no retry, report for the owner) on
   any A0 condition: mic peak ≥ −10 dBFS, mic RMS > −25 dBFS, a level step outside +3…+7 dB per +5 dB, no signal at −35,
   wrong channel identity (sub band ratio), or > ±6 dB vs the previous ladder. Thresholds live in engine-spec A0; this plan
   doesn't restate them further.
9. Stop path ready: Esc / STOP and the gate proven in T4-W for this build; the QE keeps `browser_press_key Escape` as the
   next action if anything looks wrong (unexpected level, wrong channel, error in console).
9a. **strictRamp ON (AD §37 ST-3, D-050 amendment 2):**
    - after the agent's arming, read (read only) the governor's strictRamp state or its arming log line: it must report strictRamp ON / not atRig. The field name comes from worker-engine (E-70).
    - In the safety-check dialog the agent ticks only the gain and people boxes, **never** "I'm at the rig and can reach STOP" (CLAUDE.md).
    - T0 guard: `tests/unit/qe-strictramp-static.test.js` (no `strictRamp: false` / `atRig: true` / at-rig box click in agent-run code).
    - Any deviation → no sound.
9c. **Chain attestation before every program above −35 dBFS RMS (D-056, AD §43 CC20-1 / §44 AT-1, architecture §3.1):**
    - Immediately before each such start (every ladder channel or rise above −35, every run, every live-TF chunk and **every Extend**, every preview), run the read-only `tests/live/chain_snapshot.py --check`.
    - Only on an exact GO does it write `tests/live/out/chain-go.json` = { source 'chain-check', verdict, snapshotSha (unique per snapshot), takenAt, referenceSha }. The engine pulls it at the start, and it is valid ≤ 60 s and single use.
    - **NO-GO reason file (AD §57 NG-1…NG-6, team-lead decision 2026-12-24):** every NO-GO exit (differences, read error, not stopped, routing, no/unapproved reference) REPLACES the file with `{ source 'chain-check', verdict 'NO-GO', reasons: [code], takenAt }` and nothing else (no nonce/referenceSha/mode/gain). Codes: the closed list `NOGO_CODES` in `chain_snapshot.py` = the engine's `CHAIN_NOGO_CODES` (selftest-pinned): chain-routing-not-diagonal, chain-routing-unknown, chain-differs-from-reference, chain-unreadable, chain-not-stopped, no-reference, reference-not-approved. Single writer, tmp + `os.replace`; if the NO-GO write fails the file is deleted (fail closed). Every check overwrites. The engine refuses a start on it; the UI shows the reason and the check's age (unknown code → "unknown reason", still NO-GO). The engine and UI never write it (OA-4 / AT-S3).
    - Tests (NG-5): (i) every NO-GO path writes its code, (ii) GO then a failed NO-GO write → no file, no tmp left: `tests/py/test_chain_snapshot.py`; (iii) start refused per code + follow-up stop with the reason, (iv) GO-shaped extras / near-miss verdicts refused, (v) unknown/malformed codes → generic text: `tests/sim/attestation-qe.test.js`.
    - The harness never calls anything in the page for this (D-024), and never writes under local/.
    - The live report lists `source: 'chain-check'` and the snapshotSha for each start above −35.
    - **One mode only:** `--check`, a full check while REAPER is silent, the one-off pre-sound check of an AGENT harness. Never during the owner's sessions, never while she plays (owner 2026-12-25: no REAPER watch mode).
    - **Multi-program ladders above −35 (architecture §3.1 "Waiting in silence"):**
      - Before each ladder program above −35, the engine holds the sequence SILENT in `waiting-chain`, shown as testid `ladder-waiting-chain-check`, and polls chain-go.json itself every ≤ 2 s.
      - The harness:
        - reads that testid (a chained read-only DOM read, no page writes);
        - then runs the full `chain_snapshot.py --check` (≈ 17 s; the GO is then ≈ 17 s old of its 60 s);
        - never clicks anything.
      - The engine picks the GO up by itself. Waiting ends after 180 s, engine-held, with 'chain-wait-timeout' and the sequence ends.
    - **Why (AE, rig-facts-from-mugge.md):** −20 dBFS pink at the REAPER Tops reference ≈ 0.56 W into the tops (≈ 11 dB below their 7 W). With REAPER bypassed it would be ≈ 270 W, which destroys them. The attested chain state is the primary protection, together with D-026 (BlackHole only).
    - Note: "quieter than the reference" is NOT a GO for the attestation, because a changed chunk hash can hide automation. The owner retakes the reference for a new rig state (D-028, owner decision).
9g. **Reference gain per output (architect §3.1 SAFE-2, AD §55 SG-5; added 2026-12-24):**
    - The engine trusts only `STRICT_POLICY.chainReferenceGainDbByOut` as the per-output chain gain. Its value comes from the chain snapshot of the owner-approved reference (D-028), computed with the AE's formula (REAPER track/send/master gains from the snapshot plus the rig's analog constants). It changes **only together with** `chainReferenceSha`.
    - **Status: no value yet.** There is no current reference (D-057 pending: the 2026-12-22 one is archived as `chain_reference.2026-12-22.json`), and `chain_snapshot.py` doesn't compute gains yet.
    - **One pair (AD §60 WS-1):** `--reference` writes `tests/live/reference/chain_reference.json`; the GO binds to exactly that file. `chainReferenceSha` (= sha256 of that file) and `chainReferenceGainDbByOut` (= `chain_snapshot.py --gain` on that file) are set together in one change; `tests/py/test_chain_snapshot.py` checks the pair and that the file has every field the current code reads (WS-2; both skip until the file exists, then stay red until the constants match).
    - At the D-057 reference session (team-lead trigger, owner present, transport stopped): (1) `--reference`, wait ≥ 1 min, `--check` twice GO; (2) **the owner confirms in her own words: "amplifier knob unchanged since the reference"** (SG-5; the REAPER read can't see it; recorded by the team-lead with the D-028 approval, never by an agent); (3) the QE computes the per-output gains from that snapshot and sends them with the new sha to worker-engine and the architect.
    - Once the formula is implemented, every `--check` GO also writes `chainGainDbByOut`, computed the same way. It is a **cross-check only**, never a gain source (architect, FINAL 2026-12-24): higher than the constant for any output → the engine treats the file as NO-GO; absent → no cross-check. The only gain source is the reference constant; until it exists, drivers with confirmed power data are refused entirely (fail-safe).
9d. **Tops protection (D-058 / SAFE-3, AE v1.48/v1.49):**
    - read only, after arming: `governor.requiredHpByOutput()` must show ≥ 100 Hz (AE v1.50, = XO/2; owner: tops only above 200 Hz) on the tops' outputs (owner rig: outs 1/2), otherwise no sound. How it is read without page code (D-024) follows the field the engine/UI exposes; until then the Inspector/stim-HP display is the source.
    - A driver with protectionHpHz set but unconfirmed must refuse arming ('protection-unconfirmed').
9e. **Live report statement (AD, D-024):** the report states explicitly that no page-code writes (browser_evaluate changing state, engine imports or calls) happened during live sound. Only chained read-only reads are listed, with their purpose.
9f. **No operator chain attestation in agent runs (CLAUDE.md line 38, AD §49 OA-1…OA-4):**
    - Agents never tick "I have just checked the amplifier chain" (`ctl.chain-checked`, `governor.attestChain({ source: 'operator' })`).
    - Live report:
      - every agent start above −35 shows `chainAttestation.source === 'chain-check'` (read only, from the 'playing' event or governor log), never 'operator';
      - the count of operator attestations over the whole session is 0 (OA-3).
    - T0 guard (planned, built after the next live round; extends `tests/unit/qe-strictramp-static.test.js`):
      - agent code: the control only as a chained read; `attestChain(` only with a `qe-allow-operator-attest:` pragma in engine tests, never in e2e/live/browser/lib.
      - src/ui: exactly one attestChain call, in that control's handler, with the pragma, conditional on the user's tick.
      - OA-1: never pre-ticked or persisted (no `useState(true)`, no initial value from store/session, reset after every start).
      - OA-2: not reachable from shortcut tables or bulk "tick all" actions.
      - OA-4: `chain-go.json` is written only by `tests/live/chain_snapshot.py` (write_go after a parsed full GO); no other code in tests/, tools/ or src/ writes it.
9b. **Amplifier-gain reference intact (AD §40 AG-1/AG-3):**
    - agents never click "I changed the amplifier gain" (CLAUDE.md);
    - every ladder result of an agent run must have **no `referenceInvalidated`** field, read read-only from the result or the ladder display. If one is present → no further sound, report.
    - T0 guard: `tests/unit/qe-strictramp-static.test.js` (AG-1). In agent code, the button and the `gainChangedOuts` engine option appear only as a chained read-only read, or, for engine tests, with the `qe-allow-gainchange:` pragma (never in e2e/live/browser/lib). In src/ui there is exactly one onClick, with the pragma.
10. Log the start time, level, channels, duration and stop reason of every run, plus **rampMode** per run (from the 'playing' event: 'strict' expected) and the envelope summary (from, to, rate, ramp duration).
11. After the run: playback stopped (adapter state), `AudioContext` closed or suspended, no residual output.

### 5.3 Live tests

| ID | What | Stimulus | Pass criterion |
|---|---|---|---|
| E-LIVE-0 | **go/no-go, no sound** (AD T-9) | none | in the Playwright MCP browser: mic permission for the UMIK-1 granted, `setSinkId` reaches BlackHole, checklist items 2 and 4–6 hold; Chrome version recorded and compared with the spike's. **If any item fails, T5 becomes an owner item** (not "deferred") and the US-001 live AC is reported as "needs owner" |
| E-LIVE-1 | channel identity | pink noise, one channel at a time (1, 2, 3), 3 s each, −35 dBFS RMS | the engine detects the arrival on the mic for the driven channel only (≥ 30 dB above the others); does **not** need ears (owner confirmed the routing in spike T2) |
| E-LIVE-2 | engine-spec live acceptance, 2 runs back to back, mic not moved | multi-noise ch 1–3, B = 3 (≈ 36 s recording), −35 dBFS RMS | **ES-A1…ES-A7 and ES-A9** (engine-spec §9) with their thresholds; ES-A7 repeatability (≤ 0.01 ms L/R, ≤ 0.02 ms sub) is tighter than the US-001 AC (±0.05 ms) on purpose; ES-A5 thresholds are provisional, a miss is reported to the AE/PM and never lowered silently |
| E-LIVE-3 | noise estimator in the real room (ES-A6) | multi-noise with ch 3 assigned but silent | as ES-A6 |
| E-LIVE-4 | stop during measurement (part of ES-A1) | multi-noise, Esc after ~5 s, once per session | output gain 0 within ≤ 60 ms, measurement marked aborted, nothing stored as valid |
| E-LIVE-5 | plausibility vs REW (ES-A8) | from E-LIVE-2 | Sub−L 0.425 ± 0.1 ms, R−L 0.00 ± 0.1 ms; outside only a warning (mic position may differ). The proper comparison is V-LIVE-REW (owner) |

---

## 6. Test infrastructure

- Node: **v24.19** from nixpkgs (`nix shell nixpkgs#nodejs --command node …`). Built-in `node:test` and `node:assert`;
  no npm, no dependencies. ES modules; root `package.json` is `{ "type": "module", "private": true }` (architecture §2).
- Python: `nix develop ~/hacks/rew-api --command python3 -I …` (CPython 3.14, numpy 2.5.4, scipy 1.18.1), stdlib
  `unittest`. `EINMESSEN_PYTHON=/path/python3` skips `nix develop`. The runner passes `stdin: ignore` (`nix develop`
  swallows stdin) and turns `ResourceWarning` into errors.
- **`flake.nix` (architecture Q1) is deferred:** einmessen is a git repo, and Nix flakes only see git-tracked files, so an
  untracked `flake.nix` can't be used (`nix develop .` fails; `path:.` would copy the 54 MB fixtures into the store on every
  evaluation). It needs a `git add`, which waits for the owner (D-008). Until then the rew-api dev shell is used. It should
  pin `python312` to match Pyodide 0.27.
- Runner: `tests/run.js` (see `tests/README.md`), tiers `static`, `unit`, `sim`, `py`, `all`. Exit code ≠ 0 on any
  failure (verified with deliberately failing JS and Python tests). Prints a summary per tier and lists every skip. A tier
  without tests reports **EMPTY** and fails (never green). Python warnings raised in finalizers (unclosed files) fail the py tier.
- **No test touches the real REAPER** (127.0.0.1:2306): `tests/py/test_chain_snapshot.py` replaces the script's `socket` module
  with a guard that fails on any use and points `REFERENCE` at a non-existent path; it uses an in-memory fake REAPER (the
  "NO-GO: … track 'Tops'" lines in the py output come from that fake). Real access only via the QE's deliberate `--reference`/`--check`.
- **Due dates for `tests/sim/`** (currently: store artifacts only): S1–S16, Q-SENS, Q-SLIP, Q-PLAN, Q-LONG-TRUTH, Q-CAL1 (engine side) as
  soon as M1 is green (engine hooks from E0: `buildPlan`, `buildProgram`/`programFromPlan`, pure `analyse` with `testHooks`);
  V-OFF-ENGINE / V-OFF-CHAIN (A17) after that; the sim-adapter end-to-end measurement (`createAdapter('sim')` → `runMeasurement`)
  with M1; the E2E flows (Q6) when U4–U8 exist.
- Layout (ownership per architecture §2: Q = quality-engineer, E/D/U = workers):
  ```
  tests/
    run.js                 Q  tier runner
    README.md              Q
    lib/                   Q  rng.js, signal.js (FFT, convolution, dB, RMS), approx.js, sim-room.js (independent
                              reference simulator), fixtures.js — isomorphic (Node + browser)
    unit/lib-harness.test.js  Q  self-test of tests/lib
    unit/engine/           E  T1 for src/engine + src/contracts
    unit/store/, unit/ui/  U  T1 for src/store, pure src/ui logic
    sim/                   Q  T2 system-level simulation acceptance
    py/helpers.py, py/test_harness.py   Q
    py/unit/               D  T3 unit tests for einmessen_design
    py/validation/         Q  T3 rew-api regression (D-GOLD, A8–A10), A17
    browser/               Q  runner.html, harness.js, *.browser.js suites (T4)
    e2e/                   Q  Playwright flow scripts (sim adapter)
    fixtures/              Q  make_fixtures.py, small committed fixtures; rew/ generated; private/ (cal, git-ignored)
    reports/               Q  generated reports (not committed)
  ```
  Python test directories are discovered separately (no `__init__.py` needed); test module names must be unique across them
  (the runner checks).
- Static servers: sim E2E and runner pages on `http://127.0.0.1:8766/` (`tests/serve.py`, no-store; stale-module cache on :8765), live on `http://localhost:8765/`. Former note: the repo root on `http://127.0.0.1:8765/` (`python3 -I -m http.server --bind 127.0.0.1 8765 -d
  ~/hacks/einmessen`, already running), so `/index.html`, `/src/…` and `/tests/browser/…` share an origin.
- Verified 2026-12-22: `node tests/run.js all` → static, unit (6 harness tests), sim (none yet), py (5 harness/fixture
  tests) all PASS; `tests/browser/runner.html?suite=lib` in the Playwright browser → 3 pass, 0 fail, 0 skip (incl. loading the
  REW fixtures via fetch).

## 7. Reporting

Workers report per tier: the exact command, the full runner summary, and for failures the failing assertion text.
The QE compiles a test report per story (`pass/fail` per test ID with evidence) and files defects in
`docs/project/defects.md` via the PM (format: orchestration.md, defect format), each with the failing command,
expected vs actual, story and AC.

## 8. Open items for this plan

- AE sign-off 2026-12-22: D-GOLD-EA (≤ 1e-6 golden; ≤ 0.01 dB / 0.1° vs WAVs; A8 tightened to the same), D-PAR ≤ 1e-9 (an
  alignment argmax flip between Pyodide and native is a finding, not noise), V-OFF-ENGINE (see row), engine tolerances per
  engine-spec v1.2 §8–§9 (S11 extended with more slip cases; live sub quality per ES-A5: Q10 ≥ 15 dB over 30–250 Hz at
  1/12 oct, provisional). U2 is corrected (reject, never clamp). Still open: other D-* tolerances, V-OFF-CHAIN.
- Remaining `[spec]` interfaces → architect / workers: test hooks to disable the cyclic prefix and drift correction
  (Q-SENS), plan-shape errors (Q-PLAN), the in-memory policy injection (Q-POLICY), the dead-man time (Q-GATE), second-tab
  behaviour (Q-FAULT d), NaN/Inf in session JSON (P-JSON), P-BIG limits, report paths, the technical-term marker for U-TIP.
- Session-JSON fixture (Q3, architect amendment: fixtures carry the Measurement fields ir, t0S, role/kind, positionId,
  sampleRate) → generated with `einmessen_design.import_npz` output shape once `src/contracts/measurement.js` exists; the
  .f32 + manifest set stays as the JS-side source. Cross-check: our .f32 → import_npz(mapping) and worker-design's
  import_npz(npz path) give identical Measurements (already implied by the bit-exact D-GOLD results).
- One Python dev shell (AD T-11): einmessen's own `flake.nix` with pinned versions (python312 to match Pyodide) once the
  owner allows `git add` (D-008); rew-api then stays only the golden source. Until then: the rew-api shell.
- Pyodide vendoring (offline, `vendor/pyodide/` is git-ignored) → architect; until then T4 needs network to the CDN.
- Committing the UMIK-1 cal file and the REW fixtures → owner (AD S-4).
- Chain check resolved by D-018/D-020 (snapshot + ladder, whitelist). `tests/live/chain_snapshot.py` is written and passes
  its offline tests; **AD review pending** before the first run against REAPER.

## 9. Dress rehearsals: the gates before each live session (QE, roadmap 2026-12-24)

No live call until the session's rehearsal passes **unattended**. The rehearsals are sim tests, run in the normal serial tiers.
**Owner-like room** (calibrated to the live 17:45 telemetry of 2026-12-24): idle mic −74…−77 dBFS broadband, −82.6 in-band
(200 Hz–5 kHz), pink with 1 Hz ±9 dB AM; Main L coupling −46.4 dB (m ≈ +7 at −30, +16 at −20); quiet start (m(−50) ≈ −13).
Disturbances are given in REAL level: a voice burst of 3 s at −32 dBFS RMS, a door burst of 0.3 s at RMS −30 / peak −12, and the
mic reading 10/15/20 dB low (or correctly). The owner's actions are simulated as she does them. The pause-panel attestation is
`attestChain` with the `qe-allow-operator-attest` pragma, sim only, and the attestations are counted. The governor runs on the
sim's virtual clock. **Fault cases must still stop or flag:** amp wake, a chain step in the ramp, a dead path, a wrong speaker,
a +12 dB step during the measurement, a door burst at −3 dBFS peak (E-14b), and BR-4 (a +6 dB step in block 2).

### 9.1 S1 (M1, tonight): `tests/sim/rehearsal-qe.test.js`
Main L: ladder → measurement at the confirmed level with the ladder's recommended blocks → result card (`runVerdict`,
`lastRunSummary`). Asserts: ladder confirmed at −30 (low-margin), measurement `ok`, card not "Poor", exactly ONE attestation
(US-020), E-93 items (1)/(2) as built (limitedBy, the mic check / warning), and the faults above.

### 9.2 S2 (M2–M4, 2026-12-25 morning): `tests/sim/rehearsal-s2-qe.test.js` + `tests/py/validation/test_rehearsal_s2_design.py`
- **All channels:** Main L, Main R and Sub ladder plus the joint step (each confirmed, the joint sum floor RA-7), then a
  3-channel measurement per position.
- **Multi-position sequence (E-94):** the ladder at the MLP only; positions never re-ladder (+3 dB → nothing, +8 → info
  'position-louder', +12 → (c) trip; 'chain-gain-changed' is ladder-only). P1…P7 (positions differ in delay/gain/room per position), one take each, plus a **re-measure**
  of one position (the new take replaces or adds as designed, US-011), per-position quality. The bursts land in some positions.
  With E-92/US-014 built, the disturbed blocks are re-taken; otherwise those positions are graded down, never stopped.
- **Attestation count = as designed** (one per sequence, US-020) and no refusal between positions within the sequence.
- **Design from those takes** (via the SPA's design request, `src/design/marshal.js` encode → `pyodide_entry.call`, native
  CPython): variants dj, dj-lowlatency and live; asserts agreed with worker-design: cut-only (≤ 0 dB at every frequency after
  windowing, CLAUDE.md), the prediction present per driver and consistent with the measured takes, the latency per variant
  within its budget (live ≤ LIVE_BUDGET_MS), pre-ringing reported, and the topology/rig coming only from the test profile
  (BUG-079/081: no rig value in code).
- **Faults:** as above, in the multi-channel ladder, plus a wrong-channel swap (L↔R) caught by the identity rule.

### 9.3 S3 (M5–M6, 2026-12-25 afternoon): `tests/sim/rehearsal-s3-qe.test.js` (+ e2e for the export download)
- **Export:** a WAV per driver, meta.json and the generated README, byte-checked (format, rate, length, cut-only on the exported
  taps, meta ↔ session consistency).
- **Verify in the sim** (live Verify needs the owner, D-046): the verification measurement against the prediction, the
  plausibility at −50 first (F-114), the verdict.
- **dB SPL target path:** relative mode (no cal / mic-reads-low → m ≥ +30 or the top) and SPL mode (a plausible cal → stop at
  the target, 75 default; the hearing limit), with LS-1…LS-4 (an additional stop only; HOLD-1 unchanged).
- **Mic-vs-mic calibration** (US-016, E-95, architecture §15.9): R1 → D → R2 at one position (one driver, B ≥ 3, m ≥ +30), asserted
  over 100 Hz–10 kHz at 1/6 oct: sensitivity ≤ 0.1 dB, response ≤ 0.2 dB per band in the clean sim, stated u ≥ the actual error,
  bands with u > 1 dB held, the repeat gate r = 0.5 dB (500 Hz–2 kHz), provisional R → u_S ≈ 4 dB, valid only at D's gain; R and D
  on different input devices (own clocks), the input switch disarms, D replays R1's levels. Sim first, then **live in S3**
  (R = the UMIK-1, D = the owner's second, uncalibrated mic). The REW SPL cross-check (E-95): the owner operates REW, agents read only.

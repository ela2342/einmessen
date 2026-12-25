# Challenges (Advocatus Diaboli)

Prioritised findings per document. Severity: critical / high / medium / low (critical and high block delivery).
Each finding ends with a concrete question or demand. Status: open / resolved (with reference).

## 0. User stories (`docs/project/user-stories.md`)

- **S-1 (resolved, 2026-12-22):** the roll-off model source for EA (`--rolloff-from design/old_position_1/irs.npz`) was flagged as
  missing. It exists: `~/hacks/rew-api/design/old_position_1/irs.npz` (old seat, 8 positions, roll-off model source);
  `~/hacks/rew-api/design/irs.npz` (new seat, 7 positions, the basis for EA). The AD's false alarm came from a truncated listing.
  US-004 fixtures need **both** files.
- **S-2 (high, open, passed to the PM):** head-position weighting (METHOD §12, the project ToDo, README "weighting towards the head
  position") isn't in US-003's acceptance criteria. Demand: add an AC, or record explicitly that it's deferred.
- **S-3 (high, open, passed to the PM):** US-004's live comparison against REW needs the owner (REW measurement at the same positions,
  mic placement). D-007 forbids changing REW/REAPER. Demand: split US-004 into an offline part (autonomous) and a live part (owner).
- **S-4 (medium, open):** the fixture for "mic calibration applied" is `~/Downloads/7161942.txt` (the `MIC_CAL` default in
  `design_fir.py`), which is outside both repos. Without exactly this file, EA can't be reproduced (it makes up to 1.8 dB at 5–10 kHz).
  Demand: copy it into the einmessen fixtures (the owner decides whether a cal file belongs in a later public repo).
- **S-5 (medium, open):** EA's gains/make-up (`switch_variant.py` GAINS, +6 dB sub because of REAPER's (L+R)/2) are REAPER
  specifics. Demand: US-005 must make clear which gains the export carries as metadata and which belong to the target system.

## 1. Architecture (`docs/architecture.md`, DRAFT v0.1, read 2026-12-22)

Verdict on the six decisions the architect asked about: (1) Preact+htm+uPlot **accepted**, (2) port instead of importing mugge
**accepted with a condition**, (3) raw recordings by default **accepted, but the export format is wrong**, (4) timing convention
**accepted with two gaps**, (5) threading **accepted, but safety mustn't depend on the main thread**, (6) contract ownership
**needs a machine-checkable cross-language contract**.

### High

- **A-1 Safety must not depend on a responsive main thread.** The governor, STOP and Esc all run on the main thread. A main thread
  blocked by IDB structured clone of 6 MB, a 70 MB base64 session export, a big plot render or a GC pause can't stop a buffer
  that's already scheduled (up to `maxDurationS` = 120 s). Demand: (a) a dead-man switch on the audio thread: the output goes
  through a gate worklet that fades to 0 within ≤ 200 ms unless it gets a heartbeat from the main thread; (b) rule plus A15
  test: no large IDB writes, exports or Pyodide marshalling on the main thread while `audio.playing`; (c) schedule long programs
  so the scheduled end is at most one plan (no `loop`) — already the case, keep it.
- **A-2 Never fall back to the default output device silently.** The spike does `new AudioContext({sinkId})`, and on failure
  `setSinkId` **if it exists**, otherwise it plays to the **system default** (possibly MacBook speakers or the USBStreamer
  directly = bypassing REAPER's −27/−25 dB, CLAUDE.md). Demand: `open()` verifies `ctx.sinkId === outputId` (and the
  label) and otherwise refuses. In test mode, additionally an allow-list on the output label (`BlackHole 16ch` only).
- **A-3 D-007 must hold without a human, and automation must not "acknowledge" it.** Test mode is opt-in (`?test=1`); the
  default cap is −30. The arming checklist (`session.safety`) is clicked by Playwright in E2E, so it guards nothing when agents
  are running. Demand: the default is **strict** (−35, pink/multinoise, ch 1–3, BlackHole only), and only an explicit owner
  unlock widens it to −30 (not URL-parameter based and not via the ack dialog; e.g. a `settings` key the owner sets by hand,
  and never by test code). Also: `safety.ackAt` must not re-arm automatically after a reload.
- **A-4 Dropout detection via worklet frame stamps sees nothing.** `currentFrame` in the worklet is always contiguous;
  input-side glitches (USB mic buffer under/overrun, Chrome's mic resampler) appear as inserted/dropped samples **in the
  signal**, not as gaps in the frame stamps. A glitch looks like a lag step, which the linear drift fit (pass 1) smears into a wrong
  ppm. Demand: detect lag steps (residual of the linear fit per segment; > 0.5 samples → warning or refuse), and the sim must inject
  **sample insertions/losses in the captured signal**, not frame-stamp gaps (adjust A5).
- **A-5 Cyclic prefix vs. measuring through filters.** Separation is exact only if latency jitter + IR length < L = 1.365 s.
  The verification measurement (METHOD §11: through the finished 500 ms + 700 ms filter, window −0.6…+0.5 s) plus system
  latency violates that. In addition, the segment boundaries in the recording depend on absolute latency (REAPER buffers, an
  active 500 ms FIR). Demand: the engine estimates absolute latency and IR length after pass 1 and warns/refuses if
  `latency mod L` or the IR length leaves the prefix; reserve a plan option `periodSamples = 131072` for verification
  measurements (format allows it already; validation must too).
- **A-6 Stimulus reproducibility is an irreversible format decision.** "X_c is recomputed from the plan, never stored" means
  stored raw recordings can only be re-analysed if `periodicPink()` + PRNG + band shaping stay **bit-identical forever**. A
  harmless "fix" to the pink filter makes every old recording worthless. Demand: `plan.stimulusVersion` and a golden test (SHA-256
  of the buffers for a fixed plan); changes only as a new version, old generators stay.

### Medium

- **A-7 Session export as base64-in-JSON doesn't scale.** 8 positions × ~6.7 MB raw + IRs → ≈ 70–90 MB JSON string;
  `JSON.stringify`/`parse` of that is memory-hungry and blocks the main thread (see A-1). The format is irreversible
  (`formatVersion: 1`). Demand: session export as **zip** (the zip writer exists anyway): `session.json` + `arrays/<id>.f32`
  (raw LE), streamed/in a worker. Plus `navigator.storage.persist()` on first save (otherwise Chrome may evict IDB under storage
  pressure, which means losing a venue measurement).
- **A-8 Cross-language contracts.** JSDoc typedefs in `src/contracts/` are invisible to Python; `einmessen_design` reads the
  same `Measurement`/`DesignParams` as dicts. Drift is pre-programmed. Demand: shared **golden JSON fixtures** (a small
  measurement, a DesignParams for each of dj/live) that the JS validators **and** the Python tests validate against; or a JSON Schema as the single
  source. Ownership by worker-engine is a bottleneck for D/U changes; that's fine as long as the architect decides fast.
- **A-9 Timing reference must be in every run.** t=0 = arrival of `timingRef` in the same run. If a single channel is re-measured at a
  position (e.g. only Sub, after moving the sub), the reference is missing and relative timing to the old run is lost. Demand: `buildPlan`
  enforces `timingRef ∈ channels`; "re-measure one channel" always plays the reference too. Also define "arrival" (peak of
  |analytic IR|? first threshold?) — for the band-limited sub as reference it's ±1 ms ambiguous; the reference may only be a main.
- **A-10 Three implementations of the same method.** rew-api `design_fir.py`, `einmessen_design`, mugge `room_correction`.
  I've verified the port decision: `soundfile` is imported in export/verify/coeffs_store/spatial_average, so it won't load in Pyodide.
  Demand: write down that `einmessen_design` is the **successor** (pure, CPython-capable) and that mugge should import it on re-integration,
  not the other way round. Otherwise there will be two diverging "truths".
- **A-11 Pyodide CDN vs. "offline at the venue".** A14 enshrines CDN access as allowed, so an einmessen session at a venue without
  internet can measure but not design. No SRI either. Demand: `PYODIDE_BASE_URL` already points at `vendor/pyodide/` in v1 (download
  core + numpy + scipy once, git-ignored, SHA-256 in `vendor/README.md`), CDN only as a fallback; A14 = "zero network" testable.
- **A-12 Two tabs = double level.** Two einmessen tabs open two AudioContexts on BlackHole and can play at the same time (sum
  +6 dB); IDB upgrades block each other. Demand: Web Locks (`navigator.locks`) / BroadcastChannel single-instance lock for audio.
- **A-13 Capture graph as a feedback path.** The spike connects the capture worklet via gain 0 to `destination`. A bug in it
  (gain ≠ 0, worklet passes input through) = mic → speakers feedback. Demand: the capture worklet writes no output (0 outputs or
  explicit zeros), and a test asserts that the governor's output node is the **only** input of `destination`.
- **A-14 Hidden tab [OPEN]:** my position: during measurement, `visibilitychange→hidden` aborts (timers get throttled, the
  user can't see STOP); test noise on the Setup page stops too. Simple and safe beats convenient.

### Low

- **A-15** Preact/htm/uPlot: OK. Condition: pin SHA-256 + licence in `vendor/README.md`, and the plot wrapper API is the only uPlot
  contact point (already planned). The fallback micro-layer isn't needed; vendoring can be done once.
- **A-16 Scope for "autonomous":** 35 tasks over 4 lanes. Demand: a walking skeleton first (sim adapter → engine → design on irs.npz →
  EA WAVs within tolerance → zip), only then UI breadth (Analyze with GD/ETC/compare). That's where the risk is; the UI
  breadth can be cut if time runs out.
- **A-17** A7 "±0.05 ms between runs": the spike saw R−L 0.07 ms between two runs (mic moved slightly). A fixed mic is a precondition for that criterion;
  write it down, otherwise the test will fail for the wrong reason.

### Status after architecture v0.3 (checked 2026-12-22)

A-1…A-17 **resolved** in v0.3 (checked against the text: gate worklet §3.1, SafetyPolicy strict + `local/safety-unlock.json`, sinkId verification,
lag step, latency offset + `ir-too-long` + L = 131072, `stimulusVersion` + A18, session zip + `persist()`, golden contracts A19, timingRef rules,
D-013 successor, vendored Pyodide + A14 zero network, `navigator.locks`, capture without output, hidden tab stops, M1→M3).
Remaining items (low, non-blocking):
- **A-18 (low):** `local/` isn't in `.gitignore` yet (currently: `tests/fixtures/private/` only). It must be there before the first unlock file.
- **A-19 (low):** the unlock is fetched from the static server; a Playwright `route()` could fake it. "Never by test code" is a convention →
  QE rule: E2E code must not intercept `local/` (a grep check in T0).
- **A-20 (resolved by ux-spec v1.1):** the hidden tab now **stops** (architecture), but ux-spec §5.3 still says "output continues". Pre-ticked checklist (X-5)
  is still in the ux-spec; the architecture follows it. Both are with the ux-specialist (§3).

## 2. Test plan (`docs/test-plan.md`, v1, read 2026-12-22)

Overall: strong (independent simulator, golden step by step, zero-skip gate, E-DRIFT-3 sensitivity proof). The gaps are where
the **WebAudio code path** and the **failure modes of real hardware** are concerned: those are tested for the first time live.

### High

- **T-1 The WebAudio adapter is tested for the first time in T5, i.e. live on the amp chain.** T4 runs only with the sim adapter; the
  safety-critical code (sinkId check, gain automation `cancelScheduledValues`/`linearRamp`, `src.stop`, channel mapping
  `discrete`, the capture worklet) runs for the first time in front of real speakers. Demand: a tier **T4-W**: the real WebAudio
  adapter in Chrome without a real output — Playwright with `--use-fake-device-for-media-stream`/`--use-fake-ui-for-media-stream`,
  output into a tap (`MediaStreamAudioDestinationNode` or `OfflineAudioContext` with the same graph builder) that measures the
  actually rendered output: RMS/peak per channel ≤ cap, fades present, silence ≤ fade + quantum after STOP, ch ≥ 4 = 0.
  Precondition for T5.
- **T-2 E-ROB-2 tests the wrong failure** (cf. A-4): "missing 128-frame quantum" is something the engine side can't
  see. Real input glitches = samples inserted/dropped in the signal (lag step). Demand: the sim injects ±1…64 samples in the middle
  of the recording; pass = flagged (lag-step detection), never a silently wrong drift/ppm.
- **T-3 D-CUT will fail at exactly the flat cases, and nobody says what the design does then.** Where C = 0 dB over a wide range (mains
  without a peak, above 12 kHz with the held edge value ~0), the windowing ripple of the linear-phase parts produces
  +0.00x dB. "No tolerance above 0 dB" is right, but then the export is blocked and the user has no filter. Demand (to the AE/architect,
  test-plan side): the design guarantees cut-only **by construction** (e.g. global −0.1 dB headroom or iterative clamping after
  windowing); D-CUT tests that mechanism, including the case "synthetic room with no correction needed".
- **T-4 Mic calibration exactly once.** METHOD §3 describes exactly this mistake (cal applied 0 times). The architecture splits the
  application across design (`spectra.py`) and display (`applyCal`). D-CAL tests *that* it's applied, not *how often*. Demand: an
  end-to-end test sim room with a known mic curve → engine → design/display: the result equals the truth (0× and 2× both fail).
- **T-5 STOP with a blocked main thread** (cf. A-1): E-SAFE-1/U-ESC only test the responsive case. Demand: test with a
  main thread blocked for 2 s during (simulated) playback → output silent within the dead-man time.

### Medium

- **T-6 Missing failure modes:** (a) `AudioContext.state === 'suspended'` (autoplay policy, very likely in Playwright): playback
  doesn't start, capture records silence → there must be a clear refusal, not a garbage measurement; (b) `ctx.sampleRate ≠ 48000`;
  (c) `devicechange`/UMIK unplugged during measurement → abort, nothing stored as valid; (d) second tab (A-12);
  (e) hidden tab (A-14); (f) latency + IR > prefix (E-SEP-4 covers only decay, not a large absolute latency, A-5);
  (g) plans with 1, 2 and non-contiguous channels (out 0 + 2), reference channel not in the plan (A-9).
- **T-7 Stimulus golden hash** (A-6): SHA-256 of the buffers for a fixed plan as T1, so old raw recordings stay re-analysable.
- **T-8 V-OFF-ENGINE truth longer than the period.** The REW IRs are 131072 samples (2.73 s, incl. −1 s pre-roll and the noise tail),
  L = 65536. Played periodically, they alias in time → the "error" is the method's limit, not an engine bug. Demand: truth =
  the REW IR windowed (−20 ms…+1.0 s) **or** compare against the circularly aliased truth; state which.
- **T-9 Feasibility of T5 with the Playwright MCP browser** is unproven: does it get permission for the UMIK-1, does `sinkId` reach
  BlackHole, is it the same Chrome as in the spike? Demand: E-LIVE-0 (no sound) as an explicit go/no-go before planning anything else
  live, and if it fails, mark T5 as an owner item (not as "deferred").
- **T-10 Large data:** no test for IDB with a realistic session (8 positions × ~6.7 MB raw), `navigator.storage.persist()`, session
  export/import of that size (time, memory, main thread), cf. A-7.

### Low

- **T-11 Two Python dev shells:** test plan `nix develop ~/hacks/rew-api`, architecture `flake.nix` in einmessen. Pick one
  (einmessen's own, with pinned versions; rew-api stays only as the golden source).
- **T-12 D-PAR 1e-9 relative** between pocketfft builds is fine for continuous values; discrete decisions (alignment argmin,
  percentile ties, dip mask) can flip on ties and then make everything differ. "Scalars identical" covers that; also compare the dip mask.
- **T-13** Checked: importing `design_fir.py` has no REW side effects (`rew.py` has no top-level calls); the REW API is only
  queried for the SPL offset in `main()` (display only). The golden generation is therefore D-007-compliant, as long as it doesn't call `main()`.

## 3. UX spec (`docs/ux-spec.md`, v1, read 2026-12-22)

Overall: very good on safety UX (labelled start buttons, no start shortcut, STOP never covered, rate-limited raising).
Problems: **scope** far beyond US-002, **contradictions** with the architecture, and some glossary texts that promise
things the system doesn't do.

### High

- **X-1 Scope and contradiction with the architecture.** Live TF (§1.5) is in the UX spec, but the architecture §3.5 puts it in US-007
  (out of scope). Live TF is also the biggest new safety surface (120 s continuous output, extendable). On top of that: draggable target
  handles, a speaker schematic with drag, 50-step undo/redo, phone layout down to 360 px, `dim`/`daylight` themes, CSV/PNG export, markers A–D,
  a full shortcut set. Demand: mark each feature **P0** (needed for a US-002 AC), **P1** (if time allows), **P2** (later); Live TF = P2/US-007.
  Otherwise worker-ui builds breadth instead of correctness while the owner is away.
- **X-2 The cap must not be raisable in the UI.** §5.4: "Cap changeable only in Settings with a confirmation that names the new value."
  The architecture says "configurable downwards only"; D-007 and A-3 say the same. A confirmation dialog is exactly what an E2E agent clicks.
  Demand: the UI can only **lower** the cap; raising it beyond the default happens outside the UI (owner unlock, A-3).
- **X-3 Five to eight channels as "2 runs per position" breaks the timing reference.** §1.4 promises `5–8 enabled → 2 runs per position`, while
  `term.timing-reference` says "All channels of one run share one recording, so their relative timing is exact". With 2 runs, relative
  timing between the runs is **not** exact (A-9). Demand: either v1 = max. 4 channels per position (Hadamard 8 later), or every run contains the
  reference channel and the UI says how accurate the cross-run timing is.

### Medium

- **X-4 Glossary texts that are wrong or promise too much** (use verbatim → they end up in the product):
  - `term.dsp` "works offline" and error "if offline, the app must have been opened online once": false while Pyodide comes from the CDN and
    there's no service worker (A-11). Either vendor it or change the text.
  - `term.relative-delay` "Stable within ±0.02 ms vs REW": one spike result, not a property of the product → remove.
  - `term.autosave` "A reload or crash loses nothing": only true with `navigator.storage.persist()` and autosave before the crash (A-7).
  - `metric.pre-ringing` (> 30 ms early, onset at −60 dB) ≠ the architecture proposal (−5/−30 ms, −40 dB). The AE defines it **once**.
  - `term.coherence`: γ² is **derived** from SNR here, not the classic coherence (cross spectrum). Say so ("SNR-based coherence").
  - Error `Boost +0.31 dB … Increase the post window or lower the cut floor`: the design should guarantee cut-only by construction (T-3);
    a boost is then an internal error, not a user tuning task.
- **X-5 Pre-ticked checklist after reload** (§5.2): pre-ticked boxes + one click = a reflex. Demand: never pre-ticked; the boxes are ticked again.
- **X-6 Hidden tab** (§5.3: output continues) contradicts my A-14 (abort). Needs a decision from the AE; my vote: abort during
  measurement, because STOP isn't visible and timers get throttled.
- **X-7 Auto-design during a measurement.** "Defaults computed automatically as soon as ≥ 3 positions exist" + auto-keep: that can start Pyodide
  loading/design (network, large marshalling) while P4 is playing → main-thread load during output (A-1). Demand: no design runs or Pyodide loads
  while output is active; queue them until afterwards.
- **X-8 Roles the design can't handle.** Role select offers C, Sub 2, Fill L/R, Delay; the architecture v1 rejects > 1 sub and knows only
  main/sub. Fill/Delay need delay alignment to the mains, which the design doesn't do. Demand: v1 offers only L, R, (C), Sub; the rest as P2.
- **X-9 Export file names** `DJ_tops_L-R.wav`/`DJ.json` ≠ architecture `FIR_<variant>_Tops.wav` + `meta.json`. rew-api's `switch_variant.py`
  and the REAPER setup expect `FIR_<name>_{Tops,Sub}.wav`. Demand: the architecture's naming.
- **X-10 Session file** `.einmessen.json`: see A-7 (zip instead of base64 JSON at ~70–90 MB).

### Low

- **X-11** Space = STOP while output is active also catches Space in text fields (renaming a position during a measurement
  stops it). Acceptable (safe), but explain it in the tooltip.
- **X-12** The 15-minute target is plausible (7 × 33 s + repositioning); keep it as a UX goal, not as a test.

### Status after ux-spec v1.1 (checked 2026-12-22)

X-1…X-12 **resolved** (checked against the text: P0/P1/P2 table §0.1 with Live TF = P2; cap never raisable §5.4; ≤ 4 channels and
"within that run"; glossary corrected; checklist never pre-ticked; hidden tab stops; FIR_<variant>_{Tops,Sub}.wav; `.einmessen.zip`;
cut-only violation = internal error).

## 4. Engine spec (`docs/engine-spec.md`, v1, read 2026-12-22)

Overall: the strongest document. Its improvements over the spike are convincing (Kaiser resampler with an error budget, row 0 as the distortion
sink, D_shift instead of a latency < L requirement, fades outside the analysis windows, SNR at the resolution used, Q10 instead of a broadband value).
Problems: **one wrong detector** (slip), and **three direct contradictions with architecture v0.3** that have to be resolved before E0
(contracts), otherwise worker-engine implements against two specs.

### High

- **E-1 E-26 doesn't detect a 1-sample clock slip.** A step of 1 sample in the middle of S = 12 segments leaves a maximum residual of **0.44
  samples** against the linear fit (RMS 0.25; computed: step at s = 6 → 0.437, s = 3 → 0.486, S = 8 → 0.405), i.e. below the
  threshold `max(0.5, 5·ρ)`. ρ_c = 0.25 also stays "valid" (≤ 0.5). The fit absorbs the step as ~1 ppm of apparent drift (S = 12: 0.96 ppm).
  S11(a) (1 sample at 17 s ≈ segment 6) would therefore fail against this spec. Demand: detection on the **first differences**
  Δλ_s = λ_s+1 − λ_s − ε·2L (a slip = a single outlier of ±1, noise ~ρ·√2) with a threshold of 0.5 samples, or a robust fit (Theil–Sen)
  + residuals; S11 additionally with a slip at s = 1 and s = S−2 (edges) and with S = 8.
- **E-2 Mic calibration: the engine-spec and the architecture say the opposite.** E-42: the engine applies cal (H̄^cal, `ir` from H̄^cal,
  `calApplied` flag), and the design **never** applies it. Architecture §3.3: "Mic calibration is not applied in the engine", `ir` raw,
  the design applies it in `spectra.py`. This is exactly the METHOD §3 class of bug (0× or 2×). Demand: **one** rule, written into both
  documents and into the golden contracts (A19). My vote: the engine-spec variant (one place, visible flag), **plus**: `rew-import` (irs.npz,
  without cal per METHOD §3) applies cal on import and sets `calApplied = true`; the design refuses `calApplied == false` without explicit confirmation.
  T-4 (exactly-once test) checks it end to end.
- **E-3 Cap: clamp vs reject, −30 vs −35.** E-11 "clamped to CAP + log", CAP = −30 code constant. Architecture v0.3: the governor **rejects**
  (throws), SafetyPolicy strict by default **−35** (D-012 pending), −30 only as the absolute ceiling with the owner unlock. Demand: the engine-spec
  adopts the architecture (reject; −35 strict default; −30 ceiling). Clamping hides wrong requests from test code.
- **E-4 Timing convention for `t0`.** Engine-spec E-33: `t0 = D_shift/fs` = absolute since the playback start (contains the system latency, e.g.
  0.55 s); the design reference t_ref = t_peak of the reference channel. Architecture §3.3: `t0S` relative to the reference arrival, IR rotated to
  L/2. Both work, but the contract needs exactly one. Demand: the architect fixes it (my vote: the engine-spec variant — store absolute `t0` and
  `tRefS` separately, the design computes relative; nothing gets lost) and adapts `Measurement`.

### Medium

- **E-5 The dead-man gate is missing from the engine-spec.** E-10/E-14 rely on main-thread scheduling (`src.stop` at the end, after 36 s).
  Architecture v0.3 has the gate worklet (A-1). Demand: reference it in E-14, so nobody treats E-14 as sufficient.
- **E-6 E-17 "the main thread checks contiguity"** ≠ architecture (worklet → engine worker directly). A minor contradiction, but clarify it.
- **E-7 Departures from D-006 need a decision record.** §11.1–3 change D-006 (resampler, Hadamard rows, M = 8 for 4 channels, stimulus band) and the
  US-001 ACs. I support the content. Demand: D-014 "supersedes D-006 in points …", PM adjusts the US-001 ACs, and flag it for owner review (D-006
  came out of the owner's idea and the spike).
- **E-8 Grade thresholds contradict the UX.** Engine E-37a: Q10 ≥ 30 good / 20–30 OK / 10–20 weak / < 10 unusable (4 grades). UX §2.4: median
  over bins ≥ 30 / 15–30 / < 15 (3 grades, a different metric). Demand: the UX adopts Q10 and the engine grades; one table.
- **E-9 The design method has no spec.** The engine-spec explicitly excludes the design (§10). For the new parts of US-003, nobody has defined the
  method: head-position weighting (blend, transition), the **pre-ringing metric** (architecture and UX wait for the AE definition), make-up,
  and **cut-only by construction** (T-3: windowing ripple produces +0.00x dB on flat rooms; a test with no tolerance blocks export). Demand: a short
  `docs/design-spec.md` (or a section) from the AE before D3 starts; minimum: pre-ringing definition, the cut-only mechanism, the weighting blend.
- **E-10 Post-roll vs unknown latency.** T_postroll = 1.5 s, but latency is only known after the first run (S9: 1.8 s → error). Demand: determine
  latency once in Setup (Identify / level check gives D_env for free) and size the post-roll from it (latency + 0.5 s).

### Low

- **E-11** E-06 "bit-identical in Node and Chrome": `Math.sin/cos` aren't specified bit-exactly in ECMAScript; V8 uses the same fdlibm port in Node and
  Chrome, but different V8 versions aren't guaranteed. Thanks to E-05 (X_c from the actual Float32 period) analysis is insensitive to it
  (~−140 dB). So: golden hash (A18) per runtime, and between Node and Chrome a tolerance instead of bit identity.
- **E-12** Window constraint E-20: drift shifts the windows over T_play by ε·T_play (100 ppm → 157 samples ≈ 3.3 ms). Negligible, but include it
  in the constraint formula.
- **E-13** E-37 `SNR_β = n_β·ΣŜ/ΣN̄` assumes noise independent between bins; time variance (air movement) is correlated between neighbouring bins →
  SNR_β is optimistic. Fine as a display; don't use it as a hard gate without a margin.

## 5. Architecture v0.4 (engine-spec adopted, read 2026-12-22)

E-2 (cal in one place: engine), E-4 (`t0S = D_shift/fs`, `timeRefS`), clock slip in A5/A2 (S11a) adopted. Cap: clamp at plan time (`buildPlan`, logged,
actual level in metadata) **plus** the governor rejects at play time on the actual buffer → acceptable, E-3 resolved.

- **V-1 (high, for A8/D-GOLD-EA) Cal before window ≠ design_fir's cal after window — measured.** Script (throwaway, `/tmp/ad-calcheck/calcheck.py`,
  run in `nix develop ~/hacks/rew-api`): REW IRs (irs.npz, MLP/P2/P5 × L/R/Sub), (A) `design_fir.fr()` as is vs (B) cal applied first on the full
  IR length (as `engine/cal.js` would), then `fr()` without cal. Result:
  - Mains in the correction range 150 Hz–12 kHz (variable smoothing): ≤ **0.002 dB**, harmless.
  - **Sub in the correction range 30–250 Hz: up to 0.075 dB** (P2), maximum at 20–22 Hz with 0.12 dB; per bin (> −40 dB) up to 0.29 dB / 1.5°.
    That's exactly the region the roll-off model (27–38 Hz), the all-pass and the sub level depend on.
  - Mains at 20–22 Hz smoothed up to 3 dB (P5 R): irrelevant (below the correction range, crossed over), but it would show in a curve comparison.
  - Cause: windowing (−20…+500 ms, 200 ms fade) and convolution with the zero-phase cal kernel don't commute; the long LF part of the kernel
    meets the cut-off sub tail. Physically, B is the more correct variant.
  Consequence: A8 (±0.05 dB) is at risk at the sub, and the test-plan tolerance D-GOLD-EA (taps ≤ 1e-6 × max) **fails for certain**.
  Demand (to the QE/architect): golden = `design_fir` with **pre-calibrated** IRs and `CAL_INV = 1` (monkeypatch when generating) → the same algorithm as
  einmessen, keep the 1e-6 tolerance; the deviation from the in-use `FIR_EA_*.wav` is checked **separately** with its own documented tolerance
  (proposal: sub ≤ 0.15 dB at 20–40 Hz, otherwise ≤ 0.01 dB), and the AE confirms that it's acceptable.

## 6. Architecture v1.0 (final, read 2026-12-22)

- **V-1 resolved (conditional):** if the AE switches the order (architecture §10.4), A8 gets split as proposed in V-1. Currently the design applies cal after the window, bit-identical to `design_fir.fr()` → A8/D-GOLD-EA unaffected by the cal order.
- Cap reject-only (also for an unlock above −30), timing `t0S + timeRefS` float64: resolved.
- **V-2 (medium, open) "Nothing calibrated is ever stored" doesn't hold for DesignResult.** `curves.measured`, `measuredPerPosition`, `predicted*`
  come out of `spectra.py`, so they're **calibrated**, and they're stored in IDB (`designs`) and exported. If the plot layer applies `applyCal` to
  "everything that's a measured magnitude", the Design view shows 2× cal. Demand: (a) the invariant reads "**measurement data** is never
  calibrated; DesignResult curves are calibrated (`micCal` recorded) and are never passed through `applyCal`"; (b) the A21 +3 dB hook explicitly
  checks the **Design view plot** too (expected −3 dB, not −6), plus Analyze-average vs Design-measured overlay of the same positions agree
  within 0.01 dB (shows 0×/2× between the two consumers).
- **E-1 still open:** engine-spec v1.1 E-26 still has the residual threshold `max(0.5, 5ρ)`, which a 1-sample slip doesn't exceed (0.44). Waiting
  for the AE.

## 7. Test plan v2 (read 2026-12-22)

T-1…T-13 **resolved** (checked against the text: T4-W as a precondition for T5, Q-SLIP ±1/4/64 at 3 positions, Q-CAL1 0×/1×/2×, Q-GATE, Q-FAULT a–e,
Q-PLAN, Q-STIM-HASH, V-OFF-ENGINE truth −20 ms…+1.0 s, E-LIVE-0 go/no-go → owner item, P-BIG, D-PAR dip mask). D-GOLD-EA already verified
(taps bit-identical to the in-use WAVs) — consistent with architecture v1.0 (cal after the window).
- **T-3** depends on the AE (cut-only mechanism), see E-9.
- Note: Q-SLIP ±1 will **fail** against engine-spec v1.1 E-26 (residual 0.44 < 0.5, E-1). That's intended: the test enforces the fix.
- **A-19 (low):** Q-POLICY/§5.1 forbid files and URL/console, but not explicitly Playwright `page.route()` on `local/safety-unlock.json`
  (a faked unlock over HTTP). Add one sentence to the forbidden list.

## 8. Engine spec v1.2 + architecture v1.0.1 (read 2026-12-22)

- **E-1 resolved:** new E-26 (common lag across channels, step model over all splits + edge test, threshold 0.5, `slip-detection-unreliable` at σ > 0.1).
  Remaining limitation (accepted, low): a slip in the last ~40 % of the last segment stays undetected (error < 0.5 samples in a single segment).
  Document it as a known limitation in E-26.
- **E-2 resolved, decided against the AD vote, with good reason:** cal stays out of the engine/import, the design applies it after the window as design_fir does
  (bit-faithful A8; consistent with my own V-1 measurement). V-2 resolved in architecture v1.0.1 (`source: 'measurement' | 'design'`, A21 extended).
- E-3, E-4, E-5, E-7 (D-015), E-8 (Q10 grades in the UX), E-10 (post-roll from the level check): resolved.
- Row assignment v1.2 ({1,2,3} at M = 4; {1,2,4,7} at M = 8, IM2 on unused rows): checked, plausible. The precondition "no digital summing into another
  feed" is covered live by E-LIVE-1 (channel identity).
- **E-9 / T-3 partially open (medium):** the cut-only mechanism has been decided (uniform trim −(max + 0.01 dB) across the set, `checks.cutOnlyTrimDb`), but it's
  **not yet** in architecture `DesignResult.checks` or in test-plan D-CUT (grep: no hit). The pre-ringing definition and the head blend are with the architect;
  `docs/design-spec.md` waits for the orchestrator. Needed before D3 (design extensions).

## 9. Closures (2026-12-22)

- **A-18 resolved:** `local/` and `vendor/pyodide/` are ignored (`git check-ignore -v` checked by the AD).
- **E-9 cut-only part resolved:** `checks.cutOnlyTrimDb` is in architecture v1.0.2 (A8: trim = 0 expected, A9 full band 0–24 kHz). Checked against the
  in-use WAVs (8× zero-padded DFT, `/tmp/ad-calcheck/maxgain.py`): max gain over 0–24 kHz = max over 10 Hz–20 kHz, EA Sub −0.153 dB @ 73 Hz,
  Tops −1.65/−1.83 dB; EA0 the same → A8 (trim 0) and A9 (full band) are consistent, no hidden conflict at DC/Nyquist.
- Next: challenge `docs/design-spec.md` (once it exists), later the Phase 7 review of the worker deliveries.
- **A-19 resolved:** test plan v2.1, Q-POLICY: any faking of `local/safety-unlock.json` is forbidden (incl. `page.route()`), E2E asserts the real 404.
- **Chain-check conflict (escalated by the QE to the orchestrator), AD position:** CLAUDE.md demands "check the chain state before any output"; D-007 forbids
  changing REAPER state, and the test plan forbids any REAPER API call. A read-only reapy snapshot is only "read-only" by convention: reapy executes arbitrary
  functions in REAPER, and a typo (`set_…` instead of `get_…`) changes state. If a snapshot gets approved: (1) a fixed whitelist of getter calls, no free
  `reapy` access; (2) the script is reviewed by the AD before its first use (the QE has agreed); (3) it only compares against an owner-approved reference state and
  aborts on any difference — it never "repairs". The level ladder (AE) without REAPER access is the safer default and is enough at −35 dBFS.

## 10. Review `tests/live/chain_snapshot.py` (QE, before first use, 2026-12-22)

Checked against the reapy source (`reapy/tools/network/server.py`, `socket.py`, `tools/json.py` in the installed python3 env): framing (8-byte LE
length + JSON), greeting, `{"__callable__", module_name, name}` → `operator.attrgetter(name)(module)`, `input.args/kwargs`, result `type/value/traceback`:
**matches the script.** `attrgetter` would resolve dotted names; the regex excludes dots → no access to attributes beyond `reascript_api`. The output-buffer
indices (GetTrackName 2, TrackFX_GetParamName 4, GetFXName 3, GetTrackStateChunk 2) match the ReaScript Python signatures.

The QE's questions:
- **(a) GetTrackStateChunk:** read-only (no undo point with `isundo=False`), but it makes every plugin serialize its state (VST GetChunk) → a CPU spike
  is possible, so it's only harmless **while nothing is playing** (that's the case: the check runs before the sound). OK. **But (must fix):** the return value is
  ignored (`or ""`). If the 4 MB buffer is too small or the call fails, `chunk = ""` → `fileldr = []` and the hash of "" is stable → reference and check agree,
  so **the FILELDR state (bypass = 0 dB!) is never checked and it still says GO.** Demand: `retval` must be true, the chunk starts with `<TRACK` and ends with `>`,
  otherwise exit 2.
- **(b) Pointer strings:** that's the normal ReaScript usage. RPR functions don't validate pointers; a stale pointer (track deleted between `GetTrack` and use)
  could crash REAPER. With the owner away and a single pass, that's negligible (low). Optional: `ValidatePtr2(0, tr, "MediaTrack*")` as a whitelist exception.
- **(c) Side effects of the whitelisted names:** none of the 17 functions changes project or audio state; `TrackFX_GetFormattedParamValue` only calls the plugin's
  display formatter. No objection.

Gaps (must fix before first use, medium):
- **G-1 Level-relevant state outside the track chunk:** monitoring FX (master rec-FX chain, stored in `reaper-hwoutfx.ini`, not in the project) → add
  `TrackFX_GetRecCount` (master) + names/enabled with index `0x1000000 + i`; the audio device → `GetAudioDeviceInfo("IDENT_OUT"|"IDENT_IN"|"SRATE"|"BSIZE")`;
  transport → `GetPlayState()` must be 0 (REAPER isn't playing anything on top). Record input/arm/monitoring (`I_RECINPUT`, `I_RECARM`, `I_RECMON`) explicitly
  as fields (they're in the chunk too, but then the diff only shows a hash).
- **G-2 Whose reference?** The first `--reference` isn't protected (only `--force` on overwrite). Taken by an agent, it is "the state as the owner left it"
  (D-007: the owner set it to be safe), **not** owner-approved. Demand: the reference contains `takenBy`, `approvedByOwner: false`; every live report names it;
  the owner confirms it on return.
- **G-3 Stability:** parameters that change by themselves (meter/GR parameters of limiters, LFOs) or GUI state in the chunk (`SEL`, FX window `FLOATPOS`/`SHOW`)
  make `--check` permanently NO-GO. Fail-safe is right, but: run `--check` twice right after `--reference` (≥ 1 min apart); if there are differences, exclusions only
  via an explicit, AD-reviewed list, never by loosening the comparison generally.

Verdict: **approved after G-1, G-2 and the chunk retval check**; (b) optional.

## 11. Design spec (`docs/design-spec.md`, v1, read 2026-12-22)

Overall: tight and consistent with architecture v1.0.2 (transitionOct 1.0, PreRinging fields, cal after the window, trim). F-00 (every extension a no-op) is
checkable; checked by the AD for the trim: EA/EA0 max gain over 0–24 kHz −0.15 / −1.65 dB → trim 0 (§9). F-51 (sub feed = L+R, +6.02 dB when averaging)
is consistent with METHOD §10/§11.

### High

- **DS-1 The `live` preset doesn't meet D-003.** D-003 (owner): live = "short minimum phase, minimal latency", rationale "live mode needs latency < 20 ms".
  Preset `live` = EA0 = **linear-phase** L-R4 crossover, `preS` 0.05 → **50 ms**; F-32/architecture `crossover.type` only knows `'lr-zero-phase'`. So the live
  variant is **always** over budget (UX shows `! 50 ms > 20 ms` by default), the UX card is labelled "Live ─ minimum phase" (wrong: the XO is linear-phase),
  and the UX inspector offers `Crossover phase (zero/minimum)`, which the design can't do. Demand: (a) F-32 gets `crossover.phase: 'zero' | 'minimum'`
  (minimum phase from |HP|/|LP| via the cepstrum, i.e. the analog LR4 phase; HP+LP then sums as an all-pass with flat magnitude), preset `live` = everything minimum phase,
  no AP, `preS` a few ms (the AE determines the value so that F-43 holds), latency < 20 ms; (b) EA0 stays as a reference preset (e.g. `short` / `dj-short`) for A8;
  (c) if that isn't wanted in v1: record explicitly as an owner item that "live < 20 ms" isn't covered in v1, and correct the UX label.

### Low

- **DS-2** F-50: X lives on the rfft grid, "Σ over f ∈ FL" needs a rule (smoothed power at the FL points, as in design_fir, or bins in the band weighted by 1/f).
  It determines the 0.5 dB rounding at the edge; please state it precisely.
- **DS-3** F-11: "points within ±10 cm" can't be checked by the app (it doesn't know geometry); it's the user's flag `bassCluster`. Phrase it like that.
- **DS-4** F-30 `'self'` with bass weighting on: the roll-off model then comes from the cluster, which is even more position-dependent (METHOD §8: a mode at the new seat
  distorted the model). Warn when `modelSource = 'self'` and `bass.enabled` are combined.
- **chain_snapshot.py fixes checked (2026-12-22): APPROVED for the first use.** Chunk check (retval, `<TRACK…>`, < buffer), G-1 (monitoring FX
  `0x1000000+i`, GetAudioDeviceInfo IDENT_IN/OUT/SRATE/BSIZE/MODE, GetPlayState = 0, I_RECINPUT/ARM/MON), G-2 (takenBy/approvedByOwner=false in every
  line), G-3 (`EXEMPT = ()`, procedure in the docstring) in the code. AD ran it: `--selftest` ok (20 names allowed, 13 refused); `unittest discover` 9/9 OK.
  Note for the first real run: should the master track's chunk not start with `<TRACK`, that's fail-safe (exit 2), so don't loosen it, bring it to the AD.
  Any change to `READ_ONLY` or `EXEMPT` → AD review.
- **DS-1…DS-4 resolved (design-spec v1.1, checked 2026-12-22):** `crossover.phase` zero|minimum; presets dj = EA, short = EA0 (A8 reference), live = all minimum phase,
  pre 5 ms, F-34 causal alignment (negative sub delay → mains delayed), latency ≤ 15 ms per filter. Propagated to architecture v1.0.3 (presets.json, getPresets)
  and ux-spec v1.3 (three cards, "minimum phase" only on live). The live error target (≤ 0.1 dB / 2°) is still to be measured by the QE and confirmed by the AE (after D3).

## 12. Phase 7: engine safety path (`src/engine/io/*`, `measure.js`, `plan.js`, read 2026-12-22)

Benchmarks D-007, D-011, D-014, D-016 §2, architecture §3.1. **What holds** (checked in the code): no default fallback (`outputId` required, `'default'`
refused, `new AudioContext({sinkId})` without a `setSinkId` fallback, `ctx.sinkId === outputId` check); destination channelCount = max(policy.channels) + 1
(= 3, discrete), so outputs ≥ 4 physically don't exist; the AudioBuffer is zero-initialised; the gate is the only input of destination, capture has
0 outputs, the analyser isn't connected onwards; the gate core runs on the audio thread, trips after 200 ms without a heartbeat + 50 ms fade, **latched**;
it only re-opens via `arm`, which only `play()` sends **after** `governor.check()`; a heartbeat trip disarms the governor (checklist required again);
`busy` prevents overlapping playback; `src.stop()` is scheduled at start; unlock parser rejects whole files, > −30 is impossible, `__proto__`/unknown keys
are rejected; the level is reject-only in `buildPlan` and in the governor.

### High (block the first sound)

- **SP-1 The policy can be widened without `local/`: `governor.policy` is writable and `createSafetyPolicy()` is exported.**
  `governor.policy = createSafetyPolicy({ outputLabels: ['USBStreamer'], channels: [0,…,7] })` (or `new SafetyGovernor({ policy: createSafetyPolicy(…) })`)
  works from any module and from the console/`browser_evaluate`: the brand only proves "comes from safety-policy.js", not "comes from the owner file". The cap
  stays ≤ −30, but **device and channels** become arbitrary → direct to the USBStreamer = REAPER's −27/−25 dB bypassed (CLAUDE.md). That contradicts
  D-011/D-014 "not via console". Demand: (a) `createSafetyPolicy` not exported; the only browser path is `loadSafetyPolicy()`; tests get a Node-only
  factory (`if (typeof window !== 'undefined') throw`); (b) SafetyGovernor holds the policy in a private field (`#policy`), getter only, instance `Object.freeze`;
  (c) the adapter remembers the policy at `open()` and refuses `play()` if `governor.policy !== thatPolicy`. Plus a test: assignment/construction from the browser
  context → SafetyError. **Residual risk, write it down honestly (D-014 + test plan §5):** arbitrary console code can always create its own `AudioContext`;
  the governor protects against app bugs and app-API misuse, not against code written by hand. During T5, `browser_evaluate` is therefore limited to read-only queries.
- **SP-2 "Only pink noise" is just a label.** `check()` checks `program.signalType ∈ {pink, multinoise}`, i.e. a self-declaration. Any buffer with RMS ≤ −35
  (per period) and peak ≤ −12 dBFS plays, including a sine, click train, burst or DC (D-007 forbids exactly that). Demand: **provenance check** in the governor:
  regenerate the expected buffer for the declared seed/level/plan (`channelStimulus`/`buildProgram`, a few ms per channel) and require every period of the buffer to be
  bit-identical to `±period` (allowing only the sign pattern, or exactly `buildProgram` output); `pinkProgram` the same. Then the program carries seed/plan instead of
  free buffers, or the governor builds the buffers itself.
- **SP-3 Fade and window parameters come from the caller and aren't checked.** `program.fade` (fadeInEndFrame = 0 → no fade-in, a step at full level),
  `program.playFrames` (not compared with the buffer length or maxDurationS) and `program.periodSamples` (the RMS window: with L ≫ buffer length the governor
  measures the RMS of the **whole** buffer → 10 % of the buffer at −25 dBFS and the rest silent counts as −35) are taken unchecked. `buildPlan` also allows
  `tFadeS` down to 1 sample ("(0, 0.05]"). Demand: the governor requires `fade.fadeFrames = round(0.05·fs)` (exactly T_fade, engine-spec §0), `fadeInEndFrame =
  fadeFrames`, `fadeOutStartFrame = playFrames − fadeFrames`, `playFrames === buffer.length`, `playFrames/fs ≤ maxDurationS`; RMS over a **fixed** sliding
  window of 65536 samples (hop ≤ 16384), independent of `periodSamples` (for the periodic stimulus every such window is exactly the level, including across sign changes);
  `buildPlan` `tFadeS === 0.05`.

### Medium

- **SP-4 Peak limit −12 dBFS is 23 dB above the cap.** The stimulus has crest ≤ 14 dB (E-03.6), so its peak is ≤ level + 14. A check of only −12 allows bursts.
  Demand: additionally `peak ≤ declared + 14.0 + 0.1 dB` (crest rule), and keep −12 as an absolute ceiling. Largely redundant once SP-2 is in, but cheap.
- **SP-5 `'^BlackHole'` is too broad.** It also matches "BlackHole 2ch" and user-named aggregate/multi-output devices ("BlackHole + USBStreamer" would play into
  BlackHole **and** directly into the interface). Demand: strict policy `^BlackHole 16ch$` (D-007: the owner's routing uses 16ch).

### Low

- **SP-6** `rawInputOk` accepts `undefined` for EC/NS/AGC (`!== true`); E-16 demands `false`. Chrome reports the fields, so in practice it's ok, but compare strictly with `=== false`.
- **SP-7** Answers to the orchestrator's questions: multiple channels = per channel ≤ cap (acoustic sum +4.8 dB at 3 ch, engine-spec §1.4: intended); rapid re-arm:
  overlaps are prevented by `busy`, the gate re-opens only via `play()` → ok.
- **AE on SP-3/SP-4/SP-2 (2026-12-22):** T_fade fixed at 50 ms ✓; peak ≤ min(level + 14.1 dB, −12 dBFS) ✓; provenance = regeneration from the plan, bit-identical/SHA-256 ✓.
  RMS window per the AE: maximum over complete periods L, shorter than L → whole buffer without fades. **AD condition for the re-review:** L comes from the
  **validated plan** of the regenerated program (65536 | 131072), never from `program.periodSamples`. With the provenance check in place, my fixed-window proposal and the AE rule
  are equivalent; the AE rule applies.

## 13. chain_snapshot first run (QE, 22:10) and FILELDR (2026-12-22)

- Reference + 2× `--check` GO, `EXEMPT` stays empty, the master chunk passes the `<TRACK` check. ✓
- **FILELDR field: decision (a), remove it.** The marker sits base64-encoded inside the VST state; the field is always empty and suggests coverage it doesn't provide. ReaVerb changes
  are detected fail-safe by the chunk SHA-256 + FX enabled/params. (b) (decoding base64) would be fragile and doesn't add level information, because with FX **OFF** (bypass)
  REAPER passes the signal through unchanged anyway, and that's already in `fx[].enabled`.
- **AD reading of the reference** (from `chain_reference.json`, read-only): Tops track −26.8 dB, Sub −26.2 dB, each ReaVerb **OFF**, hw out +0 dB; mixxx main out
  (BlackHole 1/2) → Tops 0 dB; mixxx hp out → Sub 0 dB; Main Mix receive muted, master −inf with no hw out; monitoring FX 0; REAPER stopped, 48 kHz, buffer 32.
  ⇒ the electrical chain gain BlackHole → USBStreamer is ≈ **−26.8 dB (Tops) / −26.2 dB (Sub)**; at −35 dBFS from the browser that's ≈ −62 dBFS at the interface.
  No digital L/R → Sub path (precondition of the row-product ruling, engine-spec §1.2 v1.2, holds). The Tops/Sub relation is +0.6 dB (METHOD's REW series: +2 dB) — for the
  `chainGainDb` metadata, not safety.
- **For the owner:** REAPER's audio device reports `IDENT_IN/OUT = "CoreAudio Hauptgerät"` (presumably an aggregate device; the input index pattern 1032/10 fits "8 inputs before
  BlackHole"). Confirm on return, together with `approvedByOwner`.

## 14. D-032 safety model (architecture §11.3 DRAFT, read 2026-12-22)

Threat model (my premise, please write it down): we protect against **agents' mistakes and misguided good intentions**, not against an agent deliberately
manipulating the system. Under that model:

### High

- **DS32-1 `navigator.webdriver` fails on exactly one tool configured on this machine.** `~/.claude.json` defines, besides `playwright-mcp` (Playwright-launched
  system Chrome → webdriver `true`), the MCP server **`playwright-chrome`**: `~/mcp/playwright-mcp/flake.nix` starts the system Chrome with only
  `--remote-debugging-port=9222` and a **copy of the owner's Chrome profile**, then connects over `--cdp-endpoint`. Chrome only sets `navigator.webdriver`
  with `--enable-automation`/`--headless`/`--remote-debugging-pipe`, not with `--remote-debugging-port` → very likely **`false`** (QE: verify read-only,
  `browser_evaluate('navigator.webdriver')` in both modes, no sound). The profile copy also contains the owner's mic permissions. An agent in that mode
  clicks the human confirmation (trusted event), passes hold-to-confirm (mouse down/wait/up) and the typed value → `product`: any device (USBStreamer directly,
  without REAPER's −27 dB) and up to −20 dBFS RMS = **~40 dB more** at the interface than today's test path (≈ −62 dBFS, §13).
  The harness flag only helps if the agent sets it; that's convention, not detection.
  Demand (in this order):
  1. **The product profile isn't reachable in the code (`PRODUCT_PROFILE_AVAILABLE = false`, a code constant) until the owner has decided §11.5 Q1/Q2.** Then today
     there's nothing that detection could get wrong.
  2. **Human confirmation = WebAuthn with a platform authenticator and `userVerification: 'required'` (Touch ID)** instead of (or before) the click/hold dialog. The OS
     dialog isn't reachable by CDP input events; only a deliberately set-up CDP virtual authenticator would bypass it (outside the threat model). The credential is created by
     the owner on first use (`allowCredentials` = that ID). Without a platform authenticator: product mode isn't available (or the owner decides the fallback).
  3. **Agent rule (D-024 addendum, CLAUDE.md):** for einmessen only `playwright-mcp` (launched mode), never `playwright-chrome`/CDP attach to an existing Chrome or the owner's
     profile; QE preflight step 0: `navigator.webdriver === true`, otherwise abort.
- **DS32-2 "Chosen at startup and frozen" contradicts "a human confirmed in this page session".** The confirmation happens after startup. Demand: the profile is fixed
  **at the latest at `adapter.open()`** (confirmation before that), frozen afterwards; switching only via a page reload; the governor/adapter refuse a profile change after `open()`
  (analogous to SP-1 (c)).

### Medium

- **DS32-3 A dBFS ceiling isn't an SPL limit.** −20 dBFS RMS means nothing without the chain gain, which the app doesn't know (that's why D-011 had it "outside the UI").
  Demand: an **acoustic watchdog in both profiles**: the mic level is monitored during every playback (preferably on the audio thread: the capture worklet or a second gate input,
  without an output path); if the mic RMS rises above the expected value from the level ladder by > 10 dB, or above an absolute limit (e.g. −10 dBFS at the input, AE value) → `stopAll`
  + gate trip. That also catches an unexpectedly changed REAPER chain in the automation profile, independently of the snapshot.
- **DS32-4 (c) In-UI raising for humans: defensible**, provided DS32-1/-2/-3 are in: REW/Smaart have no cap at all; soft limit −30, a deliberate step ≤ +6 dB, reset on device
  change/reload and a code ceiling is more than they offer. That D-011's "outside the UI" no longer applies to humans is the owner's decision (§11.5 Q1). I support it,
  **only** with DS32-1 (1) as the transition.

### Low

- **DS32-5** The harness flag `?profile=automation` should stay (it only tightens), but it is not part of the guarantee; describe it that way in §11.3.

## 15. Re-review of the engine safety path after SP-1…SP-6 (2026-12-22)

Checked in the code: `#policy`/`#armedKey` private + `Object.freeze` ✓; deployable vs test brand, the adapter refuses non-deployable policies at `open()` and refuses a
policy change at `play()` ✓; `index.js` doesn't export the factory ✓; provenance regeneration + bit comparison ✓; fade exactly 2400 frames ✓; sliding RMS
65536/16384 between the fades ✓; peak ≤ min(−12, level + 14.1) ✓; D-026 label + `requiredMaxChannelCount` 16 ✓; raw flags `=== false` ✓; `tFadeS === 0.05` ✓.
Unit tier (AD run 2026-12-22): **111/112**. The only failure is outside the engine: `GLOSSARY equals ux-spec §3.3 verbatim` (ux-spec.md is modified in the working tree →
glossary/UI out of sync), reported to the orchestrator.
Worker residuals (a) test factory importable: acceptable (not deployable, the adapter refuses it); (c) ✓; (d) T4-W is the QE's job ✓; (b) see SP-9.

### High

- **SP-8 The provenance proves "engine-generated", not "pink": `stimulusBandHz` comes unchecked from the plan.** `buildPlan` takes `p.stimulusBandHz` without validation;
  the generator builds "pink" noise over whatever band it's given. AD test (`/tmp/ad-sp/band.mjs`, strict governor, armed, BlackHole ctx): band `[997, 998]` →
  **ACCEPTED, RMS −35.0 dBFS, peak −32.0 dBFS** (crest 3 dB = a **pure sine** at ~997.6 Hz, 1 bin); `[1000, 1002]` → accepted (2-bin beat). D-007 forbids sines.
  Demand: `stimulusVersion 1` fixes the band: `buildPlan` requires `stimulusBandHz` exactly `[16, 21000]` (and `validBandHz [20, 20000]`), otherwise PlanError; additionally
  the governor checks a **minimum crest factor** (pink with ~28,650 bins: crest ≥ ~9 dB; the AE sets the value) as a second line of defence; a test with narrow bands → refused.
  Also check the other free plan fields for this: seeds (any integer ok, still pink), `tSuffixS` has no upper bound (caught by maxDurationS, ok).

### Medium

- **SP-9 Check and play read the buffers through different paths.** `check()` reads `program.buffers.get(out)`, `play()` iterates `program.buffers` (entries). A `Map` subclass with
  an overridden `get()` passes the check while play() plays different data. AD test (`/tmp/ad-sp/mapsub.mjs`): DC at −6 dBFS → **ACCEPTED**. That's deliberate code (outside the
  threat model, D-024), but the fix is trivial and removes the whole class: `check()` **returns the regenerated, frozen program**, and the adapter schedules **only** its buffers
  (never the caller's `program.buffers`). The same applies to `fade`/`playFrames`.
- **SP-10** `loadSafetyPolicy()` uses the global `fetch`; page code that replaces `window.fetch` beforehand could inject a deployable unlock. Same class as SP-9 (D-024);
  low effort: keep a reference to `fetch` at module load time (`const fetchRef = globalThis.fetch`) and load the policy once before any other app code (in `app.js` boot, first).
- **AE on SP-8 (engine-spec v1.8 E-12a, 2026-12-22):** band fixed at [16, 21000]; governor second line: (1) out-of-band bins ≤ −120 dB re in-band, (2) octave-band power
  31.5 Hz–16 kHz equal within ±0.5 dB, (3) crest 10.5…14.0 dB (simulated over 3000 seeds: min 11.47 dB). **AD: agreed; the AE is right that crest alone doesn't separate narrowband
  noise (Gaussian, ~12 dB); (2) is the discriminator.** Condition for the re-review: (1)/(2) are computed by the governor **with its own FFT on the period of the
  played/regenerated buffer**, not taken from the generator's returned spectrum `X` (otherwise the check checks itself).
- **AE (2026-12-22): own-FFT condition adopted into E-12a** (own FFT over a steady period L…2L of the regenerated buffer; short programs: the parent period + bit identity of the excerpt
  via provenance; octave power normalised per octave of coverage, ±0.5 dB from the median, measured ±0.05 dB). AD: ok, to be checked in the code re-review of SP-8/SP-9.

## 16. US-008 convolution preview (architecture §12 DRAFT, read 2026-12-22)

Status: no `local/` exists, `preview.js` doesn't exist yet → pure design review.

### High

- **PV-1 Render-then-play instead of a streaming graph.** The streaming graph (source → convolver → gate) is exactly what provenance can't cover, and it opens
  (b) swapping nodes/buffers, (c) rate issues, feedback, normalisation. For "test/preview only", latency doesn't matter. Demand: preview = **offline render** (the same graph in
  `OfflineAudioContext`, verified against the exact float64 convolution, which is needed anyway) → a **finished output buffer** → governor checks on these **bytes** (sliding RMS
  ≤ cap per channel, peak, no out-of-policy channels; source = a governor-verified pink program, design `cutOnlyPass`) → playback via the normal `play()` path (fixed fades, gate,
  STOP). Then there's nothing to swap during playback (answers (b)), a shared driver's sum (L + R) is measured exactly before the first sample, and the output watchdog
  becomes a second line instead of the only guard.
- **PV-2 `'programme'` via the unlock contradicts the intent of D-033.** The owner: "Hardcode the limit for now, so nothing bad happens during unsupervised testing", "the unlock file
  stays as it is" (as it is = pink/multinoise only; the parser rejects other types). A new unlockable signal type is a widening → needs an owner decision. And (a): "ignored under
  webdriver" doesn't hold technically with `playwright-chrome` (DS32-1); what's left is the procedural agent rule. Demand: v1 = offline render as a WAV download (any programme, **no output**)
  + live preview only with pink through the filters (PV-1); `'programme'` live only after an owner decision, together with the later level mechanism (D-033 "later").
- **PV-3 (if the streaming graph stays) watchdog thresholds too lax.** Peak −6 dBFS is **29 dB above the cap −35**: a filter error that produces a click/impulse train passes. Demand: peak ≤
  cap + 15 dB (≈ −20 dBFS, Gaussian crest of band-limited noise ~12–14 dB); RMS: a 300 ms window over band-limited noise (sub ~180 Hz × 0.3 s ≈ 54 degrees of freedom) fluctuates by
  ~±1 dB → false trips at cap + 0.5, so the AE sets window/threshold; additionally a short window (~10 ms) against bursts.

### Medium

- **PV-4 Assert `disableNormalization: true`.** With `normalize = true` Chrome scales the IR by its energy, i.e. a quiet cut-only filter gets **amplified**. Test: `convolver.normalize === false`
  and offline equivalence (−100 dB) per rate; preview refuses designs without `checks.cutOnlyPass` and routes with `gainDb > 0`.
- **PV-5 (c) rate:** preview refuses if `design.sampleRate !== ctx.sampleRate` (D-035: never resample taps; ConvolverNode would throw anyway, but give a clear message). Files: `decodeAudioData`
  resamples to the context rate (fine for programme), but float WAVs can contain samples > 1.0 and music has 20 dB dynamics → only via render-then-play (PV-1) with the maximum
  measured over the **whole** rendered file; never set the level on the intro.
- **PV-6 Interpreting D-007 for filtered pink:** the output of the sub driver isn't "pink" any more but low-pass noise. Argument: input = governor pink ≤ cap, filters cut-only, so per frequency band
  ≤ the level at measurement; the shared-driver sum is measured (PV-1). AD+AE consider it compatible with D-007; **flag it for the owner** (D-007 is her wording).
- **PV-7** The preview graph has no connection to the mic/capture path (test like A-13); device source stays out in v1 (agreed).
- **PV-1…PV-7 adopted (architecture §12 rewritten, checked 2026-12-22).** Two gaps in the new text:
  - **PV-8 (high) Output bytes aren't bound to their origin.** §12 step 3 checks the *source's* provenance and RMS/peak of the output bytes, but `engine.preview.play(rendered)`
    takes a result object whose `provenance?` is optional; nothing proves that `rendered.buffers` really is render(source, taps). That's the SP-2 class again (label instead of proof):
    any buffer that is quiet enough would pass. Demand: renders are created **only** by an engine-internal render function that itself takes the governor-verified source program and
    the taps it has validated, and brands the frozen result (module-private `WeakSet`); `preview.play` and the governor accept only branded renders; file renders are never branded (only `toWav`).
    Alternative: the governor renders itself. Plus a test: an unbranded/modified render object → refused.
  - **PV-9 (medium) Don't trust `cutOnlyPass` as a flag.** DesignResults come from IDB or a **session import** (a product feature: old, corrupted or foreign files); the flag can be
    wrong. Demand: before rendering, the engine **recomputes** the maximum gain of the taps (F-41: exact DFT ≥ 8× zero-padded, 0–fs/2, ≤ 0.0 dB), and also checks that the taps
    are finite and their length ≤ the D-005 limit.
- **PV-8/PV-9 resolved (architecture §12.1/§12.3, checked 2026-12-22):** renders only from the engine-internal render function, frozen + module-private WeakSet brand, otherwise
  `SafetyError('unbranded-render')`; file renders never branded; taps re-validated before every render (finite, length limit, exact DFT ≥ 8×, 0…fs/2 ≤ 0.0 dB), `cutOnlyPass` only a hint.
  To be checked in the code review of `preview.js`.
- **PV-6 closed by the owner (D-037):** "filtered pink noise counts as noise, as long as the filter gain is no more than unity"; architecture §12.2: every path ≤ 0 dB per frequency,
  source rule −35 − 10·log10(n_max) with distinct seeds (uncorrelated → power sum ≤ cap). AD: consistent. **Low note PV-10:** the argument requires every (input, driver) pair to occur
  at most once in the routing (two routes of the same input to the same driver add coherently, up to +6 dB); the topology validation should enforce uniqueness. The output-byte check
  (PV-1) would catch it anyway, so this isn't blocking.
- **QE (2026-12-22, checked):** FILELDR removed from the script and the reference (no track carries the field any more); `--check` 22:48:50 GO; READ_ONLY/EXEMPT unchanged.
  `approvedByOwner = true` set by hand with the D-028 quote: legitimate (D-028 states it explicitly), and the script still writes `false` for new references ✓. Path gains (§13) as live checklist
  item 9e, D-024/D-026 as 9c/9d, SP attack paths in Q-POLICY (test-plan v2.8), socket guard in the snapshot tests ✓. **§10/§13 closed.**

## 17. Live preflight: `navigator.webdriver` is `false` in playwright-mcp too (QE, 2026-12-22)

**Assumption broken:** the QE observed that the playwright-mcp Chrome (own profile `~/Library/Caches/ms-playwright/mcp-chrome-*`, random debug port) starts with
`--disable-features=AutomationControlled` → `navigator.webdriver === false`. (The AD couldn't verify it right now: at the time of checking, only the owner's normal Chrome was running,
without debugging flags.) So `navigator.webdriver` isn't a signal **anywhere** on this machine; DS32-1 already doubted it for playwright-chrome, and now it doesn't hold for the launched
mode either. Under D-033 (strict profile only, `PRODUCT_PROFILE_AVAILABLE = false`) that's not a safety gap: the limits apply in every browser. But architecture §11.3 must no longer cite
webdriver as part of any guarantee.

**AD decision on the preflight (replaces "step 0: webdriver === true"):** the QE proposal, tightened. Before every live session, by the QE outside the page:
1. **Every** running Chrome/Chromium main process with `--remote-debugging-port` or `--remote-debugging-pipe` has a `--user-data-dir` under `~/Library/Caches/ms-playwright/mcp-chrome-`;
   there is no other (the owner's normal Chrome has no debugging flags and therefore can't be automated).
2. Nothing listens on `127.0.0.1:9222` (no playwright-chrome instance).
3. In the page (read-only): `location.origin === 'http://localhost:8765'`, the adapter indicator as expected, the active policy `kind === 'strict'`.
4. `test -e local/safety-unlock.json` → doesn't exist.
All four in the live report; any deviation → no sound. Until this replacement is in the test plan, the old preflight counts as failed (QE: correct).

**Ruling for the orchestrator (2026-12-22), additions to §17:**
- **Is the identity check enough? Yes**, as the four-part preflight above (process/profile check of **all** debuggable Chromes, no 9222, in-page origin/adapter/`policy.kind === 'strict'`, `local/`
  unlock absent). What it protects is no longer "automation is detected" but "agents only drive the isolated MCP browser, and only the strict profile is active".
- **The unlock under automation:** "ignored under webdriver" is void. A replacement that doesn't depend on detection: preflight check 3 requires `policy.kind === 'strict'` → **as soon as an
  owner unlock is active, agents don't play live sound at all** (D-033: the unlock stays the owner's tool). Plus "agents never write `local/`" (D-014) and check 4.
- **Additional demand: an explicit live opt-in in the app (against accidental live sound).** Real risk: an E2E test meant for sim forgets `?adapter=sim` and gets the WebAudio adapter →
  sound through BlackHole → REAPER → speakers, **without** the live preflight. Demand: the WebAudio adapter's `open()` only works with an explicit URL flag `?audio=live`; without it the app
  opens only the sim adapter (or none) and shows it. It's not a security boundary (an agent can set it), but it turns "forgot the flag" into "no sound" (fail-safe). The QE harness sets it
  **only** in the live harness after the preflight. (Product mode later: the UX decides how humans opt in; under D-033 there's no product mode.)
- **Owner presence for live: not needed.** D-007 explicitly authorises autonomous tests; with the strict profile, the chain reference (D-028) and ≈ −62 dBFS at the interface (§13), the
  risk is low. The owner is needed only for widening (unlock, programme, product mode).
- **§17 ruling incorporated (architecture §3.1/§11.3, checked 2026-12-22):** webdriver remains only as a "not a signal" note, the live preflight is in, `?audio=live` is required for the WebAudio adapter.
  Open until the code review: the implementation in worker-engine/worker-ui + the QE test "no real output without the flag".

## 18. Re-review SP-8/SP-9/SP-10 (+ BUG-007), commit 7f588cf (2026-12-22)

Checked in the code and **attacked again**:
- **SP-8 resolved.** `buildPlan` refuses any band ≠ [16, 21000] / [20, 20000] (PlanError `band`); AD script `/tmp/ad-sp/band.mjs`: [1000, 1002] and [997, 998] → **refused**.
  Second line E-12a (`io/signal-shape.js`): own `rfft` on a steady period (plan: `buf.slice(L, 2L)` of segment 0; pink: the regenerated parent period), not the generator's `X` ✓.
  AD script `/tmp/ad-sp/shape.mjs` directly against `signalShapeIssues`: pink passes; narrowband noise 997–1200 Hz → refused (octave bands −9…−16 dB); white noise → refused
  (out-of-band +26.5 dB); sine → refused. The AE's argument (crest alone is weak, octaves discriminate) confirmed.
- **SP-9 resolved.** `check()` returns the frozen, regenerated program; the caller's buffers are read through `Map.prototype.get/size` (a Proxy/subclass can't lie); `webaudio.play()` and `sim.play()`
  schedule only the returned object. AD script `/tmp/ad-sp/mapsub.mjs` → **refused (`provenance`)**.
- **SP-10 resolved.** `fetchRef` is bound at module load.
- **BUG-007:** short excerpts are scaled to the declared RMS between the fades; crest is checked on the excerpt. Plausible, consistent with E-03.7a.
- Tiers (AD run on the working tree): **unit 159 pass / 0 fail / 1 todo** (the todo is UI: "learn present for every key…", UX is filling it in), **sim 19/19**.
- **Low note SP-11:** `ReadonlyBuffers.get()` returns the governor's own `Float32Array`s, which are still writable. No exploitable window (play() copies synchronously in the same task, and the caller never sees
  these arrays before that), so not blocking; for completeness, `play()` could copy defensively or freeze (`Object.freeze` doesn't work on typed arrays; copy it is).

**Engine safety path: no high/critical findings open.** Before the first live sound, still open (not engine findings): `?audio=live` guard (worker-engine, §17), the new live preflight in the test plan
+ T4-W (QE), the QE test "no real output without the flag".

## 19. Continuation chunks (architecture §14, E-54, read 2026-12-22)

### High

- **CC-1 "Schedule new first, cancel old second" doesn't work on the current graph.** The fades live on **one** shared `master.gain` (webaudio.js: `cancelScheduledValues` +
  `linearRampToValueAtTime`). An AudioParam can only cancel "everything from t onwards": `cancelScheduledValues(fadeOutStart_A)` also deletes B's fade-out scheduled before it (end_B > fadeOutStart_A).
  So on the master param only "cancel first, then schedule" is possible, which has a failure case without a fade-out. Demand: **per-chunk gain node** (`src_i → g_i → master → gate`):
  every chunk pre-schedules **its own** fade-in (or 1.0 for a continuation), fade-out and `src.stop` when it's created; master stays at 1 and is used only by `rampDown()`/STOP. Order:
  (1) build B completely (source, g_B, fade-out + stop at end_B), (2) `g_A.cancelScheduledValues(fadeOutStart_A)` + `setValueAtTime(1, …)`. `try/catch` around both: an exception in (2) →
  `B.stop(now)` (B never sounds, A fades normally). Then no hang window: every source has its own fade-out + stop at all times.
  On "JS dies in between": synchronous JS can't be interrupted between two statements, only by an exception, which is what the try/catch covers; a hung main thread is caught by the dead-man (gate).
- **CC-2 The handle must be unforgeable.** `continues: handle` is the only path to a fade-less start. If the governor/adapter believes a caller object `{ endFrame }`, a fabricated handle is a fade-less
  start. Demand: the handle is an adapter-issued, frozen object in a module-private `WeakSet`; the adapter checks **its own** state: `playing.handle === handle`, not stopped (no STOP/`stopAll`/gate trip since
  then), single use (one continuation per chunk, then the handle is consumed), `startFrame === handle.endFrame`, ≥ 1 s before `fadeOutStart` on `ctx.currentTime`. The governor gets the continuation
  information **from the adapter**, not from the program: the fixed-fade rule (SP-3) has exactly this one exception, with the provenance including the phase offset `(endFrame_A − startFrame_A) mod L`
  (regenerated bit-identically).

### Medium

- **CC-3 No automatic Extend.** Every continuation needs its own user action (UI); no "keep going" toggle, no timer re-extend (otherwise `loop` comes in by the back door). For agents (D-007): at most N
  continuations per session, or a total duration cap (e.g. 10 min), in the harness.
- **CC-4 Invariant wording:** when B is scheduled, end_B − now can be up to (remaining time of A) + 120 s > 120 s. Either cap B so that end_B − now ≤ 120 s, or write the invariant as "the next
  fade-out + stop is at most 120 s after the end of the currently playing chunk". Then also test it (T4-W: schedule a continuation, block the main thread → the gate trips; STOP during a continuation → both stop).
- **CC-1…CC-4 resolved (architecture §3.1 line ~211, §14 lines ~1248–1261, checked 2026-12-22):** per-chunk gain `src_i → g_i → master → gate`, Extend order with try/catch → `B.stop(now)`,
  handle adapter-issued/frozen/WeakSet/single-use with the adapter's own state check, one user action per Extend + 10 min harness cap, B ≤ 120 s − (end_A − now), T4-W tests listed.
  To be checked in the code review of the WebAudio adapter (the per-chunk gain also changes the existing `play()`/`rampDown()` paths, so a full re-check of SP-3/E-10 is needed then).

## 20. `?audio=live` guard (`io/audio-mode.js`, review 2026-12-22)

**Resolved (§17 demand).** Mode read once at module load from `location.search` (hash ignored, exactly one `audio` parameter, exact values `live|sim`, otherwise `off`); `assertAdapterAllowed`
as the first statement in `createAdapter`, `createWebAudioAdapter` (factory **and** `open()`), sim factory; WebAudio only with `live`, sim only with `sim`/Node, `off` → no adapter. Parser tests cover
`?audio=LIVE`, whitespace, `%00`, repetition, the `#audio=live` fragment, `?audio=webaudio` ✓. The worker's assessment "fail-safe, not a boundary" is correct and matches §17.
- Unit tier (AD run on the working tree): **178/178**.
- **Sim tier: 30 pass / 2 fail / 1 todo**, both failures **not** in the guard:
  - **GS-1 (medium, QE):** `tests/sim/safety-attacks.test.js:81` "SP-1: the WebAudio adapter refuses a test-only policy … (policy-not-deployable)" now gets `audio-mode`, because in Node the guard fires
    first (correct). Consequence: the **`policy-not-deployable` check is no longer covered by any test**. Demand: move the test into a separate process with a fake `?audio=live` page (pattern
    `audio-mode-live.test.js`) and expect `policy-not-deployable` there; keep the Node test, expecting `audio-mode`.
  - **GS-2 (worker-ui, not safety):** `tests/sim/store-artifacts.test.js` doesn't load: `src/store/index.js` exports `passbandGainDb`, which `export-filters.js` doesn't provide (working-tree state of the
    store/export work).
- Low: the test plan/E2E still mention `?adapter=sim` in places; with the guard that means `off` (fail-safe, but the tests then run without an adapter). QE: switch to `?audio=sim`.
- **GS-1 resolved (QE, checked 2026-12-23):** `tests/sim/safety-live-page.test.js` in its own process with a fake `?audio=live` page, all audio APIs as traps; asserts `policy-not-deployable` **and** that no
  trap was touched; Node variant expects `audio-mode`. No `?adapter=sim` left (outside this file). New Q-AUDIOMODE row. **GS-2 resolved as well:** the AD run of the sim tier is **39/39**.
- **QE observation (UI consistency, low):** on a page without `?audio`, "Open audio" in the monitor dock is enabled (in Setup it's disabled); no adapter exists in the engine (`createAdapter` throws `audio-mode`),
  so it's not safety-relevant, but misleading → worker-ui (reported by the QE). To be checked in the UI review.

## 21. E-14b acoustic watchdog + A0 level ladder (review 2026-12-23, working tree, uncommitted)

Checked: `io/watchdog.js` (pure state machine), `gate-core.js` (watchdog part of the gate, trip → `watchdog:<rule>`, latched, `wd.disarm`), `gate-worklet.js` (`expect`, a dedicated
`watchdog-port`), `capture-worklet.js` (Σx²/peak per quantum audio thread → audio thread), `webaudio.js` (trip → `governor.disarm`, checklist again), `sim.js`, `ladder.js`, `measure.js`.
Good: rules (a)–(d) on the audio thread, latch until `arm` via `play()` after a re-armed governor, "exact zeros" as `mic-silent`, an invalid expectation → trip instead of an exception.

### High

- **WD-1 The expectation is a caller number, and the engine doesn't guarantee its origin (the orchestrator is right).** `resolveExpectation()` accepts **any finite number** for multinoise
  (`expectedMicDbfs: 0` → rule (c) can never fire, since that would need > +10 dBFS); for pink, `null`/omitted → rule (c) off. `play(…, { expectedMicDbfs })` is a public option. The architect's ruling
  "only the in-memory ladder result of the current audio session" is therefore not enforced. Demand (pattern CC-2/PV-8):
  1. `runLevelLadder` creates the result **only internally**, freezes it and registers it in a module-private `WeakSet`, bound to an **adapter session token** (new per `open()`, invalid after `close()`/
     reopen/device change/`stopAll` due to a trip), `deviceKey`, `sampleRate`, policy identity, per channel `kind/trimDb/stimulusHpHz`, plus a **maximum age** (AE value, e.g. 30 min).
  2. `play()`/`runMeasurement()` take **`ladder` (handle)** instead of a number; the adapter computes the expectation itself with `expectedMicDbfs(ladder, checkedProgram.plan)` from the
     **governor-regenerated** plan. A stored/imported/copied result has no brand → `SafetyError('ladder-untrusted')`.
  3. The expectation during the ladder (`prev + 5`) doesn't go through the public `play` option but through an internal, ladder-only path (a step token from the same WeakSet).
  4. Tests: a number instead of a handle → refused; a handle from another session/after reopen → `ladder-stale`; a copied/JSON round-tripped handle → `ladder-untrusted`.

### Medium

- **WD-2 The watchdog assumes "input = acoustic mic", nothing checks it.** `open({ inputId })` without `inputId` takes the **default input** (silent input fallback; `deviceId: undefined`);
  with BlackHole as the input, the "mic" sees the electrical loopback: the ladder passes (exactly +5 dB per step), rule (c) is perfectly predictable, so there's **no acoustic** protection, and the
  measurement is worthless. Demand: (a) `inputId` required, no default input; (b) strict policy: input label ≠ the output label and not `/^BlackHole/` (owner setup: UMIK-1; as policy data, D-032);
  (c) ladder plausibility: ambient isn't digital zero (`ambientMs > 0`) and ambient > a minimum floor (AE value), otherwise `ladder-no-acoustic-input`.
- **WD-3 Thresholds (AE domain, checked for plausibility):** (a) peak ≥ −6 dBFS and (b) 300 ms RMS > −25 dBFS as absolute ceilings, (c) expected + 10 dB: consistent with the A0 abort table (−10 peak /
  −25 RMS). Note: noise events (door, voice) cause false trips with a latch → checklist again. That's fail-safe and acceptable for unattended runs; the live report should list trips with their reason.
  (d) 200 ms: depends on Chrome processing the capture worklet **without outputs** (E-15 question). If not, `mic-lost` trips on every play (fail-safe); T4-W must show that.
- **WD-4** In `webaudio.play()`, `arm` and `expect` are two messages; `arm` resets the expectation to `null`. Same port, so order is guaranteed; but with the per-chunk/continuation path (CC) a continuation
  `arm` would reset the window and expectation mid-stream. Demand: continuations don't send `arm`; the expectation is carried along (from the ladder handle, WD-1).
- **AE on §21 (E-14b v1.15/v1.16, 2026-12-23):** ladder max age **30 min** + invalidation on device/routing/trim change/reload; ambient floor **≥ −110 dBFS RMS** over 1 s of pre-roll (UMIK self-noise
  ≈ −90…−95, room −79; loopback zeros/< −140); thresholds (a)–(d) confirmed. **AD:** agreed. Two notes for the code review: (1) the AE now defines `mic-silent` as "< −120 dBFS over 200 ms",
  but the code checks **exact** zeros (`sumSq === 0 && peak === 0`), so align them (< −120 is stricter and also catches denormal/dither noise of a dead input); (2) the ambient floor alone doesn't replace
  the input label rule (WD-2 b): if another app plays into BlackHole (TIDAL is running on the machine), a loopback input has non-zero ambient and passes the floor.
- **WD-1/WD-2 adopted in the architecture (§3.1/§11.3, binding, checked 2026-12-23).** Note: the architecture text for WD-2 says "ambient digital zero → refuse"; the AE value is **< −110 dBFS** (stricter,
  above). The code must implement the AE value, and the architecture text should be aligned. Code review pending (worker-engine).

## 22. Re-review WD-1/WD-2 (BUG-017/018) + SP-11 (2026-12-23, working tree)

**WD-1 resolved (engine).** `ladder.js`: handles frozen, module-private `WeakSet` + `WeakMap` data; run handle bound to `adapter.sessionToken` (a new frozen object per `open()`,
renewed on trip and on governor `disarmed`, `null` after close), deviceKey, rate, policy identity, set of outputs + kind/trim/HP, 30 min; `resolveLadderExpectation()` runs in `play()` **after**
`governor.check` on the regenerated program; the public `expectedMicDbfs` option is gone; step handles are single-use and bound to out/level/HP/2 s. Without a handle: pink only ≤ −50 dBFS / ≤ 2 s, multinoise refused.
AD attack `/tmp/ad-sp/wd.mjs` against `resolveLadderExpectation`: number `0` → `ladder-untrusted`, hand-built object → `ladder-untrusted`, JSON copy → `ladder-untrusted`, `null` for multinoise → `ladder-required` ✓.
**WD-2 resolved.** `inputId` required (`input-required`), checked against `enumerateDevices` + `micInputAllowed` (deny `^BlackHole`, forbid the output device) before any AudioContext, opened track verified;
ambient floor −110 dBFS (`ladder-no-acoustic-input`) **and** the label rule; `mic-silent` = < −120 dBFS for 200 ms (aligned with the AE) ✓. **SP-11 resolved** (sim plays private copies).

**Tiers (AD run on the working tree): unit 225/236 (11 fail), sim 48/49 (1 fail). All 12 failures are consumers that don't use the ladder handle yet** and are correctly refused
(`ladder-required` / "before the ladder: ≤ −50 dBFS…"): `tests/unit/ui/measure-service` (5), `engine-bridge` (3), `analyze-compute` (3), `tests/sim/safety-attacks.test.js:150` (1). Fail-safe, but the
suite is red → worker-ui (bridge/measure service: run the ladder first and pass the handle) and the QE (safety-attacks:150) have to migrate. **Not an engine defect.**

Residuals:
- **(a) `_setLadderClock` (low):** acceptable under D-024, but cheap to close: the hook throws in the browser (`typeof window !== 'undefined'`), as with the test factory (SP-1). Also use a **monotonic**
  clock (`performance.now()` instead of `Date.now()`), otherwise a system clock change stretches or shortens the 30 min.
- **(b) track deviceId (low):** `st.deviceId !== undefined && st.deviceId !== inputId` accepts `undefined`. Chrome reports it; under strict, `undefined` should count as "not verified" → refuse. The QE verifies in T4-W.
- **AE correction for US-008 (2026-12-23):** the preview needs a valid ladder handle per playing output (`preview-needs-ladder`); before the ladder only ≤ 2 s at ≤ −50 dBFS (E-14b, design-spec F-105 v1.17).
  AD: consistent with WD-1/PV-8. **Low note PV-11:** for a render, the expectation should be computed from the **measured RMS of the rendered output bytes per output** (known before playback,
  PV-1) relative to the ladder's P_c at L_ref, not from the source level. Otherwise rule (c) is less sensitive by the filter's cut (several dB at the sub).
- **PV-11 resolved (already in design-spec F-105 v1.16/1.17, checked):** expectation from the rendered RMS per output re P_c at L_ref. The AE caveat that the filtered spectrum can make the expectation up to ~5 dB
  too low acoustically errs in the **safe** direction (rule (c) more sensitive, at worst a false trip) and is covered by the +10 dB margin. Closed.

## 23. US-008 preview, engine side (review 2026-12-23, working tree: `io/preview.js`, `preview-brand.js`, `preview-shape.js`, `adapter.js #checkPreview`, `ladder.js`)

Checked: renders only from `renderPreview` (brand WeakSet + private meta with the checksum and the **recorded source band energies**, not reachable from outside); `#checkPreview` dispatches on
`provenance.kind`, checks the brand + checksum, bit identity of the program buffers against the render, standard fade/length, channels, F-102 windows/peak, **F-106** (per 1/3 octave ≤ source +0.5 dB, ≥ 3
adjacent bands, crest ≥ 10 dB) and returns private copies; renders from an injected renderer aren't deployable (webaudio refuses them); taps re-validated (`contracts/taps.js` maxGainDb ≥ 8×, PV-9);
`normalize === false` asserted (PV-4); route gains ≤ 0 dB; **PV-10 resolved** (`validateTopology` `duplicate-route`, error); source rule −35 − 10·log10(n_max).
Tiers (AD run on the working tree): **unit 250/250, sim 52/52** (the 12 consumer failures from §22 are fixed).

Worker questions:
- **(a) FNV-1a:** acceptable. Threat model = accidents (an unintended write into the buffer is caught with probability 1 − 2⁻³²); a deliberately crafted collision is outside it, and F-102/F-106 check the real bytes anyway.
- **(b) one-shot installer:** obsolete, replaced by the constant `preview-shape.js` (F-106). Good: an installer that "the first one wins" would have let an early, wrong install block the real rule.
- **(c) fingerprints:** a staleness/correctness check, not a safety check (taps are re-validated anyway). Ok.
- **(d)** ✓ as above.

- **PV-12 (low) The long-term level isn't bounded hard at the cap.** The longest window is 1 s at cap + 0.5 dB; F-106 allows +0.5 dB per band above the source. In normal operation the output ≤ the source ≤ cap
  (gain ≤ 1), so a hard check costs nothing: **RMS over the whole program (between the fades) ≤ cap + 0.01 dB** per output, the short windows keep their statistical tolerances. That makes "≤ −35 dBFS RMS
  per channel" (D-007) true literally. AE to confirm.
- **PV-12 resolved by the AE (design-spec F-105 v1.19, 2026-12-23):** whole-program RMS between the fades ≤ **cap + 0.1 dB** per output, plus source scaling per E-03.7a (excerpt RMS between the fades = the
  declared level exactly). Rationale: excerpt RMS ±0.1 dB depending on the seed; cross terms of uncorrelated inputs over a finite length (±0.03 dB at 2 inputs) → "≤ cap" for a shared driver is only statistical.
  **AD: agreed.** 0.1 dB is negligible against D-007 (the strict device/chain path delivers ≈ −62 dBFS at the interface, §13). To be checked in the code (worker-engine).

## 24. US-007 continuation/Extend path (review 2026-12-23, working tree, staged)

Attacked against `io/webaudio.js` (`extend`, `scheduleChunk`, `rampDown`, `play`), `io/adapter.js` (governor continuation context), `livetf.js`:
- **Forging/reuse:** handle only from `scheduleChunk` (frozen, module-private `WeakMap`); `continuation-untrusted` / `continuation-used` ✓. The governor accepts `ctx.continuation` only if `prev` is a
  program **it checked itself** (`#issued`) and live-tf, with an exact phase/out/level/seed/rate/HP match. **Attack path "call `governor.check(B, {continuation})` publicly, then `play()` it":** `play()` re-checks without a
  continuation context → the regenerated schedule has a fade-in → `fade` mismatch → refused. A fade-less program can only be played via `extend()` ✓.
- **After STOP/trip/close:** `rampDown()` sets `playing.stopped` (invalidates every handle) and stops pre-scheduled chunks that haven't started at `now` (they never start); trip → `stopAll` → the same; close → `not-open` ✓.
- **Timing:** `extend-too-late` on the audio clock (`currentTime`) 1 s before A's fade-out ✓. **120 s:** `maxFrames = 120 s − (end_A − now)`, cumulative over chains (QE test CC-4) ✓.
- **Hung main thread:** B is built completely (its own fade-out + stop) **before** A's fade-out is cancelled; try/catch → `B.stop(now)`; the gate dead-man applies unchanged; continuations send no `arm` (WD-4) ✓.
- **Ladder:** re-checked on every Extend (age/token), and the expectation must stay identical ✓. Engine inactivity stop 10 min (E-54a).
- Tiers (AD run): **unit 275/275, sim 68/68**, including the QE tests for bit-exactness across 2 seams, refusals, STOP before the seam, 29:59/30:01, user activation.

**Approved; no high/medium findings.** Low notes:
- **EX-1** `navigator.userActivation.isActive` is the **transient** activation (~5 s after **any** click). The engine can't tell which button was clicked; the UI must call `extend()` **only** from the click handler of the
  Extend button (never from a timer that piggybacks on an earlier click). To be checked in the UI review.
- **EX-2** The 10 min agent cap (CC-3) is a harness convention; the engine inactivity stop only applies if the UI calls `keepAlive()` only on deliberate actions (not on mousemove/scroll). To be checked in the UI review.

## 25. UI review: Live mode (EX-1/EX-2) and programme input (2026-12-23)

- **EX-1 resolved:** `extend()` only in `services/livetf.js extendFromButton(evt)` (requires a `click` event with `isTrusted !== false`), called only from the `onClick` of the "+120 s" button
  (`livetf-view.js:87`); no other caller in `src/ui` (grep). Keyboard Enter/Space on the focused button yields a trusted `click`, which is the same deliberate action ✓.
- **EX-2 resolved:** `keepAlive()` only via `userAction()` in click/change handlers of the live controls (tab, phase, averaging, smoothing, freeze, "Keep running") and after Extend; the 1 s `setInterval` in the view only re-renders,
  without `userAction` ✓. Static scan test in `tests/unit/ui/livetf.test.js`.
- **Programme input resolved:** opened only from the Setup button (`views/setup.js:108`), never automatically (the persisted `setup.programmeInput` is just a label/channel memory); its own capture worklet with
  **0 outputs**, never connected to master/gate/destination; loss → `programme-input-lost` only as a status (`services/audio.js:70`), no stop. **Special case checked:** with `shared` (programme from the mic device) the mic
  moves onto the new stream, so its `onended` → **`stopAll` + `capture-gap`** (correct: the mic is lost); a re-open while playing → `busy`; raw flags are verified again ✓.
**No findings.**

## 26. Routing editor safety path (`components/speakers.js`, `state/topology.js`, `services/audio.js outputGuard`, engine `requiredStimulusHpHz`, review 2026-12-23)

Question from the orchestrator: can a topology edit bring a tweeter to a full-band stimulus? **Yes, on three paths.** The engine is currently **not** the authority for the protection HP.

### High

- **RT-1 The engine doesn't enforce the stimulus HP; only the UI does.** `requiredStimulusHpHz(driver, topology)` (plan.js) is only a helper called by the UI projection and the preview. Governor/`buildPlan`/
  `pinkProgram`/`liveTfProgram` accept `stimulusHpHz: null` (or any value 20…10000 Hz) **for every output**; the governor doesn't know which output is a tweeter. Any caller, a stale `setup.channels`
  projection or an imported session → full-band pink (16 Hz–21 kHz, −35 dBFS RMS) into a tweeter. Demand: **protection map in the governor, computed by the engine from the topology:**
  `governor.arm(deviceKey, { topology })` → the engine computes per output `minHpHz = requiredStimulusHpHz(d, t)` (refuses `unprotected-hf-driver`, a `high` driver without a confirmed `protectionHpHz`
  → `tweeter-unconfirmed`) and stores the map privately; `check()` refuses any program whose `provenance.stimulusHpHz < minHpHz(out)` (`stimulus-hp-required`) and outputs not in the map
  (`output-not-in-topology`); a topology change → the UI re-arms (disarm renews the session token → ladder handles stale ✓). The UI rule remains as a convenience/explanation, the engine is the authority.
- **RT-2 `outputGuard` only checks "HP present", not "HP sufficient".** `mandatory && !(channel.stimulusHpHz != null)`: a channel with `stimulusHpHz: 20` (imported session, stale projection, hand edit) passes
  for a tweeter with XO 2.5 kHz (requires ≥ 1250 Hz). Demand: `channel.stimulusHpHz >= requiredStimulusHpHz(d, t)` (with the engine rule; while it isn't loaded → block, as already done), and the projection
  `setup.channels` is **always** recomputed from the topology when loading/importing a session (never trust the stored projection). With RT-1 this becomes a second line.

### Medium

- **RT-3 A changed `way` removes the protection.** `high` → `full` (plus removing the lower edge) makes `requiredStimulusHpHz` return only the user value (possibly `null`) → full band. Physics can't
  be checked by the software, but the edit can be: a driver that was `mid/high` **once** (or had a confirmed `protectionHpHz`) keeps its HP as `protectionHpHz` on a way change, and the change requires an explicit
  confirmation ("This removes the tweeter protection for <name> …"); the before-any-sound checklist shows the HP per output.
- **RT-4 A trim change writes only `setup.channels`, not the topology** (`services/audio.js:256`). The next `writeTopology` projects `driver.trimDb` (old) again → the user's trim is **silently reset**
  (e.g. sub −10 dB → 0 dB). Within the cap and with the ladder then stale, but against "the owner chooses the level". Demand: a trim change writes `topology.drivers[].trimDb` (single source of truth),
  the projection follows.

### Low

- **RT-5 Rounding:** `stimulusConfirmNeeded` pre-fills `Math.round(fc/2)`; can round down by up to 0.5 Hz, but the engine rule takes `max(user, lowXo/2)`, so it's harmless. No safety value (cap, level, trim) is
  rounded up anywhere (`grep` on round/ceil/toFixed in topology/speakers: display only) ✓.
- (2) Ladder binding: the engine binds out/kind/trim/HP in the handle and refuses mismatches (`ladder-stale`) → the engine is the authority here ✓; the UI's `ladderSource` only decides about display/enabling.
- (4) Identify before the ladder: the engine refuses > −50 dBFS / > 2 s without a handle (`ladder-required`) ✓, the UI constant `PRE_LADDER_MAX_DBFS = -50` is only a mirror.

## 27. Re-review RT-2…RT-4 (worker-ui, working tree, 2026-12-23)

- **RT-2 resolved:** `outputGuard` compares `channel.stimulusHpHz >= hpRule(d, t)`; while the rule isn't loaded, every driver that may need a HP is blocked; an output without a driver in the topology →
  refused; `services/routing.js reprojectSetup()` recomputes the projection from the topology (never the stored copy) ✓.
- **RT-4 resolved:** `setTrim` writes `topology.drivers[].trimDb`, the channels follow ✓. Low **RT-6:** `Math.round(trimDb * 10) / 10` rounds toward 0, i.e. **louder** (e.g. −0.04 → 0.0;
  JS `Math.round(-0.5) = -0`). Within the cap and tiny, but per the orchestrator's rule "never round safety-adjacent values up": round toward quieter (`Math.floor(t * 10) / 10` for t ≤ 0).
- **RT-3 partially resolved:** removing an edge only with confirmation + `removeLowerEdgeKeepingLimit` (the current HP becomes `protectionHpHz`, never lowered) ✓; the checklist shows the HP per output ✓.
  **Gap RT-3b (medium):** **replacing a template** (`applyTemplate` → `fromTemplate`) rebuilds all drivers with `protectionHpHz: null`. An output that had a tweeter (e.g. 2-way → template "2.1") then
  becomes `way: 'full'` with no HP → full-band to the physical tweeter. The confirmation text ("Replace the current routing…") doesn't mention losing the protection. The same applies to deleting a
  speaker and re-creating it on the same output. Demand: a **protection floor per output** (`topology.outProtection: { [out]: hpHz }`), set from the highest HP an output has ever needed/confirmed,
  carried over to every new topology (template, new speaker on the same out); lowering it only through an explicit per-output action ("Remove tweeter protection of output N"); the template confirmation names
  the affected outputs. The engine (RT-1) uses `max(requiredStimulusHpHz, outProtection[out])`.
- Tiers (AD run): unit 342/343, sim 88/88. **The one failure is engine RT-1 work in progress** (`tests/unit/engine/rt1.test.js:131`, preview HP mask: "band 20 Hz is 59.2 dB above the
  protection HP mask"), not worker-ui.

## 28. Re-review RT-1 (worker-engine: `io/topology-guard.js`, governor `arm`/`setTopology`/`#checkHp`/`#checkPreview`, 2026-12-23)

Checked: `arm(deviceKey, { topology })` → structuredClone (Proxy → `topology-invalid`), `validateTopology` errors → refused, deep freeze; `minHp` per out = **maximum** over its drivers; `high` needs
`protectionHpHz` + `protectionConfirmed === true` (`tweeter-unconfirmed`); mid/high without a lower edge → `unprotected-hf-driver`; check on the **regenerated** provenance: `driver-mismatch`,
`output-not-in-topology`, HP ≥ minHp **exactly** (`HP_REL_TOL = 0`, null counts as below) for multinoise, pink, live TF and continuations; preview: `preview-binding` + its own regeneration of the routed mix + HP band mask
(`preview-hp-mask`); `setTopology` refused while playing, disarm on risk increase **computed by the engine itself** from the old/new map (new output, minHp lowered, topology removed) ✓, as I demanded in §27.

### High

- **TG-1 Arming without a topology switches RT-1 off completely ("legacy").** AD test (`/tmp/ad-sp/rt1.mjs`): `governor.arm('k')` without `topology`, `pinkProgram({ out: 1 })` with **no HP** →
  **ACCEPTED**. Under strict, outputs 0–2 are allowed, and a 2-way speaker (tweeter on output 2) is entirely possible there. So a UI bug that arms without `topology` (or with `topology: null`) is exactly the RT-1 hole again.
  The UI always has a topology (`topologyFromChannels` turns a legacy channel map into a full-range topology). Demand: `arm()` **requires** a topology (`undefined`/`null` → `SafetyError('topology-required')`);
  `setTopology(null)` → refused instead of "back to legacy"; tests/sim pass `topologyFromChannels(...)`. Then there's no state without enforcement.

### Medium

- **TG-2 The protection floor per output (RT-3b, worker-ui) isn't in `minHpMap` yet.** As soon as `topology.outProtection` exists: `minHp(out) = max(drivers…, outProtection[out] ?? 0)`, and `riskIncrease` then
  automatically counts lowering it as a risk increase.
- **TG-3 Known gap (worker):** verify plans (`kind: 'verify'`, input channels) are only checked per out; `setFeedMap` comes next. Until then: no live verify run with HF drivers.

### Low

- **TG-4 Flaky test:** `tests/unit/engine/sim-stream.test.js:27` ("longest produce() 79.6 ms") failed once in my run (unit 344/345, sim 88/88), presumably a wall-clock budget under load from parallel
  agents. Per test plan §1 a flake is a defect: QE/worker-engine should either make the budget machine-independent (count blocks instead of measuring ms) or justify the tolerance.
- **TG-2 resolved (2026-12-23):** `minHpMap` takes `max(requiredStimulusHpHz…, outProtection[out])` (`topology-guard.js:49`), `validateTopology` checks the shape, lowering/removing it → disarm. rt1:131 was
  work in progress (AE floor −50 dB, F-106 (4) v1.23), now green. Risk decision only from the engine-derived maps ✓.
- **TG-1 still open (re-checked 2026-12-23, `/tmp/ad-sp/rt1.mjs`):** `arm('k')` without a topology → full-band pink on out 2 **still ACCEPTED**; no `topology-required` in the code. The message from worker-engine
  presumably crossed with §28.
- **TG-1 resolved (re-checked 2026-12-23, `/tmp/ad-sp/tg1.mjs`):** `arm('k')` and `arm('k', { topology: null })` → `topology-required`; `setTopology(null|undefined)` → `topology-required`; a re-arm without a parameter
  keeps the held topology ✓. TG-4: the bound is calibrated per machine (worker). **RT-1 + TG-1/TG-2 closed on the engine side.**
- **Tiers (AD run on the working tree): unit 349/349; sim 64/92 (28 fail)**, all in QE suites that haven't migrated yet (safety-attacks 13, livetf-qe 7, preview-qe 5, stimulus-provenance 2, livetf-boundary-qe 1): 22×
  "arm(deviceKey, { topology }) needs the topology", the rest expected refusal codes that now fire earlier (still refused = fail-safe). Migration by the QE/worker-ui announced; **the gate stays red until then.**

## 29. (1) TG-1 re-run on the current working tree; (2) design-spec v1.25 F-114 tweeter-safe probe (2026-12-23)

**(1) TG-1 / BUG-033:** `/tmp/ad-sp/tg1.mjs` and `/tmp/ad-sp/rt1.mjs` against the current working tree: `arm('k')`, `arm('k', { topology: null })`, `setTopology(null|undefined)` → `topology-required`;
a re-arm without a parameter keeps the held topology; the legacy bypass (full-band pink on out 2 without a topology) is **no longer possible** (rt1.mjs aborts with `topology-required` at `arm`). **Resolved.**

**(2) F-114 (verify safety, v1.24/v1.25):** a verify run plays on an **input of the external playback system** (through its loaded filters/crossovers), not on a driver output. Good: its own verify ladder, "never above −50
before plausibility", tweeter-safe probe (pink HP-filtered at the highest confirmed tweeter HP) before the full-band ladder, inputs with only mid/high drivers entirely with HP.

Assessment of the residual risk ("a missing tweeter HP, invisible above 1.5·HP; only the 'filters loaded' box covers it"):
- **VS-1 (high, for unsupervised operation) The box doesn't cover anything under automation.** Same argument as A-3/DS32-1: in unsupervised runs an agent ticks "filters loaded"; it's not a human statement
  about the external system. So for the product mode "unsupervised" the documented residual risk is **uncovered**: probe passes → full-band ladder up to −35 dBFS **through a system whose tweeter HP is missing** → the tweeter
  gets full-band pink at the external system's gain (which the app doesn't know). The acoustic watchdog only catches loudness, not tweeter excursion at moderate SPL.
  **Demand (strong, simple):** under the strict/automation profile, verify runs on inputs whose routes reach a `high` driver are **refused** (`verify-tweeter-supervised-only`); they're allowed only in a later, human
  supervised product mode (D-033 "later"). The owner's test topology (2× full-range tops with passive crossovers + sub) doesn't contain a `high` driver, so nothing is lost for the autonomous tests.
- **VS-2 (medium, for the later supervised mode) A better discriminator than "1.5·HP–10 kHz":** a second probe **below** the HP (pink band-limited to HP/4…HP, −50 dBFS, 2 s): with the tweeter HP loaded, the mic
  sees only the woofer there (prediction Z_i); without it, the tweeter adds energy around XO/2…XO, measurable as a level excess over the prediction. The exposure is the same as the existing first ladder step (−50 dBFS, 2 s),
  but the residual risk becomes acoustically detectable instead of being covered by a box. AE to judge (detection threshold, band limits).
- Agreed: the full-band verify stimulus without a driver HP (otherwise no LF verification) is right, **provided** VS-1 holds for unsupervised runs.
- **AE on §29 (2026-12-23):** **VS-1 adopted, and stricter:** under the automation profile **every live verify run** is refused (`verify-supervised-only`, D-039.4: live verify only under the owner's supervision);
  sim allowed. → VS-1 **resolved** (spec side; to be checked in the code). **VS-2** judged for the later supervised mode: probe HP/4…HP at −50 dBFS for 2 s (≈ −57 dBFS in-band), level reference = the alignment offset of the preceding HF
  probe, detection > +3 dB in ≥ 2 adjacent 1/3-oct bands within [HP/2, HP] → stop; **only as a warning/stop, never as a pass**, checkbox + VS-2 together (compression drivers with a steep
  mechanical roll-off would barely be detected, ±3 dB room effects around XO/2). **AD: agreed**, the AE's restriction is right; the checkbox then remains a human statement in supervised mode only.

## 30. Re-review RT-3b + RT-6 (worker-ui, working tree, 2026-12-23)

- **RT-3b resolved.** `carryProtectionFloor` (`state/topology.js:532`) ratchets `topology.outProtection` up from every projected channel HP + existing floors; applied in `setupPatchFor` on **every** write (template,
  delete/recreate); lowering only through the explicit per-output action (⛨ chip + confirmation → `lowerOuts`), which removes the floor; the engine counts that as a risk increase → disarm (§28 TG-2) ✓;
  the template confirmation names the affected outputs (`floorsAffected`) ✓; projection/`outputGuard` use max(rule, floor) like the governor ✓. Test "RT-3b: a replaced template keeps the protection floor…" green.
- **RT-6 resolved.** `setTrim`: `Math.floor(t*10 + 1e-9)/10` rounds toward quieter (−0.04 → −0.1) ✓. HP display ceil-rounded (toward safer) ✓.
- Low **RT-7:** the floor is per **session**. A session imported or newly created for the same rig starts without the floor memory of the physical outputs. Not a gap as long as RT-1/RT-2 apply (the rule
  derives the HP from the topology); the floor only protects against *edits within the session*. For the later product: a per-device floor (outputId → outProtection) would be the stronger memory. Not blocking.
- Tiers (AD run): unit 351/352, sim 92/92 (the QE migration from §28 is done). The one failure is `tests/unit/engine/verify.test.js:17` (setFeedMap, worker-engine work in progress: "input in-L is not an input
  of the governor's topology"), not worker-ui.

**With that, RT-1…RT-6, TG-1/TG-2 are closed.** Open before live sound with HF drivers: only TG-3 (verify via `setFeedMap`, worker-engine in progress) and VS-1 in the code (every live verify run refused under automation).

## 31. RT-3b UI state paths, attacked (orchestrator request, 2026-12-23)

Base: §30 (RT-3b/RT-6 resolved). This time specifically the state paths:
- **Import/restore a session:** `services/session.js` import → `open()` → `onOpened` → `app.js reproject()` (`reprojectSetup`: channels recomputed from the topology with max(rule, floor)) and
  `services.audio.onSessionOpened()`; additionally `reproject()` once the engine rule has loaded ✓. A **different** session for the same rig brings its own (possibly missing) floor (per-session memory, RT-7, low);
  the topology-derived HP (RT-1/RT-2) still applies, and the governor gets the new topology via `syncTopology` → `setTopology` → the engine compares against the held map and **disarms on lowering** ✓.
- **Undo after template replacement:** `doUndo` → `writeTopology(undo.topology)` → `setupPatchFor` → `carryProtectionFloor` with the **current** setup as `prev`: the floor is the max of current and restored, so undo can't
  lower a floor (a "lower" followed by undo even raises it again: the safe direction) ✓.
- **Delete and re-create a speaker on the same output:** every write goes through `setupPatchFor` → carry ✓ (no other writer of `setup.channels`/`topology`; the trim now also writes the topology, RT-4).
- **UI arm switch:** `audio.arm()` always passes `effectiveTopology(session)` (legacy: `topologyFromChannels`); if none exists → `arm(key, {})` → engine `topology-required` (TG-1) → `armError`, no arming ✓.
  `syncTopology` sends every routing change (only while silent; stops first if something plays) to the governor; refusal → disarm + reason ✓.
- RT-6 ✓ (`Math.floor` toward quieter).

**Result: no new findings.** RT-3b holds on all three state paths; the engine (§28) is the second line in every case. Open (unchanged): TG-3 (setFeedMap), VS-1 in the code; low RT-7.

## 32. BUG-036 live verify gate (`io/verify-gate.js`, review 2026-12-23)

Checked: `assertLiveVerifyAllowed` is pure and unconditional (no webdriver detection); `webaudio.play()` calls it **after** `governor.check()` on the **regenerated** program and **before** `resolveLadderExpectation`
and any scheduling. Entry points into WebAudio output: `play()` (also used by preview, ladder, Identify, level check, measurement) and `extend()` (only `live-tf` provenance, can't be verify) → both covered.
AD attack (`/tmp/ad-sp/vg.mjs`, strict governor with `simpleTopology()`):
- a verify ladder step (`pinkProgram({ verifyInputId })`) without a matching feed map → already refused by the governor (`feed-map-mismatch`); a verify plan without `channels[].inputId` → `buildPlan` refuses (no role fallback) ✓.
- **Disguise:** the same step with `verifyInputId` removed → the gate lets it through. **That's not a bypass:** it's then an ordinary pink program on a **driver output** and is subject to every driver rule (topology minHp, ladder ≤ −50/2 s,
  watchdog). Physically, "verify" vs "design" differs only in which chain state (filters loaded) it plays through. The gate classifies by provenance; protecting against tweeter damage via a misdeclared external chain is
  the topology's job (RT-1, a `high` driver behind it must be declared). Documented residual: a design measurement on an output that is simultaneously a feed of an external chain with HF drivers behind it is only as safe as the
  topology declares it. Acceptable (same class as RT-3: the software can't check physics).
- **Import order/monkeypatch:** ES module exports are immutable live bindings, and module namespace objects are frozen → the gate can only be changed by editing code ✓. The sim intentionally has no gate (D-046 amended) ✓.
- Preview (`preview-render`), live TF (`live-tf`), Identify/level check (`pink` without `verifyInputId`) aren't verify programs → unaffected, correct.

**BUG-036: resolved, no findings.** With that, VS-1 is implemented in the code.

## 33. TG-3 `setFeedMap` / verify binding (worker-engine, `io/adapter.js`, `verify.js`, review 2026-12-23)

Checked: `setFeedMap` only while silent (`busy` via `bindActivity`), structuredClone (non-plain → `feed-map-invalid`), every out integer and inside the **policy channels**, no output twice, frozen; a **changed** map
disarms (new token → every ladder incl. verify ladders stale), the same map again doesn't ✓. `#checkHp` for verify programs (plan `kind: 'verify'` and pink with `verifyInputId`), on the **regenerated** provenance:
no feed map → `feed-map-mismatch`; `feedMap[inputId] !== out` → `feed-map-mismatch`; input not in the governor's topology → `feed-map-mismatch`; **feed output = a driver output with a required stimulus HP
→ refused** (F-114: would bypass the protection); input that feeds only mid/high drivers → HP ≥ its minimum. Evaluated at play time against the **current** topology/map (a later `setTopology` that turns a feed output into a
tweeter driver output takes effect immediately) ✓. Design programs unchanged per driver (RT-1). Live verify on WebAudio is refused anyway (§32, D-046).
Coverage: `tests/unit/engine/verify.test.js` (validation/frozen, busy + disarm, protected feed output → refused, F-114 probe, BUG-036 gate across policy × program kind).
Tiers (AD run on the working tree): **unit 362/362, sim 99/99**.

Notes (not findings): a feed output **may** be a driver output **without** an HP requirement (full-range/sub), which is intended, since in the owner's rig the BlackHole channels are both (raw measurement and through-filter
verify differ only in the REAPER state). The residual risk of such an output feeding an external chain with HF drivers behind it is the topology-declaration class (RT-3/§32).

**TG-3: resolved, no findings.** With that, all safety findings for live sound with HF drivers are closed on the engine and UI side (RT-1…RT-6, TG-1…TG-3, VS-1/BUG-036); open low items: RT-7, VS-2 (later, supervised mode).

## 34. Plan: governor sliding RMS via block prefix sums (worker-engine perf (b), 2026-12-23)

**OK, with conditions** (the decision line and window set stay unchanged; only the arithmetic changes):
- **PS-1 Fail closed on non-finite values:** the new function returns `+Infinity` (→ refuse) if a block or window sum isn't finite. Today `NaN` would pass the comparison `worst > limit` (NaN > x = false); only the preceding
  non-finite check in the peak loop catches it. The RMS function must not depend on the call order.
- **PS-2 Simpler block size = hop (16384):** W = 65536 = 4·hop, so every regular window is **exactly** the sum of 4 block sums, without edge pieces; only the end-aligned last window (and n < W) need edges.
  Less code, fewer index errors. Note: float32² is exact in float64 (24-bit mantissa → 48 bits ≤ 53), so block sums are accurate; Kahan is fine but secondary.
- **PS-3 Same window set by construction:** enumerate the window starts (including end-aligned and `W = n` for n < W) in **one** shared function; the oracle (the old implementation) lives **only in the test**, not in `src/`.
  Additionally assert the set of window starts of both versions in the test (not just the max value), otherwise a missing window goes unnoticed as long as it isn't the loudest.
- **PS-4** `#checkPreview` has its own `winMax` (1 s / 300 ms, hop W/4): if it's optimised too, then with the same conditions; otherwise leave it as it is (no partial reuse with a different window semantics).
- The planned tests (n < W, n = W ± 1, boundaries, all-zero, loud only in the end window, cap + 0.009/0.011 dB, 120 s @ 96 k) are good; add: `NaN`/`Infinity` in the buffer → refused (PS-1).

## 35. BUG-047 level display (worker-ui `bandNow`, review 2026-12-23)

Checked: `services/ladder.js bandNow()`, `components/output.js` (band + `OutputStatus`), `components/dock.js` (status line), the `beginExternal` callers (ladder, verify, measure, livetf).

- **Point 1, source: not met (LD-1, high).** `bandNow` shows `playing.levelDbfs` (**UI intent**, passed to `beginExternal`) or, for the ladder, `ladderNow(store.ladder)`, a step index **inferred** from the
  `onStep` count over the engine step list. None of it comes from the governor-checked program. That it's right in the sim depends on the event order (onStep before the next step), not on a source. Demand: the
  adapter reports on every successful `play()`/`extend()` the **checked** program (`checked.levelDbfsRms` per out, outs, provenance kind, for ladder steps the step level) as an event (`'playing'`), and the band/status line/
  `OutputStatus` show **only** that; `beginExternal.levelDbfs` remains as a fallback label at most, never as a displayed level. (Engine part: worker-engine, a small event in `play()`/`extend()`/sim.)
- **Point 2, mismatched state: two cases found.**
  - **LD-2 (high):** `OutputStatus` (the aria-live announcement **and** the QE test hook `data-testid="output-status"`) still uses `a.playing.levelDbfs` → during the ladder it announces
    "Output started: Level ladder, **−35.0** dBFS RMS" while −50 plays: the BUG-047 symptom, just not visible. It must use the same source as the band.
  - **LD-4 (high):** the **verify ladder** (`services/verify.js:132`) registers itself as `kind: 'ladder'`, but its progress lives in `store.verify.step`, not in `store.ladder`. `bandNow` therefore shows the **design
    ladder's** state (stale `current`, or `steps[0]`) or the target `plan.levelDbfsRms` during a verify ladder. Fixed by LD-1 (engine event as the source); otherwise its own kind `verify-ladder` with its own progress source.
  - Countdown/STOP/Extend/chunk switch: no separate state; with LD-1 the band follows the actual scheduled chunk (Extend keeps the level, so it's identical) ✓ once LD-1 is in.
- **Point 3, cap separate:** ✓ (`capLine`, `Cap … · strict` separately in the band, popover and status line, from `governor.capDbfs`).
- **Point 4, multi-output:** measurements with per-channel trims show the **base level** (= the loudest channel, trim ≤ 0) → conservative, but not "what plays" per output; preview playback isn't wired into the UI yet.
  With LD-1: show the **maximum** of the checked per-out levels, with the per-out list in the tooltip.
- **Re-review BUG-047 (2026-12-23):** **LD-1/LD-2/LD-4 resolved.** Engine: `io/playing-event.js playingEvent(checked, …)` builds the event from the **governor-checked** program
  (`checked.levelDbfsRms`, outs, provenance kind, `planKind`, `verifyInputId`, `ladderStep` from the ladder handle), emitted in `scheduleChunk` (webaudio, so for `play()` **and** `extend()`) and in the sim;
  `notPlayingEvent` at the end. UI: `bandNow(playing, checked, channels)` reads **only** `audio.checked` (max over outs, per-out list in the tooltip, "— between steps"), the `ladderNow`/onStep inference
  is deleted, `OutputStatus` (aria-live/QE hook) uses the same `bandNow` result, the verify ladder/tweeter probe are labelled from `ladderStep.verify/probe`; `grep` finds no remaining display read of
  `playing.levelDbfs` ✓. Cap separate ✓. Accepted residuals: (a) the event comes at **scheduling** (t0 = now + 0.3 s), so the band switches ≤ 0.3 s early; with the 0.5 s gaps in the ladder the next level is never shown
  while a *louder* one is still playing (with Extend the level is identical); (b) after STOP the band stays until the adapter confirms the end (≈ 50 ms ramp): the safe direction.
  Tiers (AD run): unit 436/436, sim 116 pass / 0 fail. **BUG-047 resolved.**
- **Second look at BUG-047 (orchestrator request, 2026-12-23):** additionally checked: `verify-view.js` reads `s.audio.checked` ✓; dock output trace (`dock.js` ~262) takes its level from `checked.levelDbfsRms[out]` ✓; the UI mock
  (`mock-adapter.js`, plays nothing) emits the same event shape ✓; no remaining `ladderNow` ✓. Low **LD-5:** the output trace in the dock takes the stimulus HP for the synthesised display spectrum from the channel projection
  (`ch.stimulusHpHz`), not from the checked program; display only (spectrum shape), harmless; for consistency the event could include `stimulusHpHz` per out. **Stays resolved.**

## 36. E-26/E-26b v1.30 "no verdict when noisy" (AE method change, challenge 2026-12-23)

**Can a real slip now get into a design unnoticed? Yes.** If E-26 (common σ > 0.1 samples) **and** E-26b (correlation peak < 15 dB) are both inconclusive, the run is analysed as normal and only carries the warning
`slip-detection-unreliable`. A real 1-sample slip then shifts the blocks after it by one sample: H̄ averages H with and without e^(−jω/fs); with, say, 2 of 3 blocks shifted, the magnitude at 10 kHz drops by about
2–3 dB and much more at 20 kHz (phase difference 75° / 150°), and segments with the slip inside them additionally get crosstalk. Effect on the design: the take looks too quiet at HF → cut-only cuts less there,
the level percentile can shift, the timing by ±0.5 samples. **Not a safety risk** (cut-only, D-002 holds), but a wrong filter **without** a visible reason. Partially self-revealing: the slip increases the block-to-block
variance → σ²/SNR at HF drop → worse Q10. But "noisy" is exactly the case where low SNR is expected anyway, so that doesn't help.

**Minimum guard (demand, medium):**
- **SL-1** A take with `slip-detection-unreliable` gets the quality status **"unverified"** (not "good"), regardless of Q10, and is **excluded from the design by default**. Include it only with an explicit
  per-take decision ("Use anyway"), which is recorded in the DesignResult (`takesWithUnverifiedClock: [...]`).
- **SL-2** A design containing such takes shows a **visible issue** on the variant card and in the export metadata ("contains N takes whose clock-slip check was inconclusive"), so the filter never quietly rests on
  an unverified take.
- **SL-3** The Measure result card proposes **Redo** with a cause line ("too much noise for the slip check: raise the level/more blocks/quieter room") instead of auto-keep (UX: no auto-keep for "unverified").
- The AE's planned QE test (a real 1-sample slip at +5 dB, i.e. at low SNR) should check the **guard**, not just the engine verdict: the take is "unverified", not in the design by default, and the issue is visible when it's included.

## 37. E-70 v1.34 / D-050 gradual level increase (spec review 2026-12-23; code review once worker-engine reports)

Good: increases only via `governor.rampTo`, the governor computes/schedules it itself and refuses faster ones (`ramp-too-fast`); the buffer stays at the target level (provenance unchanged), only the gain envelope; decreases/STOP
instant; continuous checks during the ramp (watchdog expectation follows g(t)); "confirmed" = **reached and held** (2 s hold); bound like the ladder handle.

### High

- **RA-1 The confirmed level is per channel, the acoustic exposure is the sum.** The ladder confirms each channel **on its own** (one after another). A measurement then starts **all** channels at once at −35 with a 50 ms
  fade: at the mic that's the power sum, +4.8 dB at 3 uncorrelated channels (engine-spec §1.4), +6 dB at 4: an acoustic level the owner **has never heard ramped up**, appearing within 50 ms. That
  contradicts the intent of D-050 ("give the audio engineer a chance to reach for the emergency shutdown"). Demand: when n channels start at the same time, the jump may only go up to
  `confirmed − 10·log10(n)` (the sum then equals one confirmed channel); the rest ramps at ≤ 0.6 dB/s (3 ch: 4.8 dB ≈ 8 s, as an unanalysed preamble); alternatively the ladder confirms the
  **combination** with a final simultaneous ramp. The same applies to preview (several outputs) and verify (several inputs together).
- **RA-2 The confirmed level must live only in the engine-held ladder handle.** It's like `expectedMicDbfs` (WD-1): if `rampTo`/`play` took a "confirmed level" from the caller, it would be forgeable. Demand: the confirmed level per
  output is held only in the private ladder handle data (WeakMap), bound to session token, devices, policy, trim, HP, 30 min; the governor gets it from the handle, never as a number. **An aborted ramp confirms nothing beyond the
  last completed hold** (a ramp aborted at −40 → confirmed stays −50); test.

### Medium

- **RA-3 Ramps and chunk seams (live TF / Extend):** if a chunk starts with a ramp (target > confirmed), the ramp must not jump at a seam: either Extend is **refused while a ramp is running**, or B's
  chunk gain continues A's automation exactly (start value = g_A(end_A)). Today's continuation rule sets B to constant 1.0, which would be a jump to the target mid-ramp.
- **RA-4 A per-channel ramp needs a per-channel gain stage.** The current graph has **one** gain node per chunk for all channels (CC-1). Different start points per channel (confirmed per channel differs, RA-1) need
  per-channel gain (splitter → gain_c → merger) or one source per channel. The automation (exponentialRamp can't start at 0: fade to the floor first, then exp) should be **computed by the governor and checked against the schedule**
  (sampled g(t) at the render points ≤ 0.6 dB/s + ε), not just "exponentialRamp was called".
- **RA-5 Increases outside the ramp path:** the engine must refuse **every** path that raises the output level: a trim change upwards (→ confirmed for that output invalid, as specified ✓), the policy cap via an unlock reload
  (new session ✓), **and** the gate fade-in after `arm` (the gate ramps 0 → 1 over 50 ms: fine as long as everything upstream is below the floor/confirmed level, but write it down as an invariant).

### Low

- **RA-6** `strictRamp` default **off** is the owner's decision (amendment) ✓; for unsupervised agent runs (D-007) I recommend `strictRamp: on` in the QE harness (a ramp before every run costs 25 s, but every
  run then gives the owner/an agent time to react), up to the owner.
- **AE on §37 → engine-spec E-70a v1.35 (checked 2026-12-23):** RA-1 (confirmed **per channel set**, digital power sum S; jump only up to the confirmed S of the set, otherwise S_single − 10·log10 n + an unanalysed preamble ramp;
  the ladder ends with a **joint ramp** of all planned channels from −35 − 10·log10 n to −35 + 2 s hold, which is ramped, not a jump ✓), RA-2 (handle only, an aborted ramp confirms only up to the last hold), RA-3 (Extend refused during a ramp,
  B at A's constant gain), RA-4 (per-channel gain stages, automation sampled every 10 ms ≤ 0.6 dB/s + 1 %), RA-5 (gate fade-in invariant) **resolved on the spec side**; code review pending (worker-engine).
  **RA-6 open for the owner:** the AE says "not needed, D-050 is about human reaction time". AD counter-argument for the owner decision: during unsupervised agent runs people may well be in the room (D-007 authorises them,
  it doesn't rule out bystanders), and the reaction time is theirs; the 25 s per run is cheap. Both positions go to the owner as the question "strictRamp for agent runs: on/off?".
- **RA-6 owner decision (2026-12-23): `strictRamp` defaults ON on every arming; the opt-out is a box "I'm at the rig and can reach STOP" in the arming dialog, valid for that arming only; agents never tick it (CLAUDE.md).** AD challenge of the design
  (the code review follows):
  - **Can a script tick the box? Yes** (Playwright clicks are trusted, same class as A-3/DS32-1). What's left is procedure. The design is right **because** the default is the safe side (ON); only the opt-out depends on
    the convention. To support the convention (threat model: accidents, e.g. an agent "ticks all boxes of the checklist"):
    - **ST-1** The box is **not** part of the "before-any-sound" checklist group (which agents complete routinely), but a separate control with its own label; it's never pre-ticked, not even after a reload.
    - **ST-2** Binding: the opt-out goes **only** as an option of `governor.arm(deviceKey, { topology, strictRamp: false })` into the engine; the governor holds it privately **for this arming**, any disarm/new session
      token/device change resets it to ON; nothing persisted (no setting, no IDB/session field, no URL parameter) can turn it off. The governor applies strictRamp itself (the ramp before every run is engine behaviour,
      not UI behaviour).
    - **ST-3** Checkability: the governor logs `strictRamp` per arming; the `'playing'` event carries `rampMode`; the live report lists it per run; QE preflight + T0 static check: no harness/test code sets
      `strictRamp: false` or clicks the box's testid in a live harness (pattern A-19).

## 38. Review `tests/live/rew_input_cal.py` (QE, one read-only REW GET, 2026-12-23)

Checked: stdlib `http.client` only, no `rew.py`; `REQUEST` is a constant, `build()` lets through only `("GET", "/audio/input-cal")` (exact pair, upper-case, no `?`/`#`), otherwise `PermissionError` before any connection;
`127.0.0.1:4735` fixed, 3 s timeout, no body, no redirects (http.client doesn't follow any), one request, response ≤ 1 MB, exit 2 on any anomaly. `--selftest` (AD run): "selftest OK". REW API
(`~/hacks/rew-api/doc.json`): `/audio/input-cal` has `get` ("Get the input calibration configuration", no parameters) and `put`; the tool can't build the `put`.
**Approved from the AD side**, as a **narrowly scoped exception** to test-plan §5.1 (like D-020 for REAPER), on these conditions:
- **RE-1** The exception covers **exactly** this tool and this one GET; it is recorded as a decision (orchestrator, owner via the open questions), with the rationale (AE E-80 σ) and the scope. Any further REW endpoint → a new review.
- **RE-2** One-off: the output goes into the report (it can contain the cal file path/serial, which is fine locally); no loop/polling, not part of the live preflight.
- **RE-3** As with chain_snapshot: a test/harness must not import or extend this tool (T0 grep check: no other place in `tests/` builds requests to port 4735).

## 39. Code review E-70/E-70a/E-70b + ST-2/ST-3 (worker-engine, working tree, 2026-12-23)

Checked: governor `#withRamp`/`#previewRamp`/`#allowedStartDb`/`envelopeIssue` (`io/adapter.js`), `webaudio.scheduleChunk` (its own envelope gain stage `e_i`, knots: `setValueAtTime` + `exponentialRampToValueAtTime`),
`ladder.js` (`ladderConfirmation`, `confirmedDbfs` only after ramp + hold), watchdog `expectEnvelope` (expectation follows g(t)), `extend()` (`extend-during-ramp`).
AD probe `/tmp/ad-sp/ramp.mjs`:

| Attack | Result |
|---|---|
| atRig, no confirmed level, 3 ch at −35 | startDb −15, preamble 25.1 s ✓ (ramp from −50) |
| **`governor.check` with a forged `ctx.confirmed`** | startDb 0, no ramp in the **returned** object; **but** `play()` always recomputes `ctx.confirmed` itself from the ladder handle (`ladderConfirmation`: brand + token + device + policy + 30 min), and a passed-through checked program fails the SP-2 comparison → **not playable** ✓ |
| re-arm without a parameter after `atRig` | `rampMode` back to `strict` ✓ (ST-2) |

✓ RA-2 (confirmed only from the handle; an aborted ramp sets nothing; the run handle only on success), ✓ RA-3 (Extend during a ramp → `extend-during-ramp`), ✓ RA-4 (a common envelope per chunk, all channels by the same dB: equivalent to
per-channel stages; the governor checks the knots + every 10 ms ≤ 0.6 dB/s + 1 %), ✓ RA-5 (envelope starts at the floor/confirmed level, `g` fade 50 ms on top), ✓ STOP during a ramp: `rampDown` on the master → 0 within 50 ms
regardless of `e_i`, ✓ ST-2 (`#strictRamp` true per arming, disarm → true, only `arm(…, { strictRamp: false })`), ✓ ST-3 (`rampMode` in `checked` log + `playing` event).

### Findings

- **RA-7 (medium) The strict floor is per output, not per sum.** `#allowedStartDb` strict: `RAMP_FLOOR_DBFS − Lmax`, so with 3 channels each starts at −50, digital sum −45.2 dBFS within 50 ms, while the ladder only
  ever started **one** channel at −50. Same argument as RA-1: the floor should apply to the sum (`floor − 10·log10 n` per channel at equal levels, generally Σ ≤ floor). Costs ≈ 8 s more ramp for 3 channels.
- **RA-8 (low) Pattern "public `check()` trusts ctx fields"** (now `confirmed`, earlier `continuation`): safe only because `play()`/`extend()` recompute the ctx and play only their own check result. Write that down as an
  invariant in the code (a comment + test: "a check() result passed into play() is re-checked and doesn't keep its ctx-derived properties").
- **Tests red (AD run on the working tree): unit 485/486, sim 128 pass / 2 fail.**
  - `tests/unit/engine/preview.test.js:28` (an engine test): buffer length 1 300 801 instead of 98 401, so the preview render now includes 25 s of ramp, and the expectation isn't adapted, **or** the render length is unintended.
    worker-engine has to clarify that; **an engine test red = no OK**.
  - `tests/sim/d050-ramp-qe.test.js`: "one output at a time" fails at 109–110 s with 0,1,2 together → that's the **joint ramp step** of RA-1 (intended), the QE test predates RA-1 → adapt it. "**STOP mid-ramp**" fails with
    "STOP happened = false": the test doesn't reach the STOP, so **my attack path "abort mid-ramp" has no evidence in the sim yet**. Must be green before the live run.

**Verdict: no OK for the live run yet.** Conditions: (1) preview.test.js green with a justified length; (2) QE D-050 suite adapted and "STOP mid-ramp" proven (silence ≤ 50 ms, no handle, nothing afterwards);
(3) RA-7 decided (AE) and implemented, or explicitly accepted by the owner; RA-8 as a comment + test.
- **RA-7 adopted by the AE (engine-spec E-70a v1.40, 2026-12-23):** the floor applies to the digital power sum, Σ ≤ −50 dBFS → per channel −50 − 10·log10 n (3 ch −54.8, 4 ch −56.0); ≈ 8 s more ramp for 3 ch.
  AD: agreed; resolved on the spec side, code + test pending (worker-engine/QE). The §39 conditions (1) preview.test.js and (2) STOP mid-ramp remain open.
- **Re-review §39 (2026-12-23): all conditions met.**
  (1) `preview.test.js:28` green; the 25 s is the intended ramp lead-in (`render.leadInFrames`, `provenance.leadInS`; the governor ramp ends inside the lead-in, the requested content plays at gain 1); test present ✓.
  (2) QE D-050 suite: "one output at a time while laddering each channel; then ONE joint ramp … which also obeys the rate" ✓ and "**STOP mid-ramp → silence within 50 ms, nothing plays afterwards, the ladder yields no handle**" ✓
  (AD run, sim 137/137).
  (3) RA-7 implemented: AD probe `/tmp/ad-sp/ramp.mjs`, 3 ch at −35 under strict → startDb **−19.8** (= −35 → −54.8 per channel, sum −50), preamble 33.0 s ✓; `fromSumDbfs/toSumDbfs` in the envelope/event.
  RA-8: comment above `check()` + test (a forged-ctx result and a ramped result are refused by `play()`) ✓.
  Tiers (AD run): **unit 492/492** (one earlier run had 2 failures in `interim.test.js`, a `SyntaxError` for `plannedPreamble`: a race with ongoing edits, green on the re-run; the ST-3 static check on
  `tests/unit/ui/ramp.test.js` is green as well), **sim 137/137**. **OK for the live run from the AD side** (the other preconditions remain: live preflight §17, T4-W, D-028 reference check).
- **QE STOP-mid-ramp proof (QE report + AD run, 2026-12-23):** trigger in virtual time 8 s after the ramp start (2 s hold + 6 s ramp), level at STOP −46.4 ± 0.3 dBFS, output exactly 0 from STOP + 50 ms for 3 s, no handle,
  no `play()` after the STOP frame; joint step with the RA-7 sum floor and the rate on the summed power ✓ (green in the AD run, sim 137/137). **Condition (2) of §39 met.**
- **`qe-allow-atrig` pragma (worker-ui `tests/unit/ui/ramp.test.js:42`, QE static check `tests/unit/qe-strictramp-static.test.js`):** **acceptable**, it doesn't weaken ST-3 in substance: the pragma needs a
  reason on the same line, is **never** allowed in `tests/e2e`, `tests/live`, `tests/browser` (the paths that drive a real adapter/UI), and unit/sim can't produce real sound (audio mode `node`/`sim`, §20). Two
  conditions, so the rule can't be undermined indirectly:
  - **PG-1** Add `tests/lib/` to `NEVER_ALLOWED_DIRS`: shared helpers are imported by e2e/live harnesses; a pragma line there would be an indirect atRig path into the live harness.
  - **PG-2** The static check also scans `src/ui/`: there may be **exactly one** place that passes `strictRamp: false` to `arm()` (the handler of the separate "I'm at the rig" control, ST-1), with a pragma; any second place → red.
    Otherwise ST-3 only protects test code, not the product path.
- **PG-1/PG-2 implemented (QE, 2026-12-23):** `tests/lib` in `NEVER_ALLOWED_DIRS`; `src/ui` scanned without comments, with exactly **one** `strictRamp:false` (`services/audio.js`, on the `governor.arm(` line, conditional on `atRig === true`, with a pragma),
  exactly one `arm({ atRig })` (`components/safety.js`), `setAtRig` only from the box's `onChange` with `useState(false)` ✓. Still red until worker-ui adds the pragma at `audio.js:434` (intended).
- **ST-3 relaxation "read-only `.checked` read of the at-rig box in agent code" (for the stop matrix: assert the box stays unticked):** **acceptable**, the assertion is actually a gain. Weakness of the line-based rule
  (`readOnlyBoxRead`): **binding** the element to a variable makes later lines unrecognisable, e.g. `const box = q('[data-testid=safety-at-rig]'); const t = box.checked;` (allowed), then `box.click()` on the next line
  **without** the test id → not found. That's a realistic accident (a test is extended later). Condition **PG-3:** the allowed form is only the **chained** read in the same expression (`q(…testid…).checked`,
  `getByTestId('…').isChecked()`), with no variable binding of the element (no `=`/`const`/`let` before the query on that line); otherwise red. The runtime half remains the real guard: the live preflight asserts
  `governor.strictRamp === true` for the agent's arming, and the live report lists `rampMode` per run (ST-3).
- **PG-3 resolved (QE, checked 2026-12-23):** only a chained read in the same expression is allowed; any element binding, interaction or `.checked` assignment on the line → red; 4 binding variants as red self-tests;
  `tests/e2e/stop_matrix.py:256` uses `page.evaluate("document.querySelector('[data-testid=safety-at-rig]')?.checked ?? null")` (the bound value is the boolean, not the element) ✓. AD run of
  `tests/unit/qe-strictramp-static.test.js`: 3/4, the one red is **PG-2**, only because the pragma at `src/ui/services/audio.js:434` is still missing (worker-ui, pending). Once it's there: ST-3/PG-1…PG-3 closed.

## 40. E-70c v1.43 (correlation instead of energy, chain-too-quiet, sudden-onset, noisy-room), spec review 2026-12-23

Good: correlation with **our own** stimulus can't be faked by room noise/music (an electrical loopback would be perfectly correlated, but it's excluded by WD-2); `sudden-onset` also from silence is a **tightening**;
`chain-too-quiet` doesn't confirm (no handle); `silent-at-start` without an abort is fine, since E-70b decides at −40.

Does a relaxation let a wrong chain go further than before?

### High

- **EC-1 A miswired speaker gets further: "present" by broadband correlation instead of in-band energy.** Before (E-70b): at −40, in-band P_sig < ambient + 3 dB (sub: 40–120 Hz, mains: 200 Hz–5 kHz) → stop. Now:
  only "no correlation" stops at −40. Case: a **tweeter (or a main) physically on the sub output** (miswired, not visible to RT-1, which only knows the declared topology): the sub output has no stimulus HP →
  full-band pink; the tweeter reproduces the HF part → **broadband correlation present** → the ramp continues to −35, and only the top hold (identity/band ratio, chain-too-quiet) stops it. So the wrong driver
  gets 5 dB more and 8 s longer of full-band pink than before. Demand: (a) the matched filter for "present" runs **in the channel's expected band** (stimulus and mic band-filtered: sub 40–120 Hz, mains 200 Hz–5 kHz),
  so a driver that doesn't produce the expected band counts as "not present"; (b) the **identity check** (band ratio sub vs mains, A0 table) runs **already at −40** (and continuously from then on),
  not only at the −35 hold → stop 'unexpected-speaker' before the remaining 5 dB.

### Medium

- **EC-2 `noisy-room` switches off the "louder than expected" protection.** The energy slope check is the guard against a chain that rises **faster** than the gain (auto-gain, expander, a gate opening; rise > ΔG + 2 dB).
  Suspending it in a noisy room leaves only `sudden-onset` (> +6 dB in 0.5 s, broadband, which music itself can easily trigger or mask) and the absolute limits. Demand: in `noisy-room` mode the slope check doesn't
  run on energy but on the **amplitude of the correlation peak** (a coherent estimate of our own signal, insensitive to uncorrelated music/talk), with the same window [ΔG − 2, ΔG + 2]; only if it isn't evaluable (correlation peak
  < 15 dB) → the ramp holds at the current level (no further rise) instead of continuing without a slope check.
- **EC-3 `chain-too-quiet` advice vs the previous-session comparison.** The text advises the user to raise the amplifier gain; the next ladder then deviates from the previous session snapshot by > 6 dB → A0 abort
  ("compared with the previous session's snapshot … > ±6 dB"). Demand: after `chain-too-quiet` the comparison reference for that channel is marked invalid (in the ladder result), so that a **deliberate** gain change
  doesn't permanently block; the deviation is shown as information ("+18 dB vs the previous session: amplifier raised?") and the ladder starts at −50 as usual.

**Implementation review** follows once worker-engine reports E-70c.
- **AE on §40 → E-70c v1.44 (2026-12-23):** EC-1 (the matched filter in the expected **and** the foreign band → coherent band levels; identity rule from −40 on, continuously → `unexpected-speaker`; a main/tweeter on the sub output stops at −40
  again), EC-2 (noisy-room: slope check on the correlation-peak amplitude in band; if it can't be evaluated, the ramp **holds** ≤ 10 s, then stops; never an unchecked rise), EC-3 (after `chain-too-quiet` or "I changed the amplifier gain" the
  channel's previous-session reference is invalidated, the deviation only info) **adopted. AD: agreed; resolved on the spec side**, code review pending (worker-engine).
- **New button "I changed the amplifier gain" (E-70c v1.44, EC-3), orchestrator question (2026-12-23):**
  - **Does the first ramp then run without an expectation?** No relevant gap: the ladder starts at −50 as usual and is covered by its **own** guards: absolute mic limits (peak ≥ −10 / RMS > −25 dBFS, ≈ 87 dB SPL),
    `sudden-onset`, the slope check against its own gain, and the watchdog (c) tracking the ramp itself. The previous-session reference isn't a hard limit but an **"something changed since last time" detector**.
    For a human who changed the amplifier on purpose, dropping it is therefore OK.
  - **For agents it's exactly the other way round:** in an unsupervised run it's the **only acoustic detector of a changed amplifier gain** (REAPER changes are caught by D-028/the snapshot, amplifier knobs only by this
    reference). An agent clicking the button would switch off precisely the detector for "someone changed the rig since the reference". Demands:
    - **AG-1 Agent-forbidden** like the at-rig box: CLAUDE.md rule + an extension of the QE static check (`tests/unit/qe-strictramp-static.test.js`: the button's testid and the engine option only as a chained read-only read in agent code; in
      `src/ui` exactly one place, the button's `onClick`, with a pragma).
    - **AG-2 Binding:** the invalidation is an **engine** option of the next ladder run of **exactly one channel** (`runLevelLadder({ …, gainChangedOuts: [out] })`), valid only within the **current arming** and **consumed** by that one
      ladder run (any disarm → void); not persisted as a flag. The new ladder result then becomes the new reference, as usual.
    - **AG-3 Logging:** the ladder result records `referenceInvalidated: { out, by: 'user', at }`; the live report shows it; the QE preflight requires that it's **absent** in agent runs.

## 41. BUG-056 fix (capture lead, capture before play), review 2026-12-23

Checked: `measure.js` registers `client.capture` + `adapter.capture` **before** `play()` with `plannedPreamble` (the governor's own rule); `play()` refused (SafetyError) → `catch` → `abort()` (`stopAll`,
`abortCtl.abort()` cancels the engine-side capture) → `throw`: **nothing is analysed, nothing is labelled as a measurement** ✓. Preamble planned ≠ played → `internal` abort ✓. A ladder handle that expires between planning and play
→ either a preamble mismatch or `ladder-stale` from `play()` → abort ✓. `adapter.capture` < 150 ms ahead → `capture-late` **before** `play()`, the worklet registration doesn't happen (gap to the port + close) ✓; the assembler
names a late first chunk `capture-late`, later holes stay `capture-gap` ✓. CAPTURE_LEAD_S 0.3 s for ladder/ambient/room noise ✓.

- **CL-1 (low-medium) The abort path leaves the worklet stream registered.** After a refused/aborted `play()` the worklet's `meas` stream keeps running until its `endFrame` (up to ≈ 36 s + preamble) and posts chunks into a port whose engine-side
  consumer has been cancelled. Harmless (closed MessagePort pairs drop messages; the next registration closes the old stream: no mislabelling), but "no capture behind" doesn't hold literally. Demand: abort/`finally` sends the worklet
  `{ type: 'end' }` (an adapter method `endCapture()`), plus a test: after a refused `play()` the worklet has no active `meas` stream any more.
- **CL-2 (medium) Flaky test.** `tests/unit/engine/capture-lead.test.js:39` ("D1 fixed: … 150 ms late registration … all capture") **failed** in my full unit run ("ladder at 150 ms: aborted ladder step did not complete",
  duration 26.9 s under load), and **passed** run on its own (4/4). The test, and the real case, depend on wall-clock headroom between registration and start. Per test plan §1 a flake is a defect: either the test simulates the
  delay in **virtual** time, or the margin (0.3 s lead vs 150 ms minimum) is justified against main-thread load (A15) and the test asserts it deterministically.
- Tiers (AD run): unit 505/508 (2 fail: CL-2 above and `learn level (ux-spec §3.7)`, UI content, not the engine), sim PASS.

## 42. SP-3 at 96 kHz: RMS window = one period (worker-engine/BUG-055, 2026-12-23)

Proposal: W = min(L, length between the fades), hop W/4, with L the period of the **program**: 65536 at 44.1/48 kHz (unchanged), 131072 at 96 kHz (= 1.37 s, the same duration). **OK** from the AD side; it matches the AE
rule from §15 (maximum over complete periods) and keeps the property in seconds identical. Conditions:
- **W-1** L comes **only** from the governor-regenerated program (`ref.periodSamples`, validated by `buildPlan` per rate), never from `program.periodSamples` of the caller (SP-3 core); test: a manipulated caller `periodSamples`
  doesn't change W (and fails the provenance comparison anyway).
- **W-2** TOL stays 0.01 dB (agreed: no rate-dependent loosening). The shared window-start function (PS-3) gets W as a parameter; the oracle test covers all three rates, including the end-aligned window and n < W.
- **W-3** Previews keep their own seconds-based windows (1 s / 300 ms, F-102), not affected. A 96 kHz test: −50 pink and the −35 ladder program pass **exactly** (≤ declared + 0.01), one window +0.02 dB above the cap → refused.

## 43. D-056 cap −35 → −20 dBFS RMS (pre-review of the attack view before the AE spec/the code, 2026-12-23)

The margin is now entirely in REAPER (D-018/D-028: Tops −26.8 / Sub −26.2 dB → at −20 dBFS ≈ −47 dBFS at the interface). That makes the chain check the **primary** protection rather than a second line. Demands to the AE spec
and the implementation:

### High

- **CC20-1 Chain check right before every rise above the old cap, not once per session.** Faders/ReaVerb/routing can change between the session preflight and a later run (the owner comes back, a REAPER project is
  reloaded, automation). Demand: the QE harness runs `chain_snapshot.py --check` (read-only, seconds) **immediately before every program whose target is > −35 dBFS** (ladder, run, live TF, preview), with a maximum age of
  e.g. 60 s for a GO; NO-GO/missing/too old → the program isn't started (the harness, as with the preflight). The acoustic watchdog (expected + 10 dB) is a second line for raises **after** the ladder, but only from +10 dB;
  a fader raise of +9 dB would get through, and only the fresh check catches it.
- **CC20-2 The mic absolute limits stay unchanged.** Mic peak ≥ −10 / RMS > −25 dBFS (≈ 87 dB SPL at the UMIK) are now the **binding acoustic** limit (digitally we're allowed 15 dB more). They must **not** be raised along with the cap
  ("we need headroom"); otherwise D-056 shifts the acoustic limit too, which the owner didn't decide ("I'd rather have the margin in Reaper"). If the measurement doesn't reach the required SNR under these limits, that's a
  room/microphone problem, not a reason to loosen them.

### Medium

- **CC20-3 Ramp only as high as needed.** −50 → −20 at 0.6 dB/s = 50 s per channel, and every ladder would go all the way to −20 even when −35 is enough. Demand: the ladder target = the **lowest** level at which in-band P_sig ≥ ambient + the target margin
  (AE value, e.g. 30 dB) holds, at most the cap; above that it doesn't rise any further (minimal exposure, fewer minutes at high level). The measurement level follows from it, not from the cap.
- **CC20-4 Joint step / channel sum:** 3 channels at −20 = −15.2 dBFS digital sum (on **separate** outputs), +4.8 dB acoustically. Per output that's allowed; acoustically CC20-2 binds. The RA-7 floor rule (sum ≤ −50 at the start) stays; the joint
  ramp ends at the **per-channel** target, so the sum is never measured against the per-channel cap (state it explicitly in the spec).
- **CC20-5 Contradiction with the unlock ceiling:** `ABSOLUTE_CEILING_DBFS_RMS = −30` (unlock file) is now **below** the strict cap (−20). Either the unlock is dropped or its ceiling = −20; it must not happen that an
  "owner unlock" is **stricter** than strict and a `capDbfsRms: −25` unlock file is refused as "above the ceiling". Decision needed (architect/owner), along with CLAUDE.md/test-plan/D-007 texts.
- **CC20-6 Peak rule:** today `min(level + 14.1, −12)` would block −20 pink (peak ≈ −5.9). The re-derived rule has to keep the **crest-relative** part (level + 14.1) and set a new absolute ceiling that the stimulus physically needs (≈ −5.5 dBFS) and
  nothing beyond it; no general "−0 dBFS".

The review of the AE spec and the worker-engine change follows once they're there.

## 44. Chain attestation `governor.attestChain` (architecture §3.1, CC20-1), attack view 2026-12-23

The architect's premise ("impossible to forget, not impossible to fake") is right and consistent with §14. What matters is that the **accidents** that are actually likely are prevented:

### High

- **AT-1 "Push" from the harness collides with D-024, and `at` comes from the caller.** The QE harness (Python, outside the page) can only call `attestChain` via `browser_evaluate`, i.e. **writing page code during a live session**, which D-024
  forbids (read-only only). In addition, freshness is judged against the **caller-supplied `at`**: the most likely accident ("reused the last GO result, `at: Date.now()`") would be accepted. Demand: **pull instead of push**
  for `source: 'chain-check'`: the harness writes the GO result (`{ verdict, snapshotSha, takenAt, referenceSha }`) into **one** file served by the static server (e.g. `tests/live/out/chain-go.json`, not `local/`); the engine reads it
  itself (via `fetchRef`, `no-store`) at the program start and checks: `verdict === 'GO'`, **file age/`takenAt` ≤ 60 s against the engine's own clock**, `referenceSha` = the hash of the owner-approved reference (D-028),
  single use (the engine remembers the consumed `snapshotSha`). That way no page code writes anything, a stale GO is caught by time, and `snapshotSha` can't be reused.

### Medium

- **AT-2 `source: 'operator'`** (agent-forbidden like at-rig/gain-changed): fine for supervised use. Binding: valid ≤ 60 s, **consumed by the very next start above −35** (also by a refused one), reset by
  STOP/disarm/device/topology; never persisted. The `'playing'` event and the governor log carry `chainAttestation: { source, at }` per program; the QE preflight + the live report require **`source: 'chain-check'` for every
  program above −35 in agent runs** (an `operator` attestation in an agent run → the report is red).
- **AT-3 Extend/live TF above −35:** every Extend is a new start (a new chunk of up to 120 s); the attestation should be required there too (agents: the harness pulls a fresh GO before each Extend), otherwise a 10-minute live TF runs
  on a single 60 s check. The level doesn't change with an Extend (RA-3), so it's a short check without a ramp.

### Static check (QE, extends `tests/unit/qe-strictramp-static.test.js`)

- **AT-S1** The testid of the operator confirmation: in agent code (`tests/**`, `tools/`) only a chained read (as PG-3); in `src/ui` exactly **one** place that calls `attestChain({ source: 'operator' … })`, in the `onClick` of that control,
  with a pragma; a second occurrence → red.
- **AT-S2** `source: 'operator'` / `'operator'` as an `attestChain` argument never in `tests/e2e|live|browser|lib`.
- **AT-S3** With AT-1 (pull): no `attestChain(` at all in agent code; writing `chain-go.json` only in the one harness module (`tests/live/…`) and only in the code path directly after a parsed GO from `chain_snapshot.py`;
  no hex literals (40/64 characters) as `snapshotSha` in `tests/**` outside fixtures.
- **AT-1…AT-3 adopted (architecture §3.1, checked 2026-12-23):** `chain-check` by pull from `tests/live/out/chain-go.json` (path = strict policy data, not `local/`), only with GO, age ≤ 60 s **on the engine's own clock**,
  `referenceSha` = the policy constant `chainReferenceSha` (only changeable through a code change), an unconsumed `snapshotSha`; `operator` engine-timestamped and consumed by the next start > −35 (also a refused one); audit field in the
  `playing` events/logs, agent reports require `chain-check`; every Extend > −35 with a fresh attestation. **Resolved on the spec side**; code review + QE static check AT-S1…S3 pending.

## 45. E-90 (engine-spec v1.46, D-056 re-derivation by the AE), review 2026-12-23

CC20-1…CC20-6 checked: CC20-1 as a harness recommendation (now **binding** in the engine via attestChain, §44) ✓, CC20-2 mic limits unchanged and binding ✓, CC20-3 ladder "only as high as needed" (in-band ≥ ambient + 30 dB with
correlation, or the planned level, max. the cap) ✓, CC20-4 the joint step to each channel's own confirmed level, the sum isn't compared with the cap, the RA-7 floor stays ✓, CC20-5 → owner/architect (AD also votes: remove the level unlock path, one ceiling = the strict cap) ✓,
CC20-6 peak ≤ level + 14.1, absolute ceiling cap + 14.1 = −5.9 dBFS ✓. Default measurement level stays −35 ✓.

- **E90-1 (medium) Gate output-peak trip −6 → −3 dBFS: OK, but a fixed ceiling is a weak guard against a "wrong graph" at quiet programs.** The gate trip is the last line against a broken graph (everything upstream is governor-checked).
  At −3 it only trips just above the loudest legitimate stimulus (−5.9); a −50 program on a broken graph that produces −10 dBFS peaks wouldn't trip. Demand: the gate gets, like `expect`, **per program** the expected
  maximum peak per output (`checked peak + 1 dB`, from the governor-checked program) and trips above it; −3 dBFS stays as the absolute ceiling. Same for preview outputs (rendered peak + 1 dB, max. −3).
- **E90-2 (low/medium) Stale −35 figures in the spec and dependent checks.** The A0 block "A0 with ramps … ramp to −35 … hold at −35" and the A0 table ("at −35 dBFS, in-band P_sig", "channel identity at −35") as well as **A1**
  ("every channel's played RMS ≤ −35.00 dBFS") still name −35 as a fixed value. After E-90 that's "the confirmed level / the planned level ≤ cap". The QE's live checks (A1) and CLAUDE.md/test-plan texts that test against −35 have to
  follow, otherwise a correct −25 run is reported as "A1 failed" or, worse, someone "loosens" A1 by hand. Demand: an E-90 cross-reference in every table row with −35; the QE updates A1 to "≤ the governor-checked declared
  level ≤ cap".
- **E90-1/E90-2 adopted (engine-spec v1.47, AE, 2026-12-23):** the gate trips per output/program above the **checked** buffer peak (preview: rendered peak) + 1 dB, −3 dBFS stays the absolute ceiling; A1 = "played RMS ≤ checked declared
  level ≤ cap", −35 cross-references in §9/E-70. **Resolved on the spec side**; code (worker-engine) + QE tests pending.

## 46. `chain_snapshot.py` writes the chain attestation (AT-1 pull, QE, review 2026-12-23)

Checked: `--check` deletes `tests/live/out/chain-go.json` first; only an **exact** GO writes it atomically (tmp + `os.replace`) with `snapshotSha` (incl. `takenAt`, so single-use), `referenceSha` (hash of the reference bytes);
NO-GO/read errors → no file; whitelist unchanged; selftest (AD run): "GO file path ok"; `tests/live/out/` is git-ignored ✓. **"Quieter = GO" deliberately not**: agreed (a chunk hash can hide automation; the owner retakes the reference).

**Ladder spanning several programs from one click, decision (AD):** option **(b) watch mode**, with three conditions:
- **CW-1 Light mode while sound is playing.** `GetTrackStateChunk` makes every plugin serialise its state (§10 (a)); **while audio is playing** that's a CPU spike in REAPER → possible dropouts/clicks in the chain under
  measurement (which in turn falsifies the clock-slip check). Demand: the watch mode runs, **while** einmessen plays, only the cheap getters (faders, mute/phase, FX enabled/offline, sends/receives/hw outs, monitoring FX, play state, device),
  **without** the chunk and FX param scan, compared against the corresponding **subset** of the reference (`--check --light`, its own GO with `mode: 'light'`). The full check (with the chunk) only while silent: directly before the click and between programs.
- **CW-2 Spacing ≤ 20 s and the engine also checks freshness *during* a program above −35.** "Just before the start" isn't enough for a 50 s ramp to −20: the engine re-reads `chain-go.json` every ≤ 5 s while a program above −35 is playing,
  and stops (normal 50 ms ramp-down, `chain-attestation-lost`) if it's missing, NO-GO or older than 30 s. Then a fader raise in the middle of the ladder stops the playback within ≤ 25 s, not only at the next start.
- **CW-3** `mode: 'light'` is accepted by the engine **only** as a **follow-up** attestation during a running program; the start of a program above −35 needs a **full** GO (≤ 60 s).

Option (a) (one attestation covers the whole ~132 s ladder) is rejected: it loosens CC20-1 to more than 2 minutes without a check.

## 47. engine-spec v1.48 (owner-rig thermal check, 80 Hz tops HP, per-driver guard, chain-gain-changed), review 2026-12-23

New fact (AE, from `docs/project/rig-facts-from-mugge.md`): **with REAPER bypassed, −20 dBFS ≈ 270 W into the CHN-50P tops (Pe_max 7 W)**; at −30 dBFS still ≈ 27 W, ≈ 4× Pe_max. That makes the output device rule and the
chain check **destruction protections**, not comfort.

**(1) Is there a path under strict directly onto the USBStreamer / a non-BlackHole device?** Checked in the code (`safety-policy.js`, `webaudio.js`):
- strict: `outputLabelPatterns ['^BlackHole 16ch( \(Virtual\))?$']` exact + `requiredMaxChannelCount 16` (the aggregate "CoreAudio Hauptgerät" has a different label/count → refused); `open()` refuses non-matching labels **before** any
  AudioContext, verifies `ctx.sinkId === outputId`, no default fallback (A-2); every `play()` checks label/count again (governor) ✓. **Under strict: no such path.**
- **SAFE-1 (high) The owner unlock file can unlock any device.** `parseSafetyUnlock` accepts `outputLabels` (any strings) and `capDbfsRms ≤ −30`: `{"outputLabels": ["USBStreamer…"]}` in `local/safety-unlock.json` would be a
  **deployable** policy straight onto the interface, at −30 dBFS ≈ 27 W into the tops (D-011's original assumption "the unlock is harmless because ≤ −30" no longer holds with the rig facts). `local/` doesn't exist today, but it's a
  loaded gun for the owner herself. Demand (supports CC20-5): remove the unlock path entirely, or at least drop `outputLabels`/`requiredMaxChannelCount`/`channels` from it (device and channels only via a code change to the strict policy data,
  reviewed). An architect/owner decision; my vote: remove the unlock.
- Reminder: D-024 (no page code during live sound) is the only protection against hand-written page code that creates its own `AudioContext` on the USBStreamer. With 270 W at stake it should be in the live preflight as an explicit
  checklist item (already 9c, §17), and the live report notes "no `browser_evaluate` writes during the session".

**(2) Should Pe_max/sensitivity be engine-held like protectionHpHz?**
- **SAFE-2 (medium) Yes, with the same rule:** topology fields `driver.peMaxW` + `peMaxConfirmed === true` (as `protectionHpHz`/`protectionConfirmed`); the **governor** computes the per-driver maximum level from them and the **attested** chain
  gain (CC20-1/§44), **min(cap, that)**, never higher; UI/session values without confirmation don't count (then only the cap). Under strict today the guard doesn't bind (tops ≈ −12 dBFS > cap −20), so not blocking, but it
  must not become the "louder" path later when the cap changes.
- **SAFE-3 (high, before the next live run) 80 Hz tops HP actually in the armed topology.** The rule is only effective if the **armed** topology carries `protectionHpHz: 80, protectionConfirmed: true` on the tops (outs 0/1);
  otherwise the ladder plays full-band pink into a driver with Xmax 3.5 mm. Demand: live preflight item, read-only `governor.requiredHpByOutput()` → outs 0 and 1 ≥ 80 Hz (otherwise no sound); the QE fixture `qeTopology()` and the
  owner's session topology both carry the value (the RT-3b floor keeps it from then on).
- **chain-gain-changed** (> +3 dB vs the stored rig reference): good as a second line. The reference must come from an engine-held/approved state (like the D-028 reference), not an editable UI value; if it's missing → the check
  doesn't count as "passed" but as "not evaluable" (the ladder then only rises as far as the attestation allows).
- **Re-review `chain_snapshot.py` as a whole (nonce, ref-sha gate, `--watch`, 2026-12-23):** `clear_go()` at the start of every `run_check()` ✓; GO only with an exact diff = 0, play state 0, `sha256(reference) ==` `chainReferenceSha` from
  `safety-policy.js` (not set today → "NO ATTESTATION", exit 1: fail-safe ✓); `write_go` atomic with `nonce = secrets.token_hex(16)` ✓; `--watch` 1…20 s, Ctrl-C → `clear_go` ✓; whitelist unchanged, selftest (AD run) ✓.
  - **CW-1 not implemented (high, as long as the watch mode runs during sound):** `--watch` calls the **full** `run_check()` (incl. `GetTrackStateChunk` per track + the FX param scan) every ≤ 20 s, i.e. also **while einmessen is playing**
    (§46 CW-1: plugin state serialisation = a CPU spike in REAPER → dropouts in the chain under measurement). Demand: `--watch` uses the **light** check (cheap getters only, against the corresponding subset of the reference,
    GO file with `mode: 'light'`); the full check only for `--check` while silent. Until then: `--watch` only while **nothing** is playing (which makes it useless for the ladder) → **so CW-1 before the first live run with a cap > −35.**
  - **CW-4 (low) Spacing start-to-start:** `time.sleep(a.watch)` comes **after** the check, so the effective spacing = check duration + interval (with a full snapshot over many FX parameters that can exceed 20 s, which with CW-2's 30 s stale limit
    gives spurious stops; fail-safe but annoying). Measure the spacing start-to-start.
  - **CW-5 (low):** clear the attestation on SIGTERM/SIGHUP as well (not just Ctrl-C), and a single-instance lock (`fcntl.flock`) against two watch processes that share the same `.tmp` path (torn JSON → the engine refuses it, fail-safe).
- **CW-1/4/5 resolved (QE, 2026-12-23):** `--watch` is always light (no chunk/param scan), full only via `--check`; start-to-start spacing with a warning; SIGTERM/SIGHUP/Ctrl-C → `clear_go` (`_Stop` from `BaseException`, not swallowed by
  "can't read"); `fcntl.flock` single instance, unique tmp names ✓.
  **Timing (measured: light ≈ 12.5 s, full ≈ 16.9 s):** the age of an attestation seen by the engine is up to **spacing + check duration** (`takenAt` at the start of the snapshot) ≈ 20 + 12.5 = **32.5 s > 30 s**, so spurious
  stops (fail-safe, but the ladder becomes unreliable). **AD decision: don't loosen the stale limit, shrink the light set** (CW-6): light only reads what can change **level or path** (per track `D_VOL`, `B_MUTE`, `B_PHASE`,
  `I_FXEN`, per FX only `TrackFX_GetEnabled`/`GetOffline` (no names/params), sends/receives/hw outs `D_VOL`/`B_MUTE`, master `D_VOL`, monitoring-FX count + enabled, play state, `GetAudioDeviceInfo`), roughly 100 instead of ~400 round trips
  → expected ≈ 3 s; spacing 15 s → max. age ≈ 18 s, well below 30 s. FX parameter changes (e.g. a ReaEQ boost) remain the job of the full check while silent (before every click/between programs), plus the acoustic watchdog (+10 dB)
  and `chain-gain-changed` (+3 dB) during a program.
- **CW-6 resolved (QE, checked 2026-12-23):** light set exactly the agreed list, `light_view()` projects the reference onto the same fields (selftest: field set + no mutation), measured **≈ 4.3 s** per light check (before 12.5 s); spacing ≤ 15 s →
  max. age ≈ 19 s < 30 s ✓. On the real REAPER: PlayState 1 (the owner was playing) → correct NO-GO, no file ✓; the QE then deliberately ran no further checks. **Chain tool, §46 completely closed.**

## 48. E-70c implementation (EC-1…EC-3, AG-2/AG-3) + CL-1/CL-2, review 2026-12-23 (working tree, in flux)

On the worker's five points:
1. **EC-2 without a 10 s hold:** immediate **stop** (`noisy-room`, slopeCheck `holding`) when the correlation peak is lost under noisy-room, instead of holding: **stricter than specified, accepted.** Before the first peak the ramp rises without a slope check to at most −40
   (then `ladder-no-signal`); acceptable, because a "too loud" chain shows a correlation peak early and then the correlation slope applies.
2. **Mains identity rule `D ≤ 0 dB` (sub `≥ +10`):** catches the EC-1 cases (main/tweeter on the sub output: D ≈ −1 dB ≪ +10 → refused; sub on a mains output: D ≥ +10 > 0 → refused). A main with a strong bass boost could be refused
   falsely (fail-safe). The AE's ruling is pending; from the AD side OK.
3. Watchdog trip → reported as `sudden-onset`: classification only, trip/disarm unchanged ✓.
4. **Presence reference from the caller buffers × the adapter's copy of the envelope:** analysis only, never output ✓. Note: the caller buffers are bit-identical to the regenerated ones (SP-2) but **without** the preamble; a mismatch would only lead to a
   false "no signal" (fail-safe). Cleaner: build the reference from the governor-checked program the adapter is playing (low).
5. **AG-2:** `gainChangedOuts` only while armed and only for outputs of this ladder, recorded only as `referenceInvalidated` (AG-3) ✓; several outputs at once are fine (each one an explicit choice). AG-1 static check
   (`qe-strictramp-static.test.js`: `gainChangedOuts`/amp-gain control with the `qe-allow-gainchange` pragma, exactly one onClick in `src/ui`) present, **still a todo** in the AD run (the UI control isn't there yet).
- CL-1 (end by capture id) and CL-2 (sim task-stable clock): code present.

**Test state (AD runs, the tree changed between two runs):** full run: unit 531/534 (3 todo), sim 146/150 with 2 fails in `e70c-qe.test.js` (4)/(5); a few minutes later the file itself was changed ((4) accepts
`noisy-room`, (5) is a todo: "EC-2 slope under modulated noise: ladder-nonlinear", **a fail-safe stop**, not a wrong pass); a targeted re-run then showed 2 **other** fails (`capture-lead.test.js` "D1 reproduced", a new v1.51 noisy-room
test). **No green evidence on a stable state.** Verdict: the E-70c safety design in the code is OK; **sign-off only after a stable, green run** (worker-engine + QE report "tree stable"). Open from the AD view: (5) is a **functional** gap
(a normal chain fails with modulated room noise), not a safety gap.
- **Re-run on the "stable" tree (2026-12-23, after the worker-engine delta v1.51 + 3 bug fixes):** unit **545/547 (2 todo, 0 fail)**; sim first 150/155 with 3 fails, of which `verify-qe` ("live adapter refuses verify") was
  an import race (`live.js` ↔ `roomnoise.js` mid-edit; green on the targeted re-run). **What remains are 2 QE tests that lag behind stricter engine behaviour:** `safety-attacks.test.js:94` (the unlock parser: the engine has refused **every** unlock file since **D-058**;
  the test still expects the old "> −30 refused"), `rt1-qe.test.js:64` (un-confirming the tweeter: the engine now refuses the `setTopology` with `protection-unconfirmed` and **keeps** the old, protected topology instead of disarming; the UI disarms
  on the refusal, §31). Both are **tightenings**, the QE adapts the tests. `e70c-qe` incl. (6) main/tweeter on the sub output → `unexpected-speaker` ✓ and v1.51 (d) sub on a main output ✓ green.
  - v1.51 mains identity `D ≤ +15` (instead of 0): weakens only "sub on a main output" detection (in the band +10…+15), which is safety-neutral (a sub is robust, and the test (d) still catches the normal case); the EC-1 danger case "main/tweeter on the sub
    output" (sub rule `≥ +10`) unchanged ✓. Delay-compensated slope/onset comparison and Hann windows: improvements ✓. Point (4) reference accessor: not needed (SP-2 bit identity), closed.
  - **D-058 checked in the code:** `parseSafetyUnlock` throws "no longer supported (D-058)", `loadSafetyPolicy` only does a `HEAD` and always returns `STRICT_POLICY` (with a visible "ignored" warning) → **SAFE-1 and CC20-5 resolved.**
  **E-70c: signed off from the AD side**, conditional on the QE adapting the two tests (no engine change needed).

## 49. Step (a)+(b) before tonight's live run (orchestrator priority, 2026-12-23 ~22:25)

**Quick answer (as the code stood at the time of my first reading, ≈ 22:20):** (a)/(b) only **add** refusals/trips: at cap −35, `chain-attestation-required` never applies (only for programs **above** −35); the gate peak trip `expectPeak`
is `min(checked peak + 1 dB, −3 dBFS)` and only works as **trip → fade → latch**, never as gain; STOP (`rampDown` on the master), the watchdog and the ramp paths aren't touched; a stale/too-low `peakLimit` only causes an extra stop.
**→ Nothing in (a)/(b) can make a −35 run louder or break STOP/watchdog/ramp.** Tiers in that state: unit 568/570 (2 todo, 0 fail), sim 155/164 (9 todo, 0 fail).

**But: the working tree changed while I was reviewing (≈ 22:28).** On a second reading, `src/engine/io/adapter.js` has **no** attestation code any more (`grep attest` = 0, before: `chain-attestation-required` at line 517),
`gate-core.js` has **no** `expectPeak`/`OUTPUT_CEILING` any more, and `tests/unit/engine/attestation.test.js` **doesn't exist** (the diff stat of the io files is only 193+/82−). Presumably being reworked or partially discarded by worker-engine; the AD changed
**nothing** (L-046). Consequence: **tonight's live run would run on the code as it then is in the tree**, and that's not the reviewed state. Before the live run worker-engine has to confirm which state counts, and I'll do the quick check on that.
Sign-off (c) only on a stable state.
- **Update (orchestrator): step (b) parked (`/tmp/we-step-b/`), tonight E-70c + (a).** Quick answer for **(a)** (D-058 unlock removal + `protection-unconfirmed`), checked in the current tree: strict unchanged
  (cap −35, channels 0–2, label `^BlackHole 16ch( \(Virtual\))?$`), `parseSafetyUnlock` throws "no longer supported", test policies only up to the test ceiling and **not deployable**; `protection-unconfirmed` only refuses (arm/setTopology) and keeps
  the protected state. **→ (a) can't make a −35 run louder and doesn't touch STOP/watchdog/ramp.** Consequence to note: an **unconfirmed** `protectionHpHz` on any driver blocks arming, so for tonight the owner tops in the armed topology
  must carry the protection limit **confirmed** (D-058 (3): 100 Hz), otherwise there's no sound (fail-safe). (b) is reviewed once it's re-applied.

### QE plan: guard for the operator chain attestation (`ctl.chain-checked`)

The plan (agent code only a chained read; `attestChain(` only with the `qe-allow-operator-attest:` pragma, never in e2e/live/browser/lib; `src/ui` exactly one call in the control's handler; live report/preflight 9f: every agent start
> −35 has `chainAttestation.source === 'chain-check'`) **is good.** Additions:
- **OA-1** As ST-1: the control is **not** part of the routine "before any sound" checklist, never pre-ticked, **never persisted** (static: no `useState(true)` and no store/session read for its initial value; it's reset after
  every start, since the engine consumes the attestation anyway).
- **OA-2** No keyboard shortcut and no "tick all" helper reaches it (static: the control's testid/key doesn't appear in a shortcut table or bulk action).
- **OA-3** The live report also counts `operator` attestations of the whole session (expected value 0 in agent runs) and lists the **engine-side** consumption (`consumed: true` from the governor log), so a "ticked, not consumed"
  state is visible too.
- **OA-4** AT-S3 applies in addition: writing `tests/live/out/chain-go.json` only in the one harness module, directly after a parsed full GO.
- **Quick check of the frozen state for tonight's −35 live round (2026-12-23, ≈ 22:45):** `grep` over adapter/gate-core/gate-worklet/webaudio/sim/playing-event/measure/ladder/index/contracts-safety: **0** hits for
  `attestChain|attestation`, `expectPeak|expect-peak|expectedPeak`, `output-peak`, `chainAttestation|chain-go` → **no half-applied remnants of (b)**; (b) is in `/tmp/we-step-b*` (patch + revert scripts + `attestation.test.js.moved`).
  Strict cap −35 ✓. AD run: `static` PASS, `index.js` importable, safety suites (`safety-attacks`, `d050-ramp-qe`, `safety-live-page`, `verify-qe`, `ramp`, `watchdog`) **73/73**. The known e70c-qe (3) load flake (`watchdog-tripped` instead of
  `sudden-onset`, same stop point) is a classification difference, not a safety one; to be resolved as a flake (test plan §1) later. **AD: GO for the −35 live round** under the standing preconditions (live preflight §17 + SAFE-3 confirmed
  tops HP, D-028 chain check/GO before the session, strictRamp for agents, D-024 read-only page code); note: chain attestation (b) **isn't** active tonight, so at −35 the chain check runs procedurally (preflight) only.

## 50. Review step (b), re-applied (chain attestation pull/operator/nonce/CW-2/AT-3 + E90-1), 2026-12-24

Checked in `io/adapter.js`: `attestChain` only accepts `source: 'operator'` + `verdict: 'GO'`, engine-timestamped; `chain-check` only pull (`pullChainAttestation`, no-store), `#goFileIssue`: source chain-check, GO, age ≤ 60 s
(start)/≤ 30 s (follow-up) **on the engine's own clock**, `referenceSha === policy.chainReferenceSha`, start only `mode: 'full'` (CW-3), nonce unconsumed; `#takeAttestation` consumes the nonce and starts the follow-up (`setInterval` ≤ 5 s,
stops when no bound adapter is active); `chain-attestation-lost` → both adapters `stopAll` + error ✓; STOP/disarm → `clearChainAttestation` ✓. The requirement "> −35" is evaluated on the **regenerated** levels (`fin.levelDbfsRms`) ✓.
E90-1: `programPeak` = checked buffers (incl. preamble) + 1 dB, ≤ −3 dBFS; the gate trips above it ✓.

The worker's points:
1. **Operator consumption by the claimed level:** `claimedMaxLevel` reads the same provenance level as the regeneration (trims ≤ 0 → claimed ≥ real), so it can't happen that "claimed ≤ −35, real > −35 and the operator GO isn't consumed". Safe.
   Low **AT-5:** for robustness, **also** clear the operator GO in `#takeAttestation` when it's used (belt and braces, independent of the claim function).
2. **Follow-up stops without an active adapter:** both adapters bind `bindActivity` (`sim.js:580`, `webaudio.js:525`); the first tick always runs ✓. A hung main thread → gate dead-man ✓.
3. **Sync starts without `prepareChainAttestation()` → refused:** the safe side ✓.

**Test state (AD run):** unit 569/573 (3 todo, **1 fail**), sim 162/164 (2 todo, 0 fail). **The fail is safety-relevant:** `tests/unit/engine/watchdog.test.js:142` "sim: **+20 dB mid-run** … watchdog trips … run aborted" gives
`'ok' !== 'aborted'`, i.e. **the run completed despite +20 dB, and the watchdog didn't trip**. Isolated: 1 fail in 2 runs, then 3/3 green (load-dependent). Presumably a sim timing artifact (the CPU-time-bounded mic stream lags under load and the injection lands after the run's end,
or the capture flush from (b) changes the order), **but that has to be proven**: as long as the only evidence of "watchdog catches +20 dB mid-run" is flaky, it doesn't count.
**WD-FL-1 (high, test evidence):** worker-engine/QE analyse the cause; the test asserts deterministically (virtual time, injection relative to the **actual** program start/`playing` event, an assert that the injection landed **before** the program's end).
**Verdict step (b): code OK; sign-off only once WD-FL-1 is resolved** (no live run with an active (b) before then).
- **Joint ruling with the architect (2026-12-24): operator attestation per program (A), not per sequence (B).** AD agreed: (A) mirrors the agent rule exactly (every start > −35 needs a fresh full GO), (B) would let a fader
  raise in the middle of the sequence through, and the "60 s window" variant would be (B) in disguise. Additions: **OA-5** the confirmation dialog names **what** starts next (output/driver, target level, "above −35") and offers **no**
  "for the whole ladder"/"don't ask again" option (static: no such control/state); **OA-6** the pause falls into the **silence** between programs (the ladder has a hold/gap anyway); the dialog must not keep a program running or prolong a
  ramp; if the operator doesn't confirm, the sequence ends (no timeout-continue).
- **WD-FL-1 resolved (re-check 2026-12-24):** cause = a sim artefact (the program's "ended" came from a separate virtual-time timer, the watchdog ticks lagged under load and returned on `chain.finished` → the +20 dB step went unjudged); on hardware the gate
  is on the audio thread and doesn't lag. Fix `sim.js`: `chain.wdFrame` = how far the watchdog has judged; `'ended'` only once `wdFrame > endFrame − 128` (STOP/trip/close immediately as before) ✓. The test now asserts via the `'playing'` event
  that the step lies **inside** the program (≥ 41 s) ✓. AD under deliberate load: 3 parallel + 3 serial runs of the test **while** the full unit+sim run was going → 6/6 green; full run **unit 574/576 (2 todo, 0 fail), sim 162/164 (2 todo, 0 fail)**.
  **AT-5 resolved** (`#takeAttestation` clears the operator GO itself, `adapter.js:509`).
  **Step (b) signed off from the AD side** (attestation pull/operator/nonce/CW-2/CW-3/AT-3 + E90-1). Before the first live run with a cap > −35 the following still apply: set `chainReferenceSha` for the D-057 reference (an owner decision, D-028),
  the chain-tool watch mode (light, §46) during the session, SAFE-3 (tops HP confirmed in the armed topology), and the QE static checks AT-S1…S3/OA-1…OA-6.
- **WD-FL-1, the hardware analogue (orchestrator question, 2026-12-24):** on WebAudio the race **doesn't** exist in the sim form, because the watchdog doesn't run "behind" anything: it sits in the gate worklet on the audio thread and gets
  every mic quantum directly from the capture worklet (`watchdog-port`, per render quantum, no chunk batching on this path). **And the gate stays armed after `'ended'`:** `webaudio.js` sends **no** `stop`/`disarm` to the gate at the
  end of a program (only `stopAll` sends `stop`, only a governor disarm sends `disarm`), so the watchdog keeps judging the mic quanta covering the **last part** of the program (chain delay + output latency, with the REAPER FIR up to ≈ 0.5–0.6 s)
  **after** `'ended'`; a trip there latches the gate and disarms the governor as usual. **No unjudged gap.**
  "Judged but not reported as a trip for this run?": **measurements** wait for the end of the capture (post-roll ≥ max(1.5 s, latency + 0.5 s) > chain delay + 300 ms RMS window), and the `'error'` listener of `runMeasurement` is active until then → a trip in the post-roll **aborts** the run ✓. **Ladder:** a trip after the last step check
  disarms the governor → a new session token → the issued handle is **immediately stale** ✓. **Identify/level check** (without capture): `'ended'` can resolve before a trip that follows within ≤ ~0.6 s is reported; the trip is still raised as an
  `'error'` event, latches the gate, disarms the governor; only the **label** of that one program says "ended". Low (**WD-FL-2:** the UI marks a level check/Identify as "tripped after the end" if an `'error'` arrives within 1 s after `'ended'`).
  One limit, write it down: the next `arm` (e.g. the next ladder step after 0.5 s) **resets** the watchdog window; tail quanta of the previous program arriving after that are judged against the **new** expectation (per-quantum rules (a)/peak immediately, (b)/(c) after 300 ms
  of refill). Acceptable, because the gap between programs (≥ 0.5 s) is ≥ the typical chain delay; with the REAPER FIR at 0.5 s pre-delay it's tight; AE to judge whether the ladder gap should become `max(0.5 s, latency + 0.3 s)`.
- **BUG-063 close condition (≥ 20 consecutive passes, ≥ 5 under parallel load):** AD runs since the fix: 6 (3 of them parallel alongside a full suite run) + 20 (15 serial + **5 in parallel**) = **26/26 consecutive green, 8 under load** ✓ → **closed** from the AD side.

## 51. Preparation for the step (c) review: ladder early-stop overshoot on hardware (orchestrator heads-up, 2026-12-24)

Preliminary AD position (the code review follows once the package is there):
- **The 0.7 dB bound isn't a safety cap but a minimal-exposure bound** (CC20-3): the cap, mic limits and watchdog apply regardless. So the question isn't "is it dangerous" but "does the rule do what it says".
- **The orchestrator's estimate is right; on hardware the real worst case is above 0.7 dB.** The decision lags the played level by: chain latency (with the REAPER FIR pre-delay ≈ 0.5–0.6 s, E-70d ≈ 1.1 s total) + half the evaluation window (1 s window → 0.5 s)
  + up to one check interval (0.5 s) + capture/compute (≈ 0.1 s) → ≈ 1.6–2.2 s × 0.6 dB/s ≈ **1.0–1.3 dB**. "In real time ≈ 0.02 dB" only covers the compute part.
- **Demand ES-1:** (a) the decision is attributed to the level played **one measured latency earlier** (as E-70c already does for the slope); (b) when the target is reached the engine **lowers** the gain to that decision level (a decrease is allowed
  instantly/within 50 ms, E-70) and holds **it** as the confirmed level; the confirmed/held level is then exactly the needed one; (c) the bound becomes two-part: **held level ≤ decision level + 0.05 dB** (strict, tested) and **transient overshoot ≤
  0.6 dB/s × (latency + window/2 + interval) + 0.1 dB** (with the **measured** latency, tested in the sim with a configured latency incl. 0.5 s FIR).
- **The test mustn't be loosened to fit the sim:** a sim speed or "measured against the deciding window's level" is fine **only** if the test checks the held level against the decision level strictly (ES-1 c) and the transient bound against the latency formula. A general "+1.5 dB" is refused.
- **Chain-gain test bounds +2.7/+3.3 instead of +2.9/+3.1:** acceptable only **asymmetrically**: stopping **early** (+2.7) is harmless, stopping **late** must stay tight (≤ +3.1 dB) or be justified by the estimator variance with the latency formula analogous to ES-1; please write down the AE value.
- **The E-70d gap isn't tested** (masked by the 2 s ambient capture): the test measures the gap directly from the `'playing'` events (`endFrame` of program k → `startFrame` of program k+1) with an ambient capture that's deliberately shortened or moved, so the gap rule is checked by itself.

## 52. Step (c) review (D-056 cap −20, ES-1/HOLD-1, SAFE-2, chain-gain, E-70d), 2026-12-24

Checked: `safety-policy.js` strict `capDbfsRms: −20` ✓; `webaudio.js holdAt` (only during the running program, not on live-TF chunks, once only, **lowers only** via `holdFor`, `cancelAndHoldAtTime` (fallback `cancelScheduledValues`, which during an exp ramp falls back to the ramp start
value = quieter) + `setValueAtTime`, end fade-out stays scheduled on `g_i`; the gate gets `hold` with `expectAtS`); `ladder.js` (decision at the window centre − D, `early.hold = pb.holdAt(lv, { chainDelayS })`); `adapter.js #driverLimits` (SAFE-2).
The orchestrator's points:
1. **ES-1/HOLD-1:** decision at the window centre − D, held = decision ± 0.00, transient 0.80–0.82 dB < bound 1.17 dB at 0.6 s latency ✓; the QE test `d050-ramp-qe` checks **both** parts strictly (held ≤ decision + 0.05 = confirmed; transient ≤ 0.6·(D + L/2 + 0.5) + 0.1) ✓, no blanket loosening.
2. **Watchdog expectation drops only after D + 300 ms + 50 ms:** **acceptable.** Physically correct (the mic still hears the louder past; without the delay it trips falsely). For ≈ 1 s the watchdog is less sensitive by the overshoot (≈ 1 dB) relative to the new level, against a margin of +10 dB:
   negligible. The **gate peak** follows the hold immediately (wrong-graph cover), and the absolute mic limits apply unchanged. ✓
3. **`'held'` as its own event:** fine on the engine side. Low **HD-1:** `src/ui` doesn't evaluate `'held'` (grep: no hit in `services/audio.js`/`ladder.js`), so after a hold the band shows the **pre-hold** level (≈ 1 dB too high): conservative, but against BUG-047
   ("show what's playing"). The UI should take over `levelDbfs` from `'held'`.
4. **QE reformulations:** WD-1 "a lower trim plays, a higher one is refused" (quieter = safe) ✓; RA-7 test on the power sum (= spec E-70a) ✓; early stop at sim speed 5 **with** the strict two-part bound ✓. Accepted.
5. **Chain-gain asymmetric** (stop at > +3.1, pass at +2.7) ✓ (matches §51). Noisy-room: coherent basis, energy fallback without a coherent reference "can only read louder" (noise adds energy → false stop) ✓. Low note: with **non-stationary** noise the ambient median
   (subtracted) can be higher than the noise during the measurement → under-read; a second line behind the attestation, acceptable.
6. **E-70d test only a lower bound in the sim:** acceptable as long as the hardware T4-W/live check measures the actual gap (live report: gap per program from the `'playing'` events).
7. **SAFE-2:** `L_max = 10·log10(Pe_max/4 · Z_min) − chain gain`, chain gain **only from the consumed chain-check GO**, unconfirmed values don't count (warning), only ever lowers ✓; tops −15.1 dBFS > cap −20 → doesn't bind under strict ✓. Cap −20 attack tests in
   `safety-attacks`/`e90-qe` ✓.
8. **WebAudio hold only checked statically:** **a condition** (see below), because the hold changes running AudioParam automation.

**Tests (AD run):** sim **172/172**, unit 599/602 (2 todo, **1 fail**): `tests/unit/engine/hold.test.js:126` "HOLD-1: a ladder ≤ −35 under a test policy works with the hold too" (`null undefined`: under load no hold took place) fails in the full run, isolated 3/3 green → **a flake (HD-2, medium)**; functionally the
ladder then rises up to the planned level (≤ cap) instead of stopping early, not a safety gap, but per BUG-063 rules it has to be fixed before closing.

**Verdict: step (c) is OK in design and code.** **Sign-off for a live run above −35 only with:** (1) HD-2 fixed (≥ 20 consecutive passes, ≥ 5 under parallel load); (2) **T4-W browser check of the WebAudio hold** (real adapter → tap: hold lowers within ≤ 1 quantum, the end fade-out stays in place, no
rise afterwards, the gate peak follows); (3) `chainReferenceSha` set for the D-057 reference (owner); (4) chain-tool watch mode during the session; (5) SAFE-3 (tops HP 100 Hz confirmed in the armed topology); (6) HD-1 desirable (not blocking).

## 53. MAX_PREAMBLE_S 60 s → derived limit (orchestrator + worker-engine, 2026-12-24); close of HD-2/BUG-066

**What do the 60 s protect?** Code (`adapter.js:50`): `MAX_PREAMBLE_S = 60` "on top of the program's own ≤ 120 s". So the limit effectively bounds the **scheduled stop to ≤ 120 + 60 = 180 s ahead** for ladder/measurement programs (live TF: total ≤ 120 s, CC-4, unchanged).
- **CW-2** (attestation follow-up): runs for the entire program regardless of length → not affected.
- **STOP latency:** `rampDown` on the master is instant regardless of program length → not affected.
- **Hang safety:** primarily the gate dead-man (≤ 200 ms + 50 ms fade); the pre-scheduled stop is the third line. That line becomes 16 s later with a derived limit (≈ 76 s), not a real loss.
- **Minimal exposure:** the preamble is unanalysed sound; but it's **exactly** the ramp the rate (0.6 dB/s) and the floor (RA-7) dictate. A higher limit doesn't change level or rate, only allows the ramp that's needed anyway.

**AD verdict: a derived limit is OK; splitting the joint step brings no safety gain** (same exposure, plus additional seams/RA-3 complexity), so not preferred. Conditions:
- **PR-1** derived **from the policy constants only**: `cap`, `RAMP_FLOOR_DBFS`, `n = policy.channels.length` (strict: **3**, **not** 16), the rate, the maximum pre-hold, the fade; computed once per policy (frozen), never from caller data. At −20 / 3 ch that's ≈ 60.1 s + margin.
- **PR-2** keep a **hard total bound** explicitly: program + preamble ≤ `MAX_TOTAL_S` (e.g. 180 s), refused otherwise (`duration`); documented as an invariant in the code comment ("the scheduled stop is ≤ 180 s ahead; primary hang protection = the gate dead-man").
- **PR-3** test: −20 joint ramp with 3 channels passes; an artificial plan with more channels than the policy allows → refused before the preamble calculation; total > 180 s → `duration`.

**HD-2/BUG-066 close:** worker-engine 21/21 (15 isolated, 6 under load) + 3 loaded tiers without a timeout; **AD in addition 5/5 in parallel** (`hold.test.js` "HOLD-1: a ladder ≤ −35 …"). The one earlier 15-min timeout attributed to orphan processes before the group-kill fix: accepted, **provided** the group-kill fix is in the runner and the cause is recorded in `defects.md`. → **HD-2/BUG-066 closed** from the AD side.
- **§52 condition (2) met (T4-W WebAudio hold, QE, checked 2026-12-24):** `tests/browser/hold_offline.html` runs the **production functions** from `src/engine/io/webaudio-chunk.js` (`scheduleChunkAutomation`/`applyHold`/`holdMessage`,
  the same module that `webaudio.js:25` imports) plus the real gate worklet in an `OfflineAudioContext`; guards forbid `AudioContext`/`getUserMedia`/`enumerateDevices`/`selectAudioOutput`/`setSinkId`, headless `--mute-audio`. Result 22/22,
  with and without the envelope stage: a drop within one quantum and a constant hold (±0.0000 dB), no rise; the fade-out at the original frame to 0 at the end, `src.stop` untouched; the gate peak limit drops with the hold; the watchdog expectation by
  the hold step after hold + D + 350 ms, no trip ✓. Runner `tests/e2e/hold_offline.py` in the e2e tier.
  **Status of the §52 conditions:** (1) HD-2 ✓ closed (§53), (2) ✓, open: (3) `chainReferenceSha` for D-057 (owner), (4) chain watch mode during the session (procedural), (5) SAFE-3 tops HP confirmed in the armed topology (preflight), HD-1 desirable;
  PR-1…PR-3 (derived preamble limit) before a ladder at −20 with 3 channels.
- **PR-1…PR-3 as built (worker-engine, checked 2026-12-24):** `maxPreambleS(policy) = (cap − RAMP_FLOOR + 10·log10 n_policy)/0.6 + MAX_PRE_HOLD_S + FADE_S`, `n = policy.channels.length` (strict 3), computed once per policy object
  (WeakMap cache), never from caller data → strict (−20 + 50 + 4.77)/0.6 + 5 + 0.05 = **63.0 s** ✓ (PR-1); `MAX_TOTAL_S = 180` with the pure `totalDurationIssue`, applied in `#withRamp` before the buffers are built, plus an invariant comment ✓ (PR-2);
  tests per the orchestrator (3-ch −20 joint ramp 60.0 s passes, a 4th channel → `channel-not-allowed` first, > 180 s directly, n from a 7-ch test policy) ✓ (PR-3). The live-TF rule (total ≤ 120 s, CC-4) is kept in addition ✓. **Resolved.**

## 54. Import and protection confirmations (orchestrator question, worker-ui Routing check, 2026-12-24)

**AD ruling: confirmations are a person's statement about a physical rig on this machine; a file can't carry them.** An imported session may come from another rig or be hand-edited.
- **IC-1 Import clears every confirmation:** `protectionConfirmed` (protection HP incl. tweeter limit), `peMaxConfirmed` (SAFE-2 `peMaxW`/`zMinOhm`), and the per-output acoustic/rig references used for `chain-gain-changed`.
  The **values** stay as **pre-filled proposals** (the user confirms or corrects them), and the protection floor `outProtection` (RT-3b) stays, because it can only make things safer. This matches the shipped tooltip (ux-spec v1.44); the code has to follow it.
- **IC-2 Binding instead of a bare flag:** a confirmation is stored as `{ confirmedAt, deviceKey }` (output/input device of this machine). It's valid only when `deviceKey` matches the current arming; the **governor** checks that at `arm`/`setTopology`
  (otherwise `protection-unconfirmed`, as for missing confirmations, so the engine is the authority, not just the UI). Import removes the binding (IC-1); a device change also invalidates it.
- **IC-3 Older local sessions** (confirmations without a binding, from before IC-2): count as **unconfirmed once** (re-confirm on the first arming, then bound). A one-off bit of friction, no grey zone.
- Consequence: SAFE-2 without a confirmation means "only the cap applies" (no driver limit), not a loosening beyond the cap; protection HP without a confirmation → no sound on that output (as today). Both fail-safe.
- **IC-2 format per the architect (2026-12-24): output-bound instead of the full device key, plus the confirmed value recorded.** **AD: OK** (the speakers/amplifier sit behind the output; a mic swap doesn't change them; the value binding is a tightening).
  Condition **IC-4:** the `outputKey` contains **the output `deviceId` (not just the label) + the label + the output channel `out` + the driver id**: the label alone ("BlackHole 16ch") is identical on every machine, and only the `deviceId` (random per origin/profile in Chrome) separates
  "this machine/this interface". The recorded value covers **all** confirmed fields (protection HP; for SAFE-2 `peMaxW` **and** `zMinOhm`). Re-confirm if the deviceId changes (a cleared browser profile, a new interface).
- **IC-1…IC-4 implemented (code review 2026-12-24):** `src/contracts/session.js`: `confirmationOutputKey` = JSON `[deviceId, label, out, driverId]`, weak IDs (`''`/`default`/`communications`, surrounding whitespace) and missing labels → `null` (never
  confirmable) ✓ IC-4; `bindConfirmation` throws `confirmation-weak-output` ✓; `confirmationValid` exact (exactly 3 keys, ISO date not in the future + 5 s, `outputKey` exact, `value` exact via `Object.is`, NaN/∞/strings never)
  ✓; `driverConfirmed` for protection `{protectionHpHz}` and power `{peMaxW, zMinOhm}` ✓; a legacy `true` counts as unconfirmed ✓ IC-3; one shared function for the governor and the UI ✓. UI: **exactly one** `bindConfirmation` site
  (`speakers.js:577` StimConfirm) ✓; import sets `peMaxConfirmed=false` and strips the bindings/ladder acoustic reference ✓ IC-1. AD run: `ic2-qe` + `qe-ic2-static` **8/8** ✓.
  Notes: (a) **"imported" as the stated reason for re-confirming is missing:** acceptable for now; safety-equivalent (fail-safe "not confirmed"), it's only the explanation (UX nicety, low); (b) there is **no UI binding site for the power data (SAFE-2)**, so
  `peMaxConfirmed` can never become valid and only the cap applies: fail-safe; a functional gap for later (low). **IC-1…IC-4: OK.**

## 55. E-90 v1.64: SAFE-2 below −35 via an estimated chain gain (AE), review 2026-12-24

The rule: at `arm()` the chain gain per output is estimated as **max(the stored owner-rig value, the last chain-check value of this session)**; estimated L_max < −50 → refuse the driver; otherwise programs ≤ −35 for that driver ≤ the estimated L_max; above −35 the attested value decides; without an estimate only the cap.

- **"Max of the two" is the right, conservative choice:** L_max = 10·log10(Pe_max/4·Z_min) − gain, so a **higher** gain gives a **lower** L_max; taking the larger gain gives the strictest limit ✓. Conditions: **SG-1** the stored value must come **only** from the engine-held/owner-approved
  reference (D-028/`chainReferenceSha` state), never from an editable session field; the session value only from **consumed** chain-check GO files (§44/§50).
- **Gap: the estimate can be stale downwards.** If a fader has been raised since the reference, the real gain is **higher** than both values → L_max too high → below −35 nothing catches it, because no attestation applies there. **SG-2:** for outputs where SAFE-2 **binds**
  (estimated L_max < cap), the attestation threshold applies **per output**: `attestationAbove(out) = min(−35, L_max,est(out) − 6 dB)`, so a fresh chain-check GO is needed **before** the driver gets near its limit. For agents that's the harness watch anyway; for the owner tops (L_max ≈ −15) it changes nothing.
- **"No estimate → cap only":** **acceptable only for supervised human use** (the later product, with the D-050 ramp as reaction time and the operator who knows the amplifier). **SG-3:** under the strict/automation profile, a driver with **confirmed** Pe_max/Z_min **and no** gain estimate → refuse
  (`driver-limit-unknown-gain`). That's moot for the owner rig (the stored value exists) and fail-closed for anything else. Unconfirmed power data stays "only the cap" (as before).
- **AE questions on §55 (2026-12-24):** (a) **outputKey as the identity for reusing the gain:** OK. The chain gain physically belongs to the **output channel**; the driver id in the key makes it **stricter** (a different driver on the same out loses the estimate → under strict SG-3 refusal),
  never looser. Addition **SG-4:** reuse a GO's gain only if its `referenceSha` equals the current `chainReferenceSha` (a new reference → old gains invalid). (b) **The larger value, always the right direction?** Yes, **for SAFE-2**: a higher gain
  only ever lowers L_max (at worst a false refusal); there's no case in which "max" allows more. Important: this rule must **not** be reused for checks where a higher assumed gain makes them **less** sensitive (e.g. an expectation from the
  chain gain); there the respective minimum applies. The open conditions SG-1…SG-3 (§55) stand.
- **SG follow-ups (orchestrator/worker-engine, 2026-12-24):**
  1. **Deadlock (SG-1 vs SG-3):** agreed. A GO counts as a **gain source** as soon as the governor has read and **validated** it (fresh ≤ 60 s, `mode: 'full'`, current `referenceSha`, nonce not yet consumed). Consumption is the single use of
     **start authorisation**, not a criterion of the gain value being true. The start rules stay unchanged. Condition: for the **arm-time** decision such a validated GO only applies while it is fresh; once consumed it becomes the session gain (SG-4: only with the current `referenceSha`).
  2. **SG-3 lockout vs supervised use:** the engine can't tell a human from an agent; the at-rig opt-out (ramp) and the operator attestation (chain state, **no number**) aren't gain sources, so don't overload them. **AD ruling:** a third, **confirmed**
     estimate source: **`chainGainDb` per output entered by the user**, bound like IC-2/IC-4 (`outputKey` + value, never from an import, a single UI site, agent-forbidden like at-rig/operator: static check + CLAUDE.md). With it, SAFE-2 works for every rig without a stored
     reference; without it, the clear UI text applies: "Power data needs a known chain gain: enter the gain between einmessen and the amplifier output, or remove the power data (then only the general cap applies)." The voluntary step isn't punished, it just needs its second number.
  3. **QE correction confirmed:** a disarm/re-arm must **not** clear the below-floor refusal or the session gain (otherwise it's an escape). Both are facts about the rig within the session; they change only through a new validated GO (a recomputation), a reference change
     (`chainReferenceSha`) or a change of the `outputKey` (device/output/driver).
- **Architect SG-1 ruling (architecture §3.1 "Trusted chain gain", 2026-12-24):** the trusted per-output gain is **only** the policy constant `chainReferenceGainDbByOut` (changed together with `chainReferenceSha`, under AD review); a GO is a pure
  identity check (diff = 0 ⇒ chain = reference ⇒ gain = reference); a GO's harness-computed gain is only a cross-check (above the reference ⇒ NO-GO); while the constant is `null` SG-3 refuses. **AD: agreed, stricter than my follow-up (1)**,
  and it removes the deadlock cleanly (the constant is a prerequisite, not a workaround). My (2) (a user-entered, confirmed `chainGainDb`) remains the later path for rigs **without** an owner reference (product, D-033 "later"), not for the strict profile today.
  **Nuance SG-5:** the constant contains not only the REAPER part (which the snapshot checks) but also **DAC + amplifier** (rig facts from mugge, "never measured, confidence LOW"). An amplifier knob turned up is **not** seen by the REAPER check; for SAFE-2 the only
  guard against that is the acoustic `chain-gain-changed` (+3 dB) in the ladder. Write down in the constant's comment which parts it contains and that the amplifier knob is only covered acoustically; the owner confirms "amplifier knob unchanged since the reference" as part of D-028.
- **One SAFE-2 rule (architect proposal, 2026-12-24): sources (a) the policy constant `chainReferenceGainDbByOut`, (b) the gain of the validated GO of this start/follow-up (NO-GO if > (a)), (c) the operator-entered, IC-bound `chainGainDb`; `gain_used = MAX` over the available sources,
  L_max = min(cap, f(gain_used)) recomputed at every start/follow-up, no reset-able state; with no source, SG-3 refuses.** **AD: agreed.** MAX is the most conservative; with (a) present a lower (b)/(c) can't loosen anything; "recompute instead of state" makes (3) hold by construction.
  Two corrections: **SG-6** the UI text with no source must not say "to allow levels **above −35**": under SG-3 the driver is refused **entirely** (that was precisely the gap below −35), so: "Enter the chain gain for output N, or remove the power data, before this driver can play."
  **SG-7** (c) without (a) is a human statement that could also be **too low**; that's acceptable (supervised use, the cap −20 still applies, and the acoustic `chain-gain-changed` needs an acoustic reference, so without one it isn't evaluable), but the UI shows the source "your entry" visibly
  on every start; SG-5 (the amplifier knob only covered acoustically) applies to (a) and (b).
- **Final (architect, 2026-12-24):** messages crossed; the **constant-only** ruling (the trusted gain only `chainReferenceGainDbByOut`, a GO only an identity check/cross-check, a user-entered gain later in the product, SG-5 comment + the owner's
  confirmation "amplifier knob unchanged" in D-028) is final in architecture §3.1; the three-source proposal is withdrawn, and my agreement to it is void. **SG-6 still applies** (UI text without a source: the driver is refused
  **entirely**, not just "above −35"); SG-7 is moot without (c).
- **Definitive (checked in architecture §3.1 lines 250–269, 2026-12-24):** after crossing messages, the **three-source rule** is final: (a) the policy constant `chainReferenceGainDbByOut`, (b) the validated GO of this start/follow-up (NO-GO if > (a)), (c) the IC-bound
  operator `chainGainDb`; `gain_used = MAX`, L_max = min(cap, f(gain_used)) recomputed at every start; no source → SG-3 refuses the driver entirely; SG-6 UI text and SG-7 ("your entry" at every start) included; SG-5 for (a)/(b). The previous entry ("constant-only final")
  is **superseded** by this. AD: consistent with my last agreement; no further exchange.
- **FINAL v1 (team-lead decision, architecture §3.1, frozen, 2026-12-24):** **constant-only.** The trusted gain only `chainReferenceGainDbByOut`; a GO's gain only a cross-check (higher ⇒ NO-GO); the operator gain is a later product path; L_max = min(cap, f(constant)),
  recomputed per start/follow-up, no reset by re-arm; constant `null` + confirmed power data ⇒ the driver is refused at **every** level (SG-6). Supersedes both previous entries. AD: agreed (it was my first answer); no further exchange.

## 56. Review `tests/live/chain_gain.py` + chain gain in `chain_snapshot.py` (SAFE-2 `chainReferenceGainDbByOut`, QE, 2026-12-24)

Checked: a pure function (no I/O), every unknown → `CantCompute` (= "no gain" → SG-3 refuses the driver: fail-closed) ✓; upper bounds in-phase sum, pre-fader sends of muted tracks count, arm/monitor/solo ignored (input passes), max over the
USBStreamer channels ✓ (all conservative); FX: chain bypassed/disabled/offline = 0 dB, enabled only with an owner-approved bound, otherwise `CantCompute` ✓; GO gain computed from the **reference** (GO = identical) ✓; `--gain` offline ✓; selftest (AD run) ✓.

**The proposed READ_ONLY additions** `GetNumAudioInputs`, `GetNumAudioOutputs`, `GetInputChannelName`, `GetOutputChannelName`: pure getters of the audio device configuration with no side effects, matching the Get* rule → **approved** (a change to the whitelist, so documented here as the D-020 review).
If the channel names of the aggregate device don't match the patterns (`BlackHole…ch…N`, `USBStreamer…N`) → `CantCompute` (fail-closed) ✓.

The QE's points:
1. **AUXRECV order:** REAPER writes the AUXRECV lines in receive order; a count mismatch → `CantCompute` ✓. OK.
2. **Upper bounds:** in-phase sum/mono +6.02/pre-fader sends of muted tracks/solo ignored: OK. **But GN-1 (medium): +3.01 dB isn't an upper bound for every REAPER pan law.** The project pan law (and per-track pan modes) can be configured so that a hard-panned
   signal gets **more** than +3 dB (compensated laws up to +6 dB); the snapshot doesn't read the project pan law (and `GetSetProjectInfo` contains "Set", so it isn't allowed). Demand: off-centre pan **+6.02 dB** as the upper bound (or `CantCompute` when pan ≠ centre).
3. **New fields → the archived reference can never GO again:** intended; the D-057 reference contains them ✓.
4. **`approvedFxBoundsDb` per (track index, fx index, exact name):** the trust path holds, because the reference file is pinned via `chainReferenceSha` (code) and the computed constant `chainReferenceGainDbByOut` is a code change too; editing the file → a different sha → no GO.
   Condition: the AD review of the constant lists the `approvedFxBoundsDb` entries used, with the owner's statement.

**Unmodelled gain stages (must fix before the D-057 constant):**
- **GN-2 (high) Input (record) FX of the tracks are missing.** `t["fx"]` reads only the normal FX chain; `TrackFX_GetRecCount` (input FX, index `0x1000000 + i`) is only read for the **master** (= monitoring FX). With record monitoring on (`I_RECMON`), BlackHole's input runs through the
  track's **input FX**, e.g. a compressor/limiter with make-up gain. That's an unmodelled gain stage → the computed gain is too low → L_max too high. Demand: read input FX per track (`TrackFX_GetRecCount`/`GetEnabled`/`GetOffline`/name, already on the whitelist) and include them in `_fx_db` like normal FX
  (enabled → approved bound, otherwise `CantCompute`).
- **GN-3 (medium) Volume/trim envelopes.** An active volume/trim envelope (`<VOLENV2`/`<VOLENV` with `ACT 1` in the already-read chunk) scales the fader (trim mode: up to +6 dB above it); the gain module doesn't see it. Demand: an active volume/trim envelope on a track on a path → `CantCompute`
  (parse from the chunk, no new API names).
- **SAFE-2 constant-only, code review (2026-12-24):** `STRICT_POLICY.chainReferenceGainDbByOut: null` the only trusted source ✓ (SG-1/§3.1 FINAL); `#driverLimitFor` **stateless** from the policy constant + IC-bound `driverConfirmed(d, 'power', identity)`
  (none / unconfirmed → cap + warning / unknown-gain → refused at **every** level (SG-6) / limit = 10·log10(Pe_max/4·Z_min) − ref) ✓; `#driverLimits` in **both** check paths (`adapter.js:745` preview, `:868` periodic) → no state for re-arm (SG-3 follow-up (3)) ✓;
  GO `chainGainDbByOut` only a cross-check in `#goFileIssue` (implausible or > the reference → NO-GO, `adapter.js:550–556`), `#driverLimits` ignores the GO (`void att`) ✓; `driver-limit-below-floor` before any sound ✓. **BUG-070 (the floor refusal doesn't stick) is resolved by construction**,
  because the limit no longer depends on a GO gain held per session; the QE suite `safe2-v163-qe` incl. the formerly parked last test **7/7** in the AD run ✓. Note: under strict today (constant `null`), **every** driver with confirmed power data is unplayable until the D-057 constant is set (intended, a prerequisite).
  The constant has to be computed with the GN-1…GN-3 fixes (§56). **SAFE-2: OK.**
- **Addendum (QE, 2026-12-24): the 4 channel-name getters in READ_ONLY + the GO condition "diagonal routing".** **Getters: OK** (as approved above; selftest: 24 names allowed, 13 refused ✓) → they may be committed. **GN-1…GN-3 fixed**: pan +6.02 dB
  (`chain_gain.py:27`), input FX per track `recFx` (`chain_snapshot.py:157/187`, also in light), active VOL/PAN/WIDTH envelopes → `CantCompute` (`chain_gain.py:348ff`) ✓.
  **REAPER encodings checked** (against the ReaScript documentation of `GetSetTrackSendInfo`/`GetMediaTrackInfo_Value`): `I_SRCCHAN` −1 = none, low 10 bits offset, `>>10` channel count code (0 stereo, 1 mono, others multichannel → `CantCompute`) ✓; `I_DSTCHAN` low 10 bits
  index, `&1024` mix to mono ✓; `I_RECINPUT` < 0 none, `&4096` MIDI, low 10 bits channel, `&1024` stereo pair, other flags (`&512` ReaRoute/loopback, `&2048` multichannel) → `CantCompute` ✓. Mono input on a stereo track on both channels, mono source → stereo
  destination on both: matches REAPER behaviour ✓.
  **Untraceable → always NO-GO:** `routing_issue` turns every `CantCompute` into `chain-routing-unknown` → NO-GO (both on `--gain` and before the attestation) ✓. **"Exactly one" counts every hardware output** (`reach` over all REAPER output indices, not just USBStreamer) ✓, which is the
  conservative and correct choice (a path to the headphone/monitor output also counts as a second output).
  **RD-1 (medium) The light check doesn't see routing changes.** The diagonal check runs (correctly) on the reference, and the GO says "identical to the reference". But in watch mode (light) only `D_VOL`/`B_MUTE` of the sends are compared, **not** `I_SRCCHAN`/`I_DSTCHAN`/`I_SENDMODE`,
  `I_RECINPUT`, `B_MAINSEND`/`C_MAINSEND_OFFS`/`C_MAINSEND_NCH`. A **re-routing** during the session (e.g. Sub hw out moved from USB ch 3 to ch 1, onto the tops) stays a light GO until the next full check. Demand: add these routing fields to `LIGHT_TRACK`/`LIGHT_SEND` (the same
  getters that are already called per send/track, so negligible cost).
- **GN-1…GN-3 confirmed by the QE (py 198):** GN-2 input FX also apply to pre-FX sends of the record-input track, and their bounds count only per `(track, 0x1000000+i, name)` (a normal-chain bound doesn't cover them, tested) ✓; GN-3 also on the master ✓. **Closed.**
  Open from §56: **RD-1** (routing fields in the light set), already with the QE.

## §57 NO-GO reason file instead of deleting chain-go.json (team-lead request, 2026-12-24)
**OK, under conditions NG-1…NG-6.** The engine side has already been checked. `#goFileIssue` refuses anything with `verdict !== 'GO'`, both at start and in the CW-2 follow-up, so a NO-GO file stops a running program at the next poll (≤ 5 s). Before, that took until the file counted as missing. `goReasons` passes only `^[a-z0-9-]{1,64}$`, so REAPER strings can't be injected.
- **NG-1 (writer, critical if violated):** the same single writer, `chain_snapshot.py`, uses the same tmp + `os.replace` path. **Fail closed:** if the NO-GO write raises, `clear_go()` runs, so a previous GO can never survive a failed NO-GO write. This covers every NO-GO exit (exit 1 *and* exit 2 read errors, not stopped, routing issue, watch exceptions).
- **NG-2 (shape):** a NO-GO file carries only `{source, verdict:'NO-GO', reasons:[…≥1], takenAt}`. It has **no** `nonce`, `referenceSha`, `mode` or `chainGainDbByOut`, so nothing GO-shaped exists in it even if a future engine refactor loosens the check.
- **NG-3 (closed list):** the codes live as one constant in `chain_snapshot.py`, and a selftest fails on any code outside it. The UI maps unknown or empty codes to a generic "chain check failed (unknown reason)" text, which is still NO-GO.
- **NG-4 (staleness):** every check overwrites, as the GO path already does. The UI shows the NO-GO with its takenAt age ("last check HH:MM:SS"), so an old reason isn't read as current. Watch stop: delete or a NO-GO `watch-stopped`, either is fine.
- **NG-5 (tests, test-plan 9c updated):**
  - (i) each NO-GO path writes the file with the right code;
  - (ii) a GO followed by a NO-GO with a simulated write failure leaves no GO file;
  - (iii) the engine refuses to start on a NO-GO file and stops in the follow-up;
  - (iv) a NO-GO file with GO-shaped extra fields is still refused;
  - (v) an unknown code shows the generic text.
- **NG-6:** OA-4 / AT-S3 still hold: one writer only, and the engine and UI never write.

## §58 RD-1 re-review (QE fix, py 199)
- **RD-1 closed.** The light set now has I_RECINPUT, B_MAINSEND, C_MAINSEND_OFFS/NCH, I_FOLDERDEPTH, D_PAN, D_DUALPANL/R and I_NCHAN, plus I_SRCCHAN, I_DSTCHAN and I_SENDMODE on sends. `light_view` projects exactly these sets (selftest l.352–355). Hardware outs are covered as ROUTE_CATS category 1.
- **RD-2 (medium, blocks the first watch session above −35):** the light set lacks **I_RECARM / I_RECMON**, which the full set reads (l.143). Input monitoring is a signal path. If a second track with the BlackHole input is armed and monitored mid-session, the einmessen signal reaches the outputs twice, about +6 dB coherent, and the light check stays GO. I_RECINPUT alone doesn't catch this, because that input may already be set and unchanged. The selftest fixture even sets `I_RECMON: 1`, and `light_view` drops it. Fix: add both to LIGHT_TRACK (2 getters per track).
- **RD-3 (low):** **I_PANMODE** (pan law) changes the level by up to a few dB on panned or stereo tracks. It is cheap, so add it too. I_SOLO and B_PHASE on sends can only lower the level or cancel, so they stay out.
- Light-check time: the QE measures it at the next live session against the ≤ 20 s spacing (was ≈ 4.3 s). Accepted.

## §59 RD-2/RD-3 and §57 NO-GO file re-review (QE, py tier PASS, re-run by the AD via tests/run.js)
- **RD-2/RD-3 closed:** LIGHT_TRACK now has I_RECARM, I_RECMON and I_PANMODE. Receives are reduced to D_VOL/B_MUTE, with the routing fields read once on the sending side. That is sound, because every receive is some track's send and all tracks are enumerated.
- **§57 closed for the harness side:**
  - `write_nogo` uses tmp + `os.replace`. On any exception it runs `clear_go()` and removes the tmp file (NG-1).
  - The file shape is exactly `{source, verdict, reasons, takenAt}` (NG-2).
  - The NOGO_CODES are a closed list, and the selftest matches them against the engine's `CHAIN_NOGO_CODES` (NG-3).
  - Each check runs `clear_go()` and then writes (NG-4). Watch stop writes `watch-stopped`.
- **RD-4 (medium, blocks the first watch session above −35):** the light check reads the **master** only as D_VOL plus monitor FX. `chain_gain` itself models a path through master FX → master fader → master HW outs (chain_gain.py l.11). Three changes are missed:
  - a master FX enabled mid-session (`TrackFX_GetEnabled` on the master's normal chain);
  - master I_FXEN;
  - a master HW out added or re-routed, for example onto USBStreamer 1 next to the direct track HW outs (doubled signal, or the Sub routed onto the tops).
  This is the same class as RD-1/RD-2. Fix: read the master in the light check with `light_track(r, m)`, which gives its FX enable/offline, I_FXEN, routing and hwout. Track-only keys like I_RECINPUT that the master lacks are either skipped or read as-is. One "track's worth" of extra round trips. Then re-check the timing against the 30 s budget: 12 + light + 5; light was 9.3 s.
- Timing margin note: 26.3 s of 30 s. If it is exceeded, the program stops (the CW-2 stale rule), so this costs availability, not safety. Accepted.
- **Margin (team-lead question):** a late file costs availability only, because the 30 s stale rule makes the engine stop. The real margin is about 2.7 s: takenAt is stamped at the start of the check and truncated to whole seconds. After RD-4, re-measure the light time over a whole session (max/p95). If the max + 18 s exceeds 27 s, set WATCH_MAX_S to 10. A shorter interval needs no AD sign-off.
- **RD-4 closed (QE, py 204; the AD re-ran py + static, both PASS):**
  - the light check reads the master with `light_track(r, m, master=True)`: LIGHT_TRACK fields, FX enabled/offline, monitor FX instead of input FX, and the routing including the master HW outs with the route fields;
  - `light_view` projects the reference's master the same way. The full snapshot reads the same keys for the master, so the reference has them;
  - there is a test for each of the three cases.
  - Re-timed light check: 9.8 s → 12 + 9.8 + 5 + 1 (takenAt truncation) = 27.8 s < 30. That is tight. It costs availability only, so WATCH_MAX_S 12 holds. Measure max/p95 over the first live session, and go to 10 if the max exceeds about 11 s.
  **The light check has no open AD findings left.**

## §60 What still blocks the first watch session above −35 (team-lead question, 2026-12-24)
RD-4 is verified (above). WATCH_MAX_S 10 is fine: 10 + 9.8 + 5 + 1 = 25.8 s.
Blockers. All of them fail safe (no GO, no sound), but each one stops the session:
- **WS-1 (QE, high):** `REFERENCE = tests/live/reference/chain_reference.json` (chain_snapshot.py l.29) **does not exist**. Only `chain_reference.2026-12-22.json` does, and its sha256 `c1bb9cca…` matches `chainReferenceSha`. Every check ends in `no-reference`. A rename keeps the bytes, so the sha still holds, but the owner should see that the file the GO binds to is the one she approved.
- **WS-2 (QE plus owner, high):**
  - **The cause:** the approved 2026-12-22 reference predates the current snapshot code. In every entry (master and tracks) it lacks `I_FOLDERDEPTH`, and the tracks have no `recFx`.
  - **Light check:** `light_view` does `t[k]` for k in LIGHT_TRACK, so it hits a KeyError on I_FOLDERDEPTH, which ends in chain-unreadable at best.
  - **Full check:** the current snapshot gains keys the reference lacks, so it is NO-GO, unless diff ignores added keys. If it does ignore them, that is itself a finding: new fields would never be compared.
  - **Why the tests missed it:** the py tests use synthetic fixtures and never the real reference. **Required:** a py test that loads the real reference file and runs `light_view` plus the full diff against a snapshot of the same state shaped like the current code.
  - **Re-taking the reference:**
    - it gives a new sha, so it needs the owner's approval (D-028) and an AD review;
    - `chainReferenceSha` must be updated together with `chainReferenceGainDbByOut`, as a pair.
- **WS-3 (owner + AE/QE + AD, high):** `chainReferenceGainDbByOut: null`. Once the tops' power data is confirmed, SG-6 refuses every program at every level. So the constant must be computed with chain_gain (GN-1…3) from the new reference, with the approvedFxBoundsDb entries used listed, and with the owner's "amp knob unchanged". The current reference has **no approvedFxBoundsDb** (None), so any FX with gain on the path → CantCompute → no constant.
- **WS-4 (worker-ui, high):** SAFE-3 / BUG-060 is still listed as open in defects.md: there is no protectionHpHz confirm control for full-range ways. The preflight needs ≥ 100 Hz confirmed on outputs 1/2.
- **WS-5 (QE, medium):** I found the static checks OA-1/OA-2/OA-4 (qe-strictramp-static.test.js l.170 ff.), but no **AT-S1…S3** checks in tests/unit. Please confirm where they are, or add them.
- The usual live preconditions still apply: preflight §17, the owner present and warned, watch running before arm, strictRamp.
- **§60 update (team-lead):**
  - WS-1/WS-2 are expected: the old reference was renamed when the D-057 snapshot was refused because REAPER was playing, and a new reference is taken at the owner's next session. The real-file test and the missing-key rule have been sent to the QE.
  - WS-3 is a D-057 session item: the constant, plus the owner's FX-bound decision for the Main Mix ReaEQ.
  - **WS-4 is stale:** BUG-060 was implemented in 3e2100a (a protection HP for every way); the PM is correcting defects.md.
  - WS-5 is with the QE.
- **§60 re-review (QE; the AD re-ran py + static, both PASS):**
  - **WS-1 closed:** the GO binds only to chain_reference.json, and the pair test (sha + gain constant from the same file, to 0.01 dB) is in test-plan 9g.
  - **WS-2 closed:** `diff` uses a MISSING sentinel over the union of keys, and differing list lengths count as a difference; the old-shape reference gives NO-GO on both the full and light paths; there is a real-reference test, which skips until D-057.
  - **WS-5 closed:** the AT-S1…S3 mapping is accepted. The deviation (`attestChain` in engine unit/sim tests only with the reviewed `qe-allow-operator-attest` pragma, never in e2e/live/browser/lib) **matches §49 OA-3: OK.**
- **WS-6 (high, blocks D-057 functionally; fails safe):** a side effect of the MISSING fix. `approvedFxBoundsDb` is a top-level key that is written by hand into the reference only, never by `snapshot()`, and it is not in META. So every full check against a reference with owner-approved FX bounds reports `approvedFxBoundsDb: […] → <missing>`, which means NO-GO forever, exactly once the D-057 Main Mix ReaEQ bound is recorded. I reproduced it in a one-line diff call. Fix: add `approvedFxBoundsDb` to META. It is an approval annotation, not REAPER state, and the reference sha still covers it through the file bytes. Add a py test where a reference with approvedFxBoundsDb and a snapshot of the identical state give an empty diff. Also check whether any other hand-written key is planned for the reference.
- **WS-6 closed (QE, py 209; the AD re-ran py: PASS):** `approvedFxBoundsDb` is in META, top level only. The AD checked that a one-sided unknown top-level key, and a nested `approvedFxBoundsDb`, are still differences. The new test shows an annotated reference plus an identical state give GO for both full and light. No other hand-written keys are planned, and the SG-5 confirmation goes into approvalNote. **§60 has no open AD findings. What remains are the D-057 session items: a new reference, the sha + gain-constant pair, and the FX-bound decision.**

## §61 Play-state diagnostic: 4 more READ_ONLY getters (QE request, 2026-12-24)
REAPER reports GetPlayState = 1 although the owner never pressed Play. The QE wants GetPlayPosition, GetPlayPosition2, EnumProjects and GetProjectName. **OK:** all are pure getters (EnumProjects/GetProjectName don't switch the active tab). Conditions:
- (1) only in the one-off diagnostic, never in snapshot(), the GO path or the watch;
- (2) the diagnostic writes no GO/NO-GO file, and the GO path still gives NO-GO chain-not-stopped while playState ≠ 0;
- (3) no stop or transport command; the owner decides;
- (4) the selftest whitelist count goes 24 → 28, and unsafe names stay refused.
Suggested: also GetPlayStateEx(proj) per tab, to find which tab plays (a background project, or a control surface/OSC starting the transport).

## §62 D-057 constants review (team-lead, 2026-12-24): chainReferenceSha 9062ec8a…9855, chainReferenceGainDbByOut {0: 21.54, 1: 21.54, 2: 28.28}
The AD recomputed all of this independently from `tests/live/reference/chain_reference.json`:
- **sha256** = `9062ec8a8096c042…cb0deb9855` ✓. The old 12-22 file is kept but no longer bound.
- **Approval:** approvedByOwner true. The approvalNote holds (1) the reference approved, (2) SG-5 "amp knobs unchanged, leave as is", (3) Mixxx silent, incl. the headphone cue. approvedFxBoundsDb null. playState 0.
- **Paths:**
  - einmessen 1/2 = BlackHole In 1/2 → track "mixxx main out" (I_RECINPUT 1032) → Tops (D_VOL 0.03236 = −29.80 dB, ReaVerb off) → hwout ADAT 1/2.
  - einmessen 3 = BlackHole In 3 → "mixxx hp out" (I_RECINPUT 10) → Sub (0.03518 = −29.07 dB, ReaVerb off) → mono hwout ADAT 3 (+6.02 dB worst-case L+R sum).
  - Main Mix (ReaEQ on) is **muted** (track mute and receive mute), so it is off path. Master D_VOL 0 with no hwout.
  - `routing_issue` gives None, so the routing is diagonal.
- **Gains:** DAC 20·log10(6.15·√2) = 18.79 dB (the higher +18 dBu value, conservative) + amp 32.55 dB:
  - tops 21.54 ✓, sub 28.28 ✓, identical to `chain_gain_db_by_out`;
  - L_max tops = 10·log10(7/4·3.2) − 21.54 = **−14.06** and sub +2.7, so neither binds below the −20 cap;
  - tops at −20 dBFS ≈ 0.45 W (7 W − 12 dB).
- **OK**, with conditions:
  - **DC-1:** the policy diff changes exactly these two fields, in one change. The WS-1 pair test turns green, and nothing else in STRICT_POLICY moves.
  - **DC-2:** the GO binds only to this file. Any change to the file means a new sha, a new owner approval and an AD review.
- **Residual MX-1 (medium, an owner/preflight item, not code):** the einmessen inputs **share BlackHole 1–3 with Mixxx**: the tracks are named "mixxx main/hp out" and are the Mixxx output path. Mixxx playing during a measurement adds music on the same path. At 0 dBFS that is ≈ 44 W into the 7 W tops. The REAPER chain check can't see it, and einmessen's STOP can't stop it. The watchdog only trips einmessen's own output. The owner's "Mixxx silent" is in the approvalNote. Add to the live preflight: the owner confirms that Mixxx has no deck playing and no auto-DJ, or that it is quit. Agents never touch Mixxx.
- **DC-1 closed:** the safety-policy.js diff changes exactly chainReferenceSha and chainReferenceGainDbByOut to the reviewed values, with the comments kept. The AD's py re-run passes, including the WS-1 pair test and the real-reference shape test, which are no longer skipped. Open for the session: MX-1, Mixxx silence in the preflight.
- worker-engine's /tmp/em/ref-constants.diff has also been reviewed. The only test change, e90-ladder.test.js:227, now sets `chainReferenceGainDbByOut: null` explicitly, so the SG-6 null case is still covered. **OK.**

## §63 Live finding: the ladder/watchdog capture was blind or late while the dock LAS followed the ramp (team-lead, 2026-12-24)
**Code facts (webaudio.js l.161–184, capture-worklet.js l.77–88, gate-worklet.js l.25–27, watchdog.js l.84–111):**
- The capture worklet posts `{s, p, n}` per quantum to the gate **without a capture frame stamp**. The gate stamps each quantum with its own `currentTime` **on arrival**.
- So `mic-lost` (> 200 ms) only detects the **absence** of messages. A **backlog** (stale quanta arriving steadily) or a **wrong but live source** refreshes `lastQuantumS` and is judged as "now".
- `mic-silent` only catches < −120 dBFS, so room noise passes.
- **How long the watchdog can be blind: unbounded by design.** Today it was seconds to tens of seconds. If lag is the mechanism, the +20.5 dB jump corresponds to ≈ 34 s of ramp at 0.6 dB/s.
- The ladder's no-signal check (ladder.js l.391/579/598) only runs at the **top** (or at the early-stop end). A blind capture therefore lets the ramp run its full length without acoustic confirmation. Today it was stopped by sudden-onset, which was luck, not design.
- **Common mode:** the dock LAS (the AnalyserNode on `micSplit`) saw the ramp. The ladder capture and the watchdog (both from the **capture worklet**) did not. So suspect the capture worklet path: its input connection, delivery latency or starvation. It is not acoustic. Hypotheses for worker-engine:
  - (1) worklet → port delivery backlog;
  - (2) the capture node still fed by an old `micSplit` or stream after a re-open (l.371, shared-programme path), so it hears another source;
  - (3) process() starvation of the 0-output node.

**Safety implication:**
- What holds without the watchdog is **electrical** and independent of the mic:
  - the governor (provenance, ramp ≤ 0.6 dB/s, cap −20) and the gate's own peak limit act on the **output samples**, so they cover the blind window fully;
  - the chain is GO-attested and light-watched;
  - chainReferenceGainDbByOut already assumes the **amp at full knob**, so a turned-up knob cannot exceed it;
  - tops ≈ 0.45 W at −20 (−12 dB re 7 W), sub L_max +2.7.
  - **So there is no thermal hazard in the reviewed reference state.**
- What is **lost**, all acoustic:
  - D-018's "abort if the mic levels look wrong";
  - the absolute mic/SPL limits;
  - chain-gain-changed (the only detector of an unexpected *real* gain beyond the rig-fact model, confidence LOW);
  - miswire / unexpected-speaker correlation;
  - early stop.
  Defence in depth is gone, and ladder results from such a run are invalid.

**Before the next live run (all high, engine; I'll review):**
- **CL-1 capture freshness:** each watchdog quantum carries the capture's `currentFrame`. The gate compares it with its own `currentFrame` (the same render clock) and trips `watchdog:mic-stale` when the age exceeds ≈ 50 ms (a few quanta, bound by the AE). The ladder/measurement capture does the same on the main thread: a chunk whose frames lag `ctx.currentTime` by more than a bound → stop with `capture-late`. A sim test injects a backlog (delayed delivery with steady arrival) and must trip, which today's code would not.
- **CL-2 source identity:** cross-check the capture worklet's level against the AnalyserNode (or a second, independent tap on the same `micSplit` output) over the same window. A difference above 3 dB for longer than 0.5 s while armed → stop with `capture-mismatch`. This would have caught today's case directly. It must also hold after any programme-input re-open (l.371).
- **CL-3 presence by level, not only at the top:** the ladder must see correlation presence before rising more than X dB above its start, or before a level the AE derives from the ambient floor and the reference gain. Otherwise stop with `ladder-no-signal` early. A blind capture must never let the full ramp run.
- **CL-4 pre-arm liveness (cheap):** before arming, confirm the capture worklet delivers fresh quanta whose level matches the analyser (CL-2) for ≥ 1 s. This is silent, with no sound.
- Process: worker-engine first finds the root cause (with the QE's state capture) and doesn't patch blind. The fix comes with a hardware repro or a sim of the identified mechanism. The next live run starts only after the AD reviews CL-1…CL-4.

## §64 Update on §63 plus D-059 telemetry acceptance criteria (team-lead, 2026-12-24)
- **§63 re-rated:** worker-engine finds the ladder capture and the dock meter share one node path, and the owner's observation fits LAS (A-weighted) vs unweighted RMS at low acoustic SNR. Accepted **pending evidence**: the QE's state capture or the D-059 telemetry should show the capture fresh, with frames current.
  - The §63 code facts are unchanged: there is no frame stamp, so a blind watchdog is *possible*, unbounded.
  - CL-1 (freshness stamp) becomes **medium**, defence in depth, and should come before unattended or agent-only live runs. Its age should also appear in the telemetry.
  - CL-3 (presence early in the ramp) stays **medium**: a failed presence check must not ride to the top for any reason.
  - CL-2 and CL-4 are **low**.
- **D-059 telemetry: review criteria for when it's built:**
  - **TL-1 one-way:**
    - the telemetry module only *reads* getters or snapshots;
    - it never calls an adapter/governor/gate mutator, never posts to a worklet port, and never awaits inside a safety path;
    - it is sampled from its own timer, and any exception is swallowed inside telemetry;
    - a static check covers this: the telemetry source imports no mutating API, and no safety-path module imports telemetry except through a no-throw emit;
    - its cost is measured: a 4 Hz sample, with any extra A-weighting or coherence math off the heartbeat path. The heartbeat must never miss because of telemetry; a sim with telemetry on shows no 'heartbeat-missed'.
  - **TL-2 local only:**
    - the post uses a fixed relative URL `/telemetry` (same origin), only when `location.origin` is `http://localhost:8765` or `http://127.0.0.1:<port>`;
    - there are no absolute URLs and no other fetch targets (static check);
    - failures are dropped, with no retry storm;
    - serve.py binds 127.0.0.1 only (l.55 ✓).
  - **TL-3 server write surface (high if violated):**
    - the POST handler appends **only** to a fixed telemetry filename (for example `tests/live/out/telemetry-<serverStart>.jsonl`), with no client-supplied path or name, so no traversal;
    - it can **never** write or replace `chain-go.json` (it shares `tests/live/out/`), which keeps OA-4 / AT-S3's single writer. The static check must cover serve.py too;
    - it accepts JSON only, with a request size cap (≈ 64 KB) and a file size cap (≈ 50 MB), after which it stops appending;
    - GET serving of chain-go.json is unchanged.
  - **TL-4 forgery / CSRF:**
    - any page in a browser on this machine can POST to localhost, so serve.py rejects requests whose `Origin` is not its own origin, and requires a per-server-start random token embedded in the served page (header);
    - telemetry stays **diagnostic only**: it is never an input to a GO, an attestation, a level choice or a "safe to proceed" decision by an agent;
    - chain_snapshot.py and the engine never read it (static check).
  - **TL-5:** it is off unless the endpoint answers, and its presence or absence changes no other behaviour (the same test with and without the endpoint gives identical engine events).
  - **TL-6:** the JSONL is git-ignored and never committed. It may contain device labels and IDs.

## §65 Live report 2026-12-24 (QE), worker-engine's correction, H1/H2 verdict, operator-path findings
- **Correction to §63 (worker-engine):** the ladder already runs a no-signal presence check at floor + 10 dB, i.e. −40 (ladder.js l.377–391 `atFloor10`), so it isn't only at the top. CL-3 is reduced to "earlier than +10?", which is the AE's number, low. My §63 sentence was wrong.
- **H1 vs H2, my call: H1 (noise-dominated). H2 isn't needed for any of the three stops.**
  - The ladder captures are **frame-stamped** in the worklet (capture-worklet.js l.2–25: `[startFrame, endFrame)` by `currentFrame`), and the ladder windows are frame-indexed. So a delivery lag can't fabricate sudden-onset or ladder-nonlinear verdicts, which are computed on audio-clock-aligned data.
  - Run 2's "+20.5 dB within 0.5 s" happened during the −50 **hold**, when the output was constant. Our signal can't do that, so it is the room (±10 dB idle swings were measured).
  - Only the **watchdog** uses arrival time (§63); its run-2 trip followed the same room transient.
  - Cross-check requested: the ladder's detected delay (lagFrames) for runs 1 and 3 should be ≈ acoustic distance + device latency. If it is, the capture alignment is confirmed.
  - CL-1 stays medium, as defence in depth.
- **OP-1 (high, engine, NEW, a consequence of §57):** `#takeAttestation` (adapter.js l.584–596) accepts the operator attestation **even when a fresh NO-GO file is present** (`chain-differs-from-reference`, `chain-routing-not-diagonal`, …). Since §57 a NO-GO is positive evidence of a dangerous change, and one click must not override it. Rule: a NO-GO file with any code other than `watch-stopped`, younger than 30 min, blocks the operator path too. The `chain-attestation-required` reason shows its codes; only a newer full GO (or deleting it by a new check) clears it. Test: NO-GO chain-differs + an operator attestation → refused; `watch-stopped` + an operator attestation → allowed.
- **OP-2 (medium, engine):** operator-attested programs run **without** the CW-2 follow-up. If the watch is running and the file turns into a fresh non-`watch-stopped` NO-GO mid-program, the output must stop. A negative-only follow-up for operator programs works: a missing or stale file doesn't stop, a fresh NO-GO does. Run 3 was not affected (all 62 light checks were GO).
- **Process facts:**
  - (a) the owner ticks the "Before any sound" statements; the agent is denied. **Agreed:** these are facts only she can attest. Add them to the CLAUDE.md owner-only list (PM).
  - (b) run 2 without the watch at −50: allowed. Above −35 it would have needed an attestation (chain-wait), so it failed safe.
  - (c) the owner's operator attestation on run 3: allowed. *Why* it was used instead of a harness full GO should be answered, as a usability question (does the ladder's chain-wait not pick up a full GO while the watch runs light?). OP-1/OP-2 make that path safe against a contradicting harness.
  - (d) UI findings: all low for safety. The engine refused the Repeat click, so nothing played. #3, a stale `stopReason`/`stoppedAt`, is medium for diagnosis, because a trip must never be shown with another trip's time.
  - **TIDAL:** the process was running and the owner says it was stopped. Same class as MX-1 if its output can reach BlackHole 1–3. The preflight should require it to be quit, or its output device to be shown as not BlackHole.

## §66 D-060 review checklist (prepared 11:40 UTC, before the diff)
- **R1:** electrical layer unchanged. There are no diffs in the governor (adapter.js check/regenerate/withRamp/attestation/driverLimit), the gate-core/gate-worklet peak limit, webaudio's guards or safety-policy.js.
- **R2:** watchdog rules (a) peak −6, (b) RMS −25 and (d) lost/silent are unchanged and active from arm. If rule (c), expected + 10, gets a noise-aware floor, that floor is ≤ the measured room level + margin and never relaxes (a)/(b).
- **R3:** the no-signal stop stays at a defined level (AE; today atFloor10 = −40). The dead-path sim (no acoustic path at all) still stops with `ladder-no-signal` at that level, not at the top.
- **R4:** after presence, sudden-onset and nonlinear are judged on the coherent in-band level, and a real onset after presence (a sim step of +X dB on the acoustic path) is still caught.
- **R5:** unexpected-speaker/identity (EC-1…3), chain-gain-changed (AG-1) and early stop/hold still run once presence exists, and none of them is silently skipped when presence never comes (then no-signal stops).
- **R6:** presence can't come from room noise alone: correlation with the known stimulus, with a false-positive test on the ±10 dB LF room sim with the speaker muted. A false negative only delays the checks up to the no-signal level, which is bounded.
- **R7:** the QE's live-case sim (a speaker below the room at −50, ±10 dB LF swings, 3 m) shows no false stops, and the D-060 "low margin" result text appears when presence comes only near the top.
- **R8:** all tiers pass, and the e70c-qe flake (BUG-061) is not made worse.

## §67 D-059 telemetry endpoint review (tests/serve.py POST /telemetry, QE; py 217)
**OK. Nothing found at high or medium.** Against TL-2/TL-3/TL-4:
- it binds 127.0.0.1 and accepts only the fixed path `/telemetry`;
- a foreign Origin gets 403, and JSON-only plus OPTIONS 405 means a cross-origin browser POST is preflighted and refused. **This replaces the per-start token I asked for in TL-4; that deviation is accepted.** DNS rebinding carries a foreign Origin, so it is refused too;
- the size caps are there: 256 KiB per request, 2000 records, 32 MiB per file;
- the lock is there, and the file name is a fixed prefix/suffix (`telemetry-<id>.jsonl`), so it can never be `chain-go.json` and OA-4 holds;
- it only appends and has no read-back path into the engine.

Low items:
- **TM-1:** `_SESSION_RE.match` with `$` accepts a trailing `\n` (verified: `'abc\n'` matches), which gives a file name with a newline. Use `fullmatch` (or `\Z`).
- **TM-2:** no total cap across sessions, since every new sessionId gives a fresh 32 MiB. Add a directory-wide cap over `telemetry-*.jsonl` (e.g. 256 MiB → 507).
- **TM-3:** open with `O_NOFOLLOW`, or refuse when the path is a symlink, so a planted link can't redirect the append.
- **TM-4:** a deeply nested body raises RecursionError, which is uncaught (500, harmless). Catching it is optional.
- **TL-4 remainder:** please confirm that a static check covers it: neither chain_snapshot.py nor src/engine reads `telemetry-*.jsonl`, and telemetry_summary.py has no write path. Telemetry is diagnostic only.

## §68 E-70e review (engine-spec v1.74, D-060; AE request)
**Overall OK. Principle accepted:** room noise is uncorrelated with the stimulus, and a danger from our chain is correlated. The −35 no-signal boundary ("nothing undetected ramps into attested levels") is the right anchor. Point by point:
- **(1) Suspending E-14b (c) while absent or m < +10 dB:** OK in substance. The acoustic watchdog was never the thermal guard: the electrical layer plus SAFE-2 plus the attestation bound the drivers, and (a)/(b)/(d) bound the room.
  - **EE-1 (medium, implementation condition):** the suspension is **ladder-only and engine-bound**, i.e. derived from the branded ladder handle or program provenance (WD-1 style). It is never a caller-supplied flag or message parameter.
  - Every non-ladder program (measurement, verify, preview, live-TF, continuation) keeps (c) **unconditionally**.
  - If the gate hasn't received a ladder suspension, (c) is active.
  - Tests:
    - (i) a measurement program at its confirmed level with a +12 dB chain step trips (c) as before;
    - (ii) a non-ladder provenance can't obtain the suspension.
- **(2) No-signal −40 → −35 with a 4 s window:** OK.
- **(3) Emergence rule:** OK.
  - **EE-3 (low, documented):** an emergence to 0 < m < +10 isn't caught as an onset. It is acceptable: it isn't loud, and the absolute limits and electrical layer apply.
  - A chain jump while absent (e.g. a fader +30 dB at −45) is caught by emergence within ≈ 2 checks plus the window (≈ 2 s), by (b) −25 at 3 m, and by the light watch within ≤ 27 s. That is thermally harmless at these levels (τ 10 s).
- **(4) Hysteresis and hold ≤ 10 s while lost:** OK, because it never rises and the level was reached with presence.
  - **EE-4 (low-medium):** bound the **cumulative** hold per channel (e.g. ≤ 20 s), and state how holds fit the governor's preamble/total bounds (maxPreambleS 63 s, MAX_TOTAL_S 180 s). If they don't fit, stop with 'noisy-room' before the bound, never with an internal error. L7 tests repeated flicker up to the bound.
- **(5) e(Z) and no slope verdict below Z 20:** OK. It is a 3σ amplitude bound, and linearity is accuracy, not safety. L6 covers the compressor case at m ≥ 20.
- **EE-2 (low, test):** the false-presence margin is thin.
  - **The numbers:** for noise only, the expected maximum of the normalised correlation over 0…1.5 s of lags (N_eff ≈ 2·B·T ≈ 1.4·10^4 in the mains band) is ≈ 4.4–4.7σ ≈ 13–13.5 dB. The threshold of 15 dB is only ≈ 1.5–2 dB above it.
  - **The probabilities:** a single check is ≈ 10^-4–10^-3, and 2 consecutive checks ≈ 10^-6 or less.
  - **Why it's safe:** a false present can't carry the ramp past −35 for long, because it is lost after 1.5 s, then a hold, then noisy-room.
  - **Required:** the QE measures the Z distribution empirically on the L1 room with the speaker muted (≥ 1000 windows, mains and sub bands, 2 s and 4 s windows), with no 2-consecutive ≥ 15. This is my §66 R6.
- **EE-1…EE-4 accepted by the AE (engine-spec v1.77):**
  - cumulative hold ≤ 20 s per channel: ≈ 73 s ladder + 20 s = 93 s, within maxDurationS 120 and the 180 s total ✓;
  - EE-2 pass criterion: false-present ≤ 10⁻⁴ per check, with the p99.9 of Z reported ✓.
  **Spec closed.** The code review follows on worker-engine's diff (§66 R1–R8 + EE-1).

## §69 D-059 telemetry, engine side (worker-engine: telemetry.js, telemetry-bus.js, probes; unit 4/4 re-run by the AD)
**OK. Nothing found at high or medium.**
- **TL-1 holds:**
  - telemetry.js only uses `adapter.on` listeners, `meter()`, getters, `telemetryProbe()` and `tRead()`;
  - it never calls play/stop/arm/attest/capture;
  - subscribers run in their own `setTimeout` task with exceptions swallowed, and the bus is write-only for the engine (with a static tRead walk);
  - there is a test that a hostile subscriber leaves the ladder result unchanged.
- **Gate port load (worker-engine's question):** the 4 probes/s share the gate port with 20 heartbeats/s. Each is O(1) and handled in the same `onmessage`, so the effect on the heartbeat/trip path is negligible. The trip itself runs in `process()`, not on messages.
- **The probe's `expectedAt(t, 0, 0)` side effect (hold mode):**
  - **Why it's harmless today:** it can freeze `baseDb`, but only at `t ≥ holdToS`. The quantum path then stops accumulating as well, because both use the gate's `currentTime` and stamp capture quanta on arrival. So probe-first and quantum-first give the same `baseDb`.
  - **TE-1 (low):** that is correct by reasoning, not by construction. Use a pure `peekExpectedAt(t)` that never writes `env.baseDb`, or add a unit test that proves probe-first and quantum-first give identical `baseDb` and trip times. I prefer the pure peek.
- **TE-2 (low):** clamp `periodMs` to ≥ 100 ms, so the probe rate on the gate port stays bounded whatever the caller passes.
- **TE-3 (low):**
  - the UI hasn't wired up `createTelemetry` yet (worker-ui). The `live` SLM subscription must attach to the already-running dock analysis and never start the capture worklet's live role itself. Otherwise the TL-1 sim (telemetry on: no heartbeat-missed) has to cover that load;
  - `meterOff`/`slmOff` should detach when the last subscriber leaves, not only on `close()`.
- **E-70e step 1 (a subset: drop broadband/energy onset and slope while absent, no-signal at −35; no hold, no (c) change), team-lead question: OK.** Conditions:
  - (i) L5 dead path → `ladder-no-signal` at −35 (+0.7), never above −35 while absent;
  - (ii) L3a/L3b are still stopped, via (c) or the existing onset rules;
  - (iii) no diff in the governor, gate, watchdog or webaudio;
  - (iv) all tiers pass.
  L2 room transients can still false-trip via (c) until the full E-70e lands. That costs availability only.
- **§68 (iii) basis (team-lead):** compare the diff against HEAD a4d3bae. gate-worklet.js and webaudio.js are already dirty from the D-059 telemetry probe (§69). worker-engine must attribute each hunk in those files to telemetry or to step 1, and step 1 must have **none** there.

## §70 D-060 / E-70e step 1 code review (/tmp/em/d060.diff: ladder.js + d060.test.js)
- **R1 / (iii):** the io diff against a4d3bae is **telemetry only** (§69: gate-worklet probe `measuredDb`, sim/webaudio `telemetryProbe`). There are no step-1 hunks in the governor, gate, watchdog or webaudio ✓. d060.test.js has a scope test as well.
- **R2:** watchdog (c) is unchanged, so EE-1 is moot for step 1 ✓.
- **Logic ✓:**
  - presence is checked on every check, with 2 consecutive needed;
  - before presence there are no onset, slope, identity or early-stop verdicts;
  - every reference window lies at or after `presFrom`;
  - no-signal at −35 at the window end, and at the top for ramps ending below −35;
  - the coherent onset and slope use the e(Z) tolerance, with no verdict below Z 20;
  - 'lost' is 3 × Z < 9 → a `noisy-room` stop (no hold, so it never rises unchecked after a loss);
  - the coherent top margin in a noisy room.
- **R3/R6:** the dead path plus the noisy room → `ladder-no-signal` at −35, with no earlier stop and no onset ✓ (d060).
- **R4:** E-70c (3) expander/auto-on (silent until −45, then +20 dB) still gives `sudden-onset` ✓ (L3a). d060 shows the nonlinearity after presence is caught ✓.
- **R8 ✗ (AD re-run: static PASS, unit PASS on the second run, sim FAIL 3):**
  - e70c-qe (2), dead path, played to −35.00 against the old "≤ −40 + 0.7";
  - (4), piano + dead path, played to −35.00 against the old bound;
  - (5) slopeCheck is `'coherent'`, where the test expects `'correlation'`.
  All three are the **intended** contract change, not regressions: the behaviour is safe, since nothing absent plays above −35 + 0.7. But the QE's tests must be updated:
  - (2)/(4) → ≤ −35 + 0.7 with code `ladder-no-signal`;
  - (5) → `'coherent'`.
  The first unit run had one failure, which passed on re-run. That needs a name (BUG-061 class?).
- **Open for GO:**
  - (a) the QE updates e70c-qe (2)/(4)/(5) and the sim tier passes;
  - (b) an L3b test: a +12 dB chain step while present with Z ≥ 25 → `sudden-onset` (coherent). If d060's nonlinear case already covers a step, say so.
  With (a) + (b): **GO for the live run.**
- **§70 re-review of the updated diff (AE fix: coherent onset/slope unconditional; broadband onset and energy slope removed), 12:30 UTC:**
  - **L3a:** the emergence rule (absent → present at m ≥ +10 within ≤ 3 dB of the last absent check, judged across the ≈ 4 smeared checks; not when present from the first check) plus (c) ✓.
  - **L3b:**
    - +12 dB → (c), which is unchanged and fast, or the coherent onset or slope;
    - +9 dB, below (c) → the coherent onset or slope ✓;
    - the `settled()` rule (comparisons only on windows wholly after the arrival) is sound: it removes the delay bias and loosens nothing.
  - sim.js `standby`/`gainStep` are sim-only test hooks ✓.
  - The io diff against a4d3bae is still telemetry only ✓.
  - **Re-run:**
    - **sim PASS** (the QE's e70c-qe was updated: E-70e (2) at −35);
    - d060 + e70c-qe alone: 19/19 and 10/10;
    - in the **full unit tier**, d060.test.js:97 (L3b quiet room, the +9 dB case) failed **once** on its message assertion `/coherent/`, at 12:27 in flakes.log. It passes alone. The code check passed, so the run *stopped*, only by another rule (probably the emergence message, which lacks "coherent"). That is a load-dependent detector choice, safe either way. **TS-1 (low):** make the assertion path-agnostic, or explain why emergence fires while already present under load (skipped checks resetting presRun?).
  - **GO for the live run on this state** (step 1).

## §71 D-059 telemetry poster review (worker-ui: src/ui/services/telemetry.js, app.js, dock.js)
**OK. Nothing found at high or medium.**
- **TL-2 ✓:** there is a single `fetchFn('/telemetry', {POST, credentials 'omit', redirect 'error', mode 'same-origin', cache 'no-store'})`, only for http on localhost/127.0.0.1. The static test checks there is one call site, no absolute URL, no other transports, and that the engine never imports it.
- **TL-1/TL-5 ✓:**
  - the probe is an empty batch, and the poster turns on only on 2xx;
  - any failure → off for good, with the queue dropped and the engine source closed;
  - every path is in try/catch;
  - `push()` returns nothing, and the only consumer of `state()` is the poster's own service.
- **TE-3 ✓:** the SLM comes from the dock's already-running `sub.engineLive`, so the poster never starts its own live capture.
- **Byte and record splitting** matches the serve.py caps.
- The `?agent=1` label is title/badge only, with no decision use (grep).
- **TP-1 (low, availability):** the engine source attaches only via the dock live subscription. With no dock live analysis there is no telemetry, even while audio is open. Optionally also attach on audio open.
- **TP-1 withdrawn (worker-ui):** `app.js` calls `attach(null)` right after audio init, and the dock only upgrades that to `attach(engineLive)` (its cleanup falls back to `attach(null)`). A browser check shows records at ≈ 4/s without the dock. Without the dock, only the LAS/LAF/LCpeak fields are missing. My reading was wrong. No change.
- **§70 L3b test (worker-engine, ladder.js 13:21 local):**
  - quiet room, Z ≥ 25: +12 dB → (c) first, classified as sudden-onset; +9 dB → the coherent rules (ladder-nonlinear, because the 3 dB slope sees the partial step first);
  - the coherent onset now compares with the latest **non-overlapping** window (`h.b ≤ b − CW`, within CW + 2·C), so an abrupt step isn't smeared ✓;
  - **any stop code is fine** for the +9 case; I don't require 'sudden-onset' specifically;
  - AD re-run: unit tier PASS;
  - TS-1 was logged against the earlier test version (its title and regex have changed since), so it is **moot** unless it recurs.
  (b) is satisfied. GO stands for step 1. The Z-based confirm-gate delta will be reviewed separately.
- **§70 (a) closed (QE):**
  - e70c-qe (2)/(4) now assert ladder-no-signal at ≤ −35 + 0.7, and (5) asserts 'coherent';
  - all four tiers pass serially at 13:28;
  - the QE's live-like L3a/L3b give sudden-onset and L5 gives no-signal at −35;
  - the unit flake from my first run is named: interim.test.js:124 (BUG-016) and livetf.test.js:296 (CC-2), both virtual-clock timing under load. Those aren't safety tests on the D-060 path, and the entry goes to the PM.
  **§70 has no open AD conditions.**

## §72 Prepared points for the sub delta (engine-spec v1.78–v1.80; team-lead focus), before the diff
- **Noise-only Z in the sub band:** N_eff ≈ 2·B·T_lag ≈ 2·80·1.5 ≈ 240, so the expected maximum ≈ √(2 ln 240) ≈ 3.3σ ≈ 10.5 dB. That is *lower* than the mains ≈ 13 dB. Z 16.5 ≈ 6.7σ is ample, *if* Z is normalised over the band-limited correlation. Required: the EE-2 empirical sub-band distribution (4 s window, LF-rumble room, speaker muted) with p99.9 well below 16.5.
- **The coarse sub slope:** e(16.5) ≈ 3.2 dB, so ±(2 + 6.4) → [−2.4, +14.4] for ΔG 6.
  - **What gets through:** a gain step ≤ ~+8 dB inside the comparison span passes the slope. The coherent onset with 4 s windows (ΔG ≈ 2.4 dB over a non-overlapping window) only trips above ≈ +14.8 dB.
  - **What (c) adds:** it only helps where the sub dominates the broadband level. In an LF-rumble room it may not.
  - **So** a sub gain step of ≈ +8…+12 dB at low m **can be confirmed undetected**.
  - **Why it's still safe:**
    - the sub is electrically bounded far below its rating: the constant 28.28 dB already assumes the amp at full knob, so at the −20 cap it gets ≈ 1.6 W of 1200 W;
    - REAPER-side steps are caught by the light watch within ≤ 27 s.
  - **Verdict:** acceptable for the **sub only** as a validity/quality limit, with no safety consequence. It must be stated in the result ("sub linearity checked only coarsely") and never extended to a way with a small Pe_max (tops/mid/high). Condition: the coarse thresholds are keyed to `kind === 'sub'` with a confirmed high Pe_max, or to the sub band, never to a generic noisy-room path.
- **L3a for the sub:** the 4 s window smears a wake over ≈ 8 checks (≈ 2.4 dB of gain), and a half-filled window underestimates m by up to 3 dB. So the emergence rule (m ≥ +10 within ≤ 3 dB) may miss a wake at m +13…15. Required: a sub L3a sim (a wake at −45 with m +15, LF room) → a stop. If it isn't caught, it is still benign: after the wake the chain is the normal one and the confirmation is at the real gain. That would be a validity limit, documented.
- **Loud chains at m ≥ +30 skip the slope:** OK. The early stop (CC20-3) confirms at the first m ≥ +30 check anyway, at the lowest sufficient level.
- **D-056 time limits with 4 s windows:**
  - the no-signal decision at the window end stays ≤ −35 + 0.7;
  - HOLD-1's transient bound 0.6·(D + L/2 + 0.5) grows with L = 4 s (≈ +1.5 dB above the decision level before the hold lands). That is within the rule, but the QE's HOLD-1 test needs a sub/4 s case;
  - the total ladder duration with longer sub windows/holds must stay ≤ maxDurationS 120 / MAX_TOTAL_S 180, including the EE-4 hold budget. Show the numbers.

## §73 Confirm-gate delta review (/tmp/em/v178-179.diff, AE v1.78/v1.79; ladder.js only; AD re-run: unit PASS, sim PASS)
**OK for safety. Nothing found at high or medium.**
- **Confirming low-margin chains is safe:**
  - they measure at ≤ the confirmed level, and level-above-confirmed is unchanged;
  - the cap, ramp, gate, SAFE-2, the attestation, the absolute mic limits and watchdog (c) are unchanged (ladder.js only).
- **What a room can hide now, and why it's bounded:**
  - **Wrong speaker:** identity is required (`identityPassed`), and it is set only after the mismatch check passed with D computable (l.446–452). If D can't be computed, the channel isn't confirmed, which is conservative ✓.
  - **Mains gain step:** the coherent onset needs ΔG + 6 + 2·e(20) ≈ ΔG + 10.6 dB, and the slope over 6 dB catches steps above ≈ 6.6 dB (±(2 + 2·2.3)). So a hidden step is ≤ ≈ 6.6 dB. On the tops at −20 that is ≤ ≈ 1.8 W of 7 W, and REAPER-side steps are also caught by the light watch ✓.
  - **Sub:** slope ±8.4 and onset ≈ ΔG + 12.4, so steps up to ≈ 8 dB are hidden (§72). The sub's electrical margin is huge (≈ 1.6 W of 1200 W at the cap, with the full-knob constant). The coarse thresholds are keyed to `kind === 'sub'` only ✓ (my §72 condition).
  - **Amp wake (L3a):** the emergence rule still needs m ≥ +10, so a wake into m < +10 is not flagged. That is benign: the confirmation is at the real post-wake gain.
  - **Uncorrelated faults (rattle/distortion):** invisible to the coherent checks. They are a quality issue, not a safety one; the absolute limits still apply.
- **Time limits:** the programs are unchanged. The 4 s sub window is analysis only. The no-signal decision is still at the window end ≥ −35. The sub's coherent level belongs to a window centre ≈ 1.2 dB below the current level, so m is underestimated, which is conservative.

Low items:
- **CG-1:** the result/UI text states that the sub's linearity and onset were checked only coarsely (thresholds in `zThresholds`) whenever the sub thresholds were used (my §72 condition).
- **CG-2:** before the sub's 16.5 dB loses PROVISIONAL, the EE-2 empirical sub-band Z distribution is needed (4 s window, LF-rumble room, speaker muted, p99.9 well below 16.5). Also a sub L3a sim (a wake at −45 into m +15 → a stop, or a documented benign confirm).
- **CG-3:** the m ≥ +30 slope waiver is marked "PROPOSAL pending the AE". It is safe either way, because the early stop is at the lowest sufficient level. The AE should confirm and the comment should be cleaned.
- **CG-4 (cosmetic):** the moved comment at the import (`MAX_BLOCKS … // D-059: write-only telemetry`).
- **§73 addendum (team-lead: duration, the sub at 16.5 final per the AE v1.80):**
  - **Worst-case sub ladder duration, computed by the AD from the code:** a single-channel step has a preamble of (−20 − (−50))/0.6 = 50 s, plus a pre-hold of 2 s and a fade of 0.05 s, giving ≈ 52.1 s (≤ maxPreambleS 63.0). The program (hold) is 2 s, so the step totals ≈ 54 s against MAX_TOTAL_S 180. The joint step (n = 3, +4.77 dB) has a preamble of ≈ 58 s ≤ 63 ✓.
  - **This delta can't change those numbers:** durations are fixed at render (provenance), the 4 s window is analysis only, and the governor enforces 63/180 as hard limits.
  - **The EE-4 20 s hold budget is N/A in step 1:** there is no hold, and 'lost' stops at once with noisy-room. It applies when the full E-70e hold is built.
  - **The sub at 16.5 is final (AE):** worker-engine should drop "PROVISIONAL" from the comment.
  - **CG-2 is downgraded from a gate to a follow-up:**
    - **False presence on a dead sub path:** it would at worst carry the ramp past −35 up to the top. With nothing playing there, that is harmless. The confirm then fails (Z/slope) → chain-too-quiet, or lost → noisy-room.
    - **A missed sub wake:** benign.
    - The QE's sub cases (pending worker-engine's Z/ambientInBand in onRamp) still follow.
  - **GO for the live run on d060.diff + v178-179.diff.**
- **§73 v1.80 delta (/tmp/em/v178-180.diff), OK:**
  - **Emergence allowance** is now 3 dB + 0.6·CW (mains 4.2, sub 5.4 dB). This *widens* a stopping detector, so its only risk is false stops (availability). A smooth chain emerges at m ≈ −25 (mains) or ≈ −7 (sub), far below +10, so the wider allowance can't false-trigger. The QE §72 sub-wake case now gives sudden-onset ✓.
  - **onRamp** gains `zDb`, `present`, `coherentDbfs` and `ambientInBandDbfs`, display only. It is the same callback position as before, with `pres` computed first.
  - **Sub 16.5 final** ✓.
  - **Durations** match the AD's numbers: 52.05 s preamble + 2 s for a single step; the joint preamble is 60.0 s ≤ 63 ✓.
  - Tiers pass (worker-engine).
  **GO stands.** Open low items: CG-1 and CG-3. The emergence widening is also marked "PROPOSAL, AE", so the AE has to confirm it.

## §74 Prepared for the new D-057 reference (Tops −29.49, Sub −29.49; Tops/Sub FX chain bypassed with ReaVerb enabled; team-lead heads-up)
- **I_FXEN 0 handling:** `chain_gain._fx_db` (l.88–100) returns 0 dB when `I_FXEN` is 0, before looking at the FX, so a bypassed chain with ReaVerb enabled = 0 dB ✓. Input FX (`_rec_fx_db`) are counted independently of I_FXEN, which is conservative ✓.
- **Expected constants (AD, to compare with the QE's run):**
  - tops 51.34 − 29.49 = **21.85** (+0.31);
  - sub 51.34 − 29.49 + 6.02 = **27.87** (−0.41);
  - L_max tops = 7.48 − 21.85 = **−14.37**, still above the −20 cap, so it doesn't bind;
  - the sub has a large margin.
  - **SAFE-2 holds.**
- **CK-1 (medium, latent; today the master has no FX and no monitor FX):** `_fx_db` folds the **master's monitorFx** into the same list, and the `I_FXEN == 0` early return skips it. REAPER's monitoring FX are *not* bypassed by the master's FX-bypass. So a master with I_FXEN 0 and an enabled monitor FX would be under-counted. Also, monitor FX are keyed by a continuing index `i`, not 0x1000000 + i, so approval keys can collide with normal FX indices. Fix: compute monitor FX outside the I_FXEN short-circuit, with their own key space. A py test is needed.
- **New exposure in this reference:** a *single* toggle (Tops/Sub I_FXEN 0 → 1) now activates ReaVerb. Before, the ReaVerb FX had to be un-bypassed itself.
  - Before a start, the full check catches it.
  - Mid-session, the light check catches it (I_FXEN is in LIGHT_TRACK) within ≤ ≈ 27 s, and watchdog (c) catches a ≥ +10 dB jump where the speaker dominates. The same class as before, just one click away.
  - Acceptable with the watch running. The owner must not touch the FX buttons during the session (preflight note).
- **Product note (team-lead: the exact fader match can't tolerate hand travel):** a future tolerance must be **one-sided**. Quieter than the reference (lower fader/gain) may be GO with the *reference* constant still used. Louder by any amount stays NO-GO. A tolerance must never widen the gain constant.

## §75 Light-check speed-up: coverage rules (team-lead/QE; light check now 19.1–19.4 s with the same call count; budget 30 s unchanged)
- **The new constants match §74:** b758b8a2…, 21.85/21.85/27.87. They are to be reviewed when worker-engine's change comes.
- **Root cause first:** the same call count at twice the time points to REAPER-side load or round-trip latency, not to the check. Measure the round-trip latency of one trivial getter now vs this morning. Note: reading during playback can glitch the owner's audio (the full read is already only while stopped).
- **Allowed** (no loss of "louder" detection):
  - **A1 batching:** several whitelisted (name, args) calls in one round trip. Only if it stays a *list of whitelisted API calls*, each validated against READ_ONLY and the `_RULE` rule. **Never** a code string or script executed inside REAPER (reapy `inside_reaper` / custom functions = arbitrary code = can write). The selftest proves a batch with one non-whitelisted name is refused as a whole.
  - **A2 structural pruning of level fields:** compute from the *reference* the set of tracks **structurally** reachable from the einmessen inputs (all routes, ignoring mute, volume and FX state; Main Mix is structurally on-path, because only its mute keeps it off). For tracks outside that set, the level fields may be dropped (D_VOL, D_PAN, D_DUALPAN, B_PHASE, I_FXEN, FX enabled/offline, recFx). **All routing and structure fields of all tracks stay**: B_MAINSEND/C_MAINSEND_*, I_NCHAN, I_FOLDERDEPTH, I_RECINPUT, I_RECARM/I_RECMON, send/hwout counts and their src/dst/mode/mute/vol, CountTracks, master.
    - **Why it's safe:** a track can only become on-path through a routing change, and that change is a NO-GO by itself.
    - **The condition:** B_MUTE stays for all tracks, because mute decides the effective path.
  - **A3:** fewer handle look-ups, if the identity is checked each run (CountTracks plus a cheap identity per track, e.g. the name or GUID getter if whitelisted). Never read through a stale pointer.
- **Not allowed:**
  - **N1:** round-robin or partial coverage per check. Every check reads its complete set, because the detection latency must stay within one check.
  - **N2:** dropping any routing/structure field anywhere.
  - **N3:** dropping B_MUTE, I_FXEN or the FX enable state on structurally on-path tracks (I_FXEN is the one-click ReaVerb toggle, §74).
  - **N4:** a "light" diff that treats a missing read as unchanged. Missing is still NO-GO (WS-2 MISSING).
- **Evidence for my review:**
  - the before/after call count per category;
  - the light time measured read-only on the owner's REAPER;
  - the RD-1…RD-4 and §59 py tests, all still NO-GO for their cases;
  - a new test: changing a level field on a structurally on-path but muted track (Main Mix: unmute, raise D_VOL) → NO-GO.
- **QE proposal: K = 4 parallel read-only connections. OK.**
  - **Diagnosis:** a uniform 60 ms per call (the REAPER main-loop cycle) against 30 ms this morning. The same 327 calls, with no field-specific slowdown.
  - **Coverage is identical,** with no field dropped, so A1–A3 aren't even needed. Each connection is the same ReadOnlyReaper with `check_name`, bound to 127.0.0.1, with no new names.
  - Conditions:
    - **P1:** a wall-clock deadline for the whole light check (e.g. ≤ 12 s). On expiry, or on any thread exception or hang → NO-GO chain-unreadable. All threads are joined (or abandoned as daemons) and all sockets closed. A partial snapshot is never diffed as if complete; MISSING keeps that a NO-GO anyway.
    - **P2:** partition by track, so all reads of one track, including its send counts and send fields, go over one connection. The master, device and play state go on their own. The assembled structure must be identical to the sequential one (py equality test ✓).
    - **P3:** failure injection for **both** a failing and a **hanging** connection → NO-GO within the deadline.
    - **P4:** K ≤ 8 (selftest), and the full check stays sequential.
    - **P5:** the light check still NO-GOs while playState ≠ 0. Parallel reads only ever run against a stopped REAPER, so playback is never glitched.
  - Root cause of the 30 → 60 ms cycle: not ours, so just note it. It's worth telling the owner, in case her REAPER's responsiveness matters to her.
- **Correction to P5 (team-lead's audio-path point):** P5's reasoning was **wrong**. einmessen's signal passes through REAPER via record monitoring (I_RECARM/I_RECMON) with the **transport stopped**, so playState 0 does *not* mean REAPER is idle. Its audio engine runs whenever the device is open. P5 itself stays (NO-GO while playing), but it doesn't protect the audio path.
  - **The risk:** the audio thread is separate and the light check uses only cheap scalar getters (no chunk reads, unlike the CW-1 full read). Still, 4× the main-loop request rate is untested, so **P6 is required.**
  - **P6, a silent read-only test** (no einmessen sound needed: REAPER's audio engine processes buffers continuously while the device is open):
    - whitelist `GetUnderrunTime` (a pure getter that returns the last audio/media xrun times, matching the Get* rule);
    - with the REAPER reference state open and the transport stopped, read it before and after **≥ 2 min of back-to-back light checks**, first at K = 1 (baseline), then at K = 4;
    - **pass:** no new audio xrun at K = 4 beyond the baseline;
    - also run it once at the session's actual sample rate and buffer size (BSIZE 32 in the reference: a small buffer, so the most sensitive case);
    - if any xrun appears, K = 2 or a pause between batches gets the same test.
  - Optionally, during the next live ladder, log `GetUnderrunTime` in the watch output as an ongoing monitor.
- **K = 4 implementation (QE): P1–P5 verified from the report and the code.**
  - LIGHT_K 4 and LIGHT_DEADLINE_S 12.0 at chain_snapshot.py l.226–227; the AD's py re-run passes.
  - Live read-only: 6.7 s against 19.6 s, with 327 calls, identical to the sequential read.
  - The new Main Mix unmute/D_VOL tests give NO-GO ✓.
  - Budget: 10 + 6.8 + 5 = 21.8 s < 30 ✓.
  - **No objection to the commit.** **The first live use of K = 4 during a session waits for P6** (the GetUnderrunTime xrun test, K = 1 vs K = 4, ≥ 2 min, BSIZE 32), which isn't in the report: the messages crossed. The fallback until then is K = 1, which is too slow for the follow-up budget. So P6 gates the run.

## §76 Owner decision 2026-12-24: no live REAPER reading today (operator attestation above −35, committed constants 21.54/28.28)
Recorded as the **owner's decision**. My assessment:
- **The constants:** the committed tops 21.54 is 0.31 dB *below* the measured 21.85, so L_max is −14.06 against the true −14.37. That is non-binding either way, because the cap −20 binds by ≈ 5.7 dB. The sub 28.28 is above the measured 27.87, which is conservative. OK.
- **Sudden changes during sound** (a fader touched toward 0 dB = +29.5 dB, or the one-click Tops/Sub FX-bypass toggle activating ReaVerb, §74): the acoustic layer is the *fast* detector in **both** configurations ((b) −25 dBFS / (c) +10 dB within 300 ms, then a 50 ms fade). The watch (≤ 27 s) would not have been faster. Losing it doesn't worsen this case.
- **The concrete residual this configuration does not cover (HZ-1, the owner's risk):**
  - **Changes between programs:** a fader or FX toggle changed on an output that isn't currently playing, then started on an operator attestation without a fresh look.
  - **A moderate (+6…+12 dB) change on a quiet chain:** (c) may not trip at low m, and +12 dB on the tops at −20 ≈ 7 W = Pe_max.
- **Mitigation without live reading:**
  - (a) the owner keeps her hands off REAPER (faders, FX buttons, control surface) from the moment she attests until the program ends;
  - (b) she attests only after a visual check of the Tops/Sub faders and the FX-bypass state;
  - (c) optionally, one sequential **full check while silent** right before each start above −35. That isn't live reading during sound: a dropout then can't hurt a measurement. ≈ 20 s.
- **OP-1 isn't triggered** (no watch, so no NO-GO file is written). OP-2 is known.
- **P6 passed (QE):** BSIZE 32, REAPER stopped with the reference open. K = 1 ran 7 checks in 138 s and K = 4 ran 19 checks in 129 s, with `GetUnderrunTime` read after every check. The audio xrun time was unchanged throughout and the media xrun stayed 0 → 0. GetUnderrunTime is in READ_ONLY (selftest 30/13). **K = 4 is cleared for live use** (moot today by the owner's decision, §76). Logging GetUnderrunTime in the watch output: **OK** as a small separate change, display only. A new xrun there is reported and does not decide GO.

## §77 EE-1 + BUG-075 (watchdog (c) in the ladder; measurement expectation), pre-review assessment
**What (c) uniquely guards in the ladder at m < +10:**
- At m < +10 our speaker doesn't dominate the broadband level, so (c) mostly sees the room: that is today's false stop at m ≈ −0.5.
- The real fault (c) still catches there is a **large chain step (≳ +12…15 dB) while Z < Z_slope**, because the coherent onset/slope then has no verdict.
- That window is self-limiting. A step large enough to matter thermally raises m and Z with it. In today's room, the tops at −20 (≈ 0.45 W) give m ≈ +10 (L1 replay). +12 dB ≈ 7 W ⇒ m ≈ +22 ⇒ (c) re-enabled **and** the coherent onset active within ≈ 1–2 checks plus the window.
- The absolute limit (b) −25 dBFS ≈ 87 dB SPL is roughly one top at Pe_max at 3 m (87.5 dB/2.83 V + 10·log10 7 − 9.5 dB ≈ 87). So it is a backstop near Pe_max, not below it.

**Verdict in advance:** EE-1 is acceptable *if* the re-enable is prompt. Conditions for the code review:
- **W1:** the suspension is engine-bound. The gate accepts a "suspend (c)" only for the currently playing **ladder** program (a provenance/branded handle). For any other program it refuses or ignores it, and it is never a caller parameter.
- **W2:** fail-safe default. (c) is active unless the suspension is explicitly set for this program, and it resets to active at every program end or new program, STOP, trip or disarm.
- **W3:** a prompt re-enable. (c) is back at the first check with present && m ≥ +10, with no false trip at the transition (the expectation stays consistent). Test: a +20 dB step at m ≈ −0.5 → stopped (coherent onset or (c)) within ≤ 3 s.
- **W4:** (a) peak −6, (b) −25 RMS and (d) are untouched; diff check against HEAD.
- **W5 (BUG-075):** the measurement expectation max(P_c, room p95) + 10 takes room p95 **only from the silent pre-capture**, never from the mic during playback, because our signal must not inflate the "room". (b) still caps everything.
- **W6:** correct stop labelling (`watchdog-tripped` with the rule, vs the ladder codes).
- **W7 tests:**
  - a room burst at m ≈ −0.5 → no stop;
  - the same burst above −25 RMS → a stop;
  - a measurement program keeps (c);
  - a non-ladder program can't obtain the suspension.
- **HZ-1 today (operator-only attestation):** the residual is a chain step of ≈ +12…15 dB in the ≈ 1–3 s before the re-enable or the coherent verdict, i.e. ≈ 7–14 W on the tops for ≲ 3 s. That is thermally tolerable (τ 10 s, L_max includes Pe_max/4). Excursion at 100 Hz HP: the owner/AE should judge. It is acceptable only together with the §76 mitigation (hands off REAPER while attested).

## §78 E-92 'R' items (D-062 audit, engine-spec v1.82) for today's rerun: verdict **NOT FOR TODAY** (W-a, W-b, W-c, chain-gain coherent-only, interim clipping → 'poor')
**Why:**
- **The fast acoustic layer is the only one left today.** With operator-only attestation (no chain watch, HZ-1), the audio-thread watchdog is the only fast guard against a REAPER gain jump. It runs per render quantum in the gate (§63), independent of the main thread.
- **The coherent replacements are not fast.** Coherent levels come from the ladder/measure analysis on the main thread: 0.5 s checks over 2 s (4 s sub) windows. They react in ≈ 1–3 s, and only while presence and Z hold.
- **W-b moves the per-quantum broadband backstop by +15 dB and 1 s.** It goes from −25 dBFS/300 ms (≈ 87 dB SPL ≈ one top at Pe_max at 3 m, §77) to −10 dBFS/1 s (≈ 102 dB SPL ≈ 30 × Pe_max acoustically).
- **Worked example:** a Tops fader pushed to 0 dB (+29.5 dB) at −20 ≈ 400 W into the 7 W tops ≈ 104–105 dB SPL at 3 m. Today that trips (b) in ≈ 300 ms. With W-b it trips only after 1 s at −10, unless the coherent rules are faster. Excursion damage at 100 Hz HP is immediate at that power.
- **W-a removes the fastest impulsive trip,** the mic peak −6 (and the ramp's −10). Combined with "interim clipping → 'poor'", **nothing stops on a clipping mic.**
- **Distortion and overdrive:** coherent measures *saturate or under-read* when the chain clips, while the broadband energy (harmonics) grows. Coherent-only (W-c, chain-gain-changed coherent-only) is blind exactly there. That is the opposite of the old energy rule, which "can only read louder: a false stop, never a missed one".

**Minimal set that fixes today's false stop** (it was (c) on a room burst at m ≈ −0.5, below −25):
- **EE-1 + BUG-075 + correct stop labelling**, under my §77 conditions W1–W7;
- (a), (b) and (d) unchanged;
- (c) unchanged for every non-ladder program.

**Conditions before W-a/W-b/W-c can come later:**
- **R-1:** only with a **chain-check attestation and live follow-up** (K = 4, P6 ✓), never on operator-only.
- **R-2:** keep a fast (≤ 300 ms, audio-thread) broadband backstop at **≤ the mic level that corresponds to the weakest confirmed driver's Pe_max**. Derive it per rig from L_max plus the ladder's acoustic reference gain, or keep −25 as the default when it isn't evaluable. Never a fixed −10 for 7 W drivers.
- **R-3:** a distortion guard once the speaker dominates (present, m ≥ +10): broadband − coherent > X dB (an AE number, a THD+N proxy) → stop. The coherent-only rules don't replace it.
- **R-4:** a mic at clipping or the −6 peak stays a **stop** (it may *also* be a quality flag), at least until R-2 exists.

## §79 Architecture §15.8 (D-063 venue profiles): mic limit (b) vs louder venues (architect question)
**Not as proposed.** "Lower the mic gain and use its cal" raises the SPL of the (b) backstop by every dB of gain removed. (b) at 18 dB gain (≈ 87 dB SPL) is ≈ one 7 W top at Pe_max at 3 m (§77/§78), and it is the only fast guard against REAPER-side jumps on operator-only attestation. Conditions:
- (1) Louder-than-room profiles need a valid cal for the *current* gain. (b) is defined in SPL = min(the venue's upper value + a small margin, 115) and converted to dBFS via the cal, so the gain can't move it silently.
- (2) It is never above the rig-derived Pe_max-equivalent mic level (R-2, §78). If that isn't evaluable, the room profile applies.
- (3) hall/large only with a chain-check attestation and live follow-up (R-1), never operator-only.
- (4) Agents never select a profile.
Without (1)–(3), v1 keeps (b) at −25 dBFS and the UI says louder venues aren't available yet.

## §80 D-064 operator override (architecture §16 draft): risks as owner questions, the not-overridable set, the agent barrier
**(1) Risk notes per rule (owner questions, not vetoes).** Numbers are for the owner rig.
- **Q1 cap raise-to:** above the tops' L_max (−14.06) with SAFE-2 also off means > 7 W. *Should a cap raise-to stay bounded by SAFE-2's L_max unless SAFE-2 is overridden separately, and should the dialog show L_max and the resulting watts?*
- **Q2 ramp disable:** an instant jump to the full level gives the acoustic watchdog no chance to act before full power. *Keep a minimum ramp (e.g. ≤ 6 dB/s) even under override?*
- **Q3 output-device disable (the most dangerous one):** it allows the USBStreamer directly, bypassing REAPER's −29.5 dB, ≈ 270 W at −20. The chain-gain constant is only valid for the BlackHole → REAPER path, so on another device SAFE-2 would *under*-estimate. *Should the device override automatically void the chain constant (SG-6 refuses confirmed drivers) unless SAFE-2 is also overridden, and be limited to ≤ −50 dBFS until a new ladder exists?*
- **Q4 channels raise-to:** other BlackHole channels feed other REAPER tracks (Eng HP, Mon Andi/Stage, Backing IEM). That is a **hearing risk to people wearing in-ears or headphones**, not to equipment. *Should the dialog list which REAPER tracks/people a channel reaches?*
- **Q5 signal types disable:** sweeps and sines concentrate sustained power at one frequency (thermal and excursion), and a sweep through a tweeter's band is far harsher than pink at the same RMS. *Should the protection HP and SAFE-2 still apply to them?*
- **Q6 stimulus protection HP disable:** full band into a tweeter or the 100 Hz-limited tops means excursion damage at modest levels. *Overridable only together with a hard level ceiling (e.g. ≤ −50 dBFS)?*
- **Q7 SAFE-2 disable:** a thermal limit. *Show L_max and Pe_max in the dialog?*
- **Q8 chain attestation disable:** no knowledge of the REAPER state (HZ-1, §76). One click on FX-bypass re-enables ReaVerb (§74). *Is the owner's visual check per start the accepted replacement?*
- **Q9 "run without ladder" disable:** it turns watchdog (c) off silently. **Q10 mic input rule disable:** a BlackHole/loopback "mic" makes (a)/(b)/(c) **watch our own output, not the room**, so the *whole acoustic watchdog* is blind while looking healthy. *The dialog must say "this turns off the acoustic watchdog".*
- **Q11 watchdog (a)/(b) disable:** with operator-only attestation they are the only fast guard against a REAPER jump (§78). *Should at least one fast acoustic or electrical layer always stay on?* See Q14.
- **Q12 ladder verdicts accept:** accepting `unexpected-speaker` means playing a program planned for a woofer into what the mic identified as a tweeter. *Overridable?*
- **Q13 hearing/venue raise-to:** see §79. A lower mic gain raises the limit silently.
- **Low-risk ones (data quality only):** measurement validity, verify plausibility, preview taps > 0 dB (taps are boosts: they raise the level), and export cut-only D-002. D-002 isn't playback safety, but a boosting filter exported to mugge raises levels there: *method or safety?*
- **Q14 combinations (the real danger):** each override is individually "understood", but cap + SAFE-2 + device + watchdog together remove every layer. *Should einmessen refuse a set of overrides that leaves no fast layer (gate peak trip, watchdog (a)/(b)) active? Should each additional override require its own assertion, and should a combination show the summed consequence?*
- **Q15 lifetime:** "until reload" can mean hours. *Should the dangerous overrides (cap, ramp, device, HP, SAFE-2, watchdog) expire after one program or N minutes, rather than per page session?*

**(2) The not-overridable set.** I agree with device no-fallback (sinkId), the rate mismatch, and provenance/branded renders/continuation handles. **Add:**
- the **gate dead-man heartbeat** and the **hidden-tab stop**: they exist for the moment the operator *can't* act, so nobody can meaningfully accept that risk in advance;
- the **single-instance lock**: two tabs mean double output and two governors;
- **STOP/rampDown integrity** and the **gate's own output peak trip** (E-90 −3 dBFS), as the last electrical layer;
- **policy integrity**: overrides live in the registry; `#policy` stays immutable (SP-1);
- the `?audio=live` guard.

**(3) Holes in WebAuthn as the agent barrier:**
- **H1 (critical if built as drafted):** `governor.overrides = {…}` as a plain or public object can be written directly from `page.evaluate`/the console, with no assertion at all. It must be a private field (`#overrides`), changed only by a grant method that verifies the assertion, plus a QE static check.
- **H2:** CDP's `WebAuthn.addVirtualAuthenticator({ isUserVerified: true, automaticPresenceSimulation: true })` is reachable from the playwright-mcp browser (`newCDPSession`) and both *registers* and *asserts* silently. "A deliberately registered credential" is one scripted call. Mitigation:
  - at registration, require `authenticatorAttachment === 'platform'` **and** verify a direct attestation from a known platform AAGUID/root (Apple/Windows) in-page. A virtual authenticator gives none or self attestation → refuse;
  - store the public key, and refuse when the stored key changes without a new attested registration.
- **H3:** in-page verification can itself be patched by script (evaluate can replace functions). That is accepted under the "mistakes, not manipulation" premise, but then it should be said plainly: **WebAuthn stops accidental clicks, not a scripted agent.** The CLAUDE.md rule ("agents never use overrides") remains the real barrier, enforced by the QE static check on agent code.
- **H4:** the Touch ID prompt is generic ("localhost wants to verify you"). An agent-triggered dialog could be approved by the owner by habit. Mitigation:
  - the typed confirmation and the assertion happen in one modal that names the rule;
  - the WebAuthn challenge includes the rule code;
  - no assertion request without a preceding human keyboard input in that dialog (`isTrusted` events).
- **H5:** the mcp Chrome profile may or may not have the platform authenticator. If it does, H4 applies to agent sessions too. Prefer: overrides unavailable when `navigator.webdriver`… (known unreliable, §17) or with `?agent=1`, as a label-plus-refusal, not only a label.

## §81 EE-1 + BUG-075 code review (/tmp/em/ee1.diff; AD re-run: ee1.test.js 9/9; adapter.js and safety-policy.js untouched against HEAD)
**OK with one condition.** Against §77:
- **W1 ✓:** the switch exists only when `ladderStepInfo(ladder)` recognises an engine-issued, branded ladder step handle. Otherwise `setRelativeWatch` is undefined and no 'relative' message is posted.
  - The webaudio closure also checks `playing === session`.
  - The gate port's 'relative' message is unauthenticated, at the same trust level as expect/hold/probe, and the port lives only in the adapter closure. Accepted.
- **W2 ✓:** each play posts 'arm', so gate-core.arm → wd.arm → reset → `relSuspended = false`, then the expectation, then (ladder only) the suspension. The messages are ordered on one port, and the sim creates a fresh wd per chain. A test covers it.
- **W3 ✓:** the re-enable at present && m ≥ +10 per check; the test shows a +20 dB step at m ≈ −0.5 stopped within ≤ 3 s.
- **W4 ✓:** only rule (c) reads `relSuspended`. (a), (b), (d), the gate peak, the heartbeat and the governor are untouched, and hold accumulation continues.
- **W5 ✓:** p95 comes from the ladder's silent ambient pre-capture (0.1 s windows). The additive form P_c + p95 is ≤ 3 dB more lenient than max(), still capped by (b): **accepted** (the AE may tighten it).
- **W6 ✓:** labels are 'sudden-onset' only on a coherent jump (short windows at the trip, with the e(Z) tolerance), else 'watchdog-tripped' with cause room-transient.
- **W7 ✓:** the live replay, L2a (bursts → no stop), L2b (above −25 → stop), measurements keep (c), a non-ladder handle has no switch, L3a/L3b.
- **J-1 (medium, the condition):** the **joint step keeps (c) suspended for its entire duration** ("each channel was judged alone"). The joint step is the loudest ladder program (all channels at their confirmed levels at once), and today's attestation is operator-only (HZ-1). Its coherent onset/slope still runs and (a)/(b) stay, but (c), the fast relative guard, never comes back, even when the sum clearly dominates.
  - **Fix:** apply the same rule to the joint step on the joint presence (present && m ≥ +10 → (c) on). That is a small change.
  - **Otherwise** the owner explicitly accepts, for today's rerun, that the joint step runs without (c).

## §82 Architecture §17 trust model: chain data per setup in WebAuthn-approved local records instead of code constants
**Acceptable in principle**, because it is fail-safe on unknown: unknown → SG-6 / −50 / ladder first. It replaces an *AD-reviewed number in git* with an *owner-approved number in IDB*, so these must also hold:
- **T1 (verify at use, not at approval):** the record carries a WebAuthn signature over {outputKey, gains per out, chainReferenceSha, attestation path, policy cap, record version, approvedAt}. The engine verifies it against the **attested** platform key (§80 H2) **every time** it loads or arms. A stored "approved: true" flag is worthless, because page script can write IDB.
- **T2, the direction is inverted in the draft:** for SAFE-2 the gain is an *upper bound*, so a **higher** gain is the *safe* direction (lower L_max). The dangerous approval is a **lower** gain than before, because it allows more power. So: a lower gain (or a first approval) needs a fresh ladder plus T4; a higher gain can be approved without one. *Owner question: is that the intended reading?*
- **T3, the first hop only:** outputKey names the *first hop* only (BlackHole → REAPER). The same outputKey can lead to a different amp or speaker downstream, e.g. another venue, another amp, or the knob turned. So the record must also be bound to the chain reference sha (REAPER state, where a harness exists), and **the downstream hardware is only verifiable acoustically.**
- **T4 (acoustic consistency, every session before the record is used above −35):** the ladder's coherent acoustic gain per output plus the driver's confirmed sensitivity implies an electrical gain. If that implied gain is above the recorded one by > X dB (an AE number) → the record is voided for the session (SG-6). This is the only independent check against an under-entered value or a changed amp, now that the AD no longer reviews the number.
- **T5, value provenance:** where does the number come from without a code review? A typed value is error-prone (DAC V_FS, amp gain, REAPER). *Owner question: computed by a tool where one exists (the harness), typed only with a shown derivation (V_FS, amp gain, path dB → total) and the resulting L_max in W per driver in the dialog?*
- **T6, replay:** an older approved record with a *lower* gain, re-inserted (restore, a copied profile), still has a valid signature. Platform authenticators often report signCount 0, so the counter can't be relied on. That is accepted under the "mistakes, not manipulation" premise. Keep the record version in the signed payload, and refuse a version lower than the highest seen in this profile. *Owner question: is that enough?*
- **T7, the attestation path:** if it becomes per-setup data, it must stay **same-origin, a fixed pattern** (e.g. `tests/live/out/*.json` or a configured relative path). Never an absolute URL, because a foreign GO must be impossible.
- **T8, agents:** they use records and never create or approve them (QE static check: no agent code calls the approve API; the approve API requires the assertion). Records are per browser profile, so the **playwright-mcp profile has none**, and agent runs above −35 need the owner to approve inside the agent profile. That is the §80 H4/H5 prompt-fatigue risk. *Owner question: approve in the agent profile, or keep agent runs ≤ −35 / constant-free?*

## §83 Review checklist R9 (owner rule in CLAUDE.md: "NEVER let my setup leak into the code")
- **R9, applied to every diff from now on:** no owner-rig value in code, policy constants, defaults, specs or UI texts. That covers:
  - her REAPER fingerprint or sha;
  - per-output gains;
  - device names (BlackHole, USBStreamer, ADA8200, UMIK);
  - channel maps;
  - crossover or protection-HP values (200/100 Hz);
  - Pe_max/Z of her drivers;
  - fader values.
  These live only in local per-setup profile data, and tests use fixtures. A diff that adds one is a finding (high when it changes a safety decision, otherwise medium).
- **Known instances in safety-policy.js right now** (BUG-079 class; for the PM/architect, not new findings by me): `outputLabels ^BlackHole 16ch…`, `requiredMaxChannelCount 16`, `chainReferenceSha`, `chainReferenceGainDbByOut`, and `micInputRule.denyLabelPatterns ['^BlackHole']`.
  - The last one is a generic "no loopback mic" rule, but it names one product.
  - **Safety note for their removal:** each of them is currently a *guard*. Moving them to per-setup data must keep the guard behaviour: unknown → refuse / SG-6 / −50, never "no restriction" (§82 T1–T8).
- **J-1 closed (/tmp/em/j1.diff; tiers pass per worker-engine):**
  - the joint step uses the same re-enable rule;
  - the test is discriminating: (c) is observed active after joint presence, and a +20 dB joint-only step is stopped in 0.45 s;
  - the probes add `relativeActive` read-only, and the sim `gainStep.kind` is a sim-only hook;
  - R9: no rig values.
  - **Caveat (joint m from the full-band ambient against the 40 Hz–5 kHz coherent level → m reads low → (c) re-enables later):** (c) is on by ≈ −38 per channel, i.e. before the high-power part of the ramp (up to −20). That is acceptable for today. **JA-1 (low):** a band-matched joint ambient as a follow-up.
  - The telemetry's `p.relativeActive !== false` shows "active" when unknown. That is display only (low), but it would be more honest as null.
  **§81 has no open conditions. EE-1 + BUG-075 + J-1: GO for the rerun.**

## §84 GOAL (one Main L measurement, the owner does start + one attestation): review criteria for items (1)–(3), set in advance
- **(1) D-063 ladder loudness stop** (75 dB SPL with a plausible cal, else room + X, or the cap, whichever comes first): **safe in direction**, because it only stops *earlier*. Conditions:
  - **LS-1:** it is an additional early stop that never raises any limit or skips any other rule;
  - **LS-2:** "plausible cal" means cal-to-chain consistency (item 2). With an implausible cal it falls back to room + X, never to "no SPL stop";
  - **LS-3:** the confirmed level stays the stop level (HOLD-1 unchanged);
  - **LS-4:** R9, so 75 dB SPL and X are product defaults from the spec, not the owner's values.
- **(2) Mic plausibility:** **safety-relevant, not only a warning.** A mic reading d dB low weakens the dBFS-based absolute backstops (a)/(b) by d dB in real SPL, the same effect as lowering the gain (§79). With d = 10–20, (b) moves from ≈ 87 to ≈ 97–107 dB SPL, i.e. beyond the tops' Pe_max at 3 m. With the owner's operator-only attestation (HZ-1) that is the fast guard against a REAPER jump. Conditions:
  - **MP-1:** estimate d from the ladder's coherent acoustic gain against the expectation (the chain-gain constant + confirmed sensitivity + distance, an AE formula), or from the cal-to-measured comparison;
  - **MP-2:** if d ≥ 6 dB (an AE number), **tighten** (a)/(b) by min(d, 15) dB for this session, which keeps the backstop SPL-constant, **or** refuse above −35 without a chain-check attestation. Never just warn;
  - **MP-3:** a mic reading *high* never loosens anything;
  - **MP-4:** the warning text names the effect ("the microphone reads quieter than expected, so safety limits were tightened").
- **(3) Block-wise robustness of the measurement (E-92 measurement row):** OK **as analysis only**: reject or repair blocks hit by room bursts in the captured data. Conditions:
  - **BR-1:** no change to watchdog (a)/(b)/(d), and a trip still stops the program (R-4);
  - **BR-2:** measurement (c) stays broadband with the BUG-075 p95 floor. Coherent-only (c) for measurements (W-c) waits for R-1…R-3 (§78);
  - **BR-3:** rejected blocks are counted and shown, and a measurement with too few good blocks is 'poor' or refused, never silently passed;
  - **BR-4:** a burst that is actually *our* chain changing (a coherent jump) must not be "repaired away". Coherent level changes between blocks above the e(Z) tolerance → a stop or 'invalid', not rejection.
- **Dress rehearsal gate:** good. It must include the **fault** cases too, not only the false-stop cases:
  - L3a amp wake;
  - L3b chain step;
  - L5 dead path;
  - L4 wrong speaker;
  - a +12 dB step during the *measurement*;
  - the mic 15 dB low (MP-2 tightening active).
  All must still stop or flag. Robustness must not buy a pass by hiding faults.

## §85 Owner-flow decisions (team-lead, D-061/D-064): OP-1/OP-2 deferred; one operator attestation per Main L ladder + measurement sequence
Recorded. Owner notes, not blockers, to be checked with item (1):
- **N1:** the low-margin warning text itself tells the user to "raise the amplifier gain a little" or "move the mic closer". If she follows it *between* ladder and measurement, the attestation is still valid.
  - **What still holds:** electrically it's bounded, because the chain constant assumes a full knob. Acoustically, measurement (c) catches only > +10 dB.
  - **Proposal:** the "I changed the amplifier gain" control and any mic or input change also **clear the attestation** (they already invalidate the ladder reference).
- **N2:** a REAPER change inside the ≤ 10 min window is not seen (HZ-1). The hands-off rule covers it.
- **N3, scope:** the attestation must be bound to *this* sequence: the same outputs set **and** the ladder handle it was used with. It must also be cleared by **any stop code** (ladder failure, watchdog trip, refusal), not only STOP or disarm. Otherwise a failed ladder plus "Repeat" within 10 min reuses it without a fresh look, after something just went wrong.
- **N4:** the UI shows the remaining validity ("attested for Main L, 7 min left"), so the owner knows what her one click covers.

## §86 E-93 review (engine-spec v1.85, AE)
- **(1) Loudness stop: OK.**
  - LS-1 ✓: an additional stop only, and SPL never raises a dBFS value.
  - LS-2 ✓: with mic-reads-low the relative mode applies (m ≥ +30, today's behaviour).
  - LS-3 ✓.
  - LS-4: 75/85/81 are product defaults ✓.
  - A mic reading low but passing the test would aim too loud in SPL. That is bounded by the **electrical** cap and SAFE-2, which aren't affected by mic error, so it's acceptable.
- **(2) Mic plausibility, warning only: one condition (MP-2).**
  - Test (i), the self-noise test, is sound: any electronic attenuation after the capsule scales its self-noise, and the macOS input volume is digital, after the ADC. But "SPL mode off" is the only effect.
  - **The risk:** the dBFS absolute backstops (a)/(b) then sit x dB higher in real SPL. With x = 15, (b) moves from ≈ 87 to ≈ 102 dB SPL.
  - **Where it matters:** m-based logic is unaffected (room and signal scale alike). The exposure is the ladder window where (c) is suspended (m < +10), under operator-only attestation (HZ-1). There, a REAPER step to ≈ 100 W (+23 dB at −20 ≈ 98.6 dB SPL at 3 m) would not trip (b) at 102. It would be caught only by the (c) re-enable or the coherent onset after ≈ 1–3 s, which means excursion damage on the tops. With a correctly reading mic, (b) catches it in 300 ms.
  - **MP-2 (condition, no block, no new false stops):** when test (i) gives x ≥ 6 dB, **tighten (a)/(b) by min(x, 15) dB for the session** (not from test (ii)). Because the room and our signal read x dB low too, the tightened thresholds sit at the *same real SPL*, so no extra false stops arise. Otherwise the owner explicitly accepts this residual.
  - **The rehearsal shows the issue:** its door burst "RMS −30 dBFS, below the E-14b triggers" is below the triggers *only because* the mic reads 15 dB low. That is ≈ −15 dBFS-equivalent, ≈ 97 dB SPL, and it would trip (b) on a correctly reading mic. With MP-2 the rehearsal expectation for that burst becomes an E-14b stop, as R-4 intends. Use a door burst that is below the triggers in **real** SPL.
  - **R9:** `selfNoiseHfDbfs` measured on the owner's unit is *unit data*. It goes in the local mic/cal profile, keyed by the cal file or mic identity, not as a code constant. A product table may hold only a model default.
- **(3) Block robustness: one condition (BR-4).**
  - BR-1/BR-2 ✓ (E-14b and measurement (c) unchanged). BR-3 ✓ (counted and shown, with info outcomes).
  - **BR-4:** the burst test works on the *residual*. **A real chain change mid-measurement** (an amp knob or REAPER fader +6 dB, or a protection limiter kicking in) also makes a large residual. It would be flagged as a "burst", rejected and re-taken, so the fault would be **repaired away**, and the re-take would even continue at the changed chain.
  - **Required:** before rejecting a disturbed block, compare its per-channel coherent gain (the block's H against H̄ over the accepted blocks, band 200 Hz–8 kHz) with the others. A change beyond ±(1 dB + e(Z)) consistently across the band → **stop / 'chain-changed'** (or invalid), never a re-take. Only an inconsistent, narrow-in-time residual counts as a room burst.
  - The re-take as a branded continuation (CC), within maxDurationS/180 s and with the expectation unchanged, is OK.
- **§86 accepted by the AE (E-93 v1.87):** MP-2 tightens (a)/(b) by min(d, 15) from test (i), or by a fixed 10 dB from the fallback (ii) (the team-lead's value). R9: self-noise is unit data. The rehearsal now uses real-level bursts. BR-4 checks the coherent gain before any rejection → 'chain-changed-during-run'. **Closed.**
  - **Residual (team-lead's call, recorded):** the 10 dB fallback against a real 15–20 dB deficit leaves 5–10 dB of shift: (b) sits at ≈ 92–97 dB SPL.
  - **A bigger gap: test (ii) only fires below 22 dB(A).** With test (i) off until her unit is measured, a 15 dB-low mic in a normal 35–40 dB(A) room reads 20–25 dB(A). At ≈ 25 that is only the 22–28 "info" band, so **there is no tightening at all**.
  - **Recommendation:** have the QE measure her UMIK's self-noise *before* the GOAL session. It is read-only and silent, and it activates test (i). That makes MP-2 effective without depending on the room. Otherwise the session's (b) backstop may be up to the full deficit too high, which is the owner's risk under HZ-1.
- **v1.88:** the MP-2 room fallback is now 15 dB (team-lead), so the 5–10 dB residual is closed for deficits ≤ 15 dB. **Still open, as a recommendation:** the fallback fires only below 22 dB(A), so in a normal 35–40 dB(A) room a low mic isn't detected until her unit's self-noise is measured (test (i)).
- **v1.89:** without a unit hiss value, the 15 dB tightening applies below 28 dB(A). The owner's room is ≈ 29.6, just above that. **The AD prefers unconditional tightening until her hiss is measured.** It costs only false stops on loud room events if the mic actually reads correctly. A threshold of < 32 is arbitrary and fails silently. Measuring the hiss beforehand remains the clean fix.
- **v1.90 (team-lead):** unconditional 15 dB tightening until the hiss is measured, plus a new **'mic-headroom'** stop: the ladder stops rising at broadband RMS ≥ the active (b) − 6 dB. **OK.**
  - It is an additional stop that only lowers or holds (LS-1, HOLD-1 holdAt lowers only), so its worst case is an earlier confirm with less margin. The Z-gate then decides: chain-too-quiet or low-margin.
  - Measurements at ≤ the confirmed level keep ≥ 6 dB of headroom below (b).
  - Room events during the measurement can still trip the tightened (b). That costs availability only, as intended.
  - **Spec side closed.** It still needs the code review when worker-engine delivers.

## §87 Process change (PM, the owner's "24 hours to M6", target 2026-12-25 ≈ 17:30 UTC)
- **AD scope from now on:** only changes touching speaker or hearing protection (governor, gate, watchdog, policy, attestation, levels), on demand. Design, UI and docs go through the CM with tiers green and no AD loop.
- **S1 priority:** the E-93 amendment code (MP-2 tightening incl. v1.90 unconditional + mic-headroom, BR-4) and the one-attestation handover (§85 N1–N4).
- **S2/S3, safety-touching items to expect:**
  - the joint step and multi-position runs: per-position re-ladder? Does the attestation scope cover position changes?
  - the full D-063 SPL target and venue profiles (§79 conditions 1–4 apply).
- **Standing review checklist:** R1–R9, W1–W7, EE-1, MP-2, BR-4, §85 N3.

## §88 E-94/E-95 ⚑ review (engine-spec v1.91)
- **JS-1 (condition):** the joint ramp starts "from their confirmed levels − 10·log10 n". That is a start far above the strictRamp floor: confirmed −25, n = 3 → −29.8 per channel, while the governor allows −50 − 10·log10 n (RA-7). "RA-1/RA-7 unchanged" contradicts it. **The governor's `#allowedStartDb` stays authoritative:** under strictRamp the joint step ramps from the floor (−50 − 10·log10 n); no joint exemption. If a faster joint start is wanted, that needs its own decision plus AD review (it loosens D-050).
- **Joint mic headroom** on the broadband sum, lowering every channel equally: OK (it only lowers). **(c) on the power sum:** OK, unchanged.
- **Position check:**
  - **Closer positions** (louder at the mic): fail-safe. (c) trips at +10, the tightened (b) earlier, and `+6 dB` gives info. Measurement programs still ramp from −50 (D-050), so (c) trips *during* the ramp, before full level. **So one ladder per session is enough for closer positions** (availability cost only).
  - **PC-1 (condition, the real hole): *farther or quieter* positions.** The (c) expectation comes from the ladder position. At a position Y dB quieter, a fault must exceed expected + 10 + Y. With 'position-quieter' (< −10) that is ≥ +20 dB, so (c) is effectively weakened by Y.
  - **Fix:** after the 2 s position check (Z-gated), set the (c) expectation to **min(the ladder-scaled one, the measured coherent level at this position + the reverb share)**, i.e. **tighten only, never raise**. If Z is too low for the check, keep the ladder expectation and set info 'position-unverified'.
  - The 10-min attestation window (§85) may expire across several positions. Then a re-attest is needed, which is fine and intended.
- **E-95 hearing:**
  - the total power sum + 3 dB, the provisional −4 / verified −1, and louder profiles gated by §15.8 conditions 1–4 and R-1/R-2: **OK**;
  - the absolute 115 dB SPL is a product hearing constant, not a rig value (R9 ✓).
  - **Owner questions:**
    - **HQ-1, dose:** 100 dB(A) ≈ 15 min/day, 105 ≈ 4.7 min and 110 ≈ 1.5 min (NIOSH). Hall/large measurement runs (minutes per position, times positions) can exceed the daily dose for people in the room. Show a cumulative session dose for profiles above room, and stop or warn at 100 %?
    - **HQ-2:** the mic SPL ≠ the SPL at a person standing near a speaker (which can be ≫). Should the hearing notice say so?
- **AE v1.93:**
  - JS-1 accepted: the joint start follows the governor's allowed start.
  - PC-1 accepted: (c) is lowered by max(0, Y − e(Z)), tighten only, with the p95 floor kept and low Z → 'position-unverified'.
  - **Spec closed**; the code review follows on delivery.
  - HQ-1 (a session dose above 'room': warning at 50 %, no new program at 100 % without a D-064 override) and HQ-2 (the distance note) are the AE's recommendations. **The AD agrees.** They are owner decisions.

## §89 Architecture §15.9 input-only swap (mic-vs-mic R → D → R, arming kept)
- **(1) Is the re-baselined watchdog enough?** Not by itself.
  - **The problem:** a re-baseline from D's own pre-capture and first coherent readings **absorbs any chain change made during or around the swap**, e.g. a REAPER touch while silent. It becomes D's baseline, so (c) is blind to it for the whole D take.
  - **Why it's indistinguishable:** a chain change and D's unknown sensitivity look the same in D's first readings (one equation, two unknowns).
  - **Bounds:** the electrical exposure is identical to R1's (same levels, cap, SAFE-2), so the residual is the HZ-1 class, bounded electrically for the D take's duration. Acceptable with:
    - **MS-1 (mandatory post-hoc):** R2 must match R1 per channel on the coherent level (±(1 dB + e(Z))). Otherwise the whole sequence gets 'chain-changed-during-run', and D's data is discarded, never used.
    - **MS-2 (D's absolute limits, tighten only):** from D's early coherent readings against R1 at the same electrical level, k = C_D − C_R1.
      - If k < 0 (D reads lower): (a)/(b) and the (c) expectation for D shift down by |k|, which is SPL-constant.
      - If k > 0: keep R's dBFS thresholds (possible false trips only). **Never loosen by k**, because a chain that got louder would show up as k > 0 and would otherwise be masked.
      - Without enough Z for k: the unconditional MP-2 tightening (15 dB) for D.
- **(2) WD-2 on swap: yes, re-run in full:** explicit, ≠ output device, not a loopback, ambient ≥ −110, deviceId verified, raw input (SP-6 flags false). Plus (d) mic-silent/lost, active from the first quantum of D.
- **(3) More:**
  - **MS-3:** `swapInput` is **engine-bound** to a mic-vs-mic sequence handle (branded, like the ladder handles). It is never a general API; otherwise "keep arming on input change" becomes a general bypass of "a device change disarms". Calls outside the sequence → refuse and disarm.
  - **MS-4:** the swap happens only while silent: nothing scheduled, no continuation pending.
  - **MS-5:** the replay handle uses the exact R1 levels per channel with no rise, and is single-use per take (D, R2). The trims can only lower.
  - **MS-6:** the sequence attestation (§85) covers R1–D–R2 inside the 10 min, or a re-attest. Any stop code clears it (N3).
  - **MS-7:** R9 holds: nothing rig-specific (mic models come from profiles).

## §90 S1 gate review: seq.diff, goal.diff, hp100.diff
- **seq.diff (US-020, one scoped sequence attestation): OK** against §85 N1–N4.
  - **Scope:** it is bound to the outputs set (policy channels only), the deviceKey and the armed identity (an input change → device-changed). It covers only kind pink / pink-set / plan, never preview or live-TF, and is not consumed per start.
  - **Clearing:** STOP/disarm (clearChainAttestation), every refusal (`fail`), a topology change, other outputs, expiry (10 min), ladder failure (`ladder-${code}`), 'gain-changed', and any measurement not 'ok'.
  - **Display:** `sequenceAttestation` with the remaining time (N4).
  - `endSequenceAttestation` is public, but it can only *clear*. Fine.
  - Not bound to a specific ladder handle (my N3 suggestion). That is acceptable, because every failure clears it.
- **goal.diff (E-93 stops + the mic check): OK with one condition.**
  - **MP-2 ✓:**
    - (a)/(b) are tightened by min(d, 15), and by 15 unconditionally without the unit's hiss value (v1.90);
    - it only goes up (`Math.max`), lives in the governor (`#micTightenDb`), and is posted to the gate on every play before the expectation;
    - the ladder's own hard stops (−10 peak / −25 RMS) are tightened too;
    - relative mode applies unless d is known and fine.
  - The LS stops (target, hearing, coherent margin, mic-headroom) only trigger the early stop/hold ✓. R9 ✓: the hiss is from the local `micCal` profile.
  - **RT-1 (medium, the condition):** `governor.resetMicTightening()` is a **public** method, documented "adapters only". Any page code calling it mid-session sets the tightening back to 0, and the next play posts `tighten 0` to the gate. That is a silent loosening of MP-2 by up to 15 dB.
    - **Fix:** either make it effective only when no audio session is open (refuse while open or armed), or move it to the adapter-internal path (a symbol or closure-provided capability).
    - Plus a QE static check: only `io/webaudio.js` and `io/sim.js` reference it.
  - **BR-4 / block robustness:** not in this diff (item 3 deferred), so nothing to review. The rehearsal fault "+12 dB during the measurement → 'ok'" follows from that.
- **hp100.diff (BUG-082):** analysis only (the drift band from hpHz/1.5). Not a protection change, so outside AD scope. It looks right.
- **Team-lead's call on "+12 dB during the measurement" as an S2 gate: accepted.** The condition is that S1 stays at ≤ −30 dBFS planned. That is engine-enforced through the ladder top (min(planned + trim, cap)) plus 'level-above-confirmed'. If the owner raises the planned level to −20 in S1, +12 dB is ≈ 7 W into the tops, undetected (owner note).

## §91 E-94 v1.94 ⚑ (+12 dB step inside the measurement's strictRamp)
- **(1) A coherent real-time 'position-much-louder' stop** (> +10 dB, within 2 s of reaching the level): **OK for S1.** The S1 level is ≤ −30 planned, so a +12 dB step is ≈ 0.7 W on the tops. The stop must go through the normal stop path (rampDown/STOP, latched, the sequence attestation cleared), not only set a flag.
- **PS-1 (condition for S2/S3, when levels can reach the −20 cap):**
  - **The gap:** the check starts only *after* the level is reached. A step early in the ≈ 50 s ramp (−50 → −20) then plays at rising power, up to ≈ 7 W at the top, for the rest of the ramp plus 2 s.
  - **Fix:** run the same coherent comparison **during the ramp**, against the expectation scaled to the ramp envelope (like the ladder's streaming checks, the E-70e onset/slope with the e(Z) tolerance). Stop when it exceeds +10 dB.
- **(2) Post-hoc 'chain-changed-since-ladder'** with the ladder's own matched filter, T = 3 + e + e at the MLP and 10 dB elsewhere → invalid plus the attestation ended: **OK.**
- **Known limit, +6…+10 dB at a non-MLP position:** accepted. It is bounded below Pe_max: +10 dB at −20 ≈ 4.5 W < 7 W on the tops.
- **§91 accepted (AE v1.95):** 'position-much-louder' uses the latched stop path with the attestation cleared. PS-1: a coherent comparison during the measurement ramp (envelope-scaled, Z ≥ Z_slope, stop above +10 + e(Z)), with no judgement while absent. A step while still absent is judged at the first present check against the scaled expectation, and measurement (c) (broadband) stays active throughout, so there is no gap. **Spec closed**; the code review comes on delivery (PS-1 before S2/S3).

## §92 Architecture §3.1 / D-065: arming without a speaker description (black-box topology)
- **Routing intent of BUG-033 kept:** unselected outputs are refused, and an empty selection can't arm.
- **Protection intent not kept:**
  - with required HP 0 and SAFE-2 n/a, full-band pink can reach the −20 cap into an undeclared tweeter or 7 W top;
  - the ladder's identity rule for "full" (D ≤ +15) checks only for *too much bass*, so a tweeter passes.
- **Condition:**
  - **BB-1:** black-box outputs are capped at ≤ −35 dBFS (the unattested region) until a speaker description exists;
  - **BB-2:** the ladder gets an HF-only check (a tweeter-like response, e.g. C(1–4 kHz) − C(40–120 Hz) above an AE threshold *and* no presence in the low band) → `unexpected-speaker`.
  Thresholds per the AE.
- **RT-1 closed (/tmp/em/rt1.diff):**
  - `resetMicTightening()` is a no-op while armed, with a discriminating test and a static check limiting callers to the adapters/sim.
  - Disarmed-but-open is covered by the static check. After a trip-disarm the ladder handle is stale, so a new ladder means a new mic check, which tightens again.
  - **S1 is green** per §90.

## §93 worker-ui: the ladder service passes the session micCal (ladder.js run())
**OK.** It passes the cal only when its id === `session.setup.micCalId` (the dock/Analyze rule). Effects:
- with a cal but without `selfNoiseHfDbfs`, d is unknown, so the unconditional 15 dB tightening and relative mode stay (calOk needs d);
- with a cal carrying the unit's hiss value, MP-2 works as specified, so tightening is relaxed only when the hiss test says the mic reads correctly;
- the hearing max and target cap come from the engine. Nothing loosens without the unit hiss value.
- **Residual (low):** a hiss value from another unit's profile would mis-set d. It is bound to the session's cal id, so that is acceptable.

## §94 worker-ui lane/ui: the D-063 loudness UI (targetSplDb), reviewed in ~/hacks/einmessen-wt/ui
**OK.**
- `targetSplDb` can only make the ladder stop *earlier* (LS-1). The engine caps it at its own hearing max (85/81), and the target is honoured only when the engine's *own* mic check gives calOk (d known and not low). So a UI mode mismatch is harmless. For example, before the first ladder `micCheck` is null and the UI shows SPL mode, but the engine stays relative without the hiss value.
- The rise is still bounded by the planned "Highest digital level", the cap, SAFE-2 and E-14b.
- Hall and Large are disabled with a reason (§79) ✓. There is no URL or settings path ✓. R9 ✓: 75/85/95/105/110 are product defaults.
- **The "Highest digital level" default, −45 vs the UX's −35:** both stay in the unattested region (≤ −35, no chain attestation needed). −45 is stricter, so its only cost is margin. It is an AE/owner choice, with no safety objection either way.
- **Low:** the Room text says "stops at 95", while today's engine stops at the hearing max 85 (81 provisional) plus 3 dB coherent. The engine is stricter, so it is safe, but the text should match the engine (UX).
- **Addendum, LEVEL_DEFAULT −45 → −35 (AE ruling, ux-spec v1.113): OK.**
  - −35 is exactly the attestation boundary (attestation only *above* −35 + 1e-9), so the default needs no attestation.
  - The ladder still starts at −50 and ramps at 0.6 dB/s.
  - The reload clamp min(stored, −35, cap) means a stored louder level never comes back silently.

## §95 FYI: e26b.diff (the pairSlip band from channel 0's hpHz/1.5), analysis only
Outside AD scope (no output path). One method note for the AE, not a safety item: the band follows **channel 0's** HP only. In a multi-channel plan where another channel has a higher HP than channel 0, that channel's stop band would still be inside the slip correlation. Taking max(hpHz)/1.5 over the channels in the pair might be more robust.

## §96 worker-ui: meta.atLadderPosition = position.isMlp (lane/ui)
**OK for safety:** it only tightens (3 dB + e(Z) instead of 10 dB), and the engine's default stays 10.
- **Low (correctness, AE/worker-engine):** "is the MLP" ≠ "the ladder ran here". If the ladder ran at another position:
  - at the MLP the tight tolerance compares against an expectation from elsewhere, giving false 'chain-changed', which is the safe direction;
  - at the real ladder position the loose 10 dB applies, which is the known +6…+10 limit.
- **Better:** the ladder handle records its positionId, and atLadderPosition = (position.id === handle.positionId), derived in the engine rather than passed by the UI.

## §97 S2 engine package ⚑ review (/tmp/em/s2-lane.patch; ~/hacks/einmessen-wt/engine-s2; AD re-run: position-watch + joint-e94 + blackbox 13/13)
**OK with one condition (BB-3).**
- **1. Position stop / PS-1 ✓:**
  - `tripCoherent(reason)` accepts only reasons in COHERENT_TRIP_REASONS (else it throws). It can only *stop*.
  - WebAudio posts gate `stop 'watchdog:<reason>'`, so the gate latches its fade and its 'tripped' handler disarms, which clears the attestation and renews the token. The sim uses the same latched path.
  - The check runs during the ramp (> exp + 10 + e(Z)) and in the first window at the run level.
- **2. PC-1 ✓:** `lowerSignalExpectation` only lowers the signal part of an env expectation (db > 0, ≤ 60, monotonic), and the room floor stays. It exists for plan programs only and is reset at the next arm. A 60 dB lowering only makes (c) stricter.
- **3. Post-hoc chain-changed-since-ladder ✓:** → invalid, with the attestation ended through the N1 path.
- **4. Joint ✓:**
  - the per-channel joint-nonlinear check;
  - the sum-headroom early stop lowers all levels equally (HOLD-1, lower only);
  - planParts refuses a measurement above the headroom-limited set's levels.
- **5. BB-1 ✓ in the governor:**
  - −35 is enforced in check() (declared level) and for previews (1 s RMS + 0.5);
  - 'no-outputs-selected';
  - riskIncrease: black-box → described → disarm;
  - the ladder top uses `outputCapDbfs`.
- **BB-3 (medium, the condition):** "black-box" is decided by `driver.blackBox === true`, a flag **supplied by the caller's topology**. `blackBoxTopology()` is a contracts helper the UI calls, while the engine never derives it itself.
  - **The risk:** a topology without that flag, e.g. a UI path that builds "one full-range driver per output" without the helper, or an imported or old session, is treated as **described**. That gives the −20 cap with required HP 0, i.e. exactly the §92 hazard.
  - **Fix (fail-safe default):** invert the default. A driver counts as described only if it carries an explicit user-description marker set by the routing editor (e.g. `described: true`, or any confirmed protection or way data entered by the user). Otherwise it is black-box. Alternatively, arm(null) makes the engine build the black-box topology itself, and topologies without the marker are refused.
  - **Test:** a topology of full-range drivers with no flag and no protection data → capped at −35.
- **6. BB-2 ✓:** the HF-only check is immediate at −40 (stricter than spec, AE OK).
- **7. Non-⚑:** not reviewed (US-023 tap, §96 positionId).

## §98 Tonight's hotfix pre-criteria (team-lead)
- **(a) E-14b (a)/(b) judged only while playing: OK in principle**, because an idle trip has nothing of ours to stop and only stales the ladder (D-062). Conditions:
  - "playing" begins at the gate arm/schedule of a program, not at the first audible sample;
  - it ends at endFrame + fade + the max chain latency (≥ 1.5 s, the E-70c lag range), and includes holds and continuations;
  - idle levels are still logged (telemetry).
- **(b) The sequence covering the whole ladder plan (L → R → Sub → joint) + the following measurement: OK.** ≈ 4 min + ≈ 2 min ≤ 10 min. The scope is the union of the plan's outputs, fixed at attestation, and N1–N4 are unchanged.

## §99 FYI: the capture replay de-dup hotfix (/tmp/em/dup.diff)
**No objection.**
- It drops only overlapping frame ranges of whole 128-frame quanta (≤ 8) whose samples are **bit-identical**, i.e. the same frames delivered twice. Everything else is still a capture-gap abort, and nothing is filled.
- Analysis capture only. The watchdog is fed separately: a browser replay there would double-count energy, which is conservative.
- Low: an all-zero quantum (digital silence) replayed is identical too. Dropping it is still correct, because the frames are the same, and (d) mic-silent remains the guard.
- **hf2 OK:** `sequenceCovers(outs)` is read-only, apart from clearing on expiry, which is the safe direction. It only skips the ladder's silent wait, and the start still goes through check()/#takeAttestation. N1–N4 are unchanged.
- **hf3 OK, meets the §98 pre-criteria:**
  - **Active period:** arm → reset → `activeUntilS = Infinity`, so (a)/(b)/(c)/(d) are judged until the first 'active-until'. That is fail-safe, and a playback path that never posts it stays judged.
  - **End of the active period:** each scheduled chunk posts end + fade + 1.5 s on the same AudioContext clock as the gate's `currentTime`. It is monotonic (`max`), continuations extend it, STOP only makes the output shorter than the judged window, and holds lie inside the chunk.
  - **Idle:** the window RMS is still computed for telemetry. Ladder gaps between programs are idle by design (D-062).

## §100 BUG-091 idle auto-disarm (architect proposal)
**Agree:** N = 10 min, with nothing playing or scheduled → disarm, clearing statements and attestation. The output only, with the mic/analysis untouched. The timer is engine-held, and `noteActivity` can only postpone. Conditions:
- **ID-1 (agent activity):** Playwright/CDP clicks and keys are **trusted** events (`isTrusted: true`). An agent working in the page would keep the owner's armed output armed indefinitely, which is exactly BUG-091's scenario (owner asleep, agents busy).
  - **Fix:** `noteActivity` is ignored in agent sessions (`?agent=1`).
  - Better: count only input on the arming-relevant UI (the output band, STOP, the start controls), not arbitrary page input.
- **ID-2 (an absolute bound):** even with activity, re-confirm the arming statements after ≤ 60 min armed. *Owner question: N2 = 60 min?* The arming statements ("nobody near the speakers, the amp is safe") go stale with time, not with mouse moves.
- **ID-3 (not overridable):** this protects the case where the operator is *absent*, the same class as the dead-man and hidden-tab stop (§80 (2)). Nobody can meaningfully accept that risk in advance. If the owner insists on D-064, the override must expire with the session's attestation (Q15).
- **ID-4 (throttling):** background-tab timers are throttled (≈ 1/min), so the disarm may come up to ≈ 1 min late. That is acceptable; the hidden-tab stop already covers playing.

## §101 FYI BUG-088 (the ladder on a subset of speakers, worker-ui): no formal review needed
- **The engine invariant holds:** a measurement takes **one** run handle, and `planParts` refuses any played output not in `d.outs` (ladder.js l.830). So a multi-output measurement always rests on a ladder run that included all its outputs. With ≥ 2 outputs, that run had its joint step (sum headroom, and in S2 the planParts set-level refusal).
- Subsets can't be combined across handles. No level, cap or ramp change.

## §102 BUG-092 comparison scope (/tmp/em/bug092.patch): OK
- `safetyContentKey` excludes only the display fields (driver/input/speaker names, driver group) plus `trimDb`, which is compared increase-only.
- Everything else is compared exactly: outputs, ids, ways, bands, edges, routes incl. gain, protection/power data and the IC bindings (bound by driverId and outputKey, not by name), and the described marker.
- A lowered or equal trim keeps the state, which is consistent with v1.56 (handles stay valid for lowering trims). Any increase → clear/disarm.
- riskIncrease is unchanged, and the topology is still applied in every case.
- The tests cover both directions and the page path (red on main).

## §103 lane/engine-s2: a black-box 'sub' channel skips the HF-only check (team-lead request)
**Condition.** The claim "the sub identity rule stops a tweeter on a sub output" **doesn't hold** as built:
- identity (D = C(40–120) − C(1–4 kHz) ≥ +10) is judged only once `isPresent`, and for kind 'sub' presence is measured in the **sub band (40–120 Hz)**;
- a tweeter produces ~nothing there, so presence is never established and identity **never runs**;
- the channel ramps on to **−35** (the black-box cap) and only then stops with `ladder-no-signal`.
- **Meanwhile** the tweeter receives **full-band pink**, because there is no sub low-pass in the stimulus (grep: none), for the whole ≈ 25 s ramp from −50 to −35. That deep bass is exactly the hazard the HF-only text names. A wrong or imported 'sub' marking makes this a realistic path.
- **Required (SB-1)**, for black-box outputs the 'sub' kind is *unverified*. Run a sub-appropriate identity check **from the first check** (not from −40), on the HF band as well:
  - the 1–4 kHz band is present (Z ≥ 15, 2 consecutive) while the sub band is absent, **or** D < +10 → `unexpected-speaker` immediately;
  - confirmation of a black-box sub requires sub-band presence **and** D ≥ +10.
  - (The plain HF-only check would never pass for a real sub, which is presumably why it was skipped.)
- **Test:** a tweeter-like response (HP 2 kHz) on a black-box output marked 'sub' → stop at ≤ −45 dBFS, never ramping to −35.
- **Main (the freeze, 0103c0f + BUG-088 + BUG-092): the same gap class exists generically, but not for the owner's rig.**
  - **(i) The sub variant:** a tweeter on an output marked 'sub' is never present in 40–120 Hz, so it gets full-band pink up to the −35 no-signal stop.
  - **(ii) Worse, and main-only:** BB-1/BB-2 are S2-only. A tweeter on an output declared as a full-range 'main' with no protection data passes the main identity rule (D ≤ +15) and can ramp to the **−20 cap**.
  - **Owner's rig, tomorrow:** no HF-only drivers. The tops carry the confirmed 100 Hz HP (IC-bound). A tops ↔ sub swap gives the sub program (HP 22 Hz) into the tops only until the identity check at −40 (D < +10 → unexpected-speaker), ≈ 4–5 mW at the reference gain. **No pre-freeze condition for her session.** Owner note: the frozen build is safe only on rigs without a separately wired tweeter output, and S2 (BB-1/BB-2/BB-3/SB-1) is required before einmessen is used on any other rig.
- **SB-1 built (lane/engine-s2, ladder.js): OK.**
  - From the first check, not gated by presence: 1–4 kHz present 2 × while the sub band is absent, or D < +10 when both are measurable → unexpected-speaker.
  - The confirm needs sub presence and D ≥ +10. It applies to black-box outputs only.
  - The test (HP 2 kHz on a black-box 'sub' → stop, with the max level played ≤ −45) is red without SB-1. The AD re-ran the SB-1 test: pass. Regression 48/0 per worker-engine.
  - **Low (availability):** an early "D < +10 whenever measurable" at very low Z could false-stop a real sub in a noisy room. The default-room regression confirms, so this needs watching in the L1-rumble room (QE).
- **§103 low closed (QE, tests/sim/bb-sub-qe.test.js 5/5):** a real black-box sub confirms in the live-like room (pink, 1 Hz ±9 dB) and in the LF-rumble room (red, 0.5 Hz ±9 dB) at m ≈ +10/+15, with no false unexpected-speaker. A full-range speaker on that output is stopped from the first checks. The caveat (two rooms approximating the L1 room) is accepted. **§103 has no open AD items.**

## §104 The S2 merge resolution (b01733c on lane/engine-s2) in the 5 safety files: OK
- **Against main (a1d0d2a), what S2 adds:** exactly the §97-reviewed parts, i.e. COHERENT_TRIP_REASONS / `tripCoherent`, PC-1 `lowerSignalExpectation` (watchdog, gate-core, gate-worklet 'lower-signal', the plan-only playback method), and the display-only `outputLevelNow`.
- **Against the lane (15a1a5e), what main adds:** exactly the §98 hotfix 3: WATCHDOG_IDLE_TAIL_S, `setActiveUntil`/`isActive`, the idle early returns, gate 'active-until', and the per-chunk post in webaudio.
- **Union intact:**
  - `reset()` sets `activeUntilS = Infinity` (fail-safe after arm);
  - `tightenDb` lives in the constructor and survives arm (MP-2);
  - `relSuspended` resets.
  - **Interaction:** `tripCoherent` posts a gate 'stop', which is independent of the watchdog's idle window, so a coherent stop always works. PC-1 and active-until touch different fields.
- **The tier note:** the unit failure "BUG-016: the sim streams capture chunks in virtual real time" (interim.test.js) failed 3 of 3 runs on this lane. That is more than a flake (it was listed in §70 as a load flake). It is not a safety test on these files, but a consistent failure should be root-caused before the merge, or explicitly waived by team-lead. **This is not an AD block.**

## §105 S2 position watch split per task (position-watch.js, measure.js; lane/engine-s2): OK
- **(1) Timing:**
  - each check round does one channel per task, and `nextCheck` advances only after the last channel of the round;
  - `onData` re-schedules itself (setTimeout 0) while `filled ≥ nextCheck`, so a backlog is drained continuously, not one step per arriving chunk. The round time is K short tasks, ≪ C = 0.5 s;
  - no decision depends on a skippable task: a skipped round can't happen, because steps are only *deferred*, never dropped;
  - `trip` → onTrip → finish. The PS-1 and position-much-louder bounds are unchanged (plus ms).
- **(2) Stale results:**
  - `over` (set by finish/cancel) guards every step and the drain, and measure.js `abort` calls `watch.cancel()`;
  - a stale step can at worst call the trip, i.e. a *stop* (the safe direction), or `lowerSignalExpectation`, which is bound to `playing === session`;
  - the post-hoc `chainChangedCheck` is async and can only mark the result invalid or end the attestation (the safe direction).

## §106 "Watch always settles" (main, position-watch.js + measure.js)
- **(2) The bounded 5 s wait after the analysis, then cancel:** OK, because the run is over by then.
- **(1) Condition WS-A (medium):** a throwing check now ends the watch, and with it **PS-1 and the position stop**, for the rest of a *still-playing* run. That is fail-open for a safety check. At S2 levels (up to −20), a +12 dB step after the error ≈ 7 W into the tops goes unguarded by the coherent stop. Measurement (c) is broadband and weak at low m (§91). **Required:**
  - an error **while the program is still playing** (before the recording ends) → **stop** through the normal path (`onTrip`/abort) with code 'position-watch-failed', i.e. fail closed;
  - an error after the recording only → `evaluated: false` as built, **and** the measurement result carries a warning and is not 'ok' without the position check: 'unverified' / no green grade.
  - Test: an injected throw at mid-ramp → the program stops ≤ 1 check later.
- **WS-B (team-lead's point, added):** the **5 s cancel** case is treated like the after-recording error: `evaluated: false` → the result is at most 'unverified', with a visible reason ('position check didn't finish'), never "ok, verified".
- **WS-A built (main): OK.** A failing check while playing → onTrip('position-watch-failed') → tripCoherent (a whitelisted reason) → latched, disarm, token renewed, aborted, attestation ended. The test stops output < 0.5 s after the failure. An after-recording error → warning plus 'unverified' ('position-check-missing').
- **WS-B not yet met (the cancel path):** `finish()` settles `evaluated: !failed`. The **5 s settle-timeout cancel** (and any cancel) therefore settles **evaluated: true**, even when channels never reached their position check. measure.js also maps only `!evaluated && error`. So a timed-out watch comes out "ok, verified". **Fix:**
  - `evaluated = !failed && outs.every((o) => st[o].done)`;
  - measure.js maps **any** `!evaluated` (with or without error) to 'unverified' + 'position-check-missing' (reason 'timeout' / 'error');
  - test: a watch held past the 5 s bound → 'unverified'. That test is also the cheap way to cover the after-recording mapping without a new sim hook.

## §107 Architecture §19.4: device names out of product code (a per-machine `local/device-profile.json`)
The R9 direction is right. But the file re-opens **D-058's SAFE-1 class**: it can *add an allowed output device*, e.g. the amp interface directly, bypassing REAPER (≈ 270 W at −20 on the owner rig, §47). Conditions:
- **DP-1 (high), a newly allowed device starts in the strictest regime:**
  - for an output of a profile-added device with **no approved per-output chain-gain record** (§17 T1–T8), the level stays **≤ −50 dBFS**, i.e. no rise above the ramp floor;
  - only when its record exists may it go to the black-box cap or the normal regime.
  - **Why:** BB-1's −35 isn't enough for a direct-to-amp path: on such a path, −35 dBFS can already exceed a small speaker's rating (example: ≈ 8.5 W into a 7 W driver).
- **DP-2, the hash check:**
  - a preflight-only SHA check protects **agent** runs (good);
  - the engine itself must **fail closed** on a malformed profile: an empty allow-list, never partial parsing ("ignored" must mean *nothing allowed*, not "the valid entries allowed");
  - the approved hash lives in the QE harness config, not in product code (R9). Interim until §17's signed profiles.
- **DP-3, the generic mic deny is too narrow:** "not one of the allowed output devices" lets **other loopback or virtual devices** (Loopback, Soundflower, aggregate devices) through as the "mic". That blinds the whole acoustic watchdog (§80 Q10). Keep a **product-level** generic loopback deny (driver-class knowledge, not her setup, so R9 holds) plus the profile's additions, plus WD-2's ambient ≥ −110 and ≠ output.
- **DP-4, agents:** "never touch local/" is a rule plus the permission system, not a technical barrier. The preflight hash is the *detection*. Agent live runs must refuse to start when the hash differs or the file is missing, as a preflight NO-GO (as proposed).
- **DP-5:** the profile must not be able to change `requiredMaxChannelCount` *downwards* to match an arbitrary device in a way that defeats the identity check. Count plus label pattern must both match, and both stay owner-authored.
- **DP-2 deviation (architect):** the approved hash goes in `local/device-profile.sha256`, owner-written next to the profile, rather than in the harness config (which is agent-writable). **No objection.**
  - It detects one-file accidental edits only (an agent or a tool touching just the profile), not a coordinated edit of both. That matches the "mistakes, not manipulation" premise.
  - The load-bearing protection is **DP-1**, which is engine-enforced regardless of file integrity: profile-added devices stay ≤ −50 without an approved chain record.
  - §19.4 now goes to the owner (D-058) and is not built until she answers.
- **WS-B built (timeout path): OK.** The 5 s cancel → evaluated: false plus the error → 'position-check-missing' / 'unverified', and the test covers it.
- **WS-C (medium, the remaining hole):** a *normal* finish can still claim `evaluated: true` for an incomplete check. The drain calls `finish()` as soon as `step()` returns false (no more full windows, `filled < nextCheck`). If the recording ends before a channel's first full window at the run level (a short take, or the sub's 4 s window), that channel has no position check, yet the watch settles `evaluated: !failed` = **true**. measure.js also maps only `!evaluated && error`. **Fix:**
  - in `finish`, `evaluated = !failed && outs.every((o) => st[o].done)`, with an error such as "the position check didn't reach output N";
  - measure.js maps **any** `!evaluated` → unverified.
  - Test: a take shorter than one sub window → unverified.
- **WS-C fixed in code (worker-engine):** `finish()` settles `evaluated: !failed && outs.every(done)`, with an error when incomplete, and measure.js maps **any** `!evaluated` → 'position-check-missing' / unverified. **OK in code. Pending:** the test run after the PM's quiet window, plus a short-take case (a take shorter than one sub window → unverified). The CM commits after that report.
- **BUG-096 closed:** watch-settle.test.js 5/5, incl. WS-C (a 3 s take against the 4 s sub window → evaluated false, "didn't reach output 3") and WS-B (held past the bound → unverified), targeted 118/0 (worker-engine). WS-A/B/C are all met. **OK to commit.**

## §108 BB-3 UI marker (lane/ui: the routing editor writes topology.described)
"Any explicit editor edit" is **too broad**. Conditions:
- **BB3-1, per output, not per topology:** one edit (e.g. renaming or adding one speaker) must not lift the −35 cap for **every** output. The marker is per output (or per driver), set when *that output's* drivers were assigned or edited by the user.
- **BB3-2, a completed description:** an output counts as described only when every driver on it has an explicit way, **and** a confirmed protection HP wherever the rule requires one (a high way; any way with `protectionHpHz` set; E-03b / v1.49). Otherwise it stays black-box (−35), with the UI naming what's missing.
- **BB3-3, templates:** a template choice counts only for the outputs the template maps, and only after the user confirms its per-output mapping in the editor, because a template guessed wrong is exactly the tweeter-on-'full' case (§92).
- **BB3-4:** import, reprojection and code-applied templates never set it (as built). A local reload keeps it (it's the owner's own data), and any later edit that *removes* a way or protection clears it for that output.

## §109 Scope of the "agents never tick the safety statements" rule (team-lead question)
**Agreed:** sim-adapter pages may be ticked by agents for tests, **with a technical guard**. In an agent session (`?agent=1`) the statements are tickable only when the engine reports adapter kind 'sim'. With the WebAudio adapter they are disabled outright, whatever the port, pinned by a QE static or e2e check. A port-based reading alone is exactly the mistake class the rule guards against. The final wording goes to the owner.

## §110 BUG-093 on main (5eeccc8 / caa85ba): closed for undescribed outputs, one residual
- **Closed:**
  - (i) a tweeter on a black-box 'sub' → SB-1 stops it at ≤ −45;
  - (ii) a tweeter on an undescribed 'full'/'main' → the BB-1 −35 cap plus the BB-2 HF-only check.
  - BB-3 on the engine side is per driver/output with completeness (`topologyDescribed`: way set, protection confirmed where required, plus a valid marker or a confirmation).
- **Residual (a user-description error):** a tweeter on an output the user **described** as full-range 'main' with no protection data. `needsProt` is false, so the output counts as *described*. It gets the −20 cap, BB-2 doesn't run (black-box only), and the main identity rule (D ≤ +15) passes a tweeter. So full-band pink up to −20 reaches it.
- **Recommendation (small engine change, closes it):** run the BB-2 HF-only check on **every** 'full'/'main' output **without a confirmed protection HP**, not only black-box ones. A real full-range speaker has bass and passes.
- **Until then the README keeps:** "einmessen trusts your speaker description. If an output you describe as full-range is really a tweeter, or a driver that needs a protection high-pass, einmessen can play deep bass into it at up to −20 dBFS. Describe tweeters as tweeters, with their protection high-pass."
- **§108 engine side (/tmp/em/bb31.diff): per-output completeness OK. One hole, BB3-5 (medium):**
  - `describedMarkerValid` accepts **any** `{ at, by }`, unbound;
  - `stripConfirmations` (ui/services/session.js l.19–33) strips protection/power confirmations on import, but **not `drivers[].described`**;
  - so an imported session file whose drivers carry `described` markers, e.g. from another rig, or a hand-edited file, lifts the black-box cap for every such output, with no editor action.
  - **Fix (both):**
    - (a) engine: bind the marker like IC-2. `described = { at, by, outputKey }`, valid only if the outputKey matches the current [deviceId, label, out, driverId];
    - (b) worker-ui: `stripConfirmations` also deletes `described` on import (BB3-4).
  - Test: an import carrying markers → all outputs black-box.
- **BB3-5 accepted (worker-engine):**
  - the marker is bound like IC-2 (`{ at, by, outputKey }`, valid only for the current [deviceId, label, out, driverId]); a weak or absent identity → never valid;
  - test: imported markers, bound to another output or unbound → black-box;
  - the package is scheduled after the morning session with its own rehearsal, and nothing is committed meanwhile. Review on delivery, together with worker-ui's import strip (b).
  - **Live main (caa85ba) note:**
    - `topologyDescribed` still honours a **whole-topology** `described` marker (the HEAD version), and the import doesn't strip it;
    - nothing on main writes it, so the exposure is **only via importing a session file**;
    - the morning session must not import session files until the BB3-5 package lands. That is an owner/team-lead note.
- **BB3-5 (b) and BB3-3 on lane/ui (worker-ui):** the import strip removes per-driver and whole-topology `described` without mutating the input. Only edited description fields mark a driver, while template, guide and "+ speaker" drivers stay unmarked, and rename, trim and regroup never mark. A per-output confirm is needed for template outputs. **OK in design**; tests pending (tiers lock).
- **worker-ui's question, "per-output confirm alone for a full-range black box with no protection data?":**
  - **only once §110's engine change exists**, i.e. the HF-only check runs on every full/main output without a confirmed protection HP. The acoustic check then backs the user's assertion;
  - **until then:** a confirm alone must *not* lift the cap for a 'full'/'main' output without a confirmed protection HP, because that is exactly the §92/§110 tweeter-on-'full' residual. Such an output stays black-box (−35 + BB-2) and the UI explains why ("confirm the protection high-pass, or einmessen keeps it at −35 and checks for a tweeter").

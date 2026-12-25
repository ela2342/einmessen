# einmessen — Architecture

Status: **v1.1 — final; §11 = D-032/033/034/035 decided; §12 = US-008 final (render-then-play, D-036); §13 = dashboard/takes/verify; §14 = US-007 live TF; §15 = D-063 SPL levels DRAFT; §16 = D-064 overrides DRAFT; §17 = chain data per setup DRAFT; §18 = implementation plan for §16/§17** (v1.0.1: AD V-2, calibrated design curves; v1.0.2: engine-spec v1.2 — cut-only trim, post-roll
rule, 4-ch rows; v1.0.3: design-spec v1.1 — presets dj/dj-lowlatency/live, crossover phase, per-filter latency) (architect, 2026-12-22). Reviews: ux-specialist (§5), advocatus-diaboli (A-1…A-17),
audio-engineer (ruling on §3/§4/§7, 2026-12-22). Method details: `docs/engine-spec.md` + D-015 (AE). **Binding where this
document and engine-spec disagree on a contract (format, timing, cal location, cap behaviour): this document; on method:
engine-spec.** Changes to §3/§4/§6 contracts go through the architect.

Scope: US-001…US-005 (`docs/project/user-stories.md`). Governing decisions: D-001…D-010 (`docs/project/decisions.md`).
Method references: D-006 + `spike/` + `docs/engine-spec.md` (measurement), `docs/design-spec.md` (design), `~/hacks/rew-api/design/METHOD.md` + `scripts/design_fir.py` (design).

---

## 1. Principles

1. **No server, no build step.** Static files, plain ES modules (`<script type="module">`), served for development by
   `python3 -m http.server --bind 127.0.0.1 8765` **from the repo root** (so `/index.html`, `/src/…` and
   `/tests/browser/runner.html` share one origin; the spike stays reachable at `/spike/`). **Zero runtime network access**
   when `vendor/pyodide/` is present (v1 default, AD A-11); the Pyodide CDN is only a fallback, with a visible warning.
2. **Three threads, one direction of data.**
   - *Main thread:* UI, WebAudio graph (must live here), safety governor (checks before scheduling).
   - *Audio thread:* **output gate worklet** (dead-man switch, §3.1) — safety must not depend on a responsive main thread
     (AD A-1).
   - *AudioWorklet:* capture only. It streams frames **directly to the engine worker** through a `MessagePort`
     (no detour via the main thread, so a busy UI can't drop samples).
   - *Engine worker* (module worker): all measurement DSP. *Design worker* (classic worker, Pyodide): all filter design.
   - No `SharedArrayBuffer` (needs COOP/COEP headers that the dev server and a plain static host don't send).
3. **Pure DSP is separate from I/O.** Everything in `src/engine/` except `io/webaudio*.js`, `io/capture-worklet.js`,
   `worker.js` and `client.js` is DOM-free and runs unchanged in Node. **No module touches DOM, `window`, `Worker` or
   WebAudio at module top level** — only inside functions of those adapter/entry files — so Node can import
   `src/engine/index.js` (the browser-only parts are reached only when you call `createAdapter('webaudio')` or
   `createEngineClient({mode:'worker'})`). The Python design package runs unchanged in
   CPython (numpy/scipy) and in Pyodide.
4. **Typed arrays at every boundary.** Arrays cross thread and JS↔Python boundaries as `Float32Array`/`Float64Array`
   (transferred, or copied once into the WASM heap). Never as JSON number lists, never as Python lists. **Contracts use only
   Float32Array and Float64Array** (no other typed array types); scalar times are JS numbers (float64).
5. **Everything explicit.** Every design parameter has a named field with its value stored in the result and the export
   (METHOD §5: "All parameters explicit"). No hidden defaults inside the Python code: defaults live in one presets table (`src/design/presets.json`).
6. **Safety is a layer, not a convention.** All audio output goes through one `SafetyGovernor` that measures the
   actual buffer (not the declared level), enforces the cap, fades, auto-stop and the D-007 limits — **strict by default**
   (§3.1) — and through one output gate on the audio thread.
8. **Nothing heavy on the main thread while output plays** (AD A-1): no IDB writes of measurements, no exports/imports, no
   Pyodide marshalling, **no design runs and no Pyodide load** while `audio.playing ≠ null` (ux-spec v1.1). The measurement is persisted after playback has ended.
7. **Units in names.** `…Hz`, `…S` (seconds), `…Ms`, `…Db`, `…Dbfs`, `…Samples`. Channel indices are 0-based in code,
   1-based in the UI.

### Framework decision (D-012; AD challenge: accepted, A-15)

**Preact + htm (vendored ES modules, no build) for views; uPlot (vendored) for plots; no other runtime dependencies.**

| Option | For | Against |
|---|---|---|
| Plain DOM + hand-rolled `h()` | zero deps | 5 views with live-updating, cross-linked state (selection, overlays, hover readouts) → manual DOM patching, the classic source of stale-UI bugs |
| **Preact + htm** (~4 kB + ~1 kB, MIT) | declarative components, hooks, no JSX compiler needed (htm tagged templates), loads as plain ESM via an import map | one vendored dependency, pinned |
| React/Vue/Svelte | ecosystem | need a build step or a much larger runtime; Svelte needs a compiler |
| Own canvas plot | full control | log-f axes, cursor sync, hover readouts, zoom, many series, HiDPI: weeks of work |
| **uPlot** (~45 kB, MIT) | fast canvas plots, log x-axis, cursor sync between plots, hover hooks, handles 10⁵ points | API is low-level → wrapped once in `src/ui/plot/` so it's replaceable |

Vendored files live in `vendor/` with `vendor/README.md` (name, version, source URL, licence, SHA-256 — mandatory). Imports go through
an import map in `index.html` (`"preact"`, `"preact/hooks"`, `"htm"`, `"uplot"`), so no module ever references `vendor/`
paths directly. `src/engine/`, `src/design/`, `src/store/` must **not** import any vendored UI library.
The plot wrapper is the only module that touches uPlot.

---

## 2. File layout and ownership

```
index.html                     U  app entry, import map, CSP meta, mounts src/ui/app.js
vendor/                        U  preact, htm, uplot (pinned) + README.md
vendor/pyodide/                D  Pyodide core + numpy + scipy wheels (git-ignored, fetched once by
                                  src/design/tools/fetch-pyodide.sh, SHA-256 list in vendor/pyodide/README.md)
src/contracts/                 E  shared JSDoc typedefs, constants, validators (change-controlled by the architect)
  constants.js                     SAMPLE_RATE=48000, schema versions, role enums
  measurement.js                   typedefs + validateMeasurement()
  design.js                        typedefs + validateDesignParams()/validateDesignResult()
  session.js                       typedefs + validateSession() + ID_REFERENCES (every field holding a global id, §6)
  golden-codec.js                  decode helper for `{ "$f32": base64 }` / `{ "$f64": … }` in golden fixtures
  golden/*.json                    golden contract fixtures (small Measurement, imported Measurement, DesignParams dj/dj-lowlatency/live,
                                   DesignResult, Session) — validated by the JS validators AND by tests/py/unit (AD A-8)
src/engine/                    E  measurement engine
  index.js                         public API (the only module the UI imports from src/engine/)
  dsp/fft.js                       radix-2 complex FFT, rfft/irfft helpers
  dsp/prng.js                      mulberry32 (deterministic seeds)
  dsp/resample.js                  Kaiser-windowed sinc resampling (half-width 16, β 8; D-015, E-27)
  dsp/smoothing.js                 log grid + fractional-octave smoothing for display
  dsp/stats.js                     line fit, median, peak refinement (golden-section on the band-limited continuous signal, E-34a)
  stimulus.js                      periodic pink noise, Hadamard matrices, multinoise program builder
  analysis.js                      pass 1 drift, pass 2 resample + separation, IR, timing, SNR/coherence, quality flags
  timing.js                        peak/arrival detection, timing reference, IR rotation
  cal.js                           mic calibration: parser (E-40) + display-side application (Python twin in spectra.py)
  measure.js                       runMeasurement(): play + capture + analyse orchestration, abort, progress
  client.js                        engine-worker RPC client (worker mode in the browser, inline mode in Node)
  worker.js                        engine-worker entry (module worker): RPC dispatch + capture-port assembly
  io/adapter.js                    AudioAdapter interface (JSDoc) + SafetyGovernor
  io/webaudio.js                   WebAudio adapter (AudioContext with sinkId, discrete channels, getUserMedia raw)
  io/capture-worklet.js            AudioWorkletProcessor: frame-stamped chunks → MessagePort; **writes no output**
  io/gate-worklet.js               output gate on the audio thread: dead-man switch + STOP fade (AD A-1)
  io/safety-policy.js              strict D-007 policy (frozen; no unlock path since D-058)
  io/sim.js                        simulated-room adapter (virtual clock, known truth)
  io/sim-room.js                   room models: delays, gains, filters, drift, noise, sample insertions/losses (pure)
src/design/                    D  filter design
  client.js                        design-worker RPC client (lazy: spawns the worker on first use)
  worker.js                        design-worker entry: loads Pyodide + numpy/scipy, mounts the Python package
  config.js                        PYODIDE_LOCAL_URL ('vendor/pyodide/'), PYODIDE_CDN_URL (fallback, pinned 0.27.2),
                                   package list, Python file manifest
  tools/fetch-pyodide.sh           downloads + verifies the pinned Pyodide files into vendor/pyodide/
  presets.json                     the ONLY place with default parameter values (dj = EA, dj-lowlatency = EA0, live = all minimum phase), read by JS and Python
  py/einmessen_design/             Python package (CPython 3.12 + Pyodide 0.27.x, numpy 2, scipy; nothing else)
    __init__.py                    run_design(), load_measurements(), import_npz(), version
    grid.py                        N, rfft grid, log grid FL (from params)
    spectra.py                     IR → windowed spectrum with absolute timing (t0S − timeRefS), then mic cal (design twin)
    average.py                     weighted power average, head-position (bass cluster) blend
    smoothing.py                   variable fractional-octave smoothing
    target.py                      target shape, robust level (percentile, dips)
    correction.py                  cut-only correction, edge hold, boxcar, minimum phase (cepstrum)
    crossover.py                   L-R zero-phase crossover, sub high-pass (zero/min phase)
    rolloff.py                     low-end roll-off model + all-pass
    align.py                       sub delay/polarity scan over all positions
    fir.py                         windowing, exact-DFT checks, truncation, pre-ringing metrics
    predict.py                     per-position predictions, group delay, summary curves
    presets.py                     loads ../../presets.json (mounted into the Pyodide FS / read from disk in CPython)
    npz_import.py                  rew-api irs.npz → Measurement dicts (US-004 fixtures)
  py/pyodide_entry.py              Pyodide glue ONLY (JsProxy → ndarray, ndarray → buffers, calls einmessen_design);
                                   the package itself never imports `js`/`pyodide` and runs unchanged in CPython
src/store/                     U  persistence and export
  index.js                         public API
  db.js                            IndexedDB schema v1, migrations
  codec.js                         session export/import as zip (session.json + arrays/<n>.f32), lossless
  wav.js                           WAV writer (float32, any length, n channels) + reader (for import/tests)
  zip.js                           store-only zip writer/reader (no compression; built from Blob parts, no giant strings)
  export-filters.js                filter-set zip: WAVs + meta.json + README.txt
src/ui/                        U  SPA
  app.js                           root component, router (hash), global keyboard (Esc), STOP
  state/                           app state store (observable), selectors, actions
  views/                           setup.js, measure.js, analyze.js, design.js, export.js
  components/                      header/status bar, stop button, meters, tables, forms, position list, …
  plot/                            uPlot wrapper: freq (log), phase, group delay, time (IR/ETC), overlays, hover readout
  tips.js                          central tooltip/glossary dictionary (all user-visible explanatory text)
src/styles/                    U  tokens.css (colours, spacing, type scale), base.css, components.css, plots.css
tests/run.js                   Q  runner: `node tests/run.js [static|unit|py|all]` (node:test, no npm)
tests/lib/                     Q  shared test helpers: seeded RNG, dB/approx asserts, fixture loader (Node + browser),
                                  **independent reference room simulator** (deliberately separate from src/engine/io/sim-room.js,
                                  so a bug in the engine's simulator can't hide the same bug in the engine)
tests/unit/engine/             E  unit tests for src/engine + src/contracts (`*.test.js`, node:test)
tests/unit/store/, tests/unit/ui/  U  unit tests for pure store/ui logic (node:test)
tests/py/unit/                 D  unit tests for the Python package (CPython, stdlib unittest, `python3 -I`)
tests/py/validation/           Q  rew-api regression (A8–A10), irs.npz → engine → design consistency (A17)
tests/sim/                     Q  system-level simulation acceptance (engine end-to-end against known truth)
tests/browser/runner.html      Q  in-browser ES-module test page (Pyodide parity, sim-mode checks); Playwright reads
                                  `window.__testResults`
tests/e2e/                     Q  Playwright flow scripts (sim adapter by default)
tests/fixtures/                Q  small committed synthetic fixtures + make_fixtures.py; tests/fixtures/rew/ (derived from
                                  irs.npz, .f32 + manifest.json, regenerated, not committed); tests/fixtures/private/
                                  git-ignored (UMIK cal file, status.md S-4)
package.json                   Q  `{ "type": "module", "private": true }` only — no dependencies, no scripts beyond `test`
local/                         —  git-ignored, owner-only. **No agent or test creates or edits anything here.**
                                  (`local/safety-unlock.json` is ignored by the engine since D-058; the preflight requires
                                  it to be absent.)
flake.nix                      Q  dev shell: nodejs (v24), python3 + numpy + scipy (Playwright via MCP, no npm)
```
E = worker-engine, D = worker-design, U = worker-ui, Q = quality-engineer. **The sets are disjoint.** A worker that needs a
change in another owner's files asks that owner (via the orchestrator); contracts changes go through the architect, who
notifies all workers.

### Dependency rules (enforced in review)

```
ui ──▶ engine/index.js, design/client.js, store/index.js, contracts/*
engine ──▶ contracts/*            (never ui, design, store)
design (JS) ──▶ contracts/*       (never ui, engine, store)
store ──▶ contracts/*             (never ui, engine, design)
```
No deep imports across modules (`src/ui/**` may not import `src/engine/analysis.js`; it goes through `index.js`).

---

## 3. Engine

### 3.1 Audio adapter interface (`src/engine/io/adapter.js`)

```js
/** @interface AudioAdapter */
{
  kind: 'webaudio' | 'sim',
  async listDevices(): { inputs: Device[], outputs: Device[] }       // Device = { id, label }
  async open({ outputId, inputId, sampleRate: 48000, inputChannel: 0 }): OpenInfo
      // refuses (throws) unless the context really plays to outputId: verifies ctx.sinkId === outputId and the device
      // label; NEVER falls back to the default output (AD A-2).
      // Input (AD WD-2): `inputId` is REQUIRED — no silent default-input fallback; the opened track's deviceId/label is
      // verified. Input device rule is policy data; strict: input ≠ output device and input label NOT a virtual loopback device
      // (a loopback input would let the ladder and the acoustic watchdog see the electrical signal, i.e. no acoustic
      // protection). Plausibility in the ladder: ambient ≥ −110 dBFS RMS over 1 s of pre-roll (E-14b v1.15),
      // otherwise refuse "no acoustic input".
      // This rule applies ONLY to the measurement-mic input (capture, ladder, acoustic watchdog). Programme inputs —
      // dashboard/programme RTA (§13.2), US-007 programme reference, US-009 — may be a virtual loopback device, even the output device
      // with disjoint channels (D-036/D-039); they never feed the ladder or the watchdog. Takes the single-instance audio lock
      // (navigator.locks 'einmessen-audio', ifAvailable) — a second tab can view but not open audio (AD A-12).
      // OpenInfo = { sampleRate, maxOutChannels, inputSettings: { echoCancellation, noiseSuppression,
      //   autoGainControl, sampleRate, channelCount }, baseLatencyS, outputLatencyS, rawInputOk: boolean }
  async close()
  play(program: Program): Playback                 // goes through the SafetyGovernor, may throw SafetyError
      // Program  = { signalType: 'pink' | 'multinoise', buffers: Map<outChannel, Float32Array>,  // level already in the
      //              buffer (E-03.7); levelDbfsRms: { [out]: dB } declared, checked against the actual buffer (E-12),
      //              loop: false, maxDurationS,
      //              provenance }   // engine-defined (AD SP-1/SP-2): ties the buffer to the stimulus generator + plan;
      //                             // the governor re-derives and verifies it, so hand-made buffers are refused
      // Playback = { startFrame, durationFrames, stop(), done: Promise<'ended'|'stopped'|'error'> }
  capture(startFrame, nFrames, port?): Capture     // frames on the same clock as Playback.startFrame
      // Capture  = { done: Promise<{ samples: Float32Array, frameGaps: Array<[frame, n]> }> }
      //   frameGaps only catches worklet-level gaps; real input glitches are detected in the signal (§3.3, AD A-4)
      //   Contiguity (E-17) is checked in the engine worker, which receives the capture port; a gap → worker posts
      //   'capture-gap' → runMeasurement calls stopAll() and marks the run aborted
  meter(cb: ({ rmsDbfs, peakDbfs }) => void): unsubscribe     // input level, ~10 Hz
  stopAll(): void                                  // emergency: synchronous, idempotent, 50 ms fade (via the gate)
  on(event: 'state'|'error'|'devicechange', cb): unsubscribe
}
```

**Output graph** (WebAudio adapter): `src_i → g_i (per-playback gain: its own fade-in/fade-out/stop, pre-scheduled at
creation) → master gain (1; STOP/ramp-down only) → gate worklet → destination` (AD CC-1). The gate worklet's node is the
**only** input of `destination`; the capture worklet has no output (`numberOfOutputs: 0`; if Chrome then doesn't process it, a constant gain-0 sink that
no code path changes — E4 verifies which, and a test asserts the graph either way) (AD A-13, engine-spec E-15).

**Gate worklet** (`io/gate-worklet.js`, audio thread, AD A-1): passes audio only while (a) armed and (b) it receives a
heartbeat from the main thread at least every 200 ms (sent every 50 ms). A missed heartbeat, a STOP message or disarm →
50 ms fade to zero and it stays muted until re-armed explicitly. A gate trip during a measurement aborts it with a clear error
(it never yields a silently corrupted result).

**Binding: D-011 + D-014** (strict limits by default, owner-only widening outside UI/URL/console, no device fallback, stop mechanism
independent of the main thread). The gate worklet above implements D-011 (4); `open()` (§3.1 interface) implements D-011 (3).

**SafetyPolicy** (`io/safety-policy.js`, D-011/D-014, AD A-3) — **strict by default**, so D-007 holds without anyone clicking anything:
`capDbfsRms −20` (**D-056**, was −35; the acoustic margin stays in REAPER), `signalTypes {pink, multinoise}`,
`channels {0,1,2}`, output label must match
the test profile's output-label rule **exactly** (an anchored pattern for the test rig's virtual loopback device, including
Chrome's "(Virtual)" suffix; the value lives in the strict policy data) **and** the device must report the expected
channel count (**D-026**, supersedes D-025; AD SP-5: a prefix match also admitted the same driver's smaller variant and
aggregate/multi-output devices). Any other device is refused (no unlock path, D-058).
**No unlock path at all (D-058, AD §47 SAFE-1; supersedes D-011(2)/D-014's unlock file and D-056 amendment 2):** no
file, setting, URL or console call can change **any** part of the strict policy — labels, channels, channel counts, levels,
signal types. (Even widening labels/channels could admit an output whose chain gain einmessen doesn't know — at the same
dBFS possibly tens of dB louder, hundreds of watts into small speakers.)
If `local/safety-unlock.json` exists, the engine **ignores** it and shows a visible warning; the live preflight still
requires its absence. A future product mechanism is US-009 and needs its own owner decision.
**Per-driver power limit (SAFE-2):** topology drivers may carry `peMaxW` + `sensitivity` with `peMaxConfirmed === true`
(same rule as `protectionHpHz` / `protectionConfirmed`); the governor computes the per-driver maximum level from them and
the **attested** chain gain (from the chain-check file, §3.1 attestation: `chainGainDbByOut`) and applies **min(cap, that)**
— never higher; unconfirmed or missing values don't count (then only the cap). Doesn't bind today (tops ≈ −12 dBFS > cap
−20) but can never become a louder path.
**Trusted chain gain for SAFE-2 (AD §55, AE v1.66; FINAL ruling 2026-12-24, orchestrator + AD):** **one source only** —
the policy constant `STRICT_POLICY.chainReferenceGainDbByOut = { [out]: dB } | null`, owner-approved, taken from the chain
snapshot of the approved reference (D-057), changed **only together with `chainReferenceSha`** (owner decision + AD). Its
code comment states that it includes DAC and amplifier gain (rig facts, unmeasured, LOW) and that an amplifier-knob change
is caught only acoustically (chain-gain-changed, +3 dB), not by the REAPER check (SG-5); the owner confirms "amplifier knob
unchanged since the reference" in her own words, recorded by the orchestrator (test-plan §5.2 item 9g).
- A GO's `chainGainDbByOut` (when the harness provides it) is a **cross-check only**: higher than the constant for any
  output ⇒ NO-GO. Absent ⇒ no cross-check, nothing else changes.
- `L_max = min(cap, f(reference gain))`, recomputed at every start and follow-up — no state for disarm/re-arm to reset.
- **Constant `null` ⇒ SG-3/SG-6: a driver with confirmed power data is refused entirely, at every level** — not only above
  −35 (the gap below −35 was the problem: ≈ 8× rated power at −35 for an L_max < −50, AE). Drivers without confirmed power
  data are unaffected (cap only).
- A user-entered, bound per-output gain is the **later product path** (US-009), not built now. (The three-source variant
  discussed in the crossing is void.)
- **UI per driver:** "limit X dBFS (from the approved reference chain)"; without the constant: "Doesn't play: … reference
  gain not set yet; remove the power data or set the reference".
- **Frozen (team-lead decision):** no further change to this rule without asking the orchestrator first.
- **Added GO condition (team-lead decision, AE SG-8; not a rule change):** the per-out constant is exact only if REAPER routes
  one-to-one. The chain check therefore requires a **diagonal routing** — each einmessen out reaches exactly one hardware out
  and no hardware out is fed by two einmessen outs — else **NO-GO `'chain-routing-not-diagonal'`**. Don't assume the owner
  rig is diagonal (e.g. L/R also routed into the sub track for the music path would fail); the QE reports the actual routing
  matrix from the snapshot at the next session, and a NO-GO there is an owner decision (change the routing, or build the
  later gain-matrix support).
- **V_FS default:** the constant uses the stricter of the two documented reference levels of the owner's
  interface, **+18 dBu** (6.15 V; higher gain → lower L_max); "confirm the interface's reference level (+16 or +18 dBu)" is
  on the owner's D-057 checklist.
**Confirmations are bound (AD §54 IC-2; format ruled 2026-12-24):** `drivers[].protectionConfirmed` and
`drivers[].peMaxConfirmed` are either absent or `{ confirmedAt: ISO, outputKey: string, value }` — `outputKey` =
the **output** identity (AD IC-4): output **deviceId** (Chrome's per-origin/profile id — a virtual device's label alone is
identical on every machine) + label + channel `out` + driver id; *not* the input (the speakers and amp sit behind the
output, a new mic changes nothing there). `value` covers **all** confirmed fields: protection → `{ protectionHpHz }`, power
→ `{ peMaxW, zMinOhm }`. A confirmation counts only if `outputKey` matches the current arming **and** every field in `value`
equals the driver's current value (editing any of them, or a new deviceId, voids it → re-confirm). Legacy `true` stays loadable but counts as unconfirmed; any other value → `field-invalid`. One contracts helper
`confirmationValid(binding, { outputKey, value })` is used by the governor (at `arm()` and `setTopology()`) and the UI.
Unconfirmed protection HP → `'protection-unconfirmed'` (refused); unconfirmed Pe_max → only the cap + warning
`'driver-limit-unconfirmed'`. Session import strips the bindings (AD).
**Tops HP in the armed topology (SAFE-3, before the next live run):** the armed topology carries `protectionHpHz: 100,
protectionConfirmed: true` on the owner's tops (outs 0/1) — **100 Hz = XO/2** (AE, engine-spec v1.50: the tops are only
meant to play above 200 Hz; 80 Hz is merely mugge's excursion floor) — in the QE fixture `qeTopology()` and the owner's
session; the RT-3b floor keeps it. Live preflight item: read-only `governor.requiredHpByOutput()` must give **≥ 100 Hz** on
outs 0 and 1, otherwise no sound. The chain-gain-changed reference is engine-held/approved; a missing reference means "not evaluable",
never "passed".
Agents never create or edit `local/` (D-011, D-014). The UI's level control can only go *below* the active cap. The header
shows the strict policy and, if present, the "unlock file ignored" warning.

**Governor topology binding (RT-1, final API):** `governor.arm(deviceKey, { topology? })` seeds a validated,
structured-cloned, deep-frozen copy (re-arming with a different topology disarms first) · `governor.setTopology(t | null)`
only while silent (`'busy'`), refuses validation errors / `'unprotected-hf-driver'` / `'tweeter-unconfirmed'`; it
**disarms only on a risk increase** (new output, lowered minimum HP, removed protection) and returns `{ disarmed, reason }`
· `governor.requiredHpByOutput()` (display) · `check()` enforces per playing output: in the topology
(`'output-not-in-topology'`), the plan channel's `driverId` on the same `out` (`'driver-mismatch'`), HP ≥ the engine's
`requiredStimulusHpHz` exactly (`'stimulus-hp-required'`); previews: rendered for the governor's topology
(`'preview-binding'`) plus HP mask (`'preview-hp-mask'`) · `adapter.play({ provenance })` — the governor itself generates
the program from provenance. Verify plans use the feed map instead (§13.5).
**Arming without a speaker description (D-065 vs BUG-033; AD verdict pending):** the governor needs to know **which
outputs may play** (the selected output set and their identities), not the speakers behind them. `arm()` therefore always
receives a topology, and without a user one that is the **black-box topology** (`blackBoxTopology(channels)`: one
full-range driver per *selected* output, no edges, no protection data) — this satisfies BUG-033's intent (no playing to
unknown or unselected outputs: `output-not-in-topology` still refuses every other output). On black-box outputs only the
cap (plus ramp, ladder, watchdog) applies; `requiredHpByOutput()` is 0 for them; SAFE-2 doesn't apply (no confirmed power
data). An empty output selection still can't arm (`no-outputs-selected`).
**AD condition (challenges.md §92, binding):** this keeps BUG-033's *routing* intent but not its *protection* intent — with
required HP 0 and SAFE-2 n/a, full-band pink could reach −20 dBFS into an undeclared tweeter or a small top. Therefore:
- **black-box outputs are capped at ≤ −35 dBFS RMS** (the unattested region) until a speaker description exists for them;
- the ladder adds an **HF-only check** (a tweeter-like response — energy only at high frequencies — → `unexpected-speaker`
  stop), per the AE; the existing full-range identity rule (D ≤ +15) only catches too much bass.
- **BB-3 (AD §97, fail-safe default):** "black-box" is the **default**, not a flag the caller must remember. A driver counts
  as *described* only if it carries an explicit user-description marker set by the Speakers editor (`described: true`) or
  confirmed protection / way data entered by the user; every other driver — including topologies built without
  `blackBoxTopology()`, imported or old sessions — is black-box and capped at ≤ −35. Test: full-range drivers with no
  marker and no protection data → −35.
- **BUG-033 / US-025 reading (confirmed):** the governor keeps requiring a topology object at `arm()`; under D-065 the UI
  supplies the black-box topology when the user hasn't described speakers.
- **Owner answer (deferring to D-064):** BB-1 (black-box cap ≤ −35) and BB-2 (HF-only check) stand as the default; BB-1 is
  **overridable** like every block ("I understand and accept the risk", §16). The per-output "full-range" confirmation is
  **not** built.

**Chain attestation above the old cap (D-056 amendment CC20-1; AD §44 AT-1…AT-3, binding):** the strict policy carries
`attestationAboveDbfsRms: −35`. Any program start (ladder step, run, live-TF chunk **including every Extend**, preview) whose
target level on any channel is above −35 dBFS RMS needs a fresh attestation, else `SafetyError('chain-attestation-
required')`; programs ≤ −35 are unaffected. Two sources:
- **`chain-check` — pulled, not pushed (AT-1):** the QE live harness (outside the browser) runs the D-018/D-020 read-only
  REAPER snapshot and writes `{ source: 'chain-check', mode: 'full' | 'light', verdict, snapshotSha, takenAt, referenceSha, nonce,
  chainGainDbByOut? /* SAFE-2 per-driver limit */ }` to one served file — path is strict-policy
  data `chainAttestationUrl` (this machine: `tests/live/out/chain-go.json`, **git-ignored**, written only by the harness;
  **never under `local/`**, which is owner-only). The read path exists only when the policy sets `chainAttestationUrl`
  (the strict/automation profile on this machine); any other profile has it `null` → no fetch, no product dependency. A
  missing or unreadable file simply means no `chain-check` attestation (the start is refused unless an `operator` one
  exists); it never breaks anything else. At each start above −35 the
  engine itself fetches it (`no-store`) and accepts only: `verdict === 'GO'`; age ≤ 60 s by the **engine's own clock**;
  `referenceSha` = the strict policy's `chainReferenceSha` (hash of the owner-approved reference, D-028 — changing it is a
  code change); the **`nonce`** not consumed before (the engine remembers consumed nonces → single use; not the `snapshotSha`, which is
  identical for two snapshots of an unchanged chain).
  - `chainReferenceSha` is a constant in `src/engine/io/safety-policy.js` (sha256 of the owner-approved
    `tests/live/reference/chain_reference.json` bytes, D-028). **No test derives it from the file** (that would make it follow
    any edit); changing it requires an owner decision recorded in `decisions.md` plus AD review, and the QE preflight flags
    any diff that touches it. (No value in the repo is technically agent-proof; the premise is agent mistakes, not
    manipulation.)
  - **Start vs. while playing (AD §46 CW-2/CW-3):** only a **`mode: 'full'`** GO (≤ 60 s, unconsumed nonce) may *start* a
    program above −35. While such a program plays, the engine **re-reads the file every ≤ 5 s** (tiny `no-store` fetch, no
    consumption) and accepts `full` or `light` as a follow-up; if the file is missing, NO-GO, or its `takenAt` is older than
    30 s, it stops the program with the normal 50 ms ramp-down and `'chain-attestation-lost'` — so a fader raise mid-ladder
    stops output within ≤ 25 s, not only at the next start. `light` is never accepted for a start. (Operator attestations
    have no follow-up; they cover only the start they were made for.)
  - **Timing budget (QE measurement, 2026-12-23):** full check ≈ 17 s (only while silent; `takenAt` = snapshot *start*, so a
    full GO is ≈ 17 s old when written → ≈ 43 s of the 60 s start window remain); light check ≈ 4.3 s (AD CW-6 minimal set),
    run with `--watch 15` → follow-up age ≤ ≈ 19 s against the 30 s staleness limit. Any harness change that pushes the
    light age past ~25 s needs a re-check of these margins.
  - **Granularity:** per *program start*, not per click — a ladder (~132 s, several channel programs) or a multi-step run
    needs a fresh attestation before every program above −35. The harness therefore runs a read-only re-attest loop during
    a live session (a new snapshot + nonce at least every 20 s), which the AD reviews with the harness. No page code is written
  during live sound (D-024), a stale file is caught by time, a GO can't be reused.
- **`operator` — supervised human use:** `governor.attestChain({ source: 'operator', verdict: 'GO' })` from a deliberate
  per-start UI action ("I have just checked the amplifier chain"); time-stamped by the engine, valid ≤ 60 s, **consumed by
  the next start above −35 even if that start is refused** (AT-2), reset by STOP/disarm/device or topology change.
- **Human sequences (ruling with the AD, challenges.md §50; option A):** an operator attestation covers exactly **one**
  program start — no per-sequence or time-window exemption (both would let a mid-sequence fader raise go unnoticed). A
  human multi-program ladder/run **pauses before each program above −35** and asks again. OA-5: the dialog names what
  starts next (output/driver, target level, "above −35 dBFS") and offers no "for the whole ladder" / "don't ask again"
  (static check by the QE). OA-6: the pause falls into the silence *between* programs — the dialog never keeps a program
  playing or prolongs a ramp; without a confirmation the sequence **ends** (no timeout-continue). This mirrors the agent
  rule (a fresh full GO before every start above −35).
- **Waiting in silence (engine flow, worker-engine Q2, ratified):** before each program above −35 (each channel ramp and the
  joint step) the sequence enters state `waiting-chain` — **nothing plays**. It proceeds as soon as a valid attestation
  exists: either the engine's own poll of the chain file (every ≤ 2 s) finds a fresh **full** GO with an unconsumed nonce
  (agent runs — no UI click needed), or the optional `beforeProgram({ outs, levelDbfs, index, joint }) → boolean` hook
  resolves after an operator attestation. The engine then re-validates (pull/consume) and only then starts; room-noise
  capture follows, also silent. **Engine-held maximum wait: 180 s** → the sequence ends with `'chain-wait-timeout'`
  (consistent with OA-6: no confirmation → end, never continue). The UI exposes the state (e.g. testid
  `ladder-waiting-chain-check`) so the harness and the operator can see it; the harness only *reads* it (D-024).
- **Audit (AT-2):** the `playing` event and the log carry `chainAttestation { source, at, snapshotSha? }`; agent run
  reports require `source: 'chain-check'` for every start above −35.
- The engine can't verify REAPER itself (D-032); the file makes the check real for agents, the operator action makes it
  impossible to forget for humans — premise "agent mistakes, not manipulation" (challenges.md §14).
- The ladder climbs only as high as needed (CC20-3); the absolute mic limits stay the binding acoustic limit (CC20-2); the
  peak rule keeps its crest-relative part (CC20-6, AE numbers).

**Hold at a lower level (AD ES-1, early-stop overshoot; worker-engine proposal, ratified with conditions):**
`playback.holdAt(levelDbfs)` on the adapter-issued handle, **lower-only** (≥ current level → `SafetyError
('hold-above-current')`), internal to the ladder (not exported to the UI). Implemented inside the adapter so the governor's
watchdog expectation and expected peak follow the lower level atomically. WebAudio: `cancelScheduledValues` on the chunk's
own envelope gain `g_i` **removes its pre-scheduled fade-out too**, so the adapter must **re-schedule the original end
fade-out (and keep `src.stop`)** in the same call — the CC-1/CC-4 invariant "a fade-out + stop ≤ 120 s ahead is always
scheduled" must hold after a hold. The decrease itself may be immediate or a short ramp (AE). The `playing` event gets an
update `hold: { levelDbfs, atFrame }`.

**Idle auto-disarm (BUG-091; ruled with the AD, challenges.md §100):** the governor holds an engine-side timer: after
**10 min** with nothing playing or scheduled **and** no arming-relevant operator activity, it **disarms the output only**
(statements and attestation cleared; mic and live analysis keep running) and emits `disarmed { reason: 'idle' }`; the UI
shows "Output disarmed after 10 minutes without activity — run the safety check again to play". Re-arming = the normal
checklist.
- **Activity** = `governor.noteActivity()`, called by the UI **only** for input on output-relevant controls (the output
  band, STOP, the start buttons, the level fields) — not any page input; it can only postpone, never re-arm; it is
  **ignored in agent sessions** (`?agent=1`), because Playwright/CDP input is `isTrusted` and an agent working in the page
  would otherwise keep the owner's output armed all night (ID-1). Live monitoring is not activity.
- **Absolute bound (ID-2) — owner question, not built:** re-confirm the arming statements after 60 min armed regardless of
  activity (orchestrator recommends yes, overridable per D-064); recorded in status.md; built only after her answer.
- **Overridable (orchestrator ruling, D-064):** `idle-disarm` is overridable like every rule — per session, with the
  conspicuous indication, never by agents. The AD's concern (ID-3: it covers the absent operator, like the dead-man gate)
  was considered and overruled by D-064.
- Background-tab throttling may delay the disarm by ≈ 1 min — acceptable (ID-4).

**SafetyGovernor** (in `adapter.js`, used by every adapter, also unit-tested in Node):
- **Armed only after the safety acknowledgement** (`governor.arm(deviceKey)`, called by the UI when the before-any-sound
  checklist is confirmed; `session.safety`). Disarmed by: any device/sinkId change, AudioContext close, or a state change
  to `interrupted`/`suspended` not initiated by us. **Never re-armed automatically after a reload**: the checklist reappears
  with all boxes **unticked** and must be completed again (ux-spec §5.2, AD X-5). `play()` throws
  `SafetyError('not armed')` while disarmed. The ack is an operator aid, **not** the D-007 guard (that is the policy).
- Enforces the active SafetyPolicy (cap, signal types, channels, output label); the user level can go lower, never higher.
- **Reject, never clamp (binding, D-011/D-014):** a level request above the active cap is refused with a clear
  `SafetyError('level-above-cap', { requested, cap })` — in `buildPlan` and again in the governor. Nothing anywhere silently
  turns a request into a different level (the UI's level control simply can't go above the cap). engine-spec E-11 is
  aligned to this. The governor then checks the **finished buffer** (E-12): per selected channel RMS (one period,
  without fades) ≤ requested level + 0.01 dB and ≤ cap + 0.01 dB; peak ≤ −12 dBFS; every non-selected channel exactly 0.0.
  Any failure → refuse (throw), no sound.
- Fades on the master gain inside the cyclic prefix/suffix (E-9/E-10); the source stop is **scheduled when it starts**, so
  playback ends even if JS hangs; no `loop` in v1; `maxDurationS` mandatory (≤ 120 s).
- `stopAll()` (ramp ≤ 50 ms, E-14) bound to the STOP button and Esc by the UI; also triggered by `pagehide`, AudioContext
  `statechange` ≠ running, mic track `ended`, a capture gap, adapter close, device loss and any exception in the measurement
  flow. An aborted measurement is marked `aborted` and **not analysed** (no partial results). Navigation between views does **not** stop output (UX). **Hidden tab
  (`visibilitychange → hidden`) stops output and aborts a running measurement** (AD A-14; timers are throttled and STOP
  is out of sight).

**Sim adapter**: same interface. Virtual clock, runs faster than real time; output passes through a `SimRoom`
(`io/sim-room.js`): per channel IR (delay, gain, simple filters incl. a band-limited "sub" and a minimum-phase roll-off),
clock drift (ppm), additive noise (level, colour), optional injected **sample insertions/losses in the captured signal**
(how real USB/resampler glitches look, AD A-4), clipping, deterministic seed. Rooms can also be
built **from measured IRs** (e.g. converted `irs.npz`), which lets the QE run REW data through the full engine.
Selected by `?audio=sim[&room=<name>]` so Playwright can drive every flow without hardware. The WebAudio adapter requires
`?audio=live`; with no `audio` parameter there is **no** audio adapter (UI shows "audio off", §11.3).

### 3.2 Measurement plan and stimulus

**Method authority: `docs/engine-spec.md` (audio-engineer, E-01…E-43) + D-015.** This section fixes only formats and
boundaries; where it seems to differ from the engine spec on method, the engine spec wins and the architect fixes this text.

```js
MeasurementPlan = {
  sampleRate: 48000,             // fixed in v1 (E-02)
  stimulusVersion: 1,            // generator version (E-03…E-06); old generators are kept forever (AD A-6)
  periodSamples: 65536,          // L; 131072 allowed (verification through long filters, AD A-5)
  hadamardOrder: 4,              // M: 4 for 1–3 channels, 8 for 4 (D-015; AE: rows 1–3 stay for 3 ch, no IM path)
  hadamardRows: [1, 2, 3],       // row per channel; row 0 never assigned (D-015, E-07); 4 ch on M = 8: [1, 2, 4, 7] (v1.2)
  periodsPerSegment: 2,          // first period = cyclic prefix, second analysed
  blocks: 3,                     // B, default 3 (2–10; 1 = quick check, noise from ambient only)
  stimulusBandHz: [16, 21000],   // D-015; valid analysis band 20 Hz–20 kHz
  validBandHz: [20, 20000],
  levelDbfsRms: -35,             // per channel; > active cap → buildPlan throws (never clamped); E-01 convention (not AES17)
  channels: [{ out: 0, role: 'L', kind: 'main', seed: 4242, row: 1, trimDb: 0 }, …],   // default seed 4242 + 17·c (E-03);
                                 // trimDb 0…−20 from session.setup.channels; effective level = levelDbfsRms + trimDb
  timingRef: { out: 0 },         // must be in `channels` and of kind 'main' (buildPlan enforces it, AD A-9);
                                 // re-measuring a single channel always plays the reference too
  tPrerollS: 1.5, tSuffixS: 0.1, tFadeS: 0.05,
  tPostrollS: 1.5,               // buildPlan: max(1.5 s, latency from the level check + 0.5 s) (engine-spec v1.2)
  tPreS: 0.2,                    // IR pre-window; 0.6 when measuring through a phase-corrected FIR
}
```
The stimulus **as actually generated** is recorded in the result (`analysis.stimulus`: per channel the final seed after the
crest-factor rule E-03.6, the rotation index E-04, the level actually written). Programs are deterministic from plan +
stimulusVersion (bit-identical in Node and Chrome, E-06), so `X_c` (the FFT of the Float32 period actually written, E-05) is
recomputed in the worker, never stored. **This makes the generator a format** (AD A-6): a golden test pins SHA-256 of the
buffers for fixed plans per version; any change = a new version, and the old generator stays callable.

**Latency and the cyclic prefix** (AD A-5, engine-spec §2.2/§2.3): pass 0 finds the coarse arrival from the energy onset
after the pre-roll; the analysis windows are shifted by `D_shift`, so latency can be any size (covered by the post-roll);
only fade + arrival spread + `tPreS` + IR decay must fit in one period. E-21 checks fire `decay-longer-than-window` /
`latency-exceeds-postroll`; the UI suggests `periodSamples = 131072` or `tPreS = 0.6` for verification measurements.

### 3.3 Measurement result (`src/contracts/measurement.js`)

One `Measurement` = one run at one position, all channels of that run. Content per engine-spec §7.

```js
Measurement = {
  schemaVersion: 1,
  id, sessionId, positionId, createdAt,           // ISO 8601
  source: 'einmessen' | 'rew-import' | 'sim',
  status: 'ok' | 'invalid' | 'aborted',           // aborted runs are never analysed (E-14); invalid = E-18/E-26 etc.
  sampleRate: 48000,
  plan: MeasurementPlan,                           // exactly what was requested
  analysis: {
    engineVersion,
    stimulus: { perChannel: [{ out, seed, rotation, levelDbfsRms }], capDbfsRms },
    dEnvSamples, dShiftSamples, ambientDbfs,       // pass 0 (E-19)
    driftPpm, residualDriftPpm, driftPerChannel: [{ out, ppm, rhoSamples }],   // E-24…E-28
    warnings: string[], errors: string[],          // stable string codes, e.g. 'clock-discontinuity', 'input-clipping'
  },
  capture: { inputLabel, outputLabel, inputSettings, baseLatencyS, outputLatencyS, browser, peakDbfs, clipped: boolean },
  micCalId: string | null,                         // cal that belongs to this run (orientation in session setup); NOT applied
  timeRefS: number,                                // float64: where the design's t = 0 lies on this measurement's time axis
  recording: Float32Array | null,                  // raw capture, r = 0 at playback start, incl. pre-roll offset (§6)
  channels: [ChannelResult],
}
ChannelResult = {
  out, role: 'L' | 'R' | 'Sub' | string, kind: 'main' | 'sub', row,
  ir: Float32Array,             // RAW (never calibrated), built from H̄ · taper W (E-32); length L for einmessen
  t0S: number,                  // float64: time of ir[0] on the measurement's time axis (einmessen: D_shift/fs, E-33)
  sigma2Raw: Float32Array | null,   // σ² per bin of ir (one-block noise power, E-35), raw units
  blocks: number,               // B (σ² has 2(B−1) dof)
  noiseSource: 'blocks' | 'spare-row' | 'ambient',   // B = 1: spare row ≠ 0 if one exists, else pre-roll ambient (AE)
  ambientNoiseRaw: Float32Array | null,   // N_amb per bin from the pre-roll (E-39)
  tPeakS, tOnsetS,              // E-34, same time axis as t0S
  polarity: 1 | -1, polarityConfidence,
  lagPerBlockSamples: Float32Array,
  quality: { usefulBandHz: [lo, hi], q10Db, q50Db, coverage, irPeakToNoiseDb /* E-37b, diagnostics only */,
             grade: 'good' | 'ok' | 'weak' | 'unusable' },     // E-37a
}
```
Derived per-bin quantities (`N̄ = σ²/B`, bias-corrected `Ŝ = max(|H̄|² − N̄, 0)`, `SNR_avg = Ŝ/N̄` for the design,
`SNR_blk = SNR_avg/B`, `γ² = SNR_blk/(1+SNR_blk)` for display, E-35) and their display
smoothing (numerator and denominator separately, E-36), band SNR (E-37) are computed by engine helpers
(`display.snr(channel, …)`), **not stored** — one implementation, no stale copies. The valid/edge mask follows from
`plan.stimulusBandHz`/`validBandHz`. Spare Hadamard rows: a row ≠ 0 that no channel uses is a valid independent noise
estimate (fallback for B = 1); row 0 = noise + even-order distortion, diagnostic only (E-38).

**Timing convention — binding (resolves the engine-spec/architecture contradiction).** Each measurement has its own
time axis: einmessen = playback start (r = 0), REW import = REW's acoustic reference. On that axis:
- `t0S` (float64) = time of `ir[0]`. einmessen: `t0S = D_shift/fs` with `D_shift = round(D_env − tPreS·fs)` (E-19, E-33),
  so the earliest arrival sits ≈ `tPreS` into the IR (0.2 s raw → window −0.2 … +1.165 s; 0.6 s through phase-corrected
  filters). No other rotation.
- No `rawLagSamples` field: `analysis.dShiftSamples` and the absolute `tPeakS` carry the latency.
- `tPeakS` (float64) per channel = peak of |ir| of the **band-limited** (tapered) IR, refined by golden-section search on the exact band-limited continuous IR (E-34a; the parabola has ~0.1 sample bias; same refinement for cross-correlation lags); warning
  `arrival-ambiguous` if a second local maximum within ±5 ms is within 1 dB of the peak (AE).
- `timeRefS` (float64) = `tPeakS` of the timing-reference main of the same run (REW-equivalent acoustic reference);
  REW import: 0.
- The design uses `t0S − timeRefS` for every channel: `X(f) = DFT_N(ir) · e^(−j2πf·(t0S − timeRefS))`, then the
  −20 … +500 ms window — exactly `design_fir.fr()`. All channels of a run share the axis → relative L/R/Sub timing exact.
  The alignment scan uses this complex spectrum, never `tPeakS` differences (E-34).
- All time fields are JS numbers / Python floats (float64), never Float32.
Matches engine-spec v1.2 E-33/E-34.

**Mic calibration — binding (D-016; = engine-spec v1.2 E-42).**
Invariant: **measurement data is never calibrated; calibration is a view applied by the consumer.** `ir`, `sigma2Raw`,
`ambientNoiseRaw` and the recording are always raw. **DesignResult curves are the one calibrated product**: they come out
of `spectra.py`, carry `result.micCal`, and **never go through `applyCal`** (AD V-2). The plot layer therefore applies
`applyCal` only to series derived from a Measurement, never to series derived from a DesignResult; the series metadata
says which (`source: 'measurement' | 'design'`). Exactly two consumers apply it, each exactly once, to raw data:
the design (`spectra.py`, after the IR window on the 2^18 grid, bit-identical to `design_fir.fr()`) and the display
(`engine/cal.js` `applyCal`). Because no calibrated *measurement* is ever stored or passed on, and design curves are
marked by their source, a second application can't happen; there is no `calApplied` flag to get wrong.
- One rule, two implementations (JS display, Python design): `H_true = H_meas · 10^(−cal(f)/20)`, cal interpolated linearly
  in dB over log₂ f, held constant outside the file range. **Golden cross-language test** (A21): same cal file, same grid →
  JS and Python agree within 0.001 dB, including held edges and the UMIK header.
- **"Exactly once" test hook** (A21): a synthetic cal file with a constant +3.000 dB → the design's measured curve, the
  Analyze view's magnitude **and the Design view's plotted measured/predicted curves** all move by exactly −3.000 dB
  ± 0.001 dB (0× or 2× would show 0 or −6 dB). Cross-view checks are **like-for-like only** (BUG-014, AE + architect): the Analyze average
  computed **with the design's IR window** (−20 … +500 ms; test-only path in `tests/py/validation`, no product code) vs Design
  `curves.measured` for the same positions and smoothing ≤ 0.01 dB. Analyze's normal curve is the steady-state response over
  the full period, a different, legitimate quantity — its difference to Design measured is a **pure report without a bound**
  (it states the room's tail energy after 500 ms; e.g. 1–1.7 dB below 200 Hz at RT60 0.8 s is physically correct).
  Like-for-like verified by the QE: max 0.00001 dB. Labels: Analyze "measured (steady state, full period)", Design
  "measured as the design uses it (IR window −20 … +500 ms)". MAY later: an Analyze toggle "window: full / as in design"
  (needs a JS IR-window helper with a golden test against Python).
- Parsing (E-40) happens once, in `engine/cal.js` → `MicCal { f, db, sensFactorDb, serial, sha256, … }`; the design receives
  the parsed arrays, never the file.
- The DesignResult records `micCal: { id, sha256, orientation } | null`. `micCal = null` → the design runs only with
  `DesignParams.allowUncalibrated = true` (explicit "no calibration" confirmation); the export carries the flag.
- SNR/γ² are cal-independent (cal scales H and σ alike), so the engine's quality figures need no cal.
- REW imports are raw too (REW IRs exclude the cal, METHOD §3.4) → both sources are treated identically.

**Imported measurements** (`source: 'rew-import'`, D2 `npz_import.py`): one Measurement per position (`positionId` =
`'MLP'`, `'P2'`, …), channels `[{out 0, L, main}, {out 1, R, main}, {out 2, Sub, sub}]`, `ir` float32, `t0S` per channel from
`<pos>_<ch>_t0` (REW: each channel has its own t0S ≈ −1 s), `timeRefS = 0`, `micCalId` set by the importer; `plan`,
`analysis`, `capture`, `recording`, `sigma2Raw`, `ambientNoiseRaw` = null, `blocks` = 0, `quality` = null. Consumers handle the
nulls (Analyze hides SNR panels; the design doesn't need them).

**Key style across JS and Python:** the Python package uses the same camelCase keys as the JS typedefs (plain dicts,
arrays as `np.ndarray`), so marshalling is 1:1.

**Errors and warnings** are stable string codes from engine-spec (e.g. E-17 capture gap → abort, E-18 `input-clipping` →
invalid, E-26 `clock-discontinuity` → invalid (no repair), E-25 `drift-inconsistent`, E-21 window checks, E-16 raw input
not confirmed → refuse). The list of codes lives in `src/contracts/measurement.js` so the UI can map each to a tooltip.

### 3.4 Engine public API (`src/engine/index.js`)

```js
createAdapter(kind, opts) → AudioAdapter          // 'webaudio' | 'sim'
createEngineClient({ mode: 'worker' | 'inline' }) → EngineClient
EngineClient.analyse(recording: Float32Array, plan) → Promise<Measurement-without-ids>      // progress events
runMeasurement({ adapter, client, plan, governor, signal: AbortSignal, onProgress })
    → Promise<Measurement>       // phases: 'prepare' | 'playing' (elapsed/total) | 'analysing' (pass 1/2) | 'done'
buildPlan(partial) → MeasurementPlan              // fills defaults, validates (channels ≤ order etc.)
parseMicCal(text, filename) → MicCal                 // E-40
display: { logGrid(fminHz, fmaxHz, ppo), smoothPower(...), smoothComplex(...), snr(channel, opts) /* E-35…E-37 */,
           applyCal(tf, freqs, micCal) /* the JS cal implementation, display only */,
           groupDelayMs(...), etc(...), irToTf(ir, t0S, nfft) }         // display-only helpers
SafetyGovernor, SafetyError                      // createSafetyPolicy / parseSafetyUnlock are NOT exported (test-only,
                                                 // imported by tests directly from io/safety-policy.js)
```
**Interim results during a run (D-040; display only, never persisted):** `runMeasurement`'s `onProgress` additionally emits
```js
{ type: 'prepare', stimulusSpectrum: { [driverId]: { fHz: Float32Array /* 1/3-oct centres */, dbfs: Float32Array } } }
{ type: 'block', block: n, blocks: B, status: 'preliminary' /* block 1 */ | 'converging' /* ≥ 2 */,
  grid: { fHz: Float32Array },                      // display log grid, 1/48-oct points, 20 Hz–20 kHz (sent once)
  perDriver: { [driverId]: { magDb: Float32Array,   // running average, magnitude only, smoothed 1/6 oct (E-44), raw
                                                    // (UI applies applyCal)
                             snrDb: Float32Array,   // block 1: from room noise (pre-roll, E-39); from block 2: block variation
                             snrSource: 'ambient' | 'blocks',
                             q10Db?: number, deltaDb?: number /* median |Δ| vs previous running average, valid band */,
                             warnings: Array<'hf-preliminary' | 'unsettled' | 'drift-provisional'> } } }
{ type: 'done', measurement }                       // the final, fully analysed result (the only thing that is saved)
// first 'block' event additionally: ambientSpectrum { fHz, dbfs, calibrated: false }  (UI applies applyCal, like raw data)
// engine helper: programSpectrum(program) → { [out]: { fHz, dbfs } } (1/3 oct) for the dock (R4)
```
- Keys are driver ids (D-034); before the topology lands in contracts, output indices as strings.
- **Where:** the engine worker already receives the capture chunks (§1.2). After each block's last analysed window has been
  captured, it runs the interim pass of **engine-spec E-44 (v1.12)** in parallel with capture: provisional drift ε from
  all segment lags so far, applied as a **per-segment phase correction (no resampling**, for the < 1 s target), separation,
  running average; magnitude only (1/6 oct), convergence Δ, SNR as above — never stored. Worker → client event
  `interimUpdate`, mapped by `runMeasurement` to the `block` progress event.
- **Streaming capture path:** no new adapter API is needed — the capture worklet already streams frame-stamped chunks
  directly to the engine worker over the capture `MessagePort` (§1.2, §3.1); the worker assembles the recording *and* feeds
  the interim pass from the same chunks. `captureStream` (reserved for US-007, §3.5) stays reserved; if US-007 needs an
  open-ended stream, it reuses this port mechanism. **Target latency block end → event < 1 s.** The heavy final analysis
  runs only after the run (unchanged).
- **No interference:** capture chunks queue in the worker's port while an interim pass runs (no loss; contiguity is checked
  by frame stamps, not wall-clock); the live worker (§13.1) is a separate thread and keeps feeding the mic RTA; the acoustic
  watchdog runs worklet → gate. A test asserts that interim passes don't change the final Measurement (bit-identical with
  interim on/off) and don't cause frame gaps.
- **Cancel:** unchanged — STOP aborts, nothing is saved; the UI keeps the last interim state greyed ("stopped — not saved").

Worker RPC: `{ id, op, args }` → `{ id, ok, result | error }`, plus `{ id, progress }`. Transfer lists for all typed arrays.
Abort = `{ op: 'cancel', id }`; the worker checks between passes.

### 3.5 Deferred (interfaces reserved, not scheduled)
- **Live TF view → US-007** (draft, owner selects later): continuous Smaart-like TF + coherence. Not in US-001…005.
  Constraints that keep it addable without breaking anything:
  - `Program.loop` is already part of the adapter interface (v1 governor rejects `true`; US-007 would allow it with
    a heartbeat-bounded duration); `capture()` gets a streaming sibling `captureStream(startFrame, port)` that emits chunks
    instead of resolving once — the worklet → engine-worker `MessagePort` path is the same in both.
  - The analysis is per-segment internally (`analysis.js` exports the per-segment separation step), so a streaming
    analyser (`live.js`, engine worker ops `liveStart/liveStop`, `liveUpdate` events) reuses it on a rolling block.
  - A live update has the `ChannelResult` shape (without `ir` persistence), so the Analyze plots can render it unchanged.
  - UI: superseded by §14 (Live is a mode of the dock/Measure view, no own route).
- **Log sweep** (D-006: optional/later). `signalType: 'sweep'` reserved; the strict policy rejects it (a future owner decision would be needed).
- **mugge adapter** (US-006): later / out of scope (D-029).

---

## 4. Design

### 4.1 Boundary

The design worker is spawned lazily on first use (Design view opened, or "Design" pressed). It loads Pyodide from
`vendor/pyodide/` (`PYODIDE_LOCAL_URL`; CDN `PYODIDE_CDN_URL`, pinned 0.27.2 like the spike, only as fallback with a visible
"online" warning; AD A-11), `loadPackage(['numpy','scipy'])`, fetches the files of
`src/design/py/einmessen_design/` (a manifest in `config.js`) into the Pyodide FS and imports the package. Progress states:
`idle → loading-runtime → loading-packages → ready → running → ready | error`.

```js
DesignClient = {
  status, on('status', cb),
  async getPresets() → { dj, 'dj-lowlatency', live: DesignParams }
      // reads src/design/presets.json (fetch) — available WITHOUT loading Pyodide, so the inspector can show
      // "modified from default" immediately
  async loadMeasurements(sessionKey, measurements: Measurement[], micCal: MicCal | null)   // parsed cal arrays (f, db)
      // sends IRs once per session (transferred); the worker caches the windowed spectra X(pos, ch) keyed by
      // measurement id + content hash, so variant runs don't resend ~8 MB
  async run(params: DesignParams, { onProgress, signal }) → DesignResult
  async importNpz(bytes: ArrayBuffer, opts) → Measurement[]     // rew-api irs.npz → Measurements (US-004)
  terminate()                                                    // also = hard cancel
}
```
Marshalling: JS passes one JSON string (params + metadata without arrays) and a flat list of typed arrays referenced by
index (`{ "$a": 3 }`). `pyodide_entry.py` converts each with `np.asarray(buf.to_py(), dtype=np.float32)` (one copy) and
calls `einmessen_design.run_design(meta: dict, arrays: list[np.ndarray])`. Back: Python returns
`(json_str, [ndarray…])`; JS copies each via `getBuffer()` into a fresh `Float32Array` and transfers it to the main thread.
The CPython tests call the same `run_design(meta, arrays)`, so Pyodide and CPython run identical code apart from the glue.

### 4.2 Design parameters (`DesignParams`, all explicit; defaults only in `presets.json`)

**No rig values in presets (BUG-079 class, D-032; ruling 2026-12-24):** `presets.json` carries only *method/application*
choices (phases, target, smoothing, level/correction rules, AP policy, FIR lengths, alignment search range). It does **not**
carry `channels`, crossover/HP frequencies and orders, `bandsHz.main/sub`, `alignment.bandHz`, or the roll-off model's
`rolloffTopHz` / `fitLoHz` (speaker-specific; derived from the topology edges and measured −6 dB points per §11.2 / AE).
`bandsHz` stays as an empty per-driver override map `{}`. `phaseCorrection.enabled` in a preset means "enable if the
METHOD §8 validation passes", never "on regardless". **Default = no speaker setup (D-065, supersedes the `topology-required` refusal):** without a user topology every output
is a **black-box full-range channel** — `blackBoxTopology(channels)`: one input per output, one driver per output with
`way: 'full'` (or **`way: 'sub'`** where the channel's kind is `'sub'` — a hint only: it keeps the ladder's sub band and
identity rule and round-trips through `channelsFromTopology`; still no edges, no protection, `blackBox: true`, black-box
under BB-3), **open band edges** (`band.low/high = null`, bands from its own measured −6 dB points, F-81c), routes 1:1, no
crossover, no sub alignment, no protection HP, AP off. The design corrects each output cut-only for the room; a topology
is optional extra knowledge that enables crossovers, alignment, shared drivers and protection. Level across black-box
outputs (AE): **one common L0** — all black-box outputs are treated as **one component** (a black box usually plays one
system; per-output L0 would leave an L/R imbalance uncorrected); F-82 `level-outlier` (> 6 dB from the median) with its
exclude option covers unrelated outputs such as a monitor. **Makeup common** (F-87 over all outputs). No alignment/delay;
correction and level bands from F-81c; AP/roll-off **off** (F-86, even if f6_lo < 60 Hz); stimulus HP only where a
protection is confirmed. Stored legacy designs keep running (snapshot
params). The owner's rig
lives only in her session topology and, for A8, in the committed regression fixture `tests/fixtures/rew-reference-topology.json` (§19); the contract golden uses a neutral example (`src/contracts/golden/topology-example.json`).
Presets (design-spec v1.1, AE; D-003): **`dj` = rew-api EA** (field values below); **`dj-lowlatency` = EA0**
(`phaseCorrection.enabled=false`, `subHighpass.phase='minimum'`, `fir.preS=0.05`); **`live`** = new: everything minimum phase
(`crossover.phase='minimum'`, `subHighpass.phase='minimum'`), phase correction off, `fir.preS=0.002`, `fir.fadeInS=0.001`, `alignment.delayRangeMs=[-8, 8]`, latency per filter
≤ 10 ms (design-spec v1.2 F-34/F-44).
Exact preset values live only in `presets.json` (AE-owned content, worker-design file).

```js
DesignParams = {
  schemaVersion: 1, preset: 'dj' | 'dj-lowlatency' | 'live' | 'custom', name: 'EA',
  measurementIds: [...],
  channels: [{ out: 0, role: 'L', kind: 'main' }, { out: 1, role: 'R', kind: 'main' }, { out: 2, role: 'Sub', kind: 'sub' }],
                                       // v1: ≥ 1 main, ≤ 1 sub (schema allows more)
  fft: { n: 262144 },  grid: { fminHz: 10, fmaxHz: 23000, ppo: 96 },
  irWindow: { startS: -0.020, fadeInS: 0.010, fadeOutStartS: 0.300, endS: 0.500 },
  micCalId: string | null,  allowUncalibrated: false,   // micCalId null → refused unless allowUncalibrated
  weighting: {                          // US-003 head-position weighting (METHOD §12, AE ruling)
    positions: { [positionId]: number },               // broad average weights (default 1, normalised within the set)
    bass: { enabled: false, belowHz: 150, transitionOct: 1, positions: { [positionId]: number } },
      // M = α·P_cluster + (1−α)·P_broad in power; α = raised cosine in log₂ f, 1 below 106 Hz → 0 above 212 Hz;
      // same α for mains and sub; default disabled in all presets (EA reproducibility); UI suggests it once ≥ 3 cluster
      // positions incl. the MLP exist. The cluster is a user tag per position (`session.positions[].bassCluster`);
      // the UI resolves the tags into these explicit weights, so the params stay self-contained
  },
  smoothing: { breakpointsHz: [150, 600, 2000], widthsOct: [1/24, 1/6, 1/3] },
  target: { shelfDb: 5, shelfFlatBelowHz: 40, shelfZeroAtHz: 120, tiltDbPerOct: -1, tiltFromHz: 200 },
  level: { percentile: 10, dipThresholdDb: 3, dipMedianWindowOct: 1,
           bandsHz: { main: [250, 10000], sub: [32, 180] }, common: true },
  correction: { bandsHz: { main: [150, 12000], sub: [30, 250] }, outsideBand: 'hold', boxcarPoints: 9, boxcarPad: 'edge',
                phase: 'minimum' },
  crossover: { type: 'lr', order: 4, fcHz: 200, phase: 'zero' | 'minimum' },
  subHighpass: { fcHz: 22, order: 8, phase: 'zero' | 'minimum' },
  phaseCorrection: { enabled: true, rolloffTopHz: 38, rolloffFadeHz: 3, fitLoHz: 27, slopeDbPerOct: 40, floorDb: -60,
                     appliesTo: 'all',          // the all-pass is identical in every channel (keeps XO alignment)
                     modelSource: 'self' | 'override', modelOverride: { f: Float32Array, db: Float32Array } | null },
  alignment: { bandHz: [90, 400], smoothingOct: 1/24, delayRangeMs: [-10, 20], polarity: 'scan' | 'normal' | 'inverted',
               positionWeights: 'equal',         // scan stays unweighted over all positions, even with bass weighting
               negativeDelay: 'advance-sub' | 'delay-mains',
               manual: { [driverId | legacy role]: { delaySamples: int, polarity: 1 | -1 } } },   // default {} (F-89)
      // how a negative sub delay k is realised: dj/dj-lowlatency 'advance-sub' (inside the sub filter, within its
      // pre-delay), live 'delay-mains' (+|k| on the mains, F-34). filters[].extraDelaySamples = alignment delay contained
      // in that filter; latencyMs[role] = (preDelaySamples + max(0, extraDelaySamples)) / fs. Validation: fadeInS ≤ preS
  fir: { preS: 0.5, postS: 0.7, fadeInS: 0.05, fadeOutS: 0.1 },   // validation: preS + postS ≤ 2.0 s (F-93, = the
                                                                   // engine's tap limit; raising it = owner/AE decision)
  checks: { errorBandHz: [28, 20000], errorFloorDb: -40, gainBandHz: [0, 24000] },
      // gainBandHz = full band (D-002 "at any frequency", A9) — also the band for the cut-only trim; the 10 Hz–20 kHz
      // figure is reported too (METHOD §9). (AE's `fadeHz` = `phaseCorrection.rolloffFadeHz`.)
  makeup: { bandHz: [500, 2000], roundDb: 0.5 },   // metadata only, never applied in the FIR (D-002), see §4.3
}
```
`modelOverride` = `{ f, db }` on any grid, interpolated linearly in log₂ f onto FL. Helper
`rolloff_model(measurements, params, shelfDb = 5) → { f: FL, db: R }` (Python, also design-client op `rolloffModel`; `shelfDb`
explicit because design_fir's `rolloff_from` hard-codes 5.0) computes it from another
series, e.g. rew-api `old_position_1/irs.npz` for A8. `modelOverride` replaces `--rolloff-from`: the result of any design contains its roll-off model `R`, and the UI can save it as
a reusable "speaker roll-off profile" (store) and feed it into a design at another seat.

### 4.3 Design result (`DesignResult`)

```js
DesignResult = {
  schemaVersion: 1, designVersion, params: DesignParams (resolved, echo), createdAt /* set by JS */, runtimeMs,
  positions: [positionId…],                      // positions actually used
  micCal: { id, sha256, orientation } | null,
  grid: { f: Float32Array },                     // FL, log grid shared by all curves below (~1070 points)
  filters: [{ out, role, taps: Float32Array, sampleRate: 48000, preDelaySamples, extraDelaySamples, lengthSamples }],
  latencyMs: { [role]: ms },                     // per filter (design-spec v1.1): pre-delay + any delay moved onto it —
                                                 // e.g. live: a negative sub delay is applied as +|k| on the mains
  latencyMaxMs,                                  // max over filters = system latency (D-003/D-004: shown per variant)
  alignment: { subDelaySamples, subDelayMs, polarity: 1 | -1, lossDb, worstDb, lossNoAlignDb,
               scan: { delayMs: Float32Array, lossDb: Float32Array, lossDbInverted: Float32Array } },
  level: { targetLevelDb, perChannelDb: {role: dB}, dipsHz: {role: [[lo, hi], …]} },
  makeupDb,          // −10·log10(Σ_{pos,mains} Σ_{FL∈500–2000} |X·H|² / Σ|X|²), rounded to 0.5 dB, same for all channels;
                     // METADATA ONLY (D-002). REAPER's +6 dB sub (stereo→mono averaging) is an export/playback note, not design
  splOffsetDb: null, // not reproduced in v1
  checks: { maxGainDb: {role}, maxGainAtHz: {role},          // exact DFT of the windowed float64 FIR over gainBandHz
            maxGainDbFloat32: {role},                         // re-checked on the exported float32 taps
            maxGainDb10to20k: {role},                         // METHOD §9 comparison figure
            cutOnlyTrimDb: number,         // cut-only by construction (AE v1.2): if max over all channels of maxGainDb > 0,
                                           // ALL channels are scaled by −(max + 0.01 dB) (relations kept); else 0
            cutOnlyPass: boolean,          // all maxGainDb AND maxGainDbFloat32 ≤ 0.0 exactly (no tolerance) after the trim;
                                           // otherwise export is blocked (D-002)
            firErrorDb: {role}, firErrorDeg: {role}, truncationDb: {role} },
  preRinging: { [role]: PreRinging, system?: { [positionId]: { [pair]: PreRinging } } },   // MAY: system LP 200 Hz
  curves: {                                       // all Float32Array on grid.f
    measured: {role: dB},  measuredPerPosition: {role: {positionId: dB}},
    target: dB,  correction: {role: dB},  rolloffModel: dB,
    filterMagDb: {role}, filterPhaseDeg: {role}, filterGroupDelayMs: {role},
    predicted: { [positionId]: { [main+sub]: dB } },  predictedAverage: dB,  predictedMinusTarget: dB,
    systemGroupDelayMedianMs: Float32Array,
  },
  warnings: string[],
}
```
Filters are on the full sample grid; curves are on the log grid only (≈ 4 kB each), so a design result is ~0.7 MB for three
1.2 s filters and stays cheap to store and compare.

**PreRinging** (AE ruling; per filter, broadband, on the final windowed taps; t relative to the design t = 0 =
`preDelaySamples`): `{ preEnergy5msDb, preEnergy30msDb, prePeakDb, onsetMs }` —
`preEnergyXmsDb = 10·log10(Σ_{t<−X ms} y² / Σ y²)` (5 ms ≈ crossover, 30 ms ≈ phase correction); `prePeakDb` = max Hilbert
envelope at t < −5 ms re the envelope maximum; `onsetMs` = earliest t with envelope ≥ −40 dB re its maximum (negative).
No band filters (a 1/3-oct filter at 32 Hz smears ±50 ms itself). Reference values = what this definition yields for
FIR_EA_*/FIR_EA0_*; METHOD's "−18 to −19.5 dB" came from a different evaluation and is **not** a tolerance.

**`diagnostics` (optional, transient — ruling 2026-12-22).** `DesignResult.diagnostics` is an optional top-level key for
test hooks (QE D-PAR: Pyodide vs native parity) and debugging. Contents:
`{ tapsFloat64Sha256: {role: hex string}, dipMask: {role: Uint8Array}, levelMask: {role: Uint8Array}, makeupRawDb: number,
tapsFloat64?: {role: Float64Array} /* only when run(..., { diagnostics: true }) */ }`. Rules:
- **Transient:** never persisted and never exported. `src/store/` strips `diagnostics` before any IDB write, session export
  and filter export; it is therefore exempt from the Float32/Float64-only rule (principle 4) — `Uint8Array` masks are
  allowed here and nowhere else.
- **Never load-bearing:** no UI, store or export logic may read it; anything a user needs (e.g. dips) has a real field
  (`level.dipsHz`).
- The JS validator accepts `diagnostics` as optional with the keys above (extra keys inside it are tolerated for future
  test hooks; values must be number, string, Uint8Array/Float32Array/Float64Array, or maps of those). `_internal` (CPython
  `internal=True` only) must never cross into JS; the validator rejects it.

Fields not yet produced by D1 (`makeupDb`, `preRinging`, prediction curves) are `null` until D3; consumers handle null.

---

## 5. UI

**Flows, layout, tokens, tooltip texts and plot conventions are specified in `docs/ux-spec.md` (ux-specialist) — that
document is binding for worker-ui; this section only fixes the structure and the contracts.** ux-specialist review:
PROCEED WITH NOTES (2026-12-22), notes incorporated below.

### 5.1 Routes and views
| Route | View | Notes |
|---|---|---|
| `#/` | Landing | new session, continue, recent sessions, import |
| `#/setup` | Setup | devices, channel map, before-any-sound checklist, level check, mic cal, room noise |
| `#/measure` | Measure | guidance card, input meter, segmented progress, result card (Keep/Redo/Discard); **no big plots** |
| `#/analyze` | Analyze | plot stack (magnitude, phase, GD, IR/ETC, SNR/coherence), overlays, timing table |
| `#/design` | Design | variants incl. **Compare** (Shift+click a second variant card overlays it + metrics side by side) |
| `#/export` | Export | filter zip, gains statement, session export/import |

- **Free views, no wizard, never locked.** Guidance = one-line Guide strip + step badges in the nav (✓, n/m, ↻ stale,
  !, ✕), all computed by selectors.
- Glossary and shortcut list are overlays (`?`), not routes. Live TF (US-007) will be a **mode toggle in Measure**, not a
  route (the `live` state key stays reserved).
- **Navigation never starts or stops output.** Output continues across views; the header shows the live output band.
  STOP/Esc work everywhere.
- Measure and Analyze share plot **components** (`src/ui/plot/`), not views.

### 5.2 App state (`src/ui/state/`)
One observable store, plain objects, immutable updates, `useStore(selector)`. Derived things (step badges, stale flags,
per-channel grades, channel colours) are **selectors, never stored**.
```
{ route,
  session: Session,                                 // persisted, §6 (incl. safety ack, roomNoise, positions flags)
  measurements: { [id]: MeasurementSummary },       // big arrays in IDB + LRU cache
  audio: { adapterKind, status, devices, openInfo, governor: { capDbfs, policy: 'strict', unlockFileIgnored: boolean, armed, gateOk },
           playing: { kind: 'measure'|'levelCheck'|'identify'|'liveTf', channels, levelDbfs, startedAt, durationS } | null,
           meter },                                  // `playing` drives the header band and disables start buttons
  measure: { phase: 'idle'|'countdown'|'playing'|'analysing'|'review', activePositionId, startDelayS,
             countdownEndsAt, progress, pendingResult: { measurement, grades, autoKeepAt } | null, errors: {} },
  analyze: { … },                                    // persisted per session in `settings` (see below)
  design: { workerStatus, presets,                   // presets from DesignClient.getPresets()
            variants: { [variantId]: { status, progress, error } }, selectedId, compareId,
            history: { [variantId]: { past: [], future: [] } } },   // undo, 50 steps, memory only
  ui: { guideDismissed, disclosures: {}, railCollapsed, inspectorCollapsed, theme, overlays } }
```
- `analyze` (persisted in `settings` under `analyze:<sessionId>`): `panels, rangePreset, xRange, markers (A–D),
  fadeByCoherence, normalise, levelUnit ('rel'|'spl'), traces ('individual'|'average'|'weighted')`.
- **Errors belong to their entity** (setup section, position, run, variant) — no global `lastError`. Toasts only for
  confirmations.
- **The hover cursor is not in the store** (60 Hz). It lives in a plot-group-local channel (uPlot sync) and is mirrored to
  the inspector, throttled.
- **Stale designs:** each design record stores `inputsFingerprint` = hash(resolved params, included measurement ids +
  their `analysis.engineVersion`, micCalId). Selector `isStale(design)` compares with the current inputs.

### 5.3 Plot wrapper contract (U2, `src/ui/plot/`)
- Semantic series API: `{ role: 'average'|'weighted'|'position'|'mlp'|'target'|'prediction'|'before'|'compare'|'noise'|
  'correction', channelRole, source: 'measurement'|'design'|'live', data }`. Cal (`applyCal`) is applied only to
  `source: 'measurement'` series; `design` series and `live` series with `calibrated: true` are already calibrated
  (§3.3, §13.1, A21). The style table (ux-spec §4.5) lives **only** in the wrapper; colours come from CSS
  variables and are re-read on theme change.
- Panels in a stack share the log x scale (default 20 Hz–20 kHz), cursor and zoom (uPlot sync). The IR/ETC view is the same
  wrapper with a linear ms axis and presets Arrival/Room/Full/Pre-ring.
- Readout box = custom DOM (ux-spec §4.3), not uPlot's legend; individual positions collapse to a min…max row per channel.
- Data is reduced to the plotted log grid with min/max preserved (≥ 2 points per pixel column) before `setData`; store
  changes go through `setData`/`setSeries`, never by rebuilding the instance. ResizeObserver + devicePixelRatio.
- Fade by coherence: ~6 opacity buckets as sibling paths (or a draw hook); group delay sets points with SNR < 10 dB to null.
- Overlays via draw hooks (deviation band, correction-range bands, hatched held regions, SNR < 10 dB shading, 0 dB line +
  tint above it on correction plots, arrival markers, window fades, pre-ringing tint, markers A–D).
- Interaction, legend chips, `stale`/`computing` props, PNG/CSV export, keyboard + aria-live readout: per ux-spec §4.4
  and the UX review notes (worker-ui brief).

### 5.4 Tooltip system (`src/ui/tips.js` + one delegated listener)
- Entry shape: `{ group, title, short, why?, unit?, ref? }`; texts copied verbatim from ux-spec §3.3. `group` drives the
  glossary overlay.
- Numbers: every displayed number has a tip with a generated value line (precise value, unit, source) via
  `data-tip-value` or a formatter.
- One delegated listener (mouseover/focusin), one tooltip element, `aria-describedby` while shown; delays 350 ms hover,
  immediate on focus, 400 ms long-press on touch. No `title=` attributes.
- Disabled controls carry a reason tip → use `aria-disabled` + guard (native `disabled` swallows events).
- **Esc:** the global handler always stops output first; **nothing may `stopPropagation` Esc** (inputs and dialogs
  included). Esc also closes an open tip.
- Tests: every used key exists, no unused keys (unit); every interactive element has a tip (E2E).

### 5.5 UX review gates for worker-ui
Tier A elements (STOP, header output band, level control/cap, before-any-sound checklist, start buttons, Measure run state
machine) need ux-specialist consultation **before** they're built. After U1: screenshots at 1440×900 and 768 px width to the
ux-specialist before the views. U2: screenshot of a magnitude + SNR stack reviewed before U6/U7 use it. Tokens: copy
ux-spec §2.2 verbatim into `src/styles/tokens.css` (no separate deliverable).

---

## 6. Persistence (`src/store/`)

**IndexedDB** database `einmessen`, version 1. On the first save the store calls `navigator.storage.persist()` and shows the
result (otherwise Chrome may evict a venue measurement under storage pressure, AD A-7). Object stores (all records carry `schemaVersion`):

| Store | Key | Indexes | Content |
|---|---|---|---|
| `sessions` | `id` | `updatedAt` | `Session` (small) |
| `measurements` | `id` | `sessionId`, `positionId` | `Measurement` (typed arrays stored natively; structured clone) |
| `designs` | `id` | `sessionId` | `{ schemaVersion, id, sessionId, label, template: 'dj'\|'dj-lowlatency'\|'live'\|'custom', latencyBudgetMs (live default 20), overrides, allowUncalibrated, params, inputsFingerprint, result: DesignResult, note }` — **`overrides`** = the user's edits as a sparse diff against the template's preset (the editing source of truth; undo history works on it); **`allowUncalibrated`** = the variant-level user confirmation, resolved into `params.allowUncalibrated`; **`params`** = the resolved DesignParams snapshot that produced `result` (template preset ⊕ overrides ⊕ session: measurementIds, topology, weighting, micCalId). Before a run the UI resolves params from template + overrides; staleness compares fingerprints of the resolved params (§13.4). |
| `micCals` | `id` | — | `MicCal = { id, name, serial, sensFactorDb, f: Float64Array, db: Float64Array, filename, text /* file content */, sha256 }` (E-40/E-42; orientation lives in the session setup) |
| `traces` | `id` | `sessionId` | reference traces (RTA / live-TF snapshots), §14 |
| `profiles` | `id` | — | reusable roll-off models `{ id, name, f, db, sourceDesignId }` |
| `settings` | `key` | — | last devices, level, UI prefs |

```js
Session = { schemaVersion: 1, id, name, createdAt, updatedAt, appVersion,
  setup: { adapterKind, outputLabel, inputLabel, sampleRate: 48000,
           channels: [{ out, role, kind, name, group /* free text, non-empty, trimmed, ≤ 64 chars (D-039) */,
                        chainGainDb /* metadata only */,
                        trimDb /* 0…−20, applied before the governor's check */ }],
           levelDbfsRms, timingRefOut, micCalId, micOrientation: 0 | 90, blocks },
  safety: { ackAt, deviceKey } | null,   // before-any-sound checklist; deviceKey = hash(outputId, inputId, sinkId)
  roomNoise: { dbfsRms, spectrum: Float32Array, at } | null,
  positions: [{ id, label, order, weight: 1, bassCluster: false, isMlp: false /* exactly one */, excluded: false,
                patternSlot, note }],
  measurementIds: [], designIds: [], activeDesignId: null }
```
Channel colour is derived from role (not stored). `excluded` positions are kept but never sent to the design.

Migrations: `db.js` holds `MIGRATIONS[n]` per version; records are upgraded on read if `schemaVersion` is older. Unknown
newer versions are refused with a clear message.

**Raw recordings** (`Measurement.recording`, ~6 MB per take) — **one rule (ruling 2026-12-24, matches US-011 eb7eb74):**
the **active** take of a position and every **pinned** take keep their raw recording, so they can be re-analysed when the
engine improves (`engineVersion` / `stimulusVersion` tell which ones are stale, A-6). When **Keep** makes a new take active,
the superseded take's raw recording is dropped unless it is pinned; its analysed result (IR, σ², quality) stays, so it
remains viewable and comparable, just not re-analysable. Pinning is the explicit way to keep a raw recording. The session
export can additionally omit all raw recordings ("without raw recordings").

**Session export/import** (US-005, AD A-7): one zip `<name>.einmessen.zip`: `session.json` =
`{ format: 'einmessen-session', formatVersion: 1, exportedAt, session, measurements, designs, micCals, profiles }` in which
every typed array is replaced by `{ "$array": "arrays/<n>.f32" | "arrays/<n>.f64", "length": n }`; the arrays are stored as
raw little-endian files. Built from Blob parts (no giant strings), never while output is playing. Option "without raw
recordings" for sharing. Lossless round trip (bit-identical arrays) is a test. Import assigns new ids if they collide and remaps every reference listed in `ID_REFERENCES`
(`src/contracts/session.js`): `session.id`, `session.measurementIds`, `session.designIds`, `session.activeDesignId`,
`session.setup.micCalId`, `measurement.id/sessionId/micCalId`, `design.id/sessionId`, `design.params.measurementIds`,
`design.params.micCalId`, `design.result.params.*` (same fields), `design.result.micCal.id`, `micCal.id`, `profile.id`,
`profile.sourceDesignId`. Position ids are session-scoped (`session.positions[].id`, `measurement.positionId`,
`weighting.*.positions` keys, `design.result.positions`) and are **not** remapped. Settings are not part of the export.
The golden contract fixtures (§2) use the same `$array` convention with base64 inline (`{ "$f32": "…" }`) since they're tiny.

**WAV format:** RIFF/WAVE, `WAVE_FORMAT_IEEE_FLOAT` (3), 32-bit, fmt chunk 18 bytes (cbSize = 0) + `fact` chunk; any
length (D-005); > 4 GB refused. The reader accepts fmt 16/18/40 (extensible), float32 and PCM 16/24/32 (tests, imports).

**Filter export** (US-005, D-034, D-035; ux-spec §1.8/§8.7): zip (store-only) `einmessen_<session>_<variant>.zip`.
- **Layouts:** `group` (default) — one multichannel WAV per Setup group, channel order = the drivers' row order in the
  Setup editor; `per-driver` — one mono WAV per driver. ("Tops + Sub" is not a layout any more; it is the 2.1 Setup
  template's grouping.)
- **File names:** `FIR_<variant>_<group>.wav` / `FIR_<variant>_<driverName>.wav`; variant, group and driver names
  sanitised to `[A-Za-z0-9._-]`. If two files would get the same name after sanitising → **refuse** with a message naming
  the clash (no silent suffixing).
  Legacy group values `'tops'` / `'sub'` map to the file-name parts `Tops` / `Sub` (`FIR_<variant>_Tops.wav`, keeps the
  owner's existing file names); a channel with no group gets the default group `Mains` (orchestrator decision).
- **WAV:** the session rate (44.1/48/96 kHz, D-035), IEEE float 32-bit, any length (D-005; ≤ 2.0 s per F-93).
- **Provenance of every export (ruling 2026-12-24):** `meta.json` (and the session export's `session.json`) carry
  `generator: { app: 'einmessen', appVersion, gitCommit | null, gitDirty | null, designVersion | null, designVersions?:
  [...], engineVersions: [...], stimulusVersions: [...] }`. `appVersion` = the constant `APP_VERSION`, one definition in
  **`src/ui/version.js`** (worker-ui; the store receives it as a parameter, so no new dependency), bumped by the CM per
  release. `gitCommit` / `gitDirty` = `{ commit, dirty }` from `/version.json`, served by `tests/serve.py` at request time
  (no build step, no committed generated file); both `null` when served otherwise. `designVersion` from
  `DesignResult.designVersion` in `meta.json`; in the session export (several designs) `designVersion: null` plus the
  distinct `designVersions[]`. `engineVersions` / `stimulusVersions` = the distinct values of the measurements used.
  Replaces the bare `appVersion` field. The **whole `generator` block (and `createdAt`) is excluded from
  `designFingerprint`** — the fingerprint answers "is this the current design?", so a new commit or app release must not make
  exports of an unchanged design look stale.
- **`meta.json`:** `{ format: 'einmessen-filters', formatVersion: 1, generator, variant, template, createdAt, sampleRate,
  designFingerprint, latencyMs: { [driverId]: ms }, latencyMaxMs,
  files: [{ name, group?, sha256, lengthSamples, channels: [{ index /* 1-based in the file */, driverId, driverName, out,
            preDelaySamples, extraDelaySamples, latencyMs }] }],
  topology /* resolved: inputs, drivers, edges, routes — the routing matrix the filters assume */,
  gains: { carriedByFiles: { makeupApplied: false /* D-002 */ },
           playbackMustProvide: [{ kind, driverId?, group?, gainDb?, text }] },
  notes: [{ group?, text }] /* optional user playback notes */,
  alignment, checks, params /* resolved DesignParams */, weighting, micCal: { name, serial, sha256 } | null,
  allowUncalibrated, measurements: [{ id, positionId, take, createdAt }] }`.
- **Gains statement** (`playbackMustProvide`, generated in `export-filters.js`, generic — no product-specific default):
  - `kind: 'routing'` per driver: "feed driver X with Σ (input × 10^(gainDb/20)) over its routes" — for a **shared driver**
    additionally "if your playback system *averages* its n inputs instead of summing, add +20·log10(n) dB" (AE; n = 2:
    +6.02 dB, the REAPER case);
  - `kind: 'makeup'` per connected component (D-034 level rule): the make-up gain the playback side may add
    (`design.result.makeupDb`), never applied in the files;
  - `kind: 'chain'` per driver: the measurement-time chain gain the filters assume (`drivers[].chainGainDb`, metadata
    only, optional). (`trimDb` is *not* listed as an assumption — it is divided out of the measurement; it may appear in
    README.txt as "measured at trim … dB" for information only.)
  - `kind: 'rate'`: "your playback system must run at <sampleRate>";
  - `kind: 'latency'` per file.
  User notes (ux-spec §8.7, "Insert example ▾", e.g. the REAPER text) go into `notes`, never into `playbackMustProvide`.
- `README.txt` = human summary of the same. `export-filters.js` throws unless `checks.cutOnlyPass` **and** its own tap
  re-validation passes (finite, ≤ 2.0 s, max gain ≤ 0.0 dB — the PV-9 check is shared with the engine via
  `src/contracts/`); an export record (§13.4) is written after a successful download.

---

## 7. Governing specifications → system acceptance criteria

| # | Criterion | Source | Verified by |
|---|---|---|---|
| A1 | Stimulus per engine-spec §1 (E-03…E-09) and unit tests U1–U6 (engine-spec §8.3) | D-006, D-015 | tests/unit/engine |
| A2 | **Simulation cases S1–S15 with the tolerances of engine-spec §8.2** (drift, delays, separation, filters, noise/SNR truth, silent channel, L-P02, room decay, latency > L, FIR in the chain, faults incl. clock slip and capture gap, distortion in row 0, fades, 1/4 channels, B = 2/10). Loosening a tolerance needs AE consent. | engine-spec §8 | tests/sim (QE's independent simulator, E-43) |
| A3 | Sim without cyclic prefix/drift correction must fail S3 (guards against regressions that silently disable them, L-P01) | L-P01 | tests/sim |
| A4 | SNR/coherence: S5/S6/S7 — SNR_avg at 1/3 oct = truth ± 2 dB where SNR_true ≥ 0 dB (mains + sub, white/pink/red noise); actual error ⟨\|H̄−H\|²⟩ = ⟨N̄⟩ ± 2 dB; silent channel 0 ± 1.5 dB; sub quality independent of HF noise | L-P02, E-35…E-37a | tests/sim |
| A5 | Capture frame-aligned to playback start; clock slip → `clock-discontinuity`, invalid (S11a); capture gap → abort (S11b); clip → invalid (S11c) | E-17, E-18, E-26, AD A-4 | tests/sim |
| A6 | Governor: rejects > cap (actual buffer RMS), fades ≤ 50 ms, auto-stops, STOP/Esc from every view. Default policy strict (pink/multinoise, ≤ −20 dBFS RMS (D-056), ch 1–3, the test profile's output device only; programs > −35 need a fresh chain attestation, CC20-1) without any unlock; open() refuses when sinkId can't be verified; gate mutes within 250 ms when the main thread stops sending heartbeats (simulated long task); capture path has no route to destination; second tab can't open audio; hidden tab stops output | D-007, CLAUDE.md, AD A-1/2/3/12/13/14 | tests/unit/engine + tests/e2e |
| A7 | Live acceptance **A1–A9 of engine-spec §9** (D-007 limits; mic not moved between runs, AD A-17): repeatability R−L ≤ 0.01 ms / Sub−L ≤ 0.02 ms, L/R Q10 ≥ 25 dB, sub ≥ 15 dB, E-37b ≥ 50 dB (provisional thresholds, AE reviews after the first run) | US-001, engine-spec §9 | tests/e2e (hardware, opt-in) |
| A8 | (Expected `cutOnlyTrimDb = 0` for EA/EA0; a non-zero trim is reported as a defect, not absorbed.) Design on rew-api `design/irs.npz` (7 pos) with roll-off model from `old_position_1/irs.npz` (`shelfDb` 5), the owner's mic cal fixture: preset dj reproduces `FIR_EA_*.wav`, preset dj-lowlatency `FIR_EA0_*.wav`. Tolerances (AE): delay and polarity identical; L0 ± 0.01 dB; filter ≤ 0.01 dB / ≤ 0.1° (28 Hz–20 kHz where \|H\| > −40 dB); max\|Δtap\| ≤ 1e-6·max\|tap\|; length and pre-delay identical; maxGainDb ≤ 0 (10 Hz–20 kHz). SPL offset not reproduced | US-003, METHOD | tests/py/validation (CPython) and once in Pyodide (tests/browser) |
| A9 | Cut-only by construction (trim, `cutOnlyTrimDb`) and checked: max gain ≤ 0.0 dB exactly over the **full band 0–24 kHz** (D-002 "at any frequency", CLAUDE.md) after windowing, exact DFT, on float64 and on the exported float32 taps; export blocked otherwise. If EA/EA0 fail only outside 10 Hz–20 kHz, that's a defect for the AE, not a tolerance change | D-002 | tests/py/unit + tests/e2e |
| A10 | FIR vs ideal (EA, pre 500 ms): mains ≤ 0.02 dB / 0.1°, sub ≤ 0.09 dB / 1.3° (28 Hz–20 kHz) | METHOD §9 | tests/py/unit |
| A11 | 57,600-tap filters design, export and re-import bit-exactly | D-005 | tests/unit/store + tests/py/validation |
| A12 | Latency (= pre-delay) and pre-ringing shown per variant and in `meta.json` | D-003, D-004 | tests/e2e |
| A13 | Session JSON round trip bit-identical; IDB survives reload | US-005 | tests/unit/store + tests/e2e |
| A14 | Zero runtime network access with `vendor/pyodide/` present (Playwright request log: only same-origin requests) | D-001, AD A-11 | tests/e2e |
| A15 | Performance: analysis of 3 ch × 3 blocks ≤ 5 s in the worker, main thread never blocked > 100 ms during measure/analyse; design run (EA, 7 pos) ≤ 30 s after Pyodide is loaded | spike T5 | tests/e2e (timings logged) |
| A16 | Every interactive element and technical term has a tooltip; Esc stops everywhere; hover readouts on all plots | US-002 | tests/unit/ui + tests/e2e |
| A18 | Stimulus golden test: SHA-256 of program buffers for fixed plans per `stimulusVersion` unchanged | AD A-6 | tests/unit/engine |
| A19 | Golden contract fixtures validate in JS (`src/contracts`) and Python (`tests/py/unit`) | AD A-8 | tests/unit/engine + tests/py/unit |
| A20 | Window checks E-21 fire as specified (S8/S10); with L = 131072 and `tPreS = 0.6`, a sim room with a 0.5 + 0.7 s filter in the path separates within S3 tolerances | AD A-5, E-21 | tests/sim |
| A21 | Cal exactly once per consumer: stored measurements are raw (no calibrated field exists); DesignResult curves are calibrated and never pass `applyCal`; JS `applyCal` and Python `spectra.py` agree within 0.001 dB on a golden cal file (held edges, UMIK header); constant +3 dB cal → design curves, Analyze plot and Design-view plot each move by exactly −3.000 ± 0.001 dB; cross-view like-for-like only: Analyze average computed with the design IR window vs Design measured (same positions/smoothing) ≤ 0.01 dB; Analyze full-period vs Design measured = report only, no bound (tail energy after 500 ms; BUG-014); design without cal refused unless `allowUncalibrated` | E-42 (AE ruling) | tests/unit/engine + tests/py/unit (golden fixture in `src/contracts/golden/`) |
| A17 | End-to-end consistency: sim room built from irs.npz IRs → engine → design ≈ design directly on irs.npz (same delay/polarity, ±0.2 dB) | US-004 | tests/py/validation |

---

## 8. Task breakdown

Legend: **∥** = can run in parallel with the other tasks of its lane once dependencies are met. All tasks of different
workers touch disjoint file sets (§2), so the three lanes run in parallel.

### Lane E — worker-engine (`src/contracts/`, `src/engine/`, `tests/unit/engine/`)
| ID | Task | Depends on | Story |
|---|---|---|---|
| E0 | Contracts: typedefs, constants, validators from §3.3/§4.2/§4.3/§6 + golden fixtures `src/contracts/golden/` (A19). **First; small** | arch sign-off | all |
| E1 | DSP core: fft, prng, stats, resampler (Kaiser sinc, E-27), display helpers (log grid, smoothing, `snr()` E-35…E-37, ETC, GD) | E0 | US-001 |
| E2 | Stimulus + plan per engine-spec §1 (stimulusVersion 1 = E-03…E-09: 16 Hz–21 kHz, crest rule, rotation, row 0 unused, M by C, prefix/suffix fades), `buildPlan` (timingRef rules, reject above cap), golden hash test A18 | E1 | US-001 |
| E3 | Analysis per engine-spec §2–§5: pass 0 (D_env/D_shift), pass 1 drift (E-22…E-26 incl. clock-slip), pass 2 resample + residual check, separation (E-29…E-31), IR + t0 (E-32/E-33, raw), t_peak/t_onset/polarity (E-34), σ²/ambient (E-35, E-39), quality (E-37a/b), window checks (E-21) | E2 | US-001 |
| E4 | IO: adapter interface, SafetyPolicy (strict, frozen; no unlock path, D-058), SafetyGovernor, gate worklet (dead-man) (∥ with E1–E3); sim-room + sim adapter (incl. sample insertions/losses); WebAudio adapter (sinkId verification, no fallback, audio lock, hidden-tab stop) + capture worklet without output | E0 | US-001 |
| E5 | Orchestration: engine worker + client (worker/inline), `runMeasurement`, abort, progress | E3, E4 | US-001 |
| E6 | Mic cal: parser (E-40) + display-side `applyCal` (E-41) + golden cal fixture for A21 ∥ | E0 | US-005 |

### Lane D — worker-design (`src/design/`, `tests/py/unit/`)
| ID | Task | Depends on | Story |
|---|---|---|---|
| D1 | Python port of `design_fir.py` as pure functions with explicit `DesignParams` (no globals, no file I/O), `presets.json` (dj = EA, dj-lowlatency = EA0, live = minimum phase per design-spec) + `getPresets()`; CPython tests against rew-api data | §4.2 sign-off (not E0 code) | US-003 |
| D2 | `npz_import.py`: irs.npz → Measurement dicts (source `rew-import`, t0S from `… t0`, `timeRefS = 0`, raw) ∥ with D1 | §3.3 | US-004 |
| D3 | Extensions: weighting + bass cluster, roll-off override, makeup gain, checks, pre-ringing metrics, prediction curves, result packaging on FL | D1 | US-003 |
| D4 | Pyodide worker + JS client: lazy load from `vendor/pyodide/` (fetch-pyodide.sh, SHA-256) with CDN fallback, status, manifest, marshalling, spectrum cache, cancel/terminate | D1 (can start with a stub entry point) | US-003 |

### Lane U — worker-ui (`index.html`, `vendor/`, `src/ui/`, `src/styles/`, `src/store/`, `tests/unit/ui/`, `tests/unit/store/`)
| ID | Task | Depends on | Story |
|---|---|---|---|
| U1 | Shell: index.html, import map, vendoring, landing route, router, state store, header/status/output band/STOP/Esc, tips system, tokens (ux-spec §2.2 verbatim). Tier A items consulted with UX first; screenshots to UX after U1 | ux-spec | US-002 |
| U2 | Plot wrapper per §5.3 (semantic series, sync, readout, overlays, coherence fade, keyboard) ∥ U1; screenshot review by UX before U6/U7 | ux-spec | US-002 |
| U3 | Store: IDB schema + migrations, storage.persist(), session zip export/import, wav, zip, filter export ∥ U1 | E0 | US-005 |
| U4 | Setup view (works against the sim adapter first) | U1, E4 | US-002 |
| U5 | Measure view | U4, E5 | US-002 |
| U6 | Analyze view | U2, E1 (display helpers), U5 or fixtures | US-002 |
| U7 | Design view + compare | U2, D4 | US-002/003 |
| U8 | Export view + session import/export UI | U3, U7 | US-005 |

### Lane Q — quality-engineer (`tests/run.js`, `tests/lib/`, `tests/sim/`, `tests/py/validation/`, `tests/browser/`, `tests/e2e/`, `tests/fixtures/`, `flake.nix`, `package.json`)
| ID | Task | Depends on |
|---|---|---|
| Q1 | Test plan per AC table §7; `flake.nix` dev shell; runner commands; Playwright config (static server 127.0.0.1:8765) | arch sign-off |
| Q2 | Simulation acceptance A2–A5 (incl. 4 channels, sub band-limited, sample insertions/losses, clipping), A20 | E3 (E5 for full flow) |
| Q3 | Fixtures: irs.npz (new + old seat) → raw Measurements (`tests/fixtures/rew/`); FIR_EA/EA0 reference WAVs; cal file under `private/` | D2 (or own converter using §3.3) |
| Q4 | Design regression A8–A10 (CPython), A17 (sim from irs.npz → engine → design) | D1/D3, Q3, E5 |
| Q5 | Safety tests A6 (unit + E2E) | E4, U1 |
| Q6 | E2E flows in sim mode: setup → measure 3 positions → analyze → design dj + dj-lowlatency + live → compare → export → reimport (A12–A16) | U4–U8 |
| Q7 | Hardware smoke A7 (D-007 limits, opt-in, the test profile's output device only) | E5, U5 |

### Order: walking skeleton first (AD A-16)

The risk is in the DSP chain, not in UI breadth. **Milestone M1 (walking skeleton), no UI needed:**
sim adapter → `runMeasurement` → Measurement → design on irs.npz (CPython **and** Pyodide) → EA/EA0 within A8 tolerances →
filter zip. Everything on the M1 path has priority; UI breadth (Analyze GD/ETC, compare, polish) is what gets cut if time
runs out.

```
M1:  E0 ─▶ E1 ─▶ E2 ─▶ E3 ─▶ E5 ──┐
        ├─▶ E6 (cal parser + display) ∥
        └─▶ E4 (governor, sim) ───┘─▶ Q2 (sim acceptance S1–S15)
     D1 ─▶ D3 ─▶ D4 ──────────────────▶ Q4 (A8 in CPython + Pyodide via tests/browser/runner.html)
     D2, Q3 (fixtures) ────────────────┘
     U3 (wav/zip/filter export)  ─────▶ M1 done = zip from an A8 design
M2:  U1 ─▶ U4 ─▶ U5 (Setup + Measure on the sim adapter)  ; E4 WebAudio adapter ─▶ Q7 hardware smoke (D-007)
M3:  U2 ─▶ U6 (Analyze), U7 (Design + compare), U8 (Export/session) ─▶ Q6 E2E flows
```
Lanes stay parallel (disjoint files): worker-ui may start U1/U2 during M1 (they block nothing), but within its lane U3 comes
first. Wave 1: E0, E1, E4 (policy/governor/gate/sim), D1, D2, U3, U1, Q1, Q3. Wave 2: E2, E3, E5, D3, D4, U2, U4, Q2, Q4.
Wave 3: U5–U8, Q5–Q7.

---

## 9. Future-proofing notes
- **mugge — later / out of scope (D-029).** einmessen is a standalone tool; no requirement in this document is derived from
  mugge (adapter, `coeffs_store`, F-037, D-013 are parked). Kept for the record only: mugge's `room_correction` library is not
  used (it imports `soundfile`, so it doesn't load in Pyodide); einmessen ports the rew-api method, with rew-api
  `design_fir.py` as the frozen reference for A8.
- **Two subs / more channels:** schema allows n mains / n subs and Hadamard order 8; v1 design rejects > 1 sub explicitly.
- **PWA/offline:** relative paths only, one Pyodide URL constant; a service worker can later cache `/`, `vendor/`, and a
  vendored Pyodide.
- **Sample rate:** 48 kHz only in v1; every format carries `sampleRate`, so 44.1/96 kHz is a validation change, not a
  format change.

## 11. D-032: universal product, owner setup as the automation profile

Status: **decided** (owner answers D-033, D-034, D-035; 2026-12-22). Consulted: audio-engineer, ux-specialist (ux-spec §8),
advocatus-diaboli (challenges.md §14). Method details for D-034/D-035 follow in engine-spec/design-spec (AE); this section
fixes the model and the boundaries.

### 11.1 Where the owner setup is hard-coded today

| Item | Where | Owner-setup assumption | Classification |
|---|---|---|---|
| Strict safety policy: the test rig's virtual-device label + channel count, channels 0–2, −20 dBFS RMS (D-056; was −35), pink only | D-007, D-011, D-014, D-026; §3.1 SafetyPolicy | the owner's routing | → **automation profile data** |
| Unlock via `local/safety-unlock.json` | D-011, D-014; §3.1 | owner is the only human user | → **removed entirely (D-058)**; the engine ignores the file |
| REAPER read-only chain snapshot + level ladder, whitelist | D-018, D-020, D-028, D-031 | REAPER behind an aggregate device | → **QE live harness only** (already outside the product code) |
| Topology: 2 mains (L, R) + 1 sub, roles `L`/`R`/`Sub`, design rejects > 1 sub | §4.2 `channels`, design-spec §4 | 2.1 system | → routing matrix (D-034, §11.2) |
| Channel count: governor channels 0–2; plan ≤ 4; Hadamard rows defined for ≤ 4 | §3.1, §3.2, D-017 | 3 outputs | → profile data + engine limit 7 (M = 8); > 7 via several runs |
| `maxDurationS ≤ 120 s` | §3.1 | ≤ 4 channels | M = 16 (8–15 ch) × B = 3 = 131 s → split into runs instead of raising it |
| XO 200 Hz L-R4, sub HP L-R8 22 Hz, roll-off model 38/27/40 dB/oct/−60, alignment band 90–400 Hz, level/correction bands (250–10k / 32–180; 150–12k / 30–250) | presets.json (dj / dj-lowlatency / live), design-spec §3–§4 | the owner's speakers and amp subsonic | → **example values**; bands must follow the user's XO/HP (AE) |
| Export layout `tops-sub` (`FIR_<v>_Tops.wav` 2 ch + `FIR_<v>_Sub.wav`) | §6, US-005 AC | 2.1 | → generic channel groups; `tops-sub` = one predefined grouping |
| Playback profile `reaper-stereo-to-mono-sub` (+6 dB sub) | §6 gains statement, METHOD §10 | REAPER stereo→mono | → one optional example profile; gains statement generic |
| Mic: the owner's USB measurement mic (2-ch device, use ch 0) and its cal file | engine-spec E-16/E-40, fixtures | UMIK-1 | already generic (any REW/miniDSP cal, input channel selectable); fixture stays a fixture |
| 48 kHz only | E-02, all formats | owner's chain at 48 kHz | → device rate 44.1/48/96 (D-035, §11.2) |
| Guidance/wording mentioning the owner's DAW / virtual device | ux-spec (checklist, examples) | owner | → UX: generic wording, owner setup only in the test profile |

### 11.2 Decided target picture

**Devices.** Output and input chosen explicitly by the user from `enumerateDevices()`; `open()` verifies sinkId + label and
refuses on mismatch, never falls back (D-011(3), universal). The session stores label + channel count; a mismatch on reopen
blocks (ux-spec §8.3). *Under the only active profile (D-033) the output is still restricted to the D-026 device.*

**Sample rate (D-035).** The AudioContext runs at the device rate, one of **44 100 / 48 000 / 96 000 Hz**; anything else →
refuse. `sampleRate` is already in every format; what changes is that it is now a *variable*:
- Engine (engine-spec v1.9 §0.1): timings in **seconds**; L = 65 536 at 44.1 and 48 kHz, **131 072 at 96 kHz**; stimulus
  16 Hz–21 kHz and valid band 20 Hz–20 kHz at every rate; drift resampler Kaiser half-width 16 / β 8 at 48/96 kHz, **half-width
  32 / β 10 at 44.1 kHz** (20 kHz = 0.907 × Nyquist). E-02 becomes "rate ∈ {44.1, 48, 96} kHz". Mic rate ≠ context rate →
  warning `mic-resampled` (E-16).
- Design (design-spec §12): `fs` is a parameter; N = 2^18 at 44.1/48 kHz, **2^19 at 96 kHz**; FL up to min(23 kHz,
  0.95·fs/2); all times in seconds; filters **designed at the target rate**, never resampled taps.
- Export: WAV at the session rate; `meta.json.sampleRate` = that rate. A8 stays at 48 kHz (the reference data). Per-rate
  check (AE): the same sim room designed at 44.1/96 vs 48 kHz → ≤ 0.1 dB, delay ± 1 sample of the coarser rate, polarity
  identical; plus cut-only 0…fs/2 per rate.
- Measurements and designs of one session share one rate; mixing rates is refused.
- **Live at the device rate (BUG-055; worker-engine plan, ratified with rulings):**
  - `adapter.open({ …, sampleRate: 'device' | number })`, default `'device'`: the AudioContext opens without a rate (Chrome
    uses the output device's rate) and is accepted only if it is in the policy's `sampleRates`, else `SafetyError
    ('sample-rate')`; a number requests that rate and needs an exact match. **The UI only shows the rate** — no user choice
    in v1 (a chosen rate ≠ device rate means browser resampling, against D-035's "measure at the device rate"); the numeric
    form is for tests/sim. `getUserMedia` no longer requests 48 kHz (mic resampling → `mic-resampled` warning, E-16).
    `FS` becomes per audio session.
  - Program builders accept all `SAMPLE_RATES` with L per rate (65 536 / 65 536 / 131 072). **SP-3 RMS window = one period
    of the program** (W = min(L, length between the fades), hop W/4): 65 536 at 44.1/48 kHz (unchanged), 131 072 at 96 kHz
    — the same ≈ 1.37 s at every rate, so the rule "no 1.37 s stretch above the declared level / cap" is identical in
    seconds. (Correction of the earlier "65 536 samples at every rate": half a period of the periodic pink reads ≈ 0.2 dB
    above the whole-period level and refused every valid 96 kHz program; loosening TOL instead would weaken the check at
    every rate.) Peak, crest, shape and fade checks unchanged; TOL stays 0.01 dB. **AD concurred** (challenges.md §42) with
    conditions: W-1 L only from the governor-regenerated program (`ref.periodSamples`, validated per rate by `buildPlan`),
    never from a caller's `periodSamples` (tested); W-2 the shared window-start function (PS-3) parameterised by W, oracle
    test at 44.1/48/96 kHz incl. the end-aligned window and n < W; W-3 previews keep their seconds-based windows. 96 kHz
    tests: −50 / −35 programs pass exactly, +0.02 dB over the cap → refused.
  - **Governor (binding, safety):** `check()` refuses **every** program whose `sampleRate` ≠ the open context's rate (all
    kinds: plan, pink, pink-set, live TF, preview) — a 48 kHz program on a 44.1 kHz context would play 8 % low and put the
    E-03b HP 8 % below its protection limit. This check lands **before** the rate becomes selectable.
  - **Policy field `sampleRates`:** strict = **[48000]** for now (the verified rig rate and the A8 reference) until a QE live
    check at 44.1 and 96 kHz passes; then widened by decision. (No unlock path, D-058.) (With D-033 strict as the
    only profile, live stays at 48 kHz in practice until then; the UI says so.)
  - `SAFETY_ERROR_CODES['sample-rate']` text: "audio context not at an allowed rate (policy …)" — reworded, same code.
  - Live TF at 96 kHz (L = 131 072 vs the 65 536 RMS window): AE decision; until then refused at 96 kHz with a clear message.

**Topology (D-034): routing matrix inputs → drivers** (replaces "n mains + ≤ 1 sub").
```js
Topology = {                          // in Session.setup; referenced by DesignParams (resolved copy)
  inputs:  [{ id, name, refDriver }], // programme channels, e.g. L, R, C; refDriver = the input's alignment reference
  speakers: [{ id, name, kind: 'full' | '2way' | '3way' | 'sub', drivers: [driverId] }],
                                      // physical boxes — UI grouping only (speaker-centred editor), ignored by the design
  drivers: [{ id, name, out,          // physical output channel (0-based), unique
              way: 'full' | 'low' | 'mid' | 'high' | 'sub',   // role of this way (= the AE's driver "kind"): colour,
                                                              // defaults, validation, stimulus safety
              protectionHpHz: number | null,  // user's physical protection limit for this driver (stimulus safety only,
                                              // not a design edge; E-03b)
              band: { low: edgeId | null, high: edgeId | null },   // lower / upper band edge; null = open
              trimDb, chainGainDb?, group }],   // chainGainDb: measurement-time chain gain, metadata only;
                                                 // group → export file grouping (§6)
  edges:   [{ id, kind: 'crossover' | 'protect-hp' | 'protect-lp',
              fcHz, type: 'lr', order, phase: 'zero' | 'minimum' }],
      // a 'crossover' edge is ONE shared object referenced as `high` by the lower driver(s) and `low` by the upper
      // driver(s) — so both neighbours always use the same fc/order/phase (AE); 'protect-*' = a driver's own HP/LP with
      // no neighbour (e.g. the sub's 22 Hz HP)
  routes:  [{ input, driver, gainDb }],   // matrix; a driver with several routes is SHARED (fed by their sum);
                                          // gainDb enters prediction, alignment and level (AE)
  timingRefDriver,                    // the measurement timing reference: a driver every run includes (A-9 rule)
}
// ids: stable, session-scoped strings (never remapped on import); names: user-visible, unique per entity kind.
// Route gainDb is the matrix gain (default 0); the per-driver trimDb is separate (measurement-time level offset).
TopologyIssue = { code, severity: 'error' | 'warning' | 'info', entity: 'input' | 'driver' | 'route' | 'edge' | 'topology',
                  id, field? }
// validateTopology(topology) → TopologyIssue[] (src/contracts/session.js), used by UI rows/cells and by the design.
// Codes (additions for speakers/ways): 'driver-in-several-speakers' (error), 'speaker-kind-mismatch' (warning: kind vs
// number/ways of its drivers), 'unprotected-hf-driver' (error: a 'mid'/'high' driver without a lower edge — AE),
// Codes: 'duplicate-id', 'duplicate-name', 'duplicate-output', 'duplicate-route' (error: an (input, driver) pair may
// appear at most once — two routes add coherently, up to +6 dB; AD PV-10), 'output-out-of-range', 'unknown-ref', 'input-unrouted',
// 'driver-unrouted', 'ref-driver-not-routed', 'timing-ref-missing', 'band-invalid' (low ≥ high), 'xo-mismatch' (error:
// a crossover edge used inconsistently, e.g. only as `low` by drivers of an input that has no driver using it as `high`),
// 'band-gap' / 'band-overlap' (warning above ⅓ octave, info below; AE), 'shared-driver' (info, carries the summing note)
```
- **Source of truth (ratified 2026-12-23):** once `session.setup.topology` exists it is the truth; `setup.channels` and
  `timingRefOut` are a **derived projection**, recomputed in the same update as every topology edit (per driver:
  `{ out, role, kind: way === 'sub' ? 'sub' : 'main', name, group, trimDb, chainGainDb, stimulusHpHz:
  requiredStimulusHpHz(d, t), driverId }`), so measure/ladder/identify/live keep working unchanged. `role` = `L`/`R`/`Sub`
  when the topology is legacy-equivalent, otherwise the (unique) driver name. Legacy sessions without a topology: since **D-065** the effective
  topology is the **black-box** projection (`blackBoxTopology`, same `drv-{out+1}` ids as B', `way: 'full'`, or `'sub'` as a
  hint for sub channels, no edges) — the legacy `LEGACY_EDGES` (200 Hz / 22 Hz) default is **removed** (it was the owner's
  rig, BUG-079 class); a channel's old `kind: 'sub'` no longer implies a crossover, only the ladder's sub band. The Speakers editor is optional and off by default; writing a topology is an
  explicit user action. **New sessions start empty** (`channels: []`, no topology; UX P0-1,
  D-032 — the owner rig is only a test fixture via explicit options); an empty setup reads as "not started" and blocks
  Measure. Stored/imported sessions are never migrated or rewritten on load.
  **One legacy projection (ratified 2026-12-23, worker-ui B'):** `topologyFromChannels(channels, timingRefOut, { xoHz, xoOrder,
  hpHz, hpOrder })` is the **only** legacy → topology mapping for app sessions; ids are a deterministic function of the channel
  map (drivers `drv-{out+1}`, inputs `in-{role}`, speakers `spk-{out+1}`, edges `xo-1` / `hp-k`). It is used by `arm`, the
  measure plan's `driverId`, and `resolveParams` (which always sends `params.topology`, with the variant's crossover/HP
  values and phases), so measurements, governor and design agree by construction. Python `from_legacy` (role ids) remains
  only for `params.topology = null` (CPython A8 path) and is never reached from the app. Legacy manual-alignment keys
  (roles) are mapped to these driver ids. Designs saved before this fix (no `params.topology`) are compared via an explicit
  `inputMap` built from the same projection. Follow-up: `topologyFromChannels` moves into `src/contracts/session.js`
  (worker-engine) as the canonical shared function, so engine and UI import one implementation. `requiredStimulusHpHz` is exported from
  `src/engine/index.js` (the UI never re-implements E-03b); `validateTopology` is imported from `src/contracts/` directly.
  Additive optional fields (`topology`, `identify`, `outputNames`, `programmeInput`, `levelLadder`) need **no**
  schemaVersion bump — bumps are for breaking changes only; `validateSession` gets shape checks for them.
  Engine limit: ≤ 7 drivers per run now; > 7 (several runs per position, merge) is shown as "not yet supported" until the
  engine's merge exists.
- **Outside the topology (session/settings, UI-owned, design ignores them):**
  - `session.setup.outputNames: { [out]: string }` — user names for outputs ("Amp 1 A"); a snapshot so a session export is
    self-contained;
  - device profiles in IDB `settings` under `device:<sha256(label, channelCount)>` = `{ deviceKey, label, channelCount,
    outputNames, savedTopologies: [{ name, topology }] }` — **offered** when the opened device matches, never auto-applied;
  - `session.setup.identify: { [driverId]: { result: 'expected' | 'other' | 'nothing' | 'several', at } }` — the identify
    walkthrough's results; invalidated (selector) when the topology or device changes.
- **Stimulus protection high-pass (engine-spec v1.13 E-03b):** per output, an LR4-magnitude, zero-phase high-pass applied in
  the spectrum of the periodic sequence, **mandatory** when `way ∈ {mid, high}` or the driver's lower crossover ≥ 500 Hz, at
  `max(protectionHpHz, lowerXo/2)`; a `high` driver without a lower edge → refused (`unprotected-hf-driver`). Not
  renormalised (the level only drops; D-037). Plan: `plan.channels[].stimulusHpHz: number | null`. Format: **stimulusVersion
  2** = the generator with this shaping (new golden hashes, A-6/A18); `buildPlan` uses version 1 when every
  `stimulusHpHz` is null — the owner setup stays on v1, so A8 and the spike are unaffected. The governor's E-12a check
  compares the buffer against the expected *shaped* profile. Engine helper for the UI: `describeStimulus(plan)` → per channel
  `{ out, driverId, requestedDbfsRms, playedDbfsRms, peakDbfs, stimulusHpHz }`, computed from the deterministic generator's
  actual Float32 period (exact, not an estimate); the UI shows e.g. "stimulus HP 800 Hz · plays −47.1 dBFS RMS at level −40".
  After a run the same value is recorded in `analysis.stimulus.perChannel[].levelDbfsRms`.
  **Valid band, one rule computed in the engine:** `ChannelResult.validFromHz` = `stimulusHpHz / 1.5` (E-03b), else the
  plan's valid band lower edge (20 Hz). The design reads `ChannelResult.validFromHz` (older measurements without the field:
  `plan.validBandHz[0]`), never re-derives it from `stimulusHpHz`. Design output: `DesignResult.validFromHz { [driverId |
  legacy role]: Hz | null }` always (null = unrestricted); PredictResult/VerifyComparison exclusion reason `'stimulus-hp'`;
  warnings `band-clipped-stimulus-hp`, `alignment-band-narrow`; error `band-empty-stimulus-hp`. The UI greys out below
  `validFromHz`.
  One rule for identify, level check, ladder and measurement. Why XO/2 and not 0.7·fc (AE): at the start of the correction
  band (0.75·XO) the stimulus is −1.6 dB instead of −4.9 dB; LR4 gives −24.6 dB at XO/4 (one octave below the HP) and
  −48 dB at XO/8 — enough, because protection comes mainly from the low level (≤ −20 dBFS, D-056, chain-checked above −35) plus band-limiting, and excursion
  falls steeply with frequency; a user who needs more sets a higher `protectionHpHz`. Validity below the HP:
  f ≥ f_HP/1.5; below that the SNR is just lower (shown, not hidden). `unprotected-hf-driver` stays an **error** for mid and
  high (AE confirmed: a mid without a lower edge is a misconfiguration or really `full`).
- **Identify:** `play({ kind: 'identify', out })` = 1 s generated pink (D-007), level per ladder ≤ cap, with the same
  E-03b protection high-pass as the driver's measurement stimulus.
- **Policy for the UI:** `governor.describePolicy()` → frozen read-only copy `{ kind, capDbfsRms, channels, signalTypes,
  outputLabelRule }` and `governor.allowedOutputs(openInfo)` → `{ [out]: { allowed, reason? } }`, so the editor can show
  disallowed outputs disabled with the reason. Display only — the governor still enforces on every `play()`.
- **Measurement is per driver** (drivers are the outputs the engine plays); the engine is otherwise unchanged (≤ 7 drivers
  per run, more → several runs per position with the merge rule of the AE, see below).
- **How DesignParams/DesignResult carry the topology** (worker-design proposal, ratified with two amendments):
  - `params.topology: Topology | null` (resolved copy). `null` → the design builds the equivalent topology from the legacy
    `channels` + `crossover` + `subHighpass` (one code path; A8 runs through it bit-exactly). With a topology, the edges'
    `fcHz`/`order` are authoritative; legacy `fcHz`/`order` that differ → warning `legacy-xo-ignored`.
    **Amendment 1 (revised):** the *phase* stays an application choice (D-003): the variant's `crossover.phase` applies to
    all `crossover` edges and `subHighpass.phase` to all `protect-hp` edges, so dj / dj-lowlatency / live keep their meaning
    on any topology. **Where it is resolved:** when params are resolved (template ⊕ overrides ⊕ session, the UI's design
    service), the phases are **written into `params.topology`'s edges**; the design takes `params.topology` as given, so
    the stored params snapshot shows the phases actually used. Guard: if `params.crossover.phase` / `params.subHighpass.phase`
    are present and differ from the edges, the design emits warning `phase-mismatch` (and uses the edges).
  - Driver ↔ measurement channel: **Amendment 2:** match by `ChannelResult.driverId` when present (the engine writes it
    once the topology is in the plan), else by `out`; a take whose `out` → driver mapping no longer matches the topology is
    `invalid` (selector, §13.4). One measurement per driver and position serves every feeding input.
  - **Unverified takes (D-047, design-spec F-120…F-122):** `params.measurementOverrides: { [measurementId]: { useUnverified:
    boolean } }` (optional, default `{}`; unknown id → warning `override-unknown-measurement`). Measurement ids are
    **global** ids → the override **keys** are remapped on import (`ID_REFERENCES` gets `design.params.measurementOverrides`
    keys and the same under `result.params`). Result: `result.unverifiedTakes = { used: [{ measurementId, positionId,
    reasons }], excluded: [{ measurementId, positionId, reasons }] }`, always present (empty lists = none; named
    "unverifiedTakes", not "verification", to avoid confusion with `kind: 'verify'` measurements). Warning
    `design-uses-unverified-take`; no position left → error `no-usable-take` (design-spec v1.29 F-122) with the "{k} unverified takes were
    excluded" hint. No minimum-positions rule.
    **Where the user's "use this take anyway" lives (ruling, option a):** a per-take decision that holds for every variant →
    `session.takeOverrides: { [measurementId]: { useUnverified: true } }` (session data; keys remapped on import via
    `ID_REFERENCES` map-key path, like `measurementOverrides`). `resolveParams` copies the entries for the variant's
    measurements into `params.measurementOverrides`, so the fingerprint changes when the user toggles it. **Measurement
    records stay immutable engine results** — user decisions never go into them (that's why not option c). Deleting a take
    removes its entry.
  - Per-driver bands: `correction.bandsHz` / `level.bandsHz` accept `{ [driverId]: [lo, hi] }` overrides besides the legacy
    `{ main, sub }`; drivers without an override get the derived bands (F-81).
  - Result keys = **driver ids** (with a topology; legacy path keeps L/R/Sub): `filters[].driver`, `latencyMs`, `checks.*`,
    `preRinging`, `curves.{measured, correction, filter*}`; `curves.predicted[positionId][inputId]` = Σ over the input's
    drivers (route gain × X × Hw); `predictedAverage` over positions × inputs.
  - **Manual alignment (design-spec F-89):** `params.alignment.manual[driverId]` = user-set delay/polarity relative to the
    driver's alignment reference, used *instead of* the scan (warning `alignment-manual`); the result's pair carries
    `manual: true` and no loss/scan fields; legacy `subDelaySamples/polarity` are filled for a manual sub (`lossDb`/`scan`
    null). Error `alignment-band-empty` (< ½ oct of the alignment band above the valid band and no manual entry); warning
    `alignment-low-snr` (SNR_β(1/12 oct) < 20 dB over > 25 % of the alignment band; needs `sigma2Raw`).
  - `alignment`: legacy fields kept for exactly one shared low driver (else null), plus `drivers { [driverId]: { delaySamples,
    delayMs, polarity, alignedTo, edge } }`, `pairs [{ edge, a, b, inputs, lossDb, worstDb, lossNoAlignDb, lossPerInputDb,
    scan }]`, `offsetSamples { [componentId] }`.
  - `level`: `targetLevelDb` (one component, else null), `perChannelDb` by driver, `components [{ id, inputs, drivers,
    targetLevelDb }]`.
  - `result.routing { matrix, summing: [{ driver, inputs, statement }] }` is the **single source** of the routing / summing
    statements; `export-filters.js` copies them into `meta.json` (`topology`, and `playbackMustProvide` entries of kind
    `'routing'`) instead of generating its own.
- **Design is per driver** (design-spec §11, F-80…F-88): correction within the driver's band edges; band table per edge kind
  (crossover / protective HP / open) reproduces the owner values. **One measurement per driver and position serves every
  input that feeds it.**
  - **Level:** one L0 per **connected component** of the routing graph (a shared driver couples its inputs; one target
    per input would contradict itself at the shared driver); outlier rule `level-outlier` per driver (> 6 dB from the
    component's median) with the **exclude option** `params.level.excludeFromTarget: [driverId…]` (optional, default `[]`;
    session-scoped ids, not remapped): those drivers are still corrected against the common target but don't enter the
    component's min L0; the result records `level.excludedFromTarget`, the warning reads "excluded from the common level".
  - **Alignment:** chained outward from the driver containing 1 kHz, pair-wise at each shared crossover over
    [0.45, 2]·fc; a shared driver gets one delay/polarity scored over all feeding inputs (generalises "sub vs L and R").
  - **Causality:** one latency offset per component; **AP** identical within a component and only after the METHOD §8
    validation; makeup band narrowed if a crossover cuts into it.
- **Validation** via `validateTopology` (src/contracts/session.js, landed 88aef1f): errors block measurement/design;
  warnings and info are shown. **Severities (ratified):** `input-unrouted` = **warning** (a deliberately unused programme
  channel is legitimate; the design ignores it), `driver-unrouted` = warning (measurable, but it gets no feed — no filter
  is exported for it), `band-gap`/`band-overlap` = warning above ⅓ oct / info below, `shared-driver` = info,
  `field-invalid` = error (added by worker-engine), all others as listed above.
- **Export:** one filter per **driver** (WAV per group or mono per driver, §6). Summing for shared drivers is done by the
  playback system, so `meta.json` carries the routing matrix and the generic statement "driver X must be fed with
  Σ (input × 10^(gainDb/20))" plus "+20·log10(n) dB if your system averages instead of sums" (AE).
- The owner setup is one example configuration: inputs L, R; drivers Tops-L (high open, low 200 Hz), Tops-R (same),
  Sub (low 22 Hz HP, high 200 Hz) fed by L + R. A8 reproduces EA/EA0 with exactly this topology.
- **Bands derived from the crossover points** (AE rule from the §11 consultation, now per driver): correction/assessment
  bands of each driver follow its `band.low/high` and its measured −6 dB points unless overridden; phase correction (AP) off
  by default for unknown drivers, enable only when the METHOD §8 validation passes; crossover suggestions never applied
  silently (ux-spec §8.5).
- **Merge of several runs per position** (AE final): every run contains `timingRefDriver`; its H (referenced to `timeRefS`)
  must repeat — 1/6-oct magnitude ≤ 0.5 dB where SNR_β(1/6 oct) ≥ 20 dB, complex NE ≤ −20 dB per 1/3-oct band 40 Hz–1 kHz —
  else `merge-refused`.

### 11.3 Safety: one profile now (D-033)

- The strict profile (D-007 + D-026 device, ch 1–3, pink/multinoise, **≤ −20 dBFS RMS/ch since D-056**) is the **only**
  profile.
  `PRODUCT_PROFILE_AVAILABLE = false` stays; no UI/URL/console path raises the limit; the owner unlock path is removed entirely (D-058; the file is ignored)
  stays as it is. (`navigator.webdriver` is **not** a signal on this machine — it is false even in our playwright-mcp Chrome,
  which runs with `--disable-features=AutomationControlled`; AD ruling, challenges.md §17. It is part of no guarantee.)
- **Agent rule (approved):** einmessen is driven only with the `playwright-mcp` tool, never by CDP attach to a Chrome or a
  copy of the owner profile.
- **Live preflight (replaces the webdriver check; AD §17):** before any live sound, the QE harness checks (read-only):
  all debuggable Chrome processes and their profiles, nothing listening on port 9222, in-page `policy.kind === 'strict'`,
  and no `local/` unlock file present. Any failure → no live sound. So if an unlock file is present (ignored by the engine since D-058) agents play no live sound at
  all; owner presence is not required for live tests that pass the preflight.
- **Live audio needs an explicit URL flag (fail-safe, not a security boundary):** the WebAudio adapter opens only with
  `?audio=live`; without it the app uses `sim` (with `?audio=sim`) or **no audio adapter at all**. This prevents accidental
  live sound from sim tests or a stray page load.
- **Acoustic watchdog (approved, AD DS32-3; engine-spec E-14b; worker-engine after SP-1…6):** on the audio thread, the
  capture worklet reports mic RMS/peak per render quantum to the gate worklet over a dedicated `MessageChannel`; the gate
  trips (fade to 0, stays muted, `stopAll`) at (a) mic peak ≥ −6 dBFS, (b) mic RMS (300 ms) > −25 dBFS absolute, (c) mic RMS >
  expected from the ladder + 10 dB (during the ladder: previous step + 5 dB, + 10 dB tolerance; no run before a ladder in the
  session), (d) no mic quantum for > 200 ms (sensor lost). Active in every playback, including US-008 previews.
  **Ladder results and the watchdog (ruling 2026-12-23):** the watchdog's criterion (c) uses **only the ladder result measured
  in the current audio session** (held in engine memory since the last `open()`). The persisted copy
  `session.setup.levelLadder` (UI-owned, plain numbers, travels with session export/import) is **informational only** — history
  and the UI's stale indicator — and is never fed back into `expectedMicDbfs` for the watchdog, so an old, imported or edited
  record can't make the watchdog less sensitive. `validateSession` checks its shape (worker-engine, low priority).
  **Enforced by a branded ladder handle (AD WD-1, binding):** `runLevelLadder` returns a frozen handle registered in a
  module-private `WeakSet`, bound to the adapter's **session token** (new per `open()`), `deviceKey`, sample rate, policy,
  and per channel `trimDb`, `stimulusHpHz`, way/kind, with a max age. `play()` and `runMeasurement` take the **handle**, not
  a number; the adapter checks it against its own state and computes the expected mic level itself from the
  governor-regenerated plan. No caller-supplied `expectedMicDbfs` reaches the watchdog (a free number — e.g. 0 — could switch
  rule (c) off). Missing, foreign, stale or mismatched handle → refuse output.
- **Later (separate story, parked):** product mode for humans — gradual ramp-up, max-RMS calculation, SPL watchdog, auto
  level, human confirmation (ux-spec §8.1/§8.2/§8.6, challenges.md §14 hold the worked-out proposals). Nothing is built for it now.

### 11.4 Work affected

| Lane | Now | Next (after AE spec for D-034/D-035) |
|---|---|---|
| E | SP-1…SP-6 (…SP-10); then acoustic watchdog; E-03b stimulus protection HP (stimulusVersion 2) after SP-8…10; `PRODUCT_PROFILE_AVAILABLE = false`; WebAudio adapter only with `?audio=live` | rate ∈ {44.1, 48, 96} kHz with timings in seconds; rows for 5–7 drivers; multi-run merge per position; plan/measurement per driver id |
| D | D3/D4; A8 on the owner topology | topology model (drivers with low/high Xo, routes, shared drivers), alignment per input, bands per driver, fs as a parameter |
| U | U1–U3 | speakers/routing editor (ux-spec §8.4 → matrix), export per driver + routing in meta, rate display |
| Q | live preflight (Chrome processes/profiles, no 9222, policy strict, no `local/` unlock) | tests per rate (sim), topology cases (3-way, shared sub for L/R/C, mains-only), merge refusal |
| contracts | — | `Topology` typedef in `src/contracts/session.js`; DesignParams carry a resolved copy; ID_REFERENCES add input/driver ids (session-scoped, not remapped) |

### 11.5 Owner decisions (answered)
1. Q1/Q2 (human level/unlock) → **D-033**: hard-coded strict limit; product mode later.
2. Q3 (topology) → **D-034**: arbitrary routing matrix, multi-way drivers, shared drivers.
3. Q4 (sample rate) → **D-035**: 44.1/48/96 kHz, design at the target rate.

## 12. US-008: convolution preview in the browser

Status: **final** (AD challenge challenges.md §16 PV-1…PV-9 adopted; owner decision **D-036**; AE thresholds in design-spec
§13 and F-93). Owner intent: hear a programme through the designed filters — **test/preview only, not
production**.

### 12.1 Approach: render, verify, then play (AD PV-1)
No streaming convolution graph in v1. Instead:
1. **Render offline:** in an `OfflineAudioContext` at the session rate, build per driver `Σ routed inputs (route gainDb) →
   ConvolverNode (mono buffer = the driver's exported taps, disableNormalization asserted — normalize=true would amplify
   quiet cut-only IRs, PV-4) → merger(driver.out)`. Shared drivers sum their inputs before their convolver, as the
   playback system does.
2. **Verify the renderer** (per rate, blocking test, PV-4; design-spec §13): the offline graph vs an exact float64
   convolution of the same input with the same taps — RMS error ≤ **−90 dB** re output and max error ≤ **−80 dB** re peak
   (Chrome renders in float32), and **lag exactly 0** per driver, tested with very different tap lengths.
3. **Check the finished output bytes** in the governor exactly like any measurement program (E-12 extended), with the AE's
   output thresholds per channel — refuse if RMS (1 s) > cap + 0.5 dB, RMS (300 ms) > cap + 3 dB, peak > cap + 18 dB, or
   peak ≥ −6 dBFS; only allowed channels non-zero; source = a governor-verified pink/multinoise
   program (provenance), design `cutOnlyPass` true and no route gain > 0 dB. The L + R sum of a shared driver is thereby
   measured *before* the first sample plays.
4. **Play** the rendered buffer through the normal `play()` path (gate, fades, STOP, scheduled stop, watchdogs; the gate's
   output watchdog uses the same four thresholds as the second line). Nothing can
   be swapped while playing (answers PV (b)); latency is irrelevant for a preview.
- **Latency display** per driver = filter latency (pre-delay + extra delay) + `baseLatency` + `outputLatency`; relative timing
  comes only from the taps (lag 0 proven in step 2). UI note: long 96 kHz filters may glitch under CPU load in real time.
- Module: `src/engine/io/preview.js` (worker-engine; the UI never builds audio graphs). Long filters (57 600 taps) are no
  problem offline. A streaming graph or a partitioned worklet is **not** planned; if it ever comes, PV-3 applies.
- Refusals (PV-5): `design.sampleRate ≠ context rate` → refuse; any route gain > 0 dB → refuse.
- **Renders are branded (AD PV-8, binding):** only the engine-internal render function — given a governor-verified source
  program and taps it has validated itself — creates renders; it freezes the result and registers it in a module-private
  `WeakSet`. `preview.play` and the governor accept **only branded renders**; anything else (unbranded, copied, modified)
  → `SafetyError('unbranded-render')`. Renders of future `'file'` sources (US-009) are never branded for play (only `toWav`).
- **Taps are re-validated, the flag is not trusted (AD PV-9, binding):** DesignResults may come from IDB or a session import
  (old, corrupted, foreign), so before rendering the engine recomputes per filter: all values finite; length ≤ **2.0 s of taps**
  at every rate (88 200 / 96 000 / 192 000 samples at 44.1 / 48 / 96 kHz; design-spec F-93); max gain by exact DFT with ≥ 8× zero-padding over 0…fs/2 ≤ 0.0 dB (design-spec F-41). `cutOnlyPass` is only a
  hint; a mismatch → refuse.

### 12.2 Sources (D-036)
- **v1 (US-008): generated pink / multinoise only** → render → check → play, and the same render as an **offline WAV
  download**. The D-007 condition is on the **source** (AE): E-03 generator, a distinct seed per input, per-input level
  ≤ cap − 10·log10(n_max) dBFS RMS where n_max = the largest number of inputs feeding one driver (owner topology at the
  D-056 cap −20: −23; AE re-derives the dependent numbers),
  re-validated cut-only taps as a precondition. The governor's reference "source at that output" is the **actual routed mix
  Σ g·xᵢ of this render** (recorded inside the branded render, F-106), not the analytic power sum — exact for the
  gain-≤-1 statement (D-037) and immune to the cross-term fluctuation of the distinct-seed sum in narrow LF bands. (A level rule at the output alone would let a band-limited sub carry ~5 dB
  more per band than during measurement.) Filtered pink is then within D-007 (AE + AD, PV-6).
  **Owner confirmed (D-037, closes Q-b):** "filtered pink noise counts as noise, as long as the filter gain is no more than
  unity" → every path from a pink source to an output must have gain ≤ 0 dB at every frequency: re-validated taps (PV-9),
  route gains ≤ 0 dB, **no other gain stage** in the preview graph (asserted in the render). Summation of several inputs at a
  shared driver is covered by the source rule above (distinct seeds → incoherent sum).
- **Programme material (audio files, device input): not in v1 — US-009** (no unlock path exists, D-058).
- **Prepared for US-009, not enabled:** the source abstraction (`source.kind: 'pink' | 'file' | 'device'`) exists in the
  interface, but `'file'` and `'device'` are refused by `preview.render`/`play` in v1. Rules already fixed for US-009:
  - files: render-then-play only; the governor checks the maximum over the whole rendered file (float WAVs can exceed 1.0;
    ~20 dB programme dynamics; PV-5);
  - device input: the **same device as the output is allowed** (owner: the same virtual device in and out). Feedback protection =
    **disjoint channels** — the set of input channels read ∩ the set of output channels written must be empty, else refuse —
    plus the acoustic and output watchdogs. A device-input path is inherently streaming, so for US-009 it needs PV-3
    (streaming output watchdog with AE thresholds: peak ≤ cap + 15 dB, RMS windows short and long) — design work then.
  - never connected to the measurement capture path (PV-7, tested).

### 12.3 Interfaces (sketch)
```js
engine.preview.render({ design: DesignResult, topology, source: { kind: 'pink' | 'multinoise', levelDbfsRms, durationS } })
  // source kinds 'file' | 'device' reserved for US-009; refused in v1
  → Promise<{ buffers: Map<out, Float32Array>, rms: {out: dB}, peak: {out: dB}, provenance? }>
engine.preview.play(rendered, { adapter, governor })   // branded pink-sourced renders only; governor E-12 check, then play()
engine.preview.toWav(rendered) → Blob                  // offline download of the rendered pink preview; no output
// E-70 (AE option a): every render starts with a ramp lead-in — the same uncorrelated pink, as long as the strictRamp
// from −50 dBFS to the source level + 10·log10(n_max) (≈ 25 s at −35). render.leadInFrames, provenance.leadInS;
// lengthSamples = leadInFrames + durationS·fs + longest filter; previewMix and the RT-1 mask regenerate the lead-in too.
// source.leadIn: false omits it (AE's at-rig + confirmed-set case; the governor still ramps anything that plays).
// toWav exports the whole render incl. the lead-in (safer for playback elsewhere).
```
Tests (Q): renderer equivalence per rate [AE tolerance]; governor refuses a render with a shared-driver sum above the cap;
`'file'`/`'device'` sources refused in v1; no route from preview to the capture path; `disableNormalization` asserted;
rate mismatch refused; unbranded or modified render → refused (PV-8); taps with a bin > 0 dB, a NaN/Inf or excessive
length → refused even if `cutOnlyPass` says true (PV-9).

### 12.4 Owner decision (D-036)
Programme preview "not until later" → US-009. Same device for input and output is OK; feedback protection by disjoint
channels + watchdogs.

## 13. Dashboard, live analysis, takes, verification (architect answer to UX, ux-spec §10; stories by the PM)

### 13.1 Live analysis pipeline (shared with US-007)
- **Capture worklet stays minimal** (no weighting, no FFT): it already stamps chunks; it now posts each chunk to **two**
  ports — the measurement path (engine worker, unchanged) and a **live-analysis worker** (`src/engine/live/worker.js`,
  module worker, worker-engine). A long post-run analysis in the engine worker therefore never stalls the meters, and the
  meters never touch the measurement recording. The acoustic watchdog stays worklet → gate (§11.3).
- **Live worker** (pure modules `src/engine/live/{weighting,slm,rta}.js`, Node-testable): A/C/Z weighting as IIR per sample,
  F/S time constants, Leq, LCpeak (per-sample C-weighted peak), RTA (fractional-octave bands from FFT frames). SPL needs the
  mic cal's Sens Factor; without it the dashboard shows dBFS (no SPL), consistent with §11.3. Display cal via `applyCal`.
- **To the UI outside the store:** the engine client exposes a throttled `live` event channel (≤ 20 Hz, latest-value
  semantics, dropped frames allowed), like the hover cursor (§5.2). The store keeps only settings (weighting, time
  constant, bands).
- Safety-neutral: no output; the live path has no route to `destination` (same rule and test as the mic, PV-7).
- **Lifecycle (D-041, persistent spectrum pane):** the live worker starts when the adapter opens the mic (`open()`) and runs
  **continuously while audio is open** — idle, during level checks, during runs (D-040) and while the design runs in
  Pyodide — and stops on `close()`. **One pipeline** feeds the shell's spectrum pane, the dashboard and the D-040 run
  monitor; consumers **subscribe per layer** (`live.subscribe({ layer: 'rta' | 'slm' | 'programme-rta', bands, weighting },
  cb)` → unsubscribe). The worker computes only what at least one subscriber needs. Context layers (run interim results
  §3.4, design curves, Analyze/Verify curves) come from their own sources; the pane overlays them — it doesn't route them
  through the live worker.
- **API (worker-engine proposal, ratified):** `createLive({ mode: 'worker' | 'inline' })` exported from
  `src/engine/index.js` → `{ subscribe(spec, cb) → unsubscribe, reset(layer), attach(adapter), setMicCal(micCal | null) }`.
  `attach` listens to the adapter's open/close: on `open()` the adapter hands the live worker a second capture port
  (`{ type: 'port', role: 'live' }`, same chunk format, streams continuously from `open()` to `close()`, no frame window),
  on `close()` it stops. Specs: `rta { bands: 1 | 3 | 6 | 12 (per octave), weighting: 'A'|'C'|'Z' }`,
  `slm { weighting, timeWeighting: 'F'|'S'|'none' }`, `programme-rta` like `rta`; later `tf` (§14).
  Events (≤ 20 Hz, latest value): `rta → { fHz, dbfs /* NaN = empty band */, peakDbfs /* peak hold */,
  resolutionLimited: Uint8Array /* per band, AE multi-resolution rule */, weighting, bands, calibrated, micCalSha, at }`,
  `slm → { weighting, timeWeighting, levelDbfs, leqDbfs, leqT, lcpeakDbfs, peakKind: 'sample', peakRecentDbfs /* unweighted,
  last ~100 ms */, splOffsetDb, at }`.
  **dB SPL (D-052, engine-spec E-80; supersedes "SPL only after AE release"):** SPL is shown as the primary unit, marked
  "≈ dB SPL (from the cal file, not yet verified)" until verified; dBFS stays visible and is what **every safety limit**
  uses (no safety value ever uses SPL). Formats (worker-engine proposal, ratified): `MicCal.againDb: number | null`
  (header); `MicCal.splVerified: SplVerification | null` — a field on the cal record so it can't drift from its cal:
  `{ schemaVersion: 1, id, calSerial, calSha256, inputDeviceLabel, inputChannel, method: 'rew' | 'calibrator',
  sigma?: 1 | -1, kDb?, createdAt, note? }` (contracts validator). It is bound to `calSha256` + serial **and to the input
  device/channel** (an analog mic's SPL depends on the preamp chain; a USB mic like the UMIK carries its own) — any
  mismatch → ignored with a warning, status `provisional`. Engine: `splCalibration(micCal, splVerified?) → { offsetDb,
  status, sigma, warnings }` (exported), `live.setMicCal(micCal, { splVerified })`. `slm` events add `splStatus:
  'provisional' | 'verified' | null`, `spl: null | { levelDb, leqDb, leqT: { [min]: { db, partial } }, lcpeakDb, leq10sDb }`,
  `leq10sDbfs`; all dBFS fields unchanged. Without a cal file / unknown mic: dBFS only.
  `Uint8Array` is fine in transient events; a persisted snapshot (reference trace, §14) stores `resolutionLimited` as a
  `Float32Array` (0/1) so the persisted-contract rule (principle 4: Float32/Float64 only) holds. **Calibration of live data (agreed with the AE):** the live worker is the *display consumer* for live data and
  applies the cal **per FFT bin before banding** (exact for any spectrum — applying it at band centres afterwards is only
  approximate for wide bands and steep cal slopes, and per-band weights can't be exact without the in-band spectrum).
  It uses the same JS cal implementation (`engine/cal.js`, A21 golden). Events carry `calibrated: true` + `micCalSha`
  (false/null without a cal). The UI **never** applies `applyCal` to series with `calibrated: true` (series source
  `'live'`, like `'design'` in §5.3) — so it is still exactly one application per view (D-016 spirit). Snapshots of live
  data (reference traces, §14) store the flag and `micCalSha`. SPL = dBFS + `splOffsetDb`. A21 extends to the live RTA:
  a constant +3 dB cal moves it by exactly −3.000 ± 0.001 dB.
  Backpressure: the live worker never slows the worklet — if it falls behind it drops chunks (and says so in the next
  event, `dropped: n`); the measurement port is unaffected.
- **CPU budget (scales with the rate):** live worker ≤ ~5 % of one core per 48 kHz of sample rate for mic + one programme
  input — i.e. ≤ 5 % at 44.1/48 kHz, **≤ 10 % at 96 kHz** (measured: 2.7 % / 7.1 %). The per-sample work (weighting, SLM)
  is inherently proportional to the rate; slimming the RTA only at 96 kHz would make the display behave differently per
  rate for ~2 % of a core, so it is not done. Re-evaluate only if a target machine misses the budget (per-sample IIR weighting, one
  FFT frame per ~1/15 s); UI rendering ≤ 15 fps via `setData`, latest-value semantics (frames are dropped, never queued),
  paused when the tab is hidden. The engine worker (interim passes, final analysis) and the Pyodide worker run on their own
  threads; under load the pane may update less often, but neither capture nor the measurement result is affected (§3.4 test).
  Principle 8 still holds: no heavy main-thread work while output plays — the pane's rendering is the only main-thread cost
  and is bounded by the fps cap.

### 13.2 Programme input (analysis only)
- A second `getUserMedia` stream (raw: EC/NS/AGC off) as its own `MediaStreamSource` in the same AudioContext → its own
  analysis worklet (0 outputs) → the live worker. Permission is per origin (one prompt covers both); Chrome resamples each
  input to the context rate; **the two inputs have independent clocks** — irrelevant for RTA/SPL, relevant for US-007's
  dual-channel TF (drift handling needed there). The single-instance lock covers output only; inputs are per tab.
- Analysing an input plays nothing, so it is outside D-036 (which is about *playing* programme). A virtual loopback device as the
  programme input while einmessen outputs to the same device is fine for analysis (read-only), but the UI labels which channels are
  einmessen's own output (D-036 disjoint-channel rule applies when US-009 ever *plays* programme).
- Channel count: getUserMedia on macOS may deliver ≤ 2 channels; the dashboard handles 1–2 programme channels.
- **API (worker-engine proposal, ratified 2026-12-23):** `adapter.openProgrammeInput({ inputId, channels: [0] | [0, 1] })` →
  `{ label, channels, sampleRate, settings, ownOutput: { [ch]: boolean } }` — an independent second `getUserMedia` (raw,
  `deviceId: exact`) → its own `MediaStreamSource` → its **own** programme-capture worklet instance (0 outputs, never
  connected to gate/destination; tested like PV-7) → `adapter.programmePort()`, chunks `{ frame, data: [ch0, ch1?] }` on
  the context clock (same AudioContext as the mic). `closeProgrammeInput()`. Device change / track end → event
  `error { code: 'programme-input-lost' }`, **no `stopAll`** (nothing plays). Sim adapter: same API with a pink programme
  generator.
  - Policy `programmeInputRule` (separate from `micInputRule`, WD-2): loopback and the output device are allowed
    (D-036/D-039); channels that einmessen itself writes are **flagged** `ownOutput: true` (the UI labels them), not refused
    — disjointness only becomes a refusal rule when US-009 *plays* programme. **Mic and programme on the same device are allowed
    with disjoint channels** (the common Smaart-style setup: mic on input 1, console feed on 3/4); overlapping channels →
    refused (`programme-overlaps-mic`). On the same device einmessen opens **one** `getUserMedia` stream with the channels
    both need and splits it (`ChannelSplitter`) — the mic channel to the capture worklet, the programme channels to the
    programme worklet; if the browser delivers fewer channels than needed → refused (`input-channels-unavailable`; Chrome on
    macOS may cap at 2). The mic rule (WD-2: explicit, not the output device, not a loopback device, ambient ≥ −110 dBFS) is
    unchanged. The programme input never feeds the ladder or the acoustic watchdog.
  - Live: `createLive().attachProgramme(adapter)` follows open/close; layers `programme-rta { channel: 0 | 1 | 'sum' (power
    sum), bands, weighting }` and `programme-slm` with the rta/slm event shapes plus `source: 'programme'`. P1 (AE method):
    `programme-diff` (mic − programme, approximate).
  - Event shapes (live and programme) as **typedefs only** in `src/contracts/live.js` (no validator — transient data), so
    engine and UI share one definition.
  - Persistence: `session.setup.programmeInput = { deviceLabel, channels } | null`, offered on reopen and opened only on a
    user action; shape check in `validateSession`.
  - **Diff noise reference (BUG-044; AE method + architect, supersedes the first ruling):** one 10 s "Record room noise"
    capture serves both the 1/3-oct SNR baseline and the 1/6-oct Diff ambient. It is kept as an averaged **per-bin power
    spectrum, raw (uncalibrated)**, with input device/channel, fs, timestamp and the audio-session token. Bands and cal are
    formed at use (the live worker applies the *current* cal per bin, exact; a cal change does **not** make it stale).
    Stale (AE) after > 30 min, on a device/channel/fs change, or in a new AudioContext session. Because a new audio session
    makes it stale anyway, the per-bin ambient is held **in memory only** (live worker, per audio session) — not persisted
    (it would be ~32k floats in a record written on every setup edit, principle 8). `session.roomNoise` keeps only the
    small display summary (1/3-oct dB, `at`, `micCalSha`) as history; the UI asks to re-record when the in-memory ambient is
    missing or stale. Display/analysis only; never a safety input.

### 13.3 Split and routes
- Dashboard (single-channel analysis: SPL, RTA, mic and programme, no output) = its own story; US-007 = dual-channel live TF.
  Both use `src/engine/live/` and a new plot-wrapper mode `rta` (bars/steps, `setData` ≈ 15 fps).
- Route `#/dashboard` (key 0) as a sixth view; default when a session with a complete setup opens; mini SPL readout in the
  status bar (P1). No architectural objection; the router and §5.1 table get the row.

### 13.4 Takes and the dependency model
- **Takes = Measurements.** Several Measurements per position already fit the schema; add `Measurement.take` (1, 2, … per
  position, set by the store) and `Session.positions[].activeTakeId` (default = newest). Designs use the active takes;
  `inputsFingerprint` already hashes the measurement ids, so changing the active take makes designs stale automatically.
- **Dependency states** (selectors, never stored): setup/topology hash → takes (a take is `invalid` if its drivers or rate
  don't match the current topology/rate) → designs (`stale` if `inputsFingerprint` ≠ current; `invalid` if any input take is
  invalid) → exports.
- **Exports become records:** new IDB store `exports` `{ id, sessionId, designId, designFingerprint (SHA-256 over the
  exported taps + meta), createdAt, files: [{ name, sha256 }] }` — metadata only, no blobs. The UI can then say "files you
  exported are older than the current design". Session export includes these records; ID_REFERENCES gain
  `export.id/sessionId/designId`.
- **Takes in the store (worker-ui plan, ratified 2026-12-23):** `Measurement.take` = int ≥ 1 per position, never reused
  (next = max + 1), **only for `kind: 'design'`** (verify measurements stay unnumbered); `session.measurementIds` lists all
  takes; Keep never deletes the old take and sets the new one active. **Migration is read-time only** (no rewrite on load):
  records without `take` read as 1, a missing `activeTakeId` reads as null → `activeTakes()` picks the newest; the next user
  write persists both. A dangling `activeTakeId` (deleted take) falls back to the newest **with a visible info note** on
  the position. Design inputs = active take per included position (invalid/unverified excluded unless overridden);
  Analyze/dashboard/Measure rail show the active take. Until take deletion/raw-drop exists (US-011 step 5) storage grows per
  re-measure; the quota indicator (§13.4 Storage) shows it.
- **Contract details (worker-engine questions, ratified 2026-12-23):**
  - **Setup hash** (sync FNV-1a, not a security hash): canonical JSON over `{ sampleRate, micCalId, topology-or-
    topologyFromChannels }` restricted to what changes results — drivers `{ id, out, band, way, protectionHpHz,
    chainGainDb }` (**not `trimDb`**: the played level per channel is divided out of H via X_c = the written stimulus, E-05,
    so a trim never changes a result; ladder auto-trims must not make designs stale — ruling 2026-12-24), edges `{ id, kind, fcHz, order, phase }`, routes, inputs `{ id, refDriver }`, `timingRefDriver`.
    **Excluded:** names, groups, speakers, output names, notes, identify results — a rename never invalidates anything.
  - **Take `invalid`** if: `status ≠ 'ok'`; `sampleRate` ≠ setup rate; any design channel's `driverId` (legacy: `legacyDriverId(out)`)
    is not a topology driver or its `out` ≠ that driver's `out`; its recorded `plan.channels[].chainGainDb` ≠ the driver's
    current `chainGainDb`. Verify takes are excluded (not design inputs). A different mic cal does **not** invalidate
    (cal is a view).
  - **Design fingerprint moves into `src/contracts/`** (one pure implementation, UI and contracts import it):
    `inputsFingerprint(resolvedParams, takes' engineVersions, setupHash)`. **It canonicalises `params.topology` itself**
    (BUG found by worker-ui): before hashing it removes everything result-neutral for the design — `drivers[].name`,
    `drivers[].group`, **`drivers[].trimDb`** (and legacy `params.channels[].trimDb`; divided out of H, never read by the
    design — design.py's `trim_db` is the unrelated cut-only trim), `inputs[].name`, the whole `speakers` array — so a rename or regrouping never makes a design stale.
    (Groups do change the *export* layout; that is caught by the export record's own fingerprint over taps + meta.) `designStates({ designs, … })` → `stale` on
    mismatch, `invalid` if any `params.measurementIds` take is invalid or missing.
  - **Export state:** `current` | `stale` (`record.designFingerprint` ≠ the current design fingerprint — SHA-256, async,
    the caller passes the precomputed value per design) | `orphaned` (design deleted).
  - **New take vs previous take** (previous = the position's **active** take): nothing is refused at save time (the new
    take simply becomes active; mismatching old takes turn `invalid` by the rule above). Warning `take-level-diff` when the
    median over 1/3-oct bands 500 Hz–2 kHz of the timing-ref driver's |FFT(ir)| differs by > 1 dB (AE); info when
    `capture.audioSessionId` differs or `createdAt` is > 24 h apart. New optional fields: `Measurement.capture.
    audioSessionId` (the adapter's session-token id) and `plan.channels[].chainGainDb` (snapshot at measuring time).
- **Storage:** ~6 MB per raw recording; superseded unpinned takes drop theirs on Keep (§6 "Raw recordings");
  quota/persistence status shown (`navigator.storage.estimate()`, `persist()` §6).

### 13.5 Verification measurements
- `Measurement.kind: 'design' | 'verify'` (default `'design'`); verify adds `verify: { designId, designFingerprint }`.
  The design **refuses** verify measurements as inputs (assert in `spectra.py`), so they can never enter an average.
- The stimulus and safety are identical to any measurement (D-007/D-033); the plan uses the verification settings
  (`tPreS = 0.6`, `periodSamples = 131072` at 44.1/48 kHz when the design has phase correction, §3.2/A-5).
- "Verified vs predicted" (US-012; worker-design proposal, ratified): `designClient.predict(design: DesignResult,
  { positionId, measurementId?, sessionKey? }) → PredictResult`. The **DesignResult object** is passed, not an id (the design
  client has no store access, §2 dependency rules); the UI resolves the design and the active design-input take. Measurements
  come from the loaded session (`loadMeasurements` cache). Filters are evaluated **as exported** (exact DFT of the float32
  taps, t = 0 at `preDelaySamples`).
  ```js
  PredictResult = { schemaVersion: 1, source: 'position' | 'average', positionId, measurementId | null, designVersion,
    grid: { f },                                   // the design's FL
    inputs: { [inputId | legacy key]: { magDb6, magDb3 } },   // 1/6 and 1/3 oct; CALIBRATED like DesignResult curves
                                                   // (series source 'design', never applyCal, A21)
    drivers: { [driverId]: { magDb3 } } | null,    // per-driver contribution g·X·Hw (diagnosis); null for 'average'
    timing: { … } | null,                          // relative arrival/polarity per input — method pending AE
    micCal: { id, sha256, orientation } | null,
    notes: [{ code, text }] }                      // e.g. 'average-no-take' ("deviations < 300 Hz expected", AE)
  ```
  `source: 'average'` when the position has no design-input take: the design's `curves.predictedAverage` (+ 1/3-oct
  re-smoothing of power), no drivers/timing. `predict` refuses a `kind: 'verify'` measurement as its take, and the design
  refuses verify measurements as inputs (assert in spectra/select). Contract: `validatePredictResult` in
  `src/contracts/design.js` + a golden fixture (worker-engine), checked by JS and Python (A19).
- **`compareVerify`** (AE: the comparison is computed in Python only): `designClient.compareVerify(design: DesignResult,
  verifyMeasurement /* kind 'verify' */, { positionId?, measurementId?, micAtPosition = true, sessionKey?,
  inputMap? /* { [session inputId]: design input id } */ })
  → VerifyComparison`. The verify measurement is passed directly and **never enters the design session cache**.
  ```js
  VerifyComparison = { schemaVersion: 1, positionId, verifyMeasurementId, designMeasurementId | null,
    source: 'position' | 'average', grid: { f },
    inputs: { [inputId | legacy key]: { bandHz: [lo, hi], levelOffsetDb, verifiedDb3, predictedDb3, deviationDb3,
      used: Float32Array /* 0/1 per FL point — Float32, not Uint8, because comparisons may be persisted (principle 4) */,
      excluded: [{ loHz, hiHz, reason: 'design-dip:<driverId>' | 'position-null' | 'low-snr' }],
      maxAbsDeviationDb, toleranceDb, pass,
      timing: [{ edge, fcHz, deltaGdMs, toleranceMs, withinTolerance, polarity, polarityCorrelation, polarityOk,
                 informational }] } },
    micCal, notes: [{ code, text }] }        // codes: 'average-no-take', 'no-snr', 'timing-informational',
                                             // 'input-unmatched' (per verify channel matching no design input)
  ```
  Input matching: ids must match, or go through the explicit `inputMap`. **No implicit fallback** (e.g. trailing role
  `'in-L'` → `'L'`) — for legacy designs the UI builds the `inputMap` from `topologyFromChannels` (it knows the mapping);
  an unmatched channel yields `input-unmatched`, so the result is never silently empty.
  `PredictResult.timing` per input: `{ tPeakS, edges: [{ edge, fcHz, gdXoMinusRefMs }] }`, informational (AE to confirm
  the band; the shape is fixed). Contract: `validateVerifyComparison` next to `validatePredictResult` (worker-engine, golden).
- **Verify safety (AE, US-012):** verify plays full-band pink into the playback system's *inputs* and relies on the external
  filters being loaded. Two additions:
  - **Governor verify mode:** besides `setTopology` (RT-1) the governor holds a **feed map** `governor.setFeedMap({ [inputId]:
    out })` (set only while silent, validated, frozen). Plans with `kind: 'verify'` are checked against the feed map (every
    channel's `inputId` maps to its `out`), not against topology drivers: no driver stimulus HP and no
    `output-not-in-topology` for them; all profile limits (D-033/D-026: pink, cap, channels, device) apply unchanged.
  - **Plausibility at the first verify ladder step (d):** **before** the verify ladder starts (while silent), the UI obtains
    the expected 1/3-oct mic spectrum from `designClient.predict` (Pyodide never runs while output plays, principle 8) and
    passes it to `runLevelLadder(…, { plausibility: { referenceDb3: { fHz, db }, bandHz: [50, 10000], maxDevDb: 6,
    adjacentBands: 3, alignBandHz: [500, 2000] } })`. The **engine** compares at the first step (−50 dBFS, 2 s): mic 1/3-oct spectrum (cal applied via
    `engine/cal.js`, level-aligned by the **median of the 1/3-oct differences (mic − predicted) over 500 Hz–2 kHz**, as in
    compareVerify F-111 — the crossover region the check looks at must not enter the alignment) vs the reference; ≥ 3 adjacent bands > 6 dB off → stop before the next step, error
    `verify-implausible`, reconfirmation required. In the engine, not a UI callback, so it fails safe (no reference → no
    verify ladder).
- **Which input a verify channel played:** in a verify run einmessen's outputs feed the *playback system's inputs* (the
  filters are loaded there), not drivers. So `plan.channels[].inputId` is **required** for `kind: 'verify'` plans and the
  engine copies it into `ChannelResult.inputId` (`driverId` = null). No fallback via `role` — an implicit mapping is
  exactly the kind of guess that produces wrong comparisons.

## 14. US-007: continuous live TF (architecture answer to UX, ux-spec v1.14+)

- **Placement:** a Live mode of the monitor dock/dashboard plus the Measure mode switch `Measure | Verify | Live` (UX) —
  no new route; §3.5's reserved `#/live` slot is dropped.
- **Two reference modes:**
  - `stimulus`: einmessen plays generated periodic pink on one driver output (single channel, no Hadamard) → output-
    producing → governor path like a level check.
  - `programme-input`: the reference is a second input (the playback system's input, e.g. a virtual loopback channel)
    while the music comes from elsewhere → **einmessen plays nothing** → safety-neutral. Two inputs = independent clocks →
    drift handling per AE.
- **Output under D-033 (stimulus mode):** no `loop` (v1 rule stays). A live-TF program is finite, `maxDurationS ≤ 120 s`;
  **Extend** (explicit user action) schedules the next program **seamlessly** at the exact end frame (periodic noise →
  phase-continuous), each program separately checked by the governor (provenance, E-12, cap) — the strict profile is
  untouched (pink, ≤ −20 dBFS RMS/ch since D-056, ch 1–3; > −35 needs a fresh chain attestation, CC20-1).
  **Continuation chunks (governor exception, E-54; AD challenge challenges.md §19 CC-1…CC-4 adopted):** a fade at the seam
  would break the steady state, so the new chunk has no fade-in — under these rules only:
  - **Per-chunk gain (CC-1):** graph `src_i → g_i → master → gate → destination`. Each chunk pre-schedules on its *own*
    `g_i` at creation: fade-in (or constant 1.0 for a continuation), fade-out and `src_i.stop` at its end. `master` stays at
    1 and is used only for STOP/ramp-down. Order for Extend: (1) build chunk B completely (its own fade-out/stop scheduled),
    (2) cancel `g_A`'s fade-out in `try/catch`; an exception in (2) → `B.stop(now)` (A then fades out as scheduled). No hang
    window: synchronous JS only fails by exception (caught); a hung main thread is caught by the dead-man gate.
  - **Unforgeable handle (CC-2):** continuation handles are adapter-issued, frozen, registered in a module-private
    `WeakSet`, **single use**. The adapter checks its own state: `playing.handle === handle`, no STOP/`stopAll`/gate trip
    since it was issued, `startFrame === handle.endFrame`, request ≥ 1 s before A's fade-out start (on `currentTime`). The
    governor receives the continuation info from the adapter, never from the program. Provenance includes the sequence phase
    offset `(endA − startA) mod L`; B is regenerated bit-identically from plan + offset.
  - **One user action per Extend (CC-3):** no auto-extend, no timer — otherwise it is a loop by the back door. Agents: the
    QE harness caps total live-TF output at 10 min per session.
  - **Invariant (CC-4):** at every moment the scheduled stop is ≤ 120 s ahead on the audio clock — so B's duration is capped
    at `120 s − (endA − now)`.
  - Tests (T4-W): continuation + blocked main thread → gate trip; STOP during a continuation → both chunks stop; forged,
    reused or stale handle → refused; Extend after a gate trip → refused.
  If a continuation can't be made gap-free, the AE's rule applies (windows across the seam are discarded) — never a silent
  fade-less *start*. Without Extend it auto-stops. Level check stays 30 s. Acoustic + output
  watchdogs active. Agents may use it within D-007 like any pink output.
- **Pipeline:** new live-worker layer (§13.1) `live.subscribe({ layer: 'tf', reference: 'stimulus' | 'programme-input',
  driverId?, fft, averaging, delayMs }, cb)` → events `{ fHz, magDb, phaseDeg, coherence, delayMs }` at ≤ 10 Hz,
  latest-value. It runs in the **live worker** (continuous stream, independent of the engine worker's measurement work).
  Method: engine-spec v1.14 §12 (E-50…E-57): stimulus mode = frames of length L at any offset (steady state makes every
  L-window one exact period), hop 0.1 s, drift per frame + phase ramp (slip → reset); coherence = classic MSC, bias-corrected
  with N_eff (independent periods), labelled "1-period frames" (not directly comparable to E-35 γ²); `delayMs` = t_peak of
  the averaged IR, with Freeze for the phase display; E-03b applies (blank below f_HP/1.5). Programme-input mode (later):
  dual-FFT H1 + MSC, findDelay = GCC-PHAT (validity rules in E-5x), drift via repeated findDelay + linear fit.
- **Stimulus reference:** the live worker **recomputes X from the plan** (seed, stimulusVersion, stimulusHpHz — the
  generator is a format, A-6) plus the program's `startFrame`; the engine passes `{ plan, startFrame }`, no buffer transfer.
  The same derivation the governor uses for provenance, so both agree by construction.
- **Delay finder:** one-shot `live.findDelay({ driverId })` → result shown and applied as `delayMs` in the TF layer. Kept
  **per open audio session in memory only** (latency is constant only within one AudioContext session, engine-spec §2.1);
  after reopen the UI asks to find it again.
- **Snapshots:** a live TF (or an RTA) can be stored as a **reference trace**, never as a take — takes come only from the
  exact multi-noise measurement. A trace never enters a design, a verify result or a measurement.
  **Persistence (ratified 2026-12-23, worker-ui proposal + one change):** traces live in their **own IDB store `traces`**
  (key `id`, index `sessionId`), not inside the session record — the session record is written on every setup edit and
  must stay small (principle 8). Record:
  `{ schemaVersion, id, sessionId, kind: 'rta' | 'livetf', name /* ≤ 64 chars */, at, source: { layer, bands?, weighting?,
  averaging?, driverId?, out?, positionId? }, fHz, db, phaseDeg?, coherence?, resolutionLimited? /* all Float32Array */,
  calibrated, micCalSha, hidden }`. Arrays are on a log display grid of at most 1/48 oct (live-TF traces are reduced to it
  before saving), so a trace stays a few kB. Limits: ≤ 8 `rta` and ≤ 8 `livetf` traces per session. Display: `calibrated:
  true` → series source `'live'`, never `applyCal`; a `micCalSha` different from the current cal → "different cal" mark,
  never re-calibrated. Session export/import includes them; `ID_REFERENCES` gain `trace.id` / `trace.sessionId`
  (`driverId`, `positionId` are session-scoped, not remapped). Contract: `validateTrace` in `src/contracts/session.js`.
- **Stories:** US-007 = the live TF pipeline (both modes, delay finder, traces); US-010 = the dock that hosts it; US-012 =
  the exact verification measurement (`kind: 'verify'`, §13.5). Live TF through the playback system is a qualitative
  "continuous check" inside US-007, not a verify measurement.

## 15. D-063: levels in actual loudness (dB SPL) — DESIGN DRAFT

Status: **DRAFT v4** (architect, 2026-12-24); owner answers §15.7; AE method in §15.8/§15.9; AD conditions for louder venues in §15.8; UX wording for §15.9 pending. Consulted: audio-engineer (method, engine-spec v1.82/E-92),
ux-specialist (UI). Two owner questions open (§15.7). Docs only; nothing here is built yet. Builds on D-052/E-80 (SPL display, `splVerified`), D-062 (room noise
never stops anything; only correlated evidence stops) and the frozen SAFE-2 rule (§3.1).

### 15.1 Principle — two layers, one direction of authority
- **Upper layer, acoustic (what the user sees and sets):** the target and the readings are loudness at the mic in dB SPL.
  It decides **when the ladder stops rising** and what the screen shows. It can never *raise* any electrical limit.
- **Lower layer, electrical (what protects):** cap, SAFE-2 per-driver power limit, ramp rate, peak gate, provenance,
  chain attestation — unchanged, in dBFS / W. Every program still declares and is checked in dBFS. Loudness at the mic
  depends on the mic position, so it can't protect speakers; it only steers.
- Consequence: "reached 75 dB SPL" and "stopped at the electrical limit" are two different outcomes, and the UI says which.

### 15.2 Mic calibration source (Q1)
| Situation | SPL available? | What the user gets |
|---|---|---|
| Cal file with Sens Factor (UMIK/miniDSP), not yet verified | yes, **provisional** (E-80: "≈ dB SPL from the cal file") | SPL targets and readings, marked "≈" |
| … verified against REW or a 94 dB calibrator (`splVerified`, bound to cal + input, §13.1) | yes, **verified** | SPL without the mark |
| Cal file without Sens Factor, or no cal file, or unknown mic | **no** | targets expressed **relative to the room**: "signal 30 dB above the room noise" (acoustic, needs no absolute cal); readings in dB relative + dBFS |
- The relative mode is not a fallback hack: the ladder's real quality criterion is the coherent margin above the room
  (CC20-3, D-062), and that needs no absolute calibration. An SPL target is that criterion expressed in absolute terms.

### 15.3 Target: level type, weighting, stop rule (Q2) — AE (engine-spec v1.82, E-92)
- **Target metric = coherent in-band SPL per driver, Z-weighted, for the sub too.** Band = the driver's own band from the
  routing (E-70e presence band when unknown: sub 40–120 Hz, mains 200 Hz–5 kHz); coherent level from the full-rate envelope
  (v1.57). Each driver is judged on its own band; **no** extrapolation to a full-band equivalent. The coherent estimate reads
  ≈ 1–3 dB low (late-reverb share) — fine for the target, compensated in the hearing limits (+3 dB, §15.4).
- **Default target: 75 dB SPL per driver** (owner: "a very sane value"; typical REW level), mains and sub alike.
- **Minimum margin above the room: m ≥ +20 dB** (E-70e 'low-margin' boundary).
- **Stop rule:** stop rising at the first level where **coherent SPL ≥ target and m ≥ +20** both hold (the higher
  requirement wins); capped by the electrical layer and the hearing maximum, whichever comes first. The existing
  **m ≥ +30 early stop** stays as "enough anyway" below the target only if the target is ≤ 5 dB away. Confirmation stays
  Z-based (v1.78/v1.79), independent of SPL. `stopReason: 'target' | 'electrical-limit' | 'hearing-limit' |
  'correlated-stop' | 'user'`.
- **Room readings for people:** broadband dB(A) ("room 42 dB(A)") — display only.

### 15.4 Watchdog, mic limits and hearing safety (Q3) — AE
- **Mic headroom stays in dBFS at the mic ADC** (E-92 limits): it protects the measurement input, not the listener.
- **Hearing limits in dB SPL, only tightening, on the total** (power sum of the playing drivers' coherent levels **+3 dB**
  reverb allowance, so a joint step can't exceed them): **maximum target 85 dB SPL**; **hard coherent stop at ≥ 95 dB SPL**
  (≈ 47 min at a 3 dB exchange rate; 100 is too permissive). With a typical USB measurement mic at its default gain the coherent −25 dBFS mic
  limit already sits at ≈ 87–91 dB SPL, so the SPL stop matters for less sensitive mic/gain setups.
- **Provisional margin 4 dB** (unresolved Sens Factor sign OI-1 = 2.76 dB + ≈ 1 dB cal tolerance): provisional limits =
  target max **81**, hard stop **91**. After OI-1 is verified: 1 dB margin. E-80 rule stays: mic gain ≠ the cal's gain →
  no SPL at all (relative mode).
- **Rule (c) is implemented once, in coherent dBFS** (E-92 W-c: coherent > expected coherent + 10 dB; the cal offset
  cancels in the difference). SPL is only its display — no second SPL code path that could diverge. All acoustic stops follow
  D-062 (correlated evidence only).
- A wrong SPL calibration can make einmessen stop early (safe), never play louder than the dBFS/W layer allows.

### 15.5 UI (Q4) — UX (ux-spec, glossary entries follow)
- **Rule 0:** the output band, the cap, the STOP area and every safety refusal stay in **dBFS**, with no dB SPL next to a
  safety number. SPL is first in the *steering* layer (target, ladder readings, Measure, dock) — the two-layer principle on
  screen.
- **Readings:** "≈ 74.8 dB SPL at the mic" plus a source chip: "estimated from your mic's cal file · not checked yet" /
  "checked with REW {date}" / "checked with a calibrator {date}"; the "≈" goes when checked; never colour-only.
- **Comparisons** only where honest — for the room reading (dB(A)) and mains/full-range targets, none for subs (a 75 dB
  in-band sub doesn't "sound like" anything on an A-weighted scale). Scale (AE to confirm): 30 quiet bedroom · 40 quiet
  office · 60 conversation at 1 m · 70 loud TV · 75–80 vacuum cleaner at 1 m · 85 busy street / long-exposure guide.
- **Outcomes per driver:** target "✓ Reached ≈ 75 dB SPL at the mic ({margin} dB above the room)"; electrical-limit "✓
  Stopped at the safe electrical limit: {driver} reached ≈ {spl} dB SPL, {d} dB below the target. The measurement works
  ({margin} dB above the room); to get closer, move the mic nearer or raise the amplifier gain" (✓ only while margin ≥ 30;
  +10…+30 the existing low-margin texts; < +10 chain-too-quiet); hearing-limit (UX to word); correlated-stop "✕ Stopped
  for safety: {reason}"; user "■ Stopped by you". dBFS appears in the value line, never in the sentence.
- **Relative mode:** "Loudness: 30 dB above the room noise" + one line why (no sensitivity value) + link "Add a cal file
  with a sensitivity value for dB SPL".
- **dBFS secondary:** "sent: −31.4 dBFS — the digital level sent to your interface" in every SPL reading's tooltip, the
  ladder Details and the advanced line.
- **Where the target is set:** Setup → Safety & level, "Measurement loudness" (replaces today's output-level control),
  per-driver override under Details; the ladder and Measure start buttons show it; the ladder only reports.

### 15.6 Data model and migration (Q5)
- `session.setup.loudnessTarget = { kind: 'spl', db, perDriver?: { [driverId]: db } } | { kind: 'aboveRoom', db }`
  (replaces the user-facing `setup.levelDbfsRms`, which becomes a derived, read-only "last electrical level used" note).
  Defaults: `spl` 75; `aboveRoom` **30** (today's CC20-3 target, behaviour unchanged); the user may lower `aboveRoom` to 20,
  below that only with the 'low-margin' warning.
- Plans keep `levelDbfsRms` per channel — that is what the engine plays and checks; the ladder fills it. The ladder result
  records both: the electrical level reached and the coherent SPL / margin reached, plus `stopReason: 'target' |
  'electrical-limit' | 'correlated-stop' | 'user'`.
- **Migration (read-time, no rewrite, §6 rule):** an old session without `loudnessTarget` reads as `{ kind: 'aboveRoom',
  db: 30 }` — never an SPL guess. Existing measurements are unaffected (their H is level-independent, E-05).
- **Tests:** the sim room gets a known mic sensitivity (enough for arithmetic/property tests, not for E-80's real constants —
  those still need OI-1 live). Cases: stop-at-target; stop-at-electrical-limit (target unreachable); hearing limit on the
  total incl. joint step; (a) Sens Factor sign flipped (−2.76 dB) → provisional margin keeps the hearing limits safe; (b) mic
  gain ≠ cal gain → no SPL, relative mode; (c) reverberant room, coherent < total by the tail share → the +3 dB allowance
  holds; (d) property test: no SPL path raises any dBFS level. Existing dBFS tests stay for the lower layer.

### 15.7 Owner answers (2026-12-24)
1. **Target SPL is user-settable**, default **75 dB SPL** ("the target SPL for my living room; a stadium might work
   completely differently"). → §15.8 venue profiles for the hearing limits.
2. **Uncalibrated (room-relative) measurement is supported but not desirable** → the UI nudges towards calibration: the
   relative mode shows a persistent, non-blocking hint "Measuring relative to the room. For real loudness numbers, add a
   calibration file — or calibrate this mic against a calibrated one (§15.9)", and the result card marks
   "relative (uncalibrated)". No feature is blocked.

### 15.8 Hearing limits per venue (AE values; one point with the AD)
- The 85 / 95 dB SPL limits protect the **operator's ears at the mic position**; they must not make a large-venue
  measurement impossible. They become part of a **venue profile** in the session: `session.setup.venue = { kind: 'room' |
  'hall' | 'large' }` with **room 85 / 95** (default), **hall 95 / 105**, **large 100 / 110** (max target / hard stop; coherent
  total SPL at the mic, + 3 dB reverb allowance, − the provisional 4 dB margin, §15.4). Rationale (AE): the method needs
  margin above the room, not loudness — an empty arena's in-band ambient is ≈ 60–65 dB, so +30 → ≈ 95; above that loudness
  buys nothing.
- **Code-held absolute ceiling: hard stop at 115 dB SPL**; no profile can exceed it.
- Choosing hall/large is a **deliberate operator action** with a hearing-protection notice ("wear hearing protection; keep
  people away from the speakers"): per session, never pre-selected, never persisted, **never set by agents or
  automation** (operator-only, like the protection confirmations), and shown at every start of a program above the room
  profile.
- **The electrical layer is untouched:** cap, SAFE-2, ramp, gate, chain attestation stay as they are; a louder profile only
  lets the *target* rise. Raising the electrical cap for large venues would be a separate owner decision (D-033/D-056).
- **Mic headroom (AD ruling, challenges.md §77/§78):** "lower the mic gain" would be a hidden limit raise — E-14b (b) is
  in dBFS, so each dB of gain removed raises the backstop by a dB of SPL, and (b) at 18 dB gain (≈ 87 dB SPL ≈ one 7 W top
  at Pe_max at 3 m) is the only fast guard against a REAPER-side jump when the attestation is operator-only. Therefore
  hall/large are available **only** if all of:
  1. a **valid cal for the current mic gain** (no relative mode); (b) is then stated **in SPL**: limit = min(venue upper value
     + a small margin [AE], 115), converted to dBFS through the cal — changing the gain can't move it silently;
  2. it never exceeds the **rig-derived Pe_max-equivalent mic level** (R-2: L_max of the weakest confirmed driver + the
     ladder's acoustic reference gain, both measured at this gain); where that isn't evaluable, the room profile applies;
  3. a **chain-check attestation with live follow-up** (R-1) — never operator-only;
  4. never selected by agents or automation.
  Without (1)–(3) v1 keeps (b) at −25 dBFS and the UI explains that louder venues aren't available yet.

### 15.9 Calibrating a mic against a calibrated mic (AE method, v1 sequential)
Owner request: "both mics go to the same location, a measurement is taken through both, and a calibration computed."
- **Procedure:** reference mic R (has a cal; ideally SPL-verified) and mic D measured **R1 → D → R2** at the same spot:
  capsule position within ±1 cm (fixed stand/clip), same orientation (valid only for R's cal orientation 0°/90°). **One
  driver alone** (no Hadamard crosstalk; a full-range main or the timing-ref main), B ≥ 3, level so that m ≥ +30 in-band
  (minimum +20); optional second pass on the sub for below ≈ 80 Hz. Raw H (D-016), the same window and length for all three
  takes. The normal measurement path — no new output path.
- **Repeat gate:** R1 vs R2 differing by > 0.5 dB (mean 500 Hz–2 kHz) → "the setup moved or the room changed — repeat";
  no result.
- **Frequency response:** H̄_R = power mean of R1, R2; `d(f) = 10·log10( S(|H_D|²) / S(|H̄_R|²) )` — **smooth the powers
  first, then the ratio**; S = 1/6 oct up to 2 kHz, 1/3 oct above (capsule-spacing combs). **`cal_D(f) = cal_R(f) + d(f)`**
  (REW convention; correct because stored H are uncalibrated). **Valid band:** both takes SNR_β(1/6 oct) ≥ 30 dB **and**
  |Δ_RR(f)| ≤ 1.0 dB, contiguous around 1 kHz (typ. ≈ 40 Hz–16 kHz with a full-range main); outside held constant (E-41).
- **Sensitivity (sign-safe, independent of OI-1):** ΔS = mean of d(f) over the 1/6-oct bands 500 Hz–2 kHz; store D's E-80
  offset directly **K_D = K_R − ΔS** (L_SPL = L_E01 + 3.01 − cal(1 k) + K), cal_D normalised to cal_R's 1 kHz convention.
  Valid only for **D's input gain at measurement time** (recorded as D's AGain, E-80 gain rule). SPL status inherited:
  verified R → "derived from a verified reference"; provisional R → provisional.
- **Uncertainty:** per band `u(f) = √(u_place² + u_R(f)² + u_snr²)`, `u_place = 0.87·|Δ_RR(f)|`, `u_R` = R's shape tolerance
  (unknown file: ±0.5 dB 100 Hz–10 kHz, ±1 dB outside), `u_snr` negligible at ≥ 30 dB; **bands with u > 1.0 dB are flagged
  and held**. Sensitivity: `u_S = √(u_place,500–2k² + u_K,R²)`, u_K,R = 0.3 dB (calibrator-verified R) / 4 dB (provisional R).
  Result card: "good to ±x dB between a and b Hz; sensitivity ±y dB".
- **Output:** a new `MicCal { source: 'derived', referenceCalSha, referenceSplStatus, againDb, uncertaintyDb: { fHz, db },
  validBandHz, … }` plus a REW-format text export. A derived cal's SPL status is *derived*, never a copied `splVerified`.
- **UI flow [UX]:** Setup → Microphone → "Calibrate this mic against a calibrated one": choose R, place both (picture:
  capsules within 1 cm, same direction, fixed stand), measure R, swap, measure D, swap back, measure R; show the curve with
  its uncertainty band, then "Use as calibration for D".
- **R and D on different input devices (owner's S3 case: R = USB measurement mic, D = analog mic on an interface input):**
  - **Each take is a self-contained measurement** on its own input: drift is corrected per run and the cal uses only
    magnitudes |H_D| / |H_R| at the same spot, so different clocks and latencies between the devices **don't matter** (no
    cross-run timing is needed). The R1 vs R2 repeat gate stays within one device.
  - **Input-only swap inside the wizard (team-lead correction; AD conditions below):** R → D → R must not cost the owner a new
    checklist, attestation and ladder per swap. Inside the mic-vs-mic wizard only the **input** changes; the output path is
    identical. Rule: `adapter.swapInput({ inputId, inputChannel })` — allowed only while silent and only inside a
    mic-vs-mic sequence; it **keeps the output armed**, the operator's statements and the sequence attestation. The ladder
    handle (WD-1) is re-bound as a **replay handle**: the same per-channel levels as R1's ladder result, no rise. The watchdog
    **re-baselines** from the new take itself (AE, engine-spec v1.93 E-95): rule (c)'s expectation = D's own coherent level
    in its first 2 s (Z-gated) + 10 dB; E-14b (a)/(b) stay active as they are (a very sensitive D may trip them — the fix is
    a lower preamp gain). No extra SPL watch is needed: replaying R1's exact levels keeps the SPL at the spot known from R1. **D plays exactly R1's levels; R2 equals R1's levels.** Any *output*
    change still disarms and re-arms as today.
    **AD conditions (challenges.md §89, adopted):**
    - **MS-1 (mandatory):** R2 must match R1 per channel on the coherent level within ±(1 dB + e(Z)); otherwise
      `'chain-changed-during-run'` and D's data is discarded (re-baselining alone could absorb a chain change made around the
      swap — indistinguishable from D's unknown sensitivity).
    - **MS-2:** k = C_D − C_R1 at the same electrical level. k < 0 → shift D's (a)/(b) and the (c) expectation **down** by
      |k|; k > 0 → keep R's thresholds, **never loosen** (a louder chain would also look like k > 0). Without enough Z →
      MP-2's 15 dB tightening.
    - **WD-2 re-runs in full** at every swap (explicit, ≠ output, no loopback, ambient ≥ −110, verified deviceId, raw input),
      plus watchdog (d) from D's first quantum.
    - **MS-3:** `swapInput` is engine-bound to a **branded mic-vs-mic sequence handle**, never a general API; outside the
      sequence → refuse and disarm (else it would be a general bypass of "a device change disarms").
    - **MS-4:** only while nothing is scheduled. **MS-5:** the replay handle carries R1's exact levels, single use per take;
      trims can only lower. **MS-6:** the sequence attestation covers R1–D–R2 within its 10 min; any stop code clears it.
      **MS-7:** R9 holds.
  - **D's take replays R1's electrical levels exactly** (same stimulus, same per-channel dBFS, no ladder rise above R1's
    final level): the acoustic exposure at the spot is then the one R's limits protected. Reason: D's gain is unknown before
    the result, so E-14b (b) in dBFS at D's input could sit at a higher SPL (the hidden-limit-raise risk of §15.8).
  - **Input channel:** D may be on any interface input; the measurement path must select it (`open({ inputChannel })`, E-16
    currently assumes channel 0 — the USB mic's first channel), and `getUserMedia` needs an explicit **`channelCount`** to
    reach channels > 1 on macOS multi-channel inputs (AE). Inputs the browser still can't deliver → clear refusal. The
    input device must run at the **session rate** (D-035); the same raw constraints (EC/NS/AGC off) as for R. Nothing else in
    the engine assumes a USB mic — the miniDSP header parsing applies only to R's cal file (AE).
  - **Gain:** an analog preamp knob is not readable; the wizard asks the user to note the gain (dB or knob position) and
    records it as D's `againDb`/note; the cal and its sensitivity are **valid only at that gain**, and the UI says so. einmessen
    can't detect a later knob change (the ladder can't tell mic gain from speaker gain) — a quick R→D re-check is the remedy.
    Phantom power (48 V) is the user's business; the texts mention it ("condenser mics need phantom power on that input").
- **Later (optional):** simultaneous two-mic measurement with **swap substitution** (measure, swap positions, measure,
  average) — better at LF and faster, worse at HF (capsule-spacing combs above ≈ 5 kHz); needs the dual-input drift
  handling (US-007). Not needed for v1.

## 16. D-064: operator override for every safety block — DESIGN DRAFT

Status: **DRAFT v3** (architect, 2026-12-24), docs only. AD risk notes in §16.5; UX in ux-spec v1.95 §5.7; AE fact check pending. Owner principle: "Every time safety prevents something, there should be the
possibility to say 'I understand and accept the risk', with ample visual indication to the override being active."
Relation to D-058 ("no unlock path"): file, URL, setting and console stay forbidden; D-064 adds **one** path — a deliberate,
human-verified operator action in the UI (orchestrator to record the supersession).

### 16.1 Mechanism
- **One override registry in the engine**, in memory only, as a **`#private` field** of the governor with a single
  `grantOverride(rule, params, assertion)` method that verifies the assertion itself (AD H1: a plain object would be
  writable from the console with no assertion; a QE static check asserts no other write path).
  Entry: `{ grantedAt, kind: 'disable' | 'raise-to', value?, assertionId }`. Every refusal/stop check consults it; an active override turns the refusal
  into **"allowed under override"** (the check still runs, its result is recorded as `overridden`).
- **Scope:** per rule, per page session. Ends on reload, session change, device change, `close()`, or an explicit "End
  override". Never persisted, never exported as a setting, never copied by session import.
- **Granting = one dialog + one touch** (orchestrator correction — minimal friction "when the show starts in ten
  minutes"): (1) a dialog that names the rule, what will be allowed and the concrete risk in plain words, with the button
  **"I understand and accept the risk"** (no typed confirmation); (2) the OS biometric prompt — a **WebAuthn
  platform-authenticator assertion with `userVerification: 'required'`** (Touch ID / Windows Hello), credential registered
  by the operator — as the agent barrier. No platform authenticator → overrides are unavailable on that machine (shown,
  never faked).
- **"Override all blocks for this session"**: one clearly marked action (same dialog listing every rule + one touch) that
  grants every overridable rule at once; same scope and end conditions; the indication says "ALL safety blocks
  overridden".
- **Agents can't — what is technical and what isn't (AD H2/H3/H5, challenges.md §80):** step (2) is an OS dialog that
  page clicks can't complete, **but** CDP `WebAuthn.addVirtualAuthenticator` (reachable from the playwright-mcp browser)
  can register *and* assert silently with UV. Therefore: registration requires platform attachment **plus a verified
  direct attestation** (known platform AAGUID/root), key changes need a new attested registration [feasibility in Chrome
  to be verified; if platform attestation isn't available, this layer is weaker and the owner is told]; the WebAuthn
  challenge contains the rule code and a nonce. Overrides are **refused** (not just labelled) in agent sessions
  (`?agent=1`, set by every harness). Stated plainly: in-page checks can be patched by a script, so WebAuthn stops
  *accidental* clicks, not a deliberately scripted agent — the real barrier against agents is the CLAUDE.md rule plus the
  QE static check, as for all agent-forbidden actions. In addition: the engine refuses any grant
  without a fresh assertion bound to the rule code and a nonce; the QE static check asserts no code path grants without it;
  D-024 stays (no page code during live sound). The premise "agent mistakes, not manipulation" applies — a CDP virtual
  authenticator would need a deliberately registered credential.
- **Parameters:** `disable` (the rule doesn't block) or `raise-to` (the rule's limit is replaced by an operator-chosen value,
  e.g. cap −20 → −12 dBFS). `raise-to` values stay bounded by physics/correctness ceilings where one exists (0 dBFS
  digital full scale; the device's real channel count).

- **Only while silent:** overrides are granted only while no output plays ("Stop first to change safety rules"; UX
  §5.7, confirmed) — a stop rule has already stopped the output when it fires, and a start refusal happens in silence, so
  nothing needs granting mid-program; this also matches `setTopology`'s `'busy'` rule. Ending an override is always
  possible, also while playing.
- UI: ux-spec v1.95 §5.7.

### 16.2 Inventory and per-rule override (proposal)
| Rule (code) | Override does | Notes |
|---|---|---|
| Level cap `level-above-cap` (−20, D-056) | raise-to (≤ 0 dBFS) | ramp rate still applies unless overridden too |
| Black-box cap `black-box-cap` (≤ −35 until a speaker description — `described: true`, BB-3 — BB-1, AD §92) | raise-to (≤ the normal cap −20, or further only with the level-cap override) | owner chose override instead of a per-output confirmation |
| HF-only ladder check `unexpected-speaker` (tweeter-like, BB-2) | accept the verdict and continue | part of the ladder verdicts row |
| Ramp rate (≤ 6 dB / 10 s, D-050) | disable / raise-to (dB/s) | |
| Signal types (pink/multinoise) | disable (allow sweeps; programme = US-009) | |
| Allowed channels 0–2 | raise-to (any device channel) | |
| Output device rule (label + 16 ch, D-026) | disable (any verified device) | no-fallback (sinkId verification): architect proposes **not** overridable (einmessen would play to a device the user didn't pick) — **owner question** |
| Sample-rate policy | disable (any rate the program builders support) | a rate *mismatch* program ↔ context: architect proposes not overridable (it mis-places the HP) — **owner question** |
| Stimulus protection HP (E-03b), `unprotected-hf-driver`, `protection-unconfirmed` | disable per driver | |
| SAFE-2 per-driver Pe limit; no-source refusal (SG-6) | disable per driver | |
| Chain attestation > −35 (CC20-1), `chain-wait-timeout`, `chain-routing-not-diagonal`, `chain-attestation-lost` | disable | |
| Idle auto-disarm `idle-disarm` (10 min, BUG-091) | disable (per session) | AD ID-3 concern considered; overridable per D-064 (orchestrator) |
| Arming checklist (`not armed`) | — | not a block: it *is* the operator's acknowledgement |
| Ladder handle required (WD-1) / ladder before runs | disable (run without ladder; then watchdog (c) has no expectation → (c) off) | |
| Mic input rule (WD-2: explicit, ≠ output, not a loopback device, ambient ≥ −110) | disable | (c)/(b) then see whatever the input delivers |
| Watchdog (a) mic peak, (b) mic RMS, (c) correlated > expected + 10, (d) sensor lost | disable per sub-rule | |
| Hearing limits / venue profile (§15.8) | raise-to (≤ the 115 dB SPL ceiling?) [owner question] | |
| Ladder verdicts (no-signal, unexpected-speaker, sudden-onset, …) | accept the verdict and continue | |
| Measurement validity (clipping, clock-slip, drift-inconsistent …) | keep the take as "accepted with warnings" | the data may be wrong — marked everywhere |
| Preview checks (taps > 0 dB, route gain > 0 dB) | disable | |
| Verify plausibility `verify-implausible` | disable | |
| Export cut-only block (D-002) | [owner question: is cut-only a *safety* rule or a method principle?] | |
| Gate dead-man (main-thread heartbeat), hidden-tab stop, single-instance lock | [owner question — see AD] | these stop a runaway when the UI can't |
| Provenance / branded renders / continuation handles | architect proposes not overridable — they refuse an *unknown signal*, not a risk; overriding means playing something einmessen didn't generate — **owner question** | |
| STOP / Esc | — | an operator action, not a safety block |

### 16.3 Recording
- Every result carries `overrides: [{ rule, kind, value?, grantedAt }]` active at its time: measurements (`analysis`),
  ladder results, designs (`result`), exports (`meta.json` + a prominent README line), live/preview runs.
- **Field names (ratified):** measurements carry `analysis.overrides: [{ rule, kind, value?, grantedAt }]` (worker-engine);
  `DesignResult.overrides` = the overrides active at design time (snapshot before any work; an unreadable override state
  refuses the run); **`DesignResult.inputOverrides = [{ measurementId, rule, kind, grantedAt }]`** = the overrides under which
  its input takes were made or accepted (collected **in the Python design** from the inputs' `analysis.overrides`, because only there is the final input set
  known after the invalid/unverified exclusions; always present, `[]` when none; malformed → fail closed), with the
  warning `design-input-overridden` ("N take(s) were taken/accepted under an operator override"). Export `meta.json` and
  README name both.
- Telemetry/log events `override-granted` / `override-ended` / `allowed-under-override` (with the rule's check result).
- Session export keeps the *history* (what was overridden when), never an active override.

### 16.4 UI (UX to design)
- While any override is active: a **coloured frame around the whole app**, a **banner** "Safety override active: {rules} ·
  End all", the **window title** prefixed "⚠ OVERRIDE", the output band and STOP area badged, the safety chip red.
- Each refusal message offers "Override… (I understand and accept the risk)" next to the normal fix.
- "End override" per rule and "End all" always one click; ending never needs verification.

### 16.5 Owner questions (nothing excluded yet; AD risk notes, challenges.md §80)
**Proposed exclusions (correctness or last-resort, not risk) — exclude, or make overridable too?**
- Architect: device no-fallback (sinkId), program/context rate mismatch, foreign signals (provenance / branded renders /
  continuation handles).
- AD adds: the gate dead-man heartbeat and the hidden-tab stop (they cover the moment the operator can't act), the
  single-instance lock, STOP / ramp-down integrity, the gate's output peak trip (−3 dBFS), policy immutability, and the
  `?audio=live` guard.

**Per-rule risks (AD Q1–Q15):**
- Q1 cap raise-to: stay bounded by SAFE-2's L_max unless SAFE-2 is overridden too; show the watts.
- Q2 ramp: keep a minimum ramp even under override.
- Q3 output device (the most dangerous): an **output whose chain gain einmessen hasn't learned or approved** can be
  arbitrarily loud at the same dBFS (e.g. an interface that bypasses the usual attenuation: tens of dB more, hundreds of
  watts into small speakers). Proposal: unknown or changed output ⇒ its chain gain is **unknown** ⇒ any approved gain for it
  is void, SAFE-2 treats it as "no source", the start is limited to −50 dBFS, and the ladder measures it first (§17).
- Q4 channels: other channels reach engineer-headphone / IEM tracks — a hearing risk to people; name them in the dialog.
- Q5 sweeps/sines: keep the HP and SAFE-2 for them.
- Q6 HP disable: only with a hard ceiling (≤ −50 dBFS).
- Q7 SAFE-2: show L_max and Pe_max in the dialog.
- Q8 chain attestation: the one-click ReaVerb toggle (HZ-1) makes this especially risky.
- Q9/Q10 no ladder / loopback mic: blinds the whole acoustic watchdog while it looks healthy — the dialog must say so.
- Q11 watchdog (a)/(b): the only fast guard when attestation is operator-only.
- Q12 accepting "unexpected speaker".
- Q13 venues (§15.8).
- Q14 combinations: refuse a set that leaves no fast layer on; one assertion per override; show the summed consequence
  — this conflicts with "override all blocks for this session" (owner to weigh).
- Q15 lifetime: dangerous overrides expire per program or after N minutes rather than per page session.
- Low risk: measurement validity, verify plausibility, preview taps (boosts); D-002 cut-only — method or safety? (it affects
  mugge's levels later).

**Friction vs. spoofing (AD H4 vs. the orchestrator's correction):** the OS prompt is generic ("einmessen wants to verify
you"); the AD wants the rule named in the same modal plus a trusted keyboard input before the assertion; the orchestrator
dropped the typed confirmation for speed. Owner to choose: one button + touch (fast), or one key press + touch (the
dialog then can't be "clicked through" by an accidental click).

## 17. Chain data per setup, not in code (DESIGN DRAFT — owner: "einmessen shouldn't even know about that")

Status: **DRAFT** (architect, 2026-12-24), docs only; AD reviews the trust model, AE the ladder-measured gain.
**Defect:** `STRICT_POLICY.chainReferenceSha` and `chainReferenceGainDbByOut` (D-057, §3.1) hard-code the owner's REAPER
fingerprint and gains in code — against D-032 (universal; her rig is only the test profile). Same for
`chainAttestationUrl`. They move into **per-setup data**, keeping SAFE-2's property "only a trusted source".

### 17.1 Output profiles (local, per output)
- Key = the IC-4 **output identity** (`outputKey`: output deviceId + label + channel `out`). Stored in IDB `settings` under
  `output:<outputKey>` — **local to this browser profile, never exported, never imported** (a session from elsewhere
  never brings trust with it).
- Record: `{ outputKey, chainGain: { db, source: 'approved', basis: 'external-snapshot' |
  'measured' | 'manual', approvedAt, assertionId } | null, chainReference: { kind: 'external-snapshot', referenceSha,
  attestationUrl, approvedAt, assertionId } | null }`.
- `chainReference` replaces the code constants for setups that have an external chain check (the owner's REAPER harness is
  one example); setups without one simply have none (operator attestation per start, §3.1).

### 17.2 Trust model (replaces "the code constant is the only trusted source")
- **Trusted = approved by a human, signed, bound, and unchanged (AD §82):** a record counts only if (a) it was approved with
  the same human barrier as overrides (one dialog + WebAuthn platform assertion, §16.1; honest limits H2/H3); (b) **T1:** it
  carries a WebAuthn signature over `{ outputKey, per-out gains, chainReferenceSha, attestation path, cap, version,
  approvedAt }`, verified against the attested platform key at **every load and every arm** — a stored flag means nothing
  (page script can write IDB); (c) its `outputKey` matches; (d) every signed value is exactly the current one.
  **T3:** `outputKey` names only the first hop (e.g. the virtual device into the DAW); the same key can lead to another amp,
  venue or knob position — so where a chain harness exists the record is bound to its `chainReferenceSha`; downstream
  hardware is verifiable only acoustically (T4). **T6:** `version` is in the signed payload; the engine refuses a version
  lower than the highest it has seen for that `outputKey` (signCount is often 0, so an old lower-gain record could be
  replayed). **T7:** the attestation path is same-origin with a fixed relative pattern, never absolute.
- **Unknown or changed output ⇒ unknown gain:** no record, a different `outputKey`, or a voided approval ⇒ SAFE-2 "no
  source": confirmed-power drivers refused (SG-6); everything else starts at **−50 dBFS** and the ladder measures before
  anything louder.
- **Ladder-measured gain — lower-bound cross-check only (AE):** the acoustic route can't give a safe *upper* bound — every
  unbounded loss (off-axis, distance under-estimated, cancellation/nulls, optimistic sensitivity specs, provisional cal
  ±4 dB) makes it **under**-estimate the terminal voltage, the unsafe direction. With maximal efficiency credits (on-axis,
  room gain, spec sensitivity, entered distance) it gives a **lower** bound ("the chain is at least this loud"). Rule: if
  that lower bound **exceeds** the approved `chainGain` → the approved value is wrong → refuse / NO-GO ("re-approve").
  So the trusted value is always operator-approved; the ladder only catches approvals that are too low. **T4 (AD):** every
  session, before a record is used above −35, the ladder's coherent acoustic gain + the confirmed sensitivity gives this
  lower bound; implied > recorded by more than **X = 6 dB with a provisional cal, 3 dB with a verified one** (AE: cal margin 4 / 1 dB +
  e(Z) ≤ 1.35 at Z ≥ 25 + 0.3 dB level attribution, rounded up; efficiency credits are already inside the lower bound) →
  the record is **void for the session** (a false void only fails closed). Since record changes no
  longer pass an AD review, this is the only independent check.
- **Precedence:** as in §3.1 (one trusted value per output); a GO's gain remains a cross-check (higher ⇒ NO-GO).
- **Agents (T8):** they can *use* approved records, never create, change or approve them (static check). Note: the
  playwright-mcp browser has its own IDB, so agent runs above −35 would need the owner to approve inside that profile
  (prompt fatigue, §80 H4/H5) — owner question below.

### 17.3 Migration
- The current code constants become the owner's **approved output-profile records**, created once by her (one dialog +
  Touch ID) from today's values; then the constants are deleted from code. Tests use fixtures (`qeOutputProfile()`), never
  real rig values in code.
- `chainAttestationUrl` moves into `chainReference.attestationUrl`; the harness file stays where it is.
- Until migrated: unchanged behaviour (the frozen §3.1 rule), flagged as known debt.

### 17.4 Owner questions (AD §82)
1. **T2:** confirm the reading "a lower approved gain (or a first approval) is the loosening direction and needs a fresh
   ladder + T4".
2. **T5 value provenance:** tool-computed where possible (from an external chain check); otherwise typed with a shown
   derivation (full-scale voltage, amp gain, path → total) and the resulting L_max in watts per driver in the dialog.
3. **T8 agents above −35:** allow the owner to approve records inside the agent browser profile (an extra Touch ID there),
   or keep agent runs ≤ −35 dBFS?
## 18. Implementation plan for §16 (overrides) and §17 (per-setup chain data, BUG-079)

Status: ready to build after the dress rehearsal is green. Docs only. Owner questions that are still open get a
**conservative default** so nothing is blocked; the default is replaced by the owner's answer when it comes.

### 18.1 Files and interfaces
| Lane | File (new / changed) | Content |
|---|---|---|
| E | `src/contracts/overrides.js` (new) | `OVERRIDE_RULES` registry `{ code: { kind: 'disable' \| 'raise-to', bound?, excludedByDefault } }`, `Override` typedef, `validateOverrideGrant()` |
| E | `src/contracts/output-profile.js` (new) | `OutputProfile` typedef; `signedPayload(record)` canonical bytes `{ outputKey, gainsByOut, chainReferenceSha, attestationPath, cap, version, approvedAt }`; `validateOutputProfile()`; T7 path pattern |
| E | `src/engine/io/webauthn.js` (new) | `register({ platformOnly, uv: 'required', attestation: 'direct' })` + attestation/AAGUID verification; `assert({ challenge })`; `verifySignature(publicKey, payload, sig)` (WebCrypto ES256) |
| E | `src/engine/io/adapter.js` (governor) | `#overrides` private registry; `grantOverride(code, params, assertion)`, `endOverride(code)`, `endAll()`, `activeOverrides()`; only while silent; refused with `?agent=1`; every check consults it and reports `overridden`; `#profiles`: `loadOutputProfile(record)` (verify signature at load and every arm, T1; version ≥ highest seen, T6; outputKey + chainReferenceSha binding, T3), replaces `STRICT_POLICY.chainReference*` / `chainAttestationUrl`; T4 session check after the ladder (X = 6 / 3 dB) |
| E | `src/engine/index.js` | export the above; events `override-granted/-ended`, `allowed-under-override`, `profile-void` |
| D | `src/design/client.js` | attach `overrides` (from the engine) to `DesignResult` |
| U | `src/store/db.js`, `src/store/export-filters.js` | settings keys `output:<outputKey>` (signed record, never exported/imported), `output-version:<outputKey>`; `overrides` into `meta.json` + README line; session export keeps override *history* only |
| U | `src/ui/components/override-*.js`, `src/ui/components/output-profiles.js`, `src/styles` | grant dialog (one button + touch, H4 default), "override all for this session", global indication (frame, strip, banner, title, badges), "Override…" next to each refusal, End controls; safety panel "Output profiles" with approval dialog (T5 derivation + watts) — ux-spec §5.7 |
| Q | `tests/unit/engine/overrides.test.js`, `…/output-profile.test.js`, `tests/e2e/override_flow.py`, static checks in `tests/run.js` | below |

### 18.2 Tasks, order, blockers
| # | Task | Lane | Depends on | Blocked by owner question? → default |
|---|---|---|---|---|
| T0 | **Spike:** WebAuthn platform attestation in Chrome on macOS (direct attestation, AAGUID available?) and whether CDP virtual authenticators can be told apart | E + Q | — | gates the barrier strength; if not feasible → owner is told (§16.1 H2), build continues with UV-only |
| T1 | Contracts `overrides.js`, `output-profile.js` + golden fixtures | E | — | no |
| T2 | `webauthn.js` | E | T0 | §16.5 H4 (button vs key press) affects UI only |
| T3 | Governor override registry + per-rule hooks (disable / raise-to, bounds) | E | T1, T2 | §16.5 exclusions + Q1–Q15 → **default: all proposed exclusions excluded; bounds per AD (cap ≤ SAFE-2 L_max, HP-off ≤ −50, device override ⇒ gain unknown ⇒ ≤ −50); dangerous overrides expire per program (Q15)** |
| T4 | Governor output profiles (T1/T3/T6/T7 checks, unknown ⇒ SG-6 / −50, T4 session check) replacing the code constants behind a flag | E | T1, T2 | §17.4-1 → **default: lower gain = loosening ⇒ fresh ladder + T4**; §17.4-3 → **default: agent runs ≤ −35** |
| T5 | Recording: overrides in all results, meta, logs | E, D, U | T3 | no |
| T6 | UI override dialog + indication + Override… placements | U | T3 | H4 → default one button + touch |
| T7 | UI output-profile approval (derivation + watts) | U | T4 | §17.4-2 → **default: computed from the chain check where possible, else typed with shown derivation** |
| T8 | QE tests + static checks | Q | T3–T7 | no |
| T9 | **Migration at an owner session:** she approves today's values as her output profile (Touch ID); flag on; delete `STRICT_POLICY.chainReference*` / `chainAttestationUrl` from code | E + owner | T4, T7, D-057 reference | owner presence |

**T0 result (desk research, 2026-12-24) — status: UNVERIFIED** (from memory of the research agent; no web access was
available in that run; confirm against the sources before relying on it):
- Chrome's own Touch ID ("Chrome profile") credentials: `packed` **self-attestation** (no x5c), AAGUID
  `adce0002-35bc-c60a-648b-0b25f1f05503` ("Chrome on Mac") — no vendor root, proves no hardware. Google Password Manager
  passkeys: `none`, AAGUID `ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4`. iCloud Keychain via the macOS provider: `none`, AAGUID
  zero or `fbfc3007-154e-4ecc-8c0b-6e020557d7bd`; the `apple` format with an Apple root only for managed devices.
- CDP virtual authenticator: `packed` with a fixed Chromium test batch certificate and test AAGUID
  `01020304-0506-0708-0102-030405060708` (CTAP2); AAGUID/certificate apparently **not** selectable via CDP options;
  `isUserVerified: true` + `automaticPresenceSimulation` passes UV silently.
- **Conclusion:** a default CDP authenticator is distinguishable by AAGUID / test certificate, but real Touch ID offers **no
  hardware-rooted attestation to require**, so the check is a hint against casual automation, **not** a security boundary
  (W3C WebAuthn §6.5, §13.4; matches AD §80 H3). Design consequence: require a platform credential whose AAGUID is a known
  platform value and refuse the Chromium test AAGUID/certificate; state honestly that this stops accidents and default
  automation only.
- Sources to confirm: Chromium `device/fido/mac/make_credential_operation.mm`, `device/fido/mac/util.mm`,
  `device/fido/virtual_fido_device.cc`, `device/fido/virtual_ctap2_device.cc`, `device/fido/enclave/`;
  https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/ ;
  https://github.com/passkeydeveloper/passkey-authenticator-aaguids ; W3C WebAuthn Level 3 §6.5 / §13.4; Apple
  "Supporting passkeys" developer docs.

Build order: T0 → (T1 ∥ T0) → T2 → T3 → T4 → T5 → T6 ∥ T7 → T8 → T9. One worker-engine lane (T1–T5, all in
`src/contracts` + `src/engine`), worker-ui after the APIs (T6/T7, store part of T5), QE alongside.

### 18.4 Kickoff after S2 — ready task list for D-064 (overrides)
§17 (per-setup profiles) follows after D-064; the tasks below are D-064 only. Defaults for open owner questions as in
§18.2. Each task is done when its acceptance tests (in brackets) pass in `tests/run.js unit sim` and the AD has reviewed
the safety-touching ones.

| Order | Who | Task | Acceptance |
|---|---|---|---|
| 1 | QE (web access) | confirm the T0 sources (Chromium `device/fido/mac/*`, `virtual_*device.cc`, CDP WebAuthn domain, AAGUID list) — note in §18 T0 | T0 marked verified / corrected |
| 2 | worker-engine | `src/contracts/overrides.js`: `OVERRIDE_RULES` from the §16.2 inventory incl. `black-box-cap` (BB-1, raise-to ≤ −20 unless the cap is overridden too); `excludedByDefault: true` for the §16.5 proposed exclusions; bounds per §18.2 defaults; `validateOverrideGrant` + golden | contracts unit tests; every refusal code in the engine maps to a rule or an explicit "not overridable" entry (static) |
| 3 | worker-engine | `src/engine/io/webauthn.js`: register (platform, UV required, attestation direct), refuse the Chromium test AAGUID/cert, assert with a challenge `{ rule, nonce }`, verify ES256 | register refuses a CDP-default credential (unit with a fixture); assertion with a wrong rule/nonce refused |
| 4 | worker-engine | governor `#overrides` + `grantOverride/endOverride/endAll/activeOverrides`; only while silent; `?agent=1` refuses; every check consults it and reports `overridden`; Q15 expiry per program for dangerous rules; events `override-granted/-ended`, `allowed-under-override` | §18.3 override list (forged/stale assertion, while playing, agent session, bounds, expiry, End always works) |
| 5 | worker-engine + worker-design | recording: `overrides` in measurement `analysis`, ladder results, live/preview runs; `DesignResult.overrides` | each result type carries the active overrides (unit) |
| 6 | worker-ui | store: `overrides` + README line in `meta.json` / export; session export keeps history only | export/meta unit tests; import never restores an active override |
| 7 | worker-ui | UI per ux-spec §5.7: "Override…" next to each refusal (only while silent), the one-dialog + touch grant, "override all for this session", the global indication (frame, strip, banner, title, badges), End controls | e2e in sim with a stubbed authenticator: grant → indication visible → End → gone; no Override… while playing |
| 8 | QE | static checks (no other write path to the registry; no grant without assertion; agent flag in every harness URL) + e2e | `tests/run.js static`, e2e green |

### 18.3 Test list (minimum)
- Overrides: grant refused without/with stale/foreign assertion; refused while playing; refused with `?agent=1`; no write
  path besides `grantOverride` (static); each rule's `disable`/`raise-to` honoured within its bound; excluded rules can't
  be granted; override ends on reload/session/device/close; "override all" grants all overridable only; Q15 expiry per
  program; every result/meta/log carries `overrides`; End always works, also while playing.
- Profiles: unsigned/edited/foreign-outputKey/lower-version record ⇒ void; signature re-verified at every arm; unknown
  output ⇒ confirmed-power driver refused, others start ≤ −50; T4: implied lower bound > record + X ⇒ void for the session;
  GO gain > record ⇒ NO-GO; attestation path absolute ⇒ refused; agents can't create/approve (static); the code constants
  are gone after T9 (static).

## 19. BUG-079: neutralising the contract goldens (plan for worker-engine + owners of the dependents)

Goal: `src/contracts/golden/*` and `make-golden.mjs` carry **no rig values** (CLAUDE.md, D-032): no owner crossover/HP,
no owner roll-off model, no owner speaker names, no real device labels, no real mic-cal header numbers. The actual values to
remove are listed only in the QE's private deny-list under `tests/fixtures/private/` (git-ignored), never in a spec.
The goldens are **shape fixtures** (A19/A21): their values are arbitrary but must be valid and identical in JS and Python.
The owner's data stays only where it is test-profile data: the A8 reproduction (generated, uncommitted) and
`tests/fixtures/private/` (git-ignored).

### 19.1 Per file (worker-engine, `src/contracts/golden/` + `make-golden.mjs`)
| File | Rig values today | Neutral replacement |
|---|---|---|
| `topology-owner.json` | the owner's 2.1: her crossover and sub-HP frequencies and her speaker group names | **rename → `topology-example.json`**: a generic 2.1 with the *same structure and ids* (inputs `in-L/in-R`, drivers `drv-1/2/3`, one crossover edge + one protect-hp edge, shared sub): crossover **120 Hz**, sub HP **30 Hz**, names "Left", "Right", "Sub", `protectionHpHz` only where the shape needs it |
| `design-params-dj/-dj-lowlatency/-live.json` | `fcHz` 200 / 22, `rolloffTopHz` 38 (+ fitLo 27), `bandsHz.main/sub`, `channels` L/R/Sub, `name` "EA" | mirror the rig-free presets (§4.2): no crossover/HP freqs, no roll-off model values, `bandsHz: {}`; `params.topology` = the example topology; `name` "example-dj" etc. |
| `design-result.json` | owner edges in its `params`; curves possibly from owner data | regenerate from a **sim run** on the example topology (sim room, fixed seed); keep only the shape |
| `predict-result-position.json`, `verify-comparison.json` | `fcHz` 200 in edges / timing | regenerate from the example topology |
| `session.json`, `measurement-einmessen.json` | `outputLabel` = the owner's virtual-device label (with "(sim)") | `'Sim output (16 ch)'` (metadata only; check no test compares it with the sim adapter's label) |
| `mic-cal.json`, `a21-cal-golden.json` (+ `tests/py/unit/make_cal_golden.py`, worker-design) | header with the owner's mic sensitivity and gain (serial already zeroed), key named after her mic model | header `Sens Factor =-2.000dB, AGain =20dB, SERNO: 0000000`, key **`synthetic-mic`**; regenerate the JS and Python sides together |
| `make-golden.mjs` | the above literals | the neutral literals; one source for all goldens |

### 19.2 Dependents to update (same package, by their owners)
- worker-engine: `tests/unit/engine/{topology,preview,playing-event,cal}.test.js` → `topology-example.json`, `synthetic-mic`.
- worker-design (in flight, lane/design): the A8 seat topology moves to the **committed** regression fixture
  `tests/fixtures/rew-reference-topology.json` (neutral name, plus worker-design's guard); `test_design_topology.py`'s A8
  gate reads it (A8 still needs the uncommitted REW data and skips without it); its non-A8 tests use the example topology.
  `make_cal_golden.py` → `synthetic-mic`.
- QE: `tests/sim/preview-qe.test.js`, `tests/browser/preview_equiv.html` → `topology-example.json`.

### 19.3 What stays bit-exact
- **A8 (EA / EA0 vs rew-api):** unchanged numbers — it runs on the owner's seat data and `rew-reference-topology.json`,
  exactly the values the old golden had (moved, not changed).
- **A19 / A21 cross-language checks:** JS and Python validate/compute the **same regenerated** goldens → still equal; the
  values change once.
- Everything else asserting golden *values* (not shapes) gets the new values in the same commit; a grep of `src/contracts/golden/` against the QE's private deny-list (`tests/fixtures/private/`) must come back empty
  (a static check, QE).

### 19.4 Device names out of product code (BUG-079 scope extension) — **OWNER QUESTION, not built**
Status: needs an owner decision (D-058: any mechanism that widens output devices "needs its own owner decision"); until she
answers nothing changes — the current label patterns stay in `safety-policy.js`. Design below incl. the AD's conditions
(challenges.md §107).
Found in code (team lead): the strict policy's output-label pattern and the mic deny pattern name the owner's virtual
device; the sim's and the mock adapter's default labels name it and her interface. Target:
- **Shipped policy has no device names.** `STRICT_POLICY.outputLabelPatterns = []` and the mic deny list carries only the
  generic rule "the mic is not one of the allowed output devices" (catches the loopback of the test rig). **With no
  machine profile present, no output device is allowed at all** — strictly safer than today, never weaker.
- **Per-machine device profile, owner-only:** `local/device-profile.json` (git-ignored, under `local/`, which agents never
  create or edit — D-011/D-014 rule) = `{ outputLabelPatterns, expectedChannelCount, micDenyLabelPatterns }`. The engine
  fetches it at startup from the fixed relative path (no-store); it can **only add allowed output devices** on top of an
  empty list, never change cap, channels, signal types or any other part of the policy. Malformed → ignored (no device).
  **Approved hash, not in code:** the owner writes `local/device-profile.sha256` next to the profile (both owner-only);
  the agent live preflight requires both files present and `sha256(profile) === approved`, else NO-GO (AD DP-4) — the hash
  is neither in product code nor in agent-writable test config.
- **DP-1 (high):** an output of a *profile-added* device without an approved per-output chain-gain record (§17) stays at
  **≤ −50 dBFS** (BB-1's −35 isn't enough: an amp interface direct at −35 can still overload small speakers).
- **DP-2:** a malformed profile → the engine fails closed (empty allow-list, never partial parsing).
- **DP-3:** the mic rule keeps a **product-level generic loopback/virtual-device deny** (driver-class knowledge, not her
  devices) + the profile's additions + WD-2 — "mic ≠ allowed outputs" alone would let other virtual devices through.
- **DP-5:** label **and** channel count must both match; both are owner-authored.
- **Relation to D-058** ("no file changes the strict policy"): this is a narrow, orchestrator-recorded exception — the file
  can only lift "no device" to the listed devices, and the device list today is code that agents could edit just the same;
  §17's signed per-output profiles replace the file later (then without any file). [Orchestrator to record.]
- **Sim and mock:** neutral labels ("Sim output (16 ch)", "Mock interface", "Mock loopback"); the sim policy used in tests
  allows the sim's own label via a test fixture, never via the shipped policy. The rig values move to the QE's private
  deny-list (§19.1).
- **UI:** with no allowed device: "No output device is enabled for einmessen on this machine (machine profile missing).";
  never a fallback to any device.
- **What counts as rig data (ruling 2026-12-25):** *her units and her choices* — device labels, the mic serial and her mic's
  sensitivity/gain values, speaker/group names, her crossover/HP/protection/roll-off values, amp/DAC models. A **product
  or format name used generically** (e.g. "REW/miniDSP cal-file format", "a USB measurement mic such as …" as an example)
  is not rig data; it becomes rig data the moment it is a *default that assumes her equipment* (a default mic gain, a
  default device label).
- **Remaining instances (QE sweep 2026-12-25, values in the private deny-list), by owner:**
  - worker-engine: `io/safety-policy.js` (output-label rule → §19.4 profile), `io/sim.js` (default labels → neutral),
    `cal.js` (mic-model-specific defaults/texts → generic, format names may stay);
  - worker-ui: `services/mock-adapter.js` (labels → neutral), `state/splverify.js` (mic-model text → generic),
    `store/export-filters.js` (the special-cased legacy group name → a generic rule: legacy lowercase group values are
    title-cased, no named group);
  - worker-design: `einmessen_design/spectra.py` (mic-model mention → generic);
  - docs: `engine-spec.md`, `design-spec.md` (AE), `challenges.md` (AD) — neutralise or move values to the deny-list;
    `architecture.md` is clean (ab45a40).
- Tests: no profile → every output refused; profile with a pattern → only matching devices; profile with any non-device
  field → ignored whole; the shipped `safety-policy.js` / `sim.js` / `mock-adapter.js` contain no deny-listed value
  (static, against the private deny-list).

## 10. Open questions
All interface questions are resolved (AE ruling 2026-12-22, UX review, AD challenge). Remaining items need no architecture
change:
1. ~~AE: align engine-spec~~ → done (engine-spec v1.2).
2. **AE, after D3:** reference PreRinging values for FIR_EA_*/FIR_EA0_*; A9 full-band result for EA/EA0.
3. ~~Owner: D-013~~ → parked with all mugge topics (D-029).
4. **AE (method, non-blocking; AE reviewing the AD measurement, stays "after" for now per A8):** the design applies cal *after* the IR window (as design_fir → bit-exact A8). The AD measured
   that cal-*before*-window differs by up to 0.075 dB smoothed (0.29 dB / 1.5° per bin) in the sub roll-off region, and
   called cal-before physically more correct. The location (design `spectra.py`) is fixed either way; only the order
   inside `spectra.py` would change. If the AE switches the order, A8 is split per AD V-1 (golden from design_fir with
   pre-calibrated IRs and CAL_INV = 1 at the tight tolerance; deviation vs the in-use FIR_EA WAVs with its own AE tolerance).
5. `flake.nix` (Q1) deferred until files can be git-tracked (D-008); until then the rew-api dev shell. When created: pin
   python312 (= Pyodide 0.27); T0 parses `src/design/` against the 3.12 grammar meanwhile.

# einmessen — UX specification

Owner: UX Specialist (advisory). Implemented by worker-ui (`src/ui/`, `index.html`, `src/styles/`).
Status: v1.10, 2026-12-22 (AD challenge X-1…X-12 incorporated, docs/challenges.md §3; AE answers incorporated, engine-spec §5; presets dj/dj-lowlatency/live per design-spec v1.1). Questions go to the UX Specialist; changes to this file go through the UX Specialist.

Owner requirement (verbatim): *"Make sure the UI looks slick, is usable and easy to understand, tooltips everywhere, good
flows, good information density suitable for engineers."*

Sources: `README.md`, `docs/project/decisions.md` (D-001…D-010), `../rew-api/design/METHOD.md` (§ numbers below refer to it),
`spike/README.md`, mugge web UI (`../mugge/src/web-ui/static/style.css`) for visual kinship.

Numeric thresholds and method details were confirmed by the audio engineer (v1.2, `docs/engine-spec.md` §5). The UI keeps them
in one config object rather than scattered literals; where the engine computes a value (grades, SNR, pre-ringing), the UI
displays the engine's value and never recomputes it.

---

## 0. Principles

1. **Safety beats speed.** Nothing produces sound without an explicit, labelled action that says what will play, where, how
   loud and for how long. STOP is always visible and always works (Esc).
2. **One screen, no hunting.** Each step fits on a 1440×900 laptop screen without page scrolling. Panels scroll internally
   if they have to.
3. **Fast path by default, depth on demand.** Defaults reproduce the METHOD.md pipeline. Every advanced parameter is
   one click away (a "Details" disclosure), never in the way.
4. **Every number explains itself.** Hover or focus on any value shows what it is, its unit, how it was computed and, where
   it matters, why. (§3)
5. **Status is never colour-only.** Colour + glyph + text, always.
6. **Nothing is lost.** Autosave to IndexedDB after every measurement and every parameter change. Reloading the page
   returns to the exact state (except that output is always stopped).
7. **Results are traceable.** Every plot and metric shows which measurements and parameters it came from, and becomes
   visibly *stale* when they change.

### 0.1 Scope priorities (AD X-1)

worker-ui builds **P0 first, completely and correctly**, before any P1. P2 isn't built in US-002.
P0 = needed for a US-002 acceptance criterion or for safety. P1 = if time allows. P2 = later.

| Feature (section) | Prio |
|---|---|
| Shell: top bar, step nav with badges, status bar, landing/sessions (§1.1, §1.2) | P0 |
| All safety UX: STOP/Esc/Space, output band, level control with cap, before-any-sound checklist, start-button rules, fixed durations, hidden-tab stop, device-loss stop (§5) | P0 |
| Setup: devices, channel map (≤ 4 channels; roles L/R/Sub), cal file + orientation, level check, identify, room noise (§1.4) | P0 |
| Measure: position list with MLP ★ and grades, guidance card text, live input meter, segmented progress, result card Keep/Redo/Discard (§1.5) | P0 |
| Measure: top-down schematic with the suggested pattern (static) | P1 |
| Measure: start delay, auto-keep countdown, quality-matrix toggle | P1 |
| Analyze: magnitude with smoothing, phase, group delay, SNR, IR/ETC, positions/average overlays, shared cursor + hover readout, presets, wheel/box zoom, double-click reset (§1.6, §4) | P0 |
| Analyze: markers A–D, position-spread readout, normalise, SPL unit | P1 |
| Design: variant cards with latency, pre-ringing, max cut, max gain/cut-only, fit; target preset + numeric parameter form; predicted response; compare two variants (§1.7) | P0 |
| Design: modified-from-default dots, sub alignment scan plot, correction-filter / GD / filter-IR panels | P1 |
| Design: draggable target/range/crossover handles, undo/redo | P1 (numeric fields are P0) |
| Export: filter zip, metadata preview, session file export/import (§1.8) | P0 |
| Tooltips on every control/term/number + glossary overlay (§3) | P0 |
| Empty and error states (§6.1, §6.2) | P0 |
| Keyboard: Esc, Space-stop, 1–5, `?` | P0 |
| Keyboard: the rest of §6.3 | P1 |
| Layout ≥ 1280 and 1024 (§6.4) | P0 |
| Tablet 768–1023, touch | P1 |
| Phone < 768, `dim`/`daylight` themes, plot PNG/CSV export, speaker drag on the schematic, C role | P2 (C role: P1 if the design supports it) |
| Live TF (§1.5), roles Sub 2/Fill/Delay, > 4 channels, log sweep, Send to mugge | P2 (US-007 / later) |

---

## 1. Information architecture and flows

### 1.1 App shell

```
┌ Top bar (44px) ─────────────────────────────────────────────────────────────────────────────────┐
│ ◉ einmessen  Venue ▾ │ 1 Setup ✓ │ 2 Measure 5/7 │ 3 Analyze │ 4 Design ↻ │ 5 Export │  [Output panel] [■ STOP] │
├──────────────┬──────────────────────────────────────────────────────────────┬────────────────────┤
│ Left rail    │ Main area (plots, guidance)                                  │ Inspector          │
│ 248px        │ flexible                                                     │ 320px              │
│ channels,    │                                                              │ parameters,        │
│ positions,   │                                                              │ metrics,           │
│ trace toggles│                                                              │ key/value rows     │
├──────────────┴──────────────────────────────────────────────────────────────┴────────────────────┤
│ Status bar (24px): ● 48000 Hz · Out: {output device} (3/8) · In: {mic} · Cal ✓ · Drift 8.07 ppm · DSP ready · Saved 12:41 │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Step nav** (tabs in the top bar): numbered 1–5, each with a status badge:
  `✓` complete, `n/m` progress, `↻` stale (inputs changed since last compute), `!` warning, `✕` blocking error, none = not started.
  Steps are never locked. Going to a step whose inputs are missing shows its empty state (§6.1) with a button to the step
  that provides them.
- **Venue ▾**: session menu (rename, new session, open recent, duplicate, export/import session file, delete with confirm).
- **Output panel** (top bar, right): always shows the global output state (§5). **STOP** sits to its right, always enabled.
- **Status bar**: system facts, each with a tooltip. Click on an item jumps to where it is configured.
- **Left rail / inspector** content depends on the step. Both collapse (`[` and `]` keys, chevron buttons); state remembered.

### 1.2 Landing (no session open)

Centered card, max width 560px:
- **New venue session**: name field (default `Venue 2026-12-22`), Create.
- **Continue**: the last session, with name, date, "7 positions · 3 channels · 2 variants".
- Recent sessions list (max 8), each openable; "Import session file…".
- Footer line: "Runs entirely in your browser. Nothing is uploaded." (tooltip: "Audio, measurements and filters stay in this
  browser's storage (IndexedDB) unless you export them.")

### 1.3 Primary path vs deep dive

**Primary path ("venue under time pressure")** — target: first usable filter set in ≤ 15 minutes for 3 channels and 7 positions (a UX goal, not a test criterion).

1. Setup: pick devices → speakers (pick a layout template, e.g. 2.1, then adjust) → load cal file → safety checklist → room noise
   (5 s silent) → level check per channel → "Ready to measure".
2. Measure: guided positions, one explicit Start per position, auto-keep good runs, auto-advance guidance.
3. Analyze: skip it if you like; it opens with spatial average + quality matrix, so a glance is enough.
4. Design: defaults computed automatically as soon as ≥ 3 positions exist **and no output is active** (queued otherwise,
   §5.3); three variant cards (DJ / DJ low latency / Live) ready.
5. Export: "Download all variants (.zip)".

A **Guide strip** (one line, 32px, below the top bar, dismissible per session) shows the single next action on the primary
path: e.g. `Next: place the mic at P3 (20 cm left of head) and press Measure P3`, with a button that performs focus/navigation
(never playback — the user still presses the actual Start).

**Deep dive**: same views, with "Details" disclosures opened, per-position plots, phase/group delay/IR panels, parameter
editing, variant comparison. Disclosure state is remembered per session. There is no separate "expert mode" toggle.

### 1.4 Step 1 — Setup

Main area is a vertical checklist of five sections. Each section header has a status chip (`✓ ok` / `! check` / `✕ needed` /
`— not started`) and collapses to one summary line when complete. Inspector: "System facts" (sample rate, base latency,
output channel count, input track settings), each with tooltip.

**1. Audio devices**
- Button `Allow microphone access` (only if permission not granted; explains: "Needed to list devices by name and to record.").
- `Output device` select, `Input device` select (mic), `Input channel` (1/2; default 1, tooltip: "Some USB mics report 2 channels; the signal is usually on channel 1.").
- `Open audio` creates the AudioContext. Result row: `48000 Hz ✓ · 16 output channels · base latency 21.3 ms`.
- Blocking checks (shown as red rows with a fix hint, never as alerts): sample rate not 44 100 / 48 000 / 96 000 Hz, or
  different from the rate this session's measurements were made at (D-035: one rate per session); output channels < mapped channels;
  mic track reports echoCancellation/noiseSuppression/autoGainControl ≠ false.

**2. Channel map** — a table, one row per output channel of the device (show 1–8 by default, "Show all 16"). **v1: at most 4 channels enabled** (one Hadamard-4 run per position).

| Column | Content |
|---|---|
| On | checkbox: channel is part of this venue |
| Ch | output channel number (mono) |
| Name | editable text, default from role (`L`, `R`, `Sub`) |
| Role | select, v1: L, R, Sub (P0), C (P1, a main channel, only if the design supports it). Sub 2, Fill, Delay are P2 (need delay alignment to the mains, which the design doesn't do yet). Role decides colour (§2.3), assessment band and correction range defaults (§5 of METHOD) |
| Group | free text (e.g. `Mains`, `Sub`); groups the export files and the level relation; suggested from the role, editable |
| Chain gain | optional number, dB, e.g. `−27`: the fixed gain after the browser during measurement. Metadata only; it documents the level relation between groups |
| Identify | button `▶ 1 s` plays 1 s pink noise on this channel at the current level. Disabled until the safety checklist is done |

Below the table: `3 channels enabled → 1 run per position (all channels at once)`. A 5th checkbox is disabled with the tip "v1 measures up to 4 channels at once, so their relative timing is exact. More channels need a larger Hadamard pattern (later)."

**3. Microphone & calibration**
- `Load calibration file…` (drag-and-drop too). Shows: file name, sensitivity line if present (`Sens Factor = −1.37 dB`),
  a 120px-high mini plot of the curve (20 Hz–20 kHz, ±5 dB), point count.
- `Orientation`: 0° (on-axis, pointing at the speakers) / 90° (pointing up). Must match the cal file; tooltip.
- No file: yellow `! No calibration — highs will be off by the mic's own response` and the session carries `uncalibrated`
  into every plot title and the export metadata.

**4. Safety & level** (§5 has the details)
- Safety checklist (once per session, §5.2), hard cap display, global level control, per-channel trims.
- Level check: per channel `▶ Level check` (continuous pink noise, auto-stops after 30 s), live mic meter with target zone.

**5. Room noise**
- `Record room noise (5 s, silent)` — no output; records the mic only. Result: `Room noise −79.0 dBFS RMS (A: …)`, and a small
  spectrum (1/3 oct) used later as the noise reference in SNR displays. Re-run any time; timestamped.

Footer: primary button `Ready to measure →` (enabled when sections 1–4 are ✓; 3 and 5 can be skipped with a warning).

### 1.5 Step 2 — Measure

Layout: left rail = **position list**; main = **guidance + run panel**; inspector = **run parameters + last-run quality**.

**Position list** (left rail). One row per position:
```
★ P1  MLP          ● ● ●   12:31
  P2  cluster +10 cm L  ● ● ◐  12:33
  P3  cluster +10 cm R  — — —
```
- Dots = per-channel quality grade in channel order (filled ● good, half ◐ usable, ring ○ poor; colour + glyph, §2.4).
- ★ marks the head position (MLP). Exactly one. A `◎` tag marks **cluster** membership (user tag per position, pre-set from
  the position pattern; MLP is always in the cluster). Right-click/`⋯` menu: rename, set as MLP, toggle cluster, re-measure, exclude from average
  (row greyed, struck), delete (confirm).
- `+ Add position` at the bottom. Multi-select with Shift/Ctrl for batch exclude.
- Above the list: a **quality matrix** toggle that turns the list into a positions × channels grid of SNR numbers.

**Guidance card** (main, top):
- Big heading: `Next: P3 — 10 cm right of head, ear height`.
- A top-down schematic (240×240px) of the listening area: head at center, suggested pattern of points (MLP; 4-point cluster at
  ±10 cm; wide ring at ~40–50 cm), done points filled, next point pulsing ring, excluded points struck. Speakers drawn as
  channel-coloured triangles if the user has placed them (P2: dragging speakers on the schematic).
- Constant reminder line: `Mic: same orientation as P1 (0°), ear height, nothing within 50 cm.`
- Pattern selector (Details): `Head cluster + wide (7)` (default), `Wide only (5)`, `Custom`. Default order: P1 MLP, P2–P5 the
  cluster at 10 cm left / right / front / back, P6–P7 wide points at 40–50 cm (up to 4 wide). All in the ear-height plane (no
  height offsets: they barely change the bass modes and only add HF comb variation), same mic orientation throughout.
- Rationale tooltip on the pattern: METHOD §2 and §12.

**Run panel** (main, below guidance):
- Live input meter (horizontal, full width, 28px): RMS bar + peak hold tick + numeric `−42.3 dBFS RMS / −30.1 peak`; markers for
  room noise and the clip threshold (−1 dBFS); target zone shaded (RMS ≥ room noise + 25 dB, peak ≤ −12 dBFS: the pink crest of ~13 dB plus the 3-channel sum). Tooltip:
  "A rough guide. The real verdict is the Q10 grade after the run." If calibrated,
  second numeric `≈ 74 dB SPL` with tooltip on the assumption.
- **Primary button** (explicit start, §5.3): `▶ Measure P3 · L R Sub · −40 dBFS · 33 s`.
  Secondary: `Start delay` select 0 / 3 / 5 / 10 s (lets the user step away from the mic; the countdown is cancellable with Esc).
- **Progress** while running: segmented bar, one cell per segment (blocks × 4 segments); cells fill as captured; the current one
  shows a sweep animation. Above it: `Block 2/3 · segment 3/4 · 00:14 left`. Next to it the live mic meter keeps running, and
  a per-segment flag appears if a segment clips or is unusually loud (`! noise event in block 2 seg 1`).
- After the run (≈ 1 s analysis): **result card** with the quality summary:
  - Per channel row: colour chip, name, grade, `Q10 30–250 Hz: 38 dB` (its correction band), lag spread, arrival `+12.41 ms`.
  - Run row: drift `8.07 ppm`, residual `0.1 ppm`, clipping `none`, noise events `0`.
  - Buttons: `Keep` (default focus), `Redo`, `Discard`. Good runs are kept automatically after 3 s (cancellable,
    visible countdown on the Keep button); usable/poor runs wait for a decision. Redo never auto-starts — it goes back
    to the armed state with the Start button.
  - Poor runs give the likely cause in one line: "Sub SNR low below 40 Hz → raise level or add blocks" / "Clipping → lower level
    by 6 dB" / "No arrival on R → check routing/amp".

**Inspector (Measure):** run parameters — channels in this run (checkboxes, max 4 per run), blocks (1–10, default 3) with
resulting duration, period length (65536, read-only, Details), stimulus `Periodic pink noise (multi-noise + Hadamard)`;
`Log sweep` greyed out with tooltip "Planned; not available yet". Below: the last run's raw numbers (all metrics, monospace).

**Live view — P2, US-007, not built in v1** (toggle in the Measure header, `Live TF`): continuous multi-noise, a magnitude plot with coherence fade and
an SNR band updated every block (10.9 s at 3 channels). It's output, so the same start
rules apply. Auto-stops after 120 s; "+60 s" button extends. Not used for the design; `Snapshot` saves it as a position.

### 1.6 Step 3 — Analyze

Layout: left rail = **what to show**; main = **plot stack**; inspector = **readout & metrics** for the cursor and selection.

Left rail:
- **Channels**: one row per channel, colour swatch, name, visibility checkbox, solo button (`S`).
- **Positions**: checkbox list with ★ MLP; quick buttons `All` `None` `MLP` `Cluster` `Wide`; excluded positions shown greyed.
- **Traces**: `Individual positions` (thin), `Spatial average` (bold, default on), `Weighted average (head)` (if weighting set
  in Design), `Room noise` (dashed grey, on SNR panel only).
- **Smoothing**: segmented control `None` `1/48` `1/24` `1/12` `1/6` `1/3` `Var` (default `Var` = METHOD §4 variable
  smoothing). Applies to magnitude; phase/group delay use complex smoothing (tooltip).
- **Level**: `dB (relative)` / `dB SPL` (only if calibrated) and `Normalise at` (off / 1 kHz / band average).

Main plot stack — panels share one frequency axis and one cursor (§4). Panel selector chips at the top:
`Magnitude` (always), `Phase`, `Group delay`, `SNR`, and a separate tab `Impulse / ETC` (time axis). Default stack:
Magnitude (60 % height) + SNR (20 %); adding Phase or Group delay splits the remaining height. Max 4 panels.

Inspector (Analyze):
- **Cursor readout** (mirrors the hover box, sticky): frequency, then one row per visible trace with value and SNR.
- **Markers** (pinned with `M` or click): up to 4, with Δ dB / Δ f between two markers.
- **Per-channel summary**: arrival time and relative delay re the reference channel (`Sub +0.424 ms re L`), polarity guess,
  band SNR (LF/MF/HF), level in assessment band.
- **Position spread**: at the cursor frequency, min/max/σ across included positions per channel (engineers use this to see
  where an average fits nowhere — METHOD §12).

### 1.7 Step 4 — Design

Layout: left rail = **variants**; main = **target editor + predicted response** (+ optional filter/IR panels); inspector =
**parameters** for the selected variant.

**Variants (left rail)**: cards, one per variant. Default three, from the presets (design-spec v1.1): `dj`, `dj-lowlatency`, `live`.
```
┌ DJ ─ linear phase + LF phase correction ──────┐
│ Latency  Mains 500.0 · Sub 500.0 ms           │
│ Pre-ring −21 dB · 180 ms   Max gain −0.04 ✓   │
│ Max cut  −14.2 dB @ 47 Hz  Fit ±1.5 dB        │
└───────────────────────────────────────────────┘
┌ DJ low latency ─ linear-phase crossover, 50 ms┐
│ Latency  Mains 50.0 · Sub 50.0 ms             │
│ ...                                           │
└───────────────────────────────────────────────┘
┌ Live ─ minimum phase ─────────────────────────┐
│ Latency  Mains 1.0 · Sub 0.2 ms  ✓ ≤ 10 ms    │
│ ...                                           │
└───────────────────────────────────────────────┘
+ New variant   ⧉ Duplicate   Compare ▾
```
- **Latency is shown per filter** (per output file/group), because in `live` the mains can carry the sub-alignment delay
  (up to +10 ms). The card shows each filter's latency; the budget check uses the largest. The tooltip explains which part is
  pre-delay and which is alignment delay.
- Only the `live` preset may be labelled "minimum phase". `dj-lowlatency` is labelled "DJ low latency — linear-phase crossover, 50 ms" (it has
  crossover pre-ringing). Labels come from the presets, never from the UI.
- Numbers and group names in the sketch are illustrative (groups come from Setup). `Pre-ring` on the card = `preEnergy30msDb · onsetMs` (worst channel of the variant); an onset with |value| < 2 ms is shown
  as `none (< 2 ms)` (the metric's resolution: a pure delay reads about −1.3 ms because of the Hilbert tail);
  the tooltip lists all four pre-ringing metrics per channel (§3.3).
- Click selects; Shift+click adds a second for **Compare** (overlays both predicted responses, second one dashed, and puts
  the metric cards side by side with differences highlighted).
- Template on `+ New variant`: one per preset (`DJ`, `DJ low latency`, `Live`, labels from presets.json) plus `Custom`.
- Cut-only status on each card: `Max gain −0.04 dB ✓ cut only`. If it were ever > 0 dB: red `✕ boost +0.3 dB @ 12 kHz — export
  blocked` (D-002). The export of that variant is disabled.
- Latency over budget shows `! 12 ms > 10 ms budget` (budget per filter, from the preset: `live` ≤ 10 ms; editable in Details).
- Warning `fir-truncation-large` (from the design: the FIR deviates > 0.3 dB or > 2° from the ideal, design-spec F-45), on the card and in *Filter*:
  `! Filter is truncated — increase latency (pre-delay) or disable phase correction.` The value line names the worst deviation
  and its frequency.
- Warning `alignment-at-range-limit` (from the design), on the card and in *Sub*: `! Sub/mains offset is bigger than the live
  latency budget — move the sub or use another preset.` The chosen delay is shown as clamped at the limit.

**Main area**:
1. **Target editor** (magnitude plot with the spatial average per channel, the target curve, and the corrected prediction):
   - Target curve as a white dashed line with draggable handles: tilt corner (200 Hz), tilt slope, shelf gain, shelf low corner
     (40 Hz) and high corner (120 Hz). Dragging snaps to 0.5 dB / 1/24 octave (Alt for free). Numeric fields mirror every handle.
   - Presets select: `Harman-style +5 dB (A)` (default), `Harman-style +8 dB (B, loudness)`, `Flat`, `Custom`.
   - **Target level**: horizontal line labelled `Target level −62.3 dB (auto: 10th pct, dips excluded)`. Toggle Auto/Manual;
     manual makes it draggable. Points excluded as dips are drawn as small grey ticks on the frequency axis (Details).
   - **Correction ranges** per channel as translucent bands on the x axis in the channel colour (sub 30–250 Hz, mains
     150 Hz–12 kHz), edges draggable. Outside: hatched "held" region.
   - **Crossover** marker: vertical line at 200 Hz with `L-R4 200 Hz` label, draggable; **Sub HP** marker `L-R8 22 Hz`.
2. **Prediction panel** (default visible below): predicted response per position (thin) and average (bold) for the summed
   system (L+Sub, R+Sub, combined), measured average before correction (thin, 40 % opacity) and target. A ±dB deviation band
   (shaded, 1/6-oct) around the target. Toggle `Per channel / Summed`.
3. Optional panels (chips): `Correction filter` (magnitude of C, cut only, 0 dB line emphasised), `Group delay before/after`,
   `Filter IR` (time axis with pre-ringing region shaded, see §4.5), `Sub alignment scan` (loss in dB vs delay −10…+20 ms,
   both polarities as two traces, chosen point marked).

**Inspector (Design)**, grouped, each group collapsible, every field with tooltip and a "modified from default" dot that
resets on click:
- *Target*: preset, tilt (dB/oct, corner Hz), shelf (dB, corners Hz), target level (auto/manual, percentile, dip rule).
- *Averaging*: positions included (link to Analyze); **Bass from head cluster** on/off (default off in the presets, so EA stays
  reproducible) and its blend frequency (default 150 Hz; 1-octave raised-cosine crossfade in log f, 106–212 Hz, power domain).
  Cluster set = MLP + cluster positions at equal weight; broad set = all positions at equal weight. Per-position weights only
  under Advanced. If ≥ 3 cluster positions incl. MLP exist and it's off, show a hint `Head cluster available — use it for the
  bass?`; with < 3 the switch is disabled with the reason.
- *Smoothing*: variable (1/24 below 150 Hz → 1/6 at 600 Hz → 1/3 from 2 kHz), editable breakpoints in Details.
- *Correction*: ranges per channel, correction smoothing (9-point boxcar ≈ 1/11 oct), optional cut floor.
- *Crossover*: type (L-R4), frequency, phase (zero = linear phase after pre-delay, with pre-ringing / minimum = no pre-ringing,
  phase rotation at the crossover). `crossover.phase` in the design.
- *Sub*: HP (L-R8 22 Hz), delay and polarity: `auto (scan)` → result `inverted, +0.92 ms`, manual override.
- *LF phase correction*: on/off, roll-off model source (this session / another session file), continuation slope (40 dB/oct),
  fade band (38–41 Hz).
- *Filter*: pre-delay PRE (= latency), post window, fades, length → taps (read-only).
- *Metrics* (read-only block, monospace, all with tooltips): latency, pre-ringing (all four numbers, see `metric.pre-ringing`), max cut, max gain,
  fit error band, GD 32–50 Hz after correction, sub delay/polarity, summation loss (mean / worst), make-up gain proposal.

Recompute: parameter edits recompute the selected variant automatically (debounced 300 ms). While computing, the affected
plots show a thin progress line on top and keep the old traces at 50 % opacity; metrics show `…`. Ctrl+Z / Ctrl+Shift+Z undo
and redo parameter changes (per session, 50 steps).

### 1.8 Step 5 — Export

Single panel, two columns.
- Left: variant checklist (only cut-only-valid variants enabled), per variant: files that will be written, e.g.
  `FIR_DJ_Mains.wav (2 ch: L, R, 57 600 taps)`, `FIR_DJ_Sub.wav (mono)`, `meta.json`, `README.txt`, in
  `einmessen_<session>_DJ.zip`. File names are `FIR_<variant>_<group>.wav` with the groups from Setup (architecture §6).
  Layout option: `One file per group` (default) / `One mono file per driver`.
- Format line (read-only): `WAV · {session rate} kHz · 32-bit float` with the note `Your playback system must run at {rate} kHz.`
- **Metadata preview** (right, monospace, collapsible JSON-like key list): latency (pre-delay), sub delay/polarity, make-up gain
  proposal per group, measurement chain gains, cal file, positions used, design parameters, cut-only check, app version.
  A clear note: `Gains in the metadata are proposals for the target system; they're not applied inside the WAV.` (AD S-5)
- Buttons: `Download selected (.zip)` (primary), `Download session file (.einmessen.zip)` (all measurements + parameters),
  `Send to mugge` (disabled; tooltip: "Needs the mugge adapter (F-037). Not available yet.").
- After download: toast `Saved einmessen_Venue_DJ.zip (4 files, 1.9 MB)`.

---

## 2. Layout and visual design system

### 2.1 Character

Dark, quiet, precise. Chrome is low-contrast navy so the traces carry the colour. No gradients except the plot fade-by-
coherence. Visual kinship with mugge: same surface palette and JetBrains Mono for numbers, mugge's lilac as the interactive
colour. einmessen uses a proportional UI font for labels (mugge is all mono) for better readability and density.

### 2.2 CSS variables

```css
:root {
  /* Surfaces (mugge purple-navy) */
  --bg:            #0c0b14;   /* app background */
  --bg-panel:      #131221;   /* rails, inspector, cards */
  --bg-elevated:   #1e1e30;   /* menus, tooltips, dialogs */
  --bg-plot:       #0e0d18;   /* plot canvas */
  --bg-input:      #0f0e1a;
  --bg-hover:      #22223a;
  --bg-selected:   #2a2648;
  --border:        #2c2b42;   /* hairlines between panels */
  --border-strong: #4a4866;   /* inputs, focusable outlines */

  /* Text */
  --text:          #d4d8e0;   /* primary, 12.9:1 on --bg-panel */
  --text-dim:      #9aa3b2;   /* labels, units, 6.9:1 */
  --text-micro:    #747d8e;   /* axis ticks, captions, 4.5:1 minimum, never for values */
  --text-on-accent:#0c0b14;

  /* Interactive */
  --primary:       #b39ddb;   /* buttons, links, focus, selected tab */
  --primary-strong:#c9b8ec;   /* hover */
  --primary-dim:   #7e57c2;
  --focus-ring:    0 0 0 2px var(--bg), 0 0 0 4px var(--primary);

  /* Semantic status (never used for traces) */
  --ok:            #79e25b;
  --warn:          #e2c039;
  --error:         #ff5d52;
  --error-bg:      rgba(255, 93, 82, 0.14);
  --warn-bg:       rgba(226, 192, 57, 0.12);
  --ok-bg:         rgba(121, 226, 91, 0.10);
  --stale:         #8a94a4;

  /* Output state */
  --live:          #f0a030;   /* output active band, playing indicators */
  --live-bg:       rgba(240, 160, 48, 0.16);
  --stop:          #e5453a;   /* STOP button fill, nothing else */
  --stop-hover:    #ff5d52;
  --cap-hatch:     repeating-linear-gradient(135deg, rgba(229,69,58,.35) 0 4px, transparent 4px 8px);

  /* Channel colours (Okabe-Ito based, see 2.3) */
  --ch-l:      #56b4e9;   /* sky blue */
  --ch-r:      #e69f00;   /* orange */
  --ch-sub:    #2fc79a;   /* bluish green (lightened #009e73 for dark bg) */
  --ch-c:      #f0e442;   /* yellow */
  --ch-sub2:   #cc79a7;   /* reddish purple */
  --ch-fill-l: #7fa8ff;   /* light blue */
  --ch-fill-r: #ff8a5c;   /* vermillion, lightened */
  --ch-other:  #c8c8d0;   /* neutral */
  --trace-target: #f2f2f7; /* target curve, dashed */
  --trace-noise:  #6b7585; /* room noise, dashed */

  /* Plot */
  --grid-major: rgba(200, 205, 214, 0.16);
  --grid-minor: rgba(200, 205, 214, 0.06);
  --axis-text:  var(--text-micro);
  --cursor:     rgba(242, 242, 247, 0.55);
  --band-fill:  rgba(242, 242, 247, 0.07);   /* ±dB deviation band, held regions */

  /* Typography */
  --font-ui:  system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-num: "JetBrains Mono", ui-monospace, "SF Mono", Menlo, monospace;  /* bundled woff2 from mugge, OFL */
  --fs-micro: 10.5px;  /* axis ticks */
  --fs-small: 11.5px;  /* captions, status bar, units */
  --fs-base:  13px;    /* body, controls, tables */
  --fs-mid:   15px;    /* section headings, card titles */
  --fs-large: 18px;    /* guidance heading */
  --fs-hero:  28px;    /* big readouts (meter value, countdown) */
  --lh:       1.4;

  /* Spacing (4px grid) */
  --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-4: 16px; --sp-5: 20px; --sp-6: 24px; --sp-8: 32px;
  --radius-s: 3px; --radius: 5px; --radius-l: 8px;

  /* Sizes */
  --topbar-h: 44px; --guide-h: 32px; --statusbar-h: 24px;
  --rail-w: 248px; --inspector-w: 320px;
  --ctl-h: 28px;            /* dense controls on fine pointers */
  --hit-min: 28px;

  /* Motion */
  --dur-fast: 120ms; --dur: 200ms;
  --ease: cubic-bezier(.2, .7, .2, 1);
}
@media (pointer: coarse) { :root { --ctl-h: 40px; --hit-min: 44px; --fs-base: 14px; } }
@media (prefers-reduced-motion: reduce) { :root { --dur-fast: 0ms; --dur: 0ms; } }
```

(P2) Optional theme variants via `[data-theme]` on `<html>` (settings menu): `dim` (text −20 % luminance, for very dark rooms) and
`daylight` (light surfaces, for open-air setups in sun; channel colours swap to the darker Okabe-Ito originals). Only the
variables change; components never hard-code colours.

### 2.3 Channel colours

- Colour is assigned by **role**, not by channel number, so `Sub` looks the same in every session and in mugge later.
- L sky blue / R orange / Sub bluish green are distinguishable under protanopia, deuteranopia and tritanopia (Okabe-Ito set),
  and each has ≥ 5:1 contrast on `--bg-plot`.
- Redundancy: every trace has a direct label at its right end (name, in its colour, `--fs-small`) when ≤ 6 traces are visible;
  legend chips always carry the name. Hovering a legend chip or rail row highlights the trace and dims the rest to 25 %.
- Status colours (`--ok/--warn/--error`) and `--live` are never used for traces. Channel orange ≠ live amber in context: amber
  appears only in the chrome (output band), orange only in plots and channel chips.

### 2.4 States

| State | Visual |
|---|---|
| Idle | neutral chrome; output panel shows `Output off` with a grey ○ |
| Armed (Start button focused/ready) | primary button in `--primary`, label states exactly what plays |
| Countdown | output panel and button show `Starts in 3…` in `--live`, Esc cancels |
| Playing | top bar gets a 3px `--live` bottom border; output panel turns into the live band (§5.4); favicon gets an amber dot; title `● einmessen — playing` |
| Analysing | thin indeterminate `--primary` line under the top bar; affected panels at 50 % opacity |
| Done/ok | `✓` in `--ok` + text |
| Warning | `!` in `--warn` on `--warn-bg` + text + fix hint |
| Error / blocking | `✕` in `--error` on `--error-bg` + text + fix hint + action button |
| Stale | badge `↻` + `--stale` italic caption "Inputs changed — recomputing" or "Out of date — Recompute" |
| Disabled | 40 % opacity, `cursor: not-allowed`, tooltip says **why** it is disabled and what enables it |

Quality grades (per channel per position): `● good`, `◐ usable`, `○ poor`, drawn in `--ok`/`--warn`/`--error` with the glyph.
Grades come from the engine (engine-spec §5, E-37a). The grade figure is **Q10**: the 10th percentile of the SNR at 1/12-octave
resolution over 1/12-octave bands within the channel's correction band (sub 30–250 Hz, mains 150 Hz–12 kHz). Thresholds:
good ≥ 30 dB, usable 20–30, poor < 20, `no signal` < 3 dB (shown as `✕ no signal`). Caps and overrides:
- input peak ≥ −1 dBFS → poor (warning); ≥ 0.99 FS → `✕ invalid` (no grade, must redo);
- lag spread > 0.5 samples (mains) / > 2 samples (sub) → usable at best;
- |drift| > 100 ppm or residual > 0.1 ppm → usable at best; clock discontinuity (lag step) → `✕ invalid`.
The result card names the rule that capped a grade (e.g. `usable — lag spread 0.8 samples`).

### 2.5 Typography and number formatting

- Labels in `--font-ui`; **every number** in `--font-num` with `font-variant-numeric: tabular-nums`; units in `--text-dim`,
  separated by a thin space (U+2009): `−40.0 dBFS`.
- Real minus sign U+2212 for negatives; explicit `+` where sign matters (gains, deltas, delays): `+0.92 ms`.
- Frequency: < 100 Hz → 1 decimal (`63.2 Hz`), 100–999 → integer (`250 Hz`), ≥ 1 k → `1.25 kHz`, `12.5 kHz` (3 significant digits).
- dB: 1 decimal; metrics checked against limits (max gain) 2 decimals. ms: 3 decimals < 1 ms, 2 < 10 ms, 1 ≥ 10 ms.
  ppm: 2 decimals. Samples: 2 decimals. Taps: integer with thin-space thousands separator (`57 600`).
- Right-align numeric columns; align on the decimal point by fixed decimals.

### 2.6 Components (densities)

- Buttons: height `--ctl-h`, padding 0 12px, radius `--radius`. Primary = filled `--primary` with `--text-on-accent`;
  secondary = outline `--border-strong`; quiet = text only. Danger (delete) = outline `--error`. STOP is unique (§5.1).
- Inputs: numeric fields are 72px wide, mono, right-aligned, unit suffix inside the field in `--text-dim`. Arrow keys step
  (1 unit), Shift+arrows ×10, Alt+arrows ×0.1. Scrubbing by dragging the label horizontally.
- Segmented controls for 2–7 exclusive options; selects beyond that.
- Key/value rows: 22px high, label left `--text-dim`, value right mono `--text`.
- Cards: `--bg-panel`, 1px `--border`, radius `--radius-l`, padding `--sp-3`.
- Focus ring: `--focus-ring` on all focusable elements, visible on keyboard focus (`:focus-visible`) only.

---

## 3. Tooltip system

**Binding rule (D-038).** Every technical term in every view has a tooltip: labels, values, units, column headers, warnings,
errors, plot axes and legends, dashboard tiles, the routing editor, the preview, the export metadata view, and drafts once
they're built. A missing tooltip is a defect. Each term has **two levels**:
1. **Pro level** (always): a short, precise definition plus an optional *why* line (§3.2). Professional density stays as it is.
2. **Learn level** (optional, on demand): a plain-language explanation for newcomers: what it means in practice, what good
   and bad values look like, what to do (§3.4). It's reachable from every tooltip and lives in the help panel (§3.5).
   In Learning mode (§3.6) it is shown inline.

### 3.1 Behaviour

- **Every** control, technical term, column header, metric and displayed number has a tooltip. Disabled controls say why.
- Trigger: mouse hover after 350 ms (instant when another tooltip was open < 500 ms ago); keyboard focus: immediate; touch:
  long-press 400 ms on controls, tap on dotted-underlined terms. Dismiss: mouse leave (with 100 ms grace), blur, Esc.
  (Esc also stops output. Both are intended: stopping is always safe.)
- Technical terms in running text get a 1px dotted underline in `--text-dim` and are focusable (tabindex 0).
- ARIA: the trigger has `aria-describedby` pointing to a `role="tooltip"` element. Tooltips contain no interactive elements.
- **Getting to the learn level:** if a term has a learn text, the tooltip ends with a dim footer `? Explain`. Pressing `?` while
  a tooltip is visible, clicking a dotted term, or (touch) tapping `Explain` in the long-press tip opens the help panel at that
  entry (§3.5). Without a visible tooltip, `?` opens the help panel at the search field.
- Placement: above by default, flips to stay on screen; 8px offset; max width 340px; `--bg-elevated`, 1px `--border-strong`,
  radius `--radius`, padding 8px 10px, shadow `0 6px 20px rgba(0,0,0,.5)`.
- Plots don't use tooltips for data; they use the hover readout (§4.3). Axis labels and legend chips do have tooltips.

### 3.2 Format

```
Term or control name                         [shortcut]
Short line: what it is / what it does. ≤ 90 characters.
Why: one line on why it matters or why this default. (optional, --text-dim)
Value: −40.0 dBFS RMS = −39.98 exactly; computed from … (numbers only, --font-num)
Learn: plain-language explanation (only in Learning mode, §3.6; --fs-small, max 3 sentences)
? Explain                                    (footer, only if a learn text exists)
```
- Title in `--fs-base` semibold, short line `--fs-base`, why/value lines `--fs-small`.
- Tooltip texts live in **one** data table keyed by term id (e.g. `term.snr`, `ctl.blocks`, `metric.latency`); views reference
  keys, never inline strings. The glossary panel (`?` key or `?` icon in the top bar) renders the same table, searchable,
  grouped as in §3.3. A unit test checks that every key referenced in the views exists and every interactive element has one.
- For numbers, the *Value* line is generated: the precise value (more decimals), the unit, and the source ("from 3 blocks, P3,
  1/24-oct smoothing").

### 3.3 Glossary (tooltip texts)

Short line, then *Why* line. Use these texts verbatim; improve wording only through the UX Specialist.

**Safety and level**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.dbfs-rms` | dBFS RMS | RMS level relative to digital full scale, per channel, before the interface. | Pink noise at −30 dBFS RMS has peaks around −18 dBFS. |
| `term.hard-cap` | Hard cap | Highest output level the app will ever send, per channel. The level control can't pass it. | The amp chain is far more powerful than needed. The cap protects speakers and ears from a typo. |
| `ctl.level` | Output level | Pink-noise level per channel for level checks and measurements. Changes ramp over 50 ms. | Start low; raise until the mic is ~30 dB above room noise. |
| `ctl.trim` | Channel trim | Per-channel offset below the global level (0 to −20 dB). Never above it. | Lets you lower one loud channel without breaking the cap. |
| `term.fade` | Fade | Every start and stop ramps the gain over 50 ms. | Avoids clicks that would stress drivers. |
| `ctl.stop` | STOP | Stops all output now (50 ms fade). Always available. [Esc; Space while playing] | Space stops even while you type in a field during output; that's intended. |
| `term.direct-output` | Direct output | Sending straight to the interface bypasses any attenuation in a DAW or mixer. | With a DAW in between, its fixed gain is part of the measurement chain. |
| `term.chain-gain` | Chain gain | Fixed gain between the browser and the speakers during measurement, e.g. −27 dB. | The filters correct relative to the level at measurement. The Tops/Sub relation must be kept. |
| `ctl.level-check` | Level check | Plays continuous pink noise on one channel, auto-stops after 30 s. | Set the level by watching the mic meter, not by ear. |
| `ctl.identify` | Identify | Plays 1 s pink noise on this channel only. | Confirms routing: exactly one speaker must sound. |
| `term.room-noise` | Room noise | Mic level with all outputs silent, 5 s average. | Sets the SNR baseline. Measure again if the room gets louder. |
| `term.clipping` | Clipping | Input sample at or above −1 dBFS. The run is graded poor. | Clipped samples corrupt the transfer function at all frequencies. |
| `ctl.start-delay` | Start delay | Wait before playback starts, with a visible countdown. Esc cancels. | Step away from the mic so you aren't part of the measurement. |

**Devices and calibration**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.sample-rate` | Sample rate | Audio clock of the device: 44.1, 48 or 96 kHz. One rate per session. | Measured, designed and exported at this rate; your playback system must run at the same rate. |
| `term.base-latency` | Base latency | Output buffering reported by the browser. | Irrelevant for timing: delays are measured acoustically. |
| `term.discrete-channel` | Discrete output channel | One interface output, addressed alone, with no up/down-mix. | Each speaker must be driven on its own. |
| `term.channel-map` | Channel map | Which output channel drives which speaker, with its name and role. | Role sets colour, bands and crossover side. |
| `term.role` | Role | Function of the speaker: L, R, C, Sub, Fill, Delay. | Sets defaults: assessment band, correction range, crossover side. |
| `term.input-processing` | Input processing | Echo cancellation, noise suppression and auto gain must be off. | Any of them changes the signal and invalidates the measurement. |
| `term.cal-file` | Calibration file | The mic's own frequency response, from the manufacturer (per serial number). | Applied by the app. Without it, the filters would also "correct" the mic. |
| `term.sensitivity` | Sensitivity | Mic level offset in the cal file, used for the SPL estimate. | Only affects absolute SPL, not the correction. |
| `term.orientation` | Mic orientation | 0°: pointing at the speakers. 90°: pointing up. Must match the cal file. | The cal file belongs to one orientation; the wrong one shifts the highs. |
| `term.uncalibrated` | Uncalibrated | No cal file loaded. Results include the mic's response. | Acceptable for bass work; highs may be off by a few dB. |

**Measurement method**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.multi-noise` | Multi-noise | All channels play at once, each its own periodic pink noise; separated exactly afterwards. | 3 channels in 33 s, with identical geometry and timing reference. |
| `term.periodic-noise` | Periodic pink noise | Noise repeating exactly every period (1.365 s at 48 kHz), pink spectrum (−3 dB/oct). | Periodic → every FFT bin is exactly excited; no window leakage. |
| `term.period` | Period length | Length of one noise period, set per rate by the engine. 48 kHz: 65 536 samples = 1.365 s. | Delay + room decay must fit in one period. Resolution = 1/period (0.73 Hz at 48 kHz). |
| `term.hadamard` | Hadamard pattern | Each channel's sign flips over 4 segments in a unique orthogonal pattern. | Summing with the right signs cancels the other channels exactly. Up to 4 channels per run. |
| `term.segment` | Segment | One step of the Hadamard pattern: the period played twice (2.73 s). | — |
| `term.block` | Block | 4 segments = one complete Hadamard pattern (10.9 s). More blocks → more SNR. | Each doubling of blocks gains ~3 dB SNR. |
| `term.cyclic-prefix` | Cyclic prefix | The first of the two periods in a segment is discarded; only the second is analysed. | The room reaches steady state first, so delay and decay up to 1.365 s don't leak between segments. |
| `term.separation` | Channel separation | How far the other channels are suppressed in one channel's result. | ~60 dB measured; limited by noise and drift, not by the method. |
| `term.drift` | Clock drift | Rate difference between the output and mic clocks, in ppm. | Separate USB devices drift 5–11 ppm; uncorrected, it smears the result. |
| `term.residual-drift` | Residual drift | Drift left after correction. Should be ≈ 0 ppm. | Proves the correction worked. |
| `term.drift-correction` | Drift correction | Lag fit across segments, then resampling (Lanczos-3) before separation. | Restores sample-accurate timing over a 33 s run. |
| `term.arrival` | Arrival | Time of the first direct sound, from output to mic. | Absolute value includes interface and DAW delay; only differences matter. |
| `term.relative-delay` | Relative delay | Arrival time difference to the reference channel, within one run. | The sub alignment uses it. Only meaningful if the mic didn't move during the run. |
| `term.timing-reference` | Timing reference | All channels of one run share one recording: their relative timing in that run is exact. | Replaces REW's acoustic reference; no loopback needed. That's why v1 measures all channels in one run. |
| `term.lag-spread` | Lag spread | Variation of the arrival across blocks, in samples. | > 1 sample means the mic or something in the chain moved. |
| `term.noise-event` | Noise event | A segment with clearly more noise than the others. | A cough or door; redo if it hits the sub's band. |
| `term.log-sweep` | Log sweep | Exponential sine sweep; separates distortion from the IR. | Planned. Not allowed in autonomous tests. |
| `term.live-tf` | Live TF | (Later, US-007) Continuous multi-noise, TF updated every block. Auto-stops after 120 s. | Quick checks while moving the mic or adjusting speakers. |

**Analysis**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.tf` | Transfer function | Output-to-mic response per channel: magnitude and phase per frequency. | Everything the design sees: speaker + room + chain. |
| `term.magnitude` | Magnitude | Level of the transfer function, in dB. | — |
| `term.phase` | Phase | Phase of the transfer function, wrapped to ±180°, arrival delay removed. | Shows crossover and alignment behaviour; HF phase is position-dependent. |
| `term.phase-unwrapped` | Unwrapped phase | Phase without the ±180° jumps. | Makes slopes (delays) readable. |
| `term.group-delay` | Group delay | Delay per frequency: −dφ/dω, in ms, after 1/12-oct complex smoothing. | Shows the sub's roll-off lag (e.g. 70 ms at 32 Hz) and what the phase correction removes. |
| `term.ir` | Impulse response | Response to a single click, in time. t = 0 is the shared timing reference. | Shows arrival, reflections and decay. |
| `term.etc` | ETC | Energy-time curve: envelope of the IR in dB. | Makes reflections and noise floor visible over 60–80 dB. |
| `term.snr` | SNR per frequency | Signal-to-noise of the averaged result per frequency, from block-to-block variation. | Shown at the plot's current smoothing. A broadband figure hides that the sub's noise lies in its own band; per frequency tells you where to trust the curve. |
| `term.q10` | Q10 | 10th percentile of the 1/12-oct SNR in the channel's correction band. | Good ≥ 30 dB, usable 20–30, poor < 20. The weakest tenth decides, so a noisy sub-band can't hide behind a good median. |
| `term.coherence` | SNR-based coherence (γ²) | Coherence per measuring block (~11 s), 0–1, derived from SNR, not from a cross-spectrum. | γ² = SNR_blk/(1+SNR_blk), SNR_blk = SNR − 10·log10(blocks). The familiar Smaart-style reading; the SNR of the averaged result is what matters for the design. |
| `ctl.fade-coherence` | Fade by coherence | Draws low-SNR parts of a trace transparent: full at ≥ 20 dB SNR, 15 % at 0 dB. | Uses the SNR at the current smoothing. Unreliable data shouldn't look as solid as reliable data. |
| `term.spatial-average` | Spatial average | Power average (mean of |H|²) over included positions, per channel. Phase isn't averaged. | One point is dominated by local interference; the average shows what a filter can fix for the area. |
| `term.weighted-average` | Bass from head cluster | Below 150 Hz the average uses only MLP + cluster positions; above, all. 1-oct crossfade. | Below ~150 Hz positions differ by up to 24 dB; the average should fit where the head is. Needs ≥ 3 cluster positions incl. MLP. |
| `term.mlp` | MLP | Main listening position: where the head is. Marked ★. | Reference for guidance and weighting. |
| `term.cluster` | Cluster | Positions tagged as head cluster (◎); preset from the pattern, editable. MLP always in. | Used for the bass when "Bass from head cluster" is on. |
| `term.position-spread` | Position spread | Min, max and σ across positions at the cursor frequency. | Large spread → no single filter fits all positions there. |
| `term.smoothing` | Fractional-octave smoothing | Averages the response over a band 1/n octave wide around each frequency. | Fine where room modes are real and fixable, broad where only tonal balance is audible. |
| `term.var-smoothing` | Variable smoothing | 1/24 oct below 150 Hz → 1/6 at 600 Hz → 1/3 from 2 kHz. | Matches modal vs statistical room behaviour and hearing. Validated by leave-one-out. |
| `term.complex-smoothing` | Complex smoothing | Smoothing of the complex response (used for phase and group delay). | Smoothing magnitude alone would make phase meaningless. |
| `term.room-mode` | Room mode | Resonance between room surfaces; a narrow peak with long decay, minimum phase. | A cut there fixes level and shortens the decay. |
| `term.null` | Null | Cancellation dip at a position. | Boosting can't fill it; cut-only leaves it alone. |
| `term.schroeder` | Transition frequency | Frequency above which the room behaves statistically, not modally (a few hundred Hz). | Below: correct narrowly. Above: correct broadly. |
| `term.noise-floor` | Noise floor | Level of the IR before the arrival, re peak. | ~−80 dB for mains is clean; the sub is higher because room noise is in its band. |
| `term.normalise` | Normalise | Shifts all traces so they meet at a frequency or band. | Compare shapes, not levels. Off for absolute comparisons. |

**Design**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.target` | Target curve | The in-room response the correction aims for. | A flat in-room response sounds thin; listeners prefer a gentle downward tilt with extra bass. |
| `term.tilt` | HF tilt | Slope above the corner, in dB/oct (default −1 dB/oct above 200 Hz). | Simplified Harman in-room slope. |
| `term.bass-shelf` | Bass shelf | Extra level in the bass: full below the low corner, 0 dB at the high corner. | +5 dB is the middle of the preference range; more feeds room modes. |
| `term.target-level` | Target level | Height of the target, shared by all channels. Auto: robust low percentile, dips excluded. | Auto = 10th percentile of measurement − target. Cut-only: everything above the target is cut down; a low percentile flattens most of the response. One level so sub and mains meet at the crossover. |
| `term.dips-excluded` | Dips excluded | Points > 3 dB below the running ½-oct median don't count for the target level. | A single room null would otherwise pull the whole target down by 3–4 dB. |
| `term.assessment-band` | Assessment band | Range used to set the target level. Derived from crossover/HP unless overridden. | Example: sub 32–180 Hz, mains 250 Hz–10 kHz. Only where the speaker works and the measurement is reliable. |
| `term.correction-range` | Correction range | Where the correction acts; derived from crossover/HP unless overridden. Held outside. | Example: sub 30–250 Hz, mains 150 Hz–12 kHz. Above ~12 kHz the measurement depends on mic angle; below its working range a speaker produces nothing to correct. |
| `term.held` | Held | Outside the range the correction stays at its edge value instead of returning to 0 dB. | Returning to 0 dB would create an artificial peak. |
| `term.cut-only` | Cut only | The correction never goes above 0 dB at any frequency, checked after windowing. | Boosts cost headroom and sub excursion, can't fill nulls and add ringing. Owner decision (D-002). |
| `metric.max-cut` | Max cut | Deepest attenuation of the correction, with its frequency. | Deep cuts are usually room modes. Check that they aren't at a position-specific peak. |
| `metric.max-gain` | Max gain | Highest gain of the final filter, 10 Hz–20 kHz. Must be ≤ 0 dB. | Proves cut-only survived windowing. Export is blocked above 0 dB. |
| `ctl.cut-floor` | Cut floor | Deepest cut allowed (optional). | Limits the effect of a cut that only one position needs. |
| `term.min-phase` | Minimum phase | Filter with the least possible delay for its magnitude. No pre-ringing. | Room modes and roll-offs are minimum phase, so a min-phase cut fixes their level and phase. |
| `term.linear-phase` | Linear phase | Constant delay at all frequencies (symmetric IR). Adds latency and pre-ringing. | A linear-phase crossover sums with no phase rotation. |
| `term.zero-phase` | Zero phase | Designed with no phase; becomes linear phase once shifted by the pre-delay. | — |
| `term.crossover` | Crossover | Splits sub and mains: Linkwitz-Riley, frequency/order as set (e.g. L-R4 at 200 Hz). | L-R magnitudes add up to exactly 1, so the sum is flat. Put it where your mains still work properly. |
| `term.sub-hp` | Sub high-pass | High-pass on the sub, just below where it stops producing output (example: L-R8 at 22 Hz). | Below that the measurement is only room noise; that energy costs headroom. |
| `term.sub-align` | Sub delay & polarity | Delay (−10…+20 ms, whole samples) and polarity chosen by a scan over all positions. | One position alone would put a notch where another position's optimum is. |
| `metric.summation-loss` | Summation loss | Level lost vs perfect in-phase summation of mains and sub, 90–400 Hz, mean over positions. | 0 dB = perfect. The scan minimises it. |
| `term.lf-phase` | LF phase correction | All-pass that removes the sub roll-off's group delay; identical in all channels. | Kick and bass sound tighter. Costs pre-ringing and latency (D-004). |
| `term.rolloff-model` | Roll-off model | Minimum-phase model of the sub's low-end roll-off, continued at 40 dB/oct below 27 Hz. | The phase correction inverts it. Taken from a clean seat if a room mode distorts this one. |
| `metric.pre-ringing` | Pre-ringing | Filter energy before the main impulse (broadband, re the design's t = 0). | Card: energy earlier than −30 ms re total, and the onset (envelope first ≥ −40 dB). The price of linear phase and LF phase correction (D-004). Shown so you can choose. |
| `metric.pre-energy-5` | Pre-energy (−5 ms) | Energy arriving more than 5 ms early, dB re total. | Mostly the linear-phase crossover. |
| `metric.pre-energy-30` | Pre-energy (−30 ms) | Energy arriving more than 30 ms early, dB re total. | Mostly the LF phase correction. |
| `metric.pre-peak` | Pre-peak | Highest envelope level earlier than −5 ms, dB re the maximum. | A single loud pre-echo is more audible than spread energy. |
| `metric.pre-onset` | Pre-ringing onset | Earliest time the envelope reaches −40 dB re max, in ms before t = 0. | How far ahead of the beat the filter starts to sound. Under 2 ms shows as "none (< 2 ms)", the metric's resolution. |
| `term.pre-delay` | Pre-delay | Time before the filter's main peak. Room for pre-ringing. | Equals the latency. Cut too short, the filter deviates. |
| `metric.latency` | Latency | Delay this filter adds, in ms: pre-delay plus any alignment delay it carries. | Shown per filter. Live use needs ≤ 10 ms per filter; DJ playback can take 500 ms. |
| `warn.fir-truncation` | Filter truncated | The finished FIR deviates more than 0.2 dB / 2° from the ideal filter. | Usually the pre-delay is too short for the phase correction: increase latency or disable phase correction. |
| `term.taps` | Taps | Filter length in samples at the session rate. 57 600 taps = 1.2 s at 48 kHz. | Long is fine; CPU isn't the limit, latency is (D-005). |
| `term.windowing` | Windowing | Cuts the filter to length with raised-cosine fades. | Can slightly change the response; that's why max gain is checked after it. |
| `term.prediction` | Prediction | Each position's measurement × filter, summed per output combination. | What the filter will do, before you play it. |
| `metric.fit` | Fit | Spread of the predicted average around the target (1/6 oct, correction range). | Room nulls excluded. ±1.5 dB is a good result. |
| `metric.gd-low` | Low-end group delay | Group delay in the sub's lowest working octave after correction (min…max). | Band derived from the sub HP. Shows the effect of LF phase correction (e.g. 33–55 ms → −3…+8 ms). |
| `metric.makeup` | Make-up gain | Proposed gain to restore loudness: 500 Hz–2 kHz level change, pink-weighted. | Rounded to 0.5 dB. Metadata for the target system; not applied in the WAV. |
| `term.variant` | Variant | One complete filter set for one application: DJ, DJ low latency or Live. | Different uses need different trade-offs (D-003). |
| `term.stale` | Out of date | Inputs (positions, parameters) changed since this was computed. | — |

**Export and session**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.wav-float` | WAV 32-bit float | At the session rate, IEEE float, no normalisation. | Lossless, preserves the exact gain; most convolvers read it. |
| `term.metadata` | Metadata (.json) | Latency, delays, polarity, gain proposals, parameters and sources of a variant. | Everything the target system needs to use the files correctly. |
| `term.session-file` | Session file | All measurements and parameters of this venue in one file. | Re-open later, on another machine, or redesign without re-measuring. |
| `term.autosave` | Autosave | Saved in this browser after every completed measurement and every change. | A reload keeps your work. Clearing browser data deletes it; export a session file for safekeeping. |
| `term.dsp` | DSP engine | Python (numpy/scipy) in the browser via Pyodide. Loads in a few seconds when needed. | No server: your data stays in the browser. Offline only if the app ships Pyodide locally (status bar shows the source). |

Every displayed metric not in this table still needs a tooltip (short line + value line). The worker-ui adds the key, and the
UX Specialist reviews the text at PR time.


### 3.4 Learn level (explanations for newcomers)

Format: one row per glossary key (3 columns: key, learn text, related keys). 2–4 sentences, at most 400 characters, plain
language. Rules: say what it means in practice, give good/bad values where they exist, say what to do. Use other terms only
if they're glossary terms themselves (listed under *Related*, rendered as links in the help panel). No jargon the glossary
doesn't explain. Coverage: required for every key in the groups *Safety and level*, *Measurement method* (core terms),
*Analysis*, *Design*, *Routing* and *Live analysis*; recommended for the rest. The unit test (§3.7) checks the required set.

| Key | Learn | Related |
|---|---|---|
| `term.dbfs-rms` | How loud the test signal is in the computer, before any amplifier. 0 dBFS is the loudest a digital signal can be; −40 is much quieter. How loud it is in the room depends on your amplifiers, so start low and raise slowly while watching the mic meter. | `term.hard-cap`, `ctl.level` |
| `term.hard-cap` | A ceiling the app will never exceed, whatever you type or drag. It protects speakers and ears if a number is mistyped. If you need more level, turn up the amplifier chain instead. | `term.dbfs-rms`, `term.chain-gain` |
| `ctl.level` | The test-signal level. Too low and room noise drowns the measurement; too high is unpleasant and can stress speakers. Aim for the mic reading at least 25 dB above room noise, with peaks below −12 dBFS. | `term.room-noise`, `term.clipping` |
| `term.chain-gain` | The fixed volume change between this app and the speakers (DAW faders, mixer, amp settings). Keep it the same for all measurements, and write it down: the filters assume the speakers play at the same relative levels later. | `term.direct-output` |
| `ctl.identify` | Plays a short burst on one output so you can check which speaker it is. Only one speaker should sound. If another one does, or none, fix the routing before measuring. | `term.channel-map` |
| `term.room-noise` | The background noise in the room with nothing playing: air conditioning, traffic, people. The measurement has to be clearly louder than this. Record it again if the room gets noisier. | `term.snr` |
| `term.clipping` | The mic signal hit the digital maximum and got cut off. That distorts the whole measurement. Lower the level (or the mic gain) by about 6 dB and measure again. | `ctl.level` |
| `term.cal-file` | Every measurement mic has its own small frequency errors. The cal file from the manufacturer lists them so the app can remove them. Without it, the filters would also try to "fix" the mic. | `term.orientation`, `term.uncalibrated` |
| `term.orientation` | Which way the mic points: at the speakers (0°) or at the ceiling (90°). The cal file is made for one of these. Keep the same orientation for every position. | `term.cal-file` |
| `term.multi-noise` | Instead of measuring each speaker one after another, all of them play at once, each with its own noise pattern. The app separates them afterwards exactly. That's faster, and all speakers are measured from the same mic position at the same moment. | `term.hadamard`, `term.periodic-noise` |
| `term.hadamard` | A trick for playing several speakers at once and still separating them. Each speaker flips its signal's sign in a different pattern; adding the recordings with the right signs cancels every speaker but one. | `term.multi-noise` |
| `term.block` | One full round of the measurement pattern (about 11 s). More blocks take longer but average out more noise: twice the blocks gain about 3 dB. | `term.snr` |
| `term.drift` | The computer's output and the USB mic each have their own clock, and they run very slightly apart. The app measures this and corrects it. Values of 5–20 ppm are normal; above 100 ppm something is odd, e.g. a device at the wrong sample rate. | `term.residual-drift` |
| `term.arrival` | How long the sound took to get from the app to the mic. The absolute number includes computer and interface delay; what matters is the difference between speakers. | `term.relative-delay` |
| `term.relative-delay` | How much later one speaker's sound arrives than the reference speaker's. The design uses it to time the sub and the mains so they add up instead of cancelling. Don't move the mic during a run. | `term.sub-align` |
| `term.lag-spread` | How much a speaker's arrival time wandered during the run. Near zero is good. More than half a sample on the mains usually means the mic or a stand moved; measure again. | `term.arrival` |
| `term.tf` | How a speaker plus the room changes a signal on its way to the mic, frequency by frequency. It's what the correction is calculated from. | `term.magnitude`, `term.phase` |
| `term.magnitude` | How loud each frequency arrives, relative to what was sent. Peaks are frequencies the room or speaker boosts; dips are frequencies that cancel. | `term.room-mode`, `term.null` |
| `term.phase` | Where in its cycle each frequency arrives. It matters where two speakers overlap (sub and mains): if their phases disagree, they cancel instead of adding. | `term.group-delay` |
| `term.group-delay` | How late each frequency arrives. Bass usually arrives later than the mids; large values (tens of ms) make a kick sound soft. Phase correction can reduce it at the cost of latency. | `term.lf-phase` |
| `term.ir` | The response to a single click. The big first peak is the direct sound; what follows are reflections and the room's decay. | `term.etc` |
| `term.etc` | The impulse response's energy in dB over time. Easier to see reflections and how quickly the room goes quiet. | `term.ir`, `term.noise-floor` |
| `term.snr` | How far the measured signal is above the noise, frequency by frequency. Above 30 dB is solid, 20–30 dB usable, below 20 dB treat with caution. Faded parts of a curve are low-SNR. Raise the level or add blocks to improve it. | `term.q10`, `term.room-noise` |
| `term.q10` | One number for how clean a measurement is: the SNR of its weakest tenth within the range that matters for the filter. Good ≥ 30 dB, usable 20–30, poor below 20. | `term.snr` |
| `term.coherence` | A 0-to-1 score of how trustworthy each frequency is (1 = perfectly clean). It's the same information as SNR, on the scale Smaart users know. | `term.snr` |
| `term.spatial-average` | The average over several mic positions. Any single spot has its own peaks and dips from reflections; the average shows what's common to the listening area, which is what a filter can fix. | `term.mlp`, `term.weighted-average` |
| `term.mlp` | The main listening position: where the listener's (or engineer's) head is. Measure it first and mark it with ★. | `term.cluster` |
| `term.smoothing` | Blurs the curve over a band of frequencies so you see the trend instead of every tiny wiggle. 1/3 octave is coarse, 1/24 is fine. | `term.var-smoothing` |
| `term.room-mode` | A bass frequency at which the room itself resonates: a narrow peak that rings on after the music stops. Cutting it with a filter tightens the bass. | `term.null` |
| `term.null` | A frequency that cancels at this spot because reflections arrive out of phase. Boosting it doesn't help: more energy only cancels more. Moving the speaker or the listener does. | `term.cut-only` |
| `term.target` | The response the correction aims for. A good room usually sounds best slightly bass-heavy and gently falling towards the treble, not dead flat. | `term.tilt`, `term.bass-shelf` |
| `term.target-level` | How high the target sits. Set automatically so most of the response is cut down onto the target and only real dips stay below. | `term.cut-only` |
| `term.correction-range` | The frequency range the filter is allowed to change. Outside it the filter leaves things alone, e.g. above ~12 kHz where the mic angle matters too much. | `term.held` |
| `term.cut-only` | The filters only ever turn frequencies down, never up. That keeps headroom, protects speakers, and avoids pumping energy into cancellations it can't fix. | `metric.max-gain` |
| `metric.max-gain` | The loudest the filter ever gets, at any frequency. It must be 0 dB or below (cut only). If it isn't, the app refuses to export: that would be a bug, not a setting. | `term.cut-only` |
| `term.min-phase` | A filter type that adds no "pre-echo" and almost no delay. Ideal for live use where latency matters. | `term.linear-phase`, `metric.latency` |
| `term.linear-phase` | A filter type that delays all frequencies equally, so it doesn't smear timing between sub and mains. The price: latency and a little sound before the beat (pre-ringing). | `metric.pre-ringing` |
| `term.crossover` | Splits the signal so each speaker gets the range it does well: bass to the sub, the rest to the mains. Put it where the mains still play cleanly. | `term.sub-hp` |
| `term.sub-align` | Times the sub against the mains so they add up around the crossover instead of cancelling. The app tries delays and both polarities and picks what works best across all positions. | `metric.summation-loss` |
| `term.lf-phase` | Makes the lowest bass arrive on time with the rest (normally it lags tens of ms). Kick and bass get tighter. It costs latency, so it's for playback (DJ), not live sound. | `term.group-delay`, `metric.latency` |
| `metric.pre-ringing` | Sound the filter produces slightly before the beat. With linear phase and phase correction a little is unavoidable; usually you don't hear it. Lower (more negative) dB numbers are better. | `term.linear-phase` |
| `metric.latency` | How much later the corrected sound comes out than it went in. Fine for playing back music; on stage more than ~10 ms makes musicians and lip-sync feel off. | `term.pre-delay` |
| `metric.fit` | How closely the predicted result follows the target. ±1.5 dB is good; much more usually means room problems a filter can't fix. | `term.prediction` |
| `term.prediction` | What the filters will do, calculated from your measurements before you play anything. Check it with a verify measurement afterwards. | `term.verify` |
| `term.variant` | A complete filter set for one use, e.g. DJ (long, tightest bass) or Live (short, low latency). You can make several and compare them. | `metric.latency` |
| `term.stale` | Something this result depends on changed (a position re-measured, a parameter edited). It recomputes automatically when nothing is playing; exported files have to be exported again. | `term.invalid` |

### 3.5 Help panel

- Opened by `?`, the top-bar `?` icon, a dotted term, or `? Explain` (§3.1). A right-side drawer, 420 px, non-modal: plots stay
  visible and interactive, and it never covers the top bar or STOP. Esc closes it (and stops output, as always).
- Tabs: **Glossary** · **Guides** · **Shortcuts**.
  - *Glossary*: searchable (title, short, why, learn, synonyms like `RTA`, `FR`, `RT60`), grouped as §3.3. An entry shows title,
    short, why, learn, related terms as links, and `Where you see it` (view names, clickable for navigation).
  - *Guides*: the scenarios S1–S6 (§10.1) as short step lists in plain language. Each step links to the view where it happens.
    Links only navigate, they never start output.
  - *Shortcuts*: §6.3.
- On narrow screens (< 1024) the drawer is full-width over the main area, still below the top bar.

### 3.6 Learning mode (guided aids for newcomers)

- A per-browser setting `Guidance: Pro | Learning`, in the session menu and as a small chip in the top bar (`Learning` when on;
  click toggles). Default `Pro`. The landing page asks once: `New to measuring PA systems? [Turn on learning mode] [I know
  this]` (it can be changed any time).
- **In Learning mode only:**
  - tooltips show the learn text inline (§3.2);
  - the Guide strip shows a second line: why this step matters;
  - each plot panel shows a one-line caption `What to look for: …` (dismissible per panel, remembered);
  - result cards and grades get a plain verdict line, e.g. `Good: clean enough for the design.` / `Usable: fine, but the
    sub is a bit noisy below 40 Hz.` / `Poor: measure this position again; raise the level by 6 dB.`;
  - empty states add a 3-step mini how-to;
  - the help panel opens its Guides tab on the first visit of each view.
- **Never** in Learning mode: different defaults, different safety behaviour, auto-actions, or hidden pro information.
  Learning mode only adds text; Pro mode shows none of it, so the pro views keep their density.
- Plot captions (Learning mode), one per panel: Magnitude `Peaks: frequencies the room boosts. Dips: cancellations. The
  dashed line is the target.` · Phase `Where sub and mains overlap, their phases should match.` · Group delay `How late each
  frequency arrives; flatter is tighter.` · SNR `Above 30 dB is solid; faded curve parts are unreliable.` · IR/ETC `First peak
  = direct sound, then reflections and decay.` · RTA `What the mic hears right now; pink noise reads flat.` · Prediction
  `What the filters will do; compare with the dashed target.`

### 3.7 Coverage and tests (D-038 (3))

- One source: the glossary (§3.3) plus the learn table (§3.4). `src/ui/tips.js` is generated from both by
  `src/ui/tools/sync-glossary.js`; the glossary groups (bold headings in §3.3) are generated as well.
- Unit: every key a view references exists; every glossary entry has short ≤ 90 chars; every key in the required groups (§3.4)
  has a learn text; every learn key exists in the glossary; related keys exist.
- E2E (QE, per view, sim adapter): every element marked as a term (`data-tip`) resolves to an entry; **no glossary title or
  synonym appears in visible text without a marker** (an allowlist covers prose such as the Guides tab, where terms are links).
- Process: the UX Specialist changes §3.3/§3.4 and tells worker-ui, who syncs `tips.js` in the same step, so the test never
  stays red.

---

## 4. Plot conventions

### 4.1 Frequency axis (all frequency plots)

- Log scale, default 20 Hz–20 kHz. Panels in a stack share the axis, zoom and cursor.
- Grid: major lines at 100, 1 k, 10 k (`--grid-major`); minor at 20…90, 200…900, 2 k…9 k, 20 k (`--grid-minor`).
- Labels: `20 50 100 200 500 1k 2k 5k 10k 20k` in `--axis-text`, `--fs-micro`, mono. Unit `Hz` once at the right end.
- Presets (buttons above the plot, also keys): `Full` 20–20k, `Sub` 15–300 Hz, `XO` 80–500 Hz, `Mains` 100 Hz–20 kHz.

### 4.2 Value axes

| Panel | Default range | Grid | Notes |
|---|---|---|---|
| Magnitude | auto-fit to a 50 dB window, rounded to 5 dB; range buttons 30 / 50 / 80 dB | minor 5 dB, labels 10 dB | dB relative unless SPL selected |
| Correction filter | +3 … −24 dB | 3 dB | 0 dB line in `--text-dim` 1px solid, region above 0 dB tinted `--error-bg` |
| Phase | −180…+180°, wrapped | 45°, labels 90° | Arrival delay removed per channel (toggle). Wrapped jumps are not drawn as vertical lines |
| Group delay | auto, clamp −20…+120 ms; buttons `±10` `±50` `0–120` | 5/10 ms | Values where SNR < 15 dB hidden (not faded): group delay is a phase derivative and very noise-sensitive |
| SNR | 0…60 dB | 10 dB | Shaded `--warn-bg` below 10 dB ("unreliable"), label on the band |
| IR | linear, ±1 normalised to the largest peak in view | 0.25 | |
| ETC | 0…−80 dB | 10 dB | Noise floor per channel as a dotted line |

- Y axis label vertical at the left (`dB`, `°`, `ms`), ticks right-aligned, mono.
- Shift+wheel zooms Y around the cursor, Shift+drag pans Y; `Y` key re-fits Y.

### 4.3 Cursor and hover readout

- Vertical crosshair across all panels of the stack at the pointer frequency (`--cursor`, 1px).
- Readout box follows the pointer (flips sides near edges), `--bg-elevated`, mono:
  ```
  63.2 Hz                         ±1/48 oct
  ■ L avg      −58.4 dB   SNR 41
  ■ R avg      −57.9 dB   SNR 39
  ■ Sub avg    −49.2 dB   SNR 33
  - - Target   −52.0 dB
  ```
  One row per visible trace in legend order, values at the snapped frequency (nearest point of the plotted grid; for raw data the
  bin). Individual position traces collapse into one row per channel: `L P1…P7  −63.1 … −52.7 dB` (min…max) unless ≤ 3 positions.
  Each panel's own value appears in the same box (phase, GD, SNR columns) when those panels are visible.
- A dot marks each trace's value at the cursor.
- Keyboard: with a plot focused, ←/→ move the cursor by 1/48 oct (Shift: 1/6 oct), Home/End to the range edges; the readout
  is mirrored in the inspector and announced via `aria-live="polite"` (throttled to once per 500 ms).

### 4.4 Interaction

- Wheel: zoom X around the pointer. Drag: box-zoom (X only by default; Shift adds Y). Middle-drag or Space+drag: pan.
- Double-click: reset to the current preset. `F` key: fit.
- Touch: pinch zoom X, one-finger drag moves the cursor, two-finger drag pans, double-tap resets.
- Click: pin a marker (max 4, labelled A–D); markers are vertical lines with value flags; drag to move, Delete to remove.
- Legend: chips at the plot's top-left, one per visible trace group; click toggles visibility, Alt+click solos, hover highlights.
- (P2) Every plot has a `⋯` menu: `Copy as PNG`, `Export CSV (visible traces)`, `Reset view`.

### 4.5 Traces

| Trace | Style |
|---|---|
| Spatial average (per channel) | 2px, channel colour, 100 % |
| Weighted average | 2px, channel colour, dashed 8-3 |
| Individual positions | 1px, channel colour, 35 %; MLP 1.5px 70 %; hovered position 1.5px 100 % with its name in the readout |
| Target | 1.5px `--trace-target`, dashed 6-4 |
| Prediction (after) | 2px channel colour (or `--trace-target`-tinted white for the summed system) |
| Measured before (in Design) | 1px channel colour, 40 % |
| Compare variant B | same as A but dashed 3-3 |
| Room noise | 1px `--trace-noise`, dashed 2-3 |
| Correction filter | 1.5px channel colour; held region dotted |
| Deviation band | `--band-fill` area, ±dB around target |

- **Fade by coherence** (default on, toggle `C`): per-segment opacity from the SNR **at the plot's current smoothing** (engine
  E-37: n_bins·ΣŜ/ΣN̄, not raw per-bin SNR): 100 % at ≥ 20 dB, linear down to 15 % at 0 dB. Applied to magnitude and phase traces; group delay hides low-SNR points instead. The SNR panel shows the real
  numbers, so the fade is a cue, not the only information.
- Drawing: canvas with devicePixelRatio scaling; lines with round joins; traces downsampled to the plotted log grid
  (≥ 2 points per pixel column, min/max preserved) so 2^18-bin data stays fast.

### 4.6 Impulse / ETC view

- X axis in ms; t = 0 is the shared timing reference. Presets: `Arrival` −5…+20 ms, `Room` −20…+500 ms (default),
  `Full` −1000…+1000 ms; for designed filters `Pre-ring` −PRE−50…+100 ms.
- Grid: 1 / 5 / 10 / 50 / 100 ms depending on zoom (aim for 6–10 labelled lines).
- Toggle segmented `IR` / `ETC`. Per channel overlay, same colours.
- Annotations: arrival marker per channel (small triangle on the X axis in channel colour, label `Sub +0.42 ms re L`);
  analysis window (−20…+500 ms) drawn as shaded fades at both ends; noise floor dotted line (ETC).
- For filter IRs: the pre-ringing region (from onset to the main peak) is tinted `--warn-bg` with its metric label.

---

## 5. Safety UX

### 5.1 STOP

- Always in the top bar, right-most, 96×32px (44×44 minimum on touch), fill `--stop`, white `■ STOP` bold, never disabled,
  never hidden, never covered by a dialog (dialogs leave the top bar uncovered; the backdrop starts below it).
- Esc stops from anywhere, including inside text fields and dialogs. Space also stops **while output is active** (captured
  globally and preventDefault-ed so it never activates a focused button).
- On stop: 50 ms fade, then the output band shows `Stopped` for 2 s. A measurement that was stopped is discarded with a toast
  `Measurement P3 stopped — nothing saved`.

### 5.2 Before the first sound (once per session, and after a device change)

Modal "Before any sound", primary focus on the checklist, Start can't be the default button:
```
Before any sound
☐ The amplifier chain is at a safe gain (any DAW, mixer or amp attenuation in place).
☐ A limiter is in the chain (recommended).
☐ Nobody is next to a speaker; hearing protection at hand.
Output: {output device} → channels {list} ({speaker names})
Limit: {active limit} dBFS RMS per channel. Start level: {level} dBFS RMS.
! Output goes straight to this device: any attenuation must come after it.   (shown if no chain gain is entered)
                                         [Cancel]  [I've checked — enable output]
```
- The confirm button is enabled only when the first and third boxes are ticked. The result is recorded in the session
  (timestamp), shown in Setup section 4 as `✓ Checked 12:20`.
- Device change (output or input) or sinkId change resets this. So does an AudioContext that closes or is interrupted/suspended
  without the app asking for it.
- After a page reload the stored ack does **not** re-enable output: the dialog reappears with **all boxes unticked** (never
  pre-ticked), and they have to be ticked again. (Implementation: `SafetyGovernor.arm(deviceKey)`, architecture §5.)

### 5.3 No accidental starts

- Sound starts only from a button whose label states channels, level and duration: `▶ Measure P3 · L R Sub · −40 dBFS · 33 s`,
  `▶ Level check L · −45 dBFS · 30 s`, `▶ 1 s` (Identify, in its row).
- **No keyboard shortcut starts output.** Enter/Space on a focused start button work (accessibility), but the start buttons are
  never auto-focused after navigation, a dialog, or the end of a run.
- Start buttons are disabled with a reason tooltip while: safety checklist not done; audio not open; another output is active;
  DSP still loading (for measurements); level above the cap (impossible, but checked).
- Only one output source at a time. Starting a second stops nothing implicitly: the button is disabled with "Stop the current
  output first".
- Double-click protection: a start button ignores further activations for 1 s.
- Every output has a fixed maximum duration: measurement = its computed length + 2 s tail; level check 30 s; identify 1 s;
  live TF 120 s (extendable by explicit `+60 s`). The app stops itself at the end.
- Switching between views (steps) never starts or stops output; the output band stays visible in every view.
- Page hidden (tab switch, minimised window) during output: **output stops and a running measurement is aborted** (STOP
  isn't visible and timers are throttled; architecture §3.1, AD A-14). On return: banner `Output stopped because the tab was
  hidden — measurement P3 discarded`. Closing or reloading with output active triggers `beforeunload`; the output stops either way.
- No design run and no DSP (Pyodide) load starts while output is active; they queue and start after the output ends. The
  DSP engine preloads during Setup while nothing plays.
- Audio device lost or AudioContext interrupted → output stops, red banner `Output device lost — output stopped`, run discarded.

### 5.4 Output panel and level control

Top bar output panel, idle:
```
○ Output off   Level −45.0 dBFS ▾   Cap −30
```
Active (live band; the whole top bar gets the `--live` bottom border):
```
● PLAYING  L R Sub  −40.0 dBFS RMS  ▕████████░░░░▏ 00:21 / 00:33   [■ STOP]
```
- Channel letters are channel-coloured chips; the progress bar shows elapsed / total; countdown in `--fs-mid` mono.
- `Level ▾` opens the level popover (also embedded in Setup section 4):
  - Horizontal slider −80…−20 dBFS (the scale shows context above the cap; the handle can't go there). The region above the cap is drawn with `--cap-hatch` and a vertical cap line labelled
    `cap −30`. The handle stops at the cap; the numeric field clamps and flashes `--warn` for 600 ms if you type more.
  - Buttons `−6` `−1` `+1` `+3`. Arrow keys ±1 dB, Shift ±3 dB. During a **level check**, raising is limited to +3 dB per
    action, at most one raise per 500 ms (lowering is unlimited). Changes ramp over 50 ms.
  - **Interim (engine has no live gain yet):** any level or trim change during a level check stops it. Inline in the
    level-check row, not as a toast: `Stopped: level changed to −42.0 dBFS. Start again to hear it.` Next to it the start button
    with the updated label, not focused and never auto-restarted. If the engine gets a governed live gain (AE), the +3 dB /
    500 ms rule above applies instead.
  - During a **measurement run** the level is locked (it would change the stimulus): the control is disabled with that reason.
    STOP is the only way to change anything. Identify (1 s) also uses a fixed level.
  - Per-channel trims (0…−20 dB) listed below with channel chips. Effective level per channel shown: `Sub −43.0`.
  - The cap is **not editable in the UI at all** (no Settings field, D-011/D-014); the level can only be set at or below the
    active cap. Next to the cap the profile name `strict` is shown (the only profile, D-033). Widening happens only through the owner's local unlock
    file outside the app (architecture §3.1), and v1's absolute ceiling is −30 dBFS RMS even with the unlock.
- Level-check target guidance next to the mic meter: `Mic −41 dBFS · room −79 → +38 dB above room ✓ · peak −27 ✓` (rough
  guide: ≥ +25 dB above room, peak ≤ −12 dBFS).

### 5.5 Tier A decisions (worker-ui consultation, 2026-12-22)

- STOP looks identical when idle (never dimmed), has `aria-keyshortcuts="Escape"`, and dialog focus traps never block pointer
  clicks on it. The Esc/Space listener is registered once at startup (capture phase) and is never removed. Esc stops even
  during IME composition.
- The output band names the kind: `● PLAYING · Measure P3 [L][R][Sub] −40.0 dBFS RMS ▕bar▏ 00:21 / 00:33`, also
  `· Level check L` and `· Identify Sub`. It has `role="status"` (polite) for started/stopped.
- After a reload or when a session opens, level = min(stored, −45 dBFS). If that lowered it, an inline hint appears:
  `Level reset to −45.0 after reload (was −38.0)` with `Restore −38.0`. Restore only sets the value, never plays. The cap
  clamp always applies.
- The checklist opens from Setup §4 `Run safety check…` or from a `Safety check…` link next to a disarmed start button.
  Initial focus is on the first checkbox, and there is no default button (Enter never confirms). Confirming arms output and
  never starts it.
- Disabled-reason priority for start buttons: audio not open → safety check not done → not allowed by the safety policy
  ({reason}) → another output active → DSP loading (measure only) → level > cap.
- Run state machine: idle → countdown → playing → analysing → review → idle. Esc/STOP in countdown, playing or analysing
  discards the run (`Measurement P3 stopped/cancelled — nothing saved`). In review, Esc never discards; Discard is explicit.
  While in review, the next start button is disabled ("Keep or discard the last result first"). Redo → idle on the same
  position, not focused.

---

## 6. Empty states, errors, shortcuts, responsiveness

### 6.1 Empty states (centered in the main area, icon + one line + one action)

| Where | Text | Action |
|---|---|---|
| Setup, no permission | "Microphone access is needed to list devices by name and to record." | `Allow microphone access` |
| Setup, permission denied | "Microphone access was blocked. Allow it in the address bar's site settings, then reload." | `Reload` |
| Measure, setup incomplete | "Finish setup first: {missing items}." | `Go to Setup` |
| Measure, no positions | "Place the mic at the head position (P1, MLP) and start the first measurement." | focuses the start button **without** activating it |
| Analyze, no measurements | "No measurements yet." | `Go to Measure` |
| Design, < 3 positions | "Design needs at least 3 positions (you have {n}). 5–7 recommended." With 3–4: computes, with `! few positions` on the variant cards | `Go to Measure` |
| Design, DSP loading | "Loading the DSP engine (Python in the browser)… {s} s" with a progress line | — |
| Export, no valid variant | "No variant passes the cut-only check yet." | `Go to Design` |

### 6.2 Errors and warnings

Inline, at the place they concern (section, row, card), never as `alert()`. Format: glyph + one-line cause + one-line fix + action
button. Global, blocking ones additionally as a banner under the top bar. Examples (microcopy):

- `✕ Sample rate is 88 200 Hz. Supported: 44.1, 48, 96 kHz. Change the interface rate (on macOS: Audio MIDI Setup), then Re-open audio.`
- `✕ This session was measured at 48 kHz; the device now runs at 96 kHz. Set the device back to 48 kHz, or start a new session.`
- `✕ Output has 2 channels; the map uses 3. Choose a device with ≥ 3 outputs or disable a channel.`
- `✕ Echo cancellation is on for this input. The browser ignored the request; try another browser (Chrome) or device.`
- `! No arrival on R (SNR < 6 dB everywhere). Check routing, amp and mute, then Redo.`
- `! Sub Q10 17 dB in 30–250 Hz (usable needs 20). Raise the level by 6 dB or use 6 blocks.`
- `! Lag spread 0.8 samples on L (max 0.5). Mic moved? Redo P4.`
- `! Drift 140 ppm, unusually high. Check that both devices run at their nominal rate.`
- `✕ Clock discontinuity in block 2 (dropped/inserted samples). Measurement invalid — Redo P4.`
- `✕ Input clipped (peak 0.99 FS). Measurement invalid — lower the level by 6 dB and Redo.`
- `✕ DSP engine failed to load: {reason}. Reload. If you're offline and Pyodide isn't bundled locally, connect once and reload.`
- `✕ Internal error: the cut-only check failed (+0.31 dB at 11.8 kHz). Export is blocked. This is a bug, not a setting. Please keep the session file.`
  (The design guarantees cut-only by construction; a failed check is a defect, not a user tuning task.)
- `✕ Storage full. Export the session file, then delete old sessions.`
Toasts (bottom-right, 4 s, `--bg-elevated`) only for confirmations ("Saved", "Copied PNG"), never for errors.

### 6.3 Keyboard shortcuts

Shown in a `?` overlay (also from the top-bar `?` icon). Single-key shortcuts are ignored while typing in a field, except Esc.

| Key | Action |
|---|---|
| Esc | **STOP all output**; cancel countdown; close tooltip/menu/dialog |
| Space | STOP (only while output is active) |
| 1–5 | Go to step Setup…Export |
| ? | Shortcuts and glossary |
| [ / ] | Collapse left rail / inspector |
| Shift+1…8 | Toggle channel 1…8 visibility (Alt: solo) |
| , / . | Previous / next position (Measure: select; Analyze: highlight) |
| A | Toggle spatial average |
| I | Toggle individual positions |
| C | Toggle fade by coherence |
| P / G / S | Toggle phase / group delay / SNR panel |
| T | Toggle IR/ETC tab |
| F | Fit view; Shift+F: Full range |
| Q W E R | Range presets Full / Sub / XO / Mains |
| M | Pin marker at cursor |
| Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z | Undo / redo design parameter |
| Ctrl/Cmd+S | Save session file |
| Ctrl/Cmd+E | Go to Export |

No shortcut starts any output.

### 6.4 Responsiveness

| Width | Layout |
|---|---|
| ≥ 1440 | 3 columns (rail 248 / main / inspector 320) |
| 1280–1439 | rail 220, inspector 288 |
| 1024–1279 (small laptop, tablet landscape) | inspector becomes a right drawer (toggle button, `]`), rail stays |
| 768–1023 (tablet portrait) | rail and inspector are drawers; step nav shows numbers + icons only (labels in tooltips); plot stack max 2 panels |
| < 768 (phone next to the mixer) | single column; Measure is fully usable (guidance, meter, start, STOP, result card); Analyze shows magnitude only; Design shows variant cards and metrics read-only; STOP stays in a sticky top bar |

- Touch (`pointer: coarse`): 44px hit targets, tooltips by long-press, dotted terms by tap, no hover-only information (hover
  readout = touch-drag cursor).
- Minimum supported: 360px wide. Landscape phone: same as < 768 with the plot taking full height.
- The STOP button and the output state are visible at every width without scrolling.

---

## 7. Acceptance checklist (UX review at PR time)

- [ ] STOP visible at every width and in every state; Esc stops from inside text fields and dialogs.
- [ ] No path starts output without a labelled start button; no shortcut starts output; start buttons never auto-focus.
- [ ] Safety checklist gates the first sound per session/device.
- [ ] Level can't exceed the cap by slider, field, arrow keys or stored session; raising while playing is rate-limited; the UI can never raise the cap.
- [ ] Every interactive element, term, metric, number, unit, axis label, warning and error text has a tooltip from the central
      table, in every view (D-038); disabled controls say why.
- [ ] Two levels: pro tooltip (short + why) everywhere; `? Explain` opens the help panel at the entry; learn texts exist for
      all required groups (§3.4).
- [ ] Learning mode only adds text (inline learn, plot captions, verdict lines, guide why-line); Pro mode shows none of it.
- [ ] No glossary term appears in visible text without a marker (E2E coverage check per view).
- [ ] Channel colours by role; every status has a glyph and text.
- [ ] Plots: log axis, shared cursor and readout, presets, zoom/pan, fade by coherence with SNR panel.
- [ ] Variant cards show latency, pre-ringing, max cut, max gain (cut-only check), fit; export blocked if max gain > 0 dB.
- [ ] All numbers mono, tabular, U+2212 minus, units dim.
- [ ] Empty and error states as in §6; no `alert()`.
- [ ] 1440×900 shows each step without page scroll; 1024 and 768 layouts work; phone Measure works.

---

## 8. Universal product (D-032) — PARKED

> **Status (D-033, D-034, D-035):** §8.1, §8.2 and §8.6 (profiles, manual-operation confirmation, human level limit) are
> **deferred (D-033)**: there's one profile (strict), the limit is hard-coded, and nothing is built for them. §8.3–§8.5 and
> §8.7 (devices, speaker editor, XO/HP, export groups) are **superseded by the routing editor for D-034**, which follows
> once the architect's data model (architecture §11) is fixed. Nothing in §1–§7 depends on this section. worker-ui doesn't
> implement any of §8.

einmessen is setup-agnostic. The development test setup (channels 1–3, −35 dBFS, 2.1, 200 Hz / 22 Hz) is only
the **automation profile** for agent tests and an *example* elsewhere. Sections 1–7 stay valid; where they show owner values,
read them as examples. Until §11.5 is decided, worker-ui keeps building §1–§7 against the current contracts.

### 8.1 Safety profile display — deferred (D-033)

- A profile chip sits in the top bar left of the output panel, always visible:
  - `⚙ Automation profile` (outline `--text-dim`). Tooltip: "Strict test limits: {device rule}, channels {list}, ≤ {cap} dBFS
    RMS, pink noise only. Active because: {automated browser detected | test flag in URL | manual operation not confirmed}."
  - `● Manual operation` (outline `--primary`). Tooltip: "You confirmed you're operating einmessen yourself, for this page
    load only. Limits: soft {−30}, ceiling {−20}."
- While the automation profile is active and the reason is only "not confirmed", Setup §1 and §4 show an info row: `Automation
  profile: output is limited to the test setup. Operating this yourself? Confirm under "Who is operating?" (Setup §1).`
- If `navigator.webdriver` or the harness flag is set, the manual-operation option doesn't exist in the UI (not just disabled):
  the info row reads `Automated browser — the automation profile is fixed for this page.`

### 8.2 Manual-operation confirmation (before audio opens) — deferred (D-033)

The profile latches automation → product **once per page load, and only before `adapter.open()`** (architecture §11.3, AD
DS32-2). For that reason the confirmation is no longer a box in the before-any-sound checklist (which comes after open). It's
a step in Setup §1 *Audio devices*, directly above `Open audio`, where the profile also decides which devices are allowed.
The before-any-sound checklist (§5.2) stays as it is.

Shown only when manual operation is possible (build flag on, no `navigator.webdriver`, no harness flag). If the build flag is
off (`PRODUCT_PROFILE_AVAILABLE = false`, AD DS32-1), the block doesn't exist, and the info row reads `Automation profile —
manual operation isn't enabled in this build.`

```
Who is operating?
☐ I'm operating einmessen myself (this isn't an automated test).
[ Switch to manual operation ]                         ← variant A (box alone)
[ Verify with Touch ID / Windows Hello… ]              ← variant B (WebAuthn, owner question Q2)
Automation profile stays active until you confirm. A reload returns to it.
```
- The box is required in both variants and is never pre-ticked or persisted. The button stays disabled until it's ticked.
- **Variant A:** the button latches the product profile.
- **Variant B:** the button opens the OS dialog (platform authenticator, user verification required). Success latches it.
  Cancel or failure shows `Not verified — still in the automation profile.` with the box unticked again. The UI states:
  - No platform authenticator: `Manual operation needs Touch ID or Windows Hello on this device. Not available here.` The
    button is disabled with that reason, and there's no fallback unless the owner decides one.
  - First use (no credential registered yet): the button reads `Register this device for manual operation…` and creates
    the credential (OS dialog). Then the normal verify follows right away. The stored credential id selects nothing; it only
    says which credential to ask for.
- **Audio already open** (opened under automation): the button label adds `· reopens audio`. On success:
  1. If output is active, the button is disabled with "Stop the current output first".
  2. Otherwise a banner `Reopening audio under manual operation…`. The adapter closes and reopens with the product profile.
     Then the result row is updated, and the before-any-sound checklist is required again.
- After the latch: the profile chip turns to `● Manual operation`, the block collapses to `✓ Manual operation (this page
  load) — verified 12:20` (variant B) or `confirmed 12:20` (variant A). There's no way back except a reload.

### 8.3 Setup: devices

- Output and input are free choices from the device list, with no pre-selection on first use. Each option shows its label and,
  after opening, its channel count.
- The session stores output label + channel count. On reopen, a mismatch is blocking: `✕ This session was set up on "{label}"
  ({n} outputs). The selected device is "{label2}" ({m} outputs). Choose the original device, or Use this device (re-checks
  speakers and the safety check).` Never a silent fallback.

### 8.4 Setup: speakers (topology editor, replaces the channel map table)

- **Template** picker first: `2.0 stereo`, `2.1`, `L C R + Sub`, `Mono + Sub`, `Custom`. It fills the table starting at
  output 1, and everything stays editable.
- Table, one row per speaker (not per device output):

| Column | Content |
|---|---|
| Name | free text, unique (e.g. `L`, `R`, `Front fill`); validation inline |
| Output | select of the device outputs; outputs already used are disabled |
| Kind | `main` / `sub` (segmented) |
| Group | free text with suggestions (`Mains`, `Sub`, existing groups); one export file per group |
| Trim | 0…−20 dB |
| Ref | radio: the timing-reference main (exactly one; default the first main) |
| Identify | `▶ 1 s` |

- `+ Add speaker`, row drag handle for order (order = channel order in exported multichannel files), `⋯` remove.
- Colours: names `L`, `R`, `C`, `Sub` keep their fixed colours (§2.3). Other mains take the next free colour in the order
  `--ch-fill-l`, `--ch-fill-r`, `--ch-c`, `--ch-sub2`, `--ch-other`, and subs take `--ch-sub` / `--ch-sub2`. Name + colour
  chips everywhere, as before.
- Inline validation (blocking, ✕ in the row): duplicate output, duplicate name, no main, output beyond the device, more than
  one sub group (v1: "Several independent subs come later. Put all subs in one group.").
- Below the table: `{n} speakers → {r} run(s) per position · {duration}`. With more than 7 speakers: `2 runs per position,
  each includes the reference {name}`. The tooltip states the cross-run timing accuracy **[AE]**.

### 8.5 Crossover and sub high-pass for any system

- Both are Design parameters (inspector *Crossover*, *Sub*), with example presets. Without a sub, the crossover group is hidden
  and `No sub: mains run full range` is shown.
- **Suggestion from the measurement:** next to each field, a chip `Suggested 160 Hz` with tooltip giving the rule and the data
  ("mains −6 dB re their 1–2 kHz level at 125 Hz, averaged over positions" **[AE rule]**) and a `Use` button. On the plot,
  the suggestion appears as a ghost marker. Nothing is ever applied automatically.
- Bands (assessment, correction) show `auto (from XO 200 Hz)` and follow the crossover/HP. Editing one switches it to
  manual, with the modified dot and a "back to auto" reset.

### 8.6 Level for humans (product profile) — deferred (D-033)

- Start level −45 dBFS RMS per channel. After a reload, min(stored, −45) (§5.5).
- **Limit** (what the slider can reach) starts at the soft limit −30. Above it, the slider track is drawn in two zones:
  `needs unlock` (light hatch) up to the ceiling, and `never` (dense `--cap-hatch`) above it.
- **Raising the limit** is a separate action from setting the level. It's only possible while no output is active. Button
  `Raise limit…` opens an inline panel:
  ```
  Raise the output limit for this page load
  New limit  [ −24 ] dBFS RMS        (max +6 dB per step, ceiling −20)
  [ Hold to raise to −24 ]  (hold 1.5 s; progress fills the button)
  ```
  The typed value is required (no default above the current limit), and the hold button shows the exact number. Releasing
  early does nothing. Each further step needs the same action.
- After raising, the profile chip and the output panel show `Limit −24 (raised)` in `--warn` until reset. The limit resets to
  the soft limit on reload, on a device change and when a new session opens, with a hint `Limit reset to −30`. It's never
  persisted.
- Agreed with the rules from before: raising the *level* while playing stays limited to +3 dB per action (level check only),
  and the level is locked during measurement runs.

### 8.7 Export with generic groups

- Grouping select: `By speaker group` (default; groups from Setup), `One mono file per speaker`.
- Files: `FIR_<variant>_<group>.wav`, with group names made filename-safe (preview shows the result). Each multichannel file
  lists its channel order: `ch1 = L (out 1) · ch2 = R (out 2)`.
- **Gains statement**, always two lists, worded generically:
  - `Contained in the files`: correction, crossover, alignment delay, polarity.
  - `Your playback system must provide`: make-up gain proposal per group, the measurement-time chain gains, the sample rate
    (48 kHz), the latency per file.
- **Playback notes** (optional, per group): a free text field plus `Insert example ▾` (e.g. "If your system averages the inputs of a
  shared driver instead of summing them, add +6 dB on that driver"). There's none by default. Notes go into `meta.json` and `README.txt`.
- Wording rule: never name a specific DAW, interface or mic as the expected setup. Say "your playback system", "your
  interface", "your mic". Specific products appear only as labelled examples.

---

## 9. Setup: speakers & routing editor (D-034) — DRAFT sketch

Data model: architecture §11.2 `Topology` (inputs, drivers with `band.low/high`, routes, `refDriver`, `timingRefDriver`,
`validateTopology()` → `TopologyIssue[]`). This replaces the channel map (§1.4 item 2) and §8.3–§8.5/§8.7 once it's scheduled.
Until then §1.4 stays as is. Priorities: matrix + driver table + validation **P0**; band strip **P1**; dragging band edges
**P2**.

### 9.1 Layout

Setup section 2 becomes **Speakers & routing**: one card, full main width, three parts stacked.

```
Template [2.1 — L/R mains + shared sub ▾]      2 inputs · 3 drivers · 1 run per position · timing ref Main-L      ✓ valid
┌ Drivers ───────────────────────────────────────────────────────────────┬ Inputs ──────────┐
│    Name     Out  Low (HP)            High (LP)           Trim  Group  ⏱ │  L      R        │
│ ■ Main-L    1    ⇄ XO1 200 Hz        open                0.0   Mains  ◉ │ [0.0]   ·        │
│ ■ Main-R    2    ⇄ XO1 200 Hz        open                0.0   Mains  ○ │  ·     [0.0]     │
│ ■ Sub    Σ  3    ⛨ HP 22 Hz LR8 min  ⇄ XO1 200 Hz        0.0   Sub    ○ │ [0.0]  [0.0]     │
│ + Driver                                                    ▶ 1 s each  │ + Input          │
├─────────────────────────────────────────────────────────────────────────┴──────────────────┤
│ Inputs:  L  ref [Main-L ▾]      R  ref [Main-R ▾]                                          │
├────────────────────────────────────────────────────────────────────────────────────────────┤
│ Band strip (log f 20 Hz–20 kHz), one lane per input:                                       │
│ L  ▕Sub ████████▏▕Main-L ███████████████████████████████████████████▏                      │
│ R  ▕Sub ████████▏▕Main-R ███████████████████████████████████████████▏                      │
└────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Driver table** (left): one row per driver, 28px rows, mono numbers. Columns: colour swatch (click → picker of the 8 palette
  colours), Name (unique), Σ badge if shared, Out (select of the device outputs; used ones disabled), Low (HP), High (LP),
  Trim (0…−20 dB), Group (free text with suggestions; export grouping), ⏱ timing-reference radio (exactly one), `▶ 1 s`
  Identify (in the row's `⋯` and as a hover button; safety rules §5.3 apply). Row drag handle = export channel order.
- **Routing matrix** (right, aligned to the driver rows): one column per input. A cell is empty (`·`, no route) or shows the
  route gain in dB in a bordered field. Click or Space on an empty cell creates a route at 0.0 dB; typing edits the gain;
  Delete/Backspace removes the route. Column header = input name, editable on double-click.
- **Inputs bar**: per input, its alignment reference driver (`ref`, select from the drivers it routes to).
- **Band strip** (P1): one lane per input on a log-f axis (same ticks as §4.1). Each routed driver is a bar from its low to its
  high crossover in the driver colour, with slanted ends whose steepness reflects the order. Gaps and overlaps beyond the AE
  threshold are hatched in `--warn` with a label (`gap 125–200 Hz`). Hovering a bar highlights its row; clicking an end opens
  that crossover field.

### 9.2 Band edges: shared crossovers and protection filters

Model (architecture §11.2): band edges are objects of their own, `edges[] = {id, kind: crossover | protect-hp | protect-lp,
fcHz, type, order, phase}`. A driver's `band.low/high` reference an edge or are open.

- **Crossover edge (⇄)**: one shared object, the upper edge of the lower driver(s) and the lower edge of the upper driver(s).
  It's shown in both cells with the same short name and number: `⇄ XO1 200 Hz`. Hovering one cell highlights every cell that
  uses the same edge (and its marker in the band strip). Editing it edits it for all of them, so the neighbours can't disagree.
  The popover says so: `Shared by Main-L, Main-R (low) and Sub (high).`
- **Protection edge (⛨)**: a driver's own HP or LP without a neighbour, e.g. the sub's 22 Hz: `⛨ HP 22 Hz LR8 min`.
- Popover: `Frequency [200] Hz · Type Linkwitz-Riley · Order [2|4|8] · Phase [zero|minimum]`, plus the edge kind. Actions:
  `Open (no filter)`, `Use existing crossover ▾` (link this cell to an existing ⇄ edge), `New crossover`, `Make protection
  filter`. Type is read-only while `lr` is the only type. Unlinking a shared edge from one cell asks `Split XO1? Sub keeps
  200 Hz as its own edge.` with Cancel as the default.
- Phase tooltip states the consequence: zero = linear phase after pre-delay, pre-ringing, no phase rotation; minimum = no
  pre-ringing, phase rotation at the crossover.
- The edges list appears as a compact third part under the inputs bar: `XO1 200 Hz LR4 zero · used by 3 · HP 22 Hz LR8 min
  (Sub)`. Each entry opens the same popover.
- One source of truth: the same edges appear in the Design inspector (*Crossovers*). Editing either place updates both, and the
  design marks itself stale (↻).
- **Route gain** affects the prediction, alignment and level, so changing it marks the design stale like any design parameter.
  The level is common per **connected group** of the routing graph (inputs and drivers linked by routes), not per input; the
  inputs bar shows groups as `Level group A: L, R, Main-L, Main-R, Sub` (tooltip `term.level-group`).

### 9.3 Templates

`2.0 stereo` · `2.1 — L/R mains + shared sub` (example values 200 Hz / 22 Hz) · `2-way stereo` (woofer + tweeter per
side) · `2-way stereo + shared sub` · `L C R + shared sub` · `Custom (empty)`. A template fills drivers on outputs 1…n,
creates inputs and routes, sets refs and the timing reference. Applying a template over an existing topology asks
`Replace the current routing (3 drivers, 2 inputs)? Measurements of drivers that disappear stay in the session but are
excluded.` with Cancel as the default.

### 9.4 Validation display

`validateTopology()` issues attach to the entity, and to the field if given:

| Code | Where | Text |
|---|---|---|
| `duplicate-name` | name cell ✕ | Name already used by another {input/driver}. |
| `duplicate-output` | Out cell ✕ | Output {n} is already used by {driver}. |
| `output-out-of-range` | Out cell ✕ | Output {n} doesn't exist on this device ({m} outputs). |
| `unknown-ref` / `ref-driver-not-routed` | ref select ✕ | Reference driver must be one this input feeds. |
| `input-unrouted` | input header ! | {input} feeds no driver. |
| `driver-unrouted` | row ! | {driver} gets no input; it won't be designed. |
| `timing-ref-missing` | ⏱ column ✕ | Pick one driver as the timing reference for measurement runs. |
| `band-invalid` | edge cells ✕ | Low edge must be below the high edge. |
| `xo-mismatch` | edge cells ✕ | These drivers should share one crossover here. Link them to the same ⇄ edge. |
| `band-gap` | band strip ! (warning > ⅓ oct; info ⓘ below) | Gap {f1}–{f2} Hz between {a} and {b} for input {input}. |
| `band-overlap` | band strip ! (warning > ⅓ oct; info ⓘ below) | {a} and {b} overlap {f1}–{f2} Hz for input {input}. |
| `shared-driver` | Σ badge (info) | Fed by the sum of {inputs}. Your playback system must sum them (see export notes). |
| `duplicate-id` | summary only | Internal error: duplicate id. Please keep the session file. |

- Severities: error ✕ (blocks), warning ! (shown), info ⓘ (shown in the row tooltip and the summary count, not highlighted).
  Issues on an edge (entity `edge`) mark every cell that uses it.
- Summary at the card's top right: `✓ valid` or `2 errors · 1 warning — measurement blocked` (click jumps to the first issue).
  Errors block Measure and Design (their start buttons give this as the disabled reason). Warnings don't.
- Below the table: `{n} drivers → {r} run(s) per position · every run includes {timing ref}` (more than 7 drivers → several
  runs; the tooltip names the AE merge check).

### 9.5 Keyboard

The table and matrix form one grid. Arrows move between cells, Enter edits, Esc leaves edit mode (and still stops output,
§5.1), Space toggles a route in a matrix cell, Delete removes a route, Ctrl/Cmd+D duplicates a driver row.

### 9.6 Effect on other steps

- Measure, Analyze and Design use **drivers** where §1–§7 say "channels" (names and colours from the driver table). Analyze
  gets an extra `Per input (summed)` trace option that shows each input's predicted sum over its drivers (P1).
- Design: the *Sub* group becomes *Alignment*, one block per input listing each driver's delay and polarity relative to the
  input's ref driver. Shared drivers show one value, scored over all inputs that feed them. The variant cards show latency per
  driver group.
- Export: grouping = by driver group (default) or mono per driver. Each multichannel file lists its channel order. Shared
  drivers get the summing statement from meta.json: `Feed {driver} with Σ(input × gain). If your system averages instead of
  summing, add +20·log10(n) dB.`

### 9.7 Tooltip texts (go into §3.3 together with the implementation, so the glossary test stays green until then)

| Key | Term | Short | Why |
|---|---|---|---|
| `term.input` | Input | A programme channel coming into the system, e.g. L, R or C. | Alignment and level are per input, across the drivers it feeds. |
| `term.driver` | Driver | One physical output and the speaker (or way) it drives. Measured and filtered on its own. | Every driver gets its own correction within its band. |
| `term.route` | Route | Connects an input to a driver, with a matrix gain in dB. | One input can feed several drivers (ways); one driver can take several inputs. |
| `term.shared-driver` | Shared driver (Σ) | A driver fed by the sum of several inputs, e.g. one sub for L and R. | Gets one delay/polarity, scored over all inputs that feed it. |
| `term.band` | Band | A driver's working range between its low (HP) and high (LP) crossover. | Correction and assessment bands follow it unless overridden. |
| `term.xo-low` | Low crossover (HP) | High-pass at the bottom of the driver's band. Open = none. | Protects the driver and hands the range below to another driver. |
| `term.xo-high` | High crossover (LP) | Low-pass at the top of the driver's band. Open = none. | Hands the range above to another driver. |
| `ctl.xo-phase` | Crossover phase | zero: linear phase after pre-delay. minimum: no pre-ringing, phase rotation. | Zero sums without phase rotation but adds latency and pre-ringing. |
| `term.ref-driver` | Reference driver | The driver of an input that the input's other drivers are aligned to. | Usually its widest-band driver. |
| `term.timing-ref-driver` | Timing reference (⏱) | Driver included in every measurement run, so runs share one time axis. | Needed when more than 7 drivers are measured in several runs. |
| `ctl.route-gain` | Route gain | Matrix gain of this input → driver route, in dB. Default 0. | Separate from the driver trim, which is a measurement-time offset. |
| `term.driver-group` | Group | Drivers with the same group are exported as one multichannel WAV. | Match how your playback system loads filter files. |
| `term.crossover-edge` | Crossover (⇄) | One shared filter edge: the top of the lower driver and the bottom of the upper one. | Shared, so neighbours can't disagree. Editing it changes both. |
| `term.protect-edge` | Protection filter (⛨) | A driver's own high- or low-pass with no neighbour, e.g. a sub's 22 Hz HP. | Keeps energy the driver can't reproduce out of the filter. |
| `term.level-group` | Level group | Inputs and drivers linked by routes. They share one target level. | Linked drivers must meet at the same level, or the sum fails. |
| `ctl.template` | Template | Fills drivers, inputs and routes for a common layout. Everything stays editable. | Faster than building the matrix by hand. |

---

## 10. Dashboard and flexible workflow (owner request 2026-12-22) — concept v1.8 (owner answers D-039)

Owner (verbatim): *"I think there needs to be some sort of dashboard view. Definitely needs to include an SPL meter, needs to
display spectrum as seen by the measurement microphone, the spectrum of the audio input, visualization of target curve, etc.
And while a wizard type of workflow is good, there also needs to be flexibility in the workflow."*

Confirmed by the audio engineer (metrology) and the architect (data flow, architecture §13). Owner answers (D-039):
- The dashboard is its own story, **US-010**, alongside US-002. Dual-channel live TF stays US-007. Both share the
  live-analysis worker `src/engine/live/`.
- SPL in three steps: relative dBFS (P0) → indicative SPL after the REW check together with the owner (P1) → calibrator (P2).
- The programme input is just an input device + channels chosen in Setup. The UI never names or assumes a specific device,
  DAW or virtual/physical distinction.
- Verify mode: build now (P1); live use only with the owner present.
- DIN 15905-5 preset: yes (P1). Mic − programme difference: yes (P1, before US-007).
- Raw recordings of superseded takes are dropped automatically; results stay. `Pin take` keeps the raw data.

### 10.1 Persona and scenarios

**Persona.** A system or FOH engineer who knows Smaart, REW or SysTune. Habits that matter here:
- The **SPL meter is always on screen** (noise limits, hearing, the band's requests), usually LAeq over a period plus peak.
- **RTA** during soundcheck and the show: where's the room ringing, what's the mic hearing vs what the desk sends.
- **Transfer function + coherence** to align and EQ; captures/snapshots to compare "before / after / last time".
- **Non-linear work:** measure, look, change one delay or one crossover, re-measure one position, compare, repeat. Nobody
  goes through a wizard twice.
- Under time pressure, at arm's length, often with the laptop on a road case next to the desk.

**Scenarios and what must be visible at the same time:**

| # | Scenario | Steps | Visible together |
|---|---|---|---|
| S1 | **Unfamiliar room, full setup** (1–3 h before doors) | devices → routing → level → 5–7 positions → design → export → load into processor → verify | guidance, mic level/SPL, output state + STOP, position quality, then response + target + prediction |
| S2 | **Quick re-check** (same venue/PA, session reopened) | identify drivers → measure MLP only → compare against the stored take → decide whether to redesign | SPL, new take vs old take vs target, staleness of the design and of exported files |
| S3 | **Before / after** | measured average (before) → predicted (after) → verified (after, measured through the loaded filters) | three traces + target on one plot, deviation numbers, active variant + latency |
| S4 | **Tweak a single driver** (sub delay, one crossover, one trim) | change a parameter → prediction updates → A/B against the pinned reference | parameter field, prediction, reference, metrics delta (fit, latency, pre-ring) |
| S5 | **Re-measure one position** (P4 was noisy) | re-measure P4 → new take replaces the old in the average → design ↻ → recompute → compare | position grid with grades + take count, stale badges, before/after of that position |
| S6 | **Soundcheck / show, no stimulus** | app plays nothing; it only listens | SPL (LAeq period, LCpeak), mic RTA vs programme RTA, mic input meter |

Derived rule: **SPL, mic level, output state/STOP and design staleness are visible on every view** (top bar + status bar);
the dashboard adds the large versions plus RTA and response.

### 10.2 Dashboard view

Route `#/dashboard`, nav entry `0 Dashboard` left of `1 Setup`, key `0`. It's the default view when a session
with a complete setup opens (otherwise Setup). It produces no sound. The only output-related control is STOP, plus (P1) one
labelled re-measure button (§10.2.6) that follows all §5.3 rules.

**Layout at 1440×900** (main area ≈ 1440 × 830 px, rails collapsed by default on this view):
```
┌ SPL ───────────────────────┬ Meters ──────────────────────────┬ Status ───────────────────────────┐
│  LAeq −33.8 dBFS(A) since  │ Mic in    ▕██████░░░░▏ −31.2 dBFS │ ○ Output off   strict · cap −35   │
│  reset · relative          │ Programme ▕████░░░░░░▏ −24.0 dBFS │ 48 kHz · Cal ✓ (Sens −1.37 dB)    │
│  LAS −31.0  LCpeak −12.3   │ Out (last run) L −40 R −40 S −40  │ Variant DJ · latency 500 ms       │
│  [A C Z] [F S] [Reset Leq] │ Clip: none                         │ Design ✓ current · Export ↻ older │
├────────────────────────────┴──────────────────────────────────┴────────────┬ Positions ───────────┤
│ RTA  [1/3 ▾] [Slow ▾] [Mic ✓] [Programme ✓] [Diff] [Peak] [📌 Snapshot]      │ ★P1 ● ● ●  2 takes  │
│ 20 Hz … 20 kHz, dB SPL (or dBFS), mic = solid white, programme = dashed lilac│  P2 ● ● ◐           │
│                                                                              │  P3 ● ● ●           │
├──────────────────────────────────────────────────────────────────────────────┤  P4 ◐ ● ○  ↻ redo?  │
│ Response  [Input: L ▾] [Measured avg ✓] [Predicted ✓] [Verified] [Target ✓]  │  P5 — — —           │
│ measured average (thin), predicted for the active variant (bold),            ├ Last run ───────────┤
│ target (dashed white), verified (dotted), SNR band below                     │ P3 · 12:41 · good   │
│                                                                              │ Q10 L 41 R 39 S 33  │
└──────────────────────────────────────────────────────────────────────────────┴─────────────────────┘
```
Heights: top tiles 132 px; RTA 300 px; response 330 px; right column 280 px wide. The RTA and response panels share a log-f axis
and cursor (§4.3); their readouts show both.

**Smaller sizes:**
- 1280–1439: same grid, right column 240 px.
- 1024–1279: right column moves below the response panel; tiles stay in one row.
- 768–1023 (P1): SPL and status tiles in one row (sticky), meters collapse into the SPL tile, RTA and response stacked full
  width, positions below.
- < 768: P2.

#### 10.2.1 SPL tile

- **Big number** (`--fs-hero`, 44 px on this tile): `LAeq since reset`. Next to it, smaller: `LAS` and `LCpeak max`. Each
  figure is clickable to swap it into the big slot.
- Controls: weighting `A | C | Z`, time `F | S` (Fast 125 ms / Slow 1 s), Leq period select `since reset | 1 | 5 | 15 | 30 |
  60 min` (sliding), `Reset` (resets Leq and peak max; one-click undo for 10 s in the tile). Preset `DIN 15905-5` (P1):
  LAeq,30 min rolling (reference ≤ 99 dB(A)) + LCpeak (≤ 135 dB(C)), with the note `At the mic position, indicative — not a
  compliance measurement.`
- **Calibration state is part of the number, never only colour:**
  - **P0: relative only.** Unit `dBFS(A)` / `dBFS(C)` / `dBFS(Z)` with the caption `relative — no SPL calibration`. Never shown as
    dB SPL, even with a cal file. (The dBFS→SPL formula from the Sens Factor isn't verified yet: sign convention, nominal
    sensitivity, gain setting, RMS convention.)
  - **P1: indicative SPL** from the cal file's sensitivity, enabled only after the AE has verified the formula against REW
    (engine-spec open item). Unit `dB(A)` etc. with the caption `indicative SPL ±2 dB — not a class 1/2 meter`.
  - **P2: calibrator** `Calibrate with 94 dB @ 1 kHz…`; takes precedence over the Sens Factor and shows `calibrated 12:05`.
- Weighting runs on the audio thread (time-domain IIR, as needed for F/S and LCpeak). At 44.1 kHz the A/C curves are
  approximations above 10 kHz; the tooltip says "indicative".
- (P1) Sparkline of the big figure over the last 10 min, and an optional user limit (`Warn above 99 dB(A) LAeq 30 min`) that
  turns the tile border `--warn` with the text `above limit`. It's only a display, the app has nothing to do with the PA's level.
- The status bar on every view shows a mini readout `LAS 87.4 dB(A)` (P1), clickable to the dashboard.

#### 10.2.2 Meters tile

- Mic input: RMS bar + peak tick + numbers, clip indicator (latched until clicked).
- Programme input (if configured): the same.
- Output: during playback the live level per driver; otherwise `last run` levels, greyed.

#### 10.2.3 Status tile

Output state (mirrors the top-bar band), profile and cap, sample rate, cal state, active variant + its latency per group,
**staleness summary**: `Design ✓ current / ↻ stale / ✕ invalid` and `Export ✓ matches design / ↻ older than design`. Each
line is clickable to the view where it's resolved.

#### 10.2.4 RTA panel

- Labelled `FFT RTA` (no IEC 61260 claim). Fractional-octave band power summed from a Hann-windowed FFT (pink noise reads flat),
  default `1/3 oct`, options `1/6 · 1/12 · 1/24`. Averaging on band powers: `Fast 125 ms · Slow 1 s · Infinite (since reset)`,
  frame hop ~20 ms. Display as line (default) or bars (1/3 oct only).
- **Resolution limit:** a band must be at least 2 × the window's ENBW wide. With the engine's multi-resolution FFT, the valid
  lower limits at 48 kHz are 1/3 oct ≥ 10 Hz, 1/6 ≥ 19 Hz, 1/12 ≥ 38 Hz, 1/24 ≥ 76 Hz (scaled with the rate). Below that,
  bands are merged and drawn greyed with the axis label `resolution-limited`. Never fake detail.
- Traces: **mic** (`--trace-mic`, solid) and **programme input** (`--trace-programme`, dashed). Both are optional, and both use
  the same level reference.
- `Diff` (P1): mic − programme, magnitude only, as a ratio of **long-averaged** power spectra. It's enabled only with
  averaging `Slow` or `Infinite` and ≥ 10 s of data, and smoothed to at least 1/6 oct. Bands where the programme is less than
  10 dB above the mic noise floor are hidden. Label on the trace: `≈ magnitude from programme (power ratio) — no phase, no
  coherence, biased by room noise and reverb`.
- `Peak` hold per band (thin, 50 % opacity), cleared by `Reset`.
- `Snapshot` (P1): freezes the current traces as a named capture (`Snap 12:44`), up to 8, listed as legend chips (toggle,
  rename, delete). They're stored in the session.
- **Target overlay on the RTA** only in `Diff` mode or with `Reference: pink noise` selected, as **shape only, level-matched**
  (median of measured − target over 500 Hz–2 kHz), at most 1/3-oct resolution, labelled `target shape, level-matched`.
  Otherwise the toggle is disabled with the reason "The programme's own spectrum would dominate; use Diff or pink noise".
- Y axis: `dBFS` (P0), `dB SPL` once SPL is enabled (P1); 60 dB window, auto-follow (slow) or fixed.
- Programme input = an **input device + channels chosen in Setup** (one or two channels), like any other device. einmessen
  doesn't know or care whether it's physical or virtual. If the same device is also the output device, Setup shows
  `ⓘ This device is also your output. Pick programme channels that carry your mix, not einmessen's test signal.`

#### 10.2.5 Response panel

- The Analyze plot wrapper with defaults: selector `Input: {name}` (summed system over its drivers) or `Driver: {name}`.
- Traces: measured spatial average (before, thin), **predicted** for the active variant (bold), **target** (dashed white),
  **verified** (P1, dotted, from verify measurements, §10.3.5), the pinned **reference** variant (P1, thin dashed). SNR band
  below (§4.2).
- Deviation readout in the panel header: `Predicted vs target ±1.5 dB · Verified vs predicted ±0.9 dB (35 Hz–12.5 kHz)`.
- A stale design shows its traces at 50 % with `↻ out of date — Recompute` in the header (a button that only recomputes,
  never plays).

#### 10.2.6 Positions column

- The same grid as Measure (★ MLP, ◎ cluster, per-driver grade glyphs, take count), plus `Last run` details.
- Click → selects the position in Analyze/Measure. (P1) a `▶ Re-measure P4 · L R Sub · −40 dBFS · 33 s` button under the
  grid. It is **never** a single click on the grid itself: the labelled button follows §5.3, and the run state machine (§5.5)
  shows on the dashboard as a compact progress bar in the Last-run card.

#### 10.2.7 Live analysis rules

- Runs whenever audio is open, idle or during measurements, and never produces output. It runs in its own live-analysis
  worker, so it can't disturb recordings and post-run analysis can't stall the meters. The programme input has no route to any
  output (an analysis worklet with 0 outputs).
- During a measurement run SPL and both RTAs keep running (you see the stimulus level).
- Updates ≤ 20 Hz, latest value only, outside the store. A hidden tab pauses the display (and stops output as before).
- Programme input: up to 2 channels on macOS (select). One mic permission covers both inputs.

### 10.3 Flexible workflow

#### 10.3.1 Free navigation, wizard as guidance

- Every view is reachable at any time (nav, keys 0–5). Views never block. Missing inputs show the empty state of §6.1.
- The **Guide strip** (§1.3) stays the wizard: it always names the next useful step for the primary path, and it can be
  dismissed. `Guide ▸` in the nav re-opens it.
- New: **"Do this next" per scenario** in the Guide strip menu: `Full setup (S1)`, `Quick re-check (S2)`, `Verify filters (S3)`.
  Choosing one changes only the guidance texts, never the data.

#### 10.3.2 Takes per position

- Re-measuring a position creates a **new take**; the newest good take is active, and older takes are kept as `superseded`.
- Position row: `P4 · 2 takes`. The `⋯` menu has: `Compare takes` (overlay in Analyze), `Use this take` (restore), `Delete take`
  (undo for 10 s).
- Checks on a new take (AE):
  - different rate, cal file, routing or chain gains than the session → refused: `✕ Setup changed since the other takes
    ({what}). Re-measure all positions or restore the setup.`
  - level vs the previous take of the same position (timing-ref driver, 1/3 oct, 500 Hz–2 kHz) differs by > 1 dB →
    `! P4 is {x} dB {louder/quieter} than its previous take. Chain gain or mic changed?`
  - from a different audio session (new device/AudioContext, or > 24 h apart) → `ⓘ Takes from different sessions.`
- **Raw recordings of superseded takes are dropped automatically** when a new take becomes active; their results (transfer
  functions, SNR, timing) stay, so they can still be compared and restored. `Pin take` (in the `⋯` menu, shown as 📌 in the
  row) keeps a take's raw recording. Settings shows the used storage quota.
- A restored take without its raw recording works for the design as before. Only re-analysis with a newer engine needs the
  raw data: `Re-analyse` is then disabled with the reason "Raw recording was dropped; pin takes to keep it".

#### 10.3.3 Current / stale / invalid

One dependency chain, one vocabulary, the same badges everywhere (§2.4):
`Setup (devices, rate, routing, cal) → Takes → Analysis → Design variants → Exports`

| State | Meaning | Badge | What happens |
|---|---|---|---|
| current | computed from the current inputs | `✓` or none | — |
| stale | inputs changed; can be recomputed | `↻` + "out of date" | Analysis/design recompute automatically when idle (debounced, never while output plays); exports can't be recomputed, so they stay `↻ older than design` until exported again |
| invalid | can't be used as is (rate changed, driver removed, take invalid, topology error) | `✕` + reason | excluded from averages/designs, with a one-line fix |

- Every stale/invalid badge has a tooltip saying **what changed** (`Design ↻: P4 re-measured 12:51, sub XO 200 → 160 Hz`).
- Exports remember the design fingerprint (IDB store `exports`), so the Export view and the status tile can say `Files
  exported 12:20 are older than the current design`. The dependency states are selectors (architecture §13).

#### 10.3.4 Undo and comparison

- Undo/redo (Ctrl/Cmd+Z) covers design parameters (§1.7), routing edits, exclude/include and delete of positions/takes, and
  snapshot deletion. Measurements themselves aren't undone, but their deletion is.
- **Pin as reference** (P1) in Design: freezes the current result of a variant as `Ref` (params + result). After that every
  metric shows its delta to the reference (`Fit ±1.5 (Ref ±1.8)`), and the response panel draws `Ref` thin dashed. One
  reference per variant; `Unpin` clears it.
- `Duplicate variant` stays the way to keep two versions permanently.

#### 10.3.5 Verify measurement (P1, build now; live use only with the owner present)

- In Measure, a mode switch `Measure | Verify`. Verify = the user has loaded the exported filters of a variant into their
  playback system and measures through it.
- **What plays where:** the stimulus goes to the playback system's **inputs** (L, R, …), not to the drivers, because the
  user's system runs the filters and the routing. Verify mode therefore shows its own feed map: `Feed L → out {n}, R → out {m}`
  (outputs of the chosen device that reach the playback system's inputs). Same stimulus, same safety rules, same checklist.
- Default: **each input on its own** (L alone, then R alone). `L+R together` is an option with the note `At one point L+R shows
  HF comb filtering that isn't a filter error.`
- The checklist adds `Filters loaded: {variant} in your playback system` (checkbox), because the chain changes.
- Verify takes are tagged with the variant, never used in the design, and shown as `Verified` traces (dashboard, Design,
  Analyze). Per position the card shows:
  - `Verified vs predicted ±{x} dB (1/3 oct, level-aligned at 500 Hz–2 kHz, {f1}–{f2})`. Guide ±1.5 dB at 35 Hz–12.5 kHz; dips
    the design flagged as nulls are excluded and drawn hatched.
  - Timing: `Sub vs main arrival {+0.04} ms of predicted (±0.1)` and polarity `✓`.
  - Without a design take at that position: `Verified vs target` only, with that note.
- Verify takes after a design change keep their variant tag and become `↻ verified against an older design`.

### 10.4 What changes in the current US-002 work

| Task | Change | Prio |
|---|---|---|
| U1 shell | nav entry `0 Dashboard` + route `#/dashboard` + default-view rule; status-bar SPL mini readout (P1) | P0 |
| U2 plot wrapper | RTA mode (band line/bars, ~15 fps updates via setData), new roles `mic-rta`, `programme-rta`, `rta-diff`, `snapshot`, `verified`, `reference`, peak-hold overlay | P0 (RTA, mic), P1 (rest) |
| U4 Setup | SPL calibration line in the mic section (sensitivity found / not found); optional programme input device (analysis only) | P0 / P1 |
| U5 Measure | takes per position (re-measure keeps the old take); verify mode | P0 / P1 |
| U6 Analyze | `Compare takes`; consistent stale/invalid badges | P1 / P0 |
| U7 Design | stale tooltips "what changed"; pin as reference | P0 / P1 |
| U8 Export | "exported files older than design" state | P0 |
| US-010 (new story) | Dashboard view (§10.2) | P0: SPL tile (relative dBFS), meters, status, mic RTA, response, positions. P1: programme RTA, Diff, snapshots, sparkline/limit, re-measure button, tablet layout. P2: calibrator, SPL log export, phone, custom tile layout |
| State/store | takes, exports' design fingerprint, snapshots, dashboard settings; the live analysis channel stays outside the store | P0 |

Engine (not UX scope): a continuous live-analysis path for SPL/RTA, and a second input stream (P1).

### 10.5 Tokens and tooltips added by §10

```css
--trace-mic:       #f2f2f7;  /* mic RTA, solid */
--trace-programme: #b39ddb;  /* programme RTA, dashed 6-3 */
/* verified traces: driver/input colour, dotted 2-3; reference traces: driver/input colour, dashed 3-3, 60 % */
```
Tooltip texts (they go into §3.3 together with the implementation; see §9.7 for the reason):

| Key | Term | Short | Why |
|---|---|---|---|
| `term.spl` | SPL meter | Weighted level at the mic. Relative dBFS until SPL calibration is verified. | Then dB re 20 µPa, indicative only, not a class 1/2 meter. Never shown as dB SPL without calibration. |
| `term.weighting` | Weighting | A: hearing at moderate levels. C: flatter, keeps the bass. Z: none. | Noise limits mostly use A (LAeq) and C for peaks (LCpeak). |
| `term.time-weighting` | Time weighting | Fast 125 ms or Slow 1 s exponential averaging of the level. | Slow is calmer to read; Fast follows transients. |
| `term.leq` | Leq | Energy-average level over the chosen period (or since reset). | The figure most venue limits are written in. |
| `term.lcpeak` | LCpeak | Highest C-weighted instantaneous peak since reset. | Hearing-safety limits often cap it (e.g. 135 dB). |
| `term.rta` | FFT RTA | Real-time spectrum in fractional-octave bands, summed from an FFT. Pink noise reads flat. | Shows what the mic hears right now; not a transfer function. Greyed bands are limited by FFT resolution. |
| `term.programme-input` | Programme input | An input carrying the mix you're playing, analysed only. einmessen never plays it. | Comparing it with the mic shows what the room and system add. |
| `term.rta-diff` | Mic − programme | Power ratio of the long-averaged spectra: an approximate magnitude response from music. | No phase, no coherence, biased by room noise and reverb. A quick look, not a measurement. |
| `term.snapshot` | Snapshot | Frozen copy of the current RTA traces, named and stored in the session. | Compare now with before. |
| `term.take` | Take | One measurement of a position. The newest good take is used; older ones are kept. | Re-measure a noisy position without losing the old data. |
| `term.verify` | Verify measurement | Plays into your playback system's inputs with the exported filters loaded. | Checks the prediction against reality. Never used for the design. |
| `term.reference` | Reference (pinned) | A frozen result of this variant to compare changes against. | See at once whether a tweak made things better. |
| `term.invalid` | Invalid | Can't be used as is: rate changed, driver removed, run invalid or routing error. | Excluded until fixed; the badge says how. |

---

## 11. Measure view during a run: live spectra and progressive results (D-040) — P0 for U5

Owner (verbatim): *"If there is a measurement running, I absolutely want to see a spectrum. Maybe multiple, the test signal
and the measurement. All of the measurements when we can separate them."*

Confirmed by the audio engineer (validity, labels, metrics) and the architect (events, architecture §3.4).

### 11.1 Layout while a run is active (1440×900)

While `measure.phase` is `countdown`, `playing` or `analysing`, the guidance card collapses to one line
(`P3 — 10 cm right of head · mic 0°, ear height`), and the main area becomes the **run monitor**:

```
┌ Run P3 · Main-L Main-R Sub · −40 dBFS · block 2/3 · segment 3/4 · 00:14 left  ▕■■■■■■□□□□□□▏ ───────────┐
├ Played & heard ─────────────────────────────────────────────── [1/3 ▾] [Slow ▾] [Ambient ✓] ┬ Mic ────────┤
│ mic RTA (white), ambient from pre-roll (grey dashed), output (digital) reference (thin dashed)      │ ▕████░▏    │
│ y: dBFS per band                                                                          │ −31.2 dBFS │
├ Separated per driver ────────────────────────── preliminary · block 2/3 ─ [1/6 ▾] [Fade ✓] ┤ peak −19.0 │
│ running-average magnitude per driver (driver colours), faded by SNR from block 2              │ clip: none │
│ before block 1 completes: "Separating after block 1 — 00:12"                                  ├ Drivers ───┤
├ Convergence ─────────────────────────────────────────────────────────────────────────────┤ Main-L     │
│ Main-L  ▪ b1 —      ▪ b2 Δ 0.9 dB  Q10 31   ▪ b3 …        converging                         │  Q10 31 ↗  │
│ Main-R  ▪ b1 —      ▪ b2 Δ 1.1 dB  Q10 29   ▪ b3 …        converging                         │ Main-R … │
│ Sub     ▪ b1 —      ▪ b2 Δ 2.4 dB  Q10 22   ▪ b3 …        unsettled                          │ Sub …      │
└───────────────────────────────────────────────────────────────────────────────────────────┴────────────┘
```
Heights: run header 36 px; *Played & heard* 240 px; *Separated per driver* 330 px; *Convergence* 3 × 24 px + header. Right
column 220 px: mic meter (big) and per-driver interim numbers. Both spectrum panels share one log-f axis, cursor and readout
(§4.3).

Smaller sizes: at 1024–1279 the right column moves into the run header (mic meter inline, driver numbers in the convergence
rows). At 768–1023 the panels stack full width and the convergence strip becomes one line per driver under the separated panel.

### 11.2 Panel "Played & heard"

- **Mic RTA**: the live mic spectrum (same live worker and settings as the dashboard, §10.2.4: 1/3 oct, Slow), `--trace-mic`
  1.5px. During multi-noise it's the power sum of all drivers (they're uncorrelated); the tooltip says so.
- **Ambient reference**: the room-noise spectrum from **this run's pre-roll** (grey dashed), so the in-band headroom is visible
  at a glance; that headroom is what Q10 grows from. During the countdown, the Setup room-noise recording stands in (labelled
  `room noise (Setup)`). Readout chip (P1): `Headroom over ambient: median {x} dB (1/3 oct, in the drivers' correction bands)`.
- **Stimulus (digital output)**: the known spectrum of what each output plays, from the `prepare` event: pink → flat at
  `level − 14.9 dB` per 1/3 oct (the two edge bands of 16 Hz–21 kHz drawn truncated). Thin dashed line in the driver colour,
  labelled `output (digital)`. Outputs with the same level share one line with a combined label (`Main-L, Main-R, Sub ·
  −54.9 dBFS/band`).
  - It's a **reference, not a comparison**: input and output are different converters, and the gap between the stimulus and
    the mic RTA is the path gain, not an error. Tooltip and Learning caption say so. No difference trace between them.
- Clipping or a noise event shows as a red/amber marker on the run header's time strip, at the segment where it happened.

### 11.3 Panel "Separated per driver"

- Shows the **running average** of the separated transfer function per driver, magnitude only, smoothed to 1/6 oct (selector
  1/6 · 1/12 · 1/3), updated once per completed block from the engine's `block` event (latency < 1 s after the block ends).
- **Before block 1 is complete:** an empty state with a progress ring and the ETA from the plan: `Separating after block 1 —
  00:12` (pre-roll + one Hadamard cycle + latency; ≈ 12.5 s at 48 kHz). Nothing per driver is shown before that: a partial
  cycle still contains the other drivers at full level.
  - Exception, a single driver in the run: a valid estimate exists after the first analysed segment (≈ 4 s), and the panel
    starts then.
- Interim results use a **provisional drift correction** from the data so far (engine). They're still preliminary:
  - magnitude only; the phase, group delay and IR tabs are disabled with "Available when the run is analysed";
  - the region above 10 kHz is hatched and labelled `preliminary above 10 kHz`.
- **Labels** (chip in the panel header = worst driver; per driver in the convergence strip):

  | Label | When | Style |
  |---|---|---|
  | `preliminary (block 1/B)` | after block 1, no Δ yet | trace 80 % |
  | `converging (Δ x.x dB)` | 0.2 dB < Δ ≤ 1 dB | trace 80 % |
  | `stable (Δ ≤ 0.2 dB)` | Δ ≤ 0.2 dB before the run ends | trace 100 % |
  | `unsettled (Δ x.x dB)` | Δ > 1 dB | trace 80 %, `--warn` chip, hint "Disturbance or time variance? Someone walked through, the mic moved?" |
  | `final` | after the full analysis | trace 100 %, solid |

  The final result can differ slightly from the last interim one. It replaces it in one visible step (a 300 ms crossfade, none
  with `prefers-reduced-motion`), and the chip turns to `final`.
- **SNR / fade by SNR**, with a source label in the readout and on the SNR tab:
  - after block 1: `SNR (est. from room noise)`, from the pre-roll ambient;
  - after block 2: `SNR (preliminary, 2 blocks)`, from block variation, shown only smoothed (≥ 1/6 oct);
  - from block 3 / final: normal SNR (§4.2, §4.5).
- Overlay option `Previous take` (thin, dashed) when the position already has a take, so a re-measure can be judged live.
- Hover readout per driver: magnitude, SNR with its source, block count.

### 11.4 Convergence strip

- One row per driver, one cell per block (`b1 b2 b3`). Each cell shows **Δ** (RMS over the 1/6-oct bands in the driver's
  correction band of the change between the running averages after block n and n−1, in dB; none for b1) and **Q10**.
- Trend arrows on Q10 against the expectation (≈ +3 dB from 1 → 2 blocks, ≈ +1.8 dB from 2 → 3): `↗` as expected, `→` much
  less than expected, with the hint "less gain than expected: non-stationary noise?"; `↘` falling, a disturbance.
- The row ends with the label (§11.3). The strip header states the expectation: `Q10 should rise ~3 dB from block 1 to 2,
  ~1.8 dB from 2 to 3`.
- If a driver ends poor or unsettled, the result card (§1.5) already suggests "use 6 blocks" or "measure again".

### 11.5 States and safety

- **countdown**: the run monitor is shown with empty panels and `Starts in 3…`; the stimulus lines are drawn once the
  `prepare` event has arrived, and the ambient reference uses the Setup recording.
- **playing**: as above. The level control is locked (§5.4). STOP/Esc/hidden tab work as always.
- **analysing**: panels keep the last interim state, header `Analysing… (drift correction, final separation)`.
- **review**: final traces, chip `final`; the result card (§1.5) appears beside/below the panels; the monitor stays until
  Keep/Redo/Discard.
- **Stopped**: everything greys out at its last state with `Stopped — not saved` in the header. Interim results are display
  only and never stored.
- Data (architecture §3.4): `prepare` (stimulus spectrum per driver, the 1/48-oct display grid, once), `block` (per driver:
  running-average magnitude (raw; the UI applies the cal), SNR from block 2, Q10, Δ, status), `done` (the measurement; only
  this is saved). Events arrive outside the store; the mic RTA comes via the live channel at ≤ 20 Hz. Keys are driver ids
  (output indices as strings until the topology lands).

### 11.6 Learning mode captions (§3.6)

- Played & heard: `White: what the mic hears. Grey: the room's own noise; the further above it, the better. Dashed: the digital
  test signal per output (a reference: the gap to the white line is your system's gain, not an error).`
- Separated per driver: `Each speaker's response, pulled apart from the mix. It gets steadier with every block.`
- Convergence: `Δ shrinking and Q10 rising means the result is settling. Big jumps suggest a noise event.`

### 11.7 Changes to U5 (P0) and to the plot wrapper (U2)

- U5: run monitor layout (§11.1–§11.5) replaces the plain progress bar + meter during runs; the result card stays.
- U2: series roles `stimulus` (thin dashed, driver colour), `interim` (80 %), `ambient-ref` (grey dashed), `previous-take`
  (thin dashed); a hatched `preliminary` frequency region; a panel-level `disabledTabs` with reason; a run time strip with
  event markers.
- Glossary: new keys `term.run-monitor`, `term.stimulus-spectrum`, `term.ambient-ref`, `term.interim-result`,
  `term.convergence`, `metric.block-delta`, `term.unsettled` go into §3.3 with learn texts in the pending glossary sync.

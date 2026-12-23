# einmessen — UX specification

Owner: UX Specialist (advisory). Implemented by worker-ui (`src/ui/`, `index.html`, `src/styles/`).
Status: v1.35, 2026-12-22 (AD challenge X-1…X-12 incorporated, docs/challenges.md §3; AE answers incorporated, engine-spec §5; presets dj/dj-lowlatency/live per design-spec v1.1). Questions go to the UX Specialist; changes to this file go through the UX Specialist.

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
┌ Top bar (44px) ─────────────────────────────────────────────────────────────────────────────────────────┐
│ [■ STOP] ◉ einmessen  Venue ▾ │ 0 Dashboard │ 1 Setup ✓ │ 2 Measure 5/7 │ 3 Analyze │ 4 Design ↻ │ 5 Export │ [Output] ? │
├──────────────┬──────────────────────────────────────────────────────────────────┬──────────────────────┤
│ Left rail    │ Main area (the view: guidance, tables, plots)                     │ Inspector            │
│ 248px        │ flexible                                                          │ 320px                │
├──────────────┴──────────────────────────────────────────────────────────────────┴──────────────────────┤
│ Monitor dock (200px, full width, every view, never moves — §12)                                       │
│ ┌ SPL (264px) ─────────┬ Spectrum pane: live RTA lane + context lane, log f 20 Hz–20 kHz ───────────────┐ │
│ │ LAS   −31.0          │ ▁▂▃▅▆▆▅▅▆▆▅▅▄▄▃▃  mic (white) · programme (lilac) · ambient (grey)          │ │
│ │ dBFS(A) Slow · rel.  │ ─ context: {Design: target + predicted | Analyze: selection | Run: …}       │ │
│ └──────────────────────┴───────────────────────────────────────────────────────────────────────────────┘ │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Status bar (24px): ● 48000 Hz · Out: {output device} (3/8) · In: {mic} · Cal ✓ · Drift 8.07 ppm · DSP ready · Saved 12:41 │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Monitor dock** (D-041, D-042): the persistent SPL meter + spectrum pane, specified in §12. It sits between the views and
  the status bar, spans the full window width (so it never shifts when rails collapse), and is the same in every view.
- **Step nav** (tabs in the top bar): numbered 1–5, each with a status badge:
  `✓` complete, `n/m` progress, `↻` stale (inputs changed since last compute), `!` warning, `✕` blocking error, none = not started.
  Steps are never locked. Going to a step whose inputs are missing shows its empty state (§6.1) with a button to the step
  that provides them.
- **Venue ▾**: session menu (rename, new session, open recent, duplicate, export/import session file, delete with confirm).
- **Output panel** (top bar, right): always shows the global output state (§5). **STOP** sits at the top-left corner since D-051 (§15.1), always enabled.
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
   (10 s silent) → level check per channel → "Ready to measure".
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
- Before the mic grant, unnamed devices read `Unnamed device (allow microphone access to see names)`; after the grant (and on
  device plug-in) the lists refresh by themselves. While the browser prompt is open: `Allow microphone access` disabled with
  "Waiting for your answer in the browser prompt…".
- Output select placeholder `Choose the output device…` (like the mic); `Open audio` disabled with "Choose an output device
  first." until both are chosen.
- `Close audio` (quiet button, next to Open audio and again in §4): stops any output (a running measurement is discarded as with
  STOP), disables output and releases the devices. `Disable output` (small, next to `✓ Checked hh:mm` in §4) turns output off
  until the safety check is run again. Neither asks for confirmation (both go in the safe direction).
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
- `Record room noise (10 s, silent)` — no output; records the mic only, with a countdown on the button (`Recording… 7 s`)
  and Esc to cancel. Result: `Room noise −79.0 dBFS RMS (A: …)`, and a small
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

**Live view — superseded by §13 (US-007, Measure mode `Live`).** Old sketch, kept for reference: (toggle in the Measure header, `Live TF`): continuous multi-noise, a magnitude plot with coherence fade and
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
1. **Target & correction (per channel)**, the target editor. Traces: target (dashed), measured average before (40 %),
   corrected = measured × correction (bold), compare variant (dashed). No individual positions and no predicted average here.
   Title line + legend chips. Ranges and markers are drawn statically in P0; dragging is P1:
   - Target curve as a white dashed line with draggable handles: tilt corner (200 Hz), tilt slope, shelf gain, shelf low corner
     (40 Hz) and high corner (120 Hz). Dragging snaps to 0.5 dB / 1/24 octave (Alt for free). Numeric fields mirror every handle.
   - Presets select: `Harman-style +5 dB (A)` (default), `Harman-style +8 dB (B, loudness)`, `Flat`, `Custom`.
   - **Target level**: horizontal line labelled `Target level −62.3 dB (auto: 10th pct, dips excluded)`. Toggle Auto/Manual;
     manual makes it draggable. Points excluded as dips are drawn as small grey ticks on the frequency axis (Details).
   - **Correction ranges** per channel as translucent bands on the x axis in the channel colour (sub 30–250 Hz, mains
     150 Hz–12 kHz), edges draggable. Outside: hatched "held" region.
   - **Crossover** marker: vertical line at 200 Hz with `L-R4 200 Hz` label, draggable; **Sub HP** marker `L-R8 22 Hz`.
2. **Prediction (summed per input, e.g. L+Sub, R+Sub)** (default visible below), with its own title line and legend chips:
   predicted response per position (thin) and average (bold), and the target. Measured-before is an optional toggle here,
   off by default. A ±dB deviation band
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
  --fs-micro: 11px;    /* axis ticks (integer px: canvas text scaling breaks on fractional sizes) */
  --fs-small: 12px;    /* captions, status bar, units */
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
  --dock-h: 200px; --dock-strip-h: 48px; --dock-spl-w: 264px;   /* monitor dock, §12 */
  --fs-spl: 72px; --fs-spl-strip: 32px;                           /* SPL digits, readable from a distance */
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
| `term.profile-limit` | Profile limit | Outputs the active safety profile allows. The app enforces it on every start. | Drivers on blocked outputs can be configured but not played or measured. |
| `ctl.level` | Output level | Pink-noise level per channel for level checks and measurements. Changes ramp over 50 ms. | Start low; raise until the mic is at least 25 dB above room noise, peaks below −12 dBFS. |
| `ctl.trim` | Channel trim | Per-channel offset below the global level (0 to −20 dB). Never above it. | Lets you lower one loud channel without breaking the cap. |
| `term.fade` | Fade | Every start and stop ramps the gain over 50 ms. | Avoids clicks that would stress drivers. |
| `ctl.stop` | STOP | Stops all output now (50 ms fade). Always available. [Esc; Space while playing] | Space stops even while you type in a field during output; that's intended. |
| `term.direct-output` | Direct output | Sending straight to the interface bypasses any attenuation in a DAW or mixer. | With a DAW in between, its fixed gain is part of the measurement chain. |
| `term.chain-gain` | Chain gain | Fixed gain between the browser and the speakers during measurement, e.g. −27 dB. | The filters correct relative to the level at measurement. Keep the level relation between drivers unchanged. |
| `ctl.level-check` | Level check | Plays continuous pink noise on one channel, auto-stops after 30 s. Needs a valid ladder. | Set the level by watching the mic meter, not by ear. |
| `term.level-ladder` | Level ladder | Pink rising in 2 s steps from −50 dBFS to the measurement level, one driver at a time. | Required before measuring: it checks that each speaker responds as expected before it gets louder. |
| `term.expected-level` | Expected level | The mic level the ladder predicts for the next step from the steps so far. | A big jump above it means something in the chain changed. |
| `term.watchdog-trip` | Watchdog trip | Output stopped because the mic got much louder than expected. | Protects speakers and ears from a changed amp gain or routing. |
| `term.ladder-stale` | Ladder out of date | Device, routing, trim or stimulus filter changed, or the ladder is older than 30 min. | The old check no longer holds; repeat it before measuring. |
| `ctl.identify` | Identify | Plays 1 s pink noise on this channel only; at −50 dBFS until the level ladder has run. | Confirms routing: exactly one speaker must sound. |
| `term.room-noise` | Room noise | Mic level with all outputs silent, 10 s average. | Sets the SNR baseline (10 s for steady low-bass bands). Measure again if the room gets louder. |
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
| `term.sensitivity` | Sens Factor (sensitivity) | Mic level offset in the cal file, used for the dB SPL estimate. | Only affects absolute SPL, not the correction. Its sign convention differs between files, so it's verified once. |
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
| `term.timing-reference` | Timing reference | All channels of one run share one recording: their relative timing in that run is exact. | No separate reference signal or loopback needed. That's why all drivers of a position are measured in one run where possible. |
| `term.lag-spread` | Lag spread | Variation of the arrival across blocks, in samples. | > 1 sample means the mic or something in the chain moved. |
| `term.noise-event` | Noise event | A segment with clearly more noise than the others. | A cough or door; redo if it hits the sub's band. |
| `term.clock-discontinuity` | Clock discontinuity | Samples were dropped or inserted during the recording. The run can't be used. | Usually CPU load or a USB hiccup. Measure again. |
| `term.run-monitor` | Run monitor | Live view during a run: what's played, what the mic hears, each driver's result so far. | Lets you judge a run while it happens and stop early if something's wrong. |
| `term.stimulus-spectrum` | Output (digital) | Spectrum each output plays, in dBFS per band. Pink: flat at level − 14.9 dB per 1/3 oct. | A reference: the gap to the mic RTA is the path gain, not an error. |
| `term.ambient-ref` | Ambient (pre-roll) | Room noise recorded just before this run's stimulus starts. | The distance above it is the headroom the SNR grows from. |
| `term.interim-result` | Interim result | A driver's running-average response after each completed block, magnitude only. | Preliminary until the final analysis; it can still change slightly. |
| `term.convergence` | Convergence | How the interim result settles from block to block: Δ shrinks, Q10 rises. | Stable at Δ ≤ 0.2 dB; Δ > 1 dB hints at a disturbance. |
| `metric.block-delta` | Δ (block) | RMS change of the 1/6-oct running average from the previous block, in the correction band. | ≤ 0.2 dB stable, ≤ 1 dB converging, > 1 dB unsettled. |
| `term.unsettled` | Unsettled | The result changed by more than 1 dB between blocks. | Someone walked through, the mic moved, or the noise isn't steady. |
| `term.hf-preliminary` | HF preliminary | Above 10 kHz the interim result can still shift; the final analysis settles it. | Small timing errors matter most at high frequencies. |
| `term.drift-provisional` | Drift provisional | Clock drift estimated from the blocks so far; the final analysis uses the whole run. | Interim results are corrected with this estimate. |
| `term.snr-source` | SNR source | Interim SNR: from room noise after block 1, from block variation from block 2. | Block 1 has nothing to compare against yet. |
| `term.log-sweep` | Log sweep | Exponential sine sweep; separates distortion from the IR. | Planned. Not allowed in autonomous tests. |
| `term.live-tf` | Live TF | Continuously updating transfer function of one driver with pink noise, per 1.4 s frame. | Quick feedback while you change something. Never used for the design. |
| `term.live-coherence` | Coherence (1.4 s frames) | Live-TF coherence per frame, 0–1. Blank below 0.5, faded to 0.9. | Not comparable with the measurement's 11 s-block coherence. |
| `ctl.live-source` | Live source | One driver (pink on its output) or one input through your playback system. | Through the system with filters loaded, it's a continuous verify. |
| `ctl.tf-averaging` | Averaging | Exponential average over frames: 1, 2, 4, 8, 16 or ∞. Default 4 (≈ 5.5 s). | More frames are steadier but slower; disturbances settle within ~30 s + 3 × the averaging time. With ∞ nothing is forgotten: reset after moving anything. |
| `ctl.freeze-delay` | Freeze delay | Fixes the tracked delay used to make the phase readable. | Tracking follows the IR peak; freeze it to compare phase over time. |
| `ctl.live-extend` | +120 s | Continues the live TF for another 120 s without a gap. Each program stops by itself. | No endless output: every extension is an explicit click. |
| `term.reference-trace` | Reference trace | A saved live TF or RTA snapshot for comparison. Never a take. | Compare now with earlier, without touching the design data. |
| `term.continuous-verify` | Continuous verify | Live TF through your playback system with the filters loaded, against the prediction. | A quick check; the exact one is Verify mode. |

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
| `term.snr` | SNR per frequency | Signal-to-noise of the averaged result per frequency, from block-to-block variation. | Shown at the plot's current smoothing. On an average it's the measurement noise of the average; position-to-position variation is shown by the spread band, not here. A broadband figure hides that the sub's noise lies in its own band; per frequency tells you where to trust the curve. |
| `term.q10` | Q10 | 10th percentile of the 1/12-oct SNR in the channel's correction band. | Good ≥ 30 dB, usable 20–30, poor < 20. The weakest tenth decides, so a noisy sub-band can't hide behind a good median. |
| `term.coherence` | SNR-based coherence (γ²) | Coherence per measuring block (~11 s), 0–1, derived from SNR, not from a cross-spectrum. | γ² = SNR_blk/(1+SNR_blk), SNR_blk = SNR − 10·log10(blocks). The familiar Smaart-style reading; the SNR of the averaged result is what matters for the design. |
| `ctl.fade-coherence` | Fade by coherence | Draws low-SNR parts of a trace transparent: full at ≥ 20 dB SNR, 15 % at 0 dB. | Uses the SNR at the current smoothing. Unreliable data shouldn't look as solid as reliable data. |
| `term.spatial-average` | Spatial average | Power average (mean of |H|²) over included positions, per channel. Phase isn't averaged. | One point is dominated by local interference; the average shows what a filter can fix for the area. |
| `metric.measured-full-period` | Measured (steady state, full period) | The room response over the whole 1.4 s measuring period. | Includes the late reverberant tail, unlike the design's IR window. |
| `metric.measured-design-window` | Measured as the design uses it (IR window −20…+500 ms) | The design ignores reflections later than 0.5 s. | In the bass, especially in reverberant rooms, Analyze can therefore show a few dB more than this curve; above ~200 Hz the two are nearly identical. |
| `term.weighted-average` | Bass from head cluster | Below 150 Hz the average uses only MLP + cluster positions; above, all. 1-oct crossfade. | Below ~150 Hz positions differ by up to 24 dB; the average should fit where the head is. Needs ≥ 3 cluster positions incl. MLP. |
| `term.mlp` | MLP | Main listening position: where the head is. Marked ★. | Reference for guidance and weighting. |
| `term.cluster` | Cluster | Positions tagged as head cluster (◎); preset from the pattern, editable. MLP always in. | Used for the bass when "Bass from head cluster" is on. |
| `term.position-spread` | Position spread | Min, max and σ across positions at the cursor frequency. | Large spread → no single filter fits all positions there. |
| `ctl.spread-band` | Spread band | Shaded ±σ of the positions around each average. | Narrow: one filter suits the whole area. Wide: no single filter can. |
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
| `term.cut-only` | Cut only | The correction never goes above 0 dB at any frequency, checked after windowing. | Boosts cost headroom and sub excursion, can't fill nulls and add ringing. |
| `metric.max-cut` | Max cut | Deepest attenuation of the correction, with its frequency. | Deep cuts are usually room modes. Check that they aren't at a position-specific peak. |
| `metric.max-gain` | Max gain | Highest gain of the final filter, 10 Hz–20 kHz. Must be ≤ 0 dB. | Proves cut-only survived windowing. Export is blocked above 0 dB. |
| `metric.cut-only-trim` | Cut-only trim | Equal level cut applied to all filters so none goes above 0 dB after windowing. | Keeps the balance between drivers; 0.00 dB means none was needed. |
| `ctl.cut-floor` | Cut floor | Deepest cut allowed (optional). | Limits the effect of a cut that only one position needs. |
| `term.min-phase` | Minimum phase | Filter with the least possible delay for its magnitude. No pre-ringing. | Room modes and roll-offs are minimum phase, so a min-phase cut fixes their level and phase. |
| `term.linear-phase` | Linear phase | Constant delay at all frequencies (symmetric IR). Adds latency and pre-ringing. | A linear-phase crossover sums with no phase rotation. |
| `term.zero-phase` | Zero phase | Designed with no phase; becomes linear phase once shifted by the pre-delay. | — |
| `term.crossover` | Crossover | Splits sub and mains: Linkwitz-Riley, frequency/order as set (e.g. L-R4 at 200 Hz). | L-R magnitudes add up to exactly 1, so the sum is flat. Put it where your mains still work properly. |
| `term.sub-hp` | Sub high-pass | High-pass on the sub, just below where it stops producing output (example: L-R8 at 22 Hz). | Below that the measurement is only room noise; that energy costs headroom. |
| `term.sub-align` | Sub delay & polarity | Delay (−10…+20 ms, whole samples) and polarity chosen by a scan over all positions. | One position alone would put a notch where another position's optimum is. |
| `metric.summation-loss` | Summation loss | Level lost vs perfect in-phase summation of mains and sub, 90–400 Hz, mean over positions. | 0 dB = perfect. The scan minimises it. |
| `term.lf-phase` | LF phase correction | All-pass that removes the sub roll-off's group delay; identical in all channels. | Kick and bass sound tighter. Costs pre-ringing and latency. |
| `term.rolloff-model` | Roll-off model | Minimum-phase model of the sub's low-end roll-off, continued at 40 dB/oct below 27 Hz. | The phase correction inverts it. Taken from a clean seat if a room mode distorts this one. |
| `metric.pre-ringing` | Pre-ringing | Filter energy before the main impulse (broadband, re the design's t = 0). | Card: energy earlier than −30 ms re total, and the onset (envelope first ≥ −40 dB). The price of linear phase and LF phase correction. Shown so you can choose. |
| `metric.pre-energy-5` | Pre-energy (−5 ms) | Energy arriving more than 5 ms early, dB re total. | Mostly the linear-phase crossover. |
| `metric.pre-energy-30` | Pre-energy (−30 ms) | Energy arriving more than 30 ms early, dB re total. | Mostly the LF phase correction. |
| `metric.pre-peak` | Pre-peak | Highest envelope level earlier than −5 ms, dB re the maximum. | A single loud pre-echo is more audible than spread energy. |
| `metric.pre-onset` | Pre-ringing onset | Earliest time the envelope reaches −40 dB re max, in ms before t = 0. | How far ahead of the beat the filter starts to sound. Under 2 ms shows as "none (< 2 ms)", the metric's resolution. |
| `term.pre-delay` | Pre-delay | Time before the filter's main peak. Room for pre-ringing. | Equals the latency. Cut too short, the filter deviates. |
| `metric.latency` | Latency | Delay this filter adds, in ms: pre-delay plus any alignment delay it carries. | Shown per filter. Live use needs ≤ 10 ms per filter; DJ playback can take 500 ms. |
| `warn.fir-truncation` | Filter truncated | The finished FIR deviates more than 0.3 dB or 2° from the ideal filter. | Usually the pre-delay is too short for the phase correction: increase latency or disable phase correction. |
| `term.taps` | Taps | Filter length in samples at the session rate. 57 600 taps = 1.2 s at 48 kHz. | Long is fine; CPU isn't the limit, latency is. |
| `term.windowing` | Windowing | Cuts the filter to length with raised-cosine fades. | Can slightly change the response; that's why max gain is checked after it. |
| `term.prediction` | Prediction | Each position's measurement × filter, summed per output combination. | What the filter will do, before you play it. |
| `metric.fit` | Fit | Spread of the predicted average around the target (1/6 oct, correction range). | Room nulls excluded. ±1.5 dB is a good result. |
| `metric.gd-low` | Low-end group delay | Group delay in the sub's lowest working octave after correction (min…max). | Band derived from the sub HP. Shows the effect of LF phase correction (e.g. 33–55 ms → −3…+8 ms). |
| `metric.makeup` | Make-up gain | Proposed gain to restore loudness: 500 Hz–2 kHz level change, pink-weighted. | Rounded to 0.5 dB. Metadata for the target system; not applied in the WAV. |
| `term.variant` | Variant | One complete filter set for one application: DJ, DJ low latency or Live. | Different uses need different trade-offs. |
| `term.stale` | Out of date | Inputs (positions, parameters) changed since this was computed. | — |

**Export and session**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.wav-float` | WAV 32-bit float | At the session rate, IEEE float, no normalisation. | Lossless, preserves the exact gain; most convolvers read it. |
| `term.metadata` | Metadata (.json) | Latency, delays, polarity, gain proposals, parameters and sources of a variant. | Everything the target system needs to use the files correctly. |
| `term.session-file` | Session file | All measurements and parameters of this venue in one file. | Re-open later, on another machine, or redesign without re-measuring. |
| `term.autosave` | Autosave | Saved in this browser after every completed measurement and every change. | A reload keeps your work. Clearing browser data deletes it; export a session file for safekeeping. |
| `term.dsp` | DSP engine | Python (numpy/scipy) in the browser via Pyodide. Loads in a few seconds when needed. | No server: your data stays in the browser. Offline only if the app ships Pyodide locally (status bar shows the source). |
| `term.gains-statement` | Gains statement | Two lists: what the files contain, and what your playback system must provide. | Gains, delays and sums outside the WAV still shape the result. |
| `term.playback-must-provide` | Playback must provide | Gains, sample rate, latency handling and input sums your playback system applies. | Without them the filters won't sound as predicted. |
| `term.feed-sum` | Feed sum | A shared driver must be fed with the sum of its inputs × route gains. | If your system averages instead of summing, add +20·log10(n) dB. |
| `term.export-record` | Export record | When, and from which design state, files were exported. | Shows whether exported files are older than the current design. |

**Routing**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.input` | Input | A programme channel coming into the system, e.g. L, R or C. | Alignment and level are per input, across the drivers it feeds. |
| `term.driver` | Driver | One physical output and the speaker (or way) it drives. Measured and filtered on its own. | Every driver gets its own correction within its band. |
| `term.route` | Route | Connects an input to a driver, with a matrix gain in dB. | One input can feed several drivers (ways); one driver can take several inputs. |
| `term.shared-driver` | Shared driver (Σ) | A driver fed by the sum of several inputs, e.g. one sub for L and R. | Gets one delay/polarity, scored over all inputs that feed it. |
| `term.band` | Band | A driver's working range between its lower and upper band edge. | Correction and assessment bands follow it unless overridden. |
| `term.xo-low` | Lower band edge | A shared crossover (⇄), a protection high-pass (⛨), or open. | Hands the range below to another driver, or protects this one. |
| `term.xo-high` | Upper band edge | A shared crossover (⇄), a protection low-pass (⛨), or open. | Hands the range above to another driver. |
| `term.crossover-edge` | Crossover (⇄) | One shared filter edge: the top of the lower driver and the bottom of the upper one. | Shared, so neighbours can't disagree. Editing it changes both. |
| `term.protect-edge` | Protection filter (⛨) | A driver's own high- or low-pass with no neighbour, e.g. a sub's 22 Hz HP. | Keeps energy the driver can't reproduce out of the filter. |
| `ctl.xo-phase` | Crossover phase | zero: linear phase after pre-delay. minimum: no pre-ringing, phase rotation. | Zero sums without phase rotation but adds latency and pre-ringing. |
| `term.ref-driver` | Reference driver | The driver of an input that the input's other drivers are aligned to. | Usually its widest-band driver. |
| `term.timing-ref-driver` | Timing reference (⏱) | Driver included in every measurement run, so runs share one time axis. | Needed when more than 7 drivers are measured in several runs. |
| `ctl.route-gain` | Route gain | Matrix gain of this input → driver route, in dB. Default 0. | Separate from the driver trim, which is a measurement-time offset. |
| `term.driver-group` | Group | Drivers with the same group are exported as one multichannel WAV. | Match how your playback system loads filter files. |
| `term.level-group` | Level group | Inputs and drivers linked by routes. They share one target level. | Linked drivers must meet at the same level, or the sum fails. |
| `ctl.template` | Template | Fills drivers, inputs and routes for a common layout. Everything stays editable. | Faster than building the matrix by hand. |
| `term.speaker` | Speaker | One physical box: full-range, 2-way, 3-way or sub. Groups its ways (drivers). | Matches how you think about the system; the design works per driver. |
| `term.way` | Way | One frequency range of a speaker with its own amplifier output: low, mid, high or sub. | Each way is a driver with its own band and filter. |
| `term.stimulus-protection` | Stimulus limit | Lowest frequency einmessen plays to this driver; test noise is high-passed there. | Keeps bass out of tweeters during Identify, level checks and measurements. Not a filter edge. |
| `ctl.out-floor` | Protection floor | Lowest frequency einmessen plays on this output, kept from a driver that was here. | A changed routing must not send bass to a tweeter that is still connected. Lower it only on purpose. |
| `term.valid-band` | Valid band | Range where this driver's measurement has usable signal. Curves are dimmed below it. | Below the stimulus limit nothing was played, so there's nothing to judge or correct there. |
| `ctl.identify-heard` | What did you hear? | After an Identify burst: confirm the speaker, pick another one, or report nothing/several. | Catches swapped or missing outputs before measuring. |
| `ctl.check-outputs` | Check all outputs | Steps through every driver; each burst needs its own click. | A quick routing check after setting up or changing cables. |
| `term.output-name` | Output name | Your name for an output of the device, e.g. Amp 1 A. Shown next to the number. | The browser doesn't know channel names; you do. |
| `term.device-profile` | Device profile | Output names and saved setups for one device, offered when it's opened again. | Re-use a venue's setup without re-entering it. Never applied automatically. |
| `ctl.guide-me` | Guide me | Builds the routing from a few questions: programme, speakers, subs, outputs. | Faster than starting from an empty matrix. Everything stays editable. |
| `ctl.view-speakers-matrix` | Speakers / Matrix | Two views of the same routing: speaker cards, or the dense matrix. | Switching never changes the routing. |

**Live analysis**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.spl` | SPL meter | Weighted level at the mic: ≈ dB SPL from the cal file, dB SPL once verified, else dBFS. | Indicative, not a class 1/2 meter. Safety limits always stay in dBFS. |
| `term.db-spl` | dB SPL | Sound pressure level in dB re 20 µPa, with weighting: dB(A), dB(C), dB(Z). | The real loudness at the mic; needs the mic's calibration. |
| `term.spl-estimate` | ≈ dB SPL (unverified) | SPL estimated from the cal file's sensitivity, not yet checked against a reference. | Usually within a few dB; verify once against REW or a calibrator to remove the ≈. |
| `term.weighting` | Weighting | A: hearing at moderate levels. C: flatter, keeps the bass. Z: none. | Noise limits mostly use A (LAeq) and C for peaks (LCpeak). |
| `term.time-weighting` | Time weighting | Fast 125 ms or Slow 1 s exponential averaging of the level. | Slow is calmer to read; Fast follows transients. |
| `term.leq` | Leq | Energy-average level over the chosen period (or since reset). | The figure most venue limits are written in. |
| `term.lcpeak` | LCpeak | Highest C-weighted instantaneous peak since reset. | Hearing-safety limits often cap it (e.g. 135 dB). |
| `ctl.din-15905` | DIN 15905-5 preset | LAeq 30 min rolling (≤ 99 dB(A)) and LCpeak (≤ 135 dB(C)) at the mic position. | Indicative only; not a compliance measurement. |
| `term.rta` | FFT RTA | Real-time spectrum in fractional-octave bands, summed from an FFT. Pink noise reads flat. | Shows what the mic hears right now; not a transfer function. |
| `term.resolution-limited` | Resolution-limited | Bands narrower than the FFT can resolve; merged and greyed. | Shows no detail that isn't really there. |
| `term.peak-hold` | Peak hold | Highest level each band has reached since reset, drawn dotted. | Shows short peaks that the averaged trace smooths away. |
| `term.programme-input` | Programme input | An input carrying the mix you're playing, analysed only. einmessen never plays it. | Comparing it with the mic shows what the room and system add. |
| `term.rta-diff` | Mic − programme | Power ratio of the long-averaged spectra: an approximate magnitude response from music. | No phase, no coherence, biased by room noise and reverb. A quick look, not a measurement. |
| `term.monitor-dock` | Monitor dock | The SPL meter and live spectrum at the bottom, the same in every view. | You always see what's happening, whatever view you're in. |
| `term.live-lane` | Live lane | Top lane of the dock: what the mic (and programme input) hears now, dBFS per band. | Base layer, always on while audio is open. |
| `term.context-lane` | Context lane | Bottom lane of the dock: the response the current view is about, in dB. | Separate axis: band power and response magnitude aren't the same quantity. |
| `ctl.dock-size` | Dock size | Strip or normal; maximised is the dashboard. Never fully hidden while audio is open. | `\` toggles strip/normal, `0` opens the dashboard. |
| `term.clip-led` | Clip LED | Lights red when the mic input clipped, and stays lit until you click it. | A clipped run is invalid; lower the level or the mic gain. |
| `term.snapshot` | Snapshot | Frozen copy of the current RTA traces, named and stored in the session. | Compare now with before. |

**Workflow**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.take` | Take | One measurement of a position. The newest good take is used; older ones are kept. | Re-measure a noisy position without losing the old data. |
| `term.unverified-take` | Unverified take | Take whose clock-slip check was inconclusive. Left out of designs unless used anyway. | High noise can hide a dropped sample, which would shift timing at high frequencies. |
| `warn.few-positions` | Few positions | Fewer than 3 measurement positions for a driver. | The correction may follow interference that only exists at those points. |
| `warn.positions-recommended` | 5–7 positions recommended | 3–4 positions work; 5–7 represent the listening area better. | Especially in the bass. |
| `term.verify` | Verify measurement | Plays into your playback system's inputs with the exported filters loaded. | Checks the prediction against reality. Never used for the design. |
| `term.pin-take` | Pin take | Keeps this take's raw recording when a newer take replaces it. | Raw data is only needed to re-analyse with a newer engine; unpinned superseded takes keep their results only. |
| `term.reference` | Reference (pinned) | A frozen result of this variant to compare changes against. | See at once whether a tweak made things better. |
| `term.invalid` | Invalid | Can't be used as is: rate changed, driver removed, run invalid or routing error. | Excluded until fixed; the badge says how. |
| `term.learning-mode` | Learning mode | Adds plain-language explanations, plot captions and verdicts. Changes nothing else. | Off (Pro) keeps the views dense. |

**Preview**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.preview` | Preview | Plays generated pink noise through the designed filters to the driver outputs. | An audition test, not production playback. v1 uses pink noise only. |
| `term.offline-render` | Offline render | The filters are applied first; only the finished buffer plays. | The safety check inspects exactly what will play; nothing changes during playback. |
| `metric.preview-latency` | Preview latency | Input-to-output delay per driver: filter latency plus browser output latency. | Long 96 kHz filters may glitch under CPU load. |
| `term.convolution` | Convolution | Applying a FIR filter: each output sample sums input samples × filter taps. | How every convolver uses the exported filters. |

**Units and basics**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.db` | dB | Decibel: a ratio on a log scale. +6 dB ≈ double amplitude; +10 dB ≈ twice as loud. | Hearing works in ratios, so levels are given in dB. |
| `term.db-rel` | dB (relative) | dB re an arbitrary reference; only differences between traces matter. | Without SPL calibration all levels are relative. |
| `term.octave` | Octave | A doubling of frequency, e.g. 100 → 200 Hz. 1/3 oct is a third of that step. | Hearing and rooms behave per octave. |
| `term.log-axis` | Log frequency axis | Each octave takes the same width; 20 Hz–20 kHz spans 10 octaves. | Bass detail would be invisible on a linear axis. |
| `term.ppm` | ppm | Parts per million: 10 ppm = 10 µs per second = 0.6 ms per minute. | Used for clock drift. |
| `term.sample` | Sample | One audio value. At 48 kHz a sample lasts 20.8 µs. | Timing errors are often given in samples. |
| `term.pink-noise` | Pink noise | Noise with equal energy per octave: sounds balanced, reads flat on an RTA. | The standard test signal for sound systems. |
| `term.polarity` | Polarity | Whether a signal is inverted (+/−). | Inverting a sub can fix cancellation at the crossover; the alignment scan tries both. |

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
| `ctl.trim` | Turns one speaker down relative to the others during measurement, e.g. a sub that is much louder. It can only lower, never raise, so the level ceiling always holds. | `ctl.level` |
| `term.fade` | Every sound fades in and out over a twentieth of a second instead of starting abruptly. Sudden starts click, and clicks are hard on tweeters. | `ctl.stop` |
| `ctl.stop` | Stops every sound immediately. Esc does the same from anywhere, and Space does while something plays. When in doubt, stop. | `term.fade` |
| `term.direct-output` | If this app's output goes straight to the interface feeding the amps, nothing turns it down on the way. Make sure some attenuation sits after it (DAW fader, mixer, amp gain) before raising the level. | `term.chain-gain` |
| `ctl.level-check` | Plays noise on one speaker so you can set a sensible level while watching the mic meter. It stops by itself after 30 s, or when you change the level. | `ctl.level`, `term.room-noise` |
| `ctl.start-delay` | Waits a few seconds before playing so you can step away from the mic. Your body reflects sound and would end up in the measurement. | — |
| `term.periodic-noise` | Noise that repeats exactly, like a loop. Because the loop fits the analysis exactly, every frequency is measured cleanly without blurring. | `term.period`, `term.pink-noise` |
| `term.period` | How long one loop of the test noise is (about 1.4 s). Sound reflections in the room must have died down within that time; in big halls the app may need longer loops. | `term.periodic-noise` |
| `term.segment` | One step of the measurement pattern: the noise loop played twice, the first time to let the room settle. | `term.cyclic-prefix`, `term.block` |
| `term.cyclic-prefix` | The first loop of each step is played but not analysed, so the room has reached a steady state. That keeps echoes from one step out of the next. | `term.segment` |
| `term.separation` | How completely the other speakers are removed from one speaker's result. Around 60 dB means they're effectively gone. | `term.hadamard` |
| `term.residual-drift` | Clock drift that remains after the correction. It should be about zero; if not, the correction didn't work and the run is graded down. | `term.drift` |
| `term.drift-correction` | The app measures how far the clocks drift apart over the run and stretches the recording to match, so the timing stays exact over 30 s and more. | `term.drift` |
| `term.timing-reference` | All speakers in one run are recorded together, so their timing relative to each other is exact. That's what lets the app time sub and mains. | `term.relative-delay` |
| `term.noise-event` | Something loud happened during part of the run: a door, a cough, a truck. If it hit the bass range, measure again. | `term.snr` |
| `term.log-sweep` | A sine tone gliding from low to high, the classic measurement signal. Planned for later; the noise method is used now. | `term.multi-noise` |
| `term.live-tf` | A continuously updating measurement of one speaker, like Smaart's transfer function: you see the response change while you move the mic or adjust something. It's for quick checks; the design uses the exact measurements. | `term.tf`, `term.live-coherence` |
| `term.clock-discontinuity` | The recording lost or gained a few samples, usually because the computer was busy or USB hiccupped. The timing would be wrong, so the run is rejected. Close heavy apps and measure again. | `term.drift` |
| `term.phase-unwrapped` | Phase drawn without jumping back at ±180°, so you can see its overall slope. A steady slope means a plain delay. | `term.phase` |
| `ctl.fade-coherence` | Makes unreliable parts of a curve transparent so you don't read too much into them. Solid = trustworthy, faint = noisy. | `term.snr` |
| `term.weighted-average` | In the bass, positions a few centimetres apart can differ a lot. This option uses only the positions around the head for the bass, so the filter fits where you actually listen. | `term.cluster`, `term.spatial-average` |
| `term.cluster` | The positions close around the head (about ±10 cm). They're used for the bass when "Bass from head cluster" is on. | `term.mlp`, `term.weighted-average` |
| `term.position-spread` | How different the positions are at one frequency. A big spread means no filter can suit all of them there; the room needs other fixes (speaker or seat position). | `term.spatial-average` |
| `term.var-smoothing` | Fine detail in the bass, where room resonances are real and fixable; broad smoothing in the treble, where details change with every head movement. | `term.smoothing` |
| `term.complex-smoothing` | Smoothing that keeps magnitude and phase consistent. Needed for phase and group-delay plots to stay meaningful. | `term.smoothing` |
| `term.schroeder` | Below roughly a few hundred Hz, a room behaves like a set of resonances; above, like a diffuse field. That's why corrections are narrow in the bass and broad above. | `term.room-mode` |
| `term.noise-floor` | How quiet the impulse response is before the sound arrives. Lower is cleaner: −80 dB is excellent, −40 dB is noisy. | `term.etc` |
| `term.normalise` | Shifts curves up or down so they meet at one frequency. Good for comparing shapes; turn it off to compare real levels. | — |
| `term.tilt` | How much the target falls towards the treble, in dB per octave. A gentle downward slope sounds natural in a room; flat often sounds harsh. | `term.target` |
| `term.bass-shelf` | Extra bass in the target. Rooms and listeners usually want some; too much makes room resonances boom. | `term.target` |
| `term.dips-excluded` | Narrow dips are ignored when placing the target, so a single cancellation doesn't drag the whole target down. | `term.target-level`, `term.null` |
| `term.assessment-band` | The range used to decide how high the target sits: only where the speaker really works and the measurement is reliable. | `term.target-level` |
| `term.held` | Outside its range the filter keeps the value it has at the edge instead of jumping back. Jumping would create an artificial bump. | `term.correction-range` |
| `metric.max-cut` | The deepest the filter turns any frequency down. Deep cuts are usually room resonances. If one is at a peak only one position shows, check that position. | `term.room-mode` |
| `ctl.cut-floor` | Limits how deep any cut may go. Useful if a cut only helps one position and hurts others. | `metric.max-cut` |
| `term.zero-phase` | A filter designed with no delay of its own; in practice it becomes linear phase once it's shifted to be playable. | `term.linear-phase` |
| `term.sub-hp` | Removes the deepest bass the sub can't play anyway. That saves amplifier power and keeps the sub's cone under control. | `term.crossover` |
| `metric.summation-loss` | How much level sub and mains lose by not adding perfectly around the crossover. 0 dB is perfect; the alignment scan tries to get close to it. | `term.sub-align` |
| `term.rolloff-model` | A model of how the sub falls off at its lowest notes. The phase correction undoes the delay this fall-off causes. | `term.lf-phase` |
| `metric.pre-energy-5` | Energy arriving more than 5 ms before the beat, mostly from the crossover. Very negative values (e.g. −40 dB) are inaudible. | `metric.pre-ringing` |
| `metric.pre-energy-30` | Energy arriving more than 30 ms before the beat, mostly from the bass phase correction. Lower is better. | `metric.pre-ringing` |
| `metric.pre-peak` | The loudest single moment before the beat. A distinct pre-echo is easier to hear than spread-out energy. | `metric.pre-ringing` |
| `metric.pre-onset` | How long before the beat the filter starts to sound at all. Under 2 ms counts as none. | `metric.pre-ringing` |
| `term.pre-delay` | Room the filter needs before its main peak. It equals the latency. Too short and the filter can't do what it was designed to. | `metric.latency` |
| `warn.fir-truncation` | The filter had to be cut short and no longer does exactly what was designed. Allow more latency, or turn off the bass phase correction. | `term.pre-delay` |
| `term.taps` | The filter's length in samples. Long filters are fine for computers; what limits them is the latency they add. | `metric.latency` |
| `term.windowing` | Cutting the filter to its final length with smooth edges. The app checks afterwards that it still only cuts. | `metric.max-gain` |
| `metric.gd-low` | How late the lowest bass arrives after correction. Close to zero means tight bass. | `term.group-delay`, `term.lf-phase` |
| `metric.makeup` | Because the filters only cut, everything gets a bit quieter. This is the gain to add back in your playback system so the music is as loud as before. | `term.cut-only` |
| `term.input` | A signal coming into the system, such as the left or right channel of the mix. The routing decides which speakers play it. | `term.route`, `term.driver` |
| `term.driver` | One amplifier output and the speaker (or the woofer or tweeter in a multi-way box) on it. Each gets its own measurement and filter. | `term.band` |
| `term.route` | A connection from an input to a driver. Each check mark in the matrix is one route; its number is the gain in dB. | `term.input`, `term.driver` |
| `term.shared-driver` | A speaker that plays the sum of several inputs, typically one sub fed by left and right. Your playback system has to sum them. | `term.route` |
| `term.band` | The frequency range a driver covers, from its lower to its upper edge. Woofers cover the low part, tweeters the high part. | `term.crossover-edge` |
| `term.xo-low` | Where this driver's range starts: either a crossover shared with the driver below, a protection filter, or nothing. | `term.crossover-edge`, `term.protect-edge` |
| `term.xo-high` | Where this driver's range ends: either a crossover shared with the driver above, a protection filter, or nothing. | `term.crossover-edge` |
| `term.crossover-edge` | The handover point between two drivers, e.g. sub to mains at 200 Hz. It's one shared setting, so both sides always agree. | `term.crossover` |
| `term.protect-edge` | A filter that protects a driver at the edge of its range, without handing over to another driver, e.g. the sub's lowest-bass cut. | `term.sub-hp` |
| `ctl.xo-phase` | Zero: drivers add up perfectly in time, at the cost of latency. Minimum: no latency, but a little timing shift at the crossover. | `term.linear-phase`, `term.min-phase` |
| `term.ref-driver` | The driver the others of an input are timed against, usually the one covering the most range. | `term.sub-align` |
| `term.timing-ref-driver` | A driver that plays in every measurement run. With many drivers, measuring takes several runs; this one ties their timing together. | `term.timing-reference` |
| `ctl.route-gain` | How strongly this input feeds this driver. 0 dB = fully; −6 dB = half the amplitude. Usually 0. | `term.route` |
| `term.driver-group` | Drivers in the same group end up in one multichannel filter file, e.g. both tops in one stereo file. | — |
| `term.level-group` | Everything connected by routes shares one target level, so sub and mains meet at the same level at the crossover. | `term.target-level` |
| `ctl.template` | Fills in a common setup (stereo, stereo + sub, …) so you don't build the matrix by hand. Adjust it afterwards. | — |
| `term.spl` | How loud it is at the mic. With a cal file it shows an estimate in dB SPL (marked ≈) until you verify it once; without one it shows relative dBFS. Safety limits are always in dBFS. | `term.db-spl`, `term.spl-estimate` |
| `term.weighting` | A-weighting reflects how ears hear at moderate levels (less bass); C keeps most of the bass; Z is unweighted. Venue limits usually use A. | `term.spl` |
| `term.time-weighting` | How quickly the meter reacts: Fast follows drum hits, Slow is calmer and easier to read. | `term.spl` |
| `term.leq` | The average level over time, counting loud moments by their energy. Noise limits are almost always written as Leq over a period. | `term.spl` |
| `term.lcpeak` | The loudest instantaneous peak. Hearing-safety rules limit it separately from the average. | `term.spl` |
| `ctl.din-15905` | A German rule for event sound levels: average over 30 min at most 99 dB(A), peaks at most 135 dB(C). Shown here only as a guide at the mic position. | `term.leq`, `term.lcpeak` |
| `term.rta` | A live picture of how loud each frequency band is at the mic right now. Pink noise looks flat; music looks lumpy. | `term.pink-noise` |
| `term.resolution-limited` | The analysis can't separate very narrow bands at very low frequencies in real time. Those bands are merged and greyed rather than showing fake detail. | `term.rta` |
| `term.programme-input` | The actual mix you're playing, fed to the app for analysis. Comparing it with the mic shows what the room and system change. | `term.rta-diff` |
| `term.rta-diff` | The mic spectrum minus the programme spectrum: a rough idea of how the room and system colour the music. Rough only: for a real measurement use Measure. | `term.tf` |
| `term.snapshot` | Freezes the current spectrum so you can compare later readings with it, e.g. before and after a change. | `term.rta` |
| `term.take` | Each time you measure a position you get a take. Re-measuring keeps the old take, so you can compare or go back. | `term.stale` |
| `term.verify` | After loading the filters into your playback system, measure through it to check that reality matches the prediction. | `term.prediction` |
| `term.reference` | Pins the current result so you can see whether your next tweak improves or worsens it. | `term.variant` |
| `term.invalid` | Something can't be used at all any more, e.g. the sample rate changed or a driver was removed. The badge tells you how to fix it. | `term.stale` |
| `term.learning-mode` | Shows these explanations directly in the tooltips, plus hints on plots and results. Turn it off when you know your way around. | — |
| `term.db` | The unit for level differences. Every 6 dB doubles the signal's amplitude; 10 dB sounds roughly twice as loud; 1 dB is a small but audible change. | `term.db-rel` |
| `term.octave` | Doubling the frequency is one octave: 50, 100, 200, 400 Hz … Smoothing like 1/3 octave averages over a third of that step. | `term.smoothing` |
| `term.pink-noise` | A hiss that has the same energy in every octave, so it sounds balanced and looks flat on a spectrum analyser. | `term.rta` |
| `term.polarity` | Flipping a signal upside down. If sub and mains cancel at the crossover, flipping one of them can make them add up instead. | `term.sub-align` |
| `term.pin-take` | Old takes keep their results but drop the large raw audio to save space. Pin a take if you might want to re-analyse it later. | `term.take` |
| `term.run-monitor` | While a measurement runs you see three things: what the mic hears, the room's own noise, and each speaker's result building up block by block. If something looks wrong, press STOP; nothing is saved. | `term.interim-result` |
| `term.stimulus-spectrum` | The test signal as the computer sends it. It always looks flat for pink noise. It sits at a different height than the mic curve because amplifiers, speakers and the mic all change the level; that's normal. | `term.pink-noise`, `term.rta` |
| `term.ambient-ref` | The room's background noise, recorded a moment before the test signal starts. The further the mic curve is above it, the cleaner the measurement. | `term.room-noise`, `term.snr` |
| `term.interim-result` | Each speaker's response so far, updated after every block. It's a preview: phase and timing come only with the final analysis, and the top octave may still shift. | `term.convergence` |
| `term.convergence` | Each block refines the result. If the change from block to block gets small (below 0.2 dB) and the quality number rises, the measurement is settling as it should. | `metric.block-delta`, `term.q10` |
| `metric.block-delta` | How much the result changed with the latest block. Small numbers mean it has settled; large ones mean something disturbed the measurement. | `term.convergence` |
| `term.unsettled` | The result jumped between blocks: someone walked past, a door slammed, or the mic moved. Let the run finish and check the grade, or stop and measure again. | `term.noise-event` |
| `term.monitor-dock` | The strip at the bottom with the big level number and the live spectrum. It stays put while you switch views, so you always see what the mic hears. | `term.spl`, `term.rta` |
| `term.live-lane` | The live spectrum: what the mic hears right now, band by band. | `term.rta` |
| `term.context-lane` | A second, smaller curve area under the live spectrum showing what you're working on in this view, e.g. the target and the predicted result in Design. | `term.target`, `term.prediction` |
| `ctl.dock-size` | Make the dock a thin strip to give the view more room, or open the dashboard to see it large. It never disappears completely while audio is open. | `term.monitor-dock` |
| `term.clip-led` | A warning light for the mic input. If it's red, the mic signal was too loud at some point; reset it by clicking, lower the level and check again. | `term.clipping` |
| `term.hf-preliminary` | The very top of the frequency range is the last part to settle during a run. Wait for the final result before judging it. | `term.interim-result` |
| `term.drift-provisional` | While the run is still going, the clock correction is a first estimate. The final result uses the whole run and is more exact. | `term.drift` |
| `term.snr-source` | After the first block the quality estimate comes from the room noise; from the second block on it comes from comparing blocks, which is more reliable. | `term.snr` |
| `term.sample-rate` | How many audio values per second the device uses: 44.1, 48 or 96 thousand. Measuring, designing and playing back must all use the same rate, so pick it once per session. | `term.sample` |
| `term.base-latency` | A delay the browser adds before sound leaves the computer. It doesn't affect the measurement, because timing is measured from the sound itself. | — |
| `term.discrete-channel` | Each output is used on its own, without the computer mixing channels together. That's needed so each speaker can be measured separately. | `term.channel-map` |
| `term.channel-map` | The list of which output feeds which speaker. Get it right first: everything else is calculated per output. | `ctl.identify` |
| `term.role` | What a speaker does (left, right, sub, …). It sets sensible defaults for its colour and frequency ranges. | `term.channel-map` |
| `term.input-processing` | Browsers like to "clean up" microphone audio for calls (echo cancelling, noise removal, auto level). For measuring, all of that must be off, and the app checks it. | — |
| `term.sensitivity` | The number in the cal file that links the mic's digital level to real sound pressure. Files differ in how they write it, so einmessen marks the result ≈ until you've checked it once. | `term.spl-estimate` |
| `term.uncalibrated` | No calibration file is loaded. Bass results are still fine; the treble may be a few dB off because the mic's own response isn't removed. | `term.cal-file` |
| `term.wav-float` | The filter files are saved as high-precision audio files that most convolution plugins and processors can load. | `term.convolution` |
| `term.metadata` | A small file next to the filters that says how to use them: delays, latency, gains, which channel is which. | `term.gains-statement` |
| `term.session-file` | Everything from this venue (measurements, settings, designs) in one file. Keep it to redesign later without measuring again. | `term.autosave` |
| `term.autosave` | Your work is saved in this browser automatically. Clearing browser data deletes it, so export a session file for anything you want to keep. | `term.session-file` |
| `term.dsp` | The filter calculations run in your browser using Python. It loads the first time it's needed and then stays ready. | — |
| `term.gains-statement` | Two lists in the export: what the filter files already do, and what your playback system still has to do (gains, summing, sample rate). | `term.playback-must-provide` |
| `term.playback-must-provide` | Settings outside the filter files that your playback system must apply, or the result won't sound as predicted. | `term.gains-statement` |
| `term.feed-sum` | A speaker fed by several inputs (like a sub for L and R) has to get their sum. If your system averages instead, add the stated extra gain. | `term.shared-driver` |
| `term.export-record` | A note of when you exported and from which design, so the app can tell you when your files are out of date. | `term.stale` |
| `term.preview` | Plays test noise through the designed filters so you can hear the correction before using it elsewhere. It's a test, not for shows. | `term.offline-render` |
| `term.offline-render` | The filtered sound is calculated completely first, checked for safety, and only then played. Nothing can change while it plays. | `term.preview` |
| `metric.preview-latency` | How long the preview takes from input to speaker. Long filters at high sample rates may stutter on a busy computer. | `metric.latency` |
| `term.convolution` | How a filter file is applied to sound: every output sample is a weighted sum of recent input samples. Every convolver does this. | `term.taps` |
| `term.db-rel` | dB without an absolute reference: you can compare curves with each other, but the numbers aren't sound pressure. | `term.db` |
| `term.log-axis` | The frequency axis is stretched so every octave gets the same width. That's how we hear, and it keeps the bass readable. | `term.octave` |
| `term.ppm` | A tiny ratio used for clock differences: 10 ppm means the clocks drift apart by 0.6 ms per minute. | `term.drift` |
| `term.sample` | One audio value. At 48 kHz there are 48,000 per second, so one sample is about 0.02 ms. | `term.sample-rate` |
| `term.speaker` | A physical speaker box. A passive box is one way; an active 2-way box has separate amplifier outputs for woofer and tweeter. | `term.way` |
| `term.way` | One part of a speaker covering one frequency range, with its own amplifier output, e.g. the tweeter of a 2-way box. | `term.speaker`, `term.band` |
| `term.stimulus-protection` | Tweeters and midrange drivers can be damaged by bass. einmessen never plays below this frequency to such a driver. Use the manufacturer's minimum crossover. | `term.way` |
| `ctl.identify-heard` | Tell the app which speaker actually played. If it's the wrong one, it can swap the outputs for you. | `ctl.identify` |
| `ctl.check-outputs` | Plays each output in turn, one click each, so you can confirm every speaker is where you think it is. | `ctl.identify-heard` |
| `term.output-name` | Give outputs names you recognise, like "Amp 1 A", so the routing is easier to read. | — |
| `term.device-profile` | Remembers your output names and setups for this device, so the next time you can reuse them with one click. | `term.output-name` |
| `ctl.guide-me` | Answer a few questions about your system and the app builds the routing for you. You can change everything afterwards. | `ctl.template` |
| `ctl.view-speakers-matrix` | Speakers shows one card per box, easier to start with. Matrix shows everything in a dense table, faster once you know it. | `term.speaker` |
| `term.live-coherence` | How trustworthy each frequency is right now, from 0 to 1. Faded or missing parts of the curve are unreliable at the moment, e.g. because of noise. | `term.coherence` |
| `ctl.live-source` | Choose what to watch: one speaker on its own, or a whole input through your playback system to see the finished result. | `term.continuous-verify` |
| `ctl.tf-averaging` | How many recent frames are averaged. Few frames react quickly but jump around; many frames are calm but slow. | `term.live-tf` |
| `ctl.freeze-delay` | The app removes the sound's travel time so the phase stays readable. Freeze it if you want changes in timing to show up in the phase. | `term.phase` |
| `ctl.live-extend` | The live measurement stops after two minutes for safety. Click to keep going for another two minutes. | `ctl.stop` |
| `term.reference-trace` | A frozen curve you saved, shown dashed, so you can see what changed since. | `term.snapshot` |
| `term.continuous-verify` | Play test noise through your playback system with the new filters and watch how close the result is to the prediction. | `term.verify`, `term.prediction` |
| `metric.cut-only-trim` | If windowing pushed any filter slightly above 0 dB, all filters are turned down by the same small amount so the cut-only rule holds and the balance between speakers stays the same. Usually 0. | `term.cut-only`, `metric.max-gain` |
| `ctl.spread-band` | The shaded area shows how much the positions differ. Where it's narrow, the correction helps everywhere; where it's wide (often in the bass), it can only help on average. | `term.position-spread` |
| `metric.measured-full-period` | The response including everything the room adds over time, also the late echo. In a reverberant room the bass looks a bit stronger here than in Design. That's expected. | `metric.measured-design-window` |
| `metric.measured-design-window` | The same measurement, but cut off after half a second, as the filter design sees it. Late echoes can't be corrected by a filter anyway, so the design leaves them out. | `metric.measured-full-period`, `term.ir` |
| `term.peak-hold` | A thin dotted line that remembers the loudest level each band reached. Useful to catch short bursts; press Reset to start over. | `term.rta` |
| `term.level-ladder` | Before the first measurement, the app turns each speaker up in small steps and listens. Only if every step sounds as expected does it allow measuring. It takes about half a minute. | `term.watchdog-trip`, `ctl.level` |
| `term.expected-level` | From the first quiet steps the app knows how loud the next step should be at the mic. If it's much louder or doesn't change at all, it stops. | `term.level-ladder` |
| `term.watchdog-trip` | The app listens all the time while it plays. If the mic suddenly hears much more than expected (for example, someone turned up an amp), it stops immediately. | `ctl.stop` |
| `term.ladder-stale` | You changed something that affects loudness (device, trim, a filter). Run the ladder again so the app knows the new levels. | `term.level-ladder` |
| `term.valid-band` | A tweeter is never played bass, so its measurement says nothing below its stimulus limit. The app dims that part of the curve and doesn't correct there. | `term.stimulus-protection` |
| `term.profile-limit` | The safety profile decides which outputs einmessen may use at all. You can still set up speakers on other outputs, but they stay silent until the profile allows them. | `term.hard-cap` |
| `ctl.out-floor` | If a tweeter was ever set up on this output, einmessen keeps playing it only high-passed, even after you change the speakers, in case the tweeter is still plugged in. Lower it only when you're sure nothing delicate is connected there. | `term.stimulus-protection` |
| `term.unverified-take` | The app couldn't confirm that the recording kept perfect timing, usually because the room was too noisy. It leaves such takes out of the design; measure that position again when it's quieter. | `term.take`, `term.clock-discontinuity` |
| `warn.few-positions` | A correction from one or two points follows interference that only exists there (comb filtering between speakers, a single room mode). At other seats the correction can then make things worse. Measure 5–7 positions within about 50 cm of the head. | `term.spatial-average` |
| `warn.positions-recommended` | More positions make the spatial average more representative for the listening area, especially in the bass. | `term.spatial-average` |
| `term.db-spl` | The usual loudness number: 0 dB is the threshold of hearing, a loud club is around 100 dB(A). The letter says how it's weighted. | `term.weighting` |
| `term.spl-estimate` | The level is calculated from the mic's calibration file. Cal files write their sensitivity differently and the chain can add offsets, so it can be off by a few dB. Check it once: run REW's SPL meter next to einmessen, or use a 94 dB calibrator. | `term.sensitivity`, `term.db-spl` |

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

- **Since D-051: top-left corner, fixed (§15.1).** Superseded placement: ~~top bar, right-most, 96×32px~~. Fill `--stop`, white `■ STOP` bold, never disabled,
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
  live TF 120 s per program (extendable by an explicit `+120 s`, §13.3). The app stops itself at the end.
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
● PLAYING  L R Sub  −40.0 dBFS RMS  ▕████████░░░░▏ 00:21 / 00:33      (STOP is at the top-left corner, §15.1)
```
- Channel letters are channel-coloured chips; the progress bar shows elapsed / total; countdown in `--fs-mid` mono.
- `Level ▾` opens the level popover (also embedded in Setup section 4):
  - Horizontal slider −80…−20 dBFS (the scale shows context above the cap; the handle can't go there). The region above the cap is drawn with `--cap-hatch` and a vertical cap line labelled
    `cap −30`. The handle stops at the cap; the numeric field clamps and flashes `--warn` for 600 ms if you type more.
  - Buttons `−6` `−1` `+1` `+3`. Arrow keys ±1 dB, Shift ±3 dB. Changes ramp over 50 ms. (Raising while a level check
    plays, limited to +3 dB per action and one raise per 500 ms, is **later (D-033)**: it needs a governed live gain. Until
    then the interim below applies.)
  - **Interim (engine has no live gain yet):** any level or trim change during a level check stops it. Inline in the
    level-check row, not as a toast: `Stopped: level changed to −42.0 dBFS. Start again to hear it.` Next to it the start button
    with the updated label, not focused and never auto-restarted. The AE has confirmed this interim; the governed live gain
    with the +3 dB / 500 ms rule is later (D-033).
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


### 5.6 Level ladder and acoustic watchdog (E-14b) — P0

A measurement starts only after a valid **level ladder**: the engine plays pink on one driver at a time in steps from −50 dBFS
up to the measurement level (≤ cap), 2 s per step, and checks that the mic level rises as expected. The acoustic watchdog
also guards every later playback.

- **Where:** Setup §4 *Safety & level*, below the output level, as `Level ladder`, replacing the level checks as the required
  step (the level checks stay as an optional manual look, available only after the ladder).
- **Before the ladder** (chain gain unknown, AE E-14b): every output on a channel without a valid ladder is limited to
  **−50 dBFS RMS**, Identify included. Identify buttons then read `▶ 1 s · quiet test tone, −50 dBFS (before level
  calibration)`, and the level control shows `−50 until the level ladder has run` for those channels. Level checks are
  disabled with "Run the level ladder first". Setup order: Identify (quiet) → level ladder → optional level check → measure.
  If the engine still refuses an output with `ladder-required` (a UI bug, since the UI shouldn't offer it), show inline
  `✕ Not played: this channel needs the level ladder first (above −50 dBFS).` and log the code. Measure shows a compact ladder status row above the start button.
- **Start button** (§5.3 label rule): `▶ Level ladder · L R Sub · −50 → −35 dBFS · 2 s steps · 36 s`. It needs the
  before-any-sound checklist. No shortcut, no auto-start, and STOP/Esc/hidden tab work as always.
- **Progress:** one row per driver, one cell per step (`−50 −47 −44 …`), filled as each step passes; the current cell is
  animated and shows the mic level at that step (`−71.2`). Each row ends with `✓ ok` or `✕ {reason}`. Header:
  `Ladder · Sub · step 4/6 · 00:18 left`. Drivers run one after another.
- **Result:** `✓ Level ladder ok 23:41 — valid for this setup` (green chip in §4 and in Measure's status row).
- **Abort texts** (one line cause + one line action; numbers from the event; the code goes in the tooltip's value line):

  | Code | Text |
  |---|---|
  | `ladder-peak` | `✕ Stopped: the mic peaked at {x} dBFS on {driver} at {level} dBFS. Lower the amp gain or move the mic away, then repeat.` |
  | `ladder-loud` | `✕ Stopped: {driver} was louder at the mic than expected at {level} dBFS ({x} dB over). Check the amplifier gain before going on.` |
  | `ladder-nonlinear` | `✕ Stopped: {driver} didn't get louder in step with the level ({in} dB more in, {out} dB at the mic). Something in the chain may limit or switch. Check it, then repeat.` |
  | `ladder-no-signal` | `✕ Stopped: no sound from {driver} at the mic. Check routing, amplifier and mute, then repeat.` |

  After an abort, nothing else plays; the button reads `▶ Repeat level ladder · …` (not focused).
- **Stale** (`ladder-stale`: device, routing, trim or stimulus HP changed, or **older than 30 min**): the chip turns
  `↻ Level ladder out of date ({what changed} / older than 30 min). Repeat it before measuring.`, and outputs fall back to
  −50 dBFS. A countdown in the chip's tooltip shows when it expires (`valid for another 12 min`), with the repeat button next to it (navigation only from other views).
- **Measure:** while the ladder isn't valid, the start button is disabled with the reason `Run the level ladder first (Setup →
  Safety & level)` and a `Level ladder…` link that only navigates. Disabled-reason priority (§5.5): after "safety check not
  done" and "not allowed by the safety policy".
- **Watchdog trip** during any later playback (measurement, live TF, preview): output stops, red banner per reason, and the
  ladder becomes stale. All start with `Stopped by the acoustic watchdog:` and end with `Nothing saved.` + the action:

  | Reason | Middle | Action |
  |---|---|---|
  | `mic-peak` | the mic peaked near full scale on {driver}. | Lower the amplifier gain or move the mic, then repeat the level ladder. |
  | `mic-rms-abs` | it got too loud at the mic on {driver} (above the safety limit). | Check the amplifier gain, then repeat the level ladder. |
  | `mic-rms-expected` | the mic got much louder than expected on {driver}. | Something in the chain changed; check it, then repeat the level ladder. |
  | `mic-lost` | the mic input disappeared. | Reconnect the mic and reopen audio. |
  | `mic-silent` | the mic went silent while {driver} played. | Check the mic and its cable, then repeat. |
- More ladder states (worker-ui wording, approved): after a reload or audio reopen, `— Level ladder needed for this audio
  session (last ok 00:44)` (tip: "The ladder is valid for one audio session and 30 min; the stored result is only a
  reference."); abort `ladder-no-acoustic-input`: `✕ Stopped: the input hears no room sound at all (a loopback or a dead
  input?). Choose the measurement mic as input, then repeat.`; abort `ladder-stale`: `✕ Stopped: the audio session changed
  during the ladder. Repeat it.`
- **Dock** (§12): run badge `● Ladder Sub · −41 dBFS · step 4/6`; the live lane shows the mic RTA and the `output (digital)`
  line of the current step; SPL keeps running. Nothing else changes.
- Learning mode caption: `The app raises the level step by step and checks that the mic follows. If anything is louder or
  stranger than expected, it stops.`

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
| Design, no usable take | "No usable measurement yet. Measure at least one position (5–7 recommended)." Also when excluding unverified takes leaves none (`no-usable-take`, D-047): "All takes are unverified. Measure again, or use a take anyway (Measure → take menu)." | `Go to Measure` |
| Design, 1–4 positions | Computes (D-048: never an error). Variant cards show `! few positions` (< 3 per driver, warning) or `ⓘ 5–7 positions recommended` (3–4, info) | — |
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
**Engine and design warnings** never show raw engine strings in the UI. Each code has a plain-language template (cause + what
to do, numbers rounded to 2–3 significant digits); the code and the raw text go into the tooltip's value line. A variant card's
subtitle reflects what was actually designed (e.g. `LF phase correction off` when the design switched it off).
Design issue templates (all codes from `einmessen_design`; `{…}` from the issue's parameters, numbers rounded to 2–3 significant
digits; the raw string goes in the tooltip's value line). A code without a template shows `Design message ({code}). Details
in the tooltip.`

| Code | Sev. | Text | Action |
|---|---|---|---|
| `ap-validation-failed` | warning | LF phase correction is off for this variant: the sub's roll-off model couldn't be confirmed (group-delay error {x} % at {f1}–{f2} Hz, limit 10 %). Use a roll-off profile from another measurement, or leave it off. Card subtitle: `LF phase correction off`. | `Choose roll-off profile` |
| `rolloff-self-with-cluster` | warning | The roll-off model comes from the bass-weighted head-cluster average. A profile from a broad, clean measurement is usually more reliable. | `Choose roll-off profile` |
| `alignment-at-range-limit` | warning | {driver}'s best delay ({ms} ms) is at the edge of the scan range, so the real optimum may lie outside. Check the routing and speaker placement (in Live: the latency budget limits it). | — |
| `alignment-band-narrow` | warning | Alignment of {driver} at {fc} used only {lo}–{hi} of valid band, so the delay is less certain. Check it with a verify measurement. | — |
| `alignment-low-snr` | warning | The alignment band of {driver} at {fc} is noisy (SNR below 20 dB over {pct} % of it), so the delay may be off. Measure with more blocks or a higher level. | — |
| `alignment-manual` | info | Delay ({ms} ms) and polarity ({normal/inverted}) of {driver} are set manually (no scan). | — |
| `alignment-band-empty` | error | Automatic alignment of {driver} at {fc} isn't possible: too little valid band near the crossover. Set delay and polarity manually. | `Set alignment manually` |
| `band-clipped-stimulus-hp` | warning | Correction for {name} starts at {f}: below that the measurement had no usable signal (stimulus limit). | — |
| `band-empty-stimulus-hp` | error | No correction for {name}: its band {lo}–{hi} lies below the valid measured range (stimulus limit). Check the stimulus limit and the crossover. | `Open {name} in Setup` |
| `cut-only-trim` | info | All filters were turned down by {trim} dB so none goes above 0 dB (max gain before was {worst} dB). | — |
| `cut-only-trim-large` | warning | The cut-only trim is unusually large ({trim} dB). Usually the latency (pre-delay) is too short for the phase correction: increase it, or turn the phase correction off. | `Open Filter settings` |
| `cut-only-trim-excessive` | error | Internal error: the filters needed more than 3 dB of trim to stay cut-only. Export is blocked. This is a bug, not a setting; please keep the session file. | — |
| `cut-only-violated` | error | Internal error: the cut-only check failed ({gain} dB at {f}). Export is blocked. This is a bug, not a setting; please keep the session file. | — |
| `fir-truncation-large` | warning | Filter is truncated ({err} dB / {deg}° from the ideal). Increase the latency (pre-delay) or turn the phase correction off. | `Open Filter settings` |
| `legacy-xo-ignored` | warning | Crossover {edge}: Setup says {fc} / order {n}, this variant says {fc2} / order {n2}. The Setup value is used. | `Open Setup → Speakers` |
| `level-outlier` | warning | {driver} is {x} dB away from the other drivers' level. Check its trim, amplifier gain and routing; the design keeps one common target level. | — |
| `phase-mismatch` | warning | Crossover {edge} is {phase} phase in Setup, but this variant says {phase2}. The Setup setting is used. (Usually only with old or hand-edited settings.) | `Open Setup → Speakers` |
| `cal-not-increasing` | error | The calibration file can't be used: its frequencies aren't in increasing order. Check that it's the right file (REW/miniDSP text). | `Load another file` |
| `cal-too-few-points` | error | The calibration file has only {n} rows ({min} needed). Check that the file is complete. | `Load another file` |
| `calibration` | error | The calibration file can't be read ({detail}). Check the file format. | `Load another file` |
| `topology` | error | The routing has an error: {kind text from §9.4}. Fix it in Setup. | `Open Setup → Speakers` |
| `predict` | error | Can't compare: {reason}. Reasons: `this is a verify measurement, not a design input` · `no design measurement at this position` · `the sample rates differ` · `the filters match no driver`. | — |
| `few-positions` | warning | Fewer than 3 measurement positions for {driver}. The correction may follow interference that only exists at those points. Measure 5–7 positions within about 50 cm of the head. | `Go to Measure` |
| `positions-recommended` | info | 5–7 positions recommended ({driver} has {n}). | `Go to Measure` |
| `design-uses-unverified-take` | warning | This design uses {n} unverified take(s) ({positions}): their clock-slip check was inconclusive. Measure those positions again if you can. | `Go to Measure` |
| `no-usable-take` | error | No usable take for {driver}: the remaining takes are unverified. Measure again, or use a take anyway. | `Go to Measure` |

- `ap-validation-failed` with reason `stimulus-hp` (no numbers): "…couldn't be confirmed: the sub's valid band doesn't reach low
  enough (stimulus limit). Use a roll-off profile from another measurement, or leave it off."
- Placement: a variant card is itself a button, so it shows glyph + text only. The action buttons of the **selected** variant's
  issues appear as a row under the Design toolbar (glyph + text + action).

Audio-open refusals (WD-2; input select placeholder `Choose the measurement mic…`; Open audio disabled with "Choose the
measurement mic as input first."):

| Code | Cause | Fix |
|---|---|---|
| `input-required` | No measurement mic chosen. | Choose the measurement mic as input, then Open audio. |
| `input-not-allowed` | This input can't be used as the measurement mic ({reason: same device as the output / not allowed by the safety profile}). | Choose your measurement mic as input, then Open audio. |
| `input-not-verified` | The browser opened a different input than the one you chose. | Choose the mic again (check the system's audio settings), then Open audio. |

`legacy-xo-ignored` and `phase-mismatch` confirmed by worker-design (topology.py resolve()): one warning per affected edge;
`protect-lp` edges never trigger them.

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

## 9. Setup: speakers & routing (D-034, owner request 2026-12-22 "neat interfaces for speaker and channel assignment") — concept v2

Data model: architecture §11.2 `Topology` (inputs, drivers with band edges, routes, `refDriver`, `timingRefDriver`,
`validateTopology()` → `TopologyIssue[]`), plus the UI additions requested in §9.F. This replaces the channel map (§1.4 item
2) and §8.3–§8.5/§8.7 once it's scheduled. Until then §1.4 stays as is.

Owner (verbatim): *"Have UX think about neat interfaces for configuring things like speaker and channel assignment that is
not hard coding our setup, easy to understand and to use."*

### 9.A Three interaction models compared

| | **A. Matrix + driver table** (§9.1–§9.5) | **B. Patchbay graph** (inputs → drivers as nodes, cables) | **C. Speaker builder** ("add a speaker → 1/2/3-way → outputs") |
|---|---|---|---|
| Mental model | DSP processor / console routing page | Patch cables, signal flow | Physical boxes on the stage |
| Pros | Dense, every number visible, fast with the keyboard, scales to 16+ outputs, familiar from speaker processors | Shows signal flow and shared drivers at a glance; good for explaining | Matches how people think ("I have two 2-way tops and a sub"); defaults per box type; hard to build nonsense |
| Cons | Abstract for newcomers; the "why" of a route isn't visible; crossovers are cell contents | Crossovers don't fit a cable view; cluttered beyond ~8 drivers; slow to edit precisely; drag-heavy (poor on touch and keyboard) | Unusual routings (one input into many boxes, delay fills fed from a mix) need an escape hatch; less dense |
| Pros (D-038) | ★★★ | ★ | ★★ |
| Newcomers (D-038) | ★ | ★★ | ★★★ |
| Accessibility / keyboard | ★★★ | ★ | ★★ |

**Recommendation:** C as the default view and A as the pro view of the **same** model, switchable with a segmented control
`Speakers | Matrix` (remembered per browser). B isn't an editor: a **read-only routing diagram** (P2) in the help panel and in
Learning mode, generated from the model, for explaining. Both editors edit the same Topology, so switching never loses or
converts anything.

### 9.B Speakers view (default) — mockup 1440×900, Setup section 2

```
┌ 2 Speakers & routing ─ [Speakers | Matrix] ─ Template ▾ ─ [Guide me…] ─ [▶ Check all outputs…] ──── ✓ valid · 5 drivers · 1 run ┐
│ Inputs:  [L] [R]  + input                                                   Profile limit: outputs 1–3 (strict) ⓘ          │
│ ┌ Main L · 2-way ───────────────┐ ┌ Main R · 2-way ───────────────┐ ┌ Sub · shared Σ ──────────────┐ ┌ + Speaker ──────┐ │
│ │ plays  L                      │ │ plays  R                      │ │ plays  L + R                 │ │ full-range      │ │
│ │ ■ Low   out 1 ▾  ▶ ✓ heard    │ │ ■ Low   out 3 ▾  ▶ — not yet  │ │ ■ Sub   out 5 ▾  ▶ ✓ heard   │ │ 2-way · 3-way   │ │
│ │   ⇄ XO1 1.6 kHz LR4 zero      │ │   ⇄ XO2 1.6 kHz LR4 zero      │ │   ⛨ HP 25 Hz LR4 min         │ │ sub · custom    │ │
│ │ ■ High  out 2 ▾  ▶ ✓ heard    │ │ ■ High  out 4 ▾  ▶ — not yet  │ │   ⇄ XO3 100 Hz LR4 zero      │ └─────────────────┘ │
│ │   stim HP 800 Hz ✓ confirmed  │ │   stim HP 800 Hz · confirm?   │ │                              │                     │
│ │ ▕▁▂▅██████▇▇▇▆▆▅▅▅▅▅▅▅▅▅▅▅▅▏ │ │ ▕▁▂▅██████▇▇▇▆▆▅▅▅▅▅▅▅▅▅▅▅▅▏ │ │ ▕███▇▅▂▁                   ▏ │                     │
│ │ group Mains · trim 0.0 · ⋯    │ │ group Mains · trim 0.0 · ⋯    │ │ group Sub · trim 0.0 · ⋯     │                     │
│ └───────────────────────────────┘ └───────────────────────────────┘ └──────────────────────────────┘                     │
├ Bands per input ───────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ L  ▕Sub ███████▏▕Main L Low ███████████▏▕Main L High ████████████████████████▏      20 Hz … 20 kHz                      │
│ R  ▕Sub ███████▏▕Main R Low ███████████▏▕Main R High ████████████████████████▏                                          │
├ Outputs ───────────────────────────────────────── [Used ✓] [Unused] [Search…] ─ device: {output device} (16) ─ Names… ─┤
│ 1 Main L Low · 2 Main L High · 3 Main R Low · 4 Main R High · 5 Sub · 6–16 unused                                     │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Speaker cards** (240 px wide, wrap to rows): name, kind (`full-range`, `2-way`, `3-way`, `sub`, `custom`), what it plays
  (input chips, multi-select; more than one input = shared Σ), and one row per **way** (driver):
  - colour swatch, way name, output select (`out 1 ▾`, with output names if given, used outputs disabled, outputs blocked by the
    safety profile disabled with the reason), `▶` Identify, identification state (`✓ heard`, `— not yet`, `✕ mismatch`);
  - its band edges in the compact form of §9.2 (shared `⇄`, protection `⛨`). Between two ways of the same box, the crossover
    is created automatically as one shared edge.
- A mini **band strip** per card (the box's ways on a log-f axis) and, below the cards, the full **bands per input** strip
  (§9.1) with gap/overlap hatching. Both update live while editing.
- Card footer: group, trim, `⋯` (rename, duplicate, change kind, delete with undo).
- `+ Speaker` card: choosing a kind adds a card with default ways, default edges (§9.D) and the next free outputs.
- Header: `Template ▾` (§9.3), `Guide me…` (§9.C), `▶ Check all outputs…` (§9.E), and the validation summary.
- The profile-limit chip shows which outputs the active safety profile allows (strict: 1–3), from `governor.allowedOutputs()`,
  with a tooltip naming the reason (`describePolicy()`). Display only; the governor still enforces.
- **Validation** as in §9.4, on the card/way/edge it concerns, with a plain-language line in Learning mode (e.g. `Main L's
  tweeter has no protection filter, so it would get bass. Add a high-pass.`).

**Ways and colours:** drivers get a colour per speaker (palette §2.3, speaker order), and ways of a multi-way box share the
hue with a pattern: `low` solid, `mid` dashed 6-3, `high` dotted 2-3 (traces and chips). Beyond 8 speakers, colours repeat with
a numeric badge. Names default to `{speaker} {way}` (`Main L Low`).

### 9.C Guided setup: "What do you have?" (mini-wizard, `Guide me…`)

A 5-step panel inside Setup section 2 (not a modal; the dock and STOP stay visible). Every step has `Back`, `Skip` and a live
preview of the resulting cards and band strip on the right. It produces a normal Topology, editable afterwards.

1. **Programme:** `Stereo (L, R)` · `Mono` · `L C R` · `Custom: [n] inputs`.
2. **Main speakers:** kind (`full-range` · `2-way active` · `3-way active`) and count per input (default 1 per input).
   Learning line: "Active = each way has its own amplifier output. If your boxes have one input each, choose full-range."
3. **Subs:** `none` · `1 shared (all inputs summed)` · `1 per side` · `custom`.
4. **Outputs:** auto-assigned in order (Main L Low → 1, Main L High → 2, …). A list lets you change each; outputs blocked by the
   safety profile are skipped automatically, with a note.
5. **Check:** `▶ Check all outputs…` (§9.E) or `Later`.

At the end: `Done — 2 inputs, 3 speakers, 5 drivers` and the speakers view. Crossover values come from the defaults (§9.D),
marked `default — adjust or measure` until changed.

### 9.D Defaults (decided by UX, AE to confirm; all are editable examples)

| Template / kind | Ways and edges | Routes / groups |
|---|---|---|
| `2.0 stereo` | 2 × full-range, no edges | L → Main L, R → Main R; group `Mains` |
| `2.1` | 2 × full-range + 1 sub; ⇄ 100 Hz LR4 zero; sub ⛨ HP 25 Hz LR4 min | L, R → mains; L + R → sub at 0 dB each (sum, AE: the design assumes the sum; −6 dB would leave the sub 6 dB short); groups `Mains`, `Sub` |
| `2-way active stereo` | per side low + high; ⇄ 1.6 kHz LR4 zero; high: stimulus limit **to confirm** (prefilled 800 Hz = XO/2) | per side; group `Mains` |
| `2-way active + sub` | as above + sub; ⇄ 100 Hz; sub ⛨ HP 25 Hz | as 2.1 |
| `3-way active + sub` | low/mid/high + sub; ⇄ 250 Hz, ⇄ 2.5 kHz, sub ⇄ 100 Hz; mid stimulus HP automatic 125 Hz (XO/2); high: stimulus limit **to confirm** (prefilled 1.25 kHz); sub ⛨ HP 25 Hz | as 2.1 |
| `L C R + sub` | 3 × full-range + sub; ⇄ 100 Hz; sub ⛨ HP 25 Hz | L, C, R → their mains; L + C + R → sub |
| `L C R + 1 sub per side` (Guide me) | 3 × full-range + Sub L, Sub R; ⇄ 100 Hz; subs ⛨ HP 25 Hz | L → Sub L and R → Sub R at 0 dB; C → both side subs at **−6 dB** each (coherent in the sub range: 2 × −6 dB = one sub at 0 dB, AE); no Sub C |
| `Custom` | empty | — |

- All template values are labelled `example — check against your speaker`. Once a measurement exists, the measurement-based
  suggestion (§9.E, architecture §11) is offered instead, as a suggestion only.
- The owner example (2 tops + 1 sub at 200 Hz / 22 Hz) is the `2.1` template with other values. It isn't a default.
- **Two subs:** `1 per side` works in v1 (aligned per side, warning `cross-sum-ignored`); several shared subs work with
  independent alignment and the warning `multi-sub-independent`. Joint alignment comes later (D-034).
- **Stimulus protection (safety, AE engine-spec E-03b):**
  - Two different things, kept apart in the UI: a **protection edge ⛨** is part of the designed filter (§9.2); the **stimulus
    limit** (`drivers[].protectionHpHz`, chip `stim HP 800 Hz`) is the driver's physical limit and only affects what einmessen
    plays to it (Identify, level check, measurement). It's never a design edge.
  - **Mandatory** for ways `mid` and `high`, and for any driver whose lower crossover is ≥ 500 Hz: the stimulus is high-passed
    at max(`protectionHpHz`, lower XO/2), LR4. Optional for `sub`, `low` and `full` (off by default: the sub's low end
    is needed for the roll-off model).
  - Applies to Identify, level check and measurement. The engine applies it in the spectrum of the periodic stimulus, so the
    measurement stays exact.
  - **The level isn't renormalised:** the set level is that of the unfiltered pink, and the filtered output is quieter. The way
    row shows it: `stimulus HP 800 Hz · plays −47.1 dBFS RMS at level −40` (tooltip `term.stimulus-protection`).
  - **A `high` way's stimulus limit (`protectionHpHz`) must be confirmed by the user**, never taken from a default silently: the field is prefilled
    with XO/2 and shows `confirm: manufacturer's minimum crossover?` with a `Confirm` button. Until confirmed, `▶` and
    measurements including this driver are disabled with "Confirm the tweeter's protection filter first". A compression driver
    often needs more than a dome tweeter.
  - A `mid`/`high` way without any lower edge → error `unprotected-hf-driver`; its `▶` is disabled.
- Defaults are marked `default` in the card until edited; Design shows the same edges (§9.2) and marks them `from Setup`.

### 9.E Physical identification ("which speaker did you hear?")

- **Identify** (`▶` per way): 1 s band-limited pink (§9.D) at the current level (≤ cap, safety §5.3; the checklist applies). The
  dock shows the output line and the mic RTA (§12.4), so you also *see* low vs high.
- After the burst, an inline question in the row (no modal, no sound): `What did you hear? [Main L Low ✓] [another speaker ▾]
  [nothing] [several]`.
  - `✓` marks `heard` (timestamped).
  - `another speaker` → pick it → offer `Swap outputs 1 ↔ 3` (one click, undoable).
  - `nothing` → hints: amp on? routing in the playback chain? mute? The row stays `not yet`.
  - `several` → hint: the output feeds more than one box, or a crossover outside einmessen is in the chain.
- **Check all outputs…**: a walkthrough over all drivers in order, one row at a time. **Each burst needs its own click** on
  `▶ Play output n` (no auto-advance into sound, §5.3); the next row is highlighted after an answer. Progress `3/5 checked`.
- Identification state is stored as `session.setup.identify {driverId: {result, at}}` and is invalidated automatically when the
  topology or the device changes. Measure shows `! 2 drivers not identified yet` as a
  warning (not blocking).
- **Automatic detection (P2, audio only after D-044).** It has to be safe for unknown outputs (a tweeter could be on any of
  them), so it never starts full band. Per output, a descending probe at −45 dBFS:
  1. Start with the stimulus HP at 2 kHz.
  2. Lower the HP one octave at a time (1 k, 500, 250, 125 Hz, full band), but only while the response one octave below the
     current HP stays within 12 dB of the in-band level.
  3. Otherwise stop: it's a mid/high driver with its lower edge there.

  Then suggest the type from the −10 dB edges (sub: upper < 200 Hz; tweeter: lower > 1 kHz; mid: lower 100–500 Hz and upper
  2–8 kHz; otherwise woofer/full-range), and a crossover per neighbouring pair (geometric mean of the overlapping −6 dB points,
  rounded). The UI shows a per-output progress (`out 2: probing 500 Hz…`) and suggestion chips (`Looks like a tweeter
  (−10 dB at 1.9 kHz)`, `Use`). The user confirms type, crossover and protection HP; nothing is applied silently.

- **Protection floor per output (AD RT-3b):** an output keeps the highest stimulus HP any driver on it has needed (chip
  `floor 900 Hz` in the outputs line, not ⛨, which means a designed filter edge). New templates or speakers on that output
  inherit it. Lowering it is an explicit action per output: `Lower the protection floor of output 2 (900 Hz)? Only if no
  tweeter or mid driver is connected there any more.` [Lower to {x}] [Keep floor] (Keep is the default focus; {x} is what the
  current routing needs, or `full range`). Template confirmations name the outputs that keep a floor.

### 9.F Device-agnostic outputs and device profiles

- The app knows only the chosen output device's **label and channel count**. Outputs are `1…n`; no system names are assumed.
- **Output names**: `Names…` opens an inline list to name outputs (`Amp 1 A`, `Rack 2 ch 3`). Names appear in all selects next to
  the number (`3 · Amp 2 A`).
- **Many channels**: the outputs bar filters `Used` / `Unused` / search; selects show used + the next 8 unused first, then
  `More…`. Default view shows used outputs only once more than 16 exist.
- **Device profiles**: saved per device label + channel count (output names and named topologies, e.g. `Club X`, `Home`). When
  the same device is opened again: `ⓘ Saved setups for this device: [Club X] [Home]`. One click applies one (with undo), never
  automatically. Stored per browser (IDB settings `device:<hash>`, architecture §11.2); the session keeps a snapshot of the
  output names, so exports stay self-contained.
- Wording rule (D-039): only `output device`, `output 1…n`, the device's own label and the user's names. Never a DAW, a virtual
  device or a product as a concept.

### 9.G Effects on other parts

- **Monitor dock / Measure:** Identify and level checks show the output line in the dock's live lane (§12.4). Measure lists
  drivers grouped by speaker (`Main L: Low ● High ●`), with the way patterns of §9.B in all traces. The runs line counts drivers.
  Unidentified drivers produce a warning before the first run.
- **Design:** edges come from Setup (`from Setup`), editable in both places (§9.2).
- **Export:** groups from the speaker cards (default `Mains`, `Sub`); one file per group or per driver (architecture §6).
- **Glossary (D-038):** new keys `term.speaker`, `term.way`, `term.stimulus-protection`, `ctl.identify-heard`,
  `ctl.check-outputs`, `term.output-name`, `term.device-profile`, `ctl.guide-me`, `ctl.view-speakers-matrix` go into §3.3 with
  learn texts in the next glossary batch (after the current sync is confirmed).

### 9.H Priorities

| Item | Prio |
|---|---|
| Speakers view (cards, ways, outputs, edges compact, validation, mini band strip), templates, defaults §9.D, stimulus protection | P0 |
| Identify per way + "what did you hear?" + swap fix | P0 |
| Matrix view (§9.1–§9.5) as the pro view of the same model, switch `Speakers \| Matrix` | P0 |
| Bands-per-input strip with gap/overlap hatching | P0 (was P1: newcomers need the visual feedback) |
| Guided setup (`Guide me…`) | P1 |
| Check-all walkthrough, output names, filter/search | P1 |
| Device profiles (saved setups per device) | P1 |
| Routing diagram (read-only patchbay) in help/Learning mode | P2 |
| Automatic driver/crossover detection | P2 (audio only after D-044) |
| Dragging band edges in the strip | P2 |

### 9.I Owner questions (collected, not blocking; D-044)

1. Are the template crossover defaults (§9.D, 100 Hz / 1.6 kHz / 250 Hz + 2.5 kHz) sensible starting points for your use, or
   should templates require an explicit value?
2. Two subs: one per side and several shared subs work in v1 with per-side / independent alignment and a warning. Is joint
   alignment of several subs needed soon?
3. Saved device profiles per browser: wanted (P1)?
4. Automatic detection by measurement (P2): interested?

### 9.1 Matrix view (pro): layout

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

The template list and its defaults are in §9.D (shared by both views). A template fills drivers on the next allowed outputs,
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
| `input-unrouted` | input header ! (warning) | {input} feeds no driver. Fine if it's an unused programme channel. |
| `driver-unrouted` | row ! (warning) | {driver} gets no input; no filter is exported for it. |
| `timing-ref-missing` | ⏱ column ✕ | Pick one driver as the timing reference for measurement runs. |
| `band-invalid` | edge cells ✕ | Low edge must be below the high edge. |
| `xo-mismatch` | edge cells ✕ | These drivers should share one crossover here. Link them to the same ⇄ edge. |
| `band-gap` | band strip ! (warning > ⅓ oct; info ⓘ below) | Gap {f1}–{f2} Hz between {a} and {b} for input {input}. |
| `band-overlap` | band strip ! (warning > ⅓ oct; info ⓘ below) | {a} and {b} overlap {f1}–{f2} Hz for input {input}. |
| `shared-driver` | Σ badge (info) | Fed by the sum of {inputs}. Your playback system must sum them (see export notes). |
| `unprotected-hf-driver` | way row ✕ | {driver} is a {mid/high} way without a lower edge or protection filter. Set one before it can play. |
| `driver-in-several-speakers` | card ✕ | {driver} belongs to more than one speaker. Remove it from one of them. |
| `speaker-kind-mismatch` | card ! | {speaker} is set as {kind} but has {n} ways. Change the kind or the ways. |
| `cross-sum-ignored` | sub cards ! | One sub per side: alignment is per side; bass summing across sides (Sub L with Main R) isn't optimised. |
| `multi-sub-independent` | sub cards ! | Several shared subs are aligned independently. Joint alignment comes later. |
| `field-invalid` | the field ✕ | {field}: {reason} (e.g. not a number, out of range). |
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

### 9.7 Tooltip texts

Moved into the central glossary, §3.3 group *Routing*, with learn texts in §3.4.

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

**The dashboard is the monitor dock maximised (D-041, §12.5):** on this view the dock grows upward and fills the main area. Its
SPL block becomes the SPL tile (§10.2.1), its spectrum pane becomes the RTA panel (live lane, §10.2.4) and the response panel
(context lane, §10.2.5), plus the tiles and the positions column. There's no second copy of the dock below it.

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

- **Big number** at ≥ 72 px (96 px at ≥ 1440 wide; it's the dock's SPL block maximised, §12.5): default `LAeq since reset`
  on the dashboard. Below it, smaller: `LAS` and `LCpeak max`. Clicking a figure swaps it into the big slot; the big-slot
  choice for the dashboard is stored per browser, separately from the dock's (dock default LAS).
- Tile layout, top to bottom: label line (`LAeq · since 07:31 ↺`), big number, unit line (`dBFS(A) · Slow · relative`, a
  button that opens the weighting/time menu), secondary figures, clip LED + peak, preset/limit line (when active), sparkline
  (P1).
- Controls: weighting `A | C | Z`, time `F | S` (Fast 125 ms / Slow 1 s), Leq period select `since reset | 1 | 5 | 15 | 30 |
  60 min` (sliding), `Reset` (resets Leq and peak max; one-click undo for 10 s in the tile).
- **Preset `DIN 15905-5`** (P1, owner D-039), in the weighting/time menu as `Preset: none | DIN 15905-5`:
  - Choosing it sets A-weighting, the big slot to `LAeq,30 min` (rolling), the secondary figures to `LCpeak max` and `LAS`, and
    turns on two limit lines: `≤ 99 dB(A) LAeq,30 min` and `≤ 135 dB(C) LCpeak`.
  - The tile shows a preset line `DIN 15905-5 · at the mic position, indicative — not a compliance measurement` (tooltip
    `ctl.din-15905`).
  - Each limit shows its margin: `LAeq,30 −6.4 dB to limit`, and turns `--warn` within 3 dB and `--error` above it, with text
    (`above limit`), never colour only.
  - **While SPL is only relative (P0 state), the limits can't be compared** (dBFS isn't dB SPL): the preset still sets the
    figures, but the limit lines read `limits need SPL calibration` and show no margin.
  - Leaving the preset (`Preset: none`) restores the previous settings. The preset is stored per browser.
- **Calibration state is part of the number, never only colour (D-052, AE E-80):**
  - **With a cal file (Sens Factor):** primary unit `≈ dB SPL` with weighting, e.g. `≈ 78.4 dB(C)`, and the badge `≈ dB SPL (from
    the cal file, not yet verified)` (tooltip `term.spl-estimate`). dBFS stays visible small as the secondary unit (`−41.6
    dBFS(C)`).
  - **After verification:** the `≈` goes and the badge reads `dB SPL (verified against REW, ±1 dB)` or `dB SPL (calibrator, 94
    dB @ 1 kHz)`, with the date.
  - **No cal file / unknown mic:** dBFS only, `relative — no SPL calibration` (as before).
  - **Safety always stays in dBFS:** the level control, cap, ladder, watchdog, limits and all warnings use dBFS only; no dB SPL
    value ever appears next to a safety number, so nobody reads "85 dB SPL" as a limit. The DIN 15905-5 limit lines compare
    in dB SPL, but only once verified; before that they read `limits need verified SPL` with no margin.
- **SPL verification** (dialog, from the SPL badge `Verify against REW…` or `Calibrate…`; owner present, never by agents):
  1. `Start REW's SPL meter by hand: same mic, same cal file, C-weighting, Slow.` [Next]
  2. `einmessen plays pink noise by the normal rules (ramp, cap) for at least 20 s.` A labelled start `▶ Play pink · L · −35 dBFS
     · 30 s` (§5.3); the dialog shows einmessen's own `LCeq,10 s` live.
  3. `Type in REW's LCeq over the same 10 s:` [ ___ dB ] → einmessen shows both and the difference Δ.
  4. Result: |Δ| ≤ 0.5 dB → `✓ verified (Δ {x} dB)`; Δ ≈ +2.8 dB → `Sign of the cal file's sensitivity corrected — please repeat
     the check.`; otherwise `Deviation {x} dB — please report it (the formula may not fit this mic).` (keeps `≈`).
  5. A second level (−40 dBFS) to confirm, same steps; both must pass.
  - Alternative path `Calibrate with 94 dB @ 1 kHz…`: put the calibrator on the mic, read 10 s, done.
  - Cancel at any step leaves the `≈` state unchanged; STOP/Esc work as always.
- Weighting runs on the audio thread (time-domain IIR, as needed for F/S and LCpeak). At 44.1 kHz the A/C curves are
  approximations above 10 kHz; the tooltip says "indicative".
- (P1) Sparkline of the big figure over the last 10 min (40 px high, full tile width, same unit; hover shows time + value).
- (P1) Optional user limit (`Warn above {x} {unit} {figure}`, set in the menu) that turns the tile border `--warn` with the text
  `above limit`. It's only a display: the app has nothing to do with the PA's level. Like the DIN limits, it needs SPL
  calibration when given in dB SPL.
- On every other view the same meter is the monitor dock's SPL block (§12.2). **No separate status-bar "mini SPL" readout**:
  the dock replaced it (§12.6). The US-010 criterion "status-bar mini SPL readout on every view" is satisfied by the dock's
  SPL block, which is visible in every session view.

#### 10.2.2 Meters tile

- Mic input: RMS bar + peak tick + numbers (`−38.3 dBFS RMS / −27.1 peak`), a room-noise marker on the bar once recorded
  (`room −79`), clip indicator (latched until clicked). No Setup hints here.
- Programme input (if configured): its own bar, labelled `programme (electrical)`, with the device + channel tag. Not
  configured: `Programme input: not configured` as a link to Setup §1.
- Output: during playback one small bar per playing driver with its name and level; otherwise the `last run` levels
  (`last run P3: L −45 · R −45 · Sub −45`), greyed.
- Links: the mic line → Setup §1 (device) / §3 (cal); the programme line → Setup §1 (programme input). Links navigate only.

#### 10.2.3 Status tile

One line per fact, each a link that only navigates (never starts anything):

| Line | Text examples | Link target |
|---|---|---|
| Output | `○ Output off · strict · cap −35` / `● PLAYING · Measure P3` | Setup §4 (when off) / the view of the running program |
| Rate + cal | `48 000 Hz · Cal ✓` / `Cal ! none` | Setup §1 / Setup §3 |
| Ladder | `Ladder ✓ (valid 22 min)` / `↻ ladder out of date` / `— ladder needed` | Setup §4 |
| Variant | `Variant DJ · latency 500 ms`; groups differ: `Variant Live · latency Mains 12.0 ms · Subs 15.0 ms` (≤ 2 groups inline; 3+: `max 15.0 ms`, all groups in the tooltip) | Design, that variant selected |
| Design | `Design ✓ current` / `↻ out of date ({what changed})` / `✕ invalid ({reason})` | Design |
| Export | `Export — never exported` / `✓ matches design` / `↻ files older than design` | Export |
| Room noise | `Room noise ✓ 12 min ago` / `! not recorded` / `↻ older than 30 min` | Setup §5 |

Problems (`!`, `↻`, `✕`) come first in the tile; when everything is fine the tile shows the lines in the order above. Every line
starts with its label before the glyph (`Design ↻ out of date (crossover)`), so a sorted line still says what it's about.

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
  averaging `Slow` or `Infinite` and enough data (engine: 15 s), and smoothed to at least 1/6 oct. Bands where the programme
  is less than 10 dB above the mic noise floor are hidden (needs a Diff noise reference). Diff is a **mode** of the RTA panel
  with its own dB axis (symmetric, ±10…±30 dB); it's never overlaid on the dBFS traces.
  - Toggle chip `Diff`, right-aligned in the title row (tooltip `term.rta-diff`); disabled with its reason
    (`Open a programme input in Setup first…` / `Waiting for the programme analysis…`).
  - Panel title in Diff mode: `MIC − PROGRAMME · ≥ 1/6 oct · {n} s avg · dB`.
  - Collecting state: `Collecting (15 s average needed)… The difference needs at least 15 s of music on both the mic and the
    programme input.`
  - Label line above the plot: `≈ magnitude from programme · not a measurement ⓘ`. The ⓘ tooltip carries the full text:
    `Approximate magnitude from programme (power ratio): no phase, no coherence, biased by room noise and reverb.`
  - Noise-reference warning chip, by state:
    - no Setup room noise: `! no room-noise reference: noisy bands aren't hidden` + link `Record it in Setup (music off)`
      (navigates to Setup §5, starts nothing);
    - room noise recorded in an earlier audio session (the per-band reference lives only in the live worker, so it's gone
      after a reload or reopen): `! room noise not recorded in this audio session: noisy bands aren't hidden` + link
      `Record it again in Setup (music off)`;
    - reference current: no chip; older than 30 min: `! noise reference out of date ({age} ago): noisy bands may show` + link
      `Record it again in Setup (music off)`.
  - Setup §5 shows the age next to the time (`07:08 (12 min ago)`) and a prompt when needed: earlier session → `Recorded in
    an earlier audio session: record it again (music off) so the dashboard Diff can hide noisy bands.`; older than 30 min →
    `Older than 30 min: record it again (music off), the room may have changed.`
- **Unit case in tile titles:** the title style uppercases only the tile's name (`FFT RTA`, `MIC − PROGRAMME`, `METERS`).
  Parameters and units keep their case: `FFT RTA · 1/3 oct · Slow · dBFS`. Never `DBFS`, `HZ`, `S`.
- `Peak` hold per band (thin, 50 % opacity), cleared by `Reset`.
- `📌 Snapshot` (P1): freezes the currently shown RTA traces (mic, programme, or the Diff trace in Diff mode) as one capture.
  - Default name `Snap 12:44` (time), editable by double-click on its chip; up to 8 per session (the 9th asks to replace the
    oldest).
  - Each appears as a legend chip with a dashed 3-3 trace at 60 % in a neutral grey ramp (not a driver colour). Chip actions:
    click toggles visibility, double-click renames, `×` deletes (undo 10 s).
  - A snapshot keeps its mode (RTA or Diff) and is only shown in that mode, with the resolution it was taken at.
  - Stored in the session (`session.traces`), listed in the help/Guides as "reference traces"; exported with the session file.
- **Target overlay on the RTA** (P1) only in `Diff` mode or with `Reference: pink noise` selected, as **shape only,
  level-matched** (median of measured − target over 500 Hz–2 kHz), at most 1/3-oct resolution, labelled `target shape,
  level-matched`.
  - Control: a `Target` chip in the panel title row, next to `Diff`; disabled outside those two modes with the reason
    "The programme's own spectrum would dominate; use Diff or pink noise".
  - The target comes from the active variant (`Variant DJ` in the chip's tooltip); without a design: disabled with "No design
    yet".
  - Style: white dashed 6-4 at 70 %; re-matched whenever the trace's 500 Hz–2 kHz median moves by more than 1 dB.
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

- The same rows as Measure (★ MLP, ◎ cluster labels, per-driver grade glyphs, take count `2 takes`, time), the same `⋯` menu
  (rename, set as MLP, cluster tag, exclude, takes, delete). Row height 30 px; labels never truncate (they wrap).
- Below the rows: the **Last run** card: `P3 · 12:41 · good · Q10 L 41 · R 39 · Sub 33 · drift 8.0 ppm`, with the Learning
  verdict line in Learning mode.
- Click on a row → selects that position and highlights it in the dashboard's response panel (its curve 1.5 px, others dimmed);
  double-click → opens Measure with that position selected. Neither starts anything. (P1) a `▶ Re-measure P4 · L R Sub · −40 dBFS · 33 s` button under the
  grid. It is **never** a single click on the grid itself: the labelled button follows §5.3, and the run state machine (§5.5)
  shows on the dashboard as a compact progress bar in the Last-run card.

#### 10.2.6b Learning captions on the dashboard (§3.6)

One line under each tile/panel title, Learning mode only, dismissible per panel (remembered):
- SPL: `How loud it is at the mic right now. "relative" means it's not calibrated to real sound pressure yet.`
- Meters: `The mic's level (and the programme input's, if set). Keep peaks below −12 dBFS.`
- Status: `What's ready and what needs attention. Click a line to go where you can fix it.`
- RTA: `What the mic hears right now; pink noise reads flat.` (Diff mode: `Music at the mic compared with the mix: a rough idea of
  what the room adds. Not a measurement.`)
- Response: `The measured average, what the filters will do, and the target. Close to the dashed line is good.`
- Positions: `Where you've measured. Green dots: clean measurements. Click a row to highlight it.`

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
- **Unverified takes (D-047):** a take whose clock-slip check was inconclusive (high noise) gets the grade `◐ unverified`
  (amber, not green) instead of good. It's **excluded from designs by default**.
  - The result card says `◐ unverified: the clock-slip check was inconclusive (too much noise). Redo recommended.` with
    `Redo` as the focused button and `Keep (excluded from designs)` as the second. There's no auto-keep for it.
  - Position row: grade glyph `◐` + `unverified` in the tooltip; the `⋯` menu has `Use this take anyway` (with a confirm line
    `The design will include a take whose timing couldn't be verified.`). Then the row shows `◐ used anyway` and the design
    records it (`design-uses-unverified-take` on the variant card and in the export metadata).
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
  - Timing: `Sub vs main timing {+0.04} ms of predicted (±0.25)` and polarity `✓`, from the group delay of the summed
    response in the crossover band (verify measures per input, sub and main together). Valid only if the mic is at the
    measured position; otherwise shown greyed as `info — mic not at a measured position`.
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

Moved into the central glossary, §3.3 groups *Live analysis* and *Workflow*, with learn texts in §3.4.

---

## 11. Measure view during a run: live spectra and progressive results (D-040) — P0 for U5

Owner (verbatim): *"If there is a measurement running, I absolutely want to see a spectrum. Maybe multiple, the test signal
and the measurement. All of the measurements when we can separate them."*

Confirmed by the audio engineer (validity, labels, metrics) and the architect (events, architecture §3.4).

### 11.1 Layout while a run is active (1440×900)

While `measure.phase` is `countdown`, `playing` or `analysing`, the guidance card collapses to one line
(`P3 — 10 cm right of head · mic 0°, ear height`), and the main area becomes the **run monitor**. Since D-041 the
*Played & heard* layers live in the **monitor dock** (§12.4: live lane = mic RTA + ambient + output (digital)); the main
area holds *Separated per driver* and *Convergence* at full height. The sketch below shows the logical content:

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

### 11.2 "Played & heard" (in the monitor dock's live lane during runs, §12.4)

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
- **SNR / fade by SNR**, labelled from the event's `snrSource`, in the readout and on the SNR tab:
  - `ambient` (block 1): `SNR (est. from room noise)`;
  - `blocks` with 2 blocks: `SNR (preliminary, 2 blocks)`, shown smoothed (the interim magnitude is 1/6 oct anyway);
  - `blocks` from block 3 / final: normal SNR (§4.2, §4.5).
- **Interim warnings** (event `warnings[]` per driver), shown as chips on the driver's row in the convergence strip and in the
  readout, each with a tooltip:

  | Flag | Chip | Tooltip short |
  |---|---|---|
  | `hf-preliminary` | `HF preliminary` (and the hatch above 10 kHz) | Above 10 kHz the interim result can still shift; the final analysis settles it. |
  | `unsettled` | `unsettled` (`--warn`) | Changed by more than 1 dB since the last block: disturbance or time variance? |
  | `drift-provisional` | `drift provisional` | Clock drift is estimated from the blocks so far; the final analysis uses the whole run. |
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

---

## 12. Monitor dock: persistent spectrum pane + SPL meter (D-041, D-042) — P0 (U1 shell, U2)

Owner (verbatim): *"Consider that there's something like a default spectrum view that is essentially always there. And while
parts of the UI change, there should be a constant sense of 'seeing what happens'."* and *"A well readable SPL meter is also a
part of the 'always on' ux."*

### 12.1 Principles

- **Always there, never moving.** One dock at the bottom of the window, full width, above the status bar, in every view. Views
  change above it; the dock's position, axes and scaling don't.
- **One instrument.** The dock, the dashboard (its maximised form, §12.5) and the run monitor (§11) use the same pipeline
  (`live.subscribe`, architecture §13.1), the same axes and the same settings. Changing bands/averaging/weighting in one place
  changes it everywhere.
- **Live first, context second.** The base layer always shows what the mic hears now. The view adds context, never the other
  way round.
- **Never fully hidden while audio is open.** Sizes: `strip` and `normal`; `maximised` is the dashboard.

### 12.2 Layout

**Normal (default, 200 px high):**
```
┌ SPL ─────────────────────────┬ Spectrum ─ [Mic ✓][Prog][Peak][Ambient] · 1/3 · Slow · context: Design DJ ▾ ──── [▁][⤢] ┐
│ LAS · since 23:10 reset ↺    │ dBFS │ live lane (RTA, dBFS per band)                                             │
│                              │  −20 │ ▁▂▃▅▆▆▆▅▅▆▆▅▅▄▄▃▃▃▂   mic white, programme lilac dashed, ambient grey dashed      │
│  −31.0                       │  −60 │                                                                            │
│ dBFS(A) · Slow · relative    ├──────┼ context lane (responses, dB) ───────────────────────────────────────────────┤
│ LAeq −33.8   LCpeak −12.3    │ dB   │ ─ ─ target   ━ predicted DJ (per input)                                      │
│ ● clip   ◌ peak −19.0        │      │ 20    50   100   200   500   1k    2k    5k   10k  20k                       │
└──────────────────────────────┴──────┴────────────────────────────────────────────────────────────────────────────┘
```
- **SPL block** (left, `--dock-spl-w` 264 px):
  - Label line: the figure's name and state (`LAS`, `LAeq since 23:10`, …), with `↺` to reset Leq/peak (10 s undo).
  - **Big number** in `--fs-spl` (72 px, mono, tabular): readable from about 3 m, e.g. from the mic position across the room.
  - **Unit line, always visible** (D-052): `≈ dB(A) · Slow · from cal file` (unverified estimate), `dB(A) · Slow · verified`, or
    `dBFS(A) · Slow · relative` without a cal file. A small secondary line shows the dBFS value when the primary is dB SPL. The
    unit is never omitted or abbreviated to a bare number.
  - Secondary figures: `LAeq` and `LCpeak` (the two not in the big slot).
  - **Clip / peak state**: `● clip` LED (latched red until clicked, with the time of the last clip in the tooltip); `peak` value.
  - Click on the big number cycles the big slot (LAS → LAeq → LCpeak). Weighting `A|C|Z` and `F|S` via a small menu on the unit
    line. Settings are shared with the dashboard's SPL tile (§10.2.1). Default big slot in the dock: **LAS** (live, calm to read).
    The dashboard tile defaults to LAeq since reset (§10.2.1).
  - Limit warning (P1, §10.2.1): the whole block border turns `--warn` and the label says `above limit`.
- **Spectrum pane** (rest of the width): one log-f axis 20 Hz–20 kHz with the same ticks as §4.1, two lanes:
  - **Live lane** (top, ~110 px): RTA layers in dBFS per band (dB SPL once enabled), fixed 60 dB window that follows slowly
    (or fixed range from the pane menu).
  - **Context lane** (bottom, ~70 px): response layers in dB (relative, auto-fit to a 30 dB window), only when the view has a
    context. Without a context, the live lane takes the full height. The lane split changes, the dock height never does.
  - Separate y axes per lane with their units (`dBFS`, `dB`), because RTA band power and transfer-function magnitude aren't the
    same quantity. Nothing is overlaid across units.
- Header row (24 px): layer chips (toggle), resolution and averaging (shared, §10.2.4), the context selector (`context: Design
  DJ ▾`, its options per view, §12.4), size buttons `[▁]` strip / `[⤢]` dashboard. All with tooltips (D-038).

**Strip (48 px):** SPL big number in `--fs-spl-strip` (32 px) + unit line in one row + clip LED, then a 32 px live lane (mic RTA
as bars, 1/3 oct) across the remaining width, then the run badge if a run is active. The context lane is hidden in the strip.

**Size rules:**
- Keys: `\` toggles strip ↔ normal; `0` goes to the dashboard (maximised). Chevron buttons do the same.
- The size is remembered per browser. The default is `normal` when the window is ≥ 820 px tall, otherwise `strip`.
- The app never changes the dock size by itself (no auto-expand on runs), so nothing jumps.
- Widths: 1024–1279 → SPL block 216 px, digits 56 px. 768–1023 → normal height 160 px, SPL block 180 px, digits 48 px.
  < 768 → strip only; a tap opens the normal dock as an overlay above the strip.

### 12.3 States

| State | Dock shows |
|---|---|
| No session / audio not open | strip-sized empty state: `Audio not open — the live spectrum and SPL appear here.` + `Open audio` (navigates to Setup §1, never opens by itself). Context lane still shows stored context if the view has one. |
| Audio open, idle | live lane: mic RTA (+ programme, ambient); SPL running |
| Level check / identify | + `output (digital)` line of the playing output in the live lane; run badge `● Level check L` |
| Measurement run | + output (digital) lines and ambient-from-pre-roll (§11.2); run badge `● RUN P3 · block 2/3`; context lane hidden (the separated results are in the main area) |
| Tab hidden | display paused (output stops anyway, §5.3); on return it resumes |
| CPU busy | the pane may update less often (latest value only); a small `↓ fps` hint in the header tooltip. Capture and results are never affected. |
| Mic clipping | clip LED latched red; the live lane's top edge flashes `--error` once |

### 12.4 Context layer per view

| View | Context lane (dB) | Live lane extras (dBFS) |
|---|---|---|
| Dashboard | (maximised, §10.2.5 response panel) | all live layers, snapshots |
| Setup | none (live lane full height) | room-noise recording (grey dashed); output line during level check/identify |
| Measure, idle | last take of the selected position, per driver (1/6 oct) | ambient |
| Measure, run | none (main area shows the separated drivers) | output (digital) lines, ambient from pre-roll |
| Analyze | the current selection's average (same traces as the main plot, 1/6 oct) | — |
| Design | target + predicted of the selected variant (per input), compare variant dashed | — |
| Export | predicted of the selected variants | — |
| Verify mode | verified vs predicted for the current position | as Measure, run |

- The context selector lists the view's options plus `none`. A choice is remembered per view.
- **Cursor sync:** when the main area has a frequency plot (Analyze, Design, Measure run), hovering either one shows the cursor
  in both, and the dock's readout lists the live and context values at that frequency.
- Learning mode caption for the dock (§3.6): `Bottom: what the mic hears right now (top lane) and, for this view, the
  response you're working on (bottom lane). The big number is the sound level at the mic.`

### 12.5 Dashboard = dock maximised

`[⤢]` or `0` goes to the dashboard (§10.2). The dock's SPL block becomes the SPL tile, the live lane becomes the RTA panel,
and the context lane becomes the response panel, each at full dashboard size. On the dashboard the bottom dock isn't drawn
(it's what you're looking at). Leaving the dashboard returns the dock to its previous size.

### 12.6 Effects on other sections and tasks

- §1.1 shell: dock added (done). Main area height at 1440×900 with guide strip and normal dock: ≈ 600 px. Views must fit
  that: Setup auto-collapses ✓ sections (worker-ui Q1), Analyze defaults to 2 panels, Design to editor + prediction.
- §10.2: dashboard = maximised dock (done). The status-bar SPL readout is dropped (the dock has it).
- §11: *Played & heard* moves into the dock's live lane (done); the run monitor's main area keeps the separated drivers and
  convergence at full height.
- U1 (shell): dock frame, sizes, keys, states, empty state; P0.
- U2 (plot wrapper): pane mode with two lanes and separate y axes, ≤ 15 fps latest-value updates, cursor sync with a main plot,
  bars mode for the strip; P0.
- Engine (architecture §13.1): `live.subscribe` for `rta`, `slm`, `programme-rta`, running from `open()` to `close()`.
- Glossary: `term.monitor-dock`, `term.live-lane`, `term.context-lane`, `ctl.dock-size`, `term.clip-led`, plus the interim flags
  `term.drift-provisional`, `term.snr-source` (§11.3) go into the pending glossary batch.

---

## 13. Live transfer function with coherence (US-007) — part of the target picture

Owner (verbatim): *"And don't forget in the target UX that we already planned things like continuous measurement with coherency
display."* Agreed with the audio engineer (metrology) and the architect (architecture §14).

### 13.1 What it is, and what it isn't

- **Live TF** = a continuously updating transfer function of **one** driver (or one input through the user's playback system)
  with periodic pink noise as the reference, updated every frame (one period, ≈ 1.4 s). Magnitude, phase, coherence and IR.
- It's for **looking while you change things**: moving the mic, turning a speaker, adjusting a delay in the playback system,
  checking a tweak.
- It **never produces takes**. Design inputs come only from the exact multi-noise measurement (Measure). A live result can be
  kept as a **reference trace** (snapshot) for comparison.
- **v1: noise reference only.** Programme (music) as the reference comes later (needs drift tracking between two input clocks;
  programme material is blocked by D-036 anyway). The UI shows `Reference: test noise` with `programme — later` greyed and its
  reason in the tooltip.
- One driver at a time. All drivers at once is the run monitor (§11), because multi-noise needs whole blocks to separate.

### 13.2 Where it lives

- **Measure, mode switch `Measure | Verify | Live`.** `Live` turns the main area into the live TF view (§13.3).
- **Monitor dock, Live context.** While a live TF runs, the dock's context selector offers `Live TF {driver}` on **every** view,
  and selects it automatically when the live TF starts (that's a context change, not a resize). So you can, for example, edit a
  design parameter in Design and watch the live response in the dock. Navigation never stops output (§5.3).
- **Dashboard:** the response panel can show the live TF (magnitude + coherence + phase) at full size.
- No route of its own.

### 13.3 Live view in Measure (1440×900, dock normal)

```
┌ Measure · [Measure | Verify | Live] ─────────────────────────────────────────────────────────────────────────────────┐
│ ┌ Live TF ─ Main L Low · test noise · coherence (1.4 s frames) · avg 4 frames · delay 12.41 ms (tracking) [❄ Freeze] ┐ │
│ │ magnitude (dB), faded by coherence; reference traces dashed; target dashed white                                 │ │
│ │                                                                                                                  │ │
│ ├ Coherence ──────────────────────────────────────────────────────────────────────────── 0 … 1, blank < 0.5 ──────┤ │
│ ├ Phase (bulk delay removed) ──────────────────────────────────────────────────────────── −180 … +180° ───────────┤ │
│ └──────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│  ▶ Live TF · Main L Low · −40 dBFS · 120 s     [+120 s]   frame 37 · 00:51 left   Snapshot   Compare ▾   [IR/ETC]     │
├ right column (inspector) ─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Source: driver [Main L Low ▾] / input through playback system [L ▾] · Averaging [1 2 4 8 16 ∞] · Smoothing [Var ▾]     │
│ Compare: target · previous take of position [P3 ▾] · prediction at position [P3 ▾] · reference traces                 │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Source:** a driver (pink on that output, with its stimulus protection, §9.D), or an **input through the playback system**
  (pink into the system's input, filters loaded: continuous verify, §13.5).
- **Start/extend (safety, §5):** the start button carries the label rule (`▶ Live TF · Main L Low · −40 dBFS · 120 s`). A
  program runs at most 120 s and stops by itself. `+120 s` (explicit) continues seamlessly at the end of the current program;
  each program is checked by the governor. No auto-continuation, no shortcut. The output band shows the countdown. The level is
  locked while it plays (the level-check interim applies: changing it stops the live TF). The hidden-tab stop and all watchdogs
  apply.
- **Panels:** magnitude (default), coherence band, and phase (toggle `P`). IR/ETC in a side tab with the peak marker used for
  the delay.
- **Coherence display:** blank where coherence < 0.5, fade from 0.5 to 0.9, full ≥ 0.9. The label always names the frame length:
  `coherence (1.4 s frames)`. In the measurement it's `coherence (11 s blocks)`. Same room, different values, so they're never
  shown on one axis.
- **Inactivity:** after almost 10 minutes without interaction a banner says `No interaction for almost 10 minutes: the live TF
  stops in 30 s.` [Keep running]; then it stops (`Stopped after 10 minutes without interaction.`).
- **Averaging:** exponential over frames, `1 · 2 · 4 · 8 · 16 · ∞`, default 4 (≈ 5.5 s). A `Reset averaging` button (always
  visible next to the selector) restarts it. With `∞` a note shows under the selector: `∞: changes and steps are not forgotten
  — reset after moving anything.` With finite averaging, small disturbances settle within about 30 s + 3 × the averaging time
  (≈ 45 s at the default); the averaging tooltip says so (AE E-51).
- **Smoothing:** variable by default (1/24 below 300 Hz → 1/12 → 1/6 above 2 kHz); 1/48 … 1/3 selectable. Optional view mode
  `Frequency-dependent window` (P2, shows the direct sound), off by default.
- **Delay:** tracked continuously from the IR peak, smoothed over 4 frames, used only to remove the bulk delay from the phase.
  `❄ Freeze` fixes the current value. It's kept for this audio session only; after reopening audio it's tracked again.
- **Compare (overlays, dashed):** target; the previous take of a chosen position; the prediction at a chosen position (§13.5);
  reference traces (snapshots).
- **Snapshot** stores the current live TF as a named reference trace in the session (`session.traces`), listed with the RTA
  snapshots. Never as a take.

### 13.4 How it relates to the other modes

| | Measure (wizard, §1.5) | Run monitor (§11) | Live TF (§13) | Verify (§10.3.5) |
|---|---|---|---|---|
| What plays | multi-noise, all drivers | the same, during a run | pink on one driver / one input | multi-noise into the playback inputs |
| Result | takes → design | interim view of a run | live view, reference traces | verify takes vs prediction |
| Exactness | exact, drift-corrected | preliminary until `final` | per frame, tracked drift | exact |
| Speed | 33 s per position | per block (≈ 11 s) | per frame (≈ 1.4 s) | 33 s per input/position |
| Coherence | SNR-based, 11 s blocks | from block 2 | 1.4 s frames | 11 s blocks |

- Learning mode explains the choice in one line in the mode switch tooltip: `Measure: exact, for the design. Live: quick
  feedback while you change something. Verify: check the finished filters.`

### 13.5 Continuous verify

- Source `input through playback system` with the filters of a variant loaded = continuous verify (a qualitative check; the
  exact one is Verify mode).
- Compare against the **prediction at the position the mic is at**: the user picks it (`Mic is at: [P3 ▾]`). If the mic isn't at
  a measured position: `predicted average`, labelled `unmeasured position: deviations below ~300 Hz are expected`.
- The comparison is the Verify one: 1/3 oct, level-aligned at the median over 500 Hz–2 kHz, guide ±1.5 dB; the deviation
  readout `Live vs predicted ±x dB` sits in the panel header.
- With dj-style filters (long pre-ringing), the engine uses the longer pre-window automatically; nothing for the user to set.
- The checklist line `Filters loaded: {variant}` applies as in Verify.

### 13.6 Priorities (within US-007)

| Item | Prio |
|---|---|
| Measure `Live` mode: one driver, pink, magnitude + coherence (blank/fade) + averaging + smoothing, start/extend/auto-stop, delay tracking for phase | P0 |
| Dock Live context on every view; dashboard response panel live | P0 |
| Phase panel, IR/ETC with peak marker, Freeze delay | P0 |
| Snapshots as reference traces, compare overlays (target, previous take) | P1 |
| Input through playback system + continuous verify against the prediction at a chosen position | P1 |
| Frequency-dependent window view | P2 |
| Programme as reference (dual-channel, two clocks) | P2 / later (D-036, needs drift tracking) |

### 13.7 Tooltips (D-038)

In the central glossary (§3.3 group *Measurement method*, learn texts in §3.4): `term.live-tf`, `term.live-coherence`,
`ctl.live-source`, `ctl.tf-averaging`, `ctl.freeze-delay`, `ctl.live-extend`, `term.reference-trace`, `term.continuous-verify`.

---

## 14. Holistic look-and-feel review (US-002 criterion), 2026-12-23

Walked in sim (`?audio=sim`, :8766, 1440×900) as a newcomer (new session, Learning mode on) and as a pro (an existing
7-position session): landing → Setup (devices, routing editor, safety check, level ladder) → Measure (run monitor,
auto-keep) → Analyze → Design → Dashboard → Help panel → Export → Measure/Live entry. Screenshots: `~/hacks/.playwright-mcp/rv-01…rv-15*.png`.

### 14.1 Owner asks: met?

| Owner ask | Verdict | Evidence / gap |
|---|---|---|
| Always-visible spectrum + big SPL (D-041/D-042) | **Met** | The dock sits in every session view, readable 72 px SPL with unit line, live lane always on, context lane per view (Design, Export, Measure last take); the dashboard is the dock maximised (rv-14). Gaps: none on the landing page; the help drawer covers its right part (P1/P2). |
| Live spectra during measurement (D-040) | **Met** | Run monitor: separated per driver from block 1, labels, convergence strip, live mic meter; dock shows mic + ambient (pre-roll) + output (digital) (rv-08). Gap: needs scrolling at 900 px (P1). |
| Tooltips for every term, two levels (D-038) | **Largely met** | 200-term glossary with learn texts, `? Explain`, help panel with Glossary/Guides/Shortcuts (rv-15), Learning mode inline texts and captions. Gaps: no Learning captions on the dashboard, one wrong caption in Analyze, a spec reference leaking into a guide line (P1). |
| Flexible workflow beyond the wizard | **Largely met** | Free navigation (keys 0–5), guide strip, takes, stale/out-of-date badges, Live mode, dashboard. Gaps: the guide strip lags behind running states; a new session silently starts with the owner's routing (P0). |
| Not hard-coding the owner's setup (D-032, D-044) | **Not met (P0-1)** | A brand-new session shows Speakers & routing as `✓ ok 1→L · 2→R · 3→Sub` with 200 Hz / 22 Hz (rv-02/rv-03). |

### 14.2 Findings

**P0 (must fix)**
- **P0-1 New session starts with the owner's routing.** Speakers & routing is pre-filled (L/R/Sub on outputs 1–3, XO 200 Hz,
  sub HP 22 Hz) and marked `✓ ok`. A newcomer never looks at it. New sessions start `— not started` with the prompt
  `Choose a template, or let Guide me build it.` (Template, Guide me). The legacy note "From the channel map of this session…"
  is shown only for sessions migrated from an old channel map.
- **P0-2 Output band misreports the level during the ladder.** While the ladder plays its −50 dBFS step, the band says
  `−35.0 dBFS RMS` (the target) (rv-05). The band must state what plays now: `● PLAYING · Level ladder L · −50 dBFS (step 1/4 →
  −35)`. Same rule for any program whose level changes.

**P1 (should fix)**
- P1-1 Guide strip lags running states: during the ladder it says "measure the head position", during a run "press Measure P1".
  While something runs, the strip shows that action (`Ladder running — keep quiet` / `Measuring P1 — keep quiet · Esc stops`).
- P1-2 The guide skips Identify; Setup order is Identify (quiet) → ladder (§5.6).
- P1-3 A Learning why-line ends in "(E-14b)". No spec references in the UI.
- P1-4 Before-any-sound dialog says `Start level: −45.0 dBFS RMS` while pre-ladder outputs are limited to −50: show `−50 until the
  level ladder has run`.
- P1-5 Run monitor at 1440×900 needs scrolling: the convergence strip is below the fold (rv-08). During runs, hide the
  `Level ladder ok` chip and merge the `Measuring P1 …` line into the progress header.
- P1-6 After an auto-kept run nothing of the result remains on screen (rv-09). Keep a compact `Last run P1: good · Q10 61 / 60 / 57
  · drift 8.0 ppm` card under the start button, with the Learning verdict line.
- P1-7 Learning captions missing on the dashboard tiles/panels (§3.6, §12.4). Analyze's magnitude caption mentions "the dashed
  line is the target", but Analyze shows no target: use `Peaks: frequencies the room boosts. Dips: cancellations.`
- P1-8 Design: the Prediction panel's title row (incl. `measured before` and the Fit/20/30/50 buttons) is overlapped by the
  Target panel's range strips (rv-13). The variant card repeats the full warning that the toolbar row already shows. The card
  gets the short form `! LF phase correction off`.
- P1-9 The help drawer covers the right part of the dock (rv-15). It ends above the dock.
- P1-10 New session: Measure briefly shows `All positions measured · Pattern: head cluster + wide (0)` before the positions load
  (rv-07). Show a neutral loading state instead.
- P1-11 (UX, fixed in this version) `ctl.level` why said "~30 dB above room noise" while the learn text and meter guide say
  25 dB. Now consistent.

**P2 (later)**
- Landing has no dock (§12.3: strip-sized empty state), and its footer text repeats in the status bar.
- Session list: "0 positions" for a session with 7 defined positions and 1 measured; two sessions get the same default name
  (`Venue 2026-12-23`); add `(2)`.
- The `?` button's accessible name is "Glossary and shortcuts"; it's "Help".
- Output selects list all 16 outputs including 13 blocked; filter per §9.F (used + next 8, `More…`).
- Modal backdrops dim the dock.
- Measure without a safety check replaces the whole view (incl. the Measure | Verify | Live switch) with the empty state; keep
  the switch and guidance visible.
- The mic-meter caption "record room noise for the SNR guide" outside Setup.
- Design rail shows "Shift+click a second card to compare" when there are no cards.

### 14.3 What works well
The safety flow (labelled starts, checklist, ladder grid, STOP always free), the routing editor's cards and Identify → swap,
the run monitor's progressive results, the dock as a constant instrument, dense but readable Design cards and metrics, and the
help panel's two-level texts. Numbers use true minus signs and en dashes throughout.

---

## 15. STOP top left and responsive layout (D-051) — P0 (BUG-054)

Owner (verbatim): *"the UI isn't responsive to resizes. It is built for exactly one size currently, and doesn't resize. Which
hides the stop button in some configurations, this definitely needs to go to the top left."*

### 15.1 STOP: top-left, fixed, unbeatable

- **Position:** the first element of the top bar, at the left edge, `position: fixed` at `top: 0; left: 0`, inside the
  44 px top bar (`--topbar-h`). Order in the top bar: **[■ STOP]** · logo · venue ▾ · step nav · *(flexible space)* · output band
  · Learning chip · `?`.
- **Size:** 120×36 px at ≥ 1280 wide; 104×36 px below 1280; at `pointer: coarse` at least 120×44. Label `■ STOP` (bold,
  `--fs-mid`, rem-based so it scales with the font size). The width never shrinks below the label; the label never truncates or
  wraps. Corner radius `--radius`; 4 px gap to the next element.
- **Always visible:**
  - It's never scrolled (fixed), clipped (no overflow ancestor clips it) or wrapped away (the top bar never wraps STOP onto
    another line).
  - It's never covered: z-order **STOP > everything**, i.e. dialogs, drawers, popovers, menus, toasts, tooltips and the help
    drawer. Overlays leave the top bar uncovered (backdrops start below `--topbar-h`, as before), and tooltip placement treats
    the STOP rect as a forbidden area (flip or shift).
  - The same in every state: idle, playing, dialogs open, landing page (no session) and error banners.
- **Keyboard:** STOP is the **first tab stop** of the page, `aria-label="STOP all output"`, `aria-keyshortcuts="Escape"`. Esc
  and Space-while-playing stay global (§5.1). Focus styling: the normal focus ring plus `--stop-hover` fill.
- **What yields at small widths** (in this order, from the first to collapse; STOP and the output *state* never yield):
  1. venue name → truncates with ellipsis (full name in the tooltip), then becomes an icon menu `▾`;
  2. step-nav labels → numbers + badges only (measured overflow, as built for C1/L1);
  3. Learning chip → icon only;
  4. output band details: level and cap → hidden (the band keeps `● PLAYING`, the kind and the timer); at < 900 the timer moves
     into the band's tooltip and the band shows `● PLAYING · {kind}`;
  5. logo text → glyph only.
  The output band always stays fully visible (no truncation of its state word).
- Learning caption on the first visit (once): `STOP is always top left. Esc does the same.`

### 15.2 Breakpoints (width, CSS px)

| Range | Name | Layout |
|---|---|---|
| ≥ 1920 | XL | as L, plus: rails 280 px, inspector 360 px, dock normal 240 px, SPL digits 96 px; plots use the extra width; Design and Analyze may show 3 stacked panels by default |
| 1440–1919 | L | the reference layout (rails 248 / inspector 320, dock 200 px) |
| 1280–1439 | M | rail 220 px, inspector 288 px |
| 1024–1279 | S | inspector becomes a right drawer (`]`), the rail stays 220 px; the run monitor uses the full main width; the dashboard's positions column moves below the response panel |
| 900–1023 | XS | rail and inspector are both drawers (`[` `]`, buttons in the main header); step nav numbers only; dock normal 160 px, SPL block 180 px / 48 px digits; dashboard tiles 2 per row, RTA and response stacked |
| 800–899 | min | single main column; drawers as overlays below the top bar; **dock strip by default** (48 px, tap/click opens normal as an overlay above the strip); status bar collapses to `◆ sim · 48 kHz · …` with an overflow popover |
| < 800 | below min | rendered as `min`, plus a non-blocking notice under the top bar: `einmessen is made for at least 800 × 600; some panels are hidden or narrow.` (dismissible). STOP and the output band stay as in §15.1. Phone layouts remain P2 |

### 15.3 Height rules

- **≥ 820** tall: dock normal (default); guide strip 2 lines in Learning mode.
- **700–819**: dock strip by default; guide strip 1 line (why-line in its tooltip); Analyze defaults to 2 panels.
- **600–699**: dock strip; the guide strip collapses into a `Next ▸` button in the top-bar area (hidden when there's no room,
  reachable via `?` → Guides); Design shows its two panels as tabs (`Target & correction | Prediction`); Live view stacks
  magnitude + coherence, and phase is a tab.
- **< 600**: as 600–699 plus the minimum notice (§15.2). The dock stays as a strip: never fully hidden while audio is open.
- The user's explicit dock size choice wins over these defaults (§12.2), except that `normal` is shown as an overlay when it
  wouldn't leave at least 360 px for the main area.

### 15.4 Panels, plots, tables

- **Fluid widths everywhere:** no fixed pixel widths for the main column; rails and inspector have fixed widths only at
  M/L/XL. Cards use grids (`auto-fill, minmax(240px, 1fr)`): routing cards, variant cards and dashboard tiles wrap.
- **Plots:** fill their container and redraw on resize (ResizeObserver). Minimum plot height 140 px per panel; when a stack
  doesn't fit, the lowest-priority panel becomes a tab instead of shrinking below the minimum. Priority: magnitude > SNR >
  phase > group delay. Axis labels and ticks thin out with width (≥ 6 labelled frequency ticks at ≥ 600 px plot width,
  20/100/1k/10k at narrower).
- **Tables** (ladder grid, matrix view, metadata list): scroll horizontally **inside** their own container if needed, never
  the page. Sticky first column for row names.
- **No page-level horizontal scroll** at any width ≥ 800. Vertical scroll happens inside the main area only; the top bar,
  dock and status bar never scroll away.
- **Text:** names truncate with an ellipsis + tooltip; **numbers, units, state words and button labels never truncate** (the
  layout yields first, per the order in §15.1).

### 15.5 Zoom and font scaling

- Supported: browser zoom 50–200 % and root font size up to 125 % (the OS/browser setting). All type and control sizes are in
  `rem`; breakpoints are in CSS px, so zoom moves the layout through the breakpoints naturally (e.g. 1440 px at 150 % ≈ 960
  CSS px → XS).
- At 200 % zoom on a 1440 px window (= 720 CSS px, below min) the minimum notice appears, and STOP and the output band still
  follow §15.1.
- Canvases use `devicePixelRatio` and re-render on zoom changes (resize + `matchMedia('(resolution: …)')`).

### 15.6 Test matrix (QE, release gate per D-051)

The stop_overlap E2E (§5.1 assertions) extended to: widths 800, 900, 1024, 1280, 1440, 1920 × heights 600, 768, 900, 1080; zoom
50 %, 100 %, 150 %, 200 % at 1440×900; root font 125 % at 1024 and 1440. All playing states plus idle, an open dialog, an
open help drawer, an open menu and a visible tooltip near the top-left. Plus: STOP's rect starts within 0.5 rem of (0, 0) (8 px at
100 % font; the margin scales with the font size, which is intended); no page-level horizontal scroll at any width ≥ 800; and
STOP is the first tab stop.

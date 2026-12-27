# einmessen — UX specification

Owner: UX Specialist (advisory). Implemented by worker-ui (`src/ui/`, `index.html`, `src/styles/`).
Status: v1.214a, 2026-12-27 (the chain ask waits up to 3 minutes, matching the engine; BUG-128 chip is '— not confirmed' (the not-reached case has no row); rig value removed from the output-device override text (BUG-079); continuous status line {k} = completeLoops; gauge and mic card read (Z, IEC) while the meter is on Z wide; failed continuous take line (cont-finish-failed, cont-ended-error); watchdog trip after a program ended (BUG-064); ladder chip '— not reached' (BUG-128); diagnostics status item (BUG-133), status.telemetry; continuous take start refusals: stopped before it started, already running; method choice Continuous · Blocks in the run parameters, ctl.measure-method; clock-slip-repaired: the loop during which it happened (AE); continuous take notes clock-slip-repaired, lag-unreliable; continuous take: noise source loop-to-loop variation, Hadamard-only items as —; chain-gain-changed placement as built; §10.3.6 per AE: Q10 live, tailDb relative to the direct sound, short-take note, 95 % settling; §10.3.6 continuous measurement live view (D-070, US-032): term.cont-take, ctl.finish-take, ctl.cont-averaging; coherence short generalised; uncalibrated other-mic variant names the expected cal; level-unmatched: the quietest of the other speakers; level-unmatched per AE; uncalibrated reason variants (design-spec v1.40); design note level-unmatched; spread note variants; worker-ui's set: pending take kept on next start, invalid keep as a record, chain-gain-changed-since-take note, uncalibrated design label, ctl.keep and term.uncalibrated; §0a texts per AE: drift-uncertain affects the highs, clipping marked only at full scale, trim and uncalibrated wording; warnings never block, UI side (owner; engine-spec v1.137 §0a, design-spec v1.39 §0a): low-confidence, chain-louder-than-ladder, position-louder above +10, input-clipping, drift-uncertain, arrival-spread, Keep always, pending take auto-kept, design warnings instead of errors, no uncalibrated dialog, session download always; >20 dB spread is a note, never a block (AE v1.137 §0a); unverified takes are used in designs, no exclusion or use-anyway (owner hotfix); incomplete slip check is a warning only; source row "Ladder expiry" renamed "Ladder validity" (AD); chain check texts: once per sequence (US-020), 60 s only for a single start; status tile Ladder row without a time (the ladder has no expiry); amplifier-gain button and previous-session reset note removed with the engine (owner); per AE: term.level-ladder, Ladder mic level source line and Ladder verdicts risk text no longer promise removed stops; more ladder stops removed with the engine (owner); noisy-room warning no longer promises a stop; black-box texts no longer promise a tweeter check; speaker-type stop texts removed with the engine (owner); ladder stops: aborted per source, programme-input-lost; output-peak-tripped ladder stop and measurement line (BUG-129); gate-tripped text only when the watchdog saw silence (AD); gate-tripped names the busy computer, ladder and measurement; Z wide meters on demand: ≈ 1 s dash, LZweq from the switch; normal dock SPL block: no cut lines, badge and cal notes into the unit tooltip; lag spread '—' when blocks are too weak to time (AE v1.129); joint step lowered for another reason: general note; Z hint in the tile only; Z variant per AE: IEC 61672 wording, mic handling; strip toggle on the A·C·Z row; recorded Z values = SLM rig log only; Z variant per AE E-61d v1.127: LZwS/LZwF/LZweq, ≈ 2 Hz band, strong-infrasound wording, no rig figure, gauge and mic meter stay IEC; Z variant IEC / wide (owner): ctl.z-variant, placement, hint, reading suffix; fixed a doubled BUG-100 lead; protection HP removed variant; topology-risk start reasons per case; ctl.chain-gain learn per AE: dBu conversion, × 1.414 reason, amp gain from sensitivity; chain gain = optional per-output field in Speakers & routing (owner; profile file dropped): ctl.chain-gain, field hint, driver-limit-unknown-gain ways out, limit/ladder/confirm lines, ctl.pe-max, term.power-limit, term.chain-gain (rig example removed); live TF stop lines: ended = page starved > 5 s, refused continuation = governor code text; top-bar yield order: nav names last, active step keeps its name; last "not yet verified" wording removed; ≈ dB SPL accuracy per AE (sign settled v1.109); REW verification removed (owner); calibrator check only; mic-gain-unknown text, one gain note at a time; SLM stale state; ladder-busy; provisional-gain fallback; provisional-gain value line per E-80 v1.121; provisional-gain badge corrected; mic-gain-mismatch text; unsupported-gain, no-sensitivity texts (E-80 v1.117); term.mic-gain, gain-assumed-18 note; no-position start label; fixed a doubled §5.3 heading; ladder-checks-failed; SPL provisional-gain / unsupported-gain; ctl.report-issue; REPORT_TARGET = the GitHub issue tracker (owner); checks-stalled text; spread rule by detection (v1.78); chain-too-quiet per v1.78 confirmGate; ladder margin phrase for m < 0; verdict source line per v1.78; black-box override risk text with {value}/{cap}; BUG-098 gauge in dB SPL, BUG-100 visible weighting; thin-music reasons per worker-live; US-024 indicator lines, no-compare/no-programme, number format; music-thin-above wording + value line; BB-3 case (c) per AD §110; BB-3 per-output gap lines; US-022 tab names, driver chips; position-check-missing: names the speakers; no short-take cause (engine); WS-A position-watch texts; black-box override risk text AE-checked; black-box-cap override variant + risk text; black-box-cap, no-outputs-selected refusals; ladder-replaces note; ladder speaker choice BUG-088; live reason music-thin-above; §6.2 makeup-implausible per AE; live-lane band-level caveat (AE); live spectrum ≈ dB SPL with a cal (owner); BB-3 migration notice; cal paste fallback; E-94 texts per AE; HP sent-level note computed; position-much-louder, chain-changed/-quieter; sent-pane HP note; Room venue text matches engine stop; highest-level wording + outcome per AE; output level stays under Details as highest digital level; US-024 quality indicator per AE E-96; ctl.live-monitor, metric.live-quality, term.black-box; §9.0 per AE: speaker+room, PA crossover protects, common level; §12.8 live monitor mode US-024; §9.0 black-box default D-065; US-023 sent/heard spectrum; no per-position checkbox; §12.7 live-first layout US-022; ctl.loudness-target, term.above-room; US-020 sequence attestation; phantom; E-94 position check/joint step texts; E-95 REW step + two-device wizard; M3 position sequence; D-063 measurement loudness control; ctl.override*, agent refusal (sync after build); GOAL texts per AE E-93; mic plausibility names its safety effect (AD MP-4); GOAL texts draft: mic plausibility, ladder target, re-taken blocks; rate-mismatch risk text per AE; §5.7 risk texts per AE + AD §16.5; §5.7: no typed confirmation, override-all, owner-question texts; §5.7 safety overrides D-064 (draft); dock Colour look; term.live-lane learn; D-063 texts AE-checked: 4 dB margin note, 1 m placement, direction; venue availability per arch §15.8 / AD §79; §10.2.1a D-063 venue profile, uncalibrated nudge, mic-vs-mic wizard (draft); ladder slope wording, silent-at-start merged; E-70e (D-060): low-margin, late-presence, no-signal at −35, coherent ladder wording; NO-GO reasons per QE; NO-GO reasons: no {software}/{what} (NG-2); chain-check NO-GO reasons (AD §57), check age; chain-routing-not-diagonal reason; ladder limitedBy power-limit line; AE OK on SAFE-2 texts; SAFE-2 per frozen architecture §3.1: reference constant only, none = refused; SAFE-2 lockout texts withdrawn pending AD, back to v1.76 wording; level-above-driver-limit refusal; BUG-069 power data: ctl.pe-max, ctl.z-min, term.power-limit, §5.6 lines; stale-chip cause texts; trim facts per AE; AE: stim limit = max rule, ladder expiry (raise-only trims, reload, policy); §3.9.1 rows Sens Factor/stim HP/floor/ladder expiry, META_LABELS, engine-missing texts; D-054 values: 10 value tooltips, §3.9.1 updates, §3.9.2 wiring map, §3.10 gap texts; batch 2 complete: Export and session, Workflow, Preview, Units and basics; import re-confirm (AD §54); batch 2: Routing with AE + worker-ui check; batch 2: Design, Live analysis with AE OK; chain-check wait + timeout; >20 dB spread per AE, auto-apply on hold; ladder-confirmed levels applied; pause panel, Verify pause text; sequence pause ruled, OA-5/OA-6; §5.6 chain check above −35: placement + 4 texts; §6.1 no-positions scope; "main listening position" instead of "head position"; Compare takes U6 texts, ctl.compare-takes; S2 interim until Compare takes, strip tooltip; S2 redesign thresholds per AE; §10.3.1 scenario guide texts, dashboard default rule; ignored unlock note, plural ladder warnings; §10.3.2 takes never refused, Re-analyse deferred; §5.6 level-above-confirmed, confirmed chip; sample-rate texts per BUG-055 state; §10.2.1 linearity line per AE; ctl.spl-verify, §10.2.1 step 5; §5.6 ladder result placement; §5.6 E-70c ladder texts, ctl.gain-changed; ctl.help shortcuts; §6.2 music-unprotected; batch 2: Safety and level, Devices and calibration, monitor dock UI, Measurement method, App, ctl.protection-hp with AE OK; AD challenge X-1…X-12 incorporated, docs/challenges.md §3; AE answers incorporated, engine-spec §5; presets dj/dj-lowlatency/live per design-spec v1.1). Questions go to the UX Specialist; changes to this file go through the UX Specialist.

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
| Live TF (§1.5), roles Sub 2/Fill/Delay, > 4 channels, log sweep | P2 (US-007 / later); mugge export hidden until US-006 |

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
  Only while einmessen's diagnostic log can't be written (BUG-133; only with the test server, never on the published
  site): `! Diagnostics not saving · retrying` (`status.telemetry`). It disappears as soon as a retry succeeds.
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
- Blocking checks (shown as red rows with a fix hint, never as alerts): sample rate not allowed by the safety profile
  (einmessen opens the device at its own rate, D-035; the strict profile currently allows 48 kHz only, 44.1/96 kHz after a live
  check; 96 kHz additionally waits for the RMS-window change), or not 44 100 / 48 000 / 96 000 Hz at all, or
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
- `Load calibration file…` (drag-and-drop too). If no file arrives after the click (some browsers block the dialog):
  `No file dialog? Some browsers block it. Drag the calibration file onto the box above, or paste its text below.` Disclosure
  `Paste the calibration file's text instead` with a text box (placeholder `Open the cal file in a text editor, select all,
  copy, and paste it here: a list of frequencies and dB values, often with a “Sens Factor” line at the top.`) and `Use this
  text`; if it can't be read: `This doesn't look like a calibration file: einmessen needs lines with a frequency and a dB
  value. Check that you copied the whole file.` Tooltip: `ctl.load-cal`. Shows: file name, sensitivity line if present (`Sens Factor = −1.37 dB`),
  a 120px-high mini plot of the curve (20 Hz–20 kHz, ±5 dB), point count.
- `Orientation`: 0° (on-axis, pointing at the speakers) / 90° (pointing up). Must match the cal file; tooltip.
- No file: yellow `! No calibration — highs will be off by the mic's own response` and the session carries `uncalibrated`
  into every plot title and the export metadata. Design runs uncalibrated without asking (no dialog); under the design heading:
  `ⓘ Designed without a mic calibration file: the curves include the mic's own response (for measurement mics usually small,
  mostly at the highest and lowest frequencies). Load the mic's cal file in Setup to correct for it.`, plus the `! uncalibrated`
  chip and the `uncalibrated` design note.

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
- ★ marks the main listening position (MLP). Exactly one. A `◎` tag marks **cluster** membership (user tag per position, pre-set from
  the position pattern; MLP is always in the cluster). Right-click/`⋯` menu: rename, set as MLP, toggle cluster, re-measure, exclude from average
  (row greyed, struck), delete (confirm).
- `+ Add position` at the bottom. Multi-select with Shift/Ctrl for batch exclude.
- Above the list: a **quality matrix** toggle that turns the list into a positions × channels grid of SNR numbers.

**Guidance card** (main, top):
- Big heading: `Next: P3 — 10 cm right of head, ear height` (P1: `Next: P1 — Main listening position, ear height`). Cluster notes
  keep "of head": they say where the listener's head is.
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
    Lag spread without a value (engine null, E-v1.129: single blocks too weak to time, e.g. in a noisy room) shows `—`,
    never a number; it doesn't cap the grade. Its tooltip uses the §3.9.1 line below.
  - Run row: drift `8.07 ppm`, residual `0.1 ppm`, clipping `none`, noise events `0`.
  - Buttons: `Keep` (default focus), `Redo`, `Discard`, for every take, invalid ones included (an invalid take shows its reason:
    `✕ Measurement invalid ({reason}): it has no curves, so designs can't use it. Redo it, or keep it as a record.`; Keep's
    tooltip value: `Keeps this run as a record. It's invalid ({reason}) and has no curves, so designs can't use it; the
    position's active take stays as it was.`; toast `Kept P{n} as a record (invalid, no curves).`). Good runs are kept automatically after 3 s
    (cancellable, visible countdown on the Keep button); others wait, but never block: starting the next measurement keeps
    the pending take, with the toast `Kept P{n}. Delete it in its ⋯ menu if you don't want it.` Redo never auto-starts — it
    goes back to the armed state with the Start button.
  - Poor runs give the likely cause in one line: "Sub SNR low below 40 Hz → raise level or add blocks" / "Clipping → lower level
    by 6 dB" / "No arrival on R → check routing/amp".

**Position sequence (M3)** (one click per position; nothing ever starts by itself):
- After a take is kept (auto-keep or `Keep`), the next unmeasured position in pattern order is selected and the guidance
  card reads `Next: P{n} — {placement}` with `Move the mic to P{n}, keep it pointing the same way, then press Measure P{n}.`
  The start button's label updates (`▶ Measure P{n} · …`); it isn't focused automatically.
- Progress line at the top of the position list and in the guidance card: `{k} of {N} positions measured` (`{k} of {N} ·
  {j} need a redo` when poor takes exist). Per-position quality stays the dots in each row (and the quality matrix).
- `Skip P{n}` (text button next to the start button) selects the following one; skipped positions stay `— — —` and count as
  not measured.
- All measured: `All {N} positions measured.` with `Next: Design` (navigation only), plus `{j} need a redo` if any are poor.
- Ladder once per session, normally at the MLP (E-94); it stays valid for every position while its handle is valid. Pressing
  `Measure P{n}` is the confirmation that the mic is in place: the guidance line above it reads `Mic at P{n} and nobody
  touching it? Then press Measure P{n}.` No extra checkbox. Then the 2 s room capture and the program.
- Position check, first 2 s at level (E-94; per driver, in the run's result card and as a line in the progress):
  `ⓘ P{n} is {x} dB louder for {driver} than where the level check ran. That's fine; if you moved much closer to a speaker,
  run the level check again.` (`position-louder`, above +6 dB) · `ⓘ P{n} is {x} dB quieter for {driver} than where the level
  check ran: less margin above the room, so consider more blocks.` (`position-quieter`, below −10 dB) · `ⓘ einmessen couldn't
  compare {driver}'s level at P{n} with the level check (too weak to tell); the usual safety checks still run.`
  (`position-unverified`). Above +10 dB it's the same `position-louder` note; only sound that is genuinely too loud is
  stopped, by the watchdog, as usual.
- Chain checks per position (E-94; `analysis.chainCheck`; warnings, the take is kept and used):
  `chain-louder-than-ladder`: `! {driver} played {x} dB louder than the level check predicted for this level: the chain
  changed since the level check. Run the level check again if that wasn't intended.` · `chain-quieter-than-ladder`: `! {driver}
  played {x} dB quieter than at the level check. If you turned something down on purpose{, or this position is simply farther
  from the speaker}, that's fine; otherwise check the chain.` (the bracket only away from the level-check spot)
- `chain-gain-changed-since-take` (info, the take is used; take row tooltip, result card, design issues): `ⓘ The chain gain
  entered for {driver} changed since this take ({a} → {b} dB). The take is still used as measured. If the amplifier chain
  itself changed, measure again: the take's levels reflect the old setting.` On the take row as the chip `ⓘ chain gain changed` with this text as its tooltip; on the result card one line per affected take (`P2: ⓘ …`); {a}/{b} with one decimal, `none` when not entered. (A different sample rate or a driver moved to
  another output still invalidate a take.)
- `position-check-missing` (warning): `! The position check for {driver} at P{n} couldn't be completed (it compares the
  speaker's level here with the level check; often because the computer was busy right after the run). The take is used as
  measured; measuring P{n} again would confirm it.`
  (chip `position not checked`; {driver} from
  `analysis.positionCheckMissing`, joined with "and"; when empty: `The position check for P{n} couldn't be completed …`). "Level check" always means
  the ladder; the per-position check is the "position check".
- Joint step (all speakers together after each was confirmed alone): when the mic's headroom limits the sum: `ⓘ All speakers were turned
  down by {x} dB together, so the mic doesn't overload when they play at once; their balance stays the same.`
  (`limitedBy: 'mic-headroom'`). Lowered for any other reason (another `limitedBy` code, or none): `ⓘ All speakers were
  turned down by {x} dB together, because the level ladder stopped earlier with all of them playing at once than with each
  alone. Their balance stays the same; measure as usual.` A lowered level is never left unexplained.
- Safety per start is unchanged: every start ramps (strict ramp). Above −35 dBFS one operator chain check covers the whole sequence (US-020): the ladder
  plan, then its measurements and positions on the same outputs at or below the confirmed levels. Shown as `Chain approved
  by you · valid for this sequence`; it ends on any stop or STOP, disarm, a device, routing or
  mic change. A recovery ladder after a stop needs a fresh check.

**Inspector (Measure):** run parameters — `Method: Continuous · Blocks` (segmented, `ctl.measure-method`, default Continuous,
remembered per session; §10.3.6), channels in this run (checkboxes, max 4 per run), and only for Blocks: blocks (1–10,
default 3) with resulting duration, period length (65536, read-only, Details), stimulus `Periodic pink noise (multi-noise +
Hadamard)`. For Continuous: `Loop {L} s` (read-only, from the engine), stimulus `Periodic pink noise (shifted copies,
continuous)` and the duration line `Runs until you press Finish take`;
`Log sweep` greyed out with tooltip "Planned; not available yet". Below: the last run's raw numbers (all metrics, monospace).

**Live view — superseded by §13 (US-007, Measure mode `Live`).** Old sketch, kept for reference: (toggle in the Measure header, `Live TF`): continuous multi-noise, a magnitude plot with coherence fade and
an SNR band updated every block (10.9 s at 3 channels). It's output, so the same start
rules apply. Runs until you stop it. Not used for the design; `Snapshot` saves it as a position.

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
- Buttons: `Download selected (.zip)` (primary), `Download session file (.einmessen.zip)` (all measurements + parameters;
  always enabled, also while sound plays),
  **No mugge wording in the product UI** (orchestrator ruling, D-029): no `Send to mugge` button, no mugge mention in Export or the
  metadata, until the mugge adapter (US-006) exists.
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
- input peak ≥ −1 dBFS (close to clipping) → poor; at ≥ 0.99 of full scale (about −0.1 dBFS, the mic really clipped) also the
  warning `input-clipping` (below). Either way the take is kept and computed as usual;
- lag spread > 0.5 samples (mains) / > 2 samples (sub) → usable at best;
- |drift| > 100 ppm or residual > 0.1 ppm → usable at best; a drift that can't be determined → warning `drift-uncertain`.
- `✕ invalid` only when there's nothing to compute: an aborted run, no signal on any channel, or a recording too short for
  its latency window. An invalid take can still be kept; it has no curves.
The result card names the rule that capped a grade (e.g. `usable — lag spread 0.8 samples`).
Take warnings (engine-spec v1.137 §0a; shown on the result card and the take; never block anything):
- `input-clipping`: `! The mic input clipped (peak {peak} dBFS): the result has extra distortion. Keep it if it looks fine,
  or lower the output level or the mic gain by about 6 dB and measure again.`
- `drift-uncertain`: `! einmessen couldn't measure the clock drift between output and mic reliably, so it used its best
  estimate. That mostly affects the high frequencies: the higher the frequency, the less exact the result. Above 10 kHz it's
  marked preliminary.` (with `hf-preliminary` above 10 kHz)
- `arrival-spread`: `! The speakers' arrival times differ by more than 0.5 s, which is unusual (a long delay somewhere in the
  chain?). The analysis continued; check the arrival times in the result.`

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

**Text standard (D-054 amendment 2, binding for ALL texts: labels, values, tooltips, messages, errors, warnings, dialogs,
guides, export READMEs).** Owner: *"Imagine you hired a smart 18 year old as your new assistant. Everything must be
discoverable. No gatekeeping by jargon allowed."* Every text is reviewed against that reader:
- **No unexplained term anywhere:** every term, abbreviation, unit, symbol and displayed value is one hover or click away from
  a plain explanation (§3.8).
- **Every state says what to do next:** every warning, error, empty state and disabled control names the next step (a button
  or a concrete instruction), never only the problem.
- **Every displayed value says where it comes from:** measured by einmessen, calculated from what, reported by the
  browser/OS/device, or set by you, and how exact it is (§3.8).
- **No hidden prerequisites:** if something needs knowledge from outside the app (your amplifier, your DAW, your mic's cal
  file), the text says what to look for and where, in neutral words.
- Pros keep their density: the extra explanation lives in the tooltip and help, not in the labels.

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
Learn: plain-language explanation (only in Learning mode, §3.6; --fs-small, its first 2 sentences; the rest via ? Explain)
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
| `term.dbfs-rms` | dBFS RMS | dBFS RMS: decibels re digital Full Scale, Root-Mean-Square (average power) level. | 0 is the loudest a digital signal can be; numbers are negative, closer to 0 = louder. −30 RMS pink peaks around −18. |
| `ctl.safety-confirm` | Enable output | Enable output: confirms the checklist so einmessen may play. Starts nothing itself. | Only enabled when the required boxes are ticked. Next step: the level ladder. |
| `ctl.safety-check` | Safety check | Safety check: the before-any-sound checklist, once per page load and per device. | Until it's done nothing can play. Confirming enables output but starts nothing. |
| `ctl.disarm` | Disable output | Disable output: no sound until you run the safety check again. Starts nothing. | Use it as a safety pause, e.g. while someone works on the amps. The meters keep running. |
| `ctl.close-audio` | Close audio | Close audio: stops any sound, turns output off and releases the audio devices. | Use it before switching devices or when you're done. Open audio again later; a running measurement is discarded. |
| `ctl.at-rig` | I'm at the rig and can reach STOP | I'm at the rig and can reach STOP: tick only if you're next to the speakers. | Then a level already confirmed by a ramp may start directly; otherwise every start ramps up slowly. Never remembered. |
| `ctl.chain-checked` | I have just checked the amplifier chain | I have just checked the amplifier chain: confirms your amps and DAW are at a safe setting. | Needed once for a sequence above −35 dBFS, or within 60 s before a single start. Only click it after really checking. |
| `ctl.override-all` | Override all safety blocks | Override all safety blocks: turns off every safety block for this session, once confirmed. | The strongest exception: the dialog lists every rule and its risk. Use it only when you know exactly why. |
| `ctl.override-end` | End override | End override: turns this safety block back on at once; one click, no confirmation. | Always available, also while sound plays. Results made under the override stay marked. |
| `ctl.override` | Override… | Override… (I understand and accept the risk): lets you turn off this one safety block. | A deliberate exception: a dialog names the risk, and you accept it with one button. Only while nothing plays. |
| `ctl.effective-level` | Effective level | Effective level: what is actually sent on this channel: output level plus trim. | Marked * when it's limited to −50 dBFS because the level ladder hasn't run yet. |
| `ctl.restore-level` | Restore level | Restore level: sets the level back to what it was before the reload. | After a reload einmessen starts at −45 dBFS or lower for safety. Restoring sets the value only; it never plays anything. |
| `ctl.level-step` | Level step | Level step: changes the output level by the shown amount (−6, −1, +1, +3 dB). | Never beyond the cap. While a level check plays, any change stops it; during a measurement the level is locked. |
| `ctl.mic-meter` | Mic meter | Mic meter: the mic's level now: bar = RMS (average), tick = peak, plus noise/clip marks. | Aim for the green zone: ≥ 25 dB above room noise, peaks below −12 dBFS. It's a rough guide; the grade after the run decides. |
| `ctl.safety-item` | Checklist item | Checklist item: one safety point to confirm in the room before anything may play. | Tick it only after checking it for real. Boxes are never pre-ticked and the check is needed again after every reload. |
| `term.hard-cap` | Hard cap | Hard cap: the highest test level einmessen ever sends, per channel (shown by the level). | Strict profile: −20 dBFS RMS. Up to −35 nothing extra is needed; above −35 every start needs a fresh chain check. |
| `term.chain-attestation` | Chain check above −35 dBFS | Chain check above −35 dBFS: your confirmation that the amp chain is at its safe setting. | Once per sequence, or within 60 s before a single start (used once). Up to −35 dBFS nothing extra is needed. |
| `term.profile-limit` | Profile limit | Profile limit: the outputs the safety profile lets einmessen play on (strict: 1–3). | Speakers on other outputs can be set up but stay silent: no Identify, no ladder, no measurement there. |
| `ctl.level` | Output level | Output level: how loud the test noise is, per channel, in dBFS RMS (digital level). | Start low. Aim for the mic at least 25 dB above room noise with peaks below −12 dBFS. Before the ladder it's held at −50. |
| `ctl.trim` | Channel trim | Channel trim: lowers one channel below the main level, 0 to −20 dB; never raises it. | Use it when one speaker (often the sub) is much louder at the mic than the others. Effective level = level + trim. |
| `term.fade` | Fade | Fade: every sound starts and stops with a 50 ms volume ramp, never abruptly. | Prevents clicks. Separate from the slow 0.6 dB/s ramp-up at the start of each playback. |
| `term.ramp` | Ramp | Ramp: every playback starts at −50 dBFS (or lower) and rises 0.6 dB/s to the level. | Gives you time to react before anything gets loud. Only skipped for confirmed levels if you're at the rig. |
| `ctl.stop` | STOP | STOP: stops every sound at once (50 ms fade). Always top left, always available. | Esc does the same from anywhere; Space does too while something plays (even inside a text field). A running measurement is discarded. |
| `term.direct-output` | Direct output | Direct output: the test signal goes straight to your device; only your chain lowers it. | If the device feeds your amps directly, the test level reaches the speakers unreduced. Make sure some attenuation sits after it. |
| `term.chain-gain` | Chain gain | Chain gain: the fixed gain between einmessen and the speakers (faders, mixer, amps). | Keep it the same for all measurements of a session: the filters correct relative to the levels during measurement. |
| `ctl.level-check` | Level check | Level check: steady pink noise on one channel for up to 30 s, to watch the mic meter. | Optional and only after the level ladder. Changing the level stops it; start it again to hear the new level. |
| `term.level-ladder` | Level ladder | Level ladder: pink noise rising slowly (0.6 dB/s) from −50 dBFS, one speaker at a time. | Required before measuring: einmessen checks that the mic follows the rising level before anything gets louder. |
| `term.expected-level` | Expected level | Expected level: the mic level predicted from the ladder for the measurement level. | If the mic later gets 10 dB or more above this, the safety watchdog stops playback. |
| `term.watchdog-trip` | Watchdog trip | Watchdog trip: einmessen stopped playback because the mic heard something unexpected. | Reasons: mic too loud or much louder than expected, or the mic lost/silent. Nothing is saved; check the chain, then repeat the ladder. |
| `term.ladder-stale` | Ladder out of date | Ladder out of date: the last ladder no longer applies; outputs fall back to −50 dBFS. | Happens after a reload, a change of device, routing, safety policy or stimulus filter, or a raised trim. Run the ladder again. |
| `ctl.identify` | Identify | Identify: 1 s of pink noise on this one output, to hear which speaker it is. | Exactly one speaker should sound. Before the ladder it plays quietly at −50 dBFS. Then answer “What did you hear?”. |
| `term.room-noise` | Room noise | Room noise: what the mic hears with everything silent, measured over 10 s. | The baseline for the quality figures: your measurement should be well above it. Record it again if the room gets noisier. |
| `term.clipping` | Clipping | Clipping: the mic signal hit the digital maximum (0 dBFS) and got cut off. | Clipping adds distortion to the whole take: it's graded poor and marked, and you decide whether to keep it. A peak above −1 dBFS already counts as close to clipping (poor). Lowering the output level or the mic gain by about 6 dB avoids it. |
| `ctl.start-delay` | Start delay | Start delay: waits 3, 5 or 10 s before the measurement starts, with a countdown. | Use it to step away from the mic: your body reflects sound into it. Esc cancels the countdown. |

**Devices and calibration**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.sample-rate` | Sample rate | Sample rate: how many audio values per second the device runs at: 44.1, 48 or 96 kHz. | Measuring, designing and playback all use one rate: the device's own. The strict safety profile allows 48 kHz only. |
| `term.base-latency` | Base latency | Base latency: the browser's own processing delay before the output, as it reports it. | Shown for information only. einmessen measures the real delay acoustically in every run, so this number doesn't affect results. |
| `term.discrete-channel` | Discrete output channel | Discrete output channel: one interface output used on its own, never mixed with others. | einmessen needs each speaker on its own output so it can drive and measure it separately. |
| `term.channel-map` | Channel map | Channel map: which interface output drives which speaker, e.g. 1 → L, 2 → R, 3 → Sub. | Get it right before measuring; Identify checks it by ear. Wrong mapping = filters on the wrong speakers. |
| `term.role` | Role | Role: what a speaker does in the system, e.g. L, R, C (centre) or Sub. | The role sets sensible defaults: its colour, which frequency bands are assessed and which side of the crossover it's on. |
| `term.input-processing` | Input processing | Input processing: echo cancelling, noise suppression and auto gain that browsers add. | All three must be off for measuring; einmessen checks it and refuses to open the mic otherwise. |
| `term.cal-file` | Calibration file | Calibration file: the mic's own frequency errors, measured by its maker per serial number. | Load it: einmessen subtracts the mic's errors. Without it, the filters would also try to “correct” the mic in the treble. |
| `term.sensitivity` | Sens Factor (sensitivity) | Sens Factor: the cal file's number linking the mic's digital level to sound pressure. | Needed only for absolute dB SPL readings, never for the correction. Until it's checked with a calibrator, the reading is marked ≈. |
| `term.mic-gain` | Mic gain (AGain) | Mic gain (AGain): the mic's input gain the calibration file was made at, in dB. | einmessen's dB SPL is only right at that gain; if the file doesn't say, it assumes 18 dB, as REW does. |
| `term.orientation` | Mic orientation | Mic orientation: which way the mic points: 0° = at the speakers, 90° = straight up. | It must match the cal file you loaded, and stay the same for all positions; otherwise the treble is off by a few dB. |
| `term.uncalibrated` | Uncalibrated | Uncalibrated: no calibration file loaded, so results include the mic's own response. | Fine for most work; the mic's own deviations, mostly at the highest and lowest frequencies, stay in the curves, and dB SPL isn't available. |
| `ctl.load-cal` | Load calibration file | Load calibration file: reads your mic's cal file (REW/miniDSP text) into the session. | Use the file for your mic's serial number and orientation. Drag and drop works too. |
| `ctl.show-all-channels` | All channels | All channels: shows every output of the device, not just the first 8. | Useful for big interfaces; outputs the safety profile blocks stay marked and silent. |
| `ctl.channel-group` | Group | Group: a free label that bundles speakers, e.g. “Mains” or “Sub”; one export file each. | Name groups the way your playback system loads filter files; the level relation is kept per group. |
| `ctl.channel-name` | Channel name | Channel name: your name for this speaker, shown in all plots, lists and file names. | Short and clear works best (“L”, “Sub”, “Fill R”). Defaults to its role. |
| `ctl.channel-max` | Channel limit | Channel limit: how many outputs einmessen measures together in one run. | All speakers in one run share one recording, so their timing to each other is exact. More need several runs. |
| `ctl.channel-on` | Channel on | Channel on: makes this output one of the venue's speakers (older channel map). | Only enabled outputs are measured and get filters. The safety profile limits which outputs may play at all. |
| `ctl.open-audio` | Open audio | Open audio: connects einmessen to the chosen output and mic, at the device's own rate. | Opening plays nothing. Afterwards the live spectrum and SPL meter start; sound needs the safety check first. |
| `ctl.list-devices` | List audio devices | List audio devices: asks the browser again for the connected audio devices. Plays nothing. | Use it after plugging in a mic or interface; einmessen also refreshes on its own when a device appears. |
| `ctl.input-channel` | Input channel | Input channel: which channel of the input device carries the measurement mic (1 or 2). | USB measurement mics often report two channels; the signal is usually on 1. On an interface, pick the input the mic is plugged into. |
| `ctl.input-device` | Input device | Input device: your measurement mic, or the interface it's plugged into. | Choose the measurement mic, not a laptop or headset mic: those are processed and not flat. |
| `ctl.output-device` | Output device | Output device: the audio interface whose outputs feed your amplifiers or powered speakers. | Choose the device that really drives the PA. einmessen never falls back to another device on its own. |
| `ctl.mic-permission` | Microphone access | Microphone access: lets einmessen record from your measurement mic and see device names. | The browser asks once. Without it, devices show as “Unnamed device” and nothing can be measured. Nothing is uploaded. |
| `term.output-latency` | Output latency | Output latency: the delay the system and device add after the browser, as reported. | Reported by the browser, often coarse or 0. Measurements don't use it: they measure the real delay. |

**Measurement method**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.multi-noise` | Multi-noise | Multi-noise: all speakers play at once, each its own looping pink noise, then separated. | One run of about 33 s measures up to 3 speakers from the same mic position, at the same moment, with exact relative timing. |
| `term.periodic-noise` | Periodic pink noise | Periodic pink noise: a noise loop that repeats exactly, with equal energy per octave. | Because the loop fits the analysis window exactly, every frequency from 16 Hz to 21 kHz is measured cleanly, without the smearing ordinary noise causes. |
| `term.period` | Period length | Period length: one noise loop, 1.365 s at 48 kHz; sets resolution and echo budget. | The room's echo plus the delay to the mic must fit into one period; the frequency resolution is 1/period = 0.73 Hz. |
| `term.hadamard` | Hadamard pattern | Hadamard pattern: a +/− sign pattern per speaker that lets them be separated exactly. | Adding the segments with one speaker's signs keeps that speaker and cancels all others exactly. 4 segments serve up to 3 speakers, 8 segments up to 7. |
| `term.segment` | Segment | Segment: one step of the sign pattern, the noise loop played twice (2.73 s at 48 kHz). | Only the second loop is analysed; the first one lets the room settle (cyclic prefix). |
| `term.block` | Block | Block: one full sign pattern, 4 segments ≈ 11 s; a run has 3 blocks by default. | Each block gives a complete result per speaker; comparing blocks shows how much is noise. Doubling the blocks gains about 3 dB SNR. |
| `term.cyclic-prefix` | Cyclic prefix | Cyclic prefix: each segment's first loop plays but isn't analysed, so the room settles. | Without it, the echo of the previous segment (with other signs) would leak in and spoil the separation. |
| `term.separation` | Channel separation | Channel separation: how far the other speakers are suppressed in one speaker's result. | In theory perfect. In practice about 60 dB, limited by room noise, clock drift and the room changing during a block, not by the method. |
| `term.drift` | Clock drift | Clock drift: how far the output and mic clocks run apart, in ppm; 5–11 is typical. | Uncorrected, 8 ppm shifts the timing by about 13 samples over a 33 s run and smears the highs; einmessen measures and corrects it. |
| `term.residual-drift` | Residual drift | Residual drift: the clock drift left after correction, in ppm; should be about zero. | Proof that the correction worked. Above 0.1 ppm the grade is capped at 'usable'. |
| `term.drift-correction` | Drift correction | Drift correction: einmessen measures the clock drift and resamples to undo it. | Restores sample-accurate timing over the whole run; checked afterwards by the residual drift. |
| `term.arrival` | Arrival | Arrival: when a speaker's sound reaches the mic, from the impulse response's main peak. | The absolute value includes every delay in the chain (interface, DAW, filters, distance); only the differences between speakers mean something. |
| `term.relative-delay` | Relative delay | Relative delay: how much later a speaker arrives than the reference speaker, in ms. | Exact to about ±0.01 ms within a run, as long as the mic doesn't move; 1 cm of distance ≈ 0.03 ms. |
| `term.timing-reference` | Timing reference | Timing reference: the reference speaker (usually L), whose arrival is time zero. | No loopback cable or extra reference sweep needed; that's why all speakers of one position are measured in one run where possible. |
| `term.lag-spread` | Lag spread | Lag spread: how much a speaker's arrival time varied between the blocks of one run. | Clean: ≤ 0.5 samples for mains, ≤ 2 for a sub. More caps the grade at 'usable'. |
| `term.noise-event` | Noise event | Noise event: one segment with clearly more noise than the others, like a cough or a door. | It lowers the SNR in its frequency range; redo the run if it hits the sub's band or the result looks rough. |
| `term.clock-discontinuity` | Clock discontinuity | Clock discontinuity: samples were lost or inserted while recording; the run is rejected. | A slip shifts all later audio by a sample and silently breaks the separation; einmessen detects it and rejects the take. |
| `term.run-monitor` | Run monitor | Run monitor: the live view of a run: what's played, what the mic hears, results so far. | Lets you see a problem (wrong speaker, too quiet, a disturbance) while it happens and stop early. |
| `term.stimulus-spectrum` | Output (digital) | Output (digital): the spectrum each output sends; pink noise gives a flat line per band. | A reference line, not a measurement. The gap to the mic spectrum is the gain of the whole chain (amp, speaker, room, mic), not an error. |
| `term.ambient-ref` | Ambient (pre-roll) | Ambient (pre-roll): the room noise recorded in the silent 1.5 s just before this run. | The distance between the mic's spectrum and this line is the headroom the measurement's SNR grows from. |
| `term.interim-result` | Interim result | Interim result: a speaker's averaged response after each block, shown during the run. | Gives early feedback; the final analysis after the run recomputes everything and can differ slightly. |
| `term.convergence` | Convergence | Convergence: how the interim result settles from block to block as Δ shrinks. | Stable at Δ ≤ 0.2 dB; 0.2–1 dB converging; above 1 dB unsettled (a disturbance or the mic moved). |
| `metric.block-delta` | Δ | Δ (delta): how much a speaker's averaged response changed with the last block, in dB. | Smaller is better: ≤ 0.2 dB stable, ≤ 1 dB converging, > 1 dB unsettled. |
| `term.unsettled` | Unsettled | Unsettled: the averaged result changed by more than 1 dB between two blocks. | Something in the room changed during the run: a person, a noise, the mic. Consider measuring again. |
| `term.hf-preliminary` | HF preliminary | HF preliminary: above 10 kHz (high frequency) the interim result may still shift a bit. | With a large clock drift the quick interim pass smears the highest frequencies slightly. |
| `term.drift-provisional` | Drift provisional | Drift provisional: the clock drift estimated from the blocks so far, refined at the end. | Interim results use this estimate; if it jumps by more than 0.5 ppm between blocks, the interim timing is uncertain. |
| `term.snr-source` | SNR source | SNR source: where the noise estimate comes from: room noise, blocks, or loops. | With one block there's nothing to compare yet, so the room noise stands in; it's an estimate that assumes steady noise. |
| `term.log-sweep` | Log sweep | Log sweep: a sine tone gliding from low to high frequencies; planned, not available yet. | Separates harmonic distortion from the response; not allowed in autonomous tests, which may only play pink noise. |
| `term.live-tf` | Live TF | Live TF: the live transfer function of one speaker or input, updated ten times a second. | Quick feedback while you adjust something (position, a setting). It's never stored as a measurement and never used for the design. |
| `term.cont-take` | Continuous take | Continuous take: all speakers play at once; their curves build up live until you finish. | No timer and no automatic end: watch the curves settle, then press Finish take. |
| `ctl.finish-take` | Finish take | Finish take: ends the continuous take and keeps everything recorded so far for analysis. | The full analysis then replaces the live curves; Keep, Redo or Discard as usual. |
| `ctl.measure-method` | Method | Method: Continuous (live, until you finish) or Blocks (a fixed-length run). | Continuous is the default; Blocks is the older method, kept as the alternative. |
| `ctl.cont-averaging` | Averaging | Averaging: how many loops the live curves average; default 2, settling in a few loops. | Only the live display: the stored take always uses all its loops. |
| `term.live-coherence` | γ² (1.4 s frames) | γ² (gamma squared, coherence) of the live TF, per 1.4 s frame, from 0 to 1. | Closer to 1 is better: above 0.9 reliable, 0.5–0.9 faded, below 0.5 blanked. Not comparable with the measurement's γ² (11 s blocks). |
| `ctl.live-source` | Live source | Live source: what the live measurement plays to: one speaker alone, or one playback input. | One speaker shows that driver alone; an input through your playback system with the filters loaded shows the finished result (continuous verify). |
| `ctl.tf-averaging` | Averaging | Averaging: how many 1.4 s frames the live TF averages; default 4, about 5.5 s. | More frames are steadier and less noisy but react more slowly. With ∞ nothing is ever forgotten, so reset after you move anything. |
| `ctl.freeze-delay` | Freeze delay | Freeze delay: keeps the delay removed from the phase display fixed instead of tracking it. | With tracking on, the phase stays readable; frozen, you can see how the phase changes over time against a fixed reference. |
| `term.reference-trace` | Reference trace | Reference trace: a saved live TF or RTA curve kept on screen to compare against. | Compare now against earlier (before/after a change) without touching the design data. |
| `term.continuous-verify` | Continuous verify | Continuous verify: live TF on one input with the filters loaded, against the prediction. | A quick check that the filters work as designed; the thorough check is Verify mode. |
| `ctl.measure-mode` | Measure mode | Measure mode: Measure for the design, Live for quick feedback, Verify to check filters. | Only Measure makes takes for the design; Live never stores anything; Verify takes are never design inputs. |
| `ctl.verify-filters-loaded` | Filters loaded | Filters loaded: tick once this variant's exported filters run in your playback system. | Verify measures through your system; without the filters loaded the comparison means nothing, and a tweeter could get full-band noise. |
| `ctl.verify-feed` | Feed map | Feed map: which output of this device feeds each input of your playback system (L, R, …). | In Verify the test noise goes to the system's inputs, not to the individual drivers; the system's filters split it. |
| `ctl.verify-together` | Inputs together | Inputs together: plays all inputs in one Verify run instead of one input at a time. | Off by default: at one point, L and R together show comb filtering that isn't a filter error. |
| `ctl.verify-start` | Verify | Verify: measures through your playback system and compares it with the prediction. | A good result follows the prediction within about ±1.5 dB per third-octave. Verify takes are never used for the design. |
| `ctl.room-noise` | Record room noise | Record room noise: records the mic for 10 s with all outputs silent; nothing plays. | Gives the baseline the measurement must stand clearly above. Repeat it after 30 min or if the room gets louder. |
| `ctl.position` | Position | Position: one mic position in the listening area; click to select it for the next run. | Right-click or ⋯ for options. Its marks show the role (★ MLP, ◎ cluster) and the grade of its take. |
| `ctl.pos-menu` | Position options | Position options: rename, set as MLP, cluster tag, exclude from average, or delete. | Changes how a position is used; excluded positions keep their take but don't count in the design. |
| `ctl.pos-rename` | Rename position | Rename position: its label and a placement note, e.g. "10 cm left of head, ear height". | A clear note lets you put the mic back on the same spot for a re-measurement or a Verify run. |
| `ctl.pos-exclude` | Exclude from average | Exclude from average: keeps this take but leaves it out of the average and design. | For a take you don't trust, such as someone near the mic, without deleting it. |
| `ctl.pos-delete` | Delete position | Delete position: removes this position and its take from the session for good. | Undo is offered right after. To keep the take but not use it, exclude it instead. |
| `ctl.add-position` | Add position | Add position: adds a custom position at the end of the list, outside the pattern. | For extra seats you want included, e.g. a second listening spot or an engineer position. |
| `ctl.pattern` | Position pattern | Position pattern: the MLP, a 4-point cluster at ±10 cm and two wide points, at ear height. | The cluster pins down the bass where your head is; the wide points give the broad average for the area. |
| `ctl.measure-start` | Start measurement | Start measurement: plays the multi-noise on all mapped speakers and records the mic. | The only way a measurement starts; no keyboard shortcut does. It ramps up slowly first unless the level is confirmed. |
| `ctl.blocks` | Blocks | Blocks: how many complete sign patterns a run measures (1–10); default 3, about 33 s. | More blocks give more SNR (about 3 dB per doubling) and a longer run. With 1 block the take is 'unverified'. |
| `ctl.keep` | Keep | Keep: saves this run as the position's take, replacing the earlier one. | Good takes are kept after 3 s; others wait, and starting the next measurement keeps them. |
| `ctl.redo` | Redo | Redo: discards this run and selects the same position again; starts nothing by itself. | Use it after a disturbance, a poor grade, or an unverified result. |
| `ctl.discard` | Discard | Discard: throws this run away without saving anything; the previous take stays. | For a run you know is wrong, e.g. the mic was in the wrong place. |
| `ctl.measure-warning` | Engine message | Engine message: a message from the measurement engine about this run, with its code. | The value line has the code and details; the text says what it means and what to do. |
| `term.grade` | Grade | Grade: a take's quality: good, usable, poor or invalid, from its SNR and its checks. | Calculated by einmessen by a fixed rule. Good and usable are fine; redo poor takes if you can. An invalid take has nothing to compute (no signal, an aborted run). |
| `metric.time-left` | Time left | Time left: how long the current run still plays, including the slow ramp-up. | Calculated from the measurement plan and the audio clock; exact unless you or the safety layer stop it. |

**Analysis**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.tf` | TF | TF: transfer function, how speaker + room change the signal, per frequency. | Magnitude (dB) and phase; everything the design sees. |
| `term.magnitude` | Magnitude | Magnitude: how loud each frequency arrives at the mic, relative to what was sent, in dB. | Read the shape, not the absolute number: peaks are often room modes, narrow dips cancellations. |
| `term.phase` | Phase | Phase: where in its cycle each frequency arrives, in degrees (±180°), delay removed. | Matters where two speakers overlap (around the crossover): their phases should match there, or they cancel. Above ~1 kHz it changes with every cm of mic position. |
| `term.phase-unwrapped` | Unwrapped phase | Unwrapped phase: the phase drawn without the jumps at ±180°, as one continuous curve. | A straight downward slope = a constant delay; bends = filters or speaker roll-offs. Easier to read trends, harder to read absolute values. |
| `term.group-delay` | GD | GD: group delay, how late each frequency arrives (−dφ/dω), in ms. | Flatter is tighter; tens of ms in the low bass make kicks sound soft. Hidden where SNR < 15 dB. |
| `term.ir` | IR | IR: impulse response, the system's response to a single click, over time. | t = 0 is the shared timing reference; the first peak is the direct sound, later peaks are reflections. |
| `term.etc` | ETC | ETC: energy–time curve, the impulse response's energy envelope in dB over time. | Read it left to right: direct sound, then reflections, then the decay into the noise floor; lower floor = cleaner. |
| `term.snr` | SNR | SNR: signal-to-noise ratio per frequency, in dB, from the block-to-block variation. | Higher is better: ≥ 30 dB solid, 20–30 usable, < 20 noisy. Shown at the plot's smoothing; on an average it's the average's own measurement noise. |
| `term.q10` | Q10 | Q10: quality figure, the 10th-percentile SNR (1/12 oct) in the driver's correction band. | Higher is better: ≥ 30 dB good, 20–30 usable, < 20 poor. The weakest tenth decides, so one noisy band can't hide. |
| `term.coherence` | γ² | γ² (coherence): 0–1 per frequency, how much of what the mic hears is the test signal. | Closer to 1 is better: ≥ 0.9 solid, < 0.5 unreliable. Same as the classic coherence, per 11 s block; the design uses SNR. |
| `ctl.fade-coherence` | Fade by coherence | Fade by coherence: draws unreliable parts of a curve faint, based on their SNR. | Solid = trustworthy (SNR ≥ 20 dB), faint = noisy, almost invisible at 0 dB. Read faint parts as “unknown”, not as dips. |
| `term.spatial-average` | Spatial average | Spatial average: the power average of all included positions' responses, per speaker. | Shows what is common to the listening area; position-specific dips average out. The design corrects this curve, not single points. |
| `metric.measured-full-period` | Measured (steady state, full period) | Measured (steady state, full period): all the mic received over the 1.4 s period. | What the room really does with steady sound. In the bass of reverberant rooms it can read a few dB above the design's view. |
| `metric.measured-design-window` | Measured as the design uses it (IR window −20…+500 ms) | Measured as the design uses it: the response without reflections later than 0.5 s. | This is the curve the correction is calculated from. Above ~200 Hz it's nearly identical to the full view; in the bass it can be a few dB lower. |
| `term.weighted-average` | Bass from head cluster | Bass from head cluster: below 150 Hz, average only the MLP and its cluster positions. | Use it when the bass differs a lot between seats: the correction then fits where the head is. Needs ≥ 3 cluster positions incl. the MLP. |
| `term.mlp` | MLP | MLP: main listening position, where the head is (★). | Measured first; the reference for guidance and the bass weighting. |
| `term.cluster` | Cluster | Cluster (◎): the positions close around the head (about ±10 cm), plus the MLP. | Set from the position pattern, editable per position. Used only when “Bass from head cluster” is on. |
| `term.position-spread` | Position spread | Position spread: lowest, highest and σ of the positions' levels at the cursor frequency. | A spread of a few dB is normal; 10 dB or more (often in the bass) means seats hear very different things there. |
| `ctl.spread-band` | Spread band | Spread band (±σ): shaded ±1 standard deviation of the positions around each average. | Narrow = all seats agree, one filter suits everyone. Wide (e.g. ±6 dB in the bass) = seats differ; the filter can only fit on average. |
| `term.smoothing` | Smoothing | Smoothing (1/n oct): averages each point over a band 1/n of an octave wide. | Coarser (1/3) shows the trend, finer (1/24) shows detail. Finer isn't more accurate, only more detailed. |
| `term.var-smoothing` | Variable smoothing | Variable smoothing (Var): 1/24 oct below 150 Hz, widening to 1/3 oct above 2 kHz. | Fine where room modes are real and fixable, broad where only the tonal balance matters. It's the setting the design uses. |
| `term.complex-smoothing` | Complex smoothing | Complex smoothing: smooths magnitude and phase together (for phase and group delay). | Keeps phase meaningful; smoothing only the magnitude would leave the phase noisy and wrong. |
| `term.room-mode` | Room mode | Room mode: a bass frequency at which the room resonates between its surfaces. | Shows as a narrow peak (+5…+15 dB) in the bass that rings on. Cutting it with the filter lowers the peak and shortens the ringing. |
| `term.null` | Null | Null: a deep, narrow dip where reflections cancel the direct sound at this position. | No filter can fill it: boosting only cancels more energy. Moving the speaker, the seat or adding a sub helps; cut-only leaves it alone. |
| `term.schroeder` | Transition frequency | Transition frequency: above it (a few hundred Hz) the room is diffuse, not modal. | Below it: few strong room modes, correct narrowly. Above it: dense reflections, correct only the broad balance. |
| `term.noise-floor` | Noise floor | Noise floor: the noise in the impulse response before the sound arrives, re its peak. | Lower is cleaner: around −80 dB is excellent for mains, −60 dB still fine; the sub is usually higher because room noise is in its band. |
| `term.normalise` | Normalise | Normalise: shifts the curves up or down so they meet at one frequency or band. | Use it to compare shapes between speakers or positions; turn it off to see real level differences. |
| `ctl.range-preset` | Range preset | Range preset: frequency range of all panels: Full, Sub (15–300 Hz), XO, Mains. | Full 20 Hz–20 kHz, Sub 15–300 Hz, XO 80–500 Hz, Mains 100 Hz–20 kHz. Sub and XO show the bass and crossover in detail. |
| `ctl.plot-tab` | Panel tab | Panel tab: too little height for all panels, so these share one slot; click to switch. | A taller window shows them stacked. Below 140 px a plot would be unreadable, so einmessen uses tabs instead. |
| `ctl.plot` | Plot | Plot: wheel zooms, drag box-zooms, Space+drag pans, double-click resets, ←/→ cursor. | Shift+wheel zooms the value axis. The range buttons above jump to Full, Sub, XO or Mains. |
| `ctl.legend-chip` | Legend | Legend: click shows/hides this group of curves, Alt+click solos it, hover highlights it. | Hovering dims all other curves so you can follow one through the plot. |
| `ctl.polarity` | Polarity | Polarity: whether this speaker's impulse starts upward (normal) or downward (inverted). | Inverted on a single full-range speaker usually means a swapped wire (+/−). On a sub it's often ambiguous; the design decides by its own scan. |
| `ctl.readout` | Readout | Readout: the value of each visible curve at the cursor frequency, with its SNR. | Hover a plot (or focus it and use ←/→) to move the cursor. Faint or missing SNR means don't trust that value. |
| `ctl.time-preset` | Time range | Time range: zoom of the impulse view: Arrival −5…+20 ms, Room −20…+500 ms, Full. | Full = the whole measured period. t = 0 is the shared timing reference. Arrival shows the direct sound, Room reflections and decay. |
| `ctl.individual` | Individual positions | Individual positions (I): one thin curve per measured position, the MLP drawn stronger. | Shows the raw variety behind the average. Use with the spread band to see which positions stand out. |
| `ctl.position-quick` | Position set | Position set: quick selections: All, None, MLP only, Cluster only, or Wide only. | Compare the head area (Cluster) with the wider area (Wide) to see how much the bass differs between them. |
| `ctl.compare-takes` | Compare takes | Compare takes: two takes of one position drawn over each other, with their difference. | Shows whether anything changed since the last measurement, and says whether a redesign is needed. |
| `ctl.position-visible` | Show position | Show position: includes or excludes this position in Analyze's curves and plotted average. | Only for viewing; to leave a position out of the design, use “Exclude from average” in the position's menu. |
| `ctl.solo` | Solo | Solo (S): shows only this speaker and hides all others. | Click again (or another S) to return. Only the view changes. |
| `ctl.channel-visible` | Show channel | Show channel: shows or hides this speaker's curves in every Analyze panel. | Only the view changes; the measurement and the design aren't affected. |

**Design**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.target` | Target curve | Target curve: the in-room response the correction aims for, gently falling, extra bass. | A perfectly flat in-room response sounds thin and harsh; listening tests show people prefer a slightly falling curve with more bass. |
| `term.tilt` | HF tilt | HF tilt: the downward slope of the target above 200 Hz, in dB per octave; default −1. | A simplified version of the preferred in-room slope. Steeper sounds warmer and darker, 0 sounds brighter. |
| `term.bass-shelf` | Bass shelf | Bass shelf: extra target level in the bass, full below 40 Hz, none at 120 Hz; +5 dB. | +5 dB is the middle of the preference range. More bass feeds room modes and can sound boomy. |
| `term.target-level` | Target level | Target level: how high the target curve sits, shared by speakers that play together. | Since einmessen only cuts, everything above the target is cut down to it. A low percentile flattens most of the response; one shared level makes sub and mains meet at the crossover. |
| `term.dips-excluded` | Dips excluded | Dips excluded: narrow dips don't count when einmessen sets the target level. | Without it, a single room null could pull the whole target down by 3–4 dB. |
| `term.assessment-band` | Assessment band | Assessment band: the range used to set a speaker's target level, from its crossover. | Only where the speaker plays properly and the measurement is reliable. Example: sub 32–180 Hz, mains 250 Hz–10 kHz. |
| `term.correction-range` | Correction range | Correction range: the frequencies where the correction may act; held at its edges outside. | Example: sub 30–250 Hz, mains 150 Hz–12 kHz. Above ~12 kHz the measurement depends on the mic angle; below its working range a speaker produces nothing worth correcting. |
| `term.held` | Held | Held: outside its range the correction keeps its edge value instead of returning to 0 dB. | Jumping back to 0 dB would create an artificial peak at the edge. |
| `term.cut-only` | Cut only | Cut only: the correction never boosts any frequency; it only turns things down. | Boosts cost amplifier headroom and sub excursion, can't fill room nulls, and add ringing. A cut at a room mode also shortens its decay. |
| `metric.max-cut` | Max cut | Max cut: the deepest attenuation of the correction, in dB, with its frequency. | Deep cuts are usually room modes. Check that they aren't at a peak that only one position has. |
| `metric.max-gain` | Max gain | Max gain: the highest level of the finished filter at any frequency; must be ≤ 0 dB. | Proves the cut-only rule survived windowing. Export is blocked above 0 dB. |
| `metric.cut-only-trim` | Cut-only trim | Cut-only trim: an equal small cut of all filters so none ends up above 0 dB anywhere. | Keeps the balance between the speakers. 0.00 dB means none was needed, which is the normal case. |
| `ctl.cut-floor` | Cut floor | Cut floor: the deepest cut the correction may make, optional, for example −12 dB. | Limits a cut that only one position needs, so other seats don't get thin there. |
| `term.min-phase` | Minimum phase | Minimum phase: a filter with the least possible delay for its response, no pre-ringing. | Room modes and speaker roll-offs are minimum phase themselves, so a minimum-phase cut fixes their level and their timing together. |
| `term.linear-phase` | Linear phase | Linear phase: a filter that delays all frequencies equally; adds latency and pre-ringing. | A linear-phase crossover hands over between speakers with no phase rotation at all, which keeps transients tight. |
| `term.zero-phase` | Zero phase | Zero phase: a filter part designed with no phase shift; the pre-delay makes it playable. | The crossover and the sub high-pass are designed this way in the DJ presets; the pre-delay makes them playable. |
| `term.crossover` | XO | XO: crossover, the frequency where one driver hands over to the next. | Linkwitz-Riley by default (LR4 = 24 dB/oct per side). Put it where the lower driver still plays cleanly. |
| `term.sub-hp` | Sub high-pass | Sub high-pass: a filter just below the sub's lowest usable frequency, for example 22 Hz. | Below that the measurement is only room noise, and that energy would only cost amplifier headroom and cone movement. |
| `term.sub-align` | Sub delay & polarity | Sub delay & polarity: the sub's delay and polarity, chosen by trying all options. | Aligning at one position alone would put a cancellation exactly where another position's best setting is. |
| `metric.summation-loss` | Summation loss | Summation loss: how much level mains and sub lose together versus a perfect in-phase sum. | 0 dB would be perfect; about −0.5 dB is a good result. The delay/polarity scan minimises it. |
| `term.lf-phase` | LF phase correction | LF phase correction: a filter that removes the low-frequency delay of the sub's roll-off. | Kick and bass sound noticeably tighter. It costs pre-ringing and latency (500 ms pre-delay), so it's only in the DJ preset. |
| `term.rolloff-model` | Roll-off model | Roll-off model: a model of the sub's low-end roll-off that the phase correction undoes. | Checked against the measured group delay before it's used. Taken from a clean seat if a room mode distorts this one. |
| `metric.pre-ringing` | Pre-ringing | Pre-ringing: filter energy that arrives before the filter's main moment, its time zero. | The price of linear phase and LF phase correction; shown so you can choose a variant knowingly. |
| `metric.pre-energy-5` | Pre-energy (−5 ms) | Pre-energy (−5 ms): the share of energy arriving more than 5 ms early, in dB. | Mostly from a linear-phase crossover. Below −40 dB is negligible. |
| `metric.pre-energy-30` | Pre-energy (−30 ms) | Pre-energy (−30 ms): the share of energy arriving more than 30 ms early, in dB. | Mostly from the LF phase correction. On the DJ sub filter about −13 dB; on the other variants practically none. |
| `metric.pre-peak` | Pre-peak | Pre-peak: the loudest point of the filter earlier than 5 ms before its main moment. | One loud pre-echo is more audible than the same energy spread out. |
| `metric.pre-onset` | Pre-ringing onset | Pre-ringing onset: how long before its main moment the filter starts to sound, in ms. | How far ahead of the beat the filter reaches. Under 2 ms shows as 'none (< 2 ms)', the metric's resolution. |
| `term.pre-delay` | Pre-delay | Pre-delay: the time from the filter's start to its main moment; equals its latency. | It equals the latency the filter adds. Too short and the filter is cut off and deviates from the design. |
| `metric.latency` | Latency | Latency: how much later sound comes out because of this filter, in milliseconds. | Per filter. Live use needs ≤ 10 ms (a singer hears the PA); DJ playback can take 500 ms if everything is delayed together. |
| `warn.fir-truncation` | Filter truncated | Filter truncated: the finished filter deviates from the ideal one; it was cut too short. | Usually the pre-delay is too short for the phase correction: increase the latency or disable the phase correction. |
| `term.taps` | Taps | Taps: the filter's length in samples; 57 600 taps are 1.2 s at 48 kHz. | Long is fine: the computer's processing power isn't the limit, latency is, and only the pre-delay part adds latency. |
| `term.windowing` | Windowing | Windowing: cutting the ideal filter to its final length, with soft fades at both ends. | Hard cuts would create ripple; even soft ones change the response slightly, which is why max gain is checked afterwards. |
| `term.prediction` | Prediction | Prediction: each position's measurement combined with the designed filters and summed. | Shows what the filters will do before you load them, and is what Verify compares against later. |
| `metric.fit` | Fit | Fit: how closely the predicted average follows the target, as a spread in dB. | ±1.5 dB is a good result; ±3 dB or more means something the correction can't reach (nulls, a band outside the range). |
| `metric.gd-low` | Low-end group delay | Low-end group delay: how late the sub's lowest octave arrives after correction, in ms. | Shows the effect of the LF phase correction; e.g. 33–55 ms without it and −3…+8 ms with it in a test system. |
| `metric.makeup` | Make-up gain | Make-up gain: the gain that restores the loudness the cut-only filters take away. | It's a positive gain, so it's NOT in the filter files: your playback system adds it. Raise it carefully. |
| `term.variant` | Variant | Variant: one complete filter set for one use: DJ, DJ low latency or Live. | Different uses need different trade-offs between timing, pre-ringing and latency. |
| `term.stale` | Out of date | Out of date: the inputs changed since this result was computed; recompute before export. | The shown result no longer matches the current settings. Recompute before exporting. |
| `ctl.y-window` | Y range | Y range: fits the value axis to the curves, or shows a fixed 20, 30 or 50 dB window. | A fixed window keeps the scale the same when you switch variants or speakers, so differences look the same size. |
| `ctl.manual-alignment` | Manual alignment | Manual alignment: you set a driver's delay and polarity; the design skips its scan. | Needed when the usable band around the crossover is too narrow to scan, e.g. with a high tweeter protection limit. |
| `ctl.variant-template` | Template | Template: the starting point for a new variant: DJ, DJ low latency or Live. | Each template sets the timing trade-off: DJ tightest bass (500 ms), DJ low latency (50 ms), Live under 10 ms. |
| `ctl.variant-new` | New variant | New variant: adds a variant from the chosen template and computes it right away. | Variants are cheap: make several and compare them before exporting one. |
| `ctl.variant-duplicate` | Duplicate | Duplicate: copies the selected variant with all its parameter changes. | Change one thing in the copy and compare, without losing the original. |
| `ctl.variant-delete` | Delete variant | Delete variant: removes this variant and its filters from the session. | Exported files you already saved stay where you saved them. |
| `ctl.design-warning` | Design warning | Design warning: a message from the design about this variant, with its fixed code. | The value line names the code; the text says what it means and whether to act. |
| `ctl.show-before` | Measured before | Measured before: also draws the measured averages before correction in the prediction. | Shows what the correction changes; this curve is the measurement as the design uses it (IR window). |
| `ctl.latency-budget` | Latency budget | Latency budget: the largest latency any filter of this variant may have; warns above it. | Live use: about 10 ms (musicians hear the PA). DJ playback can take 500 ms if everything is delayed together. |
| `ctl.reset-default` | Modified from default | Modified from default: this value differs from the template's; click to reset it. | Shows at a glance what you changed in this variant. |
| `metric.runtime` | Runtime | Runtime: how long the last design calculation took in this browser, on this computer. | Measured by einmessen. For information only; it says nothing about the quality of the filters. |

**App**

| Key | Term | Short | Why |
|---|---|---|---|
| `nav.dashboard` | Dashboard | Dashboard: the monitor dock at full size: sound level, spectra, status and positions. | Use it during a soundcheck or a set to watch the levels from a distance. It only shows; it plays nothing. Key 0. |
| `nav.setup` | Setup | Setup: connect the audio devices and mic, describe your speakers, check safety and level. | Step 1 of 5. Do it once per venue; everything later depends on it. Key 1. |
| `nav.measure` | Measure | Measure: record the speakers at several mic positions, one Start per position. | Step 2. Several positions give a correction that works for the whole listening area, not just one spot. Key 2. |
| `nav.analyze` | Analyze | Analyze: look at what was measured, per speaker and position, before designing filters. | Step 3, optional. Check for odd curves (wrong routing, a noisy take) before they end up in the filters. Key 3. |
| `nav.design` | Design | Design: calculate the correction filters, compare variants and see the predicted result. | Step 4. einmessen calculates; you choose the target and the variant. The correction only cuts, never boosts. Key 4. |
| `nav.export` | Export | Export: download the filter files for your playback system, or the whole session. | Step 5. The filters do nothing until your convolver or processor loads them. Key 5. |
| `ctl.guidance` | Guidance | Guidance: Pro shows the compact views; Learning adds explanations everywhere. | Learning only adds text (captions, verdicts, longer tooltips). It never changes a setting, a default or what einmessen does. |
| `ctl.session-menu` | Session | Session: the menu for this session: rename, new, open recent, export, import, delete. | A session holds one venue: devices, speakers, measurements and designs. It's saved in this browser automatically. |
| `ctl.help` | Help | Help: opens the glossary, short guides for typical jobs, and the keyboard shortcuts. | With a tooltip open, press ? to read the long explanation of that term. Key ?. |
| `ctl.new-session` | New venue session | New venue session: starts an empty session for one venue or setup. | One session per venue or rig keeps its devices, speakers, measurements and designs together. Other sessions stay. |
| `ctl.session-name` | Session name | Session name: your name for this session, usually the venue and date. | It appears in the session list and in every export file name, so pick something you'll recognise later. |
| `ctl.continue` | Continue | Continue: reopens the session you worked on last, with everything saved. | Everything was saved in this browser automatically, so a reload or a closed tab loses nothing. |
| `ctl.open-session` | Open session | Open session: opens this saved session from the browser's storage. | Switch between venues or setups; the session you leave stays saved exactly as it is. |
| `ctl.close-session` | Close session | Close session: goes back to the session list; nothing is lost. | Everything is already saved in this browser; you can reopen the session from the list at any time. |
| `ctl.delete-session` | Delete session | Delete session: removes this session, its measurements and designs from this browser. | This can't be undone. Export a session file first if you might ever need it again. |
| `ctl.rename-session` | Rename session | Rename session: changes this session's name; new export file names follow it. | Only the label changes. Measurements, designs and files you already downloaded stay as they are. |
| `term.local-only` | Runs entirely in your browser | Runs entirely in your browser: recordings, settings and filters stay on this computer. | No account and no upload; at most program code is downloaded. Export a session file to keep a copy outside the browser. |
| `ctl.report-issue` | Issue tracker | Issue tracker: einmessen's public list of reported problems, on GitHub; opens a new tab. | Report a bug there: what you did, what happened, and the session file if you're happy to share it. |
| `ctl.collapse-rail` | Collapse left panel | Collapse left panel: hides or shows the list on the left, to give the plots more room. | Only hides it: the positions or variants and your selection stay. Key [ toggles it. |
| `ctl.collapse-inspector` | Collapse inspector | Collapse inspector: hides or shows the settings panel on the right, for more room. | The inspector holds the settings of what's selected; hiding it changes none of them. Key ] toggles it. |
| `ctl.guide` | Guide | Guide: the strip that names the next step on the quickest path to finished filters. | Its button only takes you to the right view; it never starts sound by itself. |
| `ctl.guide-dismiss` | Hide guide | Hide guide: hides the next-step strip until you reload the page; nothing else changes. | Useful once you know the workflow. Checks, blocked buttons and warnings still appear where they belong. |
| `ctl.dismiss` | Dismiss | Dismiss: hides this message; what it reported isn't changed or fixed. | Read it first: hiding a warning doesn't solve its cause, and it can come back while the cause is still there. |
| `ctl.close-dialog` | Close | Close: closes this dialog without doing anything more; Esc does the same. | Closing never starts or confirms anything: everything stays as it was before the dialog opened. |
| `ctl.help-tab` | Help section | Help section: switches between the glossary, the guides and the keyboard shortcuts. | The glossary explains every term in full; the guides walk through typical jobs; Shortcuts lists all keys. |
| `ctl.glossary-search` | Search | Search: filters the glossary to entries whose name, key or text contains what you type. | Type a word you saw in the app, e.g. “coherence” or “LAS”, to find its explanation. |
| `ctl.ready-to-measure` | Ready to measure | Ready to measure: goes to the Measure view; it starts no sound by itself. | Shown when Setup is complete enough to measure. Each position still needs its own Start in Measure. |
| `ctl.setup-jump` | Setup section | Setup section: opens this part of Setup and scrolls to it, nothing more. | Setup is long; these links take you straight to devices, routing, mic, safety or room noise. |
| `status.sample-rate` | Sample rate | Sample rate: how many audio values per second the open device runs at, e.g. 48 kHz. | Reported by the browser. Measuring, designing and playback all use this one rate. Click: Setup. |
| `status.output` | Output device | Output device: the interface einmessen plays to, with outputs opened / outputs offered. | Reported by the browser. In “(3/16)”, 16 is what the device offers, 3 what einmessen opens under the safety profile. Click: Setup. |
| `status.input` | Input device | Input device: the microphone einmessen listens with, as named by the browser. | Reported by the browser. It should be your measurement mic; a laptop or headset mic gives useless results. Click: Setup. |
| `status.cal` | Calibration | Calibration: whether a mic calibration file is loaded for this session, and which. | Set by you. Without it, results above a few kHz may be off by a few dB, and no dB SPL is shown. Click: Setup → Microphone. |
| `status.drift` | Clock drift (last run) | Clock drift (last run): how far the output and mic clocks ran apart, in ppm. | Measured by einmessen in the last run, and corrected. 5–20 ppm is normal; above 100 ppm is unusual (a faulty or unstable clock). |
| `status.dsp` | DSP engine | DSP engine (digital signal processing): the filter calculator running in this browser. | Its state: loading, ready or failed, and whether it came from this computer (works offline) or online. |
| `ctl.status-more` | More status | More status: shows the status items that don't fit in the bar at this window width. | Nothing is hidden for good: widen the window, or open this, to see devices, calibration, drift and storage. |
| `status.engine` | Audio adapter | Audio adapter: which audio path is active: real devices (WebAudio) or a simulated room. | Set when the page opens. In the simulated room nothing reaches your speakers; it's for trying the app and for tests. |
| `status.output-band` | Output band | Output band: whether einmessen is playing now: what, on which outputs, how loud. | Always at the top, in every view, next to STOP. If it says PLAYING, sound is coming out. |
| `nav.step-badge` | Step badge | Step badge: the mark on a step: ✓ done, ! warning, ↻ out of date, ✕ problem, or a count. | Calculated from your session; it shows at a glance which step needs attention. Hover it for details. |

**Export and session**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.wav-float` | WAV 32-bit float | WAV 32-bit float: the filter file format, high-precision audio at the session's rate. | Lossless and never normalised, so the exact gain stays in the file; most convolvers load it. |
| `term.metadata` | Metadata (.json) | Metadata (.json): the file next to the filters with latency, gains, polarity and settings. | Everything needed to use the files correctly, and to know later exactly how they were made. |
| `term.session-file` | Session file | Session file: one .einmessen.zip with all measurements and settings of this session. | Keep it to redesign later or on another computer, without measuring again. The browser copy can be lost. |
| `term.autosave` | Autosave | Autosave: einmessen saves to this browser after every measurement and every change. | A reload or closed tab loses nothing. Clearing browser data deletes it; export a session file to keep it. |
| `term.dsp` | DSP engine | DSP engine (digital signal processing): the Python code that calculates the filters. | No server: your data stays in the browser. It works offline only if it was loaded from this computer. |
| `term.gains-statement` | Gains statement | Gains statement: two lists: what the filter files contain, and what your system must add. | Gains, sums and the sample rate outside the WAV files still shape the result. |
| `term.playback-must-provide` | Playback must provide | Playback must provide: settings your playback system has to apply for the filters to work. | Without them the result won't sound as predicted, e.g. a speaker 6 dB off, or out of time. |
| `term.feed-sum` | Feed sum | Feed sum: a speaker fed by several inputs must get their sum, times the route gains. | If your system averages instead of summing, add +20·log10(n) dB (+6.02 dB for 2 inputs). |
| `term.export-record` | Export record | Export record: when files were exported, and from which state of the design. | Lets einmessen warn you when files you exported are older than the current design. |
| `ctl.import-session` | Import session file | Import session file: opens a .einmessen.zip exported earlier, here or on another computer. | Measurements and designs come back exactly; devices, the safety check and protection limits need confirming again. |
| `ctl.export-session` | Export session file | Export session file: downloads all measurements and settings of this session as one file. | Your safety copy, and the way to move a session to another computer. Ctrl/Cmd+S. |
| `ctl.export-layout` | File layout | File layout: one multichannel WAV per group (e.g. Mains, Sub), or one mono WAV per driver. | Pick what your convolver loads; the filters inside are the same either way. |
| `ctl.sub-feed` | Sub feed | Sub feed: how your system feeds a speaker with several inputs: sum or average. | Filters assume the sum. An average of 2 inputs needs +6.02 dB; a wrong guess is 6 dB off. A required choice. |
| `ctl.export-filters` | Download filters | Download filters: one zip per selected variant: WAV files, meta.json and README.txt. | Load them into your convolver, set what the README lists, then run Verify. |
| `status.saved` | Autosave | Autosave: when einmessen last saved this session to the browser. | Calculated by einmessen. Saving happens after every change; export a session file to keep a copy. |
| `status.storage` | Persistent storage | Persistent storage: whether the browser promised to keep einmessen's data on a full disk. | Reported by the browser. Without it, the browser may clear the data under storage pressure. |
| `status.telemetry` | Diagnostics | Diagnostics: einmessen's diagnostic log couldn't be written; it keeps retrying. | Measuring isn't affected. It only appears when einmessen runs from its test server. |

**Routing**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.input` | Input | Input: one channel of the programme coming into your system, e.g. L, R or C. | Alignment and level are worked out per input, across all the speakers that input feeds. |
| `term.driver` | Driver | Driver: one amplifier output and the speaker (or way) on it, measured and filtered alone. | Every driver gets its own measurement and its own correction filter, within its band. |
| `term.route` | Route | Route: a connection from an input to a driver, with its own gain in dB. | One input can feed several drivers (ways, a sub); one driver can take several inputs (a sub fed by L and R). |
| `term.shared-driver` | Σ | Σ (sum): shared driver, fed by the sum of several inputs, e.g. one sub for L + R. | Gets one delay/polarity, scored over all inputs that feed it; your playback system must sum them. |
| `term.band` | Band | Band: a driver's working range, from its lower band edge to its upper band edge. | Correction and assessment follow the band unless you override them, so nothing is corrected where the driver doesn't play. |
| `term.xo-low` | Lower band edge | Lower band edge: where this driver's range starts: crossover (⇄), protection (⛨) or open. | A crossover hands the range below to another driver; a protection high-pass keeps it out of this one. |
| `term.xo-high` | Upper band edge | Upper band edge: where this driver's range ends: crossover (⇄), protection (⛨) or open. | A crossover hands the range above to another driver, e.g. a sub handing over to the tops. |
| `term.crossover-edge` | Crossover (⇄) | Crossover (⇄): one shared edge: top of the lower driver, bottom of the upper one. | It's one setting used by both drivers, so they can't disagree. Editing it changes both at once. |
| `term.protect-edge` | Protection filter (⛨) | Protection filter (⛨): a driver's own high- or low-pass with no neighbour driver. | It keeps energy out that the driver can't reproduce or shouldn't get, without handing it to another driver. |
| `ctl.xo-phase` | Crossover phase | Crossover phase: zero (linear phase, with pre-delay) or minimum (no pre-delay). | Both add up to a flat level; zero keeps the timing too, at the cost of latency, minimum adds none. |
| `term.ref-driver` | Reference driver | Reference driver: the driver of an input that its other drivers are aligned to in time. | Usually the driver that plays 1 kHz (the top, not the sub); the others are shifted in time to meet it. |
| `term.timing-ref-driver` | Timing reference (⏱) | Timing reference (⏱): a driver played in every run, so all runs share one time axis. | Only needed when more drivers are measured than fit into one run (more than 7). |
| `ctl.route-gain` | Route gain | Route gain: how strongly this input feeds this driver, in dB; usually 0. | Separate from the driver trim (a measurement-time offset); the route gain is part of the routing and the export. |
| `term.driver-group` | Group | Group: drivers with the same group are exported together, as one multichannel WAV file. | Name groups the way your playback system loads filter files, e.g. “Mains” (L + R) and “Sub”. |
| `term.level-group` | Level group | Level group: inputs and drivers linked by routes; they share one common target level. | Linked drivers must meet at the same level, or their sum at the crossover goes wrong. |
| `ctl.template` | Template | Template: fills in drivers, inputs and routes for a common layout; all stays editable. | Faster than building the matrix by hand: stereo, stereo + sub, 2-way + sub and similar. |
| `term.speaker` | Speaker | Speaker: one physical box: full-range, 2-way, 3-way or sub, with its ways. | It matches how you think about the system; underneath, the design works per driver (way). |
| `term.way` | Way | Way: one frequency range of a speaker with its own amplifier output, e.g. low or high. | Each way is a driver with its own band and filter; ways of one box share their crossover. |
| `term.stimulus-protection` | Stimulus limit | Stimulus limit: the lowest frequency einmessen's test noise reaches on this driver. | Keeps bass out of tweeters and small speakers during Identify, level checks and measurements. It's not part of the exported filter. |
| `ctl.protection-hp` | Protection high-pass | Protection high-pass: the lowest frequency this driver may get, from its data sheet. | Test signals to this driver are rolled off steeply below it. Use it for small speakers that must not get deep bass (e.g. 80–120 Hz). |
| `ctl.out-floor` | Protection floor | Protection floor: the lowest frequency einmessen plays on this output, kept from earlier. | A changed routing must not send bass to a tweeter that may still be connected. Lower it only on purpose. |
| `term.valid-band` | Valid band | Valid band: where this driver's measurement has usable signal; dimmed outside it. | Well below the stimulus limit (under about two thirds of it) too little was played to judge or correct. |
| `ctl.identify-heard` | What did you hear? | What did you hear? (after Identify): confirm the speaker, pick another, or report none. | Catches swapped or missing outputs before measuring: a wrong output would give the wrong filter to a speaker. |
| `ctl.check-outputs` | Check all outputs | Check all outputs: steps through every driver; each burst needs its own click. | A quick routing check after setting up or changing cables, before the first measurement. |
| `term.output-name` | Output name | Output name: your name for one device output, e.g. “Amp 1 A”, shown next to its number. | The browser only knows channel numbers; a name makes the routing easier to read and check. |
| `term.device-profile` | Device profile | Device profile: saved output names and setups for one interface (planned, not built yet). | Planned: re-use a venue's setup without typing it again, offered but never applied automatically. |
| `ctl.guide-me` | Guide me | Guide me: builds the routing from a few questions about inputs, speakers and outputs. | Faster than starting from an empty matrix; every answer can be changed afterwards. |
| `ctl.view-speakers-matrix` | Speakers / Matrix | Speakers / Matrix: two views of the same routing: speaker cards or the dense matrix. | Switching only changes the view, never the routing. Use whichever is easier to read for your system. |
| `ctl.speaker-add` | Add speaker | Add speaker: adds a box of this kind with default ways, edges and the next free outputs. | All defaults are examples: check the outputs with Identify and the edges against your speaker's data sheet. |
| `ctl.speaker-name` | Speaker name | Speaker name: your name for this box; its way names follow it while they keep the default. | Clear names (“Top L”, “Sub”) make plots, warnings and export files easy to read. |
| `ctl.speaker-plays` | Plays | Plays: the inputs this speaker plays; more than one input means it gets their sum (Σ). | A sub that plays L and R is fed by their sum; your playback system must add the inputs, not average them. |
| `ctl.speaker-delete` | Delete speaker | Delete speaker: removes the box, its ways and their routes; undo is offered right after. | Takes stay in the session but become invalid, so every position needs measuring again. |
| `ctl.driver-out` | Output | Output: the device output this way is connected to; picking a used output swaps the two. | Outputs the safety profile blocks are marked ⊘; the profile is still enforced on every start. |
| `ctl.stim-confirm` | Confirm stimulus limit | Confirm stimulus limit: the lowest frequency einmessen may play to this tweeter. | Until it's confirmed, Identify and measurements of this tweeter stay disabled. |
| `ctl.edge-edit` | Band edge | Band edge: frequency, order and phase of this edge; shared crossovers change for both. | Changing an edge makes designs out of date; measurements stay valid unless a tweeter's crossover drops a lot. |
| `ctl.edge-protect` | Protection filter | Protection filter: adds or removes this driver's own high- or low-pass, with no neighbour. | Use it when nothing hands over at this edge but the driver still needs a filter, e.g. a small top without a sub. |
| `ctl.input-add` | Add input | Add input: adds a programme channel (e.g. C); then choose which speakers play it. | Needed when your system plays more than L and R, e.g. a centre or a separate monitor feed. |
| `ctl.input-name` | Input name | Input name: your name for this programme channel, e.g. L, R or C. | It's used in the routing, in plots and in the export's README. |
| `ctl.input-remove` | Remove input | Remove input: removes this input and its routes; undo is offered right after. | Speakers that only played this input are left without one and are flagged in the routing check. |
| `ctl.routing-undo` | Undo | Undo: restores the routing exactly as it was before the last change. | Use it right after a mistake: deleting a speaker, a wrong template, or an accidental swap. |
| `ctl.swap-outputs` | Swap outputs | Swap outputs: exchanges two outputs in the routing, so each way plays where it really is. | Offered after Identify when another speaker played. It changes the routing, not your cables. |
| `ctl.heard-answer` | Answer | Answer: tell einmessen which speaker you heard after the Identify burst; plays nothing. | Your answer is what confirms an output; einmessen can't hear which speaker is which. |
| `status.routing` | Routing check | Routing check: problems in the routing; errors block Measure and Design, warnings don't. | Calculated from the routing. The tooltip lists every issue; a click jumps to the first one. |
| `ctl.route-cell` | Route | Route: one matrix cell; click or Space toggles it, a typed number sets its gain in dB. | The matrix shows every input → driver connection; an empty cell means that driver doesn't play that input. |
| `status.runs` | Runs | Runs: how many measurement runs each position needs; one run holds up to 7 drivers. | Calculated from the routing. More than one run per position isn't supported yet. |
| `ctl.pe-max` | Rated power (Pe) | Rated power (Pe): the driver's thermal (continuous) power rating in watts, per data sheet. | Use the thermal rating (Pe, RMS, AES, nominal), not program, music or peak power, which are 2–4× higher. Optional. |
| `ctl.z-min` | Minimum impedance | Minimum impedance: the driver's lowest resistance in ohms (Re, or the sheet's minimum). | Not the nominal 4 or 8 Ω: Re, the voice coil's DC resistance, is usually a bit lower, and the lower value is the safe one. |
| `ctl.chain-gain` | Chain gain | Chain gain (dB): how much your mixer, processor and amplifier raise this output. | Only used with confirmed power data: it lets einmessen work out the test level that keeps the driver within a quarter of its rating. |
| `term.power-limit` | Power limit | Power limit: the highest test level this driver gets, from power rating and chain gain. | Calculated: a quarter of the rated power at the chain gain the chain check reported. It only ever lowers the level. |
| `term.black-box` | Black box | Black box: an output treated as one finished speaker system; what's inside is unknown. | The default (D-065): einmessen corrects what it measures at the listening positions, with cuts only. |

**Live analysis**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.spl` | SPL meter | SPL meter (sound pressure level): how loud it is at the mic, as a weighted level. | ≈ dB SPL from the cal file, dB SPL once checked with a calibrator, else relative dBFS. Indicative, not a class 1/2 meter; safety limits stay in dBFS. |
| `term.db-spl` | dB SPL | dB SPL: decibels of sound pressure level, re 20 µPa (threshold of hearing). | With a weighting letter: dB(A), dB(C), dB(Z). Quiet room ~30 dB(A), loud club ~100 dB(A). |
| `term.spl-estimate` | ≈ dB SPL | ≈ dB SPL: estimated sound pressure level, calculated from the mic's cal file. | Usually within a few dB of the real level. A check with a 94 dB calibrator removes the ≈. |
| `term.weighting` | A / C / Z | A / C / Z: frequency weighting, a filter applied before the level is computed. | A mimics the ear at moderate levels (much less bass and top); C is almost flat and shows bass; Z is unweighted. |
| `term.time-weighting` | Slow / Fast | Slow / Fast: time weighting, the level averaged with a 1 s (Slow) or 125 ms (Fast) memory. | Slow is calmer to read; Fast follows drum hits. The letter S or F in LAS / LAF. |
| `ctl.z-variant` | Z variant | Z variant: IEC (10 Hz–20 kHz, the default) or Z wide, like REW, from about 2 Hz. | IEC Z compares with any standard sound level meter; Z wide matches REW's reading of the same mic. |
| `term.leq` | Leq | Leq: equivalent continuous level, the energy average over a period (or since reset). | Louder moments count by their energy. Venue noise limits are written as Leq over a period, e.g. LAeq,30 min. |
| `term.lcpeak` | LCpeak | LCpeak: Level, C-weighted, peak: the highest instantaneous peak since reset. | No time averaging, so it catches every hit. Hearing-safety rules cap it, e.g. 135 dB(C). |
| `ctl.din-15905` | DIN 15905-5 preset | DIN 15905-5 preset: LAeq over 30 min and LCpeak, the German event sound standard. | Indicative only: measured at the mic's position with a non-certified setup, not a compliance measurement. |
| `term.rta` | RTA | RTA: real-time analyzer, the live spectrum in fractional-octave bands from an FFT. | Each point is a band's level in dBFS (or dB SPL); pink noise reads flat. It's what the mic hears, not a response. |
| `term.resolution-limited` | Resolution-limited | Resolution-limited: a band too narrow for the analyser, merged with neighbours and greyed. | Showing it separately would invent detail that isn't in the data. Typical at very fine smoothing in the deep bass. |
| `term.peak-hold` | Peak hold | Peak hold: keeps each band's highest level since reset, as a thin line above the bars. | Shows the loudest moments of music or noise that the moving bars only flash briefly. |
| `term.programme-input` | Programme input | Programme input: an input carrying the music that feeds the PA, analysed next to the mic. | Lets you compare what goes into the system with what arrives in the room, while music plays. |
| `term.rta-diff` | Mic − programme | Mic − programme: the difference between the mic and the music input, averaged over 10 s. | A rough picture of the room and system response with music instead of test noise. No phase, no coherence. |
| `term.monitor-dock` | Monitor dock | Monitor dock: the SPL meter and live spectrum at the bottom, the same in every view. | Always on while audio is open, so you always see and hear what's going on. Strip or normal size; 0 opens it large. |
| `term.live-lane` | Live lane | Live lane: the dock's upper graph: what the mic hears right now, per frequency band. | In ≈ dB SPL per band with a cal file (dB SPL once checked with a calibrator), otherwise dBFS. Pink noise reads flat; during runs the test signal and room noise are drawn too. |
| `term.context-lane` | Context lane | Context lane: the dock's lower graph: the response the current view is about, in dB. | E.g. target and prediction in Design, the last take in Measure. Its own axis, because it's a different quantity than the spectrum above. |
| `ctl.dock-size` | Dock size | Dock size: switches the dock between strip and normal; the dashboard is its large form. | \ toggles strip/normal, 0 opens the dashboard. It's never fully hidden while audio is open. |
| `term.clip-led` | Clip LED | Clip LED: turns red when the mic input clipped, and stays red until you click it. | A clipped measurement is graded poor and marked. Lower the output level or the mic gain, then measure again. |
| `term.snapshot` | Snapshot | Snapshot (📌): freezes the current spectrum as a named curve to compare with later. | Up to 8 per session, drawn dashed in grey. Use it for before/after: take one, change something, compare. |
| `ctl.spl-unit` | Unit | Unit: the SPL meter's weighting, time and reference, e.g. “dBFS(A) · Slow · relative”. | Click to change the weighting (A/C/Z) or time (Slow/Fast). “≈” means estimated, “relative” means dBFS, not sound pressure. |
| `ctl.spl-verify` | Calibrate | Calibrate: checks the SPL reading with an acoustic calibrator, so ≈ dB SPL becomes dB SPL. | Put a 94 dB or 114 dB calibrator on the mic; nothing plays. Cancel leaves the ≈ as it is; safety limits stay in dBFS. |
| `term.above-room` | Above the room (relative) | Above the room (relative): a speaker's level at the mic compared with the room noise. | Used when the mic has no sensitivity value or its reading isn't checked yet: 30 dB above the room is enough for a clean measurement. |
| `ctl.loudness-target` | Measurement loudness | Measurement loudness: how loud each speaker should get at the mic, in dB SPL; default 75. | einmessen raises the level slowly until this is reached, the speaker is 30 dB above the room, or a safety limit stops it. Louder isn't more accurate. |
| `ctl.spl-slot` | Big figure | Big figure: click to choose the SPL figure shown large: LAS, LAeq or LCpeak. | LAS for the level right now, LAeq for the average that limits use, LCpeak for the loudest hits. |
| `ctl.spl-reset` | Reset Leq and peak | Reset Leq and peak: starts the average (Leq) and the highest peak (LCpeak) over from now. | Do it at the start of a soundcheck or a set to measure just that part. Undo for 10 s. |
| `metric.live-delay` | Delay (live) | Delay (live): when the test signal arrives at the mic, from the averaged live response. | Measured by einmessen. It includes the whole chain's delay, so read it as a change or a difference. |
| `metric.live-frames` | Frames | Frames: how many 1.4 s noise periods are in the live average so far. | Counted by einmessen after the ramp-up and one settling period. More frames give a steadier curve. |
| `ctl.live-monitor` | Live monitor | Live monitor: watches a show: what goes to the PA, what the mic hears, how good it is. | einmessen plays nothing in this mode; it only listens. It needs a copy of the signal going to your PA as an input. |
| `metric.live-quality` | Live quality | Live quality: how close the PA sounds at the mic to what the design predicted. | Calculated from the live comparison: Good within ±3 dB, Off 3–6 dB, Far off above 6 dB; the worst band is named. |

**Workflow**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.take` | Take | Take: one measurement of a position; the newest good take is used, older ones are kept. | Re-measure a noisy position without losing the old data; compare or go back at any time. |
| `term.unverified-take` | Unverified take | Unverified take: one of its checks couldn't be completed; it's still used in designs. | Measuring that position again, ideally in a quieter moment, would confirm it. The design notes which takes are unverified. |
| `warn.few-positions` | Few positions | Few positions: fewer than 3 measurement positions for a driver; the correction may misfit. | With one or two points the correction may follow interference that only exists at those points. |
| `warn.positions-recommended` | 5–7 positions recommended | 5–7 positions recommended: 3–4 positions work; 5–7 represent the listening area better. | More positions average out seat-to-seat differences, especially in the bass, where they're largest. |
| `term.verify` | Verify measurement | Verify measurement: measures through your playback system with the filters loaded. | It checks the prediction against reality. Never used for the design itself. |
| `term.pin-take` | Pin take | Pin take: keeps this take's raw recording for later re-analysis, even once superseded. | Raw data is only needed to re-analyse with a newer engine; unpinned old takes keep their results only. |
| `term.reference` | Reference (pinned) | Reference (pinned): a frozen result of a variant, kept on screen for comparison (planned). | Planned for Design. Until then, compare with a second variant (Shift-click), drawn dashed. |
| `term.invalid` | Invalid | Invalid: can't be used as it is, e.g. sample rate changed or driver removed. | It's left out until fixed; the badge says what's wrong and how to fix it. |
| `term.learning-mode` | Learning mode | Learning mode: adds explanations, plot captions and verdicts; changes nothing else. | Turn it off (Pro) to keep the views dense; the explanations stay one ? away. |
| `ctl.reload` | Reload | Reload: reloads the page, for example after changing the site's permissions. | Your session is saved, so nothing is lost; audio and the safety check need to be set up again. |
| `metric.verify-diff` | Verified vs predicted | Verified vs predicted: the difference between the verify measurement and the prediction. | Calculated in 1/3-octave bands after level alignment. Within about ±1.5 dB, the filters work as designed. |

**Preview**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.preview` | Preview | Preview: plays pink noise through the designed filters, to hear the correction. | Planned, not in this version yet: an audition test before exporting, with pink noise only. |
| `term.offline-render` | Offline render | Offline render: the filters are applied first; only the finished, checked sound plays. | Planned with Preview. The safety checks would inspect exactly what will play. |
| `metric.preview-latency` | Preview latency | Preview latency: delay from input to speaker per driver: filter plus browser latency. | Planned with Preview. Filter latency plus the browser's; long filters take longer to render. |
| `term.convolution` | Convolution | Convolution: how a filter is applied: each output sample is a weighted sum of inputs. | That's what every convolver does with the exported filter files. |

**Units and basics**

| Key | Term | Short | Why |
|---|---|---|---|
| `term.db` | dB | dB (decibel): a ratio on a log scale; +6 dB ≈ double amplitude, +10 dB ≈ twice as loud. | Hearing works in ratios, so levels and differences are given in dB. |
| `term.db-rel` | dB (relative) | dB (relative): decibels against an arbitrary reference; only differences matter. | Without SPL calibration all levels are relative: compare curves, don't read them as loudness. |
| `term.octave` | oct | oct: octave, a doubling of frequency (100 → 200 Hz). 1/3 oct is a third of that step. | Hearing and rooms behave per octave, so bands and smoothing are given in fractions of an octave. |
| `term.log-axis` | Log frequency axis | Log frequency axis: every octave takes the same width; 20 Hz–20 kHz spans 10 octaves. | On a linear axis the whole bass would be squeezed into a sliver at the left. |
| `term.ppm` | ppm | ppm: parts per million. 10 ppm = 10 µs per second = 0.6 ms per minute. | Used for clock drift between output and mic: 5–20 ppm is normal, > 100 ppm suspicious. |
| `term.sample` | smp | smp: samples, single audio values. At 48 kHz one sample is 20.8 µs. | Timing errors and delays are often given in samples. |
| `term.slm-figure` | L·· (SPL figures) | L·· (SPL figures): sound level names: L + weighting (A/C/Z) + time (S/F, eq, peak). | Each figure's tooltip spells out its own letters. |
| `term.level-unit` | dBFS(A), dB(C), … | dBFS(A), dB(C), …: dBFS = re digital full scale, dB = re 20 µPa; letter = weighting. | dBFS values are negative (0 = maximum); dB SPL values are positive (30 quiet, 100 loud). |
| `term.rms` | RMS | RMS: root mean square, the effective level: the square root of the average power. | The level you hear as loudness; peaks are higher. Pink noise peaks about 12–14 dB above RMS. |
| `term.peak` | peak | peak: the highest sample level in the last moment (≈ 1 s hold on meters). | Must stay well below 0 dBFS: the mic's peaks should stay below about −10 dBFS; einmessen stops at −6. |
| `term.lr-order` | LR4 / LR8 | LR4 / LR8: Linkwitz-Riley crossover filter, 4th / 8th order = 24 / 48 dB per octave. | Higher order = steeper. LR filters sum flat when both sides cross at the same frequency. |
| `term.hp-lp` | HP / LP | HP / LP: high-pass (keeps highs, cuts lows) / low-pass (keeps lows, cuts highs). | A sub gets an LP at its crossover and an HP at its lowest useful frequency. |
| `term.oct-fraction` | 1/3 oct, 1/6, Var | 1/3 oct, 1/6, Var: smoothing bands 1/n octave wide; Var = fine bass, broad treble. | Smaller fractions show more detail; 1/3 octave is the classic analyser resolution. |
| `term.tau` | τ | τ (tau): time constant of an exponential average, e.g. τ = 4 periods ≈ 5.5 s. | Larger τ = steadier but slower to react. |
| `term.hz` | Hz / kHz | Hz / kHz: hertz, cycles per second; kHz: kilohertz, 1000 Hz; the pitch of a sound. | Low numbers are bass (20–200 Hz), high numbers treble (2–20 kHz). |
| `term.ms` | ms / s | ms / s: milliseconds, thousandths of a second; s: seconds. | Sound travels about 34 cm in 1 ms, so 1 ms between two speakers is like 34 cm of distance. |
| `term.re-ref` | re L | re L: relative to L, the difference to the reference driver L. | +0.6 ms re L = arrives 0.6 ms later than L; negative = earlier. |
| `term.db-per-oct` | dB/oct | dB/oct: decibels per octave, how steeply a curve or filter slope falls. | −1 dB/oct is a gentle tilt; 24 dB/oct is a steep crossover slope. |
| `term.sigma` | ±σ | ±σ (sigma): standard deviation, the typical spread of values around the average. | Narrow band = positions agree; wide band = they differ a lot. |
| `term.pink-noise` | Pink noise | Pink noise: a hiss with equal energy per octave; it reads flat on an analyser. | The standard test signal for sound systems; einmessen measures with it. |
| `term.polarity` | Polarity | Polarity: whether a speaker's signal is the right way up (+) or inverted (−). | Inverting a sub can fix cancellation at the crossover; the alignment scan tries both. |

Every displayed metric not in this table still needs a tooltip (short line + value line). The worker-ui adds the key, and the
UX Specialist reviews the text at PR time.


### 3.4 Learn level (explanations for newcomers)

Format: one row per glossary key (3 columns: key, learn text, related keys), plain language, at most 900 characters. **Depth
(D-054, owner-approved reference: `term.weighting`):** spell it out → what it measures → how to read the number (direction,
typical values, good/bad) → pitfalls → how it relates to its siblings. The pro tooltip is the short + why lines; the learn text
is the full explanation. Learning mode shows its first two sentences inline in the tooltip, then `? Explain` for the rest;
the help panel shows all of it. Rules: say what it means in practice, give good/bad values where they exist, say what to do. Use other terms only
if they're glossary terms themselves (listed under *Related*, rendered as links in the help panel). No jargon the glossary
doesn't explain. Coverage: required for every key in the groups *Safety and level*, *Measurement method* (core terms),
*Analysis*, *Design*, *Routing* and *Live analysis*; recommended for the rest. The unit test (§3.7) checks the required set.

| Key | Learn | Related |
|---|---|---|
| `term.dbfs-rms` | dBFS RMS = decibels relative to digital Full Scale, Root-Mean-Square. 0 dBFS is the digital maximum, so values are negative; RMS is the average power, which tracks loudness. Pink noise at −30 dBFS RMS has peaks around −18 dBFS (about 12 dB higher). It's the unit of the test-signal level and of the safety cap (strict: −20 dBFS RMS; above −35 each start needs a fresh chain check): how loud it gets in the room depends entirely on your amplifiers and speakers, which is why einmessen starts low and checks with the level ladder. Not to be confused with dBFS peak (the highest sample) or with dB SPL (sound pressure in the room). | `term.hard-cap`, `term.rms`, `term.peak` |
| `term.hard-cap` | einmessen's output goes into an amplifier chain that is usually far more powerful than a measurement needs. The hard cap is a fixed ceiling, set by the safety profile (strict: −20 dBFS RMS per channel), that no slider, typed number or stored session can exceed; the safety layer checks the actual signal, not just the setting. There are two zones: up to −35 dBFS nothing extra is needed; above −35 every start needs a fresh chain check (“I have just checked the amplifier chain”). If the measurement is too quiet, raise the test level up to the cap first; only if that isn't enough, turn the amplifiers up a little. The mic limits stay the binding acoustic limit. The cap is not editable in the app. | `term.dbfs-rms`, `term.profile-limit`, `ctl.level` |
| `ctl.level` | This is the digital level of the pink test noise einmessen sends to each output. How loud that is in the room depends on your amplifiers and speakers, which einmessen can't know; that's why it starts quiet and the level ladder checks the real response first. Too low and room noise spoils the measurement (low SNR); too high is unpleasant and can stress speakers. Watch the mic meter: about 25 dB or more above the room noise is enough. Changes ramp smoothly; during a measurement the level is locked. | `term.dbfs-rms`, `term.hard-cap`, `term.level-ladder` |
| `term.chain-gain` | Everything between einmessen and the speakers adds or removes gain: DAW faders, mixer channels, processor gains, amplifier knobs. That total is the chain gain. einmessen can't measure it, but the measurement includes it. If you change it between positions, the measurements no longer compare; if you change the balance between mains and sub afterwards, the filters won't fit. Keep it constant during a session. For drivers with power data you can enter it per output, so einmessen can limit their power. | `term.direct-output`, `term.level-ladder`, `ctl.chain-gain` |
| `ctl.identify` | Identify checks the routing by ear: einmessen plays a short burst on one output only. If the expected speaker plays, confirm it; if another one does, einmessen offers to swap the outputs; if nothing plays, check the amp, cables and mute. Tweeters and mids only get noise above their stimulus limit, so they sound thin, which is normal. Do it for every output once before the first measurement. | `ctl.identify-heard`, `ctl.check-outputs`, `term.stimulus-protection` |
| `term.room-noise` | Air conditioning, traffic, people and equipment fans all make noise, mostly in the bass. Recording 10 s of silence tells einmessen how loud that is, per 1/3-octave band. The meter then shows how far your test signal is above it, and the dashboard's mic − programme view uses it to hide noisy bands. Record it once the room is quiet (music off); it's shown with its age and should be redone after 30 minutes or when the room changes. | `term.snr`, `ctl.mic-meter` |
| `term.clipping` | A digital input can't represent anything louder than 0 dBFS; louder sound gets its tops cut off, which adds distortion across all frequencies. A peak at −1 dBFS or above is close to clipping and grades the take poor; at full scale (about −0.1 dBFS) it's also marked as clipped. Either way the take is kept, and you decide whether to use it. The clip light in the dock stays red until you click it, so you notice even short clips. | `term.peak`, `term.clip-led`, `term.dbfs-rms` |
| `term.cal-file` | No measurement mic is perfectly flat; its calibration file (a text file, REW/miniDSP format) lists its deviation at each frequency, often a few dB in the top octave. einmessen applies it to every measurement and spectrum. The file also contains the Sens Factor used for the dB SPL estimate. Use the file for your mic's serial number, and the version for the orientation you use (0° or 90°). | `term.orientation`, `term.sensitivity`, `term.uncalibrated` |
| `term.orientation` | A measurement mic hears the treble differently depending on where the sound comes from. Manufacturers therefore provide one cal file per orientation (often “0°” and “90°” in the file name). Point the mic as the file assumes: 0° aims it at the speakers, 90° points it up so sound from all around is treated alike. Keep it the same at every position. | `term.cal-file` |
| `term.multi-noise` | Multi-noise means several noise signals at once. Every speaker gets its own pink noise, and every few seconds the signs of the signals flip in a fixed pattern (the Hadamard pattern). Adding the recorded pieces back with the right signs cancels all speakers except one, exactly, so each speaker's own response comes out. It's as clean as measuring them one by one, because each speaker plays the whole time at full level, but it takes a third of the time and all speakers share one recording, which makes their timing against each other exact. Up to 3 speakers fit a 4-step pattern (≈ 11 s per block); 4–7 speakers need an 8-step pattern. It doesn't help if the room changes during the run (people walking, the mic moving): that shows up as low SNR. | `term.hadamard`, `term.periodic-noise`, `term.block`, `term.timing-reference` |
| `term.hadamard` | A Hadamard pattern is a table of + and − signs, one row per speaker, in which every two rows agree in exactly half the positions. einmessen flips each speaker's noise according to its row from segment to segment. To get speaker 2's response, it adds the recorded segments with row 2's signs: speaker 2 adds up every time, while every other speaker appears equally often with + and −, so it cancels to exactly zero. One row (all +) is deliberately unused, because even-order distortion of every speaker collects there; leaving it out keeps one speaker's distortion out of another's result. Hence 4 segments for up to 3 speakers and 8 segments for 4–7. The separation is exact as long as the room stays the same during a block. | `term.multi-noise`, `term.segment`, `term.separation` |
| `term.block` | A block is the smallest piece of a run that contains a full, separable result for every speaker. einmessen measures several blocks (3 by default, about 33 s) for two reasons. Averaging: random room noise averages down, about 3 dB better SNR per doubling. Checking: the difference between the blocks is exactly the measurement noise, which is how einmessen knows the SNR per frequency without guessing. With only 1 block there is nothing to compare, so the SNR comes from the room noise alone and the clock-slip check can't run (the take is 'unverified'). More blocks help in noisy rooms; 5 is a good choice when the bass is hard to get above the noise. | `term.snr`, `term.segment`, `term.convergence` |
| `term.drift` | The sound card and a USB microphone each have their own quartz clock, and no two run at exactly the same speed. ppm = parts per million: 8 ppm means one is 8 samples per million faster, about 0.4 samples per second at 48 kHz. Over a 33 s measurement that adds up to a growing timing shift, which smears the high frequencies and spoils the separation between speakers. einmessen measures the drift from the recording itself (how the arrival time creeps from block to block), fits a straight line, and resamples the recording to undo it. Typical: 5–11 ppm; einmessen handles up to ±100 ppm. A drift that isn't a straight line (a sudden jump) is a clock slip, and the take is rejected or marked unverified. | `term.drift-correction`, `term.residual-drift`, `term.clock-discontinuity`, `term.ppm` |
| `term.arrival` | einmessen finds the arrival as the main peak of each speaker's impulse response, interpolated to a small fraction of a sample. The absolute number is the whole chain: browser buffers, the audio interface, any processing in a DAW (including the pre-delay of loaded filters), the amplifier, and the sound's travel time through the air (about 2.9 ms per metre). That's why it can be tens or hundreds of milliseconds and still be fine. What matters is the difference between speakers in the same run (relative delay). If two peaks are almost equally strong, for example the direct sound and a reflection from a desk, einmessen warns 'arrival ambiguous'. | `term.relative-delay`, `term.timing-reference`, `term.ir` |
| `term.relative-delay` | Because all speakers of a run are in the same recording, their arrival times can be compared exactly: about ±0.01 ms, a fraction of a sample. Sound travels about 34 cm per millisecond, so 0.1 ms is about 3.4 cm of path difference. Typical: the two mains within a few tenths of a millisecond of each other if the mic is centred; a sub often arrives a little later because of its own filter delay. The design uses the full phase response, not this one number, to align the sub, so the value is mostly a check. Between runs it's only comparable if the mic stayed exactly in place: a few centimetres already shift it by about 0.1 ms. | `term.arrival`, `term.sub-align`, `term.timing-reference`, `term.ms` |
| `term.lag-spread` | Within one run the arrival time of each speaker should be the same in every block once the clock drift is corrected. The lag spread is the largest minus the smallest of those times. Mains usually stay within about 0.1–0.2 samples; a sub's broad, low peak is harder to pin down, so up to 2 samples is normal there. A larger spread means something moved during the run: the mic (a few millimetres is already visible), a person close to the mic, or a timing irregularity in the chain. At 10 kHz one sample of timing difference is 75° of phase, so a large spread costs high-frequency accuracy. | `term.arrival`, `term.drift`, `term.unsettled` |
| `term.tf` | TF = transfer function: what the speaker, the room and the chain do to a signal on its way to the mic, frequency by frequency. It has a magnitude (how loud each frequency arrives, in dB, relative to what was sent) and a phase (when it arrives in its cycle). Because einmessen knows the test signal exactly, it can compute the TF and not just the spectrum the mic hears (that's the RTA). The design corrects the magnitude (cut only) and, optionally, the low-end phase. | `term.magnitude`, `term.phase`, `term.rta` |
| `term.magnitude` | The magnitude curve is the part of the transfer function most people mean by “frequency response”. For each frequency it says how much louder or quieter it arrives than it was sent, in dB. The absolute level depends on the amplifier gain; what matters is the shape. Peaks of +5 to +10 dB in the bass are usually room modes (the correction can cut them); narrow deep dips are cancellations at that spot (no filter can fill them). Above ~1 kHz the curve gets rougher with every reflection; that's why it's smoothed. Phase is the other half of the same measurement. | `term.tf`, `term.phase`, `term.smoothing`, `term.db` |
| `term.phase` | Phase tells you when, within one oscillation, a frequency arrives: 0° on time, 180° half a cycle late (opposite). einmessen removes the plain travel delay so the curve stays readable. On its own it says little; it matters where two drivers play the same frequency, around the crossover: if their phases differ by 180° they cancel, if they match they add. The jumps from +180° to −180° are only wrap-around, not real steps. A steady slope means a remaining delay (see group delay). | `term.group-delay`, `term.phase-unwrapped`, `term.crossover` |
| `term.group-delay` | GD = group delay: how late each frequency arrives, in ms, computed from how fast the phase changes with frequency (−dφ/dω). A flat curve means all frequencies arrive together; that's what makes bass sound tight. Typical: around 0 above a few hundred Hz, rising to tens of ms in the low bass where the sub's roll-off delays it (e.g. 70 ms at 32 Hz). LF phase correction pulls that down at the cost of latency. Spikes at single frequencies are room modes and nulls, not filter problems. Hidden where SNR < 15 dB, because noise makes it meaningless. | `term.phase`, `term.lf-phase`, `term.ms` |
| `term.ir` | IR = impulse response: how the system answers a single, infinitely short click, plotted over time. t = 0 is the shared timing reference of the run, so the arrival of each driver shows where it really is in time. The first big peak is the direct sound (its sign shows polarity), the following wiggles are reflections and the room's decay. The IR and the transfer function are two views of the same thing: IR in time, TF in frequency. For reflections and decay over a wide dB range, use the ETC view. | `term.etc`, `term.tf`, `term.arrival` |
| `term.etc` | ETC = energy–time curve: the energy envelope of the impulse response, in dB over time. It shows what a linear IR plot hides: the direct sound as the first big peak, then reflections as smaller peaks (their time × 34 cm/ms = extra path length), then the room's decay sloping down into the noise floor. A steeper slope = shorter reverberation; a lower floor = cleaner measurement (−60 dB and below is good). Use IR to see polarity and exact arrival, ETC to see reflections and decay. | `term.ir`, `term.noise-floor`, `term.db` |
| `term.snr` | SNR = signal-to-noise ratio: how far the measured signal is above the noise, per frequency, in dB. einmessen estimates the noise from how much the blocks of a run differ from each other. Higher is better: ≥ 30 dB is solid, 20–30 dB usable, below 20 dB the curve is noisy, below 10 dB it's unreliable (drawn faded). The bass usually has the lowest SNR because room noise lives there. More blocks add about 3 dB per doubling; more level adds dB for dB. On an average it's the noise of the average, not how different the positions are (that's the spread band). | `term.q10`, `term.coherence`, `ctl.spread-band`, `term.db` |
| `term.q10` | Q10 = quality figure: the 10th-percentile SNR across 1/12-octave bands in the driver's correction band, i.e. the level that 90 % of the band exceeds. Higher is better: ≥ 30 dB good, 20–30 usable, < 20 poor. Using the weakest tenth instead of the average means one noisy region (typically the deep bass) can't hide behind a clean midrange. It rises about 3 dB from block 1 to 2 and 1.8 dB from 2 to 3 if the noise is steady. Compare Q10 between drivers and takes, not with SNR curves of other tools. | `term.snr`, `term.convergence`, `term.oct-fraction` |
| `term.coherence` | γ² (gamma squared, coherence) = how trustworthy each frequency of a measurement is, on a 0–1 scale: 1 = perfectly clean, 0 = pure noise. In einmessen it's derived from the SNR of one measuring block (~11 s): γ² = SNR/(1+SNR). ≥ 0.9 is solid, below 0.5 unreliable. It's the same information as SNR on the scale Smaart users know; for the design einmessen uses SNR. Not comparable with the live TF's coherence, which uses 1.4 s frames. | `term.snr`, `term.live-coherence` |
| `term.spatial-average` | Every mic position hears its own pattern of reflections and cancellations. Averaging the power (the squared magnitude) of several positions keeps what they share (the speaker and the room's broad behaviour) and washes out what's specific to one spot. That's the curve a correction can fix for everyone in the area. Phase isn't averaged, because it differs too much between positions. How different the positions were is shown by the spread band (±σ). | `ctl.spread-band`, `term.position-spread`, `term.weighted-average` |
| `term.mlp` | MLP = main listening position: where the listener's or engineer's head is, marked ★. It's measured first, and the head cluster (◎) is placed around it. If “Bass from head cluster” is on, the bass correction is based on the MLP and its cluster, because a few centimetres can change the bass a lot. | `term.cluster`, `term.weighted-average` |
| `term.smoothing` | Raw measurements have thousands of points and wiggle a lot above a few hundred Hz. Smoothing replaces each point by the average over a band around it, 1/n of an octave wide: 1/3 octave shows the broad tonal balance, 1/24 octave the fine detail. Too coarse hides real room modes in the bass; too fine shows position-specific detail that isn't worth correcting. “Var” uses fine smoothing in the bass and coarse smoothing up high, which is what the design uses. | `term.var-smoothing`, `term.oct-fraction` |
| `term.room-mode` | Sound reflects between parallel surfaces; where a wavelength fits the room's dimensions it builds up and resonates. That gives a narrow peak at a fixed frequency (typically 30–150 Hz) and a boom that decays slowly. Room modes are minimum-phase, so a cut fixes both the level and the ringing; that's what the correction does best. Their pattern changes with position, which is why the bass is measured at several points. | `term.null`, `term.schroeder` |
| `term.null` | When a reflection arrives half a cycle late, it cancels the direct sound at that frequency and that spot: a deep, narrow dip, often 10–20 dB. It moves when you move the mic. Boosting doesn't help, because the reflection gets louder too and still cancels. That's one reason einmessen only cuts. Nulls also make a position look worse than the area; the spatial average reduces their influence. | `term.room-mode`, `term.cut-only` |
| `term.target` | The target is the shape einmessen tries to reach by cutting. It isn't flat, on purpose. In a room, a speaker that measures flat sounds bright, because the room adds reflected treble differently from a concert or a studio. Research on listener preference (Harman, Olive and colleagues) found a gentle downward slope with a bass lift sounds most natural. The default: −1 dB per octave above 200 Hz, and +5 dB of bass below 40 Hz, fading to 0 dB at 120 Hz. Raise the bass shelf if you listen quietly (the ear hears less bass at low volume), lower it if the room booms. Since einmessen only cuts, the target is reached by turning the rest down, never by boosting. | `term.tilt`, `term.bass-shelf`, `term.target-level`, `term.cut-only` |
| `term.target-level` | The target shape says how the response should look; the level says where it sits. einmessen compares the measured response with the shape over each speaker's assessment band and picks a level that only 10 % of the points fall below. Everything above gets cut down onto the target, everything below stays as it is. So a low level means more of the response gets flattened, at the cost of a quieter result (made up later by the make-up gain). Narrow dips are excluded, otherwise one deep room null would pull the whole target down. All speakers that play together share the lowest of their levels, so the sub and the mains meet at the same level where they hand over. | `term.dips-excluded`, `term.assessment-band`, `term.target`, `metric.makeup` |
| `term.correction-range` | Correction only makes sense where the speaker produces sound and the measurement can be trusted. Below a speaker's working range there's nothing to fix (it doesn't play there); trying would only waste power. Above about 12 kHz a measurement mic's reading depends on its angle and the exact position by several dB, so correcting there would chase measurement artefacts. The range extends a little past each crossover, so the handover region is corrected too. Outside the range the correction isn't switched off but held at its edge value, so no artificial step appears. | `term.held`, `term.assessment-band`, `term.cut-only` |
| `term.cut-only` | einmessen corrects only by turning things down. That's a deliberate choice: boosting a frequency needs more amplifier power and, in the bass, more cone movement, right where the speaker is often already near its limits. Boosting into a room null does almost nothing, because the cancelling sound gets louder too. And boosts add energy that keeps ringing. A cut at a room mode, by contrast, removes the excess and shortens its boom. The price: the whole result is quieter, which the make-up gain in your playback system restores. The rule is checked again after the filter is finished (windowing can add tiny ripples); if needed, all filters are lowered together slightly (cut-only trim). | `metric.max-gain`, `metric.cut-only-trim`, `term.null`, `metric.makeup` |
| `metric.max-gain` | After the filter is cut to its final length, einmessen checks its exact response at every frequency from 0 Hz to half the sample rate, including between the usual analysis points. A value like −0.15 dB means the filter attenuates everywhere. If windowing had pushed it above 0 dB anywhere, einmessen lowers all filters together just enough (cut-only trim) so this stays true. | `term.cut-only`, `metric.cut-only-trim`, `term.windowing`, `term.db` |
| `term.min-phase` | Every filter shapes both level and timing. For a given level curve there's exactly one version with the shortest possible delay; that's the minimum-phase one. It responds immediately, with no sound before the main impulse. Natural resonances, like a room mode or a speaker's low-frequency roll-off, behave the same way, which is why a minimum-phase cut at a mode removes not only the peak but also the ringing. einmessen's corrections are always minimum phase. The 'live' preset makes everything minimum phase, including the crossover, for the lowest latency (a few ms). The price: a minimum-phase crossover rotates the phase around the crossover frequency, which adds a few milliseconds of bass delay. | `term.linear-phase`, `term.zero-phase`, `metric.pre-ringing`, `term.room-mode` |
| `term.linear-phase` | A linear-phase filter shifts every frequency by exactly the same time, so the waveform's shape is preserved, only later. To do that, the filter must start before its main impulse: some energy comes early (pre-ringing), and the whole output is delayed by that lead time (the pre-delay, which is the latency). einmessen uses linear phase for the crossover in the DJ presets: highs and lows then add up with no phase turn, and kick drums stay tight. The pre-ringing of a 200 Hz crossover lasts a few milliseconds and is well below audibility. For live use, where latency matters more, the 'live' preset uses minimum phase instead. | `term.min-phase`, `term.zero-phase`, `term.pre-delay`, `metric.pre-ringing` |
| `term.crossover` | XO = crossover: the frequency where one driver hands over to the next, e.g. sub to mains at 100 Hz, or woofer to tweeter at 1.6 kHz. Each side gets a filter (low-pass below, high-pass above); with Linkwitz-Riley filters (LR4 = 24 dB/oct) the two halves add up flat if both cross at the same frequency and are time-aligned. Too high and the lower driver plays where it's weak or beaming; too low and the upper driver strains. In einmessen a crossover (⇄) is shared by both drivers, so they can't disagree. | `term.lr-order`, `term.hp-lp`, `term.crossover-edge` |
| `term.sub-align` | Sub and mains overlap around the crossover; there they must arrive in step to add up instead of cancelling. einmessen tries every delay from −10 to +20 ms in single-sample steps, and both polarities (normal and inverted), and keeps the combination with the least summation loss averaged over all positions and both mains. That compromise works across the listening area; one seat's optimum might cancel at another. The result is baked into the sub filter. Inverted polarity is common and not a fault: it often just compensates the phase of the crossover and the sub's roll-off. In the 'live' preset the range is ±8 ms, so the latency stays low. | `metric.summation-loss`, `term.crossover`, `term.relative-delay` |
| `term.lf-phase` | A sub's steep low-end roll-off (often an amplifier's protection filter around 25–30 Hz) delays the lowest notes by tens of milliseconds: at 32 Hz around 70 ms. Kick drums then sound soft, because their deepest part arrives late. The phase correction is a filter that changes only timing, not level, and undoes that delay. Removing a delay means sending the bass earlier, which only works with a long pre-delay and some energy before the main impulse (pre-ringing). It's applied equally to all speakers so the alignment stays intact. einmessen only enables it when its model of the roll-off has been checked against the measurement; for unknown speakers it's off by default. | `term.rolloff-model`, `term.group-delay`, `metric.pre-ringing`, `metric.gd-low` |
| `metric.pre-ringing` | Most sounds start with an attack. A filter that sends energy before that moment can, in principle, smear the attack or be heard as a faint pre-echo. In practice it depends on level and frequency: crossover pre-ringing at 200 Hz lasts a few ms at very low level and is inaudible; the LF phase correction spreads deep bass up to 150 ms ahead, but at −15 to −20 dB below the bass energy and below 40 Hz, where the ear is very insensitive to timing. In listening tests on a test system the DJ variant sounded clearly tighter, with no audible pre-echo. The 'live' variant has none at all. Below 2 ms shows as 'none', the metric's resolution. | `metric.pre-energy-5`, `metric.pre-energy-30`, `metric.pre-onset`, `term.linear-phase` |
| `metric.latency` | The latency is the filter's own delay. A singer or musician hearing the PA through these filters starts to notice delays above roughly 10–20 ms as a slap-back, so the live preset stays under 10 ms. For playback from a DJ setup or a player, a delay of half a second doesn't matter, as long as everything (video, other speakers) is delayed by the same amount. Your playback system's own latency (buffers, interface) comes on top; einmessen doesn't know it. Filters of one set can differ slightly, because the alignment delay sits in some of them. | `term.pre-delay`, `term.variant` |
| `metric.fit` | The fit summarises how well the design reaches its goal across the listening area. Cut-only can't fill dips, so these are left out of the figure; what remains is how evenly the rest meets the target. Typical good results: ±1–1.5 dB from about 35 Hz to 12 kHz. A poor fit in one region usually has a clear cause visible in the plot: a dip at all positions (a cancellation the room creates), or a range outside the correction range. | `term.prediction`, `term.target`, `term.null`, `term.db` |
| `term.prediction` | Because einmessen has measured each speaker at each position, it can calculate exactly what the room will sound like with the filters: it applies each filter to its speaker's measurement and adds the speakers that play the same signal (for example L and the sub). The result per position and the average over positions are shown against the target. It's a calculation, not a new measurement, so it assumes the room and the mic positions stay as they were; to check reality, use Verify mode. | `metric.fit`, `metric.summation-loss`, `term.verify` |
| `term.variant` | All variants correct the same room in the same way; they differ in how they handle time. DJ: linear-phase crossover plus deep-bass phase correction; the tightest kick and bass, but 500 ms of latency and some deep-bass pre-ringing. DJ low latency: linear-phase crossover only; 50 ms latency, almost no pre-ringing. Live: everything minimum phase, under 10 ms, no pre-ringing at all; for a singer or musician hearing the PA, at the cost of a few milliseconds more bass delay. Pick by use, and switch variants for different events. | `metric.latency`, `metric.pre-ringing`, `term.min-phase`, `term.linear-phase` |
| `term.stale` | A design is calculated from a fixed set of measurements and parameters. If you re-measure a position, include or exclude one, change a parameter or load another calibration file, the existing result describes the old situation. einmessen marks it out of date instead of silently mixing old and new. Recompute, then compare with the previous variant if you want to see what changed. | `term.variant` |
| `ctl.trim` | The trim is a per-channel offset applied on top of the output level, only downwards, so the cap always holds. Typical use: a sub that reads 10 dB louder at the mic than the mains during the ladder; trim it by −6 to −10 dB. Raising a trim makes the level ladder out of date, because the expected levels change; lowering one keeps it valid. Trims don't change the result: einmessen divides out exactly what each channel played, so a different trim at another position is fine; only a trim set too low costs signal-to-noise there. | `ctl.level`, `ctl.effective-level`, `term.ladder-stale`, `term.db` |
| `term.fade` | Switching a signal on or off instantly creates a click, a burst of energy that tweeters don't like. einmessen fades every start and stop over 50 ms, including STOP. On top of that, each playback begins with a slow rise from −50 dBFS (the ramp), so nothing jumps to full level. Both are fixed safety behaviours; you can't turn them off. | `ctl.stop`, `term.ramp`, `term.ms` |
| `ctl.stop` | The emergency stop. It's always in the top-left corner, above every dialog or panel, and it works in every state. Esc is the keyboard shortcut and works everywhere; Space also stops while sound is playing. Stopping is always safe: a measurement that was stopped is simply discarded, nothing else changes. If you're ever unsure what's playing, press STOP first and look second. | `term.fade`, `term.watchdog-trip`, `term.ms` |
| `term.direct-output` | einmessen sends its test signal to the output device you chose. Whatever comes after that (a DAW, a mixer, a processor, the amplifiers) decides how loud it gets in the room. If the device feeds the amplifiers directly, nothing turns the signal down on the way, so start with the amps low. The before-any-sound checklist asks you to confirm that the chain is at a safe gain for exactly this reason. | `term.chain-gain`, `ctl.safety-item` |
| `ctl.level-check` | After the level ladder, a level check lets you listen to one speaker at the current level and read the mic meter. It stops by itself after 30 s, when you change the level or trim, or with STOP. Use it to confirm the level feels right and the meter sits in the target zone (about 25 dB above room noise, peaks below −12 dBFS). It isn't needed for measuring; the ladder already checked the levels. | `term.level-ladder`, `ctl.mic-meter` |
| `ctl.start-delay` | Standing next to the mic changes what it hears (your body reflects and absorbs sound, and you make noise). A start delay gives you time to walk away after clicking start. The countdown is shown in the top bar and the run panel, and STOP or Esc cancels it; nothing plays until it ends. | `ctl.stop` |
| `term.periodic-noise` | Ordinary noise is random forever; this noise is random once and then repeats exactly, like a loop. That has two big advantages. First, an analysis window of exactly one loop contains every frequency an exact whole number of times, so the measurement has no leakage and no window blur, and frequencies 0.73 Hz apart are separated cleanly. Second, the played signal is known exactly, so einmessen can divide it out precisely. Pink means equal energy per octave: it sounds even, and it gives the bass as much energy per octave as the treble. Each speaker gets its own loop (its own random seed), so the speakers don't add up coherently in the room. The noise stops at 16 Hz and 21 kHz; 20 Hz–20 kHz is the usable range. | `term.period`, `term.pink-noise`, `term.multi-noise` |
| `term.period` | The period is how long one loop of the test noise lasts. Two things follow from it. The frequency resolution: one over the period, 0.73 Hz, fine enough for room modes at 30–60 Hz. And the time budget: everything the room does to one loop (direct sound, reflections, the bass ringing out) has to be over before the analysis wraps around into the next loop, otherwise late energy lands at the wrong place (time aliasing). After a short quiet margin before the arrival (0.2 s), about 1.1 s remain for the decay. That's plenty for living rooms and studios (RT60 under 0.8 s). In very reverberant halls, or when measuring through long filters, einmessen warns ('decay longer than window') and a longer period is the fix. | `term.periodic-noise`, `term.cyclic-prefix`, `term.ir`, `term.hz` |
| `term.segment` | A segment is one step in the sign pattern: for 2.73 s every speaker plays its loop with a fixed + or − sign. The loop is played twice in a row. During the first loop the room still carries the echo of the previous segment, which had different signs; by the second loop that has died away and the room plays steady state, so only the second loop is analysed. A block is 4 (or 8) segments, one full pattern. The progress display counts segments, so you can see how far a run has come. | `term.cyclic-prefix`, `term.block`, `term.hadamard`, `term.hz` |
| `term.cyclic-prefix` | When the signs flip at a segment boundary, the room still rings with the old signal for a while: reflections and the bass decay. If einmessen analysed straight away, that leftover would be counted with the wrong sign and the speakers would no longer separate cleanly. So every segment plays its loop twice, and only the second loop counts. As long as delay plus room decay stay shorter than one loop (about 1.1 s of decay budget at 48 kHz), the analysed loop sees a perfectly steady room. In the early tests this one trick took the separation from about 30 dB to about 60 dB. | `term.segment`, `term.period`, `term.separation` |
| `term.separation` | Because all speakers play at once, each speaker's result could in principle contain a bit of the others. The Hadamard pattern cancels them exactly; what's left comes only from imperfections: random noise, a change in the room during a block (someone walking, air movement at high frequencies), or clock drift that wasn't fully corrected. In a test living room it measured about 60 dB between left and right, i.e. the other speaker contributes about a thousandth of the level. You don't see separation as a separate number; it shows up as SNR. If one speaker's result looks like another's, that's a routing problem, not a separation problem. | `term.hadamard`, `term.snr`, `term.drift` |
| `term.residual-drift` | After resampling, einmessen measures the drift a second time on the corrected recording. Ideally there's nothing left: the residual should be a few thousandths of a ppm. A residual above 0.1 ppm means the clock didn't run evenly (wander) or something changed during the run; the high frequencies then lose some coherence, because even 0.1 samples of timing difference between blocks matters at 10–20 kHz. einmessen re-corrects up to twice; if it still doesn't converge, the grade is capped at usable. | `term.drift`, `term.drift-correction`, `term.ppm` |
| `term.drift-correction` | Two passes. First einmessen measures how the arrival time drifts across the run (from the blocks, or with one block from the segments) and fits a straight line through it. Then it resamples the whole recording with a high-quality interpolator (a windowed sinc filter, accurate to better than −70 dB up to 20 kHz) so the mic clock matches the output clock, and separates the speakers on the corrected recording. Finally it checks the remaining drift (residual) and re-corrects if needed. Before correcting, it also checks that the drift is a straight line: a sudden jump means samples were lost (clock slip), and resampling can't fix that. | `term.drift`, `term.residual-drift`, `term.clock-discontinuity` |
| `term.timing-reference` | To align speakers you need to know when each one arrives compared to the others, not in absolute terms. A USB microphone and the sound card don't share a clock or a time base, so a single absolute timing is unknowable. einmessen sidesteps that: all speakers play in the same run and are recorded together, so their relative timing is exact. Time zero is set to the arrival of one main speaker (the reference, usually L), the same idea as REW's acoustic timing reference. If you have more speakers than fit one run, each run includes the reference speaker again, and einmessen checks that it measured the same both times before merging. | `term.relative-delay`, `term.arrival`, `term.multi-noise` |
| `term.noise-event` | A short disturbance during a run, louder than the rest of the room noise. Because einmessen compares the blocks, a disturbance in one block shows up directly as lower SNR, mostly in the frequencies the noise covered: a door slam in the bass, a cough in the midrange, keys in the treble. Small events average out over the blocks; a big one in the bass can make the sub's result unusable. What to do: look at the SNR plot; if the weak region matters for your speakers, measure that position again in a quiet moment. | `term.snr`, `term.unsettled`, `term.block` |
| `term.log-sweep` | A logarithmic sweep plays a single sine tone that rises steadily from the bass to the treble, spending equal time per octave. After deconvolution, the speaker's harmonic distortion appears separately, before the main response, so the measurement shows the clean response and the distortion apart. It's the method REW uses. einmessen uses multi-noise instead, because it measures several speakers at once with exact relative timing. Sweeps may come later as an option; under the current safety profile only pink noise is allowed. | `term.multi-noise`, `term.ir` |
| `term.live-tf` | TF = transfer function: how a speaker and the room change the signal, frequency by frequency, in level and phase. Live TF plays a repeating pink noise on one output and compares what the mic hears with what was sent, continuously. Because the noise repeats every 1.4 s, every 1.4 s slice of the recording can be analysed exactly, and einmessen updates the display about every 0.1 s, averaged over a few seconds (adjustable). Use it to try things: move the mic, change an amp setting, compare before and after. For the design, make a proper measurement: it covers several positions and has a stricter noise check. Only one speaker or input at a time; several at once can't be separated live. | `term.tf`, `term.live-coherence`, `ctl.tf-averaging`, `term.continuous-verify` |
| `term.cont-take` | In a continuous take every speaker plays the same test signal at the same time, each shifted by its own amount, and the whole thing repeats in loops. einmessen separates the speakers from the mic signal while it plays, so each speaker's response and its coherence appear and settle live. A change in the room shows within one loop: about 1.4 s with one speaker, 2.7 s with 2–3, 5.5 s with 4–6, 11 s with 7. The take runs until you press Finish take or STOP; nothing ends it automatically. Its quality comes from how much the loops differ from each other, so it needs at least 2 loops. | `ctl.finish-take`, `ctl.cont-averaging`, `term.coherence`, `term.live-tf` |
| `ctl.finish-take` | Finish take ends the sound and keeps the whole take: every complete loop recorded so far goes into the analysis, so a longer take averages more room noise away (3 dB for each doubling of its length); only a loop during which a clock slip was repaired is left out. Before 2 loops there's no quality figure yet, and the take shows collecting. STOP or Esc instead discards the take. After Finish take the result card shows the grade, and you keep, redo or discard it as with any take. | `term.cont-take`, `ctl.stop`, `term.grade` |
| `ctl.measure-method` | Both methods play pink noise on all selected speakers at once and separate them afterwards. Continuous shows every speaker's curves building up live and runs until you press Finish take, so you can watch the result settle and stop when it looks good. Blocks plays a fixed number of blocks of about 11 s each and shows the result at the end; it's the method einmessen used first. The choice applies to the next take; takes you already have keep their own method, and a session can mix both. | `term.cont-take`, `ctl.finish-take`, `ctl.blocks` |
| `ctl.cont-averaging` | The live curves are an average that slowly forgets the past. With 2 loops (the default) a change has settled to about 95 % after three averaging times, about 16 s with 2–3 speakers; with 1 loop it reacts faster but jitters more; ∞ never forgets and keeps getting steadier. The faint line behind each curve is the newest loop alone, which always reacts within one loop. This setting only changes the display: the stored take always uses all its loops equally. | `term.cont-take`, `term.coherence` |
| `term.clock-discontinuity` | Normally the drift between output and mic is a smooth straight line. If the audio system drops or inserts a sample (CPU overload, a USB hiccup, another app grabbing the device), everything after that point is shifted by one sample. That can't be corrected, and it would quietly ruin the separation of the speakers above about 1 kHz, so einmessen rejects the run and tells you roughly when it happened. What to do: close heavy apps, avoid USB hubs for the mic, and measure again. If the recording is too noisy to fully check for a slip, the take is kept and used, with a note that the check was incomplete (the timing checks that did run were clean). | `term.drift`, `term.unverified-take` |
| `term.phase-unwrapped` | Wrapped phase is folded back into ±180°, which makes it jump whenever it crosses the edge. Unwrapping adds or removes 360° at each jump so the curve continues smoothly. That makes delays visible as straight slopes (steeper = more delay) and filters as bends. The numbers can become large (thousands of degrees); only the shape matters. Where the SNR is low, unwrapping can go wrong and produce false jumps. | `term.phase`, `term.group-delay` |
| `ctl.fade-coherence` | A measurement is only as good as its signal-to-noise ratio at each frequency. This switch makes that visible: parts of a curve with a good SNR are drawn solid, noisy parts fade out (full opacity at 20 dB SNR or more, 15 % at 0 dB). It uses the SNR at the plot's current smoothing. Turn it off to see the raw curve, but don't trust what was faded. To improve faint parts: more level, more blocks, or a quieter room. | `term.snr`, `term.coherence` |
| `term.weighted-average` | In the bass, positions only a few tens of centimetres apart can differ by 10–20 dB because of room modes. Averaging all of them gives a curve that fits nowhere. With this option, the bass (below 150 Hz, blended over one octave) is averaged only over the main listening position and the positions within about 10 cm of it, while everything above uses all positions. Off by default; turn it on if the spread band is wide in the bass and one seat matters most. | `term.cluster`, `term.mlp`, `ctl.spread-band`, `term.hz` |
| `term.cluster` | The cluster is the group of measurement positions right around the main listening position: left, right, front and back at about 10 cm, plus the MLP itself. They describe the bass where the head is. Mark positions with ◎ in the position menu; the default pattern does it for you. With fewer than 3 cluster positions the “Bass from head cluster” option stays off. | `term.mlp`, `term.weighted-average` |
| `term.position-spread` | When you hover a frequency, this shows how much the measured positions disagree: the quietest and loudest position and the standard deviation σ in dB. Small spread means the correction will suit every seat; a large spread means it can only fit on average, and the real fix is acoustic (speaker or seat placement, bass traps, another sub). | `ctl.spread-band`, `term.sigma` |
| `term.var-smoothing` | Rooms behave differently by frequency: in the bass there are a few strong resonances that a filter can cut precisely, so you want detail; higher up, the response depends on every reflection and changes with each head movement, so only the broad balance is meaningful. Variable smoothing follows that: fine below 150 Hz, gradually broader to 1/3 octave above 2 kHz. Tests (leave one position out, check it) showed it neither overfits nor hides real problems. | `term.smoothing`, `term.schroeder`, `term.oct-fraction`, `term.hz` |
| `term.complex-smoothing` | Phase can't be smoothed by averaging angles, because +179° and −179° are almost the same. Complex smoothing averages the full complex response (magnitude and phase together) over the band, so the phase and group delay stay consistent with the smoothed magnitude. It's used automatically for phase and group delay. | `term.phase`, `term.group-delay` |
| `term.schroeder` | Also called the Schroeder frequency. Below it, a room's response is dominated by a few discrete resonances; above it, so many reflections overlap that the response becomes a dense, position-dependent pattern. Typical rooms: 100–300 Hz. That's why einmessen smooths finely in the bass and broadly above, and why corrections above a few hundred Hz are kept gentle. | `term.room-mode`, `term.var-smoothing`, `term.hz` |
| `term.noise-floor` | Before the first sound arrives, the impulse response should be silent; what's there is noise. Its level relative to the main peak is the noise floor. A low floor means a clean measurement with plenty of usable dynamic range (you can see reflections and decay). A high floor (above −50 dB) means more level or more blocks would help. The sub's floor is naturally higher because room noise (traffic, ventilation) lives at low frequencies. | `term.etc`, `term.snr` |
| `term.normalise` | Different speakers and positions often differ in overall level, which makes shapes hard to compare. Normalising moves every curve so they line up at a chosen point (e.g. 1 kHz or a band average). It changes nothing in the data or the design; it's only a view. Leave it off when the level difference itself matters (e.g. sub vs mains). | `term.magnitude` |
| `term.tilt` | From 200 Hz to 20 kHz is about 6.6 octaves, so −1 dB per octave lowers the top end by about 6.6 dB relative to 200 Hz. That's close to what most speakers do naturally in a room and what listeners prefer. Bright speakers get cut more in the treble to meet it; already dark speakers can't be lifted, because einmessen only cuts. Try −0.5 for a brighter sound or −1.5 for a warmer one. Change it in small steps; 0.5 dB per octave is clearly audible. | `term.target`, `term.bass-shelf`, `term.db`, `term.hz` |
| `term.bass-shelf` | The shelf adds bass to the target, so the correction cuts less in the bass than above it. The result: a fuller low end without boosting anything. +5 dB is the middle of what listeners prefer; at low listening volumes the ear loses bass sensitivity, so +6 to +8 dB can sound right there. In one test room +8 dB sounded boomy, because it fed more energy into a 45–50 Hz room mode; the same can happen in yours. The corners (40 and 120 Hz) set where the shelf starts and ends. | `term.target`, `term.tilt`, `term.room-mode`, `term.db`, `term.hz` |
| `term.dips-excluded` | The target level is set from a low percentile of the measured response. A deep, narrow dip, typically a room null in the bass, would land right in that percentile and drag the level down, so everything else would be cut more than needed. einmessen therefore compares each point with the median of its neighbours over one octave and ignores points more than 3 dB below it. The dips stay in the response (cut-only can't fill them anyway); they just don't decide the level. The design shows which ranges were excluded. | `term.target-level`, `term.null` |
| `term.assessment-band` | To set the level, einmessen looks only at the part of each speaker's response that really belongs to it. Near a crossover the speaker is already fading out, and at the extremes the measurement gets unreliable (room noise in the deep bass, mic direction above 10 kHz). So the band starts a little above the lower crossover or the speaker's own low-frequency limit, and ends a little below the upper crossover or at 10 kHz. You can override it, for example when a speaker has a known problem region you don't want to influence the level. | `term.target-level`, `term.correction-range`, `term.crossover` |
| `term.held` | Suppose the correction cuts 4 dB at 12 kHz, where its range ends. If it went back to 0 dB just above, the filter would have a 4 dB step up there, which sounds like a treble peak. Holding the last value keeps the curve smooth. Because the held value is a cut (or 0), it never becomes a boost. | `term.correction-range`, `term.cut-only`, `term.db` |
| `metric.max-cut` | Typical: 6–12 dB at one or two bass frequencies (room modes), a few dB elsewhere. Very deep cuts (15 dB or more) are worth a look: if the spread band is wide there, the peak may belong to one seat only, and the cut will make other seats thinner. A cut floor can limit it. Deep cuts in the treble usually mean a bright speaker or the mic pointing the wrong way for its calibration file. | `metric.max-gain`, `ctl.cut-floor`, `term.position-spread`, `term.db` |
| `ctl.cut-floor` | Without a floor, the correction cuts every peak all the way down to the target. That's right for a peak all positions share. For a peak that's strong at one seat and weaker elsewhere (a wide spread band), a full cut over-corrects the other seats. A floor limits the depth everywhere. Use it sparingly; most designs don't need it. | `metric.max-cut`, `term.position-spread`, `term.db` |
| `term.zero-phase` | A zero-phase filter would respond before the input arrives, which is impossible in real time. einmessen designs those parts that way (it's mathematically clean: they sum to exactly flat), and then delays the whole filter by its pre-delay. That turns zero phase into linear phase: every frequency delayed equally. As long as the pre-delay is long enough to hold the part before the main impulse, the result matches the design; if it's too short, the filter is cut off and einmessen warns 'filter truncated'. | `term.linear-phase`, `term.pre-delay`, `warn.fir-truncation` |
| `term.sub-hp` | Every sub has a lowest frequency it can play; below it, its output falls off steeply. Sending it energy down there does nothing useful: you can't hear it, the measurement can't see it (only room noise), and the cone still has to move. The high-pass removes it. L-R8 means a Linkwitz-Riley filter of 8th order, 48 dB per octave: at 22 Hz −6 dB, at 15 Hz −27 dB. Place it slightly below the sub's own roll-off; einmessen suggests about 0.8 × the frequency where the sub has fallen by 6 dB. Too high a high-pass costs real bass; too low lets wasted energy through. | `term.crossover`, `term.rolloff-model`, `term.lf-phase`, `term.hz` |
| `metric.summation-loss` | If two speakers play the same frequency perfectly in step, their levels add up fully. Any timing or phase difference costs some of that. einmessen predicts the combined response of each main with the sub at every position and compares it with the ideal sum, across the crossover region (0.45 to 2 times the crossover frequency). Before alignment it's often −2 dB or worse; after, −0.5 dB is typical. The worst position is shown as well: −1 dB there is fine, much worse means one seat has a cancellation that no setting fixes. | `term.sub-align`, `term.crossover`, `term.prediction` |
| `term.rolloff-model` | The phase correction can only undo the roll-off's delay if it knows the roll-off's exact shape. einmessen builds that shape from the measured level below about 38 Hz and continues it downwards with a fixed slope (e.g. 40 dB per octave), where the measurement is only room noise. It then checks the model: the delay it predicts must match the delay actually measured, within 10 %. If a room mode at that seat bends the measurement, the check fails and the correction stays off; a model from another, cleaner seat can be used instead, because the roll-off belongs to the speaker, not the room. | `term.lf-phase`, `term.sub-hp`, `term.group-delay` |
| `metric.pre-energy-5` | Counts everything the filter sends more than 5 ms before its main moment. A linear-phase crossover typically leaves a little energy just before the impulse, at very low level; a minimum-phase filter has none (shown as 'none'). If this value is high (above −20 dB) on a mains filter, check the variant: maybe phase correction or a very low crossover is involved. | `metric.pre-ringing`, `metric.pre-energy-30`, `term.db`, `term.ms` |
| `metric.pre-energy-30` | 30 ms is about the limit where an early sound could start to be heard as separate. Energy that early mostly comes from the low-frequency phase correction, which moves deep bass forward. On a typical DJ sub filter it's about −13 dB of the filter's energy, all below about 40 Hz. If you can hear something odd before kick drums, compare with the DJ low-latency variant, which has essentially none. | `metric.pre-ringing`, `term.lf-phase`, `term.db`, `term.ms` |
| `metric.pre-peak` | The pre-energy figures sum everything early; this one finds the single strongest early moment. A smooth, low pre-ringing reads −30 dB or lower; a value closer to 0 dB would be a distinct echo before the beat, which shouldn't happen with einmessen's designs. Very short filters can't show values below about −51 dB here (the metric's floor). | `metric.pre-ringing`, `metric.pre-onset`, `term.ms` |
| `metric.pre-onset` | Reads like a stopwatch: −158 ms on a DJ sub filter means its deepest bass starts about 0.16 s before the main impulse, at a level 40 dB below its peak. Linear-phase crossovers for mains typically show 'none' or a few milliseconds; minimum-phase filters always show none. | `metric.pre-ringing`, `metric.pre-peak`, `term.ms` |
| `term.pre-delay` | Filters with linear-phase parts or phase correction need to start sounding before their main impulse. The pre-delay is how much time they get for that: 500 ms in the DJ preset (needed for the deep-bass phase correction), 50 ms in DJ low latency, 2 ms in live. Everything that passes through the filter is delayed by this amount, which is fine for DJ playback but not for a singer hearing the PA. If you shorten it below what the design needs, the beginning of the filter is cut away and einmessen warns 'filter truncated'. | `metric.latency`, `warn.fir-truncation`, `term.linear-phase` |
| `warn.fir-truncation` | Every filter is designed ideally and then cut to its final length. If the ideal filter has important energy beyond the cut, typically the deep-bass phase correction with a short pre-delay, the result no longer matches the design: small level errors and phase errors appear in the bass. Up to 0.3 dB and 2° that's harmless; beyond, einmessen warns. Example: the DJ sub filter with 300 ms instead of 500 ms pre-delay deviates by about 0.4 dB at 28–31 Hz. | `term.pre-delay`, `term.windowing`, `term.taps` |
| `term.taps` | An FIR filter (finite impulse response: the kind of filter a convolver plays) is a list of numbers, the taps, that the audio is multiplied with. More taps means the filter can shape lower frequencies precisely: correcting a room mode at 40 Hz cleanly needs a filter several tenths of a second long. The DJ filters are 1.2 s long (57 600 taps at 48 kHz, 115 200 at 96 kHz), which any modern computer convolves easily. Length and latency aren't the same: only the part before the main moment (the pre-delay) delays the sound. einmessen allows at most 2 s. | `term.pre-delay`, `term.windowing`, `term.hz` |
| `term.windowing` | The ideal filter is in principle endless. einmessen keeps the important part (from the pre-delay before the main moment to 0.7 s after it) and fades the ends out smoothly over 50–100 ms instead of chopping them. Done right, the finished filter matches the design within a few hundredths of a dB. The finished filter is then checked again: maximum gain ≤ 0 dB (cut only) and the deviation from the ideal (filter truncated warning). | `term.taps`, `metric.max-gain`, `warn.fir-truncation` |
| `metric.gd-low` | Group delay says how late each frequency arrives. In the deepest octave a sub's roll-off typically makes the bass tens of milliseconds late, which makes kick drums sound soft. This figure shows the range over that octave after the filters. Close to 0 is tight; large values mean the low bass lags behind. The DJ preset's phase correction brings it near zero; the other presets leave it as the speaker is. | `term.lf-phase`, `term.group-delay`, `term.ms` |
| `metric.makeup` | Because einmessen only cuts, the corrected system plays quieter. The make-up gain says by how much, in the midrange where loudness is judged: typically 3–8 dB (7.5 dB in a test system, the same gain its operator had set by ear). It isn't built into the filters (that would break cut-only), so set it in the playback system after loading the filters: as a fader, an output gain, or the plugin's output. Always relative to the gain the system had during measurement. If the filters are ever bypassed, that attenuation disappears and the system plays that much louder: keep that in mind. | `term.cut-only`, `term.target-level`, `term.chain-gain` |
| `term.input` | An input is a signal your playback system receives, such as the left or right channel of the mix, or a centre channel. The routing says which speakers play it: in a stereo system with a sub, input L feeds the left top and the sub, and input R feeds the right top and the sub. einmessen aligns the speakers of each input with each other, so they arrive together at the listening position, and gives them one common target level. Inputs are named by you (L, R, C, …); the names appear in the export. | `term.route`, `term.driver`, `term.shared-driver` |
| `term.driver` | A driver is what one output of your interface feeds: a full-range speaker, a sub, or one way of an active multi-way box (the woofer or the tweeter, each on its own amplifier channel). einmessen measures every driver separately, even when several play at once, and designs one filter file per driver. A passive 2-way box with a single amplifier input counts as one driver, because its internal crossover can't be separated. | `term.speaker`, `term.way`, `term.band` |
| `term.route` | A route says: this driver plays this input. In the matrix each check mark is one route, and the number in it is the route's gain: 0 dB means the input reaches the driver at full level, −6 dB at half the amplitude. Usually all routes are 0 dB. Routes decide which drivers are aligned and levelled together, and the export's README tells your playback system which input feeds which filter file. | `term.input`, `term.driver`, `ctl.route-gain`, `term.db` |
| `term.shared-driver` | Σ (sigma, sum) marks a shared driver: one speaker fed by the sum of several inputs, typically one sub playing L + R. Your playback system has to sum those inputs; if it averages them instead, it needs about +6 dB extra (the export says so). einmessen aligns a shared driver once, scored over all the inputs that feed it. | `term.route`, `term.feed-sum` |
| `term.band` | Each driver covers part of the spectrum: a sub the low part, a tweeter the high part, a full-range speaker most of it. Its band runs from its lower edge (a crossover to the driver below, a protection high-pass, or open) to its upper edge. einmessen only judges and corrects a driver inside its band; outside it, the neighbouring driver or the protection filter takes over. Editing an edge changes the band of both drivers that share it. | `term.xo-low`, `term.xo-high`, `term.correction-range` |
| `term.xo-low` | The lower edge decides what happens below the driver's range. A shared crossover (⇄) hands it to the driver below, for example the sub under the tops. A protection high-pass (⛨) is this driver's own filter, with no neighbour, used for drivers that can't take deep bass. Open means no filter: the driver plays down as far as it can, which suits only a sub (which still usually gets a protection filter around 20–25 Hz) or a large full-range speaker. Small speakers should never be left open. | `term.crossover-edge`, `term.protect-edge`, `term.hp-lp` |
| `term.xo-high` | The upper edge decides what happens above the driver's range. A shared crossover (⇄) hands it to the driver above, for example a sub to the tops, or a woofer to a tweeter. A protection low-pass (⛨) is the driver's own filter with no neighbour, for example to keep a sub from playing voices. Open means no filter: the driver plays up as far as it can, the normal case for a full-range speaker or a tweeter. | `term.crossover-edge`, `term.protect-edge`, `term.hp-lp` |
| `term.crossover-edge` | A crossover is where two drivers hand over to each other, for example sub to tops at 100 Hz, or woofer to tweeter at 2 kHz. Below it the lower driver gets a low-pass, above it the upper driver a high-pass, with the same frequency, order and phase type, so the two add up to a flat sum. einmessen stores it once and both drivers point to it: changing the frequency moves the top of one band and the bottom of the other together. | `term.crossover`, `term.lr-order`, `ctl.xo-phase`, `term.hz` |
| `term.protect-edge` | Not every band edge has a neighbour. A sub has nothing below it, but deep bass below about 20–25 Hz costs a lot of cone travel and amplifier power for almost no audible sound, so a protection high-pass cuts it (default 22 Hz, 8th order). A small top without a sub needs a protection high-pass too, so it doesn't get bass it can't handle. A protection filter is part of the exported filter, so it also protects during music. It's different from the stimulus limit, which only protects during einmessen's test signals. | `term.xo-low`, `term.stimulus-protection`, `ctl.protection-hp`, `term.hp-lp`, `term.hz` |
| `ctl.xo-phase` | Every crossover filter changes the timing around its frequency. Both types add up to a flat level; they differ only in timing. Zero phase (linear phase) keeps all frequencies in step through the crossover; the price is a pre-delay (latency) and a faint pre-ringing, usually inaudible at a crossover. Minimum phase behaves like an analogue crossover: no pre-delay, but the low end lags a little (about 2 ms at a 200 Hz crossover). The DJ variants use zero, the live variant minimum, because live playing needs low latency. | `term.zero-phase`, `term.min-phase`, `metric.pre-ringing`, `metric.latency` |
| `term.ref-driver` | When an input feeds several drivers, they have to arrive at the listening position together, or they partly cancel at the crossover. The reference is the driver whose band contains 1 kHz, where timing is heard most (if none does, the timing reference, then the widest band). einmessen keeps the reference driver's polarity and moves the others to meet it, neighbour by neighbour (woofer to mid, sub to woofer), flipping a polarity if that sums better; if one would have to play earlier, the whole group is delayed instead. You can change the reference if, for example, the sub should stay fixed. | `term.sub-align`, `term.timing-ref-driver`, `term.input` |
| `term.timing-ref-driver` | Drivers measured in the same run share one recording, so their timing against each other is exact. With more than 7 drivers einmessen needs several runs per position, and each run has its own start time. The timing reference plays in every run, so its arrival ties the runs together: every other driver's timing is measured relative to it. Pick a driver that reaches the mic well at every position, usually a main speaker. More than 7 drivers per position isn't supported yet: einmessen refuses to measure them and Setup lists it as a problem. | `term.multi-noise`, `term.relative-delay`, `term.arrival` |
| `ctl.route-gain` | 0 dB means the input reaches the driver at full level; −6 dB means half the amplitude, about a quarter of the power. You'd lower it, for example, when a centre speaker gets a little of L and R. The route gain is written to the export, so your playback system applies it. It doesn't change how loud the test signal is during measurement; that's the trim. | `term.route`, `ctl.trim`, `term.db` |
| `term.driver-group` | Many convolvers load one file per stereo pair or per speaker type. Drivers in the same group end up in one WAV file with one channel each, in a fixed order the README lists. A group is only about files: it doesn't change any filter, level or timing. If your playback system wants one mono file per driver, choose that layout in Export instead. | `term.wav-float` |
| `term.level-group` | einmessen follows the routes: everything connected by them (L, R, the tops and the sub that plays both) forms one level group. All drivers in it are corrected to one common target level, so the sub and the tops meet correctly at the crossover. Since einmessen only cuts, the quietest driver sets the target and the others are turned down to it; it warns if a driver is more than 6 dB from the group's median. Drivers that aren't linked (a separate monitor, for example) form their own group with their own level. | `term.target-level`, `term.route` |
| `ctl.template` | A template sets up a typical system in one step: the speakers and their ways, which output each one uses, the inputs and the routes between them, with example crossover frequencies. Every value is a starting point: check the outputs against your cabling (Identify), and the crossovers and protection filters against your speakers' data sheets. If a routing exists, einmessen asks first (“Replace the current routing?”); after replacing, Undo is offered for 15 s. | `ctl.guide-me`, `term.speaker`, `term.route` |
| `term.spl` | The SPL meter shows how loud it is at the mic. The big number is one figure (by default LAS: Level, A-weighted, Slow), next to it the average (LAeq) and the loudest peak (LCpeak). With a cal file it reads ≈ dB SPL until checked with a calibrator, then dB SPL; without one it reads relative dBFS, still good for comparing, not for absolute loudness. It's indicative, not a class 1/2 meter for official measurements. Click a figure to make it the big one. | `term.slm-figure`, `term.db-spl`, `term.level-unit` |
| `term.weighting` | A-weighting is a frequency filter applied before the level is computed. It mimics how sensitive the ear is at moderate levels: much less to deep bass and the very top than to the midrange. Typical values: 31.5 Hz ≈ −39 dB, 63 Hz ≈ −26, 125 Hz ≈ −16, 250 Hz ≈ −9, 500 Hz ≈ −3, 1 kHz 0, 2–4 kHz ≈ +1, 8 kHz ≈ −1. dB(A) ≈ how loud it sounds and how harmful it is (noise rules, DIN 15905-5's 99 dB(A) LAeq,30min). It hides bass: a loud 40 Hz sub reads low in dB(A). C-weighting is almost flat (−3 dB at 31.5 Hz and 8 kHz) and shows bass, hence LCpeak (135 dB(C)). Z = unweighted. LAS = Level, A-weighted, Slow (1 s). dBFS(A) = the same relative to digital full scale, not sound pressure. | `term.slm-figure`, `term.time-weighting`, `term.level-unit` |
| `term.time-weighting` | Time weighting says how quickly the meter follows changes. Slow (S) averages with a 1 s time constant, Fast (F) with 125 ms: the meter is an exponential average that “forgets” the past at that rate. Fast jumps with every kick drum and reads a few dB higher on music; Slow is calmer and easier to read from a distance, so it's the usual choice for watching a PA. Neither catches short peaks: that's what peak (LCpeak) is for, and neither is an average over minutes: that's Leq. The letter appears in the figure's name: LAS = Level, A-weighted, Slow; LAF = the same with Fast. | `term.slm-figure`, `term.leq`, `term.lcpeak`, `term.ms` |
| `ctl.z-variant` | Z means no frequency weighting, but a meter still has to stop somewhere at the low end. The sound level meter standard IEC 61672 specifies Z as flat from 10 Hz to 20 kHz and sets nothing below 10 Hz, so meters differ there; einmessen's IEC Z, the default, cuts off at 10 Hz and compares with any standard meter. Z wide reaches down to about 2 Hz, like REW's Z, so it matches REW's reading of the same mic. The difference is infrasound below 10 Hz, which you barely hear: building rumble, ventilation, wind on the mic, handling the mic. In rooms with strong infrasound, Z wide can read several dB higher. The figures say which one you see: LZS for IEC, LZwS for wide. A and C don't change. | `term.weighting`, `term.hz`, `term.db`, `term.db-spl` |
| `term.leq` | Leq means equivalent continuous level: the steady level that would carry the same sound energy as the real, fluctuating sound over the same time. Loud moments count much more than quiet ones (+10 dB is ten times the energy). It's written with weighting and period, e.g. LAeq,30 min, or LAeq since reset. Venue limits are almost always Leq values (DIN 15905-5: 99 dB(A) LAeq over 30 min), so this is the number to watch for compliance. It changes slowly by design; a short loud passage moves a 30 min Leq only a little, but a long one moves it a lot. For the current level use LAS; for peaks use LCpeak. | `term.slm-figure`, `term.lcpeak`, `term.weighting` |
| `term.lcpeak` | LCpeak = Level, C-weighted, peak: the highest instantaneous sound-pressure peak since you reset, with no time averaging at all. C-weighting keeps the bass, so kick drums and sub hits show fully. Peaks are typically 10–20 dB above the Slow level on music. Hearing-safety rules cap it separately from the average (DIN 15905-5: 135 dB(C)), because very short, very loud peaks damage hearing even when the average is fine. In dBFS(C) it's the peak relative to digital full scale: useful to see headroom, not a sound-pressure value. If it ever approaches 0 dBFS the input clips. | `term.slm-figure`, `term.peak`, `term.weighting` |
| `ctl.din-15905` | DIN 15905-5 limits sound exposure at events: the A-weighted average over any 30 minutes (LAeq,30min) should stay at or below 99 dB(A) at the loudest audience position, and peaks (LCpeak) below 135 dB(C). The preset arranges the meter for exactly that. Two caveats: einmessen measures where its mic is, which may not be the loudest audience spot, and its dB SPL is only as good as the calibration (≈ until verified). Use it as a guide to stay well clear of the limits, not as proof. | `term.leq`, `term.lcpeak`, `term.weighting`, `term.spl-estimate`, `term.slm-figure` |
| `term.rta` | RTA = real-time analyzer: the live spectrum of what the mic (or the programme input) hears right now, split into fractional-octave bands (1/3 octave by default) and summed from an FFT. Each point is the level of one band, in dBFS (or dB SPL when calibrated). Pink noise reads as a flat line, so deviations show how the room and speakers colour it. Music looks lumpy by nature. An RTA is not a transfer function: it shows the result, not the system; for the system use Measure or the live TF. Bands too narrow for the FFT at low frequencies are greyed. | `term.oct-fraction`, `term.tf`, `term.pink-noise` |
| `term.resolution-limited` | The analyser splits the sound into frequency bins about 0.7 Hz apart (in the bass) and sums them into bands. A 1/24-octave band at 30 Hz is only about 0.9 Hz wide: barely one bin, and the analysis window smears each bin over about 1 Hz, so the band can't be measured on its own. einmessen then joins it with its neighbours and greys it out, instead of drawing a bar that looks precise but isn't. At 48 kHz the limits are roughly: third-octave from 10 Hz, sixth-octave from 19 Hz, twelfth-octave from 38 Hz, 1/24 octave from 76 Hz. For finer bass detail, use a measurement, which analyses longer. | `term.rta`, `term.smoothing` |
| `term.programme-input` | Choose any input device and channels that carry the programme signal, for example the mixer's main output into your audio interface. einmessen shows its spectrum (RTA, in dBFS, electrical) and level (RMS, peak, true peak in dBTP), and can compare it with the mic (mic − programme). It never plays anything in this mode. Its levels are electrical, so A/C weighting isn't applied by default, and it has no mic calibration. Two separate devices with separate clocks are fine here, because only long-averaged spectra are compared. | `term.rta-diff`, `term.rta` |
| `term.rta-diff` | With music playing, einmessen averages the mic's and the programme's spectra over at least 10 s (15 s by default) and shows their ratio band by band, shifted so the 200 Hz–2 kHz range sits at 0 dB. Peaks then mean the system and room make that range louder than the music has it; dips, quieter. It's approximate: music doesn't cover all frequencies evenly, room noise adds to the mic, and reverberation blurs it. Bands where the music is too weak (50 dB below its strongest band) or the mic barely rises above the room noise are hidden. For a real measurement use the test noise. | `term.programme-input`, `term.rta`, `term.room-noise` |
| `term.snapshot` | A snapshot stores the RTA (or the Diff curve) as it is now, named with the time (rename by double-click). It's shown in the same mode it was taken in and saved with the session. It's never a measurement: the design doesn't use it. | `term.rta`, `term.reference-trace` |
| `term.take` | Each time you measure a position you get a take, numbered per position (take 1, take 2, …). The newest good take becomes active and is what Analyze and the designs use; older takes are kept as superseded, with their results, so you can compare them (Compare takes). When you keep a new take, the superseded one drops its raw recording unless pinned; its results stay. A take that no longer matches the setup (another sample rate, a driver moved to another output) is marked invalid and left out. | `ctl.compare-takes`, `term.pin-take`, `term.invalid` |
| `term.verify` | After loading the filters into your playback system, Verify plays pink noise into the system's inputs (not straight to the speakers), so the signal passes your filters, crossovers and all speakers of that input, and compares what the mic hears with what the design predicted. einmessen lines both up on their median level (500 Hz–2 kHz), so a missing make-up gain doesn't count. If they match within about ±1.5 dB (1/3 octave, 35 Hz–12.5 kHz), the filters are loaded and working. If not, typical causes: a missing sum gain (sub about 6 dB off), a filter on the wrong output, extra processing or EQ, an amp or fader changed since measuring, extra latency on one path, or a wrong sample rate. It first checks quietly at −50 dBFS (tweeter-safe) before getting louder. | `term.prediction`, `ctl.verify-filters-loaded`, `term.playback-must-provide` |
| `term.reference` | Not built yet in Design; the live views already have snapshots. The plan: before you change a design setting, pin the current result as the reference. It stays on screen, drawn dashed, while the variant recalculates with your change, so you see the difference directly instead of remembering the old curve. Pinning changes nothing in the design; unpin it when you're done. It's a view aid, not a variant: to keep a version, duplicate the variant instead. | `term.variant`, `ctl.variant-duplicate` |
| `term.invalid` | Results depend on each other: setup → takes → analysis → designs → exports. Something is invalid when what it depends on has changed so much that it can't be used: a take measured at another sample rate, a design that used a driver that's gone, or a routing error. Invalid is stronger than out of date (↻): out of date can be recalculated, invalid needs you to fix the cause, usually by measuring again. The badge's tooltip says exactly what changed. | `term.stale`, `term.take` |
| `term.learning-mode` | In Learning mode tooltips show the first sentences of their explanation directly, every plot gets a caption saying what to look at, and results get a plain verdict. Pro leaves that out. Switching never changes a measurement, a filter, a default or anything einmessen does. | `ctl.guidance`, `ctl.help` |
| `term.db` | The decibel is a logarithmic ratio: it compares a level with a reference. +6 dB is twice the amplitude (four times the power), +10 dB ten times the power and roughly twice as loud, +3 dB twice the power; 1 dB is a small but audible change. Because it's a ratio, a dB value always needs a reference: dBFS (digital full scale), dB SPL (20 µPa) or just “dB” relative to something else (e.g. a curve relative to the target). Differences in dB add: a −6 dB filter followed by −3 dB is −9 dB. | `term.level-unit`, `term.db-rel` |
| `term.octave` | An octave is a doubling of frequency: 50 → 100 → 200 → 400 Hz. The audible range 20 Hz–20 kHz spans 10 octaves. Hearing and rooms behave per octave, not per hertz, which is why plots use a log frequency axis (every octave the same width) and why bands, slopes and smoothing are given per octave (1/3 oct, 24 dB/oct). | `term.oct-fraction`, `term.log-axis`, `term.hz` |
| `term.pink-noise` | White noise has equal energy per hertz, so most of it sits in the treble (there are far more hertz up there) and it sounds harsh. Pink noise falls by 3 dB per octave, so every octave gets the same energy: it sounds balanced, like a waterfall, and an analyser with octave bands shows it flat. That's why it's the standard for measuring speakers. einmessen uses a repeating pink noise, so its measurements can be calculated exactly. | `term.periodic-noise`, `term.rta`, `term.octave` |
| `term.polarity` | An inverted signal pushes the cone out where it should pull in. On its own you can't hear it, but where two speakers overlap (at a crossover) one inverted speaker cancels part of the other instead of adding to it. A swapped speaker cable does the same. einmessen tries both polarities when it aligns drivers, picks the one that sums better and builds it into the filter; the metadata states it, so you don't flip it again elsewhere. | `term.sub-align`, `term.relative-delay` |
| `term.pin-take` | A raw recording takes a few megabytes. The active take and every pinned take keep theirs. When you keep a new take, einmessen drops the raw recording of the superseded one but keeps its results (transfer functions, signal-to-noise ratio, timing), so it can still be compared, just not re-analysed. Pin a take (📌) if you might want to re-analyse it later with a newer einmessen version, or keep it as raw evidence. Pinned recordings are also included in the session file. | `term.take`, `term.session-file` |
| `term.run-monitor` | While a run plays, the monitor shows three things. The test signal each output sends (a flat line at the set level, as reference). The mic's spectrum (RTA) with the room noise underneath, so you see how far the signal stands above the noise. And, after each completed block (about every 11 s), each speaker's separated response so far, with its convergence (Δ) and an estimated SNR. These interim curves are previews: magnitude only, recalculated properly when the run ends. If a curve looks wrong, for example the sub shows strong treble, stop and check the routing before going on. | `term.interim-result`, `term.convergence`, `term.stimulus-spectrum`, `term.ambient-ref` |
| `term.stimulus-spectrum` | This line shows exactly what einmessen sends, calculated from the known test signal. Pink noise spreads its power evenly over the octaves, so each third-octave band carries 14.9 dB less than the total (for example, at −35 dBFS RMS that is about −50 dBFS per band); the two bands at the edges (16 Hz and 21 kHz) are partly empty. With a tweeter protection high-pass, the low bands fall off below it. Don't compare it number for number with the mic spectrum: the two are different converters, and the difference between them is how much the amplifier, speaker, room and mic add or lose, which is what's being measured. | `term.pink-noise`, `term.rta`, `term.dbfs-rms` |
| `term.ambient-ref` | Every run starts with a short silent recording. That's the most current picture of the room's background noise: air conditioning, traffic, a fan. The run monitor draws it under the mic spectrum. Where the signal stands 30 dB or more above it, the measurement will be clean; where it's only 10 dB above, expect noisy results in that range, typically the deep bass. It's also used as the first SNR estimate after block 1, before there's a second block to compare with. Different from the Setup room noise: that one is recorded on request and serves as the general baseline. | `term.room-noise`, `term.snr`, `term.snr-source` |
| `term.interim-result` | After every block (about 11 s) einmessen quickly separates the speakers from what has been recorded so far and averages the blocks. To be fast, it uses a provisional clock-drift estimate and skips the full resampling, so the result is only shown as a smoothed magnitude curve (no phase, no impulse response), and above 10 kHz it's marked preliminary when the drift is large. When the run ends, the full analysis replaces it ('final'). Interim results are never stored and never used for the design. Use them to spot problems early: a wrong speaker, a missing band, a curve that keeps changing. | `term.convergence`, `term.hf-preliminary`, `term.drift-provisional` |
| `term.convergence` | With each new block the average gets a little more certain. Convergence tracks that: Δ (the change since the previous block) should shrink, and Q10 (the weak-spot SNR) should rise by about 3 dB from 1 to 2 blocks and about 2 dB more by the third. If Δ stays large, or Q10 doesn't rise, the room isn't steady: someone moved, a noise came and went, or the mic was touched. Labels: preliminary (block 1), converging, stable, unsettled; final only after the full analysis. | `metric.block-delta`, `term.q10`, `term.unsettled`, `term.interim-result` |
| `metric.block-delta` | Δ compares the running average after this block with the one before, band by band in sixth-octaves across the speaker's correction range, and gives one number: the root-mean-square difference in dB. A steady room and a still mic give quickly shrinking values: often 0.5 dB after block 2 and under 0.2 dB after block 3. A large Δ doesn't mean the result is wrong, only that it moved: a cough in one block, someone crossing the room, or the mic being bumped. If Δ stays above 1 dB, measure the position again. Δ only exists from block 2 on. | `term.convergence`, `term.unsettled`, `term.block`, `term.db` |
| `term.unsettled` | einmessen expects the result to change less and less with each block. More than 1 dB of change is a sign that the room wasn't the same during the whole run: someone walked between speaker and mic, a door opened, a loud noise happened, or the mic or its stand was moved. It isn't an error by itself, and the final analysis still runs, but the SNR will show the damage. If it happens repeatedly, check for people near the mic, air conditioning gusts, or a loose mic clip. | `metric.block-delta`, `term.noise-event`, `term.convergence`, `term.db` |
| `term.monitor-dock` | The dock is einmessen's constant instrument: on the left the sound level at the mic (big number), on the right the live spectrum of what the mic hears, and below it the response the current view is about (e.g. the target and prediction in Design). It never moves and never disappears while audio is open. Make it a thin strip for more room, or press 0 for the dashboard, its large form. | `term.spl`, `term.rta`, `ctl.dock-size` |
| `term.live-lane` | The live lane is a real-time analyzer: it shows the mic's spectrum continuously, while you set up, measure or design. During a measurement it also shows the digital test signal (dashed) and the room noise before the run (grey), so you see how far the measurement is above the noise. Each band shows only the sound inside it, so band values are lower than the overall level, and narrower bands read lower: pink noise at 80 dB SPL overall shows about 65 dB per third-octave band and about 56 dB per 1/24-octave band. Compare bands with each other, and the overall level with the SPL meter. It has two looks: Colour, a fast overview in 1/24-octave bands coloured by level, with a peak-hold line that falls back after 2 s; and Plot, the measuring view with snapshots, the room noise and exact readouts on hover. | `term.rta`, `term.ambient-ref`, `term.peak-hold`, `term.oct-fraction` |
| `term.context-lane` | The live lane shows what the mic hears (band power), the context lane a frequency response (how the system changes a signal). They're different quantities, so einmessen never draws them on one axis. Pick what it shows with the context selector; in Live mode it shows the live transfer function on every view. | `term.tf`, `term.live-lane`, `term.db` |
| `ctl.dock-size` | Use the strip when you need room for the view above, normal when you want to watch the spectrum, the dashboard when you want everything large. einmessen never resizes the dock by itself, so nothing jumps around. | `term.monitor-dock` |
| `term.clip-led` | The light catches even very short overloads you might miss on the meter, because it latches. Its tooltip shows when it last clipped. Click it to reset after fixing the level. A clip during a measurement makes that take poor and marks it; a clip while just listening does no harm. | `term.clipping`, `term.peak` |
| `term.hf-preliminary` | To stay fast during the run, the interim pass corrects the clock drift only between segments, not within each one. At high drift (more than 20 ppm) that leaves a slight smear in the highest octave, so the curve above 10 kHz may read a little low. The final analysis resamples properly and removes it. Nothing to do; just don't judge the treble before the run is final. | `term.interim-result`, `term.drift`, `term.hz` |
| `term.drift-provisional` | The drift estimate gets better the longer the run: after one block it's rough, after three it's precise to a few thousandths of a ppm. During the run, interim results use whatever is known so far. A warning appears if the estimate moves by more than 0.5 ppm from one block to the next, which can mean the clock isn't running evenly. Usually it settles; if the final analysis then reports a clock discontinuity, measure again. | `term.drift`, `term.interim-result`, `term.ppm` |
| `term.snr-source` | The proper SNR compares the blocks with each other: what differs between them is noise. After the first block there's only one, so einmessen estimates the noise from the quiet moment before the run instead (the ambient). That estimate assumes the noise stays the same and misses disturbances during the run. From block 2 on, the comparison between blocks takes over; with only two blocks it's still rough per frequency, so it's shown smoothed. The final SNR always comes from the blocks. In a continuous take it comes from how much the loops differ from each other (loop-to-loop variation), from the second loop on. | `term.snr`, `term.ambient-ref`, `term.block`, `term.cont-take` |
| `term.sample-rate` | Digital audio is a stream of values; the sample rate says how many per second (48 000 at 48 kHz). einmessen opens the device at its own rate (reported by the browser) and accepts 44.1, 48 or 96 kHz, as far as the safety profile allows; the strict profile allows 48 kHz only, and einmessen says so if your device runs at another rate. Set the rate in the system's audio settings (on macOS: Audio MIDI Setup → your device → Format). The filters are designed for that rate, and your playback system must run at the same rate, or their timing and frequencies are off. If the mic runs at another rate, the browser converts it automatically; einmessen then warns (mic resampled), because that conversion slightly affects the top octave. | `term.sample`, `ctl.open-audio`, `term.hz` |
| `term.base-latency` | Base latency is the delay the browser's audio engine adds between einmessen's audio graph and the output device's buffer, as reported by the browser (AudioContext.baseLatency, e.g. 1024 frames at 48 kHz). It's not measured by einmessen and doesn't include the device's own output latency. Measurements don't use it: einmessen measures the real end-to-end delay acoustically, per speaker, in every measurement (the arrival time). Only the live TF uses it, with the output latency, as a first guess that it then corrects. | `term.arrival`, `term.ms` |
| `term.discrete-channel` | An audio interface with several outputs can address each one separately. einmessen plays its test signal on exactly the outputs your routing names, never mixed or up-/down-mixed by the browser. That's how it measures each speaker on its own and later knows which filter belongs where. The number in “(3/16)” is how many outputs einmessen opens out of how many the device offers. | `term.channel-map`, `term.driver` |
| `term.channel-map` | einmessen only knows output numbers; the channel map (now: Speakers & routing) connects them to real speakers. Everything else (measurement, design, export) is per output, so a wrong map puts the wrong filter on a speaker. Check each output with Identify once, and swap if the answer doesn't match. The map is saved with the session. | `ctl.identify`, `term.driver` |
| `term.role` | A role is the job of a speaker: left, right, centre, sub (and later fill or delay speakers). einmessen uses it to choose defaults: the colour in all plots, the frequency range it judges the speaker in, and whether it's above or below the crossover. You can change the defaults later in the routing and the design. | `term.channel-map`, `term.speaker` |
| `term.input-processing` | Browsers clean up microphone audio for video calls: they cancel echoes, suppress noise and adjust the gain automatically. All of that changes the signal and would make the measurement wrong. einmessen asks the browser to turn them off and then checks what the browser reports (getSettings()). If any of them is still on, it refuses to open the mic and tells you; try another browser or mic in that case. | `ctl.input-device` |
| `term.sensitivity` | The Sens Factor tells how loud a given sound pressure appears in the mic's digital signal. einmessen uses it to turn dBFS into an estimated dB SPL (≈). The correction and the filters don't depend on it at all, because they work with relative levels. Until the SPL reading has been checked with a calibrator, it's marked ≈; it's as accurate as the file, usually within about ±1 dB for a measurement mic at its standard gain. | `term.spl-estimate`, `term.cal-file` |
| `term.uncalibrated` | Without the cal file, einmessen can't remove the mic's own deviations. Below about 2 kHz most measurement mics are flat enough that it hardly matters; in the top octave they can be several dB off, and the correction would then partly “correct” the mic. SPL readings stay in relative dBFS. Load the cal file for your mic's serial number when you can. | `term.cal-file` |
| `term.wav-float` | Each filter is stored as an audio file: the taps are its samples. 32-bit float means every number keeps about 7 significant digits, far more than any audio path needs, and values above 0 dBFS could be stored too (a cut-only filter never has any). einmessen never normalises the files: their level is part of the design, so don't let your playback system normalise them either. The file's sample rate is the session's; load it into a convolver running at the same rate. | `term.taps`, `term.convolution`, `term.sample-rate` |
| `term.metadata` | meta.json lists, per filter file, which driver and channel it is for, its latency, the gains to set, how inputs are summed, and every design parameter and measurement it was made from. A generator block records the einmessen version, the code commit (“unknown” when it can't be determined, with a flag if modified), the design-method version and the engine versions of the measurements. It's for software and for troubleshooting; the README.txt next to it says the same for people. Keep it with the WAV files: without it, nobody can tell later which filter belongs to which output. | `term.gains-statement`, `term.export-record` |
| `term.session-file` | The session file contains the devices and routing, every take with its results, the calibration, all design variants and the export records. Raw recordings of the active and pinned takes are included; with them, a later einmessen can re-analyse the measurements. Import it into einmessen on any computer to continue where you left off. It's the only copy outside this browser: clearing the browser's site data deletes the browser copy, so export one after every venue. | `term.autosave`, `term.pin-take`, `term.local-only` |
| `term.autosave` | There's no Save button: every change and every finished measurement is written to the browser's own database (IndexedDB) right away. The status bar shows when it last saved. The browser may delete this data when the disk is nearly full, unless it granted persistent storage, it's always deleted when you clear site data, and everything from a private window is deleted when that window closes. So export a session file for anything you want to keep. | `term.session-file`, `status.storage` |
| `term.dsp` | einmessen designs its filters with Python (numpy, scipy) running inside the browser through Pyodide. It loads the first time a design is needed, which takes a few seconds, and then stays ready until the page is reloaded. The status bar shows whether the code came from this computer (local, works offline) or from the internet (online). Only program code is downloaded; your measurements never leave the browser. | `status.dsp`, `term.local-only` |
| `term.gains-statement` | Part of the result lives in the filter files: correction, crossovers, delays and polarity. The rest is up to your playback system and chain: every gain between it and the speakers (amplifier knobs, faders) set as it was during measurement, how inputs are summed for each speaker (route gains), the sample rate, the same plugin latency on every driver path, and no extra delay, polarity or EQ on any of them. The make-up gain is optional: add it to get the loudness back, since the files only cut. The export's README.txt and meta.json both list the two parts, so you can tick them off while setting up. | `term.playback-must-provide`, `metric.makeup`, `term.feed-sum` |
| `term.playback-must-provide` | The list is in the README. Most important: keep every gain between your playback system and the speakers (amplifier knobs, faders) as it was during measurement; one amp knob 3 dB off moves that speaker 3 dB. Then: the route gains (how inputs are summed per speaker), the sample rate, the latency the filters add, the same plugin latency on every driver path, and no extra delay, polarity or EQ, because the filters already contain them. Make-up gain is optional. Check it once after loading the filters, then run Verify. | `term.gains-statement`, `term.feed-sum`, `term.verify` |
| `term.feed-sum` | A single sub playing L and R is designed for L + R. Many playback systems mix inputs by summing, some by averaging; averaging two inputs makes the sub 6 dB quieter than designed, which a listener notices at once. The export's sub-feed setting asks how your system does it and states the gain to add if it averages. Route gains other than 0 dB apply on top. | `term.shared-driver`, `ctl.sub-feed`, `term.db` |
| `term.export-record` | Each download stores a small record: the time, the design it came from, a fingerprint of the exported files, and the file names with their checksums. It stores no audio. When the design changes later (a re-measured position, a changed setting), a new export would differ, and the Export view says the files are older than the current design. The records are part of the session file. | `term.stale`, `term.session-file` |
| `term.preview` | Preview applies a variant's filters to pink noise inside einmessen and plays the result on the driver outputs, so you can hear the corrected system before loading anything into your playback system. The whole sound is calculated first and checked like every other test signal (level cap, ramp, stimulus limits). It isn't a replacement for your convolver: music input and live playback aren't part of it. | `term.offline-render`, `term.variant` |
| `term.offline-render` | For Preview, einmessen calculates the filtered sound completely before playing it, instead of filtering live. That way every safety rule (level cap, peaks, stimulus limits) is checked on the actual samples that will reach the speakers. The cost is a short wait before it starts, longer for long filters. | `term.preview`, `term.hard-cap` |
| `metric.preview-latency` | It adds two parts: the filter's own latency (its pre-delay, set by the variant) and the browser's output latency (reported by the browser; usually a few tens of ms, depending on the device). In your playback system only the filter part counts, plus that system's own buffers. Because Preview is rendered first, long filters don't stutter; they just take longer to prepare. | `metric.latency`, `term.pre-delay`, `term.ms` |
| `term.convolution` | An FIR filter (finite impulse response) is a list of numbers, the taps. To filter sound, a convolver multiplies the most recent input samples by the taps and adds them up, for every output sample. Done directly, a 57 600-tap filter (1.2 s at 48 kHz) needs 57 600 multiplications per sample; convolvers use FFT-based methods that need only a few hundred. The exported WAV files are exactly these taps, so any convolver (ReaVerb, CamillaDSP, a hardware processor) can use them. | `term.taps`, `term.wav-float` |
| `term.db-rel` | A dB value always compares with something. Without a calibrated mic, einmessen can't know the sound pressure, so its curves are in dB relative to an arbitrary reference (often the target or the average). The shape and the differences are meaningful: a dip of 6 dB is a dip of 6 dB. The absolute number isn't: 0 dB on such a plot doesn't mean silence or any particular loudness. | `term.db`, `term.db-spl` |
| `term.log-axis` | Hearing works in ratios: 100 → 200 Hz sounds like the same step as 1 → 2 kHz, one octave. A log axis gives every octave the same width, so 20–40 Hz is as wide as 10–20 kHz. That's how the curves match what you hear, and it keeps the bass readable, where rooms cause the biggest problems. Grid lines usually sit at 20, 50, 100, 200, 500 Hz, 1, 2, 5, 10, 20 kHz. | `term.octave`, `term.hz` |
| `term.ppm` | ppm = parts per million. Used for clock drift: the output device and the USB mic each have their own clock, and they never run at exactly the same speed. 10 ppm means they drift apart by 10 µs every second, 0.6 ms per minute: enough to smear a 33 s measurement if uncorrected. einmessen measures and corrects it. Typical 5–20 ppm; above 100 ppm is unusual and points to a faulty or unstable clock (a truly wrong rate, 44.1 instead of 48 kHz, would be about 88 000 ppm, and einmessen refuses it). Residual drift after correction should be ≈ 0. | `term.drift`, `term.residual-drift`, `term.ms` |
| `term.sample` | smp = samples: single audio values. At 48 kHz there are 48 000 per second, so one sample lasts 20.8 µs (at 96 kHz 10.4 µs). Delays and timing errors are often given in samples because the filters work in whole samples. One sample at 10 kHz is already 75° of phase (at 48 kHz), which is why einmessen cares about sub-sample timing. | `term.sample-rate`, `term.ms`, `term.hz` |
| `term.speaker` | A speaker is the box you carry and point at the audience. A passive box with one amplifier input is a single driver. An active 2-way box has separate amplifier outputs for woofer and tweeter, so it has two ways, each a driver with its own band and filter. The speaker card groups its ways, names them after the box (“Top L low”, “Top L high”) and keeps their shared crossover in one place. | `term.way`, `term.driver` |
| `term.way` | Multi-way speakers split the sound: the woofer plays the low part, the tweeter the high part, sometimes a midrange driver between them. If each part has its own amplifier channel, einmessen sees each one as a way and measures and filters it separately. Tweeters and mids must never get bass, so they always carry a stimulus limit; a tweeter's has to be confirmed by you before it can play, a mid's is set automatically. | `term.speaker`, `term.driver`, `term.stimulus-protection` |
| `term.stimulus-protection` | Test noise contains all frequencies, and bass can destroy a tweeter or overload a small speaker within seconds. So einmessen high-passes every test signal it sends to such a driver, below its stimulus limit. It's required for tweeters, mids and any driver whose lower crossover is at 500 Hz or above; any driver with a confirmed protection high-pass also gets one, even if it's marked full-range. For tweeters you confirm the value from the data sheet; mids get half their lower crossover automatically. The limit only protects einmessen's own test signals: for music, the driver needs a lower band edge (crossover or protection filter) in its exported filter. | `ctl.protection-hp`, `term.valid-band`, `term.protect-edge`, `ctl.stim-confirm` |
| `ctl.identify-heard` | After the short Identify burst you answer which speaker actually played. If it was the expected one, the output counts as checked. If it was another one, einmessen offers to swap the two outputs in the routing, so each way plays where it really is. If nothing played, check the amplifier, its input and mute, and the cable. If several played, something in the chain is splitting the signal; check the routing in your playback system. Renaming, moving or swapping a driver, or another device, resets its answer. | `ctl.identify`, `ctl.check-outputs`, `ctl.swap-outputs` |
| `ctl.check-outputs` | einmessen goes through the drivers one by one. For each it waits for your click (“Play output n”, or Skip), plays a short quiet burst on that output only, and asks what you heard. Nothing plays without a click, so you can walk to the speakers between bursts. “Nothing” keeps it on that driver until it plays. At the end it says “✓ Every output checked” or lists the skipped and flagged ones to check. | `ctl.identify`, `ctl.identify-heard` |
| `term.output-name` | Audio interfaces report outputs as numbers. Naming them after what's plugged in (“Amp 1 A”, “Sub amp”) makes it obvious when a route goes to the wrong place. Names are saved with the session. They don't change any measurement or filter. | `term.device-profile`, `term.channel-map` |
| `term.device-profile` | Not built yet. The plan: einmessen recognises an interface by the name the browser reports and, when you open it again, offers the output names and routings you saved for it. Applying a profile would only fill in the routing; outputs would still need Identify, because the speakers plugged in may have changed. Until then, output names and routing are saved with the session. | `term.output-name`, `ctl.template` |
| `ctl.guide-me` | Guide me asks what your system plays (stereo, with a centre, …), which speakers you have (full-range, 2-way, subs) and which outputs they're connected to. From the answers it builds speakers, ways, inputs, routes and example crossovers. Check the result like any template: outputs with Identify, protection limits and crossovers against the speakers' data sheets. | `ctl.template`, `term.speaker` |
| `ctl.view-speakers-matrix` | The Speakers view shows one card per box, with its ways, outputs, band edges and protection limits: easier when you start, or when you think in boxes. The Matrix view shows inputs as columns and drivers as rows, every route a cell: faster for many drivers or for checking the routing at a glance. Both edit the same data; a change in one appears in the other at once. | `term.speaker`, `term.route` |
| `term.live-coherence` | Coherence says how consistently the mic signal follows the test signal from frame to frame. 1 means everything the mic hears is the test signal; 0.5 means signal and noise are equally strong; 0 means only noise. It drops where room noise is strong (often the deep bass), where the response has deep dips, and where reflections or moving air make the response change. This live value uses 1.4 s frames; the measurement uses 11 s blocks, which average much more, so the same room gives a higher γ² there. einmessen corrects the small upward bias of short averages and shows nothing until at least 2 independent frames are in. | `term.coherence`, `term.live-tf`, `ctl.fade-coherence`, `ctl.tf-averaging` |
| `ctl.live-source` | Choose what the live measurement plays and looks at. “Driver” plays pink noise on one speaker's output, so you see that speaker alone, e.g. while you turn it or move the mic. “Input through playback system” plays pink noise into your playback system's input (e.g. L), so the signal passes your filters, crossover and all speakers of that input: with the exported filters loaded that's a continuous verify. In Driver mode the stimulus protection high-pass applies to tweeters and mids as usual. In Input mode the signal goes through your playback system, so its filters must be loaded: they're what protects the tweeters then, as in Verify. | `term.continuous-verify`, `term.live-tf` |
| `ctl.tf-averaging` | The live display is an average that slowly forgets the past. With 4 frames it reflects about the last 5.5 s; with 16 about 22 s. Short averaging shows changes quickly but looks noisy, especially in the bass and in a loud room; long averaging is smooth but takes a while to show a change. After a small disturbance the display is back to normal within about 30 s plus three averaging times. ∞ averages everything since the start: the cleanest result for a fixed setup, but it never recovers from a change, so use Reset averaging after moving the mic or changing a setting. | `term.live-tf`, `term.live-coherence` |
| `ctl.freeze-delay` | Sound needs time to reach the mic, and that delay makes the phase spin around rapidly with frequency, which is unreadable. einmessen therefore removes the delay it measures (the impulse-response peak) before drawing the phase. Normally it tracks that delay. Freeze keeps the current value: useful when you change something and want to see whether the timing moved, for example while adjusting a speaker's delay. The delay readout itself keeps showing the live value. | `term.phase`, `term.live-tf`, `term.arrival` |
| `term.reference-trace` | Freeze the current curve as a reference, change something, and see the difference live. A reference is a picture, not a measurement: it isn't used by the design, isn't part of a position, and doesn't have the quality checks of a proper run. It remembers its settings (averaging, smoothing), so compare like with like. | `term.snapshot`, `term.live-tf`, `term.rta` |
| `term.continuous-verify` | With the filters loaded in your playback system, einmessen feeds pink noise into one of its inputs (for example L) and shows the live response, against what the design predicted at that position. A good result follows the prediction within about ±1.5 dB per third-octave from 35 Hz to 12.5 kHz. The prediction exists only for positions you measured, so put the mic back on one of them; elsewhere, deviations below about 300 Hz are normal because room modes change with position. For a documented result use Verify mode, which runs a full measurement with a filters-loaded check first. | `term.verify`, `term.prediction`, `term.live-tf` |
| `metric.cut-only-trim` | Cutting a filter to its final length (windowing) can add tiny ripples, a few hundredths of a dB, that may poke above 0 dB where the correction is near 0. Instead of clipping those spots, einmessen lowers all filters of the set by the same small amount, so the cut-only rule holds exactly and the speakers keep their level relation. Usually 0. A trim of more than 0.5 dB is unusual and worth a look; more than 3 dB means something is wrong with the design and blocks the export. | `term.cut-only`, `metric.max-gain`, `term.windowing`, `term.db` |
| `ctl.spread-band` | σ (sigma) is the standard deviation: about two thirds of the measured positions lie inside the shaded band. Where the band is narrow (typically ±1–2 dB in the mids), every seat hears roughly the same and the correction helps everywhere. Where it's wide (often ±5 dB or more below 200 Hz), seats differ a lot because of room modes: the correction fits the average, and no filter can fix all seats at once. Compare with SNR: SNR says how clean a measurement is, the spread says how different the seats are. | `term.sigma`, `term.position-spread`, `term.snr` |
| `metric.measured-full-period` | This view includes everything the mic received during one full period of the test noise, including reverberation that arrives up to 1.4 s late. It shows the steady-state response, what you'd measure with continuous noise. The design uses a shorter window (−20 to +500 ms) because late reverberation can't be corrected by a filter; in reverberant rooms the bass therefore reads a bit higher here than in Design. | `metric.measured-design-window`, `term.ir` |
| `metric.measured-design-window` | The design cuts the impulse response to a window from 20 ms before to 500 ms after the arrival, with soft edges, before turning it into a frequency response. Reflections and reverberation later than that can't be fixed by a filter and would only add noise. So this “before” curve can differ slightly from Analyze's full-period view in the bass of reverberant rooms; that's expected, not an error. | `metric.measured-full-period`, `term.ir`, `term.ms` |
| `term.peak-hold` | Music changes constantly, so the live bars jump around. Peak hold remembers each band's maximum, which helps spot the frequencies that get loudest: a booming bass note, a sharp cymbal range, a feedback-prone frequency. It records momentary peaks of the averaged bars (with the chosen Fast/Slow averaging), not single samples. Reset it when you change something, otherwise old peaks stay on screen. | `term.rta`, `term.time-weighting` |
| `term.level-ladder` | Before the first measurement, einmessen turns each speaker up slowly, starting very quietly at −50 dBFS and rising 0.6 dB per second only as high as needed (until the speaker stands clearly, about 30 dB, above the room noise, or at most to the measurement level, never above the cap), while it listens at the mic. It listens only for its own test noise, so room rumble or music can't make it misjudge the speaker; once its test noise is detected, einmessen checks that the mic rises with the output, which it needs to confirm the level. It stops at once only if the mic gets too loud, its peaks get too high, or nothing arrives. A good ladder stays valid until you change the device or routing, or raise a trim; then it runs again. | `term.watchdog-trip`, `ctl.level`, `term.ladder-stale`, `term.dbfs-rms`, `term.db` |
| `term.expected-level` | While the ladder rises, einmessen records how the mic level follows the output level. From that it predicts the mic level at the measurement level. During every later playback it compares the real mic level with that prediction. A big jump above it means something in the chain changed (someone turned up an amp, a routing switched), and the watchdog stops at once. The prediction is an estimate (about ±1–2 dB). | `term.level-ladder`, `term.watchdog-trip` |
| `term.watchdog-trip` | The acoustic watchdog listens to the mic during every playback and stops instantly when: the mic peaks above −6 dBFS, its level stays above −25 dBFS for 300 ms (while the level is still rising, einmessen already stops at a −10 dBFS peak), it gets more than 10 dB louder than the ladder predicted, or the mic disappears or goes silent for 200 ms. These usually mean the chain changed (amp gain, routing) or the mic was unplugged. After a trip the ladder is out of date; check what changed, then run it again. | `term.expected-level`, `term.level-ladder`, `ctl.stop` |
| `term.ladder-stale` | A level ladder describes how loud the speakers are at the mic with the current setup. Anything that changes that (another device, different routing, a safety-policy change, a raised trim, a stimulus limit, a reload) makes it out of date; lowering a level or trim doesn't. Until it runs again, every output is limited to a quiet −50 dBFS and measurements are blocked. The chip says what changed. | `term.level-ladder`, `ctl.trim`, `term.dbfs-rms` |
| `term.valid-band` | A tweeter is never played bass: its test noise is rolled off below its stimulus limit, so its measurement says little well below it (the valid band starts at about two thirds of the limit, e.g. 67 Hz for a 100 Hz limit). einmessen dims that part of the curve and never corrects there. Where the signal-to-noise ratio is low, the curve is drawn faded instead. Near a crossover the test signal is already turned down by the stimulus limit, so if the signal-to-noise ratio there is too low, einmessen warns that the delay may be off. | `term.stimulus-protection`, `term.snr` |
| `term.profile-limit` | The safety profile is a fixed set of rules for what einmessen may play, where and how loud. The strict profile (used now) allows only outputs 1–3, pink noise, and at most −20 dBFS RMS (above −35 only with a fresh chain check), and requires a specific 16-channel device. You can still build a routing with more outputs, but blocked outputs are marked ⊘ and never play. Widening the profile isn't possible from inside the app. | `term.hard-cap`, `term.stimulus-protection` |
| `ctl.out-floor` | If a tweeter was ever set up on this output, einmessen keeps playing that output only high-passed, even after you change the speakers, in case the tweeter is still plugged in. Lower it only when you're sure nothing delicate is connected there. | `term.stimulus-protection` |
| `term.unverified-take` | A take is marked ◐ unverified when one of einmessen's checks on it couldn't be completed: for example a take with a single block, or a take stored by an older einmessen version. Its result is usually fine, but that check hasn't confirmed it. It's used in designs like any other take; the design lists the unverified takes it used. Measuring that position again, ideally in a quiet moment, would confirm it. | `term.take`, `term.clock-discontinuity`, `term.drift` |
| `warn.few-positions` | A correction from one or two points follows interference that only exists there (comb filtering between speakers, a single room mode). At other seats the correction can then make things worse. Measure 5–7 positions within about 50 cm of the head. | `ctl.pattern`, `term.mlp` |
| `warn.positions-recommended` | Every position hears the room a little differently: in the bass, moving a few tens of centimetres can change a room mode by several dB (in one test room up to 24 dB within 50 cm). The spatial average over several positions keeps what all seats share (the speaker and the room's broad character) and averages out what only one spot has. With 3–4 positions that works, but single points still pull the average; 5–7 spread within about 50 cm of the main listening position give a correction that fits the whole area. The default position pattern has 7. | `ctl.pattern`, `term.weighted-average`, `warn.few-positions` |
| `term.db-spl` | dB SPL = decibels of Sound Pressure Level, relative to 20 µPa, the quietest sound a young ear hears. Typical values: 30 dB(A) quiet room, 60 conversation, 85 loud (hearing risk over hours), 100 dB(A) a loud club, 120 pain threshold. Always read it with the weighting letter: dB(A) follows the ear (bass counts little), dB(C) shows bass, dB(Z) is unweighted. A measurement mic only gives dB SPL with its calibration; until einmessen has verified that, it shows ≈ dB SPL. | `term.weighting`, `term.spl-estimate` |
| `term.spl-estimate` | ≈ dB SPL = an estimate of sound pressure level calculated from the mic's calibration file (its Sens Factor). It's as accurate as that file, usually within about ±1 dB for a measurement mic at its standard gain; a different mic gain or a wrong file makes it off. A check with a 94 dB calibrator removes the doubt: put it on the mic, and einmessen takes its scale from the known tone. Until then the ≈ stays, and einmessen never uses dB SPL for safety. | `term.sensitivity`, `term.db-spl` |
| `term.slm-figure` | Sound-level figures are named by a letter code. L = level. Then the frequency weighting: A (like the ear at moderate levels, little bass), C (nearly flat, keeps the bass) or Z (none). Then how it's averaged: S = Slow (1 s), F = Fast (125 ms), eq = equivalent continuous level (the energy average over a period, written ,30 min or ,10 s; without a period: since reset), peak = highest instantaneous peak. So LAS is the A-weighted level right now (Slow), LAeq,30 min the A-weighted average over the last half hour (what noise rules use), LCpeak the loudest C-weighted peak (what hearing-safety rules cap). Compare figures of the same weighting; an A and a C figure differ by the bass content. | `term.weighting`, `term.time-weighting`, `term.leq` |
| `term.level-unit` | Two kinds of decibel appear. dBFS = decibels relative to digital Full Scale: 0 dBFS is the largest value the converter can represent, so all values are negative (−20 is loud, −80 is near silence). It describes the signal inside the computer, not the room. dB SPL = decibels of sound pressure relative to 20 µPa (the threshold of hearing): 30 dB(A) is a quiet room, 85 dB(A) loud, 100 dB(A) a loud club. The letter in brackets is the frequency weighting (A, C or Z). ≈ dB means the SPL is estimated from the cal file. Safety limits in einmessen are always in dBFS; dB SPL is for reading the room. | `term.dbfs-rms`, `term.db-spl`, `term.weighting`, `term.db` |
| `term.rms` | RMS = Root Mean Square: square every sample, average, take the square root. The result tracks the energy of the signal, which is close to how loud it sounds, so meters and the test-signal level use it. Peaks are higher than RMS: pink noise peaks about 12–14 dB above (einmessen's test noise is capped at 14), music roughly 8–20 dB, loud masters at the low end. That gap (the crest factor) is the headroom you need above the RMS level to avoid clipping. | `term.peak`, `term.dbfs-rms` |
| `term.peak` | Peak = the highest single sample value in a short time window (meters hold it about 1 s). In dBFS, 0 is the digital maximum; reaching it clips the signal and corrupts a measurement, so the mic's peaks should stay below about −10 dBFS (the level ladder flags them there, and the watchdog stops any playback at −6 dBFS). Peak ≠ loudness: a click has a high peak but almost no energy. LCpeak is the sound-pressure version (C-weighted) used by hearing-safety rules. | `term.rms`, `term.clipping`, `term.lcpeak` |
| `term.lr-order` | LR = Linkwitz-Riley, a crossover filter type; the number is the order. LR2 = 12 dB per octave, LR4 = 24, LR8 = 48. Higher order = steeper: the drivers overlap less around the crossover, each is protected better, but steep filters have more phase rotation (or, as zero-phase, more pre-ringing). LR filters have the useful property that the low and high halves sum to a flat magnitude at the crossover, with the same frequency, order and phase type (LR2 needs one side inverted). LR4 is the common choice for crossovers, LR8 for a sub's subsonic high-pass. | `term.crossover`, `term.db-per-oct`, `term.db` |
| `term.hp-lp` | HP = high-pass filter: passes the highs, cuts below its corner frequency. LP = low-pass filter: passes the lows, cuts above. A crossover uses an LP on the lower driver and an HP on the upper one at the same frequency. A protection HP (⛨) on a sub removes energy below what it can play (e.g. 22 Hz); a tweeter's stimulus limit is a protection HP on the test signal. The slope (dB/oct) says how fast it cuts. | `term.crossover`, `term.protect-edge`, `term.lr-order` |
| `term.oct-fraction` | 1/n oct = bands or smoothing 1/n of an octave wide. An octave is a doubling of frequency; 1/3 octave gives about 31 bands from 20 Hz to 20 kHz (the classic RTA view), 1/6 and 1/12 show more detail, 1/24 and 1/48 very fine detail. Smoothing averages each point over such a band. Var = variable: fine in the bass (1/24 oct, where room modes are real and fixable), broad above 2 kHz (1/3 oct, where detail changes with every head movement). Narrower isn't more accurate, only more detailed. | `term.octave`, `term.smoothing`, `term.var-smoothing` |
| `term.tau` | τ (tau) = time constant of an exponential average: roughly how long the average “remembers”. After one τ a sudden change is about 63 % visible, after three τ about 95 %. In the live TF τ is counted in noise periods (4 periods ≈ 5.5 s at 48 or 96 kHz, 5.9 s at 44.1 kHz); in the SPL meter the time weighting is the τ (Slow 1 s, Fast 125 ms). Larger τ = steadier but slower. | `ctl.tf-averaging`, `term.time-weighting` |
| `term.hz` | Hz = hertz, cycles per second; kHz = kilohertz, 1000 Hz. It's the pitch of a sound: 20–60 Hz is deep bass (felt more than heard), 60–250 Hz bass, 250 Hz–2 kHz midrange (voices), 2–6 kHz presence, 6–20 kHz air and cymbals. Wavelength = 343 m/s ÷ frequency: 34 cm at 1 kHz, 7 m at 50 Hz, which is why bass behaves so differently in rooms. | `term.octave` |
| `term.ms` | ms = millisecond, a thousandth of a second; s = second. Sound travels about 34 cm per millisecond, so 1 ms of delay between two speakers is like one of them being 34 cm further away. Typical: delays between drivers 0–20 ms, live latency budget ≤ 10 ms, DJ filters up to 500 ms latency. | `term.relative-delay`, `metric.latency` |
| `term.re-ref` | re = relative to. “+0.6 ms re L” means this driver's sound arrives 0.6 ms after L's; negative means earlier. The reference (here L) is the timing-reference driver of the run, so its own value reads “reference”. Comparing relative values is meaningful even though absolute arrival times include unknown system delays. | `term.relative-delay`, `term.timing-reference` |
| `term.db-per-oct` | dB/oct = decibels per octave: how steeply a curve or filter changes from one octave to the next. A target tilt of −1 dB/oct is gentle (−10 dB over the whole audible range); a crossover slope of 24 dB/oct (LR4) is steep: one octave beyond the corner the signal is 24 dB quieter. Speakers roll off naturally at 12–24 dB/oct below their range. | `term.lr-order`, `term.tilt` |
| `term.sigma` | σ (sigma) = standard deviation: the typical distance of the values from their average. About two thirds of the positions lie within ±σ. In Analyze, the spread band shows ±σ of the measured positions around the average: narrow means all seats hear about the same, wide (often in the bass) means seats differ and one filter can only fit them on average. | `ctl.spread-band`, `term.position-spread` |
| `ctl.channel-visible` | Use it to reduce clutter when many speakers are measured: hide the ones you're not looking at right now. Hidden channels stay in the spatial average, the quality figures and the design; nothing is recalculated. To look at one speaker alone, use Solo (S) instead of unticking the rest. | `ctl.solo` |
| `ctl.solo` | A quick way to look at one speaker on its own without unticking all the others one by one, e.g. to judge the sub's response without the mains on top. Clicking S on another speaker switches to that one; clicking it again shows everything. The design and the averages aren't affected: it only changes what you see. | `ctl.channel-visible` |
| `ctl.position-visible` | Untick a position to see how the average changes without it, or to compare positions. This doesn't change the design: the design uses all positions that aren't excluded in Measure, unverified ones included. Typical use: hide a position you suspect is an outlier and see whether the average moves much. | `term.spatial-average` |
| `ctl.position-quick` | Shortcuts for ticking groups of positions at once. Comparing “Cluster” with “Wide” shows whether the bass at the head differs from the rest of the area; if it does, “Bass from head cluster” in Design may help. | `term.cluster`, `term.weighted-average`, `term.mlp` |
| `ctl.individual` | The average and the spread band summarise; the individual curves show every position as measured. Hover a curve to see its name. Many crossing thin lines in the bass are normal (room modes differ by position). | `term.spatial-average`, `ctl.spread-band`, `term.mlp` |
| `ctl.time-preset` | Presets for the time axis of the impulse response and ETC. “Arrival” zooms in on the first milliseconds (direct sound, polarity, relative delay between speakers), “Room” shows reflections and the decay the design uses, “Full” the whole measured period (about −0.2 to +1.17 s around the arrival; from −0.6 s with long filters in the chain). | `term.ir`, `term.etc`, `term.ms` |
| `ctl.readout` | The box next to the cursor lists each curve's value at that frequency, so you can read exact numbers instead of estimating from the plot. With individual positions on, it shows the range (lowest … highest). The same values appear in the inspector on the right. | `term.snr`, `term.position-spread` |
| `ctl.polarity` | The engine looks at the sign of the main peak of the impulse response. Below 70 % confidence (common for subs, whose peak is wide and rounded) it says ambiguous. An unexpected “inverted” on a main speaker is worth checking at the amp or speaker terminals. The design doesn't use this value; it finds the best sub polarity with its alignment scan. | `term.polarity`, `term.ir` |
| `ctl.legend-chip` | Each chip stands for one group of curves (e.g. “L avg” = the spatial average of the left speaker). Clicking it is the fastest way to declutter a crowded plot; Alt+click keeps only that group. The colour and line style match the speaker everywhere in the app, so the same chip means the same speaker in Measure, Design and the dock. | `ctl.channel-visible` |
| `ctl.plot` | All frequency plots share one cursor and zoom, so zooming one zooms the others. The axes keep their units (Hz, dB, ms, °). If a curve seems to be missing, it may be hidden in the legend or faded because of low SNR. | `ctl.range-preset`, `ctl.readout` |
| `ctl.plot-tab` | einmessen never squeezes a plot below a readable height. When there isn't room, less important panels (phase, group delay) become tabs. Enlarge the window or collapse the dock to a strip to see more at once. | `ctl.dock-size` |
| `ctl.range-preset` | Quick zooms on the frequency axis. “Sub” for the sub's range and room modes, “XO” for the crossover region between sub and mains, “Mains” for the main speakers. Double-click a plot to go back to the preset. | `ctl.plot`, `term.crossover`, `term.hz` |
| `ctl.safety-item` | The before-any-sound checklist makes sure the chain is safe: the amplifiers at a safe gain, a limiter if you have one, and nobody right next to a speaker. einmessen can't check these itself. The safety check counts for this page load only; reloading or changing the device asks again. | `ctl.safety-check`, `term.direct-output` |
| `ctl.mic-meter` | The meter shows what the mic is picking up right now, over the last ~85 ms, updated 10 times a second. The bar is the RMS level (average power), the thin tick the highest peak. Marks show the recorded room noise and the clip limit. During a measurement it should sit clearly above the room-noise mark without touching the red. Its readings fluctuate by a dB or two on noise; that's normal. | `term.rms`, `term.peak`, `term.room-noise` |
| `ctl.level-step` | Quick buttons to adjust the test level in known steps: −6 dB halves the amplitude, +3 dB doubles the power. The arrow keys do ±1 dB (Shift ±3 dB) when the field is focused. The cap always applies, and nothing plays because you changed the level. | `ctl.level`, `term.db` |
| `ctl.restore-level` | A reload often means something went wrong, so einmessen comes back at a quiet level instead of the last one. If you want the previous level again, click Restore. It still respects the cap, and you'll hear it only when you start something. | `ctl.level` |
| `ctl.effective-level` | The level you set applies to all channels; each channel's trim then lowers it individually. The effective level is the result, per channel, in dBFS RMS. Before a valid level ladder every channel is held at −50 dBFS regardless; after the ladder the effective level applies. | `ctl.trim`, `term.level-ladder` |
| `ctl.at-rig` | Normally every playback starts quietly and ramps up at 0.6 dB per second, which gives you time to react if something is wrong. If you're right at the rig, watching and ready to press STOP, you can tick this to skip the ramp for levels the ladder already confirmed for the same speakers playing together, which saves time. It applies to this safety check only and is never stored. | `term.ramp`, `ctl.stop` |
| `ctl.close-audio` | Closing audio frees the interface and the mic for other apps. Everything stops immediately (like STOP), output is disabled, and the live meters go blank. Your session data stays. To continue, open audio again and run the safety check; the level ladder will need to run again. | `ctl.disarm`, `ctl.stop` |
| `ctl.disarm` | Unlike Close audio, the devices stay open and the live spectrum and SPL keep running; only playback is blocked. To play again, run the safety check. Any running playback stops when you disable output. | `ctl.safety-check`, `ctl.close-audio` |
| `ctl.safety-check` | einmessen won't send any sound until you confirm, in the room, that the chain is safe. The check is asked again after every reload, device change or audio reopen, because any of those can mean a different chain. After the safety check, the level ladder is the next step. | `ctl.safety-item`, `term.level-ladder` |
| `ctl.safety-confirm` | Confirming the checklist arms the safety layer for this page load. Every sound still needs its own labelled start button, ramps up from quiet, and stays under the cap and the safety profile. If you change the device or reload the page, you'll be asked to confirm again. | `ctl.safety-check` |
| `term.ramp` | einmessen never jumps to the set level. Each playback (Identify, ladder, measurement, live TF) starts at −50 dBFS, lower when several speakers start together, and rises by 0.6 dB per second. Going from −50 to −35 takes about 25 s; up to −20 dBFS up to 50 s. The countdown includes this ramp. If you've ticked “I'm at the rig” and the level was already confirmed by a ramp, it may start directly. | `ctl.at-rig`, `term.fade`, `term.level-ladder`, `term.dbfs-rms`, `term.db` |
| `term.chain-attestation` | Above −35 dBFS the test signal gets loud enough that a changed amp or DAW setting could be dangerous. So a start above −35 needs a confirmation that the chain is still at its safe setting: either the automatic check of the test rig, or you clicking “I have just checked the amplifier chain”. For a sequence (the level ladder, then its measurements and positions on the same outputs) one confirmation covers all of it, until a stop, STOP, disabling output, or a device, routing or mic change. A single start outside a sequence, such as a live TF, needs it within the 60 seconds before and uses it up. | `term.hard-cap`, `ctl.chain-checked`, `term.dbfs-rms` |
| `ctl.chain-checked` | Click this only after you've looked at the chain: amplifier knobs, DAW or mixer faders and any processor at the settings you know are safe. For a sequence (the level ladder, then its measurements and positions on the same outputs) it covers all of it, until a stop, STOP, disabling output, or a device, routing or mic change. A single start outside a sequence, such as a live TF above −35 dBFS, needs it within the 60 seconds before and uses it up. einmessen can't see your amps, so this confirmation is what keeps a forgotten fader from turning the louder test level into an accident. Automated tests never use it; they rely on the rig's own check. | `term.chain-attestation`, `ctl.stop` |
| `ctl.mic-permission` | Browsers only reveal device names and allow recording after you allow microphone access for this site. einmessen uses the mic only for measuring, the live spectrum and the SPL meter; the audio stays in your browser. If you blocked it by mistake, allow it again in the address bar's site settings and reload. | `ctl.input-device` |
| `ctl.output-device` | einmessen plays its test signal only on the device you choose here, on the outputs your routing names. Pick the interface whose outputs go to your amps (or, in a DAW setup, the virtual device the DAW listens to). If the device disappears or isn't the one you chose, einmessen stops and refuses to play rather than using another. | `term.discrete-channel`, `term.direct-output` |
| `ctl.input-device` | The input is what einmessen listens with. A measurement mic (omnidirectional, with a calibration file) is required for meaningful results. If it's an XLR mic on an interface, choose the interface and the right input channel. einmessen refuses inputs it can't use as a measurement mic (e.g. reading the very channels it plays to, which would feed back) and says why. | `ctl.input-channel`, `term.cal-file`, `term.input-processing` |
| `ctl.input-channel` | Some devices deliver more than one input channel. Choose the one the mic is on; if unsure, pick 1, open audio and watch the mic meter while you speak near the mic: it should move clearly. If it doesn't, try channel 2. | `ctl.input-device`, `ctl.mic-meter` |
| `ctl.list-devices` | The browser keeps a list of audio inputs and outputs. If a device you just connected doesn't appear in the selects, click this. Device names only show after microphone access is allowed; before that devices are listed as “Unnamed device”. | `ctl.mic-permission` |
| `ctl.open-audio` | einmessen opens the output device (all its channels, kept separate) and the mic with the browser's call processing turned off, at the device's own sample rate. It checks that it really got the devices you chose. If something doesn't fit (wrong rate, processing still on, a different device), it says what and how to fix it instead of opening. | `term.sample-rate`, `term.input-processing`, `ctl.safety-check` |
| `ctl.channel-on` | In the older channel map, each output of the device had an on/off switch, and only enabled outputs were measured and got filters. Speakers & routing replaces it with speaker cards; this switch remains for sessions created before that. Switching an output off doesn't delete its measurements. | `term.channel-map`, `term.profile-limit` |
| `ctl.channel-max` | einmessen measures several speakers at once with a mathematical pattern (Hadamard) that separates them afterwards. Up to 7 speakers fit in one run: up to 3 take a 4-step pattern (about 11 s per block), 4–7 an 8-step pattern (about 22 s per block). With more, it needs several runs per position, each including the timing-reference speaker. The safety profile can limit the count further (strict: outputs 1–3). | `term.multi-noise`, `term.timing-reference` |
| `ctl.channel-name` | Names appear everywhere: in legends, the position and routing lists, the export file names and the metadata. Changing a name later doesn't change any measurement or filter; it's only a label. Avoid characters your playback system can't use in file names. | `term.role` |
| `ctl.channel-group` | Speakers in the same group are exported as one multichannel WAV (e.g. FIR_DJ_Mains.wav with L and R). Pick names that make sense in your playback system. The design keeps one target level for connected speakers, so sub and mains meet at the same level. | `term.driver-group`, `term.level-group` |
| `ctl.show-all-channels` | Large interfaces have many outputs; einmessen shows the first ones by default to keep the list short. Expand it to assign speakers to higher outputs. Outputs the active safety profile doesn't allow are still shown, marked as blocked, so you can plan the routing; they just won't play. | `term.profile-limit` |
| `ctl.load-cal` | The file usually comes from the mic manufacturer's website, named after the serial number, often with “0°” or “90°”. einmessen reads its frequency/dB pairs and the Sens Factor line, shows a small curve to check, and applies it to everything measured afterwards. | `term.cal-file`, `term.orientation` |
| `ctl.spl-reset` | Leq and the peak hold accumulate since the last reset. Resetting starts both again, e.g. to see the average of the next song only, or of a whole set. The current level (LAS) isn't affected, and an accidental reset can be undone for 10 seconds. | `term.leq`, `term.lcpeak`, `term.slm-figure` |
| `ctl.spl-slot` | The SPL block shows one figure large (readable from across the room) and the other two small. Click the big number to cycle through LAS (level now, slow), LAeq (average since reset) and LCpeak (loudest peak). The dashboard remembers its own choice. | `term.slm-figure`, `term.leq`, `term.lcpeak` |
| `ctl.spl-unit` | The unit line always says what the number means: A/C/Z = frequency weighting, Slow/Fast = averaging, dBFS = relative to digital full scale (no calibration), ≈ dB = estimated SPL from the cal file, dB = SPL checked with a calibrator. Changing it here changes it everywhere (dock and dashboard). | `term.level-unit`, `term.weighting`, `term.time-weighting` |
| `ctl.measure-mode` | Measure runs the full multi-noise measurement at the selected position and stores the result as a take: that's what the design uses. Live shows a continuously updated response of one speaker or input, for trying things out (moving the mic, changing a setting); nothing is stored. Verify measures through your playback system with the designed filters loaded and compares the result with the prediction, to check that the filters work as intended. Verify takes are kept separate and never feed a design. | `term.multi-noise`, `term.live-tf`, `term.verify` |
| `ctl.verify-filters-loaded` | Verify plays test noise into your playback system's inputs and relies on that system to apply the filters you exported, including its crossovers, which protect the tweeters. einmessen can't see inside your system, so it asks you to confirm. It also checks at a quiet level first (−50 dBFS): if the response doesn't match what the filters should produce, it stops and asks you to confirm again. Untick it whenever you change or bypass the filters. | `term.verify`, `term.prediction` |
| `ctl.verify-feed` | For a normal measurement einmessen drives each speaker directly. For Verify it plays the role of your music source instead: it sends test noise into the inputs of your playback system (for example a DAW or a speaker processor), which then applies the filters and routes to the speakers. The feed map says which output reaches which input. An output that's also a tweeter's direct output can't be used as a feed, because it would get full-band noise. | `term.verify`, `ctl.verify-filters-loaded` |
| `ctl.verify-together` | When two speakers play the same noise, their sound reaches the mic at slightly different times, and at one position that creates a comb of narrow peaks and dips in the treble. That's real but position-specific, and it would make the comparison with the prediction look worse than the filters are. So Verify measures each input on its own by default. Turn it on to check how the whole system sums at that seat. | `term.verify`, `term.null` |
| `ctl.verify-start` | Verify checks the finished filters in real life. With the filters loaded in your playback system, einmessen measures at a position you already measured for the design and compares the result with what the design predicted there, band by band. It also checks the timing between sub and mains (within ±0.25 ms) and the polarity. Deviations below about 300 Hz are normal if the mic isn't exactly at the measured spot. Verify only runs with someone present (it's refused in automated runs). | `term.verify`, `term.prediction`, `ctl.verify-filters-loaded` |
| `ctl.room-noise` | Records 10 seconds of what the mic hears with everything silent: air conditioning, traffic, fans. einmessen stores it per third-octave band and as an A-weighted level, and uses it to show how far the test signal stands above the noise and to hide bands that are too close to it in the mic − programme view. Make the room as quiet as it will be during measuring (music off, nobody talking). It refuses to record while anything plays. | `term.room-noise`, `term.snr` |
| `ctl.position` | Each position is one place where you put the mic. Select it before starting a run; the take then belongs to it. Positions are usually measured in the pattern's order: the main listening position first, then the cluster around the head, then the wider points. A position can be renamed, tagged as cluster, excluded from the average, or deleted via its menu. Measure all positions with the mic at ear height and pointing the same way. | `term.mlp`, `term.cluster`, `ctl.pattern` |
| `ctl.pos-menu` | Rename to note where the position really is (useful when you measure again later). Set as MLP to mark the main listening position. The cluster tag puts it into the bass average around the head. Exclude keeps the take but leaves it out of averages and designs, for example when you suspect someone stood next to the mic. Delete removes the position from the session. | `term.mlp`, `term.cluster`, `ctl.pos-exclude` |
| `ctl.pos-rename` | Positions matter again later: a re-measurement or a Verify run is only comparable if the mic is back on the same spot, within a few centimetres. Write down where it was relative to something fixed (the main listening position, a chair, a mark on the floor), its height and which way it pointed. | `ctl.position`, `term.verify` |
| `ctl.pos-exclude` | Excluding is reversible: the take stays in the session and can be shown in Analyze, but the spatial average and every design ignore it. Use it when one position looks odd (a much louder or quieter result, a strange dip) and you want to see whether the design changes without it. If you're sure it was a mistake, measure that position again instead. | `term.spatial-average`, `ctl.pos-menu` |
| `ctl.pos-delete` | Deleting removes the position from the list and its measurement from every average and design. Designs computed with it become out of date. Use it for positions you set up by mistake; for a position you want to keep but not use, exclude it. | `ctl.pos-exclude` |
| `ctl.add-position` | The pattern covers a typical listening area: the head, a cluster around it, and wider points 40–50 cm away. Add positions for places that also matter, such as a second seat or a mixing position. Every added position counts in the spatial average with the same weight, so add only places where people really listen. | `ctl.pattern`, `term.spatial-average` |
| `ctl.pattern` | A good room correction needs several positions: one point alone is dominated by interference that only exists there. The default pattern has 7 points. First the main listening position (MLP, ★). Then 4 points 10 cm left, right, in front and behind it (the cluster, ◎), which describe the bass at the head. Then 2 points 40–50 cm away, which describe the wider area. All at ear height, mic pointing the same way. 5–7 positions are recommended; fewer than 3 give a warning. | `term.mlp`, `term.cluster`, `term.spatial-average`, `warn.few-positions` |
| `ctl.measure-start` | Starts a run at the selected position: about 33 s of test noise on all speakers (3 blocks), preceded by a slow ramp-up (−50 dBFS rising 0.6 dB/s, about 25 s to −35) and a short silent moment that records the room noise. During the run, the run monitor shows the mic and each speaker's interim result. Keep the room quiet and stay away from the mic (use the start delay). At the end, einmessen analyses the recording and grades the take; you then keep it or redo it. | `term.multi-noise`, `term.run-monitor`, `ctl.start-delay`, `ctl.blocks` |
| `ctl.blocks` | Each block is about 11 s and gives a complete result for every speaker. More blocks average the room noise down and make the quality figures more reliable. 3 is the default; use 5 in a noisy room or when the sub's bass is hard to get above the noise. With a single block there's no second one to compare, so einmessen can't check for clock slips and marks the take unverified. | `term.block`, `term.snr`, `term.unverified-take` |
| `ctl.keep` | After a run einmessen shows its grade. Good runs are kept automatically after 3 seconds unless you choose otherwise; usable, poor or unverified runs wait for your decision, and starting the next measurement keeps them (you can delete a take later in its ⋯ menu). Keeping replaces the position's previous take (whose raw recording is dropped unless pinned). An invalid run has no curves; keeping it stores it as a record, and the position's active take stays as it was. If a run looks worse than the previous one, redo instead. | `ctl.redo`, `term.unverified-take`, `term.pin-take` |
| `ctl.redo` | The run is thrown away and the same position is selected, ready for a new start. Check first what went wrong: a noise during the run, someone near the mic, a clipped input, a level that's too low. The grade and its notes usually say which. | `ctl.keep`, `ctl.discard` |
| `ctl.discard` | Nothing from this run is stored, and the position keeps whatever take it had before. Unlike Redo, it doesn't select the position again, so you can move on to another position or change something first. Use it when you know the run is wrong regardless of its grade, for example because the mic was in the wrong place or a speaker was switched off. | `ctl.redo`, `ctl.keep` |
| `ctl.measure-warning` | The measurement engine reports anything unusual it noticed: low signal-to-noise, a possible clock slip, a decay longer than the measuring window, an ambiguous arrival, and so on. Each message has a fixed code, so it can be looked up and reported. Most are notes, not errors; the grade says whether the take is usable. | `term.snr`, `term.clock-discontinuity` |
| `nav.dashboard` | The dashboard is the monitor dock, enlarged to fill the window. It shows the big sound-level figure (readable from across the room), the live spectrum of what the mic hears, the response the current work is about, the safety and level status, and the measured positions. Nothing on it starts sound, so it's safe to leave open. Press 0 to open it; keys 1–5 take you to a view (with a session open and no dialog open, not while typing). In Learning mode each panel has a one-line caption saying what it shows. | `term.monitor-dock`, `term.spl`, `term.rta` |
| `nav.setup` | Setup is where einmessen learns your rig: which interface plays to the speakers and which mic listens, which output feeds which speaker (Speakers & routing), the mic's calibration file, the safety checklist, the level ladder that finds a safe test level, and a recording of the room noise. Work from top to bottom; each section says what's missing. When everything is done, “Ready to measure” takes you to Measure. Nothing here plays sound unless you start it. | `ctl.safety-check`, `term.level-ladder`, `term.cal-file` |
| `nav.measure` | At each mic position einmessen plays pink noise on all speakers of the run at once and separates them afterwards, so one Start measures every speaker. The list on the left holds the positions; the guidance card says where to put the mic next. Each take gets a grade (good, usable, poor or invalid) from its signal-to-noise ratio and its checks; takes where one check couldn't be completed are marked unverified and still used. Spread the positions over the area where people listen; the main listening position comes first; with “Bass from head cluster” it also decides the bass. Live mode shows a continuous transfer function for trying things out. | `term.multi-noise`, `term.take`, `term.snr`, `term.mlp`, `term.live-tf` |
| `nav.analyze` | Analyze shows the measurements in detail: the frequency response (how loud each frequency arrives), the phase, the group delay (how late each frequency arrives), the impulse response (the pattern of echoes over time) and the signal-to-noise ratio. You can view one position, the average, or all positions on top of each other. Nothing here changes the measurements. If one position looks very different from its neighbours, measure it again in Measure. | `term.magnitude`, `term.group-delay`, `term.ir`, `term.snr` |
| `nav.design` | From the measurements einmessen calculates one filter per speaker: crossovers, timing alignment and a cut-only room correction, as FIR filters (finite impulse response: the kind of filter a convolver plays). A variant is one complete set with its own settings; the templates DJ, DJ low latency and Live are starting points for different uses. The prediction shows how the system should respond with the filters loaded. Change a setting and the variant is recalculated, right here in the browser. | `term.variant`, `term.cut-only`, `term.prediction`, `term.convolution` |
| `nav.export` | Export writes each chosen variant as a zip: WAV files with the filters (32-bit float, at the session's sample rate), a meta.json with every setting, and a README.txt that says what your playback system must do (the gains to set, how the inputs are summed for each speaker, the latency; and that no extra delay or EQ is added). Load them into a convolver, for example ReaVerb, CamillaDSP or a hardware processor, then run Verify to check the result. The session file is separate: it keeps all measurements, so you can redesign later. | `term.wav-float`, `term.session-file`, `term.verify` |
| `ctl.guidance` | Learning mode is for when you're new to einmessen or to room measurement. It shows the first sentences of each explanation directly in the tooltip, adds a caption under every plot saying what to look at, and adds a plain verdict to results. Pro leaves that out to keep the screen dense; the explanations are still one ? away. Switching never changes a measurement, a filter or a default. | `term.learning-mode`, `ctl.help` |
| `ctl.session-menu` | einmessen keeps one session per venue (or per setup). It's saved automatically in this browser after every change. From this menu you can rename it, start a new one, open a recent one, export it as a session file (to keep it safe or move it to another computer), import one, or delete it. Deleting can't be undone, so export first if you might need it again. | `term.session-file`, `term.autosave` |
| `ctl.help` | The help panel has three parts. The glossary lists every term einmessen shows, with the short line and the long explanation, and is searchable. The guides walk through typical jobs step by step. Shortcuts lists the keys: 0–5 for the views, Space for STOP while something plays, \ for the dock size, [ and ] for the side panels, ? for help, Esc to close, Ctrl/Cmd+E to go to Export, Ctrl/Cmd+S to export the session file. Nothing in the help panel plays sound or changes your session. | `ctl.help-tab`, `ctl.glossary-search`, `term.learning-mode` |
| `ctl.new-session` | A new session starts empty: no devices chosen, no speakers, no measurements. Give it a name (usually venue and date), then work through Setup. Earlier sessions stay in this browser, listed on the start screen, and you can switch back at any time. Even with the same speakers as before you need to measure again in a new room: the room is part of every measurement. | `ctl.session-name`, `term.session-file` |
| `ctl.session-name` | The name is only a label: changing it changes no measurement or filter. It's used in the session list on the start screen, for the session file's name and for the filter downloads. Avoid characters some systems can't use in file names, such as / or :. You can rename the session at any time from the Session menu. | `ctl.rename-session`, `ctl.session-menu` |
| `ctl.continue` | einmessen saves after every change and every completed measurement, in this browser's storage. Continue opens the most recent session. Audio devices aren't opened automatically: for safety you open them again in Setup and do the safety check again, and the level ladder runs again. | `term.autosave`, `ctl.safety-check`, `term.ladder-stale` |
| `ctl.open-session` | The start screen lists every session saved in this browser, with its name and date. Opening one loads its devices, speakers, measurements and designs. As with Continue, audio isn't opened automatically and the safety check is asked again. Sessions saved in another browser or on another computer don't show up here: move them with a session file. | `term.session-file`, `ctl.continue` |
| `ctl.close-session` | Closing a session takes you to the start screen, where you can open another session or start a new one. There's no Save button because einmessen saves continuously. To keep a copy outside the browser, or to move it to another computer, export a session file first: clearing the browser's site data would delete the saved sessions. | `term.autosave`, `term.session-file` |
| `ctl.delete-session` | Deleting frees the browser storage the session uses (each recording takes a few megabytes). Filter files and session files you downloaded earlier aren't affected: they're separate files on your computer. If you only want the session out of the way, closing it is enough. | `term.session-file`, `ctl.close-session` |
| `ctl.rename-session` | Use it when the venue or date in the name is wrong, or to tell two sessions of the same venue apart (e.g. “Club, small room” and “Club, main room”). New exports use the new name; files you downloaded before keep their old names, so rename or delete those yourself if they could cause confusion. | `ctl.session-name` |
| `term.local-only` | einmessen is a web page that does all its work on your computer: it plays and records through the browser's audio system, analyses in JavaScript and designs filters with Python running inside the browser (Pyodide). Your recordings and settings are kept in the browser's own database (IndexedDB) and are never sent anywhere. The flip side: clearing the browser's site data, or working in a private window, deletes them. Export a session file for anything you want to keep. | `term.dsp`, `term.autosave`, `term.session-file` |
| `ctl.collapse-rail` | The left panel holds the list the current view works with: positions in Measure and Analyze, variants in Design. On a small screen or a projector you may want the plots wider. Collapsing only hides the panel; its content and your selection stay as they are. Press [ again to bring it back. | `ctl.collapse-inspector` |
| `ctl.collapse-inspector` | The inspector is the panel on the right with the details and settings of whatever is selected, for example a run's parameters in Measure or a variant's design parameters in Design. Hide it when you only want to look at the plots; press ] again to bring it back. Hidden settings keep their values. | `ctl.collapse-rail` |
| `ctl.guide` | The guide reads the state of your session (devices open? routing confirmed? safety checked? enough positions?) and shows the one next step, for example “Load the mic's calibration file”. Its button takes you to the right view, where you do the step yourself; nothing starts by itself. In a window less than 700 px tall it's the “Next ▸” button in the top bar. It's a shortcut, not a requirement: you can do things in any order the views allow. | `ctl.guide-dismiss`, `term.learning-mode` |
| `ctl.guide-dismiss` | Hiding the guide removes only the strip that names the next step. Safety checks, blocked buttons and warnings work exactly the same, because they don't depend on the guide. It stays hidden, also in other sessions, until you reload the page. | `ctl.guide` |
| `ctl.dismiss` | Messages and warnings in einmessen say what happened and what to do next. Dismissing one only clears it from the screen. If the cause is still there, for example a take that is still poor or a level ladder that is still out of date, the matching grade, status or blocked button stays, and the message can appear again on the next attempt. | `ctl.close-dialog` |
| `ctl.close-dialog` | A dialog asks for a decision or shows details on top of the current view. Closing it with ✕ or Esc leaves everything as it was before it opened (Esc closes the topmost thing first: dialog, then overlay, help, side drawers). Anything you entered inside it (a typed name, a ticked box) only takes effect when you press the dialog's own confirm button. | `ctl.dismiss` |
| `ctl.help-tab` | Glossary: every term, label and unit einmessen shows, with its short line and the long explanation, grouped by topic and searchable. Guides: short step-by-step texts for common jobs, such as a first measurement in a new venue. Shortcuts: the keys for views, panels and actions. Pressing ? while a tooltip is open jumps straight to that term. | `ctl.help`, `ctl.glossary-search` |
| `ctl.glossary-search` | Search looks through every glossary entry: the name as shown in the app, the internal key and the explanation texts. Abbreviations work too, so “ppm” finds parts per million. Clear the field to see all groups again. If a term you see in the app has no entry, that's a bug: please report it. | `ctl.help-tab` |
| `ctl.ready-to-measure` | This button sits at the end of Setup and only navigates. Ready means: audio devices open, speakers & routing without problems, and the safety check done. Calibration and room noise are recommended but optional; the level ladder is asked for in Measure. If something is missing, Setup says what. In Measure, each position is started with its own Start button, which shows a countdown and ramps the level up slowly first. | `nav.measure`, `term.level-ladder`, `ctl.safety-check` |
| `ctl.setup-jump` | Setup has five sections in a fixed order: audio devices, speakers & routing, microphone & calibration, safety & level, and room noise. Each link jumps to its section; jumping changes nothing and plays nothing. Work from top to bottom on the first visit; later you'll mostly jump to the one section you need. | `nav.setup` |
| `status.sample-rate` | The number comes from the browser's audio system (the rate the device was opened at); einmessen doesn't measure it. The filters are designed for exactly this rate, so your playback system must run at the same rate, or the filters' frequencies and timing are off. einmessen accepts 44.1, 48 and 96 kHz where the safety profile allows; the strict profile allows 48 kHz only. Change the rate in your system's audio settings, then open audio again. | `term.sample-rate`, `term.hz` |
| `status.output` | The name comes from the browser's device list. 16 is the channel count the device reports (exact); the strict safety profile requires exactly 16, so another device is refused. 3 is how many outputs einmessen opens: up to the highest output the safety profile allows (strict: 1–3), not taken from your routing. Outputs above it are never opened, so they can't play by accident. | `term.discrete-channel`, `term.profile-limit`, `ctl.output-device` |
| `status.input` | einmessen opens the mic with the browser's call processing (echo cancellation, noise suppression, automatic gain) turned off, because those would falsify every measurement. The name is the one the operating system gives the device; “Unnamed device” means microphone access hasn't been allowed yet. If the mic disappears (unplugged or switched off), any playback stops at once. | `term.input-processing`, `ctl.input-device`, `term.watchdog-trip` |
| `status.cal` | A calibration file lists your mic's own deviations from flat, measured by its maker for that serial number. With it loaded, einmessen removes the mic's errors from every measurement and can estimate the sound pressure level from the file's sensitivity line. The status shows the file's name, or “uncalibrated”. Use the file for the orientation you measure with (0° or 90°). | `term.cal-file`, `term.uncalibrated` |
| `status.drift` | Two devices with separate clocks (e.g. an interface and a USB mic) never run at exactly the same speed. einmessen measures the difference in every recording and resamples the recording to undo it, so it doesn't harm the result. The value is a health check: it should be similar from run to run. A sudden change, or a value above 100 ppm, means a device's clock is unusual or unstable. With mic and outputs on one interface it's close to 0. | `term.drift`, `term.ppm` |
| `status.dsp` | einmessen designs its filters with Python libraries (numpy, scipy) that run inside the browser through Pyodide. They load the first time a design is needed, which takes a few seconds, then stay ready until the page is reloaded. The status shows loading, ready or failed, and whether the code came from this computer (local, works offline) or from the internet (online, needs a connection the first time). | `term.dsp`, `term.local-only` |
| `ctl.status-more` | The status bar at the bottom shows the most important items. In a narrow window the rest move into this popover instead of being cut off. Each item works the same there: hover for its explanation, click to go where it's set. The sound level, the output state and STOP stay visible in the top bar in every view. | `status.output`, `status.cal` |
| `status.engine` | einmessen reaches sound through an adapter. WebAudio uses the browser's audio system with your real interface and mic: that's the one that makes sound. The simulated room calculates what a mic would record in a model room, so every view works without hardware and without any sound. The adapter is chosen by the page address (real audio needs an explicit “?audio=live”), never by a button, so you can't switch to real sound by accident. | `term.local-only`, `ctl.open-audio` |
| `ctl.protection-hp` | Deep bass can damage small speakers: the cone moves further than it's built for (Xmax in the data sheet). With a protection high-pass, einmessen filters every test signal it sends to this driver (Identify, level ladder, measurements, live analysis of the driver): a steep roll-off, −6 dB at this frequency and about −25 dB an octave lower, also for drivers marked full-range. For drivers that need a limit anyway (below), the higher of this value and half the crossover applies. It counts only once confirmed for this rig: confirm again after an import or a device change. Tweeters always need one; mids and drivers crossed at 500 Hz or above get half their lower crossover if none is set. This protects the test signals only. For music, give the driver a lower edge in Speakers & routing at least this high, so the exported filter contains it; otherwise your playback system must provide it. | `term.stimulus-protection`, `term.protect-edge`, `term.valid-band`, `term.hz` |
| `ctl.spl-verify` | The sound pressure level starts as an estimate from the mic's cal file, hence the ≈. A calibrator is a small device that puts an exactly known tone (94 or 114 dB at 1 kHz) onto the mic. Put it on the mic, switch it on and let einmessen read it for 10 s; it then knows exactly how loud the mic's readings are. Nothing plays during the check. The result is saved with its date, for this cal file, input and mic gain; it applies only while those stay the same. Level limits, the cap and the watchdog never use dB SPL; they stay in dBFS. | `term.db-spl`, `term.spl-estimate`, `term.slm-figure`, `term.cal-file` |
| `ctl.compare-takes` | A take is one measurement of a position. Compare takes draws the new take (solid) over an earlier one (dashed), after shifting the earlier one so both have the same median level between 500 Hz and 2 kHz. A gain change in the chain then shows up as one number, the level shift, instead of moving the whole curve. The lower panel shows the difference per frequency band against the limits: 3 dB below 300 Hz (over at least two neighbouring bands, since a single narrow dip at a room mode moves with a few cm of mic offset) and 1.5 dB from 300 Hz to 10 kHz. It also compares when the sub arrives relative to the mains (limit 0.25 ms). The verdict line sums it up. | `term.take`, `term.db`, `term.hz`, `term.ms`, `term.oct-fraction` |
| `ctl.y-window` | Fit chooses the range so all visible curves fill the plot, which is good for detail but changes the scale whenever the curves change. A fixed window makes comparisons honest: 3 dB always looks the same. 30 dB suits most correction views; 50 dB is useful with deep room dips. | `ctl.plot`, `term.db` |
| `ctl.manual-alignment` | Normally einmessen finds each driver's best delay and polarity by trying every option across the crossover band. If that band is mostly hidden (a tweeter protection high-pass set well above half the crossover), there isn't enough data to scan, and the design stops with an error rather than guess. Enter the delay (in samples) and polarity from the speaker's documentation or from a separate measurement; the design then uses your values and shows a warning that they weren't measured. | `term.sub-align`, `term.crossover` |
| `ctl.variant-template` | A template is a set of example parameters for one use. DJ: linear-phase crossover and deep-bass phase correction, the tightest kick, 500 ms latency. DJ low latency: linear-phase crossover only, 50 ms. Live: everything minimum phase, under 10 ms, for musicians hearing the PA. All use the same correction of the room; you can change any parameter afterwards. | `term.variant`, `metric.latency` |
| `ctl.variant-new` | Each variant is a complete filter set. Computing one takes a few seconds once the browser's Python engine is loaded. Compare variants side by side (prediction, pre-ringing, latency) and export the one that fits the event. | `term.variant`, `ctl.variant-template` |
| `ctl.variant-duplicate` | The easiest way to try a change: duplicate the variant, adjust one parameter in the copy (for example the bass shelf or the crossover phase), and compare the two predictions side by side, including pre-ringing and latency. Name the copy so you know later what you changed. The original stays exactly as it was. | `term.variant` |
| `ctl.variant-delete` | Deleting removes the variant's parameters and its computed filters from this session. Undo is offered right after. It doesn't touch any filter files you already exported, so a system playing those files is unaffected. Delete variants you no longer need to keep the comparison view readable. | `term.variant` |
| `ctl.design-warning` | The design reports things worth knowing: a truncated filter, a level outlier, too few positions, unverified takes used, a crossover mismatch, and so on. Warnings don't block the export, except a few safety-relevant errors (like a cut-only failure). Read them before exporting. | `warn.fir-truncation`, `warn.few-positions` |
| `ctl.show-before` | Side by side with the prediction, the 'before' curve shows how much each range is cut. It's the measurement after the design's impulse-response window (up to 0.5 s after the arrival), so in the bass of a reverberant room it can be a little lower than the full-period curve in Analyze; that's expected. | `term.prediction`, `metric.measured-design-window` |
| `ctl.latency-budget` | Set it to what your use can tolerate. The variant card then warns if a filter's latency (pre-delay plus its alignment share) goes above it, for example when a sub needs a large delay to align. The budget doesn't change the design; it only flags filters that are too slow for the purpose. | `metric.latency`, `term.pre-delay` |
| `ctl.reset-default` | Every parameter of a variant starts at its template's value. Values you changed are marked, so you can see at a glance what makes this variant different from the template, and undo a single change with one click without resetting the whole variant. The mark disappears when the value matches the template again. | `ctl.variant-template` |
| `ctl.speaker-add` | Choose the kind (full-range, 2-way, 3-way, sub) and einmessen adds a speaker card with the matching ways, each on the next free output, with example crossover frequencies and, for tweeters, a stimulus limit to confirm. Tweeters can't play until their limit is confirmed. You can rename the speaker and change every value afterwards. | `term.speaker`, `term.way`, `ctl.stim-confirm` |
| `ctl.speaker-name` | The name appears in the routing, in every plot legend and in the export file names. A 2-way box called “Top L” gets ways called “Top L Low” and “Top L High”, as long as you haven't renamed those yourself. Names must be unique. Renaming never changes a measurement or filter and never makes a design out of date. | `term.speaker`, `term.way` |
| `ctl.speaker-plays` | Tick the inputs this speaker should play. A top usually plays one input (L or R); a single sub usually plays both, and is then marked Σ (sum). einmessen aligns a summed speaker once, over all inputs it plays, and the export tells your playback system to sum the inputs. If your system averages them instead, the sub ends up about 6 dB quieter; the export's sub-feed setting handles that. | `term.shared-driver`, `term.route` |
| `ctl.speaker-delete` | Deleting a speaker removes it from the routing: its ways, their outputs and routes. Every take measured it together with the other speakers, so every take (of every position) no longer matches the routing: they're kept, but marked invalid and left out of designs until you measure again. If you deleted it by mistake, use Undo right away. | `term.speaker`, `ctl.routing-undo` |
| `ctl.driver-out` | Choose the output number the way's amplifier channel is plugged into. If you pick an output another way already uses, einmessen swaps the two, so no output is ever used twice. Outputs the active safety profile doesn't allow are shown with ⊘ and never play. After changing outputs, check them again with Identify. An output that gets another kind of driver, or one the level ladder never played, needs the ladder again. | `term.channel-map`, `term.profile-limit`, `ctl.identify` |
| `ctl.stim-confirm` | einmessen pre-fills half the tweeter's lower crossover frequency (or a value already entered), but only you know the speaker. Check the manufacturer's minimum crossover or high-pass frequency, correct the value if needed, then confirm. From then on every test signal to this tweeter is high-passed there. After an import, on another audio device or in an older session, the value is kept as a proposal and must be confirmed again for this rig. Mids don't ask: they get half their lower crossover automatically. | `term.stimulus-protection`, `ctl.protection-hp` |
| `ctl.edge-edit` | Set the frequency where the edge sits and the phase type (zero or minimum); crossovers are Linkwitz-Riley 4th order (LR4, 24 dB per octave), the sub's protection high-pass 8th order. For a shared crossover the change applies to both drivers, so they always fit together. Edges are design settings: changing one recalculates every design using it, but doesn't invalidate measurements, with one exception: if you lower a tweeter's or mid's crossover a lot (more than about a quarter), measure that driver again, because it was never played that low. | `term.crossover-edge`, `term.lr-order`, `ctl.xo-phase` |
| `ctl.edge-protect` | A protection filter is a band edge that belongs to one driver only: a high-pass below a small speaker, or a low-pass above a sub. It goes into the exported filter, so it protects during music too. Remove it only if the driver really can play that range, or if your playback system already filters there. | `term.protect-edge`, `term.stimulus-protection` |
| `ctl.input-add` | An input is a channel your playback system sends, such as L, R or C. After adding one, tick it in the speakers' “Plays” lists or add routes in the matrix. Each input gets its own alignment across the speakers that play it. An input nobody plays is shown as a routing warning. | `term.input`, `term.route` |
| `ctl.input-name` | Use the names your playback system uses for its channels, so the export's instructions match what you see there. Renaming an input never changes a measurement or a filter. Names must be unique, so two inputs can't be confused. | `term.input` |
| `ctl.input-remove` | Removing an input deletes it and every route from it. Speakers that also play other inputs keep those. Designs become out of date, because the alignment per input changes. Undo restores the input and its routes exactly. | `term.input`, `ctl.routing-undo` |
| `ctl.routing-undo` | einmessen keeps the routing as it was before your last change. Undo brings back speakers, ways, outputs, edges, inputs and routes as they were. Measurements are never touched by routing changes, so nothing measured is lost either way. | `ctl.speaker-delete`, `ctl.input-remove` |
| `ctl.swap-outputs` | If Identify on output 1 made the speaker you expected on output 2 play, the cables are crossed compared to the routing. Swapping fixes the routing to match the cables, which is usually easier than re-plugging. The two outputs then need Identify again to confirm; the level ladder stays valid if both outputs keep the same kind of driver. | `ctl.identify-heard`, `ctl.driver-out` |
| `ctl.heard-answer` | Pick “{driver} ✓”, “another speaker ▾”, “nothing” or “several”. The right speaker confirms the output; another speaker leads to the swap offer; nothing or several point to a problem in the chain (amplifier off or muted, or a splitter in your playback system). Answering never plays anything. | `ctl.identify-heard`, `ctl.swap-outputs` |
| `status.routing` | einmessen checks the routing whenever it changes. Errors make a measurement or design impossible: an output used twice, or two inputs with the same name. Warnings are things that work but look unintended: an input nobody plays, or a driver no input feeds. The chip's tooltip lists every issue; clicking the chip jumps to the first one. A tweeter without a confirmed stimulus limit isn't listed here: its own row says so and blocks its Identify. | `term.route`, `term.stimulus-protection` |
| `ctl.route-cell` | Each cell connects one input (column) with one driver (row). “·” in an empty cell adds a route at 0 dB; type a number to set its gain (e.g. −3). To remove a route, clear the number (Delete twice: once clears, once removes). Changes are the same as in the speaker cards and can be undone. | `term.route`, `ctl.route-gain`, `term.db` |
| `ctl.import-session` | Choose a session file and einmessen adds it as a new session in this browser, next to the others (nothing is overwritten), and opens it. It can't import while sound is playing. Measurements, routing, designs and export records are restored. Things that depend on this computer are not: you open the audio devices again, do the safety check, check the outputs with Identify, and confirm every protection limit again (the values stay as proposals), because the speakers plugged in here may differ. | `term.session-file`, `term.stimulus-protection` |
| `ctl.export-session` | The download is one .einmessen.zip with everything the session holds. Store it with the venue's notes. It's the only copy outside this browser, so export after every venue, and before clearing browser data. Importing it later restores the session exactly. | `term.session-file`, `ctl.import-session` |
| `ctl.export-layout` | Multichannel: drivers of the same group share one WAV file, one channel each, in the order the README lists (e.g. FIR Mains with L and R). Mono: every driver gets its own file. Some convolvers load stereo or multichannel files per instance, others one file per channel. The layout only changes how the files are packed, never a filter. | `term.driver-group`, `term.wav-float` |
| `ctl.sub-feed` | einmessen can't see inside your playback system, so it asks. Sum: the speaker gets L + R, as designed; nothing to add. Average: it gets (L + R) / 2, so the export adds a +6.02 dB instruction (more for more inputs, +20·log10(n) dB). If you're not sure, check your mixer or DSP manual, or measure with Verify after loading: a wrong choice shows as a sub 6 dB off. | `term.feed-sum`, `term.shared-driver`, `term.db` |
| `ctl.export-filters` | Each zip holds the filter files in the chosen layout, meta.json with every detail, and a README.txt that says, in plain words, which file goes to which output, what to set in your playback system and what not to add. The download also writes an export record, so einmessen can tell you later if the files are older than the design. | `term.metadata`, `term.gains-statement`, `term.export-record` |
| `status.saved` | The time shows the last write to the browser's database. It updates after every change and every completed measurement, so it's usually a few seconds ago. If the browser refuses to store (often a full disk), an error banner says so; export a session file right away so nothing is lost. | `term.autosave`, `term.session-file` |
| `status.storage` | Browsers can delete a site's stored data when the disk runs low, unless they granted persistent storage. einmessen asks for it once, at the first save; whether it's granted depends on the browser and its settings. If not, the status bar shows “! storage not persistent”. Even with it, clearing site data deletes everything, and a private window's data is deleted when it closes. Either way, export a session file to be safe. | `term.autosave`, `term.session-file` |
| `status.telemetry` | When einmessen runs from its own test server (tests/serve.py) on your computer, it also writes a diagnostic log there, which helps find problems later. If that log can't be written, for example because the disk is full, this item appears. einmessen keeps the log entries and tries again, first after 2 seconds, then with growing pauses up to a minute. Measuring, designing and exporting aren't affected at all. On the published site there is no such log, so the item never appears there. | `status.storage` |
| `ctl.reload` | Some browser settings, such as microphone permission, only take effect after a reload. einmessen saves continuously, so the session reopens as it was. Audio devices aren't opened automatically after a reload, and the safety check is asked again, because it counts for one page load only. The output level comes back at −45 dBFS or lower (with a Restore offer), and the level ladder has to run again. The button appears when microphone access was blocked. | `term.autosave`, `ctl.mic-permission` |
| `status.output-band` | The output band answers “is anything playing?”. When idle it says so. While playing it names the kind of playback (Identify, level ladder, Measure P3, live analysis, Verify), the speakers, “ramping up…” while the level still rises, the current level in dBFS RMS and its target, the cap, who checked the chain above −35, and the elapsed and total time. After STOP it shows “■ Stopped” for 2 s; a refused start shows “Output refused:” with the reason. The level comes from einmessen's safety layer, from what it actually sends, so it's exact. STOP, Esc or Space stop all output at any time, with a short fade. | `ctl.stop`, `term.dbfs-rms`, `term.ramp` |
| `nav.step-badge` | Each step in the top navigation carries a badge. ✓ means the step is complete for now. ! means it works but has a warning (e.g. Setup without calibration, a design that needs a confirmation). ↻ means something it depends on changed and the result is out of date; designs recalculate when idle. ✕ means something blocks it, e.g. a routing error or a failed design. A count means partly done: Setup sections (3/5) or measured positions (4/7). Export shows “ready to export” instead. The badge's tooltip says exactly what it's about. | `term.stale`, `term.invalid` |
| `status.runs` | All drivers measured in one run share one recording, which makes their timing against each other exact. One run carries up to 7 drivers: with 1–3 a block has 4 segments, with 4–7 it has 8. The routing summary reads e.g. “✓ valid · 3 drivers · 1 run”; with problems it counts errors and warnings and says “measurement blocked” when there are errors. With more than 7 drivers each position would need several runs, tied together by the timing reference; that isn't supported yet, and Setup lists it as a problem. | `term.multi-noise`, `term.timing-ref-driver`, `term.block` |
| `term.output-latency` | outputLatency is the browser's estimate of how long audio takes from its output buffer to your device's outputs: driver buffers and the interface's converters. Many systems report it coarsely, and virtual devices often report 0. einmessen doesn't rely on it: every measurement measures the real end-to-end delay acoustically, per speaker (the arrival time). einmessen uses it only as a first guess for where to look for the arrival, then measures the real delay. For live playing, your playback system's own latency is what counts. | `term.base-latency`, `term.arrival`, `term.live-tf`, `term.ms` |
| `term.grade` | Each take is graded by a fixed rule. The main figure is Q10, the weak-spot signal-to-noise ratio: 30 dB or more is good, 20–30 usable, below 20 poor. Below 3 dB means no signal. Checks can lower it: a large lag spread (above 0.5 samples for mains, 2 for subs), clock drift above 100 ppm or a residual drift above 0.1 ppm cap it at usable; an input peak at −1 dBFS or above makes it poor; it's invalid only when there's nothing to compute (an aborted run or no signal). ◐ unverified means the clock-slip check couldn't decide. The grade is about measurement noise, not about how good the room sounds. | `term.q10`, `term.snr`, `term.lag-spread`, `term.unverified-take` |
| `metric.time-left` | A run's length is fixed in advance: the ramp-up from −50 dBFS at 0.6 dB per second (when ramping, the default), then the blocks (4 or 8 segments of 2.73 s at 48 kHz, about 11 or 22 s each), with short silences around them. einmessen counts down from that plan using the audio clock, so the number is exact; it reaches 0 at the end of the short silent recording after the sound stops. The level ladder shows “up to … left”, because it stops early once a speaker is loud enough. The run header also shows which block and segment are playing. | `term.block`, `term.segment`, `term.ramp` |
| `metric.runtime` | The design runs in Python inside the browser. Runtime is the time from start to finished filters for this variant, measured on this computer. The first design after loading also includes the engine's start-up. Longer filters, more positions and slower computers take longer; the result is the same. | `term.dsp`, `term.variant` |
| `metric.verify-diff` | After Verify, einmessen compares what the mic measured through your playback system with what the design predicted for that position. Both are lined up at their median level between 500 Hz and 2 kHz, so an overall gain doesn't count, then compared in 1/3-octave bands from 35 Hz to 12.5 kHz. Within about ±1.5 dB is good; bands at position nulls, design dips and low signal-to-noise are left out. It's only meaningful with the mic at the position that was measured. Larger differences point to a missing sum gain, a filter on the wrong output, extra processing, a changed gain or extra latency on one path. | `term.verify`, `term.prediction`, `term.oct-fraction`, `term.db` |
| `metric.live-delay` | The live analysis finds the main peak of the averaged impulse response, as a measurement does for each speaker. Without noise it's exact to about ±0.01 ms. The number includes everything between einmessen and the mic: the browser, the interface, your playback system and the air, so its absolute value means little on its own. Watch how it changes when you move the mic or change a delay: 1 ms is about 34 cm. Freeze delay stops the phase display from following the delay, so delay changes show up as phase changes. | `term.live-tf`, `ctl.freeze-delay`, `term.ms` |
| `metric.live-frames` | The live analysis looks at the recording one noise period (about 1.4 s) at a time, updated every 0.1 s, and averages with your averaging setting. The counter shows how many whole periods have gone into the average; it starts once the level has ramped up and one period has passed for the room to settle, so the ramp never ends up in the average. With averaging 4 (about 5.5 s), a change you make shows about two thirds after 4 periods and almost fully after about 12. | `ctl.tf-averaging`, `term.live-tf`, `term.period` |
| `ctl.pe-max` | A voice coil heats up with the average power it gets. Data sheets list several power figures; einmessen needs the thermal or continuous one, often called Pe, RMS, AES or nominal power. Program, music, peak or max power are 2–4 times higher and would let too much through: if the sheet only gives a program rating, enter half of it. For tweeters and mids, don't use a rating “with a crossover at X Hz”. With this value and the minimum impedance, einmessen never sends this driver more than a quarter of its rated power, given the gain of your amplifier chain. It needs this output's chain gain, entered next to the power data; without it, a driver with confirmed power data doesn't play at all, because even a quiet test level could exceed its rating. Left empty, only the level cap applies. | `term.power-limit`, `ctl.z-min`, `term.chain-gain` |
| `ctl.z-min` | A speaker's impedance changes with frequency; its lowest value is close to the DC resistance of the voice coil, Re, which data sheets list (e.g. 3.4 Ω for a nominal 4 Ω driver). The lower it is, the more power the same voltage pushes into the driver, so einmessen uses the lowest value to stay on the safe side. The impedance curve's minimum lies just above Re, so Re is the most cautious choice; enter it or the data sheet's minimum, between 1 and 32 Ω. Values below 2 Ω or above 16 Ω are unusual and get a warning. | `ctl.pe-max`, `term.power-limit` |
| `ctl.chain-gain` | The chain gain says how many volts reach this output's speaker terminals when einmessen plays at 0 dBFS RMS, as dB relative to 1 volt. Add up three parts. The audio interface: its maximum output level for a full-scale sine (data sheet, for the output you use); from dBu, V = 0.775·10^(dBu/20), so +16 dBu is 4.9 V; then 20·log10(V × 1.414), e.g. 4.9 V → +16.8 dB. The × 1.414 is there because einmessen's 0 dBFS RMS is 3 dB louder than that sine. Your playback software: the faders, sends and plug-in gains on this output, e.g. −6 dB. The amplifier, knob fully up: its gain from the data sheet, or rated output voltage ÷ input sensitivity, e.g. 42.4 V ÷ 1.4 V → +29.6 dB. When unsure, enter the higher value: too high only limits more, too low removes protection. Empty: a driver with confirmed power data doesn't play. | `term.chain-gain`, `term.power-limit`, `ctl.pe-max`, `term.dbfs-rms`, `term.db` |
| `term.power-limit` | With rated power and minimum impedance confirmed, einmessen calculates the test level at which the driver would get a quarter of its rated power: 10·log10(Pe/4 · Z) minus the chain gain, in dBFS. The chain gain (how much your amplifier chain amplifies this output) is the value you enter for this output in Speakers & routing; without it, a driver with confirmed power data doesn't play at all. einmessen can't see an amplifier turned up after you entered it, so leave the amp knobs as they were, or enter the new value. The level actually allowed is the lower of the power limit and the cap. Both values are confirmed together; editing one, an import or another audio device clears the confirmation. | `ctl.pe-max`, `ctl.z-min`, `term.hard-cap`, `term.chain-gain`, `term.dbfs-rms` |
| `ctl.override` | Every safety block in einmessen can be overridden, because you may know something einmessen doesn't. Override… opens a dialog that names the rule, what will be allowed and the concrete risk in plain words. You accept it with one button; automated sessions can't. While it's active, a magenta frame, a banner and badges on the output band and STOP stay visible, and everything made meanwhile is marked “made under override”. It lasts until you end it, reload, or change the session or device. | `ctl.override-end`, `ctl.override-all`, `ctl.stop` |
| `ctl.override-end` | Ending an override needs nothing but a click: the rule applies again immediately, for the next start and, where it checks continuously, for what's playing now. The banner chip disappears; when no override is left, the frame and badges go too. Overrides also end by themselves when you reload the page or change the session or audio device, and einmessen says so. Results made while it was active keep their “made under override” mark. | `ctl.override`, `ctl.override-all` |
| `ctl.override-all` | Instead of overriding one rule at a time, you can override all of them at once. The dialog lists every safety block with a one-line risk, and you accept all of them with one button. While it's active, the banner reads “ALL safety blocks overridden”, the window title says so, the frame is twice as thick, and every start button warns. One End turns everything back on. Only STOP stays exactly as it is. | `ctl.override`, `ctl.override-end`, `ctl.stop` |
| `ctl.loudness-target` | The level ladder turns each speaker up slowly and stops at the first of these: the part of the mic signal that matches its test noise reaches this loudness at the mic (unweighted, in that speaker's own band); the speaker is already 30 dB above the room noise; the mic nears its own safe input level; or the safe electrical limit. 75 dB SPL is about as loud as a vacuum cleaner at 1 m for a main speaker; for a sub the number isn't comparable with everyday sounds. More loudness doesn't make the measurement more accurate; more blocks help more. The maximum depends on the venue profile (Room: 85), 4 dB lower while the calibration isn't checked. It never raises an electrical safety limit. | `term.above-room`, `term.level-ladder`, `term.db-spl`, `term.spl-estimate` |
| `term.above-room` | Without a calibration file that states the mic's sensitivity, or while einmessen can't yet confirm that the mic reads correctly, it can't tell absolute loudness. It can always tell how far a speaker stands above the room noise, and that's what matters for a clean measurement. The level ladder then aims for 30 dB above the room. Readings say “{m} dB above the room” and results carry “relative (uncalibrated)”. For real dB SPL numbers, load a calibration file with a sensitivity value, or calibrate the mic against a calibrated one. | `ctl.loudness-target`, `term.room-noise`, `term.cal-file`, `term.db` |
| `ctl.live-monitor` | During a show, einmessen can listen without playing anything. It records two inputs: a copy of the programme going to the PA (from the mixer or the DAW) and the mic. It shows both spectra, works out how the PA and room change the music on its way to the mic (the live transfer function), and compares that with what the design predicted. Room and crowd noise never stop it; noisy parts are just left out. The two inputs have separate clocks, so einmessen tracks their drift and re-syncs if needed. STOP ends monitoring. | `metric.live-quality`, `term.programme-input`, `term.live-tf`, `term.live-coherence` |
| `metric.live-quality` | einmessen compares the live transfer function with the design's prediction for the measured area, in 1/3-octave bands from 200 Hz to 12.5 kHz, after lining both up at their median level between 500 Hz and 2 kHz. It judges only bands where the music and the mic match well enough (coherence 0.7 or more), leaves out deliberate design dips, and averages over at least 30 s, so a status needs 10 s to change. Good means 90 % of the judged bands are within ±3 dB. Below 200 Hz the bass differs a lot between seats, so it's shown but not rated. When too little can be judged, it says why. | `ctl.live-monitor`, `term.live-coherence`, `term.prediction`, `term.oct-fraction`, `term.db`, `term.hz` |
| `term.black-box` | Without a speaker description, each output is a black box: einmessen measures what comes out at the listening positions and corrects speaker and room together, with cuts only, within the range the output actually plays. It assumes nothing about the drivers, crossovers or amplifiers inside, so it adds no crossover, no sub timing and no per-speaker protection; your PA's own crossover protects its drivers, as with music. The general safety rules still apply: level cap, slow ramp, level check and mic watchdog. Describe your speakers in Setup to get more. | `term.speaker`, `term.cut-only` |
| `ctl.report-issue` | The link opens einmessen's issue tracker on GitHub in a new browser tab; nothing is sent from einmessen itself. To report a problem you need a free GitHub account. Describe what you did just before, what you expected and what happened, and copy the error text. Issues there are public: anyone can read them. A session file helps a lot, but it contains your measurements and setup, so attach it only if you're happy for others to see it. | `ctl.export-session`, `term.local-only` |
| `term.mic-gain` | A USB measurement mic has a built-in preamp with a gain setting, and its calibration file is made at one of them; the file states it in its header as AGain (often 18 dB). The sensitivity in the file is only correct at that gain: every dB of difference shifts einmessen's dB SPL by a dB. einmessen reads the mic's gain from its device name where the mic reports it. If the file doesn't state a gain, einmessen assumes the standard 18 dB, as REW does, and says so. If the gains differ, the SPL is shown as an estimate only, and einmessen doesn't use it for loudness targets or hearing limits (it measures relative to the room then) until it's checked with a calibrator. | `term.sensitivity`, `term.cal-file`, `term.spl-estimate`, `term.db` |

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
  has a learn text; every learn key exists in the glossary; related keys exist; **learn ≤ 900 chars** (D-054; was 400).
- E2E (QE, per view, sim adapter): every element marked as a term (`data-tip`) resolves to an entry; **no glossary title or
  synonym appears in visible text without a marker** (an allowlist covers prose such as the Guides tab, where terms are links).
- Process: the UX Specialist changes §3.3/§3.4 and tells worker-ui, who syncs `tips.js` in the same step, so the test never
  stays red.


### 3.8 Abbreviations, units and compound labels (D-054, binding)

Owner (verbatim): *"it is great to have tool tips for everything. But they need to go out of their way to explain everything.
LAS? dbFS(A)? LCpeak?"*

**Rule.** Every abbreviation, symbol, unit and compound label the UI shows has a tooltip that:
1. has the token **exactly as shown** as its title;
2. **starts with the word-by-word expansion**: `LAS: sound Level, A-weighted, Slow (1 s) time weighting.`;
3. says in plain language how to read the number in the *why* line: direction (higher/lower = better/louder), typical values,
   good/bad;
4. explains every part of a compound (generated for dynamic labels, see below). The learn level explains the concept.

**Generated tooltips for dynamic labels** (the label changes with settings, so the tooltip is built from parts; the glossary
keys give the concept and learn text):

| Label family | Grammar | Parts (expansion text) | Base key |
|---|---|---|---|
| SPL figures `LAS`, `LAF`, `LCS`, `LZS`, `LAeq`, `LAeq,30 min`, `LCeq,10 s`, `LCpeak` | `L` + weighting + (time \| `eq`[`,T`] \| `peak`) | `L` = sound Level · `A` = A-weighted (like hearing at moderate levels, less bass) · `C` = C-weighted (nearly flat, keeps the bass) · `Z` = Z-weighted (unweighted) · `F` = Fast time weighting (125 ms) · `S` = Slow time weighting (1 s) · `eq` = equivalent continuous level (energy average) · `,T` = over the last T · `since reset` = since you last reset · `peak` = highest instantaneous peak (no time weighting) | `term.slm-figure` |
| Level units `dBFS(A)`, `dBFS(C)`, `dB(A)`, `≈ dB(C)`, `dBFS RMS` | unit + (weighting) | `dBFS` = decibels re digital Full Scale (0 = maximum, values negative) · `dB` = decibels of sound pressure re 20 µPa · `(A)/(C)/(Z)` = weighting as above · `≈` = estimated from the cal file · `RMS` = root-mean-square (average power) | `term.level-unit` |
| Smoothing / bands `1/3 oct`, `1/6`, `48`, `Var` | 1/n + `oct` | 1/n = a band 1/n of an octave wide · `Var` = variable smoothing (1/24 oct in the bass → 1/3 oct above 2 kHz) | `term.oct-fraction` |
| Crossover chips `⇄ 200 Hz LR4 zero`, `⛨ HP 22 Hz LR8 min` | glyph + f + type+order + phase | `⇄` = shared crossover · `⛨` = protection filter · `HP`/`LP` = high-/low-pass · `LR4` = Linkwitz-Riley 4th order (24 dB/oct) · `zero` = zero-phase (linear phase, pre-ringing) · `min` = minimum phase (no pre-ringing) | `term.lr-order`, `term.hp-lp` |

Example generated tooltip (`LCeq,10 s`): title `LCeq,10 s`; short `LCeq,10 s: sound Level, C-weighted, equivalent continuous (energy
average) over the last 10 s.`; why `The average loudness over 10 s, bass included; used for hearing-safety averages.`
Why lines per family: time-weighted (`S`/`F`) `The level right now; Slow is calmer to read.` · `eq` `The average that venue
limits are written in.` · `peak` `Short peaks; hearing-safety limits cap it (e.g. 135 dB(C)).`

**Static tokens → keys** (each already in §3.3 with the expansion first; worker-ui attaches the key to every place the token is
shown):

| Token(s) as shown | Key |
|---|---|
| `SNR` | `term.snr` |
| `Q10` | `term.q10` |
| `ppm` | `term.ppm` |
| `RMS` | `term.rms` |
| `peak` (meters) | `term.peak` |
| `XO`, `XO1` | `term.crossover` |
| `LR2`/`LR4`/`LR8` | `term.lr-order` |
| `HP`/`LP` | `term.hp-lp` |
| `ETC` | `term.etc` |
| `GD`, `Group delay` | `term.group-delay` |
| `IR` | `term.ir` |
| `RTA`, `FFT RTA` | `term.rta` |
| `TF`, `Live TF` | `term.tf`, `term.live-tf` |
| `τ` | `term.tau` |
| `Slow`/`Fast`, `S`/`F` | `term.time-weighting` |
| `A`/`C`/`Z` | `term.weighting` |
| `oct`, `1/3 oct`, `Var` | `term.oct-fraction` |
| `MLP`, `★` | `term.mlp` |
| `◎` | `term.cluster` |
| `Σ` | `term.shared-driver` |
| `⇄` | `term.crossover-edge` |
| `⛨` | `term.protect-edge` |
| `Δ` | `metric.block-delta` |
| `γ²` | `term.coherence` / `term.live-coherence` |
| `±σ` | `term.sigma` |
| `dB` | `term.db` |
| `dB SPL`, `dB(A)` | `term.db-spl` |
| `≈ dB SPL` | `term.spl-estimate` |
| `dBFS`, `dBFS RMS` | `term.dbfs-rms` |
| `dB/oct` | `term.db-per-oct` |
| `Hz`, `kHz` | `term.hz` |
| `ms`, `s` | `term.ms` |
| `smp`, `samples` | `term.sample` |
| `re L` | `term.re-ref` |
| `stim HP` | `term.stimulus-protection` |
| `b1`, `b2`, `b3` | `term.block` |
| `Pre-ring` | `metric.pre-ringing` |

Units next to numbers (e.g. `−41.6 dBFS`, `12.5 kHz`) are covered by the unit's key on the unit element; the number itself
carries the generated value line (§3.2).

**Coverage test (QE):** for every token in the two tables above, each visible occurrence (per view, in sim) is inside an element
with a tooltip key. Its tooltip's title equals the token as shown, and its short line starts with the token followed by `:`
and an expansion that contains every part of a dynamic label (e.g. for `LAS`: "Level", "A-weighted", "Slow").


### 3.9 Every displayed value explains itself (D-054 amendment 1, batch 2)

Owner: *"that tool tip thing is applicable to EVERYTHING we display. 'base latency', what is it, what does it mean, how is it
calculated and measured?"*

Every displayed label **and** value (device info, status lines, run headers, quality figures, durations, timings, counts,
table columns) gets a tooltip with three parts:
1. **What it is.**
2. **What it means for you / how to read it** (direction, typical values, good/bad).
3. **Where the number comes from**, one of:
   - `measured by einmessen` (how: from which signal, e.g. "the arrival time of the test signal at the mic");
   - `calculated by einmessen` (from what, e.g. "10th percentile of the SNR bands");
   - `reported by the browser / OS / device` (the API or setting, e.g. `AudioContext.baseLatency`), with "not measured by
     einmessen";
   - `set by you`;
   plus **how exact** it is.

Reference (owner): *"Base latency 21.3 ms: the delay the browser's audio engine adds between our audio graph and the output
device's buffer, as reported by the browser (AudioContext.baseLatency, here 1024 frames at 48 kHz); not measured by einmessen
and not including the device's own output latency. einmessen measures the real end-to-end delay acoustically, per channel, in
each measurement (the arrival time)."*

The source line is the tooltip's **value line** (§3.2), generated with the actual number and its raw form (frames, samples,
bins) where useful. The facts for "how calculated / measured / reported" come from the AE (metrology, design) and
worker-engine (browser/device values); the wording follows §3 (persona).

**Coverage list per view** (every item gets the three parts; S = source class: B browser/OS/device, M measured, C calculated,
U user-set):

| View | Labels / values (S) |
|---|---|
| Top bar | output state (C), level (U), cap (U/profile), Learning chip (U), step badges `3/5`, `✓`, `↻` (C) |
| Status bar | sample rate (B), output device + `(3/16)` (B + U), input device (B), Cal (U), Drift (M), DSP state (C), Saved time (C), storage persistent (B), simulated room (U) |
| Setup §1 | device labels (B), input channel (U), `48 000 Hz ✓` (B), `16 output channels` (B), base latency (B), output latency (B), programme device/channels (U) |
| Setup inspector | sample rate (B), base/output latency (B), output channels (B), echo cancellation / noise suppression / auto gain / track channels (B), policy (profile), cap (profile), output enabled (C), audio path (U) |
| Setup §2 routing | validation summary `valid · 3 drivers · 1 run` (C), profile limit (profile), stim HP / floor values (U/C), plays-quieter level (C), runs line (C) |
| Setup §3 | cal file name/serial, Sens Factor (from the file), orientation (U) |
| Setup §4 | output level (U), trims (U), effective level (C), ladder steps (U), ladder mic levels per step (M), ladder status/validity (C), mic meter RMS/peak (M) |
| Setup §5 | room noise level + age (M), the 1/3-oct spectrum (M) |
| Measure | position labels (U), grade glyphs (C), take count (C), time (C), run header block/segment/time left (C), mic meter (M), Q10 per driver (C), SNR source (C), drift + provisional (M/C), Δ per block (C), convergence labels (C), run parameters: blocks (U), channels in run (U), stimulus, period (C, per rate), Hadamard order (C), result card: grade, Q10, lag spread (M), arrival (M), `re L` (M), drift, residual (C), clipping (M) |
| Analyze | trace values in readout (M/C), SNR (C), smoothing (U), relative delay (M), polarity (C), Q10 (C), spread `σ` (C) |
| Design | every card metric: latency (C), pre-ring (C), max cut (C), max gain (C), fit (C), taps (C); every inspector parameter (U, with default source); metrics: latency per driver, sub delay/polarity (C), summation loss (C), target level (C), make-up (C), cut-only trim (C), max gain per driver (C), FIR error (C), runtime (M, of the DSP engine) |
| Export | file names (C), taps (C), latency (C), format/rate (B/C), every metadata key (C/U), gains statement lines (C) |
| Dashboard / dock | SPL figures (M), unit line (C), clip/peak (M), RTA bands (M), meters (M), status lines (C), positions (as Measure) |
| Live TF | frame counter (C), delay (M), averaging (U), coherence (C) |

Batch 2 delivers the texts for all of these (plus the remaining ~180 glossary terms at D-054 depth) in one glossary edit, then
one sync.

#### 3.9.1 Source lines (the tooltip's third part, facts from the AE and worker-engine)

Shown as the value line of the tooltip, after the pro text. `{…}` = the actual value. Wording per the §3 persona.

| Value (where shown) | Source line |
|---|---|
| Sample rate (Setup §1, inspector, status bar) | Reported by the browser (`AudioContext.sampleRate`) after opening the device; exact. einmessen opens the device at its own rate (D-035) and refuses it unless the safety profile allows it (strict: 48 kHz only; 44.1/96 kHz after a live check). If the mic runs at another rate, the browser converts it, and the measurement says "mic resampled". |
| Base latency | Reported by the browser (`AudioContext.baseLatency`, {frames} frames at {rate}): its own processing delay before the output device's buffer. Not measured by einmessen and not including the device's own latency. Measurements don't use it: einmessen measures the real end-to-end delay acoustically, per speaker, in every measurement (the arrival time). Only the live TF uses base + output latency as a starting guess, then corrects it from the measured delay. |
| Output latency | Reported by the browser/OS (`AudioContext.outputLatency`). Often coarse, or 0 for virtual devices. Not used by measurements; the live TF uses it only as part of its starting guess for the delay. |
| Output channels `(3/16)` | 16 = what the device reports it offers (`destination.maxChannelCount`), exact; the strict safety profile requires exactly 16. 3 = the channels einmessen opens: up to the highest channel the safety profile allows (strict: 1–3), not derived from your routing. |
| Device names | As your operating system names them (`enumerateDevices()`), shown as given. Empty until you allow microphone access. |
| Echo cancellation / noise suppression / auto gain / track channels | Reported by the browser for the open mic (`getSettings()`): what it actually applied. einmessen refuses to open unless all three are off. Channels = what the device delivers. |
| Audio path `sim` / `WebAudio` | Chosen by the page address (`?audio=sim` or `?audio=live`). sim = a simulated room, no sound at all; WebAudio = your real devices. Test-only `?audio=loopback` (QE rehearsal, never on the live page): status item `◆ Loopback test (no sound): simulated room {name}` (warn style, like the sim's), value line `webaudio (loopback)`. |
| Mic meter RMS / peak | Measured by einmessen from the last 4096 samples (85 ms at 48 kHz), updated every 0.1 s; RMS = sample RMS, peak = the largest sample in that window. RMS fluctuates about ±1–2 dB on noise (estimate). In sim it's a fixed stand-in. |
| SPL figures LAS, LAF, LAeq, LCpeak, LCeq,10 s | Calculated by einmessen from every mic sample: A/C weighting per IEC 61672 (within 0.3 dB up to 16 kHz), Fast/Slow 125 ms / 1 s, Leq since reset or rolling over T, LCpeak = the highest C-weighted sample. Indicative, not a class-1 meter. |
| `≈ dB SPL` | Calculated: the dBFS level plus an offset from the cal file (dBFS + 3.01 + 94 + 18 − Sens Factor − cal at 1 kHz). Not checked with a calibrator: as accurate as the cal file, usually within about ±1 dB for a measurement mic at its standard gain. Checking with a 94 dB calibrator removes the ≈ (and checks the file and the gain assumption too). Only valid at the mic gain the cal file assumes. Never used for safety. |
| SPL status chip | Set by the calibrator check: `≈ from the cal file` / `calibrator-checked` / `dBFS only`. A check belongs to one cal file, input and mic gain. |
| RTA bands | Measured by einmessen: Hann-windowed FFT frames, 65 536 points for bands below 500 Hz and 8192 above (doubled at 96 kHz), 15 frames per second; band power summed from the bins, the mic's cal curve applied if loaded. Spread of a band reading (sim, 1/3 oct, Slow): ±0.15 dB above 500 Hz, ±0.7 dB below; Fast about twice as much; no bias. Bands narrower than about 2 FFT bins are widened to that minimum and greyed (`resolution-limited`): they average over a wider range than their nominal width. |
| Room noise (Setup §5) | Measured by einmessen: 10 s of the mic with everything silent, averaged into an RMS level and 1/3-octave bands (cal curve applied if loaded). Spread (sim): ±0.5 dB at 20–31 Hz, ±0.45 dB at 40–100 Hz, ±0.2 dB at 125–400 Hz, ±0.1 dB above. `≈ dB(A)` (when available) = the A-weighted sum of the bands. |
| Ladder mic level | Measured continuously while the level rises slowly: only the part of the mic signal that matches einmessen's own test noise, in the speaker's band (mains 200 Hz–5 kHz, sub 40–120 Hz), compared with the room noise measured just before; readings every 0.5 s, each over one noise period (1.37 s at 48 kHz). Room rumble, music or talking can't make it misjudge the speaker; only sound loud enough to hit the mic's safety limits stops it. Starting below the room noise is normal. Once the test signal is detected, the rise is checked to confirm the level (within ±2 dB plus the reading's uncertainty: 3 dB steps at a strong signal, 6 dB steps while still weak, no verdict while it's very weak); it doesn't stop the ladder. The ladder stops as soon as the speaker is about 30 dB above the room noise. About ±0.3 dB on pink noise (estimate). |
| Ladder verdict / expected level | Calculated: a speaker is confirmed when its test signal is clearly detected at the mic (by correlation with einmessen's own test noise, which works even below the room noise); the margin above the room noise only decides whether a low-margin note appears (30 dB is the aim). The expected level for the measurement is the measured mic level scaled to the run level; it fluctuates about ±1–2 dB (estimate). The watchdog stops playback if the mic gets 10 dB louder than expected. |
| Output level dBFS (top bar, buttons) | Set by you, checked by the safety governor: the RMS of the test signal einmessen sends, exact. With a stimulus high-pass (tweeters) the actual RMS is a little lower. Digital level only: how loud it is in the room depends on your amplifiers. |
| Ramp (`from −50 dBFS at 0.6 dB/s`) | Calculated by the safety governor: every playback starts quietly, at −50 dBFS (lower when several speakers start together), and rises at 0.6 dB per second to the set level; exact to the sample. Only if you ticked "I'm at the rig" may a level you already confirmed by a ramp start directly. |
| Block / segment / time left | Calculated from the measurement plan (a block = 4 segments with 1–3 speakers, 8 with 4–7; each segment = 2 periods of 65 536 samples, 1.37 s at 48 kHz) and the audio clock; exact. Time left includes the slow ramp-up before the first segment. |
| Drift ppm / residual | Measured by einmessen from the measurement itself: each speaker's timing in every segment (cross-correlation with its own test signal), fitted as a straight line over the run, then corrected by resampling and re-checked (up to 2 rounds). Exactness: sim < 0.01 ppm; on hardware: estimate. Residual = what's left after the correction; should be ≈ 0. 5–20 ppm is typical; einmessen handles up to ±100 ppm, and above that (or with a residual above 0.1 ppm) the grade is capped at usable. |
| Arrival / `re L` | Measured by einmessen: the main peak of each speaker's impulse response, interpolated between samples, checked against the test signal. Only the difference to the reference speaker (`re L`) is meaningful: within 0.0006 ms in the sim and within 0.02 ms of REW on a real rig (a few cm of mic movement ≈ 0.1 ms). The absolute time includes the whole chain's delay. |
| Polarity | Calculated from the sign of the impulse response at its peak. Below 70 % confidence it's ambiguous (typical for subs). The design decides polarity with its own scan, not from this. |
| Lag spread | Measured: how much a speaker's arrival time varied between the blocks of one run, in samples. Clean: ≤ 0.5 samples for mains, ≤ 2 for subs. More means the mic or the room changed, or a clock slip. `—` means each single block had too little signal to time on its own (a noisy room); the averaged result isn't affected and the grade isn't lowered. |
| Q10 | Calculated by einmessen: the 10th-percentile SNR over 1/12-octave bands in the speaker's correction range. About ±2 dB with 3 blocks. It describes measurement noise, not how representative the seat is. |
| SNR (per frequency) | Calculated from how much the blocks differ (bias-corrected). Per FFT bin very noisy (−4/+8 dB with 3 blocks); per 1/6-octave band about ±1 dB (estimate), at 1/12 oct about ±2 dB. It doesn't see systematic errors like distortion or reflections beyond the window. |
| SNR source | `room noise` (after block 1, from the quiet moment before the run) or `block variation` (from block 2); in a continuous take `loop-to-loop variation ({P} loops)` (from loop 2). |
| Δ (block) | Calculated: how much the running average changed with the last block (RMS over 1/6-octave bands of the useful band; up to 10 kHz while the top is still preliminary). Meaningful from 0.2 dB; above 1 dB = "unsettled" (a disturbance or a moved mic). |
| γ² (block) / γ² (live) | Calculated from the SNR of one 11 s block, or of one 1.4 s live frame (shown once at least 2 frames are averaged). The two aren't comparable: the same noise gives a higher block value. |
| Grade good/usable/poor | A rule, from Q10 (≥ 30 good, 20–30 usable, < 20 poor, < 3 no signal), capped at usable by a large lag spread, drift above 100 ppm or a residual above 0.1 ppm, poor with an input peak at −1 dBFS or above; invalid on clipping, clock slip or a gap. |
| Spatial average / spread σ | Calculated: the power average of the measured positions (smoothed); σ = how much the positions' levels differ, in dB. |
| Target level | Calculated by the design: the 10th percentile of (measured − target shape) in each speaker's level band, narrow dips excluded; the lowest speaker of the group decides. Deterministic, ±0.1 dB. |
| Max cut / max gain | Calculated from the finished correction: its strongest cut and its highest point (always ≤ 0 dB, cut only). |
| Fit | Calculated by the design: how far the predicted average stays from the target (1/6 oct) in the band; a prediction, with position-specific nulls left out. |
| Pre-ring | Calculated from the filter taps: the share of energy arriving more than 30 ms before the filter's main moment, and the earliest point at −40 dB. Exact; about 1.3 ms resolution (below 2 ms shows "none"). |
| Latency per driver | Calculated: the filter's pre-delay plus its share of the alignment delay; exact in samples. Your playback system's own latency comes on top, and einmessen doesn't know it. |
| Taps | Calculated: the filter length in samples (pre + post time × sample rate); exact. |
| Sub delay / polarity | Calculated by the design's scan: the whole-sample delay and polarity with the least summation loss over all measured positions; ±1 sample; a compromise for all seats. |
| Summation loss | Calculated: how much mains + sub fall short of perfect in-phase addition around the crossover, averaged over positions (a prediction). 0 dB ideal, about −0.5 dB good. |
| Make-up proposal | Calculated: how much quieter the filters make the mains between 500 Hz and 2 kHz, rounded to 0.5 dB. A positive gain that's **not** in the filter files; you may add it in your playback system to get the loudness back (optional). Raise carefully. |
| Cut-only trim | Calculated: how far all filters were lowered together so none goes above 0 dB after windowing; exact. Usually 0; above 0.5 dB is unusual. |
| FIR error | Calculated: the largest difference between the finished filter and the ideal one (28 Hz–20 kHz); exact. Above 0.3 dB / 2° the filter is truncated. |
| Runtime | Measured: how long the design took in the browser (Python engine). |
| DSP state | The state of the browser's Python engine that runs the design: not loaded / loading / ready. It loads the first time a design is needed. |
| Storage persistent | Reported by the browser (`navigator.storage.persisted()`): whether it promised not to delete einmessen's data when space runs low. If not, export the session file to be safe. |
| Verified vs predicted | Calculated: the 1/3-octave difference between the verify measurement and the prediction at that position, level-aligned at 500 Hz–2 kHz. Guide ±1.5 dB; only meaningful with the mic at the measured position. |
| Live TF delay | Measured: the impulse-response peak of the averaged live response. ±0.01 ms noise-free (tested); |H| ±0.2 dB up to 10 kHz at 30 dB SNR with 50 ppm drift. It includes the whole chain's delay, so it's meaningful as a change or a difference. |
| Live TF frames | Counted: the 1.4 s frames averaged so far (counted after the ramp-up and one settling period). |
| Sens Factor | From your cal file, as written there (the mic maker measured it); einmessen doesn't measure it. Until it's checked with a calibrator, the reading is marked ≈. Used only for the `≈ dB SPL` estimate, never for safety. |
| Stimulus limit (stim HP) | Set by you and einmessen: the higher of your confirmed value (data sheet) and half the lower crossover, for tweeters, mids and drivers crossed at 500 Hz or above; any other driver with a confirmed protection high-pass gets that value. Test noise to the driver is rolled off below it (−6 dB there, about −25 dB an octave lower). |
| Protection floor | Calculated by einmessen: the highest stimulus limit any driver ever had on this output, kept even after the routing changes, until you lower it. |
| Ladder validity | Calculated: at once on a reload or when the device, the routing, the safety policy or a stimulus limit changes, or a trim is raised (lowering keeps it valid). |
| Watchdog reasons | Checked by the safety layer on every 128-sample block: mic peak above −10 dBFS while the level rises (ramp checks) and above −6 dBFS always (watchdog), mic RMS above −25 dBFS for 300 ms, more than 10 dB above the expected level, or the mic lost/silent for 200 ms. |

Warning detail texts (AE): `arrival-ambiguous` = "Two almost equally strong peaks within ±5 ms (e.g. a reflection from a desk or the floor): the arrival time may jump between them. Timing between the speakers of this run stays exact." `decay-longer-than-window` = "The room or a filter rings longer than the measuring window, which slightly falsifies the bass. Fix: a longer measuring period, or a shorter pre-window if no long filters are in the chain."

#### 3.9.2 Value → tooltip key (for wiring)

Every value in the §3.9 coverage list carries `data-tip="{key}"` (parts 1 and 2, the glossary) and `data-tip-value="{source
line}"` (part 3, §3.9.1 filled with the actual number). Keys:

| Value | Key |
|---|---|
| Output state (top bar) | `status.output-band` |
| Level / cap (top bar, level control) | `ctl.level`, `term.hard-cap` |
| Step badges | `nav.step-badge` |
| Sample rate | `status.sample-rate` (status bar), `term.sample-rate` (Setup, inspector) |
| Output device + `(3/16)` | `status.output` |
| Input device, track settings | `status.input`, `term.input-processing` |
| Cal / SPL chip | `status.cal`, `term.spl-estimate` |
| Drift / residual | `status.drift`, `term.drift`, `term.residual-drift` |
| DSP state, Saved, storage, audio path | `status.dsp`, `status.saved`, `status.storage`, `status.engine` |
| Base / output latency | `term.base-latency`, `term.output-latency` |
| Routing summary, runs line | `status.routing`, `status.runs` |
| Stim HP / floor | `term.stimulus-protection`, `ctl.out-floor` (source rows: Stimulus limit, Protection floor) |
| Sens Factor, orientation | `term.sensitivity`, `term.orientation` |
| Output level, trims, effective level | `ctl.level`, `ctl.trim`, `ctl.effective-level` |
| Ladder mic levels, verdict, validity | `term.level-ladder`, `term.expected-level`, `term.ladder-stale` (source row: Ladder validity) |
| Mic meter RMS / peak | `ctl.mic-meter` |
| Room noise level + spectrum | `term.room-noise` |
| Grade glyphs, take count | `term.grade`, `term.take` |
| Run header block / segment / time left | `term.block`, `term.segment`, `metric.time-left` |
| Q10, SNR, SNR source, Δ, convergence | `term.q10`, `term.snr`, `term.snr-source`, `metric.block-delta`, `term.convergence` |
| Period, Hadamard order | `term.period`, `term.hadamard` |
| Lag spread, arrival, `re L`, polarity, clipping | `term.lag-spread`, `term.arrival`, `term.re-ref`, `term.polarity`, `term.clipping` |
| Analyze readout, smoothing, relative delay, σ | `term.magnitude` (per panel), `term.oct-fraction`, `term.relative-delay`, `term.sigma` |
| Design card and inspector metrics | the `metric.*` key of each (latency, pre-ringing, max cut/gain, fit, summation loss, make-up, cut-only trim), `term.taps`, `warn.fir-truncation` (FIR error), `term.target-level`, `term.sub-align`, `metric.runtime` |
| Export lines | `term.wav-float`, `term.taps`, `metric.latency`, `term.metadata`, `term.gains-statement` |
| Verified vs predicted | `metric.verify-diff` |
| SPL figures, unit line, clip, RTA bands | `gen:slm|…`, `gen:unit|…`, `term.clip-led`, `term.rta` |
| Live TF frames, delay, averaging, coherence | `metric.live-frames`, `metric.live-delay`, `ctl.tf-averaging`, `term.live-coherence` |

### 3.10 Where an 18-year-old gets stuck (audit for batch 2)

Walked Setup → ladder → measure → design → export with the §3 persona. Gaps to close in batch 2 (texts) and with worker-ui
(flows):
1. **Setup §1, devices:** nothing says *which* output device to choose (the one feeding your amplifiers) or what "Input
   channel 1/2" means. Add a one-line hint per select and a tooltip with how to find out (the interface's outputs that go to
   the amps).
2. **Orientation 0°/90°:** no explanation of which way to point the mic, or how to tell which the cal file is for (file name
   or manufacturer's page). Add both.
3. **Safety checklist:** "the amplifier chain is at a safe gain" assumes you know what that is. Add `? How do I check this?`
   (turn amps down to about a quarter, no limiter bypass, …, neutral).
4. **Profile limit `outputs 1–3 (strict)`:** "strict" isn't explained in place; tooltip says why only 1–3 can play.
5. **Level ladder grid:** the per-step mic numbers have no "good" reference. Add the expected rise per step and the verdict
   text per row.
6. **Measure:** `◎ left`, grade dots and `Q10` in the rail need visible meaning on first contact (Learning caption + tooltips,
   batch 2). "Start delay" should say why you'd use it.
7. **Run monitor:** "SNR est. (room noise)", "drift 8.02 ppm (provisional)": plain words in the tooltip with "nothing to do".
8. **Design:** the seven parameter groups (Target, Averaging, Correction, …) are pure jargon for a newcomer. Each group needs
   a one-line caption in Learning mode ("Target: the sound you aim for"), and "defaults" must say "safe to leave as is".
   `Choose roll-off profile` needs to say what a profile is and where it comes from.
9. **Export:** "Your system feeds Sub with sum / average" needs `? How do I find out?` (look at how your DAW/processor
   routes L and R into the sub output). Metadata keys (`preDelaySamples`, …) need human labels next to the key. "Send to
   mugge" is removed from the product UI (ruling: hidden until US-006).
10. **Errors that end in "a bug, keep the session file":** add how to report it (where, what to attach).
11. **Status bar:** "DSP not loaded" (what's DSP, does it matter now?) and "storage not persistent" (what to do: allow it in
    the browser, or export the session).
12. **Disabled buttons** all have reasons; check that every reason names the next step (several say only "not available").

**Texts for the gaps above** (batch 2; facts AE-checked, placement worker-ui):
1. Output select hint: `The interface whose outputs go to your amplifiers (or to your playback system's inputs), not the
   computer's own speakers.` Input channel hint: `The input your measurement mic is plugged into (1 = the first mic input).
   Speak near the mic: the meter should move.`
2. Orientation hint: `0° = the mic points at the speakers. 90° = the mic points straight up, the usual choice with speakers
   around you. Use the cal file that matches the way you point it (the 0° and 90° files differ mainly above about 5 kHz):
   its file name (e.g. “_90deg”) or the maker's download page says which.`
3. `? How do I check this?` (safety checklist): `Turn every amplifier's gain well down (e.g. about a quarter of the knob's travel), or to the setting you
   know is safe for this rig; the level ladder finds the rest. Make sure no limiter is bypassed and no fader (DAW, mixer, processor) sits above where it normally
   is. Then start: einmessen ramps up slowly from −50 dBFS, and STOP (Esc or Space) works at any time.`
4.–7. Covered by the glossary: `term.profile-limit`, the §5.6 ladder rows, `term.grade`, `term.cluster`, `term.q10`,
   `ctl.start-delay`, `term.snr-source`, `term.drift-provisional`.
8. Learning captions for the Design inspector groups, each ending in what's safe:
   - Target: `The sound you're aiming for. The defaults are a safe start.`
   - Averaging: `Which positions count, and whether the bass comes from the seats right around the head. Safe to leave as is.`
   - Smoothing (only where a smoothing field exists; there's no separate group): `How much detail the correction follows: fine
     in the bass, broad up high. Safe to leave as is.`
   - Correction: `Where and how strongly each speaker is corrected; it only ever cuts. Safe to leave as is.`
   - Crossover: `How neighbouring speakers hand over to each other. Change it only to match your speakers.`
   - Sub: `The sub's protection filter and its timing against the tops; einmessen finds the timing itself. Safe on auto.`
   - LF phase correction: `Makes the deepest bass arrive on time with the rest, at the cost of latency and some pre-ringing in the
     deepest bass. On in the DJ variant if the sub's roll-off check passes.`
   - Filter: `How long the filters are and how much delay they add. Each variant's default fits its use.`
   - Metrics: `Numbers that describe the result. Hover any of them to see what's good.`
   - `Choose roll-off profile` tooltip: `A roll-off profile describes how the sub's level falls off in the deepest bass. The LF
     phase correction needs it to undo the sub's delay there. By default it comes from this session's measurements; you can
     load one from another session file, e.g. a broad, clean measurement of the same sub.`
9. Sub feed `? How do I find out?`: `Look at how your DAW, mixer or processor sends L and R to the sub's output. Both at full
   level into one bus = Sum. Each at half level, or a “mono (L+R)/2” setting = Average. Not sure? Choose Sum, load the filters
   and run Verify: a sub about 6 dB too quiet usually means your system averages (about 3 dB means a −3 dB pan law: add
   +3.01 dB).` Metadata keys are shown as `Human label (key)`, labels below (META_LABELS).
10. Bug-report line (after "keep the session file and report it"): `To report it: export the session file (Session → Export
    session file), note what you did just before, and send both to {reportTarget}.` `{reportTarget}` is one constant
    (`REPORT_TARGET`), shown wherever a text says "report it": `the einmessen issue tracker (github.com/ela2342/einmessen/issues)`
    (owner decision), rendered as a link to https://github.com/ela2342/einmessen/issues wherever the UI can show one (plain text
    in files and exports). Only this one constant names it; the texts use `{reportTarget}`.
11. Status bar: `DSP engine not loaded` → `Normal until you open Design: it loads by itself then, in a few seconds.`
    `! storage not persistent` → `The browser may delete einmessen's data when the disk gets full. Export a session file after
    each venue; some browsers let you allow it in the site settings.`
12. worker-ui audit: every disabled reason names the next step; `not available` alone is never enough.

Metadata labels (`Human label (key)`): format `Metadata format`, formatVersion `Metadata format version`, generator `Made
with (einmessen and engine versions)`, variant `Variant (internal id)`, label `Variant name`, template `Template it started
from`, createdAt `Exported at`, designedAt `Designed at`, session `Session`, sampleRate `Sample rate, Hz`, designFingerprint
`Fingerprint of these files (tells exports apart)`, latencyMs `Latency per driver, ms`, latencyMaxMs `Largest latency, ms`,
files `Files and their channels`, topology `Speakers and outputs`, routingSource `Where the routing comes from`, gains `Gains
statement`, notes `Notes`, conditions `What your playback system must do`, safetyNote `Safety note`, alignment `Sub delay
and polarity`, checks `Checks einmessen ran on the filters`, preRinging `Pre-ringing figures`, weighting `How the positions
were weighted`, micCal `Mic calibration file`, allowUncalibrated `Designed without a cal file`, measurements `Measurements
used`, warnings `Warnings`, preDelaySamples `Pre-delay in samples, = the filter's latency`, extraDelaySamples `Extra delay in
samples (alignment)`, lengthSamples `Filter length in taps`.

Engine missing: `The measurement engine didn't load. Reload the page (Shift+Reload); if it stays, the banner above says why.`
Engine still loading: `Not available yet: the engine is still loading (a few seconds). If it stays, reload the page.`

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

**Mic level gauge in dB SPL (BUG-098; D-063, D-052):** with a cal file (sensitivity present), the Safety & level gauge's main
figure is `≈ {x} dB SPL (Z)` (unweighted, the same reading the mic meter takes; `dB SPL` once checked with a calibrator), and the second
line keeps the digital input level the mic's safety limits use: `mic input −42.3 dBFS RMS · peak −30.1 dBFS`. The bar, its
room-noise mark and its clip/limit marks stay on the dBFS scale and are labelled in dBFS (the safety limits are electrical
and never shown in dB SPL). Without a cal file: dBFS only, as today. Tooltip `ctl.mic-meter`; value line `≈ dB SPL from your
cal file's sensitivity; the limits use the dBFS input level.`

**Measure with no position selected** (dashboard defect): start button `▶ Measure · choose a position first` (disabled), reason
`Choose a position in the list, then measure it.`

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
  these stop by themselves at the end. The live TF runs until you stop it (§13.3).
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
  In review, the next start keeps the pending take first (toast `Kept P{n}. Delete it in its ⋯ menu if you don't want it.`,
  or `Kept P{n} (take {k}, now active). Delete it in its ⋯ menu if you don't want it.`), then starts. While the last run is
  still being analysed (about a second), the start waits with `The last run is still being analysed.` Redo → idle on the
  same position, not focused.


### 5.6 Level ladder and acoustic watchdog (E-14b) — P0

A measurement starts only after a valid **level ladder**: the engine plays pink on one driver at a time, rising slowly and
continuously (0.6 dB per second, D-050) from −50 dBFS up to the measurement level (≤ cap), and checks that the mic level rises
with it. The acoustic watchdog
also guards every later playback.

- **Where:** Setup §4 *Safety & level*, below the output level, as `Level ladder`, replacing the level checks as the required
  step (the level checks stay as an optional manual look, available only after the ladder).
- **Before the ladder** (chain gain unknown, AE E-14b): every output on a channel without a valid ladder is limited to
  **−50 dBFS RMS**, Identify included. Identify buttons then read `▶ 1 s · quiet test tone, −50 dBFS (before level
  calibration)`, and the level control shows `−50 until the level ladder has run` for those channels. Level checks are
  disabled with "Run the level ladder first". Setup order: Identify (quiet) → level ladder → optional level check → measure.
  If the engine still refuses an output with `ladder-required` (a UI bug, since the UI shouldn't offer it), show inline
  `✕ Not played: this channel needs the level ladder first (above −50 dBFS).` and log the code. Measure shows a compact ladder status row above the start button.
- **Which speakers** (BUG-088): above the start button, `Level ladder for:` with one toggle chip per speaker (all on by
  default, remembered in the session; tooltip `term.level-ladder`, value line `Each speaker is checked on its own; with two or
  more, they're also checked together at the end.`). None chosen: start disabled with `Choose at least one speaker for the
  level ladder.` The start label lists only the chosen ones; the joint step runs only with ≥ 2. A measurement that includes
  a speaker without a valid ladder is disabled with `Run the level ladder for {driver} first.`
  A new ladder replaces the previous ladder's result entirely. Only when the chosen speakers drop ones the current valid
  ladder covers, a line next to the start button, before the run: `! This replaces the earlier level ladder: {Main L and
  Main R} won't have a valid level check afterwards. Add them to this run, or run them again later.`
- **Start button** (§5.3 label rule): `▶ Level ladder · L R Sub · −50 → up to {top} dBFS · rising 0.6 dB/s · up to {total} s` ({top} = the planned level, ≤ the live cap; the ladder stops rising as soon as a driver is about 30 dB above the room noise). It needs the
  before-any-sound checklist. No shortcut, no auto-start, and STOP/Esc/hidden tab work as always.
- **Progress:** one row per driver. While a driver ramps, its row shows the output level rising (`−50 → {top}`, now `−43.2`)
  and the mic level following it (`mic −58.7 dBFS · +7.1 dB since start ✓ following`); reference columns keep the readings
  at −50, −35 and the level it stopped at, for the record. Each row ends with `✓ ok` or `✕ {reason}`. Header: `Ladder · Sub · −43 dBFS → {top} ·
  up to 00:18 left`. Drivers run one after another.
- **Result:** `✓ Level ladder ok 23:41 — valid for this setup` (green chip in §4 and in Measure's status row).
- **Abort texts** (one line cause + one line action; numbers from the event; the code goes in the tooltip's value line):

  | Code | Text |
  |---|---|
  | `ladder-peak` | `✕ Stopped: the mic peaked at {x} dBFS on {driver} at {level} dBFS. Lower the amp gain or move the mic away, then repeat.` |
  | `ladder-loud` | `✕ Stopped: {driver} was louder at the mic than expected at {level} dBFS ({x} dB over). Check the amplifier gain before going on.` |
  | `ladder-busy` | `✕ Not started: a level ladder is already running. Wait for it to finish, or press STOP to end it.` |
  | `ladder-checks-failed` | `✕ Stopped: einmessen's level-check analysis failed (an internal error), so nothing was confirmed and the sound was stopped. Repeat the level check; if it happens again, keep the session file and report it to {reportTarget}.` |
  | `checks-stalled` (BUG-102, latched stop) | `✕ Stopped: einmessen's safety checks stopped keeping up while {driver} played (no result for {s} s), so the sound was stopped to be safe. Nothing was saved. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the step. If it happens again, keep the session file and report it to {reportTarget}.` Measurement-texts line: `The safety checks during playback stopped keeping up, so einmessen stopped to be safe. Close other heavy programs, then repeat.` |
  | `gate-tripped` (the audio-thread gate muted: the page missed its heartbeat; when it came first and the watchdog trip that follows only saw the sound gone, it names the stop; a loud watchdog trip (mic peak, too loud, louder than expected) keeps its own text, AD) | Ladder: `✕ Stopped on {driver} at {level} dBFS: einmessen's page stopped answering for a moment, so the output's safety gate muted the sound to be safe. This usually means the computer was too busy: close other heavy programs or tabs, then repeat the level ladder. If it happens again, keep the session file and report it to {reportTarget}.` Measurement-texts line (replaces `The output safety gate muted the run. Measure again.`): `einmessen's page stopped answering for a moment, so the output's safety gate muted the run to be safe. Close other heavy programs, then measure again.` |
  | `ladder-no-signal` | `✕ Stopped: no sound from {driver} reached the mic at −35 dBFS. Check the routing, the amplifier (on, not muted) and the speaker cable, then repeat.` |
  | `low-confidence` (info; the output is confirmed at the top level the ramp reached; reason from `confirmGateCode`; chip `✓ confirmed · low confidence`) | `ⓘ {driver} is confirmed at {L} dBFS, with low confidence: {reason}. Measuring works at this level; the result shows how clean it is. A quieter moment, more amplifier gain or a closer mic would give a clearer check.` Reasons: 'detect' → `its test signal was only weakly detected`; 'rise' → `its signal stayed too weak to check that it rises properly with the level`. Value line: `{m} dB relative to the room noise in its band` (information only). |
  | `aborted`, source audio context (chip `stopped`) | `✕ Level ladder stopped: the browser stopped einmessen's audio (the audio context is {state}). Nothing else plays. Reopen audio, then repeat the level ladder.` |
  | `aborted`, source tab hidden | `✕ Level ladder stopped: einmessen's tab was hidden (another tab or window in front), and einmessen stops all sound while it's hidden. Nothing else plays. Come back to this tab, then repeat the level ladder.` |
  | `aborted`, source output device lost | `✕ Level ladder stopped: the audio output device disappeared (unplugged, switched off or changed by the system). Nothing else plays. Reconnect it, reopen audio, then repeat the level ladder.` |
  | `aborted`, your own stop or STOP, or no source | `✕ Level ladder stopped. Nothing else plays; repeat it when ready.` (unchanged) |
  | `programme-input-lost` (chip `input lost`) | `✕ Level ladder stopped: the programme input (the music feed einmessen listens to) {disappeared / ended}. Nothing else plays. Reconnect it, or close it in Setup, then repeat the level ladder.` |
  | `level-above-confirmed` | `✕ Not started: {level} dBFS is above what the level ladder confirmed for {driver} ({confirmed} dBFS), which already gives {margin} dB above the room noise. Lower the level to {confirmed} dBFS. If a region of the result is still noisy (often the deep bass), use more blocks instead of more level.` (refusal at a measurement start, not a ladder stop) |

  `{level}` = the channel's top hold level, `{cap}` = the live cap (never a fixed number). If the event doesn't carry `{level}`,
  write `at its highest allowed level`.

  **Chain check above −35 dBFS** (D-056, architecture §3.1 chain attestation; nothing visible while every planned level is
  ≤ −35 dBFS):
  - **Placement:** a secondary button `I have just checked the amplifier chain` (`ctl.chain-checked`) next to every start
    button whose program goes above −35 dBFS (level ladder, Measure start, live TF start, level check), shown only
    then. After the click: `✓ chain checked · {s} s` counting down from 60; it covers **one** start and is used up by it, also
    if that start is refused. STOP, disabling output, a device change or a routing change cancel it (`chain check cancelled`).
    Agents never click it.
  - **Start button disabled reason** (no attestation): `Above −35 dBFS, each start needs a fresh chain check: look at your
    amplifiers and faders, then click “I have just checked the amplifier chain”.`
  - **Programs in a sequence** (ladder channels, multi-step runs; architect + AD ruling, architecture §3.1): each program above
    −35 needs its own operator check. The sequence pauses **in the silence between programs** (nothing plays while it waits)
    with `Next: {driver} on output {out}, up to {level} dBFS (above −35 dBFS). Check the chain, then continue.`, the chain-check
    button and `Continue` (disabled until checked). There is no "for the whole ladder" or "don't ask again" option and no
    automatic continue: `Cancel`, STOP, or no check within 3 minutes at the ask (the engine's wait limit, `chain-wait-timeout`; the 60 s belong to
    a single start's check outside a sequence) ends the sequence (`Ladder ended before {driver}: no chain
    check. Start the ladder again to continue.`; for runs: `Run ended before {driver}: no chain check. Nothing was saved.`).
  - **Waiting for the test rig's check** (strict/automation profile only, engine polls the GO file ≤ 2 s, up to 180 s): ladder
    status `Waiting in silence for the test rig's chain check before {driver} (output {out}, up to {level} dBFS). Nothing plays.
    You can also check it yourself.` (the pause panel shows at the same time). Timeout `chain-wait-timeout`: `✕ Ladder ended
    before {driver}: no fresh chain check arrived within 3 minutes. Nothing was played on {driver}. Start the ladder again to
    continue.`
  - The pause panel sits under the guide/banner strip on whatever view is open. `Continue` is disabled with `Click “I have just
    checked the amplifier chain” first.`; `Cancel` ends the sequence. **Verify** (ladder ≤ −35, then one measurement per input
    above −35): its start button needs no check; the pause comes before each measurement, and the status line reads
    `Paused before measuring input {input}: nothing plays. Check the chain, then continue.`
  - Refusals and stops:

  | Code | Text |
  |---|---|
  | `chain-attestation-required` | `✕ Not started: above −35 dBFS each start needs a fresh chain check (within the last 60 s). Look at your amplifiers and faders, click “I have just checked the amplifier chain”, then start again. Nothing was played.` |
  | `chain-attestation-invalid` | `✕ Not started: the chain check couldn't be used (internal error). Nothing was played. Check the chain again and retry; if it repeats, keep the session file and report it.` |
  | reason `chain-routing-not-diagonal` (appended to `chain-attestation-required`) | `Reason: the test rig's chain check found that the approved reference setting of your playback software doesn't send each einmessen output to exactly one hardware output (one reaches two, or two reach one; headphone outputs count too). einmessen limits each speaker's power from one gain per output, so it can't tell how much power each speaker gets. The rig's owner has to change the routing to one to one and record and approve a new reference; until then nothing starts above −35 dBFS.` |
  | reason `chain-routing-unknown` | `Reason: einmessen can't work out exactly how loud the approved reference setting of your playback software plays its outputs: an effect or automation is active on einmessen's path, or the routing is unusual. The rig's owner has to bypass it (or approve a limit for that effect) and record and approve a new reference; until then nothing starts above −35 dBFS.` |
  | reason `chain-differs-from-reference` | `Reason: your playback software isn't set as in the approved reference: a fader, an effect, the routing, a track's record or monitoring setting, or the audio device differs. Put it back as in the reference (or undo your last change there), then start again. On the test rig, the chain check's terminal output lists what differs.` |
  | reason `chain-unreadable` | `Reason: the chain check couldn't read your playback software (not running, not answering, or the check itself failed). Start it with the project open, then start again.` |
  | reason `chain-not-stopped` | `Reason: your playback software is playing, paused or recording. Stop its transport, then start again (einmessen plays through input monitoring, which works with the transport stopped).` |
  | reason `no-reference` | `Reason: there's no approved reference setting of your playback software to compare with, so the check can't confirm the chain is safe. The rig's owner has to record and approve one first.` |
  | reason `reference-not-approved` | `Reason: the reference setting of your playback software exists but isn't approved by the rig's owner, or has changed since it was approved. Above −35 dBFS nothing starts until a reference is approved.` |
  | reason `chain-nogo-unknown` | `Reason: the chain check said no without a reason einmessen knows. Treat the chain as unsafe: check it, and if it repeats, keep the session file and report it to {reportTarget}.` |
  | age of the check (NG-4, once, after the last reason line) | ` (chain check at {HH:MM:SS}, {n} s ago)`; without a time: ` (time of the check unknown: treat it as old)`. The check file carries only source, verdict, reasons and time (NG-2), so the texts never name the program or what differed. |
  | `output-peak-tripped` | `✕ Stopped: einmessen's own output peaked higher than this program was checked for ({x} dBFS, allowed {y} dBFS). Output is off and disabled; nothing was saved. That points to a fault in einmessen, not in your chain: keep the session file and report it. Do the before-any-sound checklist again before playing anything.` Ladder stop (BUG-129): `✕ Stopped on {driver} at {level} dBFS: einmessen's own output peaked higher than this test was checked for ({peak} dBFS, allowed {allowed} dBFS), so the output was muted and disabled. Nothing was saved. That points to a fault in einmessen, not in your chain: keep the session file and report it to {reportTarget}. Do the before-any-sound checklist again before playing anything.` Measurement-texts line: `einmessen's own output peaked higher than this run was checked for ({peak} dBFS, allowed {allowed} dBFS): a fault in einmessen, not in your chain. Keep the session file and report it; do the before-any-sound checklist again before measuring.` |

  - **Output band, while playing above −35:** the value line names how the start was attested: `started 21:03 · chain checked by
    you` or `started 21:03 · chain checked by the test rig` (from `playing.chainAttestation`).

  **Protection limits after an import or device change** (AD challenges §54, IC-1…IC-3): import clears every confirmation
  (protection high-pass incl. the tweeter limit, the per-driver limit, the acoustic references; values stay as proposals,
  the protection floor stays); confirmations are bound to the audio device; older local sessions count as unconfirmed once.
  The affected rows and the safety check show `! Confirm the protection limits for this rig: {reason}. The values are kept
  as proposals; check them against your speakers' data sheets, then confirm.` with `{reason}` = `this session comes from a
  file` / `this session was set up with another audio device ({device})` / `this session was saved by an older einmessen
  version`. Until confirmed, those drivers don't play.

  **Riskier setup change → safety check again** (topology-risk, the existing trim rule: a change that raises what may
  play disarms and marks the ladder stale; the less risky direction changes nothing). The start buttons' reason, mapped per
  case, never the engine's phrase:
  - chain gain entered: `Run the safety check again: you entered a chain gain for output {n}, so its driver may now play
    louder than before.` · lowered: `Run the safety check again: you lowered output {n}'s chain gain, so its driver may now
    play louder than before.`
  - new output: `Run the safety check again: you added output {n}, and it hasn't been checked yet.`
  - protection HP lowered: `Run the safety check again: you lowered output {n}'s protection high-pass from {old} Hz to {new}
    Hz, so more bass now reaches that driver.`
    Removed altogether (engine `{old} → none`): `Run the safety check again: you removed output {n}'s protection
    high-pass ({old} Hz), so more bass now reaches that driver.`
  - undescribed output described: `Run the safety check again: you described the speaker on output {n}, so it's no longer
    held to the −35 dBFS limit for undescribed outputs and may play louder than before.`
  - topology removed: `Run the safety check again: you removed the speaker description, so einmessen's older rules for
    outputs apply again and a speaker may play louder than before.`
  - any other case: `Run the safety check again: a change in Speakers & routing can let a speaker play louder than before.`

  **Driver power data** (BUG-069, SAFE-2; `ctl.pe-max`, `ctl.z-min`, `term.power-limit`): on the way row, `+ power data` next to
  `+ protection HP`, same pattern (enter → confirm). Fields `Rated power (Pe)` 0.5–5000 W, `Minimum impedance` 1.0–32.0 Ω.
  - Confirm button `Confirm power data`; disabled with `Enter both values first (rated power and minimum impedance).`, or
    `Rated power must be 0.5–5000 W.` / `Minimum impedance must be 1–32 Ω.`
  - State line: `✓ power data confirmed · {pe} W, {z} Ω` · `! Power data entered but not confirmed: it doesn't count until you
    confirm it.` (`driver-limit-unconfirmed`) · `! Confirm the power data for this rig: {reason}.` (reasons as for the protection
    limits) · `ⓘ No power data: only the level cap limits this driver.`
  - **Chain gain field** (owner, 2026-12-25; `ctl.chain-gain`): one optional field per output, on the same row as the power
    data: label `Chain gain`, unit `dB`, empty = not entered. Hint under it: `Optional. Only used for drivers with confirmed
    power data: einmessen then keeps them within a quarter of their rating.` Any number counts as entered as soon as it's
    typed; no confirm button, no range warning, no dialog (it's your value). It's used only together with confirmed power data;
    without power data it changes nothing.
  - Limit line (architecture §3.1; one source: this output's entered chain gain; per driver with confirmed power data):
    `Limit {L} dBFS (from your power data and this output's chain gain)`, with `{L}` = what actually
    applies, min(cap, power limit); when the cap binds: `Limit {cap} dBFS (level cap; the power limit {L_max} dBFS isn't
    reached)`. Unconfirmed or empty power data: `No power limit: the level cap applies.`
  - Without a chain gain for this output (`driver-limit-unknown-gain`, SG-3/SG-6): the driver is refused at every level,
    because even −35 dBFS could be up to about 8× its rated power: `✕ Doesn't play: {driver} has confirmed power data, but
    no chain gain is entered for output {n} (how much your mixer, processor and amplifier raise it), so einmessen can't work
    out which test level stays within the driver's rating. Two ways out: enter this output's chain gain in Setup → Speakers &
    routing, next to the power data; or press "Remove power data" for {driver}, so it plays without a power limit and only
    the level cap applies.` Next to `Confirm power data`, while this output has no chain gain: `Without a chain gain for this
    output, confirming blocks this driver. Enter it next to the power data.`
  - Ladder result, when the power limit lowered a driver's top (`limitedBy.code = 'driver-limit-estimate'`): `ⓘ {driver} went
    only up to {L} dBFS: its power limit (a quarter of its rated power, from your power data and this output's chain gain).`
    If its check stayed weak there, the `low-confidence` note follows.
  - Chain gain facts (AE, 2026-12-24, US-009 derivation): chain gain = voltage gain from einmessen's output to the speaker
    terminals, dB re 1 V (terminals get 10^((L + gain)/20) Vrms at L dBFS). Worked out as DAC term 20·log10(V_FS·1.414)
    (e.g. 4.9 Vrms → +16.8 dB) + playback-software gains (faders, sends, plug-ins) + amplifier gain at full knob (e.g. 42.4 V /
    1.0 V → +32.6 dB). Key sentence: "When unsure, enter the higher value: too high only limits more, too low removes
    protection." A raised knob or fader after entering isn't seen by einmessen.
  - Refusal `driver-limit-below-floor`: `✕ Not started: with these power values and this chain gain, even einmessen's quietest
    test level would be too much for {driver}. Check the values (the thermal “Pe” rating, Re) and your amplifier gain.`
  - Level control stops at the limit, with the reason `ⓘ Limited to {L_max} dBFS by {driver}'s power rating.` Displayed
    limits are rounded down (never louder than the true value).
  - Refusal `level-above-driver-limit` (the engine refuses, it doesn't clamp): `✕ Not started: {level} dBFS is above {driver}'s
    power limit ({L_max} dBFS, a quarter of its rated power). Lower the level or that driver's trim to {L_max} dBFS or below.
    Nothing was played.`
  - Plausibility warnings: `! {z} Ω is unusually low for a speaker; check that it's Re from the data sheet.` (< 2 Ω) ·
    `! {z} Ω is unusually high; most drivers are 2–16 Ω. Check that it's Re, not a system value.` (> 16 Ω) · `! {pe} W is
    unusually low; check that it's this driver's thermal rating.` (< 1 W) · `! {pe} W is unusually high for a tweeter or mid;
    that's probably a system or program rating. Use the driver's own thermal rating.` (> 2000 W on a high/mid way).

  **GOAL texts (AE-checked, engine-spec E-93 v1.86):**
  - Mic plausibility (warning, not a block; `result.micCheck`): above the ladder start button (available before the first
    program) and in the ladder result. (Setup → Room noise has no such data yet.) First sentence, with the self-noise
    estimate d: `! The mic seems to read about {d} dB too low: its own background hiss is quieter than this mic model makes.`
    Without d (fires below 22 dB(A)): `! The room reads {y} dB(A); real rooms are rarely below 25 dB(A).` Then: `einmessen
    tightens its mic safety limits by {min(d, 15) | 15} dB for this session and measures relative to the room instead of in
    dB SPL. Set the mic's input volume to maximum (Mac: Audio MIDI Setup → {mic} → Input volume), or raise the gain on your
    interface for an analog mic, then record the room noise again. Less likely: the wrong input is selected.`
  - Ladder result per driver, ✓ = confirmed (not tied to the margin); at the user's bound: `✓ Stopped at your highest level
    ({L} dBFS): {m} dB above the room noise.` (plus the low-margin note, which recommends more blocks, never raising the bound); target `✓ Reached its target loudness at {L} dBFS (≈
    {spl} dB SPL, {m} dB above the room).` · +30 stop `✓ Loud enough above the room at {L} dBFS ({m} dB above the room
    noise).` · electrical limit `✓ Stopped at the safe electrical limit ({L} dBFS): {m} dB above the room noise.` plus the
    `low-margin` note when m < 30. Not confirmed: the existing ✕ texts. Shown in addition to any other stop text, never
    instead of one (AD LS-2/LS-4).
  - Disturbed blocks re-taken (only if in scope): progress `Block {n} was disturbed by a short noise and is being measured
    again.`; result card `{k} of {N} blocks were measured again because of short noises; the result uses only undisturbed
    blocks.`; with one left: `Only one undisturbed block: lower accuracy. Measure again in a quiet moment if you can.`;
    none left: `✕ Stopped: every block was disturbed by noise, so einmessen couldn't get a clean measurement. Wait for a quiet
    moment (no talking, doors or traffic), then measure again. Nothing was saved.`; speaker level changed > 3 dB between
    blocks (never re-taken): `✕ Stopped: the speaker's level changed during the measurement, so something in the chain
    changed (a fader, an amp, a gate). Nothing was saved. Check the chain, then run the level ladder and measure again.`

  **Ignored unlock file** (D-058, Setup → Safety & level, engine report): `! A safety-unlock file (local/safety-unlock.json) is
  present, but einmessen ignores it: no file can loosen the safety limits. Delete it to remove this note.`

  **Warnings and info during the ladder** (shown in the result list below the ladder grid; the ladder goes on). `{driver}` = the speakers in the engine's `warningOuts`, joined `Main L and Sub` / `Main L, Main R and Sub` with the verb in plural (`aren't audible yet`); with none, `A speaker`:

  | Code | Text |
  |---|---|
  | `noisy-room` (warning) | `! The room isn't quiet (music or talking?). Pause the noise for a clean result.` |
  | `late-presence` (info, never a warning; `silent-at-start` is the same message) | `ⓘ The test signal only became detectable at {L} dBFS, because the room is louder than {driver} at low levels. That's normal; the check continued safely.` Without `{L}` (still nothing at the start): `ⓘ The test signal isn't detectable yet, because the room is louder than {driver} at low levels. That's normal; the check continues safely.` |
  | `low-margin` (info, {m} = +20…+30 dB) | `ⓘ {driver} reaches {m} dB above the room noise at {L} dBFS (the room is loud compared with this speaker). The measurement works; use {B} blocks for full accuracy.` |
  | `low-margin` (warning, {m} = +10…+20 dB) | `! {driver} reaches only {m} dB above the room noise. The measurement still works but will be noisier, especially in the bass: use {B} blocks (a longer measurement) for full accuracy. A closer mic or more amplifier gain would also raise the margin.` |
  | `low-margin` (warning, {m} below +10 dB, also negative: D-060, the signal is detected by correlation even below the room noise) | `! {driver}'s test signal is clearly detected, but {only {m} dB above | {|m|} dB below} the room noise in its band. The measurement will be noisy: use {B} blocks.` |

  **Margin phrase** in every ladder outcome line (`{m} dB above the room noise`): for m ≥ 0 `{m} dB above the room noise in its
  band`; for m < 0 `its test signal is clearly detected, but {|m|} dB below the room noise in its band`.

  **Per-driver result chip** (one line per driver in the result list below the grid, with the gain button; the grid column is too narrow for them; its tooltip shows the full text above, the code in the value line):
  `✓ confirmed at {level} dBFS · {marginDb} dB above room noise` (m < 0: `✓ confirmed at {level} dBFS · detected {|m|} dB below room noise`) · `✓ confirmed · low confidence` · `— not confirmed` (BUG-128: {driver} passed its own steps, but a later stop that names no driver ended the ladder; tooltip `{driver} passed its own steps, but the level ladder stopped later, so {driver} isn't confirmed. The reason is in the ladder's stop line.`; a driver the ladder never got to has no row) · `✕ no sound` ·
  `✕ peak too high` (ladder-peak) ·
  `✕ louder than expected` (ladder-loud) · `✕ stopped by watchdog` (watchdog-tripped). `{level}` = the level the ladder stopped at (the confirmed level), `{marginDb}` is measured (in-band level
  at that level minus the room noise), rounded to 1 dB.

  **Measurement levels from the ladder** (E-90, AE on QE Q1): after a ladder that stopped below the planned level, einmessen
  **applies** each channel's confirmed level automatically (common level = the highest confirmed level, trims ≤ 0; a lower
  level the user set is kept). Lowering is always safe, so there is no button to forget. Shown at the top of the ladder result
  list and as the value line of the level control:
  `✓ Measurement levels set from the level ladder: L −44.6, R −44.9, Sub −41.2 dBFS (each about 30 dB above the room noise).
  Lower is fine; higher is refused. For a cleaner result use more blocks.` (+ `Your lower level for {driver} is kept.` when it applies).
  - Raising the level or a trim above a channel's confirmed level: the control stops there, with the reason `{driver} is
    confirmed up to {confirmed} dBFS by the level ladder. Higher isn't needed (it's already about 30 dB above the room noise);
    for a cleaner result use more blocks.`
  - Confirmed levels more than 20 dB apart (beyond the trim range 0…−20 dB): the common level drops automatically to the
    lowest confirmed level + 20 dB. Never blocks a start (engine-spec v1.137 §0a: a warning never stops the next step). Note:
    `ⓘ The speakers differ by more than 20 dB at the mic ({list}); {driver} plays {x} dB below its confirmed level, still {m} dB
    above the room noise.` Margin unknown: without ", still {m} dB above the room noise". m < 0: `…, now {|m|} dB below the room noise.` {list} as `Main L −32.1, Sub −55.0 dBFS`. Its result shows the lower signal-to-noise ratio as usual; the low-margin note applies with the margin
    lowered by {x}.
  - **On hold:** auto-apply waits for worker-engine + AE: the ladder handle currently refuses any trim change since the ladder,
    so applied trims would make the next start fail (options: the handle accepts quieter trims, or is issued with them).

  After an abort, nothing else plays; the button reads `▶ Repeat level ladder · …` (not focused).
- **Stale** (`ladder-stale`: device, routing, safety policy or stimulus HP changed, a trim raised, or a reload; `{what changed}` = `acoustic watchdog tripped` · `audio was reopened` · `audio device changed` · `sample rate changed` · `safety policy changed` · `output N not in the ladder` · `protection high-pass of output N changed` · `kind of output N changed` · `trim of output N raised`): the chip turns
  `↻ Level ladder out of date ({what changed}). Repeat it before measuring.`, and outputs fall back to
  −50 dBFS, with the repeat button next to it (navigation only from other views).
- **Measure:** while the ladder isn't valid, the start button is disabled with the reason `Run the level ladder first (Setup →
  Safety & level)` and a `Level ladder…` link that only navigates. Disabled-reason priority (§5.5): after "safety check not
  done" and "not allowed by the safety policy".
- **Watchdog trip** during any later playback (measurement, live TF, preview): output stops, red banner per reason, and the
  ladder becomes stale. All start with `Stopped by the acoustic watchdog:` and end with `Nothing saved.` + the action:

  | Reason | Middle | Action |
  |---|---|---|
  | `mic-peak` | the mic peaked near full scale on {driver}. | Lower the amplifier gain or move the mic, then repeat the level ladder. |
  | `mic-rms-abs` | it got too loud at the mic on {driver} (above the safety limit). | Check the amplifier gain, then repeat the level ladder. |
  | `mic-rms-expected` | the mic heard {x} dB more than expected on {driver} (at {level} dBFS output). | Something in the chain changed (amplifier gain, routing); check it, then repeat the level ladder. |
  | `mic-lost` | the mic input disappeared. | Reconnect the mic and reopen audio. |
  | `mic-silent` | the mic went silent while {driver} played. | Check the mic and its cable, then repeat. |

  **After the program ended** (`watchdog-after-end`, BUG-064): a trip while nothing plays, when an Identify or level check
  on {driver} has just ended (remembered until the next start, no timer): `! The acoustic watchdog tripped just after
  {program} on {driver} ended ({level} dBFS): {middle} The output was already silent, so nothing more played. {action}`
  with {program} = `Identify` or `the level check`, {middle} and {action} from the table above (the middle's own
  "on {driver}" / "while {driver} played" dropped, since the sentence already names it). The output is disarmed as after
  every trip.
- More ladder states (worker-ui wording, approved): after a reload or audio reopen, `— Level ladder needed for this audio
  session (last ok 00:44)` (tip: "The ladder is valid for one audio session; the stored result is only a
  reference."); abort `ladder-no-acoustic-input`: `✕ Stopped: the input hears no room sound at all (a loopback or a dead
  input?). Choose the measurement mic as input, then repeat.`; abort `ladder-stale`: `✕ Stopped: the audio session changed
  during the ladder. Repeat it.`
- **Dock** (§12): run badge `● Ladder Sub · −41 dBFS · step 4/6`; the live lane shows the mic RTA and the `output (digital)`
  line of the current step; SPL keeps running. Nothing else changes.
- Learning mode caption: `The app raises the level step by step and checks that the mic follows. If anything is louder or
  stranger than expected, it stops.`

---

### 5.7 Safety overrides (D-064, architecture §16; draft, AD risk notes pending)

Owner: *"Every time safety prevents something, there should be the possibility to say 'I understand and accept the risk',
with ample visual indication to the override being active."* Overrides are in memory only, per rule, and end on reload,
session or device change. Agents can't grant them (OS verification).

**Tokens:** `--override: #ff2bd6` (hot magenta: not used for any status, trace or channel) and `--override-hatch:
repeating-linear-gradient(135deg, var(--override) 0 6px, #0c0b14 6px 12px)`. The state is never shown by colour alone;
there is always text.

**(1) While any override is active** (every view, every breakpoint, also on the dashboard):
- A 4 px `--override` frame around the whole window, and an 8 px hatched strip along the top edge.
- A banner under the top bar (not dismissable): `⚠ Safety override active: {rule} · {rule} … · End all`. Each rule is a chip
  with its own `End` (✕); hovering a chip shows what it allows and since when (`since 21:04 · level cap raised to −12 dBFS`).
- Window/tab title prefixed: `⚠ OVERRIDE · einmessen`.
- Output band: badge `⚠ override ({n})` on the left of the level; while a program plays under an override, the band adds
  `· under override: {rules}` and its background gets the hatched strip.
- STOP area: a small `⚠` badge on the STOP button's corner; STOP itself is unchanged and always works.
- Safety chip in the top bar turns `--override` with the text `override`.
- Start buttons whose program uses an override get a second line `⚠ Starts under override: {rule}`.
- Ending: `End` per rule and `End all`, one click, no verification; toast `Override ended: {rule}.` Automatic end: toast
  `Safety overrides ended: {reload | session changed | device changed}. All safety rules apply again.`

**(2) Grant dialog** (opened from `Override…`; modal, not dismissable by clicking outside):
- Title `Override: {rule name}`.
- `What this rule does:` {one line, from the rule's tooltip short}.
- `With the override:` {what's allowed}; for `raise-to`, a field `New limit: [ ] {unit}` with its hard ceiling stated
  (`up to 0 dBFS`).
- `The risk:` {the rule's risk text below, in full, never truncated}.
- `Lasts until you end it, reload the page, or change the session or device. Everything made meanwhile is marked.`
- Buttons: `Cancel` (default focus) and `I understand and accept the risk`, which turns the override on. Cancel changes
  nothing. Enter never confirms.

**Override all blocks for this session** (one clearly marked action, in the safety chip's menu and in every override dialog
as a secondary link `Override all safety blocks instead…`):
- Same dialog, titled `Override ALL safety blocks for this session`, listing every rule with its one-line risk (the table
  below, short form), then `I understand and accept all these risks`.
- Indication: the banner reads `⚠ ALL safety blocks overridden · End`, the title `⚠ ALL OVERRIDDEN · einmessen`, the frame
  doubles to 8 px, and every start button's second line reads `⚠ Starts with all safety blocks overridden`.
- `End` ends all at once (no per-rule chips in this mode). Everything made meanwhile is marked `⚠ made with all safety
  blocks overridden`.

**(3) Risk texts per rule** (§16.2; AE/AD to check the facts; `{…}` from the rule):
| Rule | Risk text |
|---|---|
| Level cap | `einmessen may send up to {value} dBFS instead of {cap}. Every 6 dB doubles the voltage (four times the power). Depending on your amplifiers that can overheat small speakers or destroy tweeters within seconds, and hurt ears near the speakers. The dialog shows what {value} means in watts for each speaker with power data.` |
| Ramp rate | `Levels may rise faster than 6 dB per 10 s ({value} dB/s, or instantly). If something in the chain is wrong, it gets loud before you can reach STOP or hearing protection.` |
| Signal types | `einmessen may play sweeps: a tone gliding through all frequencies. A sweep puts its full level into one frequency at a time, including a tweeter's resonance, and into deep bass for a tweeter without a filter; at higher levels it can damage tweeters and is very unpleasant to hear.` |
| Allowed channels | `Outputs beyond {allowed} may play. Whatever is connected there gets test noise, and einmessen hasn't checked what it is: other speakers, a recorder, or an engineer's headphones or in-ear monitors, where it can hurt the person wearing them. The dialog lists those outputs by name.` |
| Output device rule | `einmessen may play to a device the safety profile doesn't expect, for example an interface that feeds the amplifiers directly, without your playback software's attenuation in between. That can mean hundreds of watts into speakers rated for far less. The approved chain gain doesn't apply to that path, so the power limits can't protect the speakers there.` |
| Sample-rate policy | `einmessen may open the device at {rate}. That rate hasn't been checked live with this setup; a fault would show only while it plays.` |
| Stimulus protection | `Test noise reaches {driver} without its protection high-pass, deep bass included. Tweeters and small speakers can be destroyed by bass within seconds, even at moderate levels.` |
| Power limit (SAFE-2) | `einmessen ignores {driver}'s power rating ({pe} W; its limit would be {L_max} dBFS). The test level can then exceed what the speaker takes continuously, and its voice coil can overheat.` |
| Chain check above −35 dBFS | `einmessen starts above −35 dBFS without a fresh chain check. A single click in your playback software (an effect bypassed, a fader raised) can make the test noise louder than intended by tens of dB, and nothing checks it.` |
| Level ladder first | `einmessen measures without the slow level check. It doesn't know how loud the speakers are at the mic, so the acoustic watchdog is blind while it looks healthy: it can't notice a speaker that's much louder than expected.` |
| Mic input rule | `einmessen uses an input it would normally refuse (the output device itself, a virtual input, or one that's suspiciously silent). The acoustic watchdog then hears that input instead of the room, so it looks healthy while it can't stop a real overload.` |
| Watchdog: mic peak | `Playback continues even when the mic's peaks reach full scale. The mic is overloaded then: measurements are wrong, and a sudden loud event doesn't stop the sound. When you confirm the chain yourself, this is one of the only fast acoustic guards.` |
| Watchdog: mic level | `Playback continues even when the mic hears far too much (−25 dBFS at the mic, about 87–90 dB SPL with a typical measurement mic). Without it, a speaker or room that's far too loud no longer stops the sound by itself; only the louder-than-expected check, the electrical limits and STOP remain. When you confirm the chain yourself, this is the only fast acoustic guard.` |
| Watchdog: louder than expected | `Playback continues even when a speaker is more than 10 dB louder at the mic than the level check predicted: the main sign that an amplifier or fader was turned up.` |
| Watchdog: mic lost | `Playback continues even when the mic disappears or goes silent. einmessen plays blind then: nothing listens for problems.` |
| Hearing limits / venue | `einmessen may aim up to {value} dB SPL at the mic. Above about 85 dB SPL hearing can be damaged with longer exposure (8 hours at 85), above 100 within about 15 minutes. Wear hearing protection and keep other people away.` |
| Ladder verdicts | `einmessen continues although the level check found: {verdict}. The cause (no sound reached the mic, or it was too quiet or too loud) may still be there, and the next steps get louder.` |
| Measurement validity | `This take is kept although {reason}. Its results may be wrong, and a design from it may correct problems that don't exist. It's marked “accepted with warnings” everywhere.` |
| Preview checks | `Preview plays filters or routes that boost above 0 dB. The output can be louder than the test level and may clip.` |
| Verify plausibility | `Verify continues although the quiet check found that the response doesn't match the filters. The filters may not be loaded, and tweeters may get unfiltered bass.` |
Owner questions (formerly "not overridable"; texts ready, the decision is the owner's):
| Rule | Risk text |
|---|---|
| Provenance (play only what einmessen generated) | `einmessen may play a signal it didn't generate and can't check. Its level, peaks and frequency content are unknown, so none of the other limits can judge it.` |
| Device fallback (play only to the chosen device) | `If the chosen device isn't available, einmessen may play to whatever the system offers instead. That can be your laptop speakers, headphones or another interface, at an unknown level.` |
| Rate mismatch (program vs device) | `einmessen may play a program made for another sample rate. All frequencies shift by the ratio of the two rates (96 → 48 kHz: a whole octave down), including the tweeter protection high-pass, which then sits too low and lets bass through. The filters would be wrong for the device too.` |
| Export cut-only | `einmessen may export filters that boost some frequencies above 0 dB. They can clip your playback system and push speakers harder than during the measurement.` |
| Dead-man gate | `If the page stops responding, output no longer mutes by itself. A frozen tab could keep playing until you close it or press STOP.` |
| Hidden-tab stop | `Output keeps playing when you switch to another tab or window, where you can't see the STOP button.` |
| Black-box cap (−35 dBFS) | `einmessen may play {driver} up to {value} dBFS instead of −35, although it knows nothing about the speaker behind that output. It gets no test-signal high-pass and no power limit from einmessen, only your PA's own protection, if it has any. Still active: the level cap ({cap} dBFS), the slow ramp, the level check and the mic watchdog. Nothing checks whether a tweeter is behind that output.` |
| Single-instance lock | `A second einmessen window may run at the same time. Both can play, and each one's limits only know about its own sound.` |
| Gate output peak trip | `einmessen's own last guard against a wrong signal in its audio (for example two programs overlapping) stops working. Such a fault could play at full scale.` |
| STOP and fade-out integrity | `STOP may no longer fade out and silence every output reliably.` |
| Policy immutability | `Safety limits could change while sound is playing.` |
| Live-audio address guard | `Real sound may start without the explicit live-audio page address, for example in a page opened for testing or simulation.` |

Open with the owner (architecture §16.5): which of these stay excluded. A set of overrides that leaves no fast safety stop
active is allowed, with a warning in its dialog and the banner: `! With these overrides, nothing stops the sound quickly by
itself any more; only STOP does.`

**Agent / automated sessions** (`?agent=1`): `Override…` and
`Override all` are replaced by `Overrides aren't available in an automated session: only a person at this computer can
accept a safety risk.`

**(4) `Override…` placement:** in every refusal or stop message of an overridable rule, after the normal fix, as a quiet
text button `⚠ Override… (I understand and accept the risk)` in `--override`. Never the first or default action, never
focused automatically, keyboard-reachable. While output is playing
it isn't offered (architecture §16.1): `Stop first to change safety rules.` `End` always works, also while playing.

**(5) Marking results:**
- Takes, ladder results, variant cards, Verify results, live/preview runs: chip `⚠ made under override: {rules}` (tooltip:
  rules, values, times). Analyze legend entries of such takes carry `⚠`.
- A design using any overridden take shows the chip too (it inherits).
- Export: README.txt starts with `WARNING: made with einmessen safety overrides active: {rule} ({value}, {time}), …. Check
  these filters with care before use.`; meta.json carries `overrides`. The Export view shows the chip on each file group.
- Session file: keeps the history (`what was overridden when`), never an active override; on import the history shows as
  `This session contains results made under override.`

## 6. Empty states, errors, shortcuts, responsiveness

### 6.1 Empty states (centered in the main area, icon + one line + one action)

| Where | Text | Action |
|---|---|---|
| Setup, no permission | "Microphone access is needed to list devices by name and to record." | `Allow microphone access` |
| Setup, permission denied | "Microphone access was blocked. Allow it in the address bar's site settings, then reload." | `Reload` |
| Measure, setup incomplete | "Finish setup first: {missing items}." | `Go to Setup` |
| Measure, no positions (not reachable in the UI: a new session always gets the position pattern and the MLP can't be deleted; only an imported session file without positions; the S1 guide line covers it, nothing extra to build) | "Place the mic at the main listening position (P1, ★), at ear height where your head would be, and start the first measurement." | focuses the start button **without** activating it |
| Analyze, no measurements | "No measurements yet." | `Go to Measure` |
| Design, no usable take | "No usable measurement yet. Measure at least one position (5–7 recommended)." | `Go to Measure` |
| Design, 1–4 positions | Computes (D-048: never an error). Variant cards show `! few positions` (< 3 per driver, warning) or `ⓘ 5–7 positions recommended` (3–4, info) | — |
| Design, DSP loading | "Loading the DSP engine (Python in the browser)… {s} s" with a progress line | — |
| Export, no valid variant | "No variant passes the cut-only check yet." | `Go to Design` |

### 6.2 Errors and warnings

Inline, at the place they concern (section, row, card), never as `alert()`. Format: glyph + one-line cause + one-line fix + action
button. Global, blocking ones additionally as a banner under the top bar. Examples (microcopy):

- Rate not allowed by the profile (engine code `sample-rate`): `✕ The device runs at {rate} Hz; the safety profile currently allows
  {allowed} ({allowed} = the profile's list, strict: 48 kHz). Set the device to an allowed rate in your system's audio settings
  (on macOS: Audio MIDI Setup → your device → Format), then Re-open audio.`
- Rate not supported at all: `✕ Sample rate is 88 200 Hz. Supported: 44.1, 48, 96 kHz. Change the interface rate (on macOS: Audio MIDI Setup), then Re-open audio.`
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
| `alignment-skipped` | warning | {driver} at {fc} isn't aligned automatically ({reason}), so it plays with no extra delay and normal polarity. Set delay and polarity manually if you want them. | `Set alignment manually` |
| `band-clipped-stimulus-hp` | warning | Correction for {name} starts at {f}: below that the measurement had no usable signal (stimulus limit). | — |
| `band-empty-stimulus-hp` | warning | No correction for {name}: its band {lo}–{hi} lies below the valid measured range (stimulus limit), so it plays uncorrected there (and doesn't count toward the common level if its level band is affected). Check the stimulus limit and the crossover. | `Open {name} in Setup` |
| `cut-only-trim` | info | All filters were turned down by {trim} dB so none goes above 0 dB (max gain before was {worst} dB). | — |
| `cut-only-trim-large` | warning | The cut-only trim is unusually large ({trim} dB). Usually the latency (pre-delay) is too short for the phase correction: increase it, or turn the phase correction off. | `Open Filter settings` |
| `cut-only-trim-excessive` | warning | The filters needed {trim} dB of trim to stay cut-only, more than 3 dB, which is unusual. Everything plays {trim} dB quieter as a result. The export is fine, because every filter is still cut-only; a longer latency (pre-delay) or turning the phase correction off usually makes the trim smaller. | `Open Filter settings` |
| `cut-only-violated` | error | Internal error: the cut-only check failed ({gain} dB at {f}). Export is blocked. This is a bug, not a setting; please keep the session file. | — |
| `fir-truncation-large` | warning | Filter is truncated ({err} dB / {deg}° from the ideal). Increase the latency (pre-delay) or turn the phase correction off. | `Open Filter settings` |
| `legacy-xo-ignored` | warning | Crossover {edge}: Setup says {fc} / order {n}, this variant says {fc2} / order {n2}. The Setup value is used. | `Open Setup → Speakers` |
| `makeup-implausible` | warning | No make-up gain proposed: the filters would make the system about {x} dB quieter in the midrange, more than einmessen considers plausible (12 dB). That usually means one output is much quieter than the others where it plays (its amplifier is turned down, it isn't really part of this system, or the speaker setup doesn't match it), one speaker is much louder than the rest (e.g. a position very close to it), or the speaker setup doesn't match the wiring. Check the level-outlier warning and Identify before adding gain by hand. README line: `Make-up gain: none proposed. The filters would lower the midrange by more than 12 dB; check the levels of the outputs before adding gain by hand.` | `Open Analyze` |
| `level-outlier` | warning | {driver} is {x} dB away from the other drivers' level. Check its trim, amplifier gain and routing; the design keeps one common target level. | — |
| `music-unprotected` | warning | {driver}: the filter passes frequencies below its protection limit ({f} Hz). Give it a lower edge (crossover or protective high-pass) at least this high in Speakers & routing, or make sure your playback system provides one. | `Open Setup → Speakers` |
| `phase-mismatch` | warning | Crossover {edge} is {phase} phase in Setup, but this variant says {phase2}. The Setup setting is used. (Usually only with old or hand-edited settings.) | `Open Setup → Speakers` |
| `cal-not-increasing` | error | The calibration file can't be used: its frequencies aren't in increasing order. Check that it's the right file (REW/miniDSP text). | `Load another file` |
| `cal-too-few-points` | error | The calibration file has only {n} rows ({min} needed). Check that the file is complete. | `Load another file` |
| `calibration` | error | The calibration file can't be read ({detail}). Check the file format. | `Load another file` |
| `topology` | error | The routing has an error: {kind text from §9.4}. Fix it in Setup. | `Open Setup → Speakers` |
| `predict` | error | Can't compare: {reason}. Reasons: `this is a verify measurement, not a design input` · `no design measurement at this position` · `the sample rates differ` · `the filters match no driver`. | — |
| `few-positions` | warning | Fewer than 3 measurement positions for {driver}. The correction may follow interference that only exists at those points. Measure 5–7 positions within about 50 cm of the head. | `Go to Measure` |
| `positions-recommended` | info | 5–7 positions recommended ({driver} has {n}). | `Go to Measure` |
| `design-uses-unverified-take` | info | This design uses {n} unverified take(s) ({positions}). They are used as measured; measuring those positions again would confirm them. | `Go to Measure` |
| `no-usable-take` | error | No usable take: every take is {status} ({positions}). Measure again. | `Go to Measure` |
| `invalid-take-used` | warning | {positions}: a take marked invalid by an older einmessen rule ({codes}) is used, because those checks are notes now. Look at its curves in Analyze. | `Open Analyze` |
| `invalid-takes-excluded` | info | {positions}: take(s) without any recorded curves are skipped; there's nothing in them to use. | `Go to Measure` |
| `uncalibrated` | warning | No mic calibration loaded: the curves include the mic's own response (for measurement mics usually small, mostly at the highest and lowest frequencies). Load the mic's calibration file for a more accurate result. Reason variants (design-spec v1.40), the same sentence after the colon: `The calibration file {id} that these measurements used isn't loaded, so the design runs without it: …` / `The loaded calibration {id} belongs to another mic than these measurements (they used {id2}), so the design runs without it: …`, each ending `Load the right mic's calibration file in Setup.` | `Load calibration` |
| `bass-weighting-skipped` | warning | Bass from head cluster is on, but there are fewer than 3 cluster positions including the main listening position, so the bass uses the plain average of all positions. | `Go to Measure` |
| `level-unmatched` | warning | {speaker}: none of its drivers could be heard in its level band (all of them lie below their protection high-pass), so its level is set from the quietest of the other speakers (or left at 0 dB if there are none), not from its own measurement. Check the protection high-pass and the crossover in Speakers & routing. | `Open Setup → Speakers` |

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
[ Switch to manual operation ]
Automation profile stays active until you confirm. A reload returns to it.
```
- The box is required and is never pre-ticked or persisted. The button stays disabled until it's ticked.
- The button latches the product profile.
- **Audio already open** (opened under automation): the button label adds `· reopens audio`. On success:
  1. If output is active, the button is disabled with "Stop the current output first".
  2. Otherwise a banner `Reopening audio under manual operation…`. The adapter closes and reopens with the product profile.
     Then the result row is updated, and the before-any-sound checklist is required again.
- After the latch: the profile chip turns to `● Manual operation`, the block collapses to `✓ Manual operation (this page
  load) — confirmed 12:20`. There's no way back except a reload.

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

### 9.0 Default: no speaker setup (D-065, owner: "Default setup is no speaker setup — pure room correction on a black box PA")

**(1) Default state** (Setup → Speakers & routing, before anything is described): each output einmessen plays is one channel
of your PA, treated as a black box.
- Section line: `Your PA as it is: einmessen measures each output and corrects how it sounds at your listening positions
  (speaker and room together), with cuts only. It doesn't need to know your speakers for that.`
- One row per output: `Output {n} · {name}` with `full range · room correction only` and the usual Identify button.
- Tooltip (`term.black-box`, glossary with the next batch): `Black box: einmessen treats this output as one finished speaker
  system. It corrects what it measures at the listening positions, with cuts only, without assuming anything about the
  drivers, crossovers or amplifiers inside.`

**(2) Optional: describe your speakers** (a secondary button below the rows, never required): `Describe your speakers…`
with the line `Optional: tell einmessen what's inside (subs, tops, 2-way boxes) to also get crossovers, sub timing and
protection for tweeters and small speakers.` Opening it shows the speaker cards (§9.B) or `Guide me…` (§9.C). `Back to
black box` (with undo) returns to the default.

**(3) What's not done without it** (shown under the section line as a small, neutral `What's not included ▾`):
`Without a speaker description: no crossovers (your PA's own crossover stays as it is), no sub timing against the tops, and
no per-speaker protection in einmessen (no test-signal high-pass, no power limit); your PA's own crossover protects its
drivers, as with music. The general safety rules still apply: level cap, slow ramp, level check and mic watchdog. If your PA has a sub on its own output,
describing it lets einmessen time it to the tops.` Never a warning colour; it's a valid, complete setup.

**Older sessions (AD BB-3):** outputs without a confirmed speaker description become black boxes and play at most −35 dBFS
until described. Once per session, on first open, an info banner under the top bar (dismissable): `ⓘ This session is from
before speaker descriptions became optional. {Main L, Main R and Sub} have no confirmed description, so einmessen treats them
as black boxes and plays them at most −35 dBFS until you describe them.` Actions `Describe your speakers…` (opens Setup →
Speakers & routing) and `OK`. While it applies, each affected row in Speakers & routing keeps the line `at most −35 dBFS
until described`, and the level control's limit reason names it. What's missing is named after it (AD §108), one
short line per case: (a) no type chosen: `{driver}: choose what it is (sub, full range, 2-way …)`; (b) high-pass not
confirmed: `{driver}: confirm its protection high-pass from the data sheet`; (c) a full-range or main output
without a confirmed protection high-pass (AD §110; a plain confirmation doesn't lift the cap): `{driver}: confirm its
protection high-pass from the data sheet, or einmessen keeps it at −35 dBFS`; (d) any other driver that's set but never described: `{driver}: check its settings and
confirm the description`. No `Confirm as full range` action for now. Several gaps in one card: joined with ` · ` in the card's order, e.g. `at most −35 dBFS until
described · Low: choose what it is · High: confirm its protection high-pass` (way names inside a speaker card; the driver
name where a row is a single output).

Start refusals: `black-box-cap`: `✕ Not started: {driver} has no speaker description yet, so einmessen plays it at most −35
dBFS (you asked for {requested} dBFS). Lower the level to −35 dBFS or below, or describe your speakers in Setup → Speakers &
routing. Nothing was played.` With the D-064 override UI built, the action row adds `⚠ Override… (I understand and accept the
risk)` as the third way out (§5.7 (4) placement). · `no-outputs-selected`: `✕ Not started: no speaker is selected for this run. Choose at least
one, then start again. Nothing was played.`

**(4) Results and design for black-box outputs:**
- Variant cards and the Design inspector: `Room correction only (black box)` as the card subtitle; the Crossover, Sub and
  LF-phase groups show `Not used: no speaker description. Describe your speakers in Setup to enable this.` (link only).
- Correction range line: `Corrected where this output plays: {a}–{b} Hz (from its measurement)` (bands from its own −6 dB
  points, F-81c).
- Export README: `Room correction only: one filter per output. Your PA's own crossovers, delays and protection stay as they
  are; add nothing else to these outputs. Keep every gain between your playback system and the PA (faders, amp or
  PA input gains) as it was during measurement.`
- Level across outputs (AE ruling): one common level and make-up for all outputs, so the louder ones are cut down to the
  quietest: `All outputs end up equally loud at the mic.` An output more than 6 dB from the median gets the existing
  `level-outlier` warning with `Leave it out` (e.g. a monitor).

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
- SPL in three steps: relative dBFS (P0) → ≈ SPL from the cal file (P1) → calibrator check (P2).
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
with a complete setup opens (otherwise Setup); complete = routing without problems and at least one kept measurement (audio
isn't open yet at that moment). It produces no sound. The only output-related control is STOP, plus (P1) one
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
- **No mic feed** (defect fix): after about 2 s without a live reading, the current figure (`LAS`/`LAF`) shows `—`; `LAeq` and
  `LCpeak` keep their accumulated values, dimmed, labelled `paused {HH:MM:SS}` (they resume when the feed returns; Reset
  works as usual). Dim note under the figures: `No mic signal for {s} s: the sound level isn't updating. Check that audio is
  open and the mic is connected.` Tooltip `term.spl`.
- **Visible weighting (BUG-100):** the weighting and time choices are shown, not hidden in a menu: two small segmented controls
  directly under the big number in the dock's SPL block and the dashboard tile, `A · C · Z` and `Slow · Fast`, the current one
  highlighted, each with its tooltip (`term.weighting`, `term.time-weighting`). The unit line repeats the choice (`≈ dB(Z) ·
  Slow`). In the strip dock, where there's no room, the weighting letter in the unit line is itself the button and cycles
  A → C → Z (tooltip says so). To compare with REW, choose the same weighting and time there.
- **Normal dock SPL block, no cut lines (≈1440×780):** nothing in the block is ever shown half; what doesn't fit whole
  isn't rendered there (measured, like §15.1). Order, first kept: the figure and its name; the unit line; the weighting and
  time controls (A·C·Z and Slow·Fast on one row where they fit, the Z toggle next to A·C·Z, else a second row); the clip
  indicator (on the figure's name row); then secondary figures. The badge text (`≈ dB SPL (from the cal file) · −80.9
  dBFS(Z wide)`) and any calibration note (e.g. gain assumed 18 dB) go into the unit line's tooltip, as in the strip
  (BUG-111). `Calibrate…` stays in the dashboard tile and in Setup. The tile shows everything in full.
- **Z variant (owner, 2026-12-25; engine E-61d v1.127, `zBand` 'iec' | 'wide'; `ctl.z-variant`):** two ways to compute Z,
  IEC (default) and wide (like REW). Only Z has it; A and C stay as they are. A display choice, never switched automatically.
  - Where: while Z is the chosen weighting, a third small segmented control `Z: IEC · wide` sits right after `A · C · Z`
    (same row, dock SPL block and dashboard tile; fits at ≈1440×780). With A or C chosen it's hidden and the choice is kept.
    Tooltip `ctl.z-variant`; aria-labels `Z (IEC, 10 Hz–20 kHz)` and `Z wide (like REW, ≈ 2 Hz–20 kHz)`. In the strip
    (BUG-111: segmented A·C·Z and Slow·Fast rows), the toggle sits to the right of A·C·Z on the same row; a third stacked
    row only if that doesn't fit (rows under 20 px are too small to hit).
  - One-line hint under the control (dashboard tile only, while Z is chosen; in the dock and strip the same facts are in the `ctl.z-variant` tooltip, as the dock has no room below the controls at ≈1440×780): `IEC Z is flat from 10 Hz, like any standard
    sound level meter; Z wide reaches down to about 2 Hz, like REW. In rooms with strong infrasound, Z wide reads higher.`
  - How the reading shows it: unit `≈ dB(Z)` for IEC (unchanged) and `≈ dB(Z wide)` for wide, e.g. `≈ dB(Z wide) · Slow`;
    figure names LZS / LZF / LZeq for IEC and LZwS / LZwF / LZweq for wide. The value tooltip's source line names the band:
    `Z (IEC 61672): 10 Hz–20 kHz` / `Z wide: ≈ 2 Hz–20 kHz, like REW`. Wherever a Z value is recorded (today only the SLM
    rig's log; sessions and exports hold no SLM figures), the variant and its band go with it.
  - Only the sound level meter (dock SPL block, dashboard tile, strip) follows the switch. The BUG-098 gauge (`≈ x dB SPL
    (Z)`) and the mic meter stay IEC Z; their `(Z)` always means IEC. While the meter is set to Z wide, those two read `(Z, IEC)` instead of `(Z)`, so the two
    figures side by side aren't mistaken for the same thing (they also differ in time weighting: the meter's Slow vs the mic
    card's short reading).
  - Default IEC; remembered per browser like `A · C · Z` and `Slow · Fast`. Switching it behaves like switching the weighting.
    Exception: the Z wide meters run only while Z wide is chosen, so after switching to wide the figure shows `—` for
    about a second, then settles, and LZweq counts from the switch. No hint for this, and it never triggers the no-mic-feed
    note (that needs about 2 s without a reading from a running meter).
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
    the cal file)` (tooltip `term.spl-estimate`). dBFS stays visible small as the secondary unit (`−41.6
    dBFS(C)`).
  - **Cal file made at a gain other than 18 dB** (`splCalibration` status `provisional-gain`: the file's AGain, or an
    entered gain, isn't 18 dB): badge `≈ dB SPL (estimated: the cal file was made at {gainDb} dB mic gain, not the standard 18
    dB)` (without a known {gainDb}: `≈ dB SPL (estimated: the cal file states a mic gain other than the standard 18 dB)`), value line `The file states a mic gain other than the standard 18 dB. How that affects its sensitivity isn't
    documented, so this dB SPL is an estimate and is shown only: loudness targets and hearing limits measure relative to the
    room until it's checked with a calibrator.` (E-80 v1.121: no level shift is applied.) **Mic doesn't report its gain** (`mic-gain-unknown`), shown only when the cal file states a gain: `ⓘ Your mic doesn't report its gain setting, so einmessen can't check it against the {calGain} dB the calibration file was made at. Make sure the mic is set to {calGain} dB; the dB SPL stays an estimate until it's checked.` When the file states no gain (`gain-assumed-18`), only that note shows, never both. **Mic set to another gain than the cal file** (`mic-gain-mismatch`, from the device name; einmessen only
    warns, it doesn't correct): `! Your mic is set to {micGain} dB gain, but its calibration file was made at {calGain} dB,
    so the dB SPL is off by about {diff} dB. Set the mic's gain to {calGain} dB, or load the file made for {micGain} dB.`
    No gain stated in the cal file (E-80 v1.116, BUG-101): einmessen assumes 18 dB, as REW does, keeps showing
    dB SPL, and shows next to the value (a plain note, no warning colour, never a block): `ⓘ Your calibration file doesn't
    state the mic's gain, so einmessen assumes the standard 18 dB, as REW does. If your mic runs at another gain, the dB SPL is
    off by the difference.` (info `gain-assumed-18`, tooltip `term.mic-gain`, value line `Gain from: assumed (18 dB); the
    cal file has no AGain line`).
    Gain line present but unreadable (`unsupported-gain`, E-80 v1.117: not a number, or outside 0…60 dB): no dB SPL,
    relative to the room: `The calibration file's gain line ('{raw}') can't be read, so einmessen can't show dB SPL and
    measures relative to the room. Check the file, or use one whose gain line is a number in dB.` (If a gain-entry field is ever built, add `…, or enter the
    mic's gain setting`; the engine already has `userGainDb`.) · No sensitivity value
    (`no-sensitivity`): `This calibration file has no sensitivity value, so it corrects the frequency response only; levels
    are shown relative to the room.`
  - **After a calibrator check:** the `≈` goes and the badge reads `dB SPL (calibrator, 94 dB @ 1 kHz)`, with the date.
  - **No cal file / unknown mic:** dBFS only, `relative — no SPL calibration` (as before).
  - **Safety always stays in dBFS:** the level control, cap, ladder, watchdog, limits and all warnings use dBFS only; no dB SPL
    value ever appears next to a safety number, so nobody reads "85 dB SPL" as a limit. The DIN 15905-5 limit lines compare
    in dB SPL, but only once checked with a calibrator; before that they read `limits need a calibrated SPL` with no margin.
- **Calibrator check** (dialog, from the SPL badge `Calibrate…`; owner present, never by agents): put a 94 dB (or 114 dB)
  calibrator on the mic, switch it on, read 10 s; nothing plays.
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

#### 10.2.1a Loudness (D-063, architecture §15; draft until the AE confirms method and defaults)

**Measurement loudness** (Setup → Safety & level, above the output level control, which moves under Details as `Highest
digital level: [ −35 ] dBFS` (`The level ladder never goes above this, even if the target or the room margin isn't reached yet.`; default −35, up to
the cap; AE: it matters most when the room is loud compared with the speaker, where neither target binds); the
ladder stops at the first of: the target, room + 30, the mic's headroom, this level or the cap. It stays as a user-set safety
margin below the cap (lead decision, owner: a quiet margin she controls). The engine takes `runLevelLadder({ targetSplDb })`):
- With a plausible calibration (cal file with a sensitivity value, mic check passed): label `Measurement loudness`, a number
  field `[ 75 ] dB SPL at the mic` with the source chip (`≈ from your cal file` / `checked with a calibrator`),
  default 75, up to the venue profile's maximum (Room: 85; with an unchecked cal 4 dB less). Below the field: `einmessen
  raises the level slowly until the speaker reaches this at the mic, or until a safety limit stops it.` Tooltip
  `ctl.loudness-target` (glossary pending AE).
- Without one: the field is replaced by `Measurement loudness: 30 dB above the room noise` (read-only in v1) and the
  relative-mode hint (`Measuring relative to the room. For real loudness numbers, add a calibration file with a sensitivity
  value, or calibrate this mic against a calibrated one.`). Tooltip `term.above-room` (glossary pending AE).
- Per-driver override: under Details, same field per driver (`Sub: [ 75 ] dB SPL`), empty = the common value.
- The ladder and Measure start buttons show the target: `▶ Level ladder · L R Sub · to ≈ 75 dB SPL (or the safe limit)`.

**Venue profile** (§15.8; Setup → Safety & level, next to `Measurement loudness`): `Venue: Room · Hall · Large venue`.
- Options: `Room: living room, studio, small club. Aims up to 85 dB SPL at the mic (81 while the calibration isn't checked) and
  never goes above it.` (default) · `Hall: hall,
  big club. Up to 95, stops at 105.` · `Large venue: arena, open air. Up to 100, stops at 110.` Electrical limits are the
  same in every profile; only how loud einmessen may *aim* changes. Tooltip adds: `With an unchecked calibration, einmessen
  keeps a safety margin: it aims and stops 4 dB lower.`
- Choosing Hall or Large is a deliberate step, never pre-selected and never kept beyond this session and page load, never
  set by agents. Dialog: `{Hall}: einmessen may now aim up to {max} dB SPL at the mic. That's loud enough to harm hearing.
  Wear hearing protection and keep people away from the speakers while it measures.` [`Cancel`] [`I'll wear hearing
  protection: use {Hall}`]. After a reload or a session change it's back to Room.
- At every start of a program above the Room profile: the start button's second line `{Hall} profile: up to {max} dB SPL.
  Hearing protection on?`, and the output band adds `· {Hall} profile`.
- Availability (architecture §15.8, AD §77–§79, settled): Hall and Large can only be chosen when all of these hold: a valid
  calibration file for the mic's current gain; the venue's limit stays below what the weakest speaker with confirmed power
  data can take at the mic; the test rig's automatic chain check is running; and a person (never an
  agent) chooses it. Otherwise both options are disabled with `Louder venues aren't available yet: {reason}.`, where
  {reason} is the first missing condition: `your mic has no calibration file for its current gain` · `einmessen can't yet
  tell how loud your weakest speaker may play at the mic` · `they need the test rig's automatic chain check, which isn't
  running`. Lowering the mic gain is never offered as a way to get louder (it would quietly raise the mic's safety limit).

**Everyday comparisons** (AE-checked dB(A) values; for the room reading and for mains/full-range targets only, never for
subs, whose in-band unweighted level doesn't match these): about 25–30 quiet bedroom at night · 40–45 quiet office · 55–60
conversation at 1 m · 70 loud TV at the sofa · 70–80 vacuum cleaner at 1 m · 80–85 busy street at the kerb. Example:
`Measuring at ≈ 75 dB SPL, about as loud as a vacuum cleaner at 1 m. Room: 42 dB(A), like a quiet office.`

**Uncalibrated nudge** (§15.7-2; never blocks anything): a persistent hint in Setup → Microphone and the Measure header:
`Measuring relative to the room. For real loudness numbers, add a calibration file with a sensitivity value, or calibrate
this mic against a calibrated one.` with the links `Load calibration file` and `Calibrate against a calibrated mic`. Result
cards and the ladder result carry the chip `relative (uncalibrated)` (tooltip: `term.above-room`, glossary pending).

**Calibrate this mic against a calibrated one** (§15.9; Setup → Microphone; one speaker only, the normal measurement path):
1. Intro: `You need: a reference mic R with its calibration file (best: already checked with a calibrator), the mic D
   you want to calibrate, and one stand or clip that holds each of them at exactly the same spot. einmessen plays pink noise
   on one speaker, three times.` Selects `Reference mic (R)` and `Mic to calibrate (D)`, and the speaker (a full-range main).
2. Placement (with a picture: two capsules at the same point, same direction, on a fixed stand): `Put R on the stand, 1 m in
   front of {speaker}, on its axis (at tweeter height for a 2-way). Point both mics the way R's calibration file was made:
   0° = at the speaker, 90° = straight up. The result is valid only for that direction. D will go to exactly this spot later, capsule within 1 cm, pointing the same way. Don't move the stand between the
   three takes.`
3. `▶ Measure R · {speaker} · {level} · {dur} s` (take 1 of 3) → `Swap: take R out and put D in exactly the same spot, same
   direction. Then choose D's input.` → `▶ Measure D …` (2 of 3) → `Swap back: R in again, same spot.` → `▶ Measure R again
   …` (3 of 3). Each start follows §5.3 and the ladder rules; too little margin uses the existing low-margin / too-quiet texts.
4. Repeat check failed: `✕ The two R takes differ by {x} dB (more than 0.5 dB), so the mic position or the room changed
   between them. Nothing was saved. Fix the stand, keep the room quiet, and repeat all three takes.`
5. Result card: `Calibration for D, derived from R: good to ±{x} dB between {a} and {b} Hz; sensitivity ±{y} dB.` Curve with
   its uncertainty band; held bands shaded with `Outside {a}–{b} Hz{ and around {list}} the comparison wasn't reliable
   enough (more than ±1 dB), so the curve is held flat there.` Loudness status: `derived from a checked reference` or `≈
   derived from an unchecked reference`. `Valid at D's current input gain ({g} dB); if you change it, calibrate again.`
   Optional: `For the deep bass (below about 80 Hz), repeat once with the sub.`
   Two input devices (E-95 v1.93: R on USB, D on an interface): before D's take, `Choose D's input: device [ ▾ ] and input
   channel [ ▾ ]` (the channel of the interface D is plugged into), `D's preamp gain: [ ] dB` (`Read it off the interface's
   gain knob or its software; einmessen can't read it. The calibration is valid only at this gain.`), and the hint `Most
   measurement mics on an XLR input need phantom power (48 V): plug the mic in first, keep the gain down, then switch phantom
   power on, then raise the gain. Phantom power only for condenser mics that need it (measurement mics usually do).
   Before unplugging, switch phantom power off and wait a few seconds.` D's take
   replays R's level exactly; if D is very sensitive and the mic limits stop it: `D is too sensitive at this preamp gain: turn
   the gain down, enter the new value, and measure D again.` Buttons `Use as calibration for D` and
   `Export (REW format)`.

#### 10.2.1b Dock live spectrum: Colour look (owner request, mugge renderer)

- Segmented toggle above the live lane `Colour · Plot` (default Colour, remembered per browser; tooltip: `Colour: a fast
  overview, coloured by level. Plot: the measuring view with snapshots, room noise and exact readouts.`). Snapshots, room
  noise, resolution-limited shading and hover readouts stay in Plot.
- Caption (Colour): `Live spectrum · 1/24 oct · Fast · {unit}`, each part with its generated tooltip (§3.8); peak-hold
  line = `term.peak-hold`. With a cal file the live lane reads `≈ dB SPL` per band (owner override 2026-12-24; `dB SPL` once
  calibrator-checked), unit tag `≈ dB SPL`, dashboard caption `≈ dB SPL (from the cal file)` / `dB SPL (calibrator-checked)`; without a
  cal file `dBFS`. The ≈ is part of the unit, never dropped. Programme and stimulus traces stay in dBFS: in Plot they get their
  own axis (or move to the Sent pane, §12.7), never drawn on the SPL axis (§12.2: nothing overlaid across units). As built:
  in SPL mode Plot leaves them out until the Sent pane (US-023) lands.
- Axes: frequency labels per §4.1 with `Hz` once at the right end; dB labels with a real minus sign (U+2212).
- No signal: `No sound from the mic yet. Open audio in Setup, or check that the mic is connected.`
- Canvas: `data-tip="term.live-lane"`, aria-label `Live spectrum of the mic, coloured by level, 1/24 octave, in {unit}`.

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
| Ladder | `Ladder ✓` / `↻ ladder out of date` / `— ladder needed` | Setup §4 |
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
  After the shared steps (audio, routing, safety, ladder), the strip reads ({pos} = the position marked as main listening position):
  - S2 before the re-measure: `Next: re-measure the main listening position ({pos}) and compare it with its stored take.` Why:
    `One position is enough to see whether anything in the room or the PA has changed since last time.` → `Go to Measure`.
  - S2 after it, **until Compare takes (U6) exists:** `Next: check the new take's card for {pos}: a level warning there means a
    gain changed; check the chain.` Why: `Comparing the curve with the previous take needs “Compare takes”, which isn't available
    yet. To be sure, re-measure all positions and redesign.` → `Go to Measure`. (A level shift alone never calls for a redesign.)
  - S2 after it, **once U6 exists:** strip text (one line): `Next: compare the new take of {pos} with the previous one; redesign
    if it differs beyond the limits.` → `Compare takes`. The strip's tooltip **always** (also in Pro) carries the full text:
    `Next: compare the new take of {pos} with the previous one (Analyze → Compare takes). Redesign if the Compare view
    shows more than 3 dB below 300 Hz (over at least two neighbouring bands), more than 1.5 dB above 300 Hz, or a sub timing
    change of more than 0.25 ms. A level shift alone means a gain changed: check the chain instead.` Why: `Same room, same PA: if
    the main listening position still matches, the filters very likely still fit (other seats aren't re-checked).` → `Go to Analyze`.
  - Thresholds (AE; Compare view, new vs previous take of {pos}, level-aligned on the median 500 Hz–2 kHz so a pure level shift
    isn't a shape change): bass inside the correction range below 300 Hz > 3 dB in ≥ 2 adjacent 1/6-oct bands (single narrow
    differences at a room mode are normal with a few cm of mic offset); 300 Hz–10 kHz > 1.5 dB in any 1/3-oct band; relative
    arrival sub vs main changed > 0.25 ms. A level shift (take-level-diff > 1 dB, shape unchanged) → no redesign, check the chain
    gain. The Compare view should show these per band and a one-line verdict (`Redesign recommended: …` / `Still fits`), so the
    user doesn't have to read the numbers off the plot.
  - S3: `Next: load the exported filters into your playback system, then run Verify (Measure → Verify).` Why: `Verify plays
    through your system with the filters loaded and compares what the mic hears with the prediction.` → `Go to Measure`.

#### 10.3.2 Takes per position

- Re-measuring a position creates a **new take**; the newest good take is active, and older takes are kept as `superseded`.
- **Unverified takes:** a take where one check couldn't be completed (a single block, or a take stored by an older version) gets the grade `◐ unverified` (amber, not green). It's **used in designs like any other take**.
  - The result card says `◐ unverified: {reasons}. The take is used in designs; measuring again would confirm it.` with `Keep`
    (focused) and `Redo` as the second button.
  - Position row: grade glyph `◐`; its tooltip `Unverified{: reasons}. Used in designs like any other take; the design notes
    it.` The design records it (`design-uses-unverified-take`, info, on the variant card and in the export metadata).
  - An incomplete clock-slip check no longer makes a take unverified: the warning `Couldn't fully check for a lost audio
    sample (the recording was noisy). The timing checks that did run were clean. The take is used.` (`slip-detection-unreliable`,
    chip `slip check incomplete`).
- Position row: `P4 · 2 takes`. The `⋯` menu has: `Compare takes` (overlay in Analyze), `Use this take` (restore), `Delete take`
  (undo for 10 s).
- **Compare takes (U6, F-115)** (tooltip `ctl.compare-takes`). Entry: the position's `⋯` menu, a `Compare takes…` button in the
  Analyze toolbar when the selected position has ≥ 2 takes, and the S2 guide strip. With one take the entries are disabled:
  `Only one take of {pos} so far. Measure it again to compare.`
  - Header: `Compare takes · {pos} · new: take {n}, {HH:MM} · previous: take {m}, {HH:MM} ▾` (the select picks any earlier take;
    default = the take that was active before the new one). Driver chips as in Analyze.
  - Legend: `new · take {n} · {HH:MM}` (solid) and `previous · take {m} · {HH:MM}` (dashed, same colour).
  - Alignment note under the plot: `Previous take shifted {±x} dB so both have the same median level 500 Hz–2 kHz.`
  - Lower panel `Difference (new − previous, after the shift)`, with the limits shaded (±3 dB below 300 Hz, ±1.5 dB 300 Hz–10 kHz,
    inside each driver's correction range); bands beyond a limit are marked `--warn`, with the value in their hover.
  - Timing line: `Sub vs mains arrival: {a} ms → {b} ms (change {d} ms, limit 0.25 ms)`.
  - Verdict (one line, glyph + text, never colour only):
    - `✓ Still fits: no difference beyond the limits at {pos}. The filters very likely still fit (other seats aren't re-checked).`
    - `↻ Redesign recommended: {reasons}. Something in the room or setup changed. Re-measure the other positions too, then let the design recompute.` {reasons}, joined
      with `; `: `{driver} {x} dB at {f1}–{f2} Hz (bass limit 3 dB over two neighbouring bands)`, `{driver} {x} dB at {f} Hz
      (limit 1.5 dB above 300 Hz)`, `sub timing changed by {d} ms (limit 0.25 ms)`.
    - `! Level shift only ({±x} dB): a gain in the chain changed. Check faders and amplifiers; this alone is no reason to redesign.`
      (shape and timing within the limits, |shift| > 1 dB).
    - `? Can't judge: {why}.` with `the two takes don't measure the same speakers ({what})` or `take {m} is invalid ({why})`;
      action `Compare with another take, or measure again.`
    - An **unverified** take is compared as usual, with the note `One take is unverified: differences above 1 kHz may come from a
      hidden clock slip rather than a real change.`, shown next to any reason above 300 Hz.
  - The same limits apply to every position, not only the main listening position.
- Checks on a new take (AE):
  - **Nothing is refused at save time** (US-011 AC, architecture §13.4): the new take becomes active. Older takes whose rate,
    drivers/outputs or chain gain no longer match the current setup turn `invalid` through the dependency states and show
    `✕ invalid: {why}` in their row (e.g. `measured at 44.1 kHz, the device now runs at 48 kHz`, `chain gain of Sub was −25 dB,
    now −20 dB`, `measured before Sub moved to output 4`), with the fix `Re-measure this position`. If the new take makes takes
    of other positions invalid, its result card adds `ⓘ {n} takes of other positions no longer match this setup ({what}) and
    are left out of designs. Re-measure them, or restore the setup.` A different cal file **never** invalidates a take (the cal
    is applied when viewing).
  - level vs the previous take of the same position (timing-ref driver, 1/3 oct, 500 Hz–2 kHz) differs by > 1 dB →
    `! P4 is {x} dB {louder/quieter} than its previous take. Chain gain or mic changed?`
  - from a different audio session (new device/AudioContext, or > 24 h apart) → `ⓘ Takes from different sessions.`
- **Raw recordings of superseded takes are dropped automatically** when a new take becomes active; their results (transfer
  functions, SNR, timing) stay, so they can still be compared and restored. `Pin take` (in the `⋯` menu, shown as 📌 in the
  row) keeps a take's raw recording. Settings shows the used storage quota.
- A restored take without its raw recording works for the design as before. Only re-analysis with a newer engine needs the
  raw data. **Deferred until a re-analysis feature exists** (there is no `Re-analyse` button yet): then it's disabled with the
  reason "Raw recording was dropped; pin takes to keep it".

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

#### 10.3.6 Continuous measurement (D-070, US-032; engine-spec §14 E-100…E-109; plan.method 'cont')

A take plays all outputs at once with shifted copies of one test sequence and runs **until you finish it**. While it plays,
every output's response and coherence build up live, analyser-style. It adds **no** stop, warning, threshold, hold or
confirmation (E-108): the safety layers are the existing ones, and quality is shown, never enforced.

- **Choosing it:** `Method: Continuous · Blocks` in Measure's run parameters (§1.5 inspector), default Continuous; Blocks is
  the block method (Hadamard, §13), kept as the alternative. The choice is remembered per session and applies to the next
  take; a take already stored keeps its own method. Switching needs no confirmation and starts nothing. While a take plays,
  the run parameters are locked as for every run. The start button shows the method: `▶ Measure P{n} · continuous · L R
  Sub · −40 dBFS` or, as before, `▶ Measure P{n} · 3 blocks · 33 s · L R Sub · −40 dBFS`.
- **Start and end:** the start button keeps the label rule (`▶ Measure P{n} · continuous · L R Sub · −40 dBFS`; tip
  `term.cont-take`). While it plays, the button becomes `■ Finish take` (`ctl.finish-take`). There's no timer and no
  automatic end. STOP / Esc ends the take and discards it, as for every run. Start refusals that only cover the short
  moment while the take is prepared: STOP pressed in that moment → `Stopped before it started.` (the same line as the level
  check and the live TF); a second start while a take runs → `✕ Not started: a continuous take is already running. Finish
  it, or press STOP to end it.` `Finish take` with fewer than 2 loops keeps a
  take without a quality figure, never refused, with the note `No quality figure: the take is shorter than 2 loops.`
  Finishing before the first complete loop gives nothing to compute: the take is kept without curves (§0a, `no result`).
- **Plot (main area, 1440×780):** one magnitude plot with all outputs in their colours, ≈ 300 px. Per output:
  - the averaged curve (magDb), solid, faded by coherence (below 0.5 blank, fully drawn from 0.9, as the live TF);
  - the newest window alone (latestDb), a thin faint line of the same colour behind it.
  - `P` toggles the phase panel (≈ 150 px), as in the live TF; IR/ETC stays a side tab.
  - Under it, one 40 px coherence strip per output (γ², 0–1), labelled with the output's name; it reads `collecting` until
    2 loops have run.
  - The plot follows the §4.4 controls: once you zoom or pan, the view stays where you put it and only the curves move;
    in the normal view the dB range only widens while the take runs.
- **Status line above the plot:** `Continuous · {k} loops · {mm:ss} · changes show within {L} s`. `{L}` = one loop, from
  the engine (1.4 s with 1 output, 2.7 s with 2–3, 5.5 s with 4–6, 11 s with 7). `{k}` = the complete loops played since the take
  started (feed field `completeLoops`, worker-engine, computed with the stored take's own origin and constants; 0 until
  the arrivals are found). It only counts up, one per loop. It's a progress count, not the averaging's effective count.
  The short-take rule (< 2 loops → no quality figure) is decided on the stored take's own count, which can be one less
  after a repaired clock slip (the take then carries the `clock-slip-repaired` note).
- **Averaging** (`ctl.cont-averaging`): segmented `1 · 2 · 4 · 8 · 16 loops · ∞`, default 2, next to the status line, with
  `settles in about {3τ} s` (3 × the chosen loops × the loop length, computed, never typed). `Reset averaging` starts the
  average over from now (E-51). Neither changes what is stored: the stored take is the full E-105 result over all its loops.
- **Right column, per output:** name, delay `{delayMs} ms` (`term.arrival`), polarity `+` / `−`, quality `Q10 {q} dB` (`term.q10`, E-37a
  from the loop-to-loop variation, E-105; `collecting` before 2 loops), and a small reverb line, information only:
  `ⓘ The room's reverb from {driver} reaches the next speaker's slot at about {tailDb} dB below {driver}'s direct sound.`
  (tailDb, E-101). The mic meter stays on top.
- **A take that ends in an error** is never lost silently: one line where the result card would appear, until the next
  start (no new stop or behaviour). `cont-finish-failed` (Finish take's analysis failed): `✕ The continuous take couldn't be
  analysed, so nothing was saved: {reason} Start a new take to measure again. If it happens again, keep the session file
  and report it to {reportTarget}.` · `cont-ended-error` (it stopped by itself with an error, e.g. a refused continuation):
  `✕ The continuous take stopped, so nothing was saved: {reason} Start a new take to measure again.` {reason} = the code's
  own sentence (without its leading `✕ …:` head) or the engine message. STOP and safety stops keep their own banner and
  get no extra line.
- **After Finish take:** the full analysis replaces the live curves in one step (300 ms crossfade, as §10.3), and the
  result card follows with Keep / Redo / Discard as for every take (pending takes never block, §10.3.2).
- **Method note** (result card and Analyze inspector, display only, E-106): `How this was measured: all speakers played at
  once, each with its own shifted copy of one test signal. One speaker's distortion spreads as a faint floor into every
  speaker's result (about −40 dB for 1 % distortion). It repeats every loop, so the coherence doesn't show it.`
- **Noise source** (noiseSource 'periods'): the result card's run row and the Analyze inspector show `SNR from: loop-to-loop
  variation ({P} loops)` (tip `term.snr-source`, the §3.9.1 line). It applies only to continuous takes.
- **Items a continuous take doesn't have** show `—`, with the value tooltip `Not used in a continuous take.`: blocks,
  Hadamard order, Δ per block and convergence, the noise-from-ambient and spare-row notes, and the run header's segment
  count. The run parameters show the loop instead of the period: `Loop {L} s` (from the engine). Lag spread, drift,
  residual, clipping and arrival apply as for every take. The `Blocks` control isn't offered when starting a continuous take.
- **Take notes (E-104; notes only, the take stays verified):** `clock-slip-repaired` (chip `slip repaired`): `ⓘ A clock slip (one or more audio samples lost or doubled) was found and repaired. The loop during which it happened was left out; the rest of the take is used.` ·
  `lag-unreliable` (chip `timing partly tracked`): `ⓘ The timing could only be followed reliably in part of the take (under 80 %), so the clock-drift correction rests on less data. If the highs look off, measure again in a quieter moment.`
- Hadamard takes keep their run monitor (§13); a session can hold both kinds. The method is stored per take (plan.method).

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
  - **Unit line, always visible** (D-052): `≈ dB(A) · Slow · from cal file` (unverified estimate), `dB(A) · Slow · calibrator-checked`, or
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
│  ▶ Live TF · Main L Low · −40 dBFS     ■ Stop live TF     frame 37   Snapshot   Compare ▾   [IR/ETC]                    │
├ right column (inspector) ─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Source: driver [Main L Low ▾] / input through playback system [L ▾] · Averaging [1 2 4 8 16 ∞] · Smoothing [Var ▾]     │
│ Compare: target · previous take of position [P3 ▾] · prediction at position [P3 ▾] · reference traces                 │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```
- **Source:** a driver (pink on that output, with its stimulus protection, §9.D), or an **input through the playback system**
  (pink into the system's input, filters loaded: continuous verify, §13.5).
- **Start/stop (safety, §5):** the start button carries the label rule (`▶ Live TF · Main L Low · −40 dBFS`). It runs until
  you press `■ Stop live TF` or STOP; the engine continues it seamlessly on its own, each part checked by the governor. The
  output band shows the elapsed time. The level is
  locked while it plays (the level-check interim applies: changing it stops the live TF). The hidden-tab stop and all watchdogs
  apply. Stop lines next to the plot: your own stop or STOP → `Stopped.`; a refused continuation → the governor code's own
  safety sentence (§5), or `Live TF stopped: {engine message}` when there is no code; the last part played out because the
  page couldn't run for over 5 s → `Live TF ended: the computer was too busy to keep it running (the page couldn't run for
  over 5 s). Close other heavy programs or tabs, then press ▶ Live TF.`
- **Panels:** magnitude (default), coherence band, and phase (toggle `P`). IR/ETC in a side tab with the peak marker used for
  the delay.
- **Coherence display:** blank where coherence < 0.5, fade from 0.5 to 0.9, full ≥ 0.9. The label always names the frame length:
  `coherence (1.4 s frames)`. In the measurement it's `coherence (11 s blocks)`. Same room, different values, so they're never
  shown on one axis.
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
| Measure `Live` mode: one driver, pink, magnitude + coherence (blank/fade) + averaging + smoothing, start/stop, delay tracking for phase | P0 |
| Dock Live context on every view; dashboard response panel live | P0 |
| Phase panel, IR/ETC with peak marker, Freeze delay | P0 |
| Snapshots as reference traces, compare overlays (target, previous take) | P1 |
| Input through playback system + continuous verify against the prediction at a chosen position | P1 |
| Frequency-dependent window view | P2 |
| Programme as reference (dual-channel, two clocks) | P2 / later (D-036, needs drift tracking) |

### 13.7 Tooltips (D-038)

In the central glossary (§3.3 group *Measurement method*, learn texts in §3.4): `term.live-tf`, `term.live-coherence`,
`ctl.live-source`, `ctl.tf-averaging`, `ctl.freeze-delay`, `term.reference-trace`, `term.continuous-verify`.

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

### 12.7 Live-first layout (US-022, owner 2026-12-24)

Owner (verbatim): *"those measurements are the most interesting data on the screen. But currently it's squished at the
bottom. A lot of the space is wasted."*

**Where:** Setup, Measure (including Live TF) and the dashboard. There the dock is replaced by the **live stage**; nothing is
shown twice. Analyze, Design and Export keep their own plots as the main area and the dock as today (§12.2).

```
┌ top bar: ■ STOP · nav · … · output band (unchanged, §15.1) ──────────────────────────────────────────────┐
├ guide strip (one line) ───────────────────────────────────────────────────────────────────────────────────┤
│ LIVE STAGE (flex)                                        ║ CONTROL PANEL (resizable)                    │
│ ┌ readout row (88 px): ≈ 74.8 dB SPL big · LAeq · LCpeak ║  Setup: section list + the open section       │
│ │   · per-driver ≈ dB SPL chips during runs · clip LED   ║  Measure: guidance card (compact), position   │
│ ├ Colour spectrum (fills, min 220 px) [Colour·Plot] ─────║  list, run panel with the start button,       │
│ │                                                       ║  result card                                  │
│ ├═ splitter ═════════════════════════════════════════════║                                               │
│ └ lower lane (Live TF / context response / run monitor), ║                                               │
│   default 40 % of the stage height, collapsible          ║                                               │
└ status bar ───────────────────────────────────────────────────────────────────────────────────────────────┘
```

**Proportions (width; the splitter is draggable, double-click resets, remembered per browser):**
| Width | Stage : panel | Panel limits |
|---|---|---|
| ≥ 1920 | 70 : 30 | 380–520 px |
| 1440–1919 | 65 : 35 | 360–480 px |
| 1280–1439 (laptop) | 62 : 38 | 340–440 px |
| 1024–1279 | stage fills, panel 340 px fixed | collapse to a 48 px rail |
| < 1024 | stage fills; the panel is a right drawer (`]`), over the stage, below the top bar | full height |

**Heights:** readout row 88 px (≥ 820 tall), 64 px below; the spectrum takes the rest above the splitter, never below 220 px
(below that the lower lane becomes a tab next to the spectrum, named after what it shows: `Spectrum | Live TF`, `Spectrum |
Response` for a take or design response, `Spectrum | Run` for the run monitor). The lower lane only exists when there's
something to show (Live TF running, a run monitor, a context response); otherwise the spectrum takes the full stage.

**Collapse:** `]` collapses the panel to a 48 px rail (icons for its sections, each opens it), `\` collapses the lower lane,
`0` maximises the stage (= the dashboard: panel collapsed, lower lane shows the response). **The primary action never
disappears:** when the panel is collapsed or a drawer, the stage header shows the current start button (`▶ Measure P3 · …`,
same label and rules, §5.3) and the guide's next step.

**Always visible:** STOP, the output band and the safety chip stay in the top bar (§15.1); the override frame/banner (§5.7)
sits outside the stage. The status bar stays.

**Sent and heard (US-023):** the stage can show the spectrum of what einmessen sends next to what the mic hears, display only
(an engine read-only tap; no new output path, no effect on audio).
- Compact control in the stage header: `Show: Heard · Sent · Both` (default `Heard`, remembered per browser). `Both` stacks two
  panes with the same frequency axis and the same renderer: top `Sent to the speakers`, bottom `Heard by the mic`, each with
  its own dB axis; each pane at least 140 px, otherwise `Both` falls back to the Plot look's overlay (sent as a dashed line
  over the mic curve, with a legend `┄ sent to the speakers · ━ heard by the mic`).
- Source of "sent": during Identify, ladder, measurement runs and Driver-mode Live TF, einmessen's generated test signal
  (`term.stimulus-spectrum`), summed over the outputs that play, or one output via a chip (`all · Main L · Sub …`); in
  Input-mode Live TF and continuous verify, the live programme reference input (`term.programme-input`). Pane label states
  which: `Sent to the speakers · test signal` / `· programme input L`.
- With a protection high-pass, the sent pane's tooltip adds: `The bass below the protection high-pass ({f} Hz) isn't sent, so
  this reads about {x} dB below the set level.` ({x} computed from {f}: about 1.5 dB at 100 Hz, 6 dB at 3 kHz)
- Level reference, stated on the axis and in the tooltip: sent = `dBFS, the digital level sent to your interface`; heard =
  `dBFS at the mic input` (or `≈ dB SPL` once SPL bands exist). The two are different converters: compare their shapes, not
  their numbers; the difference is what speakers and room add or take away.
- Nothing playing: the Sent pane reads `Nothing is being sent right now.` (and Heard keeps running).

**Readout row:** the big figure (default `≈ dB SPL` LAS per §12.2's unit rules, `dBFS` without SPL), LAeq and LCpeak, the clip
LED; during a ladder or run, one chip per driver with its current coherent level (`Main L ≈ 72 dB SPL · 28 dB above room`; without
SPL `Main L −48 dBFS · 28 dB above room`; not detected yet: `Sub · not heard yet`, muted). Tooltip `term.above-room`,
the chip text as the value line plus its source (`coherent level in Sub's band, measured now`).

### 12.8 "We're live" monitor mode (US-024, one spec with US-021/022/023)

Owner (verbatim): *"One use case is 'we're live'. I want to see the signal going out, the signal the mic sees, and how good
or bad we are."* einmessen plays nothing in this mode; it only listens (D-036: programme is analysed, never played).

**Entry:** Measure mode `Live monitor` (next to `Positions` and `Live TF`), and on the dashboard. Start button `◉ Start
monitoring · plays nothing` (no safety checklist, no ramp, nothing armed). While on, the output band reads `◉ LISTENING ·
Live monitor · einmessen plays nothing` (its own state, never `PLAYING`); STOP ends monitoring too.

**Needs a programme input** (the signal going to the PA, as an input einmessen can record: a tap from the mixer or DAW
output, an interface loopback): `Programme input: device ▾ · channels ▾` with the hint `Choose the input that carries a copy
of what goes to your PA (e.g. your mixer's record out, or a loopback of your DAW's output).` Without one: `To compare what
goes out with what the mic hears, einmessen needs a copy of the signal going to your PA as an input.` Then only the mic part
runs.

**Stage layout (§12.7 regions):**
- Readout row: the mic's `≈ {LAeq} dB SPL` (LAS, LCpeak as usual), and the **quality indicator** (below), large, at the right.
- Panes `Sent to the PA` (programme spectrum, US-023) and `Heard by the mic` (US-021), stacked with the same axes; `Show:
  Heard · Sent · Both` as in §12.7, default `Both` in this mode.
- Lower lane `How it sounds`: the live transfer function (mic against programme, magnitude), faded where coherence is low,
  with the comparison curve and a ±band; selector `Compare with: Design {variant} · Target` (default the active design's
  predicted average).

**Quality indicator** (one line, glyph + words, never colour only; AE method E-96): live TF minus the design's predicted
average over the measured positions (or that position's prediction when the mic is at one), 1/3 octave, level-aligned on
the median 500 Hz–2 kHz; judged from 200 Hz to 12.5 kHz within the correction ranges (35 Hz–12.5 kHz at a measured position);
bands with coherence below 0.7, design dips and position nulls are left out; averaged over at least 30 s, and a change
shows only after it has held for 10 s.
- `● Good: within ±3 dB of the {design | target} from {a} to {b} · worst {±y} dB around {f}` (90 % of the judged bands)
- `◐ Off from the {design | target}: {±y} dB around {f}` (3–6 dB)
- `○ Far off from the {design | target}: {±y} dB around {f}. Check the system.` (above 6 dB, or three neighbouring bands beyond ±6)
- `… Can't judge right now: {reason}` (fewer than half of the bands judgeable): `collecting: not enough music analysed yet` ·
  `the music is too quiet` · `the music has too little bass below {f} to judge that range: that's the music, not your system` · `the music has too little treble above {f} to judge that range: that's the music, not your system` · `the room is louder than the PA at the mic` · `the music
  and the mic don't match well, even though it's loud: something between the programme tap and the PA changes the sound over
  time (a limiter, effects, a DJ's EQ)` · `no match: the programme input may not be what the PA is playing` · `re-syncing to
  the programme`.
- Thin music (`music-thin-above` / `music-thin-below`, worker-live: `fHz` = lower or upper edge of the first failing
  1/3-oct band, exact; a band fails when the programme is more than 50 dB below its loudest band): these bands are left
  out; the status only becomes `Can't judge` when fewer than half the bands remain. Otherwise the status line shows and the
  reason follows as a second line: `Not judged above {f}: the music has too little treble there. That's the music, not your
  system.` (below: `Not judged below {f}: the music has too little bass there. …`). Value line: `Judged {a} to {b}
  (quality.judgedHz); above {f} the programme is more than 50 dB below its loudest band.` Several reasons: sorted by how
  many bands they cover, the largest first.
- `no-compare`: `… Can't judge yet: there's nothing to compare with. Make a design in Design, or choose Compare with:
  Target.` · `no-programme`: the indicator is replaced by the programme-input line above (`To compare what goes out …`) with
  `Choose programme input`.
- Numbers: dB with one decimal and a sign (`+2.1 dB`, `−4.5 dB`); frequencies in Hz below 1 kHz (whole numbers), in kHz
  from 1 kHz with at most one decimal (`2.5 kHz`, `4 kHz`, `12.5 kHz`).
- Below 200 Hz the lane shows the deviation as information only: `Bass varies a lot from seat to seat; not part of the
  rating here.` Note under the lane: `Compared with what the design predicted for the measured area; other positions differ,
  most in the bass.` `Compare with:` defaults to `Design {variant}`; `Target` stays selectable.

**Room noise, margin, clocks:** room noise or crowd noise never stops the monitor (D-062); it shows `The room is louder than
the PA around {band}: faded, not judged.` The two input clocks are tracked; while it re-syncs: `Re-syncing to the
programme (a few seconds)…`. In the status bar: `Clocks: tracking · {ppm} ppm`.

**Tooltips:** `ctl.live-monitor`, `metric.live-quality` (glossary with the next batch, AE facts), and the existing
`term.programme-input`, `term.rta-diff`, `term.live-coherence`, `term.live-tf`.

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
  2. logo text → glyph only;
  3. Learning chip → icon only;
  4. output band details: level and cap → hidden (the band keeps `● PLAYING`, the kind and the timer); at < 900 the timer moves
     into the band's tooltip and the band shows `● PLAYING · {kind}`;
  5. step-nav labels, last: only when the full names still don't fit after 1–4 (measured, not by breakpoint), and only the
     inactive steps lose their name; the active step always keeps it (`1 Setup !`). A bare number always has its tooltip
     (`nav.*`) and `aria-label` with the full name (`Step 3: Analyze`). At ≥ 1280 wide all names fit.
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

# einmessen

**Measure a sound system in a room and compute room-correction filters for it — entirely in the browser.**

einmessen ("to measure in", the German term for calibrating a PA to a room) plays test noise through your speakers,
records it with a measurement microphone, and designs FIR filters that correct the room's effect on the sound. There is
no server: the measurement runs in WebAudio, the filter design runs in Python (numpy/scipy) inside the browser via
[Pyodide](https://pyodide.org). The result is a set of WAV filter files plus a metadata file that any convolution engine
can load.

> **Status: work in progress.** The measurement engine, the filter design and the export work end to end in the
> simulated room and on recorded reference data. The first live measurement milestone (one speaker, from level setting
> to a result) is being finished now; multi-channel, multi-position and verification runs follow. Expect rough edges and
> breaking changes. See [Status](#status).

---

## What it does

- **Measures all outputs at once.** Each output plays its own periodic pink noise; a Hadamard sign pattern across the
  periods separates the channels exactly, so three speakers take one measurement, not three. Clock drift between the
  output and the microphone is measured and corrected.
- **Reports quality per frequency**, not as a single number: signal-to-noise and coherence come from the variation between
  blocks, so you see where a measurement is trustworthy.
- **Designs cut-only corrections.** Filters only ever *reduce* level (no frequency is boosted, checked after windowing):
  boosting into room nulls costs headroom and rarely helps. Minimum-phase correction, optional linear-phase crossovers,
  sub alignment and low-end phase correction are available when you describe your speakers.
- **Several filter variants** per measurement (for example a linear-phase DJ set and a short low-latency live set), each
  with its latency and pre-ringing shown.
- **Exports** one filter per output as 32-bit float WAV at the session's sample rate, plus a `README.txt` and a `meta.json` that say
  which file goes to which output, the latency, and what your playback system has to provide (gains, sums, nothing else
  added).

### Key ideas

- **Black box by default.** You don't have to describe your speakers. Without a speaker description every output is
  treated as one finished speaker system, and einmessen corrects how it sounds at your listening positions (speaker and
  room together, cuts only). Describing your speakers (ways, crossovers,
  shared subs, protection limits) is optional and unlocks more.
- **Works in a normal room.** Doors, voices and traffic don't stop a measurement; only evidence that correlates with
  einmessen's own test signal does. A short disturbance only lowers the quality grade (re-measuring just the disturbed block is planned).
- **Loudness targets** (in progress): you aim for a loudness at the microphone (for example 75 dB SPL in a living room)
  rather than a digital level; einmessen raises the level gradually until it gets there.
- **Universal.** No particular interface, speaker or DAW is assumed.

---

## Safety first

einmessen drives real amplifiers and speakers. **You are responsible for the levels in your playback chain.** Set your
amplifiers and any software attenuation low before the first measurement, and keep them there until you have seen what
einmessen plays.

einmessen adds its own protection on top, enforced in the engine rather than in the UI:

- a hard **level cap** per channel and a **gradual ramp** (no level jumps);
- a **level ladder** that starts quiet, raises the level slowly (at most 6 dB per 10 s) while it listens, and stops as
  soon as the speaker is clearly above the room noise;
- an **acoustic watchdog** that stops output if the microphone hears something louder than expected or overloads;
- an **output gate** on the audio thread that mutes if the page stops responding, plus **STOP / Esc** everywhere;
- per-speaker **protection limits** (a test-signal high-pass for tweeters and small speakers, and a power limit from the
  speaker's rating) when you describe your speakers.

> **einmessen trusts your speaker description (BUG-093).** Outputs you haven't described are treated as a black box:
> capped at −35 dBFS and checked for a bare tweeter before the level rises. But if an output you *describe* as
> full-range is really a tweeter, or a driver that needs a protection high-pass, einmessen can play deep bass into it at
> up to −20 dBFS. Describe tweeters as tweeters, with their protection high-pass.

Every safety block will be overridable by a deliberate operator action ("I understand and accept the risk"), shown
conspicuously while active — this is a tool for audio engineers, and you may know something einmessen doesn't. Overrides are not implemented yet.

Protect your hearing: measurements at sensible levels are not loud, but a mistake in the playback chain can be.

---

## Quick start

Requirements: a recent **Chrome** (WebAudio output-device selection is needed), **Python 3** for the local server, and for
live measurements an audio interface plus a **measurement microphone** — ideally with a calibration file (REW/miniDSP
format).

```bash
git clone <this repository>
cd einmessen
python3 -I tests/serve.py 8765        # local static server on 127.0.0.1, no caching
```

Then open one of:

| URL | What you get |
|---|---|
| `http://localhost:8765/?audio=sim` | **Simulated room** — the whole workflow without any hardware or sound |
| `http://localhost:8765/?audio=live` | **Live audio** — real output device and microphone |
| `http://localhost:8765/` | No audio at all (browse sessions, designs and exports) |

Live audio only opens with the explicit `?audio=live`, so a stray page load never makes sound. Use `tests/serve.py`
rather than `python -m http.server`: the latter lets Chrome cache stale ES modules.

The filter design loads Pyodide on first use. For offline use, place a Pyodide distribution in `vendor/pyodide/`
(see `src/design/tools/fetch-pyodide.sh`); otherwise it is fetched from the Pyodide CDN.

### A typical session

1. **Setup** — pick the output device and the microphone, load the mic's calibration file, choose which outputs to
   measure. Optionally describe your speakers.
2. **Level** — the ladder finds a measuring level that is clearly above the room noise.
3. **Measure** — one or more mic positions around the listening area; each position is a take you can redo.
4. **Analyze** — magnitude, phase, impulse response and quality per output and position.
5. **Design** — pick a variant, adjust the target curve, compare predictions.
6. **Export** — download the filter zip and load it into your convolver.

---

## Architecture

A static single-page app; no build step, no npm dependencies at runtime.

```
Browser
 ├─ UI (Preact + htm, uPlot)            src/ui, src/styles
 ├─ Engine (measurement DSP, safety)    src/engine        — main thread + AudioWorklets + Web Workers
 ├─ Design (Python via Pyodide)         src/design        — numpy/scipy in a Web Worker
 ├─ Store (IndexedDB, export)           src/store
 └─ Contracts (shared data formats)     src/contracts
```

- The engine's DSP is plain ES modules that also run in Node; the design package runs unchanged in CPython and Pyodide.
- Safety lives in the engine (governor + audio-thread gate), never in the UI.
- Arrays cross thread and language boundaries as typed arrays only.

Documentation:

| Document | Contents |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | Modules, data formats, safety model, decisions in context |
| [`docs/engine-spec.md`](docs/engine-spec.md) | The measurement method (stimulus, separation, drift, SNR, safety rules) |
| [`docs/design-spec.md`](docs/design-spec.md) | The filter-design method (averaging, target, cut-only correction, crossovers, alignment) |
| [`docs/ux-spec.md`](docs/ux-spec.md) | Flows, screens, wording, tooltips |
| [`docs/test-plan.md`](docs/test-plan.md) | Test strategy, tolerances, live-test rules |
| [`docs/project/`](docs/project/) | Decisions, user stories, roadmap, status, defects |

---

## Tests

No npm; Node's built-in test runner and Python's `unittest`.

```bash
node tests/run.js                 # all tiers: static, unit, sim, py
node tests/run.js static          # syntax checks (node --check, Python)
node tests/run.js unit sim        # engine/UI unit tests and simulated-room acceptance
node tests/run.js py              # Python design tests (needs numpy + scipy)
```

- Node 24 or newer.
- For the Python tier set `EINMESSEN_PYTHON=/path/to/python3` to an interpreter with numpy and scipy.
- Some regression tests compare against reference measurements that are not part of this repository; they are skipped
  when the fixtures are missing.
- Browser end-to-end tests (`tests/e2e/`) run against the simulated room with Playwright.

Details: [`tests/README.md`](tests/README.md) and [`docs/test-plan.md`](docs/test-plan.md).

---

## Status

| Area | State |
|---|---|
| Measurement engine (multi-noise, drift correction, separation, quality) | working; validated in simulation and against reference data |
| Safety layer (cap, ramp, ladder, watchdog, gate) | working; under continuous review |
| Filter design (cut-only, variants, prediction) | working on recorded data |
| Export (WAV + meta.json) | working |
| Live measurement in a real room | first milestone in progress |
| Multi-position takes, verification runs | in progress |
| Loudness targets in dB SPL, mic-vs-mic calibration | designed, in progress |
| Operator overrides, per-setup speaker profiles | designed, not yet built |
| Sample rates | 44.1 / 48 / 96 kHz in simulation; live currently 48 kHz |

---

## Licence

einmessen is free software, licensed under the **GNU General Public License v3.0** (see [`LICENSE`](LICENSE)).
You may use, study, change and share it; if you distribute changed versions, they must be under the same licence.

---

## Acknowledgements

The measurement and design method was first developed and validated with [Room EQ Wizard](https://www.roomeqwizard.com)
measurements before being rebuilt for the browser. Thanks to the Pyodide, Preact, htm and uPlot projects.

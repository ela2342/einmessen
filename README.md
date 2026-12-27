# einmessen

einmessen measures how a sound system actually sounds in the room it stands in, and computes one long FIR filter per
output that does the crossover, the speaker correction and the room correction in a single step. It runs entirely in the browser: you open a web page, connect an audio interface and a measurement microphone, and at
the end you download a set of filter files that a convolution engine (a DSP, a DAW plug-in, a live processor) can load.

The name is the German word audio engineers use for exactly this job: tuning a PA to a room before the show.

![einmessen: filter variants with latency and pre-ringing, the per-channel correction and the predicted response](docs/images/einmessen-design.png)

**Try it in your browser** (Chrome; nothing to install, and after the first visit it also works offline):

- **[Simulated room](https://ela2342.github.io/einmessen/?audio=sim):** the whole workflow with a simulated room and
  speakers, no hardware and no sound.
- **[Real audio](https://ela2342.github.io/einmessen/?audio=live):** your audio interface and measurement microphone.
  This plays test noise through your speakers, so read [Safety](#safety) first and set your amplifiers low.

> **This is work in progress.** The whole workflow (measuring, combining several microphone positions, designing
> filters, exporting them) runs end to end in a simulated room and on recorded reference measurements. Measuring live in
> a real room is still being stabilised, and the [Status](#status) section says what is known to be wrong right now. If
> you try it and something breaks, please open an issue at
> [github.com/ela2342/einmessen/issues](https://github.com/ela2342/einmessen/issues).

---

## Why this exists

Every room changes the sound of the speakers in it. Walls, floor and ceiling reflect the sound, and at low frequencies
those reflections add up into a few loud peaks and deep dips that depend on where you stand. A system that sounds
balanced in one venue booms in the next. The usual fix is to measure the room with a microphone and correct the worst
of it with an equaliser or a filter.

The tools that do this well are mostly desktop applications with a steep learning curve, or they are tied to one
manufacturer's hardware. einmessen tries to be a tool you can bring to any rig: it doesn't assume a particular
interface, speaker brand or DAW, it needs nothing installed but a browser (plus Python to serve the files locally, see
[Running it](#running-it)), and it explains what it measured and why it decided what it decided.

## One long filter instead of a chain of small ones

In a typical active PA, three separate stages shape the sound before it reaches the amplifiers. A crossover splits the
signal between subs, mids and tweeters. A speaker correction (often from the manufacturer's preset) evens out each
driver's own response. And a room correction, if there is one, sits on top as a handful of equaliser bands. Each stage
is designed on its own and adds its own phase shifts, and nobody looks at what the three do together.

einmessen folds all three into a single FIR filter per output. An FIR filter is simply a long list of numbers (its
"taps"), and the convolution engine multiplies the audio by that list. With enough taps, one such filter can do anything
the three stages did, and einmessen designs it from what the microphone actually measured: the crossover, the
correction of the speaker and the correction of the room come out of one calculation and fit each other.

These filters are long. At 48 kHz an einmessen filter has between about 34,000 and 58,000 taps (0.7 to 1.2 seconds of
audio, depending on the variant below), and the design allows up to 96,000. That is unusual. Most room correction today is still a set of IIR filters (the classic parametric
equaliser bands) or FIR filters a few thousand taps long, because long filters used to be too expensive to compute and
to run. A long filter is what lets einmessen correct precisely down into the bass, where room problems are worst and
where a short filter simply can't resolve them, and correct the phase there, not only the level.

Because the filter is designed from what the microphone heard, it can also correct *timing*. Sound from the tweeter,
the mid driver and the sub leaves at slightly different moments and travels different distances to the listener, so it
arrives out of step, and around each crossover frequency the drivers partly cancel each other. When you describe your
speakers, einmessen measures each driver's arrival and polarity and builds the right delay into each filter: the drivers
inside a speaker are aligned to each other, and the subs to the tops, so they add up where they overlap instead of
cancelling. (Aligning outputs that aren't described, or the left and right speakers to each other, isn't done yet.)

### Three ways to trade latency, phase and pre-ringing

A long filter has a cost, and einmessen lets you choose which cost you pay. Three things pull against each other:

- **Latency**, the delay the filter adds. A DJ set doesn't care about half a second; a band on stage, hearing itself
  through the PA, can't accept more than a few milliseconds.
- **Group delay**, how much later the bass arrives than the treble. Crossovers and rooms delay low frequencies, which
  makes a kick drum sound soft and smeared instead of tight.
- **Pre-ringing**, a faint sound that a filter can produce *before* the note it belongs to. Filters that remove group
  delay completely need it, because they have to start working on a note before it arrives.

From one measurement, einmessen designs three variants:

| Variant | Latency | How it decides | What you get | What it costs |
|---|---|---|---|---|
| **Live** | 2 ms, at most 10 ms per output including the time alignment of the subs | Minimum phase throughout | No pre-ringing at all, and the lowest group delay this frequency response allows; performers don't hear themselves late | The crossover's natural group delay in the bass stays (a few milliseconds more than the other variants) |
| **DJ** | 500 ms | Linear-phase crossover, plus correction of the phase in the low end | The best timing: the crossover adds no phase shift, and bass and treble arrive together | Pre-ringing in the bass, and half a second of delay |
| **DJ low latency** | 50 ms | Linear-phase crossover, minimum-phase sub high-pass, no low-end phase correction | The crossover adds no phase shift; pre-ringing is short (a few milliseconds, around the crossover) | The room's and the sub's own bass delay are not corrected |

We tested the linear-phase DJ variant by listening: the pre-ringing wasn't audible on the test material, and kick and
bass sounded noticeably tighter. For our use, it was worth it. Your use may differ, which is why einmessen shows every
variant's latency and pre-ringing side by side and lets you choose.

## How a session goes

You pick the audio output and the microphone in the browser, and load the microphone's calibration file if you have
one (the small text file that comes with measurement microphones such as the miniDSP UMIK). You choose which outputs to
measure. If you like, you describe your speakers: which outputs are tops and which are subs, where the crossovers are,
which drivers need protecting. You don't have to. Without a description, einmessen treats each output as one finished
speaker and corrects what it hears at the microphone, speaker and room together.

Before anything is measured, einmessen finds a sensible level. It starts very quietly and turns each output up slowly,
listening the whole time, until it can clearly hear that speaker's own test signal. This works even when the signal is
still quieter than the room's background noise, because einmessen knows exactly what it is playing and can pick it out.
The level never jumps: it rises by at most 6 dB every ten seconds.

Then you measure. One measurement covers all outputs at once and takes a few seconds. You move the microphone around the
listening area and measure again, so the correction is based on the area people actually sit or stand in, not on one
lucky spot. Each position is kept separately and can be redone.

The analysis shows, for every output and position, the frequency response, the phase, the impulse response and, just as
importantly, how trustworthy each part of the measurement is. From there einmessen designs the filters. You choose a
target curve and one of the variants described above, compare what each is predicted to do at your positions, and export.

The export is a zip with one WAV file per output (32-bit float, at the session's sample rate), plus a plain-text
`README.txt` and a `meta.json` that say which file belongs to which output, how much delay the filters add, and what
the playback system has to do with them.

## How the measurement works

Each output plays its own pink noise, a noise with equal energy per octave that sounds like steady rushing. The noise
repeats in fixed periods, and from one period to the next the outputs flip their polarity in a pattern taken from a
Hadamard matrix. Because those patterns are mathematically independent, einmessen can add and subtract the periods it
records and recover each speaker's contribution exactly, even though all of them played at the same time. That's why
three speakers take one measurement instead of three.

The audio interface's output clock and the microphone's clock are never exactly the same speed, and over a long
measurement that small difference smears the result. einmessen measures the drift from the recording itself and
corrects it.

Because the noise repeats, every period should have recorded the same thing. Wherever the periods disagree, something
else was going on at that frequency: background noise, a door, someone talking. From that disagreement einmessen
estimates, frequency by frequency, how far the signal stands above the noise and how consistent it was. A slammed door
doesn't spoil a measurement, it lowers the quality grade where it actually interfered, and you can see exactly where
that is.

The filter design is written in Python with numpy and scipy, and runs in the browser through
[Pyodide](https://pyodide.org), a version of Python compiled for the web. The same code runs on a normal Python
installation, which is how it is tested.

## Why einmessen only cuts

Every filter einmessen produces only ever lowers the level. No frequency is raised, and that is checked again after the
filter has been shortened to its final length, when it is easiest for a small boost to sneak back in.

There are two reasons. The deep dips in a room response usually come from reflections cancelling the direct sound at
that spot. Pumping more energy into them barely fills them, because the reflection grows with it, but it does eat
headroom and push amplifiers and drivers harder. And a correction that only cuts can never make the system louder than it
was before the filter went in, which matters when the playback chain is set up for a known maximum level.

When you describe your speakers, more becomes possible: crossovers with linear phase, time alignment between tops and
subs, and correction of the phase at low frequencies.

---

## Safety

einmessen drives real amplifiers and speakers, and those can be far more powerful than a measurement needs. **You are
responsible for the levels in your playback chain.** Before the first measurement, turn your amplifiers and any
software attenuation down, and leave them there until you have heard what einmessen plays.

einmessen adds its own protection on top, and it lives in the audio engine rather than in the user interface, so a
confused page can't skip it. Every output has a hard level limit, and every level change is a gradual ramp. A watchdog
listens through the microphone and stops the sound if it hears more than it expects or the input overloads. If the
page stops responding, a gate running on the audio thread mutes the output by itself. STOP, or the Esc key, works on
every screen. For speakers you describe, einmessen can add a protective high-pass for tweeters and small drivers and
keep the test signal below the power the driver is rated for.

> **einmessen believes what you tell it about your speakers.** An output you haven't described is treated cautiously:
> it is limited to −35 dBFS. einmessen doesn't check by ear what kind of speaker is connected, so a bare tweeter on
> an undescribed output gets full-range noise up to that limit. If you describe an output as
> full-range but it is actually a tweeter, or a driver that needs a protective high-pass, einmessen may play deep bass
> into it at up to −20 dBFS. Describe tweeters as tweeters, with their high-pass.

You know your rig better than einmessen does, so each of these limits will be overridable. That takes a deliberate
"I understand and accept the risk", and while an override is active it stays clearly visible. The overrides for the
−20 dBFS level limit and the −35 dBFS limit on undescribed outputs are planned but not built yet; until then both limits
always apply.

Measurements at sensible levels aren't loud. A mistake somewhere in the playback chain can be, so protect your ears.

---

## Running it

You need a recent **Chrome** (einmessen uses its ability to choose an audio output device) and, for live measurements,
an audio interface and a measurement microphone, ideally with its calibration file (REW or miniDSP format).

einmessen is a static page: all measuring, computing and storing happens in your browser, and nothing is sent anywhere.
It still has to be *served* rather than opened as a file, because Chrome refuses to load JavaScript modules and audio
worklets from `file://` addresses. Any static web server will do. The repository includes a small one in Python 3,
which serves the folder to your own machine only (127.0.0.1) and tells Chrome never to cache, so an update is picked up
on the next reload:

```bash
git clone https://github.com/ela2342/einmessen.git
cd einmessen
python3 -I tests/serve.py 8765
```

Then open one of these addresses:

| Address | What you get |
|---|---|
| `http://localhost:8765/?audio=sim` | A simulated room: the whole workflow without any hardware, and without making a sound |
| `http://localhost:8765/?audio=live` | Real audio: your output device and your microphone |
| `http://localhost:8765/` | No audio at all, for looking at saved sessions, designs and exports |

Real audio only starts with the explicit `?audio=live`, so opening the page by accident never makes a sound. If you use
another server instead (`python -m http.server`, for example), Chrome may keep running old copies of the code after an
update until you clear its cache. `tests/serve.py` has two extras for development: it reports which git commit it is
serving, and it can write the page's diagnostic log to a file under `tests/live/out/` on your machine. The page works
without either.

The filter design needs Pyodide in `vendor/pyodide/`. For a local clone, fetch it once with
`src/design/tools/fetch-pyodide.sh` (about 25 MB). It checks every file against the checksums committed in the
repository, and after that nothing is loaded from the internet. einmessen never falls back to a CDN: without
`vendor/pyodide/` the design step says so and names the script. The published site at ela2342.github.io has Pyodide
built in.

---

## How the code is organised

einmessen is a static web page with no build step and no runtime dependencies from npm. The user interface uses Preact
and htm and draws its plots with uPlot (`src/ui`, `src/styles`). The measurement engine, including all the safety
logic, is plain JavaScript running on the main thread, in AudioWorklets and in Web Workers (`src/engine`). The filter
design is the Python package in `src/design`, run by Pyodide in a Web Worker. Sessions are stored in the browser's
IndexedDB (`src/store`), and the data formats the parts exchange are defined in `src/contracts`.

The engine's signal processing also runs in Node, and the design package runs unchanged in normal Python, so both can
be tested without a browser.

The detailed documents:

| Document | What it covers |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | The modules, data formats and safety model, and the decisions behind them |
| [`docs/engine-spec.md`](docs/engine-spec.md) | The measurement method: test signal, channel separation, drift, signal-to-noise, safety rules |
| [`docs/design-spec.md`](docs/design-spec.md) | The filter design: averaging positions, target curve, cut-only correction, crossovers, alignment |
| [`docs/ux-spec.md`](docs/ux-spec.md) | Screens, flows and wording |
| [`docs/test-plan.md`](docs/test-plan.md) | How it is tested, with which tolerances, and the rules for live tests |
| [`docs/project/`](docs/project/) | Decisions, user stories, roadmap, status and known defects |

## Tests

The tests use Node's built-in test runner and Python's `unittest`, nothing else. You need Node 24 or newer; for the
Python tests, set `EINMESSEN_PYTHON` to a Python interpreter that has numpy and scipy.

```bash
node tests/run.js                 # everything: syntax checks, unit tests, simulated room, Python
node tests/run.js unit sim        # just the engine and UI unit tests and the simulated-room tests
node tests/run.js py              # just the Python filter-design tests
```

Some regression tests compare against reference measurements that aren't part of this repository; they are skipped
when those files are missing. Browser tests in `tests/e2e/` drive the simulated room with Playwright. More in
[`tests/README.md`](tests/README.md).

---

## Status

The measurement engine works and has been checked in simulation and against reference measurements made with
[Room EQ Wizard](https://www.roomeqwizard.com). So have the safety layer, multi-position measurements, the filter design
with its variants and predictions, and the export, though the safety layer keeps being reviewed.

Live measurement in a real room is the part being stabilised now. Known problems at the moment: the level search can
stop working on the second speaker, and recording several positions can fail on real audio hardware. SPL readings
from a UMIK-1 calibration file now match REW: in a live side-by-side check the levels agreed within 0.1 dB. Two
differences are still being fixed: dB(Z) reads about 6 dB low, and the meter falls more slowly than REW's after a sound
stops.
Other microphones and gain settings haven't been checked against a reference yet, so einmessen marks those readings as
estimates.

The live monitor (comparing the programme with what the microphone hears) works in the engine, and its screen is
still being built. The overrides described under [Safety](#safety) are planned but not built yet. Comparing one microphone against another,
saving venue profiles and per-rig speaker profiles are designed but not built yet. The simulated room supports
44.1, 48 and 96 kHz; live measurement currently runs at 48 kHz.

---

## Licence

einmessen is free software under the **GNU General Public License v3.0** (see [`LICENSE`](LICENSE)). You may use,
study, change and share it. If you distribute a changed version, it has to be under the same licence.

## Acknowledgements

The measurement and design method was first worked out and checked with [Room EQ Wizard](https://www.roomeqwizard.com)
before it was rebuilt for the browser. Thanks to the Pyodide, Preact, htm and uPlot projects.

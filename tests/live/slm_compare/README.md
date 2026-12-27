# SLM comparison rig: einmessen vs REW vs a reference

A test tool, not part of the app. It shows where einmessen's sound level meter differs from REW's, without anyone
reading meters: A/C/Z, Slow/Fast, absolute level and time behaviour (decay, lag, update rate). **It plays nothing.**

## Run (the owner, once)

1. An agent starts the server from this lane's checkout:
   `python3 -I tests/live/slm_compare/rig_server.py` (port 8794; `--no-rew` = without REW). It runs on its own and blocks nothing else.
2. Leave REW running with its SPL meter open on the same mic (UMIK-1) and the same cal file. The rig only reads REW's
   meter and never changes its settings. REW shows one weighting and filter at a time; the rig compares against
   whatever REW is set to and follows a change.
3. Open **http://localhost:8794/tests/live/slm_compare/index.html**, press **Start** once and allow the mic. Leave the
   tab open; close it to end the run. The browser needs one click for the mic permission and the audio context.

URL parameters: `?mic=<regex on the input's label>` (default `umik`), `&cal=<repo path of the cal file>` (default
`tests/fixtures/mic/7161942.txt`).

## What is recorded (tests/live/out/, git-ignored)

- `<session>.jsonl`: meta (rate, device, cal, SPL offset, the checkout's commit), einmessen's six meters with the cal
  shape G on and off (LiveCore, as the app runs it), the page's clock samples, REW's settings and input (once), and
  REW's meter reads (every 200 ms; backing off up to 5 s when REW is slow, never faster than 5 Hz).
- `<session>.f32` + `.f32.jsonl`: the raw mic samples (float32) with their frame index, for offline replay.

## Analysis

`nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/analyze.py tests/live/out/<session>.jsonl`
→ `<session>.aligned.csv` (all series on a 10 Hz grid), `<session>.report.{md,json}`:

- the level comparison (AE): Leq over identical, time-aligned 10 s windows for einmessen (G on/off), every reference
  variant and REW (primary); instantaneous levels on steady windows as a secondary figure (A < 1 dB, C/Z < 2 dB range of
  the weighting's own Slow reference);
- reference variants (AE): (i) einmessen's band (cal shape ±12 dB, 10 Hz HP, 20 kHz LP), (ii) full cal + 10 Hz HP,
  (iii) full cal with only a 1 Hz DC block (the main reference), and no cal shape;
- a 1/3-oct spectrum from 1 Hz with the full cal (energy below 10 Hz, 10–20 Hz and below the cal file's first point);
- Leq over the run;
- the lag behind the reference (cross-correlation of the level traces);
- for every drop of ≥ 15 dB within 0.3 s: per source the slope between −3 and −23 dB (IEC: Slow 4.34 dB/s, Fast
  34.7 dB/s for a sudden stop), the onset delay and the difference at +0.5 s and +1 s (BUG-103);
- the readout rate: intervals between value changes (median, p99) per source;
- the A sanity check: einmessen vs REW within 0.1 dB (when REW is on A).

The reference (`reference.py`) is independent of einmessen: the IEC 61672-1 analog A/C formulas, Z flat, its own cal
parser, one zero-phase FIR, and exact exponential time weighting. Only the SPL offset K is taken from einmessen's
meta, so levels are compared rather than the SPL formula re-derived.

`replay.mjs` runs a recorded session's audio through the same einmessen path offline (node).

`z_candidates.py` (BUG-106 / E-61d) computes, on synthetic room spectra, what each element of einmessen's Z band (the
10 Hz high-pass, the ±12 dB clamp, the hold below the cal file's range) costs against the IEC Z reference; its table is
pinned in `tests/py/test_z_candidates.py`, which also checks the emulation against einmessen's real LiveCore code.

`rew_edge.py` (BUG-106 / E-61d) fits REW's effective lower band edge from a session: the full-cal Z level per 10 s window
behind candidate Butterworth high-passes, against REW's window Leq; tested in `tests/py/test_rew_edge.py` (it recovers a
known edge from synthetic data).

`zwide_replay.mjs` + `zwide_check.py` (E-61d) are the Z wide acceptance against REW (AE: ±0.2 dB median over Leq
windows): the replay runs a session's audio through the shipped LiveCore (Z and Zwide, S, the session's cal and input),
the check forms 30 s window Leqs from both meters' running energy (REW: its cumulative Leq × elapsed time) and also
reports the aligned instantaneous Slow difference. Tested on a synthetic infrasound session in
`tests/py/test_zwide_check.py`. The recordings themselves stay in the git-ignored `tests/live/out/`:

    node tests/live/slm_compare/zwide_replay.mjs tests/live/out/<session> /tmp/<session>.zwide.json
    nix develop ~/hacks/rew-api --command python3 -I tests/live/slm_compare/zwide_check.py tests/live/out/<session>.jsonl /tmp/<session>.zwide.json [report.json]

## Files

| File | Role |
|---|---|
| `index.html`, `rig.js` | the page (mic → einmessen's capture worklet → RigCore; REW poll; shipping) |
| `rigcore.js` | einmessen side, pure: LiveCore + cal, records |
| `rig_server.py` | static files, the REW proxy, the log/audio sinks (127.0.0.1 only) |
| `rew_read.py` | the read-only REW client: a fixed whitelist of GETs, nothing else can be built |
| `reference.py`, `analyze.py` | the independent reference and the report |
| `replay.mjs` | the offline einmessen replay |
| `zwide_replay.mjs`, `zwide_check.py` | the E-61d Z wide check against REW (window Leqs) |

REW is read only while a comparison the owner started is open: nothing at import or server start, only after the
page's Start click, and nothing once the tab is closed (AD RW-1).

Tests: `tests/py/test_slm_rig.py` (offline and self-contained: mocked REW, synthetic session; CI job `slm-rig`).

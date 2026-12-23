# einmessen — Project Lessons Learned

(Filled per Rule 6.)

- L-P01 (2026-12-22, spike): simulate DSP analysis against known truth before the first room test — that caught the missing cyclic prefix and drift correction (otherwise ~5 samples error, 30 dB instead of 65 dB separation).
- L-P02 (2026-12-22, spike): broadband peak/noise figures are misleading for band-limited channels (sub) and with room decay in the window → SNR per frequency from block-to-block variation.
- L-P03 (2026-12-22, worker-engine/AE): the spike's pass-1 drift estimate (single segment, sign known) fails with **two equally loud channels**: the other channels enter coherently. Fix: crosstalk-free Hadamard template (engine-spec v1.4 E-23). Also: parabolic peak interpolation has ~0.1 samples of bias → exact interpolation. Lesson: simulation cases always include "channels with equal level/delay" (degenerate cases), not just distinct ones. The spike only worked because L/R/Sub differed.

- **L-P07 (2026-12-23): take the browser lock atomically.** worker-ui checked the lock (free), then wrote it a few seconds later with a plain `echo … > lock`; the QE had taken it in between, so the overwrite replaced the QE's lock, worker-ui's guarded delete later removed it, and its src edits landed mid-run (the QE's after-matrix had to restart). The QE's own "check, then write" had the same race. Rule (now in CLAUDE.md): create the lock only atomically (`set -C`/noclobber; a failed create means "taken"), delete it only if it carries your name, and make no edits under test while another agent's announced run is in progress.

- **L-P08 (2026-12-23): the orchestrator checks wall-clock time against announced durations.** The QE announced a "~15 min" stop_matrix run at 11:29Z; the orchestrator waited without checking until the owner pointed it out at 16:53Z: the run had died hours earlier (no process, a stale lock, no report). Twice today the owner caught the team waiting for nothing. Rule: when someone announces a run, note its expected end; at 2× the estimate, check (`date -u`, the lock age, `pgrep`), and send one status message. An hourly session cron now does this check.

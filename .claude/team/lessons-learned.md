# einmessen — Project Lessons Learned

(Filled per Rule 6.)

- L-P01 (2026-12-22, spike): simulate DSP analysis against known truth before the first room test — that caught the missing cyclic prefix and drift correction (otherwise ~5 samples error, 30 dB instead of 65 dB separation).
- L-P02 (2026-12-22, spike): broadband peak/noise figures are misleading for band-limited channels (sub) and with room decay in the window → SNR per frequency from block-to-block variation.
- L-P03 (2026-12-22, worker-engine/AE): the spike's pass-1 drift estimate (single segment, sign known) fails with **two equally loud channels**: the other channels enter coherently. Fix: crosstalk-free Hadamard template (engine-spec v1.4 E-23). Also: parabolic peak interpolation has ~0.1 samples of bias → exact interpolation. Lesson: simulation cases always include "channels with equal level/delay" (degenerate cases), not just distinct ones. The spike only worked because L/R/Sub differed.

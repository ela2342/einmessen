# Continuous multi-output estimator: simulation evidence (AE, 2026-12-25, proposal only)

Scripts behind the design note to the owner. Nothing here is product code.

The current method (owner, 2026-12-25): every output plays full-band decorrelated noise at the same time, and the
outputs are separated using the known played signals. The interleaved comb was rejected (no output played full-band) and
its scripts are kept only as the record of that rejected variant.

Current method:
- `hadamard_sliding.py [noise]`: (a) today's periodic pink with the Hadamard sign pattern (3 outputs, M=4, L=65536,
  2-period segments), analysed at a 1024-sample hop: the newest clean one-period window in each of the last M
  segments, an M×N solve per bin. Separation, how often a hop gets a new window, latency; `noise` adds pink room noise
  10 dB below the speakers.
- `ls_deconv.py <iters> <eps> <mode>`: (b) non-repeating pink per output, least squares against the known played
  signals. `all`: exact time-domain LS (preconditioned conjugate gradients) and per-bin frame LS against window length,
  with and without room noise. `conv`: iterations needed, with and without the preconditioner. `slide`: a 10 s window
  sliding by 0.1 s with a warm start. `fdaf`: the cheap continuous alternative (a partitioned frequency-domain adaptive
  filter, as in echo cancellers).
- `shifted.py <sep|noise|dist|drift1|drift2>`: (c) circularly shifted copies of one periodic sequence, compared with (a)
  and (b) in the same sim: separation vs Δ and RT, room noise, where distortion lands, drift (drift1 writes the mic
  signal, `drift_correct.mjs` corrects it with the engine's resampler, drift2 analyses). Results: `comparison.md`.
- `bench2.mjs`: CPU per hop for (a), (b), (c) and the adaptive filter, using the engine's own FFT (src/engine/dsp/fft.js).

Rejected variants (record only):
- `mimo.py <noise_dB>`: random noise per output plus MIMO H1 (Welch, Hann, 65536, 50 %).
- `interleave.py`, `sliding_comb.py`: periodic pink comb on interleaved bins (rejected by the owner).
- `bench.mjs`: the engine rfft at 65536 / 131072 / 262144 points.

Run: numpy via `nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy])' --command python3 -I <script>`; node from `nix shell nixpkgs#nodejs`, run from the worktree root; both through tests/slot.sh.

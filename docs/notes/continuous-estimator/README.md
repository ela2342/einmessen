# Continuous multi-output estimator: simulation evidence (AE, 2026-12-25, proposal only)

Scripts behind the design note to the owner. Nothing here is product code.

- `mimo.py <noise_dB>`: independent random noise per output + MIMO H1 (Welch, Hann, 65536, 50 %). Error/crosstalk vs take length.
- `interleave.py`: periodic pink comb on interleaved bins (bin k → output k mod 3), period-aligned windows, with/without 20 ppm drift.
- `sliding_comb.py`: sliding L-windows at a 1024-sample hop over a fixed comb (exactness per hop, known circular shift as linear phase) and each output's impulse-response time aliasing vs the period L.
- `bench.mjs`: the engine's own rfft (src/engine/dsp/fft.js) per hop at 65536 / 131072 / 262144 points.

Run: numpy via `nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.scipy])' --command python3 -I <script>`; node from `nix shell nixpkgs#nodejs`; both through tests/slot.sh.

# Filter design: method specification (US-003)

Owner: audio-engineer. Status: v1.4, 2026-12-22 (v1.4: live values confirmed, F-44.4 binding, latency/null definitions; v1.3: F-60 resolution, F-45 truncation warning, reference values; v1.1: AD challenge §11, DS-1…DS-4; v1.2: orchestrator ruling on DS-1: live ≤ 10 ms, EA0 = `dj-lowlatency`). Normative for worker-design (D1–D3) and the QE. Reference method:
`../rew-api/design/METHOD.md` + `../rew-api/scripts/design_fir.py` (the "original"). Field names: `docs/architecture.md` v1.0.2 §4.
Decisions: D-002 (cut only), D-003 (variants), D-004 (pre-ringing), D-005 (long filters), D-016 (cal model), D-019 (curves calibrated,
equal trim). Requirements are numbered `F-xx`; MUST/SHOULD/MAY as in `engine-spec.md`.

**Presets (v1.1, D-003):**

| Preset | = | Crossover | Sub HP | AP | preS / fadeInS | Latency |
|---|---|---|---|---|---|---|
| `dj` | EA | zero phase | zero phase | on | 0.5 / 0.05 s | 500 ms |
| `dj-lowlatency` | EA0 (A8 reference) | zero phase | minimum | off | 0.05 / 0.05 s | 50 ms |
| `live` | new, D-003 "short minimum phase" | **minimum** | minimum | off | **0.002 / 0.001 s** | **2 ms + alignment offset (F-34), ≤ 10 ms per filter** |

UI label for `dj-lowlatency`: "DJ low latency (linear-phase crossover, 50 ms)". Only `live` may be labelled "minimum phase".

**Base rule (F-00):** with every extension switched off (presets `dj` = EA, `dj-lowlatency` = EA0, `weighting.bass.enabled = false`), the
pipeline reproduces the original bit-faithfully (A8: delay/polarity identical, L0 ±0.01 dB, filter ≤ 0.01 dB / ≤ 0.1°, taps ≤ 1e-6·max).
Every extension in this document is a no-op in that configuration, including the cut-only trim (EA/EA0: 0 dB).

---

## 1. Inputs and spectra
- **F-01** Input: Measurements with **uncalibrated** ir, `t0S`, `timeRefS` (einmessen: engine-spec E-33; REW import: t0S = startTime,
  timeRefS = 0) and a MicCal. Time axis of ir sample i: t_i = t0S − timeRefS + i/fs (float64).
- **F-02** X(pos, ch) = rfft(ir·w, N = 2^18) · e^(−j2πf·(t0S − timeRefS)) · 10^(−cal(f)/20). w = irWindow (0 before −20 ms, half-cosine
  −20…−10 ms, 1 up to +300 ms, half-cosine down to 0 at +500 ms). **Cal after the window, on the 2^18 grid, exactly once** (as `design_fir.fr`;
  D-016). Cal interpolated linearly in dB over log2 f, held at the edges. `micCal = null` only with `allowUncalibrated`; the result records it.
- **F-03** Every curve in the DesignResult is calibrated, because it comes from X. The display never applies cal to it again (D-019).

## 2. Spatial average and head weighting
- **F-10** Broad average: P_broad(f) = Σ_p a_p·|X(p, ch)|² / Σ_p a_p, with a_p = `weighting.positions` (default 1). Power, never complex (METHOD §4).
- **F-11** Bass cluster (`weighting.bass`, default **off**): P_bass the same with `bass.positions`, default weight 1 each. (v1.1, DS-3)
  Cluster membership is a **user tag per position** (the UX position pattern pre-sets it); the design knows no geometry. Required: ≥ 3 cluster positions including MLP, otherwise error (not a silent fallback).
- **F-12** Blend **in power, before smoothing**: P = α(f)·P_bass + (1 − α(f))·P_broad.
  α = 1 below f_b·2^(−t/2), 0 above f_b·2^(+t/2), raised cosine over log2 f in between; f_b = `belowHz` = 150, t = `transitionOct` = **1.0**
  (106–212 Hz). The same α for every channel (mains and sub), so the summation at the 200 Hz crossover stays consistent.
  Why power and not dB: a dB blend is a geometric mean and pulls position-specific dips into the average.
- **F-13** M = smooth(P) (METHOD §4 variable smoothing). M drives level (F-20), correction (F-21) and the self-derived roll-off model (F-30).
  **Not** the alignment (F-33) or the makeup (F-50).

## 3. Target, level, correction (unchanged from the original; parameters in architecture §4.2)
- **F-20** Target shape S (shelf, tilt); level = 10th percentile of D = M − S per channel over `level.bandsHz`, excluding narrow dips
  (> 3 dB below the running median over ±48 points = 1 octave). L0 = the minimum over channels. T = L0 + S.
- **F-21** C = min(0, T − M) inside `correction.bandsHz`; outside, **held** at the edge value (`outsideBand: 'hold'`); 9-point boxcar with
  edge padding (`boxcarPad: 'edge'`); minimum phase via the real cepstrum. Assert max C ≤ 0 (hard, never trimmed: an error here is a code defect).

## 4. Roll-off, crossover, high-pass, alignment (unchanged)
- **F-30** Roll-off model R: `modelSource 'self'` → from the blended M of the sub (F-13): min(0, M − T) below 38 Hz, faded out to 0 over
  `rolloffFadeHz` = 3 Hz, continued below 27 Hz at 40 dB/oct, floor −60 dB. `'override'` → {f, db} interpolated over log2 f onto FL
  (helper `rolloff_model(…, shelfDb = 5)`, because the original hard-codes shelf 5 for `--rolloff-from`).
  (v1.1, DS-4) `'self'` + bass cluster on → warning `rolloff-self-with-cluster`: the roll-off is a speaker property, and a few close points
  can be distorted by a mode at 31–45 Hz (METHOD §8, new seat). Recommend an override or a saved roll-off profile.
- **F-31** AP = |Rmin|/Rmin, **identical in all channels** (`appliesTo: 'all'`), only with `phaseCorrection.enabled`.
- **F-32** XO: L-R4, |HP| = x⁴/(1+x⁴), |LP| = 1/(1+x⁴); `crossover.phase` = `'zero'` (dj, dj-lowlatency) or **`'minimum'`** (v1.1, live): HP and LP each
  minimum phase via the same cepstrum as Cmin. Checked numerically (2^18, 200 Hz): |HP_min + LP_min| = 1 within 0.0034 dB over 10 Hz–20 kHz, i.e.
  HP and LP are in phase and their sum is an all-pass, as with analog LR4. Sub HP x⁸/(1+x⁸) at 22 Hz, `subHighpass.phase` zero (dj) or minimum (dj-lowlatency, live).
  Test: |HP+LP| = 1 ± 0.01 dB; minimum phase: energy before t = 0 ≤ −100 dB.
- **F-33** Sub delay/polarity scan: 90–400 Hz, 1/24-octave complex smoothing, integer delays −480…+960 samples, polarity +1 first,
  strict `>`; score = mean over **all positions unweighted** × mains (METHOD §7: one position's optimum is another's notch).
- **F-34 (v1.2, live only)** The scan (F-33) runs on the **live** H, i.e. with the minimum-phase crossover and sub HP, so the alignment fits that phase.
  Causal alignment: `alignment.delayRangeMs` = **[−8, +8]**. A negative sub delay k < 0 is **not** applied as an advance of the sub (that would be
  non-causal). Instead +|k| goes to **all mains** (same relative alignment). Latency per filter: mains = preS + max(0, −k), sub = preS + max(0, k)
  → ≤ 2 + 8 = **10 ms** (D-003: < 20 ms, singer). Optimum at a range limit → warning `alignment-at-range-limit` (the acoustic offset is then larger
  than the latency budget; the user must move the sub, or choose another preset). `latencyMs` in the result and export is per filter. For dj and
  dj-lowlatency the **method** doesn't change (pre covers ±|k|, nothing is moved onto the mains). (v1.4) **Reporting is the same for all presets:**
  latencyMs per filter = preS + that filter's positive alignment share (dj sub with k = +39: 500.81 ms); latencyMaxMs = the maximum. The export also
  carries preDelayMs (D-003).
- Why pre 2 ms: minimum-phase filters are causal (pre-t=0 energy of the cepstral HP at 2^18: −309 dB). Pre is only needed so the 1 ms fade-in
  lies before the main peak.

## 5. FIR, windowing, cut-only by construction
- **F-40** H = Cmin·XO·AP (·HP·pol·delay for the sub); IFFT, circular shift by pre = `fir.preS`, window −pre…+postS, raised-cosine fades
  `fadeInS`/`fadeOutS` (as `to_fir`). Constraint: fadeInS ≤ preS (EA0: 50 in 50 ms; live: 1 in 2 ms).
- **F-41 Cut-only by construction (D-002, D-019, AD T-3).** After windowing:
  1. G_ch = max over f ∈ `checks.gainBandHz` = [0, 24000] of 20·log10|DFT(taps_ch)|, evaluated **on the float32-rounded taps**, with an
     exact DFT zero-padded to ≥ 8× the filter length (next power of 2). That's the same evaluation as the QE's D-CUT, so no inter-bin peak is missed.
  2. G = max over all channels of the set. If G > 0: multiply **all** channels of the set by 10^(−(G + 0.01)/20). The relations between channels
     stay unchanged. Record `checks.cutOnlyTrimDb` = −(G + 0.01), otherwise 0.
  3. Re-check as in step 1 on the trimmed float32 taps: `cutOnlyPass` ⇔ every G_ch ≤ 0.0 dB, **no tolerance**. If it fails → export blocked (A9).
  - Why the trim and not a clamp: clamping the spectrum would change the taps uncontrollably (new ripple). Why not fixed headroom: it would
    break A8 for no reason. Why 0.01 dB margin: it covers float32 rounding (~5e-7 dB) and the DFT grid.
- **F-42 Flat-room fallback and plausibility:** a room needing almost no correction (C ≈ 0 over wide bands, i.e. a target-shaped room) is the normal case for a
  trim > 0 (windowing ripple of the linear-phase parts, typically +0.00x dB). Thresholds:
  - trim ≥ −0.5 dB: silent; the value is shown in the result
  - −0.5 > trim ≥ −3 dB: warning `cut-only-trim-large` (unusual; worth looking at the design)
  - trim < −3 dB: error, export blocked. This means a design defect, not a property of the room.
- **F-45 (v1.3)** Truncation warning `fir-truncation-large` if, for any filter, firErrorDb > 0.2 dB or firErrorDeg > 2° (F-43 band). A pre that's too short
  shows up here, not in the trim (measured by worker-design, EA sub: pre 0.1/0.2/0.3 s → 2.41/0.71/0.41 dB error, max gain still < 0; METHOD §9: 300 ms gave 0.4 dB).
- **F-43** Further checks unchanged from the original: FIR error vs ideal over `errorBandHz` [28, 20000] where |H| > `errorFloorDb` −40 dB; truncation energy.
  A10: mains ≤ 0.02 dB / 0.1°, sub ≤ 0.09 dB / 1.3° (EA, pre 500 ms).
- **F-44 (v1.2) live tests (on the rew-api EA data, the same inputs as A8):**
  1. Crossover: |HP_min + LP_min| = 1 ± 0.01 dB over 10 Hz–20 kHz (measured 0.0034 dB); both minimum phase.
  2. Causality: energy at t < −0.5 ms re the design t = 0 ≤ −80 dB per filter (measured −220 / −219 / −175 dB).
  3. Latency: every filter ≤ 10.0 ms, and equal to preS + its alignment share (F-34).
  4. FIR vs ideal (28 Hz–20 kHz, |H| > −40 dB): **binding ≤ 0.05 dB / ≤ 0.5°** (v1.4; measured L 0.008 / 0.05°, R 0.014 / 0.08°, Sub 0.018 / 0.11°).
  5. Cut-only F-41 (trim expected 0).
  6. Summation vs the linear-phase variant (dj-lowlatency, same data): alignment score (mean loss 90–400 Hz over positions × mains)
     live ≥ dj-lowlatency − 0.5 dB, worst pair ≥ worst − 1.0 dB; predictedAverage (1/6 oct) within ±1.0 dB of dj-lowlatency over 35 Hz–12.5 kHz.
     Reason: min-phase LR4 HP and LP are in phase at every frequency (their sum is an all-pass), so summation is as good as with linear phase.
     Only the system phase differs.
  7. Informational (no pass/fail): system group delay at 32–50 Hz and 100–300 Hz vs dj-lowlatency, shown in the result (the price of minimum phase).

## 6. Makeup (metadata only)
- **F-50** makeupDb = −10·log10( Σ_{p, ch ∈ mains} Σ_{f ∈ FL, 500–2000 Hz} Q_num / Σ Q_den ), with Q_num = smooth(|X(p,ch)·Hw_ch|²) and
  Q_den = smooth(|X(p,ch)|²) evaluated on FL (v1.1, DS-2: the same `smooth()` and variable widths as F-13, never point samples of the linear grid). X calibrated (F-02),
  Hw = the **windowed and trimmed** filter that actually plays, positions unweighted, rounded to 0.5 dB, the same for all channels.
  Summing on the FL log grid gives equal weight per log f ("pink-weighted", METHOD §10).
- **F-51** makeupDb is **never** applied in the taps (it's positive gain, D-002). The export lists it under `playbackMustProvide`, together with
  the measurement chain gains and the sub-feed term (the filters assume sub input = L+R; a system that averages (L+R)/2 needs +6.02 dB on the sub).

## 7. Pre-ringing (D-004)
- **F-60** Per filter, broadband, on the final (windowed, trimmed) taps y. t is relative to the design t = 0 (= `preDelaySamples`), not to the peak.
  Envelope e = |analytic signal| from an FFT of y zero-padded to ≥ 2× its length (no wrap at the ends):
  - `preEnergy5msDb` = 10·log10(Σ_{t < −5 ms} y² / Σ y²) (crossover pre-ringing)
  - `preEnergy30msDb` = the same for t < −30 ms (phase-correction pre-ringing)
  - `prePeakDb` = max e(t < −5 ms) / max e, in dB
  - `onsetMs` = earliest t with e ≥ max e · 10^(−40/20) (negative)
  - (v1.4) If there are no taps before −5 ms / −30 ms (live: pre 2 ms), the respective metrics are **null** = "no taps that early" (UI: "none").
  - **Resolution (v1.3):** the discrete Hilbert envelope of a click has a tail of 2/(πk), which stays ≥ −40 dB out to 63 samples, so the onset
    reads −1.31 ms even for a pure delay. Band-limiting before the Hilbert only reduces that to about −0.75 ms (checked), so F-60 stays as defined.
    UI and export show |onsetMs| < 2 ms as "none (< 2 ms)". prePeakDb has a floor of about −51 dB for click-like filters (tail at 5 ms). Both are
    resolution limits, not pre-ringing.
- Why broadband with no band filters: a 1/3-octave filter at 32 Hz smears ±50 ms by itself (its own floor ≈ −7 dB at 30 ms). The sub filter is
  inherently band-limited (LP 200 · HP 22), and on the mains the AP part lies below 41 Hz, where the crossover has already cut them.
- MAY: the same four numbers for the predicted system per position (main + sub, lowpassed at 200 Hz).
- Reference values: what F-60 gives for FIR_EA_* / FIR_EA0_* (the AE checks them after D3). METHOD's "−18 to −19.5 dB" figure came from a different
  evaluation and is **not** a tolerance.

## 8. Prediction and verification curves
- **F-70** Per position and main: Z = X_main·Hw_main + X_sub·Hw_sub (Hw windowed and trimmed). Curve = 1/6-octave power smoothing.
  `predictedAverage` = power mean over positions × mains, **unweighted** (comparable with EA / METHOD §11). With bass weighting on, also
  `predictedAverageWeighted` (blend as F-12), because the target was matched to it. `predictedMinusTarget` from the unweighted average.
  `systemGroupDelayMedianMs` = median over pairs of −dφ/dω after 1/12-octave complex smoothing.

## 9. Tests (complementing test-plan D-*)
- A8 as F-00. D-CUT checks exactly F-41 (full band, float32, ≥ 8× DFT). (v1.3, QE) The "no correction needed" room is a **target-shaped room**
  (minimum-phase IR of the target shape S), not a unit impulse: a flat room still gets C up to −6 dB from the tilt and shelf. Measured by the QE on
  the target-shaped room: max |C| 0.005 dB (mains) / 0.008 dB (sub); preS 0.5 → max gain −7.5e-6 dB, trim 0; **preS 0.1 s with AP → trim ≈ −0.38 dB**
  (silent, above the −0.5 warning threshold), then pass ≤ 0.0. The relation between channels is unchanged (Δ ≤ 1e-12 dB).
  F-42 thresholds are tested with synthetic boosts (+1.5 dB → warning, +4 dB → error), as worker-design does. A shortened pre is tested through F-45, not F-42.
- Head weighting: with bass.positions = positions, the result is identical to off (≤ 1e-12). A cluster with a deliberately different bass
  → M changes only below 212 Hz, with α exactly 0.5 at 150 Hz.
- Makeup: with H ≡ 1, makeupDb = 0; with H ≡ −6 dB, makeupDb = +6.0.
- PreRinging: a pure delay (δ at pre) → preEnergy* below −200 dB, onsetMs = −1.31 ms (Hilbert tail, F-60 resolution), shown as "none".
  A −20 dB click 20 ms before the main one → onsetMs = −20.10 ms.
- Truncation: EA with preS 0.3 s → warning `fir-truncation-large` (sub ≈ 0.41 dB), no trim.

## 10. Reference values (worker-design, 2026-12-22, on the rew-api EA data; regression anchors, not tolerances)
| | EA (dj) | EA0 (dj-lowlatency) |
|---|---|---|
| Sub onsetMs | −157.8 ms (METHOD: "starts about 150 ms early") | −6.4 ms |
| Sub preEnergy30msDb / 5ms / prePeakDb | −13.31 / −4.99 / −5.59 dB | −178.6 dB (30 ms) |
| L / R onsetMs | −1.6 / −1.5 ms (→ "none") | |
| makeupDb | 7.5 dB (raw 7.638) | 7.5 dB |
| cutOnlyTrimDb | 0 | 0 |

Makeup cross-check against METHOD §10: Tops wet −19.5 = chain −27 + **7.5**; Sub wet −11.5 = −25 + **7.5** + 6 (REAPER (L+R)/2). F-50 reproduces the gain that was
chosen by hand and confirmed by listening, exactly.
**live** (v1.4, F-44 all pass): XO sum 0.0034 dB; sub normal polarity, k = −48 (−1.000 ms) → mains latency 3.000 ms, sub 2.000 ms; FIR error
L/R/Sub 0.008/0.014/0.018 dB; trim 0; score −0.489 dB vs dj-lowlatency −0.493 (worst −0.750 for both); predictedAverage Δ ≤ 0.022 dB.
System group delay live vs dj-lowlatency is about +3 ms everywhere (32 Hz 83.2/80.0, 200 Hz 8.8/5.5 ms): 1 ms of mains alignment share plus the
LR4 minimum-phase low-frequency group delay (BW2² at 200 Hz: about 2.25 ms). That's the expected price, and it fits D-003 (latency 3 ms ≪ 20 ms).

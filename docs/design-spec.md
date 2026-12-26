# Filter design: method specification (US-003)

Owner: audio-engineer. Status: v1.40, 2026-12-26 (v1.40: §0a two takes per position, calibration not available → uncalibrated, 'level-unmatched' (worker-design questions); v1.39: §0a warnings never block the design or export (owner): invalid/unverified takes used, uncalibrated, empty bands, alignment and bass weighting skipped with warnings, F-42 trim no export block; v1.38: F-81c two-pass level, open high edge bands; v1.37: F-81c core = 1-oct maximum, open upper edge; F-87a make-up guard; v1.36: F-81c f6_lo for open low edges; v1.35: F-89b level exclusion, noise subtraction after smoothing; v1.34: F-89b correction under low SNR; v1.33: F-30a derived roll-off anchors; v1.32: F-115 re-check thresholds; v1.31: F-81b music-unprotected; v1.30: F-123 few-positions, D-048; v1.29: F-122 corrected; v1.28: §15 unverified takes; v1.27: room noise in the plausibility check; v1.26: verify refused under automation; v1.25: F-114 tweeter-safe plausibility probe; v1.24: F-114 verify safety; v1.23: HP-mask floor −50 dB; v1.22: F-106 (4) HP mask; v1.21: F-105b preview level reject; v1.20: F-106 (1) against the actual mix; v1.19: F-105a whole-program RMS; v1.18: F-106 preview signal shape; v1.17: preview only after the ladder; v1.16: F-105 preview source/fades; v1.15: F-89 stimulus HP in the design; v1.14: F-112 cross-spectrum timing, F-113 verify window; v1.13: §14 US-012; v1.12: F-86a boundary rule; v1.11: F-81 factors 1.0/1.08; v1.10: F-86a metric = band-mean GD; v1.9: F-83a, F-86a; v1.8: F-45 threshold 0.3 dB; v1.7: FL cap 0.96·fs/2, F-92 metric, rate results; v1.6: F-93 tap length limit; v1.5: §11 routing matrix D-034, §12 rates D-035, §13 US-008 preview; v1.4: live values confirmed, F-44.4 binding, latency/null definitions; v1.3: F-60 resolution, F-45 truncation warning, reference values; v1.1: AD challenge §11, DS-1…DS-4; v1.2: orchestrator ruling on DS-1: live ≤ 10 ms, EA0 = `dj-lowlatency`). Normative for worker-design (D1–D3) and the QE. Reference method:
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

## 0a. Warnings never block the design or the export (v1.39, owner decision; overrides every rule below that produces these outcomes)

"while a warning is good, it should never stop me from doing the next steps, like calculating filters." (owner, 2026-12-26). The only design or export
blocks left are D-002 (a filter > 0 dB anywhere after windowing → export blocked, cutOnlyPass false) and genuine data inconsistencies that make a
computation impossible: mixed sample rates, two takes for one position, a verify take as a design input, already-calibrated data, a driver without a
channel, and no usable take at all. Everything else is a warning on the DesignResult (`warnings[]` / `issues[]`, shown on the variant card and in the
export meta):

- **#28, take status:** every take with channels is a design input, whatever its status. Stored takes marked 'invalid' by rules that are now warnings
  (engine-spec §0a) are used, with warning **'invalid-take-used'** naming the position and the stored error codes. Takes without channels can't contribute
  and are skipped, with warning 'invalid-takes-excluded'.
- **F-120/F-121, unverified takes:** included by default. `measurementOverrides[id].useUnverified` is no longer needed. The F-121 warning
  'design-uses-unverified-take' stays.
- **#30, F-02 / D-016 (no mic calibration):** the design runs uncalibrated without asking (allowUncalibrated is no longer required), with warning
  **'uncalibrated'**: "No mic calibration loaded: the curves include the mic's own response." The result records micCal = null as before.
- **#31, F-89 'band-empty-stimulus-hp':**
  - A correction band entirely below the driver's valid band → that driver gets no correction (C = 0), with warning 'band-empty-stimulus-hp'.
  - A level band entirely below → that driver doesn't count toward the common level (as excludeFromTarget), with the same warning.
  - The design never raises for this.
- **#32, F-89 'alignment-band-empty':** that pair gets no automatic alignment (delay 0, polarity +). That is never silent: warning
  **'alignment-skipped'** with the reason. alignment.manual still overrides it.
- **#33, F-11 bass weighting** with fewer than 3 cluster positions including the MLP: it falls back to unweighted for the bass, with warning
  'bass-weighting-skipped'.
- **(v1.40) Two takes at one position:** a position with an 'ok' take uses that take. An invalid take with channels is used only where the position has no
  'ok' take (then the newest of those), and the other takes are listed under 'invalid-takes-excluded'. Two 'ok' takes for one position stay a contract
  error. The UI always passes one active take per position, so this never reaches her.
- **(v1.40) Calibration not available:** a micCalId whose data isn't loaded, or one that doesn't match the loaded calibration, doesn't refuse the design.
  The design runs **uncalibrated**, with warning 'uncalibrated' naming the reason ("the calibration file {id} isn't loaded" / "the loaded calibration
  {id} belongs to another mic"). A wrong mic's curve is never applied.
- **(v1.40) No audible level band in a component** (every driver of a component has its level band below its valid band): the component takes the lowest
  level of the other components, or 0 dB if there is none, with warning **'level-unmatched'** naming the component.
- **#36, F-42 trim < −3 dB:** warning 'cut-only-trim-excessive' only. It no longer sets cutOnlyPass false and no longer blocks the export, because the trimmed
  filter is cut-only. cutOnlyPass = the D-002 checks (maxGainDb and maxGainDbFloat32 ≤ 0) alone.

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
- **F-30** Roll-off model R: `modelSource 'self'` → from the blended M of the sub (F-13): min(0, M − T) below rolloffTopHz (F-30a; owner/A8: 38 Hz), faded out to 0 over
  `rolloffFadeHz` = 3 Hz, continued below 27 Hz at 40 dB/oct, floor −60 dB. `'override'` → {f, db} interpolated over log2 f onto FL
  (helper `rolloff_model(…, shelfDb = 5)`, because the original hard-codes shelf 5 for `--rolloff-from`).
  (v1.1, DS-4) `'self'` + bass cluster on → warning `rolloff-self-with-cluster`: the roll-off is a speaker property, and a few close points
  can be distorted by a mode at 31–45 Hz (METHOD §8, new seat). Recommend an override or a saved roll-off profile.
- **F-30a (v1.33, BUG-079 class) Roll-off anchors are derived, not owner values:** fitLoHz = max(20 Hz, 0.93·f6_lo), rolloffTopHz = 1.36·f6_lo, with f6_lo of the lowest driver of the component (F-81; the same range F-86a validates over). Old seat: f6_lo 29.1 → 27.1 / 39.6 Hz (≈ the owner's 27 / 38). A saved profile or the A8 fixture may set them explicitly (A8: 27 / 38, bit-exact). No driver reaching below 60 Hz (no sub) → roll-off model and AP off.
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
- **F-45 (v1.3)** Truncation warning `fir-truncation-large` if, for any filter, firErrorDb > **0.3 dB** or firErrorDeg > 2° (F-43 band). (v1.8: 0.2 dB was too close to dj-lowlatency on the real data, EA0 mains 0.195 dB / 1.34°,
  the 50 ms pre truncating the zero-phase LR4 and rate-independent; 0.3 dB still flags METHOD's problem case, pre 0.3 s → 0.41 dB.) A pre that's too short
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


## 11. Routing matrix (D-034, v1.5)
Model as in architecture §11.2: inputs → drivers, each driver with band.low (HP) and band.high (LP), routes with gainDb; a driver with several
routes is **shared** (fed with the sum). The owner setup (L, R → Tops-L, Tops-R; L + R → Sub; XO 200, HP 22) is one instance and must reproduce A8.

- **F-80 Crossover per driver:** XO_d = HP(low) · LP(high), L-R magnitudes x^n/(1+x^n), 1/(1+x^n), phase per Xo. Neighbours = two drivers of the same input
  whose high/low meet. Validation per neighbouring pair:
  - phase or order differ → **error** `xo-mismatch` (the sum isn't flat: zero- and minimum-phase L-R aren't in phase)
  - |log2(fc_low,upper / fc_high,lower)| > 1/3 octave → warning `band-gap` (gap) or `band-overlap` (overlap)
  - 0 < |Δ| ≤ 1/3 octave → info `xo-offset` (the sum isn't exactly flat)
  - Recommendation for the data model: a crossover *point* as one shared object referenced by both neighbours, so equality is the default.
- **F-81 Bands per driver** (from its band and its measured −6 dB points f6_lo/f6_hi re its in-band level, spatial average, 1/3 oct):

  | Edge of the driver | Correction band edge | Level band edge |
  |---|---|---|
  | low = crossover to a neighbour | max(0.75·fc, f6_lo) | max(1.25·fc, f6_lo) |
  | low = protective HP (no neighbour below) | max(1.36·fc, 1.0·f6_lo) | max(1.45·fc, 1.08·f6_lo) |
  | low = open | max(20 Hz, 1.0·f6_lo) | 1.08·f6_lo |
  | high = crossover to a neighbour | 1.25·fc | 0.9·fc |
  | high = open (top driver) | 12 kHz | 10 kHz |
- **F-81c (v1.36, worker-design) f6_lo for an OPEN low edge:** don't start the downward search at the preliminary 20 Hz edge. Start at the band's core, the geometric centre of the preliminary band (e.g. √(20·12 000) ≈ 490 Hz), and search downward on M3 (1/3 oct, spatial average) for the first point below level − 6 dB that **stays** below for the next **½ octave** (or down to 20 Hz); f6_lo = that crossing (interpolated). The ½-octave persistence skips room nulls in the passband. Still above level − 6 at 20 Hz → f6_lo = 20 Hz (a genuinely full-range driver). Crossover and protective-HP edges unchanged (search from the preliminary edge). A8 unaffected (explicit bands). Consequence: F-30a's 'reaches below 60 Hz' now uses the true f6_lo, so a full-range top gets 'not applicable' for the AP.
- **F-81c revised (v1.37, black-box sub at −75.5 dB):** the core is the frequency of the **maximum of M smoothed to 1 octave** within the preliminary band (not the geometric centre, which lies in a sub's stop band). From the core, search **downward** for f6_lo and **upward** for f6_hi (open upper edge, same rule): the first point below level − 6 dB that stays below for ½ octave; not found → the preliminary edge. Both open edges use this rule; crossover/HP edges unchanged; A8 unaffected. **(v1.38) Two passes for the reference level:** pass 1 with level = M (1-oct) at the core finds provisional edges; pass 2 with level = median of M3 between them, searching again from the core (REW new/old tops 149/116 Hz, REW sub 30/1061 Hz, sim sub 20/132 Hz). Final bands for an **open high edge**, mirroring the low edge: correction hi = min(12 kHz, 1.0·f6_hi), level hi = min(10 kHz, f6_hi/1.08).
- **F-87a (v1.37) Make-up guard:** a make-up proposal > **+12 dB** is not proposed: warning 'makeup-implausible' ("the levels of the outputs differ too much to propose a make-up gain; check the level-outlier warning or the speaker setup"), export shows "not proposed". Outliers stay a warning with the user's exclude option (F-82), no automatic exclusion.

  Owner check (v1.11, measured by worker-design on M at 1/3 oct): Tops f6_lo 146–149 Hz → 150–12k / 250–10k exactly; Sub f6_lo 29.1 (old seat) / 29.75 Hz (new) →
  correction 29.9 Hz, level 31.9 / 32.1 Hz vs owner 30 / 32 (within 0.2 Hz). v1 had 1.07/1.15·f6_lo on the assumption f6_lo ≈ 28 Hz, which gave 31.2–31.8 / 33.5–34.2 Hz.
  1.0·f6_lo as the correction edge is safe: cut-only never boosts, and C = 0 in the roll-off anyway. A8 uses the explicit owner values.
- **F-81b (v1.31) Music protection check:** a driver's protectionHpHz protects only einmessen's test signals (engine E-03b). If the driver's exported filter passes frequencies below it,
  i.e. band.low is absent or its fc < protectionHpHz, → warning **`music-unprotected`** on the variant card and in the export meta: "{driver}: the filter passes frequencies below its
  protection limit ({f} Hz). Give it a lower edge (crossover or protective high-pass) at least this high in Speakers & routing, or make sure your playback system provides one."
  Owner rig: tops band.low = the 200 Hz crossover ≥ 100 Hz, so no warning.
- **F-82 Level:** one target per **connected component** of the input–driver graph (inputs and drivers connected by routes; a shared driver joins its inputs).
  L0 = min of the per-driver levels lv (F-20) within the component. Owner: {L, R, Tops-L, Tops-R, Sub} is one component → min over 3, as today.
  Warning `level-outlier` if a driver's lv differs from the component median by > 6 dB, with the option to exclude it from the minimum.
- **F-83 Alignment per input:** reference driver r_i = the driver of input i whose band contains 1 kHz (none: the timingRefDriver, else the widest band).
  Going outward along the neighbour chain from r_i, each driver d is aligned to its already-aligned neighbour n: integer delay + polarity scan as in F-33
  on the pair (n, d) in the band [0.45·fc, 2·fc] of their shared crossover; H including route gains; score = mean over positions of the summation loss.
- **F-83a (v1.9) Delay range per pair:** at fc ≥ 500 Hz, ±(4/fc) around the measured arrival difference (tPeak_d − tPeak_n), clipped to `alignment.delayRangeMs`
  (at 2.5 kHz the score has near-equal lobes every 0.4 ms; a wide range jumps to a remote lobe). Below 500 Hz the params range applies (A8 unchanged). Integer samples
  are enough (2.5 kHz at 48k: 18.75° per sample, ±9° ≤ 0.05 dB). Route gains: H_eff = g·X·Hw in scan, prediction and summation; M_d (level, correction) stays the
  driver's own response, so route gains are user intent and are not compensated. `alignment.negativeDelay`: 'advance-sub' (dj presets) | 'delay-mains' (live, F-85).
- **F-84 Shared driver:** one delay/polarity, scored as the mean over positions × **all inputs that feed it** (pair with its neighbour in each input).
  This is today's "sub vs L and R". Report the loss per input.
- **F-85 Causality:** after all delays: offset per component = max(0, −min delay), added to every driver of the component, so all delays are ≥ 0.
  latencyMs per driver = preS + its delay. live: every driver ≤ 10 ms, else warning `alignment-at-range-limit` (D-023). For dj/dj-lowlatency the pre
  covers negative delays, and the method stays as today (A8).
- **F-86 Phase correction (AP):** only if enabled **and** the METHOD §8 validation passes for the lowest driver of the component (GD fit error ≤ 15% over
  f6_lo…1.36·f6_lo; slope = the best of {24…72} − one step). The AP is then identical in **every** driver of the component (keeps the alignment).
  Unknown drivers: off by default. Owner: override model as today.
- **F-86a (v1.9) AP validation details:** measured GD from **X alone** (a speaker property): X referenced to timeRefS, minus the driver's bulk arrival (tPeak_d − timeRefS),
  1/12-oct complex smoothing (as METHOD §11), median over positions, over f6_lo…1.36·f6_lo. Model GD from minphase(R) per slope ∈ {24, 32, …, 72}.
  **Metric (v1.10): relative error of the band-mean GD**, e = |mean(GD_model) − mean(GD_meas)| / mean(GD_meas), not the mean of point-wise errors: room modes make the
  point-wise GD ragged (±50%), while the band mean (= phase drop across the band) is the speaker property. Pass if the best e ≤ **10 %** (METHOD: "within about 10 %").
  Slope used: candidates = slopes with e ≤ e_best + 1 percentage point; take the **lowest** candidate, then one step lower (−8 dB/oct, minimum 24). That follows METHOD's
  principle that residual GD is less harmful than over-correction. **Boundary rule (v1.12):** if the best slope is at the edge of the candidate range (24 or 72),
  the validation **fails** (`ap-validation-failed`, reason `slope-at-range-limit`): the minimum may lie outside the model family, i.e. the model doesn't fit.
  Measured (worker-design): old seat e_best 0.7 % (56) → used 48, pass; new seat over its own range 29.8–40.5 Hz: best 24 (4.2 %), at the boundary → fails
  (matches METHOD §8: the 40–45 Hz mode distorts 31–38 Hz); old seat over 30–38 Hz: 48/56 near-equal → 40 = METHOD's choice. Fail → AP off + warning `ap-validation-failed`. modelSource 'override': no validation (owner/A8).
- **F-87 Makeup:** per component, over the reference drivers r_i of its inputs. Band = [500, 2000] Hz, narrowed to [max(500, 2·fc_low,r), min(2000, fc_high,r/2)]
  if r's crossovers cut into it (at least 1 octave, else `makeup-band-too-narrow` and makeup = null). Owner: unchanged (7.5 dB).
- **F-88 Export summing statement (meta, generic):** "Driver X must be fed with Σ_i (input_i · 10^(gainDb_i/20)), **summed** before its filter. If your system
  averages over n inputs instead of summing, add +20·log10(n) dB on that driver. No further delay, polarity or EQ on any driver path (delay and polarity
  are in the taps). The same plugin-delay compensation applies to every driver. Gains relative to the measurement chain: chain gain per driver during
  measurement = …; makeup = … (positive, not in the taps)." Plus the full routing matrix.
- **F-89 (v1.15) Stimulus protection HP (engine E-03b) in the design:** per driver f_valid = max over the used measurements of stimulusHpHz/1.5 (none → no restriction;
  owner/A8 unchanged). Correction and level band lower edges := max(edge, f_valid) → warning `band-clipped-stimulus-hp`; lo ≥ hi → error `band-empty-stimulus-hp`.
  f6_lo is searched only down to f_valid. Alignment band clipped at f_valid: 1/2–1 octave left → warning `alignment-band-narrow`; < 1/2 octave → **error**
  `alignment-band-empty` (never a silent delay 0 / polarity +1), unless `alignment.manual[pair] = {delaySamples, polarity}` is set (then warning `alignment-manual`).
  Any pair with SNR_β(1/12 oct) < 20 dB in > 25 % of its alignment band → warning `alignment-low-snr`. With the mandatory f_HP = XO/2, f_valid = XO/3 < 0.45·XO,
  so nothing is clipped; clipping only happens with a user protection HP above XO/2. A self roll-off model on a driver with a stimulus HP → none (AP off unless override).
  Display: result.validFromHz per driver, greyed out below it; predict/compareVerify exclude points below it (reason `stimulus-hp`).
- **F-89b (v1.34, worker-design) Correction under low SNR** (engine takes only; REW imports carry no σ² → skipped, A8/F-00 unaffected):
  1. **Bias-free power in F-10:** for engine takes use Ŝ = max(|H̄|² − N̄, 10^(−60/10)·|H̄|²) per bin (E-35, N̄ = σ²/B) instead of |H̄|²; noise otherwise inflates the level by 10·log10(1 + 1/SNR) (+0.4 dB at 10 dB, +3 dB at 0 dB) and the cut-only correction would cut noise.
  2. **Hold where it can't hear:** per driver, SNR_β(1/3 oct) on FL, median over the used positions; where < **10 dB**, C → 0 dB (no cut), with a raised-cosine transition over 1/3 oct, applied to C before Cmin (F-21/F-22 order; checks unchanged). Cut-only makes holding safe: not cutting never boosts.
  4. **(v1.35) Unheard points don't set the level:** points with SNR_β < 10 dB are excluded from the F-20 level percentile like dips (else a floored band pulls L0 and every driver's cut down). **Order (v1.35):** subtract the noise **after** smoothing, in the power domain: M = smooth(P) − smooth(N̄_P), floored at **0.1·smooth(P)** (−10 dB, matching the hold), with P and N̄_P the position-weighted powers (F-10) and N̄ mapped to X as N̄(f) interpolated from the IR bin grid × Σw²/L × |cal|²; per-bin subtraction with a 10^−6 floor leaves holes that bias the smoothed M near held ranges. Held ranges reported as info **'correction-held-low-snr'** ("{driver}: no correction in {bands} …"); SNR_β < 0 dB is worded "the signal doesn't rise above the room noise in parts of it".
  3. **Warning 'correction-low-snr'** if SNR_β < **20 dB** over > **25 %** of the correction band (by log-f width): "The measurement of {driver} is noisy in {bands} (signal only {x} dB above the room noise there), so the correction is held flat where it's below 10 dB and may follow noise between 10 and 20 dB. Measure with more blocks, or louder or in a quieter moment." Bands named; info note for the held ranges.
- **Fit with the §11.2 model:** it fits. Additions: (1) the crossover point as a shared object (F-80); (2) `routes[].gainDb` must enter the prediction,
  alignment and level (H_eff = g·X·Hw); (3) a driver's measurement is used for every input that feeds it (one measurement per position, not per input).
  Main-to-main alignment between different inputs (e.g. L vs R delay) stays out of scope.

## 12. Rates (D-035, v1.5)
- **F-90** Design at fs ∈ {44.1, 48, 96} kHz; never resample taps. All time parameters are seconds → round(t·fs) (irWindow, fir pre/post/fades, alignment
  range in ms → integer samples at fs). N: 2^18 at 44.1/48 kHz (0.168/0.183 Hz), **2^19 at 96 kHz** (0.183 Hz). FL grid: 10 Hz … min(fmaxHz = 23 kHz, **0.96**·fs/2) (v1.7: 48 kHz → 23 kHz unchanged, so A8 keeps the original grid; 44.1 kHz → 21.17 kHz; 96 kHz → 23 kHz),
  96 ppo. Frequency-domain parameters (octaves, Hz, boxcar on FL) are rate-independent. Filter length = (pre + post)·fs (96 kHz dj: 115 200 taps).
- **F-93 (v1.6) Tap length limit:** pre + post ≤ **2.0 s** at every rate = 88 200 / 96 000 / 192 000 taps at 44.1/48/96 kHz. DesignParams validation and the
  engine's PV-9 re-validation (finite values, length, exact DFT ≥ 8× zero-padded ≤ 0.0 dB) use the same limit. The longest preset (dj) is 1.2 s; 2.0 s leaves
  room for pre up to about 1 s. D-005 (long filters fine) is respected; raising the limit is an owner/AE decision.
- **F-91** Above 20 kHz (96 kHz: up to 48 kHz) the correction is held (cut-only, held from 12 kHz anyway), and the XO/HP follow their formulas.
  Cut-only check over 0…fs/2 at the rate (F-41).
- **F-92** A8 stays at 48 kHz. Per-rate check (S/D tests): the same sim room (analytic H(f) sampled at each rate) designed at 44.1/96 vs 48 kHz → 1/6-oct filter
  magnitude ≤ 0.1 dB over 28 Hz–19 kHz (v1.7 metric: DTFT of the taps on a fine grid ≈ 0.01 Hz, only where the filter > −40 dB, so different rfft box edges don't
  count as an error),
  alignment delay equal within ±1 sample of the coarser rate (in ms) and polarity identical, L0 ±0.05 dB, FIR error per F-43/F-44 at every rate.
  Mixing rates within a session is refused.
  Results (worker-design, v1.7): 44.1 vs 48: Δ magnitude 0.023 dB, Δ delay ≤ 3.8 µs, ΔL0 0.009 dB; 96 vs 48: 0.000 dB, Δ delay ≤ 10.4 µs (live); FIR error at every
  rate ≤ 0.015 dB (dj), ≤ 0.146 dB (dj-lowlatency mains), ≤ 0.007 dB (live); trim 0 everywhere.

## 13. US-008 convolution preview (v1.5, method side)
- **F-100 ConvolverNode:** acceptable. Conditions: mono IR buffer at the context rate (Chrome refuses any other), `disableNormalization: true`; mono input
  (the routed sum in a GainNode with channelCount 1, explicit, discrete).
  **Verification (blocking, per rate 44.1/48/96):** OfflineAudioContext render of 10 s of multi-noise through the complete graph vs an exact float64 convolution:
  error RMS ≤ **−90 dB** re output RMS and max error ≤ −80 dB re output peak (Chrome convolves in float32; −100 dB would be the float32 floor and too
  tight); **lag exactly 0 samples** per driver (cross-correlation); include drivers of very different lengths (2 400 vs 57 600 / 115 200 taps), so different
  partition schedules can't produce a relative offset. If it fails → AudioWorklet fallback (architecture §12.1).
- **F-101 Filtered pink under D-007:** yes, it is within D-007, **if** the condition is formulated on the **source** and not on the output: the per-frequency level at
  every driver must not exceed what the approved measurement stimulus produces. Rule:
  - source = the E-03 generator, a distinct seed per input (uncorrelated)
  - per-input level ≤ −35 − 10·log10(n_max) dBFS RMS, n_max = the largest number of inputs feeding one driver (owner: n_max = 2 → −38 dBFS)
  - cutOnlyPass of the design is a precondition
  Then every driver at every frequency is ≤ the stimulus level it saw during measurement. Why not "−35 at the output": a band-limited output (sub
  22–200 Hz) at −35 dBFS RMS would put its whole power into 3 octaves, 5 dB more per band than during measurement.
- **F-102 Output-level watchdog in the gate** (per channel): trips at RMS (1 s window) > cap + 0.5 dB, **or** RMS (300 ms) > cap + 3 dB (band-limited noise
  fluctuates over 300 ms; sub ±2 dB), **or** peak > cap + 18 dB (crest 14 + margin; at −35: −17 dBFS), **or** peak ≥ −6 dBFS. With F-101 it never trips in
  normal operation (the output is ≤ the source); it's the guard against a wrong graph. The acoustic watchdog (engine-spec E-14b) runs as well.
- **F-103 Device input (getUserMedia) as a source:** not in v1. Reasons: programme ≠ pink (D-007), feedback risk, the multichannel limits of getUserMedia on
  macOS (often 2 channels unless the device is aggregated and channelCount is set), and the need for raw input. File sources: offline render only (no output)
  under the strict profile.
- **F-105 (v1.16) Preview source and fades:** source.kind only `pink` (uncorrelated periodic pink per input, distinct seeds, no Hadamard; 'multinoise' refused).
  Fades: the source is faded in and out (50 ms raised cosine) before the convolution; render length = duration + longest filter; the governor's fixed master fades
  at the buffer edges. Duration 1–30 s. Watchdog (c): expected from the rendered RMS per output (+10 dB also covers the spectral-shape difference to the ladder,
  up to ≈ 5 dB for a low-passed sub). **A preview needs a valid ladder handle for every playing output** (v1.17; continuous output like the level check, E-14b; without one → 'preview-needs-ladder').
- **F-105b (v1.21) Preview level:** a requested source level above min(cap, −35 − 10·log10 n_max) is **rejected** (SafetyError `level-above-cap`, the allowed maximum in the
  message), never clamped (E-11). The UI offers the allowed maximum as the upper limit of the control.
- **F-105a (v1.19, AD PV-12) Whole-program RMS:** each input's source excerpt is scaled as engine E-03.7a (RMS between the fades = its declared level exactly);
  the governor additionally checks, per output, RMS over the whole program between the fades ≤ cap + **0.1 dB** (not 0.01: with shared drivers the sum of uncorrelated
  inputs has a finite-length cross term, ±0.03 dB for 2 inputs through flat taps). It never fires in normal operation.
- **F-106 (v1.18) Signal shape of the rendered preview, per output** (governor render check, refusal `preview-signal-shape`):
  (1) spectral domination: 1/3-oct band **energy** of the output ≤ that of the **actual routed input mix** Σ g·x_i of this render (recorded inside the branded render) + 0.5 dB,
  every band 20 Hz–20 kHz; one FFT over the whole signal (≥ input length + filter length − 1, so per bin exactly |H| ≤ 1). (v1.20, worker-engine: the analytic power sum of the
  pink levels would false-alarm in narrow LF bands through the cross terms of uncorrelated inputs); (2) ≥ 3 adjacent 1/3-oct bands within 20 dB of the strongest (≥ 1 octave: a super-tweeter
  10–20 kHz passes, a 1/3-oct band-pass doesn't); (3) crest ≥ 10 dB, no upper bound for filtered outputs (peak ≤ cap + 18 dB and < −6 dBFS cover that).
  (4) (v1.23, AD RT-1) per output with minHp (mid/high): band energy ≤ Σ_bins |mix|²·max(|LR4_HP(minHp)|², 10^(−50/10)) + 0.5 dB for every 1/3-oct band below 2·minHp
  ('preview-hp-mask'). The **−50 dB floor** re the mix accepts real FIR stopband floors (windowed FIRs: ≈ −55…−60 dB; at a −35 dBFS source that's ≤ −85 dBFS in the deep bass, harmless
  for a tweeter), and still refuses full-band output or an HP one octave too low (at minHp/2: −6 dB vs a mask of −24.6 dB);
  the governor doesn't rely on the design's own crossover.
- **F-104 Latency and alignment:** relative timing comes only from the taps (pre-delay + extraDelaySamples, as exported); F-100 proves the ConvolverNode adds
  0 samples. Shown latency per driver = filter latency (F-85) + ctx.baseLatency + ctx.outputLatency (what you hear). Under CPU load Chrome may compute later
  partitions late → glitches in real time only; this doesn't affect correctness, but the UI shows a note with long filters at 96 kHz.

## 14. Predict at position and Verify comparison (US-012, v1.13)
- **F-110** Prediction at position P: X_d as in F-02 (same take, irWindow, N, cal after the window, t0S − timeRefS); Hw_d = exact DFT of the **exported float32** taps
  (pre-delay, polarity and extra delay included); Z_i = Σ_d g·X_d·Hw_d per input. Curves calibrated, 1/6 oct (design-compatible) and 1/3 oct (comparison).
  Without a design take at P: predictedAverage, with the note "No design measurement at this position: compared with the predicted average over all positions.
  Deviations below about 300 Hz are expected, because room modes depend on position." Measurements of kind 'verify' are never design inputs or predict takes.
- **F-111 compareVerify (Python, one implementation):** per input, 1/3-oct deviation D = verify − predicted, level-aligned on the median over 500 Hz–2 kHz, inside the
  union of the drivers' correction ranges. Guide |D| ≤ 1.5 dB over 35 Hz–12.5 kHz. Excluded bands (with reason): the design's level.dipsHz of the feeding drivers;
  position nulls (predicted Z_i > 10 dB below its 1-oct running median, ±1/12 oct); verify SNR_β(1/3 oct) < 20 dB.
- **F-112 (v1.14) Timing and polarity from the summed per-input response.** v1.13 (band-mean GD of the sum over [0.45, 2]·fc) was **unusable**
  (worker-design, synthetic verify from real EA IRs: jumps at summation nulls, inverted sign, an inverted sub not detected).
  Now, on the **cross-spectrum** C = H_i·conj(Z_i) (the room cancels, since Z contains the same X), 1/12-oct complex smoothing:
  - Timing: weighted least-squares phase slope of C (weights |H||Z|) in the **low driver's half** [0.3, 0.75]·fc, minus the slope in the high side's band
    (sub/main pair: 1–4 kHz; in general [1.33, 3.3]·fc). Result = the relative timing error of the low driver: **≤ ±0.25 ms**, valid only if the mic is at P.
  - Polarity: sign of Re Σ C over [0.45, 1]·fc (ρ normalised; |ρ| < 0.3 → `polarity-inconclusive`).
  - Measured: sub +1/+0.2/−1 ms → 0.95/0.19/−0.95 ms; clean 0.002 ms; inverted sub → ρ = −0.96. The magnitude comparison F-111 is the second line
    (fails from ≈ 0.5 ms and for an inverted sub).
- **F-113 (v1.14) Window for verify measurements:** start = −max(0.6 s, preS + 0.1 s) with a 50 ms fade-in, otherwise as the design window (so the dj
  pre-ringing isn't cut off, METHOD §11). Clean verify at P3 (EA): deviation 0.02 dB.
- **F-114 (v1.24) Verify safety:** a verify run has its own level ladder on the verify plan (design ladders never cover it; a change of variant or of the "filters loaded" state →
  stale). The stimulus stays full-band (no driver HP: the system's crossovers protect, and an HP would make LF verification impossible). Start is blocked if a feed output is
  a topology driver output with a required stimulus HP. **Filters-loaded plausibility** at the first ladder step (−50 dBFS, 2 s): the mic's 1/3-oct spectrum vs the predicted Z_i
  (level-aligned 500 Hz–2 kHz); ≥ 3 adjacent bands in 50 Hz–10 kHz > 6 dB off → stop before the next step, continuing only after the user reconfirms "filters loaded".
  Default: one input per run; L+R together optional (comb-filter note).
  (v1.25, QE #2) **Never above the first ladder step (−50 dBFS) before plausibility has passed**, for every verify input. For inputs whose topology routes include a 'high'
  driver, the plausibility step uses a **tweeter-safe probe**: pink with the stimulus HP at the highest confirmed protection limit among that input's 'high' drivers (E-03b
  shape), evaluated from 1.5·HP to 10 kHz (≥ 3 adjacent 1/3-oct bands > 6 dB → implausible). A missing crossover/correction shows up there as a summation or level deviation.
  Only after it passes does the full-band ladder start (at −50). A full-band verify stimulus with a driver HP is **not** used (the woofer/sub LF couldn't be verified).
  Inputs that feed **only** mid/high drivers: the whole verify run uses the input's highest required stimulus HP. Residual risk (documented): a missing tweeter HP whose
  absence doesn't change the response above 1.5·HP can't be detected acoustically; the checklist box covers it.
  (v1.27) **Room noise in the plausibility check:** ambient 2 s before step 1 (the same NoiseEstimator and cal as the step). Band 'inconclusive' if mic_step − ambient < 10 dB:
  counts neither way, excluded from the alignment median, breaks adjacency. Minimum evaluable: full band ≥ 8 of 24 bands, of which ≥ 3 in 500 Hz–2 kHz; probe ≥ 60 % of
  its bands. Otherwise 'verify-inconclusive': no automatic louder step; supervised, the user may repeat at the next ladder step (−45, −40 dBFS) after reconfirming, with the
  check re-run at each step; still inconclusive at −40 → stop. Never a pass without enough evaluable bands.
  (v1.26, AD VS-1, D-039.4) **Under the automation profile every live verify run is refused** ('verify-supervised-only'); sim allowed. (Later, VS-2, supervised mode only:
  an additional probe HP/4…HP at −50 dBFS, referenced to the HF probe's alignment offset; > +3 dB over the prediction in ≥ 2 adjacent 1/3-oct bands within [HP/2, HP] →
  stop 'tweeter-hp-missing?'. A stop/warning only, never a pass; it doesn't replace the checkbox. **Design note, parked: not implemented. It needs a band-limited stimulus,
  i.e. a governor shape-check exception (E-12a); decided when the supervised mode exists.**)

## 15. Unverified takes (D-047, v1.28)
- **F-120** Measurements with analysis.verification = 'unverified' (engine-spec E-26c) are **excluded** from designs by default (spatial average, alignment, roll-off, predict takes).
  Inclusion only per take explicitly: `params.measurementOverrides[measurementId].useUnverified = true`. The DesignResult records it in `usedUnverified: [{measurementId,
  positionId, reasons}]`, so the decision is traceable. REW imports and other measurements without a verification field count as verified (A8 unaffected).
- **F-121** If usedUnverified is non-empty: design issue **`design-uses-unverified-take`** (severity warning), shown on the variant card and in the export meta (`issues[]`). Text:
  "This design uses {n} take(s) whose clock-slip check was inconclusive ({positions}). A hidden sample slip would distort the separation, mainly above 1 kHz. Re-measure these
  positions for a verified result."
- **F-122 (v1.29)** If the default exclusion leaves **no** usable position for a driver → error `no-usable-take`, hint "{k} unverified takes were excluded". Otherwise the number of
  excluded takes is shown as a note on the variant card ("{k} unverified takes excluded").
- **F-123 (v1.30, D-048) Number of positions per driver** (after exclusions, warning only, never an error): < 3 → warning `few-positions`: "With fewer than 3 positions the
  correction follows position-specific interference (comb filtering, a single room mode) that doesn't hold for the listening area."; 3–4 → info `positions-recommended`:
  "5–7 positions recommended". One position stays allowed (e.g. a deliberate single-seat design), but visibly. Rationale: METHOD §4/§12; the spatial power average is the main
  protection against comb filtering, and cut-only only prevents filling dips, not cutting position-specific peaks.
- **F-115 (v1.32) Quick re-check: when to redesign** (Compare view, new vs previous MLP take, level-aligned on the median 500 Hz–2 kHz): redesign if, within the correction range,
  below 300 Hz > 3 dB in ≥ 2 adjacent 1/6-oct bands, or 300 Hz–10 kHz > 1.5 dB in any 1/3-oct band, or the relative arrival sub vs main changed by > 0.25 ms. A pure level shift
  (take-level-diff > 1 dB, shape unchanged) is no reason to redesign: check the chain gain. Only the MLP is re-checked, so "the filters very likely still fit" is the honest wording.

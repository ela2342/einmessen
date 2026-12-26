# Continuous multi-output measurement: (a), (b), (c) compared (AE, 2026-12-26, simulation evidence)

The owner's concept: every output plays full-band noise at the same time, and the outputs are separated using the known
played signals, updating continuously. Three ways to do that, measured in one simulation (`shifted.py`, plus
`hadamard_sliding.py`, `ls_deconv.py` and `bench2.mjs` in this folder).

- **(a) Today's signal, analysed with a sliding window.** Periodic pink per output, polarity flipped from period to
  period in a Hadamard pattern (M=4, period L=65536 = 1.37 s, segments of 2 periods).
- **(b) Non-repeating noise per output.** Least squares against the known played signals over a sliding 10 s window,
  32768 taps per output.
- **(c) Shifted copies of one periodic sequence.** Output k plays x[n − k·Δ]. One L-long window, deconvolved, contains
  every output's impulse response side by side, each in its own Δ-long slot. This needs L ≥ outputs × Δ.

**Sim setup:**
- 3 outputs at 48 kHz.
- Rooms with reverb times (RT) of 0.5 and 0.8 s, impulse responses 3 × RT long.
- "Room noise": pink, 10 dB below the three speakers together.
- Every estimate and the truth are compared in the same reference band, a 20 Hz 2nd-order high-pass and a 20 kHz
  4th-order low-pass.
- Errors are in dB relative to the speaker's own response, bands 40–200 / 200–2k / 2k–16k Hz, worst speaker or worst
  pair.

## Separation (no room noise)

"Own error" is how far a speaker's estimate is from its true response. "Crosstalk" is another speaker's sound in that
estimate.

| Method | RT 0.5 s: own / crosstalk | RT 0.8 s: own / crosstalk |
|---|---|---|
| (c) L=1.37 s, Δ=0.30 s | −36 / −36 | −22 / −22 |
| (c) L=1.37 s, Δ=0.46 s | −54 / −54 | −34 / −34 |
| (c) L=2.73 s, Δ=0.60 s | −70 / −72 | −45 / −45 |
| (c) L=2.73 s, Δ=0.91 s | −75 / −75 | −67 / −68 |
| (c) L=5.46 s, Δ=1.82 s | −75 / −75 | −72 / −72 |
| (a) Hadamard, L=1.37 s | −72 / −180 | −69 / −112 |
| (b) exact LS, 10 s, 32768 taps | −81 / −92 | −50 / −61 |

**(c) follows one rule:** leakage ≈ −60 · Δ / RT dB, that is, the energy of the reverb tail that is still left after
Δ. The tail of one output's response runs into the next output's slot. The sim matches the rule to within 2 dB.

The same rule limits (b) through its modelled response length: RT 0.8 with 0.68 s of taps gives −51 dB. (a) separates
exactly at any RT, because its guard is a whole period.

A speaker's distance delay also has to fit inside its slot. 17 m = 50 ms.

## Room noise, about 10 s of listening, RT 0.5 s

| Method | Error |
|---|---|
| (a) 4 segments (5.5 s of data in 10.9 s) | −11 / −11 / −11 |
| (b) 10 s window | −13 / −15 / −15 |
| (c) L=1.37 s, 7 periods averaged | −17 / −18 / −18 |
| (c) L=2.73 s, 3 periods averaged | −14 / −14 / −14 |
| (c) any L, a single window | −9 / −10 / −10 |

For the same listening time, no method separates noise better than the others. Averaging gains 3 dB per doubling.

## Update rate, reaction time, CPU

CPU is measured with the engine's own FFT in node 24. One hop of 1024 samples is 21.3 ms.

| Method | New result | Reaction time | CPU |
|---|---|---|---|
| (a) | Every hop, but only during the clean 0.77 s of each 2.73 s segment (26 % of hops); holds for about 2 s in between | about 10.9 s | 2.9 ms per hop, 14 % |
| (b) | Every 0.5 s | 10 s; the first solve takes 3.7 s | 213 ms per update, 43 % at 0.5 s |
| (c) | Every hop, evenly | one period L (2.73 s at L=131072) | 3.2 / 7.1 / 16.1 ms per hop at L = 65536 / 131072 / 262144 (15 / 33 / 75 % at a 1024 hop; 4 / 8 / 19 % at a 4096 hop) |

## Drift

The mic runs on its own USB clock. (c) at L=131072, RT 0.5, no room noise:

| Case | Error |
|---|---|
| No drift | −75 / −76 / −74 |
| 20 ppm, uncorrected | −20 / −2 / +4 |
| 20 ppm, uncorrected, delay re-aligned | −36 / −18 / −1 |
| 20 ppm, engine resampler (`resampleDrift`, E-27), ε known | −81 / −80 / −74 |
| 100 ppm, engine resampler, ε known | −85 / −85 / −80 |
| 20 ppm, ε read from the recording (20.10 ppm) and corrected | −65 / −47 / −29 |
| same, constant 0.02-sample residual delay re-aligned | −78 / −64 / −46 |

**How ε was read:** the lag of output 0's peak in two windows 2 periods (5.5 s) apart, with sub-sample interpolation.
It came out at 20.10 ppm (true 20) and 99.88 ppm (true 100).

**What the uncorrected error is:** the smear across one window. The response also slides by ε × the elapsed time.

**Drift correction is required** and works with the engine's existing resampler. The remaining error comes from the
0.1 ppm drift-estimate error over this short 5.5 s baseline. Tracking the lag continuously over a longer time (E-23)
shrinks it.

## Harmonic distortion: where it lands

One speaker distorts (2nd and 3rd order, about −40 and −28 dB re the signal). Its distortion products appear in:

| Method | 2nd order: its own / the others' | 3rd order: its own / the others' |
|---|---|---|
| (a) | rejected entirely (lands in the unused all-plus Hadamard row) / none | −30 / none |
| (b) | −51 / −52 (spread like noise into everyone) | −30 / −51…−39 |
| (c) | −45…−40 / −46…−39 (spread like noise over the whole period, so into every slot) | −30 / −45…−33 |

The −30 in its own estimate is mostly the correlated part of the 3rd order, a real level change (compression).

In (c) and (b), one speaker's distortion raises the other speakers' noise floor by that much. In (a) it doesn't.

## Recommendation: (c)

- **Separation:** as good as the room's tail after Δ allows. With Δ = 0.91 s it's −67 dB at RT 0.8 and −75 dB at
  RT 0.5.
- **Updates:** a fresh, evenly spaced result on every hop.
- **Reaction time:** 2.7 s.
- **CPU:** a third of (b)'s or less, and much less at a coarser hop.
- **It keeps today's machinery:** a periodic signal, so the period-to-period noise and coherence estimate still works,
  plus the existing drift resampler and lag tracking.

**Settings:** Δ ≥ 0.9 s, L = the next power of two ≥ outputs × Δ. That gives 131072 for up to 3 outputs and 262144 for
4–5. For very reverberant rooms (RT ≥ 1.2 s) the next L up keeps the leakage below about −45 dB.

**Its costs:**
- One speaker's distortion and any non-repeating disturbance spread into every slot as a noise floor.
- Δ must cover each speaker's distance delay plus its tail.

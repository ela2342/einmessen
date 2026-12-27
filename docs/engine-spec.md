# Measurement engine: method specification (US-001)

Owner: audio-engineer. Status: v1.142, 2026-12-27 (v1.142: E-104 slips in the stored take as built: places and steps measured on the take, local step, piecewise resampling, two known limits; v1.141: E-109 (5) CPU bound ≤ 80 % of one core for the live worker at hop 1024, keep-up rule (skip to the newest window, never queue); v1.140: §14 runs next to the Hadamard path, plan.method 'hadamard' | 'cont' (absent = 'hadamard', architecture §3.3a); Hadamard removed only after the continuous path has worked live, with the owner's yes; v1.139: §14 E-104 lag/slip outcomes are notes only, no 'unverified' (hotfix-slip, §0a); v1.138: §0a #4 verify-implausible / -inconclusive stay stops (they prove the tweeter HP is loaded, F-114); the position watch's checks-stalled is gone, the ladder's stays; v1.137: §0a warnings never block (owner): chain-too-quiet, position-much-louder, position-check-missing, chain-changed-since-ladder, input-clipping, drift errors and arrival-spread become warnings; v1.136: §14 continuous measurement, shifted copies of one sequence, replaces the Hadamard blocks for measurements (owner decision on the measured comparison); v1.135: ladder stops deleted except ladder-loud/-peak/-no-signal (owner); v1.134: the identity check ('unexpected-speaker') deleted, owner; v1.133 withdrawn; v1.132: SB-1 'sub-unverified' deadline at −40; v1.131: acceptance per the built behaviour; open item for a wrong driver on a described sub; v1.130: detection-limit bound for the mirror case and SB-1; v1.129: per-block lag validity for the lag spread; v1.128: E-61d source of the Z-wide 2 Hz; v1.127: two Z variants, IEC default + REW-compatible wide (owner), BUG-106; v1.126: energy early stop gated by the confirm rule, BUG-120; v1.125: black-box checks in noisy rooms: detection-limit bound, longer M window; v1.124: E-61d leading hypothesis (Z definition < 10 Hz); v1.123: E-61b slope tolerance ±10 % within IEC; live match wording; v1.122: REW cross-check removed (owner), calibrator only; v1.121: AGain ≠ 18 → no shift (Sens Factor includes the gain), display only; v1.120: E-80 S_nom derivation with sources; v1.119: E-61c readout ≥ 5 Hz / G hop, E-61d Z band open; v1.118: E-61b IEC time weighting, BUG-103; v1.117: 'unsupported-gain' only for an unreadable AGain; v1.116: no AGain → assume 18 dB as REW; v1.115: owner decision — live TF auto-stop and Extend click deleted, ladder 30 min limit deleted; v1.114: checks-stalled consolidated with AD §112; v1.113: E-93 recheck after the S_nom fix; v1.112: check-loop liveness, fail closed; v1.111: BS-1 SPL-derived (b) bound; v1.110: E-80 gain rule; v1.109: E-80 S_nom −26.99 per REW; v1.108: narrow-search watches; v1.107: E-97 scope main only; v1.106: live delay validity by median, first arrival, two-device drift; v1.105: E-61a latency and sensitivity check; v1.104: E-96 implementation parameters; v1.103: E-61a cal-shaped SPL meter and per-band SPL; v1.102: E-17a replayed-quantum de-dup; v1.101: REW cross-check in LAeq; v1.100: E-97 without the −40 hold in v1; v1.99: E-26b band with stimulus HP; v1.98: E-97 HF-only check for black-box outputs; v1.97: programme-reference live TF requirements; v1.96: E-96 live quality indicator; v1.95: position stop latched, PS-1 ramp check; v1.94: coherent position stop, chain-changed-since-ladder, drift band with HP; v1.93: AD JS-1/PC-1; mic-vs-mic on two input devices; v1.92: chain-gain check ladder-only at the MLP; v1.91: E-94 joint step + multi-position, E-95 SPL target + mic-vs-mic; v1.90: unconditional 15 dB tightening + relative mode until hiss measured; mic-headroom stop; v1.89: fallback tightening below 28 dB(A) until hiss is measured; v1.88: MP-2 fallback 15 dB; v1.87: MP-2 fallback 10 dB, R9 unit data, BR-4 before rejection, rehearsal bursts in real level; v1.86: E-93 revised to AD §84; v1.85: E-93 loudness stop, mic plausibility, block-wise robustness; v1.84: −25 dBFS ≈ 89–91 dB SPL per E-80 (wording); v1.83: E-92 R items deferred, AD R-1…R-4; v1.82: E-92 noisy-room audit of all acoustic rules, D-062; v1.81: emergence allowance per window; v1.80: sub Z thresholds 16.5; v1.79: band-relative Z thresholds, sub 4 s, (c) waiver at +30, onset by Z; v1.78: Z-based confirmation, m only for low-margin; v1.77: E-70e AD EE-1…EE-4; v1.76: low-margin wording, einmessen-side remedy first; v1.75: silent start is the normal case; v1.74: E-70e ladder below the room noise, D-060; v1.73: chain-gain per-channel tracking, ReaEQ bound; v1.72: SG-8 diagonal routing, V_FS +18 dBu, chain-gain range; v1.71: SAFE-2 aligned to architecture §3.1 frozen (constant only, null = refused); v1.70: chain-gain formula; v1.69: SG-3 resolved, above −35 only; v1.68: SAFE-2 gain = reference constant only, GO cross-check, SG-5 binding; v1.67: pulled GO as source, SG-3 operator scope pending the AD; v1.66: SAFE-2 SG-1…SG-4 accepted, sources by run kind; v1.65: SAFE-2 estimate sources, refusal not clamp; v1.64: SAFE-2 floor rule at arm() with an estimated chain gain; v1.63: SAFE-2 input ranges and refusals, BUG-069; v1.62: ladder validity wording aligned with v1.56 raise-only trims; v1.61: preamble bound per policy channel count, total ≤ 180 s; v1.60: no unlock path (D-058), cap −20 in §0/E-11; v1.59: derived preamble bound; v1.58: HOLD-1 early-stop hold; v1.57: E-70c check windows, chain-gain measure; v1.56: handle valid for quieter trims; v1.55: E-70d ladder gap; v1.54: run levels from the confirmed levels; v1.53: SAFE-2 per-driver limit formula; v1.52: E-90 ladder early stop, level-above-confirmed; v1.51: E-70c implementation parameters; v1.50: owner tops protection HP 100 Hz; v1.49: protection-unconfirmed for any way; v1.48: owner-rig thermal check, any confirmed protection HP, per-driver guard; v1.47: E90-1 per-program gate peak, E90-2 cross-references; v1.46: E-90 cap −20 dBFS, D-056; v1.45: E-70c result fields; v1.44: E-70c EC-1…EC-3; v1.43: E-70c quiet chain, sudden onset, noisy room; v1.42: E-80 mic gain rule; v1.41: E-80 precisions; v1.40: RA-7 floor on the sum; v1.39: E-70b preview lead-in, implementation details; v1.38: E-70b no-signal abort, scope, oracle; v1.37: E-80 dB SPL from the cal file, OI-1 resolved provisionally; v1.36: strictRamp default ON, D-050 amendment 2; v1.35: E-70a channel sum, handle, Extend, gain stages; v1.34: E-70 gradual level increase, D-050; v1.33: E-26b consistency gating; v1.32: E-26d slip location; v1.31: E-26c verification status, D-047; v1.30: E-25 behaviour, E-26 no verdict when unreliable; v1.29: E-25 known limit; v1.28: E-25 correlation-based validity; v1.27: E-19 matched-filter arrival; v1.26: E-03b exact boundary; v1.25: E-03b engine enforcement; v1.24: E-51 recovery bound; v1.23: E-51 slip test against the older fit; v1.22: E-51 known limit (superseded); v1.21: §12b programme-input analysis; v1.20: E-51 frame resampling, E-52a formulas, E-54b; v1.19: E-54a live TF details; v1.18: −50 dBFS before the ladder; v1.17: ladder max age, ambient floor; v1.16: E-14b mic-silent; v1.15: E-14b expected-level formula, ladder validity; v1.14: §12 live TF E-50…E-57; v1.13: E-03b stimulus protection high-pass; v1.12: E-44 interim pass without resampling; v1.11: §11 E-44 interim results; v1.10: E-03.7a excerpt scaling; v1.9: rates 44.1/48/96 kHz §0.1, E-14b acoustic watchdog; v1.8: E-12a signal-shape checks; v1.7: B = 1 iteration at high drift; v1.6: B = 1 pass 1 via segment IR peaks; v1.5: drift pass 1 at block level, E-26b identical-segment check; v1.4: worker-engine findings: E-23 template, E-28 refinement, peak interpolation, E-21c margin, E-38 factor; v1.3: A0 level ladder, E-26 known limitation; v1.1: aligned with D-011/D-014/D-015 and the architect consultation; v1.2: AD challenge §4 and the row-product ruling; changes marked v1.1/v1.2). Audience: worker-engine (implements), quality-engineer (derives tests),
architect (data contract). Sources: `../rew-api/design/METHOD.md` (the reference), `spike/index.html`, `spike/README.md`,
`spike/sim_t4.js`, D-002, D-006, D-007.

Requirements are numbered `E-xx`. **MUST** = required for US-001, **SHOULD** = expected, deviations need AE consent,
**MAY** = optional. This document specifies *what is computed and why*. Module layout and data formats belong to the
architect. Where this spec departs from D-006 or the US-001 acceptance criteria, it is marked **[Δ D-006]** and listed in §11.

---

## 0a. Warnings never block (v1.137, owner decision; overrides every rule below that produces these outcomes)

"while a warning is good, it should never stop me from doing the next steps, like calculating filters." (owner, 2026-12-26, after the team lead's audit of
main 468bab5). Each item below was a team addition. Each becomes a warning or info: it is shown, recorded on the take and never stops sound, refuses a
take or blocks a later step. **No replacement rules.**

**What stays a stop (safety on sound):** ladder-loud / ladder-peak / ladder-no-signal, the engine caps (E-90, SAFE-2), the ladder's 0.6 dB/s ramp, the
E-14b watchdog (including input overload), the gate, checks-stalled of the ladder loop, STOP, 'ladder-stale' (device, session, rate or policy changed),
'level-above-confirmed', the ladder requirement before a measurement (D-018), and (v1.138) the verify ladder's 'verify-implausible' and
'verify-inconclusive'. Those two guard sound: on a verify input that feeds a tweeter (design-spec F-114), the HP probe's plausibility check is the proof
that the designed filter, with the tweeter's protective high-pass, is actually loaded before the full-band ramp plays (QE test verify-qe:165). The D-056 (b) chain-check attestation is unchanged for now; it is a
question to the owner.

- **#3, E-70 confirmation (v1.78):** a ladder whose top level doesn't meet the confirm gate (Z ≥ Z_confirm and a coherent slope verdict) no longer fails
  with 'chain-too-quiet'.
  - The output gets **confirmedDbfs = the top level the ramp reached**, with `confirmed: true`.
  - It gets info **'low-confidence'**, carrying the gate's reason text (confirmGate / confirmGateCode stay as data).
  - The measurement may then run at ≤ that level, as for any confirmed output.
  - The EC-3 referenceInvalidated entry is not written.
- **#4, verify ladder:** [withdrawn v1.138] it stays a stop, see the list above.
- **#13/#14, E-94 position check:**
  - The 'position-much-louder' stop is **deleted**, in the ramp and in the first window. A deviation > +10 dB is info 'position-louder' with its deltaDb,
    like > +6 dB.
  - The position watch has no trip path any more, so 'position-watch-failed' and the watch's own 'checks-stalled' trip are deleted too. The ladder
    loop's checks-stalled is a separate check and stays a stop.
  - Sound that is genuinely too loud is stopped by the E-14b watchdog, unchanged.
- **#15, 'position-check-missing'** (AD §106 WS-A/B): stays a warning. It no longer sets the take 'unverified'.
- **#16, 'chain-changed-since-ladder'** (v1.94): an output louder at the mic than the ladder predicted keeps the take's status 'ok'.
  - It is recorded as warning **'chain-louder-than-ladder'** with the per-output deltaDb, next to the existing 'chain-quieter-than-ladder'.
  - The text stays: "…the chain changed since the level check; run the level check again if that wasn't intended".
- **#18, E-18 input clipping:** peak ≥ 0.99 FS keeps the take's status 'ok', with warning **'input-clipping'** and the peak in dBFS. The result is computed
  as usual, and she decides whether to keep it. Input overload during sound is still the E-14b watchdog's stop.
- **#21, E-23/E-25 drift:**
  - 'drift-not-determinable' and 'no-valid-drift-channel' are no longer errors. They become warning **'drift-uncertain'**.
  - The analysis uses the best available estimate: the median ε over the channels with any valid lag, else ε from the B = 1 per-segment peaks without
    the ρ gate, else ε = 0. This supersedes "never assume ε = 0".
  - Magnitudes above 10 kHz are flagged `hf-preliminary` (as E-44).
- **#24, E-21 arrival spread** > 0.5 s: becomes warning 'arrival-spread'. The analysis proceeds, and E-21 (a)/(b) give their usual warnings per channel.
- **E-26 clock slip:** handled separately (worker-engine), and in §14 it is repaired as info.
- **What still makes a take 'invalid':** only a result with nothing to compute. That is an aborted run (never analysed, E-14), 'no-signal' (no arrival on
  any channel) and, for 'hadamard' takes, the recording-length / latency-window impossibilities of E-21 (c). An 'invalid' take can still be kept (UI); it just
  has no curves.
- **#8, ux-spec §5.6 "speakers differ by more than 20 dB at the mic"** (my AE ruling, withdrawn): it doesn't block a start. The quieter speaker plays at
  its trim limit with less SNR, shown in its result, as a note.

## 0. Notation and fixed parameters

| Symbol | Meaning | Default | Range |
|---|---|---|---|
| fs | sample rate (AudioContext and mic) | the device rate (D-035) | 44100, 48000 or 96000 Hz; anything else → refuse (E-02, v1.9) |
| L | period length | per rate, table §0.1 | fixed per rate |
| C | number of channels measured simultaneously | 1–3 | 1–7 (§1.3) |
| M | Hadamard order = segments per block | 4 for C ≤ 3, 8 for 4 ≤ C ≤ 7 | power of 2, M ≥ C+1 |
| B | number of blocks | 3 | 2–10 (B = 1 only for quick checks, §5.6) |
| S | segments in total | M·B | |
| f_lo, f_hi | stimulus band | 16 Hz, 21 kHz | |
| valid band | band where H is reported as valid | 20 Hz–20 kHz | |
| level_c | per-channel level | −35 dBFS RMS (D-007) | ≤ CAP |
| CAP | hard level cap | **−20 dBFS RMS**, strict policy (D-056; was −35 under D-011/D-014); the strict policy is the only deployable one, there is no unlock path (D-058) | never configurable from the UI, a URL or tests |
| T_fade | start/stop fade | 50 ms, linear | |
| T_stop | emergency-stop ramp | 50 ms, linear | ≤ 50 ms |
| T_preroll | silent recording before the stimulus | 1.5 s (≥ L samples) | |
| B=1 noise | noise estimate without block variance | spare Hadamard row ≠ 0 if one exists, else pre-roll ambient (E-39) | v1.1 |
| T_sfx | cyclic suffix after the last segment | 0.1 s | ≥ T_fade + 10 ms |
| T_pre | IR pre-window (time before the earliest arrival) | 0.2 s | 0.05–0.7 s. Use 0.6 s when measuring *through* a phase-corrected FIR (500 ms pre-ringing) |
| T_postroll | recording after the stimulus ends | max(1.5 s, latency from the Setup level check + 0.5 s) (v1.2) | the last analysed window ends at 2LS + D_shift |

### 0.1 Per-rate constants (v1.9, D-035)
All times in this spec are **seconds** and are converted with round(t·fs); delays and shifts are integer samples at fs.

| fs | L | period | Δf | k_lo / k_hi (16 Hz / 21 kHz) | block M = 4 | resampler (E-27) |
|---|---|---|---|---|---|---|
| 44 100 | 65 536 | 1.486 s | 0.6729 Hz | 24 / 31 207 | 11.89 s | **Kaiser half-width 32, β = 10** |
| 48 000 | 65 536 | 1.365 s | 0.7324 Hz | 22 / 28 672 | 10.92 s | Kaiser half-width 16, β = 8 |
| 96 000 | 131 072 | 1.365 s | 0.7324 Hz | 22 / 28 672 | 10.92 s | Kaiser half-width 16, β = 8 |

- Why a different kernel at 44.1 kHz: 20 kHz is 0.907 × Nyquist there. Kaiser 16/β 8 gives −0.39 dB and −27 dB time-varying error at 20 kHz (computed);
  Kaiser 32/β 10 gives −0.002 dB / −74 dB at 20 kHz (21 kHz lies in the IR taper and doesn't matter). At 96 kHz, 20 kHz is 0.42 × Nyquist: ≤ −93 dB.
  The QE's reference simulator (Kaiser 64/β 12) must be re-verified at 44.1 kHz (≤ −100 dB at 20 kHz).
- The stimulus band (16 Hz–21 kHz) and the valid band (20 Hz–20 kHz) are the same at every rate; at 96 kHz nothing is excited above 21 kHz.
- Crest bounds (E-03.6, E-12a) are the same; at 96 kHz (131 072 samples) more seeds exceed 14 dB and are skipped by the seed rule.
- The window budget (E-20) is L/fs: 1.486 s at 44.1 kHz, 1.365 s otherwise.
- The live acceptance (§9) and A8 stay at 48 kHz (the reference data). Simulation S17 covers the other rates.

Index convention: recording index r = 0 is the AudioContext frame f0 at which the first stimulus sample is played.
Pre-roll samples have r < 0. All times are on the **output (AudioContext) clock** after drift correction.

**Level convention (MUST, E-01):** `dBFS RMS = 20·log10(RMS of the sample values)`, full scale = ±1.0. This is the spike's
convention and the one the owner's −35 dBFS approval refers to. (AES17 reads 3.01 dB higher for the same signal, so a
reader who assumes AES17 overestimates the level. That's the safe direction.) Every level in the UI, logs and
metadata uses this convention and says so in a tooltip.

---

## 1. Stimulus

**(v1.140)** There are two measurement methods, chosen per take by `plan.method` (architecture §3.3a): **'hadamard'** (the block method in §1.2, §1.3, §2.3, §3.1, §4.1, §5.1, §5.5 and §11b; an absent method means 'hadamard') and **'cont'** (§14: one sequence (E-03), played by every output as a shifted copy). Both stay working. The Hadamard path is removed only after the continuous path has worked live for the owner, and only with her yes.

### 1.1 Periodic pink noise per channel
- **E-03 (MUST)** Generation per channel c, deterministic:
  1. PRNG = mulberry32(seed_c) (as in the spike). Default seed_c = 4242 + 17·c. Seeds go into the metadata.
  2. For bins k = k_lo … k_hi **in ascending order**, draw one uniform u per bin and set phase φ_k = 2π·u.
     k_lo = ceil(f_lo/Δf) = 22, k_hi = floor(f_hi/Δf) = 28672. All other bins (including DC and Nyquist) are exactly 0.
  3. |X_k| = f_k^(−1/2) (power ∝ 1/f, i.e. pink: equal power per octave). Hermitian symmetry, real IFFT, float64.
  4. Normalise the time signal to RMS = 1 exactly (float64).
  5. **E-04 (SHOULD)** Rotate circularly so that sample 0 is the zero crossing with the smallest |x[0]| + |x[0] − x[L−1]|.
     The sign flips between segments then cause no step (no click). The rotation index goes into the metadata. It changes
     only the phase of X, which the analysis uses as computed in step 8.
  6. Crest factor (peak/RMS) ≤ 14 dB, otherwise seed_c ← seed_c + 1 and repeat (deterministic; it happens in about 4% of seeds).
  7. Scale by g_c = 10^(level_c/20) and convert to **Float32**. That's what the buffer holds.
  7a. **(v1.10, BUG-007)** Programs shorter than L (identify burst): the excerpt x[0:n] is scaled so that its RMS **between the fades** equals the declared
     level exactly (g' computed in float64 inside the generator; the governor regenerates it identically; check ≤ declared + 0.01 dB). An unscaled 1 s
     excerpt deviates from the period RMS by ≈ ±0.1 dB depending on the seed.
  8. **E-05 (MUST)** The analysis reference is X_c = FFT_L (float64) **of the Float32 period actually written** (including g_c and
     the rotation), not the ideal spectrum. Then H = Y/X_c is exact even after the float32 rounding (about −150 dB, but this way
     it never comes up).
- **E-03b (MUST, v1.13, driver protection; new stimulusVersion 2, architecture A-6)** Stimulus protection high-pass per output, applied **in the spectrum** of the
  periodic sequence (|X_k| ← |X_k|·|HP(f_k)|, LR4 magnitude x⁴/(1+x⁴), zero phase). The sequence stays exactly periodic, and X_c stays known exactly (H = Y/X_c),
  so provenance (SP-2) still holds.
  - **Mandatory** if the driver's kind ∈ {mid, high} or its lower crossover ≥ 500 Hz: f_HP,stim = max(user protection HP, XO_low/2). Drivers of kind 'high'
    without a lower edge are refused as outputs.
  - Optional otherwise (sub, woofer, full-range). The owner setup: none, so A8 and the spike stay unchanged.
  - **No renormalisation:** the declared level is that of the unfiltered pink; the actual RMS is lower (D-037: gain ≤ unity). E-12 checks RMS ≤ declared.
  - Valid band of that driver: f ≥ f_HP,stim/1.5 (stimulus ≥ −15 dB). The design's crossover band [0.45, 2]·XO and correction band from 0.75·XO lie above it
    (at 0.45·XO the stimulus is ≈ −8 dB: lower SNR, no bias).
  - E-12a (2) compares the octave bands with the **expected shaped profile** (pink × |HP|²), ±0.5 dB of the median ratio; octaves whose expected power is > 60 dB below the
    strongest octave are checked one-sided instead (measured ≤ strongest − 55 dB), so a missing HP is caught. Crest bounds unchanged, evaluated on the filtered (played)
    signal; the seed rule applies to it. Excerpts (E-03.7a): g' from the **unfiltered** excerpt, applied to the filtered one (declared = the unfiltered pink level).
  - Applies to Identify, level check, ladder and measurement alike.
  - **(v1.48) Any driver with a confirmed protectionHpHz** (whatever its way, including 'full'/'woofer' mains) gets a stimulus HP ≥ that value. Owner rig (v1.50): the tops (Markaudio
    CHN-50P, Xmax 3.5 mm, mugge's minimum HPF 80 Hz; owner: "they only really make sense above 200 Hz", XO 200 Hz) carry a confirmed **protectionHpHz = 100 Hz** (= XO/2, the
    RT-1 rule; 80 Hz is only the excursion floor). Stimulus at 50 Hz −24.6 dB, at 25 Hz −48 dB. Effect on the design: valid from 67 Hz; the alignment band 90–400 Hz stays fully valid
    (stimulus −8 dB at 90 Hz, lower SNR, no bias); correction from 150 Hz (−1.6 dB) unaffected; A8 (REW data) unaffected. Not higher (e.g. 150 Hz): that would clip the alignment band
    to 100–400 Hz and cost about 12 dB of SNR in the lower half of the crossover region, exactly where sub and tops are aligned.
    (v1.49) A driver of any way with a protectionHpHz that is **not confirmed** → arming refused with **'protection-unconfirmed'** (like 'tweeter-unconfirmed' for 'high'
    drivers without any protection value). An entered limit is a safety statement; it must be confirmed before anything plays.
  - **Enforced by the engine (v1.25, AD RT-1):** governor.arm(topology) computes minHp per output; check() refuses any program with HP < minHp **exactly** (v1.26; minHp − 1e-9 is refused; the UI rounds displayed and written HP values **up** to 0.1 Hz, so it never produces a value below)
    ('stimulus-hp-required'), outputs outside the topology, and 'high' drivers without an explicitly **confirmed** protectionHpHz ('tweeter-unconfirmed'; a prefilled XO/2
    doesn't count until confirmed). A topology change → re-arm, ladders stale. The ladder runs with each channel's HP; the run's HP must equal the ladder's.
- **E-06 (MUST) Reproducibility:** identical (seed, L, fs, f_lo, f_hi, level, rotation) → bit-identical Float32 buffer in Node and Chrome.
- Why different seeds per channel, although Hadamard alone separates exactly: (a) in pass 1 (drift) the other
  channels then act as uncorrelated noise rather than as a copy, and (b) the acoustic sum in the room is incoherent
  (power sum, +4.8 dB for 3 channels) instead of a coherent comb pattern with local level peaks.
- Why 16 Hz–21 kHz instead of 20 Hz–20 kHz **[Δ D-006: spike 20–20k]**: the IR needs a taper at the band edges (§4.3). Putting
  it in 16–20 Hz and 20–21 kHz keeps 20 Hz–20 kHz completely untapered (the sub roll-off model in METHOD §8 uses 27–38 Hz,
  HP22 needs 20 Hz+). Energy in 16–20 Hz is 3% of the total (−15 dB). At −35 dBFS that's about −50 dBFS into the sub, which is harmless.

### 1.2 Hadamard sign pattern and segments **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]**
- **E-07 (MUST)** Sylvester matrix: H_M[i][j] = (−1)^popcount(i AND j). Channel c gets row r_c from the table below (**row 0 stays unused**
  **[Δ D-006: spike gave channel 1 row 0]**). (v1.2) M = 4: rows {1, 2, 3}. M = 8 (4 channels): rows **{1, 2, 4, 7}**, so every pairwise product
  (1⊕2 = 3, 1⊕4 = 5, 1⊕7 = 6, 2⊕4 = 6, 2⊕7 = 5, 4⊕7 = 3) lands on an unused row at no extra cost. Triple products land on used rows
  (unavoidable for 4 rows in M = 8) and are negligible (3-way nonlinearity). For 5–7 channels: rows 1…C.
  Sign of channel c in segment s: σ_cs = H_M[s mod M][r_c].
- Why row 0 stays unused: even-order distortion of each speaker (x²·σ² = x², sign always +) lands entirely in the
  all-ones row 0. If a channel had row 0, it would collect the 2nd harmonic of *all* channels, e.g. the sub's distortion at
  60–500 Hz in the low end of a main speaker. Odd orders (x³ keeps the sign) stay in the speaker's own channel, as with any
  noise method. Leftover row 0 = diagnostic (E-38).
- **E-08 (MUST)** Segment s = 2 periods: σ_cs·x_c, played twice. Only the **second** period is analysed (cyclic prefix).
- **Larger matrix:** C channels need M = smallest power of 2 ≥ C+1: 1–3 → 4, 4–7 → 8, 8–15 → 16. A block lasts M·2L/fs
  (M = 4: 10.92 s, M = 8: 21.85 s). The SNR per channel for the same total time is the **same** as if the channel were
  measured on its own (each channel plays the whole time at full level, and the separation is exact), so simultaneous
  measurement doesn't cost SNR. It saves a factor of C in time. (MAY later: Paley Hadamard matrices of order 12, 20 for non-powers of 2.)
- **[Δ D-006 / US-001 AC "4 segments"]** 4 channels therefore need M = 8 (8 segments per block), not 4.
- (v1.2) Intermodulation via row products (row 1 ⊙ row 2 = row 3): x_L·x_R would land in the sub's estimate, but only through a nonlinearity
  that **both** signals pass. Each speaker and amp sees only its own channel; air is linear at these levels (≈ −120 dB). The only shared path
  is mic + preamp + ADC: UMIK-1 at about 80 dB SPL is ≈ 50 dB below its 1% THD point, so IM2 ≈ −90 dB re signal, below the room noise.
  M = 8 for 3 channels would double the time (65 s) or halve B for nothing → **rows {1, 2, 3} on M = 4 stay**.
  Precondition (already a measurement rule): one output per speaker, no digital summing of measured channels into another speaker's feed.
  If the chain did sum (e.g. sub fed from L+R), the linear crosstalk would be the far bigger error anyway.

### 1.3 Timeline, duration, fades **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]**
```
r:   −T_preroll … 0 | seg 0: [prefix|analysis] seg 1 … seg S−1 | suffix | postroll (recording only)
gain:      0        | ramp 0→1 in the first T_fade of seg 0's prefix  …  1  …  ramp 1→0 in the last T_fade of the suffix
```
- **E-09 (MUST)** The cyclic suffix continues segment S−1 (same sign, same sequence) for T_sfx. The fade-out lies **inside the suffix**,
  the fade-in **inside the prefix of segment 0**. Why: every analysed window must see a steady-state periodic excitation.
  The spike faded out in the last analysed window. With a delay shift (§2.3) the fade would land in the analysis
  window and falsify the last segment.
  Proof that T_sfx ≥ T_fade is enough: the fade-out reaches the mic at ≥ 2LS + T_sfx − T_fade + D_min; the last analysed window ends at 2LS + D_shift,
  and D_shift ≤ D_min by construction.
- **E-10 (MUST)** Fades are on a master GainNode (0 → 1 → 0, `setValueAtTime` + `linearRampToValueAtTime`), the per-channel level g_c
  is in the buffer. The source stop is **scheduled when it starts** (`src.stop(t_end + 0.01)`), so playback ends even if JS hangs.
- Duration (C ≤ 3, B = 3): stimulus 12·2.731 = 32.77 s + suffix 0.1 s; with pre-roll and post-roll 35.9 s of recording.
  In general: T_play = S·2L/fs + T_sfx, T_rec = T_preroll + T_play + T_postroll.

### 1.4 Safety (MUST, D-007)
- **E-11 (v1.1; v1.60)** CAP comes from the SafetyPolicy: strict −20 dBFS RMS (D-056), the only deployable policy, no unlock (D-058). A request above CAP is **rejected**
  (SafetyError, no sound), not clamped, so a wrong level is visible. The actual level goes into the metadata.
- **E-12** Check before `start()`, on the finished buffer: per selected channel RMS (one period, without fades) ≤ level_c + 0.01 dB and
  ≤ CAP + 0.01 dB; peak ≤ −12 dBFS; **every non-selected channel exactly 0.0**. If any check fails → refuse, no sound.
- **E-12a (MUST, v1.8, AD SP-8) Signal-shape checks** in the governor, after the provenance check, on the stimulus period of each channel:
  (1) stimulus band fixed at [16, 21000] Hz for stimulusVersion 1 (not a plan parameter); bins outside k_lo…k_hi ≤ −120 dB re the in-band power;
  (2) octave-band power (centres 31.5 Hz…16 kHz) **per octave of coverage** (band power / log2(f_hi/f_lo) of the part inside [16, 21000]; the 16 kHz
      octave covers only 0.89 octave), every band within ±0.5 dB of the median (seed 4242 float32: within ±0.05 dB; [997, 1200] fails by > 20 dB);
  (1) and (2) are computed by the governor with **its own FFT** of one period of the **regenerated** buffer (a steady period: segment 0, analysed
  half, samples L…2L, no fades), never from the X returned by the generator, so the check doesn't check itself (AD). Programs shorter than L
  (identify burst): check the regenerated parent period the same way, and the provenance check proves the buffer is an excerpt of it;
  (3) crest factor ≥ 10.5 dB and ≤ 14.0 dB (E-03.6). Simulated over 3000 seeds of the E-03 generator: min 11.47, 0.1st percentile 11.63, median 12.77 dB.
  (2) is the real discriminator: crest alone doesn't separate narrow-band noise (also ≈ 12 dB) from pink; it only catches sines and deterministic signals.
- **E-13** Only pink noise as described in §1.1 (the multi-noise stimulus with sign flips counts as pink noise, D-007). There is no
  other signal source in the engine.
- **E-14 Emergency stop** (STOP button, Esc, `visibilitychange`→hidden, `pagehide`, AudioContext `statechange`≠running,
  mic track `ended`, a capture gap (E-17), any exception in the measurement flow): `cancelScheduledValues(now)`, `setValueAtTime(current value, now)`,
  `linearRampToValueAtTime(0, now + T_stop)`, `src.stop(now + T_stop + 0.01)`. (v1.2) Independently of the main thread, the dead-man gate
  (D-014, architecture §3.1: heartbeat every 50 ms, mute after 200 ms without one) does the same on the audio thread. Capture ends, the measurement is marked **aborted** and is
  **not analysed** (no partial results).
- **E-14b (MUST, v1.9, acoustic watchdog, AD DS32-3)** On the audio thread, the capture worklet sends mic RMS and peak per render quantum to the gate
  worklet. The gate trips (50 ms fade to 0, stays muted, stopAll, measurement invalid) when any of these holds:
  (a) mic sample peak ≥ −6 dBFS;
  (b) mic RMS over a sliding 300 ms window > −25 dBFS (absolute; UMIK-1 ≈ 89–91 dB SPL per E-80 (v1.84; was ≈ 87); the same limit as A0);
  (c) mic RMS (300 ms) > expected + 10 dB. Expected = the A0 ladder result for the active channels and level, power-summed over the playing channels
      (+ ambient), converted to the run's level. During the ladder itself: the previous step's measured RMS + 5 dB.
      Without a ladder result in this session, (c) uses the A0 step rule only, and the run can't start before the ladder has run;
  (d) the mic delivers no quantum for > 200 ms during playback (`mic-lost`), **or** mic RMS < −120 dBFS over 200 ms (`mic-silent`: exact zeros, or a dead analog input
      on a 24-bit interface; the UMIK's self-noise floor is ≈ −90 dBFS, so there's no false-alarm risk) (sensor lost, fail-safe; v1.16).
  (v1.15) Expected for (c): expected = 10·log10(P_amb + Σ_c P_c·10^((L_run,c − L_step,c)/10)), with P_c the **broadband** mic power (ambient-subtracted) of channel c at its
  highest successful A0 step L_step,c, and L_run,c = plan level + trim. The ladder plays each channel with exactly the run's stimulus shape (E-03b). Ladder results are valid
  only for the current AudioContext/device/routing/policy/trim state (v1.115, owner: no time limit; the former 30 min expiry is deleted); any change or a reload → run the ladder again (v1.17; v1.62: a trim or level change that only **lowers** a channel keeps it valid, E-90 v1.56).
  **Before a valid ladder result** for a channel (v1.18): every output on it (including Identify) is limited to −50 dBFS RMS (= the first ladder step), with (a)/(b)/(d)
  only, and only for short programs (Identify, ≤ 2 s); every continuous program (level check, US-008 preview) needs a valid ladder result for every playing channel. After the ladder: up to the cap, with (c) per channel (P_c scaled to the program level).
  Acoustic-input plausibility: the ladder is refused if the ambient broadband RMS over the pre-roll is < −110 dBFS ("input isn't acoustic: digital loopback or dead input?";
  a real mic in a very quiet room is ≈ −90…−95 dBFS). Implementation: engine runLevelLadder, every step through the governor.
  The watchdog is armed before the first output sample (ambient from the pre-roll) and is active in every playback, including previews (US-008).
- **E-15** The recorder (§2.1) has no audio path to the destination (`numberOfOutputs: 0`). If Chrome won't process the node like that, use a
  constant gain-0 sink that no code path ever changes, and a test confirms it.
- Note for the operator (UI): 3 uncorrelated channels at −35 dBFS each sum acoustically to about +4.8 dB at the mic. If the chain sums digitally
  (e.g. sub track fed from L+R), the electrical level per output rises accordingly.

---

## 2. Capture and alignment

### 2.1 AudioWorklet
- **E-16 (MUST)** Mic via `getUserMedia({echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:1})`,
  same AudioContext as playback. Verify `getSettings()`: EC/NS/AGC must be `false`, otherwise refuse (v1.9: no sampleRate constraint; the mic's native
  rate, e.g. UMIK-1 48 kHz, may differ from the context rate, Chrome resamples, and the drift correction handles the remainder; the reported rate goes into the metadata). If the mic's rate ≠ the context rate: warning `mic-resampled`. The browser's resampler response then sits
  inside H, uncorrected by the cal, typically near 20 kHz; recommend running the device at the mic's rate. Use channel 0
  (the UMIK reports 2 channels).
- **E-17 (MUST)** The worklet sends chunks with **the frame index of their first sample** (`currentFrame` of the render quantum). It MAY collect several
  quanta (e.g. 4096 frames) per message. The main thread checks contiguity: any gap or overlap → abort (E-14), never fill with zeros.
- **E-17a (v1.102, live S1 hotfix, worker-engine)** Replayed quanta: an overlap of **whole 128-frame quanta (≤ 8)** whose samples are **bit-identical** to samples already received is a browser replay and is dropped (no data lost or invented); count recorded in the capture metadata (`replayedQuantaDropped`). Any other overlap or gap still aborts 'capture-gap', never filled or interpolated.
- **E-18 (MUST)** Input clip: any |y| ≥ 0.99 → measurement invalid ("input clipping").
- Playback start: t0 = ceil((currentTime + 0.3 + T_preroll)·fs)/fs, f0 = t0·fs (an integer, so the start is sample-exact). Recording starts
  before t0 − T_preroll and ends ≥ t0 + T_play + T_postroll.
- What the delay contains: output latency + chain + air + input latency. It's constant within an AudioContext session (spike: stable), but not
  between sessions or after a device change. **Relative** timing of channels measured simultaneously is exact (same recording). For channels in
  separate runs, the engine needs a shared reference channel in every run (e.g. L) and reports times relative to it (E-29).

### 2.2 Pass 0: coarse arrival (handles latency > period)
- **E-19 (MUST, v1.27: matched filter instead of energy onset)** The v1 energy onset (10 ms RMS > ambient + 10 dB) needed ≈ +5 dB broadband SNR and refused usable
  runs in loud rooms (QE: refused at −3 dB broadband noise, although the bass was measurable). Now:
  - per channel c: **linear** cross-correlation of the recording r ∈ [0, T_play + T_postroll) with that channel's own stimulus from t = 0 (segment 0, including the
    fade-in, first 2 s); the lag range is 0 … max latency. Before the arrival the recording is only room noise, so the maximum is unique at D_c (no period ambiguity);
  - processing gain ≈ 10·log10(2 s·fs) ≈ 50 dB, so arrivals are found far below 0 dB broadband SNR;
  - peak valid if peak/RMS(correlation over all lags) ≥ 15 dB; D_env = min over valid channels;
  - **no valid channel** → error **"No test signal found at the microphone: check the output routing, the mic and the input selection."**
  - low broadband mic SNR (signal power vs ambient over the first block < 10 dB) → **not** an error but warning `low-mic-snr`: "The mic signal is only x dB above the room
    noise: expect lower quality. Raise the level or reduce the noise." The analysis continues, and E-37a (Q10) shows what's usable per frequency.
- Circular analysis on its own gives the delay only modulo L. D_env resolves that ambiguity: the analysis windows are shifted by
  **D_shift = round(D_env − T_pre·fs)** (§2.3). After that, IR index i means absolute time (D_shift + i)/fs, with no wrap-around ambiguity.
  The latency may be any size, as long as the post-roll covers it (E-21).

### 2.3 Analysis windows and the window constraint **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]** (slot guard: E-101)
- **E-20 (MUST)** Analysed window of segment s: recording samples [2Ls + L + D_shift, 2Ls + 2L + D_shift).
- Constraint (all channels; D_c = arrival of channel c, T_ir = time until channel c's IR has decayed to the noise floor or −60 dB, T_pc = channel c's
  non-causal part, e.g. FIR pre-ringing):
  **T_fade + (D_max − D_min) + T_pre + T_ir ≤ L/fs = 1.365 s**, with T_pre ≥ max T_pc + 20 ms.
  Defaults: 0.05 + spread + 0.2 + T_ir → T_ir ≤ 1.11 s − spread. Room with RT60 = 0.8 s: the tail beyond 1.11 s is at −83 dB. Through a 500 ms
  phase-corrected FIR (T_pre = 0.6 s): T_ir ≤ 0.71 s − spread (−53 dB at RT60 0.8). That's enough for a verification measurement, not for raw measurements.
- **E-21 (MUST)** Checks after analysis: (a) every channel's arrival (t_onset, §4.4) lies in [D_shift + T_pre/2, D_shift + T_pre + 0.5 s]; (b) IR energy in the
  last 50 ms of the window (just before the wrap) ≤ −50 dB re the channel's peak, else warn "decay longer than the window / pre-window too short";
  (c) (v1.4) the last analysed window ends ≤ the end of the recording − 50 ms (covers resampler support and the drift stretch: 100 ppm × 33 s = 3.3 ms),
  else error "latency > post-roll". Limit: latency ≤ T_postroll + T_sfx + T_pre − 0.05 s (defaults: 1.75 s).
- Arrivals that differ by more than 0.5 s between channels → error (the constraint can't be met, and it almost certainly means a misconfiguration).

---

## 3. Clock drift

The mic (UMIK-1) and the output (BlackHole/REAPER/USBStreamer) have separate clocks. Chrome resamples the mic at the nominal ratio; what's left over
is a linear lag trend (spike: 7.9 / 8.07 ppm, REW 5–11 ppm). The spec must handle up to ±100 ppm (about 157 samples over 33 s). Within one analysed period
the lag moves by ε·L (6.5 samples at 100 ppm, 0.5 at 8 ppm). Without correction this smears the HF and breaks the separation (spike sim: about 30 dB instead of 65 dB).

### 3.1 Estimation (pass 1) **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]** (drift: E-104; E-27/E-28 stay)
- **E-22 (MUST)** For each channel c and segment s: Y_s = FFT_L(window s), Z_cs = σ_cs·Y_s, h_cs = IFFT(Z_cs/X_c over the stimulus band, 0 elsewhere).
  The other channels show up here as uncorrelated noise; that's expected.
- **E-23 (MUST, v1.5)** Lag estimation, depending on pass and B (worker-engine findings, both reproduced in their sim):
  - **Pass 1, B ≥ 2: block-level lags.** Z_cb = (1/M)·Σ_s σ_cs·Y_s per block; λ_cb = lag of the cross-correlation of Z_cb with Z_c,b* (b* = middle block),
    weighted 1/|X_c|², refined as in E-34a; t_b = block centre. The drift smears every block identically (including any residual crosstalk), so the
    block-to-block lag is unbiased. ε_c from the fit over the B points.
  - **Pass 1, B = 1 (v1.6):** per segment, the lag of the band-limited IR peak of σ_cs·Y_s/X_c (spike method, refined as in E-34a); the other
    channels act as random-phase noise. Not the all-segment template: it contains the segment itself and, at ≈ 1 sample of lag change per segment,
    S separate peaks → biased (sim: 3 ch at 8 ppm → 0.007 ppm; iterating diverged to −1.7 ppm). With v1.6: 3 ch → 7.999 ppm, 2 ch → 8.000 ppm.
    (v1.7) At high drift (±100 ppm: ε·L ≈ 6.5 samples of lag change inside each window) the peak flattens and ρ > 0.5, so iterate:
    estimate → resample (always from the original y) → re-estimate, at most 3 resamples, converged when |Δε| ≤ 0.01 ppm. Intermediate iterations
    use the median ε over the channels valid by the E-25 level criterion, ignoring ρ. ρ ≤ 0.5 and the > 0.5 ppm consistency rule apply to the converged
    final iteration. Not converged or channels disagree → `drift-not-determinable` ("drift not determinable with B = 1, use B ≥ 2"); no ρ-valid
    channel at the end → `no-valid-drift-channel`. Sim (worker-engine): 1/2 ch equal gain, ±50/±100 ppm → within 0.0001 ppm.
  - **Pass 2 (E-28), on y′:** segment lags against the template (unsmeared now), with the other channels removed (E-28).
  - Why not v1.2 (one segment as the reference): the product Z_cs·conj(Z_c,s*) carries the other channels **coherently** with sign products ±1, so with
    2 channels of equal level the terms cancel in half of the pairs. Why not v1.4 (the all-segment template in pass 1): at 50 ppm over 33 s it's smeared
    across 79 samples (box-shaped) → flat correlation top, lag undefined (sim: 1 ch "no valid channel", 3 ch ε = 0.03 instead of 50 ppm).
    Sim with v1.5: −50…+100 ppm, ε error ≤ 0.0002 ppm.
- **E-24 (MUST)** Unwrap λ_cs over s (steps > L/2 → ±L). Run the slip test E-26 **before** the fit. Least-squares fit λ_cs = a_c + ε_c·t_s, where t_s = the window centre in recording samples
  (2Ls + 1.5L + D_shift). ε_c is dimensionless (samples per sample; ppm = 10⁶·ε). Residual RMS ρ_c.
- **E-25 (MUST, v1.28)** Valid channels: **correlation-based**, not level-based (the v1 rule "in-band ≥ ambient + 20 dB" refused runs at ≤ −5 dB broadband SNR,
  although a single segment's cross-correlation has ≈ 48 dB of processing gain): ≥ 80 % of the channel's lag estimates (segments or blocks, E-23) with a correlation peak
  ≥ 15 dB over the correlation RMS (as E-19), **and** ρ_c ≤ 0.5 samples. ε = **median** of ε_c over valid channels (with 2 valid channels: the inverse-variance-weighted mean).
  No valid channel → error `no-valid-drift-channel`, text: "Too much noise to determine the clock drift between output and mic. Raise the level or reduce the noise."
  Never assume ε = 0 (uncorrected drift breaks the separation at HF).
  **Behaviour (v1.30, measured with the implemented v1.28 rule; supersedes the v1.29 note):** 3 ch, 8 ppm, white mic noise re the clean mic RMS: −3/0/+5 dB → analysed,
  ε within ±0.03 ppm; +10 dB → analysed in 2 of 3 seeds (ε within ±0.08 ppm, Q10 ≈ 21 dB); pink +5 dB → analysed. **No deliberate SNR refusal threshold:** Q10 grades the
  result and `low-mic-snr` warns. The only rules are "if analysed, ε correct" and "no false clock-discontinuity" (E-26 step 5).
- **E-26 (MUST, v1.2) Clock-slip detection.** v1 tested the residual of the linear fit. That **doesn't work**: the fit absorbs a step. A 1-sample step
  in the middle of S = 12 leaves max residual 0.44 / RMS 0.25 (S = 8: 0.40), below the threshold (AD challenge E-1, verified numerically).
  Input (v1.5): the **pass-2 segment lags** (E-23) **without** crosstalk removal. A slip corrupts Z̄_d, so the removal would add ±0.15 samples of
  pattern noise. Pass-1 block lags have only B points and aren't used for this.
  Procedure:
  1. Common lag per segment: λ_s = inverse-variance-weighted mean over valid channels of (λ_cs − mean_s λ_cs). The weights 1/σ_c² come from each
     channel's first differences, σ_c = 1.4826·MAD(Δλ_cs)/√2. A slip is common to all channels; the weighting lets the mains dominate.
  2. Step model: for every split k = 1…S−1, fit λ_s = a + ε·t_s + δ·[s ≥ k], and again with segment k excluded (a slip inside an analysed
     window gives an intermediate value there). δ_max = the largest |δ| over all fits.
  3. Edge test: the first and last segment each against the line through the others; d_edge = the larger deviation.
  4. Slip if max(δ_max, d_edge) > 0.5 samples → measurement **invalid** ("clock discontinuity / dropout near t = …"). No repair: a sample slip
     makes the separation of the affected block wrong in a way you can't see.
  5. If the common σ (step 1) > 0.1 samples, the test isn't reliable → warning `slip-detection-unreliable` and **no slip verdict** (v1.30: at low SNR the noisy lags
     otherwise produce a false 'clock-discontinuity'; my sim: false alarms 2.4 % at σ = 0.1, > 20 % at σ ≥ 0.15).
  Simulated (5000 trials, slip position uniform over the whole run, fractional inside windows): with σ ≤ 0.05 samples, 0 false alarms and
  93–96% detected (S = 8, 12). Every miss lay in the last 40% of the last segment (lag error there < 0.5 samples in one segment of S, visible
  as raised block variance). With σ = 0.1: false alarms 2.4% at S = 8, 0.03% at S = 12.
  **E-26b (MUST, v1.5; v1.30: a verdict only if every pair's correlation peak is ≥ 15 dB over its RMS, else skipped with `slip-detection-unreliable`) Identical-segment check:** for every pair (s, s+M) on y′: lag of the cross-correlation of Y_{s+M} with Y_s on the **full mix**.
  The excitation is identical, so there's no crosstalk and no template; the lag is ≈ 0 unless a slip (or a mic movement) lies between the two. Measurement
  **invalid** if max − min over all pairs > 0.5 samples ("lag step between identical segments: clock slip or mic moved"). Needs B ≥ 2. Sim (worker-engine):
  catches slips at segments 1, 6, 10 with S = 8 and S = 12, and no false alarms on clean runs. Temperature drift (0.1 °C over 33 s at 3 m ≈ 0.07 samples) stays well below the threshold.
  **E-26d (v1.32) Slip location:** reported as an interval `slipIntervalS [a, b]` between the analysis windows bracketing the step (step model k → windows k−1…k; with segment k
  excluded → k−1…k+1; edge → edge + neighbour; E-26b → the pair boundary), text "between t = a s and b s". Bias check (20 slip-free streams, +5/+10 dB white): the step location
  is uniformly distributed, with no block-boundary artefact; step statistic ≤ 0.02 samples, σ_common 0.002–0.007; 17 verified / 3 unverified, never a slip verdict.
  **E-26b gating (v1.33, QE: a false E-26b verdict 12 s off the slip at +5 dB):** an E-26b invalid verdict requires a **consistent step pattern**: (i) ≥ 2 pairs with |Δ| > 0.5
  samples, agreeing within 0.3 samples; (ii) the affected pairs form a contiguous range (a slip shifts all later segments); (iii) if E-26 is **reliable** (σ ≤ 0.1) and found
  no slip, the E-26b interval must overlap E-26's best-step interval (E-26 refuses earlier anyway if it detects a slip). (iii) can only turn a verdict into 'unverified', never into 'verified'.
  Otherwise `slip-detection-unreliable:E-26b` → unverified (D-047), not a refusal. E-26b interval = the intersection of the spans [window start s, window end s+M] of all
  affected pairs, minus the spans of unaffected pairs, with the windows containing the slip included in full.
  Results (v1.33): slip-free +5/+10 dB → no clock-discontinuity; a real slip at +5 dB → 'unverified' (ε biased by the hidden slip, 7.08 vs 8 ppm, so D-047 excludes it by default);
  at −30 dB → refused, with an interval containing the slip.
  **E-26c (MUST, v1.31, D-047) Take verification status:** Measurement.analysis.verification = `verified` | `unverified`, with verificationReasons[]. **unverified** iff at least one of:
  `slip-detection-unreliable:E-26` (σ_common > 0.1); `slip-detection-unreliable:E-26b` (a pair below the peak criterion); `single-block` (B = 1: E-26b impossible).
  Invalid results (a detected slip, a capture gap, a clip) stay invalid as before; unverified is only for a result whose slip freedom couldn't be **proven**.
  An unverified take is never auto-kept; the UI proposes Redo with the cause (D-047).
  **Known limitation (v1.2):** a slip in the last ~40% of the last segment isn't detected. Its effect is a lag error < 0.5 samples in one of S
  segments, which shows up only as lower HF SNR in the last block. S11 therefore tests segment S−1 only in its first half.

### 3.2 Resampling (pass 2)
- **E-27 (MUST)** y′[j] = y(j·(1 + ε)) for j ≥ 0 (origin r = 0 = playback start, so the delay at t = 0 is preserved). Kernel per rate: §0.1 (v1.9). At 48/96 kHz: **Kaiser-windowed sinc,
  half-width 16 (32 taps), β = 8, cutoff at Nyquist** **[Δ D-006 / US-001 AC: Lanczos-3]**. Direct evaluation, or a polyphase table with ≥ 1024
  phases and linear interpolation between phases. Zero outside the recording. Computed in float64.
- **Error budget** (computed numerically for all fractional positions 0–1):

  | Kernel | mean amplitude error 10 kHz / 15 kHz / 20 kHz | time-varying error re signal 10k / 15k / 20k |
  |---|---|---|
  | Lanczos-3 (spike) | +0.09 / −0.22 / **−2.2 dB** | −40 / −32 / **−11 dB** |
  | Lanczos-8 | −0.01 / −0.01 / 0.01 dB | −57 / −57 / −60 dB |
  | **Kaiser 16, β = 8** | < 0.001 dB | **≤ −83 dB** |

  At 100 ppm the fractional position runs through 0…1 every 0.2 s. With Lanczos-3, the time-varying error would show up above 10 kHz as noise
  and crosstalk and pull down the HF coherence and separation. Requirement: amplitude error ≤ 0.01 dB and time-varying error ≤ −70 dB re
  signal at 20 Hz–20 kHz. Cost: about 32 MAC/sample, ≈ 55 M MAC for 35 s.
- **E-28 (MUST) Residual check:** run E-22…E-24 again on y′ → ε_res. (v1.4) Before the lag estimate, remove the other channels from each segment
  (Y_s − Σ_{d≠c} σ_ds·Z̄_d, Z̄ from the first separation on y′); that removes a ≈ 0.003 ppm bias. If |ε_res| > 0.001 ppm: resample the **original** y with ε + ε_res
  (not cumulatively), at most 2 iterations. Report: ε, ε_res, ρ per channel, and lag per block per channel (after correction, from E-31).
  Why so tight: a residual lag difference of δ samples between blocks costs block coherence at 20 kHz. δ = 0.1 samples ≈ 0.26 rad → SNR_blk ≤ 12 dB
  at 20 kHz. 0.01 ppm over 11 s ≈ 0.005 samples ≈ −37 dB.

---

## 4. Separation and transfer function

### 4.1 Per block and averaged **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]**
- **E-29 (MUST)** On y′, per block b (segments s = bM … bM+M−1):
  Z_cb(k) = (1/M)·Σ_s σ_cs·Y_s(k);  **H_cb(k) = Z_cb(k)·e^(−j2πk·D_shift/L) / X_c(k)** for k_lo ≤ k ≤ k_hi, otherwise 0.
  The phase factor turns the shifted window back into absolute timing on the L-grid. Exact for integer D_shift, and only valid together with t0 (E-33).
- **E-30 (MUST)** H̄_c = (1/B)·Σ_b H_cb (complex average; no power average, because separation and phase require complex).
- No Tikhonov regularisation needed: |X_c| inside the band is known exactly and never small (pink, no zeros). Outside the band, H is undefined →
  value 0 + flag `valid=false`. The band edges 16–20 Hz and 20–21 kHz are valid measurements but get the flag `edge` (taper, §4.3).
- **E-31 (MUST)** Lag per block and channel (diagnostic and residual drift): cross-correlation of H_cb with H̄_c as in E-23.

### 4.2 Mic calibration
See §6. H̄_c^cal = H̄_c·K(f), with K = 10^(−cal(f)/20), applied by design and display, not by the engine (E-42, v1.1).

### 4.3 Impulse response with absolute timing
- **E-32 (MUST)** Taper W(f): 1 in 20 Hz–20 kHz; raised cosine over log2 f from 1 (20 Hz) to 0 (16 Hz) and from 1 (20 kHz) to 0 (21 kHz); 0 outside.
  ir_c = real(IFFT_L(H̄_c·W·e^(+j2πk·D_shift/L))) (v1.1: uncalibrated, E-42) (i.e. back in the window-shifted rotation). Length L.
- **E-33 (MUST, v1.2 contract = architecture v1.0 §3.3, binding)** Stored: **t0S = D_shift/fs** (on the measurement's own time axis, t = 0 = playback start,
  float64), D_shift = round(D_env − tPreS·fs), with no other rotation; **tPeakS** per channel (E-34); **timeRefS** = tPeakS of the reference main (REW import: 0).
  All time fields float64. Since D_shift = D_env − T_pre·fs, the reference arrival automatically sits
  near index T_pre·fs (not L/2: the circle content is fixed and the rotation only chooses the cut; L/2 would put a 0.8 s room tail into the
  "pre" region). The design uses t0S − timeRefS, which is equivalent to REW's startTime. Absolute spectrum for any FFT size N:
  H(f) = e^(−j2πf·(t0S − timeRefS))·DFT_N(ir zero-padded). The design pipeline (METHOD §3: 2^18, window −20…+500 ms) uses exactly this.
- Why the taper: a brickwall at 16 Hz / 21 kHz rings in the IR across the whole period (sinc) and spoils the pre-arrival noise floor and the window
  checks. 20 Hz–20 kHz isn't changed by the taper.

### 4.4 Delay and polarity
- **E-34 (MUST)** Per channel:
  - **t_peak** = time of the maximum of |ir_c| (band-limited ir, E-32). **E-34a (v1.4)** Refinement: not a 3-point parabola (≈ 0.1 samples bias for
    broadband fractional delays, too much for S1/S2 ±0.01). Instead, golden-section search on the exact band-limited continuous IR |ir(t)|, evaluated
    from the bins (Σ_k H_k·W_k·e^(j2πkt/L)), within ±1 sample of the discrete maximum, to ≤ 0.001 samples. The same for the cross-correlation lags (E-23).
    Reported absolute (s) and relative to the reference channel. (v1.1) If a second local maximum within ±5 ms is within 1 dB of it → warning
    `arrival-ambiguous`. This is the
    **reported delay**: REW-comparable (spike validation Sub−L 0.424 ms vs REW 0.425 ms).
  - **t_onset** = searching backwards from t_peak: the first point where the Hilbert envelope of ir_c falls below −20 dB re its peak (linearly interpolated).
    Used for D_shift checks (E-21) and window anchoring.
  - **Polarity** = sign(ir_c(t_peak)), confidence = |ir_c(t_peak)| / envelope(t_peak) (1 = clear; < 0.7 = "ambiguous", typical for the sub).
- **What alignment uses later:** neither number. Sub alignment (METHOD §7) scans delay and polarity on the **complex spectrum with absolute timing**
  (ir, t0) over all positions. So the engine MUST deliver (ir, t0) without loss; t_peak/t_onset are display and diagnostics.
  **Time reference for the design** (equivalent to REW's acoustic timing reference, METHOD §2/§3): t_ref = t_peak of the reference channel (default: the
  first main channel, L) **at the same position**. All channels of a position relative to t_ref; window −20…+500 ms around it.

---

## 5. SNR and coherence per frequency (from block-to-block variation)

### 5.1 Per bin (MUST, E-35) **[for 'cont' takes B := P periods, E-105 (v1.140)]**
For each channel c and bin k (inside the band), with B ≥ 2:

| Quantity | Formula | Meaning |
|---|---|---|
| σ²(k) | 1/(B−1)·Σ_b \|H_cb − H̄_c\|² | noise power of **one** block (unbiased) |
| N̄(k) | σ²/B | noise power on the average H̄ |
| Ŝ(k) | max(\|H̄_c\|² − N̄, 0) | bias-corrected signal power (E\|H̄\|² = \|H\|² + N̄) |
| SNR_avg(k) | Ŝ/N̄ | SNR of the final result → for the design |
| SNR_blk(k) | Ŝ/σ² = SNR_avg/B | SNR of one block (10.9 s) |
| γ²(k) | SNR_blk/(1 + SNR_blk) | **coherence analogue**: like magnitude-squared coherence (γ² = S/(S+N)) for one averaging frame = one block |

- Interpretation of γ²: 0.5 ↔ SNR_blk 0 dB, 0.9 ↔ 9.5 dB, 0.99 ↔ 20 dB. Error of H̄ (1σ) as a function of SNR_avg: 10 dB → ±1.75 dB / ±12.8°,
  20 dB → ±0.59 dB / ±4.1°, 30 dB → ±0.19 dB / ±1.3°, 40 dB → ±0.06 dB / ±0.4°.
- σ² also contains genuine **time variance** (air movement, people, temperature, a moving mic) and residual jitter. That's wanted, as with coherence.
  It does **not** contain deterministic errors (distortion, time aliasing, failed separation), which is why E-38 and the simulation checks exist.
- Calibration (§6) scales H and σ alike → SNR and γ² are independent of the cal.
- Reliability of the variance estimate: σ² has 2(B−1) degrees of freedom per bin. 90% interval for B = 3 per bin −3.8/+7.5 dB; smoothed over 5 bins
  −2.0/+2.7 dB; over 15 bins −1.2/+1.4 dB. Hence the smoothing in §5.2. B = 4 instead of 3 helps per bin (−3.2/+5.6 dB), less after smoothing; default stays 3.

### 5.2 Display smoothing (MUST, E-36)
- Smooth numerator and denominator **separately**: ⟨|H̄|²⟩, ⟨N̄⟩, ⟨σ²⟩ over a window of max(1/12 octave, 5 bins) (rectangular in bins, centred);
  then Ŝ_sm = max(⟨|H̄|²⟩ − ⟨N̄⟩, 0), SNR and γ² from those. Never smooth dB values or γ² directly (biased).
- The display smoothing is **not** the design smoothing (METHOD §4). For the design, the engine delivers unsmoothed per-bin N̄ and Ŝ.

### 5.3 Resolution-dependent SNR (MUST, E-37)
What matters for a smoothed magnitude is not the per-bin SNR but the SNR **at the resolution used**: averaging n bins with independent noise lowers the
relative error by n. For a band β with n_β bins:
**SNR_β = n_β · ΣŜ_k / ΣN̄_k**  (k ∈ β).
Example: per bin 10 dB at 10 kHz → at 1/12 octave (≈ 790 bins) 39 dB. That's why the spike's broadband IR peak/noise (≈ 48 dB + noise-weighted per-bin SNR)
is so much higher than the per-bin SNR, and why the two must never be compared.

### 5.4 Broadband quality per channel without the sub problem (MUST, E-37a; L-P02)
- **Useful band U_c (v1.1):** if the role is known, use the design's correction band: sub 30–250 Hz, mains 150 Hz–12 kHz. Otherwise auto, from Ŝ smoothed to 1/3 octave: P_max = maximum; U_c = [lowest, highest] 1/3-octave centre with P ≥ P_max − 20 dB, clamped to
  20 Hz–20 kHz.
- **Q10_c** = 10th percentile of SNR_β over all **1/12-octave bands β ⊂ U_c** (dB). **Headline number "quality".**
  Additionally Q50_c (median) and coverage = fraction of the bands with SNR_β ≥ 20 dB.
- Rating (v1.1, agreed with UX): Q10 ≥ 30 dB "good" (±0.2 dB at 1/12 octave), 20–30 "usable" (±0.6 dB), < 20 "poor", < 3 "no signal".
  **(v1.129, QE owner-build gate, noisy loopback) Per-block lag validity for the lag spread (analysis.js lagPerBlock, display and grade cap only; the drift estimators E-23/E-26 keep their own gates):** a block's lag counts only if its correlation peak is **≥ 15 dB above the correlation RMS** (the E-19/E-70e presence threshold); the correlation runs over the channel's **useful band U_c** (E-37a) with per-bin weights **W_k = Ŝ_k/(Ŝ_k + N̄_k)** (SNR weighting instead of the flat unit spectrum, so noise-only bins don't steer the peak). Invalid blocks get lag null; the spread uses the valid blocks only; fewer than 2 valid → spread **null**, no 'block-lag-step', no grade cap from it. Display: "Lag spread: —" with the reason "too little signal per block to time single blocks (the averaged result is not affected)". Acceptance: in 'living-room-noisy' loopback with the owner fixture, mains spreads are null or ≤ 2 samples, never thousands; a deliberate 3-sample jump in one block of a clean run is still reported and caps as before.
  Caps at "usable": lag spread > 0.5 samples (mains) / > 2 (sub), |ε| > 100 ppm, |ε_res| > 0.1 ppm, input peak ≥ −1 dBFS (→ poor).
  Invalid (no grade): clip ≥ 0.99 FS, clock discontinuity, capture gap.
- Why this removes the sub problem: (a) only bands where the channel carries energy count (the sub's HF noise isn't in U_c); (b) every 1/12-octave band
  counts equally (log f, matching pink and hearing), not every bin (linear f, HF-dominated); (c) no time-domain peak (the sub's band-limited IR has a low
  peak relative to its energy); (d) the room decay doesn't enter as "noise", because σ² is the block-to-block variance, not a window after the peak.
- **E-37b (MUST, continuity with the spike / US-001 AC):** also report the spike metric "IR peak/noise, block-to-block, averaged":
  20·log10(peak|īr| / sqrt(mean over the whole period of the block-to-block variance of ir / B)). Only meaningful for broadband channels; the UI shows it
  only in diagnostics.

### 5.5 Free Hadamard rows (MAY, E-38) **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]**
(v1.1) Spare rows ≠ 0 (e.g. 2 channels on M = 4 → row 3) carry pure noise: a valid independent noise estimate, σ²_b = |Z_row,b|²/|X_c|² per block (v1.4: no extra 1/M, because Z already carries the 1/M of E-29; consistent with E-39), used as the B = 1 fallback. Row 0 carries noise **plus** even-order distortion and is never used as a noise estimate.
Row 0 (and with C < M−1 any other unused row) carries no linear signal. Z_0b = (1/M)·Σ_s H_M[s][0]·Y_s = the sum of noise and even-order distortion, as an
output spectrum (dBFS per bin). Compared with the noise expected from σ² (|X_c|²·σ² converted to output units), a surplus = distortion indicator
("2nd harmonic of the sub audible"). Diagnostic only.

### 5.6 Ambient noise from the pre-roll (SHOULD, E-39)
N_amb,c(k) = |FFT_L(pre-roll period)|² / (M·B·|X_c(k)|²) = the predicted N̄ for stationary noise. Ratio ⟨N̄⟩/⟨N_amb⟩ in 1/3 octave: ≈ 0 dB = stationary;
≫ 0 dB at HF = time variance or jitter; ≫ 0 dB everywhere = a disturbance during the measurement. For B = 1 (quick check), N_amb is the only noise estimate
(flag `noiseFromAmbient`).

---

## 6. Mic calibration

- **E-40 (MUST) Parser** for REW/miniDSP text files (UMIK-1: first line e.g. `"Sens Factor =-2.000dB, AGain =18dB, SERNO: 0000000"` (synthetic example)):
  lines whose first token is a number → `freq dB [phase]`; separators space, tab, comma; lines starting with `"`, `*`, `#` or text are ignored or read as a header
  (Sens Factor and SERNO are stored, not applied). Frequencies strictly increasing, ≥ 10 points, else error. A phase column is ignored (with a note); the UMIK cal is magnitude only.
  Latin-1/UTF-8 tolerant (METHOD reads latin-1).
- **E-41 (MUST) Convention** (REW): cal = mic deviation, measured = true + cal → **H_true = H_meas·10^(−cal/20)**. Interpolation linear in dB over log2 f;
  **held constant** outside the file's range (METHOD §3.4).
- **E-42 (MUST, v1.1 model = architecture v1.0 §3.3, binding: stored data is never calibrated; test hook A21 adds a constant +3 dB cal that must move design and display by exactly −3.000 ± 0.001 dB) Apply to the transfer function, never to the raw data:** the engine delivers the ir and H **uncalibrated**,
  the same as REW imports (REW IRs exclude the cal), so both sources are treated identically. The cal is a session object (file content + SHA-256 + file name
  + orientation) and is applied in exactly two places by the same rule: design `spectra.py` and display `applyCal`. A golden cross-language test (same file,
  same grid, JS vs Python ≤ 0.001 dB including held edges and the UMIK header) is required. The DesignResult records the cal id and SHA-256. Nothing else
  applies cal. (This replaces v1's `calApplied` flag on engine products.)
- **Lesson (METHOD §3.4, §14):** REW applies the cal only to its own frequency responses, **not** to the IRs it hands out. Every filter built before that was noticed
  "corrected" the microphone too (up to 1.8 dB too much cut at 5–10 kHz). Hence the explicit flag: there must be exactly one place where cal happens, and every
  consumer must be able to see whether it has happened.
- Magnitude-only cal is zero-phase (as in METHOD). The resulting tiny non-causal part of the IR is negligible for a smooth ±few-dB cal. MAY later: the minimum-phase version.
- Without a cal file: measuring is allowed, with a UI warning. The design runs only after an explicit "no calibration" confirmation, and the export carries that flag.

---

## 7. Results per measurement (content, not format; the format is the architect's)

Per measurement: metadata (fs, L, M, rows r_c, B, f_lo/f_hi, seeds + rotation, level_c actually played, CAP, device labels, baseLatency/outputLatency,
browser version, time, D_env, D_shift, T_pre, ambient A, ε, ε_res, flags/warnings, cal hash), and per channel: H̄ (raw), H̄^cal, σ², N̄, Ŝ, SNR_avg, γ², the valid/edge mask,
ir (uncalibrated, L samples) + t0S (float64) + tPeakS (absolute, = loop latency of the channel; analysis.dShiftSamples is stored too; no rawLagSamples field, v1.6, as architecture v1.0), t_onset, polarity + confidence, lag per block, ε_c, ρ_c, U_c, Q10/Q50/coverage, spike metric (E-37b).
SHOULD: keep the raw recording (float32, ≈ 7 MB per 36 s), so changed analysis parameters or a corrected cal can be reapplied without measuring again.

---

## 8. Simulation tests (known truth)

### 8.1 Simulator requirements (MUST, E-43)
- Separate from the engine code (no shared DSP functions except the stimulus generator, which is tested on its own).
- Per channel an FIR h_c (fractional delays as a windowed-sinc delay **inside** h_c, so the truth H_c = DFT(h_c) is exact), convolution on the output clock
  (FFT convolution of the actual buffer including fades and suffix), sum, then **one** mic clock resampling y(i) = z(i·(1 − ε_true)) with a **higher-quality
  kernel than the engine** (Kaiser sinc half-width 64, β = 12). Linear interpolation, as in `sim_t4.js`, isn't enough for truth. Then noise and faults.
- Truth after drift: the delays are D_c (on the output clock); the engine's correction recovers them.
- Comparison metric **NE_β** = 10·log10(Σ|H_est − H_true|² / Σ|H_true|²) per 1/3-octave band β within 20 Hz–20 kHz. That's robust at room dips,
  unlike per-bin dB errors. Compare **after removing the common delay** only where stated ("relative").
- Truth noise: for noise with power density P_n(k) = E|FFT_L(noise period)|²: N̄_true(k) = P_n(k)/(M·B·|X_c(k)|²).

### 8.2 Cases and tolerances
Tolerances are **initial values**. Loosening them needs AE consent; tightening is allowed.

| ID | Setup | Pass if |
|---|---|---|
| S1 | 1 ch, h = δ(n − 480), ε = 0, no noise | t_peak = 10.000 ms ± 0.01 samples; \|H\| ± 0.001 dB, phase ± 0.01° (20 Hz–20 kHz); SNR_avg ≥ 100 dB |
| S2 | 3 ch, delays 480.0 / 600.0 / 641.76 samples, gains 1.0 / 0.8 / 1.5 (spike), ε = 0, no noise | relative delays ± 0.01 samples; NE_β ≤ −80 dB; crosstalk (§S6 setup with this) ≤ −100 dB |
| S3 | S2 + ε ∈ {−100, −50, −8, 0, +8, +50, +100} ppm | \|ε_est − ε\| ≤ 0.005 ppm; relative delays ± 0.02 samples; absolute delay ± 0.1 samples; NE_β ≤ −50 dB (relative); SNR_avg ≥ 50 dB 20 Hz–20 kHz (no noise → only resampler, drift and aliasing errors); \|ε_res\| ≤ 0.005 ppm |
| S4 | different filters, ε = +50 ppm: ch1 "main" = HP 2nd order 60 Hz · peaking +6 dB/2 kHz/Q 2 · LP 1st order 15 kHz (min-phase, truncated at 0.5 s); ch2 = ch1 · (−1) · (δ + 0.5·δ(t − 3.1 ms)); ch3 "sub" = LR4 LP 120 Hz · HP 4th order 25 Hz, +1.5 ms (\|H\| at 300 Hz ≈ −32 dB, 1 kHz ≈ −74 dB) | NE_β ≤ −50 dB in bands where \|H_true\| ≥ max − 40 dB, ≤ −30 dB down to max − 60 dB; polarity ch2 = −1 (confidence ≥ 0.9), ch1 = +1; t_peak against truth (peak of h_true band-limited to 16–21k) ± 0.05 samples main, ± 0.5 samples sub |
| S5 | S4 + noise: (a) white at −30 dB re mic RMS, (b) pink −30 dB, (c) red (1/f², "room") −20 dB below 100 Hz | SNR_avg (1/3-oct smoothed) = truth (N̄_true) ± 2 dB where SNR_true ≥ 0 dB; actual error ⟨\|H̄ − H\|²⟩_β = ⟨N̄⟩_β ± 2 dB (σ² reflects the real error); ε ± 0.05 ppm |
| S6 | silent channel: S5a, but ch2 plays 0 (analysed as normal) | ch2: mean over 1/3-oct bands of 10·log10(⟨\|H̄\|²⟩/⟨N̄⟩) = 0 ± 1.5 dB (unbiased); Q10 < 3 dB → verdict "no signal"; ch1/ch3 unchanged (NE vs S5a without ch2 ≤ N̄-consistent); with S2 without noise: ch2 ≤ −100 dB re ch1 (separation) |
| S7 | L-P02: S5a, then additionally +30 dB of noise **only above 1 kHz** | sub Q10 changes by ≤ 1 dB; U_sub ≈ 25–250 Hz (±1/3 octave); mains Q10 drops (expected, for plausibility) |
| S8 | room: each channel direct + exponentially decaying noise tail from +2 ms, −10 dB re direct, RT60 ∈ {0.3, 0.8} s (frequency-independent; variant: 0.8 s below 200 Hz, 0.4 s above), truncated at 1.6 s | NE_β ≤ −45 dB (RT 0.8), ≤ −60 dB (RT 0.3); E-21b doesn't fire at RT 0.3, may fire at RT 0.8 only with T_pre = 0.6 |
| S9 | latency: total delay 0.55 s (as through REAPER with a 500 ms FIR) and 1.8 s (> L), otherwise S2 + 8 ppm | same tolerances as S3; t_peak absolute ± 0.1 samples; for 1.8 s with T_postroll = 1.5 s → error "latency > post-roll" (E-21c); with T_postroll = 2.5 s → passes |
| S10 | linear-phase FIR in the chain: ch1 · symmetric FIR, pre-ringing 0.3 s, T_pre = 0.4 s | NE_β ≤ −50 dB; with T_pre = 0.2 → warning E-21 (a or b) fires |
| S11 | faults: (a) drop **and** insert 1 sample (clock slip) at: the middle of the run, inside an analysed window, in segment 0, in segment S−1 (first half); for S = 8 and S = 12; ε ∈ {0, ±100 ppm}; noise as S5a, (b) missing 128-frame chunk in capture, (c) a sample at 1.0 (clip) | (a) "clock discontinuity", measurement invalid; (b) abort via E-17; (c) "input clipping" |
| S12 | distortion: sub y = z + 0.03·z² (per speaker, before summing), otherwise S2 + 50 ppm | ch1/ch2 NE_β in 40–600 Hz vs the run without distortion ≤ −50 dB (row 0 catches it); MAY: E-38 shows the surplus at 2·f_sub |
| S13 | fades on vs off (simulation only), S3 at +100 ppm | results identical within NE ≤ −100 dB (fades lie outside every analysed window) |
| S14 | 1 ch (M = 4, row 1) and 4 ch (M = 8, rows 1–4), otherwise S3 | same tolerances as S3 |
| S16 | (v1.5) drift estimator: 1 ch and 2 ch at equal gain, ε ∈ {−100, −50, +50, +100} ppm, B = 1 and B = 3 | ε error ≤ 0.005 ppm (B = 3); B = 1: converges or reports the defined error, never a wrong ε |
| S17 | (v1.9) rates: S3, S5 and S8 at 44.1 kHz and 96 kHz | same tolerances as at 48 kHz; at 44.1 kHz the resampler budget is checked at 20 kHz explicitly |
| S15 | B = 2, B = 10 | B = 2 runs and has dof flags; B = 10: S5 tolerances ± 1 dB |

### 8.3 Unit tests without a simulator (MUST)
- U1 Stimulus: RMS = level ± 0.01 dB; spectrum exactly 0 outside k_lo…k_hi; crest ≤ 14 dB; bit-identical with the same seed (Node), seed rule E-03.6.
- U2 Safety (v1.2): request above the active cap (strict −35) → SafetyError('level-above-cap') in buildPlan **and** governor, no sound, never a clamp; non-selected channels exactly 0; buffer check E-12 refuses a manipulated buffer (peak −6 dBFS);
  gain schedule: 0 at t0, 1 after T_fade, 0 at the end of the suffix; stop scheduled.
- U3 Hadamard: rows orthogonal; σ_cs as in E-07; M by C (1→4, 3→4, 4→8, 7→8, 8→16).
- U4 Resampler: amplitude/time-varying error for a sine at 1/10/15/20 kHz, ε = 100 ppm, within the E-27 budget.
- U5 Cal parser: UMIK file with Sens Factor header; tab/space/comma; phase column; comments; non-increasing → error; held outside the range; H_cal = H/cal ± 0.001 dB; SNR unchanged.
- U6 Statistics: Ŝ, N̄, γ² against hand-computed examples; smoothing numerator/denominator separately (E-36).

---

## 9. Live acceptance (D-007: pink noise only, −35 dBFS RMS per channel, ch 1–3, never change REAPER/REW, output via BlackHole)

Setup like spike run 2: Mac + Chrome → BlackHole → REAPER (raw chain as set up by the owner) → L/R/Sub; UMIK-1 with its cal file, not moved between runs.
Defaults otherwise (M = 4, B = 3, about 36 s per run).

**E-70 (MUST, v1.34, D-050) Gradual level increase.** Every increase of an output level rises at **≤ 0.6 dB/s** (6 dB per 10 s), as a **continuous exponential gain ramp**
(constant dB/s: AudioParam exponentialRampToValueAtTime on that channel's gain stage, from the start level to the target). The pink buffer itself stays the governor-checked
program at the **target** level (provenance unchanged); only the gain envelope rises. Decreases and STOP stay instant (50 ms).
- **The governor enforces it:** gain increases exist only via governor.rampTo(out, targetDb); the governor computes and schedules the automation itself and refuses every
  increase faster than 0.6 dB/s ('ramp-too-fast'), including setValue jumps and fades above the floor (below).
- **Floor and confirmed level:** a channel's start may jump (50 ms fade) only up to **−50 dBFS** (the first ladder step, E-14b), or up to its **confirmed level**, the highest level
  that was reached in this session by a ramp and held (valid like the ladder handle: invalid on any device/routing/policy change, a raised trim or a reload; no time limit, v1.115; v1.62, E-90 v1.56). Everything above → a ramp from the
  current/confirmed level. Consequence: after the ladder (ramped to −35), a measurement at −35 may start with the normal 50 ms fade; without a confirmed level it first ramps
  from −50 (a preamble of the periodic sequence before segment 0, not analysed). **Confirmed by the owner (D-050 amendment):** a level confirmed by a ramp in this session
  (a valid ladder handle: same devices/routing/policy, no time limit since v1.115) may start with the normal 50 ms fade; anything above it ramps at ≤ 0.6 dB/s. **`strictRamp` (D-050 amendment 2): default ON for every arming.** It
  is turned off only for that one arming by the explicit safety-dialog box "I'm at the rig and can reach STOP" (agents never tick it, per CLAUDE.md). With strictRamp, every
  measurement/preview/verify/live program ramps from −50 dBFS (the floor) to its level at ≤ 0.6 dB/s, as a preamble made of the program's own periodic sequence (segment 0 with
  its sign, ramp envelope, all channels together; not analysed; the pre-roll recording lies before it, in silence), followed by the program as usual. The confirmed level from
  the ladder then only serves as the watchdog expectation, not as a start permission. −50 → −35 = 25 s of preamble per run. Before a ladder: watchdog expected(t) = mic RMS of the −50 hold + gain rise + 10 dB (lenient if the signal is below the noise
  at the hold, never a false trip; the slope check covers it); during the hold only E-14b (a)/(b)/(d).
- **Evaluation during a ramp, continuous:** the acoustic watchdog (E-14b) runs per render quantum, as before; its expectation follows the scheduled gain:
  expected(t) = ladder P_c + (g(t) − L_ref) (before a ladder: the ramp's own tracking, below). Every 0.5 s on the last 1 s: abort at the **first** implausible reading:
  mic peak ≥ −10 dBFS; mic RMS > −25 dBFS; once in-band P_sig ≥ ambient + 10 dB: mic rise over the last 3 dB of gain ∉ [+1, +5] dB (non-linear or wrong path); anything abnormal
  → stop instantly (50 ms), never continue.
- **Holds:** 2 s at the target (P_c measurement for the ladder handle); the verify ladder: the 2 s plausibility hold at −50 **before** the ramp starts (F-114).
- ⚑ **(v1.135, owner decision; overrides every rule below that produces these stops) Ladder stops deleted:** 'sudden-onset' (E-70c, the E-70e coherent onset and emergence rule), 'noisy-room' (EC-2, the E-70e lost-presence hold/stop and its hold budget), 'chain-gain-changed' (A0/E-90 SG-5, v1.57, v1.92), 'ladder-nonlinear' (the E-70e slope stop), 'joint-nonlinear' (E-94) and E-97's 'hf-only-output' / 'hf-only-unverified' — "Every single one of these rules is a failure to deliver a measurement under pressure in a real life situation." (owner, 2026-12-25). **No replacement rules.** **Kept:** 'ladder-loud' and 'ladder-peak' (the ramp's mic RMS > −25 dBFS / peak ≥ −10 dBFS checks), 'ladder-no-signal' (at −35), the engine caps (E-90, SAFE-2), the 0.6 dB/s ramp, the E-14b watchdog, the gate, checks-stalled, and the result rules that don't stop a ramp (Z-based confirmation with its 'chain-too-quiet' outcome, low-margin, late-presence). Measured values the ramp still uses stay **data only**: the noisy-room spread may still choose the slope method, the coherent slope verdict still feeds the confirmation gate (v1.78), presence and Z stay; none of them stops anything. The lost-presence state no longer holds the ramp.
**E-70a (MUST, v1.35, AD §37 RA-1…RA-5)**
- **RA-1 Sum of channels:** the confirmed level applies to the **channel set** that was ramped together. Digital power sum S = 10·log10 Σ_c 10^(L_c/10) of the simultaneously playing
  channels. A start may jump (50 ms) only up to the S that was confirmed for this set (or a superset at ≥ the same per-channel levels); otherwise jump to S_conf,single − 10·log10(n)
  and ramp the rest at ≤ 0.6 dB/s (3 ch: 4.8 dB ≈ 8 s) as an unanalysed preamble of the periodic sequence (the strictRamp form). The ladder therefore ends with a **joint step**:
  all channels of the planned set ramp together from their per-channel −35 − 10·log10(n) up to −35 each, then a 2 s hold, which confirms the set. The same for preview/verify with
  several outputs/inputs.
- **RA-7 (v1.40) Floor on the sum:** the instant-start floor applies to the **digital power sum** of the simultaneously starting outputs: Σ ≤ −50 dBFS, i.e. per channel
  −50 − 10·log10(n) (3 ch: −54.8, 4 ch: −56.0). The ramp then starts there (3 ch: ≈ 8 s longer). The same rationale as RA-1: −50 is the quiet, chain-unknown start of a single
  ladder channel, and several channels must not start louder in sum.
- **(v1.59) Preamble length bound:** derived from the active policy's cap (strict, or a non-deployable test policy; there is no owner unlock since D-058), MAX_PREAMBLE_S = (cap − floor + 10·log10 n)/0.6 + max pre-hold + fade, **n = the policy's own channel count** (AD PR-1; strict, 3 ch: ≈ 63 s),
  computed per policy object, never hard-coded; the program itself stays ≤ maxDurationS (120 s), **program + preamble ≤ 180 s** (AD PR-2); each live-TF program chunk stays ≤ 120 s (CC-4), chunks continue automatically (E-54, v1.115). The rate and the floor are unchanged (a 2.1 rig at the cap needs ≈ 60 s of joint ramp).
- **RA-2:** confirmed levels exist only in the engine-held ladder handle (no caller-supplied number). An aborted ramp confirms nothing beyond the last completed hold.
- **RA-3:** Extend is refused during a ramp; it's only allowed at a constant target, and B continues at A's constant gain (no new automation, no jump).
- **RA-4:** per-channel gain stages (a ramp per channel); the governor checks the scheduled automation sampled every 10 ms against ≤ 0.6 dB/s (+1 %).
- **RA-5 Invariant:** the gate's 50 ms fade-in counts only up to the floor (−50 dBFS) or the confirmed S; every gain stage starts at 0 or at the floor, never directly at a target above it.
- RA-6: decided by the owner: strictRamp is ON by default (D-050 amendment 2, see E-70); without the dialog box, every program ramps from −50.

**E-70b (v1.38, QE questions)**
- **No-signal abort during a ramp:** once the ramp has risen 10 dB above the floor (i.e. at −40 dBFS for a ladder from −50) and the channel's in-band P_sig is still < ambient + 3 dB
  → stop with 'ladder-no-signal' (don't ramp further into a dead or wrong path).
  Binding overshoot: the ramp stops at **≤ −40 + 0.7 dB** (0.5 s check interval on a 1 s window evaluated at its centre: up to 0.3 + 0.3 dB, plus the 50 ms stop at 0.6 dB/s ≈ 0.03 dB;
  sim measured +0.50…0.54 dB). No tightening needed: this is a no-signal path, not a level limit.
- **Scope:** the rate applies **per output channel** (gain stage); a channel starting at the floor alongside others is allowed (its effect on the sum is negligible); joint starts above the
  floor follow E-70a (channel set).
- **User level changes while playing:** stop the program (worker-ui option (a)); a new start ramps by the E-70 rules. Extend only at the same level (RA-3).
- **Preview (v1.39):** under strictRamp the render gets a ramp lead-in (−50 → target at 0.6 dB/s), and the requested duration counts from the target; under atRig with a confirmed
  set level, no lead-in. Verify with several inputs: for now no joint step (the E-70a fallback under atRig); added with supervised live verify.
- **Slope check implementation:** in-band P_sig of the current 1 s window vs the window with 3 dB less gain (±0.31 dB), abort outside [ΔG − 2, ΔG + 2], once both are ≥ ambient + 10 dB;
  the joint step uses broadband. A tPeak shift of ε·(preamble length) is common to all channels and harmless.
- **Test oracle (recommendation):** check the rate on the **applied gain envelope** (output ÷ the known program buffer, or the scheduled automation), not on short RMS windows of the
  pink (±0.5 dB of fluctuation over 0.5 s). Criteria: ≤ 0.6 dB in any 1 s window (+0.05), a rise from silence counts from −50.

**E-70c (MUST, v1.43, live findings 2026-12-23: quiet chain, sudden onset, noisy room)**
- **Signal presence by correlation, not energy.** "Signal present" decisions (E-70b at −40, the top-hold check, the verdicts below) use a matched-filter test like E-19: the
  cross-correlation of the last 2 s of mic signal with the played stimulus (this channel, with the current gain envelope), peak ≥ 15 dB over the correlation RMS. Room noise and music
  (piano!) are uncorrelated with our pink, so they can't fake presence. Level margins (P_sig − ambient) keep using energy, but only for the size of the margin, never alone for "present".
- **Non-stationary room:** the ambient = median of the 0.5 s RMS windows of the hold before the ramp; if those windows spread by > 6 dB (music, talk) → warning `noisy-room`
  ("The room isn't quiet (music or talking?). Pause it for the level check."). The energy-based slope check is then suspended; correlation, the absolute safety limits (mic peak
  ≥ −10 / RMS > −25 dBFS) and the watchdog stay active.
- **E-70b refined:** at −40 dBFS, **no correlation peak** → 'ladder-no-signal' ("Nothing from this speaker reaches the mic: check routing, the amplifier and the speaker
  connection."). A correlation peak but a small level → continue (the cap limits it anyway).
- **Verdict at the top hold** (the highest level allowed, normally −35):
  - in-band P_sig ≥ ambient + 10 dB and correlation present → OK;
  - correlation present but P_sig < ambient + 10 dB → **'chain-too-quiet'**: "At the highest allowed level this speaker is only {x} dB above the room noise. Raise the amplifier
    gain for this speaker (or move the mic closer) and repeat the level check." The ladder result is **not** confirmed (no handle for that channel);
  - no correlation → 'ladder-no-signal' (text above).
- **Sudden onset:** between two consecutive checks (0.5 s apart), if the broadband mic rise > gain rise + 6 dB (also from silence, independent of the ambient + 10 dB condition) →
  stop **'sudden-onset'**: "The speaker came on abruptly (+{x} dB within 0.5 s). Is there an amplifier auto-on/standby, a noise gate or an expander in the chain? Disable it, or
  repeat the level check now that it's awake." (The watchdog's +10 dB trip stays as the second line.)
- **Silent at the −50 hold** (no correlation): not an error (normal for quiet chains); info `silent-at-start`, continue the ramp; E-70b decides at −40.
- **(v1.44, AD §40) EC-1 band-limited presence:** the matched filter runs **in the channel's expected band** (stimulus and mic band-filtered: sub 40–120 Hz,
  mains 200 Hz–5 kHz, in general the driver's band); the coherent level C_in comes from the correlation peak. **(v1.134) The identity check ('unexpected-speaker', the sub/mains D rule with its thresholds, and its black-box SB-1 variants incl. 'sub-unverified') is deleted** (owner, 2026-12-25: "IT'S A USELESS FEATURE"); no replacement rule. Presence in the expected band stays.
- **EC-2 slope under noise** (its stop is deleted, v1.135; the slope method choice stays): under `noisy-room`, the slope check runs on the **correlation-peak amplitude** in band (coherent, insensitive to music) instead of on energy.
  If it can't be evaluated (no valid peak), the ramp **holds** at its current level (no further rise) for at most 10 s, then stops with 'noisy-room' ("The rise can't be checked
  while the room is this noisy. Pause the noise and repeat."). Never continue rising unchecked.
- **EC-3 previous-session comparison:** after 'chain-too-quiet', or when the user confirms "I changed the amplifier gain" for a channel, that channel's previous-session reference is
  invalidated; the deviation is shown as info and blocks nothing. The ±6 dB rule otherwise stays (A0).
- **Implementation parameters (v1.51, worker-engine + AE):** ambient = a 2 s silent capture before the program (median of the 0.5 s windows); noisy-room spread = **p90 − p10** of
  0.1 s RMS windows > 6 dB (catches 3 Hz music/speech modulation, not stationary rumble). (The identity D thresholds of v1.51 are deleted, v1.134.) Presence in the expected band; joint step: presence 40 Hz–5 kHz. Correlation: last 2 s + history for a **lag of
  0…1.5 s** (chain latency can exceed 0.5 s), peak/RMS ≥ 15 dB. EC-2 as built: under noisy-room, losing a seen peak stops at once ('holding' → stop) instead of a 10 s hold.
  Sudden onset: broadband (quiet room) or coherent in-band (noisy room), last 0.5 s vs 1 s earlier; a watchdog trip with a rise > gain + 6 dB within 1 s is classified 'sudden-onset'.
- **(v1.57, step (c))** Check windows = one stimulus period L (1.37 s at 48 kHz; 1 s windows gave false non-linearity verdicts in quiet chains), every 0.5 s; the −40 dBFS checks
  (no-signal) trigger on the level at the window's **end**. Chain-gain check: noise-subtracted in-band energy per dB of output, correlation-gated, from ≥ 10 dB above
  ambient; under noisy-room the coherent in-band level instead. The stored reference keeps **both** gains (energy and coherent), so each check compares like with like (the coherent
  gain reads lower by the late-reverb share). Coherent levels from the full-rate envelope evaluated around the coarse peak (±0.05 dB; presence and lag keep the coarse values). Every early-stop candidate gets presence
  and the chain-gain check at its confirmed level.
- **Result fields (v1.45, for the tests):** `r.ok`; `r.code` = the first stopping reason: 'chain-too-quiet' | 'ladder-no-signal' | 'ladder-loud' | 'ladder-peak' |
  'watchdog-tripped' (null if ok); `r.warnings[]` ⊂ {'noisy-room', 'silent-at-start'} (non-stopping); per channel `r.channels[out]` = { verdict: 'ok'|<code>, marginDb (in-band
  P_sig − ambient at the top hold), cInDb, cOutDb (coherent band levels), slopeCheck: 'energy' | 'correlation' (noisy-room, EC-2) | 'holding' (not evaluable, ramp holding),
  confirmed: boolean }. 'sudden-onset' and 'noisy-room' (when stopping) are codes, not warnings.

**E-70e (MUST, v1.74, D-060: ladder below the room noise; live 2026-12-24, AD §65 H1)** **(v1.75, D-060 addendum) A start below the room noise and below audibility is the normal, designed-for case** (careful engineers start too quiet on purpose); every default sim room starts below the noise, and 'late-presence' is an info, never a warning. Supersedes every E-70/E-70b/E-70c/E-90 rule below that judges onset, linearity or the relative watchdog
expectation from **broadband or in-band energy**. Principle: room noise is uncorrelated with our stimulus, so only the **coherent** in-band level C_in (matched filter, E-70c EC-1, lag 0…1.5 s,
expected band) can say anything about our speaker; broadband energy is used only for the absolute mic limits and display.
- **Definitions.** Z = correlation peak / correlation RMS (dB) in the expected band, per check window (one period L, every 0.5 s, E-70c v1.57). A_in = in-band ambient energy of the
  2 s silent pre-capture (median of 0.5 s windows), same band and cal. Margin m = C_in − A_in (coherent, so conservative by the late-reverb share). Coherent level uncertainty
  **e(Z) = 20·log10(1 + 3·10^(−Z/20))** dB (3σ of the peak-amplitude error): Z 15 → 3.7, 20 → 2.3, 25 → 1.35, 30 → 0.8, 40 → 0.26 dB. Processing gain ≈ 10·log10(B_band·T): mains
  200 Hz–5 kHz, 2 s ≈ 40 dB (presence detectable at in-band SNR ≈ −25 dB); sub 40–120 Hz, 2 s ≈ 22 dB (≈ −7 dB), 4 s ≈ 25 dB.
- **(1) Presence state, with hysteresis.** `absent` → `present` when Z ≥ 15 dB in **2 consecutive** checks; `present` → `lost` when Z < 9 dB in **3 consecutive** checks (1.5 s).
  While `absent`: **no** onset, slope or relative-watchdog judgement at all (no broadband, no in-band energy). The ramp continues under the electrical layer (cap, 0.6 dB/s, gate peak
  E90-1, chain attestation, SAFE-2) and the **absolute mic limits** (E-14b (a) peak ≥ −6 dBFS, (b) RMS > −25 dBFS for 300 ms, (d) mic lost/silent; ramp checks peak ≥ −10 dBFS),
  which stay broadband and per render quantum. `lost` while rising → **hold** the level (no rise) up to 10 s; presence back → continue; else stop 'noisy-room' (E-70c EC-2 text) [the hold and this stop deleted, v1.135].
  Never rise while `lost`.
- **Relative watchdog E-14b (c)** (> expected + 10 dB, broadband): active only while `present` **and** m ≥ +10 dB (our speaker dominates the broadband level); otherwise suspended.
  Safe because a chain-gain jump is correlated with our stimulus and is caught by the coherent onset rule within ≤ 1 s, and the absolute limits bound the room either way.
- **(2) No signal.** At −40 dBFS (window end) still `absent` → do **not** stop; extend the correlation window to **4 s** (+3 dB processing gain) and continue. **Stop 'ladder-no-signal'
  if still `absent` at −35 dBFS** (window end; binding overshoot ≤ −35 + 0.7 dB as E-70b). −35 = the end of the unattested region: nothing undetected is ramped into attested levels.
  (The identity check is deleted, v1.134.)
- **(3) Once present: coherent only, SNR-dependent tolerance.**
  - **Slope:** compare C_in of the current window with the window ΔG earlier, ΔG = 6 dB while either Z < 30 dB, else 3 dB. Verdict only if both Z ≥ 20 dB (else no verdict, ramp
    continues). [stop deleted v1.135; the verdict stays data for the confirmation] Stop 'ladder-nonlinear' if ΔC ∉ [ΔG − 2 − e(Z₁) − e(Z₂), ΔG + 2 + e(Z₁) + e(Z₂)].
  - **Sudden onset (coherent)** [deleted v1.135]: between checks 0.5 s apart, ΔC > ΔG + 6 + e(Z₁) + e(Z₂) → 'sudden-onset'. **Emergence rule:** a transition `absent` → `present` with m ≥ +10 dB
    while the gain rose ≤ 3 dB since the last `absent` check → 'sudden-onset' (the speaker jumped from undetectable to well above the room; a smooth chain emerges far below the room
    for mains, near it for the sub). Not applied if `present` already at the first check of the program (a loud chain at −50 is normal).
  - Chain-gain-changed (v1.57) and the early stop at m ≥ +30 dB (E-90 CC20-3) use the same coherent C_in and m. Broadband sudden-onset (v1.51 "quiet room") is **removed**.
- **(4) Verdict and wording at the confirmed level** (early stop or top):
  - m ≥ +30: OK (as now).
  - +20 ≤ m < +30: OK, info **'low-margin'**: "{driver} reaches {m} dB above the room noise at {L} dBFS (the room is loud compared with this speaker). The measurement works; use {B} blocks
    for full accuracy." B = smallest value with m + 10·log10(B/B_plan) ≥ 30, rounded up to the next allowed block count, capped at the maximum.
  - +10 ≤ m < +20: OK, warning **'low-margin'** (same code, severity warning): "… only {m} dB above the room noise. The measurement still works but will be noisier, especially in the bass: use {B} blocks
    (a longer measurement) for full accuracy. A closer mic or more amplifier gain would also raise the margin."
  - m < +10 (present): 'chain-too-quiet' (E-90 text, unchanged; not confirmed).
  - Info **'late-presence'** if the first `present` check was above −40 dBFS: "The test signal only became detectable at {L} dBFS because the room is louder than this speaker at low
    levels. That's normal; the check continued safely." Replaces 'silent-at-start' (kept as an alias).
- ⚑ **(v1.114, consolidated with AD §112; supersedes LC-1/LC-2 and the v1.112 text) 'checks-stalled':** while a ladder or measurement programme **expects checks**, no completed check within **2 check intervals (≈ 1 s)** → holdAt(the last checked level) at once (lower/hold only) and a **latched STOP**, reason 'checks-stalled'; the sequence attestation ends. The timer is independent of the analysis chain (outside its promise/callback path). 'Expects checks': ladder programmes for their whole duration, incl. the joint step; measurement programmes from the start of the ramp until every channel's position check (E-94) is done. After that the steady part is guarded by E-14b (a)–(d) and the WS-A rule (a failing check → stop), not by the stall timer. Never resume after a stall; the user repeats the step. UI callbacks are called guarded (an exception in a callback never ends the checks). Live case: a UI callback threw on Main R's second ramp call, the checks died, and the programme ramped −50 → −35 with only the per-quantum watchdog.
- **Result fields:** per channel add `presenceAtDb` (level of the first `present` check), `zDb` (at the confirmed level), `marginDb` = m (coherent); `slopeCheck` ∈ {'coherent', 'no-verdict',
  'holding'}; warnings ⊂ {'noisy-room', 'low-margin', 'late-presence'}.
- **Sim cases (QE, D-060; all at 48 kHz, mains band unless stated; room = pink-ish LF rumble 20–80 Hz, 1–3 Hz amplitude modulation, broadband p90−p10 ≥ 10 dB over 1.5 s, plus an in-band
  floor A_in):**
  - **L1 (owner replay):** at −50 in-band m = −20 dB (the live data: coherent −80.7 at −35), rising 1:1 with gain → m +10 at −20 → expected: no stop, presence by ≤ −45, confirmed
    −20, 'low-margin' warning, 'late-presence' only if presence > −40. Also with m(−50) = −15 → confirmed at −20 with m +15.
  - **L2 (room transient):** uncorrelated broadband burst +20 dB for 0.3 s during the −50 hold and again at −45 (below −25 dBFS RMS / −6 peak) → no stop. Same burst above −25 dBFS RMS for
    ≥ 300 ms → watchdog stop (absolute limit still works).
  - **L3 (amp auto-on):** (a) the amp is in standby (no output) until −45, then wakes with m = +15 dB → 'sudden-onset' via the emergence rule; (b) a +12 dB chain-gain step while
    `present` with Z ≥ 25 dB → 'sudden-onset' (coherent; threshold ≈ ΔG + 6 + 2.7 ≈ 9 dB).
  - **L4 (wrong speaker):** deleted with the identity check (v1.134).
  - **L5 (dead path):** no speaker, L1 room → 'ladder-no-signal' at −35 (+0.7), never earlier, never a sudden-onset/nonlinear stop.
  - **L6 (compressor):** 3:1 above −30 dBFS output in a chain with m ≥ +20 → 'ladder-nonlinear' before −25.
  - **L7 (flicker):** Z oscillating 12…18 dB → no stop, rise holds while `lost`, continues when `present`; stop 'noisy-room' only after 10 s continuously lost.
  - **L8 (sub):** sub band, m(−50) = −5, L1 room → no false stop; presence detected.
  - **Regressions:** loud chain (m(−50) = +25): early stop at +30 unchanged; quiet room (no rumble): all E-70c behaviour unchanged except that onset/slope are now coherent.
- **(v1.78, team-lead, live calibration 2026-12-24: Main L m −9.5 at −35, ≈ +5.5 at −20) Confirmation is Z-based; m is no gate.** Confirm a channel at its final level (early stop at m ≥ +30, or the top) iff (a) `present`, (b) [identity: deleted v1.134], (c) ≥ 1 coherent slope verdict passed (ΔG ≥ 6 dB, both Z ≥ 20), (d) Z ≥ 25 dB at the confirm level; otherwise 'chain-too-quiet' (text unchanged). m only drives 'low-margin': ≥ +30 none; +20…+30 info; < +20 warning with B = smallest count with m + 10·log10(B/B_plan) ≥ 30, capped at the maximum; if capped, append "Even the maximum number of blocks won't reach full accuracy; the measurement's grade shows which parts are reliable (usually the low end of this speaker's range is noisiest)." Rationale: m predicts measurement noise, which the measurement grades itself (Q10); the ladder's safety jobs (presence, linearity) depend on Z (mains: Z ≈ m + 40 dB, so m +5.5 → Z ≈ 45, e ≈ 0.15 dB). Electrical layer and absolute mic limits unchanged. Supersedes the +10 confirm condition of E-70c/E-90 ('chain-too-quiet' if < ambient + 10) and the (4) table above. **Open follow-up:** in measurement programs the E-14b (c) expectation from a room-dominated P_c (m < +10) can false-trip on room swings → expectation max(P_c, room p95) + 10 (to rule).
- **(v1.126, BUG-120)** The energy early stop (E-90 CC20-3: in-band P_sig ≥ ambient + 30) fires **only where the v1.78 confirm gate can pass**, i.e. after a passed coherent slope verdict or at m_coh ≥ +30; otherwise the ramp continues within every limit (the coherent early stop, SPL target, hearing maximum and mic headroom are unchanged). Reason: a reverberant tail adds energy but no coherence, so at the start hold energy m ≥ +30 while m_coh < +30 and no slope verdict exists yet, and the held level was refused ('chain-too-quiet'). The energy stop stays (rather than a coherent one) because the reverberant energy is real signal for the measurement's SNR. chain-too-quiet names the judged (held) level.
- **(v1.79, worker-engine sim)** Band-relative thresholds: PG = 10·log10(B_band·T); sub (40–120 Hz) uses a **4 s** coherent window for every check once present (attribution at window centre − D); **Z_slope = min(20, PG − 5)**, **Z_confirm = min(25, PG − 5)** (mains 2 s: 20/25; sub 4 s: measured clean ceiling Z 19.5–21.8 (signal-limited: the band-limited correlation's own sidelobes and room tail), so **sub Z_slope = Z_confirm = 16.5** = lowest clean value − 3; e(16.5) = 3.2 dB, slope tolerance ±8.4 dB at ΔG 6: a coarse linearity check, acceptable for subs because runs never exceed the confirmed level). Condition (c) of v1.78 is **waived when m ≥ +30** at the confirm level (runs above the confirmed level are refused, so nothing plays louder than where the chain was observed). Coherent onset has **no m precondition**: judged when both windows are present with Z ≥ Z_slope, threshold ΔG + 6 + e(Z₁) + e(Z₂); the emergence rule keeps m ≥ +10. (v1.81) Emergence gain allowance = 3 dB + the ramp over one coherent window (0.6 dB/s × T: mains +1.2, sub +2.4 dB); a smooth sub emerges near m ≈ −7, so it stays ≥ 11 dB short of +10 within 5.4 dB. Slope tolerance ±(2 + e(Z₁) + e(Z₂)) confirmed.
- **(v1.77, AD §68 EE-1…EE-4)** **EE-1 scope:** the absent/low-margin suspension of E-14b (c) and every other E-70e relaxation applies **only to ladder programs**, bound by the engine (branded ladder handle / program provenance), never a caller flag. Measurement, verify, preview, live TF and continuations keep (c) unconditionally; a gate without the ladder suspension keeps (c) on. Tests: a measurement program with a +12 dB chain step still trips (c); a non-ladder provenance can't obtain the suspension. **EE-4 hold bound:** cumulative hold (while `lost`) per channel ≤ **20 s** (single hold ≤ 10 s as above); reaching it → stop 'noisy-room' (never an internal error). Ladder program length ≤ (cap − floor)/0.6 + 20 s hold + decision hold (D + L + 0.1 s) ≈ 50 + 20 + 3 = 73 s at strict, within maxDurationS 120 s and the 180 s total; ladder holds don't occur in measurement preambles (EE-1), so maxPreambleS (63 s) is unaffected. L7 extended: repeated flicker until the 20 s bound → 'noisy-room' just before it. **EE-2 test:** QE measures the Z distribution with the speaker muted in the L1 room, ≥ 1000 windows, both bands (mains, sub), 2 s and 4 s windows; expected max ≈ 13–13.5 dB over 0…1.5 s lags; the false-present rate with 2 consecutive checks must be ≤ 10⁻⁴ per check. **EE-3:** an emergence to 0 < m < +10 is not an onset (documented, accepted).

**E-92 (MUST, v1.82, D-062: einmessen must work in a normal, noisy room) Audit of every acoustic rule.** Principle: uncorrelated room events (doors, voices, traffic, HVAC, bumps) never stop a
program and never fail a channel; they may only lower a grade, cost averaging time or cause blocks to be re-taken. Acoustic stops only from **stimulus-correlated** evidence, plus one absolute
last resort far above normal room events. Status: **R** = needed before today's rerun (ladder + one Main L measurement), **A** = after. Every conversion of E-14b is a safety change: AD review required (supersedes AD EE-1 "(c) unconditional" by a coherent (c), not by removal).
- **(v1.83, AD §78, team-lead) STATUS: W-a/W-b/W-c, chain-gain coherent-only and the M-2 interim are DEFERRED** (none ships for the 2026-12-24 rerun; E-14b stays as is). With operator-only attestation the audio-thread watchdog is the only fast guard; a −10 dBFS/1 s backstop would let a Tops fader at 0 dB (≈ 400 W) run ≥ 1 s; coherent measures under-read distortion and clipping. The later version must include: **R-1** a chain-check attestation with live follow-up; **R-2** a fast audio-thread backstop at ≤ the mic level corresponding to the weakest confirmed driver's Pe_max (per rig) instead of the fixed −10/1 s; **R-3** a broadband-minus-coherent distortion stop once m ≥ +10; **R-4** mic peak/clipping stays a stop (W-a demotion withdrawn). The table below is the target design, to be revised with R-1…R-4 before it is built.
- **Coherent safety level** C_bb = coherent level of the playing stimulus at the mic, 40 Hz–5 kHz (per channel and power-summed over channels; matched filter as E-70c/E-70e, check cadence 0.5 s, window 2 s; sub band 4 s), reported conservatively **+3 dB** (late-reverb share not seen by the coherent estimate).
- **Absolute last resort (new):** broadband mic RMS > **−10 dBFS for 1 s** (≈ 102 dB SPL with the UMIK-1; ≈ 15 dB above the old −25) → stop 'mic-overload-room'. Far above normal room events, which are short or quieter.

| # | Rule today | Trippable by the room? | Ruling | When |
|---|---|---|---|---|
| W-a | E-14b (a) mic peak ≥ −6 dBFS → trip | yes (bump, clap, door near the mic) | **demote**: peak is a per-block quality flag (clipping ≥ 0.99 FS → that block rejected, E-92 M-2); no stop. Safety is covered by W-b' and the last resort | R |
| W-b | E-14b (b) broadband RMS > −25 dBFS / 300 ms → trip | yes (voice near the mic, door slam) | **convert**: C_bb + 3 dB > −25 dBFS → trip (our signal too loud); plus the absolute last resort | R |
| W-c | E-14b (c) broadband RMS > expected + 10 dB → trip | yes (any +10 dB room swing when the speaker doesn't dominate) | **convert**: coherent C per channel > expected coherent (ladder's coherent gain × run level) + 10 dB → trip; for all programs (ladder after presence, measurement, verify, preview, live TF). Broadband (c) removed | R (single-channel programs); A (multi-channel Hadamard coherent per channel) |
| W-d | E-14b (d) mic lost/silent | no (a room can't make the mic silent) | **keep** | — |
| L-1 | ramp checks mic peak ≥ −10 / RMS > −25 | yes | as W-a / W-b | R |
| L-2 | broadband sudden-onset, energy slope | yes | already removed (E-70e) | done |
| L-3 | E-70e coherent onset/slope/chain-gain-changed | no (coherent) | **keep**; chain-gain-changed: coherent only (drop the energy variant, v1.57) | R |
| L-4 | 'noisy-room' stop when presence is lost (hold 10 s / 20 s) | yes (very loud room masks presence) | **demote**: hold and show "waiting for the room to quiet down", resume automatically; at the program time limit end **unconfirmed, info 'room-too-loud-retry'** (retry button), not an error | A |
| L-5 | 'ladder-no-signal' at −35 | yes, if a room event masks presence at −35 | **convert**: no-signal only if absent **and** the in-band room level in that window ≤ A_in + 6 dB; otherwise hold (counts to the hold budget) | A |
| L-6 | 'chain-too-quiet' from Z at the confirm level | yes (an event lowers Z in the decision window) | **convert**: use the **max Z** over the decision hold; if below threshold and the room level is elevated (> A_in + 6 dB), extend the hold ≤ 10 s | A |
| L-7 | ambient A_in from a 2 s pre-capture | yes (an event inflates A_in) | **keep** (median already); it only changes m (wording, block count), never a stop | — |
| L-8 | joint step slope on broadband | yes | **convert** to the power sum of the channels' coherent levels | A |
| M-1 | measurement: watchdog trip → measurement invalid | yes (via W-a…W-c) | follows W-a…W-c | R |
| M-2 | grade: clip ≥ 0.99 FS → invalid; peak ≥ −1 dBFS → poor | yes (bump) | **convert** to block-wise (below); interim for the rerun: clipping/near-clipping only lowers the grade to 'poor' (take kept, not invalid) | R (interim), A (block-wise) |
| M-3 | block-to-block σ², Q10, lag spread, E-26 slip test (→ unverified, excluded from designs) | yes (one burst block inflates σ² and lags, or makes the slip test inconclusive) | **convert** to block-wise robustness (below) | A |
| M-4 | E-25 correlation validity; clock discontinuity; capture gap | no (correlated / technical) | **keep** | — |
| V-1 | F-114 verify plausibility at −50 (mic 1/3-oct vs predicted, ≥ 3 bands > 6 dB → implausible) | yes (a burst raises bands) | **convert**: plausibility on the **coherent** spectrum (cross-spectrum with the played signal); 'inconclusive' bands as today | A |
| V-2 | verify ladder / verify measurement | as L / M | as L / M | A |
| T-1 | live TF: E-52 averaging, γ², delay; E-51 slip detection | display only; a burst biases the running average | **convert**: frame rejection (frame residual > median + 10 dB over the last 16 frames → frame skipped, counted); stops only via W-* | A |
| P-1 | preview: E-14b during playback | yes (via W-*) | follows W-* (coherent with the rendered source) | A |

- **Block-wise robustness for measurements (M-2/M-3, A):** per block b, after the first separation: residual R_b = Y_b − Σ_c (σ-signed) X_c·H̄_c, in 1/3-oct bands over the correction band. Block **disturbed** if any band of R_b exceeds the median over blocks by > max(6 dB, 4·MAD), or the block contains a clip (≥ 0.99 FS). Disturbed blocks are **rejected as a whole** (a burst in one segment corrupts the Hadamard separation of the whole block); H̄, σ², lags, drift fit, the E-26 slip test and Q10 use the accepted blocks only. **Re-take:** if k blocks were rejected and the program budget allows, append k replacement blocks at the same level (sample-exact Extend, no new ramp), at most B extra; repeat the test on the new blocks. **Mean, not median**, over accepted blocks (the complex median is biased and inefficient for Gaussian noise; rejection handles the outliers). Results: per-block flags, `blocksRejected`, `blocksRetaken`. If fewer than 2 blocks remain accepted: take graded on what remains (B = 1 rules) with info 'room-disturbed'; 0 accepted → info 'room-too-loud-retry', never 'invalid'.
- **Sim cases (QE):** N1 door slam (0.3 s, +30 dB broadband, peak −3 dBFS) during the ladder ramp and during block 2 of a measurement → no stop; block 2 rejected and re-taken; H within ±0.2 dB of the clean run. N2 a voice 0.5 m from the mic for 5 s (85 dB SPL, broadband −27 dBFS) → no stop. N3 our chain +12 dB step mid-measurement → coherent W-c trip. N4 our signal too loud (C_bb > −28) → W-b' trip. N5 sustained 1.5 s at −8 dBFS broadband → last-resort stop. N6 the owner room (LF rumble ±10 dB) through a full Main L measurement → no stop, grade from Q10.

**E-93 (MUST, v1.85, GOAL "one successful Main L measurement", PM 2026-12-24) Minimal loudness stop, mic plausibility, block-wise robustness.** The fast guards (E-14b (a)–(d) as built, AD R-2/R-4) are **unchanged**; nothing here suppresses, delays or reinterprets a watchdog trip.
- **(v1.86, AD §84 LS/MP/BR, worker-engine proposal) Revisions to E-93 — these win over the text below:**
  - **(1) Loudness stop = an additional stop only (LS-1…LS-4):** stop rising at the first of (a) coherent in-band SPL ≥ targetSplDb (default 75; option capped at 85, 81 with a provisional cal) — only with a plausible cal (E-80 SPL available and no 'mic-reads-low'); band = the presence band (mains 200 Hz–5 kHz, sub 40–120 Hz), Z, no reverb allowance; (b) m ≥ +30 (in every mode; the only target without a plausible cal, LS-2); (c) the top min(planned + trim, cap, SAFE-2). The 'm ≥ +20' extension of (a) is **dropped** (no rising past the target). Via the existing early-stop path, HOLD-1 unchanged (LS-3). limitedBy = {code:'target-spl', splDb, targetSplDb} | {code:'margin', marginDb} | existing. Confirmation stays Z-based.
  - **(2) Mic plausibility is safety-relevant (MP-1…MP-4):** offset d from the **self-noise test** (d = selfNoiseHfDbfs − measured 10–16 kHz idle level); not from the ladder's coherent gain (that can't tell a low mic from an amp turned down). d ≥ 6 dB → 'mic-reads-low' and E-14b (a)/(b) **tightened by min(d, 15) dB** for the session (−6 → −6 − d peak, −25 → −25 − d RMS); fallback test only (dB(A) < 22, d unknown) → tightened by **15 dB** (v1.89, team-lead: **v1.90: while the mic unit has no measured selfNoiseHfDbfs, the 15 dB tightening applies unconditionally, together with relative mode (no SPL target)** (v1.89 had < 28 dB(A)); once the unit's hiss is measured, test (i) takes over) (v1.88: 15, not 10; a real low-level run stayed well below the tightened limits, no false stop). Also relative mode in both cases. No refusal above −35 (D-061). **R9:** the measured selfNoiseHfDbfs of a mic *unit* is unit data in the local mic/cal profile, not a code constant; code holds only a per-model default (none yet → test (i) off until the committed mic fixture's unit is measured). A high reading never loosens anything (MP-3). Text names the effect (MP-4). Worker-engine's unweighted 20 dB SPL / −95 dBFS thresholds are not used (unweighted room levels are LF-dominated and catch nothing).
  - **(v1.113, recheck after the E-80 S_nom fix)** The 'mic reads low' suspicion of 2026-12-24 rested on the ≈ 9 dB error in E-80, not on the mic (the UMIK-1 has no input volume; REW agrees within the constant). With the corrected offset, room readings rise by ≈ 9 dB. The room fallback thresholds stay (< 22 dB(A) warning, 22–28 info): real rooms rarely read below 22 dB(A), and with the old offset every quiet room would have tripped them. The unconditional 15 dB MP-2 tightening stays until a unit hiss value is measured (decided); BS-1 applies in addition once the cal is valid; after the hiss value: BS-1 only. The 4 dB provisional SPL margin stays until a calibrator verification (whether the resolved sign, v1.109, allows a smaller margin is the AD's call).
  - ⚑ **(v1.111, AD §111 BS-1) SPL-derived (b) bound, required before any unit hiss value is set:** with a valid cal for the current gain (splStatus 'provisional' at AGain 18, or 'verified'), E-14b (b)_eff = **min(−25 − tightening, dBFS(the venue profile's hard stop − 4 dB))**, dBFS(x) = x − the E-80 offset; room profile: 95 − 4 = 91 dB SPL → ≈ −35 dBFS for a typical UMIK-1 file (offset ≈ 125…126 dB). Only tightens, never above −25. Without a valid cal (none, 'provisional-gain', 'unsupported-gain'), the MP-2 tightening stays. The mic-headroom stop (1b) follows (b)_eff − 6 dB.
  - **(1b) Mic-headroom stop (v1.90, all modes):** the ladder also stops rising (an additional stop, LS-1) when the broadband mic RMS over the check window (one period) reaches **the active E-14b (b) threshold − 6 dB** (−31 dBFS normally; **−46 dBFS** with the 15 dB tightening); limitedBy {code:'mic-headroom'}. Check for a correctly reading mic under the tightening: room + 30 in-band coherent ≈ 60–70 dB SPL in a 30–40 dB(A) room, broadband incl. the rest of the band and the reverb share ≈ +3…+5 dB → ≈ −51…−41 dBFS (the E-80 offset of that time, ≈ 116 dB): the upper end would come within 1 dB of the tightened −40 and louder rooms would false-trip, hence this stop. Peaks stay clear (crest ≈ 13 dB: −46 RMS → ≈ −33 peak vs −21). Example: a quiet chain whose mic reads ≈ −60 dBFS at the cap stays far below it, so the stop doesn't bind there.
  - **(3) Block robustness (BR-1…BR-4, only if green in time):** E-14b (a)/(b)/(d) unchanged, a trip stops (BR-1); in measurement programs (c) stays broadband with expected = max(P_c, room p95 of the ladder's ambient) + 10 dB (BR-2); rejected blocks counted and shown; after re-take 1 accepted → saved, graded on B = 1 with note; 0 accepted → refused, nothing saved (BR-3); **BR-4 (v1.87, AD §86): before any rejection**, compare each block's coherent per-channel gain (C_in / played level) with the accepted blocks; a change beyond ±(1 dB + e(Z)) in the same direction across the channel's band → stop **'chain-changed-during-run'**, take invalid, **never a re-take** (a fader/knob step or a limiter also leaves a large residual and must not be repaired away). Only blocks whose coherent gain is consistent may be rejected as bursts.
- **(1) Ladder loudness stop (minimal D-063).** The ladder stops rising at the **first** of:
  - (a) **SPL mode** (only if SPL is available per E-80 **and** (2) raised no 'mic-reads-low'): coherent in-band SPL (Z, the driver's band, E-70e C_in + E-80 offset) ≥ **75 dB SPL** and m ≥ +20;
  - (b) **relative mode** (no SPL, or (2) warned): m ≥ **+30 dB** (X = 30, = today's CC20-3; unchanged behaviour);
  - (c) in SPL mode also m ≥ +30 (enough margin at a lower loudness: stop, quieter is fine);
  - (d) the electrical limit min(cap, SAFE-2, planned + trim) → stop there, outcome 'electrical-limit' (E-70e/v1.78 Z-based confirmation and 'low-margin' apply);
  - (e) hearing maximum in SPL mode: coherent total SPL + 3 dB ≥ 85 (81 with a provisional cal) → stop, outcome 'hearing-limit'.
  Outcome field `stopReason` ∈ {'target', 'margin', 'electrical-limit', 'hearing-limit', <stop codes>}. Confirmation stays Z-based (v1.78–v1.80). SPL never raises any dBFS value.
- **(2) Mic plausibility ('mic-reads-low', warning; never a block).** From the idle-room capture (10 s, E-61, before any sound), two tests; either one → warning:
  - (i) **self-noise test (primary):** the mic's own hiss sets a floor no real input can go below. Per mic model, a constant `selfNoiseHfDbfs` = the measured 1/3-oct level sum over 10–16 kHz with the input volume at maximum in a quiet room (to be measured once by the QE on the owner's UMIK-1, read-only, no sound; until measured: test (i) off). Warning if the idle 10–16 kHz level < selfNoiseHfDbfs − 6 dB (input attenuated after the capsule, e.g. the macOS input volume below maximum). Estimated attenuation x = selfNoiseHfDbfs − measured.
  - (ii) **room test (fallback):** idle broadband ≈ dB(A) (from the cal) < **22 dB(A)** → warning (quieter than almost any real room and than most measurement mics' self-noise). 22–28 dB(A): info "very quiet room, or the mic reads low".
  - Wording rule (UX words it): name the likely cause and the fix, then the consequence: "Your mic seems to read about {x} dB too low (its own background hiss is quieter than this mic model produces). Check its input volume: on a Mac, Audio MIDI Setup → {mic} → input volume at maximum. Until then einmessen measures relative to the room, not in dB SPL." For (ii) without x: "…reads quieter than almost any real room…".
  - Effect: SPL mode off for the session (relative mode), SPL readings shown with "may read low"; no stop, no grade change.
- **(3) Block-wise robustness of measurements (E-92 M-2/M-3, revised under R-2/R-4).** Post-hoc, on the recorded data; the watchdog still ends a program on its own triggers (a loud burst that trips E-14b stops as today, R-4).
  - **Burst test per block:** residual r(t) = y(t) − Σ_c σ·(x_c * h̄_c) after the first separation; band 200 Hz–8 kHz (excludes LF rumble, which is ordinary noise for the averaging); 50 ms frames; a frame is a **burst** if its residual energy > the median frame energy of the whole run + **12 dB**. A block containing a burst frame (in any of its segments) is **disturbed**.
  - **Band-outlier test** (only for B ≥ 3): per 1/3-oct band in the correction band, block residual energy > median over blocks + max(6 dB, 4·MAD) → disturbed.
  - Disturbed blocks are **rejected whole** (one disturbed segment corrupts the Hadamard separation of the block for every channel). H̄, σ², lags, the drift fit, E-26 and Q10 use accepted blocks only; mean over accepted blocks (not a median).
  - **Re-take:** k rejected → append k blocks at the same level as a sample-exact continuation of the periodic sequence (no new ramp, no level change), at most B extra and within maxDurationS (120 s) and the 180 s total; the new blocks get the same tests. Clipping is not handled here (it trips E-14b (a) first, R-4).
  - Outcome: < 2 accepted blocks after re-take → graded on what remains (B = 1 rules) with info 'room-disturbed'; 0 accepted → info 'room-too-loud-retry'; **never 'invalid' from the burst test alone**. Result fields: `blocksRejected`, `blocksRetaken`, per block `{ disturbed, reason: 'burst' | 'band-outlier', tS }`.
- **Dress-rehearsal room (QE, gate before the next live call):** E-70e L1 rumble; quiet start m(−50) = −20; mic self-noise added **before** a −15 dB input attenuation (mic reads 15 dB low); a door burst 0.3 s and a voice burst 3 s (200 Hz–4 kHz), specified **in real level** (before the mic's −15 dB attenuation): door peak −12 / RMS −30 dBFS, voice RMS −32 dBFS, i.e. below the E-14b triggers in real SPL; the mic then reads them 15 dB lower (−27/−45, −47), below the tightened triggers (−21 peak / −40 RMS) (v1.87, AD §86). Expected: 'mic-reads-low' warning (test (i), x ≈ 15), relative mode, ladder confirmed (Z-based, low-margin), measurement completes with blocks 2 and 3 rejected and re-taken, H within ±0.3 dB (1/6 oct, 200 Hz–10 kHz) of the clean run, result card with grade, low-margin and mic-low notes. A control run with the door burst at peak −3 dBFS → E-14b stop (R-4), as intended.

**E-94 (MUST, v1.91, M6 plan S2) Joint step and multi-position measurement.** Speaker/hearing-protection parts (marked ⚑) go to the AD; the rest is method.
- **Joint step (completes E-70a RA-1, E-90 CC20-4, E-70e/E-92 L-8).** After every channel of the set is confirmed singly:
  - ⚑ All channels ramp **together** to **their own run levels**, starting where the governor's allowed-start rule says (v1.93, AD JS-1): **under strictRamp from the floor** (−50 − 10·log10 n per channel, RA-7); only under the 'at the rig' box per RA-1 (S_conf,single − 10·log10 n). A faster joint start would loosen D-050 and is not part of E-94. Then (confirmed + trims, ≤ confirmed), ≤ 0.6 dB/s, then the HOLD-1 hold; each channel plays its own uncorrelated stimulus.
  - **Judged per channel, coherently:** each channel's matched filter on its own stimulus (they are uncorrelated, so the per-channel coherent levels separate), presence/slope/onset per channel with the E-70e rules and band-relative Z thresholds (v1.79/v1.80; sub 4 s). No identity check (deleted, v1.134). Expected per-channel coherent level = its single-channel coherent gain × the joint level; a per-channel deviation beyond ±(2 + e(Z₁) + e(Z₂)) dB → stop 'joint-nonlinear' naming the channel (catches a shared amp or limiter that compresses only when several play).
  - ⚑ **Mic headroom:** the E-93 (1b) stop applies to the broadband mic RMS of the **sum** (≈ +10·log10 n above a single channel). If it binds, every channel's run level is lowered by the same excess (keeps the balance); outcome limitedBy 'mic-headroom' for the set.
  - ⚑ Watchdog (c) expectation = power sum of the channels' P_c scaled to their levels (E-14b v1.15, unchanged; E-93 BR-2 p95 floor in measurement programs).
  - **Confirmation:** the set is confirmed iff every channel passes; the handle covers that channel set at those levels (RA-1).
- **Multi-position measurement.**
  - **Ladder once per session** (normally at the MLP), valid for all positions of the pattern while the handle is valid (devices/routing/policy, raise-only trims, E-90 v1.56; no time limit, v1.115). Re-run when the handle becomes invalid, or when a position check (below) says so.
  - **One run per position** containing all drivers (≤ 7, one recording, the timing reference included, E-07); same run levels at every position (H divides them out anyway, E-90 v1.54).
  - **Before each position's run:** the user confirms "mic at P{k}, nobody touching it"; 2 s ambient capture (A_in, E-70e) as today; then the program with strictRamp (default) or, with the "I'm at the rig" box, the 50 ms fade to the confirmed level.
  - ⚑ **Position check (first 2 s after the level is reached):** per channel, coherent level vs the ladder's expectation scaled to this level. **> +6 dB** → info 'position-louder' ("P{k} is {x} dB louder for {driver} than where the level check ran; fine, but if you moved much closer to a speaker, re-run the level check"); **> +10 dB** → E-14b (c) trips as today (stop). **< −10 dB** → info 'position-quieter' (lower margin; more blocks). **(v1.93, AD PC-1) Quieter positions tighten (c):** after the 2 s check, if the channel's coherent level is Y dB below the ladder-scaled expectation with Z ≥ Z_confirm, the (c) expectation is lowered by max(0, Y − e(Z)) for the rest of the run (tighten only, never raise; the BR-2 room-p95 floor stays). Z below Z_confirm → keep the ladder expectation, info 'position-unverified'.
  - **Quality per take** as E-37/E-93 (Q10, block robustness when built); takes graded independently; F-120…F-123 for the design (verified only, ≥ 3 positions, 5–7 recommended, MLP flagged, bass cluster ±10 cm per the pattern).
  - **Timing across positions:** each take has its own timeRefS (E-34a); designs use t0S − timeRefS per take (F-02), so arrival differences between positions are legitimate and kept.
  - ⚑ **(v1.94, worker-engine rehearsal fault: +12 dB chain step inside the measurement ramp)** (1) The position check's > +10 dB rule is a **coherent real-time stop** 'position-much-louder' (classified as (c)); broadband (c) cannot see such a step when m is small. (2) Post-analysis **'chain-changed-since-ladder'**: per channel, the steady part of the recording evaluated with the ladder's own matched filter (presence band: mains 200 Hz–5 kHz, sub 40–120 Hz; like-for-like, not Σ|H|²|X|², which includes the reverberant energy) vs the ladder's coherent prediction at the played level; above **T = 3 dB + e(Z_ladder) + e(Z_meas)** at the ladder position (MLP), **T = 10 dB** elsewhere → take 'invalid' and the sequence attestation ended; below −T → warning only. Known limit: a +6…+10 dB chain step at a non-MLP position is indistinguishable from the position. Also (v1.94): the drift-estimation band of a channel with a stimulus HP starts at hpHz/1.5 (E-03b valid band), avoiding noise amplification in the stop band ('no-valid-drift-channel'). (v1.99) The same applies to the **E-26b pair-slip lags**: their whitened band starts at channel 0's E-03b valid band, max(kLo, hpHz/1.5) (otherwise every take with a stimulus HP came out 'unverified').
  - ⚑ **(v1.95, AD §91)** 'position-much-louder' stops via the **normal stop path** (latched, attestation cleared), not a flag. **PS-1 (required for S2/S3, levels up to −20):** the same coherent comparison also runs **during the measurement ramp** (strictRamp preamble), every check (0.5 s), against the ladder expectation scaled to the scheduled envelope (window-centre attribution, v1.58), once the channel is `present` with Z ≥ Z_slope; stop 'position-much-louder' if the coherent level exceeds it by > **10 dB + e(Z)**. While `absent` during the ramp: no judgement (absolute limits only), as in the ladder.
  - **(v1.108, cost) Narrow search for the measurement watches (position check, PS-1, not the ladder):** once a channel's arrival D is known, every 4th check (2 s) runs the full 0…1.5 s search and stores the correlation RMS; the checks in between search the peak only in [D − 5 ms, D + 0.1 s] and use Z = peak / the **stored full-range RMS** (a narrow-range RMS includes the IR's own tail and under-reads Z). A peak at the edge of the narrow window, or a drop of Z by > 6 dB → full search at once. A stale denominator can only over-estimate Z after a room-noise rise, which makes the tolerance e(Z) tighter (more stops, never fewer).
  - **(v1.92) chain-gain-changed is ladder-only and position-bound** [deleted v1.135]: it runs only in the ladder, and the ladder runs **at the MLP**, the spot where the stored reference was recorded (repeatable to ≈ ±1–2 dB); position runs never evaluate it (only (c) and the position check). A 3 dB-closer position → no stop, no re-ladder. Re-ladder only as recovery after a (c) trip; whether it may run under the same sequence attestation (US-020) is a process decision (levels stay ≤ confirmed, raise-only).
  - **Moving the mic between runs is the only allowed movement;** movement during a run shows as lag spread (E-37a caps) and, if large, as a slip-test verdict.

**E-95 (MUST, v1.91, M6 plan S3, D-063; architecture §15) SPL target and mic-vs-mic calibration.**
- **SPL target (full).** Builds on E-93 (1)/(1b); hearing parts ⚑ go to the AD.
  - Target metric: coherent in-band SPL per driver, Z, the driver's presence band (mains 200 Hz–5 kHz, sub 40–120 Hz), E-80 offset; no reverb allowance on the target.
  - ⚑ Hearing limits apply to the **total**: power sum of the playing channels' coherent levels **+ 3 dB** (late-reverb share). Venue profiles (architecture §15.8): **room 85 / 95** (default), **hall 95 / 105**, **large 100 / 110** (max target / hard stop), code-held **absolute ceiling 115 dB SPL**; with a provisional cal all limits **− 4 dB** (the sign uncertainty 2·|SensFactor| of OI-1, resolved in v1.109, + ≈ 1 dB cal tolerance), with a verified cal − 1 dB. Profiles above 'room': owner/operator only, never agents, hearing notice at every start, never persisted. Louder profiles are unavailable until the conditions of architecture §15.8 hold (cal valid at the current mic gain; AD R-1/R-2).
  - Targets: default 75 per driver; option range 60 … the profile's max target. Relative mode (no SPL, or 'mic-reads-low', or no measured hiss yet, E-93 v1.90): room + 30 (aboveRoom), migration default 30.
  - Rule (c) and every acoustic stop stay in coherent dBFS (the SPL offset cancels); SPL is display and target only; no SPL path raises a dBFS value (property test).
  - **(v1.122, owner) The REW cross-check is removed from the product** (it was a team-originated feature): SPL is verified only with a 94/114 dB calibrator (E-80 v1.41 calibrator formula).
- **Mic-vs-mic calibration** (reference R with a cal file, mic D to calibrate; architecture §15.9).
  - **Procedure:** sequential **R → D → R** at the same spot (capsule within ±1 cm, the same orientation as R's cal file: 0° at the speaker / 90° up), default **1 m on the speaker's axis** (tweeter height for a 2-way); one driver alone (no Hadamard crosstalk), B ≥ 3, level so that m ≥ +30 (min +20); optional second pass on the sub for < 80 Hz. Raw (uncalibrated) H (D-016), identical window and length for the three takes.
  - **Response:** H̄_R = power mean of R1, R2; d(f) = 10·log10(S(|H_D|²)/S(|H̄_R|²)), smoothing **powers first, then the ratio**; S = 1/6 oct up to 2 kHz, 1/3 oct above. **cal_D(f) = cal_R(f) + d(f)** (REW convention, cal = mic deviation).
  - **Valid band:** both takes SNR_β(1/6 oct) ≥ 30 dB **and** |Δ_RR(f)| ≤ 1.0 dB, contiguous around 1 kHz; outside held constant (E-41).
  - **Sensitivity (sign-safe):** ΔS = mean of d over the 1/6-oct bands in 500 Hz–2 kHz; **K_D = K_R − ΔS** (E-80: L_SPL = L_E01 + 3.01 − cal(1k) + K); cal_D shape normalised to R's 1 kHz convention; valid only at D's input gain during the measurement (stored as D's AGain); SPL status inherited (verified R → 'derived from a verified reference', provisional R → provisional).
  - **Uncertainty:** u(f) = √(u_place² + u_R(f)² + u_snr²), **u_place = 0.87·|Δ_RR(f)|**, u_R = R's shape tolerance (unknown file: ±0.5 dB 100 Hz–10 kHz, ±1 dB outside), u_snr negligible at ≥ 30 dB; bands with u > 1.0 dB flagged and held. u_S = √(u_place,500–2k² + u_K,R²), u_K,R = 0.3 dB (calibrator-verified R) / 4 dB (provisional R).
  - **Repeat gate:** R1 vs R2 mean over 500 Hz–2 kHz differs by > 0.5 dB → no result ("the setup moved or the room changed; repeat").
  - **Output:** MicCal { source: 'derived', referenceCalSha, referenceSplStatus, uncertaintyDb per band, K, AGain, orientation } + a REW-format text export. Its selfNoiseHfDbfs (E-93) is measured separately (unit data).
  - **(v1.93) R and D on different input devices** (USB R, analog D on an interface): fine; each take is self-contained (own drift fit E-23, own arrival E-19), d(f) uses magnitudes only. D's take replays R1's final electrical levels exactly (no rise); the SPL at the spot is known from R1, so no extra SPL watch is needed; D's (c) expectation = D's own coherent level in its first 2 s (Z-gated) + 10 dB; E-14b (a)/(b) stay as active (if D is very sensitive and trips, lower D's preamp gain). Requirements: D's input channel selectable (E-16 assumed channel 0; getUserMedia needs an explicit channelCount on macOS multi-channel inputs), the input device at the session rate (D-035), raw input constraints as for R, D's preamp gain entered by the user and stored as the derived cal's AGain (no device report); phantom power is the user's.
  - Simultaneous two-mic measurement: later, only as swap substitution (measure, swap, measure, average), needs US-007 dual-input drift handling.

**E-96 (v1.96, US-024 "we're live") Live quality indicator** (programme-input analysis, E-60…E-62; display only, never a stop).
- **Reference:** the active design's predictedAverage over the measured positions (F-110); the position's own prediction if the live mic is at a measured position. Never the raw target. Note: "compared with what the design predicted for the measured area; other positions differ, most in the bass."
- **Comparison:** Δ(f) = live TF − reference, 1/3 oct, level-aligned on the median over 500 Hz–2 kHz (F-111). Status band 200 Hz–12.5 kHz ∩ correction ranges (35 Hz–12.5 kHz if the mic is at a measured position); below 200 Hz info only. Exclusions as F-111 (design dips, position nulls) plus the gate below.
- **Gate:** γ² ≥ 0.7 (bias-corrected, E-52a), N_eff ≥ 10, programme band > its max − 50 dB, mic band > room + 10 dB (E-62). < 50 % of the status band judged → "can't judge" + reason.
- **Status:** p90(|Δ|) ≤ 3 dB Good; 3–6 Off; > 6 or ≥ 3 adjacent bands beyond ±6 dB Far off; the worst band named. Averaging ≥ 30 s; status change only after 10 s persistence; "collecting" until N_eff ≥ 10.
- **Programme-reference live TF, beyond E-54a** (E-54a assumes our own known periodic stimulus; here X is unknown music from a second input):
  1. **Two inputs, two clocks:** programme X and mic Y may be on different devices → track the X↔Y drift by cross-correlation lag over time (as E-51, between inputs), resample X to Y's clock (E-27 Kaiser); same device → no drift.
  2. **Delay search** X→Y over 0…1.5 s (PA processing incl. FIR latency + air), re-search when the peak moves ('re-syncing'); X shifted by the lag before framing (misalignment τ biases γ² by ≈ 1 − τ/T).
  3. **Welch cross-spectra**, Hann, 75 % overlap, **multi-time-window**: frame ≥ 1.4 s below 200 Hz, 0.35 s 200 Hz–2 kHz, 0.1 s above (resolution vs time variance); H = G_xy/G_xx per band, γ² = |G_xy|²/(G_xx·G_yy), bias-corrected with N_eff (independent frames).
  4. **Averaging** exponential, τ ≥ 10 s (E-60); the indicator uses ≥ 30 s.
  5. **Tap point** (a session setting): 'before einmessen's filters' (the playback system's input) → the TF includes filters + speakers + room → compare with the design prediction (above); 'after the filters' → compare with the measured, uncorrected response.
  6. **Stereo:** music L/R are correlated, so a single-input TF per channel is biased; v1 uses X = the sum of the programme channels routed to the speakers that reach the mic (the whole system), reference = the predicted sum response.
  6a. **(v1.104, worker-live implementation parameters, AE OK):** frames 65536 / 16384 / 4096 at 44.1/48 kHz (doubled at 96 kHz) for < 200 Hz / 200 Hz–2 kHz / > 2 kHz by band centre; N_eff per E-52a; delay by GCC-PHAT every 2 s (4 s mic vs 5.5 s programme, lags 0–1.5 s, PHAT band 200 Hz–8 kHz; valid (v1.106) if the peak is **≥ 25 dB above the median |r|** over the lag range (uncorrelated ≈ 16 dB max/median; real rooms, stereo and crowd 41–54 dB) — the sidelobe rule failed for two arrivals (stereo sum, early reflections); lag = the **earliest local peak within 6 dB of the maximum** in the 50 ms before it (first arrival, stable for equal arrivals); 3 estimates agree within 0.1 ms; integer shift + phase for the fraction); re-sync on a > 1 ms move in 2 consecutive valid searches (reset averages); 'no-correlation' after 10 s without a valid search while the programme is > −60 dBFS RMS; two-device drift: 3 estimates on a line within 0.1 ms, a de-stretched PHAT for the offset, residual-lag tracking on the MF frames against the running G_xy (E-51 style), 30 s line fit, slip > 0.5 samples on 2 frames → 'clock-slip' (sim: 100 ppm to 0.1 ppm, delay within 0.5 samples); room-louder vs low-coherence-loud: mic ≤ ambient + 10 dB → room-louder, else the shape test (log correlation of (1−γ²)·G_yy with γ²·G_yy ≥ 0.8 → low-coherence-loud, else room-louder), no ambient → shape test only + 'ambient-missing'; hysteresis: first status at once, later changes after 10 s, re-syncing at once; reference curve power-meaned per 1/3-oct band.
  7. einmessen plays nothing in this mode: no output safety layer involved; the mic absolute limits are display warnings only.
- **Reasons:** music too quiet; too little in the music below {f} Hz; the room (crowd) louder than the PA at the mic; collecting; low coherence although loud (time-varying processing between tap and PA: limiter, effects, DJ EQ); no correlation at any lag (the programme input may not be what the PA plays); re-syncing.

**E-97 [DELETED v1.135, owner] (was: v1.98, AD §92, D-065 black-box outputs) Ladder HF-only check.** The section below is kept as history only; nothing in it stops a ladder any more.  ⚑ For outputs without a speaker description (cap ≤ −35 dBFS until described, architecture §3.1): this catches a bare tweeter (or a mid/high driver) receiving full-band noise.
- **Bands (coherent, matched filter per band, 2 s window):** M = 200–500 Hz, H = 2–5 kHz. A full-range speaker or PA input in a room gives D_MH = C_M − C_H ≈ 0…+10 dB; a tweeter alone (Fs ≈ 1–2 kHz, 12–24 dB/oct below) ≈ −20…−35 dB.
- **Evaluated** at every ladder check from the first `present` check (E-70e):
  - (i) M and H both present (Z ≥ 15, 2 consecutive) and **D_MH < −15 dB** → stop **'hf-only-output'**;
  - (ii) H present with **Z_H ≥ 30** and M `absent` (Z_M < 9 in 3 consecutive checks) → stop 'hf-only-output'.
  - Passed = M and H present with D_MH ≥ −15 dB.
- **Deadline:** if H is present but the check hasn't passed by **−40 dBFS**, hold at −40 (no rise) up to 10 s (counts to the E-70e hold budget), then stop **'hf-only-unverified'**; if nothing is present by −40, E-70e continues to −35 (the black-box cap) and the channel is **confirmed only if the check passed** (else 'hf-only-unverified') (not an error of the speaker: "couldn't confirm that {output} plays low frequencies; describe the speaker (its type and protection) to continue").
- **(v1.100, v1 build)** The −40 hold is not built yet (HOLD-1 holds are terminal): H present and not passed by −40 → stop 'hf-only-unverified' at once (stricter; sim: full-range outputs pass by ≈ −45, D_MH ≈ −0.8 dB). The resumable hold comes with the generic mid-ramp hold (E-70e lost-presence hold, E-92 L-4/L-5).
- **(v1.107) Scope:** only black-box channels of kind 'main'. A black-box 'sub' channel (D-065 keeps the kind as a hint) has an empty H band by design and would always end 'hf-only-unverified'; (v1.134: the identity check that stopped a tweeter on a sub output is deleted; see the open item in the acceptance.)
- ⚑ **(v1.125, defect: black-box checks fail in a normal noisy room; team-lead decision: defect fix, no limit change; next worker-engine change set, AD review)**
  - **(1) Undetected bands count at their detection limit (an upper bound).** For a band that is `absent` (Z < 15), its coherent level is not unknown but bounded: **C_lim = the coherent level a correlation peak would have at Z = 15 dB in that band's current window** (correlation RMS × 10^(15/20), expressed in the same level units as C). Wherever a check needs that band's C and the band is absent, use C ≤ C_lim. (v1.134: its sub-identity, mirror-case, SB-1 and 'sub-unverified' applications are deleted with the identity check.) **E-97 (i)** unchanged (both bands present).
  - **(2a) Longer window for the M band (200–500 Hz) in E-97:** if H is present and M still absent at −45 dBFS, M's correlation window becomes **4 s**; at −42 dBFS still absent → **8 s** (+3 / +6 dB processing gain; level attribution at the window centre − D, v1.58). E-97's (ii) 'M absent' then means absent in the long window. The −40 deadline and the −35 cap are unchanged.
  - **(2b)** moving the deadline to −35 with a hold: only if (2a) proves insufficient in the sim; then AD + owner question.
  - **Acceptance (sim, 'living-room-noisy', black-box topology):** a full-range output and a sub both **confirm**; a bare tweeter (2nd-order HP 1.5 kHz) still stops by −40 with **'hf-only-output'** or **'hf-only-unverified'** (v1.131: in a noisy room the M band's absence can't always be proven; both fail closed); the default room behaves as before (regression). **v1.134:** with the identity check deleted, a wrong driver on a sub output (black-box or described) is not detected acoustically: (v1.135, from the code: every sub, described or not, gets full-band pink 16 Hz–21 kHz with only its confirmed protection high-pass, e.g. 22 Hz; there is no sub low-pass in the stimulus) so a wrongly wired tweeter receives full-band noise up to the ladder's stop. Open item, a labelled proposal to the owner in status.md (no replacement rule without her yes).
- Texts: 'hf-only-output': "{output} sounds like a tweeter or a high-frequency driver alone (almost nothing below 500 Hz). Test noise contains deep bass, which can destroy such a driver. Describe it as a tweeter with its protection high-pass, or check the wiring."
- Sim (QE): bare tweeter (HP2 at 1.5 kHz) on a black-box output → 'hf-only-output' at the first present check, ≤ −45 dBFS; full-range speaker in the L1 room → passes by −45; dead output → E-70e no-signal at −35 unchanged (the hold at −40 applies only once H is present).

**E-90 (MUST, v1.46, D-056) Cap −20 dBFS RMS per channel: dependent values.** Nothing gets louder faster than E-70 (0.6 dB/s); every rule below is a re-derivation, not a loosening of the rate.
- **Peak limits.** Stimulus (E-12/SP-4): peak ≤ level + 14.1 dB (crest ≤ 14.0 + 0.1), **absolute ceiling = cap + 14.1 = −5.9 dBFS** (instead of −12; only as high as the stimulus
  needs, AD CC20-6). Crest window 10.5…14.0 dB unchanged. Preview outputs (F-102): peak ≤ min(cap + 18 dB, **−3 dBFS**). The gate's output-peak trip (F-102 "peak ≥ −6 dBFS") moves to
  **≥ −3 dBFS**, because −20 dBFS pink legitimately peaks at about −6 dBFS. Mic-side limits stay (below).
- **Mic absolute limits stay unchanged** (AD CC20-2): watchdog mic peak ≥ −6 dBFS, ramp checks mic peak ≥ −10 dBFS and mic RMS > −25 dBFS (≈ 89–91 dB SPL, E-80). They're now the binding
  acoustic limit; D-056 gives digital headroom for quiet chains, not a louder room.
- **Ladder target (AD CC20-3):** the ladder ramps **only as high as needed**: up to the first level at which in-band P_sig ≥ ambient + **30 dB** (with correlation present, E-70c),
  or the planned run level, whichever comes first; never above the cap. That level is the channel's confirmed level. −50 → −20 takes ≤ 50 s per channel; usually it stops much earlier.
  'chain-too-quiet' now applies only if even −20 doesn't reach ambient + 10 dB, and its text names both remedies: "Raise the test level (up to −20 dBFS) or the amplifier gain".
  (v1.52) One ramp program per channel up to min(planned level + trim, cap); on reaching +30 dB (correlated) it stops early (50 ms fade). **Confirmed level = the mean gain of the
  last full 1 s check window**; P_c and the margin come from the same window. No separate hold program. **A run above the confirmed level is refused** ('level-above-confirmed':
  "This level is above what the level ladder confirmed for {driver} ({confirmed} dBFS). The confirmed level already gives {margin} dB above the room noise; lower the level to it. If a
  region of the result is still noisy (often the deep bass), use more blocks instead of more level."). No "up to my set level" ladder option (CC20-3).
  (v1.54) After an early-stopped ladder the UI proposes the confirmed levels as the run levels, **per channel via trims**: common level = max of the confirmed levels, trim_c =
  confirmed_c − common (≤ 0; a lower user trim stays). Different per-channel levels don't bias the design (H = Y/X_c divides out each channel's played level). A run at the
  confirmed level (≈ +30 dB in-band) is a fully valid measurement.
  (v1.58, AD ES-1, HOLD-1) Decision attribution: each check's level = the level played at (window centre − D), D = the measured lag. On an early stop the program is
  **lowered to the decision level and held** (pb.holdAt(L), only ≤ the current level, instant as a decrease; the watchdog and gate expectations follow), for D + one period + 0.1 s;
  the held window gives confirmedDbfs, marginDb and P_c (normal verdict rules: ≥ +10 confirmed, else chain-too-quiet), then the program stops. Transient overshoot above the decision
  level ≤ 0.6 dB/s × (D + L/2 + 0.5 s) + 0.1 dB (< 1.5 dB at D = 0.6 s).
  (v1.56) The ladder handle stays **valid for trim/level changes that only lower** a channel (≤ its confirmed level, same channel set); only raising, or a device/routing/policy
  change, makes it stale. The watchdog expectation follows the actual run level (E-14b), so a quieter channel gets a proportionally lower expectation. Only the ladder ever enters unchecked level territory.
- **Joint step (AD CC20-4):** all channels ramp together to **their own** confirmed levels. The sum is **not** compared with the per-channel cap; the RA-7 sum floor (−50 − 10·log10 n) stays.
- **Watchdog expectation** (E-14b): unchanged in form (P_c from the ladder at L_ref, scaled to the program level); L_ref is now the channel's confirmed level.
- **E-70c thresholds:** unchanged (−40 no-signal check, correlation 15 dB, onset > gain + 6 dB).
- **Source rules:** preview per input ≤ cap − 10·log10(n_max) (−23 dBFS for n = 2); verify: plausibility at −50 unchanged, then the ladder up to the verify level ≤ cap.
- **Chain check (AD CC20-1):** with the cap at −20 the read-only chain snapshot (D-018/D-020) becomes the primary protection for agent runs; recommended (QE harness): run it directly
  before every program with a target > −35 dBFS, GO valid ≤ 60 s.
- **Unlock ceiling (AD CC20-5):** resolved by D-058: the unlock path was removed; the strict policy is the only deployable one.
- Defaults unchanged: the planned measurement level stays −35 dBFS RMS; higher only by choice or via the ladder's "as needed" result.
- **Owner rig, thermal check (v1.48; facts: docs/project/rig-facts-from-mugge.md, never measured):** the voltage at the DAC for an E-01 level L at the USBStreamer is
  V = 4.9·√2·10^(L/20) Vrms (ADA8200 0 dBFS = 4.9 Vrms sine; E-01 is sample RMS, so +3.01 dB vs AES). At −20 dBFS through the REAPER Tops reference (−26.8 dB): L = −46.8 →
  V_DAC = 0.032 V → ×42.4 (amp) = 1.34 V → **≈ 0.56 W into Re 3.2 Ω** (worst case), ≈ 0.45 W with the 80 Hz stimulus HP (−22 % below 80 Hz). That's **≈ 11 dB below Pe_max 7 W**,
  not 14 (the 14 dB estimate used the AES convention). 7 W is reached at −9 dBFS einmessen level at the reference gain, or at −20 dBFS with the Tops fader ≈ +11 dB above the
  reference. Crest/peaks: peaks ≈ 14 dB above RMS (≈ 6.7 V peak) are thermally irrelevant (τ 10 s averages); the amp clip (≈ −13.8 dBFS at the ADA8200) stays ≈ 19 dB above the peaks.
  **With REAPER bypassed (0 dB in the path): −20 dBFS → ≈ 30 V → ≈ 270 W into the tops: destruction.** So the D-018 chain check (attested before every program > −35, CC20-1) is the
  primary protection.
- **Owner-rig per-driver guard (v1.48, test profile only; v1.53 formula, SAFE-2):** (a) per driver a maximum einmessen level
  **L_max = 10·log10((peMaxW/4) · zMinOhm) − chainGainDb** (−6 dB = a quarter of Pe_max; zMinOhm = the lowest impedance, Re or the data sheet's minimum). chainGainDb (per output,
  attested in the chain-check GO) = the dB from an E-01 level at einmessen's output (dBFS, sample RMS) to the terminal voltage in dBV: V_terminal = 10^((L + chainGainDb)/20).
  Owner tops: chainGainDb = 20·log10(4.9·√2) − 26.8 + 20·log10(42.4) = **+22.6 dB**; L_max = 10·log10(1.75 · 3.2) − 22.6 = **−15.1 dBFS** (v1.48's "−12" was a 3 dB margin; corrected).
  The cap −20 is below it. The 6 dB margin covers chain-gain uncertainty (e.g. the ADA8200 documented as +16 or +18 dBu), impedance spread and thermal compression; the stimulus HP
  and the crest factor are deliberately **not** credited (peaks are thermally irrelevant, τ 10 s). Drivers carry peMaxW, zMinOhm, peMaxConfirmed; sensitivity is optional and not used
  by this rule (only for a future SPL prediction). Unconfirmed values → no per-driver limit beyond the cap, plus the warning 'driver-limit-unconfirmed'. (v1.63, BUG-069) **Inputs:** peMaxW 0.5–5000 W (step 0.1 W < 10 W, else 1 W) = the thermal/continuous rating (Pe/RMS/AES/nominal, never program/peak/max; tweeter/mid ratings "with a crossover at X" are system ratings, use the driver's own Pe); zMinOhm 1.0–32.0 Ω (step 0.1) = Re or the data sheet minimum, not the nominal value; outside/non-finite/≤ 0 → `field-invalid`. 'driver-limit-unconfirmed' only if values are entered but not (or no longer) confirmed; no values → info only. No attested chainGainDb → no limit (cap only), the UI says so. L_max < −50 dBFS → refused for that driver, **'driver-limit-below-floor'** (v1.64, worker-engine: with the attested chain gain, evaluated at the first attested start; **earlier, at arm(), with an estimated chain gain** = the larger finite value of (a) the topology's drivers[].chainGainDb and (b) the chainGainDbByOut of the last consumed GO for the same outputKey in this session (lost on reload or outputKey change; v1.65): if L_max,est < −50 → refused at arm(); otherwise a program ≤ −35 above L_max,est is **refused, not clamped** ('level-above-driver-limit', details source 'estimate' + a/b), and the ladder caps its own top at min(planned + trim, cap, L_max,est) via the governor's estimate. **(v1.66, AD §55 SG-1…SG-4)** Sources by run kind: **automation/agent runs** — (a) only the engine-held, owner-approved chain reference (chainReferenceSha state), never an editable session/topology field (SG-1); (b) only GOs whose referenceSha = the current chainReferenceSha (SG-4); a driver with **confirmed** power data and **no** estimate → refused **'driver-limit-unknown-gain'** (SG-3). **Operator runs** — (a) may also use topology drivers[].chainGainDb (it can only tighten; there is no refusal to defeat), no estimate → cap only + the UI statement. **SG-2:** where SAFE-2 binds (L_max,est < cap), the attestation threshold for that output is min(−35, L_max,est − 6 dB), so a fresh GO is needed before the driver comes near its limit (covers an estimate that is stale downwards, e.g. a fader raised since). The "larger value" rule applies to SAFE-2 only; checks that a higher assumed gain would make less sensitive (expectations) use the smaller value. **(v1.67, team-lead + worker-engine)** **SG-3 scope:** superseded, see v1.71 below (null constant ⇒ refused at every level). The topology chainGainDb may only tighten (part of the max) and never counts as "an estimate exists". (b) may come from a **validated pulled GO** (referenceSha match, not yet consumed), so a confirmed-power driver isn't deadlocked before its first GO; start rules unchanged. **(v1.68, architect + AD, architecture §3.1 — supersedes the source rules (a)/(b) of v1.64–v1.67):** the only trusted per-output gain is the reference constant **chainReferenceGainDbByOut** (DAC + amp, owner-approved reference); L_max = f(that gain), limit = min(cap, L_max), recomputed at every start (ladder included). A GO's gain is a **cross-check only** (higher than the reference ⇒ NO-GO), not a source; no user-entered gain in v1 (topology chainGainDb is not used by SAFE-2). An amp-knob change after the reference is caught only acoustically: **'chain-gain-changed' (> +3 dB louder per dB of output vs the stored reference) is binding for SAFE-2 (SG-5)** and must not be relaxed. **(v1.71, architecture §3.1 FROZEN — supersedes every source/SG-3 sentence of v1.64–v1.70 above; if anything here contradicts §3.1, §3.1 wins):** the **only** gain source is the reference constant chainReferenceGainDbByOut; a GO's gain is a cross-check only (> constant ⇒ NO-GO); no user-entered gain in v1 (US-009 later). L_max = min(cap, f(constant)), recomputed at every start. **Constant null ⇒ a driver with confirmed power data is refused at every level** (SG-3/SG-6; at L_max −50, −35 dBFS would be ≈ 8× its rated power). SG-5: 'chain-gain-changed' (+3 dB) stays binding. **Chain-gain formula (for the constant and the GO cross-check):** chainGainDb[c][j] = 20·log10(V_FS·√2) + G_REAPER[c][j] + 20·log10(A_amp,full knob); V_FS = DAC Vrms for a full-scale sine (√2: E-01 sample RMS); G_REAPER = in-phase sum over all paths BlackHole ch c+1 → HW out j (faders per send mode, send/HW-out volumes, master, pan 0 dB centred / +3.01 dB otherwise unless the law is known, muted paths excluded, bypassed/offline FX 0 dB, any enabled FX = can't compute unless owner-approved with a bound; ReaVerb with a cut-only einmessen IR: 20·log10(10^(wet/20) + 10^(dry/20))). Owner constants: ADA8200 V_FS 4.9 Vrms (+16.81 dB) or, for the policy constant, the documented alternative +18 dBu = 6.15 Vrms (+18.80 dB); PA4504 42.4× (+32.55 dB). Check: REAPER −26.8 dB → +22.56 dB (4.9 V) / +24.54 dB (6.15 V); tops L_max −15.08 / −17.06 dBFS. A driver fed by several einmessen outs at once gets the power sum Σ_c 10^((L_c + G_cj)/10) (uncorrelated channels); (v1.72) SG-8 ruled (team-lead, architecture §3.1): the chain check requires **diagonal routing** (each einmessen out → exactly one HW out, no HW out fed by two), else NO-GO 'chain-routing-not-diagonal'; the gain matrix with per-driver power sum is a later step. V_FS default +18 dBu (stricter), owner confirms on the D-057 checklist. **Plausible range CHAIN_GAIN_RANGE_DB = −20…+80 dB** (DAC +5…+25, amp +20…+46, DAW faders): outside or non-finite → constant entry absent (driver refused) / GO NO-GO; both sides fail closed. (v1.73, QE chain_gain.py) Per-source-channel tracking: +6.02 dB into a mono destination only where the same einmessen channel occupies both track channels (or unknown); headline per out = max over reached HW outs (exact under diagonal routing). **ReaEQ bound** (owner-approved, approvedFxBoundsDb): output gain + Σ max(0, g_i) over enabled peaking/shelf bands + 1 dB per boosting shelf + per enabled LP/HP 20·log10(max(1, 1.15·Q)), Q = √(2^BW)/(2^BW − 1) (unknown semantics: +6 dB); notch/band-pass/all-pass 0; unknown band type → can't compute. The estimate can only refuse or lower, never permit more, so a stale value is harmless; the attested value stays authoritative). L_max < planned level → clamped by min(), info. Plausibility warnings (no refusal): zMinOhm < 2.0 or > 16 Ω; peMaxW < 1 W; peMaxW > 2000 W on a 'mid'/'high' driver. (b) **acoustic gain cross-check:** the ladder's measured mic level per dB of output is compared with the stored owner-rig reference; deviation > +3 dB (louder) → stop
  'chain-gain-changed' before going higher. That's an acoustic second line behind the chain snapshot. The mic watchdog limit (−25 dBFS ≈ 89–91 dB SPL) is **not** a thermal guard for the tops:
  their 7 W already gives ≈ 85–90 dB SPL at the seat.
- **E90-1 (v1.47, AD §45) Gate output peak per program:** the gate gets, per output and program, the expected maximum peak = the governor-checked buffer peak (or the rendered preview
  peak) + 1 dB, and trips above it; −3 dBFS stays the absolute ceiling. That also catches a wrong graph in quiet programs (e.g. a −50 program with −10 dBFS peaks).
- **E90-2 cross-references:** wherever §9 (A0, A1) and E-70 name "−35" as a level, read it as "the planned/checked level ≤ cap (E-90)". A1 is now: every channel's played RMS
  ≤ its checked declared level ≤ cap.

**E-70d (v1.55, AD WD-FL-1) Gap between ladder programs:** gap = **max(0.5 s, D_chain + 0.5 s)**, D_chain = the chain latency measured from the previous program's arrival
(E-19 matched filter; before the first program: baseLatency + outputLatency + 0.5 s as a guess). The tail of the previous program (latency + fade + room decay, RT60 0.8 s → about −30 dB
after 0.4 s) must have arrived and died down before the next program's watchdog window starts at its low expectation. With a 0.5 s FIR pre-delay in the chain: ≈ 1.1 s.

**A0 with ramps (v1.34):** per channel: −50 dBFS (50 ms fade allowed), 2 s hold (ambient-based start check), then a ramp to −35 at 0.6 dB/s (25 s) with the continuous checks above,
2 s hold at −35 (P_c, previous-session comparison), 0.5 s silence. ≈ 30 s per channel. The ladder handle records P_c at L_ref = the hold level and the confirmed level per channel.
The table below gives the abort thresholds; the "level step" row becomes the slope check above.

**A0 Level ladder before the first run of a session (D-018, together with the read-only REAPER snapshot).** Pink noise only. Per channel
1, 2, 3 in turn: 2 s each at −50, −45, −40, −35 dBFS RMS (fades as E-10), 0.5 s silence between steps. Measure per step (last 1.5 s) the mic
broadband RMS and peak, plus the in-band power in the channel's band (mains 200 Hz–5 kHz, sub 40–120 Hz). Subtract ambient power (from the
1 s before the channel's first step): P_sig = P − P_amb.

| Abort (stop at once, no retry, report for the owner) if | Threshold |
|---|---|
| mic peak at any step | ≥ −10 dBFS |
| mic broadband RMS at any step | > −25 dBFS (UMIK-1 ≈ 89–91 dB SPL per E-80 (v1.84; was ≈ 87); spike run 2 ambient was −79 dBFS) |
| level step (once P_sig ≥ ambient + 10 dB in band) | > +7 dB or < +3 dB per +5 dB step (non-linear or a wrong path) |
| at −35 dBFS, in-band P_sig | < ambient + 10 dB → "no signal: check routing" (stop, don't raise the level) |
| compared with the previous session's snapshot (same setup, if one exists) | in-band level at −35 deviates by > ±6 dB |

The ladder takes about 30 s. Its results (per channel and step) go into the session and become the reference for the next session.

| ID | Check | Threshold |
|---|---|---|
| A1 | Safety | every channel's played RMS (from the buffer) ≤ its checked declared level ≤ cap (E-90; was −35.00 dBFS); channels ≥ 4 exactly 0; fades and the scheduled stop present; once per session: Esc during a run → output gain 0 within ≤ 60 ms (gain node state) and the measurement marked aborted |
| A2 | Capture | no gap, no clip, EC/NS/AGC = false, 48 kHz |
| A3 | Drift | ε between 2 and 20 ppm (spike 7.9 / 8.07, REW 5–11); channel consistency ≤ 0.3 ppm; \|ε_res\| ≤ 0.1 ppm |
| A4 | Lag stability across blocks (after correction) | spread L/R ≤ 0.25 samples, sub ≤ 1.0 sample |
| A5 | Quality (E-37a) | L, R: Q10 ≥ 25 dB (auto band); sub: Q10 ≥ 15 dB (auto band). Spike metric E-37b for L/R ≥ 50 dB (US-001 AC; spike run 2: 60–61 dB) |
| A6 | Noise estimator in the real room | extra run with ch3 assigned but silent (plays 0): ch3 mean over 1/3-oct bands of 10·log10(⟨\|H̄\|²⟩/⟨N̄⟩) ≤ 3 dB, verdict "no signal" |
| A7 | Repeatability (2 runs, mic untouched) | R−L and Sub−L (t_peak) differ by ≤ 0.01 ms (L/R) / ≤ 0.02 ms (sub) (US-001 AC asks ±0.05 ms; this is tighter on purpose); 1/6-octave magnitude ≤ 0.5 dB where SNR_β(1/6 oct) ≥ 20 dB; ε ≤ 1 ppm |
| A8 | Plausibility against REW (same seat, not necessarily the same mic position) | Sub−L t_peak within 0.425 ± 0.1 ms, R−L within 0.00 ± 0.1 ms; outside that only a warning (the mic position may differ: 0.07 ms ≈ 2.5 cm). The proper comparison is US-004 |
| A9 | Ambient vs block noise (E-39), 200 Hz–4 kHz | ratio within ±3 dB, informational; > 6 dB → note in the report |

The A5 thresholds are provisional: only one comparable run exists (spike run 2, with a different metric). After the first engine live run, the AE checks the values.
If they're not met, the threshold is **not** lowered silently; the PM/AE decide.

---

## 10. Out of scope here
Log sweeps, multi-position averaging and head-position weighting (design pipeline), the mugge adapter (US-006),
absolute SPL (Sens Factor is only stored).

## 11. Departures from D-006 / US-001 acceptance criteria (decision needed, AE recommendation)
1. **Resampler Kaiser sinc (32 taps, β = 8) instead of Lanczos-3**: Lanczos-3 attenuates 20 kHz by 2.2 dB and produces time-varying error of −11 dB at 20 kHz (§3.2). US-001 AC "Lanczos-3" → "Kaiser-windowed sinc per engine-spec E-27".
2. **Hadamard row 0 unused**: C ≤ 3 → M = 4 (as before, but rows 1–3); **C = 4 → M = 8** (8 segments per block, 21.8 s per block). Reason: even-order distortion collects in row 0 (§1.2). US-001 AC "over 4 segments" → "M = 4 for 1–3, M = 8 for 4 channels".
3. **Stimulus band 16 Hz–21 kHz** (valid 20 Hz–20 kHz) instead of 20 Hz–20 kHz, so the IR taper lies outside the band of interest.
4. **Analysis windows shifted by D_shift** (from the arrival detection): latency doesn't have to be < period any more (only decay + spread + pre-window).
5. US-001 AC "in-band SNR L/R ≥ 50 dB" refers to the broadband IR peak/noise metric (spike). Per-frequency quality is in E-37a/A5 (Q10 ≥ 25 dB); the two must not be confused (§5.3).

## 11b. Interim results during a run (D-040, v1.12; contract: architecture §3.4) **[plan.method 'hadamard'; 'cont' takes use §14 (v1.140)]** (live feed: E-107)
- **E-44 (MUST) Interim pass** after each complete block b (C = 1: after each analysed segment). Target < 1 s after block end, so **no resampling**:
  1. Provisional drift ε_b = fit over **all segment lags so far** (b = 1: segment IR peaks per E-23 B = 1 method, without iteration; b ≥ 2: block lags + segment lags).
  2. Drift handling per segment in the frequency domain: Y_s ← Y_s · e^(+j2πk·ε_b·t_s/L) (removes the lag between segments, the dominant error). The smear inside
     a period (ε·L: 0.5 samples at 8 ppm, 6.5 at 100 ppm) remains → **at |ε_b| > 20 ppm, magnitude above 10 kHz is flagged `hf-preliminary`**.
  3. Separation per block (E-29), running average H̄^(b), 1/6-oct smoothed magnitude on the display grid (1/48 oct): `magDb`.
- **SNR:** b = 1: from the room noise (E-39; or a spare row ≠ 0), `snrSource: 'ambient'`. b ≥ 2: block variation (E-35), smoothed ≥ 1/6 oct, `snrSource: 'blocks'`,
  labelled "preliminary (b blocks)". Yes, show it from 2 blocks, but only smoothed: per bin it has 2 dof.
- **q10Db:** E-37a on the interim values (with the same snrSource).
- **deltaDb** (b ≥ 2) = sqrt(mean over the 1/6-oct bands inside the driver's correction band of (magDb^(b) − magDb^(b−1))²).
  Labels: b = 1 `preliminary`; Δ ≤ 0.2 dB `stable`; 0.2 < Δ ≤ 1 dB `converging`; Δ > 1 dB `unsettled`. `final` only from the full analysis.
- **Warnings next to interim curves (UI):** always "preliminary: magnitude only, final values after analysis"; `hf-preliminary` (above); `unsettled`
  ("level changed between blocks: disturbance or mic moved?"); `drift-provisional` if ε_b changes by > 0.5 ppm from ε_{b−1}.
- The interim pass is never stored and never feeds the design. Test (QE): in sim, the final result vs the last interim magDb within the correction band ≤ 0.2 dB
  (1/6 oct) at |ε| ≤ 20 ppm; at 100 ppm ≤ 0.2 dB below 10 kHz.

## 12. Live transfer function (US-007, v1.14; architecture §14)
**Mode (a) 'stimulus'** (v1): one driver plays periodic pink (E-03 single sequence, no Hadamard; E-03b stimulusHpHz applies to mid/high, valid band f ≥ f_HP/1.5, blank below).
- **E-50 Estimator.** In steady state, **any** window of exactly L samples is one full period (circularly shifted), so the deconvolution is exact at **any offset**.
  Frames: length L, rectangular, hop 0.1 s (≤ 10 Hz updates; overlapping, so consecutive frames are correlated). For a window starting at stimulus sample o:
  H_n = Y_n / (X·e^(j2πk·o/L)) (absolute timing as E-29). First valid frame: after the fade-in + D + T_pre (as E-20).
- **E-51 Drift (v1.20, worker-engine).** A phase ramp alone isn't enough: within one frame the drift stretches the window by ε·L (3.3 samples at 50 ppm, HF bins shift
  ≈ 1.35 bins at 20 kHz), which smears the HF and biases the lag. Therefore:
  - drift model m(τ) = τ + a + b·τ (mic frame for stimulus sample τ); every frame is read at the model positions with the E-27 Kaiser interpolator;
  - the lag of each frame is measured against H̄, using bins ≤ 2 kHz only, and recorded at the window **centre**; a, b refit by a line over 30 s;
    the phase ramp only aligns the current frame to the refit;
  - lag reliability: ρ = |ΣC| / √(Σ|H|²w · Σ|H̄|²w), w = |X|², over the lag band. If ρ < 0.5, average the frame with the current model, but take no lag and run no slip test;
  - warm-up: after 10 lags the averaging restarts with model-resampled frames only (≈ 1 s lost);
  - slip: |residual| > 0.5 samples on 2 consecutive frames, once ≥ 10 lags exist → reset the averaging, keep ε, take the step into a, warning `clock-slip`.
  Sim: 8/50 ppm tracked to ±1 ppm; |H| ±0.1 dB up to 15 kHz; γ² > 0.99; one lost sample → clock-slip + recovery; pure delay ±0.01 ms.
  **Slip test refinement (v1.23, supersedes the v1.22 "known limit"):** overlapping windows turn a step into a ramp over ≈ L samples, which a running fit partly absorbs.
  So the slip test uses the fit of the lags **older than one window** (t_c ≤ now − L, at least 10 of them). On a slip: a := current shift − ε·t_c (ε kept), and the averaging
  restarts after the windows straddling the step (next start = t + L). Sim (QE boundary cases): 0.3-sample step → no reset; 0.6 and 1.0 → clock-slip + recovery to
  |H| ±0.1 dB; 40 ms excursion → no slip; ρ gate and the 2-consecutive rule unchanged.
  (v1.24, QE) Detection: integer slips (≥ 1 sample) reliably; steps < 0.5 samples not detected; 0.5…1 a grey zone that depends on the averaging and the noise.
  **Recovery after an undetected step:** ≤ 30 s (drift-refit window) + 3·τ with finite averaging (measured: 0.3/0.5 step back within targets after 35/45 s at the default
  τ = 5.46 s). With averaging ∞ there is no recovery (nothing is forgotten), so the UI offers **"Reset averaging"** and, with ∞, shows the note "changes and steps are not
  forgotten — reset after moving anything". No further detector rule (it would complicate the detector and risk false resets for a rare, transient display case).
- **E-52a (v1.20) Exact averaging formulas** (for independent oracles): hop = 4800 at 48k (0.1 s); τ = averaging × L/fs; α = 1 − e^(−hop/τ), α_n = max(α, 1/n) (∞: 1/n);
  S2 ← (1 − α_n)²·S2 + α_n²; N_eff = (1/S2)·hop/L (overlapping frames count only as a fraction); γ² = max(0, (N_eff·γ²_raw − 1)/(N_eff − 1)), with γ²_raw = Σ|H̄|²/ΣP per
  display band (after smoothing; the per-bin bias is additive, so N_eff is not multiplied by the bin count). N_eff < 2 → null ('collecting'). Noise only: γ² < 2/√N_eff.
- **E-54b (v1.20)** STOP less than 50 ms before a seam: B is cancelled and A ends at the seam partway down its ramp (a step at ≤ −40 dBFS noise level): accepted.
- **E-52 Averaging and coherence.** Exponential weights per frame with time constant τ (default 5.5 s; options = 1, 2, 4, 8, 16 periods, ∞):
  H̄ = ⟨H_n⟩ (complex), P = ⟨|H_n|²⟩, γ²_raw = |H̄|²/P. For identical X, this is **exactly** the classic MSC (|G_xy|²/(G_xx·G_yy)) and equal to SNR_frame/(1+SNR_frame).
  **Bias correction:** N_eff = the number of independent periods in the window = (Σw)²/Σw² computed with weights per period-spaced sample (overlapping frames don't count
  as independent), γ² = max(0, (N_eff·γ²_raw − 1)/(N_eff − 1)); with N_eff < 2, no coherence (show "collecting"). Smoothing for display: numerator and denominator
  separately (E-36). Label "coherence (1-period frames, 1.4 s)". Relation to E-35 (11 s blocks of M periods): SNR_frame = SNR_blk − 10·log10(M); they aren't directly
  comparable, and the label says so. Fade: blank γ² < 0.5, fade 0.5–0.9, full ≥ 0.9.
- **E-53 Delay.** delayMs = t_peak (E-34a) of the IR of H̄, continuously. For the phase display, remove the bulk delay tracked over τ; `Freeze delay` fixes it. Accuracy ±0.01 ms.
- **E-54 Programme continuation (Extend).** The next program continues **sample-exactly**: same plan and level, startFrame_new = endFrame_old, sequence phase
  (endFrame_old − startFrame_old) mod L, **no** fade at the seam; it goes through the governor like any program. If the seam isn't gap-free (frame index check), discard every
  window overlapping it and continue the averaging after it. Stop = normal fade-out. **(v1.115, owner decision) Automatic:** while the live TF plays, the engine schedules each continuation itself before the current program ends (no user click; the former per-120 s "Extend" click is deleted); every continuation goes through the governor like any program. It ends only on STOP, any stop (watchdog E-14b, checks-stalled E-70e, governor refusal) or a device/topology/mic change.

- **E-54a (v1.19) Details:** first valid frame at t_start ≥ startFrame + fade + (baseLatency + outputLatency) + L + 0.2 s, then t_start ≥ startFrame + fade + D + L with D from
  the IR peak (retroactive discard if D turns out larger). delayMs from H̄ (follows τ). Display smoothing: 1/24 oct < 300 Hz → 1/12 → 1/6 above 2 kHz (user 1/3…1/48).
  ETC window [t_peak − 50 ms, +300 ms]; with filters loaded [−0.6 s, +0.5 s]. Seam not gap-free → info `seam-gap`. (v1.115, owner decision: the former 10-minute inactivity auto-stop and its 30 s warning are **deleted**.)

**Mode (b) 'programme-input'** (later: D-036 forbids programme material for now; specified so the path is ready):
- **E-55 Estimator.** Dual-FFT: Hann, N = 65536 (48k; scaled per rate), 50% overlap; H1 = ⟨G_yx⟩/⟨G_xx⟩ (robust to noise at the mic); MSC γ² = |⟨G_yx⟩|²/(⟨G_xx⟩⟨G_yy⟩), exponential
  averaging, bias-corrected as E-52 (independent = non-overlapping frames ≈ counting hops ×2). Blank where the programme band power < its noise floor + 10 dB.
- **E-56 findDelay.** GCC-PHAT cross-correlation of x (reference input) and y (mic) over 4 s of programme, E-34a refinement. **Valid** if the peak is ≥ 10 dB above the
  largest sidelobe outside ±2 ms **and** 3 consecutive estimates (2 s apart) agree within 0.1 ms; then x is compensated by the found delay (fractional, phase).
- **E-57 Drift (two input clocks).** Re-run findDelay every 2 s; ε from a linear fit of the delays (last 30 s), compensation per frame by a phase ramp. Jump > 0.5 samples off the fit →
  reset averaging, warning `clock-slip`. Both inputs on the same device: ε ≈ 0; the same procedure still applies (as a check).

## 12b. Programme-input analysis (architecture §13.2, v1.21; input only, nothing plays)
- **E-60** Programme RTA: the same multi-resolution RTA as the mic, no mic cal, "dBFS (electrical)", Z by default; 2 channels: L, R, 'sum' = power sum P_L + P_R ("L+R (power)").
- **E-61** Programme level: unweighted RMS dBFS (F/S/Leq), sample peak, true peak (4× oversampling, BS.1770 style, dBTP). No A/C on the programme; LUFS later.
- **E-61a (v1.103) SPL meter and per-band SPL apply the cal curve shape** (supersedes the E-80 "SLM ignores the cal curve shape" note; live 2026-12-24: idle Z readings ≈ 9 dB low vs REW because the UMIK's LF roll-off wasn't undone).
  - **Correction:** G(f) = 10^(−(cal(f) − cal(1 kHz))/20) (the 1 kHz value is in K, E-80). Below/above the cal file's range: hold the edge value. **Limit |G| to ±12 dB**; plus an LR4 high-pass at **10 Hz** and a low-pass at **20 kHz** (IEC 61672 Z band), so infrasound and the mic's own LF noise aren't amplified without bound.
  - **Time-domain path** (LAS, LAF, LCpeak, Leq): mic → G → weighting (A/C per IEC 61672-1, class-1 tolerances up to 16 kHz at 44.1/48/96 kHz; Z = the band above) → exponential time weighting (F 125 ms, S 1 s) / Leq / C-weighted sample peak → + K. Implementation free (e.g. a low-order IIR fit of G, or FFT overlap-add in a worker; latency ≤ 0.5 s is fine, display only (v1.105: a linear-phase FIR of 16384 taps at 48 kHz is needed for ±0.2 dB at 20 Hz)), **accuracy: the applied correction within ±0.2 dB of G on the 1/6-oct grid 20 Hz–20 kHz** where the cal is defined.
  - **Spectrum (per-band ≈ dB SPL):** band power from the FFT bins with |G(f)|² applied per bin, then + K; the existing resolution-limited marking stays. Transfer functions are unchanged (cal there per D-016 in the design/display).
  - **Not affected:** every safety threshold (E-14b, E-92/E-93) stays on raw dBFS; the SPL target (E-95) uses the coherent in-band level with the same G applied in its band (so it reads consistently with the meter).
  - **Test (QE / worker-engine):** a simulated UMIK response M(f) (2nd-order HP at 15 Hz · −2 dB shelf above 10 kHz · ±0.5 dB ripple 1–5 kHz) and its cal file cal(f) = 20·log10|M(f)| normalised at 1 kHz; steady pink at a known capsule SPL (90 dB Z, 20 Hz–20 kHz) through M. Reference = the analytic weighted level at the capsule (∫ |W(f)|² · PSD_pink). **Pass: LZeq, LAeq, LCeq over 10 s and the settled LAS/LAF within ±0.5 dB of the reference; LCpeak within ±1 dB of the reference peak; 1/3-oct band SPLs within ±0.5 dB (bands ≥ 2 FFT bins).** Sensitivity check (v1.105): with G disabled the reading equals the bare-mic analytic level within 0.1 dB; and with a second mic model (HP2 at 40 Hz), the 25 Hz 1/3-oct band reads ≥ 6 dB low with G off and within ±0.5 dB with G on. LF-noise case: add pink-ish 10–40 Hz noise 20 dB above the signal in that band → LZ includes it (corrected), LA within ±0.5 dB of the reference without it.
- **E-61b (v1.118, BUG-103) SLM time weighting per IEC 61672-1.** F and S are **exponential** time weightings of the squared, frequency-weighted signal: ms ← ms + α·(x² − ms) per sample, α = 1 − exp(−1/(τ·fs)), **τ_F = 0.125 s, τ_S = 1 s** (no block or window average; Leq is the separate linear average). Decay after a signal stops: 10·log10(e)/τ = **34.7 dB/s (F), 4.34 dB/s (S)** (IEC tolerance for S 3.4…5.3 dB/s, F ≥ 26 dB/s). The E-61a cal-shape FIR (linear phase, ≈ 0.35 s latency) delays the readout but must not change the slope; the display must show the latest value (no extra smoothing, peak-hold or max-over-interval on LAS/LAF).
  - **Acceptance test:** a 1 kHz tone at a steady level for 5 s, then silence. Measured on the published readout (the UI-facing values at their emit rate, not only the internal ms): the decay between −3 dB and −23 dB below the steady value must be a straight line of **4.34 dB/s (S)** and **34.7 dB/s (F)** within **±10 %** and inside the IEC 61672-1 limits (S 3.4…5.3 dB/s, F ≥ 26 dB/s) (linear fit, R² ≥ 0.99; v1.123: ±10 % instead of ±0.2/±2 dB/s, the linear-phase G smears the decay slightly); the readout's onset delay vs the signal stop is reported (expected ≈ the G FIR's half-length; ≈ 0 with the cal shape off). Also the rise: a 1 kHz tone burst of 200 ms reads within IEC 61672 limits (S: −7.4 dB ± 1, F: −1.0 dB ± 1 relative to the steady level of the same tone). Run with and without a mic cal (G on/off).
  - **Owner observation (2026-12-25, 4ae5c87):** einmessen decays **slower** than REW (steady levels within 0.1 dB). The engine's exponential is IEC-correct by construction (slm.js), so the suspects in order: (1) any smoothing, easing/tweening, peak- or max-hold between the published value and the **big on-screen number** (worker-ui; the test must also run on the displayed value); (2) a second SLM instance or a different τ feeding that readout; (3) the G FIR's latency and ±L/2 time smear (shifts, ≈ 0.17 s smear, not a slower slope).
  - **If the slope passes but the owner still sees a difference to REW:** it is the readout latency of the linear-phase G FIR (≈ 0.35 s), not the time weighting; then G becomes minimum-phase (≈ 20 ms, E-61a v1.105 already allows it).
- **E-61c (v1.119, owner request + BUG-103/Z findings) Readout rate and latency of the SLM.** Published SLM values (LAS/LAF/LZ…, Leq, LCpeak) update at **≥ 5 Hz** (every ≤ 200 ms) with the latest value; the IEC time constants are unchanged (E-61b). **Cause found in the code (calshape.js):** the E-61a FIR (L = 16384) runs overlap-save with M = 2L, i.e. a hop of 16385 samples (0.34 s at 48 kHz): the SLM's exponential only advances when a block comes out, so the readout moves in ≈ 0.34 s steps and lags by L/2 + hop ≈ 0.51 s. A lag of 0.5 s at 4.34 dB/s reads ≈ 2 dB high during a Slow decay, which looks like a slower decay. **Rule:** the G filter's hop ≤ **0.1 s·fs** (overlap-save with a shorter hop on the same M, or partitioned convolution), so the exponential advances at least every 100 ms; total SLM latency ≤ 0.3 s (linear-phase G) — or ≈ 0.1 s with a minimum-phase G (allowed, E-61a v1.105). The UI throttle (≤ 15 fps) stays. **Test (extends E-61b):** on the published values, the interval between successive value changes ≤ 0.2 s (p99) with G on and off; the E-61b decay slopes hold; the onset delay after a stop ≤ 0.3 s. Hypothesis until the comparison rig confirms it (tests/live SLM rig).
- **E-61d (v1.119, open, owner: Z reads ≈ 6 dB low vs REW, A matches) Z-weighting band and LF cal.** Hypotheses (A suppresses < 100 Hz, so the gap sits in the LF/infrasound): (1) einmessen's Z band (E-61a: LR4 HP at 10 Hz) vs REW's (likely the full input band); (2) the ±12 dB clamp of G where the UMIK's cal boosts its LF roll-off by more; (3) the hold below the cal file's lowest frequency. **Target:** einmessen's LZ matches REW's Z within 0.5 dB on the same input; the band and clamp variant is chosen from the comparison rig's data (Z computed for: einmessen as built; full cal, no clamp, 10 Hz HP; full cal, no HP below 1 Hz DC block), not by assumption. Acceptance test then: pink noise plus a 15–30 Hz rumble component 10 dB above the pink in that band, einmessen LZ vs the reference computation of the chosen variant within 0.5 dB.
  - **(v1.127, owner decision 2026-12-25: "A way to switch between IEC and REW would probably help. IEC is the default.") Two Z variants; resolves BUG-106.** Confirmed by the live rig (worker-design, lane/slm-rig 12a5f75): a large share of the room's Z energy lay below 10 Hz; einmessen's IEC Z ≈ the reference with its band, REW ≈ full cal + a 1st-order high-pass at 2.02 Hz (per-window 1.5…2.4 Hz, residual ±0.13 dB).
    - **IEC Z (default):** as E-61a: G = −clamp(cal − cal(1 kHz), ±12 dB), held at the file's edges, LR4 high-pass 10 Hz, BW4 low-pass 20 kHz. Label **"dB(Z)"**, figures LZS/LZF/LZeq; tooltip "Z per IEC 61672: flat 10 Hz–20 kHz".
    - **Source of the 2.0 Hz (team-lead ruling, BUG-079):** Z wide is defined as **REW's Z band**: full cal correction, a 1st-order high-pass at ≈ 2 Hz, the BW4 low-pass at 20 kHz, i.e. a property of REW's SPL meter with its high-pass off (REW 5.40 Beta 157 per ~/hacks/rew-api notes; the rig records the version it read). The constants describe REW's meter, not any rig. The comparison rig only **verified** that band against REW on a real signal (lane/slm-rig 12a5f75: 1st order, 2.02 Hz, per window 1.5…2.4 Hz, residual ±0.13 dB); the room that signal came from is irrelevant to the definition, and the user's cal file enters only at runtime. No documented REW value for the meter's lower band edge has been found; if REW documents one, that value replaces the 2 Hz and is cited here.
    - **Z wide (REW-compatible), on request:** the full cal correction (clamp widened to ±20 dB only as a guard against broken files; held at the file's edges), **a 1st-order high-pass at 2.0 Hz** instead of the LR4 at 10 Hz, the same BW4 low-pass at 20 kHz. Label **"dB(Z wide)"**, figures **LZwS/LZwF/LZweq**; tooltip "Z down to about 2 Hz, like REW's Z: includes infrasound that IEC Z leaves out; can read several dB higher in rooms with strong infrasound".
    - **Only Z has two variants**; A and C stay IEC (E-61a; their weighting already removes < 10 Hz). The choice is a display setting (default IEC Z, remembered like the other display settings, per browser), never automatic; each stored or exported Z value carries its variant, so the place it's remembered doesn't matter for the data.
    - **Everywhere a Z value appears** (today: readouts, Leq history and telemetry; exports, meta.json and the session file once they hold SLM figures, which they don't yet) it carries its variant: field `weighting: 'Z' | 'Zwide'` plus the band text ("10 Hz–20 kHz" / "≈ 2 Hz–20 kHz"); a value without the field is IEC Z. No safety path uses Z (display only), so nothing else changes.
    - **Tests:** Z wide vs an analytic reference (full cal + HP1 2.0 Hz) within 0.1 dB on the synthetic infrasound room of tests/py/test_rew_edge.py; IEC Z and A/C unchanged (existing tests); Z wide vs REW on the committed rig snapshot within ±0.2 dB (median over **Leq windows**; instantaneous Slow values against a polled meter can't meet it); Z wide's realised filter within 0.2 dB of its band from 20 Hz to 20 kHz and within 1 dB from 4 to 20 Hz (1/6-oct power mean; the 1st-order 2 Hz high-pass may run as an IIR after the cal-shape FIR, since a 16384-tap FIR can't resolve it); every exported/telemetry Z value carries the variant field.
  - **(v1.124, worker-design synthetic analysis) Leading hypothesis: a definition difference, not an error against IEC.** With the committed cal file, einmessen's Z (LR4 10 Hz, ±12 dB clamp, hold) is within ≈ 0.5 dB of IEC Z (flat 10 Hz–20 kHz) in every synthetic room, rumble 15–30 Hz up to +20 dB included; the clamp never acts (max G +5.75 dB); the hold matters only with content < 10 Hz. A −6 dB gap needs a meter that counts energy **below 10 Hz**; REW's SPL meter reports highPassActive: false. Infrasound ≈ 25 dB above the pink in 3–10 Hz would give ≈ −6 dB. **Decision pending the rig data** (1/3 oct from 1 Hz; ref_iii vs REW, ref_i vs einmessen). If confirmed, it's an owner question, not a fix: keep IEC Z (10 Hz–20 kHz), labelled "Z (10 Hz–20 kHz)", with a note that REW's Z also counts infrasound, or offer a wide-band Z matching REW.
- **E-62** Mic − programme difference ("approximate (power ratio)"): exponential τ ≥ 10 s (default 15 s), the same for both; diffDb per 1/6 oct = 10·log10(P_mic/P_prog);
  hide bands with P_prog < strongest − 50 dB, or P_mic < mic ambient + 10 dB (ambient from an explicit 10 s "capture room noise"; > 30 min or none → `ambient-stale`, rule
  omitted and marked); normalisation: median over 200 Hz–2 kHz → 0 dB, offset shown. Independent clocks, delay and drift are irrelevant for power spectra.

## 13. Open AE items
- **OI-1 → E-80 (v1.37, D-052): dB SPL from the cal file.**
  - **(v1.120) Where S_nom = −30 + 3.0103 comes from** (research 2026-12-25; no miniDSP-published formula was found, and none for "−18 dBFS at 94 dB SPL"):
    - John Mulcahy (REW's author), 2015, https://www.hometheatershack.com/threads/understanding-spl-offset-umik-1.134857/: "The cal file sensitivity figure is the dBFS input reading for 100 dB SPL with the input volume set to 100%, which is 24 dB of digital gain. The UMIK internal gain (18 dB in your case) is taken into account in the cal file sensitivity figure…" (the 100 dB figure "is from info provided by miniDSP"). **Derivation:** dBFS at 94 dB SPL at 0 dB digital gain = S − (100 − 94) − 24 = **S − 30**. Consistent with that thread's user data (gain + SPL offset ≈ 125 dB).
    - Mulcahy 2022, https://www.avnirvana.com/threads/umik-1-sensitivity.10637/: "…the dBFS reading is based on a full scale sine being −3.01 dBFS, not 0 dBFS." The **+3.0103** converts that convention to REW's dBFS scale (inferred; no source states the step).
    - REW help, https://www.roomeqwizard.com/help/help_en-GB/html/calfiles.html: the sens factor is "usually the input dBFS reading the mic will produce when driven by a 94 dB calibrator with the input volume set to maximum"; no formula.
    - **Open contradiction:** the 2015 post says 100 dB SPL, the 2022 post and the help say 94 dB; the 2015 reading (100 dB, 24 dB digital gain) is the one that reproduces REW's dBFSAt94dBSPL exactly.
    - AGain: "taken into account in the cal file sensitivity figure" (2015) suggests REW does not add it again; not documented. **v1.121: therefore no shift.** Mulcahy's statement that the internal gain is already contained in the Sens Factor is the only evidence, and a 1:1 shift on top would count the gain twice. So S_nom = −26.99 for every AGain; AGain ≠ 18 keeps splStatus 'provisional-gain' (display only, not for targets/limits) until verified, since it's undocumented. This supersedes the 1:1 shift of v1.110.
    - **Confirmed for:** UMIK-1 at 18 dB (the committed mic fixture, a cal file without an AGain line): REW's dBFSAt94dBSPL reproduced exactly, and the live reading matched REW within 0.1 dB (build 4ae5c87). Not yet confirmed for UMIK-2 or other gains.
  - **(v1.109, live 2026-12-25, REW API GET /audio/input-cal: dBFSAt94dBSPL for the committed mic fixture equals −30 + 3.0103 + S_cal exactly, S_cal = the file's Sens Factor) S_nom corrected: −18 → −26.99 dBFS** (= −30 + 10·log10 2), the REW convention, which decomposes exactly as dBFSAt94 = −30 + 3.0103 + SensFactor; **σ = +1 confirmed** (REW adds SensFactor the same way). New total for this file: L_SPL = L_E01 + 3.01 − cal(1 kHz) + K, K = 94 − S_nom − SensFactor → **≈ 9 dB above the old offset** (the old value read ≈ 9 dB low, matching the observed 9.1 dB(A) gap to REW). Still provisional until verified with a 94/114 dB calibrator. Derived values that used the old offset (e.g. '−25 dBFS ≈ 89–91 dB SPL') shift by +9 dB: −25 dBFS ≈ 100 dB SPL with the UMIK-1 at AGain 18. **Gain rule (v1.121, replaces the v1.110 1:1 shift):** S_nom = −26.99 for **every** header AGain G (the Sens Factor already contains the mic's internal gain, Mulcahy 2015, see v1.120; a shift would count it twice). Only G = 18 is confirmed against REW; for G ≠ 18 the SPL is **display only**, marked "≈ (estimated)" (splStatus 'provisional-gain'), and is **never** used for SPL targets or SPL hearing limits (relative mode there) until verified with a calibrator for that cal + input → K stored as verified. **(v1.116, team-lead; supersedes the no-AGain sentence) No AGain in the header → assume the nominal 18 dB, as REW does** (REW with the committed mic fixture, which has no AGain line, reports dBFSAt94dBSPL = −30 + 3.0103 + S_cal exactly, i.e. 18 dB, no shift): S_nom = −26.99, splStatus 'provisional' plus info **'gain-assumed-18'**, shown plainly ("The calibration file doesn't state the mic's gain setting; assuming the standard 18 dB, as REW does.") — a visible note, not a dialog or block; it counts as a valid cal for SPL mode and BS-1 like AGain 18. A user-entered gain overrides the assumption (optional). AGain present and ≠ 18 → no shift, 'provisional-gain' (display only; v1.121). **'unsupported-gain' remains only for an AGain line that is present but unreadable** (non-numeric, or outside 0…60 dB): the file says something we can't trust, so no 18 dB assumption → no cal-derived SPL (relative mode) unless the user enters the gain. A file without a Sens Factor has no SPL at all (separate status 'no-sensitivity'). Tests use synthetic header values, including a G ≠ 18 case (status 'provisional-gain', S_nom unchanged at −26.99, i.e. the same dBFS-at-94 as for G = 18), plus the acceptance test on the committed real mic fixture in tests/fixtures/mic/ (no AGain): dBFS-at-94 (AES) = REW's value for that file, −30 + 3.0103 + S_cal, within 0.001 dB, status 'provisional', info 'gain-assumed-18'.
  - **Formula (provisional, to be verified):** L_SPL = L_E01 + 3.01 + 94 − S_nom − σ·SensFactor, where L_E01 = level in our convention (sample RMS, E-01; +3.01 = conversion to
    AES17/sine reference, in which calibrator and nominal sensitivity are specified), S_nom = **−26.99 dBFS since v1.109** (= −30 + 10·log10 2, the REW convention; it was −18, miniDSP's published nominal "94 dB SPL at 1 kHz → −18 dBFS", ≈ 9 dB off — see the v1.109 note), and
    SensFactor from the header. **Sign σ = +1 provisionally** (reading: a negative SensFactor = a less sensitive unit → higher SPL for the same dBFS). For a synthetic example
    (SensFactor −2.000; pre-v1.109 S_nom): L_SPL = L_E01 + 117.01 dB. The other sign would give L_E01 + 113.01 (2·|SensFactor| = 4 dB less); resolved in v1.109 (σ = +1, from REW's own dBFSAt94dBSPL).
  - **v1.41 precisions (worker-engine):** cal(1 kHz) is **always** subtracted (exact for normalised and non-normalised files): L_SPL = L_E01 + 3.01 − cal(1 kHz) + K with
    K = 94 − S_nom − σ·SensFactor (provisional) or K from verification. Calibrator: K = L_cal − (L_E01,tone + 3.01 − cal(f_cal)), L_cal = the calibrator's nominal level (94 or 114 dB SPL),
    f_cal its frequency. splVerified applies only if calSerial + calSha256 match the loaded cal (else ignored + `spl-verification-other-cal`).
    Scope now: SLM/meters/dock plus the broadband room-noise figure (A-weighted from the bands, "≈ x dB(A)"); RTA bands in dB SPL later; transfer functions stay relative.
  - Weighted values (A/C/Z, E-61 weighting, 0 dB at 1 kHz) get the same offset. The cal curve in this file is ≈ 0 dB at 1 kHz (0.05 dB at 850 Hz), so no extra term; for files
    that aren't normalised, subtract the cal value at 1 kHz. The SLM applies the cal curve shape since E-61a (v1.103).
  - **Gain setting (v1.42):** the UMIK-1 reports its gain in the device label (e.g. "Umik-1 Gain: 18dB"). Rule: device gain G_dev = parsed from the label (/Gain:\s*(-?\d+(\.\d+)?)\s*dB/);
    cal gain G_cal = `AGain` from the header if present, **otherwise 18 dB** (the UMIK-1 default; the owner's REW setup also used this cal file at 18 dB, rew-api/REW-API-NOTES.md).
    - G_dev = G_cal → normal (status provisional/verified as above).
    - G_dev ≠ G_cal → warning `mic-gain-mismatch` ("The mic's gain setting ({G_dev} dB) differs from the one the cal file assumes ({G_cal} dB); dB SPL readings are unreliable"),
      status stays **provisional**, **no automatic compensation** (it isn't documented whether a gain change acts 1:1 before the converter).
    - Label without gain information → warning `mic-gain-unknown`, provisional.
    - A stored verification also records G_dev and applies only at the same G_dev.
    - Note: only a calibrator (94/114 dB) checks the sensitivity and the gain assumption themselves.
  - **Display:** primary "≈ x dB(C) SPL" with the label **"≈ dB SPL (from the cal file, not yet verified)"**; dBFS secondary. No cal file, no SensFactor, or an unknown format →
    dBFS only. **All safety limits stay in dBFS, unchanged** (E-11, E-14b, A0, E-70); SPL is display only.
  - **Verification procedure (v1.122: calibrator only; the REW comparison was removed by the owner):**
    1. Fit a 94 dB (or 114 dB) calibrator at 1 kHz on the mic; einmessen plays nothing.
    2. einmessen reads the tone's L_E01 (Z, Leq over 10 s).
    3. K = L_cal − (L_E01 + 3.01 − cal(f_cal)) (v1.41), L_cal = the calibrator's nominal level, f_cal its frequency.
    4. Store per cal file (SERNO + SHA-256) and input gain: `splVerified {method: 'calibrator', K, calibratorDb, fHz, date}` → label "dB SPL (checked with a calibrator)".
       Afterwards L_SPL = L_E01 + 3.01 − cal(1 kHz) + K, which takes precedence over the formula (K replaces 94 − S_nom − σ·SensFactor).
- **OI-2 (cal order, architecture §10 item 4):** after vs before the IR window. It stays "after" (A8 bit-exact) until the AE has reviewed the AD measurement.

## 14. Continuous measurement: shifted copies of one sequence (v1.136, MUST; plan.method 'cont', next to the Hadamard blocks)

**Decision (owner, 2026-12-25, via the team lead, on the AE's measured comparison):** "Whenever AE comes back, build the recommendation." The team lead confirmed
method (c) on the measured numbers. The evidence is in `docs/notes/continuous-estimator/` (comparison.md, shifted.py, hadamard_sliding.py, ls_deconv.py,
drift_correct.mjs, bench2.mjs; lane/spec 9f850a9). (v1.140) This section is authoritative for every take with **plan.method = 'cont'** (architecture §3.3a). For those takes it takes precedence over §1.2, §1.3, §2.3, §3.1,
§4.1, §5.1 (B blocks), §5.5 and §11b, which describe the Hadamard block method. Takes with plan.method = 'hadamard', or no method, keep using those
sections unchanged. **Both paths stay working side by side.** The Hadamard path is removed only after the continuous path has worked live for the owner,
and only with her yes. The ladder (A0, E-70…) and its stimulus are not changed by this section; they are the same for both methods.

**In plain words:** all outputs play the same pink noise sequence at the same time, each one delayed by its own fixed amount Δ, around a loop of length L.
Because the sequence repeats every L samples, any L samples of the mic recording can be deconvolved against that one known sequence. The result contains
every output's impulse response side by side, output c in its own time slot [c·Δ, c·Δ + Δ). Every output plays full-band all the time, so the crossover
regions of sub and tops are excited at the same time, as in real use. A new result is available on every hop. The take runs until the owner stops it.

**E-100 (MUST) Stimulus.**
- One periodic pink sequence x of length L: E-03 steps 1–8 unchanged, with one seed (seed₀ = 4242). That covers crest, rotation, Float32 and the E-05
  reference X = FFT_L of the Float32 period actually written.
- Outputs are numbered c = 0 … C−1 in the measurement order. Output c plays its own copy, circularly delayed by c·Δ:
  x_c[n] = g_c · (HP_c ∗ x)[(n − c·Δ) mod L].
  - g_c is the confirmed level of output c (ladder, E-70).
  - HP_c is its E-03b stimulus protection high-pass (in the spectrum, zero phase). It is unchanged: mandatory where E-03b says so, and any confirmed
    protectionHpHz applies.
- The program is one multi-channel buffer of one period L, played in a loop by sample-exact continuation (E-54: same plan and level, no fade at the seam).
  It goes through the governor like any program.
- Start: normal fade-in T_fade at the confirmed levels, with no slow ramp (D-050 amendment 3).
- End: normal fade-out T_fade on STOP or "finish take", or on any existing stop (E-14b watchdog, checks-stalled, governor refusal, device/topology/mic change).
- No time limit and no automatic end.

**E-101 (MUST) Δ, L and the slot guard.**
- Slot budget for every output c: **T_pre + (D_c − D_min) + T_tail ≤ Δ/fs**.
  - D_c is output c's arrival (E-102). D_c − D_min is the distance and latency spread; 17 m = 50 ms.
  - T_pre is the pre-guard for non-causal parts: the zero-phase stimulus high-pass, a phase-corrected FIR it is measured through.
    Default **0.1 s**, at least max non-causal + 20 ms. Use 0.6 s when measuring through a 500 ms linear-phase FIR (as §0).
  - T_tail is the reverb tail that fits before the next slot begins.
- **Leakage rule (measured, comparison.md):** the tail of output c that runs past the end of its slot lands in slot c+1.
  - Leakage ≈ **−60 · T_tail / RT dB**, re output c+1's response. RT is the reverb time.
  - The sim matches this within 2 dB. Δ = 0.30 / 0.46 / 0.60 / 0.91 s gave −36 / −54 / −72 / −75 dB at RT 0.5, and −22 / −34 / −45 / −67 dB at RT 0.8.
  - The sim floor is about −75 dB, from the reference band edges.
  - The last slot leaks into slot 0 (circular).
- **Choice of L (per rate):**
  - Δ_min = 0.9 s. **L = the smallest power of two with floor(L/C)/fs ≥ Δ_min**, and **Δ = floor(L/C)** samples.
  - The spare L − C·Δ samples (< C) go to the end of the last slot.
  - Resulting values:

    | Outputs C | 44.1 / 48 kHz: L | Δ at 48 kHz | Reaction time L/fs at 48 kHz | 96 kHz: L |
    |---|---|---|---|---|
    | 1 | 65 536 | — (one slot = L) | 1.37 s | 131 072 |
    | 2–3 | 131 072 | 1.37 s / 0.91 s | 2.73 s | 262 144 |
    | 4–6 | 262 144 | 1.37 / 1.09 / 0.91 s | 5.46 s | 524 288 |
    | 7 | 524 288 | 1.56 s | 10.9 s | 1 048 576 |

  - With C = 3 at 48 kHz and the defaults, T_tail = 0.91 − 0.1 − spread s. That is ≈ 0.8 s, so leakage ≤ −60 dB at RT 0.8.
  - C = 1 is today's live-TF signal (§12 mode (a)), and §14 then is §12 with a stored take.
- **Data only, no rule:** after each period the engine reports per output tailDb, the energy in the last 50 ms of its slot re its peak (as E-21 (b)). The
  result shows it, e.g. "the room's reverb reaches the next output's slot at about x dB". There is no warning threshold, no stop and no automatic change of L.
  A longer L for very reverberant rooms is a labelled proposal for the owner, not part of this section.

**E-102 (MUST) Arrival and slot alignment.**
- Arrival per output: E-19 (matched filter of the recording against output c's own played signal from t = 0), with the **lag range [0, Δ)**.
  - Why that range: another output c′ contains the same sequence shifted by (c′ − c)·Δ mod L, so its false match lies at lags ≥ Δ.
  - Hence the requirement: every arrival D_c < Δ (system latency plus distance; Δ ≥ 0.9 s).
  - An arrival outside the range has no valid peak, so it gets the existing E-19 outcome for that output. There is no new rule.
  - The E-19 peak validity criterion (≥ 15 dB) is unchanged.
- D_min = min over valid outputs of D_c; **D_shift = round(D_min − T_pre·fs)** (as §2.2).
- After the D_shift rotation, output c's response sits in slot c, **h_c[i] = h̃[(c·Δ + i) mod L]**, i = 0 … Δ−1. Its index i means absolute time (D_shift + i)/fs on
  output c's own time axis. **t0S = D_shift/fs for every output** (the E-33 contract, unchanged).
- tPeakS / t_onset / polarity per output per E-34 on h_c.

**E-103 (MUST) Analysis per hop.**
- **Hop:** max(1024, L/128) samples at 44.1/48 kHz, and twice that at 96 kHz. That gives 1024 for L ≤ 131 072 (21.3 ms at 48 kHz, ≈ 47 new results per second).
- **First valid window:** ends ≥ startFrame + T_fade + D_max + T_tail,max + L (steady state: every output's response has filled one whole period), as E-54a.
- **Per hop**, the newest L-long window with start o:
  - It is read at the drift model positions (E-104).
  - Y_n = FFT_L(window).
  - **H̃_n(k) = Y_n(k)·e^(−j2πk·(o − D_shift)/L) / X(k)** for k_lo ≤ k ≤ k_hi, else 0 (as E-50/E-29).
  - h̃_n = IFFT_L(H̃_n · W), with W the E-32 band taper.
  - Slots per E-102.
  - Per output: **H_c,n = DFT_Ns(h_c,n zero-padded) / (g_c · |HP_c|)**, Ns = the next power of two ≥ Δ. Its valid band is the E-03b valid band of that output.
- The slot is a rectangular cut, as simulated. It holds ≥ 0.9 s, so the design window (METHOD §3: −20 … +500 ms around t_ref) lies fully inside it
  whenever T_pre ≥ 20 ms.
- **CPU (measured, engine FFT, node 24, 3 outputs):** 3.2 / 7.1 / 16.1 ms per hop at L = 65 536 / 131 072 / 262 144. That is 15 / 33 / 75 % of one core at a
  1024 hop, and ≈ 37 % at the L/128 hop for L = 262 144. It runs in a worker, never on the audio thread.
  (v1.141) The full live worker as built (worker-engine, engine-cont e4e174b, node, 3 outputs, L = 131 072, hop 1024) measured ≈ 68 % of one core: the
  estimator 54 % (FFT floor ≈ 40 %, plus reading each window at the drift-model positions) and the per-hop events 14 %. The default hop stays 1024
  (≈ 47 fresh results per second; the owner asked for a high refresh rate). Hop 2048 is her option, not a default.
- **(v1.141) Keeping up with real time (MUST):** the worker always analyses the **newest** window. If a hop's result isn't finished when the next hop is
  due, the hops in between are skipped (the update rate drops for that moment) and never queued, so the live view never lags behind the sound. No
  warning and no stop are attached to it. The stored take is unaffected, because E-105 computes it from the recording's complete periods, not from the
  live hop results.

**E-104 (MUST) Drift: continuous lag tracking + the existing resampler.**
- **Live:** E-51 unchanged, applied to the combined H̃_n.
  - Drift model m(τ) = τ + a + b·τ.
  - Every window is read at the model positions with the E-27 Kaiser kernel (per rate, §0.1).
  - Each window's lag is measured against the running average of H̃, in bins ≤ 2 kHz, recorded at the window centre.
  - a and b are refit by a line over the last 30 s. The ρ gate, warm-up and slip handling (v1.23/v1.24 refinements) are as written.
  - The lag is measured on the combined response, all slots together, so every output contributes.
- **Stored take:**
  - ε = the fit over the whole take's lags.
  - The **original** recording is resampled with E-27 (y′[j] = y(j·(1+ε)) from the playback start), once, with a residual check as E-28 (re-fit on y′,
    resample the original with ε + ε_res, ≤ 2 iterations, |ε_res| ≤ 0.001 ppm).
  - A slip found by the E-51 slip test: the lag model takes the step into a from that point (as E-51). Windows straddling the step are not used, and the
    rest of the take is used.
  - **(v1.142) Slips in the stored take, as built (worker-engine, lane/cont-finish 7299ba4; AE-reviewed):** if the live track saw any slip, the places
    and steps are measured again on the take itself, because the live track can't be relied on for either:
    - after a repair, the track rebuilds its reference from windows that straddle the step;
    - it can't place a second slip within about 3.6 s of the first.
  - How the take itself is measured:
    - The take is resampled with ε only. The delay of every window, at a hop of L/8, is measured against **one fixed reference**: the first period.
    - A window is "pure" when its delay equals the previous window's within ±0.05 samples. Runs of pure windows are plateaus; a plateau counts if
      its level is a whole sample (±0.2) or it is ≥ 3 windows long.
    - Between two plateaus differing by > 0.3 samples lies a slip. Its step is measured **locally**: the mean of the last ≤ 3 pure windows before
      against the first ≤ 3 after. That keeps a residual ε error out of it. A step within ±0.2 of an integer is that integer.
    - Every period overlapping the slip's zone (the gap between the plateaus ± one hop) is dropped.
    - Pass 2 resamples **piecewise**: one common ε, plus a lag offset per segment, stepped at each slip. Segment 0 is the reference (r = 0), and each
      boundary lies inside its dropped zone.
    - A take without a slip is processed exactly as before.
  - Measured: one slip of −1 sample, noise off, against the same take without the slip: |H| within 0.0003 dB, tPeak within 0.001 ms. Two slips 3 s
    apart: both steps −1, tPeak within 0.003 ms.
  - **Known limits, data only, never a stop:**
    1. A slip in roughly the first 3 s of a take isn't detected: the track needs 10 lags first. Such a slip lies before or within the first period,
       so it can't mix periods. At most it offsets the arrivals by the slip (about one sample, 0.02 ms) and may spoil an arrival note.
    2. If the first period itself contains a slip (`slipStepUnmeasured`), the offsets are tied to the first clean plateau. The stored arrivals can
       then be off by up to the first step against r = 0. A clock slip is common to the whole mic stream, so every output shifts equally; relative
       timing and alignment are unaffected. It is recorded in the take's data; the take carries the 'clock-slip-repaired' note.
- **Why this is required (measured, comparison.md):** uncorrected, 20 ppm leaves +4 dB error at 2–16 kHz in one window. The engine resampler with known ε
  restores −74 … −85 dB at 20 and 100 ppm. ε read from the recording over only 5.5 s (20.10 vs 20 ppm) left −46 dB at 2–16 kHz after re-aligning the
  constant delay. A longer tracking baseline lowers it.
- **Lag and slip notes (v1.139, aligned with main's hotfix-slip and §0a "warnings never block"):**
  - If fewer than 80 % of the take's windows had a reliable lag (ρ ≥ 0.5), the take gets note 'lag-unreliable'.
  - If the slip test is unreliable (common lag σ > 0.1 samples), it gets note 'slip-detection-unreliable'.
  - A detected slip is repaired as above and recorded as note 'clock-slip-repaired'.
  - These are notes only. They never make a take 'unverified', never stop it, never exclude it from a design, and never force a Redo. The take is kept
    and used like any other; the notes are shown with it.

**E-105 (MUST) Quality from the period-to-period variation.**
- The stored take uses every complete, slip-free, steady-state period p = 1 … P:
  - the non-overlapping L-windows on y′, aligned to the period grid;
  - per output, H_c,p, as E-103.
- **E-35 applies with B := P:**
  - H̄_c = mean over p;
  - σ²(k) = 1/(P−1)·Σ|H_c,p − H̄_c|²;
  - N̄ = σ²/P, Ŝ, SNR_avg, SNR_per (period) = Ŝ/σ², γ² = SNR_per/(1 + SNR_per).
- E-36 smoothing, E-37 resolution SNR and E-37a Q10 are unchanged.
- P ≥ 2 is needed for a quality figure. With P < 2 the take has no SNR yet and shows "collecting", as E-52, with no other consequence.
- **Noise (measured, room noise 10 dB below the speakers, RT 0.5):**
  - one window: about −10 dB;
  - 3 periods (8.2 s): −14 dB;
  - averaging gains 3 dB per doubling of the take, as the old method did for the same time.
- What σ² contains: room noise, time variance (people, air, a moving mic) and residual jitter.
- What it does **not** contain (E-106): deterministic, periodic errors such as distortion and the tail leakage of E-101.

**E-106 (MUST, display only) Known property: distortion spreads into every slot.**
- One output's harmonic distortion is periodic with L but not correlated with the sequence. After deconvolution it is spread evenly over the whole period,
  so into every output's slot.
- Measured (comparison.md, one output with 2nd- and 3rd-order products at about −40 / −28 dB re its signal), the products appear:
  - in its own slot at −40 … −45 dB (2nd order) and −30 dB (3rd order, mostly the correlated part, a real level change);
  - in the other outputs' slots at −39 … −46 dB (2nd order) and −33 … −45 dB (3rd order).
- Because it repeats every period, it is **not** visible in σ² or γ².
- **Display only:** the result's method note states this property in plain words (UX wording). No detector, warning, threshold or stop is attached to it.
- (In the Hadamard method, 2nd order is rejected into the unused Hadamard row. 'cont' takes don't have that advantage.)

**E-107 (MUST) Live per-output TF and coherence feed (US-007 / architecture §14 contract; the UI renders at its own rate, ≤ 60 fps).**
- Per hop and per output c, the engine publishes:
  - **magDb and phase** of the averaged H̄_c (E-52 exponential averaging of H_c,n; τ options 1, 2, 4, 8, 16 periods and ∞; **default 2 periods**,
    5.46 s at L = 131 072);
  - **coherence γ²_c** (E-52 / E-52a with N_eff counted in independent periods L);
  - **latestDb**, the magnitude of the newest window H_c,n alone, which reacts within one period L (2.73 s at L = 131 072);
  - **delayMs** (E-53 on h_c);
  - **tailDb** (E-101);
  - **lag / ε** (E-104).
- Display smoothing per E-54a.
- "Reset averaging" as E-51. Every hop is a fresh window. Averaging and coherence follow τ; the newest window follows L.
- The same feed drives the measurement screen and the live view. A stored take is the E-105 result over the take's periods.

**E-108 (MUST) Safety layers unchanged.**
- Every program goes through governor.arm/check: E-90 cap, SAFE-2 per-driver limits, E-03b minHp with the existing refusals.
- Per-output levels are the confirmed ladder levels, raise-only rules as before.
- The E-14b acoustic watchdog uses the existing channel-sum expectation (E-70a: the power sum of the outputs playing).
- The gate, checks-stalled, STOP/Esc, T_stop and the E-18 clip rule are unchanged.
- This section adds **no** stop, warning, threshold, hold or confirmation.

**E-109 (MUST) Acceptance (sim, QE; numbers from the committed sims; tolerances leave margin over the measured values).**
- 3 outputs, 48 kHz, L = 131 072, T_pre = 0.1 s, arrival spread 10 ms, reference band as comparison.md. Bands 40–200 / 200–2k / 2k–16k Hz.
- **(1) Separation, no noise, no drift:**
  - RT 0.5: crosstalk ≤ −65 dB and own error ≤ −65 dB in every band;
  - RT 0.8: crosstalk ≤ −55 dB.
- **(2) Drift 20 and 100 ppm** (mic resampled by a reference kernel, the engine's own tracking and E-27), 30 s take: own error ≤ −40 dB at 2–16 kHz and
  ≤ −55 dB below 2 kHz, after removing the constant delay a.
- **(3) Room noise** 10 dB below the speakers, 10 s take: own error ≤ −12 dB, and the E-105 SNR agrees with the measured error within 3 dB per 1/3 octave.
- **(4) Reaction:** a −6 dB step on output 1. latestDb shows ≥ 5.5 dB of it within L + T_tail + hop ≤ 3.7 s, and the averaged curve within that plus 3τ.
  Outputs 0 and 2 move by ≤ 0.1 dB.
- **(5) Live feed (v1.141):** soak test of 10 min at the default hop 1024 (3 outputs, L = 131 072, node). The live worker keeps up with real time with a margin:
  - **≤ 80 % of one core** for the whole worker (estimator plus per-hop events), measured as busy time ÷ wall time over the soak;
  - no growing backlog (the hop latency at the end is no larger than at the start);
  - every hop produces a result, with no skipped hops in the soak on the CI machine.
  The old 40 % bound is withdrawn.
- **(6) Long take:** 30 min open-ended in sim, no automatic end, STOP fades out within T_stop.
- **(7) Distortion property (E-106):** 2nd-order product on output 0 at −40 dB. The other outputs' slots show it at −40 ± 6 dB, and γ² is unaffected (≥ 0.99).
  This documents the property; it is not a defect.

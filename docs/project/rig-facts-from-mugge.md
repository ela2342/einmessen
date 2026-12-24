# Owner rig: signal chain and thermal limits (read from ~/hacks/mugge, 2026-12-23)

Source: a read-only extraction from the local mugge repo (files only, no Pi or device access), at the owner's request ("You should have the whole signal chain and thermal load of the tops from mugge"). Paths relative to ~/hacks/mugge. **Test-profile data only (D-032): never product defaults.**

## Chain (per mugge configs; never measured: mugge assumption A35, confidence LOW)
- USBStreamer is ADAT only; the DAC is a **Behringer ADA8200: 0 dBFS = +16 dBu = 4.9 Vrms** (configs/hardware/dac-behringer-ada8200.yml). Older text says +18 dBu (docs/user-journeys.md:157).
- Amp **McGrey PA4504**, 450 W/ch @ 4 Ω (42.4 Vrms max), input sensitivity 1.0 V for full power, so voltage gain ≈ 42.4× (32.5 dB) at full knob (configs/hardware/amp-mcgrey-pa4504.yml). **The amp input clips at ≈ −13.8 dBFS at the ADA8200.**

## Drivers
| | Tops: Markaudio CHN-50P, 1.16 L sealed | Sub: Dayton UMII18-22, 120 L sealed |
|---|---|---|
| Impedance | 4 Ω nominal, Re 3.4 Ω (worst case 3.2 Ω) | 4 Ω, Re 4.2 Ω |
| Sensitivity | 87.5 dB @ 2.83 V/1 m | 90.7 dB @ 2.83 V (≈ 87 dB/1 W) |
| **Power** | **Pe_max 7 W ("CRITICAL")** | 1200 W RMS (the amp limits first) |
| Xmax | **3.5 mm; mandatory HPF 80 Hz** | 28 mm |
| Thermal τ | 10 s (generic model) | 10 s |

## Consequences for einmessen tests (to be confirmed by the AE)
- At the ADA8200, 7 W into the tops is reached at ≈ **−33 dBFS RMS** (sine) at the USBStreamer, after all REAPER gains.
- einmessen −20 dBFS RMS pink through the REAPER Tops reference fader (−26.8 dB) gives ≈ −46.8 dBFS at the USBStreamer, ≈ 0.95 V at the amp output, **≈ 0.3 W into the tops**: ~14 dB below 7 W, *if* no other gain sits in the REAPER path. **The D-018 chain check is what keeps it that way**; raising the Tops fader by ~14 dB above the reference would reach the tops' thermal limit at −20 dBFS.
- **Excursion:** the CHN-50P needs an 80 Hz high-pass; einmessen's ladder plays full-band pink to "full-range" drivers (no stimulus HP). The tops must carry a confirmed protection HP (≥ 80 Hz) in the owner-rig fixture and topology.
- mugge's own −20 dBFS power figures are mutually inconsistent (0.14 W / 1.4 W / 4.5 W / ≈ 108 W computed from its configs): mugge's concern (D-029), reported to the owner only.

## AE assessment (engine-spec v1.48, E-90/E-03b), replacing the estimate above
- My estimate was ~3 dB too optimistic (einmessen dBFS = sample RMS; the ADA8200's 4.9 V refers to a full-scale sine). −20 dBFS via the Tops reference −26.8 dB ≈ 1.34 V at the amp output ≈ **0.56 W into 3.2 Ω (≈ 0.45 W with the 80 Hz stimulus HP), ≈ 11 dB below 7 W**. 7 W is reached at −9 dBFS at the reference gain, or at −20 dBFS with the Tops fader ≈ +11 dB above the reference.
- **With REAPER bypassed (0 dB), −20 dBFS ≈ 270 W into the tops = destruction.** The D-026 output rule (BlackHole 16ch only, never the USBStreamer directly) and the D-018 chain check (attested before every program > −35, D-056/CC20-1) are the primary protections.
- Ruled: every driver with a confirmed protectionHpHz gets a stimulus HP ≥ that value whatever its way; the owner tops: protectionHpHz = 80 Hz, confirmed, in the test topology/fixture.
- New guards for the test profile: a maximum level per driver from Pe_max − 6 dB at the attested gain (tops ≈ −15.1 dBFS per the AE's correction in E-90 v1.53, formula L_max = 10·log10((Pe_max/4)·Z_min) − chainGainDb with chainGainDb +22.56 dB, Z_min 3.2 Ω; the earlier "≈ −12" applied only 3 dB; the −20 cap stays 5 dB below it); an acoustic gain cross-check in the ladder against the stored owner-rig reference (> +3 dB louder per dB of output → stop 'chain-gain-changed'). The mic limit −25 dBFS is **not** a thermal guard for the tops.

## AE ruling (2026-12-23, engine-spec v1.50)
- Owner-rig tops: **protectionHpHz = 100 Hz, confirmed** (= XO/2 at XO 200 Hz; the 80 Hz is mugge's excursion floor). Owner: "the tops only really make sense above 200". Valid measurement range from 67 Hz; the 90–400 Hz alignment band stays valid.
- Thermal: −20 dBFS einmessen via the REAPER Tops reference (−26.8 dB) ≈ 0.56 W into Re 3.2 Ω (E-01 sample-RMS convention; ≈ 0.45 W with the HP) ≈ 11 dB below 7 W. REAPER bypassed: ≈ 270 W, so the chain attestation before every program > −35 is essential.

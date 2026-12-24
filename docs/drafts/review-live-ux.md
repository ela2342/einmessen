# staged tooltip texts for fact check

## term.spl — SPL meter
- short: SPL meter (sound pressure level): how loud it is at the mic, as a weighted level.
- why: ≈ dB SPL from the cal file, dB SPL once verified, else relative dBFS. Indicative, not a class 1/2 meter; safety limits stay in dBFS.
- learn: The SPL meter shows how loud it is at the mic. The big number is one figure (by default LAS: Level, A-weighted, Slow), next to it the average (LAeq) and the loudest peak (LCpeak). With a cal file it reads ≈ dB SPL until verified, then dB SPL; without one it reads relative dBFS, still good for comparing, not for absolute loudness. It's indicative, not a class 1/2 meter for official measurements. Click a figure to make it the big one.

## ctl.din-15905 — DIN 15905-5 preset
- short: DIN 15905-5 preset: LAeq over 30 min and LCpeak, the German event sound standard.
- why: Indicative only: measured at the mic's position with a non-certified setup, not a compliance measurement.
- learn: DIN 15905-5 limits sound exposure at events: the A-weighted average over any 30 minutes (LAeq,30min) should stay at or below 99 dB(A) at the loudest audience position, and peaks (LCpeak) below 135 dB(C). The preset arranges the meter for exactly that. Two caveats: einmessen measures where its mic is, which may not be the loudest audience spot, and its dB SPL is only as good as the calibration (≈ until verified). Use it as a guide to stay well clear of the limits, not as proof.

## term.resolution-limited — Resolution-limited
- short: Resolution-limited: a band too narrow for the analyser, merged with neighbours and greyed.
- why: Showing it separately would invent detail that isn't in the data. Typical at very fine smoothing in the deep bass.
- learn: The analyser splits the sound into frequency bins about 0.7 Hz apart (in the bass) and sums them into bands. A 1/24-octave band at 30 Hz is only about 0.9 Hz wide: barely one bin, and the analysis window smears each bin over about 1 Hz, so the band can't be measured on its own. einmessen then joins it with its neighbours and greys it out, instead of drawing a bar that looks precise but isn't. At 48 kHz the limits are roughly: third-octave from 10 Hz, sixth-octave from 19 Hz, twelfth-octave from 38 Hz, 1/24 octave from 76 Hz. For finer bass detail, use a measurement, which analyses longer.

## term.peak-hold — Peak hold
- short: Peak hold: keeps each band's highest level since reset, as a thin line above the bars.
- why: Shows the loudest moments of music or noise that the moving bars only flash briefly.
- learn: Music changes constantly, so the live bars jump around. Peak hold remembers each band's maximum, which helps spot the frequencies that get loudest: a booming bass note, a sharp cymbal range, a feedback-prone frequency. It records momentary peaks of the averaged bars (with the chosen Fast/Slow averaging), not single samples. Reset it when you change something, otherwise old peaks stay on screen.

## term.programme-input — Programme input
- short: Programme input: an input carrying the music that feeds the PA, analysed next to the mic.
- why: Lets you compare what goes into the system with what arrives in the room, while music plays.
- learn: Choose any input device and channels that carry the programme signal, for example the mixer's main output into your audio interface. einmessen shows its spectrum (RTA, in dBFS, electrical) and level (RMS, peak, true peak in dBTP), and can compare it with the mic (mic − programme). It never plays anything in this mode. Its levels are electrical, so A/C weighting isn't applied by default, and it has no mic calibration. Two separate devices with separate clocks are fine here, because only long-averaged spectra are compared.

## term.rta-diff — Mic − programme
- short: Mic − programme: the difference between the mic and the music input, averaged over 10 s.
- why: A rough picture of the room and system response with music instead of test noise. No phase, no coherence.
- learn: With music playing, einmessen averages the mic's and the programme's spectra over at least 10 s (15 s by default) and shows their ratio band by band, shifted so the 200 Hz–2 kHz range sits at 0 dB. Peaks then mean the system and room make that range louder than the music has it; dips, quieter. It's approximate: music doesn't cover all frequencies evenly, room noise adds to the mic, and reverberation blurs it. Bands where the music is too weak (50 dB below its strongest band) or the mic barely rises above the room noise are hidden. For a real measurement use the test noise.


# Workflow: staged tooltip texts for fact check

## term.take — Take
- short: Take: one measurement of a position; the newest good take is used, older ones are kept.
- why: Re-measure a noisy position without losing the old data; compare or go back at any time.
- learn: Each time you measure a position you get a take, numbered per position (take 1, take 2, …). The newest good take becomes active and is what Analyze and the designs use; older takes are kept as superseded, with their results, so you can compare them (Compare takes) or make one active again. To save space, superseded takes drop their raw recording unless pinned. A take that no longer matches the setup (another sample rate, a driver moved to another output) is marked invalid and left out.

## term.unverified-take — Unverified take
- short: Unverified take: its clock-slip check was inconclusive; left out of designs by default.
- why: High noise can hide a dropped sample, which would shift timing at high frequencies. Redo it when it's quieter.
- learn: einmessen checks every recording for a clock slip, a sample lost or added somewhere, which would shift the timing of everything after it. In a noisy room that check can't decide. Such a take is marked ◐ unverified: its bass and overall shape are usually fine, but its high-frequency timing can't be trusted. It's left out of designs unless you choose “Use this take anyway”, and the design then records that. The better fix is to measure that position again in a quiet moment.

## warn.few-positions — Few positions
- short: Few positions: fewer than 3 measurement positions for a driver; the correction may misfit.
- why: With one or two points the correction may follow interference that only exists at those points.
- learn: A correction from one or two points follows interference that only exists there (comb filtering between speakers, a single room mode). At other seats the correction can then make things worse. Measure 5–7 positions within about 50 cm of the head.

## warn.positions-recommended — 5–7 positions recommended
- short: 5–7 positions recommended: 3–4 positions work; 5–7 represent the listening area better.
- why: More positions average out seat-to-seat differences, especially in the bass, where they're largest.
- learn: Every position hears the room a little differently: in the bass, a few centimetres can change a room mode by several dB. The spatial average over several positions keeps what all seats share (the speaker and the room's broad character) and averages out what only one spot has. With 3–4 positions that works, but single points still pull the average; 5–7 spread within about 50 cm of the main listening position give a correction that fits the whole area. The default position pattern has 7.

## term.verify — Verify measurement
- short: Verify measurement: measures through your playback system with the filters loaded.
- why: It checks the prediction against reality. Never used for the design itself.
- learn: After loading the filters into your playback system, Verify plays pink noise into the system's inputs (not straight to the speakers), so the signal passes your filters, crossovers and all speakers of that input, and compares what the mic hears with what the design predicted. If they match within a few dB, the filters are loaded and working. If not, the usual causes are a missing make-up or sum gain, a filter on the wrong output, or extra processing in the chain. Verify first checks quietly at −50 dBFS that the response matches the filters before getting louder.

## term.pin-take — Pin take
- short: Pin take: keeps this take's raw recording when a newer take replaces it.
- why: Raw data is only needed to re-analyse with a newer engine; unpinned old takes keep their results only.
- learn: A raw recording takes a few megabytes. When a new take becomes active, einmessen drops the raw recording of the old one but keeps its results (transfer functions, signal-to-noise ratio, timing), so it can still be compared and restored. Pin a take (📌) if you might want to re-analyse it later with a newer einmessen version, or keep it as raw evidence. Pinned recordings are also included in the session file.

## term.reference — Reference (pinned)
- short: Reference (pinned): a frozen result of this variant, kept on screen for comparison.
- why: See at once whether a tweak made things better or worse.
- learn: Before you change a design setting, pin the current result as the reference. It stays on screen, drawn dashed, while the variant recalculates with your change, so you see the difference directly instead of remembering the old curve. Pinning changes nothing in the design; unpin it when you're done. It's a view aid, not a variant: to keep a version, duplicate the variant instead.

## term.invalid — Invalid
- short: Invalid: can't be used as it is, e.g. sample rate changed or driver removed.
- why: It's left out until fixed; the badge says what's wrong and how to fix it.
- learn: Results depend on each other: setup → takes → analysis → designs → exports. Something is invalid when what it depends on has changed so much that it can't be used: a take measured at another sample rate, a design that used a driver that's gone, or a routing error. Invalid is stronger than out of date (↻): out of date can be recalculated, invalid needs you to fix the cause, usually by measuring again. The badge's tooltip says exactly what changed.

## term.learning-mode — Learning mode
- short: Learning mode: adds explanations, plot captions and verdicts; changes nothing else.
- why: Turn it off (Pro) to keep the views dense; the explanations stay one ? away.
- learn: In Learning mode tooltips show the first sentences of their explanation directly, every plot gets a caption saying what to look at, and results get a plain verdict. Pro leaves that out. Switching never changes a measurement, a filter, a default or anything einmessen does.

## ctl.reload — Reload
- short: Reload: reloads the page, for example after changing the site's permissions.
- why: Your session is saved, so nothing is lost; audio and the safety check need to be set up again.
- learn: Some browser settings, such as microphone permission, only take effect after a reload. einmessen saves continuously, so the session reopens as it was. Audio devices aren't opened automatically after a reload, and the safety check is asked again, because it counts for one page load only.

# Preview: staged tooltip texts for fact check

## term.preview — Preview
- short: Preview: plays pink noise through the designed filters, to hear the correction.
- why: An audition test before exporting, not playback for a show. This version plays pink noise only.
- learn: Preview applies a variant's filters to pink noise inside einmessen and plays the result on the driver outputs, so you can hear the corrected system before loading anything into your playback system. The whole sound is calculated first and checked like every other test signal (level cap, ramp, stimulus limits). It isn't a replacement for your convolver: music input and live playback aren't part of it.

## term.offline-render — Offline render
- short: Offline render: the filters are applied first; only the finished, checked sound plays.
- why: The safety checks inspect exactly what will play, and nothing can change while it plays.
- learn: For Preview, einmessen calculates the filtered sound completely before playing it, instead of filtering live. That way every safety rule (level cap, peaks, stimulus limits) is checked on the actual samples that will reach the speakers. The cost is a short wait before it starts, longer for long filters.

## metric.preview-latency — Preview latency
- short: Preview latency: delay from input to speaker per driver: filter plus browser latency.
- why: Calculated from the filter and reported by the browser. Long 96 kHz filters may stutter on a busy computer.
- learn: It adds two parts: the filter's own latency (its pre-delay, set by the variant) and the browser's output latency (reported by the browser, typically 10–40 ms). In your playback system only the filter part counts, plus that system's own buffers. If Preview stutters, close other programs or use a shorter variant.

## term.convolution — Convolution
- short: Convolution: how a filter is applied: each output sample is a weighted sum of inputs.
- why: That's what every convolver does with the exported filter files.
- learn: An FIR filter (finite impulse response) is a list of numbers, the taps. To filter sound, a convolver multiplies the most recent input samples by the taps and adds them up, for every output sample. A 57 600-tap filter at 48 kHz means 57 600 multiplications per sample, which modern computers do easily with fast methods. The exported WAV files are exactly these taps, so any convolver (ReaVerb, CamillaDSP, a hardware processor) can use them.

# Units and basics: staged tooltip texts for fact check

## term.db — dB
- short: dB (decibel): a ratio on a log scale; +6 dB ≈ double amplitude, +10 dB ≈ twice as loud.
- why: Hearing works in ratios, so levels and differences are given in dB.
- learn: The decibel is a logarithmic ratio: it compares a level with a reference. +6 dB is twice the amplitude (four times the power), +10 dB ten times the power and roughly twice as loud, +3 dB twice the power; 1 dB is a small but audible change. Because it's a ratio, a dB value always needs a reference: dBFS (digital full scale), dB SPL (20 µPa) or just “dB” relative to something else (e.g. a curve relative to the target). Differences in dB add: a −6 dB filter followed by −3 dB is −9 dB.

## term.db-rel — dB (relative)
- short: dB (relative): decibels against an arbitrary reference; only differences matter.
- why: Without SPL calibration all levels are relative: compare curves, don't read them as loudness.
- learn: A dB value always compares with something. Without a calibrated mic, einmessen can't know the sound pressure, so its curves are in dB relative to an arbitrary reference (often the target or the average). The shape and the differences are meaningful: a dip of 6 dB is a dip of 6 dB. The absolute number isn't: 0 dB on such a plot doesn't mean silence or any particular loudness.

## term.octave — oct
- short: oct: octave, a doubling of frequency (100 → 200 Hz). 1/3 oct is a third of that step.
- why: Hearing and rooms behave per octave, so bands and smoothing are given in fractions of an octave.
- learn: An octave is a doubling of frequency: 50 → 100 → 200 → 400 Hz. The audible range 20 Hz–20 kHz spans 10 octaves. Hearing and rooms behave per octave, not per hertz, which is why plots use a log frequency axis (every octave the same width) and why bands, slopes and smoothing are given per octave (1/3 oct, 24 dB/oct).

## term.log-axis — Log frequency axis
- short: Log frequency axis: every octave takes the same width; 20 Hz–20 kHz spans 10 octaves.
- why: On a linear axis the whole bass would be squeezed into a sliver at the left.
- learn: Hearing works in ratios: 100 → 200 Hz sounds like the same step as 1 → 2 kHz, one octave. A log axis gives every octave the same width, so 20–40 Hz is as wide as 10–20 kHz. That's how the curves match what you hear, and it keeps the bass readable, where rooms cause the biggest problems. Grid lines usually sit at 20, 50, 100, 200, 500 Hz, 1, 2, 5, 10, 20 kHz.

## term.ppm — ppm
- short: ppm: parts per million. 10 ppm = 10 µs per second = 0.6 ms per minute.
- why: Used for clock drift between output and mic: 5–20 ppm is normal, > 100 ppm suspicious.
- learn: ppm = parts per million. Used for clock drift: the output device and the USB mic each have their own clock, and they never run at exactly the same speed. 10 ppm means they drift apart by 10 µs every second, 0.6 ms per minute: enough to smear a 33 s measurement if uncorrected. einmessen measures and corrects it. Typical 5–20 ppm; above 100 ppm is unusual and points to a faulty or unstable clock (a truly wrong rate, 44.1 instead of 48 kHz, would be about 88 000 ppm, and einmessen refuses it). Residual drift after correction should be ≈ 0.

## term.sample — smp
- short: smp: samples, single audio values. At 48 kHz one sample is 20.8 µs.
- why: Timing errors and delays are often given in samples.
- learn: smp = samples: single audio values. At 48 kHz there are 48 000 per second, so one sample lasts 20.8 µs (at 96 kHz 10.4 µs). Delays and timing errors are often given in samples because the filters work in whole samples. Half a sample at 10 kHz is already a 90° phase error, which is why einmessen cares about sub-sample timing.

## term.slm-figure — L·· (SPL figures)
- short: L·· (SPL figures): sound level names: L + weighting (A/C/Z) + time (S/F, eq, peak).
- why: Each figure's tooltip spells out its own letters.
- learn: Sound-level figures are named by a letter code. L = level. Then the frequency weighting: A (like the ear at moderate levels, little bass), C (nearly flat, keeps the bass) or Z (none). Then how it's averaged: S = Slow (1 s), F = Fast (125 ms), eq = equivalent continuous level (the energy average over a period, written ,30 min or ,10 s; without a period: since reset), peak = highest instantaneous peak. So LAS is the A-weighted level right now (Slow), LAeq,30 min the A-weighted average over the last half hour (what noise rules use), LCpeak the loudest C-weighted peak (what hearing-safety rules cap). Compare figures of the same weighting; an A and a C figure differ by the bass content.

## term.level-unit — dBFS(A), dB(C), …
- short: dBFS(A), dB(C), …: dBFS = re digital full scale, dB = re 20 µPa; letter = weighting.
- why: dBFS values are negative (0 = maximum); dB SPL values are positive (30 quiet, 100 loud).
- learn: Two kinds of decibel appear. dBFS = decibels relative to digital Full Scale: 0 dBFS is the largest value the converter can represent, so all values are negative (−20 is loud, −80 is near silence). It describes the signal inside the computer, not the room. dB SPL = decibels of sound pressure relative to 20 µPa (the threshold of hearing): 30 dB(A) is a quiet room, 85 dB(A) loud, 100 dB(A) a loud club. The letter in brackets is the frequency weighting (A, C or Z). ≈ dB means the SPL is estimated from the cal file and not yet verified. Safety limits in einmessen are always in dBFS; dB SPL is for reading the room.

## term.rms — RMS
- short: RMS: root mean square, the average power of a signal over time.
- why: The level you hear as loudness; peaks are higher. Pink noise peaks about 12–14 dB above RMS.
- learn: RMS = Root Mean Square: square every sample, average, take the square root. The result tracks the energy of the signal, which is close to how loud it sounds, so meters and the test-signal level use it. Peaks are higher than RMS: pink noise peaks about 12–14 dB above, music 15–20 dB. That gap (the crest factor) is the headroom you need above the RMS level to avoid clipping.

## term.peak — peak
- short: peak: the highest sample level in the last moment (≈ 1 s hold on meters).
- why: Must stay well below 0 dBFS: keep peaks below −12 dBFS while measuring.
- learn: Peak = the highest single sample value in a short time window (meters hold it about 1 s). In dBFS, 0 is the digital maximum; reaching it clips the signal and corrupts a measurement, so einmessen wants peaks below −12 dBFS while measuring. Peak ≠ loudness: a click has a high peak but almost no energy. LCpeak is the sound-pressure version (C-weighted) used by hearing-safety rules.

## term.lr-order — LR4 / LR8
- short: LR4 / LR8: Linkwitz-Riley crossover filter, 4th / 8th order = 24 / 48 dB per octave.
- why: Higher order = steeper. LR filters sum flat when both sides cross at the same frequency.
- learn: LR = Linkwitz-Riley, a crossover filter type; the number is the order. LR2 = 12 dB per octave, LR4 = 24, LR8 = 48. Higher order = steeper: the drivers overlap less around the crossover, each is protected better, but steep filters have more phase rotation (or, as zero-phase, more pre-ringing). LR filters have the useful property that the low and high halves sum to a flat magnitude at the crossover. LR4 is the common choice for crossovers, LR8 for a sub's subsonic high-pass.

## term.hp-lp — HP / LP
- short: HP / LP: high-pass (keeps highs, cuts lows) / low-pass (keeps lows, cuts highs).
- why: A sub gets an LP at its crossover and an HP at its lowest useful frequency.
- learn: HP = high-pass filter: passes the highs, cuts below its corner frequency. LP = low-pass filter: passes the lows, cuts above. A crossover uses an LP on the lower driver and an HP on the upper one at the same frequency. A protection HP (⛨) on a sub removes energy below what it can play (e.g. 22 Hz); a tweeter's stimulus limit is a protection HP on the test signal. The slope (dB/oct) says how fast it cuts.

## term.oct-fraction — 1/3 oct, 1/6, Var
- short: 1/3 oct, 1/6, Var: smoothing bands 1/n octave wide; Var = fine bass, broad treble.
- why: Smaller fractions show more detail; 1/3 octave is the classic analyser resolution.
- learn: 1/n oct = bands or smoothing 1/n of an octave wide. An octave is a doubling of frequency; 1/3 octave gives about 31 bands from 20 Hz to 20 kHz (the classic RTA view), 1/6 and 1/12 show more detail, 1/24 and 1/48 very fine detail. Smoothing averages each point over such a band. Var = variable: fine in the bass (1/24 oct, where room modes are real and fixable), broad above 2 kHz (1/3 oct, where detail changes with every head movement). Narrower isn't more accurate, only more detailed.

## term.tau — τ
- short: τ (tau): time constant of an exponential average, e.g. τ = 4 frames ≈ 5.5 s.
- why: Larger τ = steadier but slower to react.
- learn: τ (tau) = time constant of an exponential average: roughly how long the average “remembers”. After one τ a sudden change is about 63 % visible, after three τ about 95 %. In the live TF τ is counted in frames (4 frames ≈ 5.5 s); in the SPL meter the time weighting is the τ (Slow 1 s, Fast 125 ms). Larger τ = steadier but slower.

## term.hz — Hz / kHz
- short: Hz / kHz: hertz, cycles per second; kHz: kilohertz, 1000 Hz; the pitch of a sound.
- why: Low numbers are bass (20–200 Hz), high numbers treble (2–20 kHz).
- learn: Hz = hertz, cycles per second; kHz = kilohertz, 1000 Hz. It's the pitch of a sound: 20–60 Hz is deep bass (felt more than heard), 60–250 Hz bass, 250 Hz–2 kHz midrange (voices), 2–6 kHz presence, 6–20 kHz air and cymbals. Wavelength = 343 m/s ÷ frequency: 34 cm at 1 kHz, 7 m at 50 Hz, which is why bass behaves so differently in rooms.

## term.ms — ms / s
- short: ms / s: milliseconds, thousandths of a second; s: seconds.
- why: Sound travels about 34 cm in 1 ms, so 1 ms between two speakers is like 34 cm of distance.
- learn: ms = millisecond, a thousandth of a second; s = second. Sound travels about 34 cm per millisecond, so 1 ms of delay between two speakers is like one of them being 34 cm further away. Typical: delays between drivers 0–20 ms, live latency budget ≤ 10 ms, DJ filters up to 500 ms latency.

## term.re-ref — re L
- short: re L: relative to L, the difference to the reference driver L.
- why: +0.6 ms re L = arrives 0.6 ms later than L; negative = earlier.
- learn: re = relative to. “+0.6 ms re L” means this driver's sound arrives 0.6 ms after L's; negative means earlier. The reference (here L) is the timing-reference driver of the run, so its own value reads “reference”. Comparing relative values is meaningful even though absolute arrival times include unknown system delays.

## term.db-per-oct — dB/oct
- short: dB/oct: decibels per octave, how steeply a curve or filter slope falls.
- why: −1 dB/oct is a gentle tilt; 24 dB/oct is a steep crossover slope.
- learn: dB/oct = decibels per octave: how steeply a curve or filter changes from one octave to the next. A target tilt of −1 dB/oct is gentle (−10 dB over the whole audible range); a crossover slope of 24 dB/oct (LR4) is steep: one octave beyond the corner the signal is 24 dB quieter. Speakers roll off naturally at 12–24 dB/oct below their range.

## term.sigma — ±σ
- short: ±σ (sigma): standard deviation, the typical spread of values around the average.
- why: Narrow band = positions agree; wide band = they differ a lot.
- learn: σ (sigma) = standard deviation: the typical distance of the values from their average. About two thirds of the positions lie within ±σ. In Analyze, the spread band shows ±σ of the measured positions around the average: narrow means all seats hear about the same, wide (often in the bass) means seats differ and one filter can only fit them on average.

## term.pink-noise — Pink noise
- short: Pink noise: a hiss with equal energy per octave; it reads flat on an analyser.
- why: The standard test signal for sound systems; einmessen measures with it.
- learn: White noise has equal energy per hertz, so most of it sits in the treble (there are far more hertz up there) and it sounds harsh. Pink noise falls by 3 dB per octave, so every octave gets the same energy: it sounds balanced, like a waterfall, and an analyser with octave bands shows it flat. That's why it's the standard for measuring speakers. einmessen uses a repeating pink noise, so its measurements can be calculated exactly.

## term.polarity — Polarity
- short: Polarity: whether a speaker's signal is the right way up (+) or inverted (−).
- why: Inverting a sub can fix cancellation at the crossover; the alignment scan tries both.
- learn: An inverted signal pushes the cone out where it should pull in. On its own you can't hear it, but where two speakers overlap (at a crossover) one inverted speaker cancels part of the other instead of adding to it. A swapped speaker cable does the same. einmessen tries both polarities when it aligns drivers, picks the one that sums better and builds it into the filter; the metadata states it, so you don't flip it again elsewhere.


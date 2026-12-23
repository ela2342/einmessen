# Measurement method: staged tooltip texts for fact check

## term.multi-noise — Multi-noise
- short: Multi-noise: all speakers play at once, each its own looping pink noise, then separated.
- why: One run of about 33 s measures up to 3 speakers from the same mic position, at the same moment, with exact relative timing.
- learn: Multi-noise means several noise signals at once. Every speaker gets its own pink noise, and every few seconds the signs of the signals flip in a fixed pattern (the Hadamard pattern). Adding the recorded pieces back with the right signs cancels all speakers except one, exactly, so each speaker's own response comes out. It's as clean as measuring them one by one, because each speaker plays the whole time at full level, but it takes a third of the time and all speakers share one recording, which makes their timing against each other exact. Up to 3 speakers fit a 4-step pattern (≈ 11 s per block); 4–7 speakers need an 8-step pattern. It doesn't help if the room changes during the run (people walking, the mic moving): that shows up as low SNR.

## term.periodic-noise — Periodic pink noise
- short: Periodic pink noise: a noise loop that repeats exactly, with equal energy per octave.
- why: Because the loop fits the analysis window exactly, every frequency from 16 Hz to 21 kHz is measured cleanly, without the smearing ordinary noise causes.
- learn: Ordinary noise is random forever; this noise is random once and then repeats exactly, like a loop. That has two big advantages. First, an analysis window of exactly one loop contains every frequency an exact whole number of times, so the measurement has no leakage and no window blur, and frequencies 0.73 Hz apart are separated cleanly. Second, the played signal is known exactly, so einmessen can divide it out precisely. Pink means equal energy per octave: it sounds even, and it gives the bass as much energy per octave as the treble. Each speaker gets its own loop (its own random seed), so the speakers don't add up coherently in the room. The noise stops at 16 Hz and 21 kHz; 20 Hz–20 kHz is the usable range.

## term.period — Period length
- short: Period length: one noise loop, 1.365 s at 48 kHz; sets resolution and echo budget.
- why: The room's echo plus the delay to the mic must fit into one period; the frequency resolution is 1/period = 0.73 Hz.
- learn: The period is how long one loop of the test noise lasts. Two things follow from it. The frequency resolution: one over the period, 0.73 Hz, fine enough for room modes at 30–60 Hz. And the time budget: everything the room does to one loop (direct sound, reflections, the bass ringing out) has to be over before the analysis wraps around into the next loop, otherwise late energy lands at the wrong place (time aliasing). After a short quiet margin before the arrival (0.2 s), about 1.1 s remain for the decay. That's plenty for living rooms and studios (RT60 under 0.8 s). In very reverberant halls, or when measuring through long filters, einmessen warns ('decay longer than window') and a longer period is the fix.

## term.hadamard — Hadamard pattern
- short: Hadamard pattern: a +/− sign pattern per speaker that lets them be separated exactly.
- why: Adding the segments with one speaker's signs keeps that speaker and cancels all others exactly. 4 segments serve up to 3 speakers, 8 segments up to 7.
- learn: A Hadamard pattern is a table of + and − signs, one row per speaker, in which every two rows agree in exactly half the positions. einmessen flips each speaker's noise according to its row from segment to segment. To get speaker 2's response, it adds the recorded segments with row 2's signs: speaker 2 adds up every time, while every other speaker appears equally often with + and −, so it cancels to exactly zero. One row (all +) is deliberately unused, because even-order distortion of every speaker collects there; leaving it out keeps one speaker's distortion out of another's result. Hence 4 segments for up to 3 speakers and 8 segments for 4–7. The separation is exact as long as the room stays the same during a block. ****

## term.segment — Segment
- short: Segment: one step of the sign pattern, the noise loop played twice (2.73 s at 48 kHz).
- why: Only the second loop is analysed; the first one lets the room settle (cyclic prefix).
- learn: A segment is one step in the sign pattern: for 2.73 s every speaker plays its loop with a fixed + or − sign. The loop is played twice in a row. During the first loop the room still carries the echo of the previous segment, which had different signs; by the second loop that has died away and the room plays steady state, so only the second loop is analysed. A block is 4 (or 8) segments, one full pattern. The progress display counts segments, so you can see how far a run has come.

## term.block — Block
- short: Block: one full sign pattern, 4 segments ≈ 11 s; a run has 3 blocks by default.
- why: Each block gives a complete result per speaker; comparing blocks shows how much is noise. Doubling the blocks gains about 3 dB SNR.
- learn: A block is the smallest piece of a run that contains a full, separable result for every speaker. einmessen measures several blocks (3 by default, about 33 s) for two reasons. Averaging: random room noise averages down, about 3 dB better SNR per doubling. Checking: the difference between the blocks is exactly the measurement noise, which is how einmessen knows the SNR per frequency without guessing. With only 1 block there is nothing to compare, so the SNR comes from the room noise alone and the clock-slip check can't run (the take is 'unverified'). More blocks help in noisy rooms; 5 is a good choice when the bass is hard to get above the noise.

## term.cyclic-prefix — Cyclic prefix
- short: Cyclic prefix: each segment's first loop plays but isn't analysed, so the room settles.
- why: Without it, the echo of the previous segment (with other signs) would leak in and spoil the separation.
- learn: When the signs flip at a segment boundary, the room still rings with the old signal for a while: reflections and the bass decay. If einmessen analysed straight away, that leftover would be counted with the wrong sign and the speakers would no longer separate cleanly. So every segment plays its loop twice, and only the second loop counts. As long as delay plus room decay stay shorter than one loop (about 1.1 s of decay budget at 48 kHz), the analysed loop sees a perfectly steady room. In the early tests this one trick took the separation from about 30 dB to about 60 dB.

## term.separation — Channel separation
- short: Channel separation: how far the other speakers are suppressed in one speaker's result.
- why: In theory perfect. In practice about 60 dB, limited by room noise, clock drift and the room changing during a block, not by the method.
- learn: Because all speakers play at once, each speaker's result could in principle contain a bit of the others. The Hadamard pattern cancels them exactly; what's left comes only from imperfections: random noise, a change in the room during a block (someone walking, air movement at high frequencies), or clock drift that wasn't fully corrected. In a test living room it measured about 60 dB between left and right, i.e. the other speaker contributes about a thousandth of the level. You don't see separation as a separate number; it shows up as SNR. If one speaker's result looks like another's, that's a routing problem, not a separation problem.

## term.drift — Clock drift
- short: Clock drift: how far the output and mic clocks run apart, in ppm; 5–11 is typical.
- why: Uncorrected, 8 ppm shifts the timing by about 13 samples over a 33 s run and smears the highs; einmessen measures and corrects it.
- learn: The sound card and a USB microphone each have their own quartz clock, and no two run at exactly the same speed. ppm = parts per million: 8 ppm means one is 8 samples per million faster, about 0.4 samples per second at 48 kHz. Over a 33 s measurement that adds up to a growing timing shift, which smears the high frequencies and spoils the separation between speakers. einmessen measures the drift from the recording itself (how the arrival time creeps from block to block), fits a straight line, and resamples the recording to undo it. Typical: 5–11 ppm; einmessen handles up to ±100 ppm. A drift that isn't a straight line (a sudden jump) is a clock slip, and the take is rejected or marked unverified.

## term.residual-drift — Residual drift
- short: Residual drift: the clock drift left after correction, in ppm; should be about zero.
- why: Proof that the correction worked. Above 0.1 ppm the grade is capped at 'usable'.
- learn: After resampling, einmessen measures the drift a second time on the corrected recording. Ideally there's nothing left: the residual should be a few thousandths of a ppm. A residual above 0.1 ppm means the clock didn't run evenly (wander) or something changed during the run; the high frequencies then lose some coherence, because even 0.1 samples of timing difference between blocks matters at 10–20 kHz. einmessen re-corrects up to twice; if it still doesn't converge, the grade is capped at usable.

## term.drift-correction — Drift correction
- short: Drift correction: einmessen measures the clock drift and resamples to undo it.
- why: Restores sample-accurate timing over the whole run; checked afterwards by the residual drift.
- learn: Two passes. First einmessen measures how the arrival time drifts across the run (from the blocks, or with one block from the segments) and fits a straight line through it. Then it resamples the whole recording with a high-quality interpolator (a windowed sinc filter, accurate to better than −70 dB up to 20 kHz) so the mic clock matches the output clock, and separates the speakers on the corrected recording. Finally it checks the remaining drift (residual) and re-corrects if needed. Before correcting, it also checks that the drift is a straight line: a sudden jump means samples were lost (clock slip), and resampling can't fix that. ****

## term.arrival — Arrival
- short: Arrival: when a speaker's sound reaches the mic, from the impulse response's main peak.
- why: The absolute value includes every delay in the chain (interface, DAW, filters, distance); only the differences between speakers mean something.
- learn: einmessen finds the arrival as the main peak of each speaker's impulse response, interpolated to a small fraction of a sample. The absolute number is the whole chain: browser buffers, the audio interface, any processing in a DAW (including the pre-delay of loaded filters), the amplifier, and the sound's travel time through the air (about 2.9 ms per metre). That's why it can be tens or hundreds of milliseconds and still be fine. What matters is the difference between speakers in the same run (relative delay). If two peaks are almost equally strong, for example the direct sound and a reflection from a desk, einmessen warns 'arrival ambiguous'.

## term.relative-delay — Relative delay
- short: Relative delay: how much later a speaker arrives than the reference speaker, in ms.
- why: Exact to about ±0.01 ms within a run, as long as the mic doesn't move; 1 cm of distance ≈ 0.03 ms.
- learn: Because all speakers of a run are in the same recording, their arrival times can be compared exactly: about ±0.01 ms, a fraction of a sample. Sound travels about 34 cm per millisecond, so 0.1 ms is about 3.4 cm of path difference. Typical: the two mains within a few tenths of a millisecond of each other if the mic is centred; a sub often arrives a little later because of its own filter delay. The design uses the full phase response, not this one number, to align the sub, so the value is mostly a check. Between runs it's only comparable if the mic stayed exactly in place: a few centimetres already shift it by about 0.1 ms.

## term.timing-reference — Timing reference
- short: Timing reference: the reference speaker (usually L), whose arrival is time zero.
- why: No loopback cable or extra reference sweep needed; that's why all speakers of one position are measured in one run where possible.
- learn: To align speakers you need to know when each one arrives compared to the others, not in absolute terms. A USB microphone and the sound card don't share a clock or a time base, so a single absolute timing is unknowable. einmessen sidesteps that: all speakers play in the same run and are recorded together, so their relative timing is exact. Time zero is set to the arrival of one main speaker (the reference, usually L), the same idea as REW's acoustic timing reference. If you have more speakers than fit one run, each run includes the reference speaker again, and einmessen checks that it measured the same both times before merging.

## term.lag-spread — Lag spread
- short: Lag spread: how much a speaker's arrival time varied between the blocks of one run.
- why: Clean: ≤ 0.5 samples for mains, ≤ 2 for a sub. More caps the grade at 'usable'.
- learn: Within one run the arrival time of each speaker should be the same in every block once the clock drift is corrected. The lag spread is the largest minus the smallest of those times. Mains usually stay within about 0.1–0.2 samples; a sub's broad, low peak is harder to pin down, so up to 2 samples is normal there. A larger spread means something moved during the run: the mic (a few millimetres is already visible), a person close to the mic, or a timing irregularity in the chain. At 10 kHz one sample of timing difference is 75° of phase, so a large spread costs high-frequency accuracy. ****

## term.noise-event — Noise event
- short: Noise event: one segment with clearly more noise than the others, like a cough or a door.
- why: It lowers the SNR in its frequency range; redo the run if it hits the sub's band or the result looks rough.
- learn: A short disturbance during a run, louder than the rest of the room noise. Because einmessen compares the blocks, a disturbance in one block shows up directly as lower SNR, mostly in the frequencies the noise covered: a door slam in the bass, a cough in the midrange, keys in the treble. Small events average out over the blocks; a big one in the bass can make the sub's result unusable. What to do: look at the SNR plot; if the weak region matters for your speakers, measure that position again in a quiet moment.

## term.clock-discontinuity — Clock discontinuity
- short: Clock discontinuity: samples were lost or inserted while recording; the run is rejected.
- why: A slip shifts all later audio by a sample and silently breaks the separation; einmessen detects it and rejects the take.
- learn: Normally the drift between output and mic is a smooth straight line. If the audio system drops or inserts a sample (CPU overload, a USB hiccup, another app grabbing the device), everything after that point is shifted by one sample. That can't be corrected, and it would quietly ruin the separation of the speakers above about 1 kHz, so einmessen rejects the run and tells you roughly when it happened. What to do: close heavy apps, avoid USB hubs for the mic, and measure again. If the recording is too noisy to tell whether a slip happened, the take isn't rejected but marked 'unverified' and is left out of designs unless you include it on purpose.

## term.run-monitor — Run monitor
- short: Run monitor: the live view of a run: what's played, what the mic hears, results so far.
- why: Lets you see a problem (wrong speaker, too quiet, a disturbance) while it happens and stop early.
- learn: While a run plays, the monitor shows three things. The test signal each output sends (a flat line at the set level, as reference). The mic's spectrum (RTA) with the room noise underneath, so you see how far the signal stands above the noise. And, after each completed block (about every 11 s), each speaker's separated response so far, with its convergence (Δ) and an estimated SNR. These interim curves are previews: magnitude only, recalculated properly when the run ends. If a curve looks wrong, for example the sub shows strong treble, stop and check the routing before going on.

## term.stimulus-spectrum — Output (digital)
- short: Output (digital): the spectrum each output sends; pink noise gives a flat line per band.
- why: A reference line, not a measurement. The gap to the mic spectrum is the gain of the whole chain (amp, speaker, room, mic), not an error.
- learn: This line shows exactly what einmessen sends, calculated from the known test signal. Pink noise spreads its power evenly over the octaves, so each third-octave band carries 14.9 dB less than the total (for example, at −35 dBFS RMS that is about −50 dBFS per band); the two bands at the edges (16 Hz and 21 kHz) are partly empty. With a tweeter protection high-pass, the low bands fall off below it. Don't compare it number for number with the mic spectrum: the two are different converters, and the difference between them is how much the amplifier, speaker, room and mic add or lose, which is what's being measured.

## term.ambient-ref — Ambient (pre-roll)
- short: Ambient (pre-roll): the room noise recorded in the silent 1.5 s just before this run.
- why: The distance between the mic's spectrum and this line is the headroom the measurement's SNR grows from.
- learn: Every run starts with a short silent recording. That's the most current picture of the room's background noise: air conditioning, traffic, a fan. The run monitor draws it under the mic spectrum. Where the signal stands 30 dB or more above it, the measurement will be clean; where it's only 10 dB above, expect noisy results in that range, typically the deep bass. It's also used as the first SNR estimate after block 1, before there's a second block to compare with. Different from the Setup room noise: that one is recorded on request and serves as the general baseline.

## term.interim-result — Interim result
- short: Interim result: a speaker's averaged response after each block, shown during the run.
- why: Gives early feedback; the final analysis after the run recomputes everything and can differ slightly.
- learn: After every block (about 11 s) einmessen quickly separates the speakers from what has been recorded so far and averages the blocks. To be fast, it uses a provisional clock-drift estimate and skips the full resampling, so the result is only shown as a smoothed magnitude curve (no phase, no impulse response), and above 10 kHz it's marked preliminary when the drift is large. When the run ends, the full analysis replaces it ('final'). Interim results are never stored and never used for the design. Use them to spot problems early: a wrong speaker, a missing band, a curve that keeps changing.

## term.convergence — Convergence
- short: Convergence: how the interim result settles from block to block as Δ shrinks.
- why: Stable at Δ ≤ 0.2 dB; 0.2–1 dB converging; above 1 dB unsettled (a disturbance or the mic moved).
- learn: With each new block the average gets a little more certain. Convergence tracks that: Δ (the change since the previous block) should shrink, and Q10 (the weak-spot SNR) should rise by about 3 dB from 1 to 2 blocks and about 2 dB more by the third. If Δ stays large, or Q10 doesn't rise, the room isn't steady: someone moved, a noise came and went, or the mic was touched. Labels: preliminary (block 1), converging, stable, unsettled; final only after the full analysis.

## metric.block-delta — Δ
- short: Δ (delta): how much a speaker's averaged response changed with the last block, in dB.
- why: Smaller is better: ≤ 0.2 dB stable, ≤ 1 dB converging, > 1 dB unsettled.
- learn: Δ compares the running average after this block with the one before, band by band in sixth-octaves across the speaker's correction range, and gives one number: the root-mean-square difference in dB. A steady room and a still mic give quickly shrinking values: often 0.5 dB after block 2 and under 0.2 dB after block 3. A large Δ doesn't mean the result is wrong, only that it moved: a cough in one block, someone crossing the room, or the mic being bumped. If Δ stays above 1 dB, measure the position again. Δ only exists from block 2 on.

## term.unsettled — Unsettled
- short: Unsettled: the averaged result changed by more than 1 dB between two blocks.
- why: Something in the room changed during the run: a person, a noise, the mic. Consider measuring again.
- learn: einmessen expects the result to change less and less with each block. More than 1 dB of change is a sign that the room wasn't the same during the whole run: someone walked between speaker and mic, a door opened, a loud noise happened, or the mic or its stand was moved. It isn't an error by itself, and the final analysis still runs, but the SNR will show the damage. If it happens repeatedly, check for people near the mic, air conditioning gusts, or a loose mic clip.

## term.hf-preliminary — HF preliminary
- short: HF preliminary: above 10 kHz (high frequency) the interim result may still shift a bit.
- why: With a large clock drift the quick interim pass smears the highest frequencies slightly.
- learn: To stay fast during the run, the interim pass corrects the clock drift only between segments, not within each one. At high drift (more than 20 ppm) that leaves a slight smear in the highest octave, so the curve above 10 kHz may read a little low. The final analysis resamples properly and removes it. Nothing to do; just don't judge the treble before the run is final.

## term.drift-provisional — Drift provisional
- short: Drift provisional: the clock drift estimated from the blocks so far, refined at the end.
- why: Interim results use this estimate; if it jumps by more than 0.5 ppm between blocks, the interim timing is uncertain.
- learn: The drift estimate gets better the longer the run: after one block it's rough, after three it's precise to a few thousandths of a ppm. During the run, interim results use whatever is known so far. A warning appears if the estimate moves by more than 0.5 ppm from one block to the next, which can mean the clock isn't running evenly. Usually it settles; if the final analysis then reports a clock discontinuity, measure again.

## term.snr-source — SNR source
- short: SNR source: whether the interim signal-to-noise ratio comes from room noise or blocks.
- why: With one block there's nothing to compare yet, so the room noise stands in; it's an estimate that assumes steady noise.
- learn: The proper SNR compares the blocks with each other: what differs between them is noise. After the first block there's only one, so einmessen estimates the noise from the quiet moment before the run instead (the ambient). That estimate assumes the noise stays the same and misses disturbances during the run. From block 2 on, the comparison between blocks takes over; with only two blocks it's still rough per frequency, so it's shown smoothed. The final SNR always comes from the blocks.

## term.log-sweep — Log sweep
- short: Log sweep: a sine tone gliding from low to high frequencies; planned, not available yet.
- why: Separates harmonic distortion from the response; not allowed in autonomous tests, which may only play pink noise.
- learn: A logarithmic sweep plays a single sine tone that rises steadily from the bass to the treble, spending equal time per octave. After deconvolution, the speaker's harmonic distortion appears separately, before the main response, so the measurement shows the clean response and the distortion apart. It's the method REW uses. einmessen uses multi-noise instead, because it measures several speakers at once with exact relative timing. Sweeps may come later as an option; under the current safety profile only pink noise is allowed.

## term.live-tf — Live TF
- short: Live TF: the live transfer function of one speaker or input, updated ten times a second.
- why: Quick feedback while you adjust something (position, a setting). It's never stored as a measurement and never used for the design.
- learn: TF = transfer function: how a speaker and the room change the signal, frequency by frequency, in level and phase. Live TF plays a repeating pink noise on one output and compares what the mic hears with what was sent, continuously. Because the noise repeats every 1.4 s, every 1.4 s slice of the recording can be analysed exactly, and einmessen updates the display about every 0.1 s, averaged over a few seconds (adjustable). Use it to try things: move the mic, change an amp setting, compare before and after. For the design, make a proper measurement: it covers several positions and has a stricter noise check. Only one speaker or input at a time; several at once can't be separated live.

## term.live-coherence — γ² (1.4 s frames)
- short: γ² (gamma squared, coherence) of the live TF, per 1.4 s frame, from 0 to 1.
- why: Closer to 1 is better: above 0.9 reliable, 0.5–0.9 faded, below 0.5 blanked. Not comparable with the measurement's γ² (11 s blocks).
- learn: Coherence says how consistently the mic signal follows the test signal from frame to frame. 1 means everything the mic hears is the test signal; 0.5 means signal and noise are equally strong; 0 means only noise. It drops where room noise is strong (often the deep bass), where the response has deep dips, and where reflections or moving air make the response change. This live value uses 1.4 s frames; the measurement uses 11 s blocks, which average much more, so the same room gives a higher γ² there. einmessen corrects the small upward bias of short averages and shows nothing until at least 2 independent frames are in.

## ctl.live-source — Live source
- short: Live source: what the live measurement plays to: one speaker alone, or one playback input.
- why: One speaker shows that driver alone; an input through your playback system with the filters loaded shows the finished result (continuous verify).
- learn: Choose what the live measurement plays and looks at. “Driver” plays pink noise on one speaker's output, so you see that speaker alone, e.g. while you turn it or move the mic. “Input through playback system” plays pink noise into your playback system's input (e.g. L), so the signal passes your filters, crossover and all speakers of that input: with the exported filters loaded that's a continuous verify. Stimulus protection still applies to every tweeter on the way.

## ctl.tf-averaging — Averaging
- short: Averaging: how many 1.4 s frames the live TF averages; default 4, about 5.5 s.
- why: More frames are steadier and less noisy but react more slowly. With ∞ nothing is ever forgotten, so reset after you move anything.
- learn: The live display is an average that slowly forgets the past. With 4 frames it reflects about the last 5.5 s; with 16 about 22 s. Short averaging shows changes quickly but looks noisy, especially in the bass and in a loud room; long averaging is smooth but takes a while to show a change. After a small disturbance the display is back to normal within about 30 s plus three averaging times. ∞ averages everything since the start: the cleanest result for a fixed setup, but it never recovers from a change, so use Reset averaging after moving the mic or changing a setting.

## ctl.freeze-delay — Freeze delay
- short: Freeze delay: keeps the delay removed from the phase display fixed instead of tracking it.
- why: With tracking on, the phase stays readable; frozen, you can see how the phase changes over time against a fixed reference.
- learn: Sound needs time to reach the mic, and that delay makes the phase spin around rapidly with frequency, which is unreadable. einmessen therefore removes the delay it measures (the impulse-response peak) before drawing the phase. Normally it tracks that delay. Freeze keeps the current value: useful when you change something and want to see whether the timing moved, for example while adjusting a speaker's delay. The delay readout itself keeps showing the live value.

## ctl.live-extend — +120 s
- short: +120 s: continues the live TF for another 120 s without a gap, then it stops itself.
- why: No endless test noise: each extension is an explicit click, and after 10 min without any interaction live mode stops on its own.
- learn: Live TF plays in chunks of at most 120 s. Extending joins the next chunk seamlessly, at exactly the same level and with the noise loop continuing where it left off, so the averaging isn't disturbed. Extending isn't possible while the level is still ramping up. If you forget it's running, einmessen warns 30 s before it stops after 10 minutes without any click or key press.

## term.reference-trace — Reference trace
- short: Reference trace: a saved live TF or RTA curve kept on screen to compare against.
- why: Compare now against earlier (before/after a change) without touching the design data.
- learn: Freeze the current curve as a reference, change something, and see the difference live. A reference is a picture, not a measurement: it isn't used by the design, isn't part of a position, and doesn't have the quality checks of a proper run. It remembers its settings (averaging, smoothing), so compare like with like.

## term.continuous-verify — Continuous verify
- short: Continuous verify: live TF on one input with the filters loaded, against the prediction.
- why: A quick check that the filters work as designed; the thorough check is Verify mode.
- learn: With the filters loaded in your playback system, einmessen feeds pink noise into one of its inputs (for example L) and shows the live response, against what the design predicted at that position. A good result follows the prediction within about ±1.5 dB per third-octave from 35 Hz to 12.5 kHz. The prediction exists only for positions you measured, so put the mic back on one of them; elsewhere, deviations below about 300 Hz are normal because room modes change with position. For a documented result use Verify mode, which runs a full measurement with a filters-loaded check first.

## ctl.measure-mode — Measure mode
- short: Measure mode: Measure for the design, Live for quick feedback, Verify to check filters.
- why: Only Measure makes takes for the design; Live never stores anything; Verify takes are never design inputs.
- learn: Measure runs the full multi-noise measurement at the selected position and stores the result as a take: that's what the design uses. Live shows a continuously updated response of one speaker or input, for trying things out (moving the mic, changing a setting); nothing is stored. Verify measures through your playback system with the designed filters loaded and compares the result with the prediction, to check that the filters work as intended. Verify takes are kept separate and never feed a design.

## ctl.verify-filters-loaded — Filters loaded
- short: Filters loaded: tick once this variant's exported filters run in your playback system.
- why: Verify measures through your system; without the filters loaded the comparison means nothing, and a tweeter could get full-band noise.
- learn: Verify plays test noise into your playback system's inputs and relies on that system to apply the filters you exported, including its crossovers, which protect the tweeters. einmessen can't see inside your system, so it asks you to confirm. It also checks at a quiet level first (−50 dBFS): if the response doesn't match what the filters should produce, it stops and asks you to confirm again. Untick it whenever you change or bypass the filters.

## ctl.verify-feed — Feed map
- short: Feed map: which output of this device feeds each input of your playback system (L, R, …).
- why: In Verify the test noise goes to the system's inputs, not to the individual drivers; the system's filters split it.
- learn: For a normal measurement einmessen drives each speaker directly. For Verify it plays the role of your music source instead: it sends test noise into the inputs of your playback system (for example a DAW or a speaker processor), which then applies the filters and routes to the speakers. The feed map says which output reaches which input. An output that's also a tweeter's direct output can't be used as a feed, because it would get full-band noise.

## ctl.verify-together — Inputs together
- short: Inputs together: plays all inputs in one Verify run instead of one input at a time.
- why: Off by default: at one point, L and R together show comb filtering that isn't a filter error.
- learn: When two speakers play the same noise, their sound reaches the mic at slightly different times, and at one position that creates a comb of narrow peaks and dips in the treble. That's real but position-specific, and it would make the comparison with the prediction look worse than the filters are. So Verify measures each input on its own by default. Turn it on to check how the whole system sums at that seat.

## ctl.verify-start — Verify
- short: Verify: measures through your playback system and compares it with the prediction.
- why: A good result follows the prediction within about ±1.5 dB per third-octave. Verify takes are never used for the design.
- learn: Verify checks the finished filters in real life. With the filters loaded in your playback system, einmessen measures at a position you already measured for the design and compares the result with what the design predicted there, band by band. It also checks the timing between sub and mains (within ±0.25 ms) and the polarity. Deviations below about 300 Hz are normal if the mic isn't exactly at the measured spot. Verify only runs with someone present (it's refused in automated runs).

## ctl.room-noise — Record room noise
- short: Record room noise: records the mic for 10 s with all outputs silent; nothing plays.
- why: Gives the baseline the measurement must stand clearly above. Repeat it after 30 min or if the room gets louder.
- learn: Records 10 seconds of what the mic hears with everything silent: air conditioning, traffic, fans. einmessen stores it per third-octave band and as an A-weighted level, and uses it to show how far the test signal stands above the noise and to hide bands that are too close to it in the mic − programme view. Make the room as quiet as it will be during measuring (music off, nobody talking). It refuses to record while anything plays. ****

## ctl.position — Position
- short: Position: one mic position in the listening area; click to select it for the next run.
- why: Right-click or ⋯ for options. Its marks show the role (★ MLP, ◎ cluster) and the grade of its take.
- learn: Each position is one place where you put the mic. Select it before starting a run; the take then belongs to it. Positions are usually measured in the pattern's order: the main listening position first, then the cluster around the head, then the wider points. A position can be renamed, tagged as cluster, excluded from the average, or deleted via its menu. Measure all positions with the mic at ear height and pointing the same way.

## ctl.pos-menu — Position options
- short: Position options: rename, set as MLP, cluster tag, exclude from average, or delete.
- why: Changes how a position is used; excluded positions keep their take but don't count in the design.
- learn: Rename to note where the position really is (useful when you measure again later). Set as MLP to mark the main listening position. The cluster tag puts it into the bass average around the head. Exclude keeps the take but leaves it out of averages and designs, for example when you suspect someone stood next to the mic. Delete removes the position from the session.

## ctl.pos-rename — Rename position
- short: Rename position: its label and a placement note, e.g. "10 cm left of head, ear height".
- why: A clear note lets you put the mic back on the same spot for a re-measurement or a Verify run.
- learn: Positions matter again later: a re-measurement or a Verify run is only comparable if the mic is back on the same spot, within a few centimetres. Write down where it was relative to something fixed (the head position, a chair, a mark on the floor), its height and which way it pointed.

## ctl.pos-exclude — Exclude from average
- short: Exclude from average: keeps this take but leaves it out of the average and design.
- why: For a take you don't trust, such as someone near the mic, without deleting it.
- learn: Excluding is reversible: the take stays in the session and can be shown in Analyze, but the spatial average and every design ignore it. Use it when one position looks odd (a much louder or quieter result, a strange dip) and you want to see whether the design changes without it. If you're sure it was a mistake, measure that position again instead.

## ctl.pos-delete — Delete position
- short: Delete position: removes this position and its take from the session for good.
- why: Undo is offered right after. To keep the take but not use it, exclude it instead.
- learn: Deleting removes the position from the list and its measurement from every average and design. Designs computed with it become out of date. Use it for positions you set up by mistake; for a position you want to keep but not use, exclude it.

## ctl.add-position — Add position
- short: Add position: adds a custom position at the end of the list, outside the pattern.
- why: For extra seats you want included, e.g. a second listening spot or an engineer position.
- learn: The pattern covers a typical listening area: the head, a cluster around it, and wider points 40–50 cm away. Add positions for places that also matter, such as a second seat or a mixing position. Every added position counts in the spatial average with the same weight, so add only places where people really listen.

## ctl.pattern — Position pattern
- short: Position pattern: the MLP, a 4-point cluster at ±10 cm and two wide points, at ear height.
- why: The cluster pins down the bass where your head is; the wide points give the broad average for the area.
- learn: A good room correction needs several positions: one point alone is dominated by interference that only exists there. The default pattern has 7 points. First the main listening position (MLP, ★). Then 4 points 10 cm left, right, in front and behind it (the cluster, ◎), which describe the bass at the head. Then 2 points 40–50 cm away, which describe the wider area. All at ear height, mic pointing the same way. 5–7 positions are recommended; fewer than 3 give a warning.

## ctl.measure-start — Start measurement
- short: Start measurement: plays the multi-noise on all mapped speakers and records the mic.
- why: The only way a measurement starts; no keyboard shortcut does. It ramps up slowly first unless the level is confirmed.
- learn: Starts a run at the selected position: about 33 s of test noise on all speakers (3 blocks), preceded by a quiet ramp-up and a short silent moment that records the room noise. During the run, the run monitor shows the mic and each speaker's interim result. Keep the room quiet and stay away from the mic (use the start delay). At the end, einmessen analyses the recording and grades the take; you then keep it or redo it.

## ctl.blocks — Blocks
- short: Blocks: how many complete sign patterns a run measures (1–10); default 3, about 33 s.
- why: More blocks give more SNR (about 3 dB per doubling) and a longer run. With 1 block the take is 'unverified'.
- learn: Each block is about 11 s and gives a complete result for every speaker. More blocks average the room noise down and make the quality figures more reliable. 3 is the default; use 5 in a noisy room or when the sub's bass is hard to get above the noise. With a single block there's no second one to compare, so einmessen can't check for clock slips and marks the take unverified.

## ctl.keep — Keep
- short: Keep: saves this run as the position's take, replacing the earlier one.
- why: Unverified or poor takes are never kept automatically; you decide.
- learn: After a run einmessen shows its grade. Good runs are kept automatically after 3 seconds unless you choose otherwise; usable, poor or unverified runs wait for your decision. Keeping replaces the position's previous take (whose raw recording is dropped unless pinned). If a run looks worse than the previous one, redo instead.

## ctl.redo — Redo
- short: Redo: discards this run and selects the same position again; starts nothing by itself.
- why: Use it after a disturbance, a poor grade, or an unverified result.
- learn: The run is thrown away and the same position is selected, ready for a new start. Check first what went wrong: a noise during the run, someone near the mic, a clipped input, a level that's too low. The grade and its notes usually say which.

## ctl.discard — Discard
- short: Discard: throws this run away without saving anything; the previous take stays.
- why: For a run you know is wrong, e.g. the mic was in the wrong place.
- learn: Nothing from this run is stored, and the position keeps whatever take it had before. Unlike Redo, it doesn't select the position again, so you can move on to another position or change something first. Use it when you know the run is wrong regardless of its grade, for example because the mic was in the wrong place or a speaker was switched off.

## ctl.measure-warning — Engine message
- short: Engine message: a message from the measurement engine about this run, with its code.
- why: The value line has the code and details; the text says what it means and what to do.
- learn: The measurement engine reports anything unusual it noticed: low signal-to-noise, a possible clock slip, a decay longer than the measuring window, an ambiguous arrival, and so on. Each message has a fixed code, so it can be looked up and reported. Most are notes, not errors; the grade says whether the take is usable.


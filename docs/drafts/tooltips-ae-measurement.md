# Tooltip drafts (AE): group "Measurement method"

Input for the UX specialist (D-054 batch 2), not a spec. One JSON object per key, `learn` ≤ 900 characters.
Facts per engine-spec v1.45. Corrections of the current texts are marked **[fix]** (factual errors in the current version).

```json
{
 "term.multi-noise": {
  "short": "Multi-noise: all speakers play at once, each its own looping pink noise, then separated.",
  "why": "One run of about 33 s measures up to 3 speakers from the same mic position, at the same moment, with exact relative timing.",
  "learn": "Multi-noise means several noise signals at once. Every speaker gets its own pink noise, and every few seconds the signs of the signals flip in a fixed pattern (the Hadamard pattern). Adding the recorded pieces back with the right signs cancels all speakers except one, exactly, so each speaker's own response comes out. It's as clean as measuring them one by one, because each speaker plays the whole time at full level, but it takes a third of the time and all speakers share one recording, which makes their timing against each other exact. Up to 3 speakers fit a 4-step pattern (≈ 11 s per block); 4–7 speakers need an 8-step pattern. It doesn't help if the room changes during the run (people walking, the mic moving): that shows up as low SNR.",
  "related": [
   "term.hadamard",
   "term.periodic-noise",
   "term.block",
   "term.timing-reference"
  ]
 },
 "term.periodic-noise": {
  "short": "Periodic pink noise: a noise loop that repeats exactly, with equal energy per octave.",
  "why": "Because the loop fits the analysis window exactly, every frequency from 16 Hz to 21 kHz is measured cleanly, without the smearing ordinary noise causes.",
  "learn": "Ordinary noise is random forever; this noise is random once and then repeats exactly, like a loop. That has two big advantages. First, an analysis window of exactly one loop contains every frequency an exact whole number of times, so the measurement has no leakage and no window blur, and frequencies 0.73 Hz apart are separated cleanly. Second, the played signal is known exactly, so einmessen can divide it out precisely. Pink means equal energy per octave: it sounds even, and it gives the bass as much energy per octave as the treble. Each speaker gets its own loop (its own random seed), so the speakers don't add up coherently in the room. The noise stops at 16 Hz and 21 kHz; 20 Hz–20 kHz is the usable range.",
  "related": [
   "term.period",
   "term.pink-noise",
   "term.multi-noise"
  ]
 },
 "term.period": {
  "short": "Period length: one noise loop, 1.365 s at 48 kHz; sets resolution and echo budget.",
  "why": "The room's echo plus the delay to the mic must fit into one period; the frequency resolution is 1/period = 0.73 Hz.",
  "learn": "The period is how long one loop of the test noise lasts. Two things follow from it. The frequency resolution: one over the period, 0.73 Hz, fine enough for room modes at 30–60 Hz. And the time budget: everything the room does to one loop (direct sound, reflections, the bass ringing out) has to be over before the analysis wraps around into the next loop, otherwise late energy lands at the wrong place (time aliasing). After a short quiet margin before the arrival (0.2 s), about 1.1 s remain for the decay. That's plenty for living rooms and studios (RT60 under 0.8 s). In very reverberant halls, or when measuring through long filters, einmessen warns ('decay longer than window') and a longer period is the fix.",
  "related": [
   "term.periodic-noise",
   "term.cyclic-prefix",
   "term.ir"
  ]
 },
 "term.hadamard": {
  "short": "Hadamard pattern: a +/− sign pattern per speaker that lets them be separated exactly.",
  "why": "Adding the segments with one speaker's signs keeps that speaker and cancels all others exactly. 4 segments serve up to 3 speakers, 8 segments up to 7.",
  "learn": "A Hadamard pattern is a table of + and − signs, one row per speaker, in which every two rows agree in exactly half the positions. einmessen flips each speaker's noise according to its row from segment to segment. To get speaker 2's response, it adds the recorded segments with row 2's signs: speaker 2 adds up every time, while every other speaker appears equally often with + and −, so it cancels to exactly zero. One row (all +) is deliberately unused, because even-order distortion of every speaker collects there; leaving it out keeps one speaker's distortion out of another's result. Hence 4 segments for up to 3 speakers and 8 segments for 4–7. The separation is exact as long as the room stays the same during a block. **[fix: the current text says \"up to 4 channels per run\"; correct is up to 3 with 4 segments, up to 7 with 8]**",
  "related": [
   "term.multi-noise",
   "term.segment",
   "term.separation"
  ]
 },
 "term.segment": {
  "short": "Segment: one step of the sign pattern, the noise loop played twice (2.73 s at 48 kHz).",
  "why": "Only the second loop is analysed; the first one lets the room settle (cyclic prefix).",
  "learn": "A segment is one step in the sign pattern: for 2.73 s every speaker plays its loop with a fixed + or − sign. The loop is played twice in a row. During the first loop the room still carries the echo of the previous segment, which had different signs; by the second loop that has died away and the room plays steady state, so only the second loop is analysed. A block is 4 (or 8) segments, one full pattern. The progress display counts segments, so you can see how far a run has come.",
  "related": [
   "term.cyclic-prefix",
   "term.block",
   "term.hadamard"
  ]
 },
 "term.block": {
  "short": "Block: one full sign pattern, 4 segments ≈ 11 s; a run has 3 blocks by default.",
  "why": "Each block gives a complete result per speaker; comparing blocks shows how much is noise. Doubling the blocks gains about 3 dB SNR.",
  "learn": "A block is the smallest piece of a run that contains a full, separable result for every speaker. einmessen measures several blocks (3 by default, about 33 s) for two reasons. Averaging: random room noise averages down, about 3 dB better SNR per doubling. Checking: the difference between the blocks is exactly the measurement noise, which is how einmessen knows the SNR per frequency without guessing. With only 1 block there is nothing to compare, so the SNR comes from the room noise alone and the clock-slip check can't run (the take is 'unverified'). More blocks help in noisy rooms; 5 is a good choice when the bass is hard to get above the noise.",
  "related": [
   "term.snr",
   "term.segment",
   "term.convergence"
  ]
 },
 "term.cyclic-prefix": {
  "short": "Cyclic prefix: each segment's first loop plays but isn't analysed, so the room settles.",
  "why": "Without it, the echo of the previous segment (with other signs) would leak in and spoil the separation.",
  "learn": "When the signs flip at a segment boundary, the room still rings with the old signal for a while: reflections and the bass decay. If einmessen analysed straight away, that leftover would be counted with the wrong sign and the speakers would no longer separate cleanly. So every segment plays its loop twice, and only the second loop counts. As long as delay plus room decay stay shorter than one loop (about 1.1 s of decay budget at 48 kHz), the analysed loop sees a perfectly steady room. In the early tests this one trick took the separation from about 30 dB to about 60 dB.",
  "related": [
   "term.segment",
   "term.period",
   "term.separation"
  ]
 },
 "term.separation": {
  "short": "Channel separation: how far the other speakers are suppressed in one speaker's result.",
  "why": "In theory perfect. In practice about 60 dB, limited by room noise, clock drift and the room changing during a block, not by the method.",
  "learn": "Because all speakers play at once, each speaker's result could in principle contain a bit of the others. The Hadamard pattern cancels them exactly; what's left comes only from imperfections: random noise, a change in the room during a block (someone walking, air movement at high frequencies), or clock drift that wasn't fully corrected. Measured in the owner's room: about 60 dB between L and R, i.e. the other speaker contributes about a thousandth of the level. You don't see separation as a separate number; it shows up as SNR. If one speaker's result looks like another's, that's a routing problem, not a separation problem.",
  "related": [
   "term.hadamard",
   "term.snr",
   "term.drift"
  ]
 },
 "term.drift": {
  "short": "Clock drift: how far the output and mic clocks run apart, in ppm; 5–11 is typical.",
  "why": "Uncorrected, 8 ppm shifts the timing by about 13 samples over a 33 s run and smears the highs; einmessen measures and corrects it.",
  "learn": "The sound card and a USB microphone each have their own quartz clock, and no two run at exactly the same speed. ppm = parts per million: 8 ppm means one is 8 samples per million faster, about 0.4 samples per second at 48 kHz. Over a 33 s measurement that adds up to a growing timing shift, which smears the high frequencies and spoils the separation between speakers. einmessen measures the drift from the recording itself (how the arrival time creeps from block to block), fits a straight line, and resamples the recording to undo it. Typical: 5–11 ppm; einmessen handles up to ±100 ppm. A drift that isn't a straight line (a sudden jump) is a clock slip, and the take is rejected or marked unverified.",
  "related": [
   "term.drift-correction",
   "term.residual-drift",
   "term.clock-discontinuity",
   "term.ppm"
  ]
 },
 "term.residual-drift": {
  "short": "Residual drift: the clock drift left after correction, in ppm; should be about zero.",
  "why": "Proof that the correction worked. Above 0.1 ppm the grade is capped at 'usable'.",
  "learn": "After resampling, einmessen measures the drift a second time on the corrected recording. Ideally there's nothing left: the residual should be a few thousandths of a ppm. A residual above 0.1 ppm means the clock didn't run evenly (wander) or something changed during the run; the high frequencies then lose some coherence, because even 0.1 samples of timing difference between blocks matters at 10–20 kHz. einmessen re-corrects up to twice; if it still doesn't converge, the grade is capped at usable.",
  "related": [
   "term.drift",
   "term.drift-correction",
   "term.ppm"
  ]
 },
 "term.drift-correction": {
  "short": "Drift correction: einmessen measures the clock drift and resamples to undo it.",
  "why": "Restores sample-accurate timing over the whole run; checked afterwards by the residual drift.",
  "learn": "Two passes. First einmessen measures how the arrival time drifts across the run (from the blocks, or with one block from the segments) and fits a straight line through it. Then it resamples the whole recording with a high-quality interpolator (a windowed sinc filter, accurate to better than −70 dB up to 20 kHz) so the mic clock matches the output clock, and separates the speakers on the corrected recording. Finally it checks the remaining drift (residual) and re-corrects if needed. Before correcting, it also checks that the drift is a straight line: a sudden jump means samples were lost (clock slip), and resampling can't fix that. **[fix: the current text says \"Lanczos-3\"; einmessen uses a Kaiser-windowed sinc, because Lanczos-3 loses about 2 dB at 20 kHz]**",
  "related": [
   "term.drift",
   "term.residual-drift",
   "term.clock-discontinuity"
  ]
 },
 "term.arrival": {
  "short": "Arrival: when a speaker's sound reaches the mic, from the impulse response's main peak.",
  "why": "The absolute value includes every delay in the chain (interface, DAW, filters, distance); only the differences between speakers mean something.",
  "learn": "einmessen finds the arrival as the main peak of each speaker's impulse response, interpolated to a small fraction of a sample. The absolute number is the whole chain: browser buffers, the audio interface, any processing in a DAW (including the pre-delay of loaded filters), the amplifier, and the sound's travel time through the air (about 2.9 ms per metre). That's why it can be tens or hundreds of milliseconds and still be fine. What matters is the difference between speakers in the same run (relative delay). If two peaks are almost equally strong, for example the direct sound and a reflection from a desk, einmessen warns 'arrival ambiguous'.",
  "related": [
   "term.relative-delay",
   "term.timing-reference",
   "term.ir"
  ]
 },
 "term.relative-delay": {
  "short": "Relative delay: how much later a speaker arrives than the reference speaker, in ms.",
  "why": "Exact to about ±0.01 ms within a run, as long as the mic doesn't move; 1 cm of distance ≈ 0.03 ms.",
  "learn": "Because all speakers of a run are in the same recording, their arrival times can be compared exactly: about ±0.01 ms, a fraction of a sample. Sound travels about 34 cm per millisecond, so 0.1 ms is about 3.4 cm of path difference. Typical: the two mains within a few tenths of a millisecond of each other if the mic is centred; a sub often arrives a little later because of its own filter delay. The design uses the full phase response, not this one number, to align the sub, so the value is mostly a check. Between runs it's only comparable if the mic stayed exactly in place: a few centimetres already shift it by about 0.1 ms.",
  "related": [
   "term.arrival",
   "term.sub-align",
   "term.timing-reference"
  ]
 },
 "term.timing-reference": {
  "short": "Timing reference: the reference speaker (usually L), whose arrival is time zero.",
  "why": "No loopback cable or extra reference sweep needed; that's why all speakers of one position are measured in one run where possible.",
  "learn": "To align speakers you need to know when each one arrives compared to the others, not in absolute terms. A USB microphone and the sound card don't share a clock or a time base, so a single absolute timing is unknowable. einmessen sidesteps that: all speakers play in the same run and are recorded together, so their relative timing is exact. Time zero is set to the arrival of one main speaker (the reference, usually L), the same idea as REW's acoustic timing reference. If you have more speakers than fit one run, each run includes the reference speaker again, and einmessen checks that it measured the same both times before merging.",
  "related": [
   "term.relative-delay",
   "term.arrival",
   "term.multi-noise"
  ]
 },
 "term.lag-spread": {
  "short": "Lag spread: how much a speaker's arrival time varied between the blocks of one run.",
  "why": "Clean: ≤ 0.5 samples for mains, ≤ 2 for a sub. More caps the grade at 'usable'.",
  "learn": "Within one run the arrival time of each speaker should be the same in every block once the clock drift is corrected. The lag spread is the largest minus the smallest of those times. Mains usually stay within about 0.1–0.2 samples; a sub's broad, low peak is harder to pin down, so up to 2 samples is normal there. A larger spread means something moved during the run: the mic (a few millimetres is already visible), a person close to the mic, or a timing irregularity in the chain. At 10 kHz one sample of timing difference is 75° of phase, so a large spread costs high-frequency accuracy. **[fix: the current text says \"> 1 sample\"; the grading rule is > 0.5 samples for mains, > 2 for subs]**",
  "related": [
   "term.arrival",
   "term.drift",
   "term.unsettled"
  ]
 },
 "term.noise-event": {
  "short": "Noise event: one segment with clearly more noise than the others, like a cough or a door.",
  "why": "It lowers the SNR in its frequency range; redo the run if it hits the sub's band or the result looks rough.",
  "learn": "A short disturbance during a run, louder than the rest of the room noise. Because einmessen compares the blocks, a disturbance in one block shows up directly as lower SNR, mostly in the frequencies the noise covered: a door slam in the bass, a cough in the midrange, keys in the treble. Small events average out over the blocks; a big one in the bass can make the sub's result unusable. What to do: look at the SNR plot; if the weak region matters for your speakers, measure that position again in a quiet moment.",
  "related": [
   "term.snr",
   "term.unsettled",
   "term.block"
  ]
 },
 "term.clock-discontinuity": {
  "short": "Clock discontinuity: samples were lost or inserted while recording; the run is rejected.",
  "why": "A slip shifts all later audio by a sample and silently breaks the separation; einmessen detects it and rejects the take.",
  "learn": "Normally the drift between output and mic is a smooth straight line. If the audio system drops or inserts a sample (CPU overload, a USB hiccup, another app grabbing the device), everything after that point is shifted by one sample. That can't be corrected, and it would quietly ruin the separation of the speakers above about 1 kHz, so einmessen rejects the run and tells you roughly when it happened. What to do: close heavy apps, avoid USB hubs for the mic, and measure again. If the recording is too noisy to tell whether a slip happened, the take isn't rejected but marked 'unverified' and is left out of designs unless you include it on purpose.",
  "related": [
   "term.drift",
   "term.unverified-take"
  ]
 },
 "term.run-monitor": {
  "short": "Run monitor: the live view of a run: what's played, what the mic hears, results so far.",
  "why": "Lets you see a problem (wrong speaker, too quiet, a disturbance) while it happens and stop early.",
  "learn": "While a run plays, the monitor shows three things. The test signal each output sends (a flat line at the set level, as reference). The mic's spectrum (RTA) with the room noise underneath, so you see how far the signal stands above the noise. And, after each completed block (about every 11 s), each speaker's separated response so far, with its convergence (Δ) and an estimated SNR. These interim curves are previews: magnitude only, recalculated properly when the run ends. If a curve looks wrong, for example the sub shows strong treble, stop and check the routing before going on.",
  "related": [
   "term.interim-result",
   "term.convergence",
   "term.stimulus-spectrum",
   "term.ambient-ref"
  ]
 },
 "term.stimulus-spectrum": {
  "short": "Output (digital): the spectrum each output sends; pink noise gives a flat line per band.",
  "why": "A reference line, not a measurement. The gap to the mic spectrum is the gain of the whole chain (amp, speaker, room, mic), not an error.",
  "learn": "This line shows exactly what einmessen sends, calculated from the known test signal. Pink noise spreads its power evenly over the octaves, so each third-octave band carries 14.9 dB less than the total (at −35 dBFS RMS: about −50 dBFS per band); the two bands at the edges (16 Hz and 21 kHz) are partly empty. With a tweeter protection high-pass, the low bands fall off below it. Don't compare it number for number with the mic spectrum: the two are different converters, and the difference between them is how much the amplifier, speaker, room and mic add or lose, which is what's being measured.",
  "related": [
   "term.pink-noise",
   "term.rta",
   "term.dbfs-rms"
  ]
 },
 "term.ambient-ref": {
  "short": "Ambient (pre-roll): the room noise recorded in the silent 1.5 s just before this run.",
  "why": "The distance between the mic's spectrum and this line is the headroom the measurement's SNR grows from.",
  "learn": "Every run starts with a short silent recording. That's the most current picture of the room's background noise: air conditioning, traffic, a fan. The run monitor draws it under the mic spectrum. Where the signal stands 30 dB or more above it, the measurement will be clean; where it's only 10 dB above, expect noisy results in that range, typically the deep bass. It's also used as the first SNR estimate after block 1, before there's a second block to compare with. Different from the Setup room noise: that one is recorded on request and serves as the general baseline.",
  "related": [
   "term.room-noise",
   "term.snr",
   "term.snr-source"
  ]
 },
 "term.interim-result": {
  "short": "Interim result: a speaker's averaged response after each block, shown during the run.",
  "why": "Gives early feedback; the final analysis after the run recomputes everything and can differ slightly.",
  "learn": "After every block (about 11 s) einmessen quickly separates the speakers from what has been recorded so far and averages the blocks. To be fast, it uses a provisional clock-drift estimate and skips the full resampling, so the result is only shown as a smoothed magnitude curve (no phase, no impulse response), and above 10 kHz it's marked preliminary when the drift is large. When the run ends, the full analysis replaces it ('final'). Interim results are never stored and never used for the design. Use them to spot problems early: a wrong speaker, a missing band, a curve that keeps changing.",
  "related": [
   "term.convergence",
   "term.hf-preliminary",
   "term.drift-provisional"
  ]
 },
 "term.convergence": {
  "short": "Convergence: how the interim result settles from block to block as Δ shrinks.",
  "why": "Stable at Δ ≤ 0.2 dB; 0.2–1 dB converging; above 1 dB unsettled (a disturbance or the mic moved).",
  "learn": "With each new block the average gets a little more certain. Convergence tracks that: Δ (the change since the previous block) should shrink, and Q10 (the weak-spot SNR) should rise by about 3 dB from 1 to 2 blocks and about 2 dB more by the third. If Δ stays large, or Q10 doesn't rise, the room isn't steady: someone moved, a noise came and went, or the mic was touched. Labels: preliminary (block 1), converging, stable, unsettled; final only after the full analysis.",
  "related": [
   "metric.block-delta",
   "term.q10",
   "term.unsettled",
   "term.interim-result"
  ]
 },
 "metric.block-delta": {
  "short": "Δ (delta): how much a speaker's averaged response changed with the last block, in dB.",
  "why": "Smaller is better: ≤ 0.2 dB stable, ≤ 1 dB converging, > 1 dB unsettled.",
  "learn": "Δ compares the running average after this block with the one before, band by band in sixth-octaves across the speaker's correction range, and gives one number: the root-mean-square difference in dB. A steady room and a still mic give quickly shrinking values: often 0.5 dB after block 2 and under 0.2 dB after block 3. A large Δ doesn't mean the result is wrong, only that it moved: a cough in one block, someone crossing the room, or the mic being bumped. If Δ stays above 1 dB, measure the position again. Δ only exists from block 2 on.",
  "related": [
   "term.convergence",
   "term.unsettled",
   "term.block"
  ]
 },
 "term.unsettled": {
  "short": "Unsettled: the averaged result changed by more than 1 dB between two blocks.",
  "why": "Something in the room changed during the run: a person, a noise, the mic. Consider measuring again.",
  "learn": "einmessen expects the result to change less and less with each block. More than 1 dB of change is a sign that the room wasn't the same during the whole run: someone walked between speaker and mic, a door opened, a loud noise happened, or the mic or its stand was moved. It isn't an error by itself, and the final analysis still runs, but the SNR will show the damage. If it happens repeatedly, check for people near the mic, air conditioning gusts, or a loose mic clip.",
  "related": [
   "metric.block-delta",
   "term.noise-event",
   "term.convergence"
  ]
 },
 "term.hf-preliminary": {
  "short": "HF preliminary: above 10 kHz (high frequency) the interim result may still shift a bit.",
  "why": "With a large clock drift the quick interim pass smears the highest frequencies slightly.",
  "learn": "To stay fast during the run, the interim pass corrects the clock drift only between segments, not within each one. At high drift (more than 20 ppm) that leaves a slight smear in the highest octave, so the curve above 10 kHz may read a little low. The final analysis resamples properly and removes it. Nothing to do; just don't judge the treble before the run is final.",
  "related": [
   "term.interim-result",
   "term.drift"
  ]
 },
 "term.drift-provisional": {
  "short": "Drift provisional: the clock drift estimated from the blocks so far, refined at the end.",
  "why": "Interim results use this estimate; if it jumps by more than 0.5 ppm between blocks, the interim timing is uncertain.",
  "learn": "The drift estimate gets better the longer the run: after one block it's rough, after three it's precise to a few thousandths of a ppm. During the run, interim results use whatever is known so far. A warning appears if the estimate moves by more than 0.5 ppm from one block to the next, which can mean the clock isn't running evenly. Usually it settles; if the final analysis then reports a clock discontinuity, measure again.",
  "related": [
   "term.drift",
   "term.interim-result",
   "term.ppm"
  ]
 },
 "term.snr-source": {
  "short": "SNR source: whether the interim signal-to-noise ratio comes from room noise or blocks.",
  "why": "With one block there's nothing to compare yet, so the room noise stands in; it's an estimate that assumes steady noise.",
  "learn": "The proper SNR compares the blocks with each other: what differs between them is noise. After the first block there's only one, so einmessen estimates the noise from the quiet moment before the run instead (the ambient). That estimate assumes the noise stays the same and misses disturbances during the run. From block 2 on, the comparison between blocks takes over; with only two blocks it's still rough per frequency, so it's shown smoothed. The final SNR always comes from the blocks.",
  "related": [
   "term.snr",
   "term.ambient-ref",
   "term.block"
  ]
 },
 "term.log-sweep": {
  "short": "Log sweep: a sine tone gliding from low to high frequencies; planned, not available yet.",
  "why": "Separates harmonic distortion from the response; not allowed in autonomous tests, which may only play pink noise.",
  "learn": "A logarithmic sweep plays a single sine tone that rises steadily from the bass to the treble, spending equal time per octave. After deconvolution, the speaker's harmonic distortion appears separately, before the main response, so the measurement shows the clean response and the distortion apart. It's the method REW uses. einmessen uses multi-noise instead, because it measures several speakers at once with exact relative timing. Sweeps may come later as an option; under the current safety profile only pink noise is allowed.",
  "related": [
   "term.multi-noise",
   "term.ir"
  ]
 }
}
```

Live-analysis method entries (same group in the file, listed here so all method texts are in one place):

```json
{
 "term.live-tf": {
  "short": "Live TF: the live transfer function of one speaker or input, updated ten times a second.",
  "why": "Quick feedback while you adjust something (position, a setting). It's never stored as a measurement and never used for the design.",
  "learn": "TF = transfer function: how a speaker and the room change the signal, frequency by frequency, in level and phase. Live TF plays a repeating pink noise on one output and compares what the mic hears with what was sent, continuously. Because the noise repeats every 1.4 s, every 1.4 s slice of the recording can be analysed exactly, and einmessen updates the display about every 0.1 s, averaged over a few seconds (adjustable). Use it to try things: move the mic, change an amp setting, compare before and after. For the design, make a proper measurement: it covers several positions and has a stricter noise check. Only one speaker or input at a time; several at once can't be separated live.",
  "related": [
   "term.tf",
   "term.live-coherence",
   "ctl.tf-averaging",
   "term.continuous-verify"
  ]
 },
 "term.live-coherence": {
  "short": "γ² (gamma squared, coherence) of the live TF, per 1.4 s frame, from 0 to 1.",
  "why": "Closer to 1 is better: above 0.9 reliable, 0.5–0.9 faded, below 0.5 blanked. Not comparable with the measurement's γ² (11 s blocks).",
  "learn": "Coherence says how consistently the mic signal follows the test signal from frame to frame. 1 means everything the mic hears is the test signal; 0.5 means signal and noise are equally strong; 0 means only noise. It drops where room noise is strong (often the deep bass), where the response has deep dips, and where reflections or moving air make the response change. This live value uses 1.4 s frames; the measurement uses 11 s blocks, which average much more, so the same room gives a higher γ² there. einmessen corrects the small upward bias of short averages and shows nothing until at least 2 independent frames are in.",
  "related": [
   "term.coherence",
   "term.live-tf",
   "ctl.fade-coherence",
   "ctl.tf-averaging"
  ]
 },
 "ctl.tf-averaging": {
  "short": "Averaging: how many 1.4 s frames the live TF averages; default 4, about 5.5 s.",
  "why": "More frames are steadier and less noisy but react more slowly. With ∞ nothing is ever forgotten, so reset after you move anything.",
  "learn": "The live display is an average that slowly forgets the past. With 4 frames it reflects about the last 5.5 s; with 16 about 22 s. Short averaging shows changes quickly but looks noisy, especially in the bass and in a loud room; long averaging is smooth but takes a while to show a change. After a small disturbance the display is back to normal within about 30 s plus three averaging times. ∞ averages everything since the start: the cleanest result for a fixed setup, but it never recovers from a change, so use Reset averaging after moving the mic or changing a setting.",
  "related": [
   "term.live-tf",
   "term.live-coherence"
  ]
 },
 "ctl.freeze-delay": {
  "short": "Freeze delay: keeps the delay removed from the phase display fixed instead of tracking it.",
  "why": "With tracking on, the phase stays readable; frozen, you can see how the phase changes over time against a fixed reference.",
  "learn": "Sound needs time to reach the mic, and that delay makes the phase spin around rapidly with frequency, which is unreadable. einmessen therefore removes the delay it measures (the impulse-response peak) before drawing the phase. Normally it tracks that delay. Freeze keeps the current value: useful when you change something and want to see whether the timing moved, for example while adjusting a speaker's delay. The delay readout itself keeps showing the live value.",
  "related": [
   "term.phase",
   "term.live-tf",
   "term.arrival"
  ]
 },
 "ctl.live-extend": {
  "short": "+120 s: continues the live TF for another 120 s without a gap, then it stops itself.",
  "why": "No endless test noise: each extension is an explicit click, and after 10 min without any interaction live mode stops on its own.",
  "learn": "Live TF plays in chunks of at most 120 s. Extending joins the next chunk seamlessly, at exactly the same level and with the noise loop continuing where it left off, so the averaging isn't disturbed. Extending isn't possible while the level is still ramping up. If you forget it's running, einmessen warns 30 s before it stops after 10 minutes without any click or key press.",
  "related": [
   "term.live-tf",
   "ctl.stop"
  ]
 },
 "term.reference-trace": {
  "short": "Reference trace: a saved live TF or RTA curve kept on screen to compare against.",
  "why": "Compare now against earlier (before/after a change) without touching the design data.",
  "learn": "Freeze the current curve as a reference, change something, and see the difference live. A reference is a picture, not a measurement: it isn't used by the design, isn't part of a position, and doesn't have the quality checks of a proper run. It remembers its settings (averaging, smoothing), so compare like with like.",
  "related": [
   "term.snapshot",
   "term.live-tf",
   "term.rta"
  ]
 },
 "term.continuous-verify": {
  "short": "Continuous verify: live TF on one input with the filters loaded, against the prediction.",
  "why": "A quick check that the filters work as designed; the thorough check is Verify mode.",
  "learn": "With the filters loaded in your playback system, einmessen feeds pink noise into one of its inputs (for example L) and shows the live response, against what the design predicted at that position. A good result follows the prediction within about ±1.5 dB per third-octave from 35 Hz to 12.5 kHz. The prediction exists only for positions you measured, so put the mic back on one of them; elsewhere, deviations below about 300 Hz are normal because room modes change with position. For a documented result use Verify mode, which runs a full measurement with a filters-loaded check first.",
  "related": [
   "term.verify",
   "term.prediction",
   "term.live-tf"
  ]
 }
}
```

# staged tooltip texts for fact check

## term.output-latency — Output latency
- short: Output latency: the delay the system and device add after the browser, as reported.
- why: Reported by the browser, often coarse or 0. Measurements don't use it: they measure the real delay.
- learn: outputLatency is the browser's estimate of how long audio takes from its output buffer to your device's outputs: driver buffers and the interface's converters. Many systems report it coarsely, and virtual devices often report 0. einmessen doesn't rely on it: every measurement measures the real end-to-end delay acoustically, per speaker (the arrival time). Only the live analysis uses base plus output latency as a first guess for the delay, then corrects it from what it measures. For live playing, your playback system's own latency is what counts.

## term.grade — Grade
- short: Grade: a take's quality: good, usable, poor or invalid, from its SNR and its checks.
- why: Calculated by einmessen by a fixed rule. Good and usable are fine; redo poor takes if you can; invalid ones are left out.
- learn: Each take is graded by a fixed rule. The main figure is Q10, the weak-spot signal-to-noise ratio: 30 dB or more is good, 20–30 usable, below 20 poor. Checks can lower it: a large lag spread, unusual clock drift (above 100 ppm) or an input close to clipping cap it at usable; real clipping, a clock slip or a recording gap make it invalid. ◐ unverified means the clock-slip check couldn't decide. The grade is about measurement noise, not about how good the room sounds.

## metric.time-left — Time left
- short: Time left: how long the current run still plays, including the slow ramp-up.
- why: Calculated from the measurement plan and the audio clock; exact unless you press STOP.
- learn: A run's length is fixed in advance: the ramp-up from −50 dBFS at 0.6 dB per second, then the blocks (4 or 8 segments of 2.73 s at 48 kHz, about 11 or 22 s each), with short silences around them. einmessen counts down from that plan using the audio clock, so the number is exact. The run header also shows which block and segment are playing.

## metric.runtime — Runtime
- short: Runtime: how long the last design calculation took in this browser, on this computer.
- why: Measured by einmessen. For information only; it says nothing about the quality of the filters.
- learn: The design runs in Python inside the browser. Runtime is the time from start to finished filters for this variant, measured on this computer. The first design after loading also includes the engine's start-up. Longer filters, more positions and slower computers take longer; the result is the same.

## status.output-band — Output band
- short: Output band: whether einmessen is playing now: what, on which outputs, how loud.
- why: Always at the top, in every view, next to STOP. If it says PLAYING, sound is coming out.
- learn: The output band answers “is anything playing?”. When idle it says so. While playing it names the kind of playback (Identify, level ladder, Measure P3, live analysis, Verify), the outputs, the current level in dBFS RMS with a bar, and the elapsed and total time, e.g. “● PLAYING · Measure P3 [L][R][Sub] −40.0 dBFS RMS 00:21 / 00:33”. After a stop it shows “Stopped” for 2 s. The numbers come from einmessen's safety layer, from what it actually sends, so they're exact. STOP, Esc or Space stop all output at any time, with a short fade.

## nav.step-badge — Step badge
- short: Step badge: the mark on a step's tab: done (✓), out of date (↻), problem (✕) or a count.
- why: Calculated from your session; it shows at a glance which step needs attention. Hover it for details.
- learn: Each step in the top navigation carries a badge. ✓ means the step is complete for now. ↻ means something it depends on changed and its result is out of date: designs recalculate when idle, exported files need a new export. ✕ means something there is invalid and needs fixing, usually by measuring again. A count such as 3/5 means partly done, e.g. 3 of 5 positions measured. The badge's tooltip says exactly what it's about.

## status.runs — Runs
- short: Runs: how many measurement runs each position needs; one run holds up to 7 drivers.
- why: Calculated from the routing. More than one run per position isn't supported yet.
- learn: All drivers measured in one run share one recording, which makes their timing against each other exact. One run carries up to 7 drivers: with 1–3 a block has 4 segments, with 4–7 it has 8. The routing summary reads e.g. “valid · 3 drivers · 1 run”. With more than 7 drivers each position would need several runs, tied together by the timing reference; that isn't supported yet, and Setup lists it as a problem.

## metric.live-delay — Delay (live)
- short: Delay (live): when the test signal arrives at the mic, from the averaged live response.
- why: Measured by einmessen. It includes the whole chain's delay, so read it as a change or a difference.
- learn: The live analysis finds the main peak of the averaged impulse response, as a measurement does for each speaker. Without noise it's exact to about ±0.01 ms. The number includes everything between einmessen and the mic: the browser, the interface, your playback system and the air, so its absolute value means little on its own. Watch how it changes when you move the mic or change a delay: 1 ms is about 34 cm. Freeze delay keeps it fixed while you work.

## metric.live-frames — Frames
- short: Frames: how many 1.4 s slices of the live signal are in the current average so far.
- why: Counted by einmessen after the ramp-up and one settling period. More frames give a steadier curve.
- learn: The live analysis cuts the recording into frames, one noise period (about 1.4 s) each, and averages them with your averaging setting. The counter starts once the level has ramped up and one period has passed for the room to settle, so the ramp never ends up in the average. With averaging 4, the curve is steady after about 4 frames, and a change you make takes about that long to show fully.

## metric.verify-diff — Verified vs predicted
- short: Verified vs predicted: the difference between the verify measurement and the prediction.
- why: Calculated in 1/3-octave bands after level alignment. Within about ±1.5 dB, the filters work as designed.
- learn: After Verify, einmessen compares what the mic measured through your playback system with what the design predicted for that position. Both are lined up at their median level between 500 Hz and 2 kHz, so an overall gain doesn't count, then compared in 1/3-octave bands from 35 Hz to 12.5 kHz. Within about ±1.5 dB is good. It's only meaningful with the mic at the position that was measured. Larger differences point to a missing sum gain, a filter on the wrong output, extra processing, a changed gain or extra latency on one path.


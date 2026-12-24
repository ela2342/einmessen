# Design: staged tooltip texts for fact check

## term.target — Target curve
- short: Target curve: the in-room response the correction aims for, gently falling, extra bass.
- why: A perfectly flat in-room response sounds thin and harsh; listening tests show people prefer a slightly falling curve with more bass.
- learn: The target is the shape einmessen tries to reach by cutting. It isn't flat, on purpose. In a room, a speaker that measures flat sounds bright, because the room adds reflected treble differently from a concert or a studio. Research on listener preference (Harman, Olive and colleagues) found a gentle downward slope with a bass lift sounds most natural. The default: −1 dB per octave above 200 Hz, and +5 dB of bass below 40 Hz, fading to 0 dB at 120 Hz. Raise the bass shelf if you listen quietly (the ear hears less bass at low volume), lower it if the room booms. Since einmessen only cuts, the target is reached by turning the rest down, never by boosting.

## term.tilt — HF tilt
- short: HF tilt: the downward slope of the target above 200 Hz, in dB per octave; default −1.
- why: A simplified version of the preferred in-room slope. Steeper sounds warmer and darker, 0 sounds brighter.
- learn: From 200 Hz to 20 kHz is about 6.6 octaves, so −1 dB per octave lowers the top end by about 6.6 dB relative to 200 Hz. That's close to what most speakers do naturally in a room and what listeners prefer. Bright speakers get cut more in the treble to meet it; already dark speakers can't be lifted, because einmessen only cuts. Try −0.5 for a brighter sound or −1.5 for a warmer one. Change it in small steps; 0.5 dB per octave is clearly audible.

## term.bass-shelf — Bass shelf
- short: Bass shelf: extra target level in the bass, full below 40 Hz, none at 120 Hz; +5 dB.
- why: +5 dB is the middle of the preference range. More bass feeds room modes and can sound boomy.
- learn: The shelf adds bass to the target, so the correction cuts less in the bass than above it. The result: a fuller low end without boosting anything. +5 dB is the middle of what listeners prefer; at low listening volumes the ear loses bass sensitivity, so +6 to +8 dB can sound right there. In one test room +8 dB sounded boomy, because it fed more energy into a 45–50 Hz room mode; the same can happen in yours. The corners (40 and 120 Hz) set where the shelf starts and ends.

## term.target-level — Target level
- short: Target level: how high the target curve sits, shared by speakers that play together.
- why: Since einmessen only cuts, everything above the target is cut down to it. A low percentile flattens most of the response; one shared level makes sub and mains meet at the crossover.
- learn: The target shape says how the response should look; the level says where it sits. einmessen compares the measured response with the shape over each speaker's assessment band and picks a level that only 10 % of the points fall below. Everything above gets cut down onto the target, everything below stays as it is. So a low level means more of the response gets flattened, at the cost of a quieter result (made up later by the make-up gain). Narrow dips are excluded, otherwise one deep room null would pull the whole target down. All speakers that play together share the lowest of their levels, so the sub and the mains meet at the same level where they hand over.

## term.dips-excluded — Dips excluded
- short: Dips excluded: narrow dips don't count when einmessen sets the target level.
- why: Without it, a single room null could pull the whole target down by 3–4 dB.
- learn: The target level is set from a low percentile of the measured response. A deep, narrow dip, typically a room null in the bass, would land right in that percentile and drag the level down, so everything else would be cut more than needed. einmessen therefore compares each point with the median of its neighbours over one octave and ignores points more than 3 dB below it. The dips stay in the response (cut-only can't fill them anyway); they just don't decide the level. The design shows which ranges were excluded.

## term.assessment-band — Assessment band
- short: Assessment band: the range used to set a speaker's target level, from its crossover.
- why: Only where the speaker plays properly and the measurement is reliable. Example: sub 32–180 Hz, mains 250 Hz–10 kHz.
- learn: To set the level, einmessen looks only at the part of each speaker's response that really belongs to it. Near a crossover the speaker is already fading out, and at the extremes the measurement gets unreliable (room noise in the deep bass, mic direction above 10 kHz). So the band starts a little above the lower crossover or the speaker's own low-frequency limit, and ends a little below the upper crossover or at 10 kHz. You can override it, for example when a speaker has a known problem region you don't want to influence the level.

## term.correction-range — Correction range
- short: Correction range: the frequencies where the correction may act; held at its edges outside.
- why: Example: sub 30–250 Hz, mains 150 Hz–12 kHz. Above ~12 kHz the measurement depends on the mic angle; below its working range a speaker produces nothing worth correcting.
- learn: Correction only makes sense where the speaker produces sound and the measurement can be trusted. Below a speaker's working range there's nothing to fix (it doesn't play there); trying would only waste power. Above about 12 kHz a measurement mic's reading depends on its angle and the exact position by several dB, so correcting there would chase measurement artefacts. The range extends a little past each crossover, so the handover region is corrected too. Outside the range the correction isn't switched off but held at its edge value, so no artificial step appears.

## term.held — Held
- short: Held: outside its range the correction keeps its edge value instead of returning to 0 dB.
- why: Jumping back to 0 dB would create an artificial peak at the edge.
- learn: Suppose the correction cuts 4 dB at 12 kHz, where its range ends. If it went back to 0 dB just above, the filter would have a 4 dB step up there, which sounds like a treble peak. Holding the last value keeps the curve smooth. Because the held value is a cut (or 0), it never becomes a boost.

## term.cut-only — Cut only
- short: Cut only: the correction never boosts any frequency; it only turns things down.
- why: Boosts cost amplifier headroom and sub excursion, can't fill room nulls, and add ringing. A cut at a room mode also shortens its decay.
- learn: einmessen corrects only by turning things down. That's a deliberate choice: boosting a frequency needs more amplifier power and, in the bass, more cone movement, right where the speaker is often already near its limits. Boosting into a room null does almost nothing, because the cancelling sound gets louder too. And boosts add energy that keeps ringing. A cut at a room mode, by contrast, removes the excess and shortens its boom. The price: the whole result is quieter, which the make-up gain in your playback system restores. The rule is checked again after the filter is finished (windowing can add tiny ripples); if needed, all filters are lowered together slightly (cut-only trim).

## metric.max-cut — Max cut
- short: Max cut: the deepest attenuation of the correction, in dB, with its frequency.
- why: Deep cuts are usually room modes. Check that they aren't at a peak that only one position has.
- learn: Typical: 6–12 dB at one or two bass frequencies (room modes), a few dB elsewhere. Very deep cuts (15 dB or more) are worth a look: if the spread band is wide there, the peak may belong to one seat only, and the cut will make other seats thinner. A cut floor can limit it. Deep cuts in the treble usually mean a bright speaker or the mic pointing the wrong way for its calibration file.

## metric.max-gain — Max gain
- short: Max gain: the highest level of the finished filter at any frequency; must be ≤ 0 dB.
- why: Proves the cut-only rule survived windowing. Export is blocked above 0 dB.
- learn: After the filter is cut to its final length, einmessen checks its exact response at every frequency from 0 Hz to half the sample rate, including between the usual analysis points. A value like −0.15 dB means the filter attenuates everywhere. If windowing had pushed it above 0 dB anywhere, einmessen lowers all filters together just enough (cut-only trim) so this stays true.

## metric.cut-only-trim — Cut-only trim
- short: Cut-only trim: an equal small cut of all filters so none ends up above 0 dB anywhere.
- why: Keeps the balance between the speakers. 0.00 dB means none was needed, which is the normal case.
- learn: Cutting a filter to its final length (windowing) can add tiny ripples, a few hundredths of a dB, that may poke above 0 dB where the correction is near 0. Instead of clipping those spots, einmessen lowers all filters of the set by the same small amount, so the cut-only rule holds exactly and the speakers keep their level relation. Usually 0. A trim of more than 0.5 dB is unusual and worth a look; more than 3 dB means something is wrong with the design and blocks the export.

## ctl.cut-floor — Cut floor
- short: Cut floor: the deepest cut the correction may make, optional, for example −12 dB.
- why: Limits a cut that only one position needs, so other seats don't get thin there.
- learn: Without a floor, the correction cuts every peak all the way down to the target. That's right for a peak all positions share. For a peak that's strong at one seat and weaker elsewhere (a wide spread band), a full cut over-corrects the other seats. A floor limits the depth everywhere. Use it sparingly; most designs don't need it.

## term.min-phase — Minimum phase
- short: Minimum phase: a filter with the least possible delay for its response, no pre-ringing.
- why: Room modes and speaker roll-offs are minimum phase themselves, so a minimum-phase cut fixes their level and their timing together.
- learn: Every filter shapes both level and timing. For a given level curve there's exactly one version with the shortest possible delay; that's the minimum-phase one. It responds immediately, with no sound before the main impulse. Natural resonances, like a room mode or a speaker's low-frequency roll-off, behave the same way, which is why a minimum-phase cut at a mode removes not only the peak but also the ringing. einmessen's corrections are always minimum phase. The 'live' preset makes everything minimum phase, including the crossover, for the lowest latency (a few ms). The price: a minimum-phase crossover rotates the phase around the crossover frequency, which adds a few milliseconds of bass delay.

## term.linear-phase — Linear phase
- short: Linear phase: a filter that delays all frequencies equally; adds latency and pre-ringing.
- why: A linear-phase crossover hands over between speakers with no phase rotation at all, which keeps transients tight.
- learn: A linear-phase filter shifts every frequency by exactly the same time, so the waveform's shape is preserved, only later. To do that, the filter must start before its main impulse: some energy comes early (pre-ringing), and the whole output is delayed by that lead time (the pre-delay, which is the latency). einmessen uses linear phase for the crossover in the DJ presets: highs and lows then add up with no phase turn, and kick drums stay tight. The pre-ringing of a 200 Hz crossover lasts a few milliseconds and is well below audibility. For live use, where latency matters more, the 'live' preset uses minimum phase instead.

## term.zero-phase — Zero phase
- short: Zero phase: a filter part designed with no phase shift; the pre-delay makes it playable.
- why: The crossover and the sub high-pass are designed this way in the DJ presets; the pre-delay makes them playable.
- learn: A zero-phase filter would respond before the input arrives, which is impossible in real time. einmessen designs those parts that way (it's mathematically clean: they sum to exactly flat), and then delays the whole filter by its pre-delay. That turns zero phase into linear phase: every frequency delayed equally. As long as the pre-delay is long enough to hold the part before the main impulse, the result matches the design; if it's too short, the filter is cut off and einmessen warns 'filter truncated'.

## term.crossover — XO
- short: XO: crossover, the frequency where one driver hands over to the next.
- why: Linkwitz-Riley by default (LR4 = 24 dB/oct per side). Put it where the lower driver still plays cleanly.
- learn: XO = crossover: the frequency where one driver hands over to the next, e.g. sub to mains at 100 Hz, or woofer to tweeter at 1.6 kHz. Each side gets a filter (low-pass below, high-pass above); with Linkwitz-Riley filters (LR4 = 24 dB/oct) the two halves add up flat if both cross at the same frequency and are time-aligned. Too high and the lower driver plays where it's weak or beaming; too low and the upper driver strains. In einmessen a crossover (⇄) is shared by both drivers, so they can't disagree.

## term.sub-hp — Sub high-pass
- short: Sub high-pass: a filter just below the sub's lowest usable frequency, for example 22 Hz.
- why: Below that the measurement is only room noise, and that energy would only cost amplifier headroom and cone movement.
- learn: Every sub has a lowest frequency it can play; below it, its output falls off steeply. Sending it energy down there does nothing useful: you can't hear it, the measurement can't see it (only room noise), and the cone still has to move. The high-pass removes it. L-R8 means a Linkwitz-Riley filter of 8th order, 48 dB per octave: at 22 Hz −6 dB, at 15 Hz −27 dB. Place it slightly below the sub's own roll-off; einmessen suggests about 0.8 × the frequency where the sub has fallen by 6 dB. Too high a high-pass costs real bass; too low lets wasted energy through.

## term.sub-align — Sub delay & polarity
- short: Sub delay & polarity: the sub's delay and polarity, chosen by trying all options.
- why: Aligning at one position alone would put a cancellation exactly where another position's best setting is.
- learn: Sub and mains overlap around the crossover; there they must arrive in step to add up instead of cancelling. einmessen tries every delay from −10 to +20 ms in single-sample steps, and both polarities (normal and inverted), and keeps the combination with the least summation loss averaged over all positions and both mains. That compromise works across the listening area; one seat's optimum might cancel at another. The result is baked into the sub filter. Inverted polarity is common and not a fault: it often just compensates the phase of the crossover and the sub's roll-off. In the 'live' preset the range is ±8 ms, so the latency stays low.

## metric.summation-loss — Summation loss
- short: Summation loss: how much level mains and sub lose together versus a perfect in-phase sum.
- why: 0 dB would be perfect; about −0.5 dB is a good result. The delay/polarity scan minimises it.
- learn: If two speakers play the same frequency perfectly in step, their levels add up fully. Any timing or phase difference costs some of that. einmessen predicts the combined response of each main with the sub at every position and compares it with the ideal sum, across the crossover region (0.45 to 2 times the crossover frequency). Before alignment it's often −2 dB or worse; after, −0.5 dB is typical. The worst position is shown as well: −1 dB there is fine, much worse means one seat has a cancellation that no setting fixes.

## term.lf-phase — LF phase correction
- short: LF phase correction: a filter that removes the low-frequency delay of the sub's roll-off.
- why: Kick and bass sound noticeably tighter. It costs pre-ringing and latency (500 ms pre-delay), so it's only in the DJ preset.
- learn: A sub's steep low-end roll-off (often an amplifier's protection filter around 25–30 Hz) delays the lowest notes by tens of milliseconds: at 32 Hz around 70 ms. Kick drums then sound soft, because their deepest part arrives late. The phase correction is a filter that changes only timing, not level, and undoes that delay. Removing a delay means sending the bass earlier, which only works with a long pre-delay and some energy before the main impulse (pre-ringing). It's applied equally to all speakers so the alignment stays intact. einmessen only enables it when its model of the roll-off has been checked against the measurement; for unknown speakers it's off by default.

## term.rolloff-model — Roll-off model
- short: Roll-off model: a model of the sub's low-end roll-off that the phase correction undoes.
- why: Checked against the measured group delay before it's used. Taken from a clean seat if a room mode distorts this one.
- learn: The phase correction can only undo the roll-off's delay if it knows the roll-off's exact shape. einmessen builds that shape from the measured level below about 38 Hz and continues it downwards with a fixed slope (e.g. 40 dB per octave), where the measurement is only room noise. It then checks the model: the delay it predicts must match the delay actually measured, within 10 %. If a room mode at that seat bends the measurement, the check fails and the correction stays off; a model from another, cleaner seat can be used instead, because the roll-off belongs to the speaker, not the room.

## metric.pre-ringing — Pre-ringing
- short: Pre-ringing: filter energy that arrives before the filter's main moment, its time zero.
- why: The price of linear phase and LF phase correction; shown so you can choose a variant knowingly.
- learn: Most sounds start with an attack. A filter that sends energy before that moment can, in principle, smear the attack or be heard as a faint pre-echo. In practice it depends on level and frequency: crossover pre-ringing at 200 Hz lasts a few ms at very low level and is inaudible; the LF phase correction spreads deep bass up to 150 ms ahead, but at −15 to −20 dB below the bass energy and below 40 Hz, where the ear is very insensitive to timing. In listening tests on a test system the DJ variant sounded clearly tighter, with no audible pre-echo. The 'live' variant has none at all. Below 2 ms shows as 'none', the metric's resolution.

## metric.pre-energy-5 — Pre-energy (−5 ms)
- short: Pre-energy (−5 ms): the share of energy arriving more than 5 ms early, in dB.
- why: Mostly from a linear-phase crossover. Below −40 dB is negligible.
- learn: Counts everything the filter sends more than 5 ms before its main moment. A linear-phase crossover typically leaves a little energy just before the impulse, at very low level; a minimum-phase filter has none (shown as 'none'). If this value is high (above −20 dB) on a mains filter, check the variant: maybe phase correction or a very low crossover is involved.

## metric.pre-energy-30 — Pre-energy (−30 ms)
- short: Pre-energy (−30 ms): the share of energy arriving more than 30 ms early, in dB.
- why: Mostly from the LF phase correction. On the DJ sub filter about −13 dB; on the other variants practically none.
- learn: 30 ms is about the limit where an early sound could start to be heard as separate. Energy that early only comes from the low-frequency phase correction, which moves deep bass forward. On a typical DJ sub filter it's about −13 dB of the filter's energy, all below about 40 Hz. If you can hear something odd before kick drums, compare with the DJ low-latency variant, which has essentially none.

## metric.pre-peak — Pre-peak
- short: Pre-peak: the loudest point of the filter earlier than 5 ms before its main moment.
- why: One loud pre-echo is more audible than the same energy spread out.
- learn: The pre-energy figures sum everything early; this one finds the single strongest early moment. A smooth, low pre-ringing reads −30 dB or lower; a value closer to 0 dB would be a distinct echo before the beat, which shouldn't happen with einmessen's designs. Very short filters can't show values below about −51 dB here (the metric's floor).

## metric.pre-onset — Pre-ringing onset
- short: Pre-ringing onset: how long before its main moment the filter starts to sound, in ms.
- why: How far ahead of the beat the filter reaches. Under 2 ms shows as 'none (< 2 ms)', the metric's resolution.
- learn: Reads like a stopwatch: −158 ms on a DJ sub filter means its deepest bass starts about 0.16 s before the main impulse, at a level 40 dB below its peak. Linear-phase crossovers for mains typically show 'none' or a few milliseconds; minimum-phase filters always show none.

## term.pre-delay — Pre-delay
- short: Pre-delay: the time from the filter's start to its main moment; equals its latency.
- why: It equals the latency the filter adds. Too short and the filter is cut off and deviates from the design.
- learn: Filters with linear-phase parts or phase correction need to start sounding before their main impulse. The pre-delay is how much time they get for that: 500 ms in the DJ preset (needed for the deep-bass phase correction), 50 ms in DJ low latency, 2 ms in live. Everything that passes through the filter is delayed by this amount, which is fine for DJ playback but not for a singer hearing the PA. If you shorten it below what the design needs, the beginning of the filter is cut away and einmessen warns 'filter truncated'.

## metric.latency — Latency
- short: Latency: how much later sound comes out because of this filter, in milliseconds.
- why: Per filter. Live use needs ≤ 10 ms (a singer hears the PA); DJ playback can take 500 ms if everything is delayed together.
- learn: The latency is the filter's own delay. A singer or musician hearing the PA through these filters starts to notice delays above roughly 10–20 ms as a slap-back, so the live preset stays under 10 ms. For playback from a DJ setup or a player, a delay of half a second doesn't matter, as long as everything (video, other speakers) is delayed by the same amount. Your playback system's own latency (buffers, interface) comes on top; einmessen doesn't know it. Filters of one set can differ slightly, because the alignment delay sits in some of them.

## warn.fir-truncation — Filter truncated
- short: Filter truncated: the finished filter deviates from the ideal one; it was cut too short.
- why: Usually the pre-delay is too short for the phase correction: increase the latency or disable the phase correction.
- learn: Every filter is designed ideally and then cut to its final length. If the ideal filter has important energy beyond the cut, typically the deep-bass phase correction with a short pre-delay, the result no longer matches the design: small level errors and phase errors appear in the bass. Up to 0.3 dB and 2° that's harmless; beyond, einmessen warns. Example: the DJ sub filter with 300 ms instead of 500 ms pre-delay deviates by about 0.4 dB at 28–31 Hz.

## term.taps — Taps
- short: Taps: the filter's length in samples; 57 600 taps are 1.2 s at 48 kHz.
- why: Long is fine: the computer's processing power isn't the limit, latency is, and only the pre-delay part adds latency.
- learn: An FIR filter (finite impulse response: the kind of filter a convolver plays) is a list of numbers, the taps, that the audio is multiplied with. More taps means the filter can shape lower frequencies precisely: correcting a room mode at 40 Hz cleanly needs a filter several tenths of a second long. The DJ filters are 1.2 s long (57 600 taps at 48 kHz, 115 200 at 96 kHz), which any modern computer convolves easily. Length and latency aren't the same: only the part before the main moment (the pre-delay) delays the sound. einmessen allows at most 2 s.

## term.windowing — Windowing
- short: Windowing: cutting the ideal filter to its final length, with soft fades at both ends.
- why: Hard cuts would create ripple; even soft ones change the response slightly, which is why max gain is checked afterwards.
- learn: The ideal filter is in principle endless. einmessen keeps the important part (from the pre-delay before the main moment to 0.7 s after it) and fades the ends out smoothly over 50–100 ms instead of chopping them. Done right, the finished filter matches the design within a few hundredths of a dB. The finished filter is then checked again: maximum gain ≤ 0 dB (cut only) and the deviation from the ideal (filter truncated warning).

## term.prediction — Prediction
- short: Prediction: each position's measurement combined with the designed filters and summed.
- why: Shows what the filters will do before you load them, and is what Verify compares against later.
- learn: Because einmessen has measured each speaker at each position, it can calculate exactly what the room will sound like with the filters: it applies each filter to its speaker's measurement and adds the speakers that play the same signal (for example L and the sub). The result per position and the average over positions are shown against the target. It's a calculation, not a new measurement, so it assumes the room and the mic positions stay as they were; to check reality, use Verify mode.

## metric.fit — Fit
- short: Fit: how closely the predicted average follows the target, as a spread in dB.
- why: ±1.5 dB is a good result; ±3 dB or more means something the correction can't reach (nulls, a band outside the range).
- learn: The fit summarises how well the design reaches its goal across the listening area. Cut-only can't fill dips, so these are left out of the figure; what remains is how evenly the rest meets the target. Typical good results: ±1–1.5 dB from about 35 Hz to 12 kHz. A poor fit in one region usually has a clear cause visible in the plot: a dip at all positions (a cancellation the room creates), or a range outside the correction range.

## metric.gd-low — Low-end group delay
- short: Low-end group delay: how late the sub's lowest octave arrives after correction, in ms.
- why: Shows the effect of the LF phase correction; e.g. 33–55 ms without it and −3…+8 ms with it in a test system.
- learn: Group delay says how late each frequency arrives. In the deepest octave a sub's roll-off typically makes the bass tens of milliseconds late, which makes kick drums sound soft. This figure shows the range over that octave after the filters. Close to 0 is tight; large values mean the low bass lags behind. The DJ preset's phase correction brings it near zero; the other presets leave it as the speaker is.

## metric.makeup — Make-up gain
- short: Make-up gain: the gain that restores the loudness the cut-only filters take away.
- why: It's a positive gain, so it's NOT in the filter files: your playback system adds it. Raise it carefully.
- learn: Because einmessen only cuts, the corrected system plays quieter. The make-up gain says by how much, in the midrange where loudness is judged: often 5–8 dB (7.5 dB in a test system, the same gain its operator had set by ear). It isn't built into the filters (that would break cut-only), so set it in the playback system after loading the filters: as a fader, an output gain, or the plugin's output. Always relative to the gain the system had during measurement. If the filters are ever bypassed, that attenuation disappears and the system plays that much louder: keep that in mind.

## term.variant — Variant
- short: Variant: one complete filter set for one use: DJ, DJ low latency or Live.
- why: Different uses need different trade-offs between timing, pre-ringing and latency.
- learn: All variants correct the same room in the same way; they differ in how they handle time. DJ: linear-phase crossover plus deep-bass phase correction; the tightest kick and bass, but 500 ms of latency and some deep-bass pre-ringing. DJ low latency: linear-phase crossover only; 50 ms latency, almost no pre-ringing. Live: everything minimum phase, under 10 ms, no pre-ringing at all; for a singer or musician hearing the PA, at the cost of a few milliseconds more bass delay. Pick by use, and switch variants for different events.

## term.stale — Out of date
- short: Out of date: the inputs changed since this result was computed; recompute before export.
- why: The shown result no longer matches the current settings. Recompute before exporting.
- learn: A design is calculated from a fixed set of measurements and parameters. If you re-measure a position, include or exclude one, change a parameter or load another calibration file, the existing result describes the old situation. einmessen marks it out of date instead of silently mixing old and new. Recompute, then compare with the previous variant if you want to see what changed.

## ctl.y-window — Y range
- short: Y range: fits the value axis to the curves, or shows a fixed 20, 30 or 50 dB window.
- why: A fixed window keeps the scale the same when you switch variants or speakers, so differences look the same size.
- learn: Fit chooses the range so all visible curves fill the plot, which is good for detail but changes the scale whenever the curves change. A fixed window makes comparisons honest: 3 dB always looks the same. 30 dB suits most correction views; 50 dB is useful with deep room dips.

## ctl.manual-alignment — Manual alignment
- short: Manual alignment: you set a driver's delay and polarity; the design skips its scan.
- why: Needed when the usable band around the crossover is too narrow to scan, e.g. with a high tweeter protection limit.
- learn: Normally einmessen finds each driver's best delay and polarity by trying every option across the crossover band. If that band is mostly hidden (a tweeter protection high-pass set well above half the crossover), there isn't enough data to scan, and the design stops with an error rather than guess. Enter the delay (in samples) and polarity from the speaker's documentation or from a separate measurement; the design then uses your values and shows a warning that they weren't measured.

## ctl.variant-template — Template
- short: Template: the starting point for a new variant: DJ, DJ low latency or Live.
- why: Each template sets the timing trade-off: DJ tightest bass (500 ms), DJ low latency (50 ms), Live under 10 ms.
- learn: A template is a set of example parameters for one use. DJ: linear-phase crossover and deep-bass phase correction, the tightest kick, 500 ms latency. DJ low latency: linear-phase crossover only, 50 ms. Live: everything minimum phase, under 10 ms, for musicians hearing the PA. All use the same correction of the room; you can change any parameter afterwards.

## ctl.variant-new — New variant
- short: New variant: adds a variant from the chosen template and computes it right away.
- why: Variants are cheap: make several and compare them before exporting one.
- learn: Each variant is a complete filter set. Computing one takes a few seconds once the browser's Python engine is loaded. Compare variants side by side (prediction, pre-ringing, latency) and export the one that fits the event.

## ctl.variant-duplicate — Duplicate
- short: Duplicate: copies the selected variant with all its parameter changes.
- why: Change one thing in the copy and compare, without losing the original.
- learn: The easiest way to try a change: duplicate the variant, adjust one parameter in the copy (for example the bass shelf or the crossover phase), and compare the two predictions side by side, including pre-ringing and latency. Name the copy so you know later what you changed. The original stays exactly as it was.

## ctl.variant-delete — Delete variant
- short: Delete variant: removes this variant and its filters from the session.
- why: Exported files you already saved stay where you saved them.
- learn: Deleting removes the variant's parameters and its computed filters from this session. Undo is offered right after. It doesn't touch any filter files you already exported, so a system playing those files is unaffected. Delete variants you no longer need to keep the comparison view readable.

## ctl.design-warning — Design warning
- short: Design warning: a message from the design about this variant, with its fixed code.
- why: The value line names the code; the text says what it means and whether to act.
- learn: The design reports things worth knowing: a truncated filter, a level outlier, too few positions, unverified takes used, a crossover mismatch, and so on. Warnings don't block the export, except a few safety-relevant errors (like a cut-only failure). Read them before exporting.

## ctl.show-before — Measured before
- short: Measured before: also draws the measured averages before correction in the prediction.
- why: Shows what the correction changes; this curve is the measurement as the design uses it (IR window).
- learn: Side by side with the prediction, the 'before' curve shows how much each range is cut. It's the measurement after the design's impulse-response window (up to 0.5 s after the arrival), so in the bass of a reverberant room it can be a little lower than the full-period curve in Analyze; that's expected.

## ctl.latency-budget — Latency budget
- short: Latency budget: the largest latency any filter of this variant may have; warns above it.
- why: Live use: about 10 ms (musicians hear the PA). DJ playback can take 500 ms if everything is delayed together.
- learn: Set it to what your use can tolerate. The variant card then warns if a filter's latency (pre-delay plus its alignment share) goes above it, for example when a sub needs a large delay to align. The budget doesn't change the design; it only flags filters that are too slow for the purpose.

## ctl.allow-uncalibrated — Design without calibration
- short: Design without calibration: lets this variant use measurements without a mic cal file.
- why: The mic's own response then ends up in the correction: the bass is fine, the treble may be a few dB off.
- learn: Without a calibration file einmessen can't tell the mic's own coloration from the room's, so the correction would also 'correct' the mic, typically by a few dB above 5 kHz. For bass work that hardly matters. The export records that the design is uncalibrated. Load the mic's cal file for a proper result.

## ctl.reset-default — Modified from default
- short: Modified from default: this value differs from the template's; click to reset it.
- why: Shows at a glance what you changed in this variant.
- learn: Every parameter of a variant starts at its template's value. Values you changed are marked, so you can see at a glance what makes this variant different from the template, and undo a single change with one click without resetting the whole variant. The mark disappears when the value matches the template again.


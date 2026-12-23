# Tooltip drafts (AE): controls of Measure, Design and Live analysis

Input for the UX specialist (D-054 batch 2), same format and rules as the other files. **[fix]** notes are for you.

```json
{
 "ctl.measure-mode": {
  "short": "Measure mode: Measure for the design, Live for quick feedback, Verify to check filters.",
  "why": "Only Measure makes takes for the design; Live never stores anything; Verify takes are never design inputs.",
  "learn": "Measure runs the full multi-noise measurement at the selected position and stores the result as a take: that's what the design uses. Live shows a continuously updated response of one speaker or input, for trying things out (moving the mic, changing a setting); nothing is stored. Verify measures through your playback system with the designed filters loaded and compares the result with the prediction, to check that the filters work as intended. Verify takes are kept separate and never feed a design.",
  "related": [
   "term.multi-noise",
   "term.live-tf",
   "term.verify"
  ]
 },
 "ctl.verify-filters-loaded": {
  "short": "Filters loaded: tick once this variant's exported filters run in your playback system.",
  "why": "Verify measures through your system; without the filters loaded the comparison means nothing, and a tweeter could get full-band noise.",
  "learn": "Verify plays test noise into your playback system's inputs and relies on that system to apply the filters you exported, including its crossovers, which protect the tweeters. einmessen can't see inside your system, so it asks you to confirm. It also checks at a quiet level first (−50 dBFS): if the response doesn't match what the filters should produce, it stops and asks you to confirm again. Untick it whenever you change or bypass the filters.",
  "related": [
   "term.verify",
   "term.prediction"
  ]
 },
 "ctl.verify-feed": {
  "short": "Feed map: which output of this device feeds each input of your playback system (L, R, …).",
  "why": "In Verify the test noise goes to the system's inputs, not to the individual drivers; the system's filters split it.",
  "learn": "For a normal measurement einmessen drives each speaker directly. For Verify it plays the role of your music source instead: it sends test noise into the inputs of your playback system (for example a DAW or a speaker processor), which then applies the filters and routes to the speakers. The feed map says which output reaches which input. An output that's also a tweeter's direct output can't be used as a feed, because it would get full-band noise.",
  "related": [
   "term.verify",
   "ctl.verify-filters-loaded"
  ]
 },
 "ctl.verify-together": {
  "short": "Inputs together: plays all inputs in one Verify run instead of one input at a time.",
  "why": "Off by default: at one point, L and R together show comb filtering that isn't a filter error.",
  "learn": "When two speakers play the same noise, their sound reaches the mic at slightly different times, and at one position that creates a comb of narrow peaks and dips in the treble. That's real but position-specific, and it would make the comparison with the prediction look worse than the filters are. So Verify measures each input on its own by default. Turn it on to check how the whole system sums at that seat.",
  "related": [
   "term.verify",
   "term.null"
  ]
 },
 "ctl.verify-start": {
  "short": "Verify: measures through your playback system and compares it with the prediction.",
  "why": "A good result follows the prediction within about ±1.5 dB per third-octave. Verify takes are never used for the design.",
  "learn": "Verify checks the finished filters in real life. With the filters loaded in your playback system, einmessen measures at a position you already measured for the design and compares the result with what the design predicted there, band by band. It also checks the timing between sub and mains (within ±0.25 ms) and the polarity. Deviations below about 300 Hz are normal if the mic isn't exactly at the measured spot. Verify only runs with someone present (it's refused in automated runs).",
  "related": [
   "term.verify",
   "term.prediction",
   "ctl.verify-filters-loaded"
  ]
 },
 "ctl.room-noise": {
  "short": "Record room noise: records the mic for 10 s with all outputs silent; nothing plays.",
  "why": "Gives the baseline the measurement must stand clearly above. Repeat it after 30 min or if the room gets louder.",
  "learn": "Records 10 seconds of what the mic hears with everything silent: air conditioning, traffic, fans. einmessen stores it per third-octave band and as an A-weighted level, and uses it to show how far the test signal stands above the noise and to hide bands that are too close to it in the mic − programme view. Make the room as quiet as it will be during measuring (music off, nobody talking). It refuses to record while anything plays. **[fix: the current text says 5 s; it's 10 s]**",
  "related": [
   "term.room-noise",
   "term.snr"
  ]
 },
 "ctl.position": {
  "short": "Position: one mic position in the listening area; click to select it for the next run.",
  "why": "Right-click or ⋯ for options. Its marks show the role (★ MLP, ◎ cluster) and the grade of its take.",
  "learn": "Each position is one place where you put the mic. Select it before starting a run; the take then belongs to it. Positions are usually measured in the pattern's order: the main listening position first, then the cluster around the head, then the wider points. A position can be renamed, tagged as cluster, excluded from the average, or deleted via its menu. Measure all positions with the mic at ear height and pointing the same way.",
  "related": [
   "term.mlp",
   "term.cluster",
   "ctl.pattern"
  ]
 },
 "ctl.pos-menu": {
  "short": "Position options: rename, set as MLP, cluster tag, exclude from average, or delete.",
  "why": "Changes how a position is used; excluded positions keep their take but don't count in the design.",
  "learn": "Rename to note where the position really is (useful when you measure again later). Set as MLP to mark the main listening position. The cluster tag puts it into the bass average around the head. Exclude keeps the take but leaves it out of averages and designs, for example when you suspect someone stood next to the mic. Delete removes the position from the session.",
  "related": [
   "term.mlp",
   "term.cluster",
   "ctl.pos-exclude"
  ]
 },
 "ctl.pos-rename": {
  "short": "Rename position: its label and a placement note, e.g. \"10 cm left of head, ear height\".",
  "why": "A clear note lets you put the mic back on the same spot for a re-measurement or a Verify run.",
  "learn": "Positions matter again later: a re-measurement or a Verify run is only comparable if the mic is back on the same spot, within a few centimetres. Write down where it was relative to something fixed (the head position, a chair, a mark on the floor), its height and which way it pointed.",
  "related": [
   "ctl.position",
   "term.verify"
  ]
 },
 "ctl.pos-exclude": {
  "short": "Exclude from average: keeps this take but leaves it out of the average and design.",
  "why": "For a take you don't trust, such as someone near the mic, without deleting it.",
  "learn": "Excluding is reversible: the take stays in the session and can be shown in Analyze, but the spatial average and every design ignore it. Use it when one position looks odd (a much louder or quieter result, a strange dip) and you want to see whether the design changes without it. If you're sure it was a mistake, measure that position again instead.",
  "related": [
   "term.spatial-average",
   "ctl.pos-menu"
  ]
 },
 "ctl.pos-delete": {
  "short": "Delete position: removes this position and its take from the session for good.",
  "why": "Undo is offered right after. To keep the take but not use it, exclude it instead.",
  "learn": "Deleting removes the position from the list and its measurement from every average and design. Designs computed with it become out of date. Use it for positions you set up by mistake; for a position you want to keep but not use, exclude it.",
  "related": [
   "ctl.pos-exclude"
  ]
 },
 "ctl.add-position": {
  "short": "Add position: adds a custom position at the end of the list, outside the pattern.",
  "why": "For extra seats you want included, e.g. a second listening spot or an engineer position.",
  "learn": "The pattern covers a typical listening area: the head, a cluster around it, and wider points 40–50 cm away. Add positions for places that also matter, such as a second seat or a mixing position. Every added position counts in the spatial average with the same weight, so add only places where people really listen.",
  "related": [
   "ctl.pattern",
   "term.spatial-average"
  ]
 },
 "ctl.pattern": {
  "short": "Position pattern: the MLP, a 4-point cluster at ±10 cm and two wide points, at ear height.",
  "why": "The cluster pins down the bass where your head is; the wide points give the broad average for the area.",
  "learn": "A good room correction needs several positions: one point alone is dominated by interference that only exists there. The default pattern has 7 points. First the main listening position (MLP, ★). Then 4 points 10 cm left, right, in front and behind it (the cluster, ◎), which describe the bass at the head. Then 2 points 40–50 cm away, which describe the wider area. All at ear height, mic pointing the same way. 5–7 positions are recommended; fewer than 3 give a warning.",
  "related": [
   "term.mlp",
   "term.cluster",
   "term.spatial-average",
   "warn.few-positions"
  ]
 },
 "ctl.measure-start": {
  "short": "Start measurement: plays the multi-noise on all mapped speakers and records the mic.",
  "why": "The only way a measurement starts; no keyboard shortcut does. It ramps up slowly first unless the level is confirmed.",
  "learn": "Starts a run at the selected position: about 33 s of test noise on all speakers (3 blocks), preceded by a quiet ramp-up and a short silent moment that records the room noise. During the run, the run monitor shows the mic and each speaker's interim result. Keep the room quiet and stay away from the mic (use the start delay). At the end, einmessen analyses the recording and grades the take; you then keep it or redo it.",
  "related": [
   "term.multi-noise",
   "term.run-monitor",
   "ctl.start-delay",
   "ctl.blocks"
  ]
 },
 "ctl.blocks": {
  "short": "Blocks: how many complete sign patterns a run measures (1–10); default 3, about 33 s.",
  "why": "More blocks give more SNR (about 3 dB per doubling) and a longer run. With 1 block the take is 'unverified'.",
  "learn": "Each block is about 11 s and gives a complete result for every speaker. More blocks average the room noise down and make the quality figures more reliable. 3 is the default; use 5 in a noisy room or when the sub's bass is hard to get above the noise. With a single block there's no second one to compare, so einmessen can't check for clock slips and marks the take unverified.",
  "related": [
   "term.block",
   "term.snr",
   "term.unverified-take"
  ]
 },
 "ctl.keep": {
  "short": "Keep: saves this run as the position's take, replacing the earlier one.",
  "why": "Unverified or poor takes are never kept automatically; you decide.",
  "learn": "After a run einmessen shows its grade. Good runs are kept automatically after 3 seconds unless you choose otherwise; usable, poor or unverified runs wait for your decision. Keeping replaces the position's previous take (whose raw recording is dropped unless pinned). If a run looks worse than the previous one, redo instead.",
  "related": [
   "ctl.redo",
   "term.unverified-take",
   "term.pin-take"
  ]
 },
 "ctl.redo": {
  "short": "Redo: discards this run and selects the same position again; starts nothing by itself.",
  "why": "Use it after a disturbance, a poor grade, or an unverified result.",
  "learn": "The run is thrown away and the same position is selected, ready for a new start. Check first what went wrong: a noise during the run, someone near the mic, a clipped input, a level that's too low. The grade and its notes usually say which.",
  "related": [
   "ctl.keep",
   "ctl.discard"
  ]
 },
 "ctl.discard": {
  "short": "Discard: throws this run away without saving anything; the previous take stays.",
  "why": "For a run you know is wrong, e.g. the mic was in the wrong place.",
  "learn": "Nothing from this run is stored, and the position keeps whatever take it had before. Unlike Redo, it doesn't select the position again, so you can move on to another position or change something first. Use it when you know the run is wrong regardless of its grade, for example because the mic was in the wrong place or a speaker was switched off.",
  "related": [
   "ctl.redo",
   "ctl.keep"
  ]
 },
 "ctl.measure-warning": {
  "short": "Engine message: a message from the measurement engine about this run, with its code.",
  "why": "The value line has the code and details; the text says what it means and what to do.",
  "learn": "The measurement engine reports anything unusual it noticed: low signal-to-noise, a possible clock slip, a decay longer than the measuring window, an ambiguous arrival, and so on. Each message has a fixed code, so it can be looked up and reported. Most are notes, not errors; the grade says whether the take is usable.",
  "related": [
   "term.snr",
   "term.clock-discontinuity"
  ]
 },
 "ctl.y-window": {
  "short": "Y range: fits the value axis to the curves, or shows a fixed 20, 30 or 50 dB window.",
  "why": "A fixed window keeps the scale the same when you switch variants or speakers, so differences look the same size.",
  "learn": "Fit chooses the range so all visible curves fill the plot, which is good for detail but changes the scale whenever the curves change. A fixed window makes comparisons honest: 3 dB always looks the same. 30 dB suits most correction views; 50 dB is useful with deep room dips.",
  "related": [
   "ctl.plot"
  ]
 },
 "ctl.manual-alignment": {
  "short": "Manual alignment: you set a driver's delay and polarity; the design skips its scan.",
  "why": "Needed when the usable band around the crossover is too narrow to scan, e.g. with a high tweeter protection limit.",
  "learn": "Normally einmessen finds each driver's best delay and polarity by trying every option across the crossover band. If that band is mostly hidden (a tweeter protection high-pass set well above half the crossover), there isn't enough data to scan, and the design stops with an error rather than guess. Enter the delay (in samples) and polarity from the speaker's documentation or from a separate measurement; the design then uses your values and shows a warning that they weren't measured.",
  "related": [
   "term.sub-align",
   "term.crossover"
  ]
 },
 "ctl.variant-template": {
  "short": "Template: the starting point for a new variant: DJ, DJ low latency or Live.",
  "why": "Each template sets the timing trade-off: DJ tightest bass (500 ms), DJ low latency (50 ms), Live under 10 ms.",
  "learn": "A template is a set of example parameters for one use. DJ: linear-phase crossover and deep-bass phase correction, the tightest kick, 500 ms latency. DJ low latency: linear-phase crossover only, 50 ms. Live: everything minimum phase, under 10 ms, for musicians hearing the PA. All use the same correction of the room; you can change any parameter afterwards.",
  "related": [
   "term.variant",
   "metric.latency"
  ]
 },
 "ctl.variant-new": {
  "short": "New variant: adds a variant from the chosen template and computes it right away.",
  "why": "Variants are cheap: make several and compare them before exporting one.",
  "learn": "Each variant is a complete filter set. Computing one takes a few seconds once the browser's Python engine is loaded. Compare variants side by side (prediction, pre-ringing, latency) and export the one that fits the event.",
  "related": [
   "term.variant",
   "ctl.variant-template"
  ]
 },
 "ctl.variant-duplicate": {
  "short": "Duplicate: copies the selected variant with all its parameter changes.",
  "why": "Change one thing in the copy and compare, without losing the original.",
  "learn": "The easiest way to try a change: duplicate the variant, adjust one parameter in the copy (for example the bass shelf or the crossover phase), and compare the two predictions side by side, including pre-ringing and latency. Name the copy so you know later what you changed. The original stays exactly as it was.",
  "related": [
   "term.variant"
  ]
 },
 "ctl.variant-delete": {
  "short": "Delete variant: removes this variant and its filters from the session.",
  "why": "Exported files you already saved stay where you saved them.",
  "learn": "Deleting removes the variant's parameters and its computed filters from this session. Undo is offered right after. It doesn't touch any filter files you already exported, so a system playing those files is unaffected. Delete variants you no longer need to keep the comparison view readable.",
  "related": [
   "term.variant"
  ]
 },
 "ctl.design-warning": {
  "short": "Design warning: a message from the design about this variant, with its fixed code.",
  "why": "The value line names the code; the text says what it means and whether to act.",
  "learn": "The design reports things worth knowing: a truncated filter, a level outlier, too few positions, unverified takes used, a crossover mismatch, and so on. Warnings don't block the export, except a few safety-relevant errors (like a cut-only failure). Read them before exporting.",
  "related": [
   "warn.fir-truncation",
   "warn.few-positions"
  ]
 },
 "ctl.show-before": {
  "short": "Measured before: also draws the measured averages before correction in the prediction.",
  "why": "Shows what the correction changes; this curve is the measurement as the design uses it (IR window).",
  "learn": "Side by side with the prediction, the 'before' curve shows how much each range is cut. It's the measurement after the design's impulse-response window (up to 0.5 s after the arrival), so in the bass of a reverberant room it can be a little lower than the full-period curve in Analyze; that's expected.",
  "related": [
   "term.prediction",
   "metric.measured-design-window"
  ]
 },
 "ctl.latency-budget": {
  "short": "Latency budget: the largest latency any filter of this variant may have; warns above it.",
  "why": "Live use: about 10 ms (musicians hear the PA). DJ playback can take 500 ms if everything is delayed together.",
  "learn": "Set it to what your use can tolerate. The variant card then warns if a filter's latency (pre-delay plus its alignment share) goes above it, for example when a sub needs a large delay to align. The budget doesn't change the design; it only flags filters that are too slow for the purpose.",
  "related": [
   "metric.latency",
   "term.pre-delay"
  ]
 },
 "ctl.allow-uncalibrated": {
  "short": "Design without calibration: lets this variant use measurements without a mic cal file.",
  "why": "The mic's own response then ends up in the correction: the bass is fine, the treble may be a few dB off.",
  "learn": "Without a calibration file einmessen can't tell the mic's own coloration from the room's, so the correction would also 'correct' the mic, typically by a few dB above 5 kHz. For bass work that hardly matters. The export records that the design is uncalibrated. Load the mic's cal file for a proper result.",
  "related": [
   "term.cal-file",
   "term.uncalibrated"
  ]
 },
 "ctl.reset-default": {
  "short": "Modified from default: this value differs from the template's; click to reset it.",
  "why": "Shows at a glance what you changed in this variant.",
  "learn": "Every parameter of a variant starts at its template's value. Values you changed are marked, so you can see at a glance what makes this variant different from the template, and undo a single change with one click without resetting the whole variant. The mark disappears when the value matches the template again.",
  "related": [
   "ctl.variant-template"
  ]
 },
 "ctl.spl-reset": {
  "short": "Reset Leq and peak: starts the equivalent level and the peak over from now; undo for 10 s.",
  "why": "Use it at the start of a set or a test, so the averages describe only that time.",
  "learn": "Leq and LCpeak accumulate since their last reset: Leq is the energy average, LCpeak the highest C-weighted peak. Reset them when something new starts (a soundcheck, a set), so the numbers describe that period. The rolling windows (e.g. LAeq over 30 min) aren't affected.",
  "related": [
   "term.leq",
   "term.lcpeak"
  ]
 },
 "ctl.spl-slot": {
  "short": "Big figure: click to cycle the big number: LAS (slow), LAeq since reset, or LCpeak.",
  "why": "LAS is the level now, LAeq the average that limits are written in, LCpeak the loudest short peak.",
  "learn": "LAS = sound Level, A-weighted, Slow: how loud it is right now, as the ear judges it. LAeq = the A-weighted average since reset, which noise limits use. LCpeak = the highest C-weighted peak, which hearing-safety limits cap. Pick the one you need to watch from a distance.",
  "related": [
   "term.weighting",
   "term.time-weighting",
   "term.leq",
   "term.lcpeak"
  ]
 },
 "ctl.spl-unit": {
  "short": "Unit: the figure's weighting, time constant and reference; dBFS until SPL is verified.",
  "why": "≈ dB SPL needs a cal file with a sensitivity value; until verified it's approximate (about ±3 dB).",
  "learn": "The unit tells you how to read the number: the weighting letter (A, C, Z), the time constant (Slow, Fast, or an average), and the reference: dBFS (relative to the digital maximum) or ≈ dB SPL (sound pressure, estimated from the cal file's sensitivity). Without a cal file, or with an unknown mic gain, only dBFS is shown.",
  "related": [
   "term.weighting",
   "term.db-spl",
   "term.spl-estimate"
  ]
 }
}
```

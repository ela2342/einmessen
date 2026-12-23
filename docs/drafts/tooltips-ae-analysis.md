# Tooltip drafts (AE): group "Analysis"

Input for the UX specialist (D-054 batch 2). Entries already at depth (term.tf, term.group-delay, term.ir, term.etc, term.snr, term.q10, term.mlp)
are checked and left as they are; only term.coherence gets a factual fix. `learn` ≤ 900 characters; **[fix]** notes are for you, not for the text.

```json
{
"term.coherence": {
  "short": "γ² (gamma squared, coherence): per measuring block (~11 s), from 0 to 1, how much of the measured response is signal rather than noise.",
  "why": "Closer to 1 is better: ≥ 0.9 solid, 0.5–0.9 weak, < 0.5 unreliable. For the design, SNR is what counts.",
  "learn": "Coherence is the familiar quality reading from tools like Smaart: 1 means the mic hears only the test signal, 0.5 means signal and noise are equally strong, 0 means only noise. einmessen computes it from the SNR of one 11 s block: γ² = SNR/(1 + SNR). With a repeating test noise that's exactly the same as the classic cross-spectrum coherence, just per block. It drops in the deep bass when the room is noisy, in deep dips of the response, and at high frequencies when air movement or a person makes the response change. The live TF's γ² uses 1.4 s frames, so it reads lower for the same room. **[fix: the current text says \"not a cross-spectrum coherence\"; for this periodic stimulus it is mathematically identical, only the frame length differs]**",
  "related": ["term.snr", "term.live-coherence", "ctl.fade-coherence"]
},
"term.magnitude": {
  "short": "Magnitude: how loud each frequency comes out compared with what went in, in dB (the level part of the transfer function).",
  "why": "Peaks are frequencies the speaker and room make too loud (often room modes), dips are frequencies that cancel out. The design cuts the peaks.",
  "learn": "The magnitude curve is what most people mean by 'frequency response'. 0 dB on this scale isn't 'correct': the absolute level depends on the amplifier gain, so what matters is the shape. Read it for broad trends (a falling treble, a bass hump) and narrow features. In the bass, narrow peaks 5–15 dB high are usually room modes, and narrow deep dips are cancellations at that spot (nulls). Above a few hundred hertz a single position shows lots of fine ripple from reflections that changes a lot when you move the mic, which is why einmessen averages several positions and smooths the curve. Compare speakers with Normalise, so the shapes line up.",
  "related": ["term.room-mode", "term.null", "term.smoothing", "term.normalise"]
},
"term.phase": {
  "short": "Phase: how far each frequency is shifted in time, as an angle from −180° to +180°, with the arrival delay removed.",
  "why": "Shows how crossover partners line up: two speakers sum fully where their phases match, and cancel where they're 180° apart.",
  "learn": "Phase is the timing of each frequency, expressed as part of its cycle (360° = one full cycle). A pure delay makes the phase fall steadily with frequency, so einmessen subtracts the speaker's arrival delay first, otherwise the curve would spin wildly. What's left shows the speaker's own behaviour: filters and the speaker's roll-off turn the phase, and reflections make it ragged. The display wraps at ±180°, so a steady slope looks like a sawtooth; the jumps aren't real. Most useful around a crossover: where sub and main have similar phase, they add up; where they differ by 180°, they cancel. Above about 1 kHz the phase changes with tiny mic movements and isn't worth reading in detail. Hidden where the SNR is too low.",
  "related": ["term.phase-unwrapped", "term.group-delay", "term.sub-align", "ctl.freeze-delay"]
},
"term.phase-unwrapped": {
  "short": "Unwrapped phase: the phase drawn as one continuous line, without the jumps at ±180°.",
  "why": "Makes slopes readable: a steady downward slope is a delay, a curve is a filter's phase turn.",
  "learn": "The wrapped display folds the phase back into ±180°, which creates sawtooth jumps that aren't real. Unwrapping adds or removes 360° at each jump so the line stays continuous. Then you can read it: a straight downward line means a constant delay (steeper = later), a bend means a filter or the speaker's roll-off turning the phase. In noisy regions unwrapping can go wrong and add a false jump of 360°, so trust it only where the SNR is good.",
  "related": ["term.phase", "term.group-delay"]
},
"ctl.fade-coherence": {
  "short": "Fade by coherence: draws parts of a curve transparent where the SNR is low; fully solid at 20 dB SNR or more, faint (15 %) at 0 dB.",
  "why": "Unreliable data shouldn't look as solid as reliable data. Uses the SNR at the plot's current smoothing.",
  "learn": "Every point of a measured curve has an SNR, how far the signal stood above the measurement noise. With this option the curve's opacity follows it, so noisy stretches, typically the deep bass in a loud room or a deep dip, fade out instead of looking like real detail. It uses the SNR at the smoothing you're looking at: smoothing averages many frequency bins, which makes the curve more reliable, so a curve can look fainter at 1/48 octave and solid at 1/6. Turn it off to see the raw curve. Group delay is hidden entirely below 15 dB SNR, because it's especially sensitive to noise.",
  "related": ["term.snr", "term.coherence", "term.smoothing"]
},
"term.spatial-average": {
  "short": "Spatial average: the power average (mean of |H|²) of one speaker's response over all included positions. Phase isn't averaged.",
  "why": "One mic position is dominated by interference that only exists there; the average shows what's common to the listening area, which a filter can fix.",
  "learn": "Move the mic a few centimetres and the response above a few hundred hertz changes a lot: reflections add and cancel differently at every point. A correction built from one position would 'fix' those local details and make other seats worse. The spatial average combines 5–7 positions around the listening area by averaging their power, so local cancellations don't pull the result down, and what remains is the speaker's own sound plus the broad room effects. Phase isn't averaged, because it differs by whole cycles between positions and would cancel itself out. In the bass, positions can still differ by 20 dB at room modes; there the 'bass from head cluster' option gives the head position more weight.",
  "related": ["term.mlp", "term.weighted-average", "term.position-spread", "ctl.spread-band"]
},
"metric.measured-full-period": {
  "short": "Measured (steady state, full period): the room's response over the whole 1.4 s measuring period, including the late reverberant tail.",
  "why": "What the room really does with a steady sound. In the bass it can read a few dB higher than the curve the design uses.",
  "learn": "This is the response exactly as measured: the direct sound, all reflections, and the reverberation for as long as the measuring period lasts. It's the most complete picture, and the right one for judging the room. The design deliberately looks at a shorter window (up to 0.5 s after the arrival), because late reverberation can't be corrected by a filter and would only make the correction chase the room. In reverberant rooms the difference is largest in the bass, up to a few dB below 200 Hz; above about 200 Hz the two are nearly identical.",
  "related": ["metric.measured-design-window", "term.ir", "term.etc"]
},
"metric.measured-design-window": {
  "short": "Measured as the design uses it: the response with the impulse response cut to −20 ms…+500 ms around the arrival.",
  "why": "The design ignores reflections later than 0.5 s. In the bass, especially in reverberant rooms, Analyze can show a few dB more than this curve; above ~200 Hz they're nearly identical.",
  "learn": "Before designing, einmessen cuts each impulse response to a window from 20 ms before the arrival to 500 ms after it, with soft edges. Earlier than that is only noise; later is the room's late reverberation, which a speaker filter can't fix. Room modes ring for 0.3–0.6 s, so they stay inside the window and can be corrected. This curve is therefore exactly what the correction is calculated from. If it differs a lot from the full-period curve in the bass, the room has a long bass decay, which is a hint for acoustic treatment rather than for more correction.",
  "related": ["metric.measured-full-period", "term.ir", "term.windowing"]
},
"term.weighted-average": {
  "short": "Bass from head cluster: below 150 Hz the average uses only the MLP and the cluster positions around it; above, all positions. The two blend over one octave (106–212 Hz).",
  "why": "In the bass, positions only 50 cm apart can differ by 20 dB; the correction should fit where the head actually is. Needs at least 3 cluster positions including the MLP.",
  "learn": "Room modes make the bass depend strongly on position: one seat may have a 10 dB peak at 80 Hz, the next a dip. A broad average then fits nowhere. With this option the bass correction is built only from the head position (MLP) and the points within about ±10 cm around it, while the midrange and treble keep using all positions, where broad averaging is right. The handover is gradual over an octave around 150 Hz, and it's done on the power, so no step appears. Use it when one listening seat matters most (a studio, a mix position); leave it off for an audience area. It's off by default.",
  "related": ["term.cluster", "term.mlp", "term.spatial-average"]
},
"term.cluster": {
  "short": "Cluster: the positions marked ◎ as the head cluster, a few points within about ±10 cm of the head. The MLP is always in.",
  "why": "Used for the bass when 'Bass from head cluster' is on. Preset by the position pattern, editable per position.",
  "learn": "The cluster is a tight group of mic positions around the head: the MLP plus points about 10 cm left, right, in front and behind, all at ear height. Close together like that, they share the same room-mode pattern, so their average describes the bass at the head reliably, while one single point could catch a local dip. Mark positions as cluster members when you measure them (the guided pattern does it for you). At least 3 cluster positions including the MLP are needed for the option to work.",
  "related": ["term.mlp", "term.weighted-average"]
},
"term.position-spread": {
  "short": "Position spread: how much the measured positions differ at the cursor frequency: minimum, maximum and σ (the standard deviation) in dB.",
  "why": "A large spread means no single filter can suit all positions at that frequency; the correction there follows the average.",
  "learn": "At each frequency, the positions don't measure the same level. The spread shows by how much. In the midrange a σ of 1–3 dB is normal. In the bass, at room modes, 6–10 dB or more is common: one seat sits on a peak, another in a dip. That's where correction has limits: a cut that fixes the peak at one seat deepens the dip at another. A large spread in the bass is a sign that the speaker or seat position, a second sub, or bass traps would help more than any filter.",
  "related": ["ctl.spread-band", "term.spatial-average", "term.room-mode"]
},
"ctl.spread-band": {
  "short": "Spread band: a shaded band of ±σ (one standard deviation) of the positions around each average curve.",
  "why": "Narrow: one filter suits the whole area. Wide: no single filter can.",
  "learn": "The band shows at a glance where the positions agree and where they don't. Where it's narrow, the average is a good description of every seat and a correction there helps everyone. Where it widens, typically in the bass at room modes and in the upper midrange where reflections differ, the average is a compromise. The design's smoothing and the cut-only rule are built for exactly that: they correct what's common and leave position-specific details alone.",
  "related": ["term.position-spread", "term.spatial-average"]
},
"term.smoothing": {
  "short": "Fractional-octave smoothing: each point of the curve is averaged over a band 1/n octave wide around it (e.g. 1/6 octave).",
  "why": "Fine smoothing shows real, fixable details like room modes; broad smoothing shows the overall tonal balance. 1/48 shows almost everything, 1/3 only the broad shape.",
  "learn": "An octave is a doubling of frequency; 1/6 octave around 1 kHz spans about 945–1060 Hz. Smoothing averages the response over such a band, so narrow ripples disappear and the trend remains. Choose by what you want to see: 1/24–1/48 for room modes in the bass, 1/6 for a general impression, 1/3 for tonal balance. Smoothing doesn't change the measurement, only the view; the design uses its own fixed variable smoothing. Too much smoothing hides real problems, too little makes harmless ripple look dramatic.",
  "related": ["term.var-smoothing", "term.complex-smoothing", "term.snr"]
},
"term.var-smoothing": {
  "short": "Variable smoothing: 1/24 octave below 150 Hz, widening gradually to 1/6 octave at 600 Hz and 1/3 octave from 2 kHz up.",
  "why": "Narrow where room modes are real and fixable, broad where only the tonal balance matters. It's the smoothing the design uses.",
  "learn": "Different frequency ranges need different detail. In the bass, room modes are real, narrow resonances that a cut can fix, so the design looks at them in fine detail (1/24 octave). Higher up, the response at one point is a jumble of reflections that changes with every step; what you hear there is the overall balance, so broad smoothing (1/3 octave) is right. The transition follows both hearing and the room's change from modal to statistical behaviour. This schedule was tested by leaving one position out and checking the correction at it: coarser smoothing was never better, finer only marginally.",
  "related": ["term.smoothing", "term.schroeder", "term.room-mode"]
},
"term.complex-smoothing": {
  "short": "Complex smoothing: smoothing the full response (level and phase together), used for phase and group delay.",
  "why": "Smoothing the level alone would leave the phase raw and unreadable; smoothing both keeps them consistent.",
  "learn": "To smooth a phase or group-delay curve, einmessen averages the complex response, level and phase together, over each band. Where neighbouring frequencies point in very different directions (a deep dip, noise), they partly cancel, which honestly shows that the phase there is not well defined. It's the right way to look at timing around a crossover; for level comparisons, the ordinary power smoothing is used.",
  "related": ["term.smoothing", "term.phase", "term.group-delay"]
},
"term.room-mode": {
  "short": "Room mode: a resonance between room surfaces, a narrow peak in the bass (typically 30–200 Hz) that rings on after the sound stops.",
  "why": "A cut at a mode fixes its level and also shortens the ringing; that's where correction works best.",
  "learn": "Sound bouncing between two walls (or floor and ceiling) reinforces itself at frequencies where the distance is a multiple of half a wavelength. The room then 'sings' at those frequencies: a narrow peak, often 5–15 dB high, and a long decay (0.3–0.6 s) that makes bass notes boom. Its strength depends on where speaker and listener are: at one seat it's a peak, a metre away it may be a dip. Modes behave like simple resonators, so a cut of the same shape (minimum phase) removes both the peak and the ringing. It can't help dips; those need moving the seat or speaker, a second sub, or acoustic treatment.",
  "related": ["term.null", "term.schroeder", "term.cut-only", "term.min-phase"]
},
"term.null": {
  "short": "Null: a deep, narrow dip at one position, where sound arriving by different paths cancels.",
  "why": "Boosting can't fill it (the cancelling part gets louder too) and it only wastes power; cut-only leaves it alone.",
  "learn": "A null is the opposite of a peak: the direct sound and a reflection (or two modes) arrive with opposite phase and cancel. Typical: 10–30 dB deep, very narrow, and different at every position. Boosting that frequency doesn't help, because both the direct and the reflected part get louder by the same amount, and it costs amplifier headroom and driver excursion. That's one reason einmessen only cuts. The design also excludes narrow dips when it sets the target level, so a null doesn't drag everything down. Fixes are physical: move the speaker or seat, or absorb the reflection.",
  "related": ["term.room-mode", "term.cut-only", "term.dips-excluded"]
},
"term.schroeder": {
  "short": "Transition frequency (Schroeder frequency): above it, typically a few hundred hertz in living rooms, the room behaves statistically, not as separate modes.",
  "why": "Below: correct narrowly (room modes are fixable). Above: correct broadly (only the tonal balance matters).",
  "learn": "In the bass, a room has few, widely spaced resonances that each dominate: you can see and fix them one by one. Higher up, there are so many overlapping modes and reflections that the response becomes a dense, random-looking pattern that changes from seat to seat. The frequency where that changes is the transition (or Schroeder) frequency; it's lower in big, reverberant rooms and higher in small, damped ones. It's why the design's smoothing is fine in the bass and broad in the treble.",
  "related": ["term.room-mode", "term.var-smoothing"]
},
"term.noise-floor": {
  "short": "Noise floor: the level of the impulse response before the sound arrives, relative to its peak, in dB.",
  "why": "Around −80 dB for mains is clean; a sub's is higher (−50…−60 dB), because room noise sits in its frequency band.",
  "learn": "Before the direct sound arrives, the impulse response should be silent; whatever is there is measurement noise. The lower that floor, the more of the decay you can see in the ETC before it disappears into the noise. Mains in a quiet room reach −70 to −80 dB. Subs read worse, because their energy is spread out in time (a lower peak) and room noise (traffic, ventilation) is mostly low-frequency. A high floor isn't automatically a problem; check the SNR per frequency to see whether the range you care about is clean.",
  "related": ["term.etc", "term.snr", "term.ir"]
},
"term.normalise": {
  "short": "Normalise: shifts all curves up or down so they meet at one frequency or band.",
  "why": "Compare shapes, not levels. Turn it off to compare absolute levels between speakers.",
  "learn": "Different speakers, positions or variants often differ in overall level, which makes their shapes hard to compare. Normalising lines them up at a reference (for example the average over 500 Hz–2 kHz), so you see where they differ in balance. It only moves curves; it doesn't change the data. Turn it off when the level relation itself matters, for example to see whether the sub and the mains meet at the same level around the crossover.",
  "related": ["term.magnitude"]
}
}
```

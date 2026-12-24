# Routing: staged tooltip texts for fact check

## term.input — Input
- short: Input: one channel of the programme coming into your system, e.g. L, R or C.
- why: Alignment and level are worked out per input, across all the speakers that input feeds.
- learn: An input is a signal your playback system receives, such as the left or right channel of the mix, or a centre channel. The routing says which speakers play it: in a stereo system with a sub, input L feeds the left top and the sub, and input R feeds the right top and the sub. einmessen aligns the speakers of each input with each other, so they arrive together at the listening position, and gives them one common target level. Inputs are named by you (L, R, C, …); the names appear in the export.

## term.driver — Driver
- short: Driver: one amplifier output and the speaker (or way) on it, measured and filtered alone.
- why: Every driver gets its own measurement and its own correction filter, within its band.
- learn: A driver is what one output of your interface feeds: a full-range speaker, a sub, or one way of an active multi-way box (the woofer or the tweeter, each on its own amplifier channel). einmessen measures every driver separately, even when several play at once, and designs one filter file per driver. A passive 2-way box with a single amplifier input counts as one driver, because its internal crossover can't be separated.

## term.route — Route
- short: Route: a connection from an input to a driver, with its own gain in dB.
- why: One input can feed several drivers (ways, a sub); one driver can take several inputs (a sub fed by L and R).
- learn: A route says: this driver plays this input. In the matrix each check mark is one route, and the number in it is the route's gain: 0 dB means the input reaches the driver at full level, −6 dB at half the amplitude. Usually all routes are 0 dB. Routes decide which drivers are aligned and levelled together, and the export's README tells your playback system which input feeds which filter file.

## term.shared-driver — Σ
- short: Σ (sum): shared driver, fed by the sum of several inputs, e.g. one sub for L + R.
- why: Gets one delay/polarity, scored over all inputs that feed it; your playback system must sum them.
- learn: Σ (sigma, sum) marks a shared driver: one speaker fed by the sum of several inputs, typically one sub playing L + R. Your playback system has to sum those inputs; if it averages them instead, it needs about +6 dB extra (the export says so). einmessen aligns a shared driver once, scored over all the inputs that feed it.

## term.band — Band
- short: Band: a driver's working range, from its lower band edge to its upper band edge.
- why: Correction and assessment follow the band unless you override them, so nothing is corrected where the driver doesn't play.
- learn: Each driver covers part of the spectrum: a sub the low part, a tweeter the high part, a full-range speaker most of it. Its band runs from its lower edge (a crossover to the driver below, a protection high-pass, or open) to its upper edge. einmessen only judges and corrects a driver inside its band; outside it, the neighbouring driver or the protection filter takes over. Editing an edge changes the band of both drivers that share it.

## term.xo-low — Lower band edge
- short: Lower band edge: where this driver's range starts: crossover (⇄), protection (⛨) or open.
- why: A crossover hands the range below to another driver; a protection high-pass keeps it out of this one.
- learn: The lower edge decides what happens below the driver's range. A shared crossover (⇄) hands it to the driver below, for example the sub under the tops. A protection high-pass (⛨) is this driver's own filter, with no neighbour, used for drivers that can't take deep bass. Open means no filter: the driver plays down as far as it can, which only suits a sub or a large full-range speaker. Small speakers should never be left open.

## term.xo-high — Upper band edge
- short: Upper band edge: where this driver's range ends: crossover (⇄), protection (⛨) or open.
- why: A crossover hands the range above to another driver, e.g. a sub handing over to the tops.
- learn: The upper edge decides what happens above the driver's range. A shared crossover (⇄) hands it to the driver above, for example a sub to the tops, or a woofer to a tweeter. A protection low-pass (⛨) is the driver's own filter with no neighbour, for example to keep a sub from playing voices. Open means no filter: the driver plays up as far as it can, the normal case for a full-range speaker or a tweeter.

## term.crossover-edge — Crossover (⇄)
- short: Crossover (⇄): one shared edge: top of the lower driver, bottom of the upper one.
- why: It's one setting used by both drivers, so they can't disagree. Editing it changes both at once.
- learn: A crossover is where two drivers hand over to each other, for example sub to tops at 100 Hz, or woofer to tweeter at 2 kHz. Below it the lower driver gets a low-pass, above it the upper driver a high-pass, with the same frequency, order and phase type, so the two add up to a flat sum. einmessen stores it once and both drivers point to it: changing the frequency moves the top of one band and the bottom of the other together.

## term.protect-edge — Protection filter (⛨)
- short: Protection filter (⛨): a driver's own high- or low-pass with no neighbour driver.
- why: It keeps energy out that the driver can't reproduce or shouldn't get, without handing it to another driver.
- learn: Not every band edge has a neighbour. A sub has nothing below it, but deep bass below about 20–25 Hz only moves the cone without producing useful sound, so a protection high-pass cuts it. A small top without a sub needs a protection high-pass too, so it doesn't get bass it can't handle. A protection filter is part of the exported filter, so it also protects during music. It's different from the stimulus limit, which only protects during einmessen's test signals.

## ctl.xo-phase — Crossover phase
- short: Crossover phase: zero (linear phase, with pre-delay) or minimum (no added delay).
- why: Zero adds the drivers up perfectly in time but adds latency and a little pre-ringing; minimum adds no latency.
- learn: Every crossover filter changes the timing around its frequency. Zero phase (linear phase) keeps all frequencies in step, so the two drivers add up perfectly through the crossover; the price is a pre-delay (latency) and a faint pre-ringing, usually inaudible at a crossover. Minimum phase behaves like an analogue crossover: no added delay, but the timing rotates a little around the crossover frequency. DJ variants usually use zero, the live variant minimum, because live playing needs low latency.

## term.ref-driver — Reference driver
- short: Reference driver: the driver of an input that its other drivers are aligned to in time.
- why: Usually the driver covering the widest range (e.g. the top, not the sub); the others are delayed to meet it.
- learn: When an input feeds several drivers, they have to arrive at the listening position together, or they partly cancel at the crossover. einmessen keeps the reference driver as it is and moves the others in time (and flips their polarity if that sums better) to meet it. Choosing the driver that covers most of the range keeps the midrange, where timing is heard most, untouched. You can change it if, for example, the sub should stay fixed.

## term.timing-ref-driver — Timing reference (⏱)
- short: Timing reference (⏱): a driver played in every run, so all runs share one time axis.
- why: Only needed when more drivers are measured than fit into one run (more than 7).
- learn: Drivers measured in the same run share one recording, so their timing against each other is exact. With more than 7 drivers einmessen needs several runs per position, and each run has its own start time. The timing reference plays in every run, so its arrival ties the runs together: every other driver's timing is measured relative to it. Pick a driver that reaches the mic well at every position, usually a main speaker.

## ctl.route-gain — Route gain
- short: Route gain: how strongly this input feeds this driver, in dB; usually 0.
- why: Separate from the driver trim (a measurement-time offset); the route gain is part of the routing and the export.
- learn: 0 dB means the input reaches the driver at full level; −6 dB means half the amplitude, about a quarter of the power. You'd lower it, for example, when a centre speaker gets a little of L and R. The route gain is written to the export, so your playback system applies it. It doesn't change how loud the test signal is during measurement; that's the trim.

## term.driver-group — Group
- short: Group: drivers with the same group are exported together, as one multichannel WAV file.
- why: Name groups the way your playback system loads filter files, e.g. “Mains” (L + R) and “Sub”.
- learn: Many convolvers load one file per stereo pair or per speaker type. Drivers in the same group end up in one WAV file with one channel each, in a fixed order the README lists. A group is only about files: it doesn't change any filter, level or timing. If your playback system wants one mono file per driver, choose that layout in Export instead.

## term.level-group — Level group
- short: Level group: inputs and drivers linked by routes; they share one common target level.
- why: Linked drivers must meet at the same level, or their sum at the crossover goes wrong.
- learn: einmessen follows the routes: everything connected by them (L, R, the tops and the sub that plays both) forms one level group. All drivers in it are corrected to one common target level, so the sub and the tops meet correctly at the crossover and the overall balance stays as measured. Drivers that aren't linked (a separate monitor, for example) form their own group with their own level.

## ctl.template — Template
- short: Template: fills in drivers, inputs and routes for a common layout; all stays editable.
- why: Faster than building the matrix by hand: stereo, stereo + sub, 2-way + sub and similar.
- learn: A template sets up a typical system in one step: the speakers and their ways, which output each one uses, the inputs and the routes between them, with example crossover frequencies. Every value is a starting point: check the outputs against your cabling (Identify), and the crossovers and protection filters against your speakers' data sheets. Applying a template replaces the current routing; you can undo it right after.

## term.speaker — Speaker
- short: Speaker: one physical box: full-range, 2-way, 3-way or sub, with its ways.
- why: It matches how you think about the system; underneath, the design works per driver (way).
- learn: A speaker is the box you carry and point at the audience. A passive box with one amplifier input is a single driver. An active 2-way box has separate amplifier outputs for woofer and tweeter, so it has two ways, each a driver with its own band and filter. The speaker card groups its ways, names them after the box (“Top L low”, “Top L high”) and keeps their shared crossover in one place.

## term.way — Way
- short: Way: one frequency range of a speaker with its own amplifier output, e.g. low or high.
- why: Each way is a driver with its own band and filter; ways of one box share their crossover.
- learn: Multi-way speakers split the sound: the woofer plays the low part, the tweeter the high part, sometimes a midrange driver between them. If each part has its own amplifier channel, einmessen sees each one as a way and measures and filters it separately. Tweeters and mids must never get bass, so they always carry a stimulus limit; einmessen asks you to confirm it before they can play.

## term.stimulus-protection — Stimulus limit
- short: Stimulus limit: the lowest frequency einmessen's test noise reaches on this driver.
- why: Keeps bass out of tweeters and small speakers during Identify, level checks and measurements. It's not part of the exported filter.
- learn: Test noise contains all frequencies, and bass can destroy a tweeter or overload a small speaker within seconds. So einmessen high-passes every test signal it sends to such a driver, below its stimulus limit. Tweeters and mids always have one; any driver with a confirmed protection high-pass also gets one, even if it's marked full-range. Use the manufacturer's minimum crossover or high-pass frequency. The limit only protects einmessen's own test signals: for music, the driver needs a lower band edge (crossover or protection filter) in its exported filter.

## ctl.protection-hp — Protection high-pass
- short: Protection high-pass: the lowest frequency this driver may get, from its data sheet.
- why: Test signals to this driver are rolled off steeply below it. Use it for small speakers that must not get deep bass (e.g. 80–120 Hz).
- learn: Deep bass can damage small speakers even at moderate levels: the cone moves further than it's built for (Xmax, maximum excursion, in the data sheet). With a protection high-pass, einmessen filters every test signal it sends to this driver (Identify, level ladder, measurements, live analysis of the driver): a steep roll-off, −6 dB at this frequency and about −25 dB an octave lower, also for drivers marked full-range. With a lower crossover, the higher of this value and half the crossover frequency applies. It counts only once confirmed; values from an imported or older session must be confirmed again. Tweeters always need one; mids get half their lower crossover if none is set. This protects the test signals only. For music, give the driver a lower edge in Speakers & routing at least this high, so the exported filter contains it; otherwise your playback system must provide it.

## ctl.out-floor — Protection floor
- short: Protection floor: the lowest frequency einmessen plays on this output, kept from earlier.
- why: A changed routing must not send bass to a tweeter that may still be connected. Lower it only on purpose.
- learn: If a tweeter was ever set up on this output, einmessen keeps playing that output only high-passed, even after you change the speakers, in case the tweeter is still plugged in. Lower it only when you're sure nothing delicate is connected there.

## term.valid-band — Valid band
- short: Valid band: where this driver's measurement has usable signal; dimmed outside it.
- why: Below the stimulus limit nothing was played, so there's nothing to judge or correct there.
- learn: A tweeter is never played bass, so its measurement says nothing below its stimulus limit; what the mic picked up there is room noise or the other speakers. einmessen dims that part of the curve and never corrects there. The valid band can also end where the signal-to-noise ratio gets too low, typically at the extremes of the driver's range. If the valid band is very narrow near a crossover, the timing alignment of that driver is less certain.

## ctl.identify-heard — What did you hear?
- short: What did you hear? (after Identify): confirm the speaker, pick another, or report none.
- why: Catches swapped or missing outputs before measuring: a wrong output would give the wrong filter to a speaker.
- learn: After the short Identify burst you answer which speaker actually played. If it was the expected one, the output counts as checked. If it was another one, einmessen offers to swap the two outputs in the routing, so each way plays where it really is. If nothing played, check the amplifier, its input and mute, and the cable. If several played, something in the chain is splitting the signal; check the routing in your playback system.

## ctl.check-outputs — Check all outputs
- short: Check all outputs: steps through every driver; each burst needs its own click.
- why: A quick routing check after setting up or changing cables, before the first measurement.
- learn: einmessen goes through the drivers one by one. For each it waits for your click, plays a short quiet burst on that output only, and asks what you heard. Nothing plays without a click, so you can walk to the speakers between bursts. At the end every output is either confirmed or flagged, and the routing card shows which ones still need attention.

## term.output-name — Output name
- short: Output name: your name for one device output, e.g. “Amp 1 A”, shown next to its number.
- why: The browser only knows channel numbers; a name makes the routing easier to read and check.
- learn: Audio interfaces report outputs as numbers. Naming them after what's plugged in (“Amp 1 A”, “Sub amp”) makes it obvious when a route goes to the wrong place. Names are saved in the device profile for this interface and offered again the next time you open it. They don't change any measurement or filter.

## term.device-profile — Device profile
- short: Device profile: saved output names and setups for one interface, offered when reopened.
- why: Re-use a venue's setup without typing it again. It's never applied automatically: you choose it.
- learn: einmessen recognises an interface by the name the browser reports. When you open it again, it offers the output names and routings you saved for it. Applying a profile only fills in the routing; outputs still need Identify, and protection limits still need your confirmation, because the speakers plugged in may have changed.

## ctl.guide-me — Guide me
- short: Guide me: builds the routing from a few questions about inputs, speakers and outputs.
- why: Faster than starting from an empty matrix; every answer can be changed afterwards.
- learn: Guide me asks what your system plays (stereo, with a centre, …), which speakers you have (full-range, 2-way, subs) and which outputs they're connected to. From the answers it builds speakers, ways, inputs, routes and example crossovers. Check the result like any template: outputs with Identify, protection limits and crossovers against the speakers' data sheets.

## ctl.view-speakers-matrix — Speakers / Matrix
- short: Speakers / Matrix: two views of the same routing: speaker cards or the dense matrix.
- why: Switching only changes the view, never the routing. Use whichever is easier to read for your system.
- learn: The Speakers view shows one card per box, with its ways, outputs, band edges and protection limits: easier when you start, or when you think in boxes. The Matrix view shows inputs as columns and drivers as rows, every route a cell: faster for many drivers or for checking the routing at a glance. Both edit the same data; a change in one appears in the other at once.

## ctl.speaker-add — Add speaker
- short: Add speaker: adds a box of this kind with default ways, edges and the next free outputs.
- why: All defaults are examples: check the outputs with Identify and the edges against your speaker's data sheet.
- learn: Choose the kind (full-range, 2-way, 3-way, sub) and einmessen adds a speaker card with the matching ways, each on the next free output, with example crossover frequencies and, for tweeters and mids, a stimulus limit to confirm. Nothing plays until the outputs are checked and the limits confirmed. You can rename the speaker and change every value afterwards.

## ctl.speaker-name — Speaker name
- short: Speaker name: your name for this box; its way names follow it while they keep the default.
- why: Clear names (“Top L”, “Sub”) make plots, warnings and export files easy to read.
- learn: The name appears in the routing, in every plot legend and in the export file names. A 2-way box called “Top L” gets ways called “Top L low” and “Top L high”, as long as you haven't renamed those yourself. Renaming never changes a measurement or filter and never makes a design out of date.

## ctl.speaker-plays — Plays
- short: Plays: the inputs this speaker plays; more than one input means it gets their sum (Σ).
- why: A sub that plays L and R is fed by their sum; your playback system must add the inputs, not average them.
- learn: Tick the inputs this speaker should play. A top usually plays one input (L or R); a single sub usually plays both, and is then marked Σ (sum). einmessen aligns a summed speaker once, over all inputs it plays, and the export tells your playback system to sum the inputs. If your system averages them instead, the sub ends up about 6 dB quieter; the export's sub-feed setting handles that.

## ctl.speaker-delete — Delete speaker
- short: Delete speaker: removes the box, its ways and their routes; undo is offered right after.
- why: Measurements of its drivers stay in the session, but designs that used them become invalid.
- learn: Deleting a speaker removes it from the routing: its ways, their outputs and routes. Takes that measured its drivers are kept, but no longer match the routing, so they're marked invalid and left out of designs. If you deleted it by mistake, use Undo right away. To take a speaker out temporarily, it's usually better to exclude it than to delete it.

## ctl.driver-out — Output
- short: Output: the device output this way is connected to; picking a used output swaps the two.
- why: Outputs the safety profile blocks are marked ⊘; the profile is still enforced on every start.
- learn: Choose the output number the way's amplifier channel is plugged into. If you pick an output another way already uses, einmessen swaps the two, so no output is ever used twice. Outputs the active safety profile doesn't allow are shown with ⊘ and never play. After changing outputs, check them again with Identify; the level ladder is then out of date.

## ctl.stim-confirm — Confirm stimulus limit
- short: Confirm stimulus limit: the lowest frequency einmessen may play to this driver.
- why: Until it's confirmed, Identify and measurements of this driver stay disabled.
- learn: einmessen pre-fills a value (half the driver's lower crossover frequency), but only you know the speaker. Check the manufacturer's minimum crossover or high-pass frequency and enter it, then confirm. From then on every test signal to this driver is high-passed there. Values from an imported or older session must be confirmed again before the driver plays, in case the speaker isn't the same.

## ctl.edge-edit — Band edge
- short: Band edge: frequency, order and phase of this edge; shared crossovers change for both.
- why: Changing an edge makes designs out of date; the measurements stay valid.
- learn: Set the frequency where the edge sits, the order (how steep: LR2, LR4, LR8) and the phase type (zero or minimum). For a shared crossover the change applies to both drivers, so they always fit together. Edges are design settings: changing one doesn't invalidate measurements, but every design using it is recalculated.

## ctl.edge-protect — Protection filter
- short: Protection filter: adds or removes this driver's own high- or low-pass, with no neighbour.
- why: Use it when nothing hands over at this edge but the driver still needs a filter, e.g. a small top without a sub.
- learn: A protection filter is a band edge that belongs to one driver only: a high-pass below a small speaker, or a low-pass above a sub. It goes into the exported filter, so it protects during music too. Remove it only if the driver really can play that range, or if your playback system already filters there.

## ctl.input-add — Add input
- short: Add input: adds a programme channel (e.g. C); then choose which speakers play it.
- why: Needed when your system plays more than L and R, e.g. a centre or a separate monitor feed.
- learn: An input is a channel your playback system sends, such as L, R or C. After adding one, tick it in the speakers' “Plays” lists or add routes in the matrix. Each input gets its own alignment across the speakers that play it. An input nobody plays is shown as a routing warning.

## ctl.input-name — Input name
- short: Input name: your name for this programme channel, e.g. L, R or C.
- why: It's used in the routing, in plots and in the export's README.
- learn: Use the names your playback system uses for its channels, so the export's instructions match what you see there. Renaming an input never changes a measurement or a filter. Names must be unique, so two inputs can't be confused.

## ctl.input-remove — Remove input
- short: Remove input: removes this input and its routes; undo is offered right after.
- why: Speakers that only played this input are left without one and are flagged in the routing check.
- learn: Removing an input deletes it and every route from it. Speakers that also play other inputs keep those. Designs become out of date, because the alignment per input changes. Undo restores the input and its routes exactly.

## ctl.routing-undo — Undo
- short: Undo: restores the routing exactly as it was before the last change.
- why: Use it right after a mistake: deleting a speaker, a wrong template, or an accidental swap.
- learn: einmessen keeps the routing as it was before your last change. Undo brings back speakers, ways, outputs, edges, inputs and routes as they were. Measurements are never touched by routing changes, so nothing measured is lost either way.

## ctl.swap-outputs — Swap outputs
- short: Swap outputs: exchanges two outputs in the routing, so each way plays where it really is.
- why: Offered after Identify when the wrong speaker played. It changes the routing, not your cables.
- learn: If Identify on output 1 made the right speaker play, the cables are crossed compared to the routing. Swapping fixes the routing to match the cables, which is usually easier than re-plugging. After a swap the level ladder is out of date, and the affected outputs need Identify again to confirm.

## ctl.heard-answer — Answer
- short: Answer: tell einmessen which speaker you heard after the Identify burst; plays nothing.
- why: Your answer is what confirms an output; einmessen can't hear which speaker is which.
- learn: Pick the speaker that played, “nothing” or “several”. The right speaker confirms the output; another speaker leads to the swap offer; nothing or several point to a problem in the chain (amplifier off or muted, or a splitter in your playback system). Answering never plays anything.

## status.routing — Routing check
- short: Routing check: problems in the routing; errors block Measure and Design, warnings don't.
- why: Calculated from the routing. Each line names what's wrong and links to where to fix it.
- learn: einmessen checks the routing whenever it changes. Errors are things that make a measurement or design impossible or unsafe: an output used twice, a tweeter without a confirmed stimulus limit, a driver with no input. Warnings are things that work but look unintended, such as an input nobody plays. Click a line to jump to the speaker or route it's about.

## ctl.route-cell — Route
- short: Route: one matrix cell; click or Space toggles it, a typed number sets its gain in dB.
- why: The matrix shows every input → driver connection; an empty cell means that driver doesn't play that input.
- learn: Each cell connects one input (column) with one driver (row). A checked cell is a route at 0 dB; type a number to set its gain (e.g. −3). Delete removes the route. Changes are the same as in the speaker cards and can be undone.


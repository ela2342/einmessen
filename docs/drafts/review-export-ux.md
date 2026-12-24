# Export and session: staged tooltip texts for fact check

## term.wav-float — WAV 32-bit float
- short: WAV 32-bit float: the filter file format, high-precision audio at the session's rate.
- why: Lossless and never normalised, so the exact gain stays in the file; most convolvers load it.
- learn: Each filter is stored as an audio file: the taps are its samples. 32-bit float means every number keeps about 7 significant digits, far more than any audio path needs, and values above 0 dBFS could be stored too (a cut-only filter never has any). einmessen never normalises the files: their level is part of the design, so don't let your playback system normalise them either. The file's sample rate is the session's; load it into a convolver running at the same rate.

## term.metadata — Metadata (.json)
- short: Metadata (.json): the file next to the filters with latency, gains, polarity and settings.
- why: Everything needed to use the files correctly, and to know later exactly how they were made.
- learn: meta.json lists, per filter file, which driver and channel it is for, its latency, the gains your playback system must set, how inputs are summed, and every design parameter and measurement it was made from, with the einmessen version. It's for software and for troubleshooting; the README.txt next to it says the same for people. Keep it with the WAV files: without it, nobody can tell later which filter belongs to which output.

## term.session-file — Session file
- short: Session file: one .einmessen.zip with all measurements and settings of this session.
- why: Keep it to redesign later or on another computer, without measuring again. The browser copy can be lost.
- learn: The session file contains the devices and routing, every take with its results, the calibration, all design variants and the export records. Raw recordings are included where they're still stored (pinned takes keep theirs). Import it into einmessen on any computer to continue where you left off. It's the only copy outside this browser: clearing the browser's site data deletes the browser copy, so export one after every venue.

## term.autosave — Autosave
- short: Autosave: einmessen saves to this browser after every measurement and every change.
- why: A reload or closed tab loses nothing. Clearing browser data deletes it; export a session file to keep it.
- learn: There's no Save button: every change and every finished measurement is written to the browser's own database (IndexedDB) right away. The status bar shows when it last saved. The browser may delete this data when the disk is nearly full, unless it granted persistent storage, and it always deletes it when you clear site data or use a private window. So export a session file for anything you want to keep.

## term.dsp — DSP engine
- short: DSP engine (digital signal processing): the Python code that calculates the filters.
- why: No server: your data stays in the browser. It works offline only if it was loaded from this computer.
- learn: einmessen designs its filters with Python (numpy, scipy) running inside the browser through Pyodide. It loads the first time a design is needed, which takes a few seconds, and then stays ready until the page is reloaded. The status bar shows whether the code came from this computer (local, works offline) or from the internet (online). Only program code is downloaded; your measurements never leave the browser.

## term.gains-statement — Gains statement
- short: Gains statement: two lists: what the filter files contain, and what your system must add.
- why: Gains, sums and the sample rate outside the WAV files still shape the result.
- learn: Part of the result lives in the filter files: correction, crossovers, delays and polarity. Part can't be in them and must be set in your playback system: the make-up gain (the files only cut), how inputs are summed for each speaker, the sample rate, and that nothing else (no extra delay, EQ or limiter) is added. The export's README.txt and meta.json both list the two parts, so you can tick them off while setting up.

## term.playback-must-provide — Playback must provide
- short: Playback must provide: settings your playback system has to apply for the filters to work.
- why: Without them the result won't sound as predicted: e.g. 6 dB off, or out of time.
- learn: The list is in the README: the gains to set (make-up and per output), how the inputs are summed for each speaker, the sample rate to run at, and the latency the filters add. It also says what must not be there: no extra delay, EQ or processing on those outputs, because the filters already contain the delays and polarity. Check it once after loading the filters, then run Verify to confirm the result.

## term.feed-sum — Feed sum
- short: Feed sum: a speaker fed by several inputs must get their sum, times the route gains.
- why: If your system averages instead of summing, add +20·log10(n) dB (+6.02 dB for 2 inputs).
- learn: A single sub playing L and R is designed for L + R. Many playback systems mix inputs by summing, some by averaging; averaging two inputs makes the sub 6 dB quieter than designed, which a listener notices at once. The export's sub-feed setting asks how your system does it and states the gain to add if it averages. Route gains other than 0 dB apply on top.

## term.export-record — Export record
- short: Export record: when files were exported, and from which state of the design.
- why: Lets einmessen warn you when files you exported are older than the current design.
- learn: Each download stores a small record: the time, the variant, a fingerprint of the exported filters and metadata, and the file names. It stores no audio. When the design changes later (a re-measured position, a changed setting), the fingerprint no longer matches, and the Export view says the files are older than the current design. The records are part of the session file.

## ctl.import-session — Import session file
- short: Import session file: opens a .einmessen.zip exported earlier, here or on another computer.
- why: Measurements and designs come back exactly; audio devices and safety checks must be set up again.
- learn: Choose a session file and einmessen loads it as a session in this browser, next to the others. Measurements, routing, designs and export records are restored. Things that depend on this computer are not: you open the audio devices again, do the safety check, and confirm protection limits, because the speakers plugged in here may differ.

## ctl.export-session — Export session file
- short: Export session file: downloads all measurements and settings of this session as one file.
- why: Your safety copy, and the way to move a session to another computer. Ctrl/Cmd+S.
- learn: The download is one .einmessen.zip with everything the session holds. Store it with the venue's notes. It's the only copy outside this browser, so export after every venue, and before clearing browser data. Importing it later restores the session exactly.

## ctl.export-layout — File layout
- short: File layout: one multichannel WAV per group (e.g. Mains, Sub), or one mono WAV per driver.
- why: Pick what your convolver loads; the filters inside are the same either way.
- learn: Multichannel: drivers of the same group share one WAV file, one channel each, in the order the README lists (e.g. FIR Mains with L and R). Mono: every driver gets its own file. Some convolvers load stereo or multichannel files per instance, others one file per channel. The layout only changes how the files are packed, never a filter.

## ctl.sub-feed — Sub feed
- short: Sub feed: how your system feeds a speaker with several inputs: sum or average.
- why: Filters assume the sum. An average of 2 inputs needs +6.02 dB; a wrong guess is 6 dB off. A required choice.
- learn: einmessen can't see inside your playback system, so it asks. Sum: the speaker gets L + R, as designed; nothing to add. Average: it gets (L + R) / 2, so the export adds a +6.02 dB instruction (more for more inputs, +20·log10(n) dB). If you're not sure, check your mixer or DSP manual, or measure with Verify after loading: a wrong choice shows as a sub 6 dB off.

## ctl.export-filters — Download filters
- short: Download filters: one zip per selected variant: WAV files, meta.json and README.txt.
- why: Load them into your convolver, set what the README lists, then run Verify.
- learn: Each zip holds the filter files in the chosen layout, meta.json with every detail, and a README.txt that says, in plain words, which file goes to which output, what to set in your playback system and what not to add. The download also writes an export record, so einmessen can tell you later if the files are older than the design.

## status.saved — Autosave
- short: Autosave: when einmessen last saved this session to the browser.
- why: Calculated by einmessen. Saving happens after every change; export a session file to keep a copy.
- learn: The time shows the last write to the browser's database. It updates after every change and every completed measurement, so it's usually a few seconds ago. If it shows an error, the browser refused to store (often a full disk); export a session file right away so nothing is lost.

## status.storage — Persistent storage
- short: Persistent storage: whether the browser promised to keep einmessen's data on a full disk.
- why: Reported by the browser. Without it, the browser may clear the data under storage pressure.
- learn: Browsers can delete a site's stored data when the disk runs low, unless they granted persistent storage. einmessen asks for it; whether it's granted depends on the browser and its settings. Even with it, clearing site data or a private window deletes everything. Either way, export a session file to be safe.


# App: staged tooltip texts for fact check

## nav.dashboard — Dashboard
- short: Dashboard: the monitor dock at full size: sound level, spectra, status and positions.
- why: Use it during a soundcheck or a set to watch the levels from a distance. It only shows; it plays nothing. Key 0.
- learn: The dashboard is the monitor dock, enlarged to fill the window. It shows the big sound-level figure (readable from across the room), the live spectrum of what the mic hears, the response the current work is about, the safety and level status, and the measured positions. Nothing on it starts sound, so it's safe to leave open. Press 0 to open it; choosing a view (keys 1–5) takes you back. In Learning mode each panel has a one-line caption saying what it shows.

## nav.setup — Setup
- short: Setup: connect the audio devices and mic, describe your speakers, check safety and level.
- why: Step 1 of 5. Do it once per venue; everything later depends on it. Key 1.
- learn: Setup is where einmessen learns your rig: which interface plays to the speakers and which mic listens, which output feeds which speaker (Speakers & routing), the mic's calibration file, the safety checklist, the level ladder that finds a safe test level, and a recording of the room noise. Work from top to bottom; each section says what's missing. When everything is done, “Ready to measure” takes you to Measure. Nothing here plays sound unless you start it.

## nav.measure — Measure
- short: Measure: record the speakers at several mic positions, one Start per position.
- why: Step 2. Several positions give a correction that works for the whole listening area, not just one spot. Key 2.
- learn: At each mic position einmessen plays pink noise on all speakers of the run at once and separates them afterwards, so one Start measures every speaker. The list on the left holds the positions; the guidance card says where to put the mic next. Each take gets a grade (good, poor or invalid) from its signal-to-noise ratio and its checks. Spread the positions over the area where people listen; the main listening position counts most. Live mode shows a continuous transfer function for trying things out.

## nav.analyze — Analyze
- short: Analyze: look at what was measured, per speaker and position, before designing filters.
- why: Step 3, optional. Check for odd curves (wrong routing, a noisy take) before they end up in the filters. Key 3.
- learn: Analyze shows the measurements in detail: the frequency response (how loud each frequency arrives), the phase, the group delay (how late each frequency arrives), the impulse response (the pattern of echoes over time) and the signal-to-noise ratio. You can view one position, the average, or all positions on top of each other. Nothing here changes the measurements. If one position looks very different from its neighbours, measure it again in Measure.

## nav.design — Design
- short: Design: calculate the correction filters, compare variants and see the predicted result.
- why: Step 4. einmessen calculates; you choose the target and the variant. The correction only cuts, never boosts. Key 4.
- learn: From the measurements einmessen calculates one filter per speaker: crossovers, timing alignment and a cut-only room correction, as FIR filters (finite impulse response: the kind of filter a convolver plays). A variant is one complete set with its own settings; the templates DJ, DJ low latency and Live are starting points for different uses. The prediction shows how the system should respond with the filters loaded. Change a setting and the variant is recalculated, right here in the browser.

## nav.export — Export
- short: Export: download the filter files for your playback system, or the whole session.
- why: Step 5. The filters do nothing until your convolver or processor loads them. Key 5.
- learn: Export writes each chosen variant as a zip: WAV files with the filters (32-bit float, at the session's sample rate), a meta.json with every setting, and a README.txt that says what your playback system must do (gains, delays, which input feeds which file). Load them into a convolver, for example ReaVerb, CamillaDSP or a hardware processor, then run Verify to check the result. The session file is separate: it keeps all measurements, so you can redesign later.

## ctl.guidance — Guidance
- short: Guidance: Pro shows the compact views; Learning adds explanations everywhere.
- why: Learning only adds text (captions, verdicts, longer tooltips). It never changes a setting, a default or what einmessen does.
- learn: Learning mode is for when you're new to einmessen or to room measurement. It shows the first sentences of each explanation directly in the tooltip, adds a caption under every plot saying what to look at, and adds a plain verdict to results. Pro leaves that out to keep the screen dense; the explanations are still one ? away. Switching never changes a measurement, a filter or a default.

## ctl.session-menu — Session
- short: Session: the menu for this session: rename, new, open recent, export, import, delete.
- why: A session holds one venue: devices, speakers, measurements and designs. It's saved in this browser automatically.
- learn: einmessen keeps one session per venue (or per setup). It's saved automatically in this browser after every change. From this menu you can rename it, start a new one, open a recent one, export it as a session file (to keep it safe or move it to another computer), import one, or delete it. Deleting can't be undone, so export first if you might need it again.

## ctl.help — Help
- short: Help: opens the glossary, short guides for typical jobs, and the keyboard shortcuts.
- why: With a tooltip open, press ? to read the long explanation of that term. Key ?.
- learn: The help panel has three parts. The glossary lists every term einmessen shows, with the short line and the long explanation, and is searchable. The guides walk through typical jobs step by step. Shortcuts lists the keys: 0–5 for the views, [ and ] for the side panels, ? for help, Esc to close. Nothing in the help panel plays sound or changes your session.

## ctl.new-session — New venue session
- short: New venue session: starts an empty session for one venue or setup.
- why: One session per venue or rig keeps its devices, speakers, measurements and designs together. Other sessions stay.
- learn: A new session starts empty: no devices chosen, no speakers, no measurements. Give it a name (usually venue and date), then work through Setup. Earlier sessions stay in this browser, listed on the start screen, and you can switch back at any time. Even with the same speakers as before you need to measure again in a new room: the room is part of every measurement.

## ctl.session-name — Session name
- short: Session name: your name for this session, usually the venue and date.
- why: It appears in the session list and in every export file name, so pick something you'll recognise later.
- learn: The name is only a label: changing it changes no measurement or filter. It's used in the session list on the start screen, for the session file's name and for the filter downloads. Avoid characters some systems can't use in file names, such as / or :. You can rename the session at any time from the Session menu.

## ctl.continue — Continue
- short: Continue: reopens the session you worked on last, with everything saved.
- why: Everything was saved in this browser automatically, so a reload or a closed tab loses nothing.
- learn: einmessen saves after every change and every completed measurement, in this browser's storage. Continue opens the most recent session. Audio devices aren't opened automatically: for safety you open them again in Setup and do the safety check again, and the level ladder runs again if it's older than 30 minutes.

## ctl.open-session — Open session
- short: Open session: opens this saved session from the browser's storage.
- why: Switch between venues or setups; the session you leave stays saved exactly as it is.
- learn: The start screen lists every session saved in this browser, with its name and date. Opening one loads its devices, speakers, measurements and designs. As with Continue, audio isn't opened automatically and the safety check is asked again. Sessions saved in another browser or on another computer don't show up here: move them with a session file.

## ctl.close-session — Close session
- short: Close session: goes back to the session list; nothing is lost.
- why: Everything is already saved in this browser; you can reopen the session from the list at any time.
- learn: Closing a session takes you to the start screen, where you can open another session or start a new one. There's no Save button because einmessen saves continuously. To keep a copy outside the browser, or to move it to another computer, export a session file first: clearing the browser's site data would delete the saved sessions.

## ctl.delete-session — Delete session
- short: Delete session: removes this session, its measurements and designs from this browser.
- why: This can't be undone. Export a session file first if you might ever need it again.
- learn: Deleting frees the browser storage the session uses (each recording takes a few megabytes). Filter files and session files you downloaded earlier aren't affected: they're separate files on your computer. If you only want the session out of the way, closing it is enough.

## ctl.rename-session — Rename session
- short: Rename session: changes this session's name; new export file names follow it.
- why: Only the label changes. Measurements, designs and files you already downloaded stay as they are.
- learn: Use it when the venue or date in the name is wrong, or to tell two sessions of the same venue apart (e.g. “Club, small room” and “Club, main room”). New exports use the new name; files you downloaded before keep their old names, so rename or delete those yourself if they could cause confusion.

## term.local-only — Runs entirely in your browser
- short: Runs entirely in your browser: recordings, settings and filters stay on this computer.
- why: No account and no upload; at most program code is downloaded. Export a session file to keep a copy outside the browser.
- learn: einmessen is a web page that does all its work on your computer: it plays and records through the browser's audio system, analyses in JavaScript and designs filters with Python running inside the browser (Pyodide). Your recordings and settings are kept in the browser's own database (IndexedDB) and are never sent anywhere. The flip side: clearing the browser's site data, or working in a private window, deletes them. Export a session file for anything you want to keep.

## ctl.collapse-rail — Collapse left panel
- short: Collapse left panel: hides or shows the list on the left, to give the plots more room.
- why: Only hides it: the positions or variants and your selection stay. Key [ toggles it.
- learn: The left panel holds the list the current view works with: positions in Measure and Analyze, variants in Design. On a small screen or a projector you may want the plots wider. Collapsing only hides the panel; its content and your selection stay as they are. Press [ again to bring it back.

## ctl.collapse-inspector — Collapse inspector
- short: Collapse inspector: hides or shows the settings panel on the right, for more room.
- why: The inspector holds the settings of what's selected; hiding it changes none of them. Key ] toggles it.
- learn: The inspector is the panel on the right with the details and settings of whatever is selected, for example a run's parameters in Measure or a variant's design parameters in Design. Hide it when you only want to look at the plots; press ] again to bring it back. Hidden settings keep their values.

## ctl.guide — Guide
- short: Guide: the strip that names the next step on the quickest path to finished filters.
- why: Its button only takes you there and highlights the control; it never starts sound by itself.
- learn: The guide reads the state of your session (devices open? routing confirmed? safety checked? enough positions?) and shows the one next step, for example “Load the mic's calibration file”. Its button takes you to the right view and highlights the control, so you still press Start yourself. It's a shortcut, not a requirement: you can do things in any order the views allow.

## ctl.guide-dismiss — Hide guide
- short: Hide guide: hides the next-step strip for this session; nothing else changes.
- why: Useful once you know the workflow. Checks, blocked buttons and warnings still appear where they belong.
- learn: Hiding the guide removes only the strip that names the next step. Safety checks, blocked buttons and warnings work exactly the same, because they don't depend on the guide. The choice is kept for this session; a new session shows the guide again.

## ctl.dismiss — Dismiss
- short: Dismiss: hides this message; what it reported isn't changed or fixed.
- why: Read it first: hiding a warning doesn't solve its cause, and it can come back while the cause is still there.
- learn: Messages and warnings in einmessen say what happened and what to do next. Dismissing one only clears it from the screen. If the cause is still there, for example a take that is still poor or a level ladder that is still out of date, the matching grade, status or blocked button stays, and the message can appear again on the next attempt.

## ctl.close-dialog — Close
- short: Close: closes this dialog without doing anything more; Esc does the same.
- why: Closing never starts or confirms anything: everything stays as it was before the dialog opened.
- learn: A dialog asks for a decision or shows details on top of the current view. Closing it with ✕ or Esc leaves everything as it was before it opened. Anything you entered inside it (a typed name, a ticked box) only takes effect when you press the dialog's own confirm button.

## ctl.help-tab — Help section
- short: Help section: switches between the glossary, the guides and the keyboard shortcuts.
- why: The glossary explains every term in full; the guides walk through typical jobs; Shortcuts lists all keys.
- learn: Glossary: every term, label and unit einmessen shows, with its short line and the long explanation, grouped by topic and searchable. Guides: short step-by-step texts for common jobs, such as a first measurement in a new venue. Shortcuts: the keys for views, panels and actions. Pressing ? while a tooltip is open jumps straight to that term.

## ctl.glossary-search — Search
- short: Search: filters the glossary to entries whose name, key or text contains what you type.
- why: Type a word you saw in the app, e.g. “coherence” or “LAS”, to find its explanation.
- learn: Search looks through every glossary entry: the name as shown in the app, the internal key and the explanation texts. Abbreviations work too, so “ppm” finds parts per million. Clear the field to see all groups again. If a term you see in the app has no entry, that's a bug: please report it.

## ctl.ready-to-measure — Ready to measure
- short: Ready to measure: goes to the Measure view; it starts no sound by itself.
- why: Shown when Setup is complete enough to measure. Each position still needs its own Start in Measure.
- learn: This button sits at the end of Setup and only navigates. Ready means: audio open, routing confirmed, the safety check done and the level ladder current. If something is missing, Setup says what. In Measure, each position is started with its own Start button, which shows a countdown and ramps the level up slowly first.

## ctl.setup-jump — Setup section
- short: Setup section: opens this part of Setup and scrolls to it, nothing more.
- why: Setup is long; these links take you straight to devices, routing, mic, safety or room noise.
- learn: Setup has five sections in a fixed order: audio devices, speakers & routing, microphone & calibration, safety & level, and room noise. Each link jumps to its section; jumping changes nothing and plays nothing. Work from top to bottom on the first visit; later you'll mostly jump to the one section you need.

## status.sample-rate — Sample rate
- short: Sample rate: how many audio values per second the open device runs at, e.g. 48 kHz.
- why: Reported by the browser. Measuring, designing and playback all use this one rate. Click: Setup.
- learn: The number comes from the browser's audio system (the rate the device was opened at); einmessen doesn't measure it. The filters are designed for exactly this rate, so your playback system must run at the same rate, or the filters' frequencies and timing are off. einmessen accepts 44.1, 48 and 96 kHz where the safety profile allows; the strict profile allows 48 kHz only. Change the rate in your system's audio settings, then open audio again.

## status.output — Output device
- short: Output device: the interface einmessen plays to, with outputs opened / outputs offered.
- why: Reported by the browser. In “(3/16)”, 16 is what the device offers, 3 what einmessen opens under the safety profile. Click: Setup.
- learn: The name comes from the browser's device list. 16 is the channel count the device reports (exact); the strict safety profile requires exactly 16, so another device is refused. 3 is how many outputs einmessen opens: up to the highest output the safety profile allows (strict: 1–3), not taken from your routing. Outputs above it are never opened, so they can't play by accident.

## status.input — Input device
- short: Input device: the microphone einmessen listens with, as named by the browser.
- why: Reported by the browser. It should be your measurement mic; a laptop or headset mic gives useless results. Click: Setup.
- learn: einmessen opens the mic with the browser's call processing (echo cancellation, noise suppression, automatic gain) turned off, because those would falsify every measurement. The name is the one the operating system gives the device; “Unnamed device” means microphone access hasn't been allowed yet. If the mic disappears (unplugged or switched off), any playback stops at once.

## status.cal — Calibration
- short: Calibration: whether a mic calibration file is loaded for this session, and which.
- why: Set by you. Without it, results above a few kHz may be off by a few dB, and no dB SPL is shown. Click: Setup → Microphone.
- learn: A calibration file lists your mic's own deviations from flat, measured by its maker for that serial number. With it loaded, einmessen removes the mic's errors from every measurement and can estimate the sound pressure level from the file's sensitivity line. The status shows the file's name, or “uncalibrated”. Use the file for the orientation you measure with (0° or 90°).

## status.drift — Clock drift (last run)
- short: Clock drift (last run): how far the output and mic clocks ran apart, in ppm.
- why: Measured by einmessen in the last run, and corrected. 5–20 ppm is normal; above 100 ppm suspect a wrong sample rate.
- learn: Two devices with separate clocks (e.g. an interface and a USB mic) never run at exactly the same speed. einmessen measures the difference in every recording and resamples the recording to undo it, so it doesn't harm the result. The value is a health check: it should be similar from run to run. A sudden change, or a value above 100 ppm, usually means a device runs at another sample rate than expected or its clock slipped. With mic and outputs on one interface it's close to 0.

## status.dsp — DSP engine
- short: DSP engine (digital signal processing): the filter calculator running in this browser.
- why: Its state: loading, ready or failed, and whether it came from this computer (works offline) or online.
- learn: einmessen designs its filters with Python libraries (numpy, scipy) that run inside the browser through Pyodide. They load the first time a design is needed, which takes a few seconds, then stay ready until the page is reloaded. The status shows loading, ready or failed, and whether the code came from this computer (local, works offline) or from the internet (online, needs a connection the first time).

## ctl.status-more — More status
- short: More status: shows the status items that don't fit in the bar at this window width.
- why: Nothing is hidden for good: widen the window, or open this, to see devices, calibration, drift and storage.
- learn: The status bar at the bottom shows the most important items. In a narrow window the rest move into this popover instead of being cut off. Each item works the same there: hover for its explanation, click to go where it's set. The sound level, the output state and STOP stay visible in the top bar in every view.

## status.engine — Audio adapter
- short: Audio adapter: which audio path is active: real devices (WebAudio) or a simulated room.
- why: Set when the page opens. In the simulated room nothing reaches your speakers; it's for trying the app and for tests.
- learn: einmessen reaches sound through an adapter. WebAudio uses the browser's audio system with your real interface and mic: that's the one that makes sound. The simulated room calculates what a mic would record in a model room, so every view works without hardware and without any sound. The adapter is chosen by the page address (real audio needs an explicit “?audio=live”), never by a button, so you can't switch to real sound by accident.


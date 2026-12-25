# einmessen — project context

Read `README.md` first (goal, architecture, the owner's decisions).

## Current Mission
Measurement engine + SPA + Pyodide design pipeline (US-001…US-005, selected per D-010). Details and status: `docs/project/status.md`.

## Team process
Protocol: `~/mobile/gabriela-bogk/team-protocol/orchestration.md`. Project config: `.claude/team/config.md`,
consultation matrix: `.claude/team/consultation-matrix.md`, project lessons: `.claude/team/lessons-learned.md`.
State: `docs/project/` (stories, status, decisions, defects). **ToDos, stories and bugs live there, not in this file.**

## Related
- `../rew-api/design/METHOD.md` — the method developed with REW, with the rationale for every step. **The reference.**
- `../rew-api/scripts/design_fir.py` — numpy implementation of that method.
- `../mugge` — **out of scope for now (D-029)**; considered later. Target system for later re-integration. Its own team process applies there (`.claude/team/`); this
  directory is standalone. **Never access mugge's Pi from here.**
- mugge `src/room-correction/room_correction/` — pure numpy/scipy library (cut-only correction, crossover, verify,
  coeffs_store). Can be reused via Pyodide.

## Rules
- **No live call without an end-to-end dress rehearsal** (owner, 2026-12-24: "Another day wasted, and not a single successful measurement yet"). Before the owner is asked to the rig, the complete flow she will run (ladder → measurement → result) must pass unattended in sim in an owner-like room: rumble, door and voice bursts, a quiet start, the mic reading 10–20 dB low. Intermediate states are never tested live. Her session is one sequence, start → one attestation → result. The rehearsal runs through the page and the same audio path the live page uses: the real WebAudio adapter (capture worklet, gate worklet), e.g. via the loopback mode, not only the sim adapter; any absolute figure the owner will see (dB SPL, dB(A)) is checked against an external reference (REW's own value, read-only, or a calibrator) beforehand; and every user control the session needs is checked present, visible and clickable, with screenshots of each main view that the team lead looks at before handing over a build (owner, 2026-12-25: "taking a screenshot to validate all UI elements are actually there and usable. Like the buttons in the LAS.") (L-P16; owner, 2026-12-25: "We moved exactly nowhere within a day. Heck, not even a simple db(Z) calculation is correct!").
- **No features without the owner** (owner, 2026-12-25: "Do not randomly introduce features without consulting with me", after the team designed a 10-minute idle auto-disarm, which would cut a 2-hour live show). Behaviour she didn't ask for (timers, re-confirmations, auto-stops, refusals) is a labelled proposal in status.md and is not built until she says yes. Defect fixes and safety conditions on features she asked for may proceed.
- **NEVER let the owner's setup leak into the code** (owner, 2026-12-24). Rig values (her REAPER fingerprint, per-output gains, device names such as BlackHole or USBStreamer, channel maps, crossover frequencies) belong only in local per-setup profile data. They never go into code, policy constants, product defaults, specs or UI texts. Tests use fixtures. Every brief, review and commit gets checked for this (BUG-079 is the open instance from D-057).
- **Cut only, always.** No filter may be > 0 dB at any frequency (check after windowing as well).
- **Level safety:** every audio output has a hard cap, fade ramps and an emergency stop. The amp chain is far
  more powerful than needed. Warn the owner before anything produces sound; she chooses the level.
- Be clear about direct output to the USBStreamer: that bypasses REAPER's attenuation (−27/−25 dB).
- With ReaVerb **bypassed**, REAPER passes at 0 dB (the wet attenuation is gone too).
- **Chain check before any live output = read only** (D-007 forbids only changes): read the REAPER state (track volumes, FX enabled/bypass,
  ReaVerb wet/dry, routing) without writing, and compare it with the **reference snapshot** of the owner-authorised state (2026-12-22:
  ReaVerbs on Tops/Sub bypassed, faders as the owner left them). If anything would be louder than the reference (higher fader/wet,
  newly unbypassed FX with gain > 0 dB, different routing) or can't be read → **don't play**, report to the orchestrator.
  Plus at the start of every live session the **level ladder** (pink noise −50 → at most −35 dBFS RMS per channel, abort if the mic levels look wrong). Both: D-018.
- Commit regularly via the Change Manager (D-027); never commit local/ or private fixtures.
- **Playwright browser: one user at a time, via the lock file `/tmp/einmessen-browser.lock`.** Take the lock before every Playwright use with an atomic create-if-absent (e.g. `set -C; echo "name time" > /tmp/einmessen-browser.lock`), never a plain overwrite; release it right after, and only delete it if it carries your own name (L-P07); if the lock is taken, don't touch the browser. Stale lock (> 30 min with no server activity) → ask the orchestrator, don't break it yourself. `context.route`-blocking of all external requests hung the tool for 30 min (QE, 2026-12-22): use the request log instead.
- **Browser automation only via the `playwright-mcp` tool**. **Never** use the `playwright-chrome` MCP / CDP attach to the system Chrome or the owner's profile for einmessen (AD §14, D-033). **Live preflight (AD challenges.md §17, replaces the webdriver check, which doesn't work since the playwright-mcp Chrome reports webdriver=false):** (1) every Chrome/Chromium with `--remote-debugging-port/-pipe` uses a profile under `~/Library/Caches/ms-playwright/mcp-chrome-*`, no other one; (2) nothing listens on `127.0.0.1:9222`; (3) read-only in the page: origin `http://localhost:8765`, adapter as expected, `policy.kind === 'strict'`; (4) `local/safety-unlock.json` doesn't exist; plus no other audio playing (e.g. TIDAL). The WebAudio adapter only opens with an explicit `?audio=live`. Any deviation → no sound.
- **Local servers only via `tests/serve.py` (Cache-Control: no-store)**, also for :8765 (`python3 -I tests/serve.py 8765`). Plain `python -m http.server` lets Chrome serve stale ES modules after edits (BUG-037: cached verify.js → "integer frames").
- **Agents never tick "I'm at the rig and can reach STOP"** in the safety check (D-050 amendment 2): agent runs always use strictRamp (a ramp from −50 dBFS before every measurement, ≤ 0.6 dB/s).
- **Agents never click "I changed the amplifier gain"** in a ladder result (AD challenges.md §40 AG-1): for agents it is the only acoustic detector of a changed amplifier gain.
- **Agents never use the "I have just checked the chain" operator attestation** (architecture §3.1, D-056/CC20-1): above −35 dBFS, agent runs attest only via the QE harness with a fresh D-018 chain-check GO (source 'chain-check').
- **Agents never tick the "Before any sound" safety statements** ("amplifier chain at a safe gain", "a limiter is in the chain", "nobody next to a speaker") and never confirm protection or power data. These are statements about the physical rig, and only the owner makes them (AD §65; the permission system also denies them). The owner also starts the first sound herself ("▶ Level ladder"); agents observe read-only.
- **Before any sound, other audio apps feeding the output are silent or quit** (TIDAL, Mixxx; AD §62 MX-1 / §65); the owner confirms.
- **Agents never touch Mixxx** (or any other app feeding BlackHole). einmessen shares BlackHole 1–3 with Mixxx's outputs: music from Mixxx near full scale can exceed the owner tops' rating, and neither the chain check nor einmessen's STOP can see or stop it (AD challenges.md §62 MX-1). The live preflight requires the owner's confirmation that Mixxx has no deck playing and no auto-DJ, or is quit.
- **Full REAPER chain reads (`chain_snapshot.py` full/--reference, chunk + FX-param reads) only while REAPER's transport is stopped:** check playState first. Never during playback, and never during the owner's sessions (a full read can cause an audible dropout in her playback; this happened once on 2026-12-24 ~10:3x UTC). There is no REAPER watch mode (owner, 2026-12-25).
- **Agents never enter, edit or confirm protection or power data on the owner's behalf in a live session, and never enter or confirm a per-output chain gain** (SAFE-2 source c, AD challenges.md §55; agent runs use only the approved reference constant and chain-check GOs).
- Autonomous tests: only pink noise, ≤ −35 dBFS RMS, channels 1–3, never change REAPER/REW (D-007). **D-056 (owner, 2026-12-23): the cap rises to −20 dBFS RMS once the AE's re-derivation, the AD review and worker-engine's change have landed; until then −35 applies.**

## ToDo (historical; new work items → `docs/project/user-stories.md` and `defects.md`)
- [x] Spike T1, T3–T5 passed (2026-12-22, results in `spike/README.md`): browser-only works; T4 timing matches REW within 0.02 ms
- [x] Spike T2: Ch 1/2/3 play L/R/Sub correctly (owner, 2026-12-22)
- [x] Decided after the spike: browser-only (WebAudio + Pyodide), no helper needed
- [ ] Measurement engine: periodic multi-noise + Hadamard (+ cyclic prefix, drift correction from the spike), noise/coherence estimate from the
      segment-to-segment variation, transfer functions per channel, log sweep, acoustic timing reference; validate against REW (rew-api irs.npz, same positions)
- [ ] Bring over the rew-api pipeline (Pyodide), plus head-position weighting
- [ ] SPA views: setup/level, live TF + coherence, measurement wizard, results, variant comparison, export
- [ ] mugge adapter (signal-gen RPC with per-channel buffers, PCM v2 WebSocket); needs mugge US-121, US-160, US-171, F-037

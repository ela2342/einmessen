# einmessen — Project Lessons Learned

(Filled per Rule 6.)

- L-P01 (2026-12-22, spike): simulate DSP analysis against known truth before the first room test — that caught the missing cyclic prefix and drift correction (otherwise ~5 samples error, 30 dB instead of 65 dB separation).
- L-P02 (2026-12-22, spike): broadband peak/noise figures are misleading for band-limited channels (sub) and with room decay in the window → SNR per frequency from block-to-block variation.
- L-P03 (2026-12-22, worker-engine/AE): the spike's pass-1 drift estimate (single segment, sign known) fails with **two equally loud channels**: the other channels enter coherently. Fix: crosstalk-free Hadamard template (engine-spec v1.4 E-23). Also: parabolic peak interpolation has ~0.1 samples of bias → exact interpolation. Lesson: simulation cases always include "channels with equal level/delay" (degenerate cases), not just distinct ones. The spike only worked because L/R/Sub differed.

- **L-P07 (2026-12-23): take the browser lock atomically.** worker-ui checked the lock (free), then wrote it a few seconds later with a plain `echo … > lock`; the QE had taken it in between, so the overwrite replaced the QE's lock, worker-ui's guarded delete later removed it, and its src edits landed mid-run (the QE's after-matrix had to restart). The QE's own "check, then write" had the same race. Rule (now in CLAUDE.md): create the lock only atomically (`set -C`/noclobber; a failed create means "taken"), delete it only if it carries your name, and make no edits under test while another agent's announced run is in progress.

- **L-P08 (2026-12-23): the orchestrator checks wall-clock time against announced durations.** The QE announced a "~15 min" stop_matrix run at 11:29Z; the orchestrator waited without checking until the owner pointed it out at 16:53Z: the run had died hours earlier (no process, a stale lock, no report). Twice today the owner caught the team waiting for nothing. Rule: when someone announces a run, note its expected end; at 2× the estimate, check (`date -u`, the lock age, `pgrep`), and send one status message. An hourly session cron now does this check.

- **L-P09 (2026-12-24): crossing messages between reviewers cause rule flip-flops; the team lead closes the loop.** On the SAFE-2 chain-gain source, the architect conceded to the AD's earlier position while the AD, in parallel, accepted the architect's stricter one. Each then "finalised" the other's superseded view, and the rule flipped three times in five minutes, while the AE, UX and worker-engine each acted on a different version (lockout texts written, then retracted). Rule: when two reviewers must agree on a safety rule, one of them (the architect) collects both positions and sends ONE consolidated ruling only after an explicit "agreed" on that exact text. If outcomes flip, the team lead decides and freezes the rule ("no further changes without asking me"). Workers don't build on a ruling until the consolidated line arrives.
  Addendum (same day): the team lead made it worse by sending a freeze and then a cancel that crossed it, so the file and the broadcast disagreed again. What ended it: the architect asked before re-broadcasting, and the team lead declared the written document (architecture §3.1) the single source of truth: "if a message contradicts the document, the document wins". Use that from the start: decide in the document, then point everyone at it, instead of restating the rule in messages.

## L-P10: report commit hashes only after reading git's output (2026-12-24)
The CM reported a wrong commit hash three times in one day: the report was written in the same step as the commit, before git's output was visible. **Rule:** commit, then read `git log -1 --oneline` in a separate step, then report the hash from that output. The orchestrator checks hashes with `git log` before relaying them to the owner.

## L-P11: rehearse through the page, not only the harness (2026-12-24)
Tonight's harness rehearsal was green, but the owner's page failed in three ways the harness bypassed: the UI ladder always runs every channel; the sequence attestation didn't carry L→R in the UI path; and the cal-load button was swallowed by Playwright's file-chooser interception. **Rule:** the live gate is a rehearsal of the owner's exact flow through the served page (tests/e2e/rehearsal_page.py) on the exact hash that will be frozen.

## L-P12: hotfix first means hotfix first (2026-12-24)
With the owner waiting, the CM merged two lanes before committing the live hotfix, despite two instructions, which cost ≈ 35 min. Crossed messages also parked an approved fix (hf3). **Rule:** a live hotfix is the only commit until the live tree has moved; a "replaces my earlier message" note goes in the summary line; the orchestrator checks `git log` instead of assuming the order was followed.

## L-P13: a finished run is reported the moment it finishes (2026-12-25)
Twice tonight, a gating result sat unreported: the CM's green BUG-092 tiers (≈ 40 min) and the QE's green 2c29889 page rehearsal (≈ 55 min). Both runs had finished, and the owner's morning gate waited on nothing. Background runs end silently, and the agent only "collects" them when it next looks. **Rule:** start gating runs in the foreground, or with a completion notification the agent acts on at once; a gating result goes out as one line in the same turn it lands. The orchestrator's stall check treats "no process + no report" as stalled after 2× the run's usual length (rehearsal ≈ 20 min, full tiers ≈ 15 min).

## L-P14: "green" means the named tests ran on that exact file state (2026-12-25)
worker-engine reported a BUG-016 code fix as green and sent it to the CM, who staged it, before running the position-watch test it affected. That test was red: the fix changed the Z values the thresholds are calibrated on. **Rule:** a "green" report names the test files run and states that they ran on the exact file state being handed over. Any edit after the run makes the report void. The CM checks `git diff --cached` against the reported file list before committing.
  Addendum (2026-12-25, the team lead's own): I reversed a decision (task split out, then in) while the CM and worker-engine were mid-step. The CM committed and merged the "out" version before reading the "in" one, which cost an extra merge and a second rehearsal. **Rule:** don't reverse a decision on in-flight work by message alone. First tell the CM "hold <branch>" and wait for its ack, then send the new decision.

## L-P15: park a two-owner change on a branch in one step, never by toggling halves (2026-12-25)
The BB3 package spanned worker-engine's engine files and the QE's fixtures, which depend on each other. When it was pulled out of main, each owner reverted or restored its half in response to the other's (crossed) messages, and main flipped between two broken half-states four times in ~10 min. **Rule:** to move a multi-owner change out of main, the CM first commits the complete set as one WIP commit on a lane, then ONE named owner reverts all of it in main in a single step, confirmed by `git status`. The other owners don't touch those files in main. The orchestrator sends one instruction naming that owner, not one to each side.

## L-P16: a rehearsal must run the live code path, and absolute numbers need an external reference (2026-12-25)
The owner's morning session ended without a measurement, for two reasons the green overnight rehearsals couldn't see. (1) The page rehearsals ran on the sim adapter. Her live page runs the real WebAudio adapter (capture worklet, gate worklet, live check payloads), and an unguarded UI callback throwing on the second ladder programme silently killed the ladder checks while the ramp continued (BUG-102). (2) The SPL figure was only ever checked against our own formula. Against REW it was 8.99 dB low because of a wrong nominal constant (BUG-101). **Rule:** a live gate rehearses the same adapter, client, worker and message path the live page uses (the loopback mode). Any absolute figure shown to the owner (SPL, dB(A)) is checked against an external reference (REW's own value via read-only API, a calibrator) before a session relies on it.

## L-P17 — A test on uncommitted code is not a test (2026-12-25)
**What happened:** worker-engine kept 13 modified files uncommitted in main's working tree for hours. Other workers' and the CM's test runs ran in that tree (one spurious red test; the CM's "unit 811/0" for 3087491 ran with worker-engine's unstaged changes present). Nobody could say which code a result belonged to.
**Owner:** "No test using uncommitted code is ever valid. That's a super bad habit and will set you up for failure."
**Rule:** commit first (WIP on a lane branch is fine), then test that commit in a clean detached checkout (`git worktree add --detach /tmp/einmessen-test-<hash> <hash>`). Every report names the hash. Dirty-tree results are never evidence for a commit request, review, "green" or an owner build. Main's working tree holds no long-running WIP.

## L-P18 — The orchestrator owns the critical path (2026-12-25)
**What happened:** BUG-102 (filed in the morning, priority 1) and BUG-101 sat for ~6 hours without reaching a build. The fix lived uncommitted in main's tree. Then a deadlock: worker-engine waited for the AD's review before requesting a commit, while the AD only reviews commit hashes. And the CM ran every test tier itself, so everything queued behind it. The orchestrator spent the time on side work (README, Pages, re-analysing telemetry) and noticed nothing until the owner asked. Owner: "Someone failed at orchestrating the work. Gee, I wonder whose job that is."
**Rule:** the team lead keeps one list of what blocks the owner's next live session, recording owner, what it waits for and since when, and checks it at every message. Any circular wait or idle hand-off gets resolved at once. Side work comes after it. The team lead never does analysis or code work itself; requests to check something go back to the responsible worker.

## L-P19 — Git writes never follow a skippable cd (2026-12-25)
In `cd $main && git worktree add -b X … && cd $wt && …; git merge …`, the worktree add failed because the branch already existed. The `cd` was skipped, but the merge after the `;` ran in main's tree and made an untested local merge commit on main (3615211; not pushed, landed forward via the QE's tested lane). **Rule:** every git write uses an explicit `git -C <worktree>`; a command that must run inside a new worktree goes in its own call, after its creation is confirmed; check `git branch --list <name>` before creating a branch, and `git -C <wt> branch --show-current` before every merge; use `set -e` in multi-step scripts.

## L-P20 — Screenshots at the owner's real viewport, not a convenient one (2026-12-25)
I judged "A/C/Z are visible" from a 1440×900 screenshot, and told the owner her complaint was a harness artefact. The QE then found that below ~900 px viewport height the dock collapses to a compact strip with no A/C/Z or Slow/Fast at all. Her 1440×900 MacBook with Chrome's toolbars gives a viewport of roughly 1440×780, so the defect was exactly what she saw. **Rule:** UI gates and the team lead's screenshot check cover every main view at the owner's real viewport (≈1440×780) and a common laptop size (1366×768), plus 1440×900. Never mark a FAIL as "expected" or "harness" without checking it at her size.

## L-P21 — Bundle same-owner, same-file changes into one change set (2026-12-25)
I queued worker-engine's BUG-114, BUG-112, the timer removals and the AE's ladder fixes as separate landings. Each touched the same governor and adapter files and needed the same full engine test and the same AD review, so every one paid the full cost again, and every landing moved main under the others. Owner: "Three small changes, each carrying the load of a heavy test. You could as well ship all of that in one change set." **Rule:** changes by one owner to the same files that need the same heavy test and review go into one change set: one lane, one test run, one review, one landing. Split only when one part is a real blocker that has to ship earlier.

## L-P22: a gate must not hold the whole machine (2026-12-25)
The owner-build gate ran loopback, sim and layout as one ~1 h chain under `slot.sh --quiet`, and main was frozen for all
of it, docs lanes included. For its loopback part, no worker could run even a targeted test. The drain didn't even buy a
quiet machine (load 6–10). Owner: "So we are back at simple bugs in a one hour test blocking all progress, huh?"
**Rule:** gates run in CI (workflow_dispatch on a hash, parallel jobs, artefacts), not on the shared machine. Locally,
only the timing-critical part may hold all slots, and only briefly. A freeze covers code landings only; docs-only lanes
keep landing, because they carry over to the build.

## L-P23: rig data leaves the code into the app, not into a side channel (2026-12-25)
When D-068 removed her chain constants from the code, the team lead moved them into a hand-edited file,
`local/output-profiles.json`, because an older agent rule said a chain gain may not be entered from inside einmessen.
worker-engine built the file reader and matching, the UX and worker-ui wrote texts for it, and the owner then asked why
the file existed at all. Owner: "One more irresponsible detour." **Rule:** setup data a user knows about her own rig is
entered in the app, like every other setup value, unless she asks otherwise. An agent-safety rule ("agents never enter
X") is enforced in the harness, never by taking the input away from her. Before inventing a new mechanism (a file, a
flag, a mode), ask: would a normal user of this tool expect it? If not, it is a proposal to her, not a build.

## L-P24: a live symptom is fixed only when a test reproduces it (2026-12-25)
At 12:01 and 12:03 the owner's ladder failed live: L's checks ran, then R got exactly one check and nothing more. The
team lead asked for the cause at the L→R switch with a test on the real audio path. What landed was BUG-102 (a safe
checks-stalled stop), and it was accepted as the fix without a test reproducing her symptom. In the evening the team
lead then attributed her failure to BUG-120 (a ladder decision bug found in the CI gate) without checking her telemetry;
worker-engine's check showed it didn't fit (L hadn't early-stopped; R's capture stream had failed silently). Owner:
"Didn't you find that bug, like, 8 hours ago already?" **Rule:** a bug from a live session closes only when a test
reproduces the owner's exact symptom before the fix and passes after it, on the path she used. One passing live run doesn't close an intermittent bug. A fix that only makes the failure safe is a mitigation; the bug stays open until the cause is found. Before
linking a new finding to her symptom, check it against her telemetry.

## L-P25: every stop condition is a way to fail a real measurement (2026-12-25)
Owner: "Every single one of these rules is a failure to deliver a measurement under pressure in a real life situation." and "The time, energy and tokens that went into building such a useless feature. I weep." The team (AD proposals, AE thresholds, worker builds) added nine level-ladder stops nobody asked for. They were tested only in a simulator, where the sub was low-passed and the room was well behaved. The first time one ran on a real rig, a correctly wired, unfiltered sub, it stopped her session. All nine are now deleted.
- A new stop, refusal or threshold is a feature. It needs her yes before anyone specifies or builds it, whoever proposes it.
- A reviewer's job is to find wrong assumptions, not to add rules (owner: "Their job is to detect incorrect assumptions, not to produce bullshit safety rules.").
- Before a check can stop a live run, ask: what does it do on a normal, imperfect real rig (no crossover yet, a noisy room, an amp waking up)? If the simulator can't show that case, the check isn't ready.

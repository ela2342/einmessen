# Resuming the work in a fresh session or on another machine

This is how to pick the work up again from the repository alone. Owner: team lead. The current state lives in
`docs/project/status.md` (PM), `defects.md` and `user-stories.md`. This page says where to look and how to rebuild the
working setup. The lane table at the end is a snapshot with a date; trust `git` and status.md over it.

## 1. Read, in this order
1. `CLAUDE.md`: the rules, including today's process rules (commit first, one branch per worker, tests in
   proportion, CI, reviews).
2. `.claude/team/owner-agreements.md`: the owner's standing preferences, the rejected features and how to talk to her.
3. `.claude/team/config.md` (the team shape and roles), `consultation-matrix.md`, and `lessons-learned.md` (L-P16 to
   L-P19 are the newest).
4. `docs/project/status.md`: what's in flight, the open owner questions, and the proposals awaiting her.
5. `docs/project/decisions.md` (D-001 to D-067) and `defects.md` (open BUGs, with owners).

## 2. Machine setup
- **Clone:** `git clone https://github.com/ela2342/einmessen.git ~/hacks/einmessen`, then `git fetch origin` to get
  every `lane/*` branch that was pushed.
- **Tools:**
  - Node 24, e.g. via `nix shell nixpkgs#nodejs`.
  - Python 3 with numpy and scipy for the py tier: set `EINMESSEN_PYTHON`.
  - Pyodide: `src/design/tools/fetch-pyodide.sh`, verified against the committed checksums once lane/pages has landed.
- **Git-ignored data that a clone doesn't have:** the owner's private fixtures (`tests/fixtures/private/`), generated
  fixtures (`tests/fixtures/rew/`, rebuilt by `tests/fixtures/make_fixtures.py` where possible), the REAPER reference
  snapshot (`tests/live/reference/`) and live telemetry (`tests/live/out/`). Tests needing them skip cleanly. CI runs
  without them.
- **Worktrees:** one per lane, at `~/hacks/einmessen-wt/<lane>`, created with
  `git worktree add ~/hacks/einmessen-wt/<lane> lane/<lane>`. Nobody works in main's working tree.
- **Servers:** always `python3 -I tests/serve.py <port>`.
  - **:8765, the owner's live page:** served from a detached worktree `~/hacks/einmessen-live` at the commit chosen for
    her. Move it only per the dress-rehearsal rule (mic-only SPL checks excepted, see status.md). Always check what
    it serves with `git -C ~/hacks/einmessen-live log -1` (or `curl localhost:8765/version.json`), never a remembered
    hash.
  - **:8790, the preview:** a `git archive` of `preview/all` in `/tmp/einmessen-preview-<hash>`, with `vendor/pyodide`
    linked.
  - **Lanes use their own ports** (e.g. the SLM rig on 8794).
- **Test tooling:**
  - `tests/slot.sh` is the machine-wide test semaphore (6 slots / `--heavy` 3 / `--quiet` all, once lane/qe-harness has
    landed; 2 slots before that).
  - `tests/test_hash.sh <hash> <tiers>` runs a clean checkout of exactly one commit.
  - The CI workflow `.github/workflows/ci.yml` runs the full tiers on every pushed branch, once lane/pages has landed.
- **Browser:** for agents, only `playwright-mcp`, under `/tmp/einmessen-browser.lock`. Its Chrome has no mic permission.
  Page rehearsals use the harness's own headless Chromium.

## 3. Restarting the team
- The team is listed in `.claude/team/config.md`. Spawn the members afresh, with the protocol from
  `~/mobile/gabriela-bogk/team-protocol/orchestration.md` and the project's `.claude/team/orchestration.md`.
- Each worker gets its lane and worktree from the table below, or from `git branch -a`, and reads the lane's recent
  commits (`git log main..lane/<x>`) to pick up where it left off.
- **Everything not pushed to origin is lost on another machine.** The CM pushes every lane to origin, after the push
  scan, at least at the end of each working block.

## 4. Snapshot of the lanes (2026-12-25, ~14:40 local)
- **main 10565d4** (pushed) has:
  - the SPL fix BUG-101 (verified live within 0.1 dB of REW on 4ae5c87);
  - the README with its screenshot;
  - worker-ui's ui-main fixes;
  - all of today's rules, decisions and records.

**Critical path to the owner's next live session (ladder → measurement → result with real sound):**

| Lane | Owner | State | Next |
|---|---|---|---|
| lane/engine-fix | worker-engine | BUG-102 (checks-stalled stop, guarded callbacks, real-worklet test), BS-1, worklet multi-stream fix | merge main, proportional tests or CI, AD's final review, then main |
| lane/loopback | worker-live | loopback audio mode (real WebAudio path, sinkId none) | merge main after engine-fix lands, then the QE's gate rehearsal on that hash under `slot.sh --quiet` |
| :8765 | team lead | 4ae5c87 (SPL fix only; the ladder still has BUG-102 and BUG-107: don't use the ladder on it) | the rehearsed build after both rows above |

**In parallel:**

| Lane | Owner | State |
|---|---|---|
| lane/pages | worker-live | GitHub Pages deploy, baked-in Pyodide, offline service worker, ci.yml. Pushed. Open: the AD's SW-1 (no SW on loopback origins plus a :8765 preflight check), the browser acceptance in CI |
| lane/slm-rig | worker-design | SLM comparison rig (einmessen vs REW read-only vs an IEC reference) for BUG-103, BUG-106 and the 5 Hz readout. The AD's RE-3 exception scope is OK (RW-1/RW-2) |
| lane/spec | audio-engineer | engine-spec v1.109–v1.121 (E-80 derivation with sources, the gain rule, E-61b/c/d). Don't merge 47653cf. Land after a PM docs review |
| lane/ux | ux-specialist | ux-spec v1.155 (gain texts) |
| lane/ui | worker-ui | preview-only extras (banner fix, labels) |
| lane/qe-harness | quality-engineer | 6-slot semaphore (424bd51), hero-shot harness |
| lane/pm, lane/arch, lane/lead | PM, architect, team lead | docs; land often |
| preview/all 733b32a | CM | the preview merge for :8790 |

**Parked or obsolete:**
- lane/bb3 (BB-3, WIP; under the freeze) and lane/override (D-064 overrides; next after BUG-102) are parked.
- lane/engine-s2, lane/live, lane/docs (superseded by lane/spec), lane/qe (WIP on an old base), lane/cm (holds the
  dropped 3615211, delete it) and lane/ad (not merged, D-067) are stale. Ask the owning worker before reusing any of
  them, and delete them once confirmed.

**Next after the critical path:**
- worker-engine: the timer and watch-mode code removals, BUG-104, BUG-103 and E-61c (5 Hz readout, filter latency),
  BUG-106 (Z) from the rig data, E-80 v1.121 and 'unsupported-gain', then D-064 on lane/override.
- The architect: retire docs/challenges.md per D-067, after the next live build.

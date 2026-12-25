# Resuming the work in a fresh session or on another machine

This is how to pick the work up again from the repository alone. Owner: team lead. The current state lives in
`docs/project/status.md` (PM), `defects.md` and `user-stories.md`. This page says where to look and how to rebuild the
working setup. The lane table at the end is a snapshot with a date; trust `git` and status.md over it.

## 1. Read, in this order
1. `CLAUDE.md`: the rules, including today's process rules (commit first, one branch per worker, tests in
   proportion, CI, reviews).
2. `.claude/team/owner-agreements.md`: the owner's standing preferences, the rejected features and how to talk to her.
3. `.claude/team/config.md` (the team shape and roles), `consultation-matrix.md`, and `lessons-learned.md` (L-P16 to
   L-P21 are the newest).
4. `docs/project/status.md`: what's in flight, the open owner questions, and the proposals awaiting her.
5. `docs/project/decisions.md` (D-001 to D-068) and `defects.md` (open BUGs, with owners).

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
  - There is no preview server any more: the owner only tests main (owner-agreements.md).
  - **Lanes use their own ports** (e.g. the SLM rig on 8794).
- **Test tooling:**
  - `tests/slot.sh` is the machine-wide test semaphore (6 slots / `--heavy` 3 / `--quiet` all; on main since 27bc339).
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

## 4. Snapshot of the lanes (2026-12-25, evening)
- **main b17a871** (pushed, frozen for the QE's owner-build gate) has everything from the earlier snapshot plus:
  engine-fix (BUG-102, BS-1, KS-1), BUG-107, BUG-108, BUG-111 and BUG-113 (c79adea), BUG-103 latency (b8fb2ca),
  E-80 v1.121 (e2e16b6), the retirement of stored 'rew' verifications (59af383) and the loopback mode.
- **GitHub Pages** is live with the offline service worker (pages.yml deploys without a test gate until CI is fixed).
- **:8765** still serves 4ae5c87 (SPL fix only; don't use the ladder on it). It moves to the gated main commit plus
  BUG-114.

**Order after the gate report** (code lanes ff-only first, then docs lanes no-ff):

| Lane | Owner | State |
|---|---|---|
| lane/ui-main | worker-ui | nav rework + BUG-114 UI fix (38c80c2, AD OK). A text reorder from the UX follows; UX OK on the final hash. Lands first |
| lane/qe-harness | quality-engineer | page-rehearsal harness (50525e6) |
| lane/slm-rig | worker-design | SLM comparison rig (74f3754). Parked live use until the owner is back at the rig (BUG-106 data) |
| lane/bug110 | worker-live | export README driver-id warnings (86900ba, UX OK) |
| lane/bug109 | worker-live | CI sharded over 4 runners (fca65d8); then ci.yml goes back to running on push |
| lane/engine-fix | worker-engine | ONE change set (WIP 89f228c): BUG-114 sim pacing, BUG-112/D-068 device choice (chain gain as an optional setup field; the profile file was dropped), the timer and watch-mode removals, the AE's two ladder fixes. One test, one AD review, one landing. D-064 overrides follow as the next set |
| lane/spec, lane/arch, lane/pm, lane/lead, lane/ux | AE, architect, PM, team lead, UX | docs, land no-ff after the code lanes |

**Parked or obsolete:** lane/bb3, lane/override (D-064, after engine-fix), and the stale lanes listed in the previous
snapshot (lane/engine-s2, lane/live, lane/docs, lane/qe, lane/cm, lane/ad): ask the owning worker, then delete.

**Open owner questions** (none blocking) are in status.md: the SW update notice, black-box and left/right alignment,
the watchdog attestation reset, the minimum-phase cal shape, chain constants as a file or a setup entry, the room-noise
hint, and a REW-like wide-band Z if the rig confirms BUG-106's hypothesis.

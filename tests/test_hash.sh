#!/bin/sh
# tests/test_hash.sh <commit> [tiers...] — run tests/run.js on EXACTLY <commit> in a clean detached worktree (L-P17:
# "No test using uncommitted code is ever valid"). Creates its OWN worktree /tmp/einmessen-test-<hash>.XXXXXX (mktemp, unique
# per run: BUG-140, two runs on one hash once shared a path and one's cleanup removed the other's checkout), links only the
# git-ignored fixtures, refuses a dirty checkout, runs through tests/slot.sh --heavy, prints the hash, and removes only the
# worktree THIS run created.
# Env: EINMESSEN_AGENT (lock owner, default $USER), EINMESSEN_REPO (default: this script's repo), KEEP=1 keeps the
# worktree and prints its path; EINMESSEN_TEST_DIR=<that path> reuses it (e.g. to run py after sim in the same tree, so
# the sim artifacts are there; a reused tree is never removed by this run), EINMESSEN_S2_TAKES as usual.
set -u
[ $# -ge 1 ] || { echo "usage: $0 <commit> [tiers...]" >&2; exit 2; }
R=${EINMESSEN_REPO:-$(cd "$(dirname "$0")/.." && git rev-parse --path-format=absolute --git-common-dir | sed 's#/\.git$##')}
H=$(git -C "$R" rev-parse --short "$1^{commit}") || exit 2; shift
MINE=
if [ -n "${EINMESSEN_TEST_DIR:-}" ]; then
  W=$EINMESSEN_TEST_DIR                                    # reuse a KEEP=1 tree; the HEAD check below still applies
  [ -d "$W" ] || { echo "EINMESSEN_TEST_DIR $W does not exist"; exit 2; }
else
  W=$(mktemp -d "/tmp/einmessen-test-$H.XXXXXX") || exit 2
  git -C "$R" worktree add -q --detach "$W" "$H" || { rmdir "$W" 2>/dev/null; exit 2; }
  MINE=1
fi
cd "$W" || exit 2
for p in tests/fixtures/rew tests/fixtures/private vendor/pyodide; do   # (tests/live/reference: unused since the GO harness's removal, §19.4)
  [ -e "$R/$p" ] && [ ! -e "$p" ] && ln -s "$R/$p" "$p"
done
mkdir -p tests/reports
if [ -n "$(git status --porcelain --untracked-files=no)" ] || [ "$(git rev-parse --short HEAD)" != "$H" ]; then
  echo "NOT CLEAN or not at $H — refusing"; git status --short | head; exit 2
fi
echo "testing $(git log -1 --format='%h %s')"
if command -v node >/dev/null 2>&1; then NODE="node"; else NODE="nix shell nixpkgs#nodejs --command node"; fi
# shellcheck disable=SC2086
EINMESSEN_AGENT=${EINMESSEN_AGENT:-$USER} "$R/tests/slot.sh" --heavy $NODE tests/run.js "$@"
rc=$?
echo "result for $H: rc=$rc"
if [ -n "$MINE" ] && [ -z "${KEEP:-}" ]; then cd / && git -C "$R" worktree remove --force "$W"
else echo "worktree kept: $W"; fi
exit $rc

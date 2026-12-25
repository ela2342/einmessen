#!/bin/sh
# tests/test_hash.sh <commit> [tiers...] — run tests/run.js on EXACTLY <commit> in a clean detached worktree (L-P17:
# "No test using uncommitted code is ever valid"). Creates /tmp/einmessen-test-<hash>, links only the git-ignored
# fixtures, refuses a dirty checkout, runs through tests/slot.sh --heavy, prints the hash, removes the worktree.
# Env: EINMESSEN_AGENT (lock owner, default $USER), EINMESSEN_REPO (default: this script's repo), KEEP=1 keeps the
# worktree (e.g. to run py after sim in the same tree, so the sim artifacts are there), EINMESSEN_S2_TAKES as usual.
set -u
[ $# -ge 1 ] || { echo "usage: $0 <commit> [tiers...]" >&2; exit 2; }
R=${EINMESSEN_REPO:-$(cd "$(dirname "$0")/.." && git rev-parse --path-format=absolute --git-common-dir | sed 's#/\.git$##')}
H=$(git -C "$R" rev-parse --short "$1^{commit}") || exit 2; shift
W=/tmp/einmessen-test-$H
[ -d "$W" ] || git -C "$R" worktree add -q --detach "$W" "$H" || exit 2
cd "$W" || exit 2
for p in tests/fixtures/rew tests/fixtures/private vendor/pyodide tests/live/reference; do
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
if [ -z "${KEEP:-}" ]; then cd / && git -C "$R" worktree remove --force "$W"; fi
exit $rc

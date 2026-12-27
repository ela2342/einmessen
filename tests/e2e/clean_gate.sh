#!/bin/zsh
# L-P17 clean-commit page rehearsal: the UI gate (S1 + S2) with the harness from THIS checkout and the app from a clean
# detached checkout of <app-hash>. Run it from a clean detached checkout of the harness commit, never from a working tree:
#
#   git worktree add --detach /tmp/qe-harness-<h> <h> && cd /tmp/qe-harness-<h>
#   EINMESSEN_AGENT=<name> tests/slot.sh --quiet tests/e2e/clean_gate.sh <app-hash> <port> [sim|realtime|loopback]
#   sim = S1 + S2 at simspeed 20; realtime = S1 at simspeed 1 (wall-clock timers, BUG-108); loopback = S1 + S2 (P1–P3, design, export) on the real WebAudio path, in the noisy AND the default room (E2E_ROOM="r1 r2" to choose);
#   layout = the SLM switch sweep over every view and laptop size (tests/e2e/slm_layout.py);
#   rig = the SLM comparison page (tests/e2e/slm_rig_page.py): fake mic + mocked REW, its own rig_server.py on a free port
#   from the app checkout (the <port> server is unused by it);
#   E2E_PART=s1|s2 limits sim/realtime/loopback to one of the two rehearsal files; in sim, E2E_PART=blocks|noisy runs only
#   that extra pass (each part fits one foreground call). sim adds two S1 passes: Method Blocks, and Continuous in the noisy
#   room, whose ladder confirms ABOVE −35 dBFS, so the start under the one sequence attestation is covered (78e68bb loopback)
#
# Refuses to start if either checkout has modified or untracked files, and re-checks both at the end. The log names both
# hashes. Optional env: E2E_HERO_DIR (README shots), E2E_SESSION_NAME (default "Living room"), E2E_ROOM.
set -e
A=${1:?usage: clean_gate.sh <app-hash> <port> [sim|realtime|loopback|layout|rig]} P=${2:?port} MODE=${3:-sim}
HROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
H=$(git -C "$HROOT" rev-parse --short HEAD)
dirty() { git -C "$1" status --porcelain --untracked-files=normal | grep -v -e '^?? tests/fixtures/private$' -e '^?? vendor/pyodide$' || true; }
[ -z "$(dirty "$HROOT")" ] || { echo "ABORT harness checkout $HROOT is not clean:"; dirty "$HROOT"; exit 1; }
AD=/tmp/qe-app-$A
[ -d "$AD" ] || git -C "$HROOT" worktree add --detach "$AD" "$A" >/dev/null
A=$(git -C "$AD" rev-parse --short HEAD)
[ -z "$(dirty "$AD")" ] || { echo "ABORT app checkout $AD is not clean:"; dirty "$AD"; exit 1; }
[ ! -e "$AD/local/safety-unlock.json" ] || { echo "ABORT $AD/local/safety-unlock.json exists"; exit 1; }
# the git-ignored vendored Pyodide (the design needs it; no CDN fallback any more), linked like tests/test_hash.sh does
VEND=${EINMESSEN_PYODIDE_DIR:-$HOME/hacks/einmessen/vendor/pyodide}
[ -e "$AD/vendor/pyodide" ] || { [ -d "$VEND" ] && ln -s "$VEND" "$AD/vendor/pyodide"; } || echo "WARN no vendored Pyodide at $VEND: the design will fail"
# the private (git-ignored) topology fixture, read-only, from the main tree
PRIV=${EINMESSEN_PRIVATE_FIXTURES:-$HOME/hacks/einmessen/tests/fixtures/private}
[ -e "$HROOT/tests/fixtures/private" ] || ln -s "$PRIV" "$HROOT/tests/fixtures/private"
if curl -s -o /dev/null "http://127.0.0.1:$P/"; then echo "ABORT port $P already in use"; exit 1; fi
(cd "$AD" && exec python3 -I tests/serve.py "$P" >/dev/null 2>&1) &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
for i in {1..40}; do curl -s -o /dev/null "http://127.0.0.1:$P/index.html" && break; sleep 0.25; done
echo "=== START $(date -u +%H:%M:%SZ) · harness $H (clean) · app $A (clean, $AD) on :$P · $MODE · load $(sysctl -n vm.loadavg)"
export PLAYWRIGHT_BROWSERS_PATH=$(nix build --no-link --print-out-paths nixpkgs#playwright-driver.browsers)
EXPR='let p = (builtins.getFlake "nixpkgs").legacyPackages.${builtins.currentSystem}; in p.python3.withPackages (ps: [ps.playwright])'
export E2E_REHEARSAL=1 E2E_BASE=http://127.0.0.1:$P E2E_HASH=$A${E2E_TOPOLOGY:+-$(basename "${E2E_TOPOLOGY%.json}")} E2E_UI_GATE=1 E2E_SESSION_NAME=${E2E_SESSION_NAME:-Living room}
cd "$HROOT"
ROOMS=(${=E2E_ROOM:-default})
if [ "$MODE" = loopback ]; then
  # her whole session (ladder, P1–P3, design, export) in EVERY room: a quiet room early-stops the ladder, a noisy one doesn't
  # (worker-live 2026-12-25: "first channel early-stops → next channel's ramp doesn't rise" hid in the noisy room only)
  export E2E_AUDIO=loopback
  ROOMS=(${=E2E_ROOM:-living-room-noisy default})
  FILES=(tests/e2e/rehearsal_page.py tests/e2e/rehearsal_page_s2.py)
elif [ "$MODE" = layout ]; then          # the SLM layout sweep: every view at 1440×780, 1366×768, 1280×720, 1440×900
  FILES=(tests/e2e/slm_layout.py)
elif [ "$MODE" = rig ]; then             # the SLM comparison page, served from the app checkout by its own rig_server.py
  export E2E_APP_DIR=$AD
  FILES=(tests/e2e/slm_rig_page.py)
elif [ "$MODE" = realtime ]; then        # S1 (ladder + one position) in the sim at simspeed=1: wall-clock timers see real time
  export E2E_SIMSPEED=1 E2E_HASH=$A-realtime
  FILES=(tests/e2e/rehearsal_page.py)
else
  FILES=(tests/e2e/rehearsal_page.py tests/e2e/rehearsal_page_s2.py)
  BLOCKS_PASS=1                          # plus one S1 with Method: Blocks (the Hadamard path), when the page offers the choice
  NOISY_PASS=1                           # plus one S1 Continuous in the noisy room: its ladder confirms above −35 dBFS
fi
# E2E_PART=s1|s2: run only that file (so each part fits one foreground call of ≤ 10 min and is reported the moment it ends)
case "${E2E_PART:-}" in
  s1) FILES=(tests/e2e/rehearsal_page.py) ;;
  s2) FILES=(tests/e2e/rehearsal_page_s2.py) ;;
  blocks|noisy) [ "$MODE" = sim ] || { echo "ABORT E2E_PART=$E2E_PART is a sim pass"; exit 1; }; FILES=() ;;
esac
rc=0
for room in $ROOMS; do
  if [ "$MODE" = loopback ]; then export E2E_ROOM=$room E2E_HASH=$A-loopback-$room; echo "=== room $room"; fi
  for f in $FILES; do
    echo "=== $f"; nix shell --impure --expr "$EXPR" --command python3 -I -B "$f" || rc=1
  done
done
if [ -n "${BLOCKS_PASS:-}" ] && { [ -z "${E2E_PART:-}" ] || [ "$E2E_PART" = blocks ]; } && [ -z "${E2E_METHOD:-}" ] && grep -q 'measure-method-' "$AD/src/ui/views/measure.js" 2>/dev/null; then
  echo "=== tests/e2e/rehearsal_page.py (Method: Blocks)"
  E2E_METHOD=blocks E2E_HASH=$E2E_HASH-blocks nix shell --impure --expr "$EXPR" --command python3 -I -B tests/e2e/rehearsal_page.py || rc=1
fi
if [ -n "${NOISY_PASS:-}" ] && { [ -z "${E2E_PART:-}" ] || [ "$E2E_PART" = noisy ]; } && [ -z "${E2E_METHOD:-}" ]; then
  echo "=== tests/e2e/rehearsal_page.py (room living-room-noisy: ladder above −35 dBFS)"
  E2E_ROOM=living-room-noisy E2E_ABOVE_ATTEST=1 E2E_HASH=$E2E_HASH-noisy nix shell --impure --expr "$EXPR" --command python3 -I -B tests/e2e/rehearsal_page.py || rc=1
fi
echo "=== still clean: harness $([ -z "$(dirty "$HROOT")" ] && echo yes || echo NO) · app $([ -z "$(dirty "$AD")" ] && echo yes || echo NO)"
echo "=== END $(date -u +%H:%M:%SZ) · harness $H · app $A · rc $rc · load $(sysctl -n vm.loadavg)"
exit $rc

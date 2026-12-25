#!/usr/bin/env bash
# Live preflight, the shell half (test-plan §5.2 item 0, AD §17 + MX-1 + D-059). READ-ONLY: it changes nothing, takes no lock,
# starts nothing, never touches REAPER beyond one GetPlayState read, never touches Mixxx/TIDAL. Exit 0 = all PASS, 1 = a FAIL.
# The page half is tests/live/preflight_page.js (origin, ?audio=live, no service worker, strict policy, cap): a read-only
# browser_evaluate on the owner's :8765 tab.
#     bash tests/live/preflight.sh
cd "$(dirname "$0")/../.." || exit 2
fail=0
ok() { printf 'PASS  %s\n' "$*"; }
bad() { printf 'FAIL  %s\n' "$*"; fail=1; }
note() { printf 'NOTE  %s\n' "$*"; }

# (a) every remote-debugging Chrome uses a Playwright MCP profile
profiles=$(ps -axo command | grep -iE 'chrom' | grep -E 'remote-debugging-(port|pipe)' | grep -v grep | sed -nE 's/.*--user-data-dir=([^ ]+).*/\1/p' | sort -u)
if [ -z "$profiles" ]; then note "no remote-debugging Chrome running yet (the MCP browser starts on first navigate)"
elif echo "$profiles" | grep -qv "/Library/Caches/ms-playwright/mcp-chrome-"; then bad "a debug Chrome with a non-MCP profile: $profiles"
else ok "debug Chrome profiles: $(echo "$profiles" | xargs -n1 basename | tr '\n' ' ')"; fi
# (b) nothing on 9222
if lsof -nP -iTCP:9222 -sTCP:LISTEN >/dev/null 2>&1; then bad "something listens on 127.0.0.1:9222"; else ok "nothing on 9222"; fi
# (d) no unlock file
if test -e local/safety-unlock.json; then bad "local/safety-unlock.json exists"; else ok "no local/safety-unlock.json"; fi
# D-068 route pin (agent runs): the owner's approved route must exist as local data; the page's ROUTE line is then checked
# with tests/live/route_pin.py (exact label + channel count). Missing = NO-GO for agent sound.
ar=${EINMESSEN_APPROVED_ROUTE:-tests/fixtures/private/approved-route.json}
if test -e "$ar"; then ok "approved route present ($ar); check the page's ROUTE line with tests/live/route_pin.py"; else bad "no approved route ($ar): agent runs may not play (D-068); the owner or worker-engine provides it"; fi
# browser lock: report only (the harness takes it atomically itself)
if test -e /tmp/einmessen-browser.lock; then note "browser lock held: $(cat /tmp/einmessen-browser.lock)"; else ok "browser lock free"; fi
# MX-1: Mixxx (report; the owner's confirmation comes via the team lead)
if pgrep -fl -i mixxx >/dev/null; then note "Mixxx RUNNING — needs the owner's confirmation (no deck, no auto-DJ) via the team lead"; else ok "Mixxx not running"; fi
# other audio: TIDAL (report; the owner confirms it's stopped)
if pgrep -f "TIDAL.app/Contents/MacOS/TIDAL" >/dev/null; then note "TIDAL process running — the owner must have it stopped"; else ok "TIDAL not running"; fi
# server and build
v=$(curl -s --max-time 3 http://localhost:8765/version.json) && ok ":8765 /version.json $v" || bad ":8765 not answering"
# REAPER: one light read (GetPlayState) — full reads only when stopped (memory: reaper-full-read-only-when-stopped)
ps=$(python3 -I -B -c "
import importlib.util
sp=importlib.util.spec_from_file_location('cs','tests/live/chain_snapshot.py'); cs=importlib.util.module_from_spec(sp); sp.loader.exec_module(cs)
r=cs.ReadOnlyReaper()
try: print(r.call('GetPlayState'))
finally: r.close()" 2>&1 | tail -1)
case "$ps" in 0) ok "REAPER transport stopped (GetPlayState 0)";; *) bad "REAPER GetPlayState = $ps (must be 0)";; esac
# watch: must NOT be running before the team lead's go
if pgrep -f "chain_snapshot.py --watch" >/dev/null; then note "a chain watch is running"; else ok "no chain watch running (starts on the team lead's go)"; fi
# D-059 telemetry: the newest log and its age (records must arrive after the page reload)
t=$(ls -t tests/live/out/telemetry-*.jsonl 2>/dev/null | head -1)
if [ -n "$t" ]; then age=$(( $(date +%s) - $(stat -f %m "$t") )); note "newest telemetry log $(basename "$t"), last write ${age}s ago, $(wc -l < "$t" | tr -d ' ') records"
else note "no telemetry log yet (expected before the page reload)"; fi
exit $fail

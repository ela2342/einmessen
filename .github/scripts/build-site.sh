#!/usr/bin/env bash
# Assemble the GitHub Pages site (and its local rehearsal): index.html, src/, vendor/ (incl. the pinned, verified
# vendor/pyodide/ with its licences), LICENSE and a static version.json. Never tests/, docs/, spike/ or local/.
#   .github/scripts/build-site.sh <out-dir> <commit-sha>
set -euo pipefail
OUT="${1:?usage: build-site.sh <out-dir> <commit-sha>}"; SHA="${2:?usage: build-site.sh <out-dir> <commit-sha>}"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "commit must be a full 40-hex sha, got '$SHA'" >&2; exit 1; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
"$ROOT/src/design/tools/fetch-pyodide.sh" --verify >/dev/null \
  || { echo "vendor/pyodide does not match the committed manifest: run src/design/tools/fetch-pyodide.sh" >&2; exit 1; }
rm -rf "$OUT"; mkdir -p "$OUT/vendor"
cp "$ROOT/index.html" "$ROOT/LICENSE" "$OUT/"
cp -R "$ROOT/src" "$OUT/src"
cp -R "$ROOT/vendor/." "$OUT/vendor/"
printf '{"commit": "%s", "dirty": false}\n' "$SHA" > "$OUT/version.json"
find "$OUT" \( -name '.DS_Store' -o -name '__pycache__' -o -name '*.pyc' \) -prune -exec rm -rf {} +
touch "$OUT/.nojekyll"                                            # serve files as they are (no Jekyll processing)
# Offline service worker: OFF in this deploy (AD SW-1 first: no SW on loopback origins). Without "sw": true in
# version.json the page never registers one. To enable: SW=1 .github/scripts/build-site.sh …
if [ "${SW:-0}" = 1 ]; then
  node "$ROOT/.github/scripts/make-sw.mjs" "$OUT" "$SHA"            # offline service worker + "sw": true in version.json
  [ -f "$OUT/sw.js" ] && grep -q '"sw":true' "$OUT/version.json" || { echo "sw.js was not generated" >&2; exit 1; }
fi
for bad in tests docs spike local; do [ ! -e "$OUT/$bad" ] || { echo "$bad/ must not be published" >&2; exit 1; }; done
echo "site: $(find "$OUT" -type f | wc -l | tr -d ' ') files, $(du -sh "$OUT" | cut -f1) in $OUT"

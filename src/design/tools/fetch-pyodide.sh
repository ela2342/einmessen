#!/usr/bin/env bash
# Fetch the pinned Pyodide runtime + the packages einmessen_design needs into vendor/pyodide/ (architecture §2, AD A-11).
# After this, the app makes zero runtime network requests (the design worker prefers vendor/pyodide/ over the CDN).
#
#   src/design/tools/fetch-pyodide.sh            download (network!) and write vendor/pyodide/README.md with SHA-256s
#   src/design/tools/fetch-pyodide.sh --verify   offline: re-check every file against vendor/pyodide/README.md
#
# Integrity: package wheels are verified against the sha256 in Pyodide's own pyodide-lock.json (what loadPackage
# checks too). The core files have no published hash list per file; their SHA-256s are recorded in README.md on the
# first download (trust on first use) and every later run / --verify must reproduce them.
# Needs: bash, curl, shasum (or sha256sum), python3 (stdlib json only).
set -euo pipefail

VERSION="0.27.2"
BASE="https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/"
PACKAGES=(numpy)                       # keep in sync with PYODIDE_PACKAGES in src/design/config.js
CORE=(pyodide.js pyodide.mjs pyodide.asm.js pyodide.asm.wasm python_stdlib.zip pyodide-lock.json)

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
DEST="$ROOT/vendor/pyodide"
README="$DEST/README.md"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

verify() {
  [ -f "$README" ] || { echo "no $README (run without --verify first)" >&2; exit 1; }
  local bad=0 n=0
  while read -r hash file; do
    n=$((n + 1))
    if [ ! -f "$DEST/$file" ]; then echo "MISSING $file"; bad=1; continue; fi
    got="$(sha256 "$DEST/$file")"
    if [ "$got" != "$hash" ]; then echo "MISMATCH $file"; bad=1; else echo "ok $file"; fi
  done < <(sed -n 's/^| `\([0-9a-f]\{64\}\)` | `\([^`]*\)` |.*$/\1 \2/p' "$README")
  [ "$n" -gt 0 ] || { echo "no hashes found in $README" >&2; exit 1; }
  [ "$bad" -eq 0 ] && echo "vendor/pyodide: all $n files verified" || exit 1
}

if [ "${1:-}" = "--verify" ]; then verify; exit; fi

mkdir -p "$DEST"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for f in "${CORE[@]}"; do
  echo "fetch $f"; curl -fsSL --retry 2 -o "$tmp/$f" "$BASE$f"
done

# Packages + their dependencies from the lock file; verify each wheel's sha256 against the lock.
python3 -I - "$tmp/pyodide-lock.json" "${PACKAGES[@]}" > "$tmp/wheels.txt" <<'PY'
import json, sys
lock = json.load(open(sys.argv[1]))["packages"]
todo, seen = list(sys.argv[2:]), []
while todo:
    p = todo.pop().lower()
    if p in seen:
        continue
    if p not in lock:
        sys.exit(f"package {p} not in pyodide-lock.json")
    seen.append(p)
    todo += lock[p].get("depends", [])
for p in seen:
    print(lock[p]["file_name"], lock[p]["sha256"])
PY
while read -r file hash; do
  echo "fetch $file"; curl -fsSL --retry 2 -o "$tmp/$file" "$BASE$file"
  got="$(sha256 "$tmp/$file")"
  [ "$got" = "$hash" ] || { echo "SHA-256 mismatch for $file (lock $hash, got $got)" >&2; exit 1; }
done < "$tmp/wheels.txt"

# Trust on first use for the core files: if a README exists, the new download must match it.
if [ -f "$README" ]; then
  while read -r hash file; do
    if [ -f "$tmp/$file" ] && [ "$(sha256 "$tmp/$file")" != "$hash" ]; then
      echo "SHA-256 of $file differs from the recorded one in $README; refusing to replace" >&2; exit 1
    fi
  done < <(sed -n 's/^| `\([0-9a-f]\{64\}\)` | `\([^`]*\)` |.*$/\1 \2/p' "$README")
fi

files=("${CORE[@]}"); while read -r file _; do files+=("$file"); done < "$tmp/wheels.txt"
for f in "${files[@]}"; do mv "$tmp/$f" "$DEST/$f"; done
{
  echo "# vendor/pyodide — Pyodide ${VERSION} (git-ignored; fetched by src/design/tools/fetch-pyodide.sh)"
  echo
  echo "Source: ${BASE}  · Licence: MPL-2.0 (Pyodide), BSD-3-Clause (numpy)  · Fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Packages: ${PACKAGES[*]} (+ dependencies; wheels verified against pyodide-lock.json)."
  echo
  echo "| SHA-256 | File | Bytes |"
  echo "|---|---|---|"
  for f in "${files[@]}"; do echo "| \`$(sha256 "$DEST/$f")\` | \`$f\` | $(wc -c < "$DEST/$f" | tr -d ' ') |"; done
} > "$README"
echo "wrote $README"
verify

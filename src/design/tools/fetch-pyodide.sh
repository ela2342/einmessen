#!/usr/bin/env bash
# Fetch the pinned Pyodide runtime, the packages einmessen_design needs and their licence texts into vendor/pyodide/
# (architecture §2, AD A-11). The app loads Pyodide ONLY from vendor/pyodide/ (no CDN at runtime): after this, the page,
# the design and the export make no request to any other origin. The GitHub Pages build runs this script too.
#
#   src/design/tools/fetch-pyodide.sh            download (network) unless vendor/pyodide/ already verifies; then verify
#   src/design/tools/fetch-pyodide.sh --verify   offline: check every file against the committed manifest
#
# Integrity: every file (core, wheels, licences) must match the COMMITTED manifest
# src/design/tools/pyodide-<version>.sha256 (no trust on first use); any mismatch or missing file fails. The wheels are
# additionally checked against Pyodide's own pyodide-lock.json. Changing the version = a reviewed manifest change.
# Licences: Pyodide MPL-2.0 (LICENSE from the Pyodide repository at the version tag), numpy BSD-3-Clause (LICENSE.txt
# from the pinned wheel's dist-info), both written next to the runtime.
# Needs: bash, curl, shasum (or sha256sum), python3 (stdlib only).
set -euo pipefail

VERSION="0.27.2"
BASE="https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/"
LICENSE_URL="https://raw.githubusercontent.com/pyodide/pyodide/${VERSION}/LICENSE"
PACKAGES=(numpy)                       # keep in sync with PYODIDE_PACKAGES in src/design/config.js
CORE=(pyodide.js pyodide.mjs pyodide.asm.js pyodide.asm.wasm python_stdlib.zip pyodide-lock.json)

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
DEST="$ROOT/vendor/pyodide"
MANIFEST="$ROOT/src/design/tools/pyodide-${VERSION}.sha256"
README="$DEST/README.md"

# BUG-146: a CDN hiccup (503) must not fail a CI gate: retry for up to ~1 min per file with a fixed delay; a hard failure
# still fails the script (and nothing unverified is ever installed: every file is checked against the manifest below)
CURL=(curl -fsSL --connect-timeout 20 --retry 6 --retry-delay 10 --retry-connrefused)
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
[ -f "$MANIFEST" ] || { echo "no manifest $MANIFEST" >&2; exit 1; }

# check_dir DIR [quiet]: every manifest entry present in DIR with the pinned SHA-256
check_dir() {
  local dir="$1" quiet="${2:-}" bad=0 n=0
  while read -r hash file; do
    [ -n "$hash" ] || continue
    n=$((n + 1))
    if [ ! -f "$dir/$file" ]; then [ -n "$quiet" ] || echo "MISSING $file"; bad=1; continue; fi
    got="$(sha256 "$dir/$file")"
    if [ "$got" != "$hash" ]; then [ -n "$quiet" ] || echo "MISMATCH $file (pinned $hash, got $got)"; bad=1; else [ -n "$quiet" ] || echo "ok $file"; fi
  done < "$MANIFEST"
  [ "$n" -gt 0 ] || { echo "no hashes in $MANIFEST" >&2; return 1; }
  return "$bad"
}

# check_exact DIR [quiet] (BUG-146, AD): check_dir AND nothing else in DIR. A restored CI cache could carry files the
# manifest does not list (a stray or a poisoned entry), and pages.yml publishes vendor/pyodide/: the only entries
# allowed are the manifest's files and README.md, as regular files (no symlinks, no subfolders).
check_exact() {
  local dir="$1" quiet="${2:-}" bad=0 entry name
  check_dir "$dir" "$quiet" || bad=1
  [ -d "$dir" ] || return 1
  while IFS= read -r -d '' entry; do
    name="${entry#"$dir"/}"
    if [ -L "$entry" ] || [ ! -f "$entry" ] || { [ "$name" != "README.md" ] && ! awk '{print $2}' "$MANIFEST" | grep -qxF -- "$name"; }; then
      [ -n "$quiet" ] || echo "UNLISTED $name"; bad=1
    fi
  done < <(find -H "$dir" -mindepth 1 -print0)       # -H: follow DEST itself if it is a symlink, nothing below it
  return "$bad"
}

if [ "${1:-}" = "--verify" ]; then check_exact "$DEST" && echo "vendor/pyodide: all files match $(basename "$MANIFEST"), nothing else"; exit; fi
if check_exact "$DEST" quiet; then echo "vendor/pyodide already matches $(basename "$MANIFEST")"; exit 0; fi

# anything else (missing, changed or unlisted files): start from an empty folder, so no leftover sits next to the install.
# rm on the path itself: a symlinked vendor/pyodide (lane worktrees) loses only the link, never its target's files.
rm -rf -- "$DEST"
mkdir -p "$DEST"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
for f in "${CORE[@]}"; do echo "fetch $f"; "${CURL[@]}" -o "$tmp/$f" "$BASE$f"; done

# Packages + their dependencies from the lock file; each wheel also against the lock's sha256.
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
  echo "fetch $file"; "${CURL[@]}" -o "$tmp/$file" "$BASE$file"
  got="$(sha256 "$tmp/$file")"
  [ "$got" = "$hash" ] || { echo "SHA-256 mismatch for $file (lock $hash, got $got)" >&2; exit 1; }
done < "$tmp/wheels.txt"

echo "fetch LICENSE (Pyodide, MPL-2.0)"; "${CURL[@]}" -o "$tmp/LICENSE-pyodide.txt" "$LICENSE_URL"
python3 -I - "$tmp" <<'PY'
import glob, os, sys, zipfile
tmp = sys.argv[1]
whl = [w for w in glob.glob(os.path.join(tmp, "numpy-*.whl"))]
if len(whl) != 1:
    sys.exit("expected exactly one numpy wheel")
z = zipfile.ZipFile(whl[0])
lic = [n for n in z.namelist() if n.endswith(".dist-info/LICENSE.txt")]
if len(lic) != 1:
    sys.exit("numpy wheel: no unique dist-info/LICENSE.txt")
open(os.path.join(tmp, "LICENSE-numpy.txt"), "wb").write(z.read(lic[0]))
PY

# every downloaded file must match the committed manifest, and nothing outside it is installed
check_dir "$tmp" || { echo "download does not match $(basename "$MANIFEST"); refusing to install" >&2; exit 1; }
while read -r _ file; do [ -n "$file" ] && mv "$tmp/$file" "$DEST/$file"; done < "$MANIFEST"
{
  echo "# vendor/pyodide — Pyodide ${VERSION} (git-ignored; fetched by src/design/tools/fetch-pyodide.sh)"
  echo
  echo "Source: ${BASE} · Pinned by src/design/tools/$(basename "$MANIFEST") · Fetched: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "Licences: Pyodide MPL-2.0 (LICENSE-pyodide.txt), numpy BSD-3-Clause (LICENSE-numpy.txt)."
  echo "Packages: ${PACKAGES[*]} (+ dependencies; wheels also verified against pyodide-lock.json)."
} > "$README"
check_exact "$DEST" && echo "vendor/pyodide: all files match $(basename "$MANIFEST"), nothing else"

"""Shared helpers for the Python (T3) tests. Native numpy via `nix develop ~/hacks/rew-api`.

The design code under test lives in src/design/ (importable package, no Pyodide imports in the core,
see docs/test-plan.md §1.1). src/design/py is put on sys.path, so tests `import einmessen_design`.
"""
import json, os, sys, unittest

TESTS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(TESTS)
FIXTURES = os.path.join(TESTS, "fixtures")
REW = os.path.join(FIXTURES, "rew")
MIC = os.path.join(FIXTURES, "mic")              # UMIK-1 cal, versioned (D-030)
PRIVATE = os.path.join(FIXTURES, "private")      # git-ignored; legacy location of the cal (before D-030)
DESIGN_PY = os.path.join(REPO, "src", "design", "py")   # package einmessen_design (architecture.md §2)
for p in (DESIGN_PY, REPO):
    if p not in sys.path:
        sys.path.insert(0, p)


def read_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def rew_path(*parts):
    return os.path.join(REW, *parts)


def require_rew(*parts):
    """Skip (visibly) if a generated REW fixture is missing. A REVIEW gate run must show zero skips."""
    p = rew_path(*parts)
    if not os.path.exists(p):
        raise unittest.SkipTest(f"fixture missing: {os.path.relpath(p, REPO)} (run tests/fixtures/make_fixtures.py)")
    return p


def require_private(name):
    """A mic-cal fixture: tests/fixtures/mic/ (versioned, D-030), else the old git-ignored tests/fixtures/private/."""
    p = os.path.join(MIC, name)
    if not os.path.exists(p):
        p = os.path.join(PRIVATE, name)
    if not os.path.exists(p):
        raise unittest.SkipTest(f"private fixture missing: {os.path.relpath(p, REPO)} (run tests/fixtures/make_fixtures.py)")
    return p


def load_rew_set(which="new"):
    """{'MLP L': ir, 'MLP L t0': t0, ...} in the same key convention as design_fir.load_irs()."""
    import numpy as np
    m = read_json(require_rew(which, "manifest.json"))
    out = {}
    for it in m["items"]:
        out[f"{it['position']} {it['channel']}"] = np.fromfile(rew_path(which, it["file"]), dtype="<f4").astype(float)
        out[f"{it['position']} {it['channel']} t0"] = np.array(it["t0"])
    return out

#!/usr/bin/env python3
"""Write the native (CPython) reference for the QE's D-PAR browser comparison (test-plan D-PAR, AD T-12).

    nix develop ~/hacks/rew-api --command python3 -I -B tests/browser/dump_native_parity.py < /dev/null

Same inputs and parameters as the Pyodide page (QE fixtures, cal 7161942, roll-off from the old seat with preset dj):
writes tests/fixtures/rew/parity/<VAR>_<role>.f64 (diagnostics.tapsFloat64, LE) and <VAR>.json (dipMask, levelMask,
level, alignment, versions). Generated data, not committed.
"""
import json, os, platform, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "py")); sys.path.insert(0, os.path.join(HERE, "..", "py", "validation"))
import helpers                      # noqa: E402  (puts src/design/py on sys.path)
import test_rew_regression as R    # noqa: E402
import einmessen_design as ed      # noqa: E402
import scipy                       # noqa: E402

OUT = helpers.rew_path("parity")
os.makedirs(OUT, exist_ok=True)
for variant in R.VARIANTS:
    res = ed.design(list(R.measurements("new")), R.params(variant), R.cal(), diagnostics=True)
    dg = res["diagnostics"]
    for role, t in dg["tapsFloat64"].items():
        np.asarray(t, dtype="<f8").tofile(os.path.join(OUT, f"{variant}_{role}.f64"))
    meta = {"variant": variant, "preset": R.VARIANTS[variant],
            "dipMask": {k: np.asarray(v).astype(int).tolist() for k, v in dg["dipMask"].items()},
            "levelMask": {k: np.asarray(v).astype(int).tolist() for k, v in dg["levelMask"].items()},
            "level": res["level"], "alignment": {"delay": res["alignment"]["subDelaySamples"], "polarity": res["alignment"]["polarity"]},
            "versions": {"python": platform.python_version(), "numpy": np.__version__, "scipy": scipy.__version__}}
    with open(os.path.join(OUT, f"{variant}.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, default=float)
    print(variant, {r: len(t) for r, t in dg["tapsFloat64"].items()}, meta["alignment"])

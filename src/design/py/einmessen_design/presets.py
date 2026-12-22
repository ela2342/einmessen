"""Design presets. The defaults live ONLY in src/design/presets.json (read by JS getPresets() and by this module).

dj            = rew-api variant EA  (design_fir.py EA 5 --rolloff-from …): phase correction, zero-phase sub HP, 500 ms
dj-lowlatency = rew-api variant EA0 (… --no-ap --hp-minphase --pre 0.05): no phase correction, min-phase sub HP, 50 ms
live          = everything minimum phase (crossover, sub HP, correction), no phase correction, 2 ms pre, ≤ 10 ms per filter

The file is ../../presets.json relative to this package (src/design/presets.json); the Pyodide worker mounts it at the
same relative place in the Pyodide FS. This is the package's only file read.
"""
import copy
import json
import os

PRESETS_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                            "presets.json")
_cache = None


def load_presets(path=None):
    """{'dj': DesignParams, 'live': DesignParams} from presets.json (cached for the default path)."""
    global _cache
    if path is None and _cache is not None:
        return _cache
    with open(path or PRESETS_PATH, encoding="utf-8") as fh:
        data = json.load(fh)
    if data.get("schemaVersion") != 1:
        raise ValueError(f"presets.json: unsupported schemaVersion {data.get('schemaVersion')!r}")
    out = {k: v for k, v in data.items() if k != "schemaVersion"}
    if path is None:
        _cache = out
    return out


def preset(name):
    """A fresh, fully explicit DesignParams dict for 'dj', 'dj-lowlatency' or 'live'."""
    ps = load_presets()
    if name not in ps:
        raise ValueError(f"unknown preset {name!r} ({', '.join(sorted(ps))})")
    return copy.deepcopy(ps[name])

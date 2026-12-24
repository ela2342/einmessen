"""Shared helpers for the design tests in tests/py/unit (native CPython + numpy; `nix develop ~/hacks/rew-api --command python3 -I …`).

Inputs (all read-only, skipped cleanly when missing):
  ~/hacks/rew-api/design/irs.npz, design/old_position_1/irs.npz, design/FIR_EA*/FIR_EA0* WAVs  (REW_API overrides)
  UMIK-1 cal: $EINMESSEN_MIC_CAL, else tests/fixtures/mic/7161942.txt (versioned, D-030), else ~/Downloads/7161942.txt
  ~/hacks/rew-api/scripts/design_fir.py  — loaded in-process as the numerical oracle (no REW/HTTP calls are made)
"""
import functools, importlib.util, os, struct, sys, unittest, warnings

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
PKG = os.path.join(REPO, "src", "design", "py")
if PKG not in sys.path:
    sys.path.insert(0, PKG)

REWAPI = os.path.expanduser(os.environ.get("REW_API", "~/hacks/rew-api"))
NEW_NPZ = os.path.join(REWAPI, "design", "irs.npz")
OLD_NPZ = os.path.join(REWAPI, "design", "old_position_1", "irs.npz")
WAV = {v: (os.path.join(REWAPI, "design", f"FIR_{v}_Tops.wav"), os.path.join(REWAPI, "design", f"FIR_{v}_Sub.wav"))
       for v in ("EA", "EA0")}
_CAL_CANDIDATES = [os.path.join(REPO, "tests", "fixtures", "mic", "7161942.txt"),       # versioned (D-030), QE-owned
                   os.path.expanduser("~/Downloads/7161942.txt")]
CAL = os.environ.get("EINMESSEN_MIC_CAL") or next((p for p in _CAL_CANDIDATES if os.path.exists(p)), _CAL_CANDIDATES[0])
ORACLE = os.path.join(REWAPI, "scripts", "design_fir.py")
SHELF = 5.0


def require(*paths):
    for p in paths:
        if not os.path.exists(p):
            raise unittest.SkipTest(f"input missing: {p}")


def read_wav_f32(path):
    """Minimal RIFF reader for IEEE float32 WAVs → (sr, array[n, ch])."""
    with open(path, "rb") as fh:
        b = fh.read()
    if b[:4] != b"RIFF" or b[8:12] != b"WAVE":
        raise ValueError(f"{path}: not a RIFF/WAVE file")
    i, fmt, data = 12, None, None
    while i + 8 <= len(b):
        cid, size = b[i:i + 4], struct.unpack("<I", b[i + 4:i + 8])[0]
        body = b[i + 8:i + 8 + size]
        if cid == b"fmt ":
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            data = body
        i += 8 + size + (size & 1)
    tag, nch, sr, _, _, bits = fmt
    if tag != 3 or bits != 32:
        raise ValueError(f"{path}: expected float32 (tag 3), got tag {tag} / {bits} bit")
    return sr, np.frombuffer(data, dtype="<f4").reshape(-1, nch)


@functools.lru_cache(maxsize=None)
def cal():
    require(CAL)
    import einmessen_design as ed
    with open(CAL, encoding="latin-1") as fh:
        c = ed.parse_cal_text(fh.read())
    c["id"] = CAL_ID
    return c


CAL_ID = "umik1-7161942"


REFERENCE_PARAMS = os.path.join(HERE, "rew_reference_params.json")


def _merge(base, over):
    out = dict(base)
    for k, v in over.items():
        if k.startswith("_"):
            continue
        out[k] = _merge(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


def reference_preset(name):
    """A preset with the rew-api reference parameter set overlaid (tests/py/unit/rew_reference_params.json): rig values live only in this test
    fixture, never in src/design/presets.json (CLAUDE.md, BUG-079 class)."""
    import copy, json
    import einmessen_design as ed
    with open(REFERENCE_PARAMS, encoding="utf-8") as fh:
        prof = json.load(fh)
    return copy.deepcopy(_merge(ed.preset(name), prof))


def with_cal_params(p, with_cal=True):
    """Select the calibration in DesignParams (micCalId), or the explicit uncalibrated path (allowUncalibrated)."""
    if with_cal:
        p["micCalId"] = CAL_ID
    else:
        p["micCalId"] = None
        p["allowUncalibrated"] = True
    return p


@functools.lru_cache(maxsize=None)
def measurements(which):
    import einmessen_design as ed
    p = NEW_NPZ if which == "new" else OLD_NPZ
    require(p)
    return tuple(ed.import_npz(p, session_id=which))


@functools.lru_cache(maxsize=None)
def rolloff_old(with_cal=True):
    import einmessen_design as ed
    return ed.rolloff_model(list(measurements("old")), with_cal_params(reference_preset("dj"), with_cal),
                            cal() if with_cal else None,
                            shelf_db=SHELF)


def params_for(variant, with_cal=True):
    """DesignParams reproducing a rew-api variant: EA = preset dj, EA0 = preset dj-lowlatency, both with the roll-off model
    from the old seat (METHOD §13 command lines use --rolloff-from for both)."""
    import einmessen_design as ed
    p = with_cal_params(reference_preset({"EA": "dj", "EA0": "dj-lowlatency"}[variant]), with_cal)
    p["phaseCorrection"]["modelSource"] = "override"
    p["phaseCorrection"]["modelOverride"] = rolloff_old(with_cal)
    return p


@functools.lru_cache(maxsize=None)
def einmessen_result(variant, with_cal=True):
    import einmessen_design as ed
    return ed.design(list(measurements("new")), params_for(variant, with_cal), cal() if with_cal else None,
                     internal=True)


@functools.lru_cache(maxsize=None)
def oracle_module(with_cal=True, tag="run"):
    """Load rew-api design_fir.py as an isolated module (its import only reads the cal file; nothing touches REW).
    tag="pristine" gives a separate instance whose globals are never modified (for constant checks)."""
    require(ORACLE, NEW_NPZ, OLD_NPZ)
    os.environ["MIC_CAL"] = cal_path = CAL
    require(cal_path)
    scripts = os.path.dirname(ORACLE)
    if scripts not in sys.path:
        sys.path.append(scripts)          # for its `import rew, design_common` (stdlib-only helpers, no I/O at import)
    spec = importlib.util.spec_from_file_location(f"rewapi_design_fir_{int(with_cal)}_{tag}", ORACLE)
    mod = importlib.util.module_from_spec(spec)
    with warnings.catch_warnings():
        # design_fir.load_cal leaves its cal file to the GC (rew-api code, not ours); tests run with
        # -W error::ResourceWarning, so silence exactly that while importing the oracle
        warnings.simplefilter("ignore", ResourceWarning)
        spec.loader.exec_module(mod)
    if not with_cal:
        mod.CAL_DB = np.zeros_like(mod.CAL_DB); mod.CAL_INV = np.ones_like(mod.CAL_INV)
    return mod


@functools.lru_cache(maxsize=None)
def oracle_rolloff(with_cal=True):
    o = oracle_module(with_cal)
    o.R_OVERRIDE = None
    return o.rolloff_from(OLD_NPZ, SHELF)


@functools.lru_cache(maxsize=None)
def oracle_result(variant, with_cal=True):
    """(H, info, firs{ch: taps}) of the original code for EA / EA0."""
    o = oracle_module(with_cal)
    R = oracle_rolloff(with_cal)
    with np.load(NEW_NPZ) as z:
        irs = {k.replace("_", " "): z[k] for k in z.files}
    o.POS = [p for p in ["MLP"] + [f"P{i}" for i in range(2, 30)] if f"{p} L" in irs]
    o.R_OVERRIDE = R
    o.USE_AP, o.HP_MINPHASE, o.PRE = {"EA": (True, False, 0.5), "EA0": (False, True, 0.05)}[variant]
    H, info = o.design(SHELF, irs)
    firs = {ch: o.to_fir(H[ch])[0] for ch in o.CH}
    return H, info, firs

"""Marshalling-neutral entry point (architecture §4.1). Identical in CPython and Pyodide; the Pyodide glue
(src/design/py/pyodide_entry.py) only converts JsProxy ⇄ ndarray around ``run_design``.

Wire format: one JSON document plus a flat list of arrays. Inside the JSON an array is referenced as
``{"$a": <index>}``; on the way out the reference also carries the dtype, ``{"$a": i, "t": "f32" | "f64" | "u8" | …}``,
so JS can build the matching typed array. Non-finite floats outside arrays become null (JSON has no NaN).

Ops (meta["op"]):
  version                                   → {version}
  loadMeasurements {sessionKey, measurements, micCal|null}   → {sessionKey, positions, count}
  run              {sessionKey, params, diagnostics?}          → DesignResult
  rolloffModel     {sessionKey, params, shelfDb}              → {f, db}
  predict          {sessionKey, design: {params, filters, curves?, grid?}, positionId, measurementId?} → PredictResult
  compareVerify    {sessionKey, design: {params, filters, level, bands?, curves, grid}, verifyMeasurement, positionId?,
                    measurementId?, micAtPosition?} → VerifyComparison
  importNpz        {npz: $a (uint8), sessionId?, micCalId?}   → {measurements}
  dropSession      {sessionKey}                                → {}
The worker keeps measurements and the spectrum cache per sessionKey, so variant runs don't resend the IRs.
"""
import json
import math
import time

import numpy as np

from . import design as _design
from . import verify
from .npz_import import import_npz

_TYPES = {np.dtype(np.float32): "f32", np.dtype(np.float64): "f64", np.dtype(np.uint8): "u8",
          np.dtype(np.int8): "i8", np.dtype(np.int16): "i16", np.dtype(np.int32): "i32", np.dtype(np.uint16): "u16",
          np.dtype(np.uint32): "u32"}


def decode(obj, arrays):
    """Replace {"$a": i} references by arrays[i] (recursively)."""
    if isinstance(obj, dict):
        if "$a" in obj and len(obj) <= 2 and set(obj) <= {"$a", "t"}:
            return np.asarray(arrays[int(obj["$a"])])
        return {k: decode(v, arrays) for k, v in obj.items()}
    if isinstance(obj, list):
        return [decode(v, arrays) for v in obj]
    return obj


def encode(obj):
    """(json_str, [ndarray…]) for a result tree. Arrays leave as C-contiguous float32/float64/… (no copies to lists)."""
    out = []

    def enc(v):
        if isinstance(v, np.ndarray):
            a = v
            if a.dtype not in _TYPES:
                if np.iscomplexobj(a):
                    raise TypeError("complex arrays cannot be marshalled")
                a = a.astype(np.float64)
            a = np.ascontiguousarray(a)
            out.append(a)
            return {"$a": len(out) - 1, "t": _TYPES[a.dtype]}
        if isinstance(v, dict):
            return {str(k): enc(x) for k, x in v.items() if not str(k).startswith("_")}
        if isinstance(v, (list, tuple)):
            return [enc(x) for x in v]
        if isinstance(v, (np.bool_, bool)):
            return bool(v)
        if isinstance(v, (np.integer,)):
            return int(v)
        if isinstance(v, (float, np.floating)):
            v = float(v)
            return v if math.isfinite(v) else None
        return v

    return json.dumps(enc(obj), allow_nan=False), out


class _Session:
    def __init__(self, measurements, mic_cal):
        self.measurements = measurements
        self.mic_cal = mic_cal
        self.cache = {}


_sessions = {}


def _session(meta):
    key = meta.get("sessionKey")
    if key not in _sessions:
        raise KeyError(f"unknown sessionKey {key!r}: call loadMeasurements first")
    return _sessions[key]


def _mic_cal(mc):
    """MicCal from engine/cal.js (parsed arrays + identity); only f/db/id/sha256/orientation are used."""
    if mc is None:
        return None
    return {"f": np.asarray(mc["f"], dtype=float), "db": np.asarray(mc["db"], dtype=float), "id": mc.get("id"),
            "sha256": mc.get("sha256"), "orientation": mc.get("orientation")}


def call(meta, arrays):
    """Dispatch one op on decoded Python objects; returns a plain result tree (ndarrays allowed)."""
    meta = decode(meta, arrays)
    op = meta.get("op")
    if op == "version":
        return {"version": _design.DESIGN_VERSION}
    if op == "loadMeasurements":
        ms = meta["measurements"]
        _sessions[meta["sessionKey"]] = _Session(ms, _mic_cal(meta.get("micCal")))
        return {"sessionKey": meta["sessionKey"], "positions": [m["positionId"] for m in ms], "count": len(ms)}
    if op == "dropSession":
        _sessions.pop(meta.get("sessionKey"), None)
        return {}
    if op == "run":
        s = _session(meta)
        t0 = time.perf_counter()
        res = _design.design(s.measurements, meta["params"], s.mic_cal, cache=s.cache,
                             diagnostics=bool(meta.get("diagnostics")))
        res["runtimeMs"] = (time.perf_counter() - t0) * 1e3
        return res
    if op == "rolloffModel":
        s = _session(meta)
        return _design.rolloff_model(s.measurements, meta["params"], s.mic_cal,
                                     shelf_db=float(meta.get("shelfDb", 5.0)), cache=s.cache)
    if op == "predict":
        s = _session(meta)
        d = meta["design"]
        return verify.predict_at(s.measurements, d["params"], d["filters"], s.mic_cal, meta.get("positionId"),
                                 meta.get("measurementId"), cache=s.cache,
                                 predicted_average=(d.get("curves") or {}).get("predictedAverage"),
                                 grid_f=(d.get("grid") or {}).get("f"), design_mic_cal=d.get("micCal"))
    if op == "predictionMask":
        s = _session(meta)
        return verify.prediction_mask(s.measurements, meta["design"], s.mic_cal, meta.get("positionId"),
                                      meta.get("measurementId"), cache=s.cache)
    if op == "compareVerify":
        s = _session(meta)
        return verify.compare_verify(s.measurements, meta["design"], s.mic_cal, meta["verifyMeasurement"],
                                     meta.get("positionId"), meta.get("measurementId"),
                                     mic_at_position=bool(meta.get("micAtPosition", True)), cache=s.cache,
                                     input_map=meta.get("inputMap"))
    if op == "importNpz":
        raw = np.asarray(meta["npz"], dtype=np.uint8)
        return {"measurements": import_npz(raw.tobytes(), session_id=meta.get("sessionId", "rew-import"),
                                           mic_cal_id=meta.get("micCalId"))}
    raise ValueError(f"unknown op {op!r}")


def run_design(meta, arrays):
    """meta: dict or JSON string; arrays: list of array-likes. Returns (json_str, [ndarray…])."""
    if isinstance(meta, str):
        meta = json.loads(meta)
    return encode(call(meta, list(arrays)))

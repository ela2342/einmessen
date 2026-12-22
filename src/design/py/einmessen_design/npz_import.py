"""rew-api irs.npz → einmessen Measurement dicts (architecture §3.3; US-004 fixtures).

irs.npz (written by design_fir.load_irs) holds, per position P and channel C: ``P_C`` (IR, float64, REW absolute
timing) and ``P_C_t0`` (REW startTime in s, t = 0 = acoustic timing reference). Each position becomes one Measurement
with channels L (out 0), R (out 1), Sub (out 2). ``ir`` is float32 (the REW data is float32 at the source, so the cast
is exact; this is checked).
"""
import io

import numpy as np

CHANNELS = (("L", 0, "main"), ("R", 1, "main"), ("Sub", 2, "sub"))
_ORDER_HINT = ["MLP"] + [f"P{i}" for i in range(2, 100)]


def _positions(keys):
    found = {k.rsplit("_", 1)[0] for k in keys if not k.endswith("_t0")}
    complete = [p for p in found if all(f"{p}_{c}" in keys and f"{p}_{c}_t0" in keys for c, _, _ in CHANNELS)]
    known = [p for p in _ORDER_HINT if p in complete]
    return known + sorted(set(complete) - set(known))


def import_npz(src, session_id="rew-import", sample_rate=48000, id_prefix=None, created_at=None, mic_cal_id=None):
    """src: path, bytes, or a mapping like np.load(...). Returns a list of Measurement dicts in REW's position order
    (MLP, P2, P3, …), the order design_fir.load_irs uses."""
    if isinstance(src, (bytes, bytearray, memoryview)):
        with np.load(io.BytesIO(bytes(src))) as z:
            return import_npz(dict(z), session_id, sample_rate, id_prefix, created_at, mic_cal_id)
    if isinstance(src, str):
        with np.load(src) as z:
            return import_npz(dict(z), session_id, sample_rate, id_prefix, created_at, mic_cal_id)
    z = src
    keys = set(z.files if hasattr(z, "files") else z.keys())
    pos = _positions(keys)
    if not pos:
        raise ValueError("npz: no complete position (need <pos>_L/_R/_Sub and their _t0)")
    prefix = id_prefix or session_id
    out = []
    for p in pos:
        chans = []
        for role, idx, kind in CHANNELS:
            x = np.asarray(z[f"{p}_{role}"])
            x32 = x.astype(np.float32)
            if not np.array_equal(x32.astype(x.dtype), x):
                raise ValueError(f"npz {p}_{role}: not exactly representable as float32")
            chans.append({"out": idx, "role": role, "kind": kind, "ir": x32,
                          "t0S": float(np.asarray(z[f"{p}_{role}_t0"])),      # float64, REW startTime
                          "sigma2Raw": None, "ambientNoiseRaw": None, "blocks": 0, "quality": None})
        out.append({"schemaVersion": 1, "id": f"{prefix}:{p}", "sessionId": session_id, "positionId": p,
                    "createdAt": created_at, "source": "rew-import", "status": "ok", "sampleRate": sample_rate,
                    "plan": None, "analysis": None, "capture": None,
                    "micCalId": mic_cal_id,          # the cal that belongs to the data; NOT applied (REW IRs are raw)
                    "timeRefS": 0.0, "recording": None, "channels": chans})
    return out

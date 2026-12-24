"""The marshalling entry point einmessen_design.run_design (architecture §4.1), exercised exactly as worker.js +
pyodide_entry.py use it: one JSON string + a flat array list in, (json_str, [ndarray…]) out.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_api.py -v
"""
import json, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import api  # noqa: E402


def js_encode(obj):
    """Python stand-in for src/design/marshal.js encode(): ndarray → {"$a": i}."""
    arrays = []

    def enc(v):
        if isinstance(v, np.ndarray):
            arrays.append(v); return {"$a": len(arrays) - 1}
        if isinstance(v, dict):
            return {k: enc(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [enc(x) for x in v]
        return v
    return json.dumps(enc(obj), allow_nan=False), arrays


def js_decode(js, arrays):
    tags = {"f32": np.float32, "f64": np.float64, "u8": np.uint8}

    def dec(v):
        if isinstance(v, dict):
            if "$a" in v:
                a = arrays[v["$a"]]
                assert a.dtype == tags[v["t"]], (a.dtype, v["t"])
                return a
            return {k: dec(x) for k, x in v.items()}
        if isinstance(v, list):
            return [dec(x) for x in v]
        return v
    return dec(json.loads(js))


def rpc(meta):
    js, arrs = js_encode(meta)
    out_js, out_arrs = ed.run_design(js, arrs)
    for a in out_arrs:
        assert a.flags["C_CONTIGUOUS"]
    return js_decode(out_js, out_arrs), out_js


class Codec(unittest.TestCase):
    def test_roundtrip_and_nan(self):
        js, arrs = api.encode({"a": np.arange(3, dtype=np.float32), "b": [np.zeros(2), 1.5, float("nan")],
                               "_hidden": 1, "n": np.int64(3), "ok": np.bool_(True)})
        d = json.loads(js)
        self.assertEqual(d["a"], {"$a": 0, "t": "f32"})
        self.assertEqual(d["b"][0], {"$a": 1, "t": "f64"})
        self.assertIsNone(d["b"][2])
        self.assertNotIn("_hidden", d)
        self.assertEqual((d["n"], d["ok"]), (3, True))
        back = api.decode(d, arrs)
        np.testing.assert_array_equal(back["a"], [0, 1, 2])

    def test_unknown_op_and_session(self):
        with self.assertRaises(ValueError):
            ed.run_design({"op": "nope"}, [])
        with self.assertRaises(KeyError):
            ed.run_design({"op": "run", "sessionKey": "missing", "params": c.reference_preset("dj")}, [])

    def test_version(self):
        r, _ = rpc({"op": "version"})
        self.assertEqual(r["version"], ed.__version__)


class Flow(unittest.TestCase):
    """loadMeasurements → rolloffModel (old seat) → run dj on the new seat == direct ed.design (same taps)."""

    def test_full_flow_matches_direct_call(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        cal = c.cal()
        mc = {"id": c.CAL_ID, "f": cal["f"], "db": cal["db"], "sha256": "x" * 64, "orientation": 0}
        with open(c.OLD_NPZ, "rb") as fh:
            r, _ = rpc({"op": "importNpz", "npz": np.frombuffer(fh.read(), dtype=np.uint8), "sessionId": "old"})
        old = r["measurements"]
        self.assertEqual(len(old), 8)
        self.assertEqual(old[0]["channels"][0]["ir"].dtype, np.float32)
        rpc({"op": "loadMeasurements", "sessionKey": "old", "measurements": old, "micCal": mc})
        rm, _ = rpc({"op": "rolloffModel", "sessionKey": "old", "params": c.with_cal_params(c.reference_preset("dj")),
                     "shelfDb": 5})
        self.assertEqual(rm["db"].dtype, np.float64)            # float64 kept (bit-exact A8 path)
        np.testing.assert_array_equal(rm["db"], c.rolloff_old()["db"])

        new = [dict(m) for m in c.measurements("new")]
        rpc({"op": "loadMeasurements", "sessionKey": "new", "measurements": new, "micCal": mc})
        p = c.with_cal_params(c.reference_preset("dj"))
        p["phaseCorrection"].update(modelSource="override", modelOverride=rm)
        res, raw = rpc({"op": "run", "sessionKey": "new", "params": p})
        self.assertNotIn("NaN", raw)
        self.assertNotIn("_internal", res)
        ref = c.einmessen_result("EA")
        for a, b in zip(res["filters"], ref["filters"]):
            self.assertEqual(a["role"], b["role"])
            np.testing.assert_array_equal(a["taps"], b["taps"])
        self.assertEqual(res["alignment"]["subDelaySamples"], ref["alignment"]["subDelaySamples"])
        self.assertTrue(res["checks"]["cutOnlyPass"])
        self.assertEqual(res["micCal"], {"id": c.CAL_ID, "sha256": "x" * 64, "orientation": 0})
        self.assertEqual(res["diagnostics"]["dipMask"]["Sub"].dtype, np.uint8)
        self.assertNotIn("tapsFloat64", res["diagnostics"])
        self.assertEqual(res["curves"]["target"].dtype, np.float32)
        # second run reuses the cached spectra (same session) and gives the same taps
        res2, _ = rpc({"op": "run", "sessionKey": "new", "params": p})
        np.testing.assert_array_equal(res2["filters"][2]["taps"], res["filters"][2]["taps"])
        self.assertEqual(len(api._sessions["new"].cache), 21)
        rpc({"op": "dropSession", "sessionKey": "new"}); rpc({"op": "dropSession", "sessionKey": "old"})


if __name__ == "__main__":
    unittest.main()

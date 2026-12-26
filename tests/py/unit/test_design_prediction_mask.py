"""PredictionMask (US-024 live monitor): the static half of compareVerify (design-spec F-111), once per design × position,
so live judging and Verify use identical rules. Checked against compare_verify itself and predict_at, plus the wire
contract (validatePredictionMask in node).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_prediction_mask.py -v
"""
import copy, io, json, os, shutil, subprocess, sys, tempfile, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import api  # noqa: E402
import test_design_verify as tv  # noqa: E402

HELPER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "validate_wire.mjs")
REASONS = ("design-dip:", "position-null", "stimulus-hp:")


def node_validate(result, fn="validatePredictionMask"):
    js, arrays = api.encode(result)
    tmp = tempfile.mkdtemp(prefix="einmessen-wire-")
    try:
        blob, index = io.BytesIO(), []
        for a in arrays:
            index.append({"t": api._TYPES[a.dtype], "offset": blob.tell(), "length": int(a.size)})
            blob.write(np.ascontiguousarray(a).tobytes())
        pj, pb = os.path.join(tmp, "in.json"), os.path.join(tmp, "in.bin")
        with open(pj, "w", encoding="utf-8") as fh:
            json.dump({"wire": js, "arrays": index}, fh)
        with open(pb, "wb") as fh:
            fh.write(blob.getvalue())
        node = shutil.which("node")
        cmd = ([node] if node else ["nix", "shell", "nixpkgs#nodejs", "--command", "node"]) + \
            [HELPER, c.REPO, pj, pb, "src/contracts/design.js", fn]
        r = subprocess.run(cmd, capture_output=True, text=True, stdin=subprocess.DEVNULL)
        if r.returncode != 0:
            raise AssertionError(r.stderr[-2000:])
        return json.loads(r.stdout.strip().splitlines()[-1])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


class PredictionMask(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        cls.r, cls.ms = c.einmessen_result("EA"), list(c.measurements("new"))

    def mask(self, pos=None, **kw):
        return ed.prediction_mask(self.ms, self.r, c.cal(), pos, **kw)

    def test_identical_rules_to_compare_verify(self):
        """Per input: the band and the exclusions are exactly compareVerify's, minus its low-SNR part (the live side's)."""
        mk = self.mask("P3")
        cv = ed.compare_verify(self.ms, self.r, c.cal(), tv.synth_verify(self.ms, self.r, "P3"))
        self.assertEqual(sorted(mk["inputs"]), sorted(cv["inputs"]))
        for k, v in cv["inputs"].items():
            self.assertEqual(mk["inputs"][k]["bandHz"], v["bandHz"], k)
            self.assertEqual(mk["inputs"][k]["excluded"], [e for e in v["excluded"] if e["reason"] != "low-snr"], k)
        reasons = {e["reason"].split(":")[0] for v in mk["inputs"].values() for e in v["excluded"]}
        self.assertIn("design-dip", reasons)

    def test_predicted_is_predict_at(self):
        mk, pa = self.mask("P3"), ed.predict_at(self.ms, self.r["params"], self.r["filters"], c.cal(), "P3")
        for k, v in pa["inputs"].items():
            np.testing.assert_array_equal(mk["inputs"][k]["predictedDb"], v["magDb6"], err_msg=k)
        np.testing.assert_array_equal(mk["grid"]["f"], pa["grid"]["f"])

    def test_average_at_a_position(self):
        mk = self.mask("P3")
        self.assertTrue(mk["atMeasuredPosition"])
        self.assertEqual((mk["positionId"], mk["notes"]), ("P3", []))
        self.assertIsNotNone(mk["measurementId"])
        p = np.mean([10 ** (np.asarray(v["predictedDb"], float) / 10) for v in mk["inputs"].values()], axis=0)
        np.testing.assert_allclose(mk["average"]["predictedDb"], 10 * np.log10(p), atol=1e-4)    # float32 rounding
        union = [e for v in mk["inputs"].values() for e in v["excluded"]]
        for e in union:
            self.assertIn(e, mk["average"]["excluded"])
        self.assertEqual(len(mk["average"]["excluded"]), len({json.dumps(e, sort_keys=True) for e in union}))
        self.assertEqual(mk["average"]["bandHz"], [35.0, 12000.0])
        self.assertEqual(mk["average"]["statusBandHz"], mk["average"]["bandHz"])          # E-96: at the position, full band

    def test_without_position_the_design_average(self):
        for pos, notes in ((None, []), ("P99", ["average-no-take"])):
            mk = self.mask(pos)
            self.assertFalse(mk["atMeasuredPosition"], pos)
            self.assertIsNone(mk["measurementId"])
            self.assertEqual([n["code"] for n in mk["notes"]], notes, pos)
            np.testing.assert_array_equal(mk["average"]["predictedDb"], np.asarray(self.r["curves"]["predictedAverage"], np.float32))
            self.assertEqual(mk["average"]["statusBandHz"], [200.0, mk["average"]["bandHz"][1]], pos)   # E-96
            for v in [mk["average"], *mk["inputs"].values()]:
                self.assertFalse(any(e["reason"] == "position-null" for e in v["excluded"]), pos)   # nulls are per position
                self.assertTrue(all(e["reason"].startswith(REASONS) for e in v["excluded"]))

    def test_unverified_take_is_used_with_a_note(self):
        """owner 2026-12-26: an unverified take is used (information note), never replaced by the average."""
        ms = copy.deepcopy(self.ms)
        m = next(x for x in ms if x["positionId"] == "P3")
        m["analysis"] = dict(m.get("analysis") or {}, verification="unverified", verificationReasons=["slip-check-inconclusive"])
        mk = ed.prediction_mask(ms, self.r, c.cal(), "P3")
        self.assertTrue(mk["atMeasuredPosition"])
        self.assertEqual([n["code"] for n in mk["notes"]], ["take-unverified"])

    def test_black_box_design(self):
        r = ed.design(self.ms, c.with_cal_params(ed.preset("dj")), c.cal())
        mk = ed.prediction_mask(self.ms, r, c.cal(), "MLP")
        self.assertEqual(sorted(mk["inputs"]), ["in-1", "in-2", "in-3"])
        self.assertTrue(mk["atMeasuredPosition"])
        self.assertEqual(node_validate(mk), {"ok": True, "errors": []})

    def test_wire_contract_and_api(self):
        for pos in ("P3", None):
            self.assertEqual(node_validate(self.mask(pos)), {"ok": True, "errors": []}, pos)
        bad = self.mask("P3")
        bad["average"]["excluded"].append({"loHz": 100.0, "hiHz": 90.0, "reason": "low-snr"})
        bad["average"]["statusBandHz"] = [200.0, bad["average"]["bandHz"][1]]          # at a position it must be the full band
        errs = node_validate(bad)["errors"]
        self.assertTrue(any("loHz > hiHz" in e for e in errs) and any("reason" in e for e in errs), errs)
        self.assertTrue(any("statusBandHz" in e for e in errs), errs)
        api.call({"op": "loadMeasurements", "sessionKey": "pm", "measurements": self.ms, "micCal": c.cal()}, [])
        try:
            d = {k: self.r[k] for k in ("params", "filters", "level", "validFromHz", "curves", "grid")}
            d["bands"] = self.r.get("bands")
            js, arrs = api.run_design({"op": "predictionMask", "sessionKey": "pm", "positionId": "P3", "design": d}, [])
            self.assertTrue(json.loads(js)["atMeasuredPosition"])
            self.assertTrue(all(a.dtype == np.float32 for a in arrs))
        finally:
            api.call({"op": "dropSession", "sessionKey": "pm"}, [])


class GoldenShape(unittest.TestCase):
    """A19: our PredictionMask has the golden's shape (src/contracts/golden/prediction-mask.json, worker-engine)."""

    def test_shape(self):
        import test_design_contracts as tc
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        g = tc.load("prediction-mask.json")
        m = ed.prediction_mask(list(c.measurements("new")), c.einmessen_result("EA"), c.cal(), "P3")
        self.assertEqual(sorted(g), sorted(m))
        self.assertEqual(sorted(g["average"]), sorted(m["average"]))
        self.assertEqual(sorted(g["grid"]), sorted(m["grid"]))
        ge, me = next(iter(g["inputs"].values())), next(iter(m["inputs"].values()))
        self.assertEqual(sorted(ge), sorted(me))
        self.assertEqual(sorted(g["average"]["excluded"][0]), sorted(m["average"]["excluded"][0]))
        for v in (g, m):
            self.assertEqual(v["grid"]["f"].dtype, np.float32)
            self.assertEqual(np.asarray(v["average"]["predictedDb"]).dtype, np.float32)


if __name__ == "__main__":
    unittest.main()

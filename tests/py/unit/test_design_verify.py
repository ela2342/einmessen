"""US-012 predict-at-position (architecture §13.5): the predicted response at a measured position for a design,
from the exported float32 taps, and compareVerify (design-spec v1.14 F-112/F-113).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_verify.py -v
"""
import copy, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import api  # noqa: E402


def need():
    c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)


class Predict(unittest.TestCase):
    def test_matches_design_prediction_at_position(self):
        """At a position the design used, predict (float32 exported taps) == the design's own predicted curve
        (float64 taps) within float32 rounding."""
        need()
        r = c.einmessen_result("EA")
        for pos in ("MLP", "P5"):
            pr = ed.predict_at(list(c.measurements("new")), r["params"], r["filters"], c.cal(), pos)
            self.assertEqual((pr["source"], pr["positionId"]), ("position", pos))
            for key in ("L+Sub", "R+Sub"):
                d = float(np.max(abs(pr["inputs"][key]["magDb6"].astype(float) - r["curves"]["predicted"][pos][key])))
                self.assertLess(d, 1e-3, (pos, key, d))
            self.assertEqual(set(pr["drivers"]), {"L", "R", "Sub"})
            self.assertEqual(pr["micCal"]["id"], c.CAL_ID)

    def test_topology_keys_are_inputs(self):
        need()
        import test_design_topology as tt
        r = ed.design(list(c.measurements("new")), tt.reference_params("EA"), c.cal())
        pr = ed.predict_at(list(c.measurements("new")), r["params"], r["filters"], c.cal(), "P3")
        self.assertEqual(set(pr["inputs"]), {"in-L", "in-R"})
        np.testing.assert_allclose(pr["inputs"]["in-L"]["magDb6"], r["curves"]["predicted"]["P3"]["in-L"], atol=1e-3)

    def test_no_take_returns_average_with_note(self):
        need()
        r = c.einmessen_result("EA")
        pr = ed.predict_at(list(c.measurements("new")), r["params"], r["filters"], c.cal(), "P99",
                           predicted_average=r["curves"]["predictedAverage"], grid_f=r["grid"]["f"])
        self.assertEqual(pr["source"], "average")
        self.assertEqual([n["code"] for n in pr["notes"]], ["average-no-take"])
        self.assertIn("below about 300 Hz", pr["notes"][0]["text"])
        self.assertIsNone(pr["drivers"]); self.assertIsNone(pr["timing"])
        self.assertEqual(set(pr["inputs"]), {"L+Sub", "R+Sub"})              # same keys as 'position'
        np.testing.assert_array_equal(pr["inputs"]["L+Sub"]["magDb6"], r["curves"]["predictedAverage"])
        self.assertEqual(pr["inputs"]["L+Sub"]["magDb3"].shape, r["curves"]["predictedAverage"].shape)

    def test_verify_measurements_refused(self):
        need()
        ms = copy.deepcopy(list(c.measurements("new")))
        ms[0]["kind"] = "verify"
        with self.assertRaisesRegex(ValueError, "verify"):
            ed.design(ms, c.params_for("EA"), c.cal())
        r = c.einmessen_result("EA")
        with self.assertRaisesRegex(ValueError, "verify"):
            ed.predict_at(ms, r["params"], r["filters"], c.cal(), "MLP", measurement_id=ms[0]["id"])
        pr = ed.predict_at(ms, r["params"], r["filters"], c.cal(), ms[0]["positionId"],
                           predicted_average=r["curves"]["predictedAverage"], grid_f=r["grid"]["f"])
        self.assertEqual(pr["source"], "average")              # the verify take is never used as a design input

    def test_api_roundtrip(self):
        need()
        r = c.einmessen_result("EA")
        mc = dict(c.cal())
        api.call({"op": "loadMeasurements", "sessionKey": "v", "measurements": list(c.measurements("new")),
                  "micCal": mc}, [])
        try:
            js, arrs = api.run_design({"op": "predict", "sessionKey": "v", "positionId": "MLP",
                                       "design": {"params": r["params"], "filters": r["filters"]}}, [])
            self.assertIn('"source": "position"', js)
            self.assertTrue(all(a.dtype == np.float32 for a in arrs))
        finally:
            api.call({"op": "dropSession", "sessionKey": "v"}, [])


SR = 48000


def synth_verify(ms, design, pos, sub_pol=1, sub_delay_s=0.0, noise=None):
    """A verify measurement as the playback system would produce it: per input, the raw measured driver IRs convolved
    with the exported taps and summed (sub with an optional polarity/delay error). Exact, frequency domain, N = 2^20."""
    m = next(x for x in ms if x["positionId"] == pos)
    ch = {x["role"]: x for x in m["channels"]}
    flt = {f["role"]: f for f in design["filters"]}
    N = 1 << 20
    f = np.fft.rfftfreq(N, 1 / SR)
    t0v = -1.0
    out = []
    for inp in ("L", "R"):
        Y = 0
        for d, extra, g in ((inp, 0.0, 1), ("Sub", sub_delay_s, sub_pol)):
            x, F = ch[d], flt[d]
            X = np.fft.rfft(np.asarray(x["ir"], float), N) * np.exp(-2j * np.pi * f * x["t0S"])
            Hw = np.fft.rfft(F["taps"].astype(float), N) * np.exp(2j * np.pi * f * F["preDelaySamples"] / SR)
            Y = Y + X * Hw * g * np.exp(-2j * np.pi * f * extra)
        ir = np.fft.irfft(Y * np.exp(2j * np.pi * f * t0v), N)[:200000].astype(np.float32)
        chan = {"out": 0, "role": inp, "inputId": inp, "kind": "main", "ir": ir, "t0S": t0v,
                "sigma2Raw": None, "blocks": 0}
        if noise is not None:
            H2 = np.abs(np.fft.rfft(ir.astype(float))) ** 2
            chan["sigma2Raw"], chan["blocks"] = (noise(np.fft.rfftfreq(len(ir), 1 / SR)) * H2).astype(np.float32), 3
        out.append(chan)
    return {"id": f"verify:{pos}", "kind": "verify", "positionId": pos, "sampleRate": SR, "timeRefS": 0.0,
            "channels": out, "verify": {"designId": "EA", "designFingerprint": "x"}}


class CompareVerify(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        need()
        cls.r, cls.ms = c.einmessen_result("EA"), list(c.measurements("new"))

    def cmp(self, **kw):
        mic = kw.pop("mic_at_position", True)
        return ed.compare_verify(self.ms, self.r, c.cal(), synth_verify(self.ms, self.r, "P3", **kw),
                                 mic_at_position=mic)

    def test_clean_passes(self):
        cv = self.cmp()
        self.assertEqual(cv["source"], "position")
        for k, v in cv["inputs"].items():
            self.assertTrue(v["pass"], k)
            self.assertLess(v["maxAbsDeviationDb"], 0.1, k)                  # same taps, same data: ≈ exact
            self.assertLess(abs(v["timing"][0]["deltaGdMs"]), 0.02, k)
            self.assertEqual(v["timing"][0]["polarity"], 1)
            self.assertEqual(v["bandHz"], [35.0, 12000.0])
            self.assertTrue(any(e["reason"].startswith("design-dip") for e in v["excluded"]))
        self.assertIn("no-snr", [n["code"] for n in cv["notes"]])

    def test_sub_inverted_fails_polarity_and_magnitude(self):
        for k, v in self.cmp(sub_pol=-1)["inputs"].items():
            self.assertFalse(v["pass"], k)
            self.assertEqual(v["timing"][0]["polarity"], -1, k)
            self.assertGreater(v["maxAbsDeviationDb"], DEV_LIMIT, k)

    def test_sub_timing(self):
        for d, ok in ((1e-3, False), (2e-4, True)):
            for k, v in self.cmp(sub_delay_s=d)["inputs"].items():
                t = v["timing"][0]
                self.assertAlmostEqual(t["deltaGdMs"], d * 1e3, delta=0.1 * d * 1e3 + 0.02, msg=(k, d))
                self.assertEqual(t["withinTolerance"], ok, (k, d))

    def test_timing_informational_without_mic_at_position(self):
        cv = self.cmp(sub_delay_s=4e-4, mic_at_position=False)
        self.assertIn("timing-informational", [n["code"] for n in cv["notes"]])
        self.assertTrue(all(v["timing"][0]["informational"] for v in cv["inputs"].values()))

    def test_low_snr_excluded(self):
        # σ² ≫ |H|² in 3–5 kHz (SNR_β → −∞ there, E-37 counts the n_β resolution gain, so a per-bin 0 dB would still pass)
        noisy = lambda f: np.where((f > 3000) & (f < 5000), 1e5, 1e-8)
        cv = self.cmp(noise=noisy)
        for v in cv["inputs"].values():
            low = [e for e in v["excluded"] if e["reason"] == "low-snr"]
            self.assertTrue(low)
            self.assertTrue(all(2500 < e["loHz"] and e["hiHz"] < 6000 for e in low), low)
        self.assertNotIn("no-snr", [n["code"] for n in cv["notes"]])

    def test_without_take_compares_against_average(self):
        vm = synth_verify(self.ms, self.r, "P3")
        vm["positionId"] = "P99"
        cv = ed.compare_verify(self.ms, self.r, c.cal(), vm)
        self.assertEqual(cv["source"], "average")
        self.assertIn("average-no-take", [n["code"] for n in cv["notes"]])
        self.assertEqual([v["timing"] for v in cv["inputs"].values()], [[], []])

    def test_polarity_inconclusive(self):
        """F-112b: |ρ| < 0.3 → polarity None + note, no verdict (sub at −20 dB: hardly any low-side share)."""
        dm = sys.modules["einmessen_design.verify"]
        real = dm.POLARITY_MIN_RHO
        dm.POLARITY_MIN_RHO = 1.01                                          # force every ρ below the threshold
        try:
            cv = self.cmp()
        finally:
            dm.POLARITY_MIN_RHO = real
        self.assertIn("polarity-inconclusive", [n["code"] for n in cv["notes"]])
        for v in cv["inputs"].values():
            self.assertIsNone(v["timing"][0]["polarity"])
            self.assertTrue(v["timing"][0]["polarityOk"])                   # inconclusive is not a fail

    def test_reference_band(self):
        t = self.cmp()["inputs"]["L+Sub"]["timing"][0]
        self.assertEqual(t["referenceHz"], [1000.0, 4000.0])               # sub/main: 1–4 kHz (F-112a)

    def test_used_is_float32_and_inputid_required(self):
        cv = self.cmp()
        u = cv["inputs"]["L+Sub"]["used"]
        self.assertEqual(u.dtype, np.float32)
        self.assertEqual(set(np.unique(u)), {0.0, 1.0})
        vm = synth_verify(self.ms, self.r, "P3")
        del vm["channels"][1]["inputId"]
        with self.assertRaisesRegex(ValueError, "inputId"):
            ed.compare_verify(self.ms, self.r, c.cal(), vm)

    def test_topology_era_input_ids_on_legacy_design(self):
        """worker-ui bug: verify channels carry session input ids ('in-L'), a legacy design has inputs 'L'/'R'.
        No implicit guessing (architect): without inputMap → 'input-unmatched'; with inputMap → compared."""
        vm = synth_verify(self.ms, self.r, "P3")
        for ch in vm["channels"]:
            ch["inputId"] = "in-" + ch["inputId"]
        cv = ed.compare_verify(self.ms, self.r, c.cal(), vm)
        self.assertEqual(cv["inputs"], {})
        un = [n for n in cv["notes"] if n["code"] == "input-unmatched"]
        self.assertEqual(len(un), 1)
        self.assertIn("in-L", un[0]["text"])
        cv = ed.compare_verify(self.ms, self.r, c.cal(), vm, input_map={"in-L": "L", "in-R": "R"})
        self.assertEqual(set(cv["inputs"]), {"L+Sub", "R+Sub"})
        self.assertTrue(all(v["pass"] for v in cv["inputs"].values()))
        self.assertFalse(any(n["code"] == "input-unmatched" for n in cv["notes"]))

    def test_refuses_design_measurement(self):
        with self.assertRaisesRegex(ValueError, "kind 'verify'"):
            ed.compare_verify(self.ms, self.r, c.cal(), self.ms[0])


DEV_LIMIT = 1.5


if __name__ == "__main__":
    unittest.main()

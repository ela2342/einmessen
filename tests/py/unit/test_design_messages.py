"""Every user-visible message (warnings, notes) is clean text: never 'nan', 'None' or 'inf' formatted into it, across
the scenarios that produce warnings. Structured fields carry null instead (worker-ui bug report: "GD error nan %, None Hz").

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_messages.py -v
"""
import copy, os, re, sys, unittest
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402

BAD = re.compile(r"\b(nan|none|inf|-inf)\b", re.IGNORECASE)
dmod = sys.modules["einmessen_design.design"]


def texts(res):
    out = list(res.get("warnings", []))
    out += [n["text"] for n in res.get("notes", [])]
    return out


class Messages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        cls.ms = list(c.measurements("new"))
        cls.collected = []

    def collect(self, label, res):
        for t in texts(res):
            self.collected.append((label, t))
            self.assertIsNone(BAD.search(t), f"{label}: {t}")

    def design(self, label, p, ms=None, cal=True):
        r = ed.design(list(ms or self.ms), p, c.cal() if cal else None)
        self.collect(label, r)
        return r

    def test_ap_validation_reasons(self):
        self.design("self model new seat (slope-at-range-limit)", c.with_cal_params(c.reference_preset("dj")))
        r = self.design("self model old seat (pass)", c.with_cal_params(c.reference_preset("dj")), list(c.measurements("old")))
        self.assertTrue(list(r["phaseCorrection"].values())[0]["validated"])
        ms = copy.deepcopy(self.ms)                                         # stimulus HP on the sub: data from 60 Hz
        for m in ms:
            for ch in m["channels"]:
                ch["validFromHz"] = 60.0 if ch["role"] == "Sub" else 20.0
        p = c.with_cal_params(c.reference_preset("dj")); p["correction"]["bandsHz"]["sub"] = [60, 250]
        p["level"]["bandsHz"]["sub"] = [64, 180]
        r = self.design("self model, sub with stimulus HP", p, ms)
        v = list(r["phaseCorrection"].values())[0]
        self.assertEqual(v["reason"], "stimulus-hp")
        self.assertIsNone(v["errorPct"]); self.assertIsNone(v["rangeHz"])
        self.assertTrue(any("stimulus protection high-pass" in w for w in r["warnings"]))
        ms20 = copy.deepcopy(self.ms)                                       # the engine's default 20 Hz: no refusal
        for m in ms20:
            for ch in m["channels"]:
                ch["validFromHz"] = 20.0
        r = self.design("self model, default validFromHz", c.with_cal_params(c.reference_preset("dj")), ms20)
        self.assertNotEqual(list(r["phaseCorrection"].values())[0]["reason"], "stimulus-hp")

    def test_other_warnings(self):
        import test_design_topology as tt
        p = c.params_for("EA"); p["fir"]["preS"] = 0.3
        self.design("fir-truncation-large", p)
        p = c.reference_preset("live"); p = c.with_cal_params(p); p["topology"] = tt.reference_topology("EA")
        p["crossover"] = dict(p["crossover"], fcHz=250); p["phaseCorrection"]["modelSource"] = "self"
        r = self.design("phase-mismatch + legacy-xo-ignored", p)
        self.assertTrue(any(w.startswith("legacy-xo-ignored") for w in r["warnings"]))
        p2 = copy.deepcopy(p); p2["subHighpass"] = {"phase": "zero"}       # variant without fc/order: no "None Hz"
        self.design("legacy-xo without fc", p2)
        p = c.with_cal_params(c.reference_preset("dj")); p["weighting"]["bass"].update(enabled=True, positions={"MLP": 1, "P5": 1, "P6": 1})
        self.design("rolloff-self-with-cluster", p)
        p = c.params_for("EA0"); p["alignment"]["manual"] = {"Sub": {"delaySamples": -50, "polarity": 1}}
        self.design("alignment-manual", p)
        real = dmod.fir.to_fir
        for boost in (0.5, 1.5, 4.0):
            g = 10 ** (boost / 20)
            with mock.patch.object(dmod.fir, "to_fir", lambda H, grid, fp, g=g: tuple(x * g if i < 2 else x
                                                                                      for i, x in enumerate(real(H, grid, fp)))):
                self.design(f"trim +{boost} dB", c.params_for("EA0"))

    def test_predict_and_verify_notes(self):
        import test_design_verify as tv
        r = c.einmessen_result("EA")
        self.collect("predict average", ed.predict_at(self.ms, r["params"], r["filters"], c.cal(), "P99",
                                                      predicted_average=r["curves"]["predictedAverage"],
                                                      grid_f=r["grid"]["f"]))
        vm = tv.synth_verify(self.ms, r, "P3")
        self.collect("verify", ed.compare_verify(self.ms, r, c.cal(), vm, mic_at_position=False))

    @classmethod
    def tearDownClass(cls):
        if "-v" in sys.argv:
            print(f"\n{len(cls.collected)} messages checked")


if __name__ == "__main__":
    unittest.main()

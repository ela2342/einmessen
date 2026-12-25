"""F-87a (design-spec v1.37) make-up guard: a make-up proposal above +12 dB is not proposed (makeupDb None, warning
'makeup-implausible'); +12 dB itself is still proposed. The taps never change (make-up is metadata only, D-002).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_makeup_guard.py -v
"""
import os, sys, unittest
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402

D = sys.modules["einmessen_design.design"]


class MakeupGuard(unittest.TestCase):
    def run_with(self, makeup):
        c.require(c.NEW_NPZ, c.CAL)
        p = c.with_cal_params(c.reference_preset("dj"))
        with mock.patch.object(D.predict, "makeup_db", return_value=(makeup, makeup + 0.1)):
            return ed.design(list(c.measurements("new")), p, c.cal())

    def test_above_12_not_proposed(self):
        r = self.run_with(12.5)
        self.assertIsNone(r["makeupDb"])
        w = [x for x in r["warnings"] if x.startswith("makeup-implausible")]
        self.assertEqual(len(w), 1)
        self.assertIn("+12.5 dB", w[0])
        self.assertIn("level-outlier", w[0])                     # points the user at the outlier / speaker setup

    def test_12_is_still_proposed(self):
        r = self.run_with(12.0)
        self.assertEqual(r["makeupDb"], 12.0)
        self.assertFalse(any(x.startswith("makeup-implausible") for x in r["warnings"]))

    def test_taps_unaffected(self):
        a, b = self.run_with(12.0), self.run_with(20.0)
        for fa, fb in zip(a["filters"], b["filters"]):
            self.assertTrue(np.array_equal(fa["taps"], fb["taps"]), fa["role"])

    def test_wire_carries_null_makeup(self):
        """The SPA sees makeupDb: null (the contract allows it: src/contracts/design.js nullable)."""
        import json
        from einmessen_design import api
        r = self.run_with(20.0)
        js, _ = api.encode(r)
        self.assertIsNone(json.loads(js)["makeupDb"])


if __name__ == "__main__":
    unittest.main()

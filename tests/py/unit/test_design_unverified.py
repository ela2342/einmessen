"""D-047 / design-spec F-120…F-122, owner 2026-12-26 ("while a warning is good, it should never stop me from doing the
next steps, like calculating filters"): unverified takes (analysis.verification = 'unverified', engine-spec E-26c) are
design and verify inputs like verified ones; the result lists them (unverifiedTakes.used) with an information note,
never an exclusion. The useUnverified override is gone (ignored if still sent). No minimum-positions rule: only "no
usable take at all" (every take invalid/aborted) is an error.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_unverified.py -v
"""
import copy, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402

TEXT = ("This design uses 1 take(s) whose clock-slip check was inconclusive (P3). They are used as measured. For your "
        "information: if a sample slip did happen in one of them, it would mainly blur the separation above 1 kHz; "
        "measuring these positions again would confirm them.")


def mark(ms, positions):
    out = copy.deepcopy(list(ms))
    for m in out:
        if m["positionId"] in positions:
            m["analysis"] = {"verification": "unverified", "verificationReasons": ["slip-check-inconclusive"]}
    return out


class Unverified(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)

    def test_rew_import_counts_as_verified(self):
        r = c.einmessen_result("EA")                                       # A8: no verification field
        self.assertEqual(r["unverifiedTakes"], {"used": [], "excluded": []})
        self.assertFalse(any("unverified" in w for w in r["warnings"]))

    def test_used_by_default_with_an_information_note(self):
        ms = mark(c.measurements("new"), {"P3"})
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertIn("P3", r["positions"])
        self.assertEqual(r["unverifiedTakes"], {"used": [{"measurementId": "new:P3", "positionId": "P3",
                                                          "reasons": ["slip-check-inconclusive"]}], "excluded": []})
        self.assertIn(f"design-uses-unverified-take: {TEXT}", r["warnings"])
        self.assertFalse(any(w.startswith(("unverified-takes-excluded", "no-usable-take")) for w in r["warnings"]))
        base = c.einmessen_result("EA0")
        for a, b in zip(r["filters"], base["filters"]):                     # all 7 positions → EA0 bit-exact
            np.testing.assert_array_equal(a["taps"], b["taps"])

    def test_the_old_override_is_ignored(self):
        """measurementOverrides (the removed "use anyway") changes nothing, also when it says false or names no take."""
        ms = mark(c.measurements("new"), {"P3"})
        ref = ed.design(ms, c.params_for("EA0"), c.cal())
        for ov in ({"new:P3": {"useUnverified": False}}, {"new:P3": {"useUnverified": True}}, {"nope": {"useUnverified": True}}):
            p = c.params_for("EA0"); p["measurementOverrides"] = ov
            r = ed.design(ms, p, c.cal())
            self.assertEqual(r["positions"], ref["positions"], ov)
            self.assertFalse(any(w.startswith("override-unknown-measurement") for w in r["warnings"]), ov)
            for a, b in zip(r["filters"], ref["filters"]):
                np.testing.assert_array_equal(a["taps"], b["taps"])

    def test_all_unverified_still_designs(self):
        ms = mark(c.measurements("new"), {m["positionId"] for m in c.measurements("new")})
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertEqual(len(r["positions"]), 7)
        self.assertEqual(len(r["unverifiedTakes"]["used"]), 7)
        self.assertTrue(any(w.startswith("design-uses-unverified-take: This design uses 7 take(s)") for w in r["warnings"]))

    def test_no_usable_take_only_without_any_valid_take(self):
        with self.assertRaisesRegex(ValueError, "^no measurements$"):
            ed.design([], c.params_for("EA0"), c.cal())
        ms = mark(c.measurements("new"), {m["positionId"] for m in c.measurements("new")})
        for m in ms:
            m["status"] = "invalid"; m["channels"] = []
        with self.assertRaisesRegex(ValueError, "no-usable-take: no measurement carries data"):
            ed.design(ms, c.params_for("EA0"), c.cal())

    def test_single_position_still_allowed(self):
        ms = [m for m in c.measurements("new") if m["positionId"] == "MLP"]
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertEqual(r["positions"], ["MLP"])

    def test_few_positions_warning(self):
        """F-123 (D-048): < 3 → 'few-positions' warning, 3–4 → 'positions-recommended', ≥ 5 → nothing; never an error."""
        all_ms = list(c.measurements("new"))
        for n, code in ((1, "few-positions"), (2, "few-positions"), (3, "positions-recommended"),
                        (4, "positions-recommended"), (7, None)):
            r = ed.design(all_ms[:n], c.params_for("EA0"), c.cal())
            codes = {w.split(":")[0] for w in r["warnings"]}
            self.assertEqual(bool(codes & {"few-positions", "positions-recommended"}), code is not None, n)
            if code:
                self.assertIn(code, codes, n)
        ms = mark(all_ms, {"P2", "P3", "P4", "P5", "P6"})                   # unverified takes count as positions
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertFalse(any(w.startswith(("few-positions", "positions-recommended")) for w in r["warnings"]))

    def test_invalid_take_with_data_is_used_with_a_note(self):
        """AE audit #28 (owner 2026-12-26): a take that isn't 'ok' but carries data is used at its position, with the
        warning design-uses-invalid-take naming its errors; predict uses it too, with the note 'take-invalid'."""
        ms = copy.deepcopy(list(c.measurements("new")))
        ms[2]["status"] = "invalid"
        ms[2]["analysis"] = dict(ms[2].get("analysis") or {}, errors=["chain-changed-since-ladder"])
        pos = ms[2]["positionId"]
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertIn(pos, r["positions"])
        self.assertTrue(any(w.startswith(f"design-uses-invalid-take: This design uses 1 take(s)") and
                            f"{pos}: chain-changed-since-ladder" in w for w in r["warnings"]), r["warnings"])
        self.assertFalse(any(w.startswith("invalid-takes-excluded") for w in r["warnings"]))
        base = c.einmessen_result("EA0")
        for a, b in zip(r["filters"], base["filters"]):                     # the same data → the same design
            np.testing.assert_array_equal(a["taps"], b["taps"])
        pr = ed.predict_at(ms, base["params"], base["filters"], c.cal(), pos)
        self.assertEqual(pr["source"], "position")
        self.assertEqual([n["code"] for n in pr["notes"]], ["take-invalid"])

    def test_takes_without_data_are_left_out(self):
        """aborted / refused takes (no channels) are listed as excluded; only none with data at all → no-usable-take;
        an invalid take at a position that also has an 'ok' take is left out (one take per position)."""
        ms = copy.deepcopy(list(c.measurements("new")))
        ms[2]["status"] = "aborted"; ms[2]["channels"] = []
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertNotIn(ms[2]["positionId"], r["positions"])
        self.assertTrue(any(w.startswith("invalid-takes-excluded: 1 take(s) with status aborted") for w in r["warnings"]))
        dup = copy.deepcopy(ms[0]); dup["id"] = "dup"; dup["status"] = "invalid"
        r = ed.design(ms + [dup], c.params_for("EA0"), c.cal())
        self.assertEqual(r["positions"].count(ms[0]["positionId"]), 1)
        self.assertTrue(any("invalid-takes-excluded: 2 take(s)" in w for w in r["warnings"]))
        for m in ms:
            m["status"] = "invalid"; m["channels"] = []
        with self.assertRaisesRegex(ValueError, "no-usable-take: no measurement carries data"):
            ed.design(ms, c.params_for("EA0"), c.cal())
        base = c.einmessen_result("EA0")
        pr = ed.predict_at(ms, base["params"], base["filters"], c.cal(), ms[0]["positionId"],
                           predicted_average=base["curves"]["predictedAverage"], grid_f=base["grid"]["f"])
        self.assertEqual([n["code"] for n in pr["notes"]], ["take-invalid", "average-no-take"])

    def test_no_low_driver_is_info_not_failure(self):
        """Gap 5: a mains-only setup gets 'phase-correction-not-applicable', not 'ap-validation-failed'."""
        t = {"inputs": [{"id": "A", "name": "A", "refDriver": "m"}],
             "drivers": [{"id": "m", "name": "Main L", "out": 0, "band": {"low": None, "high": None}, "trimDb": 0, "group": "g"}],
             "edges": [], "routes": [{"input": "A", "driver": "m", "gainDb": 0}], "timingRefDriver": "m"}
        ms = [m for m in c.measurements("new") if m["positionId"] == "MLP"]
        p = c.with_cal_params(ed.preset("dj")); p["topology"] = t
        r = ed.design(ms, p, c.cal())                                        # out 0 = a top: no low driver
        self.assertTrue(any(w.startswith("phase-correction-not-applicable") for w in r["warnings"]))
        self.assertFalse(any(w.startswith("ap-validation-failed") for w in r["warnings"]))

    def test_predict_uses_the_unverified_take_with_a_note(self):
        r = c.einmessen_result("EA0")
        ms = mark(c.measurements("new"), {"P3"})
        pr = ed.predict_at(ms, r["params"], r["filters"], c.cal(), "P3",
                           predicted_average=r["curves"]["predictedAverage"], grid_f=r["grid"]["f"])
        self.assertEqual(pr["source"], "position")
        self.assertEqual([n["code"] for n in pr["notes"]], ["take-unverified"])
        self.assertTrue(pr["notes"][0]["text"].startswith("For your information"))
        ref = ed.predict_at(c.measurements("new"), r["params"], r["filters"], c.cal(), "P3")
        self.assertEqual(ref["notes"], [])                                  # a verified take: no note

    def test_compare_verify_uses_the_unverified_take_with_a_note(self):
        import test_design_verify as tv                                     # its synthetic verify measurement
        r = c.einmessen_result("EA")
        ms = mark(c.measurements("new"), {"P3"})
        cv = ed.compare_verify(ms, r, c.cal(), tv.synth_verify(ms, r, "P3"))
        self.assertEqual(cv["source"], "position")
        self.assertIn("take-unverified", [n["code"] for n in cv["notes"]])
        self.assertNotIn("average-no-take", [n["code"] for n in cv["notes"]])


if __name__ == "__main__":
    unittest.main()

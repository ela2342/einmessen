"""D-064 (architecture §16.3): a design records the operator overrides of its INPUT takes (analysis.overrides) as
DesignResult.inputOverrides and warns 'design-input-overridden'; takes that don't enter the design don't count; a
malformed record fails closed. The taps don't depend on it.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_input_overrides.py -v
"""
import copy, json, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import api  # noqa: E402

OV = {"rule": "clock-slip", "kind": "accept", "grantedAt": "2026-12-25T06:00:00.000Z"}


class InputOverrides(unittest.TestCase):
    def setUp(self):
        c.require(c.NEW_NPZ, c.CAL)
        self.ms = copy.deepcopy(list(c.measurements("new")))
        self.p = c.with_cal_params(c.reference_preset("dj"))

    def tag(self, i, ovs):
        self.ms[i]["analysis"] = dict(self.ms[i].get("analysis") or {}, overrides=ovs)    # REW imports: analysis None

    def test_none_recorded(self):
        r = ed.design(self.ms, self.p, c.cal())
        self.assertEqual(r["inputOverrides"], [])
        self.assertFalse(any(w.startswith("design-input-overridden") for w in r["warnings"]))

    def test_recorded_per_take_with_warning(self):
        base = ed.design(copy.deepcopy(self.ms), self.p, c.cal())
        self.tag(0, [OV, {**OV, "rule": "level-above-cap", "kind": "raise-to", "value": -10}])
        r = ed.design(self.ms, self.p, c.cal())
        mid = self.ms[0]["id"]
        self.assertEqual(r["inputOverrides"], [{"measurementId": mid, **OV},
                                               {"measurementId": mid, "rule": "level-above-cap", "kind": "raise-to",
                                                "grantedAt": OV["grantedAt"], "value": -10}])
        w = [x for x in r["warnings"] if x.startswith("design-input-overridden")]
        self.assertEqual(len(w), 1)
        self.assertIn("1 take(s)", w[0]); self.assertIn(self.ms[0]["positionId"], w[0])
        self.assertIn("clock-slip, level-above-cap", w[0])
        for a, b in zip(base["filters"], r["filters"]):
            self.assertTrue(np.array_equal(a["taps"], b["taps"]))              # metadata only
        js, _ = api.encode(r)
        self.assertEqual(json.loads(js)["inputOverrides"][1]["value"], -10)    # reaches the SPA

    def test_only_design_inputs_count(self):
        """A take outside measurementIds carries an override: not this design's input → not recorded."""
        self.tag(0, [OV])
        self.p["measurementIds"] = [m["id"] for m in self.ms[1:]]
        r = ed.design(self.ms, self.p, c.cal())
        self.assertEqual(r["inputOverrides"], [])

    def test_malformed_fails_closed(self):
        for bad in ({"rule": "x"}, [{"rule": "x", "kind": "disable"}], [{"rule": "", "kind": "k", "grantedAt": "t"}], ["x"],
                    [{"rule": "x", "kind": "disable", "grantedAt": "yesterday"}]):
            ms = copy.deepcopy(self.ms)
            ms[0]["analysis"] = dict(ms[0].get("analysis") or {}, overrides=bad)
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, "analysis.overrides"):
                ed.design(ms, self.p, c.cal())


class IsoTime(unittest.TestCase):
    def test_accepts_engine_times_refuses_others(self):
        D = sys.modules["einmessen_design.design"]
        for ok in ("2026-12-25T06:00:00.000Z", "2026-12-25T06:00:00Z", "2026-12-25T06:00:00", "2026-12-25T06:00:00.5+01:00"):
            self.assertTrue(D._iso_time(ok), ok)
        for bad in ("yesterday", "2026-12-25", "2026-13-25T06:00:00Z", "2026-12-25T06:00:00.Z", "2026-12-25T06:00:00+1:00",
                    "2026-12-25T06:00:00 junk", None, 5):
            self.assertFalse(D._iso_time(bad), bad)


if __name__ == "__main__":
    unittest.main()

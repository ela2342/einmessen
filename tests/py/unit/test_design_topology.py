"""D-034 routing matrix in the design (architecture §11.2, design-spec §11 F-80…F-88).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_topology.py -v

A8 gate: the owner topology from src/contracts/golden/topology-owner.json reproduces FIR_EA_* / FIR_EA0_* bit-exactly
(float32 taps identical to the WAVs), with the owner bands given explicitly per driver (design-spec F-81: "A8 uses the
explicit owner values"). Further cases use the analytic sim room from test_design_rates (3-way, shared sub for L/R/C,
mains only, route gains).
"""
import copy, json, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import topology  # noqa: E402

GOLDEN = os.path.join(c.REPO, "src", "contracts", "golden", "topology-owner.json")
OWNER_BANDS = {"correction": {"drv-tops-l": [150, 12000], "drv-tops-r": [150, 12000], "drv-sub": [30, 250]},
               "level": {"drv-tops-l": [250, 10000], "drv-tops-r": [250, 10000], "drv-sub": [32, 180]}}
WAV_ROLE = {"drv-tops-l": ("tops", 0), "drv-tops-r": ("tops", 1), "drv-sub": ("sub", 0)}


def owner_topology(variant):
    c.require(GOLDEN)
    with open(GOLDEN, encoding="utf-8") as fh:
        t = json.load(fh)
    # the preset decides the edge phases (dj-lowlatency: minimum-phase protective HP), the topology fc/order
    if variant == "EA0":
        next(e for e in t["edges"] if e["id"] == "hp-22")["phase"] = "minimum"
    return t


def owner_params(variant):
    p = c.params_for(variant)
    p["topology"] = owner_topology(variant)
    for which in ("correction", "level"):
        p[which]["bandsHz"] = dict(p[which]["bandsHz"], **OWNER_BANDS[which])
    return p


class OwnerA8(unittest.TestCase):
    def check(self, variant):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL, *c.WAV[variant])
        res = ed.design(list(c.measurements("new")), owner_params(variant), c.cal())
        legacy = c.einmessen_result(variant)
        _, t = c.read_wav_f32(c.WAV[variant][0])
        _, s = c.read_wav_f32(c.WAV[variant][1])
        wav = {"tops": t, "sub": s}
        for flt in res["filters"]:
            grp, col = WAV_ROLE[flt["driver"]]
            self.assertTrue(np.array_equal(flt["taps"], wav[grp][:, col]), f"{variant} {flt['driver']}: not bit-exact")
        self.assertEqual(res["alignment"]["subDelaySamples"], legacy["alignment"]["subDelaySamples"])
        self.assertEqual(res["alignment"]["polarity"], legacy["alignment"]["polarity"])
        self.assertEqual(res["level"]["targetLevelDb"], legacy["level"]["targetLevelDb"])
        self.assertEqual(res["makeupDb"], legacy["makeupDb"])
        self.assertEqual(len(res["level"]["components"]), 1)
        pr = res["alignment"]["pairs"]
        self.assertEqual([(q["driver"], sorted(q["inputs"])) for q in pr], [("drv-sub", ["in-L", "in-R"])])
        self.assertAlmostEqual(np.mean(list(pr[0]["lossPerInputDb"].values())), pr[0]["lossDb"], places=9)
        self.assertEqual(set(res["curves"]["predicted"]["MLP"]), {"in-L", "in-R"})
        np.testing.assert_array_equal(res["curves"]["predicted"]["MLP"]["in-L"], legacy["curves"]["predicted"]["MLP"]["L+Sub"])
        np.testing.assert_array_equal(res["curves"]["predictedAverage"], legacy["curves"]["predictedAverage"])
        self.assertEqual([s["driver"] for s in res["routing"]["summing"]], ["drv-sub"])
        self.assertIn("+6.02 dB", res["routing"]["summing"][0]["statement"])
        return res

    def test_EA_dj(self):
        self.check("EA")

    def test_EA0_dj_lowlatency(self):
        r = self.check("EA0")
        self.assertEqual(r["filters"][2]["extraDelaySamples"], 0)      # sub advanced inside pre (k = −50), not moved


class Plan(unittest.TestCase):
    def test_owner_structure(self):
        p = topology.Plan(owner_topology("EA"))
        self.assertEqual(len(p.components), 1)
        self.assertEqual(sorted(p.components[0]["drivers"]), ["drv-sub", "drv-tops-l", "drv-tops-r"])
        self.assertEqual(p.kind("drv-sub"), "sub")
        self.assertEqual(p.kind("drv-tops-l"), "main")
        chain = p.alignment_chain(p.components[0])
        self.assertEqual([(d, [(i, n, e["id"]) for i, n, e in links]) for d, links in chain],
                         [("drv-sub", [("in-L", "drv-tops-l", "xo-200"), ("in-R", "drv-tops-r", "xo-200")])])

    def test_legacy_equivalent(self):
        t = topology.from_legacy(ed.preset("dj"))
        self.assertEqual([r["input"] + ">" + r["driver"] for r in t["routes"]], ["L>L", "R>R", "L>Sub", "R>Sub"])

    def test_three_way_and_two_components(self):
        e = [{"id": "x1", "kind": "crossover", "fcHz": 300, "type": "lr", "order": 4, "phase": "zero"},
             {"id": "x2", "kind": "crossover", "fcHz": 2500, "type": "lr", "order": 4, "phase": "zero"}]
        d = [{"id": "w", "name": "W", "out": 0, "band": {"low": None, "high": "x1"}, "trimDb": 0, "group": "a"},
             {"id": "m", "name": "M", "out": 1, "band": {"low": "x1", "high": "x2"}, "trimDb": 0, "group": "a"},
             {"id": "t", "name": "T", "out": 2, "band": {"low": "x2", "high": None}, "trimDb": 0, "group": "a"},
             {"id": "z", "name": "Z", "out": 3, "band": {"low": None, "high": None}, "trimDb": 0, "group": "b"}]
        t = {"inputs": [{"id": "A", "name": "A", "refDriver": "m"}, {"id": "B", "name": "B", "refDriver": "z"}],
             "drivers": d, "edges": e, "routes": [{"input": "A", "driver": x, "gainDb": 0} for x in "wmt"]
             + [{"input": "B", "driver": "z", "gainDb": 0}], "timingRefDriver": "m"}
        p = topology.Plan(t)
        self.assertEqual(len(p.components), 2)
        chain = p.alignment_chain(p.components[0])
        self.assertEqual(sorted(dd for dd, _ in chain), ["t", "w"])        # both aligned to the mid (reference)
        self.assertTrue(all(links[0][1] == "m" for _, links in chain))


class SimCases(unittest.TestCase):
    """Behaviour on the analytic sim room (test_design_rates): shared sub for L/R/C, route gains, mains only."""

    @classmethod
    def setUpClass(cls):
        import test_design_rates as tr
        cls.tr = tr

    def base(self):
        p = ed.preset("dj-lowlatency")
        p["allowUncalibrated"] = True
        p["phaseCorrection"]["modelSource"] = "self"
        return p

    def owner_like(self, gains=(0, 0)):
        t = copy.deepcopy(owner_topology("EA0"))
        for r in t["routes"]:
            if r["driver"] == "drv-sub":
                r["gainDb"] = gains[0] if r["input"] == "in-L" else gains[1]
        return t

    def run_t(self, t, bands=True):
        p = self.base()
        p["topology"] = t
        if bands:
            for which in ("correction", "level"):
                p[which]["bandsHz"] = dict(p[which]["bandsHz"], **{k: v for k, v in OWNER_BANDS[which].items()
                                                                  if any(d["id"] == k for d in t["drivers"])})
        return ed.design(self.tr.room(48000), p, None, internal=True)

    def test_sim_owner_topology_equals_legacy(self):
        a = self.run_t(self.owner_like())
        b = self.tr.result("dj-lowlatency", 48000)
        for fa, fb in zip(a["filters"], b["filters"]):
            np.testing.assert_array_equal(fa["taps"], fb["taps"])

    def test_route_gain_enters_prediction_and_alignment(self):
        a = self.run_t(self.owner_like((0, 0)))
        b = self.run_t(self.owner_like((-6, -6)))
        pa, pb = a["curves"]["predicted"]["MLP"]["in-L"], b["curves"]["predicted"]["MLP"]["in-L"]
        fl = a["_internal"]["grid"].fl
        lo = (fl > 40) & (fl < 80)                                           # sub-only region: −6 dB route gain
        self.assertAlmostEqual(float(np.median(pa[lo] - pb[lo])), 6.0, delta=0.3)
        self.assertNotEqual(a["alignment"]["pairs"][0]["lossDb"], b["alignment"]["pairs"][0]["lossDb"])
        self.assertIn("in-L·10^(-6/20)", b["routing"]["summing"][0]["statement"])

    def test_shared_sub_three_inputs(self):
        t = self.owner_like()
        t["inputs"].append({"id": "in-C", "name": "C", "refDriver": "drv-tops-c"})
        t["drivers"].insert(2, {"id": "drv-tops-c", "name": "Tops C", "out": 1, "band": {"low": "xo-200", "high": None},
                                "trimDb": 0, "group": "tops"})
        t["routes"] += [{"input": "in-C", "driver": "drv-tops-c", "gainDb": 0},
                        {"input": "in-C", "driver": "drv-sub", "gainDb": 0}]
        p_bands = dict(OWNER_BANDS)
        p = self.base(); p["topology"] = t
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], **p_bands[which],
                                       **{"drv-tops-c": OWNER_BANDS[which]["drv-tops-r"]})
        res = ed.design(self.tr.room(48000), p, None)        # C reuses output 1's measurement (same box position)
        pr = res["alignment"]["pairs"]
        self.assertEqual(sorted(pr[0]["inputs"]), ["in-C", "in-L", "in-R"])
        self.assertIn("+9.54 dB", res["routing"]["summing"][0]["statement"])
        self.assertEqual(set(res["curves"]["predicted"]["MLP"]), {"in-L", "in-R", "in-C"})

    def test_mains_only(self):
        t = {"inputs": [{"id": "in-L", "name": "L", "refDriver": "dl"}, {"id": "in-R", "name": "R", "refDriver": "dr"}],
             "drivers": [{"id": "dl", "name": "L", "out": 0, "band": {"low": None, "high": None}, "trimDb": 0, "group": "m"},
                         {"id": "dr", "name": "R", "out": 1, "band": {"low": None, "high": None}, "trimDb": 0, "group": "m"}],
             "edges": [], "routes": [{"input": "in-L", "driver": "dl", "gainDb": 0},
                                     {"input": "in-R", "driver": "dr", "gainDb": 0}], "timingRefDriver": "dl"}
        p = self.base(); p["topology"] = t
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], dl=OWNER_BANDS[which]["drv-tops-l"],
                                       dr=OWNER_BANDS[which]["drv-tops-r"])
        res = ed.design(self.tr.room(48000), p, None)
        self.assertIsNone(res["alignment"])
        self.assertEqual(len(res["level"]["components"]), 2)                # L and R are independent components
        self.assertEqual(res["routing"]["summing"], [])
        self.assertTrue(res["checks"]["cutOnlyPass"])

    def test_live_offset_per_component(self):
        t = copy.deepcopy(owner_topology("EA"))
        for e in t["edges"]:
            e["phase"] = "minimum"
        p = ed.preset("live"); p["allowUncalibrated"] = True; p["topology"] = t
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], **OWNER_BANDS[which])
        res = ed.design(self.tr.room(48000), p, None)
        legacy = ed.design(self.tr.room(48000), dict(ed.preset("live"), allowUncalibrated=True), None)
        for fa, fb in zip(res["filters"], legacy["filters"]):
            np.testing.assert_array_equal(fa["taps"], fb["taps"])
            self.assertEqual(fa["extraDelaySamples"], fb["extraDelaySamples"])
        self.assertLessEqual(res["latencyMaxMs"], 10.0)


if __name__ == "__main__":
    unittest.main()

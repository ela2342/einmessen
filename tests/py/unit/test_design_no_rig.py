"""No owner rig in the product presets (CLAUDE.md, BUG-079 class; architecture §4.2 "No rig values in presets",
design-spec F-30a, D-065): the presets carry method values only; without a topology every output is one full-range
channel (no refusal); roll-off anchors are derived from the lowest driver's f6_lo unless given explicitly.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_no_rig.py -v
"""
import json, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402

RIG_KEYS = {"channels"}


class NoRigInPresets(unittest.TestCase):
    def test_presets_have_no_rig_values(self):
        for name in ("dj", "dj-lowlatency", "live"):
            p = ed.preset(name)
            self.assertNotIn("channels", p, name)
            self.assertEqual(set(p["crossover"]), {"phase"}, name)              # fc/order come from the topology
            self.assertEqual(set(p["subHighpass"]), {"phase"}, name)
            self.assertEqual(p["correction"]["bandsHz"], {}, name)              # F-81 derived per driver
            self.assertEqual(p["level"]["bandsHz"], {}, name)
            self.assertNotIn("bandHz", p["alignment"], name)                    # [0.45, 2]·fc of the edge
            for k in ("rolloffTopHz", "fitLoHz"):
                self.assertNotIn(k, p["phaseCorrection"], name)                 # F-30a derived
        with open(os.path.join(c.REPO, "src", "design", "presets.json"), encoding="utf-8") as fh:
            raw = fh.read()
        self.assertNotIn('"role": "Sub"', raw)
        # the A8 parameter set's own values (private, git-ignored): none of them in the presets. No literal here, since a
        # public list of the owner's values would itself be the leak (BUG-079, AD 2026-12-27)
        if os.path.exists(c.REFERENCE_PARAMS):
            with open(c.REFERENCE_PARAMS, encoding="utf-8") as fh:
                ref = json.load(fh)
            for key, v in (("fcHz", ref["crossover"]["fcHz"]), ("fcHz", ref["subHighpass"]["fcHz"]),
                           ("rolloffTopHz", ref["phaseCorrection"].get("rolloffTopHz")),
                           ("fitLoHz", ref["phaseCorrection"].get("fitLoHz"))):
                if v is not None:
                    self.assertNotIn(f'"{key}": {v}', raw)

    def test_src_never_references_the_rig_fixture(self):
        """The rig values of the A8 / REW regression live only in the private tests/fixtures/private/rew_reference_params.json
        (team-lead rulings 2026-12-24 and 2026-12-27): nothing under src/ may name (and so load) the fixture; the presets
        must not contain its rig values (test_presets_have_no_rig_values). The src scan runs everywhere; the fixture's
        own values are checked only where the private copy exists."""
        topo_path = os.path.join(c.PRIVATE, "rew-reference-topology.json")
        if os.path.exists(c.REFERENCE_PARAMS) and os.path.exists(topo_path):
            # A8 needs the two private files to describe the same rig: the parameter set's crossover and sub HP corners
            # equal the topology's crossover and protect-hp edges (no numbers here: they're private)
            with open(c.REFERENCE_PARAMS, encoding="utf-8") as fh:
                ref = json.load(fh)
            with open(topo_path, encoding="utf-8") as fh:
                topo = json.load(fh)
            edges = {e["kind"]: e["fcHz"] for e in topo["edges"]}
            self.assertEqual((ref["crossover"]["fcHz"], ref["subHighpass"]["fcHz"]), (edges["crossover"], edges["protect-hp"]))
        hits = []
        for root, dirs, files in os.walk(os.path.join(c.REPO, "src")):
            dirs[:] = [d for d in dirs if d != "__pycache__"]
            for f in files:
                if not f.endswith((".py", ".js", ".mjs", ".json", ".html", ".css", ".md")):
                    continue
                path = os.path.join(root, f)
                with open(path, encoding="utf-8", errors="replace") as fh:
                    txt = fh.read()
                for needle in ("rew_reference_params", "owner_profile", "rew-reference-topology", "topology-owner"):
                    if needle in txt:
                        hits.append(f"{os.path.relpath(path, c.REPO)}: {needle}")
        self.assertEqual(hits, [], "src/ must not reference the test fixture")

    def test_without_topology_each_output_is_a_full_range_channel(self):
        """D-065: no speaker setup → no refusal; one full-range channel per output, cut-only room correction, no
        crossover/alignment/protection, AP off, one common L0 (keeps the outputs' balance)."""
        c.require(c.NEW_NPZ, c.CAL)
        p = c.with_cal_params(ed.preset("dj"))                              # no topology, no channels
        r = ed.design(list(c.measurements("new")), p, c.cal())
        self.assertEqual(sorted(f["role"] for f in r["filters"]), ["drv-1", "drv-2", "drv-3"])
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertIsNone(r["alignment"])
        codes = [w.split(":")[0] for w in r["warnings"]]
        self.assertIn("full-range-default", codes)
        self.assertEqual(codes.count("phase-correction-not-applicable"), 1)
        self.assertEqual(len(r["level"]["components"]), 1)                   # D-065 (AE): ONE component, one L0
        self.assertEqual(sorted(r["level"]["components"][0]["drivers"]), ["drv-1", "drv-2", "drv-3"])
        # F-81c v1.38: the sub output's level band now ends at its own −6 dB point (open upper edge), so it lands
        # within a few dB of the tops (the −75.5 dB / +33 dB make-up of v1.37 was a band bug): no outlier, plausible make-up
        self.assertFalse(any(w.startswith(("level-outlier", "makeup-implausible")) for w in r["warnings"]))
        self.assertLess(r["bands"]["drv-3"]["f6Hz"][1], 2000)               # the sub's upper −6 dB point is found
        self.assertLessEqual(r["bands"]["drv-3"]["levelHz"][1], 2000)
        self.assertEqual(r["bands"]["drv-1"]["levelHz"][1], 10000.0)        # a top keeps the METHOD cap
        self.assertLessEqual(r["makeupDb"], 12.0)
        self.assertEqual(r["curves"]["rolloffModel"].size, 0)
        for d in ("drv-1", "drv-2", "drv-3"):
            self.assertEqual(r["bands"][d]["source"], "derived")            # from the measured −6 dB points (F-81c)

    def test_channels_without_xo_fc_also_default(self):
        """Channels as the UI sends them, but no crossover fc (rig-free preset) → also the full-range default."""
        c.require(c.NEW_NPZ, c.CAL)
        p = c.with_cal_params(ed.preset("dj"))
        p["channels"] = [{"out": 0, "role": "Main L", "kind": "main"}, {"out": 1, "role": "Main R", "kind": "main"}]
        r = ed.design(list(c.measurements("new")), p, c.cal())
        self.assertEqual(sorted(f["role"] for f in r["filters"]), ["drv-1", "drv-2"])


class DerivedRolloffAnchors(unittest.TestCase):
    def test_from_f6_lo(self):
        """F-30a: fitLoHz = max(20, 0.93·f6_lo), rolloffTopHz = 1.36·f6_lo (old seat f6 29.1 → 27.1 / 39.6 Hz)."""
        c.require(c.OLD_NPZ, c.CAL)
        import test_design_topology as tt
        dm = sys.modules["einmessen_design.design"]
        p = c.with_cal_params(ed.preset("dj")); p["topology"] = tt.reference_topology("EA")
        a = dm.analyse(list(c.measurements("old")), p, c.cal())
        ld = a["lowDriver"][a["comps"][0]["id"]]
        self.assertEqual((ld["driver"], ld["anchors"]), ("drv-sub", "derived"))
        self.assertAlmostEqual(ld["f6LoHz"], 29.11, delta=0.05)
        self.assertAlmostEqual(ld["fitLoHz"], 0.93 * ld["f6LoHz"], places=9)
        self.assertAlmostEqual(ld["rolloffTopHz"], 1.36 * ld["f6LoHz"], places=9)

    def test_explicit_anchors_win(self):
        c.require(c.OLD_NPZ, c.CAL)
        dm = sys.modules["einmessen_design.design"]
        p = c.with_cal_params(c.reference_preset("dj"))                           # A8 fixture: 27 / 38 Hz explicit
        a = dm.analyse(list(c.measurements("old")), p, c.cal())
        ld = a["lowDriver"][a["comps"][0]["id"]]
        self.assertEqual((ld["fitLoHz"], ld["rolloffTopHz"], ld["anchors"]), (27, 38, "explicit"))

    def test_no_low_driver_no_model(self):
        """No driver reaching below 60 Hz (mains only) → no roll-off model, AP off (no-low-driver)."""
        c.require(c.NEW_NPZ, c.CAL)
        t = {"inputs": [{"id": "A", "name": "A", "refDriver": "m"}],
             "drivers": [{"id": "m", "name": "M", "out": 0, "band": {"low": "hp", "high": None}, "trimDb": 0, "group": "g"}],
             "edges": [{"id": "hp", "kind": "protect-hp", "fcHz": 120, "type": "lr", "order": 4, "phase": "zero"}],
             "routes": [{"input": "A", "driver": "m", "gainDb": 0}], "timingRefDriver": "m"}
        p = c.with_cal_params(ed.preset("dj")); p["topology"] = t
        r = ed.design(list(c.measurements("new")), p, c.cal())
        self.assertEqual(len(r["curves"]["rolloffModel"]), 0)
        self.assertEqual(list(r["phaseCorrection"].values())[0]["reason"], "no-low-driver")


if __name__ == "__main__":
    unittest.main()

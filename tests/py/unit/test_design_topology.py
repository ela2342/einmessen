"""D-034 routing matrix in the design (architecture §11.2, design-spec §11 F-80…F-88).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_topology.py -v

A8 gate: the reference topology from tests/fixtures/private/rew-reference-topology.json (git-ignored) reproduces FIR_EA_* / FIR_EA0_* bit-exactly
(float32 taps identical to the WAVs), with the reference bands given explicitly per driver (design-spec F-81: "A8 uses the
explicit owner values"). Further cases use the analytic sim room from test_design_rates (3-way, shared sub for L/R/C,
mains only, route gains).
"""
import copy, json, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import topology  # noqa: E402

GOLDEN = os.path.join(c.PRIVATE, "rew-reference-topology.json")    # her rig's topology: private, local only
# The synthetic cases (Plan, SimCases, ArchitectRules, HfAlignment) run on NEUTRAL public values: the contracts' example
# topology (drv-1/2/3, xo-1 at 120 Hz, hp-1 at 30 Hz) with c.neutral_preset / c.neutral_bands, so they run in CI.
# Only the bit-exact A8 reproduction uses the owner's private topology and parameter set (BUG-079, team lead 2026-12-27).
NEUTRAL_BANDS = c.neutral_bands()


def reference_bands(topo):
    """The A8 per-driver bands: the private parameter set's per-kind bands, per driver of the private topology."""
    p = c.reference_preset("dj")
    return {w: {d["id"]: list(p[w]["bandsHz"]["sub" if d.get("way") == "sub" else "main"]) for d in topo["drivers"]}
            for w in ("correction", "level")}


def wav_role(topo, driver):
    """Which column of the rew-api reference WAVs holds a driver: the sub file for the sub, else the mains file by output."""
    d = next(x for x in topo["drivers"] if x["id"] == driver)
    if d.get("way") == "sub":
        return "sub", 0
    mains = sorted(x["out"] for x in topo["drivers"] if x.get("way") != "sub")
    return "tops", mains.index(d["out"])


def resolve_phases(t, preset):
    """What the UI's resolver does (architecture §11.2, amendment 1 revised): write the variant's phases into the
    edges (crossover.phase → crossover edges, subHighpass.phase → protect-hp edges)."""
    t = copy.deepcopy(t)
    p = c.reference_preset(preset)
    for e in t["edges"]:
        if e["kind"] == "crossover":
            e["phase"] = p["crossover"]["phase"]
        elif e["kind"] == "protect-hp":
            e["phase"] = p["subHighpass"]["phase"]
    return t


def resolve_phases_neutral(t, preset):
    """resolve_phases with the neutral preset's variant phases (the synthetic cases)."""
    t = copy.deepcopy(t)
    p = c.neutral_preset(preset)
    for e in t["edges"]:
        if e["kind"] == "crossover":
            e["phase"] = p["crossover"]["phase"]
        elif e["kind"] == "protect-hp":
            e["phase"] = p["subHighpass"]["phase"]
    return t


def reference_topology(variant):
    c.require_private(GOLDEN)
    with open(GOLDEN, encoding="utf-8") as fh:
        t = json.load(fh)
    return resolve_phases(t, {"EA": "dj", "EA0": "dj-lowlatency"}[variant])


def reference_params(variant):
    p = c.params_for(variant)
    p["topology"] = reference_topology(variant)
    rb = reference_bands(p["topology"])
    for which in ("correction", "level"):
        p[which]["bandsHz"] = dict(p[which]["bandsHz"], **rb[which])
    return p


class ReferenceA8(unittest.TestCase):
    def check(self, variant):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL, *c.WAV[variant])
        rp = reference_params(variant)
        res = ed.design(list(c.measurements("new")), rp, c.cal())
        legacy = c.einmessen_result(variant)
        _, t = c.read_wav_f32(c.WAV[variant][0])
        _, s = c.read_wav_f32(c.WAV[variant][1])
        wav = {"tops": t, "sub": s}
        for flt in res["filters"]:
            grp, col = wav_role(rp["topology"], flt["driver"])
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
    def test_reference_structure(self):
        """two mains + a shared sub (the example topology): one component; the sub aligned to both mains at the crossover."""
        p = topology.Plan(c.neutral_topology())
        self.assertEqual(len(p.components), 1)
        self.assertEqual(sorted(p.components[0]["drivers"]), ["drv-1", "drv-2", "drv-3"])
        self.assertEqual(p.kind("drv-3"), "sub")
        self.assertEqual(p.kind("drv-1"), "main")
        chain = p.alignment_chain(p.components[0])
        self.assertEqual([(d, [(i, n, e["id"]) for i, n, e in links]) for d, links in chain],
                         [("drv-3", [("in-L", "drv-1", "xo-1"), ("in-R", "drv-2", "xo-1")])])

    def test_legacy_equivalent(self):
        t = topology.from_legacy(c.neutral_preset("dj"))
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
        p = c.neutral_preset("dj-lowlatency")
        p["allowUncalibrated"] = True
        p["phaseCorrection"]["modelSource"] = "self"
        return p

    def reference_like(self, gains=(0, 0)):
        """the example topology (≡ the neutral legacy channels), phases as the dj-lowlatency variant resolves them."""
        t = resolve_phases_neutral(c.neutral_topology(), "dj-lowlatency")
        for r in t["routes"]:
            if r["driver"] == "drv-3":
                r["gainDb"] = gains[0] if r["input"] == "in-L" else gains[1]
        return t

    def run_t(self, t, bands=True):
        p = self.base()
        p["topology"] = t
        if bands:
            for which in ("correction", "level"):
                p[which]["bandsHz"] = dict(p[which]["bandsHz"], **{k: v for k, v in NEUTRAL_BANDS[which].items()
                                                                  if any(d["id"] == k for d in t["drivers"])})
        return ed.design(self.tr.room(48000), p, None, internal=True)

    def test_sim_reference_topology_equals_legacy(self):
        a = self.run_t(self.reference_like())
        b = self.tr.result("dj-lowlatency", 48000)
        for fa, fb in zip(a["filters"], b["filters"]):
            np.testing.assert_array_equal(fa["taps"], fb["taps"])

    def test_route_gain_enters_prediction_and_alignment(self):
        a = self.run_t(self.reference_like((0, 0)))
        b = self.run_t(self.reference_like((-6, -6)))
        pa, pb = a["curves"]["predicted"]["MLP"]["in-L"], b["curves"]["predicted"]["MLP"]["in-L"]
        fl = a["_internal"]["grid"].fl
        # sub-only region: below fc/2 the mains are ≥ 24 dB down (LR4 HP at fc/2 = −24.6 dB, plus the room's own 70 Hz
        # HP), so the sub route's −6 dB shows as −6 dB in the sum
        fc = c.neutral_preset("dj")["crossover"]["fcHz"]
        lo = (fl > 1.2 * c.neutral_preset("dj")["subHighpass"]["fcHz"]) & (fl < fc / 2)   # above the sub HP's knee
        self.assertAlmostEqual(float(np.median(pa[lo] - pb[lo])), 6.0, delta=0.3)
        self.assertNotEqual(a["alignment"]["pairs"][0]["lossDb"], b["alignment"]["pairs"][0]["lossDb"])
        self.assertIn("in-L·10^(-6/20)", b["routing"]["summing"][0]["statement"])

    def test_shared_sub_three_inputs(self):
        t = self.reference_like()
        t["inputs"].append({"id": "in-C", "name": "C", "refDriver": "drv-c"})
        t["drivers"].insert(2, {"id": "drv-c", "name": "Centre", "out": 1, "way": "full", "band": {"low": "xo-1", "high": None},
                                "trimDb": 0, "group": "Mains"})
        t["routes"] += [{"input": "in-C", "driver": "drv-c", "gainDb": 0},
                        {"input": "in-C", "driver": "drv-3", "gainDb": 0}]
        p = self.base(); p["topology"] = t
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], **c.neutral_bands(t)[which])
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
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], dl=NEUTRAL_BANDS[which]["drv-1"],
                                       dr=NEUTRAL_BANDS[which]["drv-2"])
        res = ed.design(self.tr.room(48000), p, None)
        self.assertIsNone(res["alignment"])
        self.assertEqual(len(res["level"]["components"]), 1)                # no edges: ONE component (D-065, AE)
        self.assertEqual(res["routing"]["summing"], [])
        self.assertTrue(res["checks"]["cutOnlyPass"])

    def test_live_offset_per_component(self):
        t = resolve_phases_neutral(c.neutral_topology(), "live")
        p = c.neutral_preset("live"); p["allowUncalibrated"] = True; p["topology"] = t
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], **NEUTRAL_BANDS[which])
        res = ed.design(self.tr.room(48000), p, None)
        legacy = ed.design(self.tr.room(48000), dict(c.neutral_preset("live"), allowUncalibrated=True), None)
        for fa, fb in zip(res["filters"], legacy["filters"]):
            np.testing.assert_array_equal(fa["taps"], fb["taps"])
            self.assertEqual(fa["extraDelaySamples"], fb["extraDelaySamples"])
        self.assertLessEqual(res["latencyMaxMs"], 10.0)


class ArchitectRules(unittest.TestCase):
    """architecture §11.2 amendments: variant phases override edge phases; driverId matching; legacy-xo-ignored."""

    def test_topology_as_given_with_guards(self):
        from einmessen_design.topology import resolve
        p = c.neutral_preset("live"); p["topology"] = c.neutral_topology()   # edges zero-phase, variant minimum
        plan = resolve(p)
        self.assertEqual({e["id"]: e["phase"] for e in plan.edges.values()}, {"xo-1": "zero", "hp-1": "zero"})
        self.assertEqual(sorted(w.split(":")[0] for w in plan.warnings), ["phase-mismatch", "phase-mismatch"])
        p["topology"] = resolve_phases_neutral(p["topology"], "live")
        self.assertEqual(resolve(p).warnings, [])
        p["crossover"] = dict(p["crossover"], fcHz=150)                     # a legacy fc that differs from the topology's
        self.assertTrue(any(w.startswith("legacy-xo-ignored") for w in resolve(p).warnings))
        self.assertEqual(resolve(p).edges["xo-1"]["fcHz"], 120)            # topology fc is authoritative

    def test_driver_id_matching(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        ms = copy.deepcopy(list(c.measurements("new")))
        for m in ms:                                                      # outputs scrambled, driverId set
            for ch, (drv, out) in zip(m["channels"], (("drv-tops-l", 7), ("drv-tops-r", 5), ("drv-sub", 6))):
                ch["driverId"], ch["out"] = drv, out
        r = ed.design(ms, reference_params("EA"), c.cal())
        ref = ed.design(list(c.measurements("new")), reference_params("EA"), c.cal())
        for a, b in zip(r["filters"], ref["filters"]):
            np.testing.assert_array_equal(a["taps"], b["taps"])


class ExcludeFromTarget(unittest.TestCase):
    """F-82 exclude option: a level-outlier driver can be left out of the component's common L0 (still corrected)."""

    def test_exclude_sub_from_target(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        base = ed.design(list(c.measurements("new")), reference_params("EA0"), c.cal())
        p = reference_params("EA0"); p["level"]["excludeFromTarget"] = ["drv-sub"]
        r = ed.design(list(c.measurements("new")), p, c.cal())
        lv = base["level"]["perChannelDb"]
        self.assertAlmostEqual(base["level"]["targetLevelDb"], min(lv.values()))
        self.assertAlmostEqual(r["level"]["targetLevelDb"], min(lv["drv-tops-l"], lv["drv-tops-r"]))
        self.assertEqual(r["level"]["excludedFromTarget"], ["drv-sub"])
        self.assertNotIn("excludedFromTarget", base["level"])
        self.assertTrue(r["checks"]["cutOnlyPass"])
        self.assertEqual(len(r["filters"]), 3)                               # the sub is still corrected

    def test_all_excluded_refused_and_unknown_warns(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        p = reference_params("EA0"); p["level"]["excludeFromTarget"] = ["drv-sub", "drv-tops-l", "drv-tops-r"]
        with self.assertRaisesRegex(ValueError, "excludes every driver"):
            ed.design(list(c.measurements("new")), p, c.cal())
        p = reference_params("EA0"); p["level"]["excludeFromTarget"] = ["nope"]
        r = ed.design(list(c.measurements("new")), p, c.cal())
        self.assertTrue(any(w.startswith("exclude-unknown-driver") for w in r["warnings"]))
        self.assertNotIn("excludedFromTarget", r["level"])                  # never an empty list (contract)


class MusicProtection(unittest.TestCase):
    """F-81b: a driver whose exported filter passes below its protectionHpHz → 'music-unprotected'."""

    def run_with(self, php, low_edge=None):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        p = reference_params("EA")
        t = p["topology"]
        tops = next(d for d in t["drivers"] if d["id"] == "drv-tops-l")
        tops["protectionHpHz"] = php
        tops["band"]["low"] = low_edge if low_edge is not None else next(e["id"] for e in t["edges"] if e["kind"] == "crossover")
        self.name = tops["name"]                                        # the private topology's name for it
        return ed.design(list(c.measurements("new")), p, c.cal())

    def has(self, r):
        return any(w.startswith("music-unprotected") for w in r["warnings"])

    def test_reference_rig_no_warning(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        xo = int(next(e["fcHz"] for e in reference_topology("EA")["edges"] if e["kind"] == "crossover"))
        self.assertFalse(self.has(self.run_with(xo // 2)))                  # a protection limit below the crossover

    def test_edge_below_limit_warns(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        xo = int(next(e["fcHz"] for e in reference_topology("EA")["edges"] if e["kind"] == "crossover"))
        php = xo * 3 // 2                                                    # a protection limit above the crossover
        r = self.run_with(php)
        self.assertTrue(self.has(r))
        self.assertTrue(any(self.name in w and f"({php} Hz)" in w for w in r["warnings"] if w.startswith("music-")))


class OpenLowEdge(unittest.TestCase):
    """F-81c: a driver without a lower edge: f6_lo from the band core downward with ½-oct persistence."""

    def test_synthetic_null_and_mode(self):
        from einmessen_design import bands
        from einmessen_design.grid import make_grid
        fl = make_grid(ed.preset("dj"), 48000).fl
        M3 = np.where(fl < 100, -40 * np.log2(100 / fl), 0.0)               # roll-off below 100 Hz (24 dB/oct-ish)
        M3 = M3 - 12 * np.exp(-((np.log2(fl / 300)) / 0.05) ** 2)            # a narrow passband null at 300 Hz
        M3 = M3 + 30 * np.exp(-((np.log2(fl / 40)) / 0.03) ** 2)             # an LF room mode at 40 Hz below the range
        lvl, f6, _ = bands.f6_points(M3, fl, 20, 12000, open_low=True)
        self.assertAlmostEqual(f6, 100 * 2 ** (-6 / 40), delta=2)            # the real roll-off, not 300 Hz or 40 Hz
        flat = np.zeros_like(fl)
        self.assertEqual(bands.f6_points(flat, fl, 20, 12000, open_low=True)[1], 20.0)   # truly full range

    def test_reference_tops_full_range(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        t = {"inputs": [{"id": "A", "name": "A", "refDriver": "m"}],
             "drivers": [{"id": "m", "name": "Tops L", "out": 0, "band": {"low": None, "high": None}, "trimDb": 0, "group": "g"}],
             "edges": [], "routes": [{"input": "A", "driver": "m", "gainDb": 0}], "timingRefDriver": "m"}
        for seat in ("new", "old"):
            p = c.with_cal_params(ed.preset("dj")); p["topology"] = t
            r = ed.design(list(c.measurements(seat)), p, c.cal())
            f6 = r["bands"]["m"]["f6Hz"][0]
            self.assertTrue(80 < f6 < 160, (seat, f6))                       # the tops' real roll-off, not 20.14 Hz
            self.assertGreater(r["bands"]["m"]["correctionHz"][0], 80)


class DerivedBands(unittest.TestCase):
    """F-81 (design-spec v1.11) without overrides on the owner topology: within ±0.5 Hz of the owner values."""

    @classmethod
    def setUpClass(cls):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        cls.r = {}
        for seat in ("new", "old"):
            p = c.params_for("EA"); p["topology"] = reference_topology("EA")     # no per-driver bands → derived
            cls.r[seat] = ed.design(list(c.measurements(seat)), p, c.cal())

    def test_tops(self):
        for seat, r in self.r.items():
            for d in ("drv-tops-l", "drv-tops-r"):
                b = r["bands"][d]
                self.assertEqual(b["source"], "derived")
                # low edge: the crossover rule, unchanged (owner value 150 / 250 Hz). High edge is open: since
                # design-spec v1.38 min(12 kHz, f6_hi) / min(10 kHz, f6_hi/1.08), f6_hi from the two-pass core search
                f6_hi = b["f6Hz"][1]
                self.assertGreater(f6_hi, 9000, f"{seat} {d}")                # a top's real HF −6 dB point
                np.testing.assert_allclose(b["correctionHz"], [150, min(12000, f6_hi)], atol=0.5, err_msg=f"{seat} {d}")
                np.testing.assert_allclose(b["levelHz"], [250, min(10000, f6_hi / 1.08)], atol=0.5, err_msg=f"{seat} {d}")

    def test_sub(self):
        for seat, r in self.r.items():
            b = r["bands"]["drv-sub"]
            np.testing.assert_allclose(b["correctionHz"], [30, 250], atol=0.5, err_msg=seat)
            np.testing.assert_allclose(b["levelHz"], [32, 180], atol=0.5, err_msg=seat)


class HfAlignment(unittest.TestCase):
    """F-83a: at fc ≥ 500 Hz the scan range is ±4/fc around the measured arrival difference."""

    def test_range_around_arrival(self):
        import test_design_rates as tr
        t = {"inputs": [{"id": "A", "name": "A", "refDriver": "lo"}],
             "drivers": [{"id": "lo", "name": "Lo", "out": 0, "band": {"low": None, "high": "x"}, "trimDb": 0, "group": "g"},
                         {"id": "hi", "name": "Hi", "out": 1, "band": {"low": "x", "high": None}, "trimDb": 0, "group": "g"}],
             "edges": [{"id": "x", "kind": "crossover", "fcHz": 2500, "type": "lr", "order": 4, "phase": "zero"}],
             "routes": [{"input": "A", "driver": "lo", "gainDb": 0}, {"input": "A", "driver": "hi", "gainDb": 0}],
             "timingRefDriver": "lo"}
        p = c.neutral_preset("dj-lowlatency"); p["allowUncalibrated"] = True; p["topology"] = t
        p["phaseCorrection"]["modelSource"] = "self"
        for which in ("correction", "level"):
            p[which]["bandsHz"] = dict(p[which]["bandsHz"], lo=[150, 3000], hi=[2000, 12000])
        r = ed.design(tr.room(48000), p, None, internal=True)
        pair = r["alignment"]["pairs"][0]
        tp = r["_internal"]["plan"]
        self.assertEqual(pair["driver"], "hi")
        dms = np.asarray(pair["scan"]["delayMs"], dtype=float)
        self.assertLessEqual(dms[-1] - dms[0], 2 * 4 / 2500 * 1e3 + 0.05)   # ±1.6 ms, not −10…+20 ms
        self.assertIsNotNone(tp)


class ApValidation(unittest.TestCase):
    """F-86a (design-spec v1.10): self roll-off model only after the GD validation (band-mean GD error ≤ 10 %,
    lowest near-equal slope − 8). The owner A8 uses the override: untouched."""

    def run_self(self, which):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        return ed.design(list(c.measurements(which)), c.with_cal_params(c.reference_preset("dj")), c.cal())

    def test_old_seat_passes_slope_48(self):
        r = self.run_self("old")
        v = list(r["phaseCorrection"].values())[0]
        self.assertTrue(v["validated"], v)
        self.assertEqual(v["bestSlopeDbPerOct"], 56)
        self.assertEqual(v["usedSlopeDbPerOct"], 48)
        self.assertFalse(any(w.startswith("ap-validation-failed") for w in r["warnings"]))

    def test_old_seat_method_range_gives_40(self):
        """Consistency with METHOD §8 (30–38 Hz): 48/56 near-equal → lowest 48 − 8 = 40, METHOD's choice."""
        dm = sys.modules["einmessen_design.design"]
        c.require(c.OLD_NPZ, c.CAL)
        p = c.with_cal_params(c.reference_preset("dj"))
        a = dm.analyse(list(c.measurements("old")), p, c.cal())
        _, v = dm._validate_self_model(p, a, a["comps"][0], a["grid"], range_hz=(30, 38))
        self.assertTrue(v["validated"])
        self.assertEqual(v["usedSlopeDbPerOct"], 40)

    def test_new_seat_self_model_fails(self):
        """F-86a v1.12: new seat best = 24 dB/oct (4.2 %), the edge of the candidates → slope-at-range-limit."""
        r = self.run_self("new")
        v = list(r["phaseCorrection"].values())[0]
        self.assertFalse(v["validated"])                                     # METHOD §8: implausible at the new seat
        self.assertEqual((v["bestSlopeDbPerOct"], v["reason"]), (24, "slope-at-range-limit"))
        self.assertTrue(any(w.startswith("ap-validation-failed") for w in r["warnings"]))
        self.assertEqual(set(v["errorPctBySlope"]), {"24", "32", "40", "48", "56", "64", "72"})

    def test_best_at_72_fails(self):
        """Artificial case: measured GD scaled up so the steepest model fits best → slope-at-range-limit at 72."""
        dm = sys.modules["einmessen_design.design"]
        c.require(c.OLD_NPZ, c.CAL)
        p = c.with_cal_params(c.reference_preset("dj"))
        a = dm.analyse(list(c.measurements("old")), p, c.cal())
        real = dm.predict.group_delay_ms
        dm.predict.group_delay_ms = lambda Z, fl: 3.0 * real(Z, fl)        # 3× the measured GD (beyond any model)
        try:
            _, v = dm._validate_self_model(p, a, a["comps"][0], a["grid"])
        finally:
            dm.predict.group_delay_ms = real
        self.assertEqual(v["bestSlopeDbPerOct"], 72, v["errorPctBySlope"])
        self.assertFalse(v["validated"])
        self.assertEqual(v["reason"], "slope-at-range-limit")

    def test_override_skips_validation(self):
        c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)
        self.assertNotIn("phaseCorrection", c.einmessen_result("EA"))


if __name__ == "__main__":
    unittest.main()

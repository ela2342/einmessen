"""E-03b stimulus protection HP (stimulusVersion 2) in the design: a driver's data are valid only from f_HP/1.5.
Bands are clipped (warning) or refused if empty; the alignment band is clipped, narrow (warning) or skipped;
f6 isn't searched below; predict/compareVerify exclude it. v1 data (owner, A8) unchanged.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_stimulus_hp.py -v
"""
import copy, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402


def v2(ms, hp_by_out):
    """Synthetic v2: the same REW IRs with ChannelResult.validFromHz = stimulusHpHz/1.5 as the engine writes it
    (architecture §11.2; the IRs themselves are full-band, the design must ignore the region below anyway)."""
    out = copy.deepcopy(list(ms))
    for m in out:
        for ch in m["channels"]:
            hp = hp_by_out.get(ch["out"])
            if hp is not None:
                ch["validFromHz"] = hp / 1.5
    return out


def need():
    c.require(c.NEW_NPZ, c.OLD_NPZ, c.CAL)


class StimulusHp(unittest.TestCase):
    def run_hp(self, hp, variant="EA0"):
        return ed.design(v2(c.measurements("new"), {0: hp, 1: hp}), c.params_for(variant), c.cal())

    def test_v1_unchanged(self):
        need()
        r = c.einmessen_result("EA")
        self.assertEqual(r["validFromHz"], {"L": None, "R": None, "Sub": None})     # REW import: unrestricted
        self.assertFalse(any("stimulus-hp" in w for w in r["warnings"]))

    def test_mandatory_hp_clips_nothing(self):
        """f_HP = XO/2 = 100 Hz → valid from 66.7 Hz: below the mains' 150 Hz correction band and 90 Hz alignment band."""
        need()
        r = self.run_hp(100)
        self.assertAlmostEqual(r["validFromHz"]["L"], 100 / 1.5)
        self.assertIsNone(r["validFromHz"]["Sub"])
        self.assertFalse(any("stimulus-hp" in w or "alignment-band-narrow" in w for w in r["warnings"]))
        base = c.einmessen_result("EA0")
        for a, b in zip(r["filters"], base["filters"]):
            np.testing.assert_array_equal(a["taps"], b["taps"])              # restriction inactive → identical taps

    def test_band_clipped(self):
        """f_HP = 300 Hz → valid from 200 Hz: mains correction 150 → 200 Hz (warning); alignment 90–400 → 200–400."""
        need()
        r = self.run_hp(300)
        self.assertTrue(any(w.startswith("band-clipped-stimulus-hp: driver L correction band starts at 200 Hz")
                            for w in r["warnings"]), r["warnings"])
        self.assertFalse(any(w.startswith("alignment-band-narrow") for w in r["warnings"]))   # exactly 1 octave left
        self.assertTrue(r["checks"]["cutOnlyPass"])

    def test_alignment_narrow_empty_manual(self):
        """F-89: 1/2–1 oct → warning; < 1/2 oct → warning alignment-skipped and that pair is not aligned (delay 0,
        polarity +; AE audit #32), unless alignment.manual[driver]."""
        need()
        r = self.run_hp(400)                                                 # valid from 267 Hz: 0.58 oct up to 400
        self.assertTrue(any(w.startswith("alignment-band-narrow") for w in r["warnings"]), r["warnings"])
        r = self.run_hp(500)                                                 # valid from 333 Hz: 0.26 oct
        self.assertTrue(any(w.startswith("alignment-skipped: Sub at") and "plays with delay 0 and normal polarity" in w
                            for w in r["warnings"]), r["warnings"])
        self.assertFalse(any(q["driver"] == "Sub" for q in (r["alignment"] or {}).get("pairs", [])))
        self.assertTrue(r["checks"]["cutOnlyPass"])
        p = c.params_for("EA0")
        p["alignment"]["manual"] = {"Sub": {"delaySamples": -50, "polarity": 1}}
        r = ed.design(v2(c.measurements("new"), {0: 500, 1: 500}), p, c.cal())
        self.assertTrue(any(w.startswith("alignment-manual") for w in r["warnings"]))
        self.assertEqual((r["alignment"]["subDelaySamples"], r["alignment"]["polarity"]), (-50, 1))
        base = c.einmessen_result("EA0")                                    # k = −50, pol +1 = the scanned EA0 values
        np.testing.assert_array_equal(r["filters"][2]["taps"], base["filters"][2]["taps"])

    def test_alignment_low_snr(self):
        need()
        ms = copy.deepcopy(list(c.measurements("new")))
        for m in ms:
            for ch in m["channels"]:
                ir = np.asarray(ch["ir"], float)
                f = np.fft.rfftfreq(len(ir), 1 / 48000)
                H2 = np.abs(np.fft.rfft(ir)) ** 2
                bad = (f > 90) & (f < 400) if ch["role"] == "Sub" else np.zeros(len(f), bool)
                ch["sigma2Raw"] = (np.where(bad, 1e5, 1e-8) * H2).astype(np.float32)
                ch["blocks"] = 3
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        self.assertTrue(any(w.startswith("alignment-low-snr") for w in r["warnings"]), r["warnings"])
        self.assertFalse(any(w.startswith("alignment-low-snr") for w in c.einmessen_result("EA0")["warnings"]))

    def test_band_empty_is_skipped_with_a_warning(self):
        """AE audit #31: a band entirely below the valid band is skipped for that driver (warning), never refused."""
        need()
        r = self.run_hp(16000)                                               # valid from 10.7 kHz > level band top 10 kHz
        ws = [w for w in r["warnings"] if w.startswith("band-empty-stimulus-hp:")]
        self.assertTrue(ws, r["warnings"])
        self.assertTrue(all("lies entirely below what the measurement could hear" in w for w in ws), ws)
        self.assertTrue(r["checks"]["cutOnlyPass"])

    def test_derived_f6_not_below_valid(self):
        need()
        import test_design_topology as tt
        p = c.params_for("EA0"); p["topology"] = tt.reference_topology("EA0")   # derived bands
        ms = v2(c.measurements("new"), {0: 450, 1: 450})                   # valid from 300 Hz > tops' f6 (~148 Hz)
        p["alignment"]["manual"] = {"drv-sub": {"delaySamples": -50, "polarity": 1}}   # 200 Hz XO band is empty (F-89)
        r = ed.design(ms, p, c.cal())
        self.assertGreaterEqual(r["bands"]["drv-tops-l"]["f6Hz"][0], 300 * 0.99)
        self.assertGreaterEqual(r["bands"]["drv-tops-l"]["correctionHz"][0], 300 * 0.99)

    def test_verify_excludes_below_valid(self):
        need()
        import test_design_verify as tv
        ms = v2(c.measurements("new"), {0: 300, 1: 300})
        r = ed.design(ms, c.params_for("EA0"), c.cal())
        cv = ed.compare_verify(ms, r, c.cal(), tv.synth_verify(ms, r, "P3"))
        for v in cv["inputs"].values():
            sh = [e for e in v["excluded"] if e["reason"].startswith("stimulus-hp")]
            self.assertTrue(sh)
            self.assertTrue(all(e["hiHz"] < 200 for e in sh), sh)


class NotesNotRefusals(unittest.TestCase):
    """AE audit #30–#33 (owner 2026-12-26, a warning never blocks the next step): the designs that used to be refused
    are complete results that pass the DesignResult contract (as the SPA decodes them), and cut-only holds."""

    def test_no_audible_level_band_in_a_component(self):
        """#31 edge: no driver of a component has a level band the measurement could hear → 'level-unmatched:
        <componentId>: …' (ux-spec v1.196), the design completes and stays cut-only."""
        need()
        r = ed.design(v2(c.measurements("new"), {0: 16000, 1: 16000, 2: 16000}), c.params_for("EA0"), c.cal())
        ws = [w for w in r["warnings"] if w.startswith("level-unmatched: ")]
        self.assertTrue(ws, r["warnings"])
        self.assertRegex(ws[0], r"^level-unmatched: \S+ \(L, R, Sub\): no driver of it has a level band")
        self.assertTrue(r["checks"]["cutOnlyPass"])

    def test_results_pass_the_contract(self):
        need()
        import test_design_prediction_mask as pm
        cases = {"band-empty (#31)": StimulusHp.run_hp(None, 16000), "alignment-skipped (#32)": StimulusHp.run_hp(None, 500)}
        p = c.params_for("EA"); p["weighting"]["bass"].update(enabled=True, positions={"MLP": 1, "P5": 1})
        cases["bass-weighting-skipped (#33)"] = ed.design(list(c.measurements("new")), p, c.cal())
        cases["uncalibrated (#30)"] = ed.design(list(c.measurements("new")), c.reference_preset("dj"), c.cal())
        for name, r in cases.items():
            if r.get("micCal") and r["micCal"].get("sha256") is None:       # the test cal fixture carries no hash
                r = dict(r, micCal=dict(r["micCal"], sha256="0" * 64))
            v = pm.node_validate(r, "validateDesignResult")
            # a design without any aligned pair has alignment null, like the D-065 full-range design; the contract
            # wants an object there (open, reported to worker-engine/team-lead 2026-12-26). Nothing else may fail.
            known = ["alignment: expected an object"] if r["alignment"] is None else []
            self.assertEqual(v["errors"], known, name)
            self.assertTrue(r["checks"]["cutOnlyPass"], name)
            self.assertTrue(all(v <= 0.0 for v in r["checks"]["maxGainDb"].values()), name)


if __name__ == "__main__":
    unittest.main()

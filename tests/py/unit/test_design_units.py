"""Unit tests for einmessen_design (synthetic data; no private fixtures needed except where noted).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_units.py -v
"""
import ast, os, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402
from einmessen_design import correction, crossover, spectra, target  # noqa: E402
from einmessen_design.grid import make_grid  # noqa: E402

PKG_DIR = os.path.join(c.PKG, "einmessen_design")
ALLOWED_IMPORTS = {"numpy", "copy", "io", "time", "json", "math", "hashlib"}
FILE_READERS = {"presets.py": {"os", "json"}}       # the one sanctioned file read: src/design/presets.json


class Purity(unittest.TestCase):
    def test_imports_are_pyodide_safe(self):
        """Only numpy/stdlib-without-I/O imports (no js, pyodide, os, open(), REW/HTTP)."""
        for fn in sorted(os.listdir(PKG_DIR)):
            if not fn.endswith(".py"):
                continue
            with open(os.path.join(PKG_DIR, fn)) as fh:
                src = fh.read()
            tree = ast.parse(src)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    names = [a.name.split(".")[0] for a in node.names]
                elif isinstance(node, ast.ImportFrom):
                    names = [] if node.level else [node.module.split(".")[0]]
                else:
                    if (isinstance(node, ast.Call) and getattr(node.func, "id", None) == "open"
                            and fn not in FILE_READERS):
                        self.fail(f"{fn}: open() call")
                    continue
                for n in names:
                    self.assertIn(n, ALLOWED_IMPORTS | FILE_READERS.get(fn, set()), f"{fn}: import {n}")

    def test_py312_syntax(self):
        """Pyodide 0.27 = CPython 3.12: parse with feature_version (3, 12)."""
        for fn in os.listdir(PKG_DIR):
            if fn.endswith(".py"):
                with open(os.path.join(PKG_DIR, fn)) as fh:
                    ast.parse(fh.read(), feature_version=(3, 12))


class WorkerManifest(unittest.TestCase):
    def test_config_js_lists_every_package_file(self):
        """src/design/config.js PY_FILES must mount every module (else Pyodide fails at import time only)."""
        import re
        with open(os.path.join(c.REPO, "src", "design", "config.js"), encoding="utf-8") as fh:
            js = fh.read()
        mods = re.search(r"\.\.\.\[([^\]]*)\]\.map\(\(m\) => `py/einmessen_design/\$\{m\}\.py`\)", js)
        self.assertIsNotNone(mods, "PY_FILES module list not found in config.js")
        listed = sorted(re.findall(r"'([a-z_0-9]+)'", mods.group(1)))
        have = sorted(f[:-3] for f in os.listdir(PKG_DIR) if f.endswith(".py"))
        self.assertEqual(listed, have)
        for f in ("'presets.json'", "'py/pyodide_entry.py'"):
            self.assertIn(f, js)


class Presets(unittest.TestCase):
    def test_presets_differ_only_as_documented(self):
        """design-spec presets table: dj = EA, dj-lowlatency = EA0, live = all minimum phase, 2 ms."""
        self.assertEqual(sorted(ed.load_presets()), ["dj", "dj-lowlatency", "live"])
        dj, low, live = ed.preset("dj"), ed.preset("dj-lowlatency"), ed.preset("live")

        def diff(a, b, path=""):
            if isinstance(a, dict):
                return [d for k in sorted(set(a) | set(b)) for d in diff(a.get(k), b.get(k), f"{path}.{k}")]
            return [] if a == b else [(path, a, b)]
        self.assertEqual(diff(dj, low), [(".fir.preS", 0.5, 0.05), (".name", "EA", "EA0"),
                                         (".phaseCorrection.enabled", True, False), (".preset", "dj", "dj-lowlatency"),
                                         (".subHighpass.phase", "zero", "minimum")])
        self.assertEqual(diff(low, live), [(".alignment.delayRangeMs", [-10, 20], [-8, 8]),
                                           (".alignment.negativeDelay", "advance-sub", "delay-mains"),
                                           (".crossover.phase", "zero", "minimum"), (".fir.fadeInS", 0.05, 0.001),
                                           (".fir.preS", 0.05, 0.002), (".name", "EA0", "live"),
                                           (".preset", "dj-lowlatency", "live")])

    def test_fresh_copies(self):
        a = ed.preset("dj"); a["fir"]["preS"] = 9
        self.assertEqual(ed.preset("dj")["fir"]["preS"], 0.5)

    def test_json_is_the_source(self):
        import json
        from einmessen_design import presets
        self.assertTrue(presets.PRESETS_PATH.endswith(os.path.join("src", "design", "presets.json")))
        with open(presets.PRESETS_PATH, encoding="utf-8") as fh:
            data = json.load(fh)
        self.assertEqual(ed.preset("dj"), data["dj"])
        self.assertEqual(ed.preset("dj-lowlatency"), data["dj-lowlatency"])
        self.assertEqual(ed.preset("live"), data["live"])

    def test_values_match_design_fir_constants(self):
        """presets.json dj/live = the constants of rew-api design_fir.py (EA / EA0 command lines)."""
        o = c.oracle_module(tag="pristine")
        dj, live = c.reference_preset("dj"), c.reference_preset("dj-lowlatency")   # the original = the owner rig
        self.assertEqual(dj["fft"]["n"], o.N)
        np.testing.assert_array_equal(c_fl(dj), o.FL)
        self.assertEqual(dj["crossover"]["fcHz"], o.XO_FC)
        self.assertEqual((dj["subHighpass"]["fcHz"], dj["subHighpass"]["order"]), (o.HP_FC, o.HP_ORDER))
        self.assertEqual(dj["correction"]["bandsHz"]["main"], list(o.BAND["L"]))
        self.assertEqual(dj["correction"]["bandsHz"]["sub"], list(o.BAND["Sub"]))
        self.assertEqual(dj["level"]["bandsHz"]["main"], list(o.LEVEL_BAND["L"]))
        self.assertEqual(dj["level"]["bandsHz"]["sub"], list(o.LEVEL_BAND["Sub"]))
        self.assertEqual(dj["level"]["percentile"], o.LEVEL_PERCENTILE)
        pc = dj["phaseCorrection"]
        self.assertEqual((pc["rolloffTopHz"], pc["fitLoHz"], pc["slopeDbPerOct"], pc["floorDb"]),
                         (o.ROLLOFF_TOP, o.ROLLOFF_FIT_LO, o.ROLLOFF_SLOPE, o.ROLLOFF_FLOOR))
        fp = dj["fir"]
        self.assertEqual((fp["preS"], fp["postS"], fp["fadeInS"], fp["fadeOutS"]), (o.PRE, o.POST, o.FADE_IN, o.FADE_OUT))
        self.assertEqual((dj["phaseCorrection"]["enabled"], dj["subHighpass"]["phase"]), (o.USE_AP, "zero"))
        self.assertEqual(live["fir"]["preS"], 0.05)

    def test_unknown(self):
        with self.assertRaises(ValueError):
            ed.preset("nope")


def c_fl(p):
    return make_grid(p, 48000).fl


class Cal(unittest.TestCase):
    def test_parse_header_and_rows(self):
        more = "".join(f"{f}\t0.0\n" for f in (2000, 3000, 4000, 5000, 6000, 7000, 8000))
        txt = '"Sens Factor =-2.000dB, SERNO: 0000000"\n10.0\t-5.0\n20.0, -1.0\n* comment\n1000 0.5 12.0\n' + more
        cal = ed.parse_cal_text(txt)
        np.testing.assert_array_equal(cal["f"][:3], [10, 20, 1000])
        np.testing.assert_array_equal(cal["db"][:3], [-5, -1, 0.5])
        self.assertEqual(len(cal["f"]), 10)

    def test_e40_rejections(self):
        """engine-spec E-40, same codes as engine/cal.js: < 10 rows, or frequencies not strictly increasing."""
        with self.assertRaisesRegex(ValueError, "cal-too-few-points"):
            ed.parse_cal_text("".join(f"{f}\t0\n" for f in range(10, 100, 10)))          # 9 rows
        with self.assertRaisesRegex(ValueError, "cal-not-increasing"):
            ed.parse_cal_text("".join(f"{f}\t0\n" for f in [10, 20, 30, 30, 50, 60, 70, 80, 90, 100]))

    def test_hold_outside_and_log_interp(self):
        cal = {"f": np.array([100.0, 400.0]), "db": np.array([0.0, 2.0])}
        v = spectra.cal_db_on(np.array([1.0, 50.0, 200.0, 400.0, 20000.0]), cal)
        np.testing.assert_allclose(v, [0, 0, 1.0, 2.0, 2.0])

    def test_private_fixture(self):
        c.require(c.CAL)
        cal = c.cal()
        self.assertGreater(len(cal["f"]), 100)
        self.assertTrue(np.all(np.diff(cal["f"]) > 0))


class Blocks(unittest.TestCase):
    def setUp(self):
        self.grid = make_grid(c.neutral_preset("dj"), 48000)              # synthetic: neutral parameters (BUG-079)

    def test_cut_only_never_boosts(self):
        rng = np.random.default_rng(1)
        fl = self.grid.fl
        T = np.zeros_like(fl); M = rng.normal(0, 6, len(fl))
        lo = c.neutral_preset("dj")["correction"]["bandsHz"]["main"][0]   # 90 Hz
        C = correction.cut_only(T, M, fl, (lo, 12000), 9)
        self.assertLessEqual(C.max(), 0.0)
        below = fl < lo * 2 ** (-5 / 96)                              # beyond the boxcar's reach of the band edge
        np.testing.assert_array_equal(C[below], C[0])                 # held below the band

    def test_lr_sums_to_one(self):
        fc = float(c.neutral_preset("dj")["crossover"]["fcHz"])           # 120 Hz; LR4 is −6.02 dB at any fc
        hp, lp = crossover.lr_zero_phase(self.grid.f, fc, 4)
        np.testing.assert_allclose(hp + lp, 1.0, atol=1e-12)
        i = np.argmin(abs(self.grid.f - fc))
        self.assertAlmostEqual(20 * np.log10(hp[i]), -6.02, delta=0.05)

    def test_minphase_is_minimum_phase_with_same_magnitude(self):
        n = self.grid.n
        mag = 10 ** (self.grid.to_lin(np.where(self.grid.fl < 50, -6.0, 0.0)) / 20)
        H = correction.minphase(mag, n)
        np.testing.assert_allclose(abs(H), np.maximum(mag, 1e-9), rtol=1e-6)
        h = np.fft.irfft(H, n)
        self.assertLess(np.sum(h[n // 2:] ** 2) / np.sum(h ** 2), 1e-8)   # causal

    def test_shape(self):
        t = c.neutral_preset("dj")["target"]                           # the preset's target (not overlaid)
        s = target.shape(np.array([20.0, 40.0, 69.282, 120.0, 200.0, 400.0]), t)
        np.testing.assert_allclose(s, [5, 5, 2.5, 0, 0, -1], atol=1e-3)


class NpzImport(unittest.TestCase):
    def test_new_seat(self):
        ms = c.measurements("new")
        self.assertEqual([m["positionId"] for m in ms], ["MLP"] + [f"P{i}" for i in range(2, 8)])
        for m in ms:
            self.assertEqual(m["source"], "rew-import")
            self.assertEqual([(ch["out"], ch["role"], ch["kind"]) for ch in m["channels"]],
                             [(0, "L", "main"), (1, "R", "main"), (2, "Sub", "sub")])
            for ch in m["channels"]:
                self.assertEqual(ch["ir"].dtype, np.float32)
                self.assertTrue(-1.1 < ch["t0S"] < -0.9)

    def test_old_seat(self):
        self.assertEqual(len(c.measurements("old")), 8)

    def test_bytes_and_incomplete(self):
        import io
        buf = io.BytesIO()
        np.savez(buf, MLP_L=np.zeros(8), MLP_L_t0=np.array(-1.0), MLP_R=np.zeros(8), MLP_R_t0=np.array(-1.0),
                 MLP_Sub=np.zeros(8), MLP_Sub_t0=np.array(-1.0), P2_L=np.zeros(8), P2_L_t0=np.array(-1.0))
        ms = ed.import_npz(buf.getvalue())
        self.assertEqual([m["positionId"] for m in ms], ["MLP"])      # P2 incomplete → skipped

    def test_rejects_non_float32(self):
        with self.assertRaises(ValueError):
            ed.import_npz({"MLP_L": np.array([0.1]), "MLP_L_t0": np.array(-1.0), "MLP_R": np.zeros(1),
                           "MLP_R_t0": np.array(-1.0), "MLP_Sub": np.zeros(1), "MLP_Sub_t0": np.array(-1.0)})


class Validation(unittest.TestCase):
    def test_errors(self):
        c.require(c.NEW_NPZ, c.CAL)
        ms, cal = list(c.measurements("new")), c.cal()
        p = c.with_cal_params(c.reference_preset("dj")); p["measurementIds"] = ["nope"]
        with self.assertRaises(ValueError):
            ed.design(ms, p, cal)
        p = c.with_cal_params(c.reference_preset("dj")); p["weighting"]["bass"]["enabled"] = True   # no cluster positions
        r = ed.design(ms, p, cal)                                            # AE audit #33: a warning, not a refusal
        self.assertTrue(any(w.startswith("bass-weighting-skipped") for w in r["warnings"]))
        p = c.with_cal_params(c.reference_preset("dj")); p["phaseCorrection"]["modelSource"] = "override"
        with self.assertRaises(ValueError):
            ed.design(ms, p, cal)
        for path, val in ((("correction", "outsideBand"), "zero"), (("alignment", "positionWeights"), "weighted"),
                          (("phaseCorrection", "appliesTo"), "sub")):
            p = c.with_cal_params(c.reference_preset("dj")); p[path[0]][path[1]] = val
            with self.assertRaises(ValueError, msg=path):
                ed.design(ms, p, cal)

    def test_fir_length_limit(self):
        """design-spec F-93: fir.preS + fir.postS ≤ 2.0 s (engine preview tap limit); presets are within it."""
        c.require(c.NEW_NPZ, c.CAL)
        ms, cal = list(c.measurements("new")), c.cal()
        for name in ("dj", "dj-lowlatency", "live"):
            fp = ed.preset(name)["fir"]
            self.assertLessEqual(fp["preS"] + fp["postS"], 2.0, name)
        p = c.with_cal_params(c.reference_preset("dj")); p["fir"]["postS"] = 1.6     # 0.5 + 1.6 = 2.1 s
        with self.assertRaisesRegex(ValueError, "F-93"):
            ed.design(ms, p, cal)

    def test_calibration_rules(self):
        """D-016 / A21, AE audit #30, design-spec v1.40 §0a: no cal, a cal that isn't loaded, or one of another mic → an
        uncalibrated design with the note 'uncalibrated' naming the reason (never refused, allowUncalibrated ignored);
        already-calibrated input stays refused (a data inconsistency)."""
        c.require(c.NEW_NPZ, c.CAL)
        ms, cal = list(c.measurements("new")), c.cal()
        r = ed.design(ms, c.reference_preset("dj"), cal)                     # micCalId null in the preset
        self.assertTrue(any(w.startswith("uncalibrated: No mic calibration loaded") for w in r["warnings"]))
        p = c.reference_preset("dj"); p["allowUncalibrated"] = True
        r2 = ed.design(ms, p, cal)
        for a, b in zip(r["filters"], r2["filters"]):                        # the flag changes nothing any more
            np.testing.assert_array_equal(a["taps"], b["taps"])
        self.assertTrue(any(w.startswith("uncalibrated: No mic calibration loaded") for w in r["warnings"]))   # no tag
        r3 = ed.design(ms, c.with_cal_params(c.reference_preset("dj")), cal)
        self.assertFalse(any(w.startswith("uncalibrated") for w in r3["warnings"]))
        # design-spec v1.40 §0a: a cal that isn't loaded or belongs to another mic → uncalibrated, with the reason
        p = c.reference_preset("dj"); p["micCalId"] = "other"
        rm = ed.design(ms, p, cal)
        self.assertIsNone(rm["micCal"]); self.assertIs(rm["params"]["allowUncalibrated"], True)
        self.assertTrue(any(w.startswith(f"uncalibrated: cal-mismatch: {cal['id']}: No mic calibration applied: the loaded calibration {cal['id']} "
                                         "belongs to another mic") for w in rm["warnings"]), rm["warnings"])
        for a, b in zip(rm["filters"], r["filters"]):                       # = the design without a cal
            np.testing.assert_array_equal(a["taps"], b["taps"])
        p = c.reference_preset("dj"); p["micCalId"] = c.CAL_ID
        rn = ed.design(ms, p, None)
        self.assertIsNone(rn["micCal"])
        self.assertTrue(any(w.startswith(f"uncalibrated: cal-not-loaded: {c.CAL_ID}: No mic calibration applied: the calibration file {c.CAL_ID} "
                                         "isn't loaded") for w in rn["warnings"]), rn["warnings"])
        bad = [dict(m) for m in ms]; bad[0]["cal"] = {"applied": True}
        with self.assertRaisesRegex(ValueError, "already calibrated"):
            ed.design(bad, c.with_cal_params(c.reference_preset("dj")), cal)

    def test_cal_plus_3db_moves_curves_by_exactly_minus_3db(self):
        """A21 hook (Python side): constant +3.000 dB cal → measured curve exactly −3.000 dB (±0.001) vs no cal."""
        c.require(c.NEW_NPZ)
        ms = list(c.measurements("new"))[:2]
        p0 = c.with_cal_params(c.reference_preset("dj-lowlatency"), False)
        p3 = c.reference_preset("dj-lowlatency"); p3["micCalId"] = "plus3"
        cal3 = {"id": "plus3", "f": np.geomspace(10.0, 30000.0, 12), "db": np.full(12, 3.0)}
        a0 = ed.analyse(ms, p0, None)
        a3 = ed.analyse(ms, p3, cal3)
        for role in a0["M"]:
            d = a3["M"][role] - a0["M"][role]
            self.assertLess(float(np.max(abs(d + 3.0))), 1e-3, role)

    def test_cal_golden_python_side(self):
        """Python half of the A21 golden: cal_db_on on the design grid incl. held edges (JS compares against this)."""
        c.require(c.CAL)
        cal = c.cal()
        f = np.array([1.0, 5.0, cal["f"][0], 1000.0, cal["f"][-1], 23000.0, 24000.0])
        v = spectra.cal_db_on(f, cal)
        self.assertEqual(v[0], cal["db"][0]); self.assertEqual(v[1], cal["db"][0])        # held below
        self.assertEqual(v[-1], cal["db"][-1]); self.assertEqual(v[-2], cal["db"][-1])    # held above
        self.assertAlmostEqual(v[2], cal["db"][0], places=12)


if __name__ == "__main__":
    unittest.main()

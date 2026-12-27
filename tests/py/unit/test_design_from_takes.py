"""M4 (roadmap S2): the correction design from REAL einmessen takes — the QE's S2 rehearsal (node, sim) dumps its takes
and session topology to tests/reports/s2-takes.json (encodeGolden: {measurements, topology, micCal}); this test runs the
real design package on them (CPython = the same code as in Pyodide). Skipped while the dump doesn't exist.

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_from_takes.py -v
"""
import base64, copy, json, os, re, sys, unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import design_testlib as c  # noqa: E402
import einmessen_design as ed  # noqa: E402

DUMP = os.environ.get("EINMESSEN_S2_TAKES", os.path.join(c.REPO, "tests", "reports", "s2-takes.json"))
BAD = re.compile(r"\b(nan|none|inf)\b", re.IGNORECASE)


def _engine_version():
    """ENGINE_VERSION from src/engine/analysis.js (the dump's engineVersion must match, else it's stale)."""
    try:
        with open(os.path.join(c.REPO, "src", "engine", "analysis.js"), encoding="utf-8") as fh:
            m = re.search(r"ENGINE_VERSION = '([^']+)'", fh.read())
        return m.group(1) if m else None
    except OSError:
        return None


def decode(o):
    if isinstance(o, dict):
        if set(o) == {"$f32"}:
            return np.frombuffer(base64.b64decode(o["$f32"]), "<f4").copy()
        if set(o) == {"$f64"}:
            return np.frombuffer(base64.b64decode(o["$f64"]), "<f8").copy()
        return {k: decode(v) for k, v in o.items()}
    if isinstance(o, list):
        return [decode(v) for v in o]
    return o


def resolved(topology, preset):
    """What the UI resolver does: the variant's phases into the edges (architecture §11.2)."""
    t = copy.deepcopy(topology)
    p = ed.preset(preset)
    for e in t["edges"]:
        if e["kind"] == "crossover" and "phase" in p.get("crossover", {}):
            e["phase"] = p["crossover"]["phase"]
        elif e["kind"] == "protect-hp" and "phase" in p.get("subHighpass", {}):
            e["phase"] = p["subHighpass"]["phase"]
    return t


class FromTakes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not os.path.exists(DUMP):
            raise unittest.SkipTest(f"no S2 takes dump yet ({os.path.relpath(DUMP, c.REPO)}; QE S2 rehearsal)")
        with open(DUMP, encoding="utf-8") as fh:
            d = decode(json.load(fh))
        src = d.get("source") or {}
        eng = _engine_version()
        if src.get("engineVersion") and eng and src["engineVersion"] != eng:
            raise unittest.SkipTest(f"stale S2 dump: engine {src['engineVersion']} ≠ current {eng} (re-run the QE rehearsal)")
        cls.source = src
        cls.ms, cls.topo, cls.cal = d["measurements"], d["topology"], d.get("micCal")
        cls.params = d.get("params") or {}               # resolveParams() output per preset, if the rehearsal dumps it
        # the basic flow (owner, feature freeze 2026-12-25): the design runs on VERIFIED takes, without "use anyway".
        # Since the E-26b fix (2c29889) the rehearsal takes are verified; an unverified one is a regression (worker-engine)
        cls.ok = [m for m in cls.ms if m.get("status", "ok") == "ok"]

    def design(self, preset):
        if preset in self.params:                        # the SPA's own resolveParams() output: exactly its request
            p = copy.deepcopy(self.params[preset])
        else:
            p = ed.preset(preset)
            p["topology"] = resolved(self.topo, preset)
            if self.cal:
                p["micCalId"] = self.cal["id"]
            else:
                p["allowUncalibrated"] = True
        return ed.design(self.ms, p, self.cal, internal=True)

    def test_takes_are_verified(self):
        """The design inputs of the basic flow are verified takes (no "use anyway" needed); 'unverified' here means the
        E-26b slip check regressed (a worker-engine defect), not a design question."""
        bad = [(m["positionId"], (m.get("analysis") or {}).get("verification")) for m in self.ok
               if (m.get("analysis") or {}).get("verification") != "verified"]
        self.assertEqual(bad, [], "unverified design takes in the rehearsal dump (E-26b regression?)")

    def test_presets(self):
        for preset in ("dj", "dj-lowlatency", "live"):
            with self.subTest(preset=preset):
                r = self.design(preset)
                self.assertEqual(sorted(r["positions"]), sorted(m["positionId"] for m in self.ok))          # 1
                self.assertTrue(r["checks"]["cutOnlyPass"])                                                 # 2
                self.assertTrue(all(v <= 0 for v in r["checks"]["maxGainDbFloat32"].values()))
                self.assertGreaterEqual(r["checks"]["cutOnlyTrimDb"], -0.5)
                fp = ed.preset(preset)["fir"]
                sr = self.ms[0]["sampleRate"]
                routed = {rt["driver"] for rt in self.topo["routes"]}
                self.assertEqual({f["role"] for f in r["filters"]}, routed)                                 # 4
                for f in r["filters"]:
                    self.assertEqual(f["taps"].dtype, np.float32)
                    self.assertEqual(f["lengthSamples"], round((fp["preS"] + fp["postS"]) * sr))
                    self.assertEqual(f["sampleRate"], sr)
                    self.assertAlmostEqual(r["latencyMs"][f["role"]],                                       # 3
                                           (f["preDelaySamples"] + f["extraDelaySamples"]) / sr * 1e3)
                if preset == "live":
                    self.assertLessEqual(r["latencyMaxMs"], 10.0)
                inputs = {i["id"] for i in self.topo["inputs"]}
                for pos, cur in r["curves"]["predicted"].items():                                          # 5
                    self.assertEqual(set(cur), inputs, pos)
                # 5, bound agreed with the QE: |pred − target| median ≤ 1 dB, max ≤ 2 dB in 35–100 Hz and
                # 300 Hz–12.5 kHz; 100–300 Hz (crossover summation, weak sim sub) informational for now
                fl, dev = r["_internal"]["grid"].fl, np.asarray(r["curves"]["predictedMinusTarget"], dtype=float)
                for lo, hi in ((35, 100), (300, 12500)):
                    sel = (fl >= lo) & (fl <= hi)
                    self.assertLessEqual(float(np.median(np.abs(dev[sel]))), 1.0, (preset, lo, hi))
                    self.assertLessEqual(float(np.max(np.abs(dev[sel]))), 2.0, (preset, lo, hi))
                shared = [d for d in routed if sum(rt["driver"] == d for rt in self.topo["routes"]) > 1]
                for d in shared:                                                                           # 6
                    pr = [q for q in (r["alignment"] or {}).get("pairs", []) if q["driver"] == d]
                    self.assertTrue(pr, d)
                    self.assertEqual(sorted(pr[0]["inputs"]),
                                     sorted(rt["input"] for rt in self.topo["routes"] if rt["driver"] == d))
                for w in r["warnings"]:                                                                    # 7
                    self.assertIsNone(BAD.search(w), w)
                    self.assertFalse(w.startswith(("alignment-band-empty", "alignment-skipped", "cut-only-trim-excessive")), w)
                self.assertFalse(any(w.startswith(("design-uses-unverified-take", "unverified-takes-excluded"))
                                     for w in r["warnings"]), preset)
                n = len(r["positions"])                                                                    # 8
                codes = {w.split(":")[0] for w in r["warnings"]}
                self.assertEqual("few-positions" in codes, n < 3)
                self.assertEqual("positions-recommended" in codes, 3 <= n <= 4)


if __name__ == "__main__":
    unittest.main()

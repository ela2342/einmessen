"""A21 golden (Python side): the generator runs, is deterministic, and — once worker-engine has committed it — the golden
in src/contracts/golden/ still matches what spectra.py computes today (drift guard).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_cal_golden.py -v
"""
import json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
GEN = os.path.join(HERE, "make_cal_golden.py")
COMMITTED = os.path.join(REPO, "src", "contracts", "golden", "a21-cal-golden.json")


def generate():
    with tempfile.TemporaryDirectory() as d:
        out = os.path.join(d, "g.json")
        subprocess.run([sys.executable, "-I", GEN, out], check=True)
        with open(out, encoding="utf-8") as fh:
            return json.load(fh)


class CalGolden(unittest.TestCase):
    def test_generator_deterministic_and_plus3(self):
        a, b = generate(), generate()
        self.assertEqual(a, b)
        d = a["design"]
        for x, y in zip(d["calDb"]["plus3"], d["rawDb"]):
            self.assertAlmostEqual(x - y, -3.0, delta=1e-9)
        self.assertEqual(a["interpolation"]["calDb"]["plus3"], [3.0] * len(a["interpolation"]["freqsHz"]))

    def test_committed_golden_matches(self):
        if not os.path.exists(COMMITTED):
            raise unittest.SkipTest(f"not yet committed by worker-engine: {os.path.relpath(COMMITTED, REPO)}")
        with open(COMMITTED, encoding="utf-8") as fh:
            g = json.load(fh)
        now = generate()
        for key in ("interpolation", "measurement", "design"):
            self.assertEqual(json.dumps(g[key], sort_keys=True), json.dumps(now[key], sort_keys=True), key)


if __name__ == "__main__":
    unittest.main()

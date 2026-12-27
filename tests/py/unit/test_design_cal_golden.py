"""A21 golden (Python side): the generator runs, is deterministic, and — once worker-engine has committed it — the golden
in src/contracts/golden/ still matches what spectra.py computes today (drift guard).

    nix develop ~/hacks/rew-api --command python3 -I tests/py/unit/test_design_cal_golden.py -v
"""
import json, math, os, subprocess, sys, tempfile, unittest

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
            diff = _mismatch(g[key], now[key], key)
            self.assertIsNone(diff, diff)


def _mismatch(a, b, path, rel=1e-12, abs_=1e-12):
    """None if a and b match: floats within rel/abs 1e-12 (the platform's libm/BLAS differs in the last ULP, BUG-145:
    macOS arm vs the ubuntu x86_64 CI runner with the same numpy/scipy), everything else exactly, same structure.
    Else the path and the two values of the first mismatch. Still catches any real drift."""
    if isinstance(a, bool) or isinstance(b, bool) or not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        if isinstance(a, dict) and isinstance(b, dict):
            if sorted(a) != sorted(b):
                return f"{path}: keys {sorted(a)} vs {sorted(b)}"
            for k in sorted(a):
                d = _mismatch(a[k], b[k], f"{path}.{k}", rel, abs_)
                if d:
                    return d
            return None
        if isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                return f"{path}: length {len(a)} vs {len(b)}"
            for i, (x, y) in enumerate(zip(a, b)):
                d = _mismatch(x, y, f"{path}[{i}]", rel, abs_)
                if d:
                    return d
            return None
        return None if a == b and type(a) is type(b) else f"{path}: {a!r} vs {b!r}"
    return None if math.isclose(a, b, rel_tol=rel, abs_tol=abs_) else f"{path}: {a!r} vs {b!r}"



class Mismatch(unittest.TestCase):
    """the tolerant drift guard: last-ULP differences pass, real drift and structure changes don't (BUG-145)."""

    def test_tolerance(self):
        self.assertIsNone(_mismatch({"x": [0.774999999999999911, 1e-20]}, {"x": [0.7749999999999999, 1.7e-20]}, "k"))
        self.assertIsNone(_mismatch({"a": 1, "s": "t", "b": True}, {"a": 1, "s": "t", "b": True}, "k"))
        self.assertIn("k.x[0]", _mismatch({"x": [0.775]}, {"x": [0.7751]}, "k"))
        self.assertIn("keys", _mismatch({"x": 1}, {"y": 1}, "k"))
        self.assertIn("length", _mismatch([1.0], [1.0, 2.0], "k"))
        self.assertIsNotNone(_mismatch({"s": "a"}, {"s": "b"}, "k"))
        self.assertIsNotNone(_mismatch(True, 1, "k"))


if __name__ == "__main__":
    unittest.main()

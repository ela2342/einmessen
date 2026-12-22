"""Self-tests of the Python test harness and the generated fixtures."""
import json, os, unittest
import numpy as np
import helpers


class TestEnvironment(unittest.TestCase):
    def test_numpy_scipy_available(self):
        import scipy
        print(f"numpy {np.__version__}, scipy {scipy.__version__}")


class TestRewFixtures(unittest.TestCase):
    def check_set(self, which, positions):
        irs = helpers.load_rew_set(which)
        m = helpers.read_json(helpers.rew_path(which, "manifest.json"))
        self.assertEqual(m["sr"], 48000)
        self.assertEqual(len(m["items"]), 3 * positions)
        src = np.load(m["source"])
        for it in m["items"]:
            key = f"{it['position']}_{it['channel']}"
            # float32 file must reproduce the float64 source exactly (REW delivers float32)
            np.testing.assert_array_equal(irs[f"{it['position']} {it['channel']}"], src[key])
            self.assertEqual(float(irs[f"{it['position']} {it['channel']} t0"]), float(src[key + "_t0"]))

    def test_new_seat(self):
        self.check_set("new", 7)

    def test_old_seat(self):
        self.check_set("old", 8)

    def test_golden_present(self):
        for var in ("EA", "EA0"):
            g = np.load(helpers.require_rew(f"golden_{var}.npz"))
            for k in ("fir_L", "fir_R", "fir_Sub", "H_L", "H_R", "H_Sub", "L0", "delay", "pol"):
                self.assertIn(k, g.files, f"golden_{var}.npz lacks {k}")
            self.assertFalse(any(np.isnan(g[k]).any() for k in g.files if g[k].dtype.kind in "fc"))

    def test_cal_present(self):
        p = helpers.require_private("7161942.txt")
        self.assertGreater(os.path.getsize(p), 1000)


if __name__ == "__main__":
    unittest.main()

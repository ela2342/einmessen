"""Regenerates tests/reports/us004-offline-comparison.md (US-004 AC 2) on every py run and fails if any row fails."""
import importlib.util, os, unittest
import helpers


class Us004Report(unittest.TestCase):
    def test_report_all_rows_pass(self):
        helpers.require_rew("golden_EA.npz"); helpers.require_rew("ref", "FIR_EA_Tops.wav")
        spec = importlib.util.spec_from_file_location("us004_report", os.path.join(helpers.TESTS, "tools", "us004_report.py"))
        mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        self.assertEqual(mod.main(), 0, f"failed rows: {mod.fails}")
        self.assertTrue(os.path.exists(mod.OUT))


if __name__ == "__main__":
    unittest.main()

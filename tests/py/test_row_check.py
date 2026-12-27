"""BUG-143 (AD): the rehearsal's per-row name check (tests/e2e/ui_gate.py row_name_issues) expects a row only for the
outputs the take plays; a played output whose row is missing or shows another name still fails."""
import importlib.util, os, unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
spec = importlib.util.spec_from_file_location("ui_gate", os.path.join(ROOT, "tests", "e2e", "ui_gate.py"))
G = importlib.util.module_from_spec(spec); spec.loader.exec_module(G)

NAMES = {"0": "Left", "1": "Right", "2": "Sub"}      # fixture names, keys as the page returns them (strings)


class RowCheckTest(unittest.TestCase):
    def test_all_outputs_played_and_named(self):
        exp, wrong = G.row_name_issues(NAMES, [0, 1, 2], {0: "Left", 1: "Right", 2: "Sub"})
        self.assertEqual(exp, {0: "Left", 1: "Right", 2: "Sub"}); self.assertEqual(wrong, {})

    def test_subset_take_passes(self):
        exp, wrong = G.row_name_issues(NAMES, [0, 2], {0: "Left", 1: "", 2: "Sub"})
        self.assertEqual(exp, {0: "Left", 2: "Sub"}); self.assertEqual(wrong, {})

    def test_missing_row_for_a_played_output_fails(self):
        _, wrong = G.row_name_issues(NAMES, [0, 2], {0: "Left", 1: "", 2: ""})
        self.assertEqual(wrong, {2: "(no row)"})

    def test_swapped_names_fail(self):
        _, wrong = G.row_name_issues(NAMES, [0, 1, 2], {0: "Right", 1: "Left", 2: "Sub"})
        self.assertEqual(wrong, {0: "Right", 1: "Left"})

    def test_unknown_played_expects_every_output(self):
        exp, wrong = G.row_name_issues(NAMES, None, {0: "Left", 1: "Right", 2: ""})
        self.assertEqual(sorted(exp), [0, 1, 2]); self.assertEqual(wrong, {2: "(no row)"})


if __name__ == "__main__":
    unittest.main()

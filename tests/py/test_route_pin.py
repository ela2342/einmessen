"""D-068 route pin (tests/live/route_pin.py): exact-match GO/NO-GO, fixtures only (never the owner's device names)."""
import importlib.util, json, os, subprocess, sys, tempfile, unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TOOL = os.path.join(ROOT, "tests", "live", "route_pin.py")
spec = importlib.util.spec_from_file_location("route_pin", TOOL); rp = importlib.util.module_from_spec(spec); spec.loader.exec_module(rp)


class RoutePinTest(unittest.TestCase):
    def run_tool(self, approved, route_line):
        with tempfile.TemporaryDirectory() as d:
            env = {**os.environ}
            if approved is not None:
                p = os.path.join(d, "approved.json")
                with open(p, "w") as f:
                    f.write(approved if isinstance(approved, str) else json.dumps(approved))
                env["EINMESSEN_APPROVED_ROUTE"] = p
            else:
                env["EINMESSEN_APPROVED_ROUTE"] = os.path.join(d, "missing.json")
            r = subprocess.run([sys.executable, "-I", TOOL, route_line], env=env, capture_output=True, text=True, timeout=20)
            return r.returncode, r.stdout

    A = {"outputLabel": "Example Virtual 16ch", "maxOutChannels": 16}
    OK = 'ROUTE {"status": "open", "deviceId": "d1", "label": "Example Virtual 16ch", "maxOutChannels": 16}'

    def test_selftest(self):
        rp.selftest()

    def test_exact_match_is_go(self):
        rc, out = self.run_tool(self.A, self.OK)
        self.assertEqual(rc, 0, out); self.assertIn("GO", out)

    def test_other_device_is_nogo(self):
        rc, out = self.run_tool(self.A, self.OK.replace("Example Virtual 16ch", "Example Interface"))
        self.assertEqual(rc, 1, out); self.assertIn("NO-GO", out)

    def test_missing_or_broken_approved_route_is_nogo(self):
        for approved in (None, "{not json", {"maxOutChannels": 16}, {"outputLabel": "x"}):
            rc, out = self.run_tool(approved, self.OK)
            self.assertEqual(rc, 1, (approved, out)); self.assertIn("NO-GO", out)

    def test_unreadable_route_line_is_nogo(self):
        rc, out = self.run_tool(self.A, "ROUTE nope")
        self.assertEqual(rc, 1, out)


if __name__ == "__main__":
    unittest.main()

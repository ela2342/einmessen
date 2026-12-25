"""tests/slot.sh (the 2-slot machine-wide test semaphore): self-test on private slot files and a private tiers lock, so it
never touches the real /tmp/einmessen-test-slot.* or /tmp/einmessen-tiers.lock."""
import os, shutil, signal, subprocess, tempfile, time, unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SLOT = os.path.join(ROOT, "tests", "slot.sh")


class SlotTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(prefix="qe-slot-")
        self.env = {**os.environ, "EINMESSEN_AGENT": "slot-selftest", "EINMESSEN_SLOT_PREFIX": os.path.join(self.d, "slot"),
                    "EINMESSEN_TIERS_LOCK": os.path.join(self.d, "tiers.lock")}
        self.procs = []

    def tearDown(self):
        for p in self.procs:
            if p.poll() is None:
                p.kill()
            p.wait()
        shutil.rmtree(self.d, ignore_errors=True)

    def start(self, *args):
        # no pipes: nothing reads them, and unclosed pipes are unraisable ResourceWarnings (the py tier fails on those)
        p = subprocess.Popen([SLOT, *args], env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.procs.append(p); return p

    def run_(self, *args, timeout=30):
        return subprocess.run([SLOT, *args], env=self.env, capture_output=True, text=True, timeout=timeout)

    def status(self):
        return self.run_("--status").stdout

    def wait_held(self, n, timeout=10):
        t = time.time()
        while time.time() - t < timeout:
            if self.status().count("slot-selftest pid") >= n:
                return
            time.sleep(0.1)
        self.fail(f"{n} slots not held: {self.status()}")

    def test_six_slots_seventh_waits(self):
        for _ in range(6):
            self.start("sleep", "3")
        self.wait_held(6)
        t = time.time(); r = self.run_("true")
        self.assertEqual(r.returncode, 0)
        self.assertGreater(time.time() - t, 1.0, "the seventh command must wait for a free slot")

    def test_exit_code_passes_through(self):
        self.assertEqual(self.run_("sh", "-c", "exit 3").returncode, 3)

    def test_heavy_takes_three_slots_and_the_tiers_lock_then_releases(self):
        p = self.start("--heavy", "sleep", "3"); self.wait_held(3)
        time.sleep(0.5)
        self.assertEqual(self.status().count("slot-selftest pid"), 3, "heavy holds exactly 3 slots")
        self.assertIn("tiers.lock: slot-selftest", self.status())
        for _ in range(3):
            self.start("sleep", "2")
        self.wait_held(6)                                   # three singles run beside a heavy run
        t = time.time(); self.assertEqual(self.run_("true").returncode, 0)
        self.assertGreater(time.time() - t, 0.5, "a fourth single waits while heavy + 3 singles hold all 6")
        p.wait(10)
        self.assertFalse(os.path.exists(self.env["EINMESSEN_TIERS_LOCK"]), "the tiers lock is removed afterwards")

    def test_quiet_drains_then_takes_all_slots(self):
        s1 = self.start("sleep", "3"); self.wait_held(1)
        q = self.start("--quiet", "sleep", "2")
        t = time.time()
        while "draining for" not in self.status() and time.time() - t < 5:
            time.sleep(0.1)
        self.assertIn("draining for", self.status(), "quiet marks the drain while it waits")
        late = self.start("true")                           # a new single must NOT start during the drain
        time.sleep(1.0)
        self.assertIsNone(late.poll(), "a new single waits while a quiet run drains the machine")
        s1.wait(10)
        self.wait_held(6)                                   # quiet now holds every slot
        self.assertIn("tiers.lock: slot-selftest", self.status())
        q.wait(10)
        late.wait(15)
        self.assertEqual(late.returncode, 0, "the waiting single runs after the quiet run")
        self.assertFalse(os.path.exists(self.env["EINMESSEN_TIERS_LOCK"]))
        self.assertNotIn("draining for", self.status())

    def test_heavy_waiting_for_tiers_lock_holds_no_slot(self):
        os.mkdir(self.env["EINMESSEN_TIERS_LOCK"])
        with open(os.path.join(self.env["EINMESSEN_TIERS_LOCK"], "owner"), "w") as f:
            f.write("someone-else\n")
        p = self.start("--heavy", "true"); time.sleep(1.5)
        self.assertEqual(self.status().count("slot-selftest pid"), 0, "a heavy waiter must not sit on the slots")
        self.assertEqual(self.run_("true", timeout=10).returncode, 0, "single runs proceed meanwhile")
        p.send_signal(signal.SIGTERM); p.wait(10)
        self.assertTrue(os.path.isdir(self.env["EINMESSEN_TIERS_LOCK"]), "someone else's tiers lock is left alone")

    def test_killed_holder_frees_its_slot(self):
        p = self.start("sleep", "30.4711"); self.wait_held(1)   # a unique argument, so only our orphan is cleaned up
        p.kill(); p.wait()
        t = time.time()
        while "slot-selftest pid" in self.status() and time.time() - t < 5:
            time.sleep(0.1)
        self.assertNotIn("slot-selftest pid", self.status())
        subprocess.run(["pkill", "-f", "^sleep 30.4711$"], check=False)   # the orphaned child of the killed wrapper


if __name__ == "__main__":
    unittest.main()

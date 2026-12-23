"""Offline tests of tests/live/chain_snapshot.py (D-020 whitelist, diff logic). Never connects to REAPER."""
import importlib.util, os, socket, unittest
import helpers

spec = importlib.util.spec_from_file_location("chain_snapshot", os.path.join(helpers.TESTS, "live", "chain_snapshot.py"))
cs = importlib.util.module_from_spec(spec); spec.loader.exec_module(cs)


class _NoNetwork:
    """Hard guard: these tests must never reach the real reapy server (127.0.0.1:2306). Any socket use fails the test."""
    def __getattr__(self, name):
        raise AssertionError(f"chain_snapshot test tried to use socket.{name}: no REAPER access from tests")


cs.socket = _NoNetwork()
cs.REFERENCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "__no_reference__.json")   # never the real one


class Whitelist(unittest.TestCase):
    def test_selftest(self):
        self.assertEqual(cs.selftest(), 0)

    def test_refuses_before_sending(self):
        r = cs.ReadOnlyReaper.__new__(cs.ReadOnlyReaper)       # no connection
        class Boom:
            def sendall(self, *_): raise AssertionError("bytes were sent for a refused name")
        r.sock = Boom()
        for n in ("SetMediaTrackInfo_Value", "GetSetMediaTrackInfo_String", "Main_OnCommand"):
            with self.assertRaises(cs.NotReadOnly):
                r.call(n, 0)

    def test_remote_host_refused(self):
        with self.assertRaises(cs.NotReadOnly):
            cs.ReadOnlyReaper(host="10.0.0.1")


class Diff(unittest.TestCase):
    def test_any_change_is_reported_timestamps_ignored(self):
        ref = {"takenAt": "a", "tracks": [{"D_VOL": 0.1, "fx": [{"enabled": False}]}]}
        self.assertEqual(cs.diff(ref, {**ref, "takenAt": "b"}), [])
        cur = {"takenAt": "b", "tracks": [{"D_VOL": 0.1, "fx": [{"enabled": True}]}]}
        self.assertEqual(cs.diff(ref, cur), [("tracks[0].fx[0].enabled", False, True)])
        self.assertEqual(len(cs.diff(ref, {"tracks": []})), 1)     # track count change


if __name__ == "__main__":
    unittest.main()


class FakeReaper:
    """Canned read-only REAPER: one track, one FX, one monitoring FX. Enforces the whitelist like the real client."""
    def __init__(self, chunk="<TRACK\nNAME x\n<VST FILELDR 1\n>\n>", ok=True, play=0, vol=0.5):
        self.chunk, self.ok, self.play, self.vol, self.calls = chunk, ok, play, vol, []

    def call(self, name, *args):
        cs.check_name(name); self.calls.append((name, args))
        if name == "GetTrackStateChunk": return [self.ok, args[0], self.chunk, args[2], args[3]]
        if name == "GetTrackName": return [True, args[0], "Tops", 512]
        if name == "GetMediaTrackInfo_Value": return self.vol if args[1] == "D_VOL" else 0.0
        if name == "GetPlayState": return self.play
        if name == "GetAudioDeviceInfo": return [True, args[0], "dev", 512]
        if name in ("CountTracks", "TrackFX_GetCount", "TrackFX_GetRecCount"): return 1
        if name in ("GetTrackNumSends", "TrackFX_GetNumParams"): return 1 if name == "TrackFX_GetNumParams" else 0
        if name in ("GetTrack", "GetMasterTrack"): return "(MediaTrack*)0x1"
        if name == "TrackFX_GetFXName": return [True, args[0], args[1], f"fx{args[1]}", 512]
        if name in ("TrackFX_GetParamName", "TrackFX_GetFormattedParamValue"): return [True, args[0], args[1], args[2], "p", 256]
        if name in ("TrackFX_GetEnabled", "TrackFX_GetOffline"): return False
        if name == "TrackFX_GetParamNormalized": return 0.25
        if name == "GetAppVersion": return "7.x"
        raise AssertionError(f"unexpected call {name}")

    def close(self): pass


class Snapshot(unittest.TestCase):
    def run_main(self, fake, *argv, approved="match"):
        """approved: 'match' = the owner constant equals the reference file's sha; None = constant unset; a str = that sha.
        GO_FILE/LOCK_FILE are redirected into the temp dir: a test never writes the real tests/live/out/."""
        import sys, tempfile
        d = tempfile.mkdtemp()
        old = (cs.REFERENCE, cs.ReadOnlyReaper, sys.argv, cs.GO_FILE, cs.LOCK_FILE, cs.approved_reference_sha)
        cs.REFERENCE = os.path.join(d, "ref.json"); cs.ReadOnlyReaper = lambda: fake
        cs.GO_FILE = os.path.join(d, "out", "chain-go.json"); cs.LOCK_FILE = os.path.join(d, "out", ".lock")
        def _approved():
            if approved == "match":
                with open(cs.REFERENCE, "rb") as fh:
                    return cs._sha(fh.read())
            return approved
        cs.approved_reference_sha = _approved
        self.go_file = cs.GO_FILE
        try:
            codes = []
            for a in argv:
                if callable(a):            # a step that changes the fake REAPER between runs
                    a(fake); continue
                sys.argv = ["chain_snapshot.py", *a.split()]; codes.append(cs.main())
            return codes, cs.REFERENCE
        finally:
            cs.REFERENCE, cs.ReadOnlyReaper, sys.argv, cs.GO_FILE, cs.LOCK_FILE, cs.approved_reference_sha = old

    def test_monitoring_fx_and_device_are_read(self):
        s = cs.snapshot(FakeReaper())
        self.assertEqual(s["master"]["monitorFx"][0]["name"], f"fx{cs.MONITOR_FX}")
        self.assertIn("IDENT_OUT", s["audioDevice"]); self.assertIn("I_RECMON", s["tracks"][0])

    def test_empty_or_failed_chunk_is_unreadable(self):
        for fake in (FakeReaper(chunk=""), FakeReaper(ok=False), FakeReaper(chunk="<TRACK\nNAME x")):
            with self.assertRaises(cs.Unreadable):
                cs.snapshot(fake)
            codes, _ = self.run_main(fake, "--reference")
            self.assertEqual(codes, [2])

    def test_reference_check_cycle(self):
        # matches the reference + the owner constant matches → GO and an attestation per check (fresh nonce each time)
        import json
        seen = []
        def grab(_): seen.append(helpers.read_json(self.go_file))
        codes, _ = self.run_main(FakeReaper(), "--reference", "--check", grab, "--check", grab)
        self.assertEqual(codes, [0, 0, 0])
        for att in seen:
            self.assertEqual((att["source"], att["verdict"], att["mode"]), ("chain-check", "GO", "full"))
            self.assertEqual(len(att["nonce"]), 32); self.assertEqual(len(att["snapshotSha"]), 64)
        self.assertNotEqual(seen[0]["nonce"], seen[1]["nonce"], "single use: a new nonce per check")

    def test_check_matches_but_constant_unset_or_wrong_writes_no_attestation(self):
        for approved in (None, "0" * 64):
            codes, _ = self.run_main(FakeReaper(), "--reference", "--check", approved=approved)
            self.assertEqual(codes, [0, 1], f"approved={approved}: the chain matches, but there is no attestation")
            self.assertFalse(os.path.exists(self.go_file), f"approved={approved}: no GO file")

    def test_light_check_writes_light_attestation_and_reads_no_chunk_or_params(self):
        import json
        fake = FakeReaper()
        codes, _ = self.run_main(fake, "--reference", lambda f: f.calls.clear(), "--check --light")
        self.assertEqual(codes, [0, 0])
        self.assertEqual(helpers.read_json(self.go_file)["mode"], "light")
        names = {n for n, _ in fake.calls}
        for heavy in ("GetTrackStateChunk", "TrackFX_GetNumParams", "TrackFX_GetParamName", "TrackFX_GetParamNormalized",
                      "TrackFX_GetFormattedParamValue", "TrackFX_GetFXName"):
            self.assertNotIn(heavy, names, f"light check must not call {heavy} (AD §46 CW-1/CW-6)")

    def test_nogo_removes_an_existing_attestation(self):
        def louder(fk): fk.vol = 0.6
        def exists(_): self.assertTrue(os.path.exists(self.go_file))
        codes, _ = self.run_main(FakeReaper(), "--reference", "--check", exists, louder, "--check")
        self.assertEqual(codes, [0, 0, 1])
        self.assertFalse(os.path.exists(self.go_file), "a NO-GO deletes the previous attestation")

    def test_reference_metadata_and_louder_is_nogo(self):
        import json
        seen = {}
        def louder(fk): fk.vol = 0.6
        def keep(_): seen["ref"] = helpers.read_json(cs.REFERENCE)
        codes, _ = self.run_main(FakeReaper(), "--reference", keep, louder, "--check")
        self.assertEqual(codes, [0, 1])       # fader up → NO-GO
        self.assertIs(seen["ref"]["approvedByOwner"], False)
        self.assertEqual(seen["ref"]["takenBy"], "quality-engineer")

    def test_not_stopped_is_nogo(self):
        codes, _ = self.run_main(FakeReaper(play=1), "--reference")
        self.assertEqual(codes, [1])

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
REAL_REFERENCE = cs.REFERENCE   # the real tests/live/reference/chain_reference.json: only READ by the WS-1/WS-2 tests below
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
    """Canned read-only REAPER: three tracks with record inputs BlackHole 1/2/3, each with one HW out to USBStreamer 1/2/3
    (diagonal routing, SAFE-2), one FX each, one monitoring FX on the master. Enforces the whitelist like the real client."""
    IN = [f"ADAT INPUT {k} (USBStreamer )" for k in range(1, 9)] + [f"Input {k} (BlackHole 16ch)" for k in range(1, 17)]
    OUT = [f"ADAT OUTPUT {k} (USBStreamer )" for k in range(1, 9)] + [f"Output {k} (BlackHole 16ch)" for k in range(1, 17)]

    def __init__(self, chunk="<TRACK\nNAME x\n<VST FILELDR 1\n>\n>", ok=True, play=0, vol=0.5):
        self.chunk, self.ok, self.play, self.vol, self.calls = chunk, ok, play, vol, []

    @staticmethod
    def _idx(tr):
        return None if tr == "(MediaTrack*)0xm" else int(tr.rsplit("x", 1)[1])

    def call(self, name, *args):
        cs.check_name(name); self.calls.append((name, args))
        if name == "GetTrackStateChunk": return [self.ok, args[0], self.chunk, args[2], args[3]]
        if name == "GetTrackName": return [True, args[0], "Tops", 512]
        if name == "GetMediaTrackInfo_Value":
            i = self._idx(args[0])
            if args[1] == "D_VOL": return self.vol
            if args[1] == "I_RECINPUT": return -1.0 if i is None else float(8 + i)      # BlackHole channel i+1 (REAPER input 8+i)
            if args[1] == "I_NCHAN": return 1.0
            if args[1] in ("D_DUALPANL", "D_DUALPANR"): return -1.0 if args[1] == "D_DUALPANL" else 1.0   # REAPER's neutral
            return 0.0
        if name == "GetTrackSendInfo_Value":
            return {"D_VOL": 1.0, "I_DSTCHAN": float(1024 | self._idx(args[0]))}.get(args[3], 0.0)   # mono HW out → USBStreamer i+1
        if name == "GetPlayState": return self.play
        if name == "GetAudioDeviceInfo": return [True, args[0], "dev", 512]
        if name == "CountTracks": return 3
        if name in ("TrackFX_GetCount", "TrackFX_GetRecCount"): return 1
        if name == "TrackFX_GetNumParams": return 1
        if name == "GetTrackNumSends": return 1 if args[1] == 1 and self._idx(args[0]) is not None else 0
        if name == "GetTrack": return f"(MediaTrack*)0x{args[1]}"
        if name == "GetMasterTrack": return "(MediaTrack*)0xm"
        if name == "GetNumAudioInputs": return len(self.IN)
        if name == "GetNumAudioOutputs": return len(self.OUT)
        if name == "GetInputChannelName": return self.IN[args[0]]
        if name == "GetOutputChannelName": return self.OUT[args[0]]
        if name == "TrackFX_GetFXName": return [True, args[0], args[1], f"fx{args[1]}", 512]
        if name in ("TrackFX_GetParamName", "TrackFX_GetFormattedParamValue"): return [True, args[0], args[1], args[2], "p", 256]
        if name in ("TrackFX_GetEnabled", "TrackFX_GetOffline"): return False
        if name == "TrackFX_GetParamNormalized": return 0.25
        if name == "GetAppVersion": return "7.x"
        raise AssertionError(f"unexpected call {name}")

    def close(self): pass


class _Switch:
    """A fake whose target can be swapped between runs (reference with one REAPER state, check with another)."""
    def __init__(self, holder): self.h = holder
    def call(self, name, *args): return self.h["f"].call(name, *args)
    def close(self): pass


class Snapshot(unittest.TestCase):
    def assertNoGo(self, code, msg=""):
        """No attestation: either no file, or (AD §57) a NO-GO reason file with exactly this code and nothing GO-shaped."""
        if not os.path.exists(self.go_file):
            return
        f = helpers.read_json(self.go_file)
        self.assertEqual((f.get("verdict"), f.get("reasons")), ("NO-GO", [code]), msg)
        self.assertEqual(set(f), {"source", "verdict", "reasons", "takenAt"}, msg)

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

    def test_go_carries_the_reference_chain_gain_as_cross_check(self):
        seen = []
        codes, _ = self.run_main(FakeReaper(), "--reference", "--check", lambda _: seen.append(helpers.read_json(self.go_file)))
        self.assertEqual(codes, [0, 0])
        g = seen[0]["chainGainDbByOut"]
        k = cs.chain_gain.a_dac_db() + cs.chain_gain.a_amp_db()
        self.assertEqual(set(g), {"0", "1", "2"})
        for v in g.values():
            self.assertAlmostEqual(v, round(k + 20 * __import__("math").log10(0.5), 2), places=2)

    def test_op1_light_watch_never_blanks_the_file(self):
        # live 2026-12-24 OP-1: the watch's light checks deleted the file at their START (absent ≈ 9.8 s of every 10 s), so the
        # ladder's chain-wait poll rarely saw a GO and a harness full GO vanished at the next cycle's start
        removed = []
        real_remove = os.remove
        def spy(p):
            removed.append(p); return real_remove(p)
        os.remove = spy
        try:
            codes, _ = self.run_main(FakeReaper(), "--reference", "--check", lambda _: removed.clear(), "--check --light")
        finally:
            os.remove = real_remove
        self.assertEqual(codes, [0, 0, 0])
        self.assertNotIn(self.go_file, removed, "the light check did not delete the GO file")
        self.assertEqual(helpers.read_json(self.go_file)["mode"], "light", "it overwrote at its end")
        # a FULL check still clears first (a stale GO never survives a full check)
        removed.clear(); os.remove = spy
        try:
            codes, _ = self.run_main(FakeReaper(), "--reference", "--check", lambda _: removed.clear(), "--check")
        finally:
            os.remove = real_remove
        self.assertIn(self.go_file, removed)

    def test_op1_light_nogo_still_overwrites_a_full_go(self):
        class Moved(FakeReaper):
            moved = False
            def call(self, name, *args):
                if self.moved and name == "GetMediaTrackInfo_Value" and args[1] == "D_VOL": cs.check_name(name); return 0.9
                return super().call(name, *args)
        def move(f): f.moved = True
        codes, _ = self.run_main(Moved(), "--reference", "--check", move, "--check --light")
        self.assertEqual(codes, [0, 0, 1])
        self.assertNoGo("chain-differs-from-reference", "a light NO-GO replaces even a fresh full GO")

    # ---- AD §75 P1–P5: the light check over LIGHT_K parallel read-only connections
    def test_p2_parallel_light_snapshot_equals_the_sequential_one(self):
        seq = cs.light_snapshot(FakeReaper())
        fake = FakeReaper()
        par = cs.light_snapshot_parallel(fake, factory=lambda: fake, k=4)
        strip = lambda x: {kk: v for kk, v in x.items() if kk != "takenAt"}
        self.assertEqual(strip(par), strip(seq), "identical structure and values")
        self.assertEqual(cs.diff(seq, par), [], "and no difference by the diff itself")
        # same calls (AD evidence): the parallel path issues exactly the sequential call multiset
        a, b = FakeReaper(), FakeReaper()
        cs.light_snapshot(a); cs.light_snapshot_parallel(b, factory=lambda: b, k=4)
        import collections
        self.assertEqual(collections.Counter(n for n, _ in a.calls), collections.Counter(n for n, _ in b.calls), "same call counts per function")

    def test_p1_p3_a_failing_or_hanging_connection_is_no_go_within_the_deadline(self):
        import time
        class Failing(FakeReaper):
            def call(self, name, *args):
                if name == "GetTrackSendInfo_Value": raise ConnectionError("gone")
                return super().call(name, *args)
        class Hanging(FakeReaper):
            def call(self, name, *args):
                if name == "TrackFX_GetEnabled": time.sleep(2.5)
                return super().call(name, *args)
        for name, cls in (("failing", Failing), ("hanging", Hanging)):
            good = FakeReaper()
            def ref_then(fake):     # take the reference with a working fake, then check with the bad one
                return fake
            old = (cs.LIGHT_DEADLINE_S,)
            cs.LIGHT_DEADLINE_S = 1.0
            try:
                holder = {"f": good}
                bad = cls()
                t0 = time.monotonic()
                codes, _ = self.run_main(_Switch(holder), "--reference", lambda _: holder.__setitem__("f", bad), "--check --light")
                took = time.monotonic() - t0
            finally:
                (cs.LIGHT_DEADLINE_S,) = old
            self.assertEqual(codes[-1], 2, f"{name}: can't read → exit 2")
            self.assertNoGo("chain-unreadable", name)
            if name == "hanging":
                self.assertLess(took, 2.4 + 1.0, f"hanging: NO-GO within the deadline, not after the hang ({took:.1f} s)")

    def test_p5_a_playing_reaper_gets_no_parallel_reads(self):
        fake = FakeReaper(play=1)
        s = cs.light_snapshot_parallel(fake, factory=lambda: self.fail("no extra connection while playing"), k=4)
        self.assertEqual(s["playState"], 1)
        self.assertEqual([n for n, _ in fake.calls], ["GetPlayState"], "only the play state was read")
        class Playing(FakeReaper):
            def __init__(self): super().__init__(play=1)
        holder = {"f": FakeReaper()}
        codes, _ = self.run_main(_Switch(holder), "--reference", lambda _: holder.__setitem__("f", Playing()), "--check --light")
        self.assertEqual(codes[-1], 1); self.assertNoGo("chain-not-stopped")

    def test_ad75_main_mix_unmuted_or_raised_is_no_go(self):
        # AD §75 evidence: a muted, off-path track (like Main Mix) unmuted, or its fader raised → light NO-GO
        # a 4th track like Main Mix: no record input (off the einmessen paths while muted), muted in the reference
        for field, value in (("B_MUTE", 0.0), ("D_VOL", 0.9)):
            class Changed(FakeReaper):
                changed = False
                def call(self, name, *args):
                    if name == "CountTracks": cs.check_name(name); return 4
                    if name == "GetMediaTrackInfo_Value" and self._idx(args[0]) == 3:
                        cs.check_name(name)
                        if args[1] == "I_RECINPUT": return -1.0
                        if self.changed and args[1] == field: return value
                        if args[1] == "B_MUTE": return 1.0
                    if name == "GetTrackNumSends" and self._idx(args[0]) == 3: cs.check_name(name); return 0
                    return super().call(name, *args)
            def change(f): f.changed = True
            codes, _ = self.run_main(Changed(), "--reference", "--check --light", change, "--check --light")
            self.assertEqual(codes, [0, 0, 1], f"{field}: light GO before, NO-GO after")
            self.assertNoGo("chain-differs-from-reference", field)

    def test_light_check_sees_a_reroute(self):
        # AD §56 RD-1: the Sub's HW out moved onto USBStreamer 1 (the tops) mid-session → the next LIGHT check is a NO-GO
        class Moved(FakeReaper):
            moved = False
            def call(self, name, *args):
                if self.moved and name == "GetTrackSendInfo_Value" and args[3] == "I_DSTCHAN" and self._idx(args[0]) == 2:
                    cs.check_name(name); return float(1024 | 0)
                return super().call(name, *args)
        def move(f): f.moved = True
        codes, _ = self.run_main(Moved(), "--reference", "--check --light", move, "--check --light")
        self.assertEqual(codes, [0, 0, 1], "light GO before the move, light NO-GO after it")
        self.assertNoGo("chain-differs-from-reference", "the light NO-GO replaced the attestation")

    def test_light_check_sees_rec_arm_monitor_and_panmode(self):
        # AD §58 RD-2/RD-3: a track armed / monitored / its pan mode changed mid-session → the next LIGHT check is a NO-GO
        for field in ("I_RECARM", "I_RECMON", "I_PANMODE"):
            class Flip(FakeReaper):
                flipped = False
                def call(self, name, *args):
                    if self.flipped and name == "GetMediaTrackInfo_Value" and args[1] == field and self._idx(args[0]) == 1:
                        cs.check_name(name); return 1.0
                    return super().call(name, *args)
            def flip(f): f.flipped = True
            codes, _ = self.run_main(Flip(), "--reference", "--check --light", flip, "--check --light")
            self.assertEqual(codes, [0, 0, 1], f"{field}: light GO before, NO-GO after")
            f = helpers.read_json(self.go_file)
            self.assertEqual((f["verdict"], f["reasons"]), ("NO-GO", ["chain-differs-from-reference"]), field)

    def test_light_check_sees_the_master(self):
        # AD §59 RD-4: a master FX enabled, the master FX chain switched, or a master HW out added mid-session → light NO-GO
        def master_fx(f): f.master_fx_on = True
        def master_fxen(f): f.master_fxen = 1.0   # the fake's default is 0
        def master_hw(f): f.master_hw = 1
        for name, step in (("master FX enabled", master_fx), ("master I_FXEN", master_fxen), ("master HW out added", master_hw)):
            class M(FakeReaper):
                master_fx_on, master_fxen, master_hw = False, None, 0
                def call(self, name_, *args):
                    if args and args[0] == "(MediaTrack*)0xm":
                        if name_ == "TrackFX_GetEnabled" and args[1] < cs.MONITOR_FX and self.master_fx_on: cs.check_name(name_); return True
                        if name_ == "GetMediaTrackInfo_Value" and args[1] == "I_FXEN" and self.master_fxen is not None: cs.check_name(name_); return self.master_fxen
                        if name_ == "GetTrackNumSends" and args[1] == 1: cs.check_name(name_); return self.master_hw
                        if name_ == "GetTrackSendInfo_Value": cs.check_name(name_); return {"D_VOL": 1.0, "I_DSTCHAN": 1024.0}.get(args[3], 0.0)   # → USBStreamer 1
                    return super().call(name_, *args)
            codes, _ = self.run_main(M(), "--reference", "--check --light", step, "--check --light")
            self.assertEqual(codes, [0, 0, 1], f"{name}: light GO before, NO-GO after")
            self.assertNoGo("chain-differs-from-reference", name)

    # ---- AD §60 WS-2: schema drift between the reference file and the current code
    def test_missing_key_in_the_reference_is_a_difference(self):
        self.assertEqual(cs.diff({"a": 1}, {"a": 1, "b": 0}), [("b", cs.MISSING, 0)])
        self.assertEqual(len(cs.diff({"a": 1}, {"a": 1, "b": None})), 1, "absent vs None is a difference too")
        self.assertEqual(len(cs.diff({"a": 1, "b": None}, {"a": 1})), 1, "and the other way round")
        self.assertEqual(cs.diff({"t": [{"x": 1}]}, {"t": [{"x": 1, "I_FOLDERDEPTH": 0.0}]}), [("t[0].I_FOLDERDEPTH", cs.MISSING, 0.0)])

    def test_ws6_hand_written_reference_keys_are_not_compared(self):
        # AD §60 WS-6: approvedFxBoundsDb (an owner approval annotation, written by hand) must not make a check NO-GO
        import json
        def annotate(_):
            with open(cs.REFERENCE, encoding="utf-8") as fh:
                ref = json.load(fh)
            ref["approvedFxBoundsDb"] = [{"track": 5, "fx": 0, "name": "VST: ReaEQ (Cockos)", "boundDb": 9.2}]
            ref["approvedByOwner"] = True; ref["approvalNote"] = "D-028 + SG-5: amplifier knob unchanged (owner's words)"
            with open(cs.REFERENCE, "w", encoding="utf-8") as fh:
                json.dump(ref, fh)
        codes, _ = self.run_main(FakeReaper(), "--reference", annotate, "--check", "--check --light")
        self.assertEqual(codes, [0, 0, 0], "annotated reference, identical REAPER state → GO (full and light)")
        self.assertEqual(cs.diff({"tracks": [], "approvedFxBoundsDb": [{"boundDb": 1}]}, {"tracks": []}), [])
        self.assertEqual(len(cs.diff({"tracks": [], "somethingNew": 1}, {"tracks": []})), 1, "any other one-sided key is still a difference")

    def test_an_old_shaped_reference_never_goes(self):
        # a reference taken by an older version of this script (no I_FOLDERDEPTH / recFx / channels …, like the 2026-12-22 one):
        # full check → NO-GO chain-differs-from-reference; light check → NO-GO (light_view can't project it: chain-unreadable)
        import json
        def age(_):
            with open(cs.REFERENCE, encoding="utf-8") as fh:
                ref = json.load(fh)
            for t in ref["tracks"]:
                t.pop("I_FOLDERDEPTH", None); t.pop("recFx", None)
            ref.pop("channels", None)
            with open(cs.REFERENCE, "w", encoding="utf-8") as fh:
                json.dump(ref, fh)
        codes, _ = self.run_main(FakeReaper(), "--reference", age, "--check")
        self.assertEqual(codes, [0, 1]); self.assertNoGo("chain-differs-from-reference")
        codes, _ = self.run_main(FakeReaper(), "--reference", age, "--check --light")
        self.assertNotEqual(codes[-1], 0, "light never GO on an old-shaped reference")
        f = helpers.read_json(self.go_file)
        self.assertEqual(f["verdict"], "NO-GO"); self.assertIn(f["reasons"][0], ("chain-unreadable", "chain-differs-from-reference"))

    def test_real_reference_matches_the_current_shape(self):
        # WS-2: the REAL reference (taken at D-057) has every field the current code reads, and both diffs of the same state are
        # empty (full, and light via light_view). Skips until tests/live/reference/chain_reference.json exists.
        import json
        if not os.path.exists(REAL_REFERENCE):
            self.skipTest("no chain_reference.json yet (D-057 pending)")
        with open(REAL_REFERENCE, encoding="utf-8") as fh:
            ref = json.load(fh)
        shape = cs.snapshot(FakeReaper())                       # the current code's snapshot shape
        def keys_missing(r, c, path=""):
            out = []
            if isinstance(c, dict) and isinstance(r, dict):
                for k in c:
                    if not path and k in cs.META: continue
                    if k not in r: out.append(f"{path}.{k}" if path else k)
                    else: out += keys_missing(r[k], c[k], f"{path}.{k}" if path else k)
            elif isinstance(c, list) and isinstance(r, list) and c and r:
                for i, x in enumerate(r): out += keys_missing(x, c[0], f"{path}[{i}]")
            return out
        self.assertEqual(keys_missing(ref, shape), [], "the reference lacks fields the current code reads (retake it)")
        self.assertEqual(cs.diff(ref, json.loads(json.dumps(ref))), [])
        self.assertEqual(cs.diff(cs.light_view(ref), cs.light_view(json.loads(json.dumps(ref)))), [])

    def test_ws1_reference_sha_and_gain_are_one_pair(self):
        # WS-1: the file the GO binds to is the one whose sha is chainReferenceSha, and chainReferenceGainDbByOut is that file's
        # gain (set together). Skips until chain_reference.json exists; then red until the engine constants are set from it.
        import json, re
        if not os.path.exists(REAL_REFERENCE):
            self.skipTest("no chain_reference.json yet (D-057 pending)")
        with open(REAL_REFERENCE, "rb") as fh:
            b = fh.read()
        import glob
        for archived in glob.glob(os.path.join(os.path.dirname(REAL_REFERENCE), "chain_reference.*.json")):
            with open(archived, "rb") as fh:
                if cs.approved_reference_sha() == cs._sha(fh.read()):
                    self.skipTest(f"owner approval pending: chainReferenceSha still names the archived {os.path.basename(archived)} "
                                  f"(new reference sha {cs._sha(b)[:12]}…); set it AND chainReferenceGainDbByOut from the new file together")
        self.assertEqual(cs.approved_reference_sha(), cs._sha(b), "chainReferenceSha ≠ sha256(chain_reference.json)")
        with open(cs.POLICY_JS, encoding="utf-8") as fh:
            js = fh.read()
        block = js[js.index("export const STRICT_POLICY = make({"):]
        m = re.search(r"chainReferenceGainDbByOut:\s*(null|\{[^}]*\})", block)
        self.assertTrue(m and m.group(1) != "null", "chainReferenceGainDbByOut must be set together with chainReferenceSha")
        const = {int(k): float(v) for k, v in re.findall(r"(\d+)\s*:\s*(-?\d+(?:\.\d+)?)", m.group(1))}
        gains, why = cs.reference_gain(json.loads(b))
        self.assertIsNotNone(gains, why)
        self.assertEqual(set(const), set(gains), "the same outputs")
        for k in gains:
            self.assertAlmostEqual(const[k], gains[k], places=2, msg=f"out {k}: constant {const[k]} vs reference {gains[k]}")

    def test_every_nogo_path_writes_its_code(self):
        # AD §57 NG-5 (i): each NO-GO exit writes {source, verdict 'NO-GO', reasons, takenAt} with the right code, nothing else (NG-2)
        class Playing(FakeReaper):
            def __init__(self): super().__init__(play=1)
        class Broken(FakeReaper):
            def call(self, name, *args):
                if name == "GetPlayState": raise ConnectionError("gone")
                return super().call(name, *args)
        class Moved(FakeReaper):
            moved = False
            def call(self, name, *args):
                if self.moved and name == "GetMediaTrackInfo_Value" and args[1] == "D_VOL": cs.check_name(name); return 0.9
                return super().call(name, *args)
        class AllToOne(FakeReaper):
            def call(self, name, *args):
                if name == "GetTrackSendInfo_Value" and args[3] == "I_DSTCHAN": cs.check_name(name); return float(1024)
                return super().call(name, *args)
        def move(f): f.moved = True
        cases = [
            ("no reference", FakeReaper(), ["--check"], {}, "no-reference"),
            ("not stopped", Playing(), ["--check"], {"ref": FakeReaper()}, "chain-not-stopped"),
            ("unreadable", Broken(), ["--check"], {"ref": FakeReaper()}, "chain-unreadable"),
            ("differs", Moved(), ["--reference", move, "--check"], {}, "chain-differs-from-reference"),
            ("not diagonal", AllToOne(), ["--reference", "--check"], {}, "chain-routing-not-diagonal"),
            ("constant unset", FakeReaper(), ["--reference", "--check"], {"approved": None}, "reference-not-approved"),
            ("constant mismatch", FakeReaper(), ["--reference", "--check"], {"approved": "0" * 64}, "reference-not-approved"),
        ]
        for name, fake, argv, kw, code in cases:
            ref_fake = kw.pop("ref", None)
            if ref_fake is not None:   # take the reference with a working fake, then check with the failing one
                holder = {"f": ref_fake}
                def swap(_, h=holder, f=fake): h["f"] = f
                old = cs.ReadOnlyReaper
                try:
                    codes, _ = self.run_main(_Switch(holder), "--reference", swap, *argv, **kw)
                finally:
                    cs.ReadOnlyReaper = old
            else:
                codes, _ = self.run_main(fake, *argv, **kw)
            self.assertNotEqual(codes[-1], 0, name)
            f = helpers.read_json(self.go_file)
            self.assertEqual(set(f), {"source", "verdict", "reasons", "takenAt"}, f"{name}: NG-2 shape {f}")
            self.assertEqual((f["source"], f["verdict"], f["reasons"]), ("chain-check", "NO-GO", [code]), name)
            self.assertIn(code, cs.NOGO_CODES)

    def test_failed_nogo_write_leaves_no_go_file(self):
        # AD §57 NG-5 (ii): GO, then a NO-GO whose write fails → no file at all (fail closed), never the old GO
        class Moved(FakeReaper):
            moved = False
            def call(self, name, *args):
                if self.moved and name == "GetMediaTrackInfo_Value" and args[1] == "D_VOL": cs.check_name(name); return 0.9
                return super().call(name, *args)
        real_replace = os.replace
        def move_and_break(f):
            f.moved = True
            def bad(src, dst):
                with open(src, encoding="utf-8") as fh:
                    nogo = "NO-GO" in fh.read()
                if dst == self.go_file and nogo: raise OSError("disk full")
                return real_replace(src, dst)
            os.replace = bad
        try:
            codes, _ = self.run_main(Moved(), "--reference", "--check", lambda _: self.assertEqual(helpers.read_json(self.go_file)["verdict"], "GO"), move_and_break, "--check")
        finally:
            os.replace = real_replace
        self.assertEqual(codes, [0, 0, 1])
        self.assertFalse(os.path.exists(self.go_file), "the failed NO-GO write left no file (the GO is gone)")
        self.assertEqual([n for n in os.listdir(os.path.dirname(self.go_file)) if n.endswith(".tmp")], [], "no tmp file left behind")
        self.assertEqual(cs.write_nogo(["not-a-code"]), None, "an unknown code is never written")

    def test_non_diagonal_routing_is_no_go(self):
        class AllToOne(FakeReaper):
            def call(self, name, *args):
                if name == "GetTrackSendInfo_Value" and args[3] == "I_DSTCHAN":
                    cs.check_name(name); return float(1024 | 0)                 # every track → USBStreamer 1
                return super().call(name, *args)
        codes, _ = self.run_main(AllToOne(), "--reference", "--check")
        self.assertEqual(codes, [0, 1], "chain identical to the reference, but the routing is not diagonal → NO-GO")
        self.assertNoGo("chain-routing-not-diagonal", "no attestation")

    def test_check_matches_but_constant_unset_or_wrong_writes_no_attestation(self):
        for approved in (None, "0" * 64):
            codes, _ = self.run_main(FakeReaper(), "--reference", "--check", approved=approved)
            self.assertEqual(codes, [0, 1], f"approved={approved}: the chain matches, but there is no attestation")
            self.assertNoGo("reference-not-approved", f"approved={approved}: no GO file")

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

    def test_nogo_replaces_an_existing_attestation(self):
        def louder(fk): fk.vol = 0.6
        def exists(_): self.assertTrue(os.path.exists(self.go_file))
        codes, _ = self.run_main(FakeReaper(), "--reference", "--check", exists, louder, "--check")
        self.assertEqual(codes, [0, 0, 1])
        f = helpers.read_json(self.go_file)   # AD §57: the NO-GO REPLACES the previous attestation with a reason file
        self.assertEqual((f["verdict"], f["reasons"]), ("NO-GO", ["chain-differs-from-reference"]))
        self.assertNotIn("nonce", f, "nothing GO-shaped survives")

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

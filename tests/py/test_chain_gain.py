"""tests/live/chain_gain.py: the AE's chain-gain formula (2026-12-24) on synthetic snapshots, offline. No REAPER, no sound."""
import importlib.util, json, math, os, unittest
import helpers

spec = importlib.util.spec_from_file_location("chain_gain", os.path.join(helpers.TESTS, "live", "chain_gain.py"))
cg = importlib.util.module_from_spec(spec); spec.loader.exec_module(cg)

LIN = lambda db: 10 ** (db / 20)
# the owner's aggregate device as REAPER names it (read-only, 2026-12-24): 8 USBStreamer ADAT channels, then 16 BlackHole
IN = [f"ADAT INPUT {k} (USBStreamer )" for k in range(1, 9)] + [f"Input {k} (BlackHole 16ch)" for k in range(1, 17)]
OUT = [f"ADAT OUTPUT {k} (USBStreamer )" for k in range(1, 9)] + [f"Output {k} (BlackHole 16ch)" for k in range(1, 17)]
BH = lambda k: 7 + k              # REAPER input index of BlackHole channel k (1-based)


def track(name="t", vol=1.0, rec=-1, nch=1, main=0, fold=0, hw=(), fx=(), mute=0, pan=0.0, rx_src=(), rx=()):
    return {"name": name, "D_VOL": vol, "D_PAN": pan, "B_MUTE": mute, "I_FXEN": 1, "I_NCHAN": nch, "B_MAINSEND": main,
            "D_DUALPANL": -1, "D_DUALPANR": 1, "I_RECINPUT": rec, "I_FOLDERDEPTH": fold, "auxRecvSrc": list(rx_src),
            "routing": {"receives": list(rx), "sends": [], "hwout": list(hw)}, "fx": list(fx), "recFx": [], "activeEnvelopes": []}


def route(vol=1.0, dst=0, mono=True, mode=0, mute=0, pan=0.0):
    return {"D_VOL": vol, "D_PAN": pan, "B_MUTE": mute, "B_MONO": 0, "I_SENDMODE": mode, "I_SRCCHAN": 0, "I_DSTCHAN": dst | (1024 if mono else 0)}


def snap(tracks, master=None):
    return {"channels": {"in": IN, "out": OUT}, "tracks": tracks,
            "master": master or {"name": "MASTER", "D_VOL": 1.0, "I_NCHAN": 2, "I_FXEN": 1, "fx": [], "monitorFx": [], "activeEnvelopes": [], "routing": {"hwout": []}}}


class ChainGain(unittest.TestCase):
    def test_constants(self):
        self.assertAlmostEqual(cg.a_dac_db(4.9), 16.81, places=2)
        self.assertAlmostEqual(cg.a_dac_db(6.15), 18.79, places=2)   # AE: "+18.80" (rounded)
        self.assertAlmostEqual(cg.a_amp_db(), 32.55, places=2)

    def test_ae_tops_case(self):
        # Tops: REAPER total −26.8 dB, pan centre, nothing else, master not in the path → +22.56 (4.9 V) / +24.54 (6.15 V)
        s = snap([track("Tops", vol=LIN(-26.8), rec=BH(1), hw=[route(dst=0)])])
        self.assertAlmostEqual(cg.gain_matrix(s)[0][1], -26.8, places=6)
        g49 = cg.chain_gain_db_by_out(s, outs=(0,), v_fs=4.9)[0]
        g615 = cg.chain_gain_db_by_out(s, outs=(0,))[0]
        self.assertAlmostEqual(g49, 22.56, places=2)
        self.assertAlmostEqual(g615, 24.54, places=2)
        lmax = lambda g: 10 * math.log10(1.75 * 3.2) - g
        self.assertAlmostEqual(lmax(g49), -15.08, places=1)
        self.assertAlmostEqual(lmax(g615), -17.06, places=1)

    def test_two_in_phase_paths(self):
        s = snap([track(rec=BH(1), hw=[route(vol=LIN(-26.8), dst=0), route(vol=LIN(-26.8), dst=0)])])
        self.assertAlmostEqual(cg.gain_matrix(s)[0][1], -20.78, places=2)

    def test_muted_send_and_hwout_excluded(self):
        s = snap([track("src", rec=BH(1)), track("bus", rx_src=[0], rx=[route(mute=1)], hw=[route(dst=0)]),
                  track("src2", rec=BH(2), hw=[route(dst=1, mute=1)])])
        self.assertEqual(cg.gain_matrix(s), {})

    def test_pre_fader_send_ignores_track_volume_and_mute(self):
        for mute in (0, 1):
            s = snap([track("src", vol=LIN(-40), rec=BH(1), mute=mute), track("bus", rx_src=[0], rx=[route(mode=1, vol=LIN(-6))], hw=[route(dst=0)])])
            self.assertAlmostEqual(cg.gain_matrix(s)[0][1], -6.0, places=6, msg=f"mute {mute}")
        s = snap([track("src", vol=LIN(-40), rec=BH(1)), track("bus", rx_src=[0], rx=[route(mode=0, vol=LIN(-6))], hw=[route(dst=0)])])
        self.assertAlmostEqual(cg.gain_matrix(s)[0][1], -46.0, places=6, msg="post-fader counts the track volume")
        s = snap([track("src", vol=LIN(-40), rec=BH(1), mute=1), track("bus", rx_src=[0], rx=[route(mode=0)], hw=[route(dst=0)])])
        self.assertEqual(cg.gain_matrix(s), {}, "a muted track removes its post-fader paths")

    def test_enabled_fx(self):
        fx = [{"name": "VST: ReaEQ (Cockos)", "enabled": True, "offline": False}]
        s = snap([track(rec=BH(1), hw=[route(dst=0)], fx=fx)])
        with self.assertRaises(cg.CantCompute):
            cg.gain_matrix(s)
        self.assertAlmostEqual(cg.gain_matrix(s, approved_fx={(0, 0, "VST: ReaEQ (Cockos)"): 4.5})[0][1], 4.5, places=6, msg="owner-approved bound")
        with self.assertRaises(cg.CantCompute):
            cg.gain_matrix(s, approved_fx={(0, 0, "VST: ReaEQ"): 4.5})   # a bound for another FX name never applies
        for state in ({"enabled": False, "offline": False}, {"enabled": True, "offline": True}):
            s2 = snap([track(rec=BH(1), hw=[route(dst=0)], fx=[{"name": "x", **state}])])
            self.assertAlmostEqual(cg.gain_matrix(s2)[0][1], 0.0, msg=str(state))
        s3 = snap([track(rec=BH(1), hw=[route(dst=0)], fx=fx)]); s3["tracks"][0]["I_FXEN"] = 0
        self.assertAlmostEqual(cg.gain_matrix(s3)[0][1], 0.0, msg="FX chain bypassed")
        s4 = snap([track(rec=BH(1), hw=[route(dst=0, mode=1)], fx=fx)])
        self.assertAlmostEqual(cg.gain_matrix(s4)[0][1], 0.0, msg="a pre-FX HW out does not pass the FX")

    def test_pan_and_mono_sum_upper_bounds(self):
        self.assertAlmostEqual(cg.gain_matrix(snap([track(rec=BH(1), pan=0.3, hw=[route(dst=0)])]))[0][1], 6.02, places=2, msg="AD GN-1: off-centre pan +6.02")
        # AE (b): +6.02 only where the same einmessen out is on both channels; a stereo input with out 0 on one side → +0 into mono
        m = cg.gain_matrix(snap([track(rec=BH(1) | 1024, nch=2, hw=[route(dst=0, mono=True)])]))
        self.assertAlmostEqual(m[0][1], 0.0, places=6, msg="out 0 only on the left: its own path once")
        self.assertAlmostEqual(m[1][1], 0.0, places=6, msg="out 1 only on the right")
        self.assertAlmostEqual(cg.gain_matrix(snap([track(rec=BH(1), nch=2, hw=[route(dst=0, mono=True)])]))[0][1], 6.02, places=2)
        m = cg.gain_matrix(snap([track(rec=BH(1) | 1024, nch=2, hw=[route(dst=0, mono=False)])]))
        self.assertEqual(set(m), {0, 1}, "a stereo input on BlackHole 1/2 = einmessen outs 0 and 1")
        self.assertEqual((set(m[0]), set(m[1])), ({1}, {2}), "channel-accurate: L → USBStreamer 1, R → USBStreamer 2")
        m = cg.gain_matrix(snap([track(rec=BH(1), nch=2, hw=[route(dst=0, mono=False)])]))
        self.assertEqual(set(m[0]), {1, 2}, "a mono input on a stereo track plays on both channels (centre)")

    def test_master_and_folder_parent(self):
        master = {"name": "MASTER", "D_VOL": LIN(-3), "I_NCHAN": 1, "I_FXEN": 1, "fx": [], "monitorFx": [], "activeEnvelopes": [], "routing": {"hwout": [route(dst=2)]}}
        s = snap([track(rec=BH(3), vol=LIN(-10), main=1)], master)
        self.assertAlmostEqual(cg.gain_matrix(s)[2][3], -13.0, places=6)
        # child in a folder: the main send goes to the parent, not the master
        s = snap([track("folder", fold=1, vol=LIN(-5), hw=[route(dst=3)]), track("child", rec=BH(3), main=1, fold=-1)], master)
        m = cg.gain_matrix(s)[2]
        self.assertAlmostEqual(m[4], -5.0, places=6)
        self.assertNotIn(3, m, "the child does not reach the master directly")
        master_fx = dict(master, fx=[{"name": "Limiter", "enabled": True, "offline": False}])
        with self.assertRaises(cg.CantCompute):
            cg.gain_matrix(snap([track(rec=BH(3), main=1)], master_fx))
        mon = dict(master, monitorFx=[{"name": "Mon", "enabled": True, "offline": False}])
        with self.assertRaises(cg.CantCompute):
            cg.gain_matrix(snap([track(rec=BH(3), main=1)], mon))

    def test_channel_names_exact(self):
        # another naming (or a renamed device) never maps: no einmessen input found → reaches nothing → not diagonal / no gain
        s = snap([track(rec=BH(1), hw=[route(dst=0)])]); s["channels"]["in"] = [n.replace("BlackHole 16ch", "BlackHole 2ch") for n in IN]
        self.assertEqual(cg.gain_matrix(s), {})
        s = snap([track(rec=BH(1), hw=[route(dst=0)])]); s["channels"]["out"] = [n.replace("USBStreamer ", "USBStreamer2") for n in OUT]
        self.assertEqual(cg.gain_matrix(s), {}, "an output that is not the USBStreamer carries no gain")

    def test_cant_compute_cases(self):
        cyc = snap([track("a", rec=BH(1), rx_src=[1], rx=[route()]), track("b", rx_src=[0], rx=[route()])])
        for name, s in {
            "cycle": cyc,
            "no channel names": dict(snap([track(rec=BH(1), hw=[route()])]), channels={}),
            "receive sources missing": snap([track("a", rec=BH(1)), dict(track("b", hw=[route()]), auxRecvSrc=None, routing={"receives": [route()], "sends": [], "hwout": [route()]})]),
            "receive count mismatch": snap([track("a", rec=BH(1)), track("b", rx_src=[0, 0], rx=[route()])]),
            "unknown send mode": snap([track(rec=BH(1), hw=[route(mode=2)])]),
            "NaN volume": snap([track(rec=BH(1), vol=float("nan"), hw=[route()])]),
            "folder depth missing": snap([dict(track(rec=BH(1)), I_FOLDERDEPTH=None)]),
            "multichannel input": snap([track(rec=2048 | BH(1), hw=[route()])]),
        }.items():
            with self.assertRaises(cg.CantCompute, msg=name):
                cg.gain_matrix(s)

    def test_archived_reference_cannot_be_computed(self):
        # the 2026-12-22 reference predates the gain fields (no channel names / receive sources / folder depth) → no gain
        p = os.path.join(helpers.TESTS, "live", "reference", "chain_reference.2026-12-22.json")
        if not os.path.exists(p):
            self.skipTest("archived reference not present")
        with open(p, encoding="utf-8") as fh:
            ref = json.load(fh)
        with self.assertRaises(cg.CantCompute):
            cg.chain_gain_db_by_out(ref)

    def test_aux_recv_sources_from_chunk(self):
        chunk = "<TRACK\nNAME Tops\nAUXRECV 6 0 1 0 0 0 0 0 0 -1:U 0 -1 ''\nAUXRECV 5 3 0.5 0 0 0 0 0 0 -1:U 0 -1 ''\n>"
        self.assertEqual(cg.aux_recv_sources(chunk), [6, 5])

    def test_snapshot_reference_gain_uses_only_reference_approvals(self):
        sp = importlib.util.spec_from_file_location("chain_snapshot_g", os.path.join(helpers.TESTS, "live", "chain_snapshot.py"))
        cs = importlib.util.module_from_spec(sp); sp.loader.exec_module(cs)
        fx = [{"name": "VST: ReaEQ (Cockos)", "enabled": True, "offline": False}]
        ref = snap([track("Tops", vol=LIN(-26.8), rec=BH(1), hw=[route(dst=0)], fx=fx)])
        gains, why = cs.reference_gain(ref)
        self.assertIsNone(gains); self.assertIn("owner-approved", why)
        ref["approvedFxBoundsDb"] = [{"track": 0, "fx": 0, "name": "VST: ReaEQ (Cockos)", "boundDb": 0.0}]
        gains, why = cs.reference_gain(ref)
        self.assertAlmostEqual(gains[0], 24.54, places=2, msg=why)

    def test_gn2_input_fx(self):
        rec = [{"name": "VST: ReaComp (Cockos)", "enabled": True, "offline": False}]
        s = snap([dict(track(rec=BH(1), hw=[route(dst=0, mode=1)]), recFx=rec)])
        with self.assertRaises(cg.CantCompute, msg="an enabled input FX without a bound, even on a pre-FX HW out"):
            cg.gain_matrix(s)
        self.assertAlmostEqual(cg.gain_matrix(s, approved_fx={(0, 0x1000000, "VST: ReaComp (Cockos)"): 7.5})[0][1], 7.5, places=6, msg="make-up gain counted")
        with self.assertRaises(cg.CantCompute, msg="a normal-chain bound does not cover the input FX"):
            cg.gain_matrix(s, approved_fx={(0, 0, "VST: ReaComp (Cockos)"): 7.5})
        off = snap([dict(track(rec=BH(1), hw=[route(dst=0)]), recFx=[{"name": "x", "enabled": False, "offline": False}])])
        self.assertAlmostEqual(cg.gain_matrix(off)[0][1], 0.0)
        missing = snap([track(rec=BH(1), hw=[route(dst=0)])]); del missing["tracks"][0]["recFx"]
        with self.assertRaises(cg.CantCompute, msg="input FX not in the snapshot"):
            cg.gain_matrix(missing)
        # input FX of a track reached only by a send don't process the einmessen signal
        s2 = snap([track("src", rec=BH(1)), dict(track("bus", rx_src=[0], rx=[route()], hw=[route(dst=0)]), recFx=rec)])
        self.assertAlmostEqual(cg.gain_matrix(s2)[0][1], 0.0, msg="a bus's input FX are not on the send path")

    def test_gn3_active_envelopes(self):
        chunk = "<TRACK\nNAME x\n<VOLENV2\nEGUID {1}\nACT 1 -1\nPT 0 1 0\n>\n<PANENV2\nACT 0 -1\n>\n<AUXVOLENV\nACT 1 -1\n>\n<MUTEENV\nACT 1 -1\n>\n>"
        self.assertEqual(cg.active_envelopes(chunk), ["VOLENV2", "AUXVOLENV"], "active volume envelopes only (pan inactive, mute not gain-raising)")
        self.assertEqual(cg.active_envelopes("<TRACK\n<VOLENV\nACT 0 -1\n>\n>"), [])
        s = snap([dict(track(rec=BH(1), hw=[route(dst=0)]), activeEnvelopes=["VOLENV2"])])
        with self.assertRaises(cg.CantCompute):
            cg.gain_matrix(s)
        self.assertTrue(cg.routing_issue(s).startswith("chain-routing-unknown"))
        s = snap([track(rec=BH(1), main=1)], {"name": "M", "D_VOL": 1.0, "I_NCHAN": 1, "I_FXEN": 1, "fx": [], "monitorFx": [], "activeEnvelopes": ["VOLENV"], "routing": {"hwout": [route(dst=0)]}})
        with self.assertRaises(cg.CantCompute, msg="an active master volume envelope"):
            cg.gain_matrix(s)
        s = snap([dict(track(rec=BH(1), hw=[route(dst=0)]), activeEnvelopes=None)])
        with self.assertRaises(cg.CantCompute, msg="envelope state missing"):
            cg.gain_matrix(s)


class Diagonal(unittest.TestCase):
    """Architect (team-lead decision, §3.1): GO only if each einmessen out reaches exactly one hardware output and no hardware
    output is fed by two einmessen outs."""
    def owner_like(self):
        return snap([track("L", rec=BH(1), vol=LIN(-26.8), hw=[route(dst=0)]), track("R", rec=BH(2), vol=LIN(-26.8), hw=[route(dst=1)]),
                     track("Sub", rec=BH(3), vol=LIN(-26.1), hw=[route(dst=2)])])

    def test_diagonal_passes(self):
        self.assertIsNone(cg.routing_issue(self.owner_like()))
        rm = cg.routing_matrix(self.owner_like())
        self.assertEqual(set(rm), {0, 1, 2}); self.assertEqual(list(rm[2]), ["ADAT OUTPUT 3 (USBStreamer )"]); self.assertAlmostEqual(rm[0]["ADAT OUTPUT 1 (USBStreamer )"], -26.8)

    def test_lr_also_into_the_sub_fails(self):
        s = self.owner_like()
        s["tracks"][2]["auxRecvSrc"] = [0, 1]; s["tracks"][2]["routing"]["receives"] = [route(), route()]   # music path: L/R summed into the sub
        why = cg.routing_issue(s)
        self.assertTrue(why and why.startswith("chain-routing-not-diagonal"), why)
        self.assertIn("ADAT OUTPUT 3 (USBStreamer ) is fed by einmessen outs 1, 2, 3", why)
        self.assertIn("einmessen out 1 reaches 2 hardware outputs", why)

    def test_other_non_diagonal_cases(self):
        cases = {
            "mono input on a stereo track to a stereo out": snap([track(rec=BH(1), nch=2, hw=[route(dst=0, mono=False)]), track(rec=BH(2), hw=[route(dst=2)]), track(rec=BH(3), hw=[route(dst=3)])]),
            "an out that reaches nothing": snap([track(rec=BH(1), hw=[route(dst=0)]), track(rec=BH(2), hw=[route(dst=1)])]),
            "also into a headphone/other output": snap([track(rec=BH(1), hw=[route(dst=0), route(dst=8 + 4)]), track(rec=BH(2), hw=[route(dst=1)]), track(rec=BH(3), hw=[route(dst=2)])]),
            "two outs onto one hardware out": snap([track(rec=BH(1), hw=[route(dst=0)]), track(rec=BH(2), hw=[route(dst=0)]), track(rec=BH(3), hw=[route(dst=2)])]),
        }
        for name, s in cases.items():
            why = cg.routing_issue(s)
            self.assertTrue(why and why.startswith("chain-routing-not-diagonal"), f"{name}: {why}")

    def test_unknown_routing_is_no_go(self):
        s = self.owner_like(); s["channels"] = {}
        self.assertTrue(cg.routing_issue(s).startswith("chain-routing-unknown"))
        s = self.owner_like(); s["tracks"][0]["fx"] = [{"name": "X", "enabled": True, "offline": False}]
        self.assertTrue(cg.routing_issue(s).startswith("chain-routing-unknown"), "an unbounded enabled FX: the path can't be traced")

    def test_muted_paths_do_not_count(self):
        s = self.owner_like(); s["tracks"][0]["routing"]["hwout"].append(route(dst=2, mute=1))
        self.assertIsNone(cg.routing_issue(s), "a muted HW out is no path")


if __name__ == "__main__":
    unittest.main()

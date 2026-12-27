"""tests/live/telemetry_summary.py on synthetic records in the REAL schema (src/engine/telemetry.js v1; the paths are pinned by
tests/lib/telemetry-paths.json, checked against engine records in tests/sim/telemetry-contract-qe.test.js)."""
import contextlib, importlib.util, io, json, os, tempfile, unittest
import helpers

spec = importlib.util.spec_from_file_location("telemetry_summary", os.path.join(helpers.TESTS, "live", "telemetry_summary.py"))
ts = importlib.util.module_from_spec(spec); spec.loader.exec_module(ts)
T0 = 1798111454689


LIVE = {"appVersion": "x", "sessionId": "s", "agent": False, "audioMode": "live"}   # the owner's page since the GO removal


def tick(k, lv, *, pid=1, src="operator", ladder=True, events=(), step=0, page=LIVE):
    rec = {"v": 1, "t": T0 + 250 * k, "seq": k, "audio": {"open": True}, "outputs": {"0": {"levelDbfs": lv, "kind": "ladder", "programId": pid}},
           "program": {"id": pid, "kind": "ladder", "rampMode": "strict"}, "attestation": {"source": src, "ageS": 12} if src else None,
           "mic": {"rmsDbfs": -77.5, "lasDbfs": -86 + 0.1 * k, "lcpeakDbfs": -60}, "ambient": {"rmsDbfs": -76, "inBandDbfs": -95},
           "watchdog": {"expectedDbfs": -70, "measuredDbfs": -77, "marginDb": 7}, "gate": {"armed": True, "tripped": False}, "events": list(events)}
    if ladder:
        rec["ladder"] = {"outs": [0], "step": step, "phase": "ramp", "levelDbfs": lv, "inBandDbfs": -92, "coherentDbfs": -93, "ambientInBandDbfs": -95, "delayMs": 9.1, "present": False}
    return json.dumps({"rx": "x", "page": page, "sentAt": None, "rec": rec})


class Summary(unittest.TestCase):
    def write(self, lines):
        d = tempfile.mkdtemp(); p = os.path.join(d, "telemetry-s.jsonl")
        with open(p, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")
        return p

    def test_paths_file_matches_what_the_summary_reads(self):
        with open(os.path.join(helpers.TESTS, "lib", "telemetry-paths.json"), encoding="utf-8") as fh:
            P = json.load(fh)
        with open(os.path.join(helpers.TESTS, "live", "telemetry_summary.py"), encoding="utf-8") as fh:
            src = fh.read()
        for p in P["whileLadder"] + [x for x in P["optional"] if not x.startswith("program.")]:
            self.assertTrue(f'"{p}"' in src or f"'{p}'" in src, f"the summary reads {p}")

    def test_run_steps_stop_and_attestation(self):
        L = [tick(k, -50 + 0.5 * k) for k in range(40)]                    # ramps to −30.5 (above −35)
        L.append(tick(40, -30, events=[{"kind": "ladder-stop", "at": T0 + 10000, "code": "sudden-onset", "message": "+8.9 dB within 1 s"}]))
        L.append("{broken")
        runs, unknown = ts.summarise(ts.load(self.write(L))[0])
        self.assertEqual(len(runs), 1); r = runs[0]
        self.assertEqual(r["programId"], 1)
        self.assertEqual(r["stops"][0]["code"], "sudden-onset")
        self.assertEqual(r["stops"][0]["lastTick"]["outputs"]["0"]["levelDbfs"], -50 + 0.5 * 39, "the tick before the stop")
        self.assertEqual(r["attest"], {"operator"})
        self.assertEqual(ts.attestation_check(runs), [])
        buf = io.StringIO(); ts.report(runs, unknown, 1, out=buf); txt = buf.getvalue()
        for want in ("run 1", "STOP", "sudden-onset", "-93", "attestation check (> −35 → 'operator' only, never an agent with live audio): OK", "unreadable lines: 1"):
            self.assertIn(want, txt, want)

    def verdict(self, L):
        runs, unknown = ts.summarise(ts.load(self.write(L))[0])
        buf = io.StringIO(); ts.report(runs, unknown, 0, out=buf)
        line = [x for x in buf.getvalue().splitlines() if x.startswith("attestation check")]
        self.assertEqual(len(line), 1)
        return runs, line[0], buf.getvalue()

    def test_above_minus_35_needs_operator_the_removed_chain_check_or_none_is_flagged(self):
        L = [tick(k, -50 + k, src="chain-check") for k in range(25)]       # reaches −26 with the source the GO removal deleted
        L += [tick(100 + k, -30, pid=2, src=None) for k in range(5)]       # above −35 without any attestation
        L += [tick(200 + k, -40, pid=3, src=None) for k in range(5)]       # below −35: no attestation needed
        runs, line, _ = self.verdict(L)
        v = ts.attestation_check(runs)
        self.assertEqual([(x["programId"], x["sources"], x["reasons"]) for x in v],
                         [(1, ["chain-check"], ["attestation not 'operator'"]), (2, ["none"], ["attestation not 'operator'"])])
        self.assertIn("VIOLATION", line)

    def test_agent_session_above_minus_35_with_live_audio_is_a_violation_even_with_operator(self):
        agent_live = {**LIVE, "agent": True}
        runs, line, _ = self.verdict([tick(k, -50 + k, page=agent_live) for k in range(25)])
        v = ts.attestation_check(runs)
        self.assertEqual(len(v), 1); self.assertEqual(v[0]["reasons"], ["agent session with live audio"])
        self.assertEqual(v[0]["sources"], ["operator"]); self.assertEqual(v[0]["agent"], ["True"])
        self.assertIn("VIOLATION", line)

    def test_agent_run_above_minus_35_in_sim_or_loopback_is_info_not_violation(self):
        L = [tick(k, -50 + k, page={**LIVE, "agent": True, "audioMode": "sim"}) for k in range(25)]
        L += [tick(100 + k, -30, pid=2, page={**LIVE, "agent": True, "audioMode": "loopback"}) for k in range(5)]
        runs, line, txt = self.verdict(L)
        self.assertEqual(ts.attestation_check(runs), [])
        info, unv = ts.attestation_notes(runs)
        self.assertEqual([i["programId"] for i in info], [1, 2]); self.assertEqual(unv, [])
        self.assertTrue(line.endswith(": OK"), line)
        self.assertEqual(txt.count("attestation INFO: program"), 2)

    def test_owner_operator_run_with_live_audio_is_ok(self):
        runs, line, txt = self.verdict([tick(k, -50 + k) for k in range(25)])
        self.assertEqual(ts.attestation_check(runs), []); self.assertEqual(ts.attestation_notes(runs), ([], []))
        self.assertTrue(line.endswith(": OK"), line); self.assertNotIn("attestation INFO", txt)

    def test_missing_page_info_is_unverified_never_ok(self):
        for page in ({}, {"appVersion": "x", "sessionId": "s"}, {**LIVE, "agent": "yes"}, {**LIVE, "audioMode": "speaker"}):
            runs, line, _ = self.verdict([tick(k, -50 + k, page=page) for k in range(25)])
            self.assertEqual(ts.attestation_check(runs), [], page)
            _, unv = ts.attestation_notes(runs)
            self.assertEqual(len(unv), 1, page); self.assertIn("UNVERIFIED (agent: unknown)", line); self.assertNotIn(": OK", line)
        runs, line, _ = self.verdict([tick(k, -50 + 0.2 * k, page={}) for k in range(25)])   # stays below −35: nothing to verify
        self.assertTrue(line.endswith(": OK"), line)

    def test_violation_and_unknown_both_reported(self):
        L = [tick(k, -30, src="chain-check") for k in range(5)] + [tick(100 + k, -30, pid=2, page={}) for k in range(5)]
        runs, line, txt = self.verdict(L)
        self.assertIn("VIOLATION", line); self.assertIn("attestation UNVERIFIED (agent: unknown)", txt)

    def test_new_program_or_gap_splits_runs_and_main(self):
        L = [tick(0, -50), tick(1, -50, pid=2), tick(100, -50, pid=2)]
        runs, _ = ts.summarise(ts.load(self.write(L))[0])
        self.assertEqual(len(runs), 3, "a new program id and a > 5 s gap each start a run")
        p = self.write([tick(0, -50)])
        old = ts.OUT
        try:
            ts.OUT = os.path.dirname(p)
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                self.assertEqual(ts.main(["--json"]), 0)
            j = json.loads(buf.getvalue())
            self.assertEqual((j["attestationViolations"], j["attestationUnverified"], j["attestationInfo"]), ([], [], []))
            ts.OUT = tempfile.mkdtemp()
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(ts.main([]), 2)
        finally:
            ts.OUT = old


if __name__ == "__main__":
    unittest.main()

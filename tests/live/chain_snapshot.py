#!/usr/bin/env python3
"""Read-only REAPER chain snapshot for live tests (D-018, D-020; test-plan §5.2 item 9a).

    python3 -I tests/live/chain_snapshot.py --selftest      # offline: whitelist checks, no connection
    python3 -I tests/live/chain_snapshot.py --reference     # first run: store the owner-authorised state
    python3 -I tests/live/chain_snapshot.py --check         # before every live session: compare with the reference

STATUS: written 2026-12-22, AD review (challenges.md §10) fixes applied; **not yet run against REAPER**.
Procedure (AD G-3): after --reference, wait >= 1 min, then run --check twice; both must be GO. Parameters that change on
their own may only be exempted through EXEMPT below (changes to this file are AD-reviewed).

Safety design:
  - Does NOT import reapy. It speaks reapy's dist-API wire protocol itself (8-byte little-endian length + JSON) with the stdlib,
    so no reapy client code (inside_reaper programs, module reloads, high-level objects) can send anything we didn't write.
  - Every request goes through ReadOnlyReaper.call(), which allows only names in READ_ONLY (explicit list) that also match
    the Get*/Count*/Enum* rule and contain no "Set"; anything else raises before a single byte is sent (D-020).
  - The only module ever named in a request is "reapy.reascript_api" (the RPR function table inside REAPER).
  - Any difference from the reference, any read error, or no reference → exit code != 0 → no sound (CLAUDE.md, D-018).
    The comparison is deliberately stricter than "louder": every change is a no-go and goes to the owner.
Exit codes: 0 = go (identical to reference), 1 = no-go (differences), 2 = can't read / no reference / usage error.
"""
import argparse, datetime, fnmatch, hashlib, json, os, re, secrets, socket, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import chain_gain   # noqa: E402  (pure: the AE's SAFE-2 chain-gain formula, no I/O)

HOST, PORT = "127.0.0.1", 2306           # reapy server inside REAPER (rew-api scripts/reaper.py), never the web interface
HERE = os.path.dirname(os.path.abspath(__file__))
REFERENCE = os.path.join(HERE, "reference", "chain_reference.json")
# D-056 / AD §43 CC20-1, §44 AT-1 (architecture §3.1 "Chain attestation"): on GO the check writes the attestation the engine
# pulls before every program above −35 dBFS RMS (valid ≤ 60 s by the engine's clock, single use per snapshotSha). Written
# ONLY on an exact GO (identical to the owner-approved reference); on NO-GO or a read error any existing file is removed.
# Location: tests/live/out/ (git-ignored), never local/ (owner-only, D-014).
GO_FILE = os.path.join(HERE, "out", "chain-go.json")
# architect §3.1: the owner-approved reference hash is a constant in the engine (D-028; changes need an owner decision + AD
# review). The attestation is written only if the reference file's sha256 equals it, so an edited reference never attests.
POLICY_JS = os.path.join(os.path.dirname(os.path.dirname(HERE)), "src", "engine", "io", "safety-policy.js")


def approved_reference_sha():
    try:
        with open(POLICY_JS, encoding="utf-8") as fh:
            m = re.search(r"chainReferenceSha\s*[:=]\s*['\"]([0-9a-f]{64})['\"]", fh.read())
        return m.group(1) if m else None
    except OSError:
        return None
CHUNK_MAX = 1 << 22

READ_ONLY = frozenset({
    "GetAppVersion", "CountTracks", "GetTrack", "GetMasterTrack", "GetTrackName", "GetMediaTrackInfo_Value",
    "GetTrackStateChunk", "GetTrackNumSends", "GetTrackSendInfo_Value",
    "GetPlayState", "GetAudioDeviceInfo", "TrackFX_GetRecCount",
    "TrackFX_GetCount", "TrackFX_GetFXName", "TrackFX_GetEnabled", "TrackFX_GetOffline",
    "TrackFX_GetNumParams", "TrackFX_GetParamName", "TrackFX_GetParamNormalized", "TrackFX_GetFormattedParamValue",
    # SAFE-2 chain gain / diagonal routing (AE + architect 2026-12-24): which REAPER channel index is which device channel.
    # Pure getters. ADDED PENDING AD REVIEW (requested 2026-12-24) — not committed before it.
    "GetNumAudioInputs", "GetNumAudioOutputs", "GetInputChannelName", "GetOutputChannelName",
    # play-state diagnostic only (AD OK 2026-12-24, conditions: never in snapshot()/the GO path, writes no file, no transport
    # command): the play cursor and which project tab plays
    "GetPlayPosition", "GetPlayPosition2", "EnumProjects", "GetProjectName", "GetPlayStateEx",
})
DIAGNOSTIC_ONLY = frozenset({"GetPlayPosition", "GetPlayPosition2", "EnumProjects", "GetProjectName", "GetPlayStateEx"})
MONITOR_FX = 0x1000000                   # TrackFX_* index offset for monitoring FX (master only; not in the project chunk)
AUDIO_INFO = ("IDENT_IN", "IDENT_OUT", "SRATE", "BSIZE", "MODE")
# Paths (fnmatch patterns on diff paths) that may differ between snapshots. Empty: every change is a no-go.
# Adding an entry needs an AD review (G-3).
EXEMPT = ()
_RULE = re.compile(r"^(?:TrackFX_)?(?:Get|Count|Enum)[A-Za-z0-9_]*$")


class NotReadOnly(Exception):
    pass


def check_name(name):
    """Raise NotReadOnly unless `name` is an explicitly whitelisted read-only RPR function."""
    if not isinstance(name, str) or name not in READ_ONLY or not _RULE.match(name) or "Set" in name:
        raise NotReadOnly(f"refused (not on the read-only whitelist): {name!r}")
    return name


class ReadOnlyReaper:
    def __init__(self, host=HOST, port=PORT, timeout=5.0):
        if host not in ("127.0.0.1", "localhost"):
            raise NotReadOnly("only the local REAPER instance")
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.address = self._recv().decode("ascii")      # server greeting

    def _recv(self):
        n = int.from_bytes(self._exact(8), "little")
        if n == 0:
            raise ConnectionAbortedError("REAPER closed the connection")
        return self._exact(n)

    def _exact(self, n):
        buf = b""
        while len(buf) < n:
            part = self.sock.recv(n - len(buf))
            if not part:
                raise ConnectionAbortedError("connection closed")
            buf += part
        return buf

    def call(self, name, *args):
        check_name(name)                                   # before anything is sent
        req = {"function": {"__callable__": True, "module_name": "reapy.reascript_api", "name": name},
               "input": {"args": list(args), "kwargs": {}}}
        data = json.dumps(req).encode()
        self.sock.sendall(len(data).to_bytes(8, "little") + data)
        res = json.loads(self._recv().decode())
        if res.get("type") != "result":
            raise RuntimeError(f"{name}: {res.get('traceback', res)}")
        return res["value"]

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass


def _out(v, i):
    """RPR functions with output buffers return a list; pick element i."""
    return v[i] if isinstance(v, (list, tuple)) else v


def fx_snapshot(r, tr, fx):
    params = []
    for p in range(int(r.call("TrackFX_GetNumParams", tr, fx))):
        params.append({"name": _out(r.call("TrackFX_GetParamName", tr, fx, p, "", 256), 4),
                       "norm": r.call("TrackFX_GetParamNormalized", tr, fx, p),
                       "text": _out(r.call("TrackFX_GetFormattedParamValue", tr, fx, p, "", 256), 4)})
    return {"name": _out(r.call("TrackFX_GetFXName", tr, fx, "", 512), 3),
            "enabled": bool(r.call("TrackFX_GetEnabled", tr, fx)),
            "offline": bool(r.call("TrackFX_GetOffline", tr, fx)), "params": params}


class Unreadable(Exception):
    pass


def track_snapshot(r, tr, master=False):
    t = {"name": _out(r.call("GetTrackName", tr, "", 512), 2)}
    for k in ("D_VOL", "D_PAN", "B_MUTE", "B_PHASE", "I_SOLO", "I_FXEN", "I_NCHAN", "B_MAINSEND", "C_MAINSEND_OFFS",
              "C_MAINSEND_NCH", "D_DUALPANL", "D_DUALPANR", "I_PANMODE", "I_RECINPUT", "I_RECARM", "I_RECMON", "I_FOLDERDEPTH"):
        t[k] = r.call("GetMediaTrackInfo_Value", tr, k)
    routes = {}
    for cat, label in ((-1, "receives"), (0, "sends"), (1, "hwout")):
        lst = []
        for i in range(int(r.call("GetTrackNumSends", tr, cat))):
            lst.append({k: r.call("GetTrackSendInfo_Value", tr, cat, i, k)
                        for k in ("D_VOL", "D_PAN", "B_MUTE", "B_PHASE", "B_MONO", "I_SENDMODE", "I_SRCCHAN", "I_DSTCHAN")})
        routes[label] = lst
    t["routing"] = routes
    t["fx"] = [fx_snapshot(r, tr, fx) for fx in range(int(r.call("TrackFX_GetCount", tr)))]
    if master:   # monitoring FX live on the master, outside the project chunk (AD G-1)
        t["monitorFx"] = [fx_snapshot(r, tr, MONITOR_FX + i) for i in range(int(r.call("TrackFX_GetRecCount", tr)))]
    else:        # AD GN-2: a track's input (record) FX — same index offset, in the signal path of the record input
        t["recFx"] = [fx_snapshot(r, tr, MONITOR_FX + i) for i in range(int(r.call("TrackFX_GetRecCount", tr)))]
    res = r.call("GetTrackStateChunk", tr, "", CHUNK_MAX, False)
    chunk = _out(res, 2)
    # AD (a): an empty/truncated chunk would hide a bypassed ReaVerb (FILELDR) and match an equally empty reference
    if not (isinstance(res, (list, tuple)) and res[0] and isinstance(chunk, str) and chunk.lstrip().startswith("<TRACK")
            and chunk.rstrip().endswith(">") and len(chunk) < CHUNK_MAX - 1):
        raise Unreadable(f"track {t['name']!r}: state chunk unreadable or truncated")
    # No separate FILELDR field (AD, challenges.md §13, option a): the ReaVerb state is encoded in the chunk, so a text search
    # finds nothing; ReaVerb changes are caught by chunkSha256 and fx[].enabled/params, fail-safe.
    t["chunkSha256"] = hashlib.sha256(chunk.encode()).hexdigest()
    # SAFE-2 chain gain (AE 2026-12-24): the source track of every receive, from the chunk already read (no new API call)
    t["auxRecvSrc"] = chain_gain.aux_recv_sources(chunk)
    t["activeEnvelopes"] = chain_gain.active_envelopes(chunk)   # AD GN-3
    return t



def channel_names(r):
    """REAPER's device channel names (inputs and outputs of the open device, e.g. the aggregate's BlackHole / USBStreamer
    channels). Anything but a list of strings → Unreadable (no sound)."""
    out = {}
    for key, count, get in (("in", "GetNumAudioInputs", "GetInputChannelName"), ("out", "GetNumAudioOutputs", "GetOutputChannelName")):
        n = r.call(count)
        if not isinstance(n, int) or isinstance(n, bool) or not 0 <= n <= 1024:
            raise Unreadable(f"{count} returned {n!r}")
        names = [r.call(get, i) for i in range(n)]
        if not all(isinstance(x, str) for x in names):
            raise Unreadable(f"{get}: not a string")
        out[key] = names
    return out


def snapshot(r):
    s = {"takenAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
         "reaper": r.call("GetAppVersion"), "playState": r.call("GetPlayState"),
         "audioDevice": {k: _out(r.call("GetAudioDeviceInfo", k, "", 512), 2) for k in AUDIO_INFO},
         "channels": channel_names(r),
         "master": track_snapshot(r, r.call("GetMasterTrack", 0), master=True), "tracks": []}
    for i in range(int(r.call("CountTracks", 0))):
        s["tracks"].append(track_snapshot(r, r.call("GetTrack", 0, i)))
    return s


# top-level keys that are NOT REAPER state: never compared (the reference sha still covers them through the file bytes). Every
# hand-written reference key must be listed here, or the MISSING rule makes every check NO-GO (AD §60 WS-6). The owner's SG-5
# "amplifier knob unchanged" confirmation goes into approvalNote, not a new key.
META = ("takenAt", "takenBy", "approvedByOwner", "authorisedVia", "approvalNote", "approvedFxBoundsDb")


class _Missing:
    """A key absent on one side (AD §60 WS-2): never equal to anything, also not to None — a field the current code reads but
    the reference lacks (schema drift) is always a difference → NO-GO."""
    def __eq__(self, other): return False
    def __ne__(self, other): return True
    def __repr__(self): return "<missing>"
    __hash__ = None


MISSING = _Missing()


def diff(ref, cur, path=""):
    """List of differences (path, reference, current); metadata and EXEMPT paths excluded. A key present on only one side is a
    difference (shown as <missing>), whatever its value."""
    out = []
    if path and any(fnmatch.fnmatchcase(path, p) for p in EXEMPT):
        return out
    if isinstance(ref, dict) and isinstance(cur, dict):
        for k in sorted(set(ref) | set(cur)):
            if not path and k in META:
                continue
            out += diff(ref.get(k, MISSING), cur.get(k, MISSING), f"{path}.{k}" if path else k)
    elif isinstance(ref, list) and isinstance(cur, list) and len(ref) == len(cur):
        for i, (a, b) in enumerate(zip(ref, cur)):
            out += diff(a, b, f"{path}[{i}]")
    elif ref != cur:
        out.append((path, ref, cur))
    return out


def _sha(obj_or_bytes):
    b = obj_or_bytes if isinstance(obj_or_bytes, (bytes, bytearray)) else json.dumps(obj_or_bytes, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(b).hexdigest()


def clear_go():
    try:
        os.remove(GO_FILE)
    except FileNotFoundError:
        pass


# AD §57 NG-3: the closed list of NO-GO reason codes (= the engine's CHAIN_NOGO_CODES, src/engine/io/adapter.js; the selftest
# checks both). The UI maps anything else to a generic "chain check failed (unknown reason)" — still NO-GO.
NOGO_CODES = ("chain-routing-not-diagonal", "chain-routing-unknown", "chain-differs-from-reference", "chain-unreadable",
              "chain-not-stopped", "no-reference", "reference-not-approved")


def write_nogo(codes):
    """AD §57: a NO-GO reason file instead of deleting chain-go.json. NG-1 single writer, tmp + os.replace, FAIL CLOSED (any
    error → clear_go(), so a previous GO never survives); NG-2 shape {source, verdict 'NO-GO', reasons[≥1], takenAt} only (no
    nonce/referenceSha/mode/chainGainDbByOut); NG-3 codes ⊆ NOGO_CODES; NG-4 every check overwrites."""
    tmp = None
    try:
        codes = list(dict.fromkeys(codes))
        if not codes or any(c not in NOGO_CODES for c in codes):
            raise ValueError(f"NO-GO codes {codes!r} not in the closed list")
        att = {"source": "chain-check", "verdict": "NO-GO", "reasons": codes,
               "takenAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds")}
        os.makedirs(os.path.dirname(GO_FILE), exist_ok=True)
        tmp = f"{GO_FILE}.{os.getpid()}.{secrets.token_hex(4)}.tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(att, fh)
        os.replace(tmp, GO_FILE)
        return att
    except Exception as e:                                  # NG-1: fail closed
        clear_go()
        if tmp:
            try:
                os.remove(tmp)
            except OSError:
                pass
        print(f"note: NO-GO reason file not written ({type(e).__name__}: {e}); attestation removed instead")
        return None


def reference_gain(ref):
    """SAFE-2 (architect §3.1, AE 2026-12-24): chainGainDbByOut of the reference snapshot → (gains | None, reason).
    Owner-approved FX bounds come only from the reference file's approvedFxBoundsDb (recorded by hand with the owner's
    approval, D-028; this script never writes it)."""
    approved = {}
    for e in ref.get("approvedFxBoundsDb", []) or []:
        approved[(e.get("track"), e.get("fx"), e.get("name"))] = e.get("boundDb")
    try:
        return chain_gain.chain_gain_db_by_out(ref, approved_fx=approved), None
    except chain_gain.CantCompute as e:
        return None, str(e)


def routing_report(ref):
    """The einmessen → hardware-output routing matrix of the reference, for the live report (architect: report it to the team lead)."""
    approved = {(e.get("track"), e.get("fx"), e.get("name")): e.get("boundDb") for e in ref.get("approvedFxBoundsDb", []) or []}
    try:
        m = chain_gain.routing_matrix(ref, approved)
    except chain_gain.CantCompute as e:
        return f"routing can't be traced: {e}"
    return "\n".join(f"  einmessen out {c + 1} → " + (", ".join(f"{n} ({g:+.2f} dB)" for n, g in outs.items()) or "nothing")
                     for c, outs in sorted(m.items())) or "  einmessen reaches no hardware output"


def write_go(cur, reference_bytes):
    # unique tmp name per writer: two concurrent checks never share a .tmp path (AD CW-5)
    """The attestation for exactly this snapshot. snapshotSha covers the whole snapshot incl. its takenAt, so every
    check yields a new, single-use attestation; referenceSha = sha256 of the reference file's bytes.
    chainGainDbByOut (cross-check only, architect FINAL §3.1): a GO means "identical to the reference", so the gain is
    computed from the reference snapshot (full data); omitted when it can't be computed."""
    att = {"source": "chain-check", "verdict": "GO", "snapshotSha": _sha(cur), "takenAt": cur["takenAt"],
           "referenceSha": _sha(reference_bytes), "nonce": secrets.token_hex(16),   # architect: single use is keyed on the nonce
           "mode": "full"}   # AD §46 CW-3: a silent, complete check (the only kind)
    gains, why = reference_gain(json.loads(reference_bytes))
    if gains:
        att["chainGainDbByOut"] = {str(k): v for k, v in gains.items()}
    else:
        print(f"note: no chainGainDbByOut in the attestation (no cross-check): {why}")
    os.makedirs(os.path.dirname(GO_FILE), exist_ok=True)
    tmp = f"{GO_FILE}.{os.getpid()}.{secrets.token_hex(4)}.tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(att, fh)
    os.replace(tmp, GO_FILE)                               # atomic: the engine never reads a half-written file
    return att


def selftest():
    bad = ["SetMediaTrackInfo_Value", "GetSetMediaTrackInfo_String", "SetTrackStateChunk", "TrackFX_SetParam",
           "TrackFX_SetEnabled", "Main_OnCommand", "TrackFX_FormatParamValueNormalized", "GetSetProjectInfo",
           "CountSelectedTracks2; Main_OnCommand", "", None, "getTrack", "TrackFX_GetParamNormalized\n"]
    for n in bad:
        try:
            check_name(n)
        except NotReadOnly:
            continue
        raise AssertionError(f"whitelist accepted {n!r}")
    for n in READ_ONLY:
        check_name(n)
    assert len(READ_ONLY) == 29 and len(bad) == 13, (len(READ_ONLY), len(bad))
    # AD (diagnostic getters): never used by snapshot() / the GO path
    import inspect
    for fn in (snapshot, track_snapshot, fx_snapshot, channel_names, run_check, _check, write_go, write_nogo):
        src = inspect.getsource(fn)
        assert not any(f'"{n}"' in src for n in DIAGNOSTIC_ONLY), f"{fn.__name__} uses a diagnostic-only getter"
    assert not any("Set" in n for n in READ_ONLY)
    # the GO file is never written outside tests/live/out/ and never under local/
    assert os.path.dirname(GO_FILE).endswith(os.path.join("tests", "live", "out")), GO_FILE
    assert os.sep + "local" + os.sep not in GO_FILE
    a, b = {"takenAt": "t1", "x": 1}, {"takenAt": "t2", "x": 1}
    assert _sha(a) != _sha(b), "two snapshots of the same state get different snapshotSha"
    assert secrets.token_hex(16) != secrets.token_hex(16), "nonce is random per snapshot"
    # AD §57 NG-3: the NO-GO codes are one closed list, identical to the engine's CHAIN_NOGO_CODES
    eng = os.path.join(os.path.dirname(POLICY_JS), "adapter.js")
    with open(eng, encoding="utf-8") as fh:
        m = re.search(r"CHAIN_NOGO_CODES\s*=\s*Object\.freeze\(\[([^\]]*)\]", fh.read())
    assert m, "CHAIN_NOGO_CODES not found in adapter.js"
    assert tuple(re.findall(r"'([a-z0-9-]+)'", m.group(1))) == NOGO_CODES, "NOGO_CODES ≠ the engine's CHAIN_NOGO_CODES"
    assert all(re.fullmatch(r"[a-z0-9-]{1,64}", c) for c in NOGO_CODES)
    print(f"selftest ok: {len(READ_ONLY)} read-only names allowed, {len(bad)} unsafe names refused; GO file path ok; no connection made")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--selftest", action="store_true"); g.add_argument("--reference", action="store_true")
    g.add_argument("--check", action="store_true")
    g.add_argument("--gain", action="store_true", help="offline: print the SAFE-2 chain gain per out from the reference file "
                   "(the value for STRICT_POLICY.chainReferenceGainDbByOut; no REAPER connection)")
    ap.add_argument("--force", action="store_true", help="overwrite an existing reference (owner decision only)")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.gain:
        if not os.path.exists(REFERENCE):
            print("no reference snapshot"); return 2
        with open(REFERENCE, "rb") as fh:
            ref_bytes = fh.read()
        ref = json.loads(ref_bytes)
        print(f"routing (reference):\n{routing_report(ref)}")
        issue = chain_gain.routing_issue(ref, approved_fx={(e.get("track"), e.get("fx"), e.get("name")): e.get("boundDb") for e in ref.get("approvedFxBoundsDb", []) or []})
        if issue:
            print(f"NO-GO for any attestation: {issue}"); return 1
        gains, why = reference_gain(ref)
        if not gains:
            print(f"can't compute: {why}"); return 1
        print(json.dumps({"referenceSha": _sha(ref_bytes), "chainReferenceGainDbByOut": gains,
                          "basis": f"A_DAC {chain_gain.a_dac_db():.2f} dB (V_FS {chain_gain.V_FS_POLICY} Vrms) + G_REAPER (max over USBStreamer channels) + A_amp {chain_gain.a_amp_db():.2f} dB"}, indent=1))
        return 0
    if a.check:
        return run_check()
    if a.reference and os.path.exists(REFERENCE) and not a.force:
        print(f"reference exists: {REFERENCE}; refusing to overwrite (owner decision, --force)"); return 2
    # --reference (owner decision): take the snapshot once and store it
    try:
        r = ReadOnlyReaper()
        try:
            cur = snapshot(r)
        finally:
            r.close()
    except Exception as e:
        print(f"NO-GO: REAPER state can't be read: {type(e).__name__}: {e}"); return 2
    if cur["playState"] != 0:                              # AD G-1: transport must be stopped
        print(f"NO-GO: REAPER is not stopped (GetPlayState = {cur['playState']})"); return 1
    # AD G-2 + orchestrator: the reference is taken by the QE once, before the first live sound. It counts as
    # owner-authorised via D-007, but the owner has not confirmed this snapshot; every live report must say so.
    cur.update(takenBy="quality-engineer", approvedByOwner=False,   # an owner confirmation is recorded later by hand (D-028), never by this script
               authorisedVia="D-007: owner, 2026-12-22 ~20:25: \"as long as you stay at -35 db and play pink noise, "
                             "we're good ... I will not touch any controls\"",
               approvalNote="owner-authorised via D-007; owner confirmation of this reference snapshot pending (status.md)")
    os.makedirs(os.path.dirname(REFERENCE), exist_ok=True)
    with open(REFERENCE, "w", encoding="utf-8") as fh:
        json.dump(cur, fh, indent=1)
    print(f"reference written: {REFERENCE} ({len(cur['tracks'])} tracks)"); return 0


def run_check():
    """Read-only check against the reference, the one-off pre-sound check an AGENT harness runs before it plays (never during the
    owner's sessions, never while she plays). Exit 0 = GO (+ attestation), 1 = NO-GO, 2 = can't read / no reference. It clears
    the file first (a stale GO never survives a new check), and every NO-GO exit writes the NO-GO reason file (AD §57), fail closed."""
    clear_go()
    try:
        rc, code = _check()
    except Exception as e:                                 # anything unexpected = can't read → no sound
        print(f"NO-GO: chain check failed: {type(e).__name__}: {e}"); rc, code = 2, "chain-unreadable"
    if rc != 0:
        write_nogo([code])
    return rc


def _check():
    if not os.path.exists(REFERENCE):
        print("no reference snapshot → no-go"); return 2, "no-reference"
    try:
        r = ReadOnlyReaper()
        try:
            cur = snapshot(r)
        finally:
            r.close()
    except Exception as e:                                 # can't read → no sound (CLAUDE.md)
        print(f"NO-GO: REAPER state can't be read: {type(e).__name__}: {e}"); return 2, "chain-unreadable"
    if cur["playState"] != 0:                              # AD G-1: transport must be stopped
        print(f"NO-GO: REAPER is not stopped (GetPlayState = {cur['playState']})"); return 1, "chain-not-stopped"
    with open(REFERENCE, "rb") as fh:
        ref_bytes = fh.read()
    ref = json.loads(ref_bytes)
    d = diff(ref, cur)
    if d:
        print(f"NO-GO: {len(d)} difference(s) from the reference of {ref.get('takenAt')} "
              f"(taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')}):")
        for path, x, y in d[:50]:
            print(f"  {path}: {x!r} → {y!r}")
        return 1, "chain-differs-from-reference"
    print(f"GO: chain identical to the reference of {ref.get('takenAt')} ({len(cur['tracks'])} tracks); "
          f"reference taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')} (name this in the live report)")
    # architect (team-lead decision, §3.1): the einmessen routing must be DIAGONAL (each out → exactly one hardware output, no
    # hardware output fed by two outs). A GO means "identical to the reference", so the reference is judged (full data).
    approved_fx = {(e.get("track"), e.get("fx"), e.get("name")): e.get("boundDb") for e in ref.get("approvedFxBoundsDb", []) or []}
    issue = chain_gain.routing_issue(ref, approved_fx=approved_fx)
    if issue:
        print(f"NO-GO: {issue} (owner decision; report the routing below to the team lead)\n{routing_report(ref)}")
        return 1, issue.split(":", 1)[0]
    approved, have = approved_reference_sha(), _sha(ref_bytes)
    if approved is None:
        print("NO ATTESTATION: chainReferenceSha is not set in src/engine/io/safety-policy.js (owner decision + AD review)"); return 1, "reference-not-approved"
    if approved != have:
        print(f"NO ATTESTATION: the reference file's sha256 {have[:12]}… ≠ the owner-approved chainReferenceSha {approved[:12]}… "
              "(the reference or the constant changed: report, owner decision)"); return 1, "reference-not-approved"
    att = write_go(cur, ref_bytes)
    print(f"attestation written: {os.path.relpath(GO_FILE)} snapshotSha={att['snapshotSha'][:12]}… referenceSha={att['referenceSha'][:12]}… "
          f"nonce={att['nonce'][:8]}… mode={att['mode']} takenAt={att['takenAt']} (valid ≤ 60 s, single use)")
    return 0, None


if __name__ == "__main__":
    sys.exit(main())

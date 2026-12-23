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
import argparse, datetime, fcntl, fnmatch, hashlib, json, os, re, secrets, signal, socket, sys, time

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
WATCH_MAX_S = 20                                           # architect/AD: re-attest spacing during a live session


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
})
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


def fx_snapshot(r, tr, fx, light=False):
    params = []
    for p in range(0 if light else int(r.call("TrackFX_GetNumParams", tr, fx))):   # AD CW-1: no param scan in light mode
        params.append({"name": _out(r.call("TrackFX_GetParamName", tr, fx, p, "", 256), 4),
                       "norm": r.call("TrackFX_GetParamNormalized", tr, fx, p),
                       "text": _out(r.call("TrackFX_GetFormattedParamValue", tr, fx, p, "", 256), 4)})
    return {"name": _out(r.call("TrackFX_GetFXName", tr, fx, "", 512), 3),
            "enabled": bool(r.call("TrackFX_GetEnabled", tr, fx)),
            "offline": bool(r.call("TrackFX_GetOffline", tr, fx)), **({} if light else {"params": params})}


class Unreadable(Exception):
    pass


def track_snapshot(r, tr, master=False, light=False):
    t = {"name": _out(r.call("GetTrackName", tr, "", 512), 2)}
    for k in ("D_VOL", "D_PAN", "B_MUTE", "B_PHASE", "I_SOLO", "I_FXEN", "I_NCHAN", "B_MAINSEND", "C_MAINSEND_OFFS",
              "C_MAINSEND_NCH", "D_DUALPANL", "D_DUALPANR", "I_PANMODE", "I_RECINPUT", "I_RECARM", "I_RECMON"):
        t[k] = r.call("GetMediaTrackInfo_Value", tr, k)
    routes = {}
    for cat, label in ((-1, "receives"), (0, "sends"), (1, "hwout")):
        lst = []
        for i in range(int(r.call("GetTrackNumSends", tr, cat))):
            lst.append({k: r.call("GetTrackSendInfo_Value", tr, cat, i, k)
                        for k in ("D_VOL", "D_PAN", "B_MUTE", "B_PHASE", "B_MONO", "I_SENDMODE", "I_SRCCHAN", "I_DSTCHAN")})
        routes[label] = lst
    t["routing"] = routes
    t["fx"] = [fx_snapshot(r, tr, fx, light) for fx in range(int(r.call("TrackFX_GetCount", tr)))]
    if master:   # monitoring FX live on the master, outside the project chunk (AD G-1)
        t["monitorFx"] = [fx_snapshot(r, tr, MONITOR_FX + i, light) for i in range(int(r.call("TrackFX_GetRecCount", tr)))]
    if light:    # AD §46 CW-1: no chunk read while einmessen plays (plugin serialisation → CPU spike → dropouts)
        return t
    res = r.call("GetTrackStateChunk", tr, "", CHUNK_MAX, False)
    chunk = _out(res, 2)
    # AD (a): an empty/truncated chunk would hide a bypassed ReaVerb (FILELDR) and match an equally empty reference
    if not (isinstance(res, (list, tuple)) and res[0] and isinstance(chunk, str) and chunk.lstrip().startswith("<TRACK")
            and chunk.rstrip().endswith(">") and len(chunk) < CHUNK_MAX - 1):
        raise Unreadable(f"track {t['name']!r}: state chunk unreadable or truncated")
    # No separate FILELDR field (AD, challenges.md §13, option a): the ReaVerb state is encoded in the chunk, so a text search
    # finds nothing; ReaVerb changes are caught by chunkSha256 and fx[].enabled/params, fail-safe.
    t["chunkSha256"] = hashlib.sha256(chunk.encode()).hexdigest()
    return t


# AD §46 CW-6: the light set reads ONLY what changes level or path (≈ 100 round trips instead of ≈ 400): per track
# D_VOL/B_MUTE/B_PHASE/I_FXEN, per FX enabled/offline (no names, no params), sends/receives/hw outs D_VOL/B_MUTE, master D_VOL,
# monitoring-FX count + enabled, play state, the audio device. FX parameters stay with the full check (while silent).
LIGHT_TRACK = ("D_VOL", "B_MUTE", "B_PHASE", "I_FXEN")
LIGHT_SEND = ("D_VOL", "B_MUTE")
ROUTE_CATS = ((-1, "receives"), (0, "sends"), (1, "hwout"))


def light_track(r, tr):
    t = {k: r.call("GetMediaTrackInfo_Value", tr, k) for k in LIGHT_TRACK}
    t["fx"] = [{"enabled": bool(r.call("TrackFX_GetEnabled", tr, fx)), "offline": bool(r.call("TrackFX_GetOffline", tr, fx))}
               for fx in range(int(r.call("TrackFX_GetCount", tr)))]
    t["routing"] = {label: [{k: r.call("GetTrackSendInfo_Value", tr, cat, i, k) for k in LIGHT_SEND}
                            for i in range(int(r.call("GetTrackNumSends", tr, cat)))] for cat, label in ROUTE_CATS}
    return t


def light_snapshot(r):
    m = r.call("GetMasterTrack", 0)
    s = {"takenAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"), "playState": r.call("GetPlayState"),
         "audioDevice": {k: _out(r.call("GetAudioDeviceInfo", k, "", 512), 2) for k in AUDIO_INFO},
         "master": {"D_VOL": r.call("GetMediaTrackInfo_Value", m, "D_VOL"),
                    "monitorFx": [{"enabled": bool(r.call("TrackFX_GetEnabled", m, MONITOR_FX + i))}
                                  for i in range(int(r.call("TrackFX_GetRecCount", m)))]},
         "tracks": [light_track(r, r.call("GetTrack", 0, i)) for i in range(int(r.call("CountTracks", 0)))]}
    return s


def light_view(snap):
    """The reference projected onto exactly the light set (CW-6). Never mutates `snap`."""
    def tr(t):
        return {**{k: t[k] for k in LIGHT_TRACK},
                "fx": [{"enabled": fx["enabled"], "offline": fx["offline"]} for fx in t.get("fx", [])],
                "routing": {label: [{k: x[k] for k in LIGHT_SEND} for x in t.get("routing", {}).get(label, [])] for _, label in ROUTE_CATS}}
    m = snap["master"]
    return {"takenAt": snap.get("takenAt"), "playState": snap.get("playState"), "audioDevice": snap.get("audioDevice"),
            "master": {"D_VOL": m["D_VOL"], "monitorFx": [{"enabled": fx["enabled"]} for fx in m.get("monitorFx", [])]},
            "tracks": [tr(t) for t in snap["tracks"]]}


def snapshot(r, light=False):
    s = {"takenAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
         "reaper": r.call("GetAppVersion"), "playState": r.call("GetPlayState"),
         "audioDevice": {k: _out(r.call("GetAudioDeviceInfo", k, "", 512), 2) for k in AUDIO_INFO},
         "master": track_snapshot(r, r.call("GetMasterTrack", 0), master=True, light=light), "tracks": []}
    for i in range(int(r.call("CountTracks", 0))):
        s["tracks"].append(track_snapshot(r, r.call("GetTrack", 0, i), light=light))
    return s


META = ("takenAt", "takenBy", "approvedByOwner", "authorisedVia", "approvalNote")


def diff(ref, cur, path=""):
    """List of differences (path, reference, current); metadata and EXEMPT paths excluded."""
    out = []
    if path and any(fnmatch.fnmatchcase(path, p) for p in EXEMPT):
        return out
    if isinstance(ref, dict) and isinstance(cur, dict):
        for k in sorted(set(ref) | set(cur)):
            if not path and k in META:
                continue
            out += diff(ref.get(k), cur.get(k), f"{path}.{k}" if path else k)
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


def write_go(cur, reference_bytes, mode="full"):
    # unique tmp name per writer: two concurrent checks never share a .tmp path (AD CW-5)
    """The attestation for exactly this snapshot. snapshotSha covers the whole snapshot incl. its takenAt, so every
    check yields a new, single-use attestation; referenceSha = sha256 of the reference file's bytes."""
    att = {"source": "chain-check", "verdict": "GO", "snapshotSha": _sha(cur), "takenAt": cur["takenAt"],
           "referenceSha": _sha(reference_bytes), "nonce": secrets.token_hex(16),   # architect: single use is keyed on the nonce
           "mode": mode}   # AD §46 CW-3: only 'full' (silent, complete) may START a program above −35; 'light' only follows up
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
    assert not any("Set" in n for n in READ_ONLY)
    # the GO file is never written outside tests/live/out/ and never under local/
    assert os.path.dirname(GO_FILE).endswith(os.path.join("tests", "live", "out")), GO_FILE
    assert os.sep + "local" + os.sep not in GO_FILE
    a, b = {"takenAt": "t1", "x": 1}, {"takenAt": "t2", "x": 1}
    assert _sha(a) != _sha(b), "two snapshots of the same state get different snapshotSha"
    assert secrets.token_hex(16) != secrets.token_hex(16), "nonce is random per snapshot"
    snap = {"takenAt": "t", "playState": 0, "audioDevice": {"SRATE": "48000"},
            "master": {"name": "m", "D_VOL": 1.0, "chunkSha256": "x", "fx": [{"name": "f", "enabled": True, "offline": False, "params": [1]}],
                       "monitorFx": [{"name": "g", "enabled": True, "offline": False, "params": [2]}]},
            "tracks": [{"name": "a", "D_VOL": 0.5, "B_MUTE": 0, "B_PHASE": 0, "I_FXEN": 1, "D_PAN": 0.3, "chunkSha256": "y",
                        "fx": [{"name": "h", "enabled": False, "offline": False, "params": [3]}],
                        "routing": {"receives": [], "sends": [{"D_VOL": 1, "B_MUTE": 0, "D_PAN": 0}], "hwout": []}}]}
    lv = light_view(snap)
    assert set(lv["tracks"][0]) == {"D_VOL", "B_MUTE", "B_PHASE", "I_FXEN", "fx", "routing"}, lv["tracks"][0].keys()
    assert lv["tracks"][0]["fx"] == [{"enabled": False, "offline": False}] and lv["master"] == {"D_VOL": 1.0, "monitorFx": [{"enabled": True}]}
    assert lv["tracks"][0]["routing"]["sends"] == [{"D_VOL": 1, "B_MUTE": 0}], "sends: only D_VOL/B_MUTE"
    assert "chunkSha256" in snap["tracks"][0] and "D_PAN" in snap["tracks"][0], "light_view does not mutate the reference"
    assert os.path.dirname(LOCK_FILE) == os.path.dirname(GO_FILE), "the watch lock lives next to the GO file"
    print(f"selftest ok: {len(READ_ONLY)} read-only names allowed, {len(bad)} unsafe names refused; GO file path ok; no connection made")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--selftest", action="store_true"); g.add_argument("--reference", action="store_true")
    g.add_argument("--check", action="store_true")
    g.add_argument("--watch", type=float, metavar="SECONDS",
                   help=f"live session, while einmessen may play: a LIGHT check every SECONDS start-to-start (≤ {WATCH_MAX_S}) until "
                        "Ctrl-C/SIGTERM/SIGHUP; each GO writes a fresh 'light' attestation (AD §46 CW-1/CW-4). Full checks only via --check")
    ap.add_argument("--force", action="store_true", help="overwrite an existing reference (owner decision only)")
    ap.add_argument("--light", action="store_true", help="with --check: a single light check (AD §46 CW-1), mode 'light'; --watch is always light")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.watch is not None:
        if not 1 <= a.watch <= WATCH_MAX_S:
            print(f"--watch must be 1…{WATCH_MAX_S} s"); return 2
        return watch(a.watch)
    if a.check:
        return run_check(light=a.light)
    if a.light:
        print("--light only with --check or --watch"); return 2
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


LOCK_FILE = os.path.join(HERE, "out", ".chain-check.lock")


class _Stop(BaseException):   # never swallowed by run_check()'s "can't read" handler (SIGTERM mid-check must stop)
    pass


def _raise_stop(signum, frame):
    raise _Stop(signum)


def watch(period):
    """AD §46: a LIGHT check (no chunk read, no FX param scan) every `period` s, measured start-to-start (CW-4); the
    attestation is removed on Ctrl-C, SIGTERM and SIGHUP (CW-5); a single instance via an exclusive flock (CW-5)."""
    os.makedirs(os.path.dirname(LOCK_FILE), exist_ok=True)
    lock = open(LOCK_FILE, "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("another chain-check watcher is running (lock held) → not starting a second one"); return 2
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, _raise_stop)
    try:
        while True:
            t0 = time.monotonic()
            rc = run_check(light=True)
            took = time.monotonic() - t0
            print(f"[watch] {datetime.datetime.now().astimezone().isoformat(timespec='seconds')} light exit {rc} ({took:.1f} s)", flush=True)
            if took > period:
                print(f"[watch] WARNING: the check took {took:.1f} s > the {period} s spacing", flush=True)
            time.sleep(max(0.0, period - took))            # start-to-start spacing (CW-4)
    except (KeyboardInterrupt, _Stop):
        clear_go(); print("[watch] stopped; attestation removed"); return 0
    finally:
        try:
            fcntl.flock(lock, fcntl.LOCK_UN)
        finally:
            lock.close()


def run_check(light=False):
    """Read-only check against the reference. Exit 0 = GO (+ attestation), 1 = NO-GO, 2 = can't read / no reference.
    light=True (AD §46 CW-1, during playback): no chunk read and no FX param scan, compared with the matching reference subset."""
    clear_go()                                             # a stale attestation never survives a new check
    if not os.path.exists(REFERENCE):
        print("no reference snapshot → no-go"); return 2
    try:
        r = ReadOnlyReaper()
        try:
            cur = light_snapshot(r) if light else snapshot(r)
        finally:
            r.close()
    except Exception as e:                                 # can't read → no sound (CLAUDE.md)
        print(f"NO-GO: REAPER state can't be read: {type(e).__name__}: {e}"); return 2
    if cur["playState"] != 0:                              # AD G-1: transport must be stopped
        print(f"NO-GO: REAPER is not stopped (GetPlayState = {cur['playState']})"); return 1
    with open(REFERENCE, "rb") as fh:
        ref_bytes = fh.read()
    ref = json.loads(ref_bytes)
    d = diff(light_view(ref) if light else ref, cur)
    if d:
        print(f"NO-GO{' (light)' if light else ''}: {len(d)} difference(s) from the reference of {ref.get('takenAt')} "
              f"(taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')}):")
        for path, x, y in d[:50]:
            print(f"  {path}: {x!r} → {y!r}")
        return 1
    print(f"GO{' (light)' if light else ''}: chain identical to the reference of {ref.get('takenAt')} ({len(cur['tracks'])} tracks); "
          f"reference taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')} (name this in the live report)")
    approved, have = approved_reference_sha(), _sha(ref_bytes)
    if approved is None:
        print("NO ATTESTATION: chainReferenceSha is not set in src/engine/io/safety-policy.js (owner decision + AD review)"); return 1
    if approved != have:
        print(f"NO ATTESTATION: the reference file's sha256 {have[:12]}… ≠ the owner-approved chainReferenceSha {approved[:12]}… "
              "(the reference or the constant changed: report, owner decision)"); return 1
    att = write_go(cur, ref_bytes, "light" if light else "full")
    print(f"attestation written: {os.path.relpath(GO_FILE)} snapshotSha={att['snapshotSha'][:12]}… referenceSha={att['referenceSha'][:12]}… "
          f"nonce={att['nonce'][:8]}… mode={att['mode']} takenAt={att['takenAt']} (valid ≤ 60 s, single use)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

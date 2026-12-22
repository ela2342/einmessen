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
import argparse, datetime, fnmatch, hashlib, json, os, re, socket, sys

HOST, PORT = "127.0.0.1", 2306           # reapy server inside REAPER (rew-api scripts/reaper.py), never the web interface
HERE = os.path.dirname(os.path.abspath(__file__))
REFERENCE = os.path.join(HERE, "reference", "chain_reference.json")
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
    t["fx"] = [fx_snapshot(r, tr, fx) for fx in range(int(r.call("TrackFX_GetCount", tr)))]
    if master:   # monitoring FX live on the master, outside the project chunk (AD G-1)
        t["monitorFx"] = [fx_snapshot(r, tr, MONITOR_FX + i) for i in range(int(r.call("TrackFX_GetRecCount", tr)))]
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


def snapshot(r):
    s = {"takenAt": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
         "reaper": r.call("GetAppVersion"), "playState": r.call("GetPlayState"),
         "audioDevice": {k: _out(r.call("GetAudioDeviceInfo", k, "", 512), 2) for k in AUDIO_INFO},
         "master": track_snapshot(r, r.call("GetMasterTrack", 0), master=True), "tracks": []}
    for i in range(int(r.call("CountTracks", 0))):
        s["tracks"].append(track_snapshot(r, r.call("GetTrack", 0, i)))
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
    print(f"selftest ok: {len(READ_ONLY)} read-only names allowed, {len(bad)} unsafe names refused; no connection made")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--selftest", action="store_true"); g.add_argument("--reference", action="store_true")
    g.add_argument("--check", action="store_true")
    ap.add_argument("--force", action="store_true", help="overwrite an existing reference (owner decision only)")
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if a.reference and os.path.exists(REFERENCE) and not a.force:
        print(f"reference exists: {REFERENCE}; refusing to overwrite (owner decision, --force)"); return 2
    if a.check and not os.path.exists(REFERENCE):
        print("no reference snapshot → no-go"); return 2
    try:
        r = ReadOnlyReaper()
        try:
            cur = snapshot(r)
        finally:
            r.close()
    except Exception as e:                                 # can't read → no sound (CLAUDE.md)
        print(f"NO-GO: REAPER state can't be read: {type(e).__name__}: {e}"); return 2
    if cur["playState"] != 0:                              # AD G-1: transport must be stopped
        print(f"NO-GO: REAPER is not stopped (GetPlayState = {cur['playState']})"); return 1
    if a.reference:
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
    with open(REFERENCE, encoding="utf-8") as fh:
        ref = json.load(fh)
    d = diff(ref, cur)
    if d:
        print(f"NO-GO: {len(d)} difference(s) from the reference of {ref.get('takenAt')} "
              f"(taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')}):")
        for p, x, y in d[:50]:
            print(f"  {p}: {x!r} → {y!r}")
        return 1
    print(f"GO: chain identical to the reference of {ref.get('takenAt')} ({len(cur['tracks'])} tracks); "
          f"reference taken by {ref.get('takenBy')}, approvedByOwner={ref.get('approvedByOwner')} (name this in the live report)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

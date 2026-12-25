#!/usr/bin/env python3
"""Read-only REW client for the SLM comparison rig (team-lead task 2026-12-25; RE-3 exception, AD review requested).

    python3 -I tests/live/slm_compare/rew_read.py --selftest       # offline: only the whitelisted GETs can be built
    python3 -I tests/live/slm_compare/rew_read.py --probe          # one GET of each whitelisted path (diagnosis)

Safety design (the same pattern as the existing one-GET REW tool in tests/live/):
  - stdlib only (http.client); method and path are constants checked against WHITELIST (and a pattern) before a byte is
    sent. Only GET; no body, no query string, no headers beyond Host/Accept, no redirects followed, 2 s timeout,
    127.0.0.1/localhost only.
  - nothing that sets, starts or plays: there is no POST/PUT/DELETE anywhere in this file outside the selftest's refusal
    list. The SPL meter's command, configuration writes and subscribe are never built. If REW's meter isn't open, the
    rig reports that; it never opens or starts it.
  - polled: only /spl-meter/1/levels (≤ 5 Hz, the rig server rate-limits and the page backs off); the rest once per session.
"""
import http.client, json, re, sys, time

HOST, PORT = "127.0.0.1", 4735
POLLED = "/spl-meter/1/levels"
SESSION_READS = ("/spl-meter/1/configuration", "/audio/input-cal", "/audio/driver", "/audio/java/input-device",
                 "/audio/java/input-channel", "/audio/samplerate")
WHITELIST = frozenset({("GET", "/spl-meter/commands"), ("GET", "/spl-meter/weightings"), ("GET", "/spl-meter/filters"),
                       ("GET", "/spl-meter/1/levels"), ("GET", "/spl-meter/1/configuration"), ("GET", "/audio/input-cal"),
                       ("GET", "/audio/driver"), ("GET", "/audio/java/input-device"), ("GET", "/audio/java/input-channel"),
                       ("GET", "/audio/samplerate")})
_PATH_RE = re.compile(r"^/(spl-meter/(commands|weightings|filters|1/levels|1/configuration)"
                      r"|audio/(input-cal|driver|samplerate|java/input-device|java/input-channel))$")


def build(method, path):
    """→ (method, path, headers); PermissionError for anything but a whitelisted read-only GET."""
    if method != "GET" or (method, path) not in WHITELIST or not _PATH_RE.match(path):
        raise PermissionError(f"refused: {method} {path} is not a whitelisted read-only GET")
    return method, path, {"Accept": "application/json"}


def get(path, host=HOST, port=PORT, timeout=2.0):
    """One whitelisted GET → {ok, status, body (parsed JSON or None), error, tSentMs, tRecvMs}. Never raises on I/O."""
    method, p, headers = build("GET", path)
    if host not in ("127.0.0.1", "localhost"):
        raise PermissionError(f"refused: host {host} (127.0.0.1 only)")
    t0 = time.time() * 1e3
    try:
        c = http.client.HTTPConnection(host, port, timeout=timeout)
        c.request(method, p, headers=headers)
        r = c.getresponse()
        raw = r.read(1 << 20)
        c.close()
    except OSError as e:
        return {"ok": False, "status": None, "body": None, "error": f"unreachable: {e}", "tSentMs": t0, "tRecvMs": time.time() * 1e3}
    t1 = time.time() * 1e3
    try:
        body = json.loads(raw) if raw else None
    except ValueError:
        return {"ok": False, "status": r.status, "body": None, "error": f"not JSON: {raw[:200]!r}", "tSentMs": t0, "tRecvMs": t1}
    return {"ok": r.status == 200, "status": r.status, "body": body, "error": None if r.status == 200 else f"HTTP {r.status}",
            "tSentMs": t0, "tRecvMs": t1}


def selftest():
    for ok in sorted(WHITELIST):
        assert build(*ok)[0] == "GET", ok
    assert build("GET", POLLED) and all(build("GET", p) for p in SESSION_READS)
    for bad in [("POST", "/spl-meter/1/command"), ("PUT", "/spl-meter/1/configuration"), ("POST", "/spl-meter/1/configuration"),
                ("POST", "/spl-meter/1/subscribe"), ("PUT", "/audio/input-cal"), ("GET", "/spl-meter/1/levels?x=1"),
                ("GET", "/spl-meter/2/levels"), ("GET", "/generator/command"), ("GET", "/measurements"),
                ("DELETE", "/spl-meter/1/levels"), ("get", "/spl-meter/1/levels"), ("GET", "/spl-meter/1/../command"),
                ("GET", "/spl-meter/1/levels#x"), ("GET", "/audio/java/input-devices"), ("GET", "//spl-meter/1/levels")]:
        try:
            build(*bad)
        except PermissionError:
            continue
        raise AssertionError(f"not refused: {bad}")
    try:
        get(POLLED, host="10.0.0.1")
    except PermissionError:
        pass
    else:
        raise AssertionError("non-local host not refused")
    print(f"selftest OK: {len(WHITELIST)} read-only GETs, everything else refused")
    return 0


def probe():
    out = {p: get(p) for _, p in sorted(WHITELIST)}
    print(json.dumps(out, indent=1))
    return 0 if any(v["ok"] for v in out.values()) else 2


if __name__ == "__main__":
    sys.exit(selftest() if "--selftest" in sys.argv else probe() if "--probe" in sys.argv else (print(__doc__) or 1))

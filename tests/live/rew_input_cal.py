#!/usr/bin/env python3
"""Read-only: ONE GET of REW's input calibration configuration (AE request for E-80 σ, 2026-12-23).

    python3 -I tests/live/rew_input_cal.py --selftest     # offline: proves only the whitelisted GET can be built
    python3 -I tests/live/rew_input_cal.py                # the single request (only after AD review + team-lead OK)

STATUS: written 2026-12-23 by the QE; **AD review pending (spirit of D-020)**; not yet run.
Safety design (same spirit as chain_snapshot.py):
  - stdlib only (http.client); no REW client code, no rew.py.
  - exactly one request per invocation, method and path are constants checked against WHITELIST before a byte is sent:
    GET /audio/input-cal (the endpoint also has a PUT; it is never built). No body, no query string, no headers beyond
    Host/Accept, no redirects followed, 3 s timeout, 127.0.0.1:4735 only.
  - prints the JSON as received; exit 0 = read, 2 = REW not reachable / refused / not JSON (then: report, nothing else).
"""
import http.client, json, sys

HOST, PORT = "127.0.0.1", 4735
WHITELIST = frozenset({("GET", "/audio/input-cal")})
REQUEST = ("GET", "/audio/input-cal")


def build(method, path):
    if (method, path) not in WHITELIST or method != "GET" or "?" in path or "#" in path:
        raise PermissionError(f"refused: {method} {path} is not the whitelisted read-only GET")
    return method, path, {"Accept": "application/json"}


def selftest():
    assert build(*REQUEST)[0] == "GET"
    for bad in [("PUT", "/audio/input-cal"), ("POST", "/audio/input-cal"), ("GET", "/audio/input-cal?x=1"),
                ("GET", "/measurements"), ("DELETE", "/audio/input-cal"), ("get", "/audio/input-cal")]:
        try:
            build(*bad)
        except PermissionError:
            continue
        raise AssertionError(f"not refused: {bad}")
    print("selftest OK: only GET /audio/input-cal can be built")
    return 0


def main():
    if "--selftest" in sys.argv:
        return selftest()
    method, path, headers = build(*REQUEST)
    try:
        c = http.client.HTTPConnection(HOST, PORT, timeout=3)
        c.request(method, path, headers=headers)
        r = c.getresponse()
        body = r.read(1 << 20)
        c.close()
    except OSError as e:
        print(f"REW not reachable on {HOST}:{PORT}: {e}")
        return 2
    if r.status != 200:
        print(f"REW answered HTTP {r.status}: {body[:300]!r}")
        return 2
    try:
        data = json.loads(body)
    except ValueError:
        print(f"not JSON: {body[:300]!r}")
        return 2
    print(json.dumps(data, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

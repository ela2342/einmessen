"""D-068 route pin for AGENT live runs (team lead, 2026-12-25): with the product's fixed output lock gone (BUG-112), an agent
run on the owner's rig may only play to her approved route (the output that goes through her DAW's attenuation, never a
direct interface output). This compares the page's opened output (the ROUTE line of tests/live/preflight_page.js) with the
approved route in git-ignored local data. READ-ONLY. GO only on an exact match; a missing file, a missing field or any
difference is NO-GO. Her device names never appear in committed code: they live only in the private file.

    python3 -I tests/live/route_pin.py 'ROUTE {"status":"open","deviceId":"…","label":"…","maxOutChannels":16}'
    python3 -I tests/live/route_pin.py --selftest

Approved-route file: $EINMESSEN_APPROVED_ROUTE, else tests/fixtures/private/approved-route.json (git-ignored), written by
the owner or worker-engine, never by an agent:  {"outputLabel": "<exact label>", "maxOutChannels": <n>,
"outputDeviceId": "<optional: the browser profile's device id>"}. Exit 0 = GO, 1 = NO-GO, 2 = usage.
"""
import json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT = os.path.join(ROOT, "tests", "fixtures", "private", "approved-route.json")


def load_approved(path=None):
    path = path or os.environ.get("EINMESSEN_APPROVED_ROUTE") or DEFAULT
    if not os.path.exists(path):
        return None, f"no approved route at {path} (the owner or worker-engine provides it; agents never write it)"
    try:
        with open(path) as f:
            a = json.load(f)
    except Exception as e:                                       # unreadable = NO-GO, never a default
        return None, f"approved route unreadable: {type(e).__name__}"
    if not isinstance(a, dict) or not isinstance(a.get("outputLabel"), str) or not a["outputLabel"].strip():
        return None, "approved route has no outputLabel"
    if not isinstance(a.get("maxOutChannels"), int):
        return None, "approved route has no integer maxOutChannels"
    return a, None


def parse_route(line):
    s = line.strip()
    if s.startswith("ROUTE "):
        s = s[6:]
    r = json.loads(s)
    if not isinstance(r, dict):
        raise ValueError("ROUTE is not an object")
    return r


def verdict(route, approved):
    """→ (go: bool, reasons: list[str]). Exact matches only."""
    why = []
    if route.get("status") != "open":
        why.append(f"audio not open (status {route.get('status')!r})")
    if route.get("label") != approved["outputLabel"]:
        why.append("output label differs from the approved route")
    if route.get("maxOutChannels") != approved["maxOutChannels"]:
        why.append(f"channel count {route.get('maxOutChannels')!r} differs from the approved {approved['maxOutChannels']}")
    if approved.get("outputDeviceId") is not None and route.get("deviceId") != approved["outputDeviceId"]:
        why.append("output device id differs from the approved route")
    return (not why), why


def selftest():
    a = {"outputLabel": "Example Virtual 16ch", "maxOutChannels": 16, "outputDeviceId": "abc"}
    ok = {"status": "open", "deviceId": "abc", "label": "Example Virtual 16ch", "maxOutChannels": 16}
    assert verdict(ok, a)[0]
    for k, v in (("label", "Example Interface"), ("label", "Example Virtual 16ch "), ("maxOutChannels", 8), ("deviceId", "xyz"),
                 ("status", "closed"), ("label", None)):
        assert not verdict({**ok, k: v}, a)[0], (k, v)
    assert verdict({**ok, "deviceId": "other"}, {k: v for k, v in a.items() if k != "outputDeviceId"})[0]
    assert load_approved("/nonexistent/approved.json")[0] is None
    print("selftest OK: exact label + channel count (+ device id when given); anything else NO-GO")


def main(argv):
    if argv[:1] == ["--selftest"]:
        selftest(); return 0
    if len(argv) != 1:
        print(__doc__, file=sys.stderr); return 2
    approved, err = load_approved()
    if err:
        print(f"NO-GO  route pin: {err}"); return 1
    try:
        route = parse_route(argv[0])
    except Exception as e:
        print(f"NO-GO  route pin: ROUTE line unreadable ({type(e).__name__})"); return 1
    go, why = verdict(route, approved)
    print(("GO     route pin: the opened output is the owner's approved route" if go else "NO-GO  route pin: " + "; ".join(why)))
    return 0 if go else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

"""Machine-wide test semaphore: six slots, so at most six test commands run at once on this machine (owner: 18 cores).

    tests/slot.sh node --test tests/unit/foo.test.js     # one slot (waits for a free one); ≤ 4 node processes inside
    tests/slot.sh --heavy node tests/run.js              # 3 slots + the tiers lock (full tiers: owner's request or CI)
    tests/slot.sh --quiet tests/e2e/clean_gate.sh …      # ALL slots + the tiers lock: timing-sensitive page rehearsals
    tests/slot.sh --status                               # who holds what

--quiet drains the machine: while it waits or runs, no new command starts (single or heavy); the running ones finish,
then it takes every slot. Use it only for rehearsals whose timing matters (loopback, the gate heartbeat).

Slots are flock()ed files /tmp/einmessen-test-slot.{1..6}; the --quiet drain marker is /tmp/einmessen-test-slot.quiet
(also flock()ed). The kernel releases them when the process dies, so a crashed run never leaves a stale slot or marker.
The holder line (name, pid, command) is written into the file for --status. --heavy and --quiet take
/tmp/einmessen-tiers.lock first (mkdir + owner file) and remove it afterwards only if the owner is still us.
Name: $EINMESSEN_AGENT, else $USER.
"""
import fcntl, os, signal, subprocess, sys, time

N_SLOTS, HEAVY_SLOTS = 6, 3
PREFIX = os.environ.get("EINMESSEN_SLOT_PREFIX", "/tmp/einmessen-test-slot")     # prefix override only for self-tests
SLOTS = [f"{PREFIX}.{i}" for i in range(1, N_SLOTS + 1)]
QUIET = f"{PREFIX}.quiet"
TIERS = os.environ.get("EINMESSEN_TIERS_LOCK", "/tmp/einmessen-tiers.lock")   # override only for self-tests
POLL_S = 2.0
NAME = os.environ.get("EINMESSEN_AGENT") or os.environ.get("USER") or "unknown"


def holder(path):
    """→ the holder line of a slot (or the quiet marker), or None if it is free."""
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o666)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.flock(fd, fcntl.LOCK_UN)
        return None
    except BlockingIOError:
        with open(path) as f:
            return f.read().strip() or "(holder unknown)"
    finally:
        os.close(fd)


def tiers_owner():
    try:
        with open(os.path.join(TIERS, "owner")) as f:
            return f.read().strip() or "(no owner)"
    except FileNotFoundError:
        return "(dir without owner)" if os.path.isdir(TIERS) else None


def status():
    for p in SLOTS:
        print(f"{p}: {holder(p) or 'free'}")
    q = holder(QUIET)
    print(f"{QUIET}: {('draining for ' + q) if q else 'free'}")
    print(f"{TIERS}: {tiers_owner() or 'free'}")


def try_take(path, cmd):
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o666)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd); return None
    os.ftruncate(fd, 0)
    os.write(fd, f"{NAME} pid {os.getpid()} since {time.strftime('%H:%M:%S')}: {' '.join(cmd)[:160]}\n".encode())
    return fd


def waiting(what):
    held = "; ".join(f"slot {i + 1}: {h}" for i, p in enumerate(SLOTS) if (h := holder(p)))
    q, t = holder(QUIET), tiers_owner()
    print(f"slot: {NAME} waiting for {what} — {held or 'all slots free'}" + (f"; draining for: {q}" if q else "") +
          (f"; tiers lock: {t}" if t else ""), file=sys.stderr, flush=True)


def take_tiers(cmd, last):
    while True:
        try:
            os.mkdir(TIERS)
            with open(os.path.join(TIERS, "owner"), "w") as f:
                f.write(NAME + "\n")
            return last
        except FileExistsError:
            if time.time() - last > 60:
                waiting("the tiers lock"); last = time.time()
            time.sleep(POLL_S)


def acquire(mode, cmd):
    """mode 'single' | 'heavy' | 'quiet' → (fds to hold, took_tiers)."""
    last = 0.0
    if mode == "single":
        while True:
            if holder(QUIET) is None:                  # a --quiet run is draining the machine: start nothing new
                for p in SLOTS:
                    fd = try_take(p, cmd)
                    if fd is not None:
                        return [fd], False
            if time.time() - last > 60:
                waiting("a free slot"); last = time.time()
            time.sleep(POLL_S)
    # heavy / quiet: the tiers lock FIRST, then the slots. A waiter never sits on slots while it waits for the tiers lock
    # (that would stall every single test); holding the tiers lock while collecting slots only blocks other heavy/quiet runs.
    last = take_tiers(cmd, last)
    want = HEAVY_SLOTS if mode == "heavy" else N_SLOTS
    marker, slots = [], []
    try:
        if mode == "quiet":                             # we hold the tiers lock, so no other quiet run holds the marker
            while not marker:
                q = try_take(QUIET, cmd)
                if q is not None:
                    marker.append(q)
                else:
                    time.sleep(POLL_S)
        while True:
            if mode == "quiet" or holder(QUIET) is None:
                for p in SLOTS:
                    if len(slots) >= want:
                        break
                    fd = try_take(p, cmd)
                    if fd is not None:
                        slots.append(fd)
            if len(slots) >= want:
                return marker + slots, True
            if time.time() - last > 60:
                waiting(f"{want} slots ({len(slots)} held)"); last = time.time()
            time.sleep(POLL_S)
    except BaseException:
        release_tiers()
        for fd in marker + slots:
            os.close(fd)
        raise


def release_tiers():
    if tiers_owner() == NAME:
        os.remove(os.path.join(TIERS, "owner")); os.rmdir(TIERS)


def main(argv):
    mode = "single"
    if argv[:1] == ["--status"]:
        status(); return 0
    if argv[:1] in (["--heavy"], ["--quiet"]):
        mode, argv = argv[0][2:], argv[1:]
    if not argv or argv[0].startswith("--"):
        print(__doc__, file=sys.stderr); return 2
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))   # while waiting: exit cleanly (releases the tiers lock)
    fds, took = acquire(mode, argv)
    what = {"single": "a slot", "heavy": f"{HEAVY_SLOTS} slots + tiers lock", "quiet": "ALL slots + tiers lock (quiet)"}[mode]
    print(f"slot: {NAME} holds {what}: {' '.join(argv)[:120]}", file=sys.stderr, flush=True)
    child = None

    def fwd(sig, _frm):
        if child and child.poll() is None:
            child.send_signal(sig)
    for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(s, fwd)
    try:
        child = subprocess.Popen(argv, pass_fds=())
        while True:
            try:
                return child.wait()
            except InterruptedError:
                continue
    finally:
        if took:
            release_tiers()
        for fd in fds:
            os.close(fd)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

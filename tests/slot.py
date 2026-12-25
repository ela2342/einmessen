"""Machine-wide test semaphore: two slots, so at most two test commands run at once on this machine.

    tests/slot.sh node --test tests/unit/foo.test.js     # one slot (waits for a free one)
    tests/slot.sh --heavy node tests/run.js              # BOTH slots + the tiers lock (full tiers, page rehearsals)
    tests/slot.sh --status                               # who holds what

Slots are flock()ed files /tmp/einmessen-test-slot.{1,2}: the kernel releases them when the process dies, so a crashed
run never leaves a stale slot. The holder line (name, pid, command) is written into the slot file for --status.
--heavy also takes /tmp/einmessen-tiers.lock (mkdir + owner file, the existing convention) and removes it afterwards
only if the owner is still us. Name: $EINMESSEN_AGENT, else $USER.
"""
import fcntl, os, signal, subprocess, sys, time

SLOTS = [f"{os.environ.get('EINMESSEN_SLOT_PREFIX', '/tmp/einmessen-test-slot')}.{i}" for i in (1, 2)]   # prefix override only for self-tests
TIERS = os.environ.get("EINMESSEN_TIERS_LOCK", "/tmp/einmessen-tiers.lock")   # override only for self-tests
POLL_S = 2.0
NAME = os.environ.get("EINMESSEN_AGENT") or os.environ.get("USER") or "unknown"


def holder(path):
    """→ the holder line of a slot, or None if it is free."""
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
    held = "; ".join(f"slot {i + 1}: {holder(p) or 'free'}" for i, p in enumerate(SLOTS))
    t = tiers_owner()
    print(f"slot: {NAME} waiting for {what} — {held}" + (f"; tiers lock: {t}" if t else ""), file=sys.stderr, flush=True)


def acquire(heavy, cmd):
    """→ (slot fds, took_tiers)."""
    last = 0.0
    if not heavy:
        while True:
            for p in SLOTS:
                fd = try_take(p, cmd)
                if fd is not None:
                    return [fd], False
            if time.time() - last > 60:
                waiting("a free slot"); last = time.time()
            time.sleep(POLL_S)
    # tiers lock FIRST, then the slots: a heavy run waiting for the tiers lock must not sit on both slots meanwhile
    # (it would stall every single test while someone else's full tier runs). Holding the tiers lock while waiting for
    # slots only blocks other heavy runs; the single runs drain and free the slots.
    while True:
        try:
            os.mkdir(TIERS)
            with open(os.path.join(TIERS, "owner"), "w") as f:
                f.write(NAME + "\n")
            break
        except FileExistsError:
            if time.time() - last > 60:
                waiting("the tiers lock"); last = time.time()
            time.sleep(POLL_S)
    fds = []
    try:
        for p in SLOTS:                    # always in order 1 → 2
            while True:
                fd = try_take(p, cmd)
                if fd is not None:
                    fds.append(fd); break
                if time.time() - last > 60:
                    waiting("both slots"); last = time.time()
                time.sleep(POLL_S)
    except BaseException:
        release_tiers()
        for fd in fds:
            os.close(fd)
        raise
    return fds, True


def release_tiers():
    if tiers_owner() == NAME:
        os.remove(os.path.join(TIERS, "owner")); os.rmdir(TIERS)


def main(argv):
    heavy = False
    if argv[:1] == ["--status"]:
        status(); return 0
    if argv[:1] == ["--heavy"]:
        heavy, argv = True, argv[1:]
    if not argv or argv[0].startswith("--"):
        print(__doc__, file=sys.stderr); return 2
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))   # while waiting: exit cleanly (releases the tiers lock)
    fds, took = acquire(heavy, argv)
    print(f"slot: {NAME} holds {'both slots + tiers lock' if heavy else 'a slot'}: {' '.join(argv)[:120]}", file=sys.stderr, flush=True)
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

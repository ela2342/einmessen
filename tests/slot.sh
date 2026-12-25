#!/bin/sh
# Machine-wide test semaphore (6 slots; --heavy = 3 + tiers lock; --quiet = all + tiers lock, drains). See tests/slot.py.
# Usage: tests/slot.sh [--heavy|--quiet|--status] <command …>
exec python3 -I "$(dirname "$0")/slot.py" "$@"

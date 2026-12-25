#!/bin/sh
# Machine-wide test semaphore (2 slots). See tests/slot.py. Usage: tests/slot.sh [--heavy|--status] <command …>
exec python3 -I "$(dirname "$0")/slot.py" "$@"

#!/bin/bash
# Record oracle goldens for scenarios (PLAN.md Phase 4).
#
# Usage: tools/oracle/golden.sh [-j N] [-d REPLAYS_DIR] [name ...]
#   name = a scenario basename in REPLAYS_DIR (default tests/fixtures/replays;
#          default names: all of them).
#   -j N = run N oracle processes at once (default 4).
#
# For each scenario it runs harness.py --scenario into oracle-out/golden/<name>/
# and copies the results, with LF line ends, to tests/fixtures/golden/<name>/:
#   frames.txt  "flipIndex vtime hash"
#   audio.txt   "vtime call detail"
#   end.json    {"end", "flips", "vtime_end", "save_end"}
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
REPLAYS="$ROOT/tests/fixtures/replays"
GOLDEN="$ROOT/tests/fixtures/golden"
OUT="$ROOT/oracle-out/golden"

jobs=4
while [ $# -gt 0 ]; do
  case "$1" in
    -j) jobs="$2"; shift 2 ;;
    -d) REPLAYS="$(cd "$2" && pwd)"; shift 2 ;;
    *) break ;;
  esac
done

names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  for f in "$REPLAYS"/*.json; do names+=("$(basename "$f" .json)"); done
fi

one() {
  local name="$1"
  local out="$OUT/$name" dst="$GOLDEN/$name"
  rm -rf "$out"; mkdir -p "$out" "$dst"
  if ! "$HERE/run.sh" harness.py --out "$out" --scenario "$REPLAYS/$name.json" > "$out/stdout.txt" 2>&1; then
    echo "FAIL $name (see $out/stdout.txt)"; return 1
  fi
  tr -d '\r' < "$out/frames.txt" > "$dst/frames.txt"
  tr -d '\r' < "$out/audio.txt" > "$dst/audio.txt"
  python3 -I -c '
import json, sys
m = json.load(open(sys.argv[1]))
json.dump({"end": m["end"], "flips": m["flips"], "vtime_end": m["vtime_end"], "save_end": m["save_end"]},
          open(sys.argv[2], "w"), indent=1, sort_keys=True)
' "$out/meta.json" "$dst/end.json"
  echo "ok   $name $(tail -1 "$out/stdout.txt" | tr -d '\r')"
}
export -f one
export HERE OUT GOLDEN REPLAYS

printf '%s\n' "${names[@]}" | xargs -P "$jobs" -I{} bash -c 'one "$@"' _ {}

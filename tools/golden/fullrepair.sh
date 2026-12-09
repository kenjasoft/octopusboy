#!/bin/bash
# Repair the full run level by level (PLAN.md Phase 4 step 3): fullcheck.ts finds
# the first level whose plan dies (or runs out) in the full-run context; a search
# with the full-run base continues from 80 iterations before that point and
# writes tools/golden/plans/full-lvlNN.txt. After a death the search starts 40
# iterations before the first hp loss of that level, if that is earlier. Repeats until the run passes or a
# plan is missing. Usage: tools/golden/fullrepair.sh WORKERS
set -uo pipefail
cd "$(dirname "$0")/../.."
W="$1"; B="${BUDGET:-20000}"
for round in $(seq 1 40); do
  out=$(tools/golden/run.sh tools/golden/fullcheck.ts 2>&1)
  echo "$out" | grep -E "^level|^end"
  if echo "$out" | grep -q '^PASSED'; then echo "full run PASSED"; exit 0; fi
  line=$(echo "$out" | grep -E '^(FAIL|MISSING)' | head -1)
  [ -z "$line" ] && { echo "fullcheck gave no verdict"; exit 1; }
  set -- $line
  [ "$1" = MISSING ] && { echo "plan for level $2 missing"; exit 2; }
  lvl=$2; k=$3; name=$(printf 'lvl%02d' "$lvl")
  src="full-$name"; [ -f "tools/golden/plans/$src.txt" ] || src="$name"
  [ "$lvl" = 15 ] && { [ -f "tools/golden/plans/full-lvl15.txt" ] && src=full-lvl15 || src=lvl15-boss; }
  plen=$(( k > 81 ? k - 80 : 1 ))
  hit=${4:--1}
  [ "$hit" -ge 0 ] && [ $(( hit - 40 )) -lt "$plen" ] && plen=$(( hit > 41 ? hit - 40 : 1 ))
  obj=clear; [ "$lvl" = 15 ] && obj=boss
  echo "=== repair level $lvl from $src[0:$plen] (failed at $k)"
  tmp="tools/golden/plans/full-$name.txt"
  rm -f "${TMPDIR:-/tmp}"/ob-golden-tools/archive-full-full-$name.new-s*.json
  tools/golden/run.sh tools/golden/search.ts "$lvl" "$B" "$round" "$W" --full 1 --obj "$obj" --prefix "$src" --prefixlen "$plen" --out "full-$name.new" 2>&1 | grep -v '^  run .*archive' || true
  if [ -f "tools/golden/plans/full-$name.new.txt" ]; then mv "tools/golden/plans/full-$name.new.txt" "$tmp"; else echo "repair of level $lvl failed"; exit 3; fi
done

#!/bin/bash
# Level-clear searches with the route stages read from the maps (tools/golden/map.ts).
# Usage: tools/golden/search_all.sh WORKERS LEVEL...   (skips plans that exist)
# Each line: a search step; "--out NAME" names a stage plan, the next step resumes
# from it with --prefix. Budget per step: BUDGET (default 30000).
set -uo pipefail
cd "$(dirname "$0")/../.."
W="$1"; shift
B="${BUDGET:-30000}"
step() { # lvl out args...
  local lvl="$1" out="$2"; shift 2
  if [ -f "tools/golden/plans/$out.txt" ]; then echo "skip $out"; return 0; fi
  echo "=== $out: $*"
  tools/golden/run.sh tools/golden/search.ts "$lvl" "$B" 1 "$W" --out "$out" "$@" 2>&1 | grep -v '^  run .*archive'
  [ -f "tools/golden/plans/$out.txt" ]
}
for lvl in "$@"; do
  case "$lvl" in
    4) # stairs of air platforms on the right edge, then left on the top platform to the Finish
       step 4 lvl04-a1 --goal 2200,150,2342,225,2272,200 &&
       step 4 lvl04-a2 --prefix lvl04-a1 --goal 1950,110,2060,160,2000,156 &&
       step 4 lvl04-a --prefix lvl04-a2 --goal 1480,0,1600,90,1520,64 &&
       step 4 lvl04 --prefix lvl04-a --toward 1016,32 ;;
    7) # over the pit at columns 83-89, then the stair and the spring at column 109
       step 7 lvl07-a --goal 2900,300,3150,420,3000,380 --rbias 0.7 && step 7 lvl07 --prefix lvl07-a --toward 3488,200 ;;
    9) # gap at columns 30-32 into the corridor, right, up at the right end, left on the top walkway
       step 9 lvl09-a --goal 1150,200,1300,330,1220,300 &&
       step 9 lvl09-b --prefix lvl09-a --goal 1890,100,2260,170,2000,156 &&
       step 9 lvl09-c --prefix lvl09-b --goal 1160,40,1600,100,1200,92 &&
       step 9 lvl09 --prefix lvl09-c --toward 220,100 ;;
    11) # down through the floor holes to the corridor under the Finish room
       step 11 lvl11 --toward 1720,380 ;;
    15) # forced scroll; past x 2900 the camera runs at +4 to DEFEAT HIM; then the boss fight
       step 15 lvl15-a --goal 2900,-100,3500,480,3000,300 --rbias 0.7 && step 15 lvl15-boss --prefix lvl15-a --prefixlen 1664 --obj boss --rbias 0.7 ;;
    # Feature searches (tools/golden/objectives.ts), seeded with the level's clear trajectory.
    f1) step 1 lvl01-allcoins --obj allcoins --seedplans lvl01 && step 1 lvl01-frog --obj frog --seedplans lvl01 ;;
    f2) step 2 lvl02-spikes --obj spikes && step 2 lvl02-cover-pole --obj cover-pole --seedplans lvl02 ;;
    f3) step 3 lvl03-enemy --obj enemy && step 3 lvl03-heart --obj heart --seedplans lvl03 ;;
    f4) step 4 lvl04-fall --obj fall && step 4 lvl04-cover-lamp --obj cover-lamp && step 4 lvl04-cover-hydrant --obj cover-hydrant --toward 200,100 ;;
    f5) step 5 lvl05-spring --obj spring && step 5 lvl05-crush --obj crush ;;
    f6) step 6 lvl06-droplet --obj droplet --seedplans lvl06 && step 6 lvl06-sushi --obj sushi --toward 900,40 ;;
    f8) step 8 lvl08-shot --obj shot --seedplans lvl08 ;;
    f11) step 11 lvl11-kill7 --obj kill:7 ;;
    f14) step 14 lvl14-kill21 --obj kill:21 --seedplans lvl14 && step 14 lvl14-kill42 --obj kill:42 --seedplans lvl14 ;;
    10|12|13|14) step "$lvl" "lvl$lvl" --rbias 0.7 ;;
    *) step "$lvl" "$(printf 'lvl%02d' "$lvl")" ;;
  esac
done

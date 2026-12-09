#!/bin/bash
# More staged searches (same format as search_all.sh; merged there later).
# Usage: tools/golden/search_more.sh WORKERS LEVEL...
set -uo pipefail
cd "$(dirname "$0")/../.."
W="$1"; shift
B="${BUDGET:-30000}"
step() {
  local lvl="$1" out="$2"; shift 2
  if [ -f "tools/golden/plans/$out.txt" ]; then echo "skip $out"; return 0; fi
  echo "=== $out: $*"
  tools/golden/run.sh tools/golden/search.ts "$lvl" "$B" 1 "$W" --out "$out" "$@" 2>&1 | grep -v '^  run .*archive'
  [ -f "tools/golden/plans/$out.txt" ]
}
for lvl in "$@"; do
  case "$lvl" in
    11) # top floor -> hole 72-73 -> floor 1 right to column 92 -> holes 92-93, 89-90, 79-80 ->
        # bottom corridor segment 53-79 -> left -> jump up through the hole 52-55 into the Finish
       step 11 lvl11-a --goal 2850,100,2990,130,2940,124 &&
       step 11 lvl11-b1 --prefix lvl11-a --goal 2440,290,2940,330,2880,316 &&
       step 11 lvl11-b --prefix lvl11-b1 --goal 2300,390,2540,420,2450,412 &&
       step 11 lvl11 --prefix lvl11-b --toward 1720,412 ;;
    6) # over the spiked wall at column 73, the spring at column 77, on top of the tall wall 81-86, then right.
       # The Finish rect (3896,32 78x80) is in the pocket at columns 121-124. Player rect 26x36; a jump
       # rises ~110 px, a float descends 2 px per 3 px sideways: only the top of the wall at columns
       # 105-106 (standing y -36) is high enough. The way up (the user's video): a vertical mover at
       # columns 111-112 (moves only when the camera is within 632 px: wait, --tbucket), the block at
       # column 109 row 4 (standing y 92), the wall top, then glide right.
       step 6 lvl06-a --goal 2592,-80,2780,0,2650,-4 --rbias 0.7 &&
       step 6 lvl06-b1 --prefix lvl06-a --goal 3488,90,3519,94,3500,92 --rbias 0.5 --tbucket 100 &&
       step 6 lvl06-b2 --prefix lvl06-b1 --goal 3335,-38,3423,-34,3400,-36 --rbias 0.4 &&
       step 6 lvl06 --prefix lvl06-b2 --rbias 0.7 --toward 3900,60 ;;
    13) # route from the user's video (level 13.mov): on the safe tile at column 48 (spikes at 47, 49), on the pillar at column 56, the spring corridor
        # under the block (columns 57-66), up at column 67-68 to the top, right, down the gap at column 79 (x 2528-2546), float
        # right under the platform at row 10 to the floor at columns 81-92
       step 13 lvl13-a0 --goal 1536,200,1555,240,1545,236 --minhp 2 &&
       step 13 lvl13-a --prefix lvl13-a0 --goal 1795,250,1835,285,1812,270 --minhp 2 &&
       step 13 lvl13-b --prefix lvl13-a --goal 2150,200,2240,380,2170,330 --minhp 2 &&
       step 13 lvl13-c --prefix lvl13-b --goal 2160,-60,2600,90,2470,72 --minhp 2 &&
       step 13 lvl13-c2 --prefix lvl13-c --goal 2592,340,2700,400,2620,380 --minhp 2 &&
       step 13 lvl13-d --prefix lvl13-c2 --goal 2600,400,2800,440,2700,430 --minhp 2 &&
       step 13 lvl13 --prefix lvl13-d --toward 2880,416 ;;
    12) # forced scroll at 2 px/tick; the shafts at columns 122-154 (shooters at the bottom): stay on the
        # wall tops (column 122 row 3, 133 row 4, 147 row 2; player rect 26x36), then right to the
        # Finish at column 261 row 3. At lvl12-c (2069) only 1231 ticks remain: take the droplets at
        # columns 155 and 184 (+550 time each; goal boxes = player rect touching the droplet rect)
       step 12 lvl12-a --goal 3878,58,3935,62,3910,60 --rbias 0.75 --minhp 2 &&
       step 12 lvl12-b --prefix lvl12-a --goal 4230,90,4287,94,4260,92 --minhp 2 &&
       step 12 lvl12-c --prefix lvl12-b --goal 4678,26,4735,30,4710,28 --minhp 2 &&
       step 12 lvl12-d --prefix lvl12-c --goal 4936,287,4990,349,4961,322 --minhp 2 &&
       step 12 lvl12-e --prefix lvl12-d --goal 5864,95,5918,157,5889,130 --minhp 2 &&
       step 12 lvl12 --prefix lvl12-e --rbias 0.75 ;;
    14) # lvl14-p: a probe-search cell (over the start rooms above the screen top, then right) that
        # stands on the vertical mover at column 104. Then the spring at column 113 (on an air
        # platform over the pit), the wall gap at column 117 (rows 6-7), the gap at column 125
        # (rows 4-5), the air platform at column 145 row 7 (the only launch point in glide reach
        # of the Finish: a float descends 2 px per 3 px sideways), the Finish at column 150 row 3
       step 14 lvl14-a1 --prefix lvl14-p --goal 3595,280,3640,336,3616,320 &&
       step 14 lvl14-a --prefix lvl14-a1 --goal 3760,150,3900,300,3800,230 &&
       step 14 lvl14-b --prefix lvl14-a --goal 4010,40,4200,250,4050,150 &&
       step 14 lvl14-c --prefix lvl14-b --goal 4615,186,4671,190,4640,188 --minhp 2 &&
       step 14 lvl14 --prefix lvl14-c --toward 4800,80 ;;
  esac
done

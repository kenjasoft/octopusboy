#!/bin/bash
# Phase 6 visual check: run the real exe (visual_exe.py) and capture its window.
# Usage: [OB_SAVE=TEXT] tools/oracle/visual_exe.sh OUT_DIR [tour|startup|cont]
# OB_SAVE: the sav.sav text to write into the exe copy first (e.g. mQ== = level 6);
# without it, the save that the exe copy has stays.
#
# Each capture uses `screencapture -l <id>`: one window only, never the screen.
# The id comes from winid.swift, which accepts exactly one on-screen Wine window
# titled "OctopusBoy" with a 640x480 content area; otherwise it captures nothing.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$(mkdir -p "$1" && cd "$1" && pwd)"
ORACLE_HOME="${ORACLE_HOME:-$HOME/.octopusboy-oracle}"
# A copy of dist/ (setup_oracle.sh): the exe writes content/sav.sav next to itself.
EXE="$ORACLE_HOME/exe/OctopusBoy.exe"
[ -f "$EXE" ] || { echo "missing $EXE (run setup_oracle.sh)" >&2; exit 1; }
WINID="$ROOT/oracle-out/winid"
[ -x "$WINID" ] && [ "$WINID" -nt "$HERE/winid.swift" ] || swiftc -O -o "$WINID" "$HERE/winid.swift"
rm -f "$OUT"/*.ack "$OUT"/*.png
if [ -n "${OB_SAVE:-}" ]; then printf '%s' "$OB_SAVE" > "$ORACLE_HOME/exe/content/sav.sav"; fi

"$HERE/run.sh" visual_exe.py --out "$OUT" --exe "$(winepath -w "$EXE" 2>/dev/null)" --steps "${2:-tour}" | while IFS= read -r line; do
  line="${line%$'\r'}"
  case "$line" in
    SNAP\ *)
      name="${line#SNAP }"
      if info="$("$WINID")"; then
        read -r id owner w h <<< "$info"
        # The window is 640 wide; its height adds the title bar.
        if [ "$w" = 640 ] && [ "$h" -ge 480 ] && [ "$h" -le 540 ]; then
          screencapture -x -o -l"$id" "$OUT/$name.png"
          echo "captured $name (window $id, $owner, ${w}x${h})"
        else
          echo "SKIP $name: window size ${w}x${h}"
        fi
      else
        echo "SKIP $name: no unique game window"
      fi
      touch "$OUT/$name.ack"
      ;;
    *) echo "$line" ;;
  esac
done
rm -f "$OUT"/*.ack

#!/bin/bash
# Set up the Wine reference oracle (PLAN.md Phase 1, steps 1-2). Idempotent.
#
# Result, all outside the repo under $ORACLE_HOME (default ~/.octopusboy-oracle):
#   prefix/                      Wine prefix with Python 2.7.6 32-bit in C:\Python27
#   cache/python-2.7.6.msi       verified installer
#   game/lib/*.pyc               the shipped exe's own game modules (byte-exact)
#   game/content/                a copy of dist/content WITHOUT sav.sav
#                                (the harness redirects sav.sav to its --out dir;
#                                a copy, not a symlink, so nothing can ever write
#                                into reference/)
#   exe/                         a copy of dist/ without content/sav.sav, for
#                                the real-exe visual checks (visual_exe.sh)
#
# pygame is rebuilt from the shipped build, not installed fresh:
#   - pure-Python pygame/*.pyc come from the exe's zip,
#   - pygame.<mod>.pyd from dist/ become pygame\<mod>.pyd (the exe's
#     cx_Freeze stub .pyc for those modules are skipped),
#   - the SDL/FreeType/png/zlib/ogg/vorbis DLLs go into pygame\ (a .pyd loads
#     with LOAD_WITH_ALTERED_SEARCH_PATH, so its own directory is searched).
#
# Wine: "Wine Stable" (gcenx 11.0) in /Applications, wine on PATH.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
DIST="$REPO/reference/OctopusBoy/dist"
EXE="$DIST/OctopusBoy.exe"
ORACLE_HOME="${ORACLE_HOME:-$HOME/.octopusboy-oracle}"
case "$ORACLE_HOME" in *kenjasoft*) echo "refusing the kenjasoft oracle home" >&2; exit 1 ;; esac
export WINEPREFIX="$ORACLE_HOME/prefix"
export WINEDEBUG=-all
export MVK_CONFIG_LOG_LEVEL=0

MSI_URL="https://www.python.org/ftp/python/2.7.6/python-2.7.6.msi"
MSI_MD5="ac54e14f7ba180253b9bae6635d822ea"   # python.org release page

PYDIR="$WINEPREFIX/drive_c/Python27"
PGDIR="$PYDIR/Lib/site-packages/pygame"
GAME_MODULES="content cutscene game globals level main menu sprites titlescreen"

log() { printf '[setup_oracle] %s\n' "$*"; }

command -v wine >/dev/null || { echo "wine not found" >&2; exit 1; }
[ -f "$EXE" ] || { echo "missing $EXE" >&2; exit 1; }
mkdir -p "$ORACLE_HOME/cache"

# 1. Prefix (Wine 11 is wow64: 32-bit apps run in a 64-bit prefix).
if [ ! -d "$WINEPREFIX/drive_c/windows/syswow64" ]; then
  log "creating prefix $WINEPREFIX"
  wineboot --init >/dev/null 2>&1
fi

# 2. Python 2.7.6 32-bit.
MSI="$ORACLE_HOME/cache/python-2.7.6.msi"
if [ ! -f "$MSI" ] || [ "$(md5 -q "$MSI")" != "$MSI_MD5" ]; then
  log "downloading $MSI_URL"
  curl -sSfL -o "$MSI.part" "$MSI_URL"
  [ "$(md5 -q "$MSI.part")" = "$MSI_MD5" ] || { echo "MSI md5 mismatch" >&2; exit 1; }
  mv "$MSI.part" "$MSI"
fi
if [ ! -f "$PYDIR/python.exe" ]; then
  log "installing Python 2.7.6"
  wine msiexec /i "$(winepath -w "$MSI")" /qn ALLUSERS=1 'TARGETDIR=C:\Python27' >/dev/null 2>&1
fi

# 3. pygame from the shipped build, and the game's own pycs.
log "extracting pycs from the exe"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
python3 -I - "$EXE" "$STAGE" <<'PY'
import sys, zipfile, os
exe, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(exe) as z:
    for n in z.namelist():
        if n.startswith('pygame/') or '/' not in n:
            z.extract(n, out)
PY

rm -rf "$PGDIR"
mkdir -p "$PGDIR"
cp -R "$STAGE/pygame/." "$PGDIR/"
for pyd in "$DIST"/pygame.*.pyd; do
  mod="$(basename "$pyd" .pyd)"; mod="${mod#pygame.}"
  rm -f "$PGDIR/$mod.pyc"          # cx_Freeze ExtensionLoader stub
  cp "$pyd" "$PGDIR/$mod.pyd"
done
for dll in "$DIST"/*.dll; do
  case "$(basename "$dll")" in python27.dll) continue ;; esac
  cp "$dll" "$PGDIR/"
done

GAME="$ORACLE_HOME/game"
[ -d "$GAME" ] && chmod -R u+w "$GAME"
rm -rf "$GAME"
mkdir -p "$GAME/lib" "$GAME/content"
for m in $GAME_MODULES; do
  cp "$STAGE/$m.pyc" "$GAME/lib/"
done
cp -R "$DIST/content/." "$GAME/content/"
rm -f "$GAME/content/sav.sav"
chmod -R a-w "$GAME/content"

# A copy of the shipped build for the visual checks (visual_exe.sh). The exe
# writes content/sav.sav next to itself, so it never runs from reference/.
# No sav.sav: a fresh first run (PLAN.md decision 6).
EXECOPY="$ORACLE_HOME/exe"
rm -rf "$EXECOPY"
mkdir -p "$EXECOPY"
cp -R "$DIST/." "$EXECOPY/"
rm -f "$EXECOPY/content/sav.sav"

# Checks.
log "checking python27.dll matches the shipped one"
SYS_PY27="$(ls "$WINEPREFIX"/drive_c/windows/syswow64/python27.dll 2>/dev/null || true)"
[ -n "$SYS_PY27" ] || SYS_PY27="$PYDIR/python27.dll"
if cmp -s "$SYS_PY27" "$DIST/python27.dll"; then log "  python27.dll identical"
else log "  WARNING: python27.dll differs from dist (see FINDINGS.md)"; fi

VER="$(cd "$HOME" && wine 'C:\Python27\python.exe' -c 'import pygame; print pygame.version.ver' 2>/dev/null | tr -d '\r')"
log "pygame.version.ver = $VER"
[ "$VER" = "1.9.1release" ] || { echo "unexpected pygame version" >&2; exit 1; }
log "done"

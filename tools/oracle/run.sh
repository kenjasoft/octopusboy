#!/bin/bash
# Run a tools/oracle script under the Wine Python 2.7.6 oracle.
# Usage: tools/oracle/run.sh <script.py> [args...]
# The oracle runs with the native Microsoft msvcr90.dll 9.0.21022.8 (installed
# into WinSxS by the Python MSI): its sin/cos/atan2 differ from Wine's builtin
# (FINDINGS "C runtime"). OB_CRT=builtin runs Wine's builtin instead (diagnostics).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ORACLE_HOME="${ORACLE_HOME:-$HOME/.octopusboy-oracle}"
export WINEPREFIX="$ORACLE_HOME/prefix"
export WINEDEBUG=-all
export MVK_CONFIG_LOG_LEVEL=0
if [ "${OB_CRT:-native}" = "native" ]; then export WINEDLLOVERRIDES="msvcr90=n"; fi
export OB_GAME_LIB="$(winepath -w "$ORACLE_HOME/game/lib" 2>/dev/null)"
script="$1"; shift
case "$script" in /*) ;; *) script="$HERE/$script" ;; esac
exec wine 'C:\Python27\python.exe' -u "$(winepath -w "$script" 2>/dev/null)" "$@"

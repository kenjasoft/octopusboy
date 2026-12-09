#!/bin/bash
# Run a TypeScript tool script under Node (Node 22.9 cannot strip parameter
# properties, so esbuild bundles it first).
# Usage: tools/golden/run.sh <script.ts> [args...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
script="$1"; shift
out="${TMPDIR:-/tmp}/ob-golden-tools"
mkdir -p "$out"
bundle="$out/$(basename "$script" .ts).mjs"
"$ROOT/node_modules/.bin/esbuild" "$script" --bundle --platform=node --format=esm \
  --target=node22 --log-level=warning --outfile="$bundle" \
  --banner:js="import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);"
OB_ROOT="$ROOT" exec node --stack-size=4000 "$bundle" "$@"

#!/usr/bin/env bash
# Starts Cortex. It starts its own helper program (the bridge) and stops it when you quit.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
cd "$HERE/cortex"
[ -x node_modules/.bin/electron ] && [ -f dist/index.html ] || { echo "Cortex is not installed yet. Run $HERE/install.sh first."; exit 1; }
exec ./node_modules/.bin/electron . --no-sandbox "$@"

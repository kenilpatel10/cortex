#!/usr/bin/env bash
# Starts Cortex. It starts its own helper program (the bridge) and stops it when you quit.
# What you add after it is passed on to Cortex, for example: start.sh --hidden (stay in the tray), --note, --remind, --log.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
cd "$HERE/cortex"
[ -x node_modules/.bin/electron ] && [ -f dist/index.html ] || { echo "Cortex is not installed yet. Run $HERE/install.sh first."; exit 1; }
# Linux: the browser's own sandbox needs a system setting many Ubuntu computers do not have, so it is switched off there. macOS keeps it.
if [ "$(uname -s)" = Darwin ]; then exec ./node_modules/.bin/electron . "$@"; fi
exec ./node_modules/.bin/electron . --no-sandbox "$@"

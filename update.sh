#!/usr/bin/env bash
# Gets the newest Cortex and builds it. Your settings and sign-ins in ~/.cortex are not touched.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
cd "$HERE"
BEFORE="$(git rev-parse HEAD)"
git pull --ff-only
[ "$BEFORE" = "$(git rev-parse HEAD)" ] && [ -f cortex/dist/index.html ] && { echo "Already the newest."; exit 0; }
if ! git diff --quiet "$BEFORE" HEAD -- cortex/package-lock.json || [ ! -d cortex/node_modules ]; then (cd cortex && npm ci --no-audit --no-fund); fi
(cd cortex && npm run build)
echo "Updated. Quit Cortex from its tray icon and start it again."

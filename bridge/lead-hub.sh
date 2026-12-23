#!/usr/bin/env bash
# Start the Lead Hub bridge if it is not running, then open the hub in its own app window.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
PORT="${PORT:-4318}"
URL="http://127.0.0.1:${PORT}"

up() { python3 - "$URL/api/local" <<'PY' >/dev/null 2>&1
import sys, urllib.request
urllib.request.urlopen(sys.argv[1], timeout=2)
PY
}

if ! up; then
  nohup node bridge.mjs --port "$PORT" >"${TMPDIR:-/tmp}/lead-hub-bridge.log" 2>&1 &
  for _ in $(seq 1 40); do up && break; sleep 0.25; done
fi

for b in google-chrome google-chrome-stable chromium chromium-browser; do
  if command -v "$b" >/dev/null 2>&1; then exec "$b" --app="$URL" --class=LeadHub; fi
done
xdg-open "$URL"

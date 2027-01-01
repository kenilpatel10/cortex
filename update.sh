#!/usr/bin/env bash
# Gets the newest Cortex and builds it. Your settings and sign-ins in ~/.cortex are not touched.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
cd "$HERE"
need() { command -v "$1" >/dev/null 2>&1; }
need git || { echo "Git is missing. Install it, then run this again."; exit 1; }
need npm || { echo "Node.js (with npm) is missing. Install Node 22.5 or newer, then run this again."; exit 1; }

# macOS: Cortex.app is a copy of the Electron in cortex/node_modules. When an update brings another Electron, the copy is made again.
mac_app() {
  [ "$(uname -s)" = Darwin ] || return 0
  local app="" have want
  for d in /Applications "$HOME/Applications"; do [ -d "$d/Cortex.app" ] && { app="$d/Cortex.app"; break; }; done
  [ -n "$app" ] || return 0
  want="$(cat cortex/node_modules/electron/dist/version 2>/dev/null || true)"
  have="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Contents/Info.plist" 2>/dev/null || true)"
  [ -n "$want" ] && [ "$want" != "$have" ] || return 0
  echo "This update brings a newer Electron ($have -> $want): making Cortex.app again."
  if "$HERE/scripts/mac-app.sh"; then
    echo "macOS sees the new Cortex.app as a new program: in System Settings, Privacy & Security, switch Cortex off and on again"
    echo "(Screen & System Audio Recording, Input Monitoring, and Accessibility; on macOS 27.3 and later remove and add it under System & App Protection Override). macOS will also ask again for the microphone."
  else
    echo "Cortex.app could not be made again; the one you have still works. To try again: $HERE/scripts/mac-app.sh"
  fi
}

BEFORE="$(git rev-parse HEAD)"
git pull --ff-only
if [ "$BEFORE" = "$(git rev-parse HEAD)" ] && [ -f cortex/dist/index.html ]; then mac_app; echo "Already the newest."; exit 0; fi
if ! git diff --quiet "$BEFORE" HEAD -- cortex/package-lock.json || [ ! -d cortex/node_modules ]; then (cd cortex && npm ci --no-audit --no-fund); fi
(cd cortex && npm run build)
mac_app
echo "Updated. Quit Cortex from its tray icon (macOS: the icon in the menu bar) and start it again."

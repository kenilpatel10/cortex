#!/usr/bin/env bash
# Sets Cortex up on this computer: checks what it needs, installs the app's packages, builds it and adds it to the app menu.
# It changes nothing outside this folder except one launcher file in ~/.local/share/applications. Run it again any time.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
say() { printf '%s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1; }

need node || { say "Node.js is missing. Install Node 22 or newer (https://nodejs.org), then run this again."; exit 1; }
MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$MAJOR" -ge 22 ] || { say "Node $(node -v) is too old. Cortex needs Node 22 or newer."; exit 1; }
need git || { say "Git is missing. Install it (sudo apt install git), then run this again."; exit 1; }
[ "$(uname -s)" = Linux ] || say "Note: Cortex is made for Ubuntu with GNOME. On this system some parts will not work."

say "1 of 3  Installing the app's packages (a few minutes the first time)"
(cd "$HERE/cortex" && npm ci --no-audit --no-fund)
say "2 of 3  Building"
(cd "$HERE/cortex" && npm run build)
say "3 of 3  Adding Cortex to the app menu"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"; mkdir -p "$APPS"
cat > "$APPS/cortex.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Cortex
Comment=Your team's work in one place
Exec="$HERE/start.sh"
Icon=$HERE/cortex/desktop/icon.png
Terminal=false
Categories=Development;
StartupWMClass=cortex
DESK

say ""
say "Done. Start Cortex from the app menu, or with: $HERE/start.sh"
say "Setup opens by itself the first time."
for t in claude hive; do need "$t" || say "Not found: $t. Cortex opens without it, but Claude terminals need it. See README.md."; done
[ -f "$HOME/.cortex/models/onnx-community/moonshine-base-ONNX/onnx/encoder_model_quantized.onnx" ] || say "Voice is optional. To turn speech into text: node $HERE/scripts/get-voice-models.mjs"

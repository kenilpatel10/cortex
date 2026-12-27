#!/usr/bin/env bash
# Sets Cortex up on this computer: checks what it needs, installs the app's packages, builds it and adds it to the app menu (macOS: to Applications).
# It changes nothing outside this folder except one launcher file in ~/.local/share/applications (macOS: Cortex.app in Applications). Run it again any time.
set -euo pipefail
HERE="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
say() { printf '%s\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1; }
OS="$(uname -s)"

need node || { say "Node.js is missing. Install Node 22.5 or newer (https://nodejs.org), then run this again."; exit 1; }
# 22.5 is the first Node with the built-in database (node:sqlite) the helper program uses
NODE_OK="$(node -p 'const [a, b] = process.versions.node.split(".").map(Number); a > 22 || (a === 22 && b >= 5) ? 1 : 0')"
[ "$NODE_OK" = 1 ] || { say "Node $(node -v) is too old. Cortex needs Node 22.5 or newer."; exit 1; }
need npm || { say "npm is missing. It comes with Node.js: install Node again from https://nodejs.org, then run this again."; exit 1; }
if [ "$OS" = Darwin ]; then GIT_HOW="xcode-select --install"; else GIT_HOW="sudo apt install git"; fi
need git || { say "Git is missing. Install it ($GIT_HOW), then run this again."; exit 1; }
[ "$OS" = Linux ] || [ "$OS" = Darwin ] || say "Note: Cortex is made for Ubuntu with GNOME and for macOS. On this system some parts will not work."

say "1 of 3  Installing the app's packages (a few minutes the first time)"
(cd "$HERE/cortex" && npm ci --no-audit --no-fund)
say "2 of 3  Building"
(cd "$HERE/cortex" && npm run build)
if [ "$OS" = Darwin ]; then
  say "3 of 3  Putting Cortex in Applications"
  "$HERE/scripts/mac-app.sh"
  WHERE="from Launchpad, Spotlight or the Applications folder"
else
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
  WHERE="from the app menu"
fi

say ""
say "Done. Start Cortex $WHERE, or with: $HERE/start.sh"
say "Setup opens by itself the first time."

# Hivemind runs the Claude terminals behind the Terminals and Works screens. Cortex works without it (those two screens just stay hidden),
# so this is offered, never forced: say no and everything else — pull requests, reviews, tickets, the team, your day — still works.
# The installer is Hivemind's own newest one, run as it comes (it has no fixed version to check against): that is why it is asked first, and No is the default.
HIVE_INSTALL='bash <(curl -fsSL https://hivemind.griiken.com/install.sh)'
if ! need hive && [ ! -x "$HOME/.local/bin/hive" ]; then
  if [ -t 0 ] && need curl; then
    say ""
    say "Hivemind is not installed. It runs the Claude terminals behind the Terminals and Works screens."
    printf 'Install it now? This downloads the newest installer from hivemind.griiken.com and runs it on this computer. [y/N] '
    read -r ans || ans=""
    case "$ans" in
      [Yy]*)
        say "Installing Hivemind…"; tmp="$(mktemp)"
        if curl -fsSL https://hivemind.griiken.com/install.sh -o "$tmp" && bash "$tmp"; then
          say "Hivemind installed. If 'hive' is not found yet, open a new terminal (it is added to your PATH on login)."
        else
          say "The Hivemind installer did not finish. Cortex still works without it. To try later: $HIVE_INSTALL"
        fi
        rm -f "$tmp"
        ;;
      *) say "Skipped. Cortex opens without it; the Terminals and Works screens stay hidden. To add it later: $HIVE_INSTALL" ;;
    esac
  else
    say ""
    say "Hivemind is not installed (only the Terminals and Works screens need it). To add it: $HIVE_INSTALL"
  fi
fi
need claude || say "Claude Code is not installed. Cortex opens without it, but answering with AI and running work need it (install: https://claude.com/claude-code)."
[ -f "$HOME/.cortex/models/onnx-community/moonshine-base-ONNX/onnx/encoder_model_quantized.onnx" ] || say "Voice is optional. To turn speech into text: node $HERE/scripts/get-voice-models.mjs"

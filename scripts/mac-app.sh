#!/usr/bin/env bash
# macOS: puts Cortex in Applications as a real app, so it starts from Launchpad, Spotlight or the Dock, is called Cortex with its own icon,
# and can be picked in System Settings, Privacy & Security (Screen Recording, Accessibility, Input Monitoring: needed for screen control).
# The app is a copy of the Electron this folder installed, told to run the code in this folder. Run it again after moving the folder; update.sh runs it when Electron changed.
# macOS ties those permissions to this exact build: after running this again, switch Cortex off and on in System Settings.
# The new app is made beside the old one and signed there. Only a finished, signed app takes the old one's place, so a failure leaves the Cortex.app you had.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
[ "$(uname -s)" = Darwin ] || { echo "This is for macOS only."; exit 1; }
SRC="$HERE/cortex/node_modules/electron/dist/Electron.app"; [ -d "$SRC" ] || { echo "Electron is not installed yet. Run $HERE/install.sh first."; exit 1; }
for t in node sips iconutil codesign; do command -v "$t" >/dev/null 2>&1 || { echo "'$t' is missing, and Cortex.app cannot be made without it."; exit 1; }; done
# the main Applications folder is where the System Settings picker looks
D=/Applications; [ -w "$D" ] || D="$HOME/Applications"; mkdir -p "$D"; APP="$D/Cortex.app"
TMP="$(mktemp -d)"; NEW="$D/.Cortex-new-$$.app"; C="$NEW/Contents"; trap 'rm -rf "$TMP" "$NEW"' EXIT
rm -rf "$NEW"; cp -R "$SRC" "$NEW"

# the icon, in the sizes macOS asks for
SET="$TMP/Cortex.iconset"; mkdir -p "$SET"
for s in 16 32 128 256 512; do
  sips -z "$s" "$s" "$HERE/cortex/desktop/icon-mac.png" --out "$SET/icon_${s}x${s}.png" >/dev/null
  sips -z "$((s * 2))" "$((s * 2))" "$HERE/cortex/desktop/icon-mac.png" --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$C/Resources/Cortex.icns"; rm -f "$C/Resources/electron.icns"

P=/usr/libexec/PlistBuddy
"$P" -c "Set :CFBundleName Cortex" -c "Set :CFBundleDisplayName Cortex" -c "Set :CFBundleIdentifier local.cortex.app" -c "Set :CFBundleIconFile Cortex.icns" "$C/Info.plist" 2>/dev/null \
  || { "$P" -c "Set :CFBundleName Cortex" "$C/Info.plist"; "$P" -c "Add :CFBundleDisplayName string Cortex" "$C/Info.plist" 2>/dev/null || "$P" -c "Set :CFBundleDisplayName Cortex" "$C/Info.plist"; "$P" -c "Set :CFBundleIdentifier local.cortex.app" "$C/Info.plist"; "$P" -c "Set :CFBundleIconFile Cortex.icns" "$C/Info.plist"; }

# the code it runs is this folder's. An app started from Finder has a bare PATH: add where node is now.
NODE_DIR="$(dirname "$(command -v node)")"; q() { node -p 'JSON.stringify(process.argv[1])' "$1"; }; Q_HERE="$(q "$HERE")"; Q_NODE="$(q "$NODE_DIR")"; mkdir -p "$C/Resources/app"; rm -f "$C/Resources/default_app.asar"
printf '{ "name": "cortex", "productName": "Cortex", "version": "1.0.0", "main": "main.js" }\n' > "$C/Resources/app/package.json"
cat > "$C/Resources/app/main.js" <<JS
// Cortex.app: runs the Cortex in the folder named below (made by scripts/mac-app.sh)
const path = require('node:path'), fs = require('node:fs'), { app, dialog } = require('electron'), ROOT = $Q_HERE
process.env.PATH = [$Q_NODE, path.join(process.env.HOME || '', '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH || ''].join(':')
if (!fs.existsSync(path.join(ROOT, 'cortex', 'dist', 'index.html'))) { app.whenReady().then(() => { dialog.showErrorBox('Cortex is not installed yet', 'Run install.sh in ' + ROOT + ' first. If you moved the folder, run scripts/mac-app.sh there again.'); app.quit() }) }
else { process.chdir(path.join(ROOT, 'cortex')); require(path.join(ROOT, 'cortex', 'desktop', 'main.cjs')) }
JS

# changed inside, the copy must be signed again or macOS will not open it
if ! SIGN="$(codesign --force --deep --sign - "$NEW" 2>&1)"; then
  echo "macOS could not sign the new Cortex.app, so it was not put in place:"; echo "$SIGN"
  [ -d "$APP" ] && echo "The Cortex.app you had is unchanged."
  exit 1
fi

# a Cortex that is open keeps running from the old app, which is moved aside, not deleted under it
RUNNING=""; if pgrep -f "$APP/Contents/MacOS/" >/dev/null 2>&1; then RUNNING=1; fi
if [ -d "$APP" ]; then if [ -n "$RUNNING" ]; then mv "$APP" "$(mktemp -d)/Cortex.app"; else rm -rf "$APP"; fi; fi
mv "$NEW" "$APP"; touch "$APP"
[ "$D" = "$HOME/Applications" ] || rm -rf "$HOME/Applications/Cortex.app"
echo "Cortex is in $APP"
[ -z "$RUNNING" ] || echo "Cortex is open: quit it from its icon in the menu bar and open it again to use the new app."

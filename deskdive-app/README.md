# DeskDive for Cortex

`bin/deskdive` is DeskDive (https://github.com/lymvista/DeskDive, MIT or Apache-2.0), built from source at commit a8456be
in a throwaway Docker container, because the project's ready-made v0.2.0 download needs a newer system than Ubuntu 24.04.
The source that was read and built is in `../vendor-review/DeskDive`.

Cortex starts it only while a screen task runs (`bridge/desk.mjs`), with no model and no API keys. Claude does the thinking.
It is started as `deskdive mcp --headless`: DeskDive's own bar (the pill) stays off, and Cortex shows its own sign instead (the brain at the top centre with Stop,
a box to type in, and the marks on the screen: `cortex/desktop/askbar.cjs`). Without Cortex's overlay (`CORTEX_NO_OVERLAY`) it is started with its pill as before.
It needs the "Ubuntu on Xorg" login. On Wayland it sees a black screen.

Our changes are in `patches/cortex.patch` and work only when Cortex starts it (DESKDIVE_HANDOFF=1): what you type in the box on the pill is handed to
Cortex; DeskDive does not ask to confirm by itself, because Cortex checks every action and asks; the same key or scroll may repeat. They are already
applied in `../vendor-review/DeskDive`; after a pull, check they are still there.

Rebuild after an update (read the changes first):

    cd ../vendor-review/DeskDive && git stash && git pull && git stash pop
    cd ../../deskdive-app && docker run --rm -v "$PWD/../vendor-review/DeskDive":/src:ro -v "$PWD/build":/out -e CARGO_TARGET_DIR=/tmp/t rust:1.91-bookworm \
      sh -c 'cp -r /src /tmp/s && cd /tmp/s && cargo build --release --locked && cp /tmp/t/release/deskdive /out/ && chown '$(id -u):$(id -g)' /out/deskdive'
    cp build/deskdive bin/deskdive

Check it by itself: `bin/deskdive doctor`

## macOS

On a Mac, Cortex now uses its own small helper instead of DeskDive: `bridge/hands/hands.swift`, built by itself into `~/.cortex/bin/cortex-hands`
with Apple's command line tools (`bridge/desk-mac.mjs`). It only takes pictures and moves the mouse and keyboard; it has no session that can pause or go stale.
DeskDive below is the fallback when the helper cannot be built, or when Cortex is started with `CORTEX_DESK=deskdive`.

`mac/deskdive` is DeskDive's own release build for Apple Silicon, unchanged: v0.4.2, `deskdive-aarch64-apple-darwin.tar.gz`, checked against the
release's `SHA256SUMS` (5a51ff1c7a153ad29d7fd1d96c18d95957eb6b0d099355b874853d7cc0264089). Its licences are beside it.

It is the official build, so our patch is not in it: after Cortex's own check, DeskDive may still review Enter, Delete, Backspace and closing
a window by itself. It runs with its own bar off; Cortex shows its sign, marks and answer bar over your apps, as on Linux.

macOS must allow Cortex itself (System Settings, Privacy & Security), then Cortex is opened again:
- Screen & System Audio Recording and Input Monitoring: switch Cortex on.
- Accessibility. On macOS 27.3 and later the page is called System & App Protection Override: add Cortex with + and choose
  Override System Protections. "Choose Apps" is not enough, DeskDive needs to send clicks and keys to the whole screen.
- Microphone: asked the first time live control is started.
Running `scripts/mac-app.sh` again makes a new build of the app, and macOS then wants these switched on again. `update.sh` runs it by itself
when an update brings a newer Electron, and says so.
The official build cannot be told to go on after a pause or a Stop (its `session_resume` only reports), so Cortex starts it again instead:
about a second, and the task keeps its screen and its place. Checked against a pretend DeskDive with `node bridge/test/desk.mjs`.

Check DeskDive by itself: `mac/deskdive doctor`. Voice needs the models once: `node scripts/get-voice-models.mjs`.
Live control from any app: Ctrl+Option+S. Stop: Ctrl+Option+X. The log: Ctrl+Option+L. The capture box: Ctrl+Option+C.

Update: download the new archive and `SHA256SUMS` from https://github.com/lymvista/DeskDive/releases, compare with `shasum -a 256`, unpack into `mac/`.

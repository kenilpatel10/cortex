# DeskDive for Cortex

`bin/deskdive` is DeskDive (https://github.com/lymvista/DeskDive, MIT or Apache-2.0), built from source at commit a8456be
in a throwaway Docker container, because the project's ready-made v0.2.0 download needs a newer system than Ubuntu 24.04.
The source that was read and built is in `../vendor-review/DeskDive`.

Cortex starts it only while a screen task runs (`lead-hub/desk.mjs`), with no model and no API keys. Claude does the thinking.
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

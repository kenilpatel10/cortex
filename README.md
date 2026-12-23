# Cortex

Your team's work in one place: pull requests, tickets, day plans, Claude terminals and a board for driving bugs and
improvements, on your desktop and on your Android phone. Everything runs on your own computer with your own sign-ins.

Made for Ubuntu 24.04 with GNOME. Windows, macOS and iPhone are not supported.

## Install

You need Node.js 22 or newer, Git, and Google Chrome.

    git clone https://github.com/kenilpatel10/cortex.git
    cd cortex
    ./install.sh

Then open **Cortex** from the app menu (or run `./start.sh`). Setup opens by itself the first time: your name,
the connections you use, your project folders. Nothing is typed into a file.

Later, to get the newest version: `./update.sh`

## What each part needs

| Part | Needs | Where you set it |
| --- | --- | --- |
| Pull requests and reviews | Lead Review Hub address, your work email | Setup, Connections |
| TFS work items | Server address, a personal access token | Setup, Connections |
| Cadence (day plan, time log) | Address, session cookie | Setup, Connections |
| Agent OS | Address; you sign in once in a window Cortex opens | Setup, Connections |
| Keka (leave) | Subdomain, client ID, client secret, API key | Setup, Connections |
| Claude terminals and Works | Claude Code signed in (`claude`), Hivemind (`hive`) | Setup, This computer shows if they are found |
| Teams messages | The helper in Chrome: `chrome://extensions`, Developer mode, Load unpacked, choose `cortex/teams-helper` | Hub, Teams shows the steps |
| Voice | `node scripts/get-voice-models.mjs` (about 140 MB, runs on your computer only) | Setup, This computer |
| Screen control | The "Ubuntu on Xorg" login (pick it on the login screen) | Setup, This computer |
| Phone | Tailscale on computer and phone, then `sudo tailscale serve --bg --https=8443 http://127.0.0.1:4320` | Preferences, Phone |

A part you do not connect stays off and is never contacted. **Setup, This computer** shows what is found and what is missing.

## Where things are kept

- `~/.cortex/settings.json`: your name, addresses, switches, project folders. Nothing secret.
- `~/.cortex/tfs.json`, `hub.json`, `cadence.json`, `keka.json`: one sign-in each, readable only by you. Never shown again after you type them, never sent anywhere but to that service.
- `~/cortex-work`: the folder Cortex makes for each branch it works on. Change it in Setup, Projects.
- Nothing of yours is in this repository. Each person has their own settings and sign-ins.

On its first start Cortex adds itself to "start at login". Turn that off from its tray icon.

## What is in here

| Folder | What it is |
| --- | --- |
| `cortex/` | The app: screen (Vite, TypeScript, Three.js) and the desktop shell (Electron, `desktop/main.cjs`) |
| `lead-hub/` | The helper program ("bridge") on port 4318 that reads your services, runs jobs and Works, and serves the phone on 4320. Plain Node, no packages |
| `deskdive-app/` | DeskDive, the screen-control program (built from https://github.com/lymvista/DeskDive, MIT or Apache-2.0), with our small patch |
| `scripts/` | Helper scripts |

## For developers

    cd lead-hub && node test/run.mjs      # bridge tests, against pretend services only
    cd cortex && npm test && npm run build
    cd cortex && npm run dev              # the screen alone on http://localhost:5180

Rules the code keeps: a part that is off is never contacted; a secret goes in and never comes back to the page;
tests never touch a real service.

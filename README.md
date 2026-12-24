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

If **Hivemind** is not already installed, `install.sh` offers to install it for you (one official installer, with a
yes/no prompt). Hivemind runs the Claude terminals behind the **Terminals** and **Works** screens. Say no and Cortex
still runs as a full management console — those two screens are simply hidden, and everything else works. So setting up
a new machine stays one command: `./install.sh`.

Later, to get the newest version: `./update.sh`

## What each part needs

| Part | Needs | Where you set it |
| --- | --- | --- |
| Pull requests and reviews | Lead Review Hub address, your work email | Setup, Connections |
| TFS work items | Server address, a personal access token | Setup, Connections |
| Cadence (day plan, time log) | Address, session cookie | Setup, Connections |
| Agent OS | Address; you sign in once in a window Cortex opens | Setup, Connections |
| Keka (leave) | Subdomain, client ID, client secret, API key | Setup, Connections |
| GitHub | Repository names, a personal access token (read only) | Setup, Connections |
| Claude terminals and Works | Claude Code signed in (`claude`), Hivemind (`hive`) — `install.sh` offers to install Hivemind; without it these two screens are hidden | Setup, This computer shows if they are found |
| Teams messages | The helper in Chrome: `chrome://extensions`, Developer mode, Load unpacked, choose `cortex/teams-helper` | Hub, Teams shows the steps |
| Voice | `node scripts/get-voice-models.mjs` (about 140 MB, runs on your computer only) | Setup, This computer |
| Screen control | The "Ubuntu on Xorg" login (pick it on the login screen) | Setup, This computer |
| Phone | Tailscale on computer and phone, then `sudo tailscale serve --bg --https=8443 http://127.0.0.1:4320` | Preferences, Phone |

A part you do not connect stays off and is never contacted. **Setup, This computer** shows what is found and what is missing.

## Add a connection of your own

A connection is one file. It says what Setup must ask for, how to check it, and which lists it gives. Cortex then draws
the form in Setup and the lists on the **Connected** screen by itself: there is no screen code to write.

Put the file in `~/.cortex/connections/` (yours only) or in `bridge/connections/` (for everyone who uses this
repository), then restart Cortex. `bridge/connections/github.mjs` is a complete example, and the top of
`bridge/connections/index.mjs` describes every key.

    // ~/.cortex/connections/builds.mjs
    export default {
      id: 'builds', name: 'Builds', what: 'The newest builds of our pipeline',
      fields: [{ k: 'url', label: 'Address', url: true }, { k: 'token', label: 'Token', secret: true }],
      async check(cfg) { return { ok: true, text: 'Reachable' } },
      lists: [{ id: 'recent', title: 'Recent builds',
        columns: [{ k: 'name', label: 'Build', type: 'link', href: 'link' }, { k: 'state', label: 'State', type: 'badge' }, { k: 'at', label: 'When', type: 'ago' }],
        async rows(cfg) {
          const r = await fetch(cfg.url + '/builds', { headers: { authorization: 'Bearer ' + cfg.token } })
          return (await r.json()).map((b) => ({ name: b.name, link: b.url, state: b.result, at: b.finished }))
        } }],
    }

Column types are text, link, ago, date, badge and number; `as: 'cards'` on a list shows cards instead of a table.
A list only reads. Only the columns a list names leave the bridge, and a secret field never comes back to the screen.
A file with a mistake is skipped and named on the Connected screen; the rest of Cortex is not affected.
A file in `~/.cortex/connections` is a program that runs with your rights, so only put files there that you trust.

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
| `bridge/connections/` | One file per connected service (GitHub, Keka, and yours) |
| `bridge/` | The helper program ("bridge") on port 4318 that reads your services, runs jobs and Works, and serves the phone on 4320. Plain Node, no packages |
| `deskdive-app/` | DeskDive, the screen-control program (built from https://github.com/lymvista/DeskDive, MIT or Apache-2.0), with our small patch |
| `scripts/` | Helper scripts |

## For developers

    cd bridge && node test/run.mjs         # bridge tests, against pretend services only
    cd cortex && npm test && npm run build
    cd cortex && npm run dev              # the screen alone on http://localhost:5180

Rules the code keeps: a part that is off is never contacted; a secret goes in and never comes back to the page;
tests never touch a real service.

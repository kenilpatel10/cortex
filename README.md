# Cortex

Your team's work in one place: pull requests, tickets, day plans, Claude terminals and a board for driving bugs and
improvements, on your desktop and on your phone. Everything runs on your own computer with your own sign-ins.

Made for Ubuntu 24.04 with GNOME, and for macOS on Apple Silicon (see [macOS](#macos) below). Windows is not supported. The phone app is made for Android; on iPhone it opens from the Home Screen but has not been tried on a device yet.

## Install

You need Node.js 22.5 or newer and Git. Google Chrome is only needed if you want Teams through the helper in Chrome (see the table below).

    git clone https://github.com/kenilpatel10/cortex.git
    cd cortex
    ./install.sh

Then open **Cortex** from the app menu (macOS: from Launchpad, Spotlight or Applications), or run `./start.sh`. Setup opens
by itself the first time: your name, the connections you use, your project folders. Nothing is typed into a file.

If **Hivemind** is not already installed, `install.sh` offers to install it for you (Hivemind's own newest installer,
downloaded and run only after you answer yes; no is the default). Hivemind runs the Claude terminals behind the **Terminals** and **Works** screens. Say no and Cortex
still runs as a full management console — those two screens are simply hidden, and everything else works. So setting up
a new machine stays one command: `./install.sh`.

Later, to get the newest version: `./update.sh`, then quit Cortex from its tray icon and start it again.

## What each part needs

| Part | Needs | Where you set it |
| --- | --- | --- |
| Azure DevOps: pull requests, builds and your tickets | The address of your project (paste any link from it) and a personal access token with Code (read & write), Work Items (read & write) and Build (read). Works with dev.azure.com and with TFS on your own server | Setup, Connections |
| AI reviews of pull requests | Optional: the address of a Lead Review Hub and your work email, in the same card. Without a hub, pull requests are read straight from Azure DevOps and reviews are not offered | Setup, Connections |
| Cadence (day plan, time log) | Address, session cookie (Connect opens Cadence's sign-in in a window of Cortex and takes the cookie from there by itself) | Setup, Connections |
| Agent OS | Address; you sign in once in a window Cortex opens | Setup, Connections |
| Keka (leave) | Subdomain, client ID, client secret, API key | Setup, Connections |
| GitHub | Repository names, a personal access token (read only) | Setup, Connections |
| Claude terminals and Works | Claude Code signed in (`claude`), Hivemind (`hive`) — `install.sh` offers to install Hivemind; without it these two screens are hidden | Setup, This computer shows if they are found |
| Teams messages | You sign in to Teams once in a window Cortex opens (tray icon, Open Teams); a link to Teams opens there too. Or the helper in Chrome: `chrome://extensions`, Developer mode, Load unpacked, choose `cortex/teams-helper` | Hub, Teams shows the steps |
| Voice | `node scripts/get-voice-models.mjs` (about 140 MB, runs on your computer only). Add `--fast` for only the quick model (about 64 MB), or `--best` for a third, more careful one (about 250 MB more) | Setup, This computer |
| Screen control | Ubuntu: the "Ubuntu on Xorg" login (pick it on the login screen). macOS: the permissions listed under [macOS](#macos) | Setup, This computer |
| Phone | Tailscale on computer and phone, then `sudo tailscale serve --bg --https=8443 http://127.0.0.1:4320` | Preferences, Phone |

A part you do not connect stays off and is never contacted. **Setup, This computer** shows what is found and what is missing.

## macOS

`./install.sh` puts **Cortex.app** in Applications (`/Applications`, or `~/Applications` when that folder cannot be written). The app is
a copy of the Electron this folder installed, told to run the code in this folder: keep the folder where it is, and after moving it run
`scripts/mac-app.sh` again. Cortex stays in the menu bar when its window is closed; a click on it in the Dock brings the window back.

- **Start at login** is in the menu of the menu-bar icon. It works for Cortex.app, not for Cortex started with `./start.sh`.
- **Shortcuts**: Ctrl+Option+L opens the log, Ctrl+Option+C the capture box, Ctrl+Option+S starts live screen control, Ctrl+Option+X stops it.
  A shortcut that another app already holds is named in the menu of the menu-bar icon.
- **Screen control** uses `deskdive-app/mac/deskdive`, which is for Apple Silicon only. macOS must allow Cortex itself in System Settings,
  Privacy & Security: Screen & System Audio Recording, Accessibility and Input Monitoring, and the microphone when it asks. Then open
  Cortex again. On macOS 27.3 and later, Accessibility for Cortex is on the page System & App Protection Override: press +, choose Cortex,
  then Override System Protections. `deskdive-app/README.md` has the details.
- **Selected text**: in any app, select text and press Command+C twice. This needs no permission: Cortex sees only that the clipboard changed
  twice, and reads it then. Option+S does it without copying, and needs that same Accessibility permission.
- **After an update**: when `./update.sh` brings a newer Electron it makes Cortex.app again. macOS takes the new app for a new program,
  so switch Cortex off and on again in those same lists (under System & App Protection Override: remove it and add it again).
- Start Cortex from Applications rather than with `./start.sh` when you use screen control or the microphone: macOS gives its
  permissions to the app that asks, and from a terminal that is the terminal, not Cortex.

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

## Spelling in Ask

What you type in Ask, at the notch and on the phone is corrected while you type, so it is mostly ready when you press Enter; it never holds
Enter for more than a second and a half. Notes, ideas and reminders are kept at once and corrected a moment later. Each time you pause, the draft goes to Claude (Sonnet), also when you do not send it, and counts
toward your Claude usage. Numbers, branches, paths, links and text in quotes stay as typed. Point at a sentence to see what you typed.

## Where things are kept

- `~/.cortex/settings.json`: your name, addresses, switches, project folders. Nothing secret.
- `~/.cortex/tfs.json`, `hub.json`, `cadence.json`, `keka.json`: one sign-in each, readable only by you. Never shown again after you type them, never sent anywhere but to that service.
- `~/cortex-work`: the folder Cortex makes for each branch it works on. Change it in Setup, Projects.
- Nothing of yours is in this repository. Each person has their own settings and sign-ins.

On its first start Cortex adds itself to "start at login" (on macOS: the first start of Cortex.app). Turn that off from its tray icon.
A sign-in window of Cortex (Agent OS, Teams) keeps its session in the app's own browser storage, as a browser would; the window that
takes a session cookie for Setup keeps nothing after Cortex quits.

## What is in here

| Folder | What it is |
| --- | --- |
| `cortex/` | The app: screen (Vite, TypeScript, Three.js) and the desktop shell (Electron, `desktop/main.cjs`) |
| `bridge/connections/` | One file per connected service (GitHub, Keka, and yours) |
| `bridge/` | The helper program ("bridge") on port 4318 that reads your services, runs jobs and Works, and serves the phone on 4320. Plain Node, no packages |
| `deskdive-app/` | DeskDive, the screen-control program (built from https://github.com/lymvista/DeskDive, MIT or Apache-2.0), with our small patch |
| `scripts/` | Helper scripts: the voice models (`get-voice-models.mjs`), Cortex.app for macOS (`mac-app.sh`) and its icons (`mac-icons.cjs`) |

## For developers

    cd bridge && node test/run.mjs         # bridge tests, against pretend services only
    cd bridge && node test/fix.mjs         # the spelling correction in Ask (--live: with the real Claude)
    cd bridge && node test/key.mjs         # only the Cortex app may change things or use the screen
    cd cortex && npm test && npm run build
    cd cortex && npm run dev              # the screen alone on http://localhost:5180

The desktop app gives the bridge a new key at each start (`bridge/key.mjs`), and only its own windows have it. So an ordinary browser, or
`npm run dev`, can look at the app's bridge but not change anything; for that, start a bridge of your own by hand.

Rules the code keeps: a part that is off is never contacted; a secret goes in and never comes back to the page;
tests never touch a real service.

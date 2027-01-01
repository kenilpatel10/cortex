# Mira (Lead Hub): local bridge

Reads your local repos (git) and Claude terminals (Hivemind) and shows them in the Lead Hub **Today** tab and as terminal nodes on the **Map**.

## Run it live

    node bridge.mjs                 # then open http://127.0.0.1:4318
    node bridge.mjs --port 4400     # other port
    node bridge.mjs --repo /path    # add a repo (repeatable), or list paths in repos.json

Needs Node 22+, `git`, and (for terminals) the `hive` CLI with the Hivemind app running.
Repos come from `hive ctl list-workspaces`, plus `repos.json`, `--repo`, and `LEAD_REPOS=a:b`.

## Use it with the hosted prototype

The hosted page cannot reach your machine, so take a snapshot and load it:

    node bridge.mjs --snapshot out.json     # then Today > "Load snapshot…"

The file never leaves your browser.

## What it reads

| Source | Fields |
|---|---|
| `git` per repo | current branch, changed-file count and age, branches (last 21 days, or any with a TFS id), commits that exist only locally, merged branches, worktrees |
| `hive ctl agents --repo=…` | terminal tile, name, state (working / waiting / idle / done), session id |
| Names | a work-item id is taken from `TFS-50595`, `Bug 50999`, `Issue 50595`, `Task 51033`, `WI 50123` in a branch or session name |

Branches and terminals are joined by that id. Name sessions like `TFS-51033 …` and they link up.

## Safety

- Binds `127.0.0.1` only; rejects any other Host header.
- Read-only. The single write is `POST /api/focus`, which brings a known terminal forward in Hivemind. It needs the `x-lead-hub: 1` header and a tile id from the latest snapshot.
- Nothing is sent anywhere. Commit subjects and file names stay on this machine.

## Known limits

- `hive ctl` tokens are per workspace. If a repo shows "no grant for this workspace", run `hive grant create` for it.
- It cannot see Azure PRs or work-item titles yet: that waits on the Azure access fix (items 50595 and 49002 return TF401232).
- A terminal with no work-item id in its name shows under "no work item".

## Run it as an app

    ./lead-hub.sh        # starts the bridge if needed, opens Lead Hub in its own window

Add it to your app menu once:

    # make a launcher file in ~/.local/share/applications whose Exec is the full path of lead-hub.sh

In Chrome you can also use the install icon in the address bar (the page ships a manifest and icons).
Click **Alerts** in the top bar to get a desktop notification when a Claude terminal starts waiting for you.

## Mira (voice and text assistant)

Press **J** or click the orb (bottom right). Type or click the mic.
It understands: brief me, who is blocked, align the work, apply first/all, status of a person / work item / PR,
ask Mihir for status on 50980, open Claude on 51033, ask Claude/Codex to <task> (picks the repo), tell terminal 51033 to <text>, show the map.
Anything that sends or runs shows a confirm card first. Voice uses the browser speech service (Chrome sends audio to Google).
Bridge endpoints added: POST /api/agent (spawn an agent with a prompt) and POST /api/send (message a terminal). Both need the `x-lead-hub: 1` header and a known repo/tile; no permission mode is ever set.

## Real Azure data

Pull requests come from one of three places, the first that is set up:

1. a shared Lead Review Hub (its address in Setup, Connections, Azure DevOps),
2. a Lead Review Hub on this computer (read-only, from `~/.lead-review-hub/hub.db`),
3. Azure DevOps itself, with the address and personal access token from the same card (`azdirect.mjs`, read-only).

AI reviews exist only with a hub. Without one, the list, builds, comment threads and linked tickets are read straight from Azure DevOps.
Drafts are hidden. Work items are taken from PR titles and branch names (TFS-12345 and similar) until work-item access works.

## Terminals workspace

Terminals view = a developer console for your Claude / Codex terminals (via `hive ctl`):
live output stream per terminal (ANSI-stripped, tidy/raw toggle), a prompt line that sends to the selected terminal,
key buttons (Enter, Esc, arrows, y/n/1/2/3, Interrupt) for approval prompts, Sleep / Wake / Rename / Close, an Agents board, and a read-only git shell per repo.
Slash commands: `/new [agent] <task>`, `/interrupt`, `/keys Down,Enter`, `/sleep`, `/wake`, `/close`, `/rename`, `/git <args>`, `/clear`, `/help`.
Bridge endpoints: GET /api/term/stream (SSE), POST /api/term (keys, sleep, wake, close, rename), POST /api/git (read-only allowlist), plus /api/send, /api/agent, /api/open.
The git shell refuses anything that can write (commit, push, branch -D, stash drop, config, --output…).

## Setup: making Cortex yours

Nobody edits a file to use Cortex. Open **Preferences, Setup and connections** (it opens by itself the first time).

| Section | What you set |
| --- | --- |
| You | Your name and company. Used in the greeting and when Cortex writes for you |
| Connections | Azure DevOps (pull requests and tickets, one card; a review hub is optional), Cadence, Agent OS, Keka, Teams, screen control, phone. Each has a live check, and the first five have a switch |
| Projects | The folders of your code, and one line about them for the planner |
| Team areas | Who owns which part of the product, for owner suggestions on new tickets |
| This computer | Whether Node, Git, Claude Code and Hivemind are found |

How it is kept (`setup.mjs`):

- `~/.cortex/settings.json` holds what is not secret: name, addresses, switches, folders, team areas.
- A token or cookie goes to the file of its service (`tfs.json`, `cadence.json`, `keka.json`, `hub.json`), readable by you only. It is never sent back to the page: the page is only told that one is set.
- A part that is switched off answers "off" and contacts nobody.
- No company address is built in. An environment variable (`TFS_BASE`, `AOS_URL`, `CADENCE_URL`, `LEAD_REPOS`) still wins over Setup.
- Addresses and folders are read when the bridge starts, so Setup offers "Restart it now" after changing them.
- `GET /api/setup` gives the state, `GET /api/setup?check=1` also checks every connection (read only), `POST /api/setup` saves one change.

## Connections (Azure, Agentic-OS, Cadence, TFS)

The pill at the top right shows each source and opens a panel with its state, a start command if it is down, and an Open link.

- **Azure DevOps**: PRs read from Lead Review Hub when one is set up, otherwise straight from Azure DevOps with your token. Reviews need the hub.
- **Agentic-OS**: `GET /api/aos` reads `agentic-os-research/app/data/runs.db` read-only (squad tables only). Tasks waiting for approval or running become work items and squad runs on the map. An approval counts as yours only when you are the assignee. Set `AOS_DIR` / `AOS_URL` to change the location (default app port 3030).
- **Cadence**: link and status only (`CADENCE_URL`, default http://localhost:3000). It needs a login, so standups are not read yet.
- **TFS work items**: the on-prem server's pages open from item detail. Work-item data is not read.
- `GET /api/conn` returns the app/Docker status used by the panel. Restart the bridge after updating it.

## Jobs started from Ask

One sentence in Ask becomes a job: a short list of steps that run here and are followed live. The code is in `jobs/`.

| Where | What |
| --- | --- |
| `jobs/kinds/` | Every kind of job, one file each: follow-up, tfs-new, agent-os, work |
| `jobs/steps/` | Every step a job can have, one file each: ticket, folder, server, claude, tell, tfsnew, aos |
| `jobs/ways.mjs` | Which skill Claude uses for which work, and how it must report |
| `jobs/briefing.mjs` | What a new Claude terminal is told |
| `jobs/plan.mjs` | Sentence, to the form the AI fills, to a job |
| `jobs/run.mjs` | Doing the steps, and following the job |
| `tfs.mjs` | Everything that talks to TFS |
| `test/` | The saved checks, with a pretend TFS, hub and Hivemind |

Rules that hold for every kind and step:

- The AI only fills in a form. Nothing it writes is run as a command, and a number, branch or name the lead never gave is thrown away.
- A kind checks everything first and changes nothing. Only steps change things.
- What reaches other people or cannot be undone waits for a press. Everything else counts down and can be cancelled.
- Calls to TFS and Agent OS are plain API calls in code. Claude terminals are only for work on code.

To add a kind, a step or a way: write its file in the same shape as the others, add it to the `index.mjs` beside it, and add its cases to `test/cases.mjs`.

Before every change, and after:

```
node test/run.mjs          # every case, same result every time
node test/run.mjs --live   # the real sentences through the real AI (slow)
```

In Cortex, `/jobs` shows the kinds, steps and ways as the files describe themselves.

## The one standard for anything Cortex goes ahead with by itself

A Teams message, a new TFS item, an Agent OS task and work on code all follow it (the page side is `cortex/src/ui/countdown.ts`):

1. The card shows exactly what will go out, and its text can be changed on the card.
2. It counts down with the same line and the same three buttons in the same order: "<Do it> now", "Wait", "Cancel".
3. Esc, or a click into the text, is the same as Wait.
4. One switch, "Go ahead by itself after the countdown", turns counting down off for everything.
5. What reaches many people or cannot be undone never counts down: it waits for a press.
6. Afterwards the card says what happened in one line, with one button to open the result, or the reason and "Try again".

`node test/run.mjs --serve` keeps the pretend setup running, to click through it in a page.

## When what is triggered

`cortex/src/core/route.ts` is the one place that decides what a sentence in Ask is: a Teams message, a list of tickets, a job, a day-plan entry, a command or a plain question. The first rule that fits wins, and `/jobs` in Cortex prints the rules. `npm test` in `cortex` checks them against real sentences (`cortex/test/route.mjs`).

A Teams message is a job too (`jobs/kinds/message.mjs`): the page writes the text, because that has to be quick, and hands it over; the job shows it, counts down, sends it and reports. A job with nothing left to follow is finished when its steps are done and leaves the list of work in progress.

## Every action is a job

Whatever Cortex does outside itself goes through a job, from Ask or from a button: a Teams message (Ask, and the nudge, ask and request buttons), a new TFS item, adding a ticket to Agent OS, starting a task in Agent OS, and sending a day to Cadence. A button makes its job with `do: 'make'` and `pressed: true`: the press is the go-ahead, so the job runs at once and the button shows the outcome where it was pressed (`runJob` in `cortex/src/core/jobs.ts`). Not jobs, on purpose: reading, typing into a terminal you opened, and changes to work items, which are only proposed.

The tests can never reach a real account: `test/run.mjs` points `CORTEX_DIR` (the folder with every sign-in file) at an empty folder and the Cadence and Agent OS addresses at nothing. Keep it that way when a new outside system is added.

## Rules first, AI only when needed

A sentence that can only mean one thing is turned into the job form by a fixed rule, with no AI (`jobs/rules.mjs`; each kind owns its rule as `quick(text, c)`). The job is marked `how: 'rules'` and its card says "no AI". A rule must be sure: two wishes in one sentence, a question, an unknown word, or two rules that both fit all go to the AI as before. The AI is kept for what needs writing or judging: the wording of a message or a new TFS item, choosing a project or branch that was not named, and questions.

To add a rule: give the kind a `quick` and a `quickDoes` line (shown by `/jobs`), and add a case with `form: 'rules'` to `test/cases.mjs`, plus a sentence it must leave alone.

## Work from the phone

`phone.mjs` serves a small page to a paired Android phone on port 4320. Two switches in Preferences, both off at first:

1. **Connect my Android phone**: water, notes, ideas and reminders only.
2. **Work from the phone** (`phone-work.mjs`): the paired phone can say what to do, see the jobs, press Start, Wait, Cancel, Try again, tell a running job more, and send a Teams message after a press.

With Work on, the phone is given: job cards, the names, state and conversations of your Claude terminals, your tickets and open pull requests as short lines (for the home numbers, ticket lists and questions), and today's plan. It never gets chats, leave, other people's days, files or a shell. Screens: Brain (home), Work, Sessions, Day, Me, with one ask bar. A time log or plan line from the phone is handed to the computer's page, which files it with its own My Day logic, so Cortex must be open on the computer. A sentence from the phone goes through the same rules and planning as on the computer. A message from the phone always waits for a press and is made only when the name is exactly one direct chat. Starting a server, focusing a window and the button-only jobs are not offered to the phone.

It listens on 127.0.0.1 only. The phone reaches it through Tailscale (`tailscale serve --bg --https=8443 http://127.0.0.1:4320`), encrypted and only for devices on your tailnet; nothing on the office network, Wi-Fi or another VPN can. A phone not used for 30 days must be paired again, and each can be disconnected by itself in Preferences.

Page test at phone size: `node test/run.mjs --serve --keep` here, then in `cortex`: `node test/page/phone.mjs <bridge port> <phone port> <out dir>`.

## Notifications on the phone

`push.mjs` sends standard Web Push with Node's own crypto (no package). The phone asks its push service for an address and hands it to `/p/push`;
the computer keeps it with the paired phone in `personal.json`. What is sent is encrypted for that phone alone, and only real push services are written to.
It needs the secure (https) address, and the phone's yes. What rings: reminders (the computer's list, and those written on the phone), a job that waits
for your press or OK, a step that did not work, a Teams message sent, a Claude terminal that stops and waits, and what the computer's bell shows
(only while "Work from the phone" is on). `node test/run.mjs phone` checks it against a pretend push service and reads the message back the way a phone does.

## Talking from the phone

The phone only records. `POST /p/voice` (paired phone, Work on, audio up to 900 KB) holds the recording in memory until Cortex on the computer takes it with `GET /api/phone/voice` (needs `x-lead-hub: 1`), turns it into text with the local speech engine, and answers with `POST /api/phone {heard:{id,text|error}}`. Nothing is written to disk and nothing goes to a speech service. If Cortex is not open on the computer the phone is told so after 8 seconds. What is said never starts by itself: the phone sends `auto:false`, so the card waits for a press.

## The computer's screen from the phone

Each request from the phone carries the last lines of its conversation (`chat`, at most 1500 characters), so a follow-up such as "and the second one?" is understood by the planner and by the answers.

A third switch in Preferences, "Use the screen from the phone", off until you turn it on and only offered while Work from the phone is on. With it, saying or typing "use the desktop and search for …" (or "… on my desktop", or simply "desk dive, open …") on a paired phone shows the task with a Start button; nothing starts by asking. After Start, DeskDive works the screen as it does from the computer, in the mode set there. The phone gets the last steps in words, the state, and the question when it asks (Allow / No, an answer, or Continue), and can stop it. It gets no history and no settings, and a picture of the screen only when you tap "Show me" while a task works (one small picture, kept nowhere), and it cannot change the mode, log out or turn live control on. Passwords, codes and cards stay refused by the second model; sending, deleting and paying wait for the answer. After a task was started the phone stays in its screen mode until you leave it (or ten quiet minutes pass): the next thing typed there is the next step on the screen and starts at once, the next thing spoken waits for Start, and nothing of it goes to the planner. A notification comes when the task asks, finishes or stops. Routes: `POST /p/work/desk {do:'start',task}`, `{do:'stop'}`, `{do:'answer',id,yes,text}`; the state is the `desk` field of `/p/work/state`. The tests use a pretend screen (`CORTEX_DRIVE_FAKE`), never the real one.

## More from the phone

- **Health**: the app reports how it runs on the phone once a minute while open (frames per second, slow frames, page errors, screen size, how long speech took) to `POST /p/health`. Kept in memory only; read it with `GET /api/phone/health` (header `x-lead-hub: 1`).
- **One conversation**: `POST /p/talk {add:{you,say}}` and `/api/phone {said:{you,say}}` keep the last 80 requests of the phone and the computer in one list (`talk`), a line each. The phone shows the computer's under Recent; the computer shows the phone's under History.
- **Buttons on a notification**: a notification for a job that waits, or a screen task that asks, carries up to two buttons. The press is sent by the service worker with the phone's own key to `/p/work/do` or `/p/work/desk` only.
- **Step mode**: `{do:'start', task, step:true}` makes a screen task ask before every action, whatever is set on the computer.
- **Words while talking**: `POST /p/voice` with `x-part: 1` sends what was said so far; it is answered only when the computer is free and never waits.

## Pages on the phone

`POST /p/work/page {name}` with `reviews`, `tickets`, `agentos`, `alerts`, `team` or `usage` gives one shape for all: `{title, sub, note?, groups:[{name, none?, items:[{id?, t, sub?, at?, tags?, pct?, n?, dot?, q?}]}]}`. They only read (pull requests, your tickets, Agent OS tasks, the bell's history, usage numbers). Chats, leave and other people's hours are still never given to the phone. `q` is a question the phone asks Cortex when the line is tapped.

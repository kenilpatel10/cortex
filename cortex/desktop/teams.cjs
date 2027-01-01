// Teams in a window of Cortex. It does what the helper in Chrome does (teams-helper/bg.js), for a computer without Chrome:
// you sign in to Teams once in this window, and Cortex reads the chat list you can see and sends the messages you approve. Closing the window only hides it.
// The sign-in stays in this app's own browser storage. Only the bridge on this computer is asked for work, as with the helper.
// The window is a plain sandboxed browser page. teams-helper/page.js is put into it from here, beside the page and out of its reach, and only while the page is Teams.
const { app, BrowserWindow, session, ipcMain, shell } = require('electron'), path = require('node:path'), fs = require('node:fs')
const HOME = 'https://teams.microsoft.com', MINE = /^https:\/\/teams\.(cloud\.microsoft|microsoft\.com)\//, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let win = null, ses = null, looping = false, leaving = false, port = 4318, n0 = 0; const waits = new Map()
app.on('before-quit', () => { leaving = true })
const PAGE = path.join(__dirname, '..', 'teams-helper', 'page.js'), WORLD = 999 /* the world teams-preload.cjs runs in: the page script finds chrome.runtime there */
const web = (u) => /^https?:\/\//i.test(String(u || ''))
const ver = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'teams-helper', 'manifest.json'), 'utf8')).version } catch { return '1.0.0' } }
const hdr = () => ({ 'content-type': 'application/json', 'x-lead-hub': '1', 'x-helper': ver() }), api = () => `http://127.0.0.1:${port}/api/teams/helper`
const tell = (b) => fetch(api(), { method: 'POST', headers: hdr(), body: JSON.stringify(b) }).catch(() => {})
const store = () => (ses ??= (() => { const s = session.fromPartition('persist:teams'); s.setUserAgent(s.getUserAgent().replace(/ (Electron|cortex)\/\S+/gi, '')) // Teams refuses a browser it does not know
  s.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write')); return s })())
const live = () => win && !win.isDestroyed(), atTeams = () => live() && MINE.test(win.webContents.getURL())
ipcMain.on('teams:say', (e, m) => { if (atTeams() && e.sender === win.webContents && Array.isArray(m?.chats)) tell({ chats: m.chats }) })
ipcMain.on('teams:done', (e, n, r) => { if (atTeams() && e.sender === win.webContents) { waits.get(n)?.(r); waits.delete(n) } })
/** Each time a Teams page has loaded. The script guards itself against running twice. */
const inject = () => { if (!atTeams()) return; try { win.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: fs.readFileSync(PAGE, 'utf8') + '\n;0', url: 'cortex://teams-helper/page.js' }]).catch(() => {}) } catch { /* the helper folder is missing: Teams still opens, Cortex just reads nothing */ } }
async function run(c) {
  if (!atTeams()) return { ok: false, why: 'notab' }
  if (c.type === 'open') { win.show(); win.focus() }
  let r = await hand(c); if (r.why !== 'notlisted') return r
  // not in the list: nothing was typed yet. Go to the chat by its own address, and do it there
  try { await win.loadURL(new URL(win.webContents.getURL()).origin + '/l/chat/' + encodeURIComponent(c.id) + '/conversations') } catch { /* Teams moves on to its own page while loading: that counts as an error here */ }
  // tried again only while the page has no script yet ('reload': nothing was done). No answer in time is 'unsure', and is never sent a second time
  for (let i = 0; i < 30; i++) { await sleep(500); if (!atTeams()) continue; r = await hand({ ...c, here: true }); if (r.why !== 'reload') return r }
  return { ok: false, why: 'notfound' }
}
const hand = (c) => {
  const n = ++n0; return new Promise((done) => { waits.set(n, done); setTimeout(() => { if (waits.delete(n)) done({ ok: false, why: c.type === 'send' ? 'unsure' : 'slow' }) }, 75000); win.webContents.send('teams:do', n, { type: c.type, id: c.id, name: c.name, text: c.text, here: c.here === true }) })
}
async function loop() {
  if (looping) return; looping = true
  while (live()) {
    if (!atTeams()) { await sleep(3000); continue } // still on the sign-in pages
    try { const r = await fetch(api(), { headers: hdr(), cache: 'no-store', signal: AbortSignal.timeout(40000) }); if (!r.ok) { await sleep(5000); continue } const c = await r.json(); if (c.n) tell({ n: c.n, ...(await run(c)) }) } catch { await sleep(5000) }
  }
  looping = false
}
/** Open the Teams window (or bring it forward). show: false keeps it out of sight, for the start of Cortex. url: a link into Teams (one chat, one meeting) to go to. */
function open(icon, bport, show = true, url = '') {
  port = bport || port; let to = ''; try { if (MINE.test(url) && new URL(url).pathname.length > 1) to = url } catch { /* not a link: the start page */ }
  if (live()) { if (to) win.loadURL(to); if (show) { win.show(); win.focus() } return }
  win = new BrowserWindow({ width: 1280, height: 860, show, title: 'Teams', icon, autoHideMenuBar: true, webPreferences: { session: store(), preload: path.join(__dirname, 'teams-preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false } })
  win.webContents.setWindowOpenHandler(({ url }) => { if (web(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, u) => { if (!web(u)) e.preventDefault() }); win.webContents.on('will-redirect', (e, u) => { if (!web(u)) e.preventDefault() }) // sign-in moves between web pages; nothing else is followed
  win.webContents.on('dom-ready', inject)
  win.on('close', (e) => { if (!leaving) { e.preventDefault(); win.hide() } }); win.on('closed', () => { win = null })
  win.loadURL(to || HOME); void loop()
}
/** At the start of Cortex: when you signed in here before, Teams comes back by itself, out of sight. */
async function resume(icon, bport) { try { const c = await store().cookies.get({}); if (c.some((x) => /(^|\.)teams\.(cloud\.microsoft|microsoft\.com)$/.test(x.domain || ''))) open(icon, bport, false) } catch { /* no Teams yet */ } }
module.exports = { open, resume, is: (url) => MINE.test(url) || /^https:\/\/teams\.(cloud\.microsoft|microsoft\.com)\/?$/.test(url) }

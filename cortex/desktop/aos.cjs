// Cortex's own signed-in line to Agent OS. You sign in once on Agent OS's real login page, in a window Cortex opens; the password goes to Agent OS only.
// The session stays in this app's browser storage (as it would in Chrome) and is never given to the page, the bridge or a file. The bridge asks here for the few calls listed below and gets back only their answers.
const { BrowserWindow, session } = require('electron'), path = require('path'), fs = require('fs'), os = require('os')
// the address comes from Setup (Connections, Agent OS); no address is built in
const saved = () => { try { return String(JSON.parse(fs.readFileSync(path.join(process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), 'settings.json'), 'utf8')).urls?.aos || '') } catch { return '' } }
let BASE = ''; const COOKIE = 'agentic_session', ID = /^[\w-]{1,64}$/
let win = null, refreshed = 0, ses = null
const store = () => (ses ??= (() => { const s = session.fromPartition('persist:agentos'); s.setPermissionRequestHandler((_w, _p, cb) => cb(false)); s.on('will-download', (e) => e.preventDefault()); return s })())
const signedIn = async () => (await store().cookies.get({ url: BASE, name: COOKIE })).length > 0
async function call(method, p, body, ms = 30000) {
  const r = await store().fetch(BASE + p, { method, redirect: 'manual', credentials: 'include', signal: AbortSignal.timeout(ms), ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  let j = null; try { j = await r.json() } catch { /* not JSON */ } return { status: r.status, body: j }
}
/** Agent OS gives a session seven days and renews it while it is used. */
async function keep() { if (Date.now() - refreshed < 6 * 3600e3) return; refreshed = Date.now(); await call('POST', '/api/auth/refresh').catch(() => { refreshed = 0 }) }
function signIn(icon, done) {
  if (win && !win.isDestroyed()) { win.show(); return win.focus() }
  win = new BrowserWindow({ width: 1040, height: 800, title: 'Sign in to Agent OS', icon, autoHideMenuBar: true, webPreferences: { session: store(), contextIsolation: true, sandbox: true } })
  const mine = (u) => { try { return new URL(u).origin === new URL(BASE).origin } catch { return false } }
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', (e, u) => { if (!mine(u)) e.preventDefault() })
  const look = async () => { if (!win || win.isDestroyed()) return; const at = win.webContents.getURL(); if (mine(at) && !/\/(login|register|reset|pending-approval)/.test(at) && await signedIn()) { refreshed = Date.now(); win.close(); done() } }
  win.webContents.on('did-navigate', look); win.webContents.on('did-navigate-in-page', look); win.on('closed', () => { win = null }); win.loadURL(BASE + '/login')
}
/** The only calls that can be made from here. */
async function handle(op, b, icon, done) {
  BASE = (process.env.AOS_URL || saved()).replace(/\/$/, '') // read each time: a change in Setup works without closing Cortex
  if (!BASE) return { ok: false, error: 'Agent OS has no address yet. Add it in Setup, Connections, Agent OS.' }
  if (op === 'signin') { signIn(icon, done); return { ok: true } }
  if (op === 'signout') { await store().clearStorageData(); return { ok: true } }
  if (!await signedIn()) return { ok: false, signin: true }
  try {
    await keep(); let r
    if (op === 'list') r = await call('GET', '/api/squad/tasks?stages=1&scope=all', undefined, 10000)
    else if (op === 'create') r = await call('POST', '/api/squad/tasks', { ...b.task, defer_start: true }) // never starts the paid first stage by itself
    else if (op === 'start' && ID.test(b.id || '')) r = await call('POST', `/api/squad/tasks/${b.id}/start`, {})
    else return { ok: false, error: 'Unknown request' }
    if (r.status === 401) return { ok: false, signin: true }
    return r.status >= 200 && r.status < 300 && r.body ? { ok: true, data: r.body } : { ok: false, status: r.status, error: r.body?.error || `Agent OS answered ${r.status}` }
  } catch (e) { return { ok: false, error: 'Agent OS is not reachable: ' + String(e.message || e).slice(0, 120), away: true } }
}
module.exports = { handle }

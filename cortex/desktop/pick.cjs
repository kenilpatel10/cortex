// Selected text, from any app: select something, press the shortcut (Option+S), and the same menu as in Terminals comes up at the pointer.
// Copying twice in a row (Command+C, Command+C) does the same with what was copied, and needs no permission: see twice() below.
// It is a see-through sheet over the screen the pointer is on; the menu is drawn in it (pick.html). Only the menu takes clicks, the rest goes to the app behind.
// The text comes from Cortex's own windows directly, and from other apps through the Mac helper (bridge/hands), which needs Accessibility. Without it, what you copied last is used.
const { BrowserWindow, ipcMain, screen, clipboard, shell, systemPreferences } = require('electron'), path = require('path'), os = require('os'), fs = require('fs'), { spawn } = require('child_process'), { allowHow } = require('../../bridge/mac-allow.cjs')
const MAC = process.platform === 'darwin'
let D = null, win = null, rects = [], hold = false, poll = null, inside = null, busy = false, shown = 0, origin = { x: 0, y: 0 }
const mine = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents
const GET = `(()=>{const a=document.activeElement,s=String(getSelection());if(s.trim())return s;if(a&&a.type!=='password'&&typeof a.selectionStart==='number'&&a.selectionEnd>a.selectionStart)return a.value.slice(a.selectionStart,a.selectionEnd);return window.cortexPicked?.()||''})()`
/** What was copied, as text. Newer Electron answers with a promise, older with the text itself: both are right here. */
const clip = async (kind) => { try { return String(await (kind ? clipboard.selection?.readText() : clipboard.readText()) || '') } catch { return '' } }
/** What is selected now, before the sheet takes the keyboard. */
async function read() {
  const own = BrowserWindow.getFocusedWindow()
  if (own && own !== win) { const t = await own.webContents.executeJavaScript(GET, true).catch(() => ''); return { text: String(t || ''), app: own === D.main() ? 'Cortex' : own.getTitle() || 'Cortex' } }
  if (!MAC) return { text: await clip('selection') || await clip(), app: 'another app' }
  const r = await fetch(`http://127.0.0.1:${D.bport}/api/picked`, { method: 'POST', headers: { 'x-lead-hub': '1', ...D.keyh() }, signal: AbortSignal.timeout(7000) }).then((x) => x.json()).catch(() => null)
  if (r?.ok) return { text: r.text, app: r.app || 'another app', why: r.secure ? 'secure' : '' }
  return { text: r?.perm ? await clip() : '', app: 'what you copied', why: r?.perm ? 'perm' : 'off' }
}
function watch() {
  if (poll) return; poll = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) { clearInterval(poll); poll = null; inside = null; return }
    const p = screen.getCursorScreenPoint(), x = p.x - origin.x, y = p.y - origin.y, on = hold || rects.some((r) => x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 4)
    if (on !== inside) { inside = on; try { win.setIgnoreMouseEvents(!on) } catch { /* the window is going away */ } }
  }, 40)
}
function make() {
  win = new BrowserWindow({ width: 800, height: 600, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, enableLargerThanScreen: true, acceptFirstMouse: true, ...(MAC ? { type: 'panel' } : {}), title: 'Selected text', icon: D.icon, backgroundColor: '#00000000', webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'pick-preload.cjs') } })
  win.setAlwaysOnTop(true, 'screen-saver'); try { if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }) } catch { /* an older system */ }
  win.on('closed', () => { win = null }); win.on('blur', () => { if (Date.now() - shown > 400 && win && !win.isDestroyed()) win.webContents.send('pick:left') })
  win.webContents.setWindowOpenHandler(({ url }) => { D.openOut(url); return { action: 'deny' } }); win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.setIgnoreMouseEvents(true); return win.loadURL(`http://127.0.0.1:${D.port}/pick.html`).catch(() => {})
}
async function run(ready) {
  if (busy) return; busy = true
  try {
    const at = screen.getCursorScreenPoint(), got = ready || await read(); if (!win || win.isDestroyed()) await make(); if (!win || win.isDestroyed()) return
    const w = screen.getDisplayNearestPoint(at).workArea; origin = { x: w.x, y: w.y }; win.setBounds(w); rects = []; hold = false; inside = null; win.setIgnoreMouseEvents(true)
    shown = Date.now(); win.show(); win.focus(); win.webContents.focus(); watch(); win.webContents.send('pick:show', { ...got, how: got.why === 'perm' ? allowHow() : '', x: at.x - w.x, y: at.y - w.y })
  } finally { busy = false }
}
/** Command+C twice, in any app. The Mac helper only counts (hands.swift, copies); the text is read here, once, after the second press, and not when a password program marked it as secret.
 *  The helper may still be being built when Cortex starts, or be an older one that ends at once: it is started again after a while. */
let counter = null, bye = false
function twice() {
  if (!MAC || counter || bye) return; const again = () => { counter = null; if (!bye) setTimeout(twice, 20000).unref?.() }
  const bin = process.env.CORTEX_HANDS || path.join(os.homedir(), '.cortex', 'bin', 'cortex-hands'); if (!fs.existsSync(bin)) return again()
  const p = counter = spawn(bin, ['--copies'], { stdio: ['ignore', 'pipe', 'ignore'] }); let b = '', over = false; const end = () => { if (!over) { over = true; again() } }
  p.on('error', end); p.on('close', end)
  p.stdout.setEncoding('utf8').on('data', (c) => { b += c; let i; while ((i = b.indexOf('\n')) >= 0) { let j = null; try { j = JSON.parse(b.slice(0, i)) } catch { /* not for us */ } b = b.slice(i + 1); if (j?.twice) void copied(j).catch(() => {}) } })
}
async function copied(j) {
  if (!D.on()) return; const app = String(j.app || '').slice(0, 80) || 'another app'; if (j.secure) return void run({ text: '', app, why: 'secure' })
  const text = await clip(); if (text.trim().length > 1) void run({ text, app, why: '' }) // a picture or a file copied twice is not for this
}
/** `d`: on() whether Use selected text is switched on, port (the pages), bport (the service), keyh() its key as a header, icon, openOut(url), toMain(event, detail), main() the Cortex window. */
function init(d) {
  D = d
  ipcMain.on('pick:rects', (e, l, h) => { if (!mine(e) || !Array.isArray(l)) return; rects = l.slice(0, 12).map((r) => ({ x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0 })); hold = h === true })
  ipcMain.on('pick:hide', (e) => { if (mine(e)) win.hide() }); ipcMain.on('pick:rest', (e) => { if (mine(e)) win.blur() })
  ipcMain.on('pick:main', (e, ev, x) => { if (!mine(e)) return; if (ev === 'cortex:terminal') D.toMain(ev, String(x || '').slice(0, 120)); else if (ev === 'cortex:put' && x && typeof x === 'object') D.toMain(ev, { id: String(x.id || '').slice(0, 120), text: String(x.text || '').slice(0, 40000) }) })
  ipcMain.on('pick:allow', (e) => { if (!mine(e) || !MAC) return; win.hide(); try { systemPreferences.isTrustedAccessibilityClient(true) } catch { /* the page below says it too */ } void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility') })
  twice(); require('electron').app.on('before-quit', () => { bye = true; counter?.kill() })
  return { run: () => run() }
}
module.exports = { init }

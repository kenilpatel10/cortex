// Ask from anywhere: a small island that comes up over whatever app you are in, by a system-wide shortcut, to type or say a request to Cortex.
// It is its own window (the page is quick.html), so Cortex itself stays where it was, hidden or not.
//   Option+Space        type            (if another app holds it: Control+Option+A)
//   Option+Shift+Space  talk            (if another app holds it: Control+Option+V)
// Where the system gives apps no global shortcuts (GNOME on Wayland), a system shortcut can run: electron desktop/main.cjs --ask  (or --voice).
// The window is a fixed, see-through sheet; the island is drawn inside it and changes size by itself, which is what lets it open, close and shrink smoothly.
// Clicks outside the island go through to the app behind. At the top it sits level with the screen's edge, so on a MacBook it grows out of the notch.
const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require('electron'), path = require('path'), fs = require('fs')
const W = 820, H = 740, MAC = process.platform === 'darwin'
let win = null, D = null, keys = { ask: '', voice: '' }, shownAt = 0, rect = null, poll = null, inside = null, lay = { at: 'top', notch: false, nh: 0, nw: 0 }
const mine = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents, nice = (k) => k.replace('Alt', MAC ? 'Option' : 'Alt').replace(/\+/g, ' + ')
// Where the island sits: top, centre or bottom of the screen the pointer is on, or wherever you dragged it ('free'). Kept in a small file, so it comes back there.
const FILE = () => path.join(app.getPath('userData'), 'quick.json'); let at = { mode: 'top', x: 0, y: 0, stay: true }, moving = false, parked = false
const load = () => { try { const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')); if (['top', 'center', 'bottom', 'free'].includes(j.mode)) at = { mode: j.mode, x: +j.x || 0, y: +j.y || 0, stay: j.stay !== false } } catch { /* first use: the top */ } }, save = () => { try { fs.writeFileSync(FILE(), JSON.stringify(at)) } catch { /* not kept */ } }
/** Put the sheet where the island belongs, and work out what the page must know: is there a notch here, and how tall is the menu bar it merges with. */
function place(same, home) {
  // `home`: nobody asked for it (Cortex starting, an alert): it goes to the MacBook's own screen, where the notch is
  const disp = same ? screen.getDisplayMatching(win.getBounds()) : (home && screen.getAllDisplays().find((x) => x.internal)) || screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), d = disp.workArea, b = disp.bounds, bar = MAC ? Math.max(0, d.y - b.y) : 0
  let x = Math.round(d.x + (d.width - W) / 2), y
  if (at.mode === 'bottom') y = d.y + d.height - H - 10; else if (at.mode === 'center') y = Math.round(d.y + (d.height - H) / 2); else if (at.mode === 'free') { const o = screen.getDisplayMatching({ x: at.x, y: at.y, width: W, height: 200 }).workArea; x = Math.max(o.x - 60, Math.min(o.x + o.width - W + 60, at.x)); y = Math.max(o.y, Math.min(o.y + o.height - 160, at.y)) } else y = b.y
  // a MacBook's own screen with a tall menu bar has the camera notch in the middle of it; its width is close to a ninth of the screen
  const top = at.mode === 'top', notch = top && MAC && disp.internal === true && bar >= 32; lay = { stay: at.stay, at: at.mode, notch, nh: top ? bar : 0, nw: notch ? Math.round(Math.max(180, b.width * 0.112)) : 0 }
  moving = true; win.setBounds({ x, y, width: W, height: H }); setTimeout(() => { moving = false }, 150)
}
// Only the island takes clicks; the rest of the sheet lets them through to the app behind. The page says where the island is, and the pointer is looked at
// a few times a second while the sheet is up. (Asking the system to pass the pointer's moves on to a see-through window proved unreliable for a panel.)
function watch() {
  if (poll) return; poll = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) { clearInterval(poll); poll = null; inside = null; return }
    const p = screen.getCursorScreenPoint(), b = win.getBounds(), on = !!rect && p.x >= b.x + rect.x - 6 && p.x <= b.x + rect.x + rect.w + 6 && p.y >= b.y + rect.y - 2 && p.y <= b.y + rect.y + rect.h + 6
    if (on !== inside) { inside = on; win.webContents.send('quick:over', on); try { win.setIgnoreMouseEvents(!on) } catch { /* the window is going away */ } }
  }, 45)
}
/** Bring the island up. Pressed again while it is in front, the page decides: put it away, or shrink it if it holds an answer. `voice` starts listening at once. */
function open(voice, soft) {
  const fresh = !win || win.isDestroyed(); parked = false
  if (fresh) {
    // a panel on macOS: it takes the keyboard without bringing Cortex forward, and may sit over the menu bar
    win = new BrowserWindow({ width: W, height: H, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, enableLargerThanScreen: true, acceptFirstMouse: true, ...(MAC ? { type: 'panel' } : {}), title: 'Ask Cortex', icon: D.icon, backgroundColor: '#00000000', webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'quick-preload.cjs') } })
    win.setAlwaysOnTop(true, 'screen-saver'); try { if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }) } catch { /* an older system: it stays on its own desktop */ }
    win.on('closed', () => { win = null }); win.on('blur', () => { if (Date.now() - shownAt > 400 && win && !win.isDestroyed() && win.isVisible()) win.webContents.send('quick:blur') })
    win.on('moved', () => { if (moving || !win || win.isDestroyed()) return; const b = win.getBounds(); at = { ...at, mode: 'free', x: b.x, y: b.y }; save(); lay = { stay: at.stay, at: 'free', notch: false, nh: 0, nw: 0 }; win.webContents.send('quick:lay', lay) })
    win.webContents.setWindowOpenHandler(({ url }) => { D.openOut(url); return { action: 'deny' } }); win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.setIgnoreMouseEvents(true); inside = null
    win.loadURL(`http://127.0.0.1:${D.port}/quick.html?ask=${encodeURIComponent(nice(keys.ask))}&voice=${encodeURIComponent(nice(keys.voice))}`)
  }
  const show = () => {
    if (!win || win.isDestroyed()) return; const was = win.isVisible() && win.isFocused(); if (!win.isVisible()) place(false, !!soft); shownAt = Date.now()
    // soft: it only shows itself (the small sign, or an alert); the keyboard stays where it is
    if (soft) { win.showInactive(); watch(); if (soft === 'sign') win.webContents.send('quick:show', { mini: true, ...lay }); return }
    win.show(); win.focus(); win.webContents.focus(); watch(); win.webContents.send('quick:show', { voice: !!voice, again: was, ...lay })
  }
  if (fresh) win.webContents.once('did-finish-load', show); else show()
}
/** `d`: port (where the pages are served), icon, openOut(url), toMain(event, detail) which brings Cortex forward and hands it an event. Returns the shortcuts that were won. */
function init(d) {
  D = d; load()
  const first = (list, f) => { for (const c of list) { try { if (globalShortcut.register(c, f)) return c } catch { /* not a combination this system knows */ } } return '' }
  // a held shortcut repeats like any held key on macOS: only the first press counts
  const once = (f) => { let last = 0; return () => { const now = Date.now(), held = now - last < 450; last = now; if (!held) f() } }
  keys.ask = first(MAC ? ['Alt+Space', 'Control+Alt+A'] : ['Control+Alt+A', 'Super+Alt+A'], once(() => open(false))); keys.voice = first(MAC ? ['Alt+Shift+Space', 'Control+Alt+V'] : ['Control+Alt+V', 'Super+Alt+V'], once(() => open(true)))
  ipcMain.on('quick:hide', (e) => { if (mine(e)) win.hide() })
  // an alert wants to come out of the notch. While Cortex itself is in front it shows its own, so this one stays in
  ipcMain.on('quick:peek', (e) => { if (mine(e) && !win.isVisible() && !D.mainFront?.()) { place(false, true); win.webContents.send('quick:lay', lay); win.showInactive(); watch() } })
  // shrunk to its small sign: the keyboard goes back to the app you were in
  ipcMain.on('quick:rest', (e) => { if (mine(e)) win.blur() })
  ipcMain.on('quick:focus', (e) => { if (mine(e)) { shownAt = Date.now(); win.focus(); win.webContents.focus() } })
  // where the island is inside the sheet (it changes as it opens, shrinks and grows)
  ipcMain.on('quick:rect', (e, r) => { if (!mine(e)) return; rect = r && Number(r.w) > 0 ? { x: +r.x || 0, y: +r.y || 0, w: +r.w, h: +r.h || 0 } : null; inside = null })
  ipcMain.on('quick:place', (e, where) => { if (!mine(e) || !['top', 'center', 'bottom'].includes(where)) return; at = { ...at, mode: where, x: 0, y: 0 }; save(); place(true); win.webContents.send('quick:lay', lay) })
  // "Open in Cortex": the main window comes forward with Ask in its full view, and is given what was asked and answered here so the talk goes on there
  ipcMain.on('quick:open', (e, turns) => { if (!mine(e)) return; win.hide(); D.toMain('cortex:ask-full', Array.isArray(turns) ? turns.slice(-6).map((t) => ({ q: String(t?.q ?? '').slice(0, 2000), a: String(t?.a ?? '').slice(0, 12000) })) : []) })
  // Cortex's own window has an island of its own under the notch: while that window is in front the sign steps back, and returns to the notch when you leave Cortex
  const away = (on) => { if (on) { parked = at.stay; if (win && !win.isDestroyed() && win.isVisible() && !win.isFocused()) win.hide() } else if (parked && at.stay) { parked = false; open(false, 'sign') } }
  const setPlace = (where) => { if (!['top', 'center', 'bottom'].includes(where)) return; at = { ...at, mode: where, x: 0, y: 0 }; save(); if (win && !win.isDestroyed() && win.isVisible()) { place(true); win.webContents.send('quick:lay', lay) } }
  return { away, place: () => at.mode, setPlace, stay: () => at.stay, setStay: (on) => { at.stay = !!on; save(); if (on) open(false, 'sign'); else if (win && !win.isDestroyed() && !win.isFocused()) win.hide() }, sign: () => { if (at.stay) open(false, 'sign') }, open, probe: () => ({ inside, rect }), keys: () => ({ ask: keys.ask ? nice(keys.ask) : '', voice: keys.voice ? nice(keys.voice) : '' }) }
}
module.exports = { init }

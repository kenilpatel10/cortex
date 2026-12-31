// The live wallpaper: Cortex's particle brain, moving, behind the desktop icons of every screen. One see-nothing-through window per screen at the desktop's own level:
// it never takes a click or the keyboard, and the system stops drawing it while other windows cover it. It matches the still picture set as the Mac's wallpaper
// (Pictures/Cortex), so the lock screen and the desktop look like one thing. Off by default; the switch is in the tray menu and is kept in wall.json.
const { app, BrowserWindow, screen, powerMonitor } = require('electron'), path = require('path'), fs = require('fs')
let wins = [], D = null, on = false, again = null
const FILE = () => path.join(app.getPath('userData'), 'wall.json'), save = () => { try { fs.writeFileSync(FILE(), JSON.stringify({ on })) } catch { /* not kept */ } }
function close() { for (const w of wins) { try { if (!w.isDestroyed()) w.destroy() } catch { /* already gone */ } } wins = [] }
function open() {
  close()
  for (const d of screen.getAllDisplays()) {
    const w = new BrowserWindow({ ...d.bounds, type: 'desktop', show: false, frame: false, focusable: false, skipTaskbar: true, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, enableLargerThanScreen: true, backgroundColor: '#03050b', title: 'Cortex wallpaper', webPreferences: { contextIsolation: true, sandbox: true } })
    w.setIgnoreMouseEvents(true); try { w.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true }) } catch { /* it stays on one desktop */ }
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.loadURL(`http://127.0.0.1:${D.port}/wall.html`); w.once('ready-to-show', () => { if (!w.isDestroyed()) { w.setBounds(d.bounds); w.showInactive() } }); wins.push(w)
  }
}
/** `d`: port (where the pages are served). Starts it if it was left on. */
function init(d) {
  D = d; try { on = JSON.parse(fs.readFileSync(FILE(), 'utf8')).on === true } catch { /* first use: off */ }
  // a screen plugged in, taken away or changed: lay the windows out again, once things have settled
  const relay = () => { clearTimeout(again); again = setTimeout(() => { if (on && !powerMonitor.isOnBatteryPower()) open() }, 1500) }; screen.on('display-added', relay); screen.on('display-removed', relay); screen.on('display-metrics-changed', relay)
  // on battery it steps aside: the still picture of the same brain is the Mac's wallpaper underneath, so the desktop looks the same and costs nothing
  const fit = () => { const want = on && !powerMonitor.isOnBatteryPower(); if (want && !wins.length) open(); else if (!want) close() }; powerMonitor.on('on-battery', fit); powerMonitor.on('on-ac', fit)
  fit()
  return { on: () => on, set: (v) => { on = !!v; save(); fit() }, count: () => wins.length }
}
module.exports = { init }

// Cortex desktop shell (Electron).
//  - serves the built app on 127.0.0.1:5181 and proxies /api to the Lead Hub bridge, starting the bridge itself and restarting it if it dies
//  - keeps running in the background (tray) when the window is closed, so reminders and PR / Lead Review notifications still arrive
//  - can start when you log in to the computer (tray menu: "Start at login")
//  - rebuilds the app in the background when the source is newer than the build, then reloads
const { app, BrowserWindow, Menu, Tray, nativeImage, shell, session, ipcMain, globalShortcut } = require('electron')
/* The desktop matches a window to its launcher by this class; without it the dock shows the default Electron icon. */
if (process.platform === 'linux') { app.commandLine.appendSwitch('class', 'cortex'); try { app.setDesktopName('cortex.desktop') } catch { /* older Electron */ } }
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process')
const aos = require('./aos.cjs')
const ROOT = path.join(__dirname, '..'), DIST = path.join(ROOT, 'dist'), BRIDGE = path.resolve(ROOT, '..', 'lead-hub', 'bridge.mjs'), BPORT = +(process.env.LEAD_HUB_PORT || 4318), PORT = +(process.env.CORTEX_PORT || 5181)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.glsl': 'text/plain' }
const AUTOSTART = path.join(os.homedir(), '.config', 'autostart', 'cortex.desktop')
const hiddenStart = process.argv.includes('--hidden')
let hubProc = null, bridgeProc = null, win = null, tray = null, quitting = false, watchdog = null

/** Programs the bridge shells out to (hive, claude, git) live in user folders that a login session does not put on PATH. */
function richPath() {
  const home = os.homedir(), extra = [path.join(home, '.local', 'bin'), '/usr/local/bin', '/usr/bin', '/bin']
  try {
    const base = path.join(home, '.nvm', 'versions', 'node'), num = (v) => v.replace(/^v/, '').split('.').map(Number)
    const vs = fs.readdirSync(base).sort((x, y) => { const a = num(x), b = num(y); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0 }) // newest first (the bridge needs node:sqlite, Node 22.5+)
    extra.unshift(...vs.map((v) => path.join(base, v, 'bin')))
  } catch { /* no nvm */ }
  return [...new Set([...extra, ...(process.env.PATH || '').split(':')])].filter(Boolean).join(':')
}
const nodeBin = () => { for (const p of richPath().split(':')) { const f = path.join(p, 'node'); try { fs.accessSync(f, fs.constants.X_OK); return f } catch { /* next */ } } return null }

const up = () => new Promise((r) => { const q = http.get({ host: '127.0.0.1', port: BPORT, path: '/api/conn', timeout: 1500 }, (s) => { s.resume(); r(true) }); q.on('error', () => r(false)); q.on('timeout', () => { q.destroy(); r(false) }) })
async function ensureBridge() {
  if (quitting || !fs.existsSync(BRIDGE) || await up()) return
  const node = nodeBin()
  // prefer a real Node (the bridge needs node:sqlite); fall back to Electron's own Node
  bridgeProc = node ? spawn(node, [BRIDGE], { cwd: path.dirname(BRIDGE), env: { ...process.env, PATH: richPath() }, stdio: 'ignore' })
    : spawn(process.execPath, [BRIDGE], { cwd: path.dirname(BRIDGE), env: { ...process.env, PATH: richPath(), ELECTRON_RUN_AS_NODE: '1' }, stdio: 'ignore' })
  bridgeProc.on('exit', () => { bridgeProc = null })
  for (let i = 0; i < 24 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250))
}

/** The Lead Review Hub (Azure PR sync, review runs) on :4317. Started when it is not already running, and restarted if it dies. */
const HUB = path.resolve(ROOT, '..', '..', 'lead-review-hub'), HPORT = 4317
const hubUp = () => new Promise((r) => { const q = http.get({ host: '127.0.0.1', port: HPORT, path: '/api/sync', timeout: 1500 }, (s) => { s.resume(); r(true) }); q.on('error', () => r(false)); q.on('timeout', () => { q.destroy(); r(false) }) })
async function ensureHub() {
  if (quitting || process.env.LRH_URL || fs.existsSync(path.join(os.homedir(), '.cortex', 'hub.json')) || !fs.existsSync(path.join(HUB, 'server', 'index.js')) || await hubUp()) return // a shared hub is configured: do not start a local one
  const node = nodeBin(); if (!node) return
  hubProc = spawn(node, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: HUB, env: { ...process.env, PATH: richPath() }, stdio: 'ignore' })
  hubProc.on('exit', () => { hubProc = null })
}

function serve() {
  return new Promise((resolve) => {
    http.createServer((req, res) => {
      if (req.url === '/shell/aos') { // Agent OS, for the bridge on this computer only: web pages cannot send the header, and a page under another name is refused
        if (req.method !== 'POST' || req.headers['x-lead-hub'] !== '1' || req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) { res.writeHead(403); return res.end() }
        let b = ''; req.on('data', (c) => { b += c; if (b.length > 200000) req.destroy() }); return req.on('end', async () => { let j = {}; try { j = JSON.parse(b) } catch { /* refused below */ }
          const r = await aos.handle(j.op, j, path.join(__dirname, 'icon.png'), showWindow).catch((e) => ({ ok: false, error: String(e.message || e) })); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r)) })
      }
      if (req.url.startsWith('/api')) {
        const p = http.request({ host: '127.0.0.1', port: BPORT, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res) })
        p.on('error', () => { res.writeHead(502); res.end('bridge not running') }); return req.pipe(p)
      }
      let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!f.startsWith(DIST)) { res.writeHead(403); return res.end() }
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' }); fs.createReadStream(f).pipe(res)
    }).listen(PORT, '127.0.0.1', resolve)
  })
}

/** If the source changed since the last build (for example after an update), build again in the background and reload when done. */
function newest(dir) { let m = 0; try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); m = Math.max(m, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs) } } catch { /* ignore */ } return m }
function rebuildIfStale() {
  try {
    const built = fs.statSync(path.join(DIST, 'index.html')).mtimeMs
    if (newest(path.join(ROOT, 'src')) <= built) return
  } catch { /* no build yet: build */ }
  const node = nodeBin(); const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'); if (!node || !fs.existsSync(vite)) return
  const b = spawn(node, [vite, 'build'], { cwd: ROOT, env: { ...process.env, PATH: richPath() }, stdio: 'ignore' })
  b.on('exit', (code) => { if (code === 0 && win && !win.isDestroyed()) win.webContents.reloadIgnoringCache() })
}

const autostartOn = () => fs.existsSync(AUTOSTART)
function setAutostart(on) {
  try {
    if (!on) { fs.rmSync(AUTOSTART, { force: true }); return }
    fs.mkdirSync(path.dirname(AUTOSTART), { recursive: true })
    const exec = `${process.execPath} ${path.join(ROOT, 'desktop', 'main.cjs')} --no-sandbox`
    fs.writeFileSync(AUTOSTART, `[Desktop Entry]\nType=Application\nName=Cortex\nComment=Morning command center\nExec=env PATH="${richPath()}" ${exec}\nPath=${ROOT}\nTerminal=false\nX-GNOME-Autostart-enabled=true\nX-GNOME-Autostart-Delay=6\nCategories=Development;\n`)
  } catch { /* read-only home */ }
}

function showWindow() { if (!win || win.isDestroyed()) return createWindow(); if (win.isFocused()) return; if (win.isMinimized()) win.restore(); if (process.env.WAYLAND_DISPLAY) win.hide(); win.show(); win.focus() } // GNOME does not let a window raise itself, but a newly opened one comes to the front: so close and open it
function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 900, show: !hiddenStart, backgroundColor: '#05070f', title: 'Cortex', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true, webPreferences: { backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true } })
  if (!hiddenStart) win.maximize()
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`http://127.0.0.1:${PORT}`)) { e.preventDefault(); shell.openExternal(url) } })
  // closing the window keeps Cortex running in the tray; quit from the tray menu (or launch the app again to bring the window back)
  win.on('close', (e) => { if (!quitting && tray) { e.preventDefault(); win.hide() } })
  win.loadURL(`http://127.0.0.1:${PORT}/`)
}
/** The small capture window: save a thought, idea or reminder without opening Cortex itself. */
let cap = null
function captureWindow() {
  if (cap && !cap.isDestroyed()) { cap.show(); return cap.focus() }
  cap = new BrowserWindow({ width: 560, height: 210, resizable: false, minimizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: true, backgroundColor: '#0b101d', title: 'Cortex capture', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true, webPreferences: { contextIsolation: true } })
  cap.on('closed', () => { cap = null }); cap.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); cap.loadURL(`http://127.0.0.1:${PORT}/capture.html`)
}
function buildTray() {
  try {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 22, height: 22 })); tray.setToolTip('Cortex')
    const menu = () => Menu.buildFromTemplate([
      { label: 'Capture a thought…', click: captureWindow },
      { label: 'Open Cortex', click: showWindow },
      { label: 'Start at login', type: 'checkbox', checked: autostartOn(), click: (i) => setAutostart(i.checked) },
      { type: 'separator' },
      { label: 'Quit Cortex', click: () => { quitting = true; app.quit() } },
    ])
    tray.setContextMenu(menu()); tray.on('click', showWindow)
  } catch { tray = null }
}

const lock = app.requestSingleInstanceLock(); if (!lock) app.quit()
// a system shortcut can run: electron desktop/main.cjs --capture (or --log); the running app answers
app.on('second-instance', (_e, argv) => { if (argv.includes('--capture')) captureWindow(); else if (argv.includes('--log')) openLog(); else if (argv.includes('--talk')) say('cortex:talk-screen'); else if (argv.includes('--stop')) say('cortex:screen-stop'); else showWindow() })
const say = (ev) => win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('${ev}'))`, true).catch(() => {}) // without bringing Cortex forward: it is about the app you are in
const openLog = () => { showWindow(); setTimeout(() => win?.webContents.executeJavaScript("window.dispatchEvent(new CustomEvent('cortex:log'))").catch(() => {}), 250) }
app.whenReady().then(async () => {
  // allow what Cortex itself needs: desktop notices and clipboard; the microphone only for this app's own page
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(['notifications', 'clipboard-sanitized-write', 'media', 'fullscreen'].includes(perm) && wc.getURL().startsWith(`http://127.0.0.1:${PORT}`)))
  ipcMain.on('cortex:show', showWindow); ipcMain.on('cortex:aside', () => { if (win && !win.isDestroyed()) win.minimize() }) // out of the way, so the app behind is in front
  // Ctrl+Alt+L opens the log, Ctrl+Alt+Space the capture box. GNOME on Wayland does not give apps global shortcuts: there, a system shortcut runs --capture / --log instead
  try { globalShortcut.register('CommandOrControl+Alt+L', openLog); globalShortcut.register('CommandOrControl+Alt+Space', captureWindow) } catch { /* shortcut taken by another app */ }
  await ensureBridge(); void ensureHub(); await serve(); buildTray(); createWindow(); rebuildIfStale(); if (process.argv.includes('--capture')) captureWindow(); if (process.argv.includes('--log')) setTimeout(openLog, 4000)
  watchdog = setInterval(() => { void ensureBridge(); void ensureHub() }, 15000)
  // first run: turn on start-at-login (it can be switched off from the tray menu, and that choice is kept)
  try { const flag = path.join(os.homedir(), '.cortex', 'desktop-setup'); if (!fs.existsSync(flag)) { fs.mkdirSync(path.dirname(flag), { recursive: true }); fs.writeFileSync(flag, '1'); setAutostart(true) } } catch { /* ignore */ }
})
app.on('window-all-closed', () => { if (!tray) app.quit() })
app.on('before-quit', () => { quitting = true; clearInterval(watchdog); try { globalShortcut.unregisterAll() } catch { /* ignore */ } })
app.on('quit', () => { try { bridgeProc?.kill() } catch { /* already gone */ } try { hubProc?.kill() } catch { /* already gone */ } })

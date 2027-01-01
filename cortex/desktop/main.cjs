// Cortex desktop shell (Electron).
//  - serves the built app on 127.0.0.1:5181 and proxies /api to the Lead Hub bridge, starting the bridge itself and restarting it if it dies
//  - keeps running in the background (tray) when the window is closed, so reminders and PR / Lead Review notifications still arrive
//  - can start when you log in to the computer (tray menu: "Start at login")
//  - rebuilds the app in the background when the source is newer than the build, then reloads
const { app, BrowserWindow, Menu, Tray, nativeImage, shell, session, ipcMain, globalShortcut, systemPreferences, desktopCapturer, dialog, Notification } = require('electron')
/* The desktop matches a window to its launcher by this class; without it the dock shows the default Electron icon. */
// Every Cortex window keeps a line for live news open, and the terminals one more. The usual limit is six connections to one address for all windows together:
// once those are taken, each key press and each click waits for ever. This is our own address on this computer, so it has no limit.
app.commandLine.appendSwitch('ignore-connections-limit', '127.0.0.1')
if (process.platform === 'linux') { app.commandLine.appendSwitch('class', 'cortex'); try { app.setDesktopName('cortex.desktop') } catch { /* older Electron */ } }
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process')
const aos = require('./aos.cjs'), teams = require('./teams.cjs')
const ROOT = path.join(__dirname, '..'), DIST = path.join(ROOT, 'dist'), BRIDGE = path.resolve(ROOT, '..', 'bridge', 'bridge.mjs'), BPORT = +(process.env.LEAD_HUB_PORT || 4318), PORT = +(process.env.CORTEX_PORT || 5181)
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.glsl': 'text/plain' }
const AUTOSTART = path.join(os.homedir(), '.config', 'autostart', 'cortex.desktop')
const hiddenStart = process.argv.includes('--hidden'), MAC = process.platform === 'darwin'
let hubProc = null, bridgeProc = null, win = null, tray = null, quitting = false, watchdog = null, started = false
/** A link leaves Cortex only as a web address or a mail address: never a file, a network share or another program's own kind of link. */
// where links open: your default browser, or the one chosen in the tray menu
const BROWSERS = process.platform === 'darwin' ? [['', 'Default browser'], ['Safari', 'Safari'], ['Google Chrome', 'Chrome']].filter(([a]) => !a || ['/Applications', path.join(os.homedir(), 'Applications')].some((d) => fs.existsSync(path.join(d, a + '.app')))) : []
const linkFile = () => path.join(app.getPath('userData'), 'links.json')
const linkApp = () => { try { const a = JSON.parse(fs.readFileSync(linkFile(), 'utf8')).app; return BROWSERS.some(([x]) => x === a) ? a : '' } catch { return '' } }
const openOut = (url) => {
  let u; try { u = new URL(String(url || '')) } catch { return } if (!/^(https?|mailto):$/.test(u.protocol)) return
  const a = u.protocol === 'mailto:' ? '' : linkApp(); if (!a) return void shell.openExternal(u.href)
  spawn('open', ['-a', a, u.href], { stdio: 'ignore' }).on('error', () => void shell.openExternal(u.href)).on('exit', (c) => { if (c) void shell.openExternal(u.href) })
}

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
/** A bridge left running by an earlier Cortex (it outlives the app when the app is ended without Quit) keeps serving the code it started with.
 *  It also has a key this app does not know. So when the app opens it is ended, and a new one is started just below. */
let bridgeChecked = false
/** The key of the service started here (bridge/key.mjs). Only Cortex's own windows send it, so no other program on this computer can use what macOS allows Cortex. A new one for every start. */
let bridgeKey = ''; const keyh = () => (bridgeKey ? { 'x-cortex-key': bridgeKey } : {})
const sendKey = () => session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`http://127.0.0.1:${PORT}/api/*`] }, (d, cb) => {
  let own = false; try { own = new URL(d.webContents.getURL()).origin === `http://127.0.0.1:${PORT}` } catch { /* not asked by a window of Cortex */ }
  cb({ requestHeaders: own ? { ...d.requestHeaders, ...keyh() } : d.requestHeaders }) })
async function endOldBridge() {
  if (bridgeChecked || process.platform === 'win32') return; bridgeChecked = true
  const run = (cmd, args) => new Promise((r) => require('child_process').execFile(cmd, args, { timeout: 4000, env: { ...process.env, LANG: 'C', LC_ALL: 'C' } }, (_e, out) => r(String(out || '').trim())))
  const pid = +(await run('lsof', ['-nP', '-ti', `tcp:${BPORT}`, '-sTCP:LISTEN'])).split('\n')[0]; if (!pid || pid === process.pid) return
  // only a program that really is this bridge is ended
  const cmd = await run('ps', ['-o', 'command=', '-p', String(pid)]); if (!cmd.includes(BRIDGE)) return
  try { process.kill(pid) } catch { return }
  for (let i = 0; i < 20 && await up(); i++) await new Promise((r) => setTimeout(r, 200))
}
async function ensureBridge() {
  if (!bridgeProc && !quitting) await endOldBridge()
  // the one started here still runs (starting, or busy for a moment): a second one could not take the port and would only make this one forgotten
  if (quitting || !fs.existsSync(BRIDGE) || bridgeProc || await up() || bridgeProc) return
  const node = nodeBin()
  // prefer a real Node (the bridge needs node:sqlite); fall back to Electron's own Node
  const p = bridgeProc = node ? spawn(node, [BRIDGE], { cwd: path.dirname(BRIDGE), env: { ...process.env, PATH: richPath(), CORTEX_KEYED: '1' }, stdio: ['pipe', 'ignore', 'ignore'] })
    : spawn(process.execPath, [BRIDGE], { cwd: path.dirname(BRIDGE), env: { ...process.env, PATH: richPath(), ELECTRON_RUN_AS_NODE: '1', CORTEX_KEYED: '1' }, stdio: ['pipe', 'ignore', 'ignore'] })
  const k = bridgeKey = require('crypto').randomBytes(32).toString('hex'); p.stdin.on('error', () => {}); p.stdin.write(k + '\n')
  const gone = () => { if (bridgeProc === p) { bridgeProc = null; bridgeKey = '' } }; p.on('exit', gone); p.on('error', gone)
  for (let i = 0; i < 24 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250))
}

/** The Lead Review Hub (Azure PR sync, review runs) on :4317. Started when it is not already running, and restarted if it dies. */
const HUB = path.resolve(ROOT, '..', '..', 'lead-review-hub'), HPORT = 4317
const hubUp = () => new Promise((r) => { const q = http.get({ host: '127.0.0.1', port: HPORT, path: '/api/sync', timeout: 1500 }, (s) => { s.resume(); r(true) }); q.on('error', () => r(false)); q.on('timeout', () => { q.destroy(); r(false) }) })
async function ensureHub() {
  if (quitting || hubProc || process.env.LRH_URL || fs.existsSync(path.join(os.homedir(), '.cortex', 'hub.json')) || !fs.existsSync(path.join(HUB, 'server', 'index.js')) || await hubUp() || hubProc) return // a shared hub is configured: do not start a local one
  const node = nodeBin(); if (!node) return
  const p = hubProc = spawn(node, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: HUB, env: { ...process.env, PATH: richPath() }, stdio: 'ignore' })
  const gone = () => { if (hubProc === p) hubProc = null }; p.on('exit', gone); p.on('error', gone)
}

function serve() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      if (req.url === '/shell/aos') { // Agent OS, for the bridge on this computer only: web pages cannot send the header, and a page under another name is refused
        if (req.method !== 'POST' || req.headers['x-lead-hub'] !== '1' || req.headers.origin || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '')) { res.writeHead(403); return res.end() }
        let b = ''; req.on('data', (c) => { b += c; if (b.length > 200000) req.destroy() }); return req.on('end', async () => { let j = {}; try { j = JSON.parse(b) } catch { /* refused below */ }
          const r = await aos.handle(j.op, j, path.join(__dirname, 'icon.png'), showWindow).catch((e) => ({ ok: false, error: String(e.message || e) })); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r)) })
      }
      if (req.url.startsWith('/api')) {
        // when the bridge goes away in the middle of an answer (it was restarted), the page's side is closed too. Left open, the page's one event line
        // stayed connected to nothing: it never reconnected, so the page stopped hearing about anything, and live control never opened the microphone again
        const p = http.request({ host: '127.0.0.1', port: BPORT, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); const drop = () => { if (!res.writableEnded) res.destroy() }; r.on('aborted', drop); r.on('error', drop); r.on('close', drop) })
        p.on('error', () => { if (res.headersSent) res.destroy(); else { res.writeHead(502); res.end('bridge not running') } }); res.on('close', () => { if (!res.writableEnded) p.destroy() }); return req.pipe(p)
      }
      let f; try { f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])) } catch { res.writeHead(400); return res.end() }
      if (f !== DIST && !f.startsWith(DIST + path.sep)) { res.writeHead(403); return res.end() }
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' }); fs.createReadStream(f).pipe(res)
    })
    srv.on('error', reject); srv.listen(PORT, '127.0.0.1', resolve)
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

// Start at login. Linux: a launcher file in ~/.config/autostart that runs start.sh (the same Cortex, with the same sign-ins, as the app menu starts), out of sight.
// macOS: a login item, which macOS only keeps for a real app: so only when this is Cortex.app (scripts/mac-app.sh), not Electron started from a terminal.
const START = path.resolve(ROOT, '..', 'start.sh'), canAutostart = !MAC || !process.defaultApp
const quoted = (s) => '"' + String(s).replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%') + '"'
const autostartOn = () => { try { return MAC ? canAutostart && app.getLoginItemSettings().openAtLogin : fs.existsSync(AUTOSTART) } catch { return false } }
function setAutostart(on) {
  try {
    if (MAC) { if (canAutostart) app.setLoginItemSettings({ openAtLogin: on }); return }
    if (!on) { fs.rmSync(AUTOSTART, { force: true }); return }
    fs.mkdirSync(path.dirname(AUTOSTART), { recursive: true })
    fs.writeFileSync(AUTOSTART, `[Desktop Entry]\nType=Application\nName=Cortex\nComment=Morning command center\nExec=env PATH=${quoted(richPath())} ${quoted(START)} --hidden\nPath=${ROOT}\nTerminal=false\nX-GNOME-Autostart-enabled=true\nX-GNOME-Autostart-Delay=6\nCategories=Development;\n`)
  } catch { /* read-only home */ }
}
/** Once at the start: a launcher written by an older Cortex is written again (it started another copy with its own sign-ins), and macOS loses the Linux file it was given by mistake. */
function tidyAutostart() {
  try {
    if (MAC) { if (fs.existsSync(AUTOSTART) && fs.readFileSync(AUTOSTART, 'utf8').includes('Name=Cortex')) fs.rmSync(AUTOSTART, { force: true }); return }
    if (fs.existsSync(AUTOSTART) && !fs.readFileSync(AUTOSTART, 'utf8').includes(quoted(START) + ' --hidden')) setAutostart(true)
  } catch { /* left as it is */ }
}

function showWindow() { if (!win || win.isDestroyed()) return createWindow(); if (win.isFocused()) return; if (win.isMinimized()) win.restore(); if (process.env.WAYLAND_DISPLAY) win.hide(); win.show(); win.focus() } // GNOME does not let a window raise itself, but a newly opened one comes to the front: so close and open it
function createWindow() {
  win = new BrowserWindow({ width: 1440, height: 900, show: !hiddenStart, backgroundColor: '#05070f', title: 'Cortex', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true, webPreferences: { backgroundThrottling: false, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true } })
  if (!hiddenStart) win.maximize()
  win.webContents.setWindowOpenHandler(({ url }) => { void signInOrOpen(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`http://127.0.0.1:${PORT}/`)) { e.preventDefault(); openOut(url) } })
  // closing the window keeps Cortex running in the tray; quit from the tray menu (or launch the app again to bring the window back)
  win.on('close', (e) => { if (!quitting && tray) { e.preventDefault(); win.hide() } })
  win.on('focus', () => quick?.away(true)); win.on('blur', () => setTimeout(() => { if (win && !win.isDestroyed() && !win.isFocused()) quick?.away(false) }, 250)); win.on('hide', () => quick?.away(false))
  win.loadURL(`http://127.0.0.1:${PORT}/`)
}
// Setup, "Connect in Chrome": the bridge is waiting for the session cookie of one service. Sign in to it in a window of Cortex and hand the cookie over here,
// so it works without the helper in Chrome. Any other link opens in your browser as before. The cookie goes to the bridge on this computer only, and only for the host it asked for.
// The sign-in pages keep nothing on disk: the session lives in memory, is emptied before each sign-in, and is gone when Cortex quits.
let signWin = null, signSes = null
const signStore = () => (signSes ??= (() => { const s = session.fromPartition('signin'); s.setPermissionRequestHandler((_w, _p, cb) => cb(false)); s.on('will-download', (e) => e.preventDefault()); return s })())
async function signInOrOpen(url) {
  const H = { 'x-lead-hub': '1', 'x-helper': '1.0.0', 'content-type': 'application/json' }, bridge = (p, o) => fetch(`http://127.0.0.1:${BPORT}${p}`, { headers: H, signal: AbortSignal.timeout(20000), ...o }).then((r) => r.json()).catch(() => null)
  if (teams.is(url)) return teams.open(path.join(__dirname, 'icon.png'), BPORT, true, url) // Teams lives in a window of Cortex: no helper in Chrome needed
  const want = await bridge('/api/signin/pending'); let host = '', asked = ''; try { host = new URL(url).host; asked = new URL(want.url).host } catch { /* no sign-in is waited for, or not an address */ }
  if (!want?.token || !host || asked !== host || !/^https?:/i.test(url)) return openOut(url)
  if (signWin && !signWin.isDestroyed()) signWin.destroy()
  const ses = signStore(); await ses.clearStorageData().catch(() => {})
  const w = signWin = new BrowserWindow({ width: 1040, height: 800, title: 'Sign in', parent: win || undefined, autoHideMenuBar: true, webPreferences: { session: ses, contextIsolation: true, sandbox: true } })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e, u) => { if (!/^https?:/i.test(u)) e.preventDefault() }); let last = '', busy = false
  const look = async () => {
    if (busy || w.isDestroyed()) return; busy = true
    try {
      const cookie = (await ses.cookies.get({ url: want.url })).map((c) => `${c.name}=${c.value}`).join('; ')
      if (cookie && cookie !== last) { last = cookie; await bridge('/api/signin/cookie', { method: 'POST', body: JSON.stringify({ token: want.token, cookie }) }) }
      const now = await bridge('/api/signin/pending'); if (now && now.token !== want.token && !w.isDestroyed()) { w.close(); showWindow() } // the bridge took it: its own check passed
    } finally { busy = false }
  }
  const tick = setInterval(look, 2000); w.on('closed', () => { clearInterval(tick); if (signWin === w) signWin = null })
  w.webContents.on('did-navigate', look); w.webContents.on('did-navigate-in-page', look); w.loadURL(url)
}
// macOS, screen control: DeskDive runs under Cortex, so macOS must allow Cortex itself to see the screen and to move the pointer and type.
// Asking here makes macOS show its own question and put Cortex in both lists of System Settings, Privacy & Security. Only while it is not allowed yet, and only where DeskDive is installed.
function askScreenAccess() {
  if (!MAC || !fs.existsSync(path.resolve(ROOT, '..', 'deskdive-app', 'mac', 'deskdive'))) return
  try { if (systemPreferences.getMediaAccessStatus('screen') !== 'granted') desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {}) } catch { /* asked next time */ }
  try { systemPreferences.isTrustedAccessibilityClient(true) } catch { /* asked next time */ }
}
// Ask from anywhere (desktop/quick.cjs): the bar and its two system-wide shortcuts
let quick = null, wall = null, buildTrayMenu = null; const quickKeys = () => quick?.keys() ?? { ask: '', voice: '' }
const capKey = (id) => { const k = quick?.caps().find((x) => x.id === id)?.key; return k ? '   ' + k : '' }
/** Bring Cortex forward and hand it an event, once its page is there to hear it. */
function toMain(ev, detail) {
  const had = !!win && !win.isDestroyed(); showWindow(); const tell = () => win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent(${JSON.stringify(ev)},{detail:${JSON.stringify(detail)}}))`, true).catch(() => {})
  if (had && !win.webContents.isLoading()) setTimeout(tell, 250); else win?.webContents.once('did-finish-load', () => setTimeout(tell, 1500))
}
function buildTray() {
  try {
    // macOS: a one-colour shape the menu bar tints itself (the "Template" in the file name says so), and the rounded icon in the Dock
    if (MAC && app.dock) app.dock.setIcon(path.join(__dirname, 'icon-mac.png'))
    tray = new Tray(MAC ? nativeImage.createFromPath(path.join(__dirname, 'trayTemplate.png')) : nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 22, height: 22 })); tray.setToolTip('Cortex')
    const menu = () => Menu.buildFromTemplate([
      { label: 'Ask Cortex…' + (quickKeys().ask ? '   ' + quickKeys().ask : ''), click: () => quick?.open(false) },
      { label: 'Ask by voice…' + (quickKeys().voice ? '   ' + quickKeys().voice : ''), click: () => quick?.open(true) },
      { label: 'Keep Cortex at the notch', type: 'checkbox', checked: quick?.stay() ?? true, click: (i) => quick?.setStay(i.checked) },
      { label: 'Live wallpaper', type: 'checkbox', checked: wall?.on() ?? false, click: (i) => wall?.set(i.checked) },
      ...(BROWSERS.length > 1 ? [{ label: 'Open links in', submenu: BROWSERS.map(([a, n]) => ({ label: n, type: 'radio', checked: linkApp() === a, click: () => { try { fs.writeFileSync(linkFile(), JSON.stringify({ app: a })) } catch { /* the default browser stays */ } } })) }] : []),
      ...[['log', 'Log work…'], ['remind', 'Set a reminder…'], ['note', 'Write a note…'], ['idea', 'Keep an idea…']].map(([k, n]) => ({ label: n + capKey(k), click: () => quick?.open(false, false, k) })),
      { label: 'Open Cortex', click: showWindow },
      { label: 'Open Terminals' + capKey('term'), click: () => toMain('cortex:view', 'terminals') },
      { label: 'Open Teams', click: () => teams.open(path.join(__dirname, 'icon.png'), BPORT) },
      canAutostart ? { label: 'Start at login', type: 'checkbox', checked: autostartOn(), click: (i) => setAutostart(i.checked) } : { label: 'Start at login (open Cortex from Applications for this)', enabled: false },
      ...(keysLost.length ? [{ label: 'Shortcut taken by another app: ' + keysLost.join(', '), enabled: false }] : []),
      { type: 'separator' },
      { label: 'Quit Cortex', click: () => { quitting = true; app.quit() } },
    ])
    buildTrayMenu = () => tray?.setContextMenu(menu()); buildTrayMenu(); tray.on('click', showWindow)
  } catch { tray = null }
}

const lock = app.requestSingleInstanceLock(); if (!lock) app.quit()
/** A system-wide shortcut. One that another program holds is refused without an error, so it is noted and named in the tray menu. */
let pick = null
const keysLost = [], key = (combo, f) => { let ok = false; try { ok = globalShortcut.register(combo, f) } catch { /* not a combination this system knows */ } if (!ok) keysLost.push(combo.replace('Alt', MAC ? 'Option' : 'Alt')) }
// a system shortcut can run: electron desktop/main.cjs --note (or --log, --remind, --idea, --terminals); the running app answers. --capture is the older name of --note
const asked = (argv) => argv.includes('--capture') ? 'note' : ['log', 'remind', 'note', 'idea'].find((k) => argv.includes('--' + k))
app.on('second-instance', (_e, argv) => { if (asked(argv)) quick?.open(false, false, asked(argv)); else if (argv.includes('--terminals')) toMain('cortex:view', 'terminals'); else if (argv.includes('--pick')) pick?.run(); else if (argv.includes('--ask')) quick?.open(false); else if (argv.includes('--voice')) quick?.open(true); else if (argv.includes('--talk')) say('cortex:talk-screen'); else if (argv.includes('--say')) say('cortex:say-screen'); else if (argv.includes('--stop')) say('cortex:screen-stop'); else showWindow() })
const say = (ev) => win?.webContents.executeJavaScript(`window.dispatchEvent(new CustomEvent('${ev}'))`, true).catch(() => {}) // without bringing Cortex forward: it is about the app you are in
app.whenReady().then(async () => {
  if (!lock) return // another Cortex is running and was told to come forward: this one is on its way out
  // allow what Cortex itself needs: desktop notices and clipboard; the microphone only for this app's own page
  // macOS keeps its own switch for the microphone: ask it first, so the question appears the first time you talk instead of a silent refusal
  const micOk = async () => { if (process.platform !== 'darwin') return true; try { return systemPreferences.getMediaAccessStatus('microphone') === 'granted' || await systemPreferences.askForMediaAccess('microphone') } catch { return true } }
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => { const ok = ['notifications', 'clipboard-sanitized-write', 'media', 'fullscreen'].includes(perm) && wc.getURL().startsWith(`http://127.0.0.1:${PORT}/`); if (ok && perm === 'media') void micOk().then(cb); else cb(ok) })
  ipcMain.handle('cortex:desk', (e, k, v) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents) return null
    if (k === 'stay') quick?.setStay(v === true); else if (k === 'place') quick?.setPlace(String(v)); else if (k === 'wall') wall?.set(v === true); else if (k === 'login') setAutostart(v === true)
    else if (String(k).startsWith('cap:')) quick?.setKey(String(k).slice(4), String(v))
    else if (k === 'links' && BROWSERS.some(([a]) => a === v)) { try { fs.writeFileSync(linkFile(), JSON.stringify({ app: v })) } catch { /* the default browser stays */ } }
    if (k) buildTrayMenu?.()
    return { stay: quick?.stay() ?? true, place: quick?.place() ?? 'top', wall: wall?.on() ?? false, login: autostartOn(), canLogin: canAutostart, links: linkApp(), browsers: BROWSERS, ask: quickKeys().ask, voice: quickKeys().voice, caps: quick?.caps() ?? [], lost: keysLost, mac: MAC }
  })
  ipcMain.on('cortex:show', showWindow); ipcMain.on('cortex:water', () => quick?.water()); ipcMain.on('cortex:aside', () => { if (win && !win.isDestroyed()) win.minimize() }) // out of the way, so the app behind is in front
  // The keys of the bar are in quick.cjs. GNOME on Wayland does not give apps global shortcuts: there, a system shortcut runs --log, --note and so on instead.
  // A held shortcut repeats like any held key on macOS, so only the first press counts.
  quick = require('./quick.cjs').init({ port: PORT, icon: path.join(__dirname, 'icon.png'), openOut, mainFront: () => !!win && !win.isDestroyed() && win.isVisible() && win.isFocused(), toMain, pick: () => pick?.run() })
  pick = require('./pick.cjs').init({ on: () => quick?.caps().find((x) => x.id === 'pick')?.v !== 'off', port: PORT, bport: BPORT, keyh, icon: path.join(__dirname, 'icon.png'), openOut, toMain, main: () => win })
  { const k = quickKeys(); if (!k.ask) keysLost.push('the Ask shortcut'); if (!k.voice) keysLost.push('the Ask by voice shortcut'); if (tray) buildTrayMenu?.() }
  if (MAC) {
    const once = (ev) => { let last = 0; return () => { const now = Date.now(), held = now - last < 450; last = now; if (!held) say(ev) } }
    key('Control+Alt+S', once('cortex:talk-screen')); key('Control+Alt+D', once('cortex:say-screen'))
  }
  tidyAutostart(); session.fromPartition('persist:signin').clearStorageData().catch(() => {}) // sign-in pages of an older Cortex kept their cookies on disk
  sendKey(); await ensureBridge(); void ensureHub()
  try { await serve() } catch (e) { dialog.showErrorBox('Cortex cannot start', e.code === 'EADDRINUSE' ? `Port ${PORT} on this computer is already used by another program (maybe another Cortex). Close it and start Cortex again.` : String(e.message || e)); quitting = true; return app.quit() }
  wall = require('./wall.cjs').init({ port: PORT }); buildTray(); if (MAC) macMenu(); createWindow(); started = true; setTimeout(() => { if (!win || !win.isFocused()) quick?.sign(); else quick?.away(true) }, 4000); setTimeout(askScreenAccess, 3000); void teams.resume(path.join(__dirname, 'icon.png'), BPORT); rebuildIfStale(); if (asked(process.argv)) quick?.open(false, false, asked(process.argv))
  watchdog = setInterval(() => { void ensureBridge(); void ensureHub() }, 15000)
  // first run: turn on start-at-login (it can be switched off from the tray menu, and that choice is kept)
  try { const flag = path.join(os.homedir(), '.cortex', 'desktop-setup'); if (!fs.existsSync(flag) && canAutostart) { fs.mkdirSync(path.dirname(flag), { recursive: true }); fs.writeFileSync(flag, '1'); setAutostart(true) } } catch { /* ignore */ }
})
/** macOS: ⌘Q puts the window away and Cortex goes on in the menu bar. When another app closes, Cortex can come to the front under your fingers, and a ⌘Q meant for that app used to end it. */
function away() {
  if (!tray) { quitting = true; return app.quit() } const f = BrowserWindow.getFocusedWindow(); if (f && f !== win) f.close(); if (win && !win.isDestroyed()) win.hide()
  try { const told = path.join(app.getPath('userData'), 'quit-told'); if (fs.existsSync(told)) return; fs.writeFileSync(told, '1'); const n = new Notification({ title: 'Cortex is still running', body: 'It stays in the menu bar. To end it, click its icon there and choose Quit Cortex.' }); n.on('click', showWindow); n.show() } catch { /* only a hint */ }
}
const macMenu = () => Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'Cortex', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { label: 'Close Cortex, Keep It Running', accelerator: 'Command+Q', click: away }, { label: 'Quit Cortex', accelerator: 'Alt+Command+Q', click: () => { quitting = true; app.quit() } }] },
  { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
]))
app.on('window-all-closed', () => { if (!tray) app.quit() })
app.on('activate', () => { if (started) showWindow() }) // macOS: a click on Cortex in the Dock, or opening it again, brings the window back
app.on('before-quit', () => { quitting = true; clearInterval(watchdog); try { globalShortcut.unregisterAll() } catch { /* ignore */ } })
app.on('quit', () => { try { bridgeProc?.kill() } catch { /* already gone */ } try { hubProc?.kill() } catch { /* already gone */ } })

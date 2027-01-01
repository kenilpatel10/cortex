// Everything Cortex shows over the app you are in while it works the screen. DeskDive does the looking and the moving, with its own bar switched off.
//  - `mind`: the sign at the top centre, a brain of particles that shows what it is doing. It never takes a click and never the keyboard.
//  - `ctl`:  the small line under it: what it is doing, a button to type to it, and Stop. It takes clicks but never the keyboard.
//  - `box`:  the box to type in, opened from that button. While it is open Cortex keeps its hands still.
//  - `ink`:  the marks it draws on the screen (rings, boxes, arrows, labels). Clicks go through them.
//  - `pal`:  the small companion that goes to the spot where Cortex is about to click, scroll or type, so you see where its hands land. Clicks go through it.
//  - `tap` and `type`: the bar at the bottom that asks and takes your answer. Two windows, because on Linux a window can only be told at birth whether it may take the keyboard.
// The first four clear themselves while a picture of the screen is taken, and `ctl` lets clicks through while Cortex itself clicks. Started by the bridge for one task and closed after it.
const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require('electron'), http = require('http'), path = require('path')
const PORT = +(process.env.LEAD_HUB_PORT || 4318), W = 560, MW = 180, MH = 124, CH = 40, BW = 380, BH = 48, bars = {}; let on = null, mind = null, ctl = null, box = null, ink = null, pal = null, palAt = null, palMove = 0, mindOn = false, mindOff = 0, D = null, ctlW = 200, last = null
app.setPath('userData', path.join(app.getPath('temp'), 'cortex-askbar-' + process.getuid()))
const MAC = process.platform === 'darwin'; if (MAC) app.dock?.hide() // it is a sign over your apps, not an app of its own
let keyh = {} // the key of this run (bridge/key.mjs), the first line the service writes here
const keyed = new Promise((done) => { let b = ''; const t = setTimeout(done, 3000); process.stdin.setEncoding('utf8').on('data', (c) => { b += c; const i = b.indexOf('\n'); if (i < 0) return; const k = b.slice(0, i).trim(); if (k) keyh = { 'x-cortex-key': k }; clearTimeout(t); done() }).on('error', () => done()) })
const post = (b) => { const q = http.request({ host: '127.0.0.1', port: PORT, path: '/api/drive', method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1', ...keyh } }, (r) => r.resume()); q.on('error', () => app.quit()); q.end(JSON.stringify(b)) }
const place = (b) => { const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; b.setBounds({ x: d.x + Math.round((d.width - b.wide) / 2), y: d.y + d.height - b.tall - 10, width: b.wide, height: b.tall }) }
const top = (b, w, h, y) => { if (D) b.setBounds({ x: D.x + Math.round((D.width - w) / 2), y: D.y + y, width: w, height: h }) }
const BUSY = /^(starting|running|waiting)$/, DOT = { wake: '#6ea8ff', ready: '#58c794', hear: '#58c794', think: '#8f9bff', work: '#6ea8ff', ask: '#e0a94f', off: '#6f7a8f', done: '#58c794', stop: '#e5737a' }
/** What the sign looks like and says for a state: [look, words, hint]. */
const words = (s) => {
  const v = s.live, step = [...(s.steps || [])].reverse().find((x) => x.state !== 'done')?.text || (s.steps || []).at(-1)?.text
  if (s.ask) return ['ask', s.ask.kind === 'ask' ? 'I have a question for you' : s.ask.kind === 'paused' ? 'Paused, you have the mouse' : 'I need your OK', 'see the bar below']
  if (s.phase === 'starting') return ['wake', 'Getting ready', '']
  if (s.phase === 'running') return [s.thinking && !step ? 'think' : 'work', step || (s.say && s.say !== 'Done' ? s.say : s.task) || 'Working', s.mode === 'guide' ? 'showing only' : '']
  if (s.phase === 'waiting') return ['ask', s.say || 'Waiting for you', '']
  if (s.phase === 'done' && !v) return ['done', s.say || 'Done', '']
  if (s.phase === 'stopped' && !v) return ['stop', s.error || 'Stopped', '']
  if (v) return v.mute || v.ear === 'off' ? ['off', v.mute ? 'Not listening' : v.why || 'Getting ready', v.mute ? '' : 'you can type'] : v.ear === 'hear' ? ['hear', 'Hearing you', ''] : v.ear === 'text' ? ['think', 'Working it out', ''] : ['ready', 'Ready', 'say or type what to do']
  return ['off', '', '']
}
const put = (...ws) => { for (const b of ws) if (b && !b.isDestroyed()) b.hide() } // a timer can fire after the windows are gone (the task ended and the sign was closed)
const hideBox = () => { if (box && !box.isDestroyed() && box.isVisible()) { box.hide(); post({ do: 'hold', on: false }) } }
const showMind = (s) => {
  if (!mind) return; const busy = BUSY.test(s.phase), end = !s.live && (s.phase === 'done' || s.phase === 'stopped'), want = !!(s.live || s.ask || busy || end), [n, text, hint] = words(s)
  mind.webContents.send('s', { n, want, end }); ctl.webContents.send('s', { n, text, hint, dot: DOT[n], want, keys: !!(s.live || busy), stop: busy })
  clearTimeout(mindOff); if (!want) { hideBox(); if (mindOn) { mindOn = false; mindOff = setTimeout(() => put(mind, ctl), 400) } return }
  if (end) { hideBox(); mindOff = setTimeout(() => { mindOn = false; put(mind, ctl) }, 6000) }
  if (mindOn && mind.isVisible()) return; mindOn = true
  D = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; top(mind, MW, MH, 2); top(ctl, ctlW, CH, MH); mind.showInactive(); ctl.showInactive(); for (const b of [mind, ctl]) b.setAlwaysOnTop(true, 'screen-saver')
}
/** The marks. They come in the pixels of the picture Cortex looked at; `at` says where that picture is on the screen. The window is only as big as the marks need. */
const showInk = (s) => {
  if (!ink) return; const a = s.at, list = Array.isArray(s.ink) ? s.ink : [], none = () => { if (ink.isVisible()) { ink.webContents.send('s', { shapes: [] }); ink.hide() } }; if (!list.length || !a?.b || !a.w) return none()
  const k = screen.getPrimaryDisplay().scaleFactor || 1, kx = a.b.width / a.w / k, ky = a.b.height / a.h / k, X = (x) => a.b.x / k + x * kx, Y = (y) => a.b.y / k + y * ky, shapes = []
  for (const m of list) {
    const [p, q, c, d] = m.p || [], label = String(m.label || '').slice(0, 80); if (!Number.isFinite(p) || !Number.isFinite(q)) continue
    if (m.kind === 'arrow' && Number.isFinite(d)) shapes.push({ kind: 'arrow', x: X(p), y: Y(q), x2: X(c), y2: Y(d), label })
    else if (m.kind === 'box' && Number.isFinite(d)) shapes.push({ kind: 'box', x: X(p), y: Y(q), w: c * kx, h: d * ky, label })
    else shapes.push({ kind: 'ring', x: X(p), y: Y(q), r: Math.max(16, (m.kind === 'circle' && Number.isFinite(c) ? c : 18) * kx), label })
  }
  if (!shapes.length) return none(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const h of shapes) { const r = h.r || 0; x0 = Math.min(x0, h.x - r, h.x2 ?? Infinity); y0 = Math.min(y0, h.y - r, h.y2 ?? Infinity); x1 = Math.max(x1, h.x + (h.w || r), h.x2 ?? -Infinity); y1 = Math.max(y1, h.y + (h.h || r), h.y2 ?? -Infinity) }
  const d = screen.getDisplayMatching({ x: Math.round(x0), y: Math.round(y0), width: Math.max(1, Math.round(x1 - x0)), height: Math.max(1, Math.round(y1 - y0)) }).bounds
  // room for the labels, and one pixel inside the display so it is never taken for a full-screen window
  const bx = Math.max(d.x + 1, Math.floor(x0 - 400)), by = Math.max(d.y + 1, Math.floor(y0 - 56)), bw = Math.min(d.x + d.width - 1, Math.ceil(x1 + 400)) - bx, bh = Math.min(d.y + d.height - 1, Math.ceil(y1 + 56)) - by; if (bw < 8 || bh < 8) return none()
  ink.setBounds({ x: bx, y: by, width: bw, height: bh }); ink.webContents.send('s', { w: bw, h: bh, shapes: shapes.map((h) => ({ ...h, x: h.x - bx, y: h.y - by, ...(h.x2 != null ? { x2: h.x2 - bx, y2: h.y2 - by } : {}) })) })
  if (!ink.isVisible()) { ink.showInactive(); ink.setAlwaysOnTop(true, 'screen-saver') }
}
/** The companion: a 96 px window with the landing spot near its lower left and the companion itself up and to the right of it, so it never covers what is clicked. It glides there. */
const PW = 96, showPal = (s) => {
  if (!pal) return; const a = s.at, p = s.spot; if (!p || !a?.b || !a.w || !BUSY.test(s.phase)) { clearInterval(palMove); palAt = null; if (pal.isVisible()) { pal.webContents.send('s', { off: true }); pal.hide() } return }
  const k = screen.getPrimaryDisplay().scaleFactor || 1, x = a.b.x / k + p.x * a.b.width / a.w / k, y = a.b.y / k + p.y * a.b.height / a.h / k, d = screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).bounds
  const to = { x: Math.round(Math.max(d.x + 1, Math.min(d.x + d.width - PW - 1, x - 26))), y: Math.round(Math.max(d.y + 1, Math.min(d.y + d.height - PW - 1, y - 70))) }, from = palAt || { x: to.x + 40, y: to.y - 40 }, t0 = Date.now()
  const msg = () => pal.webContents.send('s', { n: p.n, do: p.do, look: words(s)[0], tx: x - to.x, ty: y - to.y })
  clearInterval(palMove); if (!pal.isVisible()) { pal.setBounds({ ...from, width: PW, height: PW }); pal.showInactive(); pal.setAlwaysOnTop(true, 'screen-saver') }
  if (palAt && palAt.x === to.x && palAt.y === to.y) return msg()
  pal.webContents.send('s', { fly: true }); palMove = setInterval(() => { const u = Math.min(1, (Date.now() - t0) / 220), e = 1 - (1 - u) ** 3; palAt = { x: Math.round(from.x + (to.x - from.x) * e), y: Math.round(from.y + (to.y - from.y) * e) }; if (!pal.isDestroyed()) pal.setBounds({ ...palAt, width: PW, height: PW }); if (u >= 1) { clearInterval(palMove); msg() } }, 16)
}
const show = (s) => {
  last = s; showMind(s); showInk(s); showPal(s)
  const on1 = !!s.live, busy = s.phase === 'starting' || s.phase === 'running', end = !on1 && (s.phase === 'done' || s.phase === 'stopped'), want = !s.ask && !end && !on1 ? null : s.ask?.kind === 'ask' ? bars.type : bars.tap
  for (const b of Object.values(bars)) if (b !== want && b.isVisible()) b.hide()
  if (!want) { on = null; return } if (want === bars.type) hideBox(); bars.tap.setIgnoreMouseEvents(on1 && !s.ask && busy) // while it works, its own clicks go through the strip
  want.webContents.send('s', { end, live: s.live, busy, task: s.task, ask: s.ask, say: s.say, error: s.error, guide: s.phase === 'done' && s.mode === 'guide' })
  if (on === want && want.isVisible()) return; on = want; place(want)
  if (want === bars.type) { want.show(); want.focus() } else want.showInactive(); want.setAlwaysOnTop(true, 'screen-saver')
}
// Out of the way. For a picture, the sign, its line, the box and the marks blank and say so. For a click, the line under the sign lets it through.
let blank = null, back = 0, thru = 0
const away = (j) => {
  if (j.kind === 'act') { clearTimeout(thru); ctl?.setIgnoreMouseEvents(j.on === true); if (j.on) { thru = setTimeout(() => { if (ctl && !ctl.isDestroyed()) ctl.setIgnoreMouseEvents(false) }, 8000); post({ do: 'ack', n: j.n }) } return }
  const all = [mind, ctl, ink, box, pal].filter((b) => b && !b.isDestroyed()); clearTimeout(back); for (const b of all) b.webContents.send('look', j.on === true); if (!j.on) { blank = null; return }
  back = setTimeout(() => { blank = null; for (const b of all) if (!b.isDestroyed()) b.webContents.send('look', false) }, 5000) // a lost "after" never leaves it blank
  const waitFor = new Set(all.filter((b) => b.isVisible()).map((b) => b.webContents.id)); if (!waitFor.size) return post({ do: 'ack', n: j.n }); blank = { n: j.n, waitFor }
}
const listen = async () => (await keyed, http.get)({ host: '127.0.0.1', port: PORT, path: '/api/events', headers: keyh }, (r) => {
  let b = ''; r.setEncoding('utf8'); r.on('data', (c) => { b += c; let i; while ((i = b.indexOf('\n\n')) >= 0) { const e = b.slice(0, i); b = b.slice(i + 2); const m = /^event: drive\ndata: (.*)$/ms.exec(e), k = /^event: drive-look\ndata: (.*)$/ms.exec(e); try { if (m) show(JSON.parse(m[1])); else if (k) away(JSON.parse(k[1])) } catch { /* next one */ } } }); r.on('end', () => app.quit()); r.on('close', () => app.quit()) // a bridge that is stopped, not ended, only closes the line
  // the state as it is now, then "I am here": from then on the bridge waits for this before each picture
  http.get({ host: '127.0.0.1', port: PORT, path: '/api/drive', headers: keyh }, (x) => { let t = ''; x.on('data', (c) => { t += c }); x.on('end', () => { try { show(JSON.parse(t)) } catch { /* shown with the next event */ } post({ do: 'ack', n: 0 }) }) })
}).on('error', () => app.quit())
const win = (o) => { const b = new BrowserWindow({ frame: false, transparent: true, resizable: false, skipTaskbar: true, hasShadow: false, show: false, ...o, webPreferences: { preload: path.join(__dirname, 'askbar-preload.cjs'), backgroundThrottling: false } }); b.setAlwaysOnTop(true, 'screen-saver'); if (MAC) b.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); b.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); b.webContents.on('will-navigate', (e) => e.preventDefault()); return b }
const make = (focusable) => { const b = win({ width: W, height: 120, focusable, title: 'Cortex asks' }); b.tall = 120; b.wide = W; return b }
app.whenReady().then(async () => {
  bars.tap = make(false); bars.type = make(true)
  mind = win({ width: MW, height: MH, focusable: false, title: 'Cortex mind' }); mind.setIgnoreMouseEvents(true)
  ink = win({ width: 200, height: 200, focusable: false, title: 'Cortex marks' }); ink.setIgnoreMouseEvents(true)
  pal = win({ width: PW, height: PW, focusable: false, title: 'Cortex companion' }); pal.setIgnoreMouseEvents(true)
  ctl = win({ width: ctlW, height: CH, focusable: false, title: 'Cortex' }); box = win({ width: BW, height: BH, focusable: true, title: 'Tell Cortex' }); box.on('blur', hideBox)
  ipcMain.on('do', (_e, b) => { if (['stop', 'answer', 'show', 'redo', 'live', 'mute', 'tell'].includes(b?.do)) post({ do: b.do, id: b.id, yes: b.yes === true, text: b.text, on: b.on === true, mute: b.mute === true }) })
  ipcMain.on('size', (e, n, w) => {
    const b = BrowserWindow.fromWebContents(e.sender); if (!b) return
    if (b === ctl) { ctlW = Math.max(120, Math.min(460, Math.ceil(w || 200))); b.setResizable(true); top(b, ctlW, CH, MH); b.setResizable(false); return }
    b.tall = Math.max(40, Math.min(420, Math.ceil(n))); b.wide = Math.max(200, Math.min(W, Math.ceil(w || W))); b.setResizable(true); place(b); b.setResizable(false)
  })
  ipcMain.on('box', (_e, open) => {
    if (!open || box.isVisible()) return hideBox(); if (!D || !mindOn) return
    post({ do: 'hold', on: true }); top(box, BW, BH, MH + CH + 4); box.webContents.send('s', { open: true, busy: BUSY.test(last?.phase || '') }); box.show(); box.focus(); box.setAlwaysOnTop(true, 'screen-saver')
  })
  ipcMain.on('blank', (e) => { if (!blank) return; blank.waitFor.delete(e.sender.id); if (!blank.waitFor.size) { post({ do: 'ack', n: blank.n }); blank = null } })
  // the keyboard way to stop, wherever the pointer is
  try { globalShortcut.register('Control+Alt+X', () => { if (!last) return; if (BUSY.test(last.phase)) post({ do: 'stop' }); else if (last.live) post({ do: 'live', on: false }) }) } catch { /* taken by another app: Stop under the sign still works */ }
  await Promise.all([mind.loadFile(path.join(__dirname, 'mind.html')), ink.loadFile(path.join(__dirname, 'ink.html')), pal.loadFile(path.join(__dirname, 'pal.html')), ctl.loadFile(path.join(__dirname, 'mindbar.html')), box.loadFile(path.join(__dirname, 'mindbar.html'), { hash: 'box' }), ...Object.values(bars).map((b) => b.loadFile(path.join(__dirname, 'askbar.html')))]); listen()
})
app.on('will-quit', () => { clearTimeout(mindOff); clearTimeout(back); clearTimeout(thru); clearInterval(palMove); try { globalShortcut.unregisterAll() } catch { /* going anyway */ } })
app.on('window-all-closed', () => app.quit()); setTimeout(() => app.quit(), 6 * 3600000)

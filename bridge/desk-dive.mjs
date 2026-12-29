// DeskDive (github.com/lymvista/DeskDive, built from source in ../deskdive-app) is the eyes and hands: it takes the picture, moves the pointer, types,
// and can draw marks and a small pill with Stop. When Cortex shows its own sign (the brain at the top, with Stop, a box to type in and the marks),
// DeskDive's pill is switched off with its own --headless switch: the tools stay, its bar does not. It runs only while a task runs, is spoken to over its MCP pipe, and gets no model and no keys:
// the thinking, and the check before anything that matters, stay in drive.mjs. It needs an X11 login; on Wayland it sees a black screen.
import { execFile, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline'

const HERE = path.dirname(fileURLToPath(import.meta.url)), MAC = process.platform === 'darwin' // macOS: DeskDive's own release build (deskdive-app/mac), with its pill and its Confirm card
const BIN = process.env.DESKDIVE_BIN || path.join(HERE, '..', 'deskdive-app', MAC ? 'mac' : 'bin', 'deskdive')
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
/** Can it work in this login? `xorg` means: log out and pick Ubuntu on Xorg. */
// macOS: Screen Recording and Accessibility must be allowed for the app that runs Cortex. DeskDive's own check says so; it is asked again at most every 20 seconds.
let perm = { at: 0, ok: true } // `sure`: macOS itself answered. DeskDive's own check can say no while DeskDive is at work, so it only counts until then
const permLook = () => { if (!MAC || Date.now() - perm.at < 20000 || !existsSync(BIN)) return; perm.at = Date.now(); execFile(BIN, ['doctor', '--json'], { timeout: 8000, cwd: os.tmpdir() }, (_e, out) => { try { const c = JSON.parse(out).checks, bad = (n) => c.some((x) => x.name === n && !x.ok); if (!perm.sure) perm.ok = !bad('Desktop') && !bad('Input injection'); perm.why = c.filter((x) => !x.ok).map((x) => `${x.name}: ${x.detail}`).join(' · ').slice(0, 400) } catch { /* keep what was known */ } })
  // what macOS itself answers for a program started by Cortex, one word per permission: it names the switch that is still off
  execFile('osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("ApplicationServices");ObjC.import("CoreGraphics");for(const f of ["AXIsProcessTrusted","CGPreflightPostEventAccess","CGPreflightListenEventAccess","CGPreflightScreenCaptureAccess"])ObjC.bindFunction(f,["bool",[]]);JSON.stringify({ax:$.AXIsProcessTrusted(),post:$.CGPreflightPostEventAccess(),listen:$.CGPreflightListenEventAccess(),screen:$.CGPreflightScreenCaptureAccess()})'], { timeout: 8000 }, (_e, out) => { try { const j = JSON.parse(out); perm.off = [!j.screen && 'Screen & System Audio Recording', !(j.ax && j.post) && 'Accessibility', !j.listen && 'Input Monitoring'].filter(Boolean); perm.sure = true; perm.ok = j.screen && j.post; if (perm.ok) perm.why = '' } catch { /* unknown */ } }) }
permLook() // asked once at the start, so the first answer is already the true one
const FAKE = !!process.env.DESKDIVE_FAKE
export const deskReady = () => { if (FAKE) return existsSync(BIN) ? 'ok' : 'missing'; permLook(); return !existsSync(BIN) ? 'missing' : MAC ? (perm.ok ? 'ok' : 'perm') : (process.env.XDG_SESSION_TYPE || '').toLowerCase() === 'wayland' || !process.env.DISPLAY ? 'xorg' : 'ok' }
let p = null, seq = 0, wait = new Map(), gone = () => {}, view = null, last = '', n = 0, heard = 0, words = '', cause = ''
// the screen being worked on, once known: every later picture asks for it alone. `solo`: there is only one screen
let mon = null, solo = false
export const deskGone = (f) => { gone = f }
/** True when Cortex shows its own sign, Stop, typing box and marks: then DeskDive's bar stays off. */
let own = false; export const deskOwnBar = (on) => { own = !!on }
/** The picture the plans are written in, and where it is on the screen, so Cortex can draw its marks in the right place. */
/** macOS: what DeskDive's own check says is still missing, in its words. */
export const deskWhy = () => (perm.off?.length ? 'Still off: ' + perm.off.join(', ') + '. ' : '') + (perm.why || '')
export const deskView = () => (view ? { w: view.w, h: view.h, b: view.b } : null)
function start() {
  if (p) return; const env = { ...process.env, ...(MAC ? {} : { DESKDIVE_SESSION: 'x11' }), DESKDIVE_HANDOFF: '1' }; for (const k of Object.keys(env)) if (/_API_KEY$|TOKEN|SECRET|^ANTHROPIC|^OPENAI/i.test(k)) delete env[k]
  heard = 0; words = ''; cause = ''; mon = null; solo = false; const c = p = spawn(BIN, own ? ['mcp', '--headless'] : ['mcp'], { stdio: ['pipe', 'pipe', 'ignore'], env, cwd: os.tmpdir() })
  readline.createInterface({ input: c.stdout }).on('line', (l) => { let j; try { j = JSON.parse(l) } catch { return } wait.get(j.id)?.(j); wait.delete(j.id) })
  const end = () => { if (p !== c) return; p = null; view = null; wait.forEach((f) => f({ error: { message: 'DeskDive stopped' } })); wait.clear(); gone() }
  c.on('error', end); c.on('close', end); c.stdin.on('error', () => {})
}
const rpc = (method, params, ms = 20000) => new Promise((done) => {
  if (!p) return done({ error: { message: 'DeskDive is not running' } }); const id = ++seq, t = setTimeout(() => { if (wait.delete(id)) done({ error: { message: 'DeskDive did not answer' } }) }, ms)
  wait.set(id, (r) => { clearTimeout(t); done(r) }); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
})
/** One tool call. `state` is paused (you took over) or terminated (you pressed Stop). */
async function tool(name, args = {}, ms) {
  const r = await rpc('tools/call', { name, arguments: args }, ms); if (r.error) return { ok: false, why: r.error.message, state: r.error.data?.state }
  const c = r.result.content, d = JSON.parse(c.find((x) => x.type === 'text')?.text || '{}'); return { ok: !r.result.isError, d, img: c.find((x) => x.type === 'image')?.data, why: typeof d.reason === 'string' ? d.reason : d.reason ? JSON.stringify(d.reason) : '' }
}
export const deskState = async () => { const r = await tool('session_status', {}, 4000), t = r.d?.typed; if (t && t[0] > heard) { heard = t[0]; words = String(t[1]).trim().slice(0, 500) } if (r.ok) cause = typeof r.d.pause_cause === 'string' ? r.d.pause_cause : r.d.pause_cause ? 'review' : ''; return r.ok ? r.d.state : r.state || 'gone' }
/** Why DeskDive last paused, as of the last deskState: 'person' when someone used the mouse or keyboard, 'stuck' when it paused itself (three actions that changed nothing, a lost screen), '' when it does not say. */
export const deskCause = () => (!cause ? '' : /physical|external|operator/.test(cause) ? 'person' : 'stuck')
/** What you typed in the box on DeskDive's pill, once (patches/cortex.patch hands it over). Only when DeskDive shows its own pill. */
export const deskSaid = () => { const t = words; words = ''; return t }
/** Go on after a pause or a stop. DeskDive's own build only reports whether it has resumed and cannot be told to (our patched build can),
 *  so when it is still held, it is started again: a new one is ready in about a second, and it keeps the screen and the picture it was working with. */
export async function deskResume() {
  if (!p) return { ok: false, why: 'DeskDive is not running' }
  const r = await tool('session_resume', {}, 4000), st = r.ok ? r.d?.state : r.state; if (st === 'editing' || r.ok && st !== 'paused' && st !== 'terminated') return r
  const v = view, m = mon, one = solo; await shut(); const o = await deskOpen(); if (!o.ok) return o
  view = v; mon = m; solo = one; if (v) await fresh(); return { ok: true, again: true }
}
/** Close it and wait until it is really gone, so the next one never meets it. */
const shut = () => new Promise((done) => { const c = p; p = null; view = null; wait.forEach((f) => f({ error: { message: 'closed' } })); wait.clear(); if (!c || c.exitCode !== null) return done(); const t = setTimeout(() => { c.kill('SIGKILL'); done() }, 1500); c.once('close', () => { clearTimeout(t); done() }); c.stdin.end(); setTimeout(() => c.kill(), 300) })
export const deskHalt = () => (p ? tool('session_stop', {}, 3000) : null)
export function deskClose() { const c = p; p = null; view = null; wait.forEach((f) => f({ error: { message: 'closed' } })); wait.clear(); if (c) { c.stdin.end(); setTimeout(() => c.kill(), 400) } }
export async function deskOpen() {
  const s = deskReady(); if (s !== 'ok') return { ok: false, why: s }
  if (p) { const st = await deskState(); if (st === 'paused' || st === 'terminated') await deskResume(); if (st !== 'gone') return { ok: true } ; deskClose() }
  start(); const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cortex', version: '1' } }, 8000); if (r.error) { deskClose(); return { ok: false, why: r.error.message } }
  p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); return { ok: true }
}

const inside = (b, x, y) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
/** The picture of one monitor: the one with the window in front, so a second screen never makes everything tiny. */
let hands = null
/** Called before and after a picture of the screen ('look') and a move of the pointer ('act'), so Cortex's own sign is never on the picture and never under the click.
 *  Before, it may return a promise: that is waited for. */
export const deskOnHands = (f) => { hands = f }
const around = async (kind, f) => { const h = hands; if (h) await h(kind, true); try { return await f() } finally { h?.(kind, false) } }
export const deskLook = (o) => around('look', () => look0(o))
const inFront = (D, pointer) => { // the screen with the window in front; with no window, the one with the pointer
  if (!D?.monitors || D.monitors.length < 2) return null; const w = D.active_window?.bounds, on = (x, y) => D.monitors.find((m) => inside(m.bounds, x, y)), byWin = w && w.width > 20 ? on(w.x + w.width / 2, w.y + w.height / 2) : null; if (byWin || !pointer) return byWin?.id ?? null
  const pt = D.pointer?.point, m = (pt && on(D.bounds.x + pt.x * D.bounds.width, D.bounds.y + pt.y * D.bounds.height)) || D.monitors.find((x) => x.primary) || D.monitors[0]; return m?.id ?? null
}
const which = () => (mon ? { monitor_id: mon } : {})
/** One picture from DeskDive. macOS gives up on a capture after three seconds when the screen is busy, so a failed one is tried again twice. */
async function see(args) { let r; for (let i = 0; i < 3; i++) { r = await tool('desktop_observe', args); if (r.ok || r.state || !p) break; await nap(300) } return r }
/** A small new picture of the same screen: DeskDive ties every click to its newest picture, and drops that picture when it took one of its own. */
const fresh = () => tool('desktop_observe', { ...which(), max_size: [320, 320] })
async function look0({ settle = 0, big = false } = {}, again = false) {
  const small = { max_size: [320, 320] }, until = Date.now() + settle * 1000
  // the first time, one small picture of everything tells which screen to work on. After that only that screen is asked for: half the pictures,
  // and DeskDive keeps its record of them (it starts a new record whenever the picture changes from one screen to all of them)
  if (!mon && !solo || settle) {
    let a = await see({ ...which(), ...small }), was = a.img; while (a.ok && Date.now() < until) { await nap(130); a = await see({ ...which(), ...small }); if (a.img === was) break; was = a.img }
    if (!a.ok) { if (mon && !a.state && !again) { mon = null; return look0({ settle: 0, big }, true) } return a }
    if (!mon) { mon = inFront(a.d, true); solo = !mon }
  }
  const size = big ? {} : { max_size: [1400, 900] }; let r = await see({ ...which(), ...size })
  // that screen is no longer there (unplugged, or asleep): find the one to work on again
  if (!r.ok) { if (mon && !r.state && !again) { mon = null; return look0({ settle: 0, big }, true) } return r }
  // the window in front is on the other screen now, or a second screen was plugged in: follow it. Not for the close look before a click, which must match the picture the click was planned on
  if (!big) { const m = inFront(r.d, solo); if (m && m !== mon) { mon = m; solo = false; r = await see({ ...which(), ...size }); if (!r.ok) return r } }
  if (!big && r.img.length > 4.5e6) r = await see({ ...which(), max_size: [900, 600] }); if (!r.ok) return r
  if (!big) { if (r.img !== last) n++; last = r.img; view = { w: r.d.width, h: r.d.height, b: r.d.bounds } } // plans are written in this picture's pixels
  const f = r.d.active_window?.bounds, b = r.d.bounds, ok = f && f.width > 20, mid = [Math.round(((ok ? f.x + f.width / 2 : b.x + b.width / 2) - b.x) * r.d.width / b.width), Math.round(((ok ? f.y + f.height * 0.62 : b.y + b.height * 0.62) - b.y) * r.d.height / b.height)]
  return { ok: true, mid, img: r.img, w: r.d.width, h: r.d.height, b: r.d.bounds, n, title: (r.d.active_window?.title || '').slice(0, 120), win: r.d.active_window?.id || '' }
}
const RING = `import sys,io,base64
from PIL import Image,ImageDraw
x,y=float(sys.argv[1]),float(sys.argv[2]); im=Image.open(io.BytesIO(base64.b64decode(sys.stdin.read()))).convert('RGB'); x*=im.width; y*=im.height
ImageDraw.Draw(im).ellipse([x-20,y-20,x+20,y+20],outline=(255,79,163),width=4)
l=int(max(0,min(im.width-760,x-380))); t=int(max(0,min(im.height-480,y-240))); f=io.BytesIO(); im.crop((l,t,min(im.width,l+760),min(im.height,t+480))).save(f,'JPEG',quality=85); print(base64.b64encode(f.getvalue()).decode())`
/** The part of the screen around a spot, with a pink ring on it, for the safety check. */
// macOS has no Pillow: the same picture is made with the system's own drawing, through osascript
const RING_MAC = `ObjC.import('AppKit');function run(a){var x=parseFloat(a[0]),y=parseFloat(a[1]),d=$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile,s=$.NSString.alloc.initWithDataEncoding(d,4),r=$.NSBitmapImageRep.imageRepWithData($.NSData.alloc.initWithBase64EncodedStringOptions(s,1)),W=r.pixelsWide,H=r.pixelsHigh;x*=W;y*=H;var cw=Math.min(760,W),ch=Math.min(480,H),l=Math.max(0,Math.min(W-cw,x-380)),t=Math.max(0,Math.min(H-ch,y-240)),o=$.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null,cw,ch,8,4,true,false,$.NSCalibratedRGBColorSpace,0,0);$.NSGraphicsContext.saveGraphicsState;$.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(o));r.drawInRect($.NSMakeRect(-l,-(H-t-ch),W,H));$.NSColor.colorWithSRGBRedGreenBlueAlpha(1,0.31,0.64,1).set;var p=$.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(x-l-20,ch-(y-t)-20,40,40));p.lineWidth=4;p.stroke;$.NSGraphicsContext.restoreGraphicsState;return ObjC.unwrap(o.representationUsingTypeProperties(3,$({NSImageCompressionFactor:0.85})).base64EncodedStringWithOptions(0))}`
export async function deskCrop(x, y) {
  if (!view) return { ok: false, why: 'no picture yet' }; const v = view, f = await deskLook({ big: true }); if (!f.ok) return f
  if (MAC) return new Promise((done) => { const c = execFile('osascript', ['-l', 'JavaScript', '-e', RING_MAC, String(x / v.w), String(y / v.h)], { maxBuffer: 2e7, timeout: 10000 }, (e, out) => done(e || !out.trim() ? { ok: false, why: 'no crop' } : { ok: true, img: out.trim(), jpeg: true })); c.stdin.on('error', () => {}); c.stdin.end(f.img) })
  return new Promise((done) => { const c = execFile('python3', ['-I', '-c', RING, String(x / v.w), String(y / v.h)], { maxBuffer: 2e7, timeout: 8000 }, (e, out) => done(e ? { ok: false, why: 'no crop' } : { ok: true, img: out.trim(), jpeg: true })); c.stdin.on('error', () => {}); c.stdin.end(f.img) })
}
const at = (x, y) => ({ point: { x: Math.max(0, Math.min(1, x / view.w)), y: Math.max(0, Math.min(1, y / view.h)) } })
const KEY = { ...(MAC ? { super: 'cmd', command: 'cmd', win: 'cmd', meta: 'cmd', option: 'alt' } : {}), plus: '+', minus: '-', equal: '=', comma: ',', period: '.', dot: '.', slash: '/', control: 'ctrl', return: 'enter', esc: 'escape', page_up: 'pageup', page_down: 'pagedown' }
/** A new request from you: DeskDive refuses a fourth identical click, which is right inside one task but not when you ask four times. */
let anew = false; export const deskAnew = () => { anew = true }
/** Do one thing. The check before it, and any question to you, happen in drive.mjs (patches/cortex.patch stops DeskDive asking a second time). */
export async function deskAct(c) {
  if (!view && c.do !== 'press' && c.do !== 'type') return { ok: false, why: 'no picture yet' }
  const action = c.do === 'click' ? { click: { target: at(c.x, c.y), button: c.button || 'left', count: c.times || 1 } } : c.do === 'move' ? { move: { target: at(c.x, c.y) } } : c.do === 'drag' ? { drag: { from: at(c.x, c.y), to: at(c.x2, c.y2) } } : c.do === 'scroll' ? (c.dy ? { scroll: { target: at(c.x, c.y), delta: SCROLL * c.dy } } : null) : c.do === 'press' ? { key: { chord: c.keys.map((k) => KEY[k.toLowerCase()] || k.toLowerCase()) } } : c.do === 'type' ? { text: c.text } : null
  if (!action) return { ok: false, why: 'DeskDive cannot do that' }
  // after that first move DeskDive takes a picture of its own and forgets ours, and the click was then refused as "Stale observation": give it a new one
  if (anew && c.do === 'click') { await tool('desktop_act', { action: { move: { target: at(c.x, c.y) } } }); await fresh() } anew = false
  const go = () => tool('desktop_act', { action }, 60000), bare = c.do === 'press' || c.do === 'type'; let r = await (bare ? go() : around('act', go))
  // refused only because its picture was out of date: take a new one of the same screen and do it once more, instead of failing the step
  if (!r.ok && !r.state && /stale|observe before/i.test(r.why || '')) { const twice = async () => { await fresh(); return go() }; r = await (bare ? twice() : around('act', twice)) }
  if (r.d?.status !== 'reviewing') return r
  for (;;) { await nap(150); const s = await deskState(); if (s === 'reviewing') continue; if (s === 'paused') { await deskResume(); return { ok: false, why: 'it was not confirmed on the DeskDive pill' } } return s === 'terminated' || s === 'gone' ? { ok: false, state: s } : { ok: true } }
}
const SCROLL = -1 // DeskDive counts up as positive
/** Marks you can click through. They are left out of DeskDive's own pictures. */
export function deskMarks(list) {
  if (!p || !view || own) return // with its own sign, Cortex draws the marks itself
  const kx = view.b.width / view.w, ky = view.b.height / view.h, shapes = []
  for (const m of list) {
    const [a, b, c, d] = m.p, o = at(a, b).point; let lab = o
    if (m.kind === 'arrow') { shapes.push({ arrow: { from: o, to: at(c, d).point } }); lab = o } else if (m.kind === 'box') { shapes.push({ box: { bounds: { x: Math.round(view.b.x + a * kx), y: Math.round(view.b.y + b * ky), width: Math.round(c * kx), height: Math.round(d * ky) } } }); lab = at(a, b + d + 8).point } else { const R = Math.max(16, (m.kind === 'circle' ? c : 18) * kx); shapes.push({ circle: { center: o, radius_px: R } }); lab = at(a + R / kx + 8, b).point }
    if (m.label) shapes.push({ label: { at: lab, text: m.label.slice(0, 80) } })
  }
  return tool('overlay_annotate', { shapes: [] }, 4000).then(() => (shapes.length ? tool('overlay_annotate', { shapes }, 4000) : null))
}
/** Seconds since anyone used the mouse or keyboard (DeskDive's own moves count too). */
/** DeskDive does not tell what control is at a spot, and waits by the clock. */
export const deskAt = async () => null
export const deskHealth = () => ({ engine: 'DeskDive', running: !!p, built: existsSync(BIN), shot: null })
export const deskFocus = async () => null
export const deskWait = async (ms) => { await nap(ms); return { changed: null, still: false, ms } }
export const deskIdle = () => MAC ? new Promise((done) => execFile('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { timeout: 2000, maxBuffer: 4e6 }, (e, o) => { const m = /"HIDIdleTime" = (\d+)/.exec(o || ''); done(e || !m ? null : Math.round(+m[1] / 1e6)) })) : new Promise((done) => execFile('gdbus', ['call', '--session', '--dest', 'org.gnome.Mutter.IdleMonitor', '--object-path', '/org/gnome/Mutter/IdleMonitor/Core', '--method', 'org.gnome.Mutter.IdleMonitor.GetIdletime'], { timeout: 2000 }, (e, o) => { const m = /uint64 (\d+)/.exec(o || ''); done(e || !m ? null : +m[1]) }))

const xprop = (...a) => new Promise((done) => execFile('xprop', a, { timeout: 2000 }, (e, o) => done(e ? '' : o)))
const windows = async () => { const o = await xprop('-root', '_NET_CLIENT_LIST', '_NET_ACTIVE_WINDOW'); return { all: new Set((/LIST.*/.exec(o)?.[0] || '').match(/0x[0-9a-f]+/g)), front: /ACTIVE.*?(0x[0-9a-f]+)/.exec(o)?.[1] || '' } }
/** Open an app by the name people call it, and wait for its window: a big one can need 20 seconds the first time. */
// macOS: the apps in the Applications folders, opened with `open`, and waited for until one comes to the front
const front = () => new Promise((done) => execFile('lsappinfo', ['front'], { timeout: 2000 }, (e, o) => done(e ? '' : o.trim())))
async function launchMac(name) {
  const dirs = ['/Applications', path.join(os.homedir(), 'Applications'), '/System/Applications', '/System/Applications/Utilities', '/Applications/Utilities'], apps = [], seen = new Set()
  for (const d of dirs) { let l = []; try { l = readdirSync(d) } catch { continue } for (const f of l) { if (!f.endsWith('.app') || seen.has(f.toLowerCase())) continue; seen.add(f.toLowerCase()); apps.push({ p: path.join(d, f), n: f.slice(0, -4).toLowerCase() }) } }
  const q = name.toLowerCase().replace(/^the\s+|\s+app$/g, '').trim(), W = (n) => n.split(/\s+/), rank = (a) => (a.n === q ? 0 : a.n.startsWith(q) ? 2 : W(a.n).includes(q) ? 3 : q.includes(' ') && W(q).every((w) => W(a.n).includes(w)) ? 3 : q.length > 3 && a.n.includes(q) ? 5 : 9)
  const hit = apps.map((a) => [rank(a), a]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length)[0]?.[1]; if (!hit) return { ok: false, why: `There is no app called ${name}` }
  const was = await front(), open = await new Promise((done) => execFile('pgrep', ['-f', hit.p + '/Contents/MacOS/'], { timeout: 2000 }, (e) => done(!e)))
  const ok = await new Promise((done) => execFile('open', ['-a', hit.p], { timeout: 10000 }, (e) => done(!e))); if (!ok) return { ok: false, why: `${name} could not be opened` }
  for (const end = Date.now() + (open ? 3000 : 30000); Date.now() < end;) { await nap(250); const f = await front(); if (f && f !== was) break }
  await nap(500); return { ok: true, name: hit.n }
}
export async function deskLaunch(name) {
  if (MAC) return launchMac(name)
  const dirs = [path.join(os.homedir(), '.local/share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':'), '/usr/share', '/var/lib/snapd/desktop', '/var/lib/flatpak/exports/share'], seen = new Set(), apps = []
  for (const d of dirs) { let l = []; try { l = readdirSync(path.join(d, 'applications')) } catch { continue } for (const f of l) { if (!f.endsWith('.desktop') || seen.has(f)) continue; seen.add(f); let t = ''; try { t = readFileSync(path.join(d, 'applications', f), 'utf8').split(/^\[Desktop Action/m)[0] } catch { continue } const g = (k) => new RegExp(`^${k}=(.*)$`, 'm').exec(t)?.[1]?.trim() || ''; if (g('NoDisplay') === 'true' || g('Hidden') === 'true' || g('Type') !== 'Application') continue; apps.push({ id: f.slice(0, -8), n: g('Name').toLowerCase(), more: (g('GenericName') + ';' + g('Keywords')).toLowerCase().split(/[;,]/).map((x) => x.trim()) }) } }
  const q = name.toLowerCase().replace(/^the\s+|\s+app$/g, '').trim(), rank = (a) => (a.n === q ? 0 : a.id.toLowerCase() === q || a.id.toLowerCase().endsWith('.' + q) ? 1 : a.n.startsWith(q) ? 2 : a.n.split(/\s+/).includes(q) ? 3 : q.includes(' ') && q.split(/\s+/).every((w) => a.n.split(/\s+/).includes(w)) ? 3 : a.more.includes(q) ? 4 : q.length > 3 && a.n.includes(q) ? 5 : 9)
  const hit = apps.map((a) => [rank(a), a]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].n.length - b[1].n.length)[0]?.[1]; if (!hit) return { ok: false, why: `There is no app called ${name}` }
  const was = await windows(), key = hit.id.split(/[._-]/).filter((x) => x.length > 3).at(-1)?.toLowerCase() || hit.n.split(' ')[0], open = was.all.size ? (await Promise.all([...was.all].map((w) => xprop('-id', w, 'WM_CLASS')))).join().toLowerCase().includes(key) : true
  spawn('gtk-launch', [hit.id], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
  for (const end = Date.now() + (open ? 4000 : 30000); Date.now() < end;) { await nap(250); const w = await windows(); if (w.front !== was.front && w.front || [...w.all].some((x) => !was.all.has(x))) break }
  await nap(400); return { ok: true, name: hit.n }
}
process.on('exit', () => p?.kill())

/** One small picture of the screen as it is now, for the phone's "Show me". It does not touch what a running task has seen. */
export const deskPeek = async () => { const r = await tool('desktop_observe', { max_size: [760, 480] }); return r.ok && r.img ? { ok: true, img: r.img, w: r.d.width, h: r.d.height } : { ok: false, why: r.why || 'no picture' } }

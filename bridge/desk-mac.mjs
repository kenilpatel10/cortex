// The eyes and hands on macOS: Cortex's own small helper (hands/hands.swift), instead of DeskDive. It takes the picture and moves the mouse and keyboard through
// macOS itself, and nothing else: no session that can pause or go stale, no second opinion, no bar of its own. Stop, "you took the mouse", the check before
// anything that matters and every question to you stay where they always were, in drive.mjs. Same functions as desk-dive.mjs, so drive.mjs does not care which one it has.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline'
import { deskLaunch } from './desk-dive.mjs'
export { deskLaunch }

const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, 'hands', 'hands.swift'), BIN = process.env.CORTEX_HANDS || path.join(os.homedir(), '.cortex', 'bin', 'cortex-hands')
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
/** Is the helper built from the source as it is now? */
export const handsReady = () => { try { return !!process.env.CORTEX_HANDS || statSync(BIN).mtimeMs >= statSync(SRC).mtimeMs } catch { return false } }
/** Build it with the Swift that comes with Apple's command line tools: a few seconds. True when it is there afterwards. */
let building = null
export const handsBuild = () => building ||= new Promise((done) => { try { mkdirSync(path.dirname(BIN), { recursive: true }) } catch { /* reported by the build */ }
  execFile('swiftc', ['-O', '-parse-as-library', '-swift-version', '5', SRC, '-o', BIN + '.new'], { timeout: 240000 }, (e) => { building = null; if (e) return done(false); try { renameSync(BIN + '.new', BIN); done(true) } catch { done(false) } }) })

let p = null, seq = 0, wait = new Map(), gone = () => {}, view = null, last = '', n = 0, screen = 0, hands = null, perm = { at: 0, ok: true, off: [] }
function start() {
  if (p) return; const c = p = spawn(BIN, [], { stdio: ['pipe', 'pipe', 'ignore'], cwd: os.tmpdir() })
  readline.createInterface({ input: c.stdout }).on('line', (l) => { let j; try { j = JSON.parse(l) } catch { return } wait.get(j.id)?.(j); wait.delete(j.id) })
  const end = () => { if (p !== c) return; p = null; wait.forEach((f) => f({ ok: false, why: 'the helper stopped' })); wait.clear() }
  c.on('error', end); c.on('close', end); c.stdin.on('error', () => {})
}
/** One request. The helper is started when it is not there, and started again by the next request when it has died: there is nothing in it to lose. */
const call = (o, ms = 12000) => new Promise((done) => {
  if (!existsSync(BIN)) return done({ ok: false, why: 'the helper is not built' }); start(); const id = ++seq, t = setTimeout(() => { if (wait.delete(id)) { done({ ok: false, why: 'the helper did not answer' }); const c = p; p = null; c?.kill() } }, ms)
  wait.set(id, (r) => { clearTimeout(t); done(r) }); p.stdin.write(JSON.stringify({ id, ...o }) + '\n')
})
// what macOS allows, asked from the helper itself (it runs with Cortex's permissions), at most every 15 seconds
const permLook = async () => { if (Date.now() - perm.at < 15000) return; perm.at = Date.now(); const r = await call({ do: 'perm' }, 5000); if (r.ok) perm = { at: perm.at, ok: r.screen && r.hands, off: [!r.screen && 'Screen & System Audio Recording', !r.hands && 'Accessibility'].filter(Boolean) } }
if (existsSync(BIN)) void permLook()
export const deskReady = () => { if (!existsSync(BIN)) return 'missing'; void permLook(); return perm.ok ? 'ok' : 'perm' }
export const deskWhy = () => (perm.off.length ? 'Still off: ' + perm.off.join(', ') + '. ' : '')
export const deskGone = (f) => { gone = f }
export const deskOwnBar = () => {}
export const deskView = () => (view ? { w: view.w, h: view.h, b: view.b } : null)
// nothing in the helper can pause, stop or wait for a review: these stay for drive.mjs, which asks them of either kind of hands
export const deskState = async () => 'ready'
export const deskCause = () => ''
export const deskSaid = () => ''
export const deskResume = async () => ({ ok: true })
export const deskHalt = () => null
export const deskAnew = () => {}
export const deskMarks = () => {}
export function deskClose() { const c = p; p = null; view = null; wait.forEach((f) => f({ ok: false, why: 'closed' })); wait.clear(); if (c) { c.stdin.end(); setTimeout(() => c.kill(), 300) } }
export async function deskOpen() { perm.at = 0; await permLook(); const s = deskReady(); return s === 'ok' ? { ok: true } : { ok: false, why: s } }

export const deskOnHands = (f) => { hands = f }
const around = async (kind, f) => { const h = hands; if (h) await h(kind, true); try { return await f() } finally { h?.(kind, false) } }
/** One picture, tried again twice when macOS was slow or the helper had to be started again. */
async function see(o) { let r; const t0 = Date.now(); for (let i = 0; i < 3; i++) { r = await call({ do: 'look', ...o }); if (r.ok || r.perm) break; await nap(250) } shot = { at: Date.now(), ms: Date.now() - t0, ok: !!r.ok, why: r.ok ? '' : String(r.why || '').slice(0, 160) }; return r }
/** For the health view: which hands these are, and how the last picture of the screen went. */
let shot = null
export const deskHealth = () => ({ engine: 'Cortex\'s own helper for macOS', running: !!p, built: handsReady(), shot })
export const deskLook = (o) => around('look', () => look0(o))
/** The picture of the screen with the window in front. `settle`: wait until it stops changing, at most that many seconds. `big`: every dot, for the close look before a click. */
async function look0({ settle = 0, big = false } = {}) {
  if (settle && screen) { const until = Date.now() + settle * 1000; let was = null; for (;;) { const a = await call({ do: 'look', screen, max: [320, 320] }); if (!a.ok || a.img === was || Date.now() >= until) break; was = a.img; await nap(130) } }
  const r = await see(big ? { screen } : { max: [1400, 900] }); if (!r.ok) return r
  if (!big) { if (r.img !== last) n++; last = r.img; screen = r.screen; view = { w: r.w, h: r.h, b: r.b } } // plans are written in this picture's pixels
  const f = r.window?.bounds, b = r.b, ok = f && f.width > 20, mid = [Math.round(((ok ? f.x + f.width / 2 : b.x + b.width / 2) - b.x) * r.w / b.width), Math.round(((ok ? f.y + f.height * 0.62 : b.y + b.height * 0.62) - b.y) * r.h / b.height)]
  return { ok: true, mid, img: r.img, jpeg: !!r.jpeg, w: r.w, h: r.h, b, n, title: (r.window?.title || r.window?.app || '').slice(0, 120), win: String(r.window?.id || '') }
}
/** A spot in the picture, as a place on the screen. */
const at = (x, y) => ({ x: view.b.x + Math.max(0, Math.min(1, x / view.w)) * view.b.width, y: view.b.y + Math.max(0, Math.min(1, y / view.h)) * view.b.height })
/** The part of the screen around a spot, with a pink ring on it, for the safety check. */
export async function deskCrop(x, y) {
  if (!view) return { ok: false, why: 'no picture yet' }; const g = at(x, y), r = await around('look', () => see({ screen, crop: { x: g.x - view.b.x, y: g.y - view.b.y, width: 520, height: 330 }, ring: g, max: [1040, 660] }))
  return r.ok ? { ok: true, img: r.img, jpeg: true } : r
}
const KEY = { super: 'cmd', command: 'cmd', win: 'cmd', meta: 'cmd', option: 'alt', plus: '=', minus: '-', equal: '=', comma: ',', period: '.', dot: '.', slash: '/', control: 'ctrl', return: 'enter', esc: 'escape', page_up: 'pageup', page_down: 'pagedown', pgup: 'pageup', pgdn: 'pagedown', spacebar: 'space', arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' }
/** Do one thing. The check before it, and any question to you, happen in drive.mjs. */
export async function deskAct(c) {
  if (!view && c.do !== 'press' && c.do !== 'type') return { ok: false, why: 'no picture yet' }
  const o = c.do === 'click' ? { kind: 'click', ...at(c.x, c.y), button: c.button || 'left', count: c.times || 1 } : c.do === 'move' ? { kind: 'move', ...at(c.x, c.y) } : c.do === 'drag' ? { kind: 'drag', ...at(c.x, c.y), x2: at(c.x2, c.y2).x, y2: at(c.x2, c.y2).y } : c.do === 'scroll' ? (c.dy ? { kind: 'scroll', ...at(c.x, c.y), dy: c.dy } : null) : c.do === 'press' ? { kind: 'key', chord: c.keys.map((k) => KEY[k.toLowerCase()] || k.toLowerCase()) } : c.do === 'type' ? { kind: 'text', text: c.text } : null
  if (!o) return { ok: false, why: 'That cannot be done' }
  const go = () => call({ do: 'act', ...o }, 60000), r = await (c.do === 'press' || c.do === 'type' ? go() : around('act', go)); if (r.perm) perm.at = 0
  return r
}
/** The real control at a spot of the picture, as macOS knows it (kind, name, whether it is for a password), and, when the click names something that is not
 *  there but is right next to it, the spot of that control instead. Null when macOS does not say. */
export async function deskAt(x, y, label) {
  if (!view) return null; const g = at(x, y), r = await call({ do: 'at', x: g.x, y: g.y, label: String(label || '').slice(0, 120) }, 2500); if (!r.ok || !r.known) return null
  const px = (gx, gy) => ({ x: Math.round((gx - view.b.x) / view.b.width * view.w), y: Math.round((gy - view.b.y) / view.b.height * view.h) })
  return { here: r.here, near: r.near || null, snap: r.near && Number.isFinite(r.x) ? px(r.x, r.y) : null }
}
/** The field the keyboard is in now, as macOS knows it: its kind, its name, whether it is for a password. Null when macOS does not say. */
export async function deskFocus() { const r = await call({ do: 'at', focus: true }, 2500); return r.ok && r.known ? { here: r.here } : null }
/** Wait for the screen instead of the clock: until it has changed and stands still again, at most `ms`. When nothing moves at all it gives up after 1.2 seconds. */
export const deskWait = (ms) => around('look', async () => {
  const t0 = Date.now(), cap = Math.max(250, ms); let first = null, was = null, changed = false, still = false
  for (;;) {
    const a = await call({ do: 'look', screen, max: [320, 320] }); if (!a.ok) { await nap(Math.max(0, cap - (Date.now() - t0))); break }
    if (first === null) first = a.img; else { if (a.img !== first) changed = true; if (changed && a.img === was) { still = true; break } if (!changed && Date.now() - t0 >= Math.min(cap, 1200)) break }
    was = a.img; const left = cap - (Date.now() - t0); if (left <= 0) break; await nap(Math.min(150, left))
  }
  return { changed, still, ms: Date.now() - t0 }
})
/** The text selected in the app in front, whatever app that is. */
export const deskPicked = async () => { const r = await call({ do: 'picked' }, 5000); if (r.perm) perm.at = 0; return { ok: !!r.ok, perm: !!r.perm, secure: !!r.secure, text: String(r.text || ''), app: String(r.app || '').slice(0, 80), why: r.ok ? '' : String(r.why || '') } }
/** Milliseconds since anyone used the mouse or keyboard (the helper's own moves count too). */
export const deskIdle = async () => { const r = await call({ do: 'idle' }, 3000); return r.ok ? Math.round(r.idle * 1000) : null }
/** One small picture of the screen as it is now, for the phone's "Show me". It does not touch what a running task has seen. */
export const deskPeek = async () => { const r = await see({ max: [760, 480], fmt: 'png' }); return r.ok && r.img ? { ok: true, img: r.img, w: r.w, h: r.h } : { ok: false, why: r.why || 'no picture' } }
process.on('exit', () => p?.kill())

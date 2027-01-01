// Teams, live and read only. Teams in Chrome already raises a desktop notification for new messages; this listens for those on this computer's own message bus.
// Anything that is not from Teams is dropped on arrival: not stored, not logged, not passed on. Nothing is ever sent to Teams.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import readline from 'node:readline'

const FILE = process.env.CORTEX_TEAMS_FILE || path.join(os.homedir(), '.cortex', 'teams.json')
let st = { at: 0, chats: [], on: true, live: [] }; try { st = { ...st, ...JSON.parse(readFileSync(FILE, 'utf8')) } } catch { /* no snapshot yet */ }
for (const c of st.chats) if (c.at > Date.now() + 864e5) c.at = Date.now() - 90 * 864e5 // read with day and month the wrong way round: old, until the list says when
const save = () => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(st, null, 1), { mode: 0o600 }) }
let proc = null, err = '', told = () => {}, seen = [], again = 0, fresh = () => {}
/** Called once for every new message, with what is known of its chat: this is where it is judged. */
export const teamsFresh = (cb) => { fresh = cb }
export const teamsSave = () => { save(); told({}) }
export const teamsMuted = (id) => !!id && (st.mute || []).includes(id)
export const teamsMute = (list) => { st.mute = (Array.isArray(list) ? list : []).filter((x) => typeof x === 'string').slice(0, 200); save(); return teamsState() }
const plain = (t) => String(t || '').replace(/<a [^>]*>([^<]*)<\/a>/g, '$1').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim()
const HOST = /^(?:https?:\/\/)?(?:[\w-]+\.)*teams\.(?:cloud\.microsoft|microsoft\.com|live\.com)\/?$/i
/** The message in a notification, or null when it is not from Teams. */
export function fromTeams(app, title, body) {
  const lines = plain(body).split('\n').map((l) => l.trim()), web = HOST.test(lines[0] || ''); if (!web && !/microsoft teams/i.test(app || '')) return null
  const text = (web ? lines.slice(1) : lines).filter(Boolean).join(' ').slice(0, 400), t = plain(title).slice(0, 120); if (!t) return null
  return { title: t, text: /^\d{4,8}$/.test(text) ? '(number hidden)' : text }
}
function heard(line) {
  let d; try { const j = JSON.parse(line); if (j.member !== 'Notify') return; d = j.payload?.data } catch { return } if (!Array.isArray(d)) return
  const m = fromTeams(d[0], d[3], d[4]); if (!m || helperOn()) return; // the Chrome helper sees the same message, with more detail
  const now = Date.now(), k = m.title + '\u0001' + m.text
  seen = seen.filter((x) => now - x.at < 4000); if (seen.some((x) => x.k === k)) return; seen.push({ k, at: now }) // the desktop relays each notice twice
  const x = { id: 'tm' + now + Math.random().toString(36).slice(2, 5), at: now, ...m }; st.live = [x, ...st.live].slice(0, 80); save(); told(x); void fresh(x, null)
}
// ---- The Chrome helper (cortex/teams-helper): the open Teams tab itself. It asks here for work, so nothing on the network can reach the tab. ----
const MAN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cortex', 'teams-helper', 'manifest.json'), version = () => { try { return JSON.parse(readFileSync(process.env.CORTEX_HELPER_MANIFEST || MAN, 'utf8')).version } catch { return undefined } }
const H = { seen: 0, n: 0, queue: [], wait: null, acks: new Map() }
export const helperOn = () => Date.now() - H.seen < 45000
/** Teams writes a date the way the computer does: 14/11 or 11/14. A number above 12 anywhere in the list tells which comes first; otherwise what was seen last time. */
const dayFirst = (ws) => { for (const w of ws) { const d = /^(\d{1,2})\/(\d{1,2})/.exec(w || ''); if (d && +d[1] > 12) return true; if (d && +d[2] > 12) return false } return st.dm === true }
export const atOf = (w, i, dm = false) => { const n = new Date(), t = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(w), d = /^(\d{1,2})\/(\d{1,2})/.exec(w), k = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(w.slice(0, 3).toLowerCase()); if (t) { let h = +t[1]; if (/pm/i.test(t[3] || '') && h < 12) h += 12; if (/am/i.test(t[3] || '') && h === 12) h = 0; n.setHours(h, +t[2], 0, 0) } else if (d) { n.setMonth(+d[dm ? 2 : 1] - 1, +d[dm ? 1 : 2]); n.setHours(18, 0, 0, 0); if (n > new Date()) n.setFullYear(n.getFullYear() - 1) } else if (k >= 0) { n.setDate(n.getDate() - ((n.getDay() - k + 7) % 7 || 7)); n.setHours(18, 0, 0, 0) } else { n.setDate(n.getDate() - 1); n.setHours(18, 0, 0, 0) } return n.getTime() - i }
const str = (v, n) => String(v ?? '').slice(0, n)
export function helperSays(b) {
  H.seen = Date.now()
  if (b.n) { H.acks.get(b.n)?.({ ok: b.ok === true, why: str(b.why, 80) }); H.acks.delete(b.n); return }
  if (!Array.isArray(b.chats)) return; const was = new Map(st.chats.map((c) => [c.id, c])), now = Date.now(), news = []
  const dm = dayFirst(b.chats.map((c) => c?.when)); st.dm = dm
  const list = b.chats.slice(0, 60).filter((c) => /^(19:[\w.:@=-]{5,200}|48:notes)$/.test(c?.id) && c.name).map((c, i) => ({ id: c.id, name: str(c.name, 120), at: atOf(str(c.when, 12), i, dm), text: str(c.text, 300), unread: c.unread === true, tag: c.tag === true }))
  for (const c of list) { const o = was.get(c.id); if (o && o.text === c.text && Math.abs(o.at - c.at) < 120000) c.at = o.at; if (c.unread && (!o ? now - c.at < 180000 && was.size : o.text !== c.text || (!o.unread && now - c.at < 180000)) && now - c.at < 600000) news.push(c) }
  const ids = new Set(list.map((c) => c.id)), key = JSON.stringify(list); st.chats = [...list, ...st.chats.filter((c) => !ids.has(c.id))].slice(0, 80); st.at = now
  for (const c of news) { const x = { id: 'tm' + now + Math.random().toString(36).slice(2, 5), at: now, cid: c.id, title: c.name, text: c.text, ...(c.tag ? { tag: true } : {}) }; st.live = [x, ...st.live].slice(0, 80); void fresh(x, c) }
  if (news.length || key !== H.key) { H.key = key; save(); told({}) }
}
/** Which helper is running in Chrome (older ones do not say). */
export const helperIs = (v) => { H.ver = /^\d+(\.\d+){1,3}$/.test(v || '') ? v : '1.0.0' }
export function helperWait(res, send) { H.seen = Date.now(); H.wait?.({}); const c = H.queue.find((x) => Date.now() - x.born < 10000); H.queue = []; if (c) return send(c.cmd); const t = setTimeout(() => H.wait === done && done({}), 20000), done = (v) => { clearTimeout(t); if (H.wait === done) H.wait = null; H.seen = Date.now(); send(v) }; H.wait = done; res.on('close', () => { if (H.wait === done) { clearTimeout(t); H.wait = null } }) }
/** Ask the open tab to do one thing. Only chats already in your list can be named. */
export async function helperDo(type, { id, text }) {
  const c = st.chats.find((x) => x.id === id); if (!c) return { ok: false, why: 'unknownchat' }; if (!helperOn()) return { ok: false, why: 'nohelper' }
  if (type === 'send' && (!String(text || '').trim() || text.length > 4000)) return { ok: false, why: 'text' }
  const n = ++H.n, cmd = { n, type, id: c.id, name: c.name, ...(type === 'send' ? { text: String(text) } : {}) }
  return new Promise((done) => { H.acks.set(n, done); setTimeout(() => { if (H.acks.delete(n)) done({ ok: false, why: type === 'send' ? 'unsure' : 'slow' }) }, type === 'send' || type === 'find' ? 110000 : 5000); if (H.wait) H.wait(cmd); else H.queue.push({ cmd, born: Date.now() }) })
}
function start() {
  if (proc || !st.on || process.platform !== 'linux') return; err = ''
  proc = spawn('busctl', ['--user', 'monitor', '--json=short', "--match=type='method_call',interface='org.freedesktop.Notifications',member='Notify'"], { stdio: ['ignore', 'pipe', 'ignore'] })
  readline.createInterface({ input: proc.stdout }).on('line', heard); proc.on('error', (e) => { err = e.message }); proc.on('close', () => { proc = null; if (st.on) { clearTimeout(again); again = setTimeout(start, 15000); again.unref() } })
}
export const teamsState = () => ({ ok: true, triage: true, at: st.at, on: st.on, hearing: !!proc || helperOn(), helper: helperOn(), helperDir: path.dirname(MAN), helperOld: helperOn() && !!version() && H.ver !== version(), error: err, chats: st.chats, live: st.live.filter((x) => Date.now() - x.at < 3 * 864e5) })
export const teamsOn = (on) => { st.on = !!on; save(); if (on) start(); else proc?.kill(); return teamsState() }
export const teamsForget = () => { st.live = []; st.chats = []; st.at = 0; save(); return teamsState() }
export function teamsListen(cb) { told = cb; start(); process.on('exit', () => proc?.kill()) }

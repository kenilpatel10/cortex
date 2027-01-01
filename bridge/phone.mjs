// Your phone. Always: water, and notes, ideas and reminders you write ON the phone. With the second switch "Work from the phone" also the jobs (phone-work.mjs).
// This server has no route to PRs, tickets, people, leave, chats or anything else in the bridge.
// Off until you switch it on in Preferences. It listens on this computer alone: a phone comes in through Tailscale (`tailscale serve`), which is encrypted and only for your own devices.
// Nothing on the office network, Wi-Fi or a VPN can reach it. It answers only a paired phone, and one not used for 30 days must be paired again; pairing needs the 6-digit code shown on the computer (10 minutes, 5 tries).
import { alertOk } from './alert-rules.mjs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { work, workWatch } from './phone-work.mjs'
import { pushOk, pushSend, vapidNew } from './push.mjs'

const FILE = process.env.CORTEX_PHONE_FILE || path.join(process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), 'personal.json'), PORT = Number(process.env.CORTEX_PHONE_PORT) || 4320
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cortex', 'dist'), MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
let st = { on: false, work: false, desk: false, talk: [], phones: [], water: null, seq: 0, inbox: [], rem: [], vapid: null }; try { st = { ...st, ...JSON.parse(readFileSync(FILE, 'utf8')) } } catch { /* first use */ }
const save = () => { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(st, null, 1), { mode: 0o600 }) }
const sha = (t) => createHash('sha256').update(t).digest('hex')
let srv = null, pair = null, err = ''
const IDLE = 30 * 86400000, idOf = (p) => p.hash.slice(0, 12)
/** A phone that was not used for 30 days is no longer let in: a lost or replaced one does not stay connected for ever. */
const prune = () => { const l = st.phones.filter((p) => Date.now() - (p.seen || p.at || 0) < IDLE); if (l.length !== st.phones.length) { st.phones = l; save() } }
const paired = (req) => { const t = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '')?.[1]; if (!t) return null; prune(); const h = Buffer.from(sha(t)), me = st.phones.find((p) => timingSafeEqual(Buffer.from(p.hash), h)) || null; if (me) { const was = me.seen || 0; me.seen = Date.now(); if (me.seen - was > 3600000) save() } return me }
const body = async (req, max = 8000) => { let b = ''; for await (const c of req) { b += c; if (b.length > max) throw new Error('too long') } return JSON.parse(b || '{}') }
const out = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)) }
/** The page and only the files that page itself loads. */
const allowed = () => { const seen = new Set(['phone.html', 'phone.webmanifest', 'brain-192.png', 'brain-512.png', 'phone-sw.js']), todo = ['phone.html']; while (todo.length) { const f = todo.pop(); let t = ''; try { t = readFileSync(path.join(DIST, f), 'utf8') } catch { continue } for (const m of t.matchAll(/(?:assets\/|["'`]\.\/)([\w-]+\.(?:js|css))/g)) { const n = 'assets/' + m[1]; if (!seen.has(n) && existsSync(path.join(DIST, n))) { seen.add(n); todo.push(n) } } } return seen }

async function handle(req, res) {
  const p = new URL(req.url, 'http://x').pathname
  try {
    if (req.method === 'GET' && !p.startsWith('/p/')) {
      const f = p === '/' ? 'phone.html' : p.slice(1); if (!allowed().has(f)) { res.writeHead(404); return res.end() }
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', ...(f === 'phone-sw.js' ? { 'service-worker-allowed': '/' } : {}), 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }); return res.end(readFileSync(path.join(DIST, f)))
    }
    if (req.method !== 'POST') return out(res, 404, {})
    if (p === '/p/pair') {
      const { code, name } = await body(req); if (!pair || Date.now() > pair.until || pair.tries >= 5) return out(res, 403, { error: 'Ask for a new code on the computer.' })
      pair.tries++; if (String(code) !== pair.code) return out(res, 403, { error: pair.tries >= 5 ? 'Too many tries. Ask for a new code on the computer.' : 'That code is not right.' })
      const token = randomBytes(32).toString('hex'); st.phones = [...st.phones, { hash: sha(token), name: String(name || 'Phone').replace(/[^\w .-]/g, '').slice(0, 30), at: Date.now() }].slice(-3); pair = null; save(); return out(res, 200, { token })
    }
    const me = paired(req); if (!me) return out(res, 401, { error: 'not paired' })
    if (p === '/p/sync') {
      const b = await body(req); let ch = false
      if (st.water && Number.isInteger(b.drink) && Math.abs(b.drink) === 1) { st.water.n = Math.max(0, Math.min(40, st.water.n + b.drink)); if (b.drink > 0) st.water.last = Date.now(); st.seq++; ch = true }
      for (const x of Array.isArray(b.items) ? b.items.slice(0, 20) : []) if (/^[\w-]{4,40}$/.test(x?.id) && ['note', 'idea', 'remind'].includes(x.kind) && typeof x.t === 'string' && x.t.trim() && !st.inbox.some((y) => y.id === x.id)) { st.inbox.push({ id: x.id, kind: x.kind, t: x.t.trim().slice(0, 1000), ...(x.kind === 'remind' && Number.isFinite(x.at) ? { at: x.at } : {}) }); st.inbox = st.inbox.slice(-200); if (x.kind === 'remind' && Number.isFinite(x.at)) remAdd({ id: x.id, at: x.at, t: x.t.trim().slice(0, 300) }); ch = true }
      if (ch) save(); return out(res, 200, { water: st.water, work: !!st.work })
    }
    if (p === '/p/push') { // notifications while the app is closed: the phone hands over where to reach it, or takes that back
      const b = await body(req); if (!st.vapid) { st.vapid = vapidNew(); save() }
      if (b.off) { delete me.push; save() }
      else if (b.sub) { const u = b.sub, k = u.keys || {}; if (typeof u.endpoint !== 'string' || u.endpoint.length > 600 || !pushOk(u.endpoint) || !/^[\w-]{80,100}$/.test(k.p256dh || '') || !/^[\w-]{16,30}$/.test(k.auth || '')) return out(res, 400, { error: 'That is not a notification address this computer writes to.' }); me.push = { endpoint: u.endpoint, p256dh: k.p256dh, auth: k.auth }; save() }
      if (b.test) return out(res, 200, { key: st.vapid.pub, on: !!me.push, sent: me.push ? await pushSend(me.push, st.vapid, { title: 'Cortex', body: 'Notifications work. This is how they will look.', tag: 'test', tab: 'home' }) : 'off' })
      return out(res, 200, { key: st.vapid.pub, on: !!me.push })
    }
    if (p === '/p/health') { // how the app runs on this phone: speed of the animation, errors, screen. Kept in memory only, for the last hour of use
      const b = await body(req, 6000), num = (v, a, z) => (Number.isFinite(+v) ? Math.max(a, Math.min(z, Math.round(+v * 10) / 10)) : null), l = health.get(me) || []
      l.push({ at: Date.now(), fps: num(b.fps, 0, 240), low: num(b.low, 0, 240), slow: num(b.slow, 0, 100000), errs: (Array.isArray(b.errs) ? b.errs : []).slice(0, 5).map((x) => String(x).slice(0, 220)), w: num(b.w, 0, 9999), h: num(b.h, 0, 9999), dpr: num(b.dpr, 0, 9), ua: String(b.ua || '').slice(0, 160), app: b.app === true, lite: b.lite === true, view: String(b.view || '').slice(0, 16), voice: num(b.voice, 0, 600000) })
      health.set(me, l.slice(-60)); return out(res, 200, { ok: true })
    }
    if (p === '/p/talk') { // one conversation for the phone and the computer: what was asked and the answer in a line, never a chat with someone else
      const b = await body(req, 4000); if (b.add) phoneSaid(b.add, 'phone'); return out(res, 200, { ok: true, talk: (st.talk || []).slice(-60) })
    }
    if (p === '/p/voice') { // something said on the phone: this computer turns it into text, nothing else hears it
      if (!st.work) return out(res, 403, { error: 'Work from the phone is switched off on your computer.' })
      const mime = String(req.headers['content-type'] || ''); if (!/^audio\/(webm|ogg|mp4|wav)\b/.test(mime)) return out(res, 400, { error: 'That is not a recording.' })
      const buf = await raw(req, 900000); return out(res, 200, buf.length < 800 ? { error: 'I did not hear anything.' } : await voiceIn(buf, mime.slice(0, 60), req.headers['x-part'] === '1'))
    }
    if (p.startsWith('/p/work/')) {
      if (!st.work) return out(res, 403, { error: 'Work from the phone is switched off on your computer.' })
      const r = await work(p.slice(8), await body(req, 30000), { inbox: (kind, t) => { st.inbox.push({ id: 'w' + randomBytes(6).toString('hex'), kind, t: String(t).trim().slice(0, 1000) }); st.inbox = st.inbox.slice(-200); save() } }); return r ? out(res, 200, r) : out(res, 404, {})
    }
    out(res, 404, {})
  } catch (e) {
    // Refused before all of it was read (too long, or not what was expected): the rest of what the phone is still sending must not be taken for its next request,
    // so this connection ends here and the phone opens a new one
    const long = e?.message === 'too long'; if (!res.headersSent) { res.setHeader('connection', 'close'); out(res, 400, { error: long ? 'That is too long to send.' : 'bad request' }) }
    if (!req.complete) res.once('finish', () => req.destroy())
  }
}
// ---- voice. The recording waits here, in memory only, until Cortex on this computer takes it; it is never written to disk.
const raw = async (req, max) => { const a = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Error('too long'); a.push(c) } return Buffer.concat(a) }
let ears = [], parked = null; const heard = new Map()
// part: what was said so far, sent while you are still talking, so the words appear as you speak. It never waits and never holds up the real one
const voiceIn = (buf, mime, part = false) => new Promise((done) => {
  if (part && (heard.size || parked)) return done({ skip: true })
  const id = randomBytes(8).toString('hex'), v = { id, buf, mime }, end = (o) => { clearTimeout(t); clearTimeout(t2); heard.delete(id); if (parked === v) parked = null; done(o) }
  const t = setTimeout(() => end({ error: 'Your computer took too long to turn that into text.' }), Number(process.env.CORTEX_VOICE_MAX) || 45000); let t2 = 0
  heard.set(id, end); const e = ears.shift(); if (e) return e(v)
  if (part) return end({ skip: true })
  if (parked) heard.get(parked.id)?.({ error: 'Another recording came in.' }); parked = v
  t2 = setTimeout(() => { if (parked === v) end({ error: 'Cortex is not open on your computer, so nothing could listen.' }) }, Number(process.env.CORTEX_VOICE_PARK) || 8000)
})
/** Cortex on the computer waits here for the next recording. Gives null when nothing was said in `ms`, or when the waiting side went away. */
export const phoneVoiceTake = (ms = 25000, signal) => new Promise((r) => {
  if (parked) { const v = parked; parked = null; return r(v) }
  const f = (v) => { clearTimeout(t); r(v) }, drop = () => { ears = ears.filter((x) => x !== f); clearTimeout(t); r(null) }, t = setTimeout(drop, ms); ears.push(f); signal?.addEventListener('abort', drop)
})
export const phoneHeard = (h) => { const text = typeof h?.text === 'string' ? h.text.trim().slice(0, 600) : ''; heard.get(String(h?.id))?.(text ? { text } : { error: String(h?.error || 'I did not hear anything.').slice(0, 200) }); return phoneState() }

let away = ''
/** The secure address for use away from home, when Tailscale serves this page. Asked for at most once a minute. */
let awayAt = 0, ts = 'none' // none: Tailscale is not on this computer. off: it is, and it does not serve the phone page yet. on: it does
async function findAway() {
  if (Date.now() - awayAt < 15000) return; awayAt = Date.now()
  try { const { execFile } = await import('node:child_process'); const o = await new Promise((r) => execFile('tailscale', ['serve', 'status', '--json'], { timeout: 4000 }, (e, out) => { ts = e?.code === 'ENOENT' ? 'none' : 'off'; r(e ? '' : out) })); const web = Object.entries(JSON.parse(o || '{}').Web || {}).find(([, v]) => JSON.stringify(v).includes(':' + PORT)); away = web ? 'https://' + web[0].replace(/:443$/, '') : ''; if (away) ts = 'on' } catch { away = '' }
}
export const phoneState = () => { void findAway(); prune(); return ({ push: st.phones.filter((p) => p.push).length, on: !!srv, error: err, port: PORT, away, ts, work: !!st.work, desk: !!st.desk, talk: (st.talk || []).slice(-40), code: pair && Date.now() < pair.until && pair.tries < 5 ? pair.code : null, until: pair?.until, phones: st.phones.map((p) => ({ id: idOf(p), name: p.name, at: p.at, seen: p.seen || p.at })), water: st.water, seq: st.seq, inbox: st.inbox }) }
export async function phoneOn(on) {
  if (!on) { st.on = false; pair = null; save(); await new Promise((r) => { if (!srv) return r(); srv.close(r); srv.closeAllConnections?.(); srv = null }); return phoneState() }
  err = ''; if (!srv) await new Promise((r) => { const s = http.createServer((q, a) => void handle(q, a)); s.on('error', (e) => { err = e.code === 'EADDRINUSE' ? 'The port is busy.' : e.message; srv = null; r() }); s.listen(PORT, '127.0.0.1', () => { srv = s; r() }) })
  st.on = !!srv; save(); return phoneState()
}
const remAdd = (r) => { if (!st.rem.some((x) => x.id === r.id)) st.rem = [...st.rem, r].slice(-200) }
/** Sends a notification to every phone that asked for them. `work`: only while "Work from the phone" is on. Never throws. */
export async function phoneNotify(note, { work: w = false } = {}) {
  if (!st.on || (w && !st.work) || !st.vapid) return 0; let n = 0, ch = false
  const msg = { title: String(note.title || 'Cortex').slice(0, 80), body: String(note.body || '').slice(0, 300), tag: String(note.tag || '').slice(0, 60), tab: note.tab || 'brain', ...(Array.isArray(note.acts) && note.acts.length ? { acts: note.acts.slice(0, 2).map((x) => ({ a: String(x.a).slice(0, 16), t: String(x.t).slice(0, 24), p: String(x.p).slice(0, 40), b: x.b })) } : {}) }
  for (const p of st.phones) { if (!p.push) continue; const r = await pushSend(p.push, st.vapid, msg); if (r === 'ok') n++; else if (r === 'gone') { delete p.push; ch = true } }
  if (ch) save(); return n
}
/** The computer's reminders, so they ring on the phone too. The list from the computer is the truth; one written on the phone stays until the computer has taken it. */
export const phoneRem = (list) => { const wait = new Set(st.inbox.filter((x) => x.kind === 'remind').map((x) => x.id)), now = Date.now(); st.rem = [...list.filter((r) => /^[\w-]{3,40}$/.test(r?.id) && Number.isFinite(r.at) && r.at > now && typeof r.t === 'string').slice(0, 150).map((r) => ({ id: r.id, at: r.at, t: r.t.slice(0, 300) })), ...st.rem.filter((r) => wait.has(r.id) && !list.some((x) => x.id === r.id))]; save(); return phoneState() }
let ticking = false
const tick = async () => {
  prune(); if (ticking || !st.on || !st.phones.some((p) => p.push)) return; ticking = true
  try {
    const now = Date.now(), due = st.rem.filter((r) => r.at <= now)
    if (due.length) { st.rem = st.rem.filter((r) => r.at > now); save(); for (const r of due) if (now - r.at < 3600000) await phoneNotify({ title: 'Reminder', body: r.t, tag: r.id, tab: 'home' }) }
    if (st.work) await workWatch((n) => alertOk({ type: /^job-/.test(n.tag) ? 'phone.job' : /^ses-/.test(n.tag) ? 'phone.session' : n.tag === 'desk' ? 'phone.screen' : /^review/.test(n.tag) ? 'phone.review' : '' }) ? phoneNotify(n, { work: true }) : 0)
  } catch { /* the next round tries again */ } ticking = false
}
setInterval(() => void tick(), Number(process.env.CORTEX_PHONE_TICK) || 5000).unref()
/** The second switch: may a paired phone see and steer the jobs? */
const health = new Map()
/** For checking how the app runs on the real phone. */
export const phoneHealth = () => ({ ok: true, phones: st.phones.map((p) => ({ name: p.name, seen: p.seen || p.at, reports: health.get(p) || [] })) })
export const phoneSaid = (x, by) => { const you = String(x?.you || '').trim().slice(0, 300), say = String(x?.say || '').trim().slice(0, 600); if (you && !(st.talk || []).slice(-30).some((t) => t.by === by && t.you === you && t.say === say)) { st.talk = [...(st.talk || []), { at: Date.now(), by, you, say }].slice(-80); save() } return phoneState() }
export const phoneWork = (on) => { st.work = !!on; save(); return phoneState() }
/** The third switch: may a paired phone start and steer a task on this computer's screen? Only with Work on. */
export const phoneDesk = (on) => { st.desk = !!on; save(); return phoneState() }
export const phoneDeskOn = () => !!st.work && !!st.desk
export const phoneCode = () => { pair = { code: String(randomInt(0, 1e6)).padStart(6, '0'), until: Date.now() + 600000, tries: 0 }; return phoneState() }
/** One phone by its id, or every phone (true). An id nobody has removes nothing. */
export const phoneForget = (id) => { st.phones = id === true ? [] : st.phones.filter((p) => idOf(p) !== id); save(); return phoneState() }
export const phoneWater = (w) => { if (w && Number.isInteger(w.n) && /^\d{4}-\d\d-\d\d$/.test(w.date)) { st.water = { n: w.n, date: w.date, goal: Number(w.goal) || 8, last: Number(w.last) || 0 }; st.seq++; save() } return phoneState() }
export const phoneTook = (ids) => { st.inbox = st.inbox.filter((x) => !ids.includes(x.id)); save(); return phoneState() }
if (st.on) void phoneOn(true)

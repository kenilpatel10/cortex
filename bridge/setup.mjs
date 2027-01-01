// Setup: who you are, what Cortex is connected to, which parts are on, and which project folders it knows.
// Anyone can make Cortex their own here, without editing a file:
//   ~/.cortex/settings.json   what is not secret: your name and company, addresses, switches, project folders
//   ~/.cortex/tfs.json (Azure DevOps token), hub.json, cadence.json, keka.json   the sign-in of each service, written here, read by the part that uses it
// A token or cookie typed in Setup is written to its file and never sent back: the page is only told that one is set.
// An environment variable still wins over what is chosen here, so the tests and special setups are untouched.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { allowHow } from './mac-allow.cjs'
import { connDefs } from './connections/index.mjs' // one file per service in connections/: each brings its own entry for the list below

const DIR = process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), F = (n) => path.join(DIR, n)
const read = (n, d) => { try { const j = JSON.parse(readFileSync(F(n), 'utf8')); return j && typeof j === 'object' ? j : d } catch { return d } }
const write = (n, v) => { mkdirSync(DIR, { recursive: true, mode: 0o700 }); writeFileSync(F(n), JSON.stringify(v, null, 1), { mode: 0o600 }) }
const SECRET_FILES = [...new Set(['tfs.json', 'hub.json', 'cadence.json', ...connDefs().map((d) => d.id + '.json')])]
// someone who already uses Cortex is not asked to set it up again
const fresh = !existsSync(F('settings.json')) && !SECRET_FILES.some((f) => existsSync(F(f)))
let S = { profile: { name: '', org: '' }, on: {}, urls: {}, repos: [], done: !fresh, ...read('settings.json', {}) }
S.profile = { name: '', org: '', ...(S.profile || {}) }; S.on = S.on || {}; S.urls = S.urls || {}; S.repos = Array.isArray(S.repos) ? S.repos.filter((p) => typeof p === 'string') : []
S.roots = Array.isArray(S.roots) ? S.roots.filter((p) => typeof p === 'string' && p) : []; S.work = typeof S.work === 'string' ? S.work : ''
// where project folders are looked for by name, and where the folder of each branch is made. Setup shows both; an environment variable set outside still wins
const ENV_ROOTS = process.env.CORTEX_ROOTS || '', ENV_WORK = process.env.CORTEX_WORK || ''
// with nothing chosen: the usual places people keep code, those that exist
const DEF_ROOTS = ['demo', 'Develop', 'projects', 'code', 'dev', 'src', 'repos', 'workspace', 'work', 'git'].map((n) => path.join(os.homedir(), n)).filter((p) => { try { return statSync(p).isDirectory() } catch { return false } }), DEF_WORK = path.join(os.homedir(), 'cortex-work')
const keep = () => write('settings.json', S)

// what was chosen in Setup becomes the default before the bridge reads its addresses
const ENV_TFS = process.env.TFS_BASE || ''; if (S.urls.tfs) S.urls.tfs = azAddress(S.urls.tfs) // an address saved by an older Cortex still had the page it was copied from at its end
{ const u = S.urls, set = (k, v) => { if (v && !process.env[k]) process.env[k] = v }
  set('CORTEX_ROOTS', (S.roots.length ? S.roots : DEF_ROOTS).join(':')); set('CORTEX_WORK', S.work)
  set('AOS_URL', u.aos); set('AOS_DIR', u.aosDir); set('CADENCE_URL', u.cadence); set('TFS_BASE', u.tfs)
  if (S.repos.length) process.env.LEAD_REPOS = [process.env.LEAD_REPOS, ...S.repos].filter(Boolean).join(':') }

export const settings = () => S
export const isOn = (id) => S.on[id] !== false && (id !== 'tfs' || S.on.azure !== false) // tickets and pull requests are one connection now: its switch turns both off
export const profile = () => S.profile

/** Every connection: what it is for and what it needs. `at`: where a value is kept ("settings" or the file of that service). */
const CONNS = [
  { id: 'azure', name: 'Azure DevOps', what: 'Pull requests, reviews and builds, and your tickets (work items). The same for TFS on your own server', sw: true, fields: [
    { k: 'tfs', at: 'settings', label: 'Address of your project', ph: 'https://dev.azure.com/company/Project', url: true, fix: (v) => azAddress(v), help: 'Paste any link from Azure DevOps or TFS: the project page, a pull request or a ticket. Cortex keeps the part it needs' },
    { k: 'token', at: 'tfs.json', secret: true, label: 'Personal access token', help: 'Press “Open the token page”, New Token, and tick Code (read & write), Work Items (read & write) and Build (read). Choose the longest expiry you are allowed: when it ends, Cortex tells you here' },
    { k: 'insecure', at: 'tfs.json', check: true, label: 'Trust this server’s own certificate', help: 'Only for a server of your company whose certificate this computer does not know. With it on, the server is not checked, so use it on the company network only' },
    { k: 'use', at: 'hub.json', check: true, label: 'Use a Lead Review Hub instead', help: 'Off: Cortex reads pull requests straight from Azure DevOps and reviews them itself with Claude on this computer; nothing else is needed. On: both come from the hub below' },
    { k: 'url', at: 'hub.json', label: 'Review hub address (only with the switch above)', ph: 'http://server:4400', url: true, help: 'Only when your team runs Lead Review Hub and you switched it on above' },
    { k: 'email', at: 'hub.json', label: 'Your work email, for the review hub (optional)', ph: 'you@company.com', help: 'Picks your account on the sign-in page of a shared hub' }],
    open: () => { const u = azTokens(S.urls.tfs || ''); return u ? { label: 'Open the token page', url: u } : { label: 'Open the token page', hint: 'Enter the address above first.' } } },
  { id: 'cadence', name: 'Cadence', what: 'Your day plan and time log, and the team’s days', sw: true, fields: [
    { k: 'url', at: 'cadence.json', label: 'Cadence address', ph: 'http://server', url: true },
    { k: 'cookie', at: 'cadence.json', secret: true, label: 'Session cookie', help: 'Easiest: press “Connect in Chrome” above after signing in. Or copy the value of the Cookie header of any request to Cadence.' }],
    open: () => { const u = read('cadence.json', {}).url; return u ? { label: 'Open Cadence to sign in', url: u } : { label: 'Open Cadence to sign in', hint: 'Enter the Cadence address above first.' } },
    capture: { field: 'cookie', at: 'cadence.json' } }, // the Chrome helper can grab the session cookie after you sign in, so nothing is copied by hand
  { id: 'aos', name: 'Agent OS', what: 'The board of tasks agents work on, and adding or starting a ticket there', sw: true, fields: [
    { k: 'aos', at: 'settings', label: 'Agent OS address', ph: 'http://server:3030', url: true, restart: true },
    { k: 'aosDir', at: 'settings', label: 'Folder of the Agent OS app', ph: '/home/you/agentic-os/app', dir: true, restart: true, help: 'Only when Agent OS runs on this computer' }],
    open: () => { const u = S.urls.aos; return u ? { label: 'Open Agent OS', url: u } : null } },
  ...connDefs(), // GitHub, Keka and any file you add
  { id: 'teams', name: 'Microsoft Teams', what: 'Sending a message and reading replies, through your own signed-in Teams in Chrome', note: 'Connected by the Cortex helper in Chrome: install the helper, then open Teams in Chrome and sign in. Nothing is typed here.', open: () => ({ label: 'Open Teams in Chrome', url: 'https://teams.microsoft.com' }), fields: [] },
  { id: 'deskdive', name: 'Screen control (DeskDive)', what: 'Cortex clicks and types on your screen when you ask it to', note: process.platform === 'darwin' ? `Needs the DeskDive program beside Cortex. In System Settings, Privacy & Security, switch Cortex on under Screen & System Audio Recording, and ${allowHow()}.` : 'Needs the DeskDive program beside Cortex and the “Ubuntu on Xorg” login.', fields: [] },
  { id: 'phone', name: 'Phone', what: 'Cortex on your phone: what needs you, your day, and work you start from there', note: 'Its steps are under Settings, Phone.', fields: [] },
]
/** Any link from Azure DevOps or TFS, cut down to the address of the project: what comes before the first part that starts with "_". */
export function azAddress(v) {
  try {
    const u = new URL(v), seg = u.pathname.split('/').filter(Boolean), i = seg.findIndex((x) => x.startsWith('_')); let keep = i < 0 ? seg : seg.slice(0, i)
    if (u.hostname === 'dev.azure.com') keep = keep.slice(0, 2); else if (/\.visualstudio\.com$/.test(u.hostname)) keep = keep.slice(0, keep[0] === 'DefaultCollection' ? 2 : 1)
    return u.origin + (keep.length ? '/' + keep.join('/') : '')
  } catch { return String(v || '') }
}
/** Where a token is made: at the organisation (or collection), one step above the project. */
function azTokens(b) {
  try {
    const u = new URL(b), seg = u.pathname.split('/').filter(Boolean)
    const keep = u.hostname === 'dev.azure.com' ? seg.slice(0, 1) : /\.visualstudio\.com$/.test(u.hostname) ? [] : seg.length > (seg[0] === 'tfs' ? 2 : 1) ? seg.slice(0, -1) : seg
    return u.origin + (keep.length ? '/' + keep.join('/') : '') + '/_usersSettings/tokens'
  } catch { return '' }
}
const clean = (v, n = 4000) => String(v ?? '').replace(/[\r\n\t]/g, '').trim().slice(0, n)
const isUrl = (v) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' } catch { return false } }
const isDir = (p) => { try { return path.isAbsolute(p) && statSync(p).isDirectory() } catch { return false } }
const val = (f) => (f.at === 'settings' ? S.urls[f.k] : read(f.at, {})[f.k]) || ''

/** What the page shows. A secret is never in here, only whether one is set. */
export async function setupState(deps, check = false) {
  const conns = await Promise.all(CONNS.map(async (c) => {
    const fields = c.fields.map((f) => ({ k: f.k, label: f.label, ph: f.ph || '', help: f.help || '', secret: !!f.secret, check: !!f.check, ...(f.secret ? { has: !!val(f) } : { value: f.check ? (val(f) ? 'on' : '') : String(val(f)) }) }))
    const on = isOn(c.id), st = check && on && deps.check[c.id] ? await Promise.race([deps.check[c.id]().catch((e) => ({ ok: false, text: String(e.message || e).slice(0, 160) })), new Promise((r) => setTimeout(() => r({ ok: false, text: 'It did not answer within 15 seconds.' }), 15000))]) : null
    const open = typeof c.open === 'function' ? c.open(read(c.id + '.json', {})) : (c.open ?? null)
    return { id: c.id, name: c.name, icon: c.icon || '', what: c.what, note: c.note || '', sw: !!c.sw, on, fields, open: open && (open.url || open.hint) ? { label: String(open.label || 'Open in browser'), ...(open.url ? { url: String(open.url) } : {}), ...(open.hint ? { hint: String(open.hint) } : {}) } : null, capture: !!c.capture, ...(st ? { ok: !!st.ok, idle: !!st.idle && !st.ok, text: String(st.text || '').slice(0, 220) } : {}) }
  }))
  let names = ''; try { names = readFileSync(path.join(DIR, 'drive', 'words.txt'), 'utf8').trim() } catch { /* no list yet */ }
  return { ok: true, fresh, done: !!S.done, profile: S.profile, ai: { review: S.ai?.review || 'opus', quick: S.ai?.quick || 'sonnet', names }, conns, repos: S.repos.map((p) => ({ path: p, ok: isDir(p) })), areas: Array.isArray(S.areas) ? S.areas : [], notes: String(S.notes || ''), folders: { roots: (ENV_ROOTS ? ENV_ROOTS.split(':').filter(Boolean) : S.roots.length ? S.roots : DEF_ROOTS).map((p) => ({ path: p, ok: isDir(p) })), work: ENV_WORK || S.work || DEF_WORK, own: S.roots.length > 0, fixed: !!(ENV_ROOTS || ENV_WORK) }, tools: check ? await deps.tools() : undefined, dir: DIR }
}
/** One change from the page. Returns { ok, why?, restart? }: restart when the bridge reads that value only at its start. */
export function setupSave(j) {
  let restart = false
  if (j.profile) S.profile = { name: clean(j.profile.name, 60), org: clean(j.profile.org, 60) }
  // who does the reviews, and the names voice should get right (kept one per line in drive/words.txt, where the listening part reads them)
  if (j.ai && typeof j.ai === 'object') { const m = (v, d) => ['opus', 'sonnet', 'haiku'].includes(v) ? v : d; S.ai = { review: m(j.ai.review, 'opus'), quick: m(j.ai.quick, 'sonnet') }; if (typeof j.ai.names === 'string') { try { mkdirSync(path.join(DIR, 'drive'), { recursive: true }); writeFileSync(path.join(DIR, 'drive', 'words.txt'), [...new Set(j.ai.names.split('\n').map((x) => clean(x, 40)).filter(Boolean))].slice(0, 200).join('\n') + '\n') } catch { return { ok: false, why: 'The list of names could not be saved.' } } } }
  if (j.notes !== undefined) S.notes = clean(j.notes, 600) // what the planner should know about your projects, in your words
  if (j.done !== undefined) S.done = j.done === true
  if (Array.isArray(j.repos)) { const l = [...new Set(j.repos.map((p) => clean(p, 400).replace(/\/+$/, '')))].filter(Boolean).slice(0, 40), bad = l.find((p) => !isDir(p)); if (bad) return { ok: false, why: `“${bad}” is not a folder on this computer. Give the full path, for example /home/you/projects/app.` }; S.repos = l; restart = true }
  if (Array.isArray(j.roots)) { const l = [...new Set(j.roots.map((p) => clean(p, 400).replace(/\/+$/, '')))].filter(Boolean).slice(0, 12), bad = l.find((p) => !isDir(p)); if (bad) return { ok: false, why: `“${bad}” is not a folder on this computer. Give the full path, for example /home/you/projects.` }; S.roots = l; restart = true }
  if (j.work !== undefined) { const w = clean(j.work, 400).replace(/\/+$/, ''); if (w && !(path.isAbsolute(w) && isDir(path.dirname(w)))) return { ok: false, why: 'Give the full path of a folder, for example /home/you/cortex-work. The folder above it must exist.' }; S.work = w; restart = true }
  if (Array.isArray(j.areas)) S.areas = j.areas.map((a) => ({ who: clean(a?.who, 40), area: clean(a?.area, 60), words: clean(a?.words, 400) })).filter((a) => a.who && a.words).slice(0, 80) // who owns which part of the product, for the suggestions on new tickets
  if (j.id) {
    const c = CONNS.find((x) => x.id === j.id); if (!c) return { ok: false, why: 'That connection is not known.' }
    if (j.on !== undefined) { if (!c.sw) return { ok: false, why: `${c.name} has no switch here.` }; S.on[c.id] = j.on === true; if (c.id === 'azure' && j.on === true) delete S.on.tfs }
    if (j.values && typeof j.values === 'object') {
      const files = {}
      for (const f of c.fields) {
        if (!(f.k in j.values)) continue; let v = clean(j.values[f.k])
        if (f.check) { const o = files[f.at] ||= read(f.at, {}); if (v === 'on') o[f.k] = true; else delete o[f.k]; continue }
        if (f.secret && !v) continue // an empty secret box means: keep the one that is set
        if (v && f.url && !isUrl(v)) return { ok: false, why: `${f.label}: that is not a web address. It starts with http:// or https://.` }
        if (v && f.dir && !isDir(v)) return { ok: false, why: `${f.label}: that folder is not on this computer.` }
        if (v && f.fix) v = f.fix(v)
        if (f.at === 'settings') { if (v) S.urls[f.k] = v.replace(/\/+$/, ''); else delete S.urls[f.k]; if (f.restart) restart = true }
        else { const o = files[f.at] ||= read(f.at, {}); if (v) o[f.k] = f.url ? v.replace(/\/+$/, '') : v; else delete o[f.k] }
      }
      for (const [n, o] of Object.entries(files)) write(n, o)
    }
    if (j.forget === true) { for (const f of c.fields) if (f.at === 'settings') { delete S.urls[f.k]; if (f.restart) restart = true } ; for (const n of new Set(c.fields.filter((f) => f.at !== 'settings').map((f) => f.at))) { const o = read(n, {}); for (const f of c.fields) if (f.at === n) delete o[f.k]; write(n, o) } }
  }
  if (!ENV_TFS) { if (S.urls.tfs) process.env.TFS_BASE = S.urls.tfs; else delete process.env.TFS_BASE } // the address is used from the next read on, with no restart
  keep(); return { ok: true, restart }
}

// ---- Connect in Chrome: the Chrome helper reads a service's own session cookie after you sign in, so nothing is copied by hand.
// Only one connection at a time, only after Setup arms it (because you pressed the button), only the cookie of that one host, and the helper posts it back to this computer alone.
// The cookie is written, then the connection's own check must pass before it counts as connected, so a cookie read before you finish signing in is simply tried again.
let armed = null, lastCap = {}, lastCookie = '' // armed: { id, url, host, token, field, at, born }; lastCap[id]: { at, ok, error }
const randId = () => randomBytes(16).toString('hex')
const connById = (id) => CONNS.find((c) => c.id === id)
/** Setup asks to connect a service in the browser. Returns the sign-in address to open, or why it cannot. */
export function connectStart(id) {
  const c = connById(id); if (!c || !c.capture) return { ok: false, why: 'That connection cannot be connected from the browser.' }
  const o = typeof c.open === 'function' ? c.open(read(c.id + '.json', {})) : c.open, url = o && o.url
  if (!url) return { ok: false, why: (o && o.hint) || 'Add its address in Settings first.' }
  let host; try { host = new URL(url).host } catch { return { ok: false, why: 'Its address is not a web address.' } }
  armed = { id, url, host, token: randId(), field: c.capture.field, at: c.capture.at, born: Date.now() }; lastCookie = ''; delete lastCap[id]
  return { ok: true, url, host }
}
/** The helper asks what to capture. Only a live arm (three minutes), only the one host. */
export function connectPending() { if (armed && Date.now() - armed.born < 180000) return { url: armed.url, token: armed.token }; if (armed) armed = null; return {} }
/** The helper brings back the cookie it read for that host. A new cookie is written and handed to the caller to verify; the same cookie again is ignored. */
export function connectCookie(b) {
  if (!armed || !b || b.token !== armed.token) return { ok: false }
  if (b.error) { const id = armed.id; armed = null; lastCap[id] = { at: Date.now(), ok: false, error: String(b.error).slice(0, 140) }; return { ok: true } }
  if (!b.cookie || b.cookie === lastCookie) return { ok: true } // nothing new to try yet
  lastCookie = String(b.cookie).slice(0, 8000)
  const o = read(armed.at, {}); o[armed.field] = lastCookie; write(armed.at, o)
  return { ok: true, verify: armed.id }
}
/** The caller ran the connection's check on the cookie just written: keep waiting, or finish. */
export function connectConfirm(id, ok) { if (armed && armed.id === id) { if (ok) { armed = null; lastCap[id] = { at: Date.now(), ok: true } } } } // not ok: leave it armed, you may still be signing in
/** Setup polls this while it waits for the sign-in. */
export function connectStatus(id) { return { armed: !!(armed && armed.id === id), done: !!(lastCap[id] && lastCap[id].ok), error: lastCap[id] && !lastCap[id].ok ? lastCap[id].error : '' } }

// Setup: who you are, what Cortex is connected to, which parts are on, and which project folders it knows.
// Anyone can make Cortex their own here, without editing a file:
//   ~/.cortex/settings.json   what is not secret: your name and company, addresses, switches, project folders
//   ~/.cortex/tfs.json, hub.json, cadence.json, keka.json   the sign-in of each service, written here, read by the part that uses it
// A token or cookie typed in Setup is written to its file and never sent back: the page is only told that one is set.
// An environment variable still wins over what is chosen here, so the tests and special setups are untouched.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const DIR = process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), F = (n) => path.join(DIR, n)
const read = (n, d) => { try { const j = JSON.parse(readFileSync(F(n), 'utf8')); return j && typeof j === 'object' ? j : d } catch { return d } }
const write = (n, v) => { mkdirSync(DIR, { recursive: true, mode: 0o700 }); writeFileSync(F(n), JSON.stringify(v, null, 1), { mode: 0o600 }) }
const SECRET_FILES = ['tfs.json', 'hub.json', 'cadence.json', 'keka.json']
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
{ const u = S.urls, set = (k, v) => { if (v && !process.env[k]) process.env[k] = v }
  set('CORTEX_ROOTS', (S.roots.length ? S.roots : DEF_ROOTS).join(':')); set('CORTEX_WORK', S.work)
  set('AOS_URL', u.aos); set('AOS_DIR', u.aosDir); set('CADENCE_URL', u.cadence); set('TFS_BASE', u.tfs)
  if (S.repos.length) process.env.LEAD_REPOS = [process.env.LEAD_REPOS, ...S.repos].filter(Boolean).join(':') }

export const settings = () => S
export const isOn = (id) => S.on[id] !== false
export const profile = () => S.profile

/** Every connection: what it is for and what it needs. `at`: where a value is kept ("settings" or the file of that service). */
const CONNS = [
  { id: 'azure', name: 'Pull requests and reviews', what: 'Open pull requests, who reviews what, builds and merges. Read from Azure DevOps through Lead Review Hub', sw: true, fields: [
    { k: 'url', at: 'hub.json', label: 'Lead Review Hub address', ph: 'http://server:4400', url: true, help: 'Leave empty when the hub runs on this computer' },
    { k: 'email', at: 'hub.json', label: 'Your work email', ph: 'you@company.com', help: 'Picks your account on the company sign-in page of a shared hub' }] },
  { id: 'tfs', name: 'TFS work items', what: 'Tickets assigned to you, lists by fix version, and creating bugs, tasks and stories', sw: true, fields: [
    { k: 'tfs', at: 'settings', label: 'Server address', ph: 'https://tfs.company.com/tfs/Collection', url: true, restart: true, help: 'The address of your collection. Leave empty to take it from Agent OS' },
    { k: 'token', at: 'tfs.json', secret: true, label: 'Personal access token', help: 'In TFS: your picture, Security, Personal access tokens. Give it Work Items (read and write)' }] },
  { id: 'cadence', name: 'Cadence', what: 'Your day plan and time log, and the team’s days', sw: true, fields: [
    { k: 'url', at: 'cadence.json', label: 'Cadence address', ph: 'http://server', url: true },
    { k: 'cookie', at: 'cadence.json', secret: true, label: 'Session cookie', help: 'Sign in to Cadence in your browser, then copy the value of the Cookie header of any request to it' }] },
  { id: 'aos', name: 'Agent OS', what: 'The board of tasks agents work on, and adding or starting a ticket there', sw: true, fields: [
    { k: 'aos', at: 'settings', label: 'Agent OS address', ph: 'http://server:3030', url: true, restart: true },
    { k: 'aosDir', at: 'settings', label: 'Folder of the Agent OS app', ph: '/home/you/agentic-os/app', dir: true, restart: true, help: 'Only when Agent OS runs on this computer' }] },
  { id: 'keka', name: 'Keka (leave)', what: 'Who is on leave, read only', sw: true, fields: [
    { k: 'subdomain', at: 'keka.json', label: 'Keka subdomain', ph: 'company' }, { k: 'clientId', at: 'keka.json', label: 'Client ID' },
    { k: 'clientSecret', at: 'keka.json', secret: true, label: 'Client secret' }, { k: 'apiKey', at: 'keka.json', secret: true, label: 'API key' }] },
  { id: 'teams', name: 'Microsoft Teams', what: 'Sending a message and reading replies, through your own signed-in Teams in Chrome', note: 'Connected by the Cortex helper in Chrome: install the helper, then open Teams in Chrome and sign in. Nothing is typed here.', fields: [] },
  { id: 'deskdive', name: 'Screen control (DeskDive)', what: 'Cortex clicks and types on your screen when you ask it to', note: 'Needs the DeskDive program beside Cortex and the “Ubuntu on Xorg” login.', fields: [] },
  { id: 'phone', name: 'Phone', what: 'The Cortex app on your Android phone', note: 'Turn it on and pair a phone under Preferences, Phone.', fields: [] },
]
const clean = (v, n = 4000) => String(v ?? '').replace(/[\r\n\t]/g, '').trim().slice(0, n)
const isUrl = (v) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' } catch { return false } }
const isDir = (p) => { try { return path.isAbsolute(p) && statSync(p).isDirectory() } catch { return false } }
const val = (f) => (f.at === 'settings' ? S.urls[f.k] : read(f.at, {})[f.k]) || ''

/** What the page shows. A secret is never in here, only whether one is set. */
export async function setupState(deps, check = false) {
  const conns = await Promise.all(CONNS.map(async (c) => {
    const fields = c.fields.map((f) => ({ k: f.k, label: f.label, ph: f.ph || '', help: f.help || '', secret: !!f.secret, ...(f.secret ? { has: !!val(f) } : { value: String(val(f)) }) }))
    const on = isOn(c.id), st = check && on && deps.check[c.id] ? await Promise.race([deps.check[c.id]().catch((e) => ({ ok: false, text: String(e.message || e).slice(0, 160) })), new Promise((r) => setTimeout(() => r({ ok: false, text: 'It did not answer within 15 seconds.' }), 15000))]) : null
    return { id: c.id, name: c.name, what: c.what, note: c.note || '', sw: !!c.sw, on, fields, ...(st ? { ok: !!st.ok, idle: !!st.idle && !st.ok, text: String(st.text || '').slice(0, 220) } : {}) }
  }))
  return { ok: true, fresh, done: !!S.done, profile: S.profile, conns, repos: S.repos.map((p) => ({ path: p, ok: isDir(p) })), areas: Array.isArray(S.areas) ? S.areas : [], notes: String(S.notes || ''), folders: { roots: (ENV_ROOTS ? ENV_ROOTS.split(':').filter(Boolean) : S.roots.length ? S.roots : DEF_ROOTS).map((p) => ({ path: p, ok: isDir(p) })), work: ENV_WORK || S.work || DEF_WORK, own: S.roots.length > 0, fixed: !!(ENV_ROOTS || ENV_WORK) }, tools: check ? await deps.tools() : undefined, dir: DIR }
}
/** One change from the page. Returns { ok, why?, restart? }: restart when the bridge reads that value only at its start. */
export function setupSave(j) {
  let restart = false
  if (j.profile) S.profile = { name: clean(j.profile.name, 60), org: clean(j.profile.org, 60) }
  if (j.notes !== undefined) S.notes = clean(j.notes, 600) // what the planner should know about your projects, in your words
  if (j.done !== undefined) S.done = j.done === true
  if (Array.isArray(j.repos)) { const l = [...new Set(j.repos.map((p) => clean(p, 400).replace(/\/+$/, '')))].filter(Boolean).slice(0, 40), bad = l.find((p) => !isDir(p)); if (bad) return { ok: false, why: `“${bad}” is not a folder on this computer. Give the full path, for example /home/you/projects/app.` }; S.repos = l; restart = true }
  if (Array.isArray(j.roots)) { const l = [...new Set(j.roots.map((p) => clean(p, 400).replace(/\/+$/, '')))].filter(Boolean).slice(0, 12), bad = l.find((p) => !isDir(p)); if (bad) return { ok: false, why: `“${bad}” is not a folder on this computer. Give the full path, for example /home/you/projects.` }; S.roots = l; restart = true }
  if (j.work !== undefined) { const w = clean(j.work, 400).replace(/\/+$/, ''); if (w && !(path.isAbsolute(w) && isDir(path.dirname(w)))) return { ok: false, why: 'Give the full path of a folder, for example /home/you/cortex-work. The folder above it must exist.' }; S.work = w; restart = true }
  if (Array.isArray(j.areas)) S.areas = j.areas.map((a) => ({ who: clean(a?.who, 40), area: clean(a?.area, 60), words: clean(a?.words, 400) })).filter((a) => a.who && a.words).slice(0, 80) // who owns which part of the product, for the suggestions on new tickets
  if (j.id) {
    const c = CONNS.find((x) => x.id === j.id); if (!c) return { ok: false, why: 'That connection is not known.' }
    if (j.on !== undefined) { if (!c.sw) return { ok: false, why: `${c.name} has no switch here.` }; S.on[c.id] = j.on === true }
    if (j.values && typeof j.values === 'object') {
      const files = {}
      for (const f of c.fields) {
        if (!(f.k in j.values)) continue; const v = clean(j.values[f.k])
        if (f.secret && !v) continue // an empty secret box means: keep the one that is set
        if (v && f.url && !isUrl(v)) return { ok: false, why: `${f.label}: that is not a web address. It starts with http:// or https://.` }
        if (v && f.dir && !isDir(v)) return { ok: false, why: `${f.label}: that folder is not on this computer.` }
        if (f.at === 'settings') { if (v) S.urls[f.k] = v.replace(/\/+$/, ''); else delete S.urls[f.k]; if (f.restart) restart = true }
        else { const o = files[f.at] ||= read(f.at, {}); if (v) o[f.k] = f.url ? v.replace(/\/+$/, '') : v; else delete o[f.k] }
      }
      for (const [n, o] of Object.entries(files)) write(n, o)
    }
    if (j.forget === true) { for (const f of c.fields) if (f.at === 'settings') { delete S.urls[f.k]; if (f.restart) restart = true } ; for (const n of new Set(c.fields.filter((f) => f.at !== 'settings').map((f) => f.at))) { const o = read(n, {}); for (const f of c.fields) if (f.at === n) delete o[f.k]; write(n, o) } }
  }
  keep(); return { ok: true, restart }
}

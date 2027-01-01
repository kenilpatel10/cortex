// Everyone in the Azure DevOps teams of this project, by name: the people on open pull requests are only some of them. Read only.
// Read again every hour and kept in ~/.cortex/roster.json, so the list is there at once after a start, and when Azure does not answer. No mail addresses are kept.
import { readFile, rename, writeFile, mkdir } from 'node:fs/promises'
import { tfsApi } from './tfs.mjs'

const DIR = () => process.env.CORTEX_DIR || (process.env.HOME || '') + '/.cortex', FILE = () => DIR() + '/roster.json', HOUR = 3600000
let R = null, asked = 0, going = null
const ids = new Map()
export const rosterPeople = () => [...ids].map(([id, name]) => ({ id, name }))
const take = (r) => { R = r; ids.clear(); for (const t of r.teams) for (const p of t.people) if (p.id) ids.set(p.id, p.name) }
async function read() {
  const a = await tfsApi(); if (a.error) return { ok: false, error: a.error }
  const org = a.base.replace(/\/[^/]+$/, ''), proj = a.base.split('/').pop(), get = (p) => a.call('GET', `/_apis/projects/${proj}/teams${p}`, null, undefined, org)
  const t = await get('?$top=200&api-version=5.0'); if (t.status !== 200) return { ok: false, error: [401, 403, 203, 302].includes(t.status) ? 'Your token may not read the teams. It needs "Project and Team: Read".' : 'Azure answered ' + t.status }
  const teams = []; for (const x of JSON.parse(t.body).value || []) {
    const m = await get(`/${x.id}/members?$top=500&api-version=5.0`); if (m.status !== 200) return { ok: false, error: `The team ${x.name} could not be read (${m.status}).` } // half a list would look like people who left
    teams.push({ name: String(x.name), people: (JSON.parse(m.body).value || []).map((q) => q.identity || {}).filter((q) => q.displayName && !q.isContainer).map((q) => ({ id: String(q.id || ''), name: String(q.displayName).trim() })) })
  }
  return { ok: true, at: Date.now(), teams }
}
/** { ok, at, teams: [{ name, people: [{ id, name }] }], error? }. An old list is given at once while a new one is read. */
export async function roster(force) {
  if (!R) try { const j = JSON.parse(await readFile(FILE(), 'utf8')); if (Array.isArray(j.teams) && !R) take({ ok: true, at: j.at || 0, teams: j.teams }) } catch { /* first use */ }
  if (!going && (force || (Date.now() - (R?.at || 0) > HOUR && Date.now() - asked > 300000))) {
    asked = Date.now(); going = read().catch((e) => ({ ok: false, error: 'Azure not reachable: ' + (e.code || e.message) })).then(async (r) => { if (r.ok) { take(r); try { await mkdir(DIR(), { recursive: true }); await writeFile(FILE() + '.new', JSON.stringify(r), { mode: 0o600 }); await rename(FILE() + '.new', FILE()) } catch { /* kept in memory */ } } else if (R) R = { ...R, error: r.error }; else R = { ok: false, at: 0, teams: [], error: r.error } }).finally(() => { going = null })
  }
  if (going && (force || !R)) await going; return R || { ok: false, at: 0, teams: [] }
}

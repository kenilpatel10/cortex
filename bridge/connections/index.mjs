// Connections: one file per service. A file says what the service is, what Setup must ask for, how to check it and which lists it gives.
// Setup draws its form from `fields`, and the Connected screen draws every list from its `columns`: adding a service needs no screen code.
//
//   export default {
//     id: 'github', name: 'GitHub', what: 'one line, shown under the name', icon: 'pr',
//     fields: [{ k: 'token', label: 'Token', secret: true, help: '…' }, { k: 'url', label: 'Address', url: true, optional: true }],
//     async check(cfg) { return { ok: true, text: 'Signed in as …' } },             // only reads
//     lists: [{ id: 'pulls', title: 'Open pull requests', empty: 'Nothing open',
//       columns: [{ k: 'title', label: 'Title', type: 'link', href: 'url' }, { k: 'updated', label: 'Updated', type: 'ago' }],
//       async rows(cfg) { return [{ title: '…', url: 'https://…', updated: '2026-01-01T10:00:00Z' }] } }],
//   }
//
// Column types: text (default), link (opens the row's `href` key), ago and date (a time), badge, number.
// Files come from this folder and from ~/.cortex/connections (your own, not part of Cortex). A name starting with _ is a helper, not a connection.
// A list only reads. What is typed in Setup is kept in ~/.cortex/<id>.json; a secret is never sent to the page.
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { DIR, cfgOf } from './_lib.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname), ID = /^[a-z][a-z0-9-]{1,30}$/, TYPES = ['text', 'link', 'ago', 'date', 'badge', 'number']
const TAKEN = ['azure', 'tfs', 'cadence', 'aos', 'teams', 'deskdive', 'phone', 'settings', 'personal', 'hub', 'leave', 'jobs', 'drive']
const all = [], skipped = []
const wrong = (m) => !m || typeof m !== 'object' ? 'it has no default export' : !ID.test(m.id || '') ? 'its id must be lower-case letters, digits and dashes' : TAKEN.includes(m.id) ? `the id "${m.id}" is used by Cortex itself` : all.some((x) => x.id === m.id) ? `the id "${m.id}" is used twice` : !m.name ? 'it has no name'
  : !Array.isArray(m.fields) || m.fields.some((f) => !f?.k || !f.label) ? 'every field needs k and label' : !Array.isArray(m.lists) || m.lists.some((l) => !ID.test(l?.id || '') || !l.title || typeof l.rows !== 'function' || !Array.isArray(l.columns) || !l.columns.length || l.columns.some((c) => !c?.k || !c.label || (c.type && !TYPES.includes(c.type)))) ? 'every list needs id, title, rows() and columns with k and label' : ''
for (const dir of [HERE, process.env.CORTEX_CONNECTIONS || path.join(DIR, 'connections')]) {
  let names = []; try { names = readdirSync(dir).filter((n) => n.endsWith('.mjs') && n !== 'index.mjs' && !n.startsWith('_')).sort() } catch { /* no such folder */ }
  for (const n of names) { try { const m = (await import(path.join(dir, n))).default, w = wrong(m); if (w) skipped.push({ file: n, why: w }); else all.push({ ...m, own: dir !== HERE }) } catch (e) { skipped.push({ file: n, why: String(e.message || e).slice(0, 160) }) } }
}
for (const s of skipped) console.error(`connection ${s.file} was skipped: ${s.why}`)

const find = (id) => all.find((c) => c.id === id)
const isSet = (c, cfg) => (typeof c.ready === 'function' ? !!c.ready(cfg) : c.fields.filter((f) => !f.optional).every((f) => cfg[f.k]))
/** For Setup: each connection as an entry of its list, its values kept in ~/.cortex/<id>.json. */
export const connDefs = () => all.map((c) => ({ id: c.id, name: c.name, icon: c.icon || '', what: c.what || '', note: c.note || '', sw: true, open: c.open ?? null, capture: !!c.capture, fields: c.fields.map((f) => ({ k: f.k, at: c.id + '.json', label: f.label, ph: f.ph || '', help: f.help || '', secret: !!f.secret, url: !!f.url })) }))
/** For the Connected screen: what there is to show. No value of any field is in here. */
export const connAbout = (isOn) => ({ ok: true, conns: all.map((c) => ({ id: c.id, name: c.name, what: c.what || '', icon: c.icon || 'link', own: !!c.own, on: isOn(c.id), set: isSet(c, cfgOf(c.id)), lists: c.lists.map((l) => ({ id: l.id, title: l.title, empty: l.empty || 'Nothing here', as: l.as === 'cards' ? 'cards' : 'table', columns: l.columns.map((x) => ({ k: x.k, label: x.label, type: x.type || 'text', ...(x.href ? { href: x.href } : {}) })) })) })), skipped })
export async function connCheck(id) {
  const c = find(id), cfg = cfgOf(id); if (!c) return { ok: false, text: 'That connection is not known.' }
  if (!isSet(c, cfg)) return { ok: false, idle: true, text: '' }
  if (typeof c.check !== 'function') return { ok: true, text: 'Set' }
  try { const r = await c.check(cfg); return { ok: !!r?.ok, idle: !!r?.idle, text: String(r?.text || '').slice(0, 220) } } catch (e) { return { ok: false, text: String(e.message || e).slice(0, 220) } }
}
const cache = new Map(), cell = (v) => (typeof v === 'number' || typeof v === 'boolean' ? v : v == null ? '' : String(v).slice(0, 500))
/** The rows of one list, kept for a minute. Only the columns the list names (and the keys its links use) leave the bridge. */
export async function connRows(id, listId, fresh = false) {
  const c = find(id), l = c?.lists.find((x) => x.id === listId); if (!l) return { ok: false, error: 'That list is not known.' }
  const cfg = cfgOf(id); if (!isSet(c, cfg)) return { ok: false, unset: true, error: `${c.name} is not connected yet. Add it in Settings, Connections.` }
  const key = id + '/' + listId, had = cache.get(key); if (had && !fresh && Date.now() - had.at < 60000) return had
  try {
    const keys = [...new Set(l.columns.flatMap((x) => [x.k, x.href]).filter(Boolean))], raw = await l.rows(cfg)
    const rows = (Array.isArray(raw) ? raw : []).slice(0, 500).map((r) => Object.fromEntries(keys.map((k) => [k, cell(r?.[k])])))
    const v = { ok: true, at: Date.now(), rows }; cache.set(key, v); return v
  } catch (e) { return { ok: false, error: String(e.message || e).slice(0, 220) } }
}
/** A saved value changed: the next read asks the service again. */
export const connForget = () => cache.clear()

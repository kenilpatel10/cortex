// TFS (Azure DevOps work items), as you, with the token in ~/.cortex/tfs.json ({"token": "..."}).
// Reading: one ticket with its history, your open tickets, tickets of a fix version, tickets that look alike, states of a list of tickets.
// Writing: creating a work item (tfsNew) and changing one (tfsEdit), when a job from Ask or a press on the ticket page asks for it.
import http from 'node:http'
import https from 'node:https'
import { readFile } from 'node:fs/promises'

let conn = async () => null
/** The bridge lends the way to find the TFS address. */
/** The branches and pull requests a work item is linked to in Azure DevOps, read from its links: which repository (by id), and the branch name or the pull request number. */
export function gitLinks(rel) {
  const out = []; for (const x of rel || []) { const m = /^vstfs:\/\/\/Git\/(Ref|PullRequestId)\/(.+)$/i.exec(String(x?.url || '')); if (!m) continue; let p; try { p = decodeURIComponent(m[2]).split('/') } catch { continue }
    if (/^ref$/i.test(m[1]) && /^GB/.test(p[2] || '')) out.push({ kind: 'branch', repoId: p[1], name: p.slice(2).join('/').slice(2, 200) }); else if (/^pull/i.test(m[1]) && /^\d+$/.test(p[2] || '')) out.push({ kind: 'pr', repoId: p[1], name: p[2] }) }
  return out.slice(0, 20)
}
export const tfsInit = (d) => { conn = d.conn }
const TFSQ = new Map(), CERT = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/
/** TFS as you, with the token in ~/.cortex/tfs.json. */
export async function tfsApi() {
  // The server's certificate is checked, like any other site. A TFS with a certificate of your company's own: start Cortex with NODE_EXTRA_CA_CERTS=/path/to/company-ca.pem.
  // Only if that cannot be done: the switch “Trust this server’s own certificate” in Setup ("insecure": true in tfs.json, or CORTEX_TFS_INSECURE=1) skips the check, and then anyone on the network between you and TFS can read the token.
  let tok = '', insecure = process.env.CORTEX_TFS_INSECURE === '1'; try { const j = JSON.parse(await readFile(process.env.CORTEX_TFS_FILE || (process.env.CORTEX_DIR || (process.env.HOME || '') + '/.cortex') + '/tfs.json', 'utf8')); tok = String(j.token || '').trim(); insecure ||= j.insecure === true } catch {}
  const base = ((await conn())?.tfs?.base || '').replace(/\/_[A-Za-z][^/]*(\/.*)?$/, '').replace(/\/+$/, '')
  if (!tok) return { error: 'No TFS token set', configured: false }
  if (!base) return { error: 'No TFS address known yet', configured: true }
  const call = (method, path, body, type = 'application/json', root = base) => new Promise((resolve, reject) => {
    const x = new URL(root + path), data = body ? JSON.stringify(body) : null
    const r = (x.protocol === 'http:' ? http : https).request({ host: x.hostname, port: x.port || (x.protocol === 'http:' ? 80 : 443), path: x.pathname + x.search, method, rejectUnauthorized: !insecure, timeout: 20000, headers: { authorization: 'Basic ' + Buffer.from(':' + tok).toString('base64'), accept: 'application/json', ...(data ? { 'content-type': type, 'content-length': Buffer.byteLength(data) } : {}) } }, (rs) => { let b = ''; rs.on('data', (c) => (b += c)); rs.on('end', () => resolve({ status: rs.statusCode, body: b })) })
    r.on('error', (e) => reject(CERT.test(e.code || '') ? Object.assign(new Error('its certificate is not trusted by this computer (' + e.code + '). See Setup, Connections, Azure DevOps: “Trust this server’s own certificate”'), { code: '' }) : e)); r.on('timeout', () => r.destroy(new Error('timeout'))); if (data) r.write(data); r.end()
  })
  return { base, call }
}
let tfsTypes = { at: 0, v: [] }, tfsMe = null; const tfsMaking = new Map()
/** The kinds of work item this TFS project has. Read only, kept ten minutes. */
export async function tfsKinds() {
  if (tfsTypes.v.length && Date.now() - tfsTypes.at < 600000) return tfsTypes.v
  const a = await tfsApi(); if (a.error) return []
  try { const r = await a.call('GET', '/_apis/wit/workitemtypes?api-version=5.0'); if (r.status !== 200) return []; tfsTypes = { at: Date.now(), v: (JSON.parse(r.body).value || []).filter((t) => !t.isDisabled).map((t) => t.name).filter((x) => !/^(Test |Shared |Code Review|Feedback)/.test(x)) }; return tfsTypes.v } catch { return [] }
}
const html = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split(/\n{2,}/).map((p) => '<div>' + p.replace(/\n/g, '<br>') + '</div>').join('<div><br></div>')
/** Make one new work item in TFS, as you. check: TFS only says whether it would take it, and nothing is made. The same request pressed twice makes one item. */
export function tfsNew(f, check, key) { if (check || !key) return tfsMake(f, check); if (!tfsMaking.has(key)) tfsMaking.set(key, tfsMake(f, false).then((r) => { if (!r.ok) tfsMaking.delete(key); return r })); return tfsMaking.get(key) }
async function tfsMake(f, check) {
  const a = await tfsApi(); if (a.error) return { ok: false, error: a.error === 'No TFS token set' ? 'There is no TFS token on this computer yet, so I cannot create items. Add one in Settings, Connections, TFS work items.' : a.error }
  try {
    const kinds = await tfsKinds(), want = String(f.type || '').toLowerCase().replace(/[^a-z]/g, ''), same = (k) => k.toLowerCase().replace(/[^a-z]/g, '')
    const type = kinds.find((k) => same(k) === want) || kinds.find((k) => want && (same(k).includes(want) || want.includes(same(k)))) || (kinds.length ? '' : f.type)
    if (!type) return { ok: false, kinds, error: `TFS has no kind of item called "${String(f.type || '').slice(0, 40)}". It has: ${kinds.join(', ')}.` }
    const title = String(f.title || '').trim().slice(0, 250); if (!title) return { ok: false, error: 'It needs a title.' }
    const ops = [{ op: 'add', path: '/fields/System.Title', value: title }], set = (k, v) => ops.push({ op: 'add', path: '/fields/' + k, value: v }), used = { type, title }
    if (f.description) { set('System.Description', html(f.description)); if (/bug/i.test(type)) set('Microsoft.VSTS.TCM.ReproSteps', html(f.description)) }
    if (/^\d{1,2}(\.\d{1,3}){1,3}$/.test(f.fixVersion || '')) { set('Custom.FixVersion', f.fixVersion); used.fixVersion = f.fixVersion }
    if (/^[1-4]$/.test(String(f.priority || ''))) { set('Microsoft.VSTS.Common.Priority', Number(f.priority)); used.priority = Number(f.priority) }
    if (f.assign === 'me') {
      if (!tfsMe) { const org = a.base.replace(/\/[^/]+$/, ''); const r = await a.call('GET', '/_apis/connectionData', null, undefined, org).catch(() => null); try { const u = JSON.parse(r.body).authenticatedUser; tfsMe = u?.properties?.Account?.$value || u?.providerDisplayName || null } catch {} }
      if (tfsMe) { set('System.AssignedTo', tfsMe); used.assign = 'you' } else used.note = 'I could not find out who you are in TFS, so it is left unassigned.'
    } else if (f.assign) { const w = await tfsWho(a, f.assign); if (w.error) return { ok: false, error: w.error }; set('System.AssignedTo', w.value); used.assign = w.name }
    if (/^\d{3,7}$/.test(f.parent || '')) {
      const p = await a.call('GET', `/_apis/wit/workitems/${f.parent}?fields=System.AreaPath,System.IterationPath,System.Title&api-version=5.0`); if (p.status !== 200) return { ok: false, error: `I could not read ticket ${f.parent} to put the new one under it.` }
      const pf = JSON.parse(p.body).fields || {}; if (pf['System.AreaPath']) set('System.AreaPath', pf['System.AreaPath']); if (pf['System.IterationPath']) set('System.IterationPath', pf['System.IterationPath'])
      ops.push({ op: 'add', path: '/relations/-', value: { rel: 'System.LinkTypes.Hierarchy-Reverse', url: `${a.base}/_apis/wit/workItems/${f.parent}` } }); used.parent = f.parent; used.parentTitle = String(pf['System.Title'] || '').slice(0, 120)
    }
    let twin = null
    if (check) { const w = await a.call('POST', '/_apis/wit/wiql?api-version=5.0', { query: `SELECT [System.Id] FROM WorkItems WHERE [System.Title] = '${title.replace(/'/g, "''")}' AND [System.State] <> 'Removed'` }).catch(() => null); try { twin = String(JSON.parse(w.body).workItems?.[0]?.id || '') || null } catch {} }
    const r = await a.call('POST', `/_apis/wit/workitems/$${encodeURIComponent(type)}?api-version=5.0${check ? '&validateOnly=true' : ''}`, ops, 'application/json-patch+json')
    let j = null; try { j = JSON.parse(r.body) } catch {}
    if (r.status === 200 && j) { const id = Number(j.id) > 0 ? String(j.id) : ''; TFSQ.clear(); return check && !id ? { ok: true, checked: true, twin, ...used } : id ? { ok: true, id, url: `${a.base}/_workitems/edit/${id}`, state: j.fields?.['System.State'] || '', ...used } : { ok: false, error: 'TFS gave no item back.' } }
    if ([401, 403, 203, 302].includes(r.status)) return { ok: false, error: 'TFS refused: your token may only read. It needs the "Work Items: Read & write" permission.' }
    const msg = String(j?.message || j?.customProperties?.RuleValidationErrors?.[0]?.errorMessage || 'TFS answered ' + r.status).replace(/^(TF|VS)\d+:\s*/, '').slice(0, 300), need = /field '?([^'.]+?)'?\. Error code: Required/i.exec(msg), who = /identity value '([^']+)' is an unknown identity/i.exec(msg)
    return { ok: false, error: need ? `TFS needs "${need[1]}" for a ${type}. Say it again with that.` : who ? `TFS does not know a person called "${who[1]}". Use their full name as TFS shows it.` : 'TFS said: ' + msg }
  } catch (e) { return { ok: false, error: 'TFS not reachable: ' + (e.code || e.message) } }
}
const words = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\s]/gu, ' ').split(/\s+/).filter(Boolean)
/** People in TFS whose name is like this. `sure` is false when the token may not look people up: then only people who have tickets are found. */
async function tfsPeople(a, said, w) {
    const org = a.base.replace(/\/[^/]+$/, ''), r = await a.call('POST', '/_apis/IdentityPicker/Identities?api-version=5.1-preview.1', { query: said, identityTypes: ['user'], operationScopes: ['ims', 'source'], properties: ['DisplayName', 'Mail', 'SignInAddress'], options: { MinResults: 5, MaxResults: 20 } }, 'application/json', org)
    let found = r.status === 200 ? (JSON.parse(r.body).results?.[0]?.identities || []).map((i) => ({ name: String(i.displayName || '').trim(), mail: String(i.mail || i.signInAddress || '').trim() })).filter((i) => i.name) : []
    // a token that may not look people up (it answers 401): the people who have tickets are read from the tickets instead, which the token may always do
    if (r.status !== 200) { const long = [...w].sort((x, y) => y.length - x.length)[0].replace(/'/g, "''"), q = await a.call('POST', '/_apis/wit/wiql?$top=60&api-version=5.0', { query: `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] CONTAINS '${long}' ORDER BY [System.ChangedDate] DESC` }), ids = q.status === 200 ? (JSON.parse(q.body).workItems || []).slice(0, 60).map((x) => x.id) : []
      if (ids.length) { const g = await a.call('GET', `/_apis/wit/workitems?ids=${ids.join(',')}&fields=System.AssignedTo&api-version=5.0`), seen = new Map(); for (const x of g.status === 200 ? JSON.parse(g.body).value || [] : []) { const u = x.fields?.['System.AssignedTo']; if (u?.displayName) seen.set(String(u.uniqueName || u.displayName).toLowerCase(), { name: String(u.displayName).trim(), mail: String(u.uniqueName || '').trim() }) } found = [...seen.values()] }
    }
    return { found, sure: r.status === 200 }
}
/** The person a name means, as TFS knows them. Azure is asked for people with that name; one clear match is used, several are asked about, and with no answer the name goes to TFS as it was said. */
async function tfsWho(a, name) {
  const said = String(name || '').trim().slice(0, 160), w = words(said.slice(0, 80)); if (!w.length) return { error: 'Who should it be assigned to?' }
  if (/^[^<>]{2,80} <[^<>\s]+@[^<>\s]+>$/.test(said)) return { name: said.replace(/ <.*/, ''), value: said } // picked from the list TFS gave
  try {
    const { found, sure } = await tfsPeople(a, said, w); if (!sure && !found.length) return { name: said, value: said }
    const fits = (i) => { const n = words(i.name); return w.every((x) => n.some((y) => y === x || (x.length > 3 && y.length > 3 && (y.startsWith(x) || x.startsWith(y))))) }, hit = found.filter(fits), exact = hit.filter((i) => words(i.name).join(' ') === w.join(' ')), pick = exact.length === 1 ? exact : hit
    if (pick.length === 1) return { name: pick[0].name, value: pick[0].mail ? `${pick[0].name} <${pick[0].mail}>` : pick[0].name }
    if (pick.length > 1) return { error: `More than one person fits "${said}": ${pick.slice(0, 5).map((i) => i.name).join(', ')}. Say the full name.` }
    if (found.length) return { error: `TFS does not know a person called "${said}". Close names: ${found.slice(0, 4).map((i) => i.name).join(', ')}.` }
  } catch { /* the lookup is a help only: without it TFS itself says whether it knows the name */ }
  return { name: said, value: said }
}
/** Who you are in TFS, for "assign it to me". */
async function tfsSelf(a) { if (!tfsMe) { const org = a.base.replace(/\/[^/]+$/, ''); const r = await a.call('GET', '/_apis/connectionData', null, undefined, org).catch(() => null); try { const u = JSON.parse(r.body).authenticatedUser; tfsMe = u?.properties?.Account?.$value || u?.providerDisplayName || null } catch {} } return tfsMe }
const sameWord = (x) => String(x || '').toLowerCase().replace(/[^a-z]/g, '')
/** Change one work item in TFS, as you: who has it, its state, title, text, priority, fix version, tags, parent, and a comment. check: TFS only says whether it would take it.
 *  `ch`: { assign, state, title, description, append, comment, priority, fixVersion, tags, parent }. Only what is filled is touched. */
/** The full path of a sprint or an area said by its name, as TFS needs it. */
async function tfsNode(a, kind, name) {
  const sameWord = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9.]/g, ''), want = sameWord(name), r = await a.call('GET', `/_apis/wit/classificationnodes/${kind}?$depth=8&api-version=5.0`).catch(() => null); if (r?.status !== 200) return { value: String(name) }
  const all = [], walk = (n, p) => { const here = p ? p + '\\' + n.name : n.name; all.push({ name: n.name, path: here }); for (const c of n.children || []) walk(c, here) }; walk(JSON.parse(r.body), '')
  const whole = all.find((n) => n.path === String(name)); if (whole) return { value: whole.path }
  const hit = all.filter((n) => sameWord(n.path) === want || sameWord(n.name) === want), near = hit.length ? hit : all.filter((n) => want.length > 2 && sameWord(n.name).includes(want))
  return near.length === 1 ? { value: near[0].path } : near.length > 1 ? { error: `More than one ${kind === 'iterations' ? 'sprint' : 'area'} fits "${String(name).slice(0, 40)}": ${near.slice(0, 6).map((n) => n.path).join(', ')}.` } : { error: `There is no ${kind === 'iterations' ? 'sprint' : 'area'} called "${String(name).slice(0, 40)}". There are: ${all.slice(-12).map((n) => n.name).join(', ')}.` }
}
/** Take away a work item that was created by mistake. TFS keeps it in its recycle bin. */
export async function tfsDrop(id) {
  if (!/^\d{1,7}$/.test(String(id || ''))) return { ok: false, error: 'Which ticket?' }; const a = await tfsApi(); if (a.error) return { ok: false, error: a.error }
  try { const r = await a.call('DELETE', `/_apis/wit/workitems/${id}?api-version=5.0`); TFSQ.clear(); return r.status === 200 ? { ok: true } : { ok: false, error: [401, 403].includes(r.status) ? 'TFS did not let me remove it: your token or role may not delete work items. Close it in TFS instead.' : `TFS did not remove ticket ${id} (${r.status}).` } } catch (e) { return { ok: false, error: 'TFS not reachable: ' + (e.code || e.message) } }
}
export async function tfsEdit(id, ch, check, raw) {
  if (!/^\d{1,7}$/.test(String(id || ''))) return { ok: false, error: 'Which ticket? Give me its number.' }
  const a = await tfsApi(); if (a.error) return { ok: false, error: a.error === 'No TFS token set' ? 'There is no TFS token on this computer yet, so I cannot change items. Add one in Settings, Connections, TFS work items.' : a.error }
  try {
    const g = await a.call('GET', `/_apis/wit/workitems/${id}?$expand=relations&api-version=5.0`); if (g.status !== 200) return { ok: false, error: g.status === 404 ? `There is no ticket ${id} in TFS.` : `I could not read ticket ${id} in TFS.` }
    const it = JSON.parse(g.body), F = it.fields || {}, type = String(F['System.WorkItemType'] || 'item'), ops = [], did = [], set = (k, v) => ops.push({ op: 'add', path: '/fields/' + k, value: v }), now = (k) => { const v = F[k]; return v && typeof v === 'object' ? String(v.displayName || '') : String(v ?? '') }
    const was = {}, own = (k) => { const v = F[k]; return v && typeof v === 'object' ? (v.uniqueName ? `${v.displayName} <${v.uniqueName}>` : String(v.displayName || '')) : String(v ?? '') }
    if (raw) { const M = { assign: 'System.AssignedTo', state: 'System.State', title: 'System.Title', priority: 'Microsoft.VSTS.Common.Priority', fixVersion: 'Custom.FixVersion', tags: 'System.Tags', sprint: 'System.IterationPath', area: 'System.AreaPath' }
      for (const [k, f] of Object.entries(M)) if (k in ch) { set(f, k === 'priority' ? Number(ch[k]) || '' : ch[k]); did.push(k === 'assign' ? 'assigned to ' + (String(ch[k]).replace(/ <.*/, '') || 'nobody') : `${k === 'fixVersion' ? 'fix version' : k} ${String(ch[k]).slice(0, 60) || 'empty'}`) }
      if ('descHtml' in ch) { set(ch.descKey || 'System.Description', ch.descHtml); did.push('its earlier description') } }
    else {
    if (ch.assign) {
      was.assign = own('System.AssignedTo')
      if (/^(nobody|no one|none|unassign(ed)?|remove)$/i.test(ch.assign)) { set('System.AssignedTo', ''); did.push('Take it away from ' + (now('System.AssignedTo') || 'whoever has it')) }
      else if (ch.assign === 'me') { const me = await tfsSelf(a); if (!me) return { ok: false, error: 'I could not find out who you are in TFS.' }; set('System.AssignedTo', me); did.push('Assign it to you') }
      else { const w = await tfsWho(a, ch.assign); if (w.error) return { ok: false, error: w.error }; set('System.AssignedTo', w.value); did.push('Assign it to ' + w.name) }
    }
    if (ch.state) {
      const r = await a.call('GET', `/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?api-version=5.0-preview.1`).catch(() => null); let all = []; try { all = (JSON.parse(r.body).value || []).map((x) => String(x.name)) } catch {}
      const want = sameWord(ch.state), ALIAS = { done: ['closed', 'done', 'resolved'], close: ['closed', 'done'], closed: ['closed', 'done'], finish: ['closed', 'done'], finished: ['closed', 'done'], complete: ['closed', 'done'], completed: ['closed', 'done'], resolve: ['resolved', 'closed'], fixed: ['resolved', 'closed'], start: ['active', 'inprogress', 'doing', 'committed'], started: ['active', 'inprogress', 'doing'], open: ['active', 'new', 'todo', 'open'], reopen: ['active', 'new', 'todo', 'reopened'], inprogress: ['inprogress', 'active', 'doing'], todo: ['todo', 'new'] }
      const st = all.find((x) => sameWord(x) === want) || (ALIAS[want] || []).map((n) => all.find((x) => sameWord(x) === n)).find(Boolean) || all.find((x) => want.length > 2 && (sameWord(x).includes(want) || want.includes(sameWord(x)))) || (all.length ? '' : String(ch.state).slice(0, 40))
      if (!st) return { ok: false, error: `A ${type} has no state called "${String(ch.state).slice(0, 40)}". It has: ${all.join(', ')}.` }
      if (st !== now('System.State')) { was.state = now('System.State'); set('System.State', st); did.push(`Move it from ${now('System.State') || 'its state'} to ${st}`) }
    }
    if (ch.title) { was.title = now('System.Title'); set('System.Title', String(ch.title).slice(0, 250)); did.push(`Rename it to "${String(ch.title).slice(0, 120)}"`) }
    if (ch.description) {
      const add = html(String(ch.description).slice(0, 8000)), key = /bug/i.test(type) && F['Microsoft.VSTS.TCM.ReproSteps'] != null && !F['System.Description'] ? 'Microsoft.VSTS.TCM.ReproSteps' : 'System.Description', old = String(F[key] || '')
      was.descHtml = old; was.descKey = key; set(key, ch.append && old ? old + '<div><br></div>' + add : add); if (/bug/i.test(type) && key === 'System.Description' && !ch.append) set('Microsoft.VSTS.TCM.ReproSteps', add); did.push(ch.append && old ? 'Add to its description' : old ? 'Replace its description' : 'Write its description')
    }
    if (/^[1-4]$/.test(String(ch.priority || ''))) { was.priority = now('Microsoft.VSTS.Common.Priority'); set('Microsoft.VSTS.Common.Priority', Number(ch.priority)); did.push('Set priority ' + ch.priority) }
    if (/^\d{1,2}(\.\d{1,3}){1,3}$/.test(ch.fixVersion || '')) { was.fixVersion = now('Custom.FixVersion'); set('Custom.FixVersion', ch.fixVersion); did.push('Set fix version ' + ch.fixVersion) }
    if (ch.tags) { const have = now('System.Tags').split(';').map((x) => x.trim()).filter(Boolean), more = String(ch.tags).split(/[;,]/).map((x) => x.trim().slice(0, 40)).filter((x) => x && !have.some((h) => h.toLowerCase() === x.toLowerCase())); if (more.length) { was.tags = now('System.Tags'); set('System.Tags', [...have, ...more].join('; ')); did.push('Add the tag' + (more.length > 1 ? 's ' : ' ') + more.join(', ')) } }
    if (/^\d{1,7}$/.test(ch.parent || '')) {
      if ((it.relations || []).some((r) => r.rel === 'System.LinkTypes.Hierarchy-Reverse')) return { ok: false, error: `Ticket ${id} already has a parent. Take that link away in TFS first.` }
      const p = await a.call('GET', `/_apis/wit/workitems/${ch.parent}?fields=System.Title&api-version=5.0`); if (p.status !== 200) return { ok: false, error: `I could not read ticket ${ch.parent} to put this one under it.` }
      ops.push({ op: 'add', path: '/relations/-', value: { rel: 'System.LinkTypes.Hierarchy-Reverse', url: `${a.base}/_apis/wit/workItems/${ch.parent}` } }); did.push(`Put it under ${ch.parent}`)
    }
    for (const [k, kind, f, word] of [['sprint', 'iterations', 'System.IterationPath', 'sprint'], ['area', 'areas', 'System.AreaPath', 'area']]) if (ch[k]) { const n = await tfsNode(a, kind, ch[k]); if (n.error) return { ok: false, error: n.error }; if (n.value !== now(f)) { was[k] = now(f); set(f, n.value); did.push(`Move it to ${word} ${n.value.split('\\').pop()}`) } }
    if (ch.comment) { set('System.History', html(String(ch.comment).slice(0, 4000))); did.push('Add a comment') }
    }
    const head = { id: String(id), type, title: String(F['System.Title'] || '').slice(0, 250), url: `${a.base}/_workitems/edit/${id}`, before: was }
    if (!ops.length) return { ok: false, error: did.length ? '' : `Nothing to change on ${type} ${id}: it is already like that.` }
    const r = await a.call('PATCH', `/_apis/wit/workitems/${id}?api-version=5.0${check ? '&validateOnly=true' : ''}`, ops, 'application/json-patch+json'); let j = null; try { j = JSON.parse(r.body) } catch {}
    if (r.status === 200 && j) { if (!check) TFSQ.clear(); return { ok: true, checked: !!check, did, ...head, state: j.fields?.['System.State'] || now('System.State') } }
    if ([401, 403, 203, 302].includes(r.status)) return { ok: false, error: 'TFS refused: your token may only read. It needs the "Work Items: Read & write" permission.' }
    const msg = String(j?.message || j?.customProperties?.RuleValidationErrors?.[0]?.errorMessage || 'TFS answered ' + r.status).replace(/^(TF|VS)\d+:\s*/, '').slice(0, 300), who = /identity value '([^']+)' is an unknown identity/i.exec(msg)
    return { ok: false, error: who ? `TFS does not know a person called "${who[1]}". Use their full name as TFS shows it.` : 'TFS said: ' + msg }
  } catch (e) { return { ok: false, error: 'TFS not reachable: ' + (e.code || e.message) } }
}
const plain = (h) => String(h || '').replace(/<br\s*\/?>|<\/(div|p|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim()
const who = (v) => (v && typeof v === 'object' ? String(v.displayName || '') : String(v || '')), line = (id, F) => ({ id: +id, type: F['System.WorkItemType'], title: String(F['System.Title'] || '').slice(0, 200), state: F['System.State'], assigned: who(F['System.AssignedTo']) || 'nobody', priority: F['Microsoft.VSTS.Common.Priority'] ?? '', fixVersion: F['Custom.FixVersion'] || '', changed: String(F['System.ChangedDate'] || '').slice(0, 10) })
/** One work item in full, as text: its fields, description, parent and children, and its last comments. Only reads. */
export async function tfsRead(id) {
  if (!/^\d{1,7}$/.test(String(id || ''))) return { ok: false, error: 'not a ticket number' }; const a = await tfsApi(); if (a.error) return { ok: false, error: a.error }
  try {
    const [g, c] = await Promise.all([a.call('GET', `/_apis/wit/workitems/${id}?$expand=relations&api-version=5.0`), a.call('GET', `/_apis/wit/workitems/${id}/comments?$top=8&order=desc&api-version=5.0-preview.3`).catch(() => null)])
    if (g.status !== 200) return { ok: false, error: g.status === 404 ? `There is no ticket ${id}.` : `Ticket ${id} could not be read (${g.status}).` }
    const it = JSON.parse(g.body), F = it.fields || {}, rel = (k) => (it.relations || []).filter((r) => r.rel === k).map((r) => +String(r.url).split('/').pop()).filter(Boolean); let comments = []
    try { comments = (JSON.parse(c.body).comments || []).map((x) => ({ by: who(x.createdBy), at: String(x.createdDate || '').slice(0, 10), text: plain(x.text).slice(0, 500) })) } catch {}
    return { ok: true, item: { ...line(id, F), url: `${a.base}/_workitems/edit/${id}`, area: F['System.AreaPath'], sprint: F['System.IterationPath'], tags: F['System.Tags'] || '', createdBy: who(F['System.CreatedBy']), created: String(F['System.CreatedDate'] || '').slice(0, 10), description: plain(F['System.Description'] || F['Microsoft.VSTS.TCM.ReproSteps']).slice(0, 2500), parent: rel('System.LinkTypes.Hierarchy-Reverse')[0] || null, children: rel('System.LinkTypes.Hierarchy-Forward').slice(0, 30), url: `${a.base}/_workitems/edit/${id}`, comments } }
  } catch (e) { return { ok: false, error: 'TFS not reachable: ' + (e.code || e.message) } }
}
/** Work items that fit: words in the title, who has them, state, kind, fix version. Newest change first. Only reads. */
export async function tfsFind(q) {
  const a = await tfsApi(); if (a.error) return { ok: false, error: a.error }
  try {
    const esc = (t) => String(t).slice(0, 80).replace(/'/g, "''"), w = [], open = "NOT IN ('Closed','Done','Removed','Resolved','Completed','Verified','Wont Fix','Rejected','Cancelled')"
    for (const x of String(q.text || '').split(/\s+/).filter((x) => x.length > 1).slice(0, 5)) w.push(`[System.Title] CONTAINS '${esc(x)}'`)
    if (q.assigned) { if (/^(me|myself)$/i.test(q.assigned)) w.push('[System.AssignedTo] = @Me'); else if (/^(nobody|unassigned|none)$/i.test(q.assigned)) w.push("[System.AssignedTo] = ''"); else { const p = await tfsWho(a, q.assigned); if (p.error) return { ok: false, error: p.error }; w.push(`[System.AssignedTo] CONTAINS '${esc(p.name)}'`) } }
    if (q.createdBy) w.push(/^(me|myself)$/i.test(q.createdBy) ? '[System.CreatedBy] = @Me' : `[System.CreatedBy] CONTAINS '${esc(q.createdBy)}'`)
    if (q.state) w.push(/^open$/i.test(q.state) ? `[System.State] ${open}` : `[System.State] = '${esc(q.state)}'`)
    if (q.type) w.push(`[System.WorkItemType] = '${esc(q.type)}'`); if (/^\d{1,2}(\.\d{1,3}){1,3}$/.test(q.fixVersion || '')) w.push(`[Custom.FixVersion] = '${q.fixVersion}'`)
    if (/^\d{1,7}$/.test(String(q.parent || ''))) w.push(`[System.Parent] = ${q.parent}`); if (+q.days > 0) w.push(`[System.ChangedDate] >= @Today - ${Math.min(365, Math.round(+q.days))}`)
    if (!w.length) return { ok: false, error: 'Give at least one thing to search by.' }
    const r = await a.call('POST', '/_apis/wit/wiql?$top=200&api-version=5.0', { query: `SELECT [System.Id] FROM WorkItems WHERE ${w.join(' AND ')} ORDER BY [System.ChangedDate] DESC` }); if (r.status !== 200) { let m = ''; try { m = JSON.parse(r.body).message } catch {} return { ok: false, error: 'TFS refused the search: ' + String(m || r.status).slice(0, 200) } }
    const ids = (JSON.parse(r.body).workItems || []).map((x) => x.id), top = Math.min(40, Math.max(1, +q.top || 20)); if (!ids.length) return { ok: true, total: 0, items: [] }
    const FL = 'System.Title,System.WorkItemType,System.State,System.AssignedTo,Microsoft.VSTS.Common.Priority,System.ChangedDate,Custom.FixVersion', read = (f) => a.call('GET', `/_apis/wit/workitems?ids=${ids.slice(0, top).join(',')}&fields=${f}&errorPolicy=omit&api-version=5.0`)
    let g = await read(FL); if (g.status === 400) g = await read(FL.replace(',Custom.FixVersion', '')) // a project without the fix version field still lists its items
    return { ok: true, total: ids.length, items: g.status === 200 ? (JSON.parse(g.body).value || []).map((x) => ({ ...line(x.id, x.fields || {}), url: `${a.base}/_workitems/edit/${x.id}` })) : [] }
  } catch (e) { return { ok: false, error: 'TFS not reachable: ' + (e.code || e.message) } }
}
/** Every /api/tfs/... request. All of them only read. */
/** What was on a ticket before the last change made from its page, so that change can be put back. Kept while the service runs. */
const BACK = new Map(), CAN = { assign: 160, state: 60, title: 250, priority: 1, fixVersion: 20, sprint: 300, comment: 4000 }
const STATES = new Map()
export async function tfsRoute(req, res, pth, send) {
  if (req.method === 'POST' && pth === '/api/tfs/edit') { // the ticket page: one change, made at once, as you
    if (req.headers['x-lead-hub'] !== '1') return send(res, 403, { error: 'missing header' })
    let b = ''; for await (const c of req) { b += c; if (b.length > 20000) return send(res, 413, { error: 'too much' }) } let j; try { j = JSON.parse(b) } catch { return send(res, 400, { error: 'not readable' }) }
    const id = String(j?.id || ''); if (!/^\d{1,7}$/.test(id)) return send(res, 400, { error: 'bad id' })
    if (j.undo) { const back = BACK.get(id); if (!back) return send(res, 200, { ok: false, error: 'There is nothing to put back on this ticket.' }); const r = await tfsEdit(id, back, false, true); if (r.ok) BACK.delete(id); return send(res, 200, { ok: r.ok, error: r.error, did: r.did }) }
    const ch = {}; for (const [k, n] of Object.entries(CAN)) if (typeof j.ch?.[k] === 'string' && j.ch[k].trim()) ch[k] = j.ch[k].trim().slice(0, n); if (!Object.keys(ch).length) return send(res, 200, { ok: false, error: 'Nothing to change.' })
    const r = await tfsEdit(id, ch, false), undo = r.ok && Object.keys(r.before || {}).length > 0; if (undo) BACK.set(id, r.before); return send(res, 200, { ok: r.ok, error: r.error, did: r.did, state: r.state, undo })
  }
  if (req.method === 'GET' && pth === '/api/tfs/choices') { // what a ticket of this kind can be set to
    const a = await tfsApi(); if (a.error) return send(res, 200, { ok: false, states: [], sprints: [], error: a.error }); const type = String(new URL(req.url, 'http://x').searchParams.get('type') || '').slice(0, 60), hit = STATES.get(type); if (hit && Date.now() - hit.at < 600000) return send(res, 200, hit.v)
    const [st, it] = await Promise.all([a.call('GET', `/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?api-version=5.0-preview.1`).catch(() => null), a.call('GET', '/_apis/wit/classificationnodes/iterations?$depth=8&api-version=5.0').catch(() => null)])
    let states = [], sprints = []; try { states = JSON.parse(st.body).value.map((x) => String(x.name)) } catch {} try { const walk = (n, p) => { const here = p ? p + '\\' + n.name : n.name; if (p) sprints.push({ name: n.name, path: here, from: n.attributes?.startDate || '', to: n.attributes?.finishDate || '' }); for (const c of n.children || []) walk(c, here) }; walk(JSON.parse(it.body), '') } catch {}
    const v = { ok: states.length > 0, states, sprints: sprints.slice(-200), ...(states.length ? {} : { error: 'TFS did not say which states this ticket can have.' }) }; if (v.ok) STATES.set(type, { at: Date.now(), v }); return send(res, 200, v)
  }
  if (req.method === 'GET' && pth === '/api/tfs/people') {
    const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 60); if (!/^[\p{L}][\p{L} .'-]{1,}$/u.test(q)) return send(res, 200, { ok: true, people: [] }); const a = await tfsApi(); if (a.error) return send(res, 200, { ok: false, people: [], error: a.error })
    try { const { found } = await tfsPeople(a, q, words(q)); return send(res, 200, { ok: true, people: found.slice(0, 12) }) } catch (e) { return send(res, 200, { ok: false, people: [], error: 'TFS not reachable: ' + (e.code || e.message) }) }
  }
  if (req.method === 'GET' && (pth === '/api/tfs/mine' || pth === '/api/tfs/of' || pth === '/api/tfs/similar' || pth === '/api/tfs/version' || pth === '/api/tfs/item')) {
    // Read-only TFS queries (WIQL): the work items assigned to you, and older tickets that look like one (who handled them). Nothing is written.
    const api = await tfsApi(); if (api.error) return send(res, 200, { ok: false, configured: api.configured, items: [], error: api.error })
    const { call } = api
    const q = new URL(req.url, 'http://x').searchParams, key = pth + '|' + (pth === '/api/tfs/of' ? q.get('who') : pth === '/api/tfs/version' ? q.get('v') : pth === '/api/tfs/similar' ? q.get('kw') + '|' + q.get('x') : '')
    const hit = TFSQ.get(key); if (hit && Date.now() - hit.at < 120000) return send(res, 200, hit.v)
    const F = 'System.Title,System.WorkItemType,System.State,System.AssignedTo,Microsoft.VSTS.Common.Priority,System.AreaPath,System.IterationPath,System.ChangedDate,System.CreatedDate,System.Tags,Custom.FixVersion'
    const nm = (v) => (v && typeof v === 'object' ? v.displayName : v) || ''
    try {
      if (pth === '/api/tfs/item') {
        const id = String(q.get('id') || ''); if (!/^\d{1,7}$/.test(id)) return send(res, 400, { error: 'bad id' })
        let r = await call('GET', `/_apis/wit/workitems/${id}?$expand=all&api-version=5.0`); if (r.status === 400 || r.status === 404) r = await call('GET', `/_apis/wit/workitems/${id}?$expand=all`)
        if (r.status !== 200) return send(res, 200, { ok: false, error: r.status === 404 ? 'Work item not found' : 'TFS answered ' + r.status })
        const w = JSON.parse(r.body), f = w.fields || {}, g = (k) => f[k]
        let up = await call('GET', `/_apis/wit/workitems/${id}/updates?api-version=5.0`); if (up.status !== 200) up = await call('GET', `/_apis/wit/workitems/${id}/updates`)
        const hist = []; if (up.status === 200) for (const u of JSON.parse(up.body).value || []) { const t = u.fields?.['System.History']?.newValue; if (t) hist.push({ by: u.revisedBy?.displayName || '', at: u.revisedDate, html: String(t).slice(0, 6000) }); else if (u.fields?.['System.State']) hist.push({ by: u.revisedBy?.displayName || '', at: u.revisedDate, state: [u.fields['System.State'].oldValue, u.fields['System.State'].newValue] }); else if (u.fields?.['System.AssignedTo']) hist.push({ by: u.revisedBy?.displayName || '', at: u.revisedDate, assign: [nm(u.fields['System.AssignedTo'].oldValue), nm(u.fields['System.AssignedTo'].newValue)] }) }
        const rel = (w.relations || []).map((x) => ({ rel: x.rel, name: x.attributes?.name || '', url: x.url })).filter((x) => /ArtifactLink|Hyperlink|Related|Hierarchy|Dependency/.test(x.rel)).slice(0, 20)
        return send(res, 200, { ok: true, item: { id, title: g('System.Title'), type: g('System.WorkItemType'), state: g('System.State'), reason: g('System.Reason'), priority: g('Microsoft.VSTS.Common.Priority'), severity: g('Microsoft.VSTS.Common.Severity'), area: g('System.AreaPath'), iteration: g('System.IterationPath'), tags: g('System.Tags') || '', fixVersion: g('Custom.FixVersion') || '', created: g('System.CreatedDate'), changed: g('System.ChangedDate'), createdBy: nm(g('System.CreatedBy')), assignee: nm(g('System.AssignedTo')), description: String(g('System.Description') || '').slice(0, 30000), repro: String(g('Microsoft.VSTS.TCM.ReproSteps') || '').slice(0, 30000), accept: String(g('Microsoft.VSTS.Common.AcceptanceCriteria') || '').slice(0, 10000), sysinfo: String(g('Microsoft.VSTS.TCM.SystemInfo') || '').slice(0, 4000) }, history: hist.slice(-40), relations: rel, git: gitLinks(w.relations) })
      }
      let wiql; const ver = pth === '/api/tfs/version' ? String(q.get('v') || '') : ''; if (pth === '/api/tfs/version' && !/^\d{1,2}(\.\d{1,3}){1,3}$/.test(ver)) return send(res, 400, { error: 'bad version' })
      if (ver) wiql = `SELECT [System.Id] FROM WorkItems WHERE [Custom.FixVersion] = '${ver}' AND [System.State] <> 'Removed' ORDER BY [System.ChangedDate] DESC`
      // the open tickets of one person, by the name TFS shows for them. Letters, spaces, dots and hyphens only, so nothing else can get into the query
      else if (pth === '/api/tfs/of') { const who = String(q.get('who') || '').trim(); if (!/^[\p{L}][\p{L} .-]{1,60}$/u.test(who)) return send(res, 400, { error: 'bad name' })
        wiql = `SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = '${who}' AND [System.State] NOT IN ('Closed','Done','Removed','Resolved','Completed','Verified','Wont Fix','Rejected','Cancelled','Cancel') ORDER BY [Microsoft.VSTS.Common.Priority] ASC, [System.ChangedDate] DESC` }
      else if (pth === '/api/tfs/mine') wiql = "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed','Done','Removed','Resolved','Completed','Verified','Wont Fix','Rejected','Cancelled','Cancel') ORDER BY [Microsoft.VSTS.Common.Priority] ASC, [System.ChangedDate] DESC"
      else {
        const kws = String(q.get('kw') || '').split(',').map((k) => k.trim()).filter((k) => /^[A-Za-z0-9][A-Za-z0-9 ]{2,24}$/.test(k)).slice(0, 4); if (!kws.length) return send(res, 200, { ok: true, configured: true, items: [] })
        wiql = `SELECT [System.Id] FROM WorkItems WHERE (${kws.map((k) => `[System.Title] CONTAINS '${k}'`).join(' OR ')}) AND [System.ChangedDate] >= @Today - 365 ORDER BY [System.ChangedDate] DESC`
      }
      let r = await call('POST', '/_apis/wit/wiql?api-version=5.0', { query: wiql }); if (r.status === 400 || r.status === 404) r = await call('POST', '/_apis/wit/wiql', { query: wiql })
      if (r.status !== 200) { const out = { ok: false, configured: true, items: [], error: [401, 203, 302].includes(r.status) ? 'TFS rejected the token' : 'TFS answered ' + r.status }; return send(res, 200, out) }
      const ex = String(q.get('x') || ''), found = (JSON.parse(r.body).workItems || []).map((w) => String(w.id)).filter((i) => i !== ex), ids = found.slice(0, ver ? 600 : pth === '/api/tfs/mine' || pth === '/api/tfs/of' ? 60 : 25)
      let items = []
      for (let at = 0; at < ids.length; at += 150) { const part = ids.slice(at, at + 150) // TFS gives at most 200 at a time
        let d = await call('GET', `/_apis/wit/workitems?ids=${part.join(',')}&fields=${F}&errorPolicy=omit&api-version=5.0`); if (d.status === 400 || d.status === 404) d = await call('GET', `/_apis/wit/workitems?ids=${part.join(',')}&fields=${F}&errorPolicy=omit`)
        if (d.status === 400 && /Custom\.FixVersion/.test(d.body || '')) d = await call('GET', `/_apis/wit/workitems?ids=${part.join(',')}&fields=${F.replace(',Custom.FixVersion', '')}&errorPolicy=omit&api-version=5.0`) // a project without the fix version field still lists its items
        if (d.status !== 200 && ver) return send(res, 200, { ok: false, configured: true, items: [], error: 'TFS answered ' + d.status })
        if (d.status === 200) items.push(...(JSON.parse(d.body).value || []).filter(Boolean).map((w) => { const f = w.fields || {}; return { id: String(w.id), title: f['System.Title'], type: f['System.WorkItemType'], state: f['System.State'], assignee: nm(f['System.AssignedTo']), priority: f['Microsoft.VSTS.Common.Priority'], area: f['System.AreaPath'], iteration: f['System.IterationPath'], changed: f['System.ChangedDate'], created: f['System.CreatedDate'], tags: f['System.Tags'] || '', fixVersion: f['Custom.FixVersion'] || '' } }))
      }
      const out = { ok: true, configured: true, items, total: found.length }; TFSQ.set(key, { at: Date.now(), v: out }); return send(res, 200, out)
    } catch (e) { return send(res, 200, { ok: false, configured: true, items: [], error: 'TFS not reachable: ' + (e.code || e.message) }) }
  }
  if (req.method === 'GET' && pth === '/api/tfs/items') {
    // The states of a list of tickets. No token: says so, never guesses.
    const api = await tfsApi(); if (api.configured === false) return send(res, 200, { ok: false, configured: false, items: [] })
    const ids = String(new URL(req.url, 'http://x').searchParams.get('ids') || '').split(',').filter((x) => /^\d{3,7}$/.test(x)).slice(0, 200)
    if (api.error || !ids.length) return send(res, 200, { ok: !api.error, configured: true, items: [], error: api.error })
    try {
      const url = (v) => `/_apis/wit/workitems?ids=${ids.join(',')}&fields=System.Title,System.WorkItemType,System.State,System.AssignedTo,Microsoft.VSTS.Common.Priority&errorPolicy=omit${v ? '&api-version=' + v : ''}`
      let r = await api.call('GET', url('5.0')); if (r.status === 400 || r.status === 404) r = await api.call('GET', url(''))
      if (r.status !== 200) return send(res, 200, { ok: false, configured: true, items: [], error: [401, 203, 302].includes(r.status) ? 'TFS rejected the token (expired, or no Work Items read scope)' : 'TFS answered ' + r.status })
      return send(res, 200, { ok: true, configured: true, items: (JSON.parse(r.body).value || []).map((w) => ({ id: String(w.id), title: w.fields?.['System.Title'], type: w.fields?.['System.WorkItemType'], state: w.fields?.['System.State'], assignee: w.fields?.['System.AssignedTo']?.displayName || w.fields?.['System.AssignedTo'], priority: w.fields?.['Microsoft.VSTS.Common.Priority'] })) })
    } catch (e) { return send(res, 200, { ok: false, configured: true, items: [], error: 'TFS not reachable: ' + (e.code || e.message) }) }
  }
}

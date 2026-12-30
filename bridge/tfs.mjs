// TFS (Azure DevOps work items), as you, with the token in ~/.cortex/tfs.json ({"token": "..."}).
// Reading: one ticket with its history, your open tickets, tickets of a fix version, tickets that look alike, states of a list of tickets.
// Writing: one thing only, creating a work item (tfsNew), and only when a job from Ask asks for it. Nothing else here changes TFS.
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
  const a = await tfsApi(); if (a.error) return { ok: false, error: a.error === 'No TFS token set' ? 'There is no TFS token on this computer yet, so I cannot create items. Add one in Setup, Connections, TFS work items.' : a.error }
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
    } else if (f.assign) { set('System.AssignedTo', String(f.assign).slice(0, 80)); used.assign = String(f.assign).slice(0, 80) }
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
/** Every /api/tfs/... request. All of them only read. */
export async function tfsRoute(req, res, pth, send) {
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

// Managing one pull request on Azure DevOps as you, with the same token as everything else: who reviews it, which tickets it is linked to, draft, auto-complete,
// completing (merging) it and abandoning it; and approving several at once. facts() and people() only read. Everything else writes to Azure at once, so the bridge
// passes a call on only when the page sent confirm: true, which it does only from the button of the box that says exactly what will happen.
import { tfsApi } from './tfs.mjs'
import { azDrafts, azPeople, azSay, azWhere, azWho } from './azdirect.mjs'

let D = { find: async () => ({ why: 'Pull requests are not ready yet.' }), changed: () => {} }
export const manageInit = (d) => { D = { ...D, ...d } }
const cut = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n), J = (r) => { try { return JSON.parse(r.body) } catch { return null } }
const NOBODY = '00000000-0000-0000-0000-000000000000', WAYS = { merge: 'noFastForward', squash: 'squash', rebase: 'rebase', semi: 'rebaseMerge' }
const branch = (v) => cut(v, 200).replace(/^refs\/heads\//, '')
/** The pull request, where it lives, and the way to ask: or why not. */
async function at(id) {
  const f = await D.find(id); if (!f.p) return { why: f.why }; const a = await tfsApi(), w = azWhere(f.p)
  return a.error || !w?.root ? { why: 'Azure DevOps is not connected. Add its address and token in Settings, Connections.' } : { p: f.p, a, w }
}
const get = (x, p, root = x.w.root, v = '5.0') => x.a.call('GET', `${p}${p.includes('?') ? '&' : '?'}api-version=${v}`, null, undefined, root)
/** Why Azure refused, in its own words when it gave any (a branch rule that is not met says which). */
const no = (r) => ({ ok: false, why: [401, 403, 203].includes(r.status) ? azSay(r.status) : cut(J(r)?.message, 300) || azSay(r.status) })
const net = (e) => ({ ok: false, why: 'Azure DevOps could not be reached: ' + cut(e?.code || e?.message, 80) })
/** One change to the pull request itself. A server that does not know the newer form is asked in the older one. */
async function patch(x, body) { let r = await x.a.call('PATCH', '?api-version=5.1', body, undefined, x.w.root); if (r.status === 404 || (r.status === 400 && /api-version|version/i.test(J(r)?.message || ''))) r = await x.a.call('PATCH', '?api-version=5.0', body, undefined, x.w.root); return r }
const options = (o) => { const way = WAYS[o?.way] || 'noFastForward', msg = cut(o?.message, 2000); return { mergeStrategy: way, squashMerge: way === 'squash', deleteSourceBranch: o?.deleteSource === true, transitionWorkItems: o?.closeItems !== false, ...(msg ? { mergeCommitMessage: msg } : {}) } }
const wiLink = (x) => `vstfs:///Git/PullRequestId/${x.w.pid}%2F${x.p.rid}%2F${x.p.id}`

export const prManage = {
  /** Read only: what the Overview shows and the boxes need. */
  async facts(id) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }
    try {
      const [d, wi, me, cm] = await Promise.all([get(x, ''), get(x, '/workitems'), azWho(x.a).catch(() => null), get(x, '/commits?$top=60').catch(() => null)]); if (d.status !== 200) return no(d); const pr = J(d) || {}
      const ids = wi.status === 200 ? (J(wi)?.value || []).map((q) => Number(q.id)).filter((n) => n > 0).slice(0, 30) : []
      const got = ids.length ? await get(x, `/_apis/wit/workitems?ids=${ids.join(',')}&fields=System.Title,System.State,System.WorkItemType`, x.w.coll).catch(() => null) : null, by = new Map((got?.status === 200 ? J(got)?.value || [] : []).map((q) => [Number(q.id), q.fields || {}]))
      return { ok: true, title: cut(pr.title, 300), source: branch(pr.sourceRefName), target: branch(pr.targetRefName), draft: !!pr.isDraft, mergeStatus: cut(pr.mergeStatus, 30), auto: pr.autoCompleteSetBy?.id && pr.autoCompleteSetBy.id !== NOBODY ? cut(pr.autoCompleteSetBy.displayName, 80) || 'someone' : '',
        mine: !!me && pr.createdBy?.id === me.id, me: me?.id || '', commit: pr.lastMergeSourceCommit?.commitId || '',
        reviewers: (pr.reviewers || []).map((q) => ({ id: cut(q.id, 60), name: cut(q.displayName, 80), vote: +q.vote || 0, required: !!q.isRequired, group: !!q.isContainer })),
        workItems: ids.map((n) => ({ id: n, title: cut(by.get(n)?.['System.Title'], 200), state: cut(by.get(n)?.['System.State'], 40), type: cut(by.get(n)?.['System.WorkItemType'], 40) })),
        commits: (cm?.status === 200 ? J(cm)?.value || [] : []).map((c) => ({ id: cut(c.commitId, 8), text: cut(String(c.comment || '').split('\n')[0], 200), by: cut(c.author?.name, 80), at: Date.parse(c.author?.date) || 0 })) }
    } catch (e) { return net(e) }
  },
  /** Read only: which files each commit of the pull request changed, newest commit first, to read the change commit by commit. At most 25 commits. */
  async commitFiles(id) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const repo = x.w.root.replace(/\/pullRequests\/\d+$/i, '')
    try {
      const c = await get(x, '/commits?$top=25'); if (c.status !== 200) return no(c); const list = (J(c)?.value || []).filter((q) => /^[0-9a-f]{6,40}$/i.test(q.commitId || '')), out = []; let i = 0
      await Promise.all(Array.from({ length: Math.min(5, list.length) }, async () => { while (i < list.length) { const q = list[i++], r = await get(x, `/commits/${q.commitId}/changes?top=300`, repo).catch(() => null)
        out.push({ id: cut(q.commitId, 8), sha: q.commitId, text: cut(String(q.comment || '').split('\n')[0], 200), by: cut(q.author?.name, 80), at: Date.parse(q.author?.date) || 0, paths: (r?.status === 200 ? J(r)?.changes || [] : []).filter((ch) => !ch.item?.isFolder && ch.item?.path).map((ch) => cut(ch.item.path, 300).replace(/^\//, '')).slice(0, 300) }) } }))
      return { ok: true, commits: out.sort((a, b) => list.findIndex((q) => q.commitId === a.sha) - list.findIndex((q) => q.commitId === b.sha)).map(({ sha, ...r }) => r) }
    } catch (e) { return net(e) }
  },
  /** Read only: the open drafts. They are not ready for review, so they are only listed. */
  drafts() { return { ok: true, drafts: azDrafts() } },
  /** Read only: who changed these files before, on the branch the pull request goes into. The people to ask about this code. At most 24 files. */
  async owners(id, paths) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const repo = x.w.root.replace(/\/pullRequests\/\d+$/i, ''), tgt = x.p.target
    const list = [...new Set((Array.isArray(paths) ? paths : []).map((p) => cut(p, 300)))].filter((p) => p && !/[\x00-\x1f]/.test(p)).slice(0, 24); if (!list.length) return { ok: false, why: 'Which files?' }
    // the name in a commit is what its author typed into git: matched to the people on Azure where it is the same but for case and dashes
    const norm = (n) => cut(n, 80).toLowerCase().replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim(), known = new Map(azPeople().map((u) => [norm(u.name), u]))
    try {
      const files = []; let i = 0
      await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => { while (i < list.length) { const p = list[i++]
        const r = await get(x, `/commits?searchCriteria.itemPath=${encodeURIComponent('/' + p.replace(/^\//, ''))}${tgt ? `&searchCriteria.itemVersion.version=${encodeURIComponent(tgt)}` : ''}&searchCriteria.$top=12`, repo).catch(() => null), m = new Map()
        for (const c of r?.status === 200 ? J(r)?.value || [] : []) { const raw = cut(c.author?.name, 80), k = known.get(norm(raw)), n = k?.name || raw; if (!n) continue; const o = m.get(n) || { name: n, id: k?.id || '', n: 0, at: 0 }; o.n++; o.at = Math.max(o.at, Date.parse(c.author?.date) || 0); m.set(n, o) }
        files.push({ path: p, known: r?.status === 200, people: [...m.values()].sort((a, b) => b.n - a.n || b.at - a.at).slice(0, 4) }) } }))
      const all = new Map(); for (const f of files) for (const u of f.people) { const o = all.get(u.name) || { name: u.name, id: u.id, n: 0, files: 0, at: 0 }; o.n += u.n; o.files++; o.at = Math.max(o.at, u.at); all.set(u.name, o) }
      return { ok: true, target: tgt || '', files: files.sort((a, b) => list.indexOf(a.path) - list.indexOf(b.path)), people: [...all.values()].sort((a, b) => b.files - a.files || b.n - a.n).slice(0, 8) }
    } catch (e) { return net(e) }
  },
  /** Writes: the description of the pull request is replaced. */
  async describe(id, o) { const x = await at(id); if (x.why) return { ok: false, why: x.why }; if (typeof o?.text !== 'string') return { ok: false, why: 'What should it say?' }; try { const r = await patch(x, { description: cut(o.text, 4000) }); D.changed(); return r.status === 200 ? { ok: true } : no(r) } catch (e) { return net(e) } },
  /** Writes: your own vote on one pull request (10 approve, 5 approve with suggestions, 0 none, -5 wait for the author, -10 reject). */
  async vote(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const v = +o?.vote; if (![10, 5, 0, -5, -10].includes(v)) return { ok: false, why: 'Which vote?' }
    try { const me = await azWho(x.a); if (!me) return { ok: false, why: 'Azure DevOps did not say who you are.' }; const r = await x.a.call('PUT', `/reviewers/${encodeURIComponent(me.id)}?api-version=5.0`, { vote: v }, undefined, x.w.root); D.changed(); return [200, 201].includes(r.status) ? { ok: true } : no(r) } catch (e) { return net(e) }
  },
  /** Writes: a comment of yours on the whole pull request, or an answer in one of its discussions. */
  async comment(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const t = cut(o?.text, 3500), th = cut(o?.thread, 12); if (t.length < 2 || (th && !/^\d{1,9}$/.test(th))) return { ok: false, why: 'Write the comment first.' }
    const c = { parentCommentId: th ? 1 : 0, content: t, commentType: 1 }
    try { const r = await x.a.call('POST', th ? `/threads/${th}/comments?api-version=5.0` : '/threads?api-version=5.0', th ? c : { comments: [c], status: 1 }, undefined, x.w.root); D.changed(); return [200, 201].includes(r.status) ? { ok: true } : no(r) } catch (e) { return net(e) }
  },
  /** Read only: people who can be asked to review, by a part of their name. Known are the people in the Azure teams and on the open pull requests. */
  people(q) { const s = cut(q, 60).toLowerCase(); return { ok: true, people: azPeople().filter((u) => !s || u.name.toLowerCase().includes(s)).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 12) } },
  /** Writes: someone is asked to review (required or not), or taken off. */
  async reviewer(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const who = cut(o?.who, 60); if (!/^[\w-]{3,60}$/.test(who)) return { ok: false, why: 'Who?' }
    if (o?.remove !== true && !azPeople().some((u) => u.id === who)) return { ok: false, why: 'I do not know that person. Only people in the Azure teams, or on an open pull request, can be added here.' }
    try { const r = o?.remove === true ? await x.a.call('DELETE', `/reviewers/${encodeURIComponent(who)}?api-version=5.0`, null, undefined, x.w.root) : await x.a.call('PUT', `/reviewers/${encodeURIComponent(who)}?api-version=5.0`, { vote: 0, isRequired: o?.required === true }, undefined, x.w.root); D.changed(); return [200, 201, 204].includes(r.status) ? { ok: true } : no(r) }
    catch (e) { return net(e) }
  },
  /** Writes: a ticket is linked to the pull request, or the link is taken away. The ticket itself is not changed otherwise. */
  async workItem(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }; const n = Math.round(+o?.wi); if (!(n > 0 && n < 1e9)) return { ok: false, why: 'Which ticket? Give its number.' }
    if (!x.w.pid) return { ok: false, why: 'Azure DevOps did not say which project this pull request is in.' }
    try {
      const url = wiLink(x), cur = await get(x, `/_apis/wit/workitems/${n}?$expand=relations`, x.w.coll); if (cur.status !== 200) return cur.status === 404 ? { ok: false, why: `There is no ticket ${n}.` } : no(cur)
      const i = (J(cur)?.relations || []).findIndex((q) => q.rel === 'ArtifactLink' && String(q.url).toLowerCase() === url.toLowerCase())
      if (o?.unlink === true ? i < 0 : i >= 0) return { ok: true }
      const r = await x.a.call('PATCH', `/_apis/wit/workitems/${n}?api-version=5.0`, o?.unlink === true ? [{ op: 'remove', path: `/relations/${i}` }] : [{ op: 'add', path: '/relations/-', value: { rel: 'ArtifactLink', url, attributes: { name: 'Pull Request' } } }], 'application/json-patch+json', x.w.coll)
      D.changed(); return r.status === 200 ? { ok: true } : no(r)
    } catch (e) { return net(e) }
  },
  /** Writes: the pull request becomes a draft (it leaves the lists here until it is published in Azure). */
  async draft(id) { const x = await at(id); if (x.why) return { ok: false, why: x.why }; try { const r = await patch(x, { isDraft: true }); D.changed(); return r.status === 200 ? { ok: true } : no(r) } catch (e) { return net(e) } },
  /** Writes: Azure merges it by itself as soon as every rule of the branch is met; or that is switched off again. */
  async auto(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }
    try { const me = o?.on === false ? null : await azWho(x.a); if (o?.on !== false && !me) return { ok: false, why: 'Azure DevOps did not say who you are.' }
      const r = await patch(x, o?.on === false ? { autoCompleteSetBy: { id: NOBODY } } : { autoCompleteSetBy: { id: me.id }, completionOptions: options(o) }); D.changed(); return r.status === 200 ? { ok: true } : no(r) } catch (e) { return net(e) }
  },
  /** Writes, and cannot be taken back: the pull request is merged into its target branch. The page must name the target branch it showed you; a different one is refused. */
  async complete(id, o) {
    const x = await at(id); if (x.why) return { ok: false, why: x.why }
    try {
      const d = await get(x, ''); if (d.status !== 200) return no(d); const pr = J(d) || {}, commit = pr.lastMergeSourceCommit?.commitId
      if (!commit) return { ok: false, why: 'Azure DevOps did not say which commit would be merged.' }
      if (branch(pr.targetRefName) !== cut(o?.target, 200)) return { ok: false, why: `This pull request now goes into ${branch(pr.targetRefName)}, not ${cut(o?.target, 80) || 'what the screen showed'}. Look again before merging.` }
      if (o?.commit && o.commit !== commit) return { ok: false, why: 'New commits were pushed since you looked. Look again before merging.' }
      if (pr.mergeStatus === 'conflicts') return { ok: false, why: 'It has merge conflicts. The author has to resolve them first.' }
      const r = await patch(x, { status: 'completed', lastMergeSourceCommit: { commitId: commit }, completionOptions: options(o) }); D.changed(); return r.status === 200 ? { ok: true, status: cut(J(r)?.status, 20) } : no(r)
    } catch (e) { return net(e) }
  },
  /** Writes: the pull request is closed without merging. It can be opened again in Azure. */
  async abandon(id) { const x = await at(id); if (x.why) return { ok: false, why: x.why }; try { const r = await patch(x, { status: 'abandoned' }); D.changed(); return r.status === 200 ? { ok: true } : no(r) } catch (e) { return net(e) } },
  /** Writes: your vote "approve" on each of the pull requests named (at most 25). Says for each whether it worked. */
  async approve(ids) {
    const list = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((s) => /^\d{1,9}$/.test(s)).slice(0, 25); if (!list.length) return { ok: false, why: 'Which pull requests?' }
    const results = []
    for (const id of list) {
      const x = await at(id); if (x.why) { results.push({ pr: id, ok: false, why: x.why }); continue }
      try { const me = await azWho(x.a), r = me ? await x.a.call('PUT', `/reviewers/${encodeURIComponent(me.id)}?api-version=5.0`, { vote: 10 }, undefined, x.w.root) : null; results.push({ pr: id, ok: !!r && [200, 201].includes(r.status), why: !me ? 'Azure DevOps did not say who you are.' : [200, 201].includes(r.status) ? '' : no(r).why }) }
      catch (e) { results.push({ pr: id, ok: false, why: net(e).why }) }
    }
    D.changed(); return { ok: true, results }
  },
}

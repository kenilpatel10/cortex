// Azure DevOps (and TFS) pull requests, read straight from the server as you: the same address and token as the work items (tfs.mjs), so one sign-in covers both.
// Everything here only reads. The list comes first and at once; the comment threads, build result and linked tickets of each pull request are read after it,
// a few at a time, and kept for some minutes, so a project with hundreds of open pull requests is not asked about each of them on every look.
import { tfsApi } from './tfs.mjs'
import { rosterPeople } from './roster.mjs'

const X = new Map(), RAW = new Map() // by "repository/number": what was read about it ({ at, key, ci, threads, wi }), and where it lives on the server
let ME = { at: 0, base: '', v: null }, filling = false, changed = () => {}
// everyone seen on the open pull requests (their number on the server → their name): the people a reviewer can be chosen from
const PEOPLE = new Map()
// the open drafts: listed apart, as they are not ready for review
let DRAFTS = []
export const azDrafts = () => DRAFTS
export const azPeople = () => [...new Map([...rosterPeople().map((p) => [p.id, p.name]), ...PEOPLE])].map(([id, name]) => ({ id, name })) // everyone in the Azure teams, and whoever else is on a pull request
/** The bridge is told when more is known about the pull requests it already showed. */
export const azInit = (d) => { changed = d.changed }
export const azFresh = () => { X.clear(); ME.at = 0 }
/** Where one listed pull request lives on the server: { root, coll, pid }, or null when it was not listed. */
export const azWhere = (p) => RAW.get(p.rid + '/' + p.id) || null
const J = (r) => { try { return JSON.parse(r.body) } catch { return null } }
const cut = (v, n) => String(v ?? '').replace(/\r/g, '').trim().slice(0, n)
const pool = async (list, n, f) => { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) { const x = list[i++]; await f(x).catch(() => {}) } })) }
/** One read. An older TFS that does not know the version asked for is asked again without it. */
const get = async (a, p, v, root) => { const q = p.includes('?') ? '&' : '?'; let r = await a.call('GET', `${p}${q}api-version=${v}`, null, undefined, root); if (r.status === 400 || r.status === 404) { const r2 = await a.call('GET', p, null, undefined, root); if (r2.status === 200) r = r2 } return r }
/** Why a read was refused, in words that say what to do. */
export const azSay = (s, what = 'Azure DevOps') => [401, 203, 302].includes(s) ? `${what} refused the token. It has expired or was removed: make a new one in Settings, Connections, Azure DevOps.` : s === 403 ? `The token is not allowed to do that. Make a new one with Code (read & write), Work Items (read & write) and Build (read) ticked.` : s === 404 ? `${what} does not know that address. Check the address in Settings, Connections, Azure DevOps.` : `${what} answered ${s}.`
const netSay = (e) => 'Azure DevOps could not be reached: ' + (e?.code || e?.message || 'no answer')

/** Who the token belongs to. Asked at the organisation (or collection), which is one step above the project. */
export async function azWho(a) {
  if (ME.v && ME.base === a.base && Date.now() - ME.at < 3600000) return ME.v
  for (const root of [a.base.replace(/\/[^/]+$/, ''), a.base]) {
    if (!/^https?:\/\/[^/]+/.test(root)) continue
    const r = await a.call('GET', '/_apis/connectionData', null, undefined, root).catch(() => null), u = r?.status === 200 ? J(r)?.authenticatedUser : null
    if (u?.id && !/^aaaaaaaa-aaaa/.test(u.id)) { ME = { at: Date.now(), base: a.base, v: { id: u.id, name: cut(u.providerDisplayName || u.customDisplayName, 80) } }; return ME.v }
  }
  return null
}
const where = (base, d) => { // the pull request's own address on the server, and the organisation (or collection) it belongs to
  let root = ''; try { root = new URL(base).origin + new URL(d.url).pathname } catch { return { root: '', coll: base } }
  const pid = d.repository?.project?.id, i = root.indexOf(pid ? `/${pid}/_apis/` : '/_apis/'); return { root, coll: i < 0 ? base : root.slice(0, i), pid }
}
const sameKey = (d) => [d.lastMergeSourceCommit?.commitId, d.lastMergeTargetCommit?.commitId, (d.reviewers || []).map((r) => r.vote).join('')].join('|')
const real = (t) => !t.isDeleted && (t.comments || []).some((c) => c.commentType !== 'system' && !c.isDeleted)
const said = (t) => (t.comments || []).filter((c) => c.commentType !== 'system' && !c.isDeleted)
const OPEN = new Set(['active', 'pending'])

/** Threads, build result and linked tickets of one pull request. */
async function more(a, d, me) {
  const w = where(a.base, d), id = d.repository.id + '/' + d.pullRequestId, x = { at: Date.now(), key: sameKey(d), ci: 'none', threads: null, wi: [] }; X.set(id, x); if (!w.root) return
  const [th, pol, wi] = await Promise.all([
    get(a, '/threads', '5.0', w.root).catch(() => null),
    w.pid ? get(a, `/_apis/policy/evaluations?artifactId=${encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${w.pid}/${d.pullRequestId}`)}`, '5.0-preview.1', `${w.coll}/${w.pid}`).catch(() => null) : null,
    get(a, '/workitems', '5.0', w.root).catch(() => null)])
  if (th?.status === 200) {
    const l = (J(th)?.value || []).filter(real), act = l.filter((t) => OPEN.has(t.status)), mine = me && d.createdBy?.id === me.id
    x.threads = { total: l.length, active: act.length, awaitingMe: me ? act.filter((t) => { const c = said(t); return c.at(-1)?.author?.id !== me.id && (mine || c.some((q) => q.author?.id === me.id)) }).length : 0 }
  }
  const builds = pol?.status === 200 ? (J(pol)?.value || []).filter((e) => /build/i.test(e.configuration?.type?.displayName || '') && e.configuration?.isEnabled !== false) : []
  if (builds.some((e) => e.status === 'rejected' || e.status === 'broken')) x.ci = 'failed'; else if (builds.some((e) => e.status === 'running')) x.ci = 'running'; else if (builds.length && builds.every((e) => e.status === 'approved')) x.ci = 'passed'
  else if (!builds.length) { // no build rule on the branch: what a build or a check reported on the pull request itself, the newest of each
    const st = await get(a, '/statuses', '5.0-preview.1', w.root).catch(() => null), last = new Map()
    if (st?.status === 200) for (const s of J(st)?.value || []) { const k = (s.context?.genre || '') + '/' + (s.context?.name || ''), o = last.get(k); if (!o || (s.iterationId || 0) > (o.iterationId || 0) || ((s.iterationId || 0) === (o.iterationId || 0) && s.id > o.id)) last.set(k, s) }
    const v = [...last.values()].map((s) => s.state); if (v.some((s) => s === 'failed' || s === 'error')) x.ci = 'failed'; else if (v.includes('pending')) x.ci = 'running'; else if (v.includes('succeeded')) x.ci = 'passed'
  }
  if (wi?.status === 200) x.wi = (J(wi)?.value || []).map((q) => Number(q.id)).filter((n) => n > 0).slice(0, 30)
}
async function fill(a, need, me) {
  if (filling || !need.length) return; filling = true
  // the ones that are yours come first; the screens are told after those, and again when all are read
  try { for (let i = 0; i < need.length; i += 24) { await pool(need.slice(i, i + 24), 6, (d) => more(a, d, me)); if (!i || i + 24 >= need.length) changed() } } finally { filling = false }
}

/** The open pull requests, in the shape the rest of Cortex already reads. */
export async function azDirect() {
  const a = await tfsApi(); if (a.error) return { ok: false, src: 'azure', error: a.configured === false ? 'Pull requests are not connected yet. Add your Azure DevOps address and token in Settings, Connections.' : 'The Azure DevOps address is not set yet. Add it in Settings, Connections.' }
  try {
    const all = []
    for (let skip = 0; skip < 1000; skip += 200) {
      const r = await get(a, `/_apis/git/pullrequests?searchCriteria.status=active&$top=200&$skip=${skip}`, '5.0')
      if (r.status !== 200) { if (!skip) return { ok: false, src: 'azure', error: r.status === 403 || r.status === 401 ? azSay(r.status === 401 ? 401 : 403) : azSay(r.status) }; break }
      const v = J(r)?.value || []; all.push(...v); if (v.length < 200) break
    }
    const me = await azWho(a).catch(() => null), out = [], repos = {}, near = [], far = [], dl = [], now = Date.now(); let drafts = 0; RAW.clear()
    for (const d of all) {
      const rid = d.repository?.id, repo = d.repository?.name || '', id = rid + '/' + d.pullRequestId, w = where(a.base, d); if (!rid) continue; repos[rid] = repo
      for (const u of [d.createdBy, ...(d.reviewers || []).filter((q) => !q.isContainer)]) if (u?.id && u.displayName) PEOPLE.set(u.id, cut(u.displayName, 80))
      if (d.isDraft) { drafts++; dl.push({ id: d.pullRequestId, repo, title: cut(d.title, 300), author: cut(d.createdBy?.displayName, 80), target: String(d.targetRefName || '').replace(/^refs\/heads\//, ''), createdAt: d.creationDate, url: `${w.coll}/${encodeURIComponent(d.repository?.project?.name || '')}/_git/${encodeURIComponent(repo)}/pullrequest/${d.pullRequestId}` }); continue }
      const rv = d.reviewers || [], mine = me ? rv.find((x) => x.id === me.id) : null, x = X.get(id), close = !!mine || (me && d.createdBy?.id === me.id); RAW.set(id, w)
      if (!x || x.key !== sameKey(d) || now - x.at > (close ? 180000 : 900000)) (close ? near : far).push(d)
      out.push({
        id: d.pullRequestId, repo, title: d.title, author: d.createdBy?.displayName, source: String(d.sourceRefName || '').replace(/^refs\/heads\//, ''), target: String(d.targetRefName || '').replace(/^refs\/heads\//, ''),
        reviewers: rv.filter((q) => !q.isContainer).map((q) => ({ name: q.displayName, vote: q.vote || 0, required: !!q.isRequired })),
        myVote: mine?.vote || 0, isMyReview: !!mine, createdAt: d.creationDate, ci: x?.ci || 'none', mergeStatus: d.mergeStatus, threads: x?.threads || null, git: null,
        url: `${w.coll}/${encodeURIComponent(d.repository?.project?.name || '')}/_git/${encodeURIComponent(repo)}/pullrequest/${d.pullRequestId}`, rid, wi: x?.wi || [], review: null, commit: d.lastMergeSourceCommit?.commitId || '',
      })
    }
    DRAFTS = dl
    for (const k of X.keys()) if (!RAW.has(k)) X.delete(k) // merged or closed since
    void fill(a, [...near, ...far], me)
    return { ok: true, src: 'azure', org: null, project: null, me: me?.name || null, syncedAt: new Date().toISOString(), lastRun: { at: new Date().toISOString(), ok: true, error: '' }, repos: Object.values(repos), prs: out, drafts }
  } catch (e) { return { ok: false, src: 'azure', error: netSay(e) } }
}

/** One pull request in full: its description and its comment threads. */
export async function azDirectDetail(p) {
  const a = await tfsApi(), w = RAW.get(p.rid + '/' + p.id); if (a.error || !w?.root) return { description: '', threads: [], activity: [] }
  const [d, th] = await Promise.all([get(a, '', '5.0', w.root).catch(() => null), get(a, '/threads', '5.0', w.root).catch(() => null)])
  const threads = th?.status === 200 ? (J(th)?.value || []).filter(real).map((t) => { const c = said(t), f = t.threadContext
    return { id: Number(t.id) || 0, status: cut(t.status, 20), open: OPEN.has(t.status), file: cut(f?.filePath, 200).replace(/^\//, ''), line: +(f?.rightFileStart?.line || f?.leftFileStart?.line) || 0, by: cut(c[0].author?.displayName, 60), text: cut(c[0].content, 4000), at: Date.parse(t.lastUpdatedDate || t.publishedDate) || 0, replies: c.length - 1, last: c.length > 1 ? { by: cut(c.at(-1).author?.displayName, 60), text: cut(c.at(-1).content, 1500) } : null } })
    .sort((x, y) => Number(y.open) - Number(x.open) || y.at - x.at).slice(0, 80) : []
  // what Azure itself wrote down: votes, pushes, reviewers added, rules met
  const activity = th?.status === 200 ? (J(th)?.value || []).filter((t) => !t.isDeleted && !real(t) && (t.comments || []).length).map((t) => { const c = t.comments[0]; return { kind: cut(t.properties?.CodeReviewThreadType?.$value, 30), by: cut(c.author?.displayName, 60), text: cut(c.content, 200), at: Date.parse(t.publishedDate || c.publishedDate) || 0 } }).filter((x) => x.text).sort((x, y) => y.at - x.at).slice(0, 40) : []
  return { description: d?.status === 200 ? cut(J(d)?.description, 4000) : '', threads, activity }
}

/** For Setup's check: who you are and how many pull requests can be read, or exactly what is missing. */
export async function azCheck() {
  const a = await tfsApi(); if (a.error) return { ok: false, set: false, text: a.configured === false ? '' : 'Add the address of your project.' }
  try {
    ME.at = 0; const me = await azWho(a)
    if (!me) { const r = await a.call('GET', '/_apis/git/pullrequests?$top=1&api-version=5.0').catch(() => null); return { ok: false, set: true, text: r ? azSay(r.status === 200 ? 401 : r.status) : 'Azure DevOps did not answer.' } }
    const r = await get(a, '/_apis/git/pullrequests?searchCriteria.status=active&$top=200', '5.0')
    if (r.status !== 200) return { ok: false, set: true, name: me.name, text: [401, 403].includes(r.status) ? `Signed in as ${me.name}, but the token cannot read pull requests. Make a new one with Code (read & write) ticked.` : `Signed in as ${me.name}, but pull requests could not be read: ` + azSay(r.status) }
    const n = (J(r)?.value || []).length; return { ok: true, set: true, name: me.name, prs: n, text: `Signed in as ${me.name}. ${n >= 200 ? '200 or more' : n} open pull request${n === 1 ? '' : 's'}` }
  } catch (e) { return { ok: false, set: true, text: /certificate/.test(e?.message || '') ? 'Its certificate is not trusted by this computer. If this is your company’s own server, switch on “Trust this server’s own certificate” below.' : netSay(e) } }
}

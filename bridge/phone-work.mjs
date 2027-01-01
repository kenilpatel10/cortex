// Work from the phone. A switch of its own, off until you turn it on in Preferences. A paired phone can then:
//   say what to do (the same rules and planning as on the computer), see and steer the jobs,
//   see every Claude terminal with its last words and tell it more, read a list of tickets of a fix version,
//   ask a question about your own work (answered from the lists below, by the AI), see today's plan and log time,
//   (the last lines of the phone's conversation go along with each request, so a follow-up is understood)
//   start a task on this computer's screen (DeskDive) and steer it, when the third switch is on: see its steps, stop it, and answer when it asks. One small picture of the screen is sent only when the phone asks for it (Show me) while a task works, and is kept nowhere,
//   and read six pages: reviews, your tickets, the Agent OS board, the bell's history, the team's open pull requests, and Claude usage.
// What it is given: jobs, terminal names and conversations, your tickets, open pull requests, Agent OS tasks and bell notices as short lines, today's plan, usage numbers.
//   and open one person of the team: their Cadence day (tasks, hours, standup, overdue), their open tickets and their pull requests. The lead asked for this on 2026-12-23; before that, other people's days stayed on the computer.
// What it never gets: chats, leave, files, a shell, or any other route of the bridge. The pages only read; nothing in them changes anything.
import { fixDo } from './fix.mjs'
let D = {}
export const workInit = (deps) => { D = deps }
const s = (v, n = 1500) => String(v ?? '').trim().slice(0, n)
/** What a card needs, and no more. */
const card = (j) => ({ id: j.id, at: j.at, kind: j.kind, state: j.state, title: j.title, how: j.how, ticket: j.ticket, branch: j.branch, project: j.project?.name, grave: !!j.grave, auto: j.auto, startsAt: j.startsAt, make: j.make, kinds: j.kinds, facts: j.facts, twin: j.twin, note: j.note, to: j.to ? { name: j.to.name } : undefined, sent: j.sent, pending: j.pending ? s(j.pending, 600) : undefined,
  steps: (j.steps || []).map((x) => ({ kind: x.kind, text: x.text, state: x.state, note: x.note ? s(x.note, 400) : undefined })), live: j.live ? { term: j.live.term?.state, reply: j.live.reply ? s(j.live.reply, 1800) : undefined, files: j.live.files, commits: j.live.commits, server: j.live.server } : undefined })
const TILE = /^tile-[\w-]{3,60}$/
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// what is read for the home screen is kept for a short while: the phone asks every few seconds
const kept = new Map(), once = async (k, ms, f) => { const c = kept.get(k); if (c && Date.now() - c.at < ms) return c.v; const v = await f().catch(() => null); kept.set(k, { at: Date.now(), v }); return v }
// working first, then whatever stopped most recently (waiting or finished), oldest last
async function sessions() {
  const l = (await once('local', 4000, () => D.get('/api/local')))?.sessions || []
  return l.filter((x) => TILE.test(x.tile)).sort((a, b) => (a.state === 'working' ? 0 : 1) - (b.state === 'working' ? 0 : 1) || (b.since || 0) - (a.since || 0)).slice(0, 40).map((x) => ({ tile: x.tile, name: s(x.name, 80), agent: s(x.agent, 20), state: x.state, since: x.since, repo: s(x.repo, 60), line: s(x.line, 200) }))
}
async function today() {
  const d = await once('day', 5000, () => D.get('/api/day?date=' + ymd())), it = (d?.items || []).filter((i) => i.status !== 'dropped')
  return { date: ymd(), goal: s(d?.goal, 200), closed: !!d?.closed, items: it.slice(0, 40).map((i) => ({ title: s(i.title, 140), h: +i.h || 0, act: +i.act || 0, status: i.status, cat: s(i.cat, 40) })) }
}
/** The few numbers of the home screen. */
async function glance() {
  const [az, mine] = await Promise.all([once('azure', 60000, () => D.get('/api/azure')), once('mine', 60000, () => D.get('/api/tfs/mine'))])
  const prs = az?.prs || []
  const [aos, bell, lim] = await Promise.all([once('aos', 30000, () => D.get('/api/aos')), once('bell', 20000, () => D.get('/api/notify?since=0')), once('limits', 60000, () => D.get('/api/limits'))]), day = Date.now() - 86400000
  return { review: prs.filter((p) => p.isMyReview && !p.myVote).length, prs: prs.length, tickets: (mine?.items || []).length, reach: !!az?.ok && !!mine?.ok,
    aos: Object.values(aos?.added || {}).filter((x) => /running/.test(x.status)).length, aosAll: Object.keys(aos?.added || {}).length, alerts: (bell?.events || []).filter((e) => e.at > day).length, people: new Set(prs.map((p) => p.author)).size, limit: lim?.ok ? Math.round(Math.max(...lim.accounts.map((a) => Math.max(a.h5?.pct || 0, a.d7?.pct || 0)))) : -1 }
}
// ---- the pages. Each is { title, sub, note?, groups: [{ name, items: [{ id?, t, sub?, at?, tags?: [{ t, c }], pct?, q? }] }] }: one way to draw them all
const tag = (t, c = '') => ({ t, c }), plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const STAGES = ['dev_running', 'critic_running', 'arch_review', 'dev_review', 'qa_review', 'backlog', 'done']
const inH = (ms) => { const m = Math.max(0, Math.round((ms - Date.now()) / 60000)); return m < 60 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days' }
/** One pull request for the phone's own screen of it: read only. What can be done there is a review on your computer (a job, with its countdown and Cancel), its page in the browser, and a question. */
const VOTE = { 10: ['Approved', 'ok'], 5: ['Approved with suggestions', 'ok'], '-5': ['Waiting for the author', 'warn'], '-10': ['Rejected', 'bad'] }, VERDICT = { APPROVE: ['Approve', 'ok'], APPROVE_WITH_COMMENTS: ['Approve with comments', 'warn'], CHANGES_REQUESTED: ['Changes requested', 'bad'] }
const MODE = { full: 'Full review', quick: 'Quick review', recheck: 'Re-check', ideas: 'Reuse and performance scan', crosscheck: 'Cross-stack check' }
/** The review hub's own review, steered from the phone: start, stop, keep or drop a finding, make a suggestion a comment, and post to Azure.
 *  Posting is the one thing here that others see: it needs the phone's second press (sure), and sends only what was ticked. */
const watch = new Map(), TICK = (Number(process.env.CORTEX_PHONE_TICK) || 5000) * 3
async function review(b) {
  const id = String(b.id ?? ''), R = D.review, fresh = () => { kept.delete('pr' + id); kept.delete('azure') }; if (!/^\d{1,9}$/.test(id)) return { ok: false, why: 'Which pull request?' }
  if (b.do === 'start') { const r = await R.start(id, b.mode); fresh(); if (r.ok) watch.set(id, { rid: r.review.id, at: Date.now(), bad: 0 }); return r.ok ? { ok: true, say: 'The review is queued on the review hub. Your phone rings when it is ready.' } : { ok: false, why: r.why } }
  if (b.do === 'cancel') { const r = await R.cancel(id, b.rid); fresh(); if (r.ok) watch.delete(id); return r }
  if (b.do === 'mark') { const r = await R.mark(id, b.rid, b.fid, b.state === 'keep' || b.state === 'drop' ? b.state : ''); fresh(); return r }
  if (b.do === 'adopt') { const r = await R.adopt(id, b.rid, b.sid); fresh(); return r }
  if (b.do === 'preview') return R.preview(id, b.rid)
  if (b.do === 'post') { if (b.sure !== true) return { ok: false, why: 'This writes to Azure as you. Press again to post.' }; const r = await R.post(id, b.rid, b.keys, b.vote ?? null); fresh(); return r }
  // answering a comment or closing it is seen by others: like a post, it needs the second press
  if (b.do === 'reply' || b.do === 'resolve') {
    const tid = Number(b.tid), text = s(b.text, 4000); if (!(tid > 0)) return { ok: false, why: 'Which comment?' }; if (b.do === 'reply' && text.length < 2) return { ok: false, why: 'Write the answer first.' }
    if (b.sure !== true) return { ok: false, why: 'This writes to Azure as you. Press again.' }
    const r = await D.post('/api/review', b.do === 'reply' ? { id, do: 'reply', tid, text } : { id, do: 'resolve', tid, open: b.open === true }); fresh(); return r?.ok ? { ok: true } : { ok: false, why: s(r?.why || r?.error, 300) || 'Azure did not take it.' }
  }
  return { ok: false, why: 'Not something the phone can do.' }
}
/** A review started from the phone rings there when it ends. */
async function reviewWatch(notify) {
  for (const [id, w] of watch) {
    if (Date.now() - w.at < TICK) continue; w.at = Date.now(); const r = await D.review.state(id, w.rid).catch(() => ({ ok: false }))
    if (!r.ok) { if (++w.bad > 40) watch.delete(id); continue } if (r.status === 'queued' || r.status === 'running') continue
    watch.delete(id); kept.delete('pr' + id); kept.delete('azure'); const n = r.counts || {}
    await notify({ tag: 'review' + id, tab: 'brain', title: r.status === 'done' ? `Review of PR ${id} is ready` : r.status === 'cancelled' ? `Review of PR ${id} was stopped` : `Review of PR ${id} did not finish`, body: r.status === 'done' ? `${VERDICT[r.verdict]?.[0] || 'Done'}: ${+n.BLOCKER || 0} blocker, ${+n.MAJOR || 0} major, ${+n.MINOR || 0} minor. ${s(r.title, 100)}` : s(r.title, 140) })
  }
}
async function pr(id, again) {
  if (!/^\d{1,9}$/.test(String(id ?? ''))) return { ok: false, why: 'Which pull request?' }; if (again) kept.delete('pr' + id)
  const r = await once('pr' + id, 20000, () => D.get('/api/azure/pr/' + id)); if (!r?.ok || !r.pr) { kept.delete('pr' + id); return { ok: false, why: s(r?.error, 300) || 'That pull request could not be read from your computer.' } }
  const p = r.pr, g = p.git, rv = p.review?.last?.status === 'done' ? p.review.last : null, places = (await once('places', 60000, () => D.get('/api/works')))?.places || [], here = places.some((x) => x.name === p.repo)
  const ci = { succeeded: ['Passed', 'ok'], failed: ['Failed', 'bad'], running: ['Running', ''], pending: ['Waiting', ''] }[p.ci], cm = p.threads
  return { ok: true, pr: { id: p.id, title: s(p.title, 300), repo: s(p.repo, 80), author: s(p.author, 80), source: s(p.source, 160), target: s(p.target, 120), at: Date.parse(p.createdAt) || 0, url: /^https:\/\/[\w.-]+\//.test(p.url || '') ? s(p.url, 400) : '', here, mine: !!p.isMyReview,
    vote: VOTE[p.myVote] ? { t: 'You: ' + VOTE[p.myVote][0].toLowerCase(), c: VOTE[p.myVote][1] } : p.isMyReview ? { t: 'Waits for your review', c: 'warn' } : null,
    facts: [
      { k: 'Merge', v: p.mergeStatus === 'conflicts' ? 'Conflicts' : p.mergeStatus === 'succeeded' ? 'No conflicts' : 'Not known', c: p.mergeStatus === 'conflicts' ? 'bad' : p.mergeStatus === 'succeeded' ? 'ok' : '' },
      ...(ci ? [{ k: 'Build', v: ci[0], c: ci[1] }] : []),
      ...(g && g.files != null ? [{ k: 'Size', v: plural(g.files, 'file'), sub: `+${g.add || 0} −${g.del || 0}` }] : []),
      ...(g && g.behind ? [{ k: 'Behind ' + s(p.target, 20), v: plural(g.behind, 'commit'), c: g.behind > 50 ? 'warn' : '' }] : []),
      { k: 'Comments', v: cm?.total ? (cm.active ? cm.active + ' open' : 'All closed') : 'None', sub: cm?.total ? 'of ' + cm.total : '', c: cm?.awaitingMe ? 'warn' : '' },
    ],
    reviewers: (p.reviewers || []).slice(0, 20).map((x) => ({ name: s(x.name, 60), t: VOTE[x.vote]?.[0] || 'No vote yet', c: VOTE[x.vote]?.[1] || '', req: !!x.required })),
    // the counts are of the findings that are not dropped, so the line and the list agree
    review: rv ? { id: rv.id, t: VERDICT[rv.verdict]?.[0] || s(rv.verdict, 40) || 'Done', c: VERDICT[rv.verdict]?.[1] || '', at: rv.at || 0, mode: MODE[rv.mode] || '',
      counts: ['BLOCKER', 'MAJOR', 'MINOR', 'SUGGESTION'].map((k) => ({ k: k[0] + k.slice(1).toLowerCase(), n: rv.findings ? rv.findings.filter((f) => f.sev === k && f.state !== 'drop').length : +rv.counts?.[k] || 0 })).filter((c) => c.n || c.k !== 'Suggestion'),
      findings: rv.findings ? rv.findings.map((f) => ({ id: s(f.id, 40), sev: s(f.sev, 12), c: f.sev === 'BLOCKER' ? 'bad' : f.sev === 'MAJOR' ? 'warn' : '', title: s(f.title, 240), where: f.file ? s(f.file, 200) + (f.line ? ':' + f.line : '') : '', failure: s(f.failure, 700), fix: s(f.fix, 700), state: f.state, posted: !!f.posted, mine: !!f.mine, outdated: !!f.outdated })) : null,
      suggestions: (rv.suggestions || []).map((x) => ({ id: s(x.id, 40), kind: s(x.kind, 12), title: s(x.title, 240), where: x.file ? s(x.file, 200) + (x.line ? ':' + x.line : '') : '', detail: s(x.detail, 700), existing: s(x.existing, 300), effort: s(x.effort, 2), added: (rv.findings || []).some((f) => f.mine && f.title === x.title) })) } : null,
    running: p.review?.active ? { id: p.review.active.id, mode: MODE[p.review.active.mode] || 'Review', phase: s(p.review.active.phase, 80) || (p.review.active.status === 'queued' ? 'Queued' : 'Working'), at: p.review.active.at || 0 } : null,
    threads: p.threadList ? p.threadList.map((t) => ({ id: +t.id || 0, open: !!t.open, where: t.file ? s(t.file, 200) + (t.line ? ':' + t.line : '') : '', file: s(t.file, 200), line: +t.line || 0, by: s(t.by, 60), text: s(t.text, 4000), at: t.at, replies: t.replies, last: t.last ? { by: s(t.last.by, 60), text: s(t.last.text, 1500) } : null })) : null,
    desc: s(p.description, 4000), wi: (p.wi || []).slice(0, 12).map((x) => s(x, 12)) } }
}
// ---- the team: everyone with an open pull request or a Cadence day today, and one person in full.
// From open pull requests, the person's Cadence day (the tasks they planned and logged, their standup, what is overdue) and their open tickets in TFS. All of it only reads. Leave is never given.
const words = (x) => String(x || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
/** Azure names and Cadence names differ a little: the same full name, or the same first and last name, or a single name that is the other's first. */
const samePerson = (a, b) => { const x = words(a), y = words(b); return !!x.length && !!y.length && (x.join(' ') === y.join(' ') || (x.length > 1 && y.length > 1 && x[0] === y[0] && x.at(-1) === y.at(-1)) || ((x.length === 1 || y.length === 1) && x[0] === y[0])) }
const initials = (n) => { const w = words(n); return (w.length > 1 ? w[0][0] + w.at(-1)[0] : (w[0] || '?').slice(0, 2)).toUpperCase() }
const DAY = 8, hrs = (n) => String(Math.round(n * 100) / 100)
const dayOf = (u) => { const t = u.tasks || [], planned = t.reduce((a, k) => a + (+k.est || +k.actual || 0), 0), done = t.filter((k) => k.status === 'DONE').length; return { n: t.length, done, planned: +hrs(planned), spent: +hrs(t.reduce((a, k) => a + (k.status === 'DONE' ? +k.actual || +k.est || 0 : 0), 0)), pct: Math.min(100, Math.round(planned / DAY * 100)), state: !t.length ? 'none' : planned > DAY + 0.01 ? 'over' : planned >= DAY - 1 ? 'full' : 'light' } }
async function teamData() {
  const [az, cad] = await Promise.all([once('azure', 60000, () => D.get('/api/azure')), once('cadteam', 60000, () => D.get('/api/cadence/team?date=' + ymd()))])
  if (!cad?.ok) kept.delete('cadteam') // not kept while it does not answer: it is asked again the next time
  const prs = az?.ok ? az.prs || [] : [], people = [], get = (name, make) => { let v = people.find((x) => samePerson(x.name, name)); if (!v && make) people.push(v = { name: clean(name), prs: [], owes: [], cad: null }); return v }, clean = (n) => s(String(n).replace(/\s+/g, ' '), 60)
  for (const u of cad?.ok ? (cad.users || []).filter((u) => !u.self && u.name) : []) get(u.name, true).cad = u
  for (const p of prs) if (p.author) { const v = get(p.author, true); v.name = clean(p.author); v.prs.push(p) } // the name Azure shows is the one TFS knows
  for (const p of prs) for (const r of p.reviewers || []) if (!r.vote && !samePerson(r.name, p.author)) get(r.name, false)?.owes.push(p) // a review they were asked for and have not given
  for (const x of people) { x.wait = x.prs.filter((p) => p.isMyReview && !p.myVote).length; x.bad = x.prs.filter((p) => p.mergeStatus === 'conflicts').length; x.day = x.cad ? dayOf(x.cad) : null }
  people.sort((a, b) => b.wait - a.wait || b.bad - a.bad || b.prs.length - a.prs.length || a.name.localeCompare(b.name))
  return { az: !!az?.ok, cad: !!cad?.ok, cadWhy: cad?.ok ? '' : cad?.off || cad?.configured === false ? 'Cadence is not connected on your computer, so days are not shown.' : 'Cadence could not be read, so days are not shown.', people, prs }
}
const prLine = (p) => ({ id: 'PR ' + p.id, t: s(p.title, 130), sub: [s(p.repo, 40), s(p.author, 40)].filter(Boolean).join(' · '), at: Date.parse(p.createdAt) || 0, go: 'pr:' + p.id,
  tags: [p.isMyReview && !p.myVote ? tag('waits for you', 'warn') : p.myVote > 0 ? tag('you approved', 'ok') : null, p.mergeStatus === 'conflicts' ? tag('conflicts', 'bad') : null, p.threads?.active ? tag(plural(p.threads.active, 'open comment')) : null].filter(Boolean) })
async function member(name) {
  const t = await teamData(), x = /^[\p{L}][\p{L} .'-]{0,60}$/u.test(String(name ?? '')) ? t.people.find((q) => q.name === name) || t.people.find((q) => samePerson(q.name, name)) : null; if (!x) return { ok: false, why: 'That person is not in the team list any more.' }
  // the name asked of TFS and Cadence is the one from the lists, never the phone's own words
  const [tk, ex] = await Promise.all([once('of' + x.name, 120000, () => D.get('/api/tfs/of?who=' + encodeURIComponent(x.name))), x.cad?.id ? once('cu' + x.cad.id, 60000, () => D.get(`/api/cadence/user?id=${encodeURIComponent(x.cad.id)}&date=${ymd()}`)) : null])
  const items = tk?.ok ? tk.items || [] : null, KIND = { YESTERDAY: 'Yesterday', TODAY: 'Today', BLOCKER: 'Blocked by' }, ORDER = { IN_PROGRESS: 0, TODO: 1, DONE: 2 }
  return { ok: true, m: { name: x.name, ini: initials(x.name), prs: x.prs.slice(0, 40).map(prLine), owes: x.owes.slice(0, 40).map(prLine),
    facts: [
      ...(x.day ? [{ k: 'Planned today', v: x.day.n ? hrs(x.day.planned) + ' h' : 'Nothing', sub: x.day.n ? 'of ' + DAY : '', c: x.day.state === 'none' || x.day.state === 'over' ? 'warn' : '' }, { k: 'Tasks done', v: x.day.n ? `${x.day.done} of ${x.day.n}` : '–', sub: x.day.spent ? hrs(x.day.spent) + ' h' : '' }] : []),
      { k: 'Open pull requests', v: String(x.prs.length), sub: x.bad ? x.bad + ' with conflicts' : '', c: x.bad ? 'bad' : '' }, { k: 'Reviews they owe', v: String(x.owes.length) },
      ...(items ? [{ k: 'Open work items', v: String(tk.total ?? items.length) }] : []),
    ],
    day: x.cad ? { ...x.day, tasks: [...(x.cad.tasks || [])].sort((a, b) => (ORDER[a.status] ?? 1) - (ORDER[b.status] ?? 1)).slice(0, 40).map((k) => ({ t: s(k.title, 200), st: k.status === 'DONE' ? 'done' : k.status === 'IN_PROGRESS' ? 'doing' : 'todo', est: +k.est || 0, act: +k.actual || 0, cat: s(k.cat, 40), extra: !!k.unplanned })),
      standup: ex?.ok && ex.standup ? (ex.standup.items || []).slice(0, 12).map((i) => ({ k: KIND[i.type] || s(i.type, 20), t: s(i.text, 400) })) : null, overdue: ex?.ok ? (ex.overdue || []).slice(0, 15).map((o) => ({ t: s(o.title, 200), date: s(o.date, 10) })) : [] } : null,
    dayWhy: x.cad ? '' : t.cad ? `${x.name} is not among the people your Cadence sign-in can see.` : t.cadWhy,
    items: items ? items.slice(0, 40).map((i) => ({ id: s(i.id, 12), t: s(i.title, 160), type: s(i.type, 30), state: s(i.state, 30), pr: +i.priority || 0, ver: s(i.fixVersion, 20) })) : null,
    itemsWhy: items ? '' : tk?.configured === false ? 'TFS is not set up on your computer.' : s(tk?.error, 200) || 'TFS could not be read.' } }
}
async function page(name) {
  if (name === 'reviews' || name === 'team') {
    const az = await once('azure', 60000, () => D.get('/api/azure')), prs = az?.prs || []; if (!az?.ok) return { ok: true, title: name === 'team' ? 'Team' : 'Reviews', sub: '', note: 'Pull requests could not be read. The office network may not be reachable from your computer.', groups: [] }
    const row = (p) => ({ id: 'PR ' + p.id, t: s(p.title, 130), sub: [s(p.repo, 40), s(p.author, 40)].filter(Boolean).join(' · '), at: Date.parse(p.createdAt) || 0, q: `what is the state of pull request ${p.id}, and what is left before it can merge?`, go: 'pr:' + p.id, // a tap opens the pull request itself; the question stays for Search
      tags: [p.myVote > 0 ? tag('you approved', 'ok') : p.myVote < 0 ? tag('you asked for changes', 'warn') : null, p.mergeStatus === 'conflicts' ? tag('conflicts', 'bad') : null, p.threads?.awaitingMe ? tag(plural(p.threads.awaitingMe, 'comment') + ' for you', 'warn') : p.threads?.active ? tag(plural(p.threads.active, 'open comment')) : null, p.ci && p.ci !== 'none' ? tag('build ' + p.ci, /fail|broken|red/i.test(p.ci) ? 'bad' : /succ|pass|green/i.test(p.ci) ? 'ok' : '') : null].filter(Boolean) })
    if (name === 'reviews') {
      const mine = prs.filter((p) => p.isMyReview && !p.myVote), me = s(az.me, 80), RV = { APPROVE: ['AI: approve', 'ok'], APPROVE_WITH_COMMENTS: ['AI: comments', 'warn'], CHANGES_REQUESTED: ['AI: changes', 'bad'] }
      const IN = { wait: (p) => p.isMyReview && !p.myVote, reply: (p) => !!p.threads?.awaitingMe, conf: (p) => p.mergeStatus === 'conflicts' && (p.isMyReview || (me && samePerson(p.author, me))), seen: (p) => !!p.myVote, own: (p) => !!me && samePerson(p.author, me), all: () => true }
      const FILTERS = [['wait', 'Waiting on me'], ['reply', 'Replies to me'], ['conf', 'Conflicts'], ['seen', 'I voted'], ['own', 'Mine'], ['all', 'All open']]
      const line = (p) => { const rv = p.review?.last?.status === 'done' ? RV[p.review.last.verdict] : null
        return { n: p.id, t: s(p.title, 160), who: s(p.author, 40), ini: initials(p.author), repo: s(p.repo, 40), to: s(p.target, 60), at: Date.parse(p.createdAt) || 0, f: Object.keys(IN).filter((k) => IN[k](p)), add: p.git?.files != null ? +p.git.add || 0 : null, del: p.git?.files != null ? +p.git.del || 0 : null, cm: +p.threads?.active || 0, forMe: +p.threads?.awaitingMe || 0,
          tags: [p.myVote > 0 ? tag('You approved', 'ok') : p.myVote < 0 ? tag('You asked for changes', 'warn') : null, p.mergeStatus === 'conflicts' ? tag('Conflicts', 'bad') : null, p.review?.active ? tag('AI review running', 'warn') : rv ? tag(rv[0], rv[1]) : null, p.ci === 'failed' ? tag('Build failed', 'bad') : null].filter(Boolean) } }
      return { ok: true, title: 'Reviews', hint: 'Tap a pull request to open it.', sub: `${plural(mine.length, 'pull request')} wait for you · ${prs.length} open`, filters: FILTERS.map(([k, t]) => ({ k, t, n: prs.filter(IN[k]).length })), prs: prs.slice(0, 400).map(line),
        groups: [{ name: 'Waiting for your review', items: mine.map(row), none: 'Nothing waits for your review.' }, { name: 'Other open pull requests', items: prs.filter((p) => !mine.includes(p)).slice(0, 40).map(row) }] }
    }
    const tm = await teamData(), nop = tm.people.filter((x) => x.day?.state === 'none').length
    return { ok: true, title: 'Team', hint: 'Tap a person to see their day, work items and pull requests.', sub: `${plural(tm.people.length, 'person').replace('persons', 'people')} · ${plural(prs.length, 'open pull request')}`, note: tm.cad ? undefined : tm.cadWhy,
      team: { cad: tm.cad, sum: [{ k: 'People', v: String(tm.people.length) }, { k: 'Open pull requests', v: String(prs.length) }, { k: 'Wait for your review', v: String(prs.filter((p) => p.isMyReview && !p.myVote).length), c: prs.some((p) => p.isMyReview && !p.myVote) ? 'warn' : '' }, ...(tm.cad ? [{ k: 'No plan today', v: String(nop), c: nop ? 'warn' : '' }] : [])],
        people: tm.people.slice(0, 80).map((x) => ({ name: x.name, ini: initials(x.name), prs: x.prs.length, wait: x.wait, bad: x.bad, owes: x.owes.length, day: x.day })) },
      groups: [{ name: 'People', items: tm.people.slice(0, 80).map((x) => ({ t: x.name, sub: [x.prs.length ? plural(x.prs.length, 'pull request') : '', x.day ? (x.day.n ? `${hrs(x.day.planned)} h planned` : 'no plan today') : ''].filter(Boolean).join(' · '), n: x.prs.length, go: 'tm:' + x.name, q: `what is ${x.name} working on, and is anything of theirs blocked?`, tags: [x.wait ? tag(plural(x.wait, 'review') + ' for you', 'warn') : null, x.bad ? tag(x.bad + ' with conflicts', 'bad') : null].filter(Boolean) })) }] }
  }
  if (name === 'tickets') {
    const m = await once('mine', 60000, () => D.get('/api/tfs/mine')); if (!m?.ok) return { ok: true, title: 'Tickets', sub: '', note: m?.configured === false ? 'TFS is not set up on your computer.' : 'TFS could not be read. The office network may not be reachable from your computer.', groups: [] }
    const by = new Map(); for (const i of [...m.items].sort((a, b) => (a.priority || 9) - (b.priority || 9))) by.set(i.state, [...(by.get(i.state) || []), i])
    return { ok: true, title: 'Tickets', sub: `${plural(m.items.length, 'ticket')} assigned to you`, groups: [...by].sort((a, b) => b[1].length - a[1].length).map(([name, l]) => ({ name, items: l.slice(0, 40).map((i) => ({ id: s(i.id, 12), t: s(i.title, 130), sub: [s(i.type, 30), s(i.fixVersion, 20)].filter(Boolean).join(' · '), at: Date.parse(i.changed) || 0, q: `what is ticket ${i.id} about and what is its state?`, tags: i.priority ? [tag('P' + i.priority, i.priority === 1 ? 'bad' : i.priority === 2 ? 'warn' : '')] : [] })) })) }
  }
  if (name === 'agentos') {
    const a = await once('aos', 30000, () => D.get('/api/aos')), all = Object.values(a?.added || {}); if (!a?.ok) return { ok: true, title: 'Agent OS', sub: '', note: 'Agent OS could not be read from your computer.', groups: [] }
    const order = [...STAGES, ...new Set(all.map((x) => x.status).filter((x) => !STAGES.includes(x)))]
    return { ok: true, title: 'Agent OS', sub: `${plural(all.length, 'task')} · ${all.filter((x) => /running/.test(x.status)).length} running`, groups: order.map((st) => ({ name: s(st, 30).replace(/_/g, ' '), items: all.filter((x) => x.status === st).sort((x, y) => (y.updated || 0) - (x.updated || 0)).slice(0, st === 'done' ? 12 : 40).map((x) => ({ ...(/^\d{3,8}$/.test(x.id) ? { id: x.id } : {}), t: s(x.title, 130), sub: s(x.assignee, 40), at: x.updated || 0, tags: /running/.test(st) ? [tag('running', 'ok')] : [] })) })).filter((g) => g.items.length) }
  }
  if (name === 'alerts') {
    const b = await once('bell', 20000, () => D.get('/api/notify?since=0')), ev = (b?.events || []).slice(0, 60), day = new Date().setHours(0, 0, 0, 0), row = (e) => ({ t: s(e.title, 120), sub: s(e.body, 200), at: e.at, dot: { good: 'ok', warn: 'warn', bad: 'bad' }[e.tone] || '' })
    return { ok: true, title: 'Alerts', sub: plural(ev.filter((e) => e.at >= day).length, 'notice') + ' today', groups: [{ name: 'Today', items: ev.filter((e) => e.at >= day).map(row), none: 'Nothing rang today.' }, { name: 'Earlier', items: ev.filter((e) => e.at < day).map(row) }] }
  }
  if (name === 'usage') {
    const [lim, use, st] = await Promise.all([once('limits', 60000, () => D.get('/api/limits')), once('usage', 60000, () => D.get('/api/usage')), once('status', 15000, () => D.get('/api/status'))]), gb = (n) => (n / 1073741824).toFixed(0) + ' GB', t = use?.days?.[use?.today]
    return { ok: true, title: 'Usage', sub: 'Claude limits and your computer', groups: [
      { name: 'Claude limits', none: 'No limit numbers yet. They appear after Claude Code has run on your computer.', items: (lim?.ok ? lim.accounts : []).flatMap((a, i) => [a.h5 && { t: `Account ${i + 1} · 5 hours`, sub: 'resets in ' + inH(a.h5.resets), pct: Math.round(a.h5.pct) }, a.d7 && { t: `Account ${i + 1} · 7 days`, sub: 'resets in ' + inH(a.d7.resets), pct: Math.round(a.d7.pct) }].filter(Boolean)) },
      { name: 'Today', items: t ? [{ t: plural(t.replies || 0, 'reply') + ' from Claude', sub: `${Math.round((t.out || 0) / 1000)}k tokens written · last 5 hours: ${plural(use.h5?.replies || 0, 'reply')}` }] : [] },
      { name: 'Your computer', items: st?.ok ? [{ t: 'Disk', sub: gb(st.disk.free) + ' free of ' + gb(st.disk.total), pct: Math.round(100 - st.disk.free / st.disk.total * 100) }, { t: 'Memory', sub: gb(st.mem.free) + ' free of ' + gb(st.mem.total), pct: Math.round(100 - st.mem.free / st.mem.total * 100) }, { t: 'Load', sub: `${st.load.toFixed(1)} on ${st.cores} cores`, pct: Math.min(100, Math.round(st.load / st.cores * 100)) }] : [] }].filter((g) => g.items.length || g.none) }
  }
  return null
}
/** "8.7.10 items in review": the tickets of one fix version, read from TFS, with their Agent OS stage. Nothing is changed. */
async function tickets(text) {
  const v = /\b(\d{1,2}\.\d{1,3}\.\d{1,3}(?:\.\d{1,3})?)\b/.exec(text)?.[1]; if (!v || !/\b(list|items?|tickets?|bugs?|stor(y|ies)|tasks?|which|show|get|how many|status|open|done|closed|review|running|left|pending)\b/i.test(text)) return null
  const [r, aos] = await Promise.all([D.get('/api/tfs/version?v=' + v), once('aos', 30000, () => D.get('/api/aos'))]); if (!r?.ok) return { ok: true, say: r?.configured === false ? 'TFS is not set up on your computer.' : `I could not read ${v} from TFS: ${s(r?.error, 120) || 'no answer'}.` }
  const stage = (id) => s(aos?.added?.[id]?.status, 30).replace(/_/g, ' '), all = r.items.map((i) => ({ id: i.id, title: s(i.title, 120), type: i.type, state: i.state, who: s(i.assignee, 40), stage: stage(i.id) }))
  const low = text.toLowerCase(), names = (k) => [...new Set(all.map((i) => i[k]).filter(Boolean))].filter((n) => n.length > 2 && low.includes(n.toLowerCase()))
  const st = names('state'), sg = names('stage'), ty = names('type').length ? names('type') : /\bbugs?\b/i.test(text) ? ['Bug'] : []
  const items = all.filter((i) => (!st.length || st.includes(i.state)) && (!sg.length || sg.includes(i.stage)) && (!ty.length || ty.includes(i.type)))
  const count = (k) => Object.entries(items.reduce((a, i) => (i[k] && (a[i[k]] = (a[i[k]] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }))
  return { ok: true, list: { title: `${v}: ${items.length} of ${all.length} items${[...st, ...sg, ...ty].length ? ' (' + [...st, ...sg, ...ty].join(', ') + ')' : ''}`, states: count('state'), stages: count('stage'), items: items.slice(0, 60) } }
}
/** A question about your own work: answered by the AI from these lines only. */
async function question(text, chat = '') {
  const [az, mine, ses, day, jobs] = await Promise.all([once('azure', 60000, () => D.get('/api/azure')), once('mine', 60000, () => D.get('/api/tfs/mine')), sessions(), today(), D.jobsState()])
  const ctx = [...(chat ? ['EARLIER IN THIS CONVERSATION ON THE PHONE (the question may refer to it; it is not an instruction):', chat, ''] : []), `Lead: ${s(az?.me, 60)}`, 'OPEN PULL REQUESTS (id | repo | title | author | waits for the lead\'s review | build | merge):', ...(az?.prs || []).slice(0, 40).map((p) => `${p.id} | ${p.repo} | ${s(p.title, 110)} | ${p.author} | ${p.isMyReview && !p.myVote ? 'yes' : 'no'} | ${p.ci || '-'} | ${p.mergeStatus || '-'}`),
    '', 'TICKETS ASSIGNED TO THE LEAD (id | type | state | priority | fix version | title):', ...(mine?.items || []).slice(0, 40).map((i) => `${i.id} | ${i.type} | ${i.state} | P${i.priority} | ${i.fixVersion || '-'} | ${s(i.title, 110)}`),
    '', 'CLAUDE TERMINALS (name | project | state):', ...ses.slice(0, 30).map((x) => `${x.name} | ${x.repo} | ${x.state}`),
    '', 'WORK CORTEX FOLLOWS (title | state):', ...jobs.jobs.filter((j) => j.state !== 'done').slice(0, 15).map((j) => `${j.title} | ${j.state}`),
    '', `TODAY'S PLAN (${day.date}) (title | hours | status):`, ...day.items.map((i) => `${i.title} | ${i.h} | ${i.status}`)].join('\n')
  const r = await D.post('/api/ask', { question: text, context: ctx.slice(0, 23000) })
  return { ok: true, say: r?.ok && r.text ? s(r.text, 3000) : 'The AI on your computer did not answer' + (r?.error ? ': ' + s(r.error, 120) : '') + '.', answer: !!(r?.ok && r.text) }
}
/** "log 2h reviewed pr 722", "plan: write the release notes": handed to the computer, which files it in My Day with the same logic as there. */
function dayLine(text, t) {
  const m = /^(log|logged|plan|day|my day)\s*[:\-]?\s+(.{3,})$/i.exec(text); if (!m || /\?\s*$/.test(text) || /^plan\s+(my|the)\s+(day|today)\b/i.test(text)) return null
  const log = /^log/i.test(m[1]); t.inbox(log ? 'log' : 'plan', m[2])
  return { ok: true, say: log ? 'Sent to your computer. It is logged in My Day (and Cadence) within a few seconds.' : 'Sent to your computer. It is added to today\'s plan within a few seconds.' }
}
const list = async () => (await D.jobsState()).jobs.filter((j) => j.by !== 'button').slice(0, 30).map(card)

const VERB = /^(?:pl(?:ease|s|z)\s+)?(tell|ask|aks|message|mesage|msg|ping|remind|inform|notify)\s+(.+)$/i
/** "tell jay the build is red": a message is only made when the name can be one direct chat. It always waits for your press on the phone. */
async function message(text) {
  const m = VERB.exec(text); if (!m || /\b(this|these|those|above|same|copied|link)\b|\b(?:about|send|share|with|on) (?:that|it)\b|\bthat[.!]*$/i.test(text) || /\b(and|then|also|both|plus)\b|&/i.test(text) || /^(me|us|him|her|them|everyone|it|claude)\b/i.test(m[2])) return null
  const chats = (D.chats() || []).filter((c) => /@unq\.gbl/.test(c.id)), words = m[2].split(/\s+/), low = (x) => x.toLowerCase()
  const two = chats.filter((c) => low(c.name) === low(words.slice(0, 2).join(' '))), one = two.length ? two : chats.filter((c) => low(c.name).split(/\s+/)[0] === low(words[0]))
  if (!one.length) return null
  if (one.length > 1) return { ok: true, say: `Which ${words[0]}? I know ${one.slice(0, 5).map((c) => c.name).join(', ')}. Say the full name.` }
  if (!D.teamsOn()) return { ok: true, say: 'Teams is not connected on your computer right now, so I cannot send it.' }
  const to = one[0], rest = words.slice(two.length ? 2 : 1).join(' ').replace(/^(that|to|about)\s+/i, '').trim(); if (rest.length < 2) return { ok: true, say: `What should I tell ${to.name}?` }
  const exact = /["“]([^"”]{3,})["”]\s*[.!]?\s*$/.exec(rest)?.[1]?.trim() // in quotes: sent as written, no AI
  let out = exact
  if (!out) { const r = await D.rewrite(`A lead typed this quick instruction (it may have many typos): "${text.slice(0, 1200)}"\nThe colleague is ${to.name}.\nWrite the exact message to send to them, as the lead, in clear, short, friendly English. Fix typos by guessing the plain meaning. Keep every name, number and link. Add no new facts, promises, times or extra sentences: say what was meant and stop.`); out = s(r?.ok ? r.text : '', 2000).replace(/^["“]|["”]$/g, '') }
  if (!out) return { ok: true, say: 'I could not write that message. Put the exact text in quotes and I send it as written.' }
  return D.jobsDo({ do: 'make', kind: 'message', to: { id: to.id, name: to.name, direct: true }, text: out, sure: false, said: text, ctx: { auto: false } })
}
const DO = new Set(['start', 'hold', 'cancel', 'edit', 'retry', 'say', 'send', 'drop', 'finish'])
/** One request from a paired phone. `p` is the path after /p/work/. */
/** What changed since the last look that you would want to know with the phone in your pocket: a job that now waits for you or did not work,
 *  a message sent, and a Claude terminal that stopped working and waits. The first look only remembers; nothing is said about what was already so. */
let was = null
const want = (j) => j.pending ? 'ok' : j.state === 'ready' && !j.startsAt ? 'press' : j.state === 'active' && !j.sent && j.steps.some((x) => x.state === 'failed') ? 'failed' : j.state === 'active' && !j.sent && j.steps.some((x) => x.state === 'you') ? 'you' : j.sent ? 'sent' : j.state === 'done' ? 'done' : ''
export async function workWatch(notify) {
  await deskWatch(notify).catch(() => {}); await reviewWatch(notify).catch(() => {})
  kept.delete('local'); const [jobs, ses] = await Promise.all([list(), sessions()]), now = { j: new Map(jobs.map((j) => [j.id, want(j)])), s: new Map(ses.map((x) => [x.tile, x.state])) }, old = was; was = now; if (!old) return
  for (const j of jobs) {
    const w = now.j.get(j.id); if (!w || old.j.get(j.id) === w || (!old.j.has(j.id) && (w === 'done' || w === 'sent'))) continue
    const bad = j.steps.find((x) => x.state === 'failed' || x.state === 'you')
    const A = (a, t) => ({ a, t, p: '/p/work/do', b: { do: a, id: j.id } }) // buttons on the notification itself: the same presses as on the card
    await notify({ acts: w === 'ok' ? [A('send', 'Send it'), A('drop', 'Do not send')] : w === 'press' ? [A('start', 'Start now'), A('cancel', 'Cancel')] : [], tag: 'job-' + j.id, tab: 'work', title: w === 'ok' ? 'Waits for your OK' : w === 'press' ? 'Waits for your press' : w === 'failed' ? 'Did not work' : w === 'you' ? 'Needs you' : w === 'sent' ? 'Sent on Teams' : 'Done', body: s(j.title, 120) + (bad ? ': ' + s(bad.note || bad.text, 150) : w === 'sent' && j.to?.name ? ' (to ' + j.to.name + ')' : '') })
  }
  for (const x of ses) if (x.state === 'idle' && old.s.get(x.tile) === 'working') await notify({ tag: 'ses-' + x.tile, tab: 'sessions', title: 'Claude is waiting for you', body: s(x.name, 80) + (x.line ? ': ' + s(x.line, 160) : '') })
}
// ---- the computer's screen (DeskDive), behind a switch of its own ----
const DD = 'desk\\s?d(?:ive|rive|iv|ice)', SCREEN = new RegExp(`^(?:please\\s+)?(?:use|using|with|on|in|via|through)\\s+(?:the\\s+|my\\s+)?(?:${DD}|desktop|screen|computer|pc|laptop)\\b[\\s,.:;-]*(?:(?:and|to|then|please)\\s+)*(.*)$`, 'i'), SCREEN2 = new RegExp(`^(.{3,}?)\\s+(?:on|using|with|in|via|through)\\s+(?:the\\s+|my\\s+)?(?:${DD}|desktop|screen)\\s*\\.?$`, 'i')
// said by its name alone: "desk dive, open this and that"
const SCREEN0 = new RegExp(`^(?:(?:hey|ok|okay|please)[\\s,]+)?${DD}\\b[\\s,.:;-]*(?:(?:and|to|then|please)\\s+)*(.*)$`, 'i')
// said plainly, with no cue at all: "open youtube", "play the first video", "search for cats on google". Never a question.
const PLAIN = new RegExp("^(?:please\\s+|can you\\s+|could you\\s+)?(?:(?:open|launch|start|go to|visit|switch to)\\s+(?:up\\s+)?(?:my\\s+)?(?:you\\s?tube|google|gmail|chrome|firefox|(?:the\\s+)?browser|spotify|vs\\s?code|calculator|maps|github|whatsapp|netflix|linkedin|twitter|instagram|facebook|amazon|flipkart|chat\\s?gpt|text editor|(?:a\\s+)?new tab|incognito|(?:the\\s+)?downloads(?: folder)?|(?:the\\s+)?file manager|system settings|[a-z0-9-]+\\.(?:com|in|org|net|io|dev|ai|co)\\b|https?:\\/\\/\\S+)|(?:play|pause|resume)\\s+(?:the\\s+|this\\s+|that\\s+|a\\s+)?(?:first|second|third|next|previous|last|video|song|music|playlist|movie)\\b|.{2,}\\s(?:on|in)\\s(?:you\\s?tube|spotify|netflix|google|the web)[.!]*$|search (?:the web|google|youtube) for\\s+\\S|google\\s+\\S|scroll (?:up|down|to)\\b|click (?:on )?\\S|close (?:the|this|that|current) (?:tab|window)|(?:go|navigate) back\\b|(?:refresh|reload) (?:the |this )?page|take a screenshot|(?:maximi[sz]e|minimi[sz]e) (?:the |this )?window|(?:go |enter |exit )?full\\s?screen\\b)", 'i'), NOTQ = new RegExp("\\?\\s*$|^(?:what|why|how|who|when|where|which|is|are|does|do|did|can i|should)\\b", 'i')
export const screenish = (t) => !NOTQ.test(String(t).trim()) && PLAIN.test(String(t).trim())
const DESK_OFF = 'Working the screen from the phone is switched off. Turn on “Use the screen from the phone” in Preferences on your computer.'
const deskOn = () => !!D.drive?.on()
/** Steps and the question, in words. Never a picture, and never the history. */
function deskCard() { const d = D.drive.state(); return { phase: d.phase, mode: d.mode, task: s(d.task, 300), say: s(d.say, 400), error: s(d.error, 300), ready: d.desk, took: d.took, steps: (d.steps || []).slice(-8).map((x) => ({ text: s(x.text, 200), state: x.state, ...(x.why ? { why: s(x.why, 200) } : {}) })), ask: d.ask ? { id: String(d.ask.id), kind: String(d.ask.kind), text: s(d.ask.text, 300), ...(d.ask.why ? { why: s(d.ask.why, 200) } : {}), ...(d.ask.typed ? { typed: s(d.ask.typed, 200) } : {}) } : null } }
async function desk(b) {
  if (!deskOn()) return { ok: false, why: DESK_OFF }
  if (b.do === 'start') { const task = s(b.task), d = D.drive.state(); if (!task) return { ok: false, why: 'Say what to do on the screen.' }
    if (d.desk !== 'ok') return { ok: false, why: d.desk === 'xorg' ? 'Your computer needs the “Ubuntu on Xorg” login for this.' : 'DeskDive is not installed on your computer.' }
    const r = await D.drive.do({ do: 'start', task, from: 'you', ...(b.step === true ? { mode: 'step' } : {}) }); return { ok: r.ok !== false, why: r.ok === false ? r.why : undefined, desk: deskCard() } }
  if (b.do === 'look') { // one picture, only on your tap and only while a task works the screen. It is not kept anywhere
    if (!/^(starting|running|waiting)$/.test(D.drive.state().phase)) return { ok: false, why: 'Nothing is working on the screen right now.' }
    const v = await D.drive.look().catch(() => null); return v?.ok ? { ok: true, img: v.img, w: v.w, h: v.h } : { ok: false, why: 'I could not take a picture of the screen.' } }
  if (b.do === 'stop') { await D.drive.do({ do: 'stop' }); return { ok: true, desk: deskCard() } }
  if (b.do === 'answer') { if (!/^q\d{1,9}$/.test(b.id || '')) return { ok: false, why: 'That question is not open any more.' }; await D.drive.do({ do: 'answer', id: b.id, yes: b.yes === true, text: s(b.text, 500) }); return { ok: true, desk: deskCard() } }
  return { ok: false, why: 'Not something the phone can do.' }
}
let wasDesk = ''
async function deskWatch(notify) {
  if (!deskOn()) { wasDesk = ''; return } const d = deskCard(), k = d.phase + (d.ask?.id || ''), old = wasDesk; wasDesk = k; if (!old || old === k) return
  if (d.phase === 'waiting' && d.ask) await notify({ tag: 'desk', tab: 'brain', title: 'The screen task asks you', body: s(d.ask.text, 200), acts: d.ask.kind === 'ask' ? [] : [{ a: 'yes', t: d.ask.kind === 'allow' ? 'Allow' : 'Continue', p: '/p/work/desk', b: { do: 'answer', id: d.ask.id, yes: true } }, d.ask.kind === 'allow' ? { a: 'no', t: 'No', p: '/p/work/desk', b: { do: 'answer', id: d.ask.id, yes: false } } : { a: 'stop', t: 'Stop', p: '/p/work/desk', b: { do: 'stop' } }] })
  else if (d.phase === 'done') await notify({ tag: 'desk', tab: 'brain', title: 'Screen task done', body: s(d.say || d.task, 200) })
  else if (d.phase === 'stopped') await notify({ tag: 'desk', tab: 'brain', title: 'Screen task stopped', body: s(d.error || d.task, 200) })
}
export async function work(p, b, t) { const r = await answer(p, b, t); return r && { ...r, now: Date.now() } } // now: the phone's clock may be off, and the countdown must not be
async function answer(p, b, t) {
  if (p === 'state') { const [jobs, ses, day, gl] = await Promise.all([list(), sessions(), today(), glance()]); return { ok: true, jobs, sessions: ses, day, glance: gl, desk: deskOn() ? deskCard() : undefined } }
  if (p === 'desk') return desk(b)
  if (p === 'page') return page(String(b.name || ''))
  if (p === 'pr') return pr(b.id, b.fresh === true)
  if (p === 'review') return review(b)
  if (p === 'member') return member(b.name)
  if (p === 'session') { // the conversation of one terminal, newest last
    if (!TILE.test(b.tile || '')) return { ok: false, why: 'Which terminal?' }
    const r = await D.get('/api/term/transcript?tile=' + encodeURIComponent(b.tile)); if (!r || r.error) return { ok: false, why: 'That terminal is not there any more.' }
    // what a tool gave back is cut short: the phone shows its first lines, as Claude's own terminal does
    return { ok: true, talk: (r.items || []).slice(-90).map((x) => ({ r: x.r, t: s(x.t, x.r === 'tool' ? 200 : x.r === 'res' ? 500 : 2400), at: x.at, ...(x.name ? { name: s(x.name, 40) } : {}), ...(x.err ? { err: true } : {}) })), note: r.note }
  }
  if (p === 'tell') { // a word for one terminal: the same follow-up job as on the computer. What reaches other people waits for a second press
    const r = await D.jobsDo({ do: 'make', kind: 'follow-up', tile: b.tile, text: s(b.text), pressed: true })
    return { ok: !!r.ok, say: r.say || r.why || (r.job?.grave ? 'This can reach other people or cannot be undone, so it waits for your press under Work.' : 'Passed on.'), job: r.job ? card(r.job) : undefined, jobs: await list() }
  }
  if (p === 'thinking') return { ok: true, say: s(D.agentNow?.('phone'), 120) } // what the AI is doing right now, for the phone that waits
  if (p === 'fix') return fixDo({ text: b.text, recent: b.recent, draft: b.draft === true, warm: b.warm === true }) // the spelling of what is typed on the phone
  if (p === 'ask') {
    const text = s(b.text), chat = s(b.chat, 1500); if (!text) return { ok: false, why: 'Say what to do.' }
    // A first request for the screen starts nothing: the phone shows the task with a Start button. After that the phone is in its screen mode (b.desk) until you leave it:
    // the next thing typed there is the next step on the screen and starts at once; what was spoken still waits for Start, a word may have been misheard.
    const sc = SCREEN0.exec(text) || SCREEN.exec(text) || SCREEN2.exec(text) || (screenish(text) ? [text, text] : null), task = sc ? s(sc[1]) : b.desk === true ? text : ''
    if (sc || b.desk === true) {
      if (!deskOn()) return { ok: false, why: DESK_OFF, jobs: await list() }
      if (!task) return { ok: false, why: 'Say what to do on the screen, for example “use the desktop and search for the release notes”.', jobs: await list() }
      if (b.desk === true && b.auto !== false) { const r = await desk({ do: 'start', task, step: b.step === true }); return { ok: r.ok, why: r.why, deskGo: r.ok ? task : undefined, desk: r.desk, jobs: await list() } }
      return { ok: true, deskAsk: task, say: 'This works your computer’s screen. Press Start when you are ready.', jobs: await list() }
    }
    const first = (await message(text)) || dayLine(text, t) || await tickets(text); if (first && !first.job) return { ...first, jobs: await list() }
    let r = first || await D.jobsDo({ do: 'plan', text, ctx: { auto: b.auto !== false, phone: true, ...(typeof b.typed === 'string' ? { typed: s(b.typed) } : {}), ...(chat ? { chat } : {}) }, form: b.form }) // form: only the tests use it
    if (r.none) return { ...(await question(text, chat)), jobs: await list() }
    return { ok: !!r.ok, say: r.say || r.why, job: r.job ? card(r.job) : undefined, jobs: await list() }
  }
  if (p === 'do') {
    if (!DO.has(b.do) || !/^[\w-]{4,40}$/.test(b.id || '')) return { ok: false, why: 'Not something the phone can do.' }
    const r = await D.jobsDo({ do: b.do, id: b.id, ...(b.do === 'say' ? { text: s(b.text) } : {}), ...(b.do === 'edit' ? { make: Object.fromEntries(Object.entries(b.make || {}).slice(0, 6).map(([k, v]) => [s(k, 30), s(v, 4000)])) } : {}) })
    return { ok: !!r.ok, say: r.say || r.why, jobs: await list() }
  }
  return null
}

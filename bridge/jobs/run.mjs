// Doing a job's steps in order, and following it afterwards.
import { open, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { change, D, exists, HOME, jobs, KEEP, pub, save, step, tell } from './core.mjs'
import { g, self, send, terms } from './local.mjs'
import { STEPS } from './steps/index.mjs'
import { KINDS } from './kinds/index.mjs'
import { answers, mine, serverOff } from './steps/server.mjs'
import { reviewLines, reviewWords } from './kinds/pr-review.mjs'

const OVER = ['done', 'failed', 'cancelled', 'interrupted'], stage = (s) => String(s || '').replace(/^pmg/, 'product').replace(/^arch/, 'architecture').replace(/^qa/, 'QA').replace(/_/g, ' ')

/** A new job, waiting. With `auto` it starts by itself after that many milliseconds, unless you press Wait or Cancel. */
export function add(x) {
  const j = { id: 'j' + Date.now().toString(36), at: Date.now(), state: 'ready', live: {}, ...x }
  if (j.auto) { j.startsAt = Date.now() + j.auto; setTimeout(() => { if (j.state === 'ready' && j.startsAt) void run(j) }, j.auto) }
  jobs.unshift(j); while (jobs.length > KEEP) { const i = jobs.findLastIndex((x) => x.state === 'gone' || x.state === 'done'); jobs.splice(i < 0 ? jobs.length - 1 : i, 1) } change(); return pub().find((v) => v.id === j.id)
}
/** A job made by your own press on a button: the press is the go-ahead, so it runs at once. */
export function startNow(id) { const j = jobs.find((x) => x.id === id); if (j && j.state === 'ready') void run(j) }
/** A further instruction that reaches others (push, merge): it waits for your press. */
export function hold(j, text) { j.pending = text; change(); return j }
/** A server needs the branch's files: work that was only looking gets its folder first. */
export const serverSteps = (j) => { if (!j.view) return [step('server', 'Start the local server')]; delete j.view; delete j.folder; j.wantServer = true; return [step('folder', `Get the code of ${j.branch}`), step('server', 'Start the local server')] }
export const more = (j, s) => { for (const x of s) { const o = j.steps.findIndex((y) => y.kind === x.kind); if (o >= 0) j.steps.splice(o, 1); j.steps.push(x) } }

export async function run(j) {
  if (j.state === 'running') return; j.state = 'running'; delete j.startsAt; change(); const late = []
  const one = async (s) => { s.state = 'run'; s.note = ''; change(); try { const note = await STEPS[s.kind].run(j, s); if (s.state === 'run') s.state = 'done'; s.note = note || '' } catch (e) { s.state = 'failed'; s.note = String(e.message || e).slice(0, 300) } change() }
  for (const s of [...j.steps]) {
    if (s.state === 'done' || s.state === 'you') continue
    if (j.state !== 'running') break
    if (STEPS[s.kind].late) { const p = one(s); late.push(p); await Promise.race([p, (async () => { while (!j.server && s.state === 'run') await new Promise((r) => setTimeout(r, 200)) })()]); continue }
    await one(s); if (s.state === 'failed' && STEPS[s.kind].stops) break
  }
  await Promise.all(late)
  // a kind with nothing to follow is finished once every step is done; a failed step keeps it open, for Try again
  if (j.state === 'running') j.state = KINDS.find((k) => k.name === j.kind)?.follow === false && j.steps.every((s) => s.state === 'done') ? 'done' : 'active'; change(); D.fresh(); void watch()
}
/** A further instruction for work already going: to its Claude, or a new Claude when that one was closed. */
export async function say(j, text) {
  const t = String(text || '').trim().slice(0, 4000); if (!t) return 'Nothing to pass on.'
  ;(j.told ||= []).unshift({ at: Date.now(), text: t.slice(0, 300) }); j.told = j.told.slice(0, 8)
  const ts = j.tile ? await terms() : null, live = j.tile && (!ts || ts.some((s) => s.tile === j.tile))
  if (live) { const w = await send(j.tile, t); change(); return w }
  if (!j.project) return 'This work has no project, so there is nowhere to open a terminal.'
  j.brief = t; j.change = true; more(j, [step('claude', 'Open a new Claude terminal for it', t)]); void run(j); return ''
}
export function finish(j) { void serverOff(j); j.state = 'gone'; change() }

// ---- following it ----
const SF = new Map()
/** The last thing Claude said in a terminal, from its own conversation file (read only). */
async function reply(session) {
  if (!/^[0-9a-f-]{36}$/i.test(session || '')) return null; let f = SF.get(session)
  if (!f) { const root = path.join(HOME, '.claude', 'projects'); for (const d of await readdir(root).catch(() => [])) { const p = path.join(root, d, session + '.jsonl'); if (await exists(p)) { f = p; SF.set(session, p); break } } if (!f) return null }
  const st = await stat(f), n = Math.min(st.size, 250000), fh = await open(f, 'r'), b = Buffer.alloc(n); try { await fh.read(b, 0, n, st.size - n) } finally { await fh.close() }
  const l = b.toString('utf8').split('\n'); for (let i = l.length - 1; i > 0; i--) { if (!l[i].includes('"assistant"')) continue; try { const m = JSON.parse(l[i]); if (m.type !== 'assistant') continue; const t = (m.message.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('\n').trim(); if (t) return t.slice(0, 1200) } catch {} } return null
}
let watching = false
export async function watch() {
  const on = jobs.filter((j) => j.state === 'active' || j.state === 'running'); if (!on.length || watching) return; watching = true
  try {
    const ts = on.some((j) => j.tile) ? await terms() : [], a = on.some((j) => j.ticket || j.aos) ? await D.aos().catch(() => null) : null
    for (const j of on) {
      const v = {}, s = j.tile && ts?.find((x) => x.tile === j.tile)
      if (j.tile) v.term = s ? { state: s.state, line: String(s.line || '').slice(0, 200), since: s.since } : { state: ts ? 'closed' : 'unknown' }
      if (s) v.reply = await reply(s.session)
      if (j.folder && j.branch && !j.view && await exists(j.folder)) {
        const st = (await g(j.folder, ['status', '--porcelain'])).out.split('\n').filter(Boolean); v.files = st.length; v.names = st.slice(0, 6).map((x) => x.slice(3))
        if (!j.start) j.start = (await g(j.folder, ['rev-parse', 'HEAD'])).out.trim(); if (/^[0-9a-f]{40}$/.test(j.start)) v.commits = +(await g(j.folder, ['rev-list', '--count', j.start + '..HEAD'])).out.trim() || 0
      }
      if (j.server && !j.steps.some((x) => x.kind === 'server' && x.state === 'run')) v.server = await mine(j) ? (await answers(j.server.port) ? 'up' : 'busy') : 'down'
      if (j.ticket && a?.ok) { const x = a.added?.[j.ticket]; if (x) { v.aos = { id: x.id, status: x.status, awaiting: !!x.awaiting, live: a.live }; const q = j.steps.find((y) => y.kind === 'aos'); if (q?.state === 'you') { q.state = 'done'; q.note = 'It is in Agent OS.' } } if (j.aos) v.aos ||= { id: j.aos.id, status: j.aos.status, live: false } }
      // a task that is not a ticket is found by its own number on the board
      if (!j.ticket && j.aos?.id) { const x = a?.ok ? (a.runs || []).find((r) => String(r.id) === String(j.aos.id)) : null; v.aos = x ? { id: x.id, status: x.status, awaiting: !!x.awaiting, live: !!a.live } : { id: j.aos.id, status: j.aos.status, live: false } }
      // Agent OS moved it, or waits for you: said once, when it is seen on the live board both before and now
      { const o = j.live?.aos, n = v.aos; if (o?.live && n?.live && D.note) {
        if (n.awaiting && !o.awaiting) D.note({ type: 'aos.needs', key: j.id + ':ask', tone: 'warn', title: 'Agent OS is waiting for your answer', body: j.title, url: j.aos?.url })
        else if (n.status !== o.status) D.note({ type: n.status === 'done' ? 'aos.done' : 'aos.stage', key: j.id + ':' + n.status, tone: n.status === 'done' ? 'good' : /_review$/.test(n.status) ? 'warn' : 'info', title: n.status === 'done' ? 'Agent OS finished it' : /_review$/.test(n.status) ? `Agent OS waits for your review: ${stage(n.status.replace(/_review$/, ''))}` : `Agent OS moved on: ${stage(n.status)}`, body: j.title, url: j.aos?.url }) } }
      // a review on the hub: where it stands, and when it is over what it found
      if (j.review?.id && !j.review.end && Date.now() - (j.review.at || 0) > (+process.env.CORTEX_REVIEW_TICK || 7000)) {
        j.review.at = Date.now(); const s = await D.review.state(j.pr.id, j.review.id).catch(() => null)
        if (s?.ok) { j.review.status = s.status; j.review.phase = s.phase || ''
          if (OVER.includes(s.status)) { j.review.end = Date.now(); const d = s.status === 'done' ? await D.prDetail(j.pr.id).catch(() => null) : null, last = d?.ok ? d.pr.review?.last : null
            j.found = s.status === 'done' ? { verdict: String(s.verdict || last?.verdict || 'done'), counts: s.counts || last?.counts || null, words: reviewWords({ verdict: s.verdict || last?.verdict, counts: s.counts || last?.counts }), lines: last && String(last.id) === String(j.review.id) ? reviewLines(last) : [] } : { verdict: s.status, counts: null, words: s.status === 'failed' ? 'the review failed on the hub' : 'the review was stopped', lines: [] }
            const st = j.steps.find((x) => x.kind === 'review'); if (st) st.note = s.status === 'done' ? `Finished: ${j.found.words}.` : `It ended without a result: ${j.found.words}.`; j.state = 'done' } }
      }
      if (j.review?.id) v.review = { status: j.review.status, phase: j.review.phase }
      if (j.ticket && Date.now() - (j.tfsAt || 0) > 180000) { j.tfsAt = Date.now(); const r = await self('/api/tfs/item?id=' + j.ticket); if (r?.ok) j.tfs = { title: r.item.title, type: r.item.type, state: r.item.state, assignee: r.item.assignee, priority: r.item.priority } }
      j.live = v
    }
  } finally { watching = false }
  if (tell()) save().catch(() => {})
}

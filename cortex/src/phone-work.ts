/** Work on the phone: one button to ask or talk, a Brain home, the jobs, every Claude session, today, and six pages to read.
 *  Same standard as on the computer: the card shows what goes out, it can be changed, it counts down, and what reaches other people waits for a press.
 *  It talks only to /p/work/* of the computer's phone server. */
import { pload } from './ui/pload'
import { watchFix } from './core/fix'
import { startOrb, startSky } from './phone-orb'
import { pi } from './phone-icons'
import { listen, tidy, voiceCan, VOICE_WHY, type Listening } from './phone-voice'
interface Step { kind: string; text: string; state: string; note?: string }
interface Card { id: string; at: number; kind: string; state: 'ready' | 'running' | 'active' | 'done'; title: string; how?: string; grave: boolean; auto?: number; startsAt?: number; make?: Record<string, string>; kinds?: string[]; facts?: string; twin?: string; note?: string; to?: { name: string }; sent?: number; pending?: string; steps: Step[]; live?: { term?: string; reply?: string; files?: number; commits?: number; server?: string } }
interface Ses { tile: string; name: string; agent: string; state: string; since?: number; repo: string; line: string }
interface DayV { date: string; goal: string; closed: boolean; items: { title: string; h: number; act: number; status: string; cat: string }[] }
interface Tk { id: string; title: string; type: string; state: string; who: string; stage: string }
interface Listing { title: string; states: { name: string; n: number }[]; stages: { name: string; n: number }[]; items: Tk[] }
interface Tone { t: string; c: string }
interface Fd { id: string; sev: string; c: string; title: string; where: string; failure: string; fix: string; state: string; posted: boolean; mine: boolean; outdated: boolean }
interface Plan { stale: boolean; vote: number; suggested: number | null; me: string; items: { key: string; sev: string; title: string; where: string; inline: boolean; outdated: boolean; posted: boolean; state: string; text: string }[]; resolve: { key: string; kind: string; title: string; text: string; done: boolean }[] }
interface Pr { id: number; title: string; repo: string; author: string; source: string; target: string; at: number; url: string; here: boolean; mine: boolean; vote: Tone | null; running: { id: number; mode: string; phase: string; at: number } | null; desc: string; wi: string[]
  facts: { k: string; v: string; sub?: string; c?: string }[]; reviewers: { name: string; t: string; c: string; req: boolean }[]
  review: { id: number; t: string; c: string; at: number; mode: string; counts: { k: string; n: number }[]; findings: Fd[] | null; suggestions: { id: string; kind: string; title: string; where: string; detail: string; existing: string; effort: string; added: boolean }[] } | null
  threads: { id: number; file: string; line: number; open: boolean; where: string; by: string; text: string; at: number; replies: number; last: { by: string; text: string } | null }[] | null }
interface Line { n: number; t: string; who: string; ini: string; repo: string; to: string; at: number; f: string[]; add: number | null; del: number | null; cm: number; forMe: number; tags: { t: string; c: string }[] }
interface Row { go?: string; id?: string; t: string; sub?: string; at?: number; tags?: { t: string; c: string }[]; pct?: number; q?: string; n?: number; dot?: string }
interface Glance { review: number; prs: number; tickets: number; reach: boolean; aos?: number; aosAll?: number; alerts?: number; people?: number; limit?: number }
interface Desk { phase: string; task: string; say: string; error: string; ready: string; steps: { text: string; state: string; why?: string }[]; ask: { id: string; kind: string; text: string; why?: string; typed?: string } | null }
interface Got { /** the corrected sentence */ text?: string; pr?: Pr; hint?: string; team?: TeamV; m?: Member; plan?: Plan; results?: { key: string; ok: boolean; why: string }[]; url?: string; img?: string; desk?: Desk; deskAsk?: string; deskGo?: string; ok?: boolean; say?: string; why?: string; job?: Card; jobs?: Card[]; sessions?: Ses[]; day?: DayV; glance?: Glance; list?: Listing; talk?: { r: string; t: string; at?: number; name?: string; err?: boolean }[]; note?: string; now?: number; error?: string; title?: string; sub?: string; groups?: { name: string; none?: string; items: Row[] }[]; filters?: { k: string; t: string; n: number }[]; prs?: Line[] }
interface Turn { you?: string; html?: string; job?: string; /** the job's title, for when the job itself is gone */ jt?: string; wait?: boolean; at?: number; /** a task for the computer's screen that waits for Start */ dk?: string; /** one that was started */ dl?: string; /** a short confirmation (`c`), or Cortex asking you something back (`q`) */ k?: 'c' | 'q' }
export type Tab = 'brain' | 'work' | 'sessions' | 'home'
type Seg = 'need' | 'run' | 'done'
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T, esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const KIND: Record<string, string> = { message: 'msg', 'tfs-new': 'items', 'agent-os': 'bot', 'agent-os-start': 'bot', 'day-sync': 'day', work: 'tool', 'follow-up': 'term' }
const VERB: Record<string, [string, string]> = { 'tfs-new': ['Creates', 'Create now'], 'agent-os': ['Adds', 'Add now'], message: ['Sends', 'Send now'] }
let token = () => '', go: (t: Tab) => void = () => {}, capture: (t: string) => string | null = () => null, jobs: Card[] = [], ses: Ses[] = [], day: DayV | null = null, glance: Glance | undefined, skew = 0, said = '', busy = false, on = false, tab: Tab = 'brain', timer = 0, open = '', got = false
let seg: Seg = 'need', segPick = false, thread: Turn[] = [], pgName = '', hearing: Listening | null = null, chat = false, rec = false, pop = '', desk: Desk | null = null, scr = false, scrAt = 0
/** Screen mode: after a task on the computer's screen, the chat stays with the screen until you leave it or ten quiet minutes pass. */
const scrSet = (v: boolean) => { scr = v; scrAt = Date.now() }
try { thread = (JSON.parse(localStorage.getItem('cx.chat') ?? '[]') as Turn[]).filter((t) => t && (t.html || t.job)) } catch { /* starts empty */ }
/** The conversation stays on this phone, the last 40 turns. */
const keepChat = () => { thread = thread.slice(-40); try { localStorage.setItem('cx.chat', JSON.stringify(thread.filter((t) => !t.wait))) } catch { /* full or blocked: it just is not kept */ } }
const drafts = new Map<string, Record<string, string>>(), opened = new Set<string>(), shown = new WeakMap<HTMLElement, string>()
let onReady = () => {}, dorb: ReturnType<typeof startOrb> | null = null, orb: ReturnType<typeof startOrb> | null = null, vorb: ReturnType<typeof startOrb> | null = null

/** Answers are taken in the order they were asked for: an older one that lands late is not allowed to put back what a newer one already showed. */
let callN = 0, callDone = 0
/** `lost`: since when the computer has not answered (0 while it does). `readAt`: when the lists were last read. Shown above the dock, so what is on the screen is not taken for the present. */
let lost = 0, readAt = 0
function netDraw() { const e = $('#net'), was = e.hidden; e.hidden = !on || !lost; if (!e.hidden) e.innerHTML = `${pi('again', 15)}<span>Your computer is not answering${readAt ? ` · read ${ago(readAt + skew)} ago` : ''}</span><b>Try again</b>`.replace(' · read now ago', ''); if (was !== e.hidden) draw() }
async function call(p: string, b: object = {}): Promise<Got> {
  const n = ++callN
  try {
    const r = await fetch('/p/work/' + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() }, body: JSON.stringify(b), signal: AbortSignal.timeout(p === 'state' ? 15000 : 120000) }), j = (await r.json()) as Got
    lost = 0; if (n < callDone) { netDraw(); return j }
    callDone = n
    if (r.status === 403) { said = j.error ?? 'Work from the phone is switched off on your computer.'; jobs = [] }
    if (j.now) skew = j.now - Date.now(); if (j.sessions) { ses = j.sessions; desk = j.desk ?? null } else if (j.desk) desk = j.desk; if (j.day) day = j.day; if (j.glance) glance = j.glance; if (j.jobs) { jobs = j.jobs; readAt = Date.now(); if (!got) onReady(); got = true; notice() } netDraw(); return j
  } catch { if (!lost) lost = Date.now(); netDraw(); return { ok: false, say: 'Your computer did not answer. Is the phone connected to it?' } }
}
const left = (j: Card) => Math.max(0, Math.ceil(((j.startsAt ?? 0) - (Date.now() + skew)) / 1000))
const stuck = (j: Card) => j.steps.find((s) => s.state === 'failed' || s.state === 'you')
/** Does this job wait for you? */
const needs = (j: Card) => j.state === 'ready' || !!j.pending || (j.state === 'active' && !!stuck(j) && !j.sent)
const segOf = (j: Card): Seg => needs(j) ? 'need' : j.state === 'done' || j.sent ? 'done' : 'run'
const ago = (t?: number) => { if (!t) return ''; const m = Math.max(0, Math.round((Date.now() + skew - t) / 60000)); return m < 1 ? 'now' : m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' d' }
/** Puts html in a box, but never under your typing (then only the countdown moves), and not at all when nothing changed. */
function paint(box: HTMLElement, html: string) {
  const f = document.activeElement as HTMLElement | null
  if (f && box.contains(f) && /INPUT|TEXTAREA|SELECT/.test(f.tagName)) { box.querySelectorAll<HTMLElement>('.jc').forEach((c) => { const j = jobs.find((x) => x.id === c.dataset.id), n = c.querySelector('[data-left]'); if (j && n) n.textContent = String(left(j)) }); return }
  if (shown.get(box) !== html) { shown.set(box, html); box.innerHTML = html; minis(box) }
}
/** The small turning brain shown wherever something is being read. `ld('…')` is the block with a line under it; `minis` starts every one that is new in a box. */
const ld = (t: string) => `<div class="ld">${pload(t, 'lg', { col: true })}</div>`
function minis(root: ParentNode = document) { root.querySelectorAll<HTMLCanvasElement>('canvas[data-ld]').forEach((c) => { const small = c.classList.contains('ldi'); c.removeAttribute('data-ld'); const o = startOrb(c, { n: small ? 240 : 1500, spin: 14, intro: !small }); o.busy(3); o.on(true) }) }

// ---- job cards: one line until you open it; what needs a decision shows the decision
function status(j: Card): string {
  const v = VERB[j.kind] ?? ['Starts', 'Start now']
  if (j.pending) return 'Waits for your OK before it goes out'
  if (j.state === 'ready') return j.startsAt ? `${v[0]} in <b data-left>${left(j)}</b> s` : j.grave ? 'Reaches other people, so it waits for you' : 'Waits for your press'
  if (j.state === 'running') return 'Working…'
  const bad = stuck(j); if (bad && !j.sent) return (bad.state === 'you' ? 'Needs you: ' : 'Did not work: ') + esc(bad.note ?? bad.text)
  if (j.sent) return `Sent on Teams to ${esc(j.to?.name ?? '')}`
  if (j.state === 'done') return 'Done'
  return j.live?.term === 'working' ? 'Claude is working' : j.live?.term === 'idle' ? 'Claude is waiting for you' : j.live?.term ? `Claude: ${esc(j.live.term)}` : 'Following'
}
function fields(j: Card): string {
  const m = drafts.get(j.id) ?? j.make; if (j.state !== 'ready' || !m) return ''
  if (j.kind === 'message') return `<textarea data-f="text" rows="4" aria-label="Message to ${esc(j.to?.name ?? '')}">${esc(m.text ?? '')}</textarea>`
  if (j.kind === 'tfs-new') return `<select data-f="type" aria-label="Kind">${(j.kinds?.length ? j.kinds : [m.type ?? '']).map((k) => `<option${k === m.type ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select><input data-f="title" value="${esc(m.title ?? '')}" aria-label="Title"><textarea data-f="description" rows="5" aria-label="Description">${esc(m.description ?? '')}</textarea>${j.facts ? `<p class="jn">${esc(j.facts)}</p>` : ''}`
  return ''
}
const DKP: Record<string, string> = { starting: 'Starting on your computer…', running: 'Working on your screen', waiting: 'Waits for your answer', done: 'Done', stopped: 'Stopped' }, deskLive = () => !!desk && /^(starting|running|waiting)$/.test(desk.phase)
/** A task on the computer's screen: first with Start, then its steps in words, Stop, and the answer when it asks. */
function deskHtml(confirm?: string): string {
  const b = (a: string, t: string, cls = '') => `<button class="b ${cls}" data-dk="${a}">${t}</button>`
  if (confirm !== undefined) return `<article class="jc dkc ready open"><div class="jh"><i>${pi('screen', 17)}</i><span><b>${esc(confirm)}</b><small>Works your computer’s screen. Starts on your press</small></span></div><div class="jb"><label class="sw"><input type="checkbox" data-dkstep ${localStorage.getItem('cx.step') === '1' ? 'checked' : ''}>Ask me before every action</label></div><div class="ja"><button class="b p" data-dk="start" data-task="${esc(confirm)}">Start</button>${b('drop', 'Cancel', 'q')}</div></article>`
  const d = desk!, live = deskLive(), q = d.ask
  const steps = d.steps.length ? `<ol>${d.steps.map((s) => `<li class="${s.state}"><i>${pi(s.state === 'done' ? 'check' : s.state === 'refused' || s.state === 'failed' ? 'x' : 'dot', s.state === 'done' ? 14 : 11)}</i><span>${esc(s.text)}${s.why ? `<small>${esc(s.why)}</small>` : ''}</span></li>`).join('')}</ol>` : ''
  const body = steps + (q ? `<blockquote>${esc(q.text)}${q.why ? `<small>Why it asks: ${esc(q.why)}</small>` : ''}${q.typed ? `<small>It would type: “${esc(q.typed)}”</small>` : ''}</blockquote>${q.kind === 'ask' ? '<input class="dkt" placeholder="Your answer" aria-label="Your answer" autocomplete="off">' : ''}` : '') + (!live && (d.say || d.error) ? `<p class="jn">${esc(d.say || d.error)}</p>` : '')
  const acts = q ? (q.kind === 'allow' ? b('yes', 'Allow', 'p') + b('no', 'No') : b('yes', q.kind === 'ask' ? 'Answer' : 'Continue', 'p')) + b('stop', 'Stop', 'q') + b('look', 'Show me', 'q') : live ? b('stop', 'Stop') + b('look', 'Show me', 'q') : d.phase === 'done' ? b('save', rts.includes(d.task) ? 'Saved' : 'Save to run again', 'q') : ''
  return `<article class="jc dkc open ${q ? 'ask' : d.phase === 'done' ? 'done' : live ? 'running' : 'stuck'}"><div class="jh"><i>${pi(d.phase === 'done' ? 'check' : 'screen', 17)}</i><span><b>${esc(d.task)}</b><small>${DKP[d.phase] ?? esc(d.phase)}</small></span></div>${body ? `<div class="jb">${body}</div>` : ''}${acts ? `<div class="ja">${acts}</div>` : ''}</article>`
}
function cardHtml(j: Card): string {
  const v = VERB[j.kind] ?? ['Starts', 'Start now'], ready = j.state === 'ready', act = j.state === 'active', bad = !!stuck(j) && !j.sent && act, isOpen = opened.has(j.id), b = (a: string, t: string, cls = '') => `<button class="b ${cls}" data-a="${a}">${t}</button>`
  const mark = (s: Step) => pi(s.state === 'done' ? 'check' : s.state === 'failed' ? 'x' : s.state === 'you' ? 'hand' : s.state === 'doing' || s.state === 'running' ? 'spin' : 'dot', s.state === 'pending' ? 9 : 14)
  const steps = j.steps.filter((s) => !(ready && (s.kind === 'teams' || s.kind === 'tfsnew'))), n = j.steps.filter((s) => s.state === 'done').length
  const warn = j.twin || j.note ? `<p class="jn warn">${esc(j.twin ?? j.note ?? '')}</p>` : ''
  const detail = isOpen ? `${ready ? '' : warn}${!ready && j.make?.text ? `<blockquote>${esc(j.make.text)}</blockquote>` : ''}${steps.length ? `<ol>${steps.map((s) => `<li class="${s.state}"><i>${mark(s)}</i><span>${esc(s.text)}${s.note && s.state !== 'pending' ? `<small>${esc(s.note)}</small>` : ''}</span></li>`).join('')}</ol>` : ''}${j.live?.reply ? `<blockquote class="rep"><small>Claude said</small>${esc(j.live.reply)}</blockquote>` : ''}${j.live && (j.live.files || j.live.commits) ? `<p class="jn">${j.live.files ?? 0} file${j.live.files === 1 ? '' : 's'} changed · ${j.live.commits ?? 0} commit${j.live.commits === 1 ? '' : 's'}${j.live.server ? ' · server ' + esc(j.live.server) : ''}</p>` : ''}${j.how === 'rules' ? '<p class="jn">Worked out by fixed rules, without AI.</p>' : ''}${act && j.steps.some((s) => s.kind === 'claude' || s.kind === 'tell') && !j.pending ? `<form class="more"><input placeholder="Tell it more" aria-label="Tell this job more"><button class="b">Send</button></form>` : ''}` : ''
  const body = (ready ? warn + fields(j) : '') + (j.pending ? `<blockquote>${esc(j.pending)}</blockquote>` : '') + detail
  const acts = j.pending ? b('send', 'Send it', 'p') + b('drop', 'Do not send') : ready ? b('start', v[1], 'p') + (j.startsAt ? b('hold', 'Wait') : '') + b('cancel', 'Cancel', 'q') : (bad ? b('retry', 'Try again', 'p') : '') + (act && (isOpen || bad) ? b('finish', j.kind === 'message' ? 'Close' : 'Stop following', bad ? '' : 'q') : '')
  return `<article class="jc ${j.state}${bad ? ' stuck' : ''}${j.pending ? ' ask' : ''}${isOpen ? ' open' : ''}${pop === j.id ? ' pop' : ''}" data-id="${j.id}"${j.grave || j.pending || j.kind === 'message' ? ' data-grave' : ''}><button class="jh" data-x aria-expanded="${isOpen}"><i>${pi(j.state === 'done' || j.sent ? 'check' : bad ? 'warn' : KIND[j.kind] ?? 'zap', 17)}</i><span><b>${esc(j.title)}</b><small>${status(j)}</small></span><em>${pi('down', 16)}</em></button>${(j.state === 'running' || act) && !j.sent && j.steps.length > 1 ? `<div class="pb" role="progressbar" aria-label="${n} of ${j.steps.length} steps done"><i style="width:${Math.round(n / j.steps.length * 100)}%"></i></div>` : ''}${body ? `<div class="jb">${body}</div>` : ''}${acts ? `<div class="ja">${acts}</div>` : ''}</article>`
}
const recent = () => { const dayAgo = Date.now() + skew - 12 * 3600000; return jobs.filter((j) => j.state !== 'done' || j.at > dayAgo) }
const OFFLINE = '<p class="empty">Your computer is not answering. Check that it is on, that Cortex is open on it, and that this phone is on the same network.</p>'
const NONE: Record<Seg, string> = { need: 'Nothing waits for you.', run: 'Nothing is running.', done: 'Nothing finished in the last 12 hours.' }
function drawJobs() {
  const l = recent(), by = (s: Seg) => l.filter((j) => segOf(j) === s); $('#work .msg').textContent = said; $('#work .msg').hidden = !said
  if (!segPick) seg = by('need').length ? 'need' : by('run').length ? 'run' : by('done').length ? 'done' : 'need'
  document.querySelectorAll<HTMLElement>('#wseg [data-seg]').forEach((bt) => { const k = bt.dataset.seg as Seg, n = by(k).length, c = bt.querySelector('b')!; bt.setAttribute('aria-pressed', String(k === seg)); c.textContent = n ? String(n) : ''; c.hidden = !n; c.className = n ? 'n' : '' })
  const mine = by(seg); paint($('#jobs'), mine.length ? mine.map(cardHtml).join('') : !got ? (lost ? OFFLINE : ld('Reading your computer…')) : `<p class="empty">${NONE[seg]}${!l.length ? ' Tap the round button below and say or type what to do, for example “fix 51234 in frontend” or “tell jay the build is red”.' : ''}</p>`)
}

// ---- brain
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
function drawBrain() {
  const need = jobs.filter(needs), run = jobs.filter((j) => j.state === 'running' || (j.state === 'active' && !stuck(j) && j.kind !== 'message' && !j.sent)), working = ses.filter((s) => s.state === 'working'), waiting = ses.filter((s) => s.state === 'idle'), g = glance
  orb?.busy(run.length + working.length)
  $('#brain h1').textContent = hello(); $('#brain .dt').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + clock(Date.now()); $('#brain .hero p').className = !got || lost ? 'wait' : need.length ? 'need' : working.length || run.length ? 'busy' : ''
  $('#brain .hero p').textContent = !got ? 'Reading your computer…' : need.length ? `${need.length} thing${need.length === 1 ? '' : 's'} need${need.length === 1 ? 's' : ''} you` : working.length || run.length ? [working.length ? `${working.length} Claude session${working.length === 1 ? '' : 's'} working` : '', run.length ? `${run.length} job${run.length === 1 ? '' : 's'} followed` : ''].filter(Boolean).join(' · ') : 'All quiet. Nothing needs you.'
  if (lost) $('#brain .hero p').textContent = got ? 'Not connected' : 'No answer yet'
  else if (got && deskLive()) { $('#brain .hero p').className = desk!.ask ? 'need' : 'busy'; $('#brain .hero p').textContent = desk!.ask ? 'The task on your screen asks you' : 'Working on your computer’s screen' }
  const mini = (cls: string, go2: string, t: string, sub: string, em = '', ic = 'hand') => `<button class="mini ${cls}" data-go="${go2}"><i>${pi(ic, 16)}</i><span><b>${esc(t)}</b><small>${sub}</small></span><em>${em}</em></button>`
  paint($('#needs'), (deskLive() ? '<h2>On your screen</h2>' + deskHtml() : '') + (need.length ? '<h2>Needs you</h2>' + need.slice(0, 4).map((j) => mini('idle', 'j:' + j.id, j.title, status(j).replace(/<[^>]+>/g, ''))).join('') + (need.length > 4 ? mini('', 'work', `${need.length - 4} more`, 'Open Work to see everything that waits for you', '', 'zap') : '') : '')
    + (waiting.length ? '<h2>Claude is waiting</h2>' + waiting.slice(0, 3).map((s) => mini('idle', 's:' + s.tile, s.name, esc(s.line || s.repo), ago(s.since), 'term')).join('') : '')
    + (working.length ? '<h2>Working now</h2>' + working.slice(0, 4).map((s) => mini('working', 's:' + s.tile, s.name, esc(s.line || s.repo), ago(s.since), 'term')).join('') : ''))
  const ex = (pg: string, ic: string, n: number | string, t: string, sub: string, c = '') => `<button data-pg="${pg}" ${c ? `style="--c:var(--${c})"` : ''} aria-label="${t}: ${n}, ${sub}"><b>${n}</b><i>${pi(ic, 16)}</i><span>${t}</span><small>${sub}</small></button>`, r = !!g?.reach
  paint($('#ex'), ex('reviews', 'pr', r ? g!.review : '–', 'Reviews', r ? `of ${g!.prs} open` : 'office not reachable', r && g!.review ? 'warn' : '')
    + ex('tickets', 'items', r ? g!.tickets : '–', 'Tickets', 'assigned to you')
    + ex('agentos', 'bot', g?.aosAll ?? '–', 'Agent OS', `${g?.aos ?? 0} running`, g?.aos ? 'ok' : '')
    + ex('alerts', 'ring', g?.alerts ?? '–', 'Alerts', 'in the last day')
    + ex('team', 'users', r ? g!.people ?? 0 : '–', 'Team', 'with open work')
    + ex('usage', 'gauge', g?.limit != null && g.limit >= 0 ? g.limit + '%' : '–', 'Usage', 'of the Claude limit', (g?.limit ?? 0) >= 90 ? 'bad' : (g?.limit ?? 0) >= 70 ? 'warn' : ''))
  paint($('#tod'), day ? '<h2>Today</h2>' + mini('', 'home', `${+day.items.filter((i) => i.status === 'done').reduce((a, i) => a + (i.act || i.h), 0).toFixed(2)} h done`, `${+day.items.reduce((a, i) => a + i.h, 0).toFixed(2)} h planned · ${day.items.length} line${day.items.length === 1 ? '' : 's'}`, '', 'day') : '')
}

// ---- sessions
function drawSessions() {
  const row = (s: Ses) => `<button class="mini term ${s.state}" data-go="s:${s.tile}"><i>✻</i><span><b>${esc(s.name)}</b><small><u>${s.state === 'working' ? 'working' : s.state === 'idle' ? 'waiting' : s.state === 'interrupted' ? 'interrupted' : 'done'}${s.since ? ' · ' + ago(s.since) : ''}</u>${esc(s.line || s.repo)}</small></span></button>`, w = ses.filter((s) => s.state === 'working'), r = ses.filter((s) => s.state !== 'working')
  paint($('#ses'), ses.length ? (w.length ? `<h2>Working now</h2>${w.map(row).join('')}` : '') + (r.length ? `<h2>Last stopped</h2>${r.map(row).join('')}` : '') : got ? '<p class="empty">No Claude terminals are open on your computer. Press New, or say “open claude in” and a project.</p>' : lost ? OFFLINE : ld('Reading your sessions…'))
}
/** The line above the prompt, as in Claude's own terminal: working, or waiting for you. */
function termState() { const s = ses.find((x) => x.tile === open), e = $('#tstat'); if (!s) return; e.className = s.state; e.innerHTML = s.state === 'working' ? `<i>✻</i> Working… <small>${ago(s.since)}</small>` : s.state === 'idle' ? '<i>●</i> Waiting for you' : s.state === 'interrupted' ? '<i>●</i> Interrupted' : '<i>●</i> Finished' }
let talkWas = ''
async function openSession(tile: string) {
  const s = ses.find((x) => x.tile === tile); if (!s) return; open = tile; const sh = $('#sheet'); sh.hidden = false; sh.querySelector('b')!.textContent = s.name; sh.querySelector('small')!.textContent = s.repo; termState()
  talkWas = ''; $('#talk').innerHTML = `<div class="tload">${ld('Reading the conversation…')}<div class="tsk"><u></u><u></u><u></u><u></u><u></u></div></div>`; minis($('#talk')); $('#sheet .msg').textContent = ''; await loadTalk(true)
}
async function loadTalk(down = false) {
  if (!open) return; const tile = open, r = await call('session', { tile }); if (open !== tile) return; const box = $('#talk'), near = box.scrollHeight - box.scrollTop - box.clientHeight < 80
  // as in Claude's own terminal: your prompt, what Claude says, each tool it used, and the first lines of what the tool gave back. A long one opens on a tap
  const html = r.talk?.length ? r.talk.map((x) => x.r === 'user' ? `<div class="tu${x.t.length > 420 ? ' fold' : ''}"><i>&gt;</i><span>${esc(x.t)}</span></div>` : x.r === 'tool' ? `<div class="tt"><i>●</i><span><b>${esc(x.name ?? 'Tool')}</b>(${esc(x.t)})</span></div>` : x.r === 'res' ? `<div class="tr fold${x.err ? ' bad' : ''}"><i>⎿</i><span>${esc(x.t.trim() || '(nothing)')}</span></div>` : `<div class="ta"><i>●</i><span>${md(x.t)}</span></div>`).join('') : `<div class="tn">${esc(r.note ?? r.why ?? r.say ?? r.error ?? 'Nothing has been said in this terminal yet.')}</div>`; termState()
  if (html === talkWas) return; talkWas = html; const openOnes = new Set([...box.querySelectorAll('.fold.all')].map((e) => [...box.children].indexOf(e) - box.children.length)); box.innerHTML = html; for (const k of openOnes) box.children[box.children.length + k]?.classList.add('all')
  if (down || near) box.scrollTop = box.scrollHeight
}

// ---- day
function drawDay() {
  if (!day) return paint($('#dayv'), ld('Reading today…'))
  const plan = day.items.reduce((a, i) => a + i.h, 0), done = day.items.filter((i) => i.status === 'done').reduce((a, i) => a + (i.act || i.h), 0), C = 2 * Math.PI * 38, f = Math.min(1, done / Math.max(plan, 8))
  paint($('#dayv'), `<div class="ring"><svg viewBox="0 0 92 92"><circle cx="46" cy="46" r="38"/><circle cx="46" cy="46" r="38" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}"/></svg><span><b>${+done.toFixed(2)} h done</b><small>${+plan.toFixed(2)} h planned · ${day.items.length} line${day.items.length === 1 ? '' : 's'}${day.closed ? ' · day closed' : ''}</small>${day.goal ? `<small>${esc(day.goal)}</small>` : ''}</span></div>`
    + (day.items.length ? day.items.map((i) => `<div class="dl ${i.status}"><i>${pi(i.status === 'done' ? 'check' : i.status === 'doing' ? 'play' : 'dot', i.status === 'done' || i.status === 'doing' ? 15 : 9)}</i><span>${esc(i.title)}<small>${esc(i.cat)}</small></span><em>${i.status === 'done' && i.act ? i.act : i.h} h</em></div>`).join('') : '<p class="empty">Nothing is planned for today yet. Type what you did and press Log, or a task and press Plan.</p>'))
}

// ---- pages: reviews, tickets, Agent OS, alerts, team, usage. Read only; a line you tap becomes a question for Cortex
const PAGES: Record<string, string> = { reviews: 'Reviews', tickets: 'Tickets', agentos: 'Agent OS', alerts: 'Alerts', team: 'Team', usage: 'Usage' }
/** One box for everything the phone knows: sessions, jobs, what you asked, and the rows of the pages. */
async function openFind() {
  pgName = 'find'; const p = $('#pg'), box = $('#pgb'); p.hidden = false; p.querySelector('header b')!.textContent = 'Search'; p.querySelector('header small')!.textContent = 'Tickets, pull requests, sessions, jobs, what you asked'
  box.innerHTML = '<input id="findq" type="search" placeholder="A number, a name or a word" aria-label="Search" autocomplete="off" enterkeyhint="search"><div id="findr"></div>'; box.scrollTop = 0
  const q = $<HTMLInputElement>('#findq'), out = $('#findr'), rows: { g: string; t: string; sub: string; go: string }[] = [...ses.map((s) => ({ g: 'Sessions', t: s.name, sub: s.line || s.repo, go: 's:' + s.tile })), ...jobs.map((j) => ({ g: 'Jobs', t: j.title, sub: status(j).replace(/<[^>]+>/g, ''), go: 'j:' + j.id })), ...thread.filter((t) => t.you).reverse().map((t) => ({ g: 'You asked', t: t.you!, sub: '', go: 'put:' + t.you! }))]
  const show = () => { if (pgName !== 'find') return; const w = q.value.trim().toLowerCase(), hit = w ? rows.filter((r) => (r.t + ' ' + r.sub).toLowerCase().includes(w)).slice(0, 60) : []; let g = ''
    out.innerHTML = !w ? '<p class="empty">Type to search your tickets, pull requests, Agent OS tasks, Claude sessions, jobs and earlier requests.</p>' : hit.length ? hit.map((r) => (r.g !== g ? `<h2>${esc(g = r.g)}</h2>` : '') + `<button class="rw" data-go="${esc(r.go)}"><span><b>${esc(r.t)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span></button>`).join('') : '<p class="empty">Nothing found.</p>' }
  q.addEventListener('input', show); show(); q.focus()
  for (const name of ['tickets', 'reviews', 'team', 'agentos']) { const r = await call('page', { name }); if (pgName !== 'find') return; for (const gr of r.groups ?? []) for (const x of gr.items) rows.push({ g: PAGES[name]!, t: (x.id ? x.id + ' ' : '') + x.t, sub: x.sub ?? '', go: x.q ? 'q:' + x.q : x.id ? 'q:what is ' + x.id + '?' : 'put:' + x.t }); show() }
}
async function openPage(name: string, again = false) {
  if (!PAGES[name]) return; pgName = name; const p = $('#pg'), box = $('#pgb'); p.hidden = false
  if (!again) { p.querySelector('header b')!.textContent = PAGES[name]!; p.querySelector('header small')!.textContent = ''; box.innerHTML = ld(`Reading ${PAGES[name]!.toLowerCase() === 'agent os' ? 'Agent OS' : PAGES[name]!.toLowerCase()}…`); minis(box); box.scrollTop = 0 }
  const r = await call('page', { name }); if (pgName !== name) return
  if (!r.groups) { box.innerHTML = `<p class="empty">${esc(r.say ?? r.error ?? 'That page could not be read.')}</p>`; return }
  p.querySelector('header b')!.textContent = r.title ?? PAGES[name]!; p.querySelector('header small')!.textContent = r.sub ?? ''
  const row = (x: Row) => { const inner = `${x.dot !== undefined ? `<i class="dot ${x.dot}"></i>` : x.id ? `<i class="id">${esc(x.id)}</i>` : ''}<span><b>${esc(x.t)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}${x.tags?.length ? `<div class="tg">${x.tags.map((t) => `<u class="${esc(t.c)}">${esc(t.t)}</u>`).join('')}</div>` : ''}${x.pct != null ? `<div class="bar" role="progressbar" aria-valuenow="${x.pct}" aria-valuemin="0" aria-valuemax="100"><i class="${x.pct >= 90 ? 'bad' : x.pct >= 70 ? 'warn' : ''}" style="width:${Math.max(2, Math.min(100, x.pct))}%"></i></div>` : ''}</span><em>${x.pct != null ? x.pct + '%' : x.n != null ? x.n : ago(x.at)}</em>`; const to = x.go ?? (x.q ? 'q:' + x.q : ''); return to ? `<button class="rw${x.go ? ' nx' : ''}" data-go="${esc(to)}">${inner}${x.go ? `<i class="ch">${pi('next', 16)}</i>` : ''}</button>` : `<div class="rw">${inner}</div>` }
  if (r.team) return drawTeam(box, r.team, r.note)
  if (name === 'reviews' && r.prs && r.filters) { prsR = { filters: r.filters, prs: r.prs }; return drawPrs(again) }
  box.innerHTML = (r.note ? `<p class="empty">${esc(r.note)}</p>` : '') + r.groups.map((g) => g.items.length || g.none ? `<h2>${esc(g.name)}${g.items.length ? `<b>${g.items.length}</b>` : ''}</h2>${g.items.length ? g.items.map(row).join('') : `<p class="empty">${esc(g.none!)}</p>`}` : '').join('') + (r.groups.some((g) => g.items.some((x) => x.q)) ? `<p class="empty">${esc(r.hint ?? 'Tap a line to ask Cortex about it.')}</p>` : '')
}

// ---- the Reviews page: a search box, the lists as chips with their counts, and one card for each pull request
let prsR: { filters: { k: string; t: string; n: number }[]; prs: Line[] } | null = null, prsF = localStorage.getItem('cx.prf') || 'wait', prsQ = '', prsMax = 40
const mug = (name: string, ini?: string, sm = false) => { const w = name.trim().split(/\s+/).filter(Boolean), i = ini || ((w.length > 1 ? w[0]![0]! + w[w.length - 1]![0]! : (w[0] ?? '?').slice(0, 2)).toUpperCase()); return `<i class="av${sm ? ' sm' : ''}" style="--h:${hue(name)}">${esc(i)}</i>` }
const PRS_NONE: Record<string, string> = { wait: 'Nothing waits for your review.', reply: 'Nobody is waiting for your answer.', conf: 'No pull request of yours has conflicts.', seen: 'You have not voted on any open pull request.', own: 'You have no open pull request.', all: 'No pull request is open.' }
function drawPrs(keep = false) {
  const r = prsR, box = $('#pgb'); if (!r || pgName !== 'reviews') return; if (!r.filters.some((f) => f.k === prsF)) prsF = 'wait'
  if (!keep || !box.querySelector('#plq')) { box.innerHTML = '<div class="plh"><input id="plq" type="search" placeholder="Number, title, person or branch" aria-label="Search pull requests" autocomplete="off" enterkeyhint="search"><div id="plf" role="tablist" aria-label="Lists"></div></div><div id="pll"></div>'; $<HTMLInputElement>('#plq').value = prsQ; box.scrollTop = 0 }
  const w = prsQ.trim().toLowerCase(), hit = w ? r.prs.filter((p) => `#${p.n} ${p.t} ${p.who} ${p.repo} ${p.to}`.toLowerCase().includes(w)) : r.prs.filter((p) => p.f.includes(prsF))
  $('#plf').innerHTML = r.filters.map((f) => `<button role="tab" data-plf="${esc(f.k)}" aria-pressed="${!w && f.k === prsF}">${esc(f.t)}<b>${f.n}</b></button>`).join('')
  const row = (p: Line) => `<button class="pl" data-go="pr:${p.n}">${mug(p.who, p.ini)}<span><b>${esc(p.t)}</b><small><i>#${p.n}</i>${esc(p.who)} · ${esc(ago(p.at))}</small><small class="to"><span>${esc(p.repo)}</span>${pi('next', 11)}<span>${esc(p.to)}</span></small>`
    + `<div class="tg">${p.tags.map((t) => `<u class="${esc(t.c)}">${esc(t.t)}</u>`).join('')}${p.cm ? `<u class="${p.forMe ? 'warn' : ''}">${pi('msg', 11)}${p.forMe ? `${p.forMe} for you` : p.cm}</u>` : ''}${p.add != null ? `<u class="sz"><b>+${p.add}</b><em>−${p.del ?? 0}</em></u>` : ''}</div></span></button>`
  $('#pll').innerHTML = (w ? `<p class="cnt">${hit.length} of ${r.prs.length} open pull requests</p>` : '') + (hit.length ? hit.slice(0, prsMax).map(row).join('') + (hit.length > prsMax ? `<button class="plm" data-plmore>Show ${Math.min(40, hit.length - prsMax)} more of ${hit.length}</button>` : '') : `<p class="empty">${esc(w ? 'Nothing matches that.' : PRS_NONE[prsF] ?? 'Nothing here.')}</p>`)
}
function prsClick(e: Event) {
  const t = e.target as HTMLElement, f = t.closest<HTMLElement>('[data-plf]')
  if (f) { prsF = f.dataset.plf!; localStorage.setItem('cx.prf', prsF); prsQ = ''; prsMax = 40; const q = document.querySelector<HTMLInputElement>('#plq'); if (q) q.value = ''; drawPrs(true); $('#pgb').scrollTop = 0; f.scrollIntoView({ block: 'nearest', inline: 'center' }) }
  else if (t.closest('[data-plmore]')) { prsMax += 40; drawPrs(true) }
}
/** What someone wrote in Azure, drawn as it was meant: bold, code, headings, lists and code blocks. Everything is escaped first. */
const cinl = (t: string) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]\n]+)\]\(https?:[^)\s]+\)/g, '$1')
function cmd(t: string): string {
  const out: string[] = []; let pre: string[] | null = null
  for (const l of t.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(l)) { if (pre) { out.push(`<pre>${esc(pre.join('\n'))}</pre>`); pre = null } else pre = []; continue }
    if (pre) { pre.push(l); continue }
    const h = /^\s*#{1,6}\s+(.*)$/.exec(l), b = /^\s*[-*•]\s+(.*)$/.exec(l)
    out.push(!l.trim() ? '<div class="sp"></div>' : h ? `<div class="hd">${cinl(h[1]!)}</div>` : b ? `<div class="li">${cinl(b[1]!)}</div>` : `<div>${cinl(l)}</div>`)
  }
  if (pre) out.push(`<pre>${esc(pre.join('\n'))}</pre>`)
  return out.join('')
}
let cmShow: 'open' | 'shut' = 'open', cmAns = 0, cmText = '', cmArm = { id: 0, k: '', at: 0 }
const cmAll = new Set<number>()
const armed = (id: number, k: string) => cmArm.id === id && cmArm.k === k && Date.now() - cmArm.at < 6000
/** Answer a comment, or close or reopen it. Others see it, so the first press only arms the button. */
async function cmDo(tid: number, k: 'reply' | 'resolve', open = false) {
  if (prBusy || !prId) return; if (k === 'reply' && cmText.trim().length < 2) { prMsg = 'Write the answer first.'; return drawPr() }
  if (!armed(tid, k)) { cmArm = { id: tid, k, at: Date.now() }; drawPr(); return void setTimeout(() => { if (cmArm.id === tid && Date.now() - cmArm.at >= 6000) drawPr() }, 6100) }
  prBusy = true; prMsg = ''; cmArm = { id: 0, k: '', at: 0 }; drawPr(); const id = prId, r = await call('review', { id, do: k, tid, ...(k === 'reply' ? { text: cmText.trim() } : { open }), sure: true }); prBusy = false; if (prId !== id) return
  if (!r.ok) { prMsg = r.why ?? 'Azure did not take it.'; return drawPr() } if (k === 'reply') { cmAns = 0; cmText = '' } await openPr(id, true)
}

// ---- one pull request, in three tabs: Overview (what it is and where it stands), Review (the review hub's own review: start it, keep or drop each finding,
// make a suggestion a comment) and Comments (what is being discussed). Reading changes nothing. Keep, drop and adopt change only the hub's own notes.
// Post to Azure is the one thing others see: it shows the exact words first, sends only what is ticked, and needs a second press.
type PrTab = 'over' | 'review' | 'talk'
let prId = 0, prX: Pr | null = null, prTab: PrTab = 'over', prPlan: Plan | null = null, prDone: Got | null = null, prMsg = '', prBusy = false, prPoll = 0, prSure = 0, prVote: number | null = null
const fdOpen = new Set<string>(), prPick = new Set<string>()
const VOTES: [number | null, string][] = [[null, 'Leave my vote'], [10, 'Approve'], [5, 'Approve with suggestions'], [-5, 'Wait for author'], [-10, 'Reject']]
const closePr = () => { prId = 0; prX = null; prPlan = null; prDone = null; prMsg = ''; clearTimeout(prPoll); $('#prd').hidden = true }
/** Text a review wrote: escaped, with `names` drawn as code. */
const tk = (t: string) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>')
const sevName = (s: string) => s ? s[0] + s.slice(1).toLowerCase() : ''
const since = (t: number) => (t ? ago(t) + (ago(t) === 'now' ? '' : ' ago') : '')
async function openPr(id: number, again = false) {
  if (prId !== id) { prTab = 'over'; prPlan = null; prDone = null; prMsg = ''; fdOpen.clear(); cmShow = 'open'; cmAll.clear(); cmAns = 0; cmText = '' }
  prId = id; clearTimeout(prPoll); const p = $('#prd'), box = $('#prb'); p.hidden = false
  if (!again) { p.querySelector('header b')!.textContent = 'PR ' + id; p.querySelector('header small')!.textContent = ''; box.innerHTML = ld('Reading the pull request…'); minis(box); box.scrollTop = 0; $('#pra').hidden = true; $('#prt').hidden = true }
  const r = await call('pr', { id, fresh: again }); if (prId !== id) return
  if (!r.ok || !r.pr) { if (again && prX) { prMsg = r.why ?? 'That pull request could not be read again.'; return drawPr() } box.innerHTML = `<p class="empty">${esc(r.why ?? 'That pull request could not be read.')}</p>`; $('#pra').hidden = true; $('#prt').hidden = true; return }
  prX = r.pr; drawPr()
  if (prX.running) prPoll = window.setTimeout(() => { if (prId === id && !prPlan && !document.hidden) void openPr(id, true); else if (prId === id) prPoll = window.setTimeout(() => void openPr(id, true), 5000) }, 5000) // a working review is read again every few seconds
}
/** One action on the hub's review, then the pull request is read again. */
async function rvDo(b: Record<string, unknown>) {
  if (prBusy || !prId) return; prBusy = true; prMsg = ''; drawPr(); const id = prId, r = await call('review', { id, ...b }); prBusy = false; if (prId !== id) return
  if (!r.ok) prMsg = r.why ?? 'That did not work.'; await openPr(id, true)
}
async function openPost() {
  if (!prX?.review || prBusy) return; prBusy = true; prMsg = ''; drawPr(); const id = prId, r = await call('review', { id, do: 'preview', rid: prX.review.id }); prBusy = false; if (prId !== id) return
  if (!r.ok || !r.plan) { prMsg = r.why ?? 'What would be posted could not be read.'; return drawPr() }
  prPlan = r.plan; prDone = null; prVote = null; prSure = 0; prPick.clear(); for (const i of r.plan.items) if (i.state === 'keep' && !i.posted && !i.outdated) prPick.add(i.key)
  drawPr(); $('#prb').scrollTop = 0
}
async function sendPost() {
  if (!prX?.review || !prPlan || prBusy) return
  if (Date.now() - prSure > 6000) { prSure = Date.now(); drawPr(); return void setTimeout(() => { if (prPlan && !prBusy && Date.now() - prSure >= 6000) drawPr() }, 6100) } // the first press only arms it
  prBusy = true; drawPr(); const id = prId, r = await call('review', { id, do: 'post', rid: prX.review.id, keys: [...prPick], vote: prVote, sure: true }); prBusy = false; prSure = 0; if (prId !== id) return
  if (!r.ok) { prMsg = r.why ?? 'Posting did not work. Nothing may have been sent.'; return drawPr() }
  prDone = r; drawPr(); $('#prb').scrollTop = 0
}
function drawPr() {
  const x = prX; if (!x) return; const p = $('#prd'), box = $('#prb'), bar = $('#pra'), tabs = $('#prt'), top = box.scrollTop
  const sec = (name: string, n: number | null, body: string) => `<h2>${esc(name)}${n ? `<b>${n}</b>` : ''}</h2>${body}`, none = (t: string) => `<p class="empty">${esc(t)}</p>`, msg = prMsg ? `<p class="prm">${pi('warn', 15)}${esc(prMsg)}</p>` : ''
  p.querySelector('header small')!.textContent = x.repo
  const all = x.review?.findings ?? [], live = all.filter((f) => f.state !== 'drop'), gone = all.filter((f) => f.state === 'drop'), topost = live.filter((f) => !f.posted).length, open = (x.threads ?? []).filter((t) => t.open), shut = (x.threads ?? []).length - open.length
  // ---- what would be posted, and after it what happened
  if (prPlan) {
    tabs.hidden = true; const pl = prPlan, n = prPick.size
    if (prDone) {
      const res = prDone.results ?? [], name = (k: string) => k === 'vote' ? 'Your vote' : pl.items.find((i) => i.key === k)?.title ?? pl.resolve.find((i) => i.key === k)?.title ?? k, bad = res.filter((q) => !q.ok).length
      box.innerHTML = `<div class="prh"><h1>${bad ? `${res.length - bad} of ${res.length} posted` : 'Posted to Azure'}</h1><p>${bad ? 'What did not go is marked below. Nothing was sent twice.' : 'The author sees it on the pull request now.'}</p></div>` + sec('What was sent', res.length, res.map((q) => `<div class="rw"><i class="dot ${q.ok ? 'ok' : 'bad'}"></i><span><b>${tk(name(q.key))}</b><small>${esc(q.ok ? (q.why || 'Sent') : (q.why || 'Not sent'))}</small></span></div>`).join(''))
      bar.innerHTML = `<button class="pri" data-rv="posted">${pi('check', 17)}Done</button>${x.url ? `<button data-url="${esc(x.url)}">${pi('out', 16)}Open</button>` : ''}`; bar.hidden = false; return
    }
    const row = (key: string, tag: string, c: string, title: string, sub: string, text: string, off: boolean) => `<div class="pk${off ? ' off' : ''}"><label><input type="checkbox" data-pk="${esc(key)}"${prPick.has(key) ? ' checked' : ''}${off ? ' disabled' : ''}><span><u class="${esc(c)}">${esc(tag)}</u><b>${tk(title)}</b><small>${esc(sub)}</small></span></label><details><summary>Show the comment</summary><pre>${esc(text)}</pre></details></div>`
    box.innerHTML = `<div class="prh"><h1>Post to Azure</h1><p>${esc(pl.me ? `Sent as ${pl.me}. ` : 'Sent as you. ')}Tick what the author should see. Each one becomes a comment on the pull request.</p></div>${msg}`
      + (pl.stale ? `<p class="prm">${pi('warn', 15)}The author pushed after this review. A comment on a line that changed is posted without its line.</p>` : '')
      + sec('Comments', pl.items.length, pl.items.length ? pl.items.map((i) => row(i.key, sevName(i.sev), i.sev === 'BLOCKER' ? 'bad' : i.sev === 'MAJOR' ? 'warn' : '', i.title, i.posted ? 'Already posted' : [i.where, i.inline ? 'on its line' : 'general comment', i.outdated ? 'code changed since the review' : ''].filter(Boolean).join(' · '), i.text, i.posted)).join('') : none('No finding is left to post. Dropped ones are not offered.'))
      + (pl.resolve.length ? sec('Replies to earlier comments', pl.resolve.length, pl.resolve.map((i) => row(i.key, i.kind === 'fixed' ? 'Fixed' : i.kind === 'answered' ? 'Answered' : 'Reply', i.kind === 'fixed' ? 'ok' : '', i.title, i.done ? 'Already done' : i.kind === 'reply' ? 'replies, stays open' : 'replies and closes it', i.text, i.done)).join('')) : '')
      + sec('Your vote', null, `<div class="vt">${VOTES.map(([v, t]) => `<button data-vote="${v ?? ''}" aria-pressed="${prVote === v}">${esc(t)}${v !== null && v === pl.suggested ? '<small>fits the review</small>' : ''}${v !== null && v === pl.vote && v !== 0 ? '<small>your vote now</small>' : ''}</button>`).join('')}</div>`)
    const what = [n ? `${n} comment${n === 1 ? '' : 's'}` : '', prVote !== null ? 'vote' : ''].filter(Boolean).join(' and '), armed = Date.now() - prSure < 6000
    bar.innerHTML = `<button data-rv="unpost">Back</button><button class="pri${armed ? ' arm' : ''}" data-rv="send"${!what || prBusy ? ' disabled' : ''}>${prBusy ? 'Posting…' : armed ? 'Press again to post' : what ? 'Post ' + what : 'Nothing ticked'}</button>`; bar.hidden = false; box.scrollTop = top; return
  }
  // ---- the three tabs
  tabs.hidden = false; tabs.innerHTML = ([['over', 'Overview', 0], ['review', 'Review', topost], ['talk', 'Comments', open.length]] as [PrTab, string, number][]).map(([k, t, n]) => `<button data-prtab="${k}" aria-selected="${prTab === k}">${t}${n ? `<b>${n}</b>` : ''}</button>`).join('')
  const fd = (f: Fd) => `<details class="fd${f.state === 'drop' ? ' dim' : ''}" data-fd="${esc(f.id)}"${fdOpen.has(f.id) ? ' open' : ''}><summary><u class="${esc(f.c)}">${esc(sevName(f.sev))}</u><span>${tk(f.title)}</span>${f.posted ? `<em class="ok">${pi('check', 13)}Posted</em>` : f.state === 'keep' ? '<em class="ok">Keep</em>' : f.outdated ? '<em class="warn">Code changed</em>' : ''}</summary>${f.where ? `<code>${esc(f.where)}</code>` : ''}${f.failure ? `<p><small>What goes wrong</small>${tk(f.failure)}</p>` : ''}${f.fix ? `<p><small>${f.sev === 'SUGGESTION' ? 'Suggestion' : 'Fix'}</small>${tk(f.fix)}</p>` : ''}`
    + (f.posted ? '<p class="pst">It is a comment on the pull request already.</p>' : f.state === 'drop' ? `<div class="fa"><button data-rv="mark" data-fid="${esc(f.id)}" data-st=""${prBusy ? ' disabled' : ''}>Take it back</button></div>` : `<div class="fa"><button data-rv="mark" data-fid="${esc(f.id)}" data-st="${f.state === 'keep' ? '' : 'keep'}" aria-pressed="${f.state === 'keep'}"${prBusy ? ' disabled' : ''}>${pi('check', 15)}Keep</button><button data-rv="mark" data-fid="${esc(f.id)}" data-st="drop"${prBusy ? ' disabled' : ''}>${pi('x', 15)}Drop</button></div>`) + '</details>'
  const run = x.running, rv = x.review
  const body: Record<PrTab, () => string> = {
    over: () => `<div class="prh"><h1>${esc(x.title)}</h1><p>${esc([x.author, x.at ? 'opened ' + since(x.at) : ''].filter(Boolean).join(' · '))}</p><p class="br"><code>${esc(x.source)}</code>${pi('next', 13)}<code>${esc(x.target)}</code></p>${x.vote ? `<div class="tg"><u class="${esc(x.vote.c)}">${esc(x.vote.t)}</u></div>` : ''}</div>`
      + `<div class="prf">${x.facts.map((f) => `<div><small>${esc(f.k)}</small><b class="${esc(f.c ?? '')}">${esc(f.v)}</b>${f.sub ? `<em>${esc(f.sub)}</em>` : ''}</div>`).join('')}</div>`
      + sec('Review', null, `<button class="rw nx" data-prtab="review"><i class="dot ${run ? 'warn' : esc(rv?.c ?? '')}"></i><span><b>${esc(run ? run.mode + ' is running' : rv ? rv.t : 'Not reviewed yet')}</b><small>${esc(run ? run.phase : rv ? `${live.length} finding${live.length === 1 ? '' : 's'}${topost ? `, ${topost} not posted` : ''}${rv.at ? ' · ' + since(rv.at) : ''}` : 'Start one from the Review tab')}</small></span><i class="ch">${pi('next', 16)}</i></button>`)
      + sec('Reviewers', x.reviewers.length, x.reviewers.length ? x.reviewers.map((v) => `<div class="rw rvw">${mug(v.name, '', true)}<span><b>${esc(v.name)}</b>${v.req ? '<small>Required</small>' : ''}</span><u class="${esc(v.c)}">${esc(v.t)}</u></div>`).join('') : none('Nobody is asked to review it yet.'))
      + (x.desc ? sec('Description', null, `<div class="ds mk">${cmd(x.desc)}</div>`) : '')
      + (x.wi.length ? sec('Linked work', x.wi.length, `<div class="chips">${x.wi.map((w) => `<button data-go="q:what is ${esc(w)}?">${esc(w)}</button>`).join('')}</div>`) : ''),
    review: () => msg
      + (run ? `<div class="rvr"><i>${pi('spin', 18)}</i><span><b>${esc(run.mode)} is running</b><small>${esc(run.phase)}${run.at ? ' · started ' + esc(since(run.at)) : ''}</small></span><button data-rv="cancel"${prBusy ? ' disabled' : ''}>Stop</button></div><p class="empty">It runs on the review hub. You can close this; your phone rings when it is ready.</p>` : '')
      + (rv ? `<div class="prv"><b class="${esc(rv.c)}">${esc(rv.t)}</b><span>${[rv.counts.map((c) => `${c.n} ${esc(c.k.toLowerCase())}`).join(' · '), esc(rv.mode), esc(since(rv.at))].filter(Boolean).join(' · ')}</span></div>` : run ? '' : none('This pull request has no review yet.'))
      + (rv ? (live.length ? sec('Findings', live.length, `<p class="hint">Open one to read it. Keep what the author should fix, drop what is wrong or not worth it. Then post.</p>` + live.map(fd).join('')) : sec('Findings', null, none(all.length ? 'Every finding is dropped.' : 'It found nothing to fix.'))) : '')
      + (rv?.suggestions.length ? sec('Suggestions', rv.suggestions.length, `<p class="hint">Reuse and performance ideas. They are not posted unless you add them.</p>` + rv.suggestions.map((s) => `<details class="fd" data-fd="s${esc(s.id)}"${fdOpen.has('s' + s.id) ? ' open' : ''}><summary><u>${esc(sevName(s.kind.toUpperCase()))}</u><span>${tk(s.title)}</span>${s.added ? `<em class="ok">${pi('check', 13)}Added</em>` : ''}</summary>${s.where ? `<code>${esc(s.where)}</code>` : ''}${s.detail ? `<p>${tk(s.detail)}</p>` : ''}${s.existing ? `<p><small>Existing code</small>${esc(s.existing)}</p>` : ''}${s.effort ? `<p><small>Effort</small>${esc(({ S: 'Small', M: 'Medium', L: 'Large' } as Record<string, string>)[s.effort] ?? s.effort)}</p>` : ''}<div class="fa"><button data-rv="adopt" data-sid="${esc(s.id)}"${s.added || prBusy ? ' disabled' : ''}>${pi('plus', 15)}${s.added ? 'Added to the comments' : 'Add to the comments'}</button></div></details>`).join('')) : '')
      + (gone.length ? sec('Dropped', gone.length, gone.map(fd).join('')) : '')
      + (run ? '' : sec(rv ? 'Review again' : 'Start a review', null, `<div class="rvs"><button data-rv="start" data-mode="full"${prBusy ? ' disabled' : ''}><b>Full review</b><small>Everything, with the deep bug hunt</small></button><button data-rv="start" data-mode="quick"${prBusy ? ' disabled' : ''}><b>Quick review</b><small>One careful pass</small></button>${rv && live.length ? `<button data-rv="start" data-mode="recheck"${prBusy ? ' disabled' : ''}><b>Re-check</b><small>Only whether the kept findings are fixed</small></button>` : ''}<button data-go="q:review pull request ${x.id}"${x.here ? '' : ' disabled'}><b>In a terminal</b><small>${x.here ? 'On your computer, where you can steer it. Its result stays there' : esc(x.repo) + ' is not on your computer'}</small></button></div>`)),
    talk: () => {
      if (!x.threads) return none('The comments could not be read from your computer.')
      const list = cmShow === 'open' ? open : x.threads.filter((t) => !t.open), by = new Map<string, typeof list>()
      for (const t of [...list].sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.file.localeCompare(b.file) || a.line - b.line || b.at - a.at)) by.set(t.file, [...(by.get(t.file) ?? []), t])
      const card = (t: (typeof list)[number]) => { const long = t.text.length > 420 || t.text.split('\n').length > 9, sev = /^\s*🔴/u.test(t.text) ? ' bad' : /^\s*🟡/u.test(t.text) ? ' warn' : /^\s*🔵/u.test(t.text) ? ' info' : ''
        return `<div class="cm${sev}"><div class="who">${mug(t.by, '', true)}<b>${esc(t.by)}</b>${t.line ? `<u>line ${t.line}</u>` : ''}<em>${esc(ago(t.at))}</em></div><div class="tx mk${long && !cmAll.has(t.id) ? ' clamp' : ''}">${cmd(t.text)}</div>${long ? `<button class="more" data-cmall="${t.id}">${cmAll.has(t.id) ? 'Show less' : 'Show all of it'}</button>` : ''}`
          + (t.last ? `<div class="rp"><div class="who">${mug(t.last.by, '', true)}<b>${esc(t.last.by)}</b><em>${t.replies > 1 ? `last of ${t.replies} replies` : 'replied'}</em></div><div class="mk">${cmd(t.last.text)}</div></div>` : '')
          + (t.id ? (cmAns === t.id ? `<div class="ca"><textarea data-cmtext rows="3" placeholder="Your answer" aria-label="Your answer">${esc(cmText)}</textarea><div><button data-cmx>Cancel</button><button class="pri${armed(t.id, 'reply') ? ' arm' : ''}" data-cmsend="${t.id}"${prBusy ? ' disabled' : ''}>${prBusy ? 'Sending…' : armed(t.id, 'reply') ? 'Press again to send' : 'Send to Azure'}</button></div></div>` : `<div class="cb"><button data-cmans="${t.id}">${pi('msg', 14)}Answer</button><button class="${armed(t.id, 'resolve') ? 'arm' : ''}" data-cmres="${t.id}" data-open="${t.open ? '' : '1'}"${prBusy ? ' disabled' : ''}>${armed(t.id, 'resolve') ? 'Press again' : t.open ? pi('check', 14) + 'Close it' : 'Open it again'}</button></div>`) : '') + '</div>' }
      return msg + `<div class="seg"><button data-cms="open" aria-pressed="${cmShow === 'open'}">Open<b>${open.length}</b></button><button data-cms="shut" aria-pressed="${cmShow === 'shut'}">Closed<b>${shut}</b></button></div>`
        + (list.length ? [...by].map(([file, ts]) => { const cut = file.lastIndexOf('/'); return `<h3 class="cf">${file ? `<b>${esc(file.slice(cut + 1))}</b><small>${esc(cut > 0 ? file.slice(0, cut) : '')}</small>` : '<b class="gen">General</b><small></small>'}<em>${ts.length}</em></h3>${ts.map(card).join('')}` }).join('') : none(cmShow === 'open' ? 'No comment is open on this pull request.' : 'No comment is closed yet.'))
    },
  }
  box.innerHTML = body[prTab](); box.scrollTop = top
  const first = run ? `<button class="pri" data-prtab="review">${pi('spin', 17)}Review is running</button>` : rv && topost ? `<button class="pri" data-rv="post"${prBusy ? ' disabled' : ''}>${pi('up', 17)}Post to Azure</button>` : rv ? `<button class="pri" data-prtab="review">${pi('check', 17)}See the review</button>` : `<button class="pri" data-rv="start" data-mode="full"${prBusy ? ' disabled' : ''}>${pi('play', 17)}Review it</button>`
  bar.innerHTML = `${first}${x.url ? `<button data-url="${esc(x.url)}">${pi('out', 16)}Open</button>` : ''}<button data-go="q:what is the state of pull request ${x.id}, and what is left before it can merge?">${pi('msg', 16)}Ask</button>`; bar.hidden = false
}
function prClick(e: Event) {
  const t = e.target as HTMLElement, tab = t.closest<HTMLElement>('[data-prtab]'), a = t.closest<HTMLButtonElement>('[data-rv]'), v = t.closest<HTMLElement>('[data-vote]'), x = prX
  const cs = t.closest<HTMLElement>('[data-cms]'), ca = t.closest<HTMLElement>('[data-cmall]'), an = t.closest<HTMLElement>('[data-cmans]'), se = t.closest<HTMLElement>('[data-cmsend]'), re = t.closest<HTMLElement>('[data-cmres]')
  if (an) { cmAns = Number(an.dataset.cmans); cmText = ''; prMsg = ''; drawPr(); return void document.querySelector<HTMLTextAreaElement>('[data-cmtext]')?.focus() } if (t.closest('[data-cmx]')) { cmAns = 0; cmText = ''; return drawPr() }
  if (se) return void cmDo(Number(se.dataset.cmsend), 'reply'); if (re) return void cmDo(Number(re.dataset.cmres), 'resolve', re.dataset.open === '1')
  if (cs) { cmShow = cs.dataset.cms as 'open' | 'shut'; drawPr(); $('#prb').scrollTop = 0; return } if (ca) { const n = Number(ca.dataset.cmall); if (cmAll.has(n)) cmAll.delete(n); else cmAll.add(n); return drawPr() }
  if (tab) { prTab = tab.dataset.prtab as PrTab; prMsg = ''; drawPr(); $('#prb').scrollTop = 0; return } if (v) { prVote = v.dataset.vote === '' ? null : Number(v.dataset.vote); prSure = 0; return drawPr() }
  if (!a || a.disabled || !x) return; const k = a.dataset.rv!
  if (k === 'start') { prTab = 'review'; void rvDo({ do: 'start', mode: a.dataset.mode }) } else if (k === 'cancel' && x.running) void rvDo({ do: 'cancel', rid: x.running.id })
  else if (k === 'mark' && x.review) void rvDo({ do: 'mark', rid: x.review.id, fid: a.dataset.fid, state: a.dataset.st })
  else if (k === 'adopt' && x.review) void rvDo({ do: 'adopt', rid: x.review.id, sid: a.dataset.sid })
  else if (k === 'post') void openPost(); else if (k === 'send') void sendPost()
  else if (k === 'unpost') { prPlan = null; prMsg = ''; drawPr() } else if (k === 'posted') { prPlan = null; prDone = null; prTab = 'review'; void openPr(prId, true) }
}

// ---- the phone's own Back (the gesture or the button) closes what is open on top, and only leaves the app when nothing is.
// Each screen that opens adds one step to the history; closing it by its own button takes that step away again, so the two never drift apart.
function backLayers() {
  const LAYERS: [string, string][] = [['#sheet', '#sheet [data-back]'], ['#asks', '[data-askx]'], ['#prd', '[data-prx]'], ['#tmd', '[data-tmx]'], ['#pg', '[data-pgx]']]
  let byBack = 0, skip = 0
  const z = (e: HTMLElement) => Number(getComputedStyle(e).zIndex) || 0
  for (const [sel] of LAYERS) { let was = !$(sel).hidden; new MutationObserver(() => {
    const now = !$(sel).hidden; if (now === was) return; was = now // "hidden" written again without a change is not an opening or a closing
    if (now) return void history.pushState({ cx: sel }, '')
    if (byBack > 0) byBack--; else { skip++; history.back() } // closed by its own button: drop its step
  }).observe($(sel), { attributes: true, attributeFilter: ['hidden'] }) }
  window.addEventListener('popstate', () => {
    if (skip > 0) return void skip--
    const open = LAYERS.map(([sel, x], i) => ({ e: $(sel), x, i })).filter((l) => !l.e.hidden).sort((a, b) => z(b.e) - z(a.e) || a.i - b.i)[0]; if (!open) return
    byBack++; $(open.x).click()
    if (!open.e.hidden) { byBack--; history.pushState({ cx: 'stay' }, '') } // Back inside a screen (out of Post to Azure): the screen stays, and so does its step
  })
}

// ---- the team: a card per person, and one person in three tabs (Today, Work items, Pull requests). It only reads.
interface Mate { name: string; ini: string; prs: number; wait: number; bad: number; owes: number; day: { n: number; done: number; planned: number; pct: number; state: string } | null }
interface TeamV { cad: boolean; sum: { k: string; v: string; c?: string }[]; people: Mate[] }
interface Member { name: string; ini: string; prs: Row[]; owes: Row[]; facts: { k: string; v: string; sub?: string; c?: string }[]; dayWhy: string; itemsWhy: string
  day: { n: number; done: number; planned: number; pct: number; state: string; tasks: { t: string; st: string; est: number; act: number; cat: string; extra: boolean }[]; standup: { k: string; t: string }[] | null; overdue: { t: string; date: string }[] } | null
  items: { id: string; t: string; type: string; state: string; pr: number; ver: string }[] | null }
type TmTab = 'day' | 'items' | 'prs'
let tmName = '', tmX: Member | null = null, tmTab: TmTab = 'day', teamQ = ''
const hue = (n: string) => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
const face = (ini: string, name: string) => `<i class="av" style="--h:${hue(name)}">${esc(ini)}</i>`
const dayLine = (d: Mate['day']) => !d ? '' : d.n ? `<div class="ld2"><div class="bar"><i class="${d.state === 'over' ? 'warn' : ''}" style="width:${d.pct}%"></i></div><small>${d.planned} h planned · ${d.done} of ${d.n} done</small></div>` : '<small class="np">No plan today</small>'
function drawTeam(box: HTMLElement, t: TeamV, note?: string) {
  const q = teamQ.trim().toLowerCase(), list = q ? t.people.filter((p) => p.name.toLowerCase().includes(q)) : t.people, need = list.filter((p) => p.wait || p.bad), rest = list.filter((p) => !p.wait && !p.bad)
  const card = (p: Mate) => `<button class="tm" data-go="tm:${esc(p.name)}">${face(p.ini, p.name)}<span><b>${esc(p.name)}</b><small>${esc([p.prs ? `${p.prs} pull request${p.prs === 1 ? '' : 's'}` : 'No open pull request', p.owes ? `owes ${p.owes} review${p.owes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '))}</small>${p.wait || p.bad ? `<div class="tg">${p.wait ? `<u class="warn">${p.wait} wait${p.wait === 1 ? 's' : ''} for you</u>` : ''}${p.bad ? `<u class="bad">${p.bad} with conflicts</u>` : ''}</div>` : ''}${dayLine(p.day)}</span><i class="ch">${pi('next', 16)}</i></button>`
  const grp = (name: string, l: Mate[]) => l.length ? `<h2>${name}<b>${l.length}</b></h2><div class="tml">${l.map(card).join('')}</div>` : ''
  const had = document.activeElement?.id === 'teamq'
  box.innerHTML = `<div class="prf tsum">${t.sum.map((f) => `<div><small>${esc(f.k)}</small><b class="${esc(f.c ?? '')}">${esc(f.v)}</b></div>`).join('')}</div>${note ? `<p class="empty">${esc(note)}</p>` : ''}`
    + (t.people.length > 6 ? `<input id="teamq" type="search" placeholder="Find a person" aria-label="Find a person" autocomplete="off" value="${esc(teamQ)}">` : '')
    + (list.length ? grp('Needs you', need) + grp(need.length ? 'Everyone else' : 'People', rest) : `<p class="empty">${t.people.length ? 'Nobody by that name.' : 'Nobody has an open pull request or a Cadence day today.'}</p>`)
  const i = box.querySelector<HTMLInputElement>('#teamq'); if (i) { i.addEventListener('input', () => { teamQ = i.value; drawTeam(box, t, note) }); if (had) { i.focus(); i.setSelectionRange(i.value.length, i.value.length) } }
}
const closeTm = () => { tmName = ''; tmX = null; $('#tmd').hidden = true }
async function openTm(name: string, again = false) {
  if (tmName !== name) tmTab = 'day'; tmName = name; const p = $('#tmd'), box = $('#tmb'); p.hidden = false
  if (!again) { p.querySelector('header b')!.textContent = name; p.querySelector('header small')!.textContent = 'Team'; box.innerHTML = ld(`Reading ${esc(name.split(' ')[0] ?? name)}’s day, work items and pull requests…`); minis(box); box.scrollTop = 0; $('#tma').hidden = true; $('#tmt').hidden = true }
  const r = await call('member', { name }); if (tmName !== name) return
  if (!r.ok || !r.m) { box.innerHTML = `<p class="empty">${esc(r.why ?? 'That person could not be read.')}</p>`; $('#tma').hidden = true; $('#tmt').hidden = true; return }
  tmX = r.m; drawTm()
}
function drawTm() {
  const x = tmX; if (!x) return; const box = $('#tmb'), tabs = $('#tmt'), bar = $('#tma'), top = box.scrollTop, first = x.name.split(' ')[0] ?? x.name
  const sec = (name: string, n: number | null, body: string) => `<h2>${esc(name)}${n ? `<b>${n}</b>` : ''}</h2>${body}`, none = (t: string) => `<p class="empty">${esc(t)}</p>`
  const prRow = (r: Row) => `<button class="rw nx" data-go="${esc(r.go ?? '')}"><i class="id">${esc(r.id ?? '')}</i><span><b>${esc(r.t)}</b><small>${esc(r.sub ?? '')}${r.at ? ' · ' + esc(since(r.at)) : ''}</small>${r.tags?.length ? `<div class="tg">${r.tags.map((t) => `<u class="${esc(t.c)}">${esc(t.t)}</u>`).join('')}</div>` : ''}</span><i class="ch">${pi('next', 16)}</i></button>`
  tabs.hidden = false; tabs.innerHTML = ([['day', 'Today', x.day?.n ?? 0], ['items', 'Work items', x.items?.length ?? 0], ['prs', 'Pull requests', x.prs.length + x.owes.length]] as [TmTab, string, number][]).map(([k, t, n]) => `<button data-tmtab="${k}" aria-selected="${tmTab === k}">${t}${n ? `<b>${n}</b>` : ''}</button>`).join('')
  const d = x.day, ST: Record<string, [string, string]> = { done: ['check', 'ok'], doing: ['play', 'act'], todo: ['dot', ''] }
  const byState = new Map<string, NonNullable<Member['items']>>(); for (const i of x.items ?? []) byState.set(i.state, [...(byState.get(i.state) ?? []), i])
  const body: Record<TmTab, () => string> = {
    day: () => `<div class="tmh">${face(x.ini, x.name)}<span><h1>${esc(x.name)}</h1>${d ? `<p>${d.n ? `${d.planned} h planned of 8 · ${d.done} of ${d.n} done` : 'Has not planned today yet'}</p>` : ''}</span></div>${d && d.n ? `<div class="bar big"><i class="${d.state === 'over' ? 'warn' : ''}" style="width:${d.pct}%"></i></div>` : ''}`
      + `<div class="prf">${x.facts.map((f) => `<div><small>${esc(f.k)}</small><b class="${esc(f.c ?? '')}">${esc(f.v)}</b>${f.sub ? `<em>${esc(f.sub)}</em>` : ''}</div>`).join('')}</div>`
      + (d ? (d.standup ? sec('Standup', null, d.standup.map((s) => `<div class="su"><small>${esc(s.k)}</small><p>${esc(s.t)}</p></div>`).join('')) : '')
        + sec('Plan for today', d.n, d.tasks.length ? d.tasks.map((k) => `<div class="dl ${k.st}"><i class="${ST[k.st]?.[1] ?? ''}">${pi(ST[k.st]?.[0] ?? 'dot', k.st === 'todo' ? 9 : 15)}</i><span>${esc(k.t)}<small>${esc([k.cat, k.extra ? 'not planned' : ''].filter(Boolean).join(' · '))}</small></span><em>${k.st === 'done' && k.act ? k.act : k.est} h</em></div>`).join('') : none(`${first} has no task in Cadence for today.`))
        + (d.overdue.length ? sec('Overdue', d.overdue.length, d.overdue.map((o) => `<div class="rw"><i class="dot warn"></i><span><b>${esc(o.t)}</b><small>planned for ${esc(o.date)}</small></span></div>`).join('')) : '')
        : none(x.dayWhy || 'The day could not be read from Cadence.')),
    items: () => x.items ? (x.items.length ? [...byState].sort((a, b) => b[1].length - a[1].length).map(([st, l]) => sec(st, l.length, l.map((i) => `<button class="rw" data-go="q:what is ${esc(i.id)}?"><i class="id">${esc(i.id)}</i><span><b>${esc(i.t)}</b><small>${esc([i.type, i.ver].filter(Boolean).join(' · '))}</small></span>${i.pr ? `<em>P${i.pr}</em>` : ''}</button>`).join(''))).join('') + '<p class="empty">Tap one to ask Cortex about it.</p>' : none(`No open work item is assigned to ${first} in TFS.`)) : none(x.itemsWhy || 'TFS could not be read.'),
    prs: () => sec('Their pull requests', x.prs.length, x.prs.length ? x.prs.map(prRow).join('') : none(`${first} has no open pull request.`)) + sec('Reviews they owe', x.owes.length, x.owes.length ? x.owes.map(prRow).join('') : none('Nothing waits for their review.')),
  }
  box.innerHTML = body[tmTab](); box.scrollTop = top
  bar.innerHTML = `<button class="pri" data-go="q:what is ${esc(x.name)} working on today, and is anything of theirs stuck?">${pi('msg', 17)}Ask about ${esc(first)}</button><button data-tmsay="${esc(first)}">${pi('up', 16)}Message</button>`; bar.hidden = false
}

// ---- ask: what you said and what Cortex made of it, newest last. A job that comes out of it is started, changed or cancelled right here
const listHtml = (l: Listing) => `<small>From TFS</small><b>${esc(l.title)}</b><div class="chips">${[...l.states, ...l.stages].map((s) => `<span>${esc(s.name)} ${s.n}</span>`).join('')}</div>${l.items.map((i) => `<button type="button" class="tk" data-tk="${esc(i.id)}" data-who="${esc(i.who ?? '')}"><i>${esc(i.id)}</i><span>${esc(i.title)}<small>${esc([i.type, i.state, i.stage && 'Agent OS: ' + i.stage, i.who].filter(Boolean).join(' · '))}</small></span></button>`).join('')}`
/** An answer written as plain text with dashes, numbers and **bold** is drawn as what it is: paragraphs, lists, small headings, and marked ids. Everything is escaped first. */
const inl = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\b(PR|pull request|ticket|bug|task|story)\s+#?(\d{2,7})\b/gi, '<span class="idc">$1 $2</span>')
function md(text: string): string {
  const out: string[] = []; let list = '', para: string[] = []
  const flush = () => { if (para.length) { out.push(`<p>${para.join('<br>')}</p>`); para = [] } }, end = () => { if (list) { out.push(`</${list}>`); list = '' } }, item = (kind: string, t: string) => { flush(); if (list !== kind) { end(); out.push(`<${kind}>`); list = kind } out.push(`<li>${inl(t)}</li>`) }
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const l = raw.trim(); let m: RegExpExecArray | null
    if (!l) { flush(); end(); continue }
    if ((m = /^[-*•]\s+(.*)$/.exec(l))) { item('ul', m[1]!); continue }
    if ((m = /^\d{1,2}[.)]\s+(.*)$/.exec(l))) { item('ol', m[1]!); continue }
    end(); if ((m = /^#{1,4}\s+(.*)$/.exec(l)) ?? (m = /^\*\*([^*]+)\*\*:?$/.exec(l)) ?? (l.length < 48 ? (m = /^([A-Z][^.!?]*):$/.exec(l)) : null)) { flush(); out.push(`<h4>${esc(m![1]!)}</h4>`); continue }
    para.push(inl(l))
  }
  flush(); end(); return out.join('')
}
const dayName = (at: number) => { const d = new Date(at), t = new Date(), y = new Date(Date.now() - 86400000); return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) }
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
/** `fresh`: 1 the newest turn moves in, 2 only its answer does. */
function drawThread(down = false, fresh = 0) {
  if (scr && !deskLive() && Date.now() - scrAt > 600000) scr = false
  $('#scrm').hidden = !scr; $<HTMLInputElement>('#ask input').placeholder = scr ? 'Next step on the screen…' : chat && !rec ? 'Ask or say what to do' : 'Ask, say what to do, or “remind me…”'
  const box = $('#thread'), p = $('.askp'); p.classList.toggle('chat', chat && !rec); p.classList.toggle('rec', rec); vorb?.on(!$('#asks').hidden && !chat && !rec); $('#recent').hidden = !rec; $('[data-rec]').setAttribute('aria-pressed', String(rec)); $('[data-chat]').hidden = !thread.length
  let prev = ''
  paint(box, thread.map((t, i) => { const j = t.job ? jobs.find((x) => x.id === t.job) : null, nw = fresh && i === thread.length - 1 ? ' new' : '', d = t.at ? new Date(t.at).toDateString() : '', sep = d && d !== prev ? `<div class="dsep">${dayName(t.at!)}</div>` : ''; if (d) prev = d; return sep + (t.you ? `<div class="me${fresh === 1 ? nw : ''}">${esc(t.you)}</div>${t.at ? `<small class="tms">${clock(t.at)}</small>` : ''}` : '') + (t.dk !== undefined ? `<div class="cx job${nw}">${deskHtml(t.dk)}</div>` : t.dl !== undefined ? desk && desk.phase !== 'idle' && desk.task === t.dl && !thread.slice(i + 1).some((x) => x.dl !== undefined) ? `<div class="cx job${nw}">${deskHtml()}</div>` : `<div class="cx">Screen task “${esc(t.dl)}”: finished.</div>` : t.job ? j ? `<div class="cx job${nw}">${cardHtml(j)}</div>` : `<div class="cx">${esc(t.jt ?? 'That job')}: finished and put away.</div>` : `<div class="cx${t.wait ? ' wait' : t.k ? ' conf' + (t.k === 'q' ? ' q' : '') : ''}${nw}">${t.wait ? pload('', 'sm') : t.k ? `<i>${pi(t.k === 'q' ? 'hand' : 'check', 15)}</i>` : ''}${t.wait || t.k ? `<span>${t.html ?? ''}</span>` : t.html ?? ''}</div>`) }).join('') + nextUp(thread[thread.length - 1]))
  { const ac = $('#askc'); ac.querySelectorAll('[data-rt]').forEach((e) => e.remove()); for (const t of rts.slice(0, 4)) { const e = document.createElement('button'); e.dataset.rt = '1'; e.dataset.go = 'q:desk dive ' + t; e.innerHTML = pi('screen', 14) + ' ' + esc(t.length > 26 ? t.slice(0, 25) + '…' : t); ac.insertBefore(e, ac.querySelector('[data-chat]')) } }
  if (down) box.scrollTop = box.scrollHeight
}
function sayTurn(t: Turn) { t.at = Date.now(); thread.push(t); keepChat(); if ($('#asks').hidden) askOpen(true); chat = true; rec = false; drawThread(true, 1) }
/** What you asked before, newest first, each once. A tap puts it back in the box. */
function drawRecent() {
  const strip = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(+c)).replace(/\s+/g, ' ').trim().slice(0, 110)
  const mine = thread.filter((t) => t.you).map((t) => ({ you: t.you!, sub: t.dk ?? t.dl ? 'Screen task' : t.job ? 'Job: ' + (t.jt ?? '') : strip(t.html ?? ''), at: t.at ?? 0, pc: false }))
  const seen = new Set<string>(), l = [...mine, ...pcTalk.map((t) => ({ you: t.you, sub: t.say, at: t.at, pc: true }))].sort((x, y) => y.at - x.at).filter((t) => !seen.has(t.you.toLowerCase()) && seen.add(t.you.toLowerCase())).slice(0, 40)
  $('#recent').innerHTML = (l.length ? l.map((t) => `<button class="rw" data-re="${esc(t.you)}"><span><b>${esc(t.you)}</b><small>${t.pc ? '<u class="pc">computer</u> ' : ''}${esc(t.sub)}</small></span><em>${ago(t.at)}</em></button>`).join('') : '<p class="empty">Nothing asked yet. What you say or type here is kept, so you can say it again with one tap.</p>')
    + (rts.length ? '<h2>Saved screen tasks</h2>' + rts.map((t, i) => `<div class="rw rt"><i>${pi('screen', 15)}</i><span><b>${esc(t)}</b></span><button data-rtx="${i}" aria-label="Remove this saved task">${pi('x', 16)}</button></div>`).join('') : '')
    + (l.length ? '<div class="row" style="margin:16px 0"><button class="b" data-clear>Clear this history</button></div>' : '')
}
/** One conversation for the phone and the computer: what was asked there is read here, and the other way round. */
let pcTalk: { at: number; by: string; you: string; say: string }[] = []
const talkCall = (b: object) => fetch('/p/talk', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() }, body: JSON.stringify(b) }).then((r) => r.json() as Promise<{ talk?: typeof pcTalk }>).then((j) => { if (j.talk) pcTalk = j.talk.filter((t) => t.by === 'computer') }).catch(() => {})
const talkAdd = (t: Turn) => { if (t.you) void talkCall({ add: { you: t.you, say: t.dk ?? t.dl ? 'Screen task: ' + (t.dk ?? t.dl) : t.job ? 'Job: ' + (t.jt ?? '') : (t.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300) } }) }
/** Screen tasks you saved, to run again with one tap. */
let rts: string[] = []; try { rts = (JSON.parse(localStorage.getItem('cx.rt') ?? '[]') as string[]).filter((x) => typeof x === 'string').slice(0, 12) } catch { /* none */ }
const rtKeep = () => { try { localStorage.setItem('cx.rt', JSON.stringify(rts)) } catch { /* not kept */ } }
/** What you would likely say next, from what the answer names. */
function nextUp(t: Turn | undefined): string {
  if (!t || t.wait || t.job || t.dk !== undefined || t.dl !== undefined || !t.html || busy) return ''
  const txt = t.html.replace(/<[^>]+>/g, ' '), out: string[] = []; if (/class="tk"/.test(t.html) || /^Reminder set|^Saved|^Cancelled/.test(txt.trim())) return ''
  for (const m of txt.matchAll(/\bPR\s+#?(\d{2,7})\b/gi)) if (out.length < 2 && !out.includes('Review PR ' + m[1])) out.push('Review PR ' + m[1])
  for (const m of txt.matchAll(/\b(?:ticket|bug|story|task)\s+#?(\d{3,7})\b/gi)) if (out.length < 3 && !out.includes('Start work on ' + m[1])) out.push('Start work on ' + m[1])
  if (!out.length && !t.k) for (const q of ['What else needs me?', 'Who is blocked?']) if (q.toLowerCase() !== (t.you ?? '').toLowerCase()) out.push(q)
  return out.length ? `<div class="chips sgs">${out.slice(0, 3).map((q) => `<button data-go="q:${esc(q)}">${esc(q)}</button>`).join('')}</div>` : ''
}
type Vo = 'idle' | 'listening' | 'thinking'
function vo(state: Vo, say = '') {
  const can = voiceCan(), m = $<HTMLButtonElement>('#mic'); $('.vo').className = 'vo ' + state; m.disabled = can !== 'ok' || state === 'thinking'; m.innerHTML = pi(state === 'listening' ? 'stop' : 'mic', 26); m.setAttribute('aria-label', state === 'listening' ? 'Stop listening' : 'Talk'); if (state !== 'listening') { m.style.removeProperty('--lv'); vorb?.busy(state === 'thinking' ? 3 : 0) }
  $('#vos').textContent = say || (can !== 'ok' ? VOICE_WHY[can] : state === 'listening' ? 'Listening… tap when you are done' : state === 'thinking' ? 'Your computer is turning it into text…' : 'Tap to talk')
  const m2 = $<HTMLButtonElement>('#mic2'); m2.className = state; m2.disabled = m.disabled; m2.innerHTML = pi(state === 'listening' ? 'stop' : 'mic', 20); m2.setAttribute('aria-label', state === 'listening' ? 'Stop listening' : 'Talk'); if (state !== 'listening') m2.style.removeProperty('--lv')
  $('#vos2').textContent = say || (state === 'listening' ? 'Listening… tap the microphone when you are done' : state === 'thinking' ? 'Your computer is turning it into text…' : can !== 'ok' ? '' : '')
}
function askOpen(v: boolean) { const s = $('#asks'); if (!v) { hearing?.cancel(); window.speechSynthesis?.cancel() } if (s.hidden === !v) return; s.hidden = !v; vorb?.on(v); orb?.on(!v && on && tab === 'brain'); if (v) { const last = thread[thread.length - 1]; chat = busy || (!!last && Date.now() - (last.at ?? 0) < 180000); rec = false; vorb?.intro(); if (!hearing) vo('idle'); drawThread(true) } }
async function talk() {
  if (hearing) return hearing.stop(); if (voiceCan() !== 'ok') return; if (busy) return vo('idle', 'Still working on the last one…')
  navigator.vibrate?.(15); const m = $('#mic'), m2 = $('#mic2'), h = hearing = listen(token(), (v) => { m.style.setProperty('--lv', v.toFixed(2)); m2.style.setProperty('--lv', v.toFixed(2)); vorb?.busy(0.6 + v * 2.6); dorb?.busy(v * 3) }, (st) => { if (st === 'thinking') t0 = performance.now(); vo(st) }, (part) => { if (hearing === h) vo('listening', '“' + tidy(part) + '…”') }); vo('listening', 'Opening the microphone…'); let t0 = 0; window.speechSynthesis?.cancel()
  const r = await h.done; hearing = null; if (t0) dispatchEvent(new CustomEvent('cx:voice', { detail: Math.round(performance.now() - t0) })); dorb?.busy(0); navigator.vibrate?.(10); const text = tidy(r.text ?? '')
  if (!text) return vo('idle', r.error ?? (r.text ? 'I did not hear anything.' : '')); vo('idle'); void ask(text, true)
}
const STAGE = ['Understanding what you mean…', 'Looking at your work…', 'Still on it…']
async function ask(text: string, spoken = false, typed?: string) {
  if (!text) return
  const to = /^(?:open|go to|show)(?: the| my)? (brain|home|work|jobs|sessions?|terminals?|me|day|today|reviews?|tickets?|agent os|alerts?|team|usage)(?: (?:tab|page|screen))?$/i.exec(text)?.[1]?.toLowerCase()
  if (to && !scr) { askOpen(false); const pg = /review/.test(to) ? 'reviews' : /ticket/.test(to) ? 'tickets' : /agent/.test(to) ? 'agentos' : /alert/.test(to) ? 'alerts' : /team|usage/.test(to) ? to : ''; return pg ? void openPage(pg) : go(/brain|home/.test(to) ? 'brain' : /work|jobs/.test(to) ? 'work' : /session|terminal/.test(to) ? 'sessions' : 'home') }
  const kept = scr ? null : capture(spoken && /^(?:please\s+)?remind/i.test(text) ? text.replace(/,/g, '') : text); if (kept) return sayTurn({ you: text, html: esc(kept), k: /\?/.test(kept) ? 'q' : 'c' })
  if (busy) return; busy = true; $<HTMLButtonElement>('#ask button').disabled = true; vorb?.busy(3)
  // the last lines of this conversation go along, so a follow-up is understood
  const said2 = thread.filter((t) => !t.wait && t.you && Date.now() - (t.at ?? 0) < 1800000).slice(-6).map((t) => `You: ${t.you}\nCortex: ${t.dk ?? t.dl ? 'Screen task: ' + (t.dk ?? t.dl) : t.job ? 'Made a job: ' + (t.jt ?? '') : (t.html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)}`).join('\n').slice(-1500)
  const w: Turn = { you: text, html: STAGE[0], wait: true }; sayTurn(w); let n = 0, live = ''; const tick = setInterval(() => { n++; void call('thinking').then((x) => { if (!w.wait) return; if (x.say) live = x.say; w.html = live ? esc(live) : STAGE[Math.min(Math.floor(n / 2), STAGE.length - 1)]; drawThread() }) }, 1300)
  const r = await call('ask', { text, ...(typed && typed !== text ? { typed } : {}), ...(said2 ? { chat: said2 } : {}), auto: !spoken && $<HTMLInputElement>('#wauto').checked, ...(scr ? { desk: true, auto: !spoken, step: localStorage.getItem('cx.step') === '1' } : {}) }); clearInterval(tick); busy = false; $<HTMLButtonElement>('#ask button').disabled = false; vorb?.busy(0); w.wait = false
  if (r.deskGo) { w.dl = r.deskGo; w.html = undefined; scrSet(true); navigator.vibrate?.(12) } else if (r.deskAsk) { w.dk = r.deskAsk; w.html = undefined } else if (r.job) { w.job = r.job.id; w.jt = r.job.title; w.html = undefined; segPick = false; navigator.vibrate?.(12) } else if (r.list) w.html = listHtml(r.list); else { const t = r.say ?? r.why ?? 'That did not work.'; if (t.length < 170 && !t.includes('\n')) { w.html = esc(t); w.k = /\?\s*$/.test(t) || !r.ok ? 'q' : 'c' } else w.html = md(t) }
  if (spoken && localStorage.getItem('cx.speak') !== '0' && 'speechSynthesis' in window) { const t = (r.deskGo ? 'Started on your screen.' : r.deskAsk ? 'Press Start to work the screen.' : r.job ? r.job.title + (needs(r.job) ? '. It waits for your press.' : '. Started.') : r.list ? r.list.title : r.say ?? r.why ?? '').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').slice(0, 420); if (t) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(t)) } }
  talkAdd(w); keepChat(); drawThread(true, 2); draw()
}

// ---- what just happened, said once at the top while Cortex is open on the phone
const want = (j: Card) => j.pending ? 'ok' : j.state === 'ready' && !j.startsAt ? 'press' : j.state === 'active' && !j.sent && j.steps.some((x) => x.state === 'failed') ? 'failed' : j.state === 'active' && !j.sent && j.steps.some((x) => x.state === 'you') ? 'you' : j.sent ? 'sent' : j.state === 'done' ? 'done' : ''
let seenJ: Map<string, string> | null = null, seenS: Map<string, string> | null = null, toastT = 0, toastGo = ''
function toast(icon: string, c: string, title: string, body: string, goTo: string) { const e = $('#toast'); e.innerHTML = `<i style="--c:var(--${c})">${pi(icon, 17)}</i><span><b>${esc(title)}</b><small>${esc(body)}</small></span>`; e.hidden = true; void e.offsetWidth; e.hidden = false; toastGo = goTo; clearTimeout(toastT); toastT = window.setTimeout(() => { e.hidden = true }, 4800); navigator.vibrate?.(20) }
function notice() {
  const nj = new Map(jobs.map((j) => [j.id, want(j)])), ns = new Map(ses.map((s) => [s.tile, s.state]))
  if (seenJ && seenS) {
    for (const j of jobs) { const w = nj.get(j.id)!, o = seenJ.get(j.id); if (!w || o === w || o === undefined) continue
      const T: Record<string, [string, string, string]> = { ok: ['hand', 'warn', 'Waits for your OK'], press: ['hand', 'warn', 'Waits for your press'], failed: ['warn', 'warn', 'Did not work'], you: ['hand', 'warn', 'Needs you'], sent: ['check', 'ok', `Sent on Teams${j.to?.name ? ' to ' + j.to.name : ''}`], done: ['check', 'ok', 'Done'] }; toast(T[w]![0], T[w]![1], T[w]![2], j.title, 'j:' + j.id); break }
    for (const s of ses) if (s.state === 'idle' && seenS.get(s.tile) === 'working' && open !== s.tile) { toast('term', 'warn', 'Claude is waiting for you', s.name, 's:' + s.tile); break }
  }
  seenJ = nj; seenS = ns
}
/** Go to something by its short name: a tab, `s:` a session, `j:` a job, `q:` a question. */
function goTo(g: string) {
  if (g.startsWith('pr:')) return void openPr(Number(g.slice(3))); if (g.startsWith('tm:')) return void openTm(g.slice(3))
  // a found title or an old request is only put in the box: it is words written by others or for another moment, and must not run as a command by a tap
  if (g.startsWith('put:')) { closePr(); closeTm(); $('#pg').hidden = true; pgName = ''; askOpen(true); const i = $<HTMLInputElement>('#ask input'); i.value = g.slice(4); i.focus(); return }
  if (g.startsWith('q:')) { closePr(); closeTm(); return void ask(g.slice(2)) } if (g.startsWith('s:')) return void openSession(g.slice(2))
  if (g.startsWith('j:')) { const j = jobs.find((x) => x.id === g.slice(2)); if (j) { seg = segOf(j); segPick = true; opened.add(j.id) } askOpen(false); $('#pg').hidden = true; pgName = ''; return go('work') }
  go(g as Tab)
}

function draw() {
  const need = jobs.filter(needs).length, mark = (t: string, n: number) => { const u = document.querySelector<HTMLElement>(`nav [data-tab="${t}"] u`); if (u) { u.hidden = !n; u.textContent = String(n) } }
  mark('work', need); mark('sessions', ses.filter((s) => s.state === 'idle').length)
  if (tab === 'brain') drawBrain(); else if (tab === 'work') drawJobs(); else if (tab === 'sessions') drawSessions(); else if (tab === 'home') drawDay()
  if (!$('#asks').hidden && thread.length) drawThread()
}
let asking = false
/** One read of the state at a time: a slow answer must not land after a newer one and put a started card back to Start. */
async function refresh() { if (!on || document.hidden || busy || asking) return; asking = true; try { await call('state') } finally { asking = false } draw(); if (open) void loadTalk() }
async function act(id: string, a: string, extra: object = {}) { const r = await call('do', { do: a, id, ...extra }); if (r.say) said = r.say; else if (r.ok) said = ''; if (r.say && r.ok === false) toast('warn', 'warn', 'That did not work', r.say, ''); draw(); return r }

/** The brain on the home screen takes over the turn of the one from the opening. */
export const heroRot = (r: number): void => { orb?.rot(r) }
export function startWork(tok: () => string, goTab: (t: Tab) => void, cap: (t: string) => string | null, ready: () => void) {
  onReady = ready; token = tok; go = goTab; capture = cap; const lite = localStorage.getItem('cx.lite') === '1', few = lite ? { n: 1500 } : {}
  orb = startOrb($<HTMLCanvasElement>('#brain canvas'), { dust: false, ...few }); vorb = startOrb($<HTMLCanvasElement>('.vo canvas'), { ...few }); dorb = startOrb($<HTMLCanvasElement>('#orb canvas'), { n: lite ? 280 : 700, spin: 4, scale: 1, dot: lite ? 1.4 : 1, dust: false }); if (!lite) startSky($<HTMLCanvasElement>('#sky'))
  const fix = watchFix($<HTMLInputElement>('#ask input'), (b) => call('fix', b), () => !scr); $('#ask input').addEventListener('focus', () => fix.warm())
  $('#ask').addEventListener('submit', (e) => { e.preventDefault(); const i = $<HTMLInputElement>('#ask input'), t = i.value.trim(); if (!t || i.readOnly) return; void fix.take(t).then((text) => { i.value = ''; i.blur(); void ask(text, false, t) }) })
  $<HTMLInputElement>('#wauto').checked = localStorage.getItem('cx.auto') !== '0'; $('#wauto').addEventListener('change', () => localStorage.setItem('cx.auto', $<HTMLInputElement>('#wauto').checked ? '1' : '0'))
  // the dock's middle button: a tap opens Ask, holding it starts listening right away
  const o = $('#orb'); let hold = 0, held = false
  o.addEventListener('pointerdown', () => { held = false; hold = window.setTimeout(() => { held = true; askOpen(true); void talk() }, 380) }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) o.addEventListener(ev, () => clearTimeout(hold))
  o.addEventListener('click', () => { if (held) { held = false; return } askOpen(true) }); o.addEventListener('contextmenu', (e) => e.preventDefault())
  $('#mic').addEventListener('click', () => void talk()); $('#mic2').addEventListener('click', () => void talk()); $('[data-askx]').addEventListener('click', () => askOpen(false)); $('#asks').addEventListener('click', (e) => { if (e.target === e.currentTarget) askOpen(false) })
  $('#tview').addEventListener('click', () => { chat = false; rec = false; drawThread(); vorb?.intro() })
  $('[data-hist]').addEventListener('click', () => { askOpen(true); rec = true; drawRecent(); drawThread(); void talkCall({}).then(() => { if (rec) drawRecent() }) })
  $('[data-rec]').addEventListener('click', () => { rec = !rec; if (rec) { drawRecent(); void talkCall({}).then(() => { if (rec) drawRecent() }) } drawThread(true) }); $('[data-chat]').addEventListener('click', () => { chat = true; drawThread(true) })
  $('#recent').addEventListener('click', (e) => { const t = e.target as HTMLElement, b = t.closest<HTMLElement>('[data-re]'), x = t.closest<HTMLElement>('[data-rtx]'); if (x) { rts.splice(Number(x.dataset.rtx), 1); rtKeep(); drawRecent(); return drawThread() } if (t.closest('[data-clear]')) { thread = thread.filter((x) => x.wait); keepChat(); rec = false; chat = false; return drawThread() } if (b) { rec = false; drawThread(true); const i = $<HTMLInputElement>('#ask input'); i.value = b.dataset.re!; i.focus() } })
  $('#askc').addEventListener('click', (e) => { const f = (e.target as HTMLElement).closest<HTMLElement>('[data-fill]'); if (f) { const i = $<HTMLInputElement>('#ask input'); i.value = f.dataset.fill!; i.focus() } })
  $('#toast').addEventListener('click', () => { $('#toast').hidden = true; if (toastGo) goTo(toastGo) })
  $('#wseg').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-seg]'); if (b) { seg = b.dataset.seg as Seg; segPick = true; drawJobs() } })
  $('[data-pgx]').addEventListener('click', () => { pgName = ''; $('#pg').hidden = true }); $('[data-pgr]').addEventListener('click', () => void openPage(pgName, true))
  $('[data-prx]').addEventListener('click', () => { if (prPlan && !prDone) { prPlan = null; prMsg = ''; drawPr() } else closePr() }); $('[data-prr]').addEventListener('click', () => { if (prId && !prPlan) void openPr(prId, true) })
  $('#prd').addEventListener('click', prClick)
  $('#prd').addEventListener('input', (e) => { const x = (e.target as HTMLElement).closest<HTMLTextAreaElement>('[data-cmtext]'); if (x) cmText = x.value })
  $('#pg').addEventListener('click', prsClick)
  $('#pg').addEventListener('input', (e) => { const q = (e.target as HTMLElement).closest<HTMLInputElement>('#plq'); if (!q) return; prsQ = q.value; prsMax = 40; drawPrs(true) })
  backLayers()
  $('[data-tmx]').addEventListener('click', closeTm); $('[data-tmr]').addEventListener('click', () => { if (tmName) void openTm(tmName, true) })
  $('#tmd').addEventListener('click', (e) => { const t = e.target as HTMLElement, tab = t.closest<HTMLElement>('[data-tmtab]'), say = t.closest<HTMLElement>('[data-tmsay]')
    if (tab) { tmTab = tab.dataset.tmtab as TmTab; drawTm(); $('#tmb').scrollTop = 0 }
    else if (say) { closeTm(); $('#pg').hidden = true; pgName = ''; askOpen(true); const i = $<HTMLInputElement>('#ask input'); i.value = `tell ${say.dataset.tmsay} `; i.focus() } }) // the words are yours: it is sent only after you finish the sentence and it is read back
  $('#prd').addEventListener('change', (e) => { const c = (e.target as HTMLElement).closest<HTMLInputElement>('[data-pk]'); if (!c) return; if (c.checked) prPick.add(c.dataset.pk!); else prPick.delete(c.dataset.pk!); prSure = 0; drawPr() })
  $('#prd').addEventListener('toggle', (e) => { const d = e.target as HTMLDetailsElement, k = d.dataset?.fd; if (k) { if (d.open) fdOpen.add(k); else fdOpen.delete(k) } }, true)
  // tiles and rows: go to a tab, a page, a session, a job, or ask the question written on them
  document.addEventListener('click', (e) => { const t = e.target as HTMLElement, p = t.closest<HTMLElement>('[data-pg]'), b = t.closest<HTMLElement>('[data-go]'), u = t.closest<HTMLElement>('[data-url]'); if (u) { if (/^https:\/\//.test(u.dataset.url ?? '')) window.open(u.dataset.url, '_blank', 'noopener') } else if (p) void openPage(p.dataset.pg!); else if (b) goTo(b.dataset.go!) })
  document.addEventListener('click', async (e) => { // a task on the computer's screen
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-dk]'); if (!b) return; const a = b.dataset.dk!
    if (a === 'drop') { const t = [...thread].reverse().find((x) => x.dk !== undefined); if (t) { t.dk = undefined; t.html = 'Cancelled. Nothing was started.'; t.k = 'c' } keepChat(); return drawThread() }
    if (a === 'save') { const t = desk?.task; if (t && !rts.includes(t)) { rts = [t, ...rts].slice(0, 12); rtKeep() } drawThread(); return draw() }
    b.disabled = true
    if (a === 'look') { // one picture of the screen, drawn here and kept nowhere
      const r = await call('desk', { do: 'look' }); b.disabled = false; if (!r.img) return toast('warn', 'warn', 'No picture', r.why ?? 'I could not take a picture of the screen.', '')
      const o = document.createElement('div'), cv = document.createElement('canvas'), bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(r.img), (c) => c.charCodeAt(0))])).catch(() => null); if (!bmp) return
      o.id = 'peek'; cv.width = bmp.width; cv.height = bmp.height; cv.getContext('2d')!.drawImage(bmp, 0, 0); o.append(cv, Object.assign(document.createElement('small'), { textContent: 'Your screen a moment ago. Tap to close. It is not kept.' })); o.addEventListener('click', () => o.remove()); document.body.append(o); return
    }
    if (a === 'start') { const task = b.dataset.task!, r = await call('desk', { do: 'start', task, step: localStorage.getItem('cx.step') === '1' }), t = thread.find((x) => x.dk === task); if (r.ok) scrSet(true); if (t) { t.dk = undefined; if (r.ok) t.dl = task; else { t.html = esc(r.why ?? r.say ?? 'That did not start.'); t.k = 'q' } } navigator.vibrate?.(12) }
    else { if (scr) scrAt = Date.now(); await call('desk', a === 'stop' ? { do: 'stop' } : { do: 'answer', id: desk?.ask?.id, yes: a === 'yes', text: b.closest('.dkc')?.querySelector<HTMLInputElement>('.dkt')?.value.trim() ?? '' }) }
    keepChat(); drawThread(true); draw()
  })
  document.addEventListener('change', (e) => { const c = e.target as HTMLInputElement; if (c.matches?.('[data-dkstep]')) localStorage.setItem('cx.step', c.checked ? '1' : '0') })
  document.addEventListener('click', (e) => { // a ticket in a list: what you can do with it
    const t = e.target as HTMLElement, put = t.closest<HTMLElement>('[data-put]'), row = t.closest<HTMLElement>('[data-tk]')
    if (put) { const i = $<HTMLInputElement>('#ask input'); i.value = put.dataset.put!; i.focus(); return }
    if (!row) return; const nx = row.nextElementSibling; document.querySelectorAll('.tka').forEach((x) => x.remove()); if (nx?.classList.contains('tka')) return
    const id = row.dataset.tk!, who = row.dataset.who ?? '', d = document.createElement('div'); d.className = 'chips tka'
    d.innerHTML = `<button data-go="q:start work on ${esc(id)}">Start work</button><button data-go="q:add ${esc(id)} to agent os">Add to Agent OS</button>${who ? `<button data-put="ask ${esc(who)} about ${esc(id)}: ">Ask ${esc(who.split(' ')[0]!)}</button>` : ''}`; row.after(d)
  })
  $('[data-find]').addEventListener('click', () => void openFind())
  $('#net').addEventListener('click', async () => { const e = $('#net'); if (e.classList.contains('run')) return; e.classList.add('run'); await call('state'); e.classList.remove('run'); draw() })
  { // pull down at the top of a screen to read your computer again
    let y0 = 0, pull = 0, can = false; const el = $('#ptr')
    addEventListener('touchstart', (e) => { can = scrollY <= 0 && $('#asks').hidden && $('#pg').hidden && $('#sheet').hidden && $('#splash').hidden && e.touches.length === 1; y0 = e.touches[0]!.clientY; pull = 0 }, { passive: true })
    addEventListener('touchmove', (e) => { if (!can) return; if (scrollY > 0) { can = false; pull = 0 } else pull = Math.max(0, (e.touches[0]!.clientY - y0) * 0.5); el.classList.add('drag'); el.style.transform = `translate(-50%,${Math.min(pull, 96) - 50}px) rotate(${pull * 3}deg)`; el.style.opacity = String(Math.min(1, pull / 56)); el.classList.toggle('go', pull > 64) }, { passive: true })
    addEventListener('touchend', async () => { if (!can) return; can = false; el.classList.remove('drag'); if (pull > 64) { el.classList.add('run'); el.style.transform = 'translate(-50%,22px)'; navigator.vibrate?.(8); await call('state'); draw(); el.classList.remove('run') } el.style.transform = ''; el.style.opacity = ''; el.classList.remove('go') })
  }
  // swipe a job card: right is its main button, left is Cancel. Not for what reaches other people or cannot be undone:
  // a message, or anything held for your word, is marked data-grave on its card here, whatever the computer says about it
  {
    let c: HTMLElement | null = null, x0 = 0, y0 = 0, lock = 0
    addEventListener('touchstart', (e) => { const t = e.target as HTMLElement; c = !t.closest || t.closest('input,textarea,select,.dkc') ? null : t.closest<HTMLElement>('.jc[data-id]'); x0 = e.touches[0]!.clientX; y0 = e.touches[0]!.clientY; lock = 0 }, { passive: true })
    addEventListener('touchmove', (e) => { if (!c) return; const mx = e.touches[0]!.clientX - x0, my = e.touches[0]!.clientY - y0; if (!lock) { if (Math.abs(mx) < 14 && Math.abs(my) < 14) return; lock = Math.abs(mx) > Math.abs(my) * 1.8 ? 1 : -1 } if (lock < 0) return
      const yes = !!c.querySelector('.ja .b.p') && !c.hasAttribute('data-grave'), no = !!c.querySelector('[data-a=cancel],[data-a=drop]'), dx = mx > 0 ? (yes ? mx : 0) : no ? mx : 0
      c.style.transition = 'none'; c.style.transform = `translateX(${dx}px)`; c.style.opacity = String(1 - Math.min(0.5, Math.abs(dx) / 520)); c.dataset.sw = Math.abs(dx) > c.offsetWidth * 0.45 ? (dx > 0 ? 'yes' : 'no') : '' }, { passive: true })
    addEventListener('touchend', () => { if (!c) return; const el = c, w = el.dataset.sw; c = null; el.style.transition = 'transform .2s,opacity .2s'; el.style.transform = ''; el.style.opacity = ''; delete el.dataset.sw; if (lock > 0 && w) { navigator.vibrate?.(14); el.querySelector<HTMLElement>(w === 'yes' ? '.ja .b.p' : '[data-a=cancel],[data-a=drop]')?.click() } })
  }
  $('[data-scrx]').addEventListener('click', () => { scr = false; drawThread() })
  $('[data-new]').addEventListener('click', () => { const i = $<HTMLInputElement>('#ask input'); askOpen(true); i.value = 'open claude in '; i.focus() })
  $('#talk').addEventListener('click', (e) => { if (!getSelection()?.toString()) (e.target as HTMLElement).closest('.fold')?.classList.toggle('all') })
  $('#sheet [data-back]').addEventListener('click', () => { hearing?.cancel(); open = ''; $('#sheet').hidden = true })
  $('#sheet [data-mic]').addEventListener('click', async (e) => {
    const b = e.currentTarget as HTMLElement, m = $('#sheet .msg'), can = voiceCan(); if (hearing) return hearing.stop(); if (can !== 'ok') { m.textContent = VOICE_WHY[can]; return }
    const h = hearing = listen(token(), () => {}, (st) => { m.textContent = st === 'listening' ? 'Listening… tap the microphone when you are done' : 'Your computer is turning it into text…' }); b.classList.add('on'); m.textContent = 'Opening the microphone…'
    const r = await h.done; hearing = null; b.classList.remove('on'); const t = tidy(r.text ?? ''); m.textContent = t ? 'Check it, then send.' : r.error ?? (r.text ? 'I did not hear anything.' : ''); if (t) { const i = $<HTMLInputElement>('#sheet form input'); i.value = (i.value ? i.value + ' ' : '') + t }
  })
  $('#sheet form').addEventListener('submit', async (e) => { e.preventDefault(); const i = $<HTMLInputElement>('#sheet form input'), t = i.value.trim(), m = $('#sheet .msg'); if (!t || !open) return; i.value = ''; m.textContent = 'Passing it on…'; $('#talk').insertAdjacentHTML('beforeend', `<div class="tu"><i>&gt;</i><span>${esc(t)}</span></div>`); $('#talk').scrollTop = $('#talk').scrollHeight; const r = await call('tell', { tile: open, text: t }); m.textContent = r.say ?? (r.ok ? '' : 'That did not work.'); setTimeout(() => void loadTalk(true), 1500) })
  $('#dlog').addEventListener('submit', async (e) => { e.preventDefault(); const i = $<HTMLInputElement>('#dlog input'), t = i.value.trim(), kind = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'plan' ? 'plan' : 'log', m = $('#daym'); if (!t) return; i.value = ''; m.textContent = 'Sending…'; const r = await call('ask', { text: `${kind} ${t}` }); m.textContent = r.say ?? 'That did not work.'; setTimeout(() => void refresh(), 6000) })
  // job cards, wherever they are drawn (the Work list and the Ask conversation)
  const cardOf = (t: EventTarget | null) => { const c = (t as HTMLElement | null)?.closest<HTMLElement>('.jc'); return c ? jobs.find((x) => x.id === c.dataset.id) : undefined }
  // touching the text of a card that is counting down means Wait
  document.addEventListener('focusin', (e) => { const j = cardOf(e.target); if (j?.state === 'ready' && j.startsAt && (e.target as HTMLElement).dataset.f) void act(j.id, 'hold') })
  document.addEventListener('input', (e) => { const t = e.target as HTMLInputElement, j = cardOf(t); if (j?.make && t.dataset.f) drafts.set(j.id, { ...(drafts.get(j.id) ?? j.make), [t.dataset.f]: t.value }) })
  document.addEventListener('focusout', (e) => { if (cardOf(e.target)) setTimeout(draw, 50) })
  document.addEventListener('submit', async (e) => { const f = e.target as HTMLFormElement, j = cardOf(f); if (!j || !f.classList.contains('more')) return; e.preventDefault(); const i = f.querySelector('input')!, t = i.value.trim(); if (!t) return; i.value = ''; i.blur(); said = 'Passing it on…'; draw(); const r = await act(j.id, 'say', { text: t }); if (!r.say) { said = 'Passed on.'; draw() } })
  document.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement, j = cardOf(t); if (!j) return
    if (t.closest('[data-x]')) { if (opened.has(j.id)) opened.delete(j.id); else { opened.add(j.id); pop = j.id } draw(); pop = ''; return }
    const b = t.closest<HTMLElement>('[data-a]'); if (!b || b.hasAttribute('disabled')) return
    b.setAttribute('disabled', ''); const a = b.dataset.a!, d = drafts.get(j.id); (document.activeElement as HTMLElement | null)?.blur()
    // a card that did not change is not drawn again, so the button is made usable here whatever happened
    try {
      // what you changed is what goes out
      if (a === 'start' && d && j.make && Object.keys(d).some((k) => d[k] !== j.make![k])) { const r = await call('do', { do: 'edit', id: j.id, make: d }); if (r.say) { said = r.say; toast('warn', 'warn', 'That did not work', r.say, ''); draw(); return } }
      if (a === 'start' || a === 'cancel') drafts.delete(j.id)
      navigator.vibrate?.(12); await act(j.id, a)
    } finally { b.removeAttribute('disabled') }
  })
  document.addEventListener('visibilitychange', () => { dorb?.on(on); orb?.on(on && tab === 'brain' && $('#asks').hidden); vorb?.on(!$('#asks').hidden && !chat && !rec); void refresh() })
}
/** `v`: work is allowed and you are signed in. `t`: the tab that is open. Refreshes only while it is. */
export function showWork(v: boolean, t: Tab) {
  if (t === 'work' && tab !== 'work' && !segPick) seg = 'need'; if (t !== 'work') segPick = false
  on = v; tab = t; clearInterval(timer); dorb?.on(v); orb?.on(v && t === 'brain' && $('#asks').hidden); netDraw(); if (!v) { hearing?.cancel(); open = ''; pgName = ''; $('#sheet').hidden = true; $('#asks').hidden = true; $('#pg').hidden = true; vorb?.on(false); return }
  draw(); void refresh(); let n = 0; timer = window.setInterval(() => { if (++n % 3 === 0) void refresh(); else if (jobs.some((j) => j.state === 'ready' && j.startsAt)) draw() }, 1000)
}

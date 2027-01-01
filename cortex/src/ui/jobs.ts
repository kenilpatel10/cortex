import { following, job, jobDo, jobs, onJobs, PHASE, phaseOf, signThenAdd, startJobs, type Job, type JobStep } from '../core/jobs'
import { pastOf, tellJob, type Past } from '../core/jobtell'
import { stageText } from '../core/aos'
import { openUrl } from '../core/actions'
import { openChat } from '../core/teams'
import { startBtn } from './aosadd'
import { store } from '../core/store'
import { patch } from './patch'
import { esc, h } from './dom'
import { li } from './lucide'
import { autoSwitch, countActs, countLine, goesAlone, tookSwitch } from './countdown'

const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d` }
const whenAt = (t: number) => { const d = new Date(t); return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ', ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
/** What ended: kept on this computer, so a card in an older chat still says what it was and how it came out. */
const PAST = 'cortex.jobs.past'; let past: Record<string, Past> = {}; try { past = (JSON.parse(localStorage.getItem(PAST) ?? '{}') as typeof past) ?? {} } catch { /* starts empty */ }
function keepPast(): void {
  let ch = false; for (const j of jobs()) { const o = past[j.id], n = pastOf(j); if (o && o.e === n.e && o.t === n.t && !!o.r === !!n.r && !!o.f === !!n.f) continue; past[j.id] = n; ch = true } if (!ch) return
  past = Object.fromEntries(Object.entries(past).sort((x, y) => y[1].at - x[1].at).slice(0, 80)); try { localStorage.setItem(PAST, JSON.stringify(past)) } catch { /* full: it just is not kept */ }
}
const ICON: Record<JobStep['state'], string> = { todo: 'circle', run: 'refresh', done: 'check-circle', failed: 'alert', you: 'external' }
const rich = (t: string) => esc(t).replace(/^#+\s*(.+)$/gm, '<strong>$1</strong>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n{2,}/g, '\n').replace(/\n/g, '<br>')
const stepHtml = (s: JobStep) => `<li class="${s.state}"><i>${li(ICON[s.state], 15)}</i><span><b>${esc(s.text)}</b>${s.note ? `<small>${esc(s.note)}</small>` : (s.kind === 'claude' || s.kind === 'tfsnew') && s.detail && s.state === 'todo' ? `<small>${esc(s.detail)}</small>` : s.kind === 'aos' && s.detail && s.state === 'todo' ? `<small class="jwrit">${rich(s.detail)}</small>` : ''}</span></li>`
/** The facts worth a glance, only the ones that are known. */
function facts(j: Job): string {
  const l = j.live, f: string[] = []
  if (j.pr) f.push(`<a class="jf" href="${esc(j.pr.url ?? '#')}" target="_blank" rel="noopener" title="Open the pull request">${li('pr', 13)}PR ${j.pr.id} · ${esc(j.pr.repo)}</a>`)
  if (j.ticket) f.push(`<button class="jf" data-jact="ticket">${li('items', 13)}${esc(j.ticket)}${j.tfs ? ' · ' + esc(j.tfs.state) : ''}</button>`)
  if (l.aos) f.push(`<button class="jf" data-aosopen="${esc(l.aos.id)}" title="Open in Agent OS">${li('activity', 13)}Agent OS · ${esc(stageText(l.aos.status))}${l.aos.awaiting ? ' · has a question' : ''}</button>`)
  if (j.branch) f.push(`<span class="jf" title="${esc(j.folder ?? '')}">${li('pr', 13)}${esc(j.branch)}</span>`)
  if (l.files || l.commits) f.push(`<span class="jf" title="${esc((l.names ?? []).join('\n'))}">${li('edit', 13)}${l.files ? `${l.files} file${l.files > 1 ? 's' : ''} changed` : ''}${l.files && l.commits ? ', ' : ''}${l.commits ? `${l.commits} new commit${l.commits > 1 ? 's' : ''}` : ''}</span>`)
  return f.length ? `<div class="jfacts">${f.join('')}</div>` : ''
}
/** What you typed on a card that is not started yet. */
const drafts = new Map<string, Record<string, string>>()
/** A new TFS item can be changed on its card, like a message: kind, title and text. */
function editHtml(j: Job): string {
  const m = drafts.get(j.id) ?? j.make!, text = m.text ?? '', type = m.type ?? '', title = m.title ?? '', description = m.description ?? ''
  if (j.kind === 'message' || j.kind === 'pr-act') return `<div class="jedit">${j.note ? `<p class="tmnote">${esc(j.note)}</p>` : ''}<textarea data-jedit="text" rows="${Math.min(10, Math.max(2, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 66)), 0)))}" maxlength="2000" aria-label="${j.kind === 'message' ? 'Message to ' + esc(j.to?.name ?? '') : 'Comment'}">${esc(text)}</textarea></div>`
  return `<div class="jedit">${j.twin ? `<p class="tmnote">${esc(j.twin)}</p>` : ''}<div class="jerow"><select data-jedit="type" aria-label="Kind of item">${(j.kinds?.length ? j.kinds : [type]).map((k) => `<option${k === type ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select><input data-jedit="title" value="${esc(title)}" maxlength="250" aria-label="Title"></div><textarea data-jedit="description" rows="${Math.min(8, Math.max(2, Math.ceil(description.length / 60)))}" placeholder="Description" aria-label="Description">${esc(description)}</textarea>${j.facts ? `<small>${esc(j.facts)}</small>` : ''}</div>`
}
/** Esc, or switching "go ahead by itself" off: every job still counting down waits instead. */
export function holdJobs(): boolean { const l = jobs().filter((j) => j.state === 'ready' && j.startsAt); for (const j of l) void jobDo({ do: 'hold', id: j.id }); return l.length > 0 }
const VERB: Record<string, [string, string]> = { 'tfs-new': ['Creates', 'Create now'], 'agent-os': ['Adds', 'Add now'], 'agent-os-task': ['Adds', 'Add now'], 'pr-review': ['Starts', 'Review now'], message: ['Sends', 'Send now'], 'pr-act': ['Sends', 'Send now'] }
/** What is going on and what comes next, in two short lines; while it is being set up also how far it is. */
function nowHtml(j: Job): string {
  const t = tellJob(j), n = j.steps.filter((s) => s.state === 'done' || s.state === 'you').length
  return `<div class="jnow"><b>${esc(t.now)}</b><span>${esc(t.next)}</span>${j.state === 'running' && j.steps.length > 1 ? `<i class="jbar" role="progressbar" aria-valuemin="0" aria-valuemax="${j.steps.length}" aria-valuenow="${n}" aria-label="Steps done"><u style="width:${Math.round(((n + 0.4) / j.steps.length) * 100)}%"></u></i>` : ''}</div>`
}
/** Needs you first, then what is moving, then what is quiet. */
const RANK: Record<string, number> = { needs: 0, problem: 1, ready: 2, working: 3, setup: 4, done: 5, following: 6, finished: 7 }
/** The Following page of Ask: every piece of work Cortex keeps an eye on, one of them open, and what ended lately. */
export function followHtml(open: string): string {
  const on = [...following()].sort((a, b) => RANK[phaseOf(a)]! - RANK[phaseOf(b)]! || b.at - a.at), sel = open || (on.length === 1 ? on[0]!.id : ''), ended = Object.entries(past).filter(([id, x]) => !x.r && !on.some((j) => j.id === id)).sort((a, b) => b[1].at - a[1].at).slice(0, 6)
  const row = (id: string, p: string, title: string, line: string, side: string) => `<button class="folr" data-fol="${esc(id)}" data-p="${p}" aria-expanded="false"><i class="jdot ${p}"></i><span><b>${esc(title)}</b><small>${esc(line)}</small></span><em>${esc(side)}</em></button>`
  const openCard = (id: string, why: string, at: number) => `<div class="folo"><button class="folw" data-fol="" title="Fold it again"><span>${why ? `You asked: “${esc(why)}”` : 'Started by you'}<small>${whenAt(at)}</small></span>${li('chevron', 15)}</button>${jobSlot(id)}</div>`
  return `<div class="fol"><header><h3>Following${on.length ? ` <em>${on.length}</em>` : ''}</h3><p>${on.length ? 'Work you started from Ask, here or at the notch. I look at each one every few seconds. Press one to see it.' : 'Nothing is being followed now. Ask for work, such as “review PR 1739” or “start a terminal for ticket 558”, and it shows here until it is over.'}</p></header>
    ${on.map((j) => (j.id === sel ? openCard(j.id, j.said, j.at) : row(j.id, phaseOf(j), j.title, tellJob(j).now, PHASE[phaseOf(j)]))).join('')}
    ${ended.length ? `<h4>Ended lately</h4>${ended.map(([id, x]) => (id === sel ? openCard(id, x.s, x.at) : row(id, 'ended', x.t, x.e, whenAt(x.at)))).join('')}` : ''}</div>`
}
const goneHtml = (id: string): string => { const x = past[id]; if (!x) return `<p class="jline"><span>${dropped.has(id) ? 'Cancelled. Nothing was done.' : 'This is over, and its details are no longer kept.'}</span></p>`
  return `<header><i class="jdot"></i><span><b>${esc(x.t)}</b><small>${x.r || dropped.has(id) ? 'Cancelled. Nothing was done.' : `Ended · ${whenAt(x.at)}`}</small></span></header>${x.e && !x.r ? `<div class="jnow over"><b>${esc(x.e)}</b>${x.f ? '<span>No longer followed. Its folder and terminal, if still open, were left as they are.</span>' : ''}</div>` : ''}` }
export function jobCard(j: Job): string {
  const p = phaseOf(j), t = j.live.term, b = (act: string, icon: string, text: string, pri = false) => `<button class="act${pri ? ' pri' : ''}" data-jact="${act}">${icon ? li(icon, 14) : ''}${text}</button>`
  const ready = j.state === 'ready', busy = j.steps.some((s) => s.state !== 'done' && s.state !== 'you'), you = j.steps.some((s) => s.kind === 'aos' && s.state === 'you')
  const verb = VERB[j.kind ?? ''] ?? ['Starts', 'Start now'], edit = ready && (j.kind === 'tfs-new' || j.kind === 'message' || (j.kind === 'pr-act' && !!j.make?.text)) && !!j.make, msg = j.kind === 'message', steps = edit ? j.steps.filter((s) => s.kind !== 'tfsnew' && s.kind !== 'teams' && s.kind !== 'pract') : j.steps
  const sv = j.server && j.live.server !== 'down', prep = j.steps.some((s) => s.kind === 'server' && s.state === 'run')
  return `<header><i class="jdot ${p}"></i><span><b>${esc(j.title)}${j.how === 'rules' ? '<em class="jhow" title="Understood by a fixed rule. No AI was used for this">no AI</em>' : ''}</b><small>${ready && j.startsAt ? countLine(verb[0], j.startsAt, j.auto || 6000) : ready && j.grave ? 'This can reach other people or cannot be undone, so it waits for you' : msg && ready ? (j.grave ? 'Waits for your press' : 'Not sent yet') : msg && j.sent ? `Sent on Teams to ${esc(j.to?.name ?? '')}` : msg && !ready && busy && j.state !== 'running' ? 'Not sent' : j.kind === 'tfs-new' && j.ticket && !busy ? `Created ${esc(j.tfs?.type ?? 'item')} ${esc(j.ticket)} in TFS` : j.found ? `Review finished: ${esc(j.found.words)}` : j.live.review ? `Review is running${j.live.review.phase ? ' · ' + esc(j.live.review.phase.toLowerCase()) : ''}` : PHASE[p]}${!ready && t?.since ? ' · ' + ago(t.since) : ''}${j.project ? ' · ' + esc(j.project.name) : ''}</small></span></header>
  ${ready || (msg && j.state === 'done') ? '' : nowHtml(j)}${facts(j)}${edit ? editHtml(j) : msg ? `<p class="jquote">${esc(j.make?.text ?? '')}</p>` : ''}${(ready || busy || you) && steps.length ? `<ol class="jsteps">${steps.map(stepHtml).join('')}</ol>` : ''}
  ${ready && !edit && j.facts ? `<p class="jline"><span>${esc(j.facts)}</span></p>` : ''}${j.found ? `<div class="jreply"><small>The review says ${esc(j.found.words)}</small>${j.found.lines.length ? `<p>${j.found.lines.map((x) => esc(x)).join('<br>')}</p>` : ''}</div>` : ''}
  ${j.pending ? `<p class="jpend">Send this to Claude? It can reach other people or cannot be undone.<b>${esc(j.pending)}</b></p>` : ''}
  ${!ready && j.live.reply && t?.state !== 'working' ? `<div class="jreply"><small>Claude said</small><p>${rich(j.live.reply)}</p></div>` : ''}
  <div class="acts">${ready ? countActs(verb[1], { now: 'data-jact="start"', ...(j.startsAt ? { wait: 'data-jact="hold"' } : {}), cancel: 'data-jact="cancel"' })
    : j.pending ? b('send', 'send', 'Send to Claude', true) + b('drop', '', 'Do not send')
    : (j.steps.some((s) => s.state === 'failed') && j.state !== 'running' ? b('retry', 'refresh', 'Try again', true) : '') + (sv ? `<button class="act${prep ? '' : ' pri'}" data-jact="site" ${prep ? 'disabled' : ''}>${li('globe', 14)}${prep ? 'Server is preparing…' : 'Open the app'}</button>` + (prep ? '' : b('off', 'pause', 'Stop server')) : j.folder && j.branch ? b('on', 'play', 'Start server') : '') + (msg && j.to ? b('chat', 'external', 'Open chat', !!j.sent) : '') + (j.kind === 'tfs-new' && j.ticket ? b('ticket', 'external', 'Open ticket', true) : '') + (j.tile && t?.state !== 'closed' ? b('focus', 'term', 'Show terminal') : '') + (you ? b('aos', 'external', 'Sign in to Agent OS') : j.live.aos?.live && j.live.aos.status === 'backlog' ? startBtn(j.live.aos.id) : '') + (j.state === 'done' ? '' : `<button class="act" data-jact="finish" title="${sv ? 'Stops its server and takes this off the list. Its folder and terminal stay.' : 'Takes this off the list. Its folder and terminal stay.'}">${li('check', 14)}${msg ? 'Close' : 'Stop following'}</button>`)}</div>
  ${ready || !j.project ? '' : `<form class="jsay"><input name="t" autocomplete="off" placeholder="Tell Claude what to do next" aria-label="Tell Claude what to do next"><button class="act" type="submit" aria-label="Send">${li('send', 14)}</button></form>`}${ready && !j.grave ? autoSwitch() : ''}<p class="jerr" hidden></p>`
}
const dropped = new Set<string>()
/** An empty holder; its card is filled in and kept current here, so the rest of the chat is never redrawn for it. */
export const jobSlot = (id: string): string => `<section class="jcard" data-job="${esc(id)}"></section>`
export function fillJobs(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('.jcard[data-job]').forEach((el) => { const j = job(el.dataset.job!); if (j) { el.dataset.p = phaseOf(j); const i = el.querySelector('input'), typed = i?.value, hint = i?.placeholder; patch(el, jobCard(j)); const n = el.querySelector('input'); if (n && typed) n.value = typed; if (n && hint) n.placeholder = hint } else { el.dataset.p = 'ended'; patch(el, goneHtml(el.dataset.job!)) } })
}
const say = (el: HTMLElement | null, why?: string) => { const e = el?.querySelector<HTMLElement>('.jerr'); if (e) { e.textContent = why ?? ''; e.hidden = !why } }

/** The strip on the home screen: what is being worked on right now, one small card each. */
export function mountJobs(app: HTMLElement): void {
  const strip = h('section', 'works'); strip.setAttribute('aria-label', 'Work in progress'); strip.hidden = true; app.append(strip)
  const draw = () => {
    const on = following(), home = store.get('view') === 'brain', show = on.slice(0, 3)
    strip.hidden = !home || !on.length; document.documentElement.toggleAttribute('data-works', !strip.hidden)
    if (!strip.hidden) patch(strip, show.map((j) => { const p = phaseOf(j), t = j.live.term, run = j.steps.find((s) => s.state === 'run'), bad = j.steps.find((s) => s.state === 'failed'), n = j.steps.filter((s) => s.state === 'done' || s.state === 'you').length
      const line = p === 'problem' ? bad?.note : p === 'working' ? t?.line || run?.text : p === 'done' ? (j.live.reply ?? '').replace(/[*`#]/g, '').split('\n')[0] : j.live.review ? `Review is running${j.live.review.phase ? ': ' + j.live.review.phase.toLowerCase() : ''}` : run?.text ?? (j.ticket && j.tfs ? `Ticket ${j.ticket} is ${j.tfs.state}` : j.said)
      return `<button class="wk" data-wk="${esc(j.id)}" data-p="${p}"><i class="jdot ${p}"></i><span><b>${esc(j.title)}</b><small>${PHASE[p]}${j.state === 'running' ? ` · ${n} of ${j.steps.length}` : j.live.files ? ` · ${j.live.files} changed` : ''}${j.live.server === 'up' && !j.steps.some((s) => s.kind === 'server' && s.state === 'run') ? ' · app running' : ''}${j.live.aos ? ' · ' + esc(stageText(j.live.aos.status)) : ''}</small><em>${esc((line ?? '').slice(0, 120))}</em></span></button>` }).join('') + (on.length > 3 ? `<button class="wk more" data-wk="">+${on.length - 3} more</button>` : ''))
  }
  onJobs(() => { keepPast(); draw(); fillJobs() }); store.on('view', draw); store.on('settings', draw); startJobs()
  strip.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-wk]'); if (b) dispatchEvent(new CustomEvent('cortex:job', { detail: b.dataset.wk })) })
  setInterval(() => { document.querySelectorAll<HTMLElement>('[data-jcount]').forEach((e) => { e.textContent = String(Math.max(1, Math.ceil((+e.dataset.jcount! - Date.now()) / 1000))) }) }, 250)
  setInterval(() => { if (!document.hidden && jobs().length) fillJobs() }, 30000)
  addEventListener('click', async (e) => {
    const b = (e.target as HTMLElement).closest?.<HTMLElement>('[data-jact]'), el = b?.closest<HTMLElement>('[data-job]'), id = el?.dataset.job, j = id ? job(id) : undefined; if (!b || !el || !j) return
    const a = b.dataset.jact!; e.stopPropagation(); say(el)
    // what was changed on the card is checked by TFS first; if it would refuse, nothing starts
    const d = drafts.get(j.id); if (a === 'start' && d && j.make && Object.keys(d).some((k) => d[k] !== j.make![k])) { b.setAttribute('disabled', ''); const r = await jobDo({ do: 'edit', id, make: d }); b.removeAttribute('disabled'); if (!r.ok) return say(el, r.why) }
    if (a === 'start' || a === 'cancel') drafts.delete(j.id)
    if (a === 'site') return openUrl(j.server!.url)
    if (a === 'chat') return void openChat(j.to!.id)
    if (a === 'focus') return void dispatchEvent(new CustomEvent('cortex:terminal', { detail: j.tile })) // its live terminal, here in Cortex
    if (a === 'ticket') { const u = store.get('org')?.tfsBase; return u ? openUrl(u + j.ticket) : undefined }
    if (a === 'aos') { b.setAttribute('disabled', ''); say(el, 'Sign in to Agent OS in the window that opened. The ticket is added right after.'); const ok = await signThenAdd(id!); b.removeAttribute('disabled'); return say(el, ok ? undefined : 'You are not signed in to Agent OS yet, so nothing was added.') }
    if (a === 'cancel') dropped.add(id!); b.setAttribute('disabled', ''); const r = await jobDo(a === 'on' || a === 'off' ? { do: 'server', id, on: a === 'on' } : { do: a, id }); b.removeAttribute('disabled'); if (!r.ok) say(el, r.why)
  })
  // a click into the text of a card that is counting down is the same as Wait
  const field = (e: Event) => { const t = e.target as HTMLInputElement, el = t?.closest?.<HTMLElement>('[data-job]'), j = el && t.dataset.jedit ? job(el.dataset.job!) : undefined; return j && j.state === 'ready' && j.make ? { t, j } : null }
  for (const ev of ['focusin', 'pointerdown'] as const) addEventListener(ev, (e) => { const x = field(e); if (x?.j.startsAt) void jobDo({ do: 'hold', id: x.j.id }) })
  addEventListener('input', (e) => { const x = field(e); if (!x) return; const d = drafts.get(x.j.id) ?? { ...x.j.make! }; d[x.t.dataset.jedit!] = x.t.value; drafts.set(x.j.id, d); if (x.j.startsAt) void jobDo({ do: 'hold', id: x.j.id }) })
  addEventListener('change', (e) => { if (tookSwitch(e) && !goesAlone()) holdJobs() })
  addEventListener('submit', async (e) => {
    const f = e.target as HTMLElement; if (!f.matches?.('.jsay')) return; e.preventDefault(); const el = f.closest<HTMLElement>('[data-job]')!, i = f.querySelector<HTMLInputElement>('input')!, t = i.value.trim(); if (!t) return
    i.value = ''; i.placeholder = 'Passing it on…'; const r = await jobDo({ do: 'say', id: el.dataset.job, text: t }); i.placeholder = r.ok ? 'Passed on. Claude reads it next.' : 'Tell Claude what to do next'; if (!r.ok) { i.value = t; say(el, r.why) }
  })
}

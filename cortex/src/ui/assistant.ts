import { openNow } from '../core/hand'
import { pload } from './pload'
import { patch } from './patch'
import { onEvent } from '../core/events'
import { CHATS, LINES, newFrom, NOW, nowChat, readChats, setNow, titleOf, writeChats, type Line } from '../core/chats'
import { store } from '../core/store'
import { answer, briefSections, briefText, findMember, headline, owedPRs, type Answer, type Proposal, type Row, type Section } from '../core/intel'
import { COMMANDS, matching, messageCard, runCommand, type Result } from './commands'
import { avatar } from './avatar'
import { autoSend, chats as teamsChats, openChat, rxEsc, sendChat, teams } from '../core/teams'
import { hasCap } from '../core/caps'
import { keyTaken } from './keys'
import { openUrl, askAI, copy, spawnAgent } from '../core/actions'
import type { OrgSnapshot } from '../core/models'
import { record } from '../core/proposals'
import { pushLocal } from '../core/notify'
import { phone, pullPhone } from '../core/phone'
import { teamsSend } from './quicksend'
import { addNote, addReminder, doneReminder, dropReminder, dueReminders, forgetAll, forgetNote, initReminders, isTimer, laterAt, notes, onMemory, reminders, setReminder, whenTxt } from '../core/memory'
import { ping } from './sound'
import { esc, h } from './dom'
import { li } from './lucide'
import { renderAI } from './airender'
import { fillJobs, followHtml, holdJobs, jobSlot } from './jobs'
import { route } from '../core/route'
import { watchFix } from '../core/fix'
import { postJson } from '../core/http'
import { following, makeJob, onJobs } from '../core/jobs'
import { autoSwitch, countActs, countLine } from './countdown'
import { boardAnswer } from '../core/boardask'
import { jobDo, jobs, planJob } from '../core/jobs'
import { myItems } from '../core/triage'
import { fh, loadTeam, sum, today, type Team } from '../core/cadteam'
import { openEntity, type EntityKind } from './drawer'

/** Brief (the morning read) and Ask (type a question or a command). Both answer from your own data; nothing is sent anywhere. */
type Mode = 'brief' | 'ask'
let panel: HTMLElement, mode: Mode = 'brief', log: Line[] = [], speaking = false
/** The question the AI is working on right now: lets Stop cancel it, and drives the live "working" card. */
// ---- chats are kept on this computer, so a restart or "New chat" loses nothing ----
let chatId = '', hist = false, /** the Following page: null is closed, otherwise the work that is open on it */ fol: string | null = null, saveT = 0, sureClear = false
/** One conversation with the phone: what is asked here is handed to it in a line, and what was asked there is listed under History. */
const toldPhone = new Set<string>(); let phoneTalk: { at: number; by: string; you: string; say: string }[] = []
/** What was still in the middle of something when Cortex closed must not look alive, and must never send by itself. */
const tidy = (l: Line[]): Line[] => l.filter((m) => !(m.a?.kind === 'job' && m.a.text === 'Following:')).map((m) => !m.a ? m : m.a.kind === 'text' && m.a.pending ? { ...m, a: { kind: 'text', text: 'Cortex was closed before this was answered. Ask again.' } } : m.a.kind === 'tmsg' && m.a.state && m.a.state !== 'sent' && m.a.state !== 'failed' ? { ...m, a: { ...m.a, state: undefined, note: 'Not sent. Press Send if you still want it.' } } : m)
/** Lines from the notch this window already took over: each once, also when it is trimmed away later. */
const had = new Set<string>(), told1 = (id: string, m: Line, a?: Answer) => id + '|' + m.me + '|' + (a?.text ?? '').slice(0, 60)
function load(c: { id: string; log: Line[] }): void { chatId = c.id; log = tidy(c.log); seen = log.length; for (const [i, m] of c.log.entries()) { if (m.k) had.add(m.k); if (m.me) toldPhone.add(told1(c.id, m, c.log[i + 1]?.a)) } }
/** Take over what was asked at the notch, or go on with the talk that is going on. True when something changed here. */
function follow(): boolean {
  const c = nowChat(); if (!c) return false
  if (c.id === chatId) { const l = newFrom(c, had); for (const m of l) had.add(m.k!); log.push(...l); log = log.slice(-LINES); return l.length > 0 }
  if (busy || (log.some((m) => m.me) && !chatId)) return false // this window is in the middle of a question that is not kept yet
  load(c); return true
}
function saveChat() {
  clearTimeout(saveT); saveT = window.setTimeout(() => {
    if (!log.some((m) => m.me)) return; chatId ||= 'c' + Date.now().toString(36)
    { const c = readChats().find((x) => x.id === chatId); if (c) { const l = newFrom(c, had); for (const m of l) had.add(m.k!); if (l.length) { log.push(...l); paint(); return } } }
    for (let i = 0; i < log.length - 1; i++) { const m = log[i]!, a = log[i + 1]!.a as { kind: string; text?: string; pending?: boolean } | undefined, k = told1(chatId, m, log[i + 1]!.a); if (!m.me || !a || a.pending || toldPhone.has(k)) continue; toldPhone.add(k); void phone({ said: { you: m.me, say: a.kind === 'text' ? String(a.text ?? '').slice(0, 300) : a.kind } }) }
    const all = readChats(), old = all.find((c) => c.id === chatId), body = JSON.stringify(log); if (old && JSON.stringify(old.log) === body) return
    setNow(chatId); writeChats([{ id: chatId, at: Date.now(), title: old?.title || titleOf(log), log: JSON.parse(body) as Line[] }, ...all.filter((c) => c.id !== chatId)])
  }, 500)
}
const newChat = () => { leaveChat(); log = []; chatId = ''; setNow(''); seen = 0; hist = false; fol = null; sureClear = false }
const whenText = (t: number) => { const d = new Date(t), days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5), hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); return days <= 0 ? 'Today ' + hm : days === 1 ? 'Yesterday ' + hm : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) }
function histHtml(): string {
  const fromPhone = phoneTalk.length ? `<h3>Asked on your phone <em>${phoneTalk.length}</em></h3><ul>${phoneTalk.slice(0, 30).map((t) => `<li><button class="chrow" data-chip="${esc(t.you)}" title="Ask this here"><b>${esc(t.you)}</b><small>${whenText(t.at)}${t.say ? ' · ' + esc(t.say.slice(0, 140)) : ''}</small></button></li>`).join('')}</ul>` : ''
  const all = readChats(); if (!all.length) return `<div class="chist">${fromPhone || '<p class="empty">No earlier chats yet. Every chat you have here is kept on this computer.</p>'}</div>`
  return `<div class="chist"><h3>Earlier chats <em>${all.length}</em></h3><ul>${all.map((c) => `<li class="${c.id === chatId ? 'on' : ''}"><button class="chrow" data-chat="${esc(c.id)}"><b>${esc(c.title)}</b><small>${whenText(c.at)} · ${c.log.filter((m) => m.me).length} question${c.log.filter((m) => m.me).length === 1 ? '' : 's'}${c.log.some((m) => m.via === 'notch') ? ' · ' + (c.log.every((m) => !m.me || m.via === 'notch') ? 'from the notch' : 'also from the notch') : ''}${c.id === chatId ? ' · open now' : ''}</small></button><button class="chdel" data-delchat="${esc(c.id)}" title="Delete this chat" aria-label="Delete this chat">${li('x', 14)}</button></li>`).join('')}</ul>${fromPhone}<p class="hint">Kept on this computer only.<button class="ncbtn" data-clearchats>${sureClear ? 'Really delete all? Press again' : 'Delete all'}</button></p></div>`
}
let busy: { ctl: AbortController; t0: number; timer: number; about: string[] } | null = null, seen = 0
/** What this particular question is about, from the question itself: the people, PRs and tickets it names. Shown on the working card, so the card reflects the prompt instead of a canned list. */
function subjectsOf(o: OrgSnapshot, q: string): string[] {
  const low = q.toLowerCase(), out: string[] = []
  for (const m of o.members) { const first = m.name.split(' ')[0]!.toLowerCase(); if (low.includes(m.name.toLowerCase()) || (first.length >= 3 && new RegExp(`\\b${rxEsc(first)}\\b`).test(low))) out.push(m.name) }
  for (const id of new Set([...q.matchAll(/#?\b(\d{3,7})\b/g)].map((x) => x[1]!))) { if (o.prs.some((p) => p.id === id)) out.push('PR #' + id); else if (o.items.some((i) => i.id === id)) out.push('Ticket ' + id) }
  return out.slice(0, 6)
}
const thinkHtml = (step = '') => {
  const sec = busy ? Math.floor((Date.now() - busy.t0) / 1000) : 0, o = store.get('org')
  const chips = busy?.about.length ? busy.about.map((x) => `<span class="tchip on">${esc(x)}</span>`).join('') : o ? `<span class="tchip">${o.prs.length} PRs</span><span class="tchip">${o.members.length} people</span><span class="tchip">${o.items.length} tickets</span><span class="tchip">${o.terminals.length} terminals</span>` : ''
  return `<div class="msg ai think" role="status" aria-live="polite"><div class="thead">${pload('', 'sm')}<b class="tnow">${step && step !== 'Thinking…' ? esc(step) : busy?.about.length ? 'Looking into' : 'Looking across your whole team'}</b><small class="tel">${sec}s</small></div><div class="tchips">${chips}</div><div class="skel"><i></i><i></i><i></i></div><small class="twait">Waiting for the AI on this machine. Press Stop or Esc to cancel.</small></div>`
}
const tickThink = () => { const el = panel.querySelector<HTMLElement>('.think .tel'); if (el && busy) el.textContent = Math.floor((Date.now() - busy.t0) / 1000) + 's' }
/** Starting points shown on the empty Ask screen, and as "try next" after an answer. */
const STARTERS: { title: string; sub: string; q: string; icon: string }[] = [
  { title: 'What needs me?', sub: 'Reviews and decisions waiting on you', q: 'What needs me?', icon: 'user' },
  { title: 'Who is blocked?', sub: 'PRs stuck on conflicts, CI or reviewers', q: 'Who is blocked?', icon: 'pr' },
  { title: 'Plan my day', sub: 'Suggests items; you approve each one', q: 'Suggest what I should add to my day today. Propose them for me to approve.', icon: 'calendar' },
  { title: 'Team health', sub: 'Load, stale work and who has room', q: 'Team health', icon: 'activity' },
  { title: 'Open 5+ days', sub: 'Pull requests that have gone stale', q: 'Open 5+ days', icon: 'bell' },
  { title: 'Commands', sub: '/open, /pr, /who, /find, /mode and more', q: '/help', icon: 'help' },
]
const SEND_IC = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>', STOP_IC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>'
const stopAsk = () => { busy?.ctl.abort() }
/** The chat on screen is about to be replaced. A message still being written or counting down loses its card, and with it its Cancel: so it is cancelled here and can never go out unseen. */
const leaveChat = () => { stopAsk(); for (const x of log) if (x.a?.kind === 'tmsg' && (x.a.state === 'wait' || x.a.state === 'fixing')) x.a.state = undefined; if (log.some((x) => x.a?.kind === 'job')) holdJobs() }
const untilTxt = (at: number) => { const m = Math.round((at - Date.now()) / 60000); return m < 1 ? 'any moment' : m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${m % 60}m` }
/** Reminders get their own highlighted block at the top of the brief: what it is about, and when. */
const remHero = () => { const r = [...reminders()].sort((a, b) => a.at - b.at); return r.length ? `<section class="remhero"><h3>${li('bell', 15)} Reminders <em>${r.length}</em></h3><ul>${r.map((x) => `<li><span class="rt">${esc(x.t)}</span><span class="rw"><b>${untilTxt(x.at)}</b><small>${fmt(x.at)}</small></span><button class="act" data-unremind="${esc(x.id)}">Cancel</button></li>`).join('')}</ul></section>` : '' }
/** The brief shows your pinned notes, or the newest ones; all of them are in the Notes and reminders panel. */
const notesHtml = () => { const all = notes().map((x, i) => ({ x, i })).reverse(), pin = all.filter((y) => y.x.pin), n = (pin.length ? pin : all).slice(0, 4); return n.length ? `<section class="bsec"><h3>${pin.length ? 'Pinned notes' : 'Your notes'} <em>${all.length}</em></h3><ul class="rows">${n.map(({ x, i }) => `<li class="memrow"><span class="t">${x.idea ? '<em class="idt">Idea</em>' : ''}${esc(x.t)}</span><button class="act" data-forget="${i}">Forget</button></li>`).join('')}</ul><button class="act" data-hubtab="kept">Open all notes and reminders</button></section>` : '' }
const briefTitle = () => { const h2 = new Date().getHours(); return `<h2 class="btitle">${h2 < 12 ? 'Morning' : h2 < 17 ? 'Afternoon' : 'Evening'} brief<small>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</small></h2>` }

const rowHtml = (r: Row) => `<li><button ${r.url ? `data-u="${esc(r.url)}"` : `data-e="${r.kind}:${esc(r.id)}"`} class="${r.tone ?? ''}"><i></i><span class="t">${esc(r.title)}</span><small>${esc(r.sub)}</small></button></li>`
const secHtml = (s: Section, i = 0) => `<section class="bsec" style="--i:${i}" id="bs-${esc(s.id)}"><h3>${esc(s.title)} <em>${s.rows.length}</em></h3><ul class="rows">${s.rows.slice(0, 4).map(rowHtml).join('') || `<li class="empty">${esc(s.empty)}</li>`}</ul>${s.rows.length > 4 ? `<details><summary>Show ${s.rows.length - 4} more</summary><ul class="rows">${s.rows.slice(4).map(rowHtml).join('')}</ul></details>` : ''}</section>`
const KP: [string, string, string][] = [['needs', 'Need you', 'acc'], ['blocked', 'Blocked', 'bad'], ['stale', 'Stuck 5d+', 'warn'], ['owner', 'No owner', 'warn'], ['ready', 'Ready to merge', 'ok']]
const kpiStrip = (secs: Section[]) => `<div class="bkpis">${KP.map(([id, label, tone]) => { const n = secs.find((x) => x.id === id)?.rows.length ?? 0; return `<button class="bk ${n ? tone : ''}" data-bjump="${id}"><b>${n}</b><span>${label}</span></button>` }).join('')}</div>`

const fmt = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const memHtml = () => {
  const n = notes(), r = reminders()
  return (n.length ? `<section class="bsec"><h3>Your notes <em>${n.length}</em></h3><ul class="rows">${n.map((x, i) => `<li class="memrow"><span class="t">${x.idea ? '<em class="idt">Idea</em>' : ''}${esc(x.t)}</span><button class="act" data-forget="${i}">Forget</button></li>`).join('')}</ul></section>` : '') +
    (r.length ? `<section class="bsec"><h3>Reminders <em>${r.length}</em></h3><ul class="rows">${r.map((x) => `<li class="memrow"><span class="t">${esc(x.t)}</span><small>${fmt(x.at)}</small><button class="act" data-unremind="${esc(x.id)}">Cancel</button></li>`).join('')}</ul></section>` : '')
}
/**
 * Component mapping: turn an AI text answer into interactive HTML. Entity mentions
 * (PR #numbers, known work-item ids, teammate names) become clickable `data-e` buttons
 * that open the same drawer as the rest of the app; **bold**, `code` and line breaks render.
 * Everything is escaped first and real tokens are swapped in last, so the markup is injection-safe.
 */
function mapEntities(raw: string, o: OrgSnapshot): string {
  const toks: string[] = [], tok = (html: string) => { toks.push(html); return `\u0001${toks.length - 1}\u0001` }
  let s = esc(raw)
  const prIds = new Set(o.prs.map((p) => p.id))
  s = s.replace(/#(\d{1,7})\b/g, (m, id) => (prIds.has(id) ? tok(`<button class="elink" data-e="pr:${id}">#${id}</button>`) : m))
  const itemIds = new Set([...o.items.map((it) => it.id), ...myItems().map((it) => it.id)])
  s = s.replace(/\b(\d{4,6})\b/g, (m, id) => (itemIds.has(id) ? tok(`<button class="elink" data-e="item:${id}">${id}</button>`) : m))
  for (const m of [...o.members].sort((a, b) => b.name.length - a.name.length)) {
    if (m.name.length < 3) continue
    const rx = new RegExp(`\\b${m.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')
    s = s.replace(rx, () => tok(`<button class="elink" data-e="member:${m.id}">${esc(m.name)}</button>`))
  }
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\n/g, '<br>')
  return s.replace(/\u0001(\d+)\u0001/g, (_, k) => toks[+k] ?? '')
}

/** Open a Claude terminal in a known project and have it run the tests. Costs Claude usage, so only after Approve. */
const runTests = async (name: string): Promise<boolean> => {
  const rs = await fetch('/api/local', { cache: 'no-store' }).then((r) => r.json()).then((j: { repos?: { path: string; name?: string }[] }) => j.repos ?? []).catch(() => []), q = name.toLowerCase(), nm = (r: { path: string; name?: string }) => (r.name || r.path.split('/').pop() || '').toLowerCase()
  const r = rs.find((x) => nm(x) === q) ?? rs.find((x) => nm(x).includes(q)); if (!r) return false
  return (await spawnAgent({ repo: r.path, agent: 'claude', name: 'Tests ' + nm(r), prompt: 'Find how this project runs its tests, run them once, and report briefly: how many passed, what failed and the likely cause. Do not change, commit or install anything. If there are no tests, say so.' })).ok
}
/** Hand a line to the Log box and wait until it is really saved. */
const sendToDay = (text: string, mode: 'plan' | 'log') => new Promise<boolean>((done) => dispatchEvent(new CustomEvent('cortex:log', { detail: { text, run: true, mode, done } })))
/** The one list of things Ask may propose. Labels, the rules shown to the AI and the Approve/Undo behaviour all come from here, so the AI can never promise something that is not in it. */
const PROPOSALS: Record<Proposal['type'], { label: string; hint: string; run: (o: OrgSnapshot, x: Proposal) => boolean | Promise<boolean>; undo?: (x: Proposal) => void }> = {
  plan: { label: 'Add to My Day plan', hint: 'ACTION|plan|<what to do today>', run: (_o, x) => sendToDay(x.text, 'plan') },
  log: { label: 'Log work in My Day and send it to Cadence', hint: 'ACTION|log|<work done, e.g. "reviewed PR 528, 1h">', run: (_o, x) => sendToDay(x.text, 'log') },
  test: { label: 'Run this project’s tests in a new Claude terminal', hint: 'ACTION|test|<project folder name>', run: (_o, x) => runTests(x.text) },
  note: { label: 'Keep as a note', hint: 'ACTION|note|<text>', run: (_o, x) => { addNote(x.text); x.ref = String(notes().length - 1); return true }, undo: (x) => { const i = notes().map((n) => n.t).lastIndexOf(x.text); if (i >= 0) forgetNote(i) } },
  remind: { label: 'Set a reminder', hint: 'ACTION|remind|<e.g. "in 30 minutes to check PR 528">', run: (o, x) => { const a = answer(o, 'remind me ' + x.text.replace(/^me\s+/i, '')); if (a.kind !== 'remind') return false; addReminder(a.reminder); x.ref = a.reminder.id; return true }, undo: (x) => { if (x.ref) dropReminder(x.ref) } },
}
const ACT_LABEL = (t: Proposal['type']) => PROPOSALS[t].label
const actHtml = (x: Proposal, i: number, k: number) => `<div class="prop${x.state ? ' ' + x.state : ''}"><span class="pk">${ACT_LABEL(x.type)}</span><span class="pt">${esc(x.text)}</span>${x.state === 'done' ? `<small>Done${PROPOSALS[x.type].undo ? ` <button class="act" data-undo="${i}:${k}">Undo</button>` : x.type === 'test' ? ' · watch it in Terminals' : ' · edit it in My Day'}</small>` : x.state === 'working' ? '<small>Saving…</small>' : x.state === 'failed' ? `<small>Not saved</small><span class="acts"><button class="act" data-approve="${i}:${k}">Try again</button></span>` : x.state ? `<small>${x.state === 'undone' ? 'Undone' : 'Dismissed'}</small>` : `<span class="acts"><button class="act pri" data-approve="${i}:${k}">Approve</button><button class="act" data-dismiss="${i}:${k}">Dismiss</button></span>`}</div>`

/** The AI may end its answer with lines like "ACTION|plan|review PR 528". Only these four local actions are accepted; anything else is dropped. */
/** MESSAGE lines become cards too: the lead reads the text and presses Send, or does not. */
function splitActions(raw: string): { text: string; acts: Proposal[]; msgs: Answer[] } {
  const acts: Proposal[] = [], keep: string[] = [], msgs: Answer[] = []
  for (const line of raw.split('\n')) {
    const m = /^\s*ACTION\s*\|\s*(plan|log|note|remind|test)\s*\|\s*(.{3,300})$/i.exec(line)
    const g = /^\s*MESSAGE\s*\|\s*([^|]{2,80}?)\s*\|\s*(.{2,1500})$/i.exec(line)
    if (g) { const c = messageCard(`${g[1]!} : ${g[2]!.replace(/\\n/g, '\n')}`); if (c?.kind === 'tmsg') { c.message = g[2]!.replace(/\\n/g, '\n').trim(); if (msgs.length < 3) msgs.push(c) } else keep.push(`Message for ${g[1]}: ${g[2]}`) }
    else if (m) { if (acts.length < 3) acts.push({ type: m[1]!.toLowerCase() as Proposal['type'], text: m[2]!.trim() }) } else keep.push(line)
  }
  return { text: keep.join('\n').trim(), acts, msgs }
}
function answerHtml(a: Answer, i: number): string {
  if (a.kind === 'text' && a.pending) return thinkHtml(a.text)
  if (a.kind === 'text') { const o = store.get('org'); const rich = !!o && !!a.src, html = rich ? renderAI(a.text, o!, (t) => mapEntities(t, o!)) : o ? mapEntities(a.text, o) : esc(a.text).replace(/\n/g, '<br>'); return `<div class="msg ai${rich ? ' rich' : ''}">${rich ? html : `<p>${html}</p>`}${a.src ? `<small class="asrc">${esc(a.src)}</small>` : ''}${(a.acts ?? []).map((x, k) => actHtml(x, i, k)).join('')}</div>` }
  if (a.kind === 'tmsg') {
    const one = a.to.length === 1 ? a.to[0]! : null; if (!one) return `<div class="msg ai"><p>${esc(a.text)}</p><div class="afollow">${a.to.map((c, k) => `<button class="jchip" data-tpick="${i}:${k}">${esc(c.name)}</button>`).join('')}</div></div>`
    const s = a.state, help = teams()?.helper
    return `<div class="msg ai"><div class="tmsg ${s ?? ''}"><div class="tmto">${one.direct ? avatar(one.name, 32) : `<i class="tmg">${li('users', 16)}</i>`}<span><small>${s === 'sent' ? 'Sent on Teams to' : s === 'wait' ? countLine('Sends', a.until ?? Date.now() + WAIT, WAIT) + ' on Teams to' : 'Teams message to'}</small><b>${esc(one.name)}</b></span></div><textarea data-tmsg="${i}" rows="${Math.min(10, Math.max(2, a.message.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 66)), 0)))}" aria-label="Message to ${esc(one.name)}" ${s === 'fixing' || s === 'sending' || s === 'sent' ? 'readonly' : ''}>${esc(a.message)}</textarea>${a.note ? `<p class="tmnote">${esc(a.note)}</p>` : ''}<div class="acts">${s === 'sent' ? `<button class="act" data-topen="${esc(one.id)}">Open chat</button>` : s === 'sending' ? '<button class="act pri" disabled>Sending…</button>' : s === 'fixing' ? `<button class="act" disabled>Writing it properly…</button><button class="act" data-tundo="${i}">Cancel</button>` : s === 'wait' ? countActs('Send now', { now: `data-tnow="${i}"`, wait: `data-tundo="${i}"`, cancel: `data-tdrop="${i}"` }) : `<button class="act pri" data-tsend="${i}">${help ? 'Send now' : 'Copy and open chat'}</button><button class="act" data-tfix="${i}" ${a.message ? '' : 'hidden'}>Fix wording</button><button class="act" data-topen="${esc(one.id)}">Open chat</button><button class="act" data-tdrop="${i}">Cancel</button>`}</div>${help && a.sure && s !== 'sent' ? autoSwitch() : ''}${help || s === 'sent' ? '' : '<small class="asrc">To send from here, add the Cortex helper to Chrome (Teams tab, Connect Chrome).</small>'}</div></div>` }
  if (a.kind === 'job') return `<div class="msg ai">${a.text ? `<p>${esc(a.text)}</p>` : ''}${a.ids.map(jobSlot).join('')}</div>`
  if (a.kind === 'plan') return `<div class="msg ai"><p>${esc(a.text)}</p><ol class="plan">${a.plan.map((p, k) => `<li><span>${esc(p.text)}</span><div class="acts"><button class="act" data-e="${p.target.kind}:${esc(p.target.id)}">Open</button><button class="act pri" data-copyplan="${i}:${k}">Message ${esc(p.to.split(' ')[0]!)}</button></div></li>`).join('')}</ol></div>`
  const body = a.kind === 'notes' ? (memHtml() || '<p class="empty">I am not holding any notes or reminders.</p>')
    : a.kind === 'sections' ? a.sections.map(secHtml).join('')
    : a.kind === 'status' ? `<dl class="kv glance">${a.pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><div class="acts"><button class="act pri" data-e="${a.target.kind}:${esc(a.target.id)}">Open details</button></div>`
    : a.kind === 'draft' ? `<textarea data-draft="${i}" rows="3">${esc(a.message)}</textarea><div class="acts"><button class="act pri" data-copydraft="${i}">${/channel/i.test(a.to) ? 'Copy message' : 'Send on Teams'}</button></div>`
    : a.kind === 'review' ? `<div class="acts"><button class="act pri" data-review="${esc(a.prId)}">Set up the review…</button></div>` : ''
  return `<div class="msg ai"><p>${esc(a.text)}</p>${body}${a.kind === 'sections' && a.src ? `<small class="asrc">${esc(a.src)}</small>` : ''}</div>`
}

function paint() {
  const o = store.get('org'); if (!o) { panel.querySelector('.asst-body')!.innerHTML = pload('Getting your team’s data ready…', 'lg', { fill: true }); return }
  const sb = panel.querySelector<HTMLButtonElement>('.askform .send')!; sb.innerHTML = busy ? STOP_IC : SEND_IC; sb.classList.toggle('stop', !!busy); sb.title = busy ? 'Stop this answer (Esc)' : 'Send (Enter)'; sb.setAttribute('aria-label', busy ? 'Stop' : 'Send')
  panel.querySelector<HTMLElement>('.ahint')!.hidden = mode !== 'ask'; panel.querySelector<HTMLElement>('[data-newchat]')!.hidden = true; const hb = panel.querySelector<HTMLElement>('[data-hist]')!; { const fb = panel.querySelector<HTMLElement>('[data-folb]')!, n = following().length; fb.hidden = mode !== 'ask'; fb.innerHTML = fol !== null ? 'Back to chat' : `Following${n ? `<em>${n}</em>` : ''}`; fb.setAttribute('aria-pressed', String(fol !== null)) } hb.hidden = mode !== 'ask'; hb.textContent = hist ? 'Back to chat' : 'History'; hb.setAttribute('aria-pressed', String(hist))
  const body = panel.querySelector<HTMLElement>('.asst-body')!, scroll = body.scrollTop
  panel.classList.toggle('wide', mode === 'brief')
  panel.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)))
  panel.querySelector<HTMLElement>('.askform')!.hidden = mode !== 'ask'
  if (mode === 'brief') {
    const secs = briefSections(o, store.get('activity'))
    patch(body, `${briefTitle()}<p class="lead">${esc(headline(o))}</p>${remHero()}<div class="acts"><button class="act" data-speak>${speaking ? '■ Stop' : '▶ Read aloud'}</button><button class="act" data-copybrief>Copy as text</button></div>${kpiStrip(secs)}<div class="bgrid">${notesHtml()}${secs.map(secHtml).join('')}</div><p class="hint">${o.source === 'bridge' ? 'Live from Azure DevOps' : 'Sample data'} · synced ${new Date(o.syncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Re-reads automatically when data refreshes.</p>`)
  } else {
    const last = log[log.length - 1], asked = new Set(log.filter((m) => m.me).map((m) => m.me))
    const follow = last?.a && !busy ? STARTERS.filter((x) => !asked.has(x.q)).slice(0, 3) : []
    if (fol !== null) { patch(body, followHtml(fol)); fillJobs(body); panel.querySelector<HTMLElement>('[data-newchat]')!.hidden = !log.length; body.scrollTop = scroll; return }
    if (hist) { patch(body, histHtml()); panel.querySelector<HTMLElement>('[data-newchat]')!.hidden = !log.length; return }
    patch(body, log.length
      ? log.map((m, i) => { const html = m.me ? `<div class="msg me"${m.typed ? ` title="You typed: ${esc(m.typed)}"` : ''}>${esc(m.me)}${m.via === 'notch' ? `<small class="via">From the notch${m.at ? ' · ' + fmt(m.at) : ''}</small>` : ''}</div>` : answerHtml(m.a!, i); return i >= seen ? html.replace('class="msg ', 'class="msg in ') : html }).join('') + (follow.length ? `<div class="afollow"><span>Try next</span>${follow.map((x) => `<button class="jchip" data-chip="${esc(x.q)}">${li(x.icon, 13)}${esc(x.title)}</button>`).join('')}</div>` : '')
      : `<div class="ahero"><span class="aorb big"><i></i><i></i><i></i></span><h2>Ask Cortex</h2><p>Answers come from your live PRs, people, tickets and terminals. Nothing is sent or changed unless you approve it.</p></div><div class="acards">${STARTERS.map((x) => `<button class="acard" data-chip="${esc(x.q)}"><i>${li(x.icon, 17)}</i><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></button>`).join('')}</div>`)
    panel.querySelector<HTMLElement>('[data-newchat]')!.hidden = !log.length
  }
  if (mode === 'ask') { seen = log.length; saveChat() }
  fillJobs(body)
  body.scrollTop = mode === 'ask' && log.length ? body.scrollHeight : scroll
}

/** Compact, text-only snapshot of the live data for the AI to answer from. */
/** What the question is about, in full: the people, PRs and tickets it names (or the last message named), so the AI sees the detail instead of a trimmed list. */
function focusBlock(o: OrgSnapshot, q: string, prior: string): string {
  const nm2 = (id?: string) => o.members.find((m) => m.id === id)?.name ?? '?', out: string[] = [], seen = new Set<string>()
  const scan = (t: string) => {
    const low = t.toLowerCase()
    for (const m of o.members) { const first = m.name.split(' ')[0]!.toLowerCase(); if (!seen.has('m' + m.id) && (low.includes(m.name.toLowerCase()) || (first.length >= 3 && new RegExp(`\\b${rxEsc(first)}\\b`).test(low)))) { seen.add('m' + m.id); const f = findMember(o, m.name); if (!f) continue
      const mine = o.prs.filter((p) => p.authorId === f.id && p.status !== 'healthy'), owes = owedPRs(o, f), items = o.items.filter((i) => i.assigneeId === f.id && !/^(closed|done|removed|resolved)/i.test(i.state))
      out.push(`PERSON ${f.name}: ${f.presence}, load ~${f.loadH}h of ${f.capacityH}h.\n  Their open PRs: ${mine.map((p) => `#${p.id} "${p.title}" ${p.status} ${p.ageDays}d${p.conflicts ? ' ' + p.conflicts + ' conflicts' : ''}${p.blockReason ? ' (' + p.blockReason + ')' : ''}`).join('; ') || 'none'}\n  Reviews they owe: ${owes.map((p) => `#${p.id} "${p.title}" ${p.ageDays}d`).join('; ') || 'none'}\n  Work items: ${items.map((i) => `${i.id} "${i.title}" ${i.state}`).join('; ') || 'none'}`) } }
    for (const id of new Set([...t.matchAll(/#?\b(\d{3,7})\b/g)].map((x) => x[1]!))) {
      const p = o.prs.find((x) => x.id === id); if (p && !seen.has('p' + id)) { seen.add('p' + id); out.push(`PR #${p.id} "${p.title}" by ${nm2(p.authorId)} in ${p.repo}: ${p.status}, ${p.ageDays}d old, CI ${p.ci}, ${p.conflicts ?? 0} conflicts, ${p.threadsActive ?? 0}/${p.threadsTotal ?? 0} active threads, ${p.add ?? 0}+/${p.del ?? 0}- lines${p.blockReason ? ', blocked: ' + p.blockReason : ''}. Reviewers: ${(p.votes ?? []).map((v) => `${v.name} ${v.vote >= 5 ? 'approved' : v.vote < 0 ? 'rejected' : 'pending'}`).join(', ') || 'none'}`) }
      const it = o.items.find((x) => x.id === id); if (it && !seen.has('i' + id)) { seen.add('i' + id); out.push(`WORK ITEM ${it.id} "${it.title}": ${it.kind}, ${it.state}, P${it.priority}, owner ${nm2(it.assigneeId)}${it.blocked ? ', blocked' : ''}`) }
    }
  }
  scan(q); if (!out.length) scan(prior) // a follow-up like "and what about his reviews?" keeps the same subject
  return out.length ? `=== FOCUS (what the question is about; use this first) ===\n${out.join('\n')}\n\n` : ''
}
const chatSoFar = () => { const t = log.slice(0, -1).filter((m) => m.me || (m.a && !(m.a.kind === 'text' && m.a.pending))).slice(-8).map((m) => (m.me ? 'User: ' + m.me : 'Cortex: ' + (m.a?.text ?? '').slice(0, 500))).join('\n'); return t ? `=== CHAT SO FAR (earlier messages, for follow-ups) ===\n${t}\n\n` : '' }
const ACT_RULES = `=== ACTIONS ===\nOnly when the user clearly asks you to add something to their day, log work, keep a note, set a reminder or run a project's tests, end your answer with one line per item, in exactly one of these forms:\n${Object.values(PROPOSALS).map((p) => p.hint).join('\n')}\nThe user sees an Approve button; nothing happens until they press it. Never claim the action is done. Never propose ticket or PR changes. Otherwise add no ACTION lines.\n\n=== TEAMS MESSAGES ===\nYou CAN prepare Microsoft Teams messages. When the user asks you to message, tell, remind or ask a teammate something, answer with one short sentence and then one line per message, exactly: MESSAGE|<the person's full name, from PEOPLE or TEAMS CONTACTS>|<the message>. Write it as the lead would: short, polite, plain English, with spelling fixed and only facts from the data. Use \\n for a line break. The user sees it as a card and presses Send; never say that you cannot send messages, and never claim it was sent. Do not write MESSAGE lines when nobody asked for a message.\n\n=== FORMAT ===\nYour answer is shown as cards, so write it like this: first one short sentence that answers the question. Then, if there is more than one kind of thing to list, group it under headings written as "## Heading" (for example ## Your PRs, ## Reminders, ## People). Under a heading put one "- " bullet per item, never nested. Start a bullet about a PR with its number like "#528", a bullet about a ticket with its id, and a bullet about a person with their full name; after that add only what matters (do not repeat the title, owner, state or age, the card shows them). For a single fact use "Label: value". No tables unless asked, no bold headings, no closing summary.\n\n`
function aiContext(o: OrgSnapshot, q = ''): string {
  const prior = log.filter((m) => m.me).slice(-3, -1).map((m) => m.me).join(' ')
  const head = focusBlock(o, q, prior) + chatSoFar(), body = baseContext(o)
  return ACT_RULES + head + body.slice(0, Math.max(6000, 23500 - head.length - ACT_RULES.length))
}
/** Today's Cadence plans, so questions like "who has no plan" or "what is Krinal doing today" are answered from the real day. Waits at most 4 seconds. */
let cadT: Team | null = null
const loadCad2 = async () => { const t = await Promise.race([loadTeam(today()), new Promise<null>((r) => setTimeout(() => r(null), 4000))]); if (t?.ok) cadT = t }
const cadText = (): string => {
  if (!cadT || cadT.date !== today()) return 'Not loaded. Say so if the question needs it.'
  const us = cadT.users.filter((u) => u.readable !== false), has = us.filter((u) => u.tasks.length)
  return has.map((u) => { const s = sum(u); return `${u.name}${u.self ? ' (the lead)' : ''}: ${fh(s.planned)} planned, ${s.done}/${s.count} done: ${u.tasks.slice(0, 8).map((t) => `${t.title.slice(0, 60)} (${t.status === 'DONE' ? 'done' : t.status === 'IN_PROGRESS' ? 'in progress' : 'to do'}, ${fh(t.est ?? 0)})`).join('; ')}` }).join('\n') + `\nNo plan today: ${us.filter((u) => !u.tasks.length).map((u) => u.name).join(', ') || 'nobody'}`
}
function baseContext(o: OrgSnapshot): string {
  const nm = (id?: string) => o.members.find((m) => m.id === id)?.name ?? '?'
  const team = (id?: string) => o.teams.find((t) => t.id === id)?.name ?? ''
  const prs = o.prs.map((p) => {
    const rv = p.review?.active ? '; AI review running' : p.review?.last ? `; AI review ${p.review.last.verdict ?? 'done'}${p.review.last.counts ? ` (${p.review.last.counts.BLOCKER}B/${p.review.last.counts.MAJOR}M/${p.review.last.counts.MINOR}m)` : ''}` : ''
    const votes = (p.votes ?? []).map((v) => `${v.name}=${v.vote >= 5 ? 'approved' : v.vote < 0 ? 'rejected' : 'pending'}`).join(', ') || 'none'
    return `#${p.id} "${p.title}" by ${nm(p.authorId)} [${p.repo}] ${p.status}${p.ci === 'fail' ? ' CI-FAILED' : ''}${p.conflicts ? ` ${p.conflicts}-conflicts` : ''} ${p.ageDays}d old; reviewers: ${votes}${rv}`
  }).join('\n')
  const ppl = o.members.map((m) => `${m.name} [${team(m.teamId)}] ${m.presence}, ${o.prs.filter((p) => p.authorId === m.id).length} open PRs, load ~${m.loadH}h`).join('\n')
  const items = o.items.map((i) => `${i.id} "${i.title}" ${i.kind} ${i.state} → ${nm(i.assigneeId)}`).join('\n')
  const terms = o.terminals.map((t) => `${t.name ?? t.id} (${t.repo}) ${t.state}`).join('\n')
  const src = (o.sources ?? []).map((s) => `${s.name}: ${s.state} — ${s.detail}`).join('\n')
  const mem = notes().map((x) => '- ' + x.t).join('\n'), rem = reminders().map((x) => `- ${x.t} @ ${new Date(x.at).toLocaleString()}`).join('\n')
  return `Lead: ${o.me}. Data synced ${new Date(o.azureAt ?? o.syncedAt).toLocaleString()}.\n\nPULL REQUESTS (${o.prs.length}):\n${prs}\n\nPEOPLE (${o.members.length}):\n${ppl}\n\nWORK ITEMS (${o.items.length}):\n${items}\n\nTEAMS CONTACTS (people the lead can message; names only):\n${teamsChats().filter((c) => c.direct).map((c) => c.name).join(', ') || 'none loaded'}\n\nTFS TICKETS ASSIGNED TO THE LEAD (${myItems().length}):\n${myItems().map((i) => `${i.id} "${i.title}" ${i.type} ${i.state}${i.priority ? ' P' + i.priority : ''}${i.fixVersion ? ' fix ' + i.fixVersion : ''}`).join('\n') || 'none loaded'}\n\nCADENCE DAY PLANS (today):\n${cadText()}\n\nTERMINALS (${o.terminals.length}):\n${terms}\n\nSOURCES:\n${src}${mem ? `\n\nLEAD'S NOTES:\n${mem}` : ''}${rem ? `\n\nREMINDERS:\n${rem}` : ''}`.slice(0, 20000)
}

type Tmsg = Extract<Answer, { kind: 'tmsg' }>
const WAIT = 6000
/** Judge and rewrite: the fast AI turns what was typed into the message itself, or says it is not a message at all (then false: it is answered as a question). It sees that one line only. */
async function prepare(m: Tmsg, said: string, mayAuto: boolean, extra = ''): Promise<boolean> {
  const draft = m.message, who = m.to[0]!.name; m.state = 'fixing'; m.note = undefined; paint()
  const first = who.split(' ')[0]!.toLowerCase(), first3 = (x: string) => x.toLowerCase().split(/\s+/).slice(0, 3)
  /** The AI sometimes hands the instruction back ("ask krinal how many...") or explains itself. That must never go out by itself. */
  const odd = (x: string) => (/^(ask|aks|tell|ping|message|msg|remind|inform|notify|let|say|send)$/.test(first3(x)[0] ?? '') && first3(x).some((w) => w.replace(/[^\p{L}]/gu, '') === first)) || x.trim().toLowerCase() === said.trim().toLowerCase() || /^(here('s| is)|sure[,!]|the message|note:)/i.test(x) || x.length > said.length * 3 + 160
  const tryIt = (more: string) => askAI(`A lead typed this quick instruction (it may have many typos): "${said.slice(0, 1200)}"\nThe colleague is ${who}${m.to[0]!.direct ? '' : ' (a group chat)'}.\nWrite the exact message to send to them, as the lead, in clear, short, friendly English. Fix typos by guessing the plain meaning. Keep every name, number and link. Add no new facts, promises, times or extra sentences: say what was meant and stop.${/^\W*(?:please |can you |could you )?as?ks?k?\b|^\W*aks\b/i.test(said) ? ' If the lead is asking YOU a question about this person, and not asking you to contact them, reply exactly NOT_A_MESSAGE.' : ''}${more}`, '', undefined, true)
  // text in quotes is the message itself: it goes out as written, and no AI is asked
  const exact = /["“]([^"”]{3,})["”]\s*[.!]?\s*$/.exec(said)?.[1]?.trim()
  let r = exact ? { ok: true, text: exact } as Awaited<ReturnType<typeof askAI>> : await tryIt(extra); const tidy = (x?: string) => (x ?? '').trim().replace(/^["“]|["”]$/g, '')
  if (!exact && r.ok && odd(tidy(r.text)) && (m.state as string) === 'fixing') r = await tryIt(`\nSpeak TO ${who.split(' ')[0]} directly, as "you". Do not repeat the instruction.${extra}`)
  if ((m.state as string) !== 'fixing') return true // cancelled meanwhile
  const t = tidy(r.text); m.state = undefined
  if (r.ok && /NOT_A_MESSAGE/.test(t)) return false
  if (!r.ok || !t) { m.message = draft; m.note = 'I could not rewrite it, so check the text and press Send.'; paint(); return true }
  if (odd(t)) { m.message = t; m.note = 'Please check this wording, then press Send.'; paint(); return true }
  m.message = t.slice(0, 2000); if (!(await asJob(m, said, { sure: mayAuto && !!m.sure, spoken: !mayAuto }))) { if (mayAuto && m.sure && autoSend() && teams()?.helper) void countdown(m); else paint() } return true
}
/** Hand the finished message to the bridge as a job: its card counts down, sends and reports like every other action. False when the Teams helper is not connected: then the text is copied for you instead. */
async function asJob(m: Tmsg, said: string, o: { sure: boolean; spoken?: boolean; now?: boolean }): Promise<boolean> {
  if (!teams()?.helper || m.to.length !== 1 || !m.message) return false
  if (!log.some((x) => x.a === m)) return true // its card is gone (a new chat was started): nothing is made, so nothing can send by itself
  const r = await makeJob({ kind: 'message', to: m.to[0], text: m.message, sure: o.sure, said, ctx: { auto: autoSend(), spoken: !!o.spoken } }); if (!r.job) return false
  const e = log.find((x) => x.a === m); if (!e) { void jobDo({ do: 'hold', id: r.job.id }); return true } // the chat was replaced while the job was being made: it waits for you instead of counting down unseen
  e.a = { kind: 'job', text: '', ids: [r.job.id] }
  if (o.now) void jobDo({ do: 'start', id: r.job.id }); paint(); return true
}
/** Shows the finished message for a few seconds, then sends it. Cancel, Esc, or a click into the text stops it. */
async function countdown(m: Tmsg) { m.state = 'wait'; m.until = Date.now() + WAIT; m.note = undefined; paint(); const t0 = Date.now(); while (Date.now() - t0 < WAIT) { await new Promise((r) => setTimeout(r, 120)); if ((m.state as string) !== 'wait') return } await deliver(m) }
async function deliver(m: Tmsg) {
  const o = store.get('org'), to = m.to[0]!; m.state = 'sending'; paint(); const r = await sendChat(to.id, m.message); m.state = r.ok ? 'sent' : 'failed'; m.note = r.ok ? undefined : r.why
  const id = o?.members.find((x) => x.name === to.name)?.id; record({ kind: 'message', title: `Teams message to ${to.name}`, detail: m.message, targetKind: 'member', targetId: id ?? '', subjectId: id, status: r.ok ? 'sent' : 'failed' }); paint()
  if (panel.hidden) pushLocal({ type: 'teams.msg', tone: r.ok ? 'good' : 'bad', title: r.ok ? `Sent to ${to.name}` : `Not sent to ${to.name}`, body: r.ok ? m.message : r.why, key: to.id })
}
const holdMsgs = (): boolean => { let any = false; for (const x of log) if (x.a?.kind === 'tmsg' && (x.a.state === 'wait' || x.a.state === 'fixing')) { x.a.state = undefined; x.a.note = 'Not sent. Change it if you like, then press Send.'; any = true } if (any) paint(); return any }
async function ask(text: string, o2: { work?: boolean; wait?: boolean; /** what you typed, when `text` is that with its spelling put right */ typed?: string } = {}) {
  if (o2.work && busy) { stopAsk(); await new Promise((r) => setTimeout(r, 60)) } // a button asked for work: it comes before an answer still being written
  const o = store.get('org'); if (!o || !text.trim()) return
  hist = false; fol = null; const ty = o2.typed && o2.typed !== text ? { typed: o2.typed } : {}
  const rx = { busy: !!busy, hasChat: (r: string) => !!messageCard(r) }; let rt = o2.work ? { to: 'work' as const, text, forced: true } as ReturnType<typeof route> : route(text, o, rx); if (rt.to === 'screen') { text = '/do ' + rt.text; rt = route(text, o, rx) } // what this sentence is: core/route.ts
  const card = rt.to === 'message' ? messageCard(rt.rest) : null
  const spoken = document.documentElement.dataset.spoken === '1'; delete document.documentElement.dataset.spoken
  if (card) { const mine = { me: text, ...ty }, en = { a: card }; log.push(mine, en); log = log.slice(-LINES); paint(); if (card.kind === 'tmsg' && card.to.length === 1 && card.message && !(await prepare(card, text, !spoken))) { log = log.filter((x) => x !== mine && x !== en); return ask('/ask ' + text, { ...ty }) } return }
  // "8.7.10 items running, done, in arch review": tickets from TFS beside their Agent OS stage, read and counted here, not by the AI
  const bq = rt.to === 'board' ? rt.ask : null
  if (bq && !busy) { const en: { me?: string; a?: Answer } = { a: { kind: 'text', text: 'Reading TFS and Agent OS…', pending: true } }; log.push({ me: text, ...ty }, en); log = log.slice(-LINES); paint(); en.a = await boardAnswer(bq, o); paint(); return void setTimeout(() => [...panel.querySelectorAll<HTMLElement>('.msg.me')].pop()?.scrollIntoView({ block: 'start' }), 60) }
  // work, not a question: a ticket, a branch, a server, a Claude terminal. The AI reads the sentence; what it plans is shown as a card that starts by itself unless you stop it
  const wk = rt.to === 'work' && rt.forced ? rt.text : undefined
  // going somewhere, or a plain reminder or note: at once, no AI. All else is thought about
  const AT_ONCE = ['remember', 'remind', 'forgetall', 'go', 'workspace', 'open'], think = rt.to === 'think' && hasCap('claude') && !AT_ONCE.includes(answer(o, text, store.get('activity')).kind)
  if (rt.to === 'work' || think) {
    const said = wk ?? text, entry: { me?: string; a?: Answer } = { a: { kind: 'text', text: 'Thinking…', pending: true } }; log.push({ me: text, ...ty }, entry); log = log.slice(-LINES)
    const mine = busy = { ctl: new AbortController(), t0: Date.now(), timer: window.setInterval(tickThink, 400), about: subjectsOf(o, said) }; paint()
    const pr = [...said.matchAll(/\b(\d{3,7})\b/g)].map((x) => o.prs.find((p) => p.id === x[1])).find(Boolean), shown = document.querySelector<HTMLElement>('.drawer.open [data-aosadd], .tgp [data-aosadd]')?.dataset.aosadd
    const offStep = onEvent('agent', (m) => { let e: { from?: string; step?: string } = {}; try { e = JSON.parse(m.data) } catch { return } if (e.from === 'desk' && e.step && busy === mine && (entry.a as { pending?: boolean } | undefined)?.pending) { entry.a = { kind: 'text', text: e.step, pending: true }; paint() } })
    const r = await planJob(said, { spoken, ...ty, auto: !o2.wait && autoSend(), ...(think ? { reason: true } : {}), open: openNow(), ticket: shown, chat: log.slice(-8, -2).map((m) => m.me ?? m.a?.text ?? '').join('\n').slice(0, 1200), ...(pr ? { pr: `#${pr.id} "${pr.title}" in ${pr.repo}` } : {}) }, mine.ctl.signal)
    offStep(); clearInterval(mine.timer); busy = null; const k = log.indexOf(entry); seen = k < 0 ? log.length : k
    if (r.show) dispatchEvent(new CustomEvent('cortex:terminal', { detail: r.show }))
    if (r.why === 'stopped') { entry.a = { kind: 'text', text: 'Stopped. Nothing was started.' }; return paint() }
    if (think && !r.ok && /^The AI did not answer/.test(r.why ?? '')) { const byData = answer(o, text, store.get('activity')); if (!(byData.kind === 'text' && byData.unknown)) { entry.a = byData; return paint() } } // no AI just now: what the fixed rules know
    if (r.none && !wk) { log.splice(Math.max(0, k - 1), 2); return ask('/ask ' + text, { ...ty }) }
    entry.a = r.job ? { kind: 'job', text: r.say ?? (r.held ? 'This one needs your OK first.' : 'Here is what I will do:'), ids: r.jobs?.length ? r.jobs : [r.job.id] } : { kind: 'text', text: r.say ?? r.why ?? 'That is not something I can start. Say which ticket, branch or project.' }
    return paint()
  }
  if (rt.to === 'planday') text = STARTERS[2]!.q // "plan my day" is a request, not a task called "my day"
  if (rt.to === 'day') { close(); window.dispatchEvent(new CustomEvent('cortex:log', { detail: { text: rt.text, run: true, mode: 'plan' } })); return }
  if (rt.to === 'log') { close(); window.dispatchEvent(new CustomEvent('cortex:log', { detail: { text: rt.text, run: true } })); return }
  let a: Answer, forced: string | null = null, local = false
  const sl = /^\/([a-z]+)\s*([\s\S]*)$/i.exec(text.trim())
  if (sl) {
    const r: Result = runCommand(o, sl[1]!.toLowerCase(), sl[2]!)
    if ('clear' in r) { newChat(); return paint() }
    if ('ai' in r) { forced = r.ai; a = { kind: 'text', text: '' } }
    else if ('run' in r) { log.push({ me: text, ...ty }, { a: { kind: 'text', text: r.text } }); log = log.slice(-LINES); r.run(); return paint() }
    else if ('wait' in r) { const en: { me?: string; a?: Answer } = { a: { kind: 'text', text: r.text } }; log.push({ me: text, ...ty }, en); log = log.slice(-LINES); paint(); en.a = await r.wait; return paint() }
    else { a = r; local = true }
  } else a = answer(o, text, store.get('activity'))
  if (forced !== null) text = forced
  // Explicit navigation/memory commands stay instant and local (the AI itself never takes actions).
  if (local || a.kind === 'remember' || a.kind === 'remind' || a.kind === 'forgetall' || a.kind === 'go' || a.kind === 'workspace' || a.kind === 'open') {
    log.push({ me: text, ...ty }, { a }); log = log.slice(-LINES)
    if (a.kind === 'remember') addNote(a.note, a.idea)
    else if (a.kind === 'remind') addReminder(a.reminder)
    else if (a.kind === 'forgetall') forgetAll()
    else if (a.kind === 'go') dispatchEvent(new CustomEvent('cortex:view', { detail: a.view }))
    else if (a.kind === 'workspace') { close(); dispatchEvent(new CustomEvent('cortex:open-workspace', { detail: a.id })) }
    else if (a.kind === 'open') openEntity(a.target.kind, a.target.id)
    return paint()
  }
  // Everything else is a question → answered by the real AI (Claude CLI via the bridge), read-only.
  // What the fixed rules already worked out from your data. It is shown when there is no AI here, or when the AI cannot be reached.
  const byRules = forced === null && !(a.kind === 'text' && a.unknown) ? a : null
  if (byRules && !hasCap('claude')) { log.push({ me: text, ...ty }, { a: byRules }); log = log.slice(-LINES); return paint() }
  if (busy) { log.push({ me: text, ...ty }, { a: { kind: 'text', text: 'I am still answering the question before this one. Press Stop, or ask again when it is done.' } }); log = log.slice(-LINES); return paint() }
  // kept by reference: commands you run meanwhile add messages after it
  const entry: { me?: string; a?: Answer } = { a: { kind: 'text', text: 'Thinking…', pending: true } }
  log.push({ me: text, ...ty }, entry); log = log.slice(-LINES)
  const mine = busy = { ctl: new AbortController(), t0: Date.now(), timer: window.setInterval(tickThink, 400), about: subjectsOf(o, text) }; paint()
  await loadCad2()
  const r = mine.ctl.signal.aborted ? { ok: false, stopped: true } as Awaited<ReturnType<typeof askAI>> : await askAI(text, aiContext(o, text), mine.ctl.signal)
  clearInterval(mine.timer); busy = null; const at0 = log.indexOf(entry); seen = at0 < 0 ? log.length : at0 // the answer slides in where the working card was
  if (r.stopped) { entry.a = { kind: 'text', text: 'Stopped. Nothing was changed.' }; return paint() }
  if (!r.ok && byRules) { entry.a = byRules; return paint() }
  const at = o.azureAt ?? o.syncedAt, mins = Math.round((Date.now() - at) / 60000)
  const sp = r.ok && r.text ? splitActions(r.text) : null
  entry.a = { kind: 'text', acts: sp?.acts.length ? sp.acts : undefined, text: sp ? sp.text || (sp.msgs.length ? 'Here is the message. Nothing is sent until you press Send.' : 'Here is what I suggest:') : `I couldn't reach the AI (${r.error ?? 'unknown error'}). Is the Claude CLI signed in on this machine? Commands still work: type / to see them.`, src: r.ok && r.text ? `From your live data, synced ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${mins > 30 ? ` (${mins} min ago, may be out of date)` : ''}` : undefined }
  if (sp?.msgs.length) { const k = log.indexOf(entry); log.splice(k < 0 ? log.length : k + 1, 0, ...sp.msgs.map((a2) => ({ a: a2 }))) }
  paint()
}
let askFix: ReturnType<typeof watchFix> | null = null
const stopSpeech = () => { try { speechSynthesis.cancel() } catch { /* none */ } speaking = false }
/** `glance`: it came out under the pointer, so the keyboard stays where it was. */
export function open(m: Mode = mode, glance = false) { if (m === 'ask') follow(); mode = m; document.documentElement.dataset.motion = store.get('settings').anim; panel.hidden = false; pressed(); paint(); const bd = panel.querySelector<HTMLElement>('.asst-body')!; bd.classList.remove('enter'); void bd.offsetWidth; bd.classList.add('enter'); setTimeout(() => bd.classList.remove('enter'), 1100); if (m === 'ask') { void jobDo({ do: 'warm' }); askFix?.warm() } if (m === 'ask' && !glance) requestAnimationFrame(() => panel.querySelector<HTMLInputElement>('.askform input')?.focus()) }
export function close() { panel.hidden = true; stopSpeech(); pressed() }
const pressed = () => document.querySelectorAll<HTMLElement>('.isl [data-open]').forEach((b) => b.setAttribute('aria-pressed', String(!panel.hidden && b.dataset.open === mode)))

export function mountAssistant(parent: HTMLElement) {
  const bar = h('div', 'topact isl', '<button data-open="brief" title="Morning brief (B)" aria-label="Morning brief">' + li('sparkles', 17) + '</button><button data-open="ask" title="Chat with Cortex (/)" aria-label="Chat with Cortex">' + li('message', 17) + '</button><button data-bell title="Notifications" aria-label="Notifications">' + li('bell', 17) + '<i class="nbadge" hidden>0</i></button>')
  follow() // after a restart the talk goes on where it was, unless you had started a new one
  panel = h('section', 'asst glass'); panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Brief and Ask')
  panel.innerHTML = `<header><div class="seg"><button data-mode="brief">Brief</button><button data-mode="ask">Ask</button></div><span class="hsp"></span><button class="ncbtn" data-folb hidden title="The work Cortex is keeping an eye on">Following</button><button class="ncbtn" data-hist hidden title="Earlier chats">History</button><button class="ncbtn" data-newchat hidden title="Start a new conversation">New chat</button><button class="ncbtn fsb" data-full title="Full screen" aria-label="Full screen" aria-pressed="false">${li('external', 13)}<span>Full screen</span></button><button class="x" data-close aria-label="Close">${li('x', 16)}</button></header><div class="asst-body"></div><div class="cmdmenu" role="listbox" hidden></div><form class="askform" hidden><button type="button" class="slash" data-slash title="Commands" aria-label="Commands">/</button><input autocomplete="off" placeholder="Ask about your team, PRs or tickets" aria-label="Ask Cortex"><button type="button" class="slash" data-talk title="Talk (V)" aria-label="Talk">${li('mic', 16)}</button><button class="send" type="submit" aria-label="Send">${SEND_IC}</button></form><p class="ahint" hidden><kbd>/</kbd> commands<span>·</span><kbd>Enter</kbd> send<span>·</span><kbd>Esc</kbd> stop or close</p>`
  parent.append(bar, panel)
  bar.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-open]'); if (b) panel.hidden || mode === b.dataset.open ? (panel.hidden ? open(b.dataset.open as Mode) : close()) : open(b.dataset.open as Mode) })
  panel.addEventListener('click', async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!t) return
    const d = t.dataset, o = store.get('org')!
    if (d.close !== undefined) return close()
    if (d.bjump) { const el2 = panel.querySelector<HTMLElement>('#bs-' + d.bjump); el2?.scrollIntoView({ block: 'start', behavior: 'smooth' }); el2?.classList.add('flash'); setTimeout(() => el2?.classList.remove('flash'), 1200); return }
    if (d.mode) return open(d.mode as Mode)
    if (d.u) return openUrl(d.u)
    if (d.e) { const [k, ...r] = d.e.split(':'); return openEntity(k as EntityKind, r.join(':')) }
    if (d.chip) return ask(d.chip)
    if (d.newchat !== undefined) { newChat(); return paint() }
    if (d.folb !== undefined) { fol = fol === null ? '' : null; hist = false; return paint() }
    if (d.fol !== undefined) { fol = d.fol; return paint() }
    if (d.hist !== undefined) { hist = !hist; fol = null; sureClear = false; if (hist) void pullPhone().then((p) => { phoneTalk = (p?.talk ?? []).filter((t) => t.by === 'phone').reverse(); if (hist) paint() }); return paint() }
    if (d.chat) { const c = readChats().find((x) => x.id === d.chat); if (c) { leaveChat(); load(c); writeChats([{ ...c, at: Date.now() }, ...readChats().filter((x) => x.id !== c.id)]); setNow(c.id); hist = false } return paint() }
    if (d.delchat) { writeChats(readChats().filter((x) => x.id !== d.delchat)); if (d.delchat === chatId) { leaveChat(); log = []; chatId = ''; setNow(''); seen = 0 } return paint() }
    if (d.clearchats !== undefined) { if (!sureClear) { sureClear = true; return paint() } try { localStorage.removeItem(CHATS) } catch { /* nothing kept */ } leaveChat(); log = []; chatId = ''; setNow(''); seen = 0; sureClear = false; return paint() }
    if (d.slash !== undefined) { const i2 = panel.querySelector<HTMLInputElement>('.askform input')!; i2.value = '/'; i2.focus(); i2.dispatchEvent(new Event('input')); return }
    if (d.forget) { forgetNote(+d.forget); return paint() }
    if (d.unremind) { dropReminder(d.unremind); return paint() }
    if (d.copyplan) {
      const [i, k] = d.copyplan.split(':').map(Number), m = log[i!]?.a; if (!m || m.kind !== 'plan') return
      const p = m.plan[k!]!
      return teamsSend([{ name: p.to, text: p.message, done: (status, detail) => { record({ kind: 'message', title: p.text, detail, targetKind: p.target.kind === 'team' ? 'member' : p.target.kind, targetId: p.target.id, subjectId: o.members.find((x) => x.name === p.to)?.id, status }) } }])
    }
    if (d.undo) { const [i, k] = d.undo.split(':').map(Number), m = log[i!]?.a, x = m?.kind === 'text' ? m.acts?.[k!] : undefined; if (x?.state === 'done') { PROPOSALS[x.type].undo?.(x); x.state = 'undone' } return paint() }
    if (d.approve || d.dismiss) {
      const [i, k] = (d.approve ?? d.dismiss)!.split(':').map(Number), m = log[i!]?.a, x = m?.kind === 'text' ? m.acts?.[k!] : undefined; if (!x || (x.state && x.state !== 'failed')) return
      if (d.dismiss) x.state = 'dismissed'
      else if (x.type === 'remind') { if (await PROPOSALS.remind.run(o, x)) x.state = 'done'; else { t.textContent = 'Could not read the time. Rephrase in Ask'; return } }
      else { x.state = 'working'; paint(); x.state = (await PROPOSALS[x.type].run(o, x)) ? 'done' : 'failed' }
      return paint()
    }
    if (d.tpick) { const [i, k] = d.tpick.split(':').map(Number), m = log[i!]?.a; if (m?.kind === 'tmsg') { m.to = [m.to[k!]!]; m.text = '' } return paint() }
    if (d.topen) return void openChat(d.topen)
    if (d.tfix) { const m = log[+d.tfix]?.a, ta = panel.querySelector<HTMLTextAreaElement>(`[data-tmsg="${d.tfix}"]`); if (m?.kind !== 'tmsg' || !ta?.value.trim()) return; m.message = ta.value.trim(); void prepare(m, `Message ${m.to[0]!.name}: ${m.message}`, false); return }
    if (d.tnow) { const m = log[+d.tnow]?.a; if (m?.kind === 'tmsg' && m.state === 'wait') { m.state = 'sending'; void deliver(m) } return }
    if (d.tundo) { holdMsgs(); return }
    if (d.tdrop) { const k = +d.tdrop, m = log[k]?.a; if (m?.kind === 'tmsg' && m.state !== 'sending' && m.state !== 'sent') { m.state = undefined; log[k] = { a: { kind: 'text', text: `Cancelled. Nothing was sent to ${m.to[0]?.name ?? 'them'}.` } }; paint() } return }
    if (d.tsend) {
      const m = log[+d.tsend]?.a, ta = panel.querySelector<HTMLTextAreaElement>(`[data-tmsg="${d.tsend}"]`); if (m?.kind !== 'tmsg' || !ta || m.state === 'wait' || m.state === 'sending') return; m.message = ta.value.trim(); if (!m.message) { ta.focus(); return }
      if (!teams()?.helper) { const ok = await copy(m.message); m.note = ok ? 'Copied. Paste it in the chat and press Enter.' : 'Copy failed.'; paint(); return void openChat(m.to[0]!.id) }
      m.state = 'sending'; paint() // set before the bridge answers, so a second press cannot make a second message
      if (!(await asJob(m, m.message, { sure: false, now: true }))) void deliver(m); return
    }
    if (d.review) return openEntity('pr', d.review, 'review')
    if (d.copybrief !== undefined) { const ok = await copy(briefText(o, briefSections(o, store.get('activity')))); t.textContent = ok ? 'Copied' : 'Copy failed'; return }
    if (d.speak !== undefined) {
      if (speaking) { stopSpeech(); return paint() }
      try { const u = new SpeechSynthesisUtterance(headline(o)); u.onend = () => { speaking = false; paint() }; speaking = true; speechSynthesis.speak(u); paint() } catch { speaking = false; t.textContent = 'Voice not available here' }
      return
    }
    if (d.copydraft) {
      const m = log[+d.copydraft]?.a; if (!m || m.kind !== 'draft') return
      const text = panel.querySelector<HTMLTextAreaElement>(`[data-draft="${d.copydraft}"]`)!.value
      const log1 = (status: 'sent' | 'copied' | 'failed', detail: string) => { record({ kind: 'message', title: `Asked ${m.to} about ${m.about.kind === 'pr' ? 'PR #' + m.about.id : m.about.kind === 'item' ? 'work item ' + m.about.id : m.about.kind === 'member' ? 'themselves' : m.about.kind}`, detail, targetKind: m.about.kind === 'team' ? 'member' : m.about.kind, targetId: m.about.id, subjectId: o.members.find((x) => x.name === m.to)?.id, status }) }
      if (!/channel/i.test(m.to)) return teamsSend([{ name: m.to, text, done: log1 }])
      const ok = await copy(text); log1(ok ? 'copied' : 'failed', text)
      t.textContent = ok ? `Copied. Paste it to ${m.to.split(' ')[0]} in Teams` : 'Copy failed'
    }
  })
  const inp = panel.querySelector<HTMLInputElement>('.askform input')!, menu = panel.querySelector<HTMLElement>('.cmdmenu')!
  let msel = 0, mitems: typeof COMMANDS = []
  const drawMenu = () => {
    const m = /^\/([a-z]*)$/i.exec(inp.value); mitems = m ? matching(m[1]!) : []; msel = Math.min(msel, Math.max(0, mitems.length - 1)); menu.hidden = !mitems.length
    menu.innerHTML = mitems.map((c, i) => `<button type="button" role="option" aria-selected="${i === msel}" data-cmd="${c.name}"><i>${li(c.icon, 15)}</i><b>/${c.name}</b><span>${esc(c.desc)}</span><small>${esc(c.args)}</small></button>`).join('')
  }
  const pickCmd = (c: (typeof COMMANDS)[number]) => { inp.value = `/${c.name}${c.args || c.needsArg ? ' ' : ''}`; menu.hidden = true; inp.focus(); if (!c.args && !c.needsArg) panel.querySelector<HTMLFormElement>('.askform')!.requestSubmit() }
  const fix = askFix = watchFix(inp, (b) => postJson('/api/fix', b).then((r) => r.json()), () => hasCap('claude'), () => [...log].reverse().find((m) => m.a?.text)?.a?.text ?? '')
  inp.addEventListener('input', () => { msel = 0; drawMenu() })
  inp.addEventListener('keydown', (e) => {
    if (menu.hidden) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); msel = (msel + (e.key === 'ArrowDown' ? 1 : -1) + mitems.length) % mitems.length; drawMenu() }
    else if (e.key === 'Tab' || (e.key === 'Enter' && inp.value.slice(1).toLowerCase() !== mitems[msel]?.name)) { e.preventDefault(); const c = mitems[msel]; if (c) pickCmd(c) }
    else if (e.key === 'Escape') { e.stopPropagation(); menu.hidden = true }
  })
  menu.addEventListener('mousedown', (e) => { e.preventDefault(); const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]'); const c = COMMANDS.find((x) => x.name === b?.dataset.cmd); if (c) pickCmd(c) })
  panel.querySelector('.askform')!.addEventListener('submit', (e) => { e.preventDefault(); const i = panel.querySelector<HTMLInputElement>('.askform input')!; if (i.readOnly) return; if (busy) return stopAsk(); const v = i.value.trim(); menu.hidden = true; void fix.take(v, (f) => { const m = [...log].reverse().find((x) => x.me === v); if (m) { m.me = f; m.typed = v; paint() } }).then((text) => { i.value = ''; return ask(text, { typed: v }) }) })
  addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable
    if (e.key === 'Escape' && !panel.hidden && [holdMsgs(), holdJobs()].some(Boolean)) { e.stopPropagation(); return }
    if (e.key === 'Escape' && !panel.hidden && busy) { e.stopPropagation(); stopAsk(); return }
    if (e.key === 'Escape' && !panel.hidden && menu.hidden && !document.querySelector('.drawer.open')) { close(); return }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || keyTaken(e) || document.querySelector('.ws')?.classList.contains('booted')) return
    if (e.key === 'b' || e.key === 'B') { e.preventDefault(); panel.hidden || mode !== 'brief' ? open('brief') : close() }
    else if (e.key === '/' || e.key === 'j' || e.key === 'J') { e.preventDefault(); open('ask') }
  }, true)
  // a reminder rings: it comes out of the notch here, and out of the computer's own notch while you are in another app (quick.ts). Answered in one place, it leaves the other
  const deskNotch = async () => { try { return ((await (window as unknown as { cortexDesktop?: { desk?: () => Promise<{ stay?: boolean } | null> } }).cortexDesktop?.desk?.()) ?? null)?.stay === true } catch { return false } }
  initReminders((r, time) => {
    void ping(0.8, 0); void deskNotch().then((there) => { if (there || typeof Notification === 'undefined' || Notification.permission !== 'granted') return; try { new Notification('Cortex reminder', { body: r.t, tag: r.id }) } catch { /* ignore */ } })
    const old = document.querySelector<HTMLElement>(`.remtoast[data-rid="${CSS.escape(r.id)}"]`); if (old) { old.classList.remove('again'); void old.offsetWidth; old.classList.add('again'); return }
    const t = h('div', 'remtoast glass', `<i class="rbell">${li('bell', 20)}</i><div><b>Reminder${Date.now() - r.at > 90000 ? ` · was due ${whenTxt(r.at).toLowerCase()}` : ''}</b><span>${esc(r.t)}</span></div><div class="acts"><button class="act pri" data-done>Done</button><button class="act" data-lt="10">10 min</button><button class="act" data-lt="60">1 hour</button><button class="act" data-lt="tomorrow">Tomorrow</button></div>`); t.setAttribute('role', 'alert'); t.dataset.rid = r.id; t.dataset.at = String(r.at); if (time > 1) t.classList.add('again')
    ;(document.querySelector('.rems') ?? document.body.appendChild(h('div', 'rems'))).append(t) // lives in the island and stays until you answer it; a second one stacks below
    t.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.lt) setReminder(r.id, { at: laterAt(b.dataset.lt) }); else if (isTimer(r)) dropReminder(r.id); else doneReminder(r.id) }
    if (!panel.hidden) paint()
  })
  onMemory(() => { const due = dueReminders(); document.querySelectorAll<HTMLElement>('.remtoast').forEach((t) => { if (!due.some((r) => r.id === t.dataset.rid && String(r.at) === t.dataset.at)) t.remove() }) })
  onMemory(() => { if (!panel.hidden && mode === 'brief') paint() })
  store.on('org', (_o, prev) => { if (!panel.hidden && (mode === 'brief' || !prev)) paint() })
  store.on('activity', () => { if (!panel.hidden && mode === 'brief') paint() })
  addEventListener('cortex:open-workspace', () => close())
  addEventListener('cortex:brief', () => open('brief'))
  const touch = (e: Event) => { const i = (e.target as HTMLElement).dataset.tmsg, m = i ? log[+i]?.a : undefined; if (m?.kind === 'tmsg' && m.state === 'wait') { holdMsgs(); panel.querySelector<HTMLTextAreaElement>(`[data-tmsg="${i}"]`)?.focus() } }; for (const k of ['focusin', 'pointerdown', 'beforeinput']) panel.addEventListener(k, touch)
  panel.addEventListener('change', (e) => { const t = e.target as HTMLInputElement; if (t.dataset.auto !== undefined && !t.checked) holdMsgs() })
  addEventListener('cortex:terminal', () => close())
  addEventListener('cortex:tmsg', (e) => { const c = (e as CustomEvent<{ id: string; name: string; direct: boolean }>).detail; log.push({ me: `Reply to ${c.name}` }, { a: { kind: 'tmsg', text: '', to: [c], message: '' } }); log = log.slice(-LINES); open('ask'); requestAnimationFrame(() => [...panel.querySelectorAll<HTMLTextAreaElement>('[data-tmsg]')].pop()?.focus()) })
  // a message job that went out, or was refused: kept in your activity, and told when Ask is closed. What was there at start is not told again
  const told = new Set<string>(); let started = false
  onJobs(() => {
    for (const j of jobs()) {
      if (j.kind !== 'message' || !j.to || j.by) continue; const bad = j.state !== 'running' ? j.steps.find((s) => s.state === 'failed') : undefined; if (!j.sent && !bad) continue
      const key = j.id + (j.sent ? ':sent' : ':failed'); if (told.has(key)) continue; told.add(key); if (!started) continue
      const id = store.get('org')?.members.find((x) => x.name === j.to!.name)?.id
      record({ kind: 'message', title: `Teams message to ${j.to.name}`, detail: j.make?.text ?? '', targetKind: 'member', targetId: id ?? '', subjectId: id, status: j.sent ? 'sent' : 'failed' })
      if (panel.hidden) pushLocal({ type: 'teams.msg', tone: j.sent ? 'good' : 'bad', title: j.sent ? `Sent to ${j.to.name}` : `Not sent to ${j.to.name}`, body: j.sent ? j.make?.text ?? '' : bad?.note ?? '', key: j.to.id })
    }
    started = true
  })
  addEventListener('cortex:job', ((e: CustomEvent<string>) => { fol = e.detail || ''; hist = false; open('ask') }) as EventListener)
  // the notch asked something, or work moved on: what is on screen follows
  addEventListener('storage', (e) => { if ((e.key === CHATS || e.key === NOW) && follow() && !panel.hidden && mode === 'ask') paint() })
  onJobs(() => { if (!panel.hidden && mode === 'ask' && (fol !== null || panel.querySelector('[data-folb] em')?.textContent !== (following().length ? String(following().length) : undefined))) paint() })
  addEventListener('cortex:ask', ((e: CustomEvent<string | { text: string; work?: boolean; wait?: boolean }>) => { open('ask'); const d = e.detail; void (typeof d === 'string' ? ask(d) : ask(d.text, d)) }) as EventListener)
  // an answer to an important Teams message: Cortex writes it, you read it, and only your press on Send sends it
  addEventListener('cortex:treply', ((e: CustomEvent<{ chat?: string; title: string; body: string; ask: string }>) => { const d = e.detail, who = d.title.replace(/^Urgent: |^You were tagged in | needs you$/g, ''), c = teamsChats().find((x) => x.id === d.chat) ?? teamsChats().find((x) => x.name.toLowerCase() === who.toLowerCase()); if (!c) return void openChat(d.chat ?? '')
    const m: Tmsg = { kind: 'tmsg', text: '', to: [c], message: '' }; log.push({ me: `Reply to ${c.name}: “${d.body.slice(0, 220)}”` }, { a: m }); log = log.slice(-LINES); open('ask'); void prepare(m, `They wrote: "${d.body.slice(0, 700)}". Write the lead's answer. Hint: ${d.ask.slice(0, 200)}.`, false, '\nThis is an ANSWER to what they wrote, in the language they used (Roman letters stay Roman). Never decide, approve or promise for the lead: where the lead must decide or fill something in, put it in [square brackets].') }) as EventListener)
  // full screen: the whole window for the conversation, with the text in a readable column. Kept between visits
  const setFull = (on: boolean) => { panel.classList.toggle('full', on); const b = panel.querySelector<HTMLElement>('[data-full]')!; b.setAttribute('aria-pressed', String(on)); b.querySelector('span')!.textContent = on ? 'Exit full screen' : 'Full screen'; try { localStorage.setItem('cx.askfull', on ? '1' : '') } catch { /* not kept */ } }
  panel.querySelector('[data-full]')!.addEventListener('click', () => setFull(!panel.classList.contains('full'))); if (localStorage.getItem('cx.askfull') === '1') setFull(true)
  // from the ask-anywhere bar: come up in full view, with what was asked and answered there. A last question without an answer is asked here
  addEventListener('cortex:ask-full', ((e: CustomEvent<{ q: string; a: string }[]>) => {
    open('ask'); setFull(true); const l = Array.isArray(e.detail) ? e.detail : [], last = l[l.length - 1]; for (const t of l) if (t.q && t.a && !log.some((m) => m.me === t.q)) log.push({ me: t.q }, { a: { kind: 'text', text: t.a } }); log = log.slice(-LINES); paint()
    // Cortex may have only just been opened: the question waits until the team's data is here
    if (last?.q && !last.a) { let n = 0; const go = () => { if (store.get('org')) ask(last.q); else if (n++ < 40) setTimeout(go, 500) }; go() }
  }) as EventListener)
}

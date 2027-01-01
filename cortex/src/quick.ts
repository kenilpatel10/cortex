// The ask-from-anywhere bar (quick.html, shown by desktop/quick.cjs on a system-wide shortcut): type or say a request, see Cortex think, read the answer, without leaving the app you are in.
// It sends the sentence to the same planner as Ask. An answer is shown here; work that Cortex starts (a terminal, a review, a message) is shown as a short card with its countdown.
import { postJson } from './core/http'
import { watchFix } from './core/fix'
import { fixNote, fixReminder } from './core/keepfix'
import { addAsked, CHATS, lastAsked, NOW, setNow, tail } from './core/chats'
import { phaseOf, tellJob } from './core/jobtell'
import type { Job as Live } from './core/jobs'
import { onEvent } from './core/events'
import { pload } from './ui/pload'
import { dictate, type Dictation } from './voice/voice'
import { followTheme } from './core/theme'
import { startOrb } from './phone-orb'
import { alertAct } from './core/alertact'
import { waitDrop, waterCard, type WaterCard } from './ui/sip'
import { later, onWater, water } from './core/water'
import { addNote, addReminder, doneReminder, dropNote, dropReminder, dueReminders, initReminders, isTimer, laterAt, notes as kept, onMemory, parseRemind, reminders, setNote, setReminder, soonest, whenTxt as when } from './core/memory'
import { fmt } from './core/dayapi'
import { logDay, readKnown } from './core/logday'

interface Step { text: string; state?: string }
interface Job { kind?: string; make?: { text?: string }; id: string; title: string; state: string; steps: Step[]; startsAt?: number; grave?: boolean }
/** A ticket or a pull request the answer is about. */
interface Card { k: 'ticket' | 'pr'; id: string; title: string; type?: string; state?: string; who?: string; pri?: string; repo?: string; target?: string; url?: string; done?: string }
interface Told { ok: boolean; none?: boolean; say?: string; why?: string; held?: boolean; job?: Job; jobs?: string[]; did?: string[]; cards?: Card[] }
interface Turn { q: string; /** what you typed, when its spelling was put right */ typed?: string; a: string; bad?: boolean; job?: Job; gone?: string; wait?: boolean; step?: string; did?: string[]; cards?: Card[]; said?: boolean; /** kept by the bar itself (a log, a reminder, a note): its lines, and how to take it back */ rows?: { t: string; r?: string; s?: string }[]; undo?: () => boolean | Promise<boolean>; own?: boolean }
/** What the bar does with your words. Each has a tab here and a key of its own in every app (desktop/quick.cjs). */
type Mode = 'ask' | 'log' | 'remind' | 'note' | 'idea'
interface Note { /** a reminder that rings: its id */ rem?: string; type: string; tone?: string; title: string; body?: string; ask?: string; act?: string; chat?: string; url?: string }
interface Lay { at: string; notch: boolean; nh: number; nw: number; stay?: boolean }
interface Shell { peek(): void; hide(): void; rest(): void; focus(): void; rect(r: { x: number; y: number; w: number; h: number } | null): void; place(where: string): void; open(turns: { q: string; a: string }[]): void; kept?(): void; main?(ev: string, detail: unknown): void; onWater?(f: (d: Lay & { asked: boolean }) => void): void; onShow(f: (d: Lay & { voice: boolean; again: boolean; mini: boolean; mode?: Mode; keys?: Record<string, string> }) => void): void; onLay(f: (d: Lay) => void): void; onBlur(f: () => void): void; onOver?(f: (on: boolean, right?: number) => void): void }
const shell = (window as unknown as { cortexQuick?: Shell }).cortexQuick, $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const stage = $('#stage'), isle = $('#isle'), card = $('#card'), box = $<HTMLInputElement>('#q'), out = $('#out'), micB = $('#mic'), goB = $('#go'), minB = $('#min'), orb = $('#orb'), lv = $('#lv'), fullB = $('#full'), mst = $('#mst'), mdot = $('#mdot'), toast = $('#toast')
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const IC = { mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/></svg>', stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>', go: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>', min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>' }
/** The answer's light markdown as markup: headings, lists, bold, code, links to the web. Everything is escaped first. */
function md(src: string): string {
  const inl = (t: string) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  const o: string[] = []; let list = '', para: string[] = [], code: string[] | null = null, rows: string[][] | null = null
  const table = () => { if (!rows) return; const r = rows.filter((x) => !x.every((c) => /^:?-{2,}:?$/.test(c))), head = rows.length > 1 && rows[1]!.every((c) => /^:?-{2,}:?$/.test(c)); o.push('<div class="tb"><table>' + r.map((x, i) => '<tr>' + x.map((c) => (head && !i ? '<th>' : '<td>') + inl(c) + (head && !i ? '</th>' : '</td>')).join('') + '</tr>').join('') + '</table></div>'); rows = null }
  const flush = () => { if (para.length) { o.push('<p>' + para.map(inl).join('<br>') + '</p>'); para = [] } if (list) { o.push(`</${list}>`); list = '' } }
  for (const l of src.replace(/\r/g, '').split('\n')) {
    if (/^```/.test(l)) { if (code) { o.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); code = null } else { flush(); code = [] } continue } if (code) { code.push(l); continue }
    if (/^\s*\|.*\|\s*$/.test(l)) { if (!rows) { flush(); rows = [] } rows.push(l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); continue } else if (rows) table()
    const h = /^#{1,4}\s+(.*)$/.exec(l), b = /^\s*[-*]\s+(.*)$/.exec(l), n = /^\s*\d+[.)]\s+(.*)$/.exec(l)
    if (h) { flush(); o.push('<h4>' + inl(h[1]!) + '</h4>') } else if (b || n) { const k = b ? 'ul' : 'ol'; if (para.length) { o.push('<p>' + para.map(inl).join('<br>') + '</p>'); para = [] } if (list !== k) { if (list) o.push(`</${list}>`); o.push(`<${k}>`); list = k } o.push('<li>' + inl((b ?? n)![1]!) + '</li>') } else if (!l.trim()) flush(); else { if (list) { o.push(`</${list}>`); list = '' } para.push(l) }
  }
  if (code) o.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>'); table(); flush(); return o.join('')
}
followTheme()
const svg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
const MODES: Record<Mode, { n: string; c: string; ph: string; ic: string }> = {
  ask: { n: 'Ask', c: '#6aa9ff', ph: 'Ask Cortex anything', ic: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12Z"/>') },
  log: { n: 'Log', c: '#4ade80', ph: 'What did you do? “Reviewed two PRs, 1 hour”', ic: svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>') },
  remind: { n: 'Reminder', c: '#ffb454', ph: '“in 30 minutes check PR 442”', ic: svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2.5 5.5M19 3l2.5 2.5"/>') },
  note: { n: 'Note', c: '#5ad1e6', ph: 'Write a note', ic: svg('<path d="M5 3h14v12l-6 6H5zM13 21v-6h6"/>') },
  idea: { n: 'Idea', c: '#b08cff', ph: 'What is the idea?', ic: svg('<path d="M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-1 1.2-1 2h-5c0-.8-.4-1.5-1-2Z"/>') },
}
let mode: Mode = 'ask', keysNow: Record<string, string> = {}, byeMode = 0
let turns: Turn[] = [], busy: AbortController | null = null, ear: Dictation | null = null, spoken = false, tick = 0
// ---- the island: closed (the notch, or nothing), mini (the small sign) or open. Its size is set here; the stylesheet moves it there
type State = 'closed' | 'mini' | 'open' | 'note'
let wet: WaterCard | null = null, wetN = 0, wetT = 0
let state: State = 'closed', L: Lay = { at: new URLSearchParams(location.search).get('at') || 'center', notch: false, nh: 0, nw: 0 }, fresh = false, byeT = 0, snap = false, notes: Note[] = [], sticky = false, noteT = 0, unseen = 0
let restT = 0, hot = false
const brain = startOrb($<HTMLCanvasElement>('#brain'), { n: 280, spin: 9, intro: true }), brain2 = startOrb($<HTMLCanvasElement>('#brain2'), { n: 150, spin: 12 })
/** The work Cortex follows, live: for the list under the empty bar and for the cards in an answer. */
let works: Live[] = [], worksK = ''
function tookWorks(l?: Live[]) {
  const k = JSON.stringify(l ?? []); if (!l || k === worksK) return; worksK = k; works = l; let on = false
  for (const t of turns) { if (!t.job || t.gone) continue; const j = l.find((x) => x.id === t.job!.id); on = true; if (j) t.job = j as unknown as Job; else t.gone = t.job.state === 'ready' ? 'Cancelled. Nothing was started.' : 'No longer followed.' }
  if (state !== 'open') return; if (on) paint(); else { keptList(); fit() }
}
const pullWorks = () => void fetch('/api/jobs', { cache: 'no-store' }).then((r) => r.json()).then((j: { jobs?: Live[] }) => tookWorks(j.jobs)).catch(() => {})
/** Under the empty Ask bar: what is going on, and what you asked last, here or in Cortex. */
function askList(el: HTMLElement) {
  const go1 = works.filter((j) => j.state !== 'done').slice(0, 3), l = lastAsked(4); el.hidden = !go1.length && !l.length; if (el.hidden) return
  el.innerHTML = (go1.length ? `<h6>Following</h6>${go1.map((j) => `<button type="button" class="kr kb" data-kj="${esc(j.id)}" data-p="${phaseOf(j)}"><i></i><span><b>${esc(j.title)}</b><small>${esc(tellJob(j).now)}</small></span></button>`).join('')}` : '') + (l.length ? `<h6>Asked lately</h6>${l.map((x, i) => `<button type="button" class="kr kb" data-kq="${i}"><b>${esc(x.q)}</b><small>${esc(ago(x.at))}</small></button>`).join('')}` : '') + `<div class="kf">${shell?.open ? '<button type="button" class="ka" data-full>Open the chat in Cortex</button>' : ''}${l.length ? '<button type="button" class="ka" data-new>New chat</button>' : ''}</div>`
}
const ago = (t: number) => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) }
/** One of those rows was pressed: its card, or the question with its answer, here in the bar. */
function showRow(d: DOMStringMap) {
  if (d.full !== undefined) return shell?.open([])
  if (d.new !== undefined) { setNow(''); box.placeholder = 'New chat. What do you want to ask?' }
  else if (d.kj) { const j = works.find((x) => x.id === d.kj); if (j) turns = [{ q: j.said || '', a: '', job: j as unknown as Job }] }
  else { const x = lastAsked(4)[Number(d.kq)]; if (x) { const ids = x.a?.kind === 'job' ? x.a.ids : [], js = works.filter((w) => ids.includes(w.id)); turns = [{ q: x.q, a: x.a?.text || (js.length ? '' : 'Open the chat in Cortex to see this answer.') }, ...js.map((j) => ({ q: '', a: '', job: j as unknown as Job }))]; if (ids.length && !js.length) turns[0]!.a += '\n\nThis work is over.' } }
  paint(); box.focus()
}
/** On the Reminder, Note and Idea tabs, before you write: what is already kept there. */
function keptList() {
  const el = $('#kl'); if (mode === 'ask') { el.hidden = true; if (!box.value.trim() && !ear && !turns.length) askList(el); return }
  const show = (mode === 'remind' || mode === 'note' || mode === 'idea') && !box.value.trim() && !ear && !turns.length; el.hidden = !show; if (!show) return
  const due = mode === 'remind' ? dueReminders().filter((r) => !isTimer(r)) : [], l = mode === 'remind' ? [...due, ...reminders().filter((r) => !isTimer(r)).sort((a, b) => a.at - b.at)].map((r) => ({ k: r.id, t: r.t, s: due.includes(r) ? 'Waiting for you' : when(r.at), d: due.includes(r) })) : kept().filter((n) => !!n.idea === (mode === 'idea')).reverse().sort((a, b) => Number(!!b.pin) - Number(!!a.pin)).map((n) => ({ k: String(n.at), t: n.t, s: n.pin ? 'Pinned' : when(n.at).split(' at ')[0]!, d: false }))
  el.hidden = !l.length; el.innerHTML = l.slice(0, 5).map((x) => `<div class="kr${x.d ? ' due' : ''}"><button type="button" class="kc" data-kd="${esc(x.k)}" title="Done" aria-label="Done: ${esc(x.t)}">✓</button><b title="${esc(x.t)}">${esc(x.t)}</b><small>${esc(x.s)}</small></div>`).join('') + (shell?.kept ? `<button type="button" class="ka" data-all>${l.length > 5 ? `All ${l.length} in Cortex` : 'Open in Cortex'}</button>` : '')
}
/** The tabs, and for a reminder what was understood while you type. */
function tabs() {
  $('#modes').innerHTML = (Object.keys(MODES) as Mode[]).map((m) => `<button type="button" role="tab" data-m="${m}" style="--mc:${MODES[m].c}" aria-selected="${m === mode}">${MODES[m].ic}${MODES[m].n}${keysNow[m] ? `<kbd>${esc(keysNow[m]!)}</kbd>` : ''}</button>`).join('')
  const pv = $('#pv'), v = box.value.trim(), r = mode === 'remind' && v ? parseRemind(v) : null; pv.style.setProperty('--mc', MODES[mode].c); pv.hidden = mode !== 'remind' || !v || !!ear
  keptList(); pv.innerHTML = r ? `<i></i><span><b>${esc(when(r.at))}</b> · ${esc(r.t)}</span>` : '<span>Add what and when, for example “at 4pm call Dev” or “tomorrow at 10 send the report”.</span>'
}
$('#kl').addEventListener('click', (e) => { const kb = (e.target as Element).closest<HTMLElement>('[data-kj],[data-kq],[data-full],[data-new]'); if (kb) return showRow(kb.dataset); const d = (e.target as Element).closest<HTMLElement>('[data-kd]')?.dataset.kd; if ((e.target as Element).closest('[data-all]')) return shell?.kept?.(); if (d) { if (mode === 'remind') doneReminder(d); else setNote(Number(d), { done: Date.now(), pin: undefined }); box.focus() } })
function setMode(m: Mode) { if (m !== mode) turns = turns.filter((t) => !t.own || t.wait); mode = m; clearTimeout(byeMode); if (!ear) box.placeholder = MODES[m].ph; box.setAttribute('aria-label', MODES[m].ph); paint() }
function fit() {
  const top = L.at === 'top', nh = top ? L.nh : 0; let w = 720, h = nh + card.offsetHeight, sh = nh
  if (state === 'note') { w = 500; h = nh + toast.offsetHeight; if (wet) w = 360 } else if (state === 'mini') { w = L.notch ? L.nw + 190 : 300; h = sh = top ? Math.max(nh, 36) : 46 } else if (state === 'closed') { w = L.notch ? L.nw : top ? 200 : 300; h = top ? Math.max(nh, 6) : 40 }
  stage.dataset.at = L.at; stage.style.setProperty('--nh', nh + 'px'); isle.style.setProperty('--w', w + 'px'); isle.style.setProperty('--h', h + 'px'); isle.style.setProperty('--sh', sh + 'px')
  // tell Cortex where the island is on the sheet, so only it takes clicks
  { const W = innerWidth, Hh = innerHeight, y = L.at === 'top' ? 0 : L.at === 'center' ? (Hh - h) / 2 : L.at === 'bottom' ? Hh - 16 - h : 10; shell?.rect(state === 'closed' ? null : { x: (W - w) / 2, y, w, h }) }
  isle.className = state + (snap ? ' now' : '') + (L.notch ? ' notch' : '') + (busy || ear ? ' busy' : '') + (fresh && state === 'mini' ? ' ping' : '') + (hot && state === 'mini' ? ' hot' : '')
  document.querySelectorAll<HTMLElement>('[data-at]').forEach((x) => { if (x !== stage) x.setAttribute('aria-pressed', String(x.dataset.at === L.at)) })
  brain.busy(busy ? 3 : ear ? 2 : 0.7); brain2.busy(busy ? 3 : 0.7); brain.on(state === 'open'); brain2.on(state === 'mini')
  // resting at the notch it stands still: a sign that redraws all day would keep the graphics processor busy for nothing. It moves while Cortex works, and when the pointer is on it
  clearTimeout(restT); if (state === 'mini' && !busy && !hot) restT = window.setTimeout(() => brain2.on(false), 1400)
  // the small sign says in one word what is going on
  mst.textContent = ear ? 'Listening…' : busy ? turns[turns.length - 1]?.step || 'Thinking…' : fresh ? 'Answer ready' : unseen ? `${unseen} new` : 'Ask Cortex'
  const dots = ear ? '<i class="dot rec"></i>' : busy ? pload('', 'xs') : fresh ? `<i class="dot ${turns[turns.length - 1]?.bad ? 'bad' : 'ok'}"></i>` : (unseen ? `<i class="cnt">${unseen}</i>` : waitDrop() ? waitDrop() : soonest() ? `<i class="cnt soon" title="${esc(soonest()!.t)}">${Math.max(1, Math.ceil((soonest()!.at - Date.now()) / 60000))}m</i>` : '') + '<button type="button" class="away" data-away title="Put it away" aria-label="Put it away">×</button>'
  if (mdot.dataset.k !== dots) { mdot.dataset.k = dots; mdot.innerHTML = dots } // not redrawn for nothing: a click needs the same button under press and release
}
/** A puff of particles out of the notch (or the middle) as it opens. */
function burst() {
  const cv = $<HTMLCanvasElement>('#fx'), g = cv.getContext('2d'); if (!g || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const d = Math.min(2, devicePixelRatio || 1); cv.width = 720 * d; cv.height = 240 * d; g.setTransform(d, 0, 0, d, 0, 0)
  const y0 = L.at === 'top' ? L.nh : 30, ps = Array.from({ length: 90 }, (_, i) => { const a = Math.PI * (0.08 + 0.84 * Math.random()), v = 2 + Math.random() * 7; return { x: 360 + (Math.random() - 0.5) * (L.notch ? L.nw : 120), y: y0, vx: Math.cos(a) * v * 1.7, vy: Math.sin(a) * v * 0.55, r: 0.7 + Math.random() * 1.7, h: 205 + (i % 9) * 8, l: 0.6 + Math.random() * 0.4 } }), t0 = performance.now()
  const step = (now: number) => { const t = (now - t0) / 900; g.clearRect(0, 0, 720, 240); if (t >= 1) return; g.globalCompositeOperation = 'lighter'; for (const p of ps) { p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy *= 0.95; const al = Math.max(0, (1 - t / p.l)) * 0.9; g.fillStyle = `hsla(${p.h},96%,72%,${al.toFixed(2)})`; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.283); g.fill() } requestAnimationFrame(step) }
  requestAnimationFrame(step)
}
/** `soft`: it happens by itself (an alert, Cortex starting), so the keyboard stays with the app you are in. */
function go(to: State, quiet = false, soft = false) {
  clearTimeout(byeT); const from = state; state = to; if (to !== 'note') dry()
  // out of nothing: start from the notch's own shape, then grow
  if (from === 'closed' && to !== 'closed') { state = 'closed'; snap = true; fit(); void isle.offsetWidth; snap = false; fit(); void isle.offsetWidth; state = to; if (to === 'open') brain.intro() }
  if (to === 'open') { if (from !== 'open' && !quiet) burst(); fresh = false; clearTimeout(noteT); paint(); fix.warm(); if (!soft) { shell?.focus(); box.focus() } }
  else if (to === 'note') { fit(); if (from === 'closed') burst() }
  else if (to === 'mini') { if (!box.value && !busy && !ear) { mode = 'ask'; box.placeholder = MODES.ask.ph } box.blur(); fit(); if (!soft) shell?.rest() }
  else { fit(); byeT = window.setTimeout(() => { if (state === 'closed') shell?.hide() }, 380) }
}
/** Where it stands, and what comes next. */
function told(j0: Job): string { const j = j0 as unknown as Live, x = tellJob(j), r = phaseOf(j) === 'done' ? j.live?.reply : ''; return `<b class="jn">${esc(x.now)}</b><small>${esc(x.next)}</small>${r ? `<div class="jr">${md(r.slice(0, 1200))}</div>` : ''}` }
const left = (j: Job) => Math.max(0, Math.ceil(((j.startsAt ?? 0) - Date.now()) / 1000))
function jobHtml(t: Turn): string {
  const j = t.job!, n = left(j), going = !t.gone && j.state === 'ready' && !!j.startsAt && n > 0
  return `<div class="job"><b>${esc(j.title)}</b>${(j.kind === 'message' || j.kind === 'pr-act') && j.make?.text ? `<p class="jmsg">${esc(j.make.text)}</p>` : ''}${j.state === 'ready' || j.state === 'running' ? `<ol>${j.steps.slice(0, 5).map((s) => `<li data-s="${esc(s.state ?? '')}">${esc(s.text)}</li>`).join('')}</ol>` : ''}<div class="cd">${t.gone ? esc(t.gone) : j.state !== 'ready' ? told(j) : going ? `Starts by itself in <b style="display:inline">${n}</b> s` : j.state === 'ready' ? (j.grave || !j.startsAt ? 'This one waits for your press.' : 'Starting…') : ''}</div>${!t.gone && j.state === 'ready' && (going || !j.startsAt) ? `<div class="acts"><button class="btn pri" data-start="${esc(j.id)}">${j.kind === 'message' || j.kind === 'pr-act' ? 'Send now' : 'Start now'}</button><button class="btn" data-cancel="${esc(j.id)}">Cancel</button></div>` : !t.gone && j.state !== 'ready' && shell?.main ? `<div class="acts"><button class="btn" data-job="${esc(j.id)}">Open in Cortex</button></div>` : ''}</div>`
}
const TY: Record<string, string> = { bug: '#ff6b78', task: '#f5c451', 'user story': '#6aa9ff', story: '#6aa9ff', improvement: '#b08cff', feature: '#b08cff', epic: '#ff9d52', issue: '#ff6b78' }
const tone = (st = '') => (/clos|done|resolv|complet|merged/i.test(st) ? 'ok' : /review|test|qa|hold|wait/i.test(st) ? 'warn' : /conflict|block|fail/i.test(st) ? 'bad' : /active|progress|open|doing|commit/i.test(st) ? 'act' : '')
const ICN = { pr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.6"/><circle cx="6" cy="18" r="2.6"/><circle cx="18" cy="18" r="2.6"/><path d="M6 8.6v6.8M18 15.4V10a4 4 0 0 0-4-4h-2.5M13 3.5 10.5 6 13 8.5"/></svg>', tk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>', copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>' }
/** A ticket or a pull request as a small card: what it is, its title, and where it stands. A click opens it in the browser. */
function cardHtml(c: Card): string {
  const pr = c.k === 'pr', col = pr ? '#5ad1e6' : TY[(c.type ?? '').toLowerCase()] ?? '#8a96b8', st = c.done || c.state || '', bits = [pr ? c.repo : c.type, c.who, pr && c.target ? '→ ' + c.target : '', !pr && c.pri ? 'P' + c.pri : ''].filter(Boolean).map((x) => esc(String(x)))
  const body = `<i class="ci" style="--c:${col}">${pr ? ICN.pr : ICN.tk}</i><span class="cb"><b>${pr ? 'PR ' : '#'}${esc(c.id)}${st ? `<em class="pill ${c.done ? 'ok' : tone(st)}">${esc(st)}</em>` : ''}</b><span>${esc(c.title || (pr ? 'Pull request' : 'Work item'))}</span>${bits.length ? `<small>${bits.join('<u></u>')}</small>` : ''}</span>`
  return c.url ? `<a class="cd" href="${esc(c.url)}" target="_blank" rel="noopener" title="Open in the browser">${body}</a>` : `<div class="cd">${body}</div>`
}
function turnHtml(t: Turn, i: number): string {
  const me = !t.q ? '' : `<div class="me"${t.typed ? ` title="You typed: ${esc(t.typed)}"` : ''}><span>${t.said ? '<i class="sd" title="You said this"></i>' : ''}${esc(t.q)}</span></div>`
  if (t.wait) return me + `<div class="a wait">${pload(t.step || 'Thinking…', 'sm')}</div>`
  const un = t.undo ? `<div class="un"><span>${t.a ? md(t.a).replace(/^<p>|<\/p>$/g, '') : ''}</span><button class="btn sm" data-un="${i}">Undo</button></div>` : ''
  if (t.rows) return me + `<div class="ai"><div class="lg">${t.rows.map((x) => `<div><i class="tk">✓</i><b>${esc(x.t)}${x.s ? `<br><small>${esc(x.s)}</small>` : ''}</b>${x.r ? `<em>${esc(x.r)}</em>` : ''}</div>`).join('')}</div>${un}</div>`
  const did = t.did?.length ? `<div class="did">${t.did.map((d) => `<span>${esc(d.charAt(0).toUpperCase() + d.slice(1))}</span>`).join('')}<button class="btn sm" data-undo title="Put the last change back">Undo</button></div>` : ''
  const cards = t.cards?.length ? `<div class="cards${t.cards.length === 1 ? ' one' : ''}">${t.cards.map(cardHtml).join('')}</div>` : ''
  return me + `<div class="ai">${t.a ? `<div class="a${t.bad ? ' bad' : ''}">${md(t.a)}</div>` : ''}${did}${cards}${t.job ? jobHtml(t) : ''}${t.a && !t.bad ? `<div class="tl"><button data-copy="${i}" title="Copy the answer">${ICN.copy}<span>Copy</span></button></div>` : ''}</div>`
}
function paint() {
  out.innerHTML = turns.map(turnHtml).join(''); tabs()
  goB.hidden = !box.value.trim() || !!busy; micB.innerHTML = ear ? IC.stop : IC.mic; micB.classList.toggle('on', !!ear); micB.title = ear ? 'Stop listening' : 'Talk' + (keysNow.voice ? '  ' + keysNow.voice : ''); goB.title = mode === 'ask' ? 'Ask' : 'Save'
  fullB.hidden = mode !== 'ask' || !turns.some((t) => !t.wait && !t.own); out.scrollTop = out.scrollHeight; fit()
  clearInterval(tick); if (turns.some((t) => t.job && !t.gone && t.job.state === 'ready' && left(t.job) > 0)) tick = window.setInterval(paint, 500)
}
async function ask(text: string, auto = true, typed?: string) {
  text = text.trim(); if (!text || busy) return; if (typed === text) typed = undefined; const t: Turn = { q: text, a: '', wait: true, typed }, ctl = busy = new AbortController(), wasSpoken = spoken, chat = tail(); spoken = false; turns.push(t); turns = turns.slice(-8); box.value = ''; paint()
  const off = onEvent('agent', (m) => { try { const e = JSON.parse(m.data) as { from?: string; step?: string }; if (e.from === 'desk' && e.step && t.wait) { t.step = e.step; paint() } } catch { /* not ours */ } })
  t.said = wasSpoken; let r: Told; try { r = (await (await postJson('/api/jobs', { do: 'plan', text, ctx: { spoken: wasSpoken, auto, chat, typed } }, { signal: ctl.signal })).json()) as Told } catch { r = { ok: false, why: ctl.signal.aborted ? 'Stopped. Nothing was started.' : 'Cortex did not answer. Is it running?' } }
  t.wait = false; if (busy === ctl) busy = null
  // a sentence the planner has no ready plan for is thought through instead, here: the bar never needs the Cortex window to answer
  if (r.none && !ctl.signal.aborted) { t.wait = true; busy = ctl; paint(); try { r = (await (await postJson('/api/jobs', { do: 'plan', text, ctx: { spoken: wasSpoken, auto, reason: true, chat, typed } }, { signal: ctl.signal })).json()) as Told } catch { r = { ok: false, why: ctl.signal.aborted ? 'Stopped. Nothing was started.' : 'Cortex did not answer. Is it running?' } } t.wait = false; if (busy === ctl) busy = null }
  // several cards were prepared (two people, one message each): each gets its own, under the answer
  if (r.jobs && r.jobs.length > 1) { try { const l = ((await (await fetch('/api/jobs', { cache: 'no-store' })).json()) as { jobs: Job[] }).jobs; for (const id of r.jobs) { const j = l.find((x) => x.id === id); if (j && id !== r.job?.id) turns.push({ q: '', a: '', job: j }) } } catch { /* they are in Cortex all the same */ } }
  off(); t.did = r.did; t.cards = r.cards; if (r.job) { t.job = r.job; t.a = r.say ?? '' } else { t.a = r.say ?? r.why ?? 'That is not something I can do from here.'; t.bad = !r.say }
  // the same talk is in Cortex: kept with what you asked there
  if (!ctl.signal.aborted) addAsked(t.q, r.job ? { kind: 'job', text: r.say ?? (r.held ? 'This one needs your OK first.' : 'Here is what I will do:'), ids: r.jobs?.length ? r.jobs : [r.job.id] } : { kind: 'text', text: t.a, src: 'Answered at the notch' }, t.typed)
  // answered while it was shrunk: the small sign lights up, and waits for you
  fresh = state === 'mini'; paint(); if (state === 'open') box.focus()
}
/** What you typed or said goes where the open tab says. */
const send = (text: string, typed?: string) => (mode === 'ask' ? ask(text, true, typed) : mode === 'log' ? logIt(text) : keepIt(text, typed))
/** A short thing was kept: show it, then go back to the notch by itself, unless you are going on. */
const leave = () => { clearTimeout(byeMode); byeMode = window.setTimeout(() => { if (state !== 'open' || box.value || busy || ear) return; if (hot) return leave(); turns = turns.filter((t) => !t.own); fresh = false; go(L.stay ? 'mini' : 'closed') }, 2600) }
function keepIt(text: string, typed?: string) {
  text = text.trim(); if (!text || busy) return; const said = spoken; spoken = false; let t: Turn
  if (mode === 'remind') { const r = parseRemind(text); if (!r) { box.value = text; return paint() } addReminder(r); if (typed === text) fixReminder(r.id, text, (f, n) => { t.q = f; t.typed = text; t.rows = [{ t: n.t, r: when(n.at) }]; paint() }); t = { q: text, a: '', said, own: true, rows: [{ t: r.t, r: when(r.at) }], undo: () => { dropReminder(r.id); return true } } }
  else { const idea = mode === 'idea'; addNote(text, idea); const at = kept().at(-1)?.at; if (!said) fixNote(at, (f) => { t.q = f; t.typed = text; paint() }); t = { q: text, a: '', said, own: true, rows: [{ t: idea ? 'Idea kept' : 'Note kept', s: 'In Notes and reminders' }], undo: () => { if (at === undefined) return false; dropNote(at); return true } } }
  turns = [...turns, t].slice(-8); box.value = ''; paint(); leave()
}
async function logIt(text: string) {
  text = text.trim(); if (!text || busy) return; const t: Turn = { q: text, a: '', own: true, wait: true, step: 'Reading what you said', said: spoken }, ctl = busy = new AbortController(); spoken = false; turns = [...turns, t].slice(-8); box.value = ''; paint()
  const r = await logDay(text, 'log', readKnown(), () => { t.step = 'Writing it to Cadence'; paint() }).catch(() => null); t.wait = false; if (busy === ctl) busy = null
  if (!r?.ok) { t.a = r?.error ?? 'That did not work. Check My Day before you try again.'; t.bad = true; if (!box.value) box.value = text } else { t.a = r.note; t.undo = r.undo; t.rows = r.rows.map((x) => ({ t: x.item.title, r: x.kind === 'closed' && x.est != null ? `${fmt(x.est)} planned → ${fmt(x.item.act ?? x.est)}` : fmt(x.item.act ?? x.item.h), s: `${{ closed: 'Closed', added: 'Logged', updated: 'Updated' }[x.kind]} · ${x.item.cat}` })) }
  fresh = state === 'mini'; paint(); if (state === 'open') box.focus()
}
async function takeBack(i: number) {
  const t = turns[i]; if (!t?.undo || busy) return; const f = t.undo; t.undo = undefined; const ctl = busy = new AbortController(); paint(); const ok = await Promise.resolve(f()).catch(() => false); if (busy === ctl) busy = null
  t.rows = undefined; t.a = ok ? 'Undone.' : 'It could not be undone. Check it in Cortex.'; t.bad = !ok; paint(); box.focus()
}
async function jobDo(id: string, what: 'start' | 'cancel') {
  const t = turns.find((x) => x.job?.id === id); if (!t) return; const r = (await (await postJson('/api/jobs', { do: what, id })).json().catch(() => ({ ok: false }))) as Told
  t.gone = what === 'cancel' ? (r.ok ? 'Cancelled. Nothing was started.' : r.why ?? 'It could not be cancelled.') : r.ok ? undefined : r.why ?? 'It could not be started.'; if (r.ok && what === 'start') { if (t.job?.state === 'ready') t.job = { ...t.job, state: 'running' }; worksK = ''; pullWorks() } paint()
}
function talk() {
  if (busy) return; if (ear) return ear.stop()
  // the words appear in the box while you talk; when you stop, the full pass corrects them and it is asked
  const mine = ear = dictate((v) => { lv.style.transform = `scaleX(${v.toFixed(2)})`; orb.style.transform = `scale(${(1 + v * 0.35).toFixed(2)})` }, (st) => { box.placeholder = st === 'listening' ? 'Listening… talk now' : 'Working out what you said…'; if (st === 'thinking') box.classList.add('settle') }, (words) => { if (ear === mine) { box.value = words; box.classList.add('hearing'); box.scrollLeft = box.scrollWidth } })
  box.value = ''; box.placeholder = 'Starting the microphone…'; paint()
  void mine.done.then((r) => { if (ear !== mine) return; ear = null; lv.style.transform = ''; orb.style.transform = ''; box.classList.remove('hearing', 'settle'); box.placeholder = MODES[mode].ph; const said = (r.text ?? '').trim(); if (r.error) { box.value = ''; turns.push({ q: 'Voice', a: r.error, bad: true }); return paint() } if (!said) { box.value = ''; return paint() } box.value = said; spoken = true; paint(); window.setTimeout(() => void send(said), 260) })
}
const hush = () => { if (ear) { const e = ear; ear = null; e.cancel(); lv.style.transform = ''; orb.style.transform = ''; box.value = ''; box.classList.remove('hearing', 'settle'); box.placeholder = MODES[mode].ph } }
minB.innerHTML = IC.min; minB.addEventListener('click', (e) => { e.stopPropagation(); go('mini') }); 
// ---- it opens under the pointer: rest on the sign and it comes out (the alerts that wait, or the ask bar), move away and it goes back in. A click or a key keeps it
let glance = false, overT = 0
/** It opens under a pointer that rests, never under one on its way: every move starts the wait again, and on the × (or the water drop) it does not open at all. */
let onX = false
const rest = () => {
  clearTimeout(overT); if (!hot || state !== 'mini' || onX) return; const p = prefsNow(); if (p.hover === 'off') return
  overT = window.setTimeout(() => { if (!hot || state !== 'mini' || onX) return; glance = true; if (notes.length && !fresh && !busy) showNotes(true); else go('open', true, true) }, { quick: 150, normal: 280, slow: 550 }[p.hoverMs ?? 'normal'] ?? 280)
}
const moved = (right: number) => { if (state !== 'mini') return; onX = right < (waitDrop() ? mdot.offsetWidth + 18 : 46); rest() }
const putAway = () => { clearTimeout(overT); glance = false; hush(); if (mode !== 'log') busy?.abort(); turns = []; fresh = false; box.value = ''; go('closed') }
const prefsNow = () => { try { return JSON.parse(localStorage.getItem('cortex.settings.v1') || '{}') as { hover?: string; hoverMs?: 'quick' | 'normal' | 'slow' } } catch { return {} } }
const stayOpen = () => { if (!glance) return; glance = false; clearTimeout(overT); shell?.focus(); if (state === 'open') box.focus() }
const pointer = (on: boolean) => {
  if (on === hot) return; hot = on; clearTimeout(overT)
  if (on && state === 'mini') { fit(); rest() }
  else if (!on && glance) overT = window.setTimeout(() => { if (hot || !glance) return; glance = false; if (!box.value && !busy && !ear && (state === 'open' || state === 'note')) go('mini', true, true) }, 420)
  else if (state === 'mini') fit()
}
isle.addEventListener('mouseenter', () => pointer(true)); isle.addEventListener('mouseleave', () => pointer(false)); isle.addEventListener('mousemove', (e) => moved(isle.getBoundingClientRect().right - e.clientX)); shell?.onOver?.((on, right) => { if (on && right !== undefined) { onX = false; moved(right); if (hot) return } pointer(on) })
$('#shut').addEventListener('click', (e) => { e.stopPropagation(); putAway() })
isle.addEventListener('pointerdown', stayOpen, true); addEventListener('keydown', stayOpen, true)
addEventListener('keydown', (e) => { if (e.key === 'Escape' && state === 'note') { e.stopImmediatePropagation(); if (wet) return wet.later(); go('mini', true, true) } }, true)
isle.addEventListener('click', (e) => { if (state === 'mini' && (e.target as Element).closest('[data-water]')) return showWater(true); if (state === 'note') return noteClick(e.target as Element); if (state !== 'mini') return; if ((e.target as Element).closest('[data-away]')) return putAway()
  // alerts wait: the sign opens them first. Otherwise it opens the ask bar
  // the Cortex icon always opens the ask bar; the rest of the sign opens what waits
  if (notes.length && !fresh && !busy && e.clientX - isle.getBoundingClientRect().left > 62) return showNotes(true); go('open', true) })
$('#modes').addEventListener('click', (e) => { const m = (e.target as Element).closest<HTMLElement>('[data-m]')?.dataset.m as Mode | undefined; if (m) { setMode(m); box.focus() } })
// corrected while you type, in every tab; a reminder waits longer, as a day misspelled would be a wrong day; what was said has its own corrections
const fix = watchFix(box, (b) => postJson('/api/fix', b).then((r) => r.json()), () => !ear, () => turns.at(-1)?.a ?? '')
$('#f').addEventListener('submit', (e) => { e.preventDefault(); if (box.readOnly || busy || ear) return; const v = box.value.trim(); if (spoken || mode === 'note' || mode === 'idea') return void send(v); void fix.take(v, (f) => { const t = [...turns].reverse().find((x) => x.q === v && !x.own); if (t) { t.q = f; t.typed = v; paint() } }, mode === 'remind' ? 6000 : undefined).then((text) => send(text, v)) }); box.addEventListener('input', () => { clearTimeout(byeMode); if (mode !== 'log') { if (mode === 'ask') keptList(); else tabs(); fit() } goB.hidden = !box.value.trim() || !!busy })
micB.addEventListener('click', talk); goB.innerHTML = IC.go; fullB.addEventListener('click', () => shell?.open(turns.filter((t) => !t.wait && !t.own).map((t) => ({ q: t.q, a: t.a || (t.job ? `Started: ${t.job.title}` : '') }))))
out.addEventListener('click', (e) => { const el = e.target as HTMLElement, cp = el.closest<HTMLElement>('[data-copy]'); if (el.closest('[data-undo]')) return void ask('undo that'); const ub = el.closest<HTMLElement>('[data-un]'); if (ub) return void takeBack(Number(ub.dataset.un)); if (cp) { void navigator.clipboard.writeText(turns[Number(cp.dataset.copy)]?.a ?? '').then(() => { cp.querySelector('span')!.textContent = 'Copied'; setTimeout(() => { const x = cp.querySelector('span'); if (x) x.textContent = 'Copy' }, 1400) }).catch(() => {}); return }
  const jb = el.closest<HTMLElement>('[data-job]'); if (jb) return shell?.main?.('cortex:job', jb.dataset.job)
  const b = el.closest<HTMLElement>('[data-start],[data-cancel]'); if (b) void jobDo(b.dataset.start ?? b.dataset.cancel!, b.dataset.start ? 'start' : 'cancel') })
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return; e.preventDefault()
  if (ear) { hush(); return paint() } if (busy) { if (mode === 'log') return go('mini'); busy.abort(); return } if (box.value) { box.value = ''; return paint() }
  // put away: the next time it comes up clean, but the talk with Cortex itself goes on for a quarter of an hour
  // with "keep Cortex at the notch" on, putting it away means back to the small sign
  turns = []; fresh = false; go(L.stay ? 'mini' : 'closed'); if (!shell) paint()
})
document.querySelectorAll<HTMLElement>('button[data-at]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); if (shell) shell.place(b.dataset.at!); else { L = { ...L, at: b.dataset.at! }; fit() } box.focus() }))
shell?.onLay((d) => { L = d; fit() })
// you clicked into another app: it shrinks to its small sign and stays there, ready. Only Esc (or the shortcut again, when it is empty) puts it away
shell?.onBlur(() => { if (state === 'open') go('mini'); else if (state === 'note' && sticky) go('mini', true, true) })
// ---- an alert from Cortex (an urgent Teams message, a review that is ready, the morning brief) comes out of the notch for a few seconds, then waits as a number on the small sign
const noteHtml = (n: Note, i: number) => `<div class="ni" data-i="${i}"><i class="tn ${esc(n.tone ?? 'info')}"></i><div class="tx"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}</div><div class="ta">${n.rem ? '<button class="btn pri sm" data-nt="done">Done</button><button class="btn sm" data-nt="later:10">10 min</button><button class="btn sm" data-nt="later:60">1 hour</button><button class="btn sm" data-nt="later:tomorrow">Tomorrow</button>' : `${alertAct(n) ? `<button class="btn pri sm" data-nt="ask">${esc(alertAct(n)!.label)}</button>` : ''}<button class="btn sm" data-nt="open">${n.type.startsWith('teams.') ? 'Open chat' : n.url ? 'Open' : 'Ask about it'}</button><button class="btn sm" data-nt="x">Dismiss</button>`}</div></div>`
/** Show alerts in the island. `all`: every one that still waits, and it stays until you close it (you clicked the sign). Otherwise only the newest, which goes back in by itself. */
function showNotes(all: boolean) {
  dry(); toast.classList.remove('wet'); clearTimeout(noteT); if (!notes.length) return go('mini', true, true); sticky = all
  toast.innerHTML = (all ? notes.map(noteHtml).reverse().join('') : noteHtml(notes[notes.length - 1]!, notes.length - 1)) + (all ? `<div class="nf"><span>${notes.length} waiting</span><button class="btn sm" data-nt="ask-bar">Ask Cortex</button>${notes.length > 1 ? '<button class="btn sm" data-nt="clear">Dismiss all</button>' : ''}<button class="btn sm" data-nt="close">Close</button></div>` : '')
  shell?.peek(); if (state === 'note') fit(); else go('note', false, true)
  // it goes back in after a while, but never while the pointer is on it
  if (!all) { const tick = () => { noteT = window.setTimeout(() => { if (state !== 'note' || sticky) return; if (hot) tick(); else go('mini', true, true) }, notes.at(-1)?.rem ? 30000 : 12000) }; tick() }
}
/** The drink reminder comes out of the notch here, over whatever app you are in. `asked`: you opened it yourself; otherwise it never interrupts what stands open. */
const dry = () => { if (!wet) return; wet = null; clearTimeout(wetT); const c = toast.firstElementChild; setTimeout(() => { if (!wet && toast.firstElementChild === c) toast.replaceChildren(); if (!wet) toast.classList.remove('wet') }, 200) }
function showWater(asked = false) {
  if (wet) { if (asked) wet.later(); return } if (!asked && (state === 'open' || state === 'note')) return; if (asked && (busy || ear)) return
  clearTimeout(noteT); sticky = false; if (state === 'open') go('mini', true, true)
  const home = () => go(L.stay ? 'mini' : 'closed', true, true); toast.classList.add('wet'); const me = wet = waterCard(toast, () => { if (wet === me) home() }); wetN = water().n
  if (state === 'note') fit(); else go('note', false, true)
  // not answered: it goes back in by itself and the small drop stays, but never while the pointer is on it
  const tick = () => { wetT = window.setTimeout(() => { if (wet !== me) return; if (hot) tick(); else me.later() }, 30000) }; tick()
}
onWater(() => { if (wet && !wet.busy() && (water().n !== wetN || later())) go(L.stay ? 'mini' : 'closed', true, true); else if (state === 'mini') fit() })
shell?.onWater?.((d) => { L = d; showWater(d.asked) })
function alertIn(n: Note) { if (!n?.title) return; notes.push(n); if (notes.length > 20) notes.shift(); unseen = notes.length; if (state === 'open') return fit(); if (state === 'note' && sticky) return showNotes(true); showNotes(false) }
function noteClick(el: Element) {
  if (wet) return // the water card has buttons of its own
  const k = el.closest<HTMLElement>('[data-nt]')?.dataset.nt, row = el.closest<HTMLElement>('[data-i]'), i = row ? Number(row.dataset.i) : -1, n = notes[i]; clearTimeout(noteT)
  const drop = () => { if (i >= 0) notes.splice(i, 1); unseen = notes.length }
  if (k === 'close') return go('mini', true, true); if (k === 'clear') { notes = []; unseen = 0; return go('mini', true, true) } if (k === 'ask-bar') { setMode('ask'); return go('open', true) }
  // a click on the alert itself, outside its buttons, opens all that wait
  if (!n) return; if (!k) { if (!sticky) showNotes(true); return }
  if (n.rem && (k === 'done' || k.startsWith('later:'))) { const r = dueReminders().find((x) => x.id === n.rem), more = sticky; drop(); if (r) { if (k !== 'done') setReminder(r.id, { at: laterAt(k.slice(6)) }); else if (isTimer(r)) dropReminder(r.id); else doneReminder(r.id) } return more && notes.length ? showNotes(true) : go('mini', true, true) }
  if (k === 'x') { drop(); return sticky && notes.length ? showNotes(true) : go('mini', true, true) }
  // always the Ask tab: the window may still stand on Log or Note from last time
  const act = alertAct(n), rest = () => (sticky && notes.length ? showNotes(true) : go('mini', true, true))
  if (k === 'ask' && act) { drop(); if (act.do === 'reply') { shell?.main?.('cortex:treply', { chat: n.chat, title: n.title, body: n.body ?? '', ask: act.text }); return rest() } setMode('ask'); go('open', true); return void ask(act.text, !act.wait) }
  if (k === 'open' && n.type.startsWith('teams.')) { drop(); void postJson('/api/teams', { do: 'open', id: n.chat ?? '' }).then((r) => r.json() as Promise<{ ok: boolean }>).catch(() => ({ ok: false })).then((r) => { if (!r.ok) window.open('https://teams.cloud.microsoft/', '_blank', 'noopener') }); return rest() }
  if (n.url && k === 'open') { window.open(n.url, '_blank', 'noopener'); drop(); return sticky && notes.length ? showNotes(true) : go('mini', true, true) }
  drop(); setMode('ask'); go('open', true); box.value = `About "${n.title.slice(0, 80)}": `; paint()
}
// a reminder rings here too, over whatever app you are in. Answered in the Cortex window, it goes from here as well
initReminders((r) => { notes = notes.filter((n) => n.rem !== r.id); alertIn({ rem: r.id, type: 'reminder', tone: 'warn', title: r.t, body: Date.now() - r.at > 90000 ? `Reminder · was due ${when(r.at).toLowerCase()}` : 'Reminder' }) })
onMemory(() => { const ids = new Set(dueReminders().map((r) => r.id)), n = notes.length; notes = notes.filter((x) => !x.rem || ids.has(x.rem)); unseen = notes.length; if (state === 'open') { if (mode !== 'log') { if (mode === 'ask') keptList(); else tabs(); fit() } } else if (notes.length !== n && state === 'note' && !wet) { if (notes.length && sticky) showNotes(true); else go('mini', true, true) } else fit() })
window.setInterval(() => { if (state === 'mini') fit() }, 20000)
onEvent('notify', (m) => { try { for (const ev of (JSON.parse(m.data) as { events?: Note[] }).events ?? []) alertIn(ev) } catch { /* not ours */ } })
onEvent('jobs', (e) => { try { tookWorks((JSON.parse(e.data) as { jobs: Live[] }).jobs) } catch { /* the next one */ } })
addEventListener('storage', (e) => { if ((e.key === CHATS || e.key === NOW) && state === 'open' && !turns.length) { keptList(); fit() } })
shell?.onShow((d) => {
  pullWorks()
  L = d; keysNow = d.keys ?? keysNow; tabs(); if (d.mini) { if (state === 'closed') go('mini', true, true); else fit(); return }
  const m = d.mode ?? 'ask', other = m !== mode
  if (d.again && state === 'open' && !d.voice && !other) return go(busy || ear || turns.length || L.stay ? 'mini' : 'closed')
  if (other && (!d.voice || state !== 'open')) setMode(m); go('open'); box.select(); if (d.voice && !ear && !busy) talk()
})
// in a plain browser tab (no Cortex around it) it simply opens, so the page can be looked at
Object.assign(window, { cortexAlert: alertIn, cortexWater: showWater }); setMode('ask'); pullWorks(); if (!shell) go('open'); else fit()

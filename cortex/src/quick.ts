// The ask-from-anywhere bar (quick.html, shown by desktop/quick.cjs on a system-wide shortcut): type or say a request, see Cortex think, read the answer, without leaving the app you are in.
// It sends the sentence to the same planner as Ask. An answer is shown here; work that Cortex starts (a terminal, a review, a message) is shown as a short card with its countdown.
import { postJson } from './core/http'
import { onEvent } from './core/events'
import { pload } from './ui/pload'
import { dictate, type Dictation } from './voice/voice'
import { followTheme } from './core/theme'
import { startOrb } from './phone-orb'

interface Step { text: string }
interface Job { id: string; title: string; state: string; steps: Step[]; startsAt?: number; grave?: boolean }
/** A ticket or a pull request the answer is about. */
interface Card { k: 'ticket' | 'pr'; id: string; title: string; type?: string; state?: string; who?: string; pri?: string; repo?: string; target?: string; url?: string; done?: string }
interface Told { ok: boolean; none?: boolean; say?: string; why?: string; held?: boolean; job?: Job; did?: string[]; cards?: Card[] }
interface Turn { q: string; a: string; bad?: boolean; job?: Job; gone?: string; wait?: boolean; step?: string; did?: string[]; cards?: Card[]; said?: boolean }
interface Note { type: string; tone?: string; title: string; body?: string; ask?: string; url?: string }
interface Lay { at: string; notch: boolean; nh: number; nw: number; stay?: boolean }
interface Shell { peek(): void; hide(): void; rest(): void; focus(): void; rect(r: { x: number; y: number; w: number; h: number } | null): void; place(where: string): void; open(turns: { q: string; a: string }[]): void; onShow(f: (d: Lay & { voice: boolean; again: boolean; mini: boolean }) => void): void; onLay(f: (d: Lay) => void): void; onBlur(f: () => void): void; onOver?(f: (on: boolean) => void): void }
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
let turns: Turn[] = [], busy: AbortController | null = null, ear: Dictation | null = null, spoken = false, tick = 0
// ---- the island: closed (the notch, or nothing), mini (the small sign) or open. Its size is set here; the stylesheet moves it there
type State = 'closed' | 'mini' | 'open' | 'note'
let state: State = 'closed', L: Lay = { at: new URLSearchParams(location.search).get('at') || 'center', notch: false, nh: 0, nw: 0 }, fresh = false, byeT = 0, snap = false, notes: Note[] = [], sticky = false, noteT = 0, unseen = 0
let restT = 0, hot = false
const brain = startOrb($<HTMLCanvasElement>('#brain'), { n: 280, spin: 9, intro: true }), brain2 = startOrb($<HTMLCanvasElement>('#brain2'), { n: 150, spin: 12 })
function fit() {
  const top = L.at === 'top', nh = top ? L.nh : 0; let w = 720, h = nh + card.offsetHeight, sh = nh
  if (state === 'note') { w = 500; h = nh + toast.offsetHeight } else if (state === 'mini') { w = L.notch ? L.nw + 190 : 300; h = sh = top ? Math.max(nh, 36) : 46 } else if (state === 'closed') { w = L.notch ? L.nw : top ? 200 : 300; h = top ? Math.max(nh, 6) : 40 }
  stage.dataset.at = L.at; stage.style.setProperty('--nh', nh + 'px'); isle.style.setProperty('--w', w + 'px'); isle.style.setProperty('--h', h + 'px'); isle.style.setProperty('--sh', sh + 'px')
  // tell Cortex where the island is on the sheet, so only it takes clicks
  { const W = innerWidth, Hh = innerHeight, y = L.at === 'top' ? 0 : L.at === 'center' ? (Hh - h) / 2 : L.at === 'bottom' ? Hh - 16 - h : 10; shell?.rect(state === 'closed' ? null : { x: (W - w) / 2, y, w, h }) }
  isle.className = state + (snap ? ' now' : '') + (L.notch ? ' notch' : '') + (busy || ear ? ' busy' : '') + (fresh && state === 'mini' ? ' ping' : '')
  document.querySelectorAll<HTMLElement>('[data-at]').forEach((x) => { if (x !== stage) x.setAttribute('aria-pressed', String(x.dataset.at === L.at)) })
  brain.busy(busy ? 3 : ear ? 2 : 0.7); brain2.busy(busy ? 3 : 0.7); brain.on(state === 'open'); brain2.on(state === 'mini')
  // resting at the notch it stands still: a sign that redraws all day would keep the graphics processor busy for nothing. It moves while Cortex works, and when the pointer is on it
  clearTimeout(restT); if (state === 'mini' && !busy && !hot) restT = window.setTimeout(() => brain2.on(false), 1400)
  // the small sign says in one word what is going on
  mst.textContent = ear ? 'Listening…' : busy ? turns[turns.length - 1]?.step || 'Thinking…' : fresh ? 'Answer ready' : unseen ? `${unseen} new` : 'Ask Cortex'
  mdot.innerHTML = ear ? '<i class="dot rec"></i>' : busy ? pload('', 'xs') : fresh ? `<i class="dot ${turns[turns.length - 1]?.bad ? 'bad' : 'ok'}"></i>` : (unseen ? `<i class="cnt">${unseen}</i>` : '') + '<button type="button" class="away" data-away title="Put it away" aria-label="Put it away">×</button>'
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
  clearTimeout(byeT); const from = state; state = to
  // out of nothing: start from the notch's own shape, then grow
  if (from === 'closed' && to !== 'closed') { state = 'closed'; snap = true; fit(); void isle.offsetWidth; snap = false; fit(); void isle.offsetWidth; state = to; if (to === 'open') brain.intro() }
  if (to === 'open') { if (from !== 'open' && !quiet) burst(); fresh = false; clearTimeout(noteT); paint(); if (!soft) { shell?.focus(); box.focus() } }
  else if (to === 'note') { fit(); if (from === 'closed') burst() }
  else if (to === 'mini') { box.blur(); fit(); if (!soft) shell?.rest() }
  else { fit(); byeT = window.setTimeout(() => { if (state === 'closed') shell?.hide() }, 380) }
}
const left = (j: Job) => Math.max(0, Math.ceil(((j.startsAt ?? 0) - Date.now()) / 1000))
function jobHtml(t: Turn): string {
  const j = t.job!, n = left(j), going = !t.gone && j.state === 'ready' && !!j.startsAt && n > 0
  return `<div class="job"><b>${esc(j.title)}</b><ol>${j.steps.slice(0, 5).map((s) => `<li>${esc(s.text)}</li>`).join('')}</ol><div class="cd">${t.gone ? esc(t.gone) : going ? `Starts by itself in <b style="display:inline">${n}</b> s` : j.state === 'ready' ? (j.grave || !j.startsAt ? 'This one waits for your press.' : 'Started. Follow it in Cortex.') : 'Started. Follow it in Cortex.'}</div>${!t.gone && j.state === 'ready' && (going || !j.startsAt) ? `<div class="acts"><button class="btn pri" data-start="${esc(j.id)}">Start now</button><button class="btn" data-cancel="${esc(j.id)}">Cancel</button></div>` : ''}</div>`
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
  const me = `<div class="me"><span>${t.said ? '<i class="sd" title="You said this"></i>' : ''}${esc(t.q)}</span></div>`
  if (t.wait) return me + `<div class="a wait">${pload(t.step || 'Thinking…', 'sm')}</div>`
  const did = t.did?.length ? `<div class="did">${t.did.map((d) => `<span>${esc(d.charAt(0).toUpperCase() + d.slice(1))}</span>`).join('')}<button class="btn sm" data-undo title="Put the last change back">Undo</button></div>` : ''
  const cards = t.cards?.length ? `<div class="cards${t.cards.length === 1 ? ' one' : ''}">${t.cards.map(cardHtml).join('')}</div>` : ''
  return me + `<div class="ai">${t.a ? `<div class="a${t.bad ? ' bad' : ''}">${md(t.a)}</div>` : ''}${did}${cards}${t.job ? jobHtml(t) : ''}${t.a && !t.bad ? `<div class="tl"><button data-copy="${i}" title="Copy the answer">${ICN.copy}<span>Copy</span></button></div>` : ''}</div>`
}
function paint() {
  out.innerHTML = turns.map(turnHtml).join('')
  goB.hidden = !box.value.trim() || !!busy; micB.innerHTML = ear ? IC.stop : IC.mic; micB.classList.toggle('on', !!ear); micB.title = ear ? 'Stop listening' : 'Talk'
  fullB.hidden = !turns.some((t) => !t.wait); out.scrollTop = out.scrollHeight; fit()
  clearInterval(tick); if (turns.some((t) => t.job && !t.gone && t.job.state === 'ready' && left(t.job) > 0)) tick = window.setInterval(paint, 500)
}
async function ask(text: string) {
  text = text.trim(); if (!text || busy) return; const t: Turn = { q: text, a: '', wait: true }, ctl = busy = new AbortController(), wasSpoken = spoken; spoken = false; turns.push(t); turns = turns.slice(-8); box.value = ''; paint()
  const off = onEvent('agent', (m) => { try { const e = JSON.parse(m.data) as { from?: string; step?: string }; if (e.from === 'desk' && e.step && t.wait) { t.step = e.step; paint() } } catch { /* not ours */ } })
  t.said = wasSpoken; let r: Told; try { r = (await (await postJson('/api/jobs', { do: 'plan', text, ctx: { spoken: wasSpoken, auto: true } }, { signal: ctl.signal })).json()) as Told } catch { r = { ok: false, why: ctl.signal.aborted ? 'Stopped. Nothing was started.' : 'Cortex did not answer. Is it running?' } }
  t.wait = false; if (busy === ctl) busy = null
  // a sentence the planner has no ready plan for is thought through instead, here: the bar never needs the Cortex window to answer
  if (r.none && !ctl.signal.aborted) { t.wait = true; busy = ctl; paint(); try { r = (await (await postJson('/api/jobs', { do: 'plan', text, ctx: { spoken: wasSpoken, auto: true, reason: true } }, { signal: ctl.signal })).json()) as Told } catch { r = { ok: false, why: ctl.signal.aborted ? 'Stopped. Nothing was started.' : 'Cortex did not answer. Is it running?' } } t.wait = false; if (busy === ctl) busy = null }
  off(); t.did = r.did; t.cards = r.cards; if (r.job) { t.job = r.job; t.a = r.say ?? '' } else { t.a = r.say ?? r.why ?? 'That is not something I can do from here.'; t.bad = !r.say }
  // answered while it was shrunk: the small sign lights up, and waits for you
  fresh = state === 'mini'; paint(); if (state === 'open') box.focus()
}
async function jobDo(id: string, what: 'start' | 'cancel') {
  const t = turns.find((x) => x.job?.id === id); if (!t) return; const r = (await (await postJson('/api/jobs', { do: what, id })).json().catch(() => ({ ok: false }))) as Told
  t.gone = what === 'cancel' ? (r.ok ? 'Cancelled. Nothing was started.' : r.why ?? 'It could not be cancelled.') : r.ok ? 'Started. Follow it in Cortex.' : r.why ?? 'It could not be started.'; paint()
}
function talk() {
  if (busy) return; if (ear) return ear.stop()
  // the words appear in the box while you talk; when you stop, the full pass corrects them and it is asked
  const mine = ear = dictate((v) => { lv.style.transform = `scaleX(${v.toFixed(2)})`; orb.style.transform = `scale(${(1 + v * 0.35).toFixed(2)})` }, (st) => { box.placeholder = st === 'listening' ? 'Listening… talk now' : 'Working out what you said…'; if (st === 'thinking') box.classList.add('settle') }, (words) => { if (ear === mine) { box.value = words; box.classList.add('hearing'); box.scrollLeft = box.scrollWidth } })
  box.value = ''; box.placeholder = 'Starting the microphone…'; paint()
  void mine.done.then((r) => { if (ear !== mine) return; ear = null; lv.style.transform = ''; orb.style.transform = ''; box.classList.remove('hearing', 'settle'); box.placeholder = 'Ask Cortex anything'; const said = (r.text ?? '').trim(); if (r.error) { box.value = ''; turns.push({ q: 'Voice', a: r.error, bad: true }); return paint() } if (!said) { box.value = ''; return paint() } box.value = said; spoken = true; paint(); window.setTimeout(() => void ask(said), 260) })
}
const hush = () => { if (ear) { const e = ear; ear = null; e.cancel(); lv.style.transform = ''; orb.style.transform = ''; box.value = ''; box.classList.remove('hearing', 'settle'); box.placeholder = 'Ask Cortex anything' } }
minB.innerHTML = IC.min; minB.addEventListener('click', (e) => { e.stopPropagation(); go('mini') }); 
// ---- it opens under the pointer: rest on the sign and it comes out (the alerts that wait, or the ask bar), move away and it goes back in. A click or a key keeps it
let glance = false, overT = 0
const prefsNow = () => { try { return JSON.parse(localStorage.getItem('cortex.settings.v1') || '{}') as { hover?: string; hoverMs?: 'quick' | 'normal' | 'slow' } } catch { return {} } }
const stayOpen = () => { if (!glance) return; glance = false; clearTimeout(overT); shell?.focus(); if (state === 'open') box.focus() }
const pointer = (on: boolean) => {
  if (on === hot) return; hot = on; clearTimeout(overT)
  if (on && state === 'mini') { fit(); const p = prefsNow(); if (p.hover === 'off') return; overT = window.setTimeout(() => { if (!hot || state !== 'mini') return; glance = true; if (notes.length && !fresh && !busy) showNotes(true); else go('open', true, true) }, { quick: 150, normal: 280, slow: 550 }[p.hoverMs ?? 'normal'] ?? 280) }
  else if (!on && glance) overT = window.setTimeout(() => { if (hot || !glance) return; glance = false; if (!box.value && !busy && !ear && (state === 'open' || state === 'note')) go('mini', true, true) }, 420)
  else if (state === 'mini') fit()
}
isle.addEventListener('mouseenter', () => pointer(true)); isle.addEventListener('mouseleave', () => pointer(false)); shell?.onOver?.(pointer)
isle.addEventListener('pointerdown', stayOpen, true); addEventListener('keydown', stayOpen, true)
addEventListener('keydown', (e) => { if (e.key === 'Escape' && state === 'note') { e.stopImmediatePropagation(); go('mini', true, true) } }, true)
isle.addEventListener('click', (e) => { if (state === 'note') return noteClick(e.target as Element); if (state !== 'mini') return; if ((e.target as Element).closest('[data-away]')) { turns = []; fresh = false; return go('closed') }
  // alerts wait: the sign opens them first. Otherwise it opens the ask bar
  // the Cortex icon always opens the ask bar; the rest of the sign opens what waits
  if (notes.length && !fresh && !busy && e.clientX - isle.getBoundingClientRect().left > 62) return showNotes(true); go('open', true) })
{ const q = new URLSearchParams(location.search), v = q.get('voice'); if (v) $('#kv').innerHTML = `<kbd>${esc(v)}</kbd>talk` }
$('#f').addEventListener('submit', (e) => { e.preventDefault(); void ask(box.value) }); box.addEventListener('input', () => { goB.hidden = !box.value.trim() || !!busy })
micB.addEventListener('click', talk); goB.innerHTML = IC.go; fullB.addEventListener('click', () => shell?.open(turns.filter((t) => !t.wait).map((t) => ({ q: t.q, a: t.a || (t.job ? `Started: ${t.job.title}` : '') }))))
out.addEventListener('click', (e) => { const el = e.target as HTMLElement, cp = el.closest<HTMLElement>('[data-copy]'); if (el.closest('[data-undo]')) return void ask('undo that'); if (cp) { void navigator.clipboard.writeText(turns[Number(cp.dataset.copy)]?.a ?? '').then(() => { cp.querySelector('span')!.textContent = 'Copied'; setTimeout(() => { const x = cp.querySelector('span'); if (x) x.textContent = 'Copy' }, 1400) }).catch(() => {}); return }
  const b = el.closest<HTMLElement>('[data-start],[data-cancel]'); if (b) void jobDo(b.dataset.start ?? b.dataset.cancel!, b.dataset.start ? 'start' : 'cancel') })
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return; e.preventDefault()
  if (ear) { hush(); return paint() } if (busy) { busy.abort(); return } if (box.value) { box.value = ''; return paint() }
  // put away: the next time it comes up clean, but the talk with Cortex itself goes on for a quarter of an hour
  // with "keep Cortex at the notch" on, putting it away means back to the small sign
  turns = []; fresh = false; go(L.stay ? 'mini' : 'closed'); if (!shell) paint()
})
document.querySelectorAll<HTMLElement>('button[data-at]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); if (shell) shell.place(b.dataset.at!); else { L = { ...L, at: b.dataset.at! }; fit() } box.focus() }))
shell?.onLay((d) => { L = d; fit() })
// you clicked into another app: it shrinks to its small sign and stays there, ready. Only Esc (or the shortcut again, when it is empty) puts it away
shell?.onBlur(() => { if (state === 'open') go('mini'); else if (state === 'note' && sticky) go('mini', true, true) })
// ---- an alert from Cortex (an urgent Teams message, a review that is ready, the morning brief) comes out of the notch for a few seconds, then waits as a number on the small sign
const noteHtml = (n: Note, i: number) => `<div class="ni" data-i="${i}"><i class="tn ${esc(n.tone ?? 'info')}"></i><div class="tx"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}</div><div class="ta">${n.ask ? '<button class="btn pri sm" data-nt="ask">Let Cortex handle it</button>' : ''}<button class="btn sm" data-nt="open">${n.url ? 'Open' : 'Ask about it'}</button><button class="btn sm" data-nt="x">Dismiss</button></div></div>`
/** Show alerts in the island. `all`: every one that still waits, and it stays until you close it (you clicked the sign). Otherwise only the newest, which goes back in by itself. */
function showNotes(all: boolean) {
  clearTimeout(noteT); if (!notes.length) return go('mini', true, true); sticky = all
  toast.innerHTML = (all ? notes.map(noteHtml).reverse().join('') : noteHtml(notes[notes.length - 1]!, notes.length - 1)) + (all ? `<div class="nf"><span>${notes.length} waiting</span><button class="btn sm" data-nt="ask-bar">Ask Cortex</button>${notes.length > 1 ? '<button class="btn sm" data-nt="clear">Dismiss all</button>' : ''}<button class="btn sm" data-nt="close">Close</button></div>` : '')
  shell?.peek(); if (state === 'note') fit(); else go('note', false, true)
  // it goes back in after a while, but never while the pointer is on it
  if (!all) { const tick = () => { noteT = window.setTimeout(() => { if (state !== 'note' || sticky) return; if (hot) tick(); else go('mini', true, true) }, 12000) }; tick() }
}
function alertIn(n: Note) { if (!n?.title) return; notes.push(n); if (notes.length > 20) notes.shift(); unseen = notes.length; if (state === 'open') return fit(); if (state === 'note' && sticky) return showNotes(true); showNotes(false) }
function noteClick(el: Element) {
  const k = el.closest<HTMLElement>('[data-nt]')?.dataset.nt, row = el.closest<HTMLElement>('[data-i]'), i = row ? Number(row.dataset.i) : -1, n = notes[i]; clearTimeout(noteT)
  const drop = () => { if (i >= 0) notes.splice(i, 1); unseen = notes.length }
  if (k === 'close') return go('mini', true, true); if (k === 'clear') { notes = []; unseen = 0; return go('mini', true, true) } if (k === 'ask-bar') return go('open', true)
  // a click on the alert itself, outside its buttons, opens all that wait
  if (!n) return; if (!k) { if (!sticky) showNotes(true); return }
  if (k === 'x') { drop(); return sticky && notes.length ? showNotes(true) : go('mini', true, true) }
  if (k === 'ask' && n.ask) { drop(); go('open', true); return void ask(n.ask) }
  if (n.url && k === 'open') { window.open(n.url, '_blank', 'noopener'); drop(); return sticky && notes.length ? showNotes(true) : go('mini', true, true) }
  drop(); go('open', true); box.value = `About "${n.title.slice(0, 80)}": `; paint()
}
onEvent('notify', (m) => { try { for (const ev of (JSON.parse(m.data) as { events?: Note[] }).events ?? []) alertIn(ev) } catch { /* not ours */ } })
shell?.onShow((d) => {
  L = d; if (d.mini) { if (state === 'closed') go('mini', true, true); else fit(); return }
  if (d.again && state === 'open' && !d.voice) return go(busy || ear || turns.length || L.stay ? 'mini' : 'closed')
  go('open'); box.select(); if (d.voice && !ear && !busy) talk()
})
// in a plain browser tab (no Cortex around it) it simply opens, so the page can be looked at
Object.assign(window, { cortexAlert: alertIn }); if (!shell) go('open'); else fit()

import { askAI, copy } from '../../core/actions'
import { jobDo, makeJob, runJob, waitJob } from '../../core/jobs'
import { addNote, addReminder, dropNote, dropReminder, laterAt, notes } from '../../core/memory'
import { bare, cover, greet, linkIn, quoted, tidy } from '../../core/pick'
import { shownToo } from '../../core/places'
import { chats, openChat, teams } from '../../core/teams'
import { esc, h } from '../dom'
import { li } from '../lucide'
import { md } from './md'
import { openLink } from './term'

/** Select text in a terminal and a small bar comes up beside it: send it to a person, give it to an agent, open it in a new terminal, have it explained, or keep it. */
export interface Src { id: string; name: string; agent: boolean; cwd: string }
export interface Hooks {
  src(id: string): Src | null
  /** What is selected in the terminal of this pane. */
  text(id: string): string
  agents(): Src[]
  /** Puts text in the input box of a session, without sending it. */
  put(id: string, text: string): void
  folders(): Promise<{ path: string; name: string }[]>
  start(d: { folder: string; prompt: string; name: string }): Promise<string>
  back(): void
}
type What = 'send' | 'new' | 'explain' | 'ticket' | 'to'
interface To { id: string; name: string; direct: boolean; st?: 'run' | 'sent' | 'bad'; why?: string }
const WRITE = 'Write a Teams message from me, a lead, that tells a colleague about the SELECTED TEXT. Do not repeat the raw output: explain it the way one person tells another, in one to four short, simple, friendly sentences. First what happened or what this is, then the facts that matter, with every number, link, name, file and error you use kept exactly. Example: "the login test is failing. It should return 200 but returns 401, at src/auth.ts:12." Leave out anything covered with dots. Add no guess about the cause, no request and no promise that is not in the text. Plain text, no headings, no greeting and no sign-off.'
const CHANGE = 'Change the MESSAGE NOW as asked. Keep its facts, and take any other fact only from the SELECTED TEXT. Leave out anything covered with dots. No greeting. The change: '
const REV: [string, string][] = [['Shorter', 'Make it clearly shorter.'], ['Simpler', 'Use simpler words, so somebody outside this work understands it.'], ['More detail', 'Add the details from the selected text that help the reader act on it.'], ['Ask to check', 'Turn it into a polite request to check this and tell me what they think.']]
const DO: [string, string][] = [['Check if it is right', 'Check whether this is right. Look at the real code and tell me what you find. Do not change anything yet.'], ['Find the cause and fix it', 'Find the real cause of this in the code, then fix it and test the fix.'], ['Work on it', 'Work on this.']]
const LAST = 'cortex.pick.to', recent = (): string[] => { try { return JSON.parse(localStorage.getItem(LAST) ?? '[]') as string[] } catch { return [] } }
const usedNow = (ids: string[]) => { try { localStorage.setItem(LAST, JSON.stringify([...new Set([...ids, ...recent()])].slice(0, 8))) } catch { /* private mode */ } }
/** A small line at the bottom that follows something while you go on working. It lives on the page, so it stays when you change the screen. */
function pill(): { say(m: string, st: 'run' | 'ok' | 'bad', act?: [string, () => void], ms?: number): void } {
  let host = document.querySelector<HTMLElement>('.pkps'); if (!host) { host = h('div', 'pkps'); document.body.append(host) }
  const e = h('div', 'pkpl'); e.setAttribute('role', 'status'); host.append(e); let t = 0; const off = () => { clearTimeout(t); e.classList.add('bye'); window.setTimeout(() => e.remove(), 200) }
  return { say(m, st, act, ms = 0) { clearTimeout(t); e.className = 'pkpl ' + st; e.innerHTML = `${st === 'run' ? '<i></i>' : li(st === 'ok' ? 'check-circle' : 'alert', 15)}<span>${esc(m)}</span>${act ? `<button data-a>${esc(act[0])}</button>` : ''}${st === 'bad' ? `<button data-c aria-label="Close">${li('x', 13)}</button>` : ''}`; e.querySelector('[data-a]')?.addEventListener('click', () => { off(); act![1]() }); e.querySelector('[data-c]')?.addEventListener('click', off); if (ms) t = window.setTimeout(off, ms) } }
}
const first = (n: string) => n.split(' ')[0] ?? n, inits = (n: string) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()

export function picking(el: HTMLElement, o: Hooks): { key(e: KeyboardEvent): boolean; stop(): void; /** Opens the bar for text that was selected somewhere else. */ open(src: Src, raw: string, x: number, y: number): void; /** You went on in another app: the bar goes, a card stays. */ left(): void } {
  let bar: HTMLElement | null = null, card: HTMLElement | null = null, from: Src | null = null, raw = '', text = '', hid = 0, at = '', ctl: AbortController | null = null, timer = 0, gone = false
  // a message begun when the pointer rests on Send, and the last one you closed without sending
  let pre: { text: string; ctl: AbortController; r: ReturnType<typeof askAI> } | null = null, kept: { text: string; body: string; to: To[] } | null = null, hover = 0
  const noPre = () => { clearTimeout(hover); pre?.ctl.abort(); pre = null }
  // in the conversation view the browser drops the selection when you type in the card: it is painted for as long as the bar or the card is open
  const HL = (CSS as unknown as { highlights?: { set(k: string, v: unknown): void; delete(k: string): void } }).highlights, paint = (r: Range | null) => { const H = (window as unknown as { Highlight?: new (r: Range) => unknown }).Highlight; if (!HL || !H) return; if (r) HL.set('pk', new H(r)); else HL.delete('pk') }, maybe = () => window.setTimeout(() => { if (!bar && !card) paint(null) }, 0)
  const offBar = () => { maybe(); clearTimeout(timer); clearTimeout(hover); bar?.remove(); bar = null }
  const offCard = () => { if (!card) return; maybe(); const c = card; c.querySelector('.pkm')?.dispatchEvent(new Event('pkbye')); ctl?.abort(); ctl = null; card = null; c.classList.add('bye'); window.setTimeout(() => c.remove(), 150) }
  const place = (x: HTMLElement, cx: number, cy: number) => { document.body.append(x); const w = x.offsetWidth, ht = x.offsetHeight; x.style.left = Math.max(10, Math.min(innerWidth - w - 10, cx - w / 2)) + 'px'; x.style.top = (cy + 16 + ht < innerHeight - 10 ? cy + 16 : Math.max(10, cy - ht - 16)) + 'px' }

  // ---------- the bar ----------
  const showBar = (x: number, y: number) => {
    // small: pictures only, with the name above each while the pointer is on it
    offBar(); const b = (a: string, ic: string, t: string) => `<button data-k="${a}">${li(ic, 14)}<span>${t}</span></button>`, i = (a: string, ic: string, t: string) => `<button data-k="${a}" aria-label="${t}" data-tip="${t}">${li(ic, 15)}</button>`, url = linkIn(raw)
    bar = h('div', 'pkb', `<div>${i('copy', 'copy', 'Copy')}${i('send', 'send', 'Send to someone')}${from!.agent ? i('chat', 'plus', 'Add to chat') : ''}${i('new', 'term', 'New terminal')}${i('explain', 'sparkles', 'Explain')}<button data-k="more" aria-label="More" data-tip="More" aria-expanded="false">${li('caret', 14)}</button></div>
      <nav hidden>${url ? b('link', 'external', 'Open the link') : ''}${o.agents().some((s) => s.id !== from!.id) ? b('to', 'layers', 'Give it to another terminal') : ''}${b('ticket', 'items', 'Make a ticket')}${b('note', 'notes', 'Save as a note')}${b('later', 'clock', 'Remind me tomorrow at 9:00')}</nav>`)
    bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Selected text'); place(bar, x, y); at = `${x},${y}`
    bar.addEventListener('pointerdown', (e) => e.preventDefault()) // the selection stays
    bar.querySelector('[data-k=send]')!.addEventListener('pointerenter', () => { clearTimeout(hover); if (pre?.text === text || kept?.text === text) return; hover = window.setTimeout(() => { noPre(); const c = new AbortController(); pre = { text, ctl: c, r: ai(WRITE, `=== SELECTED TEXT ===\n${bare(text).slice(0, 14000)}`, c.signal) } }, 140) })
    bar.addEventListener('click', (e) => { const k = (e.target as HTMLElement).closest<HTMLElement>('[data-k]')?.dataset.k; if (k) void act(k) })
  }
  /** A small answer in place of the bar, with a way back. */
  const told = (m: string, undo?: () => void) => { if (!bar) return; bar.innerHTML = `<p>${li('check', 14)}<span>${esc(m)}</span>${undo ? '<button data-u>Undo</button>' : ''}</p>`; bar.querySelector('[data-u]')?.addEventListener('click', () => { undo!(); offBar() }); timer = window.setTimeout(offBar, 4200) }
  const act = async (k: string) => {
    if (k === 'more') { const n = bar!.querySelector('nav')!, b = bar!.querySelector('[data-k=more]')!; n.hidden = !n.hidden; b.setAttribute('aria-expanded', String(!n.hidden)); const r = bar!.getBoundingClientRect(); if (r.bottom > innerHeight - 8) bar!.style.top = Math.max(10, innerHeight - r.height - 10) + 'px'; return }
    if (k === 'chat') { const s = from!; offBar(); o.put(s.id, quoted(text)); return }
    if (k === 'link') { openLink(linkIn(raw)); offBar(); return }
    // your own clipboard gets the text as it is; only what goes to people and agents has its passwords covered
    if (k === 'copy') { const ok = await copy(tidy(raw)), c = bar?.querySelector<HTMLElement>('[data-k=copy]'); if (!ok || !c) { told('It could not be copied'); return } c.classList.add('ok'); c.innerHTML = li('check', 15); c.dataset.tip = 'Copied'; clearTimeout(timer); timer = window.setTimeout(offBar, 1000); return }
    if (k === 'note') { addNote(text.slice(0, 2000)); const n = notes(), a = n[n.length - 1]?.at; told('Saved in Notes', a ? () => dropNote(a) : undefined); return }
    if (k === 'later') { const id = 'r' + Date.now(); addReminder({ id, at: laterAt('tomorrow'), t: text.replace(/\s+/g, ' ').slice(0, 200) }); told('I will remind you tomorrow at 9:00', () => dropReminder(id)); return }
    openCard(k as What)
  }

  // ---------- the card ----------
  const TITLE: Record<What, string> = { send: 'Send to someone', new: 'Open in a new terminal', explain: 'What this means', ticket: 'Make a ticket', to: 'Give it to another terminal' }
  const openCard = (w: What, seed = '', who: To[] = [], why = '') => {
    offCard(); offBar(); ctl = new AbortController(); const me = ctl, lines = text.split('\n').length, safe = text.slice(0, 14000), src = from!
    if (w !== 'send') noPre()
    card = h('section', 'pkc', `<header><b>${TITLE[w]}</b><small>${esc(src.name)}</small><button data-x aria-label="Close" title="Close (Esc)">${li('x', 15)}</button></header>
      <details class="pkq"><summary>${li('chevron', 12)}Selected text <small>${lines} line${lines === 1 ? '' : 's'}</small>${hid ? `<small class="pkw" title="${hid} thing${hid === 1 ? '' : 's'} that look${hid === 1 ? 's' : ''} like a password or key">${li('lock', 12)}${hid} covered</small>` : ''}</summary><pre>${esc(safe)}</pre></details><div class="pkm"></div>`)
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', TITLE[w]); const [x, y] = at.split(',').map(Number) as [number, number], box = card.querySelector<HTMLElement>('.pkm')!
    card.querySelector('[data-x]')!.addEventListener('click', () => { offCard(); o.back() })
    const head = card.querySelector<HTMLElement>('header')!; head.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('button')) return; const r = card!.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top, it = card!; head.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => { it.style.left = Math.max(0, Math.min(innerWidth - 120, q.clientX - dx)) + 'px'; it.style.top = Math.max(0, Math.min(innerHeight - 50, q.clientY - dy)) + 'px' }; head.addEventListener('pointermove', mv); head.addEventListener('pointerup', () => head.removeEventListener('pointermove', mv), { once: true }) })
    const keepIn = () => { if (!card) return; const r = card.getBoundingClientRect(); if (r.bottom > innerHeight - 10) card.style.top = Math.max(10, innerHeight - r.height - 10) + 'px' }
    ;({ send: sendCard, new: newCard, explain: explainCard, ticket: ticketCard, to: toCard })[w](box, safe, me.signal, src, keepIn, seed, who, why); place(card, x, y); keepIn()
    window.setTimeout(() => card?.querySelector<HTMLElement>('[data-first]')?.focus(), 30)
  }
  const ai = (ask: string, ctx: string, sig: AbortSignal) => askAI(ask.slice(0, 1900), ctx, sig, 'text')

  const sendCard = (box: HTMLElement, safe: string, sig: AbortSignal, _s: Src, keepIn: () => void, seed: string, who: To[], why: string) => {
    const was0 = !seed && kept?.text === text ? kept : null; let to: To[] = who.length ? who : was0?.to ?? [], busy = false, sent = false, past: string[] = []; const mine = text
    box.innerHTML = `<div class="pkto"><span class="pkch"></span><input data-first placeholder="To: type a name" aria-label="To" autocomplete="off"></div><div class="pkl" role="listbox" aria-label="People"></div>
      <div class="pkt"><textarea rows="3" maxlength="2000" aria-label="Message" placeholder="Writing it for you…"></textarea><i></i></div>
      <div class="pkr">${REV.map(([n], i) => `<button data-r="${i}">${n}</button>`).join('')}<button data-r="raw" title="Send the selected text itself">As it is</button><button data-r="back" title="Back to the message before" aria-label="Back to the message before" hidden>${li('undo', 13)}</button></div>
      <form class="pkf"><input placeholder="Change it in your own words" aria-label="How to change it" maxlength="400" autocomplete="off"></form>
      <footer><small role="status"></small><button data-copy>Copy</button><button class="pri" data-go>${li('send', 14)}Send<kbd>${/mac/i.test(navigator.platform) ? '⌘⏎' : 'Ctrl ⏎'}</kbd></button></footer>`
    const q = <T extends HTMLElement>(s: string) => box.querySelector<T>(s)!, ta = q<HTMLTextAreaElement>('textarea'), inp = q<HTMLInputElement>('.pkto input'), list = q('.pkl'), st = q('footer small'), go = q<HTMLButtonElement>('[data-go]'), names = () => to.map((x) => x.name), grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(260, ta.scrollHeight + 2) + 'px' }
    const draw = () => {
      q('.pkch').innerHTML = to.map((x) => `<button class="${x.st ?? ''}" data-rm="${esc(x.id)}" title="${esc(x.why ?? 'Take off')}"><i>${esc(inits(x.name))}</i>${esc(x.direct ? first(x.name) : x.name)}${li(x.st === 'sent' ? 'check' : x.st === 'bad' ? 'alert' : 'x', 11)}</button>`).join('')
      go.disabled = busy || !to.length || !ta.value.trim(); ta.readOnly = busy; grow(); box.classList.toggle('busy', busy); q('[data-r=back]').hidden = !past.length; box.querySelectorAll<HTMLButtonElement>('.pkr button').forEach((b) => { b.disabled = busy && b.dataset.r !== 'raw' })
    }
    // the people you sent to from here come first
    const used = recent(), rank = (id: string) => (used.includes(id) ? used.indexOf(id) : 99)
    const find = () => { const w = inp.value.trim().toLowerCase(), l = chats().filter((c) => !c.id.startsWith('n:') && !c.id.startsWith('48:') && !to.some((x) => x.id === c.id) && (w ? c.name.toLowerCase().includes(w) : c.direct)).sort((a, b) => rank(a.id) - rank(b.id) || Number(b.direct) - Number(a.direct)).slice(0, w ? 6 : 5); list.innerHTML = l.map((c, i) => `<button role="option" data-id="${esc(c.id)}" class="${i === 0 && w ? 'on' : ''}"><i>${esc(inits(c.name))}</i><span>${esc(c.name)}</span>${c.direct ? '' : '<small>group</small>'}</button>`).join('') || `<p>${w ? 'Nobody with that name in your Teams chats.' : 'Your Teams chats are not here yet.'}</p>`; list.hidden = !w && !!to.length; keepIn() }
    const add = (id: string) => { const c = chats().find((y) => y.id === id); if (!c) return; to = [...to, { id: c.id, name: c.name, direct: c.direct }]; inp.value = ''; if (!busy) st.textContent = ''; if (ta.value && !busy) ta.value = greet(ta.value, c.direct || to.length > 1 ? names() : []); find(); draw() }
    const hello = (t: string) => greet(t, to.length === 1 && !to[0]!.direct ? [] : names()).slice(0, 2000)
    const write = async (how: string) => {
      const was = ta.value; busy = true; st.textContent = how ? 'Changing it…' : 'Writing it…'; draw()
      const early = !how && pre?.text === mine ? pre : null, r = early ? await early.r : await ai(how ? CHANGE + how : WRITE, `=== SELECTED TEXT ===\n${bare(safe)}${how ? `\n\n=== MESSAGE NOW ===\n${was}` : ''}`, sig); if (early && pre === early) pre = null; if (sig.aborted || !busy) return
      busy = false; if (r.ok && r.text) { if (was.trim()) past.push(was); ta.value = hello(r.text.trim()); st.textContent = to.length ? '' : 'Who is it for?' } else { if (!was) ta.value = hello(safe.slice(0, 1900)); st.textContent = 'The AI did not answer' + (was ? '. Your message is as it was' : ', so this is the text itself') } draw(); keepIn()
    }
    /** The card goes away at once and a small line follows the sending. What did not go out comes back with its text. */
    const run = async () => {
      if (go.disabled || sent) return; if (!teams()?.helper) { st.textContent = (await copy(ta.value)) ? 'Teams is not connected, so I copied it for you' : 'Teams is not connected'; return }
      sent = true; const body = ta.value.trim(), all = to.map((x) => ({ ...x, st: undefined, why: undefined }) as To), p = pill(), snap = { from, raw, text, hid, at }; kept = null; usedNow(all.map((x) => x.id)); offCard(); o.back()
      for (const [i, x] of all.entries()) { p.say(`Sending to ${first(x.name)}…${all.length > 1 ? ` ${i + 1} of ${all.length}` : ''}`, 'run'); const r = await runJob({ kind: 'message', to: { id: x.id, name: x.name, direct: x.direct }, text: body, said: (from?.id ? 'Selected in a terminal' : 'Selected in ' + (from?.name ?? 'an app')) + ': message to ' + x.name }, { drop: true }).catch(() => ({ ok: false, why: 'Check the chat in Teams before you try again.' })); x.st = r.ok ? 'sent' : 'bad'; x.why = r.ok ? '' : r.why }
      const bad = all.filter((x) => x.st === 'bad'), good = all.filter((x) => x.st === 'sent').map((x) => first(x.name)).join(', ')
      if (!bad.length) { p.say(`Sent to ${good}`, 'ok', all.length === 1 ? ['Open chat', () => void openChat(all[0]!.id)] : undefined, 5000); return }
      p.say(`${good ? `Sent to ${good}. ` : ''}Not sent to ${bad.map((x) => first(x.name)).join(', ')}. ${bad[0]!.why ?? ''}`, 'bad', ['Look at it', () => { ({ from, raw, text, hid, at } = snap); openCard('send', body, bad, bad[0]!.why) }])
    }
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'), d = b?.dataset; if (!d) return
      if (d.id) { add(d.id); inp.focus() } else if (d.rm) { to = to.filter((x) => x.id !== d.rm); if (ta.value && !busy) ta.value = hello(ta.value); find(); draw() } else if (d.r === 'raw') { if (ta.value.trim()) past.push(ta.value); busy = false; ta.value = hello('\n' + safe.slice(0, 1950)); st.textContent = safe.length > 1950 ? 'Cut to fit one message' : ''; draw() } else if (d.r === 'back') { ta.value = past.pop() ?? ta.value; draw() } else if (d.r) void write(REV[Number(d.r)]![1])
      else if ('copy' in d) void copy(ta.value).then((ok) => { st.textContent = ok ? 'Copied' : 'It could not be copied' }); else if ('go' in d) void run()
    })
    q('form').addEventListener('submit', (e) => { e.preventDefault(); const i = q<HTMLInputElement>('.pkf input'), v = i.value.trim(); if (!v || busy) return; i.value = ''; void write(v) })
    inp.addEventListener('input', () => { list.hidden = false; find() }); inp.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); const f = (inp.value.trim() || !to.length) && (list.querySelector<HTMLElement>('.on') ?? list.querySelector<HTMLElement>('[data-id]')); if (f) add(f.dataset.id!); else if (to.length && !inp.value.trim()) ta.focus() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const l = [...list.querySelectorAll<HTMLElement>('[data-id]')], i = l.findIndex((x) => x.classList.contains('on')); if (l.length) { e.preventDefault(); l.forEach((x) => x.classList.remove('on')); l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]!.classList.add('on') } } else if (e.key === 'Backspace' && !inp.value && to.length) { to.pop(); find(); draw() } })
    ta.addEventListener('input', draw); box.addEventListener('pkgo', () => void run()); box.addEventListener('pkbye', () => { if (sent) return; if (pre?.text === mine) noPre(); if (ta.value.trim() && !busy) kept = { text: mine, body: ta.value, to } })
    find(); draw()
    if (seed || was0) { ta.value = seed ? (who.length ? seed : hello(seed)) : was0!.body; st.textContent = why || (was0 ? 'Your message from before' : ''); draw(); window.setTimeout(grow, 0) } else void write('')
  }

  const newCard = (box: HTMLElement, _safe: string, sig: AbortSignal, src: Src, keepIn: () => void) => {
    box.innerHTML = `<div class="pkr">${DO.map(([n], i) => `<button data-r="${i}" aria-pressed="${i === 0}">${n}</button>`).join('')}</div><div class="pkt"><textarea data-first rows="3" maxlength="3000" aria-label="What should it do?">${esc(DO[0]![1])}</textarea></div><label class="pkp">Project<select aria-label="Project">${src.cwd ? `<option value="${esc(src.cwd)}">${esc(src.cwd.split('/').pop() || src.cwd)}</option>` : ''}</select></label><footer><small role="status">The selected text goes with it</small><button class="pri" data-go>${li('play', 14)}Start</button></footer>`
    const ta = box.querySelector('textarea')!, sl = box.querySelector('select')!, st = box.querySelector('footer small')!, go = box.querySelector<HTMLButtonElement>('[data-go]')!
    void o.folders().then((l) => { if (sig.aborted || !l.length) return; const own = l.filter((f) => src.cwd === f.path || src.cwd.startsWith(f.path + '/')).sort((a, b) => b.path.length - a.path.length)[0]; if (own) sl.length = 0; for (const f of l) sl.add(new Option(f.name, f.path, false, f === own)); keepIn() })
    const run = async () => { if (go.disabled) return; go.disabled = true; st.textContent = 'Starting…'; const body = text.slice(0, 8000), e = await o.start({ folder: sl.value, name: '', prompt: `${ta.value.trim() || 'Look at this.'}\n\nThis was selected in ${src.id ? `another terminal ("${src.name}")` : src.name}${text.length > 8000 ? ', only its first part' : ''}:\n\n${quoted(body).trimEnd()}` }); if (!e) { offCard(); return } st.textContent = e; go.disabled = false }
    box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (b?.dataset.r) { ta.value = DO[Number(b.dataset.r)]![1]; box.querySelectorAll('.pkr button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); ta.focus() } else if (b) void run() }); box.addEventListener('pkgo', () => void run())
  }

  const explainCard = (box: HTMLElement, safe: string, sig: AbortSignal, _s: Src, keepIn: () => void) => {
    let last = ''; box.innerHTML = '<div class="pka" aria-live="polite"></div><form class="pkf"><input data-first placeholder="Ask more about it" aria-label="Ask more about it" maxlength="600" autocomplete="off"></form><footer><small role="status"></small><button data-copy>Copy</button><button data-snd>Send this to someone</button></footer>'
    const out = box.querySelector<HTMLElement>('.pka')!, inp = box.querySelector('input')!; let busy = false
    const ask = async (qn: string) => { if (busy) return; busy = true; out.insertAdjacentHTML('beforeend', `${last ? `<p class="pkme">${esc(qn)}</p>` : ''}<div class="pkan wait">Reading it…</div>`); const a = out.lastElementChild as HTMLElement; out.scrollTop = out.scrollHeight; const r = await ai(qn, `=== SELECTED TEXT ===\n${bare(safe)}${last ? `\n\n=== YOUR LAST ANSWER ===\n${last}` : ''}`, sig); if (sig.aborted) return; busy = false; a.className = 'pkan dkm'; if (r.ok && r.text) { last = r.text.trim(); a.innerHTML = md(last) } else a.textContent = 'The AI did not answer. Try again.'; out.scrollTop = a.offsetTop - out.offsetTop - 30; keepIn() }
    box.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); const v = inp.value.trim(); if (!v || busy) return; inp.value = ''; void ask(v) })
    box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'), d = b?.dataset, code = b?.closest('.dkcode')?.querySelector('pre'); if (code) { void copy(code.textContent ?? '').then((ok) => { b!.textContent = ok ? 'Copied' : 'Not copied' }); return } if (!d || !last) return; if ('copy' in d) void copy(last).then((ok) => { box.querySelector('small')!.textContent = ok ? 'Copied' : 'It could not be copied' }); else if ('snd' in d) openCard('send', last.replace(/\*\*|`/g, '')) })
    void ask('Explain this to me in simple words: what it is, what it means, and what I should do about it, if anything. At most six short sentences or bullets.')
  }

  const ticketCard = (box: HTMLElement, safe: string, sig: AbortSignal, _s: Src, keepIn: () => void) => {
    let id = '', busy = false; box.innerHTML = `<div class="pkr">${['Bug', 'Task'].map((n, i) => `<button data-t="${n}" aria-pressed="${i === 0}">${n}</button>`).join('')}</div><div class="pkt"><input data-first maxlength="250" aria-label="Title" placeholder="Title"><textarea rows="8" maxlength="8000" aria-label="Description" placeholder="Description"></textarea><i></i></div><footer><small role="status">Writing it…</small><button class="pri" data-go>Create in TFS</button></footer>`
    const ti = box.querySelector('input')!, ta = box.querySelector('textarea')!, st = box.querySelector('footer small')!, go = box.querySelector<HTMLButtonElement>('[data-go]')!; let type = 'Bug'
    const lock = (on: boolean) => { busy = on; box.classList.toggle('busy', on); ti.readOnly = ta.readOnly = go.disabled = on }
    // anything changed after the warning is a new ticket to check
    const fresh = () => { if (id) { void jobDo({ do: 'finish', id }); id = ''; go.textContent = 'Create in TFS'; st.textContent = '' } }
    lock(true); void ai('Write a ticket from the SELECTED TEXT. First line: a short clear title, without a label. Then an empty line, then the description in plain text: what happens, where, what is expected, and the exact error or evidence. Use only facts from the text. Leave out anything covered with dots, and do not mention that something was covered.', `=== SELECTED TEXT ===\n${bare(safe)}`, sig).then((r) => { if (sig.aborted) return; lock(false); if (r.ok && r.text) { const [a = '', ...b] = r.text.trim().split('\n'); ti.value = a.replace(/^(?:title:|#+)\s*|\*\*/gi, '').slice(0, 250); ta.value = b.join('\n').trim(); st.textContent = 'Read it before you create it' } else { ta.value = safe.slice(0, 8000); st.textContent = 'The AI did not answer. Write the title yourself' } keepIn() })
    const run = async () => {
      if (busy) return; if (!ti.value.trim()) { st.textContent = 'It needs a title'; return } lock(true); st.textContent = 'Asking TFS…'; let j = id
      if (!j) { const r = await makeJob({ kind: 'tfs-new', make: { type, title: ti.value.trim(), description: ta.value.trim() }, pressed: true, said: 'Selected in a terminal: new ticket' }); if (!r.job) { lock(false); st.textContent = r.say ?? r.why ?? 'TFS did not take it.'; return } j = r.job.id; if (r.job.grave) { id = j; lock(false); go.textContent = 'Create a second one'; st.textContent = 'A ticket with exactly this title is already there.'; return } } else { const r = await jobDo({ do: 'start', id: j }); if (!r.ok) { lock(false); st.textContent = r.why ?? 'It did not start.'; return } }
      id = ''; const r = await waitJob(j); st.textContent = r.ok ? r.note || 'Created' : r.why; if (r.ok) { offCard(); pill().say(r.note || 'The ticket is created', 'ok', undefined, 6000); o.back() } else { lock(false); go.textContent = 'Create in TFS' }
    }
    box.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (b?.dataset.t && !busy) { fresh(); type = b.dataset.t; box.querySelectorAll('.pkr button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))) } else if (b && 'go' in b.dataset) void run() }); ti.addEventListener('input', fresh); ta.addEventListener('input', fresh); box.addEventListener('pkgo', () => void run())
  }

  const toCard = (box: HTMLElement, _safe: string, _sig: AbortSignal, src: Src) => {
    box.innerHTML = `<div class="pkl tall">${o.agents().filter((s) => s.id !== src.id).map((s, i) => `<button data-id="${esc(s.id)}"${i ? '' : ' data-first'}>${li('term', 14)}<span>${esc(s.name)}</span><small>${esc(s.cwd.split('/').pop() ?? '')}</small></button>`).join('')}</div><footer><small>It goes in the message box there. You press Enter.</small></footer>`
    box.addEventListener('click', (e) => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id; if (!id) return; offCard(); o.put(id, quoted(text)) })
  }

  // ---------- noticing a selection ----------
  let down = '', sx = 0, sy = 0
  const onDown = (e: PointerEvent) => { const t = e.target as HTMLElement; if (t.closest('.pkb,.pkc')) return; offBar(); down = e.button === 0 && !card && shownToo('pick') ? (t.closest('.dkpb') && t.closest<HTMLElement>('.dkp')?.dataset.p) || '' : ''; if (t.closest('textarea:not(.xterm-helper-textarea),input')) down = ''; sx = e.clientX; sy = e.clientY }
  const onUp = (e: PointerEvent) => {
    const id = down; down = ''; if (!id) return; const moved = Math.hypot(e.clientX - sx, e.clientY - sy) > 4 || e.detail > 1
    window.setTimeout(() => { if (gone || card) return; const g = getSelection(), inside = g && !g.isCollapsed && el.contains(g.anchorNode) ? g.toString() : '', s = o.text(id) || inside; if ((!moved && !s) || s.trim().length < 3) return; from = o.src(id); raw = s; const c = cover(tidy(s)); text = c.text; hid = c.hid; if (from && text) { showBar(e.clientX, e.clientY); paint(inside && g!.rangeCount ? g!.getRangeAt(0).cloneRange() : null) } }, 20)
  }
  addEventListener('pointerdown', onDown, true); addEventListener('pointerup', onUp, true)
  return {
    /** Keys that belong to the bar or the card; the terminals leave those alone. */
    key(e) {
      if (e.key === 'Escape' && (card || bar) && !e.isComposing) { e.preventDefault(); e.stopPropagation(); const c = !!card; offCard(); offBar(); if (c) o.back(); return true }
      if (bar && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement).closest?.('.pkb') && e.key.length === 1) offBar() // you went on typing
      if (!card?.contains(e.target as Node)) return false
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); card.querySelector('.pkm')!.dispatchEvent(new Event('pkgo')) }
      return true
    },
    open(src, r, x, y) { offCard(); from = src; raw = r; const c = cover(tidy(r)); text = c.text; hid = c.hid; if (text) showBar(x, y) },
    left() { offBar() },
    stop() { gone = true; offBar(); offCard(); noPre(); removeEventListener('pointerdown', onDown, true); removeEventListener('pointerup', onUp, true) },
  }
}

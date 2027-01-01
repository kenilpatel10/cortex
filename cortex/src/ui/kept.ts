import { addNote, addReminder, doneReminder, dropNote, dropReminder, dueReminders, everything, isTimer, laterAt, notes, parseRemind, putBack, reminders, setNote, setReminder, whenTxt, type Note, type Reminder } from '../core/memory'
import { fixNote, fixReminder } from '../core/keepfix'
import { esc } from './dom'
import { li } from './lucide'

/** The Notes and reminders panel: everything you asked Cortex to keep, in one place. What is due stands on top, then what comes, your notes (pinned first), your ideas, and what is finished. */
type K = 'remind' | 'note' | 'idea'
const KS: [K, string, string][] = [['remind', 'Reminder', 'clock'], ['note', 'Note', 'notes'], ['idea', 'Idea', 'idea']]
const PH: Record<K, string> = { remind: '“tomorrow at 10 call Dev”', note: 'Write a note', idea: 'What is the idea?' }
let kind: K = 'remind', undo: { say: string; was: ReturnType<typeof everything> } | null = null, undoT = 0, edit = '', openLater = ''
const mine = (l: Reminder[]) => l.filter((r) => !isTimer(r)).sort((a, b) => a.at - b.at)
export const dueCount = () => mine(dueReminders()).length
const inTxt = (at: number) => { const m = Math.round((at - Date.now()) / 60000); return m < 1 ? 'now' : m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : '' }
const agoTxt = (at: number) => { const d = Math.floor((Date.now() - at) / 864e5); return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' }) }
const b = (act: string, id: string, icon: string, name: string, on = false) => `<button data-kp="${act}" data-k="${esc(id)}" title="${name}" aria-label="${name}"${on ? ' aria-pressed="true"' : ''}>${li(icon, 15)}</button>`
const later = (id: string) => `<div class="kpl">${[['10', '10 min'], ['60', '1 hour'], ['180', '3 hours'], ['tomorrow', 'Tomorrow 9:00']].map(([v, n]) => `<button class="act" data-kp="later:${v}" data-k="${esc(id)}">${n}</button>`).join('')}</div>`
const row = (id: string, c: string, t: string, sub: string, acts: string) => `<li class="kpr ${c}"><button class="kpc" data-kp="done" data-k="${esc(id)}" aria-label="Done: ${esc(t)}" title="Done">${li('check', 12)}</button><div class="kpb">${edit === id ? `<input class="kpe" value="${esc(t)}" data-edit="${esc(id)}" aria-label="Change it">` : `<button class="kpt" data-kp="edit" data-k="${esc(id)}" title="Click to change it">${esc(t)}</button>`}<small>${sub}</small>${openLater === id ? later(id) : ''}</div><span class="kpa">${acts}</span></li>`
const sec = (n: string, l: string[], c = '') => (l.length ? `<h4 class="tmx ${c}">${n}<em>${l.length}</em></h4><ul class="kps">${l.join('')}</ul>` : '')
const remRow = (r: Reminder, due: boolean) => { const soon = !due && r.at - Date.now() < 15 * 60000, n = inTxt(r.at); return row('r:' + r.id, due ? 'due' : soon ? 'soon' : '', r.t, due ? `Was due ${whenTxt(r.at).toLowerCase()}` : `${esc(whenTxt(r.at))}${n ? ` · <b>${n}</b>` : ''}`, b('later', 'r:' + r.id, 'clock', 'Later') + b('x', 'r:' + r.id, 'x', 'Delete')) }
const noteRow = (n: Note) => row('n:' + n.at, n.pin ? 'kpstar' : '', n.t, agoTxt(n.at), (n.idea ? b('plan', 'n:' + n.at, 'calendar', 'Add to today’s plan') : b('pin', 'n:' + n.at, 'star', n.pin ? 'Unpin' : 'Pin: on top here and in your brief', n.pin)) + b('later', 'n:' + n.at, 'clock', 'Remind me of it') + b('x', 'n:' + n.at, 'x', 'Delete'))
export const pvHtml = (v: string): string => { if (kind !== 'remind' || !v.trim()) return ''; const r = parseRemind(v); return r ? `<b>${esc(whenTxt(r.at))}</b> · ${esc(r.t)}` : 'Add when, for example “in 30 minutes” or “at 4pm”.' }
export function keptHtml(): string {
  const due = mine(dueReminders()), next = mine(reminders()), ns = notes().reverse().sort((x, y) => Number(!!y.pin) - Number(!!x.pin)), e = everything()
  const done = [...e.rem.filter((r) => r.done && !isTimer(r)).map((r) => ({ id: 'r:' + r.id, t: r.t, at: r.done! })), ...e.notes.filter((n) => n.done).map((n) => ({ id: 'n:' + n.at, t: n.t, at: n.done! }))].sort((x, y) => y.at - x.at).slice(0, 20)
  const none = !due.length && !next.length && !ns.length
  return `<form class="kpf" autocomplete="off"><div class="kpk" role="tablist">${KS.map(([k, n, ic]) => `<button type="button" role="tab" data-kp="kind:${k}" aria-selected="${kind === k}">${li(ic, 14)}${n}</button>`).join('')}</div><div class="kpin"><input name="kept" placeholder="${PH[kind]}" aria-label="New ${kind === 'remind' ? 'reminder' : kind}"><button class="act pri">Add</button></div><p class="kpv" aria-live="polite"></p></form>
    ${undo ? `<div class="kpu" role="status"><span>${esc(undo.say)}</span><button class="act" data-kp="undo">Undo</button></div>` : ''}
    ${sec('Waiting for you', due.map((r) => remRow(r, true)), 'hot')}${sec('Coming up', next.map((r) => remRow(r, false)))}${sec('Notes', ns.filter((n) => !n.idea).map(noteRow))}${sec('Ideas', ns.filter((n) => n.idea).map(noteRow))}
    ${none ? `<p class="hnil">Nothing is kept yet. Write one above, or from any app: ${/Mac/.test(navigator.platform) ? '<kbd>⌥R</kbd> reminder, <kbd>⌥N</kbd> note, <kbd>⌥I</kbd> idea.' : 'with the bar at the top of the screen.'}</p>` : ''}
    ${done.length ? `<details class="kpd"><summary>Finished<em>${done.length}</em></summary><ul class="kps">${done.map((x) => `<li class="kpr fin"><i>${li('check', 12)}</i><div class="kpb"><span>${esc(x.t)}</span><small>${agoTxt(x.at)}</small></div><span class="kpa">${b('open', x.id, 'undo', 'Put it back')}</span></li>`).join('')}</ul></details>` : ''}`
}
/** Everything the panel does. `again` draws it afresh. */
export function wireKept(panel: HTMLElement, again: () => void, isOpen: () => boolean): void {
  const say = (s: string, f: () => void) => { undo = { say: s, was: everything() }; clearTimeout(undoT); undoT = window.setTimeout(() => { undo = null; if (isOpen()) again() }, 8000); f() }
  const redraw = () => { (document.activeElement as HTMLElement | null)?.blur?.(); again() }
  panel.addEventListener('click', (ev) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-kp]'); if (!el) return; const [a, v] = el.dataset.kp!.split(':') as [string, string?], k = el.dataset.k ?? '', rem = k.startsWith('r:'), id = k.slice(2), at = Number(id), n = rem ? undefined : everything().notes.find((x) => x.at === at), r = rem ? everything().rem.find((x) => x.id === id) : undefined
    if (a === 'kind') { kind = v as K; const keep = panel.querySelector<HTMLInputElement>('.kpin input')?.value ?? ''; redraw(); const i = panel.querySelector<HTMLInputElement>('.kpin input')!; i.value = keep; i.focus(); hint(); return }
    if (a === 'undo') { const u = undo; undo = null; clearTimeout(undoT); if (u) putBack(u.was); return redraw() }
    if (!r && !n) return redraw()
    if (a === 'edit') { edit = k; redraw(); const i = panel.querySelector<HTMLInputElement>('.kpe'); i?.focus(); i?.select(); return }
    if (a === 'later' && v) { openLater = ''; const t = laterAt(v); say(`I will remind you ${whenTxt(t).replace(/^T/, 't')}.`, () => (r ? setReminder(id, { at: t, done: undefined }) : addReminder({ id: 'r' + Date.now() + 'n', at: t, t: n!.t }))) }
    else if (a === 'later') openLater = openLater === k ? '' : k
    else if (a === 'done') say('Done.', () => (r ? doneReminder(id) : setNote(at, { done: Date.now(), pin: undefined })))
    else if (a === 'x') say('Deleted.', () => (r ? dropReminder(id) : dropNote(at)))
    else if (a === 'pin') setNote(at, { pin: n!.pin ? undefined : true })
    else if (a === 'open') { if (r) setReminder(id, { done: undefined, at: r.at > Date.now() ? r.at : laterAt('60') }); else setNote(at, { done: undefined }) }
    else if (a === 'plan') dispatchEvent(new CustomEvent('cortex:log', { detail: { text: n!.t, run: true, mode: 'plan', done: (ok: boolean) => { if (ok) setNote(at, { done: Date.now() }) } } }))
    redraw()
  })
  const hint = () => { const i = panel.querySelector<HTMLInputElement>('.kpin input'), p = panel.querySelector('.kpv'); if (i && p) p.innerHTML = pvHtml(i.value) }
  panel.addEventListener('input', (e) => { if ((e.target as HTMLElement).matches('.kpin input')) hint() })
  panel.addEventListener('submit', (e) => {
    if (!(e.target as HTMLElement).matches('.kpf')) return; e.preventDefault(); const i = panel.querySelector<HTMLInputElement>('.kpin input')!, t = i.value.trim(); if (!t) return
    if (kind === 'remind') { const r = parseRemind(t); if (!r) return hint(); say('Reminder set.', () => addReminder(r)); fixReminder(r.id, t) } else say(kind === 'idea' ? 'Idea kept.' : 'Note kept.', () => addNote(t, kind === 'idea')), fixNote(notes().at(-1)?.at)
    i.value = ''; redraw(); panel.querySelector<HTMLInputElement>('.kpin input')?.focus()
  })
  const keep = (i: HTMLInputElement) => { if (!edit || i.dataset.edit !== edit) return; const k = edit, t = i.value.trim(); edit = ''; if (t) { if (k.startsWith('r:')) setReminder(k.slice(2), { t }); else setNote(Number(k.slice(2)), { t }) } again() }
  panel.addEventListener('keydown', (e) => { const i = e.target as HTMLInputElement; if (!i.matches?.('.kpe')) return; if (e.key === 'Enter') { e.preventDefault(); keep(i); redraw() } else if (e.key === 'Escape') { e.stopImmediatePropagation(); edit = ''; redraw() } }, true)
  panel.addEventListener('focusout', (e) => { const i = e.target as HTMLInputElement; if (i.matches?.('.kpe')) setTimeout(() => keep(i), 0) })
}

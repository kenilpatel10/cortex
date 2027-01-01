import { record } from '../core/proposals'
import { postJson } from '../core/http'
import { store } from '../core/store'
import { afterEdit, myItems, natural, sprintOf, suggestionOf } from '../core/triage'
import { avatar } from './avatar'
import { esc, h } from './dom'
import { li } from './lucide'

/**
 * What a ticket is set to, as five things you can press: who has it, state, priority, sprint, fix version. A press opens a small list; a choice goes to TFS at once, as you, and can be undone.
 * The same bar stands on the tickets page and in the side panel. Everything is wired once, on the document.
 */
type Field = 'assign' | 'state' | 'priority' | 'sprint' | 'fixVersion'
export interface Tk { id: string; type: string; state: string; title: string; assignee?: string; priority?: number; iteration?: string; fixVersion?: string }
const NAME: Record<Field, string> = { assign: 'Assigned to', state: 'State', priority: 'Priority', sprint: 'Sprint', fixVersion: 'Fix version' }
const PRI: Record<string, string> = { 1: 'Urgent', 2: 'High', 3: 'Normal', 4: 'Low' }
export const stateTone = (s: string) => (/clos|done|resolv|complet|verif/i.test(s) ? 'ok' : /review|test|qa|hold|wait/i.test(s) ? 'warn' : /block|reject|cancel|fail/i.test(s) ? 'bad' : /active|progress|process|doing|commit|dev/i.test(s) ? 'act' : '')
const seen = new Map<string, Tk>(), busy = new Map<string, Field>()
let last: { id: string; say: string; undo: boolean; bad?: boolean } | null = null, lastT = 0, redraw = () => {}

export function ticketBar(x: Tk): string {
  seen.set(x.id, x); const b = (f: Field, icon: string, v: string, c = '') => `<button class="tkb ${c} ${busy.get(x.id) === f ? 'wait' : ''}" data-tk="${f}" data-tid="${esc(x.id)}" aria-haspopup="listbox"><i>${icon}</i><span><small>${NAME[f]}</small><b>${v}</b></span>${li('caret', 13)}</button>`
  return `<div class="tkbar">${b('assign', x.assignee ? avatar(x.assignee, 26) : li('user', 16), esc(x.assignee || 'Nobody'), 'wide')}${b('state', `<u class="${stateTone(x.state)}"></u>`, esc(x.state || '—'))}${b('priority', `<u class="p${x.priority ?? 0}"></u>`, x.priority ? `P${x.priority} ${PRI[x.priority] ?? ''}` : 'Not set')}${b('sprint', li('calendar', 15), esc(sprintOf({ iteration: x.iteration } as never) || 'Not set'))}${b('fixVersion', li('layers', 15), esc(x.fixVersion || 'Not set'))}</div>
    ${last?.id === x.id ? `<div class="tksay ${last.bad ? 'bad' : ''}" role="status">${li(last.bad ? 'alert' : 'check-circle', 15)}<span>${esc(last.say)}</span>${last.undo ? `<button class="act" data-tkundo="${esc(x.id)}">Undo</button>` : ''}</div>` : ''}`
}
/** A box to write on the ticket. Everyone who follows it can read it. */
export const commentBox = (id: string): string => `<form class="tkc" data-tkc="${esc(id)}"><textarea rows="2" placeholder="Write a comment on this ticket" aria-label="Comment"></textarea><button class="act pri">Add comment</button></form>`

const say = (id: string, text: string, undo = false, bad = false) => { last = { id, say: text, undo, bad }; clearTimeout(lastT); lastT = window.setTimeout(() => { last = null; redraw() }, bad ? 12000 : 20000); redraw() }
async function change(id: string, f: Field | 'comment', value: string, shown = value): Promise<boolean> {
  const x = seen.get(id); if (!x || busy.has(id)) return false; busy.set(id, f === 'comment' ? 'state' : f); last = null; redraw()
  let r: { ok: boolean; error?: string; undo?: boolean }; try { r = (await (await postJson('/api/tfs/edit', { id, ch: { [f]: value } })).json()) as typeof r } catch { r = { ok: false, error: 'Cortex did not answer. Look at the ticket in TFS before you try again.' } }
  const text = f === 'comment' ? 'Comment added.' : f === 'assign' ? (value === 'nobody' ? 'Nobody has it now.' : `Assigned to ${shown}.`) : `${NAME[f]} is now ${shown}.`
  if (r.ok) await afterEdit(id); busy.delete(id); const o = store.get('org')
  record({ kind: f === 'assign' ? 'assign' : f === 'comment' ? 'message' : 'state', title: `${id}: ${text.replace(/\.$/, '')}`, detail: x.title, targetKind: 'item', targetId: id, subjectId: f === 'assign' ? o?.members.find((m) => m.name === shown)?.id : undefined, status: r.ok ? 'applied' : 'failed', note: r.error })
  say(id, r.ok ? text : `Not changed. ${r.error ?? 'TFS did not take it.'}`, !!r.ok && !!r.undo, !r.ok); return r.ok
}

// ---- the list that opens under a field
let pop: HTMLElement | null = null, from: HTMLElement | null = null, asked = 0
const shut = (back = false) => { if (!pop) return; pop.remove(); pop = null; asked++; if (back) from?.focus(); from = null }
interface Opt { v: string; t: string; s?: string; i?: string; on?: boolean; g?: string }
const optHtml = (l: Opt[]) => { let g = ''; return l.map((o) => { const hd = o.g && o.g !== g ? `<h6>${esc(o.g)}</h6>` : ''; g = o.g ?? g; return `${hd}<button role="option" data-v="${esc(o.v)}" data-t="${esc(o.t)}" aria-selected="${!!o.on}">${o.i ?? ''}<span>${esc(o.t)}${o.s ? `<small>${esc(o.s)}</small>` : ''}</span>${o.on ? li('check', 14) : ''}</button>` }).join('') || '<p>Nothing fits that.</p>' }
const first = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ')
function people(x: Tk, q: string, more: { name: string; mail: string }[]): Opt[] {
  const o = store.get('org'), me = o?.me, got = new Set<string>(), out: Opt[] = [], hit = (n: string) => !q || q.toLowerCase().split(/\s+/).every((w) => n.toLowerCase().includes(w))
  const add = (n: string, g: string, s = '', v = n) => { if (got.has(first(n)) || !hit(n)) return; got.add(first(n)); out.push({ v, t: n, s, g, i: avatar(n, 26), on: first(n) === first(x.assignee ?? '') }) }
  if (!q || hit(me ?? 'me')) { got.add(first(me ?? '')); out.push({ v: 'me', t: me ? `${me} (you)` : 'Me', g: 'You', i: avatar(me ?? 'Me', 26), on: !!me && first(me) === first(x.assignee ?? '') }) }
  for (const c of suggestionOf(x.id)?.cands ?? []) if (c.name !== me) add(c.name, 'Suggested', c.reasons.find((r) => r.pts > 0)?.text)
  const ms = [...(o?.members ?? [])].sort((a, b) => Number(!!b.mine) - Number(!!a.mine) || a.name.localeCompare(b.name)); for (const m of ms) add(m.name, ms.some((k) => k.mine) ? (m.mine ? 'Your team' : 'Others') : 'Team', o!.prs.filter((p) => p.authorId === m.id).length + ' open PRs')
  for (const p of more) add(p.name, 'In TFS', p.mail, p.mail ? `${p.name} <${p.mail}>` : p.name)
  if (!q && x.assignee) out.push({ v: 'nobody', t: 'Nobody', g: 'Or', i: `<i class="tkn">${li('x', 14)}</i>` }); return out
}
async function open(el: HTMLElement): Promise<void> {
  const f = el.dataset.tk as Field, x = seen.get(el.dataset.tid!); if (!x || busy.has(x.id)) return; const same = from === el; shut(); if (same) return
  from = el; const me = ++asked, find = f === 'assign' || f === 'sprint' || f === 'fixVersion', p = pop = h('div', 'tkpop', `${find ? `<input placeholder="${f === 'assign' ? 'Find a person' : f === 'sprint' ? 'Find a sprint' : 'Find, or type a version like 8.7.10'}" aria-label="Find">` : ''}<div role="listbox" aria-label="${NAME[f]}"><p>Loading…</p></div>`); document.body.append(p)
  const inp = p.querySelector('input'), box = p.querySelector<HTMLElement>('[role=listbox]')!; let all: Opt[] = [], more: { name: string; mail: string }[] = [], t = 0
  const place = () => { const r = el.getBoundingClientRect(), w = Math.max(r.width, 290), up = innerHeight - r.bottom < 300 && r.top > innerHeight - r.bottom; p.style.cssText = `left:${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px;width:${w}px;max-height:${Math.min(430, (up ? r.top : innerHeight - r.bottom) - 18)}px;${up ? `bottom:${innerHeight - r.top + 6}px` : `top:${r.bottom + 6}px`}` }
  const draw = () => { if (me !== asked) return; const q = inp?.value.trim() ?? ''; if (f === 'assign') box.innerHTML = optHtml(people(x, q, more)); else { const l = q ? all.filter((o) => o.t.toLowerCase().includes(q.toLowerCase())) : all; if (f === 'fixVersion' && /^\d{1,2}(\.\d{1,3}){1,3}$/.test(q) && !all.some((o) => o.v === q)) l.unshift({ v: q, t: q, s: 'Use this version' }); box.innerHTML = optHtml(l) } }
  const pick = (b: HTMLElement) => { const o = b.dataset, was = b.getAttribute('aria-selected') === 'true'; shut(true); if (!was) void change(x.id, f, o.v!, o.v === 'me' ? 'you' : o.t!) }
  p.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]'); if (b) pick(b) })
  p.addEventListener('keydown', (e) => {
    const l = [...box.querySelectorAll<HTMLElement>('[data-v]')], i = l.indexOf(document.activeElement as HTMLElement); e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); shut(true) } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = i + (e.key === 'ArrowDown' ? 1 : -1); if (n < 0 && inp) inp.focus(); else l[Math.max(0, Math.min(l.length - 1, n))]?.focus() } else if (e.key === 'Enter' && e.target === inp) { e.preventDefault(); if (inp!.value.trim() && l[0]) pick(l[0]) }
  })
  inp?.addEventListener('input', () => { draw(); if (f !== 'assign') return; clearTimeout(t); const q = inp.value.trim(); if (q.length < 2) return; t = window.setTimeout(async () => { const r = (await fetch('/api/tfs/people?q=' + encodeURIComponent(q), { cache: 'no-store' }).then((y) => y.json()).catch(() => null)) as { people?: typeof more } | null; if (me === asked && inp.value.trim() === q) { more = r?.people ?? []; draw() } }, 300) })
  place()
  if (f === 'priority') all = [1, 2, 3, 4].map((n) => ({ v: String(n), t: `P${n} ${PRI[n]}`, i: `<u class="p${n}"></u>`, on: x.priority === n }))
  else if (f === 'fixVersion') all = [...new Set(myItems().map((y) => y.fixVersion).filter(Boolean) as string[])].sort(natural).map((v) => ({ v, t: v, on: v === x.fixVersion }))
  else if (f !== 'assign') {
    const r = (await fetch('/api/tfs/choices?type=' + encodeURIComponent(x.type), { cache: 'no-store' }).then((y) => y.json()).catch(() => null)) as { states: string[]; sprints: { name: string; path: string; from: string; to: string }[]; error?: string } | null; if (me !== asked) return
    const day = (d: string) => new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short' }), now = Date.now(), cur = (s: { from: string; to: string }) => !!s.from && !!s.to && Date.parse(s.from) <= now && Date.parse(s.to) + 864e5 > now
    all = f === 'state' ? (r?.states ?? []).map((s) => ({ v: s, t: s, i: `<u class="${stateTone(s)}"></u>`, on: s === x.state })) : [...(r?.sprints ?? [])].sort((a, b) => Number(cur(b)) - Number(cur(a)) || (Date.parse(b.from) || 0) - (Date.parse(a.from) || 0) || natural(a.name, b.name)).map((s) => ({ v: s.path, t: s.name, s: s.from && s.to ? `${cur(s) ? 'Now · ' : ''}${day(s.from)} to ${day(s.to)}` : '', on: s.path === x.iteration }))
    if (!all.length) { box.innerHTML = `<p>${esc(r?.error ?? 'TFS did not answer. Try again in a moment.')}</p>`; return }
  }
  draw(); place(); (inp ?? box.querySelector<HTMLElement>('[aria-selected=true]') ?? box.querySelector<HTMLElement>('[data-v]'))?.focus()
}
/** Give a ticket to someone from any button: `data-tkgive="id|name"`. */
export function wireTickets(again: () => void): void {
  redraw = again
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, b = t.closest?.<HTMLElement>('[data-tk],[data-tkundo],[data-tkgive]'); if (!b) { if (pop && !pop.contains(t)) shut(); return }
    if (b.dataset.tk) return void open(b); shut()
    if (b.dataset.tkgive) { const [id, ...n] = b.dataset.tkgive.split('|'); return void change(id!, 'assign', n.join('|')) }
    const id = b.dataset.tkundo!; b.setAttribute('disabled', ''); void (async () => { const r = (await postJson('/api/tfs/edit', { id, undo: true }).then((x) => x.json()).catch(() => ({ ok: false, error: 'Cortex did not answer.' }))) as { ok: boolean; error?: string }; if (r.ok) await afterEdit(id); say(id, r.ok ? 'Put back as it was.' : `Not put back. ${r.error ?? ''}`, false, !r.ok) })()
  })
  document.addEventListener('submit', (e) => { const f = e.target as HTMLElement; if (!f.dataset?.tkc) return; e.preventDefault(); const a = f.querySelector('textarea')!, b = f.querySelector('button')!, v = a.value.trim(); if (!v) return a.focus(); b.disabled = true; void change(f.dataset.tkc, 'comment', v).then((ok) => { b.disabled = false; if (ok) a.value = '' }) })
  addEventListener('resize', () => shut()); document.addEventListener('scroll', (e) => { if (pop && !pop.contains(e.target as Node)) shut() }, true)
}

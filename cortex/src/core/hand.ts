import { postJson } from './http'
import { onEvent } from './events'
import { addNote, addReminder, doneReminder, dropNote, dropReminder, everything, setNote } from './memory'

/** What the Ask AI and this window hand to each other: notes, reminders and day lines it made are filed here, and it is told what is open on the screen, so "this" means something. */
export interface Open { k: 'ticket' | 'pr' | 'person' | 'terminal' | 'screen'; id: string; name?: string }
const from = new Set<() => Open | null | undefined>()
/** A screen says what it has open. Call the result when the screen goes away. */
export const shows = (f: () => Open | null | undefined) => { from.add(f); return () => { from.delete(f) } }
export const openNow = (): Open[] => { const l: Open[] = []; for (const f of from) { const x = f(); if (x?.id) l.push(x) } return l }

interface Item { do: 'remind' | 'note' | 'log' | 'plan' | 'drop' | 'done'; id?: string | number; at?: number; t?: string; idea?: boolean }
function file(x: Item) {
  if (x.do === 'remind' && x.at && x.t) addReminder({ id: String(x.id), at: x.at, t: x.t })
  else if (x.do === 'note' && x.t) { addNote(x.t, x.idea === true); const n = everything().notes.at(-1); if (n && x.at && !everything().notes.some((y) => y.at === x.at)) setNote(n.at, { at: x.at }) } // the time is its name: Undo finds it by that
  else if (x.do === 'drop') typeof x.id === 'number' ? dropNote(x.id) : dropReminder(String(x.id))
  else if (x.do === 'done') typeof x.id === 'number' ? setNote(x.id, { done: Date.now() }) : doneReminder(String(x.id))
  else if (x.t) dispatchEvent(new CustomEvent('cortex:log', { detail: { text: x.t, run: true, mode: x.do === 'log' ? 'log' : 'plan' } }))
}
export function startHand(): void {
  if (!(window as unknown as { cortexDesktop?: unknown }).cortexDesktop) return // another browser has lists of its own
  const take = async () => { try { const r = await postJson('/api/jobs', { do: 'take' }); if (r.ok) for (const x of ((await r.json()) as { items?: Item[] }).items ?? []) file(x) } catch { /* the service is away: asked again in a minute */ } }
  void take(); onEvent('hand', () => void take()); onEvent('hello', () => void take()); setInterval(() => void take(), 60000)
  let was = '', at = 0
  setInterval(() => { if (document.hidden) return; const open = openNow(), k = JSON.stringify(open); if (k === was && !(document.hasFocus() && Date.now() - at > 120000)) return; was = k; at = Date.now(); void postJson('/api/jobs', { do: 'seen', open }).catch(() => { was = '' }) }, 1500)
}

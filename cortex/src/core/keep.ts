import { postJson } from './http'
import { everything, onMemory, putBack, type Note, type Reminder } from './memory'

/** A copy of your notes, ideas and reminders in ~/.cortex/kept.json, so they outlive this browser's storage. Only the Cortex window writes it. If the storage here is empty and never held any, the copy is put back. */
const KEY = 'cortex.kept'
export async function startKeep(): Promise<void> {
  let t = 0, was = ''; const now = () => JSON.stringify(everything())
  if (!(window as unknown as { cortexDesktop?: unknown }).cortexDesktop) return // another browser has a list of its own: it must not write over this one
  const push = async () => { const v = now(); if (v === was) return; try { if ((await postJson('/api/kept', JSON.parse(v) as object)).ok) { was = v; localStorage.setItem(KEY, '1') } } catch { /* the service is away: the next change, or the next minute, tries again */ } }
  try { const e = everything(); if (!localStorage.getItem(KEY) && !e.notes.length && !e.rem.length) { const j = (await (await fetch('/api/kept', { cache: 'no-store' })).json()) as { notes?: Note[]; rem?: Reminder[] }; if (j.notes?.length || j.rem?.length) putBack({ notes: j.notes ?? [], rem: j.rem ?? [] }) } } catch { /* no copy yet */ }
  onMemory(() => { clearTimeout(t); t = window.setTimeout(() => void push(), 600) }); void push(); setInterval(() => void push(), 60000)
}

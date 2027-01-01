import { applyParsed, cadenceStatus, parseSay, readDay, saveDay, syncDay, ymd } from './dayapi'
import type { Day, Item } from './dayapi'

/** Work you say or type, written to My Day and sent to Cadence. Used by the Log box in Cortex and by the bar at the notch, so both do exactly the same. */
export interface Row { kind: 'closed' | 'added' | 'updated'; item: Item; est?: number }
export interface Logged { ok: boolean; error?: string; rows: Row[]; note: string; /** false: kept here, but Cadence did not take it */ sent: boolean; undo?: () => Promise<boolean> }
const no = (error: string): Logged => ({ ok: false, error, rows: [], note: '', sent: false })
const KNOWN = 'cortex.known', PING = 'cortex.dayping'
/** Your open tickets and pull requests, left by the Cortex window for the bar, which has no team data of its own. */
export const keepKnown = (l: { ref: string; title: string }[]) => { try { localStorage.setItem(KNOWN, JSON.stringify(l)) } catch { /* private mode */ } }
export const readKnown = (): { ref: string; title: string }[] => { try { const l = JSON.parse(localStorage.getItem(KNOWN) || '[]') as unknown; return Array.isArray(l) ? l as { ref: string; title: string }[] : [] } catch { return [] } }
/** The day changed: this window is told, and so is every other window of Cortex. */
const changed = (date: string) => { dispatchEvent(new CustomEvent('cortex:day', { detail: { date } })); try { localStorage.setItem(PING, JSON.stringify({ date, at: Date.now() })) } catch { /* private mode */ } }
export const hearDay = () => addEventListener('storage', (e) => { if (e.key !== PING || !e.newValue) return; try { dispatchEvent(new CustomEvent('cortex:day', { detail: { date: (JSON.parse(e.newValue) as { date: string }).date } })) } catch { /* not ours */ } })

export async function logDay(say: string, kind: 'log' | 'plan', known: { ref: string; title: string }[], onSend: () => void = () => {}): Promise<Logged> {
  const date = ymd(new Date()), day = await readDay(date); if (!day) return no('Your day could not be read, so nothing was logged. Check that Cortex is running, then try again.')
  const cad = await cadenceStatus()
  const parsed = await parseSay(kind === 'plan' && day.items.some((i) => i.status !== 'dropped') ? `ADD to my existing plan. Keep every current line exactly as it is (return them with their ids) and only add what I describe now, or change the lines I name. ${say}` : say, { mode: kind === 'plan' ? 'day' : 'log', date, categories: cad.categories?.map((c) => c.name) ?? [], items: day.items, known })
  if (!parsed.ok || !parsed.items?.length) return no(parsed.error ?? 'I could not find anything to log in that. Say what you did and for how long.')
  const before = JSON.stringify(day.items), res = applyParsed(day, parsed.items, { replace: false, log: kind === 'log', text: say }), closed = new Set(res.closed.map((c) => c.item.id)), added = res.added.map((a) => a.id)
  const rows: Row[] = [...res.closed.map((c) => ({ kind: 'closed' as const, item: c.item, est: c.est })), ...res.added.map((i) => ({ kind: 'added' as const, item: i })), ...res.changed.filter((i) => !closed.has(i.id)).map((i) => ({ kind: 'updated' as const, item: i }))]
  let note = 'Saved in My Day. Cadence is not connected, so it will go when you submit.', sent = false
  if (kind === 'plan') { note = 'Added to your plan in My Day. It goes to Cadence when you submit or save the day there.'; sent = true }
  else if (cad.ok) { onSend(); const r = await syncDay(day); sent = r.ok && !r.bad; note = !r.ok ? `Saved in My Day, but Cadence said: ${r.error ?? ''}` : r.bad ? `${r.bad} line(s) were refused by Cadence. Open My Day to see why.` : 'Saved in My Day and sent to Cadence.' }
  if (!(await saveDay(day))) return no('It could not be saved in My Day. Check that Cortex is running, then try again.')
  changed(date); return { ok: true, rows, note, sent, undo: () => undoLog(day, before, added) }
}
async function undoLog(day: Day, before: string, added: string[]): Promise<boolean> {
  const was = JSON.parse(before) as Item[]; day.items.forEach((i) => { if (added.includes(i.id)) { i.status = 'dropped'; i.dirty = !!i.cid } })
  const cad = await cadenceStatus(); if (cad.ok) await syncDay(day)
  const old = new Map(was.map((i) => [i.id, i])); day.items = day.items.filter((i) => !added.includes(i.id)).map((i) => old.get(i.id) ?? i)
  if (cad.ok) await syncDay(day); if (!(await saveDay(day))) return false
  changed(day.date); return true
}

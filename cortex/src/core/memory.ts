/** Notes and reminders you give Ask. Stored in this browser only (localStorage), shown in the Brief, reminders fire as a toast, a chime and (if allowed) a desktop notice. */
export interface Note { t: string; at: number; idea?: boolean }
export interface Reminder { id: string; at: number; t: string }
const load = <T,>(k: string): T[] => { try { return JSON.parse(localStorage.getItem(k) || '[]') as T[] } catch { return [] } }
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } ls.forEach((f) => f()) }
const ls = new Set<() => void>()
export const onMemory = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export const notes = (): Note[] => load<Note>('cortex.notes')
export const reminders = (): Reminder[] => load<Reminder>('cortex.rem').filter((r) => r.at > Date.now())
export const addNote = (t: string, idea = false) => save('cortex.notes', [...notes(), { t, at: Date.now(), ...(idea ? { idea } : {}) }].slice(-200))
export const forgetNote = (i: number) => save('cortex.notes', notes().filter((_, k) => k !== i))
export const forgetAll = () => save('cortex.notes', [])

/** Reminders whose time has come but that you have not answered yet (Done or Snooze). They stay stored, so they come back after a restart. */
export const dueReminders = (): Reminder[] => load<Reminder>('cortex.rem').filter((r) => r.at <= Date.now())
let fire: (r: Reminder) => void = () => {}
const stored = (id: string) => load<Reminder>('cortex.rem').some((x) => x.id === id)
const armed = new Set<string>()
const arm = (r: Reminder) => { if (armed.has(r.id)) return; armed.add(r.id); const d = r.at - Date.now(); if (d > 0) setTimeout(() => { if (stored(r.id)) fire(r) }, Math.min(d, 2147483000)) } // a cancelled reminder never fires; a fired one stays stored until answered
export function initReminders(onFire: (r: Reminder) => void) {
  fire = onFire; dueReminders().forEach((r) => fire(r)); reminders().forEach(arm)
  // the capture window saves straight into the same storage: pick up what it added
  addEventListener('storage', (e) => { if (e.key === 'cortex.rem') reminders().forEach(arm); if (e.key === 'cortex.rem' || e.key === 'cortex.notes') ls.forEach((f) => f()) })
}

/**
 * Reads a reminder the way people write it: "in 30 minutes to check PR 442", "30 min check PR", "in an hour", "at 4:30pm to call Dev",
 * "tomorrow at 10 to call", "on Friday 3pm", and with the time last ("to call Dev at 4pm"). Null if there is no time in it.
 */
export function parseRemind(text: string): Reminder | null {
  let s = text.trim().replace(/^remind(?: me)?\b\s*/i, ''); const now = Date.now(), DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
  const cut = (m: RegExpExecArray) => { s = (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() }
  const done = (at: number): Reminder | null => { const t = s.replace(/^(?:[,:-]\s*)?(?:to|that|about)\s+/i, '').replace(/[\s,]+$/, '').trim(); return t ? { id: 'r' + now + Math.random().toString(36).slice(2, 6), at, t } : null }
  const rel = /\bin\s+(an?|half an|\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|h|m|days?)\b/i.exec(s) ?? /^(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|h|m|days?)\b/i.exec(s)
  if (rel) { const n = /^half/i.test(rel[1]!) ? 0.5 : /^an?$/i.test(rel[1]!) ? 1 : parseFloat(rel[1]!), u = rel[2]!.toLowerCase(); cut(rel); return done(now + n * (u[0] === 'd' ? 864e5 : u[0] === 'h' ? 36e5 : u[0] === 's' ? 1000 : 60000)) }
  const day = /\b(?:(today|tomorrow)|(?:on |next |this )?(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?)\b/i.exec(s); if (day) cut(day)
  const clock = /\bat\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i.exec(s) ?? /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(s); if (clock) cut(clock)
  if (!day && !clock) return null
  let hr = clock ? +clock[1]! : 9; const mi = +(clock?.[2] ?? 0), ap = (clock?.[3] ?? '').toLowerCase(); if (hr > 23 || mi > 59) return null
  if (ap === 'pm' && hr < 12) hr += 12; if (ap === 'am' && hr === 12) hr = 0
  const d = new Date(); const off = !day || day[1]?.toLowerCase() === 'today' ? 0 : day[1] ? 1 : ((DAYS.indexOf(day[2]!.toLowerCase()) - d.getDay() + 7) % 7 || 7)
  if (clock && !ap && off > 0 && hr >= 1 && hr < 8) hr += 12 // "Friday at 4" means the afternoon
  d.setDate(d.getDate() + off); d.setHours(hr, mi, 0, 0)
  if (off === 0 && d.getTime() < now + 30000) { if (clock && !ap && hr < 12) d.setHours(hr + 12); if (d.getTime() < now + 30000) { if (day) return null; d.setDate(d.getDate() + 1) } }
  return done(d.getTime())
}
export function addReminder(r: Reminder) { save('cortex.rem', [...load<Reminder>('cortex.rem'), r]); arm(r) }
export const dropReminder = (id: string) => save('cortex.rem', load<Reminder>('cortex.rem').filter((x) => x.id !== id))

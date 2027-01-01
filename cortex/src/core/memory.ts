/**
 * What you ask Cortex to keep: reminders, notes and ideas. One list for every window (the app, the bar at the notch), kept in this browser and copied to ~/.cortex/kept.json (core/keep.ts).
 * A finished one is not thrown away: it is marked done and stays in the history for a month.
 */
export interface Note { t: string; at: number; idea?: boolean; pin?: boolean; done?: number }
export interface Reminder { id: string; at: number; t: string; done?: number }
const NOTES = 'cortex.notes', REM = 'cortex.rem', MONTH = 30 * 864e5
const load = <T,>(k: string): T[] => { try { const l = JSON.parse(localStorage.getItem(k) || '[]') as T[]; return Array.isArray(l) ? l : [] } catch { return [] } }
const ls = new Set<() => void>()
const tell = () => { ls.forEach((f) => f()); look() }
const save = <T extends { done?: number }>(k: string, v: T[]) => { try { localStorage.setItem(k, JSON.stringify(v.filter((x) => !x.done || Date.now() - x.done < MONTH).slice(-2000))) } catch { /* private mode */ } tell() }
export const onMemory = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
/** Everything, finished ones too: for the copy on disk, and to put back what you undo. */
export const everything = (): { notes: Note[]; rem: Reminder[] } => ({ notes: load<Note>(NOTES), rem: load<Reminder>(REM) })
export const putBack = (x: { notes: Note[]; rem: Reminder[] }) => { save(NOTES, x.notes); save(REM, x.rem) }

export const notes = (): Note[] => load<Note>(NOTES).filter((n) => !n.done)
export const addNote = (t: string, idea = false) => { const l = load<Note>(NOTES); save(NOTES, [...l, { t, at: Math.max(Date.now(), (l.at(-1)?.at ?? 0) + 1), ...(idea ? { idea } : {}) }]) } // the time is also its name, so no two share one
export const setNote = (at: number, p: Partial<Note>) => save(NOTES, load<Note>(NOTES).map((n) => (n.at === at ? { ...n, ...p } : n)))
export const dropNote = (at: number) => save(NOTES, load<Note>(NOTES).filter((n) => n.at !== at))
export const forgetNote = (i: number) => { const n = notes()[i]; if (n) dropNote(n.at) }
export const forgetAll = () => save(NOTES, [])

export const reminders = (): Reminder[] => load<Reminder>(REM).filter((r) => !r.done && r.at > Date.now())
/** Reminders whose time has come but that you have not answered yet (Done or Later). They stay, so they come back after a restart. */
export const dueReminders = (): Reminder[] => load<Reminder>(REM).filter((r) => !r.done && r.at <= Date.now())
export const addReminder = (r: Reminder) => save(REM, [...load<Reminder>(REM), r])
export const setReminder = (id: string, p: Partial<Reminder>) => save(REM, load<Reminder>(REM).map((r) => (r.id === id ? { ...r, ...p } : r)))
export const doneReminder = (id: string) => setReminder(id, { done: Date.now() })
export const dropReminder = (id: string) => save(REM, load<Reminder>(REM).filter((x) => x.id !== id))
/** The timer in the notch rings through a reminder; it is not one you wrote. */
export const isTimer = (r: Reminder) => /^r\d+t$/.test(r.id)
/** Later: in so many minutes, or 'tomorrow' (9 in the morning). */
export const laterAt = (v: string, now = new Date()): number => { if (v !== 'tomorrow') return now.getTime() + Number(v) * 60000; const d = new Date(now); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.getTime() }
/** The next one within a quarter of an hour: the notch counts down to it. */
export const soonest = (within = 15 * 60000): Reminder | undefined => reminders().filter((r) => !isTimer(r) && r.at - Date.now() <= within).sort((a, b) => a.at - b.at)[0]
/** "Today at 16:00", "Tomorrow at 10:00", "Friday 8 January at 9:00". */
export const whenTxt = (at: number, now = new Date()): string => { const d = new Date(at), t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), day = (n: number) => { const x = new Date(now); x.setDate(x.getDate() + n); return x.toDateString() === d.toDateString() }; return (day(0) ? 'Today' : day(1) ? 'Tomorrow' : day(-1) ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })) + ' at ' + t }

// ---- ringing. It rings when its time comes; not answered, again after 10 minutes and once more 20 minutes later; then it only waits, as a number on its icon
export const AGAIN = [10 * 60000, 20 * 60000]
let fire: ((r: Reminder, time: number) => void) | null = null, timer = 0
const rung = new Map<string, { n: number; next: number }>()
function look() {
  if (!fire) return; clearTimeout(timer); const now = Date.now(), due = dueReminders(), name = (r: Reminder) => r.id + '@' + r.at
  for (const k of [...rung.keys()]) if (!due.some((r) => name(r) === k)) rung.delete(k)
  for (const r of due) { const g = rung.get(name(r)); if (!g) { rung.set(name(r), { n: 1, next: now + AGAIN[0]! }); fire(r, 1) } else if (now >= g.next) { g.n++; g.next = AGAIN[g.n - 1] ? now + AGAIN[g.n - 1]! : Infinity; fire(r, g.n) } }
  // looked at often, not once at the exact minute: a computer that slept through the time still rings when it wakes
  const next = Math.min(...reminders().map((r) => r.at - Date.now()), 20000); timer = window.setTimeout(look, Math.max(50, next))
}
/** `onFire(reminder, time)`: time is 1 for the first ring, 2 and 3 when it was not answered. */
export function initReminders(onFire: (r: Reminder, time: number) => void) {
  fire = onFire; look()
  addEventListener('storage', (e) => { if (e.key === REM || e.key === NOTES) tell() }) // another window of Cortex changed them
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

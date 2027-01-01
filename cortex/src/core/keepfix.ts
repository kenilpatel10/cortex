import { hasCap } from './caps'
import { fixable, type FixAsk } from './fix'
import { postJson } from './http'
import { notes, parseRemind, reminders, setNote, setReminder, type Reminder } from './memory'

/** A note, an idea or a reminder is kept at once, as typed. Its spelling is put right when the correction comes, however long that takes, unless you changed or finished it meanwhile. */
const late = async (typed: string, still: () => boolean, put: (t: string) => void): Promise<void> => {
  if (!hasCap('claude') || !fixable(typed)) return
  const b: FixAsk = { text: typed, late: true }, r = await postJson('/api/fix', b).then((x) => x.json() as Promise<{ text?: string }>).catch(() => ({}) as { text?: string }), t = r.text?.trim()
  if (t && t !== typed && still()) put(t)
}
export const fixNote = (at: number | undefined, seen?: (t: string) => void): void => { const n = notes().find((x) => x.at === at); if (n) void late(n.t, () => notes().some((x) => x.at === n.at && x.t === n.t), (t) => { setNote(n.at, { t }); seen?.(t) }) }
/** `text` is the whole sentence: with "tomorow" put right the day may be another one, so the time is read again too. */
export const fixReminder = (id: string, text: string, seen?: (t: string, r: Reminder) => void): void => { const r = reminders().find((x) => x.id === id); if (r) void late(text, () => reminders().some((x) => x.id === id && x.t === r.t && x.at === r.at), (t) => { const n = parseRemind(t); if (n && n.at > Date.now()) { setReminder(id, { at: n.at, t: n.t }); seen?.(t, n) } }) }

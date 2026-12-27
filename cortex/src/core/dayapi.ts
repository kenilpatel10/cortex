import type { OrgSnapshot } from './models'
import { runJob } from './jobs'
import { HDR, postJson } from './http'

/** The day plan shared by My Day and the quick Log box: load, save, parse plain language, merge, and send to Cadence. */
export type Status = 'planned' | 'doing' | 'done' | 'dropped'
export interface Item { id: string; title: string; cat: string; h: number; status: Status; note?: string; ref?: string; cid?: string; carry?: string; dirty?: boolean; err?: string; unplanned?: boolean; act?: number; remindAt?: number; reminded?: boolean }
export interface Day { date: string; goal: string; items: Item[]; closed: boolean; summary?: string; syncedAt?: number; moved?: string[] }
export interface Parsed { id?: string; title: string; cat: string; h: number; status: 'planned' | 'doing' | 'done'; note?: string; unplanned?: boolean }

export const WORKDAY = 8
export { HDR }
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const uid = () => Math.random().toString(36).slice(2, 9)
export const fmt = (n: number) => (Math.round(n * 100) / 100).toString().replace(/\.0+$/, '') + 'h'
export const plannedHours = (d: Day) => d.items.filter((i) => i.status !== 'dropped').reduce((s, i) => s + i.h, 0)

/** The day as it is kept on this computer. Null when it could not be read: that is not an empty day, and nothing may be saved over it. */
export async function readDay(date: string): Promise<Day | null> {
  try { const r = await fetch('/api/day?date=' + date, { cache: 'no-store' }); if (!r.ok) return null; const d = (await r.json()) as Day; d.items ??= []; return d } catch { return null }
}
/** For screens that only show the day: an unreadable day shows as empty. Anything that saves afterwards must use readDay. */
export async function getDay(date: string): Promise<Day> { return (await readDay(date)) ?? { date, goal: '', items: [], closed: false } }
/** Keep a day under a date. True only when the bridge said it was written; never throws. */
export async function putDay(date: string, d: Day): Promise<boolean> { try { return (await postJson('/api/day?date=' + date, d)).ok } catch { return false } }
export const saveDay = (d: Day): Promise<boolean> => putDay(d.date, d)

/** Real tickets and PRs for the person, so "the collapse bug" can be matched to TFS-50595. */
export function knownWork(o: OrgSnapshot | null, meName?: string): { ref: string; title: string }[] {
  if (!o) return []
  const m = o.members.find((x) => x.id === o.me || x.name === o.me || x.name === meName), out: { ref: string; title: string }[] = []
  if (!m) return out
  o.items.filter((i) => i.assigneeId === m.id && !/done|closed|resolved/i.test(i.state)).slice(0, 25).forEach((i) => out.push({ ref: i.id, title: i.title }))
  o.prs.filter((p) => p.authorId === m.id || p.votes?.some((v) => v.name === m.name && v.vote === 0)).slice(0, 15).forEach((p) => out.push({ ref: 'PR ' + p.id, title: p.title }))
  return out
}

/** One thing with its time ("2h reviewed pr 722", "standup 30 min") is read here, with no AI. Null when it is more than that, or could be about a line already on the plan. */
export function plainLog(text: string, categories: string[], items: Item[]): Parsed[] | null {
  const t = text.trim(); if (t.length > 140 || /[\n,;]|\b(and|then|also|plus|but)\b/i.test(t)) return null
  const all = [...t.matchAll(/(?:^|\s)(?:for\s+|took\s+|[-–]\s*)?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)(?=\s|$)/gi)]; if (all.length !== 1) return null
  const m = all[0]!, h = Math.round((/^m/i.test(m[2]!) ? +m[1]! / 60 : +m[1]!) * 4) / 4; if (!(h >= 0.25 && h <= 12)) return null
  const title = (t.slice(0, m.index) + ' ' + t.slice(m.index! + m[0].length)).replace(/\s+/g, ' ').replace(/^[-:\s]+|[-:\s]+$/g, ''); if (title.length < 3) return null
  // without a ticket number, a line on the plan that shares a word may be the same work: the AI decides that
  const open = items.filter((i) => i.status !== 'dropped' && i.status !== 'done'), words = title.toLowerCase().match(/[a-z]{5,}/g) ?? []
  if (!/\d{4,6}/.test(title) && open.some((i) => words.some((w) => i.title.toLowerCase().includes(w)))) return null
  const pick = (re: RegExp) => categories.find((c) => re.test(c)), cat = (/review|\bpr\b/i.test(title) ? pick(/review/i) : /meet|call|stand ?up|sync|discuss/i.test(title) ? pick(/meet/i) : undefined) ?? pick(/develop/i) ?? categories[0] ?? 'Development'
  return [{ title: title[0]!.toUpperCase() + title.slice(1), cat, h, status: 'done' }]
}
export async function parseSay(text: string, ctx: { mode: 'day' | 'log'; date: string; categories: string[]; items: Item[]; known: { ref: string; title: string }[] }): Promise<{ ok: boolean; error?: string; goal?: string; items?: Parsed[] }> {
  if (ctx.mode === 'log') { const quick = plainLog(text, ctx.categories, ctx.items); if (quick) return { ok: true, items: quick } }
  try {
    return (await (await fetch('/api/day/parse', { method: 'POST', headers: HDR, body: JSON.stringify({ text, mode: ctx.mode, date: ctx.date, now: new Date().toString().slice(0, 21), categories: ctx.categories, known: ctx.known, items: ctx.items.filter((i) => i.status !== 'dropped').map(({ id, title, cat, h, status, ref, note, act }) => ({ id, title, cat, h, status, ref, note, act })) }) })).json()) as { ok: boolean; error?: string; goal?: string; items?: Parsed[] }
  } catch { return { ok: false, error: 'Could not reach the bridge.' } }
}

const nums = (t: string) => [...t.matchAll(/(\d{4,6})/g)].map((m) => m[1]!)
const mentions = (i: Item, ns: string[]) => { const hay = `${i.title} ${i.note ?? ''} ${i.ref ?? ''}`; return ns.some((n) => hay.includes(n)) }

/**
 * Merge parsed lines into a day. `replace` = a whole-day description (lines you did not mention go).
 * `log` = something already happened: if it is about a line already on the plan (same ticket number, or the assistant matched it) that line is
 * CLOSED with the actual hours (its estimate stays), instead of adding a second line.
 */
export function applyParsed(day: Day, parsed: Parsed[], opts: { replace: boolean; locked?: boolean; log?: boolean; text?: string }): { added: Item[]; changed: Item[]; closed: { item: Item; est: number }[] } {
  const old = new Map(day.items.map((i) => [i.id, i])), kept = new Set<string>(), next: Item[] = [], added: Item[] = [], changed: Item[] = [], closed: { item: Item; est: number }[] = []
  for (const n of parsed) {
    let o = n.id ? old.get(n.id) : undefined
    if (!o && opts.log) { const ns = nums(`${n.title} ${n.note ?? ''} ${opts.text ?? ''}`); if (ns.length) { const c = day.items.filter((i) => i.status !== 'dropped' && !kept.has(i.id) && mentions(i, ns)); const open = c.filter((i) => i.status !== 'done'); o = open.length === 1 ? open[0] : c.length === 1 ? c[0] : undefined } }
    if (o && opts.log) {
      kept.add(o.id); const wasDone = o.status === 'done', est = o.h
      const u: Item = { ...o, status: n.status === 'planned' ? o.status : n.status, act: n.status === 'done' ? n.h : o.act, note: [o.note, n.note].filter(Boolean).join(' · ') || undefined, dirty: true, err: undefined, unplanned: o.unplanned }
      next.push(u); changed.push(u); if (n.status === 'done' && !wasDone) closed.push({ item: u, est }); continue
    }
    if (o) { kept.add(o.id); const u = { ...o, title: n.title, cat: n.cat, h: n.h, status: n.status, note: n.note ?? o.note, dirty: true, err: undefined }; next.push(u); changed.push(u) }
    else { const a: Item = { id: uid(), title: n.title, cat: n.cat, h: n.h, act: n.status === 'done' ? n.h : undefined, status: n.status, note: n.note, dirty: true, unplanned: n.unplanned ?? (opts.locked || n.status === 'done' ? true : undefined) }; next.push(a); added.push(a) }
  }
  if (opts.replace) day.items.forEach((o) => { if (!kept.has(o.id) && (o.cid || o.status === 'dropped')) next.push({ ...o, status: 'dropped', dirty: !!o.cid }) })
  else day.items.forEach((o) => { if (!kept.has(o.id)) next.push(o) })
  day.items = next
  return { added, changed, closed }
}

/** The one way a day goes to Cadence: as a job, so it is listed and reported like every other thing Cortex does outside. Gives back what Cadence answered. */
export async function cadenceSend<T extends { ok: boolean; error?: string }>(payload: object): Promise<T> { const r = await runJob({ kind: 'day-sync', payload }, { drop: true }), a = r.job?.result as T | undefined; return a && (a.ok || a.error) ? a : ({ ok: false, error: r.why || 'Cadence did not accept it.' } as T) }
/** Send the day to Cadence. Applies the per-line results (ids, errors) back onto the day. Returns how many lines failed. */
export async function syncDay(day: Day, lock = false): Promise<{ ok: boolean; error?: string; bad: number; categories?: { id: string; name: string }[]; plan?: string }> {
  try {
    const r = (await cadenceSend<{ ok: boolean; error?: string }>({ date: day.date, goal: day.goal, lock, items: day.items.map(({ id, title, cat, h, status, note, cid, carry, unplanned, act }) => ({ id, title, cat, h, status, note, cid, carry, unplanned, act })) })) as { ok: boolean; error?: string; results?: { id: string; cid?: string | null; error?: string }[]; plan?: string; categories?: { id: string; name: string }[] }
    if (!r.ok) return { ok: false, error: r.error ?? 'Cadence did not accept it.', bad: 0 }
    let bad = 0
    for (const x of r.results ?? []) { const i = day.items.find((y) => y.id === x.id); if (!i) continue; if (x.error) { i.err = x.error; bad++ } else { i.err = undefined; i.dirty = false; i.carry = undefined; if (x.cid) i.cid = x.cid; else if (i.status === 'dropped') i.cid = undefined } }
    day.syncedAt = Date.now()
    return { ok: true, bad, categories: r.categories, plan: r.plan }
  } catch { return { ok: false, error: 'Could not reach the bridge.', bad: 0 } }
}

export const cadenceStatus = async (): Promise<{ configured: boolean; ok?: boolean; user?: string | null; categories?: { id: string; name: string }[]; error?: string; hint?: string }> => {
  try { return await (await fetch('/api/cadence/status')).json() } catch { return { configured: false, hint: 'The bridge is not running.' } }
}

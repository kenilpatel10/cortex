/** Water: glasses today, a goal, and a gentle nudge between set hours. Kept on this computer only. */
export interface Water { date: string; n: number; last: number; goal: number; from: number; to: number; every: number; on: boolean; hist: Record<string, number> }
const KEY = 'cortex.water', ls = new Set<() => void>()
const day = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const base = (): Water => ({ date: day(), n: 0, last: 0, goal: 8, from: 10, to: 19, every: 75, on: true, hist: {} })
export const water = (): Water => {
  let w = base(); try { w = { ...w, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { /* defaults */ }
  if (w.date !== day()) { const hist = { ...w.hist, [w.date]: w.n }; w = { ...w, date: day(), n: 0, last: 0, hist: Object.fromEntries(Object.entries(hist).sort().slice(-14)) } }
  return w
}
export const setWater = (p: Partial<Water>) => { try { localStorage.setItem(KEY, JSON.stringify({ ...water(), ...p })) } catch { /* private mode */ } ls.forEach((f) => f()) }
export const onWater = (f: () => void) => { ls.add(f) }
export const drink = (k = 1) => { const w = water(); setWater({ n: Math.max(0, w.n + k), last: k > 0 ? Date.now() : w.last }) }
let snoozed = 0
export const laterWater = () => { snoozed = Date.now() + 15 * 60000 }
/** Time for a nudge? Only inside your hours, below the goal, and `every` minutes after the last glass (or after the day's start). */
export const thirsty = (now = new Date(), w = water()): boolean => {
  if (!w.on || w.n >= w.goal || now.getTime() < snoozed) return false
  const a = new Date(now); a.setHours(w.from, 0, 0, 0); const b = new Date(now); b.setHours(w.to, 0, 0, 0)
  return now >= a && now < b && now.getTime() - Math.max(w.last, a.getTime()) >= (w.last ? w.every : Math.min(w.every, 20)) * 60000
}

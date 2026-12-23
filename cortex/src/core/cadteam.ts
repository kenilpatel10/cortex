import { ymd } from './dayapi'

/** Peers' Cadence days, read through the bridge with your own Cadence login (read only). A manager sees all members; a member sees only themself. */
export interface CTask { id: string; seq?: number; title: string; notes?: string; status: 'TODO' | 'IN_PROGRESS' | 'DONE' | string; est?: number | null; actual?: number | null; cat: string; unplanned: boolean }
export interface CUser { id: string; name: string; email?: string; team: string | null; tasks: CTask[]; readable: boolean; /** The signed-in manager: shown on their own laptop and in the Cast, not counted as a team member. */ self?: boolean }
export interface Team { ok: boolean; error?: string; manager?: boolean; role?: string; date?: string; users: CUser[] }
export interface Extra { standup: { submittedAt: string; items: { type: 'YESTERDAY' | 'TODAY' | 'BLOCKER'; text: string }[] } | null; overdue: { title: string; date: string; status: string; est?: number | null }[] }

export const WORK = 8
export async function loadTeam(date: string, fresh = false): Promise<Team> {
  try { const j = (await (await fetch(`/api/cadence/team?date=${date}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' })).json()) as Partial<Team> & { hint?: string }; return { ...j, ok: j.ok === true, error: j.error ?? j.hint, users: Array.isArray(j.users) ? j.users : [] } } catch { return { ok: false, error: 'Bridge not reachable', users: [] } }
}
export async function loadExtra(id: string, date: string): Promise<Extra | null> {
  try { const j = await (await fetch(`/api/cadence/user?id=${encodeURIComponent(id)}&date=${date}`, { cache: 'no-store' })).json(); return j.ok ? (j as Extra) : null } catch { return null }
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
/** Cortex people come from Azure names, Cadence has its own; match by full name, then by first + last name. */
export function findUser(t: Team, name: string): CUser | undefined {
  const a = norm(name), key = a.join(' ')
  return t.users.find((u) => norm(u.name).join(' ') === key) ?? t.users.find((u) => { const b = norm(u.name); return a.length > 0 && b.length > 0 && a[0] === b[0] && a[a.length - 1] === b[b.length - 1] }) ?? t.users.find((u) => { const b = norm(u.name); return b.length === 1 && a[0] === b[0] })
}
export interface Sum { planned: number; done: number; actual: number; open: number; unplanned: number; count: number; state: 'none' | 'light' | 'full' | 'over' }
export function sum(u: CUser): Sum {
  const planned = u.tasks.filter((t) => !t.unplanned).reduce((s, t) => s + (t.est ?? 0), 0), all = u.tasks.reduce((s, t) => s + (t.est ?? t.actual ?? 0), 0)
  const done = u.tasks.filter((t) => t.status === 'DONE').length, actual = u.tasks.reduce((s, t) => s + (t.status === 'DONE' ? t.actual ?? t.est ?? 0 : 0), 0)
  return { planned: all, done, actual, open: u.tasks.length - done, unplanned: u.tasks.filter((t) => t.unplanned).length, count: u.tasks.length, state: !u.tasks.length ? 'none' : planned > WORK + 0.01 || all > WORK + 0.01 ? 'over' : all >= WORK - 1 ? 'full' : 'light' }
}
export const fh = (n: number) => (Math.round(n * 100) / 100).toString().replace(/\.0+$/, '') + 'h'
export const today = () => ymd(new Date())

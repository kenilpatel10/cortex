import { getDay, ymd } from './dayapi'
import type { OrgSnapshot } from './models'

/** Counts of your own Claude use on this computer (see lead-hub/usage.mjs). */
export interface Usage { ok: boolean; error?: string; at: number; today: string; windowDays: number; h5: { out: number; replies: number }; days: Record<string, { out: number; in: number; cache: number; replies: number }>; models: Record<string, { out: number; replies: number }>; projects: Record<string, { out: number; replies: number }>; skills: [string, number][] }
export const loadUsage = async (): Promise<Usage | null> => { try { return (await (await fetch('/api/usage', { cache: 'no-store' })).json()) as Usage } catch { return null } }

export interface Idea { id: string; title: string; why: string; act: { kind: 'copy' | 'remind' | 'plan'; label: string; text: string } }
const HIDE = 'cortex.ideas.hidden'
export const hidden = (): string[] => { try { return JSON.parse(localStorage.getItem(HIDE) || '[]') as string[] } catch { return [] } }
export const hideIdea = (id: string) => { try { localStorage.setItem(HIDE, JSON.stringify([...new Set([...hidden(), id])].slice(-60))) } catch { /* private mode */ } }

/** Plain rules over real counts, so every suggestion can show its evidence. Nothing is set up until you press the button, and even then only a prompt, a reminder or a plan line. */
export async function ideas(o: OrgSnapshot, u: Usage | null): Promise<Idea[]> {
  const out: Idea[] = []
  for (const [k, n] of u?.skills ?? []) if (n >= 5 && out.length < 3) out.push({ id: 'skill:' + k, title: `Automate ${k}`, why: `You ran it ${n} times in the last ${u!.windowDays} days.`, act: { kind: 'copy', label: 'Copy setup prompt', text: `I run the "${k}" skill by hand about ${Math.round(n / (u!.windowDays / 7))} times a week. Look at how I use it and propose the simplest safe automation (a schedule, a hook, or one command that does the whole flow). Show me the plan before setting anything up.` } })
  // work that comes back in My Day
  const seen = new Map<string, { t: string; d: number }>(); let days = 0
  for (let i = 1; i <= 14; i++) { const d = new Date(); d.setDate(d.getDate() - i); if (d.getDay() % 6 === 0) continue; const day = await getDay(ymd(d)); const live = day.items.filter((x) => x.status !== 'dropped'); if (!live.length) continue; days++; for (const key of new Set(live.map((x) => x.title.toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(close|the|my|and|a)\b/g, '').replace(/\s+/g, ' ').trim()))) { const e = seen.get(key); seen.set(key, { t: e?.t ?? live.find((x) => x.title.toLowerCase().replace(/[^a-z ]/g, '').includes(key))?.title ?? key, d: (e?.d ?? 0) + 1 }) } }
  for (const [k, e] of seen) if (e.d >= 3) out.push({ id: 'plan:' + k, title: `“${e.t}” is on most of your days`, why: `Planned on ${e.d} of your last ${days} planned days.`, act: { kind: 'plan', label: 'Add it to today', text: e.t } })
  const ready = o.prs.filter((p) => p.status === 'healthy'), stale = o.prs.filter((p) => p.needsMe && p.status !== 'healthy' && p.ageDays >= 7)
  if (ready.length >= 3) out.push({ id: 'ready:' + ymd(new Date()), title: 'A daily merge check', why: `${ready.length} approved PRs are waiting to be merged.`, act: { kind: 'remind', label: 'Remind me tomorrow at 10', text: `tomorrow at 10 to merge approved PRs: ${ready.slice(0, 4).map((p) => '#' + p.id).join(', ')}` } })
  if (stale.length >= 3) out.push({ id: 'stale:' + ymd(new Date()), title: 'A review hour', why: `${stale.length} reviews have waited on you for a week or more. The oldest is ${Math.max(...stale.map((p) => p.ageDays))} days.`, act: { kind: 'plan', label: 'Plan 1 hour today', text: 'Review the oldest waiting PRs, 1 hour' } })
  const h = hidden(); return out.filter((x) => !h.includes(x.id))
}

/** Agent OS (the squad board): which tickets already have a squad task, adding one, and starting it. Through Agent OS's own API as you, once you have signed in; until then the list comes from the copy of its data on this computer. */
export interface AosTask { id: string | number; title: string; status: string; assignee?: string; updated?: number; awaiting?: boolean }
let map = new Map<string, AosTask>(), at = 0, ok = false, newest = 0, busy: Promise<void> | null = null, live = false
const ls = new Set<() => void>()
export const onAos = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
const STAGE: Record<string, string> = { backlog: 'Backlog', pmg_brief_review: 'PM brief review', feasibility_running: 'Requirement check running', feasibility_review: 'Requirement check review', cancelled: 'Cancelled', pmg_review: 'PM review', pmg_running: 'PM running', arch_review: 'Architect review', arch_running: 'Architect running', dev_running: 'Dev running', dev_review: 'Dev review', qa_review: 'QA review', qa_running: 'QA running', critic_running: 'Critic running', critic_review: 'Critic review', done: 'Done' }
export const stageText = (s: string) => STAGE[s] ?? s.replace(/_/g, ' ')
/** Refresh at most every 30 seconds. */
export function loadAos(force = false): Promise<void> {
  if (!force && Date.now() - at < 30000) return Promise.resolve()
  return (busy ??= (async () => {
    try { const j = (await (await fetch('/api/aos', { cache: 'no-store' })).json()) as { ok?: boolean; live?: boolean; newest?: number; added?: Record<string, AosTask> }; ok = !!j.ok && !!j.added; live = ok && !!j.live; newest = j.newest ?? 0; map = new Map(Object.entries(j.added ?? {})) } catch { ok = live = false }
    at = Date.now(); busy = null; ls.forEach((f) => f())
  })())
}
/** The squad task for a ticket, if one exists. */
export const aosOf = (ticketId: string): AosTask | undefined => map.get(String(ticketId))
/** False when the Agent OS data could not be read: then we cannot say whether a ticket is there or not. */
export const aosKnown = () => ok
/** When the newest squad task in our copy of the Agent OS data was last touched. An old date means the copy is behind the live board. */
export const aosNewest = () => newest
/** True when the list comes from the live board, not from the copy on this computer. */
export const aosIsLive = () => live
export interface AosReply { ok: boolean; existed?: boolean; signin?: boolean; noshell?: boolean; error?: string; url?: string; task?: AosTask }
export async function aosDo(b: { do: 'add'; ticket: string } | { do: 'start'; id: string } | { do: 'signin' | 'signout' }): Promise<AosReply> {
  try { const r = await fetch('/api/aos', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) }); return r.ok ? ((await r.json()) as AosReply) : { ok: false, error: r.status === 404 ? 'Restart Cortex to use this.' : 'The bridge answered ' + r.status } } catch { return { ok: false, error: 'The bridge is not reachable.' } }
}
let waiting: Promise<boolean> | null = null
/** Opens Agent OS's own sign-in page in a window and waits (up to four minutes) until you are in. */
export function aosSignIn(): Promise<boolean> {
  return (waiting ??= (async () => {
    const r = await aosDo({ do: 'signin' }); if (r.ok) for (let i = 0; i < 80; i++) { await new Promise((f) => setTimeout(f, 3000)); await loadAos(true); if (live) return true }
    return false
  })().finally(() => { waiting = null }))
}
/** Every ticket that has a squad task, newest change first. */
export const aosAll = (): [string, AosTask][] => [...map.entries()].sort((a, b) => (b[1].updated ?? 0) - (a[1].updated ?? 0))

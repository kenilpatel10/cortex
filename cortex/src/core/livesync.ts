/**
 * Real-time sync. Two things move at different speeds, so each is handled on its own:
 *  - Terminals and the Review Hub database: the bridge watches them and pushes an event (server-sent events) the moment they change.
 *  - Azure DevOps itself: Lead Review Hub owns the Azure token and syncs on its own timer. Cortex asks it to sync again while you are looking
 *    (every `autoSec`), and shows exactly how old the Azure data is, so a stale snapshot is never passed off as live.
 */
import { onEvent, onLine } from './events'

export interface Fresh { hubUp: boolean; direct?: boolean; running: boolean; phase: string | null; stream: 'live' | 'poll' | 'off'; lastTrigger: number }
export const fresh: Fresh = { hubUp: false, running: false, phase: null, stream: 'off', lastTrigger: 0 }
const ls = new Set<() => void>()
export const onFresh = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
const tell = () => ls.forEach((f) => f())
const visible = () => document.visibilityState === 'visible'

let refresh: (force: boolean) => Promise<void> = async () => {}, azureAge: () => number = () => 0, autoSec = 120

async function status() {
  try {
    const j = (await (await fetch('/api/azure/sync', { cache: 'no-store' })).json()) as { hubUp: boolean; direct?: boolean; status?: { running?: boolean; phase?: string | null } }
    const was = fresh.running; fresh.hubUp = !!j.hubUp; fresh.direct = !!j.direct; fresh.running = !!j.status?.running; fresh.phase = j.status?.phase ?? null; tell()
    if (was && !fresh.running) void refresh(true) // the sync just finished: pull the new data now
  } catch { fresh.hubUp = false; tell() }
}
/** Ask Lead Review Hub to sync with Azure now, then follow it until it finishes. */
export async function syncNow(): Promise<{ ok: boolean; why?: string }> {
  try {
    const j = (await (await fetch('/api/azure/sync', { method: 'POST', headers: { 'x-lead-hub': '1' } })).json()) as { hubUp: boolean; direct?: boolean; started?: boolean; why?: string }
    fresh.hubUp = !!j.hubUp; fresh.direct = !!j.direct; fresh.lastTrigger = Date.now(); fresh.running = !!j.started || fresh.running; tell()
    if (!j.hubUp) return { ok: false, why: j.direct ? j.why || 'Azure DevOps did not answer' : 'Lead Review Hub is not reachable (or needs you to sign in again)' }
    for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 2000)); await status(); if (!fresh.running) break }
    await refresh(true); return { ok: true }
  } catch { return { ok: false, why: 'Bridge not reachable' } }
}

export function startLiveSync(opts: { refresh: (force: boolean) => Promise<void>; azureAge: () => number; autoSec?: number }) {
  refresh = opts.refresh; azureAge = opts.azureAge; autoSec = opts.autoSec ?? 120
  let t = 0; const soon = () => { clearTimeout(t); t = window.setTimeout(() => void refresh(true), 400) }
  onLine(() => { fresh.stream = 'live'; tell() }, () => { fresh.stream = 'poll'; tell() })
  onEvent('azure', soon); onEvent('local', soon)
  setInterval(() => { if (visible()) void status() }, 15000); void status()
  setInterval(() => { tell(); if (visible() && fresh.hubUp && !fresh.running && azureAge() > autoSec * 1000 && Date.now() - fresh.lastTrigger > autoSec * 1000) void syncNow() }, 20000)
  addEventListener('visibilitychange', () => { if (visible()) { void refresh(true); void status() } }); addEventListener('focus', () => void refresh(true)); addEventListener('online', () => void refresh(true))
}

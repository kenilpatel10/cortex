import { desktop } from './notify'

/** Cortex on your screen: the state of the one task that may be using your screen, and the few things you can ask of it. DeskDive does the looking and clicking; the bridge (lead-hub/drive.mjs) plans and asks. */
export type ScreenMode = 'guide' | 'step' | 'drive'
export interface ScreenAsk { id: string; kind: 'allow' | 'ask' | 'paused' | 'yours'; text: string; why?: string; typed?: string }
export interface ScreenStep { text: string; state: 'done' | 'failed' | 'refused' | 'shown'; why?: string }
export interface ScreenPast { at: number; task: string; mode: ScreenMode; phase: string; say: string; took: number; looks: number; ms: number; steps: ScreenStep[] }
export interface ScreenState {
  phase: 'idle' | 'starting' | 'running' | 'waiting' | 'done' | 'stopped'; task: string; mode?: ScreenMode; steps: ScreenStep[]; say: string; error: string; ask: ScreenAsk | null; took: number
  live?: { mute: boolean; ear: 'on' | 'hear' | 'text' | 'off'; why: string; heard: string; used: boolean } | null
  desk: 'ok' | 'xorg' | 'missing'; show?: number; opt: { mode: ScreenMode; model: 'fast' | 'normal' | 'careful'; speak: boolean; notes: string }; history?: ScreenPast[]
}
let st: ScreenState | null = null; const ls = new Set<() => void>(); let old = false
export const screenState = () => st
export const screenOld = () => old
export const onScreen = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export const screenBusy = () => !!st && ['starting', 'running', 'waiting'].includes(st.phase)
const shell = () => (window as unknown as { cortexDesktop?: { aside?: () => void; show?: () => void } }).cortexDesktop
/** Bring Cortex back, on its Screen tab. */
const back = () => { shell()?.show?.(); dispatchEvent(new CustomEvent('cortex:hub', { detail: 'screen' })) }
const take = (j: ScreenState) => {
  if (st && j.show !== undefined && st.show !== undefined && j.show > st.show) back()
  const was = st; st = { ...j, history: j.history ?? was?.history }; ls.forEach((f) => f())
  if (!j.live && was && !was.live && ['starting', 'running', 'waiting'].includes(was.phase) && (j.phase === 'done' || j.phase === 'stopped')) { void pullScreen(); if (!document.hasFocus()) desktop({ id: 'screen' + Date.now(), at: Date.now(), type: 'screen', tone: j.phase === 'done' ? 'good' : 'warn', title: j.phase === 'done' ? 'Done on your screen' : 'Stopped', body: j.say && j.phase === 'done' ? j.say : j.error }) }
}
export async function pullScreen(): Promise<void> { try { const r = await fetch('/api/drive', { cache: 'no-store' }), j = (await r.json()) as ScreenState; old = !j.desk; if (j.desk) take(j); else ls.forEach((f) => f()) } catch { /* the bridge is away: keep what we had */ } }
export async function screenDo(b: object): Promise<string> {
  try { const r = await fetch('/api/drive', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) }), j = (await r.json()) as ScreenState & { ok: boolean; why?: string }; if (!j.ok) return j.why ?? 'That did not work.'; take(j); return '' } catch { return 'The Cortex bridge did not answer.' }
}
/** Live control on or off. Cortex steps aside, so your apps are in front. */
export async function liveScreen(on: boolean): Promise<string> { const w = await screenDo({ do: 'live', on }); if (!w && on) aside(); return w }
const aside = () => { if (document.hasFocus()) shell()?.aside?.() }
/** Start a task. Cortex steps aside first, so the app behind it is the one in front. */
export async function startScreen(task: string, from: 'you' | 'voice' = 'you', mode?: ScreenMode): Promise<string> {
  const w = await screenDo({ do: 'start', task, from, ...(mode ? { mode } : {}) }); if (!w) aside(); return w
}
export function startScreenState(): void {
  void pullScreen(); addEventListener('cortex:screen-stop', () => void screenDo({ do: 'stop' }))
  try { const es = new EventSource('/api/events'); es.addEventListener('drive', (e) => { try { take(JSON.parse((e as MessageEvent<string>).data) as ScreenState) } catch { /* next one */ } }); es.addEventListener('hello', () => void pullScreen()) } catch { /* the tab still pulls when opened */ }
}

// "My team": the people you lead, defined once (Setup → Alerts and my team) and kept by the service, so the desktop, the notch and the phone agree.
// Screens put these people first and can show only them; everybody else stays visible. The same list decides whose alerts reach you when "only my team" is on.
import { postJson } from './http'

export interface AlertKind { id: string; group: string; name: string; pr?: boolean }
export interface Alerts { ok: boolean; team: string[]; teamOnly: boolean; repos: string[]; off: string[]; kinds: AlertKind[]; me: string; known: { repos: { name: string; n: number }[]; people: { name: string; n: number }[]; /** the teams in Azure, with everyone in them */ teams?: { name: string; people: string[] }[] }; error?: string }
let team: string[] = []
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
/** Is this person on my team? Word order and a missing surname do not matter. */
export function isMine(name: string): boolean { const x = words(name); if (!x.length) return false; return team.some((t) => { const y = words(t), [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length > 0 && s.every((w) => l.includes(w)) }) }
export const hasTeam = () => team.length > 0
/** My team first, everyone else after, each part in the order it came. */
export function mineFirst<T>(list: T[], name: (x: T) => string): T[] { return team.length ? [...list.filter((x) => isMine(name(x))), ...list.filter((x) => !isMine(name(x)))] : list }
const told = (a: Alerts | null) => { if (!a?.ok) return a; const was = team.join('|'); team = a.team ?? []; if (was !== team.join('|')) dispatchEvent(new CustomEvent('cortex:team')); return a }
export async function pullAlerts(): Promise<Alerts | null> { try { return told((await (await fetch('/api/alerts', { cache: 'no-store', headers: { 'x-lead-hub': '1' } })).json()) as Alerts) } catch { return null } }
/** Save a change. The answer holds only the rules, so the lists of known people and repositories are kept from before. */
export async function saveAlerts(b: Partial<Pick<Alerts, 'team' | 'teamOnly' | 'repos' | 'off'>>, cur: Alerts): Promise<Alerts> { try { const j = (await (await postJson('/api/alerts', b)).json()) as Partial<Alerts>; return told({ ...cur, ...j, kinds: cur.kinds, known: cur.known, me: cur.me } as Alerts)! } catch { return { ...cur, ok: false, error: 'Cortex did not answer.' } } }

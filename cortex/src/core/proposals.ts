import { store } from './store'
import type { OrgSnapshot, WorkItem } from './models'

/** Every outward change is a Proposal first. This is also the audit trail: what was proposed, how it ended, when. */
export type ProposalKind = 'review-request' | 'assign' | 'state' | 'agent' | 'message'
export type ProposalStatus = 'applied' | 'copied' | 'sent' | 'failed' | 'dismissed'
export interface Proposal { id: string; at: number; kind: ProposalKind; title: string; detail: string; targetKind: 'pr' | 'item' | 'terminal' | 'member'; targetId: string; subjectId?: string; status: ProposalStatus; note?: string }

const KEY = 'cortex.audit.v1'
let log: Proposal[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') as Proposal[] } catch { return [] } })()
const ls = new Set<() => void>()
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(log.slice(0, 100))) } catch { /* private mode */ } ls.forEach((f) => f()) }

export const history = (): readonly Proposal[] => log
export const onHistory = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export function record(p: Omit<Proposal, 'id' | 'at'>): Proposal {
  const full = { ...p, id: crypto.randomUUID(), at: Date.now() }; log = [full, ...log].slice(0, 100); save(); return full
}

export const STATES = ['New', 'Active', 'Resolved', 'Closed'] as const

/** Sample data accepts changes locally so the flow can be tried; real data can only be proposed until a TFS token is connected. */
export const canApply = (o: OrgSnapshot) => o.source === 'mock'
export function applyItemPatch(id: string, patch: Partial<WorkItem>): boolean {
  const o = store.get('org'); if (!o || !canApply(o)) return false
  store.set('org', { ...o, items: o.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }); return true
}

/** The "do it yourself" text for a change we cannot write. */
export const itemChangeText = (it: WorkItem, who: string | undefined, state: string | undefined, assignee: string | undefined) =>
  `Please ${[assignee && assignee !== who ? `assign ${it.id} (${it.title.slice(0, 70)}) to ${assignee}` : '', state && state !== it.state ? `move ${it.id} to ${state}` : ''].filter(Boolean).join(' and ')}.`

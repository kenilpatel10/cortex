import { store, type Settings } from './store'

/**
 * What stands where. Every tool has one place: an icon of its own in the notch, a tab behind the notch's More icon, or nowhere. Every screen can be in the side bar, in the round menu, in both or in neither.
 * Chosen on the Settings page; the order there is the order on screen. Nothing is lost by taking it out: search (⌘K) and the keys still open it.
 */
export type At = 'notch' | 'more' | 'off'
export interface Tool { id: string; name: string; sub: string; icon: string; /** the places it can have */ can: At[]; at: At }
export const TOOLS: Tool[] = [
  { id: 'teams', name: 'Teams', sub: 'Chats and messages', icon: 'users', can: ['notch', 'more', 'off'], at: 'notch' },
  { id: 'ask', name: 'Ask Cortex', sub: 'Questions and requests', icon: 'message', can: ['notch', 'off'], at: 'notch' },
  { id: 'brief', name: 'Morning brief', sub: 'A tab inside Ask, or an icon of its own', icon: 'sparkles', can: ['notch', 'more'], at: 'more' },
  { id: 'talk', name: 'Talk', sub: 'Say it instead of typing', icon: 'mic', can: ['notch', 'off'], at: 'notch' },
  { id: 'kept', name: 'Notes and reminders', sub: 'What you asked Cortex to keep', icon: 'notes', can: ['notch', 'more', 'off'], at: 'notch' },
  { id: 'bell', name: 'Notifications', sub: 'What rang, and what you missed', icon: 'bell', can: ['notch', 'off'], at: 'notch' },
  { id: 'now', name: 'Now', sub: 'What is playing, timer, next reminder, water', icon: 'music', can: ['notch', 'more', 'off'], at: 'more' },
  { id: 'claude', name: 'Claude usage', sub: 'Plan limits and use', icon: 'gauge', can: ['notch', 'more', 'off'], at: 'more' },
  { id: 'ideas', name: 'Suggestions', sub: 'What Cortex could do for you', icon: 'idea', can: ['notch', 'more', 'off'], at: 'more' },
  { id: 'screen', name: 'DeskDive', sub: 'Work on your screen', icon: 'eye', can: ['notch', 'more', 'off'], at: 'more' },
]
export interface Spot { id: string; side: boolean; round: boolean }
const inOrder = <T extends { id: string }>(all: T[], saved: { id: string }[] | undefined): T[] => { if (!saved?.length) return all; const at = new Map(saved.map((x, i) => [x.id, i])); return all.map((x, i) => ({ x, k: at.get(x.id) ?? 1000 + i })).sort((a, b) => a.k - b.k).map((y) => y.x) }
/** The tools in your order, each with the place it has now. */
export const tools = (s: Settings = store.get('settings')): Tool[] => inOrder(TOOLS, s.tools).map((t) => { const at = s.tools?.find((x) => x.id === t.id)?.at as At | undefined; return { ...t, at: at && t.can.includes(at) ? at : t.at } })
/** The screens in your order. One that was switched off before this page existed (`hide`) is in neither place. */
export const spots = (ids: string[], s: Settings = store.get('settings')): Spot[] => inOrder(ids.map((id) => ({ id })), s.screens).map(({ id }) => { const x = s.screens?.find((y) => y.id === id), on = !(s.hide ?? []).includes(id); return x ? { id, side: x.side !== false, round: x.round !== false } : { id, side: on, round: on } })
/** What else the round menu can hold. */
export const EXTRA: [string, string, string][] = [['ask', 'Ask Cortex', 'message'], ['talk', 'Talk', 'mic'], ['search', 'Search', 'search'], ['settings', 'Settings', 'settings']]
export const extras = (s: Settings = store.get('settings')): string[] => s.roundMore ?? ['ask', 'search', 'settings']
/** The round menu opens with these. With the side bar off at least one stays on, so there is always a way around. */
export const roundBy = (s: Settings = store.get('settings')): { right: boolean; space: boolean } => { const r = { right: s.round?.right !== false, space: s.round?.space !== false }; if (s.bars === 'off' && !r.right && !r.space) r.right = true; return r }
/** Small things on screen that can be taken away: sync, feed, rail, handles, live. */
export const shownToo = (k: string, s: Settings = store.get('settings')): boolean => !(s.off ?? []).includes(k)
/** Move one id to the place of another position. */
export const moved = <T extends { id: string }>(l: T[], id: string, to: number): T[] => { const x = l.find((y) => y.id === id); if (!x) return l; const r = l.filter((y) => y !== x); r.splice(Math.max(0, Math.min(r.length, to)), 0, x); return r }

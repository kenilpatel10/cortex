import { store, type Settings } from './store'

/** Every choice about the Terminals screen, in one place. Chosen on the Settings page (Terminals) or on the screen itself; both write here, and the screen follows at once. */
export type DeckView = 'work' | 'map' | 'all' | 'lay'
export interface DeckSet {
  /** the tabs in your order, and which are there */ views: { id: DeckView; on: boolean }[]; /** what Terminals opens with */ first: 'last' | DeckView; /** the views that show the panel at the left */ list: DeckView[]
  /** the Workspace: the open board, or panes side by side */ work: 'board' | 'panes'; /** a plain scroll on the board and the Map */ scroll: 'move' | 'zoom'; size: 's' | 'm' | 'l'; /** how many tiles are connected at once */ live: number; mini: boolean; dots: boolean; font: number
  /** Map: quiet sessions shown in a project before the rest is folded; 0 shows all */ fold: number; brain: boolean
  /** Overview: robots, or what is on each screen */ look: 'bots' | 'screens'; big: 's' | 'm' | 'l'; /** also the ones with nothing to do */ rest: boolean
  /** what a new agent from the Add menu may do without asking. Only there: text you selected, and work started from Ask, go by Claude's own setting */ perm: 'bypass' | 'auto' | 'own'
}
export const VIEWS: [DeckView, string, string, string][] = [['work', 'Workspace', 'layers', 'Live terminals you place and work in'], ['map', 'Map', 'graph', 'Every project with its sessions around it'], ['all', 'Overview', 'grid', 'Who is working, waiting or finished, at a glance'], ['lay', 'Layouts', 'board', 'Ready arrangements for panes side by side']]
const USUAL: DeckSet = { views: VIEWS.map(([id]) => ({ id, on: true })), first: 'last', list: ['work'], work: 'board', scroll: 'move', size: 'm', live: 12, mini: true, dots: true, font: 13, fold: 6, brain: true, look: 'bots', big: 'm', rest: true, perm: 'bypass' }
export const TILES = { s: [640, 400], m: [820, 520], l: [1040, 660] } as const
/** The choices as they are now. What is missing or makes no sense is as in a new Cortex, and one view always stays. */
export function deckSet(s: Settings = store.get('settings')): DeckSet {
  const d = { ...USUAL, ...(s.deck ?? {}) }, known = (x: string): x is DeckView => VIEWS.some(([id]) => id === x), had = (d.views ?? []).filter((v) => known(v.id)), views = [...had, ...USUAL.views.filter((v) => !had.some((x) => x.id === v.id))]
  return { ...d, views: views.some((v) => v.on && v.id !== 'lay') ? views : views.map((v) => (v.id === 'work' ? { ...v, on: true } : v)), list: (d.list ?? []).filter(known) }
}
/** What one press on a control of the Settings page changes. Null when it may not: the last view cannot be switched off. */
export function deckPress(key: string, val: string, on: boolean, s: Settings = store.get('settings')): Partial<DeckSet> | null {
  const d = deckSet(s), [k, id] = key.split(':') as [string, DeckView | undefined]
  if (k === 'view') { const views = d.views.map((v) => (v.id === id ? { ...v, on } : v)); return views.some((v) => v.on && v.id !== 'lay') ? { views, ...(!on && d.first === id ? { first: 'last' as const } : {}) } : null }
  if (k === 'list') return { list: on ? [...d.list, id!] : d.list.filter((x) => x !== id) }
  if (['mini', 'dots', 'brain', 'rest'].includes(k)) return { [k]: on }; if (['live', 'fold', 'font'].includes(k)) return { [k]: Number(val) }
  return ['first', 'work', 'scroll', 'size', 'look', 'big', 'perm'].includes(k) ? { [k]: val } : null
}
export const saveDeck = (p: Partial<DeckSet>): void => { const s = store.get('settings'); store.set('settings', { ...s, deck: { ...s.deck, ...p } }) }

import type { ActivityEvent, OrgSnapshot } from './models'

export type ViewId = string
export interface Settings { view: ViewId; particles: number; anim: 'full' | 'reduced' | 'off'; accent: string; refreshSec: number; home?: '3d' | 'lean'; /** the notch bar and the navigation on the working screens: slide away. 'hover' (when not set): the navigation slides away on every screen; 'hide': only on the working screens; 'show': never */ bars?: 'hover' | 'hide' | 'show' | 'off'; /** the notch: 'hide' (when not set) slides away on the working screens, 'hover' on every screen, 'show' never */ top?: 'hide' | 'hover' | 'show'; /** where the navigation stands; right when not set */ side?: 'left' | 'right'; /** 3D screens switched off: not in the navigation, never drawn */ hide?: string[]; /** the colours: a base and an accent (core/theme.ts) */ theme?: string; tint?: string; /** the notch opens under the pointer, unless 'off' */ hover?: 'on' | 'off'; hoverMs?: 'quick' | 'normal' | 'slow'; /** what stands where (core/places.ts) */ tools?: { id: string; at: string }[]; screens?: { id: string; side: boolean; round: boolean }[]; round?: { right?: boolean; space?: boolean }; roundMore?: string[]; off?: string[]; /** the Terminals screen (core/deckset.ts) */ deck?: Partial<import('./deckset').DeckSet> }
export interface AppState {
  org: OrgSnapshot | null
  activity: ActivityEvent[]
  selection: { kind: 'team' | 'member' | 'pr' | 'item'; id: string } | null
  view: ViewId
  filters: { teamId?: string; q?: string }
  sync: { state: 'idle' | 'syncing' | 'ok' | 'error' | 'offline'; at: number; error?: string }
  settings: Settings
}

const KEY = 'cortex.settings.v1' // non-secret UI preferences only; credentials never go here
const defaults: Settings = { view: 'brain', particles: 0, anim: 'full', accent: '#6aa9ff', refreshSec: 60, home: '3d' }
function load(): Settings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return defaults }
}

type Listener<K extends keyof AppState> = (v: AppState[K], prev: AppState[K]) => void

/** One store. Slice subscriptions so views only re-run for what they read. */
class Store {
  private s: AppState = { org: null, activity: [], selection: null, view: 'brain', filters: {}, sync: { state: 'idle', at: 0 }, settings: load() }
  private ls = new Map<keyof AppState, Set<Listener<never>>>()
  constructor() { this.s.view = this.s.settings.view }
  get<K extends keyof AppState>(k: K): AppState[K] { return this.s[k] }
  set<K extends keyof AppState>(k: K, v: AppState[K]): void {
    const prev = this.s[k]; if (prev === v) return
    this.s[k] = v
    if (k === 'settings') { try { localStorage.setItem(KEY, JSON.stringify(v)) } catch { /* private mode */ } }
    this.ls.get(k)?.forEach((f) => (f as Listener<K>)(v, prev))
  }
  on<K extends keyof AppState>(k: K, f: Listener<K>): () => void {
    let set = this.ls.get(k); if (!set) this.ls.set(k, (set = new Set()))
    set.add(f as Listener<never>); return () => { set!.delete(f as Listener<never>) }
  }
}
export const store = new Store()

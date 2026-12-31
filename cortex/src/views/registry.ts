import type { ParticleEngine } from '../particles/engine'
import type { ShapeName } from '../particles/shapes'
import type { Role } from '../core/models'

export interface ViewCtx { root: HTMLElement; stage: HTMLElement; engine: ParticleEngine }
export interface ViewInstance { unmount(): void }
export interface ViewDef {
  id: string; name: string; icon: string
  /** Shape the shared particle system morphs to; null = particles hidden (Classic). */
  particleShape: ShapeName | null
  minGPU: 0 | 1 | 2
  supportsMobile: boolean
  roles: Role[]
  /** Programs this screen needs on the computer. When one is missing the screen is hidden from the dock (e.g. Terminals needs Hivemind). */
  needs?: ('hive' | 'claude')[]
  /** The view draws its own 3D scene (not the shared particle system). The particle canvas is hidden and paused. */
  own3d?: boolean
  /** Taken out of the navigation for now. Anything that still asks for it lands on the screen named here. */
  parked?: string
  /** Safety-net view (for example when WebGL is missing). Never shown in the dock. */
  fallback?: boolean
  mount(ctx: ViewCtx): ViewInstance
}

const defs = new Map<string, ViewDef>()
/** Adding a view = one register() call plus one component. */
export function register(v: ViewDef) { defs.set(v.id, v) }
export const views = () => [...defs.values()]
export const getView = (id: string) => defs.get(id)

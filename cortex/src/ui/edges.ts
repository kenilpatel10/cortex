import { store } from '../core/store'
import { h } from './dom'

/**
 * The working screens use the whole window: the bar at the notch and the navigation at the side slide out of it. On the other screens only the navigation does. They come back while the pointer is at that edge
 * (or on the small handle there, or when you tab to them). What opens from the notch (Ask, the bell, an alert) still comes out as before.
 */
const FULL = new Set(['terminals', 'reviews', 'triage', 'day', 'teamday', 'connected']), ZONE = 7
// never the bottom edge or a corner: those belong to the Mac (its Dock, its hot corners)
type Edge = 'top' | 'side'
const ATTR = { top: 'data-top', side: 'data-side-on' }
const root = document.documentElement, timer: Record<Edge, number> = { top: 0, side: 0 }, shown = (e: Edge) => root.hasAttribute(ATTR[e])
const set = (e: Edge, on: boolean) => { clearTimeout(timer[e]); timer[e] = 0; root.toggleAttribute(ATTR[e], on) }
const soon = (e: Edge, on: boolean, ms: number) => { clearTimeout(timer[e]); timer[e] = window.setTimeout(() => set(e, on), ms) }
/** The navigation stands at the right, or at the left if you prefer. */
const right = () => store.get('settings').side !== 'left'
let id = ''
export function fullFor(view = id): void {

  const b = store.get('settings').bars ?? 'hover', t = store.get('settings').top ?? 'hide', work = FULL.has(view), on = work && t !== 'show', away = on || t === 'hover', nav = b === 'hover' || b === 'off' || (work && b === 'hide')
  root.dataset.side = right() ? 'right' : 'left'; id = view; const wasTop = root.hasAttribute('data-topaway'), wasNav = root.hasAttribute('data-nav'), wasFull = root.hasAttribute('data-full')
  root.toggleAttribute('data-full', on); root.toggleAttribute('data-topaway', away); root.toggleAttribute('data-nav', nav); root.toggleAttribute('data-nonav', b === 'off')
  // you see where they go
  if (!away) set('top', false); else if (!wasTop) { set('top', true); soon('top', false, 2200) }
  if (!nav || b === 'off') set('side', false); else if (!wasNav || (on && !wasFull)) { set('side', true); soon('side', false, 2200) }
}
export function mountEdges(app: HTMLElement): void {
  for (const e of ['top', 'side'] as const) { const b = h('button', 'edge ' + e); b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); b.onclick = () => set(e, true); app.append(b) }
  // how far from the edge the pointer may go before the bar leaves again
  const over = (e: Edge, x: number, y: number) => (e === 'top' ? y < 64 : (right() ? innerWidth - x : x) < 96), at = (e: Edge, x: number, y: number) => (e === 'top' ? y < ZONE && Math.abs(x - innerWidth / 2) < 260 : (right() ? innerWidth - 1 - x : x) < ZONE && Math.abs(y - innerHeight / 2) < 230)
  addEventListener('pointermove', (p) => {
    for (const e of ['top', 'side'] as const) { if (!root.hasAttribute(e === 'top' ? 'data-topaway' : 'data-nav') || (e === 'side' && root.hasAttribute('data-nonav'))) continue; if (shown(e)) { if (over(e, p.clientX, p.clientY)) { clearTimeout(timer[e]); timer[e] = 0 } else if (!timer[e]) soon(e, false, 350) } else if (!p.buttons && at(e, p.clientX, p.clientY)) { if (!timer[e]) soon(e, true, e === 'side' ? 140 : 90) } else if (timer[e]) { clearTimeout(timer[e]); timer[e] = 0 } }
  }, { capture: true, passive: true })
  // going through the page with Tab brings a bar out while the focus is in it
  addEventListener('keyup', (k) => { if (k.key !== 'Tab') return; const f = document.activeElement; for (const [e, q] of [['top', '.topact,.sync'], ['side', '.dock']] as const) { if (f?.closest(q)) set(e, true); else if (shown(e)) soon(e, false, 350) } })
  root.addEventListener('pointerleave', () => { for (const e of ['top', 'side'] as const) if (shown(e)) soon(e, false, 900); else if (timer[e]) { clearTimeout(timer[e]); timer[e] = 0 } })
}

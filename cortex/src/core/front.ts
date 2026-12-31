// Cortex rests when you are not in it. A few seconds after its window stops being the one in front, everything that moves by itself is held:
// the 3D scenes, the particles, the water, the loaders and the styled animations. Data keeps arriving and the screen keeps updating; it only stops
// redrawing 60 times a second for nobody, which was most of what Cortex cost the battery. The moment you come back, it all moves again.
const REST_AFTER = 3000, DRIP = 1000
let away = false, restT = 0, dripT = 0, seq = 0
const held = new Map<number, FrameRequestCallback>(), subs = new Set<(away: boolean) => void>()
export const isAway = () => away
export function onFront(f: (away: boolean) => void): () => void { subs.add(f); return () => subs.delete(f) }

export function mountFront(): void {
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window)
  // while resting, a frame that is asked for is kept and handed out about once a second: a loop crawls instead of spinning, and a one-off (opening a panel) still happens
  const drip = () => { if (!held.size) return; const q = [...held.values()]; held.clear(); raf((t) => { for (const f of q) f(t) }) }
  window.requestAnimationFrame = (f) => { if (!away) return raf(f); const id = -(++seq); held.set(id, f); return id }
  window.cancelAnimationFrame = (id) => { if (id < 0) held.delete(id); else caf(id) }
  const set = (v: boolean) => {
    if (away === v) return; away = v; document.documentElement.classList.toggle('away', v); clearInterval(dripT)
    if (v) dripT = window.setInterval(drip, DRIP); else drip()
    for (const f of subs) f(v)
  }
  addEventListener('blur', () => { clearTimeout(restT); restT = window.setTimeout(() => set(true), REST_AFTER) })
  addEventListener('focus', () => { clearTimeout(restT); set(false) })
  // any use of the window counts as being in it, also when the system did not hand it the keyboard (a click on a second screen, a scroll)
  for (const ev of ['pointerdown', 'wheel', 'keydown'] as const) addEventListener(ev, () => { if (away) { set(false); if (!document.hasFocus()) { clearTimeout(restT); restT = window.setTimeout(() => set(true), REST_AFTER * 4) } } }, { capture: true, passive: true })
  if (!document.hasFocus()) restT = window.setTimeout(() => set(true), REST_AFTER)
}

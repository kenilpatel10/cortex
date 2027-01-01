import type { Terminal } from '@xterm/xterm'

const MAC = /mac/i.test(navigator.platform)
/**
 * Selecting in a terminal whose program uses the mouse itself (Claude does). Left alone, every drag goes to the program and nothing is selected.
 * Here a drag, a double click and a Shift selection are yours; a plain click and the wheel still go to the program, and so does a drag with Option (Alt) held.
 * What you selected also stays selected until you click or type: a program that follows the pointer would otherwise wipe it at once.
 */
export function grab(wrap: HTMLElement, t: Terminal): () => void {
  let pass = false, pend: MouseEvent | null = null, anchor: { x: number; y: number; top: number } | null = null, held: { x: number; y: number; n: number; text: string } | null = null, back = false
  const busy = () => t.modes.mouseTrackingMode !== 'none', far = (a: MouseEvent, b: { x: number; y: number }) => Math.hypot(a.clientX - b.x, a.clientY - b.y) > 4
  const say = (to: EventTarget, type: string, e: MouseEvent, o: MouseEventInit = {}) => { pass = true; try { to.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, detail: e.detail, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, button: 0, buttons: type === 'mouseup' ? 0 : 1, ...o })) } finally { pass = false } }
  // the key that makes the terminal select although a program holds the mouse
  const mine = (e: MouseEvent, o: MouseEventInit = {}) => say(e.target ?? wrap, 'mousedown', e, { altKey: MAC, shiftKey: !MAC, ...o })
  const stop = (e: Event) => { e.stopImmediatePropagation(); e.preventDefault() }
  const down = (e: MouseEvent) => {
    if (pass || e.button !== 0) return; const was = held; held = null
    if (!busy()) { if (!e.shiftKey) anchor = { x: e.clientX, y: e.clientY, top: t.buffer.active.viewportY }; return }
    stop(e); t.focus()
    if (e.altKey) { say(e.target ?? wrap, 'mousedown', e); return }
    if (e.shiftKey && was && anchor && anchor.top === t.buffer.active.viewportY) { mine(e, { clientX: anchor.x, clientY: anchor.y, detail: 1 }); say(document, 'mousemove', e); return }
    anchor = { x: e.clientX, y: e.clientY, top: t.buffer.active.viewportY }; if (e.detail > 1) { mine(e); return }
    t.clearSelection(); pend = e
  }
  const move = (e: MouseEvent) => {
    if (pass) return
    if (pend) { if (!(e.buttons & 1)) { pend = null; return } if (!far(e, { x: pend.clientX, y: pend.clientY })) { stop(e); return } const p = pend; pend = null; mine(p); return }
    if (held && !e.buttons && busy() && wrap.contains(e.target as Node)) e.stopImmediatePropagation() // the program would answer this, and the answer wipes the selection
  }
  const keep = () => { const p = t.getSelectionPosition(), text = t.getSelection(); held = p && text ? { x: p.start.x, y: p.start.y, n: (p.end.y - p.start.y) * t.cols + p.end.x - p.start.x, text } : null }
  const up = (e: MouseEvent) => {
    if (pass || e.button !== 0) return
    if (pend) { const p = pend; pend = null; say(p.target ?? wrap, 'mousedown', p, { shiftKey: p.shiftKey }); say(p.target ?? wrap, 'mouseup', e); return }
    if (wrap.contains(e.target as Node) || t.hasSelection()) window.setTimeout(keep, 0)
  }
  // typing lets go; Shift, Command and the like alone do not
  const key = (e: KeyboardEvent) => { if (!/^(Shift|Meta|Control|Alt|CapsLock)$/.test(e.key) && !e.metaKey) held = null }
  const ch = t.onSelectionChange(() => {
    if (!held || back || t.hasSelection()) return; const h = held
    queueMicrotask(() => { if (held !== h || t.hasSelection()) return; back = true; t.select(h.x, h.y, h.n); if (t.getSelection() !== h.text) { t.clearSelection(); held = null } back = false }) // other text stands there now: nothing to keep
  })
  wrap.addEventListener('mousedown', down, true); addEventListener('mousemove', move, true); addEventListener('mouseup', up, true); wrap.addEventListener('keydown', key, true)
  return () => { ch.dispose(); removeEventListener('mousemove', move, true); removeEventListener('mouseup', up, true) }
}

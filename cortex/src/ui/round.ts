import { extras, EXTRA, roundBy, spots } from '../core/places'
import { getView } from '../views/registry'
import { esc, h, icon } from './dom'
import { li } from './lucide'

/**
 * The round menu: the navigation at the pointer, wherever it is. Right-click or press Space (while you are not typing).
 * Point in a direction and click, or keep the button or the key held, move and let go. Arrows and Enter, or the numbers, work too. Shift + right-click is left to the page.
 */
interface It { id: string; name: string; ic: string; run: () => void; on: boolean }
export function mountRound(app: HTMLElement, o: { screens: () => string[]; cur: () => string; go: (id: string) => void }): void {
  const el = h('div', 'rnd'); el.hidden = true; el.tabIndex = -1; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', 'Go to'); app.append(el)
  let its: It[] = [], sel = -1, cx = 0, cy = 0, px = innerWidth / 2, py = innerHeight / 2, sx = 0, sy = 0, at = 0, held: 'right' | 'space' | '' = '', back: HTMLElement | null = null
  const DO: Record<string, () => void> = { ask: () => document.querySelector<HTMLElement>('.isl [data-open=ask]')?.click(), talk: () => dispatchEvent(new CustomEvent('cortex:talk')), search: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true })), settings: () => dispatchEvent(new CustomEvent('cortex:prefs')) }
  const list = (): It[] => { const ok = new Set(o.screens()); return [...spots(o.screens()).filter((s) => s.round && ok.has(s.id)).map((s) => { const b = document.querySelector<HTMLElement>(`.dock button[data-v="${s.id}"]`); return { id: s.id, name: b?.getAttribute('aria-label') ?? getView(s.id)?.name ?? s.id, ic: s.id === 'brain' && b?.getAttribute('aria-label') === 'Home' ? 'grid' : getView(s.id)?.icon ?? 'grid', run: () => o.go(s.id), on: s.id === o.cur() } }), ...EXTRA.filter(([id]) => extras().includes(id)).map(([id, name, ic]) => ({ id, name, ic, run: DO[id]!, on: false }))] }
  const pick = (i: number) => { if (i === sel) return; sel = i; el.querySelectorAll<HTMLElement>('.rit').forEach((b, k) => b.classList.toggle('sel', k === i)); const c = el.querySelector<HTMLElement>('.rmid'); if (c) c.innerHTML = i < 0 ? li('x', 18) : `<b>${esc(its[i]!.name)}</b>` ; el.style.setProperty('--ra', String(i < 0 ? 0 : (i / its.length) * 360)); el.classList.toggle('aim', i >= 0) }
  const close = (run?: It) => { if (el.hidden) return; el.hidden = true; held = ''; const b = back; back = null; if (run) run.run(); else if (b?.isConnected) b.focus({ preventScroll: true }) }
  const aim = (x: number, y: number) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy); if (d < 36) return pick(-1); const a = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360; pick(Math.round(a / (360 / its.length)) % its.length) }
  const open = (x: number, y: number, by: 'right' | 'space') => {
    its = list(); if (!its.length) return; if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) back = document.activeElement
    const R = Math.max(98, (its.length * 62) / (2 * Math.PI)), m = R + 44; cx = Math.max(m, Math.min(innerWidth - m, x)); cy = Math.max(m, Math.min(innerHeight - m, y)); sx = x; sy = y; at = Date.now(); held = by; sel = -2
    el.innerHTML = `<div class="rring" style="left:${cx}px;top:${cy}px;--R:${R}px;--seg:${360 / its.length}deg"><i class="rbg"></i><i class="rwed"></i>${its.map((t, i) => { const a = (i / its.length) * 2 * Math.PI; return `<button class="rit${t.on ? ' on' : ''}" role="menuitem" tabindex="-1" aria-label="${esc(t.name)}" style="--x:${(Math.sin(a) * R).toFixed(1)}px;--y:${(-Math.cos(a) * R).toFixed(1)}px;--i:${i}">${icon(t.ic)}</button>` }).join('')}<div class="rmid"></div></div>`
    el.hidden = false; pick(-1); el.focus({ preventScroll: true })
  }
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.matches('input,textarea,select'))
  const busy = () => document.body.classList.contains('intro') || !!document.querySelector('.setov:not([hidden]),.pback:not([hidden]),.hback:not([hidden])')
  addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; if (!el.hidden) aim(px, py) }, { capture: true, passive: true })
  addEventListener('contextmenu', (e) => {
    const t = e.target as HTMLElement; if (!el.hidden) { e.preventDefault(); return } if (e.shiftKey || !roundBy().right || busy() || (typing(t) && !t.closest('.xterm'))) return
    e.preventDefault(); e.stopPropagation(); open(e.clientX, e.clientY, 'right')
  }, true)
  // the press that opens it is not a press on the scene behind (the 3D screens take any button as a click)
  const mine = (e: PointerEvent) => e.button === 2 && !e.shiftKey && roundBy().right && !busy() && !(e.target as HTMLElement).closest?.('.xterm')
  addEventListener('pointerdown', (e) => { if (mine(e)) e.stopPropagation() }, true)
  const far = () => Math.hypot(px - sx, py - sy) > 26
  addEventListener('pointerup', (e) => { if (!el.hidden && held === 'right' && e.button === 2) { held = ''; px = e.clientX; py = e.clientY; aim(px, py); if (far() && sel >= 0) close(its[sel]); e.stopPropagation() } else if (mine(e)) e.stopPropagation() }, true)
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); aim(e.clientX, e.clientY); const d = Math.hypot(e.clientX - cx, e.clientY - cy), R = parseFloat(el.querySelector<HTMLElement>('.rring')!.style.getPropertyValue('--R')); close(sel >= 0 && d < R + 70 ? its[sel] : undefined) })
  addEventListener('keydown', (e) => {
    if (!el.hidden) {
      e.stopPropagation(); e.preventDefault(); const n = its.length
      if (e.key === 'Escape') close(); else if (e.key === ' ') { if (!e.repeat) close(sel >= 0 ? its[sel] : undefined) } else if (e.key === 'Enter') close(sel >= 0 ? its[sel] : undefined)
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) pick(sel < 0 ? 0 : (sel + 1) % n); else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'Tab') pick(sel < 0 ? n - 1 : (sel + n - 1) % n); else if (+e.key >= 1 && +e.key <= n) close(its[+e.key - 1])
      return
    }
    const t = e.target as HTMLElement; if (e.key !== ' ' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !roundBy().space || typing(t) || busy() || t.closest?.('button,a,summary,video,[role=button],[role=switch],[role=menuitem]')) return
    e.preventDefault(); e.stopPropagation(); open(px, py, 'space')
  }, true)
  addEventListener('keyup', (e) => { if (!el.hidden && held === 'space' && e.key === ' ') { held = ''; if (Date.now() - at > 220 && far() && sel >= 0) close(its[sel]) } }, true)
  addEventListener('blur', () => close()); addEventListener('resize', () => close())
  addEventListener('cortex:round', () => open(innerWidth / 2, innerHeight / 2, 'space'))
}

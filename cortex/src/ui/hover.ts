import { store } from '../core/store'
import { close as closeAsk, open as openAsk } from './assistant'

/**
 * The notch opens under the pointer. Rest on an icon and its panel comes out; move along the icons and it changes; move away and it goes back in.
 * A click (on the icon or in the panel) keeps it open, exactly as before. The microphone never starts by itself, and the keyboard stays where it was until you click.
 */
type Kind = 'brief' | 'ask' | 'now' | 'teams' | 'bell'
export const HOVER_MS = { quick: 90, normal: 200, slow: 450 } as const
const kindOf = (b: HTMLElement): Kind | null => (b.dataset.open as Kind | undefined) ?? (b.dataset.hubtab === 'teams' ? 'teams' : b.dataset.hub !== undefined ? 'now' : b.dataset.bell !== undefined ? 'bell' : null)
const PANEL: Record<Kind, string> = { brief: '.asst', ask: '.asst', now: '.hubp', teams: '.hubp', bell: '.npanel' }
export function mountHover(): void {
  const bar = document.querySelector<HTMLElement>('.topact.isl')!; let peek: Kind | null = null, wait = 0, leave = 0, over: HTMLElement | null = null
  const on = () => store.get('settings').hover !== 'off', panel = () => (peek ? document.querySelector<HTMLElement>(PANEL[peek] + ':not([hidden])') : null)
  const mark = () => bar.querySelectorAll<HTMLElement>('button').forEach((b) => b.toggleAttribute('data-peek', !!peek && kindOf(b) === peek))
  const shut = (but = '') => { if (but !== '.asst') { if (document.querySelector('.asst:not([hidden])')) closeAsk() } for (const q of ['.hubp', '.npanel']) if (q !== but) { const e = document.querySelector<HTMLElement>(q); if (e) e.hidden = true } }
  const end = () => { clearTimeout(leave); leave = 0; if (!peek) return; shut(); peek = null; mark() }
  /** It stays now: you clicked in it. */
  const pin = () => { clearTimeout(leave); leave = 0; peek = null; mark() }
  const show = (k: Kind) => {
    // something you opened yourself, or are being told, is not pushed aside by a passing pointer
    if (!peek && document.querySelector('.vox,.hubp:not([hidden]),.npanel:not([hidden]),.asst:not([hidden]),.wisle.open,.setov:not([hidden])')) return
    shut(PANEL[k]); peek = k; mark()
    if (k === 'brief' || k === 'ask') openAsk(k, true); else if (k === 'bell') dispatchEvent(new CustomEvent('cortex:bell')); else dispatchEvent(new CustomEvent('cortex:hub', { detail: k }))
  }
  bar.addEventListener('pointerover', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (b === over) return; over = b; clearTimeout(wait); if (!b || !on() || e.pointerType === 'touch' || e.buttons) return
    const k = kindOf(b); if (!k || k === peek) return; wait = window.setTimeout(() => { if (over === b) show(k) }, peek ? 110 : HOVER_MS[store.get('settings').hoverMs ?? 'normal'])
  })
  bar.addEventListener('pointerleave', () => { over = null; clearTimeout(wait) })
  // clicking the icon whose panel is already out keeps it, instead of closing it again
  document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest?.<HTMLElement>('.topact.isl button'); if (!b) return; clearTimeout(wait); const k = kindOf(b); if (peek && k === peek) { e.stopPropagation(); e.preventDefault(); pin(); if (k === 'ask') document.querySelector<HTMLInputElement>('.askform input')?.focus() } else if (peek) { shut(); pin() } }, true)
  document.addEventListener('pointerdown', (e) => { const p = panel(); if (p && e.composedPath().includes(p)) pin() }, true)
  document.addEventListener('focusin', (e) => { const p = panel(); if (p?.contains(e.target as Node)) pin() })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && peek) { e.stopPropagation(); end() } }, true)
  addEventListener('pointermove', (e) => {
    if (!peek) return; const p = panel(); if (!p) { if (!leave) leave = window.setTimeout(() => { leave = 0; if (!panel()) pin() }, 300); return } // it was closed in another way
    const r = p.getBoundingClientRect(), m = 16, inside = e.clientX > r.left - m && e.clientX < r.right + m && e.clientY < r.bottom + m
    if (inside) { clearTimeout(leave); leave = 0 } else if (!leave) leave = window.setTimeout(end, 340)
  }, { passive: true })
  document.documentElement.addEventListener('pointerleave', (e) => { if (peek && e.clientY > 4 && !leave) leave = window.setTimeout(end, 700) })
}

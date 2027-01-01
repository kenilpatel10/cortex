import { store } from '../core/store'
/**
 * The island. One black shape hangs from the top edge and everything that opens from the notch lives inside it: Brief and Ask, the bell, the live panel,
 * alerts, reminders, voice and the water reminder. The shape follows whichever is open with a real spring, so going from one to another stretches and settles instead of closing and opening.
 */
// what you opened yourself comes first; alerts, water and reminders wait behind it and return when you close it
const ORDER = ['.vox', '.hubp:not([hidden])', '.npanel:not([hidden])', '.asst:not([hidden])', '.notch.show:not(.measure)', '.wisle.open', '.rems:not(:empty)']
/** Is a panel open that should not be interrupted? */
export const isleBusy = () => !!document.querySelector('.vox,.hubp:not([hidden]),.npanel:not([hidden]),.asst:not([hidden])')
export function mountIsle(app: HTMLElement): void {
  const el = document.createElement('div'); el.className = 'isle'; el.setAttribute('aria-hidden', 'true'); app.prepend(el)
  const bar = document.querySelector<HTMLElement>('.topact.isl')!
  const s = { w: 240, h: 40, r: 24 }, v = { w: 0, h: 0, r: 0 }; let raf = 0, last = 0, cur: HTMLElement | null = null, watched: HTMLElement | null = null, first = true
  const find = () => { for (const q of ORDER) { const e = document.querySelector<HTMLElement>(q); if (e) return e } return null }
  const paint = () => {
    el.style.width = s.w + 'px'; el.style.height = s.h + 'px'; el.style.borderRadius = `0 0 ${s.r}px ${s.r}px`
    if (cur) { const x = (cur.offsetWidth - s.w) / 2, y = cur.offsetHeight - s.h; cur.style.clipPath = Math.abs(x) < 0.6 && Math.abs(y) < 0.6 ? '' : `inset(0 ${x}px ${y}px ${x}px round 0 0 ${s.r}px ${s.r}px)` }
  }
  const tick = (now: number) => {
    raf = 0; const t = cur ?? bar, to = { w: t.offsetWidth, h: t.offsetHeight, r: cur ? (cur.offsetHeight < 90 ? 28 : 36) : 24 }
    const still = first || store.get('settings').anim === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches; first = false
    if (still) { Object.assign(s, to); Object.assign(v, { w: 0, h: 0, r: 0 }); return paint() }
    let dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now
    const k = cur ? 158 : 210, c = cur ? 18.2 : 25 // opening overshoots a little; closing settles without a bounce
    while (dt > 0) { const d = Math.min(dt, 1 / 120); for (const q of ['w', 'h', 'r'] as const) { v[q] += ((to[q] - s[q]) * k - v[q] * c) * d; s[q] += v[q] * d } dt -= d }
    const done = (['w', 'h', 'r'] as const).every((q) => Math.abs(to[q] - s[q]) < 0.3 && Math.abs(v[q]) < 4); if (done) { Object.assign(s, to); Object.assign(v, { w: 0, h: 0, r: 0 }); last = 0 }
    paint(); if (!done) raf = requestAnimationFrame(tick)
  }
  const go = () => {
    const n = find(); for (const q of ORDER) document.querySelectorAll(q).forEach((e) => { if (e.classList.contains('isoff') !== (e !== n)) e.classList.toggle('isoff', e !== n) })
    if (n !== cur) { if (cur) cur.style.clipPath = ''; const from = cur; cur = n; if (n) { n.classList.remove('isin'); void n.offsetWidth; n.classList.add('isin'); if (from) n.classList.add('isswap'); else n.classList.remove('isswap') } document.documentElement.toggleAttribute('data-isle', !!n); el.classList.toggle('up', !!n) }
    if (watched !== (cur ?? bar)) { if (watched) ro.unobserve(watched); watched = cur ?? bar; ro.observe(watched) }
    if (!raf) { last = 0; raf = requestAnimationFrame(tick) } if (cur) paint()
  }
  const ro = new ResizeObserver(() => go())
  new MutationObserver((m) => { if (m.some((x) => (x.type === 'childList' && (x.target === document.body || x.target === app || (x.target as Element).matches('.rems'))) || (x.target as Element).matches?.('.wisle,.vox,.notch,.hubp,.npanel,.asst,.rems,.topact,.hubchip'))) go() }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class'] })
  addEventListener('resize', go); go()
}

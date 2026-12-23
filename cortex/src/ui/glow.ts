import { store } from '../core/store'

/**
 * The alert border. Light leaves the open notch on both sides, runs along the top edge, round the corners and down the sides, and the two ends meet at the
 * bottom centre. It breathes while the alert is open and runs back into the notch when it closes. Never clickable, drawn under the notch itself.
 */
const TONE: Record<string, string> = { info: '#6aa9ff', warn: '#ffb454', bad: '#ff5d6c', good: '#3ddc97' }
const NS = 'http://www.w3.org/2000/svg'
const still = () => store.get('settings').anim !== 'full' || matchMedia('(prefers-reduced-motion: reduce)').matches
let box: HTMLElement | null = null, token = 0

/** One half of the border, from under the notch to the bottom centre. `s` is -1 for the left half, 1 for the right. */
function half(s: number, W: number, H: number, w: number, h: number): string {
  const c = W / 2, i = 2, R = 16, r = Math.min(34, h / 2), ear = 14, x = (v: number) => (c + s * v).toFixed(1), e = W / 2 - i
  return `M${x(0)} ${h} H${x(w / 2 - r)} Q${x(w / 2)} ${h} ${x(w / 2)} ${h - r} V${i + ear} Q${x(w / 2)} ${i} ${x(w / 2 + ear)} ${i} H${x(e - R)} Q${x(e)} ${i} ${x(e)} ${i + R} V${H - i - R} Q${x(e)} ${H - i} ${x(e - R)} ${H - i} H${x(0)}`
}

/** Start the border around an open notch of this size. Returns the function that ends it. */
export function glowBorder(tone: string, notch: { w: number; h: number }): () => void {
  const my = ++token; box?.remove(); const W = innerWidth, H = innerHeight, el = document.createElement('div'); box = el
  el.className = 'glowb' + (still() ? ' still' : ''); el.setAttribute('aria-hidden', 'true'); el.style.setProperty('--gc', TONE[tone] ?? TONE.info!)
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`)
  const L = half(-1, W, H, notch.w, notch.h), R = half(1, W, H, notch.w, notch.h)
  svg.innerHTML = ['g3', 'g2', 'g1', 'g0', 'gh'].map((k) => `<path class="${k}" pathLength="100" d="${L}"/><path class="${k}" pathLength="100" d="${R}"/>`).join('')
  const wash = document.createElement('i'); el.append(wash, svg); document.body.append(el)
  const end = () => { if (my !== token && box !== el) { el.remove(); return } removeEventListener('resize', gone); el.classList.add('back'); setTimeout(() => { el.remove(); if (box === el) box = null }, still() ? 260 : 720) }
  const gone = () => { removeEventListener('resize', gone); el.remove(); if (box === el) box = null } // the edges moved: no border is better than a wrong one
  addEventListener('resize', gone); return end
}

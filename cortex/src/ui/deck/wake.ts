import { startOrb } from '../../phone-orb'
import { esc } from '../dom'
import { pload } from '../pload'

/** What stands over a terminal while it opens: the particle brain comes together, with the name and the step it is really at. It dissolves once the terminal has something to show.
 *  It lies over the terminal and takes no clicks or keys, so nothing has to wait for it. */
export interface Waking { /** the step it is at, and how many of the three are behind it */ step(text: string, n: number): void; /** goes on over its own terminal: the same brain glides there, so you only ever see one */ into(host: HTMLElement): void; done(): void; stop(): void }
const calm = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches

export function waking(host: HTMLElement, o: { title: string; step: string; n?: number; /** the brain, for the one you look at; the others get the small loader */ brain: boolean; /** the dots fly in and form it: for what takes a while. Without it the brain is there at once */ forms?: boolean; cls?: string; slow?: string }): Waking {
  const el = document.createElement('div'); el.className = 'dkld' + (o.cls ? ' ' + o.cls : '') + (o.brain ? '' : ' sm'); el.setAttribute('role', 'status')
  el.innerHTML = `${o.brain ? '<canvas aria-hidden="true"></canvas>' : pload('', 'md')}<b>${esc(o.title)}</b><p></p><div aria-hidden="true"><i></i><i></i><i></i></div><small></small>`; host.appendChild(el)
  const p = el.querySelector('p')!, bars = [...el.querySelectorAll('div>i')], orb = o.brain ? startOrb(el.querySelector('canvas')!, { n: 900, dust: false, spin: 5, intro: !!o.forms, dot: 1.15, fps: 40, drag: false }) : null
  orb?.on(true); orb?.busy(2.4)
  let over = false; const slow = window.setTimeout(() => { el.querySelector('small')!.textContent = o.slow ?? 'This takes longer than usual. Still trying.' }, 7000)
  const stop = () => { over = true; clearTimeout(slow); orb?.on(false); el.remove() }
  const step = (text: string, n: number) => { if (over) return; if (p.textContent !== text) { p.textContent = text; p.classList.remove('in'); void p.offsetWidth; p.classList.add('in') } bars.forEach((b, i) => { b.className = i < n ? 'ok' : i === n ? 'now' : '' }) }
  step(o.step, o.n ?? 0)
  const into = (to: HTMLElement) => {
    if (over) return; const settle = () => { el.style.transform = ''; el.classList.remove('born', 'ldgo'); el.classList.add('moved'); to.appendChild(el) }
    if (calm()) { settle(); return }
    // the board may be sliding to this terminal at the same time: until both stand still the loader stays above it, between where it came up and where the terminal is now
    const a = el.getBoundingClientRect(), t0 = performance.now(), ms = 420; el.classList.add('ldgo')
    const put = () => {
      if (!el.isConnected || over) return; const u = Math.min(1, (performance.now() - t0) / ms); if (u >= 1 && to.isConnected) { settle(); return }
      const k = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, b = to.getBoundingClientRect(), z = to.offsetWidth ? b.width / to.offsetWidth || 1 : 1, head = 39 * z
      if (b.width) el.style.transform = `translate(${(b.x + b.width / 2 - a.x - a.width / 2) * k}px,${(b.y + head + (b.height - head) / 2 - a.y - a.height / 2) * k}px) scale(${1 + (z - 1) * k})`
      if (u < 1) requestAnimationFrame(put)
    }
    put()
  }
  return { step, stop, into, done() { if (over) return; over = true; clearTimeout(slow); if (calm()) { stop(); return } bars.forEach((b) => { b.className = 'ok' }); el.classList.add('bye'); window.setTimeout(stop, 460) } }
}

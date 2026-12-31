// Cortex's wallpaper: the particle brain on a night sky, full screen. Used twice:
//  - as a still picture (wall.html?still=1), drawn once and saved as the Mac's wallpaper and lock screen;
//  - live, in a window Cortex puts behind the desktop icons (desktop/wall.cjs), where the brain turns slowly and wakes up while Cortex is thinking.
import { startOrb, startSky } from './phone-orb'
import { onEvent } from './core/events'

const q = new URLSearchParams(location.search), rec = q.has('rec'), still = q.has('still') || rec, $ = (s: string) => document.querySelector<HTMLCanvasElement>(s)!
// live, it is drawn about 20 times a second into a small square: smooth enough for a slow turn, and a fraction of the work of a full screen at 60
if (!still) { document.body.classList.add('live'); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => window.setTimeout(() => raf(f), 45) }
startSky($('#sky'))
const orb = startOrb($('#brain'), { n: Number(q.get('n')) || (still ? 24000 : 6000), dust: true, scale: Number(q.get('scale')) || (still ? 0.5 : 0.84), dot: Number(q.get('dot')) || 1.6, spin: 0.8, intro: !still }); orb.busy(still ? 1.5 : 1.2); orb.on(true)
// recording the moving wallpaper: the recorder owns the clock and asks for one exact frame of a full turn at a time, so the film loops without a jump
if (rec) { orb.busy(Number(q.get('busy')) || 0.9); (window as unknown as { wallTurn: (i: number, n: number) => void }).wallTurn = (i, n) => { orb.rot(0.9 + (i / n) * Math.PI * 2) } }
if (still) { orb.rot(Number(q.get('rot')) || 0.9); (window as unknown as { wallReady: () => boolean }).wallReady = () => orb.formed() }
else {
  // while Cortex works something out, the brain on the desktop fires; then it settles again
  let calm = 0; onEvent('agent', (m) => { try { const e = JSON.parse(m.data) as { step?: string }; clearTimeout(calm); if (e.step) orb.busy(3); else calm = window.setTimeout(() => orb.busy(1.2), 1200) } catch { /* not ours */ } })
  document.addEventListener('visibilitychange', () => orb.on(!document.hidden))
}

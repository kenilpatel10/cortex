// The one loader of Cortex, on the desktop and on the phone: a small cloud of particles that keeps changing shape (a ball, a ring, three crossed rings, a twisted pair) while something is read or thought about.
// `pload('Reading…')` gives the markup; every canvas it makes is found and drawn by one clock here, so a view that repaints itself does not make the motion jump.
// It needs no stylesheet of the page: its few rules are added once, here.
export type PSize = 'xs' | 'sm' | 'md' | 'lg'
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** The loader as markup. `fill` centres it in the room it is given (a whole view that waits); `col` puts the words under it. */
export const pload = (label = '', size: PSize = 'md', o: { fill?: boolean; col?: boolean; cls?: string } = {}): string =>
  `<span class="pld ${size}${o.fill ? ' fill' : ''}${o.col || o.fill ? ' col' : ''}${o.cls ? ' ' + o.cls : ''}" role="status"><canvas data-pld="${size}" aria-hidden="true"></canvas>${label ? `<em>${esc(label)}</em>` : '<em class="sr">Working</em>'}</span>`

const CSS = `.pld{display:inline-flex;align-items:center;gap:10px;vertical-align:middle;color:#8a96b8;font-size:13px;line-height:1.3}.pld canvas{flex:none;display:block;width:56px;height:56px}
.pld.xs{gap:7px}.pld.xs canvas{width:18px;height:18px}.pld.sm canvas{width:28px;height:28px}.pld.lg canvas{width:112px;height:112px}.pld.col{flex-direction:column;gap:8px;text-align:center}
.pld.fill{display:flex;justify-content:center;width:100%;min-height:min(46vh,300px);padding:24px 16px;box-sizing:border-box}.pld.lg em{font-size:14px}
.pld em{font-style:normal;background:linear-gradient(90deg,#8a96b8 0 38%,#eef3ff 50%,#8a96b8 62% 100%);background-size:240% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:pldsh 2.2s linear infinite}
.pld em.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}@keyframes pldsh{from{background-position:120% 0}to{background-position:-120% 0}}
@media (prefers-reduced-motion:reduce){.pld em{animation:none;background:none;color:inherit}}`

const COUNT: Record<string, number> = { xs: 9, sm: 12, md: 64, lg: 120 }, TAU = Math.PI * 2, HOLD = 1.5, MOVE = 1.0, STEP = HOLD + MOVE
type P3 = [number, number, number]
// the four shapes; every particle has a place in each, and travels between them
const rnd = (i: number, k: number) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x) }, GOLD = 2.39996323
const SHAPES: ((i: number, n: number, thin: boolean) => P3)[] = [
  // a ball
  (i, n) => { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * GOLD; return [Math.cos(a) * r * 0.9, y * 0.9, Math.sin(a) * r * 0.9] },
  // a ring with some body to it (a plain circle of dots when there are only a few)
  (i, n, thin) => { if (thin) { const a = (i / n) * TAU; return [Math.cos(a) * 0.92, 0, Math.sin(a) * 0.92] } const a = i * GOLD, b = rnd(i, 1) * TAU, r = 0.8 + 0.16 * Math.cos(b); return [Math.cos(a) * r, 0.16 * Math.sin(b), Math.sin(a) * r] },
  // three crossed rings, like the picture of an atom
  (i, n) => { const k = i % 3, a = (Math.floor(i / 3) / Math.ceil(n / 3)) * TAU + k * 0.7, tilt = (k - 1) * 1.047, x = Math.cos(a) * 0.92, z = Math.sin(a) * 0.92; return [x * Math.cos(tilt), x * Math.sin(tilt), z] },
  // a twisted pair
  (i, n) => { const s2 = i % 2, u = Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1), a = u * TAU * 1.25 + s2 * Math.PI, w = 0.05 * (rnd(i, 4) - 0.5); return [Math.cos(a) * (0.5 + w), (u * 2 - 1) * 0.92, Math.sin(a) * (0.5 + w)] },
]
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2), still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const made = new WeakMap<HTMLCanvasElement, { g: CanvasRenderingContext2D; px: number; n: number; thin: boolean; pts: P3[][] }>()
let list: HTMLCanvasElement[] = [], dirty = true, running = false, t0 = 0, last = 0

function ready(c: HTMLCanvasElement) {
  let m = made.get(c); if (m) return m
  const g = c.getContext('2d'); if (!g) return null
  const dpr = Math.min(3, window.devicePixelRatio || 1), css = c.clientWidth || { xs: 18, sm: 28, md: 56, lg: 112 }[c.dataset.pld || 'md'] || 56, px = Math.round(css * dpr), n = COUNT[c.dataset.pld || 'md'] ?? 72
  const thin = n < 20; c.width = c.height = px; m = { g, px, n, thin, pts: SHAPES.map((f) => Array.from({ length: n }, (_, i) => f(i, n, thin))) }; made.set(c, m); return m
}
function draw(c: HTMLCanvasElement, t: number) {
  const m = ready(c); if (!m) return; const { g, px, n, pts, thin: tiny } = m, k = Math.floor(t / STEP), into = t - k * STEP, kinds = tiny ? 2 : 4, from = pts[k % kinds]!, to = pts[(k + 1) % kinds]!
  const yaw = t * 0.85, pitch = 0.5 + Math.sin(t * 0.45) * 0.28, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), R = px * (tiny ? 0.43 : 0.4), mid = px / 2, hue0 = 208 + Math.sin(t * 0.3) * 14
  g.clearRect(0, 0, px, px)
  if (!tiny) { const glow = g.createRadialGradient(mid, mid, 0, mid, mid, R * 1.1); glow.addColorStop(0, 'rgba(106,150,255,.16)'); glow.addColorStop(1, 'rgba(106,150,255,0)'); g.fillStyle = glow; g.fillRect(0, 0, px, px) }
  for (let i = 0; i < n; i++) {
    // each particle leaves a little after the one before it, so the shape pours over rather than snaps
    const lag = (i / n) * 0.4, w = into <= HOLD ? 0 : ease(Math.min(1, Math.max(0, ((into - HOLD) / MOVE - lag) / (1 - 0.4)))), a = from[i]!, b = to[i]!
    const breathe = 1 + 0.045 * Math.sin(t * 2.1 + i * 0.7), x0 = (a[0] + (b[0] - a[0]) * w) * breathe, y0 = (a[1] + (b[1] - a[1]) * w) * breathe, z0 = (a[2] + (b[2] - a[2]) * w) * breathe
    const x1 = x0 * cy + z0 * sy, z1 = -x0 * sy + z0 * cy, y2 = y0 * cp - z1 * sp, z2 = y0 * sp + z1 * cp, near = (z2 + 1) / 2, per = 1 / (1.55 - z2 * 0.32), x = mid + x1 * R * per, y = mid + y2 * R * per
    const r = Math.max(0.6, px * (tiny ? 0.058 : 0.0135) * (0.45 + near * 0.95) * per), hue = hue0 + (i / n) * 62, al = 0.28 + near * 0.72
    g.fillStyle = `hsla(${hue.toFixed(0)},96%,${(62 + near * 16).toFixed(0)}%,${al.toFixed(2)})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill()
    if (!tiny && near > 0.6) { g.globalCompositeOperation = 'lighter'; g.fillStyle = `hsla(${hue.toFixed(0)},96%,70%,${(al * 0.1).toFixed(3)})`; g.beginPath(); g.arc(x, y, r * 3, 0, TAU); g.fill(); g.globalCompositeOperation = 'source-over' }
  }
}
/** Draw every loader on the page once. False when there is none. */
function paintAll(now: number): boolean {
  if (dirty) { dirty = false; list = [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-pld]')] }
  if (!list.length) return false
  const t = still ? 0.6 : (now - t0) / 1000; last = now; for (const c of list) if (c.isConnected) draw(c, t); return true
}
function frame(now: number) { if (!paintAll(now) || still) { running = false; return } requestAnimationFrame(frame) }
const wake = () => { dirty = true; if (!running) { running = true; requestAnimationFrame(frame) } }
if (typeof document !== 'undefined' && !document.getElementById('pld-css')) {
  const s = document.createElement('style'); s.id = 'pld-css'; s.textContent = CSS; document.head.append(s); t0 = performance.now()
  new MutationObserver(wake).observe(document.documentElement, { childList: true, subtree: true }); document.addEventListener('visibilitychange', wake); wake()
  // a window the system counts as covered gets no animation frames: it is still drawn a few times a second, so a loader is never an empty square
  setInterval(() => { const now = performance.now(); if (!still && now - last > 300 && (dirty || list.length)) paintAll(now) }, 250)
}

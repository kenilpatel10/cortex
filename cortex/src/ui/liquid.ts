import { store } from '../core/store'
import { water } from '../core/water'

/**
 * One body of water. A single simulated surface (springs along a line, plus a slow swell) is shared by every canvas with class "liq",
 * so the notch, the reminder glass and the panel glass ripple together. Two levels ride on it: `day` (glasses so far) and `cup` (the glass being poured).
 */
const N = 72, hgt = new Float32Array(N), vel = new Float32Array(N)
let T = 0, day = -1, dayV = 0, cup = 0, cupTo = 0, pour = 0, pourTo = 0, tilt = 0, tiltTo = 0, raf = 0, last = 0, acc = 0, busyUntil = 0
interface Drop { x: number; y: number; vx: number; vy: number; r: number; life: number }
let drops: Drop[] = []; const bubbles = Array.from({ length: 12 }, (_, i) => ({ x: (i * 0.618) % 1, p: (i * 0.37) % 1, s: 0.10 + ((i * 0.29) % 1) * 0.16, r: 0.6 + ((i * 0.53) % 1) * 1.5 }))
const still = () => store.get('settings').anim === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches
/** Push the surface at x (0..1). Everything showing water feels it. */
export const ripple = (x: number, power: number) => { const c = Math.max(0, Math.min(N - 1, Math.round(x * (N - 1)))); for (let i = -4; i <= 4; i++) if (hgt[c + i] !== undefined) vel[c + i]! += power * Math.cos((i / 5) * 1.57); busyUntil = performance.now() + 4000; run() }
const surf = (u: number): number => { const f = Math.max(0, Math.min(0.9999, u)) * (N - 1), i = Math.floor(f), k = f - i; return hgt[i]! * (1 - k) + (hgt[i + 1] ?? hgt[i]!) * k + Math.sin(u * 7 + T * 1.9) * 0.011 + Math.sin(u * 12.5 - T * 2.6) * 0.006 }

export const cupFill = () => { cup = 0; cupTo = 0; pourTo = 1; tiltTo = 0; tilt = 0; busyUntil = Infinity; run() }
/** Tip the glass and empty it; droplets leap towards the notch. */
export const cupDrink = () => { pourTo = 0; tiltTo = -0.5; cupTo = 0; for (let i = 0; i < 26; i++) drops.push({ x: 0.5 + (Math.random() - 0.5) * 0.3, y: 0.45 + Math.random() * 0.15, vx: (Math.random() - 0.5) * 0.35, vy: -0.75 - Math.random() * 0.7, r: 1.4 + Math.random() * 2.8, life: 1.3 }); ripple(0.3, -0.02); busyUntil = performance.now() + 5000 }
export const cupStop = () => { pourTo = 0; busyUntil = performance.now() + 2000 }
export const cupLevel = () => cup

function step(dt: number) {
  T += dt
  for (let i = 0; i < N; i++) { const l = hgt[i - 1] ?? hgt[i]!, r = hgt[i + 1] ?? hgt[i]!; vel[i]! += (l + r - 2 * hgt[i]!) * 0.24 - hgt[i]! * 0.012; vel[i]! *= 0.982 }
  for (let i = 0; i < N; i++) hgt[i] = Math.max(-0.16, Math.min(0.16, hgt[i]! + vel[i]!))
  const w = water(), to = Math.min(1, w.n / w.goal); if (day < 0) day = to
  dayV += ((to - day) * 46 - dayV * 8.6) * dt; day += dayV * dt // a soft spring: it overshoots a little and settles
  pour += (pourTo - pour) * Math.min(1, dt * 5); tilt += (tiltTo - tilt) * Math.min(1, dt * 5.5)
  if (pourTo) { if (pour > 0.5) cup += (1 - cup) * dt * 0.34 + dt * 0.02; cup = Math.min(1, cup); if (Math.random() < 0.5) vel[Math.round(N / 2 + (Math.random() - 0.5) * 5)]! -= 0.006 * pour * (cup < 0.97 ? 1 : 0.35) } else if (tiltTo) cup += (cupTo - cup) * Math.min(1, dt * 3.2)
  drops = drops.filter((d) => { d.vy += 0.95 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt; return d.life > 0 && d.y < 1.1 })
}

const WATER = (c: CanvasRenderingContext2D, y0: number, y1: number) => { const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, '#8fdcff'); g.addColorStop(0.18, '#4fb4ff'); g.addColorStop(1, '#1b63d6'); return g }
/** Fill the current clip from a level down, with a paler swell behind and a bright line on top. */
function body(c: CanvasRenderingContext2D, x: number, w: number, top: number, bottom: number, level: number, amp: number, fine: boolean, lean = 0) { // lean: real water stays level while the glass tips
  const tip = (u: number) => -(u - 0.5) * w * Math.tan(lean)
  const y = bottom - (bottom - top) * level, path = (flip: boolean, lift: number) => { c.beginPath(); c.moveTo(x, bottom + 4); for (let i = 0; i <= 40; i++) { const u = i / 40; c.lineTo(x + u * w, y + tip(u) - surf(flip ? 1 - u : u) * amp - lift) } c.lineTo(x + w, bottom + 4); c.closePath() }
  path(true, amp * 0.02); c.fillStyle = 'rgba(120,200,255,.38)'; c.fill(); path(false, 0); c.fillStyle = WATER(c, y, bottom); c.fill()
  if (!fine) return
  c.beginPath(); for (let i = 0; i <= 40; i++) { const u = i / 40, yy = y + tip(u) - surf(u) * amp; if (i) c.lineTo(x + u * w, yy); else c.moveTo(x, yy) } c.strokeStyle = 'rgba(235,250,255,.9)'; c.lineWidth = 1.6; c.stroke()
  for (const b of bubbles) { const p = (b.p + T * b.s) % 1, by = bottom - (bottom - y) * p; if (by < y + 4) continue; c.beginPath(); c.arc(x + w * (0.14 + b.x * 0.72) + Math.sin(T * 2 + b.x * 9) * 2, by, b.r, 0, 7); c.fillStyle = `rgba(230,247,255,${0.5 * (1 - p * 0.5)})`; c.fill() }
}
/** A tumbler: wide rim, slightly narrower rounded base, thick bottom. */
function tumbler(c: CanvasRenderingContext2D, cx: number, top: number, w: number, hh: number) { const b = w * 0.39, r = w * 0.11, y = top + hh; c.beginPath(); c.moveTo(cx - w / 2, top); c.lineTo(cx - b - r * 0.12, y - r); c.quadraticCurveTo(cx - b, y, cx - b + r, y); c.lineTo(cx + b - r, y); c.quadraticCurveTo(cx + b, y, cx + b + r * 0.12, y - r); c.lineTo(cx + w / 2, top) }
function drawGlass(c: CanvasRenderingContext2D, cx: number, top: number, w: number, hh: number, level: number, lean = 0) {
  const big = w > 40, lw = big ? 2.4 : 1.5
  c.save(); tumbler(c, cx, top, w, hh); c.closePath(); c.fillStyle = 'rgba(160,200,255,.07)'; c.fill(); c.clip()
  if (level > 0.004) body(c, cx - w / 2, w, top + hh * 0.12, top + hh - (big ? 7 : 1.5), level, hh * (big ? 0.5 : 0.42), big, lean)
  if (big) { const g = c.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0); g.addColorStop(0.06, 'rgba(255,255,255,0)'); g.addColorStop(0.14, 'rgba(255,255,255,.28)'); g.addColorStop(0.2, 'rgba(255,255,255,0)'); g.addColorStop(0.84, 'rgba(255,255,255,0)'); g.addColorStop(0.9, 'rgba(255,255,255,.14)'); g.addColorStop(0.94, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(cx - w / 2, top + 8, w, hh - 18) }
  c.restore(); tumbler(c, cx, top, w, hh); c.strokeStyle = 'rgba(214,232,255,.82)'; c.lineWidth = lw; c.lineJoin = 'round'; c.lineCap = 'round'; c.stroke()
  if (big) { c.beginPath(); c.ellipse(cx, top, w / 2, w * 0.055, 0, 0, 7); c.strokeStyle = 'rgba(230,242,255,.9)'; c.lineWidth = 2; c.stroke() }
}
function draw(cv: HTMLCanvasElement) {
  const w = cv.clientWidth, hh = cv.clientHeight; if (!w || !hh) return; const r = Math.min(2, devicePixelRatio || 1)
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(hh * r)) { cv.width = Math.round(w * r); cv.height = Math.round(hh * r) }
  const c = cv.getContext('2d')!; c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, w, hh); const k = cv.dataset.liq
  if (k === 'bar') { c.globalAlpha = 0.5; if (day > 0.002) body(c, 0, w, 3, hh, day * 0.92, 30, false); c.globalAlpha = 1; return }
  if (k === 'day') return drawGlass(c, w / 2, w > 40 ? w * 0.045 + 3 : 2, w * 0.8, hh - (w > 40 ? w * 0.045 + 9 : 4), day)
  // the reminder: a stream falls out of the notch into the glass
  const gw = 132, gh = 168, cx = w / 2, top = hh - gh - 14, sy = top + gh * 0.12 + (gh * 0.88 - 7) * (1 - cup)
  if (pour > 0.02) { const pw = 7.5 * pour; c.beginPath(); for (let i = 0; i <= 18; i++) { const u = i / 18, y = u * (sy + 3), x = cx - pw * (1 - u * 0.32) + Math.sin(u * 9 - T * 13) * 1.1 * u; if (i) c.lineTo(x, y); else c.moveTo(x, y) } for (let i = 18; i >= 0; i--) { const u = i / 18, y = u * (sy + 3); c.lineTo(cx + pw * (1 - u * 0.32) + Math.sin(u * 9 - T * 13 + 0.7) * 1.1 * u, y) } c.closePath(); const g = c.createLinearGradient(cx - pw, 0, cx + pw, 0); g.addColorStop(0, 'rgba(79,180,255,.75)'); g.addColorStop(0.35, 'rgba(214,243,255,.95)'); g.addColorStop(1, 'rgba(60,150,245,.8)'); c.fillStyle = g; c.fill()
    for (let i = 0; i < 5; i++) { const a = (T * 2.3 + i * 0.2) % 1; c.beginPath(); c.arc(cx + (i - 2) * 11 * (0.4 + a), sy - Math.sin(a * 3.14) * (11 + i * 2), 1.9 * (1 - a) + 0.4, 0, 7); c.fillStyle = 'rgba(190,232,255,.85)'; c.fill() } }
  c.save(); c.translate(cx, top + gh * 0.6); c.rotate(tilt); c.translate(-cx, -(top + gh * 0.6)); drawGlass(c, cx, top, gw, gh, cup, tilt); c.restore()
  for (const d of drops) { c.beginPath(); c.ellipse(d.x * w, d.y * hh, d.r, d.r * 1.35, 0, 0, 7); c.fillStyle = `rgba(120,205,255,${Math.min(1, d.life)})`; c.fill() }
}
const all = document.getElementsByClassName('liq') as HTMLCollectionOf<HTMLCanvasElement>
export const paintLiquid = () => { if (day < 0) step(0.016); for (let i = 0; i < all.length; i++) draw(all[i]!) }
function frame(now: number) {
  raf = 0; if (document.hidden) { last = 0; return }
  const calm = now > busyUntil && Math.abs(dayV) < 0.002, dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016
  if (calm && last && dt < 0.032) { raf = requestAnimationFrame(frame); return } // resting water only needs 30 frames a second
  last = now; acc += dt; while (acc >= 1 / 60) { step(1 / 60); acc -= 1 / 60 }
  for (let i = 0; i < all.length; i++) draw(all[i]!)
  raf = requestAnimationFrame(frame)
}
/** Start, or keep, the water moving. With motion off it is drawn once, at its final level. */
export function run() {
  if (still()) { const w = water(); day = Math.min(1, w.n / w.goal); dayV = 0; if (pourTo) { cup = 1; pour = 0 } else if (tiltTo) cup = 0; drops = []; hgt.fill(0); vel.fill(0); for (let i = 0; i < all.length; i++) draw(all[i]!); return }
  if (!raf) raf = requestAnimationFrame(frame)
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = 0; run() } }); store.on('settings', () => run())

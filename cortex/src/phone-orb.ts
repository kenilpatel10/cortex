/** The brain on the phone: the same particle brain as on the computer (same shape formula, same team-coloured lobes, same glowing additive dots),
 *  drawn on a plain 2D canvas so it is light on a phone. It breathes, twinkles, and fires sparks between lobes; more is going on, more sparks.
 *  Drag to turn it. It stops while it is not on screen, and for good once its canvas is taken out of the page.
 *  `n`: how many dots (fewer for the small loading brain). `intro`: the dots fly in from all sides and form the brain. `spin`: turns faster, for loading. */
const TEAM = [[167, 155, 255], [106, 169, 255], [255, 180, 84], [90, 209, 230], [255, 122, 184]] as const
export function startOrb(cv: HTMLCanvasElement, opt: { n?: number; intro?: boolean; spin?: number; dust?: boolean; /** part of the room the brain takes (1 = all) */ scale?: number; /** dot size, for a very small brain */ dot?: number; /** the most pictures a second */ fps?: number; /** false: it cannot be turned by hand, and leaves nothing behind on the window when it goes */ drag?: boolean } = {}): { busy: (n: number) => void; on: (v: boolean) => void; intro: () => void; /** the dots have all arrived */ formed: () => boolean; /** how far it has turned; give a value to set it, so one brain can take over from another without a jump */ rot: (r?: number) => number } {
  const N = opt.n ?? 7200, LINKS = N > 3000 ? 16 : 0, spin = opt.spin ?? 1, scale = opt.scale ?? 1, dot = opt.dot ?? 1
  const g = cv.getContext('2d')!; let seed = 11; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const X = new Float32Array(N), Y = new Float32Array(N), Z = new Float32Array(N), S = new Float32Array(N), REG = new Uint8Array(N)
  const regionOf = (x: number, y: number, z: number) => (y < -0.36 ? 4 : z > 0.28 ? 0 : z < -0.3 ? 1 : x < 0 ? 2 : 3)
  const raw: { x: number; y: number; z: number; g: number }[] = []
  for (let i = 0; i < N; i++) {
    let x = 0, y = 0, z = 0
    if (r() < 0.035) { const a = r() * 6.28, rr = Math.sqrt(r()); x = Math.cos(a) * rr * 0.07; z = -0.12 + Math.sin(a) * rr * 0.07; y = -0.3 - r() * 0.22 } // stem
    else {
      const side = r() < 0.5 ? -1 : 1, u = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - u * u), shell = 0.78 + Math.pow(r(), 0.35) * 0.22, ridge = 1 + 0.07 * Math.sin(a * 7 + u * 9) * Math.cos(u * 6 + a * 3)
      x = Math.cos(a) * s * shell * 0.44 * ridge + side * 0.12; y = u * shell * 0.7 * ridge; z = Math.sin(a) * s * shell * 0.82 * ridge
      if (y < -0.2) y = -0.2 + (y + 0.2) * 0.55; if (Math.abs(x) < 0.025) x += side * 0.03
    }
    raw.push({ x, y, z, g: regionOf(x, y, z) })
  }
  raw.sort((a, b) => a.g - b.g) // drawn lobe by lobe, so the colour changes only five times a frame
  const first = [0, 0, 0, 0, 0, N]; raw.forEach((p, i) => { X[i] = p.x; Y[i] = p.y; Z[i] = p.z; REG[i] = p.g; S[i] = r(); if (i && p.g !== raw[i - 1]!.g) first[p.g] = i })
  for (let k = 4; k > 0; k--) if (!first[k]) first[k] = first[k + 1]!
  const pick = (reg: number) => first[reg]! + Math.floor(r() * Math.max(1, first[reg + 1]! - first[reg]!))
  const links = Array.from({ length: LINKS }, (_, i) => { const a = i % 5; let b = Math.floor(r() * 5); if (b === a) b = (b + 1) % 5; return { a: pick(a), b: pick(b), o: r(), sp: 0.5 + r() * 0.8 } })
  const dust = Array.from({ length: opt.dust ?? N > 3000 ? 46 : 0 }, () => ({ x: r(), y: r(), s: r() }))
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N)
  // where each dot starts when the brain forms: far out, in its own direction
  const FX = new Float32Array(N), FY = new Float32Array(N), FZ = new Float32Array(N); for (let i = 0; i < N; i++) { const a = r() * 6.2832, u = r() * 2 - 1, q = Math.sqrt(1 - u * u), d = 1.6 + r() * 1.6; FX[i] = Math.cos(a) * q * d; FY[i] = u * d; FZ[i] = Math.sin(a) * q * d }
  let it = opt.intro ? 0 : 1
  let rot = 0.9, tilt = -0.3, vel = 0, level = 0, want = 0, live = false, raf = 0, last = 0, w = 0, h = 0, time = 0
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); w = cv.clientWidth; h = cv.clientHeight; cv.width = Math.round(w * d); cv.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0) }
  const frame = (t: number) => {
    raf = 0; if (!cv.isConnected) live = false; if (!live) return; if (opt.fps && last && t - last < 1000 / opt.fps - 3) { raf = requestAnimationFrame(frame); return } const dt = Math.min(50, t - last || 16); last = t; time += dt * 0.001; if (cv.clientWidth !== w || cv.clientHeight !== h) size()
    level += (want - level) * Math.min(1, dt / 140); rot += dt * (0.00016 + 0.0005 * level) * spin + vel + (1 - it) * dt * 0.0012; vel *= 0.94; if (it < 1) it = Math.min(1, it + dt / 1500); const e = 1 - Math.pow(1 - it, 3), f = 1 - e
    const cy = Math.cos(rot), sy = Math.sin(rot), cx = Math.cos(tilt), sx = Math.sin(tilt), R = Math.min(w * 0.5, h * 0.6) * scale * (1 + 0.06 * level), ox = w / 2, oy = h / 2 + R * 0.16
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h)
    const gr = Math.min(w, h) / 2, glow = g.createRadialGradient(ox, h / 2, 0, ox, h / 2, gr); glow.addColorStop(0, `rgba(106,169,255,${0.14 + 0.16 * level})`); glow.addColorStop(0.55, 'rgba(120,130,255,.05)'); glow.addColorStop(1, 'rgba(106,169,255,0)'); g.fillStyle = glow; g.fillRect(0, 0, w, h)
    g.globalCompositeOperation = 'lighter'
    g.fillStyle = 'rgb(170,190,235)'; for (const d of dust) { g.globalAlpha = 0.1 + 0.16 * (0.5 + 0.5 * Math.sin(time * 0.7 + d.s * 40)); g.fillRect(((d.x + time * 0.004 * (0.3 + d.s)) % 1) * w, d.y * h, 1.2, 1.2) }
    const tw = 1.2 + level * 5
    for (let k = 0; k < 5; k++) {
      const c = TEAM[k]!; g.fillStyle = `rgb(${Math.round(209 * 0.18 + c[0] * 0.82)},${Math.round(224 * 0.18 + c[1] * 0.82)},${Math.round(255 * 0.18 + c[2] * 0.82)})`
      for (let i = first[k]!; i < first[k + 1]!; i++) {
        const br = 1 + 0.018 * Math.sin(time * 0.6 + Y[i]! * 2), x0 = X[i]! * br * e + FX[i]! * f, y0 = Y[i]! * br * e + FY[i]! * f, z0 = Z[i]! * br * e + FZ[i]! * f
        const x = x0 * cy + z0 * sy, z1 = z0 * cy - x0 * sy, y = y0 * cx - z1 * sx, z = z1 * cx + y0 * sx, p = 1 / (1 - z * 0.2), d = (z + 1) * 0.5
        const qx = ox + x * R * p, qy = oy - y * R * p; px[i] = qx; py[i] = qy; pz[i] = d
        const s = (0.75 + 0.95 * d) * p * dot * (1 + 0.3 * level); g.globalAlpha = (1 + 0.7 * level) * (0.25 + 0.75 * e) * (0.2 + 0.72 * d) * (0.7 + 0.3 * Math.sin(time * tw + S[i]! * 60)) * (k === 4 ? 1.5 : 1); g.fillRect(qx - s / 2, qy - s / 2, s, s)
      }
    }
    // sparks: a faint thread between two lobes, and a bright dot running along it
    const act = it < 1 ? 0 : Math.min(LINKS, Math.round(5 + level * (LINKS - 5))); g.lineWidth = 1
    for (let i = 0; i < act; i++) {
      const l = links[i]!, ax = px[l.a]!, ay = py[l.a]!, bx = px[l.b]!, by = py[l.b]!, mx = (ax + bx) / 2 + (ay - by) * 0.18, my = (ay + by) / 2 + (bx - ax) * 0.18 - R * 0.06
      const c = TEAM[REG[l.a]!]!, dep = (pz[l.a]! + pz[l.b]!) / 2, ph = (time * 0.32 * l.sp * (1 + level * 0.6) + l.o) % 1
      g.globalAlpha = 0.06 + 0.12 * dep; g.strokeStyle = `rgb(${c[0]},${c[1]},${c[2]})`; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(mx, my, bx, by); g.stroke()
      const u = 1 - ph, sx2 = u * u * ax + 2 * u * ph * mx + ph * ph * bx, sy2 = u * u * ay + 2 * u * ph * my + ph * ph * by, a = Math.sin(ph * Math.PI)
      g.globalAlpha = 0.25 * a; g.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; g.beginPath(); g.arc(sx2, sy2, 5, 0, 6.3); g.fill()
      g.globalAlpha = 0.95 * a; g.fillStyle = '#fff'; g.beginPath(); g.arc(sx2, sy2, 1.5, 0, 6.3); g.fill()
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
    raf = requestAnimationFrame(frame)
  }
  let lx = 0, drag = false
  if (opt.drag !== false) cv.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX })
  if (opt.drag !== false) { addEventListener('pointerup', () => { drag = false }); addEventListener('pointercancel', () => { drag = false }) }
  cv.addEventListener('pointermove', (e) => { if (!drag) return; vel = (e.clientX - lx) * 0.0009; rot += (e.clientX - lx) * 0.006; lx = e.clientX })
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  return { formed: () => it >= 1, rot: (r) => (r === undefined ? rot : (rot = r)), intro: () => { it = 0 }, busy: (n) => { want = Math.max(0, Math.min(1, n / 3)) }, on: (v) => { live = v && !document.hidden; if (live && !raf) { size(); last = 0; raf = requestAnimationFrame(still ? (t) => { frame(t); live = false } : frame) } } }
}

/** Dots drifting slowly behind every screen, so the whole page is the same space the brain floats in. Light: a hundred dots, twenty frames a second, and none while the page is hidden. */
export function startSky(cv: HTMLCanvasElement): void {
  const g = cv.getContext('2d')!; let seed = 7; const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const P = Array.from({ length: 110 }, () => ({ x: r(), y: r(), s: r(), c: TEAM[Math.floor(r() * 5)]! })); let w = 0, h = 0, last = 0
  const size = () => { const d = Math.min(devicePixelRatio || 1, 2); w = cv.clientWidth; h = cv.clientHeight; cv.width = Math.round(w * d); cv.height = Math.round(h * d); g.setTransform(d, 0, 0, d, 0, 0) }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const frame = (t: number) => {
    if (!still) requestAnimationFrame(frame); if (document.hidden || t - last < 50) return; last = t; if (cv.clientWidth !== w || cv.clientHeight !== h) size(); const time = t * 0.001
    g.clearRect(0, 0, w, h); g.globalCompositeOperation = 'lighter'
    for (const p of P) { const a = 0.1 + 0.3 * p.s * (0.5 + 0.5 * Math.sin(time * (0.4 + p.s) + p.s * 40)), z = 0.7 + p.s * 1.3; g.globalAlpha = a; g.fillStyle = `rgb(${Math.round(200 * 0.5 + p.c[0] * 0.5)},${Math.round(215 * 0.5 + p.c[1] * 0.5)},${Math.round(255 * 0.5 + p.c[2] * 0.5)})`; g.fillRect(((p.x + time * 0.003 * (0.3 + p.s)) % 1) * w, ((p.y + time * 0.0012 * (0.2 + p.s)) % 1) * h, z, z) }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
  }
  requestAnimationFrame(frame)
}

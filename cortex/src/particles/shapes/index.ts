/** Target shapes for the single shared particle system. Each returns positions (xyz) in a ~[-1,1] cube plus a team-region index per particle. */
export interface ShapeData { pos: Float32Array; region: Uint8Array }
export type ShapeName = 'brain' | 'galaxy' | 'orb' | 'board' | 'graph' | 'laptopClosed' | 'laptopOpen'
export const REGIONS = 5 // frontend, backend, qa, devops, platform

function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) }
function gauss(r: () => number) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2831853 * r()) }

function regionOf(x: number, y: number, z: number): number {
  if (y < -0.36) return 4
  if (z > 0.28) return 0
  if (z < -0.3) return 1
  return x < 0 ? 2 : 3
}

function brain(n: number): ShapeData {
  const r = rng(11), pos = new Float32Array(n * 3), region = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    let x = 0, y = 0, z = 0
    if (r() < 0.035) { // brain stem + cerebellum
      const a = r() * 6.28, rr = Math.sqrt(r())
      x = Math.cos(a) * rr * 0.07; z = -0.12 + Math.sin(a) * rr * 0.07; y = -0.3 - r() * 0.22
    } else {
      // two hemispheres: surface-biased ellipsoid with gyri-like ridges
      const side = r() < 0.5 ? -1 : 1
      const u = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - u * u)
      const shell = 0.78 + Math.pow(r(), 0.35) * 0.22
      const ridge = 1 + 0.07 * Math.sin(a * 7 + u * 9) * Math.cos(u * 6 + a * 3)
      x = Math.cos(a) * s * shell * 0.44 * ridge + side * 0.12
      y = u * shell * 0.7 * ridge
      z = Math.sin(a) * s * shell * 0.82 * ridge
      if (y < -0.2) y = -0.2 + (y + 0.2) * 0.55 // flatter underside
      if (Math.abs(x) < 0.025) x += side * 0.03 // longitudinal fissure
    }
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; region[i] = regionOf(x, y, z)
  }
  return { pos, region }
}

function galaxy(n: number): ShapeData {
  const r = rng(23), pos = new Float32Array(n * 3), region = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const arm = i % 5, t = Math.pow(r(), 0.7), bulge = r() < 0.16
    const rr = bulge ? r() * 0.2 : 0.08 + t * 0.9, ang = bulge ? r() * 6.2832 : t * 5.4 + arm * 1.2566 + (r() - 0.5) * 0.5 * (1 - t * 0.4)
    pos[i * 3] = Math.cos(ang) * rr; pos[i * 3 + 2] = Math.sin(ang) * rr; pos[i * 3 + 1] = (r() - 0.5) * (bulge ? 0.3 : 0.07 * (1 - t * 0.6))
    region[i] = arm
  }
  return { pos, region }
}

function orb(n: number): ShapeData {
  const r = rng(5), pos = new Float32Array(n * 3), region = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1, a = r() * 6.2832, s = Math.sqrt(1 - u * u), rr = 0.62 + Math.sqrt(r()) * 0.38
    pos[i * 3] = Math.cos(a) * s * rr * 0.9; pos[i * 3 + 1] = u * rr * 0.9; pos[i * 3 + 2] = Math.sin(a) * s * rr * 0.9; region[i] = i % REGIONS
  }
  return { pos, region }
}

/** Five columns of dots: the sprint board (To Do / In Progress / In Review / Blocked / Done). */
function board(n: number): ShapeData {
  const r = rng(31), pos = new Float32Array(n * 3), region = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const c = i % 4, w = 0.4
    pos[i * 3] = -0.9 + c * 0.6 + (r() - 0.5) * w; pos[i * 3 + 1] = 0.75 - Math.pow(r(), 0.8) * 1.5; pos[i * 3 + 2] = (r() - 0.5) * 0.04; region[i] = c
  }
  return { pos, region }
}

/** Loose clustered cloud: team clusters on a ring, the base of the 3D knowledge graph. */
function graph(n: number): ShapeData {
  const r = rng(47), pos = new Float32Array(n * 3), region = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const c = i % REGIONS, a = (c / REGIONS) * 6.2832
    pos[i * 3] = Math.cos(a) * 0.55 + gauss(r) * 0.17; pos[i * 3 + 1] = gauss(r) * 0.17; pos[i * 3 + 2] = Math.sin(a) * 0.55 + gauss(r) * 0.17; region[i] = c
  }
  return { pos, region }
}


/** MacBook-style laptop made of dots. Closed and open share each particle's role and surface coordinates, so morphing closed -> open swings the lid on its hinge. */
export const LAPTOP = { W: 0.72, D: 0.5, deckY: -0.42, th: 0.05, LH: 0.95, open: (108 * Math.PI) / 180 }
function laptopGen(openLid: boolean) {
  return (n: number): ShapeData => {
    const r = rng(77), pos = new Float32Array(n * 3), region = new Uint8Array(n)
    const { W, D, deckY, th, LH } = LAPTOP, th0 = openLid ? LAPTOP.open : 0, hY = deckY + th, hZ = -D
    const dir = [0, Math.sin(th0), Math.cos(th0)], nrm = [0, -Math.cos(th0), Math.sin(th0)] // inner (screen) face normal
    const lid = (x: number, u: number, off: number): [number, number, number] => [x, hY + 0.012 + dir[1]! * u + nrm[1]! * off, hZ + dir[2]! * u + nrm[2]! * off]
    for (let i = 0; i < n; i++) {
      const role = r(), a = r(), b = r(), c = r()
      let p: [number, number, number], reg = 1
      if (role < 0.3) { // keyboard deck: dotted keys with gaps, a trackpad outline
        let x = (a * 2 - 1) * W, z = (b * 2 - 1) * D
        const kx = (x + W) * 9.5 % 1, kz = (z + D) * 5 % 1
        if ((kx < 0.16 || kz < 0.2) && c < 0.75 && z < D * 0.35) { x = Math.round(x * 9.5) / 9.5; z = Math.round(z * 5) / 5 }
        p = [x, hY, z]; reg = 1
      } else if (role < 0.38) { // underside + front/side lips
        p = c < 0.5 ? [(a * 2 - 1) * W, deckY, (b * 2 - 1) * D] : a < 0.5 ? [(b * 2 - 1) * W, deckY + c * th, D * (a < 0.25 ? 1 : -1)] : [W * (b < 0.5 ? 1 : -1), deckY + c * th, (a * 2 - 1) * D]; reg = 1
      } else if (role < 0.7) { p = lid((a * 2 - 1) * W, 0.03 + b * (LH - 0.06), 0); reg = 0 } // screen face, brightest
      else if (role < 0.82) { p = lid((a * 2 - 1) * W, b * LH, -th); reg = 4 } // lid back
      else if (role < 0.9) { const side = c < 0.5; p = side ? lid((a < 0.5 ? -W : W), b * LH, -th * c * 2) : lid((a * 2 - 1) * W, b < 0.5 ? 0 : LH, -th * c); reg = 0 }
      else { const ang = a * 6.2832; p = [(b * 2 - 1) * W, hY + Math.sin(ang) * 0.018, hZ + Math.cos(ang) * 0.018]; reg = 2 } // hinge barrel
      pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2]; region[i] = reg
    }
    return { pos, region }
  }
}
/** Corners of the open screen in object space (inset a little), used to land the workspace window on the laptop. */
export function laptopScreenCorners(): [number, number, number][] {
  const { W, LH, deckY, th, D } = LAPTOP, t = LAPTOP.open, hY = deckY + th, hZ = -D, ix = 0.05, iu = 0.05
  const pt = (x: number, u: number): [number, number, number] => [x, hY + 0.012 + Math.sin(t) * u, hZ + Math.cos(t) * u]
  return [pt(-W + ix, LH - iu), pt(W - ix, LH - iu), pt(W - ix, iu), pt(-W + ix, iu)]
}

const gens: Record<ShapeName, (n: number) => ShapeData> = { brain, galaxy, orb, board, graph, laptopClosed: laptopGen(false), laptopOpen: laptopGen(true) }
const cache = new Map<string, ShapeData>()
export function getShape(name: ShapeName, n: number): ShapeData {
  const k = name + n; let s = cache.get(k)
  if (!s) { s = gens[name](n); cache.set(k, s) }
  return s
}

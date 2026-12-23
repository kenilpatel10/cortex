import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Member } from '../core/models'
import { isWoman, WOMAN, womanHead } from './look'
import { buildFace, buildHand, dress, shirtColor } from './figure'

/** Deterministic 0..1 from a string, so the same person always looks the same. */
export const hash01 = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296 }
const pick = <T,>(a: T[], r: number): T => a[Math.floor(r * a.length) % a.length]!
const SKIN = [0xf3d9c2, 0xe6bf9b, 0xcf9a72, 0xa8744f, 0x7a5236, 0x5a3b28], HAIR = [0x16110d, 0x2a1c12, 0x47301d, 0x7b5a38, 0xb48a52, 0x6b6b6b, 0x0d0d10]
const std = (c: THREE.ColorRepresentation, r = 0.7, m = 0.05) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })
const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t }

// ---------- limb helpers: two-bone arm reaching a hand target ----------
const _d = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0)
function place(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) { _d.subVectors(b, a); const l = _d.length(); m.position.copy(a).addScaledVector(_d, 0.5); m.scale.y = Math.max(l, 1e-4); m.quaternion.setFromUnitVectors(_up, _d.normalize()) }
function elbow(sh: THREE.Vector3, hand: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
  _d.subVectors(hand, sh); const full = _d.length(), L = Math.min(full, l1 + l2 - 1e-3), dn = _d.clone().divideScalar(full || 1)
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  _n.copy(pole).addScaledVector(dn, -pole.dot(dn)).normalize(); return out.copy(sh).addScaledVector(dn, a).addScaledVector(_n, hgt)
}

export interface Person { group: THREE.Group; update(t: number): void; setCalling(on: boolean): void }

/** A seated person: torso, neck, head with hair and face, two-bone arms that reach the keyboard, legs under the desk. Motion follows real presence. */
export function buildPerson(m: Member, accent: string, deskZ: number): Person {
  const r = hash01(m.id), r2 = hash01(m.name + 'x'), r3 = hash01(m.name + 'y')
  const woman = isWoman(m.name), chestX = woman ? WOMAN.chest : 1.18
  const skin = pick(SKIN, r), hairC = woman ? WOMAN.hair : pick(HAIR, r2), shirt = woman ? new THREE.Color(0x9c3d6e) : shirtColor(r3, accent), pants = new THREE.Color(0x1d2540).offsetHSL(0, 0, (r - 0.5) * 0.06)
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body)
  const HIP = new THREE.Vector3(0, 0.55, 0)
  // legs: thighs forward under the desk, shins down, shoes
  for (const sx of [-1, 1]) {
    const hip = new THREE.Vector3(sx * 0.095, 0.55, 0), knee = new THREE.Vector3(sx * 0.1, 0.56, -0.36), foot = new THREE.Vector3(sx * 0.1, 0.07, -0.42)
    const th = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.062, 1, 10), std(pants, 0.85)); place(th, hip, knee); g.add(th)
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.045, 1, 10), std(pants, 0.85)); place(sh, knee, foot); g.add(sh)
    const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.095, 0.06, 0.2, 3, 0.02), std(0x0e0f14, 0.5)); shoe.position.set(sx * 0.1, 0.03, -0.47); g.add(shoe)
  }
  const pelvis = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.14, 0.26, 3, 0.05), std(pants, 0.85)); pelvis.position.set(0, 0.56, 0); g.add(pelvis)
  // torso pivots at the hip so it can lean
  const torso = new THREE.Group(); torso.position.copy(HIP); body.add(torso)
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 6, 16), std(shirt, 0.75)); chest.scale.set(chestX, 1, 0.74); chest.position.y = 0.3; torso.add(chest)
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(woman ? 0.052 : 0.06, woman ? WOMAN.shoulder : 0.3, 4, 10), std(shirt, 0.75)); shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 0.5; torso.add(shoulders)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), std(skin, 0.7)); neck.position.y = 0.6; torso.add(neck)
  // head
  const head = new THREE.Group(); head.position.y = 0.7; torso.add(head)
  const face = buildFace(head, skin, r3, -1)
  dress(torso, shirt, pants, woman)
  const hairM = std(hairC, 0.55)
  if (woman) womanHead(head, hairM, -1); else {
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.117, 24, 14, 0, Math.PI * 2, 0, Math.PI * (r2 < 0.12 ? 0.36 : 0.45)), hairM); cap.scale.set(0.97, 1.13, 1.04); cap.position.y = 0.04; cap.rotation.x = 0.32; head.add(cap)
  if (r3 > 0.55 && r2 >= 0.12) { const back = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), hairM); back.scale.set(1, 1.15, 0.8); back.position.set(0, -0.01, 0.045); head.add(back) } // longer hair at the back
  if (r3 > 0.86) { const bun = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), hairM); bun.position.set(0, 0.14, 0.06); head.add(bun) }
  }
  // smile: a lower half-ring for a mouth, brows, and a little warmth in the cheeks
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0052, 6, 18, Math.PI), std(woman ? WOMAN.lips : 0x5c2626, 0.6)); mouth.rotation.z = Math.PI; mouth.position.set(0, -0.012, -0.1); head.add(mouth)
  for (const sx of [-1, 1]) { const brow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.006, 0.006), hairM); brow.position.set(sx * 0.036, 0.075, -0.1); brow.rotation.z = sx * -0.12; head.add(brow); const ch = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), std(0xe58b8b, 0.9)); ch.scale.set(1, 0.7, 0.4); ch.position.set(sx * 0.062, 0.0, -0.09); (ch.material as THREE.MeshStandardMaterial).transparent = true; (ch.material as THREE.MeshStandardMaterial).opacity = 0.45; head.add(ch) }
  if (m.name.length % 4 === 0 && r > 0.4) { const gl = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 18), std(0x14161c, 0.3, 0.6)); gl.position.set(-0.036, 0.045, -0.105); const gr = gl.clone(); gr.position.x = 0.036; head.add(gl, gr) } // glasses on some
  // arms: upper (sleeve), forearm (skin), hand
  const L1 = 0.3, L2 = 0.29
  const arms = [-1, 1].map((sx) => {
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 1, 10), std(shirt, 0.75)), fo = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 1, 10), std(skin, 0.7)), hand = buildHand(skin)
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), std(shirt, 0.75)); g.add(up, fo, hand, joint)
    return { sx, up, fo, hand, joint, sh: new THREE.Vector3(), el: new THREE.Vector3(), hp: new THREE.Vector3() }
  })
  const seed = r * 100, pole = new THREE.Vector3(), tgt = new THREE.Vector3()
  const calm = m.presence === 'away', busy = m.presence === 'busy'
  const sh0 = new THREE.Vector3(); let call = 0, calling = false
  const update = (t: number) => {
    const typing = calm ? 0 : busy ? 1 : 0.55 * (0.5 + 0.5 * Math.sin(t * 0.37 + seed)) + 0.2 // bursts of work for active people
    const breathe = Math.sin(t * 1.3 + seed) * 0.5 + 0.5
    face.blink(t)
    chest.scale.set(chestX + breathe * 0.012, 1 + breathe * 0.012, 0.74 + breathe * 0.01)
    call += ((calling ? 1 : 0) - call) * 0.07
    mouth.scale.set(1 + call * 0.35, 1 + call * 0.5, 1)
    const lean = calm ? 0.12 : busy ? -0.26 : -0.13 + Math.sin(t * 0.21 + seed) * 0.03
    torso.rotation.x = lean
    // look: at the screen, with slow glances; away people look aside
    const ly = calm ? Math.sin(t * 0.18 + seed) * 0.5 : Math.sin(t * 0.33 + seed) * 0.07 + (Math.sin(t * 0.09 + seed * 2) > 0.93 ? 0.35 : 0)
    const lx = calm ? 0.1 : (busy ? 0.16 : 0.07) + Math.sin(t * 0.8 + seed) * 0.015 - lean * 0.9
    head.rotation.y = ly * (1 - call) + Math.sin(t * 2.2) * 0.06 * call; head.rotation.x = lx * (1 - call) + (-0.05 - lean * 0.9) * call // lift the face to the room when calling
    const c = Math.cos(lean), s = Math.sin(lean)
    for (const a of arms) {
      // shoulder in avatar space: torso is pivoted at the hip
      sh0.set(a.sx * (woman ? WOMAN.armX : 0.2), 0.5, 0); a.sh.set(sh0.x, HIP.y + sh0.y * c - sh0.z * s, HIP.z + sh0.y * s + sh0.z * c)
      if (calm) tgt.set(a.sx * 0.13, 0.7, -0.18 + Math.sin(t * 0.6 + seed) * 0.01) // hands resting in the lap
      else {
        const f = 6 + a.sx * 1.7 + (busy ? 5 : 0), key = Math.max(0, Math.sin(t * f + seed + a.sx)) * typing
        tgt.set(a.sx * 0.085 + Math.sin(t * 2.1 + a.sx) * 0.012 * typing, 0.8 + key * 0.012, deskZ - 0.01 + Math.sin(t * 3.1 + seed + a.sx) * 0.014 * typing)
      }
      if (a.sx > 0 && call > 0.01) { const wv = Math.sin(t * 7); tgt.lerp(_e.set(0.3 + wv * 0.05, 1.5 + Math.abs(wv) * 0.03, -0.12), Math.min(1, call)) } // right hand up, waving
      a.hp.copy(tgt); pole.set(a.sx * 0.9, -0.7, 0.4)
      elbow(a.sh, a.hp, L1, L2, pole, a.el)
      place(a.up, a.sh, a.el); place(a.fo, a.el, a.hp); a.joint.position.copy(a.el); a.hand.position.copy(a.hp).add(_e.set(0, 0.006, -0.025)); a.hand.rotation.x = -0.1; a.hand.position.z += 0.07
    }
  }
  update(0)
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  return { group: g, update, setCalling: (on) => { calling = on } }
}

// ---------- laptop ----------
let kbTex: THREE.CanvasTexture | null = null, chromeCache = new Map<string, THREE.CanvasTexture>(), codeTex: THREE.CanvasTexture | null = null
const keyboard = () => kbTex ??= canvasTex(512, 340, (c) => {
  c.fillStyle = '#2a2d36'; c.fillRect(0, 0, 512, 340)
  const rows = [14, 14, 14, 13, 12], y0 = 14, kh = 40, gap = 6
  rows.forEach((n, ri) => { const kw = (512 - 28 - gap * (n - 1)) / n; for (let i = 0; i < n; i++) { c.fillStyle = '#0d0f15'; c.beginPath(); c.roundRect(14 + i * (kw + gap), y0 + ri * (kh + gap), kw, kh, 5); c.fill(); c.fillStyle = 'rgba(255,255,255,.10)'; c.fillRect(14 + i * (kw + gap) + 8, y0 + ri * (kh + gap) + kh * 0.45, kw - 16, 3) } })
  c.fillStyle = '#0d0f15'; c.beginPath(); c.roundRect(14 + 3 * 36, y0 + 5 * (kh + gap), 512 - 28 - 6 * 36, kh, 5); c.fill() // space bar
  c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 2; c.beginPath(); c.roundRect(176, 268, 160, 62, 6); c.stroke() // trackpad
})
const codeLines = () => codeTex ??= (() => {
  const t = canvasTex(256, 1024, (c) => {
    c.fillStyle = '#0b1020'; c.fillRect(0, 0, 256, 1024); const cols = ['#6aa9ff', '#c792ea', '#7fdbca', '#ffcb6b', '#8a96b8', '#f78c6c']; let s = 7
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
    for (let y = 8, i = 0; y < 1020; y += 16, i++) { let x = 10 + (Math.floor(rnd() * 3)) * 14; if (rnd() < 0.12) continue; for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) { const w = 14 + rnd() * 46; c.fillStyle = cols[Math.floor(rnd() * cols.length)]!; c.globalAlpha = 0.85; c.fillRect(x, y, w, 6); x += w + 6 }; c.globalAlpha = 1 }
  }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 0.24); return t
})()
function chrome(accent: string, kind: 'ide' | 'lock', initials: string): THREE.CanvasTexture {
  const key = `${accent}|${kind}|${kind === 'lock' ? initials : ''}`; const hit = chromeCache.get(key); if (hit) return hit
  const t = canvasTex(512, 336, (c) => {
    c.fillStyle = '#0b1020'; c.fillRect(0, 0, 512, 336)
    if (kind === 'ide') {
      c.fillStyle = '#131a31'; c.fillRect(0, 0, 512, 22); ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.arc(14 + i * 15, 11, 4, 0, 7); c.fill() })
      c.fillStyle = '#0f1630'; c.fillRect(0, 22, 90, 314); for (let i = 0; i < 10; i++) { c.fillStyle = i === 3 ? accent : '#2a3558'; c.globalAlpha = i === 3 ? 0.9 : 0.8; c.fillRect(12, 40 + i * 24, 40 + (i * 17) % 34, 6) } c.globalAlpha = 1
      c.fillStyle = accent; c.globalAlpha = 0.9; c.fillRect(90, 22, 3, 314); c.globalAlpha = 1; c.fillStyle = '#131a31'; c.fillRect(0, 316, 512, 20)
    } else {
      const gr = c.createRadialGradient(256, 150, 10, 256, 150, 220); gr.addColorStop(0, accent + '55'); gr.addColorStop(1, '#0b1020'); c.fillStyle = gr; c.fillRect(0, 0, 512, 336)
      c.fillStyle = 'rgba(255,255,255,.14)'; c.beginPath(); c.arc(256, 140, 46, 0, 7); c.fill(); c.fillStyle = '#e6ecff'; c.font = '600 40px Inter, sans-serif'; c.textAlign = 'center'; c.fillText(initials, 256, 155)
      c.fillStyle = 'rgba(255,255,255,.25)'; c.beginPath(); c.roundRect(176, 220, 160, 12, 6); c.fill()
    }
  })
  chromeCache.set(key, t); return t
}
const OFF = (k: number) => ({ polygonOffset: true, polygonOffsetFactor: -k, polygonOffsetUnits: -k })

export interface Laptop { group: THREE.Group; pivot: THREE.Object3D; screen: THREE.Mesh; rest: number; setBright(v: number): void; update(t: number): void; lid: THREE.Mesh; base: THREE.Mesh; glow: THREE.Sprite }
/** MacBook-like laptop: rounded aluminium shell, real keyboard and trackpad, hinge, bezel, glowing logo, and a screen that scrolls code or shows a lock screen. */
export function buildLaptop(m: Member, accent: string, LID_OPEN: number): Laptop {
  const group = new THREE.Group(), alu = std(0xc9ced9, 0.32, 0.9)
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.014, 0.235, 3, 0.005), alu); base.position.set(0, 0.774 + 0.007, 0.05); group.add(base)
  const kb = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.198), new THREE.MeshStandardMaterial({ map: keyboard(), roughness: 0.8, ...OFF(1) })); kb.rotation.x = -Math.PI / 2; kb.position.set(0, 0.7888, 0.062); group.add(kb)
  const pivot = new THREE.Object3D(); pivot.position.set(0, 0.774 + 0.014, 0.05 - 0.115); group.add(pivot)
  const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.3, 10), std(0x8e94a3, 0.4, 0.9)); hinge.rotation.z = Math.PI / 2; hinge.position.set(0, 0.774 + 0.016, 0.05 - 0.115); group.add(hinge)
  const lid = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.008, 0.23, 3, 0.003), alu); lid.position.set(0, 0.004, 0.115); pivot.add(lid)
  const logo = new THREE.Mesh(new THREE.CircleGeometry(0.017, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, ...OFF(2) })); logo.rotation.x = -Math.PI / 2; logo.position.set(0, 0.0042, 0.115); pivot.add(logo)
  const bezel = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.22), new THREE.MeshBasicMaterial({ color: 0x040509, ...OFF(1) })); bezel.rotation.x = Math.PI / 2; bezel.position.set(0, -0.0004, 0.115); pivot.add(bezel)
  const scrM = new THREE.MeshBasicMaterial({ color: 0x0b1020, ...OFF(2) }), screen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.21), scrM); screen.rotation.x = Math.PI / 2; screen.position.set(0, -0.0006, 0.115); pivot.add(screen)
  const initials = m.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase(), lock = m.presence === 'away'
  const chromeM = new THREE.MeshBasicMaterial({ map: chrome(accent, lock ? 'lock' : 'ide', initials), transparent: true, ...OFF(3) }), chromeP = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.21), chromeM); chromeP.rotation.x = Math.PI / 2; chromeP.position.set(0, -0.0007, 0.115); pivot.add(chromeP)
  let codeM: THREE.MeshBasicMaterial | null = null, ct: THREE.Texture | null = null
  if (!lock) { ct = codeLines().clone(); ct.needsUpdate = true; ct.offset.y = hash01(m.id); codeM = new THREE.MeshBasicMaterial({ map: ct, ...OFF(4) }); const cp = new THREE.Mesh(new THREE.PlaneGeometry(0.215, 0.18), codeM); cp.rotation.x = Math.PI / 2; cp.position.set(0.045, -0.0008, 0.115 + 0.002); pivot.add(cp) }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(64, 64, (c) => { const gr = c.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64) }), color: accent, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: m.presence === 'busy' ? 0.3 : m.presence === 'online' ? 0.22 : m.presence === 'away' ? 0.08 : 0 }))
  glow.scale.set(0.6, 0.45, 1); glow.position.set(0, 0.93, 0.12); group.add(glow)
  const rest = m.presence === 'leave' ? 0 : (100 * Math.PI) / 180
  pivot.rotation.x = -rest
  const lit = { v: m.presence === 'leave' ? 0 : lock ? 0.4 : 1 }
  const apply = (v: number) => { lit.v = v; chromeM.color.setScalar(v); scrM.color.setScalar(v); codeM?.color.setScalar(v); logo.material.opacity = 0.35 + 0.55 * Math.min(1, v + 0.3) }
  apply(lit.v)
  const speed = m.presence === 'busy' ? 0.055 : 0.02
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).material.hasOwnProperty('map')) { o.castShadow = true } })
  base.castShadow = lid.castShadow = true
  void LID_OPEN
  return { group, pivot, screen, rest, setBright: apply, lid, base, glow, update: (t) => { if (ct && lit.v > 0.5) ct.offset.y = (ct.offset.y - speed * 0.016 * (0.4 + 0.6 * Math.max(0, Math.sin(t * 0.7 + ct.offset.x)))) % 1 } }
}

/** A few desk props, chosen per person so the room does not look cloned. */
export function buildProps(m: Member): THREE.Group {
  const r = hash01(m.id + 'p'), g = new THREE.Group()
  if (r > 0.35) { const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.085, 14), std(pick([0xf2f2f2, 0xd9485a, 0x3b82f6, 0x2a9d6f], r * 3), 0.4)); mug.position.set(0.56, 0.8, 0.12); const hd = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 12, Math.PI), std(0xdddddd, 0.4)); hd.position.set(0.595, 0.8, 0.12); hd.rotation.z = -Math.PI / 2; g.add(mug, hd) }
  if (r > 0.55) { const nb = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.014, 0.23, 2, 0.004), std(pick([0xe9d8a6, 0x9fb7e8, 0xf0a3a3], r * 7), 0.9)); nb.position.set(-0.55, 0.782, 0.05); nb.rotation.y = 0.25; g.add(nb); const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 6), std(0x1a1a1a)); pen.rotation.set(0, 0.2, Math.PI / 2); pen.position.set(-0.52, 0.794, 0.08); g.add(pen) }
  if (r < 0.7) { const ms = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), std(0xdfe3ea, 0.35, 0.5)); ms.scale.set(0.8, 0.45, 1.25); ms.position.set(0.3, 0.79, 0.14); g.add(ms) }
  if (r > 0.8) { const ph = new THREE.Mesh(new RoundedBoxGeometry(0.07, 0.008, 0.14, 2, 0.01), std(0x0c0e14, 0.3, 0.4)); ph.position.set(-0.3, 0.78, 0.2); ph.rotation.y = -0.4; g.add(ph) }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  return g
}

import * as THREE from 'three'

/** Shared, finer body parts for the 3D people: a shaped head, eyes that blink, a bridged nose, ears, and hands with fingers. All drawn from shapes, no photos. */

const skinMats = new Map<number, THREE.MeshStandardMaterial>()
/** Skin material, one per tone (shared, so many people cost no extra shaders). */
export const skinMat = (c: number): THREE.MeshStandardMaterial => {
  let m = skinMats.get(c); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0 }); skinMats.set(c, m) } return m
}
const eyeWhite = new THREE.MeshStandardMaterial({ color: 0xf4f1ec, roughness: 0.25 })
const dark = new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.25 })
const IRIS = [0x3a2616, 0x4a3320, 0x2f4a3a, 0x2c4560, 0x55555e]
const irisMats = IRIS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 }))

let headGeo: THREE.BufferGeometry | null = null
/** A skull that narrows to a jaw and chin, instead of a plain ball. */
function headGeometry(): THREE.BufferGeometry {
  if (headGeo) return headGeo
  const g = new THREE.SphereGeometry(0.108, 32, 24); g.scale(0.95, 1.12, 1); g.translate(0, 0.03, 0)
  const p = g.attributes.position!, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const t = THREE.MathUtils.clamp(-(v.y - 0.03) / 0.12, 0, 1) // 0 at the eyes, 1 at the chin
    const k = t * t; v.x *= 1 - 0.3 * k; v.z *= 1 - 0.1 * k
    if (v.z * 1 !== 0) v.y += 0.004 * Math.abs(v.x) * 10 * k // soft angle at the jaw
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals(); return (headGeo = g)
}

export interface Face { blink(t: number): void }
/** Fit the face to a head group. `f` is the way it points: +1 standing (toward +z), -1 seated (toward -z). Eyes keep the positions the lashes and brows were built for. */
export function buildFace(head: THREE.Group, skinHex: number, seed: number, f: 1 | -1): Face {
  const sk = skinMat(skinHex)
  head.add(new THREE.Mesh(headGeometry(), sk))
  const iris = irisMats[Math.floor(seed * IRIS.length) % IRIS.length]!, lids: THREE.Mesh[] = []
  for (const sx of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(sx * 0.036, 0.045, f * 0.092); head.add(eye)
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 16, 12), eyeWhite); ball.scale.set(1.12, 0.85, 0.7); eye.add(ball)
    const ir = new THREE.Mesh(new THREE.CircleGeometry(0.0078, 18), iris); ir.position.z = f * 0.0098; ir.rotation.y = f < 0 ? Math.PI : 0; eye.add(ir)
    const pu = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 14), dark); pu.position.z = f * 0.0101; pu.rotation.y = ir.rotation.y; eye.add(pu)
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0158, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), sk); lid.scale.set(1.12, 0.95, 0.82); lid.position.y = 0.002; lid.rotation.x = f * -0.6; eye.add(lid); lid.userData.open = true; lids.push(lid)
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10), sk); ear.scale.set(0.5, 1, 0.8); ear.position.set(sx * 0.1, 0.022, 0.0); head.add(ear)
  }
  // nose: a bridge and a tip with two wings
  const bridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0085, 0.03, 4, 8), sk); bridge.position.set(0, 0.026, f * 0.101); bridge.rotation.x = f * 0.28; head.add(bridge)
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 12, 10), sk); tip.scale.set(0.95, 0.85, 1.05); tip.position.set(0, 0.003, f * 0.113); head.add(tip)
  for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), sk); w.position.set(sx * 0.0115, 0.0, f * 0.106); head.add(w) }
  const next = 2 + seed * 4; let bt = next, closed = 0
  return { blink: (t) => { // a quick close every few seconds
    if (t >= bt) { closed = t; bt = t + 2.2 + ((Math.sin(t * 12.9898 + seed * 78) * 43758.5) % 1 + 1) % 1 * 3.5 }
    const e = t - closed, c = e < 0.14 ? Math.sin((e / 0.14) * Math.PI) : 0
    for (const l of lids) { l.scale.y = 0.95 + c * 0.0; l.rotation.x = f * (-0.6 + c * 1.95) }
  } }
}

/** A hand with four fingers and a thumb, slightly curled. Origin at the wrist; fingers point to -z. */
export function buildHand(skinHex: number, scale = 1): THREE.Group {
  const sk = skinMat(skinHex), g = new THREE.Group()
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.02, 0.07), sk); palm.position.z = -0.035; g.add(palm)
  const lens = [0.05, 0.058, 0.054, 0.042]
  lens.forEach((l, i) => { const fg = new THREE.Mesh(new THREE.CapsuleGeometry(0.0082, l * 0.62, 3, 6), sk); fg.rotation.x = Math.PI / 2 + 0.28; fg.position.set(-0.025 + i * 0.0165, -0.002, -0.07 - l * 0.34); g.add(fg); const tp = new THREE.Mesh(new THREE.CapsuleGeometry(0.0078, l * 0.34, 3, 6), sk); tp.rotation.x = Math.PI / 2 + 0.75; tp.position.set(-0.025 + i * 0.0165, -0.012, -0.07 - l * 0.74); g.add(tp) })
  const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.03, 3, 6), sk); th.rotation.set(Math.PI / 2 - 0.2, 0, -0.7); th.position.set(0.04, -0.002, -0.04); g.add(th)
  g.scale.setScalar(scale); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } }); return g
}

/** Shirt colours that read clearly against every skin tone (no tans or peaches), with a trace of the team colour so pods still feel related. */
const SHIRTS = [0xe8e4da, 0x2b3350, 0x4f6f94, 0x7a3b4a, 0x3a5a48, 0x8a8f99, 0x24272e, 0x5b4a8a, 0x2f6f73]
export const shirtColor = (r: number, accent: string): THREE.Color => new THREE.Color(SHIRTS[Math.floor(r * SHIRTS.length) % SHIRTS.length]!).lerp(new THREE.Color(accent), 0.06)

/** Collar and belt, so the torso has a silhouette and the shirt does not melt into the trousers. */
export function dress(torso: THREE.Object3D, shirt: THREE.Color, pants: THREE.Color, woman: boolean) {
  const cloth = new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.8 })
  if (!woman) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.015, 8, 20), cloth); collar.rotation.x = Math.PI / 2; collar.position.y = 0.55; collar.scale.set(1, 1, 0.8); torso.add(collar)
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.028, 24), new THREE.MeshStandardMaterial({ color: new THREE.Color(pants).multiplyScalar(0.4), roughness: 0.5 })); belt.scale.set(1.03, 1, 0.78); belt.position.y = 0.02; torso.add(belt)
  }
}

import * as THREE from 'three'

/** Looks the team has told us about. A name is never used to guess: only people listed here get the woman figure. */
const WOMEN = new Set(['krinal patel'])
export const isWoman = (name: string): boolean => WOMEN.has(name.trim().toLowerCase())
export const WOMAN = { hair: 0x1b110c, lips: 0xc0505f, chest: 1.0, shoulder: 0.23, armX: 0.172 }

const std = (c: THREE.ColorRepresentation, r = 0.6, m = 0.05) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })

/** Long side-parted hair, lashes, lips and small earrings on a head group. `f` is the way the face points: +1 standing, -1 seated. */
export function womanHead(head: THREE.Group, hair: THREE.Material, f: 1 | -1) {
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, s: [number, number, number] = [1, 1, 1], rz = 0) => {
    const o = new THREE.Mesh(g, m); o.position.set(x, y, z * f); o.scale.set(...s); o.rotation.z = rz; head.add(o); return o
  }
  // volume over the crown and a sweep across the forehead from a side part
  const crown = add(new THREE.SphereGeometry(0.122, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), hair, 0, 0.042, -0.006, [1.0, 1.14, 1.05]); crown.rotation.x = -0.42 * f
  add(new THREE.SphereGeometry(0.05, 18, 12), hair, -0.032, 0.128, 0.068, [1.7, 0.5, 0.75], 0.34)
  add(new THREE.SphereGeometry(0.036, 14, 10), hair, 0.068, 0.118, 0.056, [1.1, 0.55, 0.8], -0.62)
  // length: a soft fall down the back, and a lock each side that rests on the shoulders
  add(new THREE.CapsuleGeometry(0.095, 0.17, 8, 20), hair, 0, -0.055, -0.062, [1.18, 1, 0.55])
  for (const sx of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.03, 0.17, 6, 12), hair, sx * 0.108, -0.045, -0.028, [0.9, 1, 1.05], sx * 0.13)
    add(new THREE.SphereGeometry(0.034, 12, 10), hair, sx * 0.121, -0.14, -0.018, [0.95, 1.2, 1])
    add(new THREE.BoxGeometry(0.03, 0.0042, 0.004), std(0x0b0807, 0.4), sx * 0.039, 0.058, 0.106, [1, 1, 1], sx * 0.2) // lashes
    add(new THREE.SphereGeometry(0.0095, 10, 8), std(0xe9c46a, 0.25, 0.85), sx * 0.108, -0.004, 0.022) // earrings
    const blush = add(new THREE.SphereGeometry(0.016, 8, 6), std(0xe58b8b, 0.9), sx * 0.062, 0.002, 0.09, [1, 0.7, 0.4])
    Object.assign(blush.material as THREE.MeshStandardMaterial, { transparent: true, opacity: 0.4 })
  }
  add(new THREE.SphereGeometry(0.017, 12, 8), std(WOMAN.lips, 0.4), 0, -0.037, 0.092, [1.25, 0.42, 0.5])
}

/** The flared hem of a kurti, for the standing figure. */
export function kurtiHem(color: THREE.ColorRepresentation): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.232, 0.36, 28, 1, true), new THREE.MeshStandardMaterial({ color, roughness: 0.75, side: THREE.DoubleSide }))
  m.scale.z = 0.7; return m
}

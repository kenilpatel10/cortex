import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/** Realism helpers for the Office: image-based reflections, a worn wooden floor, leafy plants that sway, and dust drifting through the light. */

/** Soft studio reflections for every metal and glossy surface (desk legs, laptops, the chair base). */
export function addEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, intensity = 0.2) {
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(new RoomEnvironment(), 0.04)
  scene.environment = rt.texture; scene.environmentIntensity = intensity; pm.dispose()
}

const noise = (g: CanvasRenderingContext2D, w: number, h: number, a: number, n: number) => { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 14) } }

/** Dark oak planks with grain, plus a matching roughness map so the boards catch the light unevenly. */
export function plankFloor(w: number, d: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const S = 1024, planks = 8, mk = (paint: (g: CanvasRenderingContext2D, i: number, x: number) => void, srgb: boolean) => {
    const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!
    for (let i = 0; i < planks; i++) { const x = (i * S) / planks, pw = S / planks; paint(g, i, x); g.fillStyle = srgb ? 'rgba(0,0,0,.55)' : 'rgb(40,40,40)'; g.fillRect(x, 0, 2, S); for (let k = 0; k < 2; k++) { const y = ((i * 0.37 + k * 0.5) % 1) * S; g.fillStyle = srgb ? 'rgba(0,0,0,.5)' : 'rgb(40,40,40)'; g.fillRect(x, y, pw, 2) } }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(w / 4, d / 4); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t
  }
  const rnd = (i: number) => { const x = Math.sin(i * 91.7) * 43758.5; return x - Math.floor(x) }
  const map = mk((g, i, x) => { const l = 12 + rnd(i) * 7; g.fillStyle = `hsl(24 38% ${l}%)`; g.fillRect(x, 0, S / planks, S); g.save(); g.beginPath(); g.rect(x, 0, S / planks, S); g.clip(); noise(g, S, S, 0.07, 1800); g.restore() }, true)
  const rough = mk((g, i, x) => { const v = 120 + rnd(i + 9) * 70; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, S / planks, S) }, false)
  return { map, rough }
}

/** A potted plant: a clump of leaf blades that sway a little, each on its own rhythm. Returns the group and its per-frame update. */
export function leafyPlant(x: number, z: number, seed: number): { group: THREE.Group; update: (t: number) => void } {
  const group = new THREE.Group(); group.position.set(x, 0, z)
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.17, 0.36, 24), new THREE.MeshStandardMaterial({ color: 0x232c4a, roughness: 0.45, metalness: 0.1 })); pot.position.y = 0.18; pot.castShadow = pot.receiveShadow = true; group.add(pot)
  const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 20), new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 1 })); soil.position.y = 0.36; group.add(soil)
  const geo = new THREE.SphereGeometry(1, 10, 8); geo.scale(0.07, 0.4, 0.015); geo.translate(0, 0.4, 0) // a blade, hinged at its base
  const leaves: { m: THREE.Mesh; ph: number; base: number }[] = [], n = 16
  for (let i = 0; i < n; i++) {
    const r = (k: number) => { const v = Math.sin((seed + i) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v) }
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.31 + r(1) * 0.07, 0.5, 0.2 + r(2) * 0.1), roughness: 0.6, side: THREE.DoubleSide }))
    const lean = 0.25 + r(3) * 0.75, s = 0.8 + r(4) * 0.6
    m.position.y = 0.36; m.rotation.set(lean, (i / n) * Math.PI * 2 + r(5), 0, 'YXZ'); m.scale.setScalar(s); m.castShadow = true; group.add(m); leaves.push({ m, ph: r(6) * 6.28, base: lean })
  }
  return { group, update: (t) => { for (const l of leaves) l.m.rotation.x = l.base + Math.sin(t * 0.9 + l.ph) * 0.045 } }
}

/** Specks of dust turning slowly in the light: cheap depth and life. */
export function dustMotes(w: number, d: number, count = 160): { points: THREE.Points; update: (t: number) => void } {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count)
  for (let i = 0; i < count; i++) { pos[i * 3] = (Math.random() - 0.5) * w; pos[i * 3 + 1] = 0.4 + Math.random() * 3.2; pos[i * 3 + 2] = (Math.random() - 0.5) * d; seed[i] = Math.random() * 100 }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff1d6, size: 0.025, transparent: true, opacity: 0.25, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending }))
  const base = pos.slice()
  return { points, update: (t) => { const p = g.attributes.position!.array as Float32Array; for (let i = 0; i < count; i++) { const s = seed[i]!; p[i * 3] = base[i * 3]! + Math.sin(t * 0.07 + s) * 0.5; p[i * 3 + 1] = base[i * 3 + 1]! + Math.sin(t * 0.11 + s * 1.7) * 0.25; p[i * 3 + 2] = base[i * 3 + 2]! + Math.cos(t * 0.06 + s) * 0.5 } g.attributes.position!.needsUpdate = true } }
}

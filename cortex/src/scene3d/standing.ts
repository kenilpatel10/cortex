import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { hash01 } from './rig'
import { buildFace, buildHand, dress, shirtColor } from './figure'
import { isWoman, kurtiHem, WOMAN, womanHead } from './look'

/** A standing person holding an open laptop in the crook of one arm, typing with the other. Faces +z (the camera). Idle motion only: breathing, weight shift, glances, typing bursts. */
const SKIN = [0xf3d9c2, 0xe6bf9b, 0xcf9a72, 0xa8744f, 0x7a5236, 0x5a3b28], HAIR = [0x16110d, 0x2a1c12, 0x47301d, 0x7b5a38, 0xb48a52, 0x6b6b6b, 0x0d0d10]
const pick = <T,>(a: T[], r: number): T => a[Math.floor(r * a.length) % a.length]!
const std = (c: THREE.ColorRepresentation, r = 0.7, m = 0.05) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m })
const _d = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0)
function place(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) { _d.subVectors(b, a); const l = _d.length(); m.position.copy(a).addScaledVector(_d, 0.5); m.scale.y = Math.max(l, 1e-4); m.quaternion.setFromUnitVectors(_up, _d.normalize()) }
function elbow(sh: THREE.Vector3, hand: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
  _d.subVectors(hand, sh); const full = _d.length(), L = Math.min(full, l1 + l2 - 1e-3), dn = _d.clone().divideScalar(full || 1)
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  _n.copy(pole).addScaledVector(dn, -pole.dot(dn)).normalize(); return out.copy(sh).addScaledVector(dn, a).addScaledVector(_n, hgt)
}
const screenTex = (accent: string, ini: string) => { const c = document.createElement('canvas'); c.width = 256; c.height = 170; const g = c.getContext('2d')!
  g.fillStyle = '#0b1020'; g.fillRect(0, 0, 256, 170); g.fillStyle = '#131a31'; g.fillRect(0, 0, 256, 12); ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(8 + i * 9, 6, 2.5, 0, 7); g.fill() })
  const cols = [accent, '#6aa9ff', '#c792ea', '#7fdbca', '#ffcb6b']; let s = ini.charCodeAt(0) * 97
  for (let y = 22; y < 160; y += 9) { let x = 14 + ((s = (s * 16807) % 2147483647) % 3) * 10; for (let k = 0; k < 3; k++) { const w = 10 + (s = (s * 16807) % 2147483647) % 36; g.fillStyle = cols[s % cols.length]!; g.globalAlpha = 0.85; g.fillRect(x, y, w, 4); x += w + 5 } g.globalAlpha = 1 }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t }

export interface Standing { group: THREE.Group; update(t: number, focus: number, lx?: number, ly?: number): void; hands: THREE.Object3D; screen: THREE.Mesh; restLid: number; setLid(a: number): void; solo(on: boolean): void }

export function buildStanding(name: string, id: string, accent: string, away: boolean): Standing {
  const r = hash01(id), r2 = hash01(name + 'x'), r3 = hash01(name + 'y')
  const woman = isWoman(name), skin = pick(SKIN, r), hairC = woman ? WOMAN.hair : pick(HAIR, r2), chestX = woman ? WOMAN.chest : 1.18
  const shirt = woman ? new THREE.Color(0x9c3d6e) : shirtColor(r3, accent)
  const pants = new THREE.Color(pick([0x1d2540, 0x2a2a30, 0x3a3326, 0x233044], r2)); if (away) { shirt.lerp(new THREE.Color(0x555a66), 0.6); pants.lerp(new THREE.Color(0x33363d), 0.5) }
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body)
  const HIPY = 0.93
  for (const sx of [-1, 1]) {
    const hip = new THREE.Vector3(sx * 0.09, HIPY, 0), foot = new THREE.Vector3(sx * 0.1, 0.07, 0)
    const th = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.058, 1, 14), std(pants, 0.85)); place(th, hip, new THREE.Vector3(sx * 0.095, 0.5, 0.01)); g.add(th)
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 1, 10), std(pants, 0.85)); place(sh, new THREE.Vector3(sx * 0.095, 0.5, 0.01), foot); g.add(sh)
    const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.07, 0.24, 3, 0.025), std(0x0e0f14, 0.5)); shoe.position.set(sx * 0.1, 0.035, 0.04); g.add(shoe)
  }
  const pelvis = new THREE.Mesh(new RoundedBoxGeometry(0.33, 0.15, 0.22, 3, 0.05), std(pants, 0.85)); pelvis.position.set(0, HIPY, 0); pelvis.scale.set(woman ? 0.74 : 0.88, 0.85, woman ? 0.74 : 0.88); body.add(pelvis)
  const torso = new THREE.Group(); torso.position.set(0, HIPY, 0); body.add(torso)
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 6, 16), std(shirt, 0.75)); chest.scale.set(chestX, 1, 0.72); chest.position.y = 0.3; torso.add(chest)
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(woman ? 0.052 : 0.06, woman ? WOMAN.shoulder : 0.3, 4, 10), std(shirt, 0.75)); shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 0.5; torso.add(shoulders)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 10), std(skin, 0.7)); neck.position.y = 0.6; torso.add(neck)
  const head = new THREE.Group(); head.position.y = 0.7; torso.add(head)
  const face = buildFace(head, skin, r3, 1)
  dress(torso, shirt, pants, woman)
  const hairM = std(hairC, 0.55)
  if (woman) { womanHead(head, hairM, 1); const hem = kurtiHem(shirt); hem.position.set(0, HIPY - 0.08, 0); body.add(hem) } else {
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.117, 24, 14, 0, Math.PI * 2, 0, Math.PI * (r2 < 0.12 ? 0.36 : 0.45)), hairM); cap.scale.set(0.97, 1.13, 1.04); cap.position.y = 0.04; cap.rotation.x = -0.32; head.add(cap)
  if (r3 > 0.55 && r2 >= 0.12) { const back = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), hairM); back.scale.set(1, 1.15, 0.8); back.position.set(0, -0.01, -0.045); head.add(back) }
  if (r3 > 0.86) { const bun = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), hairM); bun.position.set(0, 0.14, -0.06); head.add(bun) }
  }
  for (const sx of [-1, 1]) {
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.006, 0.006), hairM); brow.position.set(sx * 0.036, 0.075, 0.1); brow.rotation.z = sx * 0.12; if (woman) brow.scale.y = 0.65; head.add(brow)
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0052, 6, 18, Math.PI), std(woman ? WOMAN.lips : 0x5c2626, 0.6)); mouth.rotation.z = Math.PI; mouth.scale.setScalar(0.85); mouth.position.set(0, -0.012, 0.1); head.add(mouth)

  // laptop held at waist height, screen toward the holder; the lid back (with an accent mark) faces the audience
  const lap = new THREE.Group(); lap.position.set(0.0, 1.06, 0.3); lap.rotation.x = -0.12; g.add(lap)
  const alu = std(away ? 0x6a6f7a : 0xb9bfcc, 0.35, 0.8)
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.016, 0.23, 3, 0.006), alu); lap.add(base)
  const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.14), new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.8 })); keys.rotation.x = -Math.PI / 2; keys.position.set(0, 0.0085, -0.02); lap.add(keys)
  const hinge = new THREE.Group(); hinge.position.set(0, 0.008, 0.115); hinge.rotation.x = away ? -1.55 : 0.32; lap.add(hinge)
  const lid = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.225, 0.01, 3, 0.005), alu); lid.position.y = 0.113; hinge.add(lid)
  const ini = name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('')
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.205), new THREE.MeshBasicMaterial({ map: screenTex(accent, ini), toneMapped: false })); scr.rotation.y = Math.PI; scr.position.set(0, 0.113, -0.0055); scr.visible = !away; hinge.add(scr)
  const mark = new THREE.Mesh(new THREE.CircleGeometry(0.026, 24), new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: away ? 0.1 : 0.9, roughness: 0.4 })); mark.position.set(0, 0.113, 0.0056); hinge.add(mark)
  const glow = new THREE.PointLight(0xbcd4ff, away ? 0 : 0.18, 1.6, 2); glow.position.set(0, 0.12, -0.2); hinge.add(glow)

  const L1 = 0.3, L2 = 0.28
  const arms = [-1, 1].map((sx) => {
    const up = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 1, 10), std(shirt, 0.75)), fo = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.032, 1, 10), std(skin, 0.7)), hand = buildHand(skin)
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), std(shirt, 0.75)); g.add(up, fo, hand, joint)
    return { sx, up, fo, hand, joint, sh: new THREE.Vector3(), el: new THREE.Vector3(), hp: new THREE.Vector3() }
  })
  const seed = r * 100, pole = new THREE.Vector3(), tgt = new THREE.Vector3(), tmp = new THREE.Vector3(), anchor = new THREE.Object3D(); lap.add(anchor)
  const update = (t: number, focus: number, lx = 0, ly = 0) => {
    face.blink(t)
    const breathe = Math.sin(t * 1.3 + seed) * 0.5 + 0.5, sway = Math.sin(t * 0.45 + seed) * 0.5
    chest.scale.set(chestX + breathe * 0.012, 1 + breathe * 0.014, 0.72 + breathe * 0.01)
    body.rotation.z = sway * 0.012; body.position.x = sway * 0.012; body.rotation.y = Math.sin(t * 0.3 + seed) * 0.04
    const bob = away ? 0 : Math.sin(t * 0.9 + seed) * 0.004
    lap.position.set(0, 1.06 + bob, 0.3); lap.rotation.x = -0.12 + Math.sin(t * 0.5 + seed) * 0.012; lap.updateMatrix()
    // glance: at the screen, now and then up to the audience; the focused person looks at you
    const up = Math.max(focus, Math.sin(t * 0.17 + seed) > 0.8 ? 0.8 : 0)
    head.rotation.x = 0.35 * (1 - up) - 0.04 * up; head.rotation.y = Math.sin(t * 0.33 + seed) * 0.12 * (1 - focus) + lx * 0.45 * up; head.rotation.x -= ly * 0.2 * up
    const typing = away ? 0 : 0.4 + 0.6 * Math.max(0, Math.sin(t * 0.37 + seed))
    for (const a of arms) {
      a.sh.set(a.sx * (woman ? WOMAN.armX : 0.2), HIPY + 0.5, 0)
      if (a.sx < 0) anchor.position.set(-0.13, -0.014, 0.03), tgt.copy(anchor.position).applyMatrix4(lap.matrix) // cradling the base from below
      else { const f = 7 + a.sx * 1.3, key = Math.max(0, Math.sin(t * f + seed)) * typing; tmp.set(0.07 + Math.sin(t * 2.1) * 0.012 * typing, 0.014 + key * 0.006, -0.03 + Math.sin(t * 3.1 + seed) * 0.014 * typing); tgt.copy(tmp).applyMatrix4(lap.matrix) }
      a.hp.copy(tgt); pole.set(a.sx * 0.9, -0.8, -0.3)
      elbow(a.sh, a.hp, L1, L2, pole, a.el); place(a.up, a.sh, a.el); place(a.fo, a.el, a.hp); a.joint.position.copy(a.el); a.hand.rotation.y = Math.PI; a.hand.position.copy(a.hp).add(tmp.set(0, 0.004, -0.06))
    }
  }
  g.updateMatrixWorld(true); update(0, 0)
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false })
  const rest = away ? -1.55 : 0.32
  return { group: g, update, hands: lap, screen: scr, restLid: rest, setLid: (a) => { hinge.rotation.x = a; scr.visible = a > 0 }, solo: (on) => g.children.forEach((c) => { if (c !== lap) c.visible = !on }) }
}

import * as THREE from 'three'
import vert from './shaders/neuron.vert.glsl?raw'
import frag from './shaders/neuron.frag.glsl?raw'
import type { Member } from '../core/models'
import { getShape } from './shapes'

const STATUS: Record<Member['presence'], string> = { online: '#3ddc97', busy: '#ffb454', away: '#8a96b8', leave: '#4a5168' }
const MAX_SYN = 48, TRAIL = 7
const col = (c: string) => new THREE.Color(c)

export interface NeuronInfo { id: string; region: number; pos: THREE.Vector3 }

/**
 * Member neurons (one glowing point per person inside their team's lobe) and synapse pulses between them.
 * Child of the particle object so it rotates/zooms with the brain. ~30-100 points: negligible cost.
 */
export class NeuronLayer {
  readonly group = new THREE.Group()
  private neurons: NeuronInfo[] = []
  private byId = new Map<string, NeuronInfo>()
  private pts: THREE.Points | null = null
  private mat: THREE.ShaderMaterial
  private syn: THREE.Points; private synPos = new Float32Array(MAX_SYN * TRAIL * 3); private synCol = new Float32Array(MAX_SYN * TRAIL * 3); private synA = new Float32Array(MAX_SYN * TRAIL)
  private pulses: { a: THREE.Vector3; b: THREE.Vector3; mid: THREE.Vector3; t: number; speed: number; c: THREE.Color }[] = []

  constructor() {
    this.mat = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, uFocus: { value: -1 }, uReveal: { value: 1 } } })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.synPos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aCol', new THREE.BufferAttribute(this.synCol, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aA', new THREE.BufferAttribute(this.synA, 1).setUsage(THREE.DynamicDrawUsage))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3)
    this.syn = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { uPx: { value: 1 } },
      vertexShader: 'attribute vec3 aCol; attribute float aA; uniform float uPx; varying vec3 vC; varying float vA; void main(){vC=aCol;vA=aA;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=(3.+aA*7.)*uPx*(1.6/-mv.z);}',
      fragmentShader: 'precision mediump float; varying vec3 vC; varying float vA; void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(vC*(1.-r*.6),vA*(1.-r));}',
    }))
    this.syn.frustumCulled = false; this.syn.visible = false
    this.group.add(this.syn)
  }

  setPixelRatio(px: number) { this.mat.uniforms.uPx!.value = px; (this.syn.material as THREE.ShaderMaterial).uniforms.uPx!.value = px }
  /** 0..1: neurons ignite one by one, then the arcs fade in. */
  setReveal(v: number) { this.mat.uniforms.uReveal!.value = v; if (this.links) (this.links.material as THREE.LineBasicMaterial).opacity = Math.max(0, (v - 0.6) / 0.4) }
  setFocus(r: number) { this.mat.uniforms.uFocus!.value = r }
  setTime(t: number) { this.mat.uniforms.uTime!.value = t }
  get list() { return this.neurons }
  get(id: string) { return this.byId.get(id) }

  /** Place each member on the lobe of their team, spread apart (farthest-point sampling over the lobe's surface points). */
  setMembers(members: Member[], regionOf: (m: Member) => number, accent: (m: Member) => string, status?: (m: Member) => string) {
    if (this.pts) { this.group.remove(this.pts); this.pts.geometry.dispose(); this.pts = null }
    const shape = getShape('brain', 120_000), cand = new Map<number, number[]>()
    for (let i = 0; i < shape.region.length; i += 37) { const r = shape.region[i]!, p = shape.pos; const y = p[i * 3 + 1]!; if (Math.abs(p[i * 3]!) < 0.06 || y < -0.5) continue; (cand.get(r) ?? cand.set(r, []).get(r)!).push(i) }
    const placed = new Map<number, THREE.Vector3[]>(), n = members.length
    const pos = new Float32Array(n * 3), team = new Float32Array(n * 3), stat = new Float32Array(n * 3), size = new Float32Array(n), act = new Float32Array(n), reg = new Float32Array(n), seed = new Float32Array(n)
    this.neurons = []; this.byId.clear()
    members.forEach((m, k) => {
      const r = regionOf(m), list = cand.get(r) ?? [], have = placed.get(r) ?? []
      let best = -1, bd = -1
      for (let t = 0; t < Math.min(60, list.length); t++) {
        const ci = list[(k * 131 + t * 17) % list.length]!, v = new THREE.Vector3(shape.pos[ci * 3]!, shape.pos[ci * 3 + 1]!, shape.pos[ci * 3 + 2]!)
        const d = have.length ? Math.min(...have.map((h) => h.distanceToSquared(v))) : 1
        if (d > bd) { bd = d; best = ci }
      }
      const v = best >= 0 ? new THREE.Vector3(shape.pos[best * 3]!, shape.pos[best * 3 + 1]!, shape.pos[best * 3 + 2]!) : new THREE.Vector3()
      v.multiplyScalar(1.03); have.push(v); placed.set(r, have)
      pos.set([v.x, v.y, v.z], k * 3)
      const tc = col(accent(m)), sc = col(status ? status(m) : STATUS[m.presence]); team.set([tc.r, tc.g, tc.b], k * 3); stat.set([sc.r, sc.g, sc.b], k * 3)
      size[k] = 24 + Math.min(1.4, m.loadH / Math.max(1, m.capacityH)) * 16 // size = workload
      act[k] = m.presence === 'leave' ? 0.1 : m.activity; reg[k] = r; seed[k] = (k * 0.6180339) % 1
      const info = { id: m.id, region: r, pos: v }; this.neurons.push(info); this.byId.set(m.id, info)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aTeam', new THREE.BufferAttribute(team, 3)); g.setAttribute('aStat', new THREE.BufferAttribute(stat, 3))
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aAct', new THREE.BufferAttribute(act, 1)); g.setAttribute('aRegion', new THREE.BufferAttribute(reg, 1)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3)
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 2; this.group.add(this.pts)
  }

  setVisible(v: boolean) { this.group.visible = v }

  private links: THREE.LineSegments | null = null
  /** Standing arcs between people (who is waiting on whom). Drawn once; they rotate with the brain. */
  setLinks(list: { a: string; b: string; color: string; w: number }[]) {
    if (this.links) { this.group.remove(this.links); this.links.geometry.dispose(); this.links = null }
    const SEG = 14, pos: number[] = [], colr: number[] = [], v = new THREE.Vector3(), w = new THREE.Vector3()
    const at = (a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3) => { const u = 1 - t; return out.set(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y, u * u * a.z + 2 * u * t * m.z + t * t * b.z) }
    for (const l of list) {
      const A = this.byId.get(l.a), B = this.byId.get(l.b); if (!A || !B || A === B) continue
      const mid = A.pos.clone().add(B.pos).multiplyScalar(0.5); mid.multiplyScalar(1 + 0.3 / Math.max(0.3, mid.length())); const c = col(l.color)
      for (let k = 0; k < SEG; k++) { at(A.pos, mid, B.pos, k / SEG, v); at(A.pos, mid, B.pos, (k + 1) / SEG, w); pos.push(v.x, v.y, v.z, w.x, w.y, w.z); const f = (0.25 + 0.5 * Math.min(1, l.w / 3)) * (0.5 + 0.5 * Math.sin((k / SEG) * Math.PI)); colr.push(c.r * f, c.g * f, c.b * f, c.r * f, c.g * f, c.b * f) }
    }
    if (!pos.length) return
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3)
    this.links = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    (this.links.material as THREE.LineBasicMaterial).opacity = Math.max(0, (this.mat.uniforms.uReveal!.value - 0.6) / 0.4)
    this.links.frustumCulled = false; this.links.renderOrder = 1; this.group.add(this.links)
  }

  /** A pulse that travels along an arc from one neuron to another, leaving a short trail. */
  synapse(fromId: string, toId: string, color: string) {
    const a = this.byId.get(fromId), b = this.byId.get(toId); if (!a || !b || a === b) return
    const mid = a.pos.clone().add(b.pos).multiplyScalar(0.5); mid.multiplyScalar(1 + 0.25 / Math.max(0.3, mid.length()))
    if (this.pulses.length >= MAX_SYN) this.pulses.shift()
    this.pulses.push({ a: a.pos, b: b.pos, mid, t: 0, speed: 0.55 + Math.random() * 0.2, c: col(color) })
    this.syn.visible = true
  }

  update(dt: number) {
    if (!this.pulses.length) return
    const P = this.synPos, C = this.synCol, A = this.synA, v = new THREE.Vector3()
    A.fill(0)
    this.pulses = this.pulses.filter((p) => (p.t += dt * p.speed) < 1.25)
    this.pulses.forEach((p, pi) => {
      for (let k = 0; k < TRAIL; k++) {
        const t = p.t - k * 0.04, o = (pi * TRAIL + k)
        if (t < 0 || t > 1) { A[o] = 0; continue }
        const u = 1 - t // quadratic bezier a -> mid -> b
        v.set(u * u * p.a.x + 2 * u * t * p.mid.x + t * t * p.b.x, u * u * p.a.y + 2 * u * t * p.mid.y + t * t * p.b.y, u * u * p.a.z + 2 * u * t * p.mid.z + t * t * p.b.z)
        P[o * 3] = v.x; P[o * 3 + 1] = v.y; P[o * 3 + 2] = v.z; C[o * 3] = p.c.r; C[o * 3 + 1] = p.c.g; C[o * 3 + 2] = p.c.b; A[o] = (1 - k / TRAIL) * (t > 0.9 ? (1 - t) * 10 : 1)
      }
    })
    const g = this.syn.geometry; g.getAttribute('position').needsUpdate = true; g.getAttribute('aCol').needsUpdate = true; g.getAttribute('aA').needsUpdate = true
    if (!this.pulses.length) this.syn.visible = false
  }
}

import * as THREE from 'three'
import gsap from 'gsap'
import vert from './shaders/particles.vert.glsl?raw'
import frag from './shaders/particles.frag.glsl?raw'
import { getShape, REGIONS, laptopScreenCorners, type ShapeName } from './shapes'
import { NeuronLayer } from './neurons'

export type AnimLevel = 'full' | 'reduced' | 'off'
export interface MorphOpts { duration?: number; focusRegion?: number; ease?: string; stagger?: number; raw?: boolean; swirl?: boolean }

gsap.ticker.lagSmoothing(0) // morphs run on wall-clock time, even when frames are slow
const MAX = 120_000
const hex = (c: string) => { const k = new THREE.Color(c); return new THREE.Vector3(k.r, k.g, k.b) }

/**
 * The one particle system. Every view requests a shape with morphTo(); nobody builds their own points.
 * All motion runs in the vertex shader (no per-particle CPU work except on interrupted morphs).
 * Particle count is a draw range over a randomly-ordered buffer, so LOD changes cost nothing.
 */
export class ParticleEngine {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50)
  private pts: THREE.Points
  private geo = new THREE.BufferGeometry()
  private mat: THREE.ShaderMaterial
  private aA: THREE.BufferAttribute; private aB: THREE.BufferAttribute
  private rA: THREE.BufferAttribute; private rB: THREE.BufferAttribute; private act: THREE.BufferAttribute
  private seed = new Float32Array(MAX)
  private cur: ShapeName = 'orb'
  private tween: gsap.core.Tween | null = null
  /** Ends the wait of whoever asked for the morph in flight. A morph that is replaced never completes, and its caller must not wait for ever. */
  private morphDone: (() => void) | null = null
  readonly rot = { x: 0.12, y: 0.75 }; private velY = 0.0016; private drag = false
  private level: AnimLevel = 'full'
  private count = 80_000
  private autoLod = true
  private frames: number[] = []
  private last = 0; private raf = 0
  fps = 60
  onFrame?: (dt: number) => void

  readonly neurons = new NeuronLayer()
  private samples: Float32Array = new Float32Array(0); private sampleRegion: Uint8Array = new Uint8Array(0)
  focus = -1
  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x000000, 0)
    this.camera.position.set(0, 0, 3.2)
    const A = new Float32Array(MAX * 3), B = new Float32Array(MAX * 3), rA = new Float32Array(MAX), rB = new Float32Array(MAX), act = new Float32Array(MAX)
    for (let i = 0; i < MAX; i++) { this.seed[i] = Math.random(); act[i] = 0.4 + Math.random() * 0.4 }
    this.aA = new THREE.BufferAttribute(A, 3); this.aB = new THREE.BufferAttribute(B, 3)
    this.rA = new THREE.BufferAttribute(rA, 1); this.rB = new THREE.BufferAttribute(rB, 1); this.act = new THREE.BufferAttribute(act, 1)
    this.act.setUsage(THREE.DynamicDrawUsage)
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3)) // required by three; unused
    this.geo.setAttribute('aA', this.aA); this.geo.setAttribute('aB', this.aB)
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1))
    this.geo.setAttribute('aRegionA', this.rA); this.geo.setAttribute('aRegionB', this.rB); this.geo.setAttribute('aAct', this.act)
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3) // skip per-frame bounds work
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uMix: { value: 1 }, uStag: { value: 1 }, uRaw: { value: 0 }, uTime: { value: 0 }, uSize: { value: 3.0 }, uPx: { value: 1 }, uSwirl: { value: 1 }, uSpeed: { value: 0.3 }, uHover: { value: -1 }, uFocus: { value: -1 }, uSpread: { value: 0 },
        uTeam: { value: ['#6aa9ff', '#9d7bff', '#3ddc97', '#ffb454', '#ff7aa8'].map(hex) }, uPulse: { value: new Array(REGIONS).fill(0) },
      },
    })
    this.pts = new THREE.Points(this.geo, this.mat); this.pts.frustumCulled = false
    this.pts.add(this.neurons.group); this.scene.add(this.pts)
    this.loadShape(this.aA, this.rA, 'orb'); this.loadShape(this.aB, this.rB, 'orb')
    this.geo.setDrawRange(0, this.count)
    this.bindInput(); this.resize()
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement ?? canvas)
    document.addEventListener('visibilitychange', this.wake)
    this.raf = requestAnimationFrame(this.loop)
  }

  private loadShape(attr: THREE.BufferAttribute, reg: THREE.BufferAttribute, name: ShapeName) {
    const s = getShape(name, MAX)
    ;(attr.array as Float32Array).set(s.pos); (reg.array as Float32Array).set(s.region); attr.needsUpdate = true; reg.needsUpdate = true
  }

  get shape(): ShapeName { return this.cur }
  setAnimLevel(l: AnimLevel) { this.level = l; this.mat.uniforms.uSwirl!.value = l === 'full' ? 1 : 0 }
  setCount(n: number | 'auto') { if (n === 'auto') { this.autoLod = true; return } this.autoLod = false; this.count = Math.min(MAX, Math.max(5_000, n)); this.geo.setDrawRange(0, this.count) }
  get particleCount() { return this.count }
  setTeamColors(cols: string[]) { const u = this.mat.uniforms.uTeam!.value as THREE.Vector3[]; cols.slice(0, REGIONS).forEach((c, i) => u[i]!.copy(hex(c))) }
  /** Per-region activity 0..1 -> particle brightness. Cheap: one pass over the activity attribute, only when data changes. */
  setRegionActivity(a: number[]) {
    const reg = this.rB.array as Float32Array, act = this.act.array as Float32Array, seed = this.seed
    for (let i = 0; i < MAX; i++) act[i] = Math.min(1, (a[reg[i]! | 0] ?? 0.5) * (0.55 + seed[i]! * 0.7))
    this.act.needsUpdate = true
  }
  hoverRegion(r: number) { this.mat.uniforms.uHover!.value = r }
  /** Synapse/merge pulse on a region; decays by itself. */
  pulse(region: number, energy = 1) {
    const u = this.mat.uniforms.uPulse!.value as number[]
    if (this.level === 'off') return
    gsap.fromTo(u, { [region]: energy }, { [region]: 0, duration: 1.4, ease: 'power2.out', overwrite: 'auto' })
  }
  setUrgency(v: number) { this.mat.uniforms.uSpeed!.value = v }

  /** Interruptible: if a morph is in flight, snapshot the current positions on the CPU and continue from there. */
  morphTo(name: ShapeName, o: MorphOpts = {}): Promise<void> {
    if (name === this.cur && !this.tween) return Promise.resolve()
    const u = this.mat.uniforms
    if (this.tween) { this.snapshotCurrent(); this.tween.kill(); this.tween = null; const done = this.morphDone; this.morphDone = null; done?.() }
    else { (this.aA.array as Float32Array).set(this.aB.array as Float32Array); (this.rA.array as Float32Array).set(this.rB.array as Float32Array); this.aA.needsUpdate = true; this.rA.needsUpdate = true }
    this.loadShape(this.aB, this.rB, name); this.cur = name
    this.setRegionActivityFromBuffer(); this.neurons.setVisible(name === 'brain')
    if (this.level === 'off') { u.uMix!.value = 1; return Promise.resolve() }
    u.uMix!.value = 0; u.uStag!.value = o.stagger ?? 1; u.uRaw!.value = o.raw ? 1 : 0; u.uSwirl!.value = this.level === 'full' && o.swirl !== false ? 1 : 0
    const dur = this.level === 'reduced' ? 0.3 : (o.duration ?? 1.6)
    return new Promise((res) => {
      this.tween = gsap.to(u.uMix!, { value: 1, duration: dur, ease: o.raw ? (o.ease ?? 'none') : 'none', onComplete: () => { this.tween = null; this.morphDone = null; res() } }); this.morphDone = res
    })
  }
  /** Jump any morph in flight to its end (used to skip the intro). */
  finishMorph() { this.tween?.progress(1) }
  private lastActivity: number[] = []
  private setRegionActivityFromBuffer() { if (this.lastActivity.length) this.setRegionActivity(this.lastActivity) }
  setActivity(a: number[]) { this.lastActivity = a; this.setRegionActivity(a) }

  private snapshotCurrent() {
    const st = this.mat.uniforms.uStag!.value as number, raw = (this.mat.uniforms.uRaw!.value as number) > 0.5, mix = this.mat.uniforms.uMix!.value as number, A = this.aA.array as Float32Array, B = this.aB.array as Float32Array, rA = this.rA.array as Float32Array, rB = this.rB.array as Float32Array
    for (let i = 0; i < MAX; i++) {
      const x = (mix - this.seed[i]! * 0.45 * st) / (1 - 0.45 * st), c = x < 0 ? 0 : x > 1 ? 1 : x, t = raw ? Math.max(x, 0) : c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2
      const j = i * 3
      A[j] = A[j]! + (B[j]! - A[j]!) * t; A[j + 1] = A[j + 1]! + (B[j + 1]! - A[j + 1]!) * t; A[j + 2] = A[j + 2]! + (B[j + 2]! - A[j + 2]!) * t
      rA[i] = t < 0.5 ? rA[i]! : rB[i]!
    }
    this.aA.needsUpdate = true; this.rA.needsUpdate = true
  }

  /** Screen position of the shape centre offset, for HUD anchoring. */
  setFocusOffset(x: number, y: number) { gsap.to(this.pts.position, { x, y, duration: 0.8, ease: 'power3.out' }) }
  setScale(s: number) { gsap.to(this.pts.scale, { x: s, y: s, z: s, duration: 0.8, ease: 'power3.out' }) }


  /** Sample points of the brain shape per region, used for hover/click picking (projected on pointer move, ~1.5k points). */
  private buildSamples() {
    const sh = getShape('brain', MAX), step = 80, n = Math.floor(MAX / step)
    this.samples = new Float32Array(n * 3); this.sampleRegion = new Uint8Array(n)
    for (let i = 0; i < n; i++) { const k = i * step; this.samples.set([sh.pos[k * 3]!, sh.pos[k * 3 + 1]!, sh.pos[k * 3 + 2]!], i * 3); this.sampleRegion[i] = sh.region[k]! }
  }
  /** Region under the pointer (-1 none). Only meaningful while the shape is the brain. */
  pickRegion(clientX: number, clientY: number): number {
    if (this.cur !== 'brain' || this.tween) return -1
    if (!this.samples.length) this.buildSamples()
    const r = this.canvas.getBoundingClientRect(), v = new THREE.Vector3(); this.pts.updateMatrixWorld()
    let best = -1, bz = Infinity
    for (let i = 0; i < this.sampleRegion.length; i++) {
      v.set(this.samples[i * 3]!, this.samples[i * 3 + 1]!, this.samples[i * 3 + 2]!).applyMatrix4(this.pts.matrixWorld).project(this.camera)
      const dx = (v.x * 0.5 + 0.5) * r.width + r.left - clientX, dy = (-v.y * 0.5 + 0.5) * r.height + r.top - clientY
      if (dx * dx + dy * dy < 900 && v.z < bz) { bz = v.z; best = this.sampleRegion[i]! }
    }
    return best
  }
  /** Stop drawing while another 3D scene (the office) owns the screen. */
  setPaused(p: boolean) { this.paused = p; this.wake() }
  private paused = false
  /** The loop asks for no next frame while it is paused or the window is hidden; this starts it again. */
  private wake = () => { if (!this.raf && !this.paused && !document.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.loop) } }
  get anim(): AnimLevel { return this.level }
  /** Smoothly turn the whole object (used to present the laptop face-on, and to restore the view after). */
  turnTo(x: number, y: number, duration = 0.9) { this.velY = 0; return new Promise<void>((res) => { gsap.to(this.rot, { x, y, duration: this.level === 'off' ? 0 : duration, ease: 'power3.inOut', onComplete: () => res() }) }) }
  resumeSpin() { this.velY = 0.0016 }
  scaleTo(s: number, duration = 0.9) { return new Promise<void>((res) => { gsap.to(this.pts.scale, { x: s, y: s, z: s, duration: this.level === 'off' ? 0 : duration, ease: 'power3.inOut', onComplete: () => res() }) }) }
  /** Client-px rectangle of the open laptop's screen (bounding box of its four projected corners). */
  screenRect(): { x: number; y: number; w: number; h: number } {
    const ps = laptopScreenCorners().map((c) => this.project(new THREE.Vector3(...c))), xs = ps.map((p) => p.x), ys = ps.map((p) => p.y)
    const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  /** Screen position (client px) of an object-space point on the brain, plus whether it faces the camera. */
  project(p: THREE.Vector3): { x: number; y: number; front: boolean } {
    const r = this.canvas.getBoundingClientRect(), v = p.clone(); this.pts.updateMatrixWorld(); v.applyMatrix4(this.pts.matrixWorld)
    const front = v.z > 0; v.project(this.camera)
    return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top, front }
  }
  /** Zoom into a team lobe: rotate it to face the camera, scale up, dim the rest, spread the dots. */
  focusRegion(region: number) {
    const u = this.mat.uniforms; this.focus = region; this.neurons.setFocus(region); this.velY = 0
    const full = this.level === 'full', d = this.level === 'off' ? 0 : full ? 1.1 : 0.3
    if (region < 0) {
      u.uHover!.value = -1; u.uFocus!.value = -1
      gsap.to(u.uSpread!, { value: 0, duration: d, ease: 'power3.inOut' }); gsap.to(this.pts.scale, { x: 1, y: 1, z: 1, duration: d, ease: 'power3.inOut' }); gsap.to(this.pts.position, { x: 0, y: 0, duration: d })
      this.velY = 0.0016; return
    }
    const nn = this.neurons.list.filter((n) => n.region === region), c = new THREE.Vector3()
    nn.forEach((n) => c.add(n.pos)); if (nn.length) c.multiplyScalar(1 / nn.length)
    let ty = Math.atan2(-c.x, c.z); const z1 = -c.x * Math.sin(ty) + c.z * Math.cos(ty), tx = Math.atan2(c.y, z1)
    const k = Math.round((this.rot.y - ty) / 6.2832); ty += k * 6.2832 // shortest way round
    u.uFocus!.value = region; u.uHover!.value = region
    gsap.to(this.rot, { x: tx, y: ty, duration: d, ease: 'power3.inOut' })
    gsap.to(this.pts.scale, { x: 1.55, y: 1.55, z: 1.55, duration: d, ease: 'power3.inOut' })
    gsap.to(u.uSpread!, { value: 1, duration: d, ease: 'power2.out' })
  }

  private bindInput() {
    let lx = 0, ly = 0
    this.canvas.addEventListener('pointerdown', (e) => { this.drag = true; lx = e.clientX; ly = e.clientY; this.canvas.setPointerCapture(e.pointerId) })
    this.canvas.addEventListener('pointermove', (e) => { if (!this.drag) return; if (this.focus >= 0) return; this.rot.y += (e.clientX - lx) * 0.006; this.rot.x = Math.max(-1.1, Math.min(1.1, this.rot.x + (e.clientY - ly) * 0.004)); lx = e.clientX; ly = e.clientY; this.velY = 0 })
    const up = () => { this.drag = false; this.velY = this.focus >= 0 ? 0 : 0.0016 }
    this.canvas.addEventListener('pointerup', up); this.canvas.addEventListener('pointercancel', up)
  }
  resize() {
    const el = this.canvas.parentElement ?? this.canvas, w = el.clientWidth || 800, h = el.clientHeight || 600
    const px = Math.min(window.devicePixelRatio || 1, this.autoLod && this.fps < 40 ? 1 : 1.5)
    this.renderer.setPixelRatio(px); this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.mat.uniforms.uPx!.value = px; this.neurons.setPixelRatio(px)
  }

  private loop = (now: number) => {
    if (this.paused || document.hidden) { this.raf = 0; return }
    this.raf = requestAnimationFrame(this.loop)
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016; this.last = now
    this.mat.uniforms.uTime!.value = now / 1000
    if (this.level !== 'off') { this.rot.y += this.velY * (dt * 60) }
    this.pts.rotation.set(this.rot.x, this.rot.y, 0)
    const tt = now / 1000; this.neurons.setTime(tt); this.neurons.update(dt)
    this.neurons.group.scale.setScalar(1 + 0.018 * Math.sin(tt * 0.6))
    this.renderer.render(this.scene, this.camera)
    this.onFrame?.(dt)
    // Auto low-power: adapt the draw range to the measured frame time (windowed average, hysteresis).
    this.frames.push(dt)
    if (this.frames.length >= 60) {
      const avg = this.frames.reduce((a, b) => a + b, 0) / this.frames.length; this.fps = 1 / avg; this.frames.length = 0
      if (this.autoLod && !document.hidden) {
        if (this.fps < 45 && this.count > 12_000) this.count = Math.max(12_000, Math.floor(this.count * 0.72))
        else if (this.fps > 58 && this.count < MAX) this.count = Math.min(MAX, Math.floor(this.count * 1.15))
        this.geo.setDrawRange(0, this.count)
      }
    }
  }
  dispose() { cancelAnimationFrame(this.raf); document.removeEventListener('visibilitychange', this.wake); this.geo.dispose(); this.mat.dispose(); this.renderer.dispose() }
}

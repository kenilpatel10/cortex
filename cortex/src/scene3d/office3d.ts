import * as THREE from 'three'
import gsap from 'gsap'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { hash01 } from './rig'
import { addEnvironment, dustMotes, leafyPlant, plankFloor } from './ambience'
import type { Member, OrgSnapshot } from '../core/models'
import { metrics } from '../core/metrics'
import { buildLaptop, buildPerson, buildProps, type Laptop, type Person } from './rig'

/** What the workspace needs from whatever 3D stage it opens on: fly to a laptop, open its lid, report where the screen is. */
export interface Presenter {
  openLid(id: string): Promise<void>
  closeLid(): Promise<void>
  switchLid(id: string): Promise<void>
  screenRect(): { x: number; y: number; w: number; h: number } | null
}

const PRES: Record<Member['presence'], string> = { online: '#3ddc97', busy: '#ffb454', away: '#8a96b8', leave: '#4a5168' }
const LID_OPEN = (105 * Math.PI) / 180
interface Seat { id: string; m: Member; group: THREE.Group; pivot: THREE.Object3D; screen: THREE.Mesh; avatar: THREE.Group; ring: THREE.Mesh; light: THREE.Sprite; pos: THREE.Vector3; accent: string; pick: THREE.Object3D[]; open: number; laptop: Laptop; person: Person; lit: number; litRest: number; bubble?: THREE.Sprite; calling?: boolean }

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, aniso = 4): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; draw(g)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t
}
const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r) }

/** A real 3D office: lit meshes, soft shadows, a zone per team, a desk + chair + person + MacBook per member, wall screens with each team's burndown. */
export class Office3D implements Presenter {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80)
  private seats = new Map<string, Seat>()
  private pickables: THREE.Object3D[] = []; private wallPick: THREE.Object3D[] = []
  private zones: { id: string; name: string; accent: string; x: number; z: number; w: number; d: number; label: THREE.Vector3 }[] = []
  private target = new THREE.Vector3(); private home = { az: 0.35, pol: 1.0, rad: 15, tx: 0, ty: 0.6, tz: 0 }
  private orbit = { az: 0.35, pol: 1.0, rad: 15 }; private focus: string | null = null; private anim = true
  private raycaster = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private hoverId = ''
  private saved: { pos: THREE.Vector3; tgt: THREE.Vector3 } | null = null
  private raf = 0; private last = 0; private frames: number[] = []; private dpr = 1; fps = 60
  onHover?: (id: string, x: number, y: number) => void
  onClickSeat?: (id: string) => void
  /** People who just started calling out (hand up). */
  onCall?: (ids: string[]) => void
  onFrame?: () => void
  private bounds = { w: 10, d: 8 }
  private dragged = 0
  private ro?: ResizeObserver
  private living: ((t: number) => void)[] = []

  constructor(private canvas: HTMLCanvasElement, org: OrgSnapshot, anim: boolean, private intro = false) {
    this.anim = anim
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.autoUpdate = false; // the room is static: redraw shadows only while something moves
     this.renderer.shadowMap.type = THREE.PCFShadowMap; addEnvironment(this.renderer, this.scene)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.15; this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.scene.fog = new THREE.Fog(0x070b16, 16, 46)
    this.build(org); this.bind(); this.resize()
    if (this.intro && this.anim) { const f = { ...this.orbit }; this.orbit.rad *= 0.4; this.orbit.az += 0.8; this.orbit.pol = 0.45; gsap.to(this.orbit, { rad: f.rad, az: f.az, pol: f.pol, duration: 2.4, ease: 'power3.out', delay: 0.15 }) } // the dive in
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement ?? canvas)
    document.addEventListener('visibilitychange', this.wake)
    this.applyOrbit(); this.raf = requestAnimationFrame(this.loop)
  }
  /** Nothing is drawn while the window is hidden; this starts the loop again when it is back. */
  private wake = () => { if (!this.raf && !this.gone && !document.hidden) { this.last = 0; this.raf = requestAnimationFrame(this.loop) } }
  private gone = false

  // ---------- scene construction ----------
  private build(o: OrgSnapshot) {
    const met = metrics(o), mt = o.teams.map((t) => o.members.filter((m) => m.teamId === t.id).sort((a, b) => (b.id === t.leadId ? 1 : 0) - (a.id === t.leadId ? 1 : 0))) // the lead sits first, at the head of the pod
    const CELL_X = 2.2, CELL_Z = 2.5
    const dims = mt.map((ms) => { const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, ms.length) * 0.9))), rows = Math.max(1, Math.ceil(ms.length / cols)); return { cols, rows, w: cols * CELL_X + 0.8, d: rows * CELL_Z + 0.9 } })
    const gap = 1.2, total = dims.reduce((a, z) => a + z.w, 0) + gap * (dims.length - 1), maxD = Math.max(...dims.map((z) => z.d))
    this.bounds = { w: total, d: maxD + 1.6 }
    const z0 = -maxD / 2, wallZ = z0 - 2.3 // room behind the people for the camera to fly into
    // lights
    this.scene.add(new THREE.HemisphereLight(0xb7c6ff, 0x141a30, 1.25))
    const sun = new THREE.DirectionalLight(0xfff2e0, 1.35); sun.position.set(total * 0.35, 11, 9); sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; const sc = Math.max(total, maxD) * 0.75; Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc, near: 1, far: 40 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03
    this.scene.add(sun)
    // floor: oak planks with a clear-coat, so lights and screens glint across it
    const fl = plankFloor(total + 8, maxD + 8)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(total + 8, maxD + 8), new THREE.MeshPhysicalMaterial({ map: fl.map, roughnessMap: fl.rough, roughness: 0.9, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.35 }))
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.position.set(0, 0, 0); this.scene.add(floor)
    const dust = dustMotes(total, maxD + 2); dust.points.position.set(0, 0, 0); this.scene.add(dust.points); this.living.push(dust.update)
    // back wall
    const wall = new THREE.Mesh(new THREE.BoxGeometry(total + 8, 4.2, 0.3), new THREE.MeshStandardMaterial({ color: 0x0f1630, roughness: 0.9 })); wall.position.set(0, 2.1, wallZ - 0.15); wall.receiveShadow = true; this.scene.add(wall)
    const board = new THREE.Mesh(new THREE.BoxGeometry(total + 8, 0.16, 0.06), new THREE.MeshStandardMaterial({ color: 0x1d2547, roughness: 0.5 })); board.position.set(0, 0.08, wallZ + 0.03); this.scene.add(board)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(total + 8, 0.05, 0.04), new THREE.MeshBasicMaterial({ color: 0x6aa9ff })); strip.position.set(0, 0.06, wallZ + 0.03); this.scene.add(strip)

    let cx = -total / 2
    o.teams.forEach((t, zi) => {
      const D = dims[zi]!, zx = cx, zz = z0, accent = t.accent; cx += D.w + gap
      const col = new THREE.Color(accent)
      // carpet + glowing edge
      const carpet = new THREE.Mesh(new THREE.PlaneGeometry(D.w, maxD), new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.12), roughness: 0.95 })); carpet.rotation.x = -Math.PI / 2; carpet.position.set(zx + D.w / 2, 0.012, zz + maxD / 2); carpet.receiveShadow = true; this.scene.add(carpet)
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(D.w, maxD)), new THREE.LineBasicMaterial({ color: col })); edge.rotation.x = -Math.PI / 2; edge.position.set(zx + D.w / 2, 0.02, zz + maxD / 2); this.scene.add(edge)
      this.zones.push({ id: t.id, name: t.name, accent, x: zx + D.w / 2, z: zz + maxD, w: D.w, d: maxD, label: new THREE.Vector3(zx + D.w / 2, 0.05, zz + maxD + 0.35) })
      // wall screen: health ring + burndown
      const tm = met.teams[zi]!, scr = this.wallScreen(t.name, accent, tm.health, this.podInfo(o, t.id))
      const sw = Math.min(D.w * 0.96, 6.2), sh = sw * 0.5, frame = new THREE.Mesh(new THREE.BoxGeometry(sw + 0.14, sh + 0.14, 0.08), new THREE.MeshStandardMaterial({ color: 0x05070d, roughness: 0.4, metalness: 0.6 }))
      frame.position.set(zx + D.w / 2, 2.3, wallZ + 0.05); frame.castShadow = true; this.scene.add(frame)
      const face = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ map: scr })); face.position.set(zx + D.w / 2, 2.3, wallZ + 0.1); this.scene.add(face); for (const o of [frame, face]) o.userData.mid = 'team:' + t.id; this.wallPick.push(frame, face)
      const glow = new THREE.PointLight(col, 6, 7, 2); glow.position.set(zx + D.w / 2, 2.1, wallZ + 1.2); this.scene.add(glow)
      // seats
      mt[zi]!.forEach((m, k) => {
        const col2 = k % D.cols, row = Math.floor(k / D.cols)
        const px = zx + 0.4 + col2 * CELL_X + CELL_X / 2, pz = zz + 0.55 + row * CELL_Z + 0.9
        this.seats.set(m.id, this.seat(m, accent, px, pz))
        if (m.id === t.leadId) { const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.05, 48), new THREE.MeshBasicMaterial({ color: 0xffc857, transparent: true, opacity: 0.85 })); ring.rotation.x = -Math.PI / 2; ring.position.set(px, 0.03, pz - 0.2); this.scene.add(ring) } // gold ring: the pod lead
      })
      // a plant at each zone's corner
      this.plant(zx + 0.35, zz + maxD - 0.4)
      this.plant(zx + D.w - 0.35, zz + maxD - 0.4); this.plant(zx + D.w - 0.35, zz + 0.45)
    })
    this.pickables = [...this.seats.values()].flatMap((s) => s.pick).concat(this.wallPick)
    // camera home framing
    this.home = { az: 0.0, pol: 0.82, rad: 15, tx: 0, ty: 0.3, tz: -0.3 }; this.orbit = { az: this.home.az, pol: this.home.pol, rad: 15 }; this.fit()
  }

  /** Real numbers for a pod's wall board: PR states, the oldest open PRs, work items found, and who leads. */
  private podInfo(o: OrgSnapshot, teamId: string) {
    const ids = new Set(o.members.filter((m) => m.teamId === teamId).map((m) => m.id)), prs = o.prs.filter((p) => ids.has(p.authorId)), t = o.teams.find((x) => x.id === teamId)
    const items = new Set(prs.map((p) => p.workItemId).filter(Boolean) as string[])
    return { lead: o.members.find((m) => m.id === t?.leadId)?.name, people: ids.size, blocked: prs.filter((p) => p.status === 'blocked').length, review: prs.filter((p) => p.status === 'review').length, ok: prs.filter((p) => p.status === 'healthy').length, items: items.size, top: [...prs].sort((a, b) => (b.status === 'blocked' ? 1 : 0) - (a.status === 'blocked' ? 1 : 0) || b.ageDays - a.ageDays).slice(0, 4).map((p) => ({ id: p.id, title: p.title, age: p.ageDays, st: p.status })) }
  }

  private wallScreen(name: string, accent: string, health: number, info: ReturnType<Office3D['podInfo']>) {
    return canvasTex(1024, 512, (g) => {
      g.fillStyle = '#080d1d'; g.fillRect(0, 0, 1024, 512); const grd = g.createLinearGradient(0, 0, 0, 512); grd.addColorStop(0, 'rgba(106,169,255,.10)'); grd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grd; g.fillRect(0, 0, 1024, 512)
      g.fillStyle = accent; g.font = '700 54px Inter, system-ui, sans-serif'; g.fillText(name, 44, 78)
      g.fillStyle = '#8a96b8'; g.font = '500 26px Inter, system-ui, sans-serif'; g.fillText(`${info.people} people${info.lead ? ' · Lead: ' + info.lead : ''}`, 44, 118)
      // health ring
      g.lineWidth = 18; g.strokeStyle = 'rgba(255,255,255,.1)'; g.beginPath(); g.arc(900, 90, 56, 0, Math.PI * 2); g.stroke()
      g.strokeStyle = health > 0.66 ? '#3ddc97' : health > 0.33 ? '#ffb454' : '#ff5d6c'; g.beginPath(); g.arc(900, 90, 56, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * health); g.stroke()
      g.fillStyle = '#e6ecff'; g.font = '700 34px ui-monospace, monospace'; g.textAlign = 'center'; g.fillText(Math.round(health * 100) + '%', 900, 102); g.textAlign = 'left'
      // PR board: counts by state
      const cols: [string, number, string][] = [['BLOCKED', info.blocked, '#ff5d6c'], ['IN REVIEW', info.review, '#ffb454'], ['APPROVED', info.ok, '#3ddc97'], ['TFS ITEMS', info.items, '#6aa9ff']]
      cols.forEach(([k, n, c], i) => { const x = 44 + i * 236; g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x, 150, 220, 96); g.fillStyle = c; g.fillRect(x, 150, 6, 96); g.font = '700 54px Inter, system-ui, sans-serif'; g.fillText(String(n), x + 24, 212); g.fillStyle = '#8a96b8'; g.font = '600 18px ui-monospace, monospace'; g.fillText(k, x + 24, 236) })
      // oldest / blocked PRs
      g.font = '600 20px ui-monospace, monospace'; g.fillStyle = '#8a96b8'; g.fillText('PULL REQUESTS NEEDING ATTENTION', 44, 286)
      info.top.forEach((p, i) => { const y = 326 + i * 44; g.fillStyle = p.st === 'blocked' ? '#ff5d6c' : p.st === 'healthy' ? '#3ddc97' : '#ffb454'; g.beginPath(); g.arc(56, y - 8, 7, 0, 7); g.fill(); g.fillStyle = '#e6ecff'; g.font = '500 24px Inter, system-ui, sans-serif'; const t = `#${p.id}  ${p.title}`; g.fillText(t.length > 62 ? t.slice(0, 61) + '…' : t, 78, y); g.fillStyle = '#8a96b8'; g.textAlign = 'right'; g.fillText(p.age + 'd', 980, y); g.textAlign = 'left' })
      if (!info.top.length) { g.fillStyle = '#8a96b8'; g.font = '500 24px Inter, system-ui, sans-serif'; g.fillText('No open PRs in this pod.', 78, 336) }
    }, 8)
  }

  private plant(x: number, z: number) { const p = leafyPlant(x, z, x * 7 + z * 3); this.scene.add(p.group); this.living.push(p.update) }

  private seat(m: Member, accent: string, x: number, z: number): Seat {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = Math.PI; this.scene.add(g) // people sit behind their desk, facing the room
    const mat = (c: THREE.ColorRepresentation, r = 0.6, mt = 0.1) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mt })
    const add = (o: THREE.Object3D, cast = true) => { g.add(o); o.traverse((c) => { if ((c as THREE.Mesh).isMesh) { c.castShadow = cast; c.receiveShadow = true } }); return o }
    const pick: THREE.Object3D[] = [], tag = (o: THREE.Object3D) => { o.traverse((c) => { c.userData.mid = m.id }); pick.push(o); return o }
    // desk
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.8), mat(0x3a4468, 0.5, 0.05)); top.position.set(0, 0.74, 0); tag(add(top))
    ;[[-0.74, -0.34], [0.74, -0.34], [-0.74, 0.34], [0.74, 0.34]].forEach(([lx, lz]) => { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), mat(0x151a2e, 0.4, 0.7)); leg.position.set(lx!, 0.36, lz!); add(leg) })
    // laptop: rounded aluminium shell, keyboard, hinge, bezel, scrolling screen (see rig.ts)
    const laptop = buildLaptop(m, accent, LID_OPEN); g.add(laptop.group); tag(laptop.base); tag(laptop.lid)
    const pivot = laptop.pivot, screen = laptop.screen
    g.add(buildProps(m))
    // name plate
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.1), new THREE.MeshBasicMaterial({ map: canvasTex(512, 102, (c) => { c.fillStyle = '#0a1020'; c.fillRect(0, 0, 512, 102); c.fillStyle = accent; c.fillRect(0, 0, 10, 102); c.fillStyle = '#e6ecff'; c.font = '600 46px Inter, system-ui, sans-serif'; c.fillText(m.name.length > 17 ? m.name.slice(0, 16) + '…' : m.name, 28, 66) }) }))
    plate.position.set(-0.52, 0.8, 0.33); plate.rotation.x = -0.9; g.add(plate)
    // chair (pushed in; people on leave have it turned out) with armrests
    const AVZ = 0.68, away = m.presence === 'leave'
    const chair = new THREE.Group(); chair.position.set(0, 0, away ? 0.98 : 0.74)
    const seatM = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.07, 0.46, 3, 0.03), mat(0x20284a, 0.8)); seatM.position.y = 0.48; chair.add(seatM)
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.52, 0.07, 3, 0.03), mat(0x20284a, 0.8)); back.position.set(0, 0.8, 0.22); back.rotation.x = 0.08; chair.add(back)
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.03, 0.3, 2, 0.01), mat(0x0d1120, 0.5, 0.4)); arm.position.set(sx * 0.27, 0.68, 0.02); chair.add(arm); const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.03), mat(0x0d1120, 0.4, 0.7)); post.position.set(sx * 0.27, 0.58, 0.05); chair.add(post) }
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8), mat(0x0d1120, 0.4, 0.8)); stem.position.y = 0.26; chair.add(stem)
    for (let i = 0; i < 5; i++) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 0.28), mat(0x0d1120, 0.4, 0.8)); const a = (i / 5) * Math.PI * 2; leg.position.set(Math.sin(a) * 0.14, 0.06, Math.cos(a) * 0.14); leg.rotation.y = a; chair.add(leg); const wheel = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mat(0x05070d, 0.5)); wheel.position.set(Math.sin(a) * 0.27, 0.025, Math.cos(a) * 0.27); chair.add(wheel) }
    chair.rotation.y = away ? 0.9 : (hash01(m.id + 'c') - 0.5) * 0.35; add(chair); tag(chair)
    // person: built from a rig (rig.ts). Presence drives pose and motion; people on leave are not in the chair.
    const avatar = new THREE.Group(); avatar.position.set(0, 0, AVZ)
    const person = buildPerson(m, accent, 0.07 - AVZ); avatar.add(person.group); g.add(avatar); avatar.visible = !away
    tag(avatar)
    // status light above the person
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(64, 64, (c) => { const gr = c.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, '#fff'); gr.addColorStop(0.25, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64) }), color: PRES[m.presence], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }))
    sprite.scale.set(0.3, 0.3, 1); sprite.position.set(0, 1.7, AVZ); g.add(sprite)
    // hover ring
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.08, 48), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.03, 0.45); ring.scale.set(1.05, 1.15, 1); g.add(ring)
    const litRest = m.presence === 'leave' ? 0 : m.presence === 'away' ? 0.4 : 1
    return { id: m.id, m, group: g, pivot, screen, avatar, ring, light: sprite, pos: new THREE.Vector3(x, 0, z), accent, pick, open: 0, laptop, person, lit: litRest, litRest }
  }

  // ---------- camera / input ----------
  get zoneList() { return this.zones }
  get busy() { return !!this.focus || this.flying }
  seatIds() { return [...this.seats.keys()] }
  seatScreen(id: string) { const s = this.seats.get(id); return s ? this.project(this.at(s, 0, 1.4, 0.68)) : null }
  /** People with something pending raise a hand and call it out in a speech bubble. 'you' = waiting on you (hand up); 'blocked' = a flag only. */
  setAlerts(alerts: Map<string, { text: string; tone: 'you' | 'blocked' }>) {
    this.pickables = this.pickables.filter((o) => !String(o.userData.mid ?? '').startsWith('alert:'))
    const fresh: string[] = []
    this.seats.forEach((s, id) => {
      const a = alerts.get(id)
      if (s.bubble && (!a || (s.bubble.userData.text !== a.text))) { s.group.remove(s.bubble); (s.bubble.material as THREE.SpriteMaterial).map?.dispose(); (s.bubble.material as THREE.SpriteMaterial).dispose(); s.bubble = undefined }
      const call = a?.tone === 'you' && s.avatar.visible; if (call && !s.calling) fresh.push(id); s.calling = call; s.person.setCalling(call)
      if (!a || !s.avatar.visible) return
      if (!s.bubble) {
        const you = a.tone === 'you', W = 640, H = 150
        const tex = canvasTex(W, H, (c) => {
          c.fillStyle = you ? '#ffd27a' : '#ff8a96'; rr(c, 6, 6, W - 12, H - 40, 26); c.fill(); c.beginPath(); c.moveTo(W / 2 - 18, H - 36); c.lineTo(W / 2, H - 6); c.lineTo(W / 2 + 18, H - 36); c.fill()
          c.fillStyle = '#1a1206'; c.font = '700 50px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(a.text.length > 26 ? a.text.slice(0, 25) + '…' : a.text, W / 2, 80)
        }, 8)
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })); sp.renderOrder = 10
        sp.scale.set(you ? 1.4 : 1.1, (you ? 1.4 : 1.1) * (H / W), 1); sp.position.set(0, 2.05, 0.68); sp.userData = { mid: 'alert:' + id, text: a.text, tone: a.tone }; s.group.add(sp); s.bubble = sp
      }
      this.pickables.push(s.bubble)
    })
    if (fresh.length) this.onCall?.(fresh)
  }
  project(v: THREE.Vector3): { x: number; y: number; front: boolean } {
    const r = this.canvas.getBoundingClientRect(), p = v.clone().project(this.camera)
    return { x: (p.x * 0.5 + 0.5) * r.width + r.left, y: (-p.y * 0.5 + 0.5) * r.height + r.top, front: p.z < 1 }
  }
  private applyOrbit() {
    const { az, pol, rad } = this.orbit
    if (!this.focus && !this.flying) {
      this.target.set(this.home.tx, this.home.ty, this.home.tz)
      this.camera.position.set(this.target.x + rad * Math.sin(pol) * Math.sin(az), this.target.y + rad * Math.cos(pol), this.target.z + rad * Math.sin(pol) * Math.cos(az))
    }
    this.camera.lookAt(this.target)
  }
  private flying = false; private shadowDirty = 4; private frame = 0
  /** Frame the whole room: distance from the room width and the viewport aspect, so nothing is cut off on any window shape. */
  private fit() {
    const t = Math.tan((this.camera.fov * Math.PI) / 360), halfW = this.bounds.w / 2 + 1.8, halfD = this.bounds.d / 2 + 1.3
    const byW = halfW / (t * this.camera.aspect), byD = halfD / (t * Math.sin(this.home.pol) * 1.15)
    const zoom = this.home.rad ? this.orbit.rad / this.home.rad : 1
    this.home.rad = Math.max(byW, byD) * 1.0; this.orbit.rad = this.home.rad * zoom
  }
  resize() {
    const el = this.canvas.parentElement ?? this.canvas, w = el.clientWidth || 800, h = el.clientHeight || 600
    this.dpr = Math.min(window.devicePixelRatio || 1, this.fps < 35 ? 1 : 1.5)
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.fit()
  }
  private bind() {
    const c = this.canvas; let lx = 0, ly = 0, down = false
    c.addEventListener('pointerdown', (e) => { down = true; this.dragged = 0; lx = e.clientX; ly = e.clientY; c.setPointerCapture(e.pointerId) })
    c.addEventListener('pointermove', (e) => {
      if (down && !this.focus) { const dx = e.clientX - lx, dy = e.clientY - ly; this.dragged += Math.abs(dx) + Math.abs(dy); lx = e.clientX; ly = e.clientY; this.orbit.az = Math.max(-1.2, Math.min(1.2, this.orbit.az - dx * 0.005)); this.orbit.pol = Math.max(0.45, Math.min(1.35, this.orbit.pol - dy * 0.004)) ; return }
      if (this.focus || down) return
      const id = this.pickAt(e.clientX, e.clientY); if (id !== this.hoverId) { this.setHover(id) }
      this.onHover?.(id, e.clientX, e.clientY)
    })
    c.addEventListener('pointerup', (e) => { down = false; if (this.dragged < 5 && !this.focus) { const id = this.pickAt(e.clientX, e.clientY); if (id) this.onClickSeat?.(id) } })
    c.addEventListener('pointerleave', () => { this.setHover(''); this.onHover?.('', 0, 0) })
    c.addEventListener('wheel', (e) => { if (this.focus) return; e.preventDefault(); this.orbit.rad = Math.max(5, Math.min(this.home.rad * 1.4, this.orbit.rad * (1 + e.deltaY * 0.001))) }, { passive: false })
  }
  private pickAt(x: number, y: number): string {
    const r = this.canvas.getBoundingClientRect(); this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const hit = this.raycaster.intersectObjects(this.pickables, true).find((h) => h.object.userData.mid); return (hit?.object.userData.mid as string) ?? ''
  }
  private setHover(id: string) {
    if (this.hoverId && this.seats.get(this.hoverId)) gsap.to(((this.seats.get(this.hoverId)!.ring.material) as THREE.MeshBasicMaterial), { opacity: 0, duration: 0.25 })
    this.hoverId = id; this.canvas.style.cursor = id ? 'pointer' : 'grab'
    if (id && this.seats.get(id)) gsap.to(((this.seats.get(id)!.ring.material) as THREE.MeshBasicMaterial), { opacity: 0.9, duration: 0.25 })
  }

  // ---------- presenter: fly to a laptop, open the lid ----------
  private d = (s: number) => (this.anim ? s : 0)
  /** A point in a seat's own frame (the seat is turned to face the room), as world coordinates. */
  private at(s: Seat, x: number, y: number, z: number) { s.group.updateMatrixWorld(true); return s.group.localToWorld(new THREE.Vector3(x, y, z)) }
  private deskPose(id: string): { pos: THREE.Vector3; tgt: THREE.Vector3 } {
    const s = this.seats.get(id)!, ly = 0.774 + 0.014 + Math.sin(LID_OPEN) * 0.115 + 0.005, lz = 0.05 - 0.115 - 0.03
    return { tgt: this.at(s, 0, ly, lz), pos: this.at(s, 0, ly + 0.075, lz + 0.62) }
  }
  private midPose(s: Seat) { return { pos: this.at(s, 0, 1.7, 1.9), tgt: this.at(s, 0, 0.8, 0) } }
  private tweenCamera(pos: THREE.Vector3, tgt: THREE.Vector3, dur: number) {
    this.flying = true
    return new Promise<void>((res) => { const t1 = gsap.to(this.camera.position, { x: pos.x, y: pos.y, z: pos.z, duration: this.d(dur), ease: 'power3.inOut' }); gsap.to(this.target, { x: tgt.x, y: tgt.y, z: tgt.z, duration: this.d(dur), ease: 'power3.inOut', onComplete: () => res() }); void t1 })
  }
  private lid(s: Seat, open: boolean, dur: number, overshoot = true) {
    return new Promise<void>((res) => {
      gsap.to(s.pivot.rotation, { x: open ? -LID_OPEN : -s.laptop.rest, duration: this.d(dur), ease: open && overshoot ? 'back.out(1.6)' : 'power2.inOut', onComplete: () => res() })
      const to = open ? 1 : s.litRest, proxy = { v: s.lit }
      gsap.to(proxy, { v: to, duration: this.d(dur), onUpdate: () => { s.lit = proxy.v; s.laptop.setBright(proxy.v) } })
    })
  }
  async openLid(id: string): Promise<void> {
    const s = this.seats.get(id); if (!s) return
    if (!this.saved) this.saved = { pos: this.camera.position.clone(), tgt: this.target.clone() }
    this.focus = id; this.setHover(''); this.onHover?.('', 0, 0)
    const pose = this.deskPose(id)
    // 1) glide behind the chair looking at the closed laptop, person steps out of frame
    const mp = this.midPose(s)
    await this.tweenCamera(mp.pos, mp.tgt, 1.0)
    if (this.focus !== id) return
    gsap.to(s.avatar.scale, { x: 0.001, y: 0.001, z: 0.001, duration: this.d(0.4) }); s.light.visible = false
    // 2) lid swings open while the camera settles in front of the screen
    await Promise.all([this.lid(s, true, 0.9), this.tweenCamera(pose.pos, pose.tgt, 0.95)])
  }
  async closeLid(): Promise<void> {
    const id = this.focus; const s = id ? this.seats.get(id) : null; if (!s || !id) return
    const mp = this.midPose(s)
    await Promise.all([this.lid(s, false, 0.6, false), this.tweenCamera(mp.pos, mp.tgt, 0.6)])
    gsap.to(s.avatar.scale, { x: 1, y: 1, z: 1, duration: this.d(0.4) }); s.light.visible = true
    if (this.saved) await this.tweenCamera(this.saved.pos, this.saved.tgt, 1.1)
    this.saved = null; this.focus = null; this.flying = false
    this.orbit.az = Math.atan2(this.camera.position.x - this.home.tx, this.camera.position.z - this.home.tz); this.orbit.rad = this.camera.position.distanceTo(new THREE.Vector3(this.home.tx, this.home.ty, this.home.tz)); this.orbit.pol = Math.acos((this.camera.position.y - this.home.ty) / this.orbit.rad)
  }
  async switchLid(id: string): Promise<void> {
    const prev = this.focus ? this.seats.get(this.focus) : null; const s = this.seats.get(id); if (!s) return
    if (prev) { await this.lid(prev, false, 0.45, false); gsap.to(prev.avatar.scale, { x: 1, y: 1, z: 1, duration: this.d(0.3) }); prev.light.visible = true }
    this.focus = id; const mp = this.midPose(s)
    await this.tweenCamera(mp.pos, mp.tgt, 0.9); if (this.focus !== id) return
    gsap.to(s.avatar.scale, { x: 0.001, y: 0.001, z: 0.001, duration: this.d(0.3) }); s.light.visible = false
    const pose = this.deskPose(id); await Promise.all([this.lid(s, true, 0.9), this.tweenCamera(pose.pos, pose.tgt, 0.9)])
  }
  screenRect() {
    const s = this.focus ? this.seats.get(this.focus) : null; if (!s) return null
    this.scene.updateMatrixWorld(true); this.camera.updateMatrixWorld(); const hw = 0.16 - 0.006, hh = 0.105 - 0.006
    const ps = [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]].map(([x, y]) => this.project(s.screen.localToWorld(new THREE.Vector3(x!, y!, 0))))
    const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }

  // ---------- loop ----------
  private loop = (now: number) => {
    if (document.hidden) { this.raf = 0; return }
    this.raf = requestAnimationFrame(this.loop)
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016; this.last = now
    if (!this.focus && !this.flying && this.anim) this.orbit.az += Math.sin(now / 6000) * 0.00018 // idle sway
    this.applyOrbit()
    const tt = now / 1000
    if (this.anim) for (const f of this.living) f(tt)
    this.seats.forEach((s) => { s.light.position.y = 1.7 + Math.sin(now / 700 + s.pos.x) * 0.03; if (s.bubble) s.bubble.position.y = 2.05 + Math.sin(now / 420 + s.pos.x) * (s.bubble.userData.tone === 'you' ? 0.05 : 0.02); if (this.focus !== s.id) { if (this.anim && s.avatar.visible) s.person.update(tt); s.laptop.update(tt) } })
    this.frame++; this.renderer.shadowMap.needsUpdate = this.shadowDirty > 0 || !!this.focus || this.flying || (this.anim && this.frame % 5 === 0); if (this.shadowDirty > 0) this.shadowDirty--
    this.renderer.render(this.scene, this.camera); this.onFrame?.()
    this.frames.push(dt); if (this.frames.length >= 60) { this.fps = 1 / (this.frames.reduce((a, b) => a + b, 0) / this.frames.length); this.frames.length = 0; const want = this.fps < 35 ? 1 : 1.5; if (want !== this.dpr) this.resize() }
  }
  dispose() {
    cancelAnimationFrame(this.raf); this.gone = true; document.removeEventListener('visibilitychange', this.wake); this.ro?.disconnect(); gsap.killTweensOf(this.orbit); gsap.killTweensOf(this.camera.position); gsap.killTweensOf(this.target)
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose() }) })
    this.scene.environment?.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss()
  }
}

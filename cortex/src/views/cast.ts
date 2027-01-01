import { patch } from '../ui/patch'
import { ymd } from '../core/dayapi'
import { findUser, fh, loadExtra, loadTeam, sum, WORK, type CUser, type Extra, type Team } from '../core/cadteam'
import * as THREE from 'three'
import gsap from 'gsap'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { avatar } from '../ui/avatar'
import { openEntity } from '../ui/drawer'
import { owedPRs } from '../core/intel'
import { presenceText } from '../core/metrics'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildStanding, type Standing } from '../scene3d/standing'
import { dustMotes } from '../scene3d/ambience'
import { setPresenter } from '../workspace'
import type { Presenter } from '../scene3d/office3d'
import type { ViewInstance } from './registry'
import type { Member, OrgSnapshot } from '../core/models'

/**
 * Cast: the team as a lineup on a turntable. Everyone stands with a laptop; the one in front has their real PRs and work items
 * floating around them, wired to the laptop. Arrows, wheel, thumbnails or a click on someone steps them forward. Drag to spin.
 */
const TONE: Record<string, string> = { blocked: '#ff5d6c', review: '#6aa9ff', healthy: '#3ddc97', active: '#6aa9ff', idle: '#7b8fa5' }
interface Chip { kind: 'pr' | 'item'; id: string; label: string; sub: string; color: string; why: string }
interface Fig { m: Member; s: Standing; g: THREE.Group; a: { v: number } }

const chipsOf = (o: OrgSnapshot, m: Member): Chip[] => {
  const mine = o.prs.filter((p) => p.authorId === m.id).map((p): Chip => ({ kind: 'pr', id: p.id, label: `#${p.id} ${p.title}`, sub: `${p.ageDays}d · ${p.status}${p.ci === 'fail' ? ' · CI failed' : ''}`, color: TONE[p.status] ?? TONE.review!, why: 'Wrote' }))
  const owe = owedPRs(o, m).filter((p) => p.authorId !== m.id).map((p): Chip => ({ kind: 'pr', id: p.id, label: `#${p.id} ${p.title}`, sub: `${p.ageDays}d · waiting on them`, color: '#ffb454', why: 'Review owed' }))
  const wi = o.items.filter((i) => i.assigneeId === m.id).map((i): Chip => ({ kind: 'item', id: i.id, label: `${i.id} ${i.title}`, sub: `${i.kind}${i.state && i.state !== '—' ? ' · ' + i.state : ''}`, color: i.blocked ? '#ff5d6c' : '#3ddc97', why: 'Work item' }))
  return [...mine.filter((c) => c.color === TONE.blocked), ...owe, ...wi, ...mine.filter((c) => c.color !== TONE.blocked)]
}
const label = (c: Chip): THREE.Sprite => {
  const cv = document.createElement('canvas'); cv.width = 520; cv.height = 96; const g = cv.getContext('2d')!
  g.fillStyle = 'rgba(12,16,28,.9)'; g.strokeStyle = c.color; g.lineWidth = 3; g.beginPath(); g.roundRect(4, 4, 512, 88, 44); g.fill(); g.stroke()
  g.fillStyle = c.color; g.beginPath(); g.arc(46, 48, 13, 0, 7); g.fill()
  g.fillStyle = '#eaf0fb'; g.font = '600 30px Inter, system-ui, sans-serif'; g.textBaseline = 'middle'
  let t = c.label; while (g.measureText(t).width > 400 && t.length > 6) t = t.slice(0, -2); if (t !== c.label) t += '…'
  g.fillText(t, 76, 40); g.fillStyle = '#8f9bb3'; g.font = '500 22px Inter, system-ui, sans-serif'; g.fillText(c.sub, 76, 72)
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); sp.scale.set(0.8, 0.148, 1); sp.userData = { kind: c.kind, id: c.id }; return sp
}

export function mountCast(root: HTMLElement): ViewInstance {
  const el = h('div', 'cast'); root.appendChild(el)
  el.innerHTML = `<div class="cbig" aria-hidden="true"></div><canvas class="ccv" aria-label="The team, one person at a time"></canvas>
    <div class="cinfo"></div><aside class="clist" aria-label="Connected work"></aside>
    <div class="crow"><button class="carr l" data-step="-1" aria-label="Previous person">${li('chevron', 18).replace('<svg ', '<svg style="transform:rotate(180deg)" ')}</button><div class="cthumbs" role="tablist" aria-label="People"></div><button class="carr r" data-step="1" aria-label="Next person">${li('chevron', 18)}</button></div><p class="chint">Double-click a person to open their laptop · drag to spin · scroll or ← → to switch</p>`
  const cv = el.querySelector<HTMLCanvasElement>('.ccv')!, big = el.querySelector<HTMLElement>('.cbig')!, info = el.querySelector<HTMLElement>('.cinfo')!, list = el.querySelector<HTMLElement>('.clist')!, thumbs = el.querySelector<HTMLElement>('.cthumbs')!

  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace
  const tgtV = new THREE.Vector3(0, 0.95, 0), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 0.1, 60); cam.position.set(0, 1.5, 9.6); cam.lookAt(0, 0.95, 0)
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.45; pm.dispose()
  scene.fog = new THREE.Fog(0x080b13, 11, 24)
  const dust = dustMotes(9, 6, 140); dust.points.position.set(0, 0, 0); scene.add(dust.points)
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1a1c26, 0.9))
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(2.5, 4.5, 4); scene.add(key)
  const rim = new THREE.DirectionalLight(0x7aa8ff, 1.6); rim.position.set(-4, 2.5, -3); scene.add(rim)
  // turntable
  const deck = new THREE.Group(); scene.add(deck)
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, 0.06, 96), new THREE.MeshStandardMaterial({ color: 0x151823, roughness: 0.55, metalness: 0.4 })); disc.position.y = -0.03; deck.add(disc)
  const mkRing = (r: number, o: number) => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.012, 128), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: o, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.y = 0.002; deck.add(m); return m }
  mkRing(4.55, 0.28); mkRing(3.2, 0.1); mkRing(1.9, 0.07)
  const ticks = new THREE.Group(); deck.add(ticks); for (let i = 0; i < 72; i++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.012, i % 6 === 0 ? 0.16 : 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: i % 6 === 0 ? 0.35 : 0.16 })); const a = (i / 72) * 6.2832; t.position.set(Math.cos(a) * 4.3, 0.003, Math.sin(a) * 4.3); t.rotation.set(-Math.PI / 2, 0, -a + Math.PI / 2); ticks.add(t) }
  const blob = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!, gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c) })()
  const fade = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const g = c.getContext('2d')!, gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(c) })()
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.5, 6, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0x8fb4ff, transparent: true, opacity: 0.11, alphaMap: fade, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); cone.position.y = 3; scene.add(cone)
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.82, 96), new THREE.MeshBasicMaterial({ color: 0x8fb4ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false })); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.012; scene.add(halo)
  const halo2 = halo.clone(); halo2.material = (halo.material as THREE.MeshBasicMaterial).clone(); scene.add(halo2)
  const stage = new THREE.Group(); scene.add(stage)
  const chipsG = new THREE.Group(); scene.add(chipsG)
  const lineGeo = new THREE.BufferGeometry(), lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x6aa9ff, transparent: true, opacity: 0.4 })); lines.frustumCulled = false; scene.add(lines)

  let locked = false, soloId = '', homeZ = 9.6, figs: Fig[] = [], sig = '', sel = 0, selF = 0, chips: Chip[] = [], sprites: THREE.Sprite[] = [], spin = 0, gone = false, raf = 0, wheelAt = 0
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2()

  /** The row of faces follows the person on stage, also when the window changes size. */
  const follow = () => { const b = thumbs.children[sel] as HTMLElement | undefined; if (b) thumbs.scrollLeft += b.getBoundingClientRect().left + b.offsetWidth / 2 - thumbs.getBoundingClientRect().left - thumbs.clientWidth / 2 }
  new ResizeObserver(() => follow()).observe(thumbs)
  const drawThumbs = (o: OrgSnapshot) => { patch(thumbs, o.members.map((m, i) => `<button role="tab" data-i="${i}" title="${esc(m.name)}" aria-label="${esc(m.name)}">${avatar(m.name, 34, m.presence)}</button>`).join('')) }
  const build = (o: OrgSnapshot) => {
    figs.forEach((f) => stage.remove(f.g)); figs = []
    const leaveNow = new Set((o.leaves ?? []).filter((l) => l.from <= ymd(new Date()) && ymd(new Date()) <= l.to).map((l) => l.memberId))
    o.members.forEach((m) => { const acc = o.teams.find((t) => t.id === m.teamId)?.accent ?? '#6aa9ff', s = buildStanding(m.name, m.id, acc, m.presence === 'leave' || leaveNow.has(m.id)); const g = new THREE.Group(); g.add(s.group); g.userData.id = m.id
      const sh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: blob, transparent: true, opacity: 0.8, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.006; g.add(sh)
      const a = { v: 0 }; gsap.to(a, { v: 1, duration: 1.1, delay: 0.15 + figs.length * 0.07, ease: 'power3.out' }); stage.add(g); figs.push({ m, s, g, a }) })
    drawThumbs(o)
    const me = o.members.findIndex((m) => m.name === o.me); sel = selF = Math.max(0, me)
  }
  const refreshChips = () => {
    sprites.forEach((s) => { chipsG.remove(s); (s.material as THREE.SpriteMaterial).map?.dispose(); s.material.dispose() }); sprites = []
    const o = store.get('org'), f = figs[sel]; if (!o || !f) return
    chips = chipsOf(o, f.m); chips.slice(0, 9).forEach((c) => { const sp = label(c); sp.scale.multiplyScalar(0.001); sprites.push(sp); chipsG.add(sp); gsap.to(sp.scale, { x: 0.8, y: 0.148, duration: 0.7, delay: 0.5 + sprites.length * 0.05, ease: 'back.out(1.6)' }) })
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sprites.length * 6), 3))
    const ac = new THREE.Color(o.teams.find((t) => t.id === f.m.teamId)?.accent ?? '#6aa9ff'); lines.material = new THREE.LineBasicMaterial({ color: ac, transparent: true, opacity: 0.38 }); halo.material = (halo.material as THREE.MeshBasicMaterial); (halo.material as THREE.MeshBasicMaterial).color.copy(ac); (halo2.material as THREE.MeshBasicMaterial).color.copy(ac); (cone.material as THREE.MeshBasicMaterial).color.copy(ac).lerp(new THREE.Color(0xffffff), 0.35)
  }
  let tab: 'work' | 'cad' = (localStorage.getItem('cortex.cast.tab') as 'work' | 'cad') || 'cad', team0: Team | null = null, teamP: Promise<Team> | null = null; const extras = new Map<string, Extra | null>()
  const ST: Record<string, [string, string]> = { DONE: ['check-circle', 'done'], IN_PROGRESS: ['play-circle', 'doing'], TODO: ['clock', 'todo'] }
  /** The person's Cadence day: hours against an 8h day, each task with its state, the stand-up they gave and what is overdue. Read only, through your own Cadence login. */
  const cadHtml = (m: Member, cu: CUser | undefined | false | null, cs: ReturnType<typeof sum> | null): string => {
    if (!team0) return `<p class="cz">${li('refresh', 14)} Reading Cadence…</p>`
    if (!team0.ok) return `<p class="cz">${li('alert', 14)} ${esc(team0.error ?? 'Cadence is not connected.')}</p>`
    if (!cu || !cs) return `<p class="cz">${li('calendar', 14)} ${esc(m.name.split(' ')[0]!)} is not in the Cadence list${team0.manager ? ' (no matching person in your Cadence team)' : ' you can see (you only see your own day)'}.</p>`
    if (!cu.readable) return `<p class="cz">${li('alert', 14)} Cadence does not let you read ${esc(m.name.split(' ')[0]!)}’s day.</p>`
    const ex = extras.get(cu.id), pct = Math.min(100, Math.round((cs.planned / WORK) * 100)), apct = Math.min(100, Math.round((cs.actual / WORK) * 100))
    const row = (t: CUser['tasks'][number]) => { const [ic, k] = ST[t.status] ?? ST.TODO!; return `<li class="ct ${k}"><i>${li(ic, 15)}</i><span><b>${esc(t.title)}</b><small>${esc(t.cat)}${t.unplanned ? ' · unplanned' : ''}</small></span><em>${t.status === 'DONE' && t.actual != null ? fh(t.actual) : t.est != null ? fh(t.est) : ''}</em></li>` }
    const by = (st: string) => cu.tasks.filter((t) => (st === 'TODO' ? !['DONE', 'IN_PROGRESS'].includes(t.status) : t.status === st))
    const grp = (title: string, ic: string, ts: CUser['tasks']) => ts.length ? `<h3>${li(ic, 13)}${title}<span>${ts.length}</span></h3><ul class="ctl">${ts.map(row).join('')}</ul>` : ''
    const su = ex?.standup ? `<h3>${li('message', 13)}Stand-up<span>${new Date(ex.standup.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></h3><div class="csu">${(['YESTERDAY', 'TODAY', 'BLOCKER'] as const).map((k) => { const it = ex.standup!.items.filter((x) => x.type === k); return it.length ? `<p class="${k.toLowerCase()}"><b>${k === 'YESTERDAY' ? 'Yesterday' : k === 'TODAY' ? 'Today' : 'Blocker'}</b>${it.map((x) => esc(x.text)).join(' · ')}</p>` : '' }).join('')}</div>` : ''
    const od = ex?.overdue?.length ? `<h3 class="warn">${li('alert', 13)}Overdue<span>${ex.overdue.length}</span></h3><ul class="ctl">${ex.overdue.slice(0, 5).map((t) => `<li class="ct late"><i>${li('alert', 15)}</i><span><b>${esc(t.title)}</b><small>from ${esc(t.date)}</small></span><em>${t.est != null ? fh(t.est) : ''}</em></li>`).join('')}</ul>` : ''
    return `<div class="chrs ${cs.state}"><div class="chn"><b>${fh(cs.planned)}</b><small>of ${WORK}h planned</small></div><div class="chn"><b>${cs.done}/${cs.count}</b><small>tasks done</small></div><div class="chn"><b>${fh(cs.actual)}</b><small>logged</small></div>
      <div class="chb" role="img" aria-label="${fh(cs.planned)} planned, ${fh(cs.actual)} done of ${WORK} hours"><i style="width:${pct}%"></i><u style="width:${apct}%"></u></div></div>
      ${cs.count ? grp('In progress', 'play-circle', by('IN_PROGRESS')) + grp('To do', 'clock', by('TODO')) + grp('Done', 'check-circle', by('DONE')) : `<p class="cz">${li('calendar', 14)} Nothing planned in Cadence today.</p>`}${su}${od}`
  }
  const loadCad = async (m: Member) => {
    if (!team0) { teamP ??= loadTeam(ymd(new Date())); team0 = await teamP; if (tab === 'cad' && figs[sel]?.m.id === m.id) return panels() }
    const cu = team0.ok ? findUser(team0, m.name) : undefined
    if (cu?.readable && !extras.has(cu.id)) { extras.set(cu.id, null); extras.set(cu.id, await loadExtra(cu.id, ymd(new Date()))); if (tab === 'cad' && figs[sel]?.m.id === m.id) panels() }
  }
  const panels = () => {
    const o = store.get('org'), f = figs[sel]; if (!o || !f) return
    const m = f.m, team = o.teams.find((t) => t.id === m.teamId), today = ymd(new Date())
    const lv = (o.leaves ?? []).find((l) => l.memberId === m.id && l.to >= today), mineP = o.prs.filter((p) => p.authorId === m.id), blocked = mineP.filter((p) => p.status === 'blocked').length, owes = owedPRs(o, m).length, wi = o.items.filter((i) => i.assigneeId === m.id).length
    const first = m.name.split(' ')[0]!.toUpperCase(); if (big.textContent !== first) { big.textContent = first; gsap.fromTo(big, { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, ease: 'power3.out' }) }
    const lvTxt = lv ? `${lv.from <= today ? 'On' : 'Upcoming'} ${lv.type.toLowerCase()} · ${new Date(lv.from + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' })}${lv.to !== lv.from ? ' – ' + new Date(lv.to + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' }) : ''}` : ''
    patch(info, `<small>${String(sel + 1).padStart(2, '0')} / ${String(figs.length).padStart(2, '0')} · ${esc(team?.name ?? '')}</small><h2>${esc(m.name)}${m.name === o.me ? ' <em>you</em>' : ''}</h2><p class="cs"><i class="${m.presence}"></i>${lv && lv.from <= today ? '' : esc(presenceText(o, m.presence)) + (lvTxt ? ' · ' : '')}${lvTxt ? `<b>${esc(lvTxt)}</b>` : ''}</p>
      <dl><div><dt>${mineP.length}</dt><dd>PRs</dd></div><div class="${owes >= 3 ? 'w' : ''}"><dt>${owes}</dt><dd>reviews owed</dd></div><div><dt>${wi}</dt><dd>work items</dd></div><div class="${blocked ? 'b' : ''}"><dt>${blocked}</dt><dd>blocked</dd></div></dl>
      <button class="act" data-m="${esc(m.id)}">${li('user', 14)}Full detail</button>`)
    const grp = (t: string, cs: Chip[]) => cs.length ? `<h3>${t}<span>${cs.length}</span></h3>${cs.map((c) => `<button class="cc" data-k="${c.kind}" data-id="${esc(c.id)}"><i style="background:${c.color}"></i><span><b>${esc(c.label)}</b><small>${esc(c.sub)}</small></span><em>${li('chevron', 13)}</em></button>`).join('')}` : ''
    const cu = team0 && findUser(team0, m.name), cs = cu ? sum(cu) : null
    const tabs = `<nav class="ctabs" role="tablist"><button role="tab" data-tab="work" aria-selected="${tab === 'work'}">${li('pr', 14)}Work<span>${chips.length}</span></button><button role="tab" data-tab="cad" aria-selected="${tab === 'cad'}">${li('calendar', 14)}Cadence<span>${cs ? cs.count : '–'}</span></button></nav>`
    if (tab === 'cad') { patch(list, tabs + cadHtml(m, cu, cs)); void loadCad(m) }
    else patch(list, tabs + (chips.length ? grp('Pull requests', chips.filter((c) => c.kind === 'pr' && c.why === 'Wrote')) + grp('Reviews waiting on them', chips.filter((c) => c.why === 'Review owed')) + grp('Work items', chips.filter((c) => c.kind === 'item')) : '<p class="cz">Nothing connected right now.</p>'))
    thumbs.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === sel)))
    follow()
  }
  const go = (i: number, instant = false) => {
    if (!figs.length || (locked && !instant)) return; const n = figs.length; i = ((i % n) + n) % n; let d = i - (selF % n); d = ((d % n) + n) % n; if (d > n / 2) d -= n
    sel = i; spin = 0; refreshChips(); panels()
    if (instant) selF = i; else gsap.to(st, { v: selF + d, duration: 1, ease: 'power3.inOut', overwrite: true })
  }
  const st = { get v() { return selF }, set v(x: number) { selF = x } }

  const resize = () => { const w = el.clientWidth || 1200, hh = el.clientHeight || 700; renderer.setSize(w, hh, false); cam.aspect = w / hh; homeZ = w / hh < 1.2 ? 13 : 9.6; if (!locked) cam.position.z = homeZ; cam.updateProjectionMatrix() }
  const ro = new ResizeObserver(resize); ro.observe(el); resize()

  const clock = new THREE.Clock(), tmpV = new THREE.Vector3(); let px = 0, py = 0
  el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); px = ((e.clientX - r.left) / r.width - 0.5) * 2; py = ((e.clientY - r.top) / r.height - 0.5) * 2 }, { passive: true })
  // Adaptive resolution: on slower graphics the stage drops its pixel density until it holds a smooth frame rate, and climbs back when there is room.
  let scale = 1, cap = 1, lastT = 0, acc = 0, cnt = 0
  const frame = () => {
    raf = requestAnimationFrame(frame); if (gone || document.hidden) return
    const t = clock.getElapsedTime(), n = figs.length
    if (lastT) { const dt = t - lastT; if (dt < 0.5) { acc += dt; cnt++ } } lastT = t
    if (cnt >= 45) { const fps = cnt / acc; acc = 0; cnt = 0; if (fps < 36) cap = Math.max(0.55, scale * 0.95) // never climb back to a density that was already too slow: that would flip back and forth
      const next = fps < 36 ? Math.max(0.55, scale * 0.8) : fps > 56 ? Math.min(cap, scale * 1.15) : scale; if (next !== scale) { scale = next; renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6) * scale) } }
    deck.rotation.y = t * 0.05
    if (!locked) { cam.position.x += (px * 0.9 - cam.position.x) * 0.04; cam.position.y += (1.5 - py * 0.3 - cam.position.y) * 0.04 } cam.lookAt(tgtV)
    const ff = figs[sel]; if (ff) { const fx = ff.g.position.x, fz = ff.g.position.z; cone.position.x = halo.position.x = halo2.position.x = fx; cone.position.z = halo.position.z = halo2.position.z = fz; const pu = (t * 0.7) % 1; halo.scale.setScalar(1 + Math.sin(t * 1.4) * 0.03); halo2.scale.setScalar(1.15 + pu * 0.5); (halo2.material as THREE.MeshBasicMaterial).opacity = 0.5 * (1 - pu); cone.scale.setScalar(ff.g.scale.x) }
    figs.forEach((f, i) => {
      let d = ((i - selF) % n + n) % n; if (d > n / 2) d -= n; const ad = Math.abs(d)
      f.g.visible = ad < 4.6 && f.a.v > 0.001 && (!soloId || soloId === f.m.id)
      f.g.position.set(d * 1.55 + (d === 0 ? 0 : Math.sign(d) * 0.35), 0, 1.15 - Math.min(ad, 4) * 0.62)
      const sc = (1.16 - Math.min(ad, 3) * 0.11) * (0.55 + 0.45 * f.a.v); f.g.scale.setScalar(sc); f.g.position.y = (1 - f.a.v) * -0.5
      f.g.rotation.y = -d * 0.3 + (i === sel ? spin : 0)
      f.s.update(t, Math.max(0, 1 - ad), px, py)
    })
    // chips orbit the focused figure, wired to its laptop
    const k = sprites.length, f = figs[sel]
    if (f && k) {
      const arr = lineGeo.getAttribute('position') as THREE.BufferAttribute | undefined, lap = tmpV.set(0, 1.2, 0.45).multiplyScalar(1).add(f.g.position)
      sprites.forEach((sp, i) => {
        const a = (i / k) * 6.2832 + t * 0.22, rx = 1.7 + (i % 3) * 0.4, y = 0.35 + ((i * 0.37) % 1) * 1.55 + Math.sin(t * 0.8 + i) * 0.04
        sp.position.set(f.g.position.x + Math.cos(a) * rx, y, f.g.position.z + Math.sin(a) * 0.9)
        ;(sp.material as THREE.SpriteMaterial).opacity = 0.55 + 0.45 * ((Math.sin(a) + 1) / 2)
        if (arr) { arr.setXYZ(i * 2, lap.x, lap.y, lap.z); arr.setXYZ(i * 2 + 1, sp.position.x, sp.position.y, sp.position.z) }
      })
      if (arr) arr.needsUpdate = true
    }
    if (store.get('settings').anim !== 'off') dust.update(t)
    renderer.render(scene, cam)
  }


  // ---- presenter: the same laptop moment as the Office. Turn the person, hide them, open the lid, fly to the screen ----
  const tw = (o: object, v: object, d: number) => new Promise<void>((res) => { gsap.to(o, { ...v, duration: d, ease: 'power3.inOut', overwrite: 'auto', onComplete: () => res() }) })
  const spinP = { get v() { return spin }, set v(x: number) { spin = x } }
  const lidP = { v: 0 }
  const world = new THREE.Vector3()
  const focusFig = () => figs[sel]
  const presenter: Presenter = {
    async openLid(id) {
      const i = figs.findIndex((f) => f.m.id === id); if (i < 0) return; if (i !== sel) go(i, true)
      const f = focusFig()!; locked = true; el.classList.add('solo'); const p = f.g.position
      await Promise.all([tw(spinP, { v: Math.PI }, 0.9), tw(cam.position, { x: p.x, y: 1.45, z: p.z + 4.2 }, 1.0), tw(tgtV, { x: p.x, y: 1.0, z: p.z }, 1.0)])
      f.s.solo(true); soloId = f.m.id; chipsG.visible = lines.visible = cone.visible = halo.visible = halo2.visible = false
      f.g.updateMatrixWorld(true); f.s.screen.getWorldPosition(world); const target = world.clone(), pos = world.clone().add(new THREE.Vector3(0, 0.08, 0.7))
      lidP.v = f.s.restLid; f.s.setLid(lidP.v)
      await Promise.all([new Promise<void>((res) => { gsap.to(lidP, { v: 0.32, duration: 0.9, ease: 'back.out(1.5)', overwrite: 'auto', onUpdate: () => f.s.setLid(lidP.v), onComplete: () => res() }) }), tw(cam.position, { x: pos.x, y: pos.y, z: pos.z }, 1.0), tw(tgtV, { x: target.x, y: target.y, z: target.z }, 1.0)])
    },
    async closeLid() {
      const f = focusFig(); if (!f) return; const p = f.g.position
      await Promise.all([new Promise<void>((res) => { lidP.v = 0.32; gsap.to(lidP, { v: f.s.restLid, duration: 0.6, ease: 'power2.inOut', overwrite: 'auto', onUpdate: () => f.s.setLid(lidP.v), onComplete: () => res() }) }), tw(cam.position, { x: p.x, y: 1.45, z: p.z + 4.2 }, 0.7), tw(tgtV, { x: p.x, y: 1.0, z: p.z }, 0.7)])
      f.s.solo(false); soloId = ''; chipsG.visible = lines.visible = cone.visible = halo.visible = halo2.visible = true; el.classList.remove('solo')
      await Promise.all([tw(spinP, { v: 0 }, 0.9), tw(cam.position, { x: 0, y: 1.5, z: homeZ }, 1.0), tw(tgtV, { x: 0, y: 0.95, z: 0 }, 1.0)])
      locked = false
    },
    async switchLid(id) { await presenter.closeLid(); await presenter.openLid(id) },
    screenRect() {
      const f = focusFig(); if (!f) return null
      scene.updateMatrixWorld(true); cam.updateMatrixWorld(); const r = cv.getBoundingClientRect(), hw = 0.16 - 0.006, hh = 0.1025 - 0.006
      const ps = [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]].map(([x, y]) => { const v = f.s.screen.localToWorld(new THREE.Vector3(x!, y!, 0)).project(cam); return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top } })
      const xs = ps.map((q) => q.x), ys = ps.map((q) => q.y), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
    },
  }
  setPresenter(presenter)

  // pointer: drag spins the focused person; a click picks a card, a person, or opens the focused one
  let down: { x: number; moved: boolean } | null = null
  const aim = (e: MouseEvent) => { const r = cv.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, cam) }
  const hit = (e: MouseEvent) => {
    aim(e); const s = ray.intersectObjects(sprites, false)[0]; if (s) return { chip: s.object.userData as { kind: 'pr' | 'item'; id: string }, fig: undefined as number | undefined }
    const p = ray.intersectObjects(figs.map((f) => f.g), true)[0]; if (p) { let o: THREE.Object3D | null = p.object; while (o && !o.userData.id) o = o.parent; const i = figs.findIndex((f) => f.g === o); if (i >= 0) return { chip: undefined, fig: i } }
    return null
  }
  cv.addEventListener('pointerdown', (e) => { if (locked) return; down = { x: e.clientX, moved: false }; try { cv.setPointerCapture(e.pointerId) } catch { /* synthetic or lost pointer */ } })
  cv.addEventListener('pointermove', (e) => { if (down) { const dx = e.clientX - down.x; if (Math.abs(dx) > 3) down.moved = true; if (down.moved) { spin += dx * 0.012; down.x = e.clientX; cv.style.cursor = 'grabbing' } } else { const hh = hit(e); cv.style.cursor = hh ? 'pointer' : 'grab' } })
  cv.addEventListener('pointerup', (e) => { const d = down; down = null; cv.style.cursor = 'grab'; if (locked || !d || d.moved) return; const hh = hit(e); if (!hh) return; if (hh.chip) openEntity(hh.chip.kind, hh.chip.id); else if (hh.fig === undefined) return; else if (hh.fig !== sel) go(hh.fig!) })
  cv.addEventListener('dblclick', (e) => { if (locked) return; const hh = hit(e); if (hh && hh.fig === sel) dispatchEvent(new CustomEvent('cortex:open-workspace', { detail: figs[sel]!.m.id })) })
  cv.style.cursor = 'grab'
  el.addEventListener('wheel', (e) => { if (locked) return; if ((e.target as HTMLElement).closest('.clist')) return; e.preventDefault(); const now = performance.now(); if (now - wheelAt < 420 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 8) return; wheelAt = now; go(sel + ((e.deltaY || e.deltaX) > 0 ? 1 : -1)) }, { passive: false })
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, s = t.closest<HTMLElement>('[data-step]'), i = t.closest<HTMLElement>('[data-i]'), c = t.closest<HTMLElement>('.cc'), m = t.closest<HTMLElement>('[data-m]'), tb = t.closest<HTMLElement>('[data-tab]')
    if (tb) { tab = tb.dataset.tab as 'work' | 'cad'; try { localStorage.setItem('cortex.cast.tab', tab) } catch { /* ignore */ } panels() } else if (s) go(sel + Number(s.dataset.step)); else if (i) go(Number(i.dataset.i)); else if (c) openEntity(c.dataset.k as 'pr', c.dataset.id!); else if (m) openEntity('member', m.dataset.m!)
  })
  const onKey = (e: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.metaKey || e.ctrlKey) return; if (e.key === 'ArrowRight') go(sel + 1); else if (e.key === 'ArrowLeft') go(sel - 1) }
  addEventListener('keydown', onKey)

  const onLeave = (o: OrgSnapshot, id: string) => (o.leaves ?? []).some((l) => l.memberId === id && l.from <= ymd(new Date()) && ymd(new Date()) <= l.to)
  const sync = () => {
    const o = store.get('org'); if (!o || !o.members.length || locked) return
    const s = o.members.map((m) => m.id + m.name + m.teamId + (m.presence === 'leave' || onLeave(o, m.id) ? 'L' : '')).join('|')
    if (s !== sig) { const keep = figs[sel]?.m.id; sig = s; build(o); const k = o.members.findIndex((m) => m.id === keep); if (k >= 0) sel = selF = k; go(sel, true) } else { figs.forEach((f, i) => { f.m = o.members[i]! }); drawThumbs(o); if (JSON.stringify(chipsOf(o, figs[sel]!.m)) !== JSON.stringify(chips)) refreshChips(); panels() }
  }
  sync(); const off = store.on('org', sync); raf = requestAnimationFrame(frame)
  return { unmount() { gone = true; setPresenter(null); gsap.killTweensOf(cam.position); gsap.killTweensOf(tgtV); gsap.killTweensOf(lidP); cancelAnimationFrame(raf); off(); ro.disconnect(); removeEventListener('keydown', onKey); gsap.killTweensOf(st); sprites.forEach((s) => gsap.killTweensOf(s.scale)); scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mt = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mt) ? mt : mt ? [mt] : []).forEach((x) => x.dispose()) }); figs.forEach((f) => gsap.killTweensOf(f.a)); gsap.killTweensOf(big); blob.dispose(); fade.dispose(); renderer.dispose(); renderer.forceContextLoss(); el.remove() } }
}

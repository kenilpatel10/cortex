import { patch } from '../ui/patch'
import * as THREE from 'three'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { Office3D } from '../scene3d/office3d'
import { setPresenter } from '../workspace'
import { openEntity } from '../ui/drawer'
import { metrics, presenceText } from '../core/metrics'
import { ping, onSound, setSound, soundOn } from '../ui/sound'
import { needsOwner } from '../core/intel'
import { register, type ViewCtx } from './registry'

type Alert = { text: string; tone: 'you' | 'blocked'; kind: 'pr' | 'terminal'; id: string }
/** What each person would call out: waiting on you (hand up), or blocked. */
function alertsOf(o: NonNullable<ReturnType<typeof store.get<'org'>>>): Map<string, Alert> {
  const out = new Map<string, Alert>(), me = o.members.find((m) => m.name === o.me)
  const need = new Map<string, typeof o.prs>(); o.prs.filter((p) => p.needsMe).forEach((p) => need.set(p.authorId, [...(need.get(p.authorId) ?? []), p]))
  need.forEach((ps, id) => { const oldest = [...ps].sort((a, b) => b.ageDays - a.ageDays)[0]!; out.set(id, { text: ps.length === 1 ? `#${oldest.id} needs your review` : `${ps.length} PRs need your review`, tone: 'you', kind: 'pr', id: oldest.id }) })
  o.prs.filter((p) => p.status === 'blocked').forEach((p) => { if (!out.has(p.authorId)) out.set(p.authorId, { text: `Blocked: ${p.blockReason ?? 'blocked'}`, tone: 'blocked', kind: 'pr', id: p.id }) })
  const wt = o.terminals.find((t) => t.state === 'waiting'); if (me && wt) out.set(me.id, { text: 'A terminal is waiting for you', tone: 'you', kind: 'terminal', id: wt.id })
  return out
}
/** The office: a real 3D room (lit meshes, shadows). Click a desk and the camera flies to that person's MacBook, the lid opens, the workspace boots on its screen. */
register({
  id: 'office', name: 'Office', icon: 'office', particleShape: null, own3d: true, minGPU: 1, supportsMobile: false, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root, stage, engine }: ViewCtx) {
    const org = store.get('org'); if (!org) return { unmount() {} }
    const key = (o: typeof org) => o.members.map((m) => m.id + m.teamId + m.presence).join()
    let first = true, canvas: HTMLCanvasElement, scene: Office3D | null = null, built = key(org)
    const tip = h('div', 'glass tip'), labels = h('div', 'nlabels'), hint = h('div', 'hud-title boot', '<b>Office</b><span>drag to look around · scroll to zoom · click a desk, screen or team</span>')
    const snd = h('button', 'sndbtn glass'); snd.setAttribute('aria-label', 'Sound'); const paintSnd = () => { snd.innerHTML = soundOn() ? li('bell', 15) + ' Sound on' : li('bell-off', 15) + ' Sound off'; snd.setAttribute('aria-pressed', String(soundOn())) }; paintSnd(); snd.title = 'Chime when someone raises a hand (needs a click first)'; snd.onclick = () => setSound(!soundOn()); const offSnd = onSound(paintSnd)
    // open items nobody owns yet: a tray in the corner, each row opens its details, one button asks for a suggested plan
    const tray = h('aside', 'ownertray glass'); let trayOpen = false
    const paintTray = () => {
      const o = store.get('org'), rows = o ? needsOwner(o) : []; tray.hidden = !rows.length
      patch(tray, `<button class="hd" aria-expanded="${trayOpen}"><span>Needs an owner</span><span class="n">${rows.length}</span></button>` + (trayOpen ? `<ul>${rows.slice(0, 8).map((r) => `<li><button data-e="${r.kind}:${esc(r.id)}"><span>${esc(r.title)}</span><small>${esc(r.sub)}</small></button></li>`).join('')}</ul>${rows.length > 8 ? `<small style="display:block;padding:0 14px 8px;color:var(--mute)">+${rows.length - 8} more in the brief</small>` : ''}<button class="go" data-plan>Suggest who takes them</button>` : ''))
    }
    tray.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return; if (b.classList.contains('hd')) { trayOpen = !trayOpen; return paintTray() } if (b.dataset.plan !== undefined) return void dispatchEvent(new CustomEvent('cortex:ask', { detail: 'align the work' })); if (b.dataset.e) { const [k, ...r] = b.dataset.e.split(':'); openEntity(k as Parameters<typeof openEntity>[0], r.join(':')) } }
    const offTray = store.on('org', paintTray); paintTray()
    tip.hidden = true; root.append(hint, labels, tip, snd, tray)
    labels.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-team]'); if (b) openEntity('team', b.dataset.team!) })
    const v = new THREE.Vector3()
    let alerts = new Map<string, Alert>()
    const applyAlerts = (o: typeof org) => { alerts = alertsOf(o); scene?.setAlerts(new Map([...alerts].map(([k, a]) => [k, { text: a.text, tone: a.tone }]))) }
    const make = (o: typeof org): boolean => {
      canvas = h('canvas', 'gl gl3d'); stage.insertBefore(canvas, stage.firstChild)
      try { const calm = engine.anim !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches; scene = new Office3D(canvas, o, calm, first && calm); first = false; if (calm) { canvas.style.opacity = '0'; canvas.style.transition = 'opacity .7s'; requestAnimationFrame(() => requestAnimationFrame(() => { canvas.style.opacity = '1' })) } } catch { canvas.remove(); scene = null; hint.innerHTML = '<b>Office</b><span>3D is not available on this device. Use the Work view.</span>'; return false }
      const sc = scene
      labels.innerHTML = sc.zoneList.map((z, i) => `<button class="zl" data-team="${esc(z.id)}" data-z="${i}" style="--ac:${z.accent}" title="Open ${esc(z.name)}"><i></i>${esc(z.name)}</button>`).join('')
      setPresenter(sc); (window as unknown as { cortex: Record<string, unknown> }).cortex.scene3d = sc
      sc.onHover = (id, x, y) => {
        const cur = store.get('org'), m = cur?.members.find((q) => q.id === id)
        if (cur && id.startsWith('alert:')) { const a = alerts.get(id.slice(6)), who = cur.members.find((q) => q.id === id.slice(6)); if (!a || !who) { tip.hidden = true; return } tip.style.setProperty('--ac', a.tone === 'you' ? '#ffd27a' : '#ff8a96'); tip.innerHTML = `<b><i></i>${esc(who.name)}</b><p class="note" style="margin:4px 0">${esc(a.text)}</p><p class="note">Click to open it</p>`; tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 18, innerWidth - 230)}px,${Math.min(y + 14, innerHeight - 150)}px)`; return }
        if (cur && id.startsWith('team:')) {
          const ti = cur.teams.findIndex((q) => q.id === id.slice(5)), t = cur.teams[ti], tm = metrics(cur).teams[ti]; if (!t || !tm) { tip.hidden = true; return }
          tip.style.setProperty('--ac', t.accent)
          tip.innerHTML = `<b><i></i>${esc(t.name)}</b><dl><dt>Health</dt><dd>${Math.round(tm.health * 100)}%</dd><dt>Open PRs</dt><dd>${tm.openPRs}</dd><dt>Blocked</dt><dd class="${tm.blocked ? 'bad' : ''}">${tm.blocked}</dd><dt>Active</dt><dd>${tm.online}/${tm.members}</dd></dl><p class="note">Click for the team</p>`
          tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 18, innerWidth - 230)}px,${Math.min(y + 14, innerHeight - 150)}px)`; return
        }
        if (!cur || !m) { tip.hidden = true; return }
        const t = cur.teams.find((q) => q.id === m.teamId), prs = cur.prs.filter((p) => p.authorId === id).length
        tip.style.setProperty('--ac', t?.accent ?? '#6aa9ff')
        tip.innerHTML = `<b><i></i>${esc(m.name)}</b><dl><dt>Team</dt><dd>${esc(t?.name ?? '')}</dd><dt>Activity</dt><dd>${presenceText(cur, m.presence)}</dd><dt>Open PRs</dt><dd>${prs}</dd></dl><p class="note">Click to open their laptop</p>`
        tip.hidden = false; tip.style.transform = `translate(${Math.min(x + 18, innerWidth - 230)}px,${Math.min(y + 14, innerHeight - 150)}px)`
      }
      sc.onClickSeat = (id) => { tip.hidden = true; if (id.startsWith('team:')) return openEntity('team', id.slice(5)); if (id.startsWith('alert:')) { const a = alerts.get(id.slice(6)); if (a) openEntity(a.kind, a.id); return } dispatchEvent(new CustomEvent('cortex:open-workspace', { detail: id })) }
      sc.onFrame = () => labels.querySelectorAll<HTMLElement>('.zl').forEach((el) => { const z = sc.zoneList[+el.dataset.z!]; if (!z) return; const p = sc.project(v.copy(z.label)); el.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,0)` })
      // a soft chime, panned to where each person sits, for people who raise a hand (a few at a time so it never turns into noise)
      sc.onCall = (ids) => ids.slice(0, 4).forEach((id, i) => setTimeout(() => { const p = sc.seatScreen(id); void ping((id.charCodeAt(id.length - 1) % 10) / 10, p ? (p.x / innerWidth) * 2 - 1 : 0) }, 350 + i * 260))
      applyAlerts(o)
      return true
    }
    if (!make(org)) return { unmount() { offSnd(); offTray(); tray.remove(); snd.remove(); hint.remove(); labels.remove(); tip.remove() } }
    const off = store.on('org', (o) => { if (o && scene) applyAlerts(o); if (!o || !scene || scene.busy || key(o) === built) return; built = key(o); scene.dispose(); canvas.remove(); make(o) }) // real data replaced the sample: rebuild the room
    return { unmount() { off(); offSnd(); offTray(); tray.remove(); snd.remove(); setPresenter(null); scene?.dispose(); canvas.remove(); hint.remove(); labels.remove(); tip.remove() } }
  },
})

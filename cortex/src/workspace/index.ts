import { patch } from '../ui/patch'
import { teamsSend } from '../ui/quicksend'
import gsap from 'gsap'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { openEntity, type EntityKind } from '../ui/drawer'
import { onHistory, record } from '../core/proposals'
import { pageHtml, setPane } from './page'
import { mountCadCard } from '../ui/cadcard'
import { wireOrbit, state as orbitState } from './orbit'
import type { ParticleEngine } from '../particles/engine'
import type { Presenter } from '../scene3d/office3d'
import type { ShapeName } from '../particles/shapes'

/**
 * The laptop moment: particles converge into a laptop, the lid swings open on its hinge (with a small overshoot),
 * the screen boots with a dot-matrix reveal and grows to fill the viewport. Close is the exact reverse. Every step
 * checks a token, so a new request (close, or another person) interrupts cleanly.
 */
let engine: ParticleEngine | null = null, root: HTMLElement, win: HTMLElement | null = null
let presenter: Presenter | null = null
export function setPresenter(p: Presenter | null) { presenter = p }
let tk = 0, state: 'closed' | 'opening' | 'open' | 'closing' = 'closed'
let memberId = '', resumeShape: ShapeName = 'brain', resumeRot = { x: 0.12, y: 0.75 }

export const isOpen = () => state !== 'closed'
/** The screen behind the laptop changed while it is open: closing must go back to the shape of that screen, not of the one it was opened on. */
export function resumeTo(s: ShapeName) { resumeShape = s }
export function initWorkspace(parent: HTMLElement, e: ParticleEngine | null) {
  engine = e; root = parent
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && state !== 'closed' && !document.querySelector('.drawer.open') && !document.querySelector('.swpop:not([hidden])')) { ev.stopPropagation(); void closeWorkspace() } }, true)
  onHistory(() => { if (win) paint() })
  addEventListener('cortex:open-workspace', ((ev: CustomEvent<string>) => void openWorkspace(ev.detail)) as EventListener)
  store.on('org', () => { if (state === 'open') paint() })
}
const level = () => engine?.anim ?? 'full'
const d = (s: number) => (level() === 'off' ? 0 : level() === 'reduced' ? Math.min(0.2, s) : s)
const wait = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000))

function build() {
  const o = store.get('org')!, m = o.members.find((x) => x.id === memberId)!
  win?.remove(); win = h('section', 'ws'); win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', 'Workspace: ' + m.name); win.innerHTML = '<div class="ws-in"></div>'; root.appendChild(win)
  win.addEventListener('click', (ev) => {
    const pn = (ev.target as HTMLElement).closest<HTMLElement>('[data-pane]')
    if (pn) { const id = pn.dataset.pane!; setPane(id); win?.querySelectorAll<HTMLElement>('[data-pane-body]').forEach((x) => { x.hidden = x.dataset.paneBody !== id }); win?.querySelectorAll<HTMLElement>('.seg [data-pane]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.pane === id))); return }
    const nb = (ev.target as HTMLElement).closest<HTMLElement>('[data-nudgemsg]')
    if (nb) return teamsSend([{ name: m.name, text: nb.dataset.nudgemsg ?? '', done: (status, detail) => { record({ kind: 'message', title: `Nudged ${m.name} about reviews`, detail, targetKind: 'member', targetId: memberId, subjectId: memberId, status }) } }])
    const t = (ev.target as HTMLElement).closest<HTMLElement>('[data-e],[data-jump],[data-tab],[data-p],[data-x],[data-sw],[data-nav]'); if (!t) return
    if (t.dataset.x !== undefined) void closeWorkspace()
    else if (t.dataset.sw !== undefined) { swOpen = !swOpen; swQ = ''; paint() }
    else if (t.dataset.nav) { const ids = order(); const i = ids.indexOf(memberId); const nx = ids[(i + +t.dataset.nav! + ids.length) % ids.length]; if (nx) void switchTo(nx) }
    else if (t.dataset.jump) { win?.querySelector(`#pg-${t.dataset.jump}`)?.scrollIntoView({ behavior: level() === 'off' ? 'auto' : 'smooth', block: 'start' }) }
    else if (t.dataset.tab) paint()
    else if (t.dataset.p) { swOpen = false; void switchTo(t.dataset.p) }
    else if (t.dataset.e) { const [k, ...r] = t.dataset.e.split(':'); openEntity(k as EntityKind, r.join(':')) }
  })
  win.addEventListener('mouseover', (ev) => { // trace a node's lines on the map
    const g = (ev.target as Element).closest?.('.map .mn'), svg = win?.querySelector('.map'); if (!svg) return
    svg.classList.remove('hl'); svg.querySelectorAll('.on').forEach((x) => x.classList.remove('on'))
    if (!g || g.classList.contains('me')) return
    const id = (g as HTMLElement).dataset.n!; svg.classList.add('hl'); g.classList.add('on')
    svg.querySelectorAll<SVGElement>('path').forEach((p) => { if (p.dataset.a === id || p.dataset.b === id) { p.classList.add('on'); [p.dataset.a, p.dataset.b].forEach((k) => svg.querySelector(`[data-n="${k}"]`)?.classList.add('on')) } })
  })
  win.addEventListener('mouseleave', () => { win?.querySelector('.map')?.classList.remove('hl') })
  win.addEventListener('keydown', (ev) => {
    const t = ev.target as HTMLElement
    if (t.matches('.swpop input')) {
      const items = [...win!.querySelectorAll<HTMLElement>('.swpop li button')], cur = items.findIndex((b) => b.classList.contains('on'))
      if (ev.key === 'Escape') { ev.stopPropagation(); swOpen = false; paint() }
      else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); items[cur]?.classList.remove('on'); const nx = items[(Math.max(0, cur) + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]; nx?.classList.add('on'); nx?.scrollIntoView({ block: 'nearest' }) }
      else if (ev.key === 'Enter') { const b = items[Math.max(0, cur)]; if (b?.dataset.p) { swOpen = false; void switchTo(b.dataset.p) } }
      return
    }
    if ((ev.key === 'Enter' || ev.key === ' ') && t.closest?.('.map .mn') && !t.matches('input,textarea')) { ev.preventDefault(); (t.closest('.map .mn') as unknown as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true })) }
    else if (!/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && (ev.key === '[' || ev.key === ']')) { const ids = order(); const i = ids.indexOf(memberId); const nx = ids[(i + (ev.key === ']' ? 1 : -1) + ids.length) % ids.length]; if (nx) void switchTo(nx) }
  })
  win.addEventListener('input', (ev) => { const t = ev.target as HTMLInputElement; if (t.matches('.swpop input')) { swQ = t.value; paintPop(); } })
  paint()
}
let swOpen = false, swQ = ''
/** People in a stable order for next/previous: same team as the current person first. */
function order(): string[] {
  const o = store.get('org'); if (!o) return []; const cur = o.members.find((x) => x.id === memberId)
  return [...o.members].sort((a, b) => (a.teamId === cur?.teamId ? 0 : 1) - (b.teamId === cur?.teamId ? 0 : 1) || a.name.localeCompare(b.name)).map((x) => x.id)
}
function paintPop() {
  const o = store.get('org'), ul = win?.querySelector('.swpop ul'); if (!o || !ul) return
  const q = swQ.trim().toLowerCase(), cur = o.members.find((x) => x.id === memberId)
  const list = order().map((id) => o.members.find((x) => x.id === id)!).filter((x) => !q || x.name.toLowerCase().includes(q) || (o.teams.find((t) => t.id === x.teamId)?.name ?? '').toLowerCase().includes(q))
  ul.innerHTML = list.map((x, i) => `<li><button data-p="${esc(x.id)}" class="${i === 0 ? 'on' : ''}"><span class="pr ${x.presence}"></span>${esc(x.name)}${x.id === memberId ? ' <small>current</small>' : `<small>${esc(o.teams.find((t) => t.id === x.teamId)?.name ?? '')}</small>`}</button></li>`).join('') || '<li class="empty" style="padding:8px">No match</li>'
  void cur
}
let lastSig = ''
let shownFor = ''
function paint() {
  const o = store.get('org'), m = o?.members.find((x) => x.id === memberId), inner = win?.querySelector('.ws-in'); if (!o || !m || !inner) return
  const sig = memberId + '|' + swOpen + '|' + swQ + '|' + pageHtml(o, m, store.get('activity')); if (sig === lastSig && inner.querySelector('.sv')) return; lastSig = sig // a live refresh with identical content must not replay the orbit animation
  const team = o.teams.find((t) => t.id === m.teamId)
  const scroll = inner.querySelector('.ws-main')?.scrollTop ?? 0
  if (shownFor !== memberId) { shownFor = memberId; inner.replaceChildren() }
  patch(inner, `<header class="mb"><span class="lights"><button data-x class="r" aria-label="Close workspace" title="Close (Esc)"></button><i class="y"></i><i class="g"></i></span><button class="nav2" data-nav="-1" aria-label="Previous person" title="Previous person ([)">‹</button><button class="who" data-sw aria-haspopup="listbox" aria-expanded="${swOpen}" title="Switch person"><b>${esc(m.name)}</b><span class="mb-sub">${esc(team?.name ?? '')} · everything on one page</span><kbd>switch ▾</kbd></button><button class="nav2" data-nav="1" aria-label="Next person" title="Next person (])">›</button><span class="mb-r">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></header>
  <div class="swpop" ${swOpen ? '' : 'hidden'} role="listbox" aria-label="Switch person"><input placeholder="Find a person or team…" aria-label="Find a person" value="${esc(swQ)}"><ul></ul></div>
  <div class="ws-body"><main class="ws-main">${pageHtml(o, m, store.get('activity'))}</main></div>`)
  const mn = inner.querySelector('.ws-main'); if (mn) mn.scrollTop = scroll
  wireOrbit(inner as HTMLElement, () => store.get('org'))
  const ch = inner.querySelector<HTMLElement>('.cadhost'); if (ch && !ch.firstChild) mountCadCard(ch, ch.dataset.cadname ?? m.name) // the person's Cadence day: tasks, hours, stand-up (read-only)
  if (swOpen) { paintPop(); const i = inner.querySelector<HTMLInputElement>('.swpop input'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length) }
}

/** Place the window exactly over the laptop's screen, then (separately) grow it to the viewport. */
function boxFor(r: { x: number; y: number; w: number; h: number }) { return { left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 6 } }
const FULL = () => ({ left: Math.round(innerWidth * 0.035), top: Math.round(innerHeight * 0.05), width: Math.round(innerWidth * 0.93), height: Math.round(innerHeight * 0.82), borderRadius: 16 })

async function lidOpen(token: number) {
  if (!engine) return
  engine.morphTo('laptopOpen', { duration: 0.95, stagger: 0, raw: true, ease: 'back.out(1.7)', swirl: false })
  await engine.turnTo(0.03, 0, 0.9); await wait(d(0.1)); if (token !== tk) return
}
async function boot(token: number) {
  if (!win) return
  const r = presenter ? presenter.screenRect() : engine?.screenRect()
  win.classList.remove('booted'); win.style.opacity = '1'; win.style.display = 'block'
  if (r) gsap.set(win, boxFor(r)); else gsap.set(win, FULL())
  win.classList.add('reveal') // dot-matrix reveal (CSS mask animates --r)
  await wait(d(0.55)); if (token !== tk) return
  win.classList.add('booted'); document.body.classList.add('ws-on')
  await new Promise<void>((res) => { gsap.to(win!, { ...FULL(), duration: d(0.75), ease: 'power3.inOut', onComplete: () => res() }) })
  win.classList.remove('reveal')
}

export async function openWorkspace(id: string) {
  const o = store.get('org'); if (!o || !o.members.some((m) => m.id === id)) return
  if (state === 'open' || state === 'opening') return void switchTo(id)
  const token = ++tk; state = 'opening'; memberId = id; orbitState.sel = null
  resumeShape = engine?.shape ?? 'brain'; if (engine) resumeRot = { x: engine.rot.x, y: engine.rot.y }
  store.set('selection', { kind: 'member', id }); document.body.classList.add('ws-pre')
  if (presenter) { build(); await presenter.openLid(id) }
  else if (engine) {
    if (engine.focus >= 0) engine.focusRegion(-1)
    void engine.scaleTo(1.45, 1.1)
    await Promise.all([engine.morphTo('laptopClosed', { duration: 1.2 }), engine.turnTo(0.55, 0.35, 1.1)])
    if (token !== tk) return
    build(); await lidOpen(token)
  } else build()
  if (token !== tk) return
  await boot(token); if (token !== tk) return
  state = 'open'; win?.querySelector<HTMLElement>('.ws-main')?.focus()
}

export async function closeWorkspace() {
  if (state === 'closed' || state === 'closing') return
  const token = ++tk; state = 'closing'
  document.querySelector<HTMLElement>('.drawer.open [data-close]')?.click()
  if (win) {
    win.classList.add('reveal'); win.classList.remove('booted'); document.body.classList.remove('ws-on')
    const r = presenter ? presenter.screenRect() : engine?.screenRect()
    await new Promise<void>((res) => { gsap.to(win!, { ...(r ? boxFor(r) : FULL()), duration: d(0.55), ease: 'power3.inOut', onComplete: () => res() }) })
    win.style.opacity = '0'
  }
  if (token !== tk) return
  win?.remove(); win = null
  if (presenter) { await presenter.closeLid() }
  else if (engine) {
    await engine.morphTo('laptopClosed', { duration: 0.6, stagger: 0, raw: true, ease: 'power2.inOut', swirl: false }); if (token !== tk) return
    void engine.turnTo(resumeRot.x, resumeRot.y, 1.2); void engine.scaleTo(1, 1.2)
    await engine.morphTo(resumeShape, { duration: 1.5 }); engine.resumeSpin()
  }
  document.body.classList.remove('ws-pre'); state = 'closed'
}

/** Person switch: the screen folds away, the laptop dissolves to dots and re-forms for the next person. */
export async function switchTo(id: string) {
  if (id === memberId || state === 'closing') return
  const token = ++tk; state = 'opening'
  if (win) {
    win.classList.add('reveal'); win.classList.remove('booted'); document.body.classList.remove('ws-on')
    const r = presenter ? presenter.screenRect() : engine?.screenRect(); await new Promise<void>((res) => { gsap.to(win!, { ...(r ? boxFor(r) : FULL()), duration: d(0.45), ease: 'power3.inOut', onComplete: () => res() }) })
    win.remove(); win = null
  }
  memberId = id; orbitState.sel = null; store.set('selection', { kind: 'member', id })
  if (presenter) { await presenter.switchLid(id); if (token !== tk) return; build() }
  else if (engine) {
    await engine.morphTo('laptopClosed', { duration: 0.45, stagger: 0, raw: true, ease: 'power2.in', swirl: false }); if (token !== tk) return
    await engine.morphTo('orb', { duration: 0.7 }); if (token !== tk) return
    await engine.morphTo('laptopClosed', { duration: 0.8 }); if (token !== tk) return
    build(); await lidOpen(token)
  } else build()
  if (token !== tk) return
  await boot(token); if (token !== tk) return
  state = 'open'
}

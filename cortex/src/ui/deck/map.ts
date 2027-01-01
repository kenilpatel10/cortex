import { startOrb } from '../../phone-orb'
import { esc } from '../dom'
import { li } from '../lucide'
import { patch } from '../patch'
import { bounds, layout, type At, type Group, type Pt } from './graph'
import type { Sess } from './line'

/** The Map: every project and its terminals on one canvas. What matters now is a large card you can read; what is long finished is one quiet row. It only draws; what a click does is decided by the Terminals screen. */
export type Mark = 'need' | 'work' | 'fresh' | 'limit' | 'done' | 'idle' | 'sleep' | 'shell'
export interface MapData { list: Sess[]; sel: string; mark(s: Sess): Mark; word(s: Sess): string; ago(s: Sess): string; note(s: Sess): string; short(n: string): string; on(id: string): boolean; git(path: string): string; text(s: Sess): string; /** the one that ends with the next click */ sure: string; /** your choices */ fold: number; brain: boolean; scroll: 'move' | 'zoom' }
export interface DeckMap { draw(): void; fit(): void; zoom(k: number): void; go(id: string): void; rest(on: boolean): void; stop(): void }
const keep = (k: string, v?: string) => { try { if (v === undefined) return localStorage.getItem(k) ?? ''; localStorage.setItem(k, v) } catch { /* private mode */ } return '' }
const BIG = new Set<Mark>(['need', 'work', 'fresh', 'limit']), ORDER: Mark[] = ['need', 'work', 'fresh', 'limit', 'done', 'idle', 'shell', 'sleep']

/** The state as one small ring: it turns while working, draws itself and its check when finished, and sends out a ripple when it waits for you. */
export const ring = (m: Mark) => `<svg class="rg ${m}" viewBox="0 0 28 28" aria-hidden="true"><circle class="t" cx="14" cy="14" r="11"/><circle class="a" cx="14" cy="14" r="11" pathLength="100"/>${m === 'fresh' ? '<path class="k" pathLength="100" d="M9.2 14.4l3.3 3.2 6.3-6.6"/>' : m === 'need' || m === 'limit' ? '<path class="k" pathLength="100" d="M14 8.6v6.6M14 19v.1"/>' : '<circle class="c" cx="14" cy="14" r="3.4"/>'}</svg>`

export function openMap(host: HTMLElement, give: () => MapData): DeckMap {
  host.innerHTML = `<div class="mpw"><svg class="mpe" width="1" height="1" aria-hidden="true"></svg><button class="mph" data-mp="fit" title="Show everything"><canvas></canvas><span></span></button><div class="mpns"></div></div><div class="mpc"></div>`
  const $ = <T extends Element>(q: string) => host.querySelector<T>(q)!, world = $<HTMLElement>('.mpw'), wires = $<SVGSVGElement>('.mpe'), nodes = $<HTMLElement>('.mpns'), ctl = $<HTMLElement>('.mpc'), hub = $<HTMLElement>('.mph span'), still = matchMedia('(prefers-reduced-motion:reduce)')
  const orb = startOrb($<HTMLCanvasElement>('.mph canvas'), { n: 1100, dust: false, spin: 1.8, intro: true, dot: 0.8, fps: 40 })
  let moved: Record<string, Pt> = {}, auto = true, raf = 0, groups: Group[] = [], one = false, cam = { x: 0, y: 0, z: 0.5 }, to = { ...cam }, first = true, bare = false, quiet = false; const wide = new Set<string>()
  try { const j = JSON.parse(keep('dk.spots') || '{}') as Record<string, Pt>; for (const [k, p] of Object.entries(j ?? {})) if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) moved[k] = { x: p.x, y: p.y } } catch { /* the usual places */ }
  const now = new Map<string, Pt>(); let goal = new Map<string, At>()

  // ---------- movement: everything glides to its place, then nothing runs ----------
  const paint = () => {
    world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`; host.style.setProperty('--gx', cam.x + 'px'); host.style.setProperty('--gy', cam.y + 'px'); host.style.setProperty('--gs', 56 * cam.z * (cam.z < 0.5 ? 2 : 1) + 'px'); host.classList.toggle('far', cam.z < 0.72)
    nodes.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => { const p = now.get(e.dataset.k!), g = goal.get(e.dataset.k!); if (p && g) e.style.cssText = `transform:translate(${p.x - g.w / 2}px,${p.y - g.h / 2}px);width:${g.w}px;height:${g.h}px` })
    wires.querySelectorAll<SVGPathElement>('[data-e]').forEach((e) => { const f = e.dataset.f!, a = f === 'hub' ? { x: 0, y: 0 } : now.get(f), b = now.get(e.dataset.e!), gb = goal.get(e.dataset.e!), ga = goal.get(f); if (!a || !b || !ga || !gb) return; const s = b.x < a.x ? -1 : 1, x1 = a.x + s * (f === 'hub' ? 78 : ga.w / 2), x2 = b.x - (s * gb.w) / 2, m = (x1 + x2) / 2; e.setAttribute('d', `M${x1} ${a.y}C${m} ${a.y} ${m} ${b.y} ${x2} ${b.y}`) })
    const pc = ctl.querySelector('b'); if (pc) pc.textContent = Math.round(cam.z * 100) + '%'
  }
  const step = () => {
    raf = 0; let on = false; const f = still.matches ? 1 : 0.2
    for (const [k, g] of goal) { const p = now.get(k); if (!p) continue; const dx = g.x - p.x, dy = g.y - p.y; if (Math.abs(dx) + Math.abs(dy) < 0.6) { p.x = g.x; p.y = g.y } else { p.x += dx * f; p.y += dy * f; on = true } }
    const dz = to.z - cam.z, dx = to.x - cam.x, dy = to.y - cam.y; if (Math.abs(dz) < 0.001 && Math.abs(dx) + Math.abs(dy) < 0.6) cam = { ...to }; else { cam = { x: cam.x + dx * f, y: cam.y + dy * f, z: cam.z + dz * f }; on = true }
    paint(); if (on) raf = requestAnimationFrame(step)
  }
  const run = () => { if (!raf) raf = requestAnimationFrame(step) }, jump = () => { cam = { ...to }; paint() }
  const look = (keys?: string[], most = 1.15) => { const w = host.clientWidth, ht = host.clientHeight; if (!w || !ht || !goal.size) return; const b = bounds(goal, keys), z = Math.max(0.2, Math.min(most, (w - 48) / (b.r - b.l), (ht - 48) / (b.b - b.t))); to = { z, x: w / 2 - ((b.l + b.r) / 2) * z, y: ht / 2 - ((b.t + b.b) / 2) * z } }
  const zoom = (k: number, x = host.clientWidth / 2, y = host.clientHeight / 2, glide = true) => { const z = Math.max(0.2, Math.min(2, to.z * k)), r = z / to.z; to = { z, x: x - (x - to.x) * r, y: y - (y - to.y) * r }; auto = false; if (glide) run(); else jump() }

  const draw = () => {
    one = host.clientWidth > 0 && host.clientWidth < host.clientHeight * 1.15; const d = give(), most = d.fold || 1e3, fold = one ? Math.min(4, most) : most; bare = !d.brain; host.classList.toggle('nobrain', bare); const by = new Map<string, Sess[]>(); for (const s of d.list) by.set(s.group, [...(by.get(s.group) ?? []), s])
    const root = (l: Sess[]) => { const n = new Map<string, number>(); for (const s of l) if (s.cwd && s.cwd !== '/') n.set(s.cwd, (n.get(s.cwd) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }
    const gs = [...by].map(([n, l]) => { const k = 'g:' + n; l.sort((a, b) => ORDER.indexOf(d.mark(a)) - ORDER.indexOf(d.mark(b)) || b.since - a.since || (a.id < b.id ? -1 : 1)); const hot = l.filter((s) => BIG.has(d.mark(s))), cold = l.filter((s) => !BIG.has(d.mark(s))), all = wide.has(k) || cold.length <= fold, shown = [...hot, ...(all ? cold : cold.filter((s, i) => i < fold - 1 || s.id === d.sel))]; return { k, n, l, shown, more: cold.length > fold ? (all ? -1 : l.length - shown.length) : 0, path: root(l) } })
    groups = gs.map((g) => ({ k: g.k, l: [...g.shown.map((s) => ({ k: s.id, big: BIG.has(d.mark(s)) })), ...(g.more ? [{ k: 'm:' + g.n, big: false }] : [])] }))
    goal = layout(groups, one ? {} : moved, one); for (const k of [...now.keys()]) if (!goal.has(k)) now.delete(k)
    for (const g of groups) for (const k of [g.k, ...g.l.map((i) => i.k)]) if (!now.has(k)) now.set(k, { ...(first ? { x: 0, y: 0 } : now.get(g.k) ?? { x: 0, y: 0 }) })
    const n = (k: Mark) => d.list.filter((s) => d.mark(s) === k).length, need = n('need'), work = n('work'), fresh = n('fresh')
    patch(hub, `<b>${d.list.length}</b><small>session${d.list.length === 1 ? '' : 's'}</small>`); orb.busy(need || work ? 1 + work : 0); spin()
    patch(wires, gs.map((g) => { const m = ORDER.find((k) => BIG.has(k) && g.l.some((s) => d.mark(s) === k)) ?? ''; return `<path data-f="hub" data-e="${esc(g.k)}" class="trunk ${m}"/>${g.l.some((s) => d.mark(s) === 'work') ? `<path data-f="hub" data-e="${esc(g.k)}" class="flow"/>` : ''}` + [...g.shown.map((s) => [s.id, d.mark(s)]), ...(g.more ? [['m:' + g.n, 'done']] : [])].map(([id, c]) => `<path data-f="${esc(g.k)}" data-e="${esc(id!)}" class="${c}"/>${c === 'work' ? `<path data-f="${esc(g.k)}" data-e="${esc(id!)}" class="flow"/>` : ''}`).join('') }).join(''))
    const bye = (s: Sess) => (d.sure === s.id ? '<button class="bye sure" data-a="kill">End it?</button>' : `<button class="bye" data-a="kill" title="End this terminal" aria-label="End ${esc(s.name)}">${li('x', 13)}</button>`)
    const card = (s: Sess) => { const m = d.mark(s), at = `data-k="${esc(s.id)}" data-s="${esc(s.id)}" role="button" tabindex="0" title="${esc(s.name)}${d.sel === s.id ? '\nDouble-click to close it here' : ''}"`, c = `${m}${(goal.get(s.id)?.x ?? 0) < (goal.get('g:' + s.group)?.x ?? 0) ? ' lf' : ''}${d.sel === s.id ? ' sel' : ''}${d.on(s.id) ? ' on' : ''}`
      return BIG.has(m) ? `<div class="mps ${c}" ${at}><span>${ring(m)}<div><header><em>${esc(d.word(s))}</em><small>${esc(d.ago(s))}</small>${bye(s)}</header><b>${esc(s.name)}</b><p>${esc([d.note(s), m === 'need' && s.wait?.tool ? `Asks to use ${s.wait.tool}` : d.text(s)].filter(Boolean).join(' · '))}</p></div></span></div>` : `<div class="mpr ${c}" ${at}><span><i></i><b>${esc(s.name)}</b><small>${esc(m === 'shell' ? 'shell' : m === 'sleep' ? 'asleep' : d.ago(s))}</small>${bye(s)}</span></div>` }
    patch(nodes, gs.map((g) => `<div class="mpg" data-k="${esc(g.k)}"><span><button data-mp="near" title="Zoom to ${esc(g.n)}">${li('folder', 17)}<span><b>${esc(d.short(g.n))}</b><small>${esc(d.git(g.path) || `${g.l.length} session${g.l.length === 1 ? '' : 's'}`)}</small></span></button><footer><button data-a="project" data-n="${esc(g.n)}" title="Open these side by side">${li('grid', 14)}</button><button data-a="shell" data-p="${esc(g.path)}" title="New shell in this project">${li('term', 14)}</button><button data-a="new" data-p="${esc(g.path)}" title="New agent in this project">${li('plus', 14)}</button></footer></span></div>`).join('')
      + gs.map((g) => g.shown.map(card).join('') + (g.more ? `<button class="mpm${(goal.get('m:' + g.n)?.x ?? 0) < (goal.get(g.k)?.x ?? 0) ? ' lf' : ''}" data-k="${esc('m:' + g.n)}" data-mp="more"><span>${g.more > 0 ? `${g.more} earlier` : 'Show fewer'}</span></button>` : '')).join(''))
    patch(ctl, `<button data-mp="out" title="Zoom out" aria-label="Zoom out">−</button><b></b><button data-mp="in" title="Zoom in" aria-label="Zoom in">+</button><button data-mp="fit" title="Show everything">${li('full', 13)}Fit</button>${Object.keys(moved).length && !one ? `<button data-mp="tidy" title="Put every project back in its usual place">${li('graph', 13)}Tidy up</button>` : ''}`); host.dataset.fresh = String(fresh)
    if (auto) { look(); if (first && host.clientWidth) cam = { ...to, z: to.z * 0.8, x: to.x + (host.clientWidth / 2 - to.x) * 0.2, y: to.y + (host.clientHeight / 2 - to.y) * 0.2 } } if (host.clientWidth) first = false; paint(); run()
  }
  /** The brain always turns while the Map is on screen, faster while something works. */
  const spin = () => orb.on(!quiet && !bare); addEventListener('visibilitychange', spin)

  // ---------- hands ----------
  let slid = false
  const down = (e: PointerEvent) => {
    const t = e.target as HTMLElement; if (e.button || t.closest('.mpc')) return; slid = false; const g0 = one ? '' : t.closest<HTMLElement>('.mpg')?.dataset.k ?? '', x0 = e.clientX, y0 = e.clientY; let x = x0, y = y0, on = false
    const mv = (q: PointerEvent) => {
      if (!on) { if (Math.hypot(q.clientX - x0, q.clientY - y0) < 5) return; on = slid = true; host.setPointerCapture(e.pointerId); host.classList.add('grab') } const dx = q.clientX - x, dy = q.clientY - y; x = q.clientX; y = q.clientY
      if (!g0) { to = { ...to, x: to.x + dx, y: to.y + dy }; auto = false; jump(); return }
      for (const i of [g0, ...(groups.find((g) => g.k === g0)?.l.map((q2) => q2.k) ?? [])]) { const g = goal.get(i); if (!g) continue; g.x += dx / cam.z; g.y += dy / cam.z; now.set(i, { x: g.x, y: g.y }) } paint()
    }
    const up = () => {
      host.removeEventListener('pointermove', mv); host.removeEventListener('pointerup', up); host.removeEventListener('pointercancel', up); host.classList.remove('grab'); if (!on || !g0) return
      // the others stay where they are from now on, so moving one project never moves another
      for (const g of groups) { const p = goal.get(g.k); if (p) moved[g.k] = { x: Math.round(p.x), y: Math.round(p.y) } } auto = false; keep('dk.spots', JSON.stringify(moved)); draw()
    }
    host.addEventListener('pointermove', mv); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up)
  }
  const click = (e: MouseEvent) => {
    if (slid) { slid = false; e.stopPropagation(); e.preventDefault(); return } const b = (e.target as HTMLElement).closest<HTMLElement>('[data-mp]'); if (!b) return; e.stopPropagation(); const w = b.dataset.mp, k = b.closest<HTMLElement>('[data-k]')?.dataset.k ?? ''
    if (w === 'in' || w === 'out') zoom(w === 'in' ? 1.25 : 0.8); else if (w === 'fit') fit(); else if (w === 'tidy') { moved = {}; keep('dk.spots', '{}'); auto = true; draw() } else if (w === 'more') { const g = 'g:' + k.slice(2); if (!wide.delete(g)) wide.add(g); auto = true; draw() } else if (w === 'near') { const g = groups.find((x) => x.k === k); auto = false; look([k, ...(g?.l.map((i) => i.k) ?? [])], 1.35); run() }
  }
  const wheel = (e: WheelEvent) => { if ((e.target as HTMLElement).closest('.mpc')) return; e.preventDefault(); const o = host.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || give().scroll === 'zoom') zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), e.clientX - o.left, e.clientY - o.top, false); else { to = { ...to, x: to.x - e.deltaX, y: to.y - e.deltaY }; auto = false; jump() } }
  const fit = () => { auto = true; look(); run() }
  host.addEventListener('pointerdown', down); host.addEventListener('click', click, true); host.addEventListener('wheel', wheel, { passive: false })
  const ro = new ResizeObserver(() => { if (!host.clientWidth) return; if (one !== host.clientWidth < host.clientHeight * 1.15) { auto = true; draw() } else if (auto) { look(); run() } }); ro.observe(host)
  return { draw, fit, zoom: (k) => zoom(k), rest(on) { quiet = on; if (on) orb.on(false); else spin() }, go(id) { if (!goal.has(id)) return; const b = bounds(goal, [id]), z = Math.max(0.8, Math.min(1.1, to.z)); auto = false; to = { z, x: host.clientWidth / 2 - ((b.l + b.r) / 2) * z, y: host.clientHeight / 2 - ((b.t + b.b) / 2) * z }; run() }, stop() { cancelAnimationFrame(raf); removeEventListener('visibilitychange', spin); orb.on(false); ro.disconnect(); host.innerHTML = '' } }
}

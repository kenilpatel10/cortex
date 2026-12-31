import { pload } from '../ui/pload'
import { patch } from '../ui/patch'
import { ymd } from '../core/dayapi'
import { store } from '../core/store'
import { esc, h } from '../ui/dom'
import { openEntity } from '../ui/drawer'
import { owedPRs } from '../core/intel'
import { presenceText } from '../core/metrics'
import { register } from './registry'
import { hue } from '../ui/avatar'
import { mountRoster } from './roster'
import { mountCast } from './cast'
import type { ViewCtx, ViewInstance } from './registry'
import type { Member, OrgSnapshot, PullRequest } from '../core/models'

/**
 * People graph: a free-floating network. Big round nodes are people, small nodes are their real PRs and work items.
 *   person ── PR            the person wrote it (blue; red = blocked; green = approved)
 *   PR ──▶ person           that person is a reviewer and has not reviewed yet (amber arrow). "All links" also shows reviewers who already voted (grey).
 *   PR ── work item         the PR is linked to a TFS item (green)
 * Drag any node, scroll to zoom, drag the background to pan. Hover = summary, click = full detail drawer.
 */
type Kind = 'm' | 'p' | 'i'
interface N { id: string; kind: Kind; ref: string; r: number; x: number; y: number; vx: number; vy: number; fx?: number; fy?: number; color: string; label: string; team?: string }
interface L { a: N; b: N; t: 'wrote' | 'wait' | 'vote' | 'wi'; blocked?: boolean }
const TONE = { bad: '#ff5d6c', warn: '#ffb454', ok: '#3ddc97', quiet: '#7b8fa5', pr: '#6aa9ff' }
const ICON = {
  pr: '<circle cx="-3" cy="-3" r="1.6"/><circle cx="-3" cy="3" r="1.6"/><circle cx="3" cy="3" r="1.6"/><path d="M-3-1.4v2.8M3 1.4V-1a2 2 0 0 0-2-2H0"/>',
  wi: '<rect x="-4" y="-4" width="8" height="8" rx="1.5"/><path d="M-2 0l1.5 1.6L2.2-1.4"/>',
}

function build(o: OrgSnapshot, mode: 'pending' | 'all', team: string) {
  const byName = new Map(o.members.map((m) => [m.name, m])), nodes = new Map<string, N>(), links: L[] = []
  const hot = (m: Member) => o.prs.some((p) => p.authorId === m.id && p.status === 'blocked') ? TONE.bad : owedPRs(o, m).length >= 3 ? TONE.warn : m.presence === 'away' || m.presence === 'leave' ? TONE.quiet : TONE.ok
  const seed = (i: number, n: number, R: number) => ({ x: Math.cos((i / n) * 6.283) * R, y: Math.sin((i / n) * 6.283) * R })
  const members = o.members.filter((m) => !team || m.teamId === team)
  members.forEach((m, i) => nodes.set('m' + m.id, { id: 'm' + m.id, kind: 'm', ref: m.id, r: 30, ...seed(i, members.length, 380), vx: 0, vy: 0, color: hot(m), label: m.name.split(' ')[0]!, team: m.teamId }))
  const prs = o.prs.filter((p) => nodes.has('m' + p.authorId) && (mode === 'all' || p.status !== 'healthy'))
  prs.forEach((p, i) => {
    const au = nodes.get('m' + p.authorId)!, a = (i * 2.4) % 6.283
    nodes.set('p' + p.id, { id: 'p' + p.id, kind: 'p', ref: p.id, r: 13, x: au.x + Math.cos(a) * 70, y: au.y + Math.sin(a) * 70, vx: 0, vy: 0, color: p.status === 'blocked' ? TONE.bad : p.status === 'healthy' ? TONE.ok : TONE.pr, label: '#' + p.id })
    links.push({ a: au, b: nodes.get('p' + p.id)!, t: 'wrote', blocked: p.status === 'blocked' })
    ;(p.votes ?? []).filter((v) => !v.name.includes('[')).forEach((v) => {
      const r = byName.get(v.name), rn = r && nodes.get('m' + r.id); if (!rn || r!.id === p.authorId) return
      if (v.vote === 0 && p.status !== 'healthy') links.push({ a: nodes.get('p' + p.id)!, b: rn, t: 'wait', blocked: p.status === 'blocked' })
      else if (mode === 'all') links.push({ a: nodes.get('p' + p.id)!, b: rn, t: 'vote' })
    })
  })
  const items = new Map(o.items.map((i) => [i.id, i]))
  prs.forEach((p) => {
    const wi = p.workItemId && items.get(p.workItemId); if (!wi) return
    const k = 'i' + wi.id; let n = nodes.get(k); const pn = nodes.get('p' + p.id)!
    if (!n) { n = { id: k, kind: 'i', ref: wi.id, r: 12, x: pn.x + 40, y: pn.y - 40, vx: 0, vy: 0, color: TONE.ok, label: String(wi.id) }; nodes.set(k, n) }
    links.push({ a: pn, b: n, t: 'wi' })
  })
  return { nodes: [...nodes.values()], links }
}

function mountGraph(root: HTMLElement): ViewInstance {
  {
    const el = h('div', 'pmap'); root.appendChild(el)
    const tip = h('div', 'ptip glass'); tip.hidden = true; root.appendChild(tip)
    let arrows = false, mode: 'pending' | 'all' = 'pending', team = '', raf = 0, alpha = 1, g: { nodes: N[]; links: L[] } = { nodes: [], links: [] }
    let view = { x: 0, y: 0, k: 1 }, drag: N | null = null, pan: { x: number; y: number } | null = null, moved = false, svg!: SVGSVGElement, world!: SVGGElement
    const gEls = new Map<string, SVGGElement>(), lEls: SVGPathElement[] = []

    const frame = () => {
      raf = 0
      const ns = g.nodes, n = ns.length
      if (alpha > 0.015 || drag) {
        // repulsion + collision
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const a = ns[i]!, b = ns[j]!; let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy || 0.01; const d = Math.sqrt(d2)
          const rep = (a.kind === 'm' && b.kind === 'm' ? 80000 : a.kind === 'm' || b.kind === 'm' ? 9000 : 2200) / d2, min = a.r + b.r + 14
          let f = rep * alpha; if (d < min) f += (min - d) * 0.5
          dx = (dx / d) * f; dy = (dy / d) * f; a.vx -= dx; a.vy -= dy; b.vx += dx; b.vy += dy
        }
        for (const l of g.links) {
          const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1, rest = l.t === 'wrote' ? 88 : l.t === 'wi' ? 54 : 230, k = l.t === 'wait' ? 0.0025 : l.t === 'vote' ? 0.001 : 0.07
          const f = (d - rest) * k * alpha, fx = (dx / d) * f, fy = (dy / d) * f; l.a.vx += fx; l.a.vy += fy; l.b.vx -= fx; l.b.vy -= fy
        }
        for (const a of ns) {
          a.vx -= a.x * 0.0009 * alpha * (a.kind === 'm' ? 2 : 1); a.vy -= a.y * 0.0009 * alpha * (a.kind === 'm' ? 2 : 1)
          if (a.fx !== undefined) { a.x = a.fx; a.y = a.fy!; a.vx = a.vy = 0 } else { a.vx *= 0.62; a.vy *= 0.62; a.x += a.vx; a.y += a.vy }
        }
        alpha *= drag ? 0.999 : 0.988
      }
      paint()
      if (alpha > 0.015 || drag) raf = requestAnimationFrame(frame)
    }
    const kick = (a = 1) => { alpha = Math.max(alpha, a); if (!raf) raf = requestAnimationFrame(frame) }
    const paint = () => {
      for (const n of g.nodes) gEls.get(n.id)?.setAttribute('transform', `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`)
      g.links.forEach((l, i) => {
        const p = lEls[i]; if (!p) return
        const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, x1 = l.a.x + ux * l.a.r, y1 = l.a.y + uy * l.a.r, x2 = l.b.x - ux * (l.b.r + (l.t === 'wait' ? 4 : 0)), y2 = l.b.y - uy * (l.b.r + (l.t === 'wait' ? 4 : 0))
        p.setAttribute('d', l.t === 'wait' || l.t === 'vote' ? `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${((x1 + x2) / 2 - uy * 22).toFixed(1)} ${((y1 + y2) / 2 + ux * 22).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}` : `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`)
      })
      world.setAttribute('transform', `translate(${view.x.toFixed(1)} ${view.y.toFixed(1)}) scale(${view.k.toFixed(3)})`)
    }

    let lastShape = ''
    const draw = () => {
      const o = store.get('org'); if (!o) { patch(el, pload('Getting your team’s data ready…', 'lg', { fill: true })); return }
      const prev = new Map(g.nodes.map((n) => [n.id, n])); g = build(o, mode, team)
      for (const n of g.nodes) { const q = prev.get(n.id); if (q) { n.x = q.x; n.y = q.y } } // keep positions across live refreshes
      const w = el.clientWidth || 1200, hh = el.clientHeight || 700
      if (!svg) view = { x: w / 2, y: hh / 2 - 10, k: 0.8 }
      const mem = new Map(o.members.map((m) => [m.id, m]))
      patch(el, `<div class="pbar"><b>People graph</b><div class="chips"><button data-mode="pending" aria-pressed="${mode === 'pending'}">Open &amp; waiting</button><button data-mode="all" aria-pressed="${mode === 'all'}">Everything (incl. approved)</button></div><div class="chips">${['', ...o.teams.map((t) => t.id)].map((id) => `<button data-team="${id}" aria-pressed="${team === id}">${id ? esc(o.teams.find((t) => t.id === id)!.name) : 'All teams'}</button>`).join('')}</div><div class="chips"><button data-fit>Fit</button><button data-arrows aria-pressed="${arrows}">All review arrows</button></div></div>
      <svg class="pmsvg" role="group" aria-label="People, PRs and work items and how they connect"><defs>${g.nodes.filter((n) => n.kind === 'm').map((n) => { const m = mem.get(n.ref)!, a = hue(m.name); return `<linearGradient id="ag${n.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${a} 52% 46%)"/><stop offset="1" stop-color="hsl(${(a + 48) % 360} 58% 30%)"/></linearGradient>` }).join('')}<marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto"><path d="M0 0L10 5L0 10z" fill="#ffb454"/></marker></defs><g class="world"><g class="pls"></g><g class="pns"></g></g></svg><div class="pzoom"><button data-z="1.3" aria-label="Zoom in" title="Zoom in">+</button><button data-z="0.77" aria-label="Zoom out" title="Zoom out">−</button><button data-fit aria-label="Fit everything" title="Fit everything">⤢</button></div>
      <div class="pkey"><span class="ky"><i class="big"></i>Person (ring: red blocked PR · amber owes reviews · green on track)</span><span class="ky"><svg width="16" height="16" viewBox="-8 -8 16 16" class="bi" style="stroke:${TONE.pr}">${ICON.pr}</svg>PR they wrote (red blocked, green approved)</span><span class="ky"><svg width="16" height="16" viewBox="-8 -8 16 16" class="bi" style="stroke:${TONE.ok}">${ICON.wi}</svg>Linked work item</span><span class="ky"><svg width="34" height="10"><path d="M1 5H27" stroke="#ffb454" stroke-width="2"/><path d="M26 1L33 5L26 9z" fill="#ffb454"/></svg>PR is waiting for that person's review</span><span class="rule">Drag nodes · scroll to zoom · hover for a summary · click for the full detail</span></div>`)
      svg = el.querySelector('.pmsvg') as SVGSVGElement; world = svg.querySelector('.world') as SVGGElement; svg.classList.toggle('allw', arrows)
      gEls.clear(); lEls.length = 0
      const pls = svg.querySelector('.pls')!, pns = svg.querySelector('.pns')!
      patch(pls, g.links.map((l) => `<path class="pl ${l.t}${l.blocked ? ' blk' : ''}"/>`).join(''))
      pls.querySelectorAll('path').forEach((p) => lEls.push(p as SVGPathElement))
      patch(pns, g.nodes.map((n) => {
        if (n.kind === 'm') { const m = mem.get(n.ref)!, ini = m.name.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase(); return `<g class="gn m" data-id="${n.id}" tabindex="0" role="button" aria-label="${esc(m.name)}" style="--c:${n.color}"><circle class="halo" r="${n.r + 9}"/><circle class="core" r="${n.r}" style="fill:url(#ag${n.id})"/><text class="in" y="5">${esc(ini)}</text><text class="lb" y="${n.r + 16}">${esc(n.label)}</text></g>` }
        const ic = n.kind === 'p' ? ICON.pr : ICON.wi
        return `<g class="gn ${n.kind}" data-id="${n.id}" tabindex="0" role="button" aria-label="${esc(n.label)}" style="--c:${n.color}"><circle class="core" r="${n.r}"/><g class="bi" style="stroke:${n.color}">${ic}</g><text class="lb" y="${n.r + 12}">${esc(n.label)}</text></g>`
      }).join(''))
      g.nodes.forEach((n) => gEls.set(n.id, pns.querySelector(`[data-id="${n.id}"]`) as SVGGElement))
      const shape = g.nodes.map((n) => n.id).join() + '|' + g.links.map((l) => l.a.id + l.b.id).join(); paint(); if (shape !== lastShape) kick(prev.size ? 0.25 : 1); lastShape = shape
    }

    const fit = () => { const sr = svg.getBoundingClientRect(), w = sr.width || 1200, hh = sr.height || 560; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; g.nodes.forEach((n) => { x0 = Math.min(x0, n.x - 40); x1 = Math.max(x1, n.x + 40); y0 = Math.min(y0, n.y - 40); y1 = Math.max(y1, n.y + 50) }); if (x1 < x0) return; const k = Math.min(1.4, 0.88 * Math.min(w / (x1 - x0), (hh - 30) / (y1 - y0))); view = { k, x: w / 2 - ((x0 + x1) / 2) * k, y: hh / 2 - ((y0 + y1) / 2) * k }; paint() }
    const toWorld = (e: PointerEvent) => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k } }
    const nodeOf = (t: EventTarget | null) => { const gn = (t as Element | null)?.closest?.('.gn') as SVGGElement | null; return gn ? g.nodes.find((n) => n.id === gn.dataset.id) : undefined }

    const tipFor = (n: N) => {
      const o = store.get('org'); if (!o) return ''
      if (n.kind === 'm') {
        const m = o.members.find((x) => x.id === n.ref)!, mine = o.prs.filter((q) => q.authorId === m.id), blocked = mine.filter((q) => q.status === 'blocked').length, owes = owedPRs(o, m).length, wi = o.items.filter((i) => i.assigneeId === m.id).length
        const waiting = new Set<string>(); mine.forEach((q) => { if (q.status !== 'healthy') (q.votes ?? []).forEach((v) => { if (v.vote === 0 && !v.name.includes('[')) waiting.add(v.name.split(' ')[0]!) }) })
        return `<b>${esc(m.name)}</b><span class="ts">${esc(o.teams.find((t) => t.id === m.teamId)?.name ?? '')} · ${esc(presenceText(o, m.presence))}${(() => { const l = (o.leaves ?? []).find((x) => x.memberId === m.id && x.to >= ymd(new Date())); return l ? ' · ' + esc(l.type.toLowerCase()) + ' until ' + esc(new Date(l.to + 'T12:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' })) : '' })()}</span><div class="tr"><span class="a">${mine.length} PRs${blocked ? ` (${blocked} blocked)` : ''}</span><span class="b">${owes} reviews owed</span><span class="c">${wi} work items</span></div>${waiting.size ? `<span class="ts">Waiting on ${esc([...waiting].slice(0, 4).join(', '))}${waiting.size > 4 ? ' +' + (waiting.size - 4) : ''}</span>` : ''}<em>Click for full detail</em>`
      }
      if (n.kind === 'p') {
        const p = o.prs.find((q) => q.id === n.ref) as PullRequest, au = o.members.find((m) => m.id === p.authorId)?.name ?? '', pend = (p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('[')).map((v) => v.name.split(' ')[0])
        return `<b>#${esc(p.id)} ${esc(p.title.slice(0, 80))}</b><span class="ts">${esc(au)} · ${p.ageDays}d · ${esc(p.status)}${p.conflicts ? ' · conflicts' : ''}</span>${pend.length ? `<span class="ts">Not reviewed yet: ${esc(pend.slice(0, 5).join(', '))}</span>` : ''}<em>Click for full detail</em>`
      }
      const i = o.items.find((x) => x.id === n.ref); return i ? `<b>${esc(String(i.id))} ${esc(i.title.slice(0, 80))}</b><span class="ts">${esc(i.state || 'state unknown')}${i.blocked ? ' · blocked' : ''}</span><em>Click for full detail</em>` : ''
    }
    const light = (n: N | undefined) => {
      svg.classList.toggle('hv', !!n); svg.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl'))
      if (!n) return; gEls.get(n.id)?.classList.add('hl')
      g.links.forEach((l, i) => { if (l.a === n || l.b === n) { lEls[i]!.classList.add('hl'); gEls.get(l.a.id)?.classList.add('hl'); gEls.get(l.b.id)?.classList.add('hl') } })
    }
    const onMove = (e: PointerEvent) => {
      if (drag) { const w = toWorld(e); drag.fx = w.x; drag.fy = w.y; moved = true; kick(0.3); return }
      if (pan) { view.x += e.clientX - pan.x; view.y += e.clientY - pan.y; pan = { x: e.clientX, y: e.clientY }; moved = true; paint(); return }
      const n = nodeOf(e.target); light(n)
      if (!n) { tip.hidden = true; return }
      tip.innerHTML = tipFor(n); tip.hidden = false
      const r = root.getBoundingClientRect(), nb = gEls.get(n.id)!.getBoundingClientRect()
      tip.style.left = Math.min(r.width - 270, Math.max(8, nb.left - r.left + nb.width / 2 - 125)) + 'px'
      tip.style.top = Math.max(8, nb.top - r.top - tip.offsetHeight - 10 < 8 ? nb.bottom - r.top + 10 : nb.top - r.top - tip.offsetHeight - 10) + 'px'
    }
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest('.pbar,.pkey')) return
      moved = false; const n = nodeOf(e.target); (svg as Element).setPointerCapture?.(e.pointerId)
      if (n) { drag = n; const w = toWorld(e); n.fx = w.x; n.fy = w.y; tip.hidden = true; kick(0.3) } else pan = { x: e.clientX, y: e.clientY }
    }
    const onUp = () => {
      if (drag) { const n = drag; n.fx = n.fy = undefined; drag = null; if (!moved) { tip.hidden = true; openEntity(n.kind === 'm' ? 'member' : n.kind === 'p' ? 'pr' : 'item', n.ref) } kick(0.2) }
      pan = null
    }
    const onWheel = (e: WheelEvent) => {
      if (!(e.target as Element).closest('.pmsvg')) return; e.preventDefault()
      const r = svg.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = Math.min(3, Math.max(0.25, view.k * Math.exp(-e.deltaY * 0.0015)))
      view.x = mx - ((mx - view.x) / view.k) * k; view.y = my - ((my - view.y) / view.k) * k; view.k = k; paint()
    }
    const onClick = (e: Event) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-mode],[data-team],[data-fit],[data-arrows],[data-z]'); if (!t) return
      const d = t.dataset
      if (d.z) { const sr = svg.getBoundingClientRect(), k = Math.min(3, Math.max(0.2, view.k * +d.z)), cx = sr.width / 2, cy = sr.height / 2; view.x = cx - ((cx - view.x) / view.k) * k; view.y = cy - ((cy - view.y) / view.k) * k; view.k = k; paint(); return }
      if (d.fit !== undefined) { fit(); return }
      if (d.arrows !== undefined) { arrows = !arrows; t.setAttribute('aria-pressed', String(arrows)); svg.classList.toggle('allw', arrows); return }
      if (d.mode) mode = d.mode as typeof mode; else if (d.team !== undefined) team = d.team
      svg = undefined as unknown as SVGSVGElement; draw(); setTimeout(fit, 700)
    }
    const onKey = (e: KeyboardEvent) => { const n = nodeOf(e.target); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openEntity(n.kind === 'm' ? 'member' : n.kind === 'p' ? 'pr' : 'item', n.ref) } }
    el.addEventListener('pointerdown', onDown); addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); el.addEventListener('wheel', onWheel, { passive: false }); el.addEventListener('click', onClick); addEventListener('keydown', onKey)
    el.addEventListener('mouseleave', () => { tip.hidden = true; if (svg) light(undefined) })
    draw(); setTimeout(fit, 1500); setTimeout(fit, 3500); const off = store.on('org', draw)
    return { unmount() { off(); cancelAnimationFrame(raf); tip.remove(); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('keydown', onKey); el.remove() } }
  }
}

/** People = a calm Roster by default, and the relationship Graph one click (or V) away. */
register({
  id: 'people', name: 'People', icon: 'graph', particleShape: null, own3d: true, minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }: ViewCtx) {
    const lean = store.get('settings').home === 'lean', KEY = lean ? 'cortex.people.mode.lean' : 'cortex.people.mode'
    let mode: 'cast' | 'roster' | 'graph' = ((v) => (v === 'cast' || v === 'roster' || v === 'graph' ? v : lean ? 'roster' : 'cast'))(localStorage.getItem(KEY)), cur: ViewInstance | null = null
    const holder = h('div', 'pwrap'); root.appendChild(holder)
    const seg = h('div', 'pseg glass'); seg.setAttribute('role', 'tablist'); root.appendChild(seg)
    const paint = () => { seg.innerHTML = `<button role="tab" data-pm="cast" aria-selected="${mode === 'cast'}">Cast</button><button role="tab" data-pm="roster" aria-selected="${mode === 'roster'}">Details</button><button role="tab" data-pm="graph" aria-selected="${mode === 'graph'}">Graph</button>` }
    const run = () => { cur?.unmount(); holder.innerHTML = ''; holder.className = 'pwrap ' + mode; cur = mode === 'cast' ? mountCast(holder) : mode === 'roster' ? mountRoster(holder) : mountGraph(holder); paint() }
    seg.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pm]'); if (!b || b.dataset.pm === mode) return; mode = b.dataset.pm as typeof mode; localStorage.setItem(KEY, mode); run() })
    const onKey = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'v' && !e.metaKey && !e.ctrlKey && !(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) { mode = mode === 'cast' ? 'roster' : mode === 'roster' ? 'graph' : 'cast'; localStorage.setItem(KEY, mode); e.stopImmediatePropagation(); run() } }
    // in the capture phase, and nothing after it: on this screen V changes the picture, it does not also open the microphone
    addEventListener('keydown', onKey, true); run()
    return { unmount() { removeEventListener('keydown', onKey, true); cur?.unmount(); holder.remove(); seg.remove() } }
  },
})

import { esc } from '../ui/dom'
import { entityBrief, itemsOf, owedPRs, presenceFact } from '../core/intel'
import { li } from '../ui/lucide'
import { presenceText, presenceWhy } from '../core/metrics'
import type { Member, OrgSnapshot, PullRequest } from '../core/models'

/**
 * Orbit: one person at the centre, everything connected to them in rings you can switch on and off.
 * Ring 1 their PRs, ring 2 reviews they owe, ring 3 work items, ring 4 the people they work with.
 * Node size = how long it has been open, colour = state, lines = real PR data (author, reviewers, work-item id).
 * Layers sit at different depths and shift with the pointer; hover traces a node's lines, click opens the inspector.
 */
export type Layer = 'mine' | 'owed' | 'items' | 'people'
const LAYERS: { id: Layer; name: string; ring: number; r: number }[] = [
  { id: 'mine', name: 'Their PRs', ring: 1, r: 118 }, { id: 'owed', name: 'Reviews owed', ring: 2, r: 196 }, { id: 'items', name: 'Work items', ring: 3, r: 270 }, { id: 'people', name: 'People', ring: 4, r: 334 },
]
const TONE: Record<string, string> = { blocked: '#ff5d6c', review: '#ffb454', healthy: '#4ade80', active: '#6aa9ff', idle: '#8a96b8', item: '#5fd4c0', member: '#a99bff' }
const CX = 640, CY = 360, cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
interface N { key: string; kind: 'pr' | 'item' | 'member'; id: string; layer: Layer; x: number; y: number; r: number; tone: string; label: string; sub: string; links: string[]; pulse?: boolean }
export const state: { layers: Set<Layer>; sel: string | null; who: string } = { layers: new Set<Layer>(['mine', 'owed', 'items', 'people']), sel: null, who: '' }

function nodes(o: OrgSnapshot, m: Member): { ns: N[]; total: Record<Layer, number> } {
  const out: N[] = [], name = new Map(o.members.map((x) => [x.name, x])), byId = new Map(o.members.map((x) => [x.id, x]))
  const allAuthored = o.prs.filter((p) => p.authorId === m.id), allOwed = owedPRs(o, m)
  const authored = [...allAuthored].sort((a, b) => (b.status === 'blocked' ? 1 : 0) - (a.status === 'blocked' ? 1 : 0) || b.ageDays - a.ageDays).slice(0, 12)
  const owed = [...allOwed].sort((a, b) => b.ageDays - a.ageDays).slice(0, 12)
  const place = (list: unknown[], layer: Layer, i: number, off: number) => { const L = LAYERS.find((l) => l.id === layer)!, a = (i / Math.max(list.length, 1)) * Math.PI * 2 - Math.PI / 2 + off; return { x: CX + Math.cos(a) * L.r * 1.5, y: CY + Math.sin(a) * L.r * 0.9 } }
  const prNode = (p: PullRequest, layer: Layer, i: number, list: PullRequest[], off: number): N => ({ key: `pr:${p.id}`, kind: 'pr', id: p.id, layer, ...place(list, layer, i, off), r: 8 + Math.min(p.ageDays, 20) * 0.45, tone: TONE[p.status] ?? TONE.idle!, label: `#${p.id}`, sub: cut(p.title, 46), links: [], pulse: p.status === 'blocked' })
  const a = authored.map((p, i) => prNode(p, 'mine', i, authored, 0.2)), b = owed.map((p, i) => prNode(p, 'owed', i, owed, 0.5)); out.push(...a, ...b)
  const allItems = itemsOf(o, m).map((i) => i.id)
  const itemIds = [...new Set([...[...authored, ...owed].map((p) => p.workItemId), ...o.items.filter((i) => i.assigneeId === m.id).map((i) => i.id)].filter(Boolean) as string[])].slice(0, 14)
  const items = itemIds.map((id, i): N => ({ key: `item:${id}`, kind: 'item', id, layer: 'items', ...place(itemIds, 'items', i, 0.1), r: 9, tone: TONE.item!, label: id, sub: cut(o.items.find((x) => x.id === id)?.title ?? 'work item', 46), links: [] }))
  const ppl = new Map<string, Member>()
  authored.forEach((p) => (p.votes ?? []).filter((v) => !v.name.includes('[')).forEach((v) => { const x = name.get(v.name); if (x && x.id !== m.id) ppl.set(x.id, x) }))
  owed.forEach((p) => { const x = byId.get(p.authorId); if (x) ppl.set(x.id, x) })
  const everyone = new Map<string, Member>(); allAuthored.forEach((p) => (p.votes ?? []).filter((v) => !v.name.includes('[')).forEach((v) => { const x = name.get(v.name); if (x && x.id !== m.id) everyone.set(x.id, x) })); allOwed.forEach((p) => { const x = byId.get(p.authorId); if (x) everyone.set(x.id, x) })
  const plist = [...ppl.values()].slice(0, 12), people = plist.map((x, i): N => ({ key: `member:${x.id}`, kind: 'member', id: x.id, layer: 'people', ...place(plist, 'people', i, 0.35), r: 12, tone: TONE.member!, label: x.name.split(' ').map((w) => w[0]).slice(0, 2).join(''), sub: x.name, links: [] }))
  out.push(...items, ...people)
  const has = new Set(out.map((n) => n.key))
  ;[...authored, ...owed].forEach((p) => {
    const n = out.find((q) => q.key === `pr:${p.id}`)!
    n.links.push('me'); if (p.workItemId && has.has(`item:${p.workItemId}`)) n.links.push(`item:${p.workItemId}`)
    if (authored.includes(p)) (p.votes ?? []).forEach((v) => { const x = name.get(v.name); if (x && has.has(`member:${x.id}`)) n.links.push(`member:${x.id}`) }); else if (has.has(`member:${p.authorId}`)) n.links.push(`member:${p.authorId}`)
  })
  return { ns: out, total: { mine: allAuthored.length, owed: allOwed.length, items: allItems.length, people: everyone.size } }
}

export function orbitHtml(o: OrgSnapshot, m: Member): string {
  const { ns, total } = nodes(o, m), by = new Map(ns.map((n) => [n.key, n])), count = (l: Layer) => { const shown = ns.filter((n) => n.layer === l).length; return shown < total[l] ? `${shown} of ${total[l]}` : String(total[l]) }
  const owes = owedPRs(o, m).length, blocked = o.prs.filter((p) => p.authorId === m.id && p.status === 'blocked').length
  const load = Math.min(1, (owes + blocked * 2) / 12), C = 2 * Math.PI * 52, ac = o.teams.find((t) => t.id === m.teamId)?.accent ?? '#6aa9ff'
  const lines = ns.flatMap((n) => n.links.map((k) => { const t = k === 'me' ? { x: CX, y: CY } : by.get(k); return t ? `<path class="ln" data-a="${esc(n.key)}" data-b="${esc(k)}" data-l="${n.layer}" d="M${n.x.toFixed(1)} ${n.y.toFixed(1)} Q${((n.x + t.x) / 2 + (CY - n.y) * 0.08).toFixed(1)} ${((n.y + t.y) / 2).toFixed(1)} ${t.x.toFixed(1)} ${t.y.toFixed(1)}"/>` : '' })).join('')
  const dots = ns.map((n, i) => `<g class="nd ${n.kind} ${n.pulse ? 'pulse' : ''}" data-sel="${esc(n.key)}" data-l="${n.layer}" style="--i:${i};--c:${n.tone};--dx:${(CX - n.x).toFixed(0)}px;--dy:${(CY - n.y).toFixed(0)}px" transform="translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})" tabindex="0" role="button" aria-label="${esc(n.label + ' ' + n.sub)}"><g class="nb"><circle r="${n.r + 7}" class="halo"/><circle r="${n.r}" class="core"/>${n.kind === 'member' ? `<text class="ini" y="4">${esc(n.label)}</text>` : ''}<text class="lb" y="${n.r + 16}">${esc(n.kind === 'member' ? n.sub.split(' ')[0]! : n.label)}</text></g></g>`).join('')
  const rings = LAYERS.map((l) => `<ellipse class="rg" data-l="${l.id}" cx="${CX}" cy="${CY}" rx="${l.r * 1.5}" ry="${l.r * 0.9}"/><text class="rl" data-l="${l.id}" x="${CX}" y="${CY - l.r * 0.9 - 8}">${esc(l.name.toUpperCase())}</text>`).join('')
  return `<section class="orbit" id="pg-orbit" data-orbit style="--ac:${ac}">
    <div class="o-layers" role="group" aria-label="Layers">${LAYERS.map((l) => `<button class="lyr" data-layer="${l.id}" aria-pressed="${state.layers.has(l.id)}"><i style="--c:${l.id === 'items' ? TONE.item : l.id === 'people' ? TONE.member : l.id === 'mine' ? TONE.review : TONE.active}"></i>${esc(l.name)} <em>${count(l.id)}</em></button>`).join('')}</div>
    <div class="o-bg o-d1"></div>
    <svg class="o-svg" viewBox="170 50 940 640" role="group" aria-label="Orbit of ${esc(m.name)}">
      <g class="o-d2">${rings}</g><g class="o-d3 lines">${lines}</g>
      <g class="o-d4"><g class="core-me" transform="translate(${CX} ${CY})"><circle r="52" class="track"/><circle r="52" class="load" stroke-dasharray="${(C * load).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90)"/><circle r="42" class="disc"/><text class="mi" y="7">${esc(m.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</text><text class="mn" y="76">${esc(m.name)}</text><text class="ms" y="94">${owes} review${owes === 1 ? "" : "s"} owed · ${blocked} blocked PR${blocked === 1 ? "" : "s"}</text><text class="ms" y="110" style="opacity:.7">load ${Math.round(load * 100)}%</text></g></g>
      <g class="o-d4 dots">${dots}</g>
    </svg>
    <aside class="oi" data-insp hidden></aside>
    <div class="o-key" aria-label="How to read this">
      <span><i style="--c:#ff5d6c"></i><b>Blocked</b> CI failed, merge conflicts or rejected</span><span><i style="--c:#ffb454"></i><b>In review</b> waiting on reviewers</span><span><i style="--c:#4ade80"></i><b>Approved</b> ready to merge</span>
      <span><i style="--c:#5fd4c0"></i><b>Work item</b></span><span><i style="--c:#a99bff"></i><b>Person</b> reviewer or author</span><span class="rule"><b>Bigger</b> = open longer · <b>Ring</b> = load: reviews owed + 2 × blocked, full at 12 · lines = real PR links</span></div></section>`
}

/** Plain-language state of whatever is selected, with the colour the dot uses. */
function meaning(o: OrgSnapshot, kind: string, id: string): string {
  let c = TONE.item!, t = '', d = ''
  if (kind === 'pr') {
    const p = o.prs.find((x) => x.id === id); if (!p) return ''
    c = TONE[p.status]!; const pend = (p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('[')).length
    t = p.status === 'blocked' ? 'Blocked' : p.status === 'healthy' ? 'Approved' : 'In review'
    d = p.status === 'blocked' ? (p.blockReason ?? 'cannot merge yet') : p.status === 'healthy' ? 'Reviewers approved. It can be merged.' : `Waiting on ${pend} reviewer${pend === 1 ? '' : 's'}. Open ${p.ageDays} day${p.ageDays === 1 ? '' : 's'}.`
  } else if (kind === 'item') { const it = o.items.find((x) => x.id === id); t = it && it.state !== '—' ? it.state : 'State unknown'; d = it && it.state !== '—' ? 'From TFS.' : 'Found from a PR title or branch. The real state needs the TFS token.' }
  else { const m = o.members.find((x) => x.id === id); if (!m) return ''; c = TONE.member!; t = presenceText(o, m.presence); d = presenceFact(o, m) }
  return `<div class="ostate" style="--c:${c}"><i></i><b>${esc(t)}</b><span>${esc(d)}</span></div>`
}
export function inspectorHtml(o: OrgSnapshot, key: string): string {
  const [kind, ...r] = key.split(':'), id = r.join(':'); let title = id, sub = ''
  if (kind === 'pr') { const p = o.prs.find((x) => x.id === id); title = `#${id}`; sub = p?.title ?? '' } else if (kind === 'item') { const it = o.items.find((x) => x.id === id); title = id; sub = it?.title ?? '' } else { const m = o.members.find((x) => x.id === id); title = m?.name ?? id; sub = o.teams.find((t) => t.id === m?.teamId)?.name ?? '' }
  const pairs = entityBrief(o, kind as 'pr' | 'item' | 'member', id)
  return `<button class="x" data-osel="" aria-label="Close inspector">${li('x', 16)}</button>${meaning(o, kind!, id)}<p class="k">${esc(kind === 'member' ? 'Person' : kind === 'pr' ? 'Pull request' : 'Work item')}</p><h3>${esc(title)}</h3><p class="sub">${esc(sub)}</p><dl>${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><div class="acts"><button class="act pri" data-e="${kind}:${esc(id)}">Open details</button>${kind === 'member' ? `<button class="act" data-p="${esc(id)}">Open their page</button>` : ''}</div>`
}

const wired = new WeakSet<Element>()
/** Wire hover trace, layer toggles, selection and pointer depth. State lives in `state` so a repaint keeps it. */
export function wireOrbit(win: HTMLElement, getOrg: () => OrgSnapshot | null) {
  const el = win.querySelector<HTMLElement>('[data-orbit]'); if (!el) return
  const apply = () => {
    const insp = el.querySelector<HTMLElement>('[data-insp]')!
    el.querySelectorAll<SVGElement | HTMLElement>('[data-l]').forEach((n) => n.classList.toggle('off', !state.layers.has(n.dataset.l as Layer)))
    el.querySelectorAll<HTMLElement>('[data-layer]').forEach((b) => b.setAttribute('aria-pressed', String(state.layers.has(b.dataset.layer as Layer))))
    el.querySelectorAll('.nd').forEach((n) => n.classList.toggle('sel', (n as HTMLElement).dataset.sel === state.sel))
    const o = getOrg(); if (state.sel && o && !(state.sel.startsWith('pr:') ? false : false)) { insp.hidden = false; insp.innerHTML = inspectorHtml(o, state.sel) } else insp.hidden = true
  }
  const trace = (key: string | null) => {
    const svg = el.querySelector<SVGElement>('.o-svg')!
    svg.classList.toggle('tr', !!key); svg.querySelectorAll('.on').forEach((x) => x.classList.remove('on'))
    if (!key) return
    svg.querySelectorAll<SVGElement>('.ln').forEach((l) => { if (l.dataset.a === key || l.dataset.b === key) { l.classList.add('on'); [l.dataset.a, l.dataset.b].forEach((k) => svg.querySelector(`[data-sel="${CSS.escape(k ?? '')}"]`)?.classList.add('on')) } })
    svg.querySelector(`[data-sel="${CSS.escape(key)}"]`)?.classList.add('on')
  }
  if (wired.has(el)) return apply()
  wired.add(el)
  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement, lay = t.closest<HTMLElement>('[data-layer]'), nd = t.closest<SVGElement>('[data-sel]'), cl = t.closest<HTMLElement>('[data-osel]')
    if (lay) { const l = lay.dataset.layer as Layer; state.layers.has(l) ? state.layers.delete(l) : state.layers.add(l); if (state.sel && !state.layers.has(state.sel.startsWith('pr:') ? 'mine' : 'items')) { /* keep */ } apply() }
    else if (cl) { state.sel = null; apply() }
    else if (nd) { const k = nd.dataset.sel!; state.sel = state.sel === k ? null : k; apply() }
  })
  el.addEventListener('keydown', (e) => { const nd = (e.target as Element).closest?.('[data-sel]') as SVGElement | null; if (nd && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); nd.dispatchEvent(new MouseEvent('click', { bubbles: true })) } })
  el.addEventListener('mouseover', (e) => { const nd = (e.target as Element).closest?.('[data-sel]') as SVGElement | null; trace(nd?.dataset.sel ?? null) })
  el.addEventListener('mouseleave', () => trace(null)); el.addEventListener('focusin', (e) => trace(((e.target as Element).closest?.('[data-sel]') as SVGElement | null)?.dataset.sel ?? null))
  el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); el.style.setProperty('--mx', String(((e.clientX - r.left) / r.width - 0.5) * 2)); el.style.setProperty('--my', String(((e.clientY - r.top) / r.height - 0.5) * 2)) })
  apply()
}

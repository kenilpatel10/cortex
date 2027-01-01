import { li } from '../ui/lucide'
import { esc } from '../ui/dom'
import { blockedPRs, headline, needsOwner, needsYou } from '../core/intel'
import { metrics } from '../core/metrics'
import { dueReminders, notes, reminders } from '../core/memory'
import type { OrgSnapshot } from '../core/models'

/**
 * Brain home, laid out like Mira's home: a greeting and one-line verdict, the assistant orb in the middle with eight cards around it
 * (each one part of your work, hover for a peek, click to open it), an ask box, and a numbered "Check these first" list.
 */
const SICON = ['eye', 'alert', 'pr', 'items', 'user', 'term', 'link', 'edit']
const grp = (t: string) => `<h4 class="sgrp">${t}</h4>`
export function cosmosHtml(o: OrgSnapshot): string {
  const m = metrics(o), need = needsYou(o), blocked = blockedPRs(o), owner = needsOwner(o)
  const hr = new Date().getHours(), first = (o.me ?? '').split(' ')[0] || 'there', term = o.terminals, waiting = term.filter((t) => t.state === 'waiting').length, working = term.filter((t) => t.state === 'working').length
  const repos = new Map<string, number>(); o.prs.forEach((p) => repos.set(p.repo, (repos.get(p.repo) ?? 0) + 1))
  const people = o.members.map((x) => ({ x, n: o.prs.filter((p) => p.authorId === x.id).length })).filter((q) => q.n)
  const mem = notes(), rem = reminders(), live = o.source === 'bridge'
  const sat = (k: number, n: number | string, label: string, sub: string, tone: string, act: string, peek: string[]) => `<button class="sat t-${tone || 'n'}" data-card="${esc(act)}" data-sat="${k}" style="--i:${k}"><i class="si" aria-hidden="true">${li(SICON[k] ?? 'dot', 16)}</i><b>${n}</b><span class="sl">${esc(label)}</span><small>${esc(sub)}</small>${peek.length ? `<div class="peek">${peek.slice(0, 3).map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}</button>`
  const sats = [
    sat(0, need.length, 'Need your review', `of ${o.prs.length} open PRs`, need.length ? 'warn' : 'ok', 'ask:what needs me', need.slice(0, 3).map((r) => r.title)),
    sat(1, blocked.length, 'Blocked', 'CI failed, conflicts, rejected', blocked.length ? 'bad' : 'ok', 'ask:who is blocked', blocked.slice(0, 3).map((r) => r.title + ' · ' + r.sub.split(' · ').pop())),
    sat(2, m.openPRs, 'Open PRs', `${m.mergedToday} approved and ready`, '', 'view:cockpit', o.prs.slice().sort((a, b) => b.ageDays - a.ageDays).slice(0, 3).map((p) => `#${p.id} ${p.title.slice(0, 34)} · ${p.ageDays}d`)),
    sat(3, o.items.length, 'Work items', owner.filter((r) => r.kind === 'item').length ? `${owner.filter((r) => r.kind === 'item').length} have no owner` : 'found from PRs and terminals', '', 'ask:who needs an owner', o.items.slice(0, 3).map((i) => `${i.id} ${i.title.slice(0, 36)}`)),
    sat(4, people.length, 'Team', `of ${o.members.length} have open PRs`, '', 'ask:team health', people.sort((a, b) => b.n - a.n).slice(0, 3).map((q) => `${q.x.name} · ${q.n} open`)),
    sat(5, term.length, 'Claude terminals', `${working} working · ${waiting} waiting`, waiting ? 'warn' : '', 'view:office', term.filter((t) => t.state === 'waiting').concat(term.filter((t) => t.state === 'working')).slice(0, 3).map((t) => `${(t.name ?? t.id).slice(0, 40)} · ${t.state}`)),
    sat(6, repos.size, 'Repos', 'with open PRs', '', 'ask:open 5+ days', [...repos].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r, n]) => `${r.replace('motadata-itsm-', '')} · ${n} PRs`)),
    sat(7, mem.length + rem.length, 'Notes and reminders', dueReminders().length ? `${dueReminders().length} waiting for you` : 'Cortex remembers', dueReminders().length ? 'warn' : '', 'hub:kept', mem.slice(-2).map((x) => x.t.slice(0, 44)).concat(rem.slice(0, 1).map((r) => r.t.slice(0, 40)))),
  ]
  const left = grp('Needs you') + sats.slice(0, 2).join('') + grp('Pipeline') + sats.slice(2, 4).join(''), right = grp('People') + sats.slice(4, 6).join('') + grp('Context') + sats.slice(6).join('')
  return `<div class="home3d"><section class="hero"><div class="date">Cortex · ${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} · ${live ? 'live from Azure DevOps' : 'sample data'}</div><h2 class="hello">Good ${hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'}, ${esc(first)}</h2><p class="verdict">${esc(headline(o))}</p></section>
    <svg class="links" id="links" aria-hidden="true"></svg><div class="col l">${left}</div><div class="col r">${right}</div></div>`
}

/** Which people each card points at in the brain: the ones its number is really about. */
const anchorMemo = new WeakMap<OrgSnapshot, string[][]>()
/** Asked on every frame while the lines are drawn, so the answer is kept for as long as the same snapshot is on screen. */
export function anchorsFor(o: OrgSnapshot): string[][] { let a = anchorMemo.get(o); if (!a) { a = anchorsOf(o); anchorMemo.set(o, a) } return a }
function anchorsOf(o: OrgSnapshot): string[][] {
  const topRepo = [...o.prs.reduce((m, p) => m.set(p.repo, (m.get(p.repo) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0]
  const me = o.members.find((m) => m.name === o.me)?.id, uniq = (a: (string | undefined)[]) => [...new Set(a.filter(Boolean) as string[])].slice(0, 4)
  const byCount = (ids: string[]) => { const c = new Map<string, number>(); ids.forEach((i) => c.set(i, (c.get(i) ?? 0) + 1)); return [...c].sort((a, b) => b[1] - a[1]).map((x) => x[0]) }
  return [
    uniq([me, ...o.prs.filter((p) => p.needsMe).map((p) => p.authorId)]),
    uniq(byCount(o.prs.filter((p) => p.status === 'blocked').map((p) => p.authorId))),
    uniq(byCount(o.prs.map((p) => p.authorId))),
    uniq(o.items.map((i) => i.assigneeId).concat(o.members.filter((m) => m.role === 'lead').map((m) => m.id))),
    uniq(o.teams.map((t) => t.leadId)),
    uniq([me, ...o.terminals.map((t) => t.memberId)]),
    uniq(byCount(o.prs.filter((p) => p.repo === topRepo).map((p) => p.authorId))),
    uniq([me]),
  ]
}
const COLORS = ['#ffd27a', '#ff5d6c', '#6aa9ff', '#5fd4c0', '#a99bff', '#6aa9ff', '#8a96b8', '#a99bff']
/** Draw a dotted line from each card to the people in the brain it is about. Called every frame, so the lines follow the brain as it turns. */
export function drawLinks(hud: HTMLElement, o: OrgSnapshot | undefined, pos: (id: string) => { x: number; y: number; front: boolean } | null, hot: number) {
  const sv = hud.querySelector<SVGElement>('#links'); if (!sv || !o) return
  const box = sv.getBoundingClientRect(); sv.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
  const an = anchorsFor(o), P = sv.children; let n = 0
  /** The same line is moved, not drawn again: 60 new lines a second never let the dots flow. */
  const NS = 'http://www.w3.org/2000/svg', put = (tag: 'path' | 'circle', cls: string, c: string, at: Record<string, string>) => {
    let e = P[n++] as SVGElement | undefined; if (!e) { e = document.createElementNS(NS, tag); sv.append(e) }
    if (e.getAttribute('class') !== cls) e.setAttribute('class', cls); if (e.style.getPropertyValue('--c') !== c) e.style.setProperty('--c', c); for (const k in at) if (e.getAttribute(k) !== at[k]) e.setAttribute(k, at[k]!)
  }
  hud.querySelectorAll<HTMLElement>('.sat').forEach((el, k) => {
    const r = el.getBoundingClientRect(), left = k < 4, x1 = (left ? r.right : r.left) - box.left, y1 = r.top + r.height / 2 - box.top
    ;(an[k] ?? []).forEach((id) => {
      const p = pos(id); if (!p || !Number.isFinite(p.x) || (p.x === 0 && p.y === 0)) return
      const x2 = p.x - box.left, y2 = p.y - box.top, mx = (x1 + x2) / 2
      const st = `${hot === k ? ' on' : ''}${p.front ? '' : ' back'}`; put('path', 'lk' + st, COLORS[k]!, { d: `M${x1.toFixed(1)} ${y1.toFixed(1)} C${mx.toFixed(1)} ${y1.toFixed(1)} ${mx.toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}` }); put('circle', 'ld' + st, COLORS[k]!, { cx: x2.toFixed(1), cy: y2.toFixed(1), r: '4' })
    })
  })
  while (P.length > n) sv.lastElementChild!.remove()
}
export function wireCosmos(hud: HTMLElement, setHot: (k: number) => void) {
  hud.addEventListener('mouseover', (e) => { const s = (e.target as HTMLElement).closest<HTMLElement>('.sat'); setHot(s ? +s.dataset.sat! : -1) })
}

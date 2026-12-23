import { esc } from '../ui/dom'
import { presenceText, presenceWhy } from '../core/metrics'
import { entityBrief, itemsOf, owedPRs, presenceFact } from '../core/intel'
import { nudgeHtml, tabHtml, type TabId } from './tabs'
import { orbitHtml } from './orbit'
import type { ActivityEvent, Member, OrgSnapshot } from '../core/models'

/** One page for a person: everything about them, top to bottom, with a sticky jump bar. No tabs to hunt through. */
/** Single view: header + KPI strip on top; below, three panels that never push the page: Do next | Orbit | details with one pane at a time. */
export const PANES: { id: string; name: string; tab?: TabId; me?: boolean }[] = [
  { id: 'cadence', name: 'Cadence day' }, { id: 'prs', name: 'Pull requests', tab: 'prs' }, { id: 'items', name: 'Work items', tab: 'items' }, { id: 'terminals', name: 'Terminals', tab: 'terminals', me: true },
  { id: 'activity', name: 'Activity', tab: 'activity' }, { id: 'log', name: 'Suggestions & log', tab: 'actions' }, { id: 'links', name: 'Links', tab: 'links' },
]
let pane = 'cadence'
export const setPane = (id: string) => { pane = id }
export function pageHtml(o: OrgSnapshot, m: Member, events: ActivityEvent[]): string {
  const team = o.teams.find((t) => t.id === m.teamId), isMe = m.name === o.me, accent = team?.accent ?? '#6aa9ff'
  const authored = o.prs.filter((p) => p.authorId === m.id), owes = owedPRs(o, m), items = itemsOf(o, m)
  const blocked = authored.filter((p) => p.status === 'blocked'), nm = new Map(o.members.map((x) => [x.id, x.name]))
  const panes = PANES.filter((x) => !x.me || isMe), cur = panes.some((x) => x.id === pane) ? pane : 'cadence'
  const evCount = events.filter((e) => e.actorId === m.id || e.peerId === m.id).length
  const count: Record<string, number | undefined> = { prs: authored.length + owes.length, items: items.length, terminals: isMe ? o.terminals.length : 0, activity: evCount }
  const next = entityBrief(o, 'member', m.id).find(([k]) => k === 'Suggested')?.[1] ?? ''
  const kpi = (k: string, v: number, to: string, c = '') => `<button class="kpi ${c}" data-pane="${to}" title="Show ${esc(k.toLowerCase())}"><b>${v}</b><span>${esc(k)}</span></button>`
  const row = (p: (typeof o.prs)[number], sub: string) => `<li><button data-e="pr:${esc(p.id)}"><i class="st ${p.status}"></i><code>#${esc(p.id)}</code><span class="t">${esc(p.title)}</span><small>${esc(sub)} · ${p.ageDays}d${p.ci === 'fail' ? ' · CI failed' : ''}${p.conflicts ? ' · conflicts' : ''}</small></button></li>`
  const attn = [...blocked.map((p) => row(p, p.blockReason ?? 'blocked')), ...[...owes].sort((a, b) => b.ageDays - a.ageDays).map((p) => row(p, 'owes a review · by ' + (nm.get(p.authorId) ?? '?')))]
  const nudge = nudgeHtml(o, m)
  return `<div class="sv">
    <header class="svh"><div class="av" style="--ac:${accent}">${esc(m.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</div>
      <div class="pid"><h1>${esc(m.name)}${isMe ? ' <small>you</small>' : ''}</h1><p>${esc(team?.name ?? '')} · ${esc(m.role)} · <span class="pres ${m.presence}" title="${esc(presenceWhy(o, m.presence))}">${esc(presenceText(o, m.presence))}</span> <small>${esc(presenceFact(o, m))}</small></p></div>
      ${next ? `<p class="pnext"><b>Next step</b> ${esc(next)}</p>` : ''}
      <div class="kpis">${kpi('PRs written', authored.length, 'prs')}${kpi('Blocked', blocked.length, 'prs', blocked.length ? 'bad' : '')}${kpi('Reviews owed', owes.length, 'prs', owes.length ? 'warn' : '')}${kpi('Work items', items.length, 'items')}${isMe ? kpi('Terminals', o.terminals.length, 'terminals') : ''}</div></header>
    <div class="sv3">
      <section class="svc do"><h2>Do next <em>${attn.length}</em></h2><div class="svs"><ul class="rows">${nudge}${attn.join('') || (nudge ? '' : '<li class="empty">Nothing needs attention.</li>')}</ul></div></section>
      <section class="svc orb">${orbitHtml(o, m)}</section>
      <section class="svc det"><nav class="seg" aria-label="Details">${panes.map((x) => `<button data-pane="${x.id}" aria-pressed="${x.id === cur}">${esc(x.name)}${count[x.id] ? ` <em>${count[x.id]}</em>` : ''}</button>`).join('')}</nav>
        <div class="svs">${panes.map((x) => `<div class="pane" data-pane-body="${x.id}" ${x.id === cur ? '' : 'hidden'}>${x.tab ? tabHtml(x.tab, o, m, events) : `<div class="cadhost" data-cadname="${esc(m.name)}"></div>`}</div>`).join('')}</div></section>
    </div></div>`
}

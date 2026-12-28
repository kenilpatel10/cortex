import { itemsOf, owedPRs } from '../core/intel'
import { esc } from '../ui/dom'
import { mapHtml } from './map'
import { presenceText, presenceWhy } from '../core/metrics'
import { history, type Proposal } from '../core/proposals'
import type { ActivityEvent, Member, OrgSnapshot, PullRequest } from '../core/models'

export type TabId = 'profile' | 'prs' | 'items' | 'terminals' | 'map' | 'links' | 'activity' | 'actions'
export const TABS: { id: TabId; name: string; icon: string }[] = [
  { id: 'profile', name: 'Profile', icon: 'user' }, { id: 'prs', name: 'Pull Requests', icon: 'pr' }, { id: 'items', name: 'Work Items', icon: 'items' },
  { id: 'terminals', name: 'Terminals', icon: 'term' }, { id: 'map', name: 'Map', icon: 'graph' }, { id: 'links', name: 'Links', icon: 'link' }, { id: 'activity', name: 'Activity', icon: 'activity' }, { id: 'actions', name: 'Actions', icon: 'board' },
]
const STL: Record<string, string> = { blocked: 'Blocked: CI failed, conflicts or rejected', review: 'In review: waiting on reviewers', healthy: 'Approved: ready to merge', idle: 'Idle', active: 'Active' }
const st = (s: string) => `<i class="st ${s}" title="${STL[s] ?? s}"></i><span class="sr">${STL[s]?.split(':')[0] ?? s}</span>`
const none = (t: string) => `<p class="empty">${esc(t)}</p>`
const prRow = (p: PullRequest, sub: string) => `<li><button data-e="pr:${esc(p.id)}">${st(p.status)}<code>#${esc(p.id)}</code><span class="t">${esc(p.title)}</span><small>${esc(sub)} · ${p.ageDays}d${p.ci === 'fail' ? ' · CI failed' : ''}${p.conflicts ? ' · conflicts' : ''}${p.threadsActive ? ' · ' + p.threadsActive + ' threads' : ''}</small></button></li>`


/** One consolidated "owes N reviews" row with a single message to send. */
export function nudgeHtml(o: OrgSnapshot, m: Member): string {
  const name = new Map(o.members.map((x) => [x.id, x.name])), old = [...owedPRs(o, m)].sort((a, b) => b.ageDays - a.ageDays), first = m.name.split(' ')[0]!
  if (!old.length) return ''
  const nudge = `Hi ${first}, ${old.length} PR${old.length > 1 ? 's are' : ' is'} waiting on your review:\n${old.slice(0, 8).map((p) => `- #${p.id} ${p.title.slice(0, 60)} (${p.ageDays}d, by ${name.get(p.authorId) ?? '?'})`).join('\n')}${old.length > 8 ? `\n- and ${old.length - 8} more` : ''}\nCould you take the oldest first today, or tell me if you cannot?`
  return `<li class="nudge"><div><b>${esc(first)} owes ${old.length} review${old.length > 1 ? 's' : ''}</b><small>Oldest is ${old[0]!.ageDays} days (#${esc(old[0]!.id)}). One message covers all of them.</small></div><button class="act pri" data-nudgemsg="${esc(nudge)}">Nudge ${esc(first)}</button></li>`
}

export function tabHtml(tab: TabId, o: OrgSnapshot, m: Member, events: ActivityEvent[]): string {
  const name = new Map(o.members.map((x) => [x.id, x.name])), team = o.teams.find((t) => t.id === m.teamId)
  const authored = o.prs.filter((p) => p.authorId === m.id), waiting = owedPRs(o, m)
  const items = itemsOf(o, m), isMe = m.name === o.me
  if (tab === 'profile') {
    const blocked = authored.filter((p) => p.status === 'blocked').length
    const stat = (k: string, v: string | number, c = '') => `<div class="stat ${c}"><b>${v}</b><span>${k}</span></div>`
    return `<div class="prof"><div class="av" style="--ac:${team?.accent ?? '#6aa9ff'}">${esc(m.name.split(' ').map((w) => w[0]).slice(0, 2).join(''))}</div><div><h1>${esc(m.name)}${isMe ? ' <small>you</small>' : ''}</h1><p>${esc(team?.name ?? '')} · ${m.role} · <span class="pres ${m.presence}" title="${esc(presenceWhy(o, m.presence))}">${esc(presenceText(o, m.presence))}</span> <small style="color:var(--mute)">(${esc(presenceWhy(o, m.presence))})</small></p></div></div>
    <div class="stats">${stat('Open PRs', authored.length)}${stat('Blocked', blocked, blocked ? 'bad' : '')}${stat('Owes a review', waiting.length, waiting.length ? 'warn' : '')}${stat('Work items', items.length)}${isMe ? stat('Terminals', o.terminals.length) : ''}</div>
    <h3>Needs attention (blocked PRs they wrote, and reviews they owe)</h3><ul class="rows">${[...authored.filter((p) => p.status === 'blocked').map((p) => prRow(p, p.blockReason ?? 'blocked')), ...waiting.map((p) => prRow(p, 'owes a review · by ' + (name.get(p.authorId) ?? '?')))].slice(0, 6).map((x) => x).join('') || '<li class="empty">Nothing needs attention.</li>'}</ul>
    <p class="hint">${o.sources?.find((x) => x.id === 'cadence')?.state === 'ok' ? 'Cadence is reachable (read-only), but skills, working hours and leave are not pulled in yet.' : 'Skills, working hours and leave are not in Azure DevOps. They appear here once Cadence is connected.'}</p>`
  }
  if (tab === 'prs') return `${authored.length ? `<h3>Authored (${authored.length})</h3><ul class="rows">${authored.map((p) => prRow(p, p.repo.replace('motadata-itsm-', ''))).join('')}</ul>` : '<p class="hint" style="margin-top:0">No open PRs written by them.</p>'}<h3>Owes a review (${waiting.length})</h3><ul class="rows">${waiting.map((p) => prRow(p, name.get(p.authorId) ?? '')).join('') || none('No pending reviews')}</ul>`
  if (tab === 'items') return `<h3>Work items (${items.length})</h3><ul class="rows">${items.map((i) => `<li><button data-e="item:${esc(i.id)}">${st(i.blocked ? 'blocked' : 'idle')}<code>${esc(i.id)}</code><span class="t">${esc(i.title)}</span><small>${i.state === '—' ? 'state needs TFS token' : esc(i.state)} · ${esc(i.via)}</small></button></li>`).join('') || none('No work items are linked to this person yet')}</ul><p class="hint">Found from PR titles and terminal names. Real states and sprint capacity need the TFS token.</p>`
  if (tab === 'terminals') {
    if (!isMe) return none(`Terminals are local to each person's machine. Only yours (${o.me ?? 'you'}) are visible here.`)
    const ORDER = ['working', 'waiting', 'failed', 'idle', 'done'] as const, LBL: Record<string, string> = { working: 'Working now', waiting: 'Waiting for you', failed: 'Failed', idle: 'Idle', done: 'Done' }
    const age = (t?: number) => { if (!t) return ''; const ms = Date.now() - (t < 1e11 ? t * 1000 : t), m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d` }
    const by = new Map<string, typeof o.terminals>(); o.terminals.forEach((t) => by.set(t.state, [...(by.get(t.state) ?? []), t]))
    const chips = ORDER.filter((k) => by.get(k)?.length).map((k) => `<span class="tchip ${k}"><i></i>${by.get(k)!.length} ${esc(k)}</span>`).join('')
    const card = (t: (typeof o.terminals)[number]) => { const wi = t.workItemId ? o.items.find((i) => i.id === t.workItemId) : undefined; return `<li><button class="tcard ${t.state}" data-e="terminal:${esc(t.id)}"><span class="ts-i"><svg viewBox="-9 -9 18 18" class="bi"><rect x="-7" y="-6" width="14" height="12" rx="2"/><path d="M-4-2l2.5 2L-4 2M0 2h4"/></svg></span><span class="tb"><b>${esc(t.name ?? t.id)}</b><small>${esc(t.repo.replace('motadata-itsm-', ''))} · ${esc(t.agent ?? 'claude')}${age(t.since) ? ' · ' + age(t.since) : ''}</small>${t.workItemId ? `<small class="tw">Work item ${esc(t.workItemId)}${wi ? ': ' + esc(wi.title.slice(0, 50)) : ''}</small>` : ''}</span><span class="tst ${t.state}">${esc(t.state)}</span></button></li>` }
    return `<div class="tsum">${chips || '<span class="hint">No terminals running.</span>'}</div>${ORDER.filter((k) => by.get(k)?.length).map((k) => `<h3>${LBL[k]} (${by.get(k)!.length})</h3><ul class="tgrid">${by.get(k)!.map(card).join('')}</ul>`).join('')}<p class="hint">Click a terminal for details, to focus it, or to send it a message.</p>`
  }
  if (tab === 'map') return mapHtml(o, m)
  if (tab === 'links') {
    const L = (l: string, u?: string) => u ? `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} <span>↗</span></a></li>` : ''
    return `<h3>Services</h3><ul class="rows">${L('Azure DevOps', o.tfsBase?.split('/_workitems')[0])}${o.sources && !o.sources.some((x) => x.id === 'hub') ? '' : L('Lead Review Hub', o.hubUp ? o.hubUrl ?? 'http://127.0.0.1:4317' : undefined)}${L('Agentic-OS', o.aosUrl)}${L('Cadence', ((u) => (u ? u + '/standup' : undefined))((o.sources?.find((s) => s.id === 'cadence') as { url?: string } | undefined)?.url))}</ul><h3>Their PRs</h3><ul class="rows">${authored.slice(0, 8).map((p) => L('#' + p.id + ' ' + p.title.slice(0, 60), p.url)).join('') || none('None')}</ul>${isMe ? `<h3>Local repos</h3><ul class="rows">${o.links.map((l) => `<li><span class="path">${esc(l.url.replace('file://', ''))}</span></li>`).join('')}</ul>` : ''}`
  }
  if (tab === 'actions') {
    const sug: { pr: PullRequest; why: string }[] = []
    authored.filter((p) => p.status === 'blocked').forEach((p) => sug.push({ pr: p, why: p.ci === 'fail' ? 'CI is failing: ask them to fix, or ask Claude to look' : p.conflicts ? 'Has merge conflicts' : 'Blocked' }))
    authored.filter((p) => p.status === 'review' && p.ageDays >= 3 && !(p.votes ?? []).some((v) => v.vote >= 5)).forEach((p) => sug.push({ pr: p, why: `Waiting ${p.ageDays} days with no approval: request a review` }))
    const seen = new Set<string>(), list = sug.filter((x) => (seen.has(x.pr.id + x.why) ? false : (seen.add(x.pr.id + x.why), true))).slice(0, 8)
    const when = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    const log = history().filter((x: Proposal) => isMe || x.subjectId === m.id).slice(0, 15)
    const nudgeRow = nudgeHtml(o, m)
    return `<h3>Suggested (${list.length + (nudgeRow ? 1 : 0)})</h3><ul class="rows">${nudgeRow}${list.map((x) => `<li><button data-e="pr:${esc(x.pr.id)}">${st(x.pr.status)}<code>#${esc(x.pr.id)}</code><span class="t">${esc(x.pr.title)}</span><small>${esc(x.why)}</small></button></li>`).join('') || (nudgeRow ? '' : none('Nothing to suggest right now.'))}</ul>
    <h3>Action log${isMe ? '' : ' (about them)'}</h3><ul class="tl">${log.map((x) => `<li><i></i>${esc(x.title)}<small>${x.status} · ${when(x.at)}</small></li>`).join('') || '<li class="empty">Nothing proposed yet. Open a PR or work item and use its actions. Everything you do is recorded here.</li>'}</ul><p class="hint">Nothing is changed in Azure or TFS from here. Each action is a proposal you confirm: it copies a message, runs a Claude terminal, or (on sample data) applies locally.</p>`
  }
  const mine = events.filter((e) => e.actorId === m.id || e.peerId === m.id).slice(0, 6)
  const opened = authored.map((p) => ({ d: p.ageDays, t: `opened #${p.id} ${p.title.slice(0, 70)}`, id: p.id })).sort((a, b) => a.d - b.d).slice(0, 12)
  return `<h3>Live</h3><ul class="tl">${mine.map((e) => `<li><i></i>${esc(e.text)}</li>`).join('') || '<li class="empty">No live events yet this session.</li>'}</ul><h3>Opened PRs</h3><ul class="tl">${opened.map((x) => `<li><i></i><button data-e="pr:${esc(x.id)}">${esc(x.t)}</button><small>${x.d === 0 ? 'today' : x.d + 'd ago'}</small></li>`).join('') || '<li class="empty">None</li>'}</ul>`
}

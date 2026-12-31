import { pload } from '../ui/pload'
import { patch } from '../ui/patch'
import { chats, isImportant, onTeams, openChat } from '../core/teams'
import { limitsCard, onLimits } from '../core/claude'
import { store } from '../core/store'
import { blockedPRs, headline, needsYou, owedPRs } from '../core/intel'
import { presenceText } from '../core/metrics'
import { isOpen, myItems, onTriage } from '../core/triage'
import { fmt, getDay, WORKDAY, ymd, type Day } from '../core/dayapi'
import { avatar } from '../ui/avatar'
import { openEntity, type EntityKind } from '../ui/drawer'
import { esc, h } from '../ui/dom'
import { li } from '../ui/lucide'
import { register } from './registry'
import type { OrgSnapshot, PullRequest } from '../core/models'

/**
 * Lean home: a welcoming dashboard of cards, no WebGL. A hero with your first thing to do, five numbers, then your review queue,
 * your day, blocked work, your tickets and the team. Everything is clickable: a PR or person opens its detail, headings open the full screen.
 * Chosen in Preferences (the 3D Brain stays the default). Not a dock tab: it stands in for the home tab.
 */
const days = (n: number) => (n === 0 ? 'today' : `${n}d`)
const ageTone = (n: number) => (n >= 10 ? 'bad' : n >= 5 ? 'warn' : '')

/** Important Teams messages, one click from the chat itself. Not shown when nothing is waiting. */
const teamsCard = (): string => { const a = chats().filter((c) => c.unread && isImportant(c)).sort((x, y) => y.score - x.score || y.at - x.at).slice(0, 4); return a.length ? `<section class="hteams"><header><h3><i>${li('users', 15)}</i>Teams needs you<span>${a.length}</span></h3><button class="hall" data-hubtab="teams">All chats${li('chevron', 13)}</button></header><div>${a.map((c) => `<button class="hbtm" data-tchat="${esc(c.id)}" title="Open this chat in Teams"><b>${esc(c.name)}</b><span>${esc(c.text)}</span><small>${esc(c.why.join(' · '))}</small></button>`).join('')}</div></section>` : '' }
const html = (o: OrgSnapshot, day: Day | null): string => {
  const me = o.members.find((m) => m.name === o.me), first = (o.me ?? '').split(' ')[0] || 'there', hr = new Date().getHours()
  const part = hr < 12 ? 'morning' : hr < 17 ? 'afternoon' : 'evening'
  const who = (id: string) => o.members.find((m) => m.id === id)?.name ?? '?'
  const queue = o.prs.filter((p) => p.needsMe).sort((a, b) => b.ageDays - a.ageDays), blocked = blockedPRs(o), ready = o.prs.filter((p) => p.status === 'healthy')
  const tickets = myItems().slice().sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (a.priority ?? 9) - (b.priority ?? 9)), todo = tickets.filter(isOpen).length
  const waiting = needsYou(o).filter((r) => r.kind === 'terminal').length, next = queue[0], mine = blocked.find((r) => o.prs.find((p) => p.id === r.id)?.authorId === me?.id)

  // the one thing to start with: your own blocked PR beats the oldest review, which beats a ticket
  const start = mine ? { ic: 'alert', tone: 'bad', tag: 'Your PR is blocked', title: mine.title, sub: mine.sub, k: 'pr', id: mine.id }
    : next ? { ic: 'eye', tone: 'warn', tag: 'Oldest review waiting on you', title: `#${next.id} ${next.title}`, sub: `${who(next.authorId)} · open ${days(next.ageDays)}`, k: 'pr', id: next.id }
      : null
  const stat = (n: number, label: string, sub: string, ic: string, tone: string, go: string, i: number) => `<button class="hs ${n ? tone : ''}" data-go="${go}" style="--i:${i}"><i>${li(ic, 18)}</i><b>${n}</b><span>${label}</span><small>${sub}</small></button>`
  const head = (title: string, ic: string, count: number | string, go: string, label: string) => `<header><h3><i>${li(ic, 15)}</i>${title}<span>${count}</span></h3><button class="hall" data-go="${go}">${label}${li('chevron', 13)}</button></header>`
  const empty = (ic: string, text: string) => `<p class="hnone">${li(ic, 20)}<span>${text}</span></p>`
  const prRow = (p: PullRequest) => `<li><button class="hrow" data-k="pr" data-id="${esc(p.id)}">${avatar(who(p.authorId), 32)}<span><b>${esc(p.title)}</b><small>#${esc(p.id)} · ${esc(who(p.authorId))} · ${esc(p.repo.replace('motadata-itsm-', ''))}</small></span>${p.status === 'blocked' ? '<u class="bad">blocked</u>' : ''}<u class="${ageTone(p.ageDays)}">${days(p.ageDays)}</u></button></li>`

  // my day: how much of the plan is done
  const lines = (day?.items ?? []).filter((i) => i.status !== 'dropped'), planned = lines.reduce((s, i) => s + i.h, 0), done = lines.filter((i) => i.status === 'done'), doneH = done.reduce((s, i) => s + (i.act ?? i.h), 0)
  const pct = planned ? Math.min(100, Math.round((doneH / Math.max(planned, 0.01)) * 100)) : 0
  const myDay = lines.length
    ? `<div class="hday"><div class="hring" style="--p:${pct}" role="img" aria-label="${pct}% of your plan done"><b>${pct}%</b><small>done</small></div><div><p><b>${fmt(doneH)}</b> of ${fmt(planned)} planned</p><p>${done.length} of ${lines.length} tasks · ${planned > WORKDAY ? `<em class="warn">${fmt(planned - WORKDAY)} over ${WORKDAY}h</em>` : `${fmt(Math.max(0, WORKDAY - planned))} free`}</p>${day?.goal ? `<p class="hgoal">${esc(day.goal)}</p>` : ''}</div></div>
      <ul>${lines.slice().sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')).slice(0, 5).map((i) => `<li><button class="htask ${i.status}" data-go="view:day"><i>${li(i.status === 'done' ? 'check-circle' : i.status === 'doing' ? 'play-circle' : 'clock', 15)}</i><span>${esc(i.title)}</span><em>${fmt(i.act ?? i.h)}</em></button></li>`).join('')}</ul>`
    : `<div class="hblank">${li('calendar', 26)}<b>Your day is not planned yet</b><span>Tell me about it in plain words and I will set it up.</span><button class="hbtn pri" data-act="plan">Plan my day</button></div>`

  const team = o.members.map((m) => ({ m, prs: o.prs.filter((p) => p.authorId === m.id).length, owes: owedPRs(o, m).length, bl: o.prs.filter((p) => p.authorId === m.id && p.status === 'blocked').length })).sort((a, b) => b.bl - a.bl || b.owes - a.owes)

  return `<section class="hero">
      <div class="hwho">${avatar(o.me ?? '?', 58, me?.presence)}<div><small>${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</small><h2>Good ${part}, ${esc(first)}</h2><p>${esc(headline(o))}</p></div></div>
      <div class="hacts"><button class="hbtn pri" data-act="plan">${li('calendar', 15)}Plan my day</button><button class="hbtn" data-act="log">${li('check-circle', 15)}Log work</button><button class="hbtn" data-act="ask">${li('message', 15)}Ask Cortex</button><button class="hbtn" data-act="brief">${li('sparkles', 15)}Morning brief</button></div>
      ${start ? `<button class="hstart ${start.tone}" data-k="${start.k}" data-id="${esc(start.id)}"><i>${li(start.ic, 18)}</i><span><small>${start.tag}</small><b>${esc(start.title)}</b><em>${esc(start.sub)}</em></span><u>Open${li('chevron', 14)}</u></button>` : `<div class="hstart ok"><i>${li('check-circle', 18)}</i><span><small>All clear</small><b>Nothing is waiting on you.</b></span></div>`}
    </section>
    <nav class="hstats" aria-label="Summary">
      ${stat(queue.length, 'Reviews for you', queue[0] ? `oldest ${days(queue[0].ageDays)}` : 'all caught up', 'eye', 'warn', 'view:cockpit', 0)}
      ${stat(blocked.length, 'Blocked PRs', blocked.length ? 'conflicts, CI or rejected' : 'nothing stuck', 'alert', 'bad', 'ask:who is blocked', 1)}
      ${stat(ready.length, 'Ready to merge', 'approved', 'check-circle', 'ok', 'view:cockpit', 2)}
      ${stat(todo, 'Tickets to start', `${tickets.length} assigned to you`, 'inbox', 'info', 'view:triage', 3)}
      ${stat(waiting, 'Terminals waiting', `${o.terminals.filter((t) => t.state === 'working').length} working`, 'term', 'warn', 'view:terminals', 4)}
    </nav>
    ${limitsCard()}
    ${teamsCard()}
    <div class="hgrid">
      <section class="hcard w7">${head('Review queue', 'eye', queue.length, 'view:cockpit', 'All PRs')}${queue.length ? `<ul>${queue.slice(0, 6).map(prRow).join('')}</ul>` : empty('check-circle', 'No review is waiting on you.')}</section>
      <section class="hcard w5">${head('My day', 'calendar', lines.length, 'view:day', 'Open My Day')}${day ? myDay : pload('Reading your day…', 'sm')}</section>
      <section class="hcard w5">${head('Blocked', 'alert', blocked.length, 'ask:who is blocked', 'Why')}${blocked.length ? `<ul>${blocked.slice(0, 5).map((r) => `<li><button class="hrow" data-k="pr" data-id="${esc(r.id)}"><i class="hdot bad"></i><span><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span></button></li>`).join('')}</ul>` : empty('check-circle', 'No pull request is blocked.')}</section>
      <section class="hcard w7">${head('Your tickets', 'items', tickets.length, 'view:triage', 'Open Triage')}${tickets.length ? `<ul>${tickets.slice(0, 5).map((x) => `<li><button class="hrow" data-go="view:triage"><i class="hico ${/bug/i.test(x.type) ? 'bad' : ''}">${li(/bug/i.test(x.type) ? 'alert' : 'items', 15)}</i><span><b>${esc(x.title)}</b><small>#${esc(x.id)} · ${esc(x.type)} · ${esc(x.state)}</small></span>${x.priority ? `<u class="${x.priority <= 1 ? 'bad' : x.priority === 2 ? 'warn' : ''}">P${x.priority}</u>` : ''}</button></li>`).join('')}</ul>` : empty('inbox', 'No tickets loaded from TFS yet.')}</section>
      <section class="hcard w12">${head('Team', 'user', team.length, 'view:people', 'Open People')}<div class="hteam">${team.map(({ m, prs, owes, bl }) => `<button class="hman" data-k="member" data-id="${esc(m.id)}">${avatar(m.name, 44, m.presence)}<b>${esc(m.name)}</b><small>${esc(presenceText(o, m.presence))}</small><span><i><b>${prs}</b>PRs</i><i class="${owes >= 3 ? 'warn' : ''}"><b>${owes}</b>to review</i><i class="${bl ? 'bad' : ''}"><b>${bl}</b>blocked</i></span></button>`).join('')}</div></section>
    </div>`
}

register({
  id: 'lean', name: 'Home', icon: 'grid', particleShape: null, own3d: true, fallback: true, minGPU: 0, supportsMobile: true, roles: ['admin', 'lead', 'member', 'viewer'],
  mount({ root }) {
    const el = h('div', 'lean enter'); root.appendChild(el)
    let day: Day | null = null, gone = false
    const draw = () => { if (gone) return; const o = store.get('org'), top = el.scrollTop; patch(el, o ? `<div class="hwrap">${html(o, day)}</div>` : pload('Getting things ready…', 'lg', { fill: true })); el.scrollTop = top }
    const loadDay = async () => { day = await getDay(ymd(new Date())); draw() }
    el.addEventListener('click', (e) => {
      const tc = (e.target as HTMLElement).closest<HTMLElement>('[data-tchat]'); if (tc) return void openChat(tc.dataset.tchat!)
      const b = (e.target as HTMLElement).closest<HTMLElement>('button'); if (!b) return
      const d = b.dataset
      if (d.k) return openEntity(d.k as EntityKind, d.id!)
      if (d.act === 'plan' || d.act === 'log') return void dispatchEvent(new CustomEvent('cortex:log', { detail: { mode: d.act } }))
      if (d.act === 'brief') return void dispatchEvent(new CustomEvent('cortex:brief'))
      if (d.act === 'ask') { e.stopPropagation(); return document.querySelector<HTMLElement>('.isl [data-open=ask]')?.click() }
      const [kind, to] = (d.go ?? '').split(/:(.*)/)
      if (kind === 'view') dispatchEvent(new CustomEvent('cortex:view', { detail: to })); else if (kind === 'ask') dispatchEvent(new CustomEvent('cortex:ask', { detail: to }))
    })
    draw(); void loadDay()
    const settle = window.setTimeout(() => el.classList.remove('enter'), 1400) // entrance plays once, not on every refresh
    const off = store.on('org', draw), offT = onTriage(draw), offL = onLimits(draw), offTm = onTeams(draw), onDay = () => void loadDay()
    addEventListener('cortex:day', onDay)
    return { unmount() { gone = true; clearTimeout(settle); off(); offT(); offL(); offTm(); removeEventListener('cortex:day', onDay); el.remove() } }
  },
})

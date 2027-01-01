import { metrics, presenceText, presenceWhy } from './metrics'
import type { ActivityEvent, Member, OrgSnapshot, PullRequest } from './models'
import { parseRemind, type Reminder } from './memory'

/** Brief and Ask share this: plain functions over the snapshot, no network, no model. Same input gives the same answer. */
export type Kind = 'pr' | 'member' | 'terminal' | 'item' | 'team'
export interface Row { kind: Kind; id: string; title: string; sub: string; /** Opens this page instead of a panel in Cortex. */ url?: string; tone?: 'bad' | 'warn' | 'ok' | 'acc' }
export interface Section { id: string; title: string; rows: Row[]; empty: string }

const nameOf = (o: OrgSnapshot, id: string) => o.members.find((m) => m.id === id)?.name ?? '?'
const short = (s: string, n = 78) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const prRow = (o: OrgSnapshot, p: PullRequest, why: string, tone?: Row['tone']): Row => ({ kind: 'pr', id: p.id, title: `#${p.id} ${short(p.title)}`, sub: `${nameOf(o, p.authorId)} · ${why}`, tone })
const pending = (p: PullRequest) => (p.votes ?? []).filter((v) => v.vote === 0 && !v.name.includes('['))

/** Reviews a person still owes: open (not yet approved) PRs where they are a reviewer who has not voted, excluding their own. One definition used everywhere. */
export const owedPRs = (o: OrgSnapshot, m: Member): PullRequest[] => o.prs.filter((p) => p.status !== 'healthy' && p.authorId !== m.id && p.votes?.some((v) => v.name === m.name && v.vote === 0))
/** The reason for someone's status as a fact about them, with the rule in brackets. */
export function presenceFact(o: OrgSnapshot, m: Member): string {
  if (o.source !== 'bridge') return 'sample data'
  const n = owedPRs(o, m).length, wk = o.prs.filter((p) => p.authorId === m.id).length
  return m.presence === 'busy' ? `owes ${n} review${n === 1 ? '' : 's'} (busy = 4 or more)` : m.presence === 'online' ? `${wk} open PR${wk === 1 ? '' : 's'} (active = opened a PR in the last 7 days)` : m.presence === 'leave' ? 'on leave' : 'no PR opened in the last 7 days (away)'
}
export const needsYou = (o: OrgSnapshot): Row[] => [
  ...o.prs.filter((p) => p.needsMe).sort((a, b) => b.ageDays - a.ageDays).map((p) => prRow(o, p, `waiting on you ${p.ageDays}d`, p.ageDays >= 5 ? 'bad' : 'acc')),
  ...o.terminals.filter((t) => t.state === 'waiting').map((t): Row => ({ kind: 'terminal', id: t.id, title: `Terminal “${t.name ?? t.id}”`, sub: 'waiting for your answer', tone: 'warn' })),
]
export const blockedPRs = (o: OrgSnapshot): Row[] => o.prs.filter((p) => p.status === 'blocked').map((p) => prRow(o, p, p.blockReason ?? ([p.ci === 'fail' ? 'CI failed' : '', p.conflicts ? `${p.conflicts} conflicts` : ''].filter(Boolean).join(', ') || 'blocked'), 'bad'))
export const failingCI = (o: OrgSnapshot): Row[] => o.prs.filter((p) => p.ci === 'fail').map((p) => prRow(o, p, `CI failed · open ${p.ageDays}d`, 'bad'))
export const staleReviews = (o: OrgSnapshot, days = 5): Row[] => o.prs.filter((p) => p.status !== 'healthy' && p.ageDays >= days && pending(p).length).sort((a, b) => b.ageDays - a.ageDays).slice(0, 12)
  .map((p) => prRow(o, p, `open ${p.ageDays}d · waiting on ${pending(p).slice(0, 2).map((v) => v.name.split(' ')[0]).join(', ')}${pending(p).length > 2 ? ` +${pending(p).length - 2}` : ''}`, 'warn'))
export const readyToMerge = (o: OrgSnapshot): Row[] => o.prs.filter((p) => p.status === 'healthy').map((p) => prRow(o, p, 'approved, ready', 'ok'))
export const teamRank = (o: OrgSnapshot): Row[] => metrics(o).teams.map((t, i) => ({ t, team: o.teams[i]! })).sort((a, b) => a.t.health - b.t.health)
  .map(({ t, team }): Row => ({ kind: 'team', id: team.id, title: `${team.name}: ${Math.round(t.health * 100)}% healthy`, sub: `${t.openPRs} PRs · ${t.blocked} blocked · ${t.online}/${t.members} online`, tone: t.health < 0.6 ? 'bad' : t.health < 0.85 ? 'warn' : 'ok' }))
export const overloaded = (o: OrgSnapshot): Row[] => o.members.map((m) => ({ m, n: owedPRs(o, m).length }))
  .filter((x) => x.n >= 4).sort((a, b) => b.n - a.n).slice(0, 6).map(({ m, n }): Row => ({ kind: 'member', id: m.id, title: m.name, sub: `owes ${n} reviews`, tone: 'warn' }))

export function sinceLast(events: ActivityEvent[], o: OrgSnapshot): Row[] {
  return events.slice(0, 6).map((e): Row => ({ kind: e.targetId && o.prs.some((p) => p.id === e.targetId) ? 'pr' : 'member', id: e.targetId && o.prs.some((p) => p.id === e.targetId) ? e.targetId : (e.actorId ?? ''), title: e.text, sub: new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })).filter((r) => r.id)
}

export function briefSections(o: OrgSnapshot, events: ActivityEvent[] = []): Section[] {
  return [
    { id: 'needs', title: 'Needs you', rows: needsYou(o), empty: 'Nothing is waiting on you.' },
    { id: 'blocked', title: 'Blocked', rows: blockedPRs(o), empty: 'No blocked PRs.' },
    { id: 'owner', title: 'Needs an owner', rows: needsOwner(o).slice(0, 8), empty: 'Everything has an owner.' },
    { id: 'stale', title: 'Open 5+ days and still waiting on reviewers', rows: staleReviews(o), empty: 'No PR has been waiting that long.' },
    { id: 'ready', title: 'Ready to merge', rows: readyToMerge(o).slice(0, 6), empty: 'Nothing approved and waiting.' },
    { id: 'teams', title: 'Team health (worst first)', rows: teamRank(o), empty: 'No teams.' },
    ...(overloaded(o).length ? [{ id: 'load', title: 'Review overload', rows: overloaded(o), empty: '' }] : []),
    { id: 'live', title: 'Just happened', rows: sinceLast(events, o), empty: 'No live events since you opened Cortex.' },
  ]
}

/** One-paragraph headline, written to be spoken. */
export function headline(o: OrgSnapshot): string {
  const m = metrics(o), bl = blockedPRs(o).length, fc = failingCI(o).length, me = needsYou(o).filter((r) => r.kind === 'pr').length, term = o.terminals.filter((t) => t.state === 'waiting').length
  const parts = [me ? `${me} pull request${me === 1 ? '' : 's'} ${me === 1 ? 'is' : 'are'} waiting on your review` : 'Nothing is waiting on your review',
    bl ? `${bl} ${bl === 1 ? 'is' : 'are'} blocked${fc ? `, ${fc} with failing CI` : ''}` : 'nothing is blocked', term ? `${term} terminal${term === 1 ? '' : 's'} ${term === 1 ? 'is' : 'are'} waiting for you` : '']
  const stale = staleReviews(o).length
  return `${parts.filter(Boolean).join('; ')}.${stale ? ` ${stale} PR${stale === 1 ? ' has' : 's have'} been open five days or more with reviewers still pending.` : ''} ${m.mergedToday} approved and ready to merge. ${m.online} of ${o.members.filter((x) => !x.noPr).length} people are active${o.source === 'bridge' ? ' (opened a PR this week)' : ''}.`
}
export function briefText(o: OrgSnapshot, secs: Section[]): string {
  return `${headline(o)}\n\n` + secs.filter((s) => s.rows.length).map((s) => `${s.title}\n${s.rows.map((r) => `- ${r.title} (${r.sub})`).join('\n')}`).join('\n\n')
}

/** Status at a glance for one thing. Label / value pairs. */
export function entityBrief(o: OrgSnapshot, kind: Kind, id: string): [string, string][] {
  if (kind === 'pr') {
    const p = o.prs.find((x) => x.id === id); if (!p) return []
    const pend = pending(p), appr = (p.votes ?? []).filter((v) => v.vote >= 5 && !v.name.includes('['))
    return [['State', p.status === 'healthy' ? 'Approved, ready to merge' : p.status === 'blocked' ? 'Blocked' : 'In review'],
      ['Blocker', p.blockReason ?? 'None'], ['Open threads', `${p.threadsActive ?? 0} of ${p.threadsTotal ?? 0}`],
      ['Reviewers', `${appr.length} approved, ${pend.length} waiting${pend.length ? ': ' + pend.slice(0, 3).map((v) => v.name.split(' ')[0]).join(', ') : ''}`], ['Age', `${p.ageDays} days${p.behind ? `, ${p.behind} commits behind ${p.target ?? 'target'}` : ''}`],
      ['Next step', p.status === 'blocked' ? (p.ci === 'fail' ? `Ask ${nameOf(o, p.authorId).split(' ')[0]} to fix CI` : 'Resolve the conflicts') : pend.length ? `Nudge ${pend[0]!.name.split(' ')[0]}` : 'Merge it']]
  }
  if (kind === 'member') {
    const m = o.members.find((x) => x.id === id); if (!m) return []
    const mine = o.prs.filter((p) => p.authorId === id), owes = owedPRs(o, m), blocked = mine.filter((p) => p.status === 'blocked')
    return [['Activity', m.presence === 'leave' ? 'on leave (Keka)' : `${presenceText(o, m.presence)}: ${presenceWhy(o, m.presence)}`], ['Authoring', `${mine.length} open PR${mine.length === 1 ? '' : 's'}${blocked.length ? `, ${blocked.length} blocked` : ''}`],
      ['Owes reviews', String(owes.length)], ['Oldest open', mine.length ? `#${[...mine].sort((a, b) => b.ageDays - a.ageDays)[0]!.id}, ${Math.max(...mine.map((p) => p.ageDays))} days` : 'none'],
      ['Suggested', blocked.length ? `Ask about #${blocked[0]!.id}` : owes.length >= 4 ? 'Offload some reviews' : 'No action needed']]
  }
  if (kind === 'team') {
    const t = o.teams.find((x) => x.id === id), tm = metrics(o).teams[o.teams.findIndex((x) => x.id === id)]; if (!t || !tm) return []
    return [['Health', `${Math.round(tm.health * 100)}%`], ['People', `${tm.online} of ${tm.members} active`], ['Open PRs', String(tm.openPRs)], ['Blocked', String(tm.blocked)], ['Failing CI', String(tm.failedCI)]]
  }
  if (kind === 'item') {
    const it = o.items.find((x) => x.id === id); if (!it) return []
    const prs = o.prs.filter((p) => p.workItemId === id), ts = o.terminals.filter((t) => t.workItemId === id)
    return [['State', it.state === '—' ? 'unknown (needs TFS token)' : it.state], ['Owner', it.assigneeId ? nameOf(o, it.assigneeId) : 'unassigned'], ['PRs', prs.length ? prs.map((p) => `#${p.id} ${p.status}`).join(', ') : 'none'], ['Terminals', ts.length ? ts.map((t) => `${t.name ?? t.id}: ${t.state}`).join(', ') : 'none']]
  }
  const t = o.terminals.find((x) => x.id === id); if (!t) return []
  return [['State', t.state], ['Repo', t.repo], ['Work item', t.workItemId ?? 'none']]
}

// ---- Ask: small intent parser. Honest about what it is: keyword rules over your own data. ----
export const findMember = (o: OrgSnapshot, q: string): Member | undefined => {
  const s = q.toLowerCase().trim(); if (!s) return undefined
  return o.members.find((m) => m.name.toLowerCase() === s) ?? o.members.find((m) => m.name.toLowerCase().split(' ').includes(s)) ?? o.members.find((m) => m.name.toLowerCase().includes(s))
}
export const findTeam = (o: OrgSnapshot, q: string) => { const s = q.toLowerCase().trim(); return s ? o.teams.find((t) => t.name.toLowerCase().includes(s)) : undefined }

/** An action the AI suggested. Nothing happens until the lead presses Approve; plan, note and remind stay in this app; log also sends the entry to Cadence, as the Log box always does; test opens a Claude terminal that runs a project's tests. */
export interface Proposal { type: 'plan' | 'log' | 'note' | 'remind' | 'test'; text: string; state?: 'working' | 'done' | 'failed' | 'dismissed' | 'undone'; ref?: string }
export type Answer =
  | { kind: 'text'; text: string; pending?: boolean; src?: string; acts?: Proposal[]; /** The rules did not recognise the question: only the AI can answer it. */ unknown?: boolean }
  | { kind: 'sections'; text: string; sections: Section[]; src?: string }
  | { kind: 'status'; text: string; target: { kind: Kind; id: string }; pairs: [string, string][] }
  | { kind: 'go'; text: string; view: string }
  | { kind: 'open'; text: string; target: { kind: Kind; id: string } }
  | { kind: 'workspace'; text: string; id: string }
  | { kind: 'draft'; text: string; to: string; message: string; about: { kind: Kind; id: string } }
  | { kind: 'review'; text: string; prId: string }
  | { kind: 'plan'; text: string; plan: PlanItem[] }
  | { kind: 'tmsg'; text: string; to: { id: string; name: string; direct: boolean }[]; message: string; /** Sure enough of the person to send after a countdown. */ sure?: boolean; /** When the countdown ends. */ until?: number; state?: 'fixing' | 'wait' | 'sending' | 'sent' | 'failed'; note?: string }
  | { kind: 'job'; text: string; ids: string[] }
  | { kind: 'remember'; text: string; note: string; idea?: boolean }
  | { kind: 'remind'; text: string; reminder: Reminder }
  | { kind: 'notes'; text: string }
  | { kind: 'forgetall'; text: string }
  | { kind: 'help'; text: string }

export const SUGGESTIONS = ['Brief me', 'What needs me?', 'Who is blocked?', 'Who needs an owner?', 'Align the work', 'Post to the channel', 'Open 5+ days', 'Failing CI', 'Team health', 'Show the office', 'Help']

export function answer(o: OrgSnapshot, input: string, events: ActivityEvent[] = []): Answer {
  const raw = input.trim(), low = raw.toLowerCase().replace(/[?!.]+$/g, ''), sec = (title: string, rows: Row[], empty: string, text: string): Answer => ({ kind: 'sections', text, sections: [{ id: 'a', title, rows, empty }] })
  if (!low) return { kind: 'text', text: 'Ask for a brief, a status, or tell me what to do. Try “what needs me?”.' }
  const num = low.match(/#?\b(\d{3,6})\b/)?.[1]
  // Mira-style: notes, reminders, help, owners and workload
  let mm: RegExpExecArray | null
  if ((mm = /^(?:please )?(?:remember|make a note|note)(?: that)?\s+([\s\S]{3,})$/i.exec(raw))) return { kind: 'remember', text: 'Got it. It is in Notes and reminders, in the notch.', note: mm[1]!.trim() }
  if (/^remind(?: me)?\b/i.test(raw)) { const r = parseRemind(raw); return r ? { kind: 'remind', text: `I will remind you ${new Date(r.at).toDateString() === new Date().toDateString() ? '' : 'on ' + new Date(r.at).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }) + ' '}at ${new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: ${r.t}.`, reminder: r } : { kind: 'text', text: 'Try “remind me in 30 minutes to check PR 442” or “remind me at 4:30pm to call Dev”.' } }
  if (/\b(what do you remember|my notes|my reminders|show (my )?(notes|reminders)|what are you holding)\b/.test(low)) return { kind: 'notes', text: 'Here is what I am holding.' }
  if (/^forget (all|everything)\b/.test(low)) return { kind: 'forgetall', text: 'Done. I forgot your notes.' }
  if (/^(help|what can you do|commands)\b/.test(low)) return { kind: 'help', text: 'I can brief you, say what is blocked or stuck, show the status of a person, PR, work item or team, suggest who should own unassigned work and who is overloaded, draft a message to a teammate, set up a Claude review, remember notes, set reminders and open any screen. Anything that sends or changes something asks you first.' }
  if (/\b(channel|teams post|post to (the )?team|message (the )?team|nudge (everyone|all|the team)|ping (everyone|all|the team)|tag (people|everyone|the team))\b/.test(low)) {
    const rows = o.members.map((m) => ({ m, l: owedPRs(o, m) })).filter((x) => x.l.length).sort((a, b) => b.l.length - a.l.length).slice(0, 12)
    if (!rows.length) return { kind: 'text', text: 'Nobody owes a review right now, so there is nothing to post to the channel.' }
    const msg = `Review check: these PRs are waiting on a review.\n\n${rows.map(({ m, l }) => `@${m.name}: ${l.slice(0, 4).map((p) => `#${p.id} ${p.title.slice(0, 48)} (${p.ageDays}d${p.status === 'blocked' ? ', blocked' : ''})`).join('; ')}${l.length > 4 ? `; +${l.length - 4} more` : ''}`).join('\n')}\n\nPlease pick one up today, or reply here if you cannot.`
    return { kind: 'draft', text: `A channel post for ${rows.length} people with pending reviews. Copy it and paste it into the Teams channel; type each @name there so Teams tags them. Nothing is sent from here.`, to: 'Teams channel', message: msg, about: { kind: 'pr', id: rows[0]!.l[0]!.id } }
  }
  if (/\b(align|balance|rebalance|workload|capacity|who is free|who'?s free|unassigned|needs? (an )?owner|no owner|assign)\b/.test(low)) {
    const plan = alignPlan(o), own = needsOwner(o)
    return plan.length ? { kind: 'plan', text: `${own.length} thing${own.length === 1 ? ' has' : 's have'} no owner. Here is a suggested plan. Nothing changes until you press a Message button.`, plan } : sec('Needs an owner', own, 'Everything has an owner.', 'Everything has an owner and nobody is overloaded.')
  }
  // views
  const go = low.match(/^(?:show|open|go to|switch to|take me to)(?: the)? (brain|office|board|people|map|pull requests|prs)\b/)
  if (go) { const v = ({ brain: 'brain', office: 'office', board: 'cockpit', prs: 'cockpit', 'pull requests': 'cockpit', people: 'people', map: 'people' } as Record<string, string>)[go[1]!]!; return { kind: 'go', text: `Opening ${go[1]}.`, view: v } }
  // draft a message
  const ask = low.match(/^(?:ask|ping|nudge|message|tell)\s+(.+?)(?:\s+(?:for|about|on|to)\s+(.*))?$/)
  if (ask) {
    const who = findMember(o, ask[1]!); if (who) {
      const pr = num ? o.prs.find((p) => p.id === num) : undefined, it = num && !pr ? o.items.find((i) => i.id === num) : undefined
      const about = pr ? `PR #${pr.id} (${short(pr.title, 60)})` : it ? `${it.id} (${short(it.title, 60)})` : ask[2]?.replace(/^status\s*(?:on|of)?\s*/, '') || 'your current work'
      return { kind: 'draft', text: `Here is a message for ${who.name}. Press Send on Teams when it looks right.`, to: who.name, message: `Hi ${who.name.split(' ')[0]}, could you share a quick status update on ${about}? Anything blocking you? Thanks!`, about: pr ? { kind: 'pr', id: pr.id } : it ? { kind: 'item', id: it.id } : { kind: 'member', id: who.id } }
    }
  }
  if (/\b(brief|catch me up|summary|summar|what'?s (up|going on|new)|good (morning|afternoon|evening)|^hello$|^hi$)\b/.test(low)) return { kind: 'sections', text: headline(o), sections: briefSections(o, events).slice(0, 4) }
  if (/\b(needs?|waiting on me|my review|on me|first)\b/.test(low) && !/\bblocked\b/.test(low)) return sec('Needs you', needsYou(o), 'Nothing is waiting on you.', needsYou(o).length ? `${needsYou(o).length} thing${needsYou(o).length === 1 ? '' : 's'} need you.` : 'Nothing is waiting on you.')
  if (/\bblock/.test(low)) { const r = blockedPRs(o); return sec('Blocked', r, 'No blocked PRs.', r.length ? `${r.length} PR${r.length === 1 ? ' is' : 's are'} blocked.` : 'Nothing is blocked.') }
  if (/\b(stuck|stale|old|slow|overdue|waiting)\b/.test(low)) { const r = staleReviews(o); return sec('Stuck in review', r, 'None.', r.length ? `${r.length} PR${r.length === 1 ? ' has' : 's have'} waited 5+ days.` : 'No PR has waited 5+ days.') }
  if (/\b(ci|build|pipeline|fail)/.test(low)) { const r = failingCI(o); return sec('Failing CI', r, 'None.', r.length ? `${r.length} PR${r.length === 1 ? ' has' : 's have'} failing CI.` : 'CI is green on every open PR.') }
  if (/\b(online|active|available|who is (in|around))\b/.test(low)) { const r = o.members.filter((m) => m.presence === 'online' || m.presence === 'busy').map((m): Row => ({ kind: 'member', id: m.id, title: m.name, sub: `${o.teams.find((t) => t.id === m.teamId)?.name ?? ''} · ${presenceWhy(o, m.presence)}`, tone: 'ok' })); return sec('Active people', r, 'Nobody opened a PR this week.', `${r.length} of ${o.members.length} people are active. There is no live presence feed, so this means they opened a PR in the last 7 days.`) }
  if (/\b(ready|merge|approved)\b/.test(low)) { const r = readyToMerge(o); return sec('Ready to merge', r, 'None.', `${r.length} approved.`) }
  if (/\b(team|health|teams)\b/.test(low) && !findTeam(o, low.replace(/\b(team|health|status|of|the)\b/g, ''))) return sec('Team health', teamRank(o), 'No teams.', 'Teams, worst first.')
  if (/\b(overload|busiest|most reviews)\b/.test(low)) { const r = overloaded(o); return sec('Review overload', r, 'Nobody owes 4+ reviews.', r.length ? 'These people owe the most reviews.' : 'Nobody owes 4+ reviews.') }
  // review a PR with Claude
  const rv = low.match(/\breview\b.*?(\d{3,6})/); if (rv && o.prs.some((p) => p.id === rv[1])) return { kind: 'review', text: `I can set up a Claude review of #${rv[1]}. You confirm it first.`, prId: rv[1]! }
  // status / open
  if (num) {
    const pr = o.prs.find((p) => p.id === num); if (pr) return { kind: 'status', text: `PR #${pr.id}: ${short(pr.title, 70)}`, target: { kind: 'pr', id: pr.id }, pairs: entityBrief(o, 'pr', pr.id) }
    const it = o.items.find((i) => i.id === num); if (it) return { kind: 'status', text: `${it.id}: ${short(it.title, 70)}`, target: { kind: 'item', id: it.id }, pairs: entityBrief(o, 'item', it.id) }
  }
  const stripped = low.replace(/^(?:status|how is|how's|what about|what is|show|open|who is|about|workspace|laptop)\b(?: of| for| on)?/g, '').replace(/\b(status|workspace|laptop)\b/g, '').trim()
  const wsReq = /\b(workspace|laptop)\b/.test(low)
  const m = findMember(o, stripped || low); if (m) return wsReq ? { kind: 'workspace', text: `Opening ${m.name}'s laptop.`, id: m.id } : { kind: 'status', text: `${m.name}: ${o.teams.find((t) => t.id === m.teamId)?.name ?? ''}`, target: { kind: 'member', id: m.id }, pairs: entityBrief(o, 'member', m.id) }
  const t = findTeam(o, stripped || low); if (t) return { kind: 'status', text: `${t.name} team`, target: { kind: 'team', id: t.id }, pairs: entityBrief(o, 'team', t.id) }
  return { kind: 'text', unknown: true, text: 'I answer from your Azure, terminal and team data using simple rules, and I did not recognise that. Try: “brief me”, “who is blocked”, “status of Adarsh”, “status of 50997”, “ask Dev for status on 442”, “review 442”, or “show the office”.' }
}

// ---- Brain: what each dot and arc means ----
export interface Hot { id: string; name: string; reason: string; blocked: number; owes: number; tone: 'bad' | 'warn' }
/** People who need your eye first: blocked PRs they wrote, or a pile of reviews they owe. */
export function hotPeople(o: OrgSnapshot, n = 6): Hot[] {
  return o.members.map((m) => {
    const blocked = o.prs.filter((p) => p.authorId === m.id && p.status === 'blocked'), owes = owedPRs(o, m)
    const bits = [blocked.length ? `${blocked.length} blocked PR${blocked.length === 1 ? '' : 's'}${blocked[0]?.blockReason ? ` (${blocked[0].blockReason})` : ''}` : '', owes.length >= 3 ? `owes ${owes.length} reviews` : ''].filter(Boolean)
    return { id: m.id, name: m.name, reason: bits.join(', '), blocked: blocked.length, owes: owes.length, tone: (blocked.length ? 'bad' : 'warn') as Hot['tone'], score: blocked.length * 3 + (owes.length >= 3 ? owes.length : 0) }
  }).filter((x) => x.reason).sort((a, b) => b.score - a.score).slice(0, n).map(({ score: _s, ...h }) => h)
}
export interface Link { a: string; b: string; tone: 'bad' | 'warn'; n: number }
/** One arc per author -> reviewer who has not voted yet on a PR still in play. Red when that PR is blocked. */
export function reviewLinks(o: OrgSnapshot, max = 70): Link[] {
  const byName = new Map(o.members.map((m) => [m.name, m.id])), acc = new Map<string, Link>()
  o.prs.filter((p) => p.status !== 'healthy').forEach((p) => pending(p).forEach((v) => {
    const b = byName.get(v.name); if (!b || b === p.authorId) return
    const k = p.authorId + '>' + b, cur = acc.get(k) ?? { a: p.authorId, b, tone: 'warn' as const, n: 0 }
    cur.n++; if (p.status === 'blocked') cur.tone = 'bad'; acc.set(k, cur)
  }))
  return [...acc.values()].sort((x, y) => (y.tone === 'bad' ? 1 : 0) - (x.tone === 'bad' ? 1 : 0) || y.n - x.n).slice(0, max)
}

// ---- Mira parity: owners, balance, delegation ----
/** Things nobody owns yet: work items with no assignee, PRs with no human reviewer, PRs open 3+ days that no reviewer has touched. */
export function needsOwner(o: OrgSnapshot): Row[] {
  const rows: Row[] = []
  o.items.filter((i) => !i.assigneeId).forEach((i) => rows.push({ kind: 'item', id: i.id, title: `${i.id} ${short(i.title)}`, sub: 'no owner yet', tone: 'warn' }))
  o.prs.filter((p) => p.status !== 'healthy').forEach((p) => {
    const human = (p.votes ?? []).filter((v) => !v.name.includes('[')), untouched = human.length > 0 && human.every((v) => v.vote === 0)
    if (!human.length) rows.push(prRow(o, p, 'no reviewers added', 'bad'))
    else if (untouched && p.ageDays >= 3) rows.push(prRow(o, p, `nobody has started reviewing · ${p.ageDays}d`, 'warn'))
  })
  return rows
}
export interface PlanItem { id: string; text: string; to: string; message: string; target: { kind: Kind; id: string } }
const owedCount = (o: OrgSnapshot, m: Member) => owedPRs(o, m).length
/** Suggestions to even out the load. Nothing is changed: each one is a message you can copy and send. */
export function alignPlan(o: OrgSnapshot): PlanItem[] {
  const plan: PlanItem[] = [], load = new Map(o.members.map((m) => [m.id, owedCount(o, m)]))
  const pickFor = (p: PullRequest) => { const author = o.members.find((m) => m.id === p.authorId), have = new Set((p.votes ?? []).map((v) => v.name)); return o.members.filter((m) => !m.noPr && m.id !== p.authorId && !have.has(m.name) && m.presence !== 'leave').sort((a, b) => ((a.teamId === author?.teamId ? 0 : 1) - (b.teamId === author?.teamId ? 0 : 1)) || (load.get(a.id)! - load.get(b.id)!))[0] }
  // 1) people with a pile of reviews: hand the oldest extras to someone lighter
  o.members.filter((m) => (load.get(m.id) ?? 0) >= 4).forEach((m) => {
    owedPRs(o, m).sort((a, b) => b.ageDays - a.ageDays).slice(0, 2).forEach((p) => {
      const to = pickFor(p); if (!to) return; load.set(to.id, (load.get(to.id) ?? 0) + 1)
      plan.push({ id: `mv${p.id}`, text: `Ask ${to.name} to take over the review of #${p.id} from ${m.name} (who owes ${owedCount(o, m)})`, to: to.name, message: `Hi ${to.name.split(' ')[0]}, could you take the review of PR #${p.id} (${short(p.title, 60)})? ${m.name.split(' ')[0]} has a lot queued.${p.url ? ' ' + p.url : ''} Thanks!`, target: { kind: 'pr', id: p.id } })
    })
  })
  // 2) PRs with nobody on them
  o.prs.filter((p) => p.status !== 'healthy' && !(p.votes ?? []).some((v) => !v.name.includes('['))).forEach((p) => { const to = pickFor(p); if (to) plan.push({ id: `as${p.id}`, text: `Assign ${to.name} as reviewer of #${p.id}`, to: to.name, message: `Hi ${to.name.split(' ')[0]}, could you review PR #${p.id} (${short(p.title, 60)})? It has no reviewer yet.${p.url ? ' ' + p.url : ''} Thanks!`, target: { kind: 'pr', id: p.id } }) })
  // 3) work items with no owner
  o.items.filter((i) => !i.assigneeId).forEach((i) => { const to = o.members.filter((m) => !m.noPr && m.presence !== 'leave').sort((a, b) => a.loadH - b.loadH)[0]; if (to) plan.push({ id: `wi${i.id}`, text: `Give ${i.id} to ${to.name} (lightest load)`, to: to.name, message: `Hi ${to.name.split(' ')[0]}, can you pick up ${i.id} (${short(i.title, 60)})?`, target: { kind: 'item', id: i.id } }) })
  return plan.slice(0, 10)
}

/** Work items connected to a person: assigned to them, or linked from a PR they wrote or owe a review on. One definition for every view. */
export interface PersonItem { id: string; title: string; state: string; blocked: boolean; via: string }
export function itemsOf(o: OrgSnapshot, m: Member): PersonItem[] {
  const out = new Map<string, PersonItem>(), known = new Map(o.items.map((i) => [i.id, i]))
  o.items.filter((i) => i.assigneeId === m.id).forEach((i) => out.set(i.id, { id: i.id, title: i.title, state: i.state, blocked: i.blocked, via: 'assigned to them' }))
  const add = (p: PullRequest, via: string) => { if (!p.workItemId || out.has(p.workItemId)) return; const i = known.get(p.workItemId); out.set(p.workItemId, { id: p.workItemId, title: i?.title ?? p.title, state: i?.state ?? '—', blocked: !!i?.blocked, via: `${via} #${p.id}` }) }
  o.prs.filter((p) => p.authorId === m.id).forEach((p) => add(p, 'on their PR'))
  owedPRs(o, m).forEach((p) => add(p, 'on a PR they review'))
  return [...out.values()]
}

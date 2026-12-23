import { aosAll, aosIsLive, aosKnown, aosNewest, aosOf, loadAos, stageText, type AosTask } from './aos'
import { findMember, type Answer, type Row, type Section } from './intel'
import { myItems } from './triage'
import type { OrgSnapshot } from './models'

/** "Get the list of 8.7.10 items running, done, in arch review": tickets of a fix version (TFS) beside their Agent OS stage. Plain rules over the two sources, so the counts are exact. */
interface Ticket { id: string; title: string; type?: string; state?: string; assignee?: string }
export interface BoardAsk { version?: string; mine?: boolean; who?: string; type?: string; /** Groups asked for; none means all of them. */ want: string[] }
type G = { id: string; title: string; has: (s: string) => boolean; tone?: Row['tone'] }
const GROUPS: G[] = [
  { id: 'review', title: 'Waiting for a review', has: (s) => /_review$/.test(s), tone: 'warn' },
  { id: 'running', title: 'Running now', has: (s) => /_running$/.test(s), tone: 'acc' },
  { id: 'backlog', title: 'In the backlog, not started', has: (s) => s === 'backlog' },
  { id: 'done', title: 'Done in Agent OS', has: (s) => s === 'done', tone: 'ok' },
]
// typed fast: "arhc", "complte" and "runing" are meant to work
const STAGES: [string, string, RegExp][] = [['pmg', 'PM', /\b(pm|pmg|product)\b/], ['feasibility', 'Requirement check', /\b(feasibility|requirement check)\b/], ['arch', 'Architect', /\b(arch|arhc|acrh|arc|architect\w*)\b/], ['dev', 'Dev', /\b(dev|development)\b/], ['critic', 'Critic', /\bcritic\b/], ['qa', 'QA', /\bqa\b/]]
const RUN = /\b(run+i?n+g?|runs)\b/, REV = /\b(rev\w{0,2}[ei]?w\w*|waiting|approval)\b/, DONE = /\b(com?pl?\w{0,3}te?d?|done|finish\w*)\b/, NOT = /\bnot (?:yet )?(?:added|in agent ?os|there)\b|\bmissing\b/, BACK = /\b(backlog|not started)\b/

export function readBoardAsk(text: string, o: OrgSnapshot): BoardAsk | null {
  const s = text.toLowerCase(), version = /(?:^|[^\d.])v?(\d{1,2}\.\d{1,3}(?:\.\d{1,3}){0,2})(?![\d.]*\d)/.exec(s)?.[1]
  if (/\b(add|fix|create|make|build|start|stop|deploy|merge|push|tell|ask|send|message|remind|why|how do|explain|summar\w*)\b/.test(s) || /\b\d{5,6}\b/.test(s) || /\b(prs?|pull requests?|branch\w*|terminals?)\b/.test(s)) return null
  const list = /\b(list|show|get|give|which|what|all|status|how many|count|my|mine)\b/.test(s), noun = /\b(i?te?i?ms?|tic?k\w*ts?|bugs?|tasks?|improvements?|work ?items?|stories|features?)\b/.test(s), os = /\bagents? ?os?\b/.test(s)
  const want: string[] = [], rest = s.replace(STAGE_WORD, (_m, st: string, how: string) => { const k = STAGES.find((x) => x[2].test(st))?.[0]; if (k) want.push(`${k}_${RUN.test(how) ? 'running' : 'review'}`); return ' ' })
  for (const [k, , r] of STAGES) if (r.test(rest)) want.push(k)
  if (RUN.test(rest)) want.push('running'); if (REV.test(rest)) want.push('review'); if (DONE.test(rest)) want.push('done'); if (NOT.test(rest)) want.push('none'); else if (BACK.test(rest)) want.push('backlog')
  if (!(version ? noun || os || want.length || /\b(list|status)\b/.test(s) : (os && (list || want.length > 0)) || (list && noun && want.some((w) => /^(pmg|feasibility|arch|critic)/.test(w))))) return null
  const person = /\b(?:of|by|for|assigned to)\s+([a-z]{3,})\b/.exec(s)?.[1], who = person && !/^(all|the|each|every|agents?|me|fix|version)$/.test(person) ? findMember(o, person)?.name ?? person : undefined
  const type = /\bbugs?\b/.test(s) ? 'Bug' : /\bimprovements?\b/.test(s) ? 'Improvement' : /(?<!\bos )\btasks?\b/.test(s) ? 'Task' : undefined
  return { version, mine: /\b(my|mine|assigned to me)\b/.test(s) || undefined, who, type, want: /\b(and|n|&) all\b|\beverything\b|\bevery stage\b/.test(s) ? [] : want }
}
const STAGE_WORD = /\b(pmg?|product|feasibility|requirement check|arch|arhc|acrh|arc|architect\w*|dev|development|critic|qa)\s+(run+i?n+g?|rev\w{0,2}[ei]?w\w*)\b/g

/** Tickets that are not in Agent OS, by their own TFS state. */
const TFS: { id: string; title: string; has: RegExp; want: string }[] = [
  { id: 'tr', title: 'Only in TFS: in review', has: /review/i, want: 'review' }, { id: 'tc', title: 'Only in TFS: cancelled', has: /cancel|reject|wont|won't/i, want: '' },
  { id: 'td', title: 'Only in TFS: finished', has: /closed|done|resolved|complete|verified/i, want: 'done' }, { id: 'tp', title: 'Only in TFS: in progress', has: /process|progress|started|doing|investigat|hold|develop/i, want: 'running' }, { id: 'to', title: 'Only in TFS: not started', has: /./, want: 'backlog' },
]
const ORDER = ['tr', 'tp', 'to', 'td', 'tc']
const fits = (w: string, st: string) => w === 'done' || w === 'backlog' ? st === w : w === 'running' || w === 'review' ? st.endsWith('_' + w) : w.includes('_') ? st === w || (w === 'pmg_review' && st === 'pmg_brief_review') : st.startsWith(w + '_')
const wantText = (w: string) => w === 'none' ? 'not in Agent OS' : w === 'review' ? 'waiting for a review' : w === 'running' || w === 'done' ? w : w === 'backlog' ? 'in the backlog' : w.includes('_') ? 'in ' + stageText(w).toLowerCase() : `in the ${STAGES.find((x) => x[0] === w)?.[1] ?? w} stage`
const day = (t: number) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' })

export async function boardAnswer(q: BoardAsk, o: OrgSnapshot): Promise<Answer> {
  const known = loadAos(true); let items: Ticket[], cut = 0
  if (q.version) {
    const r = await fetch('/api/tfs/version?v=' + q.version).then((x) => x.json() as Promise<{ ok?: boolean; error?: string; items?: Ticket[]; total?: number }>).catch(() => null); await known
    if (!r?.ok) return { kind: 'text', text: `I could not read the ${q.version} tickets from TFS. ${r?.error ?? 'Restart Cortex and try again.'}` }
    items = r.items ?? []; cut = (r.total ?? items.length) - items.length
    if (!items.length) return { kind: 'text', text: `TFS has no tickets with fix version ${q.version}.` }
  } else { await known; items = aosAll().map(([id, t]) => { const k = o.items.find((x) => x.id === id); return { id, title: t.title, type: k?.kind, state: k?.state, assignee: o.members.find((m) => m.id === k?.assigneeId)?.name } }) }
  const name = q.mine ? o.me : q.who && (items.find((t) => t.assignee?.toLowerCase().split(' ').includes(q.who!.toLowerCase()))?.assignee ?? q.who)
  if (name) items = items.filter((t) => t.assignee?.toLowerCase() === name.toLowerCase() || (q.mine && myItems().some((m) => m.id === t.id)))
  if (q.type) items = items.filter((t) => !t.type || t.type === q.type)
  const base = (o.aosUrl ?? '').replace(/\/$/, ''), here = (id: string) => o.items.some((x) => x.id === id) || myItems().some((x) => x.id === id)
  const row = (t: Ticket, a: AosTask | undefined, tone?: Row['tone']): Row => ({ kind: 'item', id: t.id, title: `${t.id} ${t.title.replace(new RegExp(`^\\w+[ -]#?${t.id}\\s*:\\s*`), '')}`, sub: [a ? stageText(a.status) + (a.awaiting ? ', has a question' : '') : '', t.state ? 'TFS: ' + t.state : '', t.assignee ?? ''].filter(Boolean).join(' · '), tone, url: here(t.id) ? undefined : a ? `${base}/squad/${a.id}` : o.tfsBase ? o.tfsBase + t.id : undefined })
  const all = items.map((t) => ({ t, a: aosOf(t.id) })), sections: Section[] = []
  for (const g of GROUPS) { const rows = all.filter(({ a }) => a && g.has(a.status) && (!q.want.length || q.want.some((w) => fits(w, a.status)))).map(({ t, a }) => row(t, a, g.tone)); if (rows.length) sections.push({ id: 'os-' + g.id, title: g.title, rows, empty: '' }) }
  const shown = sections.reduce((n, s) => n + s.rows.length, 0), out = all.filter(({ a }) => !a)
  let only = 0
  if (q.version && aosKnown()) for (const b of ORDER.map((id) => TFS.find((x) => x.id === id)!)) {
    if (q.want.length && !q.want.includes('none') && !q.want.includes(b.want)) continue
    const rows = out.filter(({ t }) => TFS.find((x) => x.has.test(t.state || 'Open')) === b).map(({ t }) => row(t, undefined)); only += rows.length; if (rows.length) sections.push({ id: 'os-' + b.id, title: b.title, rows, empty: '' })
  }
  const of = `${q.version ? q.version + ' ' : ''}${q.type ? q.type.toLowerCase() : 'ticket'}${items.length === 1 ? '' : 's'}${name ? ` assigned to ${q.mine ? 'you' : name}` : ''}`, asked = q.want.filter((w) => w !== 'none').map(wantText)
  const osN = all.length - out.length
  const board = aosIsLive() ? 'Agent OS' : 'my old copy of Agent OS'
  const text = !aosKnown() ? `I found ${items.length} ${of}, but Agent OS could not be read, so I cannot show their stages.`
    : !items.length ? `There are no ${of}${q.version ? '' : ' in Agent OS'}.`
    : q.want.length && q.version ? `${items.length} ${of}. ${asked.length ? `In ${board}, ${shown ? shown : 'none'} ${shown === 1 ? 'is' : 'are'} ${asked.join(' or ')}.${only ? ` ${only} more ${only === 1 ? 'matches' : 'match'} by TFS state only.` : ''} ` : ''}${items.length - osN} ${items.length - osN === 1 ? 'is' : 'are'} not in ${board}.`
    : q.want.length ? `${shown} of ${items.length} ${of} in Agent OS ${shown === 1 ? 'is' : 'are'} ${asked.join(' or ')}.`
    : `${items.length} ${of}${q.version ? `: ${osN} in ${board}, ${items.length - osN} not` : ' in Agent OS'}.`
  const src = `${q.version ? 'Tickets from TFS just now. ' : ''}${aosIsLive() ? 'Stages from the live Agent OS board.' : aosKnown() ? `Stages are from an old copy on this computer${aosNewest() ? `, last changed ${day(aosNewest())}` : ''}. For live ones type /agentos sign in.` : ''}${cut > 0 ? ` Only the newest ${items.length} of ${items.length + cut} tickets were read.` : ''}`
  if (!aosKnown()) return { kind: 'sections', text, src, sections: [{ id: 'os-all', title: 'Tickets', rows: items.map((t) => row(t, undefined)), empty: '' }] }
  return { kind: 'sections', text, sections, src }
}

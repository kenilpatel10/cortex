import { owedPRs } from '../core/intel'
import { esc } from '../ui/dom'
import type { Member, OrgSnapshot, PullRequest } from '../core/models'

/**
 * Relationship map for one person: who they work with, through which PRs, on which work items.
 * Left: people. Middle: pull requests. Right: work items and terminals. Top: the person.
 * Every line is real data (PR author, reviewers, work-item id found in the PR or terminal name). Nothing is inferred beyond that.
 */
const W = 940, COLX = { p: 120, pr: 470, it: 830 }, TONE: Record<string, string> = { blocked: '#ff5d6c', review: '#ffb454', healthy: '#4ade80', active: '#6aa9ff', idle: '#8a96b8' }
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

export function mapHtml(o: OrgSnapshot, m: Member): string {
  const byName = new Map(o.members.map((x) => [x.name, x])), me = m.name === o.me
  const authored = o.prs.filter((p) => p.authorId === m.id), owed = owedPRs(o, m)
  const prs: { p: PullRequest; rel: 'authored' | 'review' }[] = [...authored.map((p) => ({ p, rel: 'authored' as const })), ...owed.map((p) => ({ p, rel: 'review' as const }))]
    .sort((a, b) => (b.p.status === 'blocked' ? 1 : 0) - (a.p.status === 'blocked' ? 1 : 0) || b.p.ageDays - a.p.ageDays).slice(0, 10)
  if (!prs.length && !(me && o.terminals.length)) return '<p class="empty">No open PRs or work items connect to this person yet.</p>'
  const ROW = 46, y0 = 120, rowY = (i: number) => y0 + i * ROW
  // people attached to each PR: reviewers of what they wrote, the author of what they owe
  const ppl = new Map<string, { m: Member; rows: number[]; why: Set<string> }>()
  prs.forEach(({ p, rel }, i) => {
    const names = rel === 'authored' ? (p.votes ?? []).filter((v) => !v.name.includes('[')).map((v) => v.name) : [o.members.find((x) => x.id === p.authorId)?.name ?? '']
    names.forEach((n) => { const x = byName.get(n); if (!x || x.id === m.id) return; const e = ppl.get(x.id) ?? ppl.set(x.id, { m: x, rows: [], why: new Set() }).get(x.id)!; e.rows.push(i); e.why.add(rel === 'authored' ? 'reviews their PR' : 'wrote a PR they owe') })
  })
  const people = [...ppl.values()].sort((a, b) => avg(a.rows) - avg(b.rows)).slice(0, 12)
  const items = new Map<string, { id: string; title: string; rows: number[]; kind: 'item' | 'terminal' }>()
  prs.forEach(({ p }, i) => { if (p.workItemId) { const e = items.get('i' + p.workItemId) ?? items.set('i' + p.workItemId, { id: p.workItemId, title: o.items.find((x) => x.id === p.workItemId)?.title ?? '', rows: [], kind: 'item' }).get('i' + p.workItemId)!; e.rows.push(i) } })
  if (me) o.terminals.forEach((t) => { const e = { id: t.id, title: t.name ?? t.id, rows: [] as number[], kind: 'terminal' as const }; if (t.workItemId) { prs.forEach(({ p }, i) => { if (p.workItemId === t.workItemId) e.rows.push(i) }) } if (e.rows.length) items.set('t' + t.id, e) })
  const its = [...items.values()].sort((a, b) => avg(a.rows) - avg(b.rows)).slice(0, 12)
  const n = Math.max(prs.length, people.length, its.length, 1), H = y0 + n * ROW + 20
  const yOf = (i: number, count: number) => (count <= 1 ? rowY(0) : rowY(0) + (i * (n - 1) * ROW) / (count - 1)) // spread side columns over the same height
  const curve = (x1: number, y1: number, x2: number, y2: number) => `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`
  const edges: string[] = [], nodes: string[] = []
  // top: the person
  nodes.push(`<g class="mn me" data-n="me"><rect x="${COLX.pr - 110}" y="14" width="220" height="40" rx="20"/><text x="${COLX.pr}" y="39" text-anchor="middle">${esc(m.name)}</text></g>`)
  prs.forEach(({ p, rel }, i) => {
    const y = rowY(i), c = TONE[p.status] ?? '#8a96b8'
    nodes.push(`<g class="mn pr ${p.status}" data-n="pr${i}" data-e="pr:${esc(p.id)}" tabindex="0" role="button" aria-label="PR ${esc(p.id)}"><title>#${esc(p.id)} ${esc(p.title)} · ${p.status}${p.blockReason ? ': ' + esc(p.blockReason) : ''} · open ${p.ageDays} days</title><rect x="${COLX.pr - 150}" y="${y - 17}" width="300" height="34" rx="9" style="--c:${c}"/><circle cx="${COLX.pr - 134}" cy="${y}" r="4.5" fill="${c}"/><text x="${COLX.pr - 122}" y="${y + 4}">#${esc(p.id)} ${esc(cut(p.title, 26))}</text><text class="tag" x="${COLX.pr + 142}" y="${y + 4}" text-anchor="end">${rel === 'review' ? (me ? 'you owe a review' : 'owes a review') : 'wrote'}</text></g>`)
  })
  people.forEach((e, k) => {
    const y = yOf(k, people.length)
    e.rows.forEach((r) => edges.push(`<path class="ln" data-a="pr${r}" data-b="p${k}" d="${curve(COLX.pr - 150, rowY(r), COLX.p + 90, y)}"/>`))
    nodes.push(`<g class="mn pp" data-n="p${k}" data-p="${esc(e.m.id)}" tabindex="0" role="button"><title>${esc(e.m.name)}: ${esc([...e.why].join(', '))}. Click to open their workspace.</title><rect x="${COLX.p - 90}" y="${y - 15}" width="180" height="30" rx="15"/><text x="${COLX.p}" y="${y + 4}" text-anchor="middle">${esc(cut(e.m.name, 22))}</text></g>`)
  })
  its.forEach((e, k) => {
    const y = yOf(k, its.length)
    e.rows.forEach((r) => edges.push(`<path class="ln" data-a="pr${r}" data-b="i${k}" d="${curve(COLX.pr + 150, rowY(r), COLX.it - 80, y)}"/>`))
    nodes.push(`<g class="mn ${e.kind}" data-n="i${k}" data-e="${e.kind === 'item' ? 'item' : 'terminal'}:${esc(e.id)}" tabindex="0" role="button"><title>${e.kind === 'item' ? 'Work item ' + esc(e.id) : 'Claude terminal'}: ${esc(e.title)}</title><rect x="${COLX.it - 80}" y="${y - 15}" width="160" height="30" rx="8"/><text x="${COLX.it}" y="${y + 4}" text-anchor="middle">${e.kind === 'item' ? esc(e.id) : esc(cut(e.title, 20))}</text></g>`)
  })
  const head = (x: number, t: string) => `<text class="colh" x="${x}" y="98" text-anchor="middle">${t}</text>`
  return `<h3>Who and what ${esc(m.name.split(' ')[0] ?? '')} is connected to</h3><p class="hint" style="margin-top:0">Lines come from real PR data: who wrote it, who reviews it, and the work item in its title or branch. Click any node to open it; hover to trace its lines.</p>
  <div class="mapwrap"><svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Relationship map">${head(COLX.p, 'PEOPLE')}${head(COLX.pr, 'PULL REQUESTS')}${head(COLX.it, 'WORK ITEMS' + (me ? ' · TERMINALS' : ''))}<g class="edges">${edges.join('')}</g>${nodes.join('')}</svg></div>
  <div class="legend"><span><i style="background:#ff5d6c"></i>blocked</span><span><i style="background:#ffb454"></i>in review</span><span><i style="background:#4ade80"></i>approved</span></div>${prs.length < authored.length + owed.length ? `<p class="hint">Showing the 10 oldest or most blocked of ${authored.length + owed.length}.</p>` : ''}`
}
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)

// Which project a request is about, when it was not named. Worked out from what is already known: work, branches and terminals of the same ticket,
// the open pull requests, the words that were used, the ticket's area, and last of all a search of the code itself. No AI is asked, nothing is changed.
// A project is chosen only when it clearly leads; when two are close, both are named with their reasons and you choose.
import { repoOf } from '../works/pack.mjs'
import { g, self } from './local.mjs'
import { bare } from './rules.mjs'

const STOP = new Set('about above after again against because before being below between cannot could during every first found from going having issue issues might other please problem should since still their there these thing things this those through ticket under until where which while would wrong check fixed fixes fixing broken error errors shows showing users user page pages button screen value values field fields look into find cause why when what does doesnt working works work with that have been will also only just some more than then they them into over such make made need needs after open close closed click clicked clicking export import function return returns const class public private static async await default module require extends interface string number boolean array object false undefined empty'.split(' '))
const low = (s) => String(s || '').toLowerCase()
/** The parts of a project's name that tell it from the others: "motadata-itsm-frontend-vue3" among its siblings is "frontend". */
function marks(pj) {
  const parts = pj.map((p) => low(p.name).split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !/^\d+$/.test(x))), seen = new Map(); for (const l of parts) for (const x of new Set(l)) seen.set(x, (seen.get(x) || 0) + 1)
  return pj.map((p, i) => ({ p, own: parts[i].filter((x) => seen.get(x) === 1 || pj.length === 1) }))
}
/** Words worth searching the code for: what was quoted, names written like code, then the longer plain words. */
export function terms(text) {
  const t = String(text || ''), out = []; let sure = 0; const add = (x) => { x = x.trim(); if (x.length >= 4 && x.length <= 60 && !out.some((o) => low(o) === low(x))) out.push(x) }
  for (const m of t.matchAll(/["“'`]([^"”'`\n]{4,60})["”'`]/g)) add(m[1])
  for (const m of t.matchAll(/\b[A-Za-z][\w]*(?:[A-Z][a-z0-9]+|_[a-z0-9]+|-[a-z0-9]+|\.[a-z]{2,5})[\w.-]*\b/g)) add(m[0])
  sure = out.length; for (const m of t.matchAll(/\b[A-Za-z]{5,}\b/g)) if (!STOP.has(low(m[0]))) add(m[0])
  // `code`: quoted, or written like a name in code. Such a word found in one project only is strong evidence; a plain word is weak
  return out.slice(0, 5).map((w, i) => ({ w, code: i < sure }))
}
const hits = async (repo, term) => { const r = await g(repo, ['grep', '-l', '-i', '-F', '-e', term, '--', '.', ':!*.lock', ':!package-lock.json', ':!*.min.js', ':!*.map', ':!dist', ':!build'], 6000).catch(() => null); return r?.out ? Math.min(200, r.out.split('\n').filter(Boolean).length) : 0 }

/** { pick, why } when one project clearly leads; { close: [{ p, why }] } when it is between a few; {} when nothing points anywhere. `branch`: a branch of the chosen project that names the ticket. */
export async function whereIs(c, ticket, tk) {
  const pj = c.pj; if (!pj.length) return {}
  if (pj.length === 1) return { pick: pj[0], why: `${pj[0].name} is the only project on this computer.` }
  const S = new Map(pj.map((p) => [p.path, { p, n: 0, why: [], branch: '' }])), byName = (n) => pj.filter((p) => p.name === n), put = (p, n, why, key) => { const s = p && S.get(p.path); if (!s || s.why.some((w) => w.key === key)) return; s.n += n; s.why.push({ key, n, text: why }) }
  // a short number is in many branch names by chance ("26" in "8.7.26"): it counts only where it stands alone
  const text = bare(c.text), has = (name) => new RegExp(`(?:^|[^\\d.])0*${ticket}(?![\\d.])`).test(name)
  const said = low(text + ' ' + (tk?.title || '')), words = new Set(said.split(/[^a-z0-9]+/).filter(Boolean))
  // the same ticket: work already going, a branch or a terminal that carries its number, a pull request linked to it
  if (ticket) {
    for (const j of c.act) if (j.ticket === ticket && j.project?.path) put(S.get(j.project.path)?.p, 70, `you already have work on ticket ${ticket} there`, 'job')
    for (const l of c.snap.links || []) if (String(l.tfs) === ticket) for (const n of l.repos || []) for (const p of byName(n)) put(p, 60, `a branch or terminal for ticket ${ticket} is there`, 'ticket')
    // what the ticket itself is linked to in Azure DevOps says the most: its branch, or its pull request
    const prs = (await self('/api/azure'))?.prs || []
    for (const l of tk?.git || []) {
      if (l.kind === 'pr') { const x = prs.find((q) => String(q.id) === l.name); for (const p of x ? byName(x.repo) : []) put(p, 80, `the ticket is linked to pull request ${l.name} there`, 'link') }
      else if (/^[\w./-]{1,200}$/.test(l.name) && !l.name.startsWith('-')) for (const p of pj) { const r = await g(p.path, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/' + l.name], 4000).catch(() => null); if (r?.ok) { const s = S.get(p.path); s.branch ||= l.name; put(p, 80, `the ticket is linked to its branch ${l.name}`, 'link') } }
    }
    for (const b of c.rf) if (has(b.name)) { const s = S.get(b.path); if (s) { s.branch ||= b.name; put(s.p, 60, `its branch ${b.name} names the ticket`, 'ticket') } }
    for (const x of prs) if ((x.wi || []).map(String).includes(ticket)) for (const p of byName(x.repo)) put(p, 60, `pull request ${x.id} for this ticket is in it`, 'pr')
  }
  // what was said: the part of its name that is its own, its kind of code, a branch that matches the words
  for (const { p, own } of marks(pj)) {
    const named = own.find((x) => words.has(x)); if (named) put(p, 45, `you said "${named}"`, 'name')
    const prof = repoOf(p.name), stack = prof ? low(prof.stack).split(/[^a-z0-9.+#]+/).filter((x) => x.length > 3 && words.has(x) && !STOP.has(x)) : []; if (stack.length) put(p, Math.min(30, stack.length * 15), `its code is ${stack.slice(0, 2).join(' and ')}`, 'stack')
    const area = low(tk?.area).split(/[^a-z0-9]+/).filter(Boolean); if (own.some((x) => area.includes(x))) put(p, 25, `the ticket's area is ${String(tk.area).split('\\').pop()}`, 'area')
  }
  for (const b of c.rf) if (!ticket || !has(b.name)) put(S.get(b.path)?.p, Math.min(30, b.score), `its branch ${b.name} matches your words`, 'branch')
  const rank = () => [...S.values()].filter((s) => s.n > 0).sort((a, b) => b.n - a.n), clear = (r) => r[0] && r[0].n >= 40 && (!r[1] || r[0].n >= r[1].n * 1.6 || r[1].n < 15)
  let r = rank()
  // still open: look in the code itself for the words that were used. A word found in one project only says the most
  if (!clear(r)) {
    const ts = terms(text + '\n' + (tk?.title || '')), where = pj.filter((p) => (c.snap.repos || []).some((x) => x.path === p.path) || repoOf(p.name)), look = (where.length >= 2 ? where : pj).slice(0, 10)
    if (ts.length) {
      const found = await Promise.all(look.map(async (p) => { const n = []; for (const t of ts) n.push(await hits(p.path, t.w)); return n }))
      ts.forEach((t, i) => { const all = found.reduce((s, n) => s + n[i], 0); if (!all) return; look.forEach((p, k) => { const share = found[k][i] / all; if (found[k][i] && share >= 0.2) put(p, share > 0.8 && t.code ? 45 : Math.round((45 / ts.length) * share * (share > 0.8 ? 1.5 : 1)), share > 0.8 ? `only its code has "${t.w}"` : `its code has "${t.w}"`, 'code:' + t.w) }) })
      r = rank()
    }
  }
  const tell = (s) => s.why.sort((a, b) => b.n - a.n).slice(0, 2).map((w) => w.text).join(', and ')
  if (clear(r)) return { pick: r[0].p, branch: r[0].branch, why: `I chose ${r[0].p.name}: ${tell(r[0])}.` }
  return r.length ? { close: r.slice(0, 3).map((s) => ({ p: s.p, why: tell(s) })) } : {}
}

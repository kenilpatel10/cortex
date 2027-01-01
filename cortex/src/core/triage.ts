import { store } from './store'
import { pushLocal } from './notify'
import type { Member, OrgSnapshot } from './models'

/**
 * Triage: the TFS work items assigned to you (read only), and for each one who should probably take it.
 * The suggestion is built only from things that can be checked, and every reason is shown:
 *  - module ownership (the table from Settings, Team areas),
 *  - who changed that area of the code lately (git history of the repos checked out here),
 *  - who has an open pull request on the same subject,
 *  - who handled similar tickets before (TFS history),
 *  - and a small penalty when someone already has a lot of open PRs.
 */
export interface Module { owner: string; name: string; kw: { w: string; wt: number }[] }
export const MODULES: Module[] = []
/** The table is yours: it is filled in under Settings, Team areas, and kept on this computer. */
export const setModules = (l: Module[]): void => { MODULES.splice(0, MODULES.length, ...l.filter((x) => x.owner && x.kw.length)) }

export interface TItem { id: string; title: string; type: string; state: string; priority?: number; area?: string; iteration?: string; fixVersion?: string; changed?: string; created?: string; tags?: string; assignee?: string }
export interface Reason { text: string; pts: number }
export interface Cand { name: string; memberId?: string; score: number; reasons: Reason[] }
export interface Suggestion { item: string; cands: Cand[]; module?: string; confidence: 'high' | 'medium' | 'low'; done: boolean }

const STOP = new Set('with from that this when then than into onto page after before while should would could about their there where which being have has not are was were for the and but you your issue error bug fix fixes fixed unable getting getting not working work works cannot cant can does doesnt wrong incorrect proper properly option field fields value values update updated new add added list view'.split(' '))
export const keywords = (title: string): string[] => [...new Set(title.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)))].slice(0, 6)
const hasWord = (text: string, w: string) => (w.endsWith(' ') ? ` ${text} `.includes(' ' + w) : new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text))
const first = (n: string) => n.trim().split(/\s+/)[0]!.toLowerCase()

let mine: TItem[] = [], mineAt = 0, mineErr: string | undefined, loading: Promise<void> | null = null
const subs = new Set<() => void>(), sug = new Map<string, Suggestion>()
export const onTriage = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
const tell = () => subs.forEach((f) => f())
export interface TDetail { item: TItem & { reason?: string; severity?: string; createdBy?: string; description: string; repro: string; accept: string; sysinfo: string }; history: { by: string; at: string; html?: string; state?: [string | null, string]; assign?: [string, string] }[]; relations: { rel: string; name: string; url: string }[] }
const det = new Map<string, TDetail | 'err'>(), detAt = new Map<string, number>()
export const detailOf = (id: string) => det.get(id)
export async function loadDetail(id: string): Promise<void> {
  // shown at once from before, and read again when that is a minute old: others change tickets too
  if (det.has(id) && det.get(id) !== 'err' && Date.now() - (detAt.get(id) ?? 0) < 60000) return
  const had = det.get(id); detAt.set(id, Date.now()); const r = await j<{ ok: boolean } & Partial<TDetail>>('/api/tfs/item?id=' + id); det.set(id, r?.ok && r.item ? { item: r.item, history: r.history ?? [], relations: r.relations ?? [] } : had ?? 'err'); tell()
}
/** You changed a ticket here: read it again, and put what it is now everywhere it is shown. */
export async function afterEdit(id: string): Promise<void> {
  detAt.delete(id); await loadDetail(id); const d = det.get(id); if (!d || d === 'err') return; const n = d.item
  const m = mine.find((x) => x.id === id); if (m) Object.assign(m, { title: n.title, state: n.state, priority: n.priority, iteration: n.iteration, fixVersion: n.fixVersion, assignee: n.assignee })
  const o = store.get('org'); if (o?.items.some((x) => x.id === id)) { const who = o.members.find((x) => x.name.toLowerCase() === (n.assignee ?? '').toLowerCase()); store.set('org', { ...o, items: o.items.map((x) => (x.id === id ? { ...x, title: n.title, state: n.state, assigneeId: who?.id } : x)) }) }
  tell(); void loadMine(true)
}
/** Open = nobody has started: Open, To Do, New, Reopened. Everything else active counts as in progress. */
export const isOpen = (x: TItem) => /^(open|to ?do|new|reopened|proposed|approved)$/i.test(x.state.trim())
export const myItems = () => mine
/** Open one of your tickets in Triage from anywhere (Ask, search). */
let want = ''
export const openTicket = (id: string) => { want = id; dispatchEvent(new CustomEvent('cortex:view', { detail: 'triage' })); tell() }
export const takeWanted = () => { const w = want; want = ''; return w }
export const myItemsError = () => mineErr
export const suggestionOf = (id: string) => sug.get(id)

async function j<T>(u: string): Promise<T | null> { try { return (await (await fetch(u, { cache: 'no-store' })).json()) as T } catch { return null } }

/** Has TFS answered at least once? An empty list is then an answer, not loading. */
export const mineLoaded = (): boolean => mineAt > 0
export async function loadMine(force = false): Promise<void> {
  if (loading) return loading
  if (!force && mineAt && Date.now() - mineAt < 90000) return
  loading = (async () => {
    const r = await j<{ ok: boolean; configured?: boolean; error?: string; items: TItem[] }>('/api/tfs/mine')
    mineAt = Date.now(); mineErr = r?.ok ? undefined : r?.configured === false ? 'No token yet. Add one in Settings, Connections, Azure DevOps.' : r?.error ?? 'TFS is not reachable.'
    if (r?.ok) mine = r.items; loading = null; tell()
  })(); return loading
}

const memberFor = (o: OrgSnapshot, name: string): Member | undefined => o.members.find((x) => first(x.name) === first(name))

/** Ownership-only ranking: instant, no network. */
function base(o: OrgSnapshot, it: TItem): { cands: Map<string, Cand>; module?: string } {
  const text = (it.title + ' ' + (it.area ?? '')).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
  const cands = new Map<string, Cand>(); let module: string | undefined, best = 0
  const add = (name: string, pts: number, text2: string) => { const mem = memberFor(o, name), key = first(name); const c = cands.get(key) ?? { name: mem?.name ?? name, memberId: mem?.id, score: 0, reasons: [] }; c.score += pts; c.reasons.push({ text: text2, pts }); cands.set(key, c) }
  const per = new Map<string, { mod: Module; pts: number; hit: string[] }>()
  for (const md of MODULES) for (const k of md.kw) if (hasWord(text, k.w)) { const e = per.get(md.name) ?? { mod: md, pts: 0, hit: [] }; e.pts = Math.max(e.pts, 7 * k.wt); e.hit.push(k.w.trim()); per.set(md.name, e) }
  for (const e of per.values()) { add(e.mod.owner, e.pts, `Owns the ${e.mod.name} module (matched “${e.hit[0]}”)`); if (e.pts > best) { best = e.pts; module = e.mod.name } }
  return { cands, module }
}

export async function suggest(it: TItem): Promise<Suggestion> {
  const o = store.get('org'); if (!o) return { item: it.id, cands: [], confidence: 'low', done: false }
  const { cands, module } = base(o, it), kws = keywords(it.title)
  const publish = (done: boolean) => {
    const meId = o.me, list = [...cands.values()].map((c) => ({ ...c })).sort((a, b) => b.score - a.score)
    for (const c of list) { const open = o.prs.filter((p) => p.authorId === c.memberId && p.status !== 'healthy').length; if (open >= 6) { c.score -= 1.5; c.reasons.push({ text: `Already has ${open} PRs in flight`, pts: -1.5 }) } }
    list.sort((a, b) => b.score - a.score)
    const top = list[0], conf: Suggestion['confidence'] = !top ? 'low' : top.score >= 9 ? 'high' : top.score >= 4 ? 'medium' : 'low'
    const s: Suggestion = { item: it.id, cands: list.slice(0, 3), module, confidence: conf, done }; void meId; sug.set(it.id, s); tell(); return s
  }
  publish(false)
  // Signals that need the network: git history, open PRs on the same subject, similar earlier tickets.
  const add = (name: string, pts: number, text: string) => { const mem = memberFor(o, name), key = first(name); const c = cands.get(key) ?? { name: mem?.name ?? name, memberId: mem?.id, score: 0, reasons: [] }; c.score += pts; c.reasons.push({ text, pts }); cands.set(key, c) }
  const subj = kws.filter((k) => k.length >= 5).slice(0, 3)
  for (const p of o.prs) { const t = p.title.toLowerCase(); const hit = subj.filter((k) => t.includes(k)); if (hit.length >= 2 || (hit.length === 1 && module && hasWord(t, module.toLowerCase().split(' ')[0]!))) { const a = o.members.find((x) => x.id === p.authorId); if (a) add(a.name, 2, `Has an open PR on this subject: #${p.id} “${p.title.slice(0, 48)}”`) } }
  const repos = [...new Set(o.prs.map((p) => p.repoPath).filter(Boolean))].slice(0, 3) as string[]
  const [git, sim] = await Promise.all([
    repos.length && subj.length ? j<{ authors: { author: string; n: number; recent: { h: string; s: string }[] }[] }>(`/api/git/recent?kw=${encodeURIComponent(subj.join(','))}&repos=${encodeURIComponent(repos.join('|'))}`) : Promise.resolve(null),
    kws.length ? j<{ items: TItem[] }>(`/api/tfs/similar?kw=${encodeURIComponent(kws.slice(0, 3).join(','))}&x=${it.id}`) : Promise.resolve(null),
  ])
  const gm = new Map<string, { name: string; n: number; s: string }>()
  for (const a of git?.authors ?? []) { const mem = memberFor(o, a.author); if (!mem) continue; const e = gm.get(mem.id) ?? { name: mem.name, n: 0, s: a.recent[0]?.s ?? '' }; e.n += a.n; gm.set(mem.id, e) }
  for (const e of gm.values()) add(e.name, Math.min(4, 1.5 * e.n), `Changed this area recently: ${e.n} commit${e.n === 1 ? '' : 's'}, latest “${e.s.slice(0, 52)}”`)
  const byWho = new Map<string, TItem[]>()
  for (const s of sim?.items ?? []) { if (!s.assignee) continue; const common = keywords(s.title).filter((k) => kws.includes(k)); if (common.length < 1) continue; const a = byWho.get(first(s.assignee)) ?? []; a.push(s); byWho.set(first(s.assignee), a) }
  for (const [, arr] of byWho) { const mem = memberFor(o, arr[0]!.assignee!); if (!mem) continue; const s = arr[0]!; add(mem.name, Math.min(4, 1.5 * arr.length), `Handled similar ticket${arr.length > 1 ? 's' : ''}: #${s.id} “${(s.title ?? '').slice(0, 44)}”${arr.length > 1 ? ` +${arr.length - 1}` : ''}`) }
  return publish(true)
}

/** Draft hand-over message (never sent; copied or shown for you). */
export const handoff = (it: TItem, to: Cand, tfsBase?: string): string =>
  `Hi ${first(to.name)[0]!.toUpperCase() + first(to.name).slice(1)}, could you take TFS #${it.id} — ${it.title}?\n${to.reasons.filter((r) => r.pts > 0).slice(0, 2).map((r) => '• ' + r.text).join('\n')}${tfsBase ? `\n${tfsBase}${it.id}` : ''}`

const ago = (iso: string) => { const d = Math.max(0, (Date.now() - Date.parse(iso)) / 36e5); return d < 1 ? 'just now' : d < 24 ? Math.round(d) + 'h ago' : Math.round(d / 24) + 'd ago' }
/** Quiet background check: tell the notch when new work lands on you. First run only records what exists. */
const SEEN = 'cortex.triage.seen'
export function startTriageWatch(): void {
  const tick = async () => {
    await loadMine(true); if (mineErr || !mine.length) return
    let seen: string[] | null = null; try { seen = JSON.parse(localStorage.getItem(SEEN) || 'null') as string[] | null } catch { seen = null }
    const ids = mine.map((x) => x.id)
    if (seen) {
      const fresh = mine.filter((x) => !seen!.includes(x.id))
      if (fresh.length) pushLocal({ type: 'tfs.assigned', tone: fresh.some((x) => (x.priority ?? 9) <= 1 || /bug/i.test(x.type)) ? 'warn' : 'info', title: fresh.length === 1 ? 'New work item for you' : `${fresh.length} new work items for you`, body: fresh.length === 1 ? `#${fresh[0]!.id} ${fresh[0]!.title}` : 'Open Tickets to see who should take them.', lines: fresh.slice(0, 4).map((x) => `#${x.id} · ${x.type}${x.priority ? ' · P' + x.priority : ''} · ${x.title.slice(0, 70)}${x.created ? ' · opened ' + ago(x.created) : ''}`) })
    }
    try { localStorage.setItem(SEEN, JSON.stringify(ids)) } catch { /* ignore */ }
  }
  setTimeout(() => void tick(), 8000); setInterval(() => void tick(), 2 * 60000)
}

export const sprintOf = (x: TItem) => (x.iteration ?? '').split('\\').pop() || ''
export const natural = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })

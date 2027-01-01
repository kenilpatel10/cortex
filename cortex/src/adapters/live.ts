import { ymd } from '../core/dayapi'
import { MockAdapter } from './mock'
import type { ActivityEvent, Capacity, LinkRef, Member, OrgSnapshot, PullRequest, Sprint, SourceInfo, Status, Team, Terminal, WorkItem } from '../core/models'

/* Shapes returned by the Mira bridge (:4318). Each source degrades on its own: one being offline never blanks the rest. */
interface Keka { snapshot?: boolean; at?: number; configured: boolean; ok: boolean; leaves: { name: string; from: string; to: string; type: string }[]; error?: string; hint?: string }
interface AzReviewer { name: string; vote: number; required: boolean }
interface AzReview { id: number; status: string; verdict?: string; counts?: { BLOCKER: number; MAJOR: number; MINOR: number }; trigger?: string }
interface AzPr { id: number; repo: string; title: string; author?: string; source?: string; target?: string; reviewers: AzReviewer[]; myVote: number; isMyReview: boolean; createdAt?: string; ci?: string; mergeStatus?: string; threads?: { total: number; active: number; awaitingMe: number } | null; git?: { ahead: number; behind: number; conflicts: number; files?: number; add?: number; del?: number } | null; url?: string; rid?: string; wi?: number[]; review?: { active: AzReview | null; last: AzReview | null } | null }
interface Az { ok: boolean; src?: string; me?: string; syncedAt?: string; lastRun?: { ok: boolean; error: string } | null; prs: AzPr[]; hub?: { up?: boolean; url?: string; remote?: boolean; signin?: boolean; direct?: boolean }; error?: string; org?: string; project?: string }
interface Aos { live?: boolean; signin?: boolean; ok: boolean; total: number; stale?: number; newest?: number; url?: string; tfsBase?: string; runs: { id?: string | number }[] }
interface Conn { aos: { appUp: boolean; url: string }; cadence: { up: boolean; url: string; docker: boolean }; tfs: { base: string } }
interface Ses { tile: string; name: string; agent: string; state: string; since: number; repo: string; repoPath: string; tfs?: number | null }
interface Local { hiveUp?: boolean; sessions: Ses[]; repos: { name: string; path: string }[]; summary?: { terminals: number } }

async function get<T>(p: string): Promise<T | null> {
  try { const r = await fetch(p, { cache: 'no-store' }); return r.ok ? ((await r.json()) as T) : null } catch { return null }
}
const TFS_RX = /\b(?:TFS|bug|issue|task|item|wi|workitem)[-_ #:]*0*(\d{4,6})\b/i
const slug = (n: string) => 'm_' + n.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const ago = (t?: string) => (t ? Math.max(0, Math.floor((Date.now() - Date.parse(t)) / 864e5)) : 0)

/**
 * Live data: Azure DevOps PRs (through Lead Review Hub), local Claude terminals, Agentic-OS, TFS links, Cadence status.
 * Teams are grouped by the repo each person works in until Cadence provides real teams.
 * Read-only: there is no TFS token, so work-item states are never invented; items show as links.
 */
export class LiveAdapter extends MockAdapter {
  override readonly id: string = 'live'
  private snap: OrgSnapshot | null = null
  private at = 0

  private tfsAt = 0; private tfsRes: { ok: boolean; configured: boolean; error?: string; items: { id: string; title?: string; type?: string; state?: string; assignee?: string; priority?: number }[] } = { ok: false, configured: false, items: [] }
  private async tfs(ids: string[]) {
    if (Date.now() - this.tfsAt < 120000 && this.tfsAt) return this.tfsRes
    this.tfsAt = Date.now(); const r = await get<typeof this.tfsRes>('/api/tfs/items?ids=' + ids.slice(0, 200).join(',')).catch(() => null); if (r) this.tfsRes = r; return this.tfsRes
  }

  async load(force = false): Promise<OrgSnapshot> {
    if (this.snap && !force && Date.now() - this.at < 4000) return this.snap
    const [az, aos, conn, local, keka, cad, ros] = await Promise.all([get<Az>('/api/azure'), get<Aos>('/api/aos'), get<Conn>('/api/conn'), get<Local>('/api/local'), get<Keka>('/api/keka').catch(() => null), get<{ configured: boolean; ok: boolean; user?: string; error?: string }>('/api/cadence/status').catch(() => null), get<{ teams: { name: string; people: { name: string }[] }[] }>('/api/roster').catch(() => null)])
    if (!az && !local) throw new Error('bridge offline')
    const me = az?.me ?? ((conn as { name?: string } | null)?.name || 'You')
    const prsRaw = az?.ok ? az.prs : []
    const repoPath = new Map((local?.repos ?? []).map((r) => [r.name, r.path]))

    // --- people: everyone seen as author or reviewer ---
    const score = new Map<string, Map<string, number>>(), seen = new Set<string>()
    const bump = (n: string, repo: string, w: number) => { seen.add(n); const m = score.get(n) ?? score.set(n, new Map()).get(n)!; m.set(repo, (m.get(repo) ?? 0) + w) }
    prsRaw.forEach((p) => { if (p.author) bump(p.author, p.repo, 2); p.reviewers.forEach((r) => bump(r.name, p.repo, 1)) })
    seen.add(me)
    const repos = [...new Set(prsRaw.map((p) => p.repo))]
    const groups: { key: string; name: string; accent: string }[] = [
      ...repos.slice(0, 3).map((r, i) => ({ key: r, name: r.replace(/^motadata-itsm-/, '').replace(/-vue3$/, '').replace(/^./, (c) => c.toUpperCase()), accent: ['#6aa9ff', '#9d7bff', '#3ddc97'][i]! })),
      { key: '*', name: 'Cross-team', accent: '#ffb454' },
    ]
    // everyone else in the Azure teams: grouped by their smallest team, which says most about them
    const have = new Set([...seen].map((n) => n.toLowerCase())), azTeam = new Map<string, string>()
    for (const t of [...(ros?.teams ?? [])].sort((a, b) => a.people.length - b.people.length)) for (const p of t.people) if (!have.has(p.name.toLowerCase())) { have.add(p.name.toLowerCase()); seen.add(p.name); azTeam.set(p.name, 'az:' + t.name) }
    ;[...new Set(azTeam.values())].forEach((k, i) => groups.push({ key: k, name: k.slice(3), accent: ['#4fd1c5', '#f687b3', '#b794f4', '#f6ad55', '#90cdf4', '#a0aec0'][i % 6]! }))
    const groupOf = (n: string) => {
      const at = azTeam.get(n); if (at) return at
      const m = score.get(n); if (!m || !m.size) return '*'
      const top = [...m.entries()].sort((a, b) => b[1] - a[1]); const total = top.reduce((a, b) => a + b[1], 0)
      return top[0]![1] / total >= 0.6 && groups.some((g) => g.key === top[0]![0]) ? top[0]![0] : '*'
    }
    const teams: Team[] = groups.map((g, i) => ({ id: 't' + i, name: g.name, accent: g.accent, leadId: '', memberIds: [] }))
    const members: Member[] = [...seen].sort().map((n) => {
      const g = groups.findIndex((x) => x.key === groupOf(n)), t = teams[g < 0 ? groups.findIndex((x) => x.key === '*') : g]!
      const mine = prsRaw.filter((p) => p.author === n), rev = prsRaw.filter((p) => p.reviewers.some((r) => r.name === n && r.vote === 0))
      const m: Member = { id: slug(n), name: n, teamId: t.id, role: n === me ? 'lead' : 'member', presence: rev.length >= 4 ? 'busy' : mine.some((p) => ago(p.createdAt) <= 7) || n === me ? 'online' : 'away', activity: Math.min(1, 0.25 + mine.length * 0.15 + rev.length * 0.08), capacityH: 6, loadH: Math.min(9, mine.length * 1.2 + rev.length * 0.5), skills: [], ...(azTeam.has(n) ? { noPr: true } : {}) }
      t.memberIds.push(m.id); if (n === me) t.leadId = m.id; return m
    })
    const byName = new Map(members.map((m) => [m.name, m.id]))

    // --- PRs ---
    const prs: PullRequest[] = prsRaw.map((p) => {
      const req = p.reviewers.filter((r) => r.required && !r.name.includes('[')), approved = req.length ? req.every((r) => r.vote >= 5) : p.reviewers.some((r) => r.vote >= 5)
      const conflicts = p.git?.conflicts ?? (p.mergeStatus === 'conflicts' ? 1 : 0)
      const rejected = p.reviewers.filter((r) => r.vote <= -10 && !r.name.includes('['))
      const reasons = [p.ci === 'failed' ? 'CI failed' : '', conflicts > 0 ? `${conflicts} merge conflicts` : '', rejected.length ? `rejected by ${rejected.map((r) => r.name.split(' ')[0]).join(', ')}` : ''].filter(Boolean)
      const status: Status = reasons.length ? 'blocked' : approved ? 'healthy' : 'review'
      const tm = TFS_RX.exec(p.title) ?? TFS_RX.exec(p.source ?? '')
      return {
        id: String(p.id), repo: p.repo, title: cleanTitle(p.title), authorId: byName.get(p.author ?? '') ?? members[0]!.id,
        reviewerIds: p.reviewers.map((r) => byName.get(r.name)).filter((x): x is string => !!x), status,
        ci: p.ci === 'failed' ? 'fail' : p.ci === 'running' ? 'running' : p.ci === 'passed' ? 'pass' : 'none', ageDays: ago(p.createdAt), files: p.git?.files ?? 0, url: p.url,
        workItemId: p.wi?.[0] ? String(p.wi[0]) : tm ? tm[1] : undefined, source: p.source, target: p.target, votes: p.reviewers, threadsActive: p.threads?.active, threadsTotal: p.threads?.total,
        conflicts, behind: p.git?.behind, add: p.git?.add, del: p.git?.del, needsMe: p.isMyReview && p.myVote === 0, repliesToMe: p.threads?.awaitingMe ?? 0, rid: p.rid, repoPath: repoPath.get(p.repo), blockReason: reasons.join(', ') || undefined,
        review: p.review ?? null,
      }
    })

    // --- work items: ids found in PR titles/branches and in terminal names (state comes from TFS only when a token exists; never guessed) ---
    const items = new Map<string, WorkItem>()
    prs.forEach((p) => { if (p.workItemId && !items.has(p.workItemId)) items.set(p.workItemId, { id: p.workItemId, title: p.title, kind: 'Task', state: '—', assigneeId: p.authorId, blocked: p.status === 'blocked', priority: 3, points: 0, url: snapBase(conn) + p.workItemId }) })
    const terminals: Terminal[] = (local?.sessions ?? []).map((s) => {
      const tm = TFS_RX.exec(s.name); const wid = s.tfs ? String(s.tfs) : tm?.[1]
      if (wid && !items.has(wid)) items.set(wid, { id: wid, title: cleanTitle(s.name), kind: 'Task', state: '—', assigneeId: byName.get(me), blocked: false, priority: 3, points: 0, url: snapBase(conn) + wid })
      return { id: s.tile, memberId: byName.get(me) ?? members[0]!.id, repo: s.repo, state: (['working', 'waiting', 'idle', 'done', 'failed'].includes(s.state) ? s.state : 'idle') as Terminal['state'], workItemId: wid, name: s.name, repoPath: s.repoPath, agent: s.agent, since: s.since }
    })

    // --- TFS states: only when a token is set in ~/.cortex/tfs.json; otherwise they stay unknown, never guessed ---
    const tf = await this.tfs([...items.keys()])
    for (const w of tf.items) { const it = items.get(w.id); if (!it) continue; it.state = w.state ?? it.state; if (w.title) it.title = w.title; if (w.type === 'Bug' || w.type === 'Task') it.kind = w.type; else if (w.type) it.kind = 'Improvement'; const who = w.assignee && byName.get(w.assignee); if (who) it.assigneeId = who; if (w.priority && w.priority >= 1 && w.priority <= 4) it.priority = w.priority as 1 | 2 | 3 | 4 }

    // --- source status: honest, with the fix ---
    const hubUrl = az?.hub?.url ?? '', hubUp = !!az?.hub?.up, synced = az?.syncedAt ? Date.parse(az.syncedAt) : 0, ageMin = synced ? Math.round((Date.now() - synced) / 60000) : 0
    const direct = !!az?.hub?.direct, setup = 'Open Settings, Connections, Azure DevOps'
    const sources: SourceInfo[] = [
      { id: 'azure', name: 'Azure DevOps PRs', state: !az?.ok ? 'off' : ageMin > 30 ? 'warn' : 'ok', detail: !az?.ok ? (direct ? az?.error ?? 'Not connected yet' : 'No snapshot yet') : `${prs.length} open PRs · synced ${ageMin < 2 ? 'just now' : ageMin < 120 ? ageMin + ' min ago' : Math.round(ageMin / 60) + ' h ago'}${az.lastRun && !az.lastRun.ok ? ' · last sync failed' : ''}`, fix: direct ? (az?.ok ? undefined : setup + ' and add your address and token') : !az?.ok || ageMin > 30 ? 'The shared Lead Review Hub may be behind — check it is running and syncing' : undefined },
      ...(direct ? [] : [{ id: 'hub', name: 'Lead Review Hub', state: hubUp ? 'ok' : 'warn', detail: hubUp ? `Shared hub ${hubUrl.replace(/^https?:\/\//, '')} · signed in` : az?.hub?.signin ? 'Could not sign in to the shared hub' : az?.error ?? 'Shared hub not reachable', fix: hubUp ? undefined : setup + ' and check the review hub address and your work email', url: hubUrl } satisfies SourceInfo]),
      { id: 'aos', name: 'Agentic-OS', state: aos?.live ? 'ok' : 'warn', detail: aos?.live ? `Live board · ${aos.total ?? 0} task${aos.total === 1 ? '' : 's'}${aos.stale ? ` (${aos.stale} older than 3 weeks hidden)` : ''}` : `${aos?.signin ? 'Not signed in' : !conn?.aos.appUp ? 'Not reachable from here' : 'No direct line'} · showing the copy on this computer${aos?.newest ? `, last changed ${new Date(aos.newest).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : ''}`, fix: aos?.live ? undefined : aos?.signin ? 'Press Add to Agent OS on any ticket: its sign-in page opens once' : !conn?.aos.appUp ? 'Check the network or VPN' : 'Open the Cortex app', url: conn?.aos.url },
      { id: 'cadence', name: 'Cadence', state: cad?.ok ? 'ok' : conn?.cadence.up ? 'warn' : 'off', detail: cad?.ok ? `Connected as ${cad.user ?? 'you'} · plans, My Day sync and your team's days` : conn?.cadence.up ? (cad?.configured ? 'Reachable, but your session expired' : 'Reachable, but not signed in') : 'Not reachable from here (VPN or network?)', fix: cad?.ok ? undefined : conn?.cadence.up ? 'Open Settings, Connections, Cadence and press Connect' : 'Check the network or VPN', url: conn?.cadence.url },
      { id: 'tfs', name: 'TFS work items', state: tf.ok ? 'ok' : 'warn', detail: tf.ok ? `${items.size} items · states read from TFS` : `${items.size} items found from PRs and terminals · ${tf.error ?? 'states need a TFS token'}`, fix: tf.ok ? undefined : tf.configured ? tf.error : setup + ' and add a personal access token', url: conn?.tfs.base },
      { id: 'terminals', name: 'Claude terminals', state: local?.hiveUp ? 'ok' : 'warn', detail: `${terminals.length} terminals · ${terminals.filter((t) => t.state === 'working').length} working`, fix: local?.hiveUp ? undefined : 'Open Hivemind. If it is open, close Cortex and open it again.' },
    ]
    // Keka (read-only): anyone on approved leave today shows as 'on leave', not 'quiet'
    const today = ymd(new Date()), onLeave = new Set<string>(), leaves: NonNullable<OrgSnapshot['leaves']> = []
    for (const l of keka?.leaves ?? []) { const lm = members.find((x) => x.name.toLowerCase() === l.name.toLowerCase()); if (lm) leaves.push({ memberId: lm.id, from: l.from, to: l.to, type: l.type }); if (l.from <= today && today <= l.to) { const m = members.find((x) => x.name.toLowerCase() === l.name.toLowerCase()); if (m) { m.presence = 'leave'; onLeave.add(m.id) } } }
    sources.push({ id: 'keka', name: 'Keka (leave)', state: keka?.ok ? (keka.snapshot && Date.now() - (keka.at ?? 0) > 3 * 864e5 ? 'warn' : 'ok') : keka?.configured ? 'warn' : 'off', detail: keka?.ok && keka.snapshot ? `Your team's approved leave, read from Keka ${new Date(keka.at ?? 0).toLocaleDateString([], { day: 'numeric', month: 'short' })} · ${onLeave.size} on leave today · ${(keka.leaves ?? []).filter((l) => l.from > today).length} upcoming` : keka?.ok ? `Connected (read-only) · ${onLeave.size} on leave today · ${(keka.leaves ?? []).length} approved leaves in the next 2 weeks` : keka?.configured ? `Could not read leave: ${keka.error ?? 'unknown error'}` : 'Not connected: people on leave show as quiet', fix: keka?.ok ? (keka.snapshot ? 'A snapshot, not live. Ask Claude to "refresh leave" to update it, or get a Keka admin API key for automatic updates.' : undefined) : keka?.hint ?? 'Create ~/.cortex/keka.json (subdomain, clientId, clientSecret, apiKey)' })
    const links: LinkRef[] = [...repoPath.entries()].map(([n, path]) => ({ id: n, label: n, url: 'file://' + path }))
    this.snap = { source: 'bridge', syncedAt: Date.now(), azureAt: synced || undefined, me, sources, tfsBase: conn?.tfs.base, aosUrl: conn?.aos.url, hubUp, hubUrl, leaves, teams, members, prs, items: [...items.values()], sprints: [] as Sprint[], capacity: [] as Capacity[], terminals, links, deps: [] }
    this.at = Date.now(); return this.snap
  }
  override fetchTeams = async () => (await this.load()).teams
  override fetchMembers = async () => (await this.load()).members
  override fetchPRs = async () => (await this.load()).prs
  override fetchWorkItems = async () => (await this.load()).items
  override fetchSprints = async () => []
  override fetchCapacity = async () => []
  override fetchTerminals = async () => (await this.load()).terminals
  override fetchLinks = async () => (await this.load()).links
  override subscribe(onEvent: (e: ActivityEvent) => void) {
    // Real change feed: diff consecutive snapshots (new PR, vote change, merge/close). Service hooks replace this in Phase 8.
    let prev: Map<string, PullRequest> | null = null
    const t = setInterval(async () => {
      try {
        const s = await this.load(true), cur = new Map(s.prs.map((p) => [p.id, p])), name = (id: string) => s.members.find((m) => m.id === id)?.name ?? 'Someone'
        if (prev) {
          cur.forEach((p, id) => { const o = prev!.get(id); const tid = s.members.find((m) => m.id === p.authorId)?.teamId; if (!o) onEvent({ id: crypto.randomUUID(), at: Date.now(), type: 'pr.opened', actorId: p.authorId, teamId: tid, targetId: id, text: `${name(p.authorId)} opened #${id}` }); else if (o.status !== p.status && p.status === 'healthy') onEvent({ id: crypto.randomUUID(), at: Date.now(), type: 'pr.review', actorId: p.reviewerIds[0], peerId: p.authorId, teamId: tid, targetId: id, text: `#${id} approved` }) })
          prev.forEach((p, id) => { if (!cur.has(id)) onEvent({ id: crypto.randomUUID(), at: Date.now(), type: 'pr.merged', actorId: p.authorId, teamId: s.members.find((m) => m.id === p.authorId)?.teamId, targetId: id, text: `#${id} left the open list (merged or closed)` }) })
        }
        prev = cur
      } catch { /* offline: the sync pill shows it */ }
    }, 60_000)
    return () => clearInterval(t)
  }
}
/** Drop a leading work-item tag like "TFS-43227:" or "[Bug 123]" (the id is kept separately); leave other prefixes such as "[AK]" alone. */
const cleanTitle = (t: string) => (t.replace(/^\s*\[?\s*(?:TFS|bug|issue|task|item|wi|workitem)[-_ #:]*\d{4,6}\s*\]?\s*[:–-]?\s*/i, '').slice(0, 110) || t)
const snapBase = (c: Conn | null) => c?.tfs.base ?? ''

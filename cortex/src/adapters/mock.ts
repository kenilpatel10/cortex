import type { Adapter } from './types'
import type { ActivityEvent, Capacity, LinkRef, Member, PullRequest, Role, Sprint, Status, Team, Terminal, WorkItem } from '../core/models'

/** Seeded PRNG so mock data is identical on every launch (stable screenshots, reproducible bugs). */
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) }
const TEAMS: [string, string, string[]][] = [
  ['Frontend', '#6aa9ff', ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sana', 'Vihaan', 'Isha']],
  ['Backend', '#9d7bff', ['Arjun', 'Neha', 'Pranav', 'Riya', 'Tanvi', 'Yash', 'Zoya', 'Dev']],
  ['QA', '#3ddc97', ['Anika', 'Harsh', 'Kriti', 'Manav', 'Nisha', 'Om']],
  ['DevOps', '#ffb454', ['Ishaan', 'Jhanvi', 'Karan', 'Lavanya']],
  ['Platform', '#ff7aa8', ['Mohit', 'Naina', 'Parth', 'Rhea', 'Siddh']],
]
const REPOS = ['itsm-frontend', 'itsm-server', 'itsm-e2e', 'infra-charts', 'platform-sdk']
const TITLES = ['Add asset import wizard', 'Fix SLA timer drift', 'Refactor ticket list store', 'Harden tenant switch', 'Speed up CMDB graph', 'Migrate report builder', 'Cache catalog lookups', 'Fix approval email links']
const STATES = ['Open', 'To Do', 'In Process', 'In Review', 'Resolved', 'Closed']

export class MockAdapter implements Adapter {
  readonly id: string = 'mock'
  private r = rng(42)
  private teams: Team[] = []; private members: Member[] = []; private prs: PullRequest[] = []; private items: WorkItem[] = []
  private sprints: Sprint[] = []; private cap: Capacity[] = []; private terms: Terminal[] = []
  constructor() {
    const r = this.r
    TEAMS.forEach(([name, accent, names], ti) => {
      const team: Team = { id: `t${ti}`, name, accent, leadId: '', memberIds: [] }
      names.forEach((n, i) => {
        const role: Role = i === 0 ? 'lead' : 'member'
        const m: Member = { id: `m${ti}_${i}`, name: n, teamId: team.id, role, presence: (['online', 'online', 'busy', 'away', 'leave'] as const)[Math.floor(r() * 5)]!, activity: r(), capacityH: 6, loadH: 3 + r() * 5, skills: [] }
        this.members.push(m); team.memberIds.push(m.id); if (i === 0) team.leadId = m.id
      })
      this.teams.push(team)
      this.sprints.push({ id: `s${ti}`, name: `Sprint 26.12 · ${name}`, teamId: team.id, start: '2026-12-01', end: '2026-12-14', goal: `${name} delivery`, itemIds: [] })
    })
    let wi = 49000
    this.members.forEach((m) => {
      const n = 2 + Math.floor(r() * 4)
      for (let i = 0; i < n; i++) {
        const blocked = r() < 0.08
        const it: WorkItem = { id: String(wi++), title: TITLES[Math.floor(r() * TITLES.length)]!, kind: (['Task', 'Bug', 'Improvement'] as const)[Math.floor(r() * 3)]!, state: STATES[Math.floor(r() * STATES.length)]!, assigneeId: m.id, sprintId: `s${m.teamId.slice(1)}`, blocked, priority: (1 + Math.floor(r() * 4)) as 1 | 2 | 3 | 4, points: [1, 2, 3, 5, 8][Math.floor(r() * 5)]! }
        this.items.push(it)
        this.sprints.find((s) => s.id === it.sprintId)?.itemIds.push(it.id)
        if (r() < 0.45) {
          const reviewer = this.members[Math.floor(r() * this.members.length)]!
          const st: Status = blocked ? 'blocked' : r() < 0.3 ? 'healthy' : 'review'
          this.prs.push({ id: String(500 + this.prs.length), repo: REPOS[Math.floor(r() * REPOS.length)]!, title: it.title, authorId: m.id, reviewerIds: [reviewer.id], status: st, ci: r() < 0.12 ? 'fail' : r() < 0.3 ? 'running' : 'pass', ageDays: Math.floor(r() * 9), files: 1 + Math.floor(r() * 30), workItemId: it.id })
        }
        if (r() < 0.12) this.terms.push({ id: `term${this.terms.length}`, memberId: m.id, repo: REPOS[Math.floor(r() * REPOS.length)]!, state: (['working', 'waiting', 'idle'] as const)[Math.floor(r() * 3)]!, workItemId: it.id })
      }
      this.cap.push({ memberId: m.id, sprintId: `s${m.teamId.slice(1)}`, hoursPerDay: m.capacityH, leaveDays: m.presence === 'leave' ? 3 : 0, allocation: 0.8 })
    })
  }
  capabilities() { return { read: true, write: false, realtime: true } }
  fetchMembers = async () => this.members
  fetchTeams = async () => this.teams
  fetchPRs = async () => this.prs
  fetchWorkItems = async () => this.items
  fetchSprints = async () => this.sprints
  fetchBacklog = async () => this.items.filter((i) => !i.sprintId)
  fetchCapacity = async () => this.cap
  fetchTerminals = async () => this.terms
  fetchLinks = async (): Promise<LinkRef[]> => REPOS.map((r) => ({ id: r, label: r, url: '#' }))
  async updateWorkItem(): Promise<WorkItem> { throw new Error('Mock adapter is read-only; changes are proposed, not applied') }
  async moveToSprint(): Promise<void> { throw new Error('Mock adapter is read-only') }
  subscribe(onEvent: (e: ActivityEvent) => void) {
    const r = rng(7)
    const t = setInterval(() => {
      const m = this.members[Math.floor(r() * this.members.length)]!
      const pr = this.prs[Math.floor(r() * this.prs.length)]!
      const merged = r() < 0.35
      onEvent({ id: crypto.randomUUID(), at: Date.now(), type: merged ? 'pr.merged' : 'pr.review', actorId: m.id, peerId: pr.authorId, teamId: m.teamId, targetId: pr.id, text: merged ? `${m.name} merged #${pr.id}` : `${m.name} reviewed #${pr.id}` })
    }, 2500)
    return () => clearInterval(t)
  }
}

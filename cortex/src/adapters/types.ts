import type { ActivityEvent, Capacity, LinkRef, Member, OrgSnapshot, PullRequest, Sprint, Team, Terminal, WorkItem } from '../core/models'

export interface AdapterCaps { read: boolean; write: boolean; realtime: boolean }

/** Every data source implements this. Views and the store never talk to a source directly. */
export interface Adapter {
  readonly id: string
  capabilities(): AdapterCaps
  fetchMembers(): Promise<Member[]>
  fetchTeams(): Promise<Team[]>
  fetchPRs(): Promise<PullRequest[]>
  fetchWorkItems(): Promise<WorkItem[]>
  fetchSprints(): Promise<Sprint[]>
  fetchBacklog(): Promise<WorkItem[]>
  fetchCapacity(): Promise<Capacity[]>
  fetchTerminals(): Promise<Terminal[]>
  fetchLinks(): Promise<LinkRef[]>
  /** Writes are proposals: the caller shows a diff, the user confirms, then this runs. Read-only adapters throw. */
  updateWorkItem(id: string, patch: Partial<WorkItem>): Promise<WorkItem>
  moveToSprint(itemId: string, sprintId: string): Promise<void>
  subscribe(onEvent: (e: ActivityEvent) => void): () => void
}

export async function snapshot(a: Adapter, source: OrgSnapshot['source']): Promise<OrgSnapshot> {
  const [teams, members, prs, items, sprints, capacity, terminals, links] = await Promise.all([
    a.fetchTeams(), a.fetchMembers(), a.fetchPRs(), a.fetchWorkItems(), a.fetchSprints(), a.fetchCapacity(), a.fetchTerminals(), a.fetchLinks(),
  ])
  return { source, syncedAt: Date.now(), teams, members, prs, items, sprints, capacity, terminals, links, deps: [] }
}

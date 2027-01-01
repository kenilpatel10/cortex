export type Status = 'healthy' | 'review' | 'blocked' | 'active' | 'idle'
export type Role = 'admin' | 'lead' | 'member' | 'viewer'
export type Presence = 'online' | 'busy' | 'away' | 'leave'

export interface Team { id: string; name: string; accent: string; leadId: string; memberIds: string[] }
export interface Member { /** on the team you defined as yours */ mine?: boolean; /** in an Azure team, but on no open pull request: never suggested as a reviewer, and not counted as quiet */ noPr?: boolean; id: string; name: string; teamId: string; role: Role; presence: Presence; activity: number; capacityH: number; loadH: number; skills: string[] }
export interface Vote { name: string; vote: number; required: boolean }
/** A Lead Review Hub AI review of a PR. `active` = one running now; `last` = the most recent finished one. */
export interface ReviewState { id: number; status: string; verdict?: string; counts?: { BLOCKER: number; MAJOR: number; MINOR: number }; trigger?: string }
export interface PullRequest {
  id: string; repo: string; title: string; authorId: string; reviewerIds: string[]; status: Status; ci: 'pass' | 'fail' | 'running' | 'none'; ageDays: number; files: number; url?: string; workItemId?: string
  /** Real-source detail (Azure DevOps via Lead Review Hub). Absent on sample data. */
  source?: string; target?: string; votes?: Vote[]; threadsActive?: number; threadsTotal?: number; conflicts?: number; behind?: number; add?: number; del?: number
  needsMe?: boolean; repliesToMe?: number; rid?: string; repoPath?: string; blockReason?: string
  /** Lead Review Hub AI-review status for this PR. */
  review?: { active: ReviewState | null; last: ReviewState | null; auto?: boolean; stale?: boolean } | null
}
export interface WorkItem { id: string; title: string; kind: 'Task' | 'Bug' | 'Improvement'; state: string; assigneeId?: string; sprintId?: string; blocked: boolean; priority: 1 | 2 | 3 | 4; points: number; url?: string }
export interface Sprint { id: string; name: string; teamId: string; start: string; end: string; goal: string; itemIds: string[] }
export interface Capacity { memberId: string; sprintId: string; hoursPerDay: number; leaveDays: number; allocation: number }
export interface Terminal { id: string; memberId: string; repo: string; state: 'working' | 'waiting' | 'idle' | 'done' | 'failed'; workItemId?: string; name?: string; repoPath?: string; agent?: string; since?: number }
export interface LinkRef { id: string; memberId?: string; label: string; url: string }
export interface ActivityEvent { id: string; at: number; type: 'pr.opened' | 'pr.merged' | 'pr.review' | 'item.moved' | 'item.blocked' | 'build.failed' | 'presence'; actorId?: string; peerId?: string; teamId?: string; targetId?: string; text: string }
export interface Dependency { fromItemId: string; toItemId: string; blocked: boolean }

export type SourceState = 'ok' | 'warn' | 'off'
export interface SourceInfo { id: 'azure' | 'hub' | 'aos' | 'cadence' | 'tfs' | 'terminals' | 'keka'; name: string; state: SourceState; detail: string; fix?: string; url?: string }
export interface OrgSnapshot {
  source: 'mock' | 'bridge'
  me?: string; sources?: SourceInfo[]; tfsBase?: string; aosUrl?: string; hubUp?: boolean; hubUrl?: string
  syncedAt: number
  /** When Lead Review Hub last synced Azure (ms). The age of the PR data, not of this page. */
  azureAt?: number
  /** Approved leave from Keka, matched to people (read only). */
  leaves?: { memberId: string; from: string; to: string; type: string }[]
  teams: Team[]; members: Member[]; prs: PullRequest[]; items: WorkItem[]; sprints: Sprint[]
  capacity: Capacity[]; terminals: Terminal[]; links: LinkRef[]; deps: Dependency[]
}

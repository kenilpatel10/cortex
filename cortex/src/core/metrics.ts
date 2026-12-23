import type { Member, OrgSnapshot } from './models'

/** Presence is not real status. On live data it is inferred from PR activity, and the words say so. */
export const presenceText = (o: OrgSnapshot, p: Member['presence']): string => (o.source === 'bridge' ? { online: 'active', busy: 'busy', away: 'quiet', leave: 'on leave' }[p] : p)
export const presenceWhy = (o: OrgSnapshot, p: Member['presence']): string => (o.source === 'bridge' ? { online: 'opened a PR in the last 7 days', busy: 'owes 4 or more reviews', away: 'no PR opened in the last 7 days', leave: 'on leave' }[p] : 'sample data')

export interface TeamMetrics { teamId: string; members: number; online: number; openPRs: number; blocked: number; failedCI: number; activity: number; health: number }
export interface OrgMetrics { openPRs: number; mergedToday: number; blocked: number; failedBuilds: number; online: number; teams: TeamMetrics[] }

/** Data -> visual mapping lives here, in one place: activity drives brightness, blocked/fail drive urgency. */
export function metrics(o: OrgSnapshot): OrgMetrics {
  const teams = o.teams.map((t): TeamMetrics => {
    const ms = o.members.filter((m) => m.teamId === t.id), ids = new Set(ms.map((m) => m.id))
    const prs = o.prs.filter((p) => ids.has(p.authorId)), its = o.items.filter((i) => i.assigneeId && ids.has(i.assigneeId))
    // an item derived from a blocked PR is the same blocker, so count it once
    const blockedPR = prs.filter((p) => p.status === 'blocked'), blocked = blockedPR.length + its.filter((i) => i.blocked && !blockedPR.some((p) => p.workItemId === i.id)).length
    const failedCI = prs.filter((p) => p.ci === 'fail').length
    const activity = ms.length ? ms.reduce((a, m) => a + m.activity * (m.presence === 'leave' ? 0.2 : 1), 0) / ms.length : 0
    const health = Math.max(0, 1 - (blocked * 0.7 + failedCI * 0.5) / Math.max(1, ms.length))
    return { teamId: t.id, members: ms.length, online: ms.filter((m) => m.presence === 'online' || m.presence === 'busy').length, openPRs: prs.length, blocked, failedCI, activity, health }
  })
  return {
    openPRs: o.prs.filter((p) => p.status !== 'healthy').length, mergedToday: o.prs.filter((p) => p.status === 'healthy').length,
    blocked: teams.reduce((a, t) => a + t.blocked, 0), failedBuilds: teams.reduce((a, t) => a + t.failedCI, 0), online: teams.reduce((a, t) => a + t.online, 0), teams,
  }
}

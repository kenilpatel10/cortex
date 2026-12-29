import { D } from '../core.mjs'
const OVER = ['done', 'failed', 'cancelled', 'interrupted']
export default {
  kind: 'review', stops: true, outside: 'Starts one AI review of the pull request (by Cortex itself, or on the review hub when one is switched on). Nothing is posted to Azure',
  does: 'Starts the review of the pull request, or follows one that is already running. The job then follows it until the result is in.',
  async run(j) {
    if (j.review?.id) return 'Already started.'
    const d = await D.prDetail(j.pr.id), a = d.ok ? d.pr.review?.active : null
    if (a && !OVER.includes(a.status)) { j.review = { id: a.id, status: a.status, phase: a.phase || '' }; return 'A review of it was already running, so I follow that one.' }
    const r = await D.review.start(j.pr.id, j.mode); if (!r.ok) throw new Error(r.why || 'The review did not start.')
    j.review = { id: r.review.id, status: r.review.status, phase: r.review.phase || '' }; return 'The review has started. You are told when the result is in.'
  },
}

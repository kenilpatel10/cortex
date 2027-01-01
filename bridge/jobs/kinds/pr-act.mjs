import { D, change, step, str } from '../core.mjs'
import { add } from '../run.mjs'
export const VOTES = { approve: [10, 'Approve'], suggestions: [5, 'Approve with suggestions'], wait: [-5, 'Wait for the author'], reject: [-10, 'Reject'], reset: [0, 'Take your vote back'] }
export default {
  name: 'pr-act', follow: false, wait: { typed: 0, spoken: 0 },
  does: 'Comments on a pull request, answers in one of its discussions, gives your vote or asks somebody to review. Others see it, so it always shows first and waits for your press.',
  match: () => false,
  /** Only the Ask AI makes it: { pr: the pull request, act, text, thread, vote, who, name }. */
  make(b) {
    const p = b.pr, v = VOTES[b.vote]; if (!p?.id || !D.prDo) return { ok: false, why: 'Which pull request?' }
    const text = str(b.text, 3500), m = b.act === 'vote' ? v && { act: 'vote', vote: v[0] } : b.act === 'reviewer' ? b.who && { act: 'reviewer', who: b.who } : text.length > 1 && { act: 'comment', text, ...(b.thread ? { thread: String(b.thread) } : {}) }
    if (!m) return { ok: false, why: 'Something is missing: a text, a vote or a person.' }
    const what = m.act === 'vote' ? `${v[1]}: PR ${p.id}` : m.act === 'reviewer' ? `Ask ${str(b.name, 60)} to review PR ${p.id}` : `${m.thread ? 'Reply' : 'Comment'} on PR ${p.id}`
    return { ok: true, job: add({ kind: this.name, title: what, said: str(b.said, 1500), brief: '', pr: { id: p.id, title: str(p.title, 160), repo: p.repo, url: p.url }, make: m, project: null, branch: '', facts: `“${str(p.title, 90)}”${p.author ? ', by ' + str(p.author, 60) : ''}. Others will see this on Azure.`, steps: [step('pract', what)], auto: 0, grave: true }) }
  },
  async edit(j, b) { const text = str(b.make?.text, 3500); if (j.make.act !== 'comment') return 'This can no longer be changed.'; if (!text) return 'The comment is empty.'; j.make = { ...j.make, text }; change(); return '' },
}

import { D } from '../core.mjs'
export default {
  kind: 'pract', stops: true, outside: 'Azure DevOps: one comment, reply, vote or reviewer on one pull request, as you',
  does: 'Does to the pull request what the card says, after your press. Done once: run again, it does not write a second time.',
  async run(j) { if (j.sent) return 'Already done.'; const m = j.make, r = await D.prDo(m.act, String(j.pr.id), m); if (!r?.ok) throw new Error(r?.why || 'Azure did not take it.'); j.sent = Date.now(); return m.act === 'vote' ? 'Your vote is in.' : m.act === 'reviewer' ? 'Asked to review.' : 'Posted.' },
}

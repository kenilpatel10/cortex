import { D, step, str } from '../core.mjs'
import { add } from '../run.mjs'
import { self } from '../local.mjs'
import work from './work.mjs'
const MODES = ['full', 'quick', 'recheck'], words = (r) => { const c = r.counts || {}, n = [c.BLOCKER && c.BLOCKER + ' blocker', c.MAJOR && c.MAJOR + ' major', c.MINOR && c.MINOR + ' minor'].filter(Boolean).join(', '); return String(r.verdict || 'done').replace(/_/g, ' ').toLowerCase() + (n ? ': ' + n : '') }
/** What a finished review found, in a few lines: for the answer in Ask, the card and the phone. */
export const reviewLines = (r) => (r.findings || []).filter((f) => f.state !== 'drop').slice(0, 6).map((f) => `${f.sev}: ${f.title}${f.file ? ` (${f.file}${f.line ? ':' + f.line : ''})` : ''}`)
export const reviewWords = words
const RX = /^(?:please )?(?:run |start |do )?(?:a |the )?(quick |full )?(review|recheck|check)(?: of| on| for)? (?:the )?(?:pr|pull request) ?#?(\d{2,6})$/, RES = /^(?:please )?(?:show |get |give me |tell me )?(?:the )?review (?:result|results|findings)(?: of| on| for)? (?:the )?(?:pr|pull request) ?#?(\d{2,6})$/
export default {
  name: 'pr-review', wait: { typed: 6000, spoken: 10000 },
  does: 'Runs the AI review of one open pull request on Lead Review Hub, follows it, and brings back the verdict and what it found. Or only tells what the last review found. Nothing is posted to Azure from here. Without a hub, the review is done by Claude in a terminal instead.',
  fields: '"hub_review":""|"full"|"quick"|"recheck"|"result"',
  rules: ['hub_review is set only when the lead asks to review a pull request, to run or start its review, or asks what its review found, and asks for nothing else about it: "full" for a review, "quick" when they say quick, "recheck" when they ask to review again after changes, "result" when they only want what the last review found. When they ask for a Claude terminal, or to fix, correct or change something, hub_review is empty.'],
  match: (f) => [...MODES, 'result'].includes(f.hub_review) && !f.change_code && !f.server && !f.tfs_new,
  quickDoes: '"review pr 722", "run quick review on pull request 722", "recheck pr 722": the review runs on the review hub. "review result of pr 722": what the last review found. Only with a review hub connected.',
  quick(t, c) {
    if (!c.hub) return null; const m = RX.exec(t), r = m ? null : RES.exec(t); if (r) return { act: 'new', ticket: '', hub_review: 'result' }
    return m && c.pr && String(c.pr.id) === m[3] ? { act: 'new', ticket: '', hub_review: m[2] === 'recheck' ? 'recheck' : m[1]?.trim() === 'quick' ? 'quick' : 'full' } : null
  },
  async plan(f, c) {
    let pr = c.pr; if (!pr) { // a pull request open on the lead's screen counts as named
      const n = c.prN || /#(\d{1,7})/.exec(String(c.ctx?.pr || ''))?.[1]; if (!n) return c.say('Which pull request? Give me its number.')
      pr = ((await self('/api/azure'))?.prs || []).find((x) => String(x.id) === String(n)); if (!pr) return c.say(`Pull request ${str(n, 12)} is not among the open ones. It may be merged, closed or a draft.`)
    }
    // no review hub: the review is Claude's, in a terminal, as before
    if (!c.hub) { if (f.hub_review === 'result') return c.say('There is no review hub connected, so there is no stored review to read. Say "review pr ' + pr.id + '" and Claude reviews it in a terminal.'); c.pr = pr.source ? pr : c.pr; if (!/\brev(?:iew|eiw|ew)/i.test(c.brief)) c.brief = `Review pull request ${pr.id} "${str(pr.title, 120)}" in ${pr.repo}. Do not change any code: report what you find.`; return work.plan({ ...f, project: f.project || pr.repo, claude: true, change_code: false }, c) }
    const d = await D.prDetail(pr.id), last = d.ok ? d.pr.review?.last : null, active = d.ok ? d.pr.review?.active : null
    if (f.hub_review === 'result') {
      if (active) return c.say(`A review of pull request ${pr.id} is running now${active.phase ? ' (' + String(active.phase).toLowerCase() + ')' : ''}. You get a notification when it is ready.`)
      if (!last || last.status !== 'done') return c.say(`Pull request ${pr.id} has no finished review yet. Say "review pr ${pr.id}" to run one.`)
      const l = reviewLines(last); return c.say(`The last review of pull request ${pr.id} "${str(pr.title, 90)}" says ${words(last)}.${l.length ? '\n' + l.map((x) => '- ' + x).join('\n') : ' It found nothing to change.'}`)
    }
    const mode = MODES.includes(f.hub_review) ? f.hub_review : 'full'
    return { ok: true, job: add({ kind: this.name, title: `Review PR ${pr.id} ${str(pr.title, 60)}`, said: c.text, brief: '', pr: { id: pr.id, rid: pr.rid, title: str(pr.title, 160), repo: pr.repo, url: pr.url }, mode, project: null, branch: '', steps: [step('review', active ? 'Follow the review that is already running' : `Run a ${mode === 'recheck' ? 'recheck' : mode + ' review'} on the review hub`)], facts: `${pr.repo}${pr.author ? ', by ' + pr.author : ''}. Nothing is posted to Azure from here.`, auto: c.wait(this), grave: c.grave }) }
  },
}

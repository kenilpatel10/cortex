import { str } from '../core.mjs'
import { report } from '../report.mjs'
export default {
  name: 'update', wait: { typed: 0, spoken: 0 }, answers: true,
  does: 'Answers "what is the update on this?", for example when somebody asks you for it: reads the Claude sessions (also of closed terminals), the jobs, the branches, the open pull requests and the ticket, says whether the analysis is done, and writes the update. It only reads, and sends nothing.',
  fields: '"update":null or {"about":"the work the update is about, in the lead\'s words: its subject and any names, 2 to 12 words; empty when only a ticket number was given","for":"who asked for it, as the lead named them, or empty"}',
  rules: ['update is filled only when the lead wants to know where some work stands: an update, the status, the progress, whether the analysis or the fix is done, a report of what was found, often because somebody asked them for it ("Amit sir is asking for the update on ..."). It reads what was already done and starts nothing: claude, change_code, server and new_branch are false and act is "none". When the lead asks to do, check or analyse something now, update is null.'],
  match: (f) => !!(f.update && typeof f.update === 'object') && !f.change_code && !f.server && !f.tfs_new && !f.tfs_edit && !f.aos_task,
  async plan(f, c) {
    const { ticket, tk } = c.ticket(f), shown = !ticket && /\b(this|it|that)\b/i.test(c.text) && c.shown ? c.shown : '', n = ticket || shown, t = tk || c.cand.find((x) => String(x.id) === n), about = str(f.update.about, 300) || (t ? t.title : '')
    if (!n && !about) return c.say('Which work is the update about? Give me the ticket number or a few words about it.')
    return c.say((await report(c, about, n, t, str(f.update.for, 40))).text)
  },
}

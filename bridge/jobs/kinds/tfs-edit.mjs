import { D, jobs, recent, step, str } from '../core.mjs'
import { add, startNow } from '../run.mjs'
import { named } from '../rules.mjs'
/** "it", "this ticket", "the same one": the ticket Cortex made or changed last, within two hours. */
const last = () => { if (recent.id && Date.now() - recent.at < 7200000) return recent.id; const j = jobs.find((x) => (x.kind === 'tfs-new' && x.made?.id) || (x.kind === 'tfs-edit' && x.ticket && x.state !== 'ready')); return j && Date.now() - j.at < 7200000 ? String(j.made?.id || j.ticket) : '' }
const IT = /\b(it|this|that|same|the (?:ticket|bug|task|story|item|one))\b/i, WHO = "([a-z][a-z .'-]{1,60}?)"
export default {
  name: 'tfs-edit', wait: { typed: 6000, spoken: 10000 },
  does: 'Changes one existing work item in TFS through its API, as you: who it is assigned to, its state, title, description, priority, fix version, tags, parent, or adds a comment. TFS is asked first whether it would take the change, so an unknown person or state is told before anything changes. No Claude terminal.',
  fields: '"tfs_edit":null or {"ticket":"digits, or \\"last\\" when the lead says it, this or that about the ticket just created or changed","assign":"me, a person\'s name, nobody, or empty","state":"the state to move it to, or empty","title":"new title or empty","description":"new text or empty","append":true|false,"comment":"a comment to add, or empty","priority":"1 to 4 or empty","fix_version":"like 8.7.10 or empty","tags":"tags to add, comma separated, or empty","parent":"digits or empty"}',
  rules: ['tfs_edit is filled only when the lead asks to CHANGE an existing item in TFS: assign or reassign it, move, close, resolve or reopen it, rename it, change or add to its description, set its priority or fix version, tag it, put it under another ticket, or comment on it. Otherwise it is null. Then act is "new", and claude, change_code, server and new_branch are false. Only what the lead asked to change is filled; everything else is empty. ticket: the number said, or "last" when the lead says it, this, that or names no number right after an item was created or changed. assign: the person\'s name as said, with spelling put right, "me" for the lead, "nobody" to unassign. description: the text in clear English; append is true when the lead says add to it, false when they say change or replace it. comment: the comment in clear English, adding nothing.'],
  match: (f) => !!(f.tfs_edit && typeof f.tfs_edit === 'object' && ['assign', 'state', 'title', 'description', 'comment', 'priority', 'fix_version', 'tags', 'parent'].some((k) => str(f.tfs_edit[k]))),
  quickDoes: '"assign 1234 to Pankaj Bhanderi", "assign it to me", "close ticket 1234", "move it to Active", "comment on 1234: text"',
  /** Sentences that can mean only one thing: assign, a state word, or a comment, on a number that was said or on "it". */
  quick(t) {
    const tk = (w) => (/^\d{1,7}$/.test(w || '') ? w : 'last'), T = '(?:(?:ticket|bug|task|story|item|tfs)\\s*#?\\s*)?(\\d{1,7}|it|this|that)'
    let m = new RegExp(`^(?:please )?(?:re)?assign ${T} to ${WHO}$`).exec(t); if (m) return { act: 'new', tfs_edit: { ticket: tk(m[1]), assign: m[2] } }
    m = new RegExp(`^(?:please )?(close|resolve|reopen) ${T}$`).exec(t); if (m) return { act: 'new', tfs_edit: { ticket: tk(m[2]), state: m[1] } }
    m = new RegExp(`^(?:please )?(?:move|set|mark|change) ${T} (?:to|as|state to) ([a-z][a-z ]{1,30})$`).exec(t); if (m && !/\b(me|him|her|them)\b/.test(m[2])) return { act: 'new', tfs_edit: { ticket: tk(m[1]), state: m[2] } }
    return null
  },
  async plan(f, c) {
    const e = f.tfs_edit, given = named(c.text), bare = (c.text.match(/\b\d{3,7}\b/g) || []), n = str(e.ticket), said = c.text + ' ' + String(c.ctx?.chat || '')
    // the number must have been said, be on screen, or be the item made or changed just before; one the AI thought of is not used
    const direct = /^\d{1,7}$/.test(n) && (given.includes(n) || bare.includes(n) || (n.length > 3 && said.includes(n))) ? n : given.length === 1 ? given[0] : bare.length === 1 ? bare[0] : '', fromLast = !direct && (n === 'last' || IT.test(c.text) || !/\d/.test(c.text)), idSaid = direct || (fromLast ? last() || c.shown : '')
    let id = idSaid
    // "create a ticket ..." and straight after it "assign it to ...": the new ticket may still be counting down. It is started now, and this waits for its number
    if (!id || fromLast) { const p = jobs.find((x) => x.kind === 'tfs-new' && !x.made && (x.state === 'ready' || x.state === 'running') && Date.now() - x.at < 300000)
      if (p) { if (p.grave) return c.say('The new ticket still waits for your press, because one with the same title exists. Press Start on its card, then say this again.'); startNow(p.id); for (let i = 0; i < 80 && !p.made && !['failed', 'cancelled', 'gone'].includes(p.state); i++) await new Promise((r) => setTimeout(r, 250)); if (!p.made) return c.say('The new ticket is not created yet, so I have not changed anything. Say it again when its card says Created.'); id = String(p.made.id) } }
    if (!id) return c.say('Which ticket should I change? Give me its number.')
    const par = str(e.parent), fv = str(e.fix_version, 20)
    const ch = { assign: /^(me|myself|i)$/i.test(str(e.assign)) ? 'me' : str(e.assign, 80), state: str(e.state, 40), title: str(e.title, 250), description: str(e.description, 8000), append: e.append === true, comment: str(e.comment, 4000), priority: /^[1-4]$/.test(str(e.priority)) ? str(e.priority) : '', fixVersion: fv && said.includes(fv) ? fv : '', tags: str(e.tags, 200), parent: /^\d{1,7}$/.test(par) && par !== id && said.includes(par) ? par : '' }
    const v = await D.tfsEdit(id, ch, true); if (!v.ok) return c.say('I have not changed anything. ' + v.error)
    const what = v.did.join(', ').replace(/^./, (x) => x.toLowerCase())
    return { ok: true, job: add({ kind: this.name, said: c.text, brief: '', ticket: id, edit: ch, title: `${v.type} ${id}: ${what}`.slice(0, 90), facts: `"${v.title}". ${v.did.join('. ')}.`, tfs: { title: v.title, type: v.type, state: v.state },
      steps: [step('tfsedit', `Change ${v.type} ${id} in TFS: ${what}`, [`"${v.title}"`, ch.description && 'Description:\n' + ch.description, ch.comment && 'Comment:\n' + ch.comment].filter(Boolean).join('\n'))], auto: c.wait(this) }) }
  },
}

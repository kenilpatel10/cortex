import { step, str } from '../core.mjs'
import { add, startNow } from '../run.mjs'
import { self } from '../local.mjs'
import { AOS, numbers } from '../rules.mjs'
export default {
  name: 'agent-os', wait: { typed: 6000, spoken: 10000 },
  does: 'Adds an existing ticket to Agent OS through its API, waiting in the backlog. It never starts the task: you do. No Claude terminal.',
  fields: '"agent_os":true|false',
  rules: ['agent_os is true only when the lead says to add it to Agent OS ("agents o", "agent os", "squad board").'],
  match: (f) => !!f.agent_os && !f.claude && !f.server,
  quickDoes: '"add 37101 to agent os", "create agent os task for 37101": one ticket number, Agent OS named, and nothing else asked.',
  quick(t, c) {
    const n = numbers(t), id = n.length === 1 ? n[0] : !n.length && c.shown ? c.shown : ''
    if (!id || !AOS.test(t) || !/\b(add|create|put|send|move|push)\b/.test(t) || /\b(fix|check|review|look|server|branch|claude|start|run|test|pr|tfs|bug|new ticket)\b/.test(t.replace(AOS, ''))) return null
    return { act: 'new', ticket: id, agent_os: true }
  },
  /** { ticket } from the Add to Agent OS button. The press is the go-ahead, so it runs at once. */
  async make(b) {
    const ticket = str(b.ticket, 10); if (!/^\d{3,7}$/.test(ticket)) return { ok: false, why: 'That is not a ticket number.' }
    const t = await self('/api/tfs/item?id=' + ticket); if (!t?.ok) return { ok: false, why: `I could not read ticket ${ticket} in TFS, so nothing was added.` }
    const r = { ok: true, job: add({ kind: this.name, title: `${ticket} ${String(t.item.title).slice(0, 70)}`, said: 'Add to Agent OS (button)', brief: '', ticket, project: null, branch: '', steps: [step('ticket', `Read ticket ${ticket}`), step('aos', 'Add it to Agent OS, waiting in the backlog')], by: 'button', auto: 0 }) }; startNow(r.job.id); return r
  },
  async plan(f, c) {
    const { ticket, tk } = c.ticket(f); if (!ticket) return c.say('Which ticket? Give me its number.')
    if (!tk) return c.say(c.unread(ticket))
    // a branch named for the task is passed on to Agent OS; no folder is made for it here
    const b = f.branch ? c.rf.find((x) => x.name === f.branch) : null; if (f.branch && !b) return c.say(`I could not find a branch called "${str(f.branch, 80)}". Give me its exact name.`)
    const title = str(f.title, 80) || tk.title.slice(0, 80)
    return { ok: true, job: add({ kind: this.name, title: title.includes(ticket) ? title : `${ticket} ${title}`, said: c.text, brief: '', ticket, project: b ? { name: b.project, path: b.path } : null, branch: b?.name || '', steps: [step('ticket', `Read ticket ${ticket}`), step('aos', 'Add it to Agent OS, waiting in the backlog')], auto: c.wait(this), grave: c.grave }) }
  },
}

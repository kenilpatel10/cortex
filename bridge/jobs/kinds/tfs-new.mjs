import { change, D, step, str } from '../core.mjs'
import { add, startNow } from '../run.mjs'
/** Put on the job what its card shows for a checked item. `v` is what TFS answered when asked whether it would take it. */
function dress(j, m, v) {
  const twin = v.twin ? `Ticket ${v.twin} already has exactly this title. Start only if you want a second one.` : ''
  Object.assign(j, { title: `New ${v.type}: ${v.title}`.slice(0, 90), make: { ...m, type: v.type }, twin,
    facts: [v.assign ? 'Assigned to ' + v.assign : 'Not assigned to anyone', v.parent && `Under ${v.parent}${v.parentTitle ? ' "' + v.parentTitle + '", with its area and sprint' : ''}`, v.fixVersion && 'Fix version ' + v.fixVersion, v.priority && 'Priority ' + v.priority, v.note].filter(Boolean).join('. ') + '.' })
  Object.assign(j.steps[0], { text: `Create a ${v.type} in TFS: "${v.title}"`, detail: [twin, m.description, j.facts].filter(Boolean).join('\n') }); return j
}
export default {
  name: 'tfs-new', wait: { typed: 10000, spoken: 15000 },
  does: 'Creates one new work item in TFS through its API, as you. TFS is asked first whether it would take it, so a missing field or an unknown person is told before anything is made. No Claude terminal.',
  fields: '"tfs_new":null or {"type":"one of TFS ITEM KINDS","title":"ticket title","description":"text","assign":"me, a person\'s name, or empty","parent":"digits or empty","fix_version":"like 8.7.10 or empty","priority":"1 to 4 or empty"}',
  rules: ['tfs_new is filled only when the lead asks to create, add, raise or log a NEW item in TFS (also said "new tfs", "dev azure", "azure devops", "new ticket", "new bug", "new task", "new story"). Otherwise it is null. Then act is "new" and "ticket" is empty. type: the kind the lead named, else Bug for something that is broken, else the kind from TFS ITEM KINDS that fits a new requirement. title: a short ticket title in correct English. description: always written, never empty: a proper ticket description in clear English made from what the lead said. First one or two sentences that say what is wrong or what is needed. Then, only for what the lead actually said, short lines that start with \"Steps:\", \"Expected:\", \"Actual:\" or \"Notes:\". No fact, number, name or version the lead did not say. assign: "me" only if the lead said to assign it to them, a name only if one was named. parent: only if the lead said under, inside or child of a ticket number. fix_version and priority only if the lead said them.'],
  match: (f) => !!(f.tfs_new && typeof f.tfs_new === 'object' && str(f.tfs_new.title)),
  async plan(f, c) {
    // a number, version or priority the lead never said is not used
    const mk = f.tfs_new, par = str(mk.parent), fv = str(mk.fix_version, 20), said = c.text + ' ' + String(c.ctx?.chat || '') // an answer to a question the app asked: what was said before it counts too
    const m = { type: str(mk.type, 40) || 'Task', title: str(mk.title, 250), description: str(mk.description, 8000), assign: /^(me|myself|i)$/i.test(str(mk.assign)) ? 'me' : str(mk.assign, 80), parent: /^\d{3,7}$/.test(par) && said.includes(par) ? par : '', fixVersion: fv && said.includes(fv) ? fv : '', priority: /^[1-4]$/.test(str(mk.priority)) ? str(mk.priority) : '' }
    const v = await D.tfsNew(m, true); if (!v.ok) return c.say('I have not created anything. ' + v.error)
    const steps = [step('tfsnew', '')]; if (f.agent_os) steps.push(step('aos', 'Then add it to Agent OS, waiting in the backlog'))
    // a ticket with the same title waits for your press instead of counting down
    return { ok: true, job: add(dress({ kind: this.name, said: c.text, brief: '', steps, kinds: await D.tfsKinds(), auto: v.twin ? 0 : c.wait(this), grave: !!v.twin }, m, v)) }
  },
  /** Made by a button whose own card showed the title and the text: the press is the go-ahead. A twin still waits for a second press. */
  async make(b) {
    const m = { type: str(b.make?.type, 40) || 'Task', title: str(b.make?.title, 250), description: str(b.make?.description, 8000), assign: '', parent: '', fixVersion: '', priority: '' }; if (!m.title) return { ok: false, why: 'It needs a title.' }
    const v = await D.tfsNew(m, true); if (!v.ok) return { ok: false, why: 'Nothing was created. ' + v.error }
    const r = { ok: true, job: add(dress({ kind: this.name, said: str(b.said, 300), brief: '', steps: [step('tfsnew', '')], kinds: await D.tfsKinds(), auto: 0, grave: !!v.twin, ...(b.pressed ? { by: 'button' } : {}) }, m, v)) }
    if (b.pressed && !v.twin) startNow(r.job.id); return r
  },
  /** A change made on the card before it starts: kind of item, title or text. TFS is asked again, and nothing changes if it would refuse. */
  async edit(j, b) {
    const m = { ...j.make, type: str(b.make?.type, 40) || j.make.type, title: str(b.make?.title, 250), description: str(b.make?.description, 8000) }; if (!m.title) return 'It needs a title.'
    const v = await D.tfsNew(m, true); if (!v.ok) return 'Not changed. ' + v.error
    dress(j, m, v); delete j.startsAt; j.grave = !!v.twin; change(); return ''
  },
}

import { D } from '../core.mjs'
export default {
  kind: 'aos', outside: 'Agent OS: adds one task to the backlog, as you. It never starts it.',
  does: 'Adds the ticket, or a task written up from what you said, to Agent OS through its API. One that is already there is not added again.',
  async run(j, s) {
    const free = j.task && typeof j.task === 'object', r = free ? await D.aosTask(j.task) : await D.aosAdd(j.ticket, { ...(j.branch ? { branch: j.branch } : {}), ...(j.base ? { base: j.base } : {}) })
    j.need = r.ok ? undefined : r.signin ? 'signin' : r.noshell ? 'noshell' : undefined
    if (r.ok) { j.aos = { id: r.task.id, url: r.url, status: r.task.status, existed: !!r.existed }; return r.existed ? 'It was already there, so I did not add it again.' : 'Added. Nothing runs until you start it.' }
    if (r.signin) { s.state = 'you'; return 'Sign in to Agent OS once, then I add it.' }
    if (r.noshell) { s.state = 'you'; return r.error }
    throw new Error(r.error || 'Agent OS did not answer')
  },
}

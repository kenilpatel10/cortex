import { D } from '../core.mjs'
export default {
  kind: 'aosstart', stops: true, outside: 'Agent OS: starts the first AI stage of one task, as you. This uses paid AI time',
  does: 'Starts a task that is waiting in the Agent OS backlog. Only ever after your own press.',
  async run(j, s) {
    if (j.started) return 'Already started.'
    const r = await D.aosStart(j.task); j.need = r.signin ? 'signin' : undefined; if (r.ok) { j.started = Date.now(); return 'Started. Its stages show as they change.' }
    if (r.signin) { s.state = 'you'; return 'Sign in to Agent OS once, then press Start again.' }
    throw new Error(r.error || 'Agent OS did not start it.')
  },
}

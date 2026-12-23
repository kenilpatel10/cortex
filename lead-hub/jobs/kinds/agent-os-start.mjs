import { step, str } from '../core.mjs'
import { add, startNow } from '../run.mjs'
export default {
  name: 'agent-os-start', wait: { typed: 0, spoken: 0 }, follow: false,
  does: 'Starts one task that waits in the Agent OS backlog. It uses paid AI time, so it never counts down and is never started from a sentence: only from your press on Start in Agent OS.',
  match: () => false,
  /** { task, title } from the Start in Agent OS button. The press is the go-ahead, so it runs at once. */
  make(b) {
    const task = str(b.task, 80); if (!/^[\w-]{1,80}$/.test(task)) return { ok: false, why: 'I do not know which task to start.' }
    const r = { ok: true, job: add({ kind: this.name, title: `Start in Agent OS: ${str(b.title, 70) || 'task ' + task}`, said: 'Start in Agent OS (button)', brief: '', task, steps: [step('aosstart', 'Start its first stage in Agent OS')], by: 'button', auto: 0 }) }; startNow(r.job.id); return r
  },
}

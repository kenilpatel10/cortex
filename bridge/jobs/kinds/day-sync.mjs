import { step } from '../core.mjs'
import { add, startNow } from '../run.mjs'
export default {
  name: 'day-sync', wait: { typed: 0, spoken: 0 }, follow: false,
  does: 'Sends your day plan to Cadence. Made by the Save and Submit buttons of My Day and by quick log: the press is the go-ahead, so it runs at once.',
  match: () => false,
  make(b) {
    const p = b.payload; if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(p.date || '') || !Array.isArray(p.items) || p.items.length > 200) return { ok: false, why: 'That is not a day I can send.' }
    const r = { ok: true, job: add({ kind: this.name, title: `${p.lock ? 'Submit' : 'Save'} ${p.date} to Cadence`, said: 'My Day', brief: '', payload: p, steps: [step('cadence', `Send ${p.items.length} line${p.items.length === 1 ? '' : 's'} to Cadence`)], by: 'button', auto: 0 }) }; startNow(r.job.id); return r
  },
}

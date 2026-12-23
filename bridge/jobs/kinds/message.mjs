import { change, D, jobs, mayAuto, step, str } from '../core.mjs'
import { add, startNow } from '../run.mjs'
const AGAIN = 30 * 60000
export default {
  name: 'message', wait: { typed: 6000, spoken: 10000 }, follow: false,
  does: 'Sends one Teams message to one person or chat, as you. The page writes the message from what you typed; this job shows it, counts down, sends it and says whether it went. It counts down only for one person it is sure of; a group, an unsure match or the same text again within 30 minutes waits for a press.',
  // the message is recognised and written in the page (it must be quick), so the AI form has no part for it
  match: () => false,
  /** Made directly by the page: { to: { id, name, direct }, text, sure, said, ctx }. */
  make(b) {
    const to = { id: str(b.to?.id, 300), name: str(b.to?.name, 120), direct: !!b.to?.direct }, text = str(b.text, 2000)
    if (!to.id || !to.name || !text) return { ok: false, why: 'A message needs a person and a text.' }
    if (!D.teamsOn()) return { ok: false, why: 'nohelper' }
    const again = jobs.find((j) => j.kind === this.name && j.sent && Date.now() - j.sent < AGAIN && j.to.id === to.id && j.make.text === text)
    const auto = b.sure && to.direct && !again && mayAuto(b.ctx) ? (b.ctx?.spoken ? this.wait.spoken : this.wait.typed) : 0
    // pressed: a button whose own pop-up already showed the text and counted down. The press is the go-ahead
    const r = { ok: true, job: add({ kind: this.name, title: `Message to ${to.name}`, said: str(b.said, 1500), brief: '', to, make: { text }, ...(b.pressed ? { by: 'button' } : {}), note: again && !b.pressed ? `You already sent exactly this to ${to.name} in the last 30 minutes.` : '', steps: [step('teams', `Send on Teams to ${to.name}`)], auto: b.pressed ? 0 : auto, grave: !!again && !b.pressed }) }
    if (b.pressed) startNow(r.job.id); return r
  },
  /** The text changed on the card before it is sent. */
  async edit(j, b) { const text = str(b.make?.text, 2000); if (!text) return 'The message is empty.'; j.make = { text }; delete j.startsAt; change(); return '' },
}

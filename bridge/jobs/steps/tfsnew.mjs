import { D, recent } from '../core.mjs'
export default {
  kind: 'tfsnew', stops: true, outside: 'TFS: creates one work item, as you',
  does: 'Creates the work item through the TFS API. Run twice, it still makes one item.',
  async run(j) {
    if (j.made) return `Already created: ${j.made.id}.`
    const r = await D.tfsNew(j.make, false, j.id); if (!r.ok) throw new Error(r.error)
    j.made = { id: r.id, url: r.url }; Object.assign(recent, { id: String(r.id), at: Date.now() }); j.ticket = r.id; j.tfs = { title: r.title, type: r.type, state: r.state }
    return `Created ${r.type} ${r.id}${r.assign ? ', assigned to ' + r.assign : ', not assigned'}${r.parent ? ', under ' + r.parent : ''}.`
  },
}

import { D, recent } from '../core.mjs'
export default {
  kind: 'tfsedit', stops: true, outside: 'TFS: changes one work item, as you',
  does: 'Changes the work item through the TFS API. Run twice, the item ends up the same.',
  async run(j) {
    if (j.edited) return `Already changed: ${j.ticket}.`
    const r = await D.tfsEdit(j.ticket, j.edit, false); if (!r.ok) throw new Error(r.error)
    j.edited = { at: Date.now(), url: r.url }; Object.assign(recent, { id: String(j.ticket), at: Date.now() }); j.tfs = { title: r.title, type: r.type, state: r.state }
    return `${r.type} ${r.id}: ${r.did.join(', ').replace(/^./, (x) => x.toLowerCase())}. Done.`
  },
}

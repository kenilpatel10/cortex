import { plain, self } from '../local.mjs'
export default {
  kind: 'ticket', does: 'Reads the ticket from TFS, for its title, state and text.', outside: 'TFS, reading only',
  async run(j) {
    const r = await self('/api/tfs/item?id=' + j.ticket); if (!r?.ok) throw new Error(r?.error || 'TFS did not answer'); const t = r.item
    j.tfs = { title: t.title, type: t.type, state: t.state, assignee: t.assignee, priority: t.priority }
    j.text = [['Description', t.description], ['Steps to reproduce', t.repro], ['Acceptance criteria', t.accept], ['System info', t.sysinfo]].map(([n, h]) => { const x = plain(h); return x ? `${n}:\n${x}` : '' }).filter(Boolean).join('\n\n').slice(0, 5000)
    return `${t.type}, ${t.state}: ${t.title}`.slice(0, 160)
  },
}

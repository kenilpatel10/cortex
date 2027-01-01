import { D, TILE } from '../core.mjs'
import { fail, home, nice, ws } from '../local.mjs'
import { briefing } from '../briefing.mjs'
export default {
  kind: 'claude', outside: 'nothing by itself: what Claude may do is set by the briefing',
  does: 'Opens a Claude terminal in Hivemind, in the group of the right folder, with a briefing: the work, the ticket, the folder and branch, the skill to use, the limits, and how to report.',
  async run(j) {
    // the Hivemind app is closed: the terminal opens in Cortex's own engine, in the same folder with the same briefing
    const alone = async (why) => { const r = await D.deckStart?.(j.folder || j.project.path, nice(j.title), await briefing(j)).catch((e) => ({ error: e.message })); if (!r?.ok) throw new Error(r?.error || why); j.aside = false; j.tile = r.tile; D.fresh(); return 'Open in Terminals, and working on it.' + (j.way?.skill ? ` It uses the ${j.way.skill} skill.` : '') }
    if (D.deckStart && !(await D.sh('hive', ['ctl', 'agents', '--json'])).ok) return alone('No terminal could be opened.')
    const w = await home(); if (!w) throw new Error('Hivemind did not answer. Open the Hivemind app, then press Try again.')
    let frame = j.project?.group, aside = false; const own = j.folder && j.folder !== j.project?.path
    const open = async (folder, name) => { const f = await D.sh('hive', ['ctl', 'frame', 'add', `--folder=${folder}`, ...(name ? [`--name=${name}`] : []), ...ws(w), '--json'], undefined, 20000); try { return { id: JSON.parse(f.out).frame } } catch { return { err: f } } }
    if (!frame) {
      let f = await open(j.folder || j.project.path, own && !j.reused ? nice(j.ticket ? 'TFS-' + j.ticket : j.branch) : '')
      // Hivemind lets a program open groups only on folders of its workspace: then the project's own group is used, and Claude is told where to work
      if (!f.id && own && /FORBIDDEN/.test(f.err.err || '')) { f = await open(j.project.path); aside = !!f.id }
      if (!f.id) throw new Error(fail(f.err)); frame = f.id
    }
    j.aside = aside
    const o = await D.sh('hive', ['ctl', 'spawn', ...ws(w), `--frame=${frame}`, '--agent=claude', '--no-report', `--name=${nice(j.title)}`, `--prompt=${await briefing(j)}`, '--json'], undefined, 30000)
    let tile = null; try { tile = JSON.parse(o.out).tile } catch {} if (!o.ok || !TILE.test(tile || '')) throw new Error(fail(o))
    j.tile = tile; D.fresh(); return (aside ? `Open in the ${j.project.name} group, working in the new folder.` : 'Open, and working on it.') + (j.way?.skill ? ` It uses the ${j.way.skill} skill.` : '')
  },
}

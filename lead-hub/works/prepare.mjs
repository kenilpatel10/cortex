// Done between "get the folder" and "open Claude": puts the item's playbook file where the worker can read and write
// without leaving its folder, in a place git never sees (.cortex-works ignores itself).
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { exists } from '../jobs/core.mjs'
import { g, projects } from '../jobs/local.mjs'
import folder from '../jobs/steps/folder.mjs'
import { brief } from './brief.mjs'
import { PLAYBOOKS } from './pack.mjs'
import { change, find } from './store.mjs'

export async function prepare(j) {
  const item = find(j.works); if (!item) throw new Error('This item is no longer in the works.')
  const base = j.folder || j.project.path, root = path.join(base, '.cortex-works'), dir = path.join(root, item.id)
  await mkdir(path.join(dir, 'steps'), { recursive: true })
  if (!await exists(path.join(root, '.gitignore'))) await writeFile(path.join(root, '.gitignore'), '*\n')
  // the skills must be there where the terminal opens: the project's own folder when Hivemind would not open the new one
  const all = await projects().catch(() => []), others = (item.also || []).map((n) => all.find((p) => p.name === n)).filter(Boolean).map((p) => ({ name: p.name, path: p.path }))
  // every other project this item changes gets the same branch in its own folder, the way the first one did
  const parts = []
  if (PLAYBOOKS[item.kind]?.changes && j.branch) for (const n of item.edits || []) {
    const p = all.find((x) => x.name === n); if (!p) continue
    const was = (item.parts || []).find((x) => x.name === n), sub = { project: { name: p.name, path: p.path }, branch: j.branch, fresh: true, change: true, base: '' }
    try { await folder.run(sub) } catch (e) { throw new Error(`${p.name}: ${e.message}`) }
    parts.push({ name: p.name, folder: sub.folder, start: was?.start || (await g(sub.folder, ['rev-parse', 'HEAD'])).out.trim() })
  }
  item.parts = parts
  const reads = others.filter((o) => !parts.some((p) => p.name === o.name)), late = PLAYBOOKS[item.kind]?.changes ? [] : (item.edits || []).map((n) => all.find((p) => p.name === n)).filter(Boolean).map((p) => ({ name: p.name, path: p.path }))
  await writeFile(path.join(dir, 'brief.md'), await brief({ ...item, branch: j.branch || '' }, dir, j.project.path, [...reads, ...late], parts))
  if (!await exists(path.join(dir, 'log.tsv'))) await writeFile(path.join(dir, 'log.tsv'), 'time\tstep\tdecision\treason\tevidence\tresult\n')
  item.dir = dir; item.folder = base; item.own = !!(j.folder && j.folder !== j.project.path && !j.view); item.branch = j.branch || ''
  if (item.own) item.start = (await g(base, ['rev-parse', 'HEAD'])).out.trim()
  j.brief = `Read the file ${path.join(dir, 'brief.md')} fully before anything else, then follow it step by step. It holds the work, the steps, how to report each one, and the limits.`
  change(); return `The playbook "${item.kind}" and its principles are in .cortex-works/${item.id}/brief.md.`
}

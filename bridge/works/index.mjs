// The works: any bug, improvement or question becomes an item, gets a playbook by rule, and is worked by one Claude
// terminal that follows principles instead of playing a role. A step counts only when its evidence passes the gate.
//   principles/  one rule each            playbooks/  one kind of work each, as steps that name principles, skills and evidence
//   pack.mjs     reads both               route.mjs   words -> playbook, by rules            gate.mjs   judges a step's evidence
//   brief.mjs    what the worker is told  prepare.mjs writes it into the work folder         store.mjs  the items
// Starting an item makes an ordinary job (jobs/): its own branch folder, then a Claude terminal. So the terminal, the
// folder and the live following are the ones Cortex already has.
// Never done here: pushing, merging, opening a pull request, changing a ticket, sending a message.
// Check every change with:  node test/run.mjs works
import { HIVE_DIR } from '../hive-dir.mjs'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { D, HOME, jobs, step, str } from '../jobs/core.mjs'
import { focus, g, projects, send } from '../jobs/local.mjs'
import { add, say, startNow } from '../jobs/run.mjs'
import { judge, log } from './gate.mjs'
import { about, PLAYBOOKS, problems, repoOf } from './pack.mjs'
import { isList, route, split } from './route.mjs'
import { change, find, full, items, KEEP, load, pub, stepsOf } from './store.mjs'

let loaded = null, timer = null, busy = false
export async function worksInit() {
  loaded = load(); await loaded
  timer = setInterval(() => { watch().catch(() => {}) }, +process.env.CORTEX_WORKS_TICK || 4000); timer.unref()
}
/** The projects on this computer, each name once: the first folder of a name is the one used, and `copies` says when there are more. */
async function places() {
  const m = new Map(); for (const p of await projects().catch(() => [])) { const e = m.get(p.name); if (e) e.copies++; else m.set(p.name, { name: p.name, dir: p.path.startsWith(HOME + path.sep) ? '~/' + path.relative(HOME, p.path) : p.path, rules: !!repoOf(p.name), copies: 1 }) }
  return [...m.values()].sort((a, b) => b.rules - a.rules || a.name.localeCompare(b.name))
}
export const worksState = async (id) => { await loaded; if (id) return { ok: !!full(id), item: full(id) }; const pl = await places(); return { ok: true, items: pub(), projects: pl.map((p) => p.name), places: pl } }
export const worksAbout = () => ({ ok: true, ...about(), problems: problems() })

const slug = (t) => str(t, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36).replace(/-$/, '') || 'item'
const titleOf = (t) => { const l = (str(t, 2000).split('\n').map((x) => x.replace(/^[\s#>*•-]+/, '').replace(/[*_`]+/g, '').trim()).find((x) => x.length > 3) || '').replace(/\s+/g, ' '); return l.length > 80 ? l.slice(0, 77) + '...' : l }
/** How long an item's words may be: a whole pasted prompt fits. */
const LONG = 24000
/** The other projects of an item: known ones only, never the main one, each once. */
const alsoOf = (pj, names, main) => [...new Set(names.map(String))].filter((n) => n !== main && pj.some((p) => p.name === n)).slice(0, 8)
/** The projects named in the words, in the order they come. A name at the end of a sentence counts, a name inside a file name does not. */
function namedIn(t, pj) {
  const at = (p) => new RegExp(`(?:^|[^\\w.-])${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^\\w.-]|\\.(?:\\s|$)|$)`, 'i').exec(t)?.index ?? -1
  return [...new Set(pj.map((p) => [at(p), p.name]).filter((x) => x[0] >= 0).sort((a, b) => a[0] - b[0]).map((x) => x[1]))]
}
let seq = 0
async function make(b, text) {
  const t = str(text, LONG); if (t.length < 8) return null
  // the same words again within a minute (a held key, a double press) are the same item, not a second one
  const same = items.find((i) => i.state === 'new' && i.text === t && Date.now() - i.at < 60000); if (same) return same
  const kind = PLAYBOOKS[b.kind] ? { kind: b.kind, why: 'you chose it' } : route(t, b.type), pj = await projects()
  // the project: the one given, else the first one whose name is in the words. `edits` are the other projects it changes too.
  // Every other project named in the words, or given, is read along with it and never changed
  const named = namedIn(t, pj)
  const project = pj.find((p) => p.name === b.project)?.name || named[0] || '', edits = project ? alsoOf(pj, Array.isArray(b.edits) ? b.edits : [], project) : []
  const also = alsoOf(pj, [...(Array.isArray(b.also) ? b.also : []), ...named], project).filter((n) => !edits.includes(n))
  const item = { id: 'w' + Date.now().toString(36) + (seq++ % 36).toString(36), at: Date.now(), title: str(b.title, 80) || titleOf(t), text: t, kind: kind.kind, why: kind.why, project, edits, also, ticket: /^\d{3,7}$/.test(b.ticket || '') ? String(b.ticket) : '', from: str(b.from, 20) || 'typed', state: 'new', steps: stepsOf(kind.kind), log: [] }
  items.unshift(item); while (items.length > KEEP) { const i = items.findLastIndex((x) => x.state === 'dropped' || x.state === 'done'); items.splice(i < 0 ? items.length - 1 : i, 1) }
  return item
}
async function start(item) {
  if (item.state !== 'new') return 'It has already started.'
  const p = (await projects()).find((x) => x.name === item.project); if (!p) return item.project ? `I do not have a project called "${item.project}" on this computer.` : 'Choose its project first.'
  const pb = PLAYBOOKS[item.kind], branch = pb.changes ? `works/${item.ticket ? 'TFS-' + item.ticket + '-' : ''}${slug(item.title)}-${item.id.slice(-4)}` : ''
  const steps = [...(pb.changes ? [step('folder', `Make the branch ${branch} in its own folder`)] : []), step('works', `Write the ${pb.title.toLowerCase()} playbook for it`), step('claude', `Open a Claude terminal ${pb.changes ? 'in that folder' : 'in the ' + p.name + ' group'}`)]
  // the project's own rules join the common ones now, when the project is certain
  const all = await projects(), more = (pb.changes ? item.edits || [] : []).filter((n) => all.some((x) => x.name === n))
  if (more.length) steps.find((s) => s.kind === 'works').text += `, and make the same branch in ${more.join(' and ')}`
  const house = repoOf(p.name), houses = [...new Set([p.name, ...more].map(repoOf).filter(Boolean))]; item.repo = house?.name || ''; item.repos = houses.map((h) => h.name)
  if (houses.length) { for (const s of item.steps) s.house = [...new Set(houses.flatMap((h) => h.principles.filter((x) => x.stages.includes(s.stage)).map((x) => x.name)))]; const last = item.steps.at(-1); if (!last.needs.includes('House rules')) last.needs = [...last.needs, 'House rules'] }
  const j = add({ kind: 'work', title: item.title, said: item.text, brief: item.text, change: pb.changes, ticket: '', project: { name: p.name, path: p.path }, branch, fresh: pb.changes, base: '', steps, works: item.id, how: 'works' })
  item.job = j.id; item.state = 'working'; item.startedAt = Date.now(); change(); startNow(j.id); return ''
}

/** What git itself says about the item's folder: the files changed since the work began, and whether the branch left this computer. */
async function factsOf(folder, start, branch) {
  if (!folder || !/^[0-9a-f]{40}$/.test(start || '')) return null
  const [d, s, r, c] = await Promise.all([g(folder, ['diff', '--name-only', start, 'HEAD']), g(folder, ['status', '--porcelain']), g(folder, ['for-each-ref', '--format=%(refname)', 'refs/remotes']), g(folder, ['rev-list', '--count', start + '..HEAD'])])
  if (!d.ok && !s.ok) return null
  const files = [...new Set([...d.out.split('\n'), ...s.out.split('\n').map((l) => l.slice(3).replace(/^.* -> /, ''))].map((x) => x.trim()).filter(Boolean))]
  return { files, commits: +c.out.trim() || 0, pushed: !!branch && r.out.split('\n').some((x) => x.endsWith('/' + branch) && !x.startsWith('refs/remotes/cortex/')) }
}
/** The same for an item that changes several projects: every folder is asked, and a file of another project carries that project's name in front. */
async function facts(item) {
  const home = item.own ? await factsOf(item.folder, item.start, item.branch) : null, parts = []
  for (const p of item.parts || []) { const f = await factsOf(p.folder, p.start, item.branch); if (f) parts.push({ name: p.name, ...f }) }
  if (!home && !parts.length) return null
  const each = [...(home ? [{ name: item.project, ...home }] : []), ...parts]
  return { files: [...(home?.files || []), ...parts.flatMap((p) => p.files.map((f) => p.name + '/' + f))], commits: each.reduce((n, p) => n + p.commits, 0), pushed: each.some((p) => p.pushed), each: each.map((p) => ({ name: p.name, files: p.files.length, commits: p.commits, pushed: p.pushed })) }
}
/** Read what the worker wrote, judge it, and move the item. Runs every few seconds for work under way. */
export const ASKS = /Enable selected|Do you trust the files|Yes, I trust this folder|esc to reject all|Do you want to proceed\?|❯\s*1\. Yes|Press Enter to continue|Enter to confirm/
/** What the item's terminal is waiting on, when it shows a question instead of working (a first-run question of Claude in a new folder, for one). Only the screen text of Hivemind's snapshot is read, never its environment block. Cortex does not answer it: that is yours to decide. */
async function asking(tile) {
  try {
    const dir = process.env.CORTEX_HIVE_SESSIONS || path.join(HIVE_DIR, 'sessions')
    const j = JSON.parse(await readFile(path.join(dir, Buffer.from('hm:' + tile).toString('base64url') + '.json'), 'utf8'))
    const lines = String(j.replay || '').slice(-6000).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !/^[─━═-]+$/.test(l)).slice(-14)
    if (!ASKS.test(lines.join('\n'))) return ''
    return (lines.find((l) => /\?$|found|trust/i.test(l)) || lines[0]).slice(0, 160)
  } catch { return '' }
}
async function watch() {
  if (busy || !D) return; busy = true
  try {
    for (const item of items) {
      if (item.state !== 'working' && item.state !== 'blocked') continue
      const j = jobs.find((x) => x.id === item.job); if (j) { item.tile = j.tile || item.tile; const f = j.steps.find((s) => s.state === 'failed'); item.fail = f ? `${f.text}: ${f.note}` : '' }
      const asks = item.tile ? await asking(item.tile) : ''; if (asks && asks !== item.asks) D.emit('works-asks', { id: item.id, title: item.title, note: asks }); item.asks = asks
      if (!item.dir) continue
      const git = await facts(item); if (git) item.git = { files: git.files.length, names: git.files.slice(0, 12), commits: git.commits, pushed: git.pushed, each: git.each }
      let open = true
      for (const s of item.steps) {
        const f = path.join(item.dir, 'steps', s.id + '.md'), st = await stat(f).catch(() => null)
        if (!st) { if (s.state !== 'todo' && s.state !== 'done' && s.state !== 'skipped') { s.state = 'todo'; s.note = '' } if (s.state === 'todo') open = false; continue }
        // a step is judged only when every step before it is accepted, and again whenever its file or the folder changes
        if (s.stale && s.stale === `${st.mtimeMs}:${st.size}`) { s.state = 'todo'; open = false; continue }
        if (!open) { if (s.state !== 'done' && s.state !== 'skipped') { s.state = 'waiting'; s.note = 'Written, but a step before it is not accepted yet.' } continue }
        const seen = `${st.mtimeMs}:${st.size}:${git ? git.files.length + ':' + git.pushed : ''}`
        if (s.seen !== seen) {
          const text = (await readFile(f, 'utf8').catch(() => '')).slice(0, 12000), v = judge(s, text, git, PLAYBOOKS[item.kind]?.changes)
          s.seen = seen; s.state = v.state; s.note = v.note; s.evidence = text.slice(0, 8000); s.at = Date.now()
          s.named = (/^\s*principles\s*:\s*(.*)$/im.exec(text)?.[1] || '').split(',').map((x) => x.trim()).filter((x) => s.principles.includes(x) || (s.house || []).includes(x))
          // the worker is told why, once for each version of the file
          if (v.state === 'rejected' && item.tile && s.told !== seen) { s.told = seen; await send(item.tile, `Cortex did not accept the evidence for step "${s.id}": ${v.note} Correct ${f} and carry on.`) }
        }
        if (s.state !== 'done' && s.state !== 'skipped') open = false
      }
      item.log = log(await readFile(path.join(item.dir, 'log.tsv'), 'utf8').catch(() => ''))
      const was = item.state
      if (was !== 'working' && was !== 'blocked') continue // dropped, accepted or sent back while this look was under way: that word stands
      item.state = item.steps.some((s) => s.state === 'blocked') ? 'blocked' : item.steps.every((s) => s.state === 'done' || s.state === 'skipped') ? 'ready' : 'working'
      if (item.state === 'ready' && was !== 'ready') { item.readyAt = Date.now(); D.emit('works-ready', { id: item.id, title: item.title }) }
      if (item.state === 'blocked' && was !== 'blocked') D.emit('works-blocked', { id: item.id, title: item.title, note: item.steps.find((s) => s.state === 'blocked')?.note || '' })
    }
  } finally { busy = false }
  change()
}

export async function worksDo(b) {
  await loaded
  if (b.do === 'about') return worksAbout()
  if (b.do === 'route') { const t = str(b.text, LONG); return { ok: true, ...route(t, b.type), list: isList(b.text), named: namedIn(t, await projects().catch(() => [])).slice(0, 9) } }
  if (b.do === 'add') { const i = await make(b, b.text); if (!i) return { ok: false, why: 'Say what the bug or the improvement is.' }; change(); return { ok: true, item: full(i.id) } }
  if (b.do === 'import') {
    const lines = split(b.text).slice(0, 60); if (!lines.length) return { ok: false, why: 'I found no list in that. Put one entry on each line, starting with a number, a dash or an id like FE-12.' }
    const made = []; for (const l of lines.reverse()) { const i = await make({ ...b, title: '', from: 'list' }, l); if (i) made.unshift(i.id) } change(); return { ok: true, made }
  }
  const item = find(b.id); if (!item) return { ok: false, why: 'That item is no longer here.' }
  const done = (why) => why ? { ok: false, why } : { ok: true, item: full(item.id) }
  if (b.do === 'set') {
    if (item.state !== 'new') return done('It has started, so this can no longer be changed.')
    if (b.kind !== undefined) { if (!PLAYBOOKS[b.kind]) return done('There is no such playbook.'); item.kind = b.kind; item.why = 'you chose it'; item.steps = stepsOf(b.kind) }
    const pj = await projects()
    if (b.project === '') { item.project = ''; item.edits = []; item.also = [] }
    else if (b.project !== undefined) { const p = pj.find((x) => x.name === b.project); if (!p) return done('I do not have that project on this computer.'); item.project = p.name; item.edits = (item.edits || []).filter((n) => n !== p.name); item.also = (item.also || []).filter((n) => n !== p.name) }
    // a project is changed or read, never both: the one set last wins
    if (b.edits !== undefined) { item.edits = item.project ? alsoOf(pj, Array.isArray(b.edits) ? b.edits : [], item.project) : []; item.also = (item.also || []).filter((n) => !item.edits.includes(n)) }
    if (b.also !== undefined) { item.also = item.project ? alsoOf(pj, Array.isArray(b.also) ? b.also : [], item.project).filter((n) => b.edits === undefined || !item.edits.includes(n)) : []; if (b.edits === undefined) item.edits = (item.edits || []).filter((n) => !item.also.includes(n)) }
    if (b.title !== undefined && str(b.title, 80)) item.title = str(b.title, 80)
    change(); return done()
  }
  if (b.do === 'start') { const w = await start(item); return done(w) }
  if (b.do === 'drop') { item.state = 'dropped'; change(); return { ok: true } }
  if (b.do === 'accept') { if (item.state !== 'ready') return done('It is not ready yet: a step still has no accepted evidence.'); item.state = 'done'; item.doneAt = Date.now(); change(); return done() }
  if (b.do === 'reopen') { if (item.state !== 'ready' && item.state !== 'done') return done('It is still being worked.'); item.state = 'working'; const t = str(b.text, 2000); const s = item.steps.at(-1); s.state = 'todo'; s.stale = String(s.seen || '').split(':').slice(0, 2).join(':'); s.seen = ''; s.note = 'Sent back by you.'; change(); const j = jobs.find((x) => x.id === item.job); return done(t && j ? await say(j, `The lead sent this back: ${t}\nCorrect it, then write the last step's evidence file again.`) : '') }
  if (b.do === 'say') { const j = jobs.find((x) => x.id === item.job); return done(j ? await say(j, b.text) : 'This item has no terminal.') }
  if (b.do === 'focus') { const j = jobs.find((x) => x.id === item.job); return done(j ? await focus(j) : 'This item has no terminal.') }
  return { ok: false, why: 'Unknown request.' }
}

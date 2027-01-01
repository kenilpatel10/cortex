// What every part of jobs shares: where things are kept, the list of jobs, and telling the screen when one changes.
import { mkdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

export const HOME = os.homedir(), DIR = process.env.CORTEX_JOBS || path.join(HOME, '.cortex', 'jobs'), FILE = path.join(DIR, 'jobs.json')
/** Every folder Cortex makes for a branch lives here, under the name of its project: cortex-work/<project>/<branch>. */
export const WORK = process.env.CORTEX_WORK || path.join(HOME, 'cortex-work')
export const ROOTS = (process.env.CORTEX_ROOTS || [path.join(HOME, 'demo'), path.join(HOME, 'Develop')].join(':')).split(':')
export const TILE = /^tile-[a-z0-9-]+$/i, REF = /^[A-Za-z0-9][\w./-]{0,120}$/, MAXSERVERS = 2, KEEP = 40
/** Said in plain words, these reach other people or cannot be undone: such a request waits for Start instead of starting by itself. */
export const GRAVE = /\b(push|merge|deploy|publish|release it|force|reset|rebase|delete|drop|(?:raise|open|create|make|send|complete|approve|abandon)\w* (?:a |the |this |that |new )*(?:pr|pull request)\b|discard)\b/i

/** What the bridge lends: sh, aos, aosAdd, tfsNew, tfsKinds, cached, emit, port, fresh. */
export let D = null
/** Newest first. Always changed in place, so every file sees the same list. */
export const jobs = []
let last = ''
export function init(deps, list) { D = deps; jobs.splice(0, jobs.length, ...list) }

export const exists = (p) => stat(p).then(() => true, () => false)
export const save = async () => { await mkdir(DIR, { recursive: true }); const t = FILE + '.tmp'; await writeFile(t, JSON.stringify(jobs.slice(0, KEEP)), { mode: 0o600 }); await rename(t, FILE) }
/** What the screen gets: everything but the full briefing. */
export const pub = () => jobs.filter((j) => j.state !== 'gone').map(({ brief, timer: _t, payload: _p, ...j }) => j)
/** You switched "go ahead by itself" off: every new job then waits for your press. */
export const mayAuto = (ctx) => ctx?.auto !== false
export function tell(force) { const v = pub(), s = JSON.stringify(v); if (!force && s === last) return false; last = s; D.emit('jobs', { jobs: v }); return true }
export const change = () => { tell(); save().catch(() => {}) }
/** The work item that was created, changed or read last: what "it" means in the next sentence. */
export const recent = { id: '', at: 0 }
export const step = (kind, text, detail) => ({ kind, text, ...(detail ? { detail } : {}), state: 'todo' })
/** What was typed, when Ask corrected its spelling: for the AI, in case the correction missed the meaning. */
export const typedAs = (ctx, text) => { const t = str(ctx?.typed, 1500); return t && t !== text ? ` (typed as: "${t}"; where the two differ in meaning, what was typed counts)` : '' }
export const str = (v, n = 200) => String(v ?? '').trim().slice(0, n)

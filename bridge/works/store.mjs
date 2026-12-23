// Every item that went through the works, newest first, kept in one file. Evidence that was accepted is copied into the
// item itself, so it stays readable after the work folder is gone.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { D, HOME } from '../jobs/core.mjs'
import { PLAYBOOKS } from './pack.mjs'

export const DIR = process.env.CORTEX_WORKS || path.join(HOME, '.cortex', 'works'), FILE = path.join(DIR, 'items.json'), KEEP = 300
export const items = []
let last = ''
export async function load() { let l = []; try { l = JSON.parse(await readFile(FILE, 'utf8')) } catch {} items.splice(0, items.length, ...l.filter((i) => i && i.id && Array.isArray(i.steps))) }
export const save = async () => { await mkdir(DIR, { recursive: true }); const t = FILE + '.tmp'; await writeFile(t, JSON.stringify(items.slice(0, KEEP)), { mode: 0o600 }); await rename(t, FILE) }
export const find = (id) => items.find((i) => i.id === id && i.state !== 'dropped')
/** The steps of a playbook as an item carries them: a copy, so a later edit of the playbook never changes work under way. */
export const stepsOf = (kind) => PLAYBOOKS[kind].steps.map((s) => ({ id: s.id, stage: s.stage, title: s.title, must: s.must, principles: s.principles, skills: s.skills, needs: s.needs, state: 'todo', note: '' }))
/** Where an item stands on the board: the stage of its first step that is not finished. */
export const stageOf = (i) => i.state === 'new' ? 'intake' : i.state === 'ready' || i.state === 'done' ? 'ready' : (i.steps.find((s) => s.state !== 'done' && s.state !== 'skipped')?.stage || 'ready')
/** What the list on the screen gets: everything but the evidence texts, which are read per item. */
export const pub = () => items.filter((i) => i.state !== 'dropped').map(({ steps, log, ...i }) => ({ ...i, stage: stageOf({ ...i, steps }), decisions: (log || []).length, steps: steps.map(({ evidence: _e, seen: _s, told: _t, stale: _x, ...s }) => s) }))
export const full = (id) => { const i = find(id); return i ? { ...i, stage: stageOf(i), steps: i.steps.map(({ seen: _s, told: _t, stale: _x, ...s }) => s) } : null }
export function change() { const v = pub(), s = JSON.stringify(v); if (s !== last) { last = s; D?.emit('works', { items: v }) } save().catch(() => {}) }

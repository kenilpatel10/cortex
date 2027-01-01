// Jobs: one sentence from Ask ("check ticket 51234, bring up the server for its branch, fix the label") becomes a short list of steps that run here and are followed live.
//   kinds/    every kind of job, one file each      steps/   every step a job can have, one file each
//   ways.mjs  which skill Claude uses for which work, and how it reports     briefing.mjs  what a new Claude terminal is told
//   plan.mjs  sentence -> filled form -> job        run.mjs  doing the steps, and following the job
// Never done here: starting an Agent OS task (it is added to the backlog; you start it), pushing, merging, deploying, or changing the branch of a folder you already have open.
// Check every change with:  node test/run.mjs
import { saw, take } from './hand.mjs'
import { readFile } from 'node:fs/promises'
import { change, FILE, init, jobs, pub } from './core.mjs'
import { focus } from './local.mjs'
import { rulesHelp } from './rules.mjs'
import { plan, warm } from './plan.mjs'
import { agentNotes } from './agent.mjs'
import { finish, more, run, say, serverSteps, watch } from './run.mjs'
import { serverOff } from './steps/server.mjs'
import { KINDS } from './kinds/index.mjs'
import { STEPS } from './steps/index.mjs'
import { WAYS } from './ways.mjs'
export { plain } from './local.mjs'

let loaded = null, timer = null
export async function jobsInit(deps) {
  loaded = (async () => {
    let list = []; try { list = JSON.parse(await readFile(FILE, 'utf8')) } catch {}
    // a job from a kind or step that no longer exists is dropped, not run
    list = list.filter((j) => Array.isArray(j.steps) && j.steps.every((s) => STEPS[s.kind]))
    for (const j of list) { if (j.state === 'ready') j.state = 'gone'; if (j.state === 'running') j.state = 'active'; for (const s of j.steps) if (s.state === 'run') { s.state = 'failed'; s.note = 'Cortex restarted before this finished.' } }
    init(deps, list)
  })()
  await loaded; timer = setInterval(() => { watch().catch(() => {}) }, 4000); timer.unref()
}
export const jobsState = async () => { await loaded; return { ok: true, jobs: pub() } }
/** What this system can do, in plain words: for /jobs, and for anyone reading the code. */
export const jobsAbout = () => ({ ok: true, rules: rulesHelp(), kinds: KINDS.map((k) => ({ name: k.name, does: k.does, wait: k.wait, follow: k.follow !== false })), steps: Object.values(STEPS).map((s) => ({ kind: s.kind, does: s.does, outside: s.outside })), ways: WAYS.map((w) => ({ name: w.name, for: w.for, skills: [...new Set([...w.skills({ project: { name: 'frontend' } }), ...w.skills({ project: { name: 'motadata-itsm-server' } })])], report: w.report })) })
export async function jobsDo(b) {
  await loaded
  if (b.do === 'warm') { warm(); return { ok: true } }
  if (b.do === 'about') return jobsAbout()
  if (b.do === 'make') { const k = KINDS.find((x) => x.name === b.kind); return k?.make ? await k.make(b) : { ok: false, why: 'That kind of job cannot be made this way.' } }
  if (b.do === 'notes') return agentNotes(b)
  if (b.do === 'take') return take()
  if (b.do === 'seen') return saw(b)
  if (b.do === 'plan') { const t = String(b.text || '').trim().slice(0, 1500); return t ? plan(t, b.ctx, process.env.CORTEX_TEST === '1' ? b.form : undefined, process.env.CORTEX_TEST === '1' && Array.isArray(b.script) ? b.script : undefined) : { ok: false, why: 'Nothing was said.' } }
  const j = jobs.find((x) => x.id === b.id && x.state !== 'gone'); if (!j) return { ok: false, why: 'That work is no longer here.' }
  const done = (why) => why ? { ok: false, why } : { ok: true }
  if (b.do === 'start') { if (j.state === 'ready') void run(j); return done() }
  if (b.do === 'edit') { const k = KINDS.find((x) => x.name === j.kind); return done(j.state !== 'ready' || !k?.edit ? 'This can no longer be changed.' : await k.edit(j, b)) }
  if (b.do === 'hold') { delete j.startsAt; change(); return done() }
  if (b.do === 'cancel') { if (j.state === 'ready') j.state = 'gone'; change(); return done() }
  if (b.do === 'retry') { if (j.state === 'active' && !j.sent) { for (const s of j.steps) if (s.state === 'failed' || (b.you && s.state === 'you')) s.state = 'todo'; void run(j) } return done() }
  if (b.do === 'say') return done(await say(j, b.text))
  if (b.do === 'send') { const t = j.pending; delete j.pending; change(); return done(await say(j, t)) }
  if (b.do === 'drop') { delete j.pending; change(); return done() }
  if (b.do === 'server') { if (b.on) { if (!j.folder) return done('It has no folder of its own.'); more(j, serverSteps(j)); void run(j) } else await serverOff(j); return done() }
  if (b.do === 'focus') return done(await focus(j))
  if (b.do === 'finish') { finish(j); return done() }
  return { ok: false, why: 'Unknown request.' }
}

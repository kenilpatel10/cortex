import { pushLocal } from './notify'
import { aosSignIn } from './aos'
import { onEvent } from './events'
import { postJson } from './http'

/** Work started from Ask: a branch in its own folder, its local server, a Claude terminal, and the ticket they belong to. The bridge (bridge/jobs.mjs) does the steps and follows them; this is its live state. */
export interface JobStep { kind: 'ticket' | 'folder' | 'server' | 'claude' | 'tell' | 'aos' | 'tfsnew' | 'teams' | 'aosstart' | 'cadence' | 'review' | 'pract'; text: string; detail?: string; note?: string; state: 'todo' | 'run' | 'done' | 'failed' | 'you' }
export interface Job {
  id: string; at: number; /** done: finished, with nothing left to follow (a sent message). */ state: 'ready' | 'running' | 'active' | 'done'; title: string; said: string; steps: JobStep[]; grave?: boolean; startsAt?: number; pending?: string
  ticket?: string; tfs?: { title: string; type: string; state: string }; project?: { name: string } | null; branch?: string; fresh?: boolean; change?: boolean; folder?: string; tile?: string; server?: { port: number; url: string }
  told?: { at: number; text: string }[]
  /** A review on the review hub: the pull request, how it is reviewed, and when it is over what it found. */
  pr?: { id: number; title: string; repo: string; url?: string }; mode?: string; found?: { verdict: string; words: string; lines: string[] }
  /** Which kind of job this is (bridge/jobs/kinds), and how long it counts down. */
  kind?: string; auto?: number
  /** A new TFS item: what will be created, the kinds TFS has, and the line of facts under it. */
  make?: Record<string, string>; kinds?: string[]; facts?: string; twin?: string
  /** A Teams message: the chat it goes to, a remark shown on the card, and when it was sent. */
  to?: { id: string; name: string; direct: boolean }; note?: string; sent?: number
  /** by 'button': made by a press outside Ask, which shows the outcome itself. need: what a step waits for from you. result: what Cadence answered. */
  /** how the sentence was understood: 'rules' is without AI. */ how?: 'rules' | 'ai'; by?: string; need?: 'signin' | 'noshell'; aos?: { id: string; url?: string; status: string; existed?: boolean }; result?: unknown
  live: { term?: { state: string; line?: string; since?: number }; reply?: string | null; files?: number; names?: string[]; commits?: number; server?: 'up' | 'busy' | 'down'; aos?: { id: string; status: string; awaiting?: boolean; live?: boolean }; review?: { status: string; phase: string } }
}
let all: Job[] = [], got = false; const ls = new Set<() => void>(), was = new Map<string, string>(), mine = new Set<string>()
export const jobs = () => all
export const job = (id: string) => all.find((j) => j.id === id)
export const onJobs = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
/** One word for where it stands, and how it should look. */
export type Phase = 'ready' | 'setup' | 'working' | 'needs' | 'done' | 'problem' | 'following' | 'finished'
/** What is still going on: everything but finished jobs. */
export const following = () => all.filter((j) => j.state !== 'done')
export function phaseOf(j: Job): Phase {
  if (j.state === 'ready') return 'ready'; if (j.state === 'done') return 'finished'; if (j.pending) return 'needs'; const t = j.live.term?.state
  if (j.steps.some((s) => s.state === 'failed') && (!t || t === 'closed')) return 'problem'; if (t === 'waiting') return 'needs'; if (t === 'working') return 'working'
  if (j.state === 'running') return 'setup'; if (t === 'closed') return 'following'; return t === 'done' || t === 'idle' ? 'done' : 'following'
}
export const PHASE: Record<Phase, string> = { ready: 'Ready to start', setup: 'Setting up', working: 'Claude is working', needs: 'Needs you', done: 'Claude has answered', problem: 'Something failed', following: 'Following', finished: 'Done' }
function take(v: Job[]) {
  all = v
  for (const j of v) {
    const p = phaseOf(j), o = was.get(j.id); was.set(j.id, p)
    if (got && o && o !== p && j.state !== 'ready' && j.kind !== 'message' && !j.by) { // a message tells its own outcome (ui/assistant.ts)
      if (p === 'done' && o !== 'ready') pushLocal({ type: 'job.done', tone: 'good', title: j.title, body: (j.live.reply ?? 'Claude has finished.').replace(/[*`#]/g, '').slice(0, 200), key: j.id })
      if (p === 'needs' && !j.pending) pushLocal({ type: 'job.needs', tone: 'warn', title: j.title, body: 'Claude is waiting for you in its terminal.', key: j.id })
      if (p === 'problem') { const s = j.steps.find((x) => x.state === 'failed'); pushLocal({ type: 'job.failed', tone: 'bad', title: j.title, body: s?.note ?? 'A step failed.', key: j.id }) }
    }
    // Agent OS wants your sign-in: its window opens once, on the screen where you asked, and the step goes on by itself after
    if (mine.has(j.id) && (j.ticket || j.kind === 'agent-os-task') && j.steps.some((s) => s.kind === 'aos' && s.state === 'you')) { mine.delete(j.id); void signThenAdd(j.id) }
  }
  got = true; ls.forEach((f) => f())
}
export async function signThenAdd(id: string): Promise<boolean> { const ok = await aosSignIn(); if (ok) await jobDo({ do: 'retry', id, you: true }); return ok }
export async function pullJobs(): Promise<void> { try { const j = (await (await fetch('/api/jobs', { cache: 'no-store' })).json()) as { jobs?: Job[] }; if (j.jobs) take(j.jobs) } catch { /* the bridge is away: keep what is shown */ } }
export interface Told { ok: boolean; none?: boolean; say?: string; why?: string; held?: boolean; job?: Job; /** Every card that was prepared, when there is more than one. */ jobs?: string[]; /** A terminal to show. */ show?: string }
export async function jobDo(b: object, signal?: AbortSignal): Promise<Told> {
  try { const r = await postJson('/api/jobs', b, { signal }); if (!r.ok) return { ok: false, why: r.status === 404 ? 'Restart Cortex to use this.' : 'The bridge answered ' + r.status }; return (await r.json()) as Told } catch (e) { return { ok: false, why: (e as Error).name === 'AbortError' ? 'stopped' : 'The bridge is not reachable.' } }
}
/** Read a sentence as work. `none` when it is not work at all: then it is answered as a question. */
export async function planJob(text: string, ctx: object, signal?: AbortSignal): Promise<Told> { const r = await jobDo({ do: 'plan', text, ctx }, signal); if (r.job && r.job.state === 'ready') { mine.add(r.job.id); if (!job(r.job.id)) take([r.job, ...all]) } return r }
/** A job the page makes directly, without the AI form (a Teams message whose text is already written). */
export async function makeJob(b: object): Promise<Told> { const r = await jobDo({ do: 'make', ...b }); if (r.job) { mine.add(r.job.id); if (!job(r.job.id)) take([r.job, ...all]) } return r }
/** A job for a press on a button anywhere in Cortex: made, run at once and waited for, so the button can show the outcome where it was pressed.
 *  drop: a job that did not go through is taken off the list, because the button already says why. */
export async function runJob(b: object, o: { drop?: boolean } = {}): Promise<{ ok: boolean; why: string; note: string; job?: Job }> {
  const r = await makeJob({ ...b, pressed: true }); return r.job ? waitJob(r.job.id, o, r.job) : { ok: false, why: r.why ?? 'The Cortex app is not running.', note: '' }
}
/** Waits for a job that was started. */
export async function waitJob(id: string, o: { drop?: boolean } = {}, j0: Job | undefined = job(id)): Promise<{ ok: boolean; why: string; note: string; job?: Job }> {
  const open = (j?: Job) => !j || j.state === 'ready' || j.state === 'running'
  for (let i = 0; i < 520 && open(job(id)); i++) { await new Promise((s) => setTimeout(s, 250)); if (i % 8 === 7) await pullJobs() }
  const j = job(id) ?? j0; if (!j) return { ok: false, why: 'That work is no longer here.', note: '' }
  const stuck = j.steps.find((s) => s.state !== 'done'), ok = !open(j) && !stuck
  if (!ok && o.drop) void jobDo({ do: 'finish', id })
  return { ok, why: ok ? '' : stuck?.note || 'It did not finish.', note: j.steps[j.steps.length - 1]?.note ?? '', job: j }
}
/** Could this be work? Deliberately wide: the AI then decides, and says no when it is only a question. */
export function soundsLikeWork(t: string): boolean {
  const s = t.toLowerCase().trim()
  // meant for the works: "bug: ...", "improvement: ...", "... through works"
  if (/^(works?|bug|improvement|improve|feature|refactor|perf|performance|security|question|look into)\s*[:\u2013\u2014-]\s*\S/.test(s) || /\b(?:to|in|into|through|via) (?:the )?works\b/.test(s)) return true
  if (/^\//.test(s) || (/\?\s*$/.test(s) && !/^(can|could|will|would) (you|u)\b|^please\b/.test(s))) return false
  // loose on purpose: "sver", "termianl" and "agents o" are how this gets typed
  const thing = /\b(tfs|ticket|bug|work ?item|azure|dev ?ops|story|task|branch|agents? ?os?|s\w{0,3}ver|cl\w{2,4}e|te\w{0,3}m\w{2,5}l|repo|code|worktree|\d{4,6})\b/.test(s)
  const act = /\b(che?c?k\w*|ana\w*[sz]\w*|fix\w*|co+r+e?c?t\w*|solve|resolve|s?ta?r?t\w*|stop|bring|run|open|spin|set ?up|add|cr\w{1,4}t\w*|make|build|implement|change|update|track\w*|follow|work on|look (?:at|into)|investigate|continue|push|commit|test|tell|ask|let)\b/.test(s)
  return (thing && act) || (all.some((j) => j.state !== 'ready' && j.state !== 'done') && /\b(also|it|that|this|same)\b/.test(s) && act)
}
export function startJobs(): void {
  void pullJobs()
  onEvent('jobs', (e) => { try { take((JSON.parse(e.data) as { jobs: Job[] }).jobs) } catch { /* next one */ } }); onEvent('hello', () => void pullJobs())
}

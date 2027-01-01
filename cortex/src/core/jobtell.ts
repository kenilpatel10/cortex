import type { Job, Phase } from './jobs'

/** One word for where a piece of work stands. */
export function phaseOf(j: Job): Phase {
  if (j.state === 'ready') return 'ready'; if (j.state === 'done') return 'finished'; if (j.pending) return 'needs'; const t = j.live?.term?.state
  if (j.steps.some((s) => s.state === 'failed') && (!t || t === 'closed')) return 'problem'; if (t === 'waiting') return 'needs'; if (t === 'working') return 'working'
  if (j.state === 'running') return 'setup'; if (t === 'closed') return 'following'; return t === 'done' || t === 'idle' ? 'done' : 'following'
}
const plain = (t = '') => t.replace(/[*`#]/g, '').replace(/\s+/g, ' ').trim(), cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t), aosWord = (s = '') => s.replace(/_/g, ' ')
/** In plain words: what is happening right now, and what comes next or is asked of you. Only what the service really watches (bridge/jobs/run.mjs). */
export function tellJob(j: Job): { now: string; next: string } {
  const p = phaseOf(j), l = j.live ?? {}, run = j.steps.find((s) => s.state === 'run'), bad = j.steps.find((s) => s.state === 'failed'), who = j.to?.name ?? '', tell = 'You get an alert when it finishes or needs you.'
  if (p === 'ready') return { now: 'Nothing has started yet.', next: j.startsAt ? 'It starts by itself when the count ends. Press Wait to hold it.' : 'It waits for your press.' }
  if (p === 'finished') return { now: j.sent ? `Sent on Teams to ${who}.` : j.found ? `The review is over: ${j.found.words}.` : j.kind === 'tfs-new' && j.ticket ? `Ticket ${j.ticket} was created.` : 'Every step is done.', next: 'Nothing more will happen here.' }
  if (p === 'problem') return { now: `Stopped at “${bad!.text}”${bad!.note ? ': ' + bad!.note : '.'}`, next: 'Press Try again, or stop following it.' }
  if (j.pending) return { now: 'Your message to Claude is held, because it can reach other people or cannot be undone.', next: 'Press Send to Claude, or Do not send.' }
  if (p === 'needs') return { now: 'Claude asked a question in its terminal and waits.', next: 'Press Show terminal and answer it there.' }
  if (p === 'working') return { now: cut(plain(l.term?.line) || 'Claude is working in its terminal.', 160), next: tell }
  if (p === 'setup') return { now: run ? run.text + '…' : 'Getting ready…', next: j.kind === 'message' || j.kind === 'pr-act' ? 'This takes a few seconds.' : tell }
  if (p === 'done') return { now: 'Claude has answered and is waiting.', next: 'Read its answer, tell it what to do next, or stop following it.' }
  if (l.review) return { now: `The review is running${l.review.phase ? ': ' + l.review.phase.toLowerCase() : ''}.`, next: 'Its result shows here when it is over.' }
  if (l.aos) return { now: `Agent OS has it: ${aosWord(l.aos.status)}${l.aos.awaiting ? ', and it has a question for you' : ''}.`, next: l.aos.awaiting ? 'Open it in Agent OS and answer.' : 'You get an alert when it moves on or needs you.' }
  if (l.server === 'up') return { now: 'The app is running on this computer.', next: 'It runs until you stop the server or stop following it.' }
  if (l.term?.state === 'closed') return { now: 'Its terminal was closed, so nothing is running.', next: 'Tell it something and a new one opens, or stop following it.' }
  if (j.ticket && j.tfs) return { now: `Nothing is running. Ticket ${j.ticket} is ${j.tfs.state}.`, next: 'I only keep its state up to date here. Stop following it when you no longer need that.' }
  return { now: 'Nothing is running.', next: 'You can stop following it.' }
}
/** What is remembered of a piece of work once it is off the list. */
export interface Past { t: string; s: string; e: string; at: number; /** never started */ r?: boolean; /** it had a folder or a terminal, which stay */ f?: boolean }
export const pastOf = (j: Job, at = Date.now()): Past => ({ t: j.title, s: cut(plain(j.said), 200), e: cut(j.state === 'ready' ? '' : j.live?.reply && !j.sent && !j.found ? 'Claude’s last answer: ' + plain(j.live.reply) : (j.state === 'done' ? '' : 'Last seen: ') + tellJob(j).now, 320), at, ...(j.state === 'ready' ? { r: true } : {}), ...(j.folder || j.tile ? { f: true } : {}) })

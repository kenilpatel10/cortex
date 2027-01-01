/**
 * Notifications. Two sources feed one list:
 *  - the bridge (it watches Azure PRs and Lead Review Hub on its own timer): a PR needs your review, you were added as a reviewer,
 *    someone was added to a PR you review or wrote, a reviewer voted on your PR, your build failed, and every Lead Review run
 *    (started / finished with the verdict / failed) for anyone.
 *  - this page: task reminders and day nudges (remind.ts).
 * The list is kept so you can read what you missed. Alerts (toast, chime, desktop notice) fire only for things that arrive while you are using it.
 */
import { onEvent } from './events'

export type Tone = 'good' | 'warn' | 'bad' | 'info'
export type Kind = 'review' | 'mine' | 'teams' | 'lead' | 'remind'
export interface Note { id: string; at: number; type: string; tone: Tone; title: string; body: string; pr?: { id: number | string; rid?: string }; url?: string; review?: number; local?: boolean; lines?: string[]; /** A Teams message Cortex judged worth your time: what you could tell Cortex to do about it, and its chat. */ ask?: string; act?: string; chat?: string; /** What it belongs to, so several become one entry. */ key?: string }

export const KIND_OF = (t: string): Kind => (t.startsWith('teams.') ? 'teams' : t.startsWith('lead.') ? 'lead' : t === 'review.requested' || t === 'reviewer.added' ? 'review' : t === 'pr.vote' || t === 'ci.failed' || t.startsWith('tfs.') || t.startsWith('aos.') ? 'mine' : 'remind')
export const KIND_LABEL: Record<Kind, string> = { review: 'Reviews for me and new reviewers', mine: 'Votes and builds on my PRs', teams: 'Important Teams messages', lead: 'Lead Review runs (anyone)', remind: 'Task reminders and day nudges' }

/** Listed in the bell but never popped up: they would only be noise. */
const QUIET = new Set(['teams.more', 'reminder.plan', 'reminder.check', 'lead.started'])
const PREFS_KEY = 'cortex.notify.prefs', SEEN_KEY = 'cortex.notify.seen', LOCAL_KEY = 'cortex.notify.local'
export interface Prefs { review: boolean; mine: boolean; teams: boolean; lead: boolean; remind: boolean; sound: boolean; desktop: boolean; nudges: boolean; glow: boolean }
const defaults: Prefs = { review: true, mine: true, teams: true, lead: true, remind: true, sound: true, desktop: true, nudges: true, glow: true }
export const prefs = (): Prefs => { try { return { ...defaults, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') } } catch { return defaults } }
export const setPref = (k: keyof Prefs, v: boolean) => { try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs(), [k]: v })) } catch { /* private mode */ } tell() }

let remote: Note[] = [], local: Note[] = (() => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]') as Note[] } catch { return [] } })(), lastAt = 0, booted = false
const ls = new Set<() => void>(), alerts = new Set<(n: Note) => void>()
const tell = () => ls.forEach((f) => f())
export const onNotes = (f: () => void) => { ls.add(f); return () => { ls.delete(f) } }
export const onAlert = (f: (n: Note) => void) => { alerts.add(f); return () => { alerts.delete(f) } }
export const notes = (): Note[] => [...remote, ...local].sort((a, b) => b.at - a.at).slice(0, 120)
const seenAt = () => Number(localStorage.getItem(SEEN_KEY) || 0)
const CLEAR_KEY = 'cortex.notify.cleared', KEEP_MS = 3 * 864e5
const clearedAt = () => Number(localStorage.getItem(CLEAR_KEY) || 0)
/** Empty the bell. Returns a function that puts everything back. */
export const clearAll = (): (() => void) => { const was = clearedAt(), set = (v: number) => { try { localStorage.setItem(CLEAR_KEY, String(v)) } catch { /* private mode */ } tell() }; set(Date.now()); return () => set(was) }
/** Everything about one PR (or one reminder) is one entry: the latest news, with the earlier ones underneath. */
export interface Group { key: string; top: Note; older: Note[]; fresh: boolean; mine: boolean }
/**
 * The bell's list. Left out: what you cleared, "review started" once there is a result, anything already read and older than 3 days,
 * and PR news whose PR is no longer open (pass the open PR ids; skip it when they are not known).
 * `mine` is false for Lead Review runs by anyone: they are listed, but never counted on the badge.
 */
export function groups(openPrs?: Set<string>): Group[] {
  const p = prefs(), seen = seenAt(), clr = clearedAt(), by = new Map<string, Note[]>()
  for (const n of notes()) {
    if (n.at <= clr || !p[KIND_OF(n.type)] || (n.at <= seen && Date.now() - n.at > KEEP_MS)) continue
    if (n.pr && openPrs?.size && !openPrs.has(String(n.pr.id))) continue
    const k = n.pr ? 'pr' + n.pr.id : n.review ? 'rv' + n.review : n.type.startsWith('teams.') && (n.chat || n.key) ? 'tm' + (n.chat || n.key) : n.id; by.set(k, [...(by.get(k) ?? []), n])
  }
  const out: Group[] = []
  for (const [key, all] of by) {
    const list = all.filter((n) => n.type !== 'lead.started' || !all.some((x) => x.at >= n.at && /^lead\.(done|failed)$/.test(x.type))), own = list.filter((n) => KIND_OF(n.type) !== 'lead')
    if (list.length) out.push({ key, top: list[0]!, older: list.slice(1), fresh: (own.length ? own : list).some((n) => n.at > seen), mine: own.length > 0 })
  }
  return out
}
export const unread = (openPrs?: Set<string>) => groups(openPrs).filter((g) => g.fresh && g.mine).length
export const markRead = () => { try { localStorage.setItem(SEEN_KEY, String(Date.now())) } catch { /* ignore */ } tell() }

/** A notice made in this page (a reminder or nudge). */
export function pushLocal(n: Omit<Note, 'id' | 'at' | 'local'>) {
  const note: Note = { ...n, id: 'L' + Date.now() + Math.random().toString(36).slice(2, 5), at: Date.now(), local: true }
  local = [note, ...local].slice(0, 40); try { localStorage.setItem(LOCAL_KEY, JSON.stringify(local)) } catch { /* ignore */ }
  tell(); if (prefs()[KIND_OF(note.type)] && !QUIET.has(note.type)) alerts.forEach((f) => f(note))
}

async function pull() {
  try {
    const j = (await (await fetch('/api/notify?since=0', { cache: 'no-store' })).json()) as { events: Note[] }
    const have = new Set(remote.map((n) => n.id)), fresh = j.events.filter((e) => !have.has(e.id))
    remote = j.events
    if (booted) fresh.filter((e) => e.at > lastAt && prefs()[KIND_OF(e.type)] && !QUIET.has(e.type)).forEach((e) => alerts.forEach((f) => f(e)))
    else markBaseline()
    lastAt = Math.max(lastAt, ...remote.map((e) => e.at), 0); booted = true; if (fresh.length) tell()
  } catch { /* bridge offline */ }
}
/** First load: whatever already exists counts as already seen for alerts, but stays in the list as unread so you can open it. */
const markBaseline = () => { /* intentionally no alerts for history */ }

export function startNotify() {
  void pull(); setInterval(() => { if (document.visibilityState === 'visible') void pull() }, 30000)
  onEvent('notify', () => void pull()); onEvent('teams', () => dispatchEvent(new CustomEvent('cortex:teams')))
  addEventListener('focus', () => void pull())
}

/** Desktop notification, if you allowed it. Never asks by itself: the bell offers a button. */
export const desktopState = (): 'granted' | 'denied' | 'default' | 'off' => (typeof Notification === 'undefined' ? 'off' : Notification.permission)
export const askDesktop = () => (typeof Notification === 'undefined' ? Promise.resolve('off') : Notification.requestPermission()).then(() => tell())
export function desktop(n: Note) {
  if (n.type.startsWith('teams.')) return // Teams has already shown its own
  if (!prefs().desktop || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try { const x = new Notification(n.title, { body: n.body, tag: n.id, silent: true }); x.onclick = () => { (window as unknown as { cortexDesktop?: { show: () => void } }).cortexDesktop?.show(); window.focus(); x.close() } } catch { /* ignore */ }
}

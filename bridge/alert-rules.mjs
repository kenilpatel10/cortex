// Which alerts reach you. One place decides it for the desktop, the notch and the phone, from one settings file (~/.cortex/alerts.json):
//   team     your team, by name. The same list is what the screens call "my team".
//   teamOnly alerts about a person come only when that person is on your team (your own things and urgent Teams messages always come)
//   repos    pull request alerts come only for these repositories (empty = all of them)
//   off      kinds of alert that are switched off
// Nothing here hides data: every screen still shows everything. It only decides what rings.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const FILE = process.env.CORTEX_ALERTS_FILE || path.join(process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), 'alerts.json')
/** Every kind of alert Cortex can send, in the order the settings show them. `pr`: it is about a pull request, so the repository list applies. */
export const KINDS = [
  { id: 'review.requested', group: 'Pull requests', name: 'A pull request waits for your review', pr: true },
  { id: 'reviewer.added', group: 'Pull requests', name: 'A reviewer was added to a pull request you are on', pr: true },
  { id: 'pr.vote', group: 'Pull requests', name: 'Someone voted on your pull request', pr: true },
  { id: 'ci.failed', group: 'Pull requests', name: 'The build failed on your pull request', pr: true },
  { id: 'nudge.push', group: 'Pull requests', name: 'The author pushed after your review', pr: true },
  { id: 'nudge.reply', group: 'Pull requests', name: 'An answer waits for you in a discussion', pr: true },
  { id: 'lead.started', group: 'AI reviews', name: 'A review started', pr: true },
  { id: 'lead.done', group: 'AI reviews', name: 'A review is ready', pr: true },
  { id: 'lead.failed', group: 'AI reviews', name: 'A review failed', pr: true },
  { id: 'nudge.p1', group: 'Tickets', name: 'A priority 1 ticket became yours' },
  { id: 'teams.msg', group: 'Teams', name: 'A serious Teams message' },
  { id: 'aos.needs', group: 'Agent OS', name: 'A task waits for your answer' },
  { id: 'aos.stage', group: 'Agent OS', name: 'A task moved to its next stage' },
  { id: 'aos.done', group: 'Agent OS', name: 'A task is done' },
  { id: 'brief', group: 'Cortex', name: 'The morning brief' },
  { id: 'phone.job', group: 'On the phone', name: 'A job waits for you or did not work' },
  { id: 'phone.session', group: 'On the phone', name: 'A Claude session waits for you' },
  { id: 'phone.screen', group: 'On the phone', name: 'A screen task asks you or has ended' },
  { id: 'phone.review', group: 'On the phone', name: 'A review you started has ended' },
]
const KNOWN = new Set(KINDS.map((k) => k.id)), PR = new Set(KINDS.filter((k) => k.pr).map((k) => k.id))
const list = (v, max = 200) => [...new Set((Array.isArray(v) ? v : []).map((x) => String(x ?? '').trim().slice(0, 120)).filter(Boolean))].slice(0, max)
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
let R = null
function load() { if (R) return R; let j = {}; try { j = JSON.parse(readFileSync(FILE, 'utf8')) } catch { /* first use: everything rings */ } R = { team: list(j.team), teamOnly: j.teamOnly === true, repos: list(j.repos), off: list(j.off).filter((x) => KNOWN.has(x)) }; return R }
export const alertRules = () => ({ ...load() })
/** Two spellings of one person: the same words, or every word of the shorter one in the longer ("Pankaj" and "Pankaj Bhanderi"). */
export function samePerson(a, b) { const x = norm(a).split(' ').filter(Boolean), y = norm(b).split(' ').filter(Boolean); if (!x.length || !y.length) return false; const [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.every((w) => l.includes(w)) }
export const onTeam = (name) => load().team.some((t) => samePerson(t, name))
/**
 * Does this alert ring? `e`: type, and when known: repo (the repository of the pull request it is about), who (the person it is about, when that is somebody else),
 * always (it comes through the team rule: something of your own, or urgent).
 */
export function alertOk(e) {
  const r = load(), type = String(e?.type || ''); if (r.off.includes(type)) return false
  if (PR.has(type) && e.repo && r.repos.length && !r.repos.some((x) => norm(x) === norm(e.repo))) return false
  if (r.teamOnly && r.team.length && e.who && !e.always && !onTeam(e.who)) return false
  return true
}
/** Change the rules: any of team, teamOnly, repos, off. What is not sent stays as it was. */
export function alertSet(b = {}) {
  const r = load(); if (Array.isArray(b.team)) r.team = list(b.team); if (typeof b.teamOnly === 'boolean') r.teamOnly = b.teamOnly; if (Array.isArray(b.repos)) r.repos = list(b.repos); if (Array.isArray(b.off)) r.off = list(b.off).filter((x) => KNOWN.has(x))
  try { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(r, null, 1)) } catch (e) { return { ok: false, error: 'The alert settings could not be saved: ' + (e.code || e.message) } }
  return { ok: true, ...r }
}

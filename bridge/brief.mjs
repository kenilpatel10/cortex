// The morning brief and the nudges: things Cortex tells you without being asked. It only reads; what it finds becomes an alert, here and on a connected phone.
//   brief    once a working day, at the hour you chose: what waits on you
//   nudges   an author pushed after you asked for changes; someone answered you on a pull request; a new priority 1 ticket is yours
// Kept in ~/.cortex/brief.json: the two switches, the hour, and what was already told, so nothing is said twice.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const FILE = process.env.CORTEX_BRIEF_FILE || path.join(process.env.CORTEX_DIR || path.join(os.homedir(), '.cortex'), 'brief.json')
let st = { brief: true, nudges: true, teams: 'important', at: '09:30', weekdays: true, day: '', seen: null }; try { st = { ...st, ...JSON.parse(readFileSync(FILE, 'utf8')) } } catch { /* first use */ }
const save = () => { try { mkdirSync(path.dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(st), { mode: 0o600 }) } catch { /* told again after a restart at worst */ } }
let D = null, busy = false
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, days = (t) => Math.max(0, Math.round((Date.now() - (Date.parse(t) || Date.now())) / 86400000))
/** What waits on you, in a few lines. */
export async function briefText() {
  const [az, mine, team] = await Promise.all([D.get('/api/azure'), D.get('/api/tfs/mine'), D.get('/api/cadence/team?date=' + ymd())]), prs = az?.ok ? az.prs || [] : [], me = String(az?.me || '').toLowerCase(), out = []
  const wait = prs.filter((p) => p.isMyReview && !p.myVote).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)), reply = prs.filter((p) => p.threads?.awaitingMe), own = prs.filter((p) => me && String(p.author || '').toLowerCase() === me), bad = own.filter((p) => p.mergeStatus === 'conflicts' || p.ci === 'failed')
  if (wait.length) out.push(`${plural(wait.length, 'pull request')} wait for your review. Oldest: #${wait[0].id}, ${days(wait[0].createdAt)} d.`)
  if (reply.length) out.push(`${plural(reply.length, 'pull request')} ${reply.length === 1 ? 'has' : 'have'} an answer waiting for you: ${reply.slice(0, 4).map((p) => '#' + p.id).join(', ')}.`)
  if (bad.length) out.push(`${plural(bad.length, 'pull request')} of yours ${bad.length === 1 ? 'needs' : 'need'} you (conflicts or a failed build): ${bad.slice(0, 4).map((p) => '#' + p.id).join(', ')}.`)
  const items = mine?.ok ? mine.items || [] : [], p1 = items.filter((i) => +i.priority === 1)
  if (items.length) out.push(`${plural(items.length, 'open ticket')} assigned to you${p1.length ? `, ${p1.length} priority 1: ${p1.slice(0, 4).map((i) => '#' + i.id).join(', ')}` : ''}.`)
  const idle = team?.ok ? (team.users || []).filter((u) => !u.self && u.name && !(u.tasks || []).length).map((u) => String(u.name).split(/\s+/)[0]) : []
  if (idle.length) out.push(`Nothing planned today: ${idle.slice(0, 6).join(', ')}${idle.length > 6 ? ` and ${idle.length - 6} more` : ''}.`)
  return { ok: true, lines: out, text: out.length ? out.join('\n') : 'Nothing waits on you this morning.', known: !!az?.ok || !!mine?.ok }
}
async function nudges() {
  const [az, mine] = await Promise.all([D.get('/api/azure'), D.get('/api/tfs/mine')]); if (!az?.ok) return
  const first = !st.seen, seen = st.seen || { push: {}, reply: {}, p1: [] }, next = { push: {}, reply: {}, p1: seen.p1 }
  for (const p of az.prs || []) {
    if (p.myVote < 0 && p.commit) { next.push[p.id] = p.commit; if (!first && seen.push[p.id] && seen.push[p.id] !== p.commit) await D.note({ type: 'nudge.push', key: p.id + ':' + p.commit.slice(0, 8), tone: 'info', title: `${p.author || 'The author'} pushed to #${p.id} after your review`, body: String(p.title || '').slice(0, 120), url: p.url, repo: p.repo, who: p.author }) }
    const n = +p.threads?.awaitingMe || 0; next.reply[p.id] = n; if (!first && n > (seen.reply[p.id] || 0)) await D.note({ type: 'nudge.reply', key: p.id + ':' + n, tone: 'warn', title: `An answer waits for you on #${p.id}`, body: String(p.title || '').slice(0, 120), url: p.url, repo: p.repo })
  }
  if (mine?.ok) { const p1 = (mine.items || []).filter((i) => +i.priority === 1), ids = p1.map((i) => String(i.id)); if (!first) for (const i of p1) if (!seen.p1.includes(String(i.id))) await D.note({ type: 'nudge.p1', key: String(i.id), tone: 'bad', title: `Priority 1 ${i.type || 'ticket'} ${i.id} is yours`, body: String(i.title || '').slice(0, 120) }); next.p1 = ids }
  st.seen = next; save()
}
async function tick() {
  if (busy || !D) return; busy = true
  try {
    const d = new Date(), [h, m] = String(st.at).split(':').map(Number), due = d.getHours() * 60 + d.getMinutes() - (h * 60 + m)
    if (st.brief && st.day !== ymd() && due >= 0 && due < 180 && (!st.weekdays || (d.getDay() > 0 && d.getDay() < 6))) { const b = await briefText(); if (b.known) { st.day = ymd(); save(); await D.note({ type: 'brief', key: ymd(), tone: 'info', title: 'Morning brief', body: b.text }) } }
    if (st.nudges) await nudges()
  } catch { /* the next look tries again */ } finally { busy = false }
}
export function briefInit(deps) { D = deps; setInterval(() => void tick(), Number(process.env.CORTEX_BRIEF_TICK) || 120000).unref(); setTimeout(() => void tick(), 20000).unref() }
/** For Setup: read the settings, change them, or send the brief now. */
export async function briefDo(b = {}) {
  if (b.now) { const r = await briefText(); await D.note({ type: 'brief', key: ymd() + ':' + Date.now(), tone: 'info', title: 'Brief', body: r.text }); return { ok: true, text: r.text } }
  if (b.preview) return briefText()
  let ch = false; for (const k of ['brief', 'nudges', 'weekdays']) if (typeof b[k] === 'boolean') { st[k] = b[k]; ch = true }
  if (b.teams !== undefined) { if (!['important', 'urgent', 'off'].includes(b.teams)) return { ok: false, why: 'Not a choice.' }; st.teams = b.teams; ch = true }
  if (b.at !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(b.at))) return { ok: false, why: 'The hour must look like 09:30.' }; st.at = String(b.at); st.day = ''; ch = true }
  if (ch) save(); return { ok: true, brief: st.brief, nudges: st.nudges, teams: st.teams, at: st.at, weekdays: st.weekdays, last: st.day }
}
/** Which Teams messages you are told about: important (and urgent), urgent, or off. */
export const teamsLevel = () => st.teams

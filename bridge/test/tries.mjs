// Does the real AI understand real sentences? Each is sent to the running Cortex as a try-out: reading is real, and nothing is created, changed, sent or kept.
//   node test/tries.mjs            every sentence below, and what Cortex got wrong before (~/.cortex/jobs/lessons.json, misses.json)
//   node test/tries.mjs shivam     only the sentences with that word
// To add one: the sentence the way it was typed, and the tools of which at least one must be used ('' : an answer with no change). Uses your Claude plan.
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const P = process.env.CORTEX_PORT || 4318, DIR = process.env.CORTEX_JOBS || path.join(os.homedir(), '.cortex', 'jobs'), CHANGE = /^(tfs_create|tfs_edit|teams_message|pr_comment|pr_vote|pr_reviewer|remind|note|kept_done|day|cortex_do|undo)$/
const open = (k, id, name) => ({ open: [{ k, id, name }] })
export const TRIES = [
  ["The name callers can move, but the drawer can't without losing fields. I haven't changed any code. send this message to shivam", 'teams_message'],
  ['shivam ko bol do ki build is red, he should chekc', 'teams_message'],
  ['ek bug bana do: export button kaam nahi kar raha', 'tfs_create'],
  ['let viram know i will join the call late', 'teams_message'],
  ['ask krinal and aditya both for there update', 'teams_message'],
  ['send to shivam what i copied', 'copied'],
  ['what did shivam say last', 'teams_chats'],
  ['any unread mesage in teams i need to see', 'teams_chats'],
  ['in 20 min i have to call the bank ring me', 'remind'],
  ['tommorow morning remaind me to chekc the vapt tracker', 'remind'],
  ['keep in mind for later: try a dark map for terminals, its an idea', 'note'],
  ['just finished reviewing two prs took me 1 hour', 'day'],
  ['today i also have to write release notes put it in my plan', 'day'],
  ['which pr are waiting on me', 'prs_list'],
  ['who has most open prs', 'prs_list people'],
  ['who in team has nothing planed today', 'team_day'],
  ['what are my bugs still open', 'tfs_search'],
  ['crete a bug login page is spining on safari asign to me', 'tfs_create'],
  ['aprove this', 'pr_vote', 'PR'],
  ['what is this about?', 'pr_get', 'PR'],
  ['tell the author to fix the conflicts here', 'teams_message pr_comment', 'PR'],
  ['add viram as reviewer on this one', 'pr_reviewer', 'PR'],
  ['what are my terminals doing', 'sessions'],
  ['review this pr', 'cortex_do', 'PR'],
  ['open claude in cortex and check why the map is slow', 'cortex_do'],
  ['what does this page say', 'browser_page'],
  ['hi', ''],
]
const post = async (b, ms = 110000) => (await fetch(`http://127.0.0.1:${P}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b), signal: AbortSignal.timeout(ms) })).json()
const past = (f) => { try { return JSON.parse(readFileSync(path.join(DIR, f), 'utf8')) } catch { return [] } }
const prs = (await (await fetch(`http://127.0.0.1:${P}/api/azure`)).json()).prs || [], pr = prs.find((p) => p.isMyReview) || prs[0], w = process.argv[2]?.toLowerCase()
const all = [...TRIES, ...past('lessons.json').map((l) => [l.said, null, '', 'meant: ' + l.meant]), ...past('misses.json').slice(-10).map((m) => [m.said, null, '', 'failed before: ' + m.why])].filter((x) => !w || x[0].toLowerCase().includes(w))
let i = 0, bad = 0; const took = []
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let n = i++; n < all.length; n = i++) {
    const [say, want, at, note] = all[n], t0 = Date.now(); let r; try { r = await post({ do: 'plan', text: say, ctx: { dry: true, trial: 't' + n, reason: true, auto: false, ...(at === 'PR' && pr ? open('pr', String(pr.id), pr.title) : { open: [] }) } }) } catch (e) { r = { ok: false, why: e.message } }
    const s = (Date.now() - t0) / 1000, used = (r.steps || []).map((x) => x.split(' ')[0]), fine = (r.steps || []).filter((x) => !/\(no\)/.test(x)); took.push(s)
    const ok = want === null ? null : r.ok && (want ? want.split(' ').some((x) => fine.includes(x)) : !used.some((x) => CHANGE.test(x))); if (ok === false) bad++
    console.log(`${ok === null ? 'look' : ok ? 'ok  ' : 'FAIL'} ${s.toFixed(1).padStart(5)}s  ${say.slice(0, 90)}\n              ${used.join(', ') || 'no tool'} | ${String(r.say || r.why || '').replace(/\s+/g, ' ').slice(0, process.env.SHORT ? 60 : 170)}${note ? '\n              ' + note : ''}`)
  }
}))
took.sort((a, b) => a - b); console.log(`\n${all.filter((x) => x[1] !== null).length - bad} of ${all.filter((x) => x[1] !== null).length} understood. Middle time ${took[took.length >> 1]?.toFixed(1)} s, longest ${took.at(-1)?.toFixed(1)} s. Nothing was changed or sent.`); process.exit(bad ? 1 : 0)

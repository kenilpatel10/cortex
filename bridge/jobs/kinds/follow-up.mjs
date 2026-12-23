import { D, GRAVE, step, str, TILE } from '../core.mjs'
import { add, finish, hold, more, run, say, serverSteps, startNow } from '../run.mjs'
import { serverOff } from '../steps/server.mjs'
import { numbers } from '../rules.mjs'
export default {
  name: 'follow-up', wait: { typed: 6000, spoken: 10000 },
  does: 'A further word about work that is already going: tell its Claude something, start or stop its server, show its terminal, or stop following it. Also: tell one named terminal something.',
  acts: ['tell', 'server_on', 'server_off', 'open', 'finish'],
  actRule: '"tell": a further instruction for something in JOBS or TERMINALS (fix this too, run the tests, push it). "server_on"/"server_off": only start or stop the local server of a job. "open": show the terminal of a job. "finish": stop following a job.',
  fields: '"to":"id of one of JOBS or TERMINALS, or empty"',
  rules: [
    'Use a TERMINALS id only when the lead names a terminal to talk to ("tell the AI chat terminal to..."). A ticket or branch that also shows up in a terminal\'s name is still "new".',
    'If one JOB is clearly the subject (same ticket, "it", "that", "also") and the lead adds an instruction, use "tell" with its id.',
  ],
  match: (f) => f.act !== 'new',
  /** { tile, text } from the phone's Sessions list. The press is the go-ahead, unless it reaches other people: then it waits for one more. */
  async make(b) {
    const text = str(b.text, 1500), ses = TILE.test(b.tile || '') && (await D.cached()).sessions.find((x) => x.tile === b.tile); if (!ses) return { ok: false, why: 'That terminal is not there any more.' }
    if (!text) return { ok: false, why: 'Say what to tell it.' }
    const grave = GRAVE.test(text), r = { ok: true, job: add({ kind: this.name, title: String(ses.name).slice(0, 80), said: text, brief: text, tile: ses.tile, project: { name: ses.repo, path: ses.repoPath }, steps: [step('tell', `Tell the terminal "${String(ses.name).slice(0, 60)}"`, text)], how: 'rules', auto: 0, grave }) }
    if (!grave) startNow(r.job.id); return r
  },
  quickDoes: '"start the server", "stop server", "open the terminal", "stop following": when it can only be one job, because one is followed or its ticket number is said.',
  quick(t, c) {
    const s = t.replace(/^please /, '').replace(/ please$/, ''), n = numbers(s), body = s.replace(/\b(of|for|on|in)? ?(ticket )?\d{4,6}\b/g, '').replace(/\b(the|its|my|local|dev|that|this|it|job|work)\b/g, '').replace(/\s+/g, ' ').trim()
    const act = /^(start|run|bring up|up|restart) server$/.test(body) ? 'server_on' : /^(stop|kill|shut ?down|down|end) server$/.test(body) ? 'server_off' : /^(open|show|show me) (terminal|claude)$/.test(body) ? 'open' : /^(stop following|finish|unfollow)$/.test(body) ? 'finish' : ''
    if (!act || n.length > 1) return null
    const l = n.length ? c.act.filter((j) => j.ticket === n[0]) : c.act; return l.length === 1 ? { act, to: l[0].id } : null
  },
  async plan(f, c) {
    const { act, text, brief, grave } = c, j = act.find((x) => x.id === f.to) || (act.length === 1 && !TILE.test(f.to || '') ? act[0] : null), s = c.snap.sessions.find((x) => x.tile === f.to)
    if (f.act === 'tell' && s && !j) return { ok: true, job: add({ kind: this.name, title: s.name.slice(0, 80), said: text, brief, tile: s.tile, project: { name: s.repo, path: s.repoPath }, steps: [step('tell', `Tell the terminal "${s.name.slice(0, 60)}"`, brief)], auto: c.wait(this), grave }) }
    if (!j) return c.say(act.length ? 'Which one do you mean? I am following: ' + act.map((x) => x.title).join('; ') + '.' : 'I am not following any work yet, so there is nothing to do that to.')
    if (f.act === 'tell') { if (grave) return { ok: true, job: hold(j, brief), held: true }; const w = await say(j, brief); return { ok: true, job: j, say: w || 'Passed on to Claude.' } }
    if (f.act === 'server_on') { if (!j.folder) return c.say('That work has no folder of its own, so there is no server to start.'); more(j, serverSteps(j)); void run(j); return { ok: true, job: j, say: 'Starting the server.' } }
    if (f.act === 'server_off') { await serverOff(j); return { ok: true, job: j, say: 'Server stopped.' } }
    if (f.act === 'open') return TILE.test(j.tile || '') ? { ok: true, job: j, show: j.tile, say: 'Here is its terminal.' } : { ok: true, job: j, say: 'This work has no terminal.' }
    finish(j); return c.say(`No longer following "${j.title}". Its folder and terminal are still there.`)
  },
}

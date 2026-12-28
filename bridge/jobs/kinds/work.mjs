import { settings } from '../../setup.mjs'
import { REF, step, str } from '../core.mjs'
import { add, hold, say } from '../run.mjs'
import { numbers } from '../rules.mjs'
import { whereIs } from '../where.mjs'
export default {
  name: 'work', wait: { typed: 6000, spoken: 10000 },
  does: 'Work on code, or following a ticket: reads the ticket, gets the right branch (its own folder only when code changes or a server is needed), starts the local server if asked, and opens a Claude terminal with a briefing. Can also add the ticket to Agent OS.',
  fields: '"project":"exact name from PROJECTS or GROUPS, or empty","branch":"exact name from BRANCHES, or empty","new_branch":true|false,"new_name":"name for the new branch, only if the lead gave one, else empty","base":"branch the new one starts from, only if the lead said it, else empty","server":true|false,"claude":true|false,"change_code":true|false',
  rules: [
    'claude is true when someone must look at, analyse, check or change code, or when a Claude terminal is asked for. Only tracking a ticket, or only starting a server, needs no Claude.',
    'change_code is true only when the lead asks to fix, correct, change, add or build. "check", "analyse", "look at" alone is false.',
    'branch: pick from BRANCHES only. If the work changes code and no listed branch fits, leave branch empty and set new_branch true. Also set it when the lead asks for a new branch. For looking only, with no branch meant, leave both empty/false.',
    'project: choose from the ticket\'s area, the branch list or the words used. ' + (settings().notes ? 'About the projects, from the lead: ' + String(settings().notes).replace(/[\r\n]+/g, ' ') + ' ' : '') + 'The word "server" in "bring up the server" means a local dev server, not a project.',
    'brief: only what Claude itself must do with the code. Leave out making branches, starting the server, adding to Agent OS and live tracking: the app does those. If nothing is left, write: Read the ticket, find where this lives in the code, and explain the cause and what you would do.',
    'brief: keep every fact, name and number the lead gave, add nothing new, no greeting. Keep "push", "commit" or "raise a PR" only if the lead said it.',
  ],
  match: () => true,
  quickDoes: '"review pull request 722", "check pr 722": an open pull request, reviewed on its own branch with nothing changed. "open claude in shop": a plain session in that project. "fix 37101 in shop", "check 51234 in shop": one ticket that TFS has, one project named exactly, and one plain verb. Fix makes its branch and opens Claude to change code; check, review or look opens Claude to read only.',
  quick(t, c) {
    const open = /^(?:please )?(?:open|start|new) (?:a |new )?(?:claude|session|terminal)(?: session| terminal)? (?:in|for|on) ([\w.-]+)$/.exec(t), op = open && c.pj.find((p) => p.name.toLowerCase() === open[1])
    if (op) return { act: 'new', ticket: '', project: op.name, claude: true, change_code: false, title: 'Claude in ' + op.name, brief: 'The lead opened this session from the phone and will tell you what to do next. Wait for the instruction.' }
    // one open pull request and one plain verb: a review that reads and changes nothing. One that is not open, or with more words, goes to the AI as before
    const rv = /^(?:please )?(?:review|check|look at) (?:the )?(?:pr|pull request) ?#?(\d{2,6})$/.exec(t)
    if (rv && c.pr && !c.hub && String(c.pr.id) === rv[1]) return { act: 'new', ticket: '', project: c.pr.repo, claude: true, change_code: false, title: 'Review PR ' + c.pr.id, brief: `Review pull request ${c.pr.id}${c.pr.title ? ` "${String(c.pr.title).slice(0, 120)}"` : ''} in ${c.pr.repo}. Do not change any code: report what you find.` }
    const n = numbers(t), m = /^(?:please )?(fix|solve|resolve|check|review|look at|look into|analyse|analyze|investigate)\b/.exec(t); if (!m || n.length !== 1 || c.prN) return null
    const words = t.split(/[^\w.-]+/), tk = c.cand.find((x) => String(x.id) === n[0]), ps = c.pj.filter((p) => words.includes(p.name.toLowerCase())); if (!tk || ps.length !== 1) return null
    // nothing else may be left in the sentence: an extra word is an extra wish, and that is for the AI
    const left = t.replace(m[0], '').replace(n[0], '').replace(ps[0].name.toLowerCase(), '').replace(/\b(please|the|a|ticket|bug|issue|task|story|in|on|of|for|project|repo|tfs)\b/g, '').replace(/[^a-z0-9]+/g, ''); if (left) return null
    const change = /^(fix|solve|resolve)$/.test(m[1])
    return { act: 'new', ticket: n[0], project: ps[0].name, claude: true, change_code: change, title: tk.title.slice(0, 70), brief: `${change ? 'Fix' : 'Look into'} ${tk.type} ${tk.id} "${tk.title}" in ${ps[0].name}.${change ? '' : ' Do not change any code: report what you find.'} Read the ticket first.` }
  },
  async plan(f, c) {
    const { text, pj, gr, rf, pr, prN, act, brief, grave } = c, { ticket, tk } = c.ticket(f)
    const wantsCode = !!f.claude || !!f.server; let p = pj.find((x) => x.name === f.project), grp = p ? null : gr.find((x) => x.name === f.project)
    let b = rf.find((x) => x.name === f.branch && (!p || x.path === p.path)) || rf.find((x) => x.name === f.branch); if (b) { p = { name: b.project, path: b.path }; grp = null }
    // a pull request is worked on its own branch, never on a new one
    if (pr) { const pp = pj.find((x) => x.name === pr.repo); if (!pp) return c.say(`Pull request ${pr.id} is in ${pr.repo}, and I do not have that project on this computer.`); p = pp; grp = null; b = { name: pr.source, project: pp.name, path: pp.path }; f.branch = pr.source }
    else if (prN && !b && wantsCode) return c.say(`I could not find pull request ${prN} among the open ones, so I do not know its branch. Tell me the branch name.`)
    if (f.branch && !b) return c.say(`I could not find a branch called "${str(f.branch, 80)}". Give me its exact name.`)
    // no project was named: it is worked out from the ticket, the branches, the pull requests, your words and the code. Chosen only when one clearly leads
    let chose = ''
    if (wantsCode && !p && !grp) {
      const w = await whereIs(c, ticket, tk)
      if (w.pick) { p = w.pick; chose = w.why; if (!b && w.branch) { const x = rf.find((y) => y.name === w.branch && y.path === p.path); if (x) b = x } }
      else if (w.close) return c.say(`I am not sure which project this is in. It could be ${w.close.map((x) => `${x.p.name} (${x.why})`).join(', or ')}. Which one?`)
      else return c.say(`Which project is this for? I know: ${[...c.names].slice(0, 12).join(', ')}${c.gs.length ? ', and the groups ' + c.gs.join(', ') : ''}.`)
    }
    if (!wantsCode && !ticket) return c.say('Which ticket? Give me its number.')
    if (ticket && !tk && !(b && text.toLowerCase().includes(b.name.toLowerCase()))) return c.say(c.unread(ticket))
    // the same ticket again: its Claude gets the new instruction, a second job is not started
    const same = ticket && act.find((j) => j.ticket === ticket && (!b || j.branch === b.name))
    if (same && !f.agent_os && !(f.server && !same.server)) { if (wantsCode && brief) { if (grave) return { ok: true, job: hold(same, brief), held: true }; const w = await say(same, brief); return { ok: true, job: same, say: w || 'I was already following this, so I passed it on to the same Claude.' } } return { ok: true, job: same, say: 'I am already following this.' } }
    let branch = b?.name || '', fresh = false
    const called = str(f.new_name, 120).replace(/\s+/g, '-'); if (called && (!REF.test(called) || !text.toLowerCase().includes(called.toLowerCase()))) return c.say('What should the new branch be called?')
    if (p && !branch && (f.new_branch || f.change_code)) {
      // a new branch is made for a ticket, or when you ask for one: never just because none was named
      if (!ticket && !called && !/\bnew\s+b\w*[cn]h\b/i.test(text)) return c.say(`Which branch in ${p.name} should this be on? Name a branch, a pull request or a ticket, or say "on a new branch".`)
      fresh = true; branch = called ? called : ticket ? `${/bug/i.test(tk?.type || '') ? 'bugfix' : 'feature'}/TFS-${ticket}` : 'feature/' + (str(f.title, 50).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'work-' + Date.now().toString(36))
    }
    const base = fresh && REF.test(str(f.base)) ? str(f.base) : '', title = str(f.title, 80) || (tk ? tk.title.slice(0, 80) : 'Work')
    const steps = []
    if (ticket) steps.push(step('ticket', `Read ticket ${ticket}`))
    if (p && (branch || f.server)) steps.push(step('folder', fresh ? `Make the branch ${branch} in its own folder` : branch && !f.change_code && !f.server ? `Read ${branch}, without a new folder` : branch ? `Get the code of ${branch}` : `Use your ${p.name} folder as it is`))
    if (f.server && p) steps.push(step('server', 'Start the local server'))
    if (f.claude) steps.push(step('claude', `Open a Claude terminal in ${branch && (fresh || f.change_code || f.server) ? 'that folder' : 'the ' + (p || grp).name + ' group'}`, brief))
    if (f.agent_os && ticket) steps.push(step('aos', 'Add it to Agent OS, waiting in the backlog'))
    return { ok: true, job: add({ kind: this.name, title: ticket && !title.includes(ticket) ? `${ticket} ${title}` : title, said: text, brief, change: !!f.change_code, ticket, project: p || (grp ? { name: grp.name, group: grp.id } : null), branch, fresh, base, wantServer: !!f.server, steps, ...(chose ? { facts: chose + ' Cancel and name the project if that is wrong.' } : {}), auto: c.wait(this), grave }) }
  },
}

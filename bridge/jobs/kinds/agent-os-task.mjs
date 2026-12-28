import { profile } from '../../setup.mjs'
import { step, str } from '../core.mjs'
import { add } from '../run.mjs'
import { self } from '../local.mjs'
const slug = (t) => str(t, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'task-' + Date.now().toString(36)
export default {
  name: 'agent-os-task', wait: { typed: 10000, spoken: 15000 },
  does: 'Adds a task to Agent OS that is not a ticket: an investigation, or a piece of work described in words. Cortex writes it up (goal, what is known, when it is done, the pull request or ticket it is about) and adds it to the backlog through the Agent OS API. It never starts the task: you do. Then its stages are followed and you are told when it moves or waits for you.',
  fields: '"aos_task":null or {"kind":"investigation"|"task","title":"task title, 4 to 10 words","goal":"what must be found out or done","context":"everything the lead said about it: where it shows, since when, who or what is affected, what was tried","done_when":"how to tell it is finished, only if the lead said it or it is plain from the goal, else empty"}',
  rules: ['aos_task is filled only when the lead asks to add or create a task in Agent OS (also said "agents o", "squad task", "squad board", "investigation task") for work described in words, with no existing ticket number to add. Then agent_os, claude, change_code and server are false and "ticket" is empty unless the lead named a ticket it relates to. An existing ticket that must itself be added goes through agent_os, and then aos_task is null. kind: "investigation" when something must be looked into, researched or explained; "task" when something must be built or changed. goal and context: correct English, every fact, name and number the lead gave, nothing added. If the lead did not say what the task is about, leave aos_task null and put one short question in ask.'],
  match: (f) => !!(f.aos_task && typeof f.aos_task === 'object' && str(f.aos_task.title)) && !f.tfs_new,
  async plan(f, c) {
    const t = f.aos_task, kind = t.kind === 'task' ? 'task' : 'investigation', title = str(t.title, 200), goal = str(t.goal, 3000), ctx = str(t.context, 6000), done = str(t.done_when, 1000)
    if (!goal) return c.say(kind === 'task' ? 'What should the task do? Say it in a sentence and I add it.' : 'What should be found out? Say it in a sentence and I add it.')
    // what it is about: a ticket that was really named or is on screen, and a pull request that was named or is open on screen
    const { ticket, tk } = c.ticket(f); let pr = c.pr; if (!pr) { const n = c.prN || /#(\d{1,7})/.exec(String(c.ctx?.pr || ''))?.[1]; if (n) pr = ((await self('/api/azure'))?.prs || []).find((x) => String(x.id) === String(n)) || null }
    const about = [tk && `TFS ticket ${ticket} "${tk.title}" (${tk.type}, ${tk.state})`, pr && `Pull request ${pr.id} "${str(pr.title, 160)}" in ${pr.repo}${pr.source ? ', branch ' + pr.source : ''}${pr.url ? ' ' + pr.url : ''}`].filter(Boolean)
    const head = kind === 'task' ? 'Task' : 'Investigation', who = profile().name
    const description = [`${head}${who ? ', asked by ' + who : ''} from Cortex.`, `## Goal\n${goal}`, ctx && `## What is known\n${ctx}`, about.length && `## It is about\n${about.map((x) => '- ' + x).join('\n')}`, `## Done when\n${done || (kind === 'task' ? 'The change is made, checked, and what was changed is written down.' : 'The cause or answer is written down with the evidence for it, and what to do next is proposed. No code is changed.')}`].filter(Boolean).join('\n\n')
    const task = { title: `${head}: ${title}`.slice(0, 300), description, branch: `${kind === 'task' ? 'feature' : 'investigate'}/${ticket ? 'TFS-' + ticket + '-' : ''}${slug(title)}` }
    return { ok: true, job: add({ kind: this.name, title: `Agent OS: ${title}`.slice(0, 90), said: c.text, brief: '', ticket: ticket && tk ? ticket : '', task, project: null, branch: '', facts: `${head}, waiting in the backlog until you start it.${about.length ? ' About ' + about.map((x) => x.split(' "')[0]).join(' and ') + '.' : ''}`, steps: [step('aos', `Add "${title.slice(0, 80)}" to Agent OS, waiting in the backlog`, description)], auto: c.wait(this), grave: c.grave }) }
  },
}

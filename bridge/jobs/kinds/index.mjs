// Every kind of job Ask can start. One file each, in one shape:
//   name      its name                         does    what it does, in plain words (shown by /jobs)
//   wait      how long it counts down before starting by itself, typed and spoken. Anything that reaches others waits for a press instead.
//   fields    its part of the form the AI fills in      rules   how the AI must fill that part
//   match(f)  is this filled form one of mine? The first kind that says yes takes it, in the order below.
//   plan(f, c)  checks everything, then answers with a job (its steps) or a sentence. Nothing outside is changed here: that is for the steps.
// To add a kind: write the file, put it in this list before `work`, and add its cases to test/cases.mjs.
//   follow    false: when its steps are done there is nothing to follow, so the job is finished and leaves the list of work in progress
//   answers   true: it answers a question (act "none") instead of starting work
//   make(b)   for a kind the page makes directly, without the AI form (a Teams message)       edit(j, b)  a change made on the card before it starts
import followUp from './follow-up.mjs'; import tfsNew from './tfs-new.mjs'; import tfsEdit from './tfs-edit.mjs'; import agentOs from './agent-os.mjs'; import message from './message.mjs'; import prAct from './pr-act.mjs'; import work from './work.mjs'
import agentOsStart from './agent-os-start.mjs'; import daySync from './day-sync.mjs'; import agentOsTask from './agent-os-task.mjs'; import prReview from './pr-review.mjs'; import update from './update.mjs'; import screen from './screen.mjs'
export const KINDS = [update, screen, followUp, tfsNew, tfsEdit, agentOsTask, agentOs, agentOsStart, message, prAct, daySync, prReview, work]

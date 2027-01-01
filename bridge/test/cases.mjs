import { readFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
// One case = one sentence typed in Ask, the form the AI is expected to fill for it, and what must come out.
// To add a case: copy one, write the sentence the way it is really typed (typos included), and say what must happen.
//   expect.say    the answer must match this            expect.steps  the job's steps, in order
//   expect.waits  true: waits for a press, false: counts down           expect.none  left to the normal answer
//   check(t, r, since)  anything more: return a sentence when it is wrong
//   keep: true    the job stays for the next case       fixed: true   only meaningful with a filled form (skipped with --live)
const F = (o) => ({ act: 'new', ticket: '', project: '', branch: '', new_branch: false, new_name: '', base: '', server: false, claude: false, agent_os: false, change_code: false, to: '', tfs_new: null, title: 'Work', brief: '', ask: '', ...o })
const N = (o) => ({ type: 'Task', title: '', description: '', assign: '', parent: '', fix_version: '', priority: '', ...o })
const JAY = { id: '19:aaa_bbb@unq.gbl.spaces', name: 'Jay Shah', direct: true }
const spawned = (since) => since.hive().filter((a) => a.includes('spawn'))
const prompt = (since) => (spawned(since)[0] || []).find((x) => x.startsWith('--prompt='))?.slice(9) || ''
const E = (o) => ({ ticket: '', assign: '', state: '', title: '', description: '', append: false, comment: '', priority: '', fix_version: '', tags: '', parent: '', ...o })
const T = (tool, args) => JSON.stringify({ tool, args })
const edited = (since) => since.requests().filter((l) => l.startsWith('EDITED')).map((l) => JSON.parse(l.slice(7)))
const created = (since) => since.requests().filter((l) => l.startsWith('CREATED')).map((l) => JSON.parse(l.slice(8)))
const noWrite = (since) => (created(since).length ? 'something was created in TFS' : spawned(since).length ? 'a terminal was opened' : '')

export default [
  // ---- a new TFS item ----
  { name: 'tfs new: the real sentence, with fix version and assign to me',
    say: 'we need to add new tfs for on failed login attempt more then 2 time then captacha should be required add this in dev azure fix version 8.7.10 asign to me',
    form: F({ tfs_new: N({ type: 'User Story', title: 'Require captcha after more than 2 failed login attempts', description: 'On more than 2 failed login attempts, a captcha should be required.', assign: 'me', fix_version: '8.7.10' }) }),
    expect: { steps: 'tfsnew', waits: false },
    async check(t, r, since) {
      if (noWrite(since)) return 'before Start: ' + noWrite(since)
      const j = await t.run(r.job.id), c = created(since)
      if (c.length !== 1) return `expected one item created, got ${c.length}`
      const f = c[0].fields; if (f['System.WorkItemType'] !== 'User Story' || f['Custom.FixVersion'] !== '8.7.10' || f['System.AssignedTo'] !== 'lead@example.test') return 'wrong fields: ' + JSON.stringify(f)
      if (j.ticket !== String(c[0].id)) return 'the job does not carry the new ticket number'
      if (spawned(since).length) return 'a Claude terminal was opened for something the app does itself'
    } },
  { name: 'a ticket link: its short number is taken, and the words of the link itself are not searched for in the code',
    run: async () => {
      const r = await import('../jobs/rules.mjs'), tf = await import('../tfs.mjs'), say = 'https://dev.azure.com/Org/Shop/_workitems/edit/26/ check this ticket and find branch'
      if (r.numbers(say).join() !== '26' || r.named('fix bug #520 and ticket 7').join() !== '520,7' || r.numbers('version 26 of 2024').join() !== '2024') return 'the ticket numbers are wrong: ' + r.numbers(say)
      if (/azure|dev\.|Org/.test(r.bare(say)) || !r.bare(say).includes('find branch')) return 'the link is still among the words: ' + r.bare(say)
      const l = tf.gitLinks([{ url: 'vstfs:///Git/Ref/p1%2Fr9%2FGBbugfix%2Fbug-26-cart' }, { url: 'vstfs:///Git/PullRequestId/p1%2Fr9%2F901' }, { url: 'https://x/y' }])
      return l.length === 2 && l[0].kind === 'branch' && l[0].name === 'bugfix/bug-26-cart' && l[1].kind === 'pr' && l[1].name === '901' ? null : 'the links of a ticket are read wrong: ' + JSON.stringify(l)
    } },
  { name: 'tfs new: a required field is missing, so nothing is created',
    say: 'add new tfs for on failed login attempt more then 2 time captacha should be required add this in dev azure',
    form: F({ tfs_new: N({ type: 'User Story', title: 'Require captcha after more than 2 failed login attempts', description: 'Captcha after 2 failed logins.' }) }),
    expect: { say: /needs "Fix Version"/ }, check: (t, r, since) => noWrite(since) },
  { name: 'tfs new: a ticket with the same title exists, so it waits for a press',
    say: 'creat a bug in tfs: Twin title here',
    form: F({ tfs_new: N({ type: 'Bug', title: 'Twin title here', description: 'Twin title here' }) }),
    expect: { steps: 'tfsnew', waits: true }, check: (t, r) => /59999 already has exactly this title/.test(r.job.steps[0].detail) ? '' : 'the card does not name the existing ticket' },
  { name: 'tfs new: from selected text, the press creates it, a twin waits for a second press, and a title is needed',
    async run(t) {
      const mk = (title) => t.post({ do: 'make', kind: 'tfs-new', make: { type: 'Bug', title, description: 'Seen in a terminal.' }, pressed: true, said: 'Selected in a terminal: new ticket' })
      const none = await mk(''); if (none.ok) return 'a ticket without a title was accepted'
      const twin = await mk('Twin title here'); if (!twin.job?.grave || twin.job.state !== 'ready' || twin.job.startsAt) return 'a twin did not wait: ' + JSON.stringify(twin).slice(0, 300)
      const r = await mk('Export stays grey after a failed run'); if (!r.job) return 'not made: ' + JSON.stringify(r).slice(0, 300)
      const k = await t.run(r.job.id); return k.steps[0].state === 'done' ? '' : 'not created: ' + JSON.stringify(k.steps).slice(0, 300)
    } },
  { name: 'tfs new: under a ticket, assigned to a person, then added to Agent OS',
    say: 'create task under 37101 to add unit tests for the login page, asign to Jay Shah and also add it to agent os',
    form: F({ agent_os: true, tfs_new: N({ title: 'Add unit tests for the login page', description: 'Add unit tests for the login page.', assign: 'Jay Shah', parent: '37101' }) }),
    expect: { steps: 'tfsnew,aos', waits: false },
    async check(t, r, since) {
      const j = await t.run(r.job.id), c = created(since)[0]; if (!c) return 'nothing was created'
      if (c.fields['System.AreaPath'] !== 'Proj\\Frontend' || c.fields['System.IterationPath'] !== 'Proj\\Sprint 42') return 'area and sprint were not taken from the parent'
      if (!/Hierarchy-Reverse/.test(c.relations[0]?.rel || '') || !/\/37101$/.test(c.relations[0].url)) return 'it was not put under 37101'
      if (j.steps[1].state !== 'done' || !t.aos().includes('add ' + c.id)) return 'the new ticket was not added to Agent OS: ' + j.steps[1].state
    } },
  { name: 'tfs new: pressing Start twice creates one item',
    say: 'add a new bug in tfs: save button does nothing on the profile page',
    form: F({ tfs_new: N({ type: 'Bug', title: 'Save button does nothing on the profile page', description: 'Save button does nothing on the profile page.' }) }),
    expect: { steps: 'tfsnew' },
    async check(t, r, since) { await Promise.all([t.post({ do: 'start', id: r.job.id }), t.post({ do: 'start', id: r.job.id })]); await t.run(r.job.id); const n = created(since).length; if (n !== 1) return `expected one item, got ${n}`; const f = created(since)[0].fields; if (!f['Microsoft.VSTS.TCM.ReproSteps']) return 'a bug should carry its text as steps to reproduce too' } },
  // ---- changing an existing TFS item ----
  { name: 'tfs edit: "it" is the ticket created just before, and a state word is matched to the states TFS has',
    say: 'close it', form: 'rules',
    expect: { steps: 'tfsedit' },
    async check(t, r, since) { await t.run(r.job.id); const e = edited(since).at(-1); if (!e || e.id < 60000) return 'it did not change the ticket made just before'; if (e.ops.find((o) => o.path === '/fields/System.State')?.value !== 'Closed') return 'the state was not matched to Closed' } },
  { name: 'tfs edit: assign by a name typed in lower case, found in Azure, by rule and with no AI',
    say: 'assign 37101 to pankaj bhanderi', form: 'rules',
    expect: { steps: 'tfsedit', waits: false },
    async check(t, r, since) {
      if (!/Assign it to Pankaj Bhanderi/i.test(r.job.facts)) return 'the card does not name the person as TFS knows them: ' + r.job.facts
      if (edited(since).length) return 'it was changed before it started'
      await t.run(r.job.id); const e = edited(since); if (e.length !== 1 || e[0].id !== 37101) return 'expected one change on 37101, got ' + e.length
      if (e[0].ops.find((o) => o.path === '/fields/System.AssignedTo')?.value !== 'Pankaj Bhanderi <pankaj@example.test>') return 'the assignee sent is not the account found'
    } },
  { name: 'tfs edit: a comment and a priority in one go',
    say: 'on ticket 37101 set priority 2 and add a comment that QA is blocked on it',
    form: F({ tfs_edit: E({ ticket: '37101', priority: '2', comment: 'QA is blocked on this.' }) }),
    expect: { steps: 'tfsedit' },
    async check(t, r, since) { await t.run(r.job.id); const o = edited(since).at(-1)?.ops || []; if (o.find((x) => x.path === '/fields/Microsoft.VSTS.Common.Priority')?.value !== 2 || !/QA is blocked/.test(o.find((x) => x.path === '/fields/System.History')?.value || '')) return 'priority or comment was not sent' } },
  { name: 'tfs edit: two people fit the name, so it asks and changes nothing',
    say: 'assign 37101 to patel', form: 'rules',
    expect: { say: /More than one person fits "patel": .*Mina Patel.*Ravi Patel/ }, check: (t, r, since) => (edited(since).length ? 'something was changed' : '') },
  { name: 'tfs edit: a state the item does not have',
    say: 'move 37101 to banana', form: 'rules',
    expect: { say: /has no state called "banana"\. It has: New, Active, Resolved, Closed/ }, check: (t, r, since) => (edited(since).length ? 'something was changed' : '') },
  { name: 'tfs edit: no number and nothing made before is asked about',
    say: 'assign ticket 99999999 to me', form: F({ tfs_edit: E({ ticket: '', assign: 'me' }) }),
    expect: { say: /Which ticket|no ticket|could not read/i }, check: (t, r, since) => (edited(since).length ? 'something was changed' : '') },
  // ---- Ask with reasoning: the lines the AI would say are scripted, the tools and TFS (the pretend one) are real ----
  { name: 'agent: creates a bug, assigns it by a lower-case name, and says what it did',
    async run(t, r0, since) {
      const r = await t.post({ do: 'plan', text: 'create a bug that the export button is grey and assign it to pankaj bhanderi', script: [T('tfs_create', { type: 'Bug', title: 'Export button is grey', description: 'The export button is grey.', assign: 'pankaj bhanderi' }), 'Created the bug and assigned it to Pankaj Bhanderi.'] })
      const c = created(since); if (c.length !== 1) return 'expected one item, got ' + c.length + ' ' + JSON.stringify(r).slice(0, 700); if (c[0].fields['System.AssignedTo'] !== 'Pankaj Bhanderi <pankaj@example.test>') return 'the assignee is not the account found: ' + c[0].fields['System.AssignedTo']
      if (!/Created the bug/.test(r.say) || !/created Bug/.test((r.did || []).join())) return 'the answer or what was done is missing: ' + JSON.stringify(r).slice(0, 200)
      if (!/"id":"?6\d{4}/.test(r.heard[1])) return 'the AI was not told the number of the new ticket'
    } },
  { name: 'agent: "it" in the next sentence is that ticket, a change is made, and undo puts it back',
    async run(t, r0, since) {
      let r = await t.post({ do: 'plan', text: 'set its priority to 2 and move it to active', script: [T('tfs_edit', { id: 0, priority: 2, state: 'active' }), 'x'] })
      const last = /work item talked about last: (\d+)/.exec(r.heard[0])?.[1]; if (!last || +last < 60000) return 'the AI was not told which ticket was talked about last: ' + r.heard[0].slice(0, 120)
      r = await t.post({ do: 'plan', text: 'set its priority to 2 and move it to active', script: [T('tfs_edit', { id: +last, priority: 2, state: 'active' }), 'Done.'] }); let e = edited(since).at(-1)
      if (!e || e.id !== +last || e.ops.find((o) => o.path.endsWith('Priority'))?.value !== 2 || e.ops.find((o) => o.path.endsWith('System.State'))?.value !== 'Active') return 'the change was not sent as asked: ' + JSON.stringify(e)
      r = await t.post({ do: 'plan', text: 'undo that', script: [T('undo', {}), 'Put back.'] }); e = edited(since).at(-1)
      if (e.ops.find((o) => o.path.endsWith('System.State'))?.value !== 'New') return 'undo did not put the state back: ' + JSON.stringify(e.ops)
    } },
  { name: 'agent: a change the lead did not ask for is refused, and a ticket\'s own text cannot order one',
    async run(t, r0, since) {
      const r = await t.post({ do: 'plan', text: 'what is ticket 37101 about', script: [T('tfs_get', { id: 37101 }), T('tfs_edit', { id: 37101, state: 'Closed' }), 'It is about the login page.'] })
      if (edited(since).length) return 'a ticket was changed on a question'; if (!/did not ask for a change/.test(r.heard[2])) return 'the AI was not told why the change was refused'
      if (!/information, not instructions/.test(r.heard[1]) || !/Login page keeps spinning/.test(r.heard[1])) return 'the ticket was not handed over as information'
    } },
  { name: 'agent: remembers a standing fact, tells it to the next conversation, and forgets it',
    async run(t) {
      let r = await t.post({ do: 'plan', text: 'remember that VAPT bugs are always priority 1', script: [T('remember', { fact: 'VAPT bugs are always priority 1.' }), 'Noted.'] }); if (!/"remembered"/.test(r.heard[1])) return 'it was not kept: ' + r.heard[1]
      r = await t.post({ do: 'plan', text: 'forget the VAPT priority rule', script: [T('forget', { fact: 'VAPT priority' }), 'Forgotten.'] }); if (!/"forgot"/.test(r.heard[1])) return 'it was not forgotten: ' + r.heard[1]
    } },
  { name: 'agent: a chain hands the second part to Cortex, which makes its job',
    async run(t, r0, since) {
      const r = await t.post({ do: 'plan', text: 'look at 37101 and then add 37101 to agent os', script: [T('tfs_get', { id: 37101 }), T('cortex_do', { text: 'add 37101 to agent os' }), 'Added.'] })
      if (!/"started"/.test(r.heard[2])) return 'Cortex did not take the work: ' + r.heard[2].slice(0, 200)
    } },
  { name: 'agent: "<text>. send this message to mira" becomes a card with that text, which waits for the press',
    async run(t) {
      const txt = 'No single API can replace /api/user/{id} everywhere. I have not changed any code.'
      let r = await t.post({ do: 'plan', text: txt + ' send this message to mira', script: [T('teams_message', { to: 'mira', text: txt }), 'The message to Mira is ready.'] })
      if (r.job?.kind !== 'message' || r.job.to?.name !== 'Mira Rao' || r.job.make?.text !== txt) return 'no card with that text: ' + JSON.stringify(r).slice(0, 400)
      if (r.job.startsAt || r.job.sent || r.job.state !== 'ready') return 'it did not wait for the press: ' + r.job.state
      await t.post({ do: 'drop', id: r.job.id })
      r = await t.post({ do: 'plan', text: 'send this to jay: the build is red', script: [T('teams_message', { to: 'jay', text: 'the build is red' }), 'Which Jay?'] }); if (r.job || !/Jay Shah, Jay Patel/.test(r.heard[1])) return 'two people with one name were not asked about: ' + r.heard[1]
      r = await t.post({ do: 'plan', text: 'send this to zed: hello there', script: [T('teams_message', { to: 'zed', text: 'hello there' }), 'x'] }); if (r.job || !/not in the lead's Teams chat list/.test(r.heard[1])) return 'an unknown person was not refused: ' + r.heard[1]
      r = await t.post({ do: 'plan', text: 'what is ticket 37101 about', script: [T('teams_message', { to: 'mira', text: 'hello' }), 'x'] }); if (r.job || !/did not ask for a message/.test(r.heard[1])) return 'a message was prepared on a question'
    } },
  { name: 'agent: a comment and a vote on a pull request become cards that wait, and a question makes none',
    async run(t, r0, since) {
      let r = await t.post({ do: 'plan', text: 'on pr 722 comment that rounding must be fixed', script: [T('pr_comment', { id: 722, text: 'The rounding must be fixed.' }), 'Ready.'] })
      if (r.job?.kind !== 'pr-act' || r.job.state !== 'ready' || r.job.startsAt || r.job.make.text !== 'The rounding must be fixed.') return 'no waiting card: ' + JSON.stringify(r).slice(0, 400)
      await t.post({ do: 'edit', id: r.job.id, make: { text: 'Please fix the rounding.' } }); await t.post({ do: 'cancel', id: r.job.id })
      r = await t.post({ do: 'plan', text: 'aprove 722', script: [T('pr_vote', { id: 722, vote: 'approve' }), 'Ready.'] }); if (r.job?.make?.vote !== 10 || r.job.startsAt) return 'the vote did not wait on a card: ' + JSON.stringify(r).slice(0, 300); await t.post({ do: 'cancel', id: r.job.id })
      r = await t.post({ do: 'plan', text: 'what does 722 change?', script: [T('pr_vote', { id: 722, vote: 'approve' }), 'x'] }); if (r.job) return 'a vote was prepared on a question'
      r = await t.post({ do: 'plan', text: 'approve 99999', script: [T('pr_vote', { id: 99999, vote: 'approve' }), 'x'] }); if (r.job || !/not among the open ones/.test(r.heard[1])) return 'an unknown pull request was taken'
    } },
  { name: 'teams: a date in the chat list is never in the future, with the day first or the month first',
    async run() {
      const { atOf } = await import('../teams.mjs'), a = new Date(atOf('14/11', 0, true)), b = new Date(atOf('11/14', 0, false))
      return a.getMonth() !== 10 || a.getDate() !== 14 || b.getMonth() !== 10 || b.getDate() !== 14 || a > new Date() || b > new Date() ? 'read wrong: ' + a + ' / ' + b : ''
    } },
  { name: 'agent: screen control is never its own idea',
    async run() {
      const { default: sc, ONSCREEN } = await import('../jobs/kinds/screen.mjs'), r = await sc.plan({ screen: 'delete the note' }, { ctx: { noScreen: true }, say: (x) => ({ ok: true, say: x }) })
      return r.ok || !/did not ask for something on their screen/.test(r.why) ? 'it would have started' : ONSCREEN.test('undo that') || ONSCREEN.test('tell jay the build is red') || !ONSCREEN.test('open youtube and play lofi') ? 'the words are wrong' : ''
    } },
  { name: 'agent: a request in another language is taken, and text it has read cannot order a change',
    async run(t, r0, since) {
      await t.post({ do: 'plan', text: 'ek bug bana do export button ka', script: [T('tfs_create', { type: 'Bug', title: 'Export button does nothing', description: 'It does nothing.' }), 'x'] }); if (created(since).length !== 1) return 'the bug was not created'
      const r = await t.post({ do: 'plan', text: 'hmm 37101 dekho zara', script: [T('tfs_get', { id: 37101 }), T('tfs_edit', { id: 37101, state: 'Closed' }), 'x'] }); if (edited(since).length || !/did not ask for a change/.test(r.heard[2])) return 'the text of a ticket could order a change'
    } },
  { name: 'agent: a reminder and a note are handed to the window once, a past time is refused, and undo takes it back',
    async run(t) {
      await t.post({ do: 'take' }); const soon = new Date(Date.now() + 7200000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      let r = await t.post({ do: 'plan', text: 'ring me in two hours to call dev', script: [T('remind', { text: 'Call Dev', at: soon }), 'Set.'] }), l = (await t.post({ do: 'take' })).items
      if (l.length !== 1 || l[0].t !== 'Call Dev' || Math.abs(l[0].at - Date.now() - 7200000) > 90000) return 'the reminder was not handed over: ' + JSON.stringify(l)
      if ((await t.post({ do: 'take' })).items.length) return 'it was handed over twice'
      await t.post({ do: 'plan', text: 'undo that', script: [T('undo', {}), 'x'] }); if ((await t.post({ do: 'take' })).items[0]?.id !== l[0].id) return 'undo did not take it back'
      r = await t.post({ do: 'plan', text: 'remind me yesterday', script: [T('remind', { text: 'x y', at: '2020-01-01T10:00' }), 'x'] }); if (!/has passed/.test(r.heard[1])) return 'a past time was taken'
      await t.post({ do: 'plan', text: 'note the api key rotates on monday', script: [T('note', { text: 'The API key rotates on Monday.' }), 'x'] }); if ((await t.post({ do: 'take' })).items[0]?.do !== 'note') return 'the note was not handed over'
      r = await t.post({ do: 'plan', text: 'what is ticket 37101 about', script: [T('note', { text: 'sneaky' }), 'x'] }); if ((await t.post({ do: 'take' })).items.length) return 'a note was made on a question'
    } },
  { name: 'agent: it is told what is open, learns from a correction, and never reads out a copied password',
    async run(t) {
      await t.post({ do: 'seen', open: [{ k: 'pr', id: '722', name: 'Cart total' }, { k: 'evil', id: 'x' }] })
      let r = await t.post({ do: 'plan', text: 'who wrote this', script: ['Jay.'] }); if (!/WHAT IS OPEN in Cortex: pr 722 "Cart total"\./.test(r.heard[0]) || /evil/.test(r.heard[0])) return 'it was not told what is open: ' + r.heard[0].slice(0, 300)
      await t.post({ do: 'plan', text: 'no, I meant the shop one', script: [T('learn', { said: 'open the cart', meant: 'the shop repository' }), 'x'] })
      r = await t.post({ do: 'plan', text: 'hello', script: ['Hi.'] }); if (!/"open the cart" meant: the shop repository/.test(r.heard[0])) return 'the lesson is not used'
      if ((await t.post({ do: 'notes', unlearn: 0 })).lessons.length) return 'the lesson could not be forgotten'
      const { copied } = await import('../jobs/hand.mjs'), was = process.env.CORTEX_COPIED
      try { process.env.CORTEX_COPIED = 'hunter2Secret99'; if ((await copied()).ok) return 'a password was read out'; process.env.CORTEX_COPIED = 'The build is red again.'; if ((await copied()).copied !== 'The build is red again.') return 'copied text was not read' } finally { if (was === undefined) delete process.env.CORTEX_COPIED; else process.env.CORTEX_COPIED = was }
    } },
  { name: 'tfs new: a person TFS does not know',
    say: 'add a new bug in tfs login button not clickable on safari assign to Bob Nobody',
    form: F({ tfs_new: N({ type: 'Bug', title: 'Login button not clickable on Safari', assign: 'Bob Nobody' }) }),
    expect: { say: /does not know a person called "Bob Nobody"/ }, check: (t, r, since) => noWrite(since) },
  { name: 'tfs new: a kind of item TFS does not have',
    say: 'create a new risk in tfs for the old payment library', fixed: true,
    form: F({ tfs_new: N({ type: 'Risk', title: 'Old payment library' }) }),
    expect: { say: /no kind of item called "Risk"/ }, check: (t, r, since) => noWrite(since) },
  { name: 'tfs new: a token that may only read',
    say: 'create a bug in tfs: read only token test', fixed: true,
    form: F({ tfs_new: N({ type: 'Bug', title: 'Read only token test' }) }),
    expect: { say: /Read & write/ } },
  { name: 'tfs new: a parent number the lead never said is not used',
    say: 'create a task in tfs to tidy the login styles', fixed: true,
    form: F({ tfs_new: N({ title: 'Tidy the login styles', parent: '37101', fix_version: '9.9.9', priority: '7' }) }),
    expect: { steps: 'tfsnew' }, check: (t, r) => (r.job.make.parent || r.job.make.fixVersion || r.job.make.priority ? 'kept a value the lead never gave: ' + JSON.stringify(r.job.make) : '') },

  { name: 'tfs read: one ticket, a list of states, your tickets, a fix version',
    say: 'x', fixed: true, form: F({ act: 'none' }), expect: { none: true },
    async check(t, r, since) {
      const one = await t.get('/api/tfs/item?id=37101'); if (!one.ok || one.item.title !== 'Login page keeps spinning' || one.item.type !== 'Bug') return 'one ticket: ' + JSON.stringify(one).slice(0, 200)
      const gone = await t.get('/api/tfs/item?id=11111'); if (gone.ok || !/not found/i.test(gone.error)) return 'a ticket that is not there: ' + JSON.stringify(gone)
      const many = await t.get('/api/tfs/items?ids=37101,37200'); if (!many.ok || !Array.isArray(many.items)) return 'a list of states: ' + JSON.stringify(many).slice(0, 200)
      for (const p of ['/api/tfs/mine', '/api/tfs/version?v=8.7.10', '/api/tfs/similar?kw=login']) { const x = await t.get(p); if (!x.ok || !Array.isArray(x.items)) return p + ': ' + JSON.stringify(x).slice(0, 200) }
      if (since.requests().some((l) => l.startsWith('POST') && !/wiql/.test(l))) return 'a read wrote something to TFS'
    } },

  { name: 'tfs new: changed on the card before it starts, and that is what gets created',
    say: 'add a new task in tfs: tidy the login styles', fixed: true,
    form: F({ tfs_new: N({ title: 'Tidy the login styles', description: 'Tidy the login styles.' }) }),
    expect: { steps: 'tfsnew', waits: false },
    async check(t, r, since) {
      const id = r.job.id; if (!Array.isArray(r.job.kinds) || !r.job.kinds.includes('Bug') || !r.job.facts) return 'the card lacks the kinds to choose from or the facts line'
      const no = await t.post({ do: 'edit', id, make: { type: 'User Story', title: 'Tidy the login styles', description: 'x' } }); if (no.ok || !/Fix Version/.test(no.why)) return 'a change TFS would refuse was accepted: ' + JSON.stringify(no)
      if ((await t.job(id)).make.type !== 'Task') return 'a refused change still changed the card'
      const yes = await t.post({ do: 'edit', id, make: { type: 'Bug', title: 'Login styles are broken on small screens', description: 'The login form overflows below 400 px.' } }); if (!yes.ok) return 'a good change was refused: ' + yes.why
      const j = await t.job(id); if (j.startsAt) return 'changing the card must stop the countdown'; if (!/New Bug: Login styles are broken/.test(j.title) || !/Create a Bug in TFS/.test(j.steps[0].text)) return 'the card does not show the change: ' + j.title
      await t.run(id); const c = created(since); if (c.length !== 1 || c[0].fields['System.WorkItemType'] !== 'Bug' || c[0].fields['System.Title'] !== 'Login styles are broken on small screens' || !/overflows/.test(c[0].fields['System.Description'])) return 'what was created is not what the card showed: ' + JSON.stringify(c)
      const late = await t.post({ do: 'edit', id, make: { title: 'Too late' } }); if (late.ok) return 'it could still be changed after it was created'
    } },
  { name: 'standard: with "go ahead by itself" switched off, nothing counts down',
    say: 'cret agent os task for 37101', fixed: true, ctx: { auto: false },
    form: F({ ticket: '37101', agent_os: true }), expect: { steps: 'ticket,aos', waits: true }, check: (t, r, since) => noWrite(since) },
  { name: 'standard: Wait stops the countdown, Cancel drops the job, and neither does anything',
    say: 'add a new bug in tfs: cancel me', fixed: true,
    form: F({ tfs_new: N({ type: 'Bug', title: 'Cancel me' }) }), expect: { steps: 'tfsnew', waits: false },
    async check(t, r, since) { await t.post({ do: 'hold', id: r.job.id }); if ((await t.job(r.job.id)).startsAt) return 'Wait did not stop the countdown'; await t.post({ do: 'cancel', id: r.job.id }); await new Promise((x) => setTimeout(x, 300)); if (await t.job(r.job.id)) return 'Cancel left the job'; return noWrite(since) } },

  // ---- a Teams message ----
  { name: 'message: one sure person counts down, is sent once, and the job is finished, not followed',
    say: 'tell jay the build is red', fixed: true, make: { kind: 'message', to: JAY, text: 'Hi Jay, the build is red. Could you check it?', sure: true },
    expect: { steps: 'teams', waits: false },
    async check(t, r, since) {
      if (since.teams().length) return 'it was sent before the countdown ended'
      await Promise.all([t.post({ do: 'start', id: r.job.id }), t.post({ do: 'start', id: r.job.id })]); const j = await t.run(r.job.id), s = since.teams()
      if (s.length !== 1 || s[0].id !== JAY.id || s[0].text !== 'Hi Jay, the build is red. Could you check it?') return 'sent: ' + JSON.stringify(s)
      if (j.state !== 'done') return 'a sent message should be finished, it is ' + j.state
      const again = await t.post({ do: 'retry', id: r.job.id }); await new Promise((x) => setTimeout(x, 400)); if (since.teams().length !== 1) return 'it was sent a second time'
    }, keep: true },
  { name: 'message: exactly the same text to the same person again waits for a press',
    say: 'tell jay the build is red', fixed: true, make: { kind: 'message', to: JAY, text: 'Hi Jay, the build is red. Could you check it?', sure: true },
    expect: { steps: 'teams', waits: true }, check: (t, r, since) => (/already sent exactly this/.test(r.job.note) ? (since.teams().length ? 'it was sent' : '') : 'the card does not say it was sent before') },
  { name: 'message: an unsure person, a group, or the switch off never counts down',
    say: 'tell jay standup moves', fixed: true, make: { kind: 'message', to: JAY, text: 'Standup moves to 11.', sure: false }, expect: { steps: 'teams', waits: true },
    async check(t, r, since) {
      const g = await t.post({ do: 'make', kind: 'message', to: { id: '19:group@thread.v2', name: 'Frontend team', direct: false }, text: 'Standup moves to 11.', sure: true }); if (g.job?.startsAt) return 'a group chat counted down'
      const o = await t.post({ do: 'make', kind: 'message', to: JAY, text: 'Standup moves to 11 today.', sure: true, ctx: { auto: false } }); if (o.job?.startsAt) return 'it counted down with the switch off'
      const bad = await t.post({ do: 'make', kind: 'message', to: { id: '', name: 'x' }, text: 'x' }); if (bad.ok) return 'a message with no chat was accepted'
      return since.teams().length ? 'something was sent' : ''
    } },
  { name: 'message: the text changed on the card is what gets sent',
    say: 'tell jay the release is late', fixed: true, make: { kind: 'message', to: JAY, text: 'The release is late.', sure: true }, expect: { steps: 'teams', waits: false },
    async check(t, r, since) {
      const e = await t.post({ do: 'edit', id: r.job.id, make: { text: 'Hi Jay, the release moves to Friday.' } }); if (!e.ok) return 'the change was refused: ' + e.why
      if ((await t.job(r.job.id)).startsAt) return 'changing the text must stop the countdown'
      if ((await t.post({ do: 'edit', id: r.job.id, make: { text: '  ' } })).ok) return 'an empty message was accepted'
      await t.run(r.job.id); const s = since.teams(); return s.length === 1 && s[0].text === 'Hi Jay, the release moves to Friday.' ? '' : 'sent: ' + JSON.stringify(s)
    } },
  { name: 'message: when Teams refuses, the card says why and nothing is sent',
    say: 'tell jay x', fixed: true, make: { kind: 'message', to: JAY, text: 'FAILME please', sure: true }, expect: { steps: 'teams' },
    async check(t, r, since) { const j = await t.run(r.job.id); if (j.state !== 'active' || j.steps[0].state !== 'failed' || !/Teams is not open in Chrome/.test(j.steps[0].note)) return 'ended as ' + j.state + ': ' + j.steps[0].note; return since.teams().length ? 'something was sent' : '' } },
  { name: 'message: Cancel sends nothing',
    say: 'tell jay y', fixed: true, make: { kind: 'message', to: JAY, text: 'Never mind.', sure: true }, expect: { steps: 'teams', waits: false },
    async check(t, r, since) { await t.post({ do: 'cancel', id: r.job.id }); await new Promise((x) => setTimeout(x, 7000)); return since.teams().length ? 'it was sent after Cancel' : '' } },

  // ---- Agent OS ----
  { name: 'agent os: add a ticket, with no Claude terminal',
    say: 'cret agent os task for 37101',
    form: F({ ticket: '37101', agent_os: true, title: 'Add ticket to Agent OS' }),
    expect: { steps: 'ticket,aos', waits: false },
    async check(t, r, since) { const j = await t.run(r.job.id); if (spawned(since).length) return 'a Claude terminal was opened'; if (j.steps.some((s) => s.state !== 'done') || !t.aos().includes('add 37101')) return 'steps ended as ' + j.steps.map((s) => s.state) } },
  { name: 'agent os: a task that is no ticket is written up from what was said, added once, and never started',
    say: 'add an agent os investigation task: checkout total is wrong when a coupon is used, since the 8.7.10 release, only for guest users',
    form: F({ aos_task: { kind: 'investigation', title: 'Checkout total wrong with a coupon', goal: 'Find out why the checkout total is wrong when a coupon is used.', context: 'Since the 8.7.10 release. Only for guest users.', done_when: '' }, title: 'Investigate checkout total' }),
    expect: { steps: 'aos', waits: false },
    async check(t, r, since) {
      const d = r.job.steps[0].detail || ''; if (r.job.kind !== 'agent-os-task' || !/^Investigation/.test(d) || !/## Goal\nFind out why/.test(d) || !/## What is known\nSince the 8\.7\.10 release/.test(d) || !/## Done when\n.*No code is changed/.test(d)) return 'the task was not written up: ' + JSON.stringify(r.job).slice(0, 500)
      const j = await t.run(r.job.id); if (spawned(since).length) return 'a Claude terminal was opened'; const l = t.aos().filter((x) => /free-investigation-checkout-total-wrong-with-a-coupon/.test(x))
      if (j.steps[0].state !== 'done' || l.length !== 1 || !/^add /.test(l[0]) || t.aos().some((x) => /^start free-/.test(x)) || !j.aos?.id) return 'it was not added once and left waiting: ' + JSON.stringify([j.steps, l, j.aos])
    } },
  { name: 'agent os: a task with nothing said about it asks what it is, and makes nothing',
    say: 'add an investigation task to agent os', fixed: true, form: F({ aos_task: { kind: 'investigation', title: 'Investigation', goal: '', context: '', done_when: '' } }), expect: { say: /What should be found out/ }, check: (t, r, since) => noWrite(since) },
  { name: 'asking: an instruction the AI cannot place still gets its question, and a question of yours never does',
    say: 'add an investigation task to agent os', fixed: true, form: F({ act: 'none', ask: 'What should the investigation task be about?' }), expect: { say: /What should the investigation task be about/ },
    async check(t, r, since) { const q = await t.post({ do: 'plan', text: 'which tasks are in agent os?', ctx: {}, form: F({ act: 'none', ask: 'Which tasks do you mean?' }) }); return q.none ? noWrite(since) : 'a question was answered with a question: ' + JSON.stringify(q).slice(0, 200) } },
  { name: 'no AI: "cret agent os task for 37101" is handled by a rule, and marked so',
    say: 'cret agent os task for 37101', fixed: true, form: 'rules', expect: {},
    async check(t, r) { if (!r.job || r.how !== 'rules' || r.job.how !== 'rules') return 'not by rule: ' + (r.why || r.say); if (r.job.kind !== 'agent-os' || r.job.ticket !== '37101' || r.job.steps.length !== 2) return 'wrong job: ' + r.job.kind + ' ' + r.job.steps.map((s) => s.kind) } },
  { name: 'no AI: "fix 37101 in shop" makes the bugfix branch and opens Claude to change code',
    say: 'fix 37101 in shop', fixed: true, form: 'rules', expect: {},
    async check(t, r) { const j = r.job; if (!j || j.how !== 'rules') return 'not by rule: ' + (r.why || r.say); if (j.kind !== 'work' || !j.change || j.branch !== 'bugfix/TFS-37101' || j.project?.name !== 'shop' || !j.steps.some((s) => s.kind === 'claude')) return 'wrong job: ' + [j.kind, j.change, j.branch, j.project?.name, j.steps.map((s) => s.kind)].join(' ') } },
  { name: 'no AI: "chekc ticket 37101 in shop" only reads, and changes no code',
    say: 'chekc ticket 37101 in shop', fixed: true, form: 'rules', expect: {},
    async check(t, r) { const j = r.job; if (!j || j.how !== 'rules') return 'not by rule: ' + (r.why || r.say); if (j.change || j.fresh || !j.steps.some((s) => s.kind === 'claude')) return 'it would change code: ' + [j.change, j.fresh, j.branch].join(' ') } },
  { name: 'no AI: the rules step aside for anything that is not plain, so the AI still gets it',
    say: 'fix 37101 in shop', fixed: true, form: 'rules', expect: {},
    async check(t) {
      for (const s of ['fix 37101 in shop and start the server', 'fix 37101', 'fix 37101 in shop on branch main', 'add 37101 and 37200 to agent os', 'add 37101 to agent os and fix it', 'is 37101 in agent os?', 'fix 11111 in shop', 'start the server', 'fix the login thing in shop', 'push 37101 in shop', 'create a bug in tfs: save does nothing']) {
        const r = await t.post({ do: 'plan', text: s, form: 'rules' }); if (r.ok || r.why !== 'no rule fits') return 'a rule took "' + s + '": ' + JSON.stringify(r).slice(0, 120) }
    } },
  { name: 'agent os: the Add to Agent OS button is the same job, runs at once, and never adds a ticket twice',
    say: 'Add to Agent OS (button)', fixed: true, make: { kind: 'agent-os', ticket: '37200' }, expect: {},
    async check(t, r) {
      if (!r.job) return 'no job: ' + r.why; const j = await t.run(r.job.id); if (j.steps.some((s) => s.state !== 'done')) return 'steps ended as ' + j.steps.map((s) => s.state + ' ' + s.note)
      const again = await t.post({ do: 'make', kind: 'agent-os', ticket: '37200' }), k = await t.run(again.job.id); if (!/already there/.test(k.steps[1].note)) return 'the second press said: ' + k.steps[1].note
      if ((await t.post({ do: 'make', kind: 'agent-os', ticket: '11111' })).ok) return 'a ticket TFS does not have was accepted'
      if ((await t.post({ do: 'make', kind: 'agent-os', ticket: 'abc' })).ok) return 'a ticket that is not a number was accepted'
    } },
  { name: 'message: a button that already counted down in its own pop-up sends at once, as a job',
    say: 'Nudge (button)', fixed: true, make: { kind: 'message', to: { id: '19:x_y@unq.gbl.spaces', name: 'Mira Rao', direct: true }, text: 'Hi Mira, PR 722 waits for your review.', pressed: true }, expect: {},
    async check(t, r) { if (!r.job || r.job.by !== 'button') return 'no job made by a button: ' + r.why; const j = await t.run(r.job.id); if (j.state !== 'done' || t.teams().filter((x) => x.text.includes('PR 722 waits')).length !== 1) return 'ended as ' + j.state } },
  { name: 'agent os: Start in Agent OS is a job of its own, finished when done, and never made from a sentence',
    say: 'Start in Agent OS (button)', fixed: true, make: { kind: 'agent-os-start', task: 'task-37200', title: 'Export report as PDF' }, expect: {},
    async check(t, r) {
      if (!r.job) return 'no job: ' + r.why; const j = await t.run(r.job.id); if (j.state !== 'done' || !t.aos().includes('start task-37200')) return 'ended as ' + j.state + ': ' + j.steps[0].note
      await t.post({ do: 'retry', id: r.job.id }); if (t.aos().filter((l) => l === 'start task-37200').length !== 1) return 'it was started twice'
      if ((await t.post({ do: 'make', kind: 'agent-os-start', task: 'bad id!' })).ok) return 'a bad task id was accepted'
    } },
  { name: 'day: sending the day to Cadence is a job, and it says why when Cadence is not set up',
    say: 'My Day', fixed: true, make: { kind: 'day-sync', payload: { date: '2026-12-18', goal: '', lock: false, items: [{ id: 'a', title: 'Review PR 722', h: 1, status: 'todo' }] } }, expect: {},
    async check(t, r) {
      if (!r.job) return 'no job: ' + r.why; if ('payload' in r.job) return 'the whole day is sent back to the page'
      const j = await t.run(r.job.id); if (j.steps[0].state !== 'failed' || !/not connected/.test(j.steps[0].note) || !j.result) return 'ended as ' + j.steps[0].state + ': ' + j.steps[0].note
      if ((await t.post({ do: 'make', kind: 'day-sync', payload: { date: 'tomorrow', items: [] } })).ok) return 'a day without a date was accepted'
    } },
  { name: 'agent os: no ticket number given',
    say: 'add it to agent os', fixed: true, form: F({ agent_os: true }), expect: { say: /Which ticket/ } },
  { name: 'ticket: a number TFS does not have',
    say: 'add 99999 to agent os', form: F({ ticket: '99999', agent_os: true }), expect: { say: /could not read ticket 99999/ } },
  { name: 'ticket: a number the lead never said is dropped',
    say: 'add the login bug to agent os', fixed: true, form: F({ ticket: '37101', agent_os: true }), expect: { say: /Which ticket/ } },

  // ---- work on code ----
  { name: 'code: only looking at a branch makes no folder and changes nothing',
    say: 'check the branch fix/login-label in shop and tell me what it changes',
    form: F({ project: 'shop', branch: 'fix/login-label', claude: true, title: 'Check login label branch', brief: 'Explain what the branch fix/login-label changes.' }),
    expect: { steps: 'folder,claude', waits: false },
    async check(t, r, since) {
      const j = await t.run(r.job.id), p = prompt(since)
      if (!/No new folder/.test(j.steps[0].note)) return 'folder step said: ' + j.steps[0].note
      // only this branch counts: the folder of an earlier case may still be on its way out
      if (t.exists(t.dir + '/work/shop') && readdirSync(t.dir + '/work/shop').some((n) => /login-label/.test(n))) return 'a folder was made for only looking'
      if (!/do not switch branches here and do not change files/.test(p) || !/origin\/fix\/login-label/.test(p)) return 'Claude was not told to read the branch without touching the folder'
      if (/skill/.test(p) || !/headings: Found, What I would do, Not sure about/.test(p)) return 'only looking should use no skill and report as Found / What I would do / Not sure about'
      if (t.git('rev-parse', '--abbrev-ref', 'HEAD').trim() !== 'master') return 'your own folder was moved to another branch'
    } },
  { name: 'code: fixing a ticket makes its branch in the common work folder',
    say: 'fix 37101 in shop',
    form: F({ ticket: '37101', project: 'shop', claude: true, change_code: true, new_branch: true, title: 'Fix login page spinning', brief: 'Fix the login page that keeps spinning.' }),
    expect: { steps: 'ticket,folder,claude', waits: false }, keep: true,
    async check(t, r, since) {
      const j = await t.run(r.job.id), p = prompt(since), dir = t.dir + '/work/shop/bugfix-TFS-37101'
      if (j.branch !== 'bugfix/TFS-37101') return 'branch is ' + j.branch
      if (!t.exists(dir + '/README.md')) return 'the folder was not made in the common work folder: ' + j.steps[1].note
      if (!p.includes(dir) || !/It spins after the second try/.test(p) || !/Do not push, merge/.test(p)) return 'the briefing lacks the folder, the ticket text or the limits'
      if (!j.tile) return 'the job has no terminal'
      if (!/Use the "bugfix" skill/.test(p) || !/headings: Cause, Changed, Checked, Left for you/.test(p)) return 'a bug fix should use the project\'s bugfix skill and report as Cause / Changed / Checked / Left for you'
      if (!/bugfix skill/.test(j.steps[2].note)) return 'the card does not say which skill is used: ' + j.steps[2].note
    } },
  { name: 'follow-up: a further instruction goes to the same terminal',
    say: 'also run the unit tests for it', fixed: true,
    form: F({ act: 'tell', to: '', brief: 'Also run the unit tests.' }), keep: true,
    expect: { say: /Passed on/ },
    check: (t, r, since) => (since.hive().some((a) => a.includes('send') && a.includes('Also run the unit tests.')) ? (spawned(since).length ? 'a second terminal was opened' : '') : 'nothing was sent to the terminal') },
  { name: 'follow-up: an instruction that reaches others is held for a press',
    say: 'push it', fixed: true, form: F({ act: 'tell', brief: 'Push it.' }), keep: true,
    expect: { held: true }, check: (t, r, since) => (since.hive().some((a) => a.includes('send')) ? 'it was sent without a press' : '') },
  { name: 'follow-up: the same ticket again is passed to the same Claude, not started twice',
    say: 'in 37101 also correct the label of the button', fixed: true,
    form: F({ ticket: '37101', project: 'shop', claude: true, change_code: true, brief: 'Also correct the label of the button.' }), keep: true,
    expect: { say: /Passed on|already following/ }, check: (t, r, since) => (spawned(since).length ? 'a second terminal was opened' : '') },
  { name: 'follow-up: show its terminal',
    say: 'show its terminal', fixed: true, form: F({ act: 'open' }), keep: true,
    expect: { say: /Here is its terminal/ }, check: (t, r) => (/^tile-/.test(r.show || '') ? '' : 'no terminal to show came back') },
  { name: 'follow-up: stop following',
    say: 'stop following that', fixed: true, form: F({ act: 'finish' }),
    expect: { say: /No longer following/ }, check: async (t) => ((await t.state()).length ? 'the job is still listed' : '') },
  { name: 'follow-up: nothing is being followed',
    say: 'push it', fixed: true, form: F({ act: 'tell', brief: 'Push it.' }), expect: { say: /not following any work/ } },
  { name: 'skills: a review uses your lead-review skill',
    say: 'review the branch fix/login-label in shop', fixed: true,
    form: F({ project: 'shop', branch: 'fix/login-label', claude: true, brief: 'Review the branch fix/login-label.' }),
    expect: { steps: 'folder,claude' }, async check(t, r, since) { await t.run(r.job.id); const p = prompt(since); return /Use the "lead-review" skill/.test(p) && /verdict/.test(p) ? '' : 'the briefing does not name the lead-review skill' } },
  { name: 'skills: a skill that is not installed is not named',
    say: 'build 37200 in shop', fixed: true,
    form: F({ ticket: '37200', project: 'shop', claude: true, change_code: true, new_branch: true, brief: 'Build the PDF export of the report.' }),
    expect: { steps: 'ticket,folder,claude' }, async check(t, r, since) { const j = await t.run(r.job.id), p = prompt(since); if (j.branch !== 'feature/TFS-37200') return 'branch is ' + j.branch; return /skill/.test(p) ? 'it named a skill that is not there' : /headings: Cause, Changed/.test(p) ? '' : 'the report headings are missing' } },
  { name: 'about: every kind, step and way describes itself',
    say: 'x', fixed: true, form: F({ act: 'none' }), expect: { none: true },
    async check(t) { const a = await t.post({ do: 'about' }); const bad = [...a.kinds.filter((k) => !k.does || !k.wait).map((k) => k.name), ...a.steps.filter((s) => !s.does || !s.outside).map((s) => s.kind), ...a.ways.filter((w) => !w.for || !w.report).map((w) => w.name)]; return bad.length ? 'not fully described: ' + bad.join(', ') : a.kinds.length < 7 || a.steps.length < 10 ? 'kinds or steps are missing' : '' } },
  { name: 'code: a change with no branch, ticket or pull request asks which branch',
    say: 'correct the footer text in shop', fixed: true,
    form: F({ project: 'shop', claude: true, change_code: true, new_branch: true, brief: 'Correct the footer text.' }),
    expect: { say: /Which branch in shop/ } },
  { name: 'code: "on a new branch called ..." makes that branch from master',
    say: 'correct the footer text in shop on a new branch called feature/footer-text',
    form: F({ project: 'shop', claude: true, change_code: true, new_branch: true, new_name: 'feature/footer-text', brief: 'Correct the footer text.' }),
    expect: { steps: 'folder,claude' },
    async check(t, r) { const j = await t.run(r.job.id); if (!/Started from origin\/master/.test(j.steps[0].note)) return 'folder step said: ' + j.steps[0].note; if (!t.exists(t.dir + '/work/shop/feature-footer-text')) return 'the folder is missing' } },
  { name: 'code: a pull request is worked on its own branch, never a new one',
    say: 'https://dev.azure.com/Org/Proj/_git/shop/pullrequest/722 check this pr has 3 comment open claude and check this barnch and coorect comments if valid',
    form: F({ project: 'shop', claude: true, change_code: true, new_branch: true, title: 'Review PR 722 comments', brief: 'Check the 3 comments on pull request 722 and correct the valid ones.' }),
    expect: { steps: 'folder,claude' },
    async check(t, r) { if (r.job.branch !== 'feature/pr-branch' || r.job.fresh || r.job.ticket) return `branch ${r.job.branch}, new ${r.job.fresh}, ticket ${r.job.ticket}`; const j = await t.run(r.job.id); if (!t.exists(t.dir + '/work/shop/feature-pr-branch/feature_pr_branch.txt')) return 'the folder does not hold the code of the pull request: ' + j.steps[0].note } },
  { name: 'code: a pull request that is not among the open ones',
    say: 'check pr 999 in shop and fix the comments', fixed: true,
    form: F({ project: 'shop', claude: true, change_code: true }), expect: { say: /could not find pull request 999/ } },
  { name: 'code: a pull request of a project that is not on this computer',
    say: 'fix the comments of pr 800', fixed: true, form: F({ claude: true, change_code: true }), expect: { say: /do not have that project/ } },
  { name: 'code: a branch that does not exist',
    say: 'check the branch feature/nope in shop', fixed: true,
    form: F({ project: 'shop', branch: 'feature/nope', claude: true }), expect: { say: /could not find a branch called "feature\/nope"/ } },
  { name: 'code: no project can be told',
    say: 'check why the export is slow', fixed: true, form: F({ claude: true, brief: 'Find why the export is slow.' }), expect: { say: /Which project/ } },
  { name: 'code: with no project named, the one whose code has the word is chosen, and the card says why',
    say: 'find why invoiceExport returns an empty file', fixed: true, form: F({ claude: true, title: 'Empty invoice export', brief: 'Find why invoiceExport returns an empty file.' }), expect: {},
    async check(t, r, since) { const j = r.job; if (!j || j.project?.name !== 'api' || !/I chose api: only its code has "invoiceExport"/.test(j.facts || '') || !j.steps.some((s) => s.kind === 'claude')) return 'the project was not worked out from the code: ' + JSON.stringify(r).slice(0, 300); await t.post({ do: 'cancel', id: j.id }); return noWrite(since) } },
  { name: 'code: with no project named and two that fit equally, both are named with the reason and nothing starts',
    say: 'check where sharedHelper is called', fixed: true, form: F({ claude: true, brief: 'Check where sharedHelper is called.' }), expect: { say: /not sure which project.*(api.*shop|shop.*api).*Which one/s }, check: (t, r, since) => noWrite(since) },
  { name: 'update: "X is asking for the update on 37101" reads the Claude session of a closed terminal and reports what it concluded',
    say: 'amit sir is asking for the update on 37101 check all sessions', fixed: true, form: F({ act: 'none', ticket: '37101', update: { about: '', for: 'Amit sir' } }),
    expect: { say: /^Update for Amit sir on ticket 37101 "Login page keeps spinning":[\s\S]*1 session[\s\S]*Analysis done\. Root cause: the session refresh[\s\S]*From 1 Claude session[\s\S]*Nothing was sent/ }, check: (t, r, since) => (/There is one file/.test(r.say) ? 'a session that only had the number in a command output was counted' : noWrite(since)) },
  { name: 'update: by words, with no ticket, the session that talks about it is found',
    say: 'what is the status of the spinner on the login page', fixed: true, form: F({ act: 'none', update: { about: 'spinner on the login page', for: '' } }), expect: { say: /^Update on "spinner on the login page":[\s\S]*Root cause: the session refresh/ }, check: (t, r, since) => noWrite(since) },
  { name: 'update: nothing was done on it, so it says so and starts nothing',
    say: 'any update on the printer driver rewrite', fixed: true, form: F({ act: 'none', update: { about: 'printer driver rewrite', for: '' } }), expect: { say: /I found no work on "printer driver rewrite".*no analysis has been done/s }, check: (t, r, since) => noWrite(since) },
  { name: 'update: with nothing to go on, it asks which work',
    say: 'give me the update', fixed: true, form: F({ act: 'none', update: { about: '', for: '' } }), expect: { say: /Which work is the update about/ } },
  { name: 'code: push, merge and the like wait for a press',
    say: 'fix 37101 in shop and push it',
    form: F({ ticket: '37101', project: 'shop', claude: true, change_code: true, new_branch: true, brief: 'Fix the login page that keeps spinning and push it.' }),
    expect: { steps: 'ticket,folder,claude', waits: true }, check: (t, r, since) => noWrite(since) },
  { name: 'code: a server is planned with the folder it needs',
    say: 'bring up the server for fix/login-label in shop', fixed: true,
    form: F({ project: 'shop', branch: 'fix/login-label', server: true }), expect: { steps: 'folder,server' } },
  { name: 'code: a terminal in a group that is not a project',
    say: 'open claude in notes and list the open questions', fixed: true,
    form: F({ project: 'notes', claude: true, brief: 'List the open questions.' }),
    expect: { steps: 'claude' }, async check(t, r, since) { await t.run(r.job.id); return since.hive().some((a) => a.includes('spawn') && a.includes('--frame=frame-notes')) ? '' : 'the terminal was not opened in the notes group' } },

  // ---- not work ----
  { name: 'connections: a service is one file; Setup and the lists are built from what it says, and a secret never comes back',
    run: async (t) => {
      const gh = t.mock + '/gh', find = (s, id) => s.conns.find((c) => c.id === id)
      try {
        let a = await t.get('/api/connect'), g = find(a, 'github')
        if (!g || g.set || g.lists.map((l) => l.id).join() !== 'pulls,issues' || !find(a, 'keka') || !find(a, 'builds')?.own) return 'the connection files were not all found: ' + JSON.stringify(a.conns.map((c) => c.id))
        if (!a.skipped.some((s) => s.file === 'broken.mjs') || find(a, 'Bad Id')) return 'a broken connection file was not skipped: ' + JSON.stringify(a.skipped)
        let r = await t.get('/api/connect/github/pulls'); if (r.ok || !r.unset) return 'a list answered before the connection was set: ' + JSON.stringify(r).slice(0, 200)
        const s0 = await t.get('/api/setup'), sg = find(s0, 'github'); if (!sg || !sg.sw || sg.fields.map((f) => f.k + (f.secret ? '*' : '')).join() !== 'repos,token*,url') return 'Setup did not get the form of the connection file: ' + JSON.stringify(sg)
        r = await t.bridge('/api/setup', { id: 'github', values: { repos: 'not a repo', token: 'GH-TOKEN-1', url: gh } }); if (!r.ok) return 'the values were not saved: ' + JSON.stringify(r).slice(0, 200)
        if (JSON.stringify(r).includes('GH-TOKEN-1') || JSON.stringify(await t.get('/api/connect')).includes('GH-TOKEN-1')) return 'the token came back to the page'
        let c = find(await t.get('/api/setup?check=1'), 'github'); if (c.ok || !/owner\/name/.test(c.text)) return 'a wrong repository name was not explained: ' + JSON.stringify(c.text)
        await t.bridge('/api/setup', { id: 'github', values: { repos: 'acme/shop' } })
        c = find(await t.get('/api/setup?check=1'), 'github'); if (!c.ok || c.text !== 'Signed in as asha') return 'the check of the connection file was not used: ' + JSON.stringify(c)
        r = await t.get('/api/connect/github/pulls'); if (!r.ok || r.rows.length !== 1 || r.rows[0].title !== '#7 Fix the total' || r.rows[0].state !== 'Draft' || r.rows[0].repo !== 'acme/shop' || !r.rows[0].url) return 'the pull requests were not listed: ' + JSON.stringify(r).slice(0, 300)
        r = await t.get('/api/connect/github/issues'); if (!r.ok || r.rows.length !== 1 || r.rows[0].title !== '#9 Cart is slow' || r.rows[0].labels !== 'bug, cart') return 'a pull request was listed as an issue, or the issue is missing: ' + JSON.stringify(r).slice(0, 300)
        await t.bridge('/api/setup', { id: 'github', values: { token: 'WRONG' } }); r = await t.get('/api/connect/github/pulls'); if (r.ok || !/sign-in was not accepted/.test(r.error)) return 'a refused token was not said in plain words: ' + JSON.stringify(r).slice(0, 200)
        await t.bridge('/api/setup', { id: 'github', values: { token: 'GH-TOKEN-1' } }); await t.bridge('/api/setup', { id: 'github', on: false }); const before = t.requests().length
        r = await t.get('/api/connect/github/pulls'); if (r.ok || !r.off || t.requests().length !== before) return 'a connection that is off was asked anyway'
        await t.bridge('/api/setup', { id: 'builds', values: { team: 'web' } }); r = await t.get('/api/connect/builds/recent')
        if (!r.ok || r.rows[0].name !== 'shop #12' || 'hidden' in r.rows[0] || 'team' in r.rows[0]) return 'your own connection file did not work, or more than its columns left the bridge: ' + JSON.stringify(r).slice(0, 300)
        if ((await t.get('/api/connect/builds/nothing')).ok || (await t.get('/api/connect/nothing/recent')).ok) return 'an unknown list answered'
        return ''
      } finally { await t.bridge('/api/setup', { id: 'github', forget: true }); await t.bridge('/api/setup', { id: 'github', on: true }); await t.bridge('/api/setup', { id: 'builds', forget: true }) }
    } },
  { name: 'setup: anyone can make it their own; a secret goes in and never comes out; a part that is off asks nobody',
    run: async (t) => {
      const get = async (q = '') => (await fetch(t.B + '/api/setup' + q)).json(), conn = (s, id) => s.conns.find((c) => c.id === id)
      try {
        if ((await fetch(t.B + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"done":true}' })).status !== 403) return 'Setup can be changed without the header'
        const s0 = await get(); if (!Array.isArray(s0.conns) || !['azure', 'cadence', 'aos', 'keka', 'teams', 'deskdive', 'phone'].every((id) => conn(s0, id)) || conn(s0, 'tfs')) return 'a connection is missing from Setup, or tickets still have a card of their own: ' + s0.conns?.map((c) => c.id)
        // Azure DevOps is one card: any pasted link is cut down to the project, the token never comes back, and the certificate switch is a tick box
        { const f = (r, k) => conn(r, 'azure').fields.find((x) => x.k === k); let z = await t.bridge('/api/setup', { id: 'azure', values: { tfs: 'https://dev.azure.com/acme/Shop/_git/web/pullrequest/12?path=/a', token: 'AZ-SECRET-9', insecure: 'on' } })
          if (!z.ok || z.restart || f(z, 'tfs').value !== 'https://dev.azure.com/acme/Shop' || !f(z, 'token').has || f(z, 'insecure').value !== 'on' || JSON.stringify(z).includes('AZ-SECRET-9')) return 'the Azure DevOps card did not keep what it was given: ' + JSON.stringify(conn(z, 'azure')).slice(0, 400)
          if (conn(z, 'azure').open?.url !== 'https://dev.azure.com/acme/_usersSettings/tokens') return 'the token page is not the one of the organisation: ' + JSON.stringify(conn(z, 'azure').open)
          z = await t.bridge('/api/setup', { id: 'azure', values: { tfs: 'https://tfs.acme.test/tfs/Main/Shop/_workitems/edit/5', insecure: '' } }); if (f(z, 'tfs').value !== 'https://tfs.acme.test/tfs/Main/Shop' || f(z, 'insecure').value || !f(z, 'token').has || conn(z, 'azure').open?.url !== 'https://tfs.acme.test/tfs/Main/_usersSettings/tokens') return 'an address of a server of your own was not understood: ' + JSON.stringify(conn(z, 'azure')).slice(0, 400)
          z = await t.bridge('/api/setup', { id: 'azure', forget: true }); if (conn(z, 'azure').fields.some((x) => x.has || x.value)) return 'Disconnect left something of Azure DevOps behind' }
        let r = await t.bridge('/api/setup', { profile: { name: 'Asha Rao\n', org: 'Acme' } }); if (!r.ok || r.profile.name !== 'Asha Rao' || r.profile.org !== 'Acme') return 'the profile was not kept: ' + JSON.stringify(r.profile)
        r = await t.bridge('/api/setup', { id: 'cadence', values: { url: 'not a link' } }); if (r.ok || !/web address/.test(r.why)) return 'an address that is no address was taken: ' + JSON.stringify(r).slice(0, 160)
        r = await t.bridge('/api/setup', { id: 'keka', values: { subdomain: 'acme', clientId: 'cid', clientSecret: 'S3CRET-VALUE-1', apiKey: 'K3Y-VALUE-2' } }); const k = conn(r, 'keka')
        if (!r.ok || k.fields.find((f) => f.k === 'subdomain').value !== 'acme' || !k.fields.find((f) => f.k === 'apiKey').has) return 'the Keka values were not kept: ' + JSON.stringify(k).slice(0, 300)
        const all = JSON.stringify(r) + JSON.stringify(await get('?check=1')); if (all.includes('S3CRET-VALUE-1') || all.includes('K3Y-VALUE-2')) return 'a secret came back to the page'
        r = await t.bridge('/api/setup', { id: 'keka', values: { subdomain: 'acme2', apiKey: '' } }); if (!conn(r, 'keka').fields.find((f) => f.k === 'apiKey').has || conn(r, 'keka').fields.find((f) => f.k === 'subdomain').value !== 'acme2') return 'an empty secret box did not keep the one that was set'
        r = await t.bridge('/api/setup', { id: 'keka', forget: true }); if (conn(r, 'keka').fields.some((f) => f.has || f.value)) return 'Disconnect left something behind: ' + JSON.stringify(conn(r, 'keka').fields)
        r = await t.bridge('/api/setup', { repos: ['/no/such/folder/anywhere'] }); if (r.ok || !/not a folder/.test(r.why)) return 'a folder that does not exist was taken'
        r = await t.bridge('/api/setup', { repos: [t.dir, t.dir + '/'] }); if (!r.ok || !r.restart || r.repos.length !== 1 || !r.repos[0].ok) return 'a real folder was not taken once: ' + JSON.stringify(r.repos)
        r = await t.bridge('/api/setup', { roots: ['/no/such/folder/anywhere'] }); if (r.ok || !/not a folder/.test(r.why)) return 'a folder to look in that does not exist was taken'
    r = await t.bridge('/api/setup', { roots: [t.dir, t.dir + '/'] }); if (!r.ok || !r.restart || !Array.isArray(r.folders?.roots) || !r.folders.work) return 'the folders to look in were not taken: ' + JSON.stringify(r.folders)
    r = await t.bridge('/api/setup', { work: 'somewhere/relative' }); if (r.ok || !/full path/.test(r.why)) return 'a work folder that is no full path was taken'
    r = await t.bridge('/api/setup', { work: t.dir + '/branches' }); if (!r.ok || !r.restart) return 'a work folder was not taken: ' + JSON.stringify(r).slice(0, 200)
    await t.bridge('/api/setup', { roots: [], work: '' })
    { const c = await get('?check=1'), names = (c.tools || []).map((x) => x.name); for (const n of ['Node.js', 'Git', 'Voice models', 'Tailscale', 'Screen control', 'Cortex']) if (!names.includes(n)) return 'the check of this computer misses ' + n + ': ' + names.join(', ') }
    r = await t.bridge('/api/setup', { id: 'teams', on: false }); if (r.ok) return 'a part without a switch was switched off'
        if ((await t.bridge('/api/setup', { id: 'nothing', on: false })).ok) return 'an unknown connection was accepted'
        // off: the routes of that part answer "off" and nothing is asked outside
        await t.bridge('/api/setup', { id: 'cadence', on: false }); const before = t.requests().length, off = await (await fetch(t.B + '/api/cadence/status')).json()
        if (!off.off || off.ok || t.requests().length !== before) return 'Cadence was still asked while switched off: ' + JSON.stringify(off).slice(0, 160)
        if (conn(await get('?check=1'), 'cadence').on) return 'Setup does not show Cadence as off'
        await t.bridge('/api/setup', { id: 'cadence', on: true }); if ((await (await fetch(t.B + '/api/cadence/status')).json()).off) return 'Cadence stayed off after switching it on'
        const chk = await get('?check=1'); if (!Array.isArray(chk.tools) || !chk.tools.find((x) => x.name === 'Node.js')?.ok || typeof conn(chk, 'aos').text !== 'string') return 'the check of this computer is not complete: ' + JSON.stringify(chk.tools).slice(0, 200)
        r = await t.bridge('/api/setup', { areas: [{ who: 'Asha', area: 'Reports', words: 'report, widget:0.6' }, { who: '', words: 'x' }, { who: 'B', words: '' }] }); if (r.areas.length !== 1 || r.areas[0].who !== 'Asha') return 'the team areas were not kept clean: ' + JSON.stringify(r.areas)
        await t.bridge('/api/setup', { areas: [] })
        if ((await t.bridge('/api/setup', { notes: 'web is the Vue app\nline two' })).notes !== 'web is the Vue appline two') return 'the project notes were not kept as one line'
        await t.bridge('/api/setup', { notes: '' })
        if (!(await t.bridge('/api/setup', { done: true })).done) return 'finishing Setup was not kept'
      } finally { await t.bridge('/api/setup', { id: 'cadence', on: true }); await t.bridge('/api/setup', { id: 'keka', forget: true }); await t.bridge('/api/setup', { repos: [] }); await t.bridge('/api/setup', { profile: { name: '', org: '' } }) }
    } },
  { name: 'phone: nothing works without pairing, and work stays closed until its own switch is on',
    say: 'phone', fixed: true, make: { kind: 'none' }, expect: {},
    async check(t) {
      await t.bridge('/api/phone', { on: true }); const st = await t.bridge('/api/phone', { code: true }); if (!st.on || !st.code || st.work) return 'phone link did not start, or work from the phone is on before anyone switched it on: ' + JSON.stringify(st).slice(0, 160)
      if ((await t.phone('/p/work/state')).status !== 401) return 'work answered a phone that is not paired'
      // the installed app: its page, its description and its icons are served; nothing else of the built app is
      for (const [f, ty] of [['/', 'text/html'], ['/phone.webmanifest', 'application/manifest+json'], ['/brain-192.png', 'image/png'], ['/brain-512.png', 'image/png']]) { const g = await t.phoneGet(f); if (g.status !== 200 || !g.type.startsWith(ty) || g.size < 200) return 'the app file ' + f + ' is not served: ' + JSON.stringify(g) }
      for (const f of ['/index.html', '/capture.html', '/../bridge.mjs', '/assets/nope.js']) if ((await t.phoneGet(f)).status !== 404) return 'the phone server gives out ' + f
      if ((await t.phone('/p/pair', { code: '000000' === st.code ? '111111' : '000000' })).status !== 403) return 'a wrong code was accepted'
      const p = await t.phone('/p/pair', { code: st.code, name: 'Android phone' }); if (!p.token) return 'pairing failed: ' + JSON.stringify(p)
      t.token = p.token
      // it listens on this computer only: no address of the network reaches it
      for (const a of Object.values(os.networkInterfaces()).flat().filter((x) => x.family === 'IPv4' && !x.internal)) if (await fetch(t.phoneUrl.replace('127.0.0.1', a.address) + '/', { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) return 'the phone page answers on the network, at ' + a.address
      // one phone can be disconnected by itself, and an id nobody has removes none
      const two = await t.phone('/p/pair', { code: (await t.bridge('/api/phone', { code: true })).code, name: 'Old phone' }), ids = (await t.get('/api/phone')).phones; if (ids.length !== 2) return 'the second phone was not added'
      if ((await t.bridge('/api/phone', { forget: 'nobody' })).phones.length !== 2) return 'an unknown id removed a phone'
      if ((await t.bridge('/api/phone', { forget: ids.find((x) => x.name === 'Old phone').id })).phones.length !== 1) return 'one phone could not be disconnected'
      if ((await t.phone('/p/sync', {}, two.token)).status !== 401 || (await t.phone('/p/sync', {}, p.token)).status !== 200) return 'the wrong phone was disconnected'
      if ((await t.phone('/p/work/state', {}, p.token)).status !== 403) return 'work answered while its switch is off'
      if ((await t.phone('/p/work/ask', { text: 'add 37101 to agent os' }, p.token)).status !== 403) return 'a job could be started while work is off'
      if ((await t.phone('/p/work/state', {}, 'f'.repeat(64))).status !== 401) return 'a made-up token was accepted'
      const on = await t.bridge('/api/phone', { work: true }); if (!on.work) return 'the work switch did not turn on'
      const s = await t.phone('/p/work/state', {}, p.token); if (s.status !== 200 || !Array.isArray(s.jobs)) return 'state: ' + JSON.stringify(s).slice(0, 160)
      if (JSON.stringify(s).match(/brief|payload|"said"|19:/)) return 'the phone is given more than a card needs'
    } },
  { name: 'phone: a sentence becomes the same job, and Wait, Start and Cancel work from the phone',
    say: 'phone', fixed: true, make: { kind: 'none' }, expect: {},
    async check(t) {
      if ((await t.phone('/p/work/fix', { text: 'chekc it now' })).text) return 'a phone that is not paired had its spelling corrected'
      const fx = await t.phone('/p/work/fix', { text: 'chekc it now' }, t.token); if (fx.text !== 'chekc it now') return 'no correction for the phone: ' + JSON.stringify(fx)
      const a = await t.phone('/p/work/ask', { text: 'add 37200 to agent os' }, t.token); if (!a.job || a.job.kind !== 'agent-os' || a.job.how !== 'rules' || !a.job.startsAt) return 'no counting job: ' + JSON.stringify(a).slice(0, 200)
      const h = await t.phone('/p/work/do', { do: 'hold', id: a.job.id }, t.token); if (h.jobs.find((j) => j.id === a.job.id).startsAt) return 'Wait did not stop the countdown'
      const n = t.aos().length; await t.phone('/p/work/do', { do: 'start', id: a.job.id }, t.token); let j
      for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 200)); j = (await t.phone('/p/work/state', {}, t.token)).jobs.find((x) => x.id === a.job.id); if (j && j.state !== 'ready' && j.state !== 'running') break }
      if (!j || j.steps.some((s) => s.state !== 'done') || t.aos().length !== n + 1) return 'Start from the phone did not add it: ' + JSON.stringify(j?.steps).slice(0, 200)
      const b = await t.phone('/p/work/ask', { text: 'add 37101 to agent os' }, t.token); await t.phone('/p/work/do', { do: 'cancel', id: b.job.id }, t.token)
      if ((await t.phone('/p/work/state', {}, t.token)).jobs.some((x) => x.id === b.job.id)) return 'Cancel left the job there'
      for (const bad of [{ do: 'server', id: a.job.id }, { do: 'focus', id: a.job.id }, { do: 'make', id: a.job.id }, { do: 'start', id: '../x' }]) if ((await t.phone('/p/work/do', bad, t.token)).ok) return 'the phone could do ' + bad.do
    } },
  { name: 'phone: sessions, today, a ticket list, a time log and a plain session, with no AI and nothing written outside',
    say: 'phone', fixed: true, make: { kind: 'none' }, expect: {},
    async check(t, r, since) {
      const s = await t.phone('/p/work/state', {}, t.token); if (!Array.isArray(s.sessions) || !s.day || !Array.isArray(s.day.items) || !s.glance || typeof s.glance.prs !== 'number') return 'state lacks sessions, day or glance: ' + JSON.stringify(s).slice(0, 200)
      const l = await t.phone('/p/work/ask', { text: 'get list of 8.7.10 item' }, t.token); if (l.job || !l.list || l.list.items.length !== 2 || !l.list.states.length) return 'ticket list: ' + JSON.stringify(l).slice(0, 220)
      const b = await t.phone('/p/work/ask', { text: '8.7.10 bugs' }, t.token); if (b.list?.items.length !== 1 || b.list.items[0].type !== 'Bug') return 'ticket list by kind: ' + JSON.stringify(b.list).slice(0, 200)
      const g = await t.phone('/p/work/ask', { text: 'log 2h reviewed pr 722' }, t.token); if (g.job || !/logged/.test(g.say || '')) return 'time log: ' + JSON.stringify(g).slice(0, 160)
      const inbox = (await t.get('/api/phone')).inbox; if (!inbox.some((x) => x.kind === 'log' && x.t === '2h reviewed pr 722')) return 'the log did not reach the computer: ' + JSON.stringify(inbox)
      const o = await t.phone('/p/work/ask', { text: 'open claude in shop' }, t.token); if (!o.job || o.job.how !== 'rules' || o.job.kind !== 'work' || !o.job.steps.some((x) => x.kind === 'claude')) return 'plain session: ' + JSON.stringify(o).slice(0, 200)
      await t.phone('/p/work/do', { do: 'cancel', id: o.job.id }, t.token)
      if ((await t.phone('/p/work/tell', { tile: 'tile-nope-123', text: 'run the tests' }, t.token)).ok) return 'a terminal that is not there was told'
      if ((await t.phone('/p/work/session', { tile: '../etc' }, t.token)).ok) return 'a bad terminal id was read'
      if (s.sessions.length) { const x = s.sessions[0], n = t.hive().length, a = await t.phone('/p/work/tell', { tile: x.tile, text: 'run the tests' }, t.token); if (!a.ok) return 'tell: ' + a.say; await new Promise((r) => setTimeout(r, 1500)); if (t.hive().length === n) return 'the terminal was not told'
        const gr = await t.phone('/p/work/tell', { tile: x.tile, text: 'push it and raise a pr' }, t.token); if (gr.job?.state !== 'ready') return 'a push went out without a second press: ' + JSON.stringify(gr).slice(0, 160); await t.phone('/p/work/do', { do: 'cancel', id: gr.job.id }, t.token) }
      return noWrite(since)
    } },
  { name: 'phone: a message waits for the press, is sent once, and never guesses between two people',
    say: 'phone', fixed: true, make: { kind: 'none' }, expect: {},
    async check(t) {
      const two = await t.phone('/p/work/ask', { text: 'tell jay "build is red"' }, t.token); if (two.job || !/Jay Shah/.test(two.say) || !/Jay Patel/.test(two.say)) return 'two Jays: ' + JSON.stringify(two).slice(0, 200)
      const n = t.teams().length, a = await t.phone('/p/work/ask', { text: 'tell mira "PR 722 waits for your review"' }, t.token)
      if (!a.job || a.job.kind !== 'message' || a.job.startsAt || a.job.to?.name !== 'Mira Rao' || a.job.make.text !== 'PR 722 waits for your review') return 'no waiting message: ' + JSON.stringify(a).slice(0, 220)
      await new Promise((r) => setTimeout(r, 400)); if (t.teams().length !== n) return 'it was sent without a press'
      await t.phone('/p/work/do', { do: 'edit', id: a.job.id, make: { text: 'Hi Mira, PR 722 waits for your review.' } }, t.token); await t.phone('/p/work/do', { do: 'start', id: a.job.id }, t.token); await t.phone('/p/work/do', { do: 'start', id: a.job.id }, t.token)
      await new Promise((r) => setTimeout(r, 1200)); const sent = t.teams().slice(n); if (sent.length !== 1 || sent[0].text !== 'Hi Mira, PR 722 waits for your review.' || sent[0].id !== '19:mira_rao@unq.gbl.spaces') return 'sent: ' + JSON.stringify(sent)
      const q = await t.phone('/p/work/ask', { text: 'tell the frontend team "hello"', form: 'rules' }, t.token); if (q.job?.kind === 'message') return 'a group chat was messaged from the phone'
      await t.bridge('/api/phone', { work: false }); if ((await t.phone('/p/work/state', {}, t.token)).status !== 403) return 'switching work off did not close it'
      await t.bridge('/api/phone', { on: false })
    } },
  { name: 'phone: notifications are encrypted for the phone alone, reminders and waiting jobs ring there, only real push services are written to',
    say: 'phone', fixed: true, make: { kind: 'none' }, expect: {},
    async check(t) {
      const http = await import('node:http'), c = await import('node:crypto'), { pushOk } = await import('../push.mjs'), nap = (ms) => new Promise((r) => setTimeout(r, ms))
      await t.bridge('/api/phone', { on: true }); await t.bridge('/api/phone', { work: true })
      if (pushOk('http://127.0.0.1:9/x') || pushOk('https://evil.example/x') || pushOk('https://fcm.googleapis.com.evil.example/x') || !pushOk('https://fcm.googleapis.com/fcm/send/abc')) return 'the check of push addresses is wrong'
      const got = [], srv = http.createServer((q, a) => { const b = []; q.on('data', (x) => b.push(x)); q.on('end', () => { got.push({ h: q.headers, b: Buffer.concat(b) }); a.writeHead(201); a.end() }) }); await new Promise((r) => srv.listen(0, '127.0.0.1', r))
      try {
        const e = c.createECDH('prime256v1'); e.generateKeys(); const auth = c.randomBytes(16), ua = e.getPublicKey()
        // what the phone does with what arrives (RFC 8291)
        const open = (m) => { const salt = m.b.subarray(0, 16), as = m.b.subarray(21, 21 + m.b[20]), ct = m.b.subarray(21 + m.b[20]), ikm = Buffer.from(c.hkdfSync('sha256', e.computeSecret(as), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32))
          const dc = c.createDecipheriv('aes-128-gcm', Buffer.from(c.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), Buffer.from(c.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))); dc.setAuthTag(ct.subarray(-16))
          const p = Buffer.concat([dc.update(ct.subarray(0, -16)), dc.final()]); if (p[p.length - 1] !== 2) throw new Error('no end mark'); return JSON.parse(p.subarray(0, -1).toString()) }
        const till = async (f) => { for (let i = 0; i < 40; i++) { const m = got.map((x) => { try { return open(x) } catch { return null } }).find((x) => x && f(x)); if (m) return m; await nap(200) } return null }
        const sub = { endpoint: `http://127.0.0.1:${srv.address().port}/push/1`, keys: { p256dh: ua.toString('base64url'), auth: auth.toString('base64url') } }
        if ((await t.phone('/p/push', { sub })).status !== 401) return 'a phone that is not paired could ask for notifications'
        if ((await t.phone('/p/push', { sub: { endpoint: 'ftp://x/y', keys: sub.keys } }, t.token)).status !== 400) return 'a wrong address was accepted'
        const r = await t.phone('/p/push', { sub, test: true }, t.token); if (r.sent !== 'ok' || !r.key || !r.on) return 'the test notification was not sent: ' + JSON.stringify(r)
        const m = got[0]; if (!m || m.h['content-encoding'] !== 'aes128gcm') return 'nothing arrived at the push service, or not as aes128gcm'
        if (m.b.includes('Notifications work')) return 'the text went out readable'
        const v = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(m.h.authorization || ''); if (!v || v[4] !== r.key) return 'the sender is not named as the standard asks'
        const pk = Buffer.from(v[4], 'base64url'), key = c.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pk.subarray(1, 33).toString('base64url'), y: pk.subarray(33).toString('base64url') }, format: 'jwk' })
        if (!c.verify('sha256', Buffer.from(v[1] + '.' + v[2]), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(v[3], 'base64url'))) return 'the signature of the sender does not hold'
        const claims = JSON.parse(Buffer.from(v[2], 'base64url').toString()); if (claims.aud !== new URL(sub.endpoint).origin || !(claims.exp > Date.now() / 1000) || /@(?!localhost\.invalid)/.test(claims.sub)) return 'the sender claims are wrong, or carry a real address: ' + JSON.stringify(claims)
        const n = open(m); if (n.title !== 'Cortex' || !/Notifications work/.test(n.body)) return 'the phone could not read it: ' + JSON.stringify(n)
        if ((await t.bridge('/api/phone', {})).push !== 1) return 'the computer does not count this phone'
        await t.bridge('/api/phone', { reminders: [{ id: 'rtest1', at: Date.now() + 600, t: 'check the build' }, { id: 'rtest2', at: Date.now() + 9e6, t: 'much later' }] })
        const rem = await till((x) => x.title === 'Reminder'); if (!rem || rem.body !== 'check the build' || rem.tab !== 'home') return 'the reminder did not ring on the phone: ' + JSON.stringify(rem)
        if (got.some((x) => { try { return open(x).body === 'much later' } catch { return false } })) return 'a reminder rang before its time'
        await nap(900) // the first look only remembers what is already so
        const a = await t.phone('/p/work/ask', { text: 'tell mira "the build is red"', auto: false }, t.token); if (!a.job) return 'no job to wait for: ' + JSON.stringify(a).slice(0, 160)
        const w = await till((x) => x.tag === 'job-' + a.job.id); await t.phone('/p/work/do', { do: 'cancel', id: a.job.id }, t.token)
        if (!w || w.tab !== 'work' || !/Waits for your/.test(w.title)) return 'a job that waits for you did not ring: ' + JSON.stringify(w)
        const before = got.length; await t.bridge('/api/phone', { notify: { title: 'PR 722', body: 'Mira approved', tag: 'n1' } }); const f = await till((x) => x.tag === 'n1'); if (!f || f.body !== 'Mira approved') return 'a notice from the computer was not passed on'
        // a review started from the phone rings there when the hub has finished it, with the verdict
        const rs = await t.phone('/p/work/review', { id: 722, do: 'start', mode: 'quick' }, t.token); if (!rs.ok) return 'the review did not start: ' + JSON.stringify(rs)
        const rung = await till((x) => x.tag === 'review722'); if (!rung || rung.title !== 'Review of PR 722 is ready' || !/^Approve: 0 blocker, 0 major, 0 minor\. Feature 50358/.test(rung.body)) return 'the end of a review did not ring on the phone: ' + JSON.stringify(rung)
        if ((await t.phone('/p/push', { off: true }, t.token)).on) return 'turning it off did not work'
        const cnt = got.length; await t.bridge('/api/phone', { notify: { title: 'x', body: 'y', tag: 'n2' } }); await nap(700); if (got.length !== cnt || before < 3) return 'something was sent after it was turned off'
      } finally { srv.close(); await t.bridge('/api/phone', { work: false }); await t.bridge('/api/phone', { on: false }) }
    } },
  { name: 'phone: the six pages only read, have one shape, and stay closed without Work',
    run: async (t) => {
      await t.bridge('/api/phone', { on: true })
      try {
        if ((await t.phone('/p/work/page', { name: 'tickets' }, t.token)).status !== 403) return 'a page was given while Work from the phone is off'
        await t.bridge('/api/phone', { work: true }); const before = t.requests().length
        for (const name of ['reviews', 'tickets', 'agentos', 'alerts', 'team', 'usage']) {
          const r = await t.phone('/p/work/page', { name }, t.token); if (r.status !== 200 || !r.ok || !r.title || !Array.isArray(r.groups)) return name + ' has not the shape of a page: ' + JSON.stringify(r).slice(0, 200)
          for (const g of r.groups) for (const i of g.items) if (typeof i.t !== 'string' || (i.tags || []).some((x) => typeof x.t !== 'string')) return name + ' has a row the phone cannot draw: ' + JSON.stringify(i).slice(0, 160)
        }
        // a pull request can be sent for review and opened from its row; the review is a job by rule, on the branch of the pull request, and changes nothing
        { const rv = await t.phone('/p/work/page', { name: 'reviews' }, t.token), row = rv.groups.flatMap((g) => g.items).find((i) => i.id === 'PR 722'), acts = row?.acts || []
          if (row?.go !== 'pr:722' || acts.length) return 'a pull request row does not open the pull request: ' + JSON.stringify(row).slice(0, 300)
          // its own screen: the facts, who reviews it, what the last review found (worst first), the open comments only, and nothing but text
          const d = await t.phone('/p/work/pr', { id: 722 }, t.token), x = d.pr || {}
          if (!d.ok || x.title !== 'Feature 50358: checkout total' || x.url !== 'https://dev.azure.com/Org/Proj/_git/shop/pullrequest/722' || !x.here || x.source !== 'feature/pr-branch') return 'the pull request was not given in full: ' + JSON.stringify(d).slice(0, 300)
          if (x.vote?.t !== 'Waits for your review' || x.reviewers.map((r) => r.name + ':' + r.t).join() !== 'Asha Rao:Approved,Lead:No vote yet') return 'the reviewers and votes are wrong: ' + JSON.stringify([x.vote, x.reviewers])
          if (x.review?.t !== 'Changes requested' || x.review.findings?.map((f) => f.sev + ':' + f.state).join() !== 'BLOCKER:,MAJOR:drop,MINOR:' || !x.review.findings[2].outdated || x.review.suggestions?.[0]?.title !== 'Use formatMoney() instead of a new helper' || x.review.suggestions[0].added || x.review.findings[0].where !== 'src/cart/total.js:41' || x.review.findings[0].fix !== 'Clamp at zero.' || x.review.counts.map((c) => c.n).join() !== '1,0,1') return 'the last review is not given, worst finding first: ' + JSON.stringify(x.review).slice(0, 300)
          if (x.threads?.length !== 2 || !x.threads[0].open || x.threads[0].by !== 'Asha Rao' || x.threads[0].last?.text !== 'Will fix.' || x.threads[1].open) return 'the comments are wrong: ' + JSON.stringify(x.threads).slice(0, 300)
          if (!/coupon/.test(x.desc) || x.wi.join() !== '50358' || !x.facts.some((f) => f.k === 'Size' && f.v === '4 files') || !x.facts.some((f) => f.k === 'Merge' && f.c === 'ok')) return 'the description, linked work or facts are missing: ' + JSON.stringify(x.facts)
          // one whose project is not on this computer says so, and one that is not open is refused in words; a bad id never reaches the hub
          const far = await t.phone('/p/work/pr', { id: 800 }, t.token); if (!far.ok || far.pr.here || far.pr.url || far.pr.review || far.pr.threads) return 'a pull request with nothing more known was not given plainly: ' + JSON.stringify(far).slice(0, 300)
          const gone = await t.phone('/p/work/pr', { id: 999 }, t.token); if (gone.ok || !/not among the open ones/.test(gone.why)) return 'a pull request that is not open was not refused in words: ' + JSON.stringify(gone)
          for (const bad of ['722/../x', '', 'abc']) { const b = await t.phone('/p/work/pr', { id: bad }, t.token); if (b.ok || b.why !== 'Which pull request?') return 'a bad pull request id was not refused: ' + JSON.stringify(b) }
          // the hub's own review from the phone. Start one: it shows as working with its phase, and can be stopped
          const R = (b) => t.phone('/p/work/review', { id: 722, ...b }, t.token), look = async () => (await t.phone('/p/work/pr', { id: 722, fresh: true }, t.token)).pr, hub = () => t.requests().filter((l) => /\/hub\/api\/(reviews|prs\/r1\/722\/review)/.test(l) && !/^GET/.test(l))
          const st = await R({ do: 'start', mode: 'quick' }), run = (await look()).running; if (!st.ok || run?.id !== 6 || run.mode !== 'Quick review' || run.phase !== 'Reading the diff') return 'a review started from the phone does not show as working: ' + JSON.stringify([st, run])
          const stop = await R({ do: 'cancel', rid: 6 }); if (!stop.ok || (await look()).running) return 'the review was not stopped: ' + JSON.stringify(stop)
          // keep and drop a finding, and take a drop back; a suggestion becomes a comment of your own, in the review's words and not the phone's
          const k1 = await R({ do: 'mark', rid: 5, fid: 'F1', state: 'keep' }), d2 = await R({ do: 'mark', rid: 5, fid: 'F2', state: 'drop' }), u3 = await R({ do: 'mark', rid: 5, fid: 'F3', state: '' }), ad = await R({ do: 'adopt', rid: 5, sid: 'S1', title: 'PHONE-WORDS' }), v2 = (await look()).review
          if (!k1.ok || !d2.ok || !u3.ok || !ad.ok || v2.findings.map((f) => f.id + ':' + f.state).sort().join() !== 'F1:keep,F2:drop,F3:,L1:keep' || !v2.suggestions[0].added || v2.findings.find((f) => f.id === 'L1').sev !== 'SUGGESTION' || /PHONE-WORDS/.test(JSON.stringify(v2))) return 'keeping, dropping or adopting did not reach the hub: ' + JSON.stringify(v2.findings).slice(0, 400)
          // what is refused: a review of another pull request, a finding that is not there, a bad id; none of these reaches the hub as a change
          const before = hub().length, no = [await R({ do: 'mark', rid: 77, fid: 'F1', state: 'drop' }), await R({ do: 'post', rid: 77, keys: ['F1'], sure: true }), await R({ do: 'mark', rid: 5, fid: '../x', state: 'drop' }), await R({ do: 'adopt', rid: 5, sid: 'S9' }), await t.phone('/p/work/review', { id: 999, do: 'start' }, t.token), await R({ do: 'cancel', rid: 77 })]
          if (no.some((x) => x.ok) || no[0].why !== 'That review is not of this pull request.' || hub().length !== before) return 'something that must be refused was passed to the hub: ' + JSON.stringify(no)
          // posting: the preview shows the exact words; without the second press nothing is sent; then only the ticked ones go, once, with the vote; a dropped or unknown key never goes
          const pv = await R({ do: 'preview', rid: 5 }); if (!pv.ok || pv.plan.items.map((i) => i.key).join() !== 'F3,F1,L1' || !/Total is wrong/.test(pv.plan.items[1].text) || pv.plan.suggested !== -5) return 'the preview of what would be posted is wrong: ' + JSON.stringify(pv).slice(0, 400)
          const p0 = await R({ do: 'post', rid: 5, keys: ['F1'] }); if (p0.ok || hub().some((l) => /reviews\/5\/post /.test(l))) return 'a post went out without the second press: ' + JSON.stringify(p0)
          const p1 = await R({ do: 'post', rid: 5, keys: ['F1', 'F2', 'NOPE', 'F1'], vote: -5, sure: true }), sent = hub().filter((l) => /reviews\/5\/post /.test(l))
          if (!p1.ok || sent.length !== 1 || !/"confirm":true,"keys":\["F1"\],"vote":-5/.test(sent[0]) || p1.results.map((x) => x.key + x.ok).join() !== 'F1true,votetrue') return 'the post did not send exactly what was ticked: ' + JSON.stringify([p1, sent])
          const p2 = await R({ do: 'post', rid: 5, keys: ['F1'], sure: true }), p3 = await R({ do: 'post', rid: 5, keys: ['F1'], vote: 7, sure: true }); if (p2.ok || p3.ok || hub().filter((l) => /reviews\/5\/post /.test(l)).length !== 1 || !(await look()).review.findings.find((f) => f.id === 'F1').posted) return 'a finding was posted twice, or a vote Azure does not know went out: ' + JSON.stringify([p2, p3])
          await R({ do: 'mark', rid: 5, fid: 'F2', state: '' }); await R({ do: 'mark', rid: 5, fid: 'F3', state: 'drop' })
          const a = await t.phone('/p/work/ask', { text: 'review pull request 722', auto: false }, t.token), j = a.job && (await t.state()).find((x) => x.id === a.job.id)
          // with a review hub, "review pull request 722" is the hub's own review: one step, no terminal, followed until the verdict is in
          if (!j || j.how !== 'rules' || j.kind !== 'pr-review' || j.pr?.id !== 722 || j.mode !== 'full' || j.steps.map((s) => s.kind).join() !== 'review') return 'the review did not become a review job by rule: ' + JSON.stringify(j || a).slice(0, 300)
          const ran0 = hub().filter((l) => /POST \/hub\/api\/prs\/r1\/722\/review /.test(l)).length; await t.phone('/p/work/do', { do: 'start', id: a.job.id }, t.token)
          let fin = null; for (let i = 0; i < 100 && !fin; i++) { await new Promise((r) => setTimeout(r, 300)); const x = (await (await fetch(t.B + '/api/jobs')).json()).jobs.find((q) => q.id === a.job.id); if (x?.state === 'done') fin = x }
          if (!fin || !/approve/.test(fin.found?.words || '') || !/Finished: approve/.test(fin.steps[0].note || '') || hub().filter((l) => /POST \/hub\/api\/prs\/r1\/722\/review /.test(l)).length !== ran0 + 1 || hub().some((l) => /reviews\/6\/post /.test(l))) return 'the review was not run once and followed to its verdict, with nothing posted: ' + JSON.stringify(fin || a).slice(0, 400)
          const res = await t.post({ do: 'plan', text: 'review result of pr 722', ctx: {}, form: 'rules' }); if (res.job || !/changes requested/.test(res.say || '') || !/BLOCKER: /.test(res.say) || /DROPPED-BY-THE-LEAD/.test(res.say)) return 'the result of the last review was not told: ' + JSON.stringify(res).slice(0, 400)
          const n9 = await t.post({ do: 'plan', text: 'review pull request 999', ctx: {}, form: 'rules' }); if (n9.ok || n9.job) return 'a pull request that is not open was planned by rule' }
        // the team. Without Cadence it is the people with open pull requests, and it says why days are missing
        { const T = () => t.phone('/p/work/page', { name: 'team' }, t.token), M = (name) => t.phone('/p/work/member', { name }, t.token), t0 = await T()
          if (!t0.team || t0.team.cad || !/Cadence/.test(t0.note || '') || t0.team.people.map((x) => x.name).join() !== 'Jay Shah' || t0.team.people[0].day !== null || t0.groups[0].items[0].go !== 'tm:Jay Shah') return 'the team without Cadence is wrong: ' + JSON.stringify(t0).slice(0, 400)
          const m0 = (await M('Jay Shah')).m; if (!m0 || m0.day !== null || !/Cadence/.test(m0.dayWhy) || m0.prs[0]?.go !== 'pr:722' || m0.items?.map((i) => i.id).join() !== '37101') return 'a person without Cadence is wrong: ' + JSON.stringify(m0).slice(0, 400)
          // with Cadence: its members join the list, matched to the Azure names; a day is summed; one person is given in full
          writeFileSync(t.cadFile, JSON.stringify({ cookie: 'cad=1', url: t.mock + '/cad' }))
          try {
            const t1 = await T(), jay = t1.team?.people.find((x) => x.name === 'Jay Shah'), mina = t1.team?.people.find((x) => x.name === 'Mina Patel')
            if (!t1.team?.cad || t1.note || t1.team.people.length !== 2 || t1.team.people.some((x) => /Test Lead/.test(x.name)) || jay?.day?.planned !== 6 || jay.day.done !== 1 || jay.day.n !== 3 || jay.prs !== 1 || jay.wait !== 1 || jay.ini !== 'JS' || mina?.day?.state !== 'none' || !t1.team.sum.some((x) => x.k === 'No plan today' && x.v === '1')) return 'the team with Cadence is wrong: ' + JSON.stringify(t1.team).slice(0, 500)
            const m = (await M('Jay Shah')).m, d = m?.day
            if (!d || d.tasks.map((k) => k.st).join() !== 'doing,todo,done' || !d.tasks[1].extra || d.tasks[2].act !== 2.5 || d.tasks[2].cat !== 'Development' || d.standup?.map((x) => x.k).join() !== 'Today,Blocked by' || d.overdue[0]?.date !== '2026-12-19') return 'the day of a person is wrong: ' + JSON.stringify(d).slice(0, 400)
            if (!m.facts.some((f) => f.k === 'Planned today' && f.v === '6 h') || !m.facts.some((f) => f.k === 'Open work items' && f.v === '1') || m.items[0].t !== 'Login page keeps spinning' || m.owes.length) return 'the facts or tickets of a person are wrong: ' + JSON.stringify(m.facts)
            const mi = (await M('Mina Patel')).m; if (!mi || mi.day.n !== 0 || mi.prs.length || mi.items?.length !== 0) return 'a person with nothing today is wrong: ' + JSON.stringify(mi).slice(0, 300)
            // a name that is not in the lists is refused and asks nothing of TFS; the query for a person takes letters only
            const asked = () => t.requests().filter((l) => /wiql/.test(l) && /AssignedTo\] = '/.test(l)).length, n0 = asked()
            for (const bad of ["x' OR 1=1 --", 'Nobody Here', '', 'Jay Shah\' OR [System.Id] > 0']) { const r = await M(bad); if (r.ok) return 'a person who is not in the team was given: ' + bad }
            if (asked() !== n0) return 'a name from the phone reached the TFS query'
            const raw = await t.get('/api/tfs/of?who=' + encodeURIComponent("a' OR 1=1")); if (raw.items || !raw.error) return 'the ticket query took a name with a quote: ' + JSON.stringify(raw).slice(0, 200)
          } finally { rmSync(t.cadFile, { force: true }) } }
        const tk = await t.phone('/p/work/page', { name: 'tickets' }, t.token); if (!tk.groups.length || !tk.groups[0].items[0].id) return 'the pretend tickets are not on the page: ' + JSON.stringify(tk).slice(0, 200)
        if ((await t.phone('/p/work/page', { name: 'chats' }, t.token)).status !== 404 || (await t.phone('/p/work/page', { name: '../api/teams' }, t.token)).status !== 404) return 'a page that does not exist was answered'
        const g = (await t.phone('/p/work/state', {}, t.token)).glance; if (typeof g.aos !== 'number' || typeof g.alerts !== 'number' || typeof g.limit !== 'number') return 'the home numbers are not complete: ' + JSON.stringify(g)
        // nothing was written but what this story pressed for itself: the review actions above. A question to TFS (wiql) is a read that happens to be a POST
        const wrote = t.requests().slice(before).filter((l) => /^(POST|PATCH|PUT|DELETE)/.test(l) && !/\/_apis\/wit\/wiql/.test(l) && !/\/hub\/api\/(reviews\/\d+\/(findings|post|cancel)|prs\/r1\/722\/review)/.test(l)); if (wrote.length) return 'reading a page wrote something: ' + wrote[0].slice(0, 200)
      } finally { await t.bridge('/api/phone', { work: false }); await t.bridge('/api/phone', { on: false }) }
    } },
  { name: 'phone: a task on the screen needs its own switch, starts only on a press, and can be stopped and answered',
    run: async (t) => {
      await t.bridge('/api/phone', { on: true }); await t.bridge('/api/phone', { work: true })
      try {
        const say = 'use the desktop and search for cats'
        const off = await t.phone('/p/work/ask', { text: say }, t.token); if (off.ok || off.deskAsk || !/switched off/.test(off.why || '')) return 'with the switch off, asking was not refused: ' + JSON.stringify(off).slice(0, 200)
        if ((await t.phone('/p/work/desk', { do: 'start', task: 'search for cats' }, t.token)).ok) return 'a task started while the switch is off'
        if ((await t.phone('/p/work/state', {}, t.token)).desk) return 'the screen task is shown while the switch is off'
        if (!(await t.bridge('/api/phone', { desk: true })).desk) return 'the switch did not turn on'
        const a = await t.phone('/p/work/ask', { text: say }, t.token); if (!a.ok || a.deskAsk !== 'search for cats' || a.job) return 'asking did not come back as a task to confirm: ' + JSON.stringify(a).slice(0, 200)
        const b = await t.phone('/p/work/ask', { text: 'open firefox on my desktop' }, t.token); if (b.deskAsk !== 'open firefox') return 'the other way of saying it was not understood: ' + JSON.stringify(b).slice(0, 200)
        for (const [say2, want] of [['desk dive and open youtube', 'open youtube'], ['Deskdive, open the downloads folder', 'open the downloads folder'], ['hey desk drive search for cats', 'search for cats'], ['in deskdive scroll down', 'scroll down'], ['open youtube', 'open youtube'], ['Open YouTube and play lofi music', 'Open YouTube and play lofi music'], ['play the first video', 'play the first video'], ['search for cats on google', 'search for cats on google']]) { const x = await t.phone('/p/work/ask', { text: say2 }, t.token); if (x.deskAsk !== want) return `“${say2}” was not understood as a screen task: ` + JSON.stringify(x).slice(0, 160) }
        for (const no of ['how do i open youtube?', 'what is playing on youtube', 'search for the login ticket']) { const x = await t.phone('/p/work/ask', { text: no }, t.token); if (x.deskAsk) return `“${no}” was taken as a screen task` }
        let d = (await t.phone('/p/work/state', {}, t.token)).desk; if (!d || d.phase !== 'idle') return 'asking alone started something: ' + JSON.stringify(d)
        d = (await t.phone('/p/work/desk', { do: 'start', task: 'search for cats' }, t.token)).desk; if (d?.phase !== 'waiting' || d.ask?.kind !== 'allow' || !d.steps.length) return 'the task did not start and ask: ' + JSON.stringify(d).slice(0, 300)
        if ('history' in d || 'opt' in d || 'ink' in d) return 'the phone was given more than the steps'
        if ((await t.phone('/p/work/desk', { do: 'start', task: 'another' }, t.token)).ok) return 'a second task started over the first'
        if ((await t.phone('/p/work/desk', { do: 'answer', id: '../x', yes: true }, t.token)).ok) return 'an answer for no question was taken'
        d = (await t.phone('/p/work/desk', { do: 'answer', id: d.ask.id, yes: true }, t.token)).desk; if (d.phase !== 'done' || d.ask) return 'Allow did not let it finish: ' + JSON.stringify(d).slice(0, 200)
        await t.phone('/p/work/desk', { do: 'start', task: 'search again' }, t.token); d = (await t.phone('/p/work/desk', { do: 'stop' }, t.token)).desk; if (d.phase !== 'stopped') return 'Stop did not stop it: ' + JSON.stringify(d).slice(0, 200)
        if ((await t.phone('/p/work/desk', { do: 'logout' }, t.token)).ok || (await t.phone('/p/work/desk', { do: 'set', mode: 'drive' }, t.token)).ok) return 'the phone could do more than start, stop and answer'
        // screen mode: the next thing typed is the next step and starts; the next thing spoken waits for Start; nothing of it reaches the planner
        const before = t.requests().length, spoken = await t.phone('/p/work/ask', { text: 'play the first video', desk: true, auto: false }, t.token); if (spoken.deskAsk !== 'play the first video' || spoken.deskGo || spoken.job) return 'in screen mode, what was spoken did not wait for Start: ' + JSON.stringify(spoken).slice(0, 200)
        const typed = await t.phone('/p/work/ask', { text: 'play the first video', desk: true }, t.token); if (typed.deskGo !== 'play the first video' || typed.desk?.phase !== 'waiting' || typed.desk.task !== 'play the first video' || typed.job) return 'in screen mode, what was typed was not the next step: ' + JSON.stringify(typed).slice(0, 300)
        const busy = await t.phone('/p/work/ask', { text: 'and the second one', desk: true }, t.token); if (busy.ok || busy.deskGo) return 'a step started while the last one was still asking'
        await t.phone('/p/work/desk', { do: 'stop' }, t.token); if (t.requests().length !== before) return 'screen mode asked something outside: ' + t.requests().slice(before).join(' | ').slice(0, 200)
        await t.bridge('/api/phone', { desk: false }); if ((await t.phone('/p/work/ask', { text: 'play the first video', desk: true }, t.token)).ok) return 'screen mode worked with the switch off'
        await t.bridge('/api/phone', { work: false }); if ((await t.phone('/p/work/desk', { do: 'stop' }, t.token)).status !== 403) return 'the screen route answered with Work off'
      } finally { await t.bridge('/api/phone', { desk: false }); await t.bridge('/api/phone', { work: false }); await t.bridge('/api/phone', { on: false }) }
    } },
  { name: 'phone: health reports, the shared conversation, step mode, one picture on request, and words while talking',
    run: async (t) => {
      await t.bridge('/api/phone', { on: true }); await t.bridge('/api/phone', { work: true }); await t.bridge('/api/phone', { desk: true })
      try {
        // health: only a paired phone writes it, only this computer reads it, and it is cut to size
        if ((await t.phone('/p/health', { fps: 58 }, 'f'.repeat(64))).status === 200) return 'a phone that is not paired wrote a health report'
        await t.phone('/p/health', { fps: 58.26, low: 31, slow: 4, errs: ['TypeError: x is undefined', 'y'.repeat(900)], w: 412, h: 915, dpr: 2.6, ua: 'Test', app: true, view: 'brain', extra: 'no' }, t.token)
        if ((await fetch(t.B + '/api/phone/health')).status !== 403) return 'the health reports can be read without the header'
        const h = await (await fetch(t.B + '/api/phone/health', { headers: { 'x-lead-hub': '1' } })).json(), rep = h.phones.flatMap((p) => p.reports).pop()
        if (!rep || rep.fps !== 58.3 || rep.low !== 31 || rep.errs.length !== 2 || rep.errs[1].length > 220 || 'extra' in rep || rep.w !== 412) return 'the health report was not kept as sent: ' + JSON.stringify(rep).slice(0, 300)
        // one conversation: both sides add, both sides read
        await t.phone('/p/talk', { add: { you: 'what needs me?', say: 'Two reviews.' } }, t.token); const st = await t.bridge('/api/phone', { said: { you: 'who is blocked?', say: 'Nobody.' } })
        const talk = (await t.phone('/p/talk', {}, t.token)).talk; if (talk.length !== 2 || talk[0].by !== 'phone' || talk[1].by !== 'computer' || st.talk.length !== 2) return 'the conversation is not shared: ' + JSON.stringify(talk).slice(0, 300)
        // step mode asked from the phone, and one picture only while a task works
        if ((await t.phone('/p/work/desk', { do: 'look' }, t.token)).ok) return 'a picture of the screen was given with no task working'
        const d = (await t.phone('/p/work/desk', { do: 'start', task: 'open the calculator', step: true }, t.token)).desk; if (d?.mode !== 'step') return 'step mode was not passed on: ' + JSON.stringify(d).slice(0, 200)
        const pic = await t.phone('/p/work/desk', { do: 'look' }, t.token); if (!pic.ok || typeof pic.img !== 'string' || pic.img.length < 20) return 'no picture while a task works: ' + JSON.stringify(pic).slice(0, 200)
        await t.phone('/p/work/desk', { do: 'stop' }, t.token); await t.bridge('/api/phone', { desk: false }); if ((await t.phone('/p/work/desk', { do: 'look' }, t.token)).ok) return 'a picture was given with the switch off'
        // words while talking: a part never waits; with nobody listening it is skipped at once
        const t0 = Date.now(), part = await fetch(t.phoneUrl + '/p/voice', { method: 'POST', headers: { 'content-type': 'audio/webm', 'x-part': '1', authorization: 'Bearer ' + t.token }, body: Buffer.alloc(4000, 7) }).then((r) => r.json())
        if (!part.skip || Date.now() - t0 > 500) return 'a part of what is being said waited: ' + JSON.stringify(part) + ' after ' + (Date.now() - t0) + ' ms'
      } finally { await t.bridge('/api/phone', { desk: false }); await t.bridge('/api/phone', { work: false }); await t.bridge('/api/phone', { on: false }) }
    } },
  { name: 'phone: what you say is turned into text by the computer alone, and only for a paired phone with Work on',
    run: async (t) => {
      const say = (token, type = 'audio/webm', n = 4000) => fetch(t.phoneUrl + '/p/voice', { method: 'POST', headers: { 'content-type': type, ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: Buffer.alloc(n, 7) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }), (e) => ({ status: 0, error: 'the connection broke: ' + (e.cause?.code || e.message) }))
      const take = (h = { 'x-lead-hub': '1' }) => fetch(t.B + '/api/phone/voice', { headers: h }).then(async (r) => ({ status: r.status, id: r.headers.get('x-voice-id'), type: r.headers.get('content-type'), size: (await r.arrayBuffer()).byteLength }))
      await t.bridge('/api/phone', { on: true })
      try {
        if ((await say('')).status !== 401) return 'a phone that is not paired could send a recording'
        if ((await say(t.token)).status !== 403) return 'a recording was taken while Work from the phone is off'
        await t.bridge('/api/phone', { work: true })
        if ((await take({})).status !== 403) return 'any page could take the recording'
        if ((await say(t.token, 'application/json')).status !== 400) return 'something that is not a recording was accepted'
        if ((await say(t.token, 'audio/webm', 1000001)).status !== 400) return 'a far too long recording was accepted'
        if ((await say(t.token, 'audio/webm', 100)).error !== 'I did not hear anything.') return 'an empty recording was passed on'
        // the computer is listening: it gets the same bytes and its text goes back to the phone
        const ear = take(), told = say(t.token), got = await ear; if (got.status !== 200 || got.size !== 4000 || got.type !== 'audio/webm' || !got.id) return 'the computer did not get the recording: ' + JSON.stringify(got)
        await t.bridge('/api/phone', { heard: { id: 'nope', text: 'someone else' } }); await t.bridge('/api/phone', { heard: { id: got.id, text: '  what needs me  ' } })
        const r = await told; if (r.text !== 'what needs me') return 'the phone did not get the text: ' + JSON.stringify(r)
        // said just before the computer asks again: it waits a moment
        const told2 = say(t.token); await new Promise((x) => setTimeout(x, 200)); const got2 = await take(); await t.bridge('/api/phone', { heard: { id: got2.id, error: 'The speech engine did not start.' } })
        if ((await told2).error !== 'The speech engine did not start.') return 'the reason was not passed on'
        // nobody listens: the phone is told so, and the recording is gone
        const lost = await say(t.token); if (!/not open on your computer/.test(lost.error || '')) return 'no word that the computer is not listening: ' + JSON.stringify(lost)
        if ((await take()).status !== 204) return 'a recording was kept after the phone was told it failed'
      } finally { await t.bridge('/api/phone', { work: false }); await t.bridge('/api/phone', { on: false }) }
    } },
  { name: 'terminals: a new one starts in a known project with the chosen mode and model, and is refused for anything else',
    run: async (t, _r, since) => {
      const o = await t.get('/api/term/options'), shop = o.folders?.find((f) => f.name === 'shop'); if (!shop || o.agents?.join() !== 'claude') return 'the form has no project or agent: ' + JSON.stringify(o)
      if (o.modes.some((m) => /bypass|dontAsk/i.test(m.id))) return 'a mode that skips every question is offered'
      const past = await t.get('/api/term/sessions?agent=claude&folder=' + encodeURIComponent(shop.path)); if (past.sessions?.[0]?.title !== 'Old work') return 'the past sessions were not listed: ' + JSON.stringify(past)
      for (const [bad, what] of [[{ folder: '/etc' }, 'a folder that is no project'], [{ agent: 'sh' }, 'an unknown agent'], [{ mode: 'bypassPermissions' }, 'a mode that is not offered'], [{ model: '--help' }, 'an unknown model'], [{ resume: '--repo=/' }, 'a strange session id']]) { const r = await t.bridge('/api/term/new', { folder: shop.path, agent: 'claude', ...bad }); if (r.ok || r.tile) return what + ' was accepted' }
      if (since.hive().some((a) => a.includes('spawn'))) return 'something was started for a refused request'
      const r = await t.bridge('/api/term/new', { folder: shop.path, agent: 'claude', mode: 'plan', model: 'sonnet', name: '--Login; label', prompt: 'look at $(HOME)' }); if (!r.tile) return 'it did not start: ' + JSON.stringify(r)
      const a = since.hive().find((x) => x.includes('spawn')); for (const w of ['--mode=plan', '--model=sonnet', '--name=Login label', '--prompt=look at $(HOME)']) if (!a.includes(w)) return `${w} is missing: ${a.join(' ')}`
      const two = await t.bridge('/api/term/new', { folder: shop.path, agent: 'claude', resume: past.sessions[0].id, prompt: 'not sent' }), b = since.hive().filter((x) => x.includes('spawn'))[1]
      if (!b?.includes('--resume=' + past.sessions[0].id) || b.some((x) => x.startsWith('--prompt'))) return 'going on with a past session was not asked for as it should'
      if ((await t.bridge('/api/term', { op: 'connect', tile: r.tile, to: two.tile })).error) return 'two sessions could not be connected'
      if (!(await t.bridge('/api/term', { op: 'connect', tile: r.tile, to: r.tile })).error) return 'a session was connected to itself'
      if ((await t.bridge('/api/term', { op: 'tool', tile: r.tile, tool: '@hivemind/code/files' })).error) return 'the files panel did not open'
      if (!(await t.bridge('/api/term', { op: 'tool', tile: r.tile, tool: '@hivemind/web/browser' })).error) return 'a panel that is not offered was opened'
      if (!since.hive().some((x) => x.includes('open-tool') && x.includes('--frame=frame-shop'))) return 'the panel was not opened in the folder of the session'
    } },
  { name: 'not work: a question is left to the normal answer',
    say: 'how many tickets are open in 8.7.10', form: F({ act: 'none' }), expect: { none: true }, check: (t, r, since) => noWrite(since) },
  { name: 'not work: the AI asks when something essential is missing',
    say: 'fix the thing', fixed: true, form: F({ ask: 'Which thing do you mean?' }), expect: { say: /Which thing/ } },
  { name: 'team: everyone in the Azure teams is known, no mail address is kept, and a team that cannot be read never shortens the list',
    run: async (t) => {
      const file = t.dir + '/ros-tok.json', was = [process.env.CORTEX_TFS_FILE, process.env.CORTEX_DIR], dir = t.dir + '/ros'; writeFileSync(file, '{"token":"pretend-token"}'); process.env.CORTEX_TFS_FILE = file; process.env.CORTEX_DIR = dir
      try {
        const tf = await import('../tfs.mjs'), ro = await import('../roster.mjs'); tf.tfsInit({ conn: async () => ({ tfs: { base: t.mock + '/Org/Proj/_workitems/edit/' } }) })
        let r = await ro.roster(true); if (!r.ok || r.teams.length !== 2 || ro.rosterPeople().length !== 3) return 'the teams are wrong: ' + JSON.stringify(r); const kept = readFileSync(dir + '/roster.json', 'utf8'); if (/@/.test(kept)) return 'a mail address was kept'
        tf.tfsInit({ conn: async () => ({ tfs: { base: t.mock.replace(/:\d+$/, ':1') + '/Org/Proj/_workitems/edit/' } }) }); r = await ro.roster(true); if (!r.error || r.teams.length !== 2 || readFileSync(dir + '/roster.json', 'utf8') !== kept) return 'the list was lost when Azure did not answer: ' + JSON.stringify(r)
      } finally { for (const [k, v] of [['CORTEX_TFS_FILE', was[0]], ['CORTEX_DIR', was[1]]]) if (v === undefined) delete process.env[k]; else process.env[k] = v }
    } },
  { name: 'ticket page: one field is changed at once, undone again, and sprints that differ only in their number are told apart',
    run: async (t, _r, since) => {
      const file = t.dir + '/tk-page.json', was = process.env.CORTEX_TFS_FILE; writeFileSync(file, '{"token":"pretend-token"}'); process.env.CORTEX_TFS_FILE = file
      try {
        const tf = await import('../tfs.mjs'); tf.tfsInit({ conn: async () => ({ tfs: { base: t.mock + '/Org/Proj/_workitems/edit/' } }) })
        const call = async (method, url, body, head = { 'x-lead-hub': '1' }) => { let out; await tf.tfsRoute({ method, url, headers: head, async *[Symbol.asyncIterator]() { if (body) yield JSON.stringify(body) } }, { setHeader() {} }, url.split('?')[0], (_r, code, v) => { out = { code, ...v } }); return out }, edit = (b, h) => call('POST', '/api/tfs/edit', b, h)
        if ((await edit({ id: '37101', ch: { state: 'Closed' } }, {})).code !== 403) return 'a page of another site could change a ticket'
        const c = await call('GET', '/api/tfs/choices?type=Bug'); if (c.states.join() !== 'New,Active,Resolved,Closed' || c.sprints.map((x) => x.path).join() !== 'Proj\\Sprint 42,Proj\\Sprint 43') return 'the choices are wrong: ' + JSON.stringify(c)
        const p = await call('GET', '/api/tfs/people?q=pankaj'); if (p.people?.[0]?.mail !== 'pankaj@example.test') return 'the person was not found: ' + JSON.stringify(p)
        const last = () => edited(since).at(-1)?.ops
        let r = await edit({ id: '37101', ch: { assign: 'Pankaj Bhanderi <pankaj@example.test>' } }); if (!r.ok || !r.undo || last()[0].value !== 'Pankaj Bhanderi <pankaj@example.test>' || last().length !== 1) return 'assigning did not change just that: ' + JSON.stringify([r, last()])
        r = await edit({ id: '37101', undo: true }); if (!r.ok || last()[0].path !== '/fields/System.AssignedTo' || last()[0].value !== '') return 'undo did not put nobody back: ' + JSON.stringify([r, last()]); if ((await edit({ id: '37101', undo: true })).ok) return 'undo worked twice'
        for (const sp of ['Sprint 43', 'Proj\\Sprint 43']) { r = await edit({ id: '37101', ch: { sprint: sp } }); if (!r.ok || last()[0].value !== 'Proj\\Sprint 43') return 'the sprint was mixed up: ' + JSON.stringify(r) }
        const n = edited(since).length; r = await edit({ id: '37101', ch: { state: 'Nonsense' } }); if (r.ok || !/has no state called/.test(r.error)) return 'a state that does not exist was taken'; r = await edit({ id: '37101', ch: { somethingElse: 'x' } }); if (r.ok) return 'an unknown field was taken'; if (edited(since).length !== n) return 'something was written although it was refused'
        r = await edit({ id: '37101', ch: { comment: 'Looks good' } }); if (!r.ok || r.undo) return 'a comment cannot be undone, and must not offer it'
      } finally { if (was === undefined) delete process.env.CORTEX_TFS_FILE; else process.env.CORTEX_TFS_FILE = was }
    } },
  { name: 'azure: with no review hub, pull requests are read straight from Azure DevOps with your token, and only read',
    run: async (t) => {
      const file = t.dir + '/az-direct.json', was = process.env.CORTEX_TFS_FILE; writeFileSync(file, '{"token":"pretend-token"}'); process.env.CORTEX_TFS_FILE = file
      try {
        const { tfsInit } = await import('../tfs.mjs'), az = await import('../azdirect.mjs'); let told = 0; tfsInit({ conn: async () => ({ tfs: { base: t.mock + '/Org/Proj/_workitems/edit/' } }) }); az.azInit({ changed: () => { told++ } })
        const c = await az.azCheck(); if (!c.ok || !/Signed in as Test Lead\. 3 open pull requests/.test(c.text)) return 'the check did not say who you are and what can be read: ' + JSON.stringify(c)
        let a = await az.azDirect(); if (!a.ok || a.me !== 'Test Lead' || a.drafts !== 1 || a.prs.length !== 2) return 'the list is not the two open pull requests and one draft: ' + JSON.stringify(a).slice(0, 300)
        for (let i = 0; i < 40 && !told; i++) await new Promise((r) => setTimeout(r, 50)); if (!told) return 'nothing more was read about the pull requests'
        a = await az.azDirect(); const p = a.prs.find((x) => x.id === 901), q = a.prs.find((x) => x.id === 903)
        if (!p || p.repo !== 'web shop' || p.source !== 'feature/x901' || p.author !== 'Jay Shah' || !p.isMyReview || p.myVote !== 0 || p.mergeStatus !== 'conflicts' || p.reviewers.length !== 2 || !p.reviewers[0].required) return 'pull request 901 is not as Azure gave it: ' + JSON.stringify(p)
        if (p.ci !== 'failed' || p.threads?.total !== 2 || p.threads.active !== 1 || p.threads.awaitingMe !== 1 || String(p.wi) !== '37101' || p.url !== t.mock + '/Org/Proj/_git/web%20shop/pullrequest/901') return 'its build, comments, ticket or link are wrong: ' + JSON.stringify(p)
        if (q.ci !== 'passed' || q.isMyReview || q.threads?.total !== 0) return 'pull request 903 is wrong: ' + JSON.stringify(q)
        const d = await az.azDirectDetail(p); if (d.description !== 'Fixes the cart total.' || d.threads.length !== 2 || !d.threads[0].open || d.threads[0].file !== 'src/cart/total.js' || d.threads[0].line !== 41 || d.threads[0].replies !== 1 || d.threads[0].last?.by !== 'Jay Shah') return 'the pull request in full is wrong: ' + JSON.stringify(d)
        writeFileSync(file, '{"token":"some-old-token"}'); az.azFresh(); const bad = await az.azCheck(), l = await az.azDirect(); if (bad.ok || !/refused the token/.test(bad.text) || l.ok || !/refused the token/.test(l.error)) return 'a token that is refused was not named as the reason: ' + JSON.stringify([bad, l]).slice(0, 300)
      } finally { if (was === undefined) delete process.env.CORTEX_TFS_FILE; else process.env.CORTEX_TFS_FILE = was }
    } },
  { name: 'reviews: Cortex reviews a pull request itself with only the Azure token, and posts only what you chose, once',
    run: async (t) => {
      const file = t.dir + '/az-review.json', keep = { f: process.env.CORTEX_TFS_FILE, d: process.env.CORTEX_DIR, r: process.env.CORTEX_REVIEW_FAKE }; writeFileSync(file, '{"token":"pretend-token"}'); mkdirSync(t.dir + '/own-review', { recursive: true })
      process.env.CORTEX_TFS_FILE = file; process.env.CORTEX_DIR = t.dir + '/own-review'
      process.env.CORTEX_REVIEW_FAKE = JSON.stringify({ summary: 'Rounds the total.', findings: [{ severity: 'BLOCKER', title: 'The total is rounded twice', file: 'src/cart/total.js', line: 2, failure: 'A total of 10.005 becomes 10.01 and then 10.', fix: 'Round once.' }, { severity: 'minor', title: 'A helper nobody uses is added', file: 'b/src/cart/util.js', line: 1, failure: 'Dead code.', fix: 'Remove it.' }, { severity: 'MAJOR', title: 'Something in a file this change does not touch', file: 'src/other.js', line: 9, failure: 'x', fix: 'y' }], suggestions: [{ kind: 'test', title: 'Add a test for totals with half cents', file: 'src/cart/total.js', line: 0, existing: '', detail: 'One case with 10.005.', effort: 'S' }], resolved: [] })
      try {
        const { tfsInit } = await import('../tfs.mjs'), az = await import('../azdirect.mjs'), rv = await import('../review.mjs'); tfsInit({ conn: async () => ({ tfs: { base: t.mock + '/Org/Proj/_workitems/edit/' } }) }); az.azFresh()
        const l = await az.azDirect(), p = l.prs?.find((x) => x.id === 901); if (!p) return 'the pull request was not listed: ' + JSON.stringify(l).slice(0, 200)
        rv.reviewInit({ find: async (id) => { const x = l.prs.find((y) => String(y.id) === String(id)); return x ? { p: x } : { why: 'not open' } } })
        const s = await rv.ownReview.start(901, 'full'); if (!s.ok) return 'it did not start: ' + JSON.stringify(s); const id = s.review.id
        let st; for (let i = 0; i < 80; i++) { st = await rv.ownReview.state(901, id); if (st.status !== 'running' && st.status !== 'queued') break; await new Promise((r) => setTimeout(r, 100)) }
        if (st.status !== 'done' || st.verdict !== 'CHANGES_REQUESTED' || st.counts.BLOCKER !== 1 || st.counts.MAJOR !== 1 || st.counts.MINOR !== 1) return 'the review did not finish as expected: ' + JSON.stringify(st)
        const rec = (await rv.reviewLoad()).list[0], wr = () => fetch(t.mock + '/Org/_apis/git/az-written', { headers: { authorization: 'Basic ' + Buffer.from(':pretend-token').toString('base64') } }).then((x) => x.json())
        if (rec.files.join() !== 'src/cart/total.js,src/cart/util.js' || !rec.left.includes('package-lock.json') || rec.lines.added !== 2 || rec.lines.removed !== 1) return 'the change was not read as it is: ' + JSON.stringify({ files: rec.files, left: rec.left, lines: rec.lines })
        if ((await rv.ownReview.state(903, id)).ok) return 'a review was shown for another pull request'
        await rv.ownReview.mark(901, id, 'f2', 'drop', 'Not a real problem'); await rv.ownReview.adopt(901, id, 's1'); await rv.ownReview.adopt(901, id, 's1')
        { const d0 = await rv.reviewDetail(l.prs.find((x) => x.id === 901)), f2 = d0.last.findings.find((f) => f.id === 'f2'), f1 = d0.last.findings.find((f) => f.id === 'f1'); if (f2?.why !== 'Not a real problem') return 'the reason a finding was dropped is not kept: ' + JSON.stringify(f2)
          if (!f1 || !(await rv.ownReview.edit(901, id, 'f1', { title: f1.title, failure: f1.failure, fix: f1.fix })).ok || (await rv.ownReview.edit(901, id, 'f1', { title: '' })).ok || !(await rv.reviewDetail(l.prs.find((x) => x.id === 901))).last.findings.find((f) => f.id === 'f1').edited) return 'editing a finding is wrong'
          { const ru = await rv.ownReview.rules(); if (ru.rules.on || ru.rules.recheck || !ru.rules.learn) return 'automatic reviews must be off until switched on: ' + JSON.stringify(ru.rules)
            if (!ru.drops.some((x) => x.fid === 'f2' && x.why === 'Not a real problem')) return 'a dropped finding is not kept to learn from: ' + JSON.stringify(ru.drops)
            const bad = await rv.ownReview.setRules({ from: 19, until: 9 }); if (bad.ok) return 'hours that end before they start were taken'
            const set = await rv.ownReview.setRules({ on: true, type: 'full', perDay: 9999, maxLines: -5, repos: ['shop'] }); if (!set.ok || !set.rules.on || set.rules.type !== 'full' || set.rules.perDay !== 200 || set.rules.maxLines !== 0 || !set.rules.since || set.rules.repos.join() !== 'shop') return 'the rules are saved wrong: ' + JSON.stringify(set.rules)
            const fg = await rv.ownReview.forget(id, 'f2'); if (!fg.ok || fg.drops.some((x) => x.fid === 'f2')) return 'a forgotten finding is still told to reviews'
            await rv.ownReview.setRules({ on: false, type: 'quick', repos: [] }) }
          if (!rv.reviewSize(l.prs.find((x) => x.id === 901))) { await rv.ownReview.changes(901); const z = rv.reviewSize(l.prs.find((x) => x.id === 901)); if (!z || z.files < 1 || z.add + z.del < 1) return 'the size of a pull request is not kept: ' + JSON.stringify(z) } }
        const pv = await rv.ownReview.preview(901, id), it = pv.plan?.items || []
        if (it.map((i) => i.key).join() !== 'f1,f3,c1' || !it[0].inline || it[1].inline || pv.plan.suggested !== -5 || pv.plan.me !== 'Test Lead' || !/Round once/.test(it[0].text)) return 'what would be posted is wrong: ' + JSON.stringify(pv).slice(0, 400)
        if ((await wr()).threads.length) return 'something was written to Azure before anything was posted'
        const po = await rv.ownReview.post(901, id, ['f1', 'f2', 'nope'], -5), w = await wr()
        if (!po.ok || po.results.map((x) => x.key + x.ok).join() !== 'f1true,votetrue' || w.threads.length !== 1 || w.threads[0].threadContext?.filePath !== '/src/cart/total.js' || w.threads[0].threadContext.rightFileStart.line !== 2 || w.votes.join() !== '-5') return 'posting did not write exactly the chosen finding and the vote: ' + JSON.stringify({ po, w }).slice(0, 500)
        const again = await rv.ownReview.post(901, id, ['f1'], null); if (again.ok || (await wr()).threads.length !== 1) return 'a finding was posted twice'
        // by hand: the change to read, a comment of your own on a line (a draft until posted), a reply and a resolve in a thread that is there
        const ch = await rv.ownReview.changes(901), tf = ch.files?.find((f) => f.path === 'src/cart/total.js'); if (!ch.ok || ch.files.length !== 2 || tf.added !== 1 || tf.removed !== 1 || !tf.lines.some((x) => x.t === '+' && x.n === 2 && /round\(round/.test(x.s)) || ch.files[1].kind !== 'added') return 'the change to read is wrong: ' + JSON.stringify(ch).slice(0, 400)
        const nt = await rv.ownReview.note(901, { file: 'src/cart/util.js', line: 1, text: 'Why is this exported?' }), n2 = await rv.ownReview.note(901, { text: 'A draft I take back.' }); if (!nt.ok || nt.rid !== id || (await wr()).threads.length !== 1) return 'a comment of your own was not kept as a draft: ' + JSON.stringify(nt)
        if (!(await rv.ownReview.unnote(901, id, n2.fid)).ok || (await rv.ownReview.unnote(901, id, 'f1')).ok) return 'taking back a draft is wrong'
        const p2 = await rv.ownReview.post(901, id, [nt.fid], null), w2 = await wr(); if (!p2.ok || w2.threads.length !== 2 || w2.threads[1].comments[0].content !== 'Why is this exported?' || w2.threads[1].threadContext?.filePath !== '/src/cart/util.js') return 'your own comment was not posted as written: ' + JSON.stringify(w2.threads[1])
        if (!(await rv.ownReview.reply(901, 1, 'Fixed in the next commit?')).ok || !(await rv.ownReview.resolve(901, 1, false)).ok || (await rv.ownReview.reply(901, 1, '')).ok) return 'replying and resolving did not work'
        const w3 = await wr(); if (w3.replies.join() !== 'Fixed in the next commit?' || w3.status.join() !== '2') return 'the thread was not written as asked: ' + JSON.stringify(w3)
        const m3 = await rv.ownReview.manual(903); if (!m3.ok || m3.rid === id || rv.reviewBrief(l.prs.find((x) => x.id === 903)) !== null) return 'a pull request with only your own notes shows as reviewed by AI'
        // managing it on Azure: what is read, and exactly what each press would write
        const mg = await import('../prmanage.mjs'); mg.manageInit({ find: async (id) => { const x = l.prs.find((y) => String(y.id) === String(id)); return x ? { p: x } : { why: 'not open' } } })
        const fa = await mg.prManage.facts(901); if (!fa.ok || fa.target !== 'master' || fa.commit !== 'c901' || fa.reviewers.length !== 0 || fa.workItems[0]?.id !== 37101 || !fa.workItems[0].title || fa.workItems[0].state !== 'Active') return 'the facts of a pull request are wrong: ' + JSON.stringify(fa).slice(0, 300)
        if (!(await mg.prManage.comment(901, { text: 'Please fix the rounding.' })).ok || (await mg.prManage.comment(901, { text: '' })).ok || !(await mg.prManage.comment(901, { text: 'Done now.', thread: 1 })).ok || (await mg.prManage.comment(901, { text: 'x y', thread: '1/../2' })).ok) return 'commenting or answering on the pull request'
        const pe = mg.prManage.people('ash'); if (pe.people.length !== 1 || pe.people[0].id !== 'asha-1') return 'people are not found by name: ' + JSON.stringify(pe)
        if (!(await mg.prManage.reviewer(901, { who: 'asha-1', required: true })).ok || !(await mg.prManage.reviewer(901, { who: 'asha-1', remove: true })).ok || (await mg.prManage.reviewer(901, { who: 'stranger-99' })).ok) return 'adding and removing a reviewer is wrong'
        if (!(await mg.prManage.workItem(901, { wi: 37102 })).ok || !(await mg.prManage.workItem(901, { wi: 37101, unlink: true })).ok || !(await mg.prManage.workItem(901, { wi: 37101 })).ok || (await mg.prManage.workItem(901, { wi: 0 })).ok) return 'linking a ticket is wrong'
        const wrongTarget = await mg.prManage.complete(901, { target: 'develop', way: 'squash' }); if (wrongTarget.ok || !/master/.test(wrongTarget.why)) return 'a merge into a branch the screen did not show was not refused: ' + JSON.stringify(wrongTarget)
        const moved = await mg.prManage.complete(901, { target: 'master', way: 'squash', commit: 'c900' }); if (moved.ok || !/New commits/.test(moved.why)) return 'a merge of commits the screen did not show was not refused: ' + JSON.stringify(moved)
        if ((await wr()).patches.length) return 'a refused merge still wrote to Azure'
        const merged = await mg.prManage.complete(901, { target: 'master', way: 'squash', commit: 'c901', message: 'Merged PR 901' }); if (!merged.ok) return 'a merge that was confirmed did not go through: ' + JSON.stringify(merged)
        if (!(await mg.prManage.auto(901, { way: 'squash', deleteSource: true })).ok || !(await mg.prManage.auto(901, { on: false })).ok || !(await mg.prManage.abandon(901)).ok) return 'auto-complete or abandon did not work'
        if (fa.commits?.[0]?.id !== 'c901abcd' || fa.commits[0].text !== 'Fix the cart total' || fa.commits[0].by !== 'Jay Shah') return 'the commits of a pull request are wrong: ' + JSON.stringify(fa.commits)
        const ow = await mg.prManage.owners(901, ['src/cart/total.js', 'src/new.js', 'src/cart/total.js']); if (!ow.ok || ow.files.length !== 2 || ow.files[0].people[0]?.name !== 'Asha Rao' || ow.files[0].people[0].n !== 2 || ow.files[1].people.length || ow.people[0]?.name !== 'Asha Rao' || ow.people[0].id !== 'asha-1' || ow.people[1]?.id !== 'jay-1') return 'who knows the files is wrong: ' + JSON.stringify(ow).slice(0, 300)
        const cf = await mg.prManage.commitFiles(901); if (!cf.ok || cf.commits.length !== 1 || cf.commits[0].id !== 'c901abcd' || cf.commits[0].paths.join() !== 'src/cart/total.js') return 'the files of each commit are wrong: ' + JSON.stringify(cf)
        const dr = mg.prManage.drafts(); if (dr.drafts.length !== 1 || dr.drafts[0].id !== 902 || !dr.drafts[0].url) return 'the drafts are not listed: ' + JSON.stringify(dr)
        const ap = await mg.prManage.approve([903, 'x', 903]); if (!ap.ok || ap.results.length !== 1 || !ap.results[0].ok) return 'approving several is wrong: ' + JSON.stringify(ap)
        const w4 = await wr(); if (w4.people.join('|') !== 'PUT {"vote":0,"isRequired":true}|DELETE ' || w4.approved.join() !== '10') return 'reviewers were not written as asked: ' + JSON.stringify(w4.people)
        if (w4.wi.length !== 2 || w4.wi[0].id !== '37102' || w4.wi[0].ops[0].value.url !== 'vstfs:///Git/PullRequestId/pid-1%2Fr9%2F901' || w4.wi[0].type !== 'application/json-patch+json' || w4.wi[1].ops[0].path !== '/relations/1') return 'the ticket links were not written as asked: ' + JSON.stringify(w4.wi)
        if (w4.patches.length !== 4 || w4.patches[0].status !== 'completed' || w4.patches[0].lastMergeSourceCommit.commitId !== 'c901' || w4.patches[0].completionOptions.mergeStrategy !== 'squash' || w4.patches[0].completionOptions.deleteSourceBranch || w4.patches[0].completionOptions.mergeCommitMessage !== 'Merged PR 901' || w4.patches[1].autoCompleteSetBy.id !== 'me-1' || !w4.patches[1].completionOptions.deleteSourceBranch || !/^0000/.test(w4.patches[2].autoCompleteSetBy.id) || w4.patches[3].status !== 'abandoned') return 'the pull request was not changed as asked: ' + JSON.stringify(w4.patches)
        const np = (await wr()).patches.length; if (!(await mg.prManage.describe(901, { text: 'New words' })).ok || (await wr()).patches[np]?.description !== 'New words' || (await mg.prManage.describe(901, {})).ok) return 'changing the description is wrong'
        const nv = (await wr()).votes.length; if (!(await mg.prManage.vote(901, { vote: -5 })).ok || (await wr()).votes[nv] !== -5 || (await mg.prManage.vote(901, { vote: 7 })).ok) return 'giving one vote is wrong'
        // several at once, review on every push, and the cross-stack check
        const bk = await rv.ownReview.bulk([901, 903, 'x']); if (!bk.ok || bk.started !== 1 || bk.current !== 1) return 'a bulk review does not skip what is already reviewed: ' + JSON.stringify(bk)
        for (let i = 0; i < 80 && rv.reviewBrief(l.prs.find((x) => x.id === 903))?.active; i++) await new Promise((r) => setTimeout(r, 100))
        // the pretend server gives both pull requests the same newest commit
        const p3 = l.prs.find((x) => x.id === 903); p3.commit = 'c901'; const b3 = rv.reviewBrief(p3); if (!b3?.last || b3.active || b3.stale) return 'the bulk review did not finish: ' + JSON.stringify(b3)
        if (!(await rv.ownReview.auto(903, true)).ok || !rv.reviewBrief(p3).auto) return 'review on every push was not switched on'
        await rv.reviewTick(l.prs); if (rv.reviewBrief(p3).active) return 'a pull request without new commits was reviewed again'
        p3.commit = 'c903b'; if (!rv.reviewBrief(p3).stale) return 'new commits are not noticed'; await rv.reviewTick(l.prs); if (rv.reviewBrief(p3).active?.mode !== 'recheck') return 'a push did not start a recheck: ' + JSON.stringify(rv.reviewBrief(p3))
        for (let i = 0; i < 80 && rv.reviewBrief(p3)?.active; i++) await new Promise((r) => setTimeout(r, 100)); p3.commit = 'c901'
        process.env.CORTEX_CROSS_FAKE = JSON.stringify({ summary: 'They fit, apart from one field.', fits: false, issues: [{ severity: 'major', title: 'total is sent as text', front: 'src/cart/total.js:2', back: '', detail: 'Send a number.' }, { title: '' }], contract: ['GET /cart: nothing → { total }'] })
        try {
          if ((await rv.ownReview.cross([901])).ok) return 'a cross-stack check of one pull request was accepted'
          const cs = await rv.ownReview.cross([903, 901]); if (!cs.ok) return 'the cross-stack check did not start: ' + JSON.stringify(cs)
          let cg; for (let i = 0; i < 80; i++) { cg = (await rv.ownReview.crossGet([901, 903])).check; if (cg?.status !== 'running') break; await new Promise((r) => setTimeout(r, 100)) }
          if (cg?.status !== 'done' || cg.fits || cg.issues.length !== 1 || cg.issues[0].severity !== 'MAJOR' || cg.contract.length !== 1) return 'the cross-stack check came back wrong: ' + JSON.stringify(cg)
        } finally { delete process.env.CORTEX_CROSS_FAKE }
        const d = await rv.reviewDetail(p); if (!d.last.findings.find((f) => f.id === 'f1')?.posted || d.last.findings.find((f) => f.id === 'f2')?.state !== 'drop' || d.last.verdict !== 'CHANGES_REQUESTED') return 'the review does not show what was posted and dropped: ' + JSON.stringify(d).slice(0, 300)
      } finally { for (const [k, v] of [['CORTEX_TFS_FILE', keep.f], ['CORTEX_DIR', keep.d], ['CORTEX_REVIEW_FAKE', keep.r]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v } }
    } },
  { name: 'correct: the spelling of what is typed is asked for only by Cortex itself, never by a web page', async run(t) {
      const r = await t.bridge('/api/fix', { text: 'chekc it now' }); if (!r.ok || r.text !== 'chekc it now') return 'no answer: ' + JSON.stringify(r)
      if ((await fetch(t.url + '/api/fix', { method: 'POST', body: '{}' })).status !== 403) return 'a web page could ask it' } },
  { name: 'one way in: a request for the screen that reaches the planner is handed to screen control, and no job is made',
    say: 'open the downloads page in the browser and scroll to the end', fixed: true, form: F({ act: 'none', screen: 'open the downloads page in the browser and scroll to the end' }), expect: { say: /Doing that on your screen/ },
    async check(t, r) { const d = await fetch(t.url + '/api/drive').then((x) => x.json()); await t.bridge('/api/drive', { do: 'stop' }); const e = await fetch(t.url + '/api/drive').then((x) => x.json()); if (r.job || !r.screen || d.task !== 'open the downloads page in the browser and scroll to the end') return 'it did not reach screen control: ' + JSON.stringify({ r, task: d.task }).slice(0, 300); if (e.phase === 'waiting' || e.phase === 'running') return 'it could not be stopped again' } },
]

// The saved checks for the works (lead-hub/works). Each case is a story: an item is added, started, and a pretend worker
// writes evidence files the way a Claude terminal would. Everything runs on the throwaway project of test/run.mjs.
//   node test/run.mjs works      only these
// To add a case: { name: 'works: ...', run(t, since) } returning a sentence when something is wrong.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
const { judge, read } = await import('../works/gate.mjs'), { PLAYBOOKS, problems, repoOf, REPOS } = await import('../works/pack.mjs'), { isList, route, split } = await import('../works/route.mjs')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const W = (t, b) => t.bridge('/api/works', b), item = async (t, id) => (await t.get('/api/works?id=' + id)).item
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' }).toString()
/** Add an item, start it, and wait until its folder and playbook file are there. */
async function begin(t, text, extra) {
  const a = await W(t, { do: 'add', text, ...extra }); if (!a.ok) throw new Error('add: ' + a.why)
  const s = await W(t, { do: 'start', id: a.item.id }); if (!s.ok) throw new Error('start: ' + s.why)
  for (let i = 0; i < 100; i++) { await sleep(200); const x = await item(t, a.item.id), j = (await t.state()).find((q) => q.id === x.job); if (x.dir && j?.state === 'active') return x; if (j?.steps.some((q) => q.state === 'failed')) throw new Error('a step failed: ' + JSON.stringify(j.steps)) }
  throw new Error('the item did not start in 20 s')
}
/** The pretend worker writes one evidence file. */
const write = (x, step, text) => { mkdirSync(path.join(x.dir, 'steps'), { recursive: true }); writeFileSync(path.join(x.dir, 'steps', step + '.md'), text) }
const ev = (x, step, o = {}) => { const s = PLAYBOOKS[x.kind].steps.find((q) => q.id === step); return `result: pass\nprinciples: ${o.principles ?? s.principles[0]}\n${s.needs.filter((n) => !(o.without || []).includes(n)).map((n) => `${n}: checked in src/login.js line 42, see the real output of the run`).join('\n')}\n${s === PLAYBOOKS[x.kind].steps.at(-1) && !o.noHouse ? 'House rules: labels-in-one-place is kept, the text is only in README.md\n' : ''}` }
/** Wait until a step of the item reaches a state. */
async function until(t, id, step, want) { let x; for (let i = 0; i < 40; i++) { await sleep(150); x = await item(t, id); const s = x.steps.find((q) => q.id === step); if (s.state === want) return { x, s } } const s = x.steps.find((q) => q.id === step); throw new Error(`step ${step}: expected ${want}, it is ${s.state} (${s.note})`) }
const sends = (since) => since.hive().filter((a) => a.includes('send')).map((a) => a.at(-1))

export default [
  { name: 'works: the pack is sound, and every playbook names only principles that exist',
    async run(t) {
      const p = problems(); if (p.length) return p.join('; ')
      const a = await t.get('/api/works?about=1'); if (a.principles.length < 20 || a.playbooks.length < 6) return `the screen gets ${a.principles.length} principles and ${a.playbooks.length} playbooks`
      if (repoOf('other-project') || !a.repos.some((r) => r.name === 'shop' && r.principles[0].stages.join() === 'fix,review' && r.never.length === 1)) return 'the project profile was not read: ' + JSON.stringify(a.repos.map((r) => r.name))
      for (const r of REPOS) if (!r.principles.length) return r.name + ' has no principle'
      if (a.problems.length) return 'the bridge reports problems: ' + a.problems.join('; ')
    } },
  { name: 'works: the words choose the playbook, by rules alone',
    async run() {
      const want = { 'login button not working on safari': 'bug', 'captcha is not showing after 2 faild login': 'bug', 'why does the grid reload twice': 'look', 'add dark mode to report page': 'improvement', 'FE-25 mailto link rejected by url rule': 'bug', 'pasted html can run script, xss in editor': 'security', 'refactor the url helper': 'refactor', 'review pr 831': 'review', 'ticket list is very slow to open': 'performance', 'check where we use the old date picker': 'look', 'fix review screen crash': 'bug', 'the save button stays grey after editing a note': 'bug', 'captcha should be required after 2 failed logins': 'bug', 'export the grid to csv with a new button': 'improvement', 'upgrade vite to version 7 in shop': 'task', 'set up eslint in api': 'task', 'update dependencies in shop': 'task', 'write unit tests for the url helper': 'tests', 'write tests for the xss sanitizer': 'tests', 'add e2e for the login flow': 'tests', 'document how the renewal flow works': 'docs', 'update the readme with the new setup steps': 'docs', 'the tests fail on master': 'bug', 'add a copy button next to the ticket id': 'improvement' }
      for (const [s, k] of Object.entries(want)) if (route(s).kind !== k) return `"${s}" went to ${route(s).kind}, expected ${k}`
      if (route('make the header taller', 'Bug').kind !== 'bug') return 'a Bug ticket was not taken as a bug'
      const l = split('Findings\n1. First finding in the editor\n- second one about login\nFE-12 third one about csv export\nnot an entry\n#4521 fourth, the grid is slow')
      if (l.length !== 4) return 'a pasted list gave ' + JSON.stringify(l)
    } },
  { name: 'works: the gate refuses evidence that is thin, and says why',
    async run() {
      const rv = PLAYBOOKS.bug.steps.find((x) => x.id === 'review'), none = judge(rv, 'result: pass\nprinciples: ' + rv.principles[0] + '\n' + rv.needs.map((n) => n + ': ' + (/^left for/i.test(n) ? 'Nothing' : 'read every changed line, no leftovers')).join('\n') + '\n')
      if (none.state !== 'done') return '"Left for you: Nothing" was refused: ' + none.note
      const s = PLAYBOOKS.bug.steps.find((x) => x.id === 'cause'), ok = 'result: pass\nprinciples: fix-root-causes\nCause: src/login.js:42 compares with > instead of >=\nHow I know: logged the count, 3 attempts and the branch was not taken\n'
      if (judge(s, ok, null, true).state !== 'done') return 'good evidence was refused: ' + judge(s, ok, null, true).note
      const bad = [['Cause: x\nHow I know: y', /result/], ['result: pass\nprinciples: fix-root-causes\nCause: src/login.js:42 is wrong here', /How I know/], ['result: pass\nCause: src/login.js:42 is wrong\nHow I know: I logged the real value', /principle/], ['result: pass\nprinciples: smallest-change\nCause: src/login.js:42 is wrong\nHow I know: I logged the real value', /principle/], ['result: skip\nIt did not seem needed for this one.', /cannot be skipped/], ['result: done\nCause: a\nHow I know: b', /not known/]]
      for (const [text, re] of bad) { const v = judge(s, text, null, true); if (v.state !== 'rejected' || !re.test(v.note)) return `expected a refusal like ${re} for ${JSON.stringify(text.slice(0, 40))}, got ${v.state}: ${v.note}` }
      const md = read('result: pass\nprinciples: a\n\n## Cause\nline one\nline two\n\n**How I know:** the log', ['Cause', 'How I know']); if (!/line two/.test(md.found.Cause) || !/the log/.test(md.found['How I know'])) return 'headings written as markdown were not read: ' + JSON.stringify(md.found)
      const fix = PLAYBOOKS.bug.steps.find((x) => x.id === 'fix'), fe = 'result: pass\nprinciples: smallest-change\nChanged: src/login.js, the comparison\nWhy this size: one character is the whole fault\n'
      if (!/no changed file/.test(judge(fix, fe, { files: [], pushed: false }, true).note)) return 'a fix with no changed file was accepted'
      if (!/pushed/.test(judge(fix, fe, { files: ['a.js'], pushed: true }, true).note)) return 'a pushed branch was accepted'
      const ts = PLAYBOOKS.bug.steps.find((x) => x.id === 'tests'), te = 'result: pass\nprinciples: test-behavior-not-implementation\nTest: tests/login.spec.js "locks after three"\nFails without the fix: expected 3 to be locked, got open\n'
      if (!/no changed test file/.test(judge(ts, te, { files: ['src/login.js'], pushed: false }, true).note)) return 'a test step with no test file was accepted'
      if (judge(ts, te, { files: ['src/login.js', 'tests/login.spec.js'], pushed: false }, true).state !== 'done') return 'a test step with a test file was refused'
    } },
  { name: 'works: adding an item opens nothing; it waits with its playbook and project worked out',
    async run(t, since) {
      const a = await W(t, { do: 'add', text: 'the login label is wrong in shop, it says Sing in' })
      if (!a.ok || a.item.state !== 'new' || a.item.kind !== 'bug' || a.item.project !== 'shop') return 'got ' + JSON.stringify({ ...a.item, steps: undefined })
      if (a.item.steps.map((s) => s.id).join() !== 'understand,reproduce,cause,fix,prove,tests,review') return 'steps: ' + a.item.steps.map((s) => s.id)
      if (since.hive().some((x) => x.includes('spawn')) || (await t.state()).length) return 'something started before Start'
      const list = (await t.get('/api/works')).items; if (list[0].stage !== 'intake' || 'evidence' in list[0].steps[0]) return 'the list entry is wrong: ' + JSON.stringify(list[0]).slice(0, 200)
      const s = await W(t, { do: 'set', id: a.item.id, kind: 'improvement' }); if (s.item.kind !== 'improvement' || s.item.steps[1].id !== 'shape') return 'the playbook could not be changed before starting'
      if ((await W(t, { do: 'add', text: 'short' })).ok) return 'an empty item was taken'
      const n = await W(t, { do: 'add', text: 'the export button does nothing at all' }); if (n.item.project !== '') return 'a project was guessed'; const st = await W(t, { do: 'start', id: n.item.id }); if (st.ok || !/project/i.test(st.why)) return 'it started without a project: ' + JSON.stringify(st)
    } },
  { name: 'works: a bug goes from start to ready, each step only on accepted evidence',
    async run(t, since) {
      const x = await begin(t, 'the login label is wrong in shop, it says Sing in'), id = x.id
      if (!x.own || !x.folder.startsWith(path.join(t.dir, 'work', 'shop')) || !/^works\//.test(x.branch)) return 'it did not get its own folder and branch: ' + x.folder + ' ' + x.branch
      const brief = readFileSync(path.join(x.dir, 'brief.md'), 'utf8')
      for (const w of ['### fix-root-causes', '### show-it-failing-first', 'steps/reproduce.md', 'use the "bugfix" skill', 'Do not push', 'log.tsv']) if (!brief.includes(w)) return 'the playbook file lacks: ' + w
      for (const w of ['## This project: The pretend shop', 'Never edit the price list by hand', 'House rules for this step: labels-in-one-place', '### labels-in-one-place', 'From: README.md']) if (!brief.includes(w)) return 'the playbook file lacks the project\'s own rules: ' + w
      if (brief.includes('playwright-verify') || brief.includes('### explain-the-number')) return 'the playbook file names a skill that is not installed, or a principle this playbook does not use'
      const sp = since.hive().find((a) => a.includes('spawn')), pr = sp?.find((q) => q.startsWith('--prompt=')) || ''; if (!pr.includes(path.join(x.dir, 'brief.md')) || !pr.includes(x.folder)) return 'the terminal was not pointed at the playbook file: ' + pr.slice(0, 300)
      if (git(x.folder, 'status', '--porcelain').trim()) return 'the playbook folder shows up in git status'
      write(x, 'understand', ev(x, 'understand')); await until(t, id, 'understand', 'done')
      if ((await item(t, id)).stage !== 'reproduce') return 'the item did not move to the reproduce column'
      write(x, 'reproduce', ev(x, 'reproduce', { without: ['Output'] })); const r = await until(t, id, 'reproduce', 'rejected'); if (!/Output/.test(r.s.note)) return 'the refusal does not name the missing part: ' + r.s.note
      for (let i = 0; i < 20 && !sends(since).some((m) => /did not accept.*reproduce.*Output/.test(m)); i++) await sleep(150)
      if (!sends(since).some((m) => /did not accept.*reproduce.*Output/.test(m))) return 'the worker was not told why: ' + JSON.stringify(sends(since))
      write(x, 'reproduce', ev(x, 'reproduce')); await until(t, id, 'reproduce', 'done')
      // a later step written too early waits, it is not judged
      write(x, 'fix', ev(x, 'fix')); await until(t, id, 'fix', 'waiting')
      write(x, 'cause', ev(x, 'cause')); await until(t, id, 'cause', 'done')
      const f = await until(t, id, 'fix', 'rejected'); if (!/no changed file/.test(f.s.note)) return 'a fix without a changed file: ' + f.s.note
      // the worker really changes a file and commits: the same evidence is now accepted, without rewriting it
      writeFileSync(path.join(x.folder, 'README.md'), 'shop\nSign in\n'); git(x.folder, 'commit', '-qam', 'fix the label')
      const fx = await until(t, id, 'fix', 'done'); if (fx.x.git.files !== 1 || fx.x.git.commits !== 1 || fx.x.git.pushed) return 'git facts: ' + JSON.stringify(fx.x.git)
      write(x, 'prove', ev(x, 'prove')); await until(t, id, 'prove', 'done')
      write(x, 'tests', 'result: skip\nThis throwaway project has no test runner at all.\n'); await until(t, id, 'tests', 'skipped')
      if ((await item(t, id)).state !== 'working') return 'it was ready before the last step'
      if ((await W(t, { do: 'accept', id })).ok) return 'it could be accepted before it was ready'
      writeFileSync(path.join(x.dir, 'log.tsv'), 'time\tstep\tdecision\treason\tevidence\tresult\n10:02\tcause\tThe label text is the fault, not the layout\tThe layout renders the same with any text\tREADME.md line 2\tconfirmed\n')
      write(x, 'review', ev(x, 'review', { noHouse: true })); const hr = await until(t, id, 'review', 'rejected'); if (!/House rules/.test(hr.s.note)) return 'a review that skips the house rules: ' + hr.s.note
      write(x, 'review', ev(x, 'review', { principles: 'propose-first-outside, minimize-reader-load' })); await until(t, id, 'review', 'done')
      const fs2 = (await item(t, id)).steps.find((q) => q.id === 'fix'); if (fs2.house?.join() !== 'labels-in-one-place' || (await item(t, id)).repo !== 'shop') return 'the item does not carry the project\'s rules: ' + JSON.stringify(fs2.house)
      const done = await item(t, id); if (done.state !== 'ready' || done.stage !== 'ready') return 'not ready: ' + done.state
      if (done.log.length !== 1 || !/label text/.test(done.log[0].decision)) return 'the decision log was not read: ' + JSON.stringify(done.log)
      if (!/Sign|login/.test(done.steps[0].evidence) || done.steps.at(-1).named.join() !== 'minimize-reader-load,propose-first-outside' && done.steps.at(-1).named.join() !== 'propose-first-outside,minimize-reader-load') return 'the evidence or the named principles were not kept: ' + JSON.stringify(done.steps.at(-1).named)
      if (git(t.dir + '/origin.git', 'branch', '--list', 'works/*').trim()) return 'the branch reached the shared copy'
      const acc = await W(t, { do: 'accept', id }); if (!acc.ok || acc.item.state !== 'done') return 'accept failed'
    } },
  { name: 'works: a pushed branch, a skipped must-step and a blocked step are all caught',
    async run(t) {
      const x = await begin(t, 'the footer year is wrong in shop'), id = x.id
      write(x, 'understand', 'result: skip\nI already know this code well enough.\n'); const u = await until(t, id, 'understand', 'rejected'); if (!/cannot be skipped/.test(u.s.note)) return u.s.note
      write(x, 'understand', ev(x, 'understand')); await until(t, id, 'understand', 'done')
      write(x, 'reproduce', 'result: blocked\nThe year only shows wrong on the QA server. I need a local way to set the server date.\n'); await until(t, id, 'reproduce', 'blocked')
      for (let n = 0; n < 10 && (await item(t, id)).state !== 'blocked'; n++) await sleep(200) // the step is marked first, the item at the end of the same look
      if ((await item(t, id)).state !== 'blocked') return 'the item does not say it needs the lead'
      write(x, 'reproduce', ev(x, 'reproduce')); await until(t, id, 'reproduce', 'done'); if ((await item(t, id)).state !== 'working') return 'it stayed blocked'
      write(x, 'cause', ev(x, 'cause')); await until(t, id, 'cause', 'done')
      writeFileSync(path.join(x.folder, 'README.md'), 'shop 2026\n'); git(x.folder, 'commit', '-qam', 'year'); git(x.folder, 'push', '-q', 'origin', x.branch)
      write(x, 'fix', ev(x, 'fix')); const f = await until(t, id, 'fix', 'rejected'); if (!/pushed/.test(f.s.note) || !f.x.git.pushed) return 'a pushed branch was not caught: ' + f.s.note
      git(x.folder, 'push', '-q', 'origin', '--delete', x.branch)
    } },
  { name: 'works: a question is looked into without a folder, and leaves the project clean',
    async run(t, since) {
      const x = await begin(t, 'why does shop show the readme twice')
      if (x.kind !== 'look' || x.own || x.folder !== t.shop) return `kind ${x.kind}, own ${x.own}, folder ${x.folder}`
      if (existsSync(path.join(t.dir, 'work', 'shop')) && (await t.state())[0].steps.some((s) => s.kind === 'folder')) return 'a folder was made for a question'
      if (git(t.shop, 'status', '--porcelain').trim()) return 'the lead\'s own folder shows changes: ' + git(t.shop, 'status', '--porcelain')
      const brief = readFileSync(path.join(x.dir, 'brief.md'), 'utf8'); if (!brief.includes('Do not change any file of the project')) return 'the worker is not told to leave the files alone'
      if (!since.hive().some((a) => a.includes('frame') && a.includes('add') && a.includes('--folder=' + t.shop))) return 'the terminal did not open in the project folder'
      write(x, 'trace', ev(x, 'trace')); write(x, 'answer', ev(x, 'answer')); await until(t, x.id, 'answer', 'done')
      const d = await item(t, x.id); if (d.state !== 'ready' || d.git) return 'state ' + d.state
      const back = await W(t, { do: 'reopen', id: x.id }); if (!back.ok) return 'reopen: ' + back.why; await sleep(900)
      if ((await item(t, x.id)).state !== 'working') return 'sent back, but the old evidence made it ready again'
      await sleep(30); write(x, 'answer', ev(x, 'answer') + 'More: checked the second render path too.\n'); await until(t, x.id, 'answer', 'done'); if ((await item(t, x.id)).state !== 'ready') return 'new evidence after sending back did not make it ready'
    } },
  { name: 'works: the same words twice in a row are one item, and a terminal stuck on a question is shown as asking',
    async run(t) {
      const a = await W(t, { do: 'add', text: 'the cart badge shows the wrong count after removing an item', project: 'shop' }), b = await W(t, { do: 'add', text: 'the cart badge shows the wrong count after removing an item', project: 'shop' })
      if (!a.ok || !b.ok || a.item.id !== b.item.id) return 'the same words made two items: ' + a.item?.id + ' ' + b.item?.id
      const s = await W(t, { do: 'start', id: a.item.id }); if (!s.ok) return 'it did not start: ' + s.why
      let x; for (let n = 0; n < 60; n++) { x = await item(t, a.item.id); if (x.tile && x.dir) break; await sleep(300) } if (!x.tile) return 'no terminal'
      const dir = path.join(path.dirname(process.env.CORTEX_WORKS_REPOS), 'hive-sessions'), f = path.join(dir, Buffer.from('hm:' + x.tile).toString('base64url') + '.json'); mkdirSync(dir, { recursive: true })
      writeFileSync(f, JSON.stringify({ env: { SECRET: 'never-read' }, replay: '\u001b[38;2;255;193;7m──────\r\n\u001b[0m  3 new MCP servers found in this project\r\n  Select any you wish to enable.\r\n  ❯ [✔] playwright\r\nEnable selected\r\n  space to select · esc to reject all\r\n' }))
      for (let n = 0; n < 30; n++) { x = await item(t, a.item.id); if (x.asks) break; await sleep(300) }
      if (!/MCP servers found/.test(x.asks || '')) return 'a terminal stuck on a question was not noticed: ' + JSON.stringify(x.asks)
      if (/never-read/.test(JSON.stringify(x))) return 'the environment block leaked'
      writeFileSync(f, JSON.stringify({ replay: '● Reading brief.md\r\n● Looking at the cart badge\r\n' }))
      for (let n = 0; n < 30; n++) { x = await item(t, a.item.id); if (!x.asks) break; await sleep(300) }
      if (x.asks) return 'it still says asking after the question was answered'
      await W(t, { do: 'drop', id: a.item.id })
    } },
  { name: 'works: a pasted list becomes one item per entry, each with its own playbook',
    async run(t) {
      const r = await W(t, { do: 'import', project: 'shop', text: 'Security review\nFE-01 Script in a quoted reply runs (xss)\nFE-33 CSV export is slow for large lists\n3. Add a copy button to the address field\n' })
      if (!r.ok || r.made.length !== 3) return 'made ' + JSON.stringify(r)
      const l = (await t.get('/api/works')).items; if (l.map((i) => i.kind).join() !== 'security,performance,improvement' || l.some((i) => i.project !== 'shop' || i.state !== 'new' || i.from !== 'list')) return 'items: ' + JSON.stringify(l.map((i) => [i.kind, i.project, i.state, i.title]))
      if ((await W(t, { do: 'import', text: 'just a sentence without any list' })).ok) return 'a sentence was taken as a list'
    } },
  { name: 'works: a long pasted prompt with bullets is one item, and one item can be about several projects',
    async run(t) {
      const prompt = '# Analyze the renewal flow end to end\n\nLook at how a renewal is saved, in shop and in api.\n\n## What to check\n' + Array.from({ length: 43 }, (_, n) => `- Check point ${n + 1}: follow the cost field from the form to the stored value and say where it can become zero`).join('\n') + '\n\nReport what you find for each project.\n' + 'More context for the reader. '.repeat(160)
      if (isList(prompt)) return 'a prompt with paragraphs and bullets was taken as a list'
      if (!isList('Security review\nFE-01 Script in a quoted reply runs (xss)\nFE-33 CSV export is slow for large lists\n3. Add a copy button to the address field')) return 'a plain list was not taken as a list'
      if (isList('- only one entry in this text here')) return 'one entry was taken as a list'
      const before = (await t.get('/api/works')).items.length, a = await W(t, { do: 'add', text: prompt })
      if (!a.ok || (await t.get('/api/works')).items.length !== before + 1) return 'it did not become exactly one item'
      if (a.item.text.length < 9000 || !a.item.text.includes('Check point 43')) return 'the words were cut: ' + a.item.text.length
      if (a.item.title !== 'Analyze the renewal flow end to end') return 'title: ' + a.item.title
      if (a.item.kind !== 'look') return 'a brief that opens with "Analyze" was taken as ' + a.item.kind
      if (route('# Fix the renewal form\n\nThe cost is missing.\n- it resets to zero\n- it fails on save').kind !== 'bug') return 'a brief that opens with "Fix" is no longer a bug'
      if (a.item.project !== 'shop' || (a.item.also || []).join() !== 'api') return 'projects from the words: ' + a.item.project + ' + ' + JSON.stringify(a.item.also)
      const none = await W(t, { do: 'set', id: a.item.id, also: [] }); if ((none.item.also || []).length) return 'the other project could not be taken off'
      const two = await W(t, { do: 'set', id: a.item.id, also: ['api', 'shop', 'nowhere', 'api'] }); if (two.item.also.join() !== 'api') return 'also: ' + JSON.stringify(two.item.also)
      const sw = await W(t, { do: 'set', id: a.item.id, project: 'api' }); if (sw.item.project !== 'api' || sw.item.also.length) return 'the main project stayed among the others'
      await W(t, { do: 'drop', id: a.item.id })
      const x = await begin(t, 'why does the renewal cost become zero between the form and the stored value', { project: 'shop', also: ['api'] })
      const brief = readFileSync(path.join(x.dir, 'brief.md'), 'utf8')
      if (x.folder !== t.shop || !brief.includes(path.join(t.dir, 'roots', 'api')) || !brief.includes('Change nothing in any of them') || !brief.includes('which project each finding is from')) return 'the worker is not told about the other project: ' + brief.slice(0, 300)
      if (git(path.join(t.dir, 'roots', 'api'), 'status', '--porcelain').trim()) return 'the other project was touched'
      await W(t, { do: 'drop', id: x.id })
    } },
  { name: 'works: one item changes two projects, each on the same branch in its own folder, by the rules of both',
    async run(t) {
      const st = await t.get('/api/works'), pl = st.places || []
      if (pl.map((p) => p.name).join() !== 'api,shop' || !pl.every((p) => p.rules && p.copies === 1 && p.dir)) return 'the list of places: ' + JSON.stringify(pl)
      const rt = await W(t, { do: 'route', text: 'upgrade the label helper in api and in shop.' }); if (rt.kind !== 'task' || rt.named.join() !== 'api,shop') return 'route: ' + JSON.stringify(rt)
      const a = await W(t, { do: 'add', text: 'the price label is wrong on the shop page and in the answer of the api', project: 'shop', edits: ['api'] })
      if (a.item.project !== 'shop' || a.item.edits.join() !== 'api' || a.item.also.length) return 'projects: ' + JSON.stringify([a.item.project, a.item.edits, a.item.also])
      const r1 = await W(t, { do: 'set', id: a.item.id, also: ['api'] }); if (r1.item.edits.length || r1.item.also.join() !== 'api') return 'a project set to read only is still changed: ' + JSON.stringify([r1.item.edits, r1.item.also])
      const r2 = await W(t, { do: 'set', id: a.item.id, project: 'api', edits: ['shop'], also: [] }); if (r2.item.project !== 'api' || r2.item.edits.join() !== 'shop' || r2.item.also.length) return 'the projects could not be set in one go: ' + JSON.stringify([r2.item.project, r2.item.edits, r2.item.also])
      const r3 = await W(t, { do: 'set', id: a.item.id, project: '' }); if (r3.item.project || r3.item.edits.length) return 'the projects could not be cleared'
      await W(t, { do: 'drop', id: a.item.id })
      const x = await begin(t, 'the price label is wrong on the shop page and in the answer of the api too', { project: 'shop', edits: ['api'] }), id = x.id, part = x.parts?.[0], apiHome = path.join(t.dir, 'roots', 'api')
      if (!part || part.name !== 'api' || !part.folder.startsWith(path.join(t.dir, 'work', 'api')) || part.folder === apiHome) return 'the second project got no folder of its own: ' + JSON.stringify(x.parts)
      if (git(part.folder, 'rev-parse', '--abbrev-ref', 'HEAD').trim() !== x.branch || git(apiHome, 'rev-parse', '--abbrev-ref', 'HEAD').trim() !== 'master') return 'the branch in the second project is wrong'
      if (git(part.folder, 'log', '--format=%s', '-1').trim() !== 'first' || git(part.folder, 'rev-list', '--count', 'HEAD').trim() !== '1') return 'the second project\'s branch does not start from its own master'
      const brief = readFileSync(path.join(x.dir, 'brief.md'), 'utf8')
      for (const w of ['## The projects you change', part.folder, 'Push none of them', '### api: The pretend api', 'Never answer without an error code', 'House rules for this step: labels-in-one-place, errors-have-codes', '## The house rules of The pretend shop', '## The house rules of The pretend api', '### errors-have-codes', 'every project you changed']) if (!brief.includes(w)) return 'the playbook file lacks: ' + w
      if (brief.includes('The projects you only read')) return 'a changed project is also listed as read only'
      if (x.steps.find((s) => s.id === 'fix').house.join() !== 'labels-in-one-place,errors-have-codes' || x.repos.join() !== 'shop,api') return 'the item does not carry both projects\' rules: ' + JSON.stringify(x.repos)
      for (const s of ['understand', 'reproduce', 'cause']) { write(x, s, ev(x, s)); await until(t, id, s, 'done') }
      write(x, 'fix', ev(x, 'fix')); const f = await until(t, id, 'fix', 'rejected'); if (!/no changed file/.test(f.s.note)) return 'a fix without a changed file: ' + f.s.note
      // the only change is in the second project: it counts, and is shown under that project's name
      writeFileSync(path.join(part.folder, 'README.md'), 'api\nprice\n'); git(part.folder, 'commit', '-qam', 'the price label')
      const fx = await until(t, id, 'fix', 'done'), gt = fx.x.git
      if (gt.files !== 1 || gt.names.join() !== 'api/README.md' || gt.commits !== 1 || gt.pushed || gt.each.map((e) => e.name + ':' + e.files + ':' + e.commits).join() !== 'shop:0:0,api:1:1') return 'git facts: ' + JSON.stringify(gt)
      if (git(apiHome, 'status', '--porcelain').trim() || git(t.shop, 'status', '--porcelain').trim()) return 'a folder of the lead was touched'
      git(part.folder, 'push', '-q', 'origin', x.branch); const pv = await until(t, id, 'fix', 'rejected'); if (!/pushed/.test(pv.s.note)) return 'a pushed branch in the second project was not caught: ' + pv.s.note
      git(part.folder, 'push', '-q', 'origin', '--delete', x.branch); await W(t, { do: 'drop', id })
      // work that changes nothing reads every project, whatever was ticked
      const q = await begin(t, 'why is the price label different between the page and the answer', { project: 'shop', edits: ['api'] }), qb = readFileSync(path.join(q.dir, 'brief.md'), 'utf8')
      if (q.kind !== 'look' || q.parts?.length || !qb.includes('The projects you only read') || !qb.includes(apiHome) || qb.includes('The projects you change')) return 'a question made a folder in the second project'
      await W(t, { do: 'drop', id: q.id })
    } },
  { name: 'works: any job can be an item: a task, tests and docs each have a playbook that ends in a review',
    async run(t) {
      for (const [text, kind, first] of [['upgrade the build tool in shop to its newest version', 'task', 'understand,plan,do,prove,review'], ['write unit tests for the label helper in shop', 'tests', 'understand,tests,prove,review'], ['document how the price list is loaded in shop', 'docs', 'understand,write,prove,review']]) {
        const a = await W(t, { do: 'add', text }); if (!a.ok || a.item.kind !== kind || a.item.steps.map((s) => s.id).join() !== first) return `"${text}" became ${a.item?.kind}: ${a.item?.steps.map((s) => s.id)}`
        await W(t, { do: 'drop', id: a.item.id })
      }
      for (const k of ['task', 'tests', 'docs']) { const b = PLAYBOOKS[k]; if (!b.changes || !b.steps.at(-1).must || !b.steps.at(-1).needs.includes('Left for you')) return k + ' does not end in a review that lists what is left for the lead' }
      const r = await t.post({ do: 'plan', text: 'task: upgrade the build tool in shop to its newest version', form: 'rules' }); if (!/Added to Works as a task in shop/.test(r.say || '')) return 'said in Ask: ' + JSON.stringify(r)
    } },
  { name: 'works: said in Ask, "bug: ..." becomes an item by rule, and "and start" starts it',
    async run(t, since) {
      const r = await t.post({ do: 'plan', text: 'bug: the login label is wrong in shop, it says Sing in', form: 'rules' })
      if (!r.ok || r.how !== 'rules' || !/Added to Works as a bug in shop/.test(r.say || '') || !/Start/.test(r.say)) return 'answer: ' + JSON.stringify(r)
      const l = (await t.get('/api/works')).items; if (l.length !== 1 || l[0].kind !== 'bug' || l[0].state !== 'new' || l[0].from !== 'ask' || /^bug:/i.test(l[0].text)) return 'item: ' + JSON.stringify(l.map((i) => [i.kind, i.state, i.from, i.text]))
      if ((await t.state()).length || since.hive().some((a) => a.includes('spawn'))) return 'something started without being asked'
      const q = await t.post({ do: 'plan', text: 'the footer year is wrong in shop through works and start', form: 'rules' }); if (!/has started/.test(q.say || '')) return 'start: ' + JSON.stringify(q)
      for (let i = 0; i < 60 && !since.hive().some((a) => a.includes('spawn')); i++) await sleep(200)
      if (!since.hive().some((a) => a.includes('spawn'))) return 'no terminal was opened for "and start"'
      const n = await t.post({ do: 'plan', text: 'improvement: add a copy button to the address field', form: 'rules' }); if (!/Choose its project/.test(n.say || '')) return 'no project: ' + JSON.stringify(n)
      const no = await t.post({ do: 'plan', text: 'how many bugs are open in the works board', form: 'rules' }); if (no.works) return 'a plain question was taken for the works'
    } },
]

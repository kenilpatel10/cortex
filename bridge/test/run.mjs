// The saved checks for jobs started from Ask. Run before every change:  node test/run.mjs
//   node test/run.mjs            every case, with the AI's form filled in by the case itself (fast, same result every time)
//   node test/run.mjs --live     the same sentences through the real AI, to check it still reads them the same way (slow, uses your Claude)
//   node test/run.mjs tfs        only cases whose name holds "tfs"
//   node test/run.mjs --serve    no cases: keeps the pretend setup running and prints its port, to click through it by hand or from a page test
// The project has one skill of its own (bugfix) and you have one (lead-review); no other skill is installed.
// Everything outside is pretend: TFS, the hub and Hivemind are the fakes in this folder, git works on a throwaway project, and Teams and Agent OS only write to a file.
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'
import { mock } from './mock.mjs'; import cases from './cases.mjs'; import works from './works.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url)), live = process.argv.includes('--live'), only = process.argv.slice(2).filter((x) => !x.startsWith('--'))
const T = mkdtempSync(path.join(os.tmpdir(), 'cortex-test-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const free = () => new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)) }) })
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', ...a], { stdio: 'pipe' }).toString()

// a throwaway project with a shared copy: master, and two branches that exist only on the shared copy
for (const d of ['bin', 'roots/shop/.claude/skills/bugfix', 'claude-home/skills/lead-review', 'jobs', 'work', 'origin.git']) mkdirSync(path.join(T, d), { recursive: true })
const shop = path.join(T, 'roots', 'shop')
// a pretend Claude session of a closed terminal, for the update report. The second one only passes the number through in a command's output, and must not count
mkdirSync(path.join(T, 'sessions', 'proj'), { recursive: true }); { const L = (type, content, at) => JSON.stringify({ type, cwd: '/work/shop', gitBranch: 'bugfix/TFS-37101', timestamp: at, message: { role: type, content } })
  writeFileSync(path.join(T, 'sessions', 'proj', '11111111-1111-4111-8111-111111111111.jsonl'), [L('user', 'Look into TFS ticket 37101: the login page keeps spinning. Do not change code.', '2026-12-27T09:00:00Z'), L('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }], '2026-12-27T09:01:00Z'), L('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'grep output' }], '2026-12-27T09:01:05Z'), L('assistant', [{ type: 'text', text: 'Analysis done. Root cause: the session refresh in auth.js never resolves when the token is expired, so the spinner stays. Fix: reject on 401 and send the person to sign in. No code was changed.' }], '2026-12-27T09:20:00Z')].join('\n') + '\n')
  writeFileSync(path.join(T, 'sessions', 'proj', '22222222-2222-4222-8222-222222222222.jsonl'), [L('user', 'List the files here.', '2026-12-27T10:00:00Z'), L('user', [{ type: 'tool_result', tool_use_id: 't2', content: 'notes-37101.txt' }], '2026-12-27T10:00:05Z'), L('assistant', [{ type: 'text', text: 'There is one file.' }], '2026-12-27T10:00:09Z')].join('\n') + '\n') }
const api = path.join(T, 'roots', 'api'); mkdirSync(api, { recursive: true }); git(api, 'init', '-q'); writeFileSync(path.join(api, 'README.md'), 'api\n'); writeFileSync(path.join(api, 'invoice.js'), 'export function invoiceExport() { return sharedHelper() }\n'); git(api, 'add', '-A'); git(api, 'commit', '-qm', 'first'); git(api, 'branch', '-M', 'master'); mkdirSync(path.join(T, 'api-origin.git')); git(path.join(T, 'api-origin.git'), 'init', '-q', '--bare'); git(api, 'remote', 'add', 'origin', path.join(T, 'api-origin.git')); git(api, 'push', '-q', 'origin', 'master')
git(path.join(T, 'origin.git'), 'init', '-q', '--bare'); git(shop, 'init', '-q'); writeFileSync(path.join(shop, 'README.md'), 'shop\n'); writeFileSync(path.join(shop, 'cart.js'), 'export const cartTotal = () => sharedHelper()\n'); writeFileSync(path.join(shop, '.claude/skills/bugfix/SKILL.md'), 'pretend skill\n'); git(shop, 'add', '-A'); git(shop, 'commit', '-qm', 'first'); git(shop, 'branch', '-M', 'master'); git(shop, 'remote', 'add', 'origin', path.join(T, 'origin.git')); git(shop, 'push', '-q', 'origin', 'master')
for (const b of ['fix/login-label', 'feature/pr-branch']) { git(shop, 'checkout', '-q', '-b', b); writeFileSync(path.join(shop, b.replace(/\W/g, '_') + '.txt'), b + '\n'); git(shop, 'add', '-A'); git(shop, 'commit', '-qm', b); git(shop, 'push', '-q', 'origin', b); git(shop, 'checkout', '-q', 'master'); git(shop, 'branch', '-qD', b) }
writeFileSync(path.join(T, 'bin', 'hive'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(HERE, 'fake-hive.mjs')}" "$@"\n`); chmodSync(path.join(T, 'bin', 'hive'), 0o755)
writeFileSync(path.join(T, 'tfs.json'), '{"token":"pretend-token"}')
// the pretend project has house rules of its own, so the works tests cover a project profile
mkdirSync(path.join(T, 'repos')); writeFileSync(path.join(T, 'repos', 'shop.md'), '---\nname: shop\ntitle: The pretend shop\nmatch: ^shop\nstack: plain files\n---\n## Commands\nunit test: none found\n## Never\n- Never edit the price list by hand.\n## Principles\n### labels-in-one-place\nwhen: a text shown to the user is added or changed\nstages: fix, review\ncheck: The text is in README.md and nowhere else.\nfrom: README.md\nEvery text a user reads lives in README.md. Do not repeat it in another file.\n')
writeFileSync(path.join(T, 'repos', 'api.md'), '---\nname: api\ntitle: The pretend api\nmatch: ^api$\nstack: plain files\n---\n## Commands\nunit test: none found\n## Never\n- Never answer without an error code.\n## Principles\n### errors-have-codes\nwhen: an answer of the api is added or changed\nstages: fix, review\ncheck: Every error answer carries a code.\nfrom: README.md\nEvery error the api returns carries a code from the list in README.md. Do not invent a code.\n')
process.env.CORTEX_WORKS_REPOS = path.join(T, 'repos')

const m = await mock(T), port = await free(), B = `http://127.0.0.1:${port}`
const phonePort = await free()
// pretend Teams chats, so no test reads the real list
writeFileSync(path.join(T, 'teams.json'), JSON.stringify({ at: Date.now(), on: false, live: [], chats: [{ id: '19:jay_shah@unq.gbl.spaces', name: 'Jay Shah', direct: true }, { id: '19:jay_patel@unq.gbl.spaces', name: 'Jay Patel', direct: true }, { id: '19:mira_rao@unq.gbl.spaces', name: 'Mira Rao', direct: true }, { id: '19:team@thread.v2', name: 'Frontend team', direct: false }] }))
// two connection files of the user's own: one good, one that must be skipped without stopping the bridge
mkdirSync(path.join(T, 'connections'), { recursive: true })
writeFileSync(path.join(T, 'connections', 'builds.mjs'), "export default { id: 'builds', name: 'Builds', what: 'Pretend build server', fields: [{ k: 'team', label: 'Team' }], check: async (c) => ({ ok: true, text: 'Team ' + c.team }), lists: [{ id: 'recent', title: 'Recent builds', as: 'cards', columns: [{ k: 'name', label: 'Build', type: 'link', href: 'url' }, { k: 'state', label: 'State', type: 'badge' }], rows: async (c) => [{ name: 'shop #12', url: 'http://builds.example.test/12', state: 'Passed', team: c.team, hidden: 'NOT-A-COLUMN' }] }] }\n")
writeFileSync(path.join(T, 'connections', 'broken.mjs'), "export default { id: 'Bad Id', name: 'Broken', fields: [], lists: [] }\n")
const bridge = spawn(process.execPath, [path.join(HERE, '..', 'bridge.mjs'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: path.join(T, 'bin') + ':' + process.env.PATH, FAKE_HIVE_DIR: T, FAKE_HIVE_REPO: shop, CORTEX_TEST: '1', CORTEX_CONNECTIONS: path.join(T, 'connections'), CORTEX_TEAMS_FILE: path.join(T, 'teams.json'), CORTEX_PHONE_PORT: String(phonePort), CORTEX_PUSH_ANY: '1', CORTEX_PHONE_TICK: '400', CORTEX_VOICE_PARK: '700', CORTEX_DRIVE_FAKE: '1', CORTEX_VOICE_WAIT: '1500', CORTEX_PHONE_HOST: '127.0.0.1', CORTEX_DIR: path.join(T, 'no-sign-ins'), CORTEX_CADENCE_FILE: path.join(T, 'no-sign-ins', 'cadence.json'), CADENCE_URL: 'http://127.0.0.1:1', AOS_URL: 'http://127.0.0.1:1', CORTEX_TEAMS_FAKE: path.join(T, 'teams.log'), CORTEX_AOS_FAKE: path.join(T, 'aos.log'), CORTEX_SKILLS: path.join(T, 'claude-home'), CORTEX_NO_REPOS_FILE: '1', CORTEX_PR_GIT: path.join(T, 'origin.git'), CORTEX_JOBS: path.join(T, 'jobs'), CORTEX_WORKS: path.join(T, 'works'), CORTEX_WORKS_TICK: '300', CORTEX_REVIEW_TICK: '200', CORTEX_SESSIONS_DIR: path.join(T, 'sessions'), CORTEX_REPORT_PLAIN: '1', CORTEX_HIVE_SESSIONS: path.join(T, 'hive-sessions'), CORTEX_WORKS_REPOS: path.join(T, 'repos'), CORTEX_WORK: path.join(T, 'work'), CORTEX_ROOTS: path.join(T, 'roots'), CORTEX_TFS_FILE: path.join(T, 'tfs.json'), TFS_BASE: `http://127.0.0.1:${m.port}/Org/Proj/_workitems/edit/`, LRH_URL: `http://127.0.0.1:${m.port}/hub`, CORTEX_PORT: String(await free()) } })
let berr = ''; bridge.stderr.on('data', (c) => (berr += c)); bridge.stdout.on('data', () => {})
const stop = () => { try { bridge.kill() } catch {} m.close(); if (!process.argv.includes('--keep')) rmSync(T, { recursive: true, force: true }) }
// however the run is ended (Ctrl+C, a kill, a closed terminal), the pretend bridge goes with it: a left-over one keeps running its timers for days
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { stop(); process.exit(1) })

const post = (b) => fetch(B + '/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) }).then((r) => r.json())
const state = async () => (await fetch(B + '/api/jobs').then((r) => r.json())).jobs
const lines = (f) => existsSync(path.join(T, f)) ? readFileSync(path.join(T, f), 'utf8').split('\n').filter(Boolean) : []
const t = {
  dir: T, shop, post, state, url: B, bridge: (p, b) => fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lead-hub': '1' }, body: JSON.stringify(b) }).then((r) => r.json()),
  phoneGet: (p) => fetch(`http://127.0.0.1:${phonePort}${p}`).then(async (r) => ({ status: r.status, type: r.headers.get('content-type') || '', size: (await r.arrayBuffer()).byteLength })),
  mock: `http://127.0.0.1:${m.port}`, cadFile: path.join(T, 'no-sign-ins', 'cadence.json'), B, phoneUrl: `http://127.0.0.1:${phonePort}`,
  /** A request as the phone would make it. */
  phone: (p, b, token) => fetch(`http://127.0.0.1:${phonePort}${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(b || {}) }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) })), made: m.made, get: (p) => fetch(B + p).then((r) => r.json()),
  hive: () => lines('hive.log').map((l) => JSON.parse(l)), requests: () => lines('requests.log'), teams: () => lines('teams.log').map((l) => JSON.parse(l)), aos: () => lines('aos.log'),
  job: async (id) => (await state()).find((j) => j.id === id),
  /** Press Start, and wait until every step has ended. */
  async run(id) { await post({ do: 'start', id }); for (let i = 0; i < 150; i++) { await sleep(200); const j = await t.job(id); if (j && (j.state === 'active' || j.state === 'done')) return j } throw new Error('the job did not finish in 30 s') },
  exists: (p) => existsSync(p), git: (...a) => git(shop, ...a),
}
for (let i = 0; i < 80; i++) { try { await state(); break } catch { await sleep(250) } if (i === 79) { console.error('The test bridge did not start.\n' + berr.slice(-800)); stop(); process.exit(1) } }

if (process.argv.includes('--serve')) { if (process.argv.includes('--cadence')) mkdirSync(path.join(T, 'no-sign-ins'), { recursive: true }), writeFileSync(path.join(T, 'no-sign-ins', 'cadence.json'), JSON.stringify({ cookie: 'cad=1', url: `http://127.0.0.1:${m.port}/cad` })) // the pretend Cadence, for the phone's team screens
    console.log('PHONE ' + phonePort); console.log('MOCK ' + m.port); console.log('BRIDGE ' + port + '  (pretend TFS, hub and Hivemind; stop with Ctrl+C)'); await new Promise(() => {}) }
let bad = 0, n = 0
for (const c of cases) {
  if (only.length && !only.some((w) => c.name.includes(w))) continue
  if (live && c.fixed) continue
  n++; const errs = [], hive0 = t.hive().length, req0 = t.requests().length, tm0 = t.teams().length; let r, j
  try {
    // a case is a sentence with what must come of it, or a story of its own (run): a story that is never run would pass whatever it says
    r = c.run ? {} : await post(c.make ? { do: 'make', said: c.say, ctx: c.ctx || {}, ...c.make } : { do: 'plan', text: c.say, ctx: c.ctx || {}, ...(live ? {} : { form: c.form }) }); j = r.job
    const e = c.expect || {}
    if (e.say && !(r.say && e.say.test(r.say))) errs.push(`expected an answer like ${e.say}, got ${JSON.stringify(r.say ?? r.why ?? (j ? 'a job: ' + j.title : r))}`)
    if (e.none && !r.none) errs.push('expected it to be left to the normal answer, got ' + JSON.stringify(r).slice(0, 200))
    if (e.steps) { const got = (j?.steps || []).map((s) => s.kind).join(','); if (!j || j.state !== 'ready') errs.push(`expected a job waiting to start with steps ${e.steps}, got ${j ? j.state + ' ' + got : JSON.stringify(r.say ?? r).slice(0, 200)}`); else if (got !== e.steps) errs.push(`expected steps ${e.steps}, got ${got}`) }
    if (e.waits !== undefined && j) { const w = !j.startsAt; if (w !== e.waits) errs.push(e.waits ? 'expected it to wait for a press, but it counts down' : 'expected a countdown, but it waits for a press') }
    if (e.held && !r.held) errs.push('expected the instruction to be held for a press')
    if (!errs.length && (c.check || c.run)) { const x = await (c.check || c.run)(t, r, { hive: () => t.hive().slice(hive0), requests: () => t.requests().slice(req0), teams: () => t.teams().slice(tm0) }); if (x) errs.push(x) }
  } catch (x) { errs.push('threw: ' + (x.stack || x)) }
  // each case starts clean, unless it says the next one builds on it
  if (!c.keep) for (const x of await state().catch(() => [])) await post({ do: x.state === 'ready' ? 'cancel' : 'finish', id: x.id })
  console.log(`${errs.length ? 'FAIL' : 'ok  '}  ${c.name}`); for (const x of errs) console.log('        ' + x); bad += errs.length ? 1 : 0
}
// the works: each case is a small story run against the same pretend setup
for (const c of works) {
  if (only.length && !only.some((w) => c.name.includes(w))) continue
  if (live) continue
  n++; let err = ''; const hive0 = t.hive().length
  try { err = await c.run(t, { hive: () => t.hive().slice(hive0) }) || '' } catch (x) { err = 'threw: ' + (x.stack || x) }
  for (const x of (await t.get('/api/works').catch(() => ({ items: [] }))).items) await t.bridge('/api/works', { do: 'drop', id: x.id })
  for (const x of await state().catch(() => [])) await post({ do: x.state === 'ready' ? 'cancel' : 'finish', id: x.id })
  console.log(`${err ? 'FAIL' : 'ok  '}  ${c.name}`); if (err) console.log('        ' + err); bad += err ? 1 : 0
}
stop(); console.log(`\n${n - bad} of ${n} passed${live ? ' (through the real AI)' : ''}${bad ? '' : '. Nothing outside the pretend servers was touched.'}`); process.exit(bad ? 1 : 0)
